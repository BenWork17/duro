<script lang="ts">
	import {
		Play,
		Pause,
		Square,
		SkipBack,
		SkipForward,
		Repeat,
		Languages,
		Star,
		Volume2
	} from '@lucide/svelte';

	export type ShadowingSpeed = 0.75 | 1.0 | 1.25;
	export type ShadowingMode = 'full' | 'repeat_one';

	interface Props {
		furiganaOn: boolean;
		showAllTranslations: boolean;
		isPlaying: boolean;
		playbackMode: ShadowingMode;
		playbackRate: ShadowingSpeed;
		activeSentenceIndex: number;
		totalSentences: number;
		isBookmarked: boolean;
		onToggleFurigana: () => void;
		onToggleTranslations: () => void;
		onTogglePlay: () => void;
		onStop: () => void;
		onPrevSentence: () => void;
		onNextSentence: () => void;
		onToggleRepeatMode: () => void;
		onChangeRate: (rate: ShadowingSpeed) => void;
		onToggleBookmark: () => void;
	}

	let {
		furiganaOn,
		showAllTranslations,
		isPlaying,
		playbackMode,
		playbackRate,
		activeSentenceIndex,
		totalSentences,
		isBookmarked,
		onToggleFurigana,
		onToggleTranslations,
		onTogglePlay,
		onStop,
		onPrevSentence,
		onNextSentence,
		onToggleRepeatMode,
		onChangeRate,
		onToggleBookmark
	}: Props = $props();

	const speeds: ShadowingSpeed[] = [0.75, 1.0, 1.25];
	const displaySentenceNum = $derived(
		totalSentences <= 0
			? 0
			: activeSentenceIndex >= 0
				? Math.min(totalSentences, activeSentenceIndex + 1)
				: 1
	);
</script>

<div
	role="toolbar"
	aria-label="Thanh công cụ đọc báo và Audio Shadowing"
	class="sticky top-[68px] z-20 rounded-2xl border border-border-strong bg-bg-surface/95 backdrop-blur-md px-3.5 py-2.5 sm:px-4 sm:py-3 shadow-[var(--shadow-card)]"
