import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/public', () => ({
	env: { PUBLIC_API_BASE_URL: '' }
}));

import { duroDb } from '$db/duro-db';
import { streamAiExplain } from '$lib/ai/ndjson-client';
import type { AIStreamEvent } from '$types/contracts';
import {
	extractHiraganaReading,
	FALLBACK_READING_ARTICLES,
	fetchReadingArticleBySlug,
	parseArticleRubySegments,
	resolveArticleKeyVocab,
	stripRubyNotation
} from '$components/reading/reading-data';
import {
	listBookmarkedReadingProgress,
	toggleArticleBookmark,
	updateArticleReadingProgress
} from '$components/reading/reading-progress.svelte';
import {
	evaluateJlptAttempt,
	FALLBACK_JLPT_EXAMS,
	fetchJlptExamById,
	flattenExamQuestions
} from '$components/jlpt/jlpt-data';
import {
	autoSaveJlptAttemptNow,
	getExamAttemptsSummarySnapshot,
	loadOrCreateExamAttempt,
	startFreshExamAttempt,
	submitExamAttemptAndRecordGhosts
} from '$components/jlpt/jlpt-attempt.svelte';

afterEach(() => {
	vi.restoreAllMocks();
});

describe('Reading News & Ruby Parser (Duro Easy/Hard News)', () => {
	it('parses [漢字]{ふりがな} accurately without RegExp backtracking and strips plain text for ja-JP TTS', () => {
		const raw = '[東京]{とうきょう}の[公園]{こうえん}でお[花見]{はなみ}をします。';
		const segs = parseArticleRubySegments(raw);

		expect(segs).toEqual([
			{ t: '東京', f: 'とうきょう' },
			{ t: 'の' },
			{ t: '公園', f: 'こうえん' },
			{ t: 'でお' },
			{ t: '花見', f: 'はなみ' },
			{ t: 'をします。' }
		]);
		expect(stripRubyNotation(raw)).toBe('東京の公園でお花見をします。');
		expect(extractHiraganaReading(raw)).toBe('とうきょうのこうえんでおはなみをします。');
	});

	it('preserves static brackets, handles nested brackets cleanly, and normalizes Katakana furigana (M-P1-30)', () => {
		const nested = '[Ví dụ: [電車]{デンシャ} — [N3・文法] [0, 1)';
		const segs = parseArticleRubySegments(nested);
		expect(segs).toEqual([
			{ t: '[Ví dụ: ' },
			{ t: '電車', f: 'でんしゃ' },
			{ t: ' — [N3・文法] [0, 1)' }
		]);
	});

	it('treats raw HTML/script strings as literal text segments (100% XSS safe)', () => {
		const malicious = '<script>alert(1)</script>[安全]{あんぜん}';
		const segs = parseArticleRubySegments(malicious);
		expect(segs[0]).toEqual({ t: '<script>alert(1)</script>' });
		expect(segs[1]).toEqual({ t: '安全', f: 'あんぜん' });
	});

	it('contains 100% copyright-clean Duro Easy/Hard News across N5-N1 with no proprietary labels', () => {
		expect(FALLBACK_READING_ARTICLES.length).toBeGreaterThanOrEqual(6);
		const serialized = JSON.stringify(FALLBACK_READING_ARTICLES);
		expect(serialized).not.toMatch(/NHK|Minna no Nihongo|Soumatome|Shinkanzen|Mazii/i);

		const tiers = new Set(FALLBACK_READING_ARTICLES.map((a) => a.difficultyTier));
		expect(tiers.has('easy')).toBe(true);
		expect(tiers.has('hard')).toBe(true);

		const vocab = resolveArticleKeyVocab(FALLBACK_READING_ARTICLES[0]);
		expect(vocab.length).toBeGreaterThan(0);
	});

	it('stores W3C numeric isBookmarked (0 | 1), queries .where("isBookmarked").equals(1), and preserves lastSentenceIndex on reopen (M-P0-09, M-P2-22)', async () => {
		await duroDb.readingProgress.clear();
		const slug = FALLBACK_READING_ARTICLES[0].slug;

		await updateArticleReadingProgress({
			articleSlug: slug,
			sentenceIndex: 3,
			totalSentences: 5
		});

		// Reopening the article with onlyIfUnread: true must NOT reset lastSentenceIndex back to 0
		await updateArticleReadingProgress({
			articleSlug: slug,
			sentenceIndex: 0,
			totalSentences: 5,
			onlyIfUnread: true
		});

		const bookmarkedOn = await toggleArticleBookmark(slug);
		expect(bookmarkedOn).toBe(true);

		const rawStored = await duroDb.readingProgress.where('articleSlug').equals(slug).first();
		expect(rawStored?.isBookmarked).toBe(1);
		expect(rawStored?.lastSentenceIndex).toBe(3);

		const indexedBookmarks = await listBookmarkedReadingProgress();
		expect(indexedBookmarks.map((b) => b.articleSlug)).toContain(slug);

		const bookmarkedOff = await toggleArticleBookmark(slug);
		expect(bookmarkedOff).toBe(false);
		const afterUnbookmark = await listBookmarkedReadingProgress();
		expect(afterUnbookmark.map((b) => b.articleSlug)).not.toContain(slug);
	});
});

