import Dexie from 'dexie';
import { ApiClientError } from '$api/client';
import type {
	AuthChangePasswordRequest,
	AuthLoginRequest,
	AuthRegisterRequest,
	AuthRuntimeMode,
	AuthSessionResponse,
	AuthUpdateProfileRequest,
	AuthUser,
	BillingSettings,
	EffectiveEntitlements,
	EffectiveTier,
	FeatureKey,
	JlptLevel,
	PlanLimits,
	PlanStatus,
	PlanTier,
	ProblemDetail,
	RedeemCodeResponse,
	UsageSnapshot,
	UserRole
} from '$types/contracts';
import {
	createDefaultUserSettings,
	createEmptyStudyDatasetSnapshot,
	duroDb,
	hasIndexedDb,
	SYSTEM_DEFAULT_FOLDER_ID,
	toPlainCloneable
} from './duro-db';
import type {
	DailyStudySession,
	JlptExamAttempt,
	KanjiCopybookSession,
	LocalAccountSnapshotRecord,
	LocalAdminAuditLogRecord,
	LocalBillingEventRecord,
	LocalSystemSettingRecord,
	LocalVaultAccount,
	LocalVaultSessionRecord,
	SrsCard,
	StudyDatasetSnapshot,
	StudyFolder
} from './schema';
import { computeUserStudySummary } from './study-sync-merger';

export const LOCAL_VAULT_PBKDF2_ITERATIONS = 120_000;
export const LOCAL_VAULT_SALT_BYTES = 16;
export const LOCAL_VAULT_KEY_BITS = 256;
export const LOCAL_VAULT_SESSION_TTL_MS = 30 * 86_400_000; // 30 days
export const BILLING_CONFIG_SETTING_KEY = 'billing_config';
const LOCAL_USAGE_STORAGE_KEY = 'duro:local-usage:v1';

export const ALL_ENTITLEMENT_FEATURES: readonly FeatureKey[] = [
	'cloudSync',
	'unlimitedSrs',
	'unlimitedNotebooks',
	'fsrsCustomRetention',
	'fullKnowledgeGraph',
	'unlimitedLeechClinic',
	'vacationFreeze',
	'byodUnlimited',
	'kanjiAllLevels',
	'kanjiPdfClean',
	'readingAllArticles',
	'readingShadowingSpeeds',
	'jlptAllExams',
	'translate5000Chars',
	'aiAllScenarios',
	'aiRegisterUnlimited',
	'aiSrsRecallUnlimited',
	'byokAi'
] as const;

export const DEFAULT_BILLING_SETTINGS: BillingSettings = {
	billingEnabled: false,
	freeModeBannerEnabled: true,
	freeModeBannerTextVi:
		'Duro đang mở Toàn quyền Miễn phí (All-Access) cho mọi học viên — học không giới hạn FSRS, Kanji, Đọc báo, JLPT & AI Sensei!',
	freeModeGlobalAiDailyCap: 60,
	maintenanceMode: false,
	maintenanceMessageVi: '',
	globalAnnouncementEnabled: false,
	globalAnnouncementTextVi: '',
	registrationEnabled: true,
	plans: {
		guest: {
			maxSrsCards: 50,
			maxNotebooks: 2,
			aiCreditsDaily: 5,
			aiCreditsMonthly: 50,
			maxTranslateChars: 800,
			kanjiPdfPagesDaily: 1,
			leechSessionsWeekly: 1,
			srsRecallSessionsWeekly: 1,
			byodMaxEntries: 100,
			readingArticlesVisible: 3,
			jlptExamsPerLevel: 1
		},
		free: {
			maxSrsCards: 300,
			maxNotebooks: 5,
			aiCreditsDaily: 15,
			aiCreditsMonthly: 200,
			maxTranslateChars: 800,
			kanjiPdfPagesDaily: 2,
			leechSessionsWeekly: 3,
			srsRecallSessionsWeekly: 3,
			byodMaxEntries: 300,
			readingArticlesVisible: 5,
			jlptExamsPerLevel: 1
		},
		pro: {
			maxSrsCards: -1,
			maxNotebooks: -1,
			aiCreditsDaily: 120,
			aiCreditsMonthly: 2500,
			maxTranslateChars: 5000,
			kanjiPdfPagesDaily: -1,
			leechSessionsWeekly: -1,
			srsRecallSessionsWeekly: -1,
			byodMaxEntries: -1,
			readingArticlesVisible: -1,
			jlptExamsPerLevel: -1
		},
		ultra: {
			maxSrsCards: -1,
			maxNotebooks: -1,
			aiCreditsDaily: 300,
			aiCreditsMonthly: 6000,
			maxTranslateChars: 5000,
			kanjiPdfPagesDaily: -1,
			leechSessionsWeekly: -1,
			srsRecallSessionsWeekly: -1,
			byodMaxEntries: -1,
			readingArticlesVisible: -1,
			jlptExamsPerLevel: -1
		}
	},
	pricing: {
		currency: 'VND',
		proMonthlyVnd: 49000,
		proYearlyVnd: 399000,
		ultraLifetimeVnd: 1290000,
		supportEmail: 'support@duro.vn',
		upgradeNoteVi:
			'Kích hoạt ngay bằng mã nâng cấp (Redeem Code) hoặc liên hệ Quản trị viên Duro.'
	}
};

export function createEmptyUsageSnapshot(): UsageSnapshot {
	return {
		aiCreditsToday: 0,
		aiCreditsMonth: 0,
		kanjiPdfPagesToday: 0,
		leechSessionsWeek: 0,
		srsRecallSessionsWeek: 0
	};
}

export function normalizeBillingSettings(
	raw: Partial<BillingSettings> | null | undefined
): BillingSettings {
	const def = toPlainCloneable(DEFAULT_BILLING_SETTINGS);
	if (!raw) return def;
	const clampTranslate = (val: number | undefined, fb: number): number => {
		if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return fb;
		return Math.min(5000, Math.round(val));
	};
	const mergeLimits = (src: Partial<PlanLimits> | undefined, fb: PlanLimits): PlanLimits => ({
		...fb,
		...(src ?? {}),
		maxTranslateChars: clampTranslate(src?.maxTranslateChars, fb.maxTranslateChars)
	});
	const cap =
		typeof raw.freeModeGlobalAiDailyCap === 'number' &&
		Number.isFinite(raw.freeModeGlobalAiDailyCap) &&
		raw.freeModeGlobalAiDailyCap >= 0
			? Math.min(10000, Math.round(raw.freeModeGlobalAiDailyCap))
			: def.freeModeGlobalAiDailyCap;

	return {
		billingEnabled: typeof raw.billingEnabled === 'boolean' ? raw.billingEnabled : def.billingEnabled,
		freeModeBannerEnabled:
			typeof raw.freeModeBannerEnabled === 'boolean'
				? raw.freeModeBannerEnabled
				: def.freeModeBannerEnabled,
		freeModeBannerTextVi:
			typeof raw.freeModeBannerTextVi === 'string'
				? raw.freeModeBannerTextVi
				: def.freeModeBannerTextVi,
		freeModeGlobalAiDailyCap: cap,
		maintenanceMode:
			typeof raw.maintenanceMode === 'boolean' ? raw.maintenanceMode : def.maintenanceMode,
		maintenanceMessageVi:
			typeof raw.maintenanceMessageVi === 'string'
				? raw.maintenanceMessageVi
				: def.maintenanceMessageVi,
		globalAnnouncementEnabled:
			typeof raw.globalAnnouncementEnabled === 'boolean'
				? raw.globalAnnouncementEnabled
				: def.globalAnnouncementEnabled,
		globalAnnouncementTextVi:
			typeof raw.globalAnnouncementTextVi === 'string'
				? raw.globalAnnouncementTextVi
				: def.globalAnnouncementTextVi,
		registrationEnabled:
			typeof raw.registrationEnabled === 'boolean'
				? raw.registrationEnabled
				: def.registrationEnabled,
		plans: {
			guest: mergeLimits(raw.plans?.guest, def.plans.guest),
			free: mergeLimits(raw.plans?.free, def.plans.free),
			pro: mergeLimits(raw.plans?.pro, def.plans.pro),
			ultra: mergeLimits(raw.plans?.ultra, def.plans.ultra)
		},
		pricing: {
			...def.pricing,
			...(raw.pricing ?? {}),
			currency: raw.pricing?.currency?.trim() || def.pricing.currency
		}
	};
}

function buildFeaturesRecord(tier: EffectiveTier, isAuthenticated: boolean, allAccess: boolean): Record<FeatureKey, boolean> {
	const out = {} as Record<FeatureKey, boolean>;
	for (const key of ALL_ENTITLEMENT_FEATURES) {
		if (allAccess) {
			out[key] = key === 'cloudSync' ? isAuthenticated : true;
		} else if (tier === 'ultra') {
			out[key] = true;
		} else if (tier === 'pro') {
			out[key] = key !== 'byokAi';
		} else {
			out[key] = false;
		}
	}
	return out;
}

