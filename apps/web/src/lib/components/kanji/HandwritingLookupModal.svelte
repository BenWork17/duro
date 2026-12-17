<script lang="ts">
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { Eraser, Lightbulb, PenTool, Search, Sparkles, Undo2, X, Zap } from '@lucide/svelte';
	import { kanjiPointerCanvas, type FreeformStrokePayload } from '$actions/kanjiPointerCanvas';
	import type { Point2D } from '$types/contracts';
	import {
		recognizeHandwriting1vN,
		type HandwritingCandidate,
		type HandwritingWorkerResponse
	} from '$workers/handwriting-1vn.worker';

	interface Props {
		open?: boolean;
		isOpen?: boolean;
		onClose?: () => void;
		onSelect: (char: string) => void;
		onSubmitSearch?: (query: string) => void;
	}

	let {
		open = $bindable(false),
		isOpen,
		onClose,
		onSelect,
		onSubmitSearch
	}: Props = $props();

	const isVisible = $derived(isOpen !== undefined ? isOpen : open);

	let drawnStrokes = $state<FreeformStrokePayload[]>([]);
	let candidates = $state.raw<HandwritingCandidate[]>([]);
	let composedBuffer = $state('');
	let tookMs = $state<number>(0);
	let indexedCount = $state<number>(0);

	let workerRef: Worker | null = null;
	let reqSeq = 0;

	const QUICK_FALLBACK_SUGGESTIONS: ReadonlyArray<HandwritingCandidate> = [
		{ char: '勉', score: 0.98, sinoVi: 'MIỄN', meaningVi: 'cố gắng, nỗ lực', strokeCount: 10, jlptLevel: 'N4' },
		{ char: '強', score: 0.97, sinoVi: 'CƯỜNG', meaningVi: 'mạnh mẽ', strokeCount: 11, jlptLevel: 'N4' },
		{ char: '青', score: 0.96, sinoVi: 'THANH', meaningVi: 'màu xanh', strokeCount: 8, jlptLevel: 'N4' },
		{ char: '清', score: 0.95, sinoVi: 'THANH', meaningVi: 'trong sạch', strokeCount: 11, jlptLevel: 'N3' },
		{ char: '晴', score: 0.94, sinoVi: 'TÌNH', meaningVi: 'trời nắng đẹp', strokeCount: 12, jlptLevel: 'N3' },
		{ char: '待', score: 0.93, sinoVi: 'ĐÃI', meaningVi: 'chờ đợi', strokeCount: 9, jlptLevel: 'N4' },
		{ char: '持', score: 0.92, sinoVi: 'TRÌ', meaningVi: 'cầm, giữ', strokeCount: 9, jlptLevel: 'N4' },
		{ char: '食', score: 0.91, sinoVi: 'THỰC', meaningVi: 'ăn uống', strokeCount: 9, jlptLevel: 'N5' },
		{ char: '見', score: 0.90, sinoVi: 'KIẾN', meaningVi: 'nhìn thấy', strokeCount: 7, jlptLevel: 'N5' },
		{ char: '聞', score: 0.89, sinoVi: 'VĂN', meaningVi: 'nghe, hỏi', strokeCount: 14, jlptLevel: 'N5' },
		{ char: '書', score: 0.88, sinoVi: 'THƯ', meaningVi: 'viết, sách', strokeCount: 10, jlptLevel: 'N5' },
		{ char: '読', score: 0.87, sinoVi: 'ĐỘC', meaningVi: 'đọc sách', strokeCount: 14, jlptLevel: 'N5' }
	];

	function ensureWorker() {
		if (!browser || workerRef) return;
		try {
			workerRef = new Worker(new URL('$workers/handwriting-1vn.worker.ts', import.meta.url), {
				type: 'module'
			});
			workerRef.onmessage = (ev: MessageEvent<HandwritingWorkerResponse>) => {
				const data = ev.data;
				if (!data) return;
				if (data.type === 'ready') {
					indexedCount = data.indexedCount;
					if (drawnStrokes.length > 0) {
						dispatchRecognition(drawnStrokes);
					}
					return;
				}
				if (data.type === 'result' && data.seq >= reqSeq) {
					candidates = data.candidates;
					tookMs = data.tookMs;
					indexedCount = data.indexedCount;
				}
			};
			workerRef.postMessage({ type: 'init', seq: 0 });
		} catch {
			workerRef = null;
		}
	}

	$effect(() => {
		if (isVisible && browser) {
			ensureWorker();
		}
		return () => {
			// Keep worker warm while modal toggles; terminate on component unmount
		};
	});

	$effect(() => {
		return () => {
			workerRef?.terminate();
			workerRef = null;
		};
	});

	function dispatchRecognition(strokesList: ReadonlyArray<FreeformStrokePayload>) {
		const seq = ++reqSeq;
		if (strokesList.length === 0) {
			candidates = [];
			tookMs = 0;
			return;
		}
		const pointsPayload: Point2D[][] = strokesList.map((s) =>
			s.points32.map((p) => ({ x: p.x, y: p.y }))
		);

		if (workerRef) {
			workerRef.postMessage({
				type: 'recognize',
				seq,
				strokes: pointsPayload
			});
		} else {
			const t0 = performance.now();
			candidates = recognizeHandwriting1vN(pointsPayload, 12);
			tookMs = Number((performance.now() - t0).toFixed(2));
		}
	}

	function handleFreeformStroke(stroke: FreeformStrokePayload) {
		const next = [...drawnStrokes, stroke];
		drawnStrokes = next;
		dispatchRecognition(next);
	}

	function undoStroke() {
		if (drawnStrokes.length === 0) return;
		const next = drawnStrokes.slice(0, -1);
		drawnStrokes = next;
		dispatchRecognition(next);
	}

	function clearCanvas() {
		reqSeq += 1;
		drawnStrokes = [];
		candidates = [];
		tookMs = 0;
	}

	function handlePickCandidate(char: string) {
		composedBuffer += char;
		onSelect(char);
		clearCanvas();
	}

	function handleClose() {
		open = false;
		onClose?.();
	}

	function handleSearchComposed() {
		const q = composedBuffer.trim();
		if (!q) {
			handleClose();
			return;
		}
		if (onSubmitSearch) {
			onSubmitSearch(q);
		} else {
			void goto(resolve(`/search?q=${encodeURIComponent(q)}`));
		}
		handleClose();
	}

	function handleKeydown(e: KeyboardEvent) {
		if (!isVisible) return;
		if (e.key === 'Escape') {
			e.stopPropagation();
			handleClose();
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

{#if isVisible}
	<div
		class="fixed inset-0 z-50 flex items-start justify-center bg-text-primary/35 px-4 pt-16 pb-6 backdrop-blur-[2px] sm:pt-20"
		role="presentation"
		onclick={(e) => {
			if (e.target === e.currentTarget) handleClose();
		}}
	>
		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="duro-handwriting-lookup-title"
			class="w-full max-w-2xl overflow-hidden rounded-2xl border border-border-default bg-bg-surface shadow-card-hover"
		>
			<!-- Header -->
			<div class="flex items-center justify-between border-b border-border-default bg-bg-subtle px-5 py-3.5">
				<div class="flex items-center gap-2.5">
					<span class="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-yellow text-text-on-yellow">
						<PenTool class="h-4 w-4" strokeWidth={1.8} />
					</span>
					<div>
						<h2 id="duro-handwriting-lookup-title" class="text-sm font-bold text-text-primary">
							Vẽ Tay Tra Từ Điển (Bất biến thứ tự nét)
						</h2>
						<p class="text-xs text-text-secondary">
							Vẽ tự do chữ Kanji hoặc Kana — tự nhận diện ngay cả khi viết ngược hoặc sai thứ tự nét
						</p>
					</div>
				</div>

				<button
					type="button"
					onclick={handleClose}
					class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl text-text-secondary transition-colors hover:bg-bg-surface hover:text-text-primary"
					aria-label="Đóng bảng vẽ tay"
				>
					<X class="h-4 w-4" strokeWidth={1.8} />
				</button>
			</div>

			<!-- Body: 2 Columns (Drawing Pad + Top-12 Candidates with Sino-Vietnamese) -->
			<div class="grid gap-5 p-5 sm:grid-cols-[256px_1fr]">
				<!-- Left: Freeform Genkouyoushi Drawing Canvas -->
				<div class="flex flex-col items-center">
					<div
						class="relative aspect-square w-full max-w-[256px] overflow-hidden rounded-2xl border-2 border-border-strong bg-bg-canvas shadow-card focus-within:border-brand-yellow"
					>
						<!-- Background Juuji Grid + Committed Strokes SVG -->
						<svg
							viewBox="0 0 109 109"
							class="pointer-events-none absolute inset-0 h-full w-full"
							aria-hidden="true"
						>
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
							<line x1="0" y1="0" x2="109" y2="109" stroke="#FAF6EA" stroke-width="0.65" />
							<line x1="109" y1="0" x2="0" y2="109" stroke="#FAF6EA" stroke-width="0.65" />

							{#each drawnStrokes as st, idx (idx)}
								<path
									d={st.svgPath}
									fill="none"
									stroke="#1C1917"
									stroke-width="4.3"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
							{/each}
						</svg>

						{#if drawnStrokes.length === 0}
							<div
								class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-4 text-center"
							>
								<span class="font-jp text-3xl font-bold text-border-strong/70">字</span>
								<span class="mt-1 text-xs text-text-muted">
									Vẽ chữ cần tìm vào ô chữ Điền 田
								</span>
							</div>
						{/if}

						<!-- 120Hz Pointer Events Canvas -->
						<canvas
							use:kanjiPointerCanvas={{
								mode: 'freeform',
								onFreeformStroke: handleFreeformStroke
							}}
							class="absolute inset-0 h-full w-full cursor-crosshair bg-transparent touch-none select-none"
							aria-label="Bảng vẽ tay tra cứu chữ Hán"
						></canvas>
					</div>

					<!-- Toolbar under pad -->
					<div class="mt-3 flex w-full max-w-[256px] items-center justify-between gap-2">
						<button
							type="button"
							onclick={undoStroke}
							disabled={drawnStrokes.length === 0}
							class="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border-default bg-bg-subtle px-3 py-2 text-xs font-semibold text-text-primary transition-colors hover:border-border-strong disabled:cursor-not-allowed disabled:opacity-45"
						>
							<Undo2 class="h-3.5 w-3.5" strokeWidth={1.8} />
							Hoàn tác
						</button>
						<button
							type="button"
							onclick={clearCanvas}
							disabled={drawnStrokes.length === 0}
							class="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border-default bg-bg-subtle px-3 py-2 text-xs font-semibold text-text-primary transition-colors hover:border-border-strong disabled:cursor-not-allowed disabled:opacity-45"
						>
							<Eraser class="h-3.5 w-3.5" strokeWidth={1.8} />
							Xóa ô
						</button>
					</div>

					<p class="mt-2 flex flex-wrap items-center justify-center gap-1 text-[11px] text-text-muted">
						<span>Đã vẽ: <strong class="text-text-primary">{drawnStrokes.length}</strong> nét</span>
						{#if tookMs > 0}
							<span>·</span>
							<span class="inline-flex items-center gap-0.5 text-success-fg">
								<Zap class="h-3 w-3" strokeWidth={1.8} />
								{tookMs}ms
							</span>
						{/if}
						{#if indexedCount > 0}
							<span>· {indexedCount} mẫu</span>
						{/if}
					</p>
				</div>

				<!-- Right: Top-12 Candidate Grid with Sino-Vietnamese -->
				<div class="flex flex-col justify-between">
					<div>
						<div class="mb-2.5 flex items-center justify-between">
							<span class="text-xs font-bold tracking-wide text-text-secondary uppercase">
								{#if drawnStrokes.length > 0}
									Top {candidates.length} ứng viên khớp nhất (Bấm để chèn)
								{:else}
									Chữ Hán phổ biến (Bấm chọn nhanh hoặc bắt đầu vẽ)
								{/if}
							</span>
							{#if drawnStrokes.length > 0}
								<span class="rounded-full bg-bg-yellow-soft px-2.5 py-0.5 text-[11px] font-semibold text-text-on-yellow">
									Bất biến thứ tự nét
								</span>
							{/if}
						</div>

						<div class="grid grid-cols-3 gap-2 sm:grid-cols-4">
							{#each drawnStrokes.length > 0 ? candidates : QUICK_FALLBACK_SUGGESTIONS as item, idx (item.char)}
								<button
									type="button"
									onclick={() => handlePickCandidate(item.char)}
									title="{item.char} ({item.sinoVi}) — {item.meaningVi}"
									class="group flex cursor-pointer flex-col items-center justify-center rounded-xl border px-2 py-2.5 text-center transition-all hover:-translate-y-0.5 hover:border-brand-yellow hover:bg-bg-yellow-tint {idx === 0 && drawnStrokes.length > 0
										? 'border-brand-yellow bg-bg-yellow-soft shadow-card'
										: 'border-border-default bg-bg-canvas'}"
								>
									<span class="font-jp text-2xl leading-tight font-bold text-text-primary">
										{item.char}
									</span>
									<span
										data-hanviet-badge
										class="mt-1 line-clamp-1 text-[10px] font-bold tracking-tight text-brand-yellow-text"
									>
										{item.sinoVi}
									</span>
									<span class="line-clamp-1 text-[10px] text-text-muted">
										{item.meaningVi}
									</span>
								</button>
							{/each}
						</div>
					</div>

					<!-- Multi-character composition strip -->
					<div class="mt-4 rounded-xl border border-border-default bg-bg-subtle p-3">
						<div class="flex flex-wrap items-center justify-between gap-2">
							<div class="min-w-0 flex-1">
								<span class="inline-flex items-center gap-1 text-[11px] font-medium text-text-muted">
									<Lightbulb class="h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} />
									Có thể vẽ nối tiếp nhiều chữ để ghép từ cần tra:
								</span>
								{#if composedBuffer}
									<div class="mt-1 flex items-center gap-2">
										<span class="font-jp text-lg font-bold text-text-primary">
											{composedBuffer}
										</span>
										<button
											type="button"
											onclick={() => (composedBuffer = '')}
											class="cursor-pointer text-xs text-text-muted underline hover:text-text-primary"
										>
											Xóa chuỗi
										</button>
									</div>
								{:else}
									<span class="mt-0.5 block text-xs text-text-secondary">
										Bấm vào một ô chữ phía trên để tự động chèn vào thanh tìm kiếm.
									</span>
								{/if}
							</div>

							<div class="flex items-center gap-2">
								{#if composedBuffer}
									<button
										type="button"
										onclick={() => {
											handleClose();
											void goto(resolve(`/kanji-studio?kanji=${encodeURIComponent(composedBuffer)}`));
										}}
										class="flex cursor-pointer items-center gap-1 rounded-xl border border-border-strong bg-bg-surface px-3 py-2 text-xs font-semibold text-text-primary transition-colors hover:border-brand-yellow"
									>
										<Sparkles class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
										Tập chép
									</button>
								{/if}
								<button
									type="button"
									onclick={handleSearchComposed}
									class="flex cursor-pointer items-center gap-1.5 rounded-xl bg-brand-yellow px-3.5 py-2 text-xs font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow-hover"
								>
									<Search class="h-3.5 w-3.5" strokeWidth={1.8} />
									{composedBuffer ? 'Hoàn tất & Tra cứu' : 'Đóng'}
								</button>
							</div>
						</div>
					</div>
				</div>
			</div>
		</div>
	</div>
{/if}
