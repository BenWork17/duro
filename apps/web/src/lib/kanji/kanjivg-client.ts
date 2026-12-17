import * as wanakana from 'wanakana';
import { buildApiUrl, isStaticOnlyHost } from '$api/client';
import { stripRubyToPlain } from '$japanese/ruby-parser';
import {
	cancelJapaneseSpeech,
	speakJapaneseText as speakJapaneseTts
} from '$japanese/tts';
import type {
	JlptLevel,
	KanjiEntry,
	KanjiStrokeVector,
	KanjiVGData
} from '$types/contracts';
import { sampleSvgPath32 } from './spline-smoother';

export { cancelJapaneseSpeech };

import {
	EMBEDDED_KANJI_PROFILES,
	EMBEDDED_PROFILES_LIST,
	type CopybookClozePrompt,
	type KanjiPracticeProfile
} from './embedded-kanji-profiles';

export {
	EMBEDDED_KANJI_PROFILES,
	type CopybookClozePrompt,
	type KanjiPracticeProfile
};

export const PRESET_KANJI_DECKS: ReadonlyArray<{
	id: string;
	labelVi: string;
	badge: string;
	descriptionVi: string;
	chars: string[];
}> = [
	{
		id: 'n4-core',
		labelVi: 'Từ vựng cốt lõi N4',
		badge: 'N4',
		descriptionVi: 'Cặp chữ thông dụng 勉強 · 待持 · 青士',
		chars: ['勉', '強', '待', '持', '青', '士']
	},
	{
		id: 'n5-foundation',
		labelVi: 'Nền tảng JLPT N5',
		badge: 'N5',
		descriptionVi: '11 chữ Hán nhập môn: 日本語 · 学校 · 食見聞書読 · 土',
		chars: ['日', '本', '語', '学', '校', '食', '見', '聞', '書', '読', '土']
	},
	{
		id: 'phonetic-sei',
		labelVi: 'Họ Thanh phù 青 (セイ)',
		badge: 'N3',
		descriptionVi: '6 chữ chung gốc âm THANH/TÌNH/TINH/THỈNH -> セイ',
		chars: ['青', '清', '晴', '精', '請', '情']
	},
	{
		id: 'confusable-twins',
		labelVi: 'Đặc trị Cặp chữ dễ nhầm',
		badge: 'Tỷ lệ nét',
		descriptionVi: 'Rèn mắt & tay phân biệt 未/末 · 土/士 · 待/持',
		chars: ['未', '末', '土', '士', '待', '持']
	}
];

interface BundleKanjiMeta {
	sinoVietnamese?: string;
	meaningVi?: string;
	jlptLevel?: string;
}

type EnrichedKanjiVGData = KanjiVGData & BundleKanjiMeta;

export interface KanjiCatalogItem {
	char: string;
	sinoVietnamese: string;
	meaningVi: string;
	onyomi: string[];
	kunyomi: string[];
	jlptLevel: JlptLevel | string;
	strokeCount: number;
	radical?: string;
	radicalNameVi?: string;
	hasStrokes: boolean;
	freqRank?: number;
}

export interface KanjiCatalogFilterOptions {
	jlpt?: string;
	query?: string;
	onlyWithStrokes?: boolean;
}

// Runtime caches for fetched /data/kanjivg-bundle.json (360+ real KanjiVG), /data/core-seed.json, and API responses
const vgCache = new Map<string, KanjiVGData>(
	EMBEDDED_PROFILES_LIST.map((p) => [p.char, p.vg])
);
const profileCache = new Map<string, KanjiPracticeProfile>(EMBEDDED_KANJI_PROFILES);
const provisionalProfileChars = new Set<string>();
const bundleMetaCache = new Map<string, BundleKanjiMeta>();
const coreSeedEntryCache = new Map<string, KanjiEntry>();
let bundleLoadPromise: Promise<void> | null = null;
let coreSeedLoadPromise: Promise<void> | null = null;

function foldKanjiQueryVi(input: string): string {
	return input
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/đ/g, 'd')
		.replace(/Đ/g, 'D')
		.toLowerCase()
		.trim();
}

function jlptSortRank(level?: string): number {
	switch ((level ?? '').toUpperCase()) {
		case 'N5':
			return 1;
		case 'N4':
			return 2;
		case 'N3':
			return 3;
		case 'N2':
			return 4;
		case 'N1':
			return 5;
		default:
			return 6;
	}
}

