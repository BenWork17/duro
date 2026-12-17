import {
	createEmptyCard,
	fsrs,
	generatorParameters,
	Rating,
	type Card,
	type FSRS,
	type Grade,
	type RecordLogItem,
	type State
} from 'ts-fsrs';
import {
	DEFAULT_FSRS_V5_WEIGHTS,
	KANJI_CHAR_RE,
	type FsrsCardStateNum,
	type FsrsGradeNum,
	type MasteryVisualState,
	type RecallModality,
	type SrsCard
} from './schema';

export { KANJI_CHAR_RE, Rating, type State };

export interface FsrsEngineOptions {
	requestRetention?: number;
	maximumInterval?: number;
	enableFuzz?: boolean;
	enableShortTerm?: boolean;
	weights?: readonly number[];
}

function resolveSafeFsrsWeights(weights?: readonly number[]): readonly number[] {
	if (
		Array.isArray(weights) &&
		weights.length === 19 &&
		weights.every((w) => typeof w === 'number' && Number.isFinite(w))
	) {
		return weights;
	}
	return DEFAULT_FSRS_V5_WEIGHTS;
}

export function createDuroFsrs(options: FsrsEngineOptions = {}): FSRS {
	const params = generatorParameters({
		request_retention: options.requestRetention ?? 0.9,
		maximum_interval: options.maximumInterval ?? 365,
		enable_fuzz: options.enableFuzz ?? true,
		enable_short_term: options.enableShortTerm ?? true,
		w: resolveSafeFsrsWeights(options.weights)
	});
	return fsrs(params);
}

const defaultEngine = createDuroFsrs({ enableFuzz: true });
const deterministicPreviewEngine = createDuroFsrs({ enableFuzz: false });

/**
 * Convert a Duro SrsCard record into a ts-fsrs Card object.
 * Shifts `last_review` forward by `pendingFreezeOffsetMs` so post-vacation reviews
 * do not artificially inflate `elapsed_days` and `Stability` in FSRS-5, while
 * clamping `shiftedMs <= now.getTime()` so `elapsed_days` never goes negative (NaN guard).
 */
export function toTsFsrsCard(
	card: Pick<
		SrsCard,
		| 'dueAt'
		| 'stability'
		| 'difficulty'
		| 'elapsedDays'
		| 'scheduledDays'
		| 'reps'
		| 'lapses'
		| 'state'
		| 'lastReviewAt'
	> & { pendingFreezeOffsetMs?: number },
	now: Date = new Date()
): Card {
	const pendingOffset = Math.max(0, card.pendingFreezeOffsetMs ?? 0);
	let shiftedLastReview: Date | undefined;
	if (card.lastReviewAt) {
		const lastMs = new Date(card.lastReviewAt).getTime();
		if (Number.isFinite(lastMs)) {
			const shiftedMs = Math.min(now.getTime(), lastMs + pendingOffset);
			shiftedLastReview = new Date(shiftedMs);
		}
	}
	return {
		due: new Date(card.dueAt),
		stability: card.stability,
		difficulty: card.difficulty,
		elapsed_days: card.elapsedDays,
		scheduled_days: card.scheduledDays,
		reps: card.reps,
		lapses: card.lapses,
		state: card.state as unknown as State,
		last_review: shiftedLastReview
	};
}

/**
 * Create initial FSRS DSR fields for a brand-new SrsCard.
 */
export function createInitialFsrsFields(now: Date = new Date()): Pick<
	SrsCard,
	| 'dueAt'
	| 'stability'
	| 'difficulty'
	| 'elapsedDays'
	| 'scheduledDays'
	| 'learningSteps'
	| 'reps'
	| 'lapses'
	| 'state'
	| 'lastReviewAt'
> {
	const empty = createEmptyCard(now);
	return {
		dueAt: empty.due.toISOString(),
		stability: empty.stability,
		difficulty: empty.difficulty,
		elapsedDays: empty.elapsed_days,
		scheduledDays: empty.scheduled_days,
		learningSteps: 0,
		reps: empty.reps,
		lapses: empty.lapses,
		state: empty.state as unknown as FsrsCardStateNum,
		lastReviewAt: null
	};
}

/**
 * Compute real-time Retrievability R(t, S) in [0, 1] using FSRS v5 power-law forgetting curve:
 * R(t, S) = (1 + (19 / 81) * (t / S))^(-0.5)
 */
