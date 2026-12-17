import type {
	JlptLevel,
	MasteryVisualCounts,
	SyncPayload,
	UserStudySummary
} from '$types/contracts';
import {
	createDefaultUserSettings,
	createEmptyStudyDatasetSnapshot,
	isUntouchedDemoRecord,
	normalizeBookmarkedFlag,
	SYSTEM_DEFAULT_FOLDER_ID,
	toPlainCloneable
} from './duro-db';
import { computeMasteryVisualState, computeRetrievability } from './fsrs-scheduler';
import {
	MAX_ACTIVE_GHOSTS,
	type AiConversationThread,
	type DailyStudySession,
	type ErrorBankEntry,
	type GhostReviewItem,
	type ItemPersonalNote,
	type JlptExamAttempt,
	type KanjiCopybookSession,
	type ReadingArticleProgress,
	type SearchHistoryItem,
	type SrsCard,
	type SrsReviewLog,
	type StudyDatasetSnapshot,
	type StudyFolder,
	type SyncedUIPrefsRecord,
	type VacationFreezeConfig
} from './schema';

export interface MergeStudyDatasetsOptions {
	ownerUserId?: string | null;
	now?: Date;
	nowIso?: string;
	syncedAt?: string | null;
	preferIncomingProfile?: boolean;
	preferIncomingCanonicalId?: boolean;
	isGuestMerge?: boolean;
}

export interface MergeStudyDatasetsReport {
	dataset: StudyDatasetSnapshot;
	conflictCount: number;
	cardIdRemap: Record<string, string>;
	summary: UserStudySummary;
}

export function createEmptyMasteryCounts(): MasteryVisualCounts {
	return {
		unseen: 0,
		learning: 0,
		memorizing: 0,
		fading_due: 0,
		mastered: 0
	};
}

export function createEmptyUserStudySummary(
	nowIso = new Date().toISOString()
): UserStudySummary {
	return {
		totalCards: 0,
		newCards: 0,
		learningCards: 0,
		youngCards: 0,
		matureCards: 0,
		masteredCards: 0,
		dueCards: 0,
		leechCards: 0,
		retentionPct: 0,
		masteryCounts: createEmptyMasteryCounts(),
		notebooksCount: 0,
		notebookItemsCount: 0,
		kanjiSessionsCount: 0,
		kanjiAvgAccuracy: 0,
		jlptAttemptsCount: 0,
		jlptBestScore: 0,
		streakDays: 0,
		lastStudyDateLocal: '',
		totalStudySeconds: 0,
		updatedAt: nowIso
	};
}

function parseIsoMs(iso: string | null | undefined): number {
	if (!iso || typeof iso !== 'string') return 0;
	const ms = Date.parse(iso);
	return Number.isFinite(ms) ? ms : 0;
}

function maxIso(a: string | null | undefined, b: string | null | undefined, fallback: string): string {
	const ma = parseIsoMs(a);
	const mb = parseIsoMs(b);
	if (ma === 0 && mb === 0) return fallback;
	return ma >= mb ? (a as string) : (b as string);
}

/**
 * Consistent tombstone resolution across all synced collections:
 * - If BOTH sides are deleted, keeps the newer `deletedAt` timestamp.
 * - If one side is deleted and the other is active, delete wins when `deletedAt >= activeTouch`.
 * - Otherwise, active side wins (`null`).
 */
function resolveTombstoneDeletedAt(
	a: { updatedAt?: string; deletedAt?: string | null },
	b: { updatedAt?: string; deletedAt?: string | null },
	extraTouchA = 0,
	extraTouchB = 0
): string | null {
	const aDel = parseIsoMs(a.deletedAt);
	const bDel = parseIsoMs(b.deletedAt);
	if (aDel === 0 && bDel === 0) return null;
	if (aDel > 0 && bDel > 0) {
		return aDel >= bDel ? (a.deletedAt ?? null) : (b.deletedAt ?? null);
	}
	const aTouch = Math.max(parseIsoMs(a.updatedAt), extraTouchA);
	const bTouch = Math.max(parseIsoMs(b.updatedAt), extraTouchB);
	if (aDel > 0 && aDel >= bTouch) {
		return a.deletedAt ?? null;
	}
	if (bDel > 0 && bDel >= aTouch) {
		return b.deletedAt ?? null;
	}
	return null;
}

function formatLocalDate(d: Date): string {
	const yyyy = d.getFullYear();
	const mm = String(d.getMonth() + 1).padStart(2, '0');
	const dd = String(d.getDate()).padStart(2, '0');
	return `${yyyy}-${mm}-${dd}`;
}

function shiftLocalDateString(yyyyMmDd: string, deltaDays: number): string {
	const parts = yyyyMmDd.split('-').map((p) => Number(p));
	if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return yyyyMmDd;
	const utc = Date.UTC(parts[0]!, parts[1]! - 1, parts[2]!) + deltaDays * 86_400_000;
	const d = new Date(utc);
	const yyyy = d.getUTCFullYear();
	const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
	const dd = String(d.getUTCDate()).padStart(2, '0');
	return `${yyyy}-${mm}-${dd}`;
}

function unionStrings(a: readonly string[] | undefined, b: readonly string[] | undefined): string[] {
	const out: string[] = [];
	const seen = new Set<string>();
	for (const list of [a ?? [], b ?? []]) {
		for (const item of list) {
			if (typeof item === 'string' && item.length > 0 && !seen.has(item)) {
				seen.add(item);
				out.push(item);
			}
		}
	}
	return out;
}

function computeActiveFreezeOffsetMs(
	vacationFreeze: VacationFreezeConfig | undefined | null,
	nowMs: number
): number {
	if (!vacationFreeze?.isActive || !vacationFreeze.startedAt) return 0;
	const maxAllowedMs = Math.min(14, Math.max(1, vacationFreeze.plannedDays || 3)) * 86_400_000;
	const startedMs = parseIsoMs(vacationFreeze.startedAt);
	if (startedMs <= 0) return 0;
	return Math.min(maxAllowedMs, Math.max(0, nowMs - startedMs));
}

/**
 * Strips untouched first-visit demo seed records (tagged `isDemoSeed: true` with `version <= 1`
 * or legacy `card-demo-*` / `session-demo-*` / `copybook-demo-*` at `version <= 1`) so brand-new
 * accounts never inherit fake demo cards, fake folders, or a fake 6-day streak during Guest merge.
 */