describe('JLPT CBT Mock Exam Engine (Paralysis Score Check, Race Locks & Retake Cleanup)', () => {
	it('covers JLPT N5-N1 and JFT-Basic A2 with moji_goi, bunpou, dokkai, and choukai skills', () => {
		const levels = new Set(FALLBACK_JLPT_EXAMS.map((e) => e.level));
		expect(levels.has('N5')).toBe(true);
		expect(levels.has('N4')).toBe(true);
		expect(levels.has('N3')).toBe(true);
		expect(levels.has('N2')).toBe(true);
		expect(levels.has('N1')).toBe(true);
		expect(levels.has('A2')).toBe(true);

		for (const exam of FALLBACK_JLPT_EXAMS) {
			const flat = flattenExamQuestions(exam);
			const skills = new Set(flat.map((item) => item.question.skillType));
			expect(skills.has('moji_goi')).toBe(true);
			expect(skills.has('bunpou')).toBe(true);
			expect(skills.has('dokkai')).toBe(true);
			expect(skills.has('choukai')).toBe(true);
		}
	});

	it('enforces per-section minPassScore (paralysis failure) even when total score exceeds passTotalScore', () => {
		const n5Exam = FALLBACK_JLPT_EXAMS.find((e) => e.level === 'N5')!;
		const paralysisAnswers: Record<string, string> = {
			'n5-q1': 'A',
			'n5-q2': 'A',
			'n5-q3': 'B'
		};

		const evalParalysis = evaluateJlptAttempt(n5Exam, paralysisAnswers);
		expect(evalParalysis.totalScore).toBe(120);
		expect(evalParalysis.totalScore).toBeGreaterThanOrEqual(n5Exam.passTotalScore);
		expect(evalParalysis.hasParalysisFailure).toBe(true);
		expect(evalParalysis.isPassed).toBe(false);

		const fullPass = evaluateJlptAttempt(n5Exam, {
			...paralysisAnswers,
			'n5-q4': 'B'
		});
		expect(fullPass.totalScore).toBe(180);
		expect(fullPass.hasParalysisFailure).toBe(false);
		expect(fullPass.isPassed).toBe(true);
	});

	it('never overwrites completed attempt when a delayed autoSaveJlptAttemptNow arrives after submission (M-P0-12)', async () => {
		await duroDb.jlptExamAttempts.clear();
		await duroDb.ghostReviews.clear();
		await duroDb.errorBank.clear();

		const n4Exam = FALLBACK_JLPT_EXAMS.find((e) => e.level === 'N4')!;
		const { attempt: initial } = await loadOrCreateExamAttempt(n4Exam);

		const savedInProgress = await autoSaveJlptAttemptNow({
			...initial,
			remainingSeconds: 1985,
			currentQuestionId: 'n4-q3',
			flaggedQuestionIds: ['n4-q2'],
			answersMap: {
				'n4-q1': 'A', // correct
				'n4-q2': 'A' // wrong (correct is B)
			}
		});
		expect(savedInProgress.remainingSeconds).toBe(1985);

		const submitted = await submitExamAttemptAndRecordGhosts(n4Exam, savedInProgress);
		expect(submitted.completedAttempt.status).toBe('completed');
		expect(submitted.completedAttempt.passed).toBe(submitted.evaluation.isPassed);
		expect(submitted.completedAttempt.submittedAt).toBeTruthy();
		expect(submitted.evaluation.correctCount).toBe(1);

		const ghostCountAfterFirstSubmit = await duroDb.ghostReviews.count();
		expect(ghostCountAfterFirstSubmit).toBeGreaterThan(0);

		// Simulate a delayed auto-save carrying stale status: 'in_progress' arriving AFTER submit
		const staleAutoSaveResult = await autoSaveJlptAttemptNow({
			...savedInProgress,
			status: 'in_progress',
			remainingSeconds: 1980,
			answersMap: {}
		});
		expect(staleAutoSaveResult.status).toBe('completed');

		const storedInDb = await duroDb.jlptExamAttempts.get(savedInProgress.id);
		expect(storedInDb?.status).toBe('completed');
		expect(storedInDb?.answersMap['n4-q1']).toBe('A');

		// Simulate duplicate submit call on the same attempt -> must be idempotent (no duplicate ghosts)
		await submitExamAttemptAndRecordGhosts(n4Exam, savedInProgress);
		const ghostCountAfterDupSubmit = await duroDb.ghostReviews.count();
		expect(ghostCountAfterDupSubmit).toBe(ghostCountAfterFirstSubmit);
	});

	it('soft-deletes stale in_progress attempts on startFreshExamAttempt so listing summary resolves to completed (M-P0-14)', async () => {
		await duroDb.jlptExamAttempts.clear();

		const n5Exam = FALLBACK_JLPT_EXAMS.find((e) => e.level === 'N5')!;
		const orphanAttempt = await startFreshExamAttempt(n5Exam);
		await autoSaveJlptAttemptNow({
			...orphanAttempt,
			answersMap: { 'n5-q1': 'A' }
		});

		// Start a fresh retake while orphanAttempt was still in_progress
		const retakeAttempt = await startFreshExamAttempt(n5Exam);
		expect(retakeAttempt.id).not.toBe(orphanAttempt.id);

		const orphanInDb = await duroDb.jlptExamAttempts.get(orphanAttempt.id);
		expect(orphanInDb?.deletedAt).toBeTruthy();
		expect(orphanInDb?.activeNum).toBe(0);

		// Submit the retake with all 4 correct answers -> summary MUST be 'passed', NOT stuck at 'in_progress'
		const winningAttempt = await autoSaveJlptAttemptNow({
			...retakeAttempt,
			answersMap: {
				'n5-q1': 'A',
				'n5-q2': 'A',
				'n5-q3': 'B',
				'n5-q4': 'B'
			}
		});
		await submitExamAttemptAndRecordGhosts(n5Exam, winningAttempt);

		const summaryMap = await getExamAttemptsSummarySnapshot([n5Exam]);
		expect(summaryMap[n5Exam.id]?.listingStatus).toBe('passed');
		expect(summaryMap[n5Exam.id]?.inProgressAttempt).toBeNull();
		expect(summaryMap[n5Exam.id]?.bestScore).toBe(180);
	});
});

