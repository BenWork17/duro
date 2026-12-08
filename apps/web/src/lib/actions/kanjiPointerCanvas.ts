import type { Action } from 'svelte/action';
import type { KanjiStrokeVector, Point2D } from '$types/contracts';
import {
	buildSmoothQuadraticSvgPath,
	computeIncrementalQuadraticSegment,
	computePolylineArcLength,
	computeTerminalTipSegment,
	KANJIVG_VIEWBOX_SIZE,
	resampleEquidistant32,
	type CalligraphicSegment,
	type RawStrokePoint
} from '$lib/kanji/spline-smoother';
import {
	evaluateStroke5Gates,
	MICRO_TAP_MIN_ARC_LENGTH,
	type GradingProfile,
	type StrokeGradeResult
} from '$lib/kanji/stroke-grader';

export interface FreeformStrokePayload {
	points32: Point2D[];
	rawPoints: RawStrokePoint[];
	svgPath: string;
	arcLength: number;
}

export interface KanjiPointerCanvasParams {
	/** 'graded' for 1-vs-1 5-Gate Copybook verification; 'freeform' for 1-vs-N Handwriting Lookup */
	mode?: 'graded' | 'freeform';
	expectedStroke?: KanjiStrokeVector | null;
	remainingStrokes?: ReadonlyArray<KanjiStrokeVector>;
	profile?: GradingProfile;
	disabled?: boolean;
	inkColor?: string;
	onStrokeGraded?: (result: StrokeGradeResult) => void;
	onFreeformStroke?: (stroke: FreeformStrokePayload) => void;
	onStrokeStart?: () => void;
}

const PALM_REJECTION_WINDOW_MS = 800;
const MICRO_JITTER_MIN_STEP_KVG = 1.1;
const SOFT_COORD_MIN = -6;
const SOFT_COORD_MAX = KANJIVG_VIEWBOX_SIZE + 6; // 115: prevents 90-deg wall-sliding on long Harai sweeps

/**
 * High-frequency 120Hz-240Hz Svelte Action for Kanji & Kana handwriting on High-DPI <canvas>.
 * - Zero reactive $state writes during pointermove for < 1.2ms frame latency
 * - Coalesced Pointer Events (`getCoalescedEvents()`) for Apple Pencil / Stylus precision
 * - Enforced `touch-action: none` to block browser scroll/zoom while writing
 * - 800ms Stylus Palm Rejection against accidental palm touch
 * - < 4.0 KanjiVG-unit micro-tap filter
 * - Centripetal Catmull-Rom (alpha = 0.5) Quadratic Bezier variable-width ink smoothing
 */