function isStaticOnlyKanjiHost(): boolean {
	return isStaticOnlyHost();
}

function createEmptyVgForChar(char: string, strokeCount = 0): KanjiVGData {
	return {
		char,
		unicodeHex: (char.codePointAt(0) ?? 0).toString(16).padStart(5, '0'),
		viewBoxSize: 109,
		strokeCount,
		strokes: []
	};
}

function normalizeLoadedVg(raw: KanjiVGData): KanjiVGData {
	const strokes: KanjiStrokeVector[] = (raw.strokes ?? []).map((s, idx) => {
		if (s.points32 && s.points32.length === 32 && s.arcLength > 0) {
			return { ...s, index: idx };
		}
		const sampled = sampleSvgPath32(s.svgPath ?? '', 32);
		return {
			...s,
			index: idx,
			points32: sampled.points,
			arcLength: s.arcLength > 0 ? s.arcLength : sampled.arcLength
		};
	});
	return {
		char: raw.char,
		unicodeHex: raw.unicodeHex || (raw.char.codePointAt(0) ?? 0).toString(16).padStart(5, '0'),
		viewBoxSize: raw.viewBoxSize || 109,
		strokeCount: strokes.length || raw.strokeCount || 0,
		strokes
	};
}

function sanitizeClozeDisplay(rawCloze: string, targetChar: string): string {
	const trimmed = rawCloze.trim();
	if (!trimmed) return '[ ? ]';
	if (targetChar && trimmed.includes(targetChar)) {
		return trimmed.split(targetChar).join('[ ? ]');
	}
	return trimmed;
}

function buildClozePromptsFromEntry(entry: KanjiEntry): CopybookClozePrompt[] {
	const prompts: CopybookClozePrompt[] = [];
	for (const group of entry.compoundsByReading ?? []) {
		for (const item of group.items ?? []) {
			const rawCloze =
				item.clozePrompt && item.clozePrompt.trim()
					? item.clozePrompt
					: item.word.split(entry.char).join('[ ? ]');
			prompts.push({
				word: item.word,
				clozeDisplay: sanitizeClozeDisplay(rawCloze, entry.char),
				readingHiragana:
					item.readingHira && !item.readingHira.includes(entry.char) ? item.readingHira : '',
				sinoVietnamese: item.sinoVietnamese || entry.sinoVietnamese || 'HÁN TỰ',
				meaningVi: item.meaningVi
			});
		}
	}
	if (prompts.length > 0) return prompts;

	const rawFallbackReading = entry.onyomi?.[0] ?? entry.kunyomi?.[0] ?? '';
	const fallbackReading = rawFallbackReading.includes(entry.char) ? '' : rawFallbackReading;
	const sino = entry.sinoVietnamese || 'HÁN TỰ';
	return [
		{
			word: entry.char,
			clozeDisplay: `[ ? ] (${sino})`,
			readingHiragana: fallbackReading,
			sinoVietnamese: sino,
			meaningVi: entry.meaningVi || 'Viết chữ Hán tương ứng từ trí nhớ'
		}
	];
}

function buildProfileFromSeedOrApiEntry(
	target: string,
	entry: KanjiEntry,
	vg: KanjiVGData
): KanjiPracticeProfile {
	const bMeta = bundleMetaCache.get(target);
	const sino = entry.sinoVietnamese || bMeta?.sinoVietnamese || 'HÁN TỰ';
	const meaning =
		(entry.meaningVi && entry.meaningVi !== target ? entry.meaningVi : '') ||
		bMeta?.meaningVi ||
		'Chữ Hán chuẩn MEXT';
	return {
		char: target,
		sinoVietnamese: sino,
		meaningVi: meaning,
		onyomi: entry.onyomi ?? [],
		kunyomi: entry.kunyomi ?? [],
		jlptLevel: entry.jlptLevel ?? bMeta?.jlptLevel ?? 'N4',
		radical: entry.radical ?? target,
		radicalNameVi: entry.radicalNameVi ?? `Bộ ${entry.radical ?? target}`,
		phoneticComponent: entry.phoneticFamily?.phoneticRoot,
		mnemonicVi: entry.mnemonicVi,
		vg,
		clozePrompts: buildClozePromptsFromEntry({
			...entry,
			char: target,
			sinoVietnamese: sino,
			meaningVi: meaning
		})
	};
}

