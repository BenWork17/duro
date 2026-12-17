<script lang="ts">
	import {
		Columns2,
		Flag,
		ChevronLeft,
		ChevronRight,
		CheckCircle2
	} from '@lucide/svelte';
	import StreamingRubyText from '$components/ai/StreamingRubyText.svelte';
	import type { JlptQuestion } from '$types/contracts';
	import { getSkillTypeLabelVi } from './jlpt-data';

	interface Props {
		question: JlptQuestion;
		selectedOptionId?: string;
		isFlagged: boolean;
		canGoPrev: boolean;
		canGoNext: boolean;
		isSubmitting?: boolean;
		onSelectOption: (optionId: string) => void;
		onToggleFlag: () => void;
		onPrev: () => void;
		onNext: () => void;
		onRequestSubmit?: () => void;
	}

	let {
		question,
		selectedOptionId,
		isFlagged,
		canGoPrev,
		canGoNext,
		isSubmitting = false,
		onSelectOption,
		onToggleFlag,
		onPrev,
		onNext,
		onRequestSubmit
	}: Props = $props();

	let fontSizeMode = $state<'normal' | 'large'>('normal');

	const passageParagraphs = $derived(
		(question.passageRuby ?? '')
			.split('\n')
			.map((line) => line.trim())
			.filter(Boolean)
	);
</script>

<div
	aria-label="Khung đọc hiểu Split-pane 2 cột Dokkai"
	class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start"
