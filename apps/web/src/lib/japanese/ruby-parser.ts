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

export interface ParseRubyOptions {
	verifiedMap?: ReadonlyMap<string, string>;
	/** Set `true` only when parsing an actively streaming prefix so static `[...]` brackets stay 100% intact */
	streaming?: boolean;
}

interface UnwrappedEmphasis {
	text: string;
	kind: 'plain' | 'strong' | 'em';
	bold?: boolean;
}

function unwrapMarkdownEmphasis(raw: string): UnwrappedEmphasis {
	if (raw.length >= 6 && raw.startsWith('***') && raw.endsWith('***')) {
		return { text: raw.slice(3, -3), kind: 'em', bold: true };
	}
	if (raw.length >= 4 && raw.startsWith('**') && raw.endsWith('**')) {
		return { text: raw.slice(2, -2), kind: 'strong' };
	}
	if (
		raw.length >= 2 &&
		raw.startsWith('*') &&
		raw.endsWith('*') &&
		!raw.startsWith('**') &&
		!raw.endsWith('**')
	) {
		return { text: raw.slice(1, -1), kind: 'em' };
	}
	return { text: raw, kind: 'plain' };
}

/**
 * Linear O(n) Finite-State Scanner for Duro's `[漢字]{ふりがな}` notation.
 *
 * Security & UX guarantees:
 * - Zero RegExp backtracking (strictly linear O(n) single-pass pointer progression).
 * - Pure text output (`RubySegment[]` with `{ t, f? }`), 100% XSS-safe without `{@html}`.
 * - When `streaming === false` (default): preserves 100% of non-ruby brackets (`**[N3・文法]**`,
 *   `` `map[漢字]` ``, `[A. せいで]`, `[0, 1)`).
 * - When `streaming === true`: resilient at mid-token chunk boundaries (`"これは["`, `"これは[勉"`,
 *   `"これは[勉強]"`, `"これは[勉強]{べん"`).
 */
export function parseRubyNotation(
	input: string,
	verifiedMap?: ReadonlyMap<string, string>,
	streaming = false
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

	const pushPlainText = (text: string) => {
		if (!text) return;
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
			if (streaming) {
				// Stream truncated mid-base: e.g. "これは[" or "これは[勉" or "これは[**勉"
				flushPlainRange(plainStart, i);
				const partialBase = input
					.slice(i + 1)
					.replace(/^\*{1,3}/, '')
					.replace(/\*{1,3}$/, '');
				if (partialBase.length > 0) {
					segments.push({ t: partialBase });
				}
				return segments;
			}
			flushPlainRange(plainStart, len);
			return segments;
		}

		const stopChar = input.charCodeAt(j);
		if (stopChar !== 93 /* ']' */) {
			// Encountered another '[' or '\n' before ']' -> treat '[' at i as literal text
			i = j;
			continue;
		}

		const closeBracket = j;
		const rawBase = input.slice(i + 1, closeBracket);
		const base = unwrapMarkdownEmphasis(rawBase).text;

		// Check if followed by '{' -> `[base]{furigana}`
		if (closeBracket + 1 < len && input.charCodeAt(closeBracket + 1) === 123 /* '{' */) {
			let k = closeBracket + 2;
			while (k < len) {
				const ch = input.charCodeAt(k);
				if (ch === 125 /* '}' */ || ch === 10 /* '\n' */ || ch === 91 /* '[' */) {
					break;
				}
				k++;
			}

			if (k === len) {
				if (streaming) {
					// Stream truncated mid-furigana: e.g. "これは[勉強]{" or "これは[勉強]{べん"
					flushPlainRange(plainStart, i);
					if (base.length > 0) {
						segments.push({ t: base });
					}
					return segments;
				}
				flushPlainRange(plainStart, len);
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
						pushPlainText(base);
					}
				}
				i = k + 1;
				plainStart = i;
				continue;
			}

			// Newline or '[' inside `{...`: treat as literal text up to stop character
			i = k;
			continue;
		}

		// Stream paused right at `]` at the very end of string: e.g. "これは[勉強]"
		if (streaming && closeBracket === len - 1 && base.length > 0 && hasJapaneseChar(base)) {
			flushPlainRange(plainStart, i);
			segments.push({ t: base });
			return segments;
		}

		// Normal bracketed text such as "[1] ", "[N3・文法]", "`map[漢字]`", "[A. せいで]" -> keep literal
		i = closeBracket + 1;
	}

	flushPlainRange(plainStart, len);
	return segments;
}

/** Streaming convenience wrapper matching architecture spec naming (`streaming = true` by default) */
export function parseStreamingRuby(
	input: string,
	verifiedMap?: ReadonlyMap<string, string>,
	streaming = true
): RubySegment[] {
	return parseRubyNotation(input, verifiedMap, streaming);
}