function buildProvisionalProfileFromVg(target: string, vg: KanjiVGData): KanjiPracticeProfile {
	const bMeta = bundleMetaCache.get(target);
	const sino = bMeta?.sinoVietnamese || 'HÁN TỰ';
	const meaning = bMeta?.meaningVi || 'Viết chữ Hán tương ứng từ trí nhớ';
	return {
		char: target,
		sinoVietnamese: sino,
		meaningVi: bMeta?.meaningVi || 'Chữ Hán chuẩn MEXT',
		onyomi: [],
		kunyomi: [],
		jlptLevel: bMeta?.jlptLevel || 'N3',
		radical: target,
		radicalNameVi: 'Chữ Hán chuẩn MEXT',
		vg,
		clozePrompts: [
			{
				word: target,
				clozeDisplay: `[ ? ] (${vg.strokeCount} nét)`,
				readingHiragana: '',
				sinoVietnamese: sino,
				meaningVi: meaning
			}
		]
	};
}

/**
 * Registers a parsed `/data/kanjivg-bundle.json` payload into memory caches (360+ real KanjiVG strokes + metadata).
 */
export function registerKanjiVgBundlePayload(
	payload:
		| Record<string, EnrichedKanjiVGData>
		| EnrichedKanjiVGData[]
		| { items?: EnrichedKanjiVGData[]; kanji?: Record<string, EnrichedKanjiVGData> }
): void {
	const registerVg = (vgRaw: EnrichedKanjiVGData) => {
		if (!vgRaw?.char || !Array.isArray(vgRaw.strokes) || vgRaw.strokes.length === 0) return;
		const normalized = normalizeLoadedVg(vgRaw);
		vgCache.set(normalized.char, normalized);

		if (vgRaw.sinoVietnamese || vgRaw.meaningVi || vgRaw.jlptLevel) {
			bundleMetaCache.set(normalized.char, {
				sinoVietnamese: vgRaw.sinoVietnamese,
				meaningVi: vgRaw.meaningVi,
				jlptLevel: vgRaw.jlptLevel ? String(vgRaw.jlptLevel) : undefined
			});
		}

		// Hydrate full profile immediately if core-seed entry is already cached;
		// otherwise register a provisional profile so all 360+ Kanji are immediately discoverable.
		if (!EMBEDDED_KANJI_PROFILES.has(normalized.char)) {
			const seedEntry = coreSeedEntryCache.get(normalized.char);
			if (seedEntry) {
				profileCache.set(
					normalized.char,
					buildProfileFromSeedOrApiEntry(normalized.char, seedEntry, normalized)
				);
				provisionalProfileChars.delete(normalized.char);
			} else if (!profileCache.has(normalized.char)) {
				profileCache.set(normalized.char, buildProvisionalProfileFromVg(normalized.char, normalized));
				provisionalProfileChars.add(normalized.char);
			}
		}
	};

	if (Array.isArray(payload)) {
		for (const item of payload) registerVg(item);
	} else if (payload && typeof payload === 'object') {
		if ('items' in payload && Array.isArray(payload.items)) {
			for (const item of payload.items) registerVg(item);
		} else if ('kanji' in payload && payload.kanji && typeof payload.kanji === 'object') {
			for (const item of Object.values(payload.kanji)) registerVg(item);
		} else {
			for (const val of Object.values(payload)) {
				if (val && typeof val === 'object' && 'char' in val && 'strokes' in val) {
					registerVg(val as EnrichedKanjiVGData);
				}
			}
		}
	}
}

/**
 * Registers a parsed `/data/core-seed.json` payload into memory caches (360+ rich KanjiEntry items).
 */
export function registerCoreSeedPayload(seedJson: {
	kanji?: KanjiEntry[];
	kanjiItems?: KanjiEntry[];
}): void {
	const kanjiList = seedJson.kanji ?? seedJson.kanjiItems ?? [];
	for (const entry of kanjiList) {
		if (!entry?.char) continue;
		coreSeedEntryCache.set(entry.char, entry);
		if (entry.kanjiVg && !vgCache.has(entry.char)) {
			vgCache.set(entry.char, normalizeLoadedVg(entry.kanjiVg));
		}
		if (!EMBEDDED_KANJI_PROFILES.has(entry.char)) {
			const vg =
				(entry.kanjiVg ? normalizeLoadedVg(entry.kanjiVg) : null) ?? vgCache.get(entry.char);
			if (vg && vg.strokes.length > 0) {
				profileCache.set(entry.char, buildProfileFromSeedOrApiEntry(entry.char, entry, vg));
				provisionalProfileChars.delete(entry.char);
			}
		}
	}
}

