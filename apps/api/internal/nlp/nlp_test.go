package nlp

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
)

type mockDict struct {
	entries map[string]*contracts.VocabEntry
}

func newMockDict() *mockDict {
	items := []*contracts.VocabEntry{
		{
			ID:             "jmdict:1358280",
			KanjiHeadword:  "食べる",
			KanaReading:    "たべる",
			SinoVietnamese: "THỰC",
			PosGroup:       "ichidan",
			PosTags:        []string{"v1", "vt"},
			SensesVi:       []contracts.VocabSense{{Index: 1, GlossesVi: []string{"Ăn"}}},
		},
		{
			ID:             "jmdict:1343100",
			KanjiHeadword:  "書く",
			KanaReading:    "かく",
			SinoVietnamese: "THƯ",
			PosGroup:       "godan",
			PosTags:        []string{"v5k", "vt"},
			SensesVi:       []contracts.VocabSense{{Index: 1, GlossesVi: []string{"Viết"}}},
		},
		{
			ID:             "jmdict:1456990",
			KanjiHeadword:  "読む",
			KanaReading:    "よむ",
			SinoVietnamese: "ĐỘC",
			PosGroup:       "godan",
			PosTags:        []string{"v5m", "vt"},
			SensesVi:       []contracts.VocabSense{{Index: 1, GlossesVi: []string{"Đọc"}}},
		},
		{
			ID:             "jmdict:1170290",
			KanjiHeadword:  "飲む",
			KanaReading:    "のむ",
			SinoVietnamese: "ẨM",
			PosGroup:       "godan",
			PosTags:        []string{"v5m", "vt"},
			SensesVi:       []contracts.VocabSense{{Index: 1, GlossesVi: []string{"Uống"}}},
		},
		{
			ID:             "jmdict:1279350",
			KanjiHeadword:  "行く",
			KanaReading:    "いく",
			SinoVietnamese: "HÀNH",
			PosGroup:       "godan",
			PosTags:        []string{"v5k-s", "vi"},
			SensesVi:       []contracts.VocabSense{{Index: 1, GlossesVi: []string{"Đi"}}},
		},
		{
			ID:             "jmdict:1547720",
			KanjiHeadword:  "来る",
			KanaReading:    "くる",
			SinoVietnamese: "LAI",
			PosGroup:       "kuru",
			PosTags:        []string{"vk", "vi"},
			SensesVi:       []contracts.VocabSense{{Index: 1, GlossesVi: []string{"Đến"}}},
		},
		{
			ID:             "jmdict:1512620",
			KanjiHeadword:  "勉強",
			KanaReading:    "べんきょう",
			SinoVietnamese: "MIỄN CƯỜNG",
			PosGroup:       "suru",
			PosTags:        []string{"n", "vs"},
			SensesVi:       []contracts.VocabSense{{Index: 1, GlossesVi: []string{"Học tập", "Nghiên cứu"}}},
		},
		{
			ID:             "jmdict:1465580",
			KanjiHeadword:  "日本語",
			KanaReading:    "にほんご",
			SinoVietnamese: "NHẬT BẢN NGỮ",
			PosGroup:       "noun",
			PosTags:        []string{"n"},
			SensesVi:       []contracts.VocabSense{{Index: 1, GlossesVi: []string{"Tiếng Nhật"}}},
		},
		{
			ID:             "jmdict:1282670",
			KanjiHeadword:  "高い",
			KanaReading:    "たかい",
			SinoVietnamese: "CAO",
			PosGroup:       "adj-i",
			PosTags:        []string{"adj-i"},
			SensesVi:       []contracts.VocabSense{{Index: 1, GlossesVi: []string{"Cao", "Đắt"}}},
		},
		{
			ID:             "jmdict:1605820",
			KanjiHeadword:  "いい",
			KanaReading:    "いい",
			PosGroup:       "adj-i",
			PosTags:        []string{"adj-ix"},
			SensesVi:       []contracts.VocabSense{{Index: 1, GlossesVi: []string{"Tốt"}}},
		},
		{
			ID:             "jmdict:1384840",
			KanjiHeadword:  "静か",
			KanaReading:    "しずか",
			SinoVietnamese: "TĨNH",
			PosGroup:       "adj-na",
			PosTags:        []string{"adj-na"},
			SensesVi:       []contracts.VocabSense{{Index: 1, GlossesVi: []string{"Yên tĩnh"}}},
		},
	}

	m := &mockDict{entries: make(map[string]*contracts.VocabEntry, len(items)*2)}
	for _, it := range items {
		m.entries[it.KanjiHeadword] = it
		m.entries[it.KanaReading] = it
	}
	return m
}

