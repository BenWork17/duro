/// <reference lib="webworker" />
import * as wanakana from 'wanakana';
import type {
	GrammarEntry,
	KanjiEntry,
	OmniSuggestItem,
	SearchDirection,
	SearchTab,
	VocabEntry
} from '$types/contracts';

interface IndexedCoreRecord {
	item: OmniSuggestItem;
	headwordLower: string;
	headwordCleanLower: string;
	readingsHira: string[];
	readingsHiraPacked: string;
	readingsRomajiPacked: string;
	hanVietFolded: string;
	primaryMeaningFolded: string;
	allMeaningsFolded: string;
	freqBonus: number;
}

export interface WorkerQueryMessage {
	seq: number;
	query: string;
	tab?: SearchTab;
	dir?: SearchDirection;
	limit?: number;
}

export interface WorkerSearchReply {
	seq: number;
	query: string;
	kanaConverted: string | null;
	tookMs: number;
	hits: OmniSuggestItem[];
}

export interface CoreSeedBundle {
	version?: string;
	vocab?: VocabEntry[];
	vocabItems?: VocabEntry[];
	kanji?: KanjiEntry[];
	kanjiItems?: KanjiEntry[];
	grammar?: GrammarEntry[];
	grammarItems?: GrammarEntry[];
	hits?: OmniSuggestItem[];
	items?: OmniSuggestItem[];
}

interface RawRecordInput {
	item: OmniSuggestItem;
	extraReadings?: string[];
	extraRomaji?: string[];
	extraMeaningsVi?: string[];
	freqRank?: number;
}

