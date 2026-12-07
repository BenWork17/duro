<script lang="ts">
	import { browser } from '$app/environment';
	import { CheckCircle2, Eraser, Eye, Lock, RotateCcw, Volume2 } from '@lucide/svelte';
	import { kanjiPointerCanvas } from '$actions/kanjiPointerCanvas';
	import { recordKanjiCopybookResult } from '$db/duro-db';
	import {
		getKanjiProfileSync,
		loadKanjiPracticeProfile,
		speakJapaneseText,
		type KanjiPracticeProfile
	} from '$lib/kanji/kanjivg-client';
	import type { GradingProfile, StrokeGradeResult } from '$lib/kanji/stroke-grader';

	interface Props {
		kanji: string;
		sinoVi?: string;
		meaningVi?: string;
		clozePrompt?: string;
		cellCount?: number;
		linkedCardId?: string;
		gradingProfile?: GradingProfile;
		class?: string;
		onComplete?: (accuracy: number, hintsUsed: number) => void;
	}

	let {
		kanji,
		sinoVi,
		meaningVi,
		clozePrompt,
		cellCount = 3,
		linkedCardId,
		gradingProfile = 'lenient',
		class: className = '',
		onComplete
	}: Props = $props();

	interface BlindCellRecord {
		index: number;
		userPaths: string[];
		avgScore: number;
		usedHint: boolean;
		completed: boolean;
	}

	const initialChar = $derived(Array.from(kanji.trim())[0] ?? '勉');

	let profile = $state<KanjiPracticeProfile | null>(null);
	let targetCellTotal = $state(3);
	let activeCellIdx = $state(0);
	let currentStrokeIdx = $state(0);
	let currentCellPaths = $state<string[]>([]);
	let currentCellScores = $state<number[]>([]);
	let completedCells = $state<BlindCellRecord[]>([]);
	let consecutiveMisses = $state(0);
	let totalHintsUsed = $state(0);
	let currentCellUsedHint = $state(false);
	let peekActive = $state(false);
	let strokeFlashActive = $state(false);
	let feedbackBanner = $state<{ kind: 'error' | 'info' | 'ok'; text: string } | null>(null);
	let sessionFinished = $state(false);

	let peekTimer: ReturnType<typeof setTimeout> | null = null;
	let flashTimer: ReturnType<typeof setTimeout> | null = null;

	function initSessionForChar(ch: string, baseCount: number) {
		const clampedCount = Math.max(1, Math.min(8, baseCount));
		targetCellTotal = clampedCount;
		activeCellIdx = 0;
		currentStrokeIdx = 0;
		currentCellPaths = [];
		currentCellScores = [];
		completedCells = Array.from({ length: clampedCount }, (_, idx) => ({
			index: idx,
			userPaths: [],
			avgScore: 0,
			usedHint: false,
			completed: false
		}));
		consecutiveMisses = 0;
		totalHintsUsed = 0;
		currentCellUsedHint = false;
		peekActive = false;
		strokeFlashActive = false;
		feedbackBanner = null;
		sessionFinished = false;

		const sync = getKanjiProfileSync(ch);
		if (sync) {
			profile = sync;
		}
		if (browser) {
			void loadKanjiPracticeProfile(ch).then((loaded) => {
				if (loaded.char === ch) {
					profile = loaded;
				}
			});
		}
	}

	$effect(() => {
		const ch = initialChar;
		const cnt = cellCount;
		initSessionForChar(ch, cnt);
		return () => {
			if (peekTimer) clearTimeout(peekTimer);
			if (flashTimer) clearTimeout(flashTimer);
		};
	});

	const strokes = $derived(profile?.vg.strokes ?? []);
	const expectedStroke = $derived(strokes[currentStrokeIdx] ?? null);
	const remainingStrokes = $derived(strokes.slice(currentStrokeIdx + 1));

	const effectiveSinoVi = $derived(sinoVi || profile?.sinoVietnamese || 'HÁN TỰ');
	const effectiveMeaningVi = $derived(meaningVi || profile?.meaningVi || '');
	const activeClozeText = $derived.by(() => {
		if (clozePrompt && activeCellIdx === 0) return clozePrompt;
		const prompts = profile?.clozePrompts ?? [];
		if (prompts.length > 0) {
			const item = prompts[activeCellIdx % prompts.length]!;
			return `${item.clozeDisplay} (${item.readingHiragana}) — ${item.meaningVi}`;
		}
		return clozePrompt || `[ ? ] — ${effectiveMeaningVi}`;
	});

	function triggerSingleStrokeFlash() {
		strokeFlashActive = true;
		if (flashTimer) clearTimeout(flashTimer);
		flashTimer = setTimeout(() => {
			strokeFlashActive = false;
		}, 1100);
	}

	function triggerPeekGhost() {
		if (sessionFinished) return;
		totalHintsUsed += 1;
		currentCellUsedHint = true;
		peekActive = true;
		if (peekTimer) clearTimeout(peekTimer);
		peekTimer = setTimeout(() => {
			peekActive = false;
		}, 1500);

		// Compensatory blind cell (+1 ô mù, capped at +2 extra in inline compact mode)
		const maxCap = Math.max(cellCount + 2, 5);
		if (targetCellTotal < maxCap) {
			const nextIdx = completedCells.length;
			targetCellTotal += 1;
			completedCells = [
				...completedCells,
				{
					index: nextIdx,
					userPaths: [],
					avgScore: 0,
					usedHint: false,
					completed: false
				}
			];
			feedbackBanner = {
				kind: 'info',
				text: 'Đã mở mẫu 1.5s và cộng bù +1 ô chép mù để củng cố trí nhớ chủ động!'
			};
		}
	}

	function clearActiveCell() {
		currentStrokeIdx = 0;
		currentCellPaths = [];
		currentCellScores = [];
		consecutiveMisses = 0;
		feedbackBanner = null;
	}

	async function handleStrokeGraded(res: StrokeGradeResult) {
		if (res.passed) {
			consecutiveMisses = 0;
			feedbackBanner = null;
			const committed =
				gradingProfile === 'lenient' && expectedStroke ? expectedStroke.svgPath : res.userSvgPath;
			const nextPaths = [...currentCellPaths, committed];
			const nextScores = [...currentCellScores, res.score];
			currentCellPaths = nextPaths;
			currentCellScores = nextScores;
			currentStrokeIdx += 1;

			if (currentStrokeIdx >= strokes.length && strokes.length > 0) {
				const cellAvg = Math.round(
					nextScores.reduce((acc, v) => acc + v, 0) / Math.max(nextScores.length, 1)
				);
				const updated = completedCells.map((c, idx) =>
					idx === activeCellIdx
						? {
								...c,
								userPaths: nextPaths,
								avgScore: cellAvg,
								usedHint: currentCellUsedHint,
								completed: true
							}
						: c
				);
				completedCells = updated;

				// Speak current compound or kanji reading
				const promptObj = profile?.clozePrompts[activeCellIdx % (profile?.clozePrompts.length || 1)];
				speakJapaneseText(promptObj?.word ?? initialChar);

				if (activeCellIdx + 1 < targetCellTotal) {
					activeCellIdx += 1;
					currentStrokeIdx = 0;
					currentCellPaths = [];
					currentCellScores = [];
					currentCellUsedHint = false;
				} else {
					sessionFinished = true;
					const totalAvg = Math.round(
						updated.reduce((acc, c) => acc + c.avgScore, 0) / Math.max(updated.length, 1)
					);
					feedbackBanner = {
						kind: 'ok',
						text: `Hoàn tất ${updated.length} ô chép mù · Độ chuẩn trung bình ${totalAvg}%!`
					};
					if (browser) {
						try {
							await recordKanjiCopybookResult({
								kanji: initialChar,
								totalCells: updated.length,
								completedCells: updated.length,
								stage3AvgAccuracy: totalAvg,
								stage3HintsUsed: totalHintsUsed,
								linkedCardId
							});
						} catch {
							// Safe if Dexie store is initializing
						}
					}
					onComplete?.(totalAvg, totalHintsUsed);
				}
			}
		} else {
			consecutiveMisses += 1;
			feedbackBanner = { kind: 'error', text: res.feedbackVi };
			if (consecutiveMisses >= 2) {
				totalHintsUsed += 1;
				currentCellUsedHint = true;
				triggerSingleStrokeFlash();
			}
		}
	}
