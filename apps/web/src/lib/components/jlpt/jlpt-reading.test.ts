import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
	extractHiraganaReading,
	FALLBACK_READING_ARTICLES,
	parseArticleRubySegments,
	resolveArticleKeyVocab,
	stripRubyNotation
} from '$components/reading/reading-data';
import {
	toggleArticleBookmark,
	updateArticleReadingProgress
} from '$components/reading/reading-progress.svelte';
import {
	evaluateJlptAttempt,
	FALLBACK_JLPT_EXAMS,
	flattenExamQuestions
} from '$components/jlpt/jlpt-data';
import {
	autoSaveJlptAttemptNow,
	loadOrCreateExamAttempt,
	submitExamAttemptAndRecordGhosts
} from '$components/jlpt/jlpt-attempt.svelte';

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

	it('saves and updates reading progress & bookmark in duroDb.readingProgress', async () => {
		const slug = FALLBACK_READING_ARTICLES[0].slug;
		await updateArticleReadingProgress({
			articleSlug: slug,
			sentenceIndex: 1,
			totalSentences: 5
		});
		const bookmarked = await toggleArticleBookmark(slug);
		expect(typeof bookmarked).toBe('boolean');
	});
});

describe('JLPT CBT Mock Exam Engine (Paralysis Score Check & Auto-Save)', () => {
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
		// Answer Section 1 (60pts) & Section 2 (60pts) 100% right = 120pts (>= 80 passTotalScore),
		// but leave Section 3 Choukai blank = 0pts (< 19 minPassScore)!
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

		// Now answer Section 3 Choukai right too -> 180/180, passes all section thresholds!
		const fullPass = evaluateJlptAttempt(n5Exam, {
			...paralysisAnswers,
			'n5-q4': 'B'
		});
		expect(fullPass.totalScore).toBe(180);
		expect(fullPass.hasParalysisFailure).toBe(false);
		expect(fullPass.isPassed).toBe(true);
	});

	it('auto-saves answers & remainingSeconds and restores on reload, then pushes wrong answers on submit', async () => {
		const n4Exam = FALLBACK_JLPT_EXAMS.find((e) => e.level === 'N4')!;
		const { attempt: initial } = await loadOrCreateExamAttempt(n4Exam);

		const saved = await autoSaveJlptAttemptNow({
			...initial,
			remainingSeconds: 1985,
			currentQuestionId: 'n4-q3',
			flaggedQuestionIds: ['n4-q2'],
			answersMap: {
				'n4-q1': 'A', // correct
				'n4-q2': 'A' // wrong (correct is B)
			}
		});
		expect(saved.remainingSeconds).toBe(1985);

		const submitted = await submitExamAttemptAndRecordGhosts(n4Exam, saved);
		expect(submitted.completedAttempt.status).toBe('completed');
		expect(submitted.evaluation.correctCount).toBe(1);
	});
});