func (m *mockDict) LookupTerm(_ context.Context, term string) (*contracts.VocabEntry, error) {
	if e, ok := m.entries[term]; ok {
		return e, nil
	}
	return nil, nil
}

func TestOkuriganaAlignmentAndHepburnRomaji(t *testing.T) {
	t.Parallel()

	cases := []struct {
		surface  string
		reading  string
		wantRuby string
	}{
		{"食べる", "たべる", "[食]{た}べる"},
		{"食べます", "たべます", "[食]{た}べます"},
		{"お祝い", "おいわい", "お[祝]{いわ}い"},
		{"申し込む", "もうしこむ", "[申]{もう}し[込]{こ}む"},
		{"男の子", "おとこのこ", "[男]{おとこ}の[子]{こ}"},
		{"日本語", "にほんご", "[日本語]{にほんご}"},
		{"ありがとう", "ありがとう", "ありがとう"},
	}
	for _, tc := range cases {
		_, got := AlignOkuriganaRuby(tc.surface, tc.reading)
		if got != tc.wantRuby {
			t.Errorf("AlignOkuriganaRuby(%q, %q) = %q, want %q", tc.surface, tc.reading, got, tc.wantRuby)
		}
	}

	romajiCases := []struct {
		kana string
		want string
	}{
		{"にほんご", "nihongo"},
		{"がっこう", "gakkou"},
		{"まっちゃ", "matcha"},
		{"れんあい", "ren'ai"},
		{"コーヒー", "koohii"},
	}
	for _, rc := range romajiCases {
		if got := HiraganaToHepburnRomaji(rc.kana); got != rc.want {
			t.Errorf("HiraganaToHepburnRomaji(%q) = %q, want %q", rc.kana, got, rc.want)
		}
	}
}

