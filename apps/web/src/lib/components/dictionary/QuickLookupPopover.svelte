<script lang="ts">
	import { Check, ExternalLink, Sparkles, Star, Volume2, X } from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import StreamingRubyText from '$components/ai/StreamingRubyText.svelte';
	import { saveItemToSrs } from '$db/duro-db';
	import { aiDrawer } from '$runes/ai-drawer.svelte';
	import { quickLookup } from '$runes/quick-lookup.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';

	let savedJustNow = $state(false);

	$effect(() => {
		// Reset saved badge whenever selected text changes
		void quickLookup.selectedText;
		savedJustNow = false;
	});

	const popoverPosition = $derived.by(() => {
		if (typeof window === 'undefined') {
			return { top: 80, left: 24 };
		}
		const maxLeft = Math.max(16, window.innerWidth - 348);
		const left = Math.min(maxLeft, Math.max(12, quickLookup.anchor.left));
		const preferBelow = quickLookup.anchor.bottom + 10;
		const top =
			preferBelow + 210 > window.innerHeight
				? Math.max(12, quickLookup.anchor.top - 196)
				: preferBelow;
		return { top, left };
	});

	const displayHeadword = $derived(
		quickLookup.matchedVocab?.kanjiHeadword ??
			quickLookup.matchedKanji?.char ??
			quickLookup.tokenHint?.baseForm ??
			quickLookup.selectedText
	);

	const displayReading = $derived(
		quickLookup.matchedVocab?.kanaReading ??
			quickLookup.tokenHint?.readingHira ??
			quickLookup.matchedKanji?.onyomi?.[0] ??
			''
	);

	const displaySinoVi = $derived(
		quickLookup.matchedVocab?.sinoVietnamese ??
			quickLookup.matchedKanji?.sinoVietnamese ??
			quickLookup.tokenHint?.sinoVi ??
			''
	);

	const displayMeaning = $derived(
		quickLookup.matchedVocab?.sensesVi?.[0]?.glossesVi?.join('; ') ??
			quickLookup.matchedKanji?.meaningVi ??
			quickLookup.tokenHint?.shortGlossVi ??
			'Bấm "Tra chi tiết" hoặc "Hỏi AI" để phân tích cụm từ này.'
	);

	async function handleSaveQuick() {
		if (savedJustNow) return;
		await saveItemToSrs({
			targetType: quickLookup.matchedKanji && !quickLookup.matchedVocab ? 'kanji' : 'vocab',
			targetId:
				quickLookup.matchedVocab?.id ??
				quickLookup.matchedKanji?.char ??
				`quick:${displayHeadword}`,
			headword: displayHeadword,
			reading: displayReading || displayHeadword,
			meaningVi: displayMeaning,
			sinoVi: displaySinoVi || undefined,
			jlptLevel: quickLookup.matchedVocab?.jlptLevel ?? quickLookup.matchedKanji?.jlptLevel
		});
		savedJustNow = true;
	}

	function handleAskAiQuick() {
		const targetText = quickLookup.selectedText;
		quickLookup.close();
		aiDrawer.openExplain({
			mode: 'micro_tutor',
			targetType: targetText.length > 10 ? 'sentence' : 'vocab',
			targetText,
			userJlptLevel: uiPrefs.targetJlpt
		});
	}

	function handleOpenFullSearch() {
		const q = displayHeadword;
		quickLookup.close();
		void goto(resolve(`/search?q=${encodeURIComponent(q)}`));
	}
</script>

<svelte:document
	onmouseup={() => setTimeout(() => quickLookup.handleDocumentSelection(), 15)}
	onkeydown={(e) => {
		if (e.key === 'Escape' && quickLookup.isOpen) {
			quickLookup.close();
		}
	}}
/>

{#if quickLookup.isOpen}
	<div
		data-quick-lookup-popover
		style="top: {popoverPosition.top}px; left: {popoverPosition.left}px;"
		class="fixed z-50 w-[332px] max-w-[calc(100vw-24px)] rounded-2xl border border-border-strong bg-bg-surface p-3.5 shadow-[var(--shadow-card-hover)]"
		role="dialog"
		aria-label="Tra nhanh từ tiếng Nhật vừa chọn"
	>
		<div class="flex items-start justify-between gap-2">
			<div class="min-w-0 flex-1">
				<div class="flex flex-wrap items-baseline gap-2">
					<span class="jp-prose-ruby text-lg font-bold text-text-primary leading-[1.95]">
						{#if quickLookup.matchedVocab?.rubyNotation}
							<StreamingRubyText text={quickLookup.matchedVocab.rubyNotation} />
						{:else}
							{displayHeadword}
						{/if}
					</span>
					{#if displayReading && displayReading !== displayHeadword}
						<span class="font-jp text-xs text-text-secondary">({displayReading})</span>
					{/if}
				</div>

				{#if displaySinoVi}
					<span
						data-hanviet-badge
						class="mt-0.5 inline-block rounded-md bg-bg-yellow-tint px-1.5 py-0.5 text-[10px] font-bold text-text-on-yellow uppercase"
					>
						{displaySinoVi}
					</span>
				{/if}
			</div>

			<button
				type="button"
				onclick={() => quickLookup.close()}
				class="rounded-lg p-1 text-text-muted hover:bg-bg-subtle hover:text-text-primary"
				aria-label="Đóng thanh tra nhanh"
			>
				<X class="h-4 w-4" />
			</button>
		</div>

		<div class="mt-2">
			{#if quickLookup.isLoading && !quickLookup.tokenHint?.shortGlossVi}
				<div class="h-4 w-3/4 animate-pulse rounded bg-bg-subtle"></div>
			{:else}
				<p class="line-clamp-2 text-xs font-medium text-text-primary leading-relaxed">
					{displayMeaning}
				</p>
			{/if}
		</div>

		<div class="mt-3 grid grid-cols-4 gap-1.5 border-t border-border-default pt-2.5">
			<button
				type="button"
				onclick={() => uiPrefs.speakJapanese(quickLookup.selectedText)}
				class="inline-flex flex-col items-center justify-center gap-0.5 rounded-xl border border-border-default bg-bg-subtle py-1.5 text-[11px] font-semibold text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft"
			>
				<Volume2 class="h-3.5 w-3.5" />
				Nghe
			</button>

			<button
				type="button"
				onclick={handleSaveQuick}
				class="inline-flex flex-col items-center justify-center gap-0.5 rounded-xl border py-1.5 text-[11px] font-semibold transition-colors {savedJustNow
					? 'border-brand-yellow bg-brand-yellow text-text-on-yellow'
					: 'border-border-default bg-bg-subtle text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft'}"
			>
				{#if savedJustNow}
					<Check class="h-3.5 w-3.5" />
					Đã lưu
				{:else}
					<Star class="h-3.5 w-3.5" />
					Lưu SRS
				{/if}
			</button>

			<button
				type="button"
				onclick={handleAskAiQuick}
				class="inline-flex flex-col items-center justify-center gap-0.5 rounded-xl border border-brand-yellow bg-bg-yellow-soft py-1.5 text-[11px] font-bold text-text-on-yellow hover:bg-brand-yellow"
			>
				<Sparkles class="h-3.5 w-3.5" />
				Hỏi AI
			</button>

			<button
				type="button"
				onclick={handleOpenFullSearch}
				class="inline-flex flex-col items-center justify-center gap-0.5 rounded-xl bg-brand-yellow py-1.5 text-[11px] font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
			>
				<ExternalLink class="h-3.5 w-3.5" />
				Tra từ
			</button>
		</div>
	</div>
{/if}
