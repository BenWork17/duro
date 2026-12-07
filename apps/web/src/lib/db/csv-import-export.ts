import * as wanakana from 'wanakana';
import { z } from 'zod';
import { duroDb, saveItemToSrs, SYSTEM_DEFAULT_FOLDER_ID } from './duro-db';
import type { KnowledgeItemType, SrsCard, StudyFolder } from './schema';

export interface ParsedByodRow {
	targetType: KnowledgeItemType;
	targetId: string;
	headword: string;
	reading: string;
	sinoVi?: string;
	meaningVi: string;
	jlptLevel?: string;
	exampleRuby?: string;
	exampleVi?: string;
	tags?: string[];
}

export interface ColumnDetectionReport {
	delimiter: ',' | '\t' | ';';
	hasHeaderRow: boolean;
	mappedColumns: {
		headwordCol: number;
		readingCol: number | null;
		sinoViCol: number | null;
		meaningViCol: number;
		jlptCol: number | null;
		exampleJpCol: number | null;
		exampleViCol: number | null;
		typeCol: number | null;
		tagsCol: number | null;
	};
	rows: ParsedByodRow[];
	skippedCount: number;
}

const ByodJsonItemSchema = z.object({
	targetType: z.enum(['vocab', 'kanji', 'grammar']).optional(),
	type: z.enum(['vocab', 'kanji', 'grammar']).optional(),
	targetId: z.string().optional(),
	id: z.string().optional(),
	headword: z.string().optional(),
	word: z.string().optional(),
	kanji: z.string().optional(),
	term: z.string().optional(),
	reading: z.string().optional(),
	kana: z.string().optional(),
	furigana: z.string().optional(),
	sinoVi: z.string().optional(),
	hanViet: z.string().optional(),
	sinoVietnamese: z.string().optional(),
	meaningVi: z.string().optional(),
	meaning: z.string().optional(),
	nghia: z.string().optional(),
	jlptLevel: z.string().optional(),
	jlpt: z.string().optional(),
	exampleRuby: z.string().optional(),
	exampleVi: z.string().optional(),
	tags: z.array(z.string()).optional()
});

const KNOWN_SINO_VIET_MAP: Record<string, string> = {
	日: 'NHẬT',
	本: 'BẢN',
	語: 'NGỮ',
	学: 'HỌC',
	校: 'HIỆU',
	勉: 'MIỄN',
	強: 'CƯỜNG',
	青: 'THANH',
	清: 'THANH',
	晴: 'TÌNH',
	精: 'TINH',
	請: 'THỈNH',
	情: 'TÌNH',
	算: 'TOÁN',
	天: 'THIÊN',
	神: 'THẦN',
	求: 'CẦU',
	潔: 'KHIẾT',
	報: 'BÁO',
	待: 'ĐÃI',
	持: 'TRÌ',
	時: 'THỜI',
	間: 'GIAN',
	同: 'ĐỒNG',
	働: 'ĐỘNG',
	工: 'CÔNG',
	場: 'TRƯỜNG',
	交: 'GIAO',
	通: 'THÔNG',
	相: 'TƯƠNG',
	談: 'ĐÀM',
	食: 'THỰC',
	飲: 'ẨM',
	読: 'ĐỘC',
	書: 'THƯ',
	聞: 'VĂN',
	見: 'KIẾN',
	行: 'HÀNH',
	来: 'LAI'
};

/**
 * Automatically enrich missing Sino-Vietnamese reading for Kanji sequences using local Unihan core map.
 */
export function autoEnrichSinoViet(headword: string): string | undefined {
	const parts: string[] = [];
	for (const ch of headword) {
		if (/[\u4e00-\u9faf]/.test(ch)) {
			const sv = KNOWN_SINO_VIET_MAP[ch];
			if (!sv) return undefined;
			parts.push(sv);
		}
	}
	return parts.length > 0 ? parts.join(' ') : undefined;
}

