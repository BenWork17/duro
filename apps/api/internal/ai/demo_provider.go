package ai

import (
	"context"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/BenWork17/duro/apps/api/internal/nlp"
)

// SmartLocalDemoProvider synthesizes verified 3-phase NDJSON streams using Duro's
// local DictLookup, Kagome v2 morphological analyzer, 15-form Conjugator, and
// De-inflector whenever GEMINI_API_KEY is absent or a live API call fails at runtime.
type SmartLocalDemoProvider struct {
	tok   *nlp.Tokenizer
	deinf *nlp.Deinflector
}

// NewSmartLocalDemoProvider constructs the local pedagogical fallback engine.
func NewSmartLocalDemoProvider(tok *nlp.Tokenizer, deinf *nlp.Deinflector) *SmartLocalDemoProvider {
	return &SmartLocalDemoProvider{
		tok:   tok,
		deinf: deinf,
	}
}

// BuildExplainEvents generates a complete 3-phase NDJSON event list for /explain
// (Mode 1 Micro-Tutor / Deep Translate & Mode 3 3-Layer Register Checker).
func (p *SmartLocalDemoProvider) BuildExplainEvents(
	ctx context.Context,
	req contracts.AIExplainRequest,
	bundle *GroundingBundle,
	fallbackNoticeVi string,
) []contracts.AIStreamEvent {
	if ctx == nil {
		ctx = context.Background()
	}
	var events []contracts.AIStreamEvent

	notice := fallbackNoticeVi
	if notice == "" {
		notice = "Đang hoạt động ở chế độ Gia sư Cục bộ Duro (dựa trên Từ điển chuẩn & Kagome NLP — không tốn hạn mức API)."
	}
	events = append(events, contracts.AIStreamEvent{
		Type:        "demo_notice",
		BackendMode: string(ModeLocalDemo),
		DetailVi:    notice,
	})

	mode := strings.ToLower(strings.TrimSpace(req.Mode))
	if mode == "register_check" {
		return append(events, p.buildRegisterCheckEvents(req, bundle)...)
	}

	// Phase 1: turn_evaluation
	events = append(events, contracts.AIStreamEvent{
		Type:        "turn_evaluation",
		BackendMode: string(ModeLocalDemo),
		CacheHit:    false,
	})

	// Phase 2: reply_delta chunks
	fullBody, translationVi, chips := p.composeMicroTutorBody(ctx, req, bundle)
	for _, chunk := range splitPedagogicalChunks(fullBody) {
		events = append(events, contracts.AIStreamEvent{
			Type:      "reply_delta",
			DeltaText: chunk,
		})
	}

	// Phase 3: turn_metadata
	var refs []string
	if bundle != nil {
		refs = bundle.ReferencedDictIDs
	}
	events = append(events, contracts.AIStreamEvent{
		Type:              "turn_metadata",
		BackendMode:       string(ModeLocalDemo),
		TranslationVi:     translationVi,
		FollowUpChips:     chips,
		ReferencedDictIDs: refs,
	})
	return events
}

// BuildChatEvents generates a complete 3-phase NDJSON event list for /chat
// (Mode 2 JLPT Scenario Roleplay & Mode 4 SRS Active Recall).
func (p *SmartLocalDemoProvider) BuildChatEvents(
	ctx context.Context,
	req contracts.AIChatRequest,
	bundle *GroundingBundle,
	fallbackNoticeVi string,
) []contracts.AIStreamEvent {
	if ctx == nil {
		ctx = context.Background()
	}
	var events []contracts.AIStreamEvent

	notice := fallbackNoticeVi
	if notice == "" {
		notice = "Đang luyện hội thoại với Gia sư Cục bộ Duro (Smart Local Kaiwa Engine)."
	}
	events = append(events, contracts.AIStreamEvent{
		Type:        "demo_notice",
		BackendMode: string(ModeLocalDemo),
		DetailVi:    notice,
	})

	var tokens []contracts.TokenInfo
	if bundle != nil && len(bundle.Tokens) > 0 {
		tokens = bundle.Tokens
	} else if p.tok != nil && p.tok.Ready() && strings.TrimSpace(req.UserMessage) != "" {
		tokens = p.tok.AnalyzeText(req.UserMessage)
	}

	fix, score := EvaluateLearnerSentence(req.UserMessage, tokens)
	mode := strings.ToLower(strings.TrimSpace(req.Mode))

	if mode == "srs_recall" {
		return append(events, p.buildSrsRecallTurn(ctx, req, bundle, tokens, fix, score)...)
	}
	return append(events, p.buildRoleplayTurn(req, bundle, tokens, fix, score)...)
}

