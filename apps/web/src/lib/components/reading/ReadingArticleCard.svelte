<script lang="ts">
	import { base, resolve } from '$app/paths';
	import {
		BookOpen,
		Calendar,
		CheckCircle2,
		ChevronRight,
		Clock,
		Crown,
		Headphones,
		Newspaper,
		Star
	} from '@lucide/svelte';
	import StreamingRubyText from '$components/ai/StreamingRubyText.svelte';
	import type { ReadingArticle } from '$types/contracts';
	import { getJlptBadgeStyle, resolveNewsImageSrc } from './reading-data';
	import { toggleArticleBookmark, type ReadingProgressView } from './reading-progress.svelte';

	interface Props {
		article: ReadingArticle;
		progress?: ReadingProgressView;
		variant?: 'default' | 'featured';
		lockedPro?: boolean;
		onLockedClick?: (article: ReadingArticle) => void;
	}

	let {
		article,
		progress,
		variant = 'default',
		lockedPro = false,
		onLockedClick
	}: Props = $props();

	const status = $derived(progress?.status ?? 'unread');
	const isBookmarked = $derived(Boolean(progress?.isBookmarked));
	const progressPct = $derived(progress?.progressPct ?? 0);
	const tierLabel = $derived(
		article.difficultyTier === 'easy' ? 'Duro Easy News' : 'Duro Hard News'
	);
	const imageSrc = $derived(resolveNewsImageSrc(base, article.imageUrl, article.slug));
	const imageAlt = $derived(article.imageAltVi ?? article.titleVi);

	async function handleBookmarkClick(event: MouseEvent) {
		event.preventDefault();
		event.stopPropagation();
		await toggleArticleBookmark(article.slug);
	}

	function handleArticleLinkClick(event: MouseEvent) {
		if (!lockedPro || !onLockedClick) return;
		event.preventDefault();
		onLockedClick(article);
	}
</script>