function detectDelimiter(sampleText: string): ',' | '\t' | ';' {
	const firstLine = sampleText.split(/\r?\n/).find((l) => l.trim().length > 0) ?? '';
	const tabCount = (firstLine.match(/\t/g) ?? []).length;
	const commaCount = (firstLine.match(/,/g) ?? []).length;
	const semiCount = (firstLine.match(/;/g) ?? []).length;
	if (tabCount >= commaCount && tabCount >= semiCount && tabCount > 0) return '\t';
	if (semiCount > commaCount && semiCount > 0) return ';';
	return ',';
}

/**
 * RFC 4180 compliant delimited text parser supporting quoted cells with commas/newlines and UTF-8 BOM.
 */
export function parseDelimitedRows(rawInput: string, delimiter: ',' | '\t' | ';'): string[][] {
	const cleaned = rawInput.replace(/^\uFEFF/, '');
	const rows: string[][] = [];
	let currentRow: string[] = [];
	let currentCell = '';
	let inQuotes = false;

	for (let i = 0; i < cleaned.length; i++) {
		const ch = cleaned[i]!;
		const next = cleaned[i + 1];

		if (inQuotes) {
			if (ch === '"' && next === '"') {
				currentCell += '"';
				i++;
			} else if (ch === '"') {
				inQuotes = false;
			} else {
				currentCell += ch;
			}
			continue;
		}

		if (ch === '"') {
			inQuotes = true;
		} else if (ch === delimiter) {
			currentRow.push(currentCell.trim());
			currentCell = '';
		} else if (ch === '\r' && next === '\n') {
			currentRow.push(currentCell.trim());
			if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
			currentRow = [];
			currentCell = '';
			i++;
		} else if (ch === '\n' || ch === '\r') {
			currentRow.push(currentCell.trim());
			if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
			currentRow = [];
			currentCell = '';
		} else {
			currentCell += ch;
		}
	}

	currentRow.push(currentCell.trim());
	if (currentRow.some((c) => c.length > 0)) {
		rows.push(currentRow);
	}
	return rows;
}

function foldHeader(h: string): string {
	return h
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/đ/g, 'd')
		.replace(/Đ/g, 'D')
		.toLowerCase()
		.replace(/[^a-z0-9]/g, '');
}

const HEADWORD_HEADERS = new Set([
	'tu',
	'tuvung',
	'kanji',
	'headword',
	'word',
	'term',
	'front',
	'japanese',
	'tiengnhat',
	'mattruoc',
	'expression',
	'nguphap',
	'pattern'
]);
const READING_HEADERS = new Set([
	'kana',
	'reading',
	'furigana',
	'hiragana',
	'cachdoc',
	'amdoc',
	'yomi',
	'pronunciation'
]);
const SINOVI_HEADERS = new Set([
	'hanviet',
	'amhanviet',
	'sinoviet',
	'sinovi',
	'sinovietnamese',
	'hv'
]);
const MEANING_HEADERS = new Set([
	'nghia',
	'nghiatiengviet',
	'meaning',
	'meaningvi',
	'back',
	'gloss',
	'translation',
	'tiengviet',
	'matsau',
	'definition'
]);
const JLPT_HEADERS = new Set(['jlpt', 'jlptlevel', 'level', 'capdo']);
const EXAMPLE_JP_HEADERS = new Set(['vidu', 'cauvidu', 'example', 'examplejp', 'exampleruby', 'sentence']);
const EXAMPLE_VI_HEADERS = new Set(['dichvidu', 'nghia_vidu', 'examplevi', 'sentencevi']);
const TYPE_HEADERS = new Set(['loai', 'type', 'targettype', 'kind']);
const TAGS_HEADERS = new Set(['tag', 'tags', 'nhan', 'chude']);

function containsJapaneseChars(s: string): boolean {
	return /[\u3040-\u30ff\u4e00-\u9faf]/.test(s);
}

function isPureKanaText(s: string): boolean {
	const cleaned = s.replace(/[・\s〜~().-]/g, '');
	return cleaned.length > 0 && wanakana.isKana(cleaned);
}

