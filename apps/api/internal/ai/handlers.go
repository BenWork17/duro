package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/BenWork17/duro/apps/api/internal/auth"
	"github.com/BenWork17/duro/apps/api/internal/billing"
	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/BenWork17/duro/apps/api/internal/nlp"
	"github.com/BenWork17/duro/apps/api/internal/platform/httpx"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"google.golang.org/genai"
)

const (
	defaultStreamTimeout    = 60 * time.Second
	defaultDailyFreshQuota  = 300
	maxExplainTargetRunes   = 2500
	maxQuestionViRunes      = 1000
	maxChatMessageRunes     = 2000
	maxChatHistoryItems     = 24
	maxChatHistoryTurnRunes = 3000
	maxSrsTargetsPerTurn    = 20
	maxMissionsPerTurn      = 12
)

// ByokClientFactory creates a per-request ClientManager from a user-supplied Gemini API key.
// Overridable in tests to inject a deterministic HTTP client.
type ByokClientFactory func(ctx context.Context, apiKey string) *ClientManager

// Handler serves POST /api/v1/ai/explain and POST /api/v1/ai/chat over 3-phase NDJSON.
type Handler struct {
	clients    *ClientManager
	cache      *CacheStore
	grounder   *Grounder
	demo       *SmartLocalDemoProvider
	tok        *nlp.Tokenizer
	logger     *slog.Logger
	dailyQuota int
	authMW     *auth.Middleware
	billing    *billing.Store
	byokMaker  ByokClientFactory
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

// SetAuthBilling wires OptionalAuth and the billing entitlements store onto the AI handler.
func (h *Handler) SetAuthBilling(authMW *auth.Middleware, billingStore *billing.Store) *Handler {
	h.authMW = authMW
	h.billing = billingStore
	return h
}

// SetByokClientFactory overrides per-request BYOK client construction (used for deterministic tests).
func (h *Handler) SetByokClientFactory(fn ByokClientFactory) *Handler {
	h.byokMaker = fn
	return h
}

// BackendMode returns the active server-configured AI backend mode string.
func (h *Handler) BackendMode() string {
	if h == nil || h.clients == nil {
		return string(ModeLocalDemo)
	}
	return string(h.clients.Mode())
}

// Routes returns the Chi sub-router mounted at /api/v1/ai.
func (h *Handler) Routes() chi.Router {
	r := chi.NewRouter()
	if h.authMW != nil {
		r.Use(h.authMW.OptionalAuth)
	}
	r.Post("/explain", h.HandleExplain)
	r.Post("/chat", h.HandleChat)
	return r
}

func (h *Handler) buildByokClient(ctx context.Context, apiKey string) *ClientManager {
	if h.byokMaker != nil {
		return h.byokMaker(ctx, apiKey)
	}
	return NewClientManager(ctx, apiKey, h.logger)
}

func (h *Handler) resolveBillingState(r *http.Request) (*contracts.AuthUser, *billing.ConfigSnapshot, *contracts.EffectiveEntitlements) {
	var userPtr *contracts.AuthUser
	if u, ok := auth.UserFromContext(r.Context()); ok {
		uCopy := u
		userPtr = &uCopy
	}
	if h.billing == nil {
		return userPtr, nil, nil
	}
	snap := h.billing.Snapshot()
	ent := billing.ResolveEntitlements(snap.Settings, snap.ConfigVersion, userPtr, contracts.UsageSnapshot{}, time.Now().UTC())
	return userPtr, &snap, &ent
}

func setPreStreamBillingHeaders(w http.ResponseWriter, snap *billing.ConfigSnapshot, remaining *int) {
	if snap != nil {
		w.Header().Set("X-Duro-Config-Version", strconv.FormatInt(snap.ConfigVersion, 10))
		w.Header().Set("X-Duro-Billing-Enabled", strconv.FormatBool(snap.Settings.BillingEnabled))
	}
	if remaining != nil {
		w.Header().Set("X-Duro-AI-Remaining", strconv.Itoa(*remaining))
	}
}

func (h *Handler) peekRemainingAICredits(ctx context.Context, r *http.Request, userPtr *contracts.AuthUser, ent *contracts.EffectiveEntitlements) int {
	if h.billing == nil || ent == nil {
		return -1
	}
	dailyCap := ent.Limits.AiCreditsDaily
	monthlyCap := ent.Limits.AiCreditsMonthly
	if dailyCap < 0 && monthlyCap < 0 {
		return -1
	}
	subjectKey, _ := billing.SubjectForRequest(r, userPtr)
	snap := h.billing.GetUsageSnapshot(ctx, subjectKey, time.Now().UTC())
	rem := -1
	if dailyCap >= 0 {
		rem = max(0, dailyCap-snap.AiCreditsToday)
	}
	if monthlyCap >= 0 {
		mRem := max(0, monthlyCap-snap.AiCreditsMonth)
		if rem < 0 || mRem < rem {
			rem = mRem
		}
	}
	return rem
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
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeAIProblem(w, r, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "Dữ liệu gửi lên quá lớn", "Kích thước yêu cầu vượt quá giới hạn 256 KiB cho phép.")
			return
		}
		writeAIProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Payload JSON không hợp lệ", "Không thể đọc yêu cầu giải thích cho Duro AI Sensei.")
		return
	}
	mode := strings.ToLower(strings.TrimSpace(req.Mode))
	if mode == "" {
		mode = "micro_tutor"
	}
	switch mode {
	case "micro_tutor", "register_check", "deep_translate":
		req.Mode = mode
	default:
		writeAIProblem(w, r, http.StatusBadRequest, "INVALID_INPUT", "Chế độ AI không hợp lệ", "Chế độ giải thích phải là micro_tutor, register_check hoặc deep_translate.")
		return
	}

	jlpt, ok := ValidateJlptLevel(req.UserJlptLevel)
	if !ok {
		writeAIProblem(w, r, http.StatusBadRequest, "INVALID_INPUT", "Trình độ JLPT không hợp lệ", "Trình độ JLPT chỉ chấp nhận N5, N4, N3, N2 hoặc N1.")
		return
	}
	req.UserJlptLevel = jlpt

	targetType, ok := ValidateTargetType(req.TargetType)
	if !ok {
		writeAIProblem(w, r, http.StatusBadRequest, "INVALID_INPUT", "Loại mục tiêu không hợp lệ", "targetType chỉ chấp nhận vocab, kanji, grammar, sentence hoặc example.")
		return
	}
	req.TargetType = targetType

	chipID, ok := ValidateSafeIdentifier(req.PromptChipID)
	if !ok {
		writeAIProblem(w, r, http.StatusBadRequest, "INVALID_INPUT", "Mã gợi ý không hợp lệ", "promptChipId chỉ chấp nhận ký tự chữ, số, dấu gạch dưới và gạch ngang (tối đa 64 ký tự).")
		return
	}
	req.PromptChipID = chipID

	if strings.TrimSpace(req.TargetText) == "" && strings.TrimSpace(req.TargetID) == "" && strings.TrimSpace(req.CustomQuestionVi) == "" {
		writeAIProblem(w, r, http.StatusBadRequest, "EMPTY_EXPLAIN_TARGET", "Thiếu nội dung cần giải thích", "Vui lòng truyền targetText, targetId hoặc câu hỏi tiếng Việt.")
		return
	}
	if utf8.RuneCountInString(req.TargetText) > maxExplainTargetRunes || utf8.RuneCountInString(req.CustomQuestionVi) > maxQuestionViRunes {
		writeAIProblem(w, r, http.StatusBadRequest, "EXPLAIN_INPUT_TOO_LONG", "Nội dung quá dài", "Đoạn văn cần giải thích tối đa 2.500 ký tự và câu hỏi tối đa 1.000 ký tự.")
		return
	}

	userPtr, snap, ent := h.resolveBillingState(r)
	byokKey := strings.TrimSpace(r.Header.Get("X-Duro-Byok-Key"))
	isByok := byokKey != ""
	activeClients := h.clients
	if isByok {
		if ent != nil && !ent.Features[billing.FeatureByokAi] {
			setPreStreamBillingHeaders(w, snap, nil)
			writeAIProblem(w, r, http.StatusPaymentRequired, "BILLING_BYOK_REQUIRED", "BYOK AI yêu cầu gói Ultra", "Tính năng dùng API Key Gemini cá nhân (BYOK) chỉ mở cho gói Ultra hoặc khi chế độ Miễn phí toàn bộ đang bật.")
			return
		}
		activeClients = h.buildByokClient(ctx, byokKey)
	}

	// 1. Shared SQLite SHA-256 Cache Hit (only for non-BYOK live requests & cacheable queries; 0 credits!)
	cacheKey := ""
	if !isByok && activeClients.IsLive() && IsCacheableExplain(req) {
		cacheKey = string(activeClients.Mode()) + ":" + BuildExplainCacheKey(req)
		if h.cache != nil {
			if cachedEvents, hit, err := h.cache.GetExplain(ctx, cacheKey); err == nil && hit && len(cachedEvents) > 0 {
				var remPtr *int
				if ent != nil {
					rem := h.peekRemainingAICredits(ctx, r, userPtr, ent)
					remPtr = &rem
				}
				setPreStreamBillingHeaders(w, snap, remPtr)
				stream := openNDJSONStream(w, r, true)
				_ = stream.EmitAll(cachedEvents)
				return
			}
		}
	}

	bundle := h.grounder.GroundExplain(ctx, req)

	// 2. Local Demo Mode when GEMINI_API_KEY is empty (NEVER write to shared ai_explanation_cache!)
	if !activeClients.IsLive() {
		var remPtr *int
		if isByok {
			unlim := -1
			remPtr = &unlim
		} else if ent != nil {
			rem := h.peekRemainingAICredits(ctx, r, userPtr, ent)
			remPtr = &rem
		}
		setPreStreamBillingHeaders(w, snap, remPtr)
		events := h.demo.BuildExplainEvents(ctx, req, bundle, "")
		stream := openNDJSONStream(w, r, false)
		_ = stream.EmitAll(events)
		return
	}

	// 3. Quota / Billing Credit Enforcement for Live Gemini Calls (BYOK skips server credit deduction)
	var remPtr *int
	if isByok {
		unlim := -1
		remPtr = &unlim
	} else if h.billing != nil && ent != nil {
		subjectKey, _ := billing.SubjectForRequest(r, userPtr)
		allowed, rem, _, qErr := h.billing.ConsumeAICredit(ctx, r, userPtr, *ent, time.Now().UTC())
		if qErr != nil {
			// Fail-closed: never bypass quota on DB error; degrade safely to SmartLocalDemoProvider.
			h.logger.ErrorContext(ctx, "billing AI quota check failed (fail-closed -> local demo)",
				slog.String("subject", subjectKey),
				slog.String("error", qErr.Error()),
			)
			setPreStreamBillingHeaders(w, snap, nil)
			events := h.demo.BuildExplainEvents(ctx, req, bundle, "Hệ thống kiểm tra hạn mức tạm gián đoạn — Duro chuyển an toàn sang Gia sư Cục bộ.")
			stream := openNDJSONStream(w, r, false)
			_ = stream.EmitAll(events)
			return
		}
		if !allowed {
			zero := 0
			setPreStreamBillingHeaders(w, snap, &zero)
			if ent.BillingEnabled {
				writeAIProblem(
					w, r, http.StatusPaymentRequired,
					"BILLING_AI_QUOTA_EXCEEDED",
					"Đã hết lượt AI Sensei trong chu kỳ hiện tại",
					"Bạn đã dùng hết hạn mức lượt AI Sensei của gói hiện tại. Hãy nâng cấp gói hoặc quay lại vào ngày mai.",
				)
				return
			}
			// Billing kill-switch OFF: global anti-abuse cap reached -> graceful local demo fallback
			events := h.demo.BuildExplainEvents(
				ctx, req, bundle,
				"Bạn đã đạt ngưỡng chống lạm dụng Gemini hôm nay — Duro tự động chuyển mượt sang Gia sư Cục bộ (miễn phí không giới hạn).",
			)
			stream := openNDJSONStream(w, r, false)
			_ = stream.EmitAll(events)
			return
		}
		remPtr = &rem
	} else if h.cache != nil {
		clientIP := extractClientKey(r)
		allowed, rem, qErr := h.cache.CheckAndIncrementQuota(ctx, clientIP, h.dailyQuota, 600)
		if qErr != nil {
			// Fail-closed on DB error
			h.logger.ErrorContext(ctx, "daily AI quota DB check failed (fail-closed -> local demo)",
				slog.String("client", clientIP),
				slog.String("error", qErr.Error()),
			)
			events := h.demo.BuildExplainEvents(ctx, req, bundle, "Hệ thống kiểm tra hạn mức tạm gián đoạn — Duro chuyển an toàn sang Gia sư Cục bộ.")
			stream := openNDJSONStream(w, r, false)
			_ = stream.EmitAll(events)
			return
		}
		if !allowed {
			h.logger.Warn("daily AI live quota reached; falling back to SmartLocalDemoProvider",
				slog.String("client", clientIP))
			zero := 0
			setPreStreamBillingHeaders(w, snap, &zero)
			events := h.demo.BuildExplainEvents(
				ctx,
				req,
				bundle,
				"Bạn đã dùng hết hạn mức Gemini trực tuyến hôm nay — Duro tự động chuyển sang Gia sư Cục bộ (miễn phí không giới hạn).",
			)
			stream := openNDJSONStream(w, r, false)
			_ = stream.EmitAll(events)
			return
		}
		remPtr = &rem
	}

	// 4. Live Gemini / Vertex AI Express Streaming with Smart Runtime Fallback
	setPreStreamBillingHeaders(w, snap, remPtr)
	stream := openNDJSONStream(w, r, false)
	h.streamLiveExplain(ctx, activeClients, stream, req, bundle, cacheKey)
}