func (p *SmartLocalDemoProvider) composeMicroTutorBody(
	ctx context.Context,
	req contracts.AIExplainRequest,
	bundle *GroundingBundle,
) (body string, translationVi string, chips []string) {
	targetType := strings.ToLower(strings.TrimSpace(req.TargetType))
	chip := strings.ToLower(strings.TrimSpace(req.PromptChipID))
	targetText := strings.TrimSpace(req.TargetText)
	jlpt := strings.ToUpper(strings.TrimSpace(req.UserJlptLevel))
	if jlpt == "" {
		jlpt = "N4"
	}

	// 1. Kanji Deep Breakdown (Phonetic Series + Sino-Vietnamese bridge)
	if (targetType == "kanji" || (utf8.RuneCountInString(targetText) == 1 && nlp.ContainsKanji(targetText))) &&
		bundle != nil && bundle.PrimaryKanji != nil {
		k := bundle.PrimaryKanji
		var sb strings.Builder
		sb.WriteString(fmt.Sprintf("### Phân tích Hán tự **%s** — Âm Hán Việt: **%s**\n\n", k.Char, k.SinoVietnamese))
		sb.WriteString(fmt.Sprintf("- **Ý nghĩa cốt lõi:** %s (%d nét", k.MeaningVi, k.StrokeCount))
		if k.Radical != "" {
			sb.WriteString(fmt.Sprintf(", bộ thủ **%s** %s", k.Radical, k.RadicalNameVi))
		}
		sb.WriteString(").\n")
		if len(k.Onyomi) > 0 || len(k.Kunyomi) > 0 {
			sb.WriteString(fmt.Sprintf("- **Âm On:** `%s` · **Âm Kun:** `%s`\n",
				strings.Join(k.Onyomi, "、"), strings.Join(k.Kunyomi, "、")))
		}
		if rule := explainSinoViToOnRule(k.SinoVietnamese, k.Onyomi); rule != "" {
			sb.WriteString("- **Quy tắc chuyển âm Hán Việt ⇄ Âm On:** " + rule + "\n")
		}
		if k.MnemonicVi != "" {
			sb.WriteString("- **Câu chuyện ghi nhớ (Mnemonic):** " + k.MnemonicVi + "\n")
		}
		if k.PhoneticFamily != nil {
			pf := k.PhoneticFamily
			sb.WriteString(fmt.Sprintf("- **Họ Thanh phù `%s` (%s → %s):** %s (Chữ cùng họ: `%s`).\n",
				pf.PhoneticRoot, pf.RootSinoVi, pf.PrimaryOnyomi, pf.RuleSummaryVi, strings.Join(pf.SiblingChars, ", ")))
		}
		if len(k.ConfusableTwins) > 0 {
			tw := k.ConfusableTwins[0]
			sb.WriteString(fmt.Sprintf("- **Cảnh báo Kanji sinh đôi dễ nhầm:** Phân biệt **%s** (%s) với **%s** (%s — %s): %s\n",
				k.Char, k.SinoVietnamese, tw.TwinChar, tw.TwinSinoVi, tw.TwinMeaningVi, tw.DistinctionTip))
		}
		return sb.String(), k.MeaningVi, []string{
			"Mẹo nhớ âm On từ Hán Việt",
			"Các chữ Kanji dễ nhìn nhầm",
			"Từ ghép hay ra thi JLPT",
		}
	}

	// 2. Grammar Entry & Contrast Matrix
	if (targetType == "grammar" || (bundle != nil && bundle.PrimaryGrammar != nil)) && bundle.PrimaryGrammar != nil {
		g := bundle.PrimaryGrammar
		var sb strings.Builder
		title := g.RubyTitle
		if title == "" {
			title = g.Title
		}
		sb.WriteString(fmt.Sprintf("### Cấu trúc ngữ pháp **%s** (%s)\n\n", title, g.JlptLevel))
		sb.WriteString(fmt.Sprintf("- **Ý nghĩa:** %s\n", g.MeaningVi))
		if len(g.FormationRules) > 0 {
			sb.WriteString(fmt.Sprintf("- **Cách nối chuẩn:** `%s`\n", strings.Join(g.FormationRules, " / ")))
		}
		sb.WriteString(fmt.Sprintf("- **Bản chất & Sắc thái:** %s\n", g.ExplanationVi))
		if g.CommonMistakeVi != "" {
			sb.WriteString(fmt.Sprintf("- **⚠️ Bẫy lỗi sai người Việt hay gặp:** %s\n", g.CommonMistakeVi))
		}
		if len(g.Examples) > 0 {
			sb.WriteString("\n**Ví dụ thực tế:**\n")
			for i, ex := range g.Examples {
				if i >= 2 {
					break
				}
				sb.WriteString(fmt.Sprintf("- ⭕ %s — *%s*\n", SanitizeRubyString(ex.JpRuby, bundle.VerifiedReadings), ex.ViText))
			}
		}
		return sb.String(), g.MeaningVi, []string{
			"So sánh với mẫu ngữ pháp dễ nhầm",
			"Khi nào KHÔNG được dùng mẫu này?",
			"Đặt ví dụ hội thoại thực tế",
		}
	}

	// 3. Vocabulary Entry Deep Tutor
	if bundle != nil && bundle.PrimaryVocab != nil && targetType != "sentence" && req.Mode != "deep_translate" {
		v := bundle.PrimaryVocab
		var sb strings.Builder
		rubyHw := v.RubyNotation
		if rubyHw == "" {
			_, rubyHw = nlp.AlignOkuriganaRuby(v.KanjiHeadword, v.KanaReading)
		}
		sb.WriteString(fmt.Sprintf("### Từ vựng **%s**", rubyHw))
		if v.SinoVietnamese != "" {
			sb.WriteString(fmt.Sprintf(" — Hán Việt: **%s**", v.SinoVietnamese))
		}
		if v.JlptLevel != "" {
			sb.WriteString(fmt.Sprintf(" (%s)", v.JlptLevel))
		}
		sb.WriteString("\n\n")

		var meanings []string
		for _, s := range v.SensesVi {
			meanings = append(meanings, strings.Join(s.GlossesVi, ", "))
			if s.UsageNoteVi != "" {
				sb.WriteString("- **Sắc thái sử dụng:** " + s.UsageNoteVi + "\n")
			}
		}
		meaningSummary := strings.Join(meanings, "; ")
		sb.WriteString(fmt.Sprintf("- **Nghĩa cốt lõi:** %s\n", meaningSummary))

		if v.TransitivityPair != nil {
			tp := v.TransitivityPair
			_, tpRuby := nlp.AlignOkuriganaRuby(tp.Headword, tp.KanaReading)
			sb.WriteString(fmt.Sprintf("- **Cặp Tự / Tha động từ:** Đối ứng với **%s** (*%s*). Hãy chú ý trợ từ đi kèm (`〜が` cho tự động từ vs `〜を` cho tha động từ)!\n",
				tpRuby, tp.ShortGlossVi))
		}
		if len(v.Synonyms) > 0 || strings.Contains(chip, "synonym") {
			var syns []string
			for _, syn := range v.Synonyms {
				_, sr := nlp.AlignOkuriganaRuby(syn.Headword, syn.KanaReading)
				note := syn.ShortGlossVi
				if syn.RelationNoteVi != "" {
					note += " — " + syn.RelationNoteVi
				}
				syns = append(syns, fmt.Sprintf("**%s** (%s)", sr, note))
			}
			if len(syns) > 0 {
				sb.WriteString("- **Phân biệt từ gần nghĩa:** " + strings.Join(syns, "; ") + "\n")
			}
		}
		if len(v.Collocations) > 0 {
			sb.WriteString("- **Cụm từ đi kèm tự nhiên (Collocations):** `" + strings.Join(v.Collocations, "` · `") + "`\n")
		}
		if v.PosGroup != "" && v.PosGroup != "noun" && v.PosGroup != "other" {
			forms := nlp.Conjugate(v.KanjiHeadword, v.KanaReading, v.PosGroup, "")
			if len(forms) >= 5 {
				var highlights []string
				for _, f := range forms {
					switch f.FormKey {
					case "polite", "negative", "te", "past", "potential":
						highlights = append(highlights, fmt.Sprintf("%s: %s", f.LabelJp, f.RubyNotation))
					}
				}
				sb.WriteString("- **Chia thể trọng tâm:** " + strings.Join(highlights, " · ") + "\n")
			}
		}
		if len(v.SensesVi) > 0 && len(v.SensesVi[0].Examples) > 0 {
			ex := v.SensesVi[0].Examples[0]
			sb.WriteString(fmt.Sprintf("\n**Câu mẫu (%s):**\n- %s\n  → *%s*\n", jlpt, ex.JpRuby, ex.ViText))
		}
		return sb.String(), meaningSummary, []string{
			"Phân biệt từ đồng nghĩa",
			"Cụm từ đi kèm (Collocations)",
			"Đặt 3 câu ví dụ theo cấp " + jlpt,
		}
	}

	// 4. Sentence SOV Decomposition / JLPT Question / Deep Translate
	var sb strings.Builder
	if targetText == "" {
		targetText = "日本語を勉強しています。"
	}
	var tokens []contracts.TokenInfo
	if bundle != nil && len(bundle.Tokens) > 0 {
		tokens = bundle.Tokens
	} else if p.tok != nil && p.tok.Ready() {
		tokens = p.tok.AnalyzeText(targetText)
	}

	var rubySentence strings.Builder
	var clauseNotes []string
	for _, tk := range tokens {
		rubySentence.WriteString(tk.RubyNotation)
		switch tk.POS {
		case "particle":
			clauseNotes = append(clauseNotes, fmt.Sprintf("- Trợ từ **`%s`**: %s", tk.Surface, explainParticleRoleVi(tk.Surface)))
		case "verb", "adj-i", "adj-na":
			if tk.BaseForm != tk.Surface {
				clauseNotes = append(clauseNotes, fmt.Sprintf("- Vị ngữ/Từ chia **`%s`** → nguyên mẫu **`%s`** (%s)", tk.RubyNotation, tk.BaseForm, tk.ReadingHira))
			}
		}
	}

	sb.WriteString(fmt.Sprintf("### Phân tích cấu trúc câu (%s)\n\n", jlpt))
	sb.WriteString(fmt.Sprintf("**Câu gắn Furigana chuẩn:** %s\n\n", rubySentence.String()))
	if p.deinf != nil {
		if chain := p.deinf.Deinflect(ctx, targetText); chain != nil && len(chain.ChainVi) > 0 {
			sb.WriteString(fmt.Sprintf("- **Chuỗi biến đổi hình thái:** %s\n", strings.Join(chain.ChainVi, " → ")))
		}
	}
	if len(clauseNotes) > 0 {
		sb.WriteString("**Mổ xẻ thành phần câu (SOV):**\n")
		limit := min(5, len(clauseNotes))
		for i := 0; i < limit; i++ {
			sb.WriteString(clauseNotes[i] + "\n")
		}
	}
	if bundle != nil && len(bundle.VocabFacts) > 0 {
		sb.WriteString("\n**Từ khóa từ điển trong câu:**\n")
		for _, vf := range bundle.VocabFacts {
			gloss := ""
			if len(vf.SensesVi) > 0 && len(vf.SensesVi[0].GlossesVi) > 0 {
				gloss = vf.SensesVi[0].GlossesVi[0]
			}
			sb.WriteString(fmt.Sprintf("- **%s** (%s): %s\n", vf.RubyNotation, vf.SinoVietnamese, gloss))
		}
	}
	if req.CustomQuestionVi != "" {
		sb.WriteString(fmt.Sprintf("\n**Giải đáp câu hỏi của bạn (*%s*):** Hãy xác định vị ngữ đứng cuối câu trước, sau đó nhìn ngược lên các trợ từ `は/が` (chủ đề/chủ ngữ) và `を/に/で` để nắm trọn khung nghĩa mà không bị rối mệnh đề phụ.\n", req.CustomQuestionVi))
	}

	return sb.String(), "Phân tích cấu trúc SOV & trợ từ tiếng Nhật", []string{
		"Giải thích từng trợ từ trong câu",
		"Chấm văn phong 3 lớp (Tameguchi / Teineigo / Keigo)",
		"Rút gọn về câu N5 dễ hiểu hơn",
	}
}

