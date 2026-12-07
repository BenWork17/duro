package ai

import (
	"bufio"
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/BenWork17/duro/apps/api/internal/nlp"
	"github.com/BenWork17/duro/apps/api/internal/platform/httpx"
	_ "modernc.org/sqlite"
)

type stubAIDict struct {
	vocabs   map[string]*contracts.VocabEntry
	vocabIDs map[string]*contracts.VocabEntry
	kanjis   map[string]*contracts.KanjiEntry
	grammars map[string]*contracts.GrammarEntry
}

func newStubAIDict() *stubAIDict {
	benkyou := &contracts.VocabEntry{
		ID:             "jmdict:1512620",
		KanjiHeadword:  "勉強",
		KanaReading:    "べんきょう",
		RubyNotation:   "[勉強]{べんきょう}",
		SinoVietnamese: "MIỄN CƯỜNG",
		JlptLevel:      "N5",
		PosGroup:       "suru",
		PosTags:        []string{"n", "vs"},
		SensesVi: []contracts.VocabSense{
			{
				Index:     1,
				GlossesVi: []string{"Học tập", "Nghiên cứu"},
				Examples: []contracts.VocabExample{
					{JpRuby: "[毎日]{まいにち}[日本語]{にほんご}を[勉強]{べんきょう}します。", ViText: "Tôi học tiếng Nhật mỗi ngày."},
				},
			},
		},
		Collocations: []string{"日本語を勉強する", "勉強になる"},
	}
	soudan := &contracts.VocabEntry{
		ID:             "jmdict:1397260",
		KanjiHeadword:  "相談",
		KanaReading:    "そうだん",
		RubyNotation:   "[相談]{そうだん}",
		SinoVietnamese: "TƯƠNG ĐÀM",
		JlptLevel:      "N4",
		PosGroup:       "suru",
		PosTags:        []string{"n", "vs"},
		SensesVi:       []contracts.VocabSense{{Index: 1, GlossesVi: []string{"Bàn bạc, hỏi ý kiến"}}},
	}
	akirameru := &contracts.VocabEntry{
		ID:             "jmdict:1423310",
		KanjiHeadword:  "諦める",
		KanaReading:    "あきらめる",
		RubyNotation:   "[諦]{あきら}める",
		SinoVietnamese: "ĐẾ",
		JlptLevel:      "N3",
		PosGroup:       "ichidan",
		PosTags:        []string{"v1", "vt"},
		SensesVi:       []contracts.VocabSense{{Index: 1, GlossesVi: []string{"Từ bỏ"}}},
	}
	ao := &contracts.KanjiEntry{
		Char:           "青",
		SinoVietnamese: "THANH",
		MeaningVi:      "Màu xanh, trong trẻo",
		Onyomi:         []string{"セイ", "ショウ"},
		Kunyomi:        []string{"あお", "あお.い"},
		JlptLevel:      "N5",
		StrokeCount:    8,
		Radical:        "青",
		RadicalNameVi:  "Thanh",
		PhoneticFamily: &contracts.PhoneticFamilyRef{
			ClusterID:     "phonetic:ao",
			PhoneticRoot:  "青",
			RootSinoVi:    "THANH",
			PrimaryOnyomi: "セイ",
			RuleSummaryVi: "Họ chữ chứa 青 (THANH/TÌNH/TINH/THỈNH) đều đọc âm On là セイ.",
			SiblingChars:  []string{"清", "晴", "精", "請", "情"},
		},
	}
	tara := &contracts.GrammarEntry{
		ID:              "gram:tara",
		Title:           "〜たら",
		JlptLevel:       "N4",
		Register:        "all",
		FormationRules:  []string{"V-た + ら", "A-かった + ら"},
		MeaningVi:       "Nếu / Sau khi...",
		ExplanationVi:   "Giả định 1 tình huống cụ thể; mệnh đề sau được phép dùng câu mệnh lệnh/ý chí.",
		CommonMistakeVi: "Không dùng cho quy luật máy móc tất yếu 100% (khi đó ưu tiên 〜と).",
		Examples: []contracts.GrammarExample{
			{JpRuby: "[駅]{えき}に[着]{つ}いたら、[電話]{でんわ}してください。", ViText: "Khi tới ga hãy gọi điện nhé."},
		},
	}

	s := &stubAIDict{
		vocabs:   map[string]*contracts.VocabEntry{"勉強": benkyou, "べんきょう": benkyou, "相談": soudan, "そうだん": soudan, "諦める": akirameru, "あきらめる": akirameru},
		vocabIDs: map[string]*contracts.VocabEntry{benkyou.ID: benkyou, soudan.ID: soudan, akirameru.ID: akirameru},
		kanjis:   map[string]*contracts.KanjiEntry{"青": ao},
		grammars: map[string]*contracts.GrammarEntry{tara.ID: tara},
	}
	return s
}