export function stripUntouchedDemoSeed(
	dataset: StudyDatasetSnapshot | null | undefined
): StudyDatasetSnapshot {
	if (!dataset) return createEmptyStudyDatasetSnapshot();
	const clean = toPlainCloneable(dataset);
	const notebooks = (clean.notebooks ?? []).filter(
		(f) => f.id === SYSTEM_DEFAULT_FOLDER_ID || !isUntouchedDemoRecord(f)
	);
	const srsCards = (clean.srsCards ?? []).filter((c) => !isUntouchedDemoRecord(c));
	const keptCardIds = new Set(srsCards.map((c) => c.id));
	const notebookItems = (clean.notebookItems ?? []).filter((n) => !isUntouchedDemoRecord(n));
	const kanjiCopyLogs = (clean.kanjiCopyLogs ?? []).filter((k) => !isUntouchedDemoRecord(k));
	const examAttempts = (clean.examAttempts ?? []).filter((e) => !isUntouchedDemoRecord(e));
	const dailyStats = (clean.dailyStats ?? []).filter((d) => !isUntouchedDemoRecord(d));
	const ghostReviews = (clean.ghostReviews ?? []).filter(
		(g) => !isUntouchedDemoRecord(g) && (!g.parentCardId || keptCardIds.has(g.parentCardId))
	);
	const errorBank = (clean.errorBank ?? []).filter((e) => !isUntouchedDemoRecord(e));
	const readingProgress = (clean.readingProgress ?? []).filter((r) => !isUntouchedDemoRecord(r));
	const aiConversations = (clean.aiConversations ?? []).filter((a) => !isUntouchedDemoRecord(a));
	const srsReviewLogs = (clean.srsReviewLogs ?? []).filter(
		(l) => !isUntouchedDemoRecord(l) && (!l.cardId.startsWith('card-demo-') || keptCardIds.has(l.cardId))
	);

	let uiPrefs = clean.uiPrefs;
	if (uiPrefs && isUntouchedDemoRecord(uiPrefs)) {
		uiPrefs = null;
	}

	return {
		srsCards,
		notebooks,
		notebookItems,
		kanjiCopyLogs,
		examAttempts,
		dailyStats,
		uiPrefs,
		srsReviewLogs,
		ghostReviews,
		errorBank,
		readingProgress,
		aiConversations,
		searchHistory: clean.searchHistory ?? []
	};
}

/**
 * Guard helper (#94 point 6): returns true only when a Guest workspace has real learner activity
 * (non-demo FSRS cards, custom notebooks beyond the empty system default folder, Kanji sessions,
 * JLPT attempts, or personal notes). Returns false on untouched first-visit demo seed or a freshly
 * wiped post-logout Guest workspace so brand-new accounts never inherit fake demo data.
 */
export function hasMeaningfulGuestActivity(
	dataset: StudyDatasetSnapshot | null | undefined
): boolean {
	if (!dataset) return false;
	const realOnly = stripUntouchedDemoSeed(dataset);

	const hasActiveCards = (realOnly.srsCards ?? []).some((c) => !c.deletedAt);
	if (hasActiveCards) return true;

	const hasCustomFolders = (realOnly.notebooks ?? []).some(
		(f) => !f.deletedAt && !f.isSystemDefault && f.id !== SYSTEM_DEFAULT_FOLDER_ID
	);
	if (hasCustomFolders) return true;

	const hasKanjiLogs = (realOnly.kanjiCopyLogs ?? []).some((k) => !k.deletedAt);
	if (hasKanjiLogs) return true;

	const hasExamAttempts = (realOnly.examAttempts ?? []).some((e) => !e.deletedAt);
	if (hasExamAttempts) return true;

	const hasPersonalNotes = (realOnly.notebookItems ?? []).some(
		(n) => !n.deletedAt && typeof n.content === 'string' && n.content.trim().length > 0
	);
	return hasPersonalNotes;
}

export function computeStreakFromDailyStats(
	dailyStats: readonly DailyStudySession[],
	now: Date = new Date(),
	vacationFreeze?: VacationFreezeConfig | null
): { streakDays: number; lastStudyDateLocal: string | null } {
	const activeDates = new Set<string>();
	for (const s of dailyStats) {
		if (!s.deletedAt && (s.completedCount ?? 0) > 0 && typeof s.studyDateLocal === 'string') {
			activeDates.add(s.studyDateLocal);
		}
	}

	if (activeDates.size === 0) {
		return { streakDays: 0, lastStudyDateLocal: null };
	}

	const sortedDatesDesc = Array.from(activeDates).sort((a, b) => b.localeCompare(a));
	const latestDate = sortedDatesDesc[0]!;
	const todayStr = formatLocalDate(now);
	const yesterdayStr = shiftLocalDateString(todayStr, -1);

	let anchorValid = latestDate === todayStr || latestDate === yesterdayStr || latestDate > todayStr;
	if (!anchorValid && vacationFreeze) {
		if (vacationFreeze.isActive && vacationFreeze.startedAt) {
			const freezeStartLocal = formatLocalDate(new Date(vacationFreeze.startedAt));
			const dayBeforeFreeze = shiftLocalDateString(freezeStartLocal, -1);
			if (latestDate >= dayBeforeFreeze) {
				anchorValid = true;
			}
		} else if (
			vacationFreeze.graceStudyDateLocal === todayStr ||
			vacationFreeze.graceStudyDateLocal === yesterdayStr
		) {
			const allowedGapDays = Math.max(1, (vacationFreeze.accumulatedFreezeDays || 0) + 2);
			const minProtectedDate = shiftLocalDateString(todayStr, -allowedGapDays);
			if (latestDate >= minProtectedDate) {
				anchorValid = true;
			}
		}
	}

	if (!anchorValid) {
		return { streakDays: 0, lastStudyDateLocal: latestDate };
	}

	let streak = 0;
	let cursor = latestDate;
	while (activeDates.has(cursor)) {
		streak += 1;
		cursor = shiftLocalDateString(cursor, -1);
	}

	return { streakDays: streak, lastStudyDateLocal: latestDate };
}

/**
 * Computes the canonical 5-color FSRS v5 Mastery distribution, average Retrievability R%,
 * Streak days, Notebook counts, Kanji accuracy, and JLPT best score matching Go UserStudySummary 1:1.
 */