// buildRegisterCheckEvents implements Mode 3: 3-Layer Grammar Diff, Naturalness 0-100 & Tameguchi/Teineigo/Keigo.
func (p *SmartLocalDemoProvider) buildRegisterCheckEvents(
	req contracts.AIExplainRequest,
	bundle *GroundingBundle,
) []contracts.AIStreamEvent {
	text := strings.TrimSpace(req.TargetText)
	if text == "" {
		text = "この本を確認してください。"
	}
	var tokens []contracts.TokenInfo
	if bundle != nil && len(bundle.Tokens) > 0 {
		tokens = bundle.Tokens
	} else if p.tok != nil && p.tok.Ready() {
		tokens = p.tok.AnalyzeText(text)
	}

	fix, score := EvaluateLearnerSentence(text, tokens)
	variants := BuildThreeRegisterVariants(text, tokens, fix)

	evalEvt := contracts.AIStreamEvent{
		Type:             "turn_evaluation",
		BackendMode:      string(ModeLocalDemo),
		CacheHit:         false,
		GrammarFix:       fix,
		NaturalnessScore: &score,
		RegisterVariants: variants,
	}

	var sb strings.Builder
	sb.WriteString(fmt.Sprintf("### Chấm Văn phong 3 Lớp — Độ tự nhiên: **%d/100**\n\n", score))
	if fix != nil && fix.HasError {
		sb.WriteString(fmt.Sprintf("- **🔧 Sửa lỗi ngữ pháp/văn phong:** %s\n- **Lý do:** %s\n\n", fix.CorrectedRubyText, fix.ShortReasonVi))
	} else {
		sb.WriteString("- **✅ Ngữ pháp & Trợ từ:** Câu của bạn đúng ngữ pháp chuẩn mực!\n\n")
	}
	sb.WriteString("**So sánh 3 thanh ghi (Register):**\n")
	for _, vr := range variants {
		sb.WriteString(fmt.Sprintf("- **%s:** %s — *%s*\n", vr.LabelVi, vr.JapaneseRubyText, vr.NuanceNoteVi))
	}

	var out []contracts.AIStreamEvent
	out = append(out, evalEvt)
	for _, chunk := range splitPedagogicalChunks(sb.String()) {
		out = append(out, contracts.AIStreamEvent{
			Type:      "reply_delta",
			DeltaText: chunk,
		})
	}
	var refs []string
	if bundle != nil {
		refs = bundle.ReferencedDictIDs
	}
	out = append(out, contracts.AIStreamEvent{
		Type:              "turn_metadata",
		BackendMode:       string(ModeLocalDemo),
		RegisterVariants:  variants,
		FollowUpChips:     []string{"Khi nào dùng 尊敬語 vs 謙譲語?", "Viết thành email công sở Nhật"},
		ReferencedDictIDs: refs,
	})
	return out
}