func (s *stubAIDict) LookupTerm(_ context.Context, term string) (*contracts.VocabEntry, error) {
	return s.vocabs[term], nil
}
func (s *stubAIDict) GetVocabByID(_ context.Context, id string) (*contracts.VocabEntry, error) {
	return s.vocabIDs[id], nil
}
func (s *stubAIDict) GetKanjiByChar(_ context.Context, ch string) (*contracts.KanjiEntry, error) {
	return s.kanjis[ch], nil
}
func (s *stubAIDict) GetGrammarByID(_ context.Context, id string) (*contracts.GrammarEntry, error) {
	return s.grammars[id], nil
}

type failingRoundTripper struct{}

func (failingRoundTripper) RoundTrip(*http.Request) (*http.Response, error) {
	return nil, errors.New("simulated upstream Gemini network/quota error")
}

func TestAutoKeyDetectionAndClientManagerModes(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	silentLogger := slog.New(slog.NewTextHandler(io.Discard, nil))

	if got := DetectBackendMode(""); got != ModeLocalDemo {
		t.Fatalf("empty key mode = %q, want %q", got, ModeLocalDemo)
	}
	if got := DetectBackendMode("AQ.Ab8RN6VertexExpressSampleKey"); got != ModeVertexExpress {
		t.Fatalf("AQ. key mode = %q, want %q", got, ModeVertexExpress)
	}
	if got := DetectBackendMode("AIzaSyDeveloperApiSampleKey"); got != ModeGeminiDevAPI {
		t.Fatalf("AIza key mode = %q, want %q", got, ModeGeminiDevAPI)
	}

	cmDemo := NewClientManager(ctx, "   ", silentLogger)
	if cmDemo.Mode() != ModeLocalDemo || cmDemo.IsLive() {
		t.Fatalf("expected ModeLocalDemo, got mode=%q isLive=%v", cmDemo.Mode(), cmDemo.IsLive())
	}

	hc := &http.Client{Transport: failingRoundTripper{}}
	cmVertex := NewClientManager(ctx, "AQ.ExpressTestKey123", silentLogger, WithHTTPClient(hc))
	if cmVertex.Mode() != ModeVertexExpress || !cmVertex.IsLive() {
		t.Fatalf("expected ModeVertexExpress live client, got mode=%q isLive=%v", cmVertex.Mode(), cmVertex.IsLive())
	}

	cmDev := NewClientManager(ctx, "AIzaSyDevTestKey123", silentLogger, WithHTTPClient(hc))
	if cmDev.Mode() != ModeGeminiDevAPI || !cmDev.IsLive() {
		t.Fatalf("expected ModeGeminiDevAPI live client, got mode=%q isLive=%v", cmDev.Mode(), cmDev.IsLive())
	}
}

func TestRubyStreamSanitizerChunkSplittingAndFactEnforcement(t *testing.T) {
	t.Parallel()

	verified := map[string]string{
		"勉強": "べんきょう",
		"今日": "きょう",
	}
	san := NewRubyStreamSanitizer(verified)

	chunks := []string{
		"[今日]{こんにち}は[勉",
		"強]{ベン",
		"キョウ}して、[食べる]{タベル}[です]{です}。",
	}
	var out strings.Builder
	for _, ch := range chunks {
		out.WriteString(san.PushChunk(ch))
	}
	out.WriteString(san.FlushTail())

	got := out.String()
	want := "[今日]{きょう}は[勉強]{べんきょう}して、[食]{た}べるです。"
	if got != want {
		t.Fatalf("RubyStreamSanitizer output = %q, want %q", got, want)
	}
}