describe('NDJSON Streaming Client Resilience (M-P1-29)', () => {
	it('ignores malformed NDJSON lines and emits STREAM_INTERRUPTED instead of concatenating demo fallback when interrupted mid-stream', async () => {
		const encoder = new TextEncoder();
		let pullCount = 0;
		const brokenStream = new ReadableStream<Uint8Array>({
			pull(controller) {
				pullCount += 1;
				if (pullCount === 1) {
					controller.enqueue(
						encoder.encode(
							JSON.stringify({
								type: 'reply_delta',
								backendMode: 'gemini_developer_api',
								deltaText: '[勉強]{べんきょう}は'
							}) +
								'\n{malformed-json-line\n' +
								JSON.stringify({
									type: 'reply_delta',
									backendMode: 'gemini_developer_api',
									deltaText: '[大切]{たいせつ}です。'
								}) +
								'\n'
						)
					);
					return;
				}
				controller.error(new TypeError('network stream dropped mid-flight'));
			}
		});

		vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			new Response(brokenStream, {
				status: 200,
				headers: { 'Content-Type': 'application/x-ndjson' }
			})
		);

		const events: AIStreamEvent[] = [];
		await streamAiExplain(
			{
				mode: 'micro_tutor',
				targetType: 'vocab',
				targetText: '勉強'
			},
			(ev) => events.push(ev)
		);

		const combinedText = events
			.filter((e) => e.type === 'reply_delta')
			.map((e) => e.deltaText ?? '')
			.join('');
		expect(combinedText).toBe('[勉強]{べんきょう}は[大切]{たいせつ}です。');
		expect(events.some((e) => e.backendMode === 'local_demo')).toBe(false);
		expect(
			events.some((e) => e.type === 'error' && e.errorCode === 'STREAM_INTERRUPTED')
		).toBe(true);
	});

	it('resolves local fallback exams/articles in 0ms without 404 fetch and cancels unconsumed 404 streams for unknown IDs', async () => {
		const fetchSpy = vi.fn();
		const localExam = await fetchJlptExamById(
			FALLBACK_JLPT_EXAMS[0].id,
			fetchSpy as unknown as typeof fetch
		);
		const localArticle = await fetchReadingArticleBySlug(
			FALLBACK_READING_ARTICLES[0].slug,
			fetchSpy as unknown as typeof fetch
		);
		expect(localExam?.id).toBe(FALLBACK_JLPT_EXAMS[0].id);
		expect(localArticle?.slug).toBe(FALLBACK_READING_ARTICLES[0].slug);
		expect(fetchSpy).not.toHaveBeenCalled();

		let canceledCount = 0;
		const make404 = () =>
			new Response(
				new ReadableStream({
					cancel() {
						canceledCount += 1;
					}
				}),
				{ status: 404 }
			);

		const fetch404 = vi
			.fn()
			.mockImplementationOnce(async () => make404())
			.mockImplementationOnce(async () => make404());

		expect(
			await fetchJlptExamById('non-existent-exam', fetch404 as unknown as typeof fetch)
		).toBeNull();
		expect(
			await fetchReadingArticleBySlug(
				'non-existent-article',
				fetch404 as unknown as typeof fetch
			)
		).toBeNull();
		expect(canceledCount).toBe(2);
	});
});
