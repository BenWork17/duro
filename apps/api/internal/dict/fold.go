// Package dict provides open-data Vietnamese-Japanese dictionary normalization,
// pure-Go SQLite FTS5 search, KanjiVG 32-point arc-length resampling, Vietnamese
// name-to-Katakana conversion, and Chi v5 HTTP handlers.
package dict

import (
	"fmt"
	"math"
	"strconv"
	"strings"
	"unicode"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
)

// viRuneFoldTable maps precomposed Vietnamese vowels & đ/Đ to ASCII base lowercase runes.
var viRuneFoldTable = map[rune]rune{
	// a, ă, â
	'à': 'a', 'á': 'a', 'ả': 'a', 'ã': 'a', 'ạ': 'a',
	'ă': 'a', 'ằ': 'a', 'ắ': 'a', 'ẳ': 'a', 'ẵ': 'a', 'ặ': 'a',
	'â': 'a', 'ầ': 'a', 'ấ': 'a', 'ẩ': 'a', 'ẫ': 'a', 'ậ': 'a',
	'À': 'a', 'Á': 'a', 'Ả': 'a', 'Ã': 'a', 'Ạ': 'a',
	'Ă': 'a', 'Ằ': 'a', 'Ắ': 'a', 'Ẳ': 'a', 'Ẵ': 'a', 'Ặ': 'a',
	'Â': 'a', 'Ầ': 'a', 'Ấ': 'a', 'Ẩ': 'a', 'Ẫ': 'a', 'Ậ': 'a',
	// đ / Đ
	'đ': 'd', 'Đ': 'd',
	// e, ê
	'è': 'e', 'é': 'e', 'ẻ': 'e', 'ẽ': 'e', 'ẹ': 'e',
	'ê': 'e', 'ề': 'e', 'ế': 'e', 'ể': 'e', 'ễ': 'e', 'ệ': 'e',
	'È': 'e', 'É': 'e', 'Ẻ': 'e', 'Ẽ': 'e', 'Ẹ': 'e',
	'Ê': 'e', 'Ề': 'e', 'Ế': 'e', 'Ể': 'e', 'Ễ': 'e', 'Ệ': 'e',
	// i
	'ì': 'i', 'í': 'i', 'ỉ': 'i', 'ĩ': 'i', 'ị': 'i',
	'Ì': 'i', 'Í': 'i', 'Ỉ': 'i', 'Ĩ': 'i', 'Ị': 'i',
	// o, ô, ơ
	'ò': 'o', 'ó': 'o', 'ỏ': 'o', 'õ': 'o', 'ọ': 'o',
	'ô': 'o', 'ồ': 'o', 'ố': 'o', 'ổ': 'o', 'ỗ': 'o', 'ộ': 'o',
	'ơ': 'o', 'ờ': 'o', 'ớ': 'o', 'ở': 'o', 'ỡ': 'o', 'ợ': 'o',
	'Ò': 'o', 'Ó': 'o', 'Ỏ': 'o', 'Õ': 'o', 'Ọ': 'o',
	'Ô': 'o', 'Ồ': 'o', 'Ố': 'o', 'Ổ': 'o', 'Ỗ': 'o', 'Ộ': 'o',
	'Ơ': 'o', 'Ờ': 'o', 'Ớ': 'o', 'Ở': 'o', 'Ỡ': 'o', 'Ợ': 'o',
	// u, ư
	'ù': 'u', 'ú': 'u', 'ủ': 'u', 'ũ': 'u', 'ụ': 'u',
	'ư': 'u', 'ừ': 'u', 'ứ': 'u', 'ử': 'u', 'ữ': 'u', 'ự': 'u',
	'Ù': 'u', 'Ú': 'u', 'Ủ': 'u', 'Ũ': 'u', 'Ụ': 'u',
	'Ư': 'u', 'Ừ': 'u', 'Ứ': 'u', 'Ử': 'u', 'Ữ': 'u', 'Ự': 'u',
	// y
	'ỳ': 'y', 'ý': 'y', 'ỷ': 'y', 'ỹ': 'y', 'ỵ': 'y',
	'Ỳ': 'y', 'Ý': 'y', 'Ỷ': 'y', 'Ỹ': 'y', 'Ỵ': 'y',
}