export function computeUserStudySummary(
	dataset: StudyDatasetSnapshot,
	now: Date = new Date()
): UserStudySummary {
	const nowIso = now.toISOString();
	const nowMs = now.getTime();
	const prefs = dataset.uiPrefs;
	const isFrozen = Boolean(prefs?.vacationFreeze?.isActive);
	const activeFreezeMs = computeActiveFreezeOffsetMs(prefs?.vacationFreeze, nowMs);

	const activeCards = (dataset.srsCards ?? []).filter((c) => !c.deletedAt);
	const activeNotebooks = (dataset.notebooks ?? []).filter((f) => !f.deletedAt);
	const activeNotes = (dataset.notebookItems ?? []).filter((n) => !n.deletedAt);
	const activeKanjiLogs = (dataset.kanjiCopyLogs ?? []).filter((k) => !k.deletedAt);
	const activeExams = (dataset.examAttempts ?? []).filter((e) => !e.deletedAt);
	const activeDailyStats = (dataset.dailyStats ?? []).filter((d) => !d.deletedAt);
	const activeGhosts = (dataset.ghostReviews ?? []).filter(
		(g) => !g.deletedAt && g.status === 'active'
	);
	const activeErrors = (dataset.errorBank ?? []).filter((e) => !e.deletedAt);

	const ghostTargetSet = new Set(activeGhosts.map((g) => `${g.targetType}:${g.targetId}`));
	const leechTargetSet = new Set<string>();
	for (const e of activeErrors) {
		if (e.isLeech) leechTargetSet.add(`${e.targetType}:${e.targetId}`);
	}

	let newCards = 0;
	let learningCards = 0;
	let youngCards = 0;
	let matureCards = 0;
	let masteredCards = 0;
	let dueCards = 0;
	const masteryCounts = createEmptyMasteryCounts();
	const learnedActiveCards: SrsCard[] = [];

	for (const card of activeCards) {
		if (!card.isSuspended && card.isLeech) {
			leechTargetSet.add(`${card.targetType}:${card.targetId}`);
		}

		if (card.state === 0 || card.reps === 0) {
			newCards += 1;
		} else if (card.state === 1 || card.state === 3) {
			learningCards += 1;
		} else if (card.stability < 7) {
			youngCards += 1;
		} else if (card.stability < 21) {
			matureCards += 1;
		} else {
			masteredCards += 1;
		}

		if (!card.isSuspended) {
			if (!isFrozen && card.state !== 0 && card.reps > 0 && parseIsoMs(card.dueAt) <= nowMs) {
				dueCards += 1;
			}
			if (card.state !== 0 && card.reps > 0) {
				learnedActiveCards.push(card);
			}
			const visual = computeMasteryVisualState(
				card,
				ghostTargetSet.has(`${card.targetType}:${card.targetId}`),
				now,
				activeFreezeMs
			);
			masteryCounts[visual] += 1;
		}
	}

	const retentionPct =
		learnedActiveCards.length > 0
			? Math.round(
					(learnedActiveCards.reduce(
						(sum, c) => sum + computeRetrievability(c, now, activeFreezeMs),
						0
					) /
						learnedActiveCards.length) *
						100
				)
			: 0;

	const kanjiAvgAccuracy =
		activeKanjiLogs.length > 0
			? Math.round(
					(activeKanjiLogs.reduce((sum, k) => sum + (k.stage3AvgAccuracy ?? 0), 0) /
						activeKanjiLogs.length) *
						10
				) / 10
			: 0;

	let jlptBestScore = 0;
	for (const exam of activeExams) {
		if (typeof exam.totalScore === 'number' && exam.totalScore > jlptBestScore) {
			jlptBestScore = exam.totalScore;
		}
	}

	const totalStudySeconds = activeDailyStats.reduce(
		(sum, s) => sum + Math.max(0, s.durationSeconds ?? 0),
		0
	);

	const computedStreak = computeStreakFromDailyStats(
		activeDailyStats,
		now,
		prefs?.vacationFreeze
	);

	let streakDays = computedStreak.streakDays;
	let lastStudyDateLocal = computedStreak.lastStudyDateLocal ?? '';
	if (activeDailyStats.length === 0 && prefs && (prefs.streakDays ?? 0) > 0) {
		const todayStr = formatLocalDate(now);
		const yesterdayStr = shiftLocalDateString(todayStr, -1);
		if (
			prefs.lastStudyDateLocal === todayStr ||
			prefs.lastStudyDateLocal === yesterdayStr
		) {
			streakDays = prefs.streakDays;
			lastStudyDateLocal = prefs.lastStudyDateLocal;
		}
	}

	return {
		totalCards: activeCards.length,
		newCards,
		learningCards,
		youngCards,
		matureCards,
		masteredCards,
		dueCards,
		leechCards: leechTargetSet.size,
		retentionPct,
		masteryCounts,
		notebooksCount: activeNotebooks.length,
		notebookItemsCount: activeNotes.length,
		kanjiSessionsCount: activeKanjiLogs.length,
		kanjiAvgAccuracy,
		jlptAttemptsCount: activeExams.length,
		jlptBestScore,
		streakDays,
		lastStudyDateLocal: lastStudyDateLocal || undefined,
		totalStudySeconds,
		updatedAt: nowIso
	};
}

function shouldUseSequentialLww(
	a: { id: string; updatedAt?: string; syncedAt?: string | null; version?: number },
	b: { id: string; updatedAt?: string; syncedAt?: string | null; version?: number },
	isGuestMerge: boolean
): boolean {
	if (isGuestMerge || a.id !== b.id) return false;
	const aUp = parseIsoMs(a.updatedAt);
	const bUp = parseIsoMs(b.updatedAt);
	if (aUp === bUp) return false;
	const older = aUp < bUp ? a : b;
	const newer = aUp < bUp ? b : a;
	// Sequential update: older snapshot was already synced, or newer explicitly bumped version after older
	return Boolean(older.syncedAt) || (newer.version ?? 1) > (older.version ?? 1);
}

function mergeTwoFolders(
	a: StudyFolder,
	b: StudyFolder,
	isGuestMerge = false
): { folder: StudyFolder; conflict: boolean } {
	const aUp = parseIsoMs(a.updatedAt);
	const bUp = parseIsoMs(b.updatedAt);
	const conflict = a.updatedAt !== b.updatedAt;
	const aWins = aUp > bUp || (aUp === bUp && (a.version ?? 1) >= (b.version ?? 1));
	const newer = aWins ? a : b;
	const older = aWins ? b : a;

	const deletedAt =
		newer.id === SYSTEM_DEFAULT_FOLDER_ID ? null : resolveTombstoneDeletedAt(a, b);

	const parentFolderId =
		newer.id === SYSTEM_DEFAULT_FOLDER_ID ? null : (newer.parentFolderId ?? null);

	const sequential = shouldUseSequentialLww(a, b, isGuestMerge);

	return {
		conflict,
		folder: {
			...older,
			...newer,
			tags: sequential ? [...(newer.tags ?? [])] : unionStrings(a.tags, b.tags),
			isSystemDefault:
				newer.id === SYSTEM_DEFAULT_FOLDER_ID || a.isSystemDefault || b.isSystemDefault,
			parentFolderId,
			parentFolderKey: parentFolderId ?? '',
			createdAt:
				parseIsoMs(a.createdAt) <= parseIsoMs(b.createdAt) && a.createdAt
					? a.createdAt
					: b.createdAt || a.createdAt,
			updatedAt: maxIso(a.updatedAt, b.updatedAt, newer.updatedAt),
			deletedAt,
			activeNum: deletedAt ? 0 : 1,
			version: Math.max(a.version ?? 1, b.version ?? 1)
		}
	};
}

/**
 * Enforces Duro's cycle-safe 2-tier folder hierarchy (root folders + 1 level of child folders).
 * Self-parent links, deleted/missing parents, multi-hop chains, and parent cycles are safely flattened to root.
 */