/**
 * Deterministic 1:1 mirror of Go `billing.ResolveEntitlements`.
 * - When `cfg.billingEnabled === false`: `allAccessMode = true`, `effectiveTier = 'ultra'`,
 *   all features enabled (`cloudSync` still requires sign-in), limits unlocked (-1 except daily AI cap),
 *   and stored plan metadata (`storedTier`, `storedPlanStatus`, `planExpiresAt`) is preserved untouched.
 * - When `cfg.billingEnabled === true`: expired Pro plans degrade to `'free'` in real time;
 *   admins always receive `'ultra'`; Guests receive `'guest'`.
 */
export function resolveLocalEntitlements(
	cfgInput: BillingSettings,
	configVersion: number,
	user: AuthUser | null | undefined,
	usage: UsageSnapshot = createEmptyUsageSnapshot(),
	now: Date = new Date()
): EffectiveEntitlements {
	const cfg = normalizeBillingSettings(cfgInput);
	const isAuthenticated = Boolean(user && user.id && user.id.trim().length > 0);
	const isAdmin = isAuthenticated && user!.role === 'admin';

	let storedTier: EffectiveTier = 'guest';
	let storedPlanStatus: PlanStatus = 'active';
	let planExpiresAt: string | null = null;

	if (isAuthenticated && user) {
		storedTier =
			user.planTier === 'pro' || user.planTier === 'ultra' || user.planTier === 'free'
				? user.planTier
				: 'free';
		storedPlanStatus =
			user.planStatus === 'expired' || user.planStatus === 'revoked'
				? user.planStatus
				: 'active';
		planExpiresAt = user.planExpiresAt?.trim() || null;

		if (storedTier === 'pro' && storedPlanStatus === 'active' && planExpiresAt) {
			const expMs = Date.parse(planExpiresAt);
			if (Number.isFinite(expMs) && expMs <= now.getTime()) {
				storedPlanStatus = 'expired';
			}
		}
	}

	if (!cfg.billingEnabled) {
		const aiDailyCap = cfg.freeModeGlobalAiDailyCap > 0 ? cfg.freeModeGlobalAiDailyCap : -1;
		return {
			billingEnabled: false,
			allAccessMode: true,
			configVersion,
			storedTier,
			storedPlanStatus,
			planExpiresAt,
			effectiveTier: 'ultra',
			features: buildFeaturesRecord('ultra', isAuthenticated, true),
			limits: {
				maxSrsCards: -1,
				maxNotebooks: -1,
				aiCreditsDaily: aiDailyCap,
				aiCreditsMonthly: -1,
				maxTranslateChars: 5000,
				kanjiPdfPagesDaily: -1,
				leechSessionsWeekly: -1,
				srsRecallSessionsWeekly: -1,
				byodMaxEntries: -1,
				readingArticlesVisible: -1,
				jlptExamsPerLevel: -1
			},
			usage: { ...usage },
			freeModeBannerEnabled: cfg.freeModeBannerEnabled,
			freeModeBannerTextVi: cfg.freeModeBannerTextVi,
			maintenanceMode: cfg.maintenanceMode,
			maintenanceMessageVi: cfg.maintenanceMessageVi,
			globalAnnouncementEnabled: cfg.globalAnnouncementEnabled,
			globalAnnouncementTextVi: cfg.globalAnnouncementTextVi,
			registrationEnabled: cfg.registrationEnabled
		};
	}

	let effectiveTier: EffectiveTier = 'guest';
	if (!isAuthenticated) {
		effectiveTier = 'guest';
	} else if (isAdmin) {
		effectiveTier = 'ultra';
	} else if (storedTier === 'ultra' && storedPlanStatus === 'active') {
		effectiveTier = 'ultra';
	} else if (storedTier === 'pro' && storedPlanStatus === 'active') {
		effectiveTier = 'pro';
	} else {
		effectiveTier = 'free';
	}

	const limits: PlanLimits =
		effectiveTier === 'ultra'
			? { ...cfg.plans.ultra }
			: effectiveTier === 'pro'
				? { ...cfg.plans.pro }
				: effectiveTier === 'free'
					? { ...cfg.plans.free }
					: { ...cfg.plans.guest };

	return {
		billingEnabled: true,
		allAccessMode: false,
		configVersion,
		storedTier,
		storedPlanStatus,
		planExpiresAt,
		effectiveTier,
		features: buildFeaturesRecord(effectiveTier, isAuthenticated, false),
		limits,
		usage: { ...usage },
		freeModeBannerEnabled: false,
		freeModeBannerTextVi: cfg.freeModeBannerTextVi,
		maintenanceMode: cfg.maintenanceMode,
		maintenanceMessageVi: cfg.maintenanceMessageVi,
		globalAnnouncementEnabled: cfg.globalAnnouncementEnabled,
		globalAnnouncementTextVi: cfg.globalAnnouncementTextVi,
		registrationEnabled: cfg.registrationEnabled
	};
}

export const DEMO_ADMIN_EMAIL = 'admin@duro.local';
export const DEMO_ADMIN_PASSWORD = 'DuroAdmin!2026';
export const DEMO_LEARNER_EMAIL = 'hocvien@duro.local';
export const DEMO_LEARNER_PASSWORD = 'DuroUser!2026';
export const DEMO_LEARNER_2_EMAIL = 'hoang.nam@duro.local';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_JLPT = new Set<JlptLevel>(['N5', 'N4', 'N3', 'N2', 'N1']);

export function normalizeVaultEmail(email: string): string {
	return email.trim().toLowerCase();
}

export function normalizeJlptLevel(raw: string | undefined | null, fallback: JlptLevel = 'N3'): JlptLevel {
	const upper = (raw ?? '').trim().toUpperCase() as JlptLevel;
	return VALID_JLPT.has(upper) ? upper : fallback;
}

export function validateAvatarUrl(raw: string | undefined | null): string | undefined {
	if (raw === undefined || raw === null) return undefined;
	const trimmed = raw.trim();
	if (!trimmed) return '';
	if (trimmed.length > 512) {
		throw makeVaultProblemError(
			400,
			'AUTH_INVALID_INPUT',
			'URL ảnh đại diện quá dài',
			'Đường dẫn ảnh đại diện không được vượt quá 512 ký tự.'
		);
	}
	for (let i = 0; i < trimmed.length; i++) {
		const code = trimmed.charCodeAt(i);
		if (code < 0x20 || code === 0x7f) {
			throw makeVaultProblemError(
				400,
				'AUTH_INVALID_INPUT',
				'URL ảnh đại diện không hợp lệ',
				'Đường dẫn ảnh đại diện chứa ký tự điều khiển không hợp lệ.'
			);
		}
	}
	try {
		const parsed = new URL(trimmed);
		if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
			throw new Error('bad scheme');
		}
		return trimmed;
	} catch {
		throw makeVaultProblemError(
			400,
			'AUTH_INVALID_INPUT',
			'URL ảnh đại diện không hợp lệ',
			'Ảnh đại diện chỉ chấp nhận đường dẫn http:// hoặc https:// hợp lệ.'
		);
	}
}

export function validateDisplayName(raw: string | undefined | null): string {
	const trimmed = (raw ?? '').trim();
	if (trimmed.length < 2 || trimmed.length > 100) {
		throw makeVaultProblemError(
			400,
			'AUTH_INVALID_INPUT',
			'Tên hiển thị không hợp lệ',
			'Tên hiển thị cần có từ 2 đến 100 ký tự.'
		);
	}
	return trimmed;
}

export function makeVaultProblemError(
	status: number,
	code: string,
	title: string,
	detailVi: string
): ApiClientError {
	const problem: ProblemDetail = {
		type: `https://duro.app/problems/${code.toLowerCase().replace(/_/g, '-')}`,
		title,
		status,
		code,
		detailVi
	};
	return new ApiClientError(detailVi, status, problem);
}

function ensureCryptoSubtle(): SubtleCrypto {
	if (typeof crypto === 'undefined' || !crypto.subtle) {
		throw makeVaultProblemError(
			500,
			'WEBCRYPTO_UNAVAILABLE',
			'Trình duyệt cần kết nối bảo mật HTTPS',
			'Tính năng bảo mật tài khoản cục bộ cần Web Crypto API (chỉ khả dụng trên HTTPS hoặc localhost).'
		);
	}
	return crypto.subtle;
}

function bytesToBase64Url(bytes: Uint8Array): string {
	let binary = '';
	for (let i = 0; i < bytes.length; i++) {
		binary += String.fromCharCode(bytes[i]!);
	}
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
	const padded = b64url.replace(/-/g, '+').replace(/_/g, '/');
	const padLen = (4 - (padded.length % 4)) % 4;
	const binary = atob(padded + '='.repeat(padLen));
	const out = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		out[i] = binary.charCodeAt(i);
	}
	return out;
}

function bytesToHex(bytes: Uint8Array): string {
	let hex = '';
	for (let i = 0; i < bytes.length; i++) {
		hex += bytes[i]!.toString(16).padStart(2, '0');
	}
	return hex;
}

/**
 * Constant-time byte slice equality check (XOR accumulator across all bytes).
 */
export function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
	if (a.length !== b.length || a.length === 0) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) {
		diff |= a[i]! ^ b[i]!;
	}
	return diff === 0;
}

export function makeVaultId(prefix: string): string {
	const bytes = new Uint8Array(12);
	crypto.getRandomValues(bytes);
	return `${prefix}_${bytesToHex(bytes)}`;
}

/**
 * Derives a 256-bit key via Web Crypto PBKDF2-HMAC-SHA256 using NFC-normalized UTF-8 password bytes.
 * MUST ALWAYS be awaited outside `duroDb.transaction(...)` to avoid `TransactionInactiveError`.
 */
