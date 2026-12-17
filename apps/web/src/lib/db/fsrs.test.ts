import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import {
	commitByodImport,
	exportStudyBackupJson,
	parseByodCsvText,
	parseByodJsonText,
	restoreFullStudyBackupJson,
	serializeCardsToCsv
} from './csv-import-export';
import { buildClozePromptForCard, composeDaily15MinSession } from './daily-queue-builder';
import {
	clearAllStudyDataForTesting,
	completeLeechClinicCure,
	createStudyFolder,
	deleteStudyFolder,
	DuroDatabase,
	duroDb,
	ensureInitialDemoStudyData,
	getPersonalNote,
	getUserSettings,
	isItemSavedInSrs,
	MAX_ACTIVE_GHOSTS,
	recordKanjiCopybookResult,
	recordSearchHistory,
	recordWrongAnswerGhost,
	saveItemToSrs,
	savePersonalNote,
	submitGhostReview,
	submitSrsCardReview,
	toggleVacationFreeze,
	updateStudyFolder,
	updateUserSettings
} from './duro-db';
import {
	computeMasteryVisualState,
	computeRetrievability,
	createInitialFsrsFields,
	evaluateTelemetryGrade,
	isEasyLockedByTelemetry,
	scheduleNextCardState
} from './fsrs-scheduler';
import { analyzeSinoVietToOnyomi } from './phonetic-graph';
import type { SrsCard } from './schema';