function looksLikeSinoViet(s: string): boolean {
	const trimmed = s.trim();
	if (!trimmed || containsJapaneseChars(trimmed)) return false;
	return /^[A-ZÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ\s/-]{2,24}$/.test(
		trimmed
	);
}

function inferItemType(headword: string, explicitType?: string): KnowledgeItemType {
	if (explicitType === 'kanji' || explicitType === 'grammar' || explicitType === 'vocab') {
		return explicitType;
	}
	if (headword.startsWith('〜') || headword.startsWith('~')) return 'grammar';
	if ([...headword].length === 1 && /[\u4e00-\u9faf]/.test(headword)) return 'kanji';
	return 'vocab';
}

/**
 * Parse and auto-detect columns from CSV / TSV text (with or without headers).
 */
export function parseByodCsvText(rawCsv: string): ColumnDetectionReport {
	const delimiter = detectDelimiter(rawCsv);
	const matrix = parseDelimitedRows(rawCsv, delimiter).filter(
		(r) => !(r[0]?.startsWith('#') ?? false)
	);

	if (matrix.length === 0) {
		return {
			delimiter,
			hasHeaderRow: false,
			mappedColumns: {
				headwordCol: 0,
				readingCol: null,
				sinoViCol: null,
				meaningViCol: 1,
				jlptCol: null,
				exampleJpCol: null,
				exampleViCol: null,
				typeCol: null,
				tagsCol: null
			},
			rows: [],
			skippedCount: 0
		};
	}

	const firstRow = matrix[0]!;
	const foldedHeaders = firstRow.map(foldHeader);

	let headwordCol = -1;
	let readingCol: number | null = null;
	let sinoViCol: number | null = null;
	let meaningViCol = -1;
	let jlptCol: number | null = null;
	let exampleJpCol: number | null = null;
	let exampleViCol: number | null = null;
	let typeCol: number | null = null;
	let tagsCol: number | null = null;

	let headerHits = 0;
	foldedHeaders.forEach((fh, idx) => {
		if (HEADWORD_HEADERS.has(fh) && headwordCol === -1) {
			headwordCol = idx;
			headerHits++;
		} else if (READING_HEADERS.has(fh) && readingCol === null) {
			readingCol = idx;
			headerHits++;
		} else if (SINOVI_HEADERS.has(fh) && sinoViCol === null) {
			sinoViCol = idx;
			headerHits++;
		} else if (MEANING_HEADERS.has(fh) && meaningViCol === -1) {
			meaningViCol = idx;
			headerHits++;
		} else if (JLPT_HEADERS.has(fh) && jlptCol === null) {
			jlptCol = idx;
			headerHits++;
		} else if (EXAMPLE_JP_HEADERS.has(fh) && exampleJpCol === null) {
			exampleJpCol = idx;
			headerHits++;
		} else if (EXAMPLE_VI_HEADERS.has(fh) && exampleViCol === null) {
			exampleViCol = idx;
			headerHits++;
		} else if (TYPE_HEADERS.has(fh) && typeCol === null) {
			typeCol = idx;
			headerHits++;
		} else if (TAGS_HEADERS.has(fh) && tagsCol === null) {
			tagsCol = idx;
			headerHits++;
		}
	});

	const hasHeaderRow = headerHits >= 2;
	const dataRows = hasHeaderRow ? matrix.slice(1) : matrix;

	// Content-heuristic column inference when no header row is provided (e.g. Anki TSV export)
	if (!hasHeaderRow && dataRows.length > 0) {
		const sample = dataRows[0]!;
		if (sample.length >= 4) {
			headwordCol = 0;
			if (isPureKanaText(sample[1] ?? '')) {
				readingCol = 1;
				if (looksLikeSinoViet(sample[2] ?? '')) {
					sinoViCol = 2;
					meaningViCol = 3;
				} else {
					meaningViCol = 2;
				}
			} else if (looksLikeSinoViet(sample[1] ?? '')) {
				sinoViCol = 1;
				meaningViCol = 2;
			} else {
				meaningViCol = 1;
			}
		} else if (sample.length === 3) {
			headwordCol = 0;
			if (isPureKanaText(sample[1] ?? '')) {
				readingCol = 1;
				meaningViCol = 2;
			} else if (looksLikeSinoViet(sample[1] ?? '')) {
				sinoViCol = 1;
				meaningViCol = 2;
			} else {
				meaningViCol = 1;
				sinoViCol = 2;
			}
		} else {
			headwordCol = 0;
			meaningViCol = 1;
		}
	}

	if (headwordCol === -1) headwordCol = 0;
	if (meaningViCol === -1) meaningViCol = firstRow.length > 1 ? firstRow.length - 1 : 0;

	const parsed: ParsedByodRow[] = [];
	let skippedCount = 0;

	for (const row of dataRows) {
		const headword = (row[headwordCol] ?? '').trim();
		const meaningVi = (row[meaningViCol] ?? '').trim();
		if (!headword || !meaningVi) {
			skippedCount++;
			continue;
		}

		const rawReading = readingCol !== null ? (row[readingCol] ?? '').trim() : '';
		const reading =
			rawReading ||
			(isPureKanaText(headword)
				? headword
				: wanakana.isRomaji(headword)
					? wanakana.toHiragana(headword)
					: '');

		const rawSinoVi = sinoViCol !== null ? (row[sinoViCol] ?? '').trim() : '';
		const sinoVi = rawSinoVi || autoEnrichSinoViet(headword);

		const rawJlpt = jlptCol !== null ? (row[jlptCol] ?? '').trim().toUpperCase() : '';
		const jlptLevel = /^N[1-5]$/.test(rawJlpt) ? rawJlpt : undefined;

		const rawType = typeCol !== null ? (row[typeCol] ?? '').trim().toLowerCase() : undefined;
		const targetType = inferItemType(headword, rawType);

		const exampleRuby = exampleJpCol !== null ? (row[exampleJpCol] ?? '').trim() || undefined : undefined;
		const exampleVi = exampleViCol !== null ? (row[exampleViCol] ?? '').trim() || undefined : undefined;
		const tags =
			tagsCol !== null && row[tagsCol]
				? row[tagsCol]!
						.split(/[,;|]/)
						.map((t) => t.trim())
						.filter(Boolean)
				: undefined;

		parsed.push({
			targetType,
			targetId:
				targetType === 'kanji'
					? headword
					: `byod_${targetType}_${headword}_${reading || 'item'}`.replace(/\s+/g, '_'),
			headword,
			reading,
			sinoVi,
			meaningVi,
			jlptLevel,
			exampleRuby,
			exampleVi,
			tags
		});
	}

	return {
		delimiter,
		hasHeaderRow,
		mappedColumns: {
			headwordCol,
			readingCol,
			sinoViCol,
			meaningViCol,
			jlptCol,
			exampleJpCol,
			exampleViCol,
			typeCol,
			tagsCol
		},
		rows: parsed,
		skippedCount
	};
}