async function derivePbkdf2Bytes(
	password: string,
	salt: Uint8Array,
	iterations: number
): Promise<Uint8Array> {
	const subtle = ensureCryptoSubtle();
	const normalizedPw = password.normalize('NFC');
	const pwBytes = new TextEncoder().encode(normalizedPw);
	const keyMaterial = await subtle.importKey('raw', pwBytes, 'PBKDF2', false, ['deriveBits']);
	const safeSalt = new Uint8Array(salt.byteLength);
	safeSalt.set(salt);
	const bits = await subtle.deriveBits(
		{
			name: 'PBKDF2',
			hash: 'SHA-256',
			salt: safeSalt,
			iterations
		},
		keyMaterial,
		LOCAL_VAULT_KEY_BITS
	);
	return new Uint8Array(bits);
}

export async function hashPasswordPbkdf2(
	password: string,
	iterations = LOCAL_VAULT_PBKDF2_ITERATIONS
): Promise<{
	passwordAlgo: 'PBKDF2-SHA256';
	passwordIterations: number;
	passwordSaltB64: string;
	passwordHashB64: string;
}> {
	const salt = new Uint8Array(LOCAL_VAULT_SALT_BYTES);
	crypto.getRandomValues(salt);
	const hashBytes = await derivePbkdf2Bytes(password, salt, iterations);
	return {
		passwordAlgo: 'PBKDF2-SHA256',
		passwordIterations: iterations,
		passwordSaltB64: bytesToBase64Url(salt),
		passwordHashB64: bytesToBase64Url(hashBytes)
	};
}

export async function verifyPasswordPbkdf2(
	password: string,
	record: Pick<LocalVaultAccount, 'passwordIterations' | 'passwordSaltB64' | 'passwordHashB64'>
): Promise<boolean> {
	try {
		const salt = base64UrlToBytes(record.passwordSaltB64);
		const expected = base64UrlToBytes(record.passwordHashB64);
		const iters = Math.max(10_000, record.passwordIterations || LOCAL_VAULT_PBKDF2_ITERATIONS);
		const derived = await derivePbkdf2Bytes(password, salt, iters);
		return constantTimeEqualBytes(derived, expected);
	} catch (err) {
		if (err instanceof ApiClientError && err.code === 'WEBCRYPTO_UNAVAILABLE') {
			throw err;
		}
		return false;
	}
}

export async function sha256Hex(rawToken: string): Promise<string> {
	const subtle = ensureCryptoSubtle();
	const data = new TextEncoder().encode(rawToken);
	const digest = await subtle.digest('SHA-256', data);
	return bytesToHex(new Uint8Array(digest));
}

export async function createOpaqueSessionTokenPair(): Promise<{
	rawToken: string;
	tokenSha256: string;
}> {
	const randomBytes = new Uint8Array(32);
	crypto.getRandomValues(randomBytes);
	const rawToken = `duro_lv_${bytesToBase64Url(randomBytes)}`;
	const tokenSha256 = await sha256Hex(rawToken);
	return { rawToken, tokenSha256 };
}

export function toAuthUserFromVaultAccount(account: LocalVaultAccount): AuthUser {
	return {
		id: account.id,
		email: account.email,
		displayName: account.displayName,
		avatarUrl: account.avatarUrl,
		role: account.role,
		status: account.status,
		targetJlptLevel: account.targetJlptLevel,
		authProviders: [...(account.authProviders ?? ['password'])],
		emailVerified: account.emailVerified,
		planTier: account.planTier ?? 'free',
		planStatus: account.planStatus ?? 'active',
		planStartedAt: account.planStartedAt || undefined,
		planExpiresAt: account.planExpiresAt ?? null,
		planSource: account.planSource || 'system',
		planGrantedBy: account.planGrantedBy || undefined,
		planNote: account.planNote || undefined,
		lastLoginAt: account.lastLoginAt ?? undefined,
		lastSyncAt: account.lastSyncAt ?? undefined,
		syncSeq: account.syncSeq,
		createdAt: account.createdAt,
		updatedAt: account.updatedAt
	};
}

function formatLocalDate(d: Date): string {
	const yyyy = d.getFullYear();
	const mm = String(d.getMonth() + 1).padStart(2, '0');
	const dd = String(d.getDate()).padStart(2, '0');
	return `${yyyy}-${mm}-${dd}`;
}

