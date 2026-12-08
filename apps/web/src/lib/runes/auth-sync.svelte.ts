import { browser } from '$app/environment';
import {
	apiGet,
	apiPatch,
	apiPost,
	buildApiUrl,
	getApiOrigin,
	setApiAuthTokenGetter,
	setApiDeviceIdGetter
} from '$api/client';
import {
	captureActiveWorkspaceSnapshot,
	createEmptyStudyDatasetSnapshot,
	duroDb,
	ensureInitialDemoStudyData,
	hasIndexedDb,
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

const CLOUD_TOKEN_STORAGE_KEY = 'duro:auth-token:cloud_api:v1';
const LOCAL_VAULT_TOKEN_STORAGE_KEY = 'duro:auth-token:local_vault:v1';
const DEVICE_ID_STORAGE_KEY = 'duro:device-id:v1';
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
		demoAdminEmail: mode === 'local_vault' ? DEMO_ADMIN_EMAIL : undefined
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
	#debounceTimer: ReturnType<typeof setTimeout> | null = null;
	#forcedModeForTest: AuthRuntimeMode | null = null;

	constructor() {
		this.#cloudToken = readSafeStorage(CLOUD_TOKEN_STORAGE_KEY);
		this.#localVaultToken = readSafeStorage(LOCAL_VAULT_TOKEN_STORAGE_KEY);
		this.#deviceId = getOrCreateDeviceId();

		setApiAuthTokenGetter(() =>
			this.mode === 'cloud_api' ? this.#cloudToken : this.#localVaultToken
		);
		setApiDeviceIdGetter(() => this.#deviceId);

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

			const activeCards = cards.filter((c) => !c.deletedAt);
			const activeFolders = folders.filter((f) => !f.deletedAt);
			const customFolders = activeFolders.filter(
				(f) => !f.isSystemDefault && f.id !== SYSTEM_DEFAULT_FOLDER_ID
			);
			const activeKanji = kanjiLogs.filter((k) => !k.deletedAt);
			const activeExams = exams.filter((e) => !e.deletedAt);
			const activeNotes = notes.filter(
				(n) => !n.deletedAt && typeof n.content === 'string' && n.content.trim().length > 0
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
				streakDays: settingsRow?.streakDays ?? 0
			};
		}, INITIAL_GUEST_PREVIEW);

		onStudyWorkspaceMutated(() => {
			this.#scheduleBackgroundSync();
		});

		if (browser && typeof window !== 'undefined') {
			window.addEventListener('online', () => {
				if (this.status === 'authenticated' && this.mode === 'cloud_api') {
					void this.syncNow();
				}
			});
		}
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

	#setToken(mode: AuthRuntimeMode, token: string | null): void {
		if (mode === 'cloud_api') {
			this.#cloudToken = token;
			writeSafeStorage(CLOUD_TOKEN_STORAGE_KEY, token);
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

		this.#initPromise = (async () => {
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
				await this.#bootLocalVaultMode();
			}
		})();

		return this.#initPromise;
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
				demoAdminEnabled: Boolean(sessionStatus.demoAdminAvailable),
				demoAdminEmail: sessionStatus.demoAdminEmail
			};

			if (sessionStatus.authenticated && sessionStatus.user) {
				this.user = sessionStatus.user;
				this.status = 'authenticated';
				this.lastSyncedAt = sessionStatus.user.lastSyncAt ?? null;
				this.syncState = 'synced';
				this.syncErrorVi = null;
				await this.#ensureWorkspaceAlignedOnBoot(sessionStatus.user);
			} else {
				if (this.#cloudToken) {
					this.#setToken('cloud_api', null);
				}
				await this.#ensureGuestWorkspaceOnBoot();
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
			await this.#ensureWorkspaceAlignedOnBoot(resolved.user);
			return;
		}

		if (this.#localVaultToken) {
			this.#setToken('local_vault', null);
		}
		await this.#ensureGuestWorkspaceOnBoot();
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
		} catch {
			return await this.register({
				email: DEMO_LEARNER_EMAIL,
				password: DEMO_LEARNER_PASSWORD,
				displayName: 'Nguyễn Minh Anh',
				targetJlptLevel: 'N3'
			});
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
				// Transition Guest -> Authenticated: check meaningful Guest study data (#94 point 6)
				const capturedGuest = await captureActiveWorkspaceSnapshot();
				if (hasMeaningfulGuestActivity(capturedGuest)) {
					guestDatasetToMerge = capturedGuest;
				}
			}
		}

		this.#setToken(this.mode, sessionRes.sessionToken);
		this.user = targetUser;
		this.status = 'authenticated';
		this.syncErrorVi = null;

		const existingAccountSnap = await localVaultGetAccountSnapshot(targetUser.id);
		const accountBaseDataset =
			existingAccountSnap?.dataset ??
			sameAccountWorkspace ??
			createEmptyStudyDatasetSnapshot();

		if (guestDatasetToMerge) {
			await this.mergeGuestProgress(guestDatasetToMerge, targetUser, accountBaseDataset);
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
			await this.syncNow({ forceFullPull: (existingAccountSnap?.serverSeq ?? 0) === 0 });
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
			this.lastSyncedAt = saved.savedAt;
			this.syncState = 'synced';
			this.user = { ...targetUser, lastSyncAt: saved.savedAt, syncSeq: saved.serverSeq };
		}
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
		const plainGuest = $state.snapshot(guestSnapshot) as StudyDatasetSnapshot;
		const existingSnap = baseAccountDataset
			? ($state.snapshot(baseAccountDataset) as StudyDatasetSnapshot)
			: ((await localVaultGetAccountSnapshot(targetUser.id))?.dataset ??
				createEmptyStudyDatasetSnapshot());

		const mergedReport = mergeStudyDatasetsWithReport(existingSnap, plainGuest, {
			ownerUserId: targetUser.id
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
	 * per-user snapshot persistence in `local_vault`).
	 */
	syncNow = async (
		opts: { isGuestMerge?: boolean; forceFullPull?: boolean; timeoutMs?: number } = {}
	): Promise<SyncResponse | null> => {
		if (this.status !== 'authenticated' || !this.user) return null;
		if (this.#syncInFlight) return this.#syncInFlight;

		this.#clearDebounceTimer();
		const activeUser = $state.snapshot(this.user) as AuthUser;

		this.#syncInFlight = (async (): Promise<SyncResponse | null> => {
			this.syncState = 'syncing';
			this.syncErrorVi = null;

			try {
				const localDataset = await captureActiveWorkspaceSnapshot();

				if (this.mode === 'local_vault') {
					const saved = await localVaultSaveAccountSnapshot(
						activeUser.id,
						localDataset,
						'local_vault',
						{ dirtySync: false }
					);
					this.lastSyncedAt = saved.savedAt;
					this.syncState = 'synced';
					if (this.user?.id === activeUser.id) {
						this.user = {
							...this.user,
							lastSyncAt: saved.savedAt,
							syncSeq: saved.serverSeq
						};
					}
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
				const sinceSeq = opts.forceFullPull ? 0 : (prevSnap?.serverSeq ?? 0);
				const reqPayload: SyncRequest = {
					sinceSeq,
					isGuestMerge: opts.isGuestMerge,
					deviceId: this.#deviceId,
					changes: datasetToSyncPayload(localDataset)
				};

				const controller = opts.timeoutMs ? new AbortController() : undefined;
				const timer =
					controller && opts.timeoutMs
						? setTimeout(() => controller.abort(), opts.timeoutMs)
						: null;

				let syncRes: SyncResponse;
				try {
					syncRes = await apiPost<SyncResponse>('/api/v1/sync', reqPayload, {
						signal: controller?.signal
					});
				} finally {
					if (timer) clearTimeout(timer);
				}

				const remoteDataset = syncPayloadToDataset(
					syncRes.remoteChanges,
					normalizeJlptLevel(activeUser.targetJlptLevel)
				);
				const hasRemoteChanges =
					remoteDataset.srsCards.length > 0 ||
					remoteDataset.notebooks.length > 0 ||
					remoteDataset.notebookItems.length > 0 ||
					remoteDataset.kanjiCopyLogs.length > 0 ||
					remoteDataset.examAttempts.length > 0 ||
					remoteDataset.dailyStats.length > 0 ||
					remoteDataset.uiPrefs !== null ||
					remoteDataset.srsReviewLogs.length > 0 ||
					remoteDataset.ghostReviews.length > 0 ||
					remoteDataset.errorBank.length > 0 ||
					remoteDataset.readingProgress.length > 0;

				const finalDataset = hasRemoteChanges
					? mergeStudyDatasetsWithReport(localDataset, remoteDataset, {
							ownerUserId: activeUser.id
						}).dataset
					: localDataset;

				if (this.user?.id === activeUser.id) {
					await replaceActiveWorkspaceWithDataset(finalDataset, {
						ownerUserId: activeUser.id,
						displayName: this.user.displayName,
						targetJlptLevel: normalizeJlptLevel(this.user.targetJlptLevel),
						syncedAt: syncRes.syncedAt
					});
				}

				await localVaultSaveAccountSnapshot(activeUser.id, finalDataset, 'cloud_api', {
					dirtySync: false,
					serverSeq: syncRes.serverSeq
				});

				this.lastSyncedAt = syncRes.syncedAt;
				this.syncState = 'synced';
				if (this.user?.id === activeUser.id) {
					this.user = {
						...this.user,
						lastSyncAt: syncRes.syncedAt,
						syncSeq: syncRes.serverSeq
					};
				}
				return syncRes;
			} catch (err) {
				const curDataset = await captureActiveWorkspaceSnapshot();
				await localVaultSaveAccountSnapshot(activeUser.id, curDataset, this.mode, {
					dirtySync: true
				});
				this.syncState = 'error';
				this.syncErrorVi =
					err instanceof Error
						? err.message
						: 'Chưa thể đồng bộ đám mây. Tiến độ của bạn đã được bảo toàn an toàn trên máy.';
				return null;
			}
		})().finally(() => {
			this.#syncInFlight = null;
		});

		return this.#syncInFlight;
	};

	updateProfile = async (patch: AuthUpdateProfileRequest): Promise<AuthUser> => {
		if (!this.user || this.status !== 'authenticated') {
			throw makeVaultProblemError(
				401,
				'AUTH_REQUIRED',
				'Yui lòng đăng nhập',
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
	};

	logout = async (): Promise<void> => {
		this.#clearDebounceTimer();
		const activeUser = this.user ? ($state.snapshot(this.user) as AuthUser) : null;
		const activeMode = this.mode;
		const rawToken = this.#getToken(activeMode);

		if (activeUser && hasIndexedDb()) {
			if (activeMode === 'cloud_api') {
				try {
					await this.syncNow({ timeoutMs: 2_500 });
				} catch {
					// Snapshot already saved locally
				}
			}
			const finalSnapshot = await captureActiveWorkspaceSnapshot();
			await localVaultSaveAccountSnapshot(activeUser.id, finalSnapshot, activeMode, {
				dirtySync: false
			});
		}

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
	};

	/**
	 * Refresh current user profile from server or local vault.
	 */
	refreshSession = async (): Promise<AuthUser | null> => {
		if (this.mode === 'local_vault') {
			const resolved = await localVaultResolveSession(this.#localVaultToken);
			this.user = resolved?.user ?? null;
			this.status = resolved ? 'authenticated' : 'guest';
			return this.user;
		}
		try {
			const res = await apiGet<AuthSessionStatusResponse>('/api/v1/auth/session');
			if (res.authenticated && res.user) {
				this.user = res.user;
				this.status = 'authenticated';
				return res.user;
			}
			this.user = null;
			this.status = 'guest';
			return null;
		} catch {
			return this.user;
		}
	};

	/**
	 * Test helper allowing Vitest suites to pin `local_vault` or `cloud_api` deterministically.
	 */
	setRuntimeModeForTesting = async (mode: AuthRuntimeMode | null): Promise<void> => {
		this.#clearDebounceTimer();
		this.#forcedModeForTest = mode;
		this.#initPromise = null;
		if (mode) {
			await this.init({ force: true });
		}
	};
}

export const authStore = new AuthSyncController();
