import * as wanakana from 'wanakana';
import { z } from 'zod';
import { createInitialFsrsFields } from './fsrs-scheduler';
import { duroDb, hasIndexedDb, SYSTEM_DEFAULT_FOLDER_ID } from './duro-db';
import {
	KANJI_CHAR_RE,
	type FsrsCardStateNum,
	type ItemPersonalNote,
	type KnowledgeItemType,
	type SrsCard,
	type StudyFolder
} from './schema';
import { sanitizeTwoTierFolderHierarchy } from './study-sync-merger';

export const MAX_BYOD_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_BYOD_TEXTAREA_BYTES = 100 * 1024; // 100 KB
export const MAX_BYOD_ROWS = 5_000;

function assertByteBudget(rawText: string, maxBytes: number): void {
	const byteLength =
		typeof TextEncoder !== 'undefined'
			? new TextEncoder().encode(rawText).byteLength
			: rawText.length * 2;
	if (byteLength > maxBytes) {
		const mb = (maxBytes / (1024 * 1024)).toFixed(maxBytes >= 1024 * 1024 ? 1 : 2);
		throw new Error(`Dữ liệu vượt quá dung lượng tối đa cho phép (${mb} MB).`);
	}
}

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
	truncatedCount?: number;
}

const ByodJsonItemSchema = z.object({
	targetType: z.enum(['vocab', 'kanji', 'grammar']).optional(),
	type: z.enum(['vocab', 'kanji', 'grammar']).optional(),
	targetId: z.string().max(256).optional(),
	id: z.string().max(256).optional(),
	headword: z.string().max(200).optional(),
	word: z.string().max(200).optional(),
	kanji: z.string().max(200).optional(),
	term: z.string().max(200).optional(),
	reading: z.string().max(200).optional(),
	kana: z.string().max(200).optional(),
	furigana: z.string().max(200).optional(),
	sinoVi: z.string().max(200).optional(),
	hanViet: z.string().max(200).optional(),
	sinoVietnamese: z.string().max(200).optional(),
	meaningVi: z.string().max(1000).optional(),
	meaning: z.string().max(1000).optional(),
	nghia: z.string().max(1000).optional(),
	jlptLevel: z.string().max(16).optional(),
	jlpt: z.string().max(16).optional(),
	exampleRuby: z.string().max(2000).optional(),
	exampleVi: z.string().max(2000).optional(),
	tags: z.array(z.string().max(64)).max(50).optional()
});

const FullBackupFolderSchema = z.object({
	id: z.string().min(1).max(128),
	userId: z.string().max(128).nullable().optional(),
	name: z.string().min(1).max(200),
	description: z.string().max(500).optional(),
	parentFolderId: z.string().max(128).nullable().default(null),
	parentFolderKey: z.string().max(128).optional(),
	icon: z.string().max(64).default('FolderHeart'),
	colorTag: z.enum(['honey', 'emerald', 'amber', 'sky', 'stone']).default('honey'),
	tags: z.array(z.string().max(64)).max(50).default([]),
	isSystemDefault: z.boolean().default(false),
	sortOrder: z.number().int().min(0).max(100_000).default(0),
	createdAt: z.string().datetime({ offset: true }).optional(),
	updatedAt: z.string().datetime({ offset: true }).optional(),
	syncedAt: z.string().datetime({ offset: true }).nullable().optional(),
	deletedAt: z.string().datetime({ offset: true }).nullable().optional(),
	version: z.number().int().min(1).optional(),
	activeNum: z.union([z.literal(0), z.literal(1)]).optional(),
	syncPending: z.union([z.literal(0), z.literal(1)]).optional()
});

const FullBackupCardExampleSchema = z.object({
	jpRuby: z.string().max(2000),
	viText: z.string().max(2000),
	nuanceHintVi: z.string().max(1000).optional()
});

const FullBackupConfusableHintSchema = z.object({
	targetId: z.string().max(256).optional(),
	headword: z.string().max(200),
	reading: z.string().max(200).optional(),
	sinoVi: z.string().max(200).optional(),
	meaningVi: z.string().max(1000),
	distinctionTipVi: z.string().max(1000)
});

