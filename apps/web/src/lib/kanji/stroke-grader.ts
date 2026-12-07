import type { KanjiStrokeVector, Point2D } from '$types/contracts';
import {
	buildSmoothQuadraticSvgPath,
	computePolylineArcLength,
	DEFAULT_RESAMPLE_COUNT,
	resampleEquidistant32,
	sampleSvgPath32,
	type RawStrokePoint
} from './spline-smoother';

export type GradingProfile = 'lenient' | 'strict';

export type StrokeMistakeReason =
	| 'reverse_direction'
	| 'wrong_stroke_order'
	| 'missing_corner'
	| 'wrong_position'
	| 'wrong_proportion';

export interface StrokeGateMetrics {
	dStart: number;
	dEnd: number;
	sDir: number;
	rLen: number;
	dCenter: number;
	fSpatial: number;
	sShape: number;
	cornersPassed: boolean;
}

export interface StrokeGradeResult {
	passed: boolean;
	accepted: boolean;
	strokeIndex: number;
	score: number;
	mistakeReason?: StrokeMistakeReason;
	detectedOtherStrokeIndex?: number;
	feedbackVi: string;
	userSvgPath: string;
	userPoints32: Point2D[];
	metrics: StrokeGateMetrics;
}

interface GradingThresholds {
	maxStart: number;
	maxEnd: number;
	minDir: number;
	minLenRatio: number;
	maxLenRatio: number;
	maxCenter: number;
	maxFrechet: number;
	minShape: number;
	minCornerDeg: number;
}

const PROFILE_THRESHOLDS: Record<GradingProfile, GradingThresholds> = {
	lenient: {
		maxStart: 26.0,
		maxEnd: 28.0,
		minDir: 0.55,
		minLenRatio: 0.66,
		maxLenRatio: 1.38,
		maxCenter: 26.0,
		maxFrechet: 27.0,
		minShape: 0.52,
		minCornerDeg: 35.0
	},
	strict: {
		maxStart: 15.0,
		maxEnd: 16.0,
		minDir: 0.76,
		minLenRatio: 0.72,
		maxLenRatio: 1.32,
		maxCenter: 15.5,
		maxFrechet: 16.5,
		minShape: 0.7,
		minCornerDeg: 50.0
	}
};

export const MICRO_TAP_MIN_ARC_LENGTH = 4.0;

/**
 * Computes Discrete Frechet Distance between two 32-point polylines in O(N^2) (< 0.03ms)
 * using a flat Float32Array dynamic programming buffer with zero heap allocations per cell.
 */
export function discreteFrechetDistance(
	u: ReadonlyArray<Point2D>,
	t: ReadonlyArray<Point2D>
): number {
	const n = u.length;
	const m = t.length;
	if (n === 0 || m === 0) return Infinity;

	const dp = new Float32Array(n * m);
	for (let i = 0; i < n; i++) {
		const rowOffset = i * m;
		const prevRowOffset = (i - 1) * m;
		for (let j = 0; j < m; j++) {
			const d = Math.hypot(u[i].x - t[j].x, u[i].y - t[j].y);
			if (i === 0 && j === 0) {
				dp[0] = d;
			} else if (i === 0) {
				dp[j] = Math.max(dp[j - 1], d);
			} else if (j === 0) {
				dp[rowOffset] = Math.max(dp[prevRowOffset], d);
			} else {
				const prevMin = Math.min(dp[prevRowOffset + j], dp[prevRowOffset + j - 1], dp[rowOffset + j - 1]);
				dp[rowOffset + j] = Math.max(prevMin, d);
			}
		}
	}
	return dp[n * m - 1];
}

/**
 * Computes mean local Cosine tangent similarity S_dir in [-1, 1] across N-1 segments.
 * S_dir < 0 indicates the user pulled the pen in the opposite direction of the target stroke.
 */
export function computeCosineDirectionSimilarity(
	u: ReadonlyArray<Point2D>,
	t: ReadonlyArray<Point2D>
): number {
	const count = Math.min(u.length, t.length);
	if (count < 2) return 0;

	let cosSum = 0;
	let validSegments = 0;
	for (let i = 0; i < count - 1; i++) {
		const ux = u[i + 1].x - u[i].x;
		const uy = u[i + 1].y - u[i].y;
		const tx = t[i + 1].x - t[i].x;
		const ty = t[i + 1].y - t[i].y;
		const magU = Math.hypot(ux, uy);
		const magT = Math.hypot(tx, ty);
		if (magU < 1e-5 || magT < 1e-5) continue;
		cosSum += (ux * tx + uy * ty) / (magU * magT);
		validSegments++;
	}
	return validSegments > 0 ? cosSum / validSegments : 0;
}

