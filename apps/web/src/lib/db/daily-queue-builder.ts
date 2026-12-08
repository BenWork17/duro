import * as wanakana from 'wanakana';
import {
	computeBacklogRescueScore,
	computeRetrievability,
	extractPrimaryKanjiChar,
	MODALITY_LADDER_META,
	selectRecallModalityForCard
} from './fsrs-scheduler';
import { buildSmartMcqOptions, type McqOptionItem } from './phonetic-graph';
import type {
	GhostReviewItem,
	RecallModality,
	SrsCard,
	UserUnifiedSettings
} from './schema';

export type QueueBucketRole = 'due_70' | 'ghost_leech_20' | 'new_graph_10';

export interface ClozePromptSpec {
	promptRubyWithBlank: string;
	fullSentenceRuby: string;
	translationVi: string;
	nuanceHintVi: string;
	acceptedAnswers: string[];
}

export interface StudyQueueItem {
	queueKey: string;
	bucketRole: QueueBucketRole;
	kind: 'srs_card' | 'ghost_review';
	card: SrsCard;
	ghost?: GhostReviewItem;
	modality: RecallModality;
	estimatedSeconds: number;
	retrievabilityPct: number;
	mcqOptions: McqOptionItem[];
	clozeSpec: ClozePromptSpec;
	primaryKanjiChar: string | null;
}

export interface Daily15MinQueuePlan {
	isFrozen: boolean;
	isBacklogRescueActive: boolean;
	overdueBacklogCount: number;
	totalItems: number;
	estimatedMinutes: number;
	quotaBreakdown: {
		dueCount: number;
		ghostLeechCount: number;
		newGraphCount: number;
	};
	items: StudyQueueItem[];
}

function stripRubyMarkup(rubyText: string): string {
	return rubyText.replace(/\[([^\]]+)\]\{[^}]*\}/g, '$1');
}

function normalizeAnswerCandidate(s: string): string {
	return s.replace(/^〜|^~/, '').trim();
}

