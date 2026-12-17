<script lang="ts">
	import { resolve } from '$app/paths';
	import {
		Clock,
		Trophy,
		CheckCircle2,
		CircleX,
		Play,
		RotateCcw,
		ShieldCheck,
		Headphones,
		Columns2,
		FileText,
		Lock,
		Zap
	} from '@lucide/svelte';
	import type { JlptExam } from '$types/contracts';
	import {
		flattenExamQuestions,
		getJlptBadgeStyle,
		getJlptExamFormatInfo
	} from './jlpt-data';
	import type { ExamAttemptSummary } from './jlpt-attempt.svelte';

	interface Props {
		exam: JlptExam;
		summary?: ExamAttemptSummary;
		lockedPro?: boolean;
		onLockedClick?: (exam: JlptExam) => void;
	}

	let { exam, summary, lockedPro = false, onLockedClick }: Props = $props();

	const totalQuestions = $derived(flattenExamQuestions(exam).length);
	const formatInfo = $derived(getJlptExamFormatInfo(exam));
	const status = $derived(summary?.listingStatus ?? 'unstarted');
	const inProg = $derived(summary?.inProgressAttempt ?? null);
	const answeredInProg = $derived(
		inProg ? Object.keys(inProg.answersMap).length : 0
	);

	function formatRemainingMinSec(seconds: number): string {
		const m = Math.floor(seconds / 60);
		const s = seconds % 60;
		return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
	}
</script>

<article
	class="flex flex-col justify-between rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)] transition-all hover:border-brand-yellow hover:shadow-[var(--shadow-card-hover)]"