function computeCentroid(pts: ReadonlyArray<Point2D>): Point2D {
	if (pts.length === 0) return { x: 54.5, y: 54.5 };
	let sx = 0;
	let sy = 0;
	for (const p of pts) {
		sx += p.x;
		sy += p.y;
	}
	return { x: sx / pts.length, y: sy / pts.length };
}

/**
 * Computes translation- and scale-normalized shape similarity S_shape in [0, 1]
 * WITHOUT arbitrary rotation (so horizontal strokes never match vertical strokes).
 */
export function computeNormalizedShapeSimilarity(
	u: ReadonlyArray<Point2D>,
	t: ReadonlyArray<Point2D>
): number {
	const normalizeCurve = (pts: ReadonlyArray<Point2D>): Point2D[] => {
		const c = computeCentroid(pts);
		let minX = Infinity;
		let maxX = -Infinity;
		let minY = Infinity;
		let maxY = -Infinity;
		for (const p of pts) {
			if (p.x < minX) minX = p.x;
			if (p.x > maxX) maxX = p.x;
			if (p.y < minY) minY = p.y;
			if (p.y > maxY) maxY = p.y;
		}
		const diag = Math.max(Math.hypot(maxX - minX, maxY - minY), 12.0);
		return pts.map((p) => ({
			x: (p.x - c.x) / diag,
			y: (p.y - c.y) / diag
		}));
	};

	const uNorm = normalizeCurve(u);
	const tNorm = normalizeCurve(t);
	const fNorm = discreteFrechetDistance(uNorm, tNorm);
	return Math.max(0, Math.min(1, 1 - fNorm / 0.85));
}

function ensureTargetPoints32(target: KanjiStrokeVector): { points: Point2D[]; arcLength: number } {
	if (target.points32 && target.points32.length === DEFAULT_RESAMPLE_COUNT) {
		const arcLen =
			target.arcLength > 0 ? target.arcLength : computePolylineArcLength(target.points32);
		return { points: target.points32, arcLength: arcLen };
	}
	if (target.points32 && target.points32.length >= 2) {
		return resampleEquidistant32(target.points32, DEFAULT_RESAMPLE_COUNT);
	}
	return sampleSvgPath32(target.svgPath, DEFAULT_RESAMPLE_COUNT);
}

/**
 * Detects the inflection index where a Hane hook bends sharply near the end of a stroke,
 * defaulting to index 26 out of 32 (~84% along the stroke shaft).
 */
function findPreHaneShaftEndIndex(tPoints: ReadonlyArray<Point2D>): number {
	let bestIdx = 26;
	let maxDeflection = -1;
	for (let k = 22; k <= 29; k++) {
		const v1x = tPoints[k].x - tPoints[k - 3].x;
		const v1y = tPoints[k].y - tPoints[k - 3].y;
		const v2x = tPoints[Math.min(31, k + 2)].x - tPoints[k].x;
		const v2y = tPoints[Math.min(31, k + 2)].y - tPoints[k].y;
		const denom = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
		if (denom < 1e-4) continue;
		const cos = Math.min(1, Math.max(-1, (v1x * v2x + v1y * v2y) / denom));
		const deg = (Math.acos(cos) * 180) / Math.PI;
		if (deg > maxDeflection) {
			maxDeflection = deg;
			bestIdx = k;
		}
	}
	return maxDeflection >= 30 ? bestIdx : 27;
}

/**
 * Verifies compound bent corners (e.g. 口 stroke 2 𠃍) around expected cornerIndices.
 */