/**
 * Strips `[漢字]{ふりがな}` markup AND Markdown formatting (`###`, `***`, `**`, `` ` ``, list bullets)
 * down to clean surface text so Web Speech API (`ja-JP`) reads sentences naturally.
 */
export function stripRubyToPlain(input: string): string {
	if (!input) return '';

	const mdCleaned = input
		.replace(/^\s*(?:---+|\*\*\*+)\s*$/gm, '')
		.replace(/^\s*#{1,6}\s+/gm, '')
		.replace(/^\s*(?:[-*•]|→)\s+/gm, '')
		.replace(/^\s*\d{1,3}\.\s+/gm, '')
		.replace(/\[\*\*\*([^\]*]+)\*\*\*\]/g, '[$1]')
		.replace(/\[\*\*([^\]*]+)\*\*\]/g, '[$1]')
		.replace(/\[\*([^\]*]+)\*\]/g, '[$1]')
		.replace(/\*\*\*([^*]+)\*\*\*/g, '$1')
		.replace(/\*\*([^*]+)\*\*/g, '$1')
		.replace(/`([^`]+)`/g, '$1')
		.replace(
			/(^|[\s(—–\-:「『【"'/])\*([^*\s][^*]*?[^*\s]|[^*\s])\*(?=$|[\s).,;:!?\]}—–\-「」『』【】"'/、。！？）］｝])/gm,
			'$1$2'
		);

	const segments = parseRubyNotation(mdCleaned, undefined, true);
	let plain = '';
	for (let i = 0; i < segments.length; i++) {
		plain += segments[i]!.t;
	}
	return plain;
}

export type MarkdownInlineKind = 'plain' | 'strong' | 'code' | 'em';

export interface MarkdownInlineSpan {
	kind: MarkdownInlineKind;
	/** True when `code` or `em` is nested inside `**...**` or `***...***` */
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

function isItalicCloseBoundary(s: string, idx: number): boolean {
	const next = s[idx + 1];
	if (next === undefined) return true;
	return /[\s).,;:!?\]}—–\-「」『』【】"'/、。！？）］｝]/.test(next);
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
			if (prev !== '*' && prev !== ' ' && prev !== '\t' && isItalicCloseBoundary(s, k)) {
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
export function detectMarkdownMode(
	input: string,
	streaming = false
): 'none' | 'inline' | 'block' {
	if (!input) return 'none';

	const hasNewline = input.indexOf('\n') !== -1;
	const lines = hasNewline ? input.split(/\r?\n/) : [input];

	for (let i = 0; i < lines.length; i++) {
		const trimmedLeft = lines[i]!.trimStart();
		if (!trimmedLeft) continue;
		const trimmed = trimmedLeft.trimEnd();
		const isStreamingLastLine = streaming && i === lines.length - 1;
		if (trimmed === '---' || (trimmed === '***' && hasNewline && !isStreamingLastLine)) {
			return 'block';
		}
		if (countHeadingHashes(trimmedLeft) > 0) return 'block';
		if (isBulletLine(trimmedLeft)) return 'block';
		if (matchOrderedPrefixLen(trimmedLeft) > 0) return 'block';
	}

	const hasTrailingStreamStar =
		streaming && input.endsWith('*') && isItalicOpenBoundary(input, input.length - 1);

	const hasInline =
		input.indexOf('**') !== -1 ||
		input.indexOf('`') !== -1 ||
		hasSingleStarItalic(input) ||
		hasTrailingStreamStar;

	if (!hasInline) return 'none';
	return hasNewline ? 'block' : 'inline';
}

interface RawInlinePiece {
	kind: MarkdownInlineKind;
	bold?: boolean;
	text: string;
	/** True when this piece reaches the unclosed end of `segment` during streaming */
	touchesUnclosedEof?: boolean;
}

function findClosingDoubleStar(segment: string, from: number): number {
	const pos = segment.indexOf('**', from);
	if (pos === -1) return -1;
	// If 3 consecutive stars appear (e.g. `**bold *em***`), let the first `*` close `em` and last two `**` close `bold`
	if (segment[pos + 2] === '*' && segment[pos + 3] !== '*') {
		return pos + 1;
	}
	return pos;
}

