import { browser } from '$app/environment';
import { liveQuery, type Table } from 'dexie';
import { createSubscriber } from 'svelte/reactivity';
import { duroDb, recordWrongAnswerGhost } from '$db/duro-db';
import { nowIsoString } from '$components/reading/reading-data';
import type { JlptExam, JlptQuestion } from '$types/contracts';
import {
	evaluateJlptAttempt,
	extractHiraganaReading,
	flattenExamQuestions,
	stripRubyNotation,
	type EvaluatedExamResult,
	type EvaluatedSectionResult
} from './jlpt-data';

export type ExamListingStatus = 'unstarted' | 'in_progress' | 'passed' | 'failed';

export interface JlptAttemptRecord {
	id: string;
	userId: string | null;
	examId: string;
	jlptLevel: string;
	status: 'in_progress' | 'completed';
	remainingSeconds: number;
	answersMap: Record<string, string>;
	flaggedQuestionIds: string[];
	currentQuestionId: string;
	isPaused: boolean;
	totalScore?: number;
	isPassed?: boolean;
	hasParalysisFailure?: boolean;
	sectionScores: Record<string, number> | EvaluatedSectionResult[];
	ghostPushedCount?: number;
	createdAt: string;
	updatedAt: string;
	syncedAt: string | null;
	deletedAt: string | null;
	version: number;
}

export interface ExamAttemptSummary {
	examId: string;
	listingStatus: ExamListingStatus;
	bestScore: number | null;
	bestPassed: boolean;
	completedCount: number;
	inProgressAttempt: JlptAttemptRecord | null;
	latestCompletedAttempt: JlptAttemptRecord | null;
}

function getAttemptsTable(): Table<JlptAttemptRecord, string> {
	return duroDb.jlptExamAttempts as unknown as Table<JlptAttemptRecord, string>;
}

function normalizeAttemptRecord(raw: JlptAttemptRecord): JlptAttemptRecord {
	return {
		...raw,
		answersMap: raw.answersMap && typeof raw.answersMap === 'object' ? raw.answersMap : {},
		flaggedQuestionIds: Array.isArray(raw.flaggedQuestionIds) ? raw.flaggedQuestionIds : [],
		currentQuestionId: typeof raw.currentQuestionId === 'string' ? raw.currentQuestionId : '',
		isPaused: Boolean(raw.isPaused),
		remainingSeconds:
			typeof raw.remainingSeconds === 'number' && raw.remainingSeconds >= 0
				? raw.remainingSeconds
				: 0,
		sectionScores: raw.sectionScores ?? {}
	};
}

function computeTotalScoreFromRecord(rec: JlptAttemptRecord): number {
	if (typeof rec.totalScore === 'number') return rec.totalScore;
	if (Array.isArray(rec.sectionScores)) {
		return rec.sectionScores.reduce((sum, s) => sum + (typeof s.score === 'number' ? s.score : 0), 0);
	}
	if (rec.sectionScores && typeof rec.sectionScores === 'object') {
		return Object.values(rec.sectionScores).reduce(
			(sum, val) => sum + (typeof val === 'number' ? val : 0),
			0
		);
	}
	return 0;
}

/**
 * Svelte 5 Reactive Subscription tổng hợp trạng thái làm bài & điểm cao nhất theo từng `examId`
 * trực tiếp từ bảng `duroDb.jlptExamAttempts`.
 */