const FullBackupCardFsrsSchema = z.object({
	id: z.string().min(1).max(128),
	userId: z.string().max(128).nullable().optional(),
	targetType: z.enum(['vocab', 'kanji', 'grammar']),
	targetId: z.string().min(1).max(256),
	headword: z.string().min(1).max(200),
	reading: z.string().max(200),
	meaningVi: z.string().min(1).max(1000),
	sinoVi: z.string().max(200).optional(),
	jlptLevel: z.string().max(16).nullable().default(null),
	exampleRuby: z.string().max(2000).optional(),
	exampleVi: z.string().max(2000).optional(),
	examplesPool: z.array(FullBackupCardExampleSchema).max(30).optional(),
	phoneticClusterId: z.string().max(128).optional(),
	grammarAxis: z.string().max(128).optional(),
	folderIds: z.array(z.string().min(1).max(128)).min(1).max(50),
	tags: z.array(z.string().max(64)).max(50).default([]),

	// Strict FSRS-5 DSR boundary validation
	dueAt: z.string().datetime({ offset: true }),
	stability: z.number().finite().min(0).max(36_500),
	difficulty: z.number().finite().min(0).max(10),
	elapsedDays: z.number().finite().min(0).max(36_500).default(0),
	scheduledDays: z.number().finite().min(0).max(36_500).default(0),
	learningSteps: z.number().int().min(0).max(100).default(0),
	reps: z.number().int().min(0).max(100_000),
	lapses: z.number().int().min(0).max(100_000),
	state: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
	lastReviewAt: z.string().datetime({ offset: true }).nullable().default(null),
	pendingFreezeOffsetMs: z
		.number()
		.finite()
		.min(0)
		.max(365 * 86_400_000)
		.optional(),

	// Multi-modal & Cross-pillar extensions
	lastModality: z
		.enum([
			'mcq_smart',
			'flashcard_jp_vi',
			'flashcard_vi_jp',
			'cloze_context',
			'audio_dictation',
			'kanji_copybook',
			'ai_roleplay'
		])
		.nullable()
		.default(null),
	lastExampleSentenceIndex: z.number().int().min(0).default(0),
	kanjiWriteMasteryScore: z.number().finite().min(0).max(100).default(0),
	aiUsageVerifiedCount: z.number().int().min(0).default(0),

	// Leech Clinic & Error Tracking
	totalWrongCount: z.number().int().min(0).default(0),
	isLeech: z.boolean().default(false),
	leechNum: z.union([z.literal(0), z.literal(1)]).optional(),
	leechFlaggedAt: z.string().datetime({ offset: true }).nullable().default(null),
	leechResolvedCount: z.number().int().min(0).default(0),
	confusedWithIds: z.array(z.string().max(256)).max(100).default([]),
	confusableHint: FullBackupConfusableHintSchema.optional(),
	personalMnemonicVi: z.string().max(1000).nullable().default(null),
	isSuspended: z.boolean().default(false),
	suspendedNum: z.union([z.literal(0), z.literal(1)]).optional(),

	// Sync metadata
	createdAt: z.string().datetime({ offset: true }).optional(),
	updatedAt: z.string().datetime({ offset: true }).optional(),
	syncedAt: z.string().datetime({ offset: true }).nullable().optional(),
	deletedAt: z.string().datetime({ offset: true }).nullable().optional(),
	version: z.number().int().min(1).optional(),
	activeNum: z.union([z.literal(0), z.literal(1)]).optional(),
	syncPending: z.union([z.literal(0), z.literal(1)]).optional()
});

const FullBackupNoteSchema = z.object({
	id: z.string().min(1).max(256).optional(),
	userId: z.string().max(128).nullable().optional(),
	targetType: z.string().min(1).max(64),
	targetId: z.string().min(1).max(256),
	content: z.string().min(1).max(1000),
	createdAt: z.string().datetime({ offset: true }).optional(),
	updatedAt: z.string().datetime({ offset: true }).optional(),
	syncedAt: z.string().datetime({ offset: true }).nullable().optional(),
	deletedAt: z.string().datetime({ offset: true }).nullable().optional(),
	version: z.number().int().min(1).optional(),
	activeNum: z.union([z.literal(0), z.literal(1)]).optional(),
	syncPending: z.union([z.literal(0), z.literal(1)]).optional()
});