function scanInlinePieces(
	segment: string,
	inBold: boolean,
	streaming: boolean,
	out: RawInlinePiece[]
): void {
	const len = segment.length;
	let i = 0;
	let plainStart = 0;

	const flushText = (start: number, end: number, touchesUnclosedEof = false) => {
		if (end <= start) return;
		const slice = segment.slice(start, end);
		const kind: MarkdownInlineKind = inBold ? 'strong' : 'plain';
		const prev = out[out.length - 1];
		if (prev && prev.kind === kind && !prev.bold) {
			prev.text += slice;
			prev.touchesUnclosedEof = touchesUnclosedEof;
		} else {
			out.push({ kind, text: slice, touchesUnclosedEof });
		}
	};

	while (i < len) {
		const ch = segment[i];

		// 0. Bracketed emphasis ruby: `[**勉強**]{べんきょう}` or `[***重要***]{じゅうよう}` or `[*大切*]{たいせつ}`
		if (!inBold && ch === '[' && segment[i + 1] === '*') {
			let j = i + 1;
			while (j < len) {
				const code = segment.charCodeAt(j);
				if (code === 93 /* ']' */ || code === 91 /* '[' */ || code === 10 /* '\n' */) {
					break;
				}
				j++;
			}

			if (j === len && streaming) {
				flushText(plainStart, i, false);
				let stars = 1;
				if (segment[i + 2] === '*') stars = segment[i + 3] === '*' ? 3 : 2;
				const partialInner = segment.slice(i + 1 + stars).replace(/\*{1,3}$/, '');
				if (partialInner.length > 0) {
					out.push({
						kind: stars === 2 ? 'strong' : 'em',
						bold: stars === 3 ? true : undefined,
						text: partialInner,
						touchesUnclosedEof: true
					});
				}
				return;
			}

			if (j < len && segment.charCodeAt(j) === 93 /* ']' */) {
				const rawInside = segment.slice(i + 1, j);
				const unwrapped = unwrapMarkdownEmphasis(rawInside);
				if (unwrapped.kind !== 'plain' && unwrapped.text.length > 0) {
					if (j + 1 < len && segment.charCodeAt(j + 1) === 123 /* '{' */) {
						let k = j + 2;
						while (k < len) {
							const c = segment.charCodeAt(k);
							if (c === 125 /* '}' */ || c === 10 /* '\n' */ || c === 91 /* '[' */) {
								break;
							}
							k++;
						}
						if (k < len && segment.charCodeAt(k) === 125 /* '}' */) {
							flushText(plainStart, i, false);
							const furiPart = segment.slice(j + 1, k + 1);
							out.push({
								kind: unwrapped.kind,
								bold: unwrapped.bold,
								text: `[${unwrapped.text}]${furiPart}`,
								touchesUnclosedEof: false
							});
							i = k + 1;
							plainStart = i;
							continue;
						}
						if (k === len && streaming) {
							flushText(plainStart, i, false);
							const partialFuri = segment.slice(j + 1);
							out.push({
								kind: unwrapped.kind,
								bold: unwrapped.bold,
								text: `[${unwrapped.text}]${partialFuri}`,
								touchesUnclosedEof: true
							});
							return;
						}
					} else if (streaming && j === len - 1 && hasJapaneseChar(unwrapped.text)) {
						flushText(plainStart, i, false);
						out.push({
							kind: unwrapped.kind,
							bold: unwrapped.bold,
							text: `[${unwrapped.text}]`,
							touchesUnclosedEof: true
						});
						return;
					}
				}
			}
		}

		// 1. Inline code: `...` (also streaming-safe if unclosed at EOL)
		if (ch === '`') {
			flushText(plainStart, i, false);
			const closeTick = segment.indexOf('`', i + 1);
			if (closeTick === -1) {
				const codeBody = segment.slice(i + 1);
				if (codeBody.length > 0) {
					out.push({
						kind: 'code',
						bold: inBold || undefined,
						text: codeBody,
						touchesUnclosedEof: streaming
					});
				}
				return;
			}
			const codeBody = segment.slice(i + 1, closeTick);
			if (codeBody.length > 0) {
				out.push({
					kind: 'code',
					bold: inBold || undefined,
					text: codeBody,
					touchesUnclosedEof: false
				});
			}
			i = closeTick + 1;
			plainStart = i;
			continue;
		}

		// 2. Bold + Italic: ***...*** (also streaming-safe if unclosed at EOL)
		if (!inBold && ch === '*' && segment[i + 1] === '*' && segment[i + 2] === '*') {
			flushText(plainStart, i, false);
			const closeTriple = segment.indexOf('***', i + 3);
			if (closeTriple === -1) {
				const inner = segment.slice(i + 3).replace(/\*{1,2}$/, '');
				if (inner.length > 0) {
					out.push({
						kind: 'em',
						bold: true,
						text: inner,
						touchesUnclosedEof: streaming
					});
				}
				return;
			}
			const inner = segment.slice(i + 3, closeTriple);
			if (inner.length > 0) {
				out.push({
					kind: 'em',
					bold: true,
					text: inner,
					touchesUnclosedEof: false
				});
			}
			i = closeTriple + 3;
			plainStart = i;
			continue;
		}

		// 3. Bold: **...** (also streaming-safe if unclosed at EOL)
		if (!inBold && ch === '*' && segment[i + 1] === '*') {
			flushText(plainStart, i, false);
			const closeBold = findClosingDoubleStar(segment, i + 2);
			if (closeBold === -1) {
				let inner = segment.slice(i + 2);
				if (inner.endsWith('*')) {
					inner = inner.slice(0, -1);
				}
				if (inner.length > 0) {
					scanInlinePieces(inner, true, streaming, out);
				}
				return;
			}
			const inner = segment.slice(i + 2, closeBold);
			if (inner.length > 0) {
				scanInlinePieces(inner, true, false, out);
			}
			i = closeBold + 2;
			plainStart = i;
			continue;
		}

		// 4. Single-asterisk italic: *...* (guarded by both open & close boundaries to preserve `2*3`)
		if (ch === '*' && segment[i + 1] !== '*') {
			if (streaming && i === len - 1 && isItalicOpenBoundary(segment, i)) {
				flushText(plainStart, i, false);
				return;
			}
			const next = segment[i + 1];
			if (next && next !== ' ' && next !== '\t' && isItalicOpenBoundary(segment, i)) {
				const closeStar = findClosingSingleStar(segment, i + 2);
				if (closeStar !== -1) {
					flushText(plainStart, i, false);
					const emBody = segment.slice(i + 1, closeStar);
					if (emBody.length > 0) {
						out.push({
							kind: 'em',
							bold: inBold || undefined,
							text: emBody,
							touchesUnclosedEof: false
						});
					}
					i = closeStar + 1;
					plainStart = i;
					continue;
				}
			}
		}

		i++;
	}

	flushText(plainStart, len, streaming);
}