export const kanjiPointerCanvas: Action<HTMLCanvasElement, KanjiPointerCanvasParams> = (
	canvas,
	initialParams
) => {
	let params = initialParams;
	// Standard alpha-composited 2D context (alpha: true default, no desynchronized scanout swapchain)
	// prevents Chromium/GPU drivers from turning clearRect() into an opaque #000000 black overlay above SVG grids.
	const ctx = canvas.getContext('2d');

	// Enforce transparent surface + strict touch-action & selection rules at DOM level
	canvas.style.backgroundColor = 'transparent';
	canvas.style.touchAction = 'none';
	canvas.style.userSelect = 'none';
	canvas.style.setProperty('-webkit-user-select', 'none');

	let activePointerId: number | null = null;
	let lastPenActivityMs = -Infinity;
	let rawPoints: RawStrokePoint[] = [];
	let committedSegments: CalligraphicSegment[] = [];
	let cachedRect: DOMRect | null = null;
	let cssWidth = 280;
	let cssHeight = 280;
	let errorFadeTimer: ReturnType<typeof setTimeout> | null = null;

	function clearCanvas() {
		if (!ctx) return;
		ctx.save();
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		ctx.restore();
	}

	function drawSegment(seg: CalligraphicSegment, pxScaleX: number, pxScaleY: number, avgScale: number) {
		if (!ctx) return;
		ctx.lineWidth = seg.width * avgScale;
		ctx.beginPath();
		ctx.moveTo(seg.x0 * pxScaleX, seg.y0 * pxScaleY);
		if (seg.isQuadratic) {
			ctx.quadraticCurveTo(
				seg.cx * pxScaleX,
				seg.cy * pxScaleY,
				seg.x1 * pxScaleX,
				seg.y1 * pxScaleY
			);
		} else {
			ctx.lineTo(seg.x1 * pxScaleX, seg.y1 * pxScaleY);
		}
		ctx.stroke();
	}

	function renderWetInk() {
		if (!ctx) return;
		clearCanvas();
		if (rawPoints.length === 0) return;

		const pxScaleX = cssWidth / KANJIVG_VIEWBOX_SIZE;
		const pxScaleY = cssHeight / KANJIVG_VIEWBOX_SIZE;
		const avgScale = (pxScaleX + pxScaleY) * 0.5;

		ctx.strokeStyle = params.inkColor ?? '#1C1917';
		ctx.lineCap = 'round';
		ctx.lineJoin = 'round';

		if (rawPoints.length === 1) {
			const p0 = rawPoints[0]!;
			const x = p0.x * pxScaleX;
			const y = p0.y * pxScaleY;
			ctx.lineWidth = 3.6 * avgScale;
			ctx.beginPath();
			ctx.moveTo(x, y);
			ctx.lineTo(x + 0.01, y + 0.01);
			ctx.stroke();
			return;
		}

		for (const seg of committedSegments) {
			drawSegment(seg, pxScaleX, pxScaleY, avgScale);
		}

		// Connect final half-step seamlessly right up to the live stylus tip
		const tipSeg = computeTerminalTipSegment(rawPoints, 4.1);
		if (tipSeg) {
			drawSegment(tipSeg, pxScaleX, pxScaleY, avgScale);
		}
	}

	function resizeCanvas() {
		if (!ctx) return;
		const rect = canvas.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return;
		cachedRect = rect;
		cssWidth = rect.width;
		cssHeight = rect.height;
		const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
		const nextW = Math.round(rect.width * dpr);
		const nextH = Math.round(rect.height * dpr);
		if (canvas.width !== nextW || canvas.height !== nextH) {
			canvas.width = nextW;
			canvas.height = nextH;
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
			ctx.lineCap = 'round';
			ctx.lineJoin = 'round';
			clearCanvas();
			if (activePointerId !== null && rawPoints.length > 0) {
				renderWetInk();
			}
		}
	}

	const resizeObserver =
		typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resizeCanvas()) : null;
	resizeObserver?.observe(canvas);
	resizeCanvas();

	function toKanjiSpacePoint(e: PointerEvent): RawStrokePoint {
		const rect =
			cachedRect && cachedRect.width > 0 && cachedRect.height > 0
				? cachedRect
				: (cachedRect = canvas.getBoundingClientRect());
		const scaleX = KANJIVG_VIEWBOX_SIZE / Math.max(rect.width, 1);
		const scaleY = KANJIVG_VIEWBOX_SIZE / Math.max(rect.height, 1);
		const pressure =
			e.pointerType === 'pen' && e.pressure > 0
				? e.pressure
				: e.pressure > 0 && e.pressure !== 0.5
					? e.pressure
					: 0.5;
		return {
			x: Math.min(SOFT_COORD_MAX, Math.max(SOFT_COORD_MIN, (e.clientX - rect.left) * scaleX)),
			y: Math.min(SOFT_COORD_MAX, Math.max(SOFT_COORD_MIN, (e.clientY - rect.top) * scaleY)),
			pressure,
			timestamp: e.timeStamp || performance.now()
		};
	}

	function flashRejectedStroke(points: ReadonlyArray<RawStrokePoint>) {
		if (!ctx || points.length < 2) return;
		const pxScaleX = cssWidth / KANJIVG_VIEWBOX_SIZE;
		const pxScaleY = cssHeight / KANJIVG_VIEWBOX_SIZE;
		const avgScale = (pxScaleX + pxScaleY) * 0.5;

		clearCanvas();
		ctx.save();
		ctx.strokeStyle = '#B91C1C';
		ctx.globalAlpha = 0.78;
		ctx.lineWidth = 4.2 * avgScale;
		ctx.beginPath();
		ctx.moveTo(points[0]!.x * pxScaleX, points[0]!.y * pxScaleY);
		for (let i = 1; i < points.length; i++) {
			ctx.lineTo(points[i]!.x * pxScaleX, points[i]!.y * pxScaleY);
		}
		ctx.stroke();
		ctx.restore();

		if (errorFadeTimer) clearTimeout(errorFadeTimer);
		errorFadeTimer = setTimeout(() => {
			clearCanvas();
			errorFadeTimer = null;
		}, 230);
	}

	function handlePointerDown(e: PointerEvent) {
		if (params.disabled) return;
		const mode = params.mode ?? 'graded';
		if (mode === 'graded' && !params.expectedStroke) return;
		if (e.button !== 0 && e.pointerType === 'mouse') return;

		const nowMs = performance.now();
		// 800ms Stylus Palm Rejection: ignore palm touches while or right after using pen
		if (e.pointerType === 'pen') {
			lastPenActivityMs = nowMs;
		} else if (e.pointerType === 'touch' && nowMs - lastPenActivityMs < PALM_REJECTION_WINDOW_MS) {
			return;
		}

		if (activePointerId !== null) return;

		if (errorFadeTimer) {
			clearTimeout(errorFadeTimer);
			errorFadeTimer = null;
			clearCanvas();
		}

		resizeCanvas();

		e.preventDefault();
		try {
			canvas.setPointerCapture(e.pointerId);
		} catch {
			// Ignore synthetic events without active pointer registry
		}

		activePointerId = e.pointerId;
		rawPoints = [toKanjiSpacePoint(e)];
		committedSegments = [];
		renderWetInk();
		params.onStrokeStart?.();
	}

	function handlePointerMove(e: PointerEvent) {
		if (e.pointerId !== activePointerId) return;
		if (e.pointerType === 'pen') {
			lastPenActivityMs = performance.now();
		}
		e.preventDefault();

		const coalesced = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
		const events = coalesced.length > 0 ? coalesced : [e];
		let added = false;

		for (const ev of events) {
			const pt = toKanjiSpacePoint(ev);
			const prev = rawPoints[rawPoints.length - 1];
			if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= MICRO_JITTER_MIN_STEP_KVG) {
				rawPoints.push(pt);
				const seg = computeIncrementalQuadraticSegment(rawPoints, 4.1);
				if (seg) {
					committedSegments.push(seg);
				}
				added = true;
			}
		}

		if (added) {
			renderWetInk();
		}
	}

	function finalizeStroke(e: PointerEvent) {
		if (e.pointerId !== activePointerId) return;
		if (e.pointerType === 'pen') {
			lastPenActivityMs = performance.now();
		}
		try {
			if (canvas.hasPointerCapture(e.pointerId)) {
				canvas.releasePointerCapture(e.pointerId);
			}
		} catch {
			// Ignore synthetic events
		}

		const finalPoint = toKanjiSpacePoint(e);
		const prev = rawPoints[rawPoints.length - 1];
		if (prev && Math.hypot(finalPoint.x - prev.x, finalPoint.y - prev.y) >= 0.4) {
			rawPoints.push(finalPoint);
		}

		activePointerId = null;
		const captured = rawPoints;
		rawPoints = [];
		committedSegments = [];
		clearCanvas();

		// Accidental touch / micro-tap filter (< 4.0 KanjiVG units)
		const totalArc = computePolylineArcLength(captured);
		if (captured.length < 2 || totalArc < MICRO_TAP_MIN_ARC_LENGTH) {
			return;
		}

		const mode = params.mode ?? 'graded';
		if (mode === 'freeform') {
			const { points } = resampleEquidistant32(captured, 32);
			const svgPath = buildSmoothQuadraticSvgPath(captured);
			params.onFreeformStroke?.({
				points32: points,
				rawPoints: captured,
				svgPath,
				arcLength: totalArc
			});
			return;
		}

		if (!params.expectedStroke) return;
		const grade = evaluateStroke5Gates(
			captured,
			params.expectedStroke,
			params.remainingStrokes ?? [],
			params.profile ?? 'lenient'
		);

		if (!grade.passed) {
			flashRejectedStroke(captured);
			if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
				try {
					navigator.vibrate([10, 28, 14]);
				} catch {
					// Ignore vibration restriction
				}
			}
		}

		params.onStrokeGraded?.(grade);
	}

	function abortActiveStroke(pointerId?: number | null) {
		const idToRelease = pointerId ?? activePointerId;
		if (idToRelease !== null) {
			try {
				if (canvas.hasPointerCapture(idToRelease)) {
					canvas.releasePointerCapture(idToRelease);
				}
			} catch {
				// Ignore synthetic or already-revoked pointer capture
			}
		}
		activePointerId = null;
		rawPoints = [];
		committedSegments = [];
		clearCanvas();
	}

	function handlePointerCancel(e: PointerEvent) {
		if (e.pointerId !== activePointerId) return;
		abortActiveStroke(e.pointerId);
	}

	function handleWindowBlur() {
		if (activePointerId !== null) {
			abortActiveStroke(activePointerId);
		}
	}

	canvas.addEventListener('pointerdown', handlePointerDown, { passive: false });
	canvas.addEventListener('pointermove', handlePointerMove, { passive: false });
	canvas.addEventListener('pointerup', finalizeStroke);
	canvas.addEventListener('pointercancel', handlePointerCancel);
	canvas.addEventListener('lostpointercapture', handlePointerCancel);
	if (typeof window !== 'undefined') {
		window.addEventListener('blur', handleWindowBlur);
	}

	return {
		update(nextParams) {
			const strokeTargetChanged = nextParams.expectedStroke !== params.expectedStroke;
			const becameDisabled = Boolean(nextParams.disabled) && !params.disabled;
			const modeChanged = (nextParams.mode ?? 'graded') !== (params.mode ?? 'graded');
			params = nextParams;
			if (activePointerId !== null && (strokeTargetChanged || becameDisabled || modeChanged)) {
				abortActiveStroke(activePointerId);
			}
		},
		destroy() {
			if (errorFadeTimer) clearTimeout(errorFadeTimer);
			abortActiveStroke(activePointerId);
			resizeObserver?.disconnect();
			canvas.removeEventListener('pointerdown', handlePointerDown);
			canvas.removeEventListener('pointermove', handlePointerMove);
			canvas.removeEventListener('pointerup', finalizeStroke);
			canvas.removeEventListener('pointercancel', handlePointerCancel);
			canvas.removeEventListener('lostpointercapture', handlePointerCancel);
			if (typeof window !== 'undefined') {
				window.removeEventListener('blur', handleWindowBlur);
			}
		}
	};
};