>
	<!-- CỘT TRÁI (7/12): Đoạn văn Đọc hiểu Dokkai dài, cuộn độc lập, line-height: 2.05 -->
	<section
		aria-label="Văn bản bài đọc hiểu Dokkai"
		class="lg:col-span-7 rounded-2xl border border-border-default bg-bg-canvas p-5 sm:p-6 shadow-[var(--shadow-card)] lg:max-h-[calc(100vh-210px)] lg:overflow-y-auto space-y-4"
	>
		<div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border-default">
			<div class="inline-flex items-center gap-2">
				<span
					class="inline-flex items-center gap-1.5 rounded-full bg-bg-yellow-soft px-3 py-1 text-xs font-bold text-text-on-yellow border border-brand-yellow"
				>
					<Columns2 class="h-3.5 w-3.5 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
					Split-pane Dokkai · Cuộn độc lập
				</span>
			</div>

			<div class="inline-flex items-center rounded-lg border border-border-default bg-bg-surface p-0.5" role="group" aria-label="Cỡ chữ bài đọc">
				<button
					type="button"
					onclick={() => (fontSizeMode = 'normal')}
					aria-pressed={fontSizeMode === 'normal'}
					class="rounded-md px-2.5 py-1 text-xs font-bold cursor-pointer {fontSizeMode === 'normal'
						? 'bg-brand-yellow text-text-on-yellow'
						: 'text-text-secondary hover:text-text-primary'}"
				>
					A
				</button>
				<button
					type="button"
					onclick={() => (fontSizeMode = 'large')}
					aria-pressed={fontSizeMode === 'large'}
					class="rounded-md px-2.5 py-1 text-xs font-bold cursor-pointer {fontSizeMode === 'large'
						? 'bg-brand-yellow text-text-on-yellow'
						: 'text-text-secondary hover:text-text-primary'}"
				>
					A+
				</button>
			</div>
		</div>

		<div class="space-y-4">
			{#each passageParagraphs as para, pIdx (pIdx)}
				<p
					class="jp-prose-ruby font-jp leading-[2.05] text-text-primary {fontSizeMode === 'large'
						? 'text-[19px] sm:text-[21px]'
						: 'text-[17px] sm:text-[18px]'}"
				>
					<StreamingRubyText text={para} class="jp-prose-ruby leading-[2.05]" />
				</p>
			{/each}
		</div>
	</section>

	<!-- CỘT PHẢI (5/12): Câu hỏi & 4 Đáp án CBT cuộn độc lập -->
	<section
		aria-label="Câu hỏi và lựa chọn đáp án Dokkai"
		class="lg:col-span-5 rounded-2xl border border-border-default bg-bg-surface p-5 sm:p-6 shadow-[var(--shadow-card)] lg:max-h-[calc(100vh-210px)] lg:overflow-y-auto space-y-5"
	>
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex flex-wrap items-center gap-2">
				<span class="rounded-xl bg-brand-yellow px-3 py-1 text-xs font-bold text-text-on-yellow">
					Câu {question.number}
				</span>
				<span class="text-xs font-semibold text-text-secondary">
					{getSkillTypeLabelVi(question.skillType)}
				</span>
			</div>

			<button
				type="button"
				onclick={onToggleFlag}
				aria-pressed={isFlagged}
				class="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer {isFlagged
					? 'bg-bg-yellow-soft border-brand-yellow text-text-on-yellow'
					: 'bg-bg-canvas border-border-default text-text-secondary hover:text-text-primary'}"
			>
				<Flag class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				<span>{isFlagged ? 'Đã cắm cờ Xem lại' : 'Xem lại'}</span>
			</button>
		</div>

		<!-- Nội dung câu hỏi -->
		<div class="rounded-xl bg-bg-subtle/70 p-3.5 border border-border-default">
			<p class="jp-prose-ruby font-jp text-base sm:text-[17px] font-bold text-text-primary leading-[2.05]">
				<StreamingRubyText text={question.promptRuby} class="jp-prose-ruby leading-[2.05]" />
			</p>
		</div>

		<!-- 4 Đáp án A/B/C/D -->
		<div role="radiogroup" aria-label="Các đáp án Câu {question.number}" class="space-y-2.5">
			{#each question.options as opt (opt.id)}
				{@const isSelected = selectedOptionId === opt.id}
				<button
					type="button"
					role="radio"
					aria-checked={isSelected}
					onclick={() => onSelectOption(opt.id)}
					class="w-full flex items-start gap-3 rounded-xl border p-3.5 text-left transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-brand-yellow {isSelected
						? 'bg-bg-yellow-soft border-brand-yellow text-text-on-yellow shadow-xs'
						: 'bg-bg-canvas border-border-default text-text-primary hover:border-border-strong hover:bg-bg-subtle'}"
				>
					<span
						class="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border text-xs font-bold {isSelected
							? 'bg-brand-yellow border-brand-yellow text-text-on-yellow'
							: 'bg-bg-surface border-border-default text-text-secondary'}"
					>
						{opt.id}
					</span>
					<span class="jp-prose-ruby font-jp text-sm sm:text-base leading-[2.05] text-text-primary">
						<StreamingRubyText text={opt.textRuby} class="jp-prose-ruby leading-[2.05]" />
					</span>
				</button>
			{/each}
		</div>

		<!-- Điều hướng Trước / Tiếp hoặc Kiểm tra & Nộp bài -->
		<div class="flex items-center justify-between gap-3 pt-3 border-t border-border-default">
			<button
				type="button"
				onclick={onPrev}
				disabled={!canGoPrev}
				class="inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-canvas px-3.5 py-2 text-xs sm:text-sm font-semibold text-text-primary hover:bg-bg-subtle disabled:opacity-40 cursor-pointer"
			>
				<ChevronLeft class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				<span>Câu trước</span>
			</button>

			{#if canGoNext}
				<button
					type="button"
					onclick={onNext}
					class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs sm:text-sm font-bold text-text-on-yellow hover:bg-brand-yellow-hover cursor-pointer"
				>
					<span>Câu tiếp theo</span>
					<ChevronRight class="h-4 w-4 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
				</button>
			{:else if onRequestSubmit}
				<button
					type="button"
					onclick={onRequestSubmit}
					disabled={isSubmitting}
					class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs sm:text-sm font-bold text-text-on-yellow hover:bg-brand-yellow-hover disabled:opacity-60 cursor-pointer"
				>
					<CheckCircle2 class="h-4 w-4 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
					<span>Kiểm tra & Nộp bài</span>
				</button>
			{/if}
		</div>
	</section>
</div>