function buildSeededLearnerDataset(params: {
	userId: string;
	displayName: string;
	jlptLevel: JlptLevel;
	variant: 'minh_anh_n3' | 'hoang_nam_n4' | 'admin_n2';
	now: Date;
}): StudyDatasetSnapshot {
	const nowMs = params.now.getTime();
	const nowIso = params.now.toISOString();
	const day = 86_400_000;
	const hr = 3_600_000;

	const baseFolder: StudyFolder = {
		id: SYSTEM_DEFAULT_FOLDER_ID,
		userId: params.userId,
		name: 'Sổ tay Cốt lõi N5–N3',
		description: 'Từ vựng, Kanji và Ngữ pháp trọng tâm đang ôn luyện mỗi ngày',
		parentFolderId: null,
		parentFolderKey: '',
		icon: 'BookMarked',
		colorTag: 'honey',
		tags: ['JLPT', 'Cốt lõi'],
		isSystemDefault: true,
		sortOrder: 1,
		createdAt: nowIso,
		updatedAt: nowIso,
		syncedAt: nowIso,
		deletedAt: null,
		version: 1,
		activeNum: 1,
		syncPending: 0
	};

	const customFolderId =
		params.variant === 'minh_anh_n3'
			? 'folder-seed-n3-dokkai'
			: params.variant === 'hoang_nam_n4'
				? 'folder-seed-n4-kaiwa'
				: 'folder-seed-admin-keigo';
	const customFolderName =
		params.variant === 'minh_anh_n3'
			? 'Từ vựng Đọc hiểu N3 Trọng tâm'
			: params.variant === 'hoang_nam_n4'
				? 'Hội thoại Đời sống & Động từ N4'
				: 'Kính ngữ Doanh nghiệp N2';

	const customFolder: StudyFolder = {
		id: customFolderId,
		userId: params.userId,
		name: customFolderName,
		parentFolderId: null,
		parentFolderKey: '',
		icon: 'FolderHeart',
		colorTag: params.variant === 'hoang_nam_n4' ? 'sky' : 'emerald',
		tags: [params.jlptLevel],
		isSystemDefault: false,
		sortOrder: 2,
		createdAt: nowIso,
		updatedAt: nowIso,
		syncedAt: nowIso,
		deletedAt: null,
		version: 1,
		activeNum: 1,
		syncPending: 0
	};

	const mkCard = (
		id: string,
		targetType: SrsCard['targetType'],
		targetId: string,
		headword: string,
		reading: string,
		sinoVi: string,
		meaningVi: string,
		state: SrsCard['state'],
		reps: number,
		stability: number,
		dueOffsetMs: number,
		isLeech = false
	): SrsCard => ({
		id,
		userId: params.userId,
		targetType,
		targetId,
		headword,
		reading,
		sinoVi,
		meaningVi,
		jlptLevel: params.jlptLevel,
		folderIds: [SYSTEM_DEFAULT_FOLDER_ID, customFolderId],
		tags: [params.jlptLevel],
		dueAt: new Date(nowMs + dueOffsetMs).toISOString(),
		stability,
		difficulty: 4.8,
		elapsedDays: reps > 0 ? 2 : 0,
		scheduledDays: Math.max(0, Math.round(stability)),
		learningSteps: 0,
		reps,
		lapses: isLeech ? 3 : 0,
		state,
		lastReviewAt: reps > 0 ? new Date(nowMs - 16 * hr).toISOString() : null,
		pendingFreezeOffsetMs: 0,
		lastModality: reps > 0 ? 'flashcard_jp_vi' : null,
		lastExampleSentenceIndex: 0,
		kanjiWriteMasteryScore: targetType === 'kanji' ? 88 : 75,
		aiUsageVerifiedCount: 1,
		totalWrongCount: isLeech ? 3 : 0,
		isLeech,
		leechNum: isLeech ? 1 : 0,
		leechFlaggedAt: isLeech ? nowIso : null,
		leechResolvedCount: 0,
		confusedWithIds: [],
		personalMnemonicVi: null,
		isSuspended: false,
		suspendedNum: 0,
		createdAt: nowIso,
		updatedAt: nowIso,
		syncedAt: nowIso,
		deletedAt: null,
		version: 1,
		activeNum: 1,
		syncPending: 0
	});

	const srsCards: SrsCard[] =
		params.variant === 'minh_anh_n3'
			? [
					mkCard('seed-ma-1', 'vocab', 'vocab_nattoku', '納得', 'なっとく', 'NẠP ĐẮC', 'Hiểu rõ và đồng tình', 2, 9, 28.5, 25 * day),
					mkCard('seed-ma-2', 'vocab', 'vocab_seisan', '精算', 'せいさん', 'TINH TOÁN', 'Quyết toán chi phí', 2, 5, 11.2, 9 * day),
					mkCard('seed-ma-3', 'kanji', '青', '青', 'セイ・あお', 'THANH', 'Màu xanh, thanh niên', 2, 8, 32.0, 28 * day),
					mkCard('seed-ma-4', 'grammar', 'gram_okagede', '〜おかげで', 'おかげで', '', 'Nhờ có... (kết quả tích cực)', 2, 4, 5.4, -3 * hr),
					mkCard('seed-ma-5', 'vocab', 'vocab_soudan', '相談', 'そうだん', 'TƯƠNG ĐÀM', 'Bàn bạc, trao đổi', 1, 2, 1.9, 18 * hr),
					mkCard('seed-ma-6', 'vocab', 'vocab_seikyuu', '請求', 'せいきゅう', 'THỈNH CẦU', 'Yêu cầu thanh toán', 0, 0, 0, 0)
				]
			: params.variant === 'hoang_nam_n4'
				? [
						mkCard('seed-hn-1', 'vocab', 'vocab_seiten', '晴天', 'せいてん', 'TÌNH THIÊN', 'Trời quang mây tạnh', 2, 7, 24.0, 20 * day),
						mkCard('seed-hn-2', 'vocab', 'vocab_todokeru', '届ける', 'とどける', 'GIỚI', 'Giao nộp tới tận nơi', 2, 5, 6.2, -4 * hr, true),
						mkCard('seed-hn-3', 'grammar', 'gram_tara_cond', '〜たら', 'たら', '', 'Nếu / Sau khi...', 2, 4, 9.5, 7 * day),
						mkCard('seed-hn-4', 'kanji', '待', '待', 'タイ・まつ', 'ĐÃI', 'Chờ đợi, kỳ vọng', 1, 2, 2.0, 12 * hr)
					]
				: [
						mkCard('seed-ad-1', 'vocab', 'vocab_nihongo', '日本語', 'にほんご', 'NHẬT BẢN NGỮ', 'Tiếng Nhật', 2, 12, 95.0, 80 * day),
						mkCard('seed-ad-2', 'vocab', 'vocab_benkyou', '勉強', 'べんきょう', 'MIỄN CƯỜNG', 'Học tập, nghiên cứu', 2, 9, 42.0, 35 * day),
						mkCard('seed-ad-3', 'vocab', 'vocab_seiketsu', '清潔', 'せいけつ', 'THANH KHIẾT', 'Sạch sẽ, tinh tươm', 2, 5, 14.0, 11 * day)
					];

	const streakLen = params.variant === 'minh_anh_n3' ? 5 : params.variant === 'hoang_nam_n4' ? 3 : 4;
	const dailyStats: DailyStudySession[] = [];
	for (let i = streakLen - 1; i >= 0; i--) {
		const d = new Date(nowMs - i * day);
		const dateLocal = formatLocalDate(d);
		const done = 16 + ((i * 3) % 10);
		dailyStats.push({
			id: `session-${params.userId}-${dateLocal}`,
			userId: params.userId,
			studyDateLocal: dateLocal,
			sessionMode: 'daily_15min',
			plannedQuota: { dueFsrsCount: 14, ghostAndLeechCount: 4, graphNewCount: 2 },
			completedCount: done,
			correctCount: Math.max(1, Math.round(done * 0.9)),
			targetCount: 20,
			durationSeconds: done * 36,
			avgRetrievabilityBefore: 0.86,
			avgRetrievabilityAfter: 0.94,
			completedAt: d.toISOString(),
			createdAt: d.toISOString(),
			updatedAt: d.toISOString(),
			syncedAt: nowIso,
			deletedAt: null,
			version: 1,
			activeNum: 1,
			syncPending: 0
		});
	}

	const kanjiCopyLogs: KanjiCopybookSession[] = [
		{
			id: `copy-${params.userId}-1`,
			userId: params.userId,
			kanji: params.variant === 'hoang_nam_n4' ? '待' : '青',
			sourceMode: 'studio_10',
			status: 'completed',
			completedCells: 10,
			totalCells: 10,
			stage3AvgAccuracy: params.variant === 'hoang_nam_n4' ? 84 : 93,
			stage3HintsUsed: 0,
			derivedFsrsRating: 4,
			createdAt: nowIso,
			updatedAt: nowIso,
			syncedAt: nowIso,
			deletedAt: null,
			version: 1
		}
	];

	const examAttempts: JlptExamAttempt[] = [
		{
			id: `exam-${params.userId}-1`,
			userId: params.userId,
			examId: `jlpt-${params.jlptLevel.toLowerCase()}-mock-1`,
			examTitleVi: `Đề thi thử JLPT ${params.jlptLevel} Chuẩn CBT #1`,
			jlptLevel: params.jlptLevel,
			status: 'completed',
			remainingSeconds: 420,
			answersMap: { q1: 'A', q2: 'C', q3: 'B' },
			totalScore: params.variant === 'hoang_nam_n4' ? 118 : 142,
			maxScore: 180,
			passed: true,
			isPassed: true,
			submittedAt: new Date(nowMs - 2 * day).toISOString(),
			createdAt: new Date(nowMs - 2 * day).toISOString(),
			updatedAt: new Date(nowMs - 2 * day).toISOString(),
			syncedAt: nowIso,
			deletedAt: null,
			version: 1
		}
	];

	return {
		...createEmptyStudyDatasetSnapshot(),
		notebooks: [baseFolder, customFolder],
		srsCards,
		dailyStats,
		kanjiCopyLogs,
		examAttempts,
		uiPrefs: {
			...createDefaultUserSettings(nowIso),
			id: 'default',
			userId: params.userId,
			displayName: params.displayName,
			targetJlptLevel: params.jlptLevel,
			streakDays: streakLen,
			lastStudyDateLocal: formatLocalDate(params.now),
			syncedAt: nowIso,
			syncPending: 0
		}
	};
}

let vaultSeedInFlight: Promise<void> | null = null;
let dummyPbkdf2RecordPromise: Promise<{
	passwordIterations: number;
	passwordSaltB64: string;
	passwordHashB64: string;
}> | null = null;

async function getDummyPbkdf2Record() {
	if (!dummyPbkdf2RecordPromise) {
		dummyPbkdf2RecordPromise = hashPasswordPbkdf2('DuroDummyConstantTimeGuard!2026');
	}
	return dummyPbkdf2RecordPromise;
}

/**
 * Idempotently seeds the Local Browser Auth Vault (`admin@duro.local` + 2 sample learners
 * with realistic FSRS v5 snapshots & `system.bootstrap_admin` audit log) for GitHub Pages
 * Static SPA (`local_vault` mode).
 * Performs all Web Crypto PBKDF2 derivations strictly OUTSIDE `duroDb.transaction(...)`.
 */
