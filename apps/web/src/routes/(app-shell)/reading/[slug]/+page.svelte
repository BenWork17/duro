<script lang="ts">
	import { browser } from '$app/environment';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { ArrowLeft, BookOpen, ChevronRight } from '@lucide/svelte';
	import StreamingRubyText from '$components/ai/StreamingRubyText.svelte';
	import ArticleReader from '$components/reading/ArticleReader.svelte';
	import {
		FALLBACK_READING_ARTICLES,
		fetchReadingArticleBySlug,
		getJlptBadgeStyle
	} from '$components/reading/reading-data';
	import {
		createReadingProgressMapLive,
		updateArticleReadingProgress
	} from '$components/reading/reading-progress.svelte';
	import type { ReadingArticle } from '$types/contracts';

	const slug = $derived(page.params.slug ?? '');

	let remoteArticle = $state<ReadingArticle | null>(null);
	let isFetchingRemote = $state(false);

	const localMatch = $derived(
		FALLBACK_READING_ARTICLES.find((a) => a.slug === slug) ?? null
	);
	const activeArticle = $derived<ReadingArticle | null>(
		remoteArticle && remoteArticle.slug === slug ? remoteArticle : localMatch
	);

	const progressLive = createReadingProgressMapLive();
	const currentProgress = $derived(slug ? progressLive.current[slug] : undefined);

	const relatedArticles = $derived(
		FALLBACK_READING_ARTICLES.filter(
			(item) =>
				item.slug !== slug &&
				!(slug.includes('hanami') && item.slug.includes('sakura'))
		).slice(0, 2)
	);

	$effect(() => {
		if (!browser || !slug) return;
		const currentSlug = slug;
		const ctrl = new AbortController();
		if (!localMatch) {
			isFetchingRemote = true;
		}

		void fetchReadingArticleBySlug(currentSlug, fetch, ctrl.signal).then((loaded) => {
			if (ctrl.signal.aborted) return;
			isFetchingRemote = false;
			if (loaded) {
				remoteArticle = loaded;
				// Ghi nhận trạng thái "Đang đọc" ngay khi mở bài nếu chưa đọc lần nào (không ghi đè lastSentenceIndex cũ)
				if (!progressLive.current[currentSlug] || progressLive.current[currentSlug].status === 'unread') {
					void updateArticleReadingProgress({
						articleSlug: currentSlug,
						sentenceIndex: 0,
						totalSentences: loaded.sentences.length,
						onlyIfUnread: true
					});
				}
			}
		});

		return () => ctrl.abort();
	});
</script>

<svelte:head>
	<title>
		{activeArticle
			? `${activeArticle.titleVi} · Đọc báo Duro (${activeArticle.jlptLevel})`
			: 'Đọc báo Tiếng Nhật · Duro'}
	</title>
</svelte:head>

<div class="mx-auto max-w-[900px] px-4 py-5 sm:px-6 space-y-6">
	<!-- Điều hướng quay lại danh sách bài đọc -->
	<nav aria-label="Điều hướng bài đọc" class="flex flex-wrap items-center justify-between gap-2">
		<a
			href={resolve('/reading')}
			class="inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-surface px-3.5 py-2 text-xs sm:text-sm font-semibold text-text-primary hover:bg-bg-yellow-tint transition-colors"
		>
			<ArrowLeft class="h-4 w-4" />
			<span>Danh sách bài đọc phân cấp</span>
		</a>

		{#if activeArticle}
			<span class="text-xs font-medium text-text-secondary">
				Chuyên mục: <strong class="text-text-primary">{activeArticle.categoryVi}</strong>
			</span>
		{/if}
	</nav>

	{#if activeArticle}
		<ArticleReader article={activeArticle} progress={currentProgress} />

		<!-- Gợi ý bài đọc tiếp theo -->
		{#if relatedArticles.length > 0}
			<section
				aria-label="Bài đọc gợi ý tiếp theo"
				class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)] space-y-3"
			>
				<h2 class="inline-flex items-center gap-2 text-base font-bold text-text-primary">
					<BookOpen class="h-4 w-4 text-brand-yellow-text" />
					<span>Luyện đọc tiếp bài khác</span>
				</h2>

				<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
					{#each relatedArticles as nextItem (nextItem.slug)}
						<a
							href={resolve(`/reading/${nextItem.slug}`)}
							class="group flex flex-col justify-between rounded-xl border border-border-default bg-bg-canvas p-3.5 hover:border-brand-yellow hover:bg-bg-yellow-tint/40 transition-all"
						>
							<div class="space-y-1.5">
								<div class="flex items-center gap-2">
									<span
										class="rounded-full px-2 py-0.5 text-[11px] font-bold border {getJlptBadgeStyle(
											nextItem.jlptLevel
										)}"
									>
										JLPT {nextItem.jlptLevel}
									</span>
									<span class="text-xs text-text-secondary">
										{nextItem.difficultyTier === 'easy'
											? 'Duro Easy News'
											: 'Duro Hard News'}
									</span>
								</div>
								<p class="font-jp text-sm font-bold text-text-primary leading-[2.05]">
									<StreamingRubyText
										text={nextItem.titleRuby}
										class="jp-prose-ruby leading-[2.05]"
									/>
								</p>
								<p class="text-xs text-text-secondary line-clamp-1">
									{nextItem.titleVi}
								</p>
							</div>
							<span
								class="mt-2 inline-flex items-center gap-1 text-xs font-bold text-brand-yellow-text group-hover:translate-x-0.5 transition-transform"
							>
								Đọc bài này <ChevronRight class="h-3.5 w-3.5" />
							</span>
						</a>
					{/each}
				</div>
			</section>
		{/if}
	{:else if isFetchingRemote}
		<!-- Warm Skeleton Shimmer (#FAF6EA -> #FEF9C3) -->
		<div
			aria-busy="true"
			class="rounded-2xl border border-border-default bg-bg-surface p-6 space-y-4 animate-pulse"
		>
			<div class="h-8 w-1/3 rounded-xl bg-bg-subtle"></div>
			<div class="h-10 w-4/5 rounded-xl bg-[#FEF9C3]/60"></div>
			<div class="space-y-3 pt-3">
				<div class="h-20 w-full rounded-xl bg-bg-subtle"></div>
				<div class="h-20 w-full rounded-xl bg-bg-subtle"></div>
				<div class="h-20 w-full rounded-xl bg-bg-subtle"></div>
			</div>
		</div>
	{:else}
		<!-- Friendly Not Found State -->
		<div
			class="rounded-2xl border border-border-default bg-bg-surface p-8 text-center shadow-[var(--shadow-card)] space-y-3"
		>
			<h1 class="text-xl font-bold text-text-primary">Không tìm thấy bài báo này</h1>
			<p class="text-sm text-text-secondary">
				Đường dẫn bài đọc <code>{slug}</code> không tồn tại hoặc đã được cập nhật.
			</p>
			<div class="pt-2">
				<a
					href={resolve('/reading')}
					class="inline-flex items-center gap-2 rounded-xl bg-brand-yellow px-4 py-2.5 text-sm font-bold text-[#1C1917] hover:bg-brand-yellow-hover"
				>
					Quay về kho Đọc báo Duro Easy & Hard News
				</a>
			</div>
		</div>
	{/if}
</div>
