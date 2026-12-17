<script lang="ts">
	import { browser } from '$app/environment';
	import {
		AlertCircle,
		ArrowRight,
		Award,
		CheckCircle2,
		Eraser,
		Eye,
		Grid2x2,
		Lightbulb,
		Lock,
		Maximize2,
		Palette,
		PenTool,
		Printer,
		RotateCcw,
		SkipForward,
		Sparkles,
		Undo2,
		Volume2,
		VolumeX
	} from '@lucide/svelte';
	import { kanjiPointerCanvas } from '$actions/kanjiPointerCanvas';
	import { duroDb, recordKanjiCopybookResult } from '$db/duro-db';
	import { deriveFsrsRatingFromCopybook } from '$db/fsrs-scheduler';
	import {
		cancelJapaneseSpeech,
		speakJapaneseText,
		type CopybookClozePrompt,
		type KanjiPracticeProfile
	} from '$lib/kanji/kanjivg-client';
	import type { GradingProfile, StrokeGradeResult } from '$lib/kanji/stroke-grader';
	import { aiDrawer } from '$runes/ai-drawer.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import type { KanjiStrokeVector } from '$types/contracts';

	export type CopybookCellCountMode = 5 | 10 | 15 | 'infinite';
	export type GenkouyoushiGridStyle = 'ta' | 'kome' | 'blank';
	export type CopybookLayoutMode = 'magnified' | 'direct_grid';
	export type ScaffoldingStage = 1 | 2 | 3;

	interface CopybookCellItem {
		index: number;
		stage: ScaffoldingStage;
		ghostOpacity: number;
		showNumbers: boolean;
		showArrow: boolean;
		clozePrompt?: CopybookClozePrompt;
		isBonusBlindCell?: boolean;
		userPaths: string[];
		strokeScores: number[];
		avgScore: number;
		usedHint: boolean;
		completed: boolean;
	}

	interface Props {
		profile: KanjiPracticeProfile;
		hasNextKanji?: boolean;
		onNextKanji?: () => void;
		onOpenPrintModal?: () => void;
		onRowCompleted?: (summary: {
			kanji: string;
			totalCells: number;
			overallAccuracy: number;
			stage3Accuracy: number;
			stage3HintsUsed: number;
			fsrsGrade: number;
		}) => void;
	}

	let {
		profile,
		hasNextKanji = false,
		onNextKanji,
		onOpenPrintModal,
		onRowCompleted
	}: Props = $props();

	let cellCountMode = $state<CopybookCellCountMode>(10);
	let gridStyle = $state<GenkouyoushiGridStyle>('ta');
	let colorByPart = $state(true);
	let layoutMode = $state<CopybookLayoutMode>('magnified');
	const gradingProfile = $derived<GradingProfile>(uiPrefs.gradingProfile);
	let autoSpeakOnCellDone = $state(true);
	let zenGhostOpacity = $state(0.2);

	let cells = $state<CopybookCellItem[]>([]);
	let activeCellIdx = $state(0);
	let currentStrokeIdx = $state(0);
	let activeUserPaths = $state<string[]>([]);
	let activeStrokeScores = $state<number[]>([]);
	let consecutiveMisses = $state(0);
	let activeStrokeMisses = $state(0);
	let stage3HintsUsed = $state(0);
	let activeCellUsedHint = $state(false);
	let isRowCompleted = $state(false);
	let derivedFsrsGrade = $state<number | null>(null);

	let flashHintStroke = $state(false);
	let peekFullGhost = $state(false);
	let feedbackToast = $state<{ kind: 'ok' | 'warn' | 'error'; message: string } | null>(null);
	let directGridContainer = $state<HTMLElement | null>(null);

	let flashTimer: ReturnType<typeof setTimeout> | null = null;
	let peekTimer: ReturnType<typeof setTimeout> | null = null;
	let scrollRafId: number | null = null;

	function makeSessionLogId(): string {
		if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
			return crypto.randomUUID();
		}
		return `zen-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
	}

	function pickClozePrompt(p: KanjiPracticeProfile, stage3Ordinal: number): CopybookClozePrompt {
		const list = p.clozePrompts;
		if (list.length > 0) {
			return list[stage3Ordinal % list.length]!;
		}
		return {
			word: p.char,
			clozeDisplay: `[ ? ] (${p.sinoVietnamese})`,
			readingHiragana: p.onyomi[0] ?? p.kunyomi[0] ?? '',
			sinoVietnamese: p.sinoVietnamese,
			meaningVi:
				p.meaningVi && !p.meaningVi.includes(p.char)
					? p.meaningVi
					: 'Viết chữ Hán tương ứng từ trí nhớ'
		};
	}

	function buildScaffoldingRow(
		p: KanjiPracticeProfile,
		mode: CopybookCellCountMode
	): CopybookCellItem[] {
		if (mode === 'infinite') {
			return Array.from({ length: 10 }, (_, idx) => ({
				index: idx,
				stage: idx < 2 ? 1 : 2,
				ghostOpacity: idx === 0 ? 0.5 : zenGhostOpacity,
				showNumbers: idx === 0,
				showArrow: idx === 0,
				userPaths: [],
				strokeScores: [],
				avgScore: 0,
				usedHint: false,
				completed: false
			}));
		}

		if (mode === 5) {
			// 5 cells: Cell 1 (GĐ1 50%) | Cells 2-3 (GĐ2 25% -> 0%) | Cells 4-5 (GĐ3 Blind Cloze)
			const configs: Array<{ stage: ScaffoldingStage; opacity: number }> = [
				{ stage: 1, opacity: 0.5 },
				{ stage: 2, opacity: 0.25 },
				{ stage: 2, opacity: 0.0 },
				{ stage: 3, opacity: 0.0 },
				{ stage: 3, opacity: 0.0 }
			];
			let s3Idx = 0;
			return configs.map((cfg, idx) => ({
				index: idx,
				stage: cfg.stage,
				ghostOpacity: cfg.opacity,
				showNumbers: cfg.stage === 1,
				showArrow: idx === 0,
				clozePrompt: cfg.stage === 3 ? pickClozePrompt(p, s3Idx++) : undefined,
				userPaths: [],
				strokeScores: [],
				avgScore: 0,
				usedHint: false,
				completed: false
			}));
		}

		if (mode === 15) {
			// 15 cells: Cells 1-3 (GĐ1 50%) | Cells 4-9 (GĐ2 35% -> 25% -> 18% -> 10% -> 5% -> 0%) | Cells 10-15 (GĐ3)
			const stage2Opacities = [0.35, 0.25, 0.18, 0.1, 0.05, 0.0];
			const list: CopybookCellItem[] = [];
			let s3Idx = 0;
			for (let idx = 0; idx < 15; idx++) {
				const stage: ScaffoldingStage = idx < 3 ? 1 : idx < 9 ? 2 : 3;
				const opacity =
					stage === 1 ? 0.5 : stage === 2 ? (stage2Opacities[idx - 3] ?? 0) : 0.0;
				list.push({
					index: idx,
					stage,
					ghostOpacity: opacity,
					showNumbers: stage === 1,
					showArrow: idx === 0,
					clozePrompt: stage === 3 ? pickClozePrompt(p, s3Idx++) : undefined,
					userPaths: [],
					strokeScores: [],
					avgScore: 0,
					usedHint: false,
					completed: false
				});
			}
			return list;
		}

		// Canonical 10 cells (Default):
		// GĐ 1 (Ô 1-2): 50% + numbers #F5B800/#1C1917 (Ô 1 has dashed direction arrow; Ô 2 turns arrow off!)
		// GĐ 2 (Ô 3-6): 35% -> 20% -> 10% -> 0%
		// GĐ 3 (Ô 7-10): Memory Curtain + Rotating Cloze Compound Prompts
		const stage2Opacities10 = [0.35, 0.2, 0.1, 0.0];
		const list10: CopybookCellItem[] = [];
		let s3Idx = 0;
		for (let idx = 0; idx < 10; idx++) {
			const stage: ScaffoldingStage = idx < 2 ? 1 : idx < 6 ? 2 : 3;
			const opacity =
				stage === 1 ? 0.5 : stage === 2 ? (stage2Opacities10[idx - 2] ?? 0) : 0.0;
			list10.push({
				index: idx,
				stage,
				ghostOpacity: opacity,
				showNumbers: stage === 1,
				showArrow: idx === 0,
				clozePrompt: stage === 3 ? pickClozePrompt(p, s3Idx++) : undefined,
				userPaths: [],
				strokeScores: [],
				avgScore: 0,
				usedHint: false,
				completed: false
			});
		}
		return list10;
	}

	function cancelPendingScrollRaf() {
		if (scrollRafId !== null && typeof cancelAnimationFrame === 'function') {
			cancelAnimationFrame(scrollRafId);
			scrollRafId = null;
		}
	}

	function clearTransientHints() {
		if (flashTimer) {
			clearTimeout(flashTimer);
			flashTimer = null;
		}
		if (peekTimer) {
			clearTimeout(peekTimer);
			peekTimer = null;
		}
		cancelPendingScrollRaf();
		flashHintStroke = false;
		peekFullGhost = false;
	}

	function scrollActiveDirectCellIntoView() {
		if (!browser || layoutMode !== 'direct_grid') return;
		cancelPendingScrollRaf();
		scrollRafId = requestAnimationFrame(() => {
			scrollRafId = null;
			const el = directGridContainer?.querySelector<HTMLElement>('[data-active-copybook-cell="true"]');
			el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
		});
	}

	function resetCopybook(p: KanjiPracticeProfile, mode: CopybookCellCountMode) {
		clearTransientHints();
		cells = buildScaffoldingRow(p, mode);
		activeCellIdx = 0;
		currentStrokeIdx = 0;
		activeUserPaths = [];
		activeStrokeScores = [];
		consecutiveMisses = 0;
		activeStrokeMisses = 0;
		stage3HintsUsed = 0;
		activeCellUsedHint = false;
		isRowCompleted = false;
		derivedFsrsGrade = null;
		feedbackToast = null;
	}

	// Re-initialize row whenever target Kanji profile or cellCountMode changes
	$effect(() => {
		const targetProfile = profile;
		const mode = cellCountMode;
		resetCopybook(targetProfile, mode);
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

	const strokes = $derived(profile.vg.strokes);
	const activeCell = $derived(cells[activeCellIdx] ?? null);
	const expectedStroke = $derived(strokes[currentStrokeIdx] ?? null);
	const remainingStrokes = $derived(strokes.slice(currentStrokeIdx + 1));

	// Memory Curtain activates whenever learner enters Stage 3 (Cells 7-10) and lifts upon completing the row!
	const memoryCurtainActive = $derived(
		!isRowCompleted && cellCountMode !== 'infinite' && activeCell?.stage === 3
	);

	function resolveCellGhostOpacity(cell: CopybookCellItem): number {
		if (cellCountMode === 'infinite') {
			if (zenGhostOpacity === 0) return 0;
			return cell.index === 0 ? 0.5 : zenGhostOpacity;
		}
		return cell.ghostOpacity;
	}

	const effectiveGhostOpacity = $derived.by(() => {
		if (peekFullGhost) return 0.42;
		if (!activeCell) return 0;
		return resolveCellGhostOpacity(activeCell);
	});

	const completedCellsCount = $derived(cells.filter((c) => c.completed).length);
	const rowOverallAccuracy = $derived.by(() => {
		const done = cells.filter((c) => c.completed);
		if (done.length === 0) return 0;
		return Math.round(done.reduce((sum, c) => sum + c.avgScore, 0) / done.length);
	});

	function strokeTemplateColor(stroke: KanjiStrokeVector): string {
		if (!colorByPart) return '#78716C';
		if (stroke.partGroup === 'radical') return '#B47B00'; // Bộ thủ chính (Vàng hổ phách)
		if (stroke.partGroup === 'phonetic') return '#9A3412'; // Thanh phù gợi âm (Chu sa ấm)
		return '#44403C';
	}

	function setGradingMode(nextProfile: GradingProfile) {
		uiPrefs.setGradingProfile(nextProfile);
	}

	function triggerSingleStrokeFlash() {
		flashHintStroke = true;
		if (flashTimer) clearTimeout(flashTimer);
		flashTimer = setTimeout(() => {
			flashHintStroke = false;
			flashTimer = null;
		}, 1200);
	}

	function handleHintOrPeek() {
		if (isRowCompleted || !activeCell || strokes.length === 0) return;

		if (activeCell.stage === 3) {
			if (peekFullGhost) return;
			// Stage 3: 1.5s full-glyph peek + append +1 compensatory blind cell at end of row!
			stage3HintsUsed += 1;
			activeCellUsedHint = true;
			peekFullGhost = true;
			if (peekTimer) clearTimeout(peekTimer);
			peekTimer = setTimeout(() => {
				peekFullGhost = false;
				peekTimer = null;
			}, 1500);

			// Cap compensatory blind cells at +4 so row never grows unboundedly
			const currentBonusCount = cells.filter((c) => c.isBonusBlindCell).length;
			if (currentBonusCount < 4) {
				const newIndex = cells.length;
				const stage3CountSoFar = cells.filter((c) => c.stage === 3).length;
				const bonusCell: CopybookCellItem = {
					index: newIndex,
					stage: 3,
					ghostOpacity: 0.0,
					showNumbers: false,
					showArrow: false,
					clozePrompt: pickClozePrompt(profile, stage3CountSoFar),
					isBonusBlindCell: true,
					userPaths: [],
					strokeScores: [],
					avgScore: 0,
					usedHint: false,
					completed: false
				};
				cells = [...cells, bonusCell];
				feedbackToast = {
					kind: 'warn',
					message:
						'Đã mở thoáng mẫu 1.5s — hệ thống tự cộng bù +1 ô chép mù ở cuối hàng để khắc sâu trí nhớ!'
				};
			} else {
				feedbackToast = {
					kind: 'warn',
					message: 'Đang hiển thị thoáng bóng mẫu trong 1.5 giây.'
				};
			}
			return;
		}

		// Stage 1-2 (and Zen Infinite): Flash current expected stroke for 1.2s
		activeCellUsedHint = true;
		if (cellCountMode === 'infinite' && zenGhostOpacity === 0) {
			stage3HintsUsed += 1;
		}
		triggerSingleStrokeFlash();
	}

	function undoLastStroke() {
		if (isRowCompleted || currentStrokeIdx <= 0) return;
		currentStrokeIdx -= 1;
		activeUserPaths = activeUserPaths.slice(0, -1);
		activeStrokeScores = activeStrokeScores.slice(0, -1);
		consecutiveMisses = 0;
		activeStrokeMisses = 0;
		feedbackToast = null;
	}

	function clearCurrentCell() {
		if (isRowCompleted) return;
		clearTransientHints();
		currentStrokeIdx = 0;
		activeUserPaths = [];
		activeStrokeScores = [];
		consecutiveMisses = 0;
		activeStrokeMisses = 0;
		feedbackToast = null;
	}

	async function completeZenInfiniteSession() {
		if (cellCountMode !== 'infinite' || isRowCompleted) return;
		const doneCells = cells.filter((c) => c.completed);
		if (doneCells.length === 0) return;

		clearTransientHints();
		const normalizedDone = doneCells.map((c, idx) => ({ ...c, index: idx }));
		cells = normalizedDone;
		isRowCompleted = true;

		const overallAvg = Math.round(
			normalizedDone.reduce((s, c) => s + c.avgScore, 0) / Math.max(normalizedDone.length, 1)
		);

		// Only derive & grade FSRS when practicing pure 0% Blind Zen recall across >= 3 cells;
		// otherwise log the Zen tracing session without overwriting Stage-3 blind recall FSRS!
		if (zenGhostOpacity === 0 && normalizedDone.length >= 3) {
			let fsrsRating = deriveFsrsRatingFromCopybook({
				totalCells: normalizedDone.length,
				completedCells: normalizedDone.length,
				stage3AvgAccuracy: overallAvg,
				stage3HintsUsed
			});
			if (browser) {
				try {
					fsrsRating = await recordKanjiCopybookResult({
						kanji: profile.char,
						totalCells: normalizedDone.length,
						completedCells: normalizedDone.length,
						stage3AvgAccuracy: overallAvg,
						stage3HintsUsed
					});
				} catch {
					// Fallback to derived rating
				}
			}
			derivedFsrsGrade = fsrsRating;
			feedbackToast = {
				kind: 'ok',
				message: `Đã hoàn tất & lưu phiên Zen chép mù ${normalizedDone.length} ô chữ 「${profile.char}」 (${overallAvg}%)!`
			};
			onRowCompleted?.({
				kanji: profile.char,
				totalCells: normalizedDone.length,
				overallAccuracy: overallAvg,
				stage3Accuracy: overallAvg,
				stage3HintsUsed,
				fsrsGrade: fsrsRating
			});
			return;
		}

		if (browser && typeof indexedDB !== 'undefined') {
			const nowIso = new Date().toISOString();
			try {
				await duroDb.kanjiCopybookSessions.put({
					id: makeSessionLogId(),
					kanji: profile.char,
					sourceMode: 'studio_free',
					status: 'completed',
					completedCells: normalizedDone.length,
					totalCells: normalizedDone.length,
					stage3AvgAccuracy: overallAvg,
					stage3HintsUsed,
					derivedFsrsRating: null,
					linkedCardId: null,
					createdAt: nowIso,
					updatedAt: nowIso,
					syncedAt: null,
					activeNum: 1,
					syncPending: 1
				});
			} catch {
				// Ignore offline DB initialization race
			}
		}

		derivedFsrsGrade = null;
		feedbackToast = {
			kind: 'ok',
			message: `Đã lưu phiên tập chép Zen (${normalizedDone.length} ô chữ 「${profile.char}」 · độ chuẩn ${overallAvg}%)!`
		};
		onRowCompleted?.({
			kanji: profile.char,
			totalCells: normalizedDone.length,
			overallAccuracy: overallAvg,
			stage3Accuracy: overallAvg,
			stage3HintsUsed,
			fsrsGrade: 3
		});
	}

	async function finalizeEntireRow(updatedCells: CopybookCellItem[]) {
		clearTransientHints();
		isRowCompleted = true;
		const completedList = updatedCells.filter((c) => c.completed);
		const stage3Cells = completedList.filter((c) => c.stage === 3);
		const stage3Avg =
			stage3Cells.length > 0
				? Math.round(stage3Cells.reduce((s, c) => s + c.avgScore, 0) / stage3Cells.length)
				: Math.round(
						completedList.reduce((s, c) => s + c.avgScore, 0) / Math.max(completedList.length, 1)
					);
		const overallAvg = Math.round(
			completedList.reduce((s, c) => s + c.avgScore, 0) / Math.max(completedList.length, 1)
		);

		let fsrsRating = deriveFsrsRatingFromCopybook({
			totalCells: updatedCells.length,
			completedCells: completedList.length,
			stage3AvgAccuracy: stage3Avg,
			stage3HintsUsed
		});

		if (browser) {
			try {
				fsrsRating = await recordKanjiCopybookResult({
					kanji: profile.char,
					totalCells: updatedCells.length,
					completedCells: completedList.length,
					stage3AvgAccuracy: stage3Avg,
					stage3HintsUsed
				});
			} catch {
				// Keep computed rating if Dexie database hasn't initialized yet
			}
		}

		derivedFsrsGrade = fsrsRating;
		feedbackToast = {
			kind: 'ok',
			message: `Tuyệt vời! Rèm che Trí nhớ đã mở — bạn đã hoàn thành trọn ${updatedCells.length} ô chữ 「${profile.char}」 (${profile.sinoVietnamese}) với độ chuẩn ${overallAvg}%!`
		};

		onRowCompleted?.({
			kanji: profile.char,
			totalCells: updatedCells.length,
			overallAccuracy: overallAvg,
			stage3Accuracy: stage3Avg,
			stage3HintsUsed,
			fsrsGrade: fsrsRating
		});
	}

	async function commitAcceptedStroke(committedPath: string, effectiveStrokeScore: number) {
		if (!activeCell || strokes.length === 0) return;

		consecutiveMisses = 0;
		activeStrokeMisses = 0;
		feedbackToast = null;

		const nextPaths = [...activeUserPaths, committedPath];
		const nextScores = [...activeStrokeScores, effectiveStrokeScore];
		activeUserPaths = nextPaths;
		activeStrokeScores = nextScores;
		currentStrokeIdx += 1;

		if (typeof navigator !== 'undefined' && 'vibrate' in navigator && currentStrokeIdx >= strokes.length) {
			try {
				navigator.vibrate(10);
			} catch {
				// Ignore
			}
		}

		// Cell completed!
		if (currentStrokeIdx >= strokes.length) {
			const avgCellScore = Math.round(
				nextScores.reduce((acc, s) => acc + s, 0) / Math.max(nextScores.length, 1)
			);

			let nextCells = cells.map((c, idx) =>
				idx === activeCellIdx
					? {
							...c,
							userPaths: nextPaths,
							strokeScores: nextScores,
							avgScore: avgCellScore,
							usedHint: activeCellUsedHint,
							completed: true
						}
					: c
			);

			// Contextual ja-JP Web Speech Audio Priming
			if (autoSpeakOnCellDone) {
				if (activeCell.stage === 3 && activeCell.clozePrompt) {
					speakJapaneseText(activeCell.clozePrompt.word);
				} else {
					const primaryReading =
						profile.onyomi[0] ??
						profile.kunyomi[0]?.replace(/\./g, '') ??
						profile.clozePrompts[0]?.word ??
						profile.char;
					const primaryWord = profile.clozePrompts[0]?.word ?? '';
					speakJapaneseText(primaryWord ? `${primaryReading}、${primaryWord}` : primaryReading);
				}
			}

			// Zen Infinite mode: append 5 more cells whenever fewer than 2 incomplete cells remain
			const remainingIncomplete = nextCells.filter((c) => !c.completed).length;
			if (cellCountMode === 'infinite' && remainingIncomplete <= 1) {
				const startIdx = nextCells.length;
				const appended: CopybookCellItem[] = Array.from({ length: 5 }, (_, k) => ({
					index: startIdx + k,
					stage: 2,
					ghostOpacity: zenGhostOpacity,
					showNumbers: false,
					showArrow: false,
					userPaths: [],
					strokeScores: [],
					avgScore: 0,
					usedHint: false,
					completed: false
				}));
				nextCells = [...nextCells, ...appended];
			}

			cells = nextCells;

			const nextIncompleteAfter = nextCells.findIndex(
				(c, idx) => idx > activeCellIdx && !c.completed
			);
			const firstIncompleteAny =
				nextIncompleteAfter !== -1 ? nextIncompleteAfter : nextCells.findIndex((c) => !c.completed);

			if (firstIncompleteAny !== -1) {
				clearTransientHints();
				activeCellIdx = firstIncompleteAny;
				currentStrokeIdx = 0;
				activeUserPaths = [];
				activeStrokeScores = [];
				activeCellUsedHint = false;
				activeStrokeMisses = 0;
				consecutiveMisses = 0;
				scrollActiveDirectCellIntoView();
			} else {
				await finalizeEntireRow(nextCells);
			}
		}
	}

	async function handleStrokeGraded(res: StrokeGradeResult) {
		if (!activeCell || strokes.length === 0) return;

		if (res.passed) {
			const missPenalty = Math.min(35, activeStrokeMisses * 15);
			const effectiveStrokeScore = Math.max(40, res.score - missPenalty);
			const committedPath =
				gradingProfile === 'lenient' && expectedStroke ? expectedStroke.svgPath : res.userSvgPath;
			await commitAcceptedStroke(committedPath, effectiveStrokeScore);
		} else {
			consecutiveMisses += 1;
			activeStrokeMisses += 1;
			feedbackToast = {
				kind: 'error',
				message: res.feedbackVi
			};

			// Stage 2 & 3 (and Blind Zen) Rescue Rule: after 2 consecutive misses on the same stroke, flash ONLY that stroke for 1.2s
			if (consecutiveMisses >= 2) {
				activeCellUsedHint = true;
				if (activeCell.stage === 3 || (cellCountMode === 'infinite' && zenGhostOpacity === 0)) {
					stage3HintsUsed += 1;
				}
				triggerSingleStrokeFlash();
			}
		}
	}

	function handleJumpToCell(targetIdx: number) {
		// Prevent jumping ahead during progressive 3-stage scaffolding except in infinite Zen mode
		if (isRowCompleted || targetIdx === activeCellIdx) return;
		if (cellCountMode !== 'infinite') return;

		const firstIncomplete = cells.findIndex((c) => !c.completed);
		const maxAllowedIdx = firstIncomplete === -1 ? cells.length - 1 : firstIncomplete;
		if (targetIdx > maxAllowedIdx) return;

		if (cells[targetIdx]?.completed) {
			cells = cells.map((c, idx) =>
				idx === targetIdx
					? {
							...c,
							userPaths: [],
							strokeScores: [],
							avgScore: 0,
							usedHint: false,
							completed: false
						}
					: c
			);
		}
		activeCellIdx = targetIdx;
		clearCurrentCell();
		scrollActiveDirectCellIntoView();
	}

	async function skipCurrentStroke() {
		if (isRowCompleted || !activeCell || !expectedStroke || strokes.length === 0) return;
		const skippedNum = currentStrokeIdx + 1;
		activeCellUsedHint = true;
		if (activeCell.stage === 3 || (cellCountMode === 'infinite' && zenGhostOpacity === 0)) {
			stage3HintsUsed += 1;
		}
		await commitAcceptedStroke(expectedStroke.svgPath, 55);
		if (!isRowCompleted) {
			feedbackToast = {
				kind: 'warn',
				message: `Đã tự điền nét #${skippedNum} để bạn tiếp tục luyện các nét còn lại.`
			};
		}
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			clearTransientHints();
			feedbackToast = null;
		}
	}

	function openAiMnemonicHelper() {
		aiDrawer.openExplain({
			mode: 'micro_tutor',
			targetType: 'kanji',
			targetText: profile.char,
			customQuestionVi: `Giải thích triết tự bộ thủ, quy tắc âm Hán Việt (${profile.sinoVietnamese}) sang âm On và mẹo tránh viết nhầm chữ ${profile.char}.`
		});
	}

	function fsrsGradeLabel(grade: number | null): { text: string; classes: string } {
		switch (grade) {
			case 4:
				return {
					text: 'FSRS: Easy (Khắc sâu xuất sắc)',
					classes: 'border border-brand-yellow bg-brand-yellow text-text-on-yellow'
				};
			case 3:
				return {
					text: 'FSRS: Good (Nhớ vững)',
					classes: 'border border-brand-yellow/70 bg-bg-yellow-tint text-text-on-yellow'
				};
			case 2:
				return {
					text: 'FSRS: Hard (Cần ôn sớm)',
					classes: 'border border-border-strong bg-bg-surface text-text-primary'
				};
			case 1:
				return { text: 'FSRS: Again (Ưu tiên tập chép lại)', classes: 'bg-error-bg text-error-fg' };
			default:
				return { text: 'Đã lưu tiến độ', classes: 'bg-bg-yellow-tint text-text-on-yellow' };
		}
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#snippet gridGuideLines(style: GenkouyoushiGridStyle)}
	{#if style === 'ta' || style === 'kome'}
		<line
			x1="54.5"
			y1="0"
			x2="54.5"
			y2="109"
			stroke="#EDE6D6"
			stroke-width="0.95"
			stroke-dasharray="3 3"
		/>
		<line
			x1="0"
			y1="54.5"
			x2="109"
			y2="54.5"
			stroke="#EDE6D6"
			stroke-width="0.95"
			stroke-dasharray="3 3"
		/>
	{/if}
	{#if style === 'kome'}
		<line
			x1="0"
			y1="0"
			x2="109"
			y2="109"
			stroke="#EDE6D6"
			stroke-width="0.75"
			stroke-dasharray="2.5 3.5"
			opacity="0.7"
		/>
		<line
			x1="109"
			y1="0"
			x2="0"
			y2="109"
			stroke="#EDE6D6"
			stroke-width="0.75"
			stroke-dasharray="2.5 3.5"
			opacity="0.7"
		/>
	{/if}
{/snippet}

<div class="space-y-4">
	<!-- SVG Marker Defs for Stage-1 Dashed Direction Arrow (WCAG AAA dark-on-yellow) -->
	<svg width="0" height="0" class="sr-only" aria-hidden="true">
		<defs>
			<marker
				id="duro-kanji-dir-arrow"
				viewBox="0 0 10 10"
				refX="7"
				refY="5"
				markerWidth="5"
				markerHeight="5"
				orient="auto-start-reverse"
			>
				<path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#B47B00" />
			</marker>
		</defs>
	</svg>

	<!-- 1. Top Control Strip: Cell Count (5 / 10 / 15 / ∞), Grid Style (田 / 米 / Trơn), Layout Mode, PDF -->
	<div
		class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-default bg-bg-surface px-4 py-3 shadow-card"
	>
		<!-- Number of cells selector -->
		<div class="flex flex-wrap items-center gap-1.5">
			<span class="mr-1 text-xs font-semibold text-text-secondary">Số ô chép:</span>
			{#each [
				{ value: 5 as const, label: '5 ô' },
				{ value: 10 as const, label: '10 ô (Chuẩn)' },
				{ value: 15 as const, label: '15 ô' },
				{ value: 'infinite' as const, label: 'Tự do ∞' }
			] as opt (opt.value)}
				<button
					type="button"
					onclick={() => (cellCountMode = opt.value)}
					class="cursor-pointer rounded-xl px-3 py-1.5 text-xs font-bold transition-all {cellCountMode ===
					opt.value
						? 'bg-brand-yellow text-text-on-yellow shadow-xs'
						: 'border border-border-default bg-bg-subtle text-text-secondary hover:border-border-strong hover:text-text-primary'}"
				>
					{opt.label}
				</button>
			{/each}
		</div>

		<!-- Grid Guide + Radical Color + Layout Switcher + Print PDF -->
		<div class="flex flex-wrap items-center gap-2">
			<!-- Grid selector: 田 / 米 / Trơn -->
			<div
				class="inline-flex items-center rounded-xl border border-border-default bg-bg-subtle p-0.5"
				role="group"
				aria-label="Chọn kiểu đường kẻ ô ly"
			>
				{#each [
					{ id: 'ta' as const, label: '田 Điền' },
					{ id: 'kome' as const, label: '米 Mễ' },
					{ id: 'blank' as const, label: 'Ô trơn' }
				] as g (g.id)}
					<button
						type="button"
						onclick={() => (gridStyle = g.id)}
						class="cursor-pointer rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors {gridStyle ===
						g.id
							? 'bg-brand-yellow text-text-on-yellow'
							: 'text-text-secondary hover:text-text-primary'}"
					>
						{g.label}
					</button>
				{/each}
			</div>

			<!-- Radical & Phonetic Highlight Toggle -->
			<button
				type="button"
				onclick={() => (colorByPart = !colorByPart)}
				class="flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors {colorByPart
					? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
					: 'border-border-default bg-bg-subtle text-text-secondary hover:text-text-primary'}"
				title="Tô màu phân tách Bộ thủ (vàng hổ phách) và Thanh phù (chu sa ấm)"
			>
				<Palette class="h-3.5 w-3.5" strokeWidth={1.8} />
				Bộ thủ & Thanh phù
			</button>

			<!-- Layout Mode: Magnified Synced Pad vs Direct-on-Grid Tablet/iPad -->
			<button
				type="button"
				onclick={() =>
					(layoutMode = layoutMode === 'magnified' ? 'direct_grid' : 'magnified')}
				class="flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors {layoutMode ===
				'direct_grid'
					? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
					: 'border-border-default bg-bg-subtle text-text-secondary hover:text-text-primary'}"
				title="Chuyển giữa Khung viết phóng đại và Viết trực tiếp lên hàng ô lớn (iPad/Tablet)"
			>
				{#if layoutMode === 'magnified'}
					<Grid2x2 class="h-3.5 w-3.5" strokeWidth={1.8} />
					Viết trực tiếp ô lớn (iPad)
				{:else}
					<Maximize2 class="h-3.5 w-3.5" strokeWidth={1.8} />
					Khung phóng đại chuẩn
				{/if}
			</button>

			{#if onOpenPrintModal}
				<button
					type="button"
					onclick={onOpenPrintModal}
					class="flex cursor-pointer items-center gap-1.5 rounded-xl bg-brand-yellow px-3 py-1.5 text-xs font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow-hover"
				>
					<Printer class="h-3.5 w-3.5" strokeWidth={1.8} />
					Xuất PDF A4
				</button>
			{/if}
		</div>
	</div>

	<!-- 2.Kanji Context & Stage-3 Cloze Prompt Card (Masks Target Glyph when Memory Curtain is Active!) -->
	<div
		class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-card transition-colors sm:p-5"
	>
		<div class="flex flex-col justify-between gap-4 md:flex-row md:items-center">
			<div class="flex items-start gap-4">
				<!-- Big Kanji Box or Masked [ ? ] Box in Stage 3 -->
				<div
					class="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border-2 font-jp text-3xl font-bold transition-all {memoryCurtainActive
						? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
						: 'border-border-strong bg-bg-canvas text-text-primary'}"
				>
					{memoryCurtainActive ? '?' : profile.char}
				</div>

				<div class="space-y-1">
					<div class="flex flex-wrap items-center gap-2">
						<span
							data-hanviet-badge
							class="rounded-full bg-brand-yellow px-2.5 py-0.5 text-xs font-extrabold tracking-wide text-text-on-yellow"
						>
							{profile.sinoVietnamese}
						</span>
						<span
							class="rounded-full border border-border-default bg-bg-subtle px-2 py-0.5 text-[11px] font-bold text-text-secondary"
						>
							JLPT {profile.jlptLevel} · {profile.vg.strokeCount} nét
						</span>
						<span class="text-sm font-bold text-text-primary">
							{profile.meaningVi}
						</span>
					</div>

					<div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-secondary">
						{#if profile.onyomi.length > 0}
							<span>
								<strong class="text-text-primary">On:</strong>
								<span class="font-jp">{profile.onyomi.join(' · ')}</span>
							</span>
						{/if}
						{#if profile.kunyomi.length > 0}
							<span>
								<strong class="text-text-primary">Kun:</strong>
								<span class="font-jp">{profile.kunyomi.join(' · ')}</span>
							</span>
						{/if}
						<span>
							<strong class="text-[#854D0E]">Bộ thủ:</strong>
							{memoryCurtainActive ? 'Đã ẩn khi chép mù' : profile.radicalNameVi}
						</span>
						{#if profile.phoneticComponent && !memoryCurtainActive}
							<span>
								<strong class="text-[#9A3412]">Thanh phù:</strong>
								<span class="font-jp font-semibold">{profile.phoneticComponent}</span>
							</span>
						{/if}
					</div>

					{#if profile.mnemonicVi && !memoryCurtainActive}
						<p class="inline-flex items-start gap-1.5 text-xs text-text-muted">
							<Lightbulb class="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} />
							<span>{profile.mnemonicVi}</span>
						</p>
					{/if}
				</div>
			</div>

			<!-- Audio & AI Micro-Tutor Actions -->
			<div class="flex flex-wrap items-center gap-2">
				<button
					type="button"
					onclick={() => {
						const word =
							activeCell?.clozePrompt?.word ?? profile.clozePrompts[0]?.word ?? profile.char;
						speakJapaneseText(word);
					}}
					class="flex cursor-pointer items-center gap-1.5 rounded-xl border border-border-default bg-bg-subtle px-3 py-2 text-xs font-semibold text-text-primary transition-colors hover:border-brand-yellow"
				>
					<Volume2 class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} />
					Nghe phát âm
				</button>

				<button
					type="button"
					onclick={openAiMnemonicHelper}
					class="flex cursor-pointer items-center gap-1.5 rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3 py-2 text-xs font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow"
				>
					<Sparkles class="h-4 w-4" strokeWidth={1.8} />
					Hỏi Duro AI chiết tự
				</button>
			</div>
		</div>

		<!-- Stage-3 Dynamic Cloze Prompt Banner -->
		{#if memoryCurtainActive && activeCell?.clozePrompt}
			<div
				class="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-yellow bg-bg-yellow-tint px-4 py-3"
			>
				<div>
					<div class="flex flex-wrap items-center gap-2">
						<span
							class="rounded-full bg-brand-yellow px-2 py-0.5 text-[10px] font-extrabold text-text-on-yellow uppercase"
						>
							Giai đoạn 3 · Đề bài Ô {activeCell.index + 1}
							{activeCell.isBonusBlindCell ? '(Ô bù)' : ''}
						</span>
						<span class="inline-flex items-center gap-1 text-xs font-semibold text-text-on-yellow">
							<Lock class="h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} />
							Rèm che Trí nhớ đang bật — Hãy nhớ lại chữ 「{profile.sinoVietnamese}」 để điền vào từ ghép:
						</span>
					</div>
					<p class="mt-1.5 font-jp text-lg font-bold text-text-on-yellow">
						{activeCell.clozePrompt.clozeDisplay}
						{#if activeCell.clozePrompt.readingHiragana}
							<span class="ml-2 text-sm font-medium">
								— {activeCell.clozePrompt.readingHiragana}
							</span>
						{/if}
						<span data-hanviet-badge class="ml-2 text-xs font-extrabold text-brand-yellow-text">
							[{activeCell.clozePrompt.sinoVietnamese}]
						</span>
						<span class="ml-2 font-sans text-sm font-semibold">
							— {activeCell.clozePrompt.meaningVi}
						</span>
					</p>
				</div>

				<button
					type="button"
					onclick={handleHintOrPeek}
					disabled={peekFullGhost || strokes.length === 0}
					class="flex cursor-pointer items-center gap-1.5 rounded-xl border border-brand-yellow-text/40 bg-bg-surface px-3 py-2 text-xs font-bold text-text-primary transition-colors hover:bg-bg-yellow-soft disabled:cursor-not-allowed disabled:opacity-60"
				>
					<Eye class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
					Xem thoáng mẫu 1.5s (+1 ô mù)
				</button>
			</div>
		{/if}
	</div>

	<!-- 3. Stage Progress Legend + Genkouyoushi Copybook Ribbon (or Direct Large Grid for iPad/Tablet) -->
	<div class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-card sm:p-5">
		<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
			<div class="flex flex-wrap items-center gap-2 text-xs">
				<span class="font-bold text-text-primary">
					Dải Vở Tập Chép ({completedCellsCount}/{cells.length} ô):
				</span>
				{#if cellCountMode !== 'infinite'}
					<span
						class="rounded-full px-2.5 py-0.5 font-semibold {activeCell?.stage === 1 && !isRowCompleted
							? 'bg-brand-yellow text-text-on-yellow'
							: 'bg-bg-subtle text-text-secondary'}"
					>
						GĐ 1: Tập tô dẫn đường (50%)
					</span>
					<span
						class="rounded-full px-2.5 py-0.5 font-semibold {activeCell?.stage === 2 && !isRowCompleted
							? 'bg-brand-yellow text-text-on-yellow'
							: 'bg-bg-subtle text-text-secondary'}"
					>
						GĐ 2: Mờ dần (35% → 0%)
					</span>
					<span
						class="rounded-full px-2.5 py-0.5 font-semibold {activeCell?.stage === 3 && !isRowCompleted
							? 'bg-brand-yellow text-text-on-yellow'
							: 'bg-bg-subtle text-text-secondary'}"
					>
						GĐ 3: Chép nhớ ngữ cảnh + Rèm che
					</span>
				{:else}
					<div class="flex flex-wrap items-center gap-1.5">
						<span class="text-text-secondary">Bóng mờ Zen:</span>
						{#each [
							{ v: 0.45, label: '45%' },
							{ v: 0.2, label: '20%' },
							{ v: 0.0, label: '0% (Mù)' }
						] as zg (zg.v)}
							<button
								type="button"
								onclick={() => (zenGhostOpacity = zg.v)}
								class="cursor-pointer rounded-lg px-2 py-0.5 text-[11px] font-bold {zenGhostOpacity ===
								zg.v
									? 'bg-brand-yellow text-text-on-yellow'
									: 'bg-bg-subtle text-text-secondary'}"
							>
								{zg.label}
							</button>
						{/each}

						{#if !isRowCompleted && completedCellsCount >= 1}
							<button
								type="button"
								onclick={completeZenInfiniteSession}
								class="ml-1 flex cursor-pointer items-center gap-1 rounded-lg bg-text-primary px-2.5 py-1 text-[11px] font-bold text-bg-canvas transition-opacity hover:opacity-90"
							>
								<CheckCircle2 class="h-3.5 w-3.5 text-brand-yellow" strokeWidth={1.8} />
								Hoàn tất phiên Zen ({completedCellsCount} ô)
							</button>
						{/if}
					</div>
				{/if}
			</div>

			{#if colorByPart}
				<div class="flex items-center gap-3 text-[11px] font-semibold">
					<span class="flex items-center gap-1 text-[#854D0E]">
						<span class="inline-block h-2.5 w-2.5 rounded-full bg-[#B47B00]"></span>
						Bộ thủ (Vàng hổ phách)
					</span>
					<span class="flex items-center gap-1 text-[#9A3412]">
						<span class="inline-block h-2.5 w-2.5 rounded-full bg-[#9A3412]"></span>
						Thanh phù (Chu sa ấm)
					</span>
				</div>
			{/if}
		</div>

		{#if strokes.length === 0}
			<div
				role="status"
				class="flex items-start gap-3 rounded-xl border border-brand-yellow/60 bg-bg-yellow-tint p-4 text-xs text-text-primary"
			>
				<AlertCircle class="mt-0.5 h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} />
				<div>
					<p class="font-bold">
						Chữ 「{profile.char}」 hiện chưa có dữ liệu vector nét viết KanjiVG ngoại tuyến.
					</p>
					<p class="mt-1 text-text-secondary">
						Bạn vẫn có thể bấm <strong>Xuất PDF A4</strong> ở góc trên để in tờ tập chép cho chữ này, hoặc kết nối tới máy chủ từ điển để tải đầy đủ tọa độ nét chuẩn MEXT.
					</p>
				</div>
			</div>
		{:else if layoutMode === 'magnified'}
			<!-- MODE A: Compact Horizontal Synced Copybook Ribbon + Magnified Central Writing Pad -->
			<div class="flex flex-wrap gap-2 pb-1">
				{#each cells as cell (cell.index)}
					{@const isCurrent = !isRowCompleted && cell.index === activeCellIdx}
					{@const isCurtained = memoryCurtainActive && cell.completed}
					{@const cellPreviewOpacity = resolveCellGhostOpacity(cell)}
					<button
						type="button"
						onclick={() => handleJumpToCell(cell.index)}
						disabled={!isRowCompleted && cellCountMode !== 'infinite'}
						data-active-copybook-cell={isCurrent ? 'true' : undefined}
						class="relative flex h-16 w-16 shrink-0 flex-col items-center justify-center overflow-hidden rounded-xl border transition-all sm:h-[68px] sm:w-[68px] {isCurrent
							? 'border-2 border-brand-yellow bg-bg-canvas shadow-focus-yellow'
							: cell.completed
								? 'border-success-fg/45 bg-bg-canvas'
								: 'border-border-strong bg-bg-subtle/70'}"
					>
						<span class="sr-only">Ô tập chép số {cell.index + 1} </span>
						<!-- Mini Genkouyoushi Cell Preview -->
						<svg viewBox="0 0 109 109" class="h-full w-full" aria-hidden="true">
							{@render gridGuideLines(gridStyle)}

							{#if isCurrent}
								{#if effectiveGhostOpacity > 0}
									<g style="opacity: {effectiveGhostOpacity}">
										{#each strokes as s (s.index)}
											<path
												d={s.svgPath}
												fill="none"
												stroke={strokeTemplateColor(s)}
												stroke-width="4.5"
												stroke-linecap="round"
												stroke-linejoin="round"
											/>
										{/each}
									</g>
								{/if}
								{#each activeUserPaths as d, pIdx (pIdx)}
									<path
										{d}
										fill="none"
										stroke="#1C1917"
										stroke-width="4.8"
										stroke-linecap="round"
										stroke-linejoin="round"
									/>
								{/each}
							{:else if cell.completed && !isCurtained}
								{#each cell.userPaths as d, pIdx (pIdx)}
									<path
										{d}
										fill="none"
										stroke="#1C1917"
										stroke-width="4.8"
										stroke-linecap="round"
										stroke-linejoin="round"
									/>
								{/each}
							{:else if !cell.completed && cellPreviewOpacity > 0 && !memoryCurtainActive}
								<g style="opacity: {cellPreviewOpacity * 0.75}">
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
						</svg>

						<!-- Memory Curtain Overlay on previously completed cells during Stage 3 -->
						{#if isCurtained}
							<div
								class="absolute inset-0 flex flex-col items-center justify-center bg-bg-subtle/92 backdrop-blur-xs"
								title="Rèm che Trí nhớ đang ẩn chữ đã viết để chống liếc chép vẹt"
							>
								<Lock class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} />
								<span class="mt-0.5 text-[9px] font-extrabold text-text-primary">
									Ô {cell.index + 1}
								</span>
							</div>
						{/if}

						<!-- Cell Index & Accuracy Corner Labels -->
						<span
							class="pointer-events-none absolute top-0.5 left-1 rounded px-1 text-[9px] font-bold {isCurrent
								? 'bg-brand-yellow text-text-on-yellow'
								: 'text-text-muted'}"
						>
							{cell.index + 1}{cell.isBonusBlindCell ? '+' : ''}
						</span>

						{#if cell.completed && !isCurtained}
							<span
								class="pointer-events-none absolute right-0.5 bottom-0.5 rounded bg-success-bg px-1 text-[9px] font-bold text-success-fg"
							>
								{cell.avgScore}%
							</span>
						{:else if !cell.completed}
							<span
								class="pointer-events-none absolute right-1 bottom-0.5 text-[8px] font-semibold text-text-muted"
							>
								{cell.stage === 3 || cellPreviewOpacity === 0
									? 'Mù'
									: `${Math.round(cellPreviewOpacity * 100)}%`}
							</span>
						{/if}
					</button>
				{/each}
			</div>

			<!-- Magnified Central Writing Workspace -->
			{#if !isRowCompleted && activeCell}
				{@const showActiveGuides = !(cellCountMode === 'infinite' && zenGhostOpacity === 0)}
				<div class="mt-5 grid items-start gap-6 lg:grid-cols-[336px_1fr]">
					<!-- Dual-Layer SVG + 120Hz High-DPI Pointer Canvas -->
					<div class="flex flex-col items-center">
						<div
							class="relative aspect-square w-full max-w-[328px] select-none overflow-hidden rounded-2xl border-2 border-brand-yellow bg-bg-canvas shadow-focus-yellow"
						>
							<svg
								viewBox="0 0 109 109"
								class="pointer-events-none absolute inset-0 h-full w-full"
							>
								{@render gridGuideLines(gridStyle)}

								<!-- Ghost Template Layer -->
								{#if effectiveGhostOpacity > 0}
									<g style="opacity: {effectiveGhostOpacity}">
										{#each strokes as s (s.index)}
											<path
												d={s.svgPath}
												fill="none"
												stroke={strokeTemplateColor(s)}
												stroke-width="4.4"
												stroke-linecap="round"
												stroke-linejoin="round"
											/>
										{/each}
									</g>
								{/if}

								<!-- Stage 1 Dashed Direction Arrow along Expected Stroke (Cell 1 only!) -->
								{#if activeCell.showArrow && showActiveGuides && expectedStroke}
									<path
										d={expectedStroke.svgPath}
										fill="none"
										stroke="#B47B00"
										stroke-width="1.75"
										stroke-dasharray="3.4 2.6"
										stroke-linecap="round"
										marker-end="url(#duro-kanji-dir-arrow)"
									/>
								{/if}

								<!-- Rescue Flash Highlight on Expected Stroke -->
								{#if flashHintStroke && expectedStroke}
									<path
										d={expectedStroke.svgPath}
										fill="none"
										stroke="#F5B800"
										stroke-width="5.4"
										stroke-linecap="round"
										stroke-linejoin="round"
										class="animate-pulse"
									/>
								{/if}

								<!-- Stage 1 Yellow Start-Number Badge (#F5B800 circle + #1C1917 dark text, AAA 10.4:1!) -->
								{#if ((activeCell.showNumbers && showActiveGuides) || flashHintStroke) && expectedStroke}
									{@const startPt = expectedStroke.points32[0] ?? { x: 54.5, y: 54.5 }}
									<circle
										cx={startPt.x}
										cy={startPt.y}
										r="5.6"
										fill="#F5B800"
										stroke="#FFFFFF"
										stroke-width="0.9"
									/>
									<text
										x={startPt.x}
										y={startPt.y + 2.1}
										text-anchor="middle"
										font-size="6.1"
										font-weight="800"
										fill="#1C1917"
									>
										{expectedStroke.index + 1}
									</text>
								{/if}

								<!-- User's Committed Strokes in Active Cell -->
								{#each activeUserPaths as d, sIdx (sIdx)}
									<path
										{d}
										fill="none"
										stroke="#1C1917"
										stroke-width="4.5"
										stroke-linecap="round"
										stroke-linejoin="round"
									/>
								{/each}
							</svg>

							<!-- 120Hz Wet-Ink Pointer Canvas -->
							<canvas
								use:kanjiPointerCanvas={{
									mode: 'graded',
									expectedStroke,
									remainingStrokes,
									profile: gradingProfile,
									disabled: isRowCompleted || strokes.length === 0 || currentStrokeIdx >= strokes.length,
									onStrokeGraded: handleStrokeGraded
								}}
								class="absolute inset-0 h-full w-full cursor-crosshair bg-transparent touch-none select-none"
								aria-label="Khung tập viết chữ Hán phóng đại Ô {activeCell.index + 1}"
							></canvas>
						</div>

						<p class="mt-2 text-center text-xs text-text-secondary">
							Ô đang viết: <strong class="text-text-primary">#{activeCell.index + 1}</strong> / {cells.length}
							· Nét:
							<strong class="text-text-primary">{currentStrokeIdx + 1 <= strokes.length ? currentStrokeIdx + 1 : strokes.length}</strong>
							/ {strokes.length}
						</p>
					</div>

					<!-- Right Side of Writing Pad: Pedagogical Tools, Grading Profile & Feedback -->
					<div class="space-y-4">
						<div class="rounded-2xl border border-border-default bg-bg-subtle p-4">
							<div class="flex flex-wrap items-center justify-between gap-2">
								<span class="text-xs font-bold text-text-primary">
									Chế độ chấm nét chữ viết:
								</span>
								<div
									class="inline-flex rounded-xl border border-border-default bg-bg-surface p-0.5"
								>
									<button
										type="button"
										onclick={() => setGradingMode('lenient')}
										class="cursor-pointer rounded-lg px-3 py-1 text-xs font-bold transition-colors {gradingProfile ===
										'lenient'
											? 'bg-brand-yellow text-text-on-yellow'
											: 'text-text-secondary hover:text-text-primary'}"
									>
										Dễ chịu (Tự nắn nét)
									</button>
									<button
										type="button"
										onclick={() => setGradingMode('strict')}
										class="cursor-pointer rounded-lg px-3 py-1 text-xs font-bold transition-colors {gradingProfile ===
										'strict'
											? 'bg-brand-yellow text-text-on-yellow'
											: 'text-text-secondary hover:text-text-primary'}"
									>
										Chuẩn khắt khe
									</button>
								</div>
							</div>

							<p class="mt-2 text-xs text-text-secondary">
								{#if gradingProfile === 'lenient'}
									Miễn trừ đuôi móc nhỏ <em>Hane</em> khi viết bằng chuột/điện thoại, kiểm soát chuẩn tỷ lệ nét cấu trúc (phân biệt 未/末, 土/士) và tự nắn nét đẹp chuẩn KanjiVG.
								{:else}
									Giữ nguyên nét mực bút lông thật của bạn, yêu cầu đủ đuôi móc <em>Hane</em>, góc gập vuông và tỷ lệ nét nghiêm ngặt (phân biệt 未/末, 土/士).
								{/if}
							</p>

							<div class="mt-3 flex flex-wrap items-center gap-2">
								<button
									type="button"
									onclick={undoLastStroke}
									disabled={currentStrokeIdx === 0}
									class="flex cursor-pointer items-center gap-1.5 rounded-xl border border-border-default bg-bg-surface px-3 py-2 text-xs font-semibold text-text-primary transition-colors hover:border-border-strong disabled:cursor-not-allowed disabled:opacity-45"
								>
									<Undo2 class="h-3.5 w-3.5" strokeWidth={1.8} />
									Hoàn tác nét
								</button>

								<button
									type="button"
									onclick={clearCurrentCell}
									disabled={currentStrokeIdx === 0}
									class="flex cursor-pointer items-center gap-1.5 rounded-xl border border-border-default bg-bg-surface px-3 py-2 text-xs font-semibold text-text-primary transition-colors hover:border-border-strong disabled:cursor-not-allowed disabled:opacity-45"
								>
									<Eraser class="h-3.5 w-3.5" strokeWidth={1.8} />
									Xóa ô này
								</button>

								<button
									type="button"
									onclick={handleHintOrPeek}
									disabled={activeCell.stage === 3 && peekFullGhost}
									class="flex cursor-pointer items-center gap-1.5 rounded-xl bg-bg-yellow-soft px-3 py-2 text-xs font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow disabled:cursor-not-allowed disabled:opacity-60"
								>
									{#if activeCell.stage === 3}
										<Eye class="h-3.5 w-3.5" strokeWidth={1.8} />
										Xem thoáng mẫu 1.5s (+1 ô mù)
									{:else}
										<Lightbulb class="h-3.5 w-3.5" strokeWidth={1.8} />
										Gợi ý nét #{currentStrokeIdx + 1}
									{/if}
								</button>

								{#if expectedStroke && (activeStrokeMisses >= 1 || gradingProfile === 'strict')}
									<button
										type="button"
										onclick={skipCurrentStroke}
										class="flex cursor-pointer items-center gap-1.5 rounded-xl border border-brand-yellow/70 bg-bg-surface px-3 py-2 text-xs font-bold text-text-primary transition-colors hover:bg-bg-yellow-tint"
										title="Tự điền nét đang bị kẹt để tiếp tục các nét sau"
									>
										<SkipForward class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
										Bỏ qua nét này
									</button>
								{/if}

								<button
									type="button"
									onclick={() => (autoSpeakOnCellDone = !autoSpeakOnCellDone)}
									class="flex cursor-pointer items-center gap-1.5 rounded-xl border border-border-default bg-bg-surface px-3 py-2 text-xs font-semibold text-text-secondary transition-colors hover:text-text-primary"
									title="Tự động đọc vang âm On/Kun hoặc từ ghép khi viết xong mỗi ô"
								>
									{#if autoSpeakOnCellDone}
										<Volume2 class="h-3.5 w-3.5 text-success-fg" strokeWidth={1.8} />
										Tự đọc khi xong ô: Bật
									{:else}
										<VolumeX class="h-3.5 w-3.5 text-text-muted" strokeWidth={1.8} />
										Tự đọc: Tắt
									{/if}
								</button>

								{#if cellCountMode === 'infinite' && completedCellsCount >= 1}
									<button
										type="button"
										onclick={completeZenInfiniteSession}
										class="flex cursor-pointer items-center gap-1.5 rounded-xl bg-text-primary px-3 py-2 text-xs font-bold text-bg-canvas transition-opacity hover:opacity-90"
									>
										<CheckCircle2 class="h-3.5 w-3.5 text-brand-yellow" strokeWidth={1.8} />
										Hoàn tất phiên Zen
									</button>
								{/if}
							</div>
						</div>

						<!-- Live Pedagogical Feedback Banner -->
						{#if feedbackToast}
							<div
								role="alert"
								class="rounded-xl border px-4 py-3 text-xs font-semibold {feedbackToast.kind ===
								'error'
									? 'border-error-fg/30 bg-error-bg text-error-fg'
									: feedbackToast.kind === 'warn'
										? 'border-brand-yellow bg-bg-yellow-tint text-text-on-yellow'
										: 'border-success-fg/30 bg-bg-yellow-tint text-text-on-yellow'}"
							>
								{feedbackToast.message}
							</div>
						{:else}
							<div class="rounded-xl border border-border-default bg-bg-canvas px-4 py-3 text-xs text-text-secondary">
								{#if cellCountMode === 'infinite'}
									<strong>Chế độ Tự do Zen (∞):</strong> Luyện viết thư giãn với mức bóng mờ
									<strong>{zenGhostOpacity === 0 ? '0% (Chép mù)' : `${Math.round(zenGhostOpacity * 100)}%`}</strong>.
									Khi muốn kết thúc và lưu lịch sử luyện tập, bấm <strong>Hoàn tất phiên Zen</strong>.
								{:else if activeCell.stage === 1}
									<strong>Giai đoạn 1 (Tập tô dẫn đường):</strong> Đặt bút vào chấm vàng số
									<strong class="rounded bg-brand-yellow px-1.5 py-0.5 text-text-on-yellow">
										{currentStrokeIdx + 1}
									</strong>
									{activeCell.showArrow
										? 'và kéo theo hướng mũi tên nét đứt.'
										: 'và chủ động nhớ lại chiều kéo nét vừa tập ở Ô 1.'}
								{:else if activeCell.stage === 2}
									<strong>Giai đoạn 2 (Giảm dần bóng mẫu {Math.round(activeCell.ghostOpacity * 100)}%):</strong>
									Căn cân đối 4 góc phần tư trong ô chữ Điền 田. Nếu quên nét quá 2 lần, nét đó sẽ tự nháy sáng hỗ trợ!
								{:else}
									<strong>Giai đoạn 3 (Truy xuất chủ động):</strong> Viết lại toàn bộ chữ từ trí nhớ để hoàn thành từ ghép
									<strong class="font-jp text-text-primary">{activeCell.clozePrompt?.clozeDisplay}</strong>!
								{/if}
							</div>
						{/if}
					</div>
				</div>
			{/if}
		{:else}
			<!-- MODE B: Direct-on-Grid Large Squares Mode for iPad / Tablet / Apple Pencil -->
			<div class="sticky top-16 z-10 mb-3 space-y-2 rounded-xl border border-border-default bg-bg-subtle/95 px-3.5 py-2.5 text-xs backdrop-blur-xs">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<span class="inline-flex items-center gap-1.5 font-semibold text-text-primary">
						<PenTool class="h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} />
						<span>Chế độ Viết trực tiếp lên hàng ô lớn (iPad / Stylus): Viết xong ô đang sáng vàng là đặt bút viết luôn ô kế tiếp!</span>
					</span>
					<div class="flex flex-wrap items-center gap-2">
						<button
							type="button"
							onclick={() => setGradingMode(gradingProfile === 'lenient' ? 'strict' : 'lenient')}
							class="cursor-pointer rounded-lg border border-border-strong bg-bg-surface px-2.5 py-1 font-bold text-text-primary"
						>
							Chấm: {gradingProfile === 'lenient' ? 'Dễ chịu' : 'Khắt khe'}
						</button>
						<button
							type="button"
							onclick={undoLastStroke}
							disabled={currentStrokeIdx === 0 || isRowCompleted}
							class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border-default bg-bg-surface px-2.5 py-1 font-semibold text-text-primary disabled:opacity-40"
						>
							<Undo2 class="h-3.5 w-3.5" strokeWidth={1.8} />
							Hoàn tác
						</button>
						<button
							type="button"
							onclick={clearCurrentCell}
							disabled={currentStrokeIdx === 0 || isRowCompleted}
							class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border-default bg-bg-surface px-2.5 py-1 font-semibold text-text-primary disabled:opacity-40"
						>
							<Eraser class="h-3.5 w-3.5" strokeWidth={1.8} />
							Xóa ô
						</button>
						<button
							type="button"
							onclick={handleHintOrPeek}
							disabled={isRowCompleted || (activeCell?.stage === 3 && peekFullGhost)}
							class="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-brand-yellow px-2.5 py-1 font-bold text-text-on-yellow disabled:opacity-40"
						>
							{#if activeCell?.stage === 3}
								<Eye class="h-3.5 w-3.5" strokeWidth={1.8} />
								Mẫu 1.5s (+1 ô)
							{:else}
								<Lightbulb class="h-3.5 w-3.5" strokeWidth={1.8} />
								Gợi ý
							{/if}
						</button>
						{#if !isRowCompleted && expectedStroke && (activeStrokeMisses >= 1 || gradingProfile === 'strict')}
							<button
								type="button"
								onclick={skipCurrentStroke}
								class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-brand-yellow/70 bg-bg-surface px-2.5 py-1 font-bold text-text-primary hover:bg-bg-yellow-tint"
							>
								<SkipForward class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
								Bỏ qua nét này
							</button>
						{/if}
						{#if cellCountMode === 'infinite' && !isRowCompleted && completedCellsCount >= 1}
							<button
								type="button"
								onclick={completeZenInfiniteSession}
								class="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-text-primary px-2.5 py-1 font-bold text-bg-canvas"
							>
								<CheckCircle2 class="h-3.5 w-3.5 text-brand-yellow" strokeWidth={1.8} />
								Hoàn tất phiên Zen
							</button>
						{/if}
					</div>
				</div>

				{#if memoryCurtainActive && activeCell?.clozePrompt}
					<div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand-yellow bg-bg-yellow-tint px-3 py-1.5 text-text-on-yellow">
						<p class="inline-flex flex-wrap items-center gap-1 font-jp text-xs font-bold">
							<Lock class="h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} />
							<span>Ô {activeCell.index + 1}{activeCell.isBonusBlindCell ? '+' : ''}:</span>
							<span class="text-sm">{activeCell.clozePrompt.clozeDisplay}</span>
							{#if activeCell.clozePrompt.readingHiragana}
								<span class="ml-1 font-medium">— {activeCell.clozePrompt.readingHiragana}</span>
							{/if}
							<span class="ml-1 font-extrabold text-brand-yellow-text">
								[{activeCell.clozePrompt.sinoVietnamese}]
							</span>
							<span class="ml-1 font-sans font-semibold">— {activeCell.clozePrompt.meaningVi}</span>
						</p>
					</div>
				{/if}
			</div>

			<div bind:this={directGridContainer} class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
				{#each cells as cell (cell.index)}
					{@const isCurrent = !isRowCompleted && cell.index === activeCellIdx}
					{@const isCurtained = memoryCurtainActive && cell.completed}
					{@const cellPreviewOpacity = resolveCellGhostOpacity(cell)}
					{@const showCellGuides = !(cellCountMode === 'infinite' && zenGhostOpacity === 0)}
					{@const canJump = !isCurrent && !isRowCompleted && cellCountMode === 'infinite'}
					<div
						data-active-copybook-cell={isCurrent ? 'true' : undefined}
						class="relative aspect-square w-full select-none overflow-hidden rounded-2xl border transition-all {isCurrent
							? 'border-2 border-brand-yellow bg-bg-canvas shadow-focus-yellow'
							: cell.completed
								? 'border-success-fg/45 bg-bg-canvas'
								: 'border-border-strong bg-bg-subtle/60'}"
					>
						{#if canJump}
							<button
								type="button"
								onclick={() => handleJumpToCell(cell.index)}
								class="absolute inset-0 z-10 cursor-pointer bg-transparent"
								aria-label="Chuyển tới Ô {cell.index + 1}"
							></button>
						{/if}

						<svg viewBox="0 0 109 109" class="pointer-events-none absolute inset-0 h-full w-full">
							{@render gridGuideLines(gridStyle)}

							{#if isCurrent}
								{#if effectiveGhostOpacity > 0}
									<g style="opacity: {effectiveGhostOpacity}">
										{#each strokes as s (s.index)}
											<path
												d={s.svgPath}
												fill="none"
												stroke={strokeTemplateColor(s)}
												stroke-width="4.4"
												stroke-linecap="round"
												stroke-linejoin="round"
											/>
										{/each}
									</g>
								{/if}
								{#if cell.showArrow && showCellGuides && expectedStroke}
									<path
										d={expectedStroke.svgPath}
										fill="none"
										stroke="#B47B00"
										stroke-width="1.8"
										stroke-dasharray="3.4 2.6"
										marker-end="url(#duro-kanji-dir-arrow)"
									/>
								{/if}
								{#if flashHintStroke && expectedStroke}
									<path
										d={expectedStroke.svgPath}
										fill="none"
										stroke="#F5B800"
										stroke-width="5.4"
										stroke-linecap="round"
										class="animate-pulse"
									/>
								{/if}
								{#if ((cell.showNumbers && showCellGuides) || flashHintStroke) && expectedStroke}
									{@const startPt = expectedStroke.points32[0] ?? { x: 54.5, y: 54.5 }}
									<circle cx={startPt.x} cy={startPt.y} r="6.2" fill="#F5B800" />
									<text
										x={startPt.x}
										y={startPt.y + 2.2}
										text-anchor="middle"
										font-size="6.5"
										font-weight="800"
										fill="#1C1917"
									>
										{expectedStroke.index + 1}
									</text>
								{/if}
								{#each activeUserPaths as d, sIdx (sIdx)}
									<path
										{d}
										fill="none"
										stroke="#1C1917"
										stroke-width="4.5"
										stroke-linecap="round"
										stroke-linejoin="round"
									/>
								{/each}
							{:else if cell.completed && !isCurtained}
								{#each cell.userPaths as d, sIdx (sIdx)}
									<path
										{d}
										fill="none"
										stroke="#1C1917"
										stroke-width="4.5"
										stroke-linecap="round"
										stroke-linejoin="round"
									/>
								{/each}
							{:else if !cell.completed && cellPreviewOpacity > 0 && !memoryCurtainActive}
								<g style="opacity: {cellPreviewOpacity * 0.7}">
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
						</svg>

						{#if isCurrent}
							<canvas
								use:kanjiPointerCanvas={{
									mode: 'graded',
									expectedStroke,
									remainingStrokes,
									profile: gradingProfile,
									disabled: isRowCompleted || strokes.length === 0 || currentStrokeIdx >= strokes.length,
									onStrokeGraded: handleStrokeGraded
								}}
								class="absolute inset-0 h-full w-full cursor-crosshair bg-transparent touch-none select-none"
								aria-label="Ô tập viết trực tiếp số {cell.index + 1}"
							></canvas>
						{/if}

						{#if isCurtained}
							<div
								class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-bg-subtle/92 backdrop-blur-xs"
							>
								<Lock class="h-5 w-5 text-brand-yellow-text" strokeWidth={1.8} />
								<span class="mt-1 text-xs font-bold text-text-primary">Ô {cell.index + 1}</span>
							</div>
						{/if}

						<span
							class="pointer-events-none absolute top-1 left-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold {isCurrent
								? 'bg-brand-yellow text-text-on-yellow'
								: 'bg-bg-surface/80 text-text-muted'}"
						>
							{cellCountMode === 'infinite'
								? `Ô ${cell.index + 1}`
								: `Ô ${cell.index + 1} · GĐ${cell.stage}`}
						</span>

						{#if cell.completed && !isCurtained}
							<span
								class="pointer-events-none absolute right-1 bottom-1 rounded bg-success-bg px-1.5 py-0.5 text-[10px] font-bold text-success-fg"
							>
								{cell.avgScore}%
							</span>
						{/if}
					</div>
				{/each}
			</div>

			{#if feedbackToast}
				<div
					role="alert"
					class="mt-3 rounded-xl px-4 py-2.5 text-xs font-semibold {feedbackToast.kind === 'error'
						? 'bg-error-bg text-error-fg'
						: feedbackToast.kind === 'warn'
							? 'bg-bg-yellow-tint text-text-on-yellow'
							: 'bg-bg-yellow-tint text-text-on-yellow'}"
				>
					{feedbackToast.message}
				</div>
			{/if}
		{/if}

		<!-- Row Completion Celebration Banner (Memory Curtain Lifted!) -->
		{#if isRowCompleted}
			{@const badge = fsrsGradeLabel(derivedFsrsGrade)}
			<div
				class="mt-5 rounded-2xl border-2 border-brand-yellow bg-bg-yellow-soft p-5 text-text-on-yellow shadow-card"
			>
				<div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
					<div class="flex items-start gap-3">
						<span
							class="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-yellow text-text-on-yellow"
						>
							<Award class="h-6 w-6" strokeWidth={1.8} />
						</span>
						<div>
							<div class="flex flex-wrap items-center gap-2">
								<h3 class="text-base font-extrabold text-text-on-yellow">
									Đã mở Rèm che Trí nhớ — Hoàn thành {cells.length} ô chữ 「{profile.char}」!
								</h3>
								<span class="rounded-full px-2.5 py-0.5 text-xs font-bold {badge.classes}">
									{badge.text}
								</span>
							</div>
							<p class="mt-1 text-xs font-medium text-text-on-yellow/90">
								Độ chuẩn trung bình toàn dãy: <strong>{rowOverallAccuracy}%</strong> · Gợi ý đã dùng ở GĐ 3:
								<strong>{stage3HintsUsed}</strong> lần. Toàn bộ nét chữ tay của bạn ở phía trên đã được mở sáng để đối chiếu tiến bộ!
							</p>
						</div>
					</div>

					<div class="flex flex-wrap items-center gap-2">
						<button
							type="button"
							onclick={() => resetCopybook(profile, cellCountMode)}
							class="flex cursor-pointer items-center gap-1.5 rounded-xl border border-text-primary/20 bg-bg-surface px-3.5 py-2 text-xs font-bold text-text-primary transition-colors hover:bg-bg-canvas"
						>
							<RotateCcw class="h-3.5 w-3.5" strokeWidth={1.8} />
							Chép lại chữ này
						</button>

						{#if hasNextKanji && onNextKanji}
							<button
								type="button"
								onclick={onNextKanji}
								class="flex cursor-pointer items-center gap-1.5 rounded-xl bg-text-primary px-4 py-2 text-xs font-bold text-bg-canvas transition-opacity hover:opacity-90"
							>
								<CheckCircle2 class="h-3.5 w-3.5" strokeWidth={1.8} />
								Sang chữ tiếp theo
								<ArrowRight class="h-3.5 w-3.5" strokeWidth={1.8} />
							</button>
						{/if}
					</div>
				</div>
			</div>
		{/if}
	</div>
</div>
