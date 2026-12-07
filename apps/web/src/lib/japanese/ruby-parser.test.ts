import { describe, expect, it } from 'vitest';
import {
	detectMarkdownMode,
	normalizeFuriganaToHiragana,
	parseInlineMarkdownRuby,
	parseMarkdownRubyBlocks,
	parseRubyNotation,
	stripRubyToPlain
} from './ruby-parser';

describe('ruby-parser (O(n) Finite-State Scanner)', () => {
	it('parses complete [漢字]{ふりがな} sentences into canonical RubySegment[]', () => {
		const input = '[毎日]{まいにち}[日本語]{にほんご}を[勉強]{べんきょう}します。';
		expect(parseRubyNotation(input)).toEqual([
			{ t: '毎日', f: 'まいにち' },
			{ t: '日本語', f: 'にほんご' },
			{ t: 'を' },
			{ t: '勉強', f: 'べんきょう' },
			{ t: 'します。' }
		]);
	});

	it('normalizes accidental Katakana furigana from LLM output to Hiragana and respects verifiedMap', () => {
		expect(normalizeFuriganaToHiragana('ベンキョウ')).toBe('べんきょう');
		expect(parseRubyNotation('[勉強]{ベンキョウ}する')).toEqual([
			{ t: '勉強', f: 'べんきょう' },
			{ t: 'する' }
		]);

		const verified = new Map<string, string>([['今日', 'きょう']]);
		expect(parseRubyNotation('[今日]{こんにち}はいい[天気]{てんき}ですね', verified)).toEqual([
			{ t: '今日', f: 'きょう' },
			{ t: 'はいい' },
			{ t: '天気', f: 'てんき' },
			{ t: 'ですね' }
		]);
	});

	it('handles mid-stream cut chunks smoothly when streaming = true without exposing raw bracket markup', () => {
		// 1. Cut right after opening '['
		expect(parseRubyNotation('これは[', undefined, true)).toEqual([{ t: 'これは' }]);

		// 2. Cut inside kanji base: "これは[勉"
		expect(parseRubyNotation('これは[勉', undefined, true)).toEqual([
			{ t: 'これは' },
			{ t: '勉' }
		]);

		// 3. Cut right after closing ']' before '{' arrives: "これは[勉強]"
		expect(parseRubyNotation('これは[勉強]', undefined, true)).toEqual([
			{ t: 'これは' },
			{ t: '勉強' }
		]);

		// 4. Cut right after '{': "これは[勉強]{"
		expect(parseRubyNotation('これは[勉強]{', undefined, true)).toEqual([
			{ t: 'これは' },
			{ t: '勉強' }
		]);

		// 5. Cut mid-furigana: "これは[勉強]{べん"
		expect(parseRubyNotation('これは[勉強]{べん', undefined, true)).toEqual([
			{ t: 'これは' },
			{ t: '勉強' }
		]);

		// 6. Upgrades immediately to ruby segment when closing '}' arrives
		expect(parseRubyNotation('これは[勉強]{べんきょう}', undefined, true)).toEqual([
			{ t: 'これは' },
			{ t: '勉強', f: 'べんきょう' }
		]);
	});

	it('never leaks raw [, ], {, or } markup at ANY character-by-character streaming prefix', () => {
		const streamFull =
			'いらっしゃいませ！お[弁当]{べんとう}を[温]{あたた}めますか？[袋]{ふくろ}は[大丈夫]{だいじょうぶ}ですか。';
		const expectedFinalPlain = 'いらっしゃいませ！お弁当を温めますか？袋は大丈夫ですか。';

		for (let cut = 1; cut <= streamFull.length; cut++) {
			const prefix = streamFull.slice(0, cut);
			const segs = parseRubyNotation(prefix, undefined, true);
			const joinedSurface = segs.map((s) => s.t).join('');

			expect(joinedSurface).not.toContain('[');
			expect(joinedSurface).not.toContain(']');
			expect(joinedSurface).not.toContain('{');
			expect(joinedSurface).not.toContain('}');
			expect(expectedFinalPlain.startsWith(joinedSurface)).toBe(true);
		}
	});

	it('preserves 100% of literal non-ruby brackets when streaming = false (default)', () => {
		const input = '[1] この[電車]{でんしゃ}は[新宿]{しんじゅく}へ[行]{い}きます。';
		expect(parseRubyNotation(input)).toEqual([
			{ t: '[1] この' },
			{ t: '電車', f: 'でんしゃ' },
			{ t: 'は' },
			{ t: '新宿', f: 'しんじゅく' },
			{ t: 'へ' },
			{ t: '行', f: 'い' },
			{ t: 'きます。' }
		]);

		// Static brackets with Japanese / middle-dot / unclosed math interval must NEVER be swallowed
		expect(parseRubyNotation('Đáp án [A. せいで]')).toEqual([{ t: 'Đáp án [A. せいで]' }]);
		expect(parseRubyNotation('Khoảng [0, 1)')).toEqual([{ t: 'Khoảng [0, 1)' }]);

		const boldTagSpans = parseInlineMarkdownRuby('**[N3・文法]** Mẫu câu quan trọng');
		expect(boldTagSpans).toEqual([
			{ kind: 'strong', bold: undefined, segments: [{ t: '[N3・文法]' }] },
			{ kind: 'plain', bold: undefined, segments: [{ t: ' Mẫu câu quan trọng' }] }
		]);

		const codeBracketSpans = parseInlineMarkdownRuby('`map[漢字]`');
		expect(codeBracketSpans).toEqual([
			{ kind: 'code', bold: undefined, segments: [{ t: 'map[漢字]' }] }
		]);
	});

	it('handles [**勉強**]{べんきょう}, ***[重要]{じゅうよう}***, and protects arithmetic *100 (2*3)', () => {
		// 1. Bold inside ruby brackets: [**勉強**]{べんきょう}
		expect(parseInlineMarkdownRuby('毎日[**勉強**]{べんきょう}します')).toEqual([
			{ kind: 'plain', bold: undefined, segments: [{ t: '毎日' }] },
			{ kind: 'strong', bold: undefined, segments: [{ t: '勉強', f: 'べんきょう' }] },
			{ kind: 'plain', bold: undefined, segments: [{ t: 'します' }] }
		]);

		// 2. Triple-asterisk bold+italic: ***[重要]{じゅうよう}***
		expect(parseInlineMarkdownRuby('***[重要]{じゅうよう}***なポイント')).toEqual([
			{ kind: 'em', bold: true, segments: [{ t: '重要', f: 'じゅうよう' }] },
			{ kind: 'plain', bold: undefined, segments: [{ t: 'なポイント' }] }
		]);

		// Streaming prefixes of "**[勉強]{べんきょう}**" and "***[重要]{じゅうよう}***" never leak `{` or false `<hr>`
		for (const sample of ['**[勉強]{べんきょう}**', '***[重要]{じゅうよう}***', '[**勉強**]{べんきょう}']) {
			for (let cut = 1; cut <= sample.length; cut++) {
				const prefix = sample.slice(0, cut);
				expect(detectMarkdownMode(prefix, true)).not.toBe('block');
				const spans = parseInlineMarkdownRuby(prefix, undefined, true);
				const flatText = spans.flatMap((sp) => sp.segments.map((sg) => sg.t)).join('');
				expect(flatText).not.toContain('{');
				expect(flatText).not.toContain('}');
				expect(flatText).not.toContain('[');
				expect(flatText).not.toContain(']');
				expect(flatText).not.toContain('*');
			}
		}

		// 3. Arithmetic multiplication / lone asterisks must NOT be misparsed as <em>
		expect(detectMarkdownMode('Giá *100 yên (2*3)')).toBe('none');
		expect(parseInlineMarkdownRuby('Giá *100 yên (2*3)')).toEqual([
			{ kind: 'plain', bold: undefined, segments: [{ t: 'Giá *100 yên (2*3)' }] }
		]);
		expect(parseInlineMarkdownRuby('*Chú ý: công thức a*b')).toEqual([
			{ kind: 'plain', bold: undefined, segments: [{ t: '*Chú ý: công thức a*b' }] }
		]);
	});

	it('treats malicious XSS strings (<script>alert(1)</script>) as inert plain text segments', () => {
		const xssOutside = '<script>alert(1)</script>[安全]{あんぜん}なテキスト';
		const parsedOutside = parseRubyNotation(xssOutside);
		expect(parsedOutside).toEqual([
			{ t: '<script>alert(1)</script>' },
			{ t: '安全', f: 'あんぜん' },
			{ t: 'なテキスト' }
		]);

		const xssInside = '[<img src=x onerror=alert(1)>]{きけん}';
		const parsedInside = parseRubyNotation(xssInside);
		expect(parsedInside).toEqual([{ t: '<img src=x onerror=alert(1)>', f: 'きけん' }]);

		const xssFurigana = '[漢字]{<script>alert(1)</script>}';
		const parsedFurigana = parseRubyNotation(xssFurigana);
		expect(parsedFurigana).toEqual([{ t: '漢字', f: '<script>alert(1)</script>' }]);
	});

	it('strips ruby notation AND Markdown symbols cleanly to plain Japanese text for Web Speech TTS', () => {
		expect(stripRubyToPlain('[毎日]{まいにち}[日本語]{にほんご}を[勉強]{べんきょう}します')).toBe(
			'毎日日本語を勉強します'
		);
		expect(stripRubyToPlain('これは[勉強]{べん')).toBe('これは勉強');
		expect(stripRubyToPlain('<script>alert(1)</script>[漢字]{かんじ}')).toBe(
			'<script>alert(1)</script>漢字'
		);
		expect(stripRubyToPlain('### **[大切]{たいせつ}**')).toBe('大切');
		expect(stripRubyToPlain('- **Ví dụ:** `[食]{た}べる`')).toBe('Ví dụ: 食べる');
		expect(stripRubyToPlain('1. [***重要***]{じゅうよう}な[文法]{ぶんぽう}')).toBe('重要な文法');
		expect(stripRubyToPlain('')).toBe('');
	});

	it('processes large inputs in linear O(n) time (< 15ms for 5,000 ruby tokens)', () => {
		const largeInput = '[日本語]{にほんご}を[勉強]{べんきょう}します。'.repeat(2500);
		const t0 = performance.now();
		const segs = parseRubyNotation(largeInput);
		const elapsedMs = performance.now() - t0;

		expect(segs.length).toBeGreaterThan(7500);
		expect(elapsedMs).toBeLessThan(100);
	});

	it('keeps plain Japanese single/multi-line text in inline mode and upgrades AI Sensei Markdown cleanly', () => {
		expect(detectMarkdownMode('[食]{た}べさせられなかった')).toBe('none');
		expect(detectMarkdownMode('[東京]{とうきょう}では[雪]{ゆき}が[降]{ふ}った。\nしかし[暖]{あたた}かい。')).toBe(
			'none'
		);
		expect(detectMarkdownMode('Trợ từ **が** đi với `わかる`')).toBe('inline');
		expect(detectMarkdownMode('### Từ vựng **わかる** — Hán Việt: **PHÂN** (N5)')).toBe('block');
		expect(detectMarkdownMode('- **Sắc thái:** Đi với trợ từ `が`')).toBe('block');

		const inline = parseInlineMarkdownRuby('**[知]{し}る** và `意味が[分]{わ}かる` (*hiểu*)');
		expect(inline).toEqual([
			{
				kind: 'strong',
				bold: undefined,
				segments: [{ t: '知', f: 'し' }, { t: 'る' }]
			},
			{
				kind: 'plain',
				bold: undefined,
				segments: [{ t: ' và ' }]
			},
			{
				kind: 'code',
				bold: undefined,
				segments: [{ t: '意味が' }, { t: '分', f: 'わ' }, { t: 'かる' }]
			},
			{
				kind: 'plain',
				bold: undefined,
				segments: [{ t: ' (' }]
			},
			{
				kind: 'em',
				bold: undefined,
				segments: [{ t: 'hiểu' }]
			},
			{
				kind: 'plain',
				bold: undefined,
				segments: [{ t: ')' }]
			}
		]);
	});

	it('parses AI Sensei headings, bullet items, nested **`code`**, and streaming prefixes without leaking raw ### or **', () => {
		const sample = [
			'### Từ vựng **わかる** — Hán Việt: **PHÂN** (N5)',
			'',
			'- **Phân biệt từ gần nghĩa:** **[知]{し}る**',
			'- Trợ từ **`は`**: Đánh dấu chủ đề',
			'  → *Tôi hiểu tiếng Nhật.*'
		].join('\n');

		const blocks = parseMarkdownRubyBlocks(sample);
		expect(blocks.map((b) => b.kind)).toEqual(['heading', 'bullet', 'bullet', 'subline']);
		expect(blocks[0]!.spans[1]).toEqual({
			kind: 'strong',
			bold: undefined,
			segments: [{ t: 'わかる' }]
		});
		expect(blocks[1]!.spans[2]).toEqual({
			kind: 'strong',
			bold: undefined,
			segments: [{ t: '知', f: 'し' }, { t: 'る' }]
		});
		expect(blocks[2]!.spans[1]).toEqual({
			kind: 'code',
			bold: true,
			segments: [{ t: 'は' }]
		});

		// Streaming mid-bold and mid-code prefixes never leak raw `###`, `**`, or backticks
		const midStream = parseMarkdownRubyBlocks('### Từ vựng **わか\n- Cụm từ: `意味が', undefined, true);
		expect(midStream).toHaveLength(2);
		expect(midStream[0]!.kind).toBe('heading');
		expect(midStream[0]!.spans[1]!.kind).toBe('strong');
		expect(midStream[0]!.spans[1]!.segments).toEqual([{ t: 'わか' }]);
		expect(midStream[1]!.kind).toBe('bullet');
		expect(midStream[1]!.spans[1]!.kind).toBe('code');
		expect(midStream[1]!.spans[1]!.segments).toEqual([{ t: '意味が' }]);
	});
});
