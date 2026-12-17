import { apiDelete, apiGet, apiPatch, apiPost, foldVietnamese } from '$api/client';
import {
	captureActiveWorkspaceSnapshot,
	createEmptyStudyDatasetSnapshot,
	duroDb,
	toPlainCloneable,
	type LocalAdminAuditLogRecord,
	type LocalBillingEventRecord,
	type LocalRedemptionCodeRecord,
	type LocalVaultAccount,
	type StudyDatasetSnapshot
} from '$db/duro-db';
import {
	BILLING_CONFIG_SETTING_KEY,
	createVaultAccountRecord,
	ensureLocalVaultSeeded,
	generateLocalRedeemCode,
	getLocalBillingSettingsRecord,
	getLocalUsageSnapshot,
	hashPasswordPbkdf2,
	localVaultSaveAccountSnapshot,
	makeVaultId,
	makeVaultProblemError,
	normalizeBillingSettings,
	normalizeJlptLevel,
	normalizeRedeemCode,
	normalizeVaultEmail,
	sha256Hex,
	toAuthUserFromVaultAccount,
	validateDisplayName
} from '$db/local-auth-vault';
import {
	computeUserStudySummary,
	createEmptyMasteryCounts,
	createEmptyUserStudySummary
} from '$db/study-sync-merger';
import { authStore } from '$runes/auth-sync.svelte';
import { entitlements } from '$runes/entitlements.svelte';
import type {
	AccountStatus,
	AdminAuditAction,
	AdminAuditFilterParams,
	AdminAuditLogEntry,
	AdminAuditLogListResponse,
	AdminBillingSettingsResponse,
	AdminCreateRedeemCodeRequest,
	AdminCreateUserRequest,
	AdminDailyStatPoint,
	AdminExamAttemptSummary,
	AdminKanjiLogSummary,
	AdminNotebookSummary,
	AdminOverview,
	AdminPlanBreakdown,
	AdminResetPasswordRequest,
	AdminSrsCardPreview,
	AdminUpdateBillingSettingsRequest,
	AdminUpdateRoleRequest,
	AdminUpdateStatusRequest,
	AdminUpdateUserPlanRequest,
	AdminUpdateUserRequest,
	AdminUserDetail,
	AdminUserFilterParams,
	AdminUserListItem,
	AdminUserListResponse,
	BillingEventItem,
	BillingSettings,
	JlptLevel,
	MasteryVisualCounts,
	PlanStatus,
	PlanTier,
	RedemptionCodeItem,
	UserRole,
	UserStudySummary
} from '$types/contracts';

