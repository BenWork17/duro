import {
	ApiClientError,
	apiGet,
	apiPost,
	apiRequest,
	setApiConfigVersionListener
} from '$api/client';
import {
	createEmptyUsageSnapshot,
	DEFAULT_BILLING_SETTINGS,
	getLocalBillingSettingsRecord,
	getLocalEffectiveEntitlements,
	localVaultRedeemCode,
	recordLocalUsageMetric,
	resolveLocalEntitlements
} from '$db/local-auth-vault';
import type {
	AuthRuntimeMode,
	AuthUser,
	BillingPlansResponse,
	ByokVerifyResponse,
	EffectiveEntitlements,
	EffectiveTier,
	FeatureKey,
	PlanLimits,
	RedeemCodeResponse
} from '$types/contracts';

const ENTITLEMENTS_BROADCAST_CHANNEL = 'duro:entitlements';
const DISMISSED_STORAGE_KEY = 'duro:entitlements:dismissed:v1';
const BYOK_KEY_STORAGE_KEY = 'duro:byok:key:v1';
const BYOK_META_STORAGE_KEY = 'duro:byok:meta:v1';

export type EntitlementLimitMetric =
	| keyof PlanLimits
	| 'srsCards'
	| 'notebooks'
	| 'aiDaily'
	| 'aiMonthly'
	| 'translateChars'
	| 'kanjiPdf'
	| 'leechSessions'
	| 'srsRecallSessions'
	| 'byodEntries'
	| 'readingArticles'
	| 'jlptExams';

export interface LimitCheckResult {
	allowed: boolean;
	limit: number;
	used: number;
	remaining: number;
}

export interface UpgradePromptContext {
	feature?: FeatureKey;
	requiredTier?: 'pro' | 'ultra';
	titleVi?: string;
	descVi?: string;
}

export interface UpgradePromptState extends UpgradePromptContext {
	open: boolean;
}

export interface EntitlementsAuthProvider {
	getMode: () => AuthRuntimeMode;
	getUser: () => AuthUser | null;
	onUserUpdated?: (user: AuthUser) => void;
}

let authProvider: EntitlementsAuthProvider | null = null;

export function registerEntitlementsAuthProvider(provider: EntitlementsAuthProvider | null): void {
	authProvider = provider;
}

function createInitialAllAccessEntitlements(): EffectiveEntitlements {
	return resolveLocalEntitlements(
		DEFAULT_BILLING_SETTINGS,
		0,
		null,
		createEmptyUsageSnapshot()
	);
}

function normalizeLimitMetric(metric: EntitlementLimitMetric): keyof PlanLimits {
	switch (metric) {
		case 'srsCards':
			return 'maxSrsCards';
		case 'notebooks':
			return 'maxNotebooks';
		case 'aiDaily':
			return 'aiCreditsDaily';
		case 'aiMonthly':
			return 'aiCreditsMonthly';
		case 'translateChars':
			return 'maxTranslateChars';
		case 'kanjiPdf':
			return 'kanjiPdfPagesDaily';
		case 'leechSessions':
			return 'leechSessionsWeekly';
		case 'srsRecallSessions':
			return 'srsRecallSessionsWeekly';
		case 'byodEntries':
			return 'byodMaxEntries';
		case 'readingArticles':
			return 'readingArticlesVisible';
		case 'jlptExams':
			return 'jlptExamsPerLevel';
		default:
			return metric;
	}
}

class EntitlementsStore {
	data = $state<EffectiveEntitlements>(createInitialAllAccessEntitlements());
	ready = $state(false);
	plansConfig = $state<BillingPlansResponse | null>(null);
	bannerDismissedVersion = $state(0);
	announcementDismissedVersion = $state(0);
	upgradePrompt = $state<UpgradePromptState>({ open: false });

	// BYOK state — defaults to sessionStorage (byokPersistLocal = false) for XSS safety
	byokKey = $state('');
	byokEnabled = $state(false);
	byokPersistLocal = $state(false);

	#channel: BroadcastChannel | null = null;
	#refreshInFlight: Promise<EffectiveEntitlements> | null = null;
	#lastRequestedServerVersion = 0;