export function createExamAttemptsSummaryLive(getExams: () => JlptExam[]): {
	readonly current: Record<string, ExamAttemptSummary>;
	readonly isLoading: boolean;
} {
	let summaryMap = $state.raw<Record<string, ExamAttemptSummary>>({});
	let loading = $state(browser);
	const examsSnapshot = $derived(getExams());

	const subscribe = createSubscriber((update) => {
		if (!browser) return () => {};
		const examsById: Record<string, JlptExam> = {};
		for (const ex of examsSnapshot) {
			examsById[ex.id] = ex;
		}

		const table = getAttemptsTable();
		const sub = liveQuery(async () => {
			const rows = await table.toArray();
			const grouped: Record<string, JlptAttemptRecord[]> = {};
			for (const raw of rows) {
				if (!raw || !raw.examId || raw.deletedAt) continue;
				const norm = normalizeAttemptRecord(raw);
				const arr = grouped[norm.examId] ?? [];
				arr.push(norm);
				grouped[norm.examId] = arr;
			}

			const out: Record<string, ExamAttemptSummary> = {};
			for (const [examId, list] of Object.entries(grouped)) {
				list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
				const inProg = list.find((a) => a.status === 'in_progress') ?? null;
				const completed = list.filter((a) => a.status === 'completed');
				const examDef = examsById[examId];

				let bestScore: number | null = null;
				let bestPassed = false;

				for (const comp of completed) {
					const score = examDef
						? evaluateJlptAttempt(examDef, comp.answersMap).totalScore
						: computeTotalScoreFromRecord(comp);
					const passed =
						typeof comp.isPassed === 'boolean'
							? comp.isPassed
							: examDef
								? evaluateJlptAttempt(examDef, comp.answersMap).isPassed
								: score >= 90;

					if (bestScore === null || score > bestScore) {
						bestScore = score;
					}
					if (passed) bestPassed = true;
				}

				const latestCompleted = completed[0] ?? null;
				let listingStatus: ExamListingStatus = 'unstarted';
				if (inProg) {
					listingStatus = 'in_progress';
				} else if (latestCompleted) {
					const latestPassed =
						typeof latestCompleted.isPassed === 'boolean'
							? latestCompleted.isPassed
							: bestPassed;
					listingStatus = latestPassed ? 'passed' : 'failed';
				}

				out[examId] = {
					examId,
					listingStatus,
					bestScore,
					bestPassed,
					completedCount: completed.length,
					inProgressAttempt: inProg,
					latestCompletedAttempt: latestCompleted
				};
			}

			return out;
		}).subscribe({
			next: (res) => {
				summaryMap = res;
				loading = false;
				update();
			},
			error: () => {
				loading = false;
				update();
			}
		});

		return () => sub.unsubscribe();
	});

	return {
		get current() {
			subscribe();
			void examsSnapshot;
			return summaryMap;
		},
		get isLoading() {
			subscribe();
			return loading;
		}
	};
}

