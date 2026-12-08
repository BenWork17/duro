import { apiDelete, apiGet, apiPatch, apiPost, foldVietnamese } from '$api/client';
import {
	captureActiveWorkspaceSnapshot,
	createEmptyStudyDatasetSnapshot,
	duroDb,
	toPlainCloneable,
	type LocalAdminAuditLogRecord,
	type LocalVaultAccount,
	type StudyDatasetSnapshot
} from '$db/duro-db';
import {
	createVaultAccountRecord,
	ensureLocalVaultSeeded,
	hashPasswordPbkdf2,
	localVaultSaveAccountSnapshot,
	makeVaultProblemError,
	normalizeJlptLevel,
	normalizeVaultEmail,
	toAuthUserFromVaultAccount
} from '$db/local-auth-vault';
import {
	computeUserStudySummary,
	createEmptyMasteryCounts,
	createEmptyUserStudySummary
} from '$db/study-sync-merger';
import { authStore } from '$runes/auth-sync.svelte';
import type {
	AccountStatus,
	AdminAuditAction,
	AdminAuditFilterParams,
	AdminAuditLogEntry,
	AdminAuditLogListResponse,
	AdminCreateUserRequest,
	AdminDailyStatPoint,
	AdminExamAttemptSummary,
	AdminKanjiLogSummary,
	AdminNotebookSummary,
	AdminOverview,
	AdminResetPasswordRequest,
	AdminSrsCardPreview,
	AdminUpdateRoleRequest,
	AdminUpdateStatusRequest,
	AdminUpdateUserRequest,
	AdminUserDetail,
	AdminUserFilterParams,
	AdminUserListItem,
	AdminUserListResponse,
	JlptLevel,
	MasteryVisualCounts,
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
		authProviders: Array.isArray(raw.authProviders) ? raw.authProviders : ['password'],
		studySummary: normalizeSummary(raw.studySummary)
	};
}

function normalizeOverview(raw: Partial<AdminOverview>, mode: AdminOverview['mode']): AdminOverview {
	const totalUsers = raw.totalUsers ?? 0;
	const adminUsersCount = raw.adminUsersCount ?? 0;
	const activeAccountsCount = raw.activeAccountsCount ?? 0;
	const suspendedUsersCount = raw.suspendedUsersCount ?? Math.max(0, totalUsers - activeAccountsCount);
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
		recentAuditLogs: Array.isArray(raw.recentAuditLogs) ? raw.recentAuditLogs : []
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

async function requireLocalVaultAdminActor(): Promise<LocalVaultAccount> {
	await ensureLocalVaultSeeded();
	if (authStore.status !== 'authenticated' || !authStore.user) {
		throw makeVaultProblemError(
			401,
			'AUTH_REQUIRED',
			'Yêu cầu đăng nhập',
			'Vui lòng đăng nhập bằng tài khoản Quản trị viên để truy cập khu vực này.'
		);
	}

	const actor = await duroDb.localAccounts.get(authStore.user.id);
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
	return actor;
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

		const [accounts, snapshots] = await Promise.all([
			duroDb.localAccounts.toArray(),
			duroDb.localAccountSnapshots.toArray()
		]);
		const snapMap = new Map(snapshots.map((s) => [s.accountId, s]));

		const now = new Date();
		const sevenDaysAgoMs = now.getTime() - 7 * 86_400_000;

		let activeUsers7d = 0;
		let newRegistrations7d = 0;
		let activeAccountsCount = 0;
		let suspendedUsersCount = 0;
		let adminUsersCount = 0;
		let totalSyncedSrsCards = 0;
		let totalSyncedNotebooks = 0;
		let totalKanjiCopySessions = 0;
		let totalJlptAttempts = 0;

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

			if (acc.role === 'admin') adminUsersCount += 1;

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

		return normalizeOverview(
			{
				mode: 'local_vault',
				totalUsers: accounts.length,
				activeUsers7d,
				newRegistrations7d,
				activeAccountsCount,
				suspendedUsersCount,
				adminUsersCount,
				learnerUsersCount: Math.max(0, accounts.length - adminUsersCount),
				totalSyncedSrsCards,
				totalSyncedNotebooks,
				totalKanjiCopySessions,
				totalJlptAttempts,
				masteryDistribution,
				fsrsDistribution,
				jlptDistribution,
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
		const sort = filter.sort || 'created_desc';

		if (authStore.mode === 'cloud_api') {
			const res = await apiGet<AdminUserListResponse>('/api/v1/admin/users', {
				params: { q, role, status, jlpt, sort, page, pageSize }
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

		const foldedQuery = q ? foldVietnamese(q) : '';
		const filteredAccounts = accounts.filter((acc) => {
			if (role && acc.role !== role) return false;
			if (status && acc.status !== status) return false;
			if (jlpt && acc.targetJlptLevel !== jlpt) return false;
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

		const [account, snap, sessions, auditRecords] = await Promise.all([
			duroDb.localAccounts.get(userId),
			duroDb.localAccountSnapshots.get(userId),
			duroDb.localVaultSessions.where('accountId').equals(userId).toArray(),
			duroDb.localAuditLogs
				.where('targetUserIdKey')
				.equals(userId)
				.toArray()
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
			recentAuditLogs
		};
	};

	createUser = async (req: AdminCreateUserRequest): Promise<AdminUserListItem> => {
		await authStore.init();
		if (authStore.mode === 'cloud_api') {
			const created = await apiPost<AdminUserListItem>('/api/v1/admin/users', req);
			return normalizeUserListItem(created);
		}

		const actor = await requireLocalVaultAdminActor();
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

		const actor = await requireLocalVaultAdminActor();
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
				const nextName =
					req.displayName !== undefined ? req.displayName.trim() : target.displayName;
				if (nextName.length < 2) {
					throw makeVaultProblemError(
						400,
						'AUTH_INVALID_INPUT',
						'Tên hiển thị không hợp lệ',
						'Tên hiển thị cần có tối thiểu 2 ký tự.'
					);
				}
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

		const actor = await requireLocalVaultAdminActor();
		const nextRole: UserRole = req.role === 'admin' ? 'admin' : 'user';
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

		const actor = await requireLocalVaultAdminActor();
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

		const actor = await requireLocalVaultAdminActor();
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

				if (userId !== actor.id) {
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

		const actor = await requireLocalVaultAdminActor();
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
