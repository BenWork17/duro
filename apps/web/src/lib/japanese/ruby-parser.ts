import type { RubySegment } from '$types/contracts';

export type { RubySegment };

/**
 * Checks whether a string contains any Japanese CJK / Hiragana / Katakana character.
 * Used to distinguish an in-flight streaming ruby base at EOF (e.g. "これは[勉強]")
 * from literal ASCII annotations like "[1]" or "[A]".
 */
function hasJapaneseChar(s: string): boolean {
	for (let i = 0; i < s.length; i++) {
		const c = s.charCodeAt(i);
		if (
			(c >= 0x3040 && c <= 0x30ff) || // Hiragana & Katakana
			(c >= 0x3400 && c <= 0x4dbf) || // CJK Extension A
			(c >= 0x4e00 && c <= 0x9fff) || // CJK Unified Ideographs
			c === 0x3005 || // 々
			c === 0x3006 || // 〆
			(c >= 0xff66 && c <= 0xff9f) // Half-width Katakana
		) {
			return true;
		}
	}
	return false;
}

/**
 * Converts Katakana codepoints (U+30A1..U+30F6) to Hiragana (U+3041..U+3096) in O(k) time.
 * Ensures LLM furigana slip-ups like [勉強]{ベンキョウ} normalize cleanly to べんきょう.
 */
export function normalizeFuriganaToHiragana(input: string): string {
	let out = '';
	for (let i = 0; i < input.length; i++) {
		const code = input.charCodeAt(i);
		if (code >= 0x30a1 && code <= 0x30f6) {
			out += String.fromCharCode(code - 0x60);
		} else {
			out += input[i];
		}
	}
	return out;
}

/**
 * Linear O(n) Finite-State Scanner for Duro's `[漢字]{ふりがな}` notation.
 *
 * Security & UX guarantees:
 * - Zero RegExp backtracking (strictly linear O(n) single-pass pointer progression).
 * - Pure text output (`RubySegment[]` with `{ t, f? }`), 100% XSS-safe without `{@html}`.
 * - Streaming-resilient at chunk boundaries:
 *   * `"これは["`           -> `[{ t: "これは" }]`
 *   * `"これは[勉"`         -> `[{ t: "これは" }, { t: "勉" }]`
 *   * `"これは[勉強]"`      -> `[{ t: "これは" }, { t: "勉強" }]`
 *   * `"これは[勉強]{べん"` -> `[{ t: "これは" }, { t: "勉強" }]`
 *   * `"これは[勉強]{べんきょう}"` -> `[{ t: "これは" }, { t: "勉強", f: "べんきょう" }]`
 */
export function parseRubyNotation(
	input: string,
	verifiedMap?: ReadonlyMap<string, string>
): RubySegment[] {
	if (!input) return [];

	const segments: RubySegment[] = [];
	const len = input.length;
	let i = 0;
	let plainStart = 0;

	const flushPlainRange = (start: number, end: number) => {
		if (end <= start) return;
		const text = input.slice(start, end);
		const prev = segments[segments.length - 1];
		if (prev && prev.f === undefined) {
			prev.t += text;
		} else {
			segments.push({ t: text });
		}
	};

	while (i < len) {
		if (input.charCodeAt(i) !== 91 /* '[' */) {
			i++;
			continue;
		}

		// Scan forward for closing ']', stopping early on nested '[' or newline '\n'
		let j = i + 1;
		while (j < len) {
			const ch = input.charCodeAt(j);
			if (ch === 93 /* ']' */ || ch === 91 /* '[' */ || ch === 10 /* '\n' */) {
				break;
			}
			j++;
		}

		if (j === len) {
			// Stream truncated mid-base: e.g. "これは[" or "これは[勉"
			flushPlainRange(plainStart, i);
			const partialBase = input.slice(i + 1);
			if (partialBase.length > 0) {
				segments.push({ t: partialBase });
			}
			return segments;
		}

		const stopChar = input.charCodeAt(j);
		if (stopChar !== 93 /* ']' */) {
			// Encountered another '[' or '\n' before ']' -> treat '[' at i as literal text
			i = j;
			continue;
		}

		const closeBracket = j;
		const base = input.slice(i + 1, closeBracket);

		// Check if followed by '{' -> `[base]{furigana}`
		if (closeBracket + 1 < len && input.charCodeAt(closeBracket + 1) === 123 /* '{' */) {
			let k = closeBracket + 2;
			while (k < len) {
				const ch = input.charCodeAt(k);
				if (ch === 125 /* '}' */ || ch === 10 /* '\n' */) {
					break;
				}
				k++;
			}

			if (k === len) {
				// Stream truncated mid-furigana: e.g. "これは[勉強]{" or "これは[勉強]{べん"
				flushPlainRange(plainStart, i);
				if (base.length > 0) {
					segments.push({ t: base });
				}
				return segments;
			}

			if (input.charCodeAt(k) === 125 /* '}' */) {
				flushPlainRange(plainStart, i);
				const rawReading = input.slice(closeBracket + 2, k).trim();
				if (base.length > 0) {
					if (rawReading.length > 0) {
						const normalized =
							verifiedMap?.get(base) ?? normalizeFuriganaToHiragana(rawReading);
						segments.push({ t: base, f: normalized });
					} else {
						flushPlainRange(i + 1, closeBracket);
					}
				}
				i = k + 1;
				plainStart = i;
				continue;
			}

			// Newline inside `{...`: treat as literal text up to newline
			i = k;
			continue;
		}

		// Stream paused right at `]` at the very end of string: e.g. "これは[勉強]"
		if (closeBracket === len - 1 && base.length > 0 && hasJapaneseChar(base)) {
			flushPlainRange(plainStart, i);
			segments.push({ t: base });
			return segments;
		}

		// Normal bracketed text such as "[1] " or "[Ghi chú]" -> keep literal
		i = closeBracket + 1;
	}

	flushPlainRange(plainStart, len);
	return segments;
}

