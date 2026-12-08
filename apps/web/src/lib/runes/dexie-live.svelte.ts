import { browser } from '$app/environment';
import { liveQuery } from 'dexie';
import { createSubscriber, SvelteDate, SvelteMap, SvelteSet } from 'svelte/reactivity';
import {
	createDefaultUserSettings,
	duroDb,
	ensureInitialDemoStudyData,
	hasIndexedDb,
	type DashboardLearningStats,
	type DashboardRecentItem,
	type DashboardWeeklyBar,
	type ErrorBankEntry,
	type GhostReviewItem,
	type SrsCard,
	type StudyFolder,
	type UserUnifiedSettings
} from '$db/duro-db';
import {
	computeMasteryVisualState,
	computeRetrievability,
	KANJI_CHAR_RE
} from '$db/fsrs-scheduler';

export interface LiveDexieResult<T> {
	readonly current: T;
	readonly isLoading: boolean;
	readonly error: unknown;
}

export function useLiveDexie<T>(
	querier: () => Promise<T> | T,
	initialValue: T
): { readonly current: T; readonly isLoading: boolean; readonly error: unknown } {
	let value = $state.raw<T>(initialValue);
	let loading = $state(browser && hasIndexedDb());
	let err = $state<unknown>(null);

	const subscribe = createSubscriber((update) => {
		if (!browser || !hasIndexedDb()) return () => {};

		loading = true;
		let cancelled = false;
		let sub: { unsubscribe(): void } | null = null;

		void ensureInitialDemoStudyData()
			.catch(() => {})
			.then(() => {
				if (cancelled) return;
				const observable = liveQuery(() => querier());
				sub = observable.subscribe({
					next: (result) => {
						if (cancelled) return;
						value = result;
						loading = false;
						err = null;
						update();
					},
					error: (e) => {
						if (cancelled) return;
						err = e;
						loading = false;
						update();
					}
				});
			});

		return () => {
			cancelled = true;
			sub?.unsubscribe();
		};
	});

	return {
		get current(): T {
			subscribe();
			return value;
		},
		get isLoading(): boolean {
			subscribe();
			return loading;
		},
		get error(): unknown {
			subscribe();
			return err;
		}
	};
}

export function useDexieLiveQuery<T, D>(
	getDeps: () => D,
	querier: (deps: D) => Promise<T> | T,
	initialValue: T
): LiveDexieResult<T> {
	let value = $state.raw<T>(initialValue);
	let loading = $state(browser && hasIndexedDb());
	let err = $state<unknown>(null);

	const subscribe = createSubscriber((update) => {
		if (!browser || !hasIndexedDb()) return () => {};

		const cleanupRoot = $effect.root(() => {
			$effect(() => {
				const depsSnapshot = getDeps();
				loading = true;
				let cancelled = false;
				let sub: { unsubscribe(): void } | null = null;

				void ensureInitialDemoStudyData()
					.catch(() => {})
					.then(() => {
						if (cancelled) return;
						const observable = liveQuery(() => querier(depsSnapshot));
						sub = observable.subscribe({
							next: (result) => {
								if (cancelled) return;
								value = result;
								loading = false;
								err = null;
								update();
							},
							error: (e) => {
								if (cancelled) return;
								err = e;
								loading = false;
								update();
							}
						});
					});

				return () => {
					cancelled = true;
					sub?.unsubscribe();
				};
			});
		});

		return cleanupRoot;
	});

	return {
		get current(): T {
			subscribe();
			return value;
		},
		get isLoading(): boolean {
			subscribe();
			return loading;
		},
		get error(): unknown {
			subscribe();
			return err;
		}
	};
}

const JLPT_TARGETS: Record<string, { vocab: number; kanji: number }> = {
	N5: { vocab: 800, kanji: 103 },
	N4: { vocab: 1500, kanji: 300 },
	N3: { vocab: 3750, kanji: 650 },
	N2: { vocab: 6000, kanji: 1000 },
	N1: { vocab: 10000, kanji: 2136 }
};

const VI_WEEKDAY_LABELS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'] as const;

function formatLocalDate(d: Date): string {
	const yyyy = d.getFullYear();
	const mm = String(d.getMonth() + 1).padStart(2, '0');
	const dd = String(d.getDate()).padStart(2, '0');
	return `${yyyy}-${mm}-${dd}`;
}

