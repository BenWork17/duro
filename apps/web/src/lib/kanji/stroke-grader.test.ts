import { describe, expect, it } from 'vitest';
import type { KanjiStrokeVector, Point2D } from '$types/contracts';
import { recognizeHandwriting1vN, warmupHandwritingIndex } from '$workers/handwriting-1vn.worker';
import { getKanaPracticeVGData } from './kana-data';
import { EMBEDDED_KANJI_PROFILES, parseKanjiQueryList } from './kanjivg-client';
import {
	computeDynamicStrokeWidth,
	resampleEquidistant32,
	sampleSvgPath32,
	smoothStrokeCatmullRom
} from './spline-smoother';
import {
	computeCosineDirectionSimilarity,
	discreteFrechetDistance,
	evaluateStroke5Gates,
	gradeStroke
} from './stroke-grader';

function jitterPoints(points: ReadonlyArray<Point2D>, offsetX = 1.8, offsetY = -1.4): Point2D[] {
	return points.map((p, idx) => ({
		x: p.x + offsetX + Math.sin(idx * 0.5) * 0.6,
		y: p.y + offsetY + Math.cos(idx * 0.4) * 0.6
	}));
}

describe('Spline Smoother & Equidistant N=32 Resampler', () => {
	it('resamples arbitrary polylines to N=32 equidistant points along [0, 109]x[0, 109]', () => {
		const raw: Point2D[] = [
			{ x: 15, y: 40 },
			{ x: 30, y: 40 },
			{ x: 92, y: 40 }
		];
		const { points, arcLength } = resampleEquidistant32(raw, 32);

		expect(points).toHaveLength(32);
		expect(arcLength).toBeCloseTo(77, 3);
		expect(points[0]).toEqual({ x: 15, y: 40 });
		expect(points[31]).toEqual({ x: 92, y: 40 });

		const expectedStep = 77 / 31;
		for (let i = 1; i < points.length; i++) {
			const segDist = Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
			expect(segDist).toBeCloseTo(expectedStep, 3);
		}
	});

	it('smooths right-angle corners via Centripetal Catmull-Rom (alpha=0.5) without huge overshoot and modulates stroke width', () => {
		const cornerRaw = [
			{ x: 20, y: 20, pressure: 0.85, timestamp: 0 },
			{ x: 50, y: 20, pressure: 0.75, timestamp: 24 },
			{ x: 80, y: 20, pressure: 0.7, timestamp: 48 },
			{ x: 80, y: 55, pressure: 0.5, timestamp: 65 },
			{ x: 80, y: 85, pressure: 0.25, timestamp: 78 }
		];
		const smoothed = smoothStrokeCatmullRom(cornerRaw, 4, 0.5);
		expect(smoothed.length).toBeGreaterThan(cornerRaw.length);

		// Centripetal alpha=0.5 prevents wild self-intersecting loops outside bounding box
		for (const pt of smoothed) {
			expect(pt.x).toBeGreaterThanOrEqual(17);
			expect(pt.x).toBeLessThanOrEqual(84);
			expect(pt.y).toBeGreaterThanOrEqual(17);
			expect(pt.y).toBeLessThanOrEqual(88);
		}

		const firmSlowWidth = computeDynamicStrokeWidth(
			{ x: 20, y: 20, pressure: 0.9, timestamp: 0 },
			{ x: 23, y: 20, pressure: 0.9, timestamp: 40 }
		);
		const fastFlickWidth = computeDynamicStrokeWidth(
			{ x: 50, y: 50, pressure: 0.2, timestamp: 0 },
			{ x: 85, y: 50, pressure: 0.2, timestamp: 8 }
		);
		expect(firmSlowWidth).toBeGreaterThan(fastFlickWidth);
	});
});