// buildRoleplayTurn implements Mode 2: Scenario Roleplay (N5-N1) with 3 Mission grading & 3 Suggested Replies.
func (p *SmartLocalDemoProvider) buildRoleplayTurn(
	req contracts.AIChatRequest,
	bundle *GroundingBundle,
	tokens []contracts.TokenInfo,
	fix *contracts.AIGrammarFix,
	score int,
) []contracts.AIStreamEvent {
	completedIDs := evaluateCompletedMissions(req.UserMessage, tokens, req.Missions, len(req.History))
	scenario := strings.ToLower(strings.TrimSpace(req.ScenarioID))
	jlpt := strings.ToUpper(strings.TrimSpace(req.UserJlptLevel))
	if jlpt == "" {
		jlpt = "N5"
	}

	replyRuby, transVi, suggestions := pickScenarioTurn(scenario, jlpt, req.UserMessage, req.Missions, completedIDs)

	evalEvt := contracts.AIStreamEvent{
		Type:                "turn_evaluation",
		BackendMode:         string(ModeLocalDemo),
		GrammarFix:          fix,
		NaturalnessScore:    &score,
		CompletedMissionIDs: completedIDs,
	}

	var out []contracts.AIStreamEvent
	out = append(out, evalEvt)
	for _, chunk := range splitPedagogicalChunks(replyRuby) {
		out = append(out, contracts.AIStreamEvent{
			Type:      "reply_delta",
			DeltaText: chunk,
		})
	}
	var refs []string
	if bundle != nil {
		refs = bundle.ReferencedDictIDs
	}
	out = append(out, contracts.AIStreamEvent{
		Type:              "turn_metadata",
		BackendMode:       string(ModeLocalDemo),
		TranslationVi:     transVi,
		SuggestedReplies:  suggestions,
		FollowUpChips:     []string{"Giải thích ngữ pháp câu vừa rồi", "Cách nói lịch sự hơn"},
		ReferencedDictIDs: refs,
	})
	return out
}

// buildSrsRecallTurn implements Mode 4: Socratic SRS Active Recall without spoiling target words.
func (p *SmartLocalDemoProvider) buildSrsRecallTurn(
	ctx context.Context,
	req contracts.AIChatRequest,
	bundle *GroundingBundle,
	tokens []contracts.TokenInfo,
	fix *contracts.AIGrammarFix,
	score int,
) []contracts.AIStreamEvent {
	matchedIDs := matchSrsTargetsInMessage(ctx, req.UserMessage, tokens, req.SrsTargetIDs, bundle, p.deinf)

	// Find first remaining un-matched target to elicit Socratically without spoiling its Kanji/Kana!
	var nextTarget *contracts.VocabEntry
	matchedSet := make(map[string]bool, len(matchedIDs))
	for _, id := range matchedIDs {
		matchedSet[id] = true
	}
	if bundle != nil {
		for _, st := range bundle.SrsTargets {
			if !matchedSet[st.ID] && !matchedSet[st.KanjiHeadword] {
				nextTarget = st
				break
			}
		}
	}

	var replyRuby, transVi string
	var suggestions []contracts.AISuggestedReply

	if len(matchedIDs) > 0 && nextTarget == nil {
		replyRuby = "すばらしいですね！[今日]{きょう}の[目標]{もくひょう}の[言葉]{ことば}をとても[自然]{しぜん}に[使]{つか}えましたね。[次]{つぎ}もこの[調子]{ちょうし}で[頑張]{がんば}りましょう！"
		transVi = "Tuyệt vời lắm! Bạn đã vận dụng từ mục tiêu hôm nay rất tự nhiên. Hãy tiếp tục phát huy phong độ này nhé!"
		suggestions = []contracts.AISuggestedReply{
			{Level: "basic", LabelVi: "Cảm ơn Sensei", JapaneseRubyText: "ありがとうございます！"},
			{Level: "standard", LabelVi: "Muốn đặt thêm 1 câu nữa", JapaneseRubyText: "もう[一]{ひと}つ[例文]{れいぶん}を[作]{つく}ってもいいですか？"},
			{Level: "native", LabelVi: "Tự nhiên", JapaneseRubyText: "おかげさまで[自信]{じしん}がつきました！"},
		}
	} else if nextTarget != nil {
		glossVi := "ý nghĩa mục tiêu trong sổ tay"
		if len(nextTarget.SensesVi) > 0 && len(nextTarget.SensesVi[0].GlossesVi) > 0 {
			glossVi = nextTarget.SensesVi[0].GlossesVi[0]
		}
		// Socratic question: hints the situation in Japanese + Vietnamese meaning without spoiling nextTarget!
		replyRuby = "いい[調子]{ちょうし}ですね！では、[次]{つぎ}のシチュエーションです。[難]{むずか}しい[問題]{もんだい}があったとき、あなたはどうしますか？（ヒント：「" + glossVi + "」という[意味]{いみ}の[言葉]{ことば}を[使]{つか}ってみましょう！）"
		transVi = fmt.Sprintf("Nhịp độ tốt lắm! Tình huống tiếp theo nhé: Khi gặp vấn đề khó, bạn sẽ làm thế nào? (Gợi ý Socratic: Hãy tự đặt câu dùng từ mang nghĩa \"%s\" trên thanh nhiệm vụ!)", glossVi)
		// Mask target word in suggested reply frames so Socratic recall is never spoiled.
		const maskedTarget = "＿＿＿"
		suggestions = []contracts.AISuggestedReply{
			{Level: "basic", LabelVi: "Khung câu ngắn gọn", JapaneseRubyText: maskedTarget + "と[思]{おも}います。"},
			{Level: "standard", LabelVi: "Khung câu đầy đủ ngữ cảnh", JapaneseRubyText: "[先生]{せんせい}と[一緒]{いっしょ}に" + maskedTarget + "ことにします。"},
			{Level: "native", LabelVi: "Khung câu tự nhiên", JapaneseRubyText: "まずは[落]{お}ち[着]{つ}いて、" + maskedTarget + "ようにしています。"},
		}
	} else {
		replyRuby = "さあ、[今日]{きょう}の[復習]{ふくしゅう}をはじめましょう！[上]{うえ}のリストにある[言葉]{ことば}を[一]{ひと}つ[選]{えら}んで、[短]{みじか}い[文]{ぶん}を[作]{つく}ってみてください。"
		transVi = "Nào, hãy bắt đầu phiên kích hoạt trí nhớ hôm nay! Hãy chọn một từ trên thanh nhiệm vụ và tự đặt một câu ngắn nhé."
		suggestions = []contracts.AISuggestedReply{
			{Level: "basic", LabelVi: "Đặt câu với 勉強する", JapaneseRubyText: "[毎日]{まいにち}[日本語]{にほんご}を[勉強]{べんきょう}しています。"},
			{Level: "standard", LabelVi: "Đặt câu với 相談する", JapaneseRubyText: "[先生]{せんせい}に[相談]{そうだん}したいです。"},
			{Level: "native", LabelVi: "Đặt câu với 諦める", JapaneseRubyText: "[最後]{さいご}まで[諦]{あきら}めずに[頑張]{がんば}ります！"},
		}
	}

	evalEvt := contracts.AIStreamEvent{
		Type:                "turn_evaluation",
		BackendMode:         string(ModeLocalDemo),
		GrammarFix:          fix,
		NaturalnessScore:    &score,
		MatchedSrsTargetIDs: matchedIDs,
	}

	var out []contracts.AIStreamEvent
	out = append(out, evalEvt)
	for _, chunk := range splitPedagogicalChunks(replyRuby) {
		out = append(out, contracts.AIStreamEvent{
			Type:      "reply_delta",
			DeltaText: chunk,
		})
	}
	var refs []string
	if bundle != nil {
		refs = bundle.ReferencedDictIDs
	}
	out = append(out, contracts.AIStreamEvent{
		Type:              "turn_metadata",
		BackendMode:       string(ModeLocalDemo),
		TranslationVi:     transVi,
		SuggestedReplies:  suggestions,
		FollowUpChips:     []string{"Gợi ý trợ từ đi kèm", "Kiểm tra cách chia thể"},
		ReferencedDictIDs: refs,
	})
	return out
}