export function sanitizeTwoTierFolderHierarchy(folders: StudyFolder[]): StudyFolder[] {
	const byId = new Map(folders.map((f) => [f.id, f]));
	return folders.map((f) => {
		if (f.id === SYSTEM_DEFAULT_FOLDER_ID || !f.parentFolderId) {
			return { ...f, parentFolderId: null, parentFolderKey: '' };
		}
		if (f.parentFolderId === f.id) {
			return { ...f, parentFolderId: null, parentFolderKey: '' };
		}
		const parent = byId.get(f.parentFolderId);
		if (!parent || parent.deletedAt || parent.parentFolderId !== null) {
			return { ...f, parentFolderId: null, parentFolderKey: '' };
		}
		return { ...f, parentFolderKey: f.parentFolderId };
	});
}

function didFsrsWinnerChooseFirst(a: SrsCard, b: SrsCard): boolean {
	const aReviewed = a.reps > 0 && Boolean(a.lastReviewAt);
	const bReviewed = b.reps > 0 && Boolean(b.lastReviewAt);
	if (aReviewed && !bReviewed) return true;
	if (!aReviewed && bReviewed) return false;

	if (aReviewed && bReviewed) {
		const aRev = parseIsoMs(a.lastReviewAt);
		const bRev = parseIsoMs(b.lastReviewAt);
		if (aRev !== bRev) return aRev > bRev;
	}

	const aUp = parseIsoMs(a.updatedAt);
	const bUp = parseIsoMs(b.updatedAt);
	if (aUp !== bUp) return aUp > bUp;
	if (a.reps !== b.reps) return a.reps > b.reps;
	return a.stability >= b.stability;
}

function mergeTwoSrsCards(
	baseCard: SrsCard,
	incCard: SrsCard,
	activeFolderIds: Set<string>,
	opts: { preferIncomingCanonicalId?: boolean; isGuestMerge?: boolean } = {}
): { card: SrsCard; remappedFromId: string | null; conflict: boolean } {
	const useIncomingId = Boolean(opts.preferIncomingCanonicalId && incCard.id);
	const canonicalId = useIncomingId ? incCard.id : baseCard.id;
	const remappedFromId = useIncomingId
		? baseCard.id !== canonicalId
			? baseCard.id
			: null
		: incCard.id !== canonicalId
			? incCard.id
			: null;
	const conflict =
		baseCard.updatedAt !== incCard.updatedAt || baseCard.lastReviewAt !== incCard.lastReviewAt;

	const aUp = parseIsoMs(baseCard.updatedAt);
	const bUp = parseIsoMs(incCard.updatedAt);
	const metaNewer = aUp >= bUp ? baseCard : incCard;
	const metaOlder = aUp >= bUp ? incCard : baseCard;

	const fsrsWinner = didFsrsWinnerChooseFirst(baseCard, incCard) ? baseCard : incCard;

	const deletedAt = resolveTombstoneDeletedAt(
		baseCard,
		incCard,
		parseIsoMs(baseCard.lastReviewAt),
		parseIsoMs(incCard.lastReviewAt)
	);

	const sequential = shouldUseSequentialLww(baseCard, incCard, Boolean(opts.isGuestMerge));
	const candidateFolders = sequential
		? [...(metaNewer.folderIds ?? [])]
		: unionStrings(baseCard.folderIds, incCard.folderIds);
	const rawFolders = candidateFolders.filter((fid) => activeFolderIds.has(fid));
	const folderIds = rawFolders.length > 0 ? rawFolders : [SYSTEM_DEFAULT_FOLDER_ID];

	const tags = sequential
		? [...(metaNewer.tags ?? [])]
		: unionStrings(baseCard.tags, incCard.tags);
	const personalMnemonicVi = sequential
		? (metaNewer.personalMnemonicVi ?? null)
		: (metaNewer.personalMnemonicVi ?? metaOlder.personalMnemonicVi ?? null);

	const isLeech = metaNewer.isLeech;
	const isSuspended = metaNewer.isSuspended;

	const merged: SrsCard = {
		...metaOlder,
		...metaNewer,
		id: canonicalId,
		targetType: baseCard.targetType,
		targetId: baseCard.targetId,
		examplesPool: metaNewer.examplesPool ?? metaOlder.examplesPool,
		confusableHint: metaNewer.confusableHint ?? metaOlder.confusableHint,
		personalMnemonicVi,
		folderIds,
		tags,
		confusedWithIds: unionStrings(baseCard.confusedWithIds, incCard.confusedWithIds),

		// FSRS v5 DSR scheduling vector from scheduling winner
		dueAt: fsrsWinner.dueAt,
		stability: fsrsWinner.stability,
		difficulty: fsrsWinner.difficulty,
		elapsedDays: fsrsWinner.elapsedDays,
		scheduledDays: fsrsWinner.scheduledDays,
		learningSteps: fsrsWinner.learningSteps,
		reps: fsrsWinner.reps,
		lapses: fsrsWinner.lapses,
		state: fsrsWinner.state,
		lastReviewAt: fsrsWinner.lastReviewAt,
		pendingFreezeOffsetMs: fsrsWinner.pendingFreezeOffsetMs ?? 0,
		lastModality: fsrsWinner.lastModality ?? metaOlder.lastModality ?? null,

		// Commutative max counters
		kanjiWriteMasteryScore: Math.max(
			baseCard.kanjiWriteMasteryScore ?? 0,
			incCard.kanjiWriteMasteryScore ?? 0
		),
		aiUsageVerifiedCount: Math.max(
			baseCard.aiUsageVerifiedCount ?? 0,
			incCard.aiUsageVerifiedCount ?? 0
		),
		totalWrongCount: Math.max(baseCard.totalWrongCount ?? 0, incCard.totalWrongCount ?? 0),
		leechResolvedCount: Math.max(
			baseCard.leechResolvedCount ?? 0,
			incCard.leechResolvedCount ?? 0
		),

		isLeech,
		leechNum: isLeech ? 1 : 0,
		isSuspended,
		suspendedNum: isSuspended ? 1 : 0,
		createdAt:
			parseIsoMs(baseCard.createdAt) <= parseIsoMs(incCard.createdAt) && baseCard.createdAt
				? baseCard.createdAt
				: incCard.createdAt || baseCard.createdAt,
		updatedAt: maxIso(baseCard.updatedAt, incCard.updatedAt, metaNewer.updatedAt),
		deletedAt,
		activeNum: deletedAt ? 0 : 1,
		version: Math.max(baseCard.version ?? 1, incCard.version ?? 1)
	};

	return { card: merged, remappedFromId, conflict };
}

/**
 * Pure 2-way CRDT / LWW merge operator with full conflict report and `cardIdRemap`.
 * Satisfies idempotence (`merge(X, X) = X`) and prevents W3C IndexedDB `ConstraintError`
 * on unique compound indices (`&[targetType+targetId]`, `&articleSlug`).
 */
