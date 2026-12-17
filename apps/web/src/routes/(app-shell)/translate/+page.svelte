<script lang="ts">
	import {
		AlertTriangle,
		Check,
		Copy,
		Crown,
		Eraser,
		Languages,
		Scale,
		Sparkles,
		Square,
		Star,
		Volume2
	} from '@lucide/svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { searchDictionary, tokenizeJapaneseText } from '$api/client';
	import StreamingRubyText from '$components/ai/StreamingRubyText.svelte';
	import { saveItemToSrs } from '$db/duro-db';
	import { cancelJapaneseSpeech, speakJapaneseText } from '$japanese/tts';
	import { aiDrawer } from '$runes/ai-drawer.svelte';
	import { entitlements } from '$runes/entitlements.svelte';
	import { omniSearch } from '$runes/omni-search.svelte';
	import { quickLookup } from '$runes/quick-lookup.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import type { KanjiMiniCard, TokenInfo, TokenizeResponse } from '$types/contracts';

	const SAMPLE_TEXTS = [
		{
			label: 'Giao tiếp hàng ngày (N5–N4)',
			text: '毎日日本語を勉強しています。分からない言葉があったら、すぐ辞書で調べます。'
		},
		{
			label: 'Email công sở IT / BrSE (N3–N2)',
			text: 'お忙しいところ恐れ入りますが、添付の仕様書をご確認いただけますでしょうか。ご不明な点がございましたら、いつでもご連絡ください。'
		},
		{
			label: 'Đoạn văn tin tức ngắn (N3)',
			text: '今年の春は気温が高かったため、東京の桜が例年より早く咲き始めました。'
		}
	];

	const POS_LABELS_VI: Record<string, string> = {
		noun: 'Danh từ',
		verb: 'Động từ',
		'adj-i': 'Tính từ -i',
		'adj-na': 'Tính từ -na',
		adverb: 'Phó từ',
		particle: 'Trợ từ',
		aux: 'Trợ động từ',
		conjunction: 'Liên từ',
		prenominal: 'Liên thể từ',
		prefix: 'Tiền tố',
		suffix: 'Hậu tố',
		interjection: 'Thán từ',
		other: 'Từ vựng'
	};

	function formatPosLabelVi(pos: string): string {
		const key = pos.trim().toLowerCase();
		return POS_LABELS_VI[key] ?? pos;
	}

	function isNonWordToken(tok: TokenInfo): boolean {
		const p = tok.pos.trim().toLowerCase();
		return (
			p === 'symbol' ||
			p === 'whitespace' ||
			tok.pos === 'Dấu câu' ||
			/^[\p{P}\p{S}\s]+$/u.test(tok.surface)
		);
	}

	let inputText = $state(SAMPLE_TEXTS[0].text);
	let showRomaji = $state(true);
	let colorizePos = $state(true);
	let activeMode = $state<'tokenize' | 'ai_deep' | 'register_3'>('tokenize');
	let isAnalyzing = $state(false);
	let isSpeaking = $state(false);
	let copied = $state(false);
	let savedTokenSet = $state.raw<Record<string, boolean>>({});
	let analysis = $state.raw<TokenizeResponse | null>(null);

	let abortCtrl: AbortController | null = null;
	let debounceId: ReturnType<typeof setTimeout> | null = null;
	let tokenizeSeq = 0;

	const trimmedLength = $derived(inputText.trim().length);
	const hasInput = $derived(trimmedLength > 0);
	const translateLimit = $derived(entitlements.checkLimit('translateChars', trimmedLength));
	const effectiveMaxChars = $derived(
		entitlements.billingEnabled && translateLimit.limit > 0 ? translateLimit.limit : 5000
	);
	const exceedsPlanCharLimit = $derived(entitlements.billingEnabled && !translateLimit.allowed);
	const exceedsAiWindow = $derived(trimmedLength > 1500);

	async function runTokenize(text: string) {
		const trimmed = text.trim();
		const seq = ++tokenizeSeq;
		abortCtrl?.abort();

		if (!trimmed) {
			analysis = null;
			omniSearch.focusedKanjiList = [];
			isAnalyzing = false;
			return;
		}

		const ctrl = new AbortController();
		abortCtrl = ctrl;
		isAnalyzing = true;

		const sliceCap =
			entitlements.billingEnabled && translateLimit.limit > 0
				? Math.min(5000, translateLimit.limit)
				: 5000;
		const effectiveSlice = trimmed.slice(0, sliceCap);

		try {
			const res = await tokenizeJapaneseText(
				{ text: effectiveSlice, includeDictPreview: true },
				{ signal: ctrl.signal }
			);
			if (seq !== tokenizeSeq || ctrl.signal.aborted) return;
			analysis = res;

			const kanjiChars = Array.from(effectiveSlice).filter((c) =>
				/[\u4e00-\u9fff\u3400-\u4dbf]/.test(c)
			);
			const uniqueKanji = [...new SvelteSet(kanjiChars)].slice(0, 6);
			if (uniqueKanji.length > 0) {
				const kanjiRes = await searchDictionary({
					q: uniqueKanji.join(''),
					tab: 'kanji',
					limit: 12,
					signal: ctrl.signal
				});
				if (seq !== tokenizeSeq || ctrl.signal.aborted) return;

				const byChar = new Map((kanjiRes.kanjiItems ?? []).map((k) => [k.char, k]));
				const resolvedCards: KanjiMiniCard[] = [];
				for (const ch of uniqueKanji) {
					const k = byChar.get(ch);
					if (k) {
						resolvedCards.push({
							char: k.char,
							sinoVietnamese: k.sinoVietnamese,
							meaningVi: k.meaningVi,
							jlptLevel: k.jlptLevel,
							strokeCount: k.strokeCount
						});
					}
				}
				omniSearch.setFocusedContext(null, resolvedCards);
			} else {
				omniSearch.focusedKanjiList = [];
			}
			isAnalyzing = false;
		} catch (err) {
			if ((err as Error).name === 'AbortError') return;
			if (seq === tokenizeSeq) {
				isAnalyzing = false;
			}
		}
	}

	// Auto-analyze with 220ms debounce when inputText changes + abort in-flight request on re-run/unmount
	$effect(() => {
		const current = inputText;
		if (debounceId) clearTimeout(debounceId);
		debounceId = setTimeout(() => {
			void runTokenize(current);
		}, 220);
		return () => {
			if (debounceId) clearTimeout(debounceId);
			abortCtrl?.abort();
		};
	});

	// Cancel ongoing speech synthesis when navigating away from /translate
	$effect(() => {
		return () => {
			abortCtrl?.abort();
			cancelJapaneseSpeech();
		};
	});

	function handleToggleSpeakParagraph() {
		if (isSpeaking) {
			cancelJapaneseSpeech();
			isSpeaking = false;
			return;
		}
		if (!inputText.trim()) return;
		const started = speakJapaneseText(inputText, {
			rate: uiPrefs.ttsRate,
			voiceURI: uiPrefs.ttsVoiceURI,
			onStart: () => {
				isSpeaking = true;
			},
			onEnd: () => {
				isSpeaking = false;
			},
			onError: () => {
				isSpeaking = false;
			}
		});
		if (started) isSpeaking = true;
	}

	function handleTokenClick(token: TokenInfo, event: MouseEvent) {
		if (isNonWordToken(token) || !token.surface.trim()) return;
		const el = event.currentTarget as HTMLElement;
		quickLookup.openAt({
			text: token.baseForm && token.baseForm !== '*' ? token.baseForm : token.surface,
			rect: el.getBoundingClientRect(),
			token
		});
	}

	function posChipStyle(pos: string): string {
		if (!colorizePos) return 'border-transparent hover:border-brand-yellow hover:bg-bg-yellow-tint';
		const p = pos.toLowerCase();
		if (p.includes('verb') || p.includes('động')) {
			return 'border-brand-yellow/60 bg-bg-yellow-tint/70 text-text-on-yellow';
		}
		if (p.includes('noun') || p.includes('danh')) {
			return 'border-border-strong bg-bg-subtle text-text-primary';
		}
		if (p.includes('adj') || p.includes('tính')) {
			return 'border-brand-yellow bg-bg-yellow-soft/85 text-text-on-yellow';
		}
		if (p.includes('particle') || p.includes('trợ')) {
			return 'border-border-default bg-bg-canvas text-text-secondary';
		}
		return 'border-border-default bg-bg-surface text-text-primary';
	}

	// Deduplicate extracted content tokens by baseForm (fallback surface)
	const contentTokens = $derived.by(() => {
		const seen = new SvelteSet<string>();
		const unique: TokenInfo[] = [];
		for (const t of analysis?.tokens ?? []) {
			if (
				t.surface.trim().length === 0 ||
				isNonWordToken(t) ||
				(!t.shortGlossVi && !/[\u4e00-\u9fff\u3400-\u4dbf]/.test(t.surface))
			) {
				continue;
			}
			const dedupKey = (t.baseForm && t.baseForm !== '*' ? t.baseForm : t.surface).trim();
			if (!dedupKey || seen.has(dedupKey)) continue;
			seen.add(dedupKey);
			unique.push(t);
		}
		return unique;
	});

	async function handleCopyRuby() {
		if (!analysis) return;
		const textToCopy = analysis.fullRubyNotation || inputText;
		try {
			await navigator.clipboard?.writeText(textToCopy);
			copied = true;
			setTimeout(() => {
				copied = false;
			}, 1600);
		} catch {
			// Ignore clipboard permission blocks in restricted contexts
		}
	}

	async function handleSaveToken(tok: TokenInfo) {
		const key = tok.baseForm && tok.baseForm !== '*' ? tok.baseForm : tok.surface;
		await saveItemToSrs({
			targetType: 'vocab',
			targetId: tok.dictEntryId ?? `nlp:${key}`,
			headword: key,
			reading: tok.readingHira || key,
			meaningVi: tok.shortGlossVi ?? 'Từ vựng trích từ đoạn văn',
			sinoVi: tok.sinoVi
		});
		savedTokenSet = { ...savedTokenSet, [key]: true };
	}

	function openTranslateUpgradePrompt() {
		entitlements.openUpgradeModal({
			feature: 'translate5000Chars',
			requiredTier: 'pro',
			titleVi: 'Mở khóa Dịch & Phân tích văn bản dài 5.000 ký tự',
			descVi: `Gói hiện tại hỗ trợ tối đa ${effectiveMaxChars.toLocaleString('vi-VN')} ký tự mỗi lần phân tích. Nâng cấp Pro hoặc Ultra Vĩnh viễn để dịch trọn email và bài báo dài tới 5.000 ký tự.`
		});
	}

	function triggerDeepAiTranslate() {
		if (!hasInput) return;
		if (exceedsPlanCharLimit) {
			openTranslateUpgradePrompt();
			return;
		}
		activeMode = 'ai_deep';
		aiDrawer.openExplain({
			mode: 'deep_translate',
			targetType: 'sentence',
			targetText: inputText.trim().slice(0, 1500),
			userJlptLevel: uiPrefs.targetJlpt
		});
	}

	function triggerRegisterCheck() {
		if (!hasInput) return;
		if (exceedsPlanCharLimit) {
			openTranslateUpgradePrompt();
			return;
		}
		activeMode = 'register_3';
		aiDrawer.openRegisterCheck(inputText.trim().slice(0, 1500));
	}