// EvaluateLearnerSentence checks common Vietnamese-learner Japanese grammar/register pitfalls.
func EvaluateLearnerSentence(text string, tokens []contracts.TokenInfo) (*contracts.AIGrammarFix, int) {
	trimmed := strings.TrimSpace(text)
	if trimmed == "" {
		return &contracts.AIGrammarFix{HasError: false}, 92
	}

	score := 92
	var fullRuby strings.Builder
	for _, tk := range tokens {
		fullRuby.WriteString(tk.RubyNotation)
	}
	baseRuby := fullRuby.String()
	if baseRuby == "" {
		baseRuby = trimmed
	}

	// Rule 1: Adj-i + でした mistake (e.g. 面白いでした -> 面白かったです; いいでした -> よかったです; note IPADIC splits でした into "でし" + "た")
	for i := 0; i+1 < len(tokens); i++ {
		if tokens[i].POS == "adj-i" && strings.HasSuffix(tokens[i].Surface, "い") {
			isDeshita := tokens[i+1].Surface == "でした" ||
				(i+2 < len(tokens) && tokens[i+1].Surface == "でし" && tokens[i+2].Surface == "た")
			if isDeshita {
				stemRuby := strings.TrimSuffix(tokens[i].RubyNotation, "い") + "かったです"
				if tokens[i].Surface == "いい" || strings.HasSuffix(tokens[i].Surface, "かっこいい") || strings.HasSuffix(tokens[i].Surface, "カッコいい") {
					stemRuby = strings.TrimSuffix(tokens[i].RubyNotation, "いい") + "よかったです"
				} else if tokens[i].RubyNotation == "[良]{い}い" {
					stemRuby = "[良]{よ}かったです"
				}
				fixed := strings.Replace(baseRuby, tokens[i].RubyNotation+"でした", stemRuby, 1)
				return &contracts.AIGrammarFix{
					HasError:          true,
					CorrectedRubyText: fixed,
					ShortReasonVi:     "Tính từ đuôi -i (" + tokens[i].Surface + ") chia quá khứ lịch sự là ～かったです, tuyệt đối không cộng trực tiếp với ～でした.",
				}, 68
			}
		}
	}

	// Rule 2: 先生を相談 / 友達を相談 particle mistake (を -> に/と)
	if strings.Contains(trimmed, "を相談") {
		fixed := strings.ReplaceAll(baseRuby, "を[相談]{そうだん}", "に[相談]{そうだん}")
		fixed = strings.ReplaceAll(fixed, "を相談", "に[相談]{そうだん}")
		return &contracts.AIGrammarFix{
			HasError:          true,
			CorrectedRubyText: fixed,
			ShortReasonVi:     "Động từ 相談する (thương lượng / hỏi ý kiến ai) đi với trợ từ に hoặc と, không dùng trợ từ を cho người được hỏi.",
		}, 72
	}

	// Rule 3: Transitivity mismatch ドアが開けた -> ドアが開いた
	if strings.Contains(trimmed, "が開け") {
		fixed := strings.ReplaceAll(baseRuby, "が[開]{あ}け", "が[開]{あ}い")
		return &contracts.AIGrammarFix{
			HasError:          true,
			CorrectedRubyText: fixed,
			ShortReasonVi:     "Với trợ từ chủ ngữ が (cửa tự mở), cần dùng tự động từ 開く (あく -> 開いた), hoặc đổi が thành を nếu có người mở (を開けた).",
		}, 70
	}

	// Rule 4: Textbook overuse of あなた
	if strings.Contains(trimmed, "あなた") {
		cleaned := strings.ReplaceAll(baseRuby, "あなたは", "")
		cleaned = strings.ReplaceAll(cleaned, "あなた", "[相手]{あいて}の[名前]{なまえ}さん")
		return &contracts.AIGrammarFix{
			HasError:          true,
			CorrectedRubyText: cleaned,
			ShortReasonVi:     "Trong tiếng Nhật tự nhiên, hạn chế gọi trực tiếp あなた; nên lược bỏ chủ ngữ hoặc gọi [Tên + さん].",
		}, 74
	}

	return &contracts.AIGrammarFix{HasError: false}, score
}