export async function ensureLocalVaultSeeded(): Promise<void> {
	if (!hasIndexedDb()) return;
	if (vaultSeedInFlight) return vaultSeedInFlight;

	vaultSeedInFlight = Dexie.ignoreTransaction(() =>
		(async () => {
			const now = new Date();
			const nowIso = now.toISOString();

			// Always ensure billing_config exists in Dexie v4 even on upgraded DBs
			const existingBilling = await duroDb.localSystemSettings.get(BILLING_CONFIG_SETTING_KEY);
			if (!existingBilling) {
				const defaultSetting: LocalSystemSettingRecord = {
					key: BILLING_CONFIG_SETTING_KEY,
					valueJson: JSON.stringify(DEFAULT_BILLING_SETTINGS),
					configVersion: 1,
					updatedBy: 'system@duro.local',
					updatedAt: nowIso
				};
				await duroDb.localSystemSettings.put(defaultSetting);
			}

			const existingCount = await duroDb.localAccounts.count();
			if (existingCount > 0) return;

			const day = 86_400_000;

			// Derive 3 salted PBKDF2-HMAC-SHA256 password hashes OUTSIDE IDBTransaction
			const [adminPw, learner1Pw, learner2Pw] = await Promise.all([
				hashPasswordPbkdf2(DEMO_ADMIN_PASSWORD),
				hashPasswordPbkdf2(DEMO_LEARNER_PASSWORD),
				hashPasswordPbkdf2(DEMO_LEARNER_PASSWORD)
			]);

			const adminId = 'usr_demo_admin';
			const learner1Id = 'usr_demo_minh_anh';
			const learner2Id = 'usr_demo_hoang_nam';

			const adminCreatedIso = new Date(now.getTime() - 14 * day).toISOString();
			const l1CreatedIso = new Date(now.getTime() - 5 * day).toISOString();
			const l2CreatedIso = new Date(now.getTime() - 3 * day).toISOString();
			const l1ProExpiresIso = new Date(now.getTime() + 30 * day).toISOString();

			const accounts: LocalVaultAccount[] = [
				{
					id: adminId,
					email: DEMO_ADMIN_EMAIL,
					emailNormalized: DEMO_ADMIN_EMAIL,
					displayName: 'Quản trị viên Duro (Demo)',
					role: 'admin',
					status: 'active',
					targetJlptLevel: 'N2',
					...adminPw,
					authProviders: ['password', 'demo'],
					emailVerified: true,
					isDemoAccountNum: 1,
					activeStatusNum: 1,
					planTier: 'ultra',
					planStatus: 'active',
					planStartedAt: adminCreatedIso,
					planExpiresAt: null,
					planSource: 'system',
					planNote: 'Tài khoản Quản trị viên Ultra Vĩnh viễn',
					lastLoginAt: nowIso,
					lastActiveAt: nowIso,
					lastSyncAt: nowIso,
					syncSeq: 1,
					createdAt: adminCreatedIso,
					updatedAt: nowIso
				},
				{
					id: learner1Id,
					email: DEMO_LEARNER_EMAIL,
					emailNormalized: DEMO_LEARNER_EMAIL,
					displayName: 'Nguyễn Minh Anh',
					role: 'user',
					status: 'active',
					targetJlptLevel: 'N3',
					...learner1Pw,
					authProviders: ['password', 'demo'],
					emailVerified: true,
					isDemoAccountNum: 1,
					activeStatusNum: 1,
					planTier: 'pro',
					planStatus: 'active',
					planStartedAt: l1CreatedIso,
					planExpiresAt: l1ProExpiresIso,
					planSource: 'admin_grant',
					planGrantedBy: DEMO_ADMIN_EMAIL,
					planNote: 'Gói Pro Demo 30 ngày',
					lastLoginAt: new Date(now.getTime() - 6 * 3_600_000).toISOString(),
					lastActiveAt: new Date(now.getTime() - 2 * 3_600_000).toISOString(),
					lastSyncAt: new Date(now.getTime() - 2 * 3_600_000).toISOString(),
					syncSeq: 3,
					createdAt: l1CreatedIso,
					updatedAt: nowIso
				},
				{
					id: learner2Id,
					email: DEMO_LEARNER_2_EMAIL,
					emailNormalized: DEMO_LEARNER_2_EMAIL,
					displayName: 'Trần Hoàng Nam',
					role: 'user',
					status: 'active',
					targetJlptLevel: 'N4',
					...learner2Pw,
					authProviders: ['password', 'demo'],
					emailVerified: true,
					isDemoAccountNum: 1,
					activeStatusNum: 1,
					planTier: 'free',
					planStatus: 'active',
					planStartedAt: l2CreatedIso,
					planExpiresAt: null,
					planSource: 'system',
					lastLoginAt: new Date(now.getTime() - 18 * 3_600_000).toISOString(),
					lastActiveAt: new Date(now.getTime() - 12 * 3_600_000).toISOString(),
					lastSyncAt: new Date(now.getTime() - 12 * 3_600_000).toISOString(),
					syncSeq: 2,
					createdAt: l2CreatedIso,
					updatedAt: nowIso
				}
			];

			const adminDataset = buildSeededLearnerDataset({
				userId: adminId,
				displayName: 'Quản trị viên Duro (Demo)',
				jlptLevel: 'N2',
				variant: 'admin_n2',
				now
			});
			const l1Dataset = buildSeededLearnerDataset({
				userId: learner1Id,
				displayName: 'Nguyễn Minh Anh',
				jlptLevel: 'N3',
				variant: 'minh_anh_n3',
				now
			});
			const l2Dataset = buildSeededLearnerDataset({
				userId: learner2Id,
				displayName: 'Trần Hoàng Nam',
				jlptLevel: 'N4',
				variant: 'hoang_nam_n4',
				now
			});

			const snapshots: LocalAccountSnapshotRecord[] = [
				{
					accountId: adminId,
					backendMode: 'local_vault',
					dirtySyncNum: 0,
					serverSeq: 1,
					dataset: adminDataset,
					summary: computeUserStudySummary(adminDataset, now),
					savedAt: nowIso,
					updatedAt: nowIso
				},
				{
					accountId: learner1Id,
					backendMode: 'local_vault',
					dirtySyncNum: 0,
					serverSeq: 3,
					dataset: l1Dataset,
					summary: computeUserStudySummary(l1Dataset, now),
					savedAt: nowIso,
					updatedAt: nowIso
				},
				{
					accountId: learner2Id,
					backendMode: 'local_vault',
					dirtySyncNum: 0,
					serverSeq: 2,
					dataset: l2Dataset,
					summary: computeUserStudySummary(l2Dataset, now),
					savedAt: nowIso,
					updatedAt: nowIso
				}
			];

			const bootstrapAudit: LocalAdminAuditLogRecord = {
				id: 'aud_bootstrap_local_vault',
				actorUserId: null,
				actorUserIdKey: '',
				actorName: 'Hệ thống Duro',
				actorEmail: 'system@duro.local',
				action: 'system.bootstrap_admin',
				targetUserId: adminId,
				targetUserIdKey: adminId,
				targetName: 'Quản trị viên Duro (Demo)',
				targetEmail: DEMO_ADMIN_EMAIL,
				summaryVi:
					'Khởi tạo tài khoản Quản trị viên Demo mặc định (PBKDF2-HMAC-SHA256) trên Local Browser Auth Vault.',
				reasonVi: 'Tự động kích hoạt chế độ Static SPA / Local-First',
				metadataJson: JSON.stringify({
					seededLearners: 2,
					pbkdf2Iterations: LOCAL_VAULT_PBKDF2_ITERATIONS
				}),
				createdAt: adminCreatedIso
			};

			await duroDb.transaction(
				'rw',
				[duroDb.localAccounts, duroDb.localAccountSnapshots, duroDb.localAuditLogs],
				async () => {
					if ((await duroDb.localAccounts.count()) > 0) return;
					await duroDb.localAccounts.bulkPut(accounts);
					await duroDb.localAccountSnapshots.bulkPut(snapshots);
					await duroDb.localAuditLogs.put(bootstrapAudit);
				}
			);
		})()
	).finally(() => {
		vaultSeedInFlight = null;
	});

	return vaultSeedInFlight;
}

export async function localVaultRegister(
	input: AuthRegisterRequest
): Promise<AuthSessionResponse> {
	await ensureLocalVaultSeeded();

	const billingRec = await getLocalBillingSettingsRecord();
	if (!billingRec.settings.registrationEnabled) {
		throw makeVaultProblemError(
			403,
			'AUTH_REGISTRATION_DISABLED',
			'Đăng ký tài khoản tạm đóng',
			'Quản trị viên đang tạm khóa chức năng đăng ký tài khoản mới. Vui lòng quay lại sau.'
		);
	}

	const emailNorm = normalizeVaultEmail(input.email ?? '');
	const displayName = validateDisplayName(input.displayName);
	const password = input.password ?? '';
	const jlptLevel = normalizeJlptLevel(input.targetJlptLevel, 'N3');

	if (!EMAIL_RE.test(emailNorm) || password.length < 8) {
		throw makeVaultProblemError(
			400,
			'AUTH_INVALID_INPUT',
			'Dữ liệu đăng ký không hợp lệ',
			'Vui lòng nhập họ tên (2–100 ký tự), email hợp lệ và mật khẩu từ 8 ký tự trở lên.'
		);
	}

	const precheck = await duroDb.localAccounts
		.where('emailNormalized')
		.equals(emailNorm)
		.first();
	if (precheck) {
		throw makeVaultProblemError(
			409,
			'AUTH_EMAIL_EXISTS',
			'Email đã được sử dụng',
			'Địa chỉ email này đã được đăng ký. Vui lòng đăng nhập hoặc dùng email khác.'
		);
	}

	// Execute Web Crypto PBKDF2 + SHA-256 token hashing OUTSIDE IDBTransaction
	const [pwHash, tokenPair] = await Promise.all([
		hashPasswordPbkdf2(password),
		createOpaqueSessionTokenPair()
	]);

	const now = new Date();
	const nowIso = now.toISOString();
	const expiresIso = new Date(now.getTime() + LOCAL_VAULT_SESSION_TTL_MS).toISOString();
	const accountId = makeVaultId('usr');

	const account: LocalVaultAccount = {
		id: accountId,
		email: emailNorm,
		emailNormalized: emailNorm,
		displayName,
		role: 'user',
		status: 'active',
		targetJlptLevel: jlptLevel,
		...pwHash,
		authProviders: ['password'],
		emailVerified: true,
		isDemoAccountNum: 0,
		activeStatusNum: 1,
		planTier: 'free',
		planStatus: 'active',
		planStartedAt: nowIso,
		planExpiresAt: null,
		planSource: 'system',
		lastLoginAt: nowIso,
		lastActiveAt: nowIso,
		lastSyncAt: nowIso,
		syncSeq: 0,
		createdAt: nowIso,
		updatedAt: nowIso
	};

	const session: LocalVaultSessionRecord = {
		id: tokenPair.tokenSha256,
		accountId,
		revokedNum: 0,
		revokedAt: null,
		expiresAt: expiresIso,
		lastSeenAt: nowIso,
		createdAt: nowIso
	};

	await duroDb.transaction(
		'rw',
		[duroDb.localAccounts, duroDb.localVaultSessions],
		async () => {
			const raceCheck = await duroDb.localAccounts
				.where('emailNormalized')
				.equals(emailNorm)
				.first();
			if (raceCheck) {
				throw makeVaultProblemError(
					409,
					'AUTH_EMAIL_EXISTS',
					'Email đã được sử dụng',
					'Địa chỉ email này đã được đăng ký. Vui lòng đăng nhập hoặc dùng email khác.'
				);
			}
			await duroDb.localAccounts.add(account);
			await duroDb.localVaultSessions.put(session);
		}
	);

	const user = toAuthUserFromVaultAccount(account);
	const entitlements = await getLocalEffectiveEntitlements(user, now);

	return {
		user,
		sessionToken: tokenPair.rawToken,
		expiresAt: expiresIso,
		entitlements
	};
}