</script>

<svelte:head>
	<title>Dịch &amp; Phân Tích Văn Bản Kagome v2 + Văn Phong 3 Lớp | Duro</title>
</svelte:head>

<div class="space-y-5">
	<!-- Header & 3-Mode Switcher -->
	<div
		class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]"
	>
		<div class="flex items-center gap-3">
			<span
				class="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-bg-yellow-soft text-text-on-yellow"
			>
				<Languages class="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
			</span>
			<div>
				<h1 class="text-base font-extrabold text-text-primary sm:text-lg">
					Dịch &amp; Phân Tích Hình Thái Học Tiếng Nhật (0–{effectiveMaxChars.toLocaleString('vi-VN')} ký tự)
				</h1>
				<p class="text-xs text-text-secondary">
					Tách từng từ bằng Go Kagome v2 (&lt; 4ms), chạm vào từ bất kỳ để tra nhanh, hoặc chấm văn phong 3 lớp với Duro AI.
				</p>
			</div>
		</div>

		<div class="flex flex-wrap items-center gap-1.5">
			<button
				type="button"
				onclick={() => (activeMode = 'tokenize')}
				aria-pressed={activeMode === 'tokenize'}
				class="rounded-xl px-3 py-2 text-xs font-extrabold transition-colors {activeMode ===
				'tokenize'
					? 'bg-brand-yellow text-text-on-yellow shadow-2xs'
					: 'border border-border-strong bg-bg-surface text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft'}"
			>
				Tách từ Kagome
			</button>

			<button
				type="button"
				disabled={!hasInput}
				onclick={triggerDeepAiTranslate}
				aria-pressed={activeMode === 'ai_deep'}
				class="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition-colors disabled:cursor-not-allowed disabled:opacity-45 {activeMode ===
				'ai_deep'
					? 'bg-brand-yellow text-text-on-yellow shadow-2xs'
					: 'border border-brand-yellow bg-bg-yellow-soft text-text-on-yellow hover:bg-brand-yellow'}"
			>
				<Sparkles class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				Dịch sâu Duro AI
			</button>

			<button
				type="button"
				disabled={!hasInput}
				onclick={triggerRegisterCheck}
				aria-pressed={activeMode === 'register_3'}
				class="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-45 {activeMode ===
				'register_3'
					? 'bg-brand-yellow text-text-on-yellow shadow-2xs'
					: 'border border-border-strong bg-bg-surface text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft'}"
			>
				<Scale class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				Chấm văn phong 3 lớp
			</button>
		</div>
	</div>

	<!-- Plan / AI Char Limit Warnings -->
	{#if exceedsPlanCharLimit}
		<div
			role="alert"
			class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-yellow bg-bg-yellow-soft px-4 py-3 text-xs text-text-on-yellow"
		>
			<div class="flex items-start gap-2">
				<AlertTriangle class="mt-0.5 h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				<p class="leading-relaxed font-medium">
					Văn bản hiện có <strong>{trimmedLength.toLocaleString('vi-VN')} ký tự</strong>, vượt ngưỡng
					<strong>{effectiveMaxChars.toLocaleString('vi-VN')} ký tự</strong> của gói hiện tại. Hệ thống chỉ phân tích {effectiveMaxChars.toLocaleString('vi-VN')} ký tự đầu tiên.
				</p>
			</div>
			<button
				type="button"
				onclick={openTranslateUpgradePrompt}
				class="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-brand-yellow px-3.5 py-2 text-xs font-extrabold text-text-on-yellow hover:bg-brand-yellow-hover"
			>
				<Crown class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				<span>Mở khóa 5.000 ký tự</span>
			</button>
		</div>
	{:else if exceedsAiWindow}
		<div
			role="status"
			class="flex items-start gap-2 rounded-2xl border border-brand-yellow/60 bg-bg-yellow-tint/70 px-4 py-2.5 text-xs font-medium text-text-on-yellow"
		>
			<AlertTriangle class="mt-0.5 h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
			<p>
				Văn bản dài <strong>{trimmedLength.toLocaleString('vi-VN')} ký tự</strong>: Bộ tách từ Kagome v2 xử lý đủ 5.000 ký tự, còn Dịch sâu AI &amp; Chấm văn phong 3 lớp sẽ tập trung phân tích <strong>1.500 ký tự đầu tiên</strong> để đảm bảo độ chính xác cao nhất.
			</p>
		</div>
	{/if}

	<!-- Sample Presets -->
	<div class="flex flex-wrap items-center gap-2">
		<span class="text-xs font-bold text-text-muted">Đoạn văn mẫu:</span>
		{#each SAMPLE_TEXTS as sample (sample.label)}
			<button
				type="button"
				onclick={() => (inputText = sample.text)}
				class="rounded-full border border-border-default bg-bg-surface px-3 py-1 text-xs font-semibold text-text-secondary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow"
			>
				{sample.label}
			</button>
		{/each}
	</div>

	<!-- 2-Column Morphological Analyzer & Translator -->
	<div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
		<!-- Left Column: Source Input -->
		<section class="flex flex-col rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]">
			<div class="flex items-center justify-between border-b border-border-default pb-2.5">
				<label for="translate-source-input" class="text-xs font-extrabold text-text-secondary uppercase">
					Văn bản tiếng Nhật đầu vào
				</label>
				<span
					class="text-xs font-semibold {exceedsPlanCharLimit
						? 'font-extrabold text-error-fg'
						: 'text-text-muted'}"
				>
					{inputText.length.toLocaleString('vi-VN')} / {effectiveMaxChars.toLocaleString('vi-VN')} ký tự
				</span>
			</div>

			<textarea
				id="translate-source-input"
				bind:value={inputText}
				maxlength="5000"
				rows="8"
				placeholder="Dán đoạn email, tin tức, hoặc câu tiếng Nhật cần tách Furigana & phân tích ngữ pháp..."
				class="mt-3 w-full flex-1 resize-y rounded-xl border border-border-default bg-bg-canvas p-3.5 font-jp text-base leading-relaxed text-text-primary placeholder:font-sans placeholder:text-sm placeholder:text-text-muted focus:border-brand-yellow focus:outline-none"
			></textarea>

			<div class="mt-3 flex flex-wrap items-center justify-between gap-2 pt-1">
				<div class="flex items-center gap-2">
					<button
						type="button"
						onclick={handleToggleSpeakParagraph}
						disabled={!hasInput && !isSpeaking}
						class="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-40 {isSpeaking
							? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
							: 'border-border-default bg-bg-subtle text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft'}"
					>
						{#if isSpeaking}
							<Square class="h-3.5 w-3.5 fill-current" strokeWidth={1.8} aria-hidden="true" />
							Dừng đọc
						{:else}
							<Volume2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
							Đọc đoạn văn
						{/if}
					</button>

					<button
						type="button"
						onclick={() => {
							cancelJapaneseSpeech();
							isSpeaking = false;
							inputText = '';
						}}
						disabled={!inputText}
						class="inline-flex items-center gap-1 rounded-xl border border-border-default bg-bg-surface px-3 py-1.5 text-xs font-semibold text-text-secondary hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
					>
						<Eraser class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						Xóa
					</button>
				</div>

				<button
					type="button"
					disabled={!hasInput || isAnalyzing}
					onclick={() => {
						activeMode = 'tokenize';
						void runTokenize(inputText);
					}}
					class="rounded-xl bg-brand-yellow px-4 py-1.5 text-xs font-extrabold text-text-on-yellow hover:bg-brand-yellow-hover disabled:cursor-not-allowed disabled:opacity-45"
				>
					{isAnalyzing ? 'Đang tách từ...' : 'Phân tích ngay'}
				</button>
			</div>
		</section>

		<!-- Right Column: Interactive Click-to-Lookup Token Stream + Romaji + POS -->
		<section class="flex flex-col rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]">
			<div class="flex flex-wrap items-center justify-between gap-2 border-b border-border-default pb-2.5">
				<span class="text-xs font-extrabold text-text-secondary uppercase">
					Kết quả tách từ (Chạm từ bất kỳ để tra nhanh)
				</span>

				<div class="flex items-center gap-1.5">
					<button
						type="button"
						aria-pressed={showRomaji}
						onclick={() => (showRomaji = !showRomaji)}
						class="rounded-lg border px-2.5 py-1 text-[11px] font-bold {showRomaji
							? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
							: 'border-border-default bg-bg-canvas text-text-muted'}"
					>
						Romaji
					</button>
					<button
						type="button"
						aria-pressed={colorizePos}
						onclick={() => (colorizePos = !colorizePos)}
						class="rounded-lg border px-2.5 py-1 text-[11px] font-bold {colorizePos
							? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
							: 'border-border-default bg-bg-canvas text-text-muted'}"
					>
						Từ loại
					</button>
				</div>
			</div>

			{#if analysis && analysis.tokens.length > 0}
				<div class="mt-3 flex-1 rounded-xl border border-border-default bg-bg-canvas p-3.5">
					<div class="flex flex-wrap items-end gap-x-1 gap-y-2.5 leading-[2.15]">
						{#each analysis.tokens as tok, idx (idx)}
							{#if isNonWordToken(tok)}
								<span class="font-jp text-lg whitespace-pre-wrap text-text-primary">{tok.surface}</span>
							{:else}
								<button
									type="button"
									onclick={(e) => handleTokenClick(tok, e)}
									class="inline-flex cursor-pointer flex-col items-center rounded-lg border px-1.5 py-0.5 transition-transform hover:-translate-y-0.5 {posChipStyle(
										tok.pos
									)}"
									title="{tok.baseForm} ({formatPosLabelVi(tok.pos)}){tok.shortGlossVi
										? ` — ${tok.shortGlossVi}`
										: ''}"
								>
									<span class="jp-prose-ruby text-base leading-[1.95] font-semibold">
										<StreamingRubyText
											text={tok.rubyNotation || tok.surface}
											segments={tok.rubySegments}
										/>
									</span>
									{#if showRomaji && tok.romaji}
										<span class="text-[10px] font-normal text-text-muted">{tok.romaji}</span>
									{/if}
								</button>
							{/if}
						{/each}
					</div>

					{#if showRomaji && analysis.fullRomaji}
						<div class="mt-3 border-t border-border-default pt-2.5">
							<p class="text-xs text-text-secondary italic">{analysis.fullRomaji}</p>
						</div>
					{/if}
				</div>

				<div class="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
					<span>
						Đã tách <strong class="text-text-primary">{analysis.tokens.length}</strong> hình vị trong
						<strong class="text-text-primary">
							{(analysis.tookMicroseconds / 1000).toFixed(2)} ms
						</strong>
					</span>

					<div class="flex items-center gap-2">
						<button
							type="button"
							onclick={handleCopyRuby}
							class="inline-flex items-center gap-1 rounded-lg border border-border-default bg-bg-subtle px-2.5 py-1 font-semibold text-text-primary hover:border-brand-yellow"
						>
							{#if copied}
								<Check class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
								Đã chép
							{:else}
								<Copy class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								Sao chép
							{/if}
						</button>

						<button
							type="button"
							disabled={!hasInput}
							onclick={triggerDeepAiTranslate}
							class="inline-flex items-center gap-1 rounded-lg bg-brand-yellow px-3 py-1 font-extrabold text-text-on-yellow hover:bg-brand-yellow-hover disabled:cursor-not-allowed disabled:opacity-45"
						>
							<Sparkles class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
							Mổ xẻ câu &amp; Dịch AI
						</button>
					</div>
				</div>
			{:else}
				<div class="mt-3 flex flex-1 items-center justify-center rounded-xl border border-dashed border-border-strong bg-bg-canvas p-8 text-center">
					<p class="text-xs text-text-muted">
						Nhập câu tiếng Nhật ở khung bên trái để Kagome v2 tự động gắn Furigana, Romaji và bóc tách từng từ loại.
					</p>
				</div>
			{/if}
		</section>
	</div>

	<!-- Deduplicated Extracted Vocabulary List from Paragraph -->
	{#if contentTokens.length > 0}
		<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<h2 class="text-sm font-extrabold text-text-primary">
					Từ vựng &amp; Hán tự trích xuất từ đoạn văn ({contentTokens.length})
				</h2>
				<span class="text-xs text-text-muted">Bấm vào thẻ để mở tra nhanh hoặc lưu thẳng SRS</span>
			</div>

			<div class="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
				{#each contentTokens as tok (tok.baseForm && tok.baseForm !== '*' ? tok.baseForm : tok.surface)}
					{@const key = tok.baseForm && tok.baseForm !== '*' ? tok.baseForm : tok.surface}
					{@const isSaved = Boolean(savedTokenSet[key])}
					<div
						class="flex items-center justify-between gap-2 rounded-xl border border-border-default bg-bg-canvas p-3 transition-colors hover:border-brand-yellow"
					>
						<button
							type="button"
							onclick={(e) => handleTokenClick(tok, e)}
							class="min-w-0 flex-1 text-left"
						>
							<div class="flex flex-wrap items-baseline gap-1.5">
								<span class="font-jp text-sm font-bold text-text-primary hover:underline">
									{key}
								</span>
								{#if tok.readingHira && tok.readingHira !== key}
									<span class="font-jp text-xs text-text-secondary">({tok.readingHira})</span>
								{/if}
								{#if tok.sinoVi}
									<span
										data-hanviet-badge
										class="rounded bg-bg-yellow-tint px-1.5 py-0.5 text-[10px] font-bold text-text-on-yellow uppercase"
									>
										{tok.sinoVi}
									</span>
								{/if}
							</div>
							<p class="mt-0.5 truncate text-xs text-text-secondary">
								{tok.shortGlossVi ?? formatPosLabelVi(tok.pos)}
							</p>
						</button>

						<button
							type="button"
							onclick={() => handleSaveToken(tok)}
							class="shrink-0 rounded-lg border p-1.5 transition-colors {isSaved
								? 'border-brand-yellow bg-brand-yellow text-text-on-yellow'
								: 'border-border-default bg-bg-surface text-text-secondary hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow'}"
							title="Lưu từ này vào Sổ tay FSRS"
							aria-label="Lưu {key} vào Sổ tay"
						>
							{#if isSaved}
								<Check class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
							{:else}
								<Star class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
							{/if}
						</button>
					</div>
				{/each}
			</div>
		</section>
	{/if}
</div>
