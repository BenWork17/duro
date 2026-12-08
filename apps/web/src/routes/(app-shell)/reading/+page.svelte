<script lang="ts">
	import { browser } from '$app/environment';
	import { resolve } from '$app/paths';
	import { BookOpen, Headphones, Sparkles, Star, GraduationCap } from '@lucide/svelte';
	import type { ReadingArticle } from '$types/contracts';
	import ReadingArticleCard from '$components/reading/ReadingArticleCard.svelte';
	import ReadingFilterTabs, {
		type ReadingLevelFilter,
		type ReadingStatusFilter,
		type ReadingTierTab
	} from '$components/reading/ReadingFilterTabs.svelte';
	import {
		FALLBACK_READING_ARTICLES,
		fetchReadingArticles
	} from '$components/reading/reading-data';
	import { createReadingProgressMapLive } from '$components/reading/reading-progress.svelte';

	let articles = $state<ReadingArticle[]>(FALLBACK_READING_ARTICLES);
	let activeTab = $state<ReadingTierTab>('all');
	let selectedLevel = $state<ReadingLevelFilter>('ALL');
	let selectedStatus = $state<ReadingStatusFilter>('all');

	const progressLive = createReadingProgressMapLive();
	const progressMap = $derived(progressLive.current);

	$effect(() => {
		if (!browser) return;
		const ctrl = new AbortController();
		void fetchReadingArticles(fetch, ctrl.signal).then((merged) => {
			if (!ctrl.signal.aborted && merged.length > 0) {
				articles = merged;
			}
		});
		return () => ctrl.abort();
	});

	function isEasyArticle(a: ReadingArticle): boolean {
		return a.difficultyTier === 'easy' || a.jlptLevel === 'N5' || a.jlptLevel === 'N4';
	}

	const counts = $derived.by(() => {
		let easy = 0;
		let hard = 0;
		let saved = 0;
		let unread = 0;
		let reading = 0;
		let completed = 0;

		for (const item of articles) {
			if (isEasyArticle(item)) easy += 1;
			else hard += 1;

			const p = progressMap[item.slug];
			if (p?.isBookmarked) saved += 1;
			const st = p?.status ?? 'unread';
			if (st === 'completed') completed += 1;
			else if (st === 'reading') reading += 1;
			else unread += 1;
		}

		return {
			all: articles.length,
			easy,
			hard,
			saved,
			unread,
			reading,
			completed
		};
	});

	const filteredArticles = $derived.by(() => {
		return articles.filter((item) => {
			const p = progressMap[item.slug];
			const st = p?.status ?? 'unread';

			if (activeTab === 'easy' && !isEasyArticle(item)) return false;
			if (activeTab === 'hard' && isEasyArticle(item)) return false;
			if (activeTab === 'saved' && !p?.isBookmarked) return false;

			if (selectedLevel !== 'ALL' && item.jlptLevel.toUpperCase() !== selectedLevel) {
				return false;
			}
			if (selectedStatus !== 'all' && st !== selectedStatus) {
				return false;
			}
			return true;
		});
	});

	function resetFilters() {
		activeTab = 'all';
		selectedLevel = 'ALL';
		selectedStatus = 'all';
	}
</script>

<svelte:head>
	<title>Đọc báo Tiếng Nhật Phân cấp · Duro Easy & Hard News</title>
	<meta
		name="description"
		content="Luyện đọc báo tiếng Nhật phân cấp Duro Easy News (N5–N4) & Duro Hard News (N3–N1) có Furigana 0ms, Audio Shadowing và giải thích cấu trúc câu cùng Duro AI."
	/>
</svelte:head>

