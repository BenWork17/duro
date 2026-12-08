// Package nlp implements pure-Go Japanese morphological tokenization (Kagome v2
// IPADIC), Okurigana-aware Furigana alignment, Hepburn romanization, 15-form
// deterministic conjugation, and 4-layer BFS de-inflection.
package nlp

import (
	"strings"
	"unicode"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
)

// IsKanjiRune reports whether r is a CJK Unified Ideograph or Japanese kanji-like repeater/counter.
func IsKanjiRune(r rune) bool {
	return unicode.In(r, unicode.Han) || r == '々' || r == 'ヶ' || r == 'ヵ' || r == '〆'
}

// ContainsKanji reports whether s contains at least one Kanji character.
func ContainsKanji(s string) bool {
	for _, r := range s {
		if IsKanjiRune(r) {
			return true
		}
	}
	return false
}

// KatakanaToHiragana converts Katakana runes (U+30A1..U+30F6) to Hiragana (U+3041..U+3096) in O(N).
func KatakanaToHiragana(s string) string {
	if s == "" {
		return ""
	}
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range s {
		switch {
		case r >= 0x30A1 && r <= 0x30F6:
			b.WriteRune(r - 0x60)
		case r == 'ヽ':
			b.WriteRune('ゝ')
		case r == 'ヾ':
			b.WriteRune('ゞ')
		default:
			b.WriteRune(r)
		}
	}
	return b.String()
}

// HiraganaToKatakana converts Hiragana runes (U+3041..U+3096) to Katakana (U+30A1..U+30F6) in O(N).
func HiraganaToKatakana(s string) string {
	if s == "" {
		return ""
	}
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range s {
		switch {
		case r >= 0x3041 && r <= 0x3096:
			b.WriteRune(r + 0x60)
		case r == 'ゝ':
			b.WriteRune('ヽ')
		case r == 'ゞ':
			b.WriteRune('ヾ')
		default:
			b.WriteRune(r)
		}
	}
	return b.String()
}

var hepburnDigraphs = map[string]string{
	"きゃ": "kya", "きゅ": "kyu", "きょ": "kyo",
	"しゃ": "sha", "しゅ": "shu", "しょ": "sho",
	"ちゃ": "cha", "ちゅ": "chu", "ちょ": "cho",
	"にゃ": "nya", "にゅ": "nyu", "にょ": "nyo",
	"ひゃ": "hya", "ひゅ": "hyu", "ひょ": "hyo",
	"みゃ": "mya", "みゅ": "myu", "みょ": "myo",
	"りゃ": "rya", "りゅ": "ryu", "りょ": "ryo",
	"ぎゃ": "gya", "ぎゅ": "gyu", "ぎょ": "gyo",
	"じゃ": "ja", "じゅ": "ju", "じょ": "jo",
	"ぢゃ": "ja", "ぢゅ": "ju", "ぢょ": "jo",
	"びゃ": "bya", "びゅ": "byu", "びょ": "byo",
	"ぴゃ": "pya", "ぴゅ": "pyu", "ぴょ": "pyo",
	"ふぁ": "fa", "ふぃ": "fi", "ふぇ": "fe", "ふぉ": "fo",
	"てぃ": "ti", "でぃ": "di", "とぅ": "tu", "どぅ": "du",
	"うぃ": "wi", "うぇ": "we", "うぉ": "wo",
	"ゔぁ": "va", "ゔぃ": "vi", "ゔぇ": "ve", "ゔぉ": "vo",
	"しぇ": "she", "ちぇ": "che", "じぇ": "je",
}