	constructor() {
		this.#restoreClientState();
		this.#initBroadcastChannel();
		setApiConfigVersionListener((ver) => {
			this.notifyServerConfigVersion(ver);
		});
	}

	get billingEnabled(): boolean {
		return this.data.billingEnabled;
	}

	/**
	 * UI components MUST check `showBillingUI` before rendering upgrade badges,
	 * lock icons, or pricing CTAs so free all-access mode has 0 billing chrome and 0 flash on boot.
	 */
	get showBillingUI(): boolean {
		return this.ready && this.data.billingEnabled;
	}

	get effectiveTier(): EffectiveTier {
		return this.data.effectiveTier;
	}

	get storedTier(): EffectiveTier {
		return this.data.storedTier;
	}

	get allAccessMode(): boolean {
		return this.data.allAccessMode || !this.data.billingEnabled;
	}

	get showFreeModeBanner(): boolean {
		return (
			this.ready &&
			!this.data.billingEnabled &&
			this.data.freeModeBannerEnabled &&
			Boolean(this.data.freeModeBannerTextVi?.trim()) &&
			this.bannerDismissedVersion < this.data.configVersion
		);
	}

	get showAnnouncementBanner(): boolean {
		return (
			this.ready &&
			this.data.globalAnnouncementEnabled &&
			Boolean(this.data.globalAnnouncementTextVi?.trim()) &&
			this.announcementDismissedVersion < this.data.configVersion
		);
	}

	get aiRemainingToday(): number {
		const limit = this.data.limits.aiCreditsDaily;
		if (limit < 0) return -1;
		return Math.max(0, limit - (this.data.usage.aiCreditsToday ?? 0));
	}

	get aiRemainingMonth(): number {
		const limit = this.data.limits.aiCreditsMonthly;
		if (limit < 0) return -1;
		return Math.max(0, limit - (this.data.usage.aiCreditsMonth ?? 0));
	}

	/**
	 * Returns the active BYOK Gemini/Vertex API key header value ONLY when BYOK is enabled,
	 * a key is configured, and the current entitlement allows `byokAi`.
	 */
	get activeByokHeaderKey(): string | null {
		if (!this.byokEnabled) return null;
		const trimmed = this.byokKey.trim();
		if (!trimmed) return null;
		if (!this.can('byokAi')) return null;
		return trimmed;
	}

	can(feature: FeatureKey): boolean {
		if (!this.data.billingEnabled) return true;
		return Boolean(this.data.features?.[feature]);
	}

	checkLimit(metric: EntitlementLimitMetric, currentValue?: number): LimitCheckResult {
		const key = normalizeLimitMetric(metric);
		const usedFromSnapshot = this.#readUsageForMetric(key);
		const used = currentValue ?? usedFromSnapshot;

		if (!this.data.billingEnabled) {
			return { allowed: true, limit: -1, used, remaining: -1 };
		}

		const limit = this.data.limits?.[key] ?? -1;
		if (limit < 0) {
			return { allowed: true, limit: -1, used, remaining: -1 };
		}

		// Inclusive checks for batch/character payload ceilings; strict `<` for "can add/use one more"
		const isCeilingCheck = key === 'maxTranslateChars' || key === 'byodMaxEntries';
		const allowed = isCeilingCheck ? used <= limit : used < limit;
		const remaining = Math.max(0, limit - used);
		return { allowed, limit, used, remaining };
	}

	openUpgradeModal(ctx: UpgradePromptContext = {}): void {
		if (!this.data.billingEnabled) return;
		this.upgradePrompt = {
			open: true,
			feature: ctx.feature,
			requiredTier: ctx.requiredTier ?? (ctx.feature === 'byokAi' ? 'ultra' : 'pro'),
			titleVi: ctx.titleVi,
			descVi: ctx.descVi
		};
	}

	closeUpgradeModal(): void {
		this.upgradePrompt = { open: false };
	}

	dismissBanner(): void {
		this.bannerDismissedVersion = Math.max(this.bannerDismissedVersion, this.data.configVersion || 1);
		this.#persistDismissedState();
	}

	dismissAnnouncement(): void {
		this.announcementDismissedVersion = Math.max(
			this.announcementDismissedVersion,
			this.data.configVersion || 1
		);
		this.#persistDismissedState();
	}

