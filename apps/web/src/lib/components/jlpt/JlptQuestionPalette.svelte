<script lang="ts">
	import { Flag, CheckCircle2, Send } from '@lucide/svelte';
	import type { JlptExam } from '$types/contracts';

	type PaletteFilter = 'all' | 'unanswered' | 'flagged';

	interface Props {
		exam: JlptExam;
		currentQuestionId: string;
		answersMap: Record<string, string>;
		flaggedIds: string[];
		onJumpToQuestion: (questionId: string) => void;
		onRequestSubmit: () => void;
	}

	let {
		exam,
		currentQuestionId,
		answersMap,
		flaggedIds,
		onJumpToQuestion,
		onRequestSubmit
	}: Props = $props();

	let filterMode = $state<PaletteFilter>('all');

	const flaggedSet = $derived(new Set(flaggedIds));
	const totalQuestions = $derived(
		exam.sections.reduce((acc, s) => acc + s.questions.length, 0)
	);
	const answeredCount = $derived(Object.keys(answersMap).length);
	const unansweredCount = $derived(Math.max(0, totalQuestions - answeredCount));
</script>

<aside
	aria-label="Bảng nhảy câu hỏi Question Palette"
	class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)] space-y-4"
>
	<div class="flex items-center justify-between gap-2">
		<h2 class="text-sm font-bold text-text-primary">Question Palette</h2>
		<span class="text-xs font-semibold text-text-secondary">
			{answeredCount}/{totalQuestions} đã làm
		</span>
	</div>

	<!-- Bộ lọc nhanh: Tất cả | Chưa làm | Xem lại -->
	<div class="flex flex-wrap items-center gap-1.5">
		<button
			type="button"
			onclick={() => (filterMode = 'all')}
			class="rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer {filterMode ===
			'all'
				? 'bg-bg-yellow-soft border border-brand-yellow text-text-on-yellow'
				: 'bg-bg-subtle text-text-secondary hover:text-text-primary'}"
		>
			Tất cả ({totalQuestions})
		</button>
		<button
			type="button"
			onclick={() => (filterMode = 'unanswered')}
			class="rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer {filterMode ===
			'unanswered'
				? 'bg-bg-yellow-soft border border-brand-yellow text-text-on-yellow'
				: 'bg-bg-subtle text-text-secondary hover:text-text-primary'}"
		>
			Chưa làm ({unansweredCount})
		</button>
		<button
			type="button"
			onclick={() => (filterMode = 'flagged')}
			class="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer {filterMode ===
			'flagged'
				? 'bg-bg-yellow-soft border border-brand-yellow text-text-on-yellow'
				: 'bg-bg-subtle text-text-secondary hover:text-text-primary'}"
		>
			<Flag class="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
			<span>Xem lại ({flaggedIds.length})</span>
		</button>
	</div>

	<!-- Danh sách ô câu hỏi chia theo từng Phần -->
	<div class="space-y-3.5">
		{#each exam.sections as section (section.id)}
			{@const visibleQuestions = section.questions.filter((q) => {
				if (filterMode === 'unanswered') return !answersMap[q.id];
				if (filterMode === 'flagged') return flaggedSet.has(q.id);
				return true;
			})}

			{#if visibleQuestions.length > 0}
				<div class="space-y-2">
					<div class="flex items-center justify-between text-xs">
						<span class="font-semibold text-text-secondary truncate">{section.titleVi}</span>
						{#if section.minPassScore > 0}
							<span class="shrink-0 text-[11px] text-text-muted">
								Liệt &lt;{section.minPassScore}đ
							</span>
						{/if}
					</div>

					<div class="grid grid-cols-5 gap-1.5">
						{#each visibleQuestions as q (q.id)}
							{@const isCurrent = q.id === currentQuestionId}
							{@const pickedOption = answersMap[q.id]}
							{@const isFlagged = flaggedSet.has(q.id)}

							<button
								type="button"
								onclick={() => onJumpToQuestion(q.id)}
								aria-current={isCurrent ? 'step' : undefined}
								class="relative flex h-10 flex-col items-center justify-center rounded-xl border text-xs font-bold transition-all cursor-pointer {isCurrent
									? 'ring-2 ring-brand-yellow bg-brand-yellow text-text-on-yellow border-brand-yellow'
									: pickedOption
										? 'bg-bg-yellow-soft border-brand-yellow text-text-on-yellow hover:bg-brand-yellow/60'
										: 'bg-bg-canvas border-border-default text-text-primary hover:bg-bg-subtle'}"
							>
								<span>{q.number}</span>
								{#if pickedOption}
									<span class="text-[10px] leading-none text-text-on-yellow opacity-85">{pickedOption}</span>
								{/if}
								{#if isFlagged}
									<span
										title="Đã cắm cờ Xem lại"
										aria-hidden="true"
										class="absolute -top-1 -right-1 inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-bg-yellow-tint border border-brand-yellow-hover text-text-on-yellow"
									>
										<Flag class="h-2 w-2" strokeWidth={1.8} aria-hidden="true" />
									</span>
								{/if}
								<span class="sr-only"
									> — Nhảy tới Câu {q.number}{pickedOption
										? `, đã chọn ${pickedOption}`
										: ', chưa chọn'}{isFlagged ? ', đang cắm cờ xem lại' : ''}</span
								>
							</button>
						{/each}
					</div>
				</div>
			{/if}
		{/each}
	</div>

	<!-- Chú giải trạng thái -->
	<div class="grid grid-cols-2 gap-2 pt-3 border-t border-border-default text-[11px] text-text-secondary">
		<span class="inline-flex items-center gap-1.5">
			<span class="h-3 w-3 rounded bg-brand-yellow border border-brand-yellow"></span>
			Đang làm
		</span>
		<span class="inline-flex items-center gap-1.5">
			<span class="h-3 w-3 rounded bg-bg-yellow-soft border border-brand-yellow"></span>
			Đã chọn đáp án
		</span>
		<span class="inline-flex items-center gap-1.5">
			<span class="h-3 w-3 rounded bg-bg-canvas border border-border-default"></span>
			Chưa chọn
		</span>
		<span class="inline-flex items-center gap-1.5">
			<span class="h-3 w-3 rounded bg-bg-yellow-tint border border-brand-yellow-hover"></span>
			Cắm cờ Xem lại
		</span>
	</div>

	<button
		type="button"
		onclick={onRequestSubmit}
		class="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-brand-yellow px-4 py-2.5 text-sm font-bold text-text-on-yellow hover:bg-brand-yellow-hover transition-colors cursor-pointer"
	>
		{#if unansweredCount === 0}
			<CheckCircle2 class="h-4 w-4 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
			<span>Hoàn tất & Nộp bài ngay</span>
		{:else}
			<Send class="h-4 w-4 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
			<span>Nộp bài chấm điểm</span>
		{/if}
	</button>
</aside>