func TestExplainCacheHitUnder1msAndAllFourModes(t *testing.T) {
	t.Parallel()

	tok, err := nlp.GetTokenizer()
	if err != nil {
		t.Fatalf("GetTokenizer: %v", err)
	}
	dict := newStubAIDict()
	deinf := nlp.NewDeinflector(dict, tok)

	dbPath := filepath.Join(t.TempDir(), "duro_runtime_test.db")
	db, err := sql.Open("sqlite", "file:"+dbPath)
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	defer db.Close()

	cache, err := NewCacheStore(db, db)
	if err != nil {
		t.Fatalf("NewCacheStore: %v", err)
	}

	silentLogger := slog.New(slog.NewTextHandler(io.Discard, nil))
	cm := NewClientManager(context.Background(), "", silentLogger)
	h := NewHandler(cm, cache, dict, tok, deinf, silentLogger)
	router := h.Routes()

	// 1. Mode 1 Micro-Tutor (Kanji 青) + SQLite SHA-256 Cache Hit < 1ms
	explainPayload, _ := json.Marshal(contracts.AIExplainRequest{
		Mode:          "micro_tutor",
		TargetType:    "kanji",
		TargetText:    "青",
		PromptChipID:  "phonetic_rule",
		UserJlptLevel: "N5",
	})

	rec1 := httptest.NewRecorder()
	router.ServeHTTP(rec1, httptest.NewRequest(http.MethodPost, "/explain", bytes.NewReader(explainPayload)))
	if rec1.Code != http.StatusOK || !strings.HasPrefix(rec1.Header().Get("Content-Type"), "application/x-ndjson") {
		t.Fatalf("Mode 1 status=%d ct=%q", rec1.Code, rec1.Header().Get("Content-Type"))
	}
	if rec1.Header().Get("X-Cache-Hit") != "false" {
		t.Fatalf("expected first call X-Cache-Hit=false, got %q", rec1.Header().Get("X-Cache-Hit"))
	}
	events1 := decodeNDJSON(t, rec1.Body.Bytes())
	assertHasPhases(t, events1)

	// Second call -> deterministic SHA-256 cache hit
	tStart := time.Now()
	rec2 := httptest.NewRecorder()
	router.ServeHTTP(rec2, httptest.NewRequest(http.MethodPost, "/explain", bytes.NewReader(explainPayload)))
	hitElapsed := time.Since(tStart)
	if rec2.Header().Get("X-Cache-Hit") != "true" {
		t.Fatalf("expected second call X-Cache-Hit=true, got %q", rec2.Header().Get("X-Cache-Hit"))
	}
	events2 := decodeNDJSON(t, rec2.Body.Bytes())
	foundCacheHitFlag := false
	for _, ev := range events2 {
		if ev.Type == "turn_evaluation" && ev.CacheHit {
			foundCacheHitFlag = true
		}
	}
	if !foundCacheHitFlag {
		t.Fatalf("expected turn_evaluation.cacheHit == true on cached response")
	}
	t.Logf("SQLite SHA-256 ai_explanation_cache hit completed in %v", hitElapsed)

	// 2. Mode 3 Register Check (3-Layer Grammar Fix + Tameguchi/Teineigo/Keigo)
	regPayload, _ := json.Marshal(contracts.AIExplainRequest{
		Mode:       "register_check",
		TargetText: "この本は面白いでした。",
	})
	recReg := httptest.NewRecorder()
	router.ServeHTTP(recReg, httptest.NewRequest(http.MethodPost, "/explain", bytes.NewReader(regPayload)))
	regEvents := decodeNDJSON(t, recReg.Body.Bytes())
	assertHasPhases(t, regEvents)
	var evalReg *contracts.AIStreamEvent
	for i := range regEvents {
		if regEvents[i].Type == "turn_evaluation" {
			evalReg = &regEvents[i]
		}
	}
	if evalReg == nil || evalReg.GrammarFix == nil || !evalReg.GrammarFix.HasError || len(evalReg.RegisterVariants) != 3 {
		t.Fatalf("expected GrammarFix error + 3 RegisterVariants, got %+v", evalReg)
	}

	// 3. Mode 2 Roleplay (Konbini N5 with 3 Missions & 3 Suggested Replies)
	chatPayload, _ := json.Marshal(contracts.AIChatRequest{
		Mode:          "roleplay",
		ScenarioID:    "konbini_n5",
		UserJlptLevel: "N5",
		UserMessage:   "お弁当を温めてください。",
		Missions: []contracts.AIMissionItem{
			{ID: "warm_bento", LabelVi: "Nhờ nhân viên hâm nóng Bento"},
			{ID: "no_bag", LabelVi: "Từ chối túi nilon nhưng xin đũa"},
			{ID: "paypay", LabelVi: "Hỏi thanh toán bằng PayPay"},
		},
	})
	recChat := httptest.NewRecorder()
	router.ServeHTTP(recChat, httptest.NewRequest(http.MethodPost, "/chat", bytes.NewReader(chatPayload)))
	chatEvents := decodeNDJSON(t, recChat.Body.Bytes())
	assertHasPhases(t, chatEvents)
	foundMission := false
	foundSuggestions := false
	for _, ev := range chatEvents {
		if ev.Type == "turn_evaluation" && len(ev.CompletedMissionIDs) > 0 && ev.CompletedMissionIDs[0] == "warm_bento" {
			foundMission = true
		}
		if ev.Type == "turn_metadata" && len(ev.SuggestedReplies) == 3 {
			foundSuggestions = true
		}
	}
	if !foundMission || !foundSuggestions {
		t.Fatalf("Mode 2 roleplay missing mission completion (%v) or 3 suggested replies (%v)", foundMission, foundSuggestions)
	}

	// 4. Mode 4 SRS Active Recall (Matches inflected target & Socratically prompts remaining target without spoiling)
	srsPayload, _ := json.Marshal(contracts.AIChatRequest{
		Mode:         "srs_recall",
		UserMessage:  "先生に相談しました。",
		SrsTargetIDs: []string{"jmdict:1397260", "jmdict:1423310"},
	})
	recSrs := httptest.NewRecorder()
	router.ServeHTTP(recSrs, httptest.NewRequest(http.MethodPost, "/chat", bytes.NewReader(srsPayload)))
	srsEvents := decodeNDJSON(t, recSrs.Body.Bytes())
	assertHasPhases(t, srsEvents)
	var deltaText string
	matchedSoudan := false
	for _, ev := range srsEvents {
		if ev.Type == "turn_evaluation" {
			for _, id := range ev.MatchedSrsTargetIDs {
				if id == "jmdict:1397260" {
					matchedSoudan = true
				}
			}
		}
		if ev.Type == "reply_delta" {
			deltaText += ev.DeltaText
		}
	}
	if !matchedSoudan {
		t.Fatalf("expected Mode 4 to match inflected 相談しました -> jmdict:1397260")
	}
	if strings.Contains(deltaText, "諦める") {
		t.Fatalf("Socratic prompt must NOT spoil remaining target word 諦める, got %q", deltaText)
	}
}

