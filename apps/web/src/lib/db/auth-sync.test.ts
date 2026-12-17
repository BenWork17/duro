import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/public', () => ({
	env: { PUBLIC_API_BASE_URL: '' }
}));

import { adminClient } from '$api/admin-client';
import { ApiClientError } from '$api/client';
import { authStore } from '$runes/auth-sync.svelte';
import { entitlements } from '$runes/entitlements.svelte';
import { escapeCsvField, serializeCardsToCsv } from './csv-import-export';
import {
	captureActiveWorkspaceSnapshot,
	clearAllStudyDataForTesting,
	createDefaultUserSettings,
	createEmptyStudyDatasetSnapshot,
	createStudyFolder,
	DuroDatabase,
	duroDb,
	ensureInitialDemoStudyData,
	replaceActiveWorkspaceWithDataset,
	saveItemToSrs,
	SYSTEM_DEFAULT_FOLDER_ID
} from './duro-db';
import { createInitialFsrsFields } from './fsrs-scheduler';
import {
	DEMO_ADMIN_EMAIL,
	DEMO_LEARNER_2_EMAIL,
	DEMO_LEARNER_EMAIL,
	DEMO_LEARNER_PASSWORD,
	ensureLocalVaultSeeded,
	hashPasswordPbkdf2,
	LOCAL_VAULT_PBKDF2_ITERATIONS,
	sha256Hex,
	verifyPasswordPbkdf2
} from './local-auth-vault';
import type { SrsCard, StudyDatasetSnapshot } from './schema';
import {
	computeUserStudySummary,
	datasetToSyncPayload,
	hasMeaningfulGuestActivity,
	mergeStudyDatasets,
	mergeStudyDatasetsWithReport,
	stripUntouchedDemoSeed,
	syncPayloadToDataset
} from './study-sync-merger';