// BuildThreeRegisterVariants constructs Tameguchi, Teineigo, and Business Keigo variants.
func BuildThreeRegisterVariants(text string, tokens []contracts.TokenInfo, fix *contracts.AIGrammarFix) []contracts.AIRegisterVariant {
	var rubyBase strings.Builder
	for _, tk := range tokens {
		rubyBase.WriteString(tk.RubyNotation)
	}
	cleanRuby := rubyBase.String()
	if fix != nil && fix.HasError && fix.CorrectedRubyText != "" {
		cleanRuby = fix.CorrectedRubyText
	}
	if cleanRuby == "" {
		cleanRuby = text
	}

	stripped := strings.TrimRight(cleanRuby, "。！？!?")

	// Derive casual, polite, and business keigo endings cleanly
	tameguchi := stripped
	teineigo := stripped
	keigo := stripped

	switch {
	case strings.HasSuffix(stripped, "てください"):
		stem := strings.TrimSuffix(stripped, "てください")
		tameguchi = stem + "てね。"
		teineigo = stem + "てください。"
		keigo = "お[手数]{てすう}ですが、" + stem + "ていただけますでしょうか。"
	case strings.HasSuffix(stripped, "かったです"):
		stem := strings.TrimSuffix(stripped, "かったです")
		tameguchi = stem + "かったよ。"
		teineigo = stem + "かったです。"
		keigo = "[大変]{たいへん}" + stem + "かったです。"
	case strings.HasSuffix(stripped, "ますか"):
		stem := strings.TrimSuffix(stripped, "ますか")
		tameguchi = stem + "る？"
		teineigo = stem + "ますか。"
		keigo = "恐れ入りますが、" + stem + "ますでしょうか。"
	case strings.HasSuffix(stripped, "ました"):
		stem := strings.TrimSuffix(stripped, "ました")
		tameguchi = stem + "たよ。"
		teineigo = stem + "ました。"
		keigo = stem + "ましたことをご[報告]{ほうこく}[申]{もう}し[上]{あ}げます。"
	case strings.HasSuffix(stripped, "ます"):
		stem := strings.TrimSuffix(stripped, "ます")
		tameguchi = stem + "るよ。"
		teineigo = stem + "ます。"
		keigo = stem + "たく[存]{ぞん}じます。"
	case strings.HasSuffix(stripped, "です"):
		stem := strings.TrimSuffix(stripped, "です")
		tameguchi = stem + "だよ。"
		teineigo = stem + "です。"
		keigo = stem + "でございます。"
	default:
		tameguchi = stripped + "よ。"
		teineigo = stripped + "です。"
		keigo = "恐れ入りますが、" + stripped + "でございます。"
	}

	return []contracts.AIRegisterVariant{
		{
			Register:         "tameguchi",
			LabelVi:          "Thân mật (タメ口 — Bạn bè)",
			JapaneseRubyText: tameguchi,
			NuanceNoteVi:     "Dùng thể ngắn thân mật với bạn bè ngang tuổi hoặc người thân trong gia đình.",
		},
		{
			Register:         "teineigo",
			LabelVi:          "Lịch sự chuẩn (丁寧語 — です/ます)",
			JapaneseRubyText: teineigo,
			NuanceNoteVi:     "Thanh ghi an toàn, chuẩn mực trong đời sống hằng ngày và đồng nghiệp cùng cấp.",
		},
		{
			Register:         "keigo",
			LabelVi:          "Kính ngữ công sở (敬語 — Business)",
			JapaneseRubyText: keigo,
			NuanceNoteVi:     "Văn phong trang trọng dùng trong email công việc, báo cáo cấp trên hoặc giao tiếp khách hàng Nhật.",
		},
	}
}

func containsJapaneseScript(s string) bool {
	for _, r := range s {
		if (r >= 0x3040 && r <= 0x309F) || // Hiragana
			(r >= 0x30A0 && r <= 0x30FF) || // Katakana
			nlp.IsKanjiRune(r) {
			return true
		}
	}
	return false
}

func evaluateCompletedMissions(msg string, tokens []contracts.TokenInfo, missions []contracts.AIMissionItem, historyLen int) []string {
	if len(missions) == 0 || strings.TrimSpace(msg) == "" {
		return nil
	}
	hasJP := containsJapaneseScript(msg)
	msgNorm := strings.ToLower(msg)
	var tokenPool strings.Builder
	tokenPool.WriteString(msgNorm)
	contentTokens := 0
	for _, tk := range tokens {
		tokenPool.WriteByte(' ')
		tokenPool.WriteString(strings.ToLower(tk.BaseForm))
		tokenPool.WriteByte(' ')
		tokenPool.WriteString(tk.ReadingHira)
		if (tk.POS == "noun" || tk.POS == "verb" || tk.POS == "adj-i" || tk.POS == "adj-na") && containsJapaneseScript(tk.Surface) {
			contentTokens++
		}
	}
	hay := tokenPool.String()

	keywordGroups := []struct {
		viHints []string
		jpHints []string
	}{
		{[]string{"hâm nóng", "bento", "cơm"}, []string{"温", "あたため", "弁当", "べんとう", "お願い"}},
		{[]string{"túi", "đũa"}, []string{"袋", "ふくろ", "箸", "はし", "大丈夫", "けっこう", "いりません"}},
		{[]string{"paypay", "thanh toán", "thẻ", "qr"}, []string{"paypay", "ペイペイ", "カード", "支払", "しはら", "払", "はら", "qr"}},
		{[]string{"gọi món", "thực đơn", "menu"}, []string{"注文", "ちゅうもん", "メニュー", "ください", "ビール", "ラーメン"}},
		{[]string{"triệu chứng", "sốt", "đau"}, []string{"熱", "ねつ", "痛", "いた", "喉", "のど", "頭", "あたま", "風邪"}},
		{[]string{"ca làm", "đổi ca", "muộn", "nghỉ"}, []string{"シフト", "バイト", "遅", "おく", "休", "やす", "代", "かわ"}},
		{[]string{"địa chỉ", "bảo hiểm", "thủ tục"}, []string{"住所", "じゅうしょ", "保険", "ほけん", "手続", "てつづ", "届"}},
		{[]string{"giới thiệu", "kinh nghiệm", "ứng tuyển"}, []string{"申します", "もうします", "経験", "けいけん", "志望", "しぼう", "御社", "よろしく"}},
		{[]string{"báo cáo", "tiến độ", "xác nhận"}, []string{"報告", "ほうこく", "進捗", "しんちょく", "相談", "そうだん", "確認", "かくにん"}},
	}

	var completed []string
	for idx, m := range missions {
		if m.IsCompleted {
			completed = append(completed, m.ID)
			continue
		}
		lbl := strings.ToLower(m.LabelVi)
		matched := false
		matchedAnyGroupLabel := false
		for _, kg := range keywordGroups {
			labelHit := false
			for _, vh := range kg.viHints {
				if strings.Contains(lbl, vh) {
					labelHit = true
					matchedAnyGroupLabel = true
					break
				}
			}
			if labelHit {
				for _, jh := range kg.jpHints {
					if strings.Contains(hay, strings.ToLower(jh)) {
						matched = true
						break
					}
				}
			}
		}
		// Only allow progressive unlock for custom/unmapped mission labels when the learner writes
		// a genuine Japanese sentence with multiple content tokens — never auto-pass arbitrary strings.
		if !matched && !matchedAnyGroupLabel && hasJP && contentTokens >= 2 && idx <= historyLen/2 {
			matched = true
		}
		if matched {
			completed = append(completed, m.ID)
		}
	}
	return completed
}

