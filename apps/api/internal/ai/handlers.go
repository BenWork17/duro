package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/BenWork17/duro/apps/api/internal/nlp"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"google.golang.org/genai"
)

const (
	defaultStreamTimeout   = 60 * time.Second
	defaultDailyFreshQuota = 300
)

// Handler serves POST /api/v1/ai/explain and POST /api/v1/ai/chat over 3-phase NDJSON.
type Handler struct {
	clients    *ClientManager
	cache      *CacheStore
	grounder   *Grounder
	demo       *SmartLocalDemoProvider
	tok        *nlp.Tokenizer
	logger     *slog.Logger
	dailyQuota int
}

// NewHandler wires Duro AI Sensei's client manager, SQLite cache, dictionary grounding, and demo fallback.
func NewHandler(
	clients *ClientManager,
	cache *CacheStore,
	dict DictLookup,
	tok *nlp.Tokenizer,
	deinf *nlp.Deinflector,
	logger *slog.Logger,
) *Handler {
	if logger == nil {
		logger = slog.Default()
	}
	if clients == nil {
		clients = NewClientManager(context.Background(), "", logger)
	}
	if deinf == nil && (dict != nil || tok != nil) {
		deinf = nlp.NewDeinflector(dict, tok)
	}
	return &Handler{
		clients:    clients,
		cache:      cache,
		grounder:   NewGrounder(dict, tok, deinf),
		demo:       NewSmartLocalDemoProvider(tok, deinf),
		tok:        tok,
		logger:     logger,
		dailyQuota: defaultDailyFreshQuota,
	}
}

// Routes returns the Chi sub-router mounted at /api/v1/ai.
func (h *Handler) Routes() chi.Router {
	r := chi.NewRouter()
	r.Post("/explain", h.HandleExplain)
	r.Post("/chat", h.HandleChat)
	return r
}

type ndjsonStream struct {
	w      http.ResponseWriter
	rc     *http.ResponseController
	enc    *json.Encoder
	useSSE bool
}

func openNDJSONStream(w http.ResponseWriter, r *http.Request, cacheHit bool) *ndjsonStream {
	useSSE := strings.Contains(r.Header.Get("Accept"), "text/event-stream")
	if useSSE {
		w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	} else {
		w.Header().Set("Content-Type", "application/x-ndjson; charset=utf-8")
	}
	w.Header().Set("Cache-Control", "no-cache, no-transform")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")
	if cacheHit {
		w.Header().Set("X-Cache-Hit", "true")
	} else {
		w.Header().Set("X-Cache-Hit", "false")
	}
	w.WriteHeader(http.StatusOK)

	rc := http.NewResponseController(w)
	_ = rc.Flush()

	return &ndjsonStream{
		w:      w,
		rc:     rc,
		enc:    json.NewEncoder(w),
		useSSE: useSSE,
	}
}

func (s *ndjsonStream) Emit(ev contracts.AIStreamEvent) error {
	_ = s.rc.SetWriteDeadline(time.Now().Add(15 * time.Second))
	if s.useSSE {
		b, err := json.Marshal(ev)
		if err != nil {
			return err
		}
		if _, err := fmt.Fprintf(s.w, "data: %s\n\n", b); err != nil {
			return err
		}
	} else {
		if err := s.enc.Encode(ev); err != nil {
			return err
		}
	}
	return s.rc.Flush()
}

func (s *ndjsonStream) EmitAll(events []contracts.AIStreamEvent) error {
	for _, ev := range events {
		if err := s.Emit(ev); err != nil {
			return err
		}
	}
	return nil
}