const FullStudyBackupPayloadSchema = z.object({
	format: z.literal('duro-study-backup-v1'),
	exportedAt: z.string().optional(),
	folders: z.array(FullBackupFolderSchema).max(500).default([]),
	cards: z.array(FullBackupCardFsrsSchema).max(MAX_BYOD_ROWS).default([]),
	notes: z.array(FullBackupNoteSchema).max(MAX_BYOD_ROWS).optional()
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
		if (KANJI_CHAR_RE.test(ch)) {
			const sv = KNOWN_SINO_VIET_MAP[ch];
			if (!sv) return undefined;
			parts.push(sv);
		}
	}
	return parts.length > 0 ? parts.join(' ') : undefined;
}

function detectDelimiter(sampleText: string): ',' | '\t' | ';' {
	const cleaned = sampleText.replace(/^\uFEFF/, '');
	const firstLine =
		cleaned.split(/\r?\n/).find((l) => {
			const trimmed = l.trim();
			return trimmed.length > 0 && !trimmed.startsWith('#');
		}) ?? '';

	let tabCount = 0;
	let commaCount = 0;
	let semiCount = 0;
	let inQuotes = false;

	for (let i = 0; i < firstLine.length; i++) {
		const ch = firstLine[i]!;
		if (ch === '"') {
			if (inQuotes && firstLine[i + 1] === '"') {
				i++;
			} else {
				inQuotes = !inQuotes;
			}
		} else if (!inQuotes) {
			if (ch === '\t') tabCount++;
			else if (ch === ',') commaCount++;
			else if (ch === ';') semiCount++;
		}
	}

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

		if (ch === '"' && currentCell.length === 0) {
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

function makeByodUuid(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return crypto.randomUUID();
	}
	return `duro-byod-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function deduplicateTargetId(baseTargetId: string, seenCounts: Map<string, number>): string {
	const count = seenCounts.get(baseTargetId) ?? 0;
	seenCounts.set(baseTargetId, count + 1);
	return count === 0 ? baseTargetId : `${baseTargetId}__${count + 1}`;
}

function containsJapaneseChars(s: string): boolean {
	return /[\u3040-\u30ff]/.test(s) || KANJI_CHAR_RE.test(s);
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
	if ([...headword].length === 1 && KANJI_CHAR_RE.test(headword)) return 'kanji';
	return 'vocab';
}

/**
 * Parse and auto-detect columns from CSV / TSV text (with or without headers).
 */
export function parseByodCsvText(
	rawCsv: string,
	options: { maxBytes?: number } = {}
): ColumnDetectionReport {
	assertByteBudget(rawCsv, options.maxBytes ?? MAX_BYOD_FILE_BYTES);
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
			skippedCount: 0,
			truncatedCount: 0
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
	if (meaningViCol === -1) {
		// Never alias meaningViCol to headwordCol on 1-column CSV
		meaningViCol =
			firstRow.length > 1 && firstRow.length - 1 !== headwordCol
				? firstRow.length - 1
				: headwordCol + 1;
	}

	const parsed: ParsedByodRow[] = [];
	const seenTargetIds = new Map<string, number>();
	let skippedCount = 0;
	let truncatedCount = 0;

	for (const row of dataRows) {
		const headword = (row[headwordCol] ?? '').trim();
		const meaningVi = (row[meaningViCol] ?? '').trim();
		if (!headword || !meaningVi) {
			skippedCount++;
			continue;
		}
		if (parsed.length >= MAX_BYOD_ROWS) {
			truncatedCount++;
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

		const exampleRuby =
			exampleJpCol !== null ? (row[exampleJpCol] ?? '').trim() || undefined : undefined;
		const exampleVi =
			exampleViCol !== null ? (row[exampleViCol] ?? '').trim() || undefined : undefined;
		const tags =
			tagsCol !== null && row[tagsCol]
				? row[tagsCol]!
						.split(/[,;|]/)
						.map((t) => t.trim())
						.filter(Boolean)
				: undefined;

		const baseTargetId =
			targetType === 'kanji'
				? headword
				: `byod_${targetType}_${headword}_${reading || 'item'}`.replace(/\s+/g, '_');

		parsed.push({
			targetType,
			targetId: deduplicateTargetId(baseTargetId, seenTargetIds),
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
		skippedCount,
		truncatedCount
	};
}

/**
 * Parse BYOD JSON payload (either an array of card items or a `{ cards: [...] }` backup object).
 */
export function parseByodJsonText(
	rawJson: string,
	options: { maxBytes?: number } = {}
): ParsedByodRow[] {
	assertByteBudget(rawJson, options.maxBytes ?? MAX_BYOD_FILE_BYTES);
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
	const seenTargetIds = new Map<string, number>();

	for (const item of rawArray) {
		if (results.length >= MAX_BYOD_ROWS) break;
		const res = ByodJsonItemSchema.safeParse(item);
		if (!res.success) continue;
		const d = res.data;
		const headword = (d.headword ?? d.word ?? d.kanji ?? d.term ?? '').trim();
		const meaningVi = (d.meaningVi ?? d.meaning ?? d.nghia ?? '').trim();
		if (!headword || !meaningVi) continue;

		const reading = (d.reading ?? d.kana ?? d.furigana ?? '').trim();
		const sinoVi =
			(d.sinoVi ?? d.hanViet ?? d.sinoVietnamese)?.trim() || autoEnrichSinoViet(headword);
		const targetType = inferItemType(headword, d.targetType ?? d.type);
		const baseTargetId =
			d.targetId ??
			d.id ??
			(targetType === 'kanji' ? headword : `byod_${targetType}_${headword}`.replace(/\s+/g, '_'));

		results.push({
			targetType,
			targetId: deduplicateTargetId(baseTargetId, seenTargetIds),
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
 * Import parsed BYOD rows into Dexie SrsCards attached to `folderId` within a single atomic RW transaction.
 */
export async function commitByodImport(
	rows: ParsedByodRow[],
	folderId = SYSTEM_DEFAULT_FOLDER_ID
): Promise<{ importedCount: number; cardIds: string[] }> {
	if (!hasIndexedDb() || rows.length === 0) {
		return { importedCount: 0, cardIds: [] };
	}
	if (rows.length > MAX_BYOD_ROWS) {
		throw new Error(
			`Vượt quá giới hạn tối đa ${MAX_BYOD_ROWS.toLocaleString('vi-VN')} dòng cho một lần nhập.`
		);
	}

	const now = new Date();
	const nowIso = now.toISOString();
	const targetFolder = folderId || SYSTEM_DEFAULT_FOLDER_ID;
	const cardIds: string[] = [];

	await duroDb.transaction('rw', [duroDb.srsCards, duroDb.studyFolders], async () => {
		const defaultFolder = await duroDb.studyFolders.get(SYSTEM_DEFAULT_FOLDER_ID);
		if (!defaultFolder) {
			await duroDb.studyFolders.put({
				id: SYSTEM_DEFAULT_FOLDER_ID,
				userId: null,
				name: 'Sổ tay Cốt lõi N5–N3',
				parentFolderId: null,
				parentFolderKey: '',
				icon: 'BookMarked',
				colorTag: 'honey',
				tags: ['Cốt lõi'],
				isSystemDefault: true,
				sortOrder: 1,
				createdAt: nowIso,
				updatedAt: nowIso,
				syncedAt: null,
				deletedAt: null,
				version: 1,
				activeNum: 1,
				syncPending: 1
			});
		}

		const existingAll = await duroDb.srsCards.toArray();
		const byCompositeKey = new Map<string, SrsCard>();
		for (const c of existingAll) {
			byCompositeKey.set(`${c.targetType}:${c.targetId}`, c);
		}

		const fsrsInit = createInitialFsrsFields(now);
		const cardsToUpsert = new Map<string, SrsCard>();

		for (const row of rows) {
			const compositeKey = `${row.targetType}:${row.targetId}`;
			const existing = byCompositeKey.get(compositeKey);

			if (existing) {
				const mergedFolders = Array.from(new Set([...existing.folderIds, targetFolder]));
				const mergedTags = row.tags
					? Array.from(new Set([...existing.tags, ...row.tags]))
					: existing.tags;

				const updatedCard: SrsCard = {
					...existing,
					headword: row.headword || existing.headword,
					reading: row.reading || existing.reading,
					meaningVi: row.meaningVi || existing.meaningVi,
					sinoVi: row.sinoVi ?? existing.sinoVi,
					jlptLevel: row.jlptLevel ?? existing.jlptLevel,
					exampleRuby: row.exampleRuby ?? existing.exampleRuby,
					exampleVi: row.exampleVi ?? existing.exampleVi,
					folderIds: mergedFolders,
					tags: mergedTags,
					deletedAt: null,
					activeNum: 1,
					isSuspended: false,
					suspendedNum: 0,
					updatedAt: nowIso,
					syncedAt: null,
					syncPending: 1,
					version: existing.version + 1
				};

				byCompositeKey.set(compositeKey, updatedCard);
				cardsToUpsert.set(updatedCard.id, updatedCard);
				cardIds.push(updatedCard.id);
			} else {
				const cardId = makeByodUuid();
				const newCard: SrsCard = {
					id: cardId,
					userId: null,
					createdAt: nowIso,
					updatedAt: nowIso,
					syncedAt: null,
					deletedAt: null,
					version: 1,
					activeNum: 1,
					syncPending: 1,
					targetType: row.targetType,
					targetId: row.targetId,
					headword: row.headword,
					reading: row.reading,
					meaningVi: row.meaningVi,
					sinoVi: row.sinoVi,
					jlptLevel: row.jlptLevel ?? null,
					exampleRuby: row.exampleRuby,
					exampleVi: row.exampleVi,
					folderIds: [targetFolder],
					tags: row.tags ?? (row.jlptLevel ? [row.jlptLevel] : []),
					...fsrsInit,
					pendingFreezeOffsetMs: 0,
					lastModality: null,
					lastExampleSentenceIndex: 0,
					kanjiWriteMasteryScore: 0,
					aiUsageVerifiedCount: 0,
					totalWrongCount: 0,
					isLeech: false,
					leechNum: 0,
					leechFlaggedAt: null,
					leechResolvedCount: 0,
					confusedWithIds: [],
					personalMnemonicVi: null,
					isSuspended: false,
					suspendedNum: 0
				};

				byCompositeKey.set(compositeKey, newCard);
				cardsToUpsert.set(newCard.id, newCard);
				cardIds.push(cardId);
			}
		}

		if (cardsToUpsert.size > 0) {
			await duroDb.srsCards.bulkPut(Array.from(cardsToUpsert.values()));
		}
	});

	return { importedCount: cardIds.length, cardIds };
}

export function escapeCsvField(val: string | undefined | null): string {
	let s = val ?? '';
	// Neutralize Excel / Sheets CSV Formula Injection (=, +, -, @, optionally preceded by tab/CR)
	if (/^[\t\r]*[=+\-@]/.test(s)) {
		s = `'${s}`;
	}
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
	notes?: ItemPersonalNote[];
}