export function mergeStudyDatasetsWithReport(
	rawBase: StudyDatasetSnapshot,
	rawIncoming: StudyDatasetSnapshot,
	options: MergeStudyDatasetsOptions = {}
): MergeStudyDatasetsReport {
	const base = toPlainCloneable(rawBase ?? createEmptyStudyDatasetSnapshot());
	const incoming = toPlainCloneable(rawIncoming ?? createEmptyStudyDatasetSnapshot());
	const now = options.now ?? (options.nowIso ? new Date(options.nowIso) : new Date());
	const nowIso = options.nowIso ?? now.toISOString();
	const hasOwnerOverride = 'ownerUserId' in options;
	const ownerUserId = options.ownerUserId ?? null;
	const hasSyncedOverride = 'syncedAt' in options;
	const syncedAtOverride = options.syncedAt ?? null;
	const preferIncomingId = Boolean(options.preferIncomingCanonicalId);
	const isGuestMerge = Boolean(options.isGuestMerge);
	let conflictCount = 0;

	// 1. Notebooks (StudyFolder) keyed by folder.id + 2-tier hierarchy sanitization
	const folderMap = new Map<string, StudyFolder>();
	for (const f of base.notebooks ?? []) {
		folderMap.set(f.id, f);
	}
	for (const incFolder of incoming.notebooks ?? []) {
		const existing = folderMap.get(incFolder.id);
		if (!existing) {
			folderMap.set(incFolder.id, incFolder);
		} else {
			const res = mergeTwoFolders(existing, incFolder, isGuestMerge);
			if (res.conflict) conflictCount += 1;
			folderMap.set(incFolder.id, res.folder);
		}
	}
	const mergedFolders = sanitizeTwoTierFolderHierarchy(Array.from(folderMap.values()));
	const activeFolderIds = new Set(
		mergedFolders.filter((f) => !f.deletedAt).map((f) => f.id)
	);
	activeFolderIds.add(SYSTEM_DEFAULT_FOLDER_ID);

	// 2. srsCards keyed by natural key `${targetType}::${targetId}` + cardIdRemap
	const cardByTarget = new Map<string, SrsCard>();
	const cardIdRemap: Record<string, string> = {};

	for (const card of base.srsCards ?? []) {
		const key = `${card.targetType}::${card.targetId}`;
		const existing = cardByTarget.get(key);
		if (!existing) {
			cardByTarget.set(key, {
				...card,
				folderIds:
					card.folderIds?.filter((id) => activeFolderIds.has(id)).length > 0
						? card.folderIds.filter((id) => activeFolderIds.has(id))
						: [SYSTEM_DEFAULT_FOLDER_ID]
			});
		} else {
			const res = mergeTwoSrsCards(existing, card, activeFolderIds, { isGuestMerge });
			if (res.remappedFromId) cardIdRemap[res.remappedFromId] = res.card.id;
			cardByTarget.set(key, res.card);
		}
	}

	for (const incCard of incoming.srsCards ?? []) {
		const key = `${incCard.targetType}::${incCard.targetId}`;
		const existing = cardByTarget.get(key);
		if (!existing) {
			const validFolders = (incCard.folderIds ?? []).filter((id) => activeFolderIds.has(id));
			cardByTarget.set(key, {
				...incCard,
				folderIds: validFolders.length > 0 ? validFolders : [SYSTEM_DEFAULT_FOLDER_ID]
			});
		} else {
			const res = mergeTwoSrsCards(existing, incCard, activeFolderIds, {
				preferIncomingCanonicalId: preferIncomingId,
				isGuestMerge
			});
			if (res.conflict) conflictCount += 1;
			if (res.remappedFromId) cardIdRemap[res.remappedFromId] = res.card.id;
			cardByTarget.set(key, res.card);
		}
	}

	// 3. notebookItems (ItemPersonalNote) keyed by `${targetType}::${targetId}`
	const noteByTarget = new Map<string, ItemPersonalNote>();
	for (const [isIncomingPass, list] of [
		[false, base.notebookItems ?? []],
		[true, incoming.notebookItems ?? []]
	] as const) {
		for (const note of list) {
			const key = `${note.targetType}::${note.targetId}`;
			const prev = noteByTarget.get(key);
			if (!prev) {
				noteByTarget.set(key, note);
				continue;
			}
			const prevUp = parseIsoMs(prev.updatedAt);
			const nextUp = parseIsoMs(note.updatedAt);
			if (prev.updatedAt !== note.updatedAt) conflictCount += 1;
			const winner = nextUp > prevUp ? note : prev;
			const deletedAt = resolveTombstoneDeletedAt(prev, note);
			noteByTarget.set(key, {
				...winner,
				id: isIncomingPass && preferIncomingId && note.id ? note.id : prev.id,
				deletedAt,
				activeNum: deletedAt ? 0 : 1,
				updatedAt: maxIso(prev.updatedAt, note.updatedAt, winner.updatedAt),
				version: Math.max(prev.version ?? 1, note.version ?? 1)
			});
		}
	}

	// Backfill personalMnemonicVi onto linked SrsCard when note is active and newer
	for (const [targetKey, note] of noteByTarget.entries()) {
		if (note.deletedAt || !note.content?.trim()) continue;
		const linkedCard = cardByTarget.get(targetKey);
		if (!linkedCard) continue;
		if (
			!linkedCard.personalMnemonicVi ||
			parseIsoMs(note.updatedAt) > parseIsoMs(linkedCard.updatedAt)
		) {
			cardByTarget.set(targetKey, {
				...linkedCard,
				personalMnemonicVi: note.content
			});
		}
	}

	const mergedCards = Array.from(cardByTarget.values());
	const mergedNotes = Array.from(noteByTarget.values());

	// 4. Immutable srsReviewLogs (keyed by id, remap cardId)
	const reviewLogMap = new Map<string, SrsReviewLog>();
	for (const list of [base.srsReviewLogs ?? [], incoming.srsReviewLogs ?? []]) {
		for (const log of list) {
			const remappedCardId = cardIdRemap[log.cardId] ?? log.cardId;
			if (!reviewLogMap.has(log.id)) {
				reviewLogMap.set(log.id, { ...log, cardId: remappedCardId });
			}
		}
	}
	const mergedReviewLogs = Array.from(reviewLogMap.values()).sort((a, b) =>
		a.reviewedAt.localeCompare(b.reviewedAt)
	);

	// 5. kanjiCopyLogs (keyed by id, remap linkedCardId, 'completed' & max completedCells win)
	const kanjiLogMap = new Map<string, KanjiCopybookSession>();
	for (const list of [base.kanjiCopyLogs ?? [], incoming.kanjiCopyLogs ?? []]) {
		for (const item of list) {
			const remappedLink =
				item.linkedCardId && cardIdRemap[item.linkedCardId]
					? cardIdRemap[item.linkedCardId]!
					: item.linkedCardId;
			const normalized: KanjiCopybookSession = { ...item, linkedCardId: remappedLink };
			const prev = kanjiLogMap.get(normalized.id);
			if (!prev) {
				kanjiLogMap.set(normalized.id, normalized);
				continue;
			}
			const prevDone = prev.status === 'completed';
			const nextDone = normalized.status === 'completed';
			let winner: KanjiCopybookSession;
			if (prevDone !== nextDone) {
				winner = nextDone ? normalized : prev;
			} else if ((normalized.completedCells ?? 0) !== (prev.completedCells ?? 0)) {
				winner =
					(normalized.completedCells ?? 0) > (prev.completedCells ?? 0)
						? normalized
						: prev;
			} else {
				winner =
					parseIsoMs(normalized.updatedAt) > parseIsoMs(prev.updatedAt)
						? normalized
						: prev;
			}
			const deletedAt = resolveTombstoneDeletedAt(prev, normalized);
			kanjiLogMap.set(normalized.id, {
				...winner,
				deletedAt,
				activeNum: deletedAt ? 0 : 1,
				completedCells: Math.max(prev.completedCells ?? 0, normalized.completedCells ?? 0),
				stage3AvgAccuracy: Math.max(
					prev.stage3AvgAccuracy ?? 0,
					normalized.stage3AvgAccuracy ?? 0
				),
				updatedAt: maxIso(prev.updatedAt, normalized.updatedAt, winner.updatedAt),
				version: Math.max(prev.version ?? 1, normalized.version ?? 1)
			});
		}
	}
	const mergedKanjiLogs = Array.from(kanjiLogMap.values());

	// 6. examAttempts (keyed by id, 'completed' always beats 'in_progress')
	const examMap = new Map<string, JlptExamAttempt>();
	for (const list of [base.examAttempts ?? [], incoming.examAttempts ?? []]) {
		for (const attempt of list) {
			const prev = examMap.get(attempt.id);
			if (!prev) {
				examMap.set(attempt.id, attempt);
				continue;
			}
			const deletedAt = resolveTombstoneDeletedAt(prev, attempt);
			const prevDone = prev.status === 'completed';
			const nextDone = attempt.status === 'completed';
			if (prevDone && !nextDone) {
				examMap.set(attempt.id, { ...prev, deletedAt, activeNum: deletedAt ? 0 : 1 });
				continue;
			}
			if (!prevDone && nextDone) {
				examMap.set(attempt.id, { ...attempt, deletedAt, activeNum: deletedAt ? 0 : 1 });
				continue;
			}
			if (prevDone && nextDone) {
				const prevSub = parseIsoMs(prev.submittedAt ?? prev.updatedAt);
				const nextSub = parseIsoMs(attempt.submittedAt ?? attempt.updatedAt);
				const winner = nextSub > prevSub ? attempt : prev;
				examMap.set(attempt.id, { ...winner, deletedAt, activeNum: deletedAt ? 0 : 1 });
				continue;
			}
			// Both 'in_progress': merge answersMap & flaggedQuestionIds, take timer from newer updatedAt
			const nextIsNewer = parseIsoMs(attempt.updatedAt) > parseIsoMs(prev.updatedAt);
			const newer = nextIsNewer ? attempt : prev;
			const older = nextIsNewer ? prev : attempt;
			examMap.set(attempt.id, {
				...older,
				...newer,
				deletedAt,
				activeNum: deletedAt ? 0 : 1,
				answersMap: { ...(older.answersMap ?? {}), ...(newer.answersMap ?? {}) },
				flaggedQuestionIds: unionStrings(
					older.flaggedQuestionIds,
					newer.flaggedQuestionIds
				),
				updatedAt: maxIso(prev.updatedAt, attempt.updatedAt, newer.updatedAt),
				version: Math.max(prev.version ?? 1, attempt.version ?? 1)
			});
		}
	}
	const mergedExams = Array.from(examMap.values());

	// 7. dailyStats (join-semilattice idempotent merge(X, X) = X)
	const distinctReviewsByDate = new Map<string, { total: number; correct: number }>();
	for (const log of mergedReviewLogs) {
		const dateKey = formatLocalDate(new Date(log.reviewedAt));
		const entry = distinctReviewsByDate.get(dateKey) ?? { total: 0, correct: 0 };
		entry.total += 1;
		if (log.rating >= 2) entry.correct += 1;
		distinctReviewsByDate.set(dateKey, entry);
	}

	const dailyMap = new Map<string, DailyStudySession>();
	for (const [isIncomingPass, list] of [
		[false, base.dailyStats ?? []],
		[true, incoming.dailyStats ?? []]
	] as const) {
		for (const stat of list) {
			const key = `${stat.studyDateLocal}::${stat.sessionMode}`;
			const logCounts =
				stat.sessionMode === 'daily_15min'
					? distinctReviewsByDate.get(stat.studyDateLocal)
					: undefined;
			const prev = dailyMap.get(key);
			if (!prev) {
				dailyMap.set(key, {
					...stat,
					completedCount: Math.max(stat.completedCount ?? 0, logCounts?.total ?? 0),
					correctCount: Math.max(stat.correctCount ?? 0, logCounts?.correct ?? 0)
				});
				continue;
			}
			const nextIsNewer = parseIsoMs(stat.updatedAt) > parseIsoMs(prev.updatedAt);
			const newer = nextIsNewer ? stat : prev;
			const deletedAt = resolveTombstoneDeletedAt(prev, stat);
			dailyMap.set(key, {
				...prev,
				...newer,
				id: isIncomingPass && preferIncomingId && stat.id ? stat.id : prev.id,
				deletedAt,
				activeNum: deletedAt ? 0 : 1,
				completedCount: Math.max(
					prev.completedCount ?? 0,
					stat.completedCount ?? 0,
					logCounts?.total ?? 0
				),
				correctCount: Math.max(
					prev.correctCount ?? 0,
					stat.correctCount ?? 0,
					logCounts?.correct ?? 0
				),
				durationSeconds: Math.max(prev.durationSeconds ?? 0, stat.durationSeconds ?? 0),
				completedAt: prev.completedAt ?? stat.completedAt ?? null,
				updatedAt: maxIso(prev.updatedAt, stat.updatedAt, newer.updatedAt),
				version: Math.max(prev.version ?? 1, stat.version ?? 1)
			});
		}
	}
	const mergedDailyStats = Array.from(dailyMap.values());

	// 8. ghostReviews (keyed by `${targetType}::${targetId}`, remap parentCardId, cap 15 active)
	const ghostMap = new Map<string, GhostReviewItem>();
	for (const [isIncomingPass, list] of [
		[false, base.ghostReviews ?? []],
		[true, incoming.ghostReviews ?? []]
	] as const) {
		for (const ghost of list) {
			const parentCardId =
				ghost.parentCardId && cardIdRemap[ghost.parentCardId]
					? cardIdRemap[ghost.parentCardId]!
					: ghost.parentCardId;
			const normalized = { ...ghost, parentCardId };
			const key = `${normalized.targetType}::${normalized.targetId}`;
			const prev = ghostMap.get(key);
			if (!prev) {
				ghostMap.set(key, normalized);
				continue;
			}
			const nextWins = parseIsoMs(normalized.updatedAt) > parseIsoMs(prev.updatedAt);
			const winner = nextWins ? normalized : prev;
			const deletedAt = resolveTombstoneDeletedAt(prev, normalized);
			ghostMap.set(key, {
				...winner,
				id: isIncomingPass && preferIncomingId && normalized.id ? normalized.id : prev.id,
				deletedAt,
				activeNum: deletedAt ? 0 : 1,
				updatedAt: maxIso(prev.updatedAt, normalized.updatedAt, winner.updatedAt),
				version: Math.max(prev.version ?? 1, normalized.version ?? 1)
			});
		}
	}
	const allGhosts = Array.from(ghostMap.values());
	const activeGhostList = allGhosts
		.filter((g) => !g.deletedAt && g.status === 'active')
		.sort((a, b) => a.dueAt.localeCompare(b.dueAt));
	if (activeGhostList.length > MAX_ACTIVE_GHOSTS) {
		const demotedIds = new Set(
			activeGhostList.slice(MAX_ACTIVE_GHOSTS).map((g) => g.id)
		);
		for (let i = 0; i < allGhosts.length; i++) {
			if (demotedIds.has(allGhosts[i]!.id)) {
				allGhosts[i] = { ...allGhosts[i]!, status: 'queued' };
			}
		}
	}

	// 9. errorBank (keyed by `${targetType}::${targetId}`, remap cardId, max occurrenceCount)
	const errorMap = new Map<string, ErrorBankEntry>();
	for (const [isIncomingPass, list] of [
		[false, base.errorBank ?? []],
		[true, incoming.errorBank ?? []]
	] as const) {
		for (const err of list) {
			const key = `${err.targetType}::${err.targetId}`;
			const matchedCard = cardByTarget.get(key);
			const cardId =
				matchedCard?.id ??
				(err.cardId && cardIdRemap[err.cardId] ? cardIdRemap[err.cardId]! : err.cardId);
			const normalized = { ...err, cardId };
			const prev = errorMap.get(key);
			if (!prev) {
				errorMap.set(key, normalized);
				continue;
			}
			const nextWins = parseIsoMs(normalized.updatedAt) > parseIsoMs(prev.updatedAt);
			const winner = nextWins ? normalized : prev;
			const deletedAt = resolveTombstoneDeletedAt(prev, normalized);
			errorMap.set(key, {
				...winner,
				id: isIncomingPass && preferIncomingId && normalized.id ? normalized.id : prev.id,
				deletedAt,
				activeNum: deletedAt ? 0 : 1,
				cardId: winner.cardId ?? prev.cardId,
				occurrenceCount: Math.max(prev.occurrenceCount ?? 0, normalized.occurrenceCount ?? 0),
				lastErrorAt: maxIso(prev.lastErrorAt, normalized.lastErrorAt, winner.lastErrorAt),
				updatedAt: maxIso(prev.updatedAt, normalized.updatedAt, winner.updatedAt),
				version: Math.max(prev.version ?? 1, normalized.version ?? 1)
			});
		}
	}
	const mergedErrors = Array.from(errorMap.values());

	// 10. readingProgress (keyed by unique articleSlug, LWW isBookmarked, normalized W3C 0|1)
	const readingMap = new Map<string, ReadingArticleProgress>();
	for (const [isIncomingPass, list] of [
		[false, base.readingProgress ?? []],
		[true, incoming.readingProgress ?? []]
	] as const) {
		for (const rp of list) {
			const normalized: ReadingArticleProgress = {
				...rp,
				isBookmarked: normalizeBookmarkedFlag(rp.isBookmarked as boolean | number)
			};
			const prev = readingMap.get(normalized.articleSlug);
			if (!prev) {
				readingMap.set(normalized.articleSlug, normalized);
				continue;
			}
			const nextWins = parseIsoMs(normalized.updatedAt) > parseIsoMs(prev.updatedAt);
			const winner = nextWins ? normalized : prev;
			const deletedAt = resolveTombstoneDeletedAt(prev, normalized);
			const status =
				prev.status === 'completed' || normalized.status === 'completed'
					? 'completed'
					: winner.status;
			readingMap.set(normalized.articleSlug, {
				...winner,
				id: isIncomingPass && preferIncomingId && normalized.id ? normalized.id : prev.id,
				deletedAt,
				activeNum: deletedAt ? 0 : 1,
				status,
				isBookmarked: normalizeBookmarkedFlag(winner.isBookmarked as boolean | number),
				progressPct: Math.max(prev.progressPct ?? 0, normalized.progressPct ?? 0),
				updatedAt: maxIso(prev.updatedAt, normalized.updatedAt, winner.updatedAt),
				version: Math.max(prev.version ?? 1, normalized.version ?? 1)
			});
		}
	}
	const mergedReading = Array.from(readingMap.values());

	// 11. aiConversations (keyed by id)
	const aiMap = new Map<string, AiConversationThread>();
	for (const list of [base.aiConversations ?? [], incoming.aiConversations ?? []]) {
		for (const thread of list) {
			const prev = aiMap.get(thread.id);
			if (!prev) {
				aiMap.set(thread.id, thread);
				continue;
			}
			const prevUp = parseIsoMs(prev.updatedAt);
			const nextUp = parseIsoMs(thread.updatedAt);
			const winner =
				nextUp > prevUp ||
				(nextUp === prevUp && (thread.messages?.length ?? 0) > (prev.messages?.length ?? 0))
					? thread
					: prev;
			const deletedAt = resolveTombstoneDeletedAt(prev, thread);
			aiMap.set(thread.id, {
				...winner,
				deletedAt,
				activeNum: deletedAt ? 0 : 1,
				completedMissions: unionStrings(prev.completedMissions, thread.completedMissions),
				updatedAt: maxIso(prev.updatedAt, thread.updatedAt, winner.updatedAt),
				version: Math.max(prev.version ?? 1, thread.version ?? 1)
			});
		}
	}
	const mergedAi = Array.from(aiMap.values());

	// 12. searchHistory (keyed by `${tab}::${query}`, latest 100)
	const searchMap = new Map<string, SearchHistoryItem>();
	for (const list of [base.searchHistory ?? [], incoming.searchHistory ?? []]) {
		for (const item of list) {
			const key = `${item.tab}::${item.query}`;
			const prev = searchMap.get(key);
			if (!prev || parseIsoMs(item.searchedAt) > parseIsoMs(prev.searchedAt)) {
				searchMap.set(key, prev ? { ...item, id: prev.id } : item);
			}
		}
	}
	const mergedSearch = Array.from(searchMap.values())
		.sort((a, b) => b.searchedAt.localeCompare(a.searchedAt))
		.slice(0, 100);

	// 13. uiPrefs + Streak recalculation
	let mergedUiPrefs: SyncedUIPrefsRecord | null = null;
	if (base.uiPrefs && incoming.uiPrefs) {
		const incWins =
			options.preferIncomingProfile ||
			parseIsoMs(incoming.uiPrefs.updatedAt) > parseIsoMs(base.uiPrefs.updatedAt);
		const winner = incWins ? incoming.uiPrefs : base.uiPrefs;
		const loser = incWins ? base.uiPrefs : incoming.uiPrefs;
		mergedUiPrefs = {
			...loser,
			...winner,
			id: 'default',
			updatedAt: maxIso(base.uiPrefs.updatedAt, incoming.uiPrefs.updatedAt, winner.updatedAt)
		};
	} else if (base.uiPrefs || incoming.uiPrefs) {
		mergedUiPrefs = { ...(base.uiPrefs ?? incoming.uiPrefs)!, id: 'default' };
	}

	const streakInfo = computeStreakFromDailyStats(
		mergedDailyStats,
		now,
		mergedUiPrefs?.vacationFreeze
	);
	if (mergedUiPrefs) {
		if (mergedDailyStats.some((s) => !s.deletedAt && (s.completedCount ?? 0) > 0)) {
			mergedUiPrefs = {
				...mergedUiPrefs,
				streakDays: streakInfo.streakDays,
				lastStudyDateLocal: streakInfo.lastStudyDateLocal
			};
		}
	} else if (mergedDailyStats.some((s) => !s.deletedAt && (s.completedCount ?? 0) > 0)) {
		mergedUiPrefs = {
			...createDefaultUserSettings(nowIso),
			streakDays: streakInfo.streakDays,
			lastStudyDateLocal: streakInfo.lastStudyDateLocal
		};
	}

	const stampRow = <T extends { userId?: string | null; syncedAt?: string | null; syncPending?: 0 | 1 }>(
		rows: T[]
	): T[] => {
		if (!hasOwnerOverride && !hasSyncedOverride) return rows;
		return rows.map((r) => ({
			...r,
			...(hasOwnerOverride ? { userId: ownerUserId } : {}),
			...(hasSyncedOverride
				? { syncedAt: syncedAtOverride, syncPending: (syncedAtOverride ? 0 : 1) as 0 | 1 }
				: {})
		}));
	};

	const dataset: StudyDatasetSnapshot = {
		srsCards: stampRow(mergedCards),
		notebooks: stampRow(mergedFolders),
		notebookItems: stampRow(mergedNotes),
		kanjiCopyLogs: stampRow(mergedKanjiLogs),
		examAttempts: stampRow(mergedExams),
		dailyStats: stampRow(mergedDailyStats),
		uiPrefs: mergedUiPrefs
			? {
					...mergedUiPrefs,
					...(hasOwnerOverride ? { userId: ownerUserId } : {}),
					...(hasSyncedOverride
						? { syncedAt: syncedAtOverride, syncPending: (syncedAtOverride ? 0 : 1) as 0 | 1 }
						: {})
				}
			: null,
		srsReviewLogs: stampRow(mergedReviewLogs),
		ghostReviews: stampRow(allGhosts),
		errorBank: stampRow(mergedErrors),
		readingProgress: stampRow(mergedReading),
		aiConversations: stampRow(mergedAi),
		searchHistory: mergedSearch
	};

	const summary = computeUserStudySummary(dataset, now);

	return {
		dataset,
		conflictCount,
		cardIdRemap,
		summary
	};
}