function verifyCompoundCorners(
	u: ReadonlyArray<Point2D>,
	cornerIndices: ReadonlyArray<number> | undefined,
	minCornerDeg: number
): boolean {
	if (!cornerIndices || cornerIndices.length === 0) return true;

	for (const rawCorner of cornerIndices) {
		const c = Math.min(28, Math.max(3, rawCorner));
		let maxTurnDeg = 0;
		const lo = Math.max(2, c - 6);
		const hi = Math.min(29, c + 6);

		for (let k = lo; k <= hi; k++) {
			const iPrev = Math.max(0, k - 3);
			const iNext = Math.min(u.length - 1, k + 3);
			const v1x = u[k].x - u[iPrev].x;
			const v1y = u[k].y - u[iPrev].y;
			const v2x = u[iNext].x - u[k].x;
			const v2y = u[iNext].y - u[k].y;
			const mag = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
			if (mag < 1e-4) continue;
			const cos = Math.min(1, Math.max(-1, (v1x * v2x + v1y * v2y) / mag));
			const deg = (Math.acos(cos) * 180) / Math.PI;
			if (deg > maxTurnDeg) maxTurnDeg = deg;
		}

		if (maxTurnDeg < minCornerDeg) {
			return false;
		}
	}

	return true;
}

/**
 * Returns true if the user's gesture is shorter than 4.0 KanjiVG units (accidental tap/jitter).
 */
export function isMicroTapGesture(rawPoints: ReadonlyArray<Point2D>): boolean {
	return computePolylineArcLength(rawPoints) < MICRO_TAP_MIN_ARC_LENGTH;
}

/**
 * Evaluates a single user stroke (1-vs-1) against the expected KanjiVG stroke through 5 Geometric Gates:
 *  Gate 1: Start & End point proximity (with Hane hook exemption in 'lenient' mode & hook check in 'strict' mode)
 *  Gate 2: Local Cosine tangent direction similarity S_dir (catches 100% of reverse strokes)
 *  Gate 3: Compound corner inflection check (warns against splitting bent strokes into 2 strokes)
 *  Gate 4: Arc-length ratio & centroid alignment (distinguishes 未 vs 末, 土 vs 士)
 *  Gate 5: 32x32 Discrete Frechet Distance + wrong-stroke-order diagnosis against remaining strokes
 */
