import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/public', () => ({
	env: { PUBLIC_API_BASE_URL: '' }
}));

import type { KanjiStrokeVector, Point2D } from '$types/contracts';
import {
	enrichTemplatesFromStaticBundles,
	recognizeHandwriting1vN,
	warmupHandwritingIndex
} from '$workers/handwriting-1vn.worker';
import { getKanaPracticeVGData } from './kana-data';
import {
	createFallbackKanjiProfile,
	EMBEDDED_KANJI_PROFILES,
	loadKanjiPracticeProfile,
	parseKanjiQueryList
} from './kanjivg-client';
import {
	computeDynamicStrokeWidth,
	computeTerminalTipSegment,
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

describe('Spline Smoother, SVG Path Parser & Equidistant N=32 Resampler', () => {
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

	it('smooths right-angle corners via Centripetal Catmull-Rom (alpha=0.5) without huge overshoot and connects terminal wet-ink half-step', () => {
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

		const tipSeg = computeTerminalTipSegment(cornerRaw, 4.1);
		expect(tipSeg).not.toBeNull();
		expect(tipSeg!.x1).toBe(80);
		expect(tipSeg!.y1).toBe(85);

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

	it('parses compact KanjiVG paths (c1.5-2.3-4.1.8), smooth quadratic q...t, elliptical arcs a/A, and guards missing command numbers (M-P1-17)', () => {
		// 1. Compact KanjiVG notation without whitespace before negative/decimal tokens + chained s
		const compactKvg = sampleSvgPath32('M30.5,15.2c1.5-2.3-4.1.8-6,10s-2,5-5,12', 32);
		expect(compactKvg.points).toHaveLength(32);
		expect(compactKvg.arcLength).toBeGreaterThan(22);
		expect(compactKvg.points[0]!.x).toBeCloseTo(30.5, 3);
		expect(compactKvg.points[0]!.y).toBeCloseTo(15.2, 3);
		expect(compactKvg.points[31]!.x).toBeCloseTo(19.5, 3);
		expect(compactKvg.points[31]!.y).toBeCloseTo(37.2, 3);

		// 2. Quadratic q followed by smooth quadratic t (reflected control point)
		const quadSmooth = sampleSvgPath32('M 15 20 q 10 20 30 40 t 12 -4', 32);
		expect(quadSmooth.points).toHaveLength(32);
		expect(quadSmooth.arcLength).toBeGreaterThan(55);
		expect(quadSmooth.points[0]).toEqual({ x: 15, y: 20 });
		expect(quadSmooth.points[31]!.x).toBeCloseTo(57, 3);
		expect(quadSmooth.points[31]!.y).toBeCloseTo(56, 3);

		// 3. Elliptical arc command `a`
		const arcSample = sampleSvgPath32('M 20 54 a 15 15 0 1 0 30 0', 32);
		expect(arcSample.points).toHaveLength(32);
		expect(arcSample.arcLength).toBeGreaterThan(42);
		expect(arcSample.points[31]!.x).toBeCloseTo(50, 3);
		expect(arcSample.points[31]!.y).toBeCloseTo(54, 3);

		// 4. Truncated command (`L 30` missing y) must NOT swallow next command letter `C`
		const truncated = sampleSvgPath32('M 10 20 L 30 C 40 50 60 70 80 90', 32);
		expect(truncated.points).toHaveLength(32);
		for (const pt of truncated.points) {
			expect(Number.isFinite(pt.x)).toBe(true);
			expect(Number.isFinite(pt.y)).toBe(true);
		}
		expect(truncated.points[31]!.x).toBeCloseTo(80, 3);
		expect(truncated.points[31]!.y).toBeCloseTo(90, 3);
	});

	it('terminates cleanly on malformed SVG paths like Z followed by stray numeric tokens without infinite loop (H11)', () => {
		const malformed = sampleSvgPath32('M 10 10 L 40 40 Z 5', 32);
		expect(malformed.points).toHaveLength(32);
		for (const pt of malformed.points) {
			expect(Number.isFinite(pt.x)).toBe(true);
			expect(Number.isFinite(pt.y)).toBe(true);
		}

		const multiMalformed = sampleSvgPath32('M 15 15 z 5 20 Z 99 100', 32);
		expect(multiMalformed.points).toHaveLength(32);
		for (const pt of multiMalformed.points) {
			expect(Number.isFinite(pt.x)).toBe(true);
			expect(Number.isFinite(pt.y)).toBe(true);
		}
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

	it('rejects writing 士 into 土 and 末 into 未 even in default lenient mode (M-P1-21) and ignores < 4.0 micro-taps', () => {
		const tsuchi = EMBEDDED_KANJI_PROFILES.get('土')!;
		const shi = EMBEDDED_KANJI_PROFILES.get('士')!;
		const mi = EMBEDDED_KANJI_PROFILES.get('未')!;
		const matsu = EMBEDDED_KANJI_PROFILES.get('末')!;

		// 1. Writing 士 stroke 1 (long top bar, len=76) into 土 stroke 1 (short top bar, len=52) in 'lenient' mode
		const shiIntoTsuchi1 = evaluateStroke5Gates(
			shi.vg.strokes[0]!.points32,
			tsuchi.vg.strokes[0]!,
			tsuchi.vg.strokes.slice(1),
			'lenient'
		);
		expect(shiIntoTsuchi1.passed).toBe(false);
		expect(shiIntoTsuchi1.mistakeReason).toBe('wrong_proportion');

		// 2. Writing 土 stroke 3 (long bottom bar, len=78) into 士 stroke 3 (short bottom bar, len=54) in 'lenient' mode
		const tsuchiIntoShi3 = evaluateStroke5Gates(
			tsuchi.vg.strokes[2]!.points32,
			shi.vg.strokes[2]!,
			[],
			'lenient'
		);
		expect(tsuchiIntoShi3.passed).toBe(false);
		expect(tsuchiIntoShi3.mistakeReason).toBe('wrong_proportion');

		// 3. Writing 末 strokes 1 & 2 into 未 strokes 1 & 2 (and vice versa) in 'lenient' mode
		const matsuIntoMi1 = evaluateStroke5Gates(
			matsu.vg.strokes[0]!.points32,
			mi.vg.strokes[0]!,
			mi.vg.strokes.slice(1),
			'lenient'
		);
		expect(matsuIntoMi1.passed).toBe(false);
		expect(matsuIntoMi1.mistakeReason).toBe('wrong_proportion');

		const matsuIntoMi2 = evaluateStroke5Gates(
			matsu.vg.strokes[1]!.points32,
			mi.vg.strokes[1]!,
			mi.vg.strokes.slice(2),
			'lenient'
		);
		expect(matsuIntoMi2.passed).toBe(false);
		expect(matsuIntoMi2.mistakeReason).toBe('wrong_proportion');

		const miIntoMatsu1 = evaluateStroke5Gates(
			mi.vg.strokes[0]!.points32,
			matsu.vg.strokes[0]!,
			matsu.vg.strokes.slice(1),
			'lenient'
		);
		expect(miIntoMatsu1.passed).toBe(false);
		expect(miIntoMatsu1.mistakeReason).toBe('wrong_proportion');

		// Micro-tap (< 4.0 units) returns null via gradeStroke
		const accidentalTap: Point2D[] = [
			{ x: 50, y: 50 },
			{ x: 51.5, y: 51.2 }
		];
		expect(gradeStroke(accidentalTap, mi.vg.strokes[0]!, [], 'lenient')).toBeNull();
		expect(discreteFrechetDistance(mi.vg.strokes[0]!.points32, mi.vg.strokes[0]!.points32)).toBe(0);
	});

	it('never produces NaN across any StrokeGateMetrics field for degenerate coincident inputs', () => {
		const target = EMBEDDED_KANJI_PROFILES.get('日')!.vg.strokes[0]!;
		const coincidentPair: Point2D[] = [
			{ x: 50, y: 50 },
			{ x: 50, y: 50 }
		];
		const singlePt: Point2D[] = [{ x: 50, y: 50 }];

		for (const input of [coincidentPair, singlePt]) {
			const res = evaluateStroke5Gates(input, target, [], 'lenient');
			expect(Number.isFinite(res.score)).toBe(true);
			expect(Number.isFinite(res.metrics.dStart)).toBe(true);
			expect(Number.isFinite(res.metrics.dEnd)).toBe(true);
			expect(Number.isFinite(res.metrics.sDir)).toBe(true);
			expect(Number.isFinite(res.metrics.rLen)).toBe(true);
			expect(Number.isFinite(res.metrics.dCenter)).toBe(true);
			expect(Number.isFinite(res.metrics.fSpatial)).toBe(true);
			expect(Number.isFinite(res.metrics.sShape)).toBe(true);
		}
	});

	it('grades authentic counter-clockwise Handakuon maru ゜ (ぱ/パ) as passed and preserves circular Yoon ゜ aspect ratio (M-P1-20, M-P2-16)', () => {
		const hiraPa = getKanaPracticeVGData('ぱ');
		const kataPa = getKanaPracticeVGData('パ');
		const maruHira = hiraPa.strokes[hiraPa.strokes.length - 1]!;
		const maruKata = kataPa.strokes[kataPa.strokes.length - 1]!;

		// Construct an independent counter-clockwise circle around (89, 19.5) radius ~6.5
		// starting at ~11 o'clock (top-left) -> left -> bottom -> right -> top
		const ccwHandwrittenMaru: Point2D[] = [];
		const cx = 89;
		const cy = 19.5;
		const r = 6.5;
		// In screen SVG coords (+y down), counter-clockwise decreases angle theta from -2.15 rad down to -2.15 - 2*pi + 0.25
		const startTheta = -2.15;
		const endTheta = startTheta - (Math.PI * 2 - 0.3);
		for (let i = 0; i < 24; i++) {
			const theta = startTheta + ((endTheta - startTheta) * i) / 23;
			ccwHandwrittenMaru.push({
				x: cx + r * Math.cos(theta),
				y: cy + r * Math.sin(theta)
			});
		}

		const passHira = evaluateStroke5Gates(ccwHandwrittenMaru, maruHira, [], 'lenient');
		expect(passHira.passed).toBe(true);
		expect(passHira.metrics.sDir).toBeGreaterThan(0.6);

		const passKata = evaluateStroke5Gates(ccwHandwrittenMaru, maruKata, [], 'lenient');
		expect(passKata.passed).toBe(true);

		// Reversed (clockwise) maru must be rejected as reverse_direction
		const cwHandwrittenMaru = [...ccwHandwrittenMaru].reverse();
		const failCw = evaluateStroke5Gates(cwHandwrittenMaru, maruHira, [], 'lenient');
		expect(failCw.passed).toBe(false);
		expect(failCw.mistakeReason).toBe('reverse_direction');

		// Yoon ぴゃ / ピャ maru must stay circular (~1:1 aspect ratio, not crushed by 0.54/0.84)
		for (const [yoonText, maruStrokeIdx] of [
			['ぴゃ', 1], // ひ (1) + ゜ (1) + ゃ (3)
			['ピャ', 2] // ヒ (2) + ゜ (1) + ャ (2)
		] as const) {
			const yoonVg = getKanaPracticeVGData(yoonText);
			expect(yoonVg.strokeCount).toBe(5);
			const maruStroke = yoonVg.strokes[maruStrokeIdx]!;
			const xs = maruStroke.points32.map((p) => p.x);
			const ys = maruStroke.points32.map((p) => p.y);
			const maruW = Math.max(...xs) - Math.min(...xs);
			const maruH = Math.max(...ys) - Math.min(...ys);
			expect(maruW / maruH).toBeGreaterThan(0.78);
			expect(maruW / maruH).toBeLessThan(1.25);
		}

		// Splitting Katakana コ bent stroke 1 into just top horizontal bar triggers missing_corner
		const kataKo = getKanaPracticeVGData('コ');
		expect(kataKo.strokes[0]!.cornerIndices?.length).toBeGreaterThan(0);
		const splitKoTop: Point2D[] = [
			{ x: 26, y: 27 },
			{ x: 53, y: 27 },
			{ x: 81, y: 27 }
		];
		const koVerdict = evaluateStroke5Gates(splitKoTop, kataKo.strokes[0]!, kataKo.strokes.slice(1), 'lenient');
		expect(koVerdict.passed).toBe(false);
		expect(koVerdict.mistakeReason).toBe('missing_corner');
	});
});

describe('Order-Invariant 1-vs-N Handwriting Recognizer, 60-Kanji Bundle & Kana Vectors', () => {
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

	it('enriches 36 expanded Kanji from kanjivg-bundle.json + core-seed.json, recognizes voiced Kana, and never leaks or coerces unknown chars into 勉 (M-P0-08, M-P2-12)', async () => {
		const staticDir = resolvePath(process.cwd(), 'static/data');
		const bundleJson = JSON.parse(
			readFileSync(resolvePath(staticDir, 'kanjivg-bundle.json'), 'utf8')
		) as Record<string, unknown>;
		const coreSeedJson = JSON.parse(
			readFileSync(resolvePath(staticDir, 'core-seed.json'), 'utf8')
		) as Record<string, unknown>;

		const mockStaticFetch: typeof fetch = async (input) => {
			const url = String(input);
			if (url.includes('/data/kanjivg-bundle.json')) {
				return new Response(JSON.stringify(bundleJson), { status: 200 });
			}
			if (url.includes('/data/core-seed.json')) {
				return new Response(JSON.stringify(coreSeedJson), { status: 200 });
			}
			return new Response('Not Found', { status: 404 });
		};

		// 1. Enrich Worker templates from kanjivg-bundle.json alone (no core-seed fetch needed in worker)
		await enrichTemplatesFromStaticBundles(mockStaticFetch);

		for (const targetChar of ['中', '国', '報']) {
			const profile = await loadKanjiPracticeProfile(targetChar, mockStaticFetch);
			expect(profile.char).toBe(targetChar);
			expect(profile.vg.strokes.length).toBeGreaterThan(0);
			expect(profile.sinoVietnamese).not.toBe('HÁN TỰ');
			// Stage 3 clozePrompts must NEVER expose the target Kanji character on the prompt display!
			for (const cp of profile.clozePrompts) {
				expect(cp.clozeDisplay.includes(targetChar)).toBe(false);
				expect(cp.readingHiragana.includes(targetChar)).toBe(false);
			}

			const drawn = profile.vg.strokes.map((s) => jitterPoints(s.points32, 1.1, -0.9));
			const topHits = recognizeHandwriting1vN(drawn, 5);
			expect(topHits[0]!.char).toBe(targetChar);
		}

		// 2. Recognizes voiced/semi-voiced Kana (が, ぱ, パ) included via M-P2-12
		for (const voicedKana of ['が', 'ぱ', 'パ']) {
			const kvg = getKanaPracticeVGData(voicedKana);
			const drawnKana = kvg.strokes.map((s) => jitterPoints(s.points32, 0.8, -0.6));
			const hits = recognizeHandwriting1vN(drawnKana, 5);
			expect(hits.some((h) => h.char === voicedKana)).toBe(true);
		}

		// 3. Unknown out-of-corpus Kanji offline must preserve its true char (never coerced to '勉')
		const unknownOffline = await loadKanjiPracticeProfile('桜', mockStaticFetch);
		expect(unknownOffline.char).toBe('桜');
		expect(unknownOffline.vg.strokes).toHaveLength(0);
		expect(unknownOffline.clozePrompts[0]!.clozeDisplay.includes('桜')).toBe(false);
		expect(createFallbackKanjiProfile('花').char).toBe('花');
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