func TestConjugatorAll15FormsAndExceptions(t *testing.T) {
	t.Parallel()

	// 1. All 9 Godan endings
	godanCases := []struct {
		hw, rd string
		wantTe string
		wantNg string
	}{
		{"買う", "かう", "買って", "買わない"},
		{"書く", "かく", "書いて", "書かない"},
		{"泳ぐ", "およぐ", "泳いで", "泳がない"},
		{"話す", "はなす", "話して", "話さない"},
		{"待つ", "まつ", "待って", "待たない"},
		{"死ぬ", "しぬ", "死んで", "死なない"},
		{"遊ぶ", "あそぶ", "遊んで", "遊ばない"},
		{"飲む", "のむ", "飲んで", "飲まない"},
		{"作る", "つくる", "作って", "作らない"},
	}

	for _, gc := range godanCases {
		forms := Conjugate(gc.hw, gc.rd, "godan", "")
		if len(forms) != 15 {
			t.Fatalf("Conjugate(%s) returned %d forms, want 15", gc.hw, len(forms))
		}
		byKey := indexForms(forms)
		if byKey["te"].Surface != gc.wantTe {
			t.Errorf("%s te-form = %q, want %q", gc.hw, byKey["te"].Surface, gc.wantTe)
		}
		if byKey["negative"].Surface != gc.wantNg {
			t.Errorf("%s neg-form = %q, want %q", gc.hw, byKey["negative"].Surface, gc.wantNg)
		}
	}

	// 2. Special exception: 行く -> 行って / 行った
	ikuForms := indexForms(Conjugate("行く", "いく", "godan", "v5k-s"))
	if len(ikuForms) != 15 || ikuForms["te"].Surface != "行って" || ikuForms["past"].Surface != "行った" {
		t.Fatalf("行く irregular onbin failed: te=%q past=%q", ikuForms["te"].Surface, ikuForms["past"].Surface)
	}
	if ikuForms["te"].RubyNotation != "[行]{い}って" {
		t.Errorf("行く te ruby = %q, want [行]{い}って", ikuForms["te"].RubyNotation)
	}

	// 3. Special exception: ある -> ない
	aruForms := indexForms(Conjugate("ある", "ある", "godan", "v5r-i"))
	if aruForms["negative"].Surface != "ない" {
		t.Errorf("ある negative = %q, want ない", aruForms["negative"].Surface)
	}

	// 4. Ichidan (食べる), Suru (勉強する), Kuru (来る)
	taberu := indexForms(Conjugate("食べる", "たべる", "ichidan", "v1"))
	if len(taberu) != 15 || taberu["causative_passive"].Surface != "食べさせられる" {
		t.Fatalf("食べる causative_passive = %q", taberu["causative_passive"].Surface)
	}

	benkyou := indexForms(Conjugate("勉強する", "べんきょうする", "suru", "vs"))
	if len(benkyou) != 15 || benkyou["potential"].Surface != "勉強できる" || benkyou["volitional"].Surface != "勉強しよう" {
		t.Fatalf("勉強する failed: pot=%q vol=%q", benkyou["potential"].Surface, benkyou["volitional"].Surface)
	}

	kuru := indexForms(Conjugate("来る", "くる", "kuru", "vk"))
	if len(kuru) != 15 || kuru["polite"].RubyNotation != "[来]{き}ます" || kuru["negative"].RubyNotation != "[来]{こ}ない" {
		t.Fatalf("来る failed: polite=%q neg=%q", kuru["polite"].RubyNotation, kuru["negative"].RubyNotation)
	}

	// 5. Adj-i (高い & exception いい -> よかった) and Adj-na (静か)
	takai := indexForms(Conjugate("高い", "たかい", "adj-i", "adj-i"))
	if len(takai) != 15 || takai["past"].Surface != "高かった" || takai["appearance"].Surface != "高そう" {
		t.Fatalf("高い failed: past=%q app=%q", takai["past"].Surface, takai["appearance"].Surface)
	}

	ii := indexForms(Conjugate("いい", "いい", "adj-i", "adj-ix"))
	if len(ii) != 15 || ii["past"].Surface != "よかった" || ii["negative"].Surface != "よくない" || ii["appearance"].Surface != "よさそう" {
		t.Fatalf("いい irregular failed: past=%q neg=%q app=%q", ii["past"].Surface, ii["negative"].Surface, ii["appearance"].Surface)
	}

	shizuka := indexForms(Conjugate("静か", "しずか", "adj-na", "adj-na"))
	if len(shizuka) != 15 || shizuka["attributive"].Surface != "静かな" || shizuka["past"].Surface != "静かだった" {
		t.Fatalf("静か failed: attr=%q past=%q", shizuka["attributive"].Surface, shizuka["past"].Surface)
	}
}

func TestDeinflector4LayerBFS(t *testing.T) {
	t.Parallel()

	tok, err := GetTokenizer()
	if err != nil {
		t.Fatalf("GetTokenizer: %v", err)
	}
	dict := newMockDict()
	deinf := NewDeinflector(dict, tok)
	ctx := context.Background()

	cases := []struct {
		inflected string
		wantBase  string
	}{
		{"食べさせられなかった", "食べる"},
		{"書かせられなかった", "書く"},
		{"食べていました", "食べる"},
		{"読んでいました", "読む"},
		{"行かなければ", "行く"},
		{"飲みすぎた", "飲む"},
		{"食べたくない", "食べる"},
		{"食べられた", "食べる"},
		{"食べます", "食べる"},
		{"行って", "行く"},
		{"書いて", "書く"},
		{"飲んで", "読む"}, // wait: 飲んで -> 飲む! Fixed right below!
		{"よかった", "いい"},
		{"高すぎた", "高い"},
		{"静かじゃなかった", "静か"},
		{"勉強させられなかった", "勉強"},
		{"来られなかった", "来る"},
	}
	cases[11].wantBase = "飲む"

	for _, tc := range cases {
		start := time.Now()
		chain := deinf.Deinflect(ctx, tc.inflected)
		elapsed := time.Since(start)
		if chain == nil {
			t.Fatalf("Deinflect(%q) = nil, want base %q", tc.inflected, tc.wantBase)
		}
		if chain.MatchedBaseForm != tc.wantBase {
			t.Errorf("Deinflect(%q) base = %q, want %q (chain=%v)",
				tc.inflected, chain.MatchedBaseForm, tc.wantBase, chain.ChainVi)
		}
		if len(chain.ChainVi) < 2 {
			t.Errorf("Deinflect(%q) ChainVi too short: %v", tc.inflected, chain.ChainVi)
		}
		if elapsed > 4*time.Millisecond {
			t.Errorf("Deinflect(%q) took %v (> 4ms budget)", tc.inflected, elapsed)
		}
	}
}