function escapeRegExp(s: string): string {
	return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildClozePromptForCard(
	card: SrsCard,
	ghost?: GhostReviewItem
): ClozePromptSpec {
	const pool = card.examplesPool ?? [];
	const pickedPoolItem =
		pool.length > 0 ? pool[card.lastExampleSentenceIndex % pool.length] : undefined;

	const rawRuby =
		ghost?.failedPromptContext?.clozeSentenceJp ||
		pickedPoolItem?.jpRuby ||
		card.exampleRuby ||
		`これは[${card.headword}]{${card.reading}}の[例文]{れいぶん}です。`;

	const translationVi =
		ghost?.failedPromptContext?.translationVi ||
		pickedPoolItem?.viText ||
		card.exampleVi ||
		card.meaningVi;

	const nuanceHintVi =
		ghost?.failedPromptContext?.nuanceHintVi ||
		pickedPoolItem?.nuanceHintVi ||
		(card.sinoVi ? `${card.meaningVi} · Hán Việt: ${card.sinoVi}` : card.meaningVi);

	const cleanHeadword = normalizeAnswerCandidate(card.headword);
	const rawReadingTokens = card.reading
		.split(/[・,;/\s]+/)
		.map((t) => normalizeAnswerCandidate(t))
		.filter((t) => t.length > 0);

	const readingTokens: string[] = [];
	for (const tok of rawReadingTokens) {
		const dotStripped = tok.replace(/\./g, '');
		if (dotStripped) readingTokens.push(dotStripped);
		if (tok.includes('.')) {
			const stemOnly = tok.split('.')[0]?.trim() ?? '';
			if (stemOnly) readingTokens.push(stemOnly);
		}
	}

	const cleanReading = readingTokens[0] ?? normalizeAnswerCandidate(card.reading);
	const hiraReadingTokens = readingTokens.map((t) => wanakana.toHiragana(t));
	const romajiReadingTokens = hiraReadingTokens
		.filter((t) => wanakana.isKana(t))
		.map((t) => wanakana.toRomaji(t).toLowerCase())
		.filter((t) => t.length > 0);

	const kanjiStem = cleanHeadword.replace(/[\u3040-\u309f]+$/, '');
	const hasOkurigana = kanjiStem.length > 0 && kanjiStem !== cleanHeadword;

	let blanked = rawRuby;
	if (!blanked.includes('[ _____ ]')) {
		const escapedHead = escapeRegExp(cleanHeadword);
		const rubyTokenRe = cleanHeadword ? new RegExp(`\\[${escapedHead}\\]\\{[^}]*\\}`, 'g') : null;
		const escapedStem = hasOkurigana ? escapeRegExp(kanjiStem) : '';
		const stemInflectedRubyRe = hasOkurigana
			? new RegExp(`\\[${escapedStem}\\]\\{[^}]*\\}[\\u3040-\\u309f]{1,12}`, 'g')
			: null;
		const compoundRubyContainingHeadRe = cleanHeadword
			? new RegExp(`\\[([^\\[\\]]*${escapedHead}[^\\[\\]]*)\\]\\{[^}]*\\}`, 'g')
			: null;
		const plainStemInflectedRe = hasOkurigana
			? new RegExp(`${escapedStem}[\\u3040-\\u309f]{1,12}`, 'g')
			: null;

		if (rubyTokenRe && rubyTokenRe.test(blanked)) {
			rubyTokenRe.lastIndex = 0;
			blanked = blanked.replace(rubyTokenRe, '[ _____ ]');
		} else if (stemInflectedRubyRe && stemInflectedRubyRe.test(blanked)) {
			stemInflectedRubyRe.lastIndex = 0;
			blanked = blanked.replace(stemInflectedRubyRe, '[ _____ ]');
		} else if (compoundRubyContainingHeadRe && compoundRubyContainingHeadRe.test(blanked)) {
			compoundRubyContainingHeadRe.lastIndex = 0;
			blanked = blanked.replace(compoundRubyContainingHeadRe, (_match, base: string) =>
				base.split(cleanHeadword).join('[ _____ ]')
			);
		} else if (plainStemInflectedRe && plainStemInflectedRe.test(blanked)) {
			plainStemInflectedRe.lastIndex = 0;
			blanked = blanked.replace(plainStemInflectedRe, '[ _____ ]');
		} else if (cleanHeadword && blanked.includes(cleanHeadword)) {
			blanked = blanked.replace(cleanHeadword, '[ _____ ]');
		} else if (cleanReading && blanked.includes(cleanReading)) {
			blanked = blanked.replace(cleanReading, '[ _____ ]');
		} else {
			const matchedHira = hiraReadingTokens.find((h) => h.length >= 2 && blanked.includes(h));
			if (matchedHira) {
				blanked = blanked.replace(matchedHira, '[ _____ ]');
			} else {
				blanked = `${blanked}  （→ [ _____ ]）`;
			}
		}
	}

	const accepted = Array.from(
		new Set(
			[
				cleanHeadword,
				card.headword.trim(),
				cleanReading,
				...readingTokens,
				...hiraReadingTokens,
				...romajiReadingTokens,
				stripRubyMarkup(cleanHeadword)
			].filter((v) => v.length > 0)
		)
	);

	return {
		promptRubyWithBlank: blanked,
		fullSentenceRuby: rawRuby.includes('[ _____ ]')
			? rawRuby.replace('[ _____ ]', `[${cleanHeadword}]{${hiraReadingTokens[0] ?? cleanReading}}`)
			: rawRuby,
		translationVi,
		nuanceHintVi,
		acceptedAnswers: accepted
	};
}

/**
 * Compose the scientific "15 Minutes Anti-Forgetting Daily Queue" (~900 seconds, ~20–26 items):
 * - Standard ratio: 70% Due FSRS Cards · 20% Active Ghosts & Leeches · 10% Graph-Linked New Cards
 * - Backlog Rescue ratio: 80% Rescue-ranked Due Cards · 20% Ghosts/Leeches · 0% New Cards (auto-deactivates once backlog <= safe daily threshold)
 * - Dynamic Slot Rollover: unused Ghost/Due slots roll over cleanly up to `maxNewItemsPerDay`
 * - Vacation Freeze: pauses new cards and reports frozen shield status
 */
export function composeDaily15MinSession(params: {
	allCards: SrsCard[];
	activeGhosts: GhostReviewItem[];
	settings: UserUnifiedSettings;
	forceStep?: 1 | 2 | 3 | 4 | 5 | 6;
	folderFilterId?: string | null;
	now?: Date;
}): Daily15MinQueuePlan {
	const now = params.now ?? new Date();
	const nowMs = now.getTime();
	const settings = params.settings;

	const liveCards = params.allCards.filter((c) => {
		if (c.deletedAt || c.isSuspended) return false;
		if (params.folderFilterId && !c.folderIds.includes(params.folderFilterId)) return false;
		return true;
	});

	if (settings.vacationFreeze.isActive && !params.folderFilterId) {
		return {
			isFrozen: true,
			isBacklogRescueActive: false,
			overdueBacklogCount: 0,
			totalItems: 0,
			estimatedMinutes: 0,
			quotaBreakdown: { dueCount: 0, ghostLeechCount: 0, newGraphCount: 0 },
			items: []
		};
	}

	const dueLearnedCards = liveCards.filter(
		(c) => c.state !== 0 && c.reps > 0 && new Date(c.dueAt).getTime() <= nowMs
	);
	const unseenNewCards = liveCards.filter((c) => c.state === 0 || c.reps === 0);

	const dueGhosts = params.activeGhosts.filter((g) => {
		if (g.status !== 'active' || g.deletedAt) return false;
		if (new Date(g.dueAt).getTime() > nowMs) return false;
		if (params.folderFilterId && g.parentCardId) {
			return liveCards.some((c) => c.id === g.parentCardId);
		}
		return true;
	});

	const totalSlotTarget = Math.max(10, Math.min(28, settings.dailyCardTarget || 24));
	const safeBacklogThreshold = Math.round(totalSlotTarget * 0.7);
	const overdueBacklogCount = dueLearnedCards.length;
	const isBacklogRescueActive =
		(settings.backlogRescueMode !== 'off' && overdueBacklogCount > safeBacklogThreshold) ||
		overdueBacklogCount > 45;

	const baseDueQuota = Math.round(totalSlotTarget * (isBacklogRescueActive ? 0.8 : 0.7));
	const ghostLeechQuota = Math.round(totalSlotTarget * 0.2);
	const maxNewPerDay = settings.maxNewItemsPerDay > 0 ? settings.maxNewItemsPerDay : 5;
	const baseNewGraphQuota = isBacklogRescueActive
		? 0
		: Math.min(maxNewPerDay, Math.max(2, totalSlotTarget - baseDueQuota - ghostLeechQuota));

	// 1. Rank 70% Due FSRS Cards: prioritize optimal Retrievability window (close to desiredRetention or rescue score)
	const sortedDue = [...dueLearnedCards].sort((a, b) => {
		if (isBacklogRescueActive) {
			return computeBacklogRescueScore(b, now) - computeBacklogRescueScore(a, now);
		}
		const rA = computeRetrievability(a, now);
		const rB = computeRetrievability(b, now);
		return Math.abs(rA - 0.88) - Math.abs(rB - 0.88);
	});

	// Separate Leech cards due today into the 20% Ghost/Leech clinical interleaving bucket
	const dueRegular: SrsCard[] = [];
	const dueLeeches: SrsCard[] = [];
	for (const c of sortedDue) {
		if (c.isLeech && dueLeeches.length < Math.max(2, Math.floor(ghostLeechQuota / 2))) {
			dueLeeches.push(c);
		} else {
			dueRegular.push(c);
		}
	}

	// 2. Build 20% Ghost + Leech items first so unused slots roll over dynamically
	const cardById = new Map(liveCards.map((c) => [c.id, c]));
	const cardByTarget = new Map(liveCards.map((c) => [`${c.targetType}:${c.targetId}`, c]));

	const pickedGhosts = dueGhosts.slice(0, ghostLeechQuota);
	const remainingLeechSlots = Math.max(0, ghostLeechQuota - pickedGhosts.length);
	const pickedLeechCards = dueLeeches.slice(0, remainingLeechSlots);
	const unusedGhostSlots = Math.max(
		0,
		ghostLeechQuota - pickedGhosts.length - pickedLeechCards.length
	);

	const pickedDue = dueRegular.slice(0, baseDueQuota + unusedGhostSlots);

	// 3. Build 10% Graph-Linked New Cards with Dynamic Slot Rollover up to `maxNewItemsPerDay`
	const activePhoneticClusters = new Set(
		pickedDue.map((c) => c.phoneticClusterId).filter(Boolean)
	);
	const activeGrammarAxes = new Set(pickedDue.map((c) => c.grammarAxis).filter(Boolean));

	const rankedNew = [...unseenNewCards].sort((a, b) => {
		const scoreA =
			(a.phoneticClusterId && activePhoneticClusters.has(a.phoneticClusterId) ? 20 : 0) +
			(a.grammarAxis && activeGrammarAxes.has(a.grammarAxis) ? 15 : 0);
		const scoreB =
			(b.phoneticClusterId && activePhoneticClusters.has(b.phoneticClusterId) ? 20 : 0) +
			(b.grammarAxis && activeGrammarAxes.has(b.grammarAxis) ? 15 : 0);
		return scoreB - scoreA;
	});

	const remainingTotalSlots = Math.max(
		0,
		totalSlotTarget - pickedDue.length - pickedGhosts.length - pickedLeechCards.length
	);
	const effectiveNewQuota = isBacklogRescueActive
		? 0
		: Math.min(maxNewPerDay, Math.max(baseNewGraphQuota, remainingTotalSlots));
	const pickedNew = rankedNew.slice(0, effectiveNewQuota);

	const siblingPool = liveCards.map((c) => ({
		id: c.id,
		targetType: c.targetType,
		headword: c.headword,
		reading: c.reading,
		sinoVi: c.sinoVi,
		meaningVi: c.meaningVi
	}));

	const toCardQueueItem = (card: SrsCard, bucketRole: QueueBucketRole): StudyQueueItem => {
		const modality = selectRecallModalityForCard(card, {
			silentCommuteMode: settings.silentCommuteMode,
			typingFallbackForKanji: settings.typingFallbackForKanji,
			forceStep: params.forceStep
		});
		const r = card.reps === 0 ? 0 : Math.round(computeRetrievability(card, now) * 100);
		return {
			queueKey: `card:${card.id}`,
			bucketRole,
			kind: 'srs_card',
			card,
			modality,
			estimatedSeconds: MODALITY_LADDER_META[modality].estimatedSeconds,
			retrievabilityPct: r,
			mcqOptions: buildSmartMcqOptions(
				{
					id: card.id,
					targetType: card.targetType,
					headword: card.headword,
					reading: card.reading,
					sinoVi: card.sinoVi,
					meaningVi: card.meaningVi,
					confusableHint: card.confusableHint
				},
				siblingPool
			),
			clozeSpec: buildClozePromptForCard(card),
			primaryKanjiChar: extractPrimaryKanjiChar(card.headword)
		};
	};

	const toGhostQueueItem = (ghost: GhostReviewItem): StudyQueueItem => {
		const parent =
			(ghost.parentCardId ? cardById.get(ghost.parentCardId) : undefined) ??
			cardByTarget.get(`${ghost.targetType}:${ghost.targetId}`);

		const syntheticCard: SrsCard =
			parent ?? {
				id: ghost.parentCardId ?? ghost.id,
				userId: null,
				createdAt: ghost.createdAt,
				updatedAt: ghost.updatedAt,
				syncedAt: null,
				deletedAt: null,
				version: 1,
				targetType: ghost.targetType,
				targetId: ghost.targetId,
				headword: ghost.headword,
				reading: ghost.reading ?? '',
				meaningVi: ghost.meaningVi,
				sinoVi: ghost.sinoVi,
				jlptLevel: 'N4',
				folderIds: [],
				tags: ['Ghost'],
				dueAt: ghost.dueAt,
				stability: 2,
				difficulty: 6.5,
				elapsedDays: 0,
				scheduledDays: 1,
				learningSteps: 0,
				reps: 1,
				lapses: 1,
				state: 3,
				lastReviewAt: ghost.updatedAt,
				lastModality: 'cloze_context',
				lastExampleSentenceIndex: 0,
				kanjiWriteMasteryScore: 60,
				aiUsageVerifiedCount: 0,
				totalWrongCount: 1,
				isLeech: false,
				leechFlaggedAt: null,
				leechResolvedCount: 0,
				confusedWithIds: [],
				personalMnemonicVi: null,
				isSuspended: false
			};

		const modality: RecallModality = params.forceStep
			? selectRecallModalityForCard(syntheticCard, {
					silentCommuteMode: settings.silentCommuteMode,
					typingFallbackForKanji: settings.typingFallbackForKanji,
					forceStep: params.forceStep
				})
			: ghost.failedPromptContext?.clozeSentenceJp
				? 'cloze_context'
				: 'mcq_smart';

		return {
			queueKey: `ghost:${ghost.id}`,
			bucketRole: 'ghost_leech_20',
			kind: 'ghost_review',
			card: syntheticCard,
			ghost,
			modality,
			estimatedSeconds: MODALITY_LADDER_META[modality].estimatedSeconds,
			retrievabilityPct: 74,
			mcqOptions: buildSmartMcqOptions(
				{
					id: syntheticCard.id,
					targetType: syntheticCard.targetType,
					headword: syntheticCard.headword,
					reading: syntheticCard.reading,
					sinoVi: syntheticCard.sinoVi,
					meaningVi: syntheticCard.meaningVi,
					confusableHint: syntheticCard.confusableHint
				},
				siblingPool
			),
			clozeSpec: buildClozePromptForCard(syntheticCard, ghost),
			primaryKanjiChar: extractPrimaryKanjiChar(syntheticCard.headword)
		};
	};

	const dueItems = pickedDue.map((c) => toCardQueueItem(c, 'due_70'));
	const ghostLeechItems: StudyQueueItem[] = [
		...pickedGhosts.map(toGhostQueueItem),
		...pickedLeechCards.map((c) => toCardQueueItem(c, 'ghost_leech_20'))
	];
	const newItems = pickedNew.map((c) => toCardQueueItem(c, 'new_graph_10'));

	// Interleave Ghosts & Leeches smoothly after every ~2-3 Due items (Cognitive Interleaving)
	const interleaved: StudyQueueItem[] = [];
	let gIdx = 0;
	for (let i = 0; i < dueItems.length; i++) {
		interleaved.push(dueItems[i]!);
		if ((i + 1) % 2 === 0 && gIdx < ghostLeechItems.length) {
			interleaved.push(ghostLeechItems[gIdx++]!);
		}
	}
	while (gIdx < ghostLeechItems.length) {
		interleaved.push(ghostLeechItems[gIdx++]!);
	}
	interleaved.push(...newItems);

	// Trim to ~900 seconds (~15 minutes) budget if needed while preserving >= 1 item when available
	const maxBudgetSeconds = (settings.dailyHabitMinutes || 15) * 60 + 60;
	const budgeted: StudyQueueItem[] = [];
	let accSeconds = 0;
	for (const item of interleaved) {
		if (budgeted.length > 0 && accSeconds + item.estimatedSeconds > maxBudgetSeconds) {
			break;
		}
		budgeted.push(item);
		accSeconds += item.estimatedSeconds;
	}

	const finalDueCount = budgeted.filter((i) => i.bucketRole === 'due_70').length;
	const finalGhostCount = budgeted.filter((i) => i.bucketRole === 'ghost_leech_20').length;
	const finalNewCount = budgeted.filter((i) => i.bucketRole === 'new_graph_10').length;

	return {
		isFrozen: false,
		isBacklogRescueActive,
		overdueBacklogCount,
		totalItems: budgeted.length,
		estimatedMinutes: budgeted.length === 0 ? 0 : Math.max(1, Math.round(accSeconds / 60)),
		quotaBreakdown: {
			dueCount: finalDueCount,
			ghostLeechCount: finalGhostCount,
			newGraphCount: finalNewCount
		},
		items: budgeted
	};
}