<div class="mx-auto max-w-[960px] px-4 py-6 sm:px-6 space-y-6">
	<!-- Hero Header: Đọc báo Phân cấp Duro Easy / Hard News -->
	<header
		class="rounded-2xl border border-brand-yellow bg-gradient-to-br from-[#FEF9C3] via-[#FEF3C7] to-[#FFFDF7] p-5 sm:p-6 text-[#1C1917] shadow-[var(--shadow-card)]"
	>
		<div class="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
			<div class="space-y-2">
				<div class="inline-flex flex-wrap items-center gap-2">
					<span
						class="inline-flex items-center gap-1.5 rounded-full bg-brand-yellow px-3 py-1 text-xs font-bold text-[#1C1917]"
					>
						<BookOpen class="h-3.5 w-3.5 text-[#1C1917]" />
						Duro Easy & Hard News
					</span>
					<span
						class="inline-flex items-center gap-1 rounded-full bg-[#FFFDF7] px-2.5 py-1 text-xs font-semibold text-[#1C1917] border border-border-strong"
					>
						<Headphones class="h-3.5 w-3.5 text-[#1C1917]" />
						Audio Shadowing 0.75x – 1.25x
					</span>
				</div>

				<h1 class="text-2xl sm:text-3xl font-bold text-[#1C1917]">
					Đọc Báo Tiếng Nhật Phân Cấp (N5 → N1)
				</h1>

				<p class="text-sm sm:text-[15px] text-[#1C1917]/90 max-w-2xl leading-relaxed">
					Kho bài đọc biên soạn gốc 100% chia hai cấp <strong>Dễ (N5–N4)</strong> và
					<strong>Khó (N3–N1)</strong> với Furigana thoáng mắt, nhại giọng Shadowing từng câu, chạm từ lưu Sổ tay FSRS và mổ xẻ ngữ pháp cùng
					<strong>Duro AI Sensei</strong>.
				</p>
			</div>

			<div class="flex shrink-0 flex-wrap items-center gap-2.5">
				<a
					href={resolve('/jlpt')}
					class="inline-flex items-center gap-2 rounded-xl border border-border-strong bg-[#FFFFFF] px-4 py-2.5 text-xs sm:text-sm font-bold text-[#1C1917] hover:bg-[#FAF6EA] transition-colors"
				>
					<GraduationCap class="h-4 w-4 text-[#1C1917]" />
					<span>Sang Phòng thi JLPT CBT →</span>
				</a>
			</div>
		</div>
	</header>

	<!-- Thanh Tab Lọc: Tất cả | Dễ (N5–N4) | Khó (N3–N1) | Đã lưu ⭐ -->
	<ReadingFilterTabs
		{activeTab}
		{selectedLevel}
		{selectedStatus}
		{counts}
		onTabChange={(tab) => (activeTab = tab)}
		onLevelChange={(lvl) => (selectedLevel = lvl)}
		onStatusChange={(st) => (selectedStatus = st)}
	/>

	<!-- Danh sách bài báo -->
	{#if filteredArticles.length > 0}
		<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
			{#each filteredArticles as article (article.slug)}
				<ReadingArticleCard {article} progress={progressMap[article.slug]} />
			{/each}
		</div>
	{:else}
		<!-- Empty State thân thiện -->
		<div
			class="rounded-2xl border border-border-default bg-bg-surface p-8 text-center shadow-[var(--shadow-card)] space-y-3"
		>
			<div
				class="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-bg-yellow-soft text-[#1C1917] border border-brand-yellow"
			>
				{#if activeTab === 'saved'}
					<Star class="h-6 w-6 text-[#1C1917]" />
				{:else}
					<Sparkles class="h-6 w-6 text-[#1C1917]" />
				{/if}
			</div>

			<h2 class="text-lg font-bold text-text-primary">
				{#if activeTab === 'saved'}
					Chưa có bài báo nào trong mục Đã lưu ⭐
				{:else}
					Không tìm thấy bài báo khớp bộ lọc hiện tại
				{/if}
			</h2>

			<p class="mx-auto max-w-md text-sm text-text-secondary">
				{#if activeTab === 'saved'}
					Hãy bấm biểu tượng ngôi sao ⭐ ở góc thẻ bài đọc hoặc trên thanh công cụ đọc báo để lưu lại các bài bạn muốn luyện Shadowing nhiều lần.
				{:else}
					Hãy thử chuyển sang cấp độ JLPT khác hoặc đặt lại bộ lọc để xem toàn bộ kho bài báo Duro Easy & Hard News.
				{/if}
			</p>

			<div class="pt-2">
				<button
					type="button"
					onclick={resetFilters}
					class="inline-flex items-center gap-2 rounded-xl bg-brand-yellow px-4 py-2 text-sm font-bold text-[#1C1917] hover:bg-brand-yellow-hover cursor-pointer"
				>
					Xem tất cả bài báo ({counts.all})
				</button>
			</div>
		</div>
	{/if}
</div>