export async function localVaultLogin(input: AuthLoginRequest): Promise<AuthSessionResponse> {
	await ensureLocalVaultSeeded();

	const emailNorm = normalizeVaultEmail(input.email ?? '');
	const password = input.password ?? '';

	if (!emailNorm || !password) {
		throw makeVaultProblemError(
			400,
			'AUTH_INVALID_INPUT',
			'Thiếu thông tin đăng nhập',
			'Vui lòng nhập đầy đủ địa chỉ email và mật khẩu.'
		);
	}

	const account = await duroDb.localAccounts
		.where('emailNormalized')
		.equals(emailNorm)
		.first();

	if (!account) {
		// Timing-enumeration defense: still run full 120k PBKDF2 derivation
		const dummy = await getDummyPbkdf2Record();
		await verifyPasswordPbkdf2(password, dummy);
		throw makeVaultProblemError(
			401,
			'AUTH_INVALID_CREDENTIALS',
			'Sai email hoặc mật khẩu',
			'Email hoặc mật khẩu không chính xác. Vui lòng kiểm tra lại.'
		);
	}

	const isValid = await verifyPasswordPbkdf2(password, account);
	if (!isValid) {
		throw makeVaultProblemError(
			401,
			'AUTH_INVALID_CREDENTIALS',
			'Sai email hoặc mật khẩu',
			'Email hoặc mật khẩu không chính xác. Vui lòng kiểm tra lại.'
		);
	}

	if (account.status === 'suspended') {
		throw makeVaultProblemError(
			403,
			'AUTH_ACCOUNT_SUSPENDED',
			'Tài khoản đang bị tạm khóa',
			account.suspendedReason
				? `Tài khoản của bạn đang bị tạm khóa: ${account.suspendedReason}`
				: 'Tài khoản của bạn đã bị quản trị viên tạm khóa.'
		);
	}

	const tokenPair = await createOpaqueSessionTokenPair();
	const now = new Date();
	const nowIso = now.toISOString();
	const expiresIso = new Date(now.getTime() + LOCAL_VAULT_SESSION_TTL_MS).toISOString();

	const session: LocalVaultSessionRecord = {
		id: tokenPair.tokenSha256,
		accountId: account.id,
		revokedNum: 0,
		revokedAt: null,
		expiresAt: expiresIso,
		lastSeenAt: nowIso,
		createdAt: nowIso
	};

	let updatedAccount: LocalVaultAccount = {
		...account,
		lastLoginAt: nowIso,
		lastActiveAt: nowIso,
		updatedAt: nowIso
	};

	await duroDb.transaction(
		'rw',
		[duroDb.localAccounts, duroDb.localVaultSessions],
		async () => {
			const fresh = await duroDb.localAccounts.get(account.id);
			if (!fresh || fresh.status === 'suspended') {
				throw makeVaultProblemError(
					403,
					'AUTH_ACCOUNT_SUSPENDED',
					'Tài khoản đang bị tạm khóa',
					'Tài khoản của bạn đã bị quản trị viên tạm khóa.'
				);
			}
			updatedAccount = {
				...fresh,
				lastLoginAt: nowIso,
				lastActiveAt: nowIso,
				updatedAt: nowIso
			};
			await duroDb.localAccounts.put(updatedAccount);
			await duroDb.localVaultSessions.put(session);
		}
	);

	const user = toAuthUserFromVaultAccount(updatedAccount);
	const entitlements = await getLocalEffectiveEntitlements(user, now);

	return {
		user,
		sessionToken: tokenPair.rawToken,
		expiresAt: expiresIso,
		entitlements
	};
}

export async function localVaultResolveSession(
	rawToken: string | null | undefined
): Promise<{ user: AuthUser; expiresAt: string; entitlements: EffectiveEntitlements } | null> {
	if (!hasIndexedDb() || !rawToken) return null;
	await ensureLocalVaultSeeded();

	const tokenHash = await sha256Hex(rawToken);
	const session = await duroDb.localVaultSessions.get(tokenHash);
	if (!session || session.revokedNum === 1 || session.revokedAt) {
		return null;
	}
	if (Date.parse(session.expiresAt) <= Date.now()) {
		return null;
	}

	const account = await duroDb.localAccounts.get(session.accountId);
	if (!account || account.status !== 'active') {
		return null;
	}

	const now = new Date();
	const nowIso = now.toISOString();
	await duroDb.transaction(
		'rw',
		[duroDb.localVaultSessions, duroDb.localAccounts],
		async () => {
			await duroDb.localVaultSessions.update(tokenHash, { lastSeenAt: nowIso });
			await duroDb.localAccounts.update(account.id, { lastActiveAt: nowIso });
		}
	);

	const user = toAuthUserFromVaultAccount({ ...account, lastActiveAt: nowIso });
	const entitlements = await getLocalEffectiveEntitlements(user, now);

	return {
		user,
		expiresAt: session.expiresAt,
		entitlements
	};
}

export async function localVaultLogout(rawToken: string | null | undefined): Promise<void> {
	if (!hasIndexedDb() || !rawToken) return;
	const tokenHash = await sha256Hex(rawToken);
	const nowIso = new Date().toISOString();
	await duroDb.localVaultSessions.update(tokenHash, {
		revokedNum: 1,
		revokedAt: nowIso
	});
}

export async function localVaultUpdateProfile(
	accountId: string,
	patch: AuthUpdateProfileRequest
): Promise<AuthUser> {
	const validatedName =
		patch.displayName !== undefined ? validateDisplayName(patch.displayName) : undefined;
	const validatedAvatar =
		patch.avatarUrl !== undefined ? validateAvatarUrl(patch.avatarUrl) : undefined;
	const nowIso = new Date().toISOString();
	return duroDb.transaction('rw', [duroDb.localAccounts], async () => {
		const existing = await duroDb.localAccounts.get(accountId);
		if (!existing) {
			throw makeVaultProblemError(
				404,
				'ADMIN_USER_NOT_FOUND',
				'Không tìm thấy người dùng',
				'Tài khoản người dùng không tồn tại hoặc đã bị xóa.'
			);
		}
		const nextDisplayName = validatedName ?? existing.displayName;
		const nextJlpt =
			patch.targetJlptLevel !== undefined
				? normalizeJlptLevel(patch.targetJlptLevel, existing.targetJlptLevel)
				: existing.targetJlptLevel;

		const updated: LocalVaultAccount = {
			...existing,
			displayName: nextDisplayName,
			targetJlptLevel: nextJlpt,
			avatarUrl:
				patch.avatarUrl !== undefined ? (validatedAvatar || undefined) : existing.avatarUrl,
			lastActiveAt: nowIso,
			updatedAt: nowIso
		};
		await duroDb.localAccounts.put(updated);
		return toAuthUserFromVaultAccount(updated);
	});
}

export async function localVaultChangePassword(
	accountId: string,
	input: AuthChangePasswordRequest
): Promise<AuthSessionResponse> {
	const account = await duroDb.localAccounts.get(accountId);
	if (!account) {
		throw makeVaultProblemError(
			401,
			'AUTH_REQUIRED',
			'Yêu cầu đăng nhập',
			'Vui lòng đăng nhập lại để đổi mật khẩu.'
		);
	}

	if (!input.newPassword || input.newPassword.length < 8) {
		throw makeVaultProblemError(
			400,
			'AUTH_INVALID_INPUT',
			'Mật khẩu mới chưa đủ mạnh',
			'Mật khẩu mới cần có tối thiểu 8 ký tự.'
		);
	}

	const validCurrent = await verifyPasswordPbkdf2(input.currentPassword ?? '', account);
	if (!validCurrent) {
		throw makeVaultProblemError(
			401,
			'AUTH_INVALID_CREDENTIALS',
			'Mật khẩu hiện tại không đúng',
			'Mật khẩu hiện tại không chính xác. Vui lòng kiểm tra lại.'
		);
	}

	const [newPw, rotatedToken] = await Promise.all([
		hashPasswordPbkdf2(input.newPassword),
		createOpaqueSessionTokenPair()
	]);

	const now = new Date();
	const nowIso = now.toISOString();
	const expiresIso = new Date(now.getTime() + LOCAL_VAULT_SESSION_TTL_MS).toISOString();

	let updatedAccount: LocalVaultAccount = account;
	await duroDb.transaction(
		'rw',
		[duroDb.localAccounts, duroDb.localVaultSessions],
		async () => {
			const fresh = await duroDb.localAccounts.get(accountId);
			if (!fresh) {
				throw makeVaultProblemError(
					404,
					'ADMIN_USER_NOT_FOUND',
					'Không tìm thấy người dùng',
					'Tài khoản người dùng không tồn tại.'
				);
			}
			updatedAccount = {
				...fresh,
				...newPw,
				updatedAt: nowIso,
				lastActiveAt: nowIso
			};
			await duroDb.localAccounts.put(updatedAccount);

			// Revoke all previous sessions for this user and issue the rotated session
			const oldSessions = await duroDb.localVaultSessions
				.where('accountId')
				.equals(accountId)
				.toArray();
			for (const s of oldSessions) {
				if (s.revokedNum === 0) {
					await duroDb.localVaultSessions.update(s.id, {
						revokedNum: 1,
						revokedAt: nowIso
					});
				}
			}

			await duroDb.localVaultSessions.put({
				id: rotatedToken.tokenSha256,
				accountId,
				revokedNum: 0,
				revokedAt: null,
				expiresAt: expiresIso,
				lastSeenAt: nowIso,
				createdAt: nowIso
			});
		}
	);

	const user = toAuthUserFromVaultAccount(updatedAccount);
	const entitlements = await getLocalEffectiveEntitlements(user, now);

	return {
		user,
		sessionToken: rotatedToken.rawToken,
		expiresAt: expiresIso,
		entitlements
	};
}