/**
 * Worker-safe, `BASE_PATH=/duro`-safe static asset resolver (never emits broken `./data/...`
 * on nested SPA routes such as `/duro/kanji-studio`).
 */
function resolveStaticBasePath(): string {
	try {
		if (
			typeof import.meta !== 'undefined' &&
			import.meta.url &&
			!import.meta.url.startsWith('file:') &&
			!import.meta.url.startsWith('blob:') &&
			!import.meta.url.startsWith('data:')
		) {
			const parsed = new URL(import.meta.url);
			const appIdx = parsed.pathname.indexOf('/_app/');
			if (appIdx >= 0) {
				return parsed.pathname.slice(0, appIdx).replace(/\/$/, '');
			}
		}
	} catch {
		// Ignore malformed URL
	}

	if (typeof document !== 'undefined' && typeof window !== 'undefined') {
		const assetNode = document.querySelector<HTMLLinkElement | HTMLScriptElement>(
			'link[href*="/_app/"], script[src*="/_app/"]'
		);
		const ref = assetNode?.getAttribute('href') ?? assetNode?.getAttribute('src') ?? '';
		if (ref) {
			try {
				const parsed = new URL(ref, window.location.href);
				const appIdx = parsed.pathname.indexOf('/_app/');
				if (appIdx >= 0) {
					return parsed.pathname.slice(0, appIdx).replace(/\/$/, '');
				}
			} catch {
				// Ignore malformed URL
			}
		}
	}

	const viteBase = (import.meta.env?.BASE_URL || '/').trim();
	if (viteBase.startsWith('/')) {
		return viteBase.replace(/\/$/, '');
	}

	return '';
}

function resolveStaticAssetUrl(assetPath: string): string {
	const base = resolveStaticBasePath();
	const clean = assetPath.startsWith('/') ? assetPath : `/${assetPath}`;
	return `${base}${clean}`;
}

/**
 * Lazily loads `${base}/data/kanjivg-bundle.json` once and merges into memory cache.
 */
export async function preloadKanjiVgBundle(fetchFn?: typeof fetch): Promise<void> {
	if (typeof window === 'undefined' && !fetchFn) return;
	if (bundleLoadPromise) return bundleLoadPromise;

	bundleLoadPromise = (async () => {
		const f = fetchFn ?? fetch;
		const res = await f(resolveStaticAssetUrl('/data/kanjivg-bundle.json'), {
			headers: { Accept: 'application/json' }
		});
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const payload = (await res.json()) as
			| Record<string, EnrichedKanjiVGData>
			| EnrichedKanjiVGData[]
			| { items?: EnrichedKanjiVGData[]; kanji?: Record<string, EnrichedKanjiVGData> };
		registerKanjiVgBundlePayload(payload);
	})().catch(() => {
		bundleLoadPromise = null;
	});

	return bundleLoadPromise;
}

/**
 * Lazily loads `${base}/data/core-seed.json` once for offline compound/reading metadata of all 360+ Kanji.
 */
export async function preloadCoreSeedProfiles(fetchFn?: typeof fetch): Promise<void> {
	if (typeof window === 'undefined' && !fetchFn) return;
	if (coreSeedLoadPromise) return coreSeedLoadPromise;

	coreSeedLoadPromise = (async () => {
		const f = fetchFn ?? fetch;
		const res = await f(resolveStaticAssetUrl('/data/core-seed.json'), {
			headers: { Accept: 'application/json' }
		});
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const seedJson = (await res.json()) as {
			kanji?: KanjiEntry[];
			kanjiItems?: KanjiEntry[];
		};
		registerCoreSeedPayload(seedJson);
	})().catch(() => {
		coreSeedLoadPromise = null;
	});

	return coreSeedLoadPromise;
}

/**
 * Synchronously retrieves an embedded or cached KanjiPracticeProfile in 0ms if available.
 */
export function getKanjiProfileSync(char: string): KanjiPracticeProfile | null {
	const first = Array.from(char.trim())[0];
	if (!first) return null;
	return profileCache.get(first) ?? null;
}

/**
 * Builds a safe, non-leaking fallback `KanjiPracticeProfile` for `char` WITHOUT ever replacing
 * the character with `'勉'` (preventing `each_key_duplicate` crashes and wrong-Kanji teaching).
 */