// FoldVietnamese strips all Vietnamese diacritics, folds đ/Đ -> d, strips NFD combining marks,
// lowercases all characters, and collapses consecutive whitespace into a single space.
func FoldVietnamese(s string) string {
	if s == "" {
		return ""
	}
	var b strings.Builder
	b.Grow(len(s))
	lastSpace := true

	for _, r := range s {
		if unicode.Is(unicode.Mn, r) && r != 0x3099 && r != 0x309A {
			continue
		}
		if unicode.IsSpace(r) {
			if !lastSpace {
				b.WriteByte(' ')
				lastSpace = true
			}
			continue
		}
		lastSpace = false
		if mapped, ok := viRuneFoldTable[r]; ok {
			b.WriteRune(mapped)
			continue
		}
		b.WriteRune(unicode.ToLower(r))
	}

	out := b.String()
	return strings.TrimSpace(out)
}

// HasVietnameseDiacritics reports whether s contains Vietnamese-specific accented runes or đ/Đ.
func HasVietnameseDiacritics(s string) bool {
	for _, r := range s {
		if _, ok := viRuneFoldTable[r]; ok {
			return true
		}
		if unicode.Is(unicode.Mn, r) && r != 0x3099 && r != 0x309A {
			return true
		}
	}
	return false
}

// IsKanjiRune reports whether r is a CJK Han character or Japanese iteration/counter mark (々/ヶ/ヵ/〆).
func IsKanjiRune(r rune) bool {
	return unicode.In(r, unicode.Han) || r == '々' || r == 'ヶ' || r == 'ヵ' || r == '〆'
}

// IsHiraganaRune reports whether r is in the Hiragana block.
func IsHiraganaRune(r rune) bool {
	return r >= 0x3040 && r <= 0x309F
}

// IsKatakanaRune reports whether r is in the Katakana block (including prolonged sound mark ー).
func IsKatakanaRune(r rune) bool {
	return (r >= 0x30A0 && r <= 0x30FF) || r == 'ー'
}

// ExtractKanjiChars extracts distinct CJK Kanji characters from s in order of appearance.
func ExtractKanjiChars(s string) []string {
	var out []string
	seen := make(map[rune]struct{})
	for _, r := range s {
		if r == '々' {
			continue
		}
		if unicode.In(r, unicode.Han) {
			if _, exists := seen[r]; !exists {
				seen[r] = struct{}{}
				out = append(out, string(r))
			}
		}
	}
	return out
}

