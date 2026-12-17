package nlp

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/ikawaha/kagome-dict/ipa"
	"github.com/ikawaha/kagome/v2/tokenizer"
)

// MaxTokenizeRunes caps single-request morphological analysis at 5,000 characters (< 4ms SLA).
const MaxTokenizeRunes = 5000

var (
	ErrEmptyText   = errors.New("nlp: text must not be empty")
	ErrTextTooLong = fmt.Errorf("nlp: text exceeds %d characters", MaxTokenizeRunes)
)

// DictLookup decouples internal/nlp from internal/dict during parallel testing
// while matching *dict.Repository method signatures 1:1.
type DictLookup interface {
	LookupTerm(ctx context.Context, term string) (*contracts.VocabEntry, error)
}

// BatchDictLookup is optionally implemented by DictLookup providers (such as *dict.Repository)
// to resolve all unique content-word previews in a single batch SQL query.
type BatchDictLookup interface {
	LookupTermPreviewsBatch(ctx context.Context, terms []string) (map[string]*contracts.VocabEntry, error)
}

// Tokenizer wraps an immutable, goroutine-safe Kagome v2 IPADIC tokenizer singleton.
type Tokenizer struct {
	engine *tokenizer.Tokenizer
}

var (
	singletonOnce sync.Once
	singletonTok  *Tokenizer
	singletonErr  error
)

// GetTokenizer returns the process-wide Kagome v2 IPADIC singleton (~40ms one-time init, 0ms thereafter).
func GetTokenizer() (*Tokenizer, error) {
	singletonOnce.Do(func() {
		engine, err := tokenizer.New(ipa.Dict(), tokenizer.OmitBosEos())
		if err != nil {
			singletonErr = fmt.Errorf("init kagome ipadic tokenizer: %w", err)
			return
		}
		singletonTok = &Tokenizer{engine: engine}
	})
	return singletonTok, singletonErr
}

// Ready reports whether the underlying Kagome IPADIC trie is loaded.
func (t *Tokenizer) Ready() bool {
	return t != nil && t.engine != nil
}

// Tokenize analyzes up to 5,000 Japanese characters, aligns Okurigana Furigana,
// generates Hepburn Romaji, and optionally enriches tokens via DictLookup.
func (t *Tokenizer) Tokenize(ctx context.Context, req contracts.TokenizeRequest, dict DictLookup) (*contracts.TokenizeResponse, error) {
	start := time.Now()
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if strings.TrimSpace(req.Text) == "" {
		return nil, ErrEmptyText
	}
	charCount := utf8.RuneCountInString(req.Text)
	if charCount > MaxTokenizeRunes {
		return nil, ErrTextTooLong
	}

	tokens := t.AnalyzeText(req.Text)

	if req.IncludeDictPreview && dict != nil {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if batchDict, ok := dict.(BatchDictLookup); ok {
			seen := make(map[string]struct{}, 64)
			terms := make([]string, 0, 64)
			for i := range tokens {
				tk := &tokens[i]
				if !isContentPOS(tk.POS) {
					continue
				}
				if tk.BaseForm != "" {
					if _, exists := seen[tk.BaseForm]; !exists {
						seen[tk.BaseForm] = struct{}{}
						terms = append(terms, tk.BaseForm)
					}
				}
				if tk.Surface != "" && tk.Surface != tk.BaseForm {
					if _, exists := seen[tk.Surface]; !exists {
						seen[tk.Surface] = struct{}{}
						terms = append(terms, tk.Surface)
					}
				}
			}
			if len(terms) > 0 {
				previews, err := batchDict.LookupTermPreviewsBatch(ctx, terms)
				if err != nil && ctx.Err() != nil {
					return nil, ctx.Err()
				}
				if err == nil && len(previews) > 0 {
					for i := range tokens {
						tk := &tokens[i]
						if !isContentPOS(tk.POS) {
							continue
						}
						entry := previews[tk.BaseForm]
						if entry == nil && tk.Surface != tk.BaseForm {
							entry = previews[tk.Surface]
						}
						if entry != nil {
							tk.DictEntryID = entry.ID
							tk.SinoVi = entry.SinoVietnamese
							tk.ShortGlossVi = extractShortGloss(entry)
						}
					}
				}
			}
		} else {
			cache := make(map[string]*contracts.VocabEntry, 32)
			lookupCached := func(term string) (*contracts.VocabEntry, error) {
				if term == "" {
					return nil, nil
				}
				if v, seen := cache[term]; seen {
					return v, nil
				}
				if err := ctx.Err(); err != nil {
					return nil, err
				}
				v, err := dict.LookupTerm(ctx, term)
				if err != nil {
					if ctx.Err() != nil {
						return nil, ctx.Err()
					}
					v = nil
				}
				cache[term] = v
				return v, nil
			}

			for i := range tokens {
				tk := &tokens[i]
				if !isContentPOS(tk.POS) {
					continue
				}
				entry, err := lookupCached(tk.BaseForm)
				if err != nil {
					return nil, err
				}
				if entry == nil && tk.Surface != tk.BaseForm {
					entry, err = lookupCached(tk.Surface)
					if err != nil {
						return nil, err
					}
				}
				if entry != nil {
					tk.DictEntryID = entry.ID
					tk.SinoVi = entry.SinoVietnamese
					tk.ShortGlossVi = extractShortGloss(entry)
				}
			}
		}
	}

	var rubyBuilder strings.Builder
	var romajiBuilder strings.Builder
	rubyBuilder.Grow(len(req.Text) * 2)
	romajiBuilder.Grow(len(req.Text) * 2)

	for _, tk := range tokens {
		rubyBuilder.WriteString(tk.RubyNotation)
		appendRomajiToken(&romajiBuilder, tk.Romaji, tk.POS)
	}

	return &contracts.TokenizeResponse{
		CharCount:        charCount,
		TookMicroseconds: time.Since(start).Microseconds(),
		FullRubyNotation: rubyBuilder.String(),
		FullRomaji:       strings.TrimSpace(romajiBuilder.String()),
		Tokens:           tokens,
	}, nil
}