export function computeRetrievability(
	card: Pick<
		SrsCard,
		| 'dueAt'
		| 'stability'
		| 'difficulty'
		| 'elapsedDays'
		| 'scheduledDays'
		| 'reps'
		| 'lapses'
		| 'state'
		| 'lastReviewAt'
	> & { pendingFreezeOffsetMs?: number },
	now: Date = new Date(),
	freezeOffsetMs = 0
): number {
	if (card.state === 0 || card.reps === 0 || card.stability <= 0 || !card.lastReviewAt) {
		return card.reps === 0 ? 0 : 1;
	}
	const lastMs = new Date(card.lastReviewAt).getTime();
	const cardPendingOffset = Math.max(0, card.pendingFreezeOffsetMs ?? 0);
	const effectiveFreezeMs = Math.max(0, freezeOffsetMs) + cardPendingOffset;
	const effectiveElapsedMs = Math.max(0, now.getTime() - lastMs - effectiveFreezeMs);
	const elapsedDays = effectiveElapsedMs / 86_400_000;
	if (elapsedDays <= 0) return 1;
	const r = Math.pow(1 + (19 / 81) * (elapsedDays / card.stability), -0.5);
	return Math.max(0, Math.min(1, r));
}

/**
 * Compute one of the 5 visual mastery states matching app.css tokens (.duro-mastery-*):
 * 0: unseen      — state === New (reps === 0)
 * 1: learning    — Learning/Relearning OR (Review and stability < 3d)
 * 2: memorizing  — Review, 3 <= stability < 21d, R >= 0.88, not overdue
 * 3: fading_due  — dueAt <= now OR R < 0.88 OR hasActiveGhost
 * 4: mastered    — Review, stability >= 21d, R >= 0.88, not overdue (burned badge if S >= 120d)
 */
export function computeMasteryVisualState(
	card:
		| (Pick<
				SrsCard,
				| 'dueAt'
				| 'stability'
				| 'difficulty'
				| 'elapsedDays'
				| 'scheduledDays'
				| 'reps'
				| 'lapses'
				| 'state'
				| 'lastReviewAt'
		  > & { pendingFreezeOffsetMs?: number })
		| null
		| undefined,
	hasActiveGhost = false,
	now: Date = new Date(),
	freezeOffsetMs = 0
): MasteryVisualState {
	if (!card || card.state === 0 || card.reps === 0) {
		return 'unseen';
	}

	const effectiveDueMs = new Date(card.dueAt).getTime() + Math.max(0, freezeOffsetMs);
	const isDue = effectiveDueMs <= now.getTime();
	const r = computeRetrievability(card, now, freezeOffsetMs);

	if (hasActiveGhost || isDue || r < 0.88) {
		return 'fading_due';
	}

	if (card.state === 1 || card.state === 3 || card.stability < 3) {
		return 'learning';
	}

	if (card.stability >= 21) {
		return 'mastered';
	}

	return 'memorizing';
}

export function isBurnedMastery(card: Pick<SrsCard, 'state' | 'stability'>): boolean {
	return card.state === 2 && card.stability >= 120;
}

export const MASTERY_STATE_META: Record<
	MasteryVisualState,
	{ labelVi: string; shortVi: string; cssClass: string; order: number }
> = {
	unseen: {
		labelVi: 'Chưa học',
		shortVi: 'Mới',
		cssClass: 'duro-mastery-unseen',
		order: 0
	},
	learning: {
		labelVi: 'Đang làm quen',
		shortVi: 'Làm quen',
		cssClass: 'duro-mastery-learning',
		order: 1
	},
	memorizing: {
		labelVi: 'Đang ghi nhớ',
		shortVi: 'Đang nhớ',
		cssClass: 'duro-mastery-memorizing',
		order: 2
	},
	fading_due: {
		labelVi: 'Sắp quên · Cần ôn',
		shortVi: 'Cần ôn',
		cssClass: 'duro-mastery-fading',
		order: 3
	},
	mastered: {
		labelVi: 'Đã khắc sâu',
		shortVi: 'Khắc sâu',
		cssClass: 'duro-mastery-mastered',
		order: 4
	}
};

// =============================================================================
// Hybrid Telemetry Grading (Objective + Subjective Anti-Illusion Engine)
// =============================================================================

export interface TelemetryGradingInput {
	isCorrect: boolean;
	revealedAnswerWithoutTrying?: boolean;
	responseTimeMs: number;
	hintsUsedCount: number;
	editsCount?: number;
	copybookAccuracy?: number;
	cardStabilityDays?: number;
	modality?: RecallModality;
}

export interface TelemetryEvaluation {
	recommendedGrade: FsrsGradeNum;
	easyLocked: boolean;
	easyLockReasonVi: string | null;
	telemetryNoteVi: string;
}