func matchSrsTargetsInMessage(
	ctx context.Context,
	msg string,
	tokens []contracts.TokenInfo,
	rawIDs []string,
	bundle *GroundingBundle,
	deinf *nlp.Deinflector,
) []string {
	if strings.TrimSpace(msg) == "" {
		return nil
	}
	if ctx == nil {
		ctx = context.Background()
	}
	candidates := make(map[string]bool, 16)
	candidates[strings.TrimSpace(msg)] = true
	for _, tk := range tokens {
		candidates[tk.Surface] = true
		candidates[tk.BaseForm] = true
		candidates[tk.ReadingHira] = true
		if deinf != nil && ctx.Err() == nil {
			if ch := deinf.Deinflect(ctx, tk.Surface); ch != nil && ch.MatchedBaseForm != "" {
				candidates[ch.MatchedBaseForm] = true
			}
		}
	}

	var matched []string
	seen := make(map[string]bool)

	if bundle != nil {
		for _, st := range bundle.SrsTargets {
			stem := strings.TrimSuffix(st.KanjiHeadword, "する")
			if candidates[st.KanjiHeadword] || candidates[st.KanaReading] ||
				(stem != "" && (candidates[stem] || strings.Contains(msg, stem))) ||
				strings.Contains(msg, st.KanjiHeadword) {
				if !seen[st.ID] {
					seen[st.ID] = true
					matched = append(matched, st.ID)
				}
			}
		}
	}

	for _, id := range rawIDs {
		clean := strings.TrimPrefix(strings.TrimSpace(id), "vocab:")
		if clean != "" && !seen[id] && (candidates[clean] || strings.Contains(msg, clean)) {
			seen[id] = true
			matched = append(matched, id)
		}
	}
	return matched
}

func pickScenarioTurn(
	scenario, jlpt, userMsg string,
	missions []contracts.AIMissionItem,
	completed []string,
) (replyRuby string, transVi string, suggestions []contracts.AISuggestedReply) {
	switch {
	case strings.Contains(scenario, "konbini"):
		if len(completed) == 0 {
			return "いらっしゃいませ！お[弁当]{べんとう}は[温]{あたた}めますか？",
				"Xin chào quý khách! Cơm hộp Bento của bạn có cần hâm nóng không ạ?",
				[]contracts.AISuggestedReply{
					{Level: "basic", LabelVi: "Nhờ hâm nóng", JapaneseRubyText: "はい、お[願]{ねが}いします。"},
					{Level: "standard", LabelVi: "Lịch sự chuẩn N5", JapaneseRubyText: "お[弁当]{べんとう}を[温]{あたた}めてください。"},
					{Level: "native", LabelVi: "Tự nhiên kèm từ chối túi", JapaneseRubyText: "[温]{あたた}めてください。[袋]{ふくろ}はいりません。"},
				}
		}
		if len(completed) < 2 {
			return "かしこまりました。レジ[袋]{ぶくろ}はご[利用]{りよう}になりますか？お[箸]{はし}はおつけしますか？",
				"Vâng ạ. Quý khách có dùng túi nilon không ạ? Tôi bỏ kèm đũa cho quý khách nhé?",
				[]contracts.AISuggestedReply{
					{Level: "basic", LabelVi: "Không lấy túi, xin đũa", JapaneseRubyText: "[袋]{ふくろ}はいりません。お[箸]{はし}をください。"},
					{Level: "standard", LabelVi: "Xin 1 đôi đũa", JapaneseRubyText: "[袋]{ふくろ}は[大丈夫]{だいじょうぶ}です。お[箸]{はし}を[一膳]{いちぜん}お[願]{ねが}いします。"},
					{Level: "native", LabelVi: "Tự nhiên như người Nhật", JapaneseRubyText: "[袋]{ふくろ}は[結構]{けっこう}です。お[箸]{はし}だけお[願]{ねが}いします！"},
				}
		}
		return "ありがとうございます！お[会計]{かいけい}は[五百八十円]{ごひゃくはちじゅうえん}になります。お[支払]{しはら}い[方法]{ほうほう}はいかがなさいますか？",
			"Xin cảm ơn quý khách! Tổng thanh toán là 580 yên ạ. Quý khách muốn thanh toán bằng hình thức nào ạ?",
			[]contracts.AISuggestedReply{
				{Level: "basic", LabelVi: "Thanh toán PayPay", JapaneseRubyText: "PayPayでお[願]{ねが}いします。"},
				{Level: "standard", LabelVi: "Hỏi dùng PayPay được không", JapaneseRubyText: "PayPayで[払]{はら}ってもいいですか？"},
				{Level: "native", LabelVi: "Chuẩn người bản xứ", JapaneseRubyText: "PayPayで！バーコードを[読]{よ}み[取]{と}りますね。"},
			}

	case strings.Contains(scenario, "mensetsu") || strings.Contains(scenario, "hourensou") || jlpt == "N2" || jlpt == "N1":
		return "ご[丁寧]{ていねい}にご[説明]{せつめい}いただきありがとうございます。その[経験]{けいけん}を[今後]{こんご}のチームでどのように[活]{い}かせるとお[考]{かんが}えでしょうか？",
			"Cảm ơn bạn đã trình bày rất lịch sự. Bạn nghĩ mình có thể phát huy kinh nghiệm đó như thế nào trong đội ngũ sắp tới?",
			[]contracts.AISuggestedReply{
				{Level: "basic", LabelVi: "Lịch sự rõ ý", JapaneseRubyText: "[報連相]{ほうれんそう}を[大切]{たいせつ}にして[貢献]{こうけん}したいです。"},
				{Level: "standard", LabelVi: "Chuẩn phỏng vấn N2", JapaneseRubyText: "[前職]{ぜんしょく}の[開発]{かいはつ}[経験]{けいけん}を[活]{い}かし、お[客様]{きゃくさま}との[橋渡]{はしわた}しに[貢献]{こうけん}いたします。"},
				{Level: "native", LabelVi: "Kính ngữ chuyên nghiệp", JapaneseRubyText: "スピード[感]{かん}のある[報連相]{ほうれんそう}を[徹底]{てってい}し、[御社]{おんしゃ}のプロジェクトに[貢献]{こうけん}させていただきたく[存]{ぞん}じます。"},
			}

	default:
		_ = userMsg
		_ = missions
		return "なるほど、よくわかりました！とてもいい[表現]{ひょうげん}ですね。もう[少]{すこ}し[詳]{くわ}しく[教]{おし}えてもらえますか？",
			"Ra vậy, tôi hiểu rõ rồi! Cách diễn đạt của bạn rất tốt. Bạn có thể chia sẻ chi tiết thêm một chút được không?",
			[]contracts.AISuggestedReply{
				{Level: "basic", LabelVi: "Trả lời ngắn gọn", JapaneseRubyText: "はい、[毎日]{まいにち}[少]{すこ}しずつ[練習]{れんしゅう}しています。"},
				{Level: "standard", LabelVi: "Giải thích thêm lý do", JapaneseRubyText: "[日本]{にほん}で[働]{はたら}きたいので、[一生懸命]{いっしょうけんめい}[勉強]{べんきょう}しています。"},
				{Level: "native", LabelVi: "Tự nhiên như người Nhật", JapaneseRubyText: "[実]{じつ}は[来月]{らいげつ}テストがあるので、[今]{いま}すごく[頑張]{がんば}っているんです！"},
			}
	}
}