describe('5-Gate Vector Kanji Stroke Grader (Discrete Frechet 32x32)', () => {
	it('grades valid standard strokes accurately in both lenient and strict profiles', () => {
		const ben = EMBEDDED_KANJI_PROFILES.get('勉')!;
		expect(ben.vg.strokeCount).toBe(10);

		for (let i = 0; i < ben.vg.strokes.length; i++) {
			const target = ben.vg.strokes[i]!;
			const remaining = ben.vg.strokes.slice(i + 1);
			const userDrawn = jitterPoints(target.points32, 1.5, -1.2);

			const lenientRes = evaluateStroke5Gates(userDrawn, target, remaining, 'lenient');
			expect(lenientRes.passed).toBe(true);
			expect(lenientRes.score).toBeGreaterThanOrEqual(75);

			const strictRes = evaluateStroke5Gates(userDrawn, target, remaining, 'strict');
			expect(strictRes.passed).toBe(true);
			expect(strictRes.score).toBeGreaterThanOrEqual(75);
		}
	});

	it('catches 100% of reverse-direction strokes (S_dir < 0)', () => {
		const nichi = EMBEDDED_KANJI_PROFILES.get('日')!;
		const stroke1Vertical = nichi.vg.strokes[0]!;
		const stroke3Horizontal = nichi.vg.strokes[2]!;

		// Draw vertical stroke bottom-to-top (reversed!)
		const reversedVertical = [...stroke1Vertical.points32].reverse();
		expect(computeCosineDirectionSimilarity(reversedVertical, stroke1Vertical.points32)).toBeLessThan(
			-0.9
		);

		const resVert = evaluateStroke5Gates(
			reversedVertical,
			stroke1Vertical,
			nichi.vg.strokes.slice(1),
			'lenient'
		);
		expect(resVert.passed).toBe(false);
		expect(resVert.metrics.sDir).toBeLessThan(0);
		expect(resVert.mistakeReason).toBe('reverse_direction');

		// Draw horizontal stroke right-to-left (reversed!)
		const reversedHoriz = [...stroke3Horizontal.points32].reverse();
		const resHoriz = evaluateStroke5Gates(
			reversedHoriz,
			stroke3Horizontal,
			nichi.vg.strokes.slice(3),
			'strict'
		);
		expect(resHoriz.passed).toBe(false);
		expect(resHoriz.metrics.sDir).toBeLessThan(0);
		expect(resHoriz.mistakeReason).toBe('reverse_direction');
	});

	it('diagnoses wrong stroke order when learner writes a later stroke j+1 before expected k+1', () => {
		const nichi = EMBEDDED_KANJI_PROFILES.get('日')!;
		const expectedStroke1 = nichi.vg.strokes[0]!; // index 0 (stroke 1: left vertical)
		const remainingStrokes = nichi.vg.strokes.slice(1);
		const prematureStroke4 = nichi.vg.strokes[3]!; // index 3 (stroke 4: bottom horizontal)

		const verdict = evaluateStroke5Gates(
			jitterPoints(prematureStroke4.points32, 0.8, 0.5),
			expectedStroke1,
			remainingStrokes,
			'lenient'
		);

		expect(verdict.passed).toBe(false);
		expect(verdict.mistakeReason).toBe('wrong_stroke_order');
		expect(verdict.detectedOtherStrokeIndex).toBe(3);
		expect(verdict.feedbackVi).toContain('nét 4 trước nét 1');
	});

	it('exempts omitted Hane tail hook in lenient mode while enforcing it in strict mode', () => {
		// Vertical stroke with a pronounced upward-left Hane hook at the bottom (㇚)
		const haneSvg = 'M 55 16 L 55 86 L 41 75';
		const sampled = sampleSvgPath32(haneSvg, 32);
		const haneStroke: KanjiStrokeVector = {
			index: 1,
			svgPath: haneSvg,
			points32: sampled.points,
			arcLength: sampled.arcLength,
			hasHaneHook: true
		};

		// User draws straight vertical shaft from (55, 16) down to (55, 86) WITHOUT flicking the hook
		const hooklessUserStroke: Point2D[] = [
			{ x: 55, y: 16 },
			{ x: 55, y: 51 },
			{ x: 55, y: 86 }
		];

		const lenientVerdict = evaluateStroke5Gates(hooklessUserStroke, haneStroke, [], 'lenient');
		expect(lenientVerdict.passed).toBe(true);
		expect(lenientVerdict.score).toBeGreaterThanOrEqual(75);

		const strictVerdict = evaluateStroke5Gates(hooklessUserStroke, haneStroke, [], 'strict');
		expect(strictVerdict.passed).toBe(false);

		// When user DOES draw the Hane hook, strict mode passes cleanly
		const fullHookUserStroke: Point2D[] = [
			{ x: 55, y: 16 },
			{ x: 55, y: 86 },
			{ x: 42, y: 76 }
		];
		const strictWithHook = evaluateStroke5Gates(fullHookUserStroke, haneStroke, [], 'strict');
		expect(strictWithHook.passed).toBe(true);
	});

	it('enforces compound bent corners (cornerIndices) and warns against splitting 1 bent stroke into 2', () => {
		const nichi = EMBEDDED_KANJI_PROFILES.get('日')!;
		const compoundBentStroke = nichi.vg.strokes[1]!; // M 31 21 L 78 21 L 78 87 (corners: [13])

		// User tries to split the bent stroke by only drawing the top horizontal bar and lifting the pen
		const splitTopOnly: Point2D[] = [
			{ x: 31, y: 21 },
			{ x: 55, y: 21 },
			{ x: 78, y: 21 }
		];

		const verdict = evaluateStroke5Gates(
			splitTopOnly,
			compoundBentStroke,
			nichi.vg.strokes.slice(2),
			'lenient'
		);
		expect(verdict.passed).toBe(false);
		expect(verdict.mistakeReason).toBe('missing_corner');
		expect(verdict.feedbackVi).toBe('Đây là 1 nét gập liền bút, đừng tách thành 2 nét!');
	});

	it('distinguishes stroke length proportions (未 vs 末) and silently ignores < 4.0 micro-taps', () => {
		const mi = EMBEDDED_KANJI_PROFILES.get('未')!;
		const shortTopHorizontal = mi.vg.strokes[0]!; // M 31 31 L 77 31 (length ~46)

		// User draws an excessively long top stroke (length 90, turning 未 into 末!) in strict mode
		const overlyLongTop: Point2D[] = [
			{ x: 9, y: 31 },
			{ x: 54, y: 31 },
			{ x: 99, y: 31 }
		];
		const strictRes = evaluateStroke5Gates(overlyLongTop, shortTopHorizontal, [], 'strict');
		expect(strictRes.passed).toBe(false);
		expect(strictRes.mistakeReason).toBe('wrong_proportion');

		// Micro-tap (< 4.0 units) returns null via gradeStroke
		const accidentalTap: Point2D[] = [
			{ x: 50, y: 50 },
			{ x: 51.5, y: 51.2 }
		];
		expect(gradeStroke(accidentalTap, shortTopHorizontal, [], 'lenient')).toBeNull();
		expect(discreteFrechetDistance(shortTopHorizontal.points32, shortTopHorizontal.points32)).toBe(0);
	});
});