export async function exportStudyBackupJson(folderId?: string): Promise<string> {
	const [allFolders, allCards, allNotes] = await Promise.all([
		duroDb.studyFolders.toArray(),
		duroDb.srsCards.toArray(),
		duroDb.itemNotes.toArray()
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

	const exportedCardKeys = new Set(activeCards.map((c) => `${c.targetType}:${c.targetId}`));
	const activeNotes = allNotes.filter(
		(n) => !n.deletedAt && (!folderId || exportedCardKeys.has(`${n.targetType}:${n.targetId}`))
	);

	const payload: DuroJsonBackupPayload = {
		format: 'duro-study-backup-v1',
		exportedAt: new Date().toISOString(),
		folders: activeFolders,
		cards: activeCards,
		notes: activeNotes
	};

	return JSON.stringify(payload, null, 2);
}

/**
 * Lightweight pre-inspection helper for UI preview when a `duro-study-backup-v1` JSON is loaded.
 */
export function detectFullStudyBackupMeta(rawText: string): {
	isFullBackup: boolean;
	folderCount: number;
	cardCount: number;
} {
	const trimmed = rawText.replace(/^\uFEFF/, '').trim();
	if (!trimmed.startsWith('{')) {
		return { isFullBackup: false, folderCount: 0, cardCount: 0 };
	}
	try {
		const parsed: unknown = JSON.parse(trimmed);
		if (
			typeof parsed === 'object' &&
			parsed !== null &&
			(parsed as { format?: unknown }).format === 'duro-study-backup-v1'
		) {
			const folders = Array.isArray((parsed as { folders?: unknown }).folders)
				? (parsed as { folders: unknown[] }).folders.length
				: 0;
			const cards = Array.isArray((parsed as { cards?: unknown }).cards)
				? (parsed as { cards: unknown[] }).cards.length
				: 0;
			return { isFullBackup: true, folderCount: folders, cardCount: cards };
		}
	} catch {
		// Fall through when JSON is incomplete or CSV text
	}
	return { isFullBackup: false, folderCount: 0, cardCount: 0 };
}

/**
 * Atomically restores a `duro-study-backup-v1` JSON payload preserving 100% of:
 * - 2-tier personal notebook tree (`studyFolders`), sanitized via cycle-safe hierarchy guard
 * - All FSRS-5 DSR parameters (`stability`, `difficulty`, `reps`, `lapses`, `state`, `dueAt`, `lastReviewAt`, etc.)
 * - Personal mnemonics & standalone notes (`itemNotes` + `personalMnemonicVi`)
 * Re-stamps `userId` to the active workspace owner and marks `syncedAt: null, syncPending: 1, updatedAt: nowIso`
 * so restored records sync cleanly to Cloud.
 * Returns `null` if the JSON is not a `duro-study-backup-v1` archive, or throws a `ZodError` if FSRS bounds are invalid.
 */
export async function restoreFullStudyBackupJson(
	rawJson: string,
	options: { maxBytes?: number } = {}
): Promise<{
	restoredFolders: number;
	restoredCards: number;
	restoredNotes: number;
} | null> {
	assertByteBudget(rawJson, options.maxBytes ?? MAX_BYOD_FILE_BYTES);
	const parsedRaw: unknown = JSON.parse(rawJson.replace(/^\uFEFF/, ''));
	if (
		typeof parsedRaw !== 'object' ||
		parsedRaw === null ||
		(parsedRaw as { format?: unknown }).format !== 'duro-study-backup-v1'
	) {
		return null;
	}

	const validated = FullStudyBackupPayloadSchema.parse(parsedRaw);
	if (!hasIndexedDb()) {
		return {
			restoredFolders: validated.folders.length,
			restoredCards: validated.cards.length,
			restoredNotes: validated.notes?.length ?? 0
		};
	}

	const nowIso = new Date().toISOString();

	// Deduplicate folders by id and sanitize cycle-safe 2-tier hierarchy
	const folderById = new Map<string, StudyFolder>();
	for (const f of validated.folders) {
		folderById.set(f.id, {
			id: f.id,
			userId: null,
			name: f.name,
			description: f.description,
			parentFolderId: f.parentFolderId ?? null,
			parentFolderKey: f.parentFolderId ?? '',
			icon: f.icon,
			colorTag: f.colorTag,
			tags: f.tags,
			isSystemDefault: f.isSystemDefault,
			sortOrder: f.sortOrder,
			createdAt: f.createdAt ?? nowIso,
			updatedAt: nowIso,
			syncedAt: null,
			deletedAt: null,
			version: (f.version ?? 1) + 1,
			activeNum: 1,
			syncPending: 1,
			isDemoSeed: false
		});
	}
	const normalizedFolders = sanitizeTwoTierFolderHierarchy(Array.from(folderById.values()));

	// Build merged personal notes deduplicated by BOTH id AND `${targetType}:${targetId}`
	const notesByCompositeKey = new Map<string, ItemPersonalNote>();
	const noteIdOwner = new Map<string, string>();
	for (const n of validated.notes ?? []) {
		const trimmed = n.content.trim();
		if (!trimmed) continue;
		const key = `${n.targetType}:${n.targetId}`;
		let noteId = n.id ?? `note:${n.targetType}:${n.targetId}`;
		const existingKeyForId = noteIdOwner.get(noteId);
		if (existingKeyForId && existingKeyForId !== key) {
			noteId = `note:${n.targetType}:${n.targetId}:${makeByodUuid().slice(0, 8)}`;
		}
		noteIdOwner.set(noteId, key);
		notesByCompositeKey.set(key, {
			id: noteId,
			userId: null,
			targetType: n.targetType,
			targetId: n.targetId,
			content: trimmed.slice(0, 1000),
			createdAt: n.createdAt ?? nowIso,
			updatedAt: nowIso,
			syncedAt: null,
			deletedAt: null,
			version: (n.version ?? 1) + 1,
			activeNum: 1,
			syncPending: 1,
			isDemoSeed: false
		});
	}

	// Deduplicate incoming cards by BOTH id AND unique index `[targetType+targetId]` while preserving 100% FSRS fields
	const cardsByCompositeKey = new Map<string, SrsCard>();
	const cardIdOwner = new Map<string, string>();
	for (const c of validated.cards) {
		const compositeKey = `${c.targetType}:${c.targetId}`;
		const linkedNote = notesByCompositeKey.get(compositeKey);
		const resolvedMnemonic =
			c.personalMnemonicVi && c.personalMnemonicVi.trim().length > 0
				? c.personalMnemonicVi.slice(0, 1000)
				: (linkedNote?.content ?? null);

		if (resolvedMnemonic && !linkedNote) {
			const generatedNoteId = `note:${c.targetType}:${c.targetId}`;
			noteIdOwner.set(generatedNoteId, compositeKey);
			notesByCompositeKey.set(compositeKey, {
				id: generatedNoteId,
				userId: null,
				targetType: c.targetType,
				targetId: c.targetId,
				content: resolvedMnemonic,
				createdAt: c.createdAt ?? nowIso,
				updatedAt: nowIso,
				syncedAt: null,
				deletedAt: null,
				version: 1,
				activeNum: 1,
				syncPending: 1,
				isDemoSeed: false
			});
		}

		let cardId = c.id;
		const existingKeyForId = cardIdOwner.get(cardId);
		if (existingKeyForId && existingKeyForId !== compositeKey) {
			cardId = makeByodUuid();
		}
		cardIdOwner.set(cardId, compositeKey);

		cardsByCompositeKey.set(compositeKey, {
			id: cardId,
			userId: null,
			targetType: c.targetType,
			targetId: c.targetId,
			headword: c.headword,
			reading: c.reading,
			meaningVi: c.meaningVi,
			sinoVi: c.sinoVi,
			jlptLevel: c.jlptLevel,
			exampleRuby: c.exampleRuby,
			exampleVi: c.exampleVi,
			examplesPool: c.examplesPool,
			phoneticClusterId: c.phoneticClusterId,
			grammarAxis: c.grammarAxis,
			folderIds: c.folderIds,
			tags: c.tags,
			dueAt: c.dueAt,
			stability: c.stability,
			difficulty: c.difficulty,
			elapsedDays: c.elapsedDays,
			scheduledDays: c.scheduledDays,
			learningSteps: c.learningSteps,
			reps: c.reps,
			lapses: c.lapses,
			state: c.state as FsrsCardStateNum,
			lastReviewAt: c.lastReviewAt,
			pendingFreezeOffsetMs: c.pendingFreezeOffsetMs ?? 0,
			lastModality: c.lastModality,
			lastExampleSentenceIndex: c.lastExampleSentenceIndex,
			kanjiWriteMasteryScore: c.kanjiWriteMasteryScore,
			aiUsageVerifiedCount: c.aiUsageVerifiedCount,
			totalWrongCount: c.totalWrongCount,
			isLeech: c.isLeech,
			leechNum: c.isLeech ? 1 : 0,
			leechFlaggedAt: c.leechFlaggedAt,
			leechResolvedCount: c.leechResolvedCount,
			confusedWithIds: c.confusedWithIds,
			confusableHint: c.confusableHint,
			personalMnemonicVi: resolvedMnemonic,
			isSuspended: c.isSuspended,
			suspendedNum: c.isSuspended ? 1 : 0,
			createdAt: c.createdAt ?? nowIso,
			updatedAt: nowIso,
			syncedAt: null,
			deletedAt: null,
			version: (c.version ?? 1) + 1,
			activeNum: 1,
			syncPending: 1,
			isDemoSeed: false
		});
	}

	let restoredFoldersCount = normalizedFolders.length;
	let restoredCardsCount = cardsByCompositeKey.size;
	let restoredNotesCount = notesByCompositeKey.size;

	await duroDb.transaction(
		'rw',
		[duroDb.userSettings, duroDb.studyFolders, duroDb.srsCards, duroDb.itemNotes],
		async () => {
			const settingsRow = await duroDb.userSettings.get('default');
			const activeUserId = settingsRow?.userId ?? null;

			const finalFolders = normalizedFolders.map((f) => ({ ...f, userId: activeUserId }));
			const finalCards = Array.from(cardsByCompositeKey.values()).map((c) => ({
				...c,
				userId: activeUserId
			}));
			const finalNotes = Array.from(notesByCompositeKey.values()).map((n) => ({
				...n,
				userId: activeUserId
			}));

			if (finalFolders.length > 0) {
				await duroDb.studyFolders.bulkPut(finalFolders);
			}

			if (finalCards.length > 0) {
				const existingCards = await duroDb.srsCards.toArray();
				const incomingById = new Map(finalCards.map((c) => [c.id, c]));
				const staleIdsToDelete: string[] = [];
				for (const ex of existingCards) {
					const exKey = `${ex.targetType}:${ex.targetId}`;
					const incomingByKey = cardsByCompositeKey.get(exKey);
					const incomingSameId = incomingById.get(ex.id);
					if (incomingByKey && incomingByKey.id !== ex.id) {
						staleIdsToDelete.push(ex.id);
					} else if (
						incomingSameId &&
						`${incomingSameId.targetType}:${incomingSameId.targetId}` !== exKey
					) {
						staleIdsToDelete.push(ex.id);
					}
				}
				if (staleIdsToDelete.length > 0) {
					await duroDb.srsCards.bulkDelete(Array.from(new Set(staleIdsToDelete)));
				}
				await duroDb.srsCards.bulkPut(finalCards);
			}

			if (finalNotes.length > 0) {
				const existingNotes = await duroDb.itemNotes.toArray();
				const incomingById = new Map(finalNotes.map((n) => [n.id, n]));
				const staleNoteIdsToDelete: string[] = [];
				for (const exNote of existingNotes) {
					const exKey = `${exNote.targetType}:${exNote.targetId}`;
					const incomingNote = notesByCompositeKey.get(exKey);
					const incomingSameId = incomingById.get(exNote.id);
					if (incomingNote && incomingNote.id !== exNote.id) {
						staleNoteIdsToDelete.push(exNote.id);
					} else if (
						incomingSameId &&
						`${incomingSameId.targetType}:${incomingSameId.targetId}` !== exKey
					) {
						staleNoteIdsToDelete.push(exNote.id);
					}
				}
				if (staleNoteIdsToDelete.length > 0) {
					await duroDb.itemNotes.bulkDelete(Array.from(new Set(staleNoteIdsToDelete)));
				}
				await duroDb.itemNotes.bulkPut(finalNotes);
			}

			restoredFoldersCount = finalFolders.length;
			restoredCardsCount = finalCards.length;
			restoredNotesCount = finalNotes.length;
		}
	);

	return {
		restoredFolders: restoredFoldersCount,
		restoredCards: restoredCardsCount,
		restoredNotes: restoredNotesCount
	};
}