/** Alias matching architecture spec naming */
export const parseStreamingRuby = parseRubyNotation;

/**
 * Strips `[漢字]{ふりがな}` markup down to clean Japanese surface text (`漢字`)
 * so Web Speech API (`ja-JP`) reads sentences naturally without repeating Furigana.
 */
export function stripRubyToPlain(input: string): string {
	if (!input) return '';
	const segments = parseRubyNotation(input);
	let plain = '';
	for (let i = 0; i < segments.length; i++) {
		plain += segments[i].t;
	}
	return plain;
}

export type MarkdownInlineKind = 'plain' | 'strong' | 'code' | 'em';

export interface MarkdownInlineSpan {
	kind: MarkdownInlineKind;
	/** True when `code` or `em` is nested inside `**...**` */
	bold?: boolean;
	segments: RubySegment[];
}

export type MarkdownRubyBlockKind =
	| 'heading'
	| 'bullet'
	| 'ordered'
	| 'subline'
	| 'paragraph'
	| 'divider'
	| 'spacer';

export interface MarkdownRubyBlock {
	kind: MarkdownRubyBlockKind;
	headingLevel?: 1 | 2 | 3 | 4;
	orderLabel?: string;
	indented?: boolean;
	spans: MarkdownInlineSpan[];
}

function isItalicOpenBoundary(s: string, idx: number): boolean {
	if (idx === 0) return true;
	const prev = s[idx - 1] ?? '';
	return (
		prev === ' ' ||
		prev === '\t' ||
		prev === '(' ||
		prev === '—' ||
		prev === '–' ||
		prev === '-' ||
		prev === ':' ||
		prev === '「' ||
		prev === '『' ||
		prev === '【' ||
		prev === '"' ||
		prev === "'" ||
		prev === '/'
	);
}

function findClosingSingleStar(s: string, from: number): number {
	for (let k = from; k < s.length; k++) {
		const ch = s[k];
		if (ch === '`' || ch === '\n') {
			return -1;
		}
		if (ch === '*') {
			if (s[k + 1] === '*') {
				return -1;
			}
			const prev = s[k - 1] ?? '';
			if (prev !== '*' && prev !== ' ' && prev !== '\t') {
				return k;
			}
		}
	}
	return -1;
}

function hasSingleStarItalic(s: string): boolean {
	for (let i = 0; i < s.length; i++) {
		if (s[i] === '*' && s[i + 1] !== '*') {
			const next = s[i + 1];
			if (next && next !== ' ' && next !== '\t' && next !== '\n' && isItalicOpenBoundary(s, i)) {
				if (findClosingSingleStar(s, i + 2) !== -1) {
					return true;
				}
			}
		}
	}
	return false;
}

function countHeadingHashes(trimmedLeft: string): 0 | 1 | 2 | 3 | 4 {
	let hashes = 0;
	while (hashes < 4 && hashes < trimmedLeft.length && trimmedLeft[hashes] === '#') {
		hashes++;
	}
	if (hashes === 0) return 0;
	if (hashes < trimmedLeft.length && trimmedLeft[hashes] === '#') {
		return 0;
	}
	const after = trimmedLeft[hashes];
	if (after === undefined || after === ' ' || after === '\t') {
		return hashes as 1 | 2 | 3 | 4;
	}
	return 0;
}