func (h *Handler) streamLiveExplain(
	ctx context.Context,
	clients *ClientManager,
	stream *ndjsonStream,
	req contracts.AIExplainRequest,
	bundle *GroundingBundle,
	cacheKey string,
) {
	sysPrompt := BuildExplainSystemInstruction(req, bundle)
	userPrompt := buildExplainUserPrompt(req)
	model := SelectModel(req.Mode)

	temp := float32(0.35)
	thinkingBudget := int32(0)
	cfg := &genai.GenerateContentConfig{
		SystemInstruction: &genai.Content{Parts: []*genai.Part{{Text: sysPrompt}}},
		Temperature:       &temp,
		MaxOutputTokens:   1200,
		ThinkingConfig:    &genai.ThinkingConfig{ThinkingBudget: &thinkingBudget},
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
			BackendMode:      string(clients.Mode()),
			CacheHit:         false,
			GrammarFix:       fix,
			NaturalnessScore: &score,
			RegisterVariants: variants,
		}
	} else {
		evalEvent = contracts.AIStreamEvent{
			Type:        "turn_evaluation",
			BackendMode: string(clients.Mode()),
			CacheHit:    false,
		}
	}

	sanitizer := NewRubyStreamSanitizer(bundle.VerifiedReadings)
	var recorded []contracts.AIStreamEvent
	emittedEval := false

	for resp, err := range clients.GenerateStream(ctx, model, contents, cfg) {
		if err != nil {
			if ctx.Err() != nil {
				// Client disconnected or stream deadline reached; exit cleanly without wasted fallback work.
				return
			}
			h.logger.Warn("gemini live explain stream failed; activating SmartLocalDemoProvider fallback",
				slog.String("backend_mode", string(clients.Mode())),
				slog.String("model", model),
				slog.String("error", err.Error()),
			)
			if !emittedEval {
				fallbackEvents := h.demo.BuildExplainEvents(
					ctx,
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
				BackendMode:       string(clients.Mode()),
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
		if ctx.Err() != nil {
			return
		}
		// Empty candidate response -> seamless fallback to SmartLocalDemoProvider
		h.logger.Warn("gemini live explain returned empty stream; falling back to SmartLocalDemoProvider",
			slog.String("backend_mode", string(clients.Mode())))
		fallbackEvents := h.demo.BuildExplainEvents(
			ctx,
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
		BackendMode:       string(clients.Mode()),
		RegisterVariants:  variants,
		FollowUpChips:     defaultExplainChips(req),
		ReferencedDictIDs: bundle.ReferencedDictIDs,
	}
	recorded = append(recorded, meta)
	_ = stream.Emit(meta)

	if cacheKey != "" && clients.IsLive() && h.cache != nil && len(recorded) >= 2 {
		putCtx, cancelPut := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
		defer cancelPut()
		_ = h.cache.PutExplain(putCtx, cacheKey, req, recorded)
	}
}

// HandleChat serves POST /api/v1/ai/chat (Mode 2 Roleplay N5-N1 & Mode 4 SRS Active Recall).
func (h *Handler) HandleChat(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), defaultStreamTimeout)
	defer cancel()

	var req contracts.AIChatRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeAIProblem(w, r, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "Dữ liệu gửi lên quá lớn", "Kích thước yêu cầu vượt quá giới hạn 256 KiB cho phép.")
			return
		}
		writeAIProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Payload JSON không hợp lệ", "Không thể đọc tin nhắn hội thoại gửi tới Duro AI Sensei.")
		return
	}
	mode := strings.ToLower(strings.TrimSpace(req.Mode))
	if mode == "" {
		mode = "roleplay"
	}
	switch mode {
	case "roleplay", "srs_recall":
		req.Mode = mode
	default:
		writeAIProblem(w, r, http.StatusBadRequest, "INVALID_INPUT", "Chế độ hội thoại không hợp lệ", "Chế độ hội thoại phải là roleplay hoặc srs_recall.")
		return
	}

	jlpt, ok := ValidateJlptLevel(req.UserJlptLevel)
	if !ok {
		writeAIProblem(w, r, http.StatusBadRequest, "INVALID_INPUT", "Trình độ JLPT không hợp lệ", "Trình độ JLPT chỉ chấp nhận N5, N4, N3, N2 hoặc N1.")
		return
	}
	req.UserJlptLevel = jlpt

	scenarioID, ok := ValidateSafeIdentifier(req.ScenarioID)
	if !ok {
		writeAIProblem(w, r, http.StatusBadRequest, "INVALID_INPUT", "Mã kịch bản không hợp lệ", "scenarioId chỉ chấp nhận ký tự chữ, số, dấu gạch dưới và gạch ngang (tối đa 64 ký tự).")
		return
	}
	req.ScenarioID = scenarioID

	if strings.TrimSpace(req.UserMessage) == "" && len(req.History) == 0 &&
		!strings.EqualFold(req.Mode, "roleplay") && !strings.EqualFold(req.Mode, "srs_recall") {
		writeAIProblem(w, r, http.StatusBadRequest, "EMPTY_MESSAGE", "Tin nhắn trống", "Vui lòng nhập câu tiếng Nhật hoặc chọn câu gợi ý để trò chuyện.")
		return
	}
	if utf8.RuneCountInString(req.UserMessage) > maxChatMessageRunes {
		writeAIProblem(w, r, http.StatusBadRequest, "MESSAGE_TOO_LONG", "Tin nhắn quá dài", "Mỗi lượt hội thoại hỗ trợ tối đa 2.000 ký tự.")
		return
	}
	if len(req.History) > maxChatHistoryItems {
		req.History = req.History[len(req.History)-maxChatHistoryItems:]
	}
	for i := range req.History {
		if utf8.RuneCountInString(req.History[i].ContentRuby) > maxChatHistoryTurnRunes {
			req.History[i].ContentRuby = truncateRunes(req.History[i].ContentRuby, maxChatHistoryTurnRunes)
		}
	}
	if len(req.SrsTargetIDs) > maxSrsTargetsPerTurn {
		req.SrsTargetIDs = req.SrsTargetIDs[:maxSrsTargetsPerTurn]
	}
	if len(req.Missions) > maxMissionsPerTurn {
		req.Missions = req.Missions[:maxMissionsPerTurn]
	}

	userPtr, snap, ent := h.resolveBillingState(r)

	// Enforce Pro scenario gate when billing is enabled
	if ent != nil && ent.BillingEnabled && strings.EqualFold(req.Mode, "roleplay") &&
		!ent.Features[billing.FeatureAiAllScenarios] && !billing.IsFreeStarterScenario(req.ScenarioID) {
		setPreStreamBillingHeaders(w, snap, nil)
		writeAIProblem(
			w, r, http.StatusPaymentRequired,
			"BILLING_PRO_SCENARIO_REQUIRED",
			"Kịch bản Kaiwa nâng cao yêu cầu gói Pro hoặc Ultra",
			"Gói hiện tại mở sẵn các kịch bản nhập môn (Konbini N5, Quán ăn N5). Nâng cấp Pro hoặc Ultra để luyện toàn bộ kịch bản N4–N1.",
		)
		return
	}

	byokKey := strings.TrimSpace(r.Header.Get("X-Duro-Byok-Key"))
	isByok := byokKey != ""
	activeClients := h.clients
	if isByok {
		if ent != nil && !ent.Features[billing.FeatureByokAi] {
			setPreStreamBillingHeaders(w, snap, nil)
			writeAIProblem(w, r, http.StatusPaymentRequired, "BILLING_BYOK_REQUIRED", "BYOK AI yêu cầu gói Ultra", "Tính năng dùng API Key Gemini cá nhân (BYOK) chỉ mở cho gói Ultra hoặc khi chế độ Miễn phí toàn bộ đang bật.")
			return
		}
		activeClients = h.buildByokClient(ctx, byokKey)
	}

	bundle := h.grounder.GroundChat(ctx, req)

	if !activeClients.IsLive() {
		var remPtr *int
		if isByok {
			unlim := -1
			remPtr = &unlim
		} else if ent != nil {
			rem := h.peekRemainingAICredits(ctx, r, userPtr, ent)
			remPtr = &rem
		}
		setPreStreamBillingHeaders(w, snap, remPtr)
		events := h.demo.BuildChatEvents(ctx, req, bundle, "")
		stream := openNDJSONStream(w, r, false)
		_ = stream.EmitAll(events)
		return
	}

	var remPtr *int
	if isByok {
		unlim := -1
		remPtr = &unlim
	} else if h.billing != nil && ent != nil {
		subjectKey, _ := billing.SubjectForRequest(r, userPtr)
		allowed, rem, _, qErr := h.billing.ConsumeAICredit(ctx, r, userPtr, *ent, time.Now().UTC())
		if qErr != nil {
			h.logger.ErrorContext(ctx, "billing AI chat quota check failed (fail-closed -> local demo)",
				slog.String("subject", subjectKey),
				slog.String("error", qErr.Error()),
			)
			setPreStreamBillingHeaders(w, snap, nil)
			events := h.demo.BuildChatEvents(ctx, req, bundle, "Hệ thống kiểm tra hạn mức tạm gián đoạn — hội thoại chuyển an toàn sang Gia sư Cục bộ.")
			stream := openNDJSONStream(w, r, false)
			_ = stream.EmitAll(events)
			return
		}
		if !allowed {
			zero := 0
			setPreStreamBillingHeaders(w, snap, &zero)
			if ent.BillingEnabled {
				writeAIProblem(
					w, r, http.StatusPaymentRequired,
					"BILLING_AI_QUOTA_EXCEEDED",
					"Đã hết lượt AI Sensei trong chu kỳ hiện tại",
					"Bạn đã dùng hết hạn mức lượt AI Sensei của gói hiện tại. Hãy nâng cấp gói hoặc quay lại vào ngày mai.",
				)
				return
			}
			events := h.demo.BuildChatEvents(
				ctx, req, bundle,
				"Đã đạt ngưỡng chống lạm dụng Gemini hôm nay — hội thoại tiếp tục mượt mà qua Gia sư Cục bộ Duro.",
			)
			stream := openNDJSONStream(w, r, false)
			_ = stream.EmitAll(events)
			return
		}
		remPtr = &rem
	} else if h.cache != nil {
		clientIP := extractClientKey(r)
		allowed, rem, qErr := h.cache.CheckAndIncrementQuota(ctx, clientIP, h.dailyQuota, 700)
		if qErr != nil {
			h.logger.ErrorContext(ctx, "daily AI chat quota DB check failed (fail-closed -> local demo)",
				slog.String("client", clientIP),
				slog.String("error", qErr.Error()),
			)
			events := h.demo.BuildChatEvents(ctx, req, bundle, "Hệ thống kiểm tra hạn mức tạm gián đoạn — hội thoại chuyển an toàn sang Gia sư Cục bộ.")
			stream := openNDJSONStream(w, r, false)
			_ = stream.EmitAll(events)
			return
		}
		if !allowed {
			h.logger.Warn("daily AI chat quota reached; falling back to SmartLocalDemoProvider",
				slog.String("client", clientIP))
			zero := 0
			setPreStreamBillingHeaders(w, snap, &zero)
			events := h.demo.BuildChatEvents(
				ctx,
				req,
				bundle,
				"Đã đạt hạn mức Gemini trực tuyến hôm nay — hội thoại tiếp tục mượt mà qua Gia sư Cục bộ Duro.",
			)
			stream := openNDJSONStream(w, r, false)
			_ = stream.EmitAll(events)
			return
		}
		remPtr = &rem
	}

	setPreStreamBillingHeaders(w, snap, remPtr)
	stream := openNDJSONStream(w, r, false)
	h.streamLiveChat(ctx, activeClients, stream, req, bundle)
}