function computeActiveFreezeOffsetMs(settings: UserUnifiedSettings, nowMs: number): number {
	if (!settings.vacationFreeze?.isActive || !settings.vacationFreeze.startedAt) return 0;
	const maxAllowedMs =
		Math.min(14, Math.max(1, settings.vacationFreeze.plannedDays || 3)) * 86_400_000;
	const startedMs = Date.parse(settings.vacationFreeze.startedAt);
	if (!Number.isFinite(startedMs)) return 0;
	return Math.min(maxAllowedMs, Math.max(0, nowMs - startedMs));
}

export const INITIAL_DASHBOARD_STATS: DashboardLearningStats = {
	targetJlpt: 'N3',
	jlptProgressPct: 38,
	streakDays: 6,
	retentionPct: 91,
	dueCount: 4,
	ghostCount: 2,
	leechCount: 2,
	blindKanjiDueCount: 2,
	vocabMasteredCount: 2,
	vocabTotalTarget: 80,
	kanjiPracticedCount: 3,
	kanjiTotalTarget: 45,
	weeklyBars: [
		{ dayLabel: 'T2', completed: 18, target: 24 },
		{ dayLabel: 'T3', completed: 24, target: 24 },
		{ dayLabel: 'T4', completed: 21, target: 24 },
		{ dayLabel: 'T5', completed: 25, target: 24 },
		{ dayLabel: 'T6', completed: 19, target: 24 },
		{ dayLabel: 'T7', completed: 26, target: 24 },
		{ dayLabel: 'CN', completed: 8, target: 24 }
	],
	recentItems: [
		{
			targetType: 'vocab',
			targetId: 'vocab_seisan',
			headword: '精算',
			reading: 'せいさん',
			sinoVi: 'TINH TOÁN',
			jlptLevel: 'N3',
			meaningVi: 'Quyết toán, thanh toán chi phí'
		},
		{
			targetType: 'grammar',
			targetId: 'gram_okagede',
			headword: '〜おかげで',
			reading: 'おかげで',
			jlptLevel: 'N3',
			meaningVi: 'Nhờ có / Nhờ ơn... (kết quả tích cực)'
		},
		{
			targetType: 'vocab',
			targetId: 'vocab_seiten',
			headword: '晴天',
			reading: 'せいてん',
			sinoVi: 'TÌNH THIÊN',
			jlptLevel: 'N4',
			meaningVi: 'Trời quang mây tạnh, nắng đẹp'
		}
	]
};

let sharedDashboardStats: LiveDexieResult<DashboardLearningStats> | null = null;

