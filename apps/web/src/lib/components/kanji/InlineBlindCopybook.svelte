<script lang="ts">
	import { browser } from '$app/environment';
	import { AlertCircle, CheckCircle2, Eraser, Eye, Lock, RotateCcw, Undo2, Volume2 } from '@lucide/svelte';
	import { kanjiPointerCanvas } from '$actions/kanjiPointerCanvas';
	import { duroDb, recordKanjiCopybookResult } from '$db/duro-db';
	import { deriveFsrsRatingFromCopybook } from '$db/fsrs-scheduler';
	import {
		cancelJapaneseSpeech,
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
		onComplete?: (accuracy: number, hintsUsed: number, actualCellsCount?: number) => void;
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
	let isLoadingProfile = $state(false);
	let targetCellTotal = $state(3);
	let activeCellIdx = $state(0);
	let currentStrokeIdx = $state(0);
	let currentCellPaths = $state<string[]>([]);
	let currentCellScores = $state<number[]>([]);
	let completedCells = $state<BlindCellRecord[]>([]);
	let consecutiveMisses = $state(0);
	let activeStrokeMisses = $state(0);
	let totalHintsUsed = $state(0);
	let currentCellUsedHint = $state(false);
	let peekActive = $state(false);
	let strokeFlashActive = $state(false);
	let feedbackBanner = $state<{ kind: 'error' | 'info' | 'ok'; text: string } | null>(null);
	let sessionFinished = $state(false);
	let hasCommittedSrsInMount = $state(false);

	let peekTimer: ReturnType<typeof setTimeout> | null = null;
	let flashTimer: ReturnType<typeof setTimeout> | null = null;
	let loadSeq = 0;

	function makeSessionLogId(): string {
		if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
			return crypto.randomUUID();
		}
		return `cb-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
	}

	async function persistPracticeSessionLogOnly(params: {
		kanji: string;
		totalCells: number;
		completedCells: number;
		stage3AvgAccuracy: number;
		stage3HintsUsed: number;
		linkedCardId?: string | null;
	}) {
		if (!browser || typeof indexedDB === 'undefined') return;
		const nowIso = new Date().toISOString();
		const rating = deriveFsrsRatingFromCopybook(params);
		try {
			await duroDb.kanjiCopybookSessions.put({
				id: makeSessionLogId(),
				kanji: params.kanji,
				sourceMode: 'srs_blind',
				status: 'completed',
				completedCells: params.completedCells,
				totalCells: params.totalCells,
				stage3AvgAccuracy: params.stage3AvgAccuracy,
				stage3HintsUsed: params.stage3HintsUsed,
				derivedFsrsRating: rating,
				linkedCardId: params.linkedCardId ?? null,
				createdAt: nowIso,
				updatedAt: nowIso,
				syncedAt: null,
				activeNum: 1,
				syncPending: 1
			});
		} catch {
			// Safe if Dexie store is initializing
		}
	}

	function clearTransientHints() {
		if (peekTimer) {
			clearTimeout(peekTimer);
			peekTimer = null;
		}
		if (flashTimer) {
			clearTimeout(flashTimer);
			flashTimer = null;
		}
		peekActive = false;
		strokeFlashActive = false;
	}

	function initSessionForChar(ch: string, baseCount: number, resetSrsCommitLock = false) {
		clearTransientHints();
		if (resetSrsCommitLock) {
			hasCommittedSrsInMount = false;
		}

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
		activeStrokeMisses = 0;
		totalHintsUsed = 0;
		currentCellUsedHint = false;
		feedbackBanner = null;
		sessionFinished = false;

		const sync = getKanjiProfileSync(ch);
		if (sync && sync.char === ch && sync.vg.strokes.length > 0) {
			profile = sync;
			isLoadingProfile = false;
		} else {
			profile = sync && sync.char === ch ? sync : null;
			isLoadingProfile = browser;
		}

		if (browser) {
			const seq = ++loadSeq;
			void loadKanjiPracticeProfile(ch)
				.then((loaded) => {
					if (seq !== loadSeq) return;
					if (loaded.char === ch) {
						profile = loaded;
					}
					isLoadingProfile = false;
				})
				.catch(() => {
					if (seq === loadSeq) {
						isLoadingProfile = false;
					}
				});
		}
	}

	$effect(() => {
		const ch = initialChar;
		const cnt = cellCount;
		void linkedCardId;
		initSessionForChar(ch, cnt, true);
		return () => {
			clearTransientHints();
		};
	});

	$effect(() => {
		return () => {
			clearTransientHints();
			cancelJapaneseSpeech();
		};
	});

	const strokes = $derived(profile?.vg.strokes ?? []);
	const hasMissingStrokeData = $derived(
		!isLoadingProfile && profile !== null && strokes.length === 0
	);
	const expectedStroke = $derived(strokes[currentStrokeIdx] ?? null);
	const remainingStrokes = $derived(strokes.slice(currentStrokeIdx + 1));

	const effectiveSinoVi = $derived(sinoVi || profile?.sinoVietnamese || 'HÁN TỰ');
	const effectiveMeaningVi = $derived(meaningVi || profile?.meaningVi || '');
	const activeClozeText = $derived.by(() => {
		const maskTarget = (txt: string) =>
			initialChar && txt.includes(initialChar) ? txt.split(initialChar).join('[ ? ]') : txt;
		if (clozePrompt && activeCellIdx === 0) return maskTarget(clozePrompt);
		const prompts = profile?.clozePrompts ?? [];
		if (prompts.length > 0) {
			const item = prompts[activeCellIdx % prompts.length]!;
			const readingPart = item.readingHiragana ? ` (${maskTarget(item.readingHiragana)})` : '';
			return `${maskTarget(item.clozeDisplay)}${readingPart} — ${maskTarget(item.meaningVi)}`;
		}
		return clozePrompt ? maskTarget(clozePrompt) : `[ ? ] — ${maskTarget(effectiveMeaningVi)}`;
	});

	function triggerSingleStrokeFlash() {
		strokeFlashActive = true;
		if (flashTimer) clearTimeout(flashTimer);
		flashTimer = setTimeout(() => {
			strokeFlashActive = false;
			flashTimer = null;
		}, 1100);
	}

	function triggerPeekGhost() {
		if (sessionFinished || peekActive || strokes.length === 0) return;
		totalHintsUsed += 1;
		currentCellUsedHint = true;
		peekActive = true;
		if (peekTimer) clearTimeout(peekTimer);
		peekTimer = setTimeout(() => {
			peekActive = false;
			peekTimer = null;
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

	function undoLastStroke() {
		if (sessionFinished || currentStrokeIdx <= 0) return;
		currentStrokeIdx -= 1;
		currentCellPaths = currentCellPaths.slice(0, -1);
		currentCellScores = currentCellScores.slice(0, -1);
		consecutiveMisses = 0;
		activeStrokeMisses = 0;
		feedbackBanner = null;
	}

	function clearActiveCell() {
		clearTransientHints();
		currentStrokeIdx = 0;
		currentCellPaths = [];
		currentCellScores = [];
		consecutiveMisses = 0;
		activeStrokeMisses = 0;
		feedbackBanner = null;
	}

	function handleSkipWhenNoStrokeData() {
		clearTransientHints();
		sessionFinished = true;
		feedbackBanner = {
			kind: 'info',
			text: `Chữ 「${initialChar}」 chưa có vector nét viết ngoại tuyến — đã bỏ qua bước chép mù.`
		};
		if (!hasCommittedSrsInMount) {
			hasCommittedSrsInMount = true;
			onComplete?.(80, 0, targetCellTotal);
		}
	}

	async function handleStrokeGraded(res: StrokeGradeResult) {
		if (res.passed) {
			const missPenalty = Math.min(35, activeStrokeMisses * 15);
			const effectiveStrokeScore = Math.max(40, res.score - missPenalty);
			consecutiveMisses = 0;
			activeStrokeMisses = 0;
			feedbackBanner = null;
			const committed =
				gradingProfile === 'lenient' && expectedStroke ? expectedStroke.svgPath : res.userSvgPath;
			const nextPaths = [...currentCellPaths, committed];
			const nextScores = [...currentCellScores, effectiveStrokeScore];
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
					clearTransientHints();
					activeCellIdx += 1;
					currentStrokeIdx = 0;
					currentCellPaths = [];
					currentCellScores = [];
					currentCellUsedHint = false;
					activeStrokeMisses = 0;
					consecutiveMisses = 0;
				} else {
					clearTransientHints();
					sessionFinished = true;
					const totalAvg = Math.round(
						updated.reduce((acc, c) => acc + c.avgScore, 0) / Math.max(updated.length, 1)
					);
					const isReplayPass = hasCommittedSrsInMount;
					hasCommittedSrsInMount = true;

					feedbackBanner = {
						kind: 'ok',
						text: isReplayPass
							? `Đã luyện lại ${updated.length} ô chép mù · Độ chuẩn trung bình ${totalAvg}%!`
							: `Hoàn tất ${updated.length} ô chép mù · Độ chuẩn trung bình ${totalAvg}%!`
					};

					if (browser) {
						if (!isReplayPass && linkedCardId) {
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
						} else {
							// Replay ("Viết lại") or Ghost review (`linkedCardId === undefined`):
							// Log practice session only without mutating FSRS schedule on `srsCards`
							await persistPracticeSessionLogOnly({
								kanji: initialChar,
								totalCells: updated.length,
								completedCells: updated.length,
								stage3AvgAccuracy: totalAvg,
								stage3HintsUsed: totalHintsUsed,
								linkedCardId: isReplayPass ? (linkedCardId ?? null) : null
							});
						}
					}

					if (!isReplayPass) {
						onComplete?.(totalAvg, totalHintsUsed, updated.length);
					}
				}
			}
		} else {
			consecutiveMisses += 1;
			activeStrokeMisses += 1;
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
			<Volume2 class="h-4 w-4" strokeWidth={1.8} />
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
						<Lock class="h-3.5 w-3.5" strokeWidth={1.8} />
						<span class="text-[9px] font-bold">Ô {cell.index + 1}</span>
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
					<span class="absolute top-0.5 left-1 text-[9px] font-bold text-brand-yellow-text">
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
		{#if hasMissingStrokeData}
			<div
				role="status"
				class="mt-3 flex flex-col justify-between gap-3 rounded-xl border border-brand-yellow/60 bg-bg-yellow-tint p-3.5 text-xs text-text-on-yellow sm:flex-row sm:items-center"
			>
				<div class="flex items-start gap-2.5">
					<AlertCircle class="mt-0.5 h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} />
					<div>
						<p class="font-bold text-text-primary">
							Chữ Hán này chưa có dữ liệu vector nét viết ngoại tuyến trong kho hiện tại.
						</p>
						<p class="mt-0.5 text-text-secondary">
							Bạn có thể kết nối mạng để tải dữ liệu KanjiVG từ máy chủ, hoặc chuyển qua bước này để không gián đoạn phiên ôn tập.
						</p>
					</div>
				</div>
				<button
					type="button"
					onclick={handleSkipWhenNoStrokeData}
					class="shrink-0 cursor-pointer rounded-xl bg-brand-yellow px-3 py-2 text-xs font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow-hover"
				>
					Tiếp tục qua bước này →
				</button>
			</div>
		{:else}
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
							disabled: sessionFinished || strokes.length === 0 || currentStrokeIdx >= strokes.length,
							onStrokeGraded: handleStrokeGraded
						}}
						class="absolute inset-0 h-full w-full cursor-crosshair bg-transparent touch-none select-none"
						aria-label="Khung viết mù chữ Hán truy xuất trí nhớ"
					></canvas>
				</div>

				<div class="mt-3 flex w-full flex-1 flex-col justify-between gap-2.5 sm:mt-0">
					<div class="rounded-xl bg-bg-subtle p-3 text-xs text-text-secondary">
						<div class="flex items-center justify-between font-semibold text-text-primary">
							<span>Ô mù {activeCellIdx + 1} / {targetCellTotal}</span>
							<span>
								{#if isLoadingProfile && strokes.length === 0}
									Đang tải nét...
								{:else}
									Nét {Math.min(currentStrokeIdx + 1, strokes.length)} / {strokes.length}
								{/if}
							</span>
						</div>
						<p class="mt-1 text-[11px] text-text-muted">
							Tự nhớ cấu trúc bộ thủ ({profile?.radicalNameVi ?? 'KanjiVG'}) để viết đủ thứ tự nét chuẩn MEXT.
						</p>
					</div>

					<div class="flex flex-wrap gap-2">
						<button
							type="button"
							onclick={undoLastStroke}
							disabled={currentStrokeIdx === 0 || strokes.length === 0}
							class="flex cursor-pointer items-center gap-1.5 rounded-xl border border-border-default bg-bg-subtle px-3 py-2 text-xs font-semibold text-text-primary transition-colors hover:border-border-strong disabled:cursor-not-allowed disabled:opacity-45"
						>
							<Undo2 class="h-3.5 w-3.5" strokeWidth={1.8} />
							Hoàn tác nét
						</button>
						<button
							type="button"
							onclick={clearActiveCell}
							disabled={currentStrokeIdx === 0 || strokes.length === 0}
							class="flex cursor-pointer items-center gap-1.5 rounded-xl border border-border-default bg-bg-subtle px-3 py-2 text-xs font-semibold text-text-primary transition-colors hover:border-border-strong disabled:cursor-not-allowed disabled:opacity-45"
						>
							<Eraser class="h-3.5 w-3.5" strokeWidth={1.8} />
							Xóa ô
						</button>
						<button
							type="button"
							onclick={triggerPeekGhost}
							disabled={peekActive || strokes.length === 0}
							class="flex cursor-pointer items-center gap-1.5 rounded-xl bg-bg-yellow-soft px-3 py-2 text-xs font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow disabled:cursor-not-allowed disabled:opacity-60"
						>
							<Eye class="h-3.5 w-3.5" strokeWidth={1.8} />
							Xem thoáng mẫu 1.5s (+1 ô bù)
						</button>
					</div>

					{#if feedbackBanner}
						<div
							role="status"
							class="rounded-xl border px-3 py-2 text-xs font-medium {feedbackBanner.kind === 'error'
								? 'border-error-fg/30 bg-error-bg text-error-fg'
								: feedbackBanner.kind === 'ok'
									? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
									: 'border-brand-yellow/60 bg-bg-yellow-tint text-text-on-yellow'}"
						>
							{feedbackBanner.text}
						</div>
					{/if}
				</div>
			</div>
		{/if}
	{:else}
		<div class="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3.5 py-2.5">
			<div class="flex items-center gap-2 text-xs font-semibold text-text-on-yellow">
				<CheckCircle2 class="h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} />
				<span>{feedbackBanner?.text ?? 'Đã mở Rèm che Trí nhớ — hoàn thành chép mù xuất sắc!'}</span>
			</div>
			{#if strokes.length > 0}
				<button
					type="button"
					onclick={() => initSessionForChar(initialChar, cellCount, false)}
					class="flex cursor-pointer items-center gap-1 rounded-xl border border-border-strong bg-bg-surface px-2.5 py-1.5 text-xs font-semibold text-text-primary hover:border-brand-yellow"
				>
					<RotateCcw class="h-3.5 w-3.5" strokeWidth={1.8} />
					Viết lại
				</button>
			{/if}
		</div>
	{/if}
</div>
