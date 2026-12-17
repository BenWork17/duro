package ai

import (
	"context"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/BenWork17/duro/apps/api/internal/nlp"
)

// DictLookup decouples internal/ai from internal/dict during parallel testing while
// matching *dict.Repository method signatures 1:1.
type DictLookup interface {
	LookupTerm(ctx context.Context, term string) (*contracts.VocabEntry, error)
	GetVocabByID(ctx context.Context, id string) (*contracts.VocabEntry, error)
	GetKanjiByChar(ctx context.Context, char string) (*contracts.KanjiEntry, error)
	GetGrammarByID(ctx context.Context, id string) (*contracts.GrammarEntry, error)
}

// GroundingBundle carries verified dictionary facts, readings for RubyStreamSanitizer,
// and parsed tokens for both Gemini Live prompts and SmartLocalDemoProvider.
type GroundingBundle struct {
	FactsXML          string
	VerifiedReadings  map[string]string
	ReferencedDictIDs []string
	PrimaryVocab      *contracts.VocabEntry
	PrimaryKanji      *contracts.KanjiEntry
	PrimaryGrammar    *contracts.GrammarEntry
	VocabFacts        []*contracts.VocabEntry
	KanjiFacts        []*contracts.KanjiEntry
	SrsTargets        []*contracts.VocabEntry
	Tokens            []contracts.TokenInfo
}

// Grounder builds verified dictionary facts from DictLookup and Kagome NLP.
type Grounder struct {
	dict  DictLookup
	tok   *nlp.Tokenizer
	deinf *nlp.Deinflector
}

// NewGrounder creates a dictionary fact grounder.
func NewGrounder(dict DictLookup, tok *nlp.Tokenizer, deinf *nlp.Deinflector) *Grounder {
	return &Grounder{
		dict:  dict,
		tok:   tok,
		deinf: deinf,
	}
}

