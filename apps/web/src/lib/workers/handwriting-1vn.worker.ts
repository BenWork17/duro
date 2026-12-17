import type { KanjiVGData, Point2D } from '$types/contracts';
import { ALL_KANA_ENTRIES, getKanaPracticeVGData } from '$lib/kanji/kana-data';
import { EMBEDDED_KANJI_PROFILES } from '$lib/kanji/embedded-kanji-profiles';
import { computePolylineArcLength, resampleEquidistant32, sampleSvgPath32 } from '$lib/kanji/spline-smoother';

export interface HandwritingCandidate {
	char: string;
	score: number;
	sinoVi: string;
	meaningVi: string;
	strokeCount: number;
	jlptLevel?: string;
}

export interface HandwritingWorkerRequest {
	type: 'init' | 'recognize';
	seq?: number;
	strokes?: Point2D[][];
}

export interface HandwritingWorkerResponse {
	type: 'ready' | 'result';
	seq: number;
	candidates: HandwritingCandidate[];
	tookMs: number;
	indexedCount: number;
}

interface CompactStrokeFeature {
	pts16: Point2D[];
	start: Point2D;
	mid: Point2D;
	end: Point2D;
	len: number;
}

interface IndexedCharTemplate {
	char: string;
	sinoVi: string;
	meaningVi: string;
	jlptLevel: string;
	freqBonus: number;
	strokes: CompactStrokeFeature[];
}

const FEATURE_SAMPLE_COUNT = 16;

function buildStrokeFeature(points: ReadonlyArray<Point2D>): CompactStrokeFeature {
	const { points: pts16, arcLength } = resampleEquidistant32(points, FEATURE_SAMPLE_COUNT);
	return {
		pts16,
		start: pts16[0]!,
		mid: pts16[Math.floor(FEATURE_SAMPLE_COUNT / 2)]!,
		end: pts16[FEATURE_SAMPLE_COUNT - 1]!,
		len: arcLength
	};
}

/**
 * Aspect-Safe Bounding-Box Normalization to canonical [0, 109] x [0, 109] space.
 * Preserves aspect ratio so flat characters (一, 二) or tall vertical radicals are never distorted.
 */
function normalizeMultiStrokeGlyph(strokes: ReadonlyArray<ReadonlyArray<Point2D>>): CompactStrokeFeature[] {
	let minX = Infinity;
	let maxX = -Infinity;
	let minY = Infinity;
	let maxY = -Infinity;
	let pointCount = 0;

	for (const st of strokes) {
		for (const p of st) {
			if (p.x < minX) minX = p.x;
			if (p.x > maxX) maxX = p.x;
			if (p.y < minY) minY = p.y;
			if (p.y > maxY) maxY = p.y;
			pointCount++;
		}
	}

	if (pointCount === 0) return [];

	const w = maxX - minX;
	const h = maxY - minY;
	const cx = (minX + maxX) * 0.5;
	const cy = (minY + maxY) * 0.5;
	const span = Math.max(w, h, 26.0);
	const targetSpan = 82.0;
	const scale = targetSpan / span;

	return strokes
		.filter((s) => s.length >= 2 && computePolylineArcLength(s) >= 2.0)
		.map((st) => {
			const normPts = st.map((p) => ({
				x: 54.5 + (p.x - cx) * scale,
				y: 54.5 + (p.y - cy) * scale
			}));
			return buildStrokeFeature(normPts);
		});
}

function jlptFreqBonus(level?: string): number {
	switch (level) {
		case 'N5':
			return 4.2;
		case 'N4':
			return 3.4;
		case 'N3':
			return 2.4;
		case 'N2':
			return 1.5;
		case 'N1':
			return 0.8;
		case 'Kana':
			return 2.0;
		default:
			return 1.0;
	}
}