export function createFallbackKanjiProfile(char: string): KanjiPracticeProfile {
	const target = Array.from(char.trim())[0] || '勉';
	const cached = profileCache.get(target);
	if (cached) return cached;

	const vg = vgCache.get(target) ?? createEmptyVgForChar(target, 0);
	const seedEntry = coreSeedEntryCache.get(target);
	if (seedEntry) {
		return buildProfileFromSeedOrApiEntry(target, seedEntry, vg);
	}

	const bMeta = bundleMetaCache.get(target);
	const sino = bMeta?.sinoVietnamese || 'HÁN TỰ';
	const meaning = bMeta?.meaningVi || 'Viết chữ Hán tương ứng từ trí nhớ';
	const jlpt = bMeta?.jlptLevel || 'N3';
	const strokeLabel = vg.strokeCount > 0 ? `${vg.strokeCount} nét` : sino;

	return {
		char: target,
		sinoVietnamese: sino,
		meaningVi: bMeta?.meaningVi || 'Chữ Hán ngoài kho ngoại tuyến',
		onyomi: [],
		kunyomi: [],
		jlptLevel: jlpt,
		radical: target,
		radicalNameVi: 'Chữ Hán chuẩn MEXT',
		vg,
		clozePrompts: [
			{
				word: target,
				clozeDisplay: `[ ? ] (${strokeLabel})`,
				readingHiragana: '',
				sinoVietnamese: sino,
				meaningVi: meaning
			}
		]
	};
}

/**
 * Loads `KanjiVGData` for a character:
 * 1. Instant 0ms embedded/memory cache
 * 2. `${base}/data/kanjivg-bundle.json` (360+ real KanjiVG characters)
 * 3. `GET /api/v1/kanji/{char}/vg` (bypassed on static-only `*.github.io` hosts for 0 HTTP 404s)
 */
export async function fetchKanjiVGData(
	char: string,
	fetchFn?: typeof fetch
): Promise<KanjiVGData | null> {
	const target = Array.from(char.trim())[0];
	if (!target) return null;

	const cached = vgCache.get(target);
	if (cached && cached.strokes.length > 0) return cached;

	await preloadKanjiVgBundle(fetchFn);
	const afterBundle = vgCache.get(target);
	if (afterBundle && afterBundle.strokes.length > 0) return afterBundle;

	if (isStaticOnlyKanjiHost()) {
		return null;
	}

	try {
		const f = fetchFn ?? (typeof fetch === 'function' ? fetch : null);
		if (f) {
			const res = await f(buildApiUrl(`/api/v1/kanji/${encodeURIComponent(target)}/vg`), {
				headers: { Accept: 'application/json' }
			});
			if (res.ok) {
				const data = normalizeLoadedVg((await res.json()) as KanjiVGData);
				if (data.strokes.length > 0) {
					vgCache.set(target, data);
					return data;
				}
			}
		}
	} catch {
		// Fall through
	}

	return null;
}

/**
 * Loads full `KanjiPracticeProfile` (KanjiVG vectors + Sino-Vietnamese + Stage-3 Cloze compounds).
 * Preserves 100% metadata for all 360+ static Kanji with 0 API 404s on GitHub Pages
 * and never silently coerces unknown Kanji into `'勉'`.
 */