describe('Duro FSRS v5 Engine, 12-Table Dexie Local-First DB & Retention Workflows', () => {
	beforeEach(async () => {
		await clearAllStudyDataForTesting();
	});

	it('seeds initial N5-N3 demo study notebooks, 12 cards across mastery states, 2 ghosts, and 2 leeches idempotently', async () => {
		await ensureInitialDemoStudyData();
		await ensureInitialDemoStudyData(); // second call must be a no-op

		const [folders, cards, ghosts, errors, sessions] = await Promise.all([
			duroDb.studyFolders.toArray(),
			duroDb.srsCards.toArray(),
			duroDb.ghostReviews.where('status').equals('active').toArray(),
			duroDb.errorBank.toArray(),
			duroDb.dailySessions.toArray()
		]);

		expect(duroDb.tables.length).toBe(20); // 12 study tables + userSettings + 4 local vault tables + 3 billing tables
		expect(folders.length).toBe(5);
		expect(folders.some((f) => f.parentFolderId !== null)).toBe(true); // 2-tier hierarchy
		expect(cards.length).toBe(13);
		expect(ghosts.length).toBe(2);
		expect(errors.filter((e) => e.isLeech).length).toBe(2);
		expect(sessions.length).toBe(7);

		const now = new Date();
		const visualStates = new Set(cards.map((c) => computeMasteryVisualState(c, false, now)));
		expect(visualStates.has('unseen')).toBe(true);
		expect(visualStates.has('learning')).toBe(true);
		expect(visualStates.has('memorizing')).toBe(true);
		expect(visualStates.has('fading_due')).toBe(true);
		expect(visualStates.has('mastered')).toBe(true);
	});

	it('schedules ts-fsrs DSR progression accurately and verifies power-law Retrievability R(S, S) = 0.90', async () => {
		const cardId = await saveItemToSrs({
			targetType: 'vocab',
			targetId: 'vocab_test_seisan',
			headword: '精算',
			reading: 'せいさん',
			sinoVi: 'TINH TOÁN',
			jlptLevel: 'N3',
			meaningVi: 'Quyết toán chi phí'
		});

		expect(await isItemSavedInSrs('vocab', 'vocab_test_seisan')).toBe(true);

		const t0 = new Date('2026-05-01T08:00:00.000Z');
		const first = await submitSrsCardReview({
			cardId,
			grade: 3, // Good
			modality: 'mcq_smart',
			responseTimeMs: 4200,
			hintsUsedCount: 0,
			now: t0
		});

		expect(first).not.toBeNull();
		expect(first!.updatedCard.reps).toBe(1);
		expect(first!.updatedCard.stability).toBeGreaterThan(0);

		// Second review 1 day later moves stability forward cleanly
		const t1 = new Date('2026-05-02T08:00:00.000Z');
		const second = await submitSrsCardReview({
			cardId,
			grade: 3,
			modality: 'flashcard_jp_vi',
			responseTimeMs: 5100,
			hintsUsedCount: 0,
			now: t1
		});

		expect(second!.updatedCard.reps).toBe(2);
		expect(second!.updatedCard.stability).toBeGreaterThanOrEqual(first!.updatedCard.stability);

		// Power-law forgetting curve identity: when elapsed t == S days, R(S, S) === 0.90
		const sDays = second!.updatedCard.stability;
		const atStability = new Date(t1.getTime() + sDays * 86_400_000);
		const rAtS = computeRetrievability(second!.updatedCard, atStability);
		expect(rAtS).toBeCloseTo(0.9, 4);

		const logs = await duroDb.srsReviewLogs.where('cardId').equals(cardId).toArray();
		expect(logs.length).toBe(2);
	});

	it('enforces Hybrid Telemetry Grading: locks Easy (4) when responseTimeMs > 12s, hintsUsedCount > 0, or editsCount > 1', async () => {
		expect(isEasyLockedByTelemetry({ responseTimeMs: 14_500, hintsUsedCount: 0 }).locked).toBe(
			true
		);
		expect(isEasyLockedByTelemetry({ responseTimeMs: 3_500, hintsUsedCount: 1 }).locked).toBe(
			true
		);
		expect(
			isEasyLockedByTelemetry({ responseTimeMs: 5_000, hintsUsedCount: 0, copybookAccuracy: 68 })
				.locked
		).toBe(true);
		expect(
			isEasyLockedByTelemetry({ responseTimeMs: 3_000, hintsUsedCount: 0, editsCount: 2 }).locked
		).toBe(true);
		expect(isEasyLockedByTelemetry({ responseTimeMs: 4_500, hintsUsedCount: 0 }).locked).toBe(
			false
		);

		const evalSlow = evaluateTelemetryGrade({
			isCorrect: true,
			responseTimeMs: 15_200,
			hintsUsedCount: 0
		});
		expect(evalSlow.easyLocked).toBe(true);
		expect(evalSlow.recommendedGrade).toBe(2);

		// Verify DB transaction clamps attempted Easy (4) when learner took > 12s, used a hint, or edited > 1 time
		const cardId = await saveItemToSrs({
			targetType: 'vocab',
			targetId: 'vocab_telemetry_guard',
			headword: '納得',
			reading: 'なっとく',
			meaningVi: 'Thuyết phục, đồng tình'
		});

		const clampedHintResult = await submitSrsCardReview({
			cardId,
			grade: 4, // User tries clicking Easy
			modality: 'flashcard_jp_vi',
			responseTimeMs: 6_000,
			hintsUsedCount: 1 // Used Furigana/Sino-Viet hint -> must clamp!
		});
		expect(clampedHintResult!.effectiveGrade).toBe(2);

		const clampedSlowResult = await submitSrsCardReview({
			cardId,
			grade: 4, // User tries clicking Easy after 13.5s
			modality: 'cloze_context',
			responseTimeMs: 13_500,
			hintsUsedCount: 0
		});
		expect(clampedSlowResult!.effectiveGrade).toBe(3);

		const clampedEditsResult = await submitSrsCardReview({
			cardId,
			grade: 4, // User tries clicking Easy after multiple backspace edits
			modality: 'cloze_context',
			responseTimeMs: 4_000,
			hintsUsedCount: 0,
			editsCount: 3
		});
		expect(clampedEditsResult!.effectiveGrade).toBe(3);
	});

	it('converts Stage 3 Kanji Copybook blind accuracy & hints objectively into FSRS Ratings 1..4', async () => {
		const cardId = await saveItemToSrs({
			targetType: 'kanji',
			targetId: '精',
			headword: '精',
			reading: 'セイ',
			sinoVi: 'TINH',
			meaningVi: 'Tinh túy, tinh thần'
		});

		const rEasy = await recordKanjiCopybookResult({
			kanji: '精',
			totalCells: 10,
			completedCells: 10,
			stage3AvgAccuracy: 94,
			stage3HintsUsed: 0,
			linkedCardId: cardId
		});
		expect(rEasy).toBe(4);

		const rGood = await recordKanjiCopybookResult({
			kanji: '精',
			totalCells: 10,
			completedCells: 10,
			stage3AvgAccuracy: 83,
			stage3HintsUsed: 0,
			linkedCardId: cardId
		});
		expect(rGood).toBe(3);

		const rHard = await recordKanjiCopybookResult({
			kanji: '精',
			totalCells: 10,
			completedCells: 10,
			stage3AvgAccuracy: 86,
			stage3HintsUsed: 1,
			linkedCardId: cardId
		});
		expect(rHard).toBe(2);

		const rAgain = await recordKanjiCopybookResult({
			kanji: '精',
			totalCells: 10,
			completedCells: 10,
			stage3AvgAccuracy: 45,
			stage3HintsUsed: 3,
			linkedCardId: cardId
		});
		expect(rAgain).toBe(1);

		const updatedCard = await duroDb.srsCards.get(cardId);
		expect(updatedCard?.kanjiWriteMasteryScore).toBe(45);
		expect(await duroDb.kanjiCopybookSessions.count()).toBe(4);
	});

	it('enforces MAX_ACTIVE_GHOSTS = 15 ceiling, promotes queued ghosts when slain, and flags Leech at >= 3 errors', async () => {
		// 1. Trigger 18 distinct wrong items -> max 15 active, 3 queued
		for (let i = 1; i <= 18; i++) {
			await recordWrongAnswerGhost({
				targetType: 'vocab',
				targetId: `vocab_ghost_${i}`,
				headword: `単語${i}`,
				reading: `たんご${i}`,
				meaningVi: `Từ vựng thử nghiệm số ${i}`,
				promptContext: `Chọn sai câu số ${i}`,
				source: 'jlpt_mock'
			});
		}

		const activeCountBefore = await duroDb.ghostReviews.where('status').equals('active').count();
		const queuedCountBefore = await duroDb.ghostReviews.where('status').equals('queued').count();
		expect(activeCountBefore).toBe(MAX_ACTIVE_GHOSTS);
		expect(queuedCountBefore).toBe(3);

		// 2. Hit vocab_ghost_1 two more times (total 3 occurrences) -> must promote to isLeech = true!
		await recordWrongAnswerGhost({
			targetType: 'vocab',
			targetId: 'vocab_ghost_1',
			headword: '単語1',
			meaningVi: 'Từ vựng thử nghiệm số 1',
			promptContext: 'Sai lần 2',
			source: 'srs'
		});
		await recordWrongAnswerGhost({
			targetType: 'vocab',
			targetId: 'vocab_ghost_1',
			headword: '単語1',
			meaningVi: 'Từ vựng thử nghiệm số 1',
			promptContext: 'Sai lần 3',
			source: 'ai_chat'
		});

		const errEntry = await duroDb.errorBank
			.where('[targetType+targetId]')
			.equals(['vocab', 'vocab_ghost_1'])
			.first();
		const leechCard = await duroDb.srsCards
			.where('[targetType+targetId]')
			.equals(['vocab', 'vocab_ghost_1'])
			.first();

		expect(errEntry?.occurrenceCount).toBe(3);
		expect(errEntry?.isLeech).toBe(true);
		expect(leechCard?.isLeech).toBe(true);

		// 3. Slay ghost:vocab:vocab_ghost_2 via 3 consecutive clean answers (1/3 -> 2/3 -> 3/3 slain)
		const gId = 'ghost:vocab:vocab_ghost_2';
		const s1 = await submitGhostReview({ ghostId: gId, isCorrect: true, hintsUsedCount: 0 });
		expect(s1?.consecutiveCorrect).toBe(1);
		expect(s1?.status).toBe('active');

		const s2 = await submitGhostReview({ ghostId: gId, isCorrect: true, hintsUsedCount: 0 });
		expect(s2?.consecutiveCorrect).toBe(2);
		expect(s2?.status).toBe('active');

		const s3 = await submitGhostReview({ ghostId: gId, isCorrect: true, hintsUsedCount: 0 });
		expect(s3?.consecutiveCorrect).toBe(3);
		expect(s3?.status).toBe('slain');

		// Queued ghost should automatically promote so active pool stays at 15 and queued drops to 2!
		expect(await duroDb.ghostReviews.where('status').equals('active').count()).toBe(15);
		expect(await duroDb.ghostReviews.where('status').equals('queued').count()).toBe(2);

		// 4. Complete 3-Minute Leech Clinic Cure on vocab_ghost_1
		await completeLeechClinicCure({
			errorEntryId: errEntry!.id,
			personalMnemonicVi: 'Mẹo Hán Việt riêng để không bao giờ nhầm nữa'
		});
		const curedCard = await duroDb.srsCards.get(leechCard!.id);
		expect(curedCard?.isLeech).toBe(false);
		expect(curedCard?.leechResolvedCount).toBe(1);
		expect(curedCard?.state).toBeGreaterThanOrEqual(1);
		expect(await getPersonalNote('vocab', 'vocab_ghost_1')).toContain('Mẹo Hán Việt riêng');
	});

	it('builds 70/20/10 daily 15-min queue, handles Vacation Freeze, and auto-detects CSV/JSON BYOD columns', async () => {
		await ensureInitialDemoStudyData();

		const [allCards, activeGhosts, settings] = await Promise.all([
			duroDb.srsCards.toArray(),
			duroDb.ghostReviews.where('status').equals('active').toArray(),
			getUserSettings()
		]);

		const plan = composeDaily15MinSession({ allCards, activeGhosts, settings });
		expect(plan.isFrozen).toBe(false);
		expect(plan.totalItems).toBeGreaterThan(0);
		expect(plan.quotaBreakdown.dueCount).toBeGreaterThan(0);
		expect(plan.quotaBreakdown.ghostLeechCount).toBeGreaterThan(0);
		expect(plan.quotaBreakdown.newGraphCount).toBeGreaterThan(0);

		// Vacation freeze pauses daily queue
		const frozenSettings = await toggleVacationFreeze(true, 5);
		const frozenPlan = composeDaily15MinSession({
			allCards,
			activeGhosts,
			settings: frozenSettings
		});
		expect(frozenPlan.isFrozen).toBe(true);
		expect(frozenPlan.totalItems).toBe(0);
		await toggleVacationFreeze(false);

		// Sino-Viet -> Onyomi conversion rule predictor
		const thanhRule = analyzeSinoVietToOnyomi('THANH');
		expect(thanhRule.rimeRule?.id).toBe('rime_ng_nh');
		expect(analyzeSinoVietToOnyomi('HỌC').rimeRule?.id).toBe('rime_c_ch');
		expect(analyzeSinoVietToOnyomi('PHÁT').rimeRule?.id).toBe('rime_t');
		expect(analyzeSinoVietToOnyomi('TÂM').rimeRule?.id).toBe('rime_m_n');

		// Personal Notes & Search History helpers
		await savePersonalNote('vocab', 'vocab_custom_1', 'Ghi chú mẹo nhớ thử nghiệm');
		expect(await getPersonalNote('vocab', 'vocab_custom_1')).toBe('Ghi chú mẹo nhớ thử nghiệm');
		await recordSearchHistory('vocab', '勉強', 'Học tập');
		expect(await duroDb.searchHistory.count()).toBeGreaterThanOrEqual(4);

		// BYOD CSV Auto-Detection + Sino-Viet Auto-Enrichment + Round-Trip Export
		const sampleCsv = [
			'Từ vựng,Kana,Hán Việt,Nghĩa tiếng Việt,JLPT',
			'学校,がっこう,,Trường học,N5',
			'〜ながら,ながら,,Vừa làm A vừa làm B,N4',
			'"精, 魂",せい,"TINH",Tinh túy,N3'
		].join('\n');

		const report = parseByodCsvText(sampleCsv);
		expect(report.hasHeaderRow).toBe(true);
		expect(report.rows.length).toBe(3);
		expect(report.rows[0]?.sinoVi).toBe('HỌC HIỆU'); // Auto-enriched from Kanji map!
		expect(report.rows[1]?.targetType).toBe('grammar'); // Auto-detected grammar prefix 〜

		const importRes = await commitByodImport(report.rows, 'folder-reading-news');
		expect(importRes.importedCount).toBe(3);

		const importedCards = await duroDb.srsCards
			.where('folderIds')
			.equals('folder-reading-news')
			.toArray();
		const exportedCsv = serializeCardsToCsv(importedCards, true);
		const reparsed = parseByodCsvText(exportedCsv);
		expect(reparsed.rows.length).toBe(importedCards.length);

		const backupJson = await exportStudyBackupJson('folder-reading-news');
		const jsonRows = parseByodJsonText(backupJson);
		expect(jsonRows.length).toBe(importedCards.length);
	});

	it('migrates Dexie version(1) -> version(2) seamlessly: normalizes W3C numeric index keys and preserves parentFolderId for deleteStudyFolder (M-P0-09, M-P2-19)', async () => {
		const migDbName = `DuroV1ToV2UpgradeTest_${Date.now()}`;
		await Dexie.delete(migDbName);

		const nowIso = '2026-06-01T08:00:00.000Z';

		// 1. Create a legacy version(1) IndexedDB containing boolean `isBookmarked` and null `parentFolderId`/`syncedAt`
		const legacyV1 = new Dexie(migDbName);
		legacyV1.version(1).stores({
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
		await legacyV1.open();

		await legacyV1.table('readingProgress').bulkAdd([
			{
				id: 'rp-bookmarked',
				articleSlug: 'tokyo-sakura-2026',
				status: 'reading',
				isBookmarked: true,
				updatedAt: nowIso,
				syncedAt: null
			},
			{
				id: 'rp-unbookmarked',
				articleSlug: 'osaka-expo-2026',
				status: 'unread',
				isBookmarked: false,
				updatedAt: nowIso,
				syncedAt: null
			}
		]);

		await legacyV1.table('studyFolders').bulkAdd([
			{
				id: 'folder-v1-parent',
				name: 'Sổ tay Tầng 1',
				parentFolderId: null,
				icon: 'FolderHeart',
				colorTag: 'honey',
				tags: ['N3'],
				isSystemDefault: false,
				sortOrder: 1,
				createdAt: nowIso,
				updatedAt: nowIso,
				syncedAt: null,
				deletedAt: null,
				version: 1
			},
			{
				id: 'folder-v1-child',
				name: 'Sổ tay Tầng 2',
				parentFolderId: 'folder-v1-parent',
				icon: 'FolderHeart',
				colorTag: 'sky',
				tags: [],
				isSystemDefault: false,
				sortOrder: 2,
				createdAt: nowIso,
				updatedAt: nowIso,
				syncedAt: null,
				deletedAt: null,
				version: 1
			}
		]);

		await legacyV1.table('srsCards').add({
			id: 'card-v1-leech',
			userId: null,
			targetType: 'vocab',
			targetId: 'vocab_v1_todokeru',
			headword: '届ける',
			reading: 'とどける',
			meaningVi: 'Giao nộp, chuyển tới',
			jlptLevel: 'N4',
			folderIds: ['folder-v1-parent'],
			tags: ['N4'],
			dueAt: nowIso,
			stability: 5.2,
			difficulty: 6.1,
			elapsedDays: 3,
			scheduledDays: 5,
			learningSteps: 0,
			reps: 4,
			lapses: 3,
			state: 2,
			lastReviewAt: nowIso,
			lastModality: 'cloze_context',
			lastExampleSentenceIndex: 0,
			kanjiWriteMasteryScore: 0,
			aiUsageVerifiedCount: 0,
			totalWrongCount: 3,
			isLeech: true,
			leechFlaggedAt: nowIso,
			leechResolvedCount: 0,
			confusedWithIds: [],
			personalMnemonicVi: null,
			isSuspended: false,
			createdAt: nowIso,
			updatedAt: nowIso,
			syncedAt: null,
			deletedAt: null,
			version: 1
		});

		legacyV1.close();

		// 2. Open with DuroDatabase version(2) and verify backfilled W3C numeric/string index keys
		const upgraded = new DuroDatabase(migDbName);
		try {
			await upgraded.open();

			expect(await upgraded.readingProgress.where('isBookmarked').equals(1).count()).toBe(1);
			expect(
				await upgraded.srsCards
					.where('[suspendedNum+dueAt]')
					.between([0, ''], [0, '\uffff'])
					.count()
			).toBe(1);
			expect(await upgraded.srsCards.where('leechNum').equals(1).count()).toBe(1);
			expect(await upgraded.studyFolders.where('parentFolderKey').equals('').count()).toBe(1);
			expect(
				await upgraded.studyFolders.where('parentFolderId').equals('folder-v1-parent').count()
			).toBe(1);
		} finally {
			upgraded.close();
			await Dexie.delete(migDbName);
		}

		// 3. Verify deleteStudyFolder & 2-tier depth guards on primary duroDb (no SchemaError on parentFolderId)
		const rootFolder = await createStudyFolder({ name: 'Nhóm Gốc N2', parentFolderId: null });
		const childFolder = await createStudyFolder({
			name: 'Bài 1 N2',
			parentFolderId: rootFolder.id
		});
		await expect(
			createStudyFolder({ name: 'Tầng 3 Bị Chặn', parentFolderId: childFolder.id })
		).rejects.toThrow(/MAX_FOLDER_DEPTH_EXCEEDED/);
		await expect(
			updateStudyFolder(rootFolder.id, { parentFolderId: rootFolder.id })
		).rejects.toThrow(/FOLDER_CYCLE_DETECTED/);

		await deleteStudyFolder(rootFolder.id);
		const promotedChild = await duroDb.studyFolders.get(childFolder.id);
		expect(promotedChild?.parentFolderId).toBeNull();
		expect(promotedChild?.parentFolderKey).toBe('');
	});

	it('preserves 100% FSRS DSR parameters, 2-tier folder hierarchy, and personal notes across exportStudyBackupJson -> restoreFullStudyBackupJson (M-P0-10, M-P1-26)', async () => {
		const tier1 = await createStudyFolder({
			name: 'Sổ tay Kinh tế N2',
			description: 'Từ vựng tài chính',
			colorTag: 'emerald',
			tags: ['N2', 'Kinh tế']
		});
		const tier2 = await createStudyFolder({
			name: 'Thuế & Quyết toán',
			parentFolderId: tier1.id,
			colorTag: 'honey',
			tags: ['Kế toán']
		});

		const cardId = await saveItemToSrs({
			targetType: 'vocab',
			targetId: 'vocab_backup_seikyuu',
			headword: '請求',
			reading: 'せいきゅう',
			sinoVi: 'THỈNH CẦU',
			jlptLevel: 'N2',
			meaningVi: 'Yêu cầu thanh toán',
			folderId: tier2.id
		});

		await duroDb.srsCards.update(cardId, {
			stability: 18.4,
			difficulty: 4.65,
			reps: 7,
			lapses: 1,
			state: 2,
			dueAt: '2026-08-20T09:00:00.000Z',
			lastReviewAt: '2026-08-01T09:00:00.000Z',
			kanjiWriteMasteryScore: 86,
			aiUsageVerifiedCount: 3
		});
		await savePersonalNote(
			'vocab',
			'vocab_backup_seikyuu',
			'THỈNH (請) = lời nói (言) + màu xanh (青) → gửi hóa đơn thanh toán'
		);

		const backupJson = await exportStudyBackupJson();

		// Wipe everything in IndexedDB
		await clearAllStudyDataForTesting();
		expect(await duroDb.srsCards.count()).toBe(0);
		expect(await duroDb.studyFolders.count()).toBe(0);

		// Restore full backup atomically
		const restored = await restoreFullStudyBackupJson(backupJson);
		expect(restored).not.toBeNull();
		expect(restored!.restoredCards).toBe(1);
		expect(restored!.restoredFolders).toBeGreaterThanOrEqual(2);

		const restoredCard = await duroDb.srsCards.get(cardId);
		expect(restoredCard).toBeDefined();
		expect(restoredCard!.stability).toBeCloseTo(18.4, 5);
		expect(restoredCard!.difficulty).toBeCloseTo(4.65, 5);
		expect(restoredCard!.reps).toBe(7);
		expect(restoredCard!.lapses).toBe(1);
		expect(restoredCard!.state).toBe(2);
		expect(restoredCard!.kanjiWriteMasteryScore).toBe(86);
		expect(restoredCard!.aiUsageVerifiedCount).toBe(3);
		expect(restoredCard!.folderIds).toContain(tier2.id);

		const restoredTier2 = await duroDb.studyFolders.get(tier2.id);
		expect(restoredTier2?.parentFolderId).toBe(tier1.id);
		expect(await getPersonalNote('vocab', 'vocab_backup_seikyuu')).toContain(
			'gửi hóa đơn thanh toán'
		);

		// Reject tampered out-of-bounds FSRS numbers via Zod validation
		const corrupted = JSON.parse(backupJson) as { cards: Array<{ stability: number }> };
		corrupted.cards[0]!.stability = -999;
		await expect(restoreFullStudyBackupJson(JSON.stringify(corrupted))).rejects.toThrow();

		// Verify quote-aware detectDelimiter ignores ';' inside double quotes & homonym targetId deduplication
		const trickyCsv = [
			'学校,"Trường học; học đường; ngôi trường"',
			'かける,"Treo lên; đeo kính"',
			'かける,"Gọi điện thoại; tốn thời gian"'
		].join('\n');
		const trickyParsed = parseByodCsvText(trickyCsv);
		expect(trickyParsed.delimiter).toBe(',');
		expect(trickyParsed.rows.length).toBe(3);
		expect(trickyParsed.rows[0]?.meaningVi).toBe('Trường học; học đường; ngôi trường');
		expect(trickyParsed.rows[1]?.targetId).not.toBe(trickyParsed.rows[2]?.targetId);

		const homonymImport = await commitByodImport(trickyParsed.rows, tier2.id);
		expect(homonymImport.importedCount).toBe(3);
	});

	it('clamps Vacation Freeze shift to plannedDays (5d cap on +20d absence), prevents artificial Stability inflation, and protects/resets Streak accurately (M-P0-11)', async () => {
		const cardId = await saveItemToSrs({
			targetType: 'vocab',
			targetId: 'vocab_freeze_math',
			headword: '晴天',
			reading: 'せいてん',
			sinoVi: 'TÌNH THIÊN',
			meaningVi: 'Trời quang mây tạnh'
		});

		const t0 = new Date('2026-07-01T08:00:00.000Z');
		await submitSrsCardReview({
			cardId,
			grade: 4, // Easy -> moves directly into State.Review with multi-day stability
			modality: 'cloze_context',
			responseTimeMs: 2500,
			hintsUsedCount: 0,
			now: t0
		});

		const cardBeforeFreeze = (await duroDb.srsCards.get(cardId))!;
		expect(cardBeforeFreeze.state).toBe(2);
		const dueBeforeMs = new Date(cardBeforeFreeze.dueAt).getTime();

		// Baseline reference: normal review at original dueAt without any vacation freeze
		const normalNext = scheduleNextCardState(
			cardBeforeFreeze,
			3,
			new Date(dueBeforeMs),
			{ enableFuzz: false }
		);

		// Set streakDays = 6 studied on 2026-07-01, then activate 5-day Vacation Freeze
		await updateUserSettings({ streakDays: 6, lastStudyDateLocal: '2026-07-01' });
		await toggleVacationFreeze(true, 5, t0);

		// 1. Learner forgets to open app for +20 days -> unfreezing must clamp shift to 5 days max (NOT 20 days!)
		const tPlus20d = new Date(t0.getTime() + 20 * 86_400_000);
		await toggleVacationFreeze(false, 5, tPlus20d);

		const cardAfter20dUnfreeze = (await duroDb.srsCards.get(cardId))!;
		const shiftedDueDeltaDays =
			(new Date(cardAfter20dUnfreeze.dueAt).getTime() - dueBeforeMs) / 86_400_000;
		expect(shiftedDueDeltaDays).toBeCloseTo(5, 5);
		expect(cardAfter20dUnfreeze.pendingFreezeOffsetMs).toBe(5 * 86_400_000);

		// 2. Verify non-overdue card right after a 5-day freeze is NOT falsely marked fading_due and does NOT inflate Stability
		const tPlus5d = new Date(t0.getTime() + 5 * 86_400_000);
		expect(computeMasteryVisualState(cardAfter20dUnfreeze, false, tPlus5d)).not.toBe('fading_due');

		const shiftedDueDate = new Date(cardAfter20dUnfreeze.dueAt);
		const postFreezeNext = scheduleNextCardState(
			cardAfter20dUnfreeze,
			3,
			shiftedDueDate,
			{ enableFuzz: false }
		);
		// Post-freeze review at shifted due date must yield identical Stability to normal review at original due date!
		expect(postFreezeNext.card.stability).toBeCloseTo(normalNext.card.stability, 4);

		// Reviewing on the unfreeze grace day preserves and increments streak (6 -> 7) and clears pendingFreezeOffsetMs
		const postReview = await submitSrsCardReview({
			cardId,
			grade: 3,
			modality: 'cloze_context',
			responseTimeMs: 4000,
			hintsUsedCount: 0,
			now: tPlus20d
		});
		expect(postReview!.updatedCard.pendingFreezeOffsetMs).toBe(0);
		expect((await getUserSettings()).streakDays).toBe(7);

		// 3. Skipping 10 days WITHOUT Vacation Freeze resets streak back to 1
		const tSkippedNoFreeze = new Date(tPlus20d.getTime() + 10 * 86_400_000);
		await submitSrsCardReview({
			cardId,
			grade: 3,
			modality: 'cloze_context',
			responseTimeMs: 4000,
			hintsUsedCount: 0,
			now: tSkippedNoFreeze
		});
		expect((await getUserSettings()).streakDays).toBe(1);
	});

	it('accepts Onyomi/Kunyomi/Romaji on Kanji Cloze (青 -> 青, せい, あお, sei), blanks inflected okurigana ([探]{さが}しています), and rolls over new card slots (M-P1-22, M-P1-23)', async () => {
		const nowIso = '2026-06-15T08:00:00.000Z';
		const fsrsBase = createInitialFsrsFields(new Date(nowIso));

		const kanjiAoCard: SrsCard = {
			id: 'card-kanji-ao',
			userId: null,
			createdAt: nowIso,
			updatedAt: nowIso,
			syncedAt: null,
			deletedAt: null,
			version: 1,
			targetType: 'kanji',
			targetId: '青',
			headword: '青',
			reading: 'セイ・あお',
			sinoVi: 'THANH',
			meaningVi: 'Màu xanh, tuổi trẻ',
			jlptLevel: 'N5',
			exampleRuby: '[青年]{せいねん}は[青]{あお}いシャツを[着]{き}ている。',
			exampleVi: 'Chàng thanh niên mặc chiếc áo sơ mi màu xanh.',
			folderIds: ['folder-default-core'],
			tags: ['N5'],
			...fsrsBase,
			lastModality: null,
			lastExampleSentenceIndex: 0,
			kanjiWriteMasteryScore: 0,
			aiUsageVerifiedCount: 0,
			totalWrongCount: 0,
			isLeech: false,
			leechFlaggedAt: null,
			leechResolvedCount: 0,
			confusedWithIds: [],
			personalMnemonicVi: null,
			isSuspended: false
		};

		const aoCloze = buildClozePromptForCard(kanjiAoCard);
		expect(aoCloze.acceptedAnswers).toEqual(
			expect.arrayContaining(['青', 'せい', 'あお', 'sei'])
		);
		expect(aoCloze.promptRubyWithBlank).toContain('[ _____ ]');
		expect(aoCloze.promptRubyWithBlank).not.toContain('[[ _____ ]');

		const verbSagasuCard: SrsCard = {
			...kanjiAoCard,
			id: 'card-verb-sagasu',
			targetType: 'vocab',
			targetId: 'vocab_sagasu',
			headword: '探す',
			reading: 'さがす',
			sinoVi: 'THÁM',
			meaningVi: 'Tìm kiếm',
			exampleRuby: '[新]{あたら}しいアパートを[探]{さが}しています。',
			exampleVi: 'Tôi đang tìm căn hộ mới.'
		};

		const sagasuCloze = buildClozePromptForCard(verbSagasuCard);
		expect(sagasuCloze.promptRubyWithBlank).toBe('[新]{あたら}しいアパートを[ _____ ]。');
		expect(sagasuCloze.promptRubyWithBlank).not.toContain('探');
		expect(sagasuCloze.promptRubyWithBlank).not.toContain('さが');

		// Dynamic Slot Rollover: 0 due cards + 10 new cards with maxNewItemsPerDay = 5 -> allocates full 5 new cards (not capped at 2)
		const newPool: SrsCard[] = Array.from({ length: 10 }, (_, idx) => ({
			...kanjiAoCard,
			id: `card-new-${idx}`,
			targetId: `vocab_new_${idx}`,
			targetType: 'vocab',
			headword: `新語${idx}`,
			reading: `しんご${idx}`
		}));
		const settings = await updateUserSettings({
			maxNewItemsPerDay: 5,
			dailyCardTarget: 24,
			backlogRescueMode: 'retrievability_7d'
		});

		const rolloverPlan = composeDaily15MinSession({
			allCards: newPool,
			activeGhosts: [],
			settings,
			now: new Date(nowIso)
		});
		// Since overdueBacklogCount === 0 (<= safe daily threshold), backlogRescueMode auto-disables!
		expect(rolloverPlan.isBacklogRescueActive).toBe(false);
		expect(rolloverPlan.quotaBreakdown.newGraphCount).toBe(5);
	});

	it('clamps shifted last_review <= now during Vacation Freeze so elapsed_days never goes negative or produces NaN Stability (C5)', async () => {
		const day = 86_400_000;
		const t0 = new Date('2026-06-01T08:00:00.000Z');
		const cardId = await saveItemToSrs({
			targetType: 'vocab',
			targetId: 'vocab_freeze_nan_guard',
			headword: '精算',
			reading: 'せいさん',
			meaningVi: 'Quyết toán chi phí'
		});

		const firstReview = await submitSrsCardReview({
			cardId,
			grade: 3,
			modality: 'flashcard_jp_vi',
			responseTimeMs: 3200,
			hintsUsedCount: 0,
			now: t0
		});
		expect(firstReview).not.toBeNull();

		// Direct scheduler clamp test: pendingFreezeOffsetMs exceeds elapsed time since lastReviewAt
		const cardWithOversizedOffset: SrsCard = {
			...firstReview!.updatedCard,
			pendingFreezeOffsetMs: 5 * day
		};
		const tSoon = new Date(t0.getTime() + 60 * 60 * 1000); // +1 hour (< 5 days offset!)
		const scheduled = scheduleNextCardState(cardWithOversizedOffset, 3, tSoon);
		expect(Number.isFinite(scheduled.card.stability)).toBe(true);
		expect(scheduled.card.stability).toBeGreaterThan(0);
		expect(Number.isFinite(scheduled.card.difficulty)).toBe(true);
		expect(Number.isFinite(scheduled.card.elapsed_days)).toBe(true);
		expect(scheduled.card.elapsed_days).toBeGreaterThanOrEqual(0);

		// End-to-end freeze lifecycle: freeze starts Day 1, learner reviews mid-freeze on Day 3, unfreezes Day 4
		const tFreezeStart = new Date(t0.getTime() + 1 * day);
		await toggleVacationFreeze(true, 5, tFreezeStart);

		const tMidFreezeReview = new Date(t0.getTime() + 3 * day);
		await submitSrsCardReview({
			cardId,
			grade: 3,
			modality: 'flashcard_jp_vi',
			responseTimeMs: 3000,
			hintsUsedCount: 0,
			now: tMidFreezeReview
		});

		const tUnfreeze = new Date(t0.getTime() + 4 * day);
		await toggleVacationFreeze(false, 5, tUnfreeze);

		const afterUnfreeze = await duroDb.srsCards.get(cardId);
		// Only 1 day elapsed between Day 3 mid-freeze review and Day 4 unfreeze (NOT full 3 days!)
		expect(afterUnfreeze?.pendingFreezeOffsetMs).toBeLessThanOrEqual(1 * day);

		const postUnfreezeReview = await submitSrsCardReview({
			cardId,
			grade: 3,
			modality: 'flashcard_jp_vi',
			responseTimeMs: 2800,
			hintsUsedCount: 0,
			now: new Date(tUnfreeze.getTime() + 30 * 60 * 1000)
		});
		expect(Number.isFinite(postUnfreezeReview!.updatedCard.stability)).toBe(true);
		expect(postUnfreezeReview!.updatedCard.stability).toBeGreaterThan(0);
	});

	it('soft-deletes empty personal notes as tombstones and cures leeches cleanly when an itemNote already exists (no ConstraintError)', async () => {
		await saveItemToSrs({
			targetType: 'vocab',
			targetId: 'vocab_leech_note_collision',
			headword: '請求',
			reading: 'せいきゅう',
			meaningVi: 'Yêu cầu thanh toán'
		});

		for (let i = 1; i <= 3; i++) {
			await recordWrongAnswerGhost({
				targetType: 'vocab',
				targetId: 'vocab_leech_note_collision',
				headword: '請求',
				reading: 'せいきゅう',
				meaningVi: 'Yêu cầu thanh toán',
				promptContext: `Sai lần ${i}`,
				source: 'srs'
			});
		}
		const errEntry = await duroDb.errorBank
			.where('[targetType+targetId]')
			.equals(['vocab', 'vocab_leech_note_collision'])
			.first();
		expect(errEntry).toBeDefined();

		// Create an existing itemNote first
		await savePersonalNote('vocab', 'vocab_leech_note_collision', 'Ghi chú ban đầu');
		expect(await getPersonalNote('vocab', 'vocab_leech_note_collision')).toBe('Ghi chú ban đầu');

		// Curing leech with a new mnemonic must update existing itemNote without ConstraintError
		await completeLeechClinicCure({
			errorEntryId: errEntry!.id,
			personalMnemonicVi: 'Mẹo nhớ mới sau Leech Clinic'
		});
		expect(await getPersonalNote('vocab', 'vocab_leech_note_collision')).toBe(
			'Mẹo nhớ mới sau Leech Clinic'
		);

		// Clearing note text writes a soft-delete tombstone instead of hard-deleting
		await savePersonalNote('vocab', 'vocab_leech_note_collision', '   ');
		expect(await getPersonalNote('vocab', 'vocab_leech_note_collision')).toBe('');
		const rawNote = await duroDb.itemNotes
			.where('[targetType+targetId]')
			.equals(['vocab', 'vocab_leech_note_collision'])
			.first();
		expect(rawNote).toBeDefined();
		expect(rawNote?.deletedAt).toBeTruthy();
		expect(rawNote?.activeNum).toBe(0);
	});
});