function makeUuid(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return crypto.randomUUID();
	}
	return `attempt-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Khôi phục phiên đang làm dở (`in_progress`) từ `duroDb.jlptExamAttempts` khi F5 tải lại trang,
 * hoặc khởi tạo phiên thi mới nếu chưa có.
 */
export async function loadOrCreateExamAttempt(
	exam: JlptExam,
	preferReviewCompleted = false
): Promise<{ attempt: JlptAttemptRecord; restoredFromInProgress: boolean }> {
	const firstQ = flattenExamQuestions(exam)[0]?.question.id ?? '';
	const nowIso = nowIsoString();

	if (!browser) {
		return {
			attempt: {
				id: `ssr-${exam.id}`,
				userId: null,
				examId: exam.id,
				jlptLevel: exam.level,
				status: 'in_progress',
				remainingSeconds: exam.durationMinutes * 60,
				answersMap: {},
				flaggedQuestionIds: [],
				currentQuestionId: firstQ,
				isPaused: false,
				sectionScores: {},
				createdAt: nowIso,
				updatedAt: nowIso,
				syncedAt: null,
				deletedAt: null,
				version: 1
			},
			restoredFromInProgress: false
		};
	}

	const table = getAttemptsTable();
	let matching: JlptAttemptRecord[] = [];
	try {
		matching = await table.where('examId').equals(exam.id).toArray();
	} catch {
		const all = await table.toArray();
		matching = all.filter((r) => r.examId === exam.id);
	}

	const activeList = matching
		.filter((r) => !r.deletedAt)
		.map(normalizeAttemptRecord)
		.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

	const existingInProgress = activeList.find((r) => r.status === 'in_progress');
	const latestCompleted = activeList.find((r) => r.status === 'completed');

	if (preferReviewCompleted && latestCompleted) {
		return { attempt: latestCompleted, restoredFromInProgress: false };
	}

	if (existingInProgress) {
		return {
			attempt: {
				...existingInProgress,
				currentQuestionId: existingInProgress.currentQuestionId || firstQ
			},
			restoredFromInProgress: true
		};
	}

	const fresh: JlptAttemptRecord = {
		id: makeUuid(),
		userId: null,
		examId: exam.id,
		jlptLevel: exam.level,
		status: 'in_progress',
		remainingSeconds: exam.durationMinutes * 60,
		answersMap: {},
		flaggedQuestionIds: [],
		currentQuestionId: firstQ,
		isPaused: false,
		sectionScores: {},
		createdAt: nowIso,
		updatedAt: nowIso,
		syncedAt: null,
		deletedAt: null,
		version: 1
	};

	await table.put(fresh);
	return { attempt: fresh, restoredFromInProgress: false };
}

/**
 * Tạo một lượt thi lại (`Retake`) hoàn toàn mới trên cùng đề thi (vẫn giữ lịch sử điểm cao nhất cũ).
 */
export async function startFreshExamAttempt(exam: JlptExam): Promise<JlptAttemptRecord> {
	const firstQ = flattenExamQuestions(exam)[0]?.question.id ?? '';
	const nowIso = nowIsoString();
	const fresh: JlptAttemptRecord = {
		id: makeUuid(),
		userId: null,
		examId: exam.id,
		jlptLevel: exam.level,
		status: 'in_progress',
		remainingSeconds: exam.durationMinutes * 60,
		answersMap: {},
		flaggedQuestionIds: [],
		currentQuestionId: firstQ,
		isPaused: false,
		sectionScores: {},
		createdAt: nowIso,
		updatedAt: nowIso,
		syncedAt: null,
		deletedAt: null,
		version: 1
	};

	if (browser) {
		const table = getAttemptsTable();
		await table.put(fresh);
	}
	return fresh;
}

/**
 * Auto-save tức thì đáp án đang chọn, cờ "Xem lại", câu hiện tại và số giây còn lại vào `duroDb.jlptExamAttempts`.
 */
export async function autoSaveJlptAttemptNow(
	attempt: JlptAttemptRecord
): Promise<JlptAttemptRecord> {
	const nowIso = nowIsoString();
	const next: JlptAttemptRecord = {
		...attempt,
		updatedAt: nowIso,
		syncedAt: null,
		version: (attempt.version ?? 1) + 1
	};
	if (browser) {
		const table = getAttemptsTable();
		await table.put(next);
	}
	return next;
}

function buildGhostTargetFromQuestion(exam: JlptExam, q: JlptQuestion) {
	const correctOpt = q.options.find((o) => o.id === q.correctOptionId);
	const correctPlain = correctOpt ? stripRubyNotation(correctOpt.textRuby) : q.correctOptionId;
	const correctReading = correctOpt
		? extractHiraganaReading(correctOpt.textRuby)
		: correctPlain;
	const relatedId = q.relatedEntryIds?.[0];

	let targetType: 'vocab' | 'kanji' | 'grammar' =
		q.skillType === 'bunpou' ? 'grammar' : 'vocab';
	if (relatedId?.startsWith('grammar:')) targetType = 'grammar';
	else if (relatedId?.startsWith('kanji:')) targetType = 'kanji';

	const targetId = relatedId ?? `jlpt:${exam.id}:${q.id}`;
	return {
		targetType,
		targetId,
		headword: correctPlain,
		reading: correctReading,
		meaningVi: q.explanationVi,
		promptContext: `[${exam.level} · Câu ${q.number}] ${stripRubyNotation(q.promptRuby)}`
	};
}

/**
 * Nộp bài thi thử JLPT CBT:
 * 1. Tính tổng điểm & kiểm tra điểm liệt từng phần (`minPassScore`)
 * 2. Lưu trạng thái `completed` vào `duroDb.jlptExamAttempts`
 * 3. Tự động đẩy toàn bộ câu làm sai / bỏ trống vào `recordWrongAnswerGhost` (`GhostReviews` + `ErrorBank`)
 */
export async function submitExamAttemptAndRecordGhosts(
	exam: JlptExam,
	attempt: JlptAttemptRecord
): Promise<{
	completedAttempt: JlptAttemptRecord;
	evaluation: EvaluatedExamResult;
	ghostPushedCount: number;
}> {
	const evaluation = evaluateJlptAttempt(exam, attempt.answersMap);
	const sectionScoresMap: Record<string, number> = {};
	for (const secRes of evaluation.sectionResults) {
		sectionScoresMap[secRes.sectionId] = secRes.score;
	}

	let ghostPushedCount = 0;
	const allQuestions = flattenExamQuestions(exam);

	if (browser) {
		for (const item of allQuestions) {
			const q = item.question;
			const picked = attempt.answersMap[q.id];
			if (picked !== q.correctOptionId) {
				try {
					const ghostPayload = buildGhostTargetFromQuestion(exam, q);
					await recordWrongAnswerGhost({
						...ghostPayload,
						source: 'jlpt_mock'
					});
					ghostPushedCount += 1;
				} catch {
					// Continue even if individual ghost write hits cap
				}
			}
		}
	}

	const nowIso = nowIsoString();
	const completedAttempt: JlptAttemptRecord = {
		...attempt,
		status: 'completed',
		isPaused: false,
		totalScore: evaluation.totalScore,
		isPassed: evaluation.isPassed,
		hasParalysisFailure: evaluation.hasParalysisFailure,
		sectionScores: sectionScoresMap,
		ghostPushedCount,
		updatedAt: nowIso,
		syncedAt: null,
		version: (attempt.version ?? 1) + 1
	};

	if (browser) {
		const table = getAttemptsTable();
		await table.put(completedAttempt);
	}

	return {
		completedAttempt,
		evaluation,
		ghostPushedCount
	};
}