/**
 * Tokenizes a single line into XSS-safe inline Markdown spans (`plain`, `strong`, `code`, `em`),
 * parsing `[漢字]{ふりがな}` ruby notation inside every span.
 */
export function parseInlineMarkdownRuby(
	line: string,
	verifiedMap?: ReadonlyMap<string, string>,
	streaming = false
): MarkdownInlineSpan[] {
	if (!line) return [];
	const pieces: RawInlinePiece[] = [];
	scanInlinePieces(line, false, streaming, pieces);

	const spans: MarkdownInlineSpan[] = [];
	for (let i = 0; i < pieces.length; i++) {
		const piece = pieces[i]!;
		const pieceIsStreaming =
			streaming && i === pieces.length - 1 && Boolean(piece.touchesUnclosedEof);
		const segments = parseRubyNotation(piece.text, verifiedMap, pieceIsStreaming);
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
	verifiedMap?: ReadonlyMap<string, string>,
	streaming = false
): MarkdownRubyBlock[] {
	if (!input) return [];

	const rawLines = input.split(/\r?\n/);
	const hasMultipleLines = rawLines.length > 1;
	const blocks: MarkdownRubyBlock[] = [];

	for (let idx = 0; idx < rawLines.length; idx++) {
		const rawLine = rawLines[idx]!;
		const isLastLine = idx === rawLines.length - 1;
		const lineStreaming = streaming && isLastLine;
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

		if (trimmed === '---' || (trimmed === '***' && hasMultipleLines && !lineStreaming)) {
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
					spans: parseInlineMarkdownRuby(headingBody, verifiedMap, lineStreaming)
				});
			}
			continue;
		}

		if (isBulletLine(trimmedLeft)) {
			const bulletBody = trimmedLeft.slice(2).trim();
			blocks.push({
				kind: 'bullet',
				indented: indentCols >= 2,
				spans:
					bulletBody.length > 0
						? parseInlineMarkdownRuby(bulletBody, verifiedMap, lineStreaming)
						: []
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
				spans:
					orderBody.length > 0
						? parseInlineMarkdownRuby(orderBody, verifiedMap, lineStreaming)
						: []
			});
			continue;
		}

		if (indentCols >= 1 && trimmedLeft.startsWith('→')) {
			blocks.push({
				kind: 'subline',
				indented: true,
				spans: parseInlineMarkdownRuby(trimmed, verifiedMap, lineStreaming)
			});
			continue;
		}

		blocks.push({
			kind: 'paragraph',
			indented: indentCols >= 2,
			spans: parseInlineMarkdownRuby(trimmed, verifiedMap, lineStreaming)
		});
	}

	while (blocks.length > 0 && blocks[blocks.length - 1]!.kind === 'spacer') {
		blocks.pop();
	}

	return blocks;
}