/**
 * Pure binary CRDT / LWW merge operator on StudyDatasetSnapshot (`merge(X, X) = X`).
 */
export function mergeStudyDatasets(
	baseDataset: StudyDatasetSnapshot,
	incomingDataset: StudyDatasetSnapshot,
	options: MergeStudyDatasetsOptions = {}
): StudyDatasetSnapshot {
	return mergeStudyDatasetsWithReport(baseDataset, incomingDataset, options).dataset;
}

/**
 * Converts a local StudyDatasetSnapshot into a wire-compatible SyncPayload for Go `/api/v1/sync`.
 */
export function datasetToSyncPayload(dataset: StudyDatasetSnapshot): SyncPayload {
	const plain = toPlainCloneable(dataset);
	return {
		srsCards: plain.srsCards,
		notebooks: plain.notebooks,
		notebookItems: plain.notebookItems,
		kanjiCopyLogs: plain.kanjiCopyLogs,
		examAttempts: plain.examAttempts,
		dailyStats: plain.dailyStats,
		uiPrefs: plain.uiPrefs ?? undefined,
		srsReviewLogs: plain.srsReviewLogs,
		ghostReviews: plain.ghostReviews,
		errorBank: plain.errorBank,
		readingProgress: plain.readingProgress
	};
}

function asTypedArray<T>(raw: unknown[] | undefined | null): T[] {
	if (!Array.isArray(raw)) return [];
	return toPlainCloneable(raw) as T[];
}