export function useDashboardLearningStats(): LiveDexieResult<DashboardLearningStats> {
	if (browser && sharedDashboardStats) {
		return sharedDashboardStats;
	}

	const instance = useLiveDexie<DashboardLearningStats>(async () => {
		const now = new SvelteDate();
		const nowMs = now.getTime();

		const [settingsRaw, allCards, allGhosts, allErrors, sessions, copybooks, recentSearches] =
			await Promise.all([
				duroDb.userSettings.get('default'),
				duroDb.srsCards.toArray(),
				duroDb.ghostReviews.where('status').equals('active').toArray(),
				duroDb.errorBank.toArray(),
				duroDb.dailySessions.toArray(),
				duroDb.kanjiCopybookSessions.toArray(),
				duroDb.searchHistory.orderBy('searchedAt').reverse().limit(6).toArray()
			]);

		const settings = settingsRaw ?? createDefaultUserSettings();
		const isFrozen = Boolean(settings.vacationFreeze?.isActive);
		const activeFreezeMs = computeActiveFreezeOffsetMs(settings, nowMs);

		const activeCards = allCards.filter((c) => !c.deletedAt && !c.isSuspended);
		const learnedCards = activeCards.filter((c) => c.state !== 0 && c.reps > 0);

		const dueCards = isFrozen
			? []
			: learnedCards.filter((c) => Date.parse(c.dueAt) <= nowMs);
		const dueGhosts = isFrozen
			? []
			: allGhosts.filter((g) => !g.deletedAt && Date.parse(g.dueAt) <= nowMs);

		const leechIds = new SvelteSet<string>();
		for (const c of activeCards) {
			if (c.isLeech) leechIds.add(`${c.targetType}:${c.targetId}`);
		}
		for (const e of allErrors) {
			if (!e.deletedAt && e.isLeech) leechIds.add(`${e.targetType}:${e.targetId}`);
		}

		const blindKanjiDueCount = dueCards.filter(
			(c) =>
				(c.targetType === 'kanji' || KANJI_CHAR_RE.test(c.headword)) &&
				c.kanjiWriteMasteryScore < 80
		).length;

		const retentionPct =
			learnedCards.length > 0
				? Math.round(
						(learnedCards.reduce(
							(sum, c) => sum + computeRetrievability(c, now, activeFreezeMs),
							0
						) /
							learnedCards.length) *
							100
					)
				: 90;

		const vocabAndGrammarLearned = learnedCards.filter(
			(c) => c.targetType === 'vocab' || c.targetType === 'grammar'
		).length;

		const practicedKanjiSet = new SvelteSet<string>();
		for (const cb of copybooks) {
			if (cb.completedCells > 0) practicedKanjiSet.add(cb.kanji);
		}
		for (const c of learnedCards) {
			if (c.targetType === 'kanji' && c.kanjiWriteMasteryScore >= 70) {
				practicedKanjiSet.add(c.headword);
			}
		}

		const targetMeta = JLPT_TARGETS[settings.targetJlptLevel] ?? JLPT_TARGETS.N3!;
		const mvpVocabTarget = Math.max(80, activeCards.length * 4);
		const mvpKanjiTarget = 45;

		const progressRatio = Math.min(
			1,
			0.55 * (learnedCards.length / Math.max(12, activeCards.length)) +
				0.25 * (practicedKanjiSet.size / Math.max(8, mvpKanjiTarget / 3)) +
				0.2 * (retentionPct / 100)
		);
		const jlptProgressPct = Math.max(12, Math.min(98, Math.round(progressRatio * 100)));

		const sessionByDate = new SvelteMap(sessions.map((s) => [s.studyDateLocal, s]));
		const dailyTarget = settings.dailyCardTarget || 24;
		const weeklyBars: DashboardWeeklyBar[] = [];
		for (let i = 6; i >= 0; i--) {
			const d = new SvelteDate(nowMs - i * 86_400_000);
			const dStr = formatLocalDate(d);
			const sess = sessionByDate.get(dStr);
			weeklyBars.push({
				dayLabel: i === 0 ? 'H.nay' : (VI_WEEKDAY_LABELS[d.getDay()] ?? 'T2'),
				dateLocal: dStr,
				completed: sess?.completedCount ?? 0,
				target: sess?.targetCount ?? dailyTarget
			});
		}

		const recentItems: DashboardRecentItem[] = [];
		const seenRecent = new SvelteSet<string>();

		for (const h of recentSearches) {
			const resolvedType =
				h.targetType ?? (h.tab === 'kanji' || h.tab === 'grammar' ? h.tab : 'vocab');
			const resolvedHeadword = h.headword ?? h.query;
			const key = `${resolvedType}:${resolvedHeadword}`;
			if (seenRecent.has(key)) continue;
			seenRecent.add(key);
			recentItems.push({
				targetType: resolvedType,
				targetId: h.targetId ?? h.query,
				headword: resolvedHeadword,
				reading: h.reading ?? '',
				sinoVi: h.sinoVi,
				jlptLevel: h.jlptLevel,
				meaningVi: h.summaryVi ?? 'Đã tra cứu gần đây'
			});
		}

		const sortedCardsByRecent = [...activeCards].sort((a, b) =>
			b.updatedAt.localeCompare(a.updatedAt)
		);
		for (const c of sortedCardsByRecent) {
			if (recentItems.length >= 6) break;
			const key = `${c.targetType}:${c.headword}`;
			if (seenRecent.has(key)) continue;
			seenRecent.add(key);
			recentItems.push({
				targetType: c.targetType,
				targetId: c.targetId,
				headword: c.headword,
				reading: c.reading,
				sinoVi: c.sinoVi,
				jlptLevel: c.jlptLevel ?? undefined,
				meaningVi: c.meaningVi
			});
		}

		void targetMeta;

		return {
			targetJlpt: settings.targetJlptLevel,
			jlptProgressPct,
			streakDays: settings.streakDays,
			retentionPct,
			dueCount: dueCards.length,
			ghostCount: dueGhosts.length,
			leechCount: leechIds.size,
			blindKanjiDueCount,
			vocabMasteredCount: vocabAndGrammarLearned,
			vocabTotalTarget: mvpVocabTarget,
			kanjiPracticedCount: practicedKanjiSet.size,
			kanjiTotalTarget: mvpKanjiTarget,
			weeklyBars,
			recentItems
		};
	}, INITIAL_DASHBOARD_STATS);

	if (browser) {
		sharedDashboardStats = instance;
	}
	return instance;
}