/**
 * Lock `Easy` (Rating 4 — Thuộc nằm lòng) whenever the learner hesitated > 12s,
 * opened >= 1 hint (Furigana / Sino-Viet / stroke hint), made > 1 typing correction,
 * or scored < 75% on Kanji stroke accuracy.
 */
export function isEasyLockedByTelemetry(input: {
	responseTimeMs: number;
	hintsUsedCount: number;
	editsCount?: number;
	copybookAccuracy?: number;
}): { locked: boolean; reasonVi: string | null } {
	if (input.hintsUsedCount > 0) {
		return {
			locked: true,
			reasonVi: `Đã mở ${input.hintsUsedCount} gợi ý nên khóa nút "Thuộc nằm lòng" để chống ảo tưởng nhớ.`
		};
	}
	if (input.responseTimeMs > 12_000) {
		const secs = Math.round(input.responseTimeMs / 1000);
		return {
			locked: true,
			reasonVi: `Thời gian phản xạ ${secs}s (> 12s) cho thấy trí nhớ còn khựng — khóa nút "Thuộc nằm lòng".`
		};
	}
	if ((input.editsCount ?? 0) > 1) {
		return {
			locked: true,
			reasonVi: 'Bạn đã sửa đáp án nhiều lần — nên chọn "Nhớ mang máng" hoặc "Nhớ tốt".'
		};
	}
	if (input.copybookAccuracy !== undefined && input.copybookAccuracy < 75) {
		return {
			locked: true,
			reasonVi: `Độ chính xác nét viết ${Math.round(input.copybookAccuracy)}% (< 75%) — khóa nút "Thuộc nằm lòng".`
		};
	}
	return { locked: false, reasonVi: null };
}

export function evaluateTelemetryGrade(input: TelemetryGradingInput): TelemetryEvaluation {
	const lockCheck = isEasyLockedByTelemetry(input);

	if (!input.isCorrect || input.revealedAnswerWithoutTrying) {
		return {
			recommendedGrade: 1,
			easyLocked: true,
			easyLockReasonVi: 'Trả lời chưa chính xác — cần ôn lại để củng cố đường truyền trí nhớ.',
			telemetryNoteVi: 'Đề xuất: Quên rồi (sinh Bóng ma nhắc lại sau 4 giờ)'
		};
	}

	const struggled =
		input.hintsUsedCount > 0 ||
		input.responseTimeMs > 12_000 ||
		(input.editsCount ?? 0) > 1 ||
		(input.copybookAccuracy !== undefined && input.copybookAccuracy < 75);

	if (struggled) {
		return {
			recommendedGrade: 2,
			easyLocked: true,
			easyLockReasonVi: lockCheck.reasonVi,
			telemetryNoteVi: 'Đúng nhưng còn khựng (> 12s hoặc dùng gợi ý) → Đề xuất: Nhớ mang máng'
		};
	}

	const isFastMastery =
		!lockCheck.locked &&
		((input.copybookAccuracy !== undefined && input.copybookAccuracy >= 92) ||
			(input.responseTimeMs > 0 &&
				input.responseTimeMs < 3_000 &&
				(input.cardStabilityDays ?? 0) >= 3 &&
				(input.modality === 'cloze_context' || input.modality === 'audio_dictation')));

	if (isFastMastery) {
		return {
			recommendedGrade: 4,
			easyLocked: false,
			easyLockReasonVi: null,
			telemetryNoteVi: 'Phản xạ xuất sắc < 3s không cần gợi ý → Đề xuất: Thuộc nằm lòng'
		};
	}

	return {
		recommendedGrade: 3,
		easyLocked: lockCheck.locked,
		easyLockReasonVi: lockCheck.reasonVi,
		telemetryNoteVi: 'Phản xạ trôi chảy trong khung 3s–12s → Đề xuất: Nhớ tốt'
	};
}

/**
 * Clamp a user-chosen FSRS grade against telemetry lock rules.
 */
export function applyTelemetryGradeGuard(
	chosenGrade: FsrsGradeNum,
	telemetry: {
		responseTimeMs: number;
		hintsUsedCount: number;
		editsCount?: number;
		copybookAccuracy?: number;
	}
): FsrsGradeNum {
	if (chosenGrade === 4 && isEasyLockedByTelemetry(telemetry).locked) {
		return telemetry.hintsUsedCount > 0 || telemetry.responseTimeMs > 18_000 ? 2 : 3;
	}
	return chosenGrade;
}

/**
 * Objective conversion from Stage 3 Blind Kanji Copybook performance to FSRS Rating (1..4).
 */
