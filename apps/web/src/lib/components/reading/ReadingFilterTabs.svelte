<script lang="ts">
	import { Star, Filter, CheckCircle2, BookOpen, Clock } from '@lucide/svelte';
	import type { ReadingProgressStatus } from './reading-progress.svelte';

	export type ReadingTierTab = 'all' | 'easy' | 'hard' | 'saved';
	export type ReadingLevelFilter = 'ALL' | 'N5' | 'N4' | 'N3' | 'N2' | 'N1';
	export type ReadingStatusFilter = 'all' | ReadingProgressStatus;

	interface Props {
		activeTab: ReadingTierTab;
		selectedLevel: ReadingLevelFilter;
		selectedStatus: ReadingStatusFilter;
		counts: {
			all: number;
			easy: number;
			hard: number;
			saved: number;
			unread: number;
			reading: number;
			completed: number;
		};
		onTabChange: (tab: ReadingTierTab) => void;
		onLevelChange: (level: ReadingLevelFilter) => void;
		onStatusChange: (status: ReadingStatusFilter) => void;
	}

	let {
		activeTab,
		selectedLevel,
		selectedStatus,
		counts,
		onTabChange,
		onLevelChange,
		onStatusChange
	}: Props = $props();

	const mainTabs: Array<{ id: ReadingTierTab; label: string; countKey: 'all' | 'easy' | 'hard' | 'saved' }> = [
		{ id: 'all', label: 'Tất cả', countKey: 'all' },
		{ id: 'easy', label: 'Dễ (N5–N4)', countKey: 'easy' },
		{ id: 'hard', label: 'Khó (N3–N1)', countKey: 'hard' },
		{ id: 'saved', label: 'Đã lưu', countKey: 'saved' }
	];

	const levelChips: ReadingLevelFilter[] = ['ALL', 'N5', 'N4', 'N3', 'N2', 'N1'];

	const statusChips: Array<{ id: ReadingStatusFilter; label: string }> = [
		{ id: 'all', label: 'Mọi trạng thái' },
		{ id: 'unread', label: 'Chưa đọc' },
		{ id: 'reading', label: 'Đang đọc' },
		{ id: 'completed', label: 'Đã hoàn thành' }
	];
</script>

<section
	aria-label="Bộ lọc bài đọc tiếng Nhật phân cấp"
	class="rounded-2xl border border-border-default bg-bg-surface p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-4"
>
	<!-- Hàng 1: 4 Tab chính: Tất cả | Dễ (N5–N4) | Khó (N3–N1) | Đã lưu -->
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div role="tablist" aria-label="Phân cấp bài báo" class="flex flex-wrap items-center gap-2">
			{#each mainTabs as tab (tab.id)}
				{@const isActive = activeTab === tab.id}
				<button
					type="button"
					role="tab"
					aria-selected={isActive}
					onclick={() => onTabChange(tab.id)}
					class="inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-brand-yellow {isActive
						? 'bg-brand-yellow text-[#1C1917] shadow-xs border border-brand-yellow'
						: 'bg-bg-subtle text-text-primary border border-border-default hover:bg-bg-yellow-tint hover:text-[#1C1917]'}"
				>
					{#if tab.id === 'saved'}
						<Star class="h-4 w-4 shrink-0 {isActive ? 'fill-[#1C1917] text-[#1C1917]' : 'text-brand-yellow-text'}" strokeWidth={1.8} />
					{/if}
					<span>{tab.label}</span>
					<span
						class="rounded-full px-2 py-0.5 text-xs font-bold {isActive
							? 'bg-[#FFFDF7] text-[#1C1917]'
							: 'bg-bg-surface text-text-secondary border border-border-default'}"
					>
						{counts[tab.countKey]}
					</span>
				</button>
			{/each}
		</div>

		<!-- Thống kê tiến độ đọc nhanh -->
		<div class="flex flex-wrap items-center gap-2 text-xs font-medium text-text-secondary">
			<span class="inline-flex items-center gap-1 rounded-full bg-bg-subtle px-2.5 py-1 border border-border-default">
				<Clock class="h-3.5 w-3.5 text-text-secondary" strokeWidth={1.8} />
				Chưa đọc: <strong class="text-text-primary">{counts.unread}</strong>
			</span>
			<span class="inline-flex items-center gap-1 rounded-full bg-bg-yellow-soft px-2.5 py-1 border border-brand-yellow text-[#1C1917]">
				<BookOpen class="h-3.5 w-3.5 text-[#1C1917]" strokeWidth={1.8} />
				Đang đọc: <strong class="text-[#1C1917]">{counts.reading}</strong>
			</span>
			<span class="inline-flex items-center gap-1 rounded-full bg-[#FEF9C3] px-2.5 py-1 border border-brand-yellow/60 text-[#1C1917]">
				<CheckCircle2 class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
				Đã hoàn thành: <strong>{counts.completed}</strong>
			</span>
		</div>
	</div>

	<!-- Hàng 2: Lọc chi tiết theo cấp độ JLPT & Trạng thái -->
	<div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-3 border-t border-border-default">
		<div class="flex flex-wrap items-center gap-1.5">
			<span class="inline-flex items-center gap-1 text-xs font-semibold text-text-secondary mr-1">
				<Filter class="h-3.5 w-3.5" strokeWidth={1.8} />
				JLPT:
			</span>
			{#each levelChips as lvl (lvl)}
				{@const activeLvl = selectedLevel === lvl}
				<button
					type="button"
					onclick={() => onLevelChange(lvl)}
					class="rounded-full px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer {activeLvl
						? 'bg-bg-yellow-soft text-[#1C1917] border border-brand-yellow'
						: 'bg-bg-canvas text-text-secondary border border-border-default hover:bg-bg-subtle hover:text-text-primary'}"
				>
					{lvl === 'ALL' ? 'Tất cả cấp' : lvl}
				</button>
			{/each}
		</div>

		<div class="flex flex-wrap items-center gap-1.5">
			<span class="text-xs font-semibold text-text-secondary mr-1">Trạng thái:</span>
			{#each statusChips as st (st.id)}
				{@const activeSt = selectedStatus === st.id}
				<button
					type="button"
					onclick={() => onStatusChange(st.id)}
					class="rounded-full px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer {activeSt
						? 'bg-bg-yellow-soft text-[#1C1917] border border-brand-yellow'
						: 'bg-bg-canvas text-text-secondary border border-border-default hover:bg-bg-subtle hover:text-text-primary'}"
				>
					{st.label}
				</button>
			{/each}
		</div>
	</div>
</section>
