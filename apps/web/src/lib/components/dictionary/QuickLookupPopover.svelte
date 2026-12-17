<script lang="ts">
	import { Check, ExternalLink, Sparkles, Star, Volume2, X } from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import StreamingRubyText from '$components/ai/StreamingRubyText.svelte';
	import { isItemSavedInSrs, saveItemToSrs } from '$db/duro-db';
	import { aiDrawer } from '$runes/ai-drawer.svelte';
	import { quickLookup } from '$runes/quick-lookup.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';

	let savedJustNow = $state(false);
	let popoverEl = $state<HTMLDivElement | null>(null);
	let selectionTimer: ReturnType<typeof setTimeout> | null = null;
	let openScrollY = 0;

	const isKanjiOnlyMatch = $derived(
		Boolean(quickLookup.matchedKanji && !quickLookup.matchedVocab)
	);

	// Track scroll position on open & check whether matched item is already saved in SRS
	$effect(() => {
		const open = quickLookup.isOpen;
		const vocabId = quickLookup.matchedVocab?.id;
		const kanjiChar = quickLookup.matchedKanji?.char;
		const text = quickLookup.selectedText;

		if (!open) {
			savedJustNow = false;
			return;
		}

		if (typeof window !== 'undefined') {
			openScrollY = window.scrollY;
		}

		const targetType = kanjiChar && !vocabId ? 'kanji' : 'vocab';
		const targetId = vocabId ?? kanjiChar ?? (text ? `quick:${text}` : '');
		if (!targetId) {
			savedJustNow = false;
			return;
		}

		let cancelled = false;
		void isItemSavedInSrs(targetType, targetId)
			.then((ok) => {
				if (!cancelled) savedJustNow = ok;
			})
			.catch(() => {
				if (!cancelled) savedJustNow = false;
			});

		return () => {
			cancelled = true;
		};
	});

	// Auto-close popover on route navigation
	let lastUrl = '';
	$effect(() => {
		const currentUrl = page.url.href;
		if (lastUrl && lastUrl !== currentUrl && quickLookup.isOpen) {
			quickLookup.close();
		}
		lastUrl = currentUrl;
	});

	$effect(() => {
		return () => {
			if (selectionTimer) clearTimeout(selectionTimer);
		};
	});

	function scheduleSelectionCheck(delayMs = 25) {
		if (selectionTimer) clearTimeout(selectionTimer);
		selectionTimer = setTimeout(() => {
			quickLookup.handleDocumentSelection();
		}, delayMs);
	}

	const hasResolvedMeaning = $derived(
		Boolean(
			quickLookup.matchedVocab?.sensesVi?.[0]?.glossesVi?.length ||
				quickLookup.matchedKanji?.meaningVi ||
				quickLookup.tokenHint?.shortGlossVi
		)
	);

	const popoverPosition = $derived.by(() => {
		if (typeof window === 'undefined') {
			return { top: 80, left: 24 };
		}
		const popW = Math.min(332, window.innerWidth - 24);
		const popH = popoverEl?.offsetHeight ?? 196;
		const bottomSafePad = window.innerWidth < 768 ? 76 : 16;
		const maxLeft = Math.max(12, window.innerWidth - popW - 12);
		const left = Math.min(maxLeft, Math.max(12, quickLookup.anchor.left));
		const preferBelow = quickLookup.anchor.bottom + 10;
		const top =
			preferBelow + popH + bottomSafePad > window.innerHeight
				? Math.max(12, quickLookup.anchor.top - popH - 10)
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
			'Bấm "Tra từ" hoặc "Hỏi AI" để phân tích cụm từ này.'
	);

	async function handleSaveQuick() {
		if (savedJustNow || quickLookup.isLoading || !hasResolvedMeaning) return;
		await saveItemToSrs({
			targetType: isKanjiOnlyMatch ? 'kanji' : 'vocab',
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
		const tabParam = isKanjiOnlyMatch ? '&tab=kanji' : '';
		quickLookup.close();
		void goto(resolve(`/search?q=${encodeURIComponent(q)}${tabParam}`));
	}
</script>

<svelte:window
	onscroll={() => {
		if (quickLookup.isOpen && Math.abs(window.scrollY - openScrollY) > 40) {
			quickLookup.close();
		}
	}}
/>

<svelte:document
	onpointerdown={(e) => {
		if (!quickLookup.isOpen) return;
		const target = e.target as Element | null;
		if (!target?.closest('[data-quick-lookup-popover]')) {
			quickLookup.close();
		}
	}}
	onmouseup={() => scheduleSelectionCheck(15)}
	ontouchend={() => scheduleSelectionCheck(120)}
	onkeydown={(e) => {
		if (e.key === 'Escape' && quickLookup.isOpen) {
			quickLookup.close();
		}
	}}
/>

{#if quickLookup.isOpen}
	<div
		bind:this={popoverEl}
		data-quick-lookup-popover
		style="top: {popoverPosition.top}px; left: {popoverPosition.left}px;"
		class="fixed z-50 w-[332px] max-w-[calc(100vw-24px)] rounded-2xl border border-border-strong bg-bg-surface p-3.5 shadow-[var(--shadow-card-hover)]"
		role="dialog"
		aria-label="Tra nhanh từ tiếng Nhật vừa chọn"
	>
		<div class="flex items-start justify-between gap-2">
			<div class="min-w-0 flex-1">
				<div class="flex flex-wrap items-baseline gap-2">
					<span class="jp-prose-ruby text-lg leading-[1.95] font-bold text-text-primary">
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
				<X class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
			</button>
		</div>

		<div class="mt-2">
			{#if quickLookup.isLoading && !quickLookup.tokenHint?.shortGlossVi}
				<div class="h-4 w-3/4 animate-pulse rounded bg-bg-subtle"></div>
			{:else}
				<p class="line-clamp-2 text-xs leading-relaxed font-medium text-text-primary">
					{displayMeaning}
				</p>
			{/if}
		</div>

		<div class="mt-3 grid grid-cols-4 gap-1.5 border-t border-border-default pt-2.5">
			<button
				type="button"
				onclick={() => uiPrefs.speakJapanese(displayReading || quickLookup.selectedText)}
				class="inline-flex flex-col items-center justify-center gap-0.5 rounded-xl border border-border-default bg-bg-subtle py-1.5 text-[11px] font-semibold text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft"
			>
				<Volume2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				Nghe
			</button>

			<button
				type="button"
				onclick={handleSaveQuick}
				disabled={quickLookup.isLoading || (!hasResolvedMeaning && !savedJustNow)}
				class="inline-flex flex-col items-center justify-center gap-0.5 rounded-xl border py-1.5 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 {savedJustNow
					? 'border-brand-yellow bg-brand-yellow text-text-on-yellow'
					: 'border-border-default bg-bg-subtle text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft'}"
			>
				{#if savedJustNow}
					<Check class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					Đã lưu
				{:else}
					<Star class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					Lưu SRS
				{/if}
			</button>

			<button
				type="button"
				onclick={handleAskAiQuick}
				class="inline-flex flex-col items-center justify-center gap-0.5 rounded-xl border border-brand-yellow bg-bg-yellow-soft py-1.5 text-[11px] font-bold text-text-on-yellow hover:bg-brand-yellow"
			>
				<Sparkles class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				Hỏi AI
			</button>

			<button
				type="button"
				onclick={handleOpenFullSearch}
				class="inline-flex flex-col items-center justify-center gap-0.5 rounded-xl bg-brand-yellow py-1.5 text-[11px] font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
			>
				<ExternalLink class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				Tra từ
			</button>
		</div>
	</div>
{/if}