>
	<div class="space-y-3.5">
		<!-- Top Row: Exam Type, Level, Format Tier & Attempt Status -->
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex flex-wrap items-center gap-1.5">
				<span
					class="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold border {exam.examType ===
					'JFT_BASIC'
						? 'bg-bg-yellow-soft text-[#1C1917] border-brand-yellow'
						: getJlptBadgeStyle(exam.level)}"
				>
					{exam.examType === 'JFT_BASIC' ? 'JFT-Basic A2' : `JLPT ${exam.level}`}
				</span>

				<span
					class="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold border {formatInfo.tier ===
					'quick'
						? 'bg-bg-subtle text-text-secondary border-border-default'
						: 'bg-bg-yellow-tint text-text-on-yellow border-brand-yellow/60'}"
				>
					{#if formatInfo.tier === 'quick'}
						<Zap class="h-3 w-3 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					{/if}
					<span>{formatInfo.badgeLabelVi}</span>
				</span>

				{#if lockedPro}
					<span
						class="inline-flex items-center gap-1 rounded-full border border-brand-yellow bg-brand-yellow px-2 py-0.5 text-[10px] font-extrabold text-text-on-yellow"
					>
						<Lock class="h-2.5 w-2.5 text-text-on-yellow" strokeWidth={2.2} aria-hidden="true" />
						<span>PRO</span>
					</span>
				{/if}
			</div>

			<!-- Trạng thái: Chưa làm / Đang làm dở / Đã nộp — Đạt / Chưa đạt -->
			{#if status === 'in_progress' && inProg}
				<span
					class="inline-flex items-center gap-1 rounded-full bg-bg-yellow-soft px-2.5 py-0.5 text-xs font-bold text-text-on-yellow border border-brand-yellow"
				>
					<Clock class="h-3.5 w-3.5 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
					Đang làm dở · Còn {formatRemainingMinSec(inProg.remainingSeconds)}
				</span>
			{:else if status === 'passed'}
				<span
					class="inline-flex items-center gap-1 rounded-full border border-brand-yellow-hover bg-brand-yellow px-2.5 py-0.5 text-xs font-bold text-text-on-yellow"
				>
					<CheckCircle2 class="h-3.5 w-3.5 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
					Đã nộp — Đạt
				</span>
			{:else if status === 'failed'}
				<span
					class="inline-flex items-center gap-1 rounded-full bg-error-bg px-2.5 py-0.5 text-xs font-bold text-error-fg"
				>
					<CircleX class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					Đã nộp — Chưa đạt
				</span>
			{:else}
				<span
					class="inline-flex items-center rounded-full bg-bg-subtle px-2.5 py-0.5 text-xs font-medium text-text-secondary border border-border-default"
				>
					Chưa làm
				</span>
			{/if}
		</div>

		<!-- Exam Title -->
		<div>
			<h2 class="text-base sm:text-lg font-bold text-text-primary leading-snug">
				{exam.titleVi}
			</h2>
		</div>

		<!-- Skill Tags & Pass Criteria -->
		<div class="flex flex-wrap items-center gap-1.5 text-xs text-text-secondary">
			<span class="inline-flex items-center gap-1 rounded-lg bg-bg-canvas px-2 py-1 border border-border-default">
				<FileText class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				Từ vựng · Ngữ pháp
			</span>
			<span class="inline-flex items-center gap-1 rounded-lg bg-bg-canvas px-2 py-1 border border-border-default">
				<Columns2 class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				Split-pane Dokkai
			</span>
			<span class="inline-flex items-center gap-1 rounded-lg bg-bg-canvas px-2 py-1 border border-border-default">
				<Headphones class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				Audio Choukai
			</span>
		</div>

		<!-- Điểm chuẩn, Điểm liệt & Điểm cao nhất từ duroDb.jlptExamAttempts -->
		<div class="grid grid-cols-2 sm:grid-cols-3 gap-2 rounded-xl bg-bg-subtle p-3 border border-border-default text-xs">
			<div>
				<p class="text-text-secondary">Thời gian · Số câu</p>
				<p class="mt-0.5 font-bold text-text-primary">
					{exam.durationMinutes} phút · {totalQuestions} câu
				</p>
			</div>

			<div>
				<p class="text-text-secondary">Chuẩn đỗ · Điểm liệt</p>
				<p class="mt-0.5 font-bold text-text-primary inline-flex items-center gap-1">
					<ShieldCheck class="h-3.5 w-3.5 text-brand-yellow-text shrink-0" strokeWidth={1.8} aria-hidden="true" />
					<span>
						{exam.passTotalScore}/{exam.totalMaxScore}đ
						{#if exam.sections[0] && exam.sections[0].minPassScore > 0}
							(≥{exam.sections[0].minPassScore}đ/phần)
						{/if}
					</span>
				</p>
			</div>

			<div class="col-span-2 sm:col-span-1">
				<p class="text-text-secondary">Điểm cao nhất</p>
				{#if summary && summary.bestScore !== null}
					<p class="mt-0.5 font-bold text-text-primary inline-flex items-center gap-1">
						<Trophy class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						<span>{summary.bestScore} / {exam.totalMaxScore}đ</span>
					</p>
				{:else}
					<p class="mt-0.5 font-medium text-text-muted">Chưa có lượt nộp</p>
				{/if}
			</div>
		</div>
	</div>

	<!-- Footer Action Buttons -->
	<div class="mt-4 pt-3.5 border-t border-border-default flex flex-wrap items-center justify-between gap-2">
		{#if lockedPro}
			<span class="text-xs text-text-secondary">Thuộc kho đề mở rộng Duro Pro</span>
			<button
				type="button"
				onclick={() => onLockedClick?.(exam)}
				class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-brand-yellow bg-bg-yellow-soft px-4 py-2 text-xs sm:text-sm font-bold text-text-on-yellow hover:bg-brand-yellow transition-colors"
			>
				<Lock class="h-3.5 w-3.5 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
				<span>Mở khóa đề Pro</span>
			</button>
		{:else if status === 'in_progress' && inProg}
			<span class="text-xs font-medium text-text-secondary">
				Đã lưu tự động: <strong class="text-text-primary">{answeredInProg}/{totalQuestions} câu</strong>
			</span>
			<a
				href={resolve(`/jlpt/${exam.id}`)}
				class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs sm:text-sm font-bold text-text-on-yellow hover:bg-brand-yellow-hover transition-colors"
			>
				<Play class="h-3.5 w-3.5 fill-current text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
				<span>Tiếp tục làm bài</span>
			</a>
		{:else if status === 'passed' || status === 'failed'}
			<a
				href={resolve(`/jlpt/${exam.id}?mode=retake`)}
				class="inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-canvas px-3 py-2 text-xs font-semibold text-text-primary hover:bg-bg-subtle transition-colors"
			>
				<RotateCcw class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				<span>Thi lại đề mới</span>
			</a>
			<a
				href={resolve(`/jlpt/${exam.id}?mode=review`)}
				class="inline-flex items-center gap-1.5 rounded-xl bg-bg-yellow-soft border border-brand-yellow px-3.5 py-2 text-xs sm:text-sm font-bold text-text-on-yellow hover:bg-brand-yellow transition-colors"
			>
				<span>Xem kết quả & giải thích</span>
			</a>
		{:else}
			<span class="text-xs text-text-secondary">Auto-save offline chống mất bài</span>
			<a
				href={resolve(`/jlpt/${exam.id}`)}
				class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs sm:text-sm font-bold text-text-on-yellow hover:bg-brand-yellow-hover transition-colors"
			>
				<Play class="h-3.5 w-3.5 fill-current text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
				<span>Vào phòng thi CBT</span>
			</a>
		{/if}
	</div>
</article>