// HandleExplain serves POST /api/v1/ai/explain (Mode 1 Micro-Tutor / Deep Translate & Mode 3 Register Check).
func (h *Handler) HandleExplain(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), defaultStreamTimeout)
	defer cancel()

	var req contracts.AIExplainRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAIProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Payload JSON không hợp lệ", "Không thể đọc yêu cầu giải thích cho Duro AI Sensei.")
		return
	}
	if strings.TrimSpace(req.Mode) == "" {
		req.Mode = "micro_tutor"
	}
	if strings.TrimSpace(req.TargetText) == "" && strings.TrimSpace(req.TargetID) == "" && strings.TrimSpace(req.CustomQuestionVi) == "" {
		writeAIProblem(w, r, http.StatusBadRequest, "EMPTY_EXPLAIN_TARGET", "Thiếu nội dung cần giải thích", "Vui lòng truyền targetText, targetId hoặc câu hỏi tiếng Việt.")
		return
	}

	modeTag := string(h.clients.Mode())
	cacheKey := ""
	if IsCacheableExplain(req) {
		cacheKey = modeTag + ":" + BuildExplainCacheKey(req)
		if h.cache != nil {
			if cachedEvents, hit, err := h.cache.GetExplain(ctx, cacheKey); err == nil && hit && len(cachedEvents) > 0 {
				stream := openNDJSONStream(w, r, true)
				_ = stream.EmitAll(cachedEvents)
				return
			}
		}
	}

	bundle := h.grounder.GroundExplain(ctx, req)

	// 1. Local Demo Mode when GEMINI_API_KEY is empty
	if !h.clients.IsLive() {
		events := h.demo.BuildExplainEvents(req, bundle, "")
		if cacheKey != "" && h.cache != nil {
			_ = h.cache.PutExplain(ctx, cacheKey, req, events)
		}
		stream := openNDJSONStream(w, r, false)
		_ = stream.EmitAll(events)
		return
	}

	// 2. Daily Quota Check for Live Gemini Calls (graceful fallback to Local Demo if exceeded)
	clientIP := extractClientKey(r)
	if h.cache != nil {
		allowed, _, qErr := h.cache.CheckAndIncrementQuota(ctx, clientIP, h.dailyQuota, 600)
		if qErr == nil && !allowed {
			h.logger.Warn("daily AI live quota reached; falling back to SmartLocalDemoProvider",
				slog.String("client", clientIP))
			events := h.demo.BuildExplainEvents(
				req,
				bundle,
				"Bạn đã dùng hết hạn mức Gemini trực tuyến hôm nay — Duro tự động chuyển sang Gia sư Cục bộ (miễn phí không giới hạn).",
			)
			stream := openNDJSONStream(w, r, false)
			_ = stream.EmitAll(events)
			return
		}
	}

	// 3. Live Gemini / Vertex AI Express Streaming with Smart Runtime Fallback
	stream := openNDJSONStream(w, r, false)
	h.streamLiveExplain(ctx, stream, req, bundle, cacheKey)
}

func (h *Handler) streamLiveExplain(
	ctx context.Context,
	stream *ndjsonStream,
	req contracts.AIExplainRequest,
	bundle *GroundingBundle,
	cacheKey string,
) {
	sysPrompt := BuildExplainSystemInstruction(req, bundle)
	userPrompt := buildExplainUserPrompt(req)
	model := SelectModel(req.Mode)

	temp := float32(0.35)
	cfg := &genai.GenerateContentConfig{
		SystemInstruction: genai.NewContentFromText(sysPrompt, genai.RoleUser),
		Temperature:       &temp,
		MaxOutputTokens:   1200,
	}
	contents := []*genai.Content{
		genai.NewContentFromText(userPrompt, genai.RoleUser),
	}

	isRegister := strings.EqualFold(req.Mode, "register_check")
	var evalEvent contracts.AIStreamEvent
	var variants []contracts.AIRegisterVariant
	if isRegister {
		fix, score := EvaluateLearnerSentence(req.TargetText, bundle.Tokens)
		variants = BuildThreeRegisterVariants(req.TargetText, bundle.Tokens, fix)
		evalEvent = contracts.AIStreamEvent{
			Type:             "turn_evaluation",
			BackendMode:      string(h.clients.Mode()),
			CacheHit:         false,
			GrammarFix:       fix,
			NaturalnessScore: &score,
			RegisterVariants: variants,
		}
	} else {
		evalEvent = contracts.AIStreamEvent{
			Type:        "turn_evaluation",
			BackendMode: string(h.clients.Mode()),
			CacheHit:    false,
		}
	}

	sanitizer := NewRubyStreamSanitizer(bundle.VerifiedReadings)
	var recorded []contracts.AIStreamEvent
	emittedEval := false

	for resp, err := range h.clients.GenerateStream(ctx, model, contents, cfg) {
		if err != nil {
			h.logger.Warn("gemini live explain stream failed; activating SmartLocalDemoProvider fallback",
				slog.String("backend_mode", string(h.clients.Mode())),
				slog.String("model", model),
				slog.String("error", err.Error()),
			)
			if !emittedEval {
				fallbackEvents := h.demo.BuildExplainEvents(
					req,
					bundle,
					"Kết nối Gemini Live tạm thời gián đoạn (mạng/hạn mức/xác thực) — Duro đã tự động chuyển mượt sang Gia sư Cục bộ.",
				)
				_ = stream.EmitAll(fallbackEvents)
				return
			}
			// Partial stream interrupted mid-flight: flush tail and close cleanly
			if tail := sanitizer.FlushTail(); tail != "" {
				_ = stream.Emit(contracts.AIStreamEvent{Type: "reply_delta", DeltaText: tail})
			}
			_ = stream.Emit(contracts.AIStreamEvent{
				Type:        "demo_notice",
				BackendMode: string(ModeLocalDemo),
				DetailVi:    "Luồng Gemini bị ngắt giữa chừng; đã hoàn tất phần còn lại an toàn.",
			})
			_ = stream.Emit(contracts.AIStreamEvent{
				Type:              "turn_metadata",
				BackendMode:       string(h.clients.Mode()),
				RegisterVariants:  variants,
				FollowUpChips:     defaultExplainChips(req),
				ReferencedDictIDs: bundle.ReferencedDictIDs,
			})
			return
		}

		if resp == nil {
			continue
		}
		chunk := resp.Text()
		if chunk == "" {
			continue
		}

		if !emittedEval {
			emittedEval = true
			recorded = append(recorded, evalEvent)
			if err := stream.Emit(evalEvent); err != nil {
				return
			}
		}

		if safeDelta := sanitizer.PushChunk(chunk); safeDelta != "" {
			ev := contracts.AIStreamEvent{
				Type:      "reply_delta",
				DeltaText: safeDelta,
			}
			recorded = append(recorded, ev)
			if err := stream.Emit(ev); err != nil {
				return
			}
		}
	}

	if !emittedEval {
		// Empty candidate response -> seamless fallback to SmartLocalDemoProvider
		h.logger.Warn("gemini live explain returned empty stream; falling back to SmartLocalDemoProvider",
			slog.String("backend_mode", string(h.clients.Mode())))
		fallbackEvents := h.demo.BuildExplainEvents(
			req,
			bundle,
			"Đang sử dụng lời giải từ Gia sư Cục bộ Duro.",
		)
		_ = stream.EmitAll(fallbackEvents)
		return
	}

	if tail := sanitizer.FlushTail(); tail != "" {
		ev := contracts.AIStreamEvent{
			Type:      "reply_delta",
			DeltaText: tail,
		}
		recorded = append(recorded, ev)
		_ = stream.Emit(ev)
	}

	meta := contracts.AIStreamEvent{
		Type:              "turn_metadata",
		BackendMode:       string(h.clients.Mode()),
		RegisterVariants:  variants,
		FollowUpChips:     defaultExplainChips(req),
		ReferencedDictIDs: bundle.ReferencedDictIDs,
	}
	recorded = append(recorded, meta)
	_ = stream.Emit(meta)

	if cacheKey != "" && h.cache != nil && len(recorded) >= 2 {
		_ = h.cache.PutExplain(ctx, cacheKey, req, recorded)
	}
}

