<script lang="ts">
	import { resolve } from '$app/paths';
	import { Clock, Star, CheckCircle2, BookOpen, ChevronRight, Headphones } from '@lucide/svelte';
	import StreamingRubyText from '$components/ai/StreamingRubyText.svelte';
	import type { ReadingArticle } from '$types/contracts';
	import { getJlptBadgeStyle } from './reading-data';
	import { toggleArticleBookmark, type ReadingProgressView } from './reading-progress.svelte';

	interface Props {
		article: ReadingArticle;
		progress?: ReadingProgressView;
	}

	let { article, progress }: Props = $props();

	const status = $derived(progress?.status ?? 'unread');
	const isBookmarked = $derived(Boolean(progress?.isBookmarked));
	const progressPct = $derived(progress?.progressPct ?? 0);
	const tierLabel = $derived(
		article.difficultyTier === 'easy' ? 'Duro Easy News' : 'Duro Hard News'
	);

	async function handleBookmarkClick(event: MouseEvent) {
		event.preventDefault();
		event.stopPropagation();
		await toggleArticleBookmark(article.slug);
	}
</script>

<article
	class="group relative flex flex-col justify-between rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)] transition-all hover:border-brand-yellow hover:shadow-[var(--shadow-card-hover)]"
>
	<div>
		<!-- Top Badges & Bookmark Button -->
		<div class="flex flex-wrap items-center justify-between gap-2 mb-3">
			<div class="flex flex-wrap items-center gap-2">
				<span
					class="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold border {article.difficultyTier ===
					'easy'
						? 'bg-[#DCFCE7] text-[#166534] border-[#BBF7D0]'
						: 'bg-bg-yellow-soft text-[#1C1917] border-brand-yellow'}"
				>
					{tierLabel}
				</span>

				<span
					class="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold border {getJlptBadgeStyle(
						article.jlptLevel
					)}"
				>
					JLPT {article.jlptLevel}
				</span>

				<span class="text-xs font-medium text-text-secondary">
					{article.categoryVi}
				</span>
			</div>

			<div class="flex items-center gap-2">
				<!-- Trạng thái từ duroDb.readingProgress -->
				{#if status === 'completed'}
					<span
						class="inline-flex items-center gap-1 rounded-full bg-success-bg px-2.5 py-0.5 text-xs font-semibold text-success-fg"
					>
						<CheckCircle2 class="h-3.5 w-3.5" />
						Đã hoàn thành
					</span>
				{:else if status === 'reading'}
					<span
						class="inline-flex items-center gap-1 rounded-full bg-bg-yellow-soft px-2.5 py-0.5 text-xs font-semibold text-[#1C1917] border border-brand-yellow"
					>
						<BookOpen class="h-3.5 w-3.5 text-[#1C1917]" />
						Đang đọc · {progressPct}%
					</span>
				{:else}
					<span
						class="inline-flex items-center rounded-full bg-bg-subtle px-2.5 py-0.5 text-xs font-medium text-text-secondary border border-border-default"
					>
						Chưa đọc
					</span>
				{/if}

				<button
					type="button"
					onclick={handleBookmarkClick}
					aria-label={isBookmarked ? 'Bỏ lưu bài đọc' : 'Lưu bài đọc yêu thích'}
					aria-pressed={isBookmarked}
					class="inline-flex h-8 w-8 items-center justify-center rounded-xl border transition-colors cursor-pointer {isBookmarked
						? 'bg-bg-yellow-soft border-brand-yellow text-[#1C1917]'
						: 'bg-bg-canvas border-border-default text-text-secondary hover:bg-bg-yellow-tint hover:text-[#1C1917]'}"
				>
					<Star class="h-4 w-4 {isBookmarked ? 'fill-[#F5B800] text-[#1C1917]' : ''}" />
				</button>
			</div>
		</div>

		<!-- Tiêu đề tiếng Nhật có Furigana line-height: 2.05 -->
		<a
			href={resolve(`/reading/${article.slug}`)}
			class="block focus-visible:outline-2 focus-visible:outline-brand-yellow rounded-lg"
		>
			<h2
				class="font-jp text-lg sm:text-xl font-bold text-text-primary leading-[2.05] group-hover:text-brand-yellow-active transition-colors"
			>
				<StreamingRubyText text={article.titleRuby} class="jp-prose-ruby leading-[2.05]" />
			</h2>
			<p class="mt-1.5 text-base font-semibold text-text-primary">
				{article.titleVi}
			</p>
		</a>

		<p class="mt-2 text-sm text-text-secondary leading-relaxed line-clamp-2">
			{article.summaryVi}
		</p>
	</div>

	<!-- Thanh tiến độ mỏng & Footer metadata -->
	<div class="mt-4 pt-3.5 border-t border-border-default space-y-3">
		{#if status !== 'unread'}
			<div class="h-1.5 w-full overflow-hidden rounded-full bg-bg-subtle" aria-hidden="true">
				<div
					class="h-full rounded-full transition-all duration-300 {status === 'completed'
						? 'bg-success-fg'
						: 'bg-brand-yellow'}"
					style="width: {status === 'completed' ? 100 : Math.max(12, progressPct)}%"
				></div>
			</div>
		{/if}

		<div class="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
			<div class="flex flex-wrap items-center gap-3">
				<span class="inline-flex items-center gap-1 font-medium">
					<Clock class="h-3.5 w-3.5 text-brand-yellow-active" />
					{article.estimatedMinutes} phút đọc
				</span>
				<span class="inline-flex items-center gap-1 font-medium">
					<Headphones class="h-3.5 w-3.5 text-brand-yellow-active" />
					{article.sentences.length} câu Shadowing
				</span>
				<span>{article.publishedAt}</span>
			</div>

			<a
				href={resolve(`/reading/${article.slug}`)}
				class="inline-flex items-center gap-1 rounded-xl bg-bg-yellow-soft px-3 py-1.5 text-xs font-bold text-[#1C1917] border border-brand-yellow transition-colors hover:bg-brand-yellow"
			>
				<span>{status === 'reading' ? 'Đọc tiếp' : status === 'completed' ? 'Đọc lại' : 'Đọc & Shadowing'}</span>
				<ChevronRight class="h-3.5 w-3.5 text-[#1C1917]" />
			</a>
		</div>
	</div>
</article>