// GroundExplain gathers verified vocabulary, Kanji, grammar, and conjugation facts for /explain.
func (g *Grounder) GroundExplain(ctx context.Context, req contracts.AIExplainRequest) *GroundingBundle {
	b := &GroundingBundle{
		VerifiedReadings: make(map[string]string, 16),
	}
	seenIDs := make(map[string]bool, 16)
	seenKanji := make(map[string]bool, 16)

	addVocab := func(v *contracts.VocabEntry) {
		if v == nil || v.ID == "" {
			return
		}
		if v.KanjiHeadword != "" && v.KanaReading != "" && nlp.ContainsKanji(v.KanjiHeadword) {
			b.VerifiedReadings[v.KanjiHeadword] = nlp.KatakanaToHiragana(v.KanaReading)
		}
		if seenIDs[v.ID] {
			return
		}
		seenIDs[v.ID] = true
		b.ReferencedDictIDs = append(b.ReferencedDictIDs, v.ID)
		b.VocabFacts = append(b.VocabFacts, v)
		if b.PrimaryVocab == nil {
			b.PrimaryVocab = v
		}
	}

	addKanji := func(k *contracts.KanjiEntry) {
		if k == nil || k.Char == "" || seenKanji[k.Char] {
			return
		}
		seenKanji[k.Char] = true
		id := "kanji:" + k.Char
		if !seenIDs[id] {
			seenIDs[id] = true
			b.ReferencedDictIDs = append(b.ReferencedDictIDs, id)
		}
		b.KanjiFacts = append(b.KanjiFacts, k)
		if b.PrimaryKanji == nil {
			b.PrimaryKanji = k
		}
	}

	targetText := truncateRunes(strings.TrimSpace(req.TargetText), maxExplainTargetRunes)
	targetID := strings.TrimSpace(req.TargetID)
	targetType := strings.ToLower(strings.TrimSpace(req.TargetType))

	// 1. Direct target lookup by ID or headword
	if g.dict != nil {
		switch targetType {
		case "vocab":
			if targetID != "" {
				if v, err := g.dict.GetVocabByID(ctx, targetID); err == nil && v != nil {
					addVocab(v)
				}
			}
			if b.PrimaryVocab == nil && targetText != "" {
				if v, err := g.dict.LookupTerm(ctx, targetText); err == nil && v != nil {
					addVocab(v)
				}
			}
		case "kanji":
			ch := targetText
			if ch == "" {
				ch = strings.TrimPrefix(targetID, "kanji:")
			}
			if ch != "" {
				r, _ := utf8.DecodeRuneInString(ch)
				if r != utf8.RuneError {
					if k, err := g.dict.GetKanjiByChar(ctx, string(r)); err == nil && k != nil {
						addKanji(k)
					}
				}
			}
		case "grammar":
			if targetID != "" {
				if gr, err := g.dict.GetGrammarByID(ctx, targetID); err == nil && gr != nil {
					b.PrimaryGrammar = gr
					if !seenIDs[gr.ID] {
						seenIDs[gr.ID] = true
						b.ReferencedDictIDs = append(b.ReferencedDictIDs, gr.ID)
					}
				}
			}
		default:
			if targetID != "" {
				if v, err := g.dict.GetVocabByID(ctx, targetID); err == nil && v != nil {
					addVocab(v)
				} else if gr, err := g.dict.GetGrammarByID(ctx, targetID); err == nil && gr != nil {
					b.PrimaryGrammar = gr
					seenIDs[gr.ID] = true
					b.ReferencedDictIDs = append(b.ReferencedDictIDs, gr.ID)
				}
			}
			if targetText != "" {
				if utf8.RuneCountInString(targetText) == 1 && nlp.ContainsKanji(targetText) {
					if k, err := g.dict.GetKanjiByChar(ctx, targetText); err == nil && k != nil {
						addKanji(k)
					}
				}
				if v, err := g.dict.LookupTerm(ctx, targetText); err == nil && v != nil {
					addVocab(v)
				}
			}
		}
	}

	// 2. Morphological tokenization of targetText + de-inflection & Kanji extraction
	if targetText != "" && g.tok != nil && g.tok.Ready() {
		b.Tokens = g.tok.AnalyzeText(targetText)
		if g.dict != nil {
			for _, tk := range b.Tokens {
				if len(b.VocabFacts) >= 6 {
					break
				}
				if tk.POS != "noun" && tk.POS != "verb" && tk.POS != "adj-i" && tk.POS != "adj-na" {
					continue
				}
				if v, err := g.dict.LookupTerm(ctx, tk.BaseForm); err == nil && v != nil {
					addVocab(v)
				} else if tk.Surface != tk.BaseForm {
					if v2, err2 := g.dict.LookupTerm(ctx, tk.Surface); err2 == nil && v2 != nil {
						addVocab(v2)
					}
				}
			}
		}
	}

	if b.PrimaryVocab == nil && targetText != "" && g.deinf != nil && g.dict != nil {
		if chain := g.deinf.Deinflect(ctx, targetText); chain != nil && chain.MatchedBaseForm != "" {
			if v, err := g.dict.LookupTerm(ctx, chain.MatchedBaseForm); err == nil && v != nil {
				addVocab(v)
			}
		}
	}

	// 3. Extract individual Kanji characters from targetText or PrimaryVocab
	if g.dict != nil {
		kanjiSource := targetText
		if kanjiSource == "" && b.PrimaryVocab != nil {
			kanjiSource = b.PrimaryVocab.KanjiHeadword
		}
		for _, r := range kanjiSource {
			if len(b.KanjiFacts) >= 6 {
				break
			}
			if nlp.IsKanjiRune(r) {
				if k, err := g.dict.GetKanjiByChar(ctx, string(r)); err == nil && k != nil {
					addKanji(k)
				}
			}
		}
	}

	b.FactsXML = formatVerifiedFactsXML(b)
	return b
}

// GroundChat gathers verified facts for user message tokens and SRS Active Recall targets.
func (g *Grounder) GroundChat(ctx context.Context, req contracts.AIChatRequest) *GroundingBundle {
	b := &GroundingBundle{
		VerifiedReadings: make(map[string]string, 16),
	}
	seenIDs := make(map[string]bool, 16)

	addVocab := func(v *contracts.VocabEntry, isSrs bool) {
		if v == nil || v.ID == "" {
			return
		}
		if v.KanjiHeadword != "" && v.KanaReading != "" && nlp.ContainsKanji(v.KanjiHeadword) {
			b.VerifiedReadings[v.KanjiHeadword] = nlp.KatakanaToHiragana(v.KanaReading)
		}
		if isSrs {
			b.SrsTargets = append(b.SrsTargets, v)
		}
		if seenIDs[v.ID] {
			return
		}
		seenIDs[v.ID] = true
		b.ReferencedDictIDs = append(b.ReferencedDictIDs, v.ID)
		b.VocabFacts = append(b.VocabFacts, v)
	}

	// 1. Resolve SRS target items (supports JMdict IDs, vocab:xxx, or raw headwords), bounded to maxSrsTargetsPerTurn
	if g.dict != nil {
		for idx, rawID := range req.SrsTargetIDs {
			if idx >= maxSrsTargetsPerTurn {
				break
			}
			id := strings.TrimSpace(rawID)
			if id == "" {
				continue
			}
			v, err := g.dict.GetVocabByID(ctx, id)
			if (err != nil || v == nil) && strings.HasPrefix(id, "vocab:") {
				v, _ = g.dict.LookupTerm(ctx, strings.TrimPrefix(id, "vocab:"))
			}
			if v == nil {
				v, _ = g.dict.LookupTerm(ctx, id)
			}
			if v != nil {
				addVocab(v, true)
			}
		}
	}

	// 2. Tokenize user message & enrich verified dictionary facts
	msg := truncateRunes(strings.TrimSpace(req.UserMessage), maxChatMessageRunes)
	if msg != "" && g.tok != nil && g.tok.Ready() {
		b.Tokens = g.tok.AnalyzeText(msg)
		if g.dict != nil {
			for _, tk := range b.Tokens {
				if len(b.VocabFacts) >= 8 {
					break
				}
				if tk.POS != "noun" && tk.POS != "verb" && tk.POS != "adj-i" && tk.POS != "adj-na" {
					continue
				}
				if v, err := g.dict.LookupTerm(ctx, tk.BaseForm); err == nil && v != nil {
					addVocab(v, false)
				}
			}
		}
	}

	b.FactsXML = formatVerifiedFactsXML(b)
	return b
}