export interface StudyWorkspaceSnapshot {
	settings: UserUnifiedSettings;
	folders: StudyFolder[];
	cards: SrsCard[];
	activeGhosts: GhostReviewItem[];
	queuedGhostCount: number;
	slainGhostCount: number;
	errors: ErrorBankEntry[];
	dueCardCount: number;
	dueGhostCount: number;
	activeLeechCount: number;
	masteryCounts: {
		unseen: number;
		learning: number;
		memorizing: number;
		fading_due: number;
		mastered: number;
	};
}

export const INITIAL_STUDY_WORKSPACE: StudyWorkspaceSnapshot = {
	settings: createDefaultUserSettings(),
	folders: [],
	cards: [],
	activeGhosts: [],
	queuedGhostCount: 0,
	slainGhostCount: 0,
	errors: [],
	dueCardCount: 0,
	dueGhostCount: 0,
	activeLeechCount: 0,
	masteryCounts: {
		unseen: 0,
		learning: 0,
		memorizing: 0,
		fading_due: 0,
		mastered: 0
	}
};

export function useStudyWorkspaceLive() {
	return useLiveDexie<StudyWorkspaceSnapshot>(async () => {
		const now = new SvelteDate();
		const nowMs = now.getTime();
		const [settingsRaw, foldersRaw, cardsRaw, ghostsRaw, errorsRaw] = await Promise.all([
			duroDb.userSettings.get('default'),
			duroDb.studyFolders.orderBy('sortOrder').toArray(),
			duroDb.srsCards.toArray(),
			duroDb.ghostReviews.toArray(),
			duroDb.errorBank.toArray()
		]);

		const settings = settingsRaw ?? createDefaultUserSettings();
		const isFrozen = Boolean(settings.vacationFreeze?.isActive);
		const activeFreezeMs = computeActiveFreezeOffsetMs(settings, nowMs);

		const folders = foldersRaw.filter((f) => !f.deletedAt);
		const cards = cardsRaw.filter((c) => !c.deletedAt);
		const activeGhosts = ghostsRaw.filter((g) => !g.deletedAt && g.status === 'active');
		const queuedGhostCount = ghostsRaw.filter((g) => !g.deletedAt && g.status === 'queued').length;
		const slainGhostCount = ghostsRaw.filter((g) => !g.deletedAt && g.status === 'slain').length;
		const errors = errorsRaw
			.filter((e) => !e.deletedAt)
			.sort((a, b) => b.occurrenceCount - a.occurrenceCount);

		const dueCardCount = isFrozen
			? 0
			: cards.filter(
					(c) =>
						!c.isSuspended && c.state !== 0 && c.reps > 0 && Date.parse(c.dueAt) <= nowMs
				).length;

		const dueGhostCount = isFrozen
			? 0
			: activeGhosts.filter((g) => Date.parse(g.dueAt) <= nowMs).length;

		const leechTargetSet = new SvelteSet<string>();
		for (const c of cards) {
			if (!c.isSuspended && c.isLeech) leechTargetSet.add(`${c.targetType}:${c.targetId}`);
		}
		for (const e of errors) {
			if (e.isLeech) leechTargetSet.add(`${e.targetType}:${e.targetId}`);
		}
		const activeLeechCount = leechTargetSet.size;

		const ghostTargetSet = new SvelteSet(
			activeGhosts.map((g) => `${g.targetType}:${g.targetId}`)
		);
		const masteryCounts = {
			unseen: 0,
			learning: 0,
			memorizing: 0,
			fading_due: 0,
			mastered: 0
		};

		for (const c of cards) {
			if (c.isSuspended) continue;
			const st = computeMasteryVisualState(
				c,
				ghostTargetSet.has(`${c.targetType}:${c.targetId}`),
				now,
				activeFreezeMs
			);
			masteryCounts[st]++;
		}

		return {
			settings,
			folders,
			cards,
			activeGhosts,
			queuedGhostCount,
			slainGhostCount,
			errors,
			dueCardCount,
			dueGhostCount,
			activeLeechCount,
			masteryCounts
		};
	}, INITIAL_STUDY_WORKSPACE);
}
