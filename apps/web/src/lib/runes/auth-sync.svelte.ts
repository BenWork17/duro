import { browser } from '$app/environment';
import {
	ApiClientError,
	apiGet,
	apiPatch,
	apiPost,
	buildApiUrl,
	getApiOrigin,
	notifyApiConfigVersion,
	setApiAuthTokenGetter,
	setApiDeviceIdGetter
} from '$api/client';
import {
	captureActiveWorkspaceSnapshot,
	createEmptyStudyDatasetSnapshot,
	duroDb,
	ensureInitialDemoStudyData,
	hasIndexedDb,
	isUntouchedDemoRecord,
	mergeRemoteChangesIntoActiveWorkspace,
	onStudyWorkspaceMutated,
	replaceActiveWorkspaceWithDataset,
	resetActiveWorkspaceToCleanGuest,
	SYSTEM_DEFAULT_FOLDER_ID,
	updateUserSettings,
	type GuestWorkspacePreview,
	type StudyDatasetSnapshot
} from '$db/duro-db';
import {
	DEMO_ADMIN_EMAIL,
	DEMO_ADMIN_PASSWORD,
	DEMO_LEARNER_EMAIL,
	DEMO_LEARNER_PASSWORD,
	ensureLocalVaultSeeded,
	localVaultChangePassword,
	localVaultGetAccountSnapshot,
	localVaultLogin,
	localVaultLogout,
	localVaultRegister,
	localVaultResolveSession,
	localVaultSaveAccountSnapshot,
	localVaultUpdateProfile,
	makeVaultProblemError,
	normalizeJlptLevel
} from '$db/local-auth-vault';
import {
	datasetToSyncPayload,
	hasMeaningfulGuestActivity,
	mergeStudyDatasetsWithReport,
	stripUntouchedDemoSeed,
	syncPayloadToDataset
} from '$db/study-sync-merger';
import type {
	AuthChangePasswordRequest,
	AuthLoginRequest,
	AuthPublicConfigResponse,
	AuthRegisterRequest,
	AuthRuntimeMode,
	AuthSessionResponse,
	AuthSessionStatusResponse,
	AuthUpdateProfileRequest,
	AuthUser,
	CloudSyncVisualState,
	JlptLevel,
	SyncRequest,
	SyncResponse
} from '$types/contracts';
import { useLiveDexie, type LiveDexieResult } from './dexie-live.svelte';
import { entitlements, registerEntitlementsAuthProvider } from './entitlements.svelte';

const CLOUD_TOKEN_STORAGE_KEY = 'duro:auth-token:cloud_api:v1';
const LOCAL_VAULT_TOKEN_STORAGE_KEY = 'duro:auth-token:local_vault:v1';
const DEVICE_ID_STORAGE_KEY = 'duro:device-id:v1';
const AUTH_BROADCAST_CHANNEL = 'duro-auth-sync';
const AUTO_SYNC_DEBOUNCE_MS = 2_500;

const INITIAL_GUEST_PREVIEW: GuestWorkspacePreview = {
	hasGuestData: false,
	srsCardCount: 0,
	notebookCount: 0,
	customNotebookCount: 0,
	kanjiSessionCount: 0,
	examAttemptCount: 0,
	streakDays: 0
};

function createDefaultPublicConfig(mode: AuthRuntimeMode): AuthPublicConfigResponse {
	return {
		authMode: mode,
		passwordMinLength: 8,
		googleOAuth: {
			enabled: false,
			configured: false,
			provider: 'google',
			reasonVi:
				mode === 'local_vault'
					? 'Đang chạy ở chế độ Static SPA / Local Auth Vault trên trình duyệt (chưa nối máy chủ OAuth).'
					: 'Máy chủ chưa cấu hình GOOGLE_CLIENT_ID.'
		},
		demoAdminEnabled: mode === 'local_vault',
		demoAdminEmail: mode === 'local_vault' ? DEMO_ADMIN_EMAIL : undefined,
		registrationEnabled: true
	};
}