export function deriveFsrsRatingFromCopybook(params: {
	totalCells: number;
	completedCells: number;
	stage3AvgAccuracy: number;
	stage3HintsUsed: number;
}): FsrsGradeNum {
	const completionRatio =
		params.totalCells > 0 ? params.completedCells / params.totalCells : 1;
	if (
		completionRatio < 0.6 ||
		params.stage3AvgAccuracy < 55 ||
		params.stage3HintsUsed >= 3
	) {
		return 1; // Rating.Again
	}
	if (params.stage3HintsUsed >= 1 || params.stage3AvgAccuracy < 75) {
		return 2; // Rating.Hard
	}
	if (params.stage3AvgAccuracy >= 90 && params.stage3HintsUsed === 0) {
		return 4; // Rating.Easy
	}
	return 3; // Rating.Good
}

// =============================================================================
// Scheduling & Interval Formatting
// =============================================================================

export function scheduleNextCardState(
	card: SrsCard,
	grade: FsrsGradeNum,
	now: Date = new Date(),
	options: FsrsEngineOptions = {}
): RecordLogItem {
	const engine =
		options.requestRetention !== undefined ||
		options.maximumInterval !== undefined ||
		options.enableFuzz !== undefined ||
		options.enableShortTerm !== undefined ||
		options.weights !== undefined
			? createDuroFsrs(options)
			: defaultEngine;
	return engine.next(toTsFsrsCard(card, now), now, grade as unknown as Grade);
}

export function formatIntervalVi(fromDate: Date, toDate: Date): string {
	const diffMs = Math.max(60_000, toDate.getTime() - fromDate.getTime());
	const diffMinutes = Math.round(diffMs / 60_000);
	if (diffMinutes < 60) {
		return `${diffMinutes} phút`;
	}
	const diffHours = Math.round(diffMinutes / 60);
	if (diffHours < 24) {
		return `${diffHours} giờ`;
	}
	const diffDays = Math.round(diffMs / 86_400_000);
	if (diffDays < 30) {
		return `${diffDays} ngày`;
	}
	if (diffDays < 365) {
		const months = (diffDays / 30).toFixed(diffDays >= 90 ? 0 : 1).replace(/\.0$/, '');
		return `${months} tháng`;
	}
	const years = (diffDays / 365).toFixed(1).replace(/\.0$/, '');
	return `${years} năm`;
}

export function previewNextIntervalsVi(
	card: SrsCard,
	now: Date = new Date(),
	desiredRetention = 0.9
): Record<FsrsGradeNum, string> {
	const engine =
		desiredRetention === 0.9
			? deterministicPreviewEngine
			: createDuroFsrs({ requestRetention: desiredRetention, enableFuzz: false });
	const tsCard = toTsFsrsCard(card, now);
	const preview = engine.repeat(tsCard, now);
	return {
		1: formatIntervalVi(now, preview[Rating.Again].card.due),
		2: formatIntervalVi(now, preview[Rating.Hard].card.due),
		3: formatIntervalVi(now, preview[Rating.Good].card.due),
		4: formatIntervalVi(now, preview[Rating.Easy].card.due)
	};
}

// =============================================================================
// 6-Step Adaptive Modality Ladder & Backlog Rescue Priority
// =============================================================================

export function extractPrimaryKanjiChar(headword: string): string | null {
	for (const ch of headword) {
		if (KANJI_CHAR_RE.test(ch)) return ch;
	}
	return null;
}