var hepburnMonographs = map[rune]string{
	'あ': "a", 'い': "i", 'う': "u", 'え': "e", 'お': "o",
	'か': "ka", 'き': "ki", 'く': "ku", 'け': "ke", 'こ': "ko",
	'さ': "sa", 'し': "shi", 'す': "su", 'せ': "se", 'そ': "so",
	'た': "ta", 'ち': "chi", 'つ': "tsu", 'て': "te", 'と': "to",
	'な': "na", 'に': "ni", 'ぬ': "nu", 'ね': "ne", 'の': "no",
	'は': "ha", 'ひ': "hi", 'ふ': "fu", 'へ': "he", 'ほ': "ho",
	'ま': "ma", 'み': "mi", 'む': "mu", 'め': "me", 'も': "mo",
	'や': "ya", 'ゆ': "yu", 'よ': "yo",
	'ら': "ra", 'り': "ri", 'る': "ru", 'れ': "re", 'ろ': "ro",
	'わ': "wa", 'ゐ': "i", 'ゑ': "e", 'を': "o", 'ん': "n",
	'が': "ga", 'ぎ': "gi", 'ぐ': "gu", 'げ': "ge", 'ご': "go",
	'ざ': "za", 'じ': "ji", 'ず': "zu", 'ぜ': "ze", 'ぞ': "zo",
	'だ': "da", 'ぢ': "ji", 'づ': "zu", 'で': "de", 'ど': "do",
	'ば': "ba", 'び': "bi", 'ぶ': "bu", 'べ': "be", 'ぼ': "bo",
	'ぱ': "pa", 'ぴ': "pi", 'ぷ': "pu", 'ぺ': "pe", 'ぽ': "po",
	'ゔ': "vu",
	'ぁ': "a", 'ぃ': "i", 'ぅ': "u", 'ぇ': "e", 'ぉ': "o",
	'ゃ': "ya", 'ゅ': "yu", 'ょ': "yo", 'ゎ': "wa",
	'。': ".", '、': ",", '！': "!", '？': "?",
	'「': "\"", '」': "\"", '・': " ",
}

// HiraganaToHepburnRomaji converts Hiragana or Katakana text into clean Hepburn Romaji.
func HiraganaToHepburnRomaji(s string) string {
	if s == "" {
		return ""
	}
	hira := KatakanaToHiragana(s)
	runes := []rune(hira)
	n := len(runes)

	var b strings.Builder
	b.Grow(n * 2)

	var lastVowel byte
	sokuon := false

	peekRomaji := func(idx int) (string, int) {
		if idx+1 < n {
			pair := string(runes[idx : idx+2])
			if rom, ok := hepburnDigraphs[pair]; ok {
				return rom, 2
			}
		}
		if rom, ok := hepburnMonographs[runes[idx]]; ok {
			return rom, 1
		}
		return "", 0
	}

	for i := 0; i < n; {
		r := runes[i]
		if r == 'っ' {
			sokuon = true
			i++
			continue
		}
		if r == 'ー' {
			if lastVowel != 0 {
				b.WriteByte(lastVowel)
			}
			i++
			continue
		}
		if r == 'ん' {
			b.WriteByte('n')
			if i+1 < n {
				nextRom, _ := peekRomaji(i + 1)
				if len(nextRom) > 0 {
					c := nextRom[0]
					if c == 'a' || c == 'i' || c == 'u' || c == 'e' || c == 'o' || c == 'y' {
						b.WriteByte('\'')
					}
				}
			}
			lastVowel = 0
			sokuon = false
			i++
			continue
		}

		rom, step := peekRomaji(i)
		if step == 0 {
			b.WriteRune(r)
			lastVowel = 0
			sokuon = false
			i++
			continue
		}

		if sokuon && len(rom) > 0 {
			if strings.HasPrefix(rom, "ch") {
				b.WriteByte('t')
			} else if isASCIIAlpha(rom[0]) && !isASCIIVowel(rom[0]) {
				b.WriteByte(rom[0])
			}
			sokuon = false
		}

		b.WriteString(rom)
		lastVowel = trailingVowel(rom)
		i += step
	}
	return b.String()
}

func isASCIIAlpha(c byte) bool {
	return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')
}

func isASCIIVowel(c byte) bool {
	return c == 'a' || c == 'i' || c == 'u' || c == 'e' || c == 'o'
}

func trailingVowel(s string) byte {
	if len(s) == 0 {
		return 0
	}
	c := s[len(s)-1]
	if isASCIIVowel(c) {
		return c
	}
	return 0
}