export async function loadKanjiPracticeProfile(
	char: string,
	fetchFn?: typeof fetch
): Promise<KanjiPracticeProfile> {
	const target = Array.from(char.trim())[0];
	if (!target) {
		return EMBEDDED_KANJI_PROFILES.get('勉')!;
	}

	const existing = profileCache.get(target);
	if (existing && existing.vg.strokes.length > 0 && !provisionalProfileChars.has(target)) {
		void preloadKanjiVgBundle(fetchFn);
		return existing;
	}

	// 1. Hydrate from both static bundles in parallel (singleton cached -> 0ms after first load)
	await Promise.all([preloadKanjiVgBundle(fetchFn), preloadCoreSeedProfiles(fetchFn)]);

	const afterStaticProfile = profileCache.get(target);
	if (
		afterStaticProfile &&
		afterStaticProfile.vg.strokes.length > 0 &&
		!provisionalProfileChars.has(target)
	) {
		return afterStaticProfile;
	}

	// 2. Try Go API `/api/v1/kanji/{char}` only when not on a static-only host and still missing full profile
	if (!isStaticOnlyKanjiHost()) {
		try {
			const f = fetchFn ?? (typeof fetch === 'function' ? fetch : null);
			if (f) {
				const res = await f(buildApiUrl(`/api/v1/kanji/${encodeURIComponent(target)}`), {
					headers: { Accept: 'application/json' }
				});
				if (res.ok) {
					const entry = (await res.json()) as KanjiEntry;
					const vg =
						(entry.kanjiVg ? normalizeLoadedVg(entry.kanjiVg) : null) ??
						(await fetchKanjiVGData(target, fetchFn)) ??
						createEmptyVgForChar(target, entry.strokeCount ?? 0);

					const profile = buildProfileFromSeedOrApiEntry(target, entry, vg);
					if (vg.strokes.length > 0) {
						vgCache.set(target, vg);
						profileCache.set(target, profile);
						provisionalProfileChars.delete(target);
					}
					return profile;
				}
			}
		} catch {
			// Offline fallback below
		}
	}

	// 3. Offline synthesis from whatever static metadata / VG vectors exist for target
	const vgOnly = vgCache.get(target) ?? (await fetchKanjiVGData(target, fetchFn));
	const seedEntry = coreSeedEntryCache.get(target);
	if (seedEntry && vgOnly && vgOnly.strokes.length > 0) {
		const profile = buildProfileFromSeedOrApiEntry(target, seedEntry, vgOnly);
		profileCache.set(target, profile);
		provisionalProfileChars.delete(target);
		return profile;
	}

	if (vgOnly && vgOnly.strokes.length > 0) {
		const synth = buildProvisionalProfileFromVg(target, vgOnly);
		profileCache.set(target, synth);
		return synth;
	}

	if (seedEntry) {
		return buildProfileFromSeedOrApiEntry(
			target,
			seedEntry,
			createEmptyVgForChar(target, seedEntry.strokeCount ?? 0)
		);
	}

	// 4. Unknown character outside offline corpus: keep true `target` char with empty strokes (never `'勉'`)
	return createFallbackKanjiProfile(target);
}

/**
 * Returns a sorted, filterable catalog of ALL Kanji currently available for Genkouyoushi
 * copybook practice (starts with 24 embedded Kanji at 0ms and automatically expands to
 * all 360+ characters once `kanjivg-bundle.json` and `core-seed.json` finish loading).
 */