/**
 * Parse BYOD JSON payload (either an array of card items or a `{ cards: [...] }` backup object).
 */
export function parseByodJsonText(rawJson: string): ParsedByodRow[] {
	const parsedJson: unknown = JSON.parse(rawJson.replace(/^\uFEFF/, ''));
	const rawArray: unknown[] = Array.isArray(parsedJson)
		? parsedJson
		: typeof parsedJson === 'object' &&
			  parsedJson !== null &&
			  'cards' in parsedJson &&
			  Array.isArray((parsedJson as { cards: unknown[] }).cards)
			? (parsedJson as { cards: unknown[] }).cards
			: [];

	const results: ParsedByodRow[] = [];
	for (const item of rawArray) {
		const res = ByodJsonItemSchema.safeParse(item);
		if (!res.success) continue;
		const d = res.data;
		const headword = (d.headword ?? d.word ?? d.kanji ?? d.term ?? '').trim();
		const meaningVi = (d.meaningVi ?? d.meaning ?? d.nghia ?? '').trim();
		if (!headword || !meaningVi) continue;

		const reading = (d.reading ?? d.kana ?? d.furigana ?? '').trim();
		const sinoVi = (d.sinoVi ?? d.hanViet ?? d.sinoVietnamese)?.trim() || autoEnrichSinoViet(headword);
		const targetType = inferItemType(headword, d.targetType ?? d.type);
		const targetId =
			d.targetId ??
			d.id ??
			(targetType === 'kanji' ? headword : `byod_${targetType}_${headword}`);

		results.push({
			targetType,
			targetId,
			headword,
			reading,
			sinoVi,
			meaningVi,
			jlptLevel: d.jlptLevel ?? d.jlpt,
			exampleRuby: d.exampleRuby,
			exampleVi: d.exampleVi,
			tags: d.tags
		});
	}
	return results;
}

