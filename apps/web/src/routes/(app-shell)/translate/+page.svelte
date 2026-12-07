<script lang="ts">
	import {
		Check,
		Copy,
		Eraser,
		Languages,
		Scale,
		Sparkles,
		Star,
		Volume2
	} from '@lucide/svelte';
	import { resolve } from '$app/paths';
	import { SvelteSet } from 'svelte/reactivity';
	import { tokenizeJapaneseText } from '$api/client';
	import StreamingRubyText from '$components/ai/StreamingRubyText.svelte';
	import { saveItemToSrs } from '$db/duro-db';
	import { aiDrawer } from '$runes/ai-drawer.svelte';
	import { omniSearch } from '$runes/omni-search.svelte';
	import { quickLookup } from '$runes/quick-lookup.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import type { TokenInfo, TokenizeResponse } from '$types/contracts';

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

	let inputText = $state(SAMPLE_TEXTS[0].text);
	let showRomaji = $state(true);
	let colorizePos = $state(true);
	let activeMode = $state<'tokenize' | 'ai_deep' | 'register_3'>('tokenize');
	let isAnalyzing = $state(false);
	let copied = $state(false);
	let savedTokenSet = $state.raw<Record<string, boolean>>({});
	let analysis = $state.raw<TokenizeResponse | null>(null);

	let abortCtrl: AbortController | null = null;
	let debounceId: ReturnType<typeof setTimeout> | null = null;

	async function runTokenize(text: string) {
		const trimmed = text.trim();
		if (!trimmed) {
			analysis = null;
			isAnalyzing = false;
			return;
		}

		abortCtrl?.abort();
		abortCtrl = new AbortController();
		isAnalyzing = true;

		try {
			const res = await tokenizeJapaneseText(
				{ text: trimmed.slice(0, 5000), includeDictPreview: true },
				{ signal: abortCtrl.signal }
			);
			analysis = res;

			// Sync extracted Kanji into ContextualStudyRail
			const kanjiChars = Array.from(trimmed).filter((c) => /[\u4e00-\u9fff]/.test(c));
			const uniqueKanji = [...new SvelteSet(kanjiChars)].slice(0, 5);
			if (uniqueKanji.length > 0) {
				omniSearch.setFocusedContext(
					null,
					uniqueKanji.map((ch) => {
						const matchedTok = res.tokens.find((t) => t.surface.includes(ch));
						return {
							char: ch,
							sinoVietnamese: matchedTok?.sinoVi ?? 'HÁN TỰ',
							meaningVi: matchedTok?.shortGlossVi ?? 'Bấm để tra chi tiết Hán tự & tập chép',
							strokeCount: 8
						};
					})
				);
			}
			isAnalyzing = false;
		} catch (err) {
			if ((err as Error).name === 'AbortError') return;
			isAnalyzing = false;
		}
	}

	// Auto-analyze with 220ms debounce when inputText changes
	$effect(() => {
		const current = inputText;
		if (debounceId) clearTimeout(debounceId);
		debounceId = setTimeout(() => {
			void runTokenize(current);
		}, 220);
		return () => {
			if (debounceId) clearTimeout(debounceId);
		};
	});

	function handleTokenClick(token: TokenInfo, event: MouseEvent) {
		if (token.pos === 'Dấu câu' || !token.surface.trim()) return;
		const el = event.currentTarget as HTMLElement;
		quickLookup.openAt({
			text: token.surface,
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
			return 'border-success-fg/30 bg-success-bg/60 text-text-primary';
		}
		if (p.includes('particle') || p.includes('trợ')) {
			return 'border-border-default bg-bg-canvas text-text-secondary';
		}
		return 'border-border-default bg-bg-surface text-text-primary';
	}

	const contentTokens = $derived(
		(analysis?.tokens ?? []).filter(
			(t) =>
				t.surface.trim().length > 0 &&
				t.pos !== 'Dấu câu' &&
				!/^[。、！？「」（）・\s]+$/.test(t.surface) &&
				(Boolean(t.shortGlossVi) || /[\u4e00-\u9fff]/.test(t.surface))
		)
	);

	async function handleCopyRuby() {
		if (!analysis) return;
		await navigator.clipboard?.writeText(inputText);
		copied = true;
		setTimeout(() => {
			copied = false;
		}, 1600);
	}

	async function handleSaveToken(tok: TokenInfo) {
		const key = tok.baseForm || tok.surface;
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

	function triggerDeepAiTranslate() {
		activeMode = 'ai_deep';
		if (!inputText.trim()) return;
		aiDrawer.openExplain({
			mode: 'deep_translate',
			targetType: 'sentence',
			targetText: inputText.trim().slice(0, 1500),
			userJlptLevel: uiPrefs.targetJlpt
		});
	}

	function triggerRegisterCheck() {
		activeMode = 'register_3';
		if (!inputText.trim()) return;
		aiDrawer.openRegisterCheck(inputText.trim().slice(0, 1500));
	}
</script>

<svelte:head>
	<title>Dịch & Phân Tích Văn Bản Kagome v2 + Văn Phong 3 Lớp | Duro</title>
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
				<Languages class="h-5 w-5" />
			</span>
			<div>
				<h1 class="text-base font-extrabold text-text-primary sm:text-lg">
					Dịch & Phân Tích Hình Thái Học Tiếng Nhật (0–5.000 ký tự)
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
				class="rounded-xl px-3 py-2 text-xs font-extrabold transition-colors {activeMode ===
				'tokenize'
					? 'bg-brand-yellow text-text-on-yellow'
					: 'bg-bg-subtle text-text-secondary hover:text-text-primary'}"
			>
				Tách từ Kagome
			</button>

			<button
				type="button"
				onclick={triggerDeepAiTranslate}
				class="inline-flex items-center gap-1.5 rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3 py-2 text-xs font-extrabold text-text-on-yellow transition-colors hover:bg-brand-yellow"
			>
				<Sparkles class="h-3.5 w-3.5" />
				Dịch sâu Duro AI
			</button>

			<button
				type="button"
				onclick={triggerRegisterCheck}
				class="inline-flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-surface px-3 py-2 text-xs font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft"
			>
				<Scale class="h-3.5 w-3.5" />
				Chấm văn phong 3 lớp
			</button>
		</div>
	</div>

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
		<!-- Left Column: Source Input (0 - 5,000 chars) -->
		<section class="flex flex-col rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]">
			<div class="flex items-center justify-between border-b border-border-default pb-2.5">
				<label for="translate-source-input" class="text-xs font-extrabold text-text-secondary uppercase">
					Văn bản tiếng Nhật đầu vào
				</label>
				<span class="text-xs font-semibold text-text-muted">
					{inputText.length} / 5.000 ký tự
				</span>
			</div>

			<textarea
				id="translate-source-input"
				bind:value={inputText}
				maxlength="5000"
				rows="8"
				placeholder="Dán đoạn email, tin tức, hoặc câu tiếng Nhật cần tách Furigana & phân tích ngữ pháp..."
				class="mt-3 w-full flex-1 resize-y rounded-xl border border-border-default bg-bg-canvas p-3.5 font-jp text-base text-text-primary leading-relaxed placeholder:font-sans placeholder:text-sm placeholder:text-text-muted focus:border-brand-yellow focus:outline-none"
			></textarea>

			<div class="mt-3 flex flex-wrap items-center justify-between gap-2 pt-1">
				<div class="flex items-center gap-2">
					<button
						type="button"
						onclick={() => uiPrefs.speakJapanese(inputText)}
						disabled={!inputText.trim()}
						class="inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-subtle px-3 py-1.5 text-xs font-bold text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft disabled:opacity-40"
					>
						<Volume2 class="h-3.5 w-3.5" />
						Đọc đoạn văn
					</button>

					<button
						type="button"
						onclick={() => (inputText = '')}
						disabled={!inputText}
						class="inline-flex items-center gap-1 rounded-xl border border-border-default bg-bg-surface px-3 py-1.5 text-xs font-semibold text-text-secondary hover:text-text-primary disabled:opacity-40"
					>
						<Eraser class="h-3.5 w-3.5" />
						Xóa
					</button>
				</div>

				<button
					type="button"
					onclick={() => void runTokenize(inputText)}
					class="rounded-xl bg-brand-yellow px-4 py-1.5 text-xs font-extrabold text-text-on-yellow hover:bg-brand-yellow-hover"
				>
					{isAnalyzing ? 'Đang tách từ...' : 'Phân tích ngay'}
				</button>
			</div>
		</section>

		<!-- Right Column: Interactive Click-to-Lookup Token Stream + Furigana + Romaji -->
		<section class="flex flex-col rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]">
			<div class="flex flex-wrap items-center justify-between gap-2 border-b border-border-default pb-2.5">
				<span class="text-xs font-extrabold text-text-secondary uppercase">
					Kết quả tách từ (Chạm từ bất kỳ để tra nhanh)
				</span>

				<div class="flex items-center gap-1.5">
					<button
						type="button"
						onclick={() => uiPrefs.toggleFurigana()}
						class="rounded-lg border px-2 py-1 text-[11px] font-bold {uiPrefs.furigana
							? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
							: 'border-border-default bg-bg-canvas text-text-muted'}"
					>
						あ Furigana
					</button>
					<button
						type="button"
						onclick={() => (showRomaji = !showRomaji)}
						class="rounded-lg border px-2 py-1 text-[11px] font-bold {showRomaji
							? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
							: 'border-border-default bg-bg-canvas text-text-muted'}"
					>
						Romaji
					</button>
					<button
						type="button"
						onclick={() => (colorizePos = !colorizePos)}
						class="rounded-lg border px-2 py-1 text-[11px] font-bold {colorizePos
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
							{#if tok.pos === 'Dấu câu' || /^[。、！？「」（）・\s]+$/.test(tok.surface)}
								<span class="font-jp text-lg text-text-primary">{tok.surface}</span>
							{:else}
								<button
									type="button"
									onclick={(e) => handleTokenClick(tok, e)}
									class="inline-flex cursor-pointer flex-col items-center rounded-lg border px-1.5 py-0.5 transition-transform hover:-translate-y-0.5 {posChipStyle(
										tok.pos
									)}"
									title="{tok.baseForm} ({tok.pos}){tok.shortGlossVi
										? ` — ${tok.shortGlossVi}`
										: ''}"
								>
									<span class="jp-prose-ruby text-base font-semibold leading-[1.95]">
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
								<Check class="h-3.5 w-3.5 text-success-fg" />
								Đã chép
							{:else}
								<Copy class="h-3.5 w-3.5" />
								Sao chép
							{/if}
						</button>

						<button
							type="button"
							onclick={triggerDeepAiTranslate}
							class="inline-flex items-center gap-1 rounded-lg bg-brand-yellow px-3 py-1 font-extrabold text-text-on-yellow hover:bg-brand-yellow-hover"
						>
							<Sparkles class="h-3.5 w-3.5" />
							Mổ xẻ câu & Dịch AI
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

	<!-- Extracted Vocabulary List from Paragraph -->
	{#if contentTokens.length > 0}
		<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
			<div class="flex items-center justify-between">
				<h2 class="text-sm font-extrabold text-text-primary">
					Từ vựng & Hán tự trích xuất từ đoạn văn ({contentTokens.length})
				</h2>
				<span class="text-xs text-text-muted">Bấm vào thẻ để mở tra nhanh hoặc lưu thẳng SRS</span>
			</div>

			<div class="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
				{#each contentTokens as tok, idx (`${tok.surface}:${idx}`)}
					{@const key = tok.baseForm || tok.surface}
					{@const isSaved = Boolean(savedTokenSet[key])}
					<div
						class="flex items-center justify-between gap-2 rounded-xl border border-border-default bg-bg-canvas p-3"
					>
						<div class="min-w-0">
							<div class="flex flex-wrap items-baseline gap-1.5">
								<a
									href={resolve(`/search?q=${encodeURIComponent(key)}&tab=vocab`)}
									class="font-jp text-sm font-bold text-text-primary hover:underline"
								>
									{key}
								</a>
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
								{tok.shortGlossVi ?? tok.pos}
							</p>
						</div>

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
								<Check class="h-3.5 w-3.5" />
							{:else}
								<Star class="h-3.5 w-3.5" />
							{/if}
						</button>
					</div>
				{/each}
			</div>
		</section>
	{/if}
</div>