function readSafeStorage(key: string): string | null {
	if (typeof localStorage === 'undefined') return null;
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function writeSafeStorage(key: string, value: string | null): void {
	if (typeof localStorage === 'undefined') return;
	try {
		if (value === null) {
			localStorage.removeItem(key);
		} else {
			localStorage.setItem(key, value);
		}
	} catch {
		// Ignore private browsing quota errors
	}
}

function readSafeSessionStorage(key: string): string | null {
	if (typeof sessionStorage === 'undefined') return null;
	try {
		return sessionStorage.getItem(key);
	} catch {
		return null;
	}
}

function writeSafeSessionStorage(key: string, value: string | null): void {
	if (typeof sessionStorage === 'undefined') return;
	try {
		if (value === null) {
			sessionStorage.removeItem(key);
		} else {
			sessionStorage.setItem(key, value);
		}
	} catch {
		// Ignore private browsing quota errors
	}
}

function isCrossOriginCloudApi(): boolean {
	const apiOrigin = getApiOrigin();
	if (!apiOrigin) return false;
	if (typeof window === 'undefined') return false;
	try {
		return new URL(apiOrigin, window.location.origin).origin !== window.location.origin;
	} catch {
		return false;
	}
}

function getOrCreateDeviceId(): string {
	const existing = readSafeStorage(DEVICE_ID_STORAGE_KEY);
	if (existing && existing.length >= 8) return existing;
	const generated =
		typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
			? `dev_${crypto.randomUUID()}`
			: `dev_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
	writeSafeStorage(DEVICE_ID_STORAGE_KEY, generated);
	return generated;
}

export function buildGoogleOAuthStartUrl(returnTo?: string): string {
	return buildApiUrl(
		'/api/v1/auth/google/start',
		returnTo ? { returnTo, redirectTo: returnTo } : undefined
	);
}

class AuthSyncController {
	user = $state<AuthUser | null>(null);
	status = $state<'initializing' | 'guest' | 'authenticated'>('initializing');
	mode = $state<AuthRuntimeMode>('cloud_api');
	syncState = $state<'idle' | 'syncing' | 'synced' | 'offline_pending' | 'error'>('idle');
	lastSyncedAt = $state<string | null>(null);
	syncErrorVi = $state<string | null>(null);
	publicConfig = $state<AuthPublicConfigResponse>(createDefaultPublicConfig('cloud_api'));

	readonly guestPreview: LiveDexieResult<GuestWorkspacePreview>;

	#cloudToken: string | null = null;
	#localVaultToken: string | null = null;
	#deviceId = 'dev_duro_local';
	#initPromise: Promise<void> | null = null;
	#syncInFlight: Promise<SyncResponse | null> | null = null;
	#syncAbortController: AbortController | null = null;
	#resyncNeeded = false;
	#authEpoch = 0;
	#debounceTimer: ReturnType<typeof setTimeout> | null = null;
	#forcedModeForTest: AuthRuntimeMode | null = null;
	#broadcastChannel: BroadcastChannel | null = null;
	#onOnlineHandler: (() => void) | null = null;
	#onStorageHandler: ((e: StorageEvent) => void) | null = null;

	constructor() {
		// On same-origin cloud_api, rely on HttpOnly cookie and purge any legacy localStorage cloud token
		if (isCrossOriginCloudApi()) {
			this.#cloudToken = readSafeSessionStorage(CLOUD_TOKEN_STORAGE_KEY);
		} else {
			this.#cloudToken = null;
			writeSafeStorage(CLOUD_TOKEN_STORAGE_KEY, null);
		}
		this.#localVaultToken = readSafeStorage(LOCAL_VAULT_TOKEN_STORAGE_KEY);
		this.#deviceId = getOrCreateDeviceId();

		// STRICT [C8]: NEVER send #localVaultToken over HTTP; only attach cloud token in cloud_api mode
		setApiAuthTokenGetter(() => (this.mode === 'cloud_api' ? this.#cloudToken : null));
		setApiDeviceIdGetter(() => this.#deviceId);

		registerEntitlementsAuthProvider({
			getMode: () => this.mode,
			getUser: () => this.user,
			onUserUpdated: (updated) => {
				if (this.user && this.user.id === updated.id) {
					this.user = updated;
				}
			}
		});

		this.guestPreview = useLiveDexie<GuestWorkspacePreview>(async () => {
			if (!hasIndexedDb()) return INITIAL_GUEST_PREVIEW;
			const [settingsRow, cards, folders, kanjiLogs, exams, notes] = await Promise.all([
				duroDb.userSettings.get('default'),
				duroDb.srsCards.toArray(),
				duroDb.studyFolders.toArray(),
				duroDb.kanjiCopybookSessions.toArray(),
				duroDb.jlptExamAttempts.toArray(),
				duroDb.itemNotes.toArray()
			]);

			// If the active workspace already belongs to a logged-in account, there is no pending Guest dataset
			if (settingsRow?.userId) {
				return INITIAL_GUEST_PREVIEW;
			}

			// Exclude untouched first-visit demo seed so guests aren't shown fake cards/streak to merge
			const activeCards = cards.filter((c) => !c.deletedAt && !isUntouchedDemoRecord(c));
			const activeFolders = folders.filter(
				(f) => !f.deletedAt && (f.id === SYSTEM_DEFAULT_FOLDER_ID || !isUntouchedDemoRecord(f))
			);
			const customFolders = activeFolders.filter(
				(f) => !f.isSystemDefault && f.id !== SYSTEM_DEFAULT_FOLDER_ID
			);
			const activeKanji = kanjiLogs.filter((k) => !k.deletedAt && !isUntouchedDemoRecord(k));
			const activeExams = exams.filter((e) => !e.deletedAt && !isUntouchedDemoRecord(e));
			const activeNotes = notes.filter(
				(n) =>
					!n.deletedAt &&
					!isUntouchedDemoRecord(n) &&
					typeof n.content === 'string' &&
					n.content.trim().length > 0
			);

			const hasGuestData =
				activeCards.length > 0 ||
				customFolders.length > 0 ||
				activeKanji.length > 0 ||
				activeExams.length > 0 ||
				activeNotes.length > 0;

			return {
				hasGuestData,
				srsCardCount: activeCards.length,
				notebookCount: activeFolders.length,
				customNotebookCount: customFolders.length,
				kanjiSessionCount: activeKanji.length,
				examAttemptCount: activeExams.length,
				streakDays:
					settingsRow && !isUntouchedDemoRecord(settingsRow)
						? (settingsRow.streakDays ?? 0)
						: 0
			};
		}, INITIAL_GUEST_PREVIEW);

		onStudyWorkspaceMutated(() => {
			this.#scheduleBackgroundSync();
		});

		this.#initCrossTabAndNetworkListeners();
	}

	get visualSyncState(): CloudSyncVisualState {
		if (this.status !== 'authenticated' || !this.user) {
			return 'guest_unsynced';
		}
		if (this.syncState === 'syncing') {
			return 'syncing';
		}
		if (this.syncState === 'error') {
			return 'sync_error';
		}
		if (this.mode === 'local_vault') {
			return 'local_account';
		}
		return 'synced_cloud';
	}

	get isAuthenticated(): boolean {
		return this.status === 'authenticated' && this.user !== null;
	}

	get isAdmin(): boolean {
		return this.status === 'authenticated' && this.user?.role === 'admin';
	}

	get demoAdminAvailable(): boolean {
		return this.mode === 'local_vault' || Boolean(this.publicConfig.demoAdminEnabled);
	}

	get googleOAuthEnabled(): boolean {
		return this.mode === 'cloud_api' && Boolean(this.publicConfig.googleOAuth?.enabled);
	}

	getGoogleOAuthStartUrl = (returnTo?: string): string => {
		return buildGoogleOAuthStartUrl(returnTo);
	};

	/**
	 * Internal helper used strictly by `adminClient` in `local_vault` mode to verify that the
	 * active admin session token exists, is unrevoked, and is unexpired in `localVaultSessions`.
	 */
	getLocalVaultTokenForVerification(): string | null {
		return this.mode === 'local_vault' ? this.#localVaultToken : null;
	}

	#bumpAuthEpoch(): number {
		this.#authEpoch += 1;
		this.#resyncNeeded = false;
		if (this.#syncAbortController) {
			this.#syncAbortController.abort();
			this.#syncAbortController = null;
		}
		return this.#authEpoch;
	}

	#setToken(mode: AuthRuntimeMode, token: string | null): void {
		if (mode === 'cloud_api') {
			// Keep token in memory for the current tab; never persist long-lived cloud token to localStorage!
			// Same-origin reloads rely on HttpOnly cookie; cross-origin static hosts use sessionStorage.
			this.#cloudToken = token;
			if (isCrossOriginCloudApi()) {
				writeSafeSessionStorage(CLOUD_TOKEN_STORAGE_KEY, token);
			} else {
				writeSafeSessionStorage(CLOUD_TOKEN_STORAGE_KEY, null);
			}
			writeSafeStorage(CLOUD_TOKEN_STORAGE_KEY, null);
		} else {
			this.#localVaultToken = token;
			writeSafeStorage(LOCAL_VAULT_TOKEN_STORAGE_KEY, token);
		}
	}

	#getToken(mode: AuthRuntimeMode): string | null {
		return mode === 'cloud_api' ? this.#cloudToken : this.#localVaultToken;
	}

	#clearDebounceTimer(): void {
		if (this.#debounceTimer !== null) {
			clearTimeout(this.#debounceTimer);
			this.#debounceTimer = null;
		}
	}

	#scheduleBackgroundSync(): void {
		if (this.status !== 'authenticated' || !this.user) return;
		if (this.#syncInFlight) {
			this.#resyncNeeded = true;
		}
		this.#clearDebounceTimer();
		if (this.mode === 'cloud_api') {
			this.syncState = 'offline_pending';
		}
		this.#debounceTimer = setTimeout(() => {
			this.#debounceTimer = null;
			if (this.status === 'authenticated' && this.user) {
				void this.syncNow();
			}
		}, AUTO_SYNC_DEBOUNCE_MS);
	}

	#initCrossTabAndNetworkListeners(): void {
		if (!browser || typeof window === 'undefined') return;

		this.#onOnlineHandler = () => {
			if (this.status === 'authenticated' && this.mode === 'cloud_api') {
				void this.syncNow();
			}
		};
		window.addEventListener('online', this.#onOnlineHandler);

		this.#onStorageHandler = (event: StorageEvent) => {
			if (
				event.key === LOCAL_VAULT_TOKEN_STORAGE_KEY &&
				this.mode === 'local_vault'
			) {
				this.#localVaultToken = event.newValue;
				void this.#syncAuthStateFromOtherTab();
			}
		};
		window.addEventListener('storage', this.#onStorageHandler);

		if (typeof BroadcastChannel !== 'undefined') {
			try {
				this.#broadcastChannel = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
				this.#broadcastChannel.onmessage = (event: MessageEvent) => {
					const msg = event.data as { type?: string } | null;
					if (msg?.type === 'auth_changed') {
						if (this.mode === 'local_vault') {
							this.#localVaultToken = readSafeStorage(LOCAL_VAULT_TOKEN_STORAGE_KEY);
						}
						void this.#syncAuthStateFromOtherTab();
					}
				};
			} catch {
				this.#broadcastChannel = null;
			}
		}
	}

	#broadcastAuthChanged(): void {
		if (!this.#broadcastChannel) return;
		try {
			this.#broadcastChannel.postMessage({
				type: 'auth_changed',
				userId: this.user?.id ?? null,
				mode: this.mode
			});
		} catch {
			// Ignore BroadcastChannel errors
		}
	}

	async #syncAuthStateFromOtherTab(): Promise<void> {
		const prevUserId = this.user?.id ?? null;
		const refreshed = await this.refreshSession();
		const nextUserId = refreshed?.id ?? null;
		if (prevUserId === nextUserId) return;

		this.#bumpAuthEpoch();
		if (refreshed) {
			await this.#ensureWorkspaceAlignedOnBoot(refreshed);
		} else {
			await this.#ensureGuestWorkspaceOnBoot();
		}
	}

	#shouldBypassNetworkForStaticGithubPages(): boolean {
		if (this.#forcedModeForTest === 'local_vault') return true;
		if (this.#forcedModeForTest === 'cloud_api') return false;

		const apiOrigin = getApiOrigin();
		if (typeof window !== 'undefined') {
			const host = window.location?.hostname ?? '';
			if (host.endsWith('.github.io') && apiOrigin === '') {
				return true;
			}
			return false;
		}
		// Non-browser environment (SSR or Vitest Node runner without PUBLIC_API_BASE_URL)
		return apiOrigin === '';
	}

	/**
	 * Initializes runtime mode (`cloud_api` vs `local_vault`) and restores active session
	 * with 0 HTTP 404s on `*.github.io` and 0 HTTP 401s for Guest visitors on Go API.
	 */
	init = async (options: { force?: boolean } = {}): Promise<void> => {
		if (this.#initPromise && !options.force) {
			return this.#initPromise;
		}

		const run = (async () => {
			if (!hasIndexedDb() && typeof window === 'undefined') {
				this.status = 'guest';
				this.user = null;
				return;
			}

			if (this.#shouldBypassNetworkForStaticGithubPages()) {
				await this.#bootLocalVaultMode();
				return;
			}

			const cloudBooted = await this.#tryBootCloudApiMode();
			if (!cloudBooted) {
				// If PUBLIC_API_BASE_URL is explicitly configured (or forced to cloud_api),
				// do NOT silently fall back to local_vault on transient network/timeout errors!
				if (this.#forcedModeForTest === 'cloud_api' || getApiOrigin() !== '') {
					this.mode = 'cloud_api';
					this.publicConfig = createDefaultPublicConfig('cloud_api');
					this.status = this.user ? 'authenticated' : 'guest';
					this.syncState = 'error';
					this.syncErrorVi =
						'Không thể kết nối máy chủ Duro Cloud. Vui lòng kiểm tra kết nối và thử lại.';
					await entitlements.refresh();
					return;
				}
				await this.#bootLocalVaultMode();
			}
		})();

		this.#initPromise = run;
		try {
			await run;
		} catch (err) {
			// Reset #initPromise on failure so future retries can recover cleanly
			if (this.#initPromise === run) {
				this.#initPromise = null;
			}
			throw err;
		}
	};

	async #tryBootCloudApiMode(): Promise<boolean> {
		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), 3_500);
		try {
			const headers: Record<string, string> = { Accept: 'application/json' };
			if (this.#cloudToken) {
				headers.Authorization = `Bearer ${this.#cloudToken}`;
			}
			headers['X-Duro-Device-ID'] = this.#deviceId;

			const res = await fetch(buildApiUrl('/api/v1/auth/session'), {
				method: 'GET',
				credentials: 'include',
				headers,
				signal: controller.signal
			});

			const cfgVer = res.headers.get('X-Duro-Config-Version');
			if (cfgVer) notifyApiConfigVersion(cfgVer);

			if (!res.ok) {
				return false;
			}
			const contentType = res.headers.get('content-type') ?? '';
			if (!contentType.includes('application/json')) {
				return false;
			}

			const sessionStatus = (await res.json()) as AuthSessionStatusResponse;
			this.mode = 'cloud_api';
			this.publicConfig = {
				authMode: 'cloud_api',
				passwordMinLength: sessionStatus.passwordMinLength ?? 8,
				googleOAuth: sessionStatus.googleOAuth ?? {
					enabled: Boolean(sessionStatus.googleOAuthEnabled),
					configured: Boolean(sessionStatus.googleOAuthEnabled),
					provider: 'google'
				},
				demoAdminEnabled: Boolean(
					sessionStatus.demoAdminEnabled ?? sessionStatus.demoAdminAvailable
				),
				demoAdminEmail: sessionStatus.demoAdminEmail,
				registrationEnabled: sessionStatus.entitlements?.registrationEnabled ?? true
			};

			if (sessionStatus.authenticated && sessionStatus.user) {
				this.user = sessionStatus.user;
				this.status = 'authenticated';
				this.lastSyncedAt = sessionStatus.user.lastSyncAt ?? null;
				this.syncState = 'synced';
				this.syncErrorVi = null;
				if (sessionStatus.entitlements) {
					entitlements.hydrate(sessionStatus.entitlements);
				} else {
					await entitlements.refresh();
				}
				await this.#ensureWorkspaceAlignedOnBoot(sessionStatus.user);
			} else {
				if (this.#cloudToken) {
					this.#setToken('cloud_api', null);
				}
				await this.#ensureGuestWorkspaceOnBoot();
				if (sessionStatus.entitlements) {
					entitlements.hydrate(sessionStatus.entitlements);
				} else {
					await entitlements.refresh();
				}
			}
			return true;
		} catch {
			return false;
		} finally {
			clearTimeout(timeout);
		}
	}

	async #bootLocalVaultMode(): Promise<void> {
		this.mode = 'local_vault';
		this.publicConfig = createDefaultPublicConfig('local_vault');
		await ensureLocalVaultSeeded();

		const resolved = await localVaultResolveSession(this.#localVaultToken);
		if (resolved) {
			this.user = resolved.user;
			this.status = 'authenticated';
			this.lastSyncedAt = resolved.user.lastSyncAt ?? null;
			this.syncState = 'synced';
			this.syncErrorVi = null;
			entitlements.hydrate(resolved.entitlements);
			this.publicConfig = {
				...this.publicConfig,
				registrationEnabled: resolved.entitlements.registrationEnabled
			};
			await this.#ensureWorkspaceAlignedOnBoot(resolved.user);
			return;
		}

		if (this.#localVaultToken) {
			this.#setToken('local_vault', null);
		}
		await this.#ensureGuestWorkspaceOnBoot();
		const guestEnt = await entitlements.refresh();
		this.publicConfig = {
			...this.publicConfig,
			registrationEnabled: guestEnt.registrationEnabled
		};
	}

	async #ensureGuestWorkspaceOnBoot(): Promise<void> {
		this.user = null;
		this.status = 'guest';
		this.syncState = 'idle';
		this.lastSyncedAt = null;
		this.syncErrorVi = null;

		if (!hasIndexedDb()) return;
		const currentSettings = await duroDb.userSettings.get('default');
		if (currentSettings?.userId) {
			// Previous session expired externally while workspace still held an account's rows -> save snapshot & wipe to clean guest
			const previousDataset = await captureActiveWorkspaceSnapshot();
			await localVaultSaveAccountSnapshot(currentSettings.userId, previousDataset, this.mode, {
				dirtySync: false
			});
			await resetActiveWorkspaceToCleanGuest();
			return;
		}
		await ensureInitialDemoStudyData();
	}

	async #ensureWorkspaceAlignedOnBoot(activeUser: AuthUser): Promise<void> {
		if (!hasIndexedDb()) return;
		const currentSettings = await duroDb.userSettings.get('default');
		if (currentSettings?.userId === activeUser.id) {
			if (this.mode === 'cloud_api') {
				void this.syncNow();
			}
			return;
		}

		if (currentSettings?.userId && currentSettings.userId !== activeUser.id) {
			const prevDataset = await captureActiveWorkspaceSnapshot();
			await localVaultSaveAccountSnapshot(currentSettings.userId, prevDataset, this.mode);
		}

		const savedSnap = await localVaultGetAccountSnapshot(activeUser.id);
		const baseDataset = savedSnap?.dataset ?? createEmptyStudyDatasetSnapshot();
		await replaceActiveWorkspaceWithDataset(baseDataset, {
			ownerUserId: activeUser.id,
			displayName: activeUser.displayName,
			targetJlptLevel: normalizeJlptLevel(activeUser.targetJlptLevel),
			syncedAt: activeUser.lastSyncAt ?? null
		});

		if (this.mode === 'cloud_api') {
			await this.syncNow();
		}
	}

	async #expireSessionCleanly(reasonVi: string): Promise<void> {
		const activeUser = this.user ? ($state.snapshot(this.user) as AuthUser) : null;
		const activeMode = this.mode;
		this.#clearDebounceTimer();
		this.#bumpAuthEpoch();

		if (activeUser && hasIndexedDb()) {
			const curDataset = await captureActiveWorkspaceSnapshot();
			await localVaultSaveAccountSnapshot(activeUser.id, curDataset, activeMode, {
				dirtySync: true
			});
		}

		this.#setToken(activeMode, null);
		this.user = null;
		this.status = 'guest';
		this.syncState = 'idle';
		this.lastSyncedAt = null;
		this.syncErrorVi = reasonVi;

		await resetActiveWorkspaceToCleanGuest();
		await entitlements.refresh({ broadcast: true });
		this.#broadcastAuthChanged();
	}

	login = async (input: AuthLoginRequest): Promise<AuthUser> => {
		await this.init();
		const sessionRes =
			this.mode === 'local_vault'
				? await localVaultLogin(input)
				: await apiPost<AuthSessionResponse>('/api/v1/auth/login', input);
		await this.#activateAuthenticatedSession(sessionRes);
		return this.user!;
	};

	register = async (input: AuthRegisterRequest): Promise<AuthUser> => {
		await this.init();
		const sessionRes =
			this.mode === 'local_vault'
				? await localVaultRegister(input)
				: await apiPost<AuthSessionResponse>('/api/v1/auth/register', input);
		await this.#activateAuthenticatedSession(sessionRes);
		return this.user!;
	};

	loginDemoAdmin = async (): Promise<AuthUser> => {
		await this.init();
		if (this.mode === 'local_vault') {
			await ensureLocalVaultSeeded();
			return this.login({
				email: DEMO_ADMIN_EMAIL,
				password: DEMO_ADMIN_PASSWORD
			});
		}
		return this.login({
			email: this.publicConfig.demoAdminEmail || DEMO_ADMIN_EMAIL,
			password: DEMO_ADMIN_PASSWORD
		});
	};

	loginDemoLearner = async (): Promise<AuthUser> => {
		await this.init();
		if (this.mode === 'local_vault') {
			await ensureLocalVaultSeeded();
			return this.login({
				email: DEMO_LEARNER_EMAIL,
				password: DEMO_LEARNER_PASSWORD
			});
		}
		try {
			return await this.login({
				email: DEMO_LEARNER_EMAIL,
				password: DEMO_LEARNER_PASSWORD
			});
		} catch (err) {
			// Only auto-register demo learner when server confirms credentials don't exist (401)
			if (err instanceof ApiClientError && err.status === 401) {
				return await this.register({
					email: DEMO_LEARNER_EMAIL,
					password: DEMO_LEARNER_PASSWORD,
					displayName: 'Nguyễn Minh Anh',
					targetJlptLevel: 'N3'
				});
			}
			throw err;
		}
	};

	completeOAuthTicket = async (ticket: string): Promise<AuthUser> => {
		const cleanTicket = (ticket ?? '').trim();
		if (!cleanTicket) {
			throw makeVaultProblemError(
				400,
				'AUTH_INVALID_INPUT',
				'Mã xác thực OAuth không hợp lệ',
				'Không tìm thấy vé đăng nhập Google OAuth hợp lệ hoặc phiên đã quá hạn 60 giây.'
			);
		}
		const sessionRes = await apiPost<AuthSessionResponse>('/api/v1/auth/oauth/exchange', {
			ticket: cleanTicket
		});
		this.mode = 'cloud_api';
		await this.#activateAuthenticatedSession(sessionRes);
		return this.user!;
	};

	async #activateAuthenticatedSession(sessionRes: AuthSessionResponse): Promise<void> {
		this.#clearDebounceTimer();
		const epoch = this.#bumpAuthEpoch();
		const targetUser = sessionRes.user;

		let guestDatasetToMerge: StudyDatasetSnapshot | null = null;
		let sameAccountWorkspace: StudyDatasetSnapshot | null = null;

		if (hasIndexedDb()) {
			const currentSettings = await duroDb.userSettings.get('default');
			const previousOwnerId = currentSettings?.userId ?? null;

			if (previousOwnerId && previousOwnerId !== targetUser.id) {
				// Direct account switch User A -> User B: isolate User A's snapshot and NEVER leak into User B
				const prevDataset = await captureActiveWorkspaceSnapshot();
				await localVaultSaveAccountSnapshot(previousOwnerId, prevDataset, this.mode);
			} else if (previousOwnerId === targetUser.id) {
				sameAccountWorkspace = await captureActiveWorkspaceSnapshot();
			} else {
				// Transition Guest -> Authenticated: exclude untouched demo seed (#C3/UX + #94 point 6)
				const capturedGuest = await captureActiveWorkspaceSnapshot();
				if (hasMeaningfulGuestActivity(capturedGuest)) {
					guestDatasetToMerge = stripUntouchedDemoSeed(capturedGuest);
				}
			}
		}

		if (epoch !== this.#authEpoch) return;

		this.#setToken(this.mode, sessionRes.sessionToken);
		this.user = targetUser;
		this.status = 'authenticated';
		this.syncErrorVi = null;

		if (sessionRes.entitlements) {
			entitlements.hydrate(sessionRes.entitlements, { broadcast: true });
		} else {
			await entitlements.refresh({ broadcast: true });
		}

		const existingAccountSnap = await localVaultGetAccountSnapshot(targetUser.id);
		const accountBaseDataset =
			existingAccountSnap?.dataset ??
			sameAccountWorkspace ??
			createEmptyStudyDatasetSnapshot();

		if (guestDatasetToMerge) {
			await this.mergeGuestProgress(guestDatasetToMerge, targetUser, accountBaseDataset);
			this.#broadcastAuthChanged();
			return;
		}

		const jlpt = normalizeJlptLevel(targetUser.targetJlptLevel);
		if (this.mode === 'cloud_api') {
			await replaceActiveWorkspaceWithDataset(accountBaseDataset, {
				ownerUserId: targetUser.id,
				displayName: targetUser.displayName,
				targetJlptLevel: jlpt,
				syncedAt: existingAccountSnap?.savedAt ?? null
			});
			if (epoch === this.#authEpoch) {
				await this.syncNow({ forceFullPull: (existingAccountSnap?.serverSeq ?? 0) === 0 });
			}
		} else {
			const nowIso = new Date().toISOString();
			await replaceActiveWorkspaceWithDataset(accountBaseDataset, {
				ownerUserId: targetUser.id,
				displayName: targetUser.displayName,
				targetJlptLevel: jlpt,
				syncedAt: nowIso
			});
			const hydrated = await captureActiveWorkspaceSnapshot();
			const saved = await localVaultSaveAccountSnapshot(
				targetUser.id,
				hydrated,
				'local_vault',
				{ dirtySync: false }
			);
			if (epoch === this.#authEpoch) {
				this.lastSyncedAt = saved.savedAt;
				this.syncState = 'synced';
				this.user = { ...targetUser, lastSyncAt: saved.savedAt, syncSeq: saved.serverSeq };
			}
		}
		this.#broadcastAuthChanged();
	}

	/**
	 * Merges non-empty Guest FSRS cards, notebooks, Kanji logs, JLPT attempts, and streak
	 * non-destructively into `targetUser`'s account dataset and pushes to Cloud / Local Vault.
	 */
	mergeGuestProgress = async (
		guestSnapshot: StudyDatasetSnapshot,
		targetUser: AuthUser,
		baseAccountDataset?: StudyDatasetSnapshot
	): Promise<void> => {
		const plainGuest = stripUntouchedDemoSeed(
			$state.snapshot(guestSnapshot) as StudyDatasetSnapshot
		);
		const existingSnap = baseAccountDataset
			? ($state.snapshot(baseAccountDataset) as StudyDatasetSnapshot)
			: ((await localVaultGetAccountSnapshot(targetUser.id))?.dataset ??
				createEmptyStudyDatasetSnapshot());

		const mergedReport = mergeStudyDatasetsWithReport(existingSnap, plainGuest, {
			ownerUserId: targetUser.id,
			isGuestMerge: true
		});
		const jlpt = normalizeJlptLevel(targetUser.targetJlptLevel);
		const nowIso = new Date().toISOString();

		await replaceActiveWorkspaceWithDataset(mergedReport.dataset, {
			ownerUserId: targetUser.id,
			displayName: targetUser.displayName,
			targetJlptLevel: jlpt,
			syncedAt: this.mode === 'local_vault' ? nowIso : null
		});

		if (this.mode === 'cloud_api') {
			await this.syncNow({ isGuestMerge: true, forceFullPull: true });
		} else {
			const hydrated = await captureActiveWorkspaceSnapshot();
			const saved = await localVaultSaveAccountSnapshot(
				targetUser.id,
				hydrated,
				'local_vault',
				{ dirtySync: false }
			);
			this.lastSyncedAt = saved.savedAt;
			this.syncState = 'synced';
			this.user = { ...targetUser, lastSyncAt: saved.savedAt, syncSeq: saved.serverSeq };
		}
	};

	/**
	 * Performs 1-RTT 2-way synchronization (`POST /api/v1/sync` in `cloud_api`, or atomic
	 * per-user snapshot persistence in `local_vault`) with auth-epoch fencing and non-destructive
	 * in-transaction delta merging so concurrent local reviews are never overwritten.
	 */
	syncNow = async (
		opts: { isGuestMerge?: boolean; forceFullPull?: boolean; timeoutMs?: number } = {}
	): Promise<SyncResponse | null> => {
		if (this.status !== 'authenticated' || !this.user) return null;
		if (this.#syncInFlight) {
			this.#resyncNeeded = true;
			return this.#syncInFlight;
		}

		this.#clearDebounceTimer();
		const epoch = this.#authEpoch;
		const activeUser = $state.snapshot(this.user) as AuthUser;
		const activeMode = this.mode;
		const syncStartedAtIso = new Date().toISOString();
		const abortController = new AbortController();
		this.#syncAbortController = abortController;
		let hasPendingLocalChanges = false;

		const isStillCurrentOwner = (): boolean =>
			epoch === this.#authEpoch &&
			this.status === 'authenticated' &&
			this.user?.id === activeUser.id;

		const run = (async (): Promise<SyncResponse | null> => {
			this.syncState = 'syncing';
			this.syncErrorVi = null;

			try {
				const localDataset = await captureActiveWorkspaceSnapshot();
				if (!isStillCurrentOwner()) return null;

				if (activeMode === 'local_vault') {
					const saved = await localVaultSaveAccountSnapshot(
						activeUser.id,
						localDataset,
						'local_vault',
						{ dirtySync: false }
					);
					if (!isStillCurrentOwner()) return null;

					this.lastSyncedAt = saved.savedAt;
					this.syncState = 'synced';
					this.user = {
						...this.user!,
						lastSyncAt: saved.savedAt,
						syncSeq: saved.serverSeq
					};
					return {
						serverSeq: saved.serverSeq,
						syncedAt: saved.savedAt,
						acceptedCounts: {
							srsCards: localDataset.srsCards.length,
							notebooks: localDataset.notebooks.length
						},
						conflictCount: 0,
						remoteChanges: {},
						summary: saved.summary
					};
				}

				const prevSnap = await localVaultGetAccountSnapshot(activeUser.id);
				if (!isStillCurrentOwner()) return null;

				const sinceSeq = opts.forceFullPull ? 0 : (prevSnap?.serverSeq ?? 0);
				const reqPayload: SyncRequest = {
					sinceSeq,
					isGuestMerge: opts.isGuestMerge,
					deviceId: this.#deviceId,
					changes: datasetToSyncPayload(localDataset)
				};

				const timer = opts.timeoutMs
					? setTimeout(() => abortController.abort(), opts.timeoutMs)
					: null;

				let syncRes: SyncResponse;
				try {
					syncRes = await apiPost<SyncResponse>('/api/v1/sync', reqPayload, {
						signal: abortController.signal
					});
				} finally {
					if (timer) clearTimeout(timer);
				}

				// CRITICAL [C4]: Abort stale sync response if user switched/logged out while HTTP was in flight
				if (!isStillCurrentOwner()) return null;

				const remoteDataset = syncPayloadToDataset(
					syncRes.remoteChanges,
					normalizeJlptLevel(activeUser.targetJlptLevel)
				);

				// Atomic in-transaction delta merge preserves any local reviews/notes created while HTTP was in flight
				const mergeOutcome = await mergeRemoteChangesIntoActiveWorkspace(remoteDataset, {
					ownerUserId: activeUser.id,
					syncStartedAtIso,
					syncedAtIso: syncRes.syncedAt,
					displayName: this.user!.displayName,
					targetJlptLevel: normalizeJlptLevel(this.user!.targetJlptLevel),
					mergeDatasets: mergeStudyDatasetsWithReport
				});

				if (!isStillCurrentOwner()) return null;
				hasPendingLocalChanges = mergeOutcome.hasPendingLocalChanges;

				await localVaultSaveAccountSnapshot(activeUser.id, mergeOutcome.dataset, 'cloud_api', {
					dirtySync: hasPendingLocalChanges,
					serverSeq: syncRes.serverSeq
				});

				if (!isStillCurrentOwner()) return null;

				this.lastSyncedAt = syncRes.syncedAt;
				this.syncState = hasPendingLocalChanges ? 'offline_pending' : 'synced';
				this.user = {
					...this.user!,
					lastSyncAt: syncRes.syncedAt,
					syncSeq: syncRes.serverSeq
				};
				return syncRes;
			} catch (err) {
				// Never write stale workspace snapshot or flip state if auth epoch changed
				if (!isStillCurrentOwner()) return null;

				// Handle expired session or suspended account cleanly instead of infinite retry
				if (
					err instanceof ApiClientError &&
					(err.status === 401 ||
						(err.status === 403 &&
							(err.code === 'AUTH_ACCOUNT_SUSPENDED' ||
								err.code === 'AUTH_SESSION_EXPIRED')))
				) {
					await this.#expireSessionCleanly(
						err.message || 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
					);
					return null;
				}

				// Handle 402 BILLING_CLOUD_SYNC_REQUIRED softly (no scary red error state)
				if (err instanceof ApiClientError && err.status === 402) {
					const curDataset = await captureActiveWorkspaceSnapshot();
					if (isStillCurrentOwner()) {
						await localVaultSaveAccountSnapshot(activeUser.id, curDataset, activeMode, {
							dirtySync: true
						});
						this.syncState = 'idle';
						this.syncErrorVi =
							err.message ||
							'Đồng bộ đám mây khả dụng từ gói Pro. Dữ liệu học tập vẫn được lưu an toàn trên thiết bị này.';
					}
					return null;
				}

				const curDataset = await captureActiveWorkspaceSnapshot();
				if (!isStillCurrentOwner()) return null;

				await localVaultSaveAccountSnapshot(activeUser.id, curDataset, activeMode, {
					dirtySync: true
				});
				if (!isStillCurrentOwner()) return null;

				this.syncState = 'error';
				this.syncErrorVi =
					err instanceof Error
						? err.message
						: 'Chưa thể đồng bộ đám mây. Tiến độ của bạn đã được bảo toàn an toàn trên máy.';
				return null;
			}
		})().finally(() => {
			if (this.#syncAbortController === abortController) {
				this.#syncAbortController = null;
			}
			this.#syncInFlight = null;
			if ((this.#resyncNeeded || hasPendingLocalChanges) && isStillCurrentOwner()) {
				this.#resyncNeeded = false;
				this.#scheduleBackgroundSync();
			}
		});

		this.#syncInFlight = run;
		return run;
	};

	updateProfile = async (patch: AuthUpdateProfileRequest): Promise<AuthUser> => {
		if (!this.user || this.status !== 'authenticated') {
			throw makeVaultProblemError(
				401,
				'AUTH_REQUIRED',
				'Vui lòng đăng nhập',
				'Vui lòng đăng nhập để cập nhật hồ sơ cá nhân.'
			);
		}

		const updated =
			this.mode === 'local_vault'
				? await localVaultUpdateProfile(this.user.id, patch)
				: await apiPatch<AuthUser>('/api/v1/auth/profile', patch);

		this.user = updated;
		if (hasIndexedDb()) {
			const nextJlpt: JlptLevel = normalizeJlptLevel(updated.targetJlptLevel);
			await updateUserSettings({
				displayName: updated.displayName,
				targetJlptLevel: nextJlpt
			});
			const snapshot = await captureActiveWorkspaceSnapshot();
			await localVaultSaveAccountSnapshot(updated.id, snapshot, this.mode, {
				dirtySync: this.mode === 'cloud_api'
			});
		}

		if (this.mode === 'cloud_api') {
			void this.syncNow();
		}
		return updated;
	};

	changePassword = async (input: AuthChangePasswordRequest): Promise<void> => {
		if (!this.user || this.status !== 'authenticated') {
			throw makeVaultProblemError(
				401,
				'AUTH_REQUIRED',
				'Yêu cầu đăng nhập',
				'Vui lòng đăng nhập để đổi mật khẩu.'
			);
		}

		const rotated =
			this.mode === 'local_vault'
				? await localVaultChangePassword(this.user.id, input)
				: await apiPost<AuthSessionResponse>('/api/v1/auth/password', input);

		this.#setToken(this.mode, rotated.sessionToken);
		this.user = rotated.user;
		if (rotated.entitlements) {
			entitlements.hydrate(rotated.entitlements, { broadcast: true });
		}
	};

	logout = async (): Promise<void> => {
		this.#clearDebounceTimer();
		const activeUser = this.user ? ($state.snapshot(this.user) as AuthUser) : null;
		const activeMode = this.mode;
		const rawToken = this.#getToken(activeMode);

		let preLogoutSyncOk = true;
		if (activeUser && hasIndexedDb()) {
			if (activeMode === 'cloud_api') {
				try {
					const res = await this.syncNow({ timeoutMs: 2_500 });
					if (!res) preLogoutSyncOk = false;
				} catch {
					preLogoutSyncOk = false;
				}
			}
			const finalSnapshot = await captureActiveWorkspaceSnapshot();
			await localVaultSaveAccountSnapshot(activeUser.id, finalSnapshot, activeMode, {
				dirtySync: activeMode === 'cloud_api' ? !preLogoutSyncOk : false
			});
		}

		// Bump epoch AFTER pre-logout flush so any late in-flight sync is aborted and discarded
		this.#bumpAuthEpoch();

		if (activeMode === 'local_vault') {
			await localVaultLogout(rawToken);
		} else {
			try {
				await apiPost<{ ok: boolean }>('/api/v1/auth/logout', {});
			} catch {
				// Clear client session regardless of network state
			}
		}

		this.#setToken(activeMode, null);
		this.user = null;
		this.status = 'guest';
		this.syncState = 'idle';
		this.lastSyncedAt = null;
		this.syncErrorVi = null;

		await resetActiveWorkspaceToCleanGuest();
		await entitlements.refresh({ broadcast: true });
		this.#broadcastAuthChanged();
	};

	/**
	 * Refresh current user profile & entitlements from server or local vault.
	 */
	refreshSession = async (): Promise<AuthUser | null> => {
		if (this.mode === 'local_vault') {
			const resolved = await localVaultResolveSession(this.#localVaultToken);
			this.user = resolved?.user ?? null;
			this.status = resolved ? 'authenticated' : 'guest';
			if (resolved) {
				entitlements.hydrate(resolved.entitlements);
			} else {
				await entitlements.refresh();
			}
			return this.user;
		}
		try {
			const res = await apiGet<AuthSessionStatusResponse>('/api/v1/auth/session');
			if (res.authenticated && res.user) {
				this.user = res.user;
				this.status = 'authenticated';
				if (res.entitlements) {
					entitlements.hydrate(res.entitlements);
				} else {
					await entitlements.refresh();
				}
				return res.user;
			}
			this.user = null;
			this.status = 'guest';
			if (res.entitlements) {
				entitlements.hydrate(res.entitlements);
			} else {
				await entitlements.refresh();
			}
			return null;
		} catch {
			return this.user;
		}
	};

	dispose(): void {
		this.#clearDebounceTimer();
		if (this.#syncAbortController) {
			this.#syncAbortController.abort();
			this.#syncAbortController = null;
		}
		if (this.#broadcastChannel) {
			this.#broadcastChannel.close();
			this.#broadcastChannel = null;
		}
		if (typeof window !== 'undefined') {
			if (this.#onOnlineHandler) {
				window.removeEventListener('online', this.#onOnlineHandler);
				this.#onOnlineHandler = null;
			}
			if (this.#onStorageHandler) {
				window.removeEventListener('storage', this.#onStorageHandler);
				this.#onStorageHandler = null;
			}
		}
	}

	/**
	 * Test helper allowing Vitest suites to pin `local_vault` or `cloud_api` deterministically.
	 */
	setRuntimeModeForTesting = async (mode: AuthRuntimeMode | null): Promise<void> => {
		this.#clearDebounceTimer();
		this.#bumpAuthEpoch();
		this.#forcedModeForTest = mode;
		this.#initPromise = null;
		if (mode) {
			await this.init({ force: true });
		}
	};
}

export const authStore = new AuthSyncController();

if (import.meta.hot) {
	import.meta.hot.dispose(() => {
		authStore.dispose();
	});
}