{#if variant === 'featured'}
	<!-- Lead Feature Story (Bài tiêu điểm đầu trang báo) -->
	<article
		class="group relative overflow-hidden rounded-2xl border border-brand-yellow/70 bg-bg-surface p-4 sm:p-6 shadow-[var(--shadow-card)] transition-all hover:border-brand-yellow hover:shadow-[var(--shadow-card-hover)]"
	>
		<div class="grid grid-cols-1 gap-5 lg:grid-cols-[1.15fr_1fr] lg:items-center">
			<!-- Khung ảnh báo chí 16:9 sắc nét -->
			<a
				href={resolve(`/reading/${article.slug}`)}
				onclick={handleArticleLinkClick}
				tabindex="-1"
				aria-hidden="true"
				class="block overflow-hidden rounded-xl border border-border-default bg-bg-subtle"
			>
				<div class="relative aspect-video w-full overflow-hidden bg-bg-subtle">
					<img
						src={imageSrc}
						alt={imageAlt}
						width="960"
						height="540"
						loading="eager"
						decoding="async"
						class="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.02]"
					/>
					<div class="pointer-events-none absolute top-3 left-3 flex flex-wrap items-center gap-1.5">
						<span
							class="inline-flex items-center gap-1 rounded-full bg-brand-yellow px-2.5 py-1 text-[11px] font-extrabold tracking-wide text-[#1C1917] shadow-xs"
						>
							<Newspaper class="h-3.5 w-3.5 text-[#1C1917]" strokeWidth={1.8} />
							BÀI TIÊU ĐIỂM
						</span>
						{#if lockedPro}
							<span
								class="inline-flex items-center gap-1 rounded-full bg-[#1C1917] px-2.5 py-1 text-[11px] font-extrabold tracking-wide text-[#F5B800] shadow-xs"
							>
								<Crown class="h-3 w-3" strokeWidth={2} />
								PRO
							</span>
						{/if}
					</div>
				</div>
				{#if article.imageCaptionVi}
					<p class="border-t border-border-default bg-bg-canvas px-3.5 py-2 text-xs text-text-secondary line-clamp-1">
						{article.imageCaptionVi}
					</p>
				{/if}
			</a>

			<!-- Cột biên tập tiêu điểm -->
			<div class="flex flex-col justify-between space-y-4">
				<div class="space-y-3">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<div class="flex flex-wrap items-center gap-2">
							<span
								class="inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold {article.difficultyTier ===
								'easy'
									? 'bg-[#FAF6EA] text-[#1C1917] border-[#D6CCB8]'
									: 'bg-bg-yellow-soft text-[#1C1917] border-brand-yellow'}"
							>
								{tierLabel}
							</span>

							<span
								class="inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold {getJlptBadgeStyle(
									article.jlptLevel
								)}"
							>
								JLPT {article.jlptLevel}
							</span>

							<span
								class="inline-flex items-center rounded-full border border-border-default bg-bg-subtle px-2.5 py-0.5 text-xs font-semibold text-text-primary"
							>
								{article.categoryVi}
							</span>
						</div>

						<div class="flex items-center gap-2">
							{#if status === 'completed'}
								<span
									class="inline-flex items-center gap-1 rounded-full border border-brand-yellow/60 bg-[#FEF9C3] px-2.5 py-0.5 text-xs font-semibold text-[#1C1917]"
								>
									<CheckCircle2 class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
									Đã hoàn thành
								</span>
							{:else if status === 'reading'}
								<span
									class="inline-flex items-center gap-1 rounded-full border border-brand-yellow bg-bg-yellow-soft px-2.5 py-0.5 text-xs font-semibold text-[#1C1917]"
								>
									<BookOpen class="h-3.5 w-3.5 text-[#1C1917]" strokeWidth={1.8} />
									Đang đọc · {progressPct}%
								</span>
							{/if}

							<button
								type="button"
								onclick={handleBookmarkClick}
								aria-label={isBookmarked ? 'Bỏ lưu bài đọc' : 'Lưu bài đọc yêu thích'}
								aria-pressed={isBookmarked}
								class="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border transition-colors {isBookmarked
									? 'border-brand-yellow bg-bg-yellow-soft text-[#1C1917]'
									: 'border-border-default bg-bg-canvas text-text-secondary hover:bg-bg-yellow-tint hover:text-[#1C1917]'}"
							>
								<Star
									class="h-4 w-4 {isBookmarked ? 'fill-[#F5B800] text-[#1C1917]' : ''}"
									strokeWidth={1.8}
								/>
							</button>
						</div>
					</div>

					<a
						href={resolve(`/reading/${article.slug}`)}
						onclick={handleArticleLinkClick}
						class="block rounded-lg focus-visible:outline-2 focus-visible:outline-brand-yellow"
					>
						<h2
							class="font-jp text-xl sm:text-2xl font-extrabold text-text-primary leading-[2.05] transition-colors group-hover:text-brand-yellow-text"
						>
							<StreamingRubyText text={article.titleRuby} class="jp-prose-ruby leading-[2.05]" />
						</h2>
						<p class="mt-1.5 text-base sm:text-lg font-bold text-text-primary">
							{article.titleVi}
						</p>
					</a>

					<p class="text-sm text-text-secondary leading-relaxed">
						{article.summaryVi}
					</p>
				</div>

				<div class="space-y-3 border-t border-border-default pt-3.5">
					{#if status !== 'unread'}
						<div class="h-1.5 w-full overflow-hidden rounded-full bg-bg-subtle" aria-hidden="true">
							<div
								class="h-full rounded-full bg-brand-yellow transition-all duration-300"
								style="width: {status === 'completed' ? 100 : Math.max(12, progressPct)}%"
							></div>
						</div>
					{/if}

					<div class="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
						<div class="flex flex-wrap items-center gap-3">
							<span class="inline-flex items-center gap-1 font-medium">
								<Clock class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
								{article.estimatedMinutes} phút đọc
							</span>
							<span class="inline-flex items-center gap-1 font-medium">
								<Headphones class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
								{article.sentences.length} câu Shadowing
							</span>
							<span class="inline-flex items-center gap-1">
								<Calendar class="h-3.5 w-3.5 text-text-muted" strokeWidth={1.8} />
								{article.publishedAt}
							</span>
						</div>

						<a
							href={resolve(`/reading/${article.slug}`)}
							onclick={handleArticleLinkClick}
							class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs sm:text-sm font-bold text-[#1C1917] transition-colors hover:bg-brand-yellow-hover"
						>
							{#if lockedPro}
								<Crown class="h-3.5 w-3.5 text-[#1C1917]" strokeWidth={1.8} />
								<span>Mở khóa đọc (Pro)</span>
							{:else}
								<span>
									{status === 'reading'
										? 'Đọc tiếp bài tiêu điểm'
										: status === 'completed'
											? 'Đọc lại bài tiêu điểm'
											: 'Đọc bài tiêu điểm'}
								</span>
								<ChevronRight class="h-4 w-4 text-[#1C1917]" strokeWidth={1.8} />
							{/if}
						</a>
					</div>
				</div>
			</div>
		</div>
	</article>
{:else}
	<!-- Standard Illustrated Newspaper Card -->
	<article
		class="group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-border-default bg-bg-surface p-4 sm:p-5 shadow-[var(--shadow-card)] transition-all hover:border-brand-yellow hover:shadow-[var(--shadow-card-hover)]"
	>
		<div>
			<!-- Thumbnail 16:9 bo góc tinh tế -->
			<a
				href={resolve(`/reading/${article.slug}`)}
				onclick={handleArticleLinkClick}
				tabindex="-1"
				aria-hidden="true"
				class="mb-3.5 block overflow-hidden rounded-xl border border-border-default bg-bg-subtle"
			>
				<div class="relative aspect-video w-full overflow-hidden bg-bg-subtle">
					<img
						src={imageSrc}
						alt={imageAlt}
						width="960"
						height="540"
						loading="lazy"
						decoding="async"
						class="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.025]"
					/>
					<span
						class="pointer-events-none absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 rounded-lg border border-border-strong bg-[#FFFDF7]/95 px-2.5 py-1 text-[11px] font-bold text-[#1C1917] shadow-2xs"
					>
						<Newspaper class="h-3 w-3 text-brand-yellow-text" strokeWidth={1.8} />
						{article.categoryVi}
					</span>
					{#if lockedPro}
						<span
							class="pointer-events-none absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-brand-yellow px-2.5 py-0.5 text-[10px] font-extrabold text-[#1C1917] shadow-xs"
						>
							<Crown class="h-3 w-3 text-[#1C1917]" strokeWidth={2} />
							PRO
						</span>
					{/if}
				</div>
			</a>

			<!-- Top Badges & Bookmark Button -->
			<div class="mb-2.5 flex flex-wrap items-center justify-between gap-2">
				<div class="flex flex-wrap items-center gap-1.5">
					<span
						class="inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold {article.difficultyTier ===
						'easy'
							? 'bg-[#FAF6EA] text-[#1C1917] border-[#D6CCB8]'
							: 'bg-bg-yellow-soft text-[#1C1917] border-brand-yellow'}"
					>
						{tierLabel}
					</span>

					<span
						class="inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold {getJlptBadgeStyle(
							article.jlptLevel
						)}"
					>
						JLPT {article.jlptLevel}
					</span>
				</div>

				<div class="flex items-center gap-1.5">
					{#if status === 'completed'}
						<span
							class="inline-flex items-center gap-1 rounded-full border border-brand-yellow/60 bg-[#FEF9C3] px-2.5 py-0.5 text-xs font-semibold text-[#1C1917]"
						>
							<CheckCircle2 class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
							Đã hoàn thành
						</span>
					{:else if status === 'reading'}
						<span
							class="inline-flex items-center gap-1 rounded-full border border-brand-yellow bg-bg-yellow-soft px-2.5 py-0.5 text-xs font-semibold text-[#1C1917]"
						>
							<BookOpen class="h-3.5 w-3.5 text-[#1C1917]" strokeWidth={1.8} />
							Đang đọc · {progressPct}%
						</span>
					{:else}
						<span
							class="inline-flex items-center rounded-full border border-border-default bg-bg-subtle px-2.5 py-0.5 text-xs font-medium text-text-secondary"
						>
							Chưa đọc
						</span>
					{/if}

					<button
						type="button"
						onclick={handleBookmarkClick}
						aria-label={isBookmarked ? 'Bỏ lưu bài đọc' : 'Lưu bài đọc yêu thích'}
						aria-pressed={isBookmarked}
						class="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border transition-colors {isBookmarked
							? 'border-brand-yellow bg-bg-yellow-soft text-[#1C1917]'
							: 'border-border-default bg-bg-canvas text-text-secondary hover:bg-bg-yellow-tint hover:text-[#1C1917]'}"
					>
						<Star
							class="h-4 w-4 {isBookmarked ? 'fill-[#F5B800] text-[#1C1917]' : ''}"
							strokeWidth={1.8}
						/>
					</button>
				</div>
			</div>

			<!-- Tiêu đề tiếng Nhật có Furigana line-height: 2.05 -->
			<a
				href={resolve(`/reading/${article.slug}`)}
				onclick={handleArticleLinkClick}
				class="block rounded-lg focus-visible:outline-2 focus-visible:outline-brand-yellow"
			>
				<h2
					class="font-jp text-lg sm:text-xl font-bold text-text-primary leading-[2.05] transition-colors group-hover:text-brand-yellow-text"
				>
					<StreamingRubyText text={article.titleRuby} class="jp-prose-ruby leading-[2.05]" />
				</h2>
				<p class="mt-1 text-base font-semibold text-text-primary">
					{article.titleVi}
				</p>
			</a>

			<p class="mt-2 text-sm text-text-secondary leading-relaxed line-clamp-2">
				{article.summaryVi}
			</p>
		</div>

		<!-- Thanh tiến độ mỏng & Footer metadata -->
		<div class="mt-4 space-y-3 border-t border-border-default pt-3.5">
			{#if status !== 'unread'}
				<div class="h-1.5 w-full overflow-hidden rounded-full bg-bg-subtle" aria-hidden="true">
					<div
						class="h-full rounded-full bg-brand-yellow transition-all duration-300"
						style="width: {status === 'completed' ? 100 : Math.max(12, progressPct)}%"
					></div>
				</div>
			{/if}

			<div class="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
				<div class="flex flex-wrap items-center gap-3">
					<span class="inline-flex items-center gap-1 font-medium">
						<Clock class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
						{article.estimatedMinutes} phút đọc
					</span>
					<span class="inline-flex items-center gap-1 font-medium">
						<Headphones class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
						{article.sentences.length} câu Shadowing
					</span>
					<span>{article.publishedAt}</span>
				</div>

				<a
					href={resolve(`/reading/${article.slug}`)}
					onclick={handleArticleLinkClick}
					class="inline-flex items-center gap-1 rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3 py-1.5 text-xs font-bold text-[#1C1917] transition-colors hover:bg-brand-yellow"
				>
					{#if lockedPro}
						<Crown class="h-3.5 w-3.5 text-[#1C1917]" strokeWidth={1.8} />
						<span>Mở khóa Pro</span>
					{:else}
						<span>
							{status === 'reading' ? 'Đọc tiếp' : status === 'completed' ? 'Đọc lại' : 'Đọc & Shadowing'}
						</span>
						<ChevronRight class="h-3.5 w-3.5 text-[#1C1917]" strokeWidth={1.8} />
					{/if}
				</a>
			</div>
		</div>
	</article>
{/if}
