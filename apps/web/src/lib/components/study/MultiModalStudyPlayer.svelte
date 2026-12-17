<script lang="ts">
	import { browser } from '$app/environment';
	import { beforeNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import InlineBlindCopybook from '$components/kanji/InlineBlindCopybook.svelte';
	import type { StudyQueueItem } from '$db/daily-queue-builder';
	import {
		KANJI_CHAR_RE,
		submitGhostReview,
		submitSrsCardReview,
		updateUserSettings,
		type FsrsGradeNum,
		type RecallModality,
		type UserUnifiedSettings
	} from '$db/duro-db';
	import {
		deriveFsrsRatingFromCopybook,
		evaluateTelemetryGrade,
		isEasyLockedByTelemetry,
		MODALITY_LADDER_META,
		previewNextIntervalsVi
	} from '$db/fsrs-scheduler';
	import { cancelJapaneseSpeech, speakJapaneseText } from '$japanese/tts';
	import { aiDrawer } from '$runes/ai-drawer.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import {
		ArrowRight,
		Bot,
		Brain,
		CheckCircle2,
		Clock,
		Eye,
		FileText,
		Flame,
		Gauge,
		Ghost,
		Headphones,
		Keyboard,
		Languages,
		Lightbulb,
		Lock,
		LogOut,
		PenTool,
		RotateCcw,
		Scale,
		SlidersHorizontal,
		Sparkles,
		Sprout,
		Volume2,
		VolumeX,
		XCircle
	} from '@lucide/svelte';
	import * as wanakana from 'wanakana';
	import StudyRubyText from './StudyRubyText.svelte';

	interface Props {
		items: StudyQueueItem[];
		settings: UserUnifiedSettings;
		sessionTitleVi?: string;
		onExitSession?: () => void;
	}

	let {
		items,
		settings,
		sessionTitleVi = 'Chu trình 15 Phút Chống Quên (70% Due · 20% Ghost/Leech · 10% Mới)',
		onExitSession
	}: Props = $props();

	const MAX_CARD_TELEMETRY_MS = 90_000;

	// Freeze queue snapshot at session start so reactive Dexie updates while grading don't skip items mid-card
	let sessionQueue = $state.raw<StudyQueueItem[]>([]);
	let initializedSnapshot = $state(false);

	$effect(() => {
		if (!initializedSnapshot && items.length > 0) {
			sessionQueue = [...items];
			initializedSnapshot = true;
		}
	});

	// Cancel Web Speech TTS cleanly when leaving MultiModalStudyPlayer
	$effect(() => {
		return () => {
			cancelJapaneseSpeech();
		};
	});

	beforeNavigate(() => {
		cancelJapaneseSpeech();
	});

	let currentIndex = $state(0);
	let completedCount = $state(0);
	let correctCount = $state(0);
	let slainGhostsInSession = $state(0);
	let confirmingExit = $state(false);

	// Flashcard (Step 2) customizable front-face options
	let showFaceCustomizer = $state(false);
	let frontShowKana = $state(false);
	let frontShowHanViet = $state(true);
	let frontShowExample = $state(false);
	let isFlashcardFlipped = $state(false);

	// Per-card interactive & telemetry state
	let modalityOverride = $state<RecallModality | null>(null);
	let lastTickAtMs = $state(Date.now());
	let elapsedMs = $state(0);
	let hintsUsedCount = $state(0);
	let audioSlowUsed = $state(false);
	let countedFrontKanaOnCard = $state(false);
	let editsCount = $state(0);
	let copybookCommittedForCard = $state(false);

	// MCQ / Cloze / Dictation / AI production answers
	let selectedMcqOptionId = $state<string | null>(null);
	let typedInput = $state('');
	let answerEvaluated = $state(false);
	let wasObjectiveCorrect = $state(false);
	let hintMessageVi = $state<string | null>(null);
	let copybookDoneMessageVi = $state<string | null>(null);
	let submitting = $state(false);

	const currentItem = $derived(sessionQueue[currentIndex] ?? null);
	const isSessionComplete = $derived(
		initializedSnapshot && sessionQueue.length > 0 && currentIndex >= sessionQueue.length
	);

	const sessionAiCardsParam = $derived(
		Array.from(new Set(sessionQueue.map((it) => it.card.id)))
			.slice(0, 6)
			.join(',')
	);

	const activeModality = $derived<RecallModality>(
		modalityOverride ?? currentItem?.modality ?? 'flashcard_jp_vi'
	);
	const modalityMeta = $derived(MODALITY_LADDER_META[activeModality]);

	function syncActiveElapsedMs() {
		const nowMs = Date.now();
		if (browser && typeof document !== 'undefined' && document.visibilityState === 'hidden') {
			lastTickAtMs = nowMs;
			return;
		}
		const delta = Math.max(0, nowMs - lastTickAtMs);
		lastTickAtMs = nowMs;
		elapsedMs = Math.min(MAX_CARD_TELEMETRY_MS, elapsedMs + delta);
	}

	// Lightweight 1s stopwatch for Hybrid Telemetry (> 12s Easy lock, pauses when tab is hidden, capped at 90s)
	$effect(() => {
		if (!browser || !currentItem || answerEvaluated || isFlashcardFlipped) return;
		lastTickAtMs = Date.now();

		const handleVisibilityChange = () => {
			const nowMs = Date.now();
			if (document.visibilityState === 'hidden') {
				const delta = Math.max(0, nowMs - lastTickAtMs);
				elapsedMs = Math.min(MAX_CARD_TELEMETRY_MS, elapsedMs + delta);
				lastTickAtMs = nowMs;
			} else {
				lastTickAtMs = nowMs;
			}
		};

		document.addEventListener('visibilitychange', handleVisibilityChange);
		const timer = setInterval(() => {
			syncActiveElapsedMs();
		}, 1000);

		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', handleVisibilityChange);
		};
	});

	const easyLockStatus = $derived(
		isEasyLockedByTelemetry({
			responseTimeMs: elapsedMs,
			hintsUsedCount,
			editsCount
		})
	);

	const telemetryEval = $derived(
		evaluateTelemetryGrade({
			isCorrect: answerEvaluated ? wasObjectiveCorrect : true,
			responseTimeMs: elapsedMs,
			hintsUsedCount,
			editsCount,
			cardStabilityDays: currentItem?.card.stability ?? 0,
			modality: activeModality
		})
	);

	const intervalPreview = $derived(
		currentItem
			? previewNextIntervalsVi(currentItem.card, new Date(), settings.desiredRetention || 0.9)
			: { 1: '10 phút', 2: '1 ngày', 3: '4 ngày', 4: '14 ngày' }
	);

	const kanaConvertedPreview = $derived.by(() => {
		const raw = typedInput.trim();
		if (!raw || !/[a-zA-Z]/.test(raw)) return '';
		return wanakana.toHiragana(raw, { IMEMode: true });
	});

	function playStudySpeech(rawOrRubyText: string, customRate?: number) {
		speakJapaneseText(rawOrRubyText, {
			rate: customRate ?? uiPrefs.ttsRate,
			voiceURI: uiPrefs.ttsVoiceURI
		});
	}

	function resetPerCardState() {
		modalityOverride = null;
		lastTickAtMs = Date.now();
		elapsedMs = 0;
		hintsUsedCount = frontShowKana ? 1 : 0;
		audioSlowUsed = false;
		countedFrontKanaOnCard = frontShowKana;
		editsCount = 0;
		copybookCommittedForCard = false;
		isFlashcardFlipped = false;
		selectedMcqOptionId = null;
		typedInput = '';
		answerEvaluated = false;
		wasObjectiveCorrect = false;
		hintMessageVi = null;
		copybookDoneMessageVi = null;
	}

	// Auto-play Japanese audio on Step 4 (Audio Dictation) when card opens
	$effect(() => {
		if (
			browser &&
			currentItem &&
			activeModality === 'audio_dictation' &&
			!settings.silentCommuteMode &&
			!answerEvaluated
		) {
			playStudySpeech(currentItem.card.headword);
			return () => {
				cancelJapaneseSpeech();
			};
		}
	});

	function speakTarget(rate?: number) {
		if (!currentItem) return;
		const text =
			activeModality === 'cloze_context' && answerEvaluated
				? currentItem.clozeSpec.fullSentenceRuby
				: currentItem.card.headword;
		playStudySpeech(text, rate);
	}

	function revealPedagogicalHint() {
		if (!currentItem) return;
		hintsUsedCount += 1;
		const c = currentItem.card;
		const firstKana = c.reading.trim().slice(0, 1);
		const parts: string[] = [];
		if (c.sinoVi) parts.push(`Âm Hán Việt: ${c.sinoVi}`);
		if (firstKana) parts.push(`Khởi âm Kana: 「${firstKana}…」`);
		if (c.confusableHint) parts.push(`Lưu ý: ${c.confusableHint.distinctionTipVi}`);
		hintMessageVi = parts.join(' · ') || `Nghĩa gợi mở: ${c.meaningVi}`;
	}

	function handleMcqSelect(optionId: string, isCorrect: boolean) {
		if (answerEvaluated || !currentItem) return;
		syncActiveElapsedMs();
		selectedMcqOptionId = optionId;
		wasObjectiveCorrect = isCorrect;
		answerEvaluated = true;
		playStudySpeech(currentItem.card.headword);
	}

	function evaluateStep6Sentence(
		sentenceRaw: string,
		card: StudyQueueItem['card']
	): boolean {
		const compact = sentenceRaw.replace(/[\s。、！？「」『』（）・〜~…ー,.!?]/g, '');
		if (!compact || /[a-zA-Z]/.test(compact)) return false;

		const cleanHead = card.headword.replace(/^〜|^~/, '').trim();
		const readingVariants = card.reading
			.split(/[・,;/\s]+/)
			.map((t) => wanakana.toHiragana(t.replace(/^〜|^~|\./g, '').trim()))
			.filter((t) => t.length > 0);

		const kanjiPrefix = cleanHead.replace(/[\u3040-\u309f]+$/, '');
		const isInflectableWord = kanjiPrefix.length > 0 && kanjiPrefix !== cleanHead;

		let matchedSpan = '';
		if (cleanHead && sentenceRaw.includes(cleanHead)) {
			matchedSpan = cleanHead;
		} else if (isInflectableWord) {
			const escapedPrefix = kanjiPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
			const match = sentenceRaw.match(new RegExp(`${escapedPrefix}[\\u3040-\\u309f]+`));
			if (match?.[0]) {
				matchedSpan = match[0];
			}
		}

		if (!matchedSpan) {
			const asHiraSentence = wanakana.toHiragana(sentenceRaw);
			for (const rv of readingVariants) {
				if (rv.length >= 2 && asHiraSentence.includes(rv)) {
					matchedSpan = rv;
					break;
				}
			}
		}

		if (!matchedSpan) return false;

		const remainder = compact.replace(matchedSpan, '');
		const jpCharsInRemainder = Array.from(remainder).filter(
			(ch) => /[\u3040-\u30ff]/.test(ch) || KANJI_CHAR_RE.test(ch)
		).length;
		const hasHiraganaGrammar = /[\u3040-\u309f]{2,}|[はがをにでとへもやかねよだ]/.test(compact);

		return jpCharsInRemainder >= 2 && hasHiraganaGrammar;
	}

	function checkTypedAnswer() {
		if (!currentItem || answerEvaluated) return;
		syncActiveElapsedMs();
		const raw = typedInput.trim().replace(/^〜|^~/, '');
		if (!raw) return;
		const asHira = wanakana.toHiragana(raw);

		if (activeModality === 'ai_roleplay') {
			wasObjectiveCorrect = evaluateStep6Sentence(raw, currentItem.card);
			answerEvaluated = true;
			return;
		}

		const rawLower = raw.toLowerCase();
		const asHiraLower = asHira.toLowerCase();
		const matched = currentItem.clozeSpec.acceptedAnswers.some((cand) => {
			const cLower = cand.toLowerCase();
			const cHiraLower = wanakana.toHiragana(cand).toLowerCase();
			return cLower === rawLower || cLower === asHiraLower || cHiraLower === asHiraLower;
		});
		wasObjectiveCorrect = matched;
		answerEvaluated = true;
		playStudySpeech(currentItem.card.headword);
	}

	async function commitGradeAndAdvance(chosenGrade: FsrsGradeNum) {
		if (!currentItem || submitting) return;
		submitting = true;
		if (!answerEvaluated && !isFlashcardFlipped) {
			syncActiveElapsedMs();
		}
		const spentMs = Math.min(MAX_CARD_TELEMETRY_MS, Math.max(800, elapsedMs));

		try {
			if (currentItem.kind === 'ghost_review' && currentItem.ghost) {
				const isPass = chosenGrade >= 2 && (answerEvaluated ? wasObjectiveCorrect : true);
				const res = await submitGhostReview({
					ghostId: currentItem.ghost.id,
					isCorrect: isPass,
					hintsUsedCount,
					responseTimeMs: spentMs
				});
				if (isPass) correctCount += 1;
				if (res?.status === 'slain') slainGhostsInSession += 1;
			} else {
				const failedPromptContext = !wasObjectiveCorrect
					? {
							clozeSentenceJp: currentItem.clozeSpec.fullSentenceRuby,
							translationVi: currentItem.clozeSpec.translationVi,
							nuanceHintVi: currentItem.clozeSpec.nuanceHintVi,
							wrongAnswerTyped: typedInput.trim() || undefined,
							confusedWithTargetId: selectedMcqOptionId ?? undefined
						}
					: undefined;

				const res = await submitSrsCardReview({
					cardId: currentItem.card.id,
					grade: chosenGrade,
					modality: activeModality,
					responseTimeMs: spentMs,
					hintsUsedCount,
					editsCount,
					confusedDistractorId:
						!wasObjectiveCorrect && selectedMcqOptionId ? selectedMcqOptionId : null,
					failedPromptContext
				});
				if ((res?.effectiveGrade ?? chosenGrade) >= 2) {
					correctCount += 1;
				}
			}

			completedCount += 1;
			currentIndex += 1;
			resetPerCardState();
		} finally {
			submitting = false;
		}
	}

	async function handleCopybookComplete(
		avgAccuracy: number,
		copyHintsUsed: number,
		actualCells?: number
	) {
		if (!currentItem || copybookCommittedForCard) return;
		copybookCommittedForCard = true;
		syncActiveElapsedMs();

		const resolvedCells = Math.max(1, actualCells ?? 3);
		const derived = deriveFsrsRatingFromCopybook({
			totalCells: resolvedCells,
			completedCells: resolvedCells,
			stage3AvgAccuracy: avgAccuracy,
			stage3HintsUsed: copyHintsUsed
		});
		hintsUsedCount += copyHintsUsed;
		wasObjectiveCorrect = derived >= 2;
		answerEvaluated = true;

		if (currentItem.kind === 'ghost_review' && currentItem.ghost) {
			const spentMs = Math.min(MAX_CARD_TELEMETRY_MS, Math.max(800, elapsedMs));
			const ghostRes = await submitGhostReview({
				ghostId: currentItem.ghost.id,
				isCorrect: derived >= 2,
				hintsUsedCount: copyHintsUsed,
				responseTimeMs: spentMs
			});
			if (ghostRes?.status === 'slain') {
				slainGhostsInSession += 1;
				copybookDoneMessageVi = `Đã tiêu diệt Bóng ma bằng ${resolvedCells} ô Kanji mù (${avgAccuracy}%)!`;
			} else {
				copybookDoneMessageVi = `Đã chấm Bóng ma qua ${resolvedCells} ô Kanji mù (${avgAccuracy}%, ${copyHintsUsed} gợi ý) → Chuỗi ${ghostRes?.consecutiveCorrect ?? 0}/3`;
			}
			if (derived >= 2) correctCount += 1;
			return;
		}

		// For normal SRS cards, InlineBlindCopybook persisted recordKanjiCopybookResult via linkedCardId
		const gradeLabels: Record<FsrsGradeNum, string> = {
			1: 'Quên rồi (Ôn lại sớm)',
			2: 'Nhớ mang máng (Hard)',
			3: 'Nhớ tốt (Good)',
			4: 'Thuộc nằm lòng (Easy)'
		};
		copybookDoneMessageVi = `Đã chấm khách quan ${resolvedCells} ô Kanji mù (${avgAccuracy}%, ${copyHintsUsed} gợi ý) → FSRS: ${gradeLabels[derived]}`;
		if (derived >= 2) correctCount += 1;
	}

	function advanceAfterInlineCopybook() {
		completedCount += 1;
		currentIndex += 1;
		resetPerCardState();
	}

	async function toggleCommuteQuiet() {
		const next = !settings.silentCommuteMode;
		if (next) cancelJapaneseSpeech();
		await updateUserSettings({ silentCommuteMode: next });
		if (next && activeModality === 'audio_dictation') {
			modalityOverride = 'cloze_context';
		}
	}

	async function toggleTypingFallback() {
		const next = !settings.typingFallbackForKanji;
		await updateUserSettings({ typingFallbackForKanji: next });
		if (next && activeModality === 'kanji_copybook') {
			modalityOverride = 'cloze_context';
		}
	}

	function switchStepManually(step: 1 | 2 | 3 | 4 | 5 | 6) {
		answerEvaluated = false;
		isFlashcardFlipped = false;
		selectedMcqOptionId = null;
		switch (step) {
			case 1:
				modalityOverride = 'mcq_smart';
				break;
			case 2:
				modalityOverride =
					activeModality === 'flashcard_jp_vi' ? 'flashcard_vi_jp' : 'flashcard_jp_vi';
				break;
			case 3:
				modalityOverride = 'cloze_context';
				break;
			case 4:
				modalityOverride = 'audio_dictation';
				break;
			case 5:
				modalityOverride = 'kanji_copybook';
				break;
			case 6:
				modalityOverride = 'ai_roleplay';
				break;
		}
	}

	function askAiSenseiWhy() {
		if (!currentItem) return;
		aiDrawer.openExplain({
			mode: 'micro_tutor',
			targetType: currentItem.card.targetType,
			targetId: currentItem.card.targetId,
			targetText: currentItem.card.headword,
			customQuestionVi: currentItem.card.confusableHint
				? `Phân biệt giúp tôi ${currentItem.card.headword} và ${currentItem.card.confusableHint.headword} kèm mẹo nhớ nhanh.`
				: `Giải thích sâu cách dùng và mẹo nhớ nhanh cho ${currentItem.card.headword}.`
		});
	}

	function handleRequestExit() {
		if (!onExitSession) return;
		if (completedCount === 0 || isSessionComplete) {
			cancelJapaneseSpeech();
			onExitSession();
			return;
		}
		confirmingExit = true;
	}

	function handleConfirmExit() {
		confirmingExit = false;
		cancelJapaneseSpeech();
		onExitSession?.();
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (!currentItem || isSessionComplete) return;
		if (e.ctrlKey || e.metaKey || e.altKey) return;
		const target = e.target as HTMLElement | null;
		const tag = target?.tagName;
		if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
			return;
		}

		if (e.key === 'r' || e.key === 'R') {
			e.preventDefault();
			speakTarget();
			return;
		}

		if (
			(activeModality === 'flashcard_jp_vi' || activeModality === 'flashcard_vi_jp') &&
			!isFlashcardFlipped &&
			e.code === 'Space'
		) {
			e.preventDefault();
			syncActiveElapsedMs();
			isFlashcardFlipped = true;
			speakTarget();
			return;
		}

		if (activeModality === 'mcq_smart' && !answerEvaluated) {
			const idx = ['1', '2', '3', '4'].indexOf(e.key);
			if (idx !== -1 && currentItem.mcqOptions[idx]) {
				e.preventDefault();
				const opt = currentItem.mcqOptions[idx]!;
				handleMcqSelect(opt.id, opt.isCorrect);
			}
			return;
		}

		const canGradeWithKeys =
			activeModality !== 'kanji_copybook' && (answerEvaluated || isFlashcardFlipped) && !submitting;
		if (canGradeWithKeys) {
			const gradeIdx = ['1', '2', '3', '4'].indexOf(e.key);
			if (gradeIdx !== -1) {
				const chosenGrade = (gradeIdx + 1) as FsrsGradeNum;
				if (chosenGrade === 4 && easyLockStatus.locked) return;
				e.preventDefault();
				void commitGradeAndAdvance(chosenGrade);
			}
		}
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if isSessionComplete}
	<!-- SESSION COMPLETION CELEBRATION + STEP 6 AI ROLEPLAY BRIDGE -->
	<section class="rounded-2xl border border-brand-yellow bg-bg-surface p-6 shadow-card sm:p-8">
		<div class="flex flex-col items-center text-center">
			<div
				class="flex h-14 w-14 items-center justify-center rounded-2xl bg-bg-yellow-soft text-text-on-yellow"
			>
				<CheckCircle2 class="h-8 w-8 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
			</div>
			<span
				class="mt-3 rounded-full bg-bg-yellow-tint px-3 py-1 text-xs font-bold text-text-on-yellow"
			>
				Hoàn thành Phiên Chống Quên FSRS v5
			</span>
			<h2 class="mt-2 text-2xl font-bold text-text-primary">
				Tuyệt vời! Bạn vừa gia cố {completedCount} đường truyền trí nhớ
			</h2>
			<p class="mt-1 max-w-xl text-sm text-text-secondary">
				Tỷ lệ truy xuất chính xác phiên này đạt
				<strong class="text-text-primary">
					{completedCount > 0 ? Math.round((correctCount / completedCount) * 100) : 100}%
				</strong>
				{#if slainGhostsInSession > 0}
					· Đã tiêu diệt dứt điểm
					<strong class="inline-flex items-center gap-1 align-baseline text-text-primary">
						<Ghost class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						<span>{slainGhostsInSession} Bóng ma lỗi sai</span>
					</strong>!
				{/if}
			</p>

			<div class="mt-6 grid w-full max-w-lg grid-cols-3 gap-3">
				<div class="rounded-xl border border-border-default bg-bg-canvas p-3">
					<div class="text-xs text-text-muted">Đã hoàn tất</div>
					<div class="mt-0.5 text-xl font-bold text-text-primary">{completedCount} thẻ</div>
				</div>
				<div class="rounded-xl border border-border-default bg-bg-canvas p-3">
					<div class="text-xs text-text-muted">Chính xác</div>
					<div class="mt-0.5 text-xl font-bold text-brand-yellow-text">{correctCount}/{completedCount}</div>
				</div>
				<div class="rounded-xl border border-border-default bg-bg-canvas p-3">
					<div class="text-xs text-text-muted">Độ bền mục tiêu</div>
					<div class="mt-0.5 text-xl font-bold text-text-primary">
						{Math.round((settings.desiredRetention || 0.9) * 100)}%
					</div>
				</div>
			</div>

			<div class="mt-6 flex flex-wrap items-center justify-center gap-3">
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
				<a href="{resolve('/ai-sensei')}?tab=srs&cards={encodeURIComponent(sessionAiCardsParam)}"
					class="inline-flex items-center gap-2 rounded-xl bg-brand-yellow px-5 py-2.5 text-sm font-bold text-text-on-yellow transition hover:bg-brand-yellow-hover"
				>
					<Bot class="h-4 w-4 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
					Bậc 6: Hội thoại vận dụng từ vừa ôn với Duro AI Sensei
				</a>
				{#if onExitSession}
					<button
						type="button"
						onclick={() => {
							cancelJapaneseSpeech();
							onExitSession();
						}}
						class="inline-flex items-center gap-2 rounded-xl border border-border-strong bg-bg-subtle px-4 py-2.5 text-sm font-semibold text-text-primary hover:bg-bg-yellow-tint"
					>
						Quay về Tổng quan FSRS
					</button>
				{/if}
			</div>
		</div>
	</section>
{:else if currentItem}
	<section class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-card sm:p-6">
		<!-- TOP PROGRESS & COMMUTE ADAPTATION TOOLBAR -->
		<div class="flex flex-wrap items-center justify-between gap-3 border-b border-border-default pb-3.5">
			<div class="flex flex-wrap items-center gap-2">
				<span class="text-xs font-bold text-text-secondary">{sessionTitleVi}</span>
				<span
					class="rounded-full bg-bg-subtle px-2.5 py-0.5 text-xs font-bold text-text-primary"
				>
					{currentIndex + 1} / {sessionQueue.length}
				</span>

				{#if currentItem.bucketRole === 'due_70'}
					<span
						class="inline-flex items-center gap-1 rounded-full border border-brand-yellow/60 bg-bg-yellow-soft px-2.5 py-0.5 text-xs font-semibold text-text-on-yellow"
					>
						<Flame class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						<span>70% Sắp quên · R ≈ {currentItem.retrievabilityPct}%</span>
					</span>
				{:else if currentItem.bucketRole === 'ghost_leech_20'}
					<span
						class="inline-flex items-center gap-1 rounded-full border border-border-strong bg-bg-yellow-tint px-2.5 py-0.5 text-xs font-semibold text-text-on-yellow"
					>
						<Ghost class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						{#if currentItem.ghost}
							20% Bóng ma Cấp {currentItem.ghost.ghostStage} · Chuỗi {currentItem.ghost.consecutiveCorrect}/3
						{:else}
							20% Từ hay nhầm (Leech)
						{/if}
					</span>
				{:else}
					<span
						class="inline-flex items-center gap-1 rounded-full border border-border-default bg-bg-subtle px-2.5 py-0.5 text-xs font-semibold text-text-primary"
					>
						<Sprout class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						<span>10% Mới · Cùng họ chữ</span>
					</span>
				{/if}
			</div>

			<!-- Silent / Commute Fallback Toggles, Telemetry Clock & Exit Button -->
			<div class="flex flex-wrap items-center gap-2">
				<span
					class="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold {elapsedMs >
					12_000
						? 'border-brand-yellow bg-bg-yellow-soft text-brand-yellow-text'
						: 'border-border-default bg-bg-canvas text-text-secondary'}"
					title="Hybrid Telemetry: Quá 12 giây hoặc mở gợi ý sẽ khóa nút Thuộc nằm lòng (Easy)"
				>
					<Clock class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					{Math.floor(elapsedMs / 1000)}s
					{#if hintsUsedCount > 0}
						· {hintsUsedCount} gợi ý
					{/if}
				</span>

				<button
					type="button"
					onclick={toggleCommuteQuiet}
					class="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition {settings.silentCommuteMode
						? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
						: 'border-border-default bg-bg-subtle text-text-secondary hover:text-text-primary'}"
					title="Tạm chuyển bài Nghe/Nói sang Điền câu khi ở nơi công cộng"
				>
					{#if settings.silentCommuteMode}
						<VolumeX class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						<span>Tắt Nghe (15p)</span>
					{:else}
						<Volume2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						<span>Có Âm thanh</span>
					{/if}
				</button>

				<button
					type="button"
					onclick={toggleTypingFallback}
					class="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition {settings.typingFallbackForKanji
						? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
						: 'border-border-default bg-bg-subtle text-text-secondary hover:text-text-primary'}"
					title="Tạm đổi bài Viết tay Kanji sang Gõ chữ"
				>
					<Keyboard class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					<span>{settings.typingFallbackForKanji ? 'Gõ thay Viết' : 'Có Viết tay'}</span>
				</button>

				{#if onExitSession}
					<button
						type="button"
						onclick={handleRequestExit}
						class="inline-flex items-center gap-1 rounded-lg border border-border-strong bg-bg-surface px-2.5 py-1 text-xs font-semibold text-text-secondary transition hover:border-brand-yellow hover:bg-bg-yellow-tint hover:text-text-primary"
						title="Thoát phiên ôn tập hiện tại (các thẻ đã chấm đã được lưu tự động)"
					>
						<LogOut class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						<span>Thoát phiên</span>
					</button>
				{/if}
			</div>
		</div>

		{#if confirmingExit}
			<div
				role="alertdialog"
				aria-label="Xác nhận thoát phiên ôn tập"
				class="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-yellow bg-bg-yellow-tint px-3.5 py-2.5 text-xs text-text-on-yellow"
			>
				<span class="font-semibold">
					Bạn đã hoàn tất {completedCount}/{sessionQueue.length} thẻ (tiến độ đã lưu tự động). Bạn có chắc muốn thoát phiên?
				</span>
				<div class="flex items-center gap-2">
					<button
						type="button"
						onclick={() => (confirmingExit = false)}
						class="rounded-lg border border-border-strong bg-bg-surface px-3 py-1 font-bold text-text-primary hover:bg-bg-subtle"
					>
						Tiếp tục ôn
					</button>
					<button
						type="button"
						onclick={handleConfirmExit}
						class="rounded-lg bg-brand-yellow px-3 py-1 font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
					>
						Xác nhận thoát
					</button>
				</div>
			</div>
		{/if}

		<!-- Slim Honey Progress Bar -->
		<div class="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-bg-subtle">
			<div
				class="h-full rounded-full bg-brand-yellow transition-all duration-300"
				style="width: {Math.round(((currentIndex + (answerEvaluated ? 1 : 0.35)) / Math.max(1, sessionQueue.length)) * 100)}%"
			></div>
		</div>

		<!-- 6-STEP ADAPTIVE MODALITY LADDER STRIP -->
		<div class="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-bg-subtle p-2.5">
			<div class="flex items-center gap-2">
				<span
					class="rounded-lg bg-brand-yellow px-2.5 py-1 text-xs font-bold text-text-on-yellow"
				>
					{modalityMeta.badgeVi}
				</span>
				<span class="hidden text-xs text-text-secondary md:inline">
					{modalityMeta.titleVi}
				</span>
			</div>

			<div class="flex flex-wrap items-center gap-1" role="group" aria-label="Chuyển nhanh bậc ôn tập đa giác quan">
				{#each [1, 2, 3, 4, 5, 6] as stepNum (stepNum)}
					{@const isCurrentStep = modalityMeta.step === stepNum}
					<button
						type="button"
						onclick={() => switchStepManually(stepNum as 1 | 2 | 3 | 4 | 5 | 6)}
						class="rounded-lg px-2 py-1 text-[11px] font-bold transition {isCurrentStep
							? 'bg-bg-yellow-soft text-text-on-yellow ring-1 ring-brand-yellow'
							: 'bg-bg-surface text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary'}"
						title="Thử nghiệm Bậc {stepNum}"
					>
						Bậc {stepNum}
					</button>
				{/each}
			</div>
		</div>

		<!-- CARD BODY BY MODALITY (1..6) -->
		<div class="mt-5">
			<!-- ============================================================= -->
			<!-- STEP 1: SMART-DISTRACTOR MCQ                                  -->
			<!-- ============================================================= -->
			{#if activeModality === 'mcq_smart'}
				<div class="rounded-2xl border border-border-default bg-bg-canvas p-5 text-center">
					<div class="flex items-center justify-center gap-2">
						{#if currentItem.card.jlptLevel}
							<span class="rounded-md bg-bg-yellow-soft px-2 py-0.5 text-xs font-bold text-text-on-yellow">
								{currentItem.card.jlptLevel}
							</span>
						{/if}
						<span class="text-xs font-medium uppercase tracking-wider text-text-muted">
							Chọn nghĩa đúng nhất (nhiễu cùng họ chữ / ngữ pháp)
						</span>
					</div>

					<div class="mt-3 font-jp text-4xl font-bold leading-[2.0] text-text-primary sm:text-5xl">
						{currentItem.card.headword}
					</div>

					<div class="mt-2 flex items-center justify-center gap-2">
						<button
							type="button"
							onclick={() => speakTarget(1.0)}
							class="inline-flex items-center gap-1 rounded-xl border border-border-default bg-bg-surface px-3 py-1.5 text-xs font-semibold text-text-primary hover:bg-bg-yellow-tint"
						>
							<Volume2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
							Nghe phát âm
						</button>
						<button
							type="button"
							onclick={revealPedagogicalHint}
							class="inline-flex items-center gap-1 rounded-xl border border-border-default bg-bg-surface px-3 py-1.5 text-xs font-semibold text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary"
						>
							<Lightbulb class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							Mở gợi ý Hán Việt
						</button>
						{#if currentItem.primaryKanjiChar}
							<button
								type="button"
								onclick={() => switchStepManually(5)}
								class="inline-flex items-center gap-1 rounded-xl border border-border-default bg-bg-surface px-3 py-1.5 text-xs font-semibold text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary"
							>
								<PenTool class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								Chép 3 ô mù
							</button>
						{/if}
					</div>

					{#if hintMessageVi}
						<p class="mt-3 inline-flex items-center justify-center gap-1.5 rounded-xl bg-bg-yellow-tint px-3 py-2 text-xs font-medium text-text-on-yellow">
							<Lightbulb class="h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							<span>{hintMessageVi}</span>
						</p>
					{/if}

					<div class="mt-5 grid gap-2.5 text-left sm:grid-cols-2">
						{#each currentItem.mcqOptions as opt, idx (opt.id)}
							{@const isPicked = selectedMcqOptionId === opt.id}
							<button
								type="button"
								disabled={answerEvaluated}
								onclick={() => handleMcqSelect(opt.id, opt.isCorrect)}
								class="flex items-start gap-3 rounded-xl border p-3.5 transition {answerEvaluated
									? opt.isCorrect
										? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
										: isPicked
											? 'border-error-fg bg-error-bg text-error-fg'
											: 'border-border-default bg-bg-surface opacity-65'
									: 'border-border-default bg-bg-surface hover:border-brand-yellow hover:bg-bg-yellow-tint'}"
							>
								<span
									class="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-bg-subtle text-xs font-bold text-text-primary"
								>
									{idx + 1}
								</span>
								<div class="min-w-0 flex-1">
									<div class="text-sm font-semibold text-text-primary">{opt.labelPrimary}</div>
									{#if answerEvaluated && opt.labelSub}
										<div class="mt-0.5 text-xs text-text-secondary">{opt.labelSub}</div>
									{/if}
								</div>
							</button>
						{/each}
					</div>
				</div>

			<!-- ============================================================= -->
			<!-- STEP 2: BI-DIRECTIONAL FLASHCARD WITH CUSTOMIZABLE FACES      -->
			<!-- ============================================================= -->
			{:else if activeModality === 'flashcard_jp_vi' || activeModality === 'flashcard_vi_jp'}
				<div class="rounded-2xl border border-border-default bg-bg-canvas p-5">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<div class="flex items-center gap-2">
							<button
								type="button"
								onclick={() => {
									modalityOverride =
										activeModality === 'flashcard_jp_vi' ? 'flashcard_vi_jp' : 'flashcard_jp_vi';
									isFlashcardFlipped = false;
								}}
								class="inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-surface px-3 py-1.5 text-xs font-semibold text-text-primary hover:bg-bg-yellow-tint"
							>
								<RotateCcw class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								{activeModality === 'flashcard_jp_vi'
									? 'Chiều: Nhật → Việt'
									: 'Chiều: Việt → Nhật'}
							</button>
							<button
								type="button"
								onclick={() => (showFaceCustomizer = !showFaceCustomizer)}
								class="inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-surface px-3 py-1.5 text-xs font-semibold text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary"
							>
								<SlidersHorizontal class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								Tùy biến mặt thẻ
							</button>
						</div>

						<button
							type="button"
							onclick={() => speakTarget(1.0)}
							class="inline-flex items-center gap-1 rounded-xl border border-border-default bg-bg-surface px-3 py-1.5 text-xs font-semibold text-text-primary hover:bg-bg-yellow-tint"
						>
							<Volume2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
							Nghe ja-JP
						</button>
					</div>

					{#if showFaceCustomizer}
						<div class="mt-3 flex flex-wrap items-center gap-4 rounded-xl border border-border-default bg-bg-surface px-3.5 py-2.5 text-xs">
							<span class="font-bold text-text-primary">Hiện sẵn ở mặt trước:</span>
							<label class="inline-flex items-center gap-1.5 text-text-secondary">
								<input
									type="checkbox"
									bind:checked={frontShowKana}
									onchange={() => {
										if (frontShowKana && !countedFrontKanaOnCard) {
											hintsUsedCount += 1;
											countedFrontKanaOnCard = true;
										}
									}}
								/>
								<span>Âm đọc Kana</span>
							</label>
							<label class="inline-flex items-center gap-1.5 text-text-secondary">
								<input type="checkbox" bind:checked={frontShowHanViet} />
								<span>Âm Hán Việt</span>
							</label>
							<label class="inline-flex items-center gap-1.5 text-text-secondary">
								<input type="checkbox" bind:checked={frontShowExample} />
								<span>Câu ví dụ</span>
							</label>
						</div>
					{/if}

					<!-- Front Face -->
					<div class="mt-4 py-6 text-center">
						{#if activeModality === 'flashcard_jp_vi'}
							<div class="font-jp text-4xl font-bold leading-[2.0] text-text-primary sm:text-5xl">
								{currentItem.card.headword}
							</div>
							{#if frontShowKana}
								<div class="mt-1 font-jp text-lg text-text-secondary">
									{currentItem.card.reading}
								</div>
							{/if}
							{#if frontShowHanViet && currentItem.card.sinoVi}
								<span
									data-hanviet-badge
									class="mt-2 inline-block rounded-lg bg-bg-yellow-tint px-2.5 py-0.5 text-xs font-bold text-text-on-yellow"
								>
									{currentItem.card.sinoVi}
								</span>
							{/if}
							{#if frontShowExample && currentItem.card.exampleRuby}
								<div class="mt-3 text-base text-text-secondary">
									<StudyRubyText text={currentItem.card.exampleRuby} />
								</div>
							{/if}
						{:else}
							<div class="text-xs font-semibold uppercase tracking-wide text-text-muted">
								Hãy bật ra từ tiếng Nhật tương ứng trong đầu
							</div>
							<div class="mt-2 text-2xl font-bold text-text-primary sm:text-3xl">
								{currentItem.card.meaningVi}
							</div>
							{#if frontShowHanViet && currentItem.card.sinoVi}
								<div class="mt-2 text-xs font-bold text-text-secondary">
									Gợi ý Hán Việt: {currentItem.card.sinoVi}
								</div>
							{/if}
						{/if}
					</div>

					{#if !isFlashcardFlipped}
						<div class="flex justify-center">
							<button
								type="button"
								onclick={() => {
									syncActiveElapsedMs();
									isFlashcardFlipped = true;
									speakTarget();
								}}
								class="inline-flex items-center gap-2 rounded-xl bg-brand-yellow px-6 py-3 text-sm font-bold text-text-on-yellow shadow-xs transition hover:bg-brand-yellow-hover"
							>
								<Eye class="h-4 w-4 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
								Lật xem đáp án (Phím Space)
							</button>
						</div>
					{:else}
						<!-- Back Face -->
						<div class="mt-2 rounded-xl border border-border-default bg-bg-surface p-4">
							<div class="flex flex-wrap items-baseline justify-between gap-2">
								<div>
									<span class="font-jp text-2xl font-bold text-text-primary">
										{currentItem.card.headword}
									</span>
									<span class="ml-2 font-jp text-base text-text-secondary">
										（{currentItem.card.reading}）
									</span>
									{#if currentItem.card.sinoVi}
										<span
											class="ml-2 rounded-md bg-bg-yellow-soft px-2 py-0.5 text-xs font-bold text-text-on-yellow"
										>
											{currentItem.card.sinoVi}
										</span>
									{/if}
								</div>
								<span class="text-base font-bold text-text-primary">
									{currentItem.card.meaningVi}
								</span>
							</div>

							{#if currentItem.card.exampleRuby}
								<div class="mt-3 rounded-xl bg-bg-subtle p-3">
									<div class="text-base text-text-primary">
										<StudyRubyText text={currentItem.card.exampleRuby} />
									</div>
									{#if currentItem.card.exampleVi}
										<div class="mt-1 text-xs text-text-secondary">{currentItem.card.exampleVi}</div>
									{/if}
								</div>
							{/if}

							{#if currentItem.card.personalMnemonicVi}
								<div class="mt-3 flex items-start gap-2 rounded-xl border border-brand-yellow/50 bg-bg-yellow-tint px-3 py-2 text-xs text-text-on-yellow">
									<FileText class="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
									<span><strong>Mẹo nhớ cá nhân:</strong> {currentItem.card.personalMnemonicVi}</span>
								</div>
							{/if}

							{#if currentItem.card.confusableHint}
								<div class="mt-2.5 flex items-start gap-2 rounded-xl border border-border-strong bg-bg-subtle px-3 py-2 text-xs text-text-primary">
									<Scale class="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
									<span>
										<strong>Phân biệt dễ nhầm ({currentItem.card.confusableHint.headword}):</strong>
										{currentItem.card.confusableHint.distinctionTipVi}
									</span>
								</div>
							{/if}
						</div>
					{/if}
				</div>

			<!-- ============================================================= -->
			<!-- STEP 3: CONTEXTUAL CLOZE DELETION & STEP 4: AUDIO DICTATION   -->
			<!-- ============================================================= -->
			{:else if activeModality === 'cloze_context' || activeModality === 'audio_dictation'}
				<div class="rounded-2xl border border-border-default bg-bg-canvas p-5">
					{#if activeModality === 'audio_dictation'}
						<div class="text-center">
							<span class="inline-flex items-center gap-1.5 rounded-full bg-bg-yellow-soft px-3 py-1 text-xs font-bold text-text-on-yellow">
								<Headphones class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
								<span>Nghe giọng Nhật & Gõ lại từ nghe được (Romaji / Kana / Kanji)</span>
							</span>
							<div class="mt-4 flex flex-wrap items-center justify-center gap-3">
								<button
									type="button"
									onclick={() => playStudySpeech(currentItem.card.headword, 1.0)}
									class="inline-flex items-center gap-2 rounded-xl bg-brand-yellow px-4 py-2.5 text-sm font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
								>
									<Volume2 class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
									Phát tốc độ chuẩn 1.0x
								</button>
								<button
									type="button"
									onclick={() => {
										audioSlowUsed = true;
										playStudySpeech(currentItem.card.headword, 0.75);
									}}
									class="inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition {audioSlowUsed
										? 'border-brand-yellow bg-bg-yellow-tint text-text-on-yellow'
										: 'border-border-strong bg-bg-surface text-text-primary hover:bg-bg-yellow-tint'}"
								>
									<Gauge class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
									<span>Nghe chậm 0.75x</span>
								</button>
							</div>
							<p class="mt-3 text-sm text-text-secondary">
								Nghĩa gợi cảnh: <strong>{currentItem.card.meaningVi}</strong>
							</p>
						</div>
					{:else}
						<div>
							<div class="flex flex-wrap items-center justify-between gap-2">
								<span class="text-xs font-bold uppercase tracking-wide text-text-muted">
									Điền từ / mẫu câu thích hợp vào chỗ trống
								</span>
								<button
									type="button"
									onclick={revealPedagogicalHint}
									class="inline-flex items-center gap-1 rounded-lg border border-border-default bg-bg-surface px-2.5 py-1 text-xs font-semibold text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary"
								>
									<Lightbulb class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
									Gợi ý Hán Việt / Khởi âm
								</button>
							</div>

							<div class="mt-3 rounded-xl border border-border-default bg-bg-surface p-4 text-lg sm:text-xl">
								<StudyRubyText
									text={answerEvaluated
										? currentItem.clozeSpec.fullSentenceRuby
										: currentItem.clozeSpec.promptRubyWithBlank}
								/>
							</div>

							<div class="mt-2.5 flex flex-wrap items-center gap-2 text-sm text-text-secondary">
								<span class="inline-flex items-center gap-1.5">
									<Languages class="h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
									<span>{currentItem.clozeSpec.translationVi}</span>
								</span>
								<span class="rounded-lg bg-bg-yellow-tint px-2.5 py-0.5 text-xs font-semibold text-text-on-yellow">
									Gợi ý sắc thái: {currentItem.clozeSpec.nuanceHintVi}
								</span>
							</div>
						</div>
					{/if}

					{#if hintMessageVi}
						<p class="mt-3 flex items-start gap-1.5 rounded-xl bg-bg-yellow-tint px-3 py-2 text-xs font-medium text-text-on-yellow">
							<Lightbulb class="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							<span>{hintMessageVi}</span>
						</p>
					{/if}

					<form
						class="mt-4 flex flex-col gap-2 sm:flex-row"
						onsubmit={(e) => {
							e.preventDefault();
							checkTypedAnswer();
						}}
					>
						<div class="relative flex-1">
							<input
								type="text"
								disabled={answerEvaluated}
								bind:value={typedInput}
								oninput={(e) => {
									if ((e as unknown as InputEvent).inputType?.startsWith('delete')) {
										editsCount += 1;
									}
								}}
								placeholder="Gõ Kanji, Hiragana hoặc Romaji (VD: seisan → せいさん)..."
								class="w-full rounded-xl border border-border-strong bg-bg-surface px-4 py-2.5 font-jp text-base text-text-primary focus:border-brand-yellow focus:outline-none"
							/>
							{#if kanaConvertedPreview && !answerEvaluated}
								<span
									class="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 rounded-md bg-bg-yellow-soft px-2 py-0.5 font-jp text-xs font-bold text-text-on-yellow"
								>
									→ {kanaConvertedPreview}
								</span>
							{/if}
						</div>

						{#if !answerEvaluated}
							<button
								type="submit"
								class="inline-flex items-center justify-center gap-1.5 rounded-xl bg-brand-yellow px-5 py-2.5 text-sm font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
							>
								Kiểm tra đáp án
							</button>
							<button
								type="button"
								onclick={() => {
									syncActiveElapsedMs();
									wasObjectiveCorrect = false;
									answerEvaluated = true;
								}}
								class="rounded-xl border border-border-default bg-bg-surface px-3.5 py-2.5 text-xs font-semibold text-text-secondary hover:bg-bg-subtle"
							>
								Xem đáp án
							</button>
						{/if}
					</form>
				</div>

			<!-- ============================================================= -->
			<!-- STEP 5: INLINE BLIND KANJI COPYBOOK (CROSS-PILLAR -> PILLAR 2)-->
			<!-- ============================================================= -->
			{:else if activeModality === 'kanji_copybook'}
				<div class="space-y-3">
					{#if currentItem.primaryKanjiChar}
						<InlineBlindCopybook
							kanji={currentItem.primaryKanjiChar}
							sinoVi={currentItem.card.sinoVi}
							meaningVi={currentItem.card.meaningVi}
							clozePrompt={`${currentItem.card.headword.replace(currentItem.primaryKanjiChar, '[ ? ]')} — ${currentItem.card.reading} (${currentItem.card.meaningVi})`}
							cellCount={3}
							linkedCardId={currentItem.kind === 'ghost_review' ? undefined : currentItem.card.id}
							gradingProfile={uiPrefs.gradingProfile}
							onComplete={(avg, hints, actualCells) => {
								void handleCopybookComplete(avg, hints, actualCells);
							}}
						/>
					{:else}
						<div class="rounded-2xl border border-border-default bg-bg-canvas p-5 text-center">
							<p class="text-sm text-text-secondary">
								Mục <strong>{currentItem.card.headword}</strong> không chứa chữ Hán đơn lẻ — bạn có
								thể chuyển sang Điền câu (Bậc 3) hoặc mở Phòng Tập Chép Kanji.
							</p>
						</div>
					{/if}

					<div class="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-bg-subtle px-4 py-2.5 text-xs">
						<span class="text-text-secondary">
							Muốn luyện đủ dải 10 ô Giàn giáo 3 Giai đoạn + xuất phiếu PDF A4?
						</span>
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
						<a href="{resolve('/kanji-studio')}?kanji={encodeURIComponent(currentItem.primaryKanjiChar ?? currentItem.card.headword)}"
							class="inline-flex items-center gap-1 font-bold text-text-primary underline decoration-brand-yellow decoration-2 underline-offset-4"
						>
							<PenTool class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
							Mở Vở Tập Chép Kanji Studio →
						</a>
					</div>

					{#if copybookDoneMessageVi}
						<div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-yellow bg-bg-yellow-soft p-3.5 text-text-on-yellow">
							<span class="text-sm font-bold">{copybookDoneMessageVi}</span>
							<button
								type="button"
								onclick={advanceAfterInlineCopybook}
								class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
							>
								Qua thẻ tiếp theo
								<ArrowRight class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
							</button>
						</div>
					{/if}
				</div>

			<!-- ============================================================= -->
			<!-- STEP 6: MEMORY-LINKED AI ACTIVE PRODUCTION (PILLAR 1 MODE 4)  -->
			<!-- ============================================================= -->
			{:else if activeModality === 'ai_roleplay'}
				<div class="rounded-2xl border border-border-default bg-bg-canvas p-5">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<span class="inline-flex items-center gap-1.5 rounded-full bg-bg-yellow-soft px-3 py-1 text-xs font-bold text-text-on-yellow">
							<Bot class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							Bậc 6 · Vận dụng Đặt câu thực tế cùng Duro AI Sensei
						</span>
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
						<a href="{resolve('/ai-sensei')}?tab=srs&cards={encodeURIComponent(currentItem.card.id)}"
							class="text-xs font-bold text-text-primary underline decoration-brand-yellow decoration-2 underline-offset-4"
						>
							Mở Phòng Hội thoại AI Mode 4 →
						</a>
					</div>

					<p class="mt-3 text-sm text-text-secondary">
						Hãy tự đặt 1 câu giao tiếp tiếng Nhật có sử dụng
						<strong class="font-jp text-base text-text-primary">{currentItem.card.headword}</strong>
						({currentItem.card.reading} — <em>{currentItem.card.meaningVi}</em>):
					</p>

					<div class="mt-3 flex flex-col gap-2.5">
						<textarea
							rows="2"
							disabled={answerEvaluated}
							bind:value={typedInput}
							placeholder="Ví dụ: 毎日日本語を勉強しています..."
							class="w-full rounded-xl border border-border-strong bg-bg-surface p-3 font-jp text-base text-text-primary focus:border-brand-yellow focus:outline-none"
						></textarea>

						<div class="flex flex-wrap items-center gap-2">
							{#if !answerEvaluated}
								<button
									type="button"
									onclick={checkTypedAnswer}
									class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
								>
									Xác nhận câu đã đặt
								</button>
							{/if}
							<button
								type="button"
								onclick={() =>
									aiDrawer.openRegisterCheck(
										typedInput.trim() || `${currentItem.card.headword}を使った例文`
									)}
								class="inline-flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-surface px-3.5 py-2 text-xs font-semibold text-text-primary hover:bg-bg-yellow-tint"
							>
								<Sparkles class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
								Nhờ Duro AI chấm độ tự nhiên 3 thanh ghi
							</button>
						</div>
					</div>
				</div>
			{/if}
		</div>

		<!-- ================================================================= -->
		<!-- ANSWER FEEDBACK & HYBRID TELEMETRY FSRS GRADING BAR               -->
		<!-- ================================================================= -->
		{#if activeModality !== 'kanji_copybook' && (answerEvaluated || isFlashcardFlipped)}
			<div class="mt-5 rounded-2xl border border-border-default bg-bg-subtle p-4">
				{#if answerEvaluated}
					<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
						<div class="flex items-center gap-2">
							{#if wasObjectiveCorrect}
								<CheckCircle2 class="h-5 w-5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
								<span class="text-sm font-bold text-text-primary">
									Chính xác! {currentItem.card.headword} （{currentItem.card.reading}） — {currentItem.card.meaningVi}
								</span>
							{:else}
								<XCircle class="h-5 w-5 text-error-fg" strokeWidth={1.8} aria-hidden="true" />
								<span class="text-sm font-bold text-error-fg">
									Đáp án chuẩn: {currentItem.card.headword} （{currentItem.card.reading}） — {currentItem.card.meaningVi}
								</span>
							{/if}
						</div>

						<div class="flex items-center gap-2">
							{#if currentItem.primaryKanjiChar && !wasObjectiveCorrect}
								<button
									type="button"
									onclick={() => switchStepManually(5)}
									class="inline-flex items-center gap-1 rounded-lg border border-border-strong bg-bg-surface px-2.5 py-1 text-xs font-semibold text-text-primary hover:bg-bg-yellow-tint"
								>
									<PenTool class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
									Quên mặt chữ? Chép 3 ô mù
								</button>
							{/if}
							<button
								type="button"
								onclick={askAiSenseiWhy}
								class="inline-flex items-center gap-1.5 rounded-lg bg-bg-yellow-soft px-3 py-1 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow"
							>
								<Sparkles class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
								Hỏi Duro AI vì sao dễ nhầm
							</button>
						</div>
					</div>
				{/if}

				<!-- Telemetry guidance note -->
				<div class="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
					<span class="inline-flex items-center gap-1.5">
						<Brain class="h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						<span><strong>Hybrid Telemetry:</strong> {telemetryEval.telemetryNoteVi}</span>
					</span>
					{#if easyLockStatus.locked && easyLockStatus.reasonVi}
						<span class="inline-flex items-center gap-1 font-semibold text-brand-yellow-text">
							<Lock class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
							{easyLockStatus.reasonVi}
						</span>
					{/if}
				</div>

				<!-- 4 FSRS v5 Rating Buttons -->
				<div class="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
					<button
						type="button"
						disabled={submitting}
						onclick={() => commitGradeAndAdvance(1)}
						class="flex flex-col items-center rounded-xl border p-2.5 transition {telemetryEval.recommendedGrade ===
						1
							? 'border-error-fg bg-error-bg text-error-fg ring-2 ring-error-fg/30'
							: 'border-border-default bg-bg-surface text-text-primary hover:border-error-fg hover:bg-error-bg/50'}"
					>
						<span class="text-xs font-bold">1 · Quên rồi</span>
						<span class="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium">
							<span>{intervalPreview[1]} +</span>
							<Ghost class="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
						</span>
					</button>

					<button
						type="button"
						disabled={submitting}
						onclick={() => commitGradeAndAdvance(2)}
						class="flex flex-col items-center rounded-xl border p-2.5 transition {telemetryEval.recommendedGrade ===
						2
							? 'border-[#D97706] bg-bg-yellow-soft text-text-on-yellow ring-2 ring-brand-yellow/40'
							: 'border-border-default bg-bg-surface text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-tint'}"
					>
						<span class="text-xs font-bold">2 · Nhớ mang máng</span>
						<span class="mt-0.5 text-[11px] font-medium">{intervalPreview[2]}</span>
					</button>

					<button
						type="button"
						disabled={submitting}
						onclick={() => commitGradeAndAdvance(3)}
						class="flex flex-col items-center rounded-xl border p-2.5 transition {telemetryEval.recommendedGrade ===
						3
							? 'border-brand-yellow bg-brand-yellow text-text-on-yellow shadow-xs'
							: 'border-border-default bg-bg-surface text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-tint'}"
					>
						<span class="text-xs font-bold">3 · Nhớ tốt</span>
						<span class="mt-0.5 text-[11px] font-medium">{intervalPreview[3]}</span>
					</button>

					<button
						type="button"
						disabled={submitting || easyLockStatus.locked}
						onclick={() => commitGradeAndAdvance(4)}
						title={easyLockStatus.reasonVi ?? 'Giãn khoảng cách ôn xa khi nhớ tức thì'}
						class="flex flex-col items-center rounded-xl border p-2.5 transition {easyLockStatus.locked
							? 'cursor-not-allowed border-border-default bg-bg-canvas text-text-muted opacity-60'
							: telemetryEval.recommendedGrade === 4
								? 'border-brand-yellow bg-[#FDE68A] text-text-on-yellow ring-2 ring-brand-yellow/40'
								: 'border-border-default bg-bg-surface text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft'}"
					>
						<span class="inline-flex items-center gap-1 text-xs font-bold">
							{#if easyLockStatus.locked}
								<Lock class="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
							{/if}
							4 · Thuộc nằm lòng
						</span>
						<span class="mt-0.5 text-[11px] font-medium">
							{easyLockStatus.locked ? 'Đã khóa (>12s/gợi ý)' : intervalPreview[4]}
						</span>
					</button>
				</div>
			</div>
		{/if}
	</section>
{/if}