function ptDist(a: Point2D, b: Point2D): number {
	const dx = a.x - b.x;
	const dy = a.y - b.y;
	return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Fast 5-point stroke-to-stroke curve distance invariant to stroke order and tolerant of reverse direction (1.22x penalty).
 */
function coarsePairwiseStrokeDist(u: CompactStrokeFeature, t: CompactStrokeFeature): number {
	const up = u.pts16;
	const tp = t.pts16;
	const dForward =
		(ptDist(up[0]!, tp[0]!) +
			ptDist(up[4]!, tp[4]!) +
			ptDist(up[8]!, tp[8]!) +
			ptDist(up[11]!, tp[11]!) +
			ptDist(up[15]!, tp[15]!)) *
		0.2;
	const dBackward =
		(ptDist(up[0]!, tp[15]!) +
			ptDist(up[4]!, tp[11]!) +
			ptDist(up[8]!, tp[7]!) +
			ptDist(up[11]!, tp[4]!) +
			ptDist(up[15]!, tp[0]!)) *
		0.244;
	return Math.min(dForward, dBackward) + Math.abs(u.len - t.len) * 0.25;
}

/**
 * Fine 16-point Discrete Frechet distance (taking min of forward vs 1.2x reversed curve).
 */
const frechetScratch = new Float32Array(FEATURE_SAMPLE_COUNT * FEATURE_SAMPLE_COUNT);

function fastFrechet16(u: ReadonlyArray<Point2D>, t: ReadonlyArray<Point2D>, reverseT: boolean): number {
	const n = FEATURE_SAMPLE_COUNT;
	for (let i = 0; i < n; i++) {
		const row = i * n;
		const prevRow = (i - 1) * n;
		const ui = u[i]!;
		for (let j = 0; j < n; j++) {
			const tj = reverseT ? t[n - 1 - j]! : t[j]!;
			const dx = ui.x - tj.x;
			const dy = ui.y - tj.y;
			const dSq = dx * dx + dy * dy;
			if (i === 0 && j === 0) {
				frechetScratch[0] = dSq;
			} else if (i === 0) {
				frechetScratch[j] = Math.max(frechetScratch[j - 1]!, dSq);
			} else if (j === 0) {
				frechetScratch[row] = Math.max(frechetScratch[prevRow]!, dSq);
			} else {
				const pm = Math.min(
					frechetScratch[prevRow + j]!,
					frechetScratch[prevRow + j - 1]!,
					frechetScratch[row + j - 1]!
				);
				frechetScratch[row + j] = Math.max(pm, dSq);
			}
		}
	}
	return Math.sqrt(frechetScratch[n * n - 1]!);
}

function finePairwiseStrokeDist(u: CompactStrokeFeature, t: CompactStrokeFeature): number {
	const fwd = fastFrechet16(u.pts16, t.pts16, false);
	const rev = fastFrechet16(u.pts16, t.pts16, true) * 1.18;
	return Math.min(fwd, rev) + Math.abs(u.len - t.len) * 0.18;
}

/**
 * Solves the Order-Invariant Fuzzy n-m Stroke Correspondence problem via Greedy Assignment
 * followed by L = 2 rounds of 2-opt Local Swap Optimization (pi(i) <-> pi(j) and unassigned replacement).
 */
function solveFuzzyStrokeCorrespondence(
	userStrokes: ReadonlyArray<CompactStrokeFeature>,
	tmplStrokes: ReadonlyArray<CompactStrokeFeature>,
	useFineMetric: boolean
): { assignment: Int16Array; meanDist: number } {
	const n = userStrokes.length;
	const m = tmplStrokes.length;
	const distMatrix = new Float32Array(n * m);
	const metricFn = useFineMetric ? finePairwiseStrokeDist : coarsePairwiseStrokeDist;

	for (let i = 0; i < n; i++) {
		const u = userStrokes[i]!;
		for (let j = 0; j < m; j++) {
			distMatrix[i * m + j] = metricFn(u, tmplStrokes[j]!);
		}
	}

	const assignment = new Int16Array(n);
	const used = new Uint8Array(m);

	// 1. Greedy Initialization
	for (let i = 0; i < n; i++) {
		let bestJ = 0;
		let bestD = Infinity;
		for (let j = 0; j < m; j++) {
			if (used[j] === 0) {
				const d = distMatrix[i * m + j]!;
				if (d < bestD) {
					bestD = d;
					bestJ = j;
				}
			}
		}
		// When user drew more strokes than template (n > m, e.g. split a bent stroke), allow best reuse with penalty
		if (bestD === Infinity) {
			for (let j = 0; j < m; j++) {
				const d = distMatrix[i * m + j]! + 12.0;
				if (d < bestD) {
					bestD = d;
					bestJ = j;
				}
			}
		} else {
			used[bestJ] = 1;
		}
		assignment[i] = bestJ;
	}

	// 2. Two rounds of 2-opt Local Swap Optimization:
	//    Swap pi(i) <-> pi(j) if d(u_i, t_pi(j)) + d(u_j, t_pi(i)) < d(u_i, t_pi(i)) + d(u_j, t_pi(j))
	for (let pass = 0; pass < 2; pass++) {
		let improved = false;
		for (let i = 0; i < n; i++) {
			for (let j = i + 1; j < n; j++) {
				const pi = assignment[i]!;
				const pj = assignment[j]!;
				if (pi === pj) continue;
				const currCost = distMatrix[i * m + pi]! + distMatrix[j * m + pj]!;
				const swapCost = distMatrix[i * m + pj]! + distMatrix[j * m + pi]!;
				if (swapCost + 1e-3 < currCost) {
					assignment[i] = pj;
					assignment[j] = pi;
					improved = true;
				}
			}

			// Also test swapping with currently unassigned template strokes when n < m
			if (n < m) {
				const pi = assignment[i]!;
				let bestFreeJ = -1;
				let bestFreeCost = distMatrix[i * m + pi]!;
				for (let r = 0; r < m; r++) {
					if (used[r] === 0 && distMatrix[i * m + r]! + 1e-3 < bestFreeCost) {
						bestFreeCost = distMatrix[i * m + r]!;
						bestFreeJ = r;
					}
				}
				if (bestFreeJ !== -1) {
					used[pi] = 0;
					used[bestFreeJ] = 1;
					assignment[i] = bestFreeJ;
					improved = true;
				}
			}
		}
		if (!improved) break;
	}

	let totalDist = 0;
	for (let i = 0; i < n; i++) {
		totalDist += distMatrix[i * m + assignment[i]!]!;
	}
	return { assignment, meanDist: totalDist / Math.max(n, 1) };
}

// =============================================================================
// Worker Template Index (0ms Embedded Boot + Dynamic Bundle Enrichment)
// =============================================================================

const templateRegistry = new Map<string, IndexedCharTemplate>();

function indexCharacterTemplate(params: {
	char: string;
	sinoVi: string;
	meaningVi: string;
	jlptLevel: string;
	vg: KanjiVGData;
}) {
	if (!params.char || !params.vg?.strokes?.length) return;
	const rawPolylines: Point2D[][] = params.vg.strokes.map((s) =>
		s.points32 && s.points32.length >= 2 ? s.points32 : sampleSvgPath32(s.svgPath, 32).points
	);
	const normStrokes = normalizeMultiStrokeGlyph(rawPolylines);
	if (normStrokes.length === 0) return;

	templateRegistry.set(params.char, {
		char: params.char,
		sinoVi: params.sinoVi,
		meaningVi: params.meaningVi,
		jlptLevel: params.jlptLevel,
		freqBonus: jlptFreqBonus(params.jlptLevel),
		strokes: normStrokes
	});
}

function bootstrapEmbeddedTemplates() {
	if (templateRegistry.size > 0) return;

	// 1. All embedded core N5-N3 Kanji
	for (const profile of EMBEDDED_KANJI_PROFILES.values()) {
		indexCharacterTemplate({
			char: profile.char,
			sinoVi: profile.sinoVietnamese,
			meaningVi: profile.meaningVi,
			jlptLevel: String(profile.jlptLevel),
			vg: profile.vg
		});
	}

	// 2. Seion & Dakuon/Handakuon Hiragana & Katakana (142 single-glyph Kana templates)
	for (const kana of ALL_KANA_ENTRIES) {
		if (kana.category === 'yoon') continue;
		indexCharacterTemplate({
			char: kana.hiragana,
			sinoVi: `HIRA · ${kana.romaji.toUpperCase()}`,
			meaningVi: `Hiragana ${kana.romaji} (VD: ${kana.exampleJp} — ${kana.exampleMeaningVi})`,
			jlptLevel: 'Kana',
			vg: getKanaPracticeVGData(kana.hiragana)
		});
		indexCharacterTemplate({
			char: kana.katakana,
			sinoVi: `KATA · ${kana.romaji.toUpperCase()}`,
			meaningVi: `Katakana ${kana.romaji} (VD: ${kana.exampleJp} — ${kana.exampleMeaningVi})`,
			jlptLevel: 'Kana',
			vg: getKanaPracticeVGData(kana.katakana)
		});
	}
}

type BundleKanjiVGItem = KanjiVGData & {
	sinoVietnamese?: string;
	meaningVi?: string;
	jlptLevel?: string;
};

export function enrichHandwritingFromBundlePayload(
	payload:
		| BundleKanjiVGItem[]
		| Record<string, BundleKanjiVGItem>
		| { items?: BundleKanjiVGItem[]; kanji?: Record<string, BundleKanjiVGItem> }
): number {
	bootstrapEmbeddedTemplates();

	const vgs: BundleKanjiVGItem[] = Array.isArray(payload)
		? payload
		: 'items' in payload && Array.isArray(payload.items)
			? payload.items
			: 'kanji' in payload && payload.kanji && typeof payload.kanji === 'object'
				? Object.values(payload.kanji)
				: Object.values(payload).filter(
						(v): v is BundleKanjiVGItem =>
							Boolean(v && typeof v === 'object' && 'char' in v && 'strokes' in v)
					);

	for (const vg of vgs) {
		if (!vg?.char || !Array.isArray(vg.strokes) || vg.strokes.length === 0) continue;
		const existing = templateRegistry.get(vg.char);
		indexCharacterTemplate({
			char: vg.char,
			sinoVi: vg.sinoVietnamese || existing?.sinoVi || 'HÁN TỰ',
			meaningVi: vg.meaningVi || existing?.meaningVi || `Chữ Hán (${vg.strokeCount} nét)`,
			jlptLevel: String(vg.jlptLevel || existing?.jlptLevel || 'N3'),
			vg
		});
	}

	return templateRegistry.size;
}

let enrichPromise: Promise<void> | null = null;

function resolveKanjiVgBundleUrl(): string {
	const workerHref =
		typeof self !== 'undefined' && typeof self.location?.href === 'string'
			? self.location.href
			: '';
	const moduleUrl = typeof import.meta?.url === 'string' ? import.meta.url : '';
	const candidates = [workerHref, moduleUrl];

	for (const rawUrl of candidates) {
		if (
			!rawUrl ||
			rawUrl.startsWith('blob:') ||
			rawUrl.startsWith('data:') ||
			rawUrl.startsWith('file:')
		) {
			continue;
		}
		try {
			const parsed = new URL(rawUrl);
			const appIdx = parsed.pathname.indexOf('/_app/');
			if (appIdx >= 0) {
				const prefix = parsed.pathname.slice(0, appIdx).replace(/\/$/, '');
				return `${prefix}/data/kanjivg-bundle.json`;
			}
		} catch {
			// Ignore malformed URL
		}
	}

	const rawBase = (import.meta.env?.BASE_URL || '/').trim();
	if (rawBase.startsWith('/')) {
		return `${rawBase.replace(/\/$/, '')}/data/kanjivg-bundle.json`;
	}
	return '/data/kanjivg-bundle.json';
}

export function enrichTemplatesFromStaticBundles(fetchFn?: typeof fetch): Promise<void> {
	const f = fetchFn ?? (typeof fetch === 'function' ? fetch : null);
	if (!f) return Promise.resolve();
	if (enrichPromise) return enrichPromise;

	enrichPromise = (async () => {
		const vgRes = await f(resolveKanjiVgBundleUrl(), {
			headers: { Accept: 'application/json' }
		});
		if (!vgRes.ok) throw new Error(`HTTP ${vgRes.status}`);
		const payload = (await vgRes.json()) as
			| BundleKanjiVGItem[]
			| Record<string, BundleKanjiVGItem>
			| { items?: BundleKanjiVGItem[]; kanji?: Record<string, BundleKanjiVGItem> };
		enrichHandwritingFromBundlePayload(payload);
	})().catch(() => {
		// Reset promise so transient offline errors can retry on next opening
		enrichPromise = null;
	});

	return enrichPromise;
}

export function warmupHandwritingIndex(): number {
	bootstrapEmbeddedTemplates();
	// Warm V8 JIT once with a tiny 1-stroke sample
	recognizeHandwriting1vN([[{ x: 20, y: 50 }, { x: 80, y: 50 }]], 3);
	return templateRegistry.size;
}

export function recognizeHandwriting1vN(
	rawUserStrokes: ReadonlyArray<ReadonlyArray<Point2D>>,
	topK: number = 12
): HandwritingCandidate[] {
	bootstrapEmbeddedTemplates();

	const userFeatures = normalizeMultiStrokeGlyph(rawUserStrokes);
	const n = userFeatures.length;
	if (n === 0) return [];

	// Stage 1: Coarse 5-Point Stroke-Order-Invariant 2-opt Filtering -> Top 16 candidates
	const coarseScored: Array<{
		tmpl: IndexedCharTemplate;
		assignment: Int16Array;
		coarseLoss: number;
	}> = [];

	for (const tmpl of templateRegistry.values()) {
		const m = tmpl.strokes.length;
		const minAllowed = Math.max(1, n - 2);
		const maxAllowed = n <= 3 ? n + 6 : n + 3;
		if (m < minAllowed || m > maxAllowed) continue;

		const { assignment, meanDist } = solveFuzzyStrokeCorrespondence(
			userFeatures,
			tmpl.strokes,
			false
		);
		const countDiff = Math.abs(m - n);
		const strokeDiffPenalty = n <= 3 && m > n ? countDiff * 5.2 : countDiff * 12.5;
		const coarseLoss = meanDist + strokeDiffPenalty - tmpl.freqBonus;
		coarseScored.push({ tmpl, assignment, coarseLoss });
	}

	coarseScored.sort((a, b) => a.coarseLoss - b.coarseLoss);
	const shortlist = coarseScored.slice(0, Math.max(16, topK));

	// Stage 2: Fine 16-Point Discrete Frechet Curve Verification on 2-opt Matched Pairs -> Top-12
	const refined: Array<{ tmpl: IndexedCharTemplate; finalLoss: number }> = [];
	for (const item of shortlist) {
		const tmplStrokes = item.tmpl.strokes;
		const m = tmplStrokes.length;
		const assign = item.assignment;

		let fineSum = 0;
		for (let i = 0; i < n; i++) {
			fineSum += finePairwiseStrokeDist(userFeatures[i]!, tmplStrokes[assign[i]!]!);
		}
		const fineDist = fineSum / n;
		const countDiff = Math.abs(m - n);
		const strokeDiffPenalty = n <= 3 && m > n ? countDiff * 5.0 : countDiff * 13.0;
		const finalLoss = fineDist + strokeDiffPenalty - item.tmpl.freqBonus;
		refined.push({ tmpl: item.tmpl, finalLoss });
	}

	refined.sort((a, b) => a.finalLoss - b.finalLoss);

	return refined.slice(0, topK).map(({ tmpl, finalLoss }) => {
		const confidence = Math.max(0.15, Math.min(0.99, Math.exp(-Math.max(0, finalLoss) / 48.0)));
		return {
			char: tmpl.char,
			score: Number(confidence.toFixed(3)),
			sinoVi: tmpl.sinoVi,
			meaningVi: tmpl.meaningVi,
			strokeCount: tmpl.strokes.length,
			jlptLevel: tmpl.jlptLevel
		};
	});
}

// Attach Web Worker message handler only when executing inside a dedicated Worker global scope
const isDedicatedWorker =
	typeof self !== 'undefined' &&
	typeof window === 'undefined' &&
	typeof (self as unknown as { postMessage?: unknown }).postMessage === 'function';

if (isDedicatedWorker) {
	const workerScope = self as unknown as {
		onmessage: ((ev: MessageEvent<HandwritingWorkerRequest>) => void) | null;
		postMessage: (msg: HandwritingWorkerResponse) => void;
	};

	bootstrapEmbeddedTemplates();
	void enrichTemplatesFromStaticBundles();

	workerScope.onmessage = (ev: MessageEvent<HandwritingWorkerRequest>) => {
		const msg = ev.data;
		if (!msg) return;

		if (msg.type === 'init') {
			const t0 = performance.now();
			bootstrapEmbeddedTemplates();
			// Immediately announce readiness with embedded templates, and finish bundle enrichment asynchronously
			workerScope.postMessage({
				type: 'ready',
				seq: msg.seq ?? 0,
				candidates: [],
				tookMs: Number((performance.now() - t0).toFixed(2)),
				indexedCount: templateRegistry.size
			});
			void enrichTemplatesFromStaticBundles().then(() => {
				workerScope.postMessage({
					type: 'ready',
					seq: msg.seq ?? 0,
					candidates: [],
					tookMs: Number((performance.now() - t0).toFixed(2)),
					indexedCount: templateRegistry.size
				});
			});
			return;
		}

		if (msg.type === 'recognize') {
			// Kick off background enrichment if not yet started, but NEVER stall stroke recognition on network!
			void enrichTemplatesFromStaticBundles();
			const t0 = performance.now();
			const candidates = recognizeHandwriting1vN(msg.strokes ?? [], 12);
			const tookMs = Number((performance.now() - t0).toFixed(2));
			workerScope.postMessage({
				type: 'result',
				seq: msg.seq ?? 0,
				candidates,
				tookMs,
				indexedCount: templateRegistry.size
			});
		}
	};
}