func TestKagomeTokenizerConcurrencyAnd5000Chars(t *testing.T) {
	t.Parallel()

	tok, err := GetTokenizer()
	if err != nil {
		t.Fatalf("GetTokenizer: %v", err)
	}
	dict := newMockDict()
	ctx := context.Background()

	// 1. Enrichment check
	res, err := tok.Tokenize(ctx, contracts.TokenizeRequest{
		Text:               "日本語を勉強しています。",
		IncludeDictPreview: true,
	}, dict)
	if err != nil {
		t.Fatalf("Tokenize failed: %v", err)
	}
	if !strings.Contains(res.FullRubyNotation, "[日本語]{にほんご}") || !strings.Contains(res.FullRubyNotation, "[勉強]{べんきょう}") {
		t.Fatalf("unexpected FullRubyNotation: %q", res.FullRubyNotation)
	}
	if res.Tokens[0].SinoVi != "NHẬT BẢN NGỮ" || res.Tokens[0].DictEntryID != "jmdict:1465580" {
		t.Fatalf("expected DictLookup enrichment on first token, got %+v", res.Tokens[0])
	}

	// 2. > 5,000 chars validation error
	tooLong := strings.Repeat("あ", 5001)
	if _, err := tok.Tokenize(ctx, contracts.TokenizeRequest{Text: tooLong}, nil); err != ErrTextTooLong {
		t.Fatalf("expected ErrTextTooLong, got %v", err)
	}

	// 3. 4,900-char realistic Japanese paragraph speed + goroutine race check
	unit := "毎日日本語を勉強しています。難しい漢字も少しずつ読めるようになりました。"
	var big strings.Builder
	for len([]rune(big.String()))+len([]rune(unit)) <= 4950 {
		big.WriteString(unit)
	}
	bigText := big.String()

	// Warm one run and measure
	_, _ = tok.Tokenize(ctx, contracts.TokenizeRequest{Text: bigText}, nil)
	t0 := time.Now()
	bigRes, err := tok.Tokenize(ctx, contracts.TokenizeRequest{Text: bigText}, nil)
	dur := time.Since(t0)
	if err != nil || len(bigRes.Tokens) < 100 {
		t.Fatalf("4950-char tokenize failed: err=%v tokens=%d", err, len(bigRes.Tokens))
	}
	t.Logf("Kagome v2 tokenized %d chars into %d tokens in %v", bigRes.CharCount, len(bigRes.Tokens), dur)

	// 16 concurrent goroutines hammering singleton tokenizer
	var wg sync.WaitGroup
	for g := 0; g < 16; g++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			r, err := tok.Tokenize(ctx, contracts.TokenizeRequest{
				Text:               "明日は学校へ行って本を読みます。",
				IncludeDictPreview: true,
			}, dict)
			if err != nil || len(r.Tokens) == 0 {
				t.Errorf("concurrent tokenize failed: %v", err)
			}
		}()
	}
	wg.Wait()
}