function isBulletLine(trimmedLeft: string): boolean {
	const c0 = trimmedLeft[0];
	const c1 = trimmedLeft[1];
	return (c0 === '-' || c0 === '*' || c0 === '•') && (c1 === ' ' || c1 === '\t');
}

function matchOrderedPrefixLen(trimmedLeft: string): number {
	let d = 0;
	while (d < 3 && d < trimmedLeft.length) {
		const code = trimmedLeft.charCodeAt(d);
		if (code < 48 || code > 57) break;
		d++;
	}
	if (d > 0 && trimmedLeft[d] === '.' && (trimmedLeft[d + 1] === ' ' || trimmedLeft[d + 1] === '\t')) {
		return d;
	}
	return 0;
}

/**
 * Determines whether `input` should stay a pure inline `<span>` (`'none'`),
 * render inline Markdown tokens inside `<span>` (`'inline'`), or render
 * structured Markdown blocks (`'block'`).
 */
export function detectMarkdownMode(input: string): 'none' | 'inline' | 'block' {
	if (!input) return 'none';

	const hasNewline = input.indexOf('\n') !== -1;
	const lines = hasNewline ? input.split(/\r?\n/) : [input];

	for (let i = 0; i < lines.length; i++) {
		const trimmedLeft = lines[i]!.trimStart();
		if (!trimmedLeft) continue;
		const trimmed = trimmedLeft.trimEnd();
		if (trimmed === '---' || trimmed === '***') return 'block';
		if (countHeadingHashes(trimmedLeft) > 0) return 'block';
		if (isBulletLine(trimmedLeft)) return 'block';
		if (matchOrderedPrefixLen(trimmedLeft) > 0) return 'block';
	}

	const hasInline =
		input.indexOf('**') !== -1 || input.indexOf('`') !== -1 || hasSingleStarItalic(input);

	if (!hasInline) return 'none';
	return hasNewline ? 'block' : 'inline';
}

interface RawInlinePiece {
	kind: MarkdownInlineKind;
	bold?: boolean;
	text: string;
}

function scanInlinePieces(segment: string, inBold: boolean, out: RawInlinePiece[]): void {
	const len = segment.length;
	let i = 0;
	let plainStart = 0;

	const flushText = (start: number, end: number) => {
		if (end <= start) return;
		const slice = segment.slice(start, end);
		const kind: MarkdownInlineKind = inBold ? 'strong' : 'plain';
		const prev = out[out.length - 1];
		if (prev && prev.kind === kind && !prev.bold) {
			prev.text += slice;
		} else {
			out.push({ kind, text: slice });
		}
	};

	while (i < len) {
		const ch = segment[i];

		// 1. Inline code: `...` (also streaming-safe if unclosed at EOL)
		if (ch === '`') {
			flushText(plainStart, i);
			const closeTick = segment.indexOf('`', i + 1);
			if (closeTick === -1) {
				const codeBody = segment.slice(i + 1);
				if (codeBody.length > 0) {
					out.push({ kind: 'code', bold: inBold || undefined, text: codeBody });
				}
				return;
			}
			const codeBody = segment.slice(i + 1, closeTick);
			if (codeBody.length > 0) {
				out.push({ kind: 'code', bold: inBold || undefined, text: codeBody });
			}
			i = closeTick + 1;
			plainStart = i;
			continue;
		}

		// 2. Bold: **...** (also streaming-safe if unclosed at EOL)
		if (!inBold && ch === '*' && segment[i + 1] === '*') {
			flushText(plainStart, i);
			const closeBold = segment.indexOf('**', i + 2);
			if (closeBold === -1) {
				let inner = segment.slice(i + 2);
				if (inner.endsWith('*')) {
					inner = inner.slice(0, -1);
				}
				if (inner.length > 0) {
					scanInlinePieces(inner, true, out);
				}
				return;
			}
			const inner = segment.slice(i + 2, closeBold);
			if (inner.length > 0) {
				scanInlinePieces(inner, true, out);
			}
			i = closeBold + 2;
			plainStart = i;
			continue;
		}

		// 3. Single-asterisk italic: *...*
		if (ch === '*' && segment[i + 1] !== '*') {
			const next = segment[i + 1];
			if (next && next !== ' ' && next !== '\t' && isItalicOpenBoundary(segment, i)) {
				const closeStar = findClosingSingleStar(segment, i + 2);
				if (closeStar !== -1) {
					flushText(plainStart, i);
					const emBody = segment.slice(i + 1, closeStar);
					if (emBody.length > 0) {
						out.push({ kind: 'em', bold: inBold || undefined, text: emBody });
					}
					i = closeStar + 1;
					plainStart = i;
					continue;
				}
			}
		}

		i++;
	}

	flushText(plainStart, len);
}