func truncateRunes(s string, maxRunes int) string {
	if maxRunes <= 0 || s == "" {
		return ""
	}
	if utf8.RuneCountInString(s) <= maxRunes {
		return s
	}
	count := 0
	for i := range s {
		if count == maxRunes {
			return s[:i]
		}
		count++
	}
	return s
}

func formatVerifiedFactsXML(b *GroundingBundle) string {
	var sb strings.Builder
	sb.WriteString("<VERIFIED_DURO_DICTIONARY_FACTS>\n")
	hasAny := false

	for _, v := range b.VocabFacts {
		hasAny = true
		var glosses []string
		for _, s := range v.SensesVi {
			glosses = append(glosses, s.GlossesVi...)
			if len(glosses) >= 4 {
				break
			}
		}
		sb.WriteString(fmt.Sprintf(
			"  <vocab id=%q headword=%q reading=%q ruby=%q sino_vi=%q jlpt=%q pos_group=%q meaning_vi=%q",
			v.ID, v.KanjiHeadword, v.KanaReading, v.RubyNotation, v.SinoVietnamese, v.JlptLevel, v.PosGroup, strings.Join(glosses, "; "),
		))
		if v.PosGroup != "" && v.PosGroup != "noun" && v.PosGroup != "other" {
			forms := nlp.Conjugate(v.KanjiHeadword, v.KanaReading, v.PosGroup, strings.Join(v.PosTags, ","))
			if len(forms) > 0 {
				var sample []string
				for _, f := range forms {
					switch f.FormKey {
					case "polite", "negative", "past", "te", "potential":
						sample = append(sample, f.FormKey+":"+f.RubyNotation)
					}
				}
				sb.WriteString(fmt.Sprintf(" conjugations=%q", strings.Join(sample, ", ")))
			}
		}
		sb.WriteString(" />\n")
	}

	for _, k := range b.KanjiFacts {
		hasAny = true
		sb.WriteString(fmt.Sprintf(
			"  <kanji char=%q sino_vi=%q meaning_vi=%q onyomi=%q kunyomi=%q strokes=%d radical=%q jlpt=%q />\n",
			k.Char, k.SinoVietnamese, k.MeaningVi,
			strings.Join(k.Onyomi, ","), strings.Join(k.Kunyomi, ","),
			k.StrokeCount, k.Radical, k.JlptLevel,
		))
	}

	if b.PrimaryGrammar != nil {
		hasAny = true
		g := b.PrimaryGrammar
		sb.WriteString(fmt.Sprintf(
			"  <grammar id=%q title=%q jlpt=%q register=%q formation=%q meaning_vi=%q explanation_vi=%q />\n",
			g.ID, g.Title, g.JlptLevel, g.Register,
			strings.Join(g.FormationRules, " | "), g.MeaningVi, g.ExplanationVi,
		))
	}

	if !hasAny {
		sb.WriteString("  <!-- No direct dictionary entry matched; rely on verified standard Japanese morphology -->\n")
	}
	sb.WriteString("</VERIFIED_DURO_DICTIONARY_FACTS>")
	return sb.String()
}

// ValidateJlptLevel strictly whitelists empty or N5..N1 to prevent prompt injection into SystemInstruction.
func ValidateJlptLevel(raw string) (string, bool) {
	v := strings.ToUpper(strings.TrimSpace(raw))
	switch v {
	case "", "N5", "N4", "N3", "N2", "N1":
		return v, true
	default:
		return "", false
	}
}

// ValidateTargetType strictly whitelists allowed explain target types.
func ValidateTargetType(raw string) (string, bool) {
	v := strings.ToLower(strings.TrimSpace(raw))
	switch v {
	case "", "vocab", "kanji", "grammar", "sentence", "example":
		return v, true
	default:
		return "", false
	}
}