export async function localVaultSaveAccountSnapshot(
	accountId: string,
	dataset: StudyDatasetSnapshot,
	backendMode: AuthRuntimeMode,
	options: {
		dirtySync?: boolean;
		serverSeq?: number;
		now?: Date;
	} = {}
): Promise<LocalAccountSnapshotRecord> {
	const now = options.now ?? new Date();
	const nowIso = now.toISOString();
	const plainDataset = toPlainCloneable(dataset);
	const summary = computeUserStudySummary(plainDataset, now);

	if (!hasIndexedDb()) {
		return {
			accountId,
			backendMode,
			dirtySyncNum: options.dirtySync ? 1 : 0,
			serverSeq: options.serverSeq ?? (backendMode === 'local_vault' ? 1 : 0),
			dataset: plainDataset,
			summary,
			savedAt: nowIso,
			updatedAt: nowIso
		};
	}

	let savedRecord!: LocalAccountSnapshotRecord;
	await duroDb.transaction(
		'rw',
		[duroDb.localAccountSnapshots, duroDb.localAccounts],
		async () => {
			const existing = await duroDb.localAccountSnapshots.get(accountId);
			const resolvedSeq =
				options.serverSeq !== undefined
					? options.serverSeq
					: backendMode === 'local_vault'
						? (existing?.serverSeq ?? 0) + 1
						: (existing?.serverSeq ?? 0);

			savedRecord = {
				accountId,
				backendMode,
				dirtySyncNum: options.dirtySync ? 1 : 0,
				serverSeq: resolvedSeq,
				dataset: plainDataset,
				summary,
				savedAt: nowIso,
				updatedAt: nowIso
			};

			await duroDb.localAccountSnapshots.put(savedRecord);
			if (backendMode === 'local_vault') {
				const acc = await duroDb.localAccounts.get(accountId);
				if (acc) {
					await duroDb.localAccounts.update(accountId, {
						lastSyncAt: nowIso,
						lastActiveAt: nowIso,
						syncSeq: resolvedSeq,
						updatedAt: nowIso
					});
				}
			}
		}
	);

	return savedRecord;
}

export async function localVaultGetAccountSnapshot(
	accountId: string
): Promise<LocalAccountSnapshotRecord | undefined> {
	if (!hasIndexedDb()) return undefined;
	return duroDb.localAccountSnapshots.get(accountId);
}

/**
 * Helper used by `adminClient` in `local_vault` mode to create a brand-new user or admin account
 * with PBKDF2-HMAC-SHA256 hashing outside IndexedDB transactions.
 */
export async function createVaultAccountRecord(params: {
	email: string;
	displayName: string;
	password: string;
	role: UserRole;
	targetJlptLevel?: string;
}): Promise<{ account: LocalVaultAccount; snapshot: LocalAccountSnapshotRecord }> {
	const emailNorm = normalizeVaultEmail(params.email ?? '');
	const displayName = validateDisplayName(params.displayName);
	const password = params.password ?? '';
	const role: UserRole = params.role === 'admin' ? 'admin' : 'user';
	const jlptLevel = normalizeJlptLevel(params.targetJlptLevel, 'N3');

	if (!EMAIL_RE.test(emailNorm) || password.length < 8) {
		throw makeVaultProblemError(
			400,
			'AUTH_INVALID_INPUT',
			'Thông tin người dùng không hợp lệ',
			'Vui lòng nhập họ tên (2–100 ký tự), email hợp lệ và mật khẩu từ 8 ký tự trở lên.'
		);
	}

	const pwHash = await hashPasswordPbkdf2(password);
	const now = new Date();
	const nowIso = now.toISOString();
	const accountId = makeVaultId('usr');

	const account: LocalVaultAccount = {
		id: accountId,
		email: emailNorm,
		emailNormalized: emailNorm,
		displayName,
		role,
		status: 'active',
		targetJlptLevel: jlptLevel,
		...pwHash,
		authProviders: ['password'],
		emailVerified: true,
		isDemoAccountNum: 0,
		activeStatusNum: 1,
		planTier: role === 'admin' ? 'ultra' : 'free',
		planStatus: 'active',
		planStartedAt: nowIso,
		planExpiresAt: null,
		planSource: 'system',
		lastLoginAt: null,
		lastActiveAt: null,
		lastSyncAt: nowIso,
		syncSeq: 0,
		createdAt: nowIso,
		updatedAt: nowIso
	};

	const emptyDataset = createEmptyStudyDatasetSnapshot();
	emptyDataset.uiPrefs = {
		...createDefaultUserSettings(nowIso),
		id: 'default',
		userId: accountId,
		displayName,
		targetJlptLevel: jlptLevel,
		streakDays: 0,
		lastStudyDateLocal: null
	};

	const snapshot: LocalAccountSnapshotRecord = {
		accountId,
		backendMode: 'local_vault',
		dirtySyncNum: 0,
		serverSeq: 0,
		dataset: emptyDataset,
		summary: computeUserStudySummary(emptyDataset, now),
		savedAt: nowIso,
		updatedAt: nowIso
	};

	return { account, snapshot };
}

// =============================================================================
// Local Billing Settings, Usage Counters & Redeem Codes (Dexie v4)
// =============================================================================

export async function getLocalBillingSettingsRecord(): Promise<{
	settings: BillingSettings;
	configVersion: number;
	updatedAt: string;
	updatedBy: string;
}> {
	const nowIso = new Date().toISOString();
	if (!hasIndexedDb()) {
		return {
			settings: toPlainCloneable(DEFAULT_BILLING_SETTINGS),
			configVersion: 1,
			updatedAt: nowIso,
			updatedBy: 'system@duro.local'
		};
	}

	const row = await duroDb.localSystemSettings.get(BILLING_CONFIG_SETTING_KEY);
	if (!row) {
		const initial: LocalSystemSettingRecord = {
			key: BILLING_CONFIG_SETTING_KEY,
			valueJson: JSON.stringify(DEFAULT_BILLING_SETTINGS),
			configVersion: 1,
			updatedBy: 'system@duro.local',
			updatedAt: nowIso
		};
		await duroDb.localSystemSettings.put(initial);
		return {
			settings: toPlainCloneable(DEFAULT_BILLING_SETTINGS),
			configVersion: 1,
			updatedAt: nowIso,
			updatedBy: initial.updatedBy ?? 'system@duro.local'
		};
	}

	try {
		const parsed = JSON.parse(row.valueJson) as Partial<BillingSettings>;
		return {
			settings: normalizeBillingSettings(parsed),
			configVersion: Math.max(1, row.configVersion || 1),
			updatedAt: row.updatedAt || nowIso,
			updatedBy: row.updatedBy || 'system@duro.local'
		};
	} catch {
		return {
			settings: toPlainCloneable(DEFAULT_BILLING_SETTINGS),
			configVersion: Math.max(1, row.configVersion || 1),
			updatedAt: row.updatedAt || nowIso,
			updatedBy: row.updatedBy || 'system@duro.local'
		};
	}
}