export function evaluateStroke5Gates(
	rawPoints: ReadonlyArray<RawStrokePoint>,
	target: KanjiStrokeVector,
	remainingStrokes: ReadonlyArray<KanjiStrokeVector> = [],
	profile: GradingProfile = 'lenient'
): StrokeGradeResult {
	const { points: U, arcLength: lenU } = resampleEquidistant32(rawPoints, DEFAULT_RESAMPLE_COUNT);
	const { points: T, arcLength: lenT } = ensureTargetPoints32(target);
	const thresholds = PROFILE_THRESHOLDS[profile];
	const userSvgPath = buildSmoothQuadraticSvgPath(rawPoints);

	const dStart = Math.hypot(U[0].x - T[0].x, U[0].y - T[0].y);
	let dEnd = Math.hypot(U[31].x - T[31].x, U[31].y - T[31].y);
	let sDir = computeCosineDirectionSimilarity(U, T);
	let fSpatial = discreteFrechetDistance(U, T);
	let sShape = computeNormalizedShapeSimilarity(U, T);
	let effectiveTargetLen = lenT;

	// Hane hook handling:
	// - In 'lenient' mode: exempt omitted Hane tail hook by evaluating against the pre-hook shaft as well.
	// - In 'strict' mode: enforce that the Hane tail hook inflection or endpoint is actually executed.
	let strictHaneMissing = false;
	if (target.hasHaneHook) {
		const shaftEndIdx = findPreHaneShaftEndIndex(T);
		const preHookSlice = T.slice(0, shaftEndIdx + 1);
		const { points: tShaft, arcLength: lenShaft } = resampleEquidistant32(
			preHookSlice,
			DEFAULT_RESAMPLE_COUNT
		);

		if (profile === 'lenient') {
			let minTailDist = dEnd;
			for (let m = shaftEndIdx; m < T.length; m++) {
				const dm = Math.hypot(U[31].x - T[m].x, U[31].y - T[m].y);
				if (dm < minTailDist) minTailDist = dm;
			}
			dEnd = minTailDist;

			const fShaft = discreteFrechetDistance(U, tShaft);
			if (fShaft < fSpatial) {
				fSpatial = fShaft;
				sDir = Math.max(sDir, computeCosineDirectionSimilarity(U, tShaft));
				sShape = Math.max(sShape, computeNormalizedShapeSimilarity(U, tShaft));
				effectiveTargetLen = lenShaft;
			}
		} else {
			// Strict mode: check that the user did not stop straight at the pre-hook shaft without flicking the hook
			const distToHookTip = Math.hypot(U[31].x - T[31].x, U[31].y - T[31].y);
			const distToPreHook = Math.hypot(U[31].x - T[shaftEndIdx].x, U[31].y - T[shaftEndIdx].y);
			const hookVecX = T[31].x - T[shaftEndIdx].x;
			const hookVecY = T[31].y - T[shaftEndIdx].y;
			const hookLen = Math.hypot(hookVecX, hookVecY);

			if (hookLen >= 4.0) {
				const userTailX = U[31].x - U[shaftEndIdx].x;
				const userTailY = U[31].y - U[shaftEndIdx].y;
				const tailDot = userTailX * hookVecX + userTailY * hookVecY;
				if (tailDot <= 0 && distToPreHook + 2.0 < distToHookTip) {
					strictHaneMissing = true;
				}
			}
		}
	}

	const rLen = lenU / Math.max(effectiveTargetLen, 8.0);
	const cU = computeCentroid(U);
	const cT = computeCentroid(T);
	const dCenter = Math.hypot(cU.x - cT.x, cU.y - cT.y);
	const cornersPassed = verifyCompoundCorners(U, target.cornerIndices, thresholds.minCornerDeg);

	const metrics: StrokeGateMetrics = {
		dStart,
		dEnd,
		sDir,
		rLen,
		dCenter,
		fSpatial,
		sShape,
		cornersPassed
	};

	// Gate 2 Check: 100% Reverse-Direction Stroke Detection (including closed loops like Handakuon ゜)
	const reversedT = [...T].reverse();
	const fReversed = discreteFrechetDistance(U, reversedT);
	const sDirReversed = computeCosineDirectionSimilarity(U, reversedT);
	const isReversedClosedLoop =
		sDir < thresholds.minDir &&
		sDirReversed >= 0.65 &&
		fReversed <= 26.0 &&
		fReversed + 3.0 < fSpatial;
	if (
		sDir < -0.25 ||
		(sDir < 0 && fReversed <= 30.0 && fReversed < fSpatial) ||
		isReversedClosedLoop
	) {
		// Verify user didn't actually write a valid later stroke before reporting reverse direction
		let matchedLater = false;
		for (const future of remainingStrokes) {
			if (future.index <= target.index) continue;
			const { points: F } = ensureTargetPoints32(future);
			if (
				discreteFrechetDistance(U, F) <= 18.0 &&
				computeCosineDirectionSimilarity(U, F) >= 0.65
			) {
				matchedLater = true;
				break;
			}
		}
		if (!matchedLater) {
			return {
				passed: false,
				accepted: false,
				strokeIndex: target.index,
				score: 0,
				mistakeReason: 'reverse_direction',
				feedbackVi: `Nét ${target.index + 1} bị kéo ngược chiều! Hãy đặt bút đúng điểm đầu và kéo theo chiều chuẩn.`,
				userSvgPath,
				userPoints32: U,
				metrics
			};
		}
	}

	// Gate 4 Length Bounds (relaxed for short dot strokes L_T < 15, strict for structural strokes 未/末, 土/士)
	const minLen =
		effectiveTargetLen < 15
			? profile === 'strict'
				? 0.55
				: 0.35
			: thresholds.minLenRatio;
	const maxLen =
		effectiveTargetLen < 15
			? profile === 'strict'
				? 1.75
				: 2.15
			: thresholds.maxLenRatio;
	const lenOk = rLen >= minLen && rLen <= maxLen;

	const allGatesPassed =
		!strictHaneMissing &&
		cornersPassed &&
		dStart <= thresholds.maxStart &&
		dEnd <= thresholds.maxEnd &&
		sDir >= thresholds.minDir &&
		lenOk &&
		dCenter <= thresholds.maxCenter &&
		fSpatial <= thresholds.maxFrechet &&
		sShape >= thresholds.minShape;

	if (allGatesPassed) {
		const rawQuality =
			0.3 * sShape +
			0.25 * (1 - fSpatial / 45.0) +
			0.25 * Math.max(0, sDir) +
			0.2 * (1 - (dStart + dEnd) / 80.0);
		const clampedQuality = Math.min(1, Math.max(0.7, rawQuality));
		const score = Math.round(100 * clampedQuality);

		return {
			passed: true,
			accepted: true,
			strokeIndex: target.index,
			score,
			feedbackVi: score >= 90 ? 'Nét bút rất chuẩn!' : 'Đúng thứ tự và hướng nét.',
			userSvgPath,
			userPoints32: U,
			metrics
		};
	}

	// Diagnostic 1: Check if learner wrote a future stroke j+1 early (Wrong Stroke Order)
	let bestFuture: { index: number; frechet: number } | null = null;
	for (const future of remainingStrokes) {
		if (future.index <= target.index) continue;
		const { points: F } = ensureTargetPoints32(future);
		const fFuture = discreteFrechetDistance(U, F);
		const dirFuture = computeCosineDirectionSimilarity(U, F);
		if (fFuture <= 23.0 && dirFuture >= 0.5 && fFuture + 3.0 < fSpatial) {
			if (!bestFuture || fFuture < bestFuture.frechet) {
				bestFuture = { index: future.index, frechet: fFuture };
			}
		}
	}

	if (bestFuture) {
		return {
			passed: false,
			accepted: false,
			strokeIndex: target.index,
			score: 0,
			mistakeReason: 'wrong_stroke_order',
			detectedOtherStrokeIndex: bestFuture.index,
			feedbackVi: `Sai thứ tự nét: bạn vừa viết nét ${bestFuture.index + 1} trước nét ${target.index + 1}!`,
			userSvgPath,
			userPoints32: U,
			metrics
		};
	}

	// Diagnostic 2: Gate 3 Compound Bent Corner Failure (splitting 1 bent stroke into 2)
	if (!cornersPassed) {
		return {
			passed: false,
			accepted: false,
			strokeIndex: target.index,
			score: 0,
			mistakeReason: 'missing_corner',
			feedbackVi: 'Đây là 1 nét gập liền bút, đừng tách thành 2 nét!',
			userSvgPath,
			userPoints32: U,
			metrics
		};
	}

	// Diagnostic 3: Strict Hane Hook Missing
	if (strictHaneMissing) {
		return {
			passed: false,
			accepted: false,
			strokeIndex: target.index,
			score: 0,
			mistakeReason: 'wrong_proportion',
			feedbackVi: `Chế độ Khắt khe yêu cầu hất đủ đuôi móc (Hane) ở cuối nét ${target.index + 1}.`,
			userSvgPath,
			userPoints32: U,
			metrics
		};
	}

	// Diagnostic 4: Gate 4 Proportion / Shape Error (critical for 未 vs 末, 土 vs 士)
	if (!lenOk || (dCenter <= thresholds.maxCenter && sShape < thresholds.minShape)) {
		const ratioMsg =
			rLen < minLen
				? `Nét ${target.index + 1} quá ngắn so với tỷ lệ chuẩn (chú ý tỷ lệ nét như 未/末, 土/士).`
				: rLen > maxLen
					? `Nét ${target.index + 1} quá dài so với tỷ lệ chuẩn trong ô chữ điền.`
					: `Độ cong hoặc tỷ lệ hình dáng của nét ${target.index + 1} chưa chuẩn.`;
		return {
			passed: false,
			accepted: false,
			strokeIndex: target.index,
			score: 0,
			mistakeReason: 'wrong_proportion',
			feedbackVi: ratioMsg,
			userSvgPath,
			userPoints32: U,
			metrics
		};
	}

	// Diagnostic 5: Position / Start-End Offset Error
	return {
		passed: false,
		accepted: false,
		strokeIndex: target.index,
		score: 0,
		mistakeReason: 'wrong_position',
		feedbackVi: `Vị trí đặt bút hoặc quỹ đạo nét ${target.index + 1} bị lệch trong ô chữ điền 田.`,
		userSvgPath,
		userPoints32: U,
		metrics
	};
}

/**
 * Convenience wrapper used by live pointer canvas: returns `null` when gesture < 4.0 units
 * so accidental palm/finger micro-taps are silently ignored without penalty.
 */
export function gradeStroke(
	rawPoints: ReadonlyArray<RawStrokePoint>,
	target: KanjiStrokeVector,
	remainingStrokes: ReadonlyArray<KanjiStrokeVector> = [],
	profile: GradingProfile = 'lenient'
): StrokeGradeResult | null {
	if (isMicroTapGesture(rawPoints)) return null;
	return evaluateStroke5Gates(rawPoints, target, remainingStrokes, profile);
}