// HandleChat serves POST /api/v1/ai/chat (Mode 2 Roleplay N5-N1 & Mode 4 SRS Active Recall).
func (h *Handler) HandleChat(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), defaultStreamTimeout)
	defer cancel()

	var req contracts.AIChatRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAIProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Payload JSON không hợp lệ", "Không thể đọc tin nhắn hội thoại gửi tới Duro AI Sensei.")
		return
	}
	if strings.TrimSpace(req.Mode) == "" {
		req.Mode = "roleplay"
	}
	if strings.TrimSpace(req.UserMessage) == "" && len(req.History) == 0 &&
		!strings.EqualFold(req.Mode, "roleplay") && !strings.EqualFold(req.Mode, "srs_recall") {
		writeAIProblem(w, r, http.StatusBadRequest, "EMPTY_MESSAGE", "Tin nhắn trống", "Vui lòng nhập câu tiếng Nhật hoặc chọn câu gợi ý để trò chuyện.")
		return
	}

	bundle := h.grounder.GroundChat(ctx, req)

	if !h.clients.IsLive() {
		events := h.demo.BuildChatEvents(req, bundle, "")
		stream := openNDJSONStream(w, r, false)
		_ = stream.EmitAll(events)
		return
	}

	clientIP := extractClientKey(r)
	if h.cache != nil {
		allowed, _, qErr := h.cache.CheckAndIncrementQuota(ctx, clientIP, h.dailyQuota, 700)
		if qErr == nil && !allowed {
			h.logger.Warn("daily AI chat quota reached; falling back to SmartLocalDemoProvider",
				slog.String("client", clientIP))
			events := h.demo.BuildChatEvents(
				req,
				bundle,
				"Đã đạt hạn mức Gemini trực tuyến hôm nay — hội thoại tiếp tục mượt mà qua Gia sư Cục bộ Duro.",
			)
			stream := openNDJSONStream(w, r, false)
			_ = stream.EmitAll(events)
			return
		}
	}

	stream := openNDJSONStream(w, r, false)
	h.streamLiveChat(ctx, stream, req, bundle)
}