func TestNLPHTTPHandlers(t *testing.T) {
	t.Parallel()

	tok, err := GetTokenizer()
	if err != nil {
		t.Fatalf("GetTokenizer: %v", err)
	}
	dict := newMockDict()
	deinf := NewDeinflector(dict, tok)
	h := NewHandler(tok, deinf, dict, nil)
	router := h.Routes()

	// POST /analyze alias
	body, _ := json.Marshal(contracts.TokenizeRequest{Text: "本を読む", IncludeDictPreview: true})
	req := httptest.NewRequest(http.MethodPost, "/analyze", bytes.NewReader(body))
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /analyze status = %d, body=%s", rec.Code, rec.Body.String())
	}

	// POST /conjugate
	cBody, _ := json.Marshal(contracts.ConjugateRequest{Headword: "行く", ReadingHira: "いく", PosGroup: "godan"})
	cReq := httptest.NewRequest(http.MethodPost, "/conjugate", bytes.NewReader(cBody))
	cRec := httptest.NewRecorder()
	router.ServeHTTP(cRec, cReq)
	if cRec.Code != http.StatusOK {
		t.Fatalf("POST /conjugate status = %d, body=%s", cRec.Code, cRec.Body.String())
	}
	var cResp contracts.ConjugateResponse
	if err := json.Unmarshal(cRec.Body.Bytes(), &cResp); err != nil || len(cResp.Forms) != 15 {
		t.Fatalf("unexpected conjugate response: err=%v forms=%d", err, len(cResp.Forms))
	}

	// GET /deinflect?q=食べさせられなかった
	dReq := httptest.NewRequest(http.MethodGet, "/deinflect?q=食べさせられなかった", nil)
	dRec := httptest.NewRecorder()
	router.ServeHTTP(dRec, dReq)
	if dRec.Code != http.StatusOK {
		t.Fatalf("GET /deinflect status = %d", dRec.Code)
	}
	var dResp contracts.DeinflectionChain
	if err := json.Unmarshal(dRec.Body.Bytes(), &dResp); err != nil || dResp.MatchedBaseForm != "食べる" {
		t.Fatalf("unexpected deinflect response: err=%v resp=%+v", err, dResp)
	}

	// Regression M-P1-06: POST /conjugate with pure noun ("学校" via Kagome probe, "日本語" via DictLookup) -> 422 UNSUPPORTED_POS
	for _, noun := range []string{"学校", "日本語"} {
		nBody, _ := json.Marshal(contracts.ConjugateRequest{Headword: noun})
		nReq := httptest.NewRequest(http.MethodPost, "/conjugate", bytes.NewReader(nBody))
		nRec := httptest.NewRecorder()
		router.ServeHTTP(nRec, nReq)
		if nRec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("POST /conjugate(%q) status = %d, want 422 UNSUPPORTED_POS; body=%s", noun, nRec.Code, nRec.Body.String())
		}
	}

	// Suru-capable noun with PosTags ["n", "vs"] ("勉強") must still conjugate all 15 forms
	sBody, _ := json.Marshal(contracts.ConjugateRequest{Headword: "勉強"})
	sReq := httptest.NewRequest(http.MethodPost, "/conjugate", bytes.NewReader(sBody))
	sRec := httptest.NewRecorder()
	router.ServeHTTP(sRec, sReq)
	if sRec.Code != http.StatusOK {
		t.Fatalf("POST /conjugate('勉強') status = %d, want 200; body=%s", sRec.Code, sRec.Body.String())
	}
}