/**
 * Converts a Go `/api/v1/sync` or `/api/v1/sync/pull` SyncPayload into a normalized StudyDatasetSnapshot.
 */
export function syncPayloadToDataset(
	payload: SyncPayload | null | undefined,
	fallbackJlpt: JlptLevel = 'N3'
): StudyDatasetSnapshot {
	if (!payload) return createEmptyStudyDatasetSnapshot();
	let uiPrefs: SyncedUIPrefsRecord | null = null;
	if (payload.uiPrefs && typeof payload.uiPrefs === 'object') {
		const rawPrefs = toPlainCloneable(payload.uiPrefs) as Partial<SyncedUIPrefsRecord>;
		uiPrefs = {
			...createDefaultUserSettings(rawPrefs.updatedAt ?? new Date().toISOString()),
			...rawPrefs,
			id: 'default',
			targetJlptLevel: (rawPrefs.targetJlptLevel as JlptLevel | undefined) ?? fallbackJlpt
		};
	}

	return {
		srsCards: asTypedArray<SrsCard>(payload.srsCards),
		notebooks: asTypedArray<StudyFolder>(payload.notebooks),
		notebookItems: asTypedArray<ItemPersonalNote>(payload.notebookItems),
		kanjiCopyLogs: asTypedArray<KanjiCopybookSession>(payload.kanjiCopyLogs),
		examAttempts: asTypedArray<JlptExamAttempt>(payload.examAttempts),
		dailyStats: asTypedArray<DailyStudySession>(payload.dailyStats),
		uiPrefs,
		srsReviewLogs: asTypedArray<SrsReviewLog>(payload.srsReviewLogs),
		ghostReviews: asTypedArray<GhostReviewItem>(payload.ghostReviews),
		errorBank: asTypedArray<ErrorBankEntry>(payload.errorBank),
		readingProgress: asTypedArray<ReadingArticleProgress>(payload.readingProgress),
		aiConversations: [],
		searchHistory: []
	};
}