func (h *Handler) streamLiveChat(
	ctx context.Context,
	stream *ndjsonStream,
	req contracts.AIChatRequest,
	bundle *GroundingBundle,
) {
	sysPrompt := BuildChatSystemInstruction(req, bundle)
	contents := buildChatContents(req)
	model := SelectModel(req.Mode)

	temp := float32(0.55)
	cfg := &genai.GenerateContentConfig{
		SystemInstruction: genai.NewContentFromText(sysPrompt, genai.RoleUser),
		Temperature:       &temp,
		MaxOutputTokens:   800,
	}

	fix, score := EvaluateLearnerSentence(req.UserMessage, bundle.Tokens)
	completedMissions := evaluateCompletedMissions(req.UserMessage, bundle.Tokens, req.Missions, len(req.History))
	var matchedSrs []string
	if strings.EqualFold(req.Mode, "srs_recall") {
		matchedSrs = matchSrsTargetsInMessage(req.UserMessage, bundle.Tokens, req.SrsTargetIDs, bundle, h.demo.deinf)
	}

	evalEvent := contracts.AIStreamEvent{
		Type:                "turn_evaluation",
		BackendMode:         string(h.clients.Mode()),
		GrammarFix:          fix,
		NaturalnessScore:    &score,
		CompletedMissionIDs: completedMissions,
		MatchedSrsTargetIDs: matchedSrs,
	}

	sanitizer := NewRubyStreamSanitizer(bundle.VerifiedReadings)
	emittedEval := false

	for resp, err := range h.clients.GenerateStream(ctx, model, contents, cfg) {
		if err != nil {
			h.logger.Warn("gemini live chat stream failed; activating SmartLocalDemoProvider fallback",
				slog.String("backend_mode", string(h.clients.Mode())),
				slog.String("model", model),
				slog.String("error", err.Error()),
			)
			if !emittedEval {
				fallbackEvents := h.demo.BuildChatEvents(
					req,
					bundle,
					"Kết nối Gemini Live tạm thời gián đoạn — Duro tự động chuyển mượt sang Gia sư Cục bộ để cuộc trò chuyện không bị đứt quãng.",
				)
				_ = stream.EmitAll(fallbackEvents)
				return
			}
			if tail := sanitizer.FlushTail(); tail != "" {
				_ = stream.Emit(contracts.AIStreamEvent{Type: "reply_delta", DeltaText: tail})
			}
			_ = stream.Emit(contracts.AIStreamEvent{
				Type:        "demo_notice",
				BackendMode: string(ModeLocalDemo),
				DetailVi:    "Luồng Gemini bị gián đoạn; đã đóng lượt hội thoại an toàn.",
			})
			_, transVi, suggestions := pickScenarioTurn(req.ScenarioID, req.UserJlptLevel, req.UserMessage, req.Missions, completedMissions)
			_ = stream.Emit(contracts.AIStreamEvent{
				Type:              "turn_metadata",
				BackendMode:       string(h.clients.Mode()),
				TranslationVi:     transVi,
				SuggestedReplies:  suggestions,
				ReferencedDictIDs: bundle.ReferencedDictIDs,
			})
			return
		}

		if resp == nil {
			continue
		}
		chunk := resp.Text()
		if chunk == "" {
			continue
		}

		if !emittedEval {
			emittedEval = true
			if err := stream.Emit(evalEvent); err != nil {
				return
			}
		}

		if safeDelta := sanitizer.PushChunk(chunk); safeDelta != "" {
			if err := stream.Emit(contracts.AIStreamEvent{
				Type:      "reply_delta",
				DeltaText: safeDelta,
			}); err != nil {
				return
			}
		}
	}

	if !emittedEval {
		fallbackEvents := h.demo.BuildChatEvents(
			req,
			bundle,
			"Đang sử dụng phản hồi từ Gia sư Cục bộ Duro.",
		)
		_ = stream.EmitAll(fallbackEvents)
		return
	}

	if tail := sanitizer.FlushTail(); tail != "" {
		_ = stream.Emit(contracts.AIStreamEvent{
			Type:      "reply_delta",
			DeltaText: tail,
		})
	}

	_, _, suggestions := pickScenarioTurn(req.ScenarioID, req.UserJlptLevel, req.UserMessage, req.Missions, completedMissions)
	_ = stream.Emit(contracts.AIStreamEvent{
		Type:              "turn_metadata",
		BackendMode:       string(h.clients.Mode()),
		SuggestedReplies:  suggestions,
		FollowUpChips:     []string{"Giải thích ngữ pháp câu vừa rồi", "Gợi ý cách diễn đạt tự nhiên hơn"},
		ReferencedDictIDs: bundle.ReferencedDictIDs,
	})
}

