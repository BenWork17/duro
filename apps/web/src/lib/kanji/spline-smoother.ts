import type { Point2D } from '$types/contracts';

export const KANJIVG_VIEWBOX_SIZE = 109;
export const DEFAULT_RESAMPLE_COUNT = 32;

export interface RawStrokePoint extends Point2D {
	/** Stylus pressure in [0, 1]; defaults to 0.5 for mouse/touch */
	pressure?: number;
	/** High-resolution timestamp in milliseconds */
	timestamp?: number;
}

export interface CalligraphicSegment {
	x0: number;
	y0: number;
	cx: number;
	cy: number;
	x1: number;
	y1: number;
	width: number;
	isQuadratic: boolean;
}

function clamp(val: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, val));
}

/**
 * Computes total Euclidean arc length of a 2D polyline in [0, 109] x [0, 109].
 */
export function computePolylineArcLength(points: ReadonlyArray<Point2D>): number {
	if (points.length < 2) return 0;
	let total = 0;
	for (let i = 1; i < points.length; i++) {
		total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
	}
	return total;
}

/**
 * Resamples an arbitrary 2D polyline to N = 32 equidistant points by cumulative arc length
 * in the canonical KanjiVG [0, 109] x [0, 109] coordinate space.
 */
export function resampleEquidistant32(
	points: ReadonlyArray<Point2D>,
	sampleCount: number = DEFAULT_RESAMPLE_COUNT
): { points: Point2D[]; arcLength: number } {
	const count = Math.max(2, sampleCount);
	if (points.length === 0) {
		return {
			points: Array.from({ length: count }, () => ({ x: 0, y: 0 })),
			arcLength: 0
		};
	}

	if (points.length === 1) {
		const p = points[0];
		return {
			points: Array.from({ length: count }, () => ({ x: p.x, y: p.y })),
			arcLength: 0
		};
	}

	const cumLen = new Float64Array(points.length);
	cumLen[0] = 0;
	for (let i = 1; i < points.length; i++) {
		const dx = points[i].x - points[i - 1].x;
		const dy = points[i].y - points[i - 1].y;
		cumLen[i] = cumLen[i - 1] + Math.hypot(dx, dy);
	}

	const totalLen = cumLen[points.length - 1];
	if (totalLen < 1e-4) {
		const p = points[0];
		return {
			points: Array.from({ length: count }, () => ({ x: p.x, y: p.y })),
			arcLength: 0
		};
	}

	const sampled: Point2D[] = [{ x: points[0].x, y: points[0].y }];
	let segIdx = 1;

	for (let k = 1; k < count - 1; k++) {
		const targetDist = (totalLen * k) / (count - 1);
		while (segIdx < cumLen.length - 1 && cumLen[segIdx] < targetDist) {
			segIdx++;
		}
		const l0 = cumLen[segIdx - 1];
		const l1 = cumLen[segIdx];
		const ratio = l1 > l0 ? (targetDist - l0) / (l1 - l0) : 0;
		const p0 = points[segIdx - 1];
		const p1 = points[segIdx];
		sampled.push({
			x: p0.x + ratio * (p1.x - p0.x),
			y: p0.y + ratio * (p1.y - p0.y)
		});
	}

	const last = points[points.length - 1];
	sampled.push({ x: last.x, y: last.y });
	return { points: sampled, arcLength: totalLen };
}

/**
 * Evaluates a single Centripetal Catmull-Rom spline span between p1 and p2
 * using the Barry-Goldman pyramidal formulation with alpha = 0.5.
 * Guarantees zero cusps and zero self-intersections/overshoot at sharp 90-degree corners.
 */