// AlignOkuriganaRuby aligns a Japanese surface form against its Hiragana reading,
// separating leading/trailing/internal Okurigana so Furigana sits exclusively over Kanji spans.
//
// Examples:
//   - ("食べる", "たべる")       -> "[食]{た}べる"
//   - ("お祝い", "おいわい")     -> "お[祝]{いわ}い"
//   - ("申し込む", "もうしこむ") -> "[申]{もう}し[込]{こ}む"
//   - ("男の子", "おとこのこ")   -> "[男]{おとこ}の[子]{こ}"
func AlignOkuriganaRuby(surface, readingHira string) ([]contracts.RubySegment, string) {
	if surface == "" {
		return nil, ""
	}
	readingNorm := KatakanaToHiragana(readingHira)
	if !ContainsKanji(surface) || readingNorm == "" || KatakanaToHiragana(surface) == readingNorm {
		segs := []contracts.RubySegment{{Text: surface}}
		return segs, surface
	}

	surfRunes := []rune(surface)
	readRunes := []rune(readingNorm)

	segs := alignRunesRecursive(surfRunes, readRunes)
	merged := compactSegments(segs)
	return merged, FormatRubySegments(merged)
}

func alignRunesRecursive(surf, read []rune) []contracts.RubySegment {
	sLen := len(surf)
	rLen := len(read)
	if sLen == 0 {
		return nil
	}
	if !hasKanjiRune(surf) || rLen == 0 {
		return []contracts.RubySegment{{Text: string(surf)}}
	}

	// 1. Peel matching non-Kanji prefix
	pre := 0
	for pre < sLen && pre < rLen &&
		!IsKanjiRune(surf[pre]) &&
		kanaRuneMatchesReading(surf[pre], read[pre]) {
		pre++
	}

	// 2. Peel matching non-Kanji suffix
	suf := 0
	for sLen-1-suf >= pre && rLen-1-suf >= pre &&
		!IsKanjiRune(surf[sLen-1-suf]) &&
		kanaRuneMatchesReading(surf[sLen-1-suf], read[rLen-1-suf]) {
		suf++
	}

	var out []contracts.RubySegment
	if pre > 0 {
		out = append(out, contracts.RubySegment{Text: string(surf[:pre])})
	}

	midSurf := surf[pre : sLen-suf]
	midRead := read[pre : rLen-suf]

	if len(midSurf) > 0 {
		if !hasKanjiRune(midSurf) || len(midRead) == 0 {
			out = append(out, contracts.RubySegment{Text: string(midSurf)})
		} else if allKanjiRunes(midSurf) {
			out = append(out, contracts.RubySegment{
				Text:     string(midSurf),
				Furigana: string(midRead),
			})
		} else if splitSegs, ok := tryInternalKanaAnchor(midSurf, midRead); ok {
			out = append(out, splitSegs...)
		} else {
			out = append(out, contracts.RubySegment{
				Text:     string(midSurf),
				Furigana: string(midRead),
			})
		}
	}

	if suf > 0 {
		out = append(out, contracts.RubySegment{Text: string(surf[sLen-suf:])})
	}
	return out
}

func kanaRuneMatchesReading(surfRune, readHiraRune rune) bool {
	return runeToHira(surfRune) == readHiraRune || (surfRune == 'ー' && isHiraVowel(readHiraRune))
}

func kanaSliceMatchesReading(surfAnchor, readSlice []rune) bool {
	if len(surfAnchor) != len(readSlice) {
		return false
	}
	for i := range surfAnchor {
		if !kanaRuneMatchesReading(surfAnchor[i], readSlice[i]) {
			return false
		}
	}
	return true
}

func isHiraVowel(r rune) bool {
	return r == 'あ' || r == 'い' || r == 'う' || r == 'え' || r == 'お'
}