	setByokConfig(patch: { key?: string; enabled?: boolean; persistLocal?: boolean }): void {
		if (patch.key !== undefined) this.byokKey = patch.key.trim();
		if (patch.enabled !== undefined) this.byokEnabled = patch.enabled;
		if (patch.persistLocal !== undefined) this.byokPersistLocal = patch.persistLocal;
		this.#persistByokState();
	}

	clearByokKey(): void {
		this.byokKey = '';
		this.byokEnabled = false;
		this.#persistByokState();
	}

	hydrate(
		ent: EffectiveEntitlements | null | undefined,
		options: { broadcast?: boolean } = {}
	): void {
		if (!ent) return;
		this.data = {
			...ent,
			features: { ...ent.features },
			limits: { ...ent.limits },
			usage: { ...ent.usage }
		};
		this.ready = true;
		if (!this.data.billingEnabled && this.upgradePrompt.open) {
			this.upgradePrompt = { open: false };
		}
		if (options.broadcast) {
			this.#postBroadcast({ type: 'hydrated', data: this.data });
		}
	}

	/**
	 * Triggered by `X-Duro-Config-Version` response headers on no-store API routes.
	 * Strictly requires `serverVer > this.data.configVersion` to prevent refresh loops.
	 */
	notifyServerConfigVersion(serverVer: number): void {
		if (!Number.isFinite(serverVer) || serverVer <= 0) return;
		if (!this.ready) return;
		if (serverVer <= this.data.configVersion) return;
		if (serverVer <= this.#lastRequestedServerVersion) return;
		this.#lastRequestedServerVersion = serverVer;
		void this.refresh({ broadcast: true });
	}

	notifyAiRemaining(remainingHeader: string | number | null | undefined): void {
		if (remainingHeader === null || remainingHeader === undefined) return;
		const rem =
			typeof remainingHeader === 'number'
				? remainingHeader
				: Number.parseInt(String(remainingHeader).trim(), 10);
		if (!Number.isFinite(rem) || rem < 0) return;
		const dailyLimit = this.data.limits.aiCreditsDaily;
		if (dailyLimit > 0) {
			const derivedUsed = Math.max(0, dailyLimit - rem);
			this.data = {
				...this.data,
				usage: {
					...this.data.usage,
					aiCreditsToday: derivedUsed
				}
			};
		}
	}

	recordLocalUsage(
		metric: 'aiCredits' | 'kanjiPdfPages' | 'leechSessions' | 'srsRecallSessions',
		delta = 1
	): void {
		const userId = authProvider?.getUser()?.id ?? null;
		const nextUsage = recordLocalUsageMetric(userId, metric, delta);
		this.data = {
			...this.data,
			usage: nextUsage
		};
	}

	async refresh(options: { broadcast?: boolean } = {}): Promise<EffectiveEntitlements> {
		if (this.#refreshInFlight) {
			return this.#refreshInFlight;
		}
		const task = (async () => {
			const mode = authProvider?.getMode() ?? 'local_vault';
			const user = authProvider?.getUser() ?? null;
			try {
				if (mode === 'cloud_api') {
					const remote = await apiGet<EffectiveEntitlements>('/api/v1/entitlements/me');
					this.hydrate(remote, { broadcast: options.broadcast });
					return this.data;
				}
				const local = await getLocalEffectiveEntitlements(user);
				this.hydrate(local, { broadcast: options.broadcast });
				return this.data;
			} catch {
				// Graceful fallback to current or local entitlements without locking out the user
				if (!this.ready) {
					const fallback = await getLocalEffectiveEntitlements(user);
					this.hydrate(fallback, { broadcast: false });
				}
				return this.data;
			}
		})();

		this.#refreshInFlight = task;
		try {
			return await task;
		} finally {
			if (this.#refreshInFlight === task) {
				this.#refreshInFlight = null;
			}
		}
	}

	async fetchPlans(): Promise<BillingPlansResponse> {
		const mode = authProvider?.getMode() ?? 'local_vault';
		if (mode === 'cloud_api') {
			const res = await apiGet<BillingPlansResponse>('/api/v1/billing/plans');
			this.plansConfig = res;
			return res;
		}
		const rec = await getLocalBillingSettingsRecord();
		const localPlans: BillingPlansResponse = {
			billingEnabled: rec.settings.billingEnabled,
			allAccessMode: !rec.settings.billingEnabled,
			configVersion: rec.configVersion,
			freeModeBannerEnabled: rec.settings.freeModeBannerEnabled && !rec.settings.billingEnabled,
			freeModeBannerTextVi: rec.settings.freeModeBannerTextVi,
			plans: rec.settings.plans,
			pricing: rec.settings.pricing
		};
		this.plansConfig = localPlans;
		return localPlans;
	}

	async redeemCode(rawCode: string): Promise<RedeemCodeResponse> {
		const mode = authProvider?.getMode() ?? 'local_vault';
		const user = authProvider?.getUser() ?? null;

		if (mode === 'cloud_api') {
			const res = await apiPost<RedeemCodeResponse>('/api/v1/billing/redeem', {
				code: rawCode.trim()
			});
			if (res.user) {
				authProvider?.onUserUpdated?.(res.user);
			}
			if (res.entitlements) {
				this.hydrate(res.entitlements, { broadcast: true });
			} else {
				await this.refresh({ broadcast: true });
			}
			return res;
		}

		if (!user) {
			throw new ApiClientError('Vui lòng đăng nhập để kích hoạt mã nâng cấp.', 401, {
				type: 'https://duro.app/problems/auth-required',
				title: 'Yêu cầu đăng nhập',
				status: 401,
				code: 'AUTH_REQUIRED',
				detailVi: 'Vui lòng đăng nhập để kích hoạt mã nâng cấp.'
			});
		}

		const res = await localVaultRedeemCode(user.id, rawCode);
		if (res.user) {
			authProvider?.onUserUpdated?.(res.user);
		}
		if (res.entitlements) {
			this.hydrate(res.entitlements, { broadcast: true });
		}
		return res;
	}

	async verifyByokKey(rawKey: string): Promise<ByokVerifyResponse> {
		const key = rawKey.trim();
		if (key.length < 16 || key.length > 256) {
			return {
				valid: false,
				backendMode: 'invalid',
				messageVi: 'Khóa Gemini / Vertex API không đúng định dạng (cần tối thiểu 16 ký tự).'
			};
		}

		const mode = authProvider?.getMode() ?? 'local_vault';
		if (mode === 'cloud_api') {
			return apiRequest<ByokVerifyResponse>('/api/v1/billing/byok/verify', {
				method: 'POST',
				headers: {
					'X-Duro-Byok-Key': key
				},
				body: {}
			});
		}

		if (key.startsWith('AQ.')) {
			return {
				valid: true,
				backendMode: 'vertex_ai_express',
				messageVi:
					'Định dạng khóa Vertex AI Express hợp lệ (chế độ cục bộ — kết nối Go Cloud API để gọi Gemini trực tiếp).'
			};
		}
		if (key.startsWith('AIza')) {
			return {
				valid: true,
				backendMode: 'gemini_developer_api',
				messageVi:
					'Định dạng khóa Gemini API hợp lệ (chế độ cục bộ — kết nối Go Cloud API để gọi Gemini trực tiếp).'
			};
		}
		return {
			valid: false,
			backendMode: 'invalid',
			messageVi:
				'Khóa API phải bắt đầu bằng AIza (Gemini Developer API) hoặc AQ. (Vertex AI Express).'
		};
	}

	broadcastConfigChanged(): void {
		this.#postBroadcast({ type: 'refresh' });
	}

	dispose(): void {
		if (this.#channel) {
			this.#channel.close();
			this.#channel = null;
		}
	}

	#readUsageForMetric(key: keyof PlanLimits): number {
		switch (key) {
			case 'aiCreditsDaily':
				return this.data.usage?.aiCreditsToday ?? 0;
			case 'aiCreditsMonthly':
				return this.data.usage?.aiCreditsMonth ?? 0;
			case 'kanjiPdfPagesDaily':
				return this.data.usage?.kanjiPdfPagesToday ?? 0;
			case 'leechSessionsWeekly':
				return this.data.usage?.leechSessionsWeek ?? 0;
			case 'srsRecallSessionsWeekly':
				return this.data.usage?.srsRecallSessionsWeek ?? 0;
			default:
				return 0;
		}
	}