export function evaluateCentripetalCatmullRomSpan(
	p0: Point2D,
	p1: Point2D,
	p2: Point2D,
	p3: Point2D,
	subdivisions: number = 4,
	alpha: number = 0.5
): Point2D[] {
	const knotInterval = (a: Point2D, b: Point2D): number => {
		const d = Math.hypot(b.x - a.x, b.y - a.y);
		return Math.max(Math.pow(d, alpha), 1e-4);
	};

	const t0 = 0;
	const t1 = t0 + knotInterval(p0, p1);
	const t2 = t1 + knotInterval(p1, p2);
	const t3 = t2 + knotInterval(p2, p3);

	const out: Point2D[] = [];
	const steps = Math.max(1, subdivisions);

	for (let s = 1; s <= steps; s++) {
		const t = t1 + ((t2 - t1) * s) / steps;

		const a1x = ((t1 - t) / (t1 - t0)) * p0.x + ((t - t0) / (t1 - t0)) * p1.x;
		const a1y = ((t1 - t) / (t1 - t0)) * p0.y + ((t - t0) / (t1 - t0)) * p1.y;

		const a2x = ((t2 - t) / (t2 - t1)) * p1.x + ((t - t1) / (t2 - t1)) * p2.x;
		const a2y = ((t2 - t) / (t2 - t1)) * p1.y + ((t - t1) / (t2 - t1)) * p2.y;

		const a3x = ((t3 - t) / (t3 - t2)) * p2.x + ((t - t2) / (t3 - t2)) * p3.x;
		const a3y = ((t3 - t) / (t3 - t2)) * p2.y + ((t - t2) / (t3 - t2)) * p3.y;

		const b1x = ((t2 - t) / (t2 - t0)) * a1x + ((t - t0) / (t2 - t0)) * a2x;
		const b1y = ((t2 - t) / (t2 - t0)) * a1y + ((t - t0) / (t2 - t0)) * a2y;

		const b2x = ((t3 - t) / (t3 - t1)) * a2x + ((t - t1) / (t3 - t1)) * a3x;
		const b2y = ((t3 - t) / (t3 - t1)) * a2y + ((t - t1) / (t3 - t1)) * a3y;

		const cx = ((t2 - t) / (t2 - t1)) * b1x + ((t - t1) / (t2 - t1)) * b2x;
		const cy = ((t2 - t) / (t2 - t1)) * b1y + ((t - t1) / (t2 - t1)) * b2y;

		out.push({ x: cx, y: cy });
	}

	return out;
}

/**
 * Smooths a raw user stroke polyline via Centripetal Catmull-Rom Spline (alpha = 0.5).
 */
export function smoothStrokeCatmullRom(
	rawPoints: ReadonlyArray<RawStrokePoint>,
	subdivisionsPerSpan: number = 3,
	alpha: number = 0.5
): Point2D[] {
	if (rawPoints.length <= 2) {
		return rawPoints.map((p) => ({ x: p.x, y: p.y }));
	}

	const n = rawPoints.length;
	// Extrapolate phantom endpoints gently to preserve initial & terminal tangents
	const firstPhantom: Point2D = {
		x: 2 * rawPoints[0].x - rawPoints[1].x,
		y: 2 * rawPoints[0].y - rawPoints[1].y
	};
	const lastPhantom: Point2D = {
		x: 2 * rawPoints[n - 1].x - rawPoints[n - 2].x,
		y: 2 * rawPoints[n - 1].y - rawPoints[n - 2].y
	};

	const result: Point2D[] = [{ x: rawPoints[0].x, y: rawPoints[0].y }];

	for (let i = 0; i < n - 1; i++) {
		const p0 = i === 0 ? firstPhantom : rawPoints[i - 1];
		const p1 = rawPoints[i];
		const p2 = rawPoints[i + 1];
		const p3 = i + 2 < n ? rawPoints[i + 2] : lastPhantom;
		const spanPts = evaluateCentripetalCatmullRomSpan(p0, p1, p2, p3, subdivisionsPerSpan, alpha);
		for (const pt of spanPts) {
			result.push(pt);
		}
	}

	return result;
}

/**
 * Computes calligraphic stroke width in KanjiVG [0, 109] units from Stylus pressure & velocity.
 * Formula: clamp(base * (0.75 + 0.55 * pressure - 0.18 * min(v / vMax, 1)), 2.4, 5.8)
 */
export function computeDynamicStrokeWidth(
	prev: RawStrokePoint,
	curr: RawStrokePoint,
	baseWidth: number = 4.1
): number {
	const pressure = clamp(curr.pressure ?? 0.5, 0.05, 1.0);
	const dt = Math.max((curr.timestamp ?? 16) - (prev.timestamp ?? 0), 1);
	const dist = Math.hypot(curr.x - prev.x, curr.y - prev.y);
	const velocity = dist / dt; // KanjiVG units per ms
	const vMax = 1.8;
	const width = baseWidth * (0.75 + 0.55 * pressure - 0.18 * Math.min(velocity / vMax, 1));
	return clamp(width, 2.4, 5.8);
}