>
	<div class="flex flex-wrap items-center justify-between gap-2.5">
		<!-- Nhóm 1: Công tắc あ Furigana (Zero-CLS) & Ẩn/Hiện dịch từng câu -->
		<div class="flex flex-wrap items-center gap-2">
			<button
				type="button"
				onclick={onToggleFurigana}
				aria-pressed={furiganaOn}
				class="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs sm:text-sm font-bold border transition-colors cursor-pointer {furiganaOn
					? 'bg-bg-yellow-soft border-brand-yellow text-[#1C1917]'
					: 'bg-bg-subtle border-border-default text-text-secondary hover:text-text-primary'}"
			>
				<span class="font-jp text-sm leading-none">あ</span>
				<span>Furigana: {furiganaOn ? 'BẬT' : 'TẮT'}</span>
			</button>

			<button
				type="button"
				onclick={onToggleTranslations}
				aria-pressed={showAllTranslations}
				class="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs sm:text-sm font-semibold border transition-colors cursor-pointer {showAllTranslations
					? 'bg-bg-yellow-soft border-brand-yellow text-[#1C1917]'
					: 'bg-bg-subtle border-border-default text-text-secondary hover:text-text-primary'}"
			>
				<Languages class="h-4 w-4 shrink-0" strokeWidth={1.8} />
				<span>{showAllTranslations ? 'Ẩn dịch từng câu' : 'Hiện dịch từng câu'}</span>
			</button>
		</div>

		<!-- Nhóm 2: Trình phát Audio Shadowing Web Speech API ja-JP -->
		<div class="flex flex-wrap items-center gap-1.5 sm:gap-2 rounded-xl bg-bg-subtle px-2.5 py-1.5 border border-border-default">
			<span class="hidden md:inline-flex items-center gap-1 text-xs font-semibold text-text-primary mr-1">
				<Volume2 class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
				Shadowing:
			</span>

			<button
				type="button"
				onclick={onPrevSentence}
				disabled={totalSentences === 0}
				aria-label="Lùi về câu trước"
				class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-default bg-bg-surface text-text-primary hover:bg-bg-yellow-tint disabled:opacity-40 cursor-pointer"
			>
				<SkipBack class="h-3.5 w-3.5" strokeWidth={1.8} />
			</button>

			<button
				type="button"
				onclick={onTogglePlay}
				class="inline-flex items-center gap-1.5 rounded-lg bg-brand-yellow px-3 py-1.5 text-xs sm:text-sm font-bold text-[#1C1917] hover:bg-brand-yellow-hover transition-colors cursor-pointer"
			>
				{#if isPlaying}
					<Pause class="h-4 w-4 fill-[#1C1917] text-[#1C1917]" strokeWidth={1.8} />
					<span>Tạm dừng</span>
				{:else}
					<Play class="h-4 w-4 fill-[#1C1917] text-[#1C1917]" strokeWidth={1.8} />
					<span>{playbackMode === 'repeat_one' ? 'Đọc lặp câu' : 'Nghe cả bài'}</span>
				{/if}
			</button>

			{#if isPlaying || activeSentenceIndex >= 0}
				<button
					type="button"
					onclick={onStop}
					aria-label="Dừng phát Audio Shadowing"
					class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-default bg-bg-surface text-text-primary hover:bg-error-bg hover:text-error-fg cursor-pointer"
				>
					<Square class="h-3.5 w-3.5" strokeWidth={1.8} />
				</button>
			{/if}

			<button
				type="button"
				onclick={onNextSentence}
				disabled={totalSentences === 0}
				aria-label="Chuyển sang câu tiếp theo"
				class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-default bg-bg-surface text-text-primary hover:bg-bg-yellow-tint disabled:opacity-40 cursor-pointer"
			>
				<SkipForward class="h-3.5 w-3.5" strokeWidth={1.8} />
			</button>

			<button
				type="button"
				onclick={onToggleRepeatMode}
				aria-pressed={playbackMode === 'repeat_one'}
				aria-label={playbackMode === 'repeat_one'
					? 'Lặp 1 câu — Đang bật lặp 1 câu Shadowing'
					: 'Cả bài — Đang phát liên tục toàn bài'}
				title={playbackMode === 'repeat_one'
					? 'Đang bật lặp 1 câu để nhại giọng Shadowing'
					: 'Đang phát liên tục toàn bài'}
				class="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold border transition-colors cursor-pointer {playbackMode ===
				'repeat_one'
					? 'bg-bg-yellow-soft border-brand-yellow text-[#1C1917]'
					: 'bg-bg-surface border-border-default text-text-secondary hover:text-text-primary'}"
			>
				<Repeat class="h-3.5 w-3.5" strokeWidth={1.8} />
				<span class="hidden sm:inline">{playbackMode === 'repeat_one' ? 'Lặp 1 câu' : 'Cả bài'}</span>
			</button>

			<!-- Chọn tốc độ 0.75x / 1.0x / 1.25x -->
			<div class="inline-flex items-center rounded-lg border border-border-default bg-bg-surface p-0.5" role="group" aria-label="Tốc độ đọc tiếng Nhật">
				{#each speeds as spd (spd)}
					{@const activeSpd = playbackRate === spd}
					<button
						type="button"
						onclick={() => onChangeRate(spd)}
						aria-pressed={activeSpd}
						class="rounded-md px-2 py-1 text-xs font-bold transition-colors cursor-pointer {activeSpd
							? 'bg-brand-yellow text-[#1C1917]'
							: 'text-text-secondary hover:text-text-primary'}"
					>
						{spd}x
					</button>
				{/each}
			</div>

			<span class="px-1.5 text-xs font-semibold text-text-secondary">
				Câu <strong class="text-text-primary">{displaySentenceNum}</strong>/{totalSentences}
			</span>
		</div>

		<!-- Nhóm 3: Nút Lưu bài -->
		<button
			type="button"
			onclick={onToggleBookmark}
			aria-pressed={isBookmarked}
			aria-label={isBookmarked ? 'Đã lưu — Bỏ lưu bài đọc' : 'Lưu bài — Lưu bài đọc yêu thích'}
			class="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs sm:text-sm font-semibold border transition-colors cursor-pointer {isBookmarked
				? 'bg-bg-yellow-soft border-brand-yellow text-[#1C1917]'
				: 'bg-bg-canvas border-border-default text-text-secondary hover:bg-bg-yellow-tint hover:text-[#1C1917]'}"
		>
			<Star class="h-4 w-4 {isBookmarked ? 'fill-[#F5B800] text-[#1C1917]' : ''}" strokeWidth={1.8} />
			<span class="hidden sm:inline">{isBookmarked ? 'Đã lưu' : 'Lưu bài'}</span>
		</button>
	</div>
</div>