function makeAuditId(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
	}
	return `aud_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeSummary(summary: Partial<UserStudySummary> | undefined | null): UserStudySummary {
	const base = createEmptyUserStudySummary();
	if (!summary) return base;
	const masteryCounts: MasteryVisualCounts = {
		...createEmptyMasteryCounts(),
		...(summary.masteryCounts ?? {})
	};
	return {
		...base,
		...summary,
		masteryCounts
	};
}

function normalizeUserListItem(raw: AdminUserListItem): AdminUserListItem {
	return {
		...raw,
		planTier: raw.planTier ?? 'free',
		planStatus: raw.planStatus ?? 'active',
		authProviders: Array.isArray(raw.authProviders) ? raw.authProviders : ['password'],
		studySummary: normalizeSummary(raw.studySummary)
	};
}

function normalizeOverview(raw: Partial<AdminOverview>, mode: AdminOverview['mode']): AdminOverview {
	const totalUsers = raw.totalUsers ?? 0;
	const adminUsersCount = raw.adminUsersCount ?? 0;
	const activeAdminsCount = raw.activeAdminsCount ?? adminUsersCount;
	const activeAccountsCount = raw.activeAccountsCount ?? 0;
	const suspendedUsersCount =
		raw.suspendedUsersCount ?? Math.max(0, totalUsers - activeAccountsCount);
	const learnerUsersCount =
		raw.learnerUsersCount ?? Math.max(0, totalUsers - adminUsersCount);

	const fsrs = raw.fsrsDistribution;
	const masteryDistribution: MasteryVisualCounts = raw.masteryDistribution
		? { ...createEmptyMasteryCounts(), ...raw.masteryDistribution }
		: {
				unseen: fsrs?.newCards ?? 0,
				learning: fsrs?.learningCards ?? 0,
				memorizing: (fsrs?.youngCards ?? 0) + (fsrs?.matureCards ?? 0),
				fading_due: fsrs?.leechCards ?? 0,
				mastered: fsrs?.masteredCards ?? 0
			};

	const jlptDistribution: Record<string, number> = {
		N5: 0,
		N4: 0,
		N3: 0,
		N2: 0,
		N1: 0,
		...(raw.jlptDistribution ?? {})
	};

	return {
		mode,
		totalUsers,
		activeUsers7d: raw.activeUsers7d ?? 0,
		newRegistrations7d: raw.newRegistrations7d ?? 0,
		activeAccountsCount,
		suspendedUsersCount,
		adminUsersCount,
		activeAdminsCount,
		learnerUsersCount,
		totalSyncedSrsCards: raw.totalSyncedSrsCards ?? 0,
		totalSyncedNotebooks: raw.totalSyncedNotebooks ?? 0,
		totalKanjiCopySessions: raw.totalKanjiCopySessions ?? 0,
		totalJlptAttempts: raw.totalJlptAttempts ?? 0,
		masteryDistribution,
		fsrsDistribution: fsrs,
		jlptDistribution,
		roleStatusBreakdown: {
			activeUsers: activeAccountsCount,
			suspendedUsers: suspendedUsersCount,
			adminUsers: adminUsersCount,
			learnerUsers: learnerUsersCount
		},
		billingEnabled: raw.billingEnabled ?? false,
		planBreakdown: raw.planBreakdown ?? {
			free: 0,
			proActive: 0,
			proExpired: 0,
			ultra: 0
		},
		aiCreditsTodayTotal: raw.aiCreditsTodayTotal ?? 0,
		aiCreditsMonthTotal: raw.aiCreditsMonthTotal ?? 0,
		aiBackendMode: raw.aiBackendMode ?? (mode === 'local_vault' ? 'local_demo' : 'unknown'),
		aiCacheEntries: raw.aiCacheEntries ?? 0,
		activeSessionsTotal: raw.activeSessionsTotal ?? 0,
		generatedAt: raw.generatedAt ?? new Date().toISOString()
	};
}

function normalizeUserDetail(raw: AdminUserDetail): AdminUserDetail {
	const user = normalizeUserListItem(raw.user);
	const masteryCounts: MasteryVisualCounts = {
		...user.studySummary.masteryCounts,
		...(raw.masteryCounts ?? {})
	};
	return {
		user,
		activeSessionsCount: raw.activeSessionsCount ?? 0,
		masteryCounts,
		activeGhostCount: raw.activeGhostCount ?? 0,
		activeLeechCount: raw.activeLeechCount ?? user.studySummary.leechCards ?? 0,
		notebooks: Array.isArray(raw.notebooks) ? raw.notebooks : [],
		recentCards: Array.isArray(raw.recentCards) ? raw.recentCards : [],
		kanjiCopyLogs: Array.isArray(raw.kanjiCopyLogs) ? raw.kanjiCopyLogs : [],
		examAttempts: Array.isArray(raw.examAttempts) ? raw.examAttempts : [],
		dailyStats14d: Array.isArray(raw.dailyStats14d) ? raw.dailyStats14d : [],
		recentAuditLogs: Array.isArray(raw.recentAuditLogs) ? raw.recentAuditLogs : [],
		billingEvents: Array.isArray(raw.billingEvents) ? raw.billingEvents : [],
		aiCreditsToday: raw.aiCreditsToday ?? 0,
		aiCreditsMonth: raw.aiCreditsMonth ?? 0
	};
}

function toAuditEntry(rec: LocalAdminAuditLogRecord): AdminAuditLogEntry {
	return {
		id: rec.id,
		actorUserId: rec.actorUserId ?? undefined,
		actorName: rec.actorName,
		actorEmail: rec.actorEmail,
		action: rec.action,
		targetUserId: rec.targetUserId ?? undefined,
		targetName: rec.targetName,
		targetEmail: rec.targetEmail,
		summaryVi: rec.summaryVi,
		reasonVi: rec.reasonVi,
		metadataJson: rec.metadataJson,
		createdAt: rec.createdAt
	};
}

function toRedeemCodeItem(rec: LocalRedemptionCodeRecord): RedemptionCodeItem {
	return {
		code: rec.code,
		planTier: rec.planTier,
		durationDays: rec.durationDays,
		maxUses: rec.maxUses,
		usedCount: rec.usedCount,
		noteVi: rec.noteVi,
		expiresAt: rec.expiresAt ?? null,
		revokedAt: rec.revokedAt ?? null,
		createdBy: rec.createdBy,
		createdAt: rec.createdAt
	};
}

function toBillingEventItem(rec: LocalBillingEventRecord): BillingEventItem {
	return {
		id: rec.id,
		userId: rec.userId,
		userEmail: rec.userEmail,
		eventType: rec.eventType,
		fromTier: rec.fromTier,
		toTier: rec.toTier,
		provider: rec.provider,
		externalRef: rec.externalRef,
		amountVnd: rec.amountVnd,
		actorUserId: rec.actorUserId,
		actorEmail: rec.actorEmail,
		noteVi: rec.noteVi,
		createdAt: rec.createdAt
	};
}

interface VerifiedLocalAdminContext {
	actor: LocalVaultAccount;
	sessionTokenHash: string;
}

/**
 * Verifies BOTH the active session token in `localVaultSessions` (unrevoked, unexpired, matching
 * `authStore.user.id`) AND that the backing `localAccounts` row is active with `role === 'admin'`.
 */
async function requireLocalVaultAdminActor(): Promise<VerifiedLocalAdminContext> {
	await ensureLocalVaultSeeded();
	if (authStore.status !== 'authenticated' || !authStore.user) {
		throw makeVaultProblemError(
			401,
			'AUTH_REQUIRED',
			'Yêu cầu đăng nhập',
			'Vui lòng đăng nhập bằng tài khoản Quản trị viên để truy cập khu vực này.'
		);
	}

	const rawToken = authStore.getLocalVaultTokenForVerification();
	if (!rawToken) {
		throw makeVaultProblemError(
			401,
			'AUTH_SESSION_EXPIRED',
			'Phiên đăng nhập hết hạn',
			'Không tìm thấy mã phiên quản trị hợp lệ. Vui lòng đăng nhập lại.'
		);
	}

	const sessionTokenHash = await sha256Hex(rawToken);
	const session = await duroDb.localVaultSessions.get(sessionTokenHash);
	if (
		!session ||
		session.revokedNum === 1 ||
		Boolean(session.revokedAt) ||
		Date.parse(session.expiresAt) <= Date.now() ||
		session.accountId !== authStore.user.id
	) {
		throw makeVaultProblemError(
			401,
			'AUTH_SESSION_EXPIRED',
			'Phiên đăng nhập hết hạn',
			'Phiên quản trị của bạn đã hết hạn hoặc bị thu hồi. Vui lòng đăng nhập lại.'
		);
	}

	const actor = await duroDb.localAccounts.get(session.accountId);
	if (!actor) {
		throw makeVaultProblemError(
			401,
			'AUTH_SESSION_EXPIRED',
			'Phiên đăng nhập hết hạn',
			'Phiên đăng nhập không còn hiệu lực. Vui lòng đăng nhập lại.'
		);
	}
	if (actor.status === 'suspended') {
		throw makeVaultProblemError(
			403,
			'AUTH_ACCOUNT_SUSPENDED',
			'Tài khoản đang bị tạm khóa',
			'Tài khoản của bạn đã bị tạm khóa.'
		);
	}
	if (actor.role !== 'admin') {
		throw makeVaultProblemError(
			403,
			'ADMIN_FORBIDDEN',
			'Không có quyền quản trị',
			'Bạn cần quyền Quản trị viên (Admin) để truy cập khu vực này.'
		);
	}
	return { actor, sessionTokenHash };
}

async function syncCurrentActorLiveSnapshotIfLocal(): Promise<void> {
	if (authStore.mode === 'local_vault' && authStore.status === 'authenticated' && authStore.user) {
		const settingsRow = await duroDb.userSettings.get('default');
		if (settingsRow?.userId === authStore.user.id) {
			const liveDataset = await captureActiveWorkspaceSnapshot();
			await localVaultSaveAccountSnapshot(authStore.user.id, liveDataset, 'local_vault', {
				dirtySync: false
			});
		}
	}
}

async function buildLocalAdminUserItem(
	account: LocalVaultAccount,
	snapshotDataset?: StudyDatasetSnapshot,
	cachedSummary?: UserStudySummary
): Promise<AdminUserListItem> {
	const summary =
		cachedSummary ??
		(snapshotDataset
			? computeUserStudySummary(snapshotDataset)
			: createEmptyUserStudySummary(account.updatedAt));
	return {
		...toAuthUserFromVaultAccount(account),
		suspendedReason: account.suspendedReason,
		lastActiveAt: account.lastActiveAt ?? account.lastLoginAt ?? account.updatedAt,
		studySummary: normalizeSummary(summary)
	};
}

function cleanFilterValue<T extends string>(val: T | 'all' | '' | undefined): string | undefined {
	if (!val || val === 'all') return undefined;
	return val;
}

function classifyAccountPlanState(
	acc: LocalVaultAccount,
	nowMs: number
): 'free' | 'pro_active' | 'pro_expired' | 'ultra' {
	const tier = acc.planTier ?? 'free';
	const status = acc.planStatus ?? 'active';
	if (tier === 'ultra' && status === 'active') return 'ultra';
	if (tier === 'pro') {
		if (status !== 'active') return 'pro_expired';
		if (acc.planExpiresAt) {
			const expMs = Date.parse(acc.planExpiresAt);
			if (Number.isFinite(expMs) && expMs <= nowMs) return 'pro_expired';
		}
		return 'pro_active';
	}
	return 'free';
}

function matchesPlanFilter(
	acc: LocalVaultAccount,
	planFilter: string,
	nowMs: number
): boolean {
	const state = classifyAccountPlanState(acc, nowMs);
	switch (planFilter) {
		case 'free':
			return state === 'free';
		case 'ultra':
			return state === 'ultra';
		case 'pro':
			return state === 'pro_active';
		case 'pro_expired':
			return state === 'pro_expired';
		case 'pro_expiring': {
			if (state !== 'pro_active' || !acc.planExpiresAt) return false;
			const expMs = Date.parse(acc.planExpiresAt);
			return Number.isFinite(expMs) && expMs > nowMs && expMs <= nowMs + 7 * 86_400_000;
		}
		default:
			return true;
	}
}

function createAuditRecord(params: {
	actor: LocalVaultAccount;
	action: AdminAuditAction;
	target: Pick<LocalVaultAccount, 'id' | 'displayName' | 'email'>;
	summaryVi: string;
	reasonVi?: string;
	metadata?: Record<string, unknown>;
	nowIso: string;
}): LocalAdminAuditLogRecord {
	const cleanReason = params.reasonVi?.trim() || undefined;
	return {
		id: makeAuditId(),
		actorUserId: params.actor.id,
		actorUserIdKey: params.actor.id,
		actorName: params.actor.displayName,
		actorEmail: params.actor.email,
		action: params.action,
		targetUserId: params.target.id,
		targetUserIdKey: params.target.id,
		targetName: params.target.displayName,
		targetEmail: params.target.email,
		summaryVi: params.summaryVi,
		reasonVi: cleanReason,
		metadataJson: params.metadata ? JSON.stringify(params.metadata) : undefined,
		createdAt: params.nowIso
	};
}

class DualModeAdminClient {
	getOverview = async (): Promise<AdminOverview> => {
		await authStore.init();
		if (authStore.mode === 'cloud_api') {
			const raw = await apiGet<AdminOverview>('/api/v1/admin/overview');
			return normalizeOverview(raw, 'cloud_api');
		}

		await requireLocalVaultAdminActor();
		await syncCurrentActorLiveSnapshotIfLocal();

		const [accounts, snapshots, sessions, billingRec] = await Promise.all([
			duroDb.localAccounts.toArray(),
			duroDb.localAccountSnapshots.toArray(),
			duroDb.localVaultSessions.toArray(),
			getLocalBillingSettingsRecord()
		]);
		const snapMap = new Map(snapshots.map((s) => [s.accountId, s]));

		const now = new Date();
		const nowMs = now.getTime();
		const sevenDaysAgoMs = nowMs - 7 * 86_400_000;

		let activeUsers7d = 0;
		let newRegistrations7d = 0;
		let activeAccountsCount = 0;
		let suspendedUsersCount = 0;
		let adminUsersCount = 0;
		let activeAdminsCount = 0;
		let totalSyncedSrsCards = 0;
		let totalSyncedNotebooks = 0;
		let totalKanjiCopySessions = 0;
		let totalJlptAttempts = 0;
		let aiCreditsTodayTotal = 0;
		let aiCreditsMonthTotal = 0;

		const planBreakdown: AdminPlanBreakdown = {
			free: 0,
			proActive: 0,
			proExpired: 0,
			ultra: 0
		};

		const masteryDistribution = createEmptyMasteryCounts();
		const fsrsDistribution = {
			newCards: 0,
			learningCards: 0,
			youngCards: 0,
			matureCards: 0,
			masteredCards: 0,
			leechCards: 0
		};
		const jlptDistribution: Record<string, number> = { N5: 0, N4: 0, N3: 0, N2: 0, N1: 0 };

		for (const acc of accounts) {
			if (acc.status === 'active') activeAccountsCount += 1;
			else suspendedUsersCount += 1;

			if (acc.role === 'admin') {
				adminUsersCount += 1;
				if (acc.status === 'active') activeAdminsCount += 1;
			}

			const planClass = classifyAccountPlanState(acc, nowMs);
			if (planClass === 'ultra') planBreakdown.ultra += 1;
			else if (planClass === 'pro_active') planBreakdown.proActive += 1;
			else if (planClass === 'pro_expired') planBreakdown.proExpired += 1;
			else planBreakdown.free += 1;

			const usage = getLocalUsageSnapshot(acc.id, now);
			aiCreditsTodayTotal += usage.aiCreditsToday;
			aiCreditsMonthTotal += usage.aiCreditsMonth;

			jlptDistribution[acc.targetJlptLevel] =
				(jlptDistribution[acc.targetJlptLevel] ?? 0) + 1;

			if (Date.parse(acc.createdAt) >= sevenDaysAgoMs) {
				newRegistrations7d += 1;
			}

			const lastActMs = Date.parse(acc.lastActiveAt ?? acc.lastLoginAt ?? acc.updatedAt);
			if (Number.isFinite(lastActMs) && lastActMs >= sevenDaysAgoMs) {
				activeUsers7d += 1;
			}

			const snap = snapMap.get(acc.id);
			if (snap) {
				const sum = computeUserStudySummary(snap.dataset, now);
				totalSyncedSrsCards += sum.totalCards;
				totalSyncedNotebooks += sum.notebooksCount;
				totalKanjiCopySessions += sum.kanjiSessionsCount;
				totalJlptAttempts += sum.jlptAttemptsCount;

				masteryDistribution.unseen += sum.masteryCounts.unseen;
				masteryDistribution.learning += sum.masteryCounts.learning;
				masteryDistribution.memorizing += sum.masteryCounts.memorizing;
				masteryDistribution.fading_due += sum.masteryCounts.fading_due;
				masteryDistribution.mastered += sum.masteryCounts.mastered;

				fsrsDistribution.newCards += sum.newCards;
				fsrsDistribution.learningCards += sum.learningCards;
				fsrsDistribution.youngCards += sum.youngCards;
				fsrsDistribution.matureCards += sum.matureCards;
				fsrsDistribution.masteredCards += sum.masteredCards;
				fsrsDistribution.leechCards += sum.leechCards;
			}
		}

		const activeSessionsTotal = sessions.filter(
			(s) => s.revokedNum === 0 && !s.revokedAt && Date.parse(s.expiresAt) > nowMs
		).length;

		return normalizeOverview(
			{
				mode: 'local_vault',
				totalUsers: accounts.length,
				activeUsers7d,
				newRegistrations7d,
				activeAccountsCount,
				suspendedUsersCount,
				adminUsersCount,
				activeAdminsCount,
				learnerUsersCount: Math.max(0, accounts.length - adminUsersCount),
				totalSyncedSrsCards,
				totalSyncedNotebooks,
				totalKanjiCopySessions,
				totalJlptAttempts,
				masteryDistribution,
				fsrsDistribution,
				jlptDistribution,
				billingEnabled: billingRec.settings.billingEnabled,
				planBreakdown,
				aiCreditsTodayTotal,
				aiCreditsMonthTotal,
				aiBackendMode: 'local_demo',
				aiCacheEntries: 0,
				activeSessionsTotal,
				generatedAt: now.toISOString()
			},
			'local_vault'
		);
	};

	listUsers = async (
		filter: AdminUserFilterParams = {}
	): Promise<AdminUserListResponse> => {
		await authStore.init();
		const page = Math.max(1, filter.page ?? 1);
		const pageSize = Math.min(100, Math.max(1, filter.pageSize ?? 20));
		const q = filter.q?.trim() || undefined;
		const role = cleanFilterValue(filter.role);
		const status = cleanFilterValue(filter.status);
		const jlpt = cleanFilterValue(filter.jlpt);
		const plan = cleanFilterValue(filter.plan);
		const sort = filter.sort || 'created_desc';

		if (authStore.mode === 'cloud_api') {
			const res = await apiGet<AdminUserListResponse>('/api/v1/admin/users', {
				params: { q, role, status, jlpt, plan, sort, page, pageSize }
			});
			return {
				...res,
				items: (res.items ?? []).map(normalizeUserListItem),
				totalPages: Math.max(1, res.totalPages || Math.ceil((res.total ?? 0) / pageSize))
			};
		}

		await requireLocalVaultAdminActor();
		await syncCurrentActorLiveSnapshotIfLocal();

		const [accounts, snapshots] = await Promise.all([
			duroDb.localAccounts.toArray(),
			duroDb.localAccountSnapshots.toArray()
		]);
		const snapMap = new Map(snapshots.map((s) => [s.accountId, s]));
		const now = new Date();
		const nowMs = now.getTime();

		const foldedQuery = q ? foldVietnamese(q) : '';
		const filteredAccounts = accounts.filter((acc) => {
			if (role && acc.role !== role) return false;
			if (status && acc.status !== status) return false;
			if (jlpt && acc.targetJlptLevel !== jlpt) return false;
			if (plan && !matchesPlanFilter(acc, plan, nowMs)) return false;
			if (foldedQuery) {
				const haystack = foldVietnamese(`${acc.displayName} ${acc.email} ${acc.id}`);
				if (!haystack.includes(foldedQuery)) return false;
			}
			return true;
		});

		const fullItems = await Promise.all(
			filteredAccounts.map((acc) => {
				const snap = snapMap.get(acc.id);
				const summary = snap ? computeUserStudySummary(snap.dataset, now) : undefined;
				return buildLocalAdminUserItem(acc, snap?.dataset, summary);
			})
		);

		fullItems.sort((a, b) => {
			switch (sort) {
				case 'created_asc':
					return a.createdAt.localeCompare(b.createdAt);
				case 'name_asc':
					return a.displayName.localeCompare(b.displayName, 'vi');
				case 'cards_desc':
					return b.studySummary.totalCards - a.studySummary.totalCards;
				case 'active_desc':
					return (b.lastActiveAt ?? '').localeCompare(a.lastActiveAt ?? '');
				case 'created_desc':
				default:
					return b.createdAt.localeCompare(a.createdAt);
			}
		});

		const total = fullItems.length;
		const totalPages = Math.max(1, Math.ceil(total / pageSize));
		const start = (page - 1) * pageSize;
		const items = fullItems.slice(start, start + pageSize);

		return {
			items,
			total,
			page,
			pageSize,
			totalPages
		};
	};

	getUserDetail = async (userId: string): Promise<AdminUserDetail> => {
		await authStore.init();
		if (authStore.mode === 'cloud_api') {
			const raw = await apiGet<AdminUserDetail>(
				`/api/v1/admin/users/${encodeURIComponent(userId)}`
			);
			return normalizeUserDetail(raw);
		}

		await requireLocalVaultAdminActor();
		await syncCurrentActorLiveSnapshotIfLocal();

		const [account, snap, sessions, auditRecords, billingEventRecords] = await Promise.all([
			duroDb.localAccounts.get(userId),
			duroDb.localAccountSnapshots.get(userId),
			duroDb.localVaultSessions.where('accountId').equals(userId).toArray(),
			duroDb.localAuditLogs.where('targetUserIdKey').equals(userId).toArray(),
			duroDb.localBillingEvents.where('userId').equals(userId).toArray()
		]);

		if (!account) {
			throw makeVaultProblemError(
				404,
				'ADMIN_USER_NOT_FOUND',
				'Không tìm thấy người dùng',
				'Tài khoản người dùng yêu cầu không tồn tại hoặc đã bị xóa.'
			);
		}

		const now = new Date();
		const nowMs = now.getTime();
		const dataset = snap?.dataset ?? createEmptyStudyDatasetSnapshot();
		const summary = computeUserStudySummary(dataset, now);
		const userItem = await buildLocalAdminUserItem(account, dataset, summary);
		const usage = getLocalUsageSnapshot(userId, now);

		const activeCards = (dataset.srsCards ?? []).filter((c) => !c.deletedAt);
		const activeNotebooks = (dataset.notebooks ?? []).filter((f) => !f.deletedAt);
		const activeGhosts = (dataset.ghostReviews ?? []).filter(
			(g) => !g.deletedAt && g.status === 'active'
		);

		const notebooks: AdminNotebookSummary[] = activeNotebooks.map((nb) => ({
			id: nb.id,
			name: nb.name,
			colorTag: nb.colorTag,
			cardCount: activeCards.filter((c) => c.folderIds?.includes(nb.id)).length,
			updatedAt: nb.updatedAt
		}));

		const recentCards: AdminSrsCardPreview[] = [...activeCards]
			.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
			.slice(0, 12)
			.map((c) => ({
				id: c.id,
				targetType: c.targetType,
				headword: c.headword,
				reading: c.reading,
				meaningVi: c.meaningVi,
				jlptLevel: c.jlptLevel ?? undefined,
				state: c.state,
				stability: Math.round(c.stability * 10) / 10,
				reps: c.reps,
				lapses: c.lapses,
				isLeech: c.isLeech,
				dueAt: c.dueAt
			}));

		const kanjiCopyLogs: AdminKanjiLogSummary[] = [...(dataset.kanjiCopyLogs ?? [])]
			.filter((k) => !k.deletedAt)
			.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
			.slice(0, 10)
			.map((k) => ({
				id: k.id,
				kanji: k.kanji,
				status: k.status,
				completedCells: k.completedCells,
				totalCells: k.totalCells,
				stage3AvgAccuracy: k.stage3AvgAccuracy,
				updatedAt: k.updatedAt
			}));

		const examAttempts: AdminExamAttemptSummary[] = [...(dataset.examAttempts ?? [])]
			.filter((e) => !e.deletedAt)
			.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
			.slice(0, 10)
			.map((e) => ({
				id: e.id,
				examId: e.examId,
				examTitleVi: e.examTitleVi,
				jlptLevel: e.jlptLevel,
				status: e.status,
				totalScore: e.totalScore ?? 0,
				maxScore: e.maxScore ?? 180,
				passed: Boolean(e.passed ?? e.isPassed),
				submittedAt: e.submittedAt ?? null,
				updatedAt: e.updatedAt
			}));

		const dailyStats14d: AdminDailyStatPoint[] = [...(dataset.dailyStats ?? [])]
			.filter((d) => !d.deletedAt)
			.sort((a, b) => b.studyDateLocal.localeCompare(a.studyDateLocal))
			.slice(0, 14)
			.reverse()
			.map((d) => ({
				studyDateLocal: d.studyDateLocal,
				completedCount: d.completedCount,
				correctCount: d.correctCount,
				targetCount: d.targetCount,
				durationSeconds: d.durationSeconds
			}));

		const activeSessionsCount = sessions.filter(
			(s) => s.revokedNum === 0 && !s.revokedAt && Date.parse(s.expiresAt) > nowMs
		).length;

		const recentAuditLogs = [...auditRecords]
			.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
			.slice(0, 10)
			.map(toAuditEntry);

		const billingEvents = [...billingEventRecords]
			.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
			.slice(0, 20)
			.map(toBillingEventItem);

		return {
			user: userItem,
			activeSessionsCount,
			masteryCounts: summary.masteryCounts,
			activeGhostCount: activeGhosts.length,
			activeLeechCount: summary.leechCards,
			notebooks,
			recentCards,
			kanjiCopyLogs,
			examAttempts,
			dailyStats14d,
			recentAuditLogs,
			billingEvents,
			aiCreditsToday: usage.aiCreditsToday,
			aiCreditsMonth: usage.aiCreditsMonth
		};
	};

	createUser = async (req: AdminCreateUserRequest): Promise<AdminUserListItem> => {
		await authStore.init();
		if (authStore.mode === 'cloud_api') {
			const created = await apiPost<AdminUserListItem>('/api/v1/admin/users', req);
			return normalizeUserListItem(created);
		}

		const { actor } = await requireLocalVaultAdminActor();
		const emailNorm = normalizeVaultEmail(req.email ?? '');
		const preExisting = await duroDb.localAccounts
			.where('emailNormalized')
			.equals(emailNorm)
			.first();
		if (preExisting) {
			throw makeVaultProblemError(
				409,
				'AUTH_EMAIL_EXISTS',
				'Email đã được sử dụng',
				'Địa chỉ email này đã tồn tại trên hệ thống. Vui lòng chọn email khác.'
			);
		}

		// Derive PBKDF2-HMAC-SHA256 hash OUTSIDE IndexedDB transaction
		const { account, snapshot } = await createVaultAccountRecord({
			email: req.email,
			displayName: req.displayName,
			password: req.password,
			role: req.role,
			targetJlptLevel: req.targetJlptLevel
		});

		const audit = createAuditRecord({
			actor,
			action: 'user.create',
			target: account,
			summaryVi: `Tạo tài khoản mới cho ${account.displayName} (${account.email}) với vai trò ${account.role === 'admin' ? 'Quản trị viên' : 'Học viên'}.`,
			metadata: { role: account.role, targetJlptLevel: account.targetJlptLevel },
			nowIso: account.createdAt
		});

		await duroDb.transaction(
			'rw',
			[duroDb.localAccounts, duroDb.localAccountSnapshots, duroDb.localAuditLogs],
			async () => {
				const race = await duroDb.localAccounts
					.where('emailNormalized')
					.equals(emailNorm)
					.first();
				if (race) {
					throw makeVaultProblemError(
						409,
						'AUTH_EMAIL_EXISTS',
						'Email đã được sử dụng',
						'Địa chỉ email này đã tồn tại trên hệ thống.'
					);
				}
				await duroDb.localAccounts.add(account);
				await duroDb.localAccountSnapshots.put(toPlainCloneable(snapshot));
				await duroDb.localAuditLogs.add(audit);
			}
		);

		return buildLocalAdminUserItem(account, snapshot.dataset, snapshot.summary);
	};

	updateUser = async (
		userId: string,
		req: AdminUpdateUserRequest
	): Promise<AdminUserListItem> => {
		await authStore.init();
		if (authStore.mode === 'cloud_api') {
			const updated = await apiPatch<AdminUserListItem>(
				`/api/v1/admin/users/${encodeURIComponent(userId)}`,
				req
			);
			if (authStore.user?.id === userId) {
				await authStore.refreshSession();
			}
			return normalizeUserListItem(updated);
		}

		const { actor } = await requireLocalVaultAdminActor();
		const validatedName =
			req.displayName !== undefined ? validateDisplayName(req.displayName) : undefined;
		const nowIso = new Date().toISOString();
		let updatedAccount!: LocalVaultAccount;

		await duroDb.transaction(
			'rw',
			[duroDb.localAccounts, duroDb.localAuditLogs],
			async () => {
				const target = await duroDb.localAccounts.get(userId);
				if (!target) {
					throw makeVaultProblemError(
						404,
						'ADMIN_USER_NOT_FOUND',
						'Không tìm thấy người dùng',
						'Tài khoản người dùng yêu cầu không tồn tại.'
					);
				}
				const nextName = validatedName ?? target.displayName;
				const nextJlpt: JlptLevel =
					req.targetJlptLevel !== undefined
						? normalizeJlptLevel(req.targetJlptLevel, target.targetJlptLevel)
						: target.targetJlptLevel;

				updatedAccount = {
					...target,
					displayName: nextName,
					targetJlptLevel: nextJlpt,
					updatedAt: nowIso
				};
				await duroDb.localAccounts.put(updatedAccount);

				await duroDb.localAuditLogs.add(
					createAuditRecord({
						actor,
						action: 'user.update',
						target: updatedAccount,
						summaryVi: `Cập nhật hồ sơ học viên ${updatedAccount.displayName} (JLPT ${updatedAccount.targetJlptLevel}).`,
						nowIso
					})
				);
			}
		);

		if (authStore.user?.id === userId) {
			await authStore.refreshSession();
		}

		const snap = await duroDb.localAccountSnapshots.get(userId);
		return buildLocalAdminUserItem(updatedAccount, snap?.dataset, snap?.summary);
	};

	setUserRole = async (
		userId: string,
		req: AdminUpdateRoleRequest
	): Promise<AdminUserListItem> => {
		await authStore.init();
		if (authStore.mode === 'cloud_api') {
			const updated = await apiPatch<AdminUserListItem>(
				`/api/v1/admin/users/${encodeURIComponent(userId)}/role`,
				req
			);
			return normalizeUserListItem(updated);
		}

		const { actor } = await requireLocalVaultAdminActor();
		const nextRole: UserRole = req.role === 'admin' ? 'admin' : 'user';
		const nowIso = new Date().toISOString();
		let updatedAccount!: LocalVaultAccount;

		await duroDb.transaction(
			'rw',
			[duroDb.localAccounts, duroDb.localVaultSessions, duroDb.localAuditLogs],
			async () => {
				const target = await duroDb.localAccounts.get(userId);
				if (!target) {
					throw makeVaultProblemError(
						404,
						'ADMIN_USER_NOT_FOUND',
						'Không tìm thấy người dùng',
						'Tài khoản người dùng yêu cầu không tồn tại hoặc đã bị xóa.'
					);
				}

				if (target.id === actor.id && nextRole !== 'admin') {
					throw makeVaultProblemError(
						409,
						'ADMIN_SELF_DEMOTE_FORBIDDEN',
						'Không thể tự hạ quyền chính mình',
						'Bạn không thể tự gỡ quyền Quản trị viên của chính mình.'
					);
				}

				if (target.role === 'admin' && target.status === 'active' && nextRole === 'user') {
					const activeAdmins = await duroDb.localAccounts
						.where('[role+status]')
						.equals(['admin', 'active'])
						.count();
					if (activeAdmins <= 1) {
						throw makeVaultProblemError(
							409,
							'ADMIN_LAST_ADMIN_PROTECTED',
							'Bảo vệ Admin cuối cùng',
							'Hệ thống phải có ít nhất 1 Quản trị viên đang hoạt động. Không thể hạ quyền Admin cuối cùng.'
						);
					}
				}

				updatedAccount = {
					...target,
					role: nextRole,
					updatedAt: nowIso
				};
				await duroDb.localAccounts.put(updatedAccount);

				// Align with Go backend: revoke all active sessions when demoting an admin to user
				if (target.role === 'admin' && nextRole === 'user') {
					const sessions = await duroDb.localVaultSessions
						.where('accountId')
						.equals(userId)
						.toArray();
					for (const s of sessions) {
						if (s.revokedNum === 0) {
							await duroDb.localVaultSessions.update(s.id, {
								revokedNum: 1,
								revokedAt: nowIso
							});
						}
					}
				}

				await duroDb.localAuditLogs.add(
					createAuditRecord({
						actor,
						action: 'user.role_change',
						target: updatedAccount,
						summaryVi:
							nextRole === 'admin'
								? `Nâng quyền Quản trị viên (Admin) cho ${updatedAccount.displayName} (${updatedAccount.email}).`
								: `Thu hồi quyền Admin, chuyển ${updatedAccount.displayName} (${updatedAccount.email}) về Học viên.`,
						reasonVi: req.reasonVi,
						metadata: { previousRole: target.role, newRole: nextRole },
						nowIso
					})
				);
			}
		);

		const snap = await duroDb.localAccountSnapshots.get(userId);
		return buildLocalAdminUserItem(updatedAccount, snap?.dataset, snap?.summary);
	};

	setUserStatus = async (
		userId: string,
		req: AdminUpdateStatusRequest
	): Promise<AdminUserListItem> => {
		await authStore.init();
		if (authStore.mode === 'cloud_api') {
			const updated = await apiPatch<AdminUserListItem>(
				`/api/v1/admin/users/${encodeURIComponent(userId)}/status`,
				req
			);
			return normalizeUserListItem(updated);
		}

		const { actor } = await requireLocalVaultAdminActor();
		const nextStatus: AccountStatus = req.status === 'suspended' ? 'suspended' : 'active';
		const nowIso = new Date().toISOString();
		let updatedAccount!: LocalVaultAccount;

		await duroDb.transaction(
			'rw',
			[duroDb.localAccounts, duroDb.localVaultSessions, duroDb.localAuditLogs],
			async () => {
				const target = await duroDb.localAccounts.get(userId);
				if (!target) {
					throw makeVaultProblemError(
						404,
						'ADMIN_USER_NOT_FOUND',
						'Không tìm thấy người dùng',
						'Tài khoản người dùng yêu cầu không tồn tại hoặc đã bị xóa.'
					);
				}

				if (target.id === actor.id && nextStatus === 'suspended') {
					throw makeVaultProblemError(
						409,
						'ADMIN_SELF_LOCK_FORBIDDEN',
						'Không thể tự khóa chính mình',
						'Bạn không thể tự tạm khóa tài khoản quản trị đang đăng nhập của chính mình.'
					);
				}

				if (
					target.role === 'admin' &&
					target.status === 'active' &&
					nextStatus === 'suspended'
				) {
					const activeAdmins = await duroDb.localAccounts
						.where('[role+status]')
						.equals(['admin', 'active'])
						.count();
					if (activeAdmins <= 1) {
						throw makeVaultProblemError(
							409,
							'ADMIN_LAST_ADMIN_PROTECTED',
							'Bảo vệ Admin cuối cùng',
							'Hệ thống phải có ít nhất 1 Quản trị viên đang hoạt động. Không thể khóa Admin cuối cùng.'
						);
					}
				}

				updatedAccount = {
					...target,
					status: nextStatus,
					activeStatusNum: nextStatus === 'suspended' ? 0 : 1,
					suspendedReason:
						nextStatus === 'suspended' ? (req.reasonVi?.trim() ?? '') : undefined,
					updatedAt: nowIso
				};
				await duroDb.localAccounts.put(updatedAccount);

				if (nextStatus === 'suspended') {
					const sessions = await duroDb.localVaultSessions
						.where('accountId')
						.equals(userId)
						.toArray();
					for (const s of sessions) {
						if (s.revokedNum === 0) {
							await duroDb.localVaultSessions.update(s.id, {
								revokedNum: 1,
								revokedAt: nowIso
							});
						}
					}
				}

				await duroDb.localAuditLogs.add(
					createAuditRecord({
						actor,
						action: nextStatus === 'suspended' ? 'user.suspend' : 'user.activate',
						target: updatedAccount,
						summaryVi:
							nextStatus === 'suspended'
								? `Tạm khóa tài khoản ${updatedAccount.displayName} (${updatedAccount.email}).`
								: `Mở khóa hoạt động trở lại cho tài khoản ${updatedAccount.displayName} (${updatedAccount.email}).`,
						reasonVi: req.reasonVi,
						metadata: { previousStatus: target.status, newStatus: nextStatus },
						nowIso
					})
				);
			}
		);

		const snap = await duroDb.localAccountSnapshots.get(userId);
		return buildLocalAdminUserItem(updatedAccount, snap?.dataset, snap?.summary);
	};

	resetUserPassword = async (
		userId: string,
		req: AdminResetPasswordRequest
	): Promise<void> => {
		await authStore.init();
		if (authStore.mode === 'cloud_api') {
			await apiPost<{ ok: boolean }>(
				`/api/v1/admin/users/${encodeURIComponent(userId)}/reset-password`,
				req
			);
			return;
		}

		const { actor, sessionTokenHash } = await requireLocalVaultAdminActor();
		if (!req.newPassword || req.newPassword.length < 8) {
			throw makeVaultProblemError(
				400,
				'AUTH_INVALID_INPUT',
				'Mật khẩu mới chưa hợp lệ',
				'Mật khẩu đặt lại cần có tối thiểu 8 ký tự.'
			);
		}

		const targetCheck = await duroDb.localAccounts.get(userId);
		if (!targetCheck) {
			throw makeVaultProblemError(
				404,
				'ADMIN_USER_NOT_FOUND',
				'Không tìm thấy người dùng',
				'Tài khoản người dùng yêu cầu không tồn tại hoặc đã bị xóa.'
			);
		}

		// Derive PBKDF2-HMAC-SHA256 hash OUTSIDE IndexedDB transaction
		const pwHash = await hashPasswordPbkdf2(req.newPassword);
		const nowIso = new Date().toISOString();

		await duroDb.transaction(
			'rw',
			[duroDb.localAccounts, duroDb.localVaultSessions, duroDb.localAuditLogs],
			async () => {
				const target = await duroDb.localAccounts.get(userId);
				if (!target) {
					throw makeVaultProblemError(
						404,
						'ADMIN_USER_NOT_FOUND',
						'Không tìm thấy người dùng',
						'Tài khoản người dùng yêu cầu không tồn tại.'
					);
				}

				await duroDb.localAccounts.put({
					...target,
					...pwHash,
					updatedAt: nowIso
				});

				// Align with Go backend: revoke all other sessions (keep only current session if resetting own password)
				const sessions = await duroDb.localVaultSessions
					.where('accountId')
					.equals(userId)
					.toArray();
				for (const s of sessions) {
					if (userId === actor.id && s.id === sessionTokenHash) continue;
					if (s.revokedNum === 0) {
						await duroDb.localVaultSessions.update(s.id, {
							revokedNum: 1,
							revokedAt: nowIso
						});
					}
				}

				await duroDb.localAuditLogs.add(
					createAuditRecord({
						actor,
						action: 'user.password_reset',
						target,
						summaryVi: `Đặt lại mật khẩu mới cho tài khoản ${target.displayName} (${target.email}).`,
						reasonVi: req.reasonVi,
						nowIso
					})
				);
			}
		);
	};

	deleteUser = async (userId: string, reasonVi?: string): Promise<void> => {
		await authStore.init();
		const cleanReason = reasonVi?.trim() || undefined;

		if (authStore.mode === 'cloud_api') {
			await apiDelete<{ ok: boolean }>(
				`/api/v1/admin/users/${encodeURIComponent(userId)}`,
				{
					params: cleanReason ? { reasonVi: cleanReason } : undefined,
					body: cleanReason ? { reasonVi: cleanReason } : undefined
				}
			);
			return;
		}

		const { actor } = await requireLocalVaultAdminActor();
		const nowIso = new Date().toISOString();

		await duroDb.transaction(
			'rw',
			[
				duroDb.localAccounts,
				duroDb.localVaultSessions,
				duroDb.localAccountSnapshots,
				duroDb.localAuditLogs
			],
			async () => {
				const target = await duroDb.localAccounts.get(userId);
				if (!target) {
					throw makeVaultProblemError(
						404,
						'ADMIN_USER_NOT_FOUND',
						'Không tìm thấy người dùng',
						'Tài khoản người dùng yêu cầu không tồn tại hoặc đã bị xóa.'
					);
				}

				if (target.id === actor.id) {
					throw makeVaultProblemError(
						409,
						'ADMIN_SELF_DELETE_FORBIDDEN',
						'Không thể tự xóa chính mình',
						'Bạn không thể tự xóa tài khoản quản trị đang đăng nhập của chính mình.'
					);
				}

				if (target.role === 'admin' && target.status === 'active') {
					const activeAdmins = await duroDb.localAccounts
						.where('[role+status]')
						.equals(['admin', 'active'])
						.count();
					if (activeAdmins <= 1) {
						throw makeVaultProblemError(
							409,
							'ADMIN_LAST_ADMIN_PROTECTED',
							'Bảo vệ Admin cuối cùng',
							'Hệ thống phải có ít nhất 1 Quản trị viên đang hoạt động. Không thể xóa Admin cuối cùng.'
						);
					}
				}

				await duroDb.localVaultSessions.where('accountId').equals(userId).delete();
				await duroDb.localAccountSnapshots.delete(userId);
				await duroDb.localAccounts.delete(userId);

				await duroDb.localAuditLogs.add(
					createAuditRecord({
						actor,
						action: 'user.delete',
						target,
						summaryVi: `Xóa vĩnh viễn tài khoản ${target.displayName} (${target.email}) và thu hồi toàn bộ phiên đăng nhập.`,
						reasonVi: cleanReason,
						metadata: { deletedRole: target.role },
						nowIso
					})
				);
			}
		);
	};

	// =========================================================================
	// Billing, Kill-Switch, User Plans, Redeem Codes & System Controls
	// =========================================================================

	getBillingSettings = async (): Promise<AdminBillingSettingsResponse> => {
		await authStore.init();
		if (authStore.mode === 'cloud_api') {
			return apiGet<AdminBillingSettingsResponse>('/api/v1/admin/settings/billing');
		}

		await requireLocalVaultAdminActor();
		const rec = await getLocalBillingSettingsRecord();
		return {
			configVersion: rec.configVersion,
			updatedAt: rec.updatedAt,
			updatedBy: rec.updatedBy,
			settings: rec.settings
		};
	};

	updateBillingSettings = async (
		req: AdminUpdateBillingSettingsRequest
	): Promise<AdminBillingSettingsResponse> => {
		await authStore.init();
		if (authStore.mode === 'cloud_api') {
			const res = await apiPatch<AdminBillingSettingsResponse>(
				'/api/v1/admin/settings/billing',
				req
			);
			await entitlements.refresh({ broadcast: true });
			return res;
		}

		const { actor } = await requireLocalVaultAdminActor();
		const nowIso = new Date().toISOString();
		const current = await getLocalBillingSettingsRecord();

		const mergedSettings: BillingSettings = normalizeBillingSettings({
			...current.settings,
			...(req.billingEnabled !== undefined ? { billingEnabled: req.billingEnabled } : {}),
			...(req.freeModeBannerEnabled !== undefined
				? { freeModeBannerEnabled: req.freeModeBannerEnabled }
				: {}),
			...(req.freeModeBannerTextVi !== undefined
				? { freeModeBannerTextVi: req.freeModeBannerTextVi }
				: {}),
			...(req.freeModeGlobalAiDailyCap !== undefined
				? { freeModeGlobalAiDailyCap: req.freeModeGlobalAiDailyCap }
				: {}),
			...(req.maintenanceMode !== undefined ? { maintenanceMode: req.maintenanceMode } : {}),
			...(req.maintenanceMessageVi !== undefined
				? { maintenanceMessageVi: req.maintenanceMessageVi }
				: {}),
			...(req.globalAnnouncementEnabled !== undefined
				? { globalAnnouncementEnabled: req.globalAnnouncementEnabled }
				: {}),
			...(req.globalAnnouncementTextVi !== undefined
				? { globalAnnouncementTextVi: req.globalAnnouncementTextVi }
				: {}),
			...(req.registrationEnabled !== undefined
				? { registrationEnabled: req.registrationEnabled }
				: {}),
			...(req.plans ? { plans: req.plans } : {}),
			...(req.pricing ? { pricing: req.pricing } : {})
		});

		const nextVersion = current.configVersion + 1;
		const billingToggled =
			req.billingEnabled !== undefined &&
			req.billingEnabled !== current.settings.billingEnabled;

		const action: AdminAuditAction = billingToggled
			? 'billing.toggle_enabled'
			: 'billing.config_update';
		const summaryVi = billingToggled
			? mergedSettings.billingEnabled
				? 'Bật chế độ phân tầng Gói Free / Pro / Ultra (billingEnabled = true).'
				: 'Tắt thu phí — bật chế độ Mở Toàn quyền Miễn phí All-Access (billingEnabled = false).'
			: `Cập nhật cấu hình gói cước & hệ thống (configVersion v${nextVersion}).`;

		await duroDb.transaction(
			'rw',
			[duroDb.localSystemSettings, duroDb.localAuditLogs],
			async () => {
				await duroDb.localSystemSettings.put({
					key: BILLING_CONFIG_SETTING_KEY,
					valueJson: JSON.stringify(mergedSettings),
					configVersion: nextVersion,
					updatedBy: actor.email,
					updatedAt: nowIso
				});

				await duroDb.localAuditLogs.add(
					createAuditRecord({
						actor,
						action,
						target: {
							id: BILLING_CONFIG_SETTING_KEY,
							displayName: 'Cấu hình Billing & Hệ thống',
							email: 'system@duro.local'
						},
						summaryVi,
						reasonVi: req.reasonVi,
						metadata: {
							previousBillingEnabled: current.settings.billingEnabled,
							newBillingEnabled: mergedSettings.billingEnabled,
							configVersion: nextVersion
						},
						nowIso
					})
				);
			}
		);

		await entitlements.refresh({ broadcast: true });

		return {
			configVersion: nextVersion,
			updatedAt: nowIso,
			updatedBy: actor.email,
			settings: mergedSettings
		};
	};

	updateUserPlan = async (
		userId: string,
		req: AdminUpdateUserPlanRequest
	): Promise<AdminUserListItem> => {
		await authStore.init();
		if (authStore.mode === 'cloud_api') {
			const updated = await apiPatch<AdminUserListItem>(
				`/api/v1/admin/users/${encodeURIComponent(userId)}/plan`,
				req
			);
			if (authStore.user?.id === userId) {
				await authStore.refreshSession();
			}
			await entitlements.refresh({ broadcast: true });
			return normalizeUserListItem(updated);
		}

		const { actor } = await requireLocalVaultAdminActor();
		const planTier: PlanTier =
			req.planTier === 'ultra' ? 'ultra' : req.planTier === 'pro' ? 'pro' : 'free';
		const planStatus: PlanStatus =
			req.planStatus === 'expired' || req.planStatus === 'revoked'
				? req.planStatus
				: 'active';

		const now = new Date();
		const nowIso = now.toISOString();
		let updatedAccount!: LocalVaultAccount;

		await duroDb.transaction(
			'rw',
			[duroDb.localAccounts, duroDb.localBillingEvents, duroDb.localAuditLogs],
			async () => {
				const target = await duroDb.localAccounts.get(userId);
				if (!target) {
					throw makeVaultProblemError(
						404,
						'ADMIN_USER_NOT_FOUND',
						'Không tìm thấy người dùng',
						'Tài khoản người dùng yêu cầu không tồn tại.'
					);
				}

				const fromTier: PlanTier = target.planTier ?? 'free';
				let nextExpiresAt: string | null = null;
				if (planTier === 'pro') {
					if (req.planExpiresAt !== undefined) {
						nextExpiresAt = req.planExpiresAt || null;
					} else if (typeof req.durationDays === 'number' && req.durationDays > 0) {
						nextExpiresAt = new Date(
							now.getTime() + req.durationDays * 86_400_000
						).toISOString();
					} else {
						nextExpiresAt = new Date(now.getTime() + 30 * 86_400_000).toISOString();
					}
				}

				updatedAccount = {
					...target,
					planTier,
					planStatus,
					planStartedAt: nowIso,
					planExpiresAt: nextExpiresAt,
					planSource: 'admin_grant',
					planGrantedBy: actor.email,
					planNote: req.note?.trim() ?? req.reasonVi?.trim() ?? target.planNote,
					updatedAt: nowIso
				};
				await duroDb.localAccounts.put(updatedAccount);

				const billingEvent: LocalBillingEventRecord = {
					id: makeVaultId('bevt'),
					userId: target.id,
					userEmail: target.email,
					eventType: 'admin_plan_change',
					fromTier,
					toTier: planTier,
					provider: 'admin',
					amountVnd: 0,
					actorUserId: actor.id,
					actorEmail: actor.email,
					noteVi: req.note?.trim() || req.reasonVi?.trim() || `Cấp gói ${planTier.toUpperCase()}`,
					createdAt: nowIso
				};
				await duroDb.localBillingEvents.put(billingEvent);

				await duroDb.localAuditLogs.add(
					createAuditRecord({
						actor,
						action: 'user.plan_change',
						target: updatedAccount,
						summaryVi: `Đổi gói cước cho ${updatedAccount.displayName} (${updatedAccount.email}): ${fromTier.toUpperCase()} -> ${planTier.toUpperCase()} (${planStatus}).`,
						reasonVi: req.reasonVi ?? req.note,
						metadata: {
							fromTier,
							toTier: planTier,
							planStatus,
							planExpiresAt: nextExpiresAt
						},
						nowIso
					})
				);
			}
		);

		if (authStore.user?.id === userId) {
			await authStore.refreshSession();
		} else {
			entitlements.broadcastConfigChanged();
		}

		const snap = await duroDb.localAccountSnapshots.get(userId);
		return buildLocalAdminUserItem(updatedAccount, snap?.dataset, snap?.summary);
	};

	listRedeemCodes = async (): Promise<RedemptionCodeItem[]> => {
		await authStore.init();
		if (authStore.mode === 'cloud_api') {
			const raw = await apiGet<RedemptionCodeItem[] | { items?: RedemptionCodeItem[] }>(
				'/api/v1/admin/billing/codes'
			);
			return Array.isArray(raw) ? raw : (raw?.items ?? []);
		}

		await requireLocalVaultAdminActor();
		const rows = await duroDb.localRedemptionCodes.orderBy('createdAt').reverse().toArray();
		return rows.map(toRedeemCodeItem);
	};

	createRedeemCode = async (
		req: AdminCreateRedeemCodeRequest
	): Promise<RedemptionCodeItem> => {
		await authStore.init();
		if (authStore.mode === 'cloud_api') {
			return apiPost<RedemptionCodeItem>('/api/v1/admin/billing/codes', req);
		}

		const { actor } = await requireLocalVaultAdminActor();
		const planTier: PlanTier = req.planTier === 'ultra' ? 'ultra' : 'pro';
		const code = req.code?.trim()
			? normalizeRedeemCode(req.code)
			: generateLocalRedeemCode(planTier);

		if (code.length < 4 || code.length > 48) {
			throw makeVaultProblemError(
				400,
				'BILLING_INVALID_CODE',
				'Mã kích hoạt không hợp lệ',
				'Mã kích hoạt cần có độ dài từ 4 đến 48 ký tự.'
			);
		}

		const durationDays =
			planTier === 'ultra' ? 0 : Math.max(1, Math.round(req.durationDays ?? 30));
		const maxUses = Math.max(1, Math.min(10000, Math.round(req.maxUses ?? 1)));
		const nowIso = new Date().toISOString();

		const record: LocalRedemptionCodeRecord = {
			code,
			planTier,
			durationDays,
			maxUses,
			usedCount: 0,
			noteVi: req.noteVi?.trim() || undefined,
			expiresAt: req.expiresAt ?? null,
			revokedAt: null,
			createdBy: actor.email,
			createdAt: nowIso,
			isActiveNum: 1
		};

		await duroDb.transaction(
			'rw',
			[duroDb.localRedemptionCodes, duroDb.localAuditLogs],
			async () => {
				const existing = await duroDb.localRedemptionCodes.get(code);
				if (existing) {
					throw makeVaultProblemError(
						409,
						'BILLING_CODE_EXISTS',
						'Mã kích hoạt đã tồn tại',
						`Mã ${code} đã tồn tại trong hệ thống. Vui lòng chọn mã khác.`
					);
				}
				await duroDb.localRedemptionCodes.add(record);
				await duroDb.localAuditLogs.add(
					createAuditRecord({
						actor,
						action: 'billing.code_create',
						target: {
							id: code,
							displayName: `Mã ${code}`,
							email: 'billing@duro.local'
						},
						summaryVi: `Tạo mã nâng cấp ${code} (${planTier.toUpperCase()}${planTier === 'pro' ? ` ${durationDays} ngày` : ' Vĩnh viễn'}, tối đa ${maxUses} lượt).`,
						reasonVi: req.noteVi,
						metadata: { code, planTier, durationDays, maxUses },
						nowIso
					})
				);
			}
		);

		return toRedeemCodeItem(record);
	};

	revokeRedeemCode = async (code: string, reasonVi?: string): Promise<void> => {
		await authStore.init();
		const normalized = normalizeRedeemCode(code);
		const cleanReason = reasonVi?.trim() || undefined;

		if (authStore.mode === 'cloud_api') {
			await apiDelete<{ ok: boolean }>(
				`/api/v1/admin/billing/codes/${encodeURIComponent(normalized)}`,
				{
					params: cleanReason ? { reasonVi: cleanReason } : undefined,
					body: cleanReason ? { reasonVi: cleanReason } : undefined
				}
			);
			return;
		}

		const { actor } = await requireLocalVaultAdminActor();
		const nowIso = new Date().toISOString();

		await duroDb.transaction(
			'rw',
			[duroDb.localRedemptionCodes, duroDb.localAuditLogs],
			async () => {
				const existing = await duroDb.localRedemptionCodes.get(normalized);
				if (!existing) {
					throw makeVaultProblemError(
						404,
						'BILLING_CODE_NOT_FOUND',
						'Không tìm thấy mã nâng cấp',
						'Mã nâng cấp không tồn tại.'
					);
				}
				await duroDb.localRedemptionCodes.update(normalized, {
					revokedAt: nowIso,
					isActiveNum: 0
				});
				await duroDb.localAuditLogs.add(
					createAuditRecord({
						actor,
						action: 'billing.code_revoke',
						target: {
							id: normalized,
							displayName: `Mã ${normalized}`,
							email: 'billing@duro.local'
						},
						summaryVi: `Thu hồi mã nâng cấp ${normalized}.`,
						reasonVi: cleanReason,
						nowIso
					})
				);
			}
		);
	};

	purgeAiCache = async (): Promise<{
		ok: boolean;
		purgedCount?: number;
		clearedEntries?: number;
		messageVi?: string;
	}> => {
		await authStore.init();
		if (authStore.mode === 'cloud_api') {
			const res = await apiPost<{
				ok: boolean;
				purgedCount?: number;
				clearedEntries?: number;
				messageVi?: string;
			}>('/api/v1/admin/ai/cache/purge', {});
			const count = res.purgedCount ?? res.clearedEntries ?? 0;
			return {
				ok: res.ok,
				purgedCount: count,
				clearedEntries: count,
				messageVi:
					res.messageVi ?? `Đã xóa sạch ${count} bản ghi bộ nhớ đệm giải thích AI.`
			};
		}

		const { actor } = await requireLocalVaultAdminActor();
		const nowIso = new Date().toISOString();
		await duroDb.localAuditLogs.add(
			createAuditRecord({
				actor,
				action: 'ai.cache_purge',
				target: {
					id: 'ai_cache',
					displayName: 'Bộ nhớ đệm AI Sensei',
					email: 'system@duro.local'
				},
				summaryVi: 'Làm sạch bộ nhớ đệm phản hồi AI Sensei.',
				nowIso
			})
		);
		return {
			ok: true,
			purgedCount: 0,
			clearedEntries: 0,
			messageVi: 'Đã làm sạch bộ nhớ đệm phản hồi AI Sensei.'
		};
	};

	listAuditLogs = async (
		filter: AdminAuditFilterParams = {}
	): Promise<AdminAuditLogListResponse> => {
		await authStore.init();
		const page = Math.max(1, filter.page ?? 1);
		const pageSize = Math.min(100, Math.max(1, filter.pageSize ?? 25));
		const q = filter.q?.trim() || undefined;
		const rawAction = cleanFilterValue(filter.action);
		const action = rawAction === 'user.reactivate' ? 'user.activate' : rawAction;

		if (authStore.mode === 'cloud_api') {
			const res = await apiGet<AdminAuditLogListResponse>('/api/v1/admin/audit-logs', {
				params: {
					q,
					action,
					actorId: filter.actorId,
					targetId: filter.targetId,
					page,
					pageSize
				}
			});
			return {
				...res,
				items: Array.isArray(res.items) ? res.items : [],
				totalPages: Math.max(1, res.totalPages || Math.ceil((res.total ?? 0) / pageSize))
			};
		}

		await requireLocalVaultAdminActor();

		const allLogs = await duroDb.localAuditLogs.orderBy('createdAt').reverse().toArray();
		const foldedQuery = q ? foldVietnamese(q) : '';

		const filtered = allLogs.filter((entry) => {
			if (action) {
				const normalizedEntryAction =
					entry.action === 'user.reactivate' ? 'user.activate' : entry.action;
				if (normalizedEntryAction !== action) return false;
			}
			if (filter.actorId && entry.actorUserId !== filter.actorId) return false;
			if (filter.targetId && entry.targetUserId !== filter.targetId) return false;
			if (foldedQuery) {
				const haystack = foldVietnamese(
					`${entry.actorName} ${entry.actorEmail} ${entry.targetName} ${entry.targetEmail} ${entry.summaryVi} ${entry.reasonVi ?? ''} ${entry.action}`
				);
				if (!haystack.includes(foldedQuery)) return false;
			}
			return true;
		});

		const total = filtered.length;
		const totalPages = Math.max(1, Math.ceil(total / pageSize));
		const start = (page - 1) * pageSize;
		const items = filtered.slice(start, start + pageSize).map(toAuditEntry);

		return {
			items,
			total,
			page,
			pageSize,
			totalPages
		};
	};
}

export const adminClient = new DualModeAdminClient();