function getIsoWeekKey(now: Date): string {
	const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
	const dayNum = d.getUTCDay() || 7;
	d.setUTCDate(d.getUTCDate() + 4 - dayNum);
	const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
	const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
	return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function getLocalPeriodKeys(now: Date): { day: string; week: string; month: string } {
	const yyyy = now.getUTCFullYear();
	const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
	const dd = String(now.getUTCDate()).padStart(2, '0');
	return {
		day: `${yyyy}-${mm}-${dd}`,
		week: getIsoWeekKey(now),
		month: `${yyyy}-${mm}`
	};
}

interface StoredUsageBucket {
	dayKey: string;
	weekKey: string;
	monthKey: string;
	aiCreditsToday: number;
	aiCreditsMonth: number;
	kanjiPdfPagesToday: number;
	leechSessionsWeek: number;
	srsRecallSessionsWeek: number;
}

function readAllUsageBuckets(): Record<string, StoredUsageBucket> {
	if (typeof localStorage === 'undefined') return {};
	try {
		const raw = localStorage.getItem(LOCAL_USAGE_STORAGE_KEY);
		if (!raw) return {};
		const parsed = JSON.parse(raw) as Record<string, StoredUsageBucket>;
		return parsed && typeof parsed === 'object' ? parsed : {};
	} catch {
		return {};
	}
}

export function getLocalUsageSnapshot(
	userId: string | null | undefined,
	now: Date = new Date()
): UsageSnapshot {
	const subject = userId?.trim() ? `usr:${userId.trim()}` : 'guest';
	const keys = getLocalPeriodKeys(now);
	const bucket = readAllUsageBuckets()[subject];
	if (!bucket) return createEmptyUsageSnapshot();
	return {
		aiCreditsToday: bucket.dayKey === keys.day ? Math.max(0, bucket.aiCreditsToday || 0) : 0,
		aiCreditsMonth: bucket.monthKey === keys.month ? Math.max(0, bucket.aiCreditsMonth || 0) : 0,
		kanjiPdfPagesToday:
			bucket.dayKey === keys.day ? Math.max(0, bucket.kanjiPdfPagesToday || 0) : 0,
		leechSessionsWeek:
			bucket.weekKey === keys.week ? Math.max(0, bucket.leechSessionsWeek || 0) : 0,
		srsRecallSessionsWeek:
			bucket.weekKey === keys.week ? Math.max(0, bucket.srsRecallSessionsWeek || 0) : 0
	};
}

export function recordLocalUsageMetric(
	userId: string | null | undefined,
	metric: 'aiCredits' | 'kanjiPdfPages' | 'leechSessions' | 'srsRecallSessions',
	delta = 1,
	now: Date = new Date()
): UsageSnapshot {
	const subject = userId?.trim() ? `usr:${userId.trim()}` : 'guest';
	const keys = getLocalPeriodKeys(now);
	const all = readAllUsageBuckets();
	const current = getLocalUsageSnapshot(userId, now);
	const inc = Math.max(0, Math.round(delta));

	const next: StoredUsageBucket = {
		dayKey: keys.day,
		weekKey: keys.week,
		monthKey: keys.month,
		aiCreditsToday: current.aiCreditsToday + (metric === 'aiCredits' ? inc : 0),
		aiCreditsMonth: current.aiCreditsMonth + (metric === 'aiCredits' ? inc : 0),
		kanjiPdfPagesToday: current.kanjiPdfPagesToday + (metric === 'kanjiPdfPages' ? inc : 0),
		leechSessionsWeek: current.leechSessionsWeek + (metric === 'leechSessions' ? inc : 0),
		srsRecallSessionsWeek:
			current.srsRecallSessionsWeek + (metric === 'srsRecallSessions' ? inc : 0)
	};
	all[subject] = next;
	if (typeof localStorage !== 'undefined') {
		try {
			localStorage.setItem(LOCAL_USAGE_STORAGE_KEY, JSON.stringify(all));
		} catch {
			// Ignore quota errors
		}
	}
	return {
		aiCreditsToday: next.aiCreditsToday,
		aiCreditsMonth: next.aiCreditsMonth,
		kanjiPdfPagesToday: next.kanjiPdfPagesToday,
		leechSessionsWeek: next.leechSessionsWeek,
		srsRecallSessionsWeek: next.srsRecallSessionsWeek
	};
}

export async function getLocalEffectiveEntitlements(
	user: AuthUser | null | undefined,
	now: Date = new Date()
): Promise<EffectiveEntitlements> {
	const rec = await getLocalBillingSettingsRecord();
	const usage = getLocalUsageSnapshot(user?.id ?? null, now);
	return resolveLocalEntitlements(rec.settings, rec.configVersion, user, usage, now);
}

export function normalizeRedeemCode(raw: string): string {
	return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export function generateLocalRedeemCode(planTier: PlanTier): string {
	const bytes = new Uint8Array(6);
	crypto.getRandomValues(bytes);
	const h = bytesToHex(bytes).toUpperCase();
	const prefix = planTier === 'ultra' ? 'ULT' : 'PRO';
	return `DURO-${prefix}-${h.slice(0, 4)}-${h.slice(4, 8)}-${h.slice(8, 12)}`;
}

export async function localVaultRedeemCode(
	accountId: string,
	rawCode: string,
	now: Date = new Date()
): Promise<RedeemCodeResponse> {
	await ensureLocalVaultSeeded();
	const code = normalizeRedeemCode(rawCode ?? '');
	if (!code || code.length < 4) {
		throw makeVaultProblemError(
			400,
			'BILLING_INVALID_CODE',
			'Mã nâng cấp không hợp lệ',
			'Vui lòng nhập mã kích hoạt Pro/Ultra hợp lệ.'
		);
	}

	const nowIso = now.toISOString();

	const txResult = await duroDb.transaction(
		'rw',
		[duroDb.localAccounts, duroDb.localRedemptionCodes, duroDb.localBillingEvents],
		async (): Promise<{
			updatedUser: AuthUser;
			redeemedTier: PlanTier;
			redeemedDurationDays: number;
		}> => {
			const account = await duroDb.localAccounts.get(accountId);
			if (!account || account.status !== 'active') {
				throw makeVaultProblemError(
					401,
					'AUTH_REQUIRED',
					'Yêu cầu đăng nhập',
					'Vui lòng đăng nhập tài khoản hợp lệ để kích hoạt mã nâng cấp.'
				);
			}

			const codeRec = await duroDb.localRedemptionCodes.get(code);
			if (!codeRec) {
				throw makeVaultProblemError(
					404,
					'BILLING_CODE_NOT_FOUND',
					'Không tìm thấy mã nâng cấp',
					'Mã nâng cấp không tồn tại. Vui lòng kiểm tra lại ký tự.'
				);
			}
			if (codeRec.revokedAt || codeRec.isActiveNum === 0) {
				throw makeVaultProblemError(
					410,
					'BILLING_CODE_REVOKED',
					'Mã nâng cấp đã bị thu hồi',
					'Mã này đã bị quản trị viên thu hồi và không còn hiệu lực.'
				);
			}
			if (codeRec.expiresAt && Date.parse(codeRec.expiresAt) <= now.getTime()) {
				throw makeVaultProblemError(
					410,
					'BILLING_CODE_EXPIRED',
					'Mã nâng cấp đã hết hạn',
					'Mã này đã quá hạn sử dụng.'
				);
			}
			if (codeRec.usedCount >= codeRec.maxUses) {
				throw makeVaultProblemError(
					409,
					'BILLING_CODE_EXHAUSTED',
					'Mã nâng cấp đã hết lượt dùng',
					'Mã này đã đạt số lượt kích hoạt tối đa.'
				);
			}
			const existingUse = await duroDb.localBillingEvents
				.where('userId')
				.equals(accountId)
				.filter((ev) => ev.provider === 'redeem_code' && ev.externalRef === code)
				.first();
			if (existingUse) {
				throw makeVaultProblemError(
					409,
					'BILLING_CODE_ALREADY_USED',
					'Bạn đã dùng mã này',
					'Tài khoản của bạn đã kích hoạt mã nâng cấp này trước đó.'
				);
			}
			if (
				account.planTier === 'ultra' &&
				account.planStatus === 'active' &&
				codeRec.planTier === 'pro'
			) {
				throw makeVaultProblemError(
					409,
					'BILLING_ALREADY_ULTRA',
					'Bạn đã sở hữu gói Ultra Vĩnh viễn',
					'Tài khoản của bạn đã có gói Ultra Vĩnh viễn nên không cần kích hoạt thêm mã Pro.'
				);
			}

			const fromTier: PlanTier = account.planTier ?? 'free';
			const redeemedTier: PlanTier = codeRec.planTier;
			const redeemedDurationDays = codeRec.durationDays || (codeRec.planTier === 'pro' ? 30 : 0);

			let nextExpiresAt: string | null = null;
			if (codeRec.planTier === 'pro') {
				const currentExpMs =
					account.planTier === 'pro' &&
					account.planStatus === 'active' &&
					account.planExpiresAt
						? Math.max(now.getTime(), Date.parse(account.planExpiresAt) || now.getTime())
						: now.getTime();
				nextExpiresAt = new Date(currentExpMs + redeemedDurationDays * 86_400_000).toISOString();
			}

			const updatedAccount: LocalVaultAccount = {
				...account,
				planTier: codeRec.planTier,
				planStatus: 'active',
				planStartedAt: nowIso,
				planExpiresAt: nextExpiresAt,
				planSource: 'redeem_code',
				planNote: codeRec.noteVi || `Kích hoạt qua mã ${code}`,
				updatedAt: nowIso
			};
			await duroDb.localAccounts.put(updatedAccount);

			const nextUsed = codeRec.usedCount + 1;
			await duroDb.localRedemptionCodes.update(code, {
				usedCount: nextUsed,
				isActiveNum: nextUsed >= codeRec.maxUses ? 0 : 1
			});

			const event: LocalBillingEventRecord = {
				id: makeVaultId('bevt'),
				userId: account.id,
				userEmail: account.email,
				eventType: 'redeem_code',
				fromTier,
				toTier: codeRec.planTier,
				provider: 'redeem_code',
				externalRef: code,
				amountVnd: 0,
				actorUserId: account.id,
				actorEmail: account.email,
				noteVi: codeRec.noteVi || `Kích hoạt mã ${code}`,
				createdAt: nowIso
			};
			await duroDb.localBillingEvents.put(event);
			return {
				updatedUser: toAuthUserFromVaultAccount(updatedAccount),
				redeemedTier,
				redeemedDurationDays
			};
		}
	);

	const entitlements = await getLocalEffectiveEntitlements(txResult.updatedUser, now);
	const messageVi =
		txResult.redeemedTier === 'ultra'
			? 'Kích hoạt thành công gói ULTRA (Vĩnh viễn)!'
			: `Kích hoạt thành công gói PRO (${txResult.redeemedDurationDays} ngày)!`;

	return {
		ok: true,
		code,
		messageVi,
		user: txResult.updatedUser,
		entitlements
	};
}