describe('Duro v3.1 Local Auth Vault, Dexie v4 Schema, 2-Way CRDT Sync, Billing & Dual-Mode Admin Portal', () => {
	beforeEach(async () => {
		await clearAllStudyDataForTesting();
		if (typeof localStorage !== 'undefined') {
			localStorage.clear();
		}
		if (typeof sessionStorage !== 'undefined') {
			sessionStorage.clear();
		}
		await authStore.setRuntimeModeForTesting('local_vault');
	});

	it('upgrades Dexie version(1) -> version(2) -> version(3) -> version(4) seamlessly with 20 tables and W3C-valid keys', async () => {
		const migName = `DuroV1ToV4Upgrade_${Date.now()}`;
		await Dexie.delete(migName);
		const nowIso = '2026-06-10T08:00:00.000Z';

		const v1 = new Dexie(migName);
		v1.version(1).stores({
			studyFolders: 'id, parentFolderId, sortOrder, *tags, updatedAt, syncedAt, deletedAt',
			itemNotes: 'id, &[targetType+targetId], updatedAt, syncedAt, deletedAt',
			srsCards:
				'id, &[targetType+targetId], jlptLevel, state, dueAt, *folderIds, *tags, updatedAt, syncedAt',
			srsReviewLogs:
				'id, cardId, sessionId, reviewedAt, [cardId+reviewedAt], modality, rating, syncedAt',
			ghostReviews:
				'id, parentCardId, status, [status+dueAt], [targetType+targetId], dueAt, updatedAt, syncedAt',
			errorBank:
				'id, &[targetType+targetId], cardId, errorCategory, occurrenceCount, lastErrorAt, updatedAt, syncedAt',
			dailySessions: 'id, studyDateLocal, sessionMode, completedAt, updatedAt, syncedAt',
			kanjiCopybookSessions:
				'id, kanji, status, [kanji+status], linkedCardId, updatedAt, syncedAt',
			jlptExamAttempts: 'id, examId, status, [examId+status], jlptLevel, updatedAt, syncedAt',
			readingProgress: 'id, &articleSlug, status, isBookmarked, updatedAt, syncedAt',
			aiConversations: 'id, mode, contextKey, updatedAt, syncedAt',
			searchHistory: 'id, [tab+query], tab, searchedAt',
			userSettings: 'id, updatedAt, syncedAt'
		});
		await v1.open();
		await v1.table('readingProgress').add({
			id: 'rp-legacy-1',
			articleSlug: 'nhk-easy-2026',
			status: 'reading',
			isBookmarked: true,
			updatedAt: nowIso,
			syncedAt: null
		});
		v1.close();

		const v4 = new DuroDatabase(migName);
		try {
			await v4.open();
			expect(v4.tables.length).toBe(20);
			expect(await v4.readingProgress.where('isBookmarked').equals(1).count()).toBe(1);

			const pw = await hashPasswordPbkdf2('TestUpgrade!2026');
			await v4.localAccounts.add({
				id: 'usr_v4_test',
				email: 'Upgrade@Duro.Local',
				emailNormalized: 'upgrade@duro.local',
				displayName: 'Học viên Nâng cấp',
				role: 'admin',
				status: 'active',
				targetJlptLevel: 'N3',
				...pw,
				authProviders: ['password'],
				emailVerified: true,
				isDemoAccountNum: 0,
				activeStatusNum: 1,
				lastLoginAt: null,
				lastActiveAt: null,
				lastSyncAt: null,
				syncSeq: 0,
				createdAt: nowIso,
				updatedAt: nowIso
			});

			expect(
				await v4.localAccounts.where('[role+status]').equals(['admin', 'active']).count()
			).toBe(1);
			expect(
				await v4.localAccounts
					.where('emailNormalized')
					.equals('upgrade@duro.local')
					.count()
			).toBe(1);

			// Verify Dexie v4 billing tables with W3C numeric/string index keys
			await v4.localSystemSettings.put({
				key: 'billing_config',
				valueJson: JSON.stringify({ billingEnabled: false }),
				configVersion: 1,
				updatedBy: 'system',
				updatedAt: nowIso
			});
			await v4.localRedemptionCodes.put({
				code: 'DURO-PRO-TEST-0001',
				planTier: 'pro',
				durationDays: 30,
				maxUses: 5,
				usedCount: 0,
				expiresAt: null,
				revokedAt: null,
				createdAt: nowIso,
				isActiveNum: 1
			});
			await v4.localBillingEvents.put({
				id: 'bevt_v4_1',
				userId: 'usr_v4_test',
				userEmail: 'upgrade@duro.local',
				eventType: 'admin_plan_change',
				fromTier: 'free',
				toTier: 'ultra',
				provider: 'admin',
				amountVnd: 0,
				createdAt: nowIso
			});
			expect(await v4.localRedemptionCodes.where('isActiveNum').equals(1).count()).toBe(1);
			expect(await v4.localBillingEvents.where('userId').equals('usr_v4_test').count()).toBe(1);
		} finally {
			v4.close();
			await Dexie.delete(migName);
		}
	});

	it('hashes passwords via Web Crypto PBKDF2-HMAC-SHA256 (16B salt, 120k iterations, NFC normalized, 0 plaintext) and SHA-256 session tokens', async () => {
		const nfcPw = 'MậtKhẩuTiếngViệt!2026'.normalize('NFC');
		const nfdPw = 'MậtKhẩuTiếngViệt!2026'.normalize('NFD');

		const hashA = await hashPasswordPbkdf2(nfcPw);
		const hashB = await hashPasswordPbkdf2(nfcPw);

		expect(hashA.passwordAlgo).toBe('PBKDF2-SHA256');
		expect(hashA.passwordIterations).toBe(LOCAL_VAULT_PBKDF2_ITERATIONS);
		// Random 16-byte CSPRNG salt ensures two hashes of identical passwords differ
		expect(hashA.passwordSaltB64).not.toBe(hashB.passwordSaltB64);
		expect(hashA.passwordHashB64).not.toBe(hashB.passwordHashB64);

		// NFC & NFD Vietnamese diacritic sequences verify identically
		expect(await verifyPasswordPbkdf2(nfcPw, hashA)).toBe(true);
		expect(await verifyPasswordPbkdf2(nfdPw, hashA)).toBe(true);
		expect(await verifyPasswordPbkdf2('SaiMậtKhẩu!2026', hashA)).toBe(false);

		await ensureLocalVaultSeeded();
		const adminAcc = await duroDb.localAccounts
			.where('emailNormalized')
			.equals(DEMO_ADMIN_EMAIL)
			.first();
		expect(adminAcc).toBeDefined();
		expect(JSON.stringify(adminAcc)).not.toContain('DuroAdmin!2026');

		// Verify session token in localVaultSessions is stored only as SHA-256 hex digest
		await authStore.loginDemoAdmin();
		const rawToken = localStorage.getItem('duro:auth-token:local_vault:v1');
		expect(rawToken).toBeTruthy();
		const expectedHash = await sha256Hex(rawToken!);
		const allSessions = await duroDb.localVaultSessions.toArray();
		expect(allSessions.some((s) => s.id === expectedHash)).toBe(true);
		expect(JSON.stringify(allSessions)).not.toContain(rawToken!);
	});

	it('merges 2-way study datasets (CRDT/LWW, cardIdRemap natural-key dedup, idempotent dailyStats merge(X,X)=X, and 5-color summary)', async () => {
		const t1 = '2026-08-01T08:00:00.000Z';
		const t2 = '2026-08-02T10:00:00.000Z';
		const baseFsrs = createInitialFsrsFields(new Date(t1));

		const makeCard = (
			overrides: Partial<SrsCard> & Pick<SrsCard, 'id' | 'targetId'>
		): SrsCard => {
			const { id, targetId, ...rest } = overrides;
			return {
				id,
				userId: null,
				createdAt: t1,
				updatedAt: t1,
				syncedAt: null,
				deletedAt: null,
				version: 1,
				targetType: 'vocab',
				targetId,
				headword: '納得',
				reading: 'なっとく',
				meaningVi: 'Hiểu và đồng tình',
				jlptLevel: 'N3',
				folderIds: [SYSTEM_DEFAULT_FOLDER_ID],
				tags: ['N3'],
				...baseFsrs,
				lastModality: null,
				lastExampleSentenceIndex: 0,
				kanjiWriteMasteryScore: 60,
				aiUsageVerifiedCount: 0,
				totalWrongCount: 0,
				isLeech: false,
				leechFlaggedAt: null,
				leechResolvedCount: 0,
				confusedWithIds: [],
				personalMnemonicVi: null,
				isSuspended: false,
				...rest
			};
		};

		const cloudDataset: StudyDatasetSnapshot = {
			...createEmptyStudyDatasetSnapshot(),
			notebooks: [
				{
					id: SYSTEM_DEFAULT_FOLDER_ID,
					userId: 'usr_1',
					name: 'Sổ tay Cốt lõi',
					parentFolderId: null,
					parentFolderKey: '',
					icon: 'BookMarked',
					colorTag: 'honey',
					tags: ['JLPT'],
					isSystemDefault: true,
					sortOrder: 1,
					createdAt: t1,
					updatedAt: t1,
					syncedAt: t1,
					deletedAt: null,
					version: 1
				},
				{
					id: 'folder-cloud',
					userId: 'usr_1',
					name: 'Sổ tay Cloud',
					parentFolderId: null,
					parentFolderKey: '',
					icon: 'FolderHeart',
					colorTag: 'emerald',
					tags: ['Cloud'],
					isSystemDefault: false,
					sortOrder: 2,
					createdAt: t1,
					updatedAt: t1,
					syncedAt: t1,
					deletedAt: null,
					version: 1
				}
			],
			srsCards: [
				makeCard({
					id: 'card-cloud-uuid',
					targetId: 'vocab_nattoku',
					state: 0,
					reps: 0,
					stability: 0,
					folderIds: ['folder-cloud'],
					tags: ['CloudTag'],
					updatedAt: t1
				})
			],
			examAttempts: [
				{
					id: 'exam-shared-1',
					examId: 'jlpt-n3-1',
					jlptLevel: 'N3',
					status: 'completed',
					remainingSeconds: 300,
					answersMap: { q1: 'A', q2: 'B' },
					totalScore: 145,
					maxScore: 180,
					passed: true,
					submittedAt: t1,
					updatedAt: t1
				}
			],
			dailyStats: [
				{
					id: 'sess-2026-08-02',
					userId: 'usr_1',
					studyDateLocal: '2026-08-02',
					sessionMode: 'daily_15min',
					plannedQuota: { dueFsrsCount: 10, ghostAndLeechCount: 2, graphNewCount: 2 },
					completedCount: 12,
					correctCount: 11,
					targetCount: 20,
					durationSeconds: 420,
					avgRetrievabilityBefore: 0.85,
					avgRetrievabilityAfter: 0.94,
					completedAt: t1,
					createdAt: t1,
					updatedAt: t1,
					syncedAt: t1,
					deletedAt: null,
					version: 1
				}
			]
		};

		const guestDataset: StudyDatasetSnapshot = {
			...createEmptyStudyDatasetSnapshot(),
			notebooks: [
				{
					id: 'folder-guest',
					userId: null,
					name: 'Sổ tay Guest',
					parentFolderId: null,
					parentFolderKey: '',
					icon: 'FolderHeart',
					colorTag: 'sky',
					tags: ['Guest'],
					isSystemDefault: false,
					sortOrder: 3,
					createdAt: t2,
					updatedAt: t2,
					syncedAt: null,
					deletedAt: null,
					version: 1
				}
			],
			srsCards: [
				// Same vocab_nattoku with different UUID and actual FSRS review history!
				makeCard({
					id: 'card-guest-uuid',
					targetId: 'vocab_nattoku',
					state: 2,
					reps: 4,
					stability: 14.5,
					difficulty: 4.3,
					lastReviewAt: t2,
					dueAt: '2026-08-16T10:00:00.000Z',
					folderIds: ['folder-guest'],
					tags: ['GuestTag'],
					kanjiWriteMasteryScore: 91,
					updatedAt: t2
				})
			],
			srsReviewLogs: [
				{
					id: 'rev-guest-1',
					userId: null,
					cardId: 'card-guest-uuid',
					sessionId: null,
					isGhostReview: false,
					rating: 3,
					stateBefore: 1,
					dueBefore: t1,
					stabilityBefore: 2.0,
					difficultyBefore: 4.8,
					elapsedDays: 1,
					lastElapsedDays: 0,
					scheduledDays: 14,
					learningStepsBefore: 0,
					modality: 'flashcard_jp_vi',
					responseTimeMs: 3200,
					hintsUsedCount: 0,
					reviewedAt: t2,
					syncedAt: null
				}
			],
			examAttempts: [
				// Stale 'in_progress' attempt must NOT regress completed exam
				{
					id: 'exam-shared-1',
					examId: 'jlpt-n3-1',
					jlptLevel: 'N3',
					status: 'in_progress',
					remainingSeconds: 900,
					answersMap: { q1: 'A' },
					updatedAt: t2
				}
			],
			dailyStats: [
				{
					id: 'sess-guest-2026-08-02',
					userId: null,
					studyDateLocal: '2026-08-02',
					sessionMode: 'daily_15min',
					plannedQuota: { dueFsrsCount: 10, ghostAndLeechCount: 2, graphNewCount: 2 },
					completedCount: 18,
					correctCount: 16,
					targetCount: 20,
					durationSeconds: 610,
					avgRetrievabilityBefore: 0.85,
					avgRetrievabilityAfter: 0.95,
					completedAt: t2,
					createdAt: t2,
					updatedAt: t2,
					syncedAt: null,
					deletedAt: null,
					version: 1
				}
			]
		};

		const report = mergeStudyDatasetsWithReport(cloudDataset, guestDataset, {
			ownerUserId: 'usr_1',
			now: new Date('2026-08-02T12:00:00.000Z')
		});

		expect(report.dataset.srsCards.length).toBe(1);
		const mergedCard = report.dataset.srsCards[0]!;
		expect(mergedCard.id).toBe('card-cloud-uuid');
		expect(report.cardIdRemap['card-guest-uuid']).toBe('card-cloud-uuid');
		// Reviewed FSRS DSR vector won & folderIds/tags merged commutatively
		expect(mergedCard.reps).toBe(4);
		expect(mergedCard.stability).toBeCloseTo(14.5, 4);
		expect(mergedCard.kanjiWriteMasteryScore).toBe(91);
		expect(mergedCard.folderIds).toEqual(expect.arrayContaining(['folder-cloud', 'folder-guest']));
		expect(mergedCard.tags).toEqual(expect.arrayContaining(['CloudTag', 'GuestTag']));
		// Foreign key on srsReviewLogs was remapped cleanly
		expect(report.dataset.srsReviewLogs[0]?.cardId).toBe('card-cloud-uuid');
		// Completed exam attempt was preserved over in_progress
		expect(report.dataset.examAttempts[0]?.status).toBe('completed');
		expect(report.dataset.examAttempts[0]?.totalScore).toBe(145);

		// Writing merged dataset into Dexie produces 0 ConstraintError on &[targetType+targetId]
		await replaceActiveWorkspaceWithDataset(report.dataset, { ownerUserId: 'usr_1' });
		expect(await duroDb.srsCards.count()).toBe(1);

		// Join-semilattice idempotence: merge(X, X) === X
		const idempotent = mergeStudyDatasets(report.dataset, report.dataset, {
			ownerUserId: 'usr_1',
			now: new Date('2026-08-02T12:00:00.000Z')
		});
		expect(idempotent.dailyStats[0]?.completedCount).toBe(18);
		expect(idempotent.srsCards.length).toBe(1);

		// Wire SyncPayload round-trip & 5-color summary check
		const wire = datasetToSyncPayload(report.dataset);
		const unpacked = syncPayloadToDataset(wire, 'N3');
		expect(unpacked.srsCards.length).toBe(1);
		const summary = computeUserStudySummary(
			{ ...report.dataset, uiPrefs: createDefaultUserSettings(t2) },
			new Date('2026-08-02T12:00:00.000Z')
		);
		expect(summary.totalCards).toBe(1);
		expect(summary.masteryCounts.memorizing).toBe(1);
		expect(summary.retentionPct).toBeGreaterThanOrEqual(90);
	});

	it('excludes untouched demo seed from Guest merge and enforces strict multi-account isolation: Guest (13 demo + 1 real) -> Register User A (1 real card) -> Logout (clean 0-card Guest) -> Register User B (0% leakage)', async () => {
		// 1. Boot Guest workspace with 13 untouched demo cards + fake 6-day streak -> NOT meaningful guest activity!
		await ensureInitialDemoStudyData();
		const demoOnlySnap = await captureActiveWorkspaceSnapshot();
		expect(demoOnlySnap.srsCards.length).toBe(13);
		expect(hasMeaningfulGuestActivity(demoOnlySnap)).toBe(false);
		expect(stripUntouchedDemoSeed(demoOnlySnap).srsCards.length).toBe(0);

		// Now learner saves 1 real custom vocab card
		await saveItemToSrs({
			targetType: 'vocab',
			targetId: 'vocab_guest_custom_only',
			headword: '諦める',
			reading: 'あきらめる',
			sinoVi: 'ĐẾ',
			jlptLevel: 'N4',
			meaningVi: 'Từ bỏ'
		});
		const guestSnapBefore = await captureActiveWorkspaceSnapshot();
		expect(hasMeaningfulGuestActivity(guestSnapBefore)).toBe(true);
		expect(guestSnapBefore.srsCards.length).toBe(14);

		// 2. Register User A -> inherits ONLY the 1 real custom card (13 untouched demo cards & fake 6-day streak are excluded!)
		const userA = await authStore.register({
			email: 'user.a@duro.test',
			password: 'UserAPassword!2026',
			displayName: 'Học viên A',
			targetJlptLevel: 'N3'
		});
		expect(authStore.status).toBe('authenticated');
		expect(await duroDb.srsCards.count()).toBe(1);
		expect((await duroDb.srsCards.toArray())[0]?.targetId).toBe('vocab_guest_custom_only');
		expect((await duroDb.userSettings.get('default'))?.userId).toBe(userA.id);
		expect((await duroDb.userSettings.get('default'))?.streakDays).toBe(0);

		// 3. User A logs out -> snapshot isolated in localAccountSnapshots[User A], active workspace wiped to clean 0-card Guest
		await authStore.logout();
		expect(authStore.status).toBe('guest');
		expect(authStore.user).toBeNull();
		expect(await duroDb.srsCards.count()).toBe(0);

		// Calling ensureInitialDemoStudyData() after logout must NOT re-inject the 13 demo cards!
		await ensureInitialDemoStudyData();
		expect(await duroDb.srsCards.count()).toBe(0);
		const cleanGuestSnap = await captureActiveWorkspaceSnapshot();
		expect(hasMeaningfulGuestActivity(cleanGuestSnap)).toBe(false);

		// 4. Register User B on the exact same browser -> receives 0 cards (0% leakage from User A!)
		const userB = await authStore.register({
			email: 'user.b@duro.test',
			password: 'UserBPassword!2026',
			displayName: 'Học viên B',
			targetJlptLevel: 'N5'
		});
		expect(userB.id).not.toBe(userA.id);
		expect(await duroDb.srsCards.count()).toBe(0);

		// User B adds 1 private card of their own
		await saveItemToSrs({
			targetType: 'vocab',
			targetId: 'vocab_only_for_user_b',
			headword: '食べる',
			reading: 'たべる',
			meaningVi: 'Ăn'
		});
		expect(await duroDb.srsCards.count()).toBe(1);

		// 5. Direct switch back to User A -> User B's 1 card stays isolated, User A's 1 real card restores intact!
		await authStore.login({
			email: 'user.a@duro.test',
			password: 'UserAPassword!2026'
		});
		const userACards = await duroDb.srsCards.toArray();
		expect(userACards.length).toBe(1);
		expect(userACards.some((c) => c.targetId === 'vocab_only_for_user_b')).toBe(false);
		expect(userACards.some((c) => c.targetId === 'vocab_guest_custom_only')).toBe(true);

		// Verify 2-tier custom folder creation still works inside authenticated User A workspace
		const customFolder = await createStudyFolder({ name: 'Sổ tay Riêng User A' });
		expect(customFolder.name).toBe('Sổ tay Riêng User A');
	});

	it('enforces RBAC (401/403), Self-Lock/Self-Demote/Self-Delete/Last-Admin guards, and Audit Logging in adminClient', async () => {
		// 1. Guest -> 401 AUTH_REQUIRED
		await authStore.logout();
		await expect(adminClient.getOverview()).rejects.toMatchObject({
			status: 401,
			problem: expect.objectContaining({ code: 'AUTH_REQUIRED' })
		});

		// 2. Normal learner -> 403 ADMIN_FORBIDDEN
		await authStore.loginDemoLearner();
		expect(authStore.isAdmin).toBe(false);
		await expect(adminClient.getOverview()).rejects.toMatchObject({
			status: 403,
			problem: expect.objectContaining({ code: 'ADMIN_FORBIDDEN' })
		});
		await expect(adminClient.listUsers()).rejects.toMatchObject({
			status: 403,
			problem: expect.objectContaining({ code: 'ADMIN_FORBIDDEN' })
		});

		// 3. Login as Demo Admin -> full overview & seeded learner inspection
		const adminUser = await authStore.loginDemoAdmin();
		expect(authStore.isAdmin).toBe(true);

		const overview = await adminClient.getOverview();
		expect(overview.mode).toBe('local_vault');
		expect(overview.totalUsers).toBeGreaterThanOrEqual(3);
		expect(overview.adminUsersCount).toBe(1);
		expect(overview.totalSyncedSrsCards).toBeGreaterThan(0);

		// 4. Self-protection invariants (409)
		await expect(
			adminClient.setUserStatus(adminUser.id, {
				status: 'suspended',
				reasonVi: 'Thử tự khóa'
			})
		).rejects.toMatchObject({
			status: 409,
			problem: expect.objectContaining({ code: 'ADMIN_SELF_LOCK_FORBIDDEN' })
		});

		await expect(
			adminClient.setUserRole(adminUser.id, {
				role: 'user',
				reasonVi: 'Thử tự hạ quyền'
			})
		).rejects.toMatchObject({
			status: 409,
			problem: expect.objectContaining({ code: 'ADMIN_SELF_DEMOTE_FORBIDDEN' })
		});

		await expect(adminClient.deleteUser(adminUser.id, 'Thử tự xóa')).rejects.toMatchObject({
			status: 409,
			problem: expect.objectContaining({ code: 'ADMIN_SELF_DELETE_FORBIDDEN' })
		});

		// 5. Full CRUD lifecycle + Slide-over Detail + Suspended Login Block + Audit Trail
		const created = await adminClient.createUser({
			email: 'learner2@duro.test',
			displayName: 'Phạm Thu Hà',
			password: 'InitialPassword!2026',
			role: 'user',
			targetJlptLevel: 'N2'
		});
		expect(created.email).toBe('learner2@duro.test');
		expect(created.targetJlptLevel).toBe('N2');

		const filtered = await adminClient.listUsers({ q: 'Thu Hà', role: 'user', jlpt: 'N2' });
		expect(filtered.total).toBe(1);
		expect(filtered.items[0]?.id).toBe(created.id);

		// Inspect seeded learner detail (Nguyễn Minh Anh)
		const seededList = await adminClient.listUsers({ q: 'Minh Anh' });
		const minhAnhId = seededList.items[0]!.id;
		const detail = await adminClient.getUserDetail(minhAnhId);
		expect(detail.user.studySummary.totalCards).toBe(6);
		expect(detail.notebooks.length).toBe(2);
		expect(detail.kanjiCopyLogs.length).toBe(1);
		expect(detail.examAttempts.length).toBe(1);

		// Role change User -> Admin -> User
		const promoted = await adminClient.setUserRole(created.id, {
			role: 'admin',
			reasonVi: 'Bổ nhiệm trợ giảng quản trị'
		});
		expect(promoted.role).toBe('admin');
		const demoted = await adminClient.setUserRole(created.id, {
			role: 'user',
			reasonVi: 'Kết thúc đợt trực quản trị'
		});
		expect(demoted.role).toBe('user');

		// Suspend user & verify login is blocked with 403 AUTH_ACCOUNT_SUSPENDED
		await adminClient.setUserStatus(created.id, {
			status: 'suspended',
			reasonVi: 'Kiểm tra khóa tạm thời'
		});

		let suspendedErr: unknown = null;
		const { localVaultLogin } = await import('./local-auth-vault');
		try {
			await localVaultLogin({
				email: 'learner2@duro.test',
				password: 'InitialPassword!2026'
			});
		} catch (e) {
			suspendedErr = e;
		}
		expect(suspendedErr).toBeInstanceOf(ApiClientError);
		expect((suspendedErr as ApiClientError).status).toBe(403);
		expect((suspendedErr as ApiClientError).problem?.code).toBe('AUTH_ACCOUNT_SUSPENDED');

		// Reactivate & Reset Password & Verify new password works
		await adminClient.setUserStatus(created.id, {
			status: 'active',
			reasonVi: 'Mở khóa lại sau xác minh'
		});
		await adminClient.resetUserPassword(created.id, {
			newPassword: 'ResetStrongPassword!2026',
			reasonVi: 'Hỗ trợ cấp lại mật khẩu'
		});
		const relogin = await localVaultLogin({
			email: 'learner2@duro.test',
			password: 'ResetStrongPassword!2026'
		});
		expect(relogin.user.id).toBe(created.id);

		// Delete test user
		await adminClient.deleteUser(created.id, 'Dọn tài khoản kiểm thử tự động');

		// Verify Audit Logs preserved targetName, actorName, and reasonVi even after user.delete!
		const audits = await adminClient.listAuditLogs({ pageSize: 50 });
		const actions = audits.items.map((a) => a.action);
		expect(actions).toEqual(
			expect.arrayContaining([
				'system.bootstrap_admin',
				'user.create',
				'user.role_change',
				'user.suspend',
				'user.activate',
				'user.password_reset',
				'user.delete'
			])
		);
		const deleteAudit = audits.items.find(
			(a) => a.action === 'user.delete' && a.targetEmail === 'learner2@duro.test'
		);
		expect(deleteAudit?.targetName).toBe('Phạm Thu Hà');
		expect(deleteAudit?.reasonVi).toBe('Dọn tài khoản kiểm thử tự động');
	});

	it('operates seamlessly in cloud_api mode: probes 200 OK /api/v1/auth/session, attaches Bearer & Device-ID headers, and pushes 1-RTT Guest merge to /api/v1/sync', async () => {
		const capturedRequests: Array<{ url: string; method: string; authHeader: string | null; deviceId: string | null }> = [];
		const nowIso = '2026-09-01T08:00:00.000Z';

		const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			const method = init?.method ?? 'GET';
			const hdrs = (init?.headers ?? {}) as Record<string, string>;
			capturedRequests.push({
				url,
				method,
				authHeader: hdrs.Authorization ?? null,
				deviceId: hdrs['X-Duro-Device-ID'] ?? null
			});

			if (url.endsWith('/api/v1/auth/session')) {
				return new Response(
					JSON.stringify({
						authenticated: false,
						user: null,
						googleOAuth: { enabled: false, configured: false, provider: 'google' },
						googleOAuthEnabled: false,
						demoAdminAvailable: true,
						demoAdminEmail: 'admin@duro.local'
					}),
					{ status: 200, headers: { 'content-type': 'application/json' } }
				);
			}

			if (url.endsWith('/api/v1/auth/login')) {
				return new Response(
					JSON.stringify({
						user: {
							id: 'usr_cloud_admin',
							email: 'admin@duro.local',
							displayName: 'Cloud Admin',
							role: 'admin',
							status: 'active',
							targetJlptLevel: 'N2',
							authProviders: ['password'],
							emailVerified: true,
							syncSeq: 5,
							createdAt: nowIso,
							updatedAt: nowIso
						},
						sessionToken: 'duro_st_cloud_token_123',
						expiresAt: '2026-10-01T08:00:00.000Z'
					}),
					{ status: 200, headers: { 'content-type': 'application/json' } }
				);
			}

			if (url.endsWith('/api/v1/sync')) {
				return new Response(
					JSON.stringify({
						serverSeq: 6,
						syncedAt: nowIso,
						acceptedCounts: { srsCards: 13 },
						conflictCount: 0,
						remoteChanges: {},
						summary: {
							totalCards: 13,
							newCards: 2,
							learningCards: 2,
							youngCards: 4,
							matureCards: 3,
							masteredCards: 2,
							dueCards: 4,
							leechCards: 2,
							retentionPct: 91,
							masteryCounts: { unseen: 2, learning: 1, memorizing: 4, fading_due: 4, mastered: 2 },
							notebooksCount: 5,
							notebookItemsCount: 1,
							kanjiSessionsCount: 3,
							kanjiAvgAccuracy: 86,
							jlptAttemptsCount: 0,
							jlptBestScore: 0,
							streakDays: 6,
							totalStudySeconds: 4200,
							updatedAt: nowIso
						}
					}),
					{ status: 200, headers: { 'content-type': 'application/json' } }
				);
			}

			if (url.endsWith('/api/v1/admin/overview')) {
				return new Response(
					JSON.stringify({
						totalUsers: 4,
						activeUsers7d: 3,
						newRegistrations7d: 2,
						activeAccountsCount: 4,
						suspendedUsersCount: 0,
						adminUsersCount: 1,
						learnerUsersCount: 3,
						totalSyncedSrsCards: 39,
						totalSyncedNotebooks: 10,
						totalKanjiCopySessions: 6,
						totalJlptAttempts: 2,
						masteryDistribution: { unseen: 4, learning: 5, memorizing: 15, fading_due: 6, mastered: 9 },
						jlptDistribution: { N5: 0, N4: 1, N3: 2, N2: 1, N1: 0 },
						generatedAt: nowIso
					}),
					{ status: 200, headers: { 'content-type': 'application/json' } }
				);
			}

			return new Response(JSON.stringify({ ok: true }), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			});
		});

		vi.stubGlobal('fetch', fetchMock);
		try {
			await authStore.setRuntimeModeForTesting('cloud_api');
			expect(authStore.mode).toBe('cloud_api');
			expect(authStore.status).toBe('guest');
			expect(authStore.demoAdminAvailable).toBe(true);

			// Login Demo Admin in cloud_api mode -> merges 13 Guest cards via POST /api/v1/sync with Bearer header
			await authStore.loginDemoAdmin();
			expect(authStore.visualSyncState).toBe('synced_cloud');
			expect(authStore.isAdmin).toBe(true);

			const syncCall = capturedRequests.find((r) => r.url.endsWith('/api/v1/sync'));
			expect(syncCall?.authHeader).toBe('Bearer duro_st_cloud_token_123');
			expect(syncCall?.deviceId).toMatch(/^dev_/);

			const cloudOverview = await adminClient.getOverview();
			expect(cloudOverview.mode).toBe('cloud_api');
			expect(cloudOverview.totalUsers).toBe(4);
			expect(cloudOverview.roleStatusBreakdown?.adminUsers).toBe(1);
		} finally {
			vi.unstubAllGlobals();
			await authStore.setRuntimeModeForTesting('local_vault');
		}
	});

	it('Neutralizes CSV formula injection payloads in escapeCsvField and serializeCardsToCsv', () => {
		expect(escapeCsvField('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
		expect(escapeCsvField("+cmd|' /C calc'!A0")).toBe("'+cmd|' /C calc'!A0");
		expect(escapeCsvField('-2+3')).toBe("'-2+3");
		expect(escapeCsvField('@SUM(1,2)')).toBe(`"'@SUM(1,2)"`);
		expect(escapeCsvField('\t=1+1')).toBe("'\t=1+1");
		expect(escapeCsvField('勉強')).toBe('勉強');
		expect(escapeCsvField('học, "tập"')).toBe('"học, ""tập"""');

		const nowIso = new Date().toISOString();
		const maliciousCard: SrsCard = {
			id: 'card-formula-test',
			userId: null,
			targetType: 'vocab',
			targetId: 'vocab:formula',
			headword: '=HYPERLINK("http://evil.example","Click")',
			reading: 'テスト',
			meaningVi: '+2+5',
			jlptLevel: 'N5',
			folderIds: [SYSTEM_DEFAULT_FOLDER_ID],
			tags: ['@evil', 'N5'],
			exampleVi: '-10+20',
			...createInitialFsrsFields(new Date(nowIso)),
			lastModality: null,
			lastExampleSentenceIndex: 0,
			kanjiWriteMasteryScore: 0,
			aiUsageVerifiedCount: 0,
			totalWrongCount: 0,
			isLeech: false,
			leechNum: 0,
			leechFlaggedAt: null,
			leechResolvedCount: 0,
			confusedWithIds: [],
			personalMnemonicVi: null,
			isSuspended: false,
			suspendedNum: 0,
			createdAt: nowIso,
			updatedAt: nowIso,
			syncedAt: null,
			deletedAt: null,
			version: 1,
			activeNum: 1,
			syncPending: 1
		};

		const csv = serializeCardsToCsv([maliciousCard], false);
		const [, dataRow] = csv.split('\n');
		expect(dataRow).toContain(`"'=HYPERLINK(""http://evil.example"",""Click"")"`);
		expect(dataRow).toContain("'+2+5");
		expect(dataRow).toContain("'-10+20");
		expect(dataRow).toContain("'@evil;N5");
	});

	it('Billing kill-switch defaults to All-Access Mode, enforces tier limits & redemption when enabled, and preserves plans non-destructively across toggles', async () => {
		await ensureLocalVaultSeeded();

		// 1. Default billingEnabled = false -> Free account gets full All-Access Mode, zero billing chrome, no-op upgrade modal
		await authStore.login({ email: DEMO_LEARNER_2_EMAIL, password: DEMO_LEARNER_PASSWORD });
		expect(authStore.user?.email).toBe(DEMO_LEARNER_2_EMAIL);
		expect(entitlements.ready).toBe(true);
		expect(entitlements.billingEnabled).toBe(false);
		expect(entitlements.allAccessMode).toBe(true);
		expect(entitlements.showBillingUI).toBe(false);
		expect(entitlements.effectiveTier).toBe('ultra');
		expect(entitlements.storedTier).toBe('free');
		expect(entitlements.can('cloudSync')).toBe(true);
		expect(entitlements.can('byokAi')).toBe(true);
		expect(entitlements.checkLimit('maxSrsCards', 9999)).toMatchObject({
			allowed: true,
			limit: -1
		});
		entitlements.openUpgradeModal({ feature: 'cloudSync' });
		expect(entitlements.upgradePrompt.open).toBe(false);

		// 2. Admin enables billing and creates a 1-use Ultra redemption code
		await authStore.logout();
		await authStore.loginDemoAdmin();
		expect(authStore.user?.email).toBe(DEMO_ADMIN_EMAIL);
		expect(entitlements.storedTier).toBe('ultra');

		const initialBilling = await adminClient.getBillingSettings();
		expect(initialBilling.settings.billingEnabled).toBe(false);

		const enabledBilling = await adminClient.updateBillingSettings({ billingEnabled: true });
		expect(enabledBilling.settings.billingEnabled).toBe(true);
		expect(enabledBilling.configVersion).toBeGreaterThan(initialBilling.configVersion);

		const createdCode = await adminClient.createRedeemCode({
			planTier: 'ultra',
			maxUses: 1,
			noteVi: 'Vitest Ultra upgrade verification'
		});
		expect(createdCode.code).toMatch(/^DURO-ULT-/);
		expect(createdCode.planTier).toBe('ultra');
		expect(createdCode.usedCount).toBe(0);

		// 3. Seeded Pro learner (hocvien@duro.local) gets Pro features but not Ultra-only BYOK
		await authStore.logout();
		await authStore.login({ email: DEMO_LEARNER_EMAIL, password: DEMO_LEARNER_PASSWORD });
		expect(entitlements.billingEnabled).toBe(true);
		expect(entitlements.showBillingUI).toBe(true);
		expect(entitlements.effectiveTier).toBe('pro');
		expect(entitlements.storedTier).toBe('pro');
		expect(entitlements.can('cloudSync')).toBe(true);
		expect(entitlements.can('byokAi')).toBe(false);

		// 4. Free learner (hoang.nam@duro.local) is enforced on Free tier limits & upgrade modal works
		await authStore.logout();
		await authStore.login({ email: DEMO_LEARNER_2_EMAIL, password: DEMO_LEARNER_PASSWORD });
		expect(entitlements.billingEnabled).toBe(true);
		expect(entitlements.effectiveTier).toBe('free');
		expect(entitlements.storedTier).toBe('free');
		expect(entitlements.can('cloudSync')).toBe(false);
		expect(entitlements.can('byokAi')).toBe(false);
		expect(entitlements.checkLimit('maxSrsCards', 350)).toMatchObject({
			allowed: false,
			limit: 300
		});
		entitlements.openUpgradeModal({ feature: 'cloudSync' });
		expect(entitlements.upgradePrompt.open).toBe(true);
		expect(entitlements.upgradePrompt.requiredTier).toBe('pro');
		entitlements.closeUpgradeModal();
		expect(entitlements.upgradePrompt.open).toBe(false);

		// 5. Free learner redeems the Ultra code -> immediately upgraded to Ultra
		const redeemRes = await entitlements.redeemCode(createdCode.code);
		expect(redeemRes.ok).toBe(true);
		expect(redeemRes.user.planTier).toBe('ultra');
		expect(entitlements.effectiveTier).toBe('ultra');
		expect(entitlements.storedTier).toBe('ultra');
		expect(entitlements.can('byokAi')).toBe(true);
		expect(authStore.user?.planTier).toBe('ultra');

		// 6. Admin toggles billingEnabled OFF -> ON and confirms all stored plans remain 100% intact
		await authStore.logout();
		await authStore.loginDemoAdmin();
		const disabledAgain = await adminClient.updateBillingSettings({ billingEnabled: false });
		expect(disabledAgain.settings.billingEnabled).toBe(false);
		const reEnabled = await adminClient.updateBillingSettings({ billingEnabled: true });
		expect(reEnabled.settings.billingEnabled).toBe(true);

		const ultraUsers = await adminClient.listUsers({ plan: 'ultra' });
		expect(ultraUsers.items.map((u) => u.email).sort()).toEqual(
			[DEMO_ADMIN_EMAIL, DEMO_LEARNER_2_EMAIL].sort()
		);
		const proUsers = await adminClient.listUsers({ plan: 'pro' });
		expect(proUsers.items.map((u) => u.email)).toEqual([DEMO_LEARNER_EMAIL]);

		const overview = await adminClient.getOverview();
		expect(overview.billingEnabled).toBe(true);
		expect(overview.planBreakdown?.ultra).toBe(2);
		expect(overview.planBreakdown?.proActive).toBe(1);
		expect(overview.activeAdminsCount).toBe(1);
	});
});