	#restoreClientState(): void {
		if (typeof window === 'undefined') return;
		try {
			const dismissedRaw = localStorage.getItem(DISMISSED_STORAGE_KEY);
			if (dismissedRaw) {
				const parsed = JSON.parse(dismissedRaw) as {
					banner?: number;
					announcement?: number;
				};
				if (typeof parsed.banner === 'number') this.bannerDismissedVersion = parsed.banner;
				if (typeof parsed.announcement === 'number') {
					this.announcementDismissedVersion = parsed.announcement;
				}
			}
		} catch {
			// Ignore storage errors
		}

		try {
			const metaRaw =
				sessionStorage.getItem(BYOK_META_STORAGE_KEY) ??
				localStorage.getItem(BYOK_META_STORAGE_KEY);
			if (metaRaw) {
				const meta = JSON.parse(metaRaw) as { enabled?: boolean; persistLocal?: boolean };
				this.byokPersistLocal = Boolean(meta.persistLocal);
				this.byokEnabled = Boolean(meta.enabled);
			}
			const storedKey = this.byokPersistLocal
				? localStorage.getItem(BYOK_KEY_STORAGE_KEY)
				: sessionStorage.getItem(BYOK_KEY_STORAGE_KEY);
			if (storedKey) {
				this.byokKey = storedKey;
			}
		} catch {
			// Ignore storage errors
		}
	}

	#persistDismissedState(): void {
		if (typeof localStorage === 'undefined') return;
		try {
			localStorage.setItem(
				DISMISSED_STORAGE_KEY,
				JSON.stringify({
					banner: this.bannerDismissedVersion,
					announcement: this.announcementDismissedVersion
				})
			);
		} catch {
			// Ignore storage errors
		}
	}

	#persistByokState(): void {
		if (typeof window === 'undefined') return;
		const metaJson = JSON.stringify({
			enabled: this.byokEnabled,
			persistLocal: this.byokPersistLocal
		});
		try {
			if (this.byokPersistLocal) {
				sessionStorage.removeItem(BYOK_KEY_STORAGE_KEY);
				sessionStorage.removeItem(BYOK_META_STORAGE_KEY);
				localStorage.setItem(BYOK_META_STORAGE_KEY, metaJson);
				if (this.byokKey) {
					localStorage.setItem(BYOK_KEY_STORAGE_KEY, this.byokKey);
				} else {
					localStorage.removeItem(BYOK_KEY_STORAGE_KEY);
				}
			} else {
				localStorage.removeItem(BYOK_KEY_STORAGE_KEY);
				localStorage.removeItem(BYOK_META_STORAGE_KEY);
				sessionStorage.setItem(BYOK_META_STORAGE_KEY, metaJson);
				if (this.byokKey) {
					sessionStorage.setItem(BYOK_KEY_STORAGE_KEY, this.byokKey);
				} else {
					sessionStorage.removeItem(BYOK_KEY_STORAGE_KEY);
				}
			}
		} catch {
			// Ignore storage errors
		}
	}

	#initBroadcastChannel(): void {
		if (typeof BroadcastChannel === 'undefined') return;
		try {
			this.#channel = new BroadcastChannel(ENTITLEMENTS_BROADCAST_CHANNEL);
			this.#channel.onmessage = (event: MessageEvent) => {
				const msg = event.data as
					| { type: 'hydrated'; data?: EffectiveEntitlements }
					| { type: 'refresh' }
					| null;
				if (!msg) return;
				if (msg.type === 'hydrated' && msg.data) {
					this.hydrate(msg.data, { broadcast: false });
				} else if (msg.type === 'refresh') {
					void this.refresh({ broadcast: false });
				}
			};
		} catch {
			this.#channel = null;
		}
	}

	#postBroadcast(payload: unknown): void {
		if (!this.#channel) return;
		try {
			this.#channel.postMessage(JSON.parse(JSON.stringify(payload)));
		} catch {
			// Ignore BroadcastChannel errors
		}
	}
}

export const entitlements = new EntitlementsStore();

if (import.meta.hot) {
	import.meta.hot.dispose(() => {
		entitlements.dispose();
	});
}