describe('Order-Invariant 1-vs-N Handwriting Recognizer, Query Parser & Kana Vectors', () => {
	it('recognizes Kanji accurately in < 35ms even when strokes are drawn in shuffled order with reversed direction', () => {
		warmupHandwritingIndex();
		const ben = EMBEDDED_KANJI_PROFILES.get('勉')!;
		const originalStrokes = ben.vg.strokes.map((s) => jitterPoints(s.points32, 1.4, -1.1));

		// Shuffle stroke order completely (write 力 radical first, then 免 strokes backwards!)
		const shuffled = [
			originalStrokes[9]!,
			[...originalStrokes[8]!].reverse(),
			...originalStrokes.slice(0, 8).reverse()
		];

		const t0 = performance.now();
		const candidates = recognizeHandwriting1vN(shuffled, 12);
		const elapsedMs = performance.now() - t0;

		expect(candidates.length).toBeLessThanOrEqual(12);
		expect(candidates.length).toBeGreaterThan(0);
		expect(elapsedMs).toBeLessThan(35);
		expect(candidates[0]!.char).toBe('勉');
		expect(candidates[0]!.sinoVi).toBe('MIỄN');
	});

	it('parses ?kanji=勉,強 query strings and generates 32-point Kana stroke vectors for Seion/Dakuon/Yoon', () => {
		expect(parseKanjiQueryList('勉,強')).toEqual(['勉', '強']);
		expect(parseKanjiQueryList('勉強する')).toEqual(['勉', '強']);

		const hiraA = getKanaPracticeVGData('あ');
		expect(hiraA.strokeCount).toBe(3);
		expect(hiraA.strokes[0]!.points32).toHaveLength(32);

		const dakuGa = getKanaPracticeVGData('が');
		expect(dakuGa.strokeCount).toBe(5); // か (3) + dakuten ゛ (2)

		const yoonKya = getKanaPracticeVGData('きゃ');
		expect(yoonKya.strokeCount).toBe(7); // き (4) + ゃ (3)
	});
});

