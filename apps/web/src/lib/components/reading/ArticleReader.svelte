<script lang="ts">
	import { browser } from '$app/environment';
	import { base, resolve } from '$app/paths';
	import {
		BookMarked,
		Calendar,
		Camera,
		Check,
		CheckCircle2,
		Clock,
		Eye,
		EyeOff,
		Lightbulb,
		Newspaper,
		Sparkles,
		Star,
		Volume2,
		X
	} from '@lucide/svelte';
	import StreamingRubyText from '$components/ai/StreamingRubyText.svelte';
	import { saveItemToSrs } from '$db/duro-db';
	import {
		cancelJapaneseSpeech,
		isJapaneseTtsSupported,
		speakJapaneseText
	} from '$japanese/tts';
	import { aiDrawer } from '$runes/ai-drawer.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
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
		resolveNewsImageSrc,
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
	const imageSrc = $derived(resolveNewsImageSrc(base, article.imageUrl, article.slug));
	const imageAlt = $derived(article.imageAltVi ?? article.titleVi);
	const captionJp = $derived(article.imageCaptionJp ?? `写真：${article.titleRuby}`);
	const captionVi = $derived(article.imageCaptionVi ?? `Ảnh minh họa: ${article.titleVi}`);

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

	// Khi đổi bài đọc mới: Dừng giọng đọc cũ & đặt lại activeSentenceIndex = -1 chống tràn "Câu 5/4"
	$effect(() => {
		const slug = article.slug;
		void slug;
		stopShadowing();
		activeSentenceIndex = -1;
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
		cancelJapaneseSpeech();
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

		if (isJapaneseTtsSupported() && plainJp.trim()) {
			speakJapaneseText(plainJp, {
				rate: playbackRate,
				voiceURI: uiPrefs.ttsVoiceURI,
				onEnd: () => handleAdvance(),
				onError: () => handleAdvance()
			});
		}
	}

	function handleTogglePlay() {
		if (isPlaying) {
			stopShadowing();
			return;
		}
		const savedIdx =
			progress?.status === 'reading' && typeof progress.lastSentenceIndex === 'number'
				? progress.lastSentenceIndex
				: 0;
		const startIdx =
			activeSentenceIndex >= 0 && activeSentenceIndex < article.sentences.length
				? activeSentenceIndex
				: savedIdx >= 0 && savedIdx < article.sentences.length
					? savedIdx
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
		stopShadowing();
		speakJapaneseText(word, {
			rate: playbackRate,
			voiceURI: uiPrefs.ttsVoiceURI
		});
	}

	function getSentenceSegments(sentence: ReadingSentence): RubySegment[] {
		if (sentence.rubySegments && sentence.rubySegments.length > 0) {
			return sentence.rubySegments;
		}
		return parseArticleRubySegments(sentence.jpRuby);
	}

	function handleRubyWordClick(seg: RubySegment, sentence: ReadingSentence, sIdx: number) {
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
			sentenceIndex: sIdx,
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

	async function handleSaveSentenceToSrs(sentence: ReadingSentence, sIdx: number) {
		const plainJp = stripRubyNotation(sentence.jpRuby);
		const readingHira = extractHiraganaReading(sentence.jpRuby);
		const targetId = `reading:${article.slug}:s${sIdx}`;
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
		showToast(`Đã lưu Câu ${sIdx + 1} vào Sổ tay FSRS!`);
	}

	function handleAskAiSentence(sentence: ReadingSentence, sIdx: number) {
		const plainJp = stripRubyNotation(sentence.jpRuby);
		aiDrawer.openExplain({
			mode: 'micro_tutor',
			targetType: 'sentence',
			targetId: `${article.slug}:s${sIdx}`,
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
				<CheckCircle2 class="h-4 w-4 text-[#1C1917]" strokeWidth={1.8} />
				{toastMessage}
			</span>
			<a href={resolve('/study')} class="underline font-bold text-[#1C1917] hover:opacity-80">
				Mở Sổ tay FSRS →
			</a>
		</div>
	{/if}

	<!-- Khung bài báo chính theo chuẩn Tờ báo Nhật Bản -->
	<article
		class="space-y-6 rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)] sm:p-8"
	>
		<!-- Tiêu đề, Chuyên mục & Ngày xuất bản -->
		<header class="space-y-3 border-b border-border-default pb-5">
			<div class="flex flex-wrap items-center gap-2">
				<span
					class="inline-flex items-center gap-1.5 rounded-full border border-brand-yellow bg-bg-yellow-soft px-3 py-1 text-xs font-extrabold text-[#1C1917]"
				>
					<Newspaper class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
					{article.categoryVi}
				</span>

				<span
					class="inline-flex items-center rounded-full border px-3 py-1 text-xs font-bold {article.difficultyTier ===
					'easy'
						? 'border-[#D6CCB8] bg-[#FAF6EA] text-[#1C1917]'
						: 'border-brand-yellow bg-bg-yellow-soft text-[#1C1917]'}"
				>
					{tierLabel}
				</span>

				<span
					class="inline-flex items-center rounded-full border px-3 py-1 text-xs font-bold {getJlptBadgeStyle(
						article.jlptLevel
					)}"
				>
					JLPT {article.jlptLevel}
				</span>

				<span class="inline-flex items-center gap-1 text-xs font-medium text-text-secondary">
					<Calendar class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
					{article.publishedAt}
				</span>

				<span class="inline-flex items-center gap-1 text-xs font-medium text-text-secondary">
					<Clock class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
					{article.estimatedMinutes} phút đọc
				</span>
			</div>

			<h1 class="font-jp text-2xl font-bold text-text-primary leading-[2.05] sm:text-[28px]">
				<StreamingRubyText text={article.titleRuby} class="jp-prose-ruby leading-[2.05]" />
			</h1>

			{#if showAllTranslations}
				<p class="text-base font-semibold text-text-secondary sm:text-lg">
					{article.titleVi}
				</p>
			{/if}

			<p class="inline-flex items-start gap-1.5 text-xs text-text-muted">
				<Lightbulb class="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} />
				<span>
					Mẹo học nhanh: Chạm vào bất kỳ từ chữ Hán nào trong câu để tra nhanh & lưu vào Sổ tay FSRS, hoặc bấm <strong>Hỏi Duro AI</strong> để phân tích ngữ pháp từng câu.
				</span>
			</p>
		</header>

		<!-- Khung ảnh báo chí 16:9 sắc nét + Dòng chú thích ảnh song ngữ kiểu báo Nhật (Zero-CLS) -->
		<figure class="overflow-hidden rounded-2xl border border-border-default bg-bg-canvas">
			<div class="aspect-video w-full overflow-hidden bg-bg-subtle">
				<img
					src={imageSrc}
					alt={imageAlt}
					width="1200"
					height="675"
					loading="eager"
					decoding="sync"
					class="h-full w-full object-cover"
				/>
			</div>
			<figcaption class="space-y-1 border-t border-border-default bg-bg-subtle/75 px-4 py-3">
				<div class="flex items-start gap-2 font-jp text-xs font-semibold text-text-primary leading-[2.05] sm:text-[13px]">
					<Camera class="mt-1.5 h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} />
					<p class="jp-prose-ruby leading-[2.05]">
						<StreamingRubyText text={captionJp} class="jp-prose-ruby leading-[2.05]" />
					</p>
				</div>
				<p class="pl-5 text-xs leading-relaxed text-text-secondary">
					{captionVi}
				</p>
			</figcaption>
		</figure>

		<!-- Danh sách từng câu của bài báo (line-height: 2.05 + Highlight #FEF9C3 khi đang đọc Shadowing) -->
		<div class="space-y-4">
			{#each article.sentences as sentence, sIdx (sIdx)}
				{@const isActiveShadowing = activeSentenceIndex === sIdx}
				{@const isTranslationVisible = showAllTranslations || Boolean(revealedSentences[sIdx])}
				{@const sentenceTargetId = `reading:${article.slug}:s${sIdx}`}
				{@const isSentenceSaved = Boolean(savedKeys[sentenceTargetId])}
				{@const segments = getSentenceSegments(sentence)}

				<div
					id="reading-sentence-{sIdx}"
					class="rounded-2xl border p-4 transition-all sm:p-5 {isActiveShadowing
						? 'border-brand-yellow bg-[#FEF9C3] text-[#1C1917] shadow-xs'
						: 'border-border-default bg-bg-canvas hover:border-border-strong'}"
				>
					<div class="flex items-start gap-3">
						<!-- Số thứ tự câu & Nút phát Shadowing 1 câu -->
						<button
							type="button"
							onclick={() => speakSentenceAt(sIdx, true)}
							aria-label="Nghe Shadowing câu {sIdx + 1}"
							title="Phát âm câu này (ja-JP)"
							class="mt-1.5 inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border text-xs font-bold transition-colors {isActiveShadowing
								? 'border-brand-yellow bg-brand-yellow text-[#1C1917]'
								: 'border-border-default bg-bg-surface text-text-secondary hover:bg-bg-yellow-soft hover:text-[#1C1917]'}"
						>
							{#if isActiveShadowing && isPlaying}
								<Volume2 class="h-4 w-4 text-[#1C1917]" strokeWidth={1.8} />
							{:else}
								{sIdx + 1}
							{/if}
						</button>

						<div class="min-w-0 flex-1 space-y-2.5">
							<!-- Văn bản tiếng Nhật chuẩn line-height: 2.05, 0 {@html}, từ có Furigana bấm được -->
							<p class="jp-prose-ruby font-jp text-[18px] text-[#1C1917] leading-[2.05] sm:text-[19px]">
								{#each segments as seg, segIdx (segIdx)}
									{#if seg.f}
										<button
											type="button"
											onclick={() => handleRubyWordClick(seg, sentence, sIdx)}
											class="inline cursor-pointer rounded-md px-0.5 text-[#1C1917] leading-[2.05] transition-colors hover:bg-brand-yellow/30 focus-visible:outline-2 focus-visible:outline-brand-yellow"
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
									class="text-sm leading-relaxed sm:text-[15px] {isActiveShadowing
										? 'font-medium text-[#1C1917]'
										: 'text-text-secondary'}"
								>
									{sentence.viText}
								</p>
							{/if}

							<!-- Thẻ tra nhanh từ khóa ngay dưới câu đang chọn -->
							{#if selectedWord && selectedWord.sentenceIndex === sIdx}
								<div
									class="mt-2 space-y-2 rounded-xl border border-brand-yellow bg-bg-surface p-3.5 text-text-primary shadow-xs"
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
													class="rounded-md border border-border-default bg-bg-subtle px-2 py-0.5 text-xs font-bold text-brand-yellow-text"
												>
													{selectedWord.vocab.sinoVi}
												</span>
											{/if}
											<span
												class="rounded-full border px-2 py-0.5 text-[11px] font-bold {getJlptBadgeStyle(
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
											class="cursor-pointer rounded-lg p-1 text-text-secondary hover:bg-bg-subtle"
										>
											<X class="h-4 w-4" strokeWidth={1.8} />
										</button>
									</div>

									<p class="text-sm text-text-secondary">{selectedWord.vocab.meaningVi}</p>

									<div class="flex flex-wrap items-center gap-2 pt-1">
										<button
											type="button"
											onclick={() => speakShortWord(selectedWord!.vocab.headword)}
											class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border-default bg-bg-subtle px-2.5 py-1.5 text-xs font-semibold text-text-primary hover:bg-bg-yellow-tint"
										>
											<Volume2 class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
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
											class="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-brand-yellow px-3 py-1.5 text-xs font-bold text-[#1C1917] hover:bg-brand-yellow-hover"
										>
											{#if savedKeys[selectedWord.vocab.id]}
												<Check class="h-3.5 w-3.5 text-[#1C1917]" strokeWidth={1.8} />
												<span>Đã lưu FSRS</span>
											{:else}
												<Star class="h-3.5 w-3.5 text-[#1C1917]" strokeWidth={1.8} />
												<span>Lưu từ vào Sổ tay FSRS</span>
											{/if}
										</button>

										<button
											type="button"
											onclick={() => handleAskAiWord(selectedWord!.vocab)}
											class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-brand-yellow bg-bg-yellow-soft px-3 py-1.5 text-xs font-bold text-[#1C1917] hover:bg-brand-yellow"
										>
											<Sparkles class="h-3.5 w-3.5 text-[#1C1917]" strokeWidth={1.8} />
											<span>Hỏi Duro AI về từ này</span>
										</button>
									</div>
								</div>
							{/if}

							<!-- Dải thao tác nhanh dưới mỗi câu -->
							<div class="flex flex-wrap items-center gap-2 pt-1">
								<button
									type="button"
									onclick={() => speakSentenceAt(sIdx, true)}
									class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border-default bg-bg-surface px-2.5 py-1 text-xs font-semibold text-text-primary hover:bg-bg-yellow-soft"
								>
									<Volume2 class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
									<span>Shadowing câu</span>
								</button>

								{#if !showAllTranslations}
									<button
										type="button"
										onclick={() => toggleSingleTranslation(sIdx)}
										class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border-default bg-bg-surface px-2.5 py-1 text-xs font-semibold text-text-primary hover:bg-bg-subtle"
									>
										{#if revealedSentences[sIdx]}
											<EyeOff class="h-3.5 w-3.5" strokeWidth={1.8} />
											<span>Ẩn dịch</span>
										{:else}
											<Eye class="h-3.5 w-3.5" strokeWidth={1.8} />
											<span>Xem dịch câu</span>
										{/if}
									</button>
								{/if}

								<button
									type="button"
									onclick={() => void handleSaveSentenceToSrs(sentence, sIdx)}
									class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border-default bg-bg-surface px-2.5 py-1 text-xs font-semibold text-text-primary hover:bg-bg-yellow-soft"
								>
									{#if isSentenceSaved}
										<Check class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
										<span class="font-bold text-brand-yellow-text">Đã lưu Sổ tay</span>
									{:else}
										<Star class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
										<span>Lưu câu FSRS</span>
									{/if}
								</button>

								<button
									type="button"
									onclick={() => handleAskAiSentence(sentence, sIdx)}
									class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-brand-yellow bg-bg-yellow-soft px-2.5 py-1 text-xs font-bold text-[#1C1917] transition-colors hover:bg-brand-yellow"
								>
									<Sparkles class="h-3.5 w-3.5 text-[#1C1917]" strokeWidth={1.8} />
									<span>Hỏi Duro AI mổ xẻ cấu trúc câu này</span>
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
					<span class="inline-flex items-center gap-1.5 font-semibold text-brand-yellow-text">
						<CheckCircle2 class="h-4 w-4" strokeWidth={1.8} />
						Bạn đã hoàn thành bài đọc này!
					</span>
				{:else}
					<span>Đọc xong hoặc nghe hết Audio Shadowing để ghi nhận hoàn thành bài báo.</span>
				{/if}
			</div>

			<button
				type="button"
				onclick={() => void handleToggleComplete()}
				class="inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-colors {isCompleted
					? 'border border-border-default bg-bg-subtle text-text-primary hover:bg-bg-yellow-tint'
					: 'bg-brand-yellow text-[#1C1917] hover:bg-brand-yellow-hover'}"
			>
				<CheckCircle2 class="h-4 w-4" strokeWidth={1.8} />
				<span>{isCompleted ? 'Đánh dấu Đang đọc lại' : 'Đánh dấu Đã hoàn thành bài đọc'}</span>
			</button>
		</footer>
	</article>

	<!-- Bảng Từ Khóa Trọng Tâm Trong Bài (Lưu nhanh 1 chạm vào FSRS) -->
	{#if keyVocabList.length > 0}
		<section
			aria-label="Từ khóa trọng tâm trong bài đọc"
			class="space-y-4 rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)] sm:p-6"
		>
			<div class="flex flex-wrap items-center justify-between gap-2">
				<h2 class="inline-flex items-center gap-2 text-base font-bold text-text-primary sm:text-lg">
					<BookMarked class="h-5 w-5 text-brand-yellow-text" strokeWidth={1.8} />
					<span>Từ khóa trọng tâm rút từ bài đọc ({keyVocabList.length})</span>
				</h2>
				<span class="text-xs text-text-secondary">Lưu nhanh vào Sổ tay FSRS v5 chỉ với 1 chạm</span>
			</div>

			<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
										class="rounded border border-border-default bg-bg-surface px-1.5 py-0.5 text-[11px] font-bold text-brand-yellow-text"
									>
										{vocab.sinoVi}
									</span>
								{/if}
								<span
									class="rounded-full border px-2 py-0.5 text-[11px] font-bold {getJlptBadgeStyle(
										vocab.jlptLevel
									)}"
								>
									{vocab.jlptLevel}
								</span>
							</div>
							<p class="line-clamp-2 text-xs text-text-secondary sm:text-sm">
								{vocab.meaningVi}
							</p>
						</div>

						<div class="flex shrink-0 items-center gap-1.5">
							<button
								type="button"
								onclick={() => speakShortWord(vocab.headword)}
								aria-label="Nghe phát âm từ {vocab.headword}"
								class="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-border-default bg-bg-surface text-text-primary hover:bg-bg-yellow-tint"
							>
								<Volume2 class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
							</button>

							<button
								type="button"
								onclick={() => void handleSaveWordToSrs(vocab, article.sentences[0]?.jpRuby, article.sentences[0]?.viText)}
								class="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors {isSaved
									? 'border border-brand-yellow/60 bg-[#FEF9C3] text-[#1C1917]'
									: 'border border-brand-yellow bg-bg-yellow-soft text-[#1C1917] hover:bg-brand-yellow'}"
							>
								{#if isSaved}
									<Check class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
									<span>Đã lưu</span>
								{:else}
									<Star class="h-3.5 w-3.5 text-[#1C1917]" strokeWidth={1.8} />
									<span>Lưu FSRS</span>
								{/if}
							</button>

							<button
								type="button"
								onclick={() => handleAskAiWord(vocab)}
								aria-label="Hỏi Duro AI về từ {vocab.headword}"
								title="Hỏi Duro AI về từ này"
								class="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-brand-yellow bg-bg-yellow-soft text-[#1C1917] hover:bg-brand-yellow"
							>
								<Sparkles class="h-3.5 w-3.5 text-[#1C1917]" strokeWidth={1.8} />
							</button>
						</div>
					</div>
				{/each}
			</div>
		</section>
	{/if}
</div>
