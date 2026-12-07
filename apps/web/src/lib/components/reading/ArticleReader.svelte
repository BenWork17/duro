<script lang="ts">
	import { browser } from '$app/environment';
	import { resolve } from '$app/paths';
	import {
		Volume2,
		Sparkles,
		Star,
		CheckCircle2,
		Clock,
		Eye,
		EyeOff,
		BookMarked,
		Check,
		X
	} from '@lucide/svelte';
	import StreamingRubyText from '$components/ai/StreamingRubyText.svelte';
	import { saveItemToSrs } from '$db/duro-db';
	import { aiDrawer } from '$runes/ai-drawer.svelte';
	import type { ReadingArticle, ReadingSentence, RubySegment } from '$types/contracts';
	import ShadowingAudioBar, {
		type ShadowingMode,
		type ShadowingSpeed
	} from './ShadowingAudioBar.svelte';
	import {
		ARTICLE_VOCAB_GLOSSARY,
		extractHiraganaReading,
		getJlptBadgeStyle,
		parseArticleRubySegments,
		resolveArticleKeyVocab,
		stripRubyNotation,
		type ArticleVocabItem
	} from './reading-data';
	import {
		toggleArticleBookmark,
		toggleArticleCompleted,
		updateArticleReadingProgress,
		type ReadingProgressView
	} from './reading-progress.svelte';

	interface Props {
		article: ReadingArticle;
		progress?: ReadingProgressView;
	}

	let { article, progress }: Props = $props();

	let furiganaOn = $state(true);
	let showAllTranslations = $state(true);
	let revealedSentences = $state<Record<number, boolean>>({});
	let isPlaying = $state(false);
	let singleShotPlay = $state(false);
	let playbackMode = $state<ShadowingMode>('full');
	let playbackRate = $state<ShadowingSpeed>(1.0);
	let activeSentenceIndex = $state<number>(-1);

	let selectedWord = $state<{
		vocab: ArticleVocabItem;
		sentenceIndex: number;
		sentenceJpRuby: string;
		sentenceVi: string;
	} | null>(null);

	let savedKeys = $state<Record<string, boolean>>({});
	let toastMessage = $state<string | null>(null);

	let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
	let speechSessionSeq = 0;

	const keyVocabList = $derived(resolveArticleKeyVocab(article));
	const isBookmarked = $derived(Boolean(progress?.isBookmarked));
	const isCompleted = $derived(progress?.status === 'completed');
	const tierLabel = $derived(
		article.difficultyTier === 'easy' ? 'Duro Easy News' : 'Duro Hard News'
	);

	// Đồng bộ 2 chiều Zero-CLS với thuộc tính toàn cục html[data-furigana="on|off"]
	$effect(() => {
		if (!browser) return;
		const root = document.documentElement;
		furiganaOn = root.dataset.furigana !== 'off';

		try {
			const raw = localStorage.getItem('duro:ui-prefs:v1');
			if (raw) {
				const parsed = JSON.parse(raw) as { ttsRate?: number };
				if (parsed.ttsRate === 0.75 || parsed.ttsRate === 1.0 || parsed.ttsRate === 1.25) {
					playbackRate = parsed.ttsRate;
				}
			}
		} catch {
			// Ignore localStorage parse error
		}

		const observer = new MutationObserver(() => {
			furiganaOn = root.dataset.furigana !== 'off';
		});
		observer.observe(root, { attributes: true, attributeFilter: ['data-furigana'] });

		return () => {
			observer.disconnect();
		};
	});

	// Khi đổi bài đọc mới: Dừng giọng đọc cũ & khôi phục vị trí câu gần nhất nếu có
	$effect(() => {
		const slug = article.slug;
		void slug;
		stopShadowing();
		selectedWord = null;
		revealedSentences = {};
		return () => {
			stopShadowing();
		};
	});

	function showToast(msg: string) {
		toastMessage = msg;
		setTimeout(() => {
			if (toastMessage === msg) toastMessage = null;
		}, 2800);
	}

	function handleToggleFurigana() {
		if (!browser) return;
		const next = !furiganaOn;
		furiganaOn = next;
		document.documentElement.dataset.furigana = next ? 'on' : 'off';
		try {
			const raw = localStorage.getItem('duro:ui-prefs:v1');
			const existing = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
			localStorage.setItem(
				'duro:ui-prefs:v1',
				JSON.stringify({ ...existing, furigana: next })
			);
		} catch {
			// Ignore storage restrictions
		}
	}

	function clearTimersAndSpeech() {
		speechSessionSeq += 1;
		if (fallbackTimer !== null) {
			clearTimeout(fallbackTimer);
			fallbackTimer = null;
		}
		if (browser && 'speechSynthesis' in window) {
			try {
				window.speechSynthesis.cancel();
			} catch {
				// Ignore speechSynthesis cancel errors
			}
		}
	}

	function stopShadowing() {
		clearTimersAndSpeech();
		isPlaying = false;
		singleShotPlay = false;
	}

	function scrollSentenceIntoView(idx: number) {
		if (!browser) return;
		const el = document.getElementById(`reading-sentence-${idx}`);
		el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
	}

	function speakSentenceAt(idx: number, singleOnly = false) {
		if (!browser || idx < 0 || idx >= article.sentences.length) {
			stopShadowing();
			return;
		}

		clearTimersAndSpeech();
		const currentSeq = speechSessionSeq;
		activeSentenceIndex = idx;
		isPlaying = true;
		singleShotPlay = singleOnly;
		scrollSentenceIntoView(idx);

		const sentence = article.sentences[idx];
		const plainJp = stripRubyNotation(sentence.jpRuby);

		void updateArticleReadingProgress({
			articleSlug: article.slug,
			sentenceIndex: idx,
			totalSentences: article.sentences.length,
			forceComplete: !singleOnly && idx === article.sentences.length - 1
		});

		const handleAdvance = () => {
			if (currentSeq !== speechSessionSeq || !isPlaying) return;
			if (fallbackTimer !== null) {
				clearTimeout(fallbackTimer);
				fallbackTimer = null;
			}

			if (singleShotPlay) {
				isPlaying = false;
				singleShotPlay = false;
				return;
			}

			if (playbackMode === 'repeat_one') {
				fallbackTimer = setTimeout(() => {
					if (currentSeq === speechSessionSeq && isPlaying) {
						speakSentenceAt(idx, false);
					}
				}, 550);
				return;
			}

			if (idx + 1 < article.sentences.length) {
				fallbackTimer = setTimeout(() => {
					if (currentSeq === speechSessionSeq && isPlaying) {
						speakSentenceAt(idx + 1, false);
					}
				}, 320);
			} else {
				isPlaying = false;
				void updateArticleReadingProgress({
					articleSlug: article.slug,
					sentenceIndex: idx,
					totalSentences: article.sentences.length,
					forceComplete: true
				});
			}
		};

		// Bộ định thời an toàn phòng trường hợp trình duyệt headless không phát sự kiện onend của TTS
		const estimatedDurationMs = Math.max(
			2200,
			Math.round((plainJp.length * 165) / playbackRate)
		);
		fallbackTimer = setTimeout(handleAdvance, estimatedDurationMs + 1800);

		if ('speechSynthesis' in window && plainJp.trim()) {
			try {
				const utter = new SpeechSynthesisUtterance(plainJp);
				utter.lang = 'ja-JP';
				utter.rate = playbackRate;
				const voices = window.speechSynthesis.getVoices();
				const jaVoice = voices.find((v) => v.lang === 'ja-JP' || v.lang.startsWith('ja'));
				if (jaVoice) utter.voice = jaVoice;
				utter.onend = () => handleAdvance();
				utter.onerror = () => handleAdvance();
				window.speechSynthesis.speak(utter);
			} catch {
				// Fallback timer handles progression gracefully
			}
		}
	}

	function handleTogglePlay() {
		if (isPlaying) {
			stopShadowing();
			return;
		}
		const startIdx =
			activeSentenceIndex >= 0 && activeSentenceIndex < article.sentences.length
				? activeSentenceIndex
				: 0;
		speakSentenceAt(startIdx, false);
	}

	function handlePrevSentence() {
		const nextIdx = activeSentenceIndex > 0 ? activeSentenceIndex - 1 : 0;
		if (isPlaying) {
			speakSentenceAt(nextIdx, false);
		} else {
			activeSentenceIndex = nextIdx;
			scrollSentenceIntoView(nextIdx);
		}
	}

	function handleNextSentence() {
		const maxIdx = Math.max(0, article.sentences.length - 1);
		const nextIdx = activeSentenceIndex < maxIdx ? activeSentenceIndex + 1 : maxIdx;
		if (isPlaying) {
			speakSentenceAt(nextIdx, false);
		} else {
			activeSentenceIndex = nextIdx;
			scrollSentenceIntoView(nextIdx);
		}
	}

	function handleChangeRate(rate: ShadowingSpeed) {
		playbackRate = rate;
		if (browser) {
			try {
				const raw = localStorage.getItem('duro:ui-prefs:v1');
				const existing = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
				localStorage.setItem(
					'duro:ui-prefs:v1',
					JSON.stringify({ ...existing, ttsRate: rate })
				);
			} catch {
				// Ignore storage errors
			}
		}
		if (isPlaying && activeSentenceIndex >= 0) {
			speakSentenceAt(activeSentenceIndex, singleShotPlay);
		}
	}

	function speakShortWord(word: string) {
		if (!browser || !('speechSynthesis' in window)) return;
		stopShadowing();
		try {
			const utter = new SpeechSynthesisUtterance(word);
			utter.lang = 'ja-JP';
			utter.rate = playbackRate;
			const voices = window.speechSynthesis.getVoices();
			const jaVoice = voices.find((v) => v.lang === 'ja-JP' || v.lang.startsWith('ja'));
			if (jaVoice) utter.voice = jaVoice;
			window.speechSynthesis.speak(utter);
		} catch {
			// Ignore TTS errors
		}
	}

	function getSentenceSegments(sentence: ReadingSentence): RubySegment[] {
		if (sentence.rubySegments && sentence.rubySegments.length > 0) {
			return sentence.rubySegments;
		}
		return parseArticleRubySegments(sentence.jpRuby);
	}

	function handleRubyWordClick(seg: RubySegment, sentence: ReadingSentence) {
		if (!seg.f) return;
		const glossaryHit = ARTICLE_VOCAB_GLOSSARY[seg.t];
		const vocab: ArticleVocabItem = glossaryHit ?? {
			id: `vocab:${seg.t}`,
			headword: seg.t,
			reading: seg.f,
			meaningVi: `Từ xuất hiện trong câu: "${sentence.viText}"`,
			jlptLevel: article.jlptLevel
		};
		selectedWord = {
			vocab,
			sentenceIndex: sentence.index,
			sentenceJpRuby: sentence.jpRuby,
			sentenceVi: sentence.viText
		};
	}

	async function handleSaveWordToSrs(
		vocab: ArticleVocabItem,
		exampleRuby?: string,
		exampleVi?: string
	) {
		await saveItemToSrs({
			targetType: 'vocab',
			targetId: vocab.id,
			headword: vocab.headword,
			reading: vocab.reading,
			meaningVi: vocab.meaningVi,
			sinoVi: vocab.sinoVi,
			jlptLevel: vocab.jlptLevel,
			exampleRuby,
			exampleVi
		});
		savedKeys = { ...savedKeys, [vocab.id]: true };
		showToast(`Đã lưu từ "${vocab.headword}" vào Sổ tay FSRS!`);
	}

	async function handleSaveSentenceToSrs(sentence: ReadingSentence) {
		const plainJp = stripRubyNotation(sentence.jpRuby);
		const readingHira = extractHiraganaReading(sentence.jpRuby);
		const targetId = `reading:${article.slug}:s${sentence.index}`;
		await saveItemToSrs({
			targetType: 'vocab',
			targetId,
			headword: plainJp,
			reading: readingHira,
			meaningVi: sentence.viText,
			jlptLevel: article.jlptLevel,
			exampleRuby: sentence.jpRuby,
			exampleVi: sentence.viText
		});
		savedKeys = { ...savedKeys, [targetId]: true };
		showToast(`Đã lưu Câu ${sentence.index + 1} vào Sổ tay FSRS!`);
	}

	function handleAskAiSentence(sentence: ReadingSentence) {
		const plainJp = stripRubyNotation(sentence.jpRuby);
		aiDrawer.openExplain({
			mode: 'micro_tutor',
			targetType: 'sentence',
			targetId: `${article.slug}:s${sentence.index}`,
			targetText: plainJp,
			customQuestionVi: `Hãy mổ xẻ cấu trúc ngữ pháp, trợ từ và vai trò từng vế của câu này (JLPT ${article.jlptLevel}): "${plainJp}" (Nghĩa: ${sentence.viText})`,
			userJlptLevel: article.jlptLevel
		});
	}

	function handleAskAiWord(vocab: ArticleVocabItem) {
		aiDrawer.openExplain({
			mode: 'micro_tutor',
			targetType: 'vocab',
			targetId: vocab.id,
			targetText: vocab.headword,
			customQuestionVi: `Giải thích sắc thái cách dùng, âm Hán Việt và ví dụ thực tế của từ "${vocab.headword}" (${vocab.reading}) trong bài báo cấp độ ${article.jlptLevel}.`,
			userJlptLevel: article.jlptLevel
		});
	}

	function toggleSingleTranslation(sentenceIdx: number) {
		revealedSentences = {
			...revealedSentences,
			[sentenceIdx]: !revealedSentences[sentenceIdx]
		};
	}

	async function handleToggleComplete() {
		const next = await toggleArticleCompleted(article.slug, article.sentences.length);
		showToast(
			next === 'completed'
				? 'Chúc mừng! Bạn đã hoàn thành bài đọc này.'
				: 'Đã chuyển bài báo về trạng thái Đang đọc.'
		);
	}
