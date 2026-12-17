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
	import { searchDictionary } from '$api/client';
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

	const furiganaOn = $derived(uiPrefs.furigana);
	const playbackRate = $derived<ShadowingSpeed>(
		uiPrefs.ttsRate === 0.75 || uiPrefs.ttsRate === 1.25 ? uiPrefs.ttsRate : 1.0
	);

	let showAllTranslations = $state(true);
	let revealedSentences = $state<Record<number, boolean>>({});
	let isPlaying = $state(false);
	let singleShotPlay = $state(false);
	let playbackMode = $state<ShadowingMode>('full');
	let activeSentenceIndex = $state<number>(-1);

	let selectedWord = $state<{
		vocab: ArticleVocabItem;
		sentenceIndex: number;
		sentenceJpRuby: string;
		sentenceVi: string;
		lookupState: 'resolved' | 'loading' | 'not_found';
	} | null>(null);

	let savedKeys = $state<Record<string, boolean>>({});
	let toastMessage = $state<string | null>(null);

	let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
	let toastTimer: ReturnType<typeof setTimeout> | null = null;
	let wordLookupCtrl: AbortController | null = null;
	let wordLookupSeq = 0;
	let speechSessionSeq = 0;
	let highestReportedSentenceIdx = -1;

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

	// Khi đổi bài đọc mới: Dừng giọng đọc cũ, hủy lookup/timer & đặt lại chỉ số câu
	$effect(() => {
		const slug = article.slug;
		void slug;
		stopShadowing();
		wordLookupCtrl?.abort();
		wordLookupCtrl = null;
		wordLookupSeq += 1;
		activeSentenceIndex = -1;
		selectedWord = null;
		revealedSentences = {};
		highestReportedSentenceIdx = -1;
		return () => {
			stopShadowing();
			wordLookupCtrl?.abort();
			wordLookupCtrl = null;
			if (toastTimer !== null) {
				clearTimeout(toastTimer);
				toastTimer = null;
			}
		};
	});

	// Cập nhật tiến độ đọc mượt mà ngay cả khi người học đọc thầm không bật Audio Shadowing
	$effect(() => {
		if (!browser) return;
		const slug = article.slug;
		const total = article.sentences.length;
		if (total === 0 || typeof IntersectionObserver === 'undefined') return;

		let hasScrolled = false;
		const onScroll = () => {
			if (window.scrollY > 40) hasScrolled = true;
		};
		window.addEventListener('scroll', onScroll, { passive: true });

		const observer = new IntersectionObserver(
			(entries) => {
				if (!hasScrolled) return;
				let maxVisibleIdx = -1;
				for (const entry of entries) {
					if (!entry.isIntersecting) continue;
					const idxAttr = entry.target.getAttribute('data-sentence-idx');
					const parsed = idxAttr !== null ? Number(idxAttr) : -1;
					if (Number.isInteger(parsed) && parsed > maxVisibleIdx) {
						maxVisibleIdx = parsed;
					}
				}
				if (maxVisibleIdx >= 0 && maxVisibleIdx > highestReportedSentenceIdx) {
					highestReportedSentenceIdx = maxVisibleIdx;
					void updateArticleReadingProgress({
						articleSlug: slug,
						sentenceIndex: maxVisibleIdx,
						totalSentences: total
					});
				}
			},
			{ threshold: 0.55 }
		);

		const els = document.querySelectorAll<HTMLElement>('[id^="reading-sentence-"]');
		for (const el of els) {
			observer.observe(el);
		}

		return () => {
			window.removeEventListener('scroll', onScroll);
			observer.disconnect();
		};
	});

	function reportSilentProgress(sentenceIdx: number) {
		if (!browser || sentenceIdx < 0 || sentenceIdx >= article.sentences.length) return;
		if (sentenceIdx <= highestReportedSentenceIdx) return;
		highestReportedSentenceIdx = sentenceIdx;
		void updateArticleReadingProgress({
			articleSlug: article.slug,
			sentenceIndex: sentenceIdx,
			totalSentences: article.sentences.length
		});
	}

	function showToast(msg: string) {
		if (toastTimer !== null) {
			clearTimeout(toastTimer);
			toastTimer = null;
		}
		toastMessage = msg;
		toastTimer = setTimeout(() => {
			toastTimer = null;
			if (toastMessage === msg) toastMessage = null;
		}, 2800);
	}

	function handleToggleFurigana() {
		uiPrefs.toggleFurigana();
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

		highestReportedSentenceIdx = Math.max(highestReportedSentenceIdx, idx);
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
			reportSilentProgress(nextIdx);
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
			reportSilentProgress(nextIdx);
		}
	}

	function handleChangeRate(rate: ShadowingSpeed) {
		uiPrefs.setTtsRate(rate);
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

	function findSentenceForWord(headword: string): ReadingSentence | undefined {
		const needle = headword.trim();
		if (needle) {
			const matched = article.sentences.find(
				(s) => s.jpRuby.includes(needle) || stripRubyNotation(s.jpRuby).includes(needle)
			);
			if (matched) return matched;
		}
		return article.sentences[0];
	}

	async function lookupWordFromDictionary(
		headword: string,
		reading: string,
		signal: AbortSignal
	): Promise<ArticleVocabItem | null> {
		try {
			const vocabRes = await searchDictionary({
				q: headword,
				tab: 'vocab',
				dir: 'auto',
				limit: 5,
				signal
			});
			const vList = vocabRes.vocabItems ?? [];
			const exactVocab =
				vList.find((v) => v.kanjiHeadword === headword || v.kanaReading === reading) ??
				vList.find((v) => v.kanjiHeadword.includes(headword)) ??
				vList[0];
			if (exactVocab) {
				const gloss = exactVocab.sensesVi
					?.flatMap((s) => s.glossesVi ?? [])
					.filter(Boolean)
					.slice(0, 3)
					.join('; ');
				if (gloss) {
					return {
						id: exactVocab.id,
						headword: exactVocab.kanjiHeadword || headword,
						reading: exactVocab.kanaReading || reading,
						sinoVi: exactVocab.sinoVietnamese,
						meaningVi: gloss,
						jlptLevel: exactVocab.jlptLevel ?? article.jlptLevel
					};
				}
			}

			if ([...headword].length === 1) {
				const kanjiRes = await searchDictionary({
					q: headword,
					tab: 'kanji',
					dir: 'auto',
					limit: 3,
					signal
				});
				const kList = kanjiRes.kanjiItems ?? [];
				const exactKanji = kList.find((k) => k.char === headword) ?? kList[0];
				if (exactKanji && exactKanji.meaningVi) {
					return {
						id: `kanji:${exactKanji.char}`,
						headword: exactKanji.char,
						reading: reading || exactKanji.kunyomi?.[0] || exactKanji.onyomi?.[0] || headword,
						sinoVi: exactKanji.sinoVietnamese,
						meaningVi: exactKanji.meaningVi,
						jlptLevel: exactKanji.jlptLevel ?? article.jlptLevel
					};
				}
			}
		} catch {
			// Ignore abort or offline error
		}
		return null;
	}

	function handleRubyWordClick(seg: RubySegment, sentence: ReadingSentence, sIdx: number) {
		if (!seg.f) return;
		reportSilentProgress(sIdx);

		wordLookupCtrl?.abort();
		wordLookupCtrl = null;
		const seq = ++wordLookupSeq;

		const glossaryHit = ARTICLE_VOCAB_GLOSSARY[seg.t];
		if (glossaryHit) {
			selectedWord = {
				vocab: glossaryHit,
				sentenceIndex: sIdx,
				sentenceJpRuby: sentence.jpRuby,
				sentenceVi: sentence.viText,
				lookupState: 'resolved'
			};
			return;
		}

		const fallbackReading = seg.f;
		selectedWord = {
			vocab: {
				id: `vocab:${seg.t}`,
				headword: seg.t,
				reading: fallbackReading,
				meaningVi: '',
				jlptLevel: article.jlptLevel
			},
			sentenceIndex: sIdx,
			sentenceJpRuby: sentence.jpRuby,
			sentenceVi: sentence.viText,
			lookupState: 'loading'
		};

		const ctrl = new AbortController();
		wordLookupCtrl = ctrl;
		void lookupWordFromDictionary(seg.t, fallbackReading, ctrl.signal).then((resolved) => {
			if (seq !== wordLookupSeq || ctrl.signal.aborted) return;
			if (resolved) {
				selectedWord = {
					vocab: resolved,
					sentenceIndex: sIdx,
					sentenceJpRuby: sentence.jpRuby,
					sentenceVi: sentence.viText,
					lookupState: 'resolved'
				};
			} else if (selectedWord && selectedWord.vocab.headword === seg.t) {
				selectedWord = {
					...selectedWord,
					lookupState: 'not_found'
				};
			}
		});
	}

	function isPlaceholderMeaning(text: string): boolean {
		const trimmed = text.trim();
		return !trimmed || trimmed.startsWith('Từ xuất hiện trong câu');
	}

	async function handleSaveWordToSrs(
		vocab: ArticleVocabItem,
		exampleRuby?: string,
		exampleVi?: string
	) {
		let finalVocab = vocab;
		if (isPlaceholderMeaning(finalVocab.meaningVi)) {
			const ctrl = new AbortController();
			const lookedUp = await lookupWordFromDictionary(
				finalVocab.headword,
				finalVocab.reading,
				ctrl.signal
			);
			if (lookedUp) {
				finalVocab = lookedUp;
			}
		}

		if (isPlaceholderMeaning(finalVocab.meaningVi)) {
			showToast(
				`Chưa có nghĩa từ điển cho "${finalVocab.headword}" — hãy bấm "Hỏi Duro AI" để xem giải thích trước khi lưu.`
			);
			return;
		}

		await saveItemToSrs({
			targetType: finalVocab.id.startsWith('kanji:') ? 'kanji' : 'vocab',
			targetId: finalVocab.id,
			headword: finalVocab.headword,
			reading: finalVocab.reading,
			meaningVi: finalVocab.meaningVi,
			sinoVi: finalVocab.sinoVi,
			jlptLevel: finalVocab.jlptLevel,
			exampleRuby,
			exampleVi
		});
		savedKeys = { ...savedKeys, [finalVocab.id]: true, [vocab.id]: true };
		showToast(`Đã lưu từ "${finalVocab.headword}" vào Sổ tay FSRS!`);
	}

	async function handleSaveSentenceToSrs(sentence: ReadingSentence, sIdx: number) {
		reportSilentProgress(sIdx);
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
		reportSilentProgress(sIdx);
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
		reportSilentProgress(sentenceIdx);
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
					data-sentence-idx={sIdx}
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

									{#if selectedWord.lookupState === 'loading'}
										<p class="text-xs font-medium text-text-muted">Đang tra nghĩa từ điển...</p>
									{:else if selectedWord.vocab.meaningVi}
										<p class="text-sm text-text-secondary">{selectedWord.vocab.meaningVi}</p>
									{:else}
										<p class="text-xs leading-relaxed text-text-secondary">
											Chưa có mục nghĩa riêng trong từ điển cục bộ cho từ này — bấm <strong>Hỏi Duro AI về từ này</strong> để xem giải thích sắc thái & cách dùng trong ngữ cảnh.
										</p>
									{/if}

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
											disabled={selectedWord.lookupState === 'loading'}
											onclick={() =>
												void handleSaveWordToSrs(
													selectedWord!.vocab,
													selectedWord!.sentenceJpRuby,
													selectedWord!.sentenceVi
												)}
											class="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-brand-yellow px-3 py-1.5 text-xs font-bold text-[#1C1917] hover:bg-brand-yellow-hover disabled:cursor-not-allowed disabled:opacity-50"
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
								onclick={() => {
									const matchedSentence = findSentenceForWord(vocab.headword);
									void handleSaveWordToSrs(vocab, matchedSentence?.jpRuby, matchedSentence?.viText);
								}}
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