// DetectScript classifies the query script ("kanji", "hiragana", "katakana", "kanji_kana", "vietnamese", "romaji").
func DetectScript(s string) string {
	trimmed := strings.TrimSpace(s)
	if trimmed == "" {
		return "empty"
	}
	if HasVietnameseDiacritics(trimmed) {
		return "vietnamese"
	}

	var hasKanji, hasHira, hasKata, hasLatin, hasSpace bool
	for _, r := range trimmed {
		switch {
		case IsKanjiRune(r):
			hasKanji = true
		case IsHiraganaRune(r):
			hasHira = true
		case IsKatakanaRune(r):
			hasKata = true
		case (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z'):
			hasLatin = true
		case unicode.IsSpace(r):
			hasSpace = true
		}
	}

	switch {
	case hasKanji && (hasHira || hasKata):
		return "kanji_kana"
	case hasKanji:
		return "kanji"
	case hasHira && !hasKata:
		return "hiragana"
	case hasKata && !hasHira:
		return "katakana"
	case hasHira || hasKata:
		return "kanji_kana"
	case hasLatin && hasSpace:
		return "vietnamese"
	case hasLatin:
		return "romaji"
	default:
		return "other"
	}
}

// KatakanaToHiragana converts standard Katakana runes to Hiragana.
func KatakanaToHiragana(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range s {
		if r >= 0x30A1 && r <= 0x30F6 {
			b.WriteRune(r - 0x60)
		} else {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// HiraganaToKatakana converts standard Hiragana runes to Katakana.
func HiraganaToKatakana(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range s {
		if r >= 0x3041 && r <= 0x3096 {
			b.WriteRune(r + 0x60)
		} else {
			b.WriteRune(r)
		}
	}
	return b.String()
}

var romaji3Table = map[string]string{
	"kya": "きゃ", "kyu": "きゅ", "kyo": "きょ",
	"sha": "しゃ", "shu": "しゅ", "sho": "しょ", "shi": "し",
	"sya": "しゃ", "syu": "しゅ", "syo": "しょ",
	"cha": "ちゃ", "chu": "ちゅ", "cho": "ちょ", "chi": "ち",
	"tya": "ちゃ", "tyu": "ちゅ", "tyo": "ちょ",
	"tsu": "つ",
	"nya": "にゃ", "nyu": "にゅ", "nyo": "にょ",
	"hya": "ひゃ", "hyu": "ひゅ", "hyo": "ひょ",
	"mya": "みゃ", "myu": "みゅ", "myo": "みょ",
	"rya": "りゃ", "ryu": "りゅ", "ryo": "りょ",
	"gya": "ぎゃ", "gyu": "ぎゅ", "gyo": "ぎょ",
	"jya": "じゃ", "jyu": "じゅ", "jyo": "じょ",
	"zya": "じゃ", "zyu": "じゅ", "zyo": "じょ",
	"bya": "びゃ", "byu": "びゅ", "byo": "びょ",
	"pya": "ぴゃ", "pyu": "ぴゅ", "pyo": "ぴょ",
	"dzu": "づ", "dji": "ぢ",
	"fya": "ふゃ", "fyu": "ふゅ", "fyo": "ふょ",
}

var romaji2Table = map[string]string{
	"ka": "か", "ki": "き", "ku": "く", "ke": "け", "ko": "こ",
	"sa": "さ", "si": "し", "su": "す", "se": "せ", "so": "そ",
	"ta": "た", "ti": "ち", "tu": "つ", "te": "て", "to": "と",
	"na": "な", "ni": "に", "nu": "ぬ", "ne": "ね", "no": "の",
	"ha": "は", "hi": "ひ", "hu": "ふ", "fu": "ふ", "he": "へ", "ho": "ほ",
	"ma": "ま", "mi": "み", "mu": "む", "me": "め", "mo": "も",
	"ya": "や", "yu": "ゆ", "yo": "よ",
	"ra": "ら", "ri": "り", "ru": "る", "re": "れ", "ro": "ろ",
	"wa": "わ", "wi": "ゐ", "we": "ゑ", "wo": "を",
	"ga": "が", "gi": "ぎ", "gu": "ぐ", "ge": "げ", "go": "ご",
	"za": "ざ", "zi": "じ", "ji": "じ", "zu": "ず", "ze": "ぜ", "zo": "ぞ",
	"da": "だ", "di": "ぢ", "du": "づ", "de": "で", "do": "ど",
	"ba": "ば", "bi": "び", "bu": "ぶ", "be": "べ", "bo": "ぼ",
	"pa": "ぱ", "pi": "ぴ", "pu": "ぷ", "pe": "ぺ", "po": "ぽ",
	"ja": "じゃ", "ju": "じゅ", "jo": "じょ",
	"fa": "ふぁ", "fi": "ふぃ", "fe": "ふぇ", "fo": "ふぉ",
	"va": "ゔぁ", "vi": "ゔぃ", "vu": "ゔ", "ve": "ゔぇ", "vo": "ゔぉ",
}

var romaji1Table = map[byte]string{
	'a': "あ", 'i': "い", 'u': "う", 'e': "え", 'o': "お",
	'-': "ー",
}

func isRomajiVowelOrY(b byte) bool {
	return b == 'a' || b == 'i' || b == 'u' || b == 'e' || b == 'o' || b == 'y'
}

// RomajiToHiragana converts Hepburn/Kunrei Romaji into Hiragana (e.g. "benkyou" -> "べんきょう").
// Returns empty string if input contains non-Romaji ASCII tokens that cannot map cleanly to Japanese Kana.
func RomajiToHiragana(input string) string {
	s := strings.ToLower(strings.TrimSpace(input))
	if s == "" {
		return ""
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if (c < 'a' || c > 'z') && c != '\'' && c != '-' {
			return ""
		}
	}

	var b strings.Builder
	b.Grow(len(s) * 3)

	i := 0
	for i < len(s) {
		c := s[i]
		if c == '\'' {
			i++
			continue
		}

		// Handle syllabic 'n' / 'nn' / "n'" and 'm' before b/m/p (e.g. shimbun, sampo)
		if c == 'n' {
			if i+1 < len(s) && s[i+1] == '\'' {
				b.WriteString("ん")
				i += 2
				continue
			}
			if i+1 < len(s) && s[i+1] == 'n' {
				if i+2 >= len(s) || !isRomajiVowelOrY(s[i+2]) {
					b.WriteString("ん")
					i += 2
					continue
				}
				// e.g. "konnichiwa" -> first 'n' is ん, second 'n' starts "ni"
				b.WriteString("ん")
				i++
				continue
			}
			if i+1 >= len(s) || !isRomajiVowelOrY(s[i+1]) {
				b.WriteString("ん")
				i++
				continue
			}
		}
		if c == 'm' && i+1 < len(s) && (s[i+1] == 'b' || s[i+1] == 'p' || s[i+1] == 'm') {
			b.WriteString("ん")
			i++
			continue
		}

		// Handle sokuon (double consonants like kk, ss, tt, pp, tch -> っ)
		if i+2 < len(s) && s[i:i+3] == "tch" {
			b.WriteString("っ")
			i++
			continue
		}
		if i+1 < len(s) && c == s[i+1] && !isRomajiVowelOrY(c) && c != 'n' && c != '-' {
			b.WriteString("っ")
			i++
			continue
		}

		// 4-char match ("xtu" / "xtsu" / "ltsu")
		if i+4 <= len(s) && (s[i:i+4] == "xtsu" || s[i:i+4] == "ltsu") {
			b.WriteString("っ")
			i += 4
			continue
		}

		// 3-char match
		if i+3 <= len(s) {
			if kana, ok := romaji3Table[s[i:i+3]]; ok {
				b.WriteString(kana)
				i += 3
				continue
			}
		}

		// 2-char match
		if i+2 <= len(s) {
			if kana, ok := romaji2Table[s[i:i+2]]; ok {
				b.WriteString(kana)
				i += 2
				continue
			}
		}

		// 1-char vowel match
		if kana, ok := romaji1Table[c]; ok {
			b.WriteString(kana)
			i++
			continue
		}

		// Unrecognized cluster (e.g. Vietnamese "ngh", "tr", "kh", "ph", ending "-ng", "-c", "-p", "-t")
		return ""
	}

	return b.String()
}

var hiraDigraphRomaji = map[string]string{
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

var hiraMonographRomaji = map[rune]string{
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
}

// HiraganaToRomaji converts Hiragana/Katakana reading into normalized lowercase Hepburn Romaji.
func HiraganaToRomaji(kana string) string {
	hira := KatakanaToHiragana(kana)
	runes := []rune(hira)
	var b strings.Builder
	b.Grow(len(runes) * 2)

	sokuon := false
	for i := 0; i < len(runes); i++ {
		r := runes[i]
		if r == 'っ' {
			sokuon = true
			continue
		}
		if r == 'ー' {
			// Repeat last vowel if any
			cur := b.String()
			if len(cur) > 0 {
				last := cur[len(cur)-1]
				if isRomajiVowelOrY(last) && last != 'y' {
					b.WriteByte(last)
				}
			}
			continue
		}
		if i+1 < len(runes) {
			pair := string(runes[i : i+2])
			if rom, ok := hiraDigraphRomaji[pair]; ok {
				if sokuon && len(rom) > 0 {
					if strings.HasPrefix(rom, "ch") {
						b.WriteByte('t')
					} else {
						b.WriteByte(rom[0])
					}
					sokuon = false
				}
				b.WriteString(rom)
				i++
				continue
			}
		}
		if rom, ok := hiraMonographRomaji[r]; ok {
			if sokuon && len(rom) > 0 {
				if strings.HasPrefix(rom, "ch") {
					b.WriteByte('t')
				} else {
					b.WriteByte(rom[0])
				}
				sokuon = false
			}
			b.WriteString(rom)
		} else {
			sokuon = false
			b.WriteRune(unicode.ToLower(r))
		}
	}
	return b.String()
}

// ParseRubyNotation parses "[勉強]{べんきょう}する" into atomic contracts.RubySegment items.
func ParseRubyNotation(input string) []contracts.RubySegment {
	if input == "" {
		return nil
	}
	var segments []contracts.RubySegment
	i := 0
	plainStart := 0

	for i < len(input) {
		if input[i] == '[' {
			closeBracket := strings.IndexByte(input[i+1:], ']')
			if closeBracket >= 0 {
				closeIdx := i + 1 + closeBracket
				if closeIdx+1 < len(input) && input[closeIdx+1] == '{' {
					closeBrace := strings.IndexByte(input[closeIdx+2:], '}')
					if closeBrace >= 0 {
						braceEnd := closeIdx + 2 + closeBrace
						if i > plainStart {
							segments = append(segments, contracts.RubySegment{
								Text: input[plainStart:i],
							})
						}
						baseText := input[i+1 : closeIdx]
						furiText := input[closeIdx+2 : braceEnd]
						segments = append(segments, contracts.RubySegment{
							Text:     baseText,
							Furigana: furiText,
						})
						i = braceEnd + 1
						plainStart = i
						continue
					}
				}
			}
		}
		i++
	}
	if plainStart < len(input) {
		segments = append(segments, contracts.RubySegment{
			Text: input[plainStart:],
		})
	}
	return segments
}

// StripRubyNotation removes Furigana annotations ("[勉強]{べんきょう}する" -> "勉強する").
func StripRubyNotation(input string) string {
	segs := ParseRubyNotation(input)
	var b strings.Builder
	for _, seg := range segs {
		b.WriteString(seg.Text)
	}
	return b.String()
}

// =============================================================================
// KanjiVG SVG Path Geometric Parser & 32-Point Equidistant Arc-Length Resampler
// =============================================================================

type svgToken struct {
	isCmd bool
	cmd   byte
	num   float64
}

func tokenizeSVGPath(d string) ([]svgToken, error) {
	var tokens []svgToken
	i := 0
	n := len(d)

	for i < n {
		c := d[i]
		if c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == ',' {
			i++
			continue
		}
		if (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') {
			tokens = append(tokens, svgToken{isCmd: true, cmd: c})
			i++
			continue
		}
		if c == '+' || c == '-' || c == '.' || (c >= '0' && c <= '9') {
			start := i
			if c == '+' || c == '-' {
				i++
			}
			seenDot := false
			for i < n {
				ch := d[i]
				if ch >= '0' && ch <= '9' {
					i++
				} else if ch == '.' && !seenDot {
					seenDot = true
					i++
				} else {
					break
				}
			}
			if i < n && (d[i] == 'e' || d[i] == 'E') {
				i++
				if i < n && (d[i] == '+' || d[i] == '-') {
					i++
				}
				for i < n && d[i] >= '0' && d[i] <= '9' {
					i++
				}
			}
			numStr := d[start:i]
			val, err := strconv.ParseFloat(numStr, 64)
			if err != nil {
				return nil, fmt.Errorf("invalid SVG number %q: %w", numStr, err)
			}
			tokens = append(tokens, svgToken{isCmd: false, num: val})
			continue
		}
		return nil, fmt.Errorf("unexpected SVG character %q at pos %d", c, i)
	}
	return tokens, nil
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}

// InterpolateSVGPath32 parses a KanjiVG SVG path d ("M/L/H/V/C/S/Q/T" in 0..109 coordinates),
// linearizes Bézier curves with high subdivision fidelity, computes exact arc length,
// resamples strictly 32 equidistant points along the stroke, and detects sharp corners & Hane hooks.
func InterpolateSVGPath32(svgPath string) ([]contracts.Point2D, float64, []int, bool, error) {
	tokens, err := tokenizeSVGPath(svgPath)
	if err != nil {
		return nil, 0, nil, false, err
	}
	if len(tokens) == 0 {
		return nil, 0, nil, false, fmt.Errorf("empty SVG path")
	}

	var dense []contracts.Point2D
	var curX, curY float64
	var startX, startY float64
	var prevCubicCtrlX, prevCubicCtrlY float64
	var prevQuadCtrlX, prevQuadCtrlY float64
	var lastCmd byte

	idx := 0
	nextNum := func() (float64, error) {
		if idx >= len(tokens) || tokens[idx].isCmd {
			return 0, fmt.Errorf("expected number in SVG path %q at token %d", svgPath, idx)
		}
		v := tokens[idx].num
		idx++
		return v, nil
	}

	var curCmd byte
	for idx < len(tokens) {
		if tokens[idx].isCmd {
			curCmd = tokens[idx].cmd
			idx++
		} else if curCmd == 0 {
			return nil, 0, nil, false, fmt.Errorf("SVG path must start with command: %q", svgPath)
		}

		switch curCmd {
		case 'M', 'm':
			x, err := nextNum()
			if err != nil {
				return nil, 0, nil, false, err
			}
			y, err := nextNum()
			if err != nil {
				return nil, 0, nil, false, err
			}
			if curCmd == 'm' {
				curX += x
				curY += y
			} else {
				curX = x
				curY = y
			}
			startX, startY = curX, curY
			dense = append(dense, contracts.Point2D{X: curX, Y: curY})
			lastCmd = curCmd
			// Subsequent coordinate pairs after M/m are implicit L/l
			if curCmd == 'M' {
				curCmd = 'L'
			} else {
				curCmd = 'l'
			}

		case 'L', 'l':
			x, err := nextNum()
			if err != nil {
				return nil, 0, nil, false, err
			}
			y, err := nextNum()
			if err != nil {
				return nil, 0, nil, false, err
			}
			if curCmd == 'l' {
				curX += x
				curY += y
			} else {
				curX = x
				curY = y
			}
			dense = append(dense, contracts.Point2D{X: curX, Y: curY})
			lastCmd = curCmd

		case 'H', 'h':
			x, err := nextNum()
			if err != nil {
				return nil, 0, nil, false, err
			}
			if curCmd == 'h' {
				curX += x
			} else {
				curX = x
			}
			dense = append(dense, contracts.Point2D{X: curX, Y: curY})
			lastCmd = curCmd

		case 'V', 'v':
			y, err := nextNum()
			if err != nil {
				return nil, 0, nil, false, err
			}
			if curCmd == 'v' {
				curY += y
			} else {
				curY = y
			}
			dense = append(dense, contracts.Point2D{X: curX, Y: curY})
			lastCmd = curCmd

		case 'C', 'c':
			x1, err := nextNum()
			if err != nil {
				return nil, 0, nil, false, err
			}
			y1, err := nextNum()
			if err != nil {
				return nil, 0, nil, false, err
			}
			x2, err := nextNum()
			if err != nil {
				return nil, 0, nil, false, err
			}
			y2, err := nextNum()
			if err != nil {
				return nil, 0, nil, false, err
			}
			x3, err := nextNum()
			if err != nil {
				return nil, 0, nil, false, err
			}
			y3, err := nextNum()
			if err != nil {
				return nil, 0, nil, false, err
			}
			if curCmd == 'c' {
				x1 += curX
				y1 += curY
				x2 += curX
				y2 += curY
				x3 += curX
				y3 += curY
			}
			p0x, p0y := curX, curY
			const steps = 32
			for step := 1; step <= steps; step++ {
				t := float64(step) / float64(steps)
				mt := 1.0 - t
				px := mt*mt*mt*p0x + 3*mt*mt*t*x1 + 3*mt*t*t*x2 + t*t*t*x3
				py := mt*mt*mt*p0y + 3*mt*mt*t*y1 + 3*mt*t*t*y2 + t*t*t*y3
				dense = append(dense, contracts.Point2D{X: px, Y: py})
			}
			prevCubicCtrlX, prevCubicCtrlY = x2, y2
			curX, curY = x3, y3
			lastCmd = curCmd

		case 'S', 's':
			x2, err := nextNum()
			if err != nil {
				return nil, 0, nil, false, err
			}
			y2, err := nextNum()
			if err != nil {
				return nil, 0, nil, false, err
			}
			x3, err := nextNum()
			if err != nil {
				return nil, 0, nil, false, err
			}
			y3, err := nextNum()
			if err != nil {
				return nil, 0, nil, false, err
			}
			if curCmd == 's' {
				x2 += curX
				y2 += curY
				x3 += curX
				y3 += curY
			}
			x1, y1 := curX, curY
			if lastCmd == 'C' || lastCmd == 'c' || lastCmd == 'S' || lastCmd == 's' {
				x1 = 2*curX - prevCubicCtrlX
				y1 = 2*curY - prevCubicCtrlY
			}
			p0x, p0y := curX, curY
			const steps = 32
			for step := 1; step <= steps; step++ {
				t := float64(step) / float64(steps)
				mt := 1.0 - t
				px := mt*mt*mt*p0x + 3*mt*mt*t*x1 + 3*mt*t*t*x2 + t*t*t*x3
				py := mt*mt*mt*p0y + 3*mt*mt*t*y1 + 3*mt*t*t*y2 + t*t*t*y3
				dense = append(dense, contracts.Point2D{X: px, Y: py})
			}
			prevCubicCtrlX, prevCubicCtrlY = x2, y2
			curX, curY = x3, y3
			lastCmd = curCmd

		case 'Q', 'q':
			x1, err := nextNum()
			if err != nil {
				return nil, 0, nil, false, err
			}
			y1, err := nextNum()
			if err != nil {
				return nil, 0, nil, false, err
			}
			x2, err := nextNum()
			if err != nil {
				return nil, 0, nil, false, err
			}
			y2, err := nextNum()
			if err != nil {
				return nil, 0, nil, false, err
			}
			if curCmd == 'q' {
				x1 += curX
				y1 += curY
				x2 += curX
				y2 += curY
			}
			p0x, p0y := curX, curY
			const steps = 24
			for step := 1; step <= steps; step++ {
				t := float64(step) / float64(steps)
				mt := 1.0 - t
				px := mt*mt*p0x + 2*mt*t*x1 + t*t*x2
				py := mt*mt*p0y + 2*mt*t*y1 + t*t*y2
				dense = append(dense, contracts.Point2D{X: px, Y: py})
			}
			prevQuadCtrlX, prevQuadCtrlY = x1, y1
			curX, curY = x2, y2
			lastCmd = curCmd

		case 'T', 't':
			x2, err := nextNum()
			if err != nil {
				return nil, 0, nil, false, err
			}
			y2, err := nextNum()
			if err != nil {
				return nil, 0, nil, false, err
			}
			if curCmd == 't' {
				x2 += curX
				y2 += curY
			}
			x1, y1 := curX, curY
			if lastCmd == 'Q' || lastCmd == 'q' || lastCmd == 'T' || lastCmd == 't' {
				x1 = 2*curX - prevQuadCtrlX
				y1 = 2*curY - prevQuadCtrlY
			}
			p0x, p0y := curX, curY
			const steps = 24
			for step := 1; step <= steps; step++ {
				t := float64(step) / float64(steps)
				mt := 1.0 - t
				px := mt*mt*p0x + 2*mt*t*x1 + t*t*x2
				py := mt*mt*p0y + 2*mt*t*y1 + t*t*y2
				dense = append(dense, contracts.Point2D{X: px, Y: py})
			}
			prevQuadCtrlX, prevQuadCtrlY = x1, y1
			curX, curY = x2, y2
			lastCmd = curCmd

		case 'Z', 'z':
			curX, curY = startX, startY
			dense = append(dense, contracts.Point2D{X: curX, Y: curY})
			lastCmd = curCmd

		default:
			return nil, 0, nil, false, fmt.Errorf("unsupported SVG command %q", curCmd)
		}
	}

	if len(dense) == 0 {
		return nil, 0, nil, false, fmt.Errorf("no points generated from SVG path")
	}
	if len(dense) == 1 {
		pts := make([]contracts.Point2D, 32)
		p := contracts.Point2D{X: round2(dense[0].X), Y: round2(dense[0].Y)}
		for i := range pts {
			pts[i] = p
		}
		return pts, 0, nil, false, nil
	}

	cumLen := make([]float64, len(dense))
	totalLen := 0.0
	for i := 1; i < len(dense); i++ {
		dx := dense[i].X - dense[i-1].X
		dy := dense[i].Y - dense[i-1].Y
		totalLen += math.Hypot(dx, dy)
		cumLen[i] = totalLen
	}

	pts32 := make([]contracts.Point2D, 32)
	if totalLen < 1e-6 {
		p := contracts.Point2D{X: round2(dense[0].X), Y: round2(dense[0].Y)}
		for i := range pts32 {
			pts32[i] = p
		}
		return pts32, 0, nil, false, nil
	}

	segIdx := 0
	for i := 0; i < 32; i++ {
		targetDist := (float64(i) / 31.0) * totalLen
		if i == 31 {
			pts32[i] = contracts.Point2D{
				X: round2(dense[len(dense)-1].X),
				Y: round2(dense[len(dense)-1].Y),
			}
			continue
		}
		for segIdx+1 < len(cumLen)-1 && cumLen[segIdx+1] < targetDist {
			segIdx++
		}
		segStart := cumLen[segIdx]
		segEnd := cumLen[segIdx+1]
		var t float64
		if segEnd > segStart {
			t = (targetDist - segStart) / (segEnd - segStart)
		}
		px := dense[segIdx].X + t*(dense[segIdx+1].X-dense[segIdx].X)
		py := dense[segIdx].Y + t*(dense[segIdx+1].Y-dense[segIdx].Y)
		pts32[i] = contracts.Point2D{X: round2(px), Y: round2(py)}
	}

	// Detect interior sharp corners (indices 3..25) and tail Hane hook (indices 26..30)
	var corners []int
	angles := make([]float64, 32)
	for i := 2; i <= 29; i++ {
		v1x := pts32[i].X - pts32[i-2].X
		v1y := pts32[i].Y - pts32[i-2].Y
		v2x := pts32[i+2].X - pts32[i].X
		v2y := pts32[i+2].Y - pts32[i].Y
		n1 := math.Hypot(v1x, v1y)
		n2 := math.Hypot(v2x, v2y)
		if n1 > 0.25 && n2 > 0.25 {
			cosA := (v1x*v2x + v1y*v2y) / (n1 * n2)
			if cosA > 1 {
				cosA = 1
			} else if cosA < -1 {
				cosA = -1
			}
			angles[i] = math.Acos(cosA) * 180.0 / math.Pi
		}
	}

	for i := 3; i <= 25; i++ {
		if angles[i] >= 48.0 && angles[i] >= angles[i-1] && angles[i] >= angles[i+1] {
			if len(corners) == 0 || i-corners[len(corners)-1] >= 4 {
				corners = append(corners, i)
			}
		}
	}

	hasHane := false
	for i := 26; i <= 29; i++ {
		if angles[i] >= 55.0 {
			hasHane = true
			break
		}
	}

	return pts32, round2(totalLen), corners, hasHane, nil
}