func buildExplainUserPrompt(req contracts.AIExplainRequest) string {
	var sb strings.Builder
	mode := strings.ToLower(strings.TrimSpace(req.Mode))
	switch mode {
	case "register_check":
		sb.WriteString("Hãy phân tích độ tự nhiên và so sánh 3 thanh ghi (タメ口 / 丁寧語 / 敬語) bằng tiếng Việt kèm câu mẫu [漢字]{ふりがな} cho câu sau:\n")
	case "deep_translate":
		sb.WriteString("Hãy dịch sâu và mổ xẻ cấu trúc mệnh đề SOV, trợ từ của đoạn tiếng Nhật sau bằng tiếng Việt (mọi chữ Kanji viết dạng [漢字]{ふりがな}):\n")
	default:
		sb.WriteString("Hãy giải thích chuyên sâu, ngắn gọn, dễ nhớ cho người Việt (mọi chữ Kanji viết dạng [漢字]{ふりがな}) về mục sau:\n")
	}
	if req.TargetType != "" {
		sb.WriteString("- Phân loại: " + req.TargetType + "\n")
	}
	if req.TargetText != "" {
		sb.WriteString("- Nội dung tiếng Nhật: " + req.TargetText + "\n")
	}
	if req.PromptChipID != "" {
		sb.WriteString("- Chủ đề trọng tâm (Chip): " + req.PromptChipID + "\n")
	}
	if req.CustomQuestionVi != "" {
		sb.WriteString("- Câu hỏi cụ thể của người học: " + req.CustomQuestionVi + "\n")
	}
	return sb.String()
}

func buildChatContents(req contracts.AIChatRequest) []*genai.Content {
	var out []*genai.Content
	// Keep last 10 turns to bound token cost while preserving full conversational coherence
	start := 0
	if len(req.History) > 10 {
		start = len(req.History) - 10
	}
	for _, msg := range req.History[start:] {
		if strings.TrimSpace(msg.ContentRuby) == "" {
			continue
		}
		var role genai.Role = genai.RoleUser
		if strings.EqualFold(msg.Role, "assistant") || strings.EqualFold(msg.Role, "model") {
			role = genai.RoleModel
		}
		out = append(out, genai.NewContentFromText(msg.ContentRuby, role))
	}

	userMsg := strings.TrimSpace(req.UserMessage)
	if userMsg == "" {
		if strings.EqualFold(req.Mode, "srs_recall") {
			userMsg = "Hãy mở đầu phiên ôn tập Socratic bằng một câu hỏi tình huống tiếng Nhật tự nhiên (dùng [漢字]{ふりがな}, không nói lộ từ mục tiêu)."
		} else {
			userMsg = "Hãy bắt đầu đóng vai mở lời chào đầu tiên phù hợp với kịch bản " + req.ScenarioID + " bằng tiếng Nhật ([漢字]{ふりがな})."
		}
	}
	out = append(out, genai.NewContentFromText(userMsg, genai.RoleUser))
	return out
}

func defaultExplainChips(req contracts.AIExplainRequest) []string {
	switch strings.ToLower(strings.TrimSpace(req.TargetType)) {
	case "kanji":
		return []string{"Mẹo nhớ âm On từ Hán Việt", "Các chữ Kanji dễ nhìn nhầm", "Từ ghép hay ra thi JLPT"}
	case "grammar":
		return []string{"So sánh với mẫu ngữ pháp dễ nhầm", "Khi nào KHÔNG được dùng mẫu này?", "Ví dụ hội thoại thực tế"}
	default:
		return []string{"Phân biệt từ đồng nghĩa", "Cụm từ đi kèm (Collocations)", "Đặt 3 câu ví dụ thực tế"}
	}
}

func extractClientKey(r *http.Request) string {
	if ip := middleware.GetClientIP(r.Context()); ip != "" {
		return ip
	}
	host := r.RemoteAddr
	if idx := strings.LastIndex(host, ":"); idx > 0 {
		return host[:idx]
	}
	if host != "" {
		return host
	}
	return "local"
}

func writeAIProblem(w http.ResponseWriter, r *http.Request, status int, code, title, detailVi string) {
	w.Header().Set("Content-Type", "application/problem+json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(contracts.ProblemDetail{
		Type:      "https://duro.vn/problems/" + strings.ToLower(strings.ReplaceAll(code, "_", "-")),
		Title:     title,
		Status:    status,
		Code:      code,
		DetailVi:  detailVi,
		RequestID: middleware.GetReqID(r.Context()),
	})
}
