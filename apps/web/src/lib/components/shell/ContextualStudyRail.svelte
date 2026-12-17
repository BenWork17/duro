<script lang="ts">
	import { Clock, PenTool, Sparkles, Sun, Volume2 } from '@lucide/svelte';
	import { base, resolve } from '$app/paths';
	import { page } from '$app/state';
	import { FALLBACK_VOCAB, fetchDailyFeaturedWord, getDailyFeaturedWord } from '$api/client';
	import StreamingRubyText from '$components/ai/StreamingRubyText.svelte';
	import { stripBasePath } from '$components/shell/HybridAppShell.svelte';
	import { useDashboardLearningStats } from '$runes/dexie-live.svelte';
	import { omniSearch } from '$runes/omni-search.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import type { VocabEntry } from '$types/contracts';

	const statsResource = useDashboardLearningStats();
	const currentPath = $derived(stripBasePath(page.url.pathname, base));
	let dailyWord = $state.raw<VocabEntry>(getDailyFeaturedWord());

	$effect(() => {
		const targetJlpt = uiPrefs.targetJlpt;
		const ctrl = new AbortController();
		void fetchDailyFeaturedWord({ jlpt: targetJlpt, signal: ctrl.signal })
			.then((word) => {
				if (!ctrl.signal.aborted && word) {
					dailyWord = word;
				}
			})
			.catch(() => {});
		return () => {
			ctrl.abort();
		};
	});

	// Avoid displaying stale default fallback 勉強 Kanji breakdown on /translate or /reading
	const isUntouchedDefaultFallback = $derived(
		!omniSearch.activeSearchResult &&
			omniSearch.focusedKanjiList === FALLBACK_VOCAB[0].kanjiBreakdown &&
			(currentPath.startsWith('/translate') || currentPath.startsWith('/reading'))
	);

	const kanjiList = $derived(isUntouchedDefaultFallback ? [] : omniSearch.focusedKanjiList);
	const recentItems = $derived(statsResource.current.recentItems ?? []);
</script>

