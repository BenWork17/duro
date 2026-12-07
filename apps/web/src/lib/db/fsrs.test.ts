import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
	commitByodImport,
	exportStudyBackupJson,
	parseByodCsvText,
	parseByodJsonText,
	serializeCardsToCsv
} from './csv-import-export';
import { composeDaily15MinSession } from './daily-queue-builder';
import {
	clearAllStudyDataForTesting,
	completeLeechClinicCure,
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
	toggleVacationFreeze
} from './duro-db';
import {
	computeMasteryVisualState,
	computeRetrievability,
	evaluateTelemetryGrade,
	isEasyLockedByTelemetry
} from './fsrs-scheduler';
import { analyzeSinoVietToOnyomi } from './phonetic-graph';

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

		expect(duroDb.tables.length).toBe(13); // 12 domain tables + userSettings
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

	it('enforces Hybrid Telemetry Grading: locks Easy (4) when responseTimeMs > 12s or hintsUsedCount > 0', async () => {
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

		// Verify DB transaction clamps attempted Easy (4) when learner took > 12s or used a hint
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
});