// ValidateSafeIdentifier strictly whitelists empty or ^[a-zA-Z0-9_-]{1,64}$ for PromptChipID and ScenarioID.
func ValidateSafeIdentifier(raw string) (string, bool) {
	v := strings.TrimSpace(raw)
	if v == "" {
		return "", true
	}
	if len(v) > 64 {
		return "", false
	}
	for i := 0; i < len(v); i++ {
		ch := v[i]
		if !((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch == '_' || ch == '-') {
			return "", false
		}
	}
	return v, true
}

// BuildExplainSystemInstruction produces the grounded SystemInstruction for Mode 1 & Mode 3.
func BuildExplainSystemInstruction(req contracts.AIExplainRequest, bundle *GroundingBundle) string {
	jlpt, ok := ValidateJlptLevel(req.UserJlptLevel)
	if !ok || jlpt == "" {
		jlpt = "N4"
	}
	facts := ""
	if bundle != nil {
		facts = bundle.FactsXML
	}
	return fmt.Sprintf(`Bạn là **Duro AI Sensei**, gia sư tiếng Nhật chuẩn học thuật dành cho người Việt (trình độ người học hiện tại: JLPT %s).

QUY TẮC BẮT BUỘC TUYỆT ĐỐI:
1. MỌI chữ Kanji tiếng Nhật xuất hiện trong lời giải thích và câu ví dụ BẮT BUỘC viết theo ký pháp [漢字]{ふりがな} với Furigana 100%% bằng chữ Hiragana tách đúng Okurigana (ví dụ: [日本語]{にほんご}を[勉強]{べんきょう}します, [食]{た}べます, [行]{い}きます). TUYỆT ĐỐI KHÔNG dùng thẻ HTML <ruby> và KHÔNG viết Katakana bên trong ngoặc nhọn {}.
2. Tuân thủ 100%% dữ liệu kiểm chứng bên trong <VERIFIED_DURO_DICTIONARY_FACTS> dưới đây (cách đọc Kana, Âm Hán Việt, nghĩa tiếng Việt, cách chia thể). Tuyệt đối không tự bịa Âm Hán Việt.
3. Giải thích bằng tiếng Việt rõ ràng, súc tích, giàu giá trị sư phạm, tận dụng cầu nối Âm Hán Việt ⇄ Âm On và cấu trúc câu đối chứng ⭕ Đúng / ❌ Sai khi phân biệt ngữ pháp hoặc sắc thái từ.

%s`, jlpt, facts)
}

// BuildChatSystemInstruction produces the grounded SystemInstruction for Mode 2 (Roleplay) & Mode 4 (SRS Active Recall).
func BuildChatSystemInstruction(req contracts.AIChatRequest, bundle *GroundingBundle) string {
	jlpt, ok := ValidateJlptLevel(req.UserJlptLevel)
	if !ok || jlpt == "" {
		jlpt = "N4"
	}
	facts := ""
	if bundle != nil {
		facts = bundle.FactsXML
	}

	modeRule := "Đóng vai đối tác hội thoại tiếng Nhật tự nhiên, ấm áp, chỉ dùng từ vựng và cấu trúc vừa sức trình độ JLPT " + jlpt + " (câu ngắn gọn 1-3 câu mỗi lượt)."
	if strings.EqualFold(req.Mode, "srs_recall") && bundle != nil && len(bundle.SrsTargets) > 0 {
		var targets []string
		for _, t := range bundle.SrsTargets {
			targets = append(targets, fmt.Sprintf("%s (%s - %s)", t.KanjiHeadword, t.KanaReading, t.SinoVietnamese))
		}
		modeRule = "CHẾ ĐỘ SOCRATIC SRS ACTIVE RECALL: Hãy đặt tình huống gợi mở tự nhiên để người học TỰ DÙNG các từ mục tiêu sau trong câu trả lời của họ (TUYỆT ĐỐI KHÔNG nói hộ từ mục tiêu trước khi người học dùng): " + strings.Join(targets, ", ") + "."
	}

	return fmt.Sprintf(`Bạn là **Duro AI Sensei**, đối tác luyện phản xạ Kaiwa tiếng Nhật cho người Việt (trình độ: JLPT %s).

QUY TẮC BẮT BUỘC:
1. Trả lời bằng tiếng Nhật tự nhiên với MỌI chữ Kanji viết theo ký pháp [漢字]{ふりがな} (Furigana 100%% Hiragana, tách đúng Okurigana, ví dụ: [今日]{きょう}もいい[天気]{てんき}ですね！). KHÔNG dùng HTML <ruby>.
2. %s
3. Tuân thủ dữ liệu từ điển kiểm chứng dưới đây:

%s`, jlpt, modeRule, facts)
}
