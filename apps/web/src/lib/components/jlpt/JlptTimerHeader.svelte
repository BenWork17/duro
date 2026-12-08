<script lang="ts">
	import { resolve } from '$app/paths';
	import {
		ArrowLeft,
		Flag,
		Pause,
		Play,
		Timer,
		Save,
		ListChecks,
		Send
	} from '@lucide/svelte';
	import type { JlptExam } from '$types/contracts';
	import { getJlptBadgeStyle } from './jlpt-data';

	interface Props {
		exam: JlptExam;
		activeSectionIndex: number;
		remainingSeconds: number;
		isPaused: boolean;
		answeredCount: number;
		totalQuestions: number;
		flaggedCount: number;
		lastSavedLabel: string;
		isPaletteOpenMobile: boolean;
		onSelectSection: (sectionIdx: number) => void;
		onTogglePause: () => void;
		onTogglePaletteMobile: () => void;
		onRequestSubmit: () => void;
	}

	let {
		exam,
		activeSectionIndex,
		remainingSeconds,
		isPaused,
		answeredCount,
		totalQuestions,
		flaggedCount,
		lastSavedLabel,
		isPaletteOpenMobile,
		onSelectSection,
		onTogglePause,
		onTogglePaletteMobile,
		onRequestSubmit
	}: Props = $props();

	const formattedClock = $derived.by(() => {
		const safe = Math.max(0, remainingSeconds);
		const mins = Math.floor(safe / 60);
		const secs = safe % 60;
		return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
	});

	const isUrgent = $derived(remainingSeconds > 0 && remainingSeconds <= 300);
	const isCritical = $derived(remainingSeconds <= 60);
</script>

<header
	class="sticky top-2 z-20 rounded-2xl border border-border-strong bg-bg-surface/95 backdrop-blur-md p-3.5 sm:p-4 shadow-[var(--shadow-card)] space-y-3"
>
	<div class="flex flex-wrap items-center justify-between gap-3">
		<!-- Left: Exit & Exam Title -->
		<div class="flex items-center gap-2.5 min-w-0">
			<a
				href={resolve('/jlpt')}
				aria-label="Thoát (Đã lưu) — Quay về danh sách đề thi"
				title="Tạm thoát về danh sách đề (đã Auto-save)"
				class="inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-canvas px-3 py-1.5 text-xs font-semibold text-text-primary hover:bg-bg-yellow-tint shrink-0"
			>
				<ArrowLeft class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				<span class="hidden sm:inline">Thoát (Đã lưu)</span>
			</a>

			<span
				class="shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold border {exam.examType ===
				'JFT_BASIC'
					? 'bg-bg-yellow-soft text-text-on-yellow border-brand-yellow'
					: getJlptBadgeStyle(exam.level)}"
			>
				{exam.examType === 'JFT_BASIC' ? 'JFT-Basic A2' : `JLPT ${exam.level}`}
			</span>

			<h1 class="truncate text-sm sm:text-base font-bold text-text-primary">
				{exam.titleVi}
			</h1>
		</div>

		<!-- Right: Countdown Timer, Pause, Auto-save badge & Submit -->
		<div class="flex flex-wrap items-center gap-2">
			<span
				class="hidden xl:inline-flex items-center gap-1 rounded-full bg-bg-subtle px-2.5 py-1 text-[11px] font-semibold text-text-secondary border border-border-default"
			>
				<Save class="h-3 w-3 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				{lastSavedLabel}
			</span>

			<!-- Đồng hồ đếm ngược -->
			<div
				aria-live="off"
				class="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-sm sm:text-base font-bold {isCritical
					? 'bg-error-bg border-error-fg text-error-fg'
					: isUrgent
						? 'bg-bg-yellow-soft border-brand-yellow text-text-on-yellow'
						: 'bg-bg-subtle border-border-default text-text-primary'}"
			>
				<Timer class="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
				<span>{formattedClock}</span>
			</div>

			<!-- Nút Tạm dừng / Tiếp tục -->
			<button
				type="button"
				onclick={onTogglePause}
				aria-pressed={isPaused}
				class="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs sm:text-sm font-bold transition-colors cursor-pointer {isPaused
					? 'bg-bg-yellow-soft border-brand-yellow text-text-on-yellow'
					: 'bg-bg-canvas border-border-default text-text-primary hover:bg-bg-subtle'}"
			>
				{#if isPaused}
					<Play class="h-3.5 w-3.5 fill-current text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
					<span>Tiếp tục</span>
				{:else}
					<Pause class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					<span>Tạm dừng</span>
				{/if}
			</button>

			<!-- Mở Question Palette trên màn hình nhỏ -->
			<button
				type="button"
				onclick={onTogglePaletteMobile}
				aria-expanded={isPaletteOpenMobile}
				class="xl:hidden inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-canvas px-3 py-1.5 text-xs font-bold text-text-primary hover:bg-bg-yellow-tint cursor-pointer"
			>
				<ListChecks class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				<span>Bảng câu ({answeredCount}/{totalQuestions})</span>
			</button>

			<!-- Nút Nộp bài -->
			<button
				type="button"
				onclick={onRequestSubmit}
				class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-3.5 py-1.5 text-xs sm:text-sm font-bold text-text-on-yellow hover:bg-brand-yellow-hover transition-colors cursor-pointer"
			>
				<Send class="h-3.5 w-3.5 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
				<span>Nộp bài ({answeredCount}/{totalQuestions})</span>
			</button>
		</div>
	</div>

	<!-- Hàng 2: Tabs chuyển nhanh giữa các phần thi -->
	<div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border-default">
		<div role="tablist" aria-label="Các phần của đề thi" class="flex flex-wrap items-center gap-1.5">
			{#each exam.sections as sec, idx (sec.id)}
				{@const isCurrentSec = activeSectionIndex === idx}
				<button
					type="button"
					role="tab"
					aria-selected={isCurrentSec}
					onclick={() => onSelectSection(idx)}
					class="rounded-xl px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer {isCurrentSec
						? 'bg-bg-yellow-soft border border-brand-yellow text-text-on-yellow'
						: 'bg-bg-canvas border border-border-default text-text-secondary hover:text-text-primary hover:bg-bg-subtle'}"
				>
					{sec.titleVi}
				</button>
			{/each}
		</div>

		<div class="flex items-center gap-3 text-xs text-text-secondary">
			<span>Đã chọn: <strong class="text-text-primary">{answeredCount}/{totalQuestions}</strong></span>
			{#if flaggedCount > 0}
				<span class="inline-flex items-center gap-1 rounded-full border border-brand-yellow bg-bg-yellow-soft px-2.5 py-0.5 font-semibold text-text-on-yellow">
					<Flag class="h-3 w-3 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					<span>Xem lại: {flaggedCount}</span>
				</span>
			{/if}
		</div>
	</div>
</header>