/**
 * Computes the incremental real-time 120fps Midpoint Quadratic Bezier segment
 * damped by Centripetal Catmull-Rom chord parametrization (alpha = 0.5) so fast strokes
 * remain silky-smooth without overshooting sharp Kanji corners.
 */
export function computeIncrementalQuadraticSegment(
	rawPoints: ReadonlyArray<RawStrokePoint>,
	baseWidth: number = 4.1
): CalligraphicSegment | null {
	const n = rawPoints.length;
	if (n < 2) return null;

	const pPrev = rawPoints[n - 2];
	const pCurr = rawPoints[n - 1];
	const width = computeDynamicStrokeWidth(pPrev, pCurr, baseWidth);

	if (n === 2) {
		const midX = (pPrev.x + pCurr.x) * 0.5;
		const midY = (pPrev.y + pCurr.y) * 0.5;
		return {
			x0: pPrev.x,
			y0: pPrev.y,
			cx: pPrev.x,
			cy: pPrev.y,
			x1: midX,
			y1: midY,
			width,
			isQuadratic: false
		};
	}

	const p0 = rawPoints[n - 3];
	const d01 = Math.pow(Math.max(Math.hypot(pPrev.x - p0.x, pPrev.y - p0.y), 1e-3), 0.5);
	const d12 = Math.pow(Math.max(Math.hypot(pCurr.x - pPrev.x, pCurr.y - pPrev.y), 1e-3), 0.5);
	// Centripetal-weighted control anchor prevents corner overshoot when d01 >> d12 or d12 >> d01
	const weightRatio = clamp(d12 / (d01 + d12), 0.25, 0.75);

	const mid1x = (p0.x + pPrev.x) * 0.5;
	const mid1y = (p0.y + pPrev.y) * 0.5;
	const mid2x = (pPrev.x + pCurr.x) * 0.5;
	const mid2y = (pPrev.y + pCurr.y) * 0.5;

	// Blend control point gently toward centripetal chord balance
	const linearMidX = mid1x + (mid2x - mid1x) * weightRatio;
	const linearMidY = mid1y + (mid2y - mid1y) * weightRatio;
	const cx = pPrev.x * 0.85 + linearMidX * 0.15;
	const cy = pPrev.y * 0.85 + linearMidY * 0.15;

	return {
		x0: mid1x,
		y0: mid1y,
		cx,
		cy,
		x1: mid2x,
		y1: mid2y,
		width,
		isQuadratic: true
	};
}

/**
 * Computes the live terminal half-step segment from the last quadratic midpoint directly to the
 * active stylus tip `pCurr` so wet ink never trails half a step behind a stationary pen tip.
 */
export function computeTerminalTipSegment(
	rawPoints: ReadonlyArray<RawStrokePoint>,
	baseWidth: number = 4.1
): CalligraphicSegment | null {
	const n = rawPoints.length;
	if (n === 0) return null;
	if (n === 1) {
		const p = rawPoints[0]!;
		const pressure = clamp(p.pressure ?? 0.5, 0.05, 1.0);
		const width = clamp(baseWidth * (0.75 + 0.55 * pressure), 2.4, 5.8);
		return {
			x0: p.x,
			y0: p.y,
			cx: p.x,
			cy: p.y,
			x1: p.x + 0.05,
			y1: p.y + 0.05,
			width,
			isQuadratic: false
		};
	}

	const pPrev = rawPoints[n - 2]!;
	const pCurr = rawPoints[n - 1]!;
	const width = computeDynamicStrokeWidth(pPrev, pCurr, baseWidth);
	const midX = (pPrev.x + pCurr.x) * 0.5;
	const midY = (pPrev.y + pCurr.y) * 0.5;
	return {
		x0: midX,
		y0: midY,
		cx: midX,
		cy: midY,
		x1: pCurr.x,
		y1: pCurr.y,
		width,
		isQuadratic: false
	};
}

/**
 * Converts a sequence of raw points into a smooth SVG Quadratic Bezier path string
 * using Centripetal Catmull-Rom smoothing + midpoint quadratic splines.
 */