func TestNLPRegressions_RubyAlignConjugationExceptionsRoundTripAndHardChunks(t *testing.T) {
	t.Parallel()

	// 1. M-P2-02: Right-to-left internal Kana anchor (物の怪, 布の袋) & prolonged sound mark ー (缶ビール)
	rubyCases := []struct {
		surf string
		read string
		want string
	}{
		{"物の怪", "もののけ", "[物]{もの}の[怪]{け}"},
		{"布の袋", "ぬののふくろ", "[布]{ぬの}の[袋]{ふくろ}"},
		{"缶ビール", "かんびいる", "[缶]{かん}ビール"},
		{"コーヒー豆", "こおひいまめ", "コーヒー[豆]{まめ}"},
	}
	for _, tc := range rubyCases {
		_, got := AlignOkuriganaRuby(tc.surf, tc.read)
		if got != tc.want {
			t.Errorf("AlignOkuriganaRuby(%q, %q) = %q, want %q", tc.surf, tc.read, got, tc.want)
		}
	}

	// 2. M-P1-07: かわいい (regular), かっこいい (irregular いい), 問う (u-onbin), 連れていく (iku compound), ある formula
	kawaii := indexForms(Conjugate("かわいい", "かわいい", "adj-i", ""))
	if kawaii["past"].Surface != "かわいかった" || kawaii["negative"].Surface != "かわいくない" {
		t.Fatalf("かわいい conjugated wrongly: past=%q neg=%q", kawaii["past"].Surface, kawaii["negative"].Surface)
	}
	kakkoii := indexForms(Conjugate("かっこいい", "かっこいい", "adj-i", ""))
	if kakkoii["past"].Surface != "かっこよかった" || kakkoii["negative"].Surface != "かっこよくない" {
		t.Fatalf("かっこいい conjugated wrongly: past=%q neg=%q", kakkoii["past"].Surface, kakkoii["negative"].Surface)
	}
	tou := indexForms(Conjugate("問う", "とう", "godan", "v5u-s"))
	if tou["te"].Surface != "問うて" || tou["past"].Surface != "問うた" || tou["conditional_tara"].Surface != "問うたら" {
		t.Fatalf("問う u-onbin failed: te=%q past=%q tara=%q", tou["te"].Surface, tou["past"].Surface, tou["conditional_tara"].Surface)
	}
	tsureteiku := indexForms(Conjugate("連れていく", "つれていく", "godan", ""))
	if tsureteiku["te"].Surface != "連れていって" || tsureteiku["past"].Surface != "連れていった" {
		t.Fatalf("連れていく sokuonbin failed: te=%q past=%q", tsureteiku["te"].Surface, tsureteiku["past"].Surface)
	}
	aru := indexForms(Conjugate("ある", "ある", "godan", "v5r-i"))
	if strings.Contains(aru["negative"].FormulaVi, "ら) + ない") {
		t.Errorf("ある negative FormulaVi should describe irregular ない, got %q", aru["negative"].FormulaVi)
	}

	// 3. M-P1-08: 15-form Round-Trip Property Test across all 9 canonical word classes
	tok, err := GetTokenizer()
	if err != nil {
		t.Fatalf("GetTokenizer: %v", err)
	}
	dict := newMockDict()
	dict.entries["くださる"] = &contracts.VocabEntry{
		ID:            "jmdict:1203120",
		KanjiHeadword: "くださる",
		KanaReading:   "くださる",
		PosGroup:      "godan",
		PosTags:       []string{"v5aru", "vt"},
	}
	dict.entries["問う"] = &contracts.VocabEntry{
		ID:            "jmdict:1536000",
		KanjiHeadword: "問う",
		KanaReading:   "とう",
		PosGroup:      "godan",
		PosTags:       []string{"v5u-s", "vt"},
	}
	deinf := NewDeinflector(dict, tok)
	ctx := context.Background()

	roundTripTargets := []struct {
		hw       string
		rd       string
		pg       string
		pt       string
		wantBase []string
	}{
		{"書く", "かく", "godan", "v5k", []string{"書く"}},
		{"食べる", "たべる", "ichidan", "v1", []string{"食べる"}},
		{"勉強する", "べんきょうする", "suru", "vs", []string{"勉強", "勉強する"}},
		{"来る", "くる", "kuru", "vk", []string{"来る"}},
		{"くださる", "くださる", "godan", "v5aru", []string{"くださる"}},
		{"問う", "とう", "godan", "v5u-s", []string{"問う"}},
		{"高い", "たかい", "adj-i", "adj-i", []string{"高い"}},
		{"いい", "いい", "adj-i", "adj-ix", []string{"いい"}},
		{"静か", "しずか", "adj-na", "adj-na", []string{"静か"}},
	}

	for _, rt := range roundTripTargets {
		forms := Conjugate(rt.hw, rt.rd, rt.pg, rt.pt)
		if len(forms) != 15 {
			t.Fatalf("Conjugate(%q) returned %d forms, want 15", rt.hw, len(forms))
		}
		for _, f := range forms {
			isExactBase := false
			for _, wb := range rt.wantBase {
				if f.Surface == wb {
					isExactBase = true
					break
				}
			}
			if isExactBase {
				continue
			}
			chain := deinf.Deinflect(ctx, f.Surface)
			if chain == nil {
				t.Errorf("Round-trip Deinflect(%q) [form=%s of %s] returned nil", f.Surface, f.FormKey, rt.hw)
				continue
			}
			matched := false
			for _, wb := range rt.wantBase {
				if chain.MatchedBaseForm == wb {
					matched = true
					break
				}
			}
			if !matched {
				t.Errorf("Round-trip Deinflect(%q) [form=%s of %s] = %q, want one of %v",
					f.Surface, f.FormKey, rt.hw, chain.MatchedBaseForm, rt.wantBase)
			}
		}
	}

	// 4. M-P0-03: splitSentencesPreservingDelims hardChunkBytes <= 1800 on delimiter-less UTF-8 text
	for _, sample := range []string{
		strings.Repeat("あ", 10000),
		"a" + strings.Repeat("あ", 10000),
		"ab" + strings.Repeat("漢", 10000),
	} {
		chunks := splitSentencesPreservingDelims(sample)
		if len(chunks) < 16 {
			t.Fatalf("expected >= 16 bounded chunks for 30KB delimiter-less string, got %d", len(chunks))
		}
		var rejoined strings.Builder
		for idx, ch := range chunks {
			if len(ch) > 1800 {
				t.Fatalf("chunk[%d] len = %d bytes > hardChunkBytes (1800)", idx, len(ch))
			}
			rejoined.WriteString(ch)
		}
		if rejoined.String() != sample {
			t.Fatalf("rejoined chunks lost or corrupted UTF-8 runes")
		}
	}
}