</script>

<div class="space-y-5">
	<!-- Thanh công cụ dính gọn (Furigana + Dịch + Audio Shadowing ja-JP) -->
	<ShadowingAudioBar
		{furiganaOn}
		{showAllTranslations}
		{isPlaying}
		{playbackMode}
		{playbackRate}
		{activeSentenceIndex}
		totalSentences={article.sentences.length}
		{isBookmarked}
		onToggleFurigana={handleToggleFurigana}
		onToggleTranslations={() => (showAllTranslations = !showAllTranslations)}
		onTogglePlay={handleTogglePlay}
		onStop={() => {
			stopShadowing();
			activeSentenceIndex = -1;
		}}
		onPrevSentence={handlePrevSentence}
		onNextSentence={handleNextSentence}
		onToggleRepeatMode={() =>
			(playbackMode = playbackMode === 'full' ? 'repeat_one' : 'full')}
		onChangeRate={handleChangeRate}
		onToggleBookmark={() => void toggleArticleBookmark(article.slug)}
	/>

	<!-- Thông báo lưu nhanh FSRS -->
	{#if toastMessage}
		<div
			role="status"
			class="flex items-center justify-between rounded-xl border border-brand-yellow bg-bg-yellow-soft px-4 py-2.5 text-sm font-semibold text-[#1C1917]"
		>
			<span class="inline-flex items-center gap-2">
				<CheckCircle2 class="h-4 w-4 text-[#1C1917]" />
				{toastMessage}
			</span>
			<a href={resolve('/study')} class="underline font-bold text-[#1C1917] hover:opacity-80">
				Mở Sổ tay FSRS →
			</a>
		</div>
	{/if}

	<!-- Khung bài báo chính -->
	<article
		class="rounded-2xl border border-border-default bg-bg-surface p-5 sm:p-8 shadow-[var(--shadow-card)] space-y-6"
	>
		<!-- Tiêu đề & Metadata bài báo -->
		<header class="border-b border-border-default pb-5 space-y-3">
			<div class="flex flex-wrap items-center gap-2">
				<span
					class="inline-flex items-center rounded-full px-3 py-1 text-xs font-bold border {article.difficultyTier ===
					'easy'
						? 'bg-[#DCFCE7] text-[#166534] border-[#BBF7D0]'
						: 'bg-bg-yellow-soft text-[#1C1917] border-brand-yellow'}"
				>
					{tierLabel}
				</span>

				<span
					class="inline-flex items-center rounded-full px-3 py-1 text-xs font-bold border {getJlptBadgeStyle(
						article.jlptLevel
					)}"
				>
					JLPT {article.jlptLevel}
				</span>

				<span class="rounded-full bg-bg-subtle px-3 py-1 text-xs font-medium text-text-secondary border border-border-default">
					{article.categoryVi}
				</span>

				<span class="inline-flex items-center gap-1 text-xs font-medium text-text-secondary">
					<Clock class="h-3.5 w-3.5 text-brand-yellow-active" />
					{article.estimatedMinutes} phút · {article.publishedAt}
				</span>
			</div>

			<h1 class="font-jp text-2xl sm:text-[28px] font-bold text-text-primary leading-[2.05]">
				<StreamingRubyText text={article.titleRuby} class="jp-prose-ruby leading-[2.05]" />
			</h1>

			{#if showAllTranslations}
				<p class="text-base sm:text-lg font-semibold text-text-secondary">
					{article.titleVi}
				</p>
			{/if}

			<p class="text-xs text-text-muted">
				💡 Mẹo học nhanh: Chạm vào bất kỳ từ chữ Hán nào trong câu để tra nhanh & lưu vào Sổ tay FSRS, hoặc bấm <strong>✨ Hỏi Duro AI</strong> để phân tích ngữ pháp từng câu.
			</p>
		</header>

		<!-- Danh sách từng câu của bài báo (line-height: 2.05 + Highlight #FEF9C3 khi đang đọc Shadowing) -->
		<div class="space-y-4">
			{#each article.sentences as sentence (sentence.index)}
				{@const isActiveShadowing = activeSentenceIndex === sentence.index}
				{@const isTranslationVisible = showAllTranslations || Boolean(revealedSentences[sentence.index])}
				{@const sentenceTargetId = `reading:${article.slug}:s${sentence.index}`}
				{@const isSentenceSaved = Boolean(savedKeys[sentenceTargetId])}
				{@const segments = getSentenceSegments(sentence)}

				<div
					id="reading-sentence-{sentence.index}"
					class="rounded-2xl border p-4 sm:p-5 transition-all {isActiveShadowing
						? 'bg-[#FEF9C3] border-brand-yellow shadow-xs text-[#1C1917]'
						: 'bg-bg-canvas border-border-default hover:border-border-strong'}"
				>
					<div class="flex items-start gap-3">
						<!-- Số thứ tự câu & Nút phát Shadowing 1 câu -->
						<button
							type="button"
							onclick={() => speakSentenceAt(sentence.index, true)}
							aria-label="Nghe Shadowing câu {sentence.index + 1}"
							title="Phát âm câu này (ja-JP)"
							class="mt-1.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border text-xs font-bold transition-colors cursor-pointer {isActiveShadowing
								? 'bg-brand-yellow border-brand-yellow text-[#1C1917]'
								: 'bg-bg-surface border-border-default text-text-secondary hover:bg-bg-yellow-soft hover:text-[#1C1917]'}"
						>
							{#if isActiveShadowing && isPlaying}
								<Volume2 class="h-4 w-4 text-[#1C1917]" />
							{:else}
								{sentence.index + 1}
							{/if}
						</button>

						<div class="flex-1 min-w-0 space-y-2.5">
							<!-- Văn bản tiếng Nhật chuẩn line-height: 2.05, 0 {@html}, từ có Furigana bấm được -->
							<p class="jp-prose-ruby font-jp text-[18px] sm:text-[19px] leading-[2.05] text-[#1C1917]">
								{#each segments as seg, segIdx (segIdx)}
									{#if seg.f}
										<button
											type="button"
											onclick={() => handleRubyWordClick(seg, sentence)}
											class="inline cursor-pointer rounded-md px-0.5 transition-colors hover:bg-brand-yellow/30 focus-visible:outline-2 focus-visible:outline-brand-yellow text-[#1C1917] leading-[2.05]"
											title="Chạm để xem nghĩa & lưu từ {seg.t} vào Sổ tay FSRS"
										>
											<ruby class="duro-ruby">{seg.t}<rp>(</rp><rt>{seg.f}</rt><rp>)</rp></ruby>
										</button>
									{:else}
										<span>{seg.t}</span>
									{/if}
								{/each}
							</p>

							<!-- Bản dịch tiếng Việt từng câu -->
							{#if isTranslationVisible}
								<p
									class="text-sm sm:text-[15px] leading-relaxed {isActiveShadowing
										? 'text-[#1C1917] font-medium'
										: 'text-text-secondary'}"
								>
									{sentence.viText}
								</p>
							{/if}

							<!-- Thẻ tra nhanh từ khóa ngay dưới câu đang chọn -->
							{#if selectedWord && selectedWord.sentenceIndex === sentence.index}
								<div
									class="mt-2 rounded-xl border border-brand-yellow bg-bg-surface p-3.5 text-text-primary shadow-xs space-y-2"
								>
									<div class="flex flex-wrap items-center justify-between gap-2">
										<div class="flex flex-wrap items-center gap-2">
											<span class="font-jp text-lg font-bold text-text-primary leading-[2.05]">
												<ruby class="duro-ruby"
													>{selectedWord.vocab.headword}<rt>{selectedWord.vocab.reading}</rt></ruby
												>
											</span>
											{#if selectedWord.vocab.sinoVi}
												<span
													data-hanviet-badge
													class="rounded-md bg-bg-subtle px-2 py-0.5 text-xs font-bold text-brand-yellow-active border border-border-default"
												>
													{selectedWord.vocab.sinoVi}
												</span>
											{/if}
											<span
												class="rounded-full px-2 py-0.5 text-[11px] font-bold border {getJlptBadgeStyle(
													selectedWord.vocab.jlptLevel
												)}"
											>
												{selectedWord.vocab.jlptLevel}
											</span>
										</div>

										<button
											type="button"
											onclick={() => (selectedWord = null)}
											aria-label="Đóng thẻ từ khóa"
											class="rounded-lg p-1 text-text-secondary hover:bg-bg-subtle cursor-pointer"
										>
											<X class="h-4 w-4" />
										</button>
									</div>

									<p class="text-sm text-text-secondary">{selectedWord.vocab.meaningVi}</p>

									<div class="flex flex-wrap items-center gap-2 pt-1">
										<button
											type="button"
											onclick={() => speakShortWord(selectedWord!.vocab.headword)}
											class="inline-flex items-center gap-1 rounded-lg border border-border-default bg-bg-subtle px-2.5 py-1.5 text-xs font-semibold text-text-primary hover:bg-bg-yellow-tint cursor-pointer"
										>
											<Volume2 class="h-3.5 w-3.5 text-brand-yellow-active" />
											Nghe từ
										</button>

										<button
											type="button"
											onclick={() =>
												void handleSaveWordToSrs(
													selectedWord!.vocab,
													selectedWord!.sentenceJpRuby,
													selectedWord!.sentenceVi
												)}
											class="inline-flex items-center gap-1 rounded-lg bg-brand-yellow px-3 py-1.5 text-xs font-bold text-[#1C1917] hover:bg-brand-yellow-hover cursor-pointer"
										>
											{#if savedKeys[selectedWord.vocab.id]}
												<Check class="h-3.5 w-3.5 text-[#1C1917]" />
												<span>Đã lưu FSRS</span>
											{:else}
												<Star class="h-3.5 w-3.5 text-[#1C1917]" />
												<span>Lưu từ vào Sổ tay FSRS</span>
											{/if}
										</button>

										<button
											type="button"
											onclick={() => handleAskAiWord(selectedWord!.vocab)}
											class="inline-flex items-center gap-1 rounded-lg border border-brand-yellow bg-bg-yellow-soft px-3 py-1.5 text-xs font-bold text-[#1C1917] hover:bg-brand-yellow cursor-pointer"
										>
											<Sparkles class="h-3.5 w-3.5 text-[#1C1917]" />
											<span>✨ Hỏi Duro AI về từ này</span>
										</button>
									</div>
								</div>
							{/if}

							<!-- Dải thao tác nhanh dưới mỗi câu -->
							<div class="flex flex-wrap items-center gap-2 pt-1">
								<button
									type="button"
									onclick={() => speakSentenceAt(sentence.index, true)}
									class="inline-flex items-center gap-1 rounded-lg border border-border-default bg-bg-surface px-2.5 py-1 text-xs font-semibold text-text-primary hover:bg-bg-yellow-soft cursor-pointer"
								>
									<Volume2 class="h-3.5 w-3.5 text-brand-yellow-active" />
									<span>Shadowing câu</span>
								</button>

								{#if !showAllTranslations}
									<button
										type="button"
										onclick={() => toggleSingleTranslation(sentence.index)}
										class="inline-flex items-center gap-1 rounded-lg border border-border-default bg-bg-surface px-2.5 py-1 text-xs font-semibold text-text-primary hover:bg-bg-subtle cursor-pointer"
									>
										{#if revealedSentences[sentence.index]}
											<EyeOff class="h-3.5 w-3.5" />
											<span>Ẩn dịch</span>
										{:else}
											<Eye class="h-3.5 w-3.5" />
											<span>Xem dịch câu</span>
										{/if}
									</button>
								{/if}

								<button
									type="button"
									onclick={() => void handleSaveSentenceToSrs(sentence)}
									class="inline-flex items-center gap-1 rounded-lg border border-border-default bg-bg-surface px-2.5 py-1 text-xs font-semibold text-text-primary hover:bg-bg-yellow-soft cursor-pointer"
								>
									{#if isSentenceSaved}
										<Check class="h-3.5 w-3.5 text-success-fg" />
										<span class="text-success-fg">Đã lưu Sổ tay</span>
									{:else}
										<Star class="h-3.5 w-3.5 text-brand-yellow-active" />
										<span>Lưu câu FSRS</span>
									{/if}
								</button>

								<button
									type="button"
									onclick={() => handleAskAiSentence(sentence)}
									class="inline-flex items-center gap-1 rounded-lg border border-brand-yellow bg-bg-yellow-soft px-2.5 py-1 text-xs font-bold text-[#1C1917] hover:bg-brand-yellow transition-colors cursor-pointer"
								>
									<Sparkles class="h-3.5 w-3.5 text-[#1C1917]" />
									<span>✨ Hỏi Duro AI mổ xẻ cấu trúc câu này</span>
								</button>
							</div>
						</div>
					</div>
				</div>
			{/each}
		</div>

		<!-- Footer đánh dấu hoàn thành bài đọc -->
		<footer class="flex flex-wrap items-center justify-between gap-3 border-t border-border-default pt-5">
			<div class="text-sm text-text-secondary">
				{#if isCompleted}
					<span class="inline-flex items-center gap-1.5 font-semibold text-success-fg">
						<CheckCircle2 class="h-4 w-4" />
						Bạn đã hoàn thành bài đọc này!
					</span>
				{:else}
					<span>Đọc xong hoặc nghe hết Audio Shadowing để ghi nhận hoàn thành bài báo.</span>
				{/if}
			</div>

			<button
				type="button"
				onclick={() => void handleToggleComplete()}
				class="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-colors cursor-pointer {isCompleted
					? 'bg-bg-subtle text-text-primary border border-border-default hover:bg-bg-yellow-tint'
					: 'bg-brand-yellow text-[#1C1917] hover:bg-brand-yellow-hover'}"
			>
				<CheckCircle2 class="h-4 w-4" />
				<span>{isCompleted ? 'Đánh dấu Đang đọc lại' : 'Đánh dấu Đã hoàn thành bài đọc'}</span>
			</button>
		</footer>
	</article>

	<!-- Bảng Từ Khóa Trọng Tâm Trong Bài (Lưu nhanh 1 chạm vào FSRS) -->
	{#if keyVocabList.length > 0}
		<section
			aria-label="Từ khóa trọng tâm trong bài đọc"
			class="rounded-2xl border border-border-default bg-bg-surface p-5 sm:p-6 shadow-[var(--shadow-card)] space-y-4"
		>
			<div class="flex flex-wrap items-center justify-between gap-2">
				<h2 class="inline-flex items-center gap-2 text-base sm:text-lg font-bold text-text-primary">
					<BookMarked class="h-5 w-5 text-brand-yellow-active" />
					<span>Từ khóa trọng tâm rút từ bài đọc ({keyVocabList.length})</span>
				</h2>
				<span class="text-xs text-text-secondary">Lưu nhanh vào Sổ tay FSRS v5 chỉ với 1 chạm</span>
			</div>

			<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
				{#each keyVocabList as vocab (vocab.id)}
					{@const isSaved = Boolean(savedKeys[vocab.id])}
					<div
						class="flex items-start justify-between gap-3 rounded-xl border border-border-default bg-bg-subtle/60 p-3.5"
					>
						<div class="min-w-0 space-y-1">
							<div class="flex flex-wrap items-center gap-2">
								<span class="font-jp text-base font-bold text-text-primary leading-[2.05]">
									<ruby class="duro-ruby">{vocab.headword}<rt>{vocab.reading}</rt></ruby>
								</span>
								{#if vocab.sinoVi}
									<span
										data-hanviet-badge
										class="rounded bg-bg-surface px-1.5 py-0.5 text-[11px] font-bold text-brand-yellow-active border border-border-default"
									>
										{vocab.sinoVi}
									</span>
								{/if}
								<span
									class="rounded-full px-2 py-0.5 text-[11px] font-bold border {getJlptBadgeStyle(
										vocab.jlptLevel
									)}"
								>
									{vocab.jlptLevel}
								</span>
							</div>
							<p class="text-xs sm:text-sm text-text-secondary line-clamp-2">
								{vocab.meaningVi}
							</p>
						</div>

						<div class="flex shrink-0 items-center gap-1.5">
							<button
								type="button"
								onclick={() => speakShortWord(vocab.headword)}
								aria-label="Nghe phát âm từ {vocab.headword}"
								class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-default bg-bg-surface text-text-primary hover:bg-bg-yellow-tint cursor-pointer"
							>
								<Volume2 class="h-3.5 w-3.5 text-brand-yellow-active" />
							</button>

							<button
								type="button"
								onclick={() => void handleSaveWordToSrs(vocab, article.sentences[0]?.jpRuby, article.sentences[0]?.viText)}
								class="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors cursor-pointer {isSaved
									? 'bg-success-bg text-success-fg'
									: 'bg-bg-yellow-soft border border-brand-yellow text-[#1C1917] hover:bg-brand-yellow'}"
							>
								{#if isSaved}
									<Check class="h-3.5 w-3.5" />
									<span>Đã lưu</span>
								{:else}
									<Star class="h-3.5 w-3.5 text-[#1C1917]" />
									<span>Lưu FSRS</span>
								{/if}
							</button>

							<button
								type="button"
								onclick={() => handleAskAiWord(vocab)}
								aria-label="Hỏi Duro AI về từ {vocab.headword}"
								title="Hỏi Duro AI về từ này"
								class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-brand-yellow bg-bg-yellow-soft text-[#1C1917] hover:bg-brand-yellow cursor-pointer"
							>
								<Sparkles class="h-3.5 w-3.5 text-[#1C1917]" />
							</button>
						</div>
					</div>
				{/each}
			</div>
		</section>
	{/if}
</div>
