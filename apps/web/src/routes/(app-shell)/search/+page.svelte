<script lang="ts">
	import {
		BookOpen,
		BookText,
		GitBranch,
		Languages,
		Quote,
		Search,
		Sparkles,
		UserCheck
	} from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { navigating } from '$app/state';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import ExampleListCard from '$components/dictionary/ExampleListCard.svelte';
	import GrammarEntryCard from '$components/dictionary/GrammarEntryCard.svelte';
	import KanjiDetailCard from '$components/dictionary/KanjiDetailCard.svelte';
	import VocabEntryCard from '$components/dictionary/VocabEntryCard.svelte';
	import { recordSearchHistory } from '$db/duro-db';
	import { aiDrawer } from '$runes/ai-drawer.svelte';
	import { omniSearch } from '$runes/omni-search.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import type { JlptLevel, SearchDirection, SearchTab } from '$types/contracts';
	import type { PageData } from './$types';

	interface Props {
		data: PageData;
	}

	let { data }: Props = $props();

	const TABS: Array<{ id: SearchTab; label: string }> = [
		{ id: 'vocab', label: 'Từ vựng' },
		{ id: 'kanji', label: 'Hán tự' },
		{ id: 'grammar', label: 'Ngữ pháp' },
		{ id: 'examples', label: 'Câu mẫu' },
		{ id: 'jaja', label: 'Nhật–Nhật' }
	];

	const JLPT_FILTERS: Array<'' | JlptLevel> = ['', 'N5', 'N4', 'N3', 'N2', 'N1'];

	const QUICK_DEMO_CHIPS: Array<{ q: string; tab: SearchTab; note: string }> = [
		{ q: '食べる', tab: 'vocab', note: 'Động từ & 15 thể' },
		{ q: '勉強', tab: 'vocab', note: 'Pitch Accent & Hán Việt' },
		{ q: '食べさせられなかった', tab: 'vocab', note: 'Bóc tách từ đã chia' },
		{ q: '青', tab: 'kanji', note: 'Họ Thanh phù THANH → セイ' },
		{ q: '〜たら', tab: 'grammar', note: 'Ngữ pháp điều kiện' },
		{ q: 'học tập', tab: 'vocab', note: 'Tra bằng tiếng Việt' }
	];

	// Sync loaded result with omniSearch, ContextualStudyRail & rich SearchHistory metadata
	$effect(() => {
		omniSearch.setTab(data.tab);
		omniSearch.direction = data.dir;

		if (!data.result) {
			if (!data.query && data.radicals.length === 0) {
				omniSearch.activeSearchResult = null;
				omniSearch.focusedKanjiList = [];
			}
			return;
		}

		omniSearch.activeSearchResult = data.result;
		if ((data.tab === 'vocab' || data.tab === 'jaja') && data.result.vocabItems && data.result.vocabItems.length > 0) {
			const topVocab = data.result.vocabItems[0];
			omniSearch.setFocusedContext(topVocab);
			if (data.query) {
				void recordSearchHistory(data.tab, data.query, {
					headword: topVocab.kanjiHeadword,
					reading: topVocab.kanaReading,
					sinoVi: topVocab.sinoVietnamese,
					jlptLevel: topVocab.jlptLevel,
					summaryVi: topVocab.sensesVi[0]?.glossesVi.join('; '),
					targetType: 'vocab',
					targetId: topVocab.id
				}).catch(() => {});
			}
		} else if (data.tab === 'kanji' && data.result.kanjiItems && data.result.kanjiItems.length > 0) {
			const topKanji = data.result.kanjiItems[0];
			omniSearch.setFocusedContext(
				null,
				data.result.kanjiItems.slice(0, 4).map((k) => ({
					char: k.char,
					sinoVietnamese: k.sinoVietnamese,
					meaningVi: k.meaningVi,
					jlptLevel: k.jlptLevel,
					strokeCount: k.strokeCount
				}))
			);
			if (data.query) {
				void recordSearchHistory(data.tab, data.query, {
					headword: topKanji.char,
					reading: [...(topKanji.onyomi ?? []), ...(topKanji.kunyomi ?? [])].slice(0, 2).join('・'),
					sinoVi: topKanji.sinoVietnamese,
					jlptLevel: topKanji.jlptLevel,
					summaryVi: topKanji.meaningVi,
					targetType: 'kanji',
					targetId: topKanji.char
				}).catch(() => {});
			}
		} else {
			omniSearch.focusedKanjiList = [];
			if (data.query) {
				if (data.tab === 'grammar' && data.result.grammarItems?.[0]) {
					const topGrammar = data.result.grammarItems[0];
					void recordSearchHistory(data.tab, data.query, {
						headword: topGrammar.title,
						reading: topGrammar.functionLabelVi,
						jlptLevel: topGrammar.jlptLevel,
						summaryVi: topGrammar.meaningVi,
						targetType: 'grammar',
						targetId: topGrammar.id
					}).catch(() => {});
				} else if (data.tab === 'examples' && data.result.exampleItems?.[0]) {
					const topEx = data.result.exampleItems[0];
					void recordSearchHistory(data.tab, data.query, {
						headword: data.query,
						reading: topEx.romaji,
						jlptLevel: topEx.jlptLevel,
						summaryVi: topEx.viText,
						targetType: 'vocab',
						targetId: `sent:${topEx.id}`
					}).catch(() => {});
				}
			}
		}
	});

	const isLoading = $derived(
		omniSearch.isSearchLoading || Boolean(navigating.to?.url.pathname === '/search')
	);

	function navigateSearch(patch: {
		q?: string;
		tab?: SearchTab;
		dir?: SearchDirection;
		jlpt?: string;
	}) {
		const nextQ = patch.q ?? data.query;
		const nextTab = patch.tab ?? data.tab;
		const nextDir = patch.dir ?? data.dir ?? 'auto';
		const nextJlpt = patch.jlpt ?? data.jlpt;

		omniSearch.query = nextQ;
		omniSearch.setTab(nextTab);
		omniSearch.direction = nextDir;

		if (nextQ) {
			void recordSearchHistory(nextTab, nextQ).catch(() => {});
		}

		const params = new SvelteURLSearchParams();
		if (nextQ) params.set('q', nextQ);
		params.set('tab', nextTab);
		params.set('dir', nextDir);
		if (nextJlpt) params.set('jlpt', nextJlpt);
		if (data.radicals.length > 0) params.set('radicals', data.radicals.join(','));

		void goto(resolve(`/search?${params.toString()}`), { keepFocus: true, noScroll: true });
	}

	const tabCounts = $derived({
		vocab: data.result?.vocabItems?.length ?? 0,
		kanji: data.result?.kanjiItems?.length ?? 0,
		grammar: data.result?.grammarItems?.length ?? 0,
		examples: data.result?.exampleItems?.length ?? 0,
		jaja: data.result?.vocabItems?.filter((v) => (v.sensesJa?.length ?? 0) > 0).length ?? 0
	});

	const queryHasKanji = $derived(/[\u4e00-\u9fff\u3400-\u4dbf]/.test(data.query));

	const currentItemsCount = $derived(tabCounts[data.tab] ?? 0);