</script>

<div
	class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-card {className}"
>
	<!-- Cloze Recall Header (Hides Target Kanji Glyph Until Session Completes!) -->
	<div class="flex flex-wrap items-center justify-between gap-2 border-b border-border-default pb-3">
		<div class="flex items-center gap-2.5">
			<div
				class="flex h-10 w-10 items-center justify-center rounded-xl border border-brand-yellow bg-bg-yellow-soft font-jp text-lg font-bold text-text-on-yellow"
			>
				{sessionFinished ? initialChar : '?'}
			</div>
			<div>
				<div class="flex flex-wrap items-center gap-1.5">
					<span
						data-hanviet-badge
						class="rounded-full bg-bg-yellow-soft px-2 py-0.5 text-[11px] font-bold text-text-on-yellow"
					>
						{effectiveSinoVi}
					</span>
					<span class="text-xs font-semibold text-text-secondary">
						{effectiveMeaningVi}
					</span>
				</div>
				<p class="mt-0.5 font-jp text-sm font-semibold text-text-primary">
					{activeClozeText}
				</p>
			</div>
		</div>

		<button
			type="button"
			onclick={() => {
				const promptObj =
					profile?.clozePrompts[activeCellIdx % (profile?.clozePrompts.length || 1)];
				speakJapaneseText(promptObj?.readingHiragana ?? initialChar);
			}}
			class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-border-default bg-bg-subtle text-text-primary transition-colors hover:border-brand-yellow"
			title="Nghe phát âm gợi ý"
			aria-label="Nghe phát âm gợi ý"
		>
			<Volume2 class="h-4 w-4" />
		</button>
	</div>

	<!-- Mini Blind Ribbon + Memory Curtain -->
	<div class="mt-3 flex flex-wrap items-center gap-2">
		{#each completedCells as cell (cell.index)}
			{@const isCurrent = !sessionFinished && cell.index === activeCellIdx}
			{@const isCurtained = !sessionFinished && cell.completed}
			<div
				class="relative flex h-12 w-12 items-center justify-center overflow-hidden rounded-xl border transition-all {isCurrent
					? 'border-2 border-brand-yellow bg-bg-canvas shadow-focus-yellow'
					: cell.completed
						? 'border-success-fg/40 bg-success-bg/40'
						: 'border-border-default bg-bg-subtle'}"
			>
				{#if cell.completed && !isCurtained}
					<svg viewBox="0 0 109 109" class="h-full w-full p-1">
						{#each cell.userPaths as d, pIdx (pIdx)}
							<path
								{d}
								fill="none"
								stroke="#1C1917"
								stroke-width="5.2"
								stroke-linecap="round"
								stroke-linejoin="round"
							/>
						{/each}
					</svg>
					<span
						class="absolute right-0.5 bottom-0.5 rounded bg-bg-surface/90 px-1 text-[9px] font-bold text-success-fg"
					>
						{cell.avgScore}%
					</span>
				{:else if isCurtained}
					<div class="flex flex-col items-center justify-center text-success-fg" title="Rèm che trí nhớ chống chép vẹt">
						<Lock class="h-3.5 w-3.5" />
						<span class="text-[9px] font-bold">Ô {cell.index + 1} ✓</span>
					</div>
				{:else if isCurrent}
					<svg viewBox="0 0 109 109" class="h-full w-full p-1">
						{#each currentCellPaths as d, pIdx (pIdx)}
							<path
								{d}
								fill="none"
								stroke="#1C1917"
								stroke-width="5.2"
								stroke-linecap="round"
								stroke-linejoin="round"
							/>
						{/each}
					</svg>
					<span class="absolute top-0.5 left-1 text-[9px] font-bold text-brand-yellow-active">
						#{cell.index + 1}
					</span>
				{:else}
					<span class="text-[10px] font-semibold text-text-muted">#{cell.index + 1}</span>
				{/if}
			</div>
		{/each}
	</div>

	<!-- Writing Canvas Area -->
	{#if !sessionFinished}
		<div class="mt-3 flex flex-col items-center sm:flex-row sm:items-start sm:gap-4">
			<div
				class="relative aspect-square w-full max-w-[224px] shrink-0 overflow-hidden rounded-2xl border-2 border-brand-yellow bg-bg-canvas shadow-card"
			>
				<svg viewBox="0 0 109 109" class="pointer-events-none absolute inset-0 h-full w-full">
					<line
						x1="54.5"
						y1="0"
						x2="54.5"
						y2="109"
						stroke="#EDE6D6"
						stroke-width="0.9"
						stroke-dasharray="3 3"
					/>
					<line
						x1="0"
						y1="54.5"
						x2="109"
						y2="54.5"
						stroke="#EDE6D6"
						stroke-width="0.9"
						stroke-dasharray="3 3"
					/>

					<!-- 1.5s Peek Ghost Overlay -->
					{#if peekActive}
						<g style="opacity: 0.38">
							{#each strokes as s (s.index)}
								<path
									d={s.svgPath}
									fill="none"
									stroke="#78716C"
									stroke-width="4.2"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
							{/each}
						</g>
					{/if}

					<!-- Single-stroke Rescue Flash after 2 consecutive misses -->
					{#if strokeFlashActive && expectedStroke}
						<path
							d={expectedStroke.svgPath}
							fill="none"
							stroke="#F5B800"
							stroke-width="5.2"
							stroke-linecap="round"
							class="animate-pulse"
						/>
						<circle
							cx={expectedStroke.points32[0]?.x ?? 54}
							cy={expectedStroke.points32[0]?.y ?? 54}
							r="5.6"
							fill="#F5B800"
						/>
						<text
							x={expectedStroke.points32[0]?.x ?? 54}
							y={(expectedStroke.points32[0]?.y ?? 54) + 2.1}
							text-anchor="middle"
							font-size="6.2"
							font-weight="700"
							fill="#1C1917"
						>
							{expectedStroke.index + 1}
						</text>
					{/if}

					{#each currentCellPaths as d, idx (idx)}
						<path
							{d}
							fill="none"
							stroke="#1C1917"
							stroke-width="4.4"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					{/each}
				</svg>

				<canvas
					use:kanjiPointerCanvas={{
						mode: 'graded',
						expectedStroke,
						remainingStrokes,
						profile: gradingProfile,
						disabled: sessionFinished || strokes.length === 0,
						onStrokeGraded: handleStrokeGraded
					}}
					class="absolute inset-0 h-full w-full cursor-crosshair touch-none select-none"
					aria-label="Khung viết mù chữ Hán truy xuất trí nhớ"
				></canvas>
			</div>

			<div class="mt-3 flex w-full flex-1 flex-col justify-between gap-2.5 sm:mt-0">
				<div class="rounded-xl bg-bg-subtle p-3 text-xs text-text-secondary">
					<div class="flex items-center justify-between font-semibold text-text-primary">
						<span>Ô mù {activeCellIdx + 1} / {targetCellTotal}</span>
						<span>Nét {currentStrokeIdx} / {strokes.length}</span>
					</div>
					<p class="mt-1 text-[11px] text-text-muted">
						Tự nhớ cấu trúc bộ thủ ({profile?.radicalNameVi ?? 'KanjiVG'}) để viết đủ thứ tự nét chuẩn MEXT.
					</p>
				</div>

				<div class="flex flex-wrap gap-2">
					<button
						type="button"
						onclick={clearActiveCell}
						class="flex cursor-pointer items-center gap-1.5 rounded-xl border border-border-default bg-bg-subtle px-3 py-2 text-xs font-semibold text-text-primary transition-colors hover:border-border-strong"
					>
						<Eraser class="h-3.5 w-3.5" />
						Xóa ô
					</button>
					<button
						type="button"
						onclick={triggerPeekGhost}
						class="flex cursor-pointer items-center gap-1.5 rounded-xl bg-bg-yellow-soft px-3 py-2 text-xs font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow"
					>
						<Eye class="h-3.5 w-3.5" />
						Xem thoáng mẫu 1.5s (+1 ô bù)
					</button>
				</div>

				{#if feedbackBanner}
					<div
						role="status"
						class="rounded-xl px-3 py-2 text-xs font-medium {feedbackBanner.kind === 'error'
							? 'bg-error-bg text-error-fg'
							: feedbackBanner.kind === 'ok'
								? 'bg-success-bg text-success-fg'
								: 'bg-bg-yellow-tint text-text-on-yellow'}"
					>
						{feedbackBanner.text}
					</div>
				{/if}
			</div>
		</div>
	{:else}
		<div class="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-success-bg/70 px-3.5 py-2.5">
			<div class="flex items-center gap-2 text-xs font-semibold text-success-fg">
				<CheckCircle2 class="h-4 w-4 shrink-0" />
				<span>{feedbackBanner?.text ?? 'Đã mở Rèm che Trí nhớ — hoàn thành chép mù xuất sắc!'}</span>
			</div>
			<button
				type="button"
				onclick={() => initSessionForChar(initialChar, cellCount)}
				class="flex cursor-pointer items-center gap-1 rounded-xl border border-border-strong bg-bg-surface px-2.5 py-1.5 text-xs font-semibold text-text-primary hover:border-brand-yellow"
			>
				<RotateCcw class="h-3.5 w-3.5" />
				Viết lại
			</button>
		</div>
	{/if}
</div>