func (h *Handler) streamLiveChat(
	ctx context.Context,
	clients *ClientManager,
	stream *ndjsonStream,
	req contracts.AIChatRequest,
	bundle *GroundingBundle,
) {
	sysPrompt := BuildChatSystemInstruction(req, bundle)
	contents := buildChatContents(req)
	model := SelectModel(req.Mode)

	temp := float32(0.55)
	thinkingBudget := int32(0)
	cfg := &genai.GenerateContentConfig{
		SystemInstruction: &genai.Content{Parts: []*genai.Part{{Text: sysPrompt}}},
		Temperature:       &temp,
		MaxOutputTokens:   800,
		ThinkingConfig:    &genai.ThinkingConfig{ThinkingBudget: &thinkingBudget},
	}

	fix, score := EvaluateLearnerSentence(req.UserMessage, bundle.Tokens)
	completedMissions := evaluateCompletedMissions(req.UserMessage, bundle.Tokens, req.Missions, len(req.History))
	var matchedSrs []string
	if strings.EqualFold(req.Mode, "srs_recall") {
		matchedSrs = matchSrsTargetsInMessage(ctx, req.UserMessage, bundle.Tokens, req.SrsTargetIDs, bundle, h.demo.deinf)
	}

	evalEvent := contracts.AIStreamEvent{
		Type:                "turn_evaluation",
		BackendMode:         string(clients.Mode()),
		GrammarFix:          fix,
		NaturalnessScore:    &score,
		CompletedMissionIDs: completedMissions,
		MatchedSrsTargetIDs: matchedSrs,
	}

	sanitizer := NewRubyStreamSanitizer(bundle.VerifiedReadings)
	emittedEval := false

	for resp, err := range clients.GenerateStream(ctx, model, contents, cfg) {
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			h.logger.Warn("gemini live chat stream failed; activating SmartLocalDemoProvider fallback",
				slog.String("backend_mode", string(clients.Mode())),
				slog.String("model", model),
				slog.String("error", err.Error()),
			)
			if !emittedEval {
				fallbackEvents := h.demo.BuildChatEvents(
					ctx,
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
				BackendMode:       string(clients.Mode()),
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
		if ctx.Err() != nil {
			return
		}
		fallbackEvents := h.demo.BuildChatEvents(
			ctx,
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
		BackendMode:       string(clients.Mode()),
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
	appendTurn := func(text string, role genai.Role) {
		trimmed := strings.TrimSpace(text)
		if trimmed == "" {
			return
		}
		// Gemini & Vertex AI require contents[0] to have RoleUser and strictly alternating user/model turns.
		if len(out) == 0 && role == genai.RoleModel {
			out = append(out, genai.NewContentFromText("(Bắt đầu hội thoại)", genai.RoleUser))
		}
		if len(out) > 0 && out[len(out)-1].Role == string(role) {
			out[len(out)-1].Parts = append(out[len(out)-1].Parts, &genai.Part{Text: "\n" + trimmed})
			return
		}
		out = append(out, genai.NewContentFromText(trimmed, role))
	}

	// Keep last 10 turns for upstream context window while preserving full conversational coherence
	start := 0
	if len(req.History) > 10 {
		start = len(req.History) - 10
	}
	for _, msg := range req.History[start:] {
		var role genai.Role = genai.RoleUser
		if strings.EqualFold(msg.Role, "assistant") || strings.EqualFold(msg.Role, "model") {
			role = genai.RoleModel
		}
		appendTurn(msg.ContentRuby, role)
	}

	userMsg := strings.TrimSpace(req.UserMessage)
	if userMsg == "" {
		if strings.EqualFold(req.Mode, "srs_recall") {
			userMsg = "Hãy mở đầu phiên ôn tập Socratic bằng một câu hỏi tình huống tiếng Nhật tự nhiên (dùng [漢字]{ふりがな}, không nói lộ từ mục tiêu)."
		} else {
			userMsg = "Hãy bắt đầu đóng vai mở lời chào đầu tiên phù hợp với kịch bản " + req.ScenarioID + " bằng tiếng Nhật ([漢字]{ふりがな})."
		}
	}

	// Avoid duplicating userMsg if the client already appended it as the final history turn
	alreadyAppended := false
	if len(out) > 0 && out[len(out)-1].Role == string(genai.RoleUser) {
		parts := out[len(out)-1].Parts
		if len(parts) > 0 && strings.TrimSpace(parts[len(parts)-1].Text) == userMsg {
			alreadyAppended = true
		}
	}
	if !alreadyAppended {
		appendTurn(userMsg, genai.RoleUser)
	}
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
	return httpx.ClientIPFromRequest(r)
}

func writeAIProblem(w http.ResponseWriter, r *http.Request, status int, code, title, detailVi string) {
	w.Header().Set("Content-Type", "application/problem+json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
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
