import { browser } from '$app/environment';
import { liveQuery, type Table } from 'dexie';
import { createSubscriber } from 'svelte/reactivity';
import { duroDb, hasIndexedDb, recordWrongAnswerGhost } from '$db/duro-db';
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
	examTitleVi?: string;
	jlptLevel: string;
	status: 'in_progress' | 'completed';
	remainingSeconds: number;
	answersMap: Record<string, string>;
	flaggedQuestionIds: string[];
	currentQuestionId: string;
	isPaused: boolean;
	totalScore?: number;
	maxScore?: number;
	passed?: boolean;
	isPassed?: boolean;
	hasParalysisFailure?: boolean;
	sectionScores: Record<string, number> | EvaluatedSectionResult[];
	ghostPushedCount?: number;
	submittedAt?: string | null;
	createdAt: string;
	updatedAt: string;
	syncedAt: string | null;
	deletedAt: string | null;
	version: number;
	activeNum?: 0 | 1;
	syncPending?: 0 | 1;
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
	const resolvedPassed =
		typeof raw.isPassed === 'boolean'
			? raw.isPassed
			: typeof raw.passed === 'boolean'
				? raw.passed
				: undefined;
	return {
		...raw,
		passed: resolvedPassed,
		isPassed: resolvedPassed,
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
 * Tổng hợp snapshot trạng thái làm bài & điểm cao nhất theo từng `examId` từ `duroDb.jlptExamAttempts`.
 */
export async function getExamAttemptsSummarySnapshot(
	exams: JlptExam[]
): Promise<Record<string, ExamAttemptSummary>> {
	if (!hasIndexedDb()) return {};
	const examsById: Record<string, JlptExam> = {};
	for (const ex of exams) {
		examsById[ex.id] = ex;
	}

	const table = getAttemptsTable();
	const rows = await table.toArray();
	const grouped: Record<string, JlptAttemptRecord[]> = {};
	for (const raw of rows) {
		if (!raw || !raw.examId || raw.deletedAt || raw.activeNum === 0) continue;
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
					: typeof comp.passed === 'boolean'
						? comp.passed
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
					: typeof latestCompleted.passed === 'boolean'
						? latestCompleted.passed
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
		if (!browser || !hasIndexedDb()) return () => {};
		const currentExams = examsSnapshot;
		const sub = liveQuery(() => getExamAttemptsSummarySnapshot(currentExams)).subscribe({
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

	if (!hasIndexedDb()) {
		return {
			attempt: {
				id: `ssr-${exam.id}`,
				userId: null,
				examId: exam.id,
				examTitleVi: exam.titleVi,
				jlptLevel: exam.level,
				status: 'in_progress',
				remainingSeconds: exam.durationMinutes * 60,
				answersMap: {},
				flaggedQuestionIds: [],
				currentQuestionId: firstQ,
				isPaused: false,
				maxScore: exam.totalMaxScore,
				sectionScores: {},
				submittedAt: null,
				createdAt: nowIso,
				updatedAt: nowIso,
				syncedAt: null,
				deletedAt: null,
				version: 1,
				activeNum: 1,
				syncPending: 1
			},
			restoredFromInProgress: false
		};
	}

	const table = getAttemptsTable();
	return duroDb.transaction('rw', duroDb.jlptExamAttempts, async () => {
		let matching: JlptAttemptRecord[] = [];
		try {
			matching = await table.where('examId').equals(exam.id).toArray();
		} catch {
			const all = await table.toArray();
			matching = all.filter((r) => r.examId === exam.id);
		}

		const activeList = matching
			.filter((r) => !r.deletedAt && r.activeNum !== 0)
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
			examTitleVi: exam.titleVi,
			jlptLevel: exam.level,
			status: 'in_progress',
			remainingSeconds: exam.durationMinutes * 60,
			answersMap: {},
			flaggedQuestionIds: [],
			currentQuestionId: firstQ,
			isPaused: false,
			maxScore: exam.totalMaxScore,
			sectionScores: {},
			submittedAt: null,
			createdAt: nowIso,
			updatedAt: nowIso,
			syncedAt: null,
			deletedAt: null,
			version: 1,
			activeNum: 1,
			syncPending: 1
		};

		await table.put(fresh);
		return { attempt: fresh, restoredFromInProgress: false };
	});
}

/**
 * Tạo một lượt thi lại (`Retake`) hoàn toàn mới trên cùng đề thi (vẫn giữ lịch sử điểm cao nhất cũ)
 * và đóng mềm (`deletedAt = nowIso`, `activeNum = 0`) mọi bản ghi `in_progress` cũ của cùng `examId`.
 */
export async function startFreshExamAttempt(exam: JlptExam): Promise<JlptAttemptRecord> {
	const firstQ = flattenExamQuestions(exam)[0]?.question.id ?? '';
	const nowIso = nowIsoString();
	const fresh: JlptAttemptRecord = {
		id: makeUuid(),
		userId: null,
		examId: exam.id,
		examTitleVi: exam.titleVi,
		jlptLevel: exam.level,
		status: 'in_progress',
		remainingSeconds: exam.durationMinutes * 60,
		answersMap: {},
		flaggedQuestionIds: [],
		currentQuestionId: firstQ,
		isPaused: false,
		maxScore: exam.totalMaxScore,
		sectionScores: {},
		submittedAt: null,
		createdAt: nowIso,
		updatedAt: nowIso,
		syncedAt: null,
		deletedAt: null,
		version: 1,
		activeNum: 1,
		syncPending: 1
	};

	if (hasIndexedDb()) {
		const table = getAttemptsTable();
		await duroDb.transaction('rw', duroDb.jlptExamAttempts, async () => {
			const existing = await table.where('examId').equals(exam.id).toArray();
			for (const row of existing) {
				if (row.status === 'in_progress' && !row.deletedAt && row.activeNum !== 0) {
					await table.update(row.id, {
						deletedAt: nowIso,
						activeNum: 0,
						syncPending: 1,
						updatedAt: nowIso
					});
				}
			}
			await table.put(fresh);
		});
	}
	return fresh;
}

/**
 * Auto-save tức thì đáp án đang chọn, cờ "Xem lại", câu hiện tại và số giây còn lại vào `duroDb.jlptExamAttempts`.
 * Kiểm tra trạng thái bên trong transaction Dexie để KHÔNG BAO GIỜ ghi đè `in_progress` lên bản ghi đã `completed`.
 */
export async function autoSaveJlptAttemptNow(
	attempt: JlptAttemptRecord
): Promise<JlptAttemptRecord> {
	const plainAttempt = $state.snapshot(attempt) as JlptAttemptRecord;
	if (plainAttempt.status !== 'in_progress') {
		return plainAttempt;
	}
	const nowIso = nowIsoString();
	const next: JlptAttemptRecord = {
		...plainAttempt,
		answersMap: { ...plainAttempt.answersMap },
		flaggedQuestionIds: [...plainAttempt.flaggedQuestionIds],
		updatedAt: nowIso,
		syncedAt: null,
		activeNum: 1,
		syncPending: 1,
		version: (plainAttempt.version ?? 1) + 1
	};
	if (hasIndexedDb()) {
		const table = getAttemptsTable();
		let lockedExisting: JlptAttemptRecord | null = null;
		await duroDb.transaction('rw', duroDb.jlptExamAttempts, async () => {
			const currentInDb = await table.get(plainAttempt.id);
			if (
				currentInDb &&
				(currentInDb.status === 'completed' ||
					Boolean(currentInDb.deletedAt) ||
					currentInDb.activeNum === 0)
			) {
				lockedExisting = currentInDb;
				return;
			}
			await table.put(next);
		});
		if (lockedExisting) {
			return normalizeAttemptRecord(lockedExisting);
		}
	}
	return next;
}

function condenseGhostMeaningVi(explanationVi: string): string {
	const cleaned = explanationVi.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
	if (cleaned.length <= 130) return cleaned;
	const firstSentenceEnd = cleaned.search(/[.!?。]\s+/);
	if (firstSentenceEnd > 18 && firstSentenceEnd <= 135) {
		return cleaned.slice(0, firstSentenceEnd + 1);
	}
	return `${cleaned.slice(0, 127).trimEnd()}…`;
}

function buildGhostTargetFromQuestion(exam: JlptExam, q: JlptQuestion) {
	// Chỉ tạo thẻ Ghost từ vựng / ngữ pháp cho moji_goi & bunpou; không nhồi câu dài Dokkai/Choukai vào SRS
	if (q.skillType !== 'moji_goi' && q.skillType !== 'bunpou') {
		return null;
	}

	const correctOpt = q.options.find((o) => o.id === q.correctOptionId);
	const correctPlain = (correctOpt ? stripRubyNotation(correctOpt.textRuby) : q.correctOptionId).trim();
	if (!correctPlain || correctPlain.length > 24) {
		return null;
	}

	const correctReading = correctOpt
		? extractHiraganaReading(correctOpt.textRuby).trim()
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
		reading: correctReading || correctPlain,
		meaningVi: condenseGhostMeaningVi(q.explanationVi),
		promptContext: `[${exam.level} · Câu ${q.number}] ${stripRubyNotation(q.promptRuby)}`
	};
}

/**
 * Nộp bài thi thử JLPT CBT:
 * 1. Tính tổng điểm & kiểm tra ngưỡng điểm liệt từng phần
 * 2. Chốt trạng thái `completed` vào `duroDb.jlptExamAttempts` TRƯỚC khi chạy vòng lặp ghi Ghost
 *    (chặn mọi lệnh `autoSaveJlptAttemptNow` đến trễ và chống nộp đúp nhân đôi Ghost/ErrorBank)
 * 3. Tự động đẩy các câu Từ vựng / Ngữ pháp làm sai vào `recordWrongAnswerGhost` (`GhostReviews` + `ErrorBank`)
 */
export async function submitExamAttemptAndRecordGhosts(
	exam: JlptExam,
	attempt: JlptAttemptRecord
): Promise<{
	completedAttempt: JlptAttemptRecord;
	evaluation: EvaluatedExamResult;
	ghostPushedCount: number;
}> {
	const plainAttempt = $state.snapshot(attempt) as JlptAttemptRecord;
	const evaluation = evaluateJlptAttempt(exam, plainAttempt.answersMap);
	const sectionScoresMap: Record<string, number> = {};
	for (const secRes of evaluation.sectionResults) {
		sectionScoresMap[secRes.sectionId] = secRes.score;
	}

	const preLockIso = nowIsoString();
	const preLockedAttempt: JlptAttemptRecord = {
		...plainAttempt,
		answersMap: { ...plainAttempt.answersMap },
		flaggedQuestionIds: [...plainAttempt.flaggedQuestionIds],
		examTitleVi: exam.titleVi,
		status: 'completed',
		isPaused: false,
		totalScore: evaluation.totalScore,
		maxScore: evaluation.totalMaxScore,
		passed: evaluation.isPassed,
		isPassed: evaluation.isPassed,
		hasParalysisFailure: evaluation.hasParalysisFailure,
		sectionScores: sectionScoresMap,
		submittedAt: preLockIso,
		updatedAt: preLockIso,
		syncedAt: null,
		deletedAt: null,
		activeNum: 1,
		syncPending: 1,
		version: (plainAttempt.version ?? 1) + 1
	};

	if (hasIndexedDb()) {
		const table = getAttemptsTable();
		let alreadyCompleted: JlptAttemptRecord | null = null;
		await duroDb.transaction('rw', duroDb.jlptExamAttempts, async () => {
			const existing = await table.get(plainAttempt.id);
			if (existing?.status === 'completed') {
				alreadyCompleted = existing;
				return;
			}
			await table.put(preLockedAttempt);
		});
		if (alreadyCompleted) {
			const normDone = normalizeAttemptRecord(alreadyCompleted);
			return {
				completedAttempt: normDone,
				evaluation: evaluateJlptAttempt(exam, normDone.answersMap),
				ghostPushedCount: normDone.ghostPushedCount ?? 0
			};
		}
	}

	let ghostPushedCount = 0;
	const allQuestions = flattenExamQuestions(exam);

	if (hasIndexedDb()) {
		for (const item of allQuestions) {
			const q = item.question;
			const picked = plainAttempt.answersMap[q.id];
			if (picked !== q.correctOptionId) {
				const ghostPayload = buildGhostTargetFromQuestion(exam, q);
				if (!ghostPayload) continue;
				try {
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

	const finalIso = nowIsoString();
	const completedAttempt: JlptAttemptRecord = {
		...preLockedAttempt,
		ghostPushedCount,
		updatedAt: finalIso,
		version: preLockedAttempt.version + 1
	};

	if (hasIndexedDb()) {
		const table = getAttemptsTable();
		await table.put(completedAttempt);
	}

	return {
		completedAttempt,
		evaluation,
		ghostPushedCount
	};
}