export function buildSmoothQuadraticSvgPath(rawPoints: ReadonlyArray<RawStrokePoint>): string {
	if (rawPoints.length === 0) return '';
	if (rawPoints.length === 1) {
		const p = rawPoints[0];
		return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)} L ${(p.x + 0.1).toFixed(1)} ${(p.y + 0.1).toFixed(1)}`;
	}

	const smoothed = smoothStrokeCatmullRom(rawPoints, 2, 0.5);
	if (smoothed.length === 2) {
		return `M ${smoothed[0].x.toFixed(1)} ${smoothed[0].y.toFixed(1)} L ${smoothed[1].x.toFixed(1)} ${smoothed[1].y.toFixed(1)}`;
	}

	const parts: string[] = [`M ${smoothed[0].x.toFixed(1)} ${smoothed[0].y.toFixed(1)}`];
	for (let i = 1; i < smoothed.length - 1; i++) {
		const curr = smoothed[i];
		const next = smoothed[i + 1];
		const mx = ((curr.x + next.x) * 0.5).toFixed(1);
		const my = ((curr.y + next.y) * 0.5).toFixed(1);
		parts.push(`Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${mx} ${my}`);
	}
	const last = smoothed[smoothed.length - 1];
	parts.push(`L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`);
	return parts.join(' ');
}

/**
 * Samples an SVG Elliptical Arc (W3C SVG 1.1 Section F.6.5) into intermediate 2D polyline points.
 */
function sampleEllipticalArc(
	x1: number,
	y1: number,
	rawRx: number,
	rawRy: number,
	xAxisRotationDeg: number,
	largeArcFlag: number,
	sweepFlag: number,
	x2: number,
	y2: number
): Point2D[] {
	let rx = Math.abs(rawRx);
	let ry = Math.abs(rawRy);
	if (rx < 1e-5 || ry < 1e-5 || (Math.abs(x1 - x2) < 1e-5 && Math.abs(y1 - y2) < 1e-5)) {
		return [{ x: x2, y: y2 }];
	}

	const phi = (xAxisRotationDeg * Math.PI) / 180;
	const cosPhi = Math.cos(phi);
	const sinPhi = Math.sin(phi);

	const dx2 = (x1 - x2) * 0.5;
	const dy2 = (y1 - y2) * 0.5;
	const x1p = cosPhi * dx2 + sinPhi * dy2;
	const y1p = -sinPhi * dx2 + cosPhi * dy2;

	const rxSq = rx * rx;
	const rySq = ry * ry;
	const x1pSq = x1p * x1p;
	const y1pSq = y1p * y1p;

	const lambda = x1pSq / rxSq + y1pSq / rySq;
	if (lambda > 1) {
		const scale = Math.sqrt(lambda);
		rx *= scale;
		ry *= scale;
	}

	const rx2 = rx * rx;
	const ry2 = ry * ry;
	const num = Math.max(0, rx2 * ry2 - rx2 * y1pSq - ry2 * x1pSq);
	const den = rx2 * y1pSq + ry2 * x1pSq;
	const sign = (largeArcFlag !== 0) === (sweepFlag !== 0) ? -1 : 1;
	const coef = den > 1e-8 ? sign * Math.sqrt(num / den) : 0;

	const cxp = coef * ((rx * y1p) / ry);
	const cyp = coef * (-(ry * x1p) / rx);

	const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) * 0.5;
	const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) * 0.5;

	const vecAngle = (ux: number, uy: number, vx: number, vy: number): number => {
		const dot = ux * vx + uy * vy;
		const mag = Math.hypot(ux, uy) * Math.hypot(vx, vy);
		if (mag < 1e-8) return 0;
		const c = clamp(dot / mag, -1, 1);
		const s = ux * vy - uy * vx < 0 ? -1 : 1;
		return s * Math.acos(c);
	};

	const ux = (x1p - cxp) / rx;
	const uy = (y1p - cyp) / ry;
	const vx = (-x1p - cxp) / rx;
	const vy = (-y1p - cyp) / ry;

	const theta1 = vecAngle(1, 0, ux, uy);
	let dTheta = vecAngle(ux, uy, vx, vy);
	if (sweepFlag === 0 && dTheta > 0) {
		dTheta -= 2 * Math.PI;
	} else if (sweepFlag !== 0 && dTheta < 0) {
		dTheta += 2 * Math.PI;
	}

	const steps = Math.max(6, Math.min(24, Math.ceil(Math.abs(dTheta) / (Math.PI / 12))));
	const pts: Point2D[] = [];
	for (let s = 1; s <= steps; s++) {
		const t = theta1 + (dTheta * s) / steps;
		const cosT = Math.cos(t);
		const sinT = Math.sin(t);
		pts.push({
			x: cosPhi * rx * cosT - sinPhi * ry * sinT + cx,
			y: sinPhi * rx * cosT + cosPhi * ry * sinT + cy
		});
	}
	return pts;
}

/**
 * Pure TypeScript SVG path parser into a dense polyline (without equidistant resampling),
 * supporting M/m, L/l, H/h, V/v, C/c, S/s, Q/q, T/t, A/a, Z/z.
 */
export function parseSvgPathDense(svgPath: string): Point2D[] {
	const tokens = svgPath.match(
		/[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g
	);
	if (!tokens || tokens.length === 0) {
		return [];
	}

	const dense: Point2D[] = [];
	let idx = 0;
	let cmd = 'M';
	let curX = 0;
	let curY = 0;
	let startX = 0;
	let startY = 0;
	let prevCtrlX = 0;
	let prevCtrlY = 0;
	let prevCmd = '';

	const isCmd = (tok: string | undefined): boolean =>
		tok !== undefined && /^[A-Za-z]$/.test(tok);

	const readNum = (): number => {
		if (idx >= tokens.length || isCmd(tokens[idx])) return 0;
		const val = Number(tokens[idx] ?? 0);
		idx++;
		return Number.isFinite(val) ? val : 0;
	};

	while (idx < tokens.length) {
		const prevIdx = idx;
		if (isCmd(tokens[idx])) {
			cmd = tokens[idx]!;
			idx++;
		}

		switch (cmd) {
			case 'M':
			case 'm': {
				const nx = readNum();
				const ny = readNum();
				curX = cmd === 'm' ? curX + nx : nx;
				curY = cmd === 'm' ? curY + ny : ny;
				startX = curX;
				startY = curY;
				dense.push({ x: curX, y: curY });
				cmd = cmd === 'm' ? 'l' : 'L';
				prevCmd = 'M';
				break;
			}
			case 'L':
			case 'l': {
				const nx = readNum();
				const ny = readNum();
				curX = cmd === 'l' ? curX + nx : nx;
				curY = cmd === 'l' ? curY + ny : ny;
				dense.push({ x: curX, y: curY });
				prevCmd = 'L';
				break;
			}
			case 'H':
			case 'h': {
				const nx = readNum();
				curX = cmd === 'h' ? curX + nx : nx;
				dense.push({ x: curX, y: curY });
				prevCmd = 'H';
				break;
			}
			case 'V':
			case 'v': {
				const ny = readNum();
				curY = cmd === 'v' ? curY + ny : ny;
				dense.push({ x: curX, y: curY });
				prevCmd = 'V';
				break;
			}
			case 'C':
			case 'c': {
				const rel = cmd === 'c';
				const x1 = (rel ? curX : 0) + readNum();
				const y1 = (rel ? curY : 0) + readNum();
				const x2 = (rel ? curX : 0) + readNum();
				const y2 = (rel ? curY : 0) + readNum();
				const x = (rel ? curX : 0) + readNum();
				const y = (rel ? curY : 0) + readNum();
				const steps = 16;
				for (let s = 1; s <= steps; s++) {
					const t = s / steps;
					const mt = 1 - t;
					const px =
						mt * mt * mt * curX +
						3 * mt * mt * t * x1 +
						3 * mt * t * t * x2 +
						t * t * t * x;
					const py =
						mt * mt * mt * curY +
						3 * mt * mt * t * y1 +
						3 * mt * t * t * y2 +
						t * t * t * y;
					dense.push({ x: px, y: py });
				}
				prevCtrlX = x2;
				prevCtrlY = y2;
				curX = x;
				curY = y;
				prevCmd = 'C';
				break;
			}
			case 'S':
			case 's': {
				const rel = cmd === 's';
				const x1 = prevCmd === 'C' || prevCmd === 'S' ? 2 * curX - prevCtrlX : curX;
				const y1 = prevCmd === 'C' || prevCmd === 'S' ? 2 * curY - prevCtrlY : curY;
				const x2 = (rel ? curX : 0) + readNum();
				const y2 = (rel ? curY : 0) + readNum();
				const x = (rel ? curX : 0) + readNum();
				const y = (rel ? curY : 0) + readNum();
				const steps = 16;
				for (let s = 1; s <= steps; s++) {
					const t = s / steps;
					const mt = 1 - t;
					const px =
						mt * mt * mt * curX +
						3 * mt * mt * t * x1 +
						3 * mt * t * t * x2 +
						t * t * t * x;
					const py =
						mt * mt * mt * curY +
						3 * mt * mt * t * y1 +
						3 * mt * t * t * y2 +
						t * t * t * y;
					dense.push({ x: px, y: py });
				}
				prevCtrlX = x2;
				prevCtrlY = y2;
				curX = x;
				curY = y;
				prevCmd = 'S';
				break;
			}
			case 'Q':
			case 'q': {
				const rel = cmd === 'q';
				const x1 = (rel ? curX : 0) + readNum();
				const y1 = (rel ? curY : 0) + readNum();
				const x = (rel ? curX : 0) + readNum();
				const y = (rel ? curY : 0) + readNum();
				const steps = 12;
				for (let s = 1; s <= steps; s++) {
					const t = s / steps;
					const mt = 1 - t;
					const px = mt * mt * curX + 2 * mt * t * x1 + t * t * x;
					const py = mt * mt * curY + 2 * mt * t * y1 + t * t * y;
					dense.push({ x: px, y: py });
				}
				prevCtrlX = x1;
				prevCtrlY = y1;
				curX = x;
				curY = y;
				prevCmd = 'Q';
				break;
			}
			case 'T':
			case 't': {
				const rel = cmd === 't';
				const x1 = prevCmd === 'Q' || prevCmd === 'T' ? 2 * curX - prevCtrlX : curX;
				const y1 = prevCmd === 'Q' || prevCmd === 'T' ? 2 * curY - prevCtrlY : curY;
				const x = (rel ? curX : 0) + readNum();
				const y = (rel ? curY : 0) + readNum();
				const steps = 12;
				for (let s = 1; s <= steps; s++) {
					const t = s / steps;
					const mt = 1 - t;
					const px = mt * mt * curX + 2 * mt * t * x1 + t * t * x;
					const py = mt * mt * curY + 2 * mt * t * y1 + t * t * y;
					dense.push({ x: px, y: py });
				}
				prevCtrlX = x1;
				prevCtrlY = y1;
				curX = x;
				curY = y;
				prevCmd = 'T';
				break;
			}
			case 'A':
			case 'a': {
				const rel = cmd === 'a';
				const rx = readNum();
				const ry = readNum();
				const xAxisRotation = readNum();
				const largeArcFlag = readNum();
				const sweepFlag = readNum();
				const x = (rel ? curX : 0) + readNum();
				const y = (rel ? curY : 0) + readNum();
				const arcPts = sampleEllipticalArc(
					curX,
					curY,
					rx,
					ry,
					xAxisRotation,
					largeArcFlag,
					sweepFlag,
					x,
					y
				);
				for (const pt of arcPts) {
					dense.push(pt);
				}
				curX = x;
				curY = y;
				prevCmd = 'A';
				break;
			}
			case 'Z':
			case 'z': {
				curX = startX;
				curY = startY;
				dense.push({ x: curX, y: curY });
				prevCmd = 'Z';
				cmd = '';
				break;
			}
			default: {
				if (!isCmd(tokens[idx])) {
					idx++;
				}
				break;
			}
		}

		// Progress guarantee: never stall infinitely on malformed SVG tokens
		if (idx === prevIdx) {
			idx++;
		}
	}

	return dense;
}

/**
 * Pure TypeScript SVG path parser & sampler supporting M/m, L/l, H/h, V/v, C/c, S/s, Q/q, T/t, A/a, Z/z
 * (covering 100% of KanjiVG Cubic/Quadratic/Arc SVG paths without browser DOM dependency).
 */
export function sampleSvgPath32(
	svgPath: string,
	sampleCount: number = DEFAULT_RESAMPLE_COUNT
): { points: Point2D[]; arcLength: number } {
	const dense = parseSvgPathDense(svgPath);
	return resampleEquidistant32(dense, sampleCount);
}