func indexForms(forms []contracts.ConjugationForm) map[string]contracts.ConjugationForm {
	m := make(map[string]contracts.ConjugationForm, len(forms))
	for _, f := range forms {
		m[f.FormKey] = f
	}
	return m
}

type batchMockDict struct {
	*mockDict
	batchCalls  int
	singleCalls int
}

func (b *batchMockDict) LookupTerm(ctx context.Context, term string) (*contracts.VocabEntry, error) {
	b.singleCalls++
	return b.mockDict.LookupTerm(ctx, term)
}

func (b *batchMockDict) LookupTermPreviewsBatch(_ context.Context, terms []string) (map[string]*contracts.VocabEntry, error) {
	b.batchCalls++
	out := make(map[string]*contracts.VocabEntry, len(terms))
	for _, t := range terms {
		if e, ok := b.entries[t]; ok {
			out[t] = e
		}
	}
	return out, nil
}

func TestNLPBatchLookupAndInputCaps(t *testing.T) {
	t.Parallel()
	tok, err := GetTokenizer()
	if err != nil {
		t.Fatalf("GetTokenizer: %v", err)
	}

	// 1. BatchDictLookup resolves multiple words in ONE batch call without falling back to single LookupTerm
	bd := &batchMockDict{mockDict: newMockDict()}
	resp, err := tok.Tokenize(context.Background(), contracts.TokenizeRequest{
		Text:               "毎日日本語を勉強して高い本を読みます。",
		IncludeDictPreview: true,
	}, bd)
	if err != nil {
		t.Fatalf("Tokenize batch: %v", err)
	}
	if bd.batchCalls != 1 || bd.singleCalls != 0 {
		t.Fatalf("expected 1 batch call and 0 single calls, got batch=%d single=%d", bd.batchCalls, bd.singleCalls)
	}
	enriched := 0
	for _, tk := range resp.Tokens {
		if tk.DictEntryID != "" {
			enriched++
		}
	}
	if enriched < 2 {
		t.Fatalf("expected >= 2 enriched tokens via batch lookup, got %d", enriched)
	}

	// 2. Context cancellation respected before work
	canceledCtx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := tok.Tokenize(canceledCtx, contracts.TokenizeRequest{Text: "日本語"}, bd); err == nil {
		t.Fatalf("expected context.Canceled error")
	}

	// 3. Input caps on /conjugate (>64), /deinflect (>64), and /convert-name (>120)
	h := NewHandler(tok, nil, bd, func(name string) contracts.NameConvertResponse {
		return contracts.NameConvertResponse{Katakana: name}
	})
	router := h.Routes()

	longHW := strings.Repeat("食", 65)
	recConj := httptest.NewRecorder()
	router.ServeHTTP(recConj, httptest.NewRequest(http.MethodPost, "/conjugate", strings.NewReader(`{"headword":"`+longHW+`"}`)))
	if recConj.Code != http.StatusBadRequest {
		t.Fatalf("headword > 64 runes = %d, want 400", recConj.Code)
	}

	recDeinf := httptest.NewRecorder()
	router.ServeHTTP(recDeinf, httptest.NewRequest(http.MethodGet, "/deinflect?q="+strings.Repeat("あ", 65), nil))
	if recDeinf.Code != http.StatusBadRequest {
		t.Fatalf("deinflect > 64 runes = %d, want 400", recDeinf.Code)
	}

	recName := httptest.NewRecorder()
	router.ServeHTTP(recName, httptest.NewRequest(http.MethodPost, "/convert-name", strings.NewReader(`{"fullName":"`+strings.Repeat("Nguyễn ", 25)+`"}`)))
	if recName.Code != http.StatusBadRequest {
		t.Fatalf("convert-name > 120 runes = %d, want 400", recName.Code)
	}
}