<div class="space-y-5 p-4">
	<!-- Section 1: Kanji Breakdown for Currently Viewed Word -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]">
		<div class="flex items-center justify-between">
			<h3 class="text-xs font-extrabold tracking-wide text-text-secondary uppercase">
				Chữ Hán trong từ ({kanjiList.length})
			</h3>
			{#if kanjiList.length > 1}
				<a
					href={resolve(`/kanji-studio?kanji=${encodeURIComponent(kanjiList.map((k) => k.char).join(','))}`)}
					class="text-[11px] font-bold text-brand-yellow-text hover:underline"
				>
					Chép cả bộ →
				</a>
			{/if}
		</div>

		{#if kanjiList.length > 0}
			<div class="mt-3 space-y-2.5">
				{#each kanjiList as k (k.char)}
					<div class="rounded-xl border border-border-default bg-bg-canvas p-3 transition-colors hover:border-border-strong">
						<div class="flex items-start gap-3">
							<a
								href={resolve(`/search?q=${encodeURIComponent(k.char)}&tab=kanji`)}
								class="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border-strong bg-bg-surface font-jp text-2xl font-bold text-text-primary hover:border-brand-yellow"
							>
								{k.char}
							</a>
							<div class="min-w-0 flex-1">
								<div class="flex flex-wrap items-center gap-1.5">
									<span
										data-hanviet-badge
										class="rounded-md bg-bg-yellow-soft px-2 py-0.5 text-[11px] font-extrabold text-text-on-yellow uppercase"
									>
										{k.sinoVietnamese}
									</span>
									<span class="text-[11px] text-text-muted">
										{k.strokeCount} nét{k.jlptLevel ? ` · ${k.jlptLevel}` : ''}
									</span>
								</div>
								<p class="mt-1 line-clamp-2 text-xs font-medium text-text-primary">
									{k.meaningVi}
								</p>
							</div>
						</div>

						<div class="mt-2.5 flex items-center gap-2">
							<a
								href={resolve(`/search?q=${encodeURIComponent(k.char)}&tab=kanji`)}
								class="flex-1 rounded-lg border border-border-default bg-bg-surface py-1 text-center text-[11px] font-semibold text-text-secondary hover:border-brand-yellow hover:text-text-primary"
							>
								Chi tiết Hán tự
							</a>
							<a
								href={resolve(`/kanji-studio?kanji=${encodeURIComponent(k.char)}`)}
								class="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-brand-yellow bg-bg-yellow-soft py-1 text-[11px] font-bold text-text-on-yellow hover:bg-brand-yellow"
							>
								<PenTool class="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
								Tập chép
							</a>
						</div>
					</div>
				{/each}
			</div>
		{:else}
			<p class="mt-3 rounded-xl bg-bg-canvas p-3 text-xs text-text-muted">
				Tra một từ có chữ Hán (VD: 勉強, 日本語, 納得) hoặc phân tích đoạn văn để xem bóc tách từng chữ Kanji và vào thẳng Vở tập chép.
			</p>
		{/if}
	</section>

	<!-- Section 2: Word of the Day -->
	<section class="rounded-2xl border border-brand-yellow/45 bg-bg-yellow-tint/55 p-4">
		<div class="flex items-center justify-between">
			<span class="inline-flex items-center gap-1.5 text-xs font-extrabold text-text-on-yellow uppercase">
				<Sun class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				Từ vựng mỗi ngày
			</span>
			{#if dailyWord.jlptLevel}
				<span class="rounded-full bg-brand-yellow px-2 py-0.5 text-[10px] font-extrabold text-text-on-yellow">
					{dailyWord.jlptLevel}
				</span>
			{/if}
		</div>

		<div class="mt-2 flex items-baseline justify-between gap-2">
			<a
				href={resolve(`/search?q=${encodeURIComponent(dailyWord.kanjiHeadword)}&tab=vocab`)}
				class="jp-prose-ruby text-xl font-extrabold text-text-primary hover:underline leading-[2.0]"
			>
				<StreamingRubyText text={dailyWord.rubyNotation || dailyWord.kanjiHeadword} />
			</a>
			<button
				type="button"
				onclick={() => uiPrefs.speakJapanese(dailyWord.kanaReading || dailyWord.kanjiHeadword)}
				class="rounded-full bg-bg-surface p-1.5 text-text-primary shadow-2xs hover:bg-brand-yellow"
				aria-label="Nghe từ vựng mỗi ngày"
			>
				<Volume2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
			</button>
		</div>

		{#if dailyWord.sinoVietnamese}
			<p data-hanviet-badge class="text-[11px] font-bold text-text-secondary uppercase">
				Hán Việt: {dailyWord.sinoVietnamese}
			</p>
		{/if}
		<p class="mt-1 text-xs font-medium text-text-primary">
			{dailyWord.sensesVi[0]?.glossesVi[0]}
		</p>

		<div class="mt-2.5 flex items-center gap-2">
			<a
				href={resolve(`/search?q=${encodeURIComponent(dailyWord.kanjiHeadword)}&tab=vocab`)}
				class="inline-flex items-center gap-1 text-[11px] font-bold text-text-on-yellow hover:underline"
			>
				<Sparkles class="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
				Xem ví dụ &amp; 15 thể →
			</a>
		</div>
	</section>

	<!-- Section 3: Recent Lookup & Saved History -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]">
		<div class="flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-text-secondary uppercase">
			<Clock class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
			Lịch sử &amp; Ghi nhớ gần đây
		</div>

		{#if recentItems.length > 0}
			<ul class="mt-3 divide-y divide-border-default">
				{#each recentItems.slice(0, 6) as item (`${item.targetType}:${item.targetId}`)}
					{@const itemTab =
						item.targetType === 'kanji'
							? 'kanji'
							: item.targetType === 'grammar'
								? 'grammar'
								: 'vocab'}
					<li class="py-2 first:pt-0 last:pb-0">
						<a
							href={resolve(`/search?q=${encodeURIComponent(item.headword)}&tab=${itemTab}`)}
							class="group flex items-baseline justify-between gap-2"
						>
							<span class="font-jp text-sm font-bold text-text-primary group-hover:text-brand-yellow-text">
								{item.headword}
								{#if item.reading && item.reading !== item.headword}
									<span class="text-xs font-normal text-text-muted">({item.reading})</span>
								{/if}
							</span>
							{#if item.sinoVi}
								<span data-hanviet-badge class="shrink-0 text-[10px] font-bold text-text-secondary uppercase">
									{item.sinoVi}
								</span>
							{/if}
						</a>
						<p class="truncate text-xs text-text-secondary">{item.meaningVi}</p>
					</li>
				{/each}
			</ul>
		{:else}
			<div class="mt-3 flex flex-wrap gap-1.5">
				{#each ['勉強', '食べる', '納得', '諦める', '青', '〜たら'] as chip (chip)}
					<a
						href={resolve(`/search?q=${encodeURIComponent(chip)}`)}
						class="rounded-full border border-border-default bg-bg-canvas px-2.5 py-1 font-jp text-xs font-semibold text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft"
					>
						{chip}
					</a>
				{/each}
			</div>
		{/if}
	</section>
</div>