/**
 * Tokenizes a single line into XSS-safe inline Markdown spans (`plain`, `strong`, `code`, `em`),
 * parsing `[漢字]{ふりがな}` ruby notation inside every span.
 */
export function parseInlineMarkdownRuby(
	line: string,
	verifiedMap?: ReadonlyMap<string, string>
): MarkdownInlineSpan[] {
	if (!line) return [];
	const pieces: RawInlinePiece[] = [];
	scanInlinePieces(line, false, pieces);

	const spans: MarkdownInlineSpan[] = [];
	for (let i = 0; i < pieces.length; i++) {
		const piece = pieces[i]!;
		const segments = parseRubyNotation(piece.text, verifiedMap);
		if (segments.length > 0) {
			spans.push({
				kind: piece.kind,
				bold: piece.bold,
				segments
			});
		}
	}
	return spans;
}

function measureLeadingIndent(rawLine: string): number {
	let cols = 0;
	for (let i = 0; i < rawLine.length; i++) {
		const c = rawLine[i];
		if (c === ' ') cols += 1;
		else if (c === '\t') cols += 2;
		else break;
	}
	return cols;
}

/**
 * Splits multi-line AI Sensei Markdown + `[漢字]{ふりがな}` text into structured blocks
 * (`heading`, `bullet`, `ordered`, `subline`, `paragraph`, `divider`, `spacer`)
 * for pure-Svelte `{#each}` rendering with zero `{@html}`.
 */
export function parseMarkdownRubyBlocks(
	input: string,
	verifiedMap?: ReadonlyMap<string, string>
): MarkdownRubyBlock[] {
	if (!input) return [];

	const rawLines = input.split(/\r?\n/);
	const blocks: MarkdownRubyBlock[] = [];

	for (let idx = 0; idx < rawLines.length; idx++) {
		const rawLine = rawLines[idx]!;
		const indentCols = measureLeadingIndent(rawLine);
		const trimmedLeft = rawLine.trimStart();
		const trimmed = trimmedLeft.trimEnd();

		if (trimmed.length === 0) {
			if (blocks.length > 0) {
				const prevKind = blocks[blocks.length - 1]!.kind;
				if (prevKind !== 'spacer' && prevKind !== 'heading' && prevKind !== 'divider') {
					blocks.push({ kind: 'spacer', spans: [] });
				}
			}
			continue;
		}

		if (trimmed === '---' || trimmed === '***') {
			blocks.push({ kind: 'divider', spans: [] });
			continue;
		}

		const hashes = countHeadingHashes(trimmedLeft);
		if (hashes !== 0) {
			const headingBody = trimmedLeft.slice(hashes).trim();
			if (headingBody.length > 0) {
				blocks.push({
					kind: 'heading',
					headingLevel: hashes,
					spans: parseInlineMarkdownRuby(headingBody, verifiedMap)
				});
			}
			continue;
		}

		if (isBulletLine(trimmedLeft)) {
			const bulletBody = trimmedLeft.slice(2).trim();
			blocks.push({
				kind: 'bullet',
				indented: indentCols >= 2,
				spans: bulletBody.length > 0 ? parseInlineMarkdownRuby(bulletBody, verifiedMap) : []
			});
			continue;
		}

		const orderDigits = matchOrderedPrefixLen(trimmedLeft);
		if (orderDigits > 0) {
			const orderLabel = trimmedLeft.slice(0, orderDigits);
			const orderBody = trimmedLeft.slice(orderDigits + 2).trim();
			blocks.push({
				kind: 'ordered',
				orderLabel,
				indented: indentCols >= 2,
				spans: orderBody.length > 0 ? parseInlineMarkdownRuby(orderBody, verifiedMap) : []
			});
			continue;
		}

		if (indentCols >= 1 && trimmedLeft.startsWith('→')) {
			blocks.push({
				kind: 'subline',
				indented: true,
				spans: parseInlineMarkdownRuby(trimmed, verifiedMap)
			});
			continue;
		}

		blocks.push({
			kind: 'paragraph',
			indented: indentCols >= 2,
			spans: parseInlineMarkdownRuby(trimmed, verifiedMap)
		});
	}

	while (blocks.length > 0 && blocks[blocks.length - 1]!.kind === 'spacer') {
		blocks.pop();
	}

	return blocks;
}