const VIETNAMESE_DIACRITIC_RE =
	/[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
const ASCII_ROMAJI_RE = /^[a-zA-Z\s'-]+$/;
const GRAMMAR_PREFIX_RE = /^[〜～~-]+/;
const PACK_SEP = '\u0001';

function foldVi(input: string): string {
	return input
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/đ/g, 'd')
		.replace(/Đ/g, 'D')
		.toLowerCase()
		.trim();
}

function cleanReadingSegment(raw: string): string {
	return raw.trim().replace(/[.\-\s]/g, '');
}

// Instant zero-wait bootstrap seed (< 0.1ms ready before /data/core-seed.json finishes loading)
const BOOTSTRAP_ITEMS: OmniSuggestItem[] = [
	{
		id: 'vocab:benkyou',
		type: 'vocab',
		headword: '勉強',
		reading: 'べんきょう',
		sinoVietnamese: 'MIỄN CƯỜNG',
		jlptLevel: 'N5',
		shortMeaningVi: 'Học tập, sự học hành, nghiên cứu'
	},
	{
		id: 'vocab:taberu',
		type: 'vocab',
		headword: '食べる',
		reading: 'たべる',
		sinoVietnamese: 'THỰC',
		jlptLevel: 'N5',
		shortMeaningVi: 'Ăn, dùng bữa'
	},
	{
		id: 'vocab:nihongo',
		type: 'vocab',
		headword: '日本語',
		reading: 'にほんご',
		sinoVietnamese: 'NHẬT BẢN NGỮ',
		jlptLevel: 'N5',
		shortMeaningVi: 'Tiếng Nhật, Nhật ngữ'
	},
	{
		id: 'vocab:nattoku',
		type: 'vocab',
		headword: '納得',
		reading: 'なっとく',
		sinoVietnamese: 'NẠP ĐẮC',
		jlptLevel: 'N3',
		shortMeaningVi: 'Hiểu rõ và đồng tình, bị thuyết phục'
	},
	{
		id: 'vocab:akirameru',
		type: 'vocab',
		headword: '諦める',
		reading: 'あきらめる',
		sinoVietnamese: 'ĐẾ',
		jlptLevel: 'N4',
		shortMeaningVi: 'Từ bỏ, bỏ cuộc'
	},
	{
		id: 'vocab:akeru',
		type: 'vocab',
		headword: '開ける',
		reading: 'あける',
		sinoVietnamese: 'KHAI',
		jlptLevel: 'N5',
		shortMeaningVi: 'Mở ra (cửa, cửa sổ, nắp hộp)'
	},
	{
		id: 'kanji:青',
		type: 'kanji',
		headword: '青',
		reading: 'セイ・あお',
		sinoVietnamese: 'THANH',
		jlptLevel: 'N5',
		shortMeaningVi: 'Màu xanh lam, xanh da trời, tươi trẻ'
	},
	{
		id: 'kanji:勉',
		type: 'kanji',
		headword: '勉',
		reading: 'ベン・つとめる',
		sinoVietnamese: 'MIỄN',
		jlptLevel: 'N4',
		shortMeaningVi: 'Cố gắng, nỗ lực, chăm chỉ'
	},
	{
		id: 'kanji:強',
		type: 'kanji',
		headword: '強',
		reading: 'キョウ・つよい',
		sinoVietnamese: 'CƯỜNG',
		jlptLevel: 'N4',
		shortMeaningVi: 'Mạnh mẽ, kiên cường'
	},
	{
		id: 'grammar:tara',
		type: 'grammar',
		headword: '〜たら',
		reading: 'Điều kiện giả định',
		jlptLevel: 'N4',
		shortMeaningVi: 'Nếu... thì... / Sau khi... thì...'
	},
	{
		id: 'grammar:temoii',
		type: 'grammar',
		headword: '〜てもいい',
		reading: 'Xin phép & Cho phép',
		jlptLevel: 'N5',
		shortMeaningVi: 'Làm... cũng được / Có thể làm... không?'
	},
	{
		id: 'grammar:okagede',
		type: 'grammar',
		headword: '〜おかげで',
		reading: 'Nguyên nhân tích cực',
		jlptLevel: 'N3',
		shortMeaningVi: 'Nhờ có... mà (đạt kết quả tốt)'
	}
];

function indexRecord(input: RawRecordInput): IndexedCoreRecord {
	const { item } = input;
	const headwordLower = item.headword.toLowerCase();
	const headwordCleanLower = headwordLower.replace(GRAMMAR_PREFIX_RE, '').trim();

	const hiraSet = new Set<string>();
	const romajiSet = new Set<string>();

	const addReadingToken = (raw: string) => {
		const cleaned = cleanReadingSegment(raw);
		if (!cleaned) return;
		if (wanakana.isJapanese(cleaned)) {
			const hira = wanakana.toHiragana(cleaned);
			if (hira) {
				hiraSet.add(hira);
				const rom = wanakana.toRomaji(hira).toLowerCase();
				if (rom) romajiSet.add(rom);
			}
		} else if (ASCII_ROMAJI_RE.test(cleaned)) {
			romajiSet.add(cleaned.toLowerCase());
		}
	};

	for (const seg of (item.reading ?? '').split(/[・、,/\s]+/)) {
		addReadingToken(seg);
	}
	for (const extra of input.extraReadings ?? []) {
		addReadingToken(extra);
	}
	for (const rom of input.extraRomaji ?? []) {
		const cleanRom = rom.trim().toLowerCase();
		if (cleanRom) romajiSet.add(cleanRom);
	}
	if (item.type === 'grammar' && wanakana.isJapanese(headwordCleanLower)) {
		addReadingToken(headwordCleanLower);
	}

	const readingsHira = Array.from(hiraSet);
	const readingsRomaji = Array.from(romajiSet);

	const primaryMeaningFolded = foldVi(item.shortMeaningVi ?? '');
	const allMeaningParts = [item.shortMeaningVi ?? '', ...(input.extraMeaningsVi ?? [])].filter(
		Boolean
	);
	const allMeaningsFolded = foldVi(allMeaningParts.join(' ; '));
	const freqRank = input.freqRank && input.freqRank > 0 ? input.freqRank : 5000;

	return {
		item,
		headwordLower,
		headwordCleanLower,
		readingsHira,
		readingsHiraPacked:
			readingsHira.length > 0 ? `${PACK_SEP}${readingsHira.join(PACK_SEP)}${PACK_SEP}` : '',
		readingsRomajiPacked:
			readingsRomaji.length > 0 ? `${PACK_SEP}${readingsRomaji.join(PACK_SEP)}${PACK_SEP}` : '',
		hanVietFolded: foldVi(item.sinoVietnamese ?? ''),
		primaryMeaningFolded,
		allMeaningsFolded,
		freqBonus: 2 / (Math.log10(freqRank + 10) + 1)
	};
}

let records: IndexedCoreRecord[] = [];
let exactLookupMap = new Map<string, IndexedCoreRecord[]>();
let seedLoaded = false;
let seedLoadingPromise: Promise<void> | null = null;

function commitIndexedRecords(nextRecords: IndexedCoreRecord[]): void {
	const nextExact = new Map<string, IndexedCoreRecord[]>();
	const registerKey = (key: string, rec: IndexedCoreRecord) => {
		if (!key) return;
		const list = nextExact.get(key);
		if (list) {
			list.push(rec);
		} else {
			nextExact.set(key, [rec]);
		}
	};

	for (const rec of nextRecords) {
		registerKey(rec.headwordCleanLower, rec);
		if (rec.headwordLower !== rec.headwordCleanLower) {
			registerKey(rec.headwordLower, rec);
		}
		for (const hira of rec.readingsHira) {
			registerKey(hira, rec);
		}
	}

	records = nextRecords;
	exactLookupMap = nextExact;
}

// Initialize bootstrap index immediately (< 0.1ms)
commitIndexedRecords(BOOTSTRAP_ITEMS.map((item, idx) => indexRecord({ item, freqRank: 100 + idx })));

/**
 * Resolves `/data/core-seed.json` safely across GitHub Pages subpath builds (`BASE_PATH=/duro`),
 * root production builds, Vite dev server, and test environments (0 HTTP 404s).
 */
function resolveWorkerCoreSeedUrl(): string {
	const candidates = [
		typeof self !== 'undefined' && self.location ? self.location.href : '',
		typeof import.meta !== 'undefined' && import.meta.url ? import.meta.url : ''
	];
	for (const rawUrl of candidates) {
		if (!rawUrl || rawUrl.startsWith('blob:') || rawUrl.startsWith('data:') || rawUrl.startsWith('file:')) {
			continue;
		}
		try {
			const parsed = new URL(rawUrl);
			const appIdx = parsed.pathname.indexOf('/_app/');
			if (appIdx >= 0) {
				const prefix = parsed.pathname.slice(0, appIdx).replace(/\/$/, '');
				return `${prefix}/data/core-seed.json`;
			}
		} catch {
			// Ignore malformed URL
		}
	}

	const rawBase = (import.meta.env?.BASE_URL || '/').trim();
	if (rawBase.startsWith('/')) {
		return `${rawBase.replace(/\/$/, '')}/data/core-seed.json`;
	}
	return '/data/core-seed.json';
}

/**
 * Indexes a full `core-seed.json` bundle (1,500+ vocab, 360+ kanji, 120+ grammar)
 * alongside bootstrap records with deduplication and precomputed multi-field search keys.
 */
export function indexCoreSeedBundle(json: CoreSeedBundle | OmniSuggestItem[]): number {
	const nextInputs: RawRecordInput[] = [];
	const seen = new Set<string>();

	const pushUnique = (input: RawRecordInput) => {
		const normHw = input.item.headword
			.trim()
			.replace(GRAMMAR_PREFIX_RE, '')
			.replace(/(?:（ですか）|\(ですか\))$/, '')
			.toLowerCase();
		const k = `${input.item.type}:${normHw}`;
		if (seen.has(k)) return;
		seen.add(k);
		nextInputs.push(input);
	};

	if (Array.isArray(json)) {
		for (const it of json) pushUnique({ item: it });
	} else {
		// 1. Ingest rich full collections FIRST so ALL senses, ALL readings, explicit romaji & freqRank are indexed
		const vocabList = json.vocab ?? json.vocabItems ?? [];
		for (let i = 0; i < vocabList.length; i++) {
			const v = vocabList[i]!;
			if (!v?.kanjiHeadword) continue;
			const shortMeaningVi = v.sensesVi?.[0]?.glossesVi?.join('; ') ?? '';
			const extraMeaningsVi: string[] = [];
			for (const s of v.sensesVi ?? []) {
				for (const g of s.glossesVi ?? []) extraMeaningsVi.push(g);
				if (s.usageNoteVi) extraMeaningsVi.push(s.usageNoteVi);
			}
			pushUnique({
				item: {
					id: v.id,
					type: 'vocab',
					headword: v.kanjiHeadword,
					reading: v.kanaReading,
					sinoVietnamese: v.sinoVietnamese,
					jlptLevel: v.jlptLevel,
					shortMeaningVi
				},
				extraReadings: [v.kanaReading],
				extraRomaji: v.romaji ? [v.romaji] : [],
				extraMeaningsVi,
				freqRank: v.freqRank && v.freqRank > 0 ? v.freqRank : 500 + i
			});
		}

		const kanjiList = json.kanji ?? json.kanjiItems ?? [];
		for (let i = 0; i < kanjiList.length; i++) {
			const k = kanjiList[i]!;
			if (!k?.char) continue;
			const allReadings = [...(k.onyomi ?? []), ...(k.kunyomi ?? [])];
			pushUnique({
				item: {
					id: k.char,
					type: 'kanji',
					headword: k.char,
					reading: allReadings.slice(0, 3).join('・'),
					sinoVietnamese: k.sinoVietnamese,
					jlptLevel: k.jlptLevel,
					shortMeaningVi: k.meaningVi
				},
				extraReadings: allReadings,
				freqRank: k.freqRank && k.freqRank > 0 ? k.freqRank : 300 + i
			});
		}

		const grammarList = json.grammar ?? json.grammarItems ?? [];
		for (let i = 0; i < grammarList.length; i++) {
			const g = grammarList[i]!;
			if (!g?.title) continue;
			const cleanTitle = g.title.trim().replace(GRAMMAR_PREFIX_RE, '').trim();
			pushUnique({
				item: {
					id: g.id,
					type: 'grammar',
					headword: g.title,
					reading: g.functionLabelVi ?? cleanTitle,
					jlptLevel: g.jlptLevel,
					shortMeaningVi: g.meaningVi
				},
				extraReadings: [cleanTitle],
				extraMeaningsVi: [g.functionLabelVi ?? '', g.explanationVi ?? ''],
				freqRank: 400 + i
			});
		}

		// 2. Merge any extra prebuilt hits not already covered
		for (const it of json.hits ?? json.items ?? []) {
			if (!it?.headword) continue;
			pushUnique({ item: it });
		}
	}

	// 3. Ensure bootstrap items are never lost
	for (const boot of BOOTSTRAP_ITEMS) {
		pushUnique({ item: boot, freqRank: 150 });
	}

	commitIndexedRecords(nextInputs.map(indexRecord));
	seedLoaded = true;
	return records.length;
}

export async function ensureCoreSeedLoaded(fetchFn?: typeof fetch): Promise<void> {
	if (seedLoaded) return;
	if (seedLoadingPromise) return seedLoadingPromise;

	seedLoadingPromise = (async () => {
		const f = fetchFn ?? (typeof fetch === 'function' ? fetch : null);
		if (!f) return;
		const res = await f(resolveWorkerCoreSeedUrl(), {
			headers: { Accept: 'application/json' }
		});
		if (!res.ok) {
			throw new Error(`HTTP ${res.status}`);
		}
		const json = (await res.json()) as CoreSeedBundle | OmniSuggestItem[];
		indexCoreSeedBundle(json);
	})().catch(() => {
		// Keep bootstrap index smoothly if offline; allow retry on future query
		seedLoadingPromise = null;
	});

	return seedLoadingPromise;
}

export function getIndexedCoreCount(): number {
	return records.length;
}

const DEINFLECT_SUFFIXES: ReadonlyArray<{ suffix: string; replacements: string[]; label: string }> = [
	{ suffix: 'させられなかった', replacements: ['る', 'する'], label: 'Bị động sai khiến phủ định QK → Nguyên mẫu' },
	{ suffix: 'られなかった', replacements: ['る'], label: 'Khả năng/Bị động phủ định QK → Nguyên mẫu' },
	{ suffix: 'させられる', replacements: ['る', 'する'], label: 'Bị động sai khiến → Nguyên mẫu' },
	{ suffix: 'ませんでした', replacements: ['る', 'する'], label: 'Lịch sự QK phủ định → Nguyên mẫu' },
	{ suffix: 'なければなりません', replacements: ['る', 'する'], label: 'Nghĩa vụ bắt buộc → Nguyên mẫu' },
	{ suffix: 'なければならない', replacements: ['る', 'する'], label: 'Nghĩa vụ bắt buộc → Nguyên mẫu' },
	{ suffix: 'じゃなかった', replacements: [''], label: 'Phủ định QK tính từ -na → Nguyên mẫu' },
	{ suffix: 'くなかった', replacements: ['い'], label: 'Phủ định QK tính từ -i → Nguyên mẫu' },
	{ suffix: 'ていました', replacements: ['る', 'する'], label: 'Đang diễn ra QK → Nguyên mẫu' },
	{ suffix: 'てしまった', replacements: ['る', 'する'], label: 'Đã hoàn tất → Nguyên mẫu' },
	{ suffix: 'ています', replacements: ['る', 'する'], label: 'Đang diễn ra → Nguyên mẫu' },
	{ suffix: 'ている', replacements: ['る', 'する'], label: 'Tiếp diễn / Trạng thái → Nguyên mẫu' },
	{ suffix: 'なかった', replacements: ['る', 'する'], label: 'Quá khứ phủ định → Nguyên mẫu' },
	{ suffix: 'ました', replacements: ['る', 'する'], label: 'Lịch sự quá khứ → Nguyên mẫu' },
	{ suffix: 'ません', replacements: ['る', 'する'], label: 'Lịch sự phủ định → Nguyên mẫu' },
	{ suffix: 'ないで', replacements: ['る', 'する'], label: 'Phủ định 〜ないで → Nguyên mẫu' },
	{ suffix: 'じゃない', replacements: [''], label: 'Phủ định tính từ -na → Nguyên mẫu' },
	{ suffix: 'くない', replacements: ['い'], label: 'Phủ định tính từ -i → Nguyên mẫu' },
	{ suffix: 'かった', replacements: ['い'], label: 'Quá khứ tính từ -i → Nguyên mẫu' },
	{ suffix: 'ます', replacements: ['る', 'する'], label: 'Thể lịch sự 〜ます → Nguyên mẫu' },
	{ suffix: 'ない', replacements: ['る', 'する'], label: 'Thể phủ định 〜ない → Nguyên mẫu' },
	{ suffix: 'って', replacements: ['う', 'つ', 'る', 'く'], label: 'Thể て biến âm → Nguyên mẫu' },
	{ suffix: 'った', replacements: ['う', 'つ', 'る', 'く'], label: 'Thể quá khứ biến âm → Nguyên mẫu' },
	{ suffix: 'んで', replacements: ['ぬ', 'ぶ', 'む'], label: 'Thể て biến âm → Nguyên mẫu' },
	{ suffix: 'んだ', replacements: ['ぬ', 'ぶ', 'む'], label: 'Thể quá khứ biến âm → Nguyên mẫu' },
	{ suffix: 'いて', replacements: ['く'], label: 'Thể て → Nguyên mẫu' },
	{ suffix: 'いた', replacements: ['く'], label: 'Thể quá khứ → Nguyên mẫu' },
	{ suffix: 'して', replacements: ['す', 'する'], label: 'Thể て → Nguyên mẫu' },
	{ suffix: 'した', replacements: ['す', 'する'], label: 'Thể quá khứ → Nguyên mẫu' }
];

// Godan negative/polite row reverse maps (e.g. 行かない -> 行く, 読みます -> 読む)
const GODAN_A_TO_U: Record<string, string> = {
	わ: 'う',
	か: 'く',
	が: 'ぐ',
	さ: 'す',
	た: 'つ',
	な: 'ぬ',
	ば: 'ぶ',
	ま: 'む',
	ら: 'る'
};
const GODAN_I_TO_U: Record<string, string> = {
	い: 'う',
	き: 'く',
	ぎ: 'ぐ',
	し: 'す',
	ち: 'つ',
	に: 'ぬ',
	び: 'ぶ',
	み: 'む',
	り: 'る'
};

function collectDeinflectHits(
	probe: string
): Array<{ rec: IndexedCoreRecord; label: string }> {
	const found: Array<{ rec: IndexedCoreRecord; label: string }> = [];
	const seenIds = new Set<string>();

	const tryCandidate = (base: string, label: string) => {
		if (!base) return;
		const hits = exactLookupMap.get(base.toLowerCase());
		if (!hits) return;
		for (const rec of hits) {
			if (rec.item.type !== 'vocab') continue;
			if (!seenIds.has(rec.item.id)) {
				seenIds.add(rec.item.id);
				found.push({ rec, label });
			}
		}
	};

	for (const rule of DEINFLECT_SUFFIXES) {
		if (probe.length <= rule.suffix.length || !probe.endsWith(rule.suffix)) continue;
		const stem = probe.slice(0, probe.length - rule.suffix.length);
		for (const rep of rule.replacements) {
			tryCandidate(`${stem}${rep}`, rule.label);
		}
		// Suru noun stem (e.g. 勉強しています -> 勉強)
		const suruStem = stem.replace(/し$/, '');
		if (suruStem && suruStem !== stem) {
			tryCandidate(suruStem, rule.label);
		}
		// Godan a-row / i-row stems (e.g. 行かなかった -> 行く, 読みませんでした -> 読む)
		const lastStemChar = stem.slice(-1);
		const prefixStem = stem.slice(0, -1);
		if (
			prefixStem &&
			(rule.suffix === 'ない' ||
				rule.suffix === 'なかった' ||
				rule.suffix === 'ないで' ||
				rule.suffix === 'られる' ||
				rule.suffix === 'られなかった' ||
				rule.suffix === 'させる' ||
				rule.suffix === 'させられる' ||
				rule.suffix === 'させられなかった')
		) {
			const godanEnd = GODAN_A_TO_U[lastStemChar];
			if (godanEnd) tryCandidate(`${prefixStem}${godanEnd}`, rule.label);
		}
		if (
			prefixStem &&
			(rule.suffix === 'ます' ||
				rule.suffix === 'ました' ||
				rule.suffix === 'ません' ||
				rule.suffix === 'ませんでした')
		) {
			const godanEnd = GODAN_I_TO_U[lastStemChar];
			if (godanEnd) tryCandidate(`${prefixStem}${godanEnd}`, rule.label);
		}
	}

	return found;
}

export function searchLocalIndex(msg: WorkerQueryMessage): WorkerSearchReply {
	const t0 = performance.now();
	const raw = msg.query.trim();
	if (!raw) {
		return { seq: msg.seq, query: raw, kanaConverted: null, tookMs: 0, hits: [] };
	}

	const hasViDiacritics = VIETNAMESE_DIACRITIC_RE.test(raw);
	const isRomajiInput = !hasViDiacritics && ASCII_ROMAJI_RE.test(raw) && wanakana.isRomaji(raw);
	const kanaConverted = isRomajiInput ? wanakana.toHiragana(raw, { IMEMode: true }) : null;
	const qHira = kanaConverted
		? kanaConverted
		: wanakana.isJapanese(raw)
			? wanakana.toHiragana(raw)
			: '';
	const qFolded = foldVi(raw);
	const qFoldedLen = qFolded.length;
	const qTokens = qFoldedLen >= 2 && qFolded.includes(' ') ? qFolded.split(/\s+/).filter(Boolean) : [];
	const qLower = raw.toLowerCase().replace(GRAMMAR_PREFIX_RE, '').trim();
	const qLowerLen = qLower.length;
	if (!qLower) {
		return { seq: msg.seq, query: raw, kanaConverted: null, tookMs: 0, hits: [] };
	}

	// Precomputed sentinel-delimited search probes -> zero per-record closure allocations
	const qHiraExact = qHira ? `${PACK_SEP}${qHira}${PACK_SEP}` : '';
	const qHiraPrefix = qHira ? `${PACK_SEP}${qHira}` : '';
	const qRomExact = isRomajiInput && qLower ? `${PACK_SEP}${qLower}${PACK_SEP}` : '';
	const qRomPrefix = isRomajiInput && qLower ? `${PACK_SEP}${qLower}` : '';
	const qFoldedSemi = qFoldedLen >= 2 ? `${qFolded};` : '';
	const qFoldedComma = qFoldedLen >= 2 ? `${qFolded},` : '';

	// Fast O(1) de-inflection candidates pre-lookup (outside main loop!)
	const deinflectProbe = isRomajiInput && qHira ? qHira : wanakana.isKatakana(raw) ? qHira : raw;
	let deinflectById: Map<string, string> | null = null;
	if (deinflectProbe.length >= 2 && !exactLookupMap.has(qLower)) {
		const dhList = collectDeinflectHits(deinflectProbe);
		if (dhList.length > 0) {
			deinflectById = new Map<string, string>();
			for (const dh of dhList) {
				deinflectById.set(dh.rec.item.id, dh.label);
			}
		}
	}

	const scored: Array<{ score: number; hit: OmniSuggestItem }> = [];
	const activeTab = msg.tab;
	const isViJa = msg.dir === 'vija';

	for (let i = 0; i < records.length; i++) {
		const rec = records[i]!;
		let score = 0;
		const deinflectedLabel = deinflectById ? deinflectById.get(rec.item.id) : undefined;

		if (deinflectedLabel) {
			score = 94;
		} else if (
			rec.headwordCleanLower === qLower ||
			rec.headwordLower === qLower ||
			(qHiraExact !== '' && rec.readingsHiraPacked.includes(qHiraExact)) ||
			(qRomExact !== '' && rec.readingsRomajiPacked.includes(qRomExact))
		) {
			score = 100;
		} else if (qFoldedLen >= 2 && rec.hanVietFolded === qFolded) {
			score = 95;
		} else if (
			rec.headwordCleanLower.startsWith(qLower) ||
			(qHiraPrefix !== '' && rec.readingsHiraPacked.includes(qHiraPrefix))
		) {
			score = 88;
		} else if (qRomPrefix !== '' && rec.readingsRomajiPacked.includes(qRomPrefix)) {
			score = 86;
		} else if (
			qFoldedLen >= 2 &&
			(rec.primaryMeaningFolded === qFolded ||
				rec.primaryMeaningFolded.startsWith(qFoldedSemi) ||
				rec.primaryMeaningFolded.startsWith(qFoldedComma))
		) {
			score = 84;
		} else if (qFoldedLen >= 2 && rec.hanVietFolded.startsWith(qFolded)) {
			score = 82;
		} else if (qFoldedLen >= 2 && rec.hanVietFolded.includes(qFolded)) {
			score = 78;
		} else if (qFoldedLen >= 2 && rec.primaryMeaningFolded.includes(qFolded)) {
			score = 76;
		} else if (qFoldedLen >= 2 && rec.allMeaningsFolded.includes(qFolded)) {
			score = 72;
		} else if (
			rec.headwordCleanLower.includes(qLower) ||
			(qHira !== '' && rec.readingsHiraPacked.includes(qHira)) ||
			(isRomajiInput && qLowerLen >= 2 && rec.readingsRomajiPacked.includes(qLower))
		) {
			score = 68;
		} else if (qTokens.length >= 2) {
			let allInMeaning = true;
			for (let t = 0; t < qTokens.length; t++) {
				if (!rec.allMeaningsFolded.includes(qTokens[t]!)) {
					allInMeaning = false;
					break;
				}
			}
			if (allInMeaning) {
				score = 66;
			}
		}

		if (score > 0) {
			score += rec.freqBonus;
			if (activeTab && rec.item.type === activeTab) score += 3;
			if (isViJa && qFoldedLen >= 2 && rec.allMeaningsFolded.includes(qFolded)) {
				score += 6;
			}

			scored.push({
				score,
				hit: deinflectedLabel ? { ...rec.item, deinflectedLabel } : rec.item
			});
		}
	}

	scored.sort((a, b) => b.score - a.score);
	const limit = Math.min(24, Math.max(1, msg.limit ?? 12));
	const hits = scored.slice(0, limit).map((s) => s.hit);
	const tookMs = Math.round((performance.now() - t0) * 100) / 100;

	return {
		seq: msg.seq,
		query: raw,
		kanaConverted,
		tookMs,
		hits
	};
}

// Attach Web Worker message handler only when executing inside a dedicated Worker global scope
const isDedicatedWorker =
	typeof self !== 'undefined' &&
	typeof window === 'undefined' &&
	typeof (self as unknown as { postMessage?: unknown }).postMessage === 'function';

if (isDedicatedWorker) {
	// Kick off background load immediately upon Worker initialization
	void ensureCoreSeedLoaded();

	self.onmessage = (ev: MessageEvent<WorkerQueryMessage>) => {
		if (!seedLoaded && !seedLoadingPromise) {
			void ensureCoreSeedLoaded();
		}
		const reply = searchLocalIndex(ev.data);
		self.postMessage(reply);
	};
}