// tryInternalKanaAnchor splits mixed words such as "申し込" ("もうしこ"), "男の子" ("おとこのこ"),
// or "物の怪" ("もののけ") on their internal Kana anchor ("し", "の").
func tryInternalKanaAnchor(surf, read []rune) ([]contracts.RubySegment, bool) {
	// Leading block of Kanji
	kEnd := 0
	for kEnd < len(surf) && IsKanjiRune(surf[kEnd]) {
		kEnd++
	}
	if kEnd == 0 || kEnd >= len(surf) {
		return nil, false
	}

	// Internal Kana anchor
	aEnd := kEnd
	for aEnd < len(surf) && !IsKanjiRune(surf[aEnd]) {
		aEnd++
	}
	if aEnd == kEnd || aEnd >= len(surf) {
		return nil, false
	}

	anchorOrig := surf[kEnd:aEnd]
	restSurf := surf[aEnd:]
	minLeft := kEnd
	minRight := countKanjiRunes(restSurf)
	if minRight < 1 {
		minRight = 1
	}

	maxAnchorPos := len(read) - minRight - len(anchorOrig)
	if minLeft > maxAnchorPos {
		return nil, false
	}

	// Scan from right to left so 2-mora readings ending in the anchor kana
	// (e.g. 物[もの] + の + 怪[け]) are not greedily truncated to [物]{も}の[怪]{のけ}.
	var fallback []contracts.RubySegment
	restHasInternalKana := !allKanjiRunes(restSurf)
	for pos := maxAnchorPos; pos >= minLeft; pos-- {
		if kanaSliceMatchesReading(anchorOrig, read[pos:pos+len(anchorOrig)]) {
			leftRead := read[:pos]
			rightRead := read[pos+len(anchorOrig):]
			if len(leftRead) == 0 || len(rightRead) == 0 {
				continue
			}
			rightSegs := alignRunesRecursive(restSurf, rightRead)
			var res []contracts.RubySegment
			res = append(res, contracts.RubySegment{
				Text:     string(surf[:kEnd]),
				Furigana: string(leftRead),
			})
			res = append(res, contracts.RubySegment{
				Text: string(anchorOrig),
			})
			res = append(res, rightSegs...)

			if len(restSurf) == 1 && IsKanjiRune(restSurf[0]) && len(rightRead) <= 2 {
				return res, true
			}
			if restHasInternalKana && len(rightSegs) > 1 {
				return res, true
			}
			if len(fallback) == 0 {
				fallback = res
			}
		}
	}
	if len(fallback) > 0 {
		return fallback, true
	}
	return nil, false
}

func compactSegments(segs []contracts.RubySegment) []contracts.RubySegment {
	if len(segs) <= 1 {
		return segs
	}
	out := make([]contracts.RubySegment, 0, len(segs))
	for _, sg := range segs {
		if sg.Text == "" {
			continue
		}
		if sg.Furigana == "" && len(out) > 0 && out[len(out)-1].Furigana == "" {
			out[len(out)-1].Text += sg.Text
			continue
		}
		out = append(out, sg)
	}
	return out
}

// FormatRubySegments formats segments into Duro's XSS-safe [漢字]{ふりがな} notation.
func FormatRubySegments(segs []contracts.RubySegment) string {
	var b strings.Builder
	for _, sg := range segs {
		if sg.Furigana != "" {
			b.WriteByte('[')
			b.WriteString(sg.Text)
			b.WriteString("]{")
			b.WriteString(sg.Furigana)
			b.WriteByte('}')
		} else {
			b.WriteString(sg.Text)
		}
	}
	return b.String()
}

func runeToHira(r rune) rune {
	if r >= 0x30A1 && r <= 0x30F6 {
		return r - 0x60
	}
	return r
}

func hasKanjiRune(rs []rune) bool {
	for _, r := range rs {
		if IsKanjiRune(r) {
			return true
		}
	}
	return false
}

func allKanjiRunes(rs []rune) bool {
	for _, r := range rs {
		if !IsKanjiRune(r) {
			return false
		}
	}
	return len(rs) > 0
}

func countKanjiRunes(rs []rune) int {
	c := 0
	for _, r := range rs {
		if IsKanjiRune(r) {
			c++
		}
	}
	return c
}

func runesEqual(a, b []rune) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}