// AnalyzeText runs lock-free Kagome Viterbi segmentation across sentence chunks.
func (t *Tokenizer) AnalyzeText(text string) []contracts.TokenInfo {
	if t == nil || t.engine == nil || text == "" {
		return nil
	}

	sentences := splitSentencesPreservingDelims(text)
	out := make([]contracts.TokenInfo, 0, len(text)/4+4)

	for _, sentence := range sentences {
		if sentence == "" {
			continue
		}
		rawTokens := t.engine.Tokenize(sentence)
		for _, rt := range rawTokens {
			surface := rt.Surface
			if surface == "" {
				continue
			}
			if strings.TrimSpace(surface) == "" {
				out = append(out, contracts.TokenInfo{
					Surface:      surface,
					BaseForm:     surface,
					ReadingHira:  surface,
					Romaji:       surface,
					POS:          "whitespace",
					RubyNotation: surface,
					RubySegments: []contracts.RubySegment{{Text: surface}},
				})
				continue
			}

			posSlice := rt.POS()
			duroPOS := mapIPADICPosToDuro(posSlice)

			readingKata, okRead := rt.Reading()
			var readingHira string
			if okRead && readingKata != "" && readingKata != "*" {
				readingHira = KatakanaToHiragana(readingKata)
			} else {
				readingHira = KatakanaToHiragana(surface)
			}

			base, okBase := rt.BaseForm()
			if !okBase || base == "" || base == "*" {
				base = surface
			}

			// Particle romanization accuracy: は->wa, へ->e, を->o
			romajiSource := readingHira
			if duroPOS == "particle" {
				switch surface {
				case "は":
					romajiSource = "わ"
				case "へ":
					romajiSource = "え"
				case "を":
					romajiSource = "お"
				}
			}
			romaji := HiraganaToHepburnRomaji(romajiSource)
			segs, notation := AlignOkuriganaRuby(surface, readingHira)

			out = append(out, contracts.TokenInfo{
				Surface:      surface,
				BaseForm:     base,
				ReadingHira:  readingHira,
				Romaji:       romaji,
				POS:          duroPOS,
				RawPOS:       posSlice,
				RubyNotation: notation,
				RubySegments: segs,
			})
		}
	}
	return out
}

// ProbeWord inspects a single word with Kagome IPADIC to infer its reading and posGroup
// when callers omit readingHira or posGroup.
func (t *Tokenizer) ProbeWord(word string) (baseForm, readingHira, posGroup string) {
	if t == nil || t.engine == nil || strings.TrimSpace(word) == "" {
		return word, KatakanaToHiragana(word), ""
	}
	tks := t.engine.Tokenize(word)
	if len(tks) == 0 {
		return word, KatakanaToHiragana(word), ""
	}
	headTok := tks[0]
	if len(tks) > 1 {
		last := tks[len(tks)-1]
		lp := last.POS()
		if len(lp) > 0 && (lp[0] == "動詞" || lp[0] == "形容詞") {
			headTok = last
		}
	}
	base, ok := headTok.BaseForm()
	if !ok || base == "" || base == "*" {
		base = headTok.Surface
	}
	var readBuilder strings.Builder
	for _, tk := range tks {
		rk, okR := tk.Reading()
		if okR && rk != "" && rk != "*" {
			readBuilder.WriteString(KatakanaToHiragana(rk))
		} else {
			readBuilder.WriteString(KatakanaToHiragana(tk.Surface))
		}
	}

	posSlice := headTok.POS()
	infType, _ := headTok.InflectionalType()
	pg := inferPosGroupFromIPADIC(base, posSlice, infType)
	return base, readBuilder.String(), pg
}