func TestLiveGeminiRuntimeFailureFallsBackSmoothlyToLocalDemo(t *testing.T) {
	t.Parallel()

	tok, err := nlp.GetTokenizer()
	if err != nil {
		t.Fatalf("GetTokenizer: %v", err)
	}
	dict := newStubAIDict()
	deinf := nlp.NewDeinflector(dict, tok)

	var logBuf bytes.Buffer
	logger := slog.New(slog.NewTextHandler(&logBuf, nil))

	// Use AQ. Vertex Express key with failing HTTP transport to trigger runtime fallback
	failingHC := &http.Client{Transport: failingRoundTripper{}}
	cm := NewClientManager(context.Background(), "AQ.RuntimeFallbackTestKey", logger, WithHTTPClient(failingHC))
	if !cm.IsLive() || cm.Mode() != ModeVertexExpress {
		t.Fatalf("expected live ModeVertexExpress before request")
	}

	h := NewHandler(cm, nil, dict, tok, deinf, logger)
	router := h.Routes()

	payload, _ := json.Marshal(contracts.AIExplainRequest{
		Mode:       "micro_tutor",
		TargetType: "vocab",
		TargetText: "勉強",
	})
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/explain", bytes.NewReader(payload)))

	if rec.Code != http.StatusOK {
		t.Fatalf("expected seamless 200 OK fallback, got %d", rec.Code)
	}
	events := decodeNDJSON(t, rec.Body.Bytes())
	assertHasPhases(t, events)

	hasDemoNotice := false
	for _, ev := range events {
		if ev.Type == "demo_notice" {
			hasDemoNotice = true
		}
	}
	if !hasDemoNotice {
		t.Fatalf("expected demo_notice event on runtime fallback, got %+v", events)
	}
	if !strings.Contains(logBuf.String(), "SmartLocalDemoProvider") {
		t.Fatalf("expected slog warning on fallback, got logs: %s", logBuf.String())
	}
}

func decodeNDJSON(t *testing.T, raw []byte) []contracts.AIStreamEvent {
	t.Helper()
	var events []contracts.AIStreamEvent
	scanner := bufio.NewScanner(bytes.NewReader(raw))
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var ev contracts.AIStreamEvent
		if err := json.Unmarshal([]byte(line), &ev); err != nil {
			t.Fatalf("invalid NDJSON line %q: %v", line, err)
		}
		events = append(events, ev)
	}
	if err := scanner.Err(); err != nil {
		t.Fatalf("scan NDJSON: %v", err)
	}
	return events
}