export function getAvailableKanjiCatalog(
	options: KanjiCatalogFilterOptions = {}
): KanjiCatalogItem[] {
	const jlptNorm = (options.jlpt ?? '').trim().toUpperCase();
	const rawQuery = (options.query ?? '').trim();
	const queryFolded = foldKanjiQueryVi(rawQuery);
	const queryHira = rawQuery
		? /^[a-zA-Z\s'-]+$/.test(rawQuery) && wanakana.isRomaji(rawQuery)
			? wanakana.toHiragana(rawQuery)
			: wanakana.isJapanese(rawQuery)
				? wanakana.toHiragana(rawQuery)
				: ''
		: '';
	const onlyWithStrokes = options.onlyWithStrokes ?? false;

	const allChars = new Set<string>();
	for (const ch of profileCache.keys()) allChars.add(ch);
	for (const ch of coreSeedEntryCache.keys()) allChars.add(ch);
	for (const ch of vgCache.keys()) allChars.add(ch);

	const items: KanjiCatalogItem[] = [];
	for (const ch of allChars) {
		const profile = profileCache.get(ch);
		const seed = coreSeedEntryCache.get(ch);
		const vg = vgCache.get(ch) ?? profile?.vg;
		const bMeta = bundleMetaCache.get(ch);

		const strokeCount = vg?.strokes.length || seed?.strokeCount || profile?.vg.strokeCount || 0;
		const hasStrokes = (vg?.strokes.length ?? 0) > 0;
		if (onlyWithStrokes && !hasStrokes) continue;

		const jlptLevel = seed?.jlptLevel ?? profile?.jlptLevel ?? bMeta?.jlptLevel ?? 'N3';
		if (jlptNorm && String(jlptLevel).toUpperCase() !== jlptNorm) continue;

		const sinoVietnamese = seed?.sinoVietnamese || profile?.sinoVietnamese || bMeta?.sinoVietnamese || 'HÁN TỰ';
		const meaningVi = seed?.meaningVi || profile?.meaningVi || bMeta?.meaningVi || '';
		const onyomi = seed?.onyomi ?? profile?.onyomi ?? [];
		const kunyomi = seed?.kunyomi ?? profile?.kunyomi ?? [];

		if (rawQuery) {
			const matchesChar = rawQuery.includes(ch) || ch === rawQuery;
			const matchesSino = queryFolded.length > 0 && foldKanjiQueryVi(sinoVietnamese).includes(queryFolded);
			const matchesMeaning = queryFolded.length > 0 && foldKanjiQueryVi(meaningVi).includes(queryFolded);
			const matchesReading =
				queryHira.length > 0 &&
				[...onyomi, ...kunyomi].some((r) =>
					wanakana.toHiragana(r).replace(/[.-]/g, '').includes(queryHira)
				);
			if (!matchesChar && !matchesSino && !matchesMeaning && !matchesReading) continue;
		}

		items.push({
			char: ch,
			sinoVietnamese,
			meaningVi,
			onyomi,
			kunyomi,
			jlptLevel,
			strokeCount,
			radical: seed?.radical ?? profile?.radical,
			radicalNameVi: seed?.radicalNameVi ?? profile?.radicalNameVi,
			hasStrokes,
			freqRank: seed?.freqRank
		});
	}

	items.sort((a, b) => {
		const jlptDiff = jlptSortRank(String(a.jlptLevel)) - jlptSortRank(String(b.jlptLevel));
		if (jlptDiff !== 0) return jlptDiff;
		const freqA = a.freqRank && a.freqRank > 0 ? a.freqRank : 99999;
		const freqB = b.freqRank && b.freqRank > 0 ? b.freqRank : 99999;
		if (freqA !== freqB) return freqA - freqB;
		if (a.strokeCount !== b.strokeCount) return a.strokeCount - b.strokeCount;
		return a.char.localeCompare(b.char);
	});

	return items;
}

/**
 * Ensures both `kanjivg-bundle.json` and `core-seed.json` are hydrated, then returns
 * the full practiceable Kanji catalog (360+ characters).
 */
export async function loadAvailableKanjiCatalog(
	options: KanjiCatalogFilterOptions & { fetchFn?: typeof fetch } = {}
): Promise<KanjiCatalogItem[]> {
	await Promise.all([
		preloadKanjiVgBundle(options.fetchFn),
		preloadCoreSeedProfiles(options.fetchFn)
	]);
	return getAvailableKanjiCatalog(options);
}

/**
 * Extracts CJK Kanji characters from a URL query like `?kanji=勉,強` or `?kanji=勉強する`.
 */
export function parseKanjiQueryList(rawParam: string | null | undefined): string[] {
	if (!rawParam) return [];
	const seen = new Set<string>();
	const out: string[] = [];
	for (const ch of Array.from(rawParam)) {
		const cp = ch.codePointAt(0) ?? 0;
		const isKanji =
			(cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf) || cp === 0x3005;
		if (isKanji && !seen.has(ch)) {
			seen.add(ch);
			out.push(ch);
		}
	}
	return out;
}

/**
 * Returns all currently cached KanjiPracticeProfiles (used by Handwriting Worker & PDF Exporter).
 */
export function listAllCachedKanjiProfiles(): KanjiPracticeProfile[] {
	return Array.from(profileCache.values());
}

/**
 * Speaks Japanese text via centralized `$japanese/tts` (`voiceschanged` cache + V8 GC pinning),
 * respecting `duro:ui-prefs:v1` speed/voice preferences.
 */
export function speakJapaneseText(text: string, customRate?: number): void {
	const cleaned = stripRubyToPlain(text).replace(/\?/g, '').trim();
	if (!cleaned) return;

	let rate = customRate ?? 0.95;
	let voiceURI: string | null = null;
	if (typeof localStorage !== 'undefined') {
		try {
			const raw = localStorage.getItem('duro:ui-prefs:v1');
			if (raw) {
				const parsed = JSON.parse(raw) as { ttsRate?: number; ttsVoiceURI?: string | null };
				if (customRate === undefined && typeof parsed.ttsRate === 'number') {
					rate = parsed.ttsRate;
				}
				if (typeof parsed.ttsVoiceURI === 'string') {
					voiceURI = parsed.ttsVoiceURI;
				}
			}
		} catch {
			// Ignore storage error
		}
	}

	speakJapaneseTts(cleaned, {
		rate: Math.min(1.5, Math.max(0.6, rate)),
		voiceURI
	});
}