/**
 * Import parsed BYOD rows into Dexie SrsCards attached to `folderId`.
 */
export async function commitByodImport(
	rows: ParsedByodRow[],
	folderId = SYSTEM_DEFAULT_FOLDER_ID
): Promise<{ importedCount: number; cardIds: string[] }> {
	const cardIds: string[] = [];
	for (const row of rows) {
		const id = await saveItemToSrs({
			targetType: row.targetType,
			targetId: row.targetId,
			headword: row.headword,
			reading: row.reading,
			meaningVi: row.meaningVi,
			sinoVi: row.sinoVi,
			jlptLevel: row.jlptLevel,
			exampleRuby: row.exampleRuby,
			exampleVi: row.exampleVi,
			folderId,
			tags: row.tags
		});
		if (id) cardIds.push(id);
	}
	return { importedCount: cardIds.length, cardIds };
}

function escapeCsvField(val: string | undefined | null): string {
	const s = val ?? '';
	if (/[",\r\n]/.test(s)) {
		return `"${s.replace(/"/g, '""')}"`;
	}
	return s;
}

/**
 * Serialize SrsCards to UTF-8 CSV (with optional BOM for Excel Vietnamese + Kanji support).
 */
export function serializeCardsToCsv(cards: SrsCard[], includeUtf8Bom = true): string {
	const header = [
		'Từ vựng / Kanji',
		'Kana',
		'Hán Việt',
		'Nghĩa tiếng Việt',
		'JLPT',
		'Loại',
		'Câu ví dụ',
		'Dịch ví dụ',
		'Tags'
	].join(',');

	const lines = cards.map((c) =>
		[
			escapeCsvField(c.headword),
			escapeCsvField(c.reading),
			escapeCsvField(c.sinoVi ?? ''),
			escapeCsvField(c.meaningVi),
			escapeCsvField(c.jlptLevel ?? ''),
			escapeCsvField(c.targetType),
			escapeCsvField(c.exampleRuby ?? ''),
			escapeCsvField(c.exampleVi ?? ''),
			escapeCsvField(c.tags.join(';'))
		].join(',')
	);

	const body = [header, ...lines].join('\n');
	return includeUtf8Bom ? `\uFEFF${body}` : body;
}

export interface DuroJsonBackupPayload {
	format: 'duro-study-backup-v1';
	exportedAt: string;
	folders: StudyFolder[];
	cards: SrsCard[];
}

export async function exportStudyBackupJson(folderId?: string): Promise<string> {
	const [allFolders, allCards] = await Promise.all([
		duroDb.studyFolders.toArray(),
		duroDb.srsCards.toArray()
	]);

	const activeFolders = allFolders.filter(
		(f) => !f.deletedAt && (!folderId || f.id === folderId || f.parentFolderId === folderId)
	);
	const allowedFolderIds = folderId ? new Set(activeFolders.map((f) => f.id)) : null;

	const activeCards = allCards.filter(
		(c) =>
			!c.deletedAt &&
			(!allowedFolderIds || c.folderIds.some((fid) => allowedFolderIds.has(fid)))
	);

	const payload: DuroJsonBackupPayload = {
		format: 'duro-study-backup-v1',
		exportedAt: new Date().toISOString(),
		folders: activeFolders,
		cards: activeCards
	};

	return JSON.stringify(payload, null, 2);
}