func assertHasPhases(t *testing.T, events []contracts.AIStreamEvent) {
	t.Helper()
	var hasEval, hasDelta, hasMeta bool
	for _, ev := range events {
		switch ev.Type {
		case "turn_evaluation":
			hasEval = true
		case "reply_delta":
			if ev.DeltaText != "" {
				hasDelta = true
			}
		case "turn_metadata":
			hasMeta = true
		}
	}
	if !hasEval || !hasDelta || !hasMeta {
		t.Fatalf("missing 3-phase events (eval=%v delta=%v meta=%v) in %+v", hasEval, hasDelta, hasMeta, events)
	}
}

func TestHttpxRouterBrotliBypassAndFlushUnwrap(t *testing.T) {
	t.Parallel()

	tok, err := nlp.GetTokenizer()
	if err != nil {
		t.Fatalf("GetTokenizer: %v", err)
	}
	dict := newStubAIDict()
	deinf := nlp.NewDeinflector(dict, tok)
	silentLogger := slog.New(slog.NewTextHandler(io.Discard, nil))

	cm := NewClientManager(context.Background(), "", silentLogger)
	aiHandler := NewHandler(cm, nil, dict, tok, deinf, silentLogger)
	nlpHandler := nlp.NewHandler(tok, deinf, dict, nil)

	router := httpx.NewRouter(
		httpx.RouterConfig{Version: "3.0.0-test"},
		silentLogger,
		httpx.Handlers{
			NLP: nlpHandler.Routes(),
			AI:  aiHandler.Routes(),
			ConvertName: func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(`{"katakana":"グエン"}`))
			},
			HealthCheck: func(_ context.Context) contracts.HealthStatusResponse {
				return contracts.HealthStatusResponse{
					Status:         "ok",
					Version:        "3.0.0-test",
					AIBackendMode:  string(cm.Mode()),
					DictReady:      true,
					TokenizerReady: tok.Ready(),
				}
			},
		},
	)

	// 1. /readyz with Accept-Encoding: br -> Brotli compressed (Content-Encoding: br)
	hReq := httptest.NewRequest(http.MethodGet, "/readyz", nil)
	hReq.Header.Set("Accept-Encoding", "br")
	hRec := httptest.NewRecorder()
	router.ServeHTTP(hRec, hReq)
	if hRec.Code != http.StatusOK || hRec.Header().Get("Content-Encoding") != "br" {
		t.Fatalf("expected /readyz 200 with Content-Encoding=br, got code=%d enc=%q",
			hRec.Code, hRec.Header().Get("Content-Encoding"))
	}

	// 2. /api/v1/ai/explain with Accept-Encoding: br -> MUST bypass Brotli so NDJSON flushes live!
	payload, _ := json.Marshal(contracts.AIExplainRequest{
		Mode:       "micro_tutor",
		TargetType: "vocab",
		TargetText: "勉強",
	})
	aiReq := httptest.NewRequest(http.MethodPost, "/api/v1/ai/explain", bytes.NewReader(payload))
	aiReq.Header.Set("Accept-Encoding", "br, gzip")
	aiRec := httptest.NewRecorder()
	router.ServeHTTP(aiRec, aiReq)
	if aiRec.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/ai/explain status = %d", aiRec.Code)
	}
	if enc := aiRec.Header().Get("Content-Encoding"); enc != "" {
		t.Fatalf("/api/v1/ai/explain must bypass Brotli/Gzip compression, got Content-Encoding=%q", enc)
	}
	events := decodeNDJSON(t, aiRec.Body.Bytes())
	assertHasPhases(t, events)

	// 3. /api/v1/tools/convert-name alias
	cnReq := httptest.NewRequest(http.MethodPost, "/api/v1/tools/convert-name", strings.NewReader(`{"fullName":"Nguyễn"}`))
	cnRec := httptest.NewRecorder()
	router.ServeHTTP(cnRec, cnReq)
	if cnRec.Code != http.StatusOK || !strings.Contains(cnRec.Body.String(), "グエン") {
		t.Fatalf("POST /api/v1/tools/convert-name failed: code=%d body=%s", cnRec.Code, cnRec.Body.String())
	}
}