func explainSinoViToOnRule(sinoVi string, onyomi []string) string {
	sv := strings.ToUpper(strings.TrimSpace(sinoVi))
	if sv == "" {
		return ""
	}
	onStr := strings.Join(onyomi, "/")
	switch {
	case strings.HasSuffix(sv, "NG") || strings.HasSuffix(sv, "NH"):
		return fmt.Sprintf("Âm Hán Việt **%s** kết thúc bằng đuôi **`-NG / -NH`** → chuyển sang tiếng Nhật gần 90%% thành **trường âm `-Ō` hoặc `-EI`** (`%s`).", sv, onStr)
	case strings.HasSuffix(sv, "T"):
		return fmt.Sprintf("Âm Hán Việt **%s** kết thúc bằng âm nhập **`-T`** → chuyển sang Âm On sẽ có đuôi **`-TSU (つ)` hoặc `-CHI (ち)`** (`%s`), dễ biến thành âm ngắt `っ` khi ghép từ!", sv, onStr)
	case strings.HasSuffix(sv, "C") || strings.HasSuffix(sv, "CH"):
		return fmt.Sprintf("Âm Hán Việt **%s** kết thúc bằng âm nhập **`-C / -CH`** → chuyển sang Âm On có đuôi **`-KU (く)` hoặc `-KI (き)`** (`%s`).", sv, onStr)
	case strings.HasSuffix(sv, "M") || strings.HasSuffix(sv, "N"):
		return fmt.Sprintf("Âm Hán Việt **%s** kết thúc bằng **`-M / -N`** → 100%% chuyển thành **âm mũi `ん (-N)`** trong Âm On (`%s`)!", sv, onStr)
	case strings.HasSuffix(sv, "P"):
		return fmt.Sprintf("Âm Hán Việt **%s** kết thúc bằng **`-P`** → chuyển thành **trường âm `-Ō / -YŪ`** trong Âm On (`%s`).", sv, onStr)
	default:
		return fmt.Sprintf("Liên hệ trực tiếp giữa Âm Hán Việt **%s** và Âm On `%s` giúp nhớ nhanh từ ghép Hán Nhật.", sv, onStr)
	}
}

func explainParticleRoleVi(p string) string {
	switch p {
	case "は":
		return "Đánh dấu chủ đề chính của câu (đọc là `wa`)."
	case "が":
		return "Đánh dấu chủ ngữ trực tiếp hoặc thông tin tiêu điểm mới."
	case "を":
		return "Đánh dấu tân ngữ trực tiếp chịu tác động của tha động từ (đọc là `o`)."
	case "に":
		return "Chỉ thời điểm cụ thể, đích đến, hoặc đối tượng tiếp nhận hành động."
	case "で":
		return "Chỉ nơi diễn ra hành động, phương tiện, hoặc nguyên nhân."
	case "と":
		return "Chỉ đối tượng cùng thực hiện ('cùng với'), liệt kê, hoặc trích dẫn."
	case "へ":
		return "Chỉ phương hướng di chuyển (đọc là `e`)."
	case "から":
		return "Chỉ điểm xuất phát ('từ...') hoặc nguyên nhân ('vì...')."
	case "まで":
		return "Chỉ giới hạn kết thúc ('cho đến...')."
	case "の":
		return "Nối sở hữu hoặc danh từ bổ nghĩa cho danh từ đứng sau."
	default:
		return "Trợ từ liên kết ngữ pháp trong câu."
	}
}

func splitPedagogicalChunks(s string) []string {
	if s == "" {
		return nil
	}
	// Split on newlines or ~60-rune boundaries so client receives smooth incremental NDJSON deltas
	lines := strings.SplitAfter(s, "\n")
	out := make([]string, 0, len(lines))
	for _, ln := range lines {
		if ln != "" {
			out = append(out, ln)
		}
	}
	if len(out) == 1 && utf8.RuneCountInString(s) > 24 {
		rs := []rune(s)
		mid := len(rs) / 2
		return []string{string(rs[:mid]), string(rs[mid:])}
	}
	return out
}
