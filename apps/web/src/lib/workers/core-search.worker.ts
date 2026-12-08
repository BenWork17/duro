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
	readingHira: string;
	romajiLower: string;
	hanVietFolded: string;
	meaningFolded: string;
}

interface WorkerQueryMessage {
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

interface CoreSeedBundle {
	vocab?: VocabEntry[];
	vocabItems?: VocabEntry[];
	kanji?: KanjiEntry[];
	kanjiItems?: KanjiEntry[];
	grammar?: GrammarEntry[];
	grammarItems?: GrammarEntry[];
	hits?: OmniSuggestItem[];
	items?: OmniSuggestItem[];
}

function foldVi(input: string): string {
	return input
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/đ/g, 'd')
		.replace(/Đ/g, 'D')
		.toLowerCase()
		.trim();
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

function indexItem(item: OmniSuggestItem): IndexedCoreRecord {
	const cleanReading = item.reading.split('・')[0]?.replace(/\./g, '') ?? '';
	const readingHira = wanakana.isJapanese(cleanReading)
		? wanakana.toHiragana(cleanReading)
		: cleanReading.toLowerCase();
	const romajiLower = wanakana.isJapanese(readingHira)
		? wanakana.toRomaji(readingHira).toLowerCase()
		: '';
	return {
		item,
		headwordLower: item.headword.toLowerCase(),
		readingHira,
		romajiLower,
		hanVietFolded: foldVi(item.sinoVietnamese ?? ''),
		meaningFolded: foldVi(item.shortMeaningVi)
	};
}

let records: IndexedCoreRecord[] = BOOTSTRAP_ITEMS.map(indexItem);
let seedLoaded = false;
let seedLoadingPromise: Promise<void> | null = null;

async function ensureCoreSeedLoaded(): Promise<void> {
	if (seedLoaded) return;
	if (seedLoadingPromise) return seedLoadingPromise;

	seedLoadingPromise = (async () => {
		try {
			const baseUrl = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
			const res = await fetch(`${baseUrl}/data/core-seed.json`, { cache: 'force-cache' });
			if (!res.ok) return;
			const json = (await res.json()) as CoreSeedBundle | OmniSuggestItem[];

			const nextItems: OmniSuggestItem[] = [];
			const seen = new Set<string>();
			const pushUnique = (it: OmniSuggestItem) => {
				const k = `${it.type}:${it.headword}`;
				if (!seen.has(k)) {
					seen.add(k);
					nextItems.push(it);
				}
			};

			if (Array.isArray(json)) {
				for (const it of json) pushUnique(it);
			} else {
				const prebuiltHits = json.hits ?? json.items ?? [];
				for (const it of prebuiltHits) pushUnique(it);

				if (prebuiltHits.length === 0) {
					for (const v of json.vocab ?? json.vocabItems ?? []) {
						pushUnique({
							id: v.id,
							type: 'vocab',
							headword: v.kanjiHeadword,
							reading: v.kanaReading,
							sinoVietnamese: v.sinoVietnamese,
							jlptLevel: v.jlptLevel,
							shortMeaningVi: v.sensesVi?.[0]?.glossesVi?.[0] ?? ''
						});
					}

					for (const k of json.kanji ?? json.kanjiItems ?? []) {
						pushUnique({
							id: k.char,
							type: 'kanji',
							headword: k.char,
							reading: [...(k.onyomi ?? []), ...(k.kunyomi ?? [])].slice(0, 2).join('・'),
							sinoVietnamese: k.sinoVietnamese,
							jlptLevel: k.jlptLevel,
							shortMeaningVi: k.meaningVi
						});
					}

					for (const g of json.grammar ?? json.grammarItems ?? []) {
						pushUnique({
							id: g.id,
							type: 'grammar',
							headword: g.title,
							reading: g.functionLabelVi ?? 'Ngữ pháp',
							jlptLevel: g.jlptLevel,
							shortMeaningVi: g.meaningVi
						});
					}
				}
			}

			for (const boot of BOOTSTRAP_ITEMS) pushUnique(boot);
			records = nextItems.map(indexItem);
			seedLoaded = true;
		} catch {
			// Keep bootstrap index smoothly if offline or /data/core-seed.json not yet built
		}
	})();

	return seedLoadingPromise;
}

// Kick off background load immediately upon Worker initialization
void ensureCoreSeedLoaded();

const DEINFLECT_SUFFIXES: Array<{ suffix: string; replace: string; label: string }> = [
	{ suffix: 'させられなかった', replace: 'る', label: 'Bị động sai khiến phủ định QK → Nguyên mẫu' },
	{ suffix: 'られなかった', replace: 'る', label: 'Khả năng/Bị động phủ định QK → Nguyên mẫu' },
	{ suffix: 'させられる', replace: 'る', label: 'Bị động sai khiến → Nguyên mẫu' },
	{ suffix: 'ませんでした', replace: 'る', label: 'Lịch sự QK phủ định → Nguyên mẫu' },
	{ suffix: 'ています', replace: 'る', label: 'Đang diễn ra → Nguyên mẫu' },
	{ suffix: 'ていました', replace: 'る', label: 'Đang diễn ra QK → Nguyên mẫu' },
	{ suffix: 'なかった', replace: 'る', label: 'Quá khứ phủ định → Nguyên mẫu' },
	{ suffix: 'ないで', replace: 'る', label: 'Phủ định 〜ないで → Nguyên mẫu' },
	{ suffix: 'ます', replace: 'る', label: 'Thể lịch sự 〜ます → Nguyên mẫu' },
	{ suffix: 'ない', replace: 'る', label: 'Thể phủ định 〜ない → Nguyên mẫu' },
	{ suffix: 'かった', replace: 'い', label: 'Tính từ quá khứ → Nguyên mẫu' }
];

function searchLocalIndex(msg: WorkerQueryMessage): WorkerSearchReply {
	const t0 = performance.now();
	const raw = msg.query.trim();
	if (!raw) {
		return { seq: msg.seq, query: raw, kanaConverted: null, tookMs: 0, hits: [] };
	}

	const isRomajiInput = /^[a-zA-Z\s'-]+$/.test(raw) && wanakana.isRomaji(raw);
	const kanaConverted = isRomajiInput ? wanakana.toHiragana(raw, { IMEMode: true }) : null;
	const qHira = kanaConverted
		? kanaConverted
		: wanakana.isJapanese(raw)
			? wanakana.toHiragana(raw)
			: raw.toLowerCase();
	const qFolded = foldVi(raw);
	const qLower = raw.toLowerCase().replace(/^[〜～~]/, '');

	// Check quick suffix de-inflection candidates
	const deinflectCandidates: Array<{ base: string; label: string }> = [];
	for (const rule of DEINFLECT_SUFFIXES) {
		if (raw.length > rule.suffix.length && raw.endsWith(rule.suffix)) {
			deinflectCandidates.push({
				base: raw.slice(0, raw.length - rule.suffix.length) + rule.replace,
				label: rule.label
			});
			// Also check suru noun stem (e.g. 勉強しています -> 勉強)
			const bareStem = raw.slice(0, raw.length - rule.suffix.length).replace(/し$/, '');
			if (bareStem) {
				deinflectCandidates.push({ base: bareStem, label: rule.label });
			}
		}
	}

	const scored: Array<{ score: number; hit: OmniSuggestItem }> = [];

	for (const rec of records) {
		let score = 0;
		let deinflectedLabel: string | undefined;

		if (rec.headwordLower === qLower || rec.readingHira === qHira) {
			score = 100;
		} else if (rec.hanVietFolded === qFolded && qFolded.length >= 2) {
			score = 94;
		} else if (rec.headwordLower.startsWith(qLower) || rec.readingHira.startsWith(qHira)) {
			score = 86;
		} else if (isRomajiInput && rec.romajiLower.startsWith(qLower)) {
			score = 84;
		} else if (rec.hanVietFolded.includes(qFolded) && qFolded.length >= 2) {
			score = 78;
		} else if (rec.meaningFolded.includes(qFolded) && qFolded.length >= 2) {
			score = 74;
		} else if (rec.headwordLower.includes(qLower) || rec.readingHira.includes(qHira)) {
			score = 68;
		}

		if (score === 0 && deinflectCandidates.length > 0) {
			for (const cand of deinflectCandidates) {
				if (rec.item.headword === cand.base || rec.readingHira === wanakana.toHiragana(cand.base)) {
					score = 92;
					deinflectedLabel = cand.label;
					break;
				}
			}
		}

		if (score > 0) {
			// Boost active tab slightly while keeping cross-group Omni-Search visibility
			if (msg.tab && rec.item.type === msg.tab) score += 3;
			if (msg.dir === 'vija' && rec.meaningFolded.includes(qFolded)) score += 5;

			scored.push({
				score,
				hit: deinflectedLabel ? { ...rec.item, deinflectedLabel } : rec.item
			});
		}
	}

	scored.sort((a, b) => b.score - a.score);
	const limit = msg.limit ?? 14;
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

self.onmessage = (ev: MessageEvent<WorkerQueryMessage>) => {
	const reply = searchLocalIndex(ev.data);
	self.postMessage(reply);
};