func inferPosGroupFromIPADIC(base string, pos []string, infType string) string {
	if strings.HasSuffix(base, "する") || strings.Contains(infType, "サ変") {
		return "suru"
	}
	if base == "来る" || base == "くる" || strings.Contains(infType, "カ変") {
		return "kuru"
	}
	if strings.HasPrefix(infType, "一段") {
		return "ichidan"
	}
	if strings.HasPrefix(infType, "五段") {
		return "godan"
	}
	if len(pos) > 0 {
		switch pos[0] {
		case "形容詞":
			return "adj-i"
		case "名詞":
			if len(pos) > 1 && pos[1] == "形容動詞語幹" {
				return "adj-na"
			}
			if len(pos) > 1 && pos[1] == "サ変接続" {
				return "suru"
			}
			return "noun"
		case "動詞":
			return "godan"
		case "副詞":
			return "adverb"
		case "助詞":
			return "particle"
		case "助動詞":
			return "aux"
		case "連体詞":
			return "prenominal"
		case "接続詞":
			return "conjunction"
		case "感動詞":
			return "interjection"
		case "接頭詞":
			return "prefix"
		case "記号":
			return "symbol"
		}
	}
	return ""
}

func splitSentencesPreservingDelims(text string) []string {
	const softChunkBytes = 600
	const hardChunkBytes = 1800 // Never feed unbounded delimiter-less strings into Kagome Viterbi lattice
	if len(text) <= softChunkBytes {
		return []string{text}
	}
	var chunks []string
	chunkStart := 0
	for i, r := range text {
		end := i + utf8.RuneLen(r)
		if end-chunkStart > hardChunkBytes && i > chunkStart {
			chunks = append(chunks, text[chunkStart:i])
			chunkStart = i
		}
		if r == '。' || r == '！' || r == '？' || r == '\n' {
			if end-chunkStart >= softChunkBytes {
				chunks = append(chunks, text[chunkStart:end])
				chunkStart = end
			}
		} else if end-chunkStart >= hardChunkBytes {
			chunks = append(chunks, text[chunkStart:end])
			chunkStart = end
		}
	}
	if chunkStart < len(text) {
		chunks = append(chunks, text[chunkStart:])
	}
	return chunks
}

func mapIPADICPosToDuro(pos []string) string {
	if len(pos) == 0 {
		return "other"
	}
	switch pos[0] {
	case "動詞":
		return "verb"
	case "名詞":
		if len(pos) > 1 && pos[1] == "形容動詞語幹" {
			return "adj-na"
		}
		return "noun"
	case "形容詞":
		return "adj-i"
	case "副詞":
		return "adverb"
	case "助詞":
		return "particle"
	case "助動詞":
		return "aux"
	case "連体詞":
		return "prenominal"
	case "接続詞":
		return "conjunction"
	case "感動詞":
		return "interjection"
	case "接頭詞":
		return "prefix"
	case "記号":
		return "symbol"
	default:
		return "other"
	}
}

func isContentPOS(pos string) bool {
	switch pos {
	case "noun", "verb", "adj-i", "adj-na", "adverb", "prenominal", "conjunction", "interjection":
		return true
	default:
		return false
	}
}

func extractShortGloss(entry *contracts.VocabEntry) string {
	if entry == nil || len(entry.SensesVi) == 0 {
		return ""
	}
	glosses := entry.SensesVi[0].GlossesVi
	if len(glosses) == 0 {
		return ""
	}
	if len(glosses) == 1 {
		return glosses[0]
	}
	return glosses[0] + ", " + glosses[1]
}

func appendRomajiToken(b *strings.Builder, romaji, pos string) {
	if romaji == "" {
		return
	}
	if pos == "whitespace" {
		if strings.ContainsRune(romaji, '\n') {
			b.WriteByte('\n')
		} else {
			b.WriteByte(' ')
		}
		return
	}
	trimmed := strings.TrimSpace(romaji)
	if trimmed == "" {
		return
	}
	isPunct := pos == "symbol" || trimmed == "." || trimmed == "," || trimmed == "!" || trimmed == "?"
	if b.Len() > 0 && !isPunct {
		cur := b.String()
		last := cur[len(cur)-1]
		if last != ' ' && last != '\n' && last != '"' {
			b.WriteByte(' ')
		}
	}
	b.WriteString(trimmed)
}