</script>

<svelte:head>
	<title>
		{data.query
			? `${data.query} — Tra cứu Từ điển Duro 5 Tab | Duro`
			: 'Tra cứu Từ điển Tiếng Nhật Đa Tab | Duro'}
	</title>
</svelte:head>

<div class="space-y-4">
	<!-- 1. Duro 5-Tab Navigation Bar + JLPT Filter -->
	<div
		class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-default bg-bg-surface p-2.5 shadow-[var(--shadow-card)]"
	>
		<div role="tablist" aria-label="5 chế độ tra cứu từ điển" class="flex flex-wrap items-center gap-1">
			{#each TABS as t (t.id)}
				{@const active = data.tab === t.id}
				{@const count = data.result ? tabCounts[t.id] : 0}
				<button
					type="button"
					role="tab"
					aria-selected={active}
					onclick={() => navigateSearch({ tab: t.id })}
					class="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition-colors {active
						? 'bg-brand-yellow text-text-on-yellow shadow-2xs'
						: 'text-text-secondary hover:bg-bg-subtle hover:text-text-primary'}"
				>
					<span>{t.label}</span>
					{#if data.result && count > 0}
						<span
							class="rounded-full px-1.5 py-0.5 text-[10px] font-bold {active
								? 'bg-bg-surface/85 text-text-on-yellow'
								: 'bg-bg-subtle text-text-secondary'}"
						>
							{count}
						</span>
					{/if}
				</button>
			{/each}
		</div>

		<!-- JLPT Level Filter Pills -->
		<div class="flex items-center gap-1">
			{#each JLPT_FILTERS as lvl (lvl || 'all')}
				{@const activeLvl = data.jlpt === lvl}
				<button
					type="button"
					onclick={() => navigateSearch({ jlpt: lvl })}
					class="rounded-full px-2.5 py-1 text-[11px] font-bold transition-colors {activeLvl
						? 'border border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
						: 'text-text-muted hover:bg-bg-subtle hover:text-text-primary'}"
				>
					{lvl || 'Mọi cấp'}
				</button>
			{/each}
		</div>
	</div>

	<!-- 2. De-inflection Yellow Tint Banner (#FEF9C3 + #1C1917 Dark Text) -->
	{#if data.result?.deinflectionHint}
		{@const hint = data.result.deinflectionHint}
		<div
			class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-yellow bg-bg-yellow-tint px-4 py-3 text-text-on-yellow"
		>
			<div class="flex items-start gap-2.5">
				<GitBranch class="mt-0.5 h-4 w-4 shrink-0 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
				<div class="text-xs">
					<p class="font-bold">
						Đã nhận diện từ đã chia <span class="font-jp underline">{hint.surface || data.query}</span>
						→ Động từ / Tính từ nguyên mẫu:
						<button
							type="button"
							onclick={() => navigateSearch({ q: hint.matchedBaseForm, tab: 'vocab' })}
							class="ml-1 rounded-lg bg-brand-yellow px-2 py-0.5 font-jp text-sm font-extrabold text-text-on-yellow hover:bg-brand-yellow-hover"
						>
							{hint.matchedBaseForm}
						</button>
					</p>
					{#if hint.chainVi && hint.chainVi.length > 0}
						<p class="mt-1 font-medium text-text-on-yellow/90">
							Chuỗi biến đổi hình thái: {hint.chainVi.join(' → ')}
						</p>
					{/if}
				</div>
			</div>

			<button
				type="button"
				onclick={() =>
					aiDrawer.openExplain({
						mode: 'micro_tutor',
						targetType: 'vocab',
						targetText: data.query,
						userJlptLevel: uiPrefs.targetJlpt
					})}
				class="inline-flex items-center gap-1 rounded-full border border-text-primary/20 bg-bg-surface px-3 py-1 text-xs font-bold text-text-on-yellow hover:bg-bg-yellow-soft"
			>
				<Sparkles class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				Giải thích cách chia này
			</button>
		</div>
	{/if}

	<!-- 3. Warm Cream Skeleton Loading State -->
	{#if isLoading}
		<div class="space-y-4" aria-busy="true" aria-label="Đang tải kết quả từ điển">
			{#each [1, 2, 3] as idx (idx)}
				<div class="rounded-2xl border border-border-default bg-bg-surface p-5">
					<div class="flex items-center gap-2">
						<div class="h-5 w-16 animate-pulse rounded-full bg-bg-subtle"></div>
						<div class="h-5 w-28 animate-pulse rounded-full bg-bg-subtle"></div>
					</div>
					<div class="mt-3 h-9 w-48 animate-pulse rounded-xl bg-bg-subtle"></div>
					<div class="mt-4 space-y-2">
						<div class="h-4 w-3/4 animate-pulse rounded-lg bg-bg-subtle"></div>
						<div class="h-4 w-2/3 animate-pulse rounded-lg bg-bg-subtle"></div>
					</div>
				</div>
			{/each}
		</div>

		<!-- 4. Empty State (No query / browse filter yet) -->
	{:else if !data.result}
		<section
			class="rounded-2xl border border-border-default bg-bg-surface p-6 shadow-[var(--shadow-card)]"
		>
			<div class="flex items-center gap-3">
				<span
					class="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-bg-yellow-soft text-text-on-yellow"
				>
					<Search class="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
				</span>
				<div>
					<h1 class="text-lg font-extrabold text-text-primary">
						Không gian Tra cứu Duro 5 Tab — Siêu tốc &amp; Không Quảng cáo
					</h1>
					<p class="text-xs text-text-secondary">
						Hỗ trợ Kanji, Hiragana, Romaji, Âm Hán Việt, Tiếng Việt không dấu và tự động bóc ngược 15 thể động từ đã chia.
					</p>
				</div>
			</div>

			<div class="mt-5">
				<p class="text-xs font-bold tracking-wide text-text-secondary uppercase">
					Bấm thử các từ khóa mẫu để trải nghiệm ngay:
				</p>
				<div class="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
					{#each QUICK_DEMO_CHIPS as chip (chip.q)}
						<button
							type="button"
							onclick={() => navigateSearch({ q: chip.q, tab: chip.tab })}
							class="flex items-center justify-between rounded-xl border border-border-default bg-bg-canvas px-3.5 py-2.5 text-left transition-all hover:-translate-y-0.5 hover:border-brand-yellow hover:bg-bg-yellow-soft"
						>
							<span class="font-jp text-sm font-bold text-text-primary">{chip.q}</span>
							<span class="text-[11px] font-medium text-text-secondary">{chip.note}</span>
						</button>
					{/each}
				</div>
			</div>

			<div class="mt-6 grid grid-cols-1 gap-3 border-t border-border-default pt-4 sm:grid-cols-3">
				<a
					href={resolve('/translate')}
					class="flex items-center gap-2.5 rounded-xl border border-border-default bg-bg-subtle/60 p-3 transition-colors hover:border-brand-yellow"
				>
					<Languages class="h-4 w-4 shrink-0 text-text-primary" strokeWidth={1.8} aria-hidden="true" />
					<div class="text-xs">
						<p class="font-bold text-text-primary">Dịch &amp; Tách từ 5.000 chữ</p>
						<p class="text-text-muted">Kagome v2 + Văn phong 3 lớp</p>
					</div>
				</a>
				<a
					href={resolve('/kanji-studio')}
					class="flex items-center gap-2.5 rounded-xl border border-border-default bg-bg-subtle/60 p-3 transition-colors hover:border-brand-yellow"
				>
					<BookText class="h-4 w-4 shrink-0 text-text-primary" strokeWidth={1.8} aria-hidden="true" />
					<div class="text-xs">
						<p class="font-bold text-text-primary">Vở chép Kanji 10 ô</p>
						<p class="text-text-muted">Chấm nét 5 cổng &amp; PDF A4</p>
					</div>
				</a>
				<a
					href={resolve('/tools/convert-name')}
					class="flex items-center gap-2.5 rounded-xl border border-border-default bg-bg-subtle/60 p-3 transition-colors hover:border-brand-yellow"
				>
					<UserCheck class="h-4 w-4 shrink-0 text-text-primary" strokeWidth={1.8} aria-hidden="true" />
					<div class="text-xs">
						<p class="font-bold text-text-primary">Đổi Tên sang Katakana</p>
						<p class="text-text-muted">Chuẩn CV &amp; Hồ sơ Nhật Bản</p>
					</div>
				</a>
			</div>
		</section>

		<!-- 5. Active Search / Browse Results Across All 5 Duro Tabs -->
	{:else}
		<div class="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-text-muted">
			<span>
				Tìm thấy <strong class="text-text-primary">{currentItemsCount}</strong> kết quả ở tab
				<strong class="text-text-primary">
					{TABS.find((t) => t.id === data.tab)?.label}
				</strong>
				{#if data.jlpt}
					· Cấp <strong class="text-text-primary">{data.jlpt}</strong>
				{/if}
				{#if data.result.romajiConverted}
					(Romaji → <span class="font-jp font-semibold text-text-primary">{data.result.romajiConverted}</span>)
				{/if}
			</span>
			<span>Thời gian phản hồi: {(data.result.tookMicroseconds / 1000).toFixed(2)} ms</span>
		</div>

		{#if data.tab === 'vocab' || data.tab === 'jaja'}
			{@const visibleVocabItems =
				data.tab === 'jaja'
					? (data.result.vocabItems ?? []).filter((v) => (v.sensesJa?.length ?? 0) > 0)
					: (data.result.vocabItems ?? [])}
			{#if visibleVocabItems.length > 0}
				<div class="space-y-4">
					{#each visibleVocabItems as item, idx (item.id)}
						<VocabEntryCard
							entry={item}
							mode={data.tab === 'jaja' ? 'jaja' : 'javi'}
							defaultCompact={idx > 0}
						/>
					{/each}
				</div>
			{:else}
				<div class="rounded-2xl border border-border-default bg-bg-surface p-6 text-center">
					<BookOpen class="mx-auto h-8 w-8 text-text-muted" strokeWidth={1.8} aria-hidden="true" />
					<p class="mt-2 text-sm font-bold text-text-primary">
						Chưa tìm thấy mục từ vựng trực tiếp cho "{data.query || data.jlpt}"
					</p>
					<p class="mt-1 text-xs text-text-secondary">
						Bạn có thể chuyển sang tab Hán tự / Câu mẫu hoặc nhờ Gia sư Duro AI giải thích cụm này!
					</p>
					<div class="mt-4 flex flex-wrap justify-center gap-2">
						{#if tabCounts.kanji > 0 || queryHasKanji}
							<button
								type="button"
								onclick={() => navigateSearch({ tab: 'kanji' })}
								class="rounded-xl border border-border-strong bg-bg-subtle px-3.5 py-2 text-xs font-bold text-text-primary hover:border-brand-yellow"
							>
								{tabCounts.kanji > 0
									? `Xem ${tabCounts.kanji} chữ Hán liên quan`
									: `Tra chi tiết Hán tự trong "${data.query}"`}
							</button>
						{/if}
						{#if data.query}
							<button
								type="button"
								onclick={() =>
									aiDrawer.openExplain({
										mode: 'micro_tutor',
										targetType: 'vocab',
										targetText: data.query,
										userJlptLevel: uiPrefs.targetJlpt
									})}
								class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs font-extrabold text-text-on-yellow hover:bg-brand-yellow-hover"
							>
								<Sparkles class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								Hỏi Duro AI phân tích "{data.query}"
							</button>
						{/if}
					</div>
				</div>
			{/if}
		{:else if data.tab === 'kanji'}
			{#if data.result.kanjiItems && data.result.kanjiItems.length > 0}
				<div class="space-y-4">
					{#each data.result.kanjiItems as kItem (kItem.char)}
						<KanjiDetailCard entry={kItem} />
					{/each}
				</div>
			{:else}
				<div class="rounded-2xl border border-border-default bg-bg-surface p-6 text-center">
					<p class="text-sm font-bold text-text-primary">
						Không tìm thấy chữ Hán khớp với "{data.query || data.jlpt}"
					</p>
					<button
						type="button"
						onclick={() => navigateSearch({ tab: 'vocab' })}
						class="mt-3 rounded-xl bg-brand-yellow px-4 py-2 text-xs font-bold text-text-on-yellow"
					>
						Quay về tab Từ vựng
					</button>
				</div>
			{/if}
		{:else if data.tab === 'grammar'}
			{#if data.result.grammarItems && data.result.grammarItems.length > 0}
				<div class="space-y-4">
					{#each data.result.grammarItems as gItem (gItem.id)}
						<GrammarEntryCard entry={gItem} />
					{/each}
				</div>
			{:else}
				<div class="rounded-2xl border border-border-default bg-bg-surface p-6 text-center">
					<p class="text-sm font-bold text-text-primary">
						Chưa tìm thấy mẫu ngữ pháp khớp với "{data.query || data.jlpt}"
					</p>
					<div class="mt-3 flex flex-wrap justify-center gap-2">
						{#each ['〜たら', '〜てもいい', '〜おかげで'] as sample (sample)}
							<button
								type="button"
								onclick={() => navigateSearch({ q: sample, tab: 'grammar' })}
								class="rounded-full border border-border-default bg-bg-canvas px-3 py-1 font-jp text-xs font-bold text-text-primary hover:border-brand-yellow"
							>
								{sample}
							</button>
						{/each}
						{#if data.query}
							<button
								type="button"
								onclick={() =>
									aiDrawer.openExplain({
										mode: 'micro_tutor',
										targetType: 'grammar',
										targetText: data.query,
										userJlptLevel: uiPrefs.targetJlpt
									})}
								class="inline-flex items-center gap-1 rounded-full bg-brand-yellow px-3.5 py-1 text-xs font-bold text-text-on-yellow"
							>
								<Sparkles class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								Nhờ Duro AI giải thích
							</button>
						{/if}
					</div>
				</div>
			{/if}
		{:else if data.tab === 'examples'}
			{#if data.result.exampleItems && data.result.exampleItems.length > 0}
				<div class="space-y-3">
					{#each data.result.exampleItems as exItem (exItem.id)}
						<ExampleListCard example={exItem} queryHighlight={data.query} />
					{/each}
				</div>
			{:else}
				<div class="rounded-2xl border border-border-default bg-bg-surface p-6 text-center">
					<Quote class="mx-auto h-7 w-7 text-text-muted" strokeWidth={1.8} aria-hidden="true" />
					<p class="mt-2 text-sm font-bold text-text-primary">
						Chưa có câu mẫu song ngữ khớp với "{data.query || data.jlpt}"
					</p>
					{#if data.query}
						<button
							type="button"
							onclick={() =>
								aiDrawer.openExplain({
									mode: 'micro_tutor',
									targetType: 'vocab',
									targetText: data.query,
									customQuestionVi: `Hãy đặt 3 câu ví dụ thực tế với "${data.query}" kèm Furigana và dịch tiếng Việt.`,
									userJlptLevel: uiPrefs.targetJlpt
								})}
							class="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs font-extrabold text-text-on-yellow"
						>
							<Sparkles class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
							Nhờ Duro AI đặt 3 câu mẫu với "{data.query}"
						</button>
					{/if}
				</div>
			{/if}
		{/if}
	{/if}
</div>