export function selectRecallModalityForCard(
	card: Pick<
		SrsCard,
		| 'targetType'
		| 'headword'
		| 'state'
		| 'stability'
		| 'reps'
		| 'lastModality'
		| 'kanjiWriteMasteryScore'
		| 'exampleRuby'
	>,
	prefs: {
		silentCommuteMode?: boolean;
		typingFallbackForKanji?: boolean;
		forceStep?: 1 | 2 | 3 | 4 | 5 | 6;
	} = {}
): RecallModality {
	if (prefs.forceStep) {
		switch (prefs.forceStep) {
			case 1:
				return 'mcq_smart';
			case 2:
				return card.lastModality === 'flashcard_jp_vi' ? 'flashcard_vi_jp' : 'flashcard_jp_vi';
			case 3:
				return 'cloze_context';
			case 4:
				return prefs.silentCommuteMode ? 'cloze_context' : 'audio_dictation';
			case 5:
				return prefs.typingFallbackForKanji ? 'cloze_context' : 'kanji_copybook';
			case 6:
				return 'ai_roleplay';
		}
	}

	const s = card.stability;

	// Step 1: New / Learning / S < 1d -> Smart-Distractor MCQ
	if (card.state === 0 || card.state === 1 || card.reps <= 1 || s < 1) {
		return 'mcq_smart';
	}

	// Step 2: 1 <= S < 3d -> Bi-directional Flashcard (alternating JP->VI and VI->JP)
	if (s < 3) {
		return card.lastModality === 'flashcard_jp_vi' ? 'flashcard_vi_jp' : 'flashcard_jp_vi';
	}

	// Grammar defaults strongly to Step 3 (Contextual Cloze) until S >= 21d (Step 6 AI Roleplay)
	if (card.targetType === 'grammar') {
		return s >= 21 && !prefs.silentCommuteMode ? 'ai_roleplay' : 'cloze_context';
	}

	// Step 5 Trigger: Kanji or Vocab containing Kanji with write score < 80 at 7 <= S < 14d
	const hasKanji = KANJI_CHAR_RE.test(card.headword);
	if (
		hasKanji &&
		(card.targetType === 'kanji' || card.kanjiWriteMasteryScore < 80) &&
		s >= 7 &&
		s < 14
	) {
		return prefs.typingFallbackForKanji ? 'cloze_context' : 'kanji_copybook';
	}

	// Step 3: 3 <= S < 14d -> Contextual Cloze Deletion
	if (s < 14) {
		return 'cloze_context';
	}

	// Step 4: 14 <= S < 30d -> Audio Dictation (with Silent/Commute fallback to Cloze)
	if (s < 30) {
		return prefs.silentCommuteMode ? 'cloze_context' : 'audio_dictation';
	}

	// Step 6: S >= 30d -> Memory-Linked AI Roleplay Production
	return 'ai_roleplay';
}

export const MODALITY_LADDER_META: Record<
	RecallModality,
	{ step: 1 | 2 | 3 | 4 | 5 | 6; badgeVi: string; titleVi: string; estimatedSeconds: number }
> = {
	mcq_smart: {
		step: 1,
		badgeVi: 'Bậc 1 · Trắc nghiệm nhiễu thông minh',
		titleVi: 'Nhận diện nhanh & phân biệt chữ dễ nhầm',
		estimatedSeconds: 12
	},
	flashcard_jp_vi: {
		step: 2,
		badgeVi: 'Bậc 2a · Flashcard Nhật → Việt',
		titleVi: 'Nhớ chủ động âm đọc & nghĩa tiếng Việt',
		estimatedSeconds: 14
	},
	flashcard_vi_jp: {
		step: 2,
		badgeVi: 'Bậc 2b · Flashcard Việt → Nhật',
		titleVi: 'Truy xuất ngược từ tiếng Việt ra tiếng Nhật',
		estimatedSeconds: 16
	},
	cloze_context: {
		step: 3,
		badgeVi: 'Bậc 3 · Điền từ ngữ cảnh câu',
		titleVi: 'Điền khuyết câu thực tế (tự đổi Romaji → Kana)',
		estimatedSeconds: 25
	},
	audio_dictation: {
		step: 4,
		badgeVi: 'Bậc 4 · Nghe chép chính tả',
		titleVi: 'Nghe giọng Nhật giải mã âm thanh & mặt chữ',
		estimatedSeconds: 28
	},
	kanji_copybook: {
		step: 5,
		badgeVi: 'Bậc 5 · Chép Kanji mù Genkouyoushi',
		titleVi: 'Kích hoạt trí nhớ vận động tay trên ô chữ điền',
		estimatedSeconds: 45
	},
	ai_roleplay: {
		step: 6,
		badgeVi: 'Bậc 6 · Đặt câu cùng Duro AI Sensei',
		titleVi: 'Sản sinh câu giao tiếp thực tế (Mode 4)',
		estimatedSeconds: 60
	}
};

/**
 * Backlog Triage Mathematical Rescue Priority:
 * RescuePriority(c) = I(0.65 <= R <= 0.89)*100 + (1 - |R - 0.80|)*50 + jlptWeight(c)
 */
export function computeBacklogRescueScore(
	card: SrsCard,
	now: Date = new Date(),
	freezeOffsetMs = 0
): number {
	const r = computeRetrievability(card, now, freezeOffsetMs);
	const inGoldenRescueBand = r >= 0.65 && r <= 0.89 ? 100 : 0;
	const proximityBonus = (1 - Math.abs(r - 0.8)) * 50;
	const jlptWeights: Record<string, number> = { N5: 10, N4: 9, N3: 8, N2: 7, N1: 6 };
	const jlptBonus = card.jlptLevel ? (jlptWeights[card.jlptLevel] ?? 5) : 5;
	return inGoldenRescueBand + proximityBonus + jlptBonus;
}
