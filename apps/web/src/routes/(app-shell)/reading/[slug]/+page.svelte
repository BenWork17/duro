<script lang="ts">
	import { browser } from '$app/environment';
	import { base, resolve } from '$app/paths';
	import { page } from '$app/state';
	import { ArrowLeft, BookOpen, ChevronRight, Lock, Newspaper, Sparkles } from '@lucide/svelte';
	import StreamingRubyText from '$components/ai/StreamingRubyText.svelte';
	import ArticleReader from '$components/reading/ArticleReader.svelte';
	import {
		FALLBACK_READING_ARTICLES,
		fetchReadingArticleBySlug,
		getFreeSampleReadingSlugs,
		getJlptBadgeStyle,
		resolveNewsImageSrc
	} from '$components/reading/reading-data';
	import {
		createReadingProgressMapLive,
		updateArticleReadingProgress
	} from '$components/reading/reading-progress.svelte';
	import { entitlements } from '$runes/entitlements.svelte';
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

	const freeSampleSlugs = $derived(getFreeSampleReadingSlugs(FALLBACK_READING_ARTICLES));
	const isLockedProArticle = $derived(
		Boolean(
			activeArticle &&
				entitlements.showBillingUI &&
				!entitlements.can('readingAllArticles') &&
				!freeSampleSlugs.has(activeArticle.slug)
		)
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

<div class="mx-auto max-w-[920px] space-y-6 px-4 py-5 sm:px-6">
	<!-- Điều hướng quay lại danh sách bài đọc -->
	<nav aria-label="Điều hướng bài đọc" class="flex flex-wrap items-center justify-between gap-2">
		<a
			href={resolve('/reading')}
			class="inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-surface px-3.5 py-2 text-xs font-semibold text-text-primary transition-colors hover:bg-bg-yellow-tint sm:text-sm"
		>
			<ArrowLeft class="h-4 w-4" strokeWidth={1.8} />
			<span>Danh sách bài đọc phân cấp</span>
		</a>

		{#if activeArticle}
			<span class="inline-flex items-center gap-1.5 rounded-full border border-border-default bg-bg-surface px-3 py-1 text-xs font-semibold text-text-secondary">
				<Newspaper class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
				Chuyên mục: <strong class="text-text-primary">{activeArticle.categoryVi}</strong>
			</span>
		{/if}
	</nav>

	{#if activeArticle}
		{#if isLockedProArticle}
			<section
				class="space-y-4 rounded-2xl border border-brand-yellow bg-bg-surface p-6 text-center shadow-[var(--shadow-card)] sm:p-8"
			>
				<div
					class="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-brand-yellow bg-bg-yellow-soft text-text-on-yellow"
				>
					<Lock class="h-6 w-6 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
				</div>
				<div class="space-y-1.5">
					<span
						class="inline-flex items-center rounded-full bg-brand-yellow px-2.5 py-0.5 text-[11px] font-extrabold text-text-on-yellow"
					>
						DURO PRO · JLPT {activeArticle.jlptLevel}
					</span>
					<h1 class="font-jp text-xl font-bold text-text-primary leading-[2.05] sm:text-2xl">
						<StreamingRubyText text={activeArticle.titleRuby} class="jp-prose-ruby leading-[2.05]" />
					</h1>
					<p class="text-sm font-medium text-text-secondary">{activeArticle.titleVi}</p>
				</div>
				<p class="mx-auto max-w-lg text-xs leading-relaxed text-text-secondary sm:text-sm">
					Gói miễn phí bao gồm 5 bài đọc mẫu (3 Easy + 2 Hard). Nâng cấp Duro Pro để mở khóa toàn bộ thư viện báo song ngữ có Audio Shadowing và mổ xẻ ngữ pháp AI.
				</p>
				<div class="flex flex-wrap items-center justify-center gap-2.5 pt-1">
					<a
						href={resolve('/reading')}
						class="inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-canvas px-4 py-2.5 text-xs font-semibold text-text-primary hover:bg-bg-subtle sm:text-sm"
					>
						<ArrowLeft class="h-4 w-4" strokeWidth={1.8} />
						<span>Xem 5 bài đọc miễn phí</span>
					</a>
					<button
						type="button"
						onclick={() =>
							entitlements.openUpgradeModal({
								feature: 'readingAllArticles',
								titleVi: 'Mở khóa toàn bộ 18 bài báo song ngữ',
								descVi: `Nâng cấp Duro Pro để đọc bài "${activeArticle.titleVi}" cùng Audio Shadowing đầy đủ.`
							})}
						class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2.5 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow-hover sm:text-sm"
					>
						<Sparkles class="h-4 w-4 text-text-on-yellow" strokeWidth={1.8} />
						<span>Nâng cấp Duro Pro</span>
					</button>
				</div>
			</section>
		{:else}
			<ArticleReader article={activeArticle} progress={currentProgress} />
		{/if}

		<!-- Gợi ý bài đọc tiếp theo (Có thumbnail báo chí 16:9) -->
		{#if relatedArticles.length > 0}
			<section
				aria-label="Bài đọc gợi ý tiếp theo"
				class="space-y-3.5 rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]"
			>
				<h2 class="inline-flex items-center gap-2 text-base font-bold text-text-primary">
					<BookOpen class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} />
					<span>Luyện đọc tiếp bài khác trên DURO 新聞</span>
				</h2>

				<div class="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
					{#each relatedArticles as nextItem (nextItem.slug)}
						<a
							href={resolve(`/reading/${nextItem.slug}`)}
							class="group flex flex-col justify-between overflow-hidden rounded-xl border border-border-default bg-bg-canvas p-3.5 transition-all hover:border-brand-yellow hover:bg-bg-yellow-tint/40"
						>
							<div class="space-y-2.5">
								<div class="aspect-video w-full overflow-hidden rounded-lg border border-border-default bg-bg-subtle">
									<img
										src={resolveNewsImageSrc(base, nextItem.imageUrl, nextItem.slug)}
										alt={nextItem.imageAltVi ?? nextItem.titleVi}
										width="960"
										height="540"
										loading="lazy"
										decoding="async"
										class="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.025]"
									/>
								</div>

								<div class="flex flex-wrap items-center gap-2">
									<span
										class="rounded-full border px-2 py-0.5 text-[11px] font-bold {getJlptBadgeStyle(
											nextItem.jlptLevel
										)}"
									>
										JLPT {nextItem.jlptLevel}
									</span>
									<span class="text-xs font-medium text-text-secondary">
										{nextItem.categoryVi}
									</span>
								</div>

								<p class="font-jp text-sm font-bold text-text-primary leading-[2.05]">
									<StreamingRubyText
										text={nextItem.titleRuby}
										class="jp-prose-ruby leading-[2.05]"
									/>
								</p>
								<p class="line-clamp-1 text-xs text-text-secondary">
									{nextItem.titleVi}
								</p>
							</div>
							<span
								class="mt-2.5 inline-flex items-center gap-1 text-xs font-bold text-brand-yellow-text transition-transform group-hover:translate-x-0.5"
							>
								Đọc bài này <ChevronRight class="h-3.5 w-3.5" strokeWidth={1.8} />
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
			class="animate-pulse space-y-4 rounded-2xl border border-border-default bg-bg-surface p-6"
		>
			<div class="h-8 w-1/3 rounded-xl bg-bg-subtle"></div>
			<div class="h-10 w-4/5 rounded-xl bg-[#FEF9C3]/60"></div>
			<div class="aspect-video w-full rounded-xl bg-bg-subtle"></div>
			<div class="space-y-3 pt-3">
				<div class="h-20 w-full rounded-xl bg-bg-subtle"></div>
				<div class="h-20 w-full rounded-xl bg-bg-subtle"></div>
			</div>
		</div>
	{:else}
		<!-- Friendly Not Found State -->
		<div
			class="space-y-3 rounded-2xl border border-border-default bg-bg-surface p-8 text-center shadow-[var(--shadow-card)]"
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
