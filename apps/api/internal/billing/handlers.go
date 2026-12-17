package billing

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

	"github.com/BenWork17/duro/apps/api/internal/auth"
	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/BenWork17/duro/apps/api/internal/platform/httpx"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/httprate"
	"google.golang.org/genai"
)

// ByokVerifyFunc validates a user-supplied Gemini/Vertex API key without logging it.
type ByokVerifyFunc func(ctx context.Context, rawKey string) (valid bool, backendMode string, detailVi string)

// HandlerConfig parameterizes /api/v1/entitlements/* and /api/v1/billing/* routes.
type HandlerConfig struct {
	AllowLocalOrigins      bool // Allows non-HTTPS BYOK verify on local dev
	SensitiveRatePerMinute int  // Default: 10 in prod, 60 in dev
	ByokVerifier           ByokVerifyFunc
}

// Handler serves public/authenticated entitlements and billing HTTP endpoints.
type Handler struct {
	store  *Store
	authMW *auth.Middleware
	cfg    HandlerConfig
	logger *slog.Logger
}

// NewHandler creates a Billing HTTP handler.
func NewHandler(store *Store, authMW *auth.Middleware, cfg HandlerConfig, logger *slog.Logger) *Handler {
	if logger == nil {
		logger = slog.Default()
	}
	if cfg.SensitiveRatePerMinute <= 0 {
		if cfg.AllowLocalOrigins {
			cfg.SensitiveRatePerMinute = 60
		} else {
			cfg.SensitiveRatePerMinute = 10
		}
	}
	if cfg.ByokVerifier == nil {
		cfg.ByokVerifier = defaultVerifyByokKey
	}
	return &Handler{
		store:  store,
		authMW: authMW,
		cfg:    cfg,
		logger: logger,
	}
}

// AttachConfigVersionHeader returns middleware that sets X-Duro-Config-Version and
// X-Duro-Billing-Enabled headers from the lock-free atomic snapshot.
// MUST be mounted ONLY on no-store routes (/auth, /entitlements, /billing, /ai, /sync, /nlp, /admin)
// and NEVER on public cached /dict or /kanji routes.
func AttachConfigVersionHeader(store *Store) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if store != nil {
				snap := store.Snapshot()
				w.Header().Set("X-Duro-Config-Version", strconv.FormatInt(snap.ConfigVersion, 10))
				w.Header().Set("X-Duro-Billing-Enabled", strconv.FormatBool(snap.Settings.BillingEnabled))
			}
			next.ServeHTTP(w, r)
		})
	}
}

// EntitlementsRoutes builds the Chi sub-router mounted at /api/v1/entitlements.
func (h *Handler) EntitlementsRoutes() chi.Router {
	r := chi.NewRouter()
	r.Use(auth.NoStore)
	if h.authMW != nil {
		r.Use(h.authMW.OptionalAuth)
	}
	r.Get("/me", h.HandleEntitlementsMe)
	return r
}

// BillingRoutes builds the Chi sub-router mounted at /api/v1/billing.
func (h *Handler) BillingRoutes() chi.Router {
	r := chi.NewRouter()
	r.Use(auth.NoStore)
	r.Use(middleware.RequestSize(16 * 1024))

	r.Get("/plans", h.HandleGetPlans)

	sensitiveLimiter := httprate.Limit(
		h.cfg.SensitiveRatePerMinute,
		time.Minute,
		httprate.WithKeyFuncs(func(req *http.Request) (string, error) {
			if u, ok := auth.UserFromContext(req.Context()); ok && u.ID != "" {
				return "bill:" + u.ID, nil
			}
			return auth.ClientIPKey(req)
		}),
		httprate.WithLimitHandler(func(w http.ResponseWriter, req *http.Request) {
			httpx.WriteProblem(
				w, req, http.StatusTooManyRequests,
				"RATE_LIMIT_EXCEEDED",
				"Thao tác gói cước quá nhanh",
				"Bạn đã gửi quá nhiều yêu cầu kích hoạt/xác minh liên tiếp. Vui lòng đợi ít giây rồi thử lại.",
				15,
			)
		}),
	)

	r.Group(func(protected chi.Router) {
		if h.authMW != nil {
			protected.Use(h.authMW.RequireAuth)
		}
		protected.Use(sensitiveLimiter)
		protected.Post("/redeem", h.HandleRedeemCode)
		protected.Post("/byok/verify", h.HandleByokVerify)
	})

	return r
}

// HandleEntitlementsMe serves GET /api/v1/entitlements/me (200 OK for both Guests and logged-in users).
func (h *Handler) HandleEntitlementsMe(w http.ResponseWriter, r *http.Request) {
	var userPtr *contracts.AuthUser
	if u, ok := auth.UserFromContext(r.Context()); ok {
		uCopy := u
		userPtr = &uCopy
	}
	ent := h.store.ResolveForRequest(r.Context(), r, userPtr)
	writeBillingJSON(w, http.StatusOK, ent)
}

// HandleGetPlans serves GET /api/v1/billing/plans.
func (h *Handler) HandleGetPlans(w http.ResponseWriter, _ *http.Request) {
	writeBillingJSON(w, http.StatusOK, h.store.GetPlansResponse())
}

// HandleRedeemCode serves POST /api/v1/billing/redeem (RequireAuth + SensitiveRate).
func (h *Handler) HandleRedeemCode(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFromContext(r.Context())
	if !ok {
		httpx.WriteProblem(w, r, http.StatusUnauthorized, "AUTH_REQUIRED", "Yêu cầu đăng nhập", "Vui lòng đăng nhập để kích hoạt mã nâng cấp.", 0)
		return
	}

	var req contracts.RedeemCodeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			httpx.WriteProblem(w, r, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "Dữ liệu quá lớn", "Kích thước yêu cầu vượt quá giới hạn cho phép.", 0)
			return
		}
		httpx.WriteProblem(w, r, http.StatusBadRequest, "BILLING_INVALID_CODE", "Dữ liệu không hợp lệ", "Vui lòng nhập mã nâng cấp hợp lệ.", 0)
		return
	}

	now := time.Now().UTC()
	updatedUser, codeItem, err := h.store.RedeemCode(r.Context(), user, req.Code, now)
	if err != nil {
		switch {
		case errors.Is(err, ErrCodeNotFound):
			httpx.WriteProblem(w, r, http.StatusNotFound, "BILLING_CODE_NOT_FOUND", "Không tìm thấy mã nâng cấp", "Mã nâng cấp không tồn tại. Vui lòng kiểm tra lại ký tự.", 0)
		case errors.Is(err, ErrCodeRevoked):
			httpx.WriteProblem(w, r, http.StatusGone, "BILLING_CODE_REVOKED", "Mã nâng cấp đã bị thu hồi", "Mã này đã bị quản trị viên thu hồi và không còn hiệu lực.", 0)
		case errors.Is(err, ErrCodeExpired):
			httpx.WriteProblem(w, r, http.StatusGone, "BILLING_CODE_EXPIRED", "Mã nâng cấp đã hết hạn", "Mã này đã quá hạn sử dụng.", 0)
		case errors.Is(err, ErrCodeExhausted):
			httpx.WriteProblem(w, r, http.StatusConflict, "BILLING_CODE_EXHAUSTED", "Mã nâng cấp đã hết lượt dùng", "Mã này đã đạt số lượt kích hoạt tối đa.", 0)
		case errors.Is(err, ErrCodeAlreadyUsed):
			httpx.WriteProblem(w, r, http.StatusConflict, "BILLING_CODE_ALREADY_USED", "Bạn đã dùng mã này", "Tài khoản của bạn đã kích hoạt mã nâng cấp này trước đó.", 0)
		case errors.Is(err, ErrAlreadyUltra):
			httpx.WriteProblem(w, r, http.StatusConflict, "BILLING_ALREADY_ULTRA", "Bạn đã sở hữu gói Ultra Vĩnh viễn", "Tài khoản của bạn đã có gói Ultra Vĩnh viễn nên không cần kích hoạt thêm mã Pro.", 0)
		default:
			h.logger.ErrorContext(r.Context(), "redeem code failed", slog.String("user_id", user.ID), slog.String("error", err.Error()))
			httpx.WriteProblem(w, r, http.StatusInternalServerError, "INTERNAL_SERVER_ERROR", "Lỗi kích hoạt mã nâng cấp", "Không thể kích hoạt mã lúc này. Vui lòng thử lại sau.", 0)
		}
		return
	}

	ent := h.store.ResolveForRequest(r.Context(), r, &updatedUser)
	msg := fmt.Sprintf("Kích hoạt thành công gói PRO (%d ngày)!", codeItem.DurationDays)
	if codeItem.PlanTier == TierUltra {
		msg = "Kích hoạt thành công gói ULTRA (Vĩnh viễn)!"
	}
	writeBillingJSON(w, http.StatusOK, contracts.RedeemCodeResponse{
		OK:           true,
		Code:         codeItem.Code,
		MessageVi:    msg,
		User:         updatedUser,
		Entitlements: ent,
	})
}

// HandleByokVerify serves POST /api/v1/billing/byok/verify (RequireAuth, SensitiveRate, HTTPS-only in prod).
// NEVER logs the user's API key!
func (h *Handler) HandleByokVerify(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFromContext(r.Context())
	if !ok {
		httpx.WriteProblem(w, r, http.StatusUnauthorized, "AUTH_REQUIRED", "Yêu cầu đăng nhập", "Vui lòng đăng nhập để xác minh khóa Gemini BYOK.", 0)
		return
	}

	if !h.cfg.AllowLocalOrigins && !auth.IsHTTPSRequest(r) {
		httpx.WriteProblem(w, r, http.StatusBadRequest, "BILLING_HTTPS_REQUIRED", "Yêu cầu kết nối HTTPS", "Xác minh khóa API riêng (BYOK) yêu cầu kết nối HTTPS được mã hóa.", 0)
		return
	}

	ent := h.store.ResolveForRequest(r.Context(), r, &user)
	if !ent.Features[FeatureByokAi] {
		httpx.WriteProblem(w, r, http.StatusPaymentRequired, "BILLING_BYOK_REQUIRED", "Tính năng dành cho gói Ultra", "Tính năng dùng khóa Gemini riêng (BYOK) chỉ khả dụng trên gói Ultra (Vĩnh viễn).", 0)
		return
	}

	rawKey := strings.TrimSpace(r.Header.Get("X-Duro-Byok-Key"))
	if rawKey == "" && r.Body != nil {
		var req contracts.ByokVerifyRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err == nil {
			rawKey = strings.TrimSpace(req.ApiKey)
		}
	}
	if len(rawKey) < 16 || len(rawKey) > 256 {
		httpx.WriteProblem(w, r, http.StatusBadRequest, "BYOK_INVALID_KEY_FORMAT", "Định dạng khóa API không hợp lệ", "Khóa Gemini / Vertex API không đúng định dạng (cần truyền qua header X-Duro-Byok-Key).", 0)
		return
	}

	verifyCtx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	valid, mode, msgVi := h.cfg.ByokVerifier(verifyCtx, rawKey)
	if !valid {
		writeBillingJSON(w, http.StatusOK, contracts.ByokVerifyResponse{
			Valid:       false,
			BackendMode: mode,
			MessageVi:   msgVi,
		})
		return
	}
	writeBillingJSON(w, http.StatusOK, contracts.ByokVerifyResponse{
		Valid:       true,
		BackendMode: mode,
		MessageVi:   msgVi,
	})
}

func defaultVerifyByokKey(ctx context.Context, rawKey string) (bool, string, string) {
	key := strings.TrimSpace(rawKey)
	backend := genai.BackendGeminiAPI
	mode := "gemini_developer_api"
	if strings.HasPrefix(key, "AQ.") {
		backend = genai.BackendVertexAI
		mode = "vertex_ai_express"
	} else if !strings.HasPrefix(key, "AIza") {
		return false, mode, "Khóa API phải bắt đầu bằng AIza (Gemini Developer API) hoặc AQ. (Vertex AI Express)."
	}

	client, err := genai.NewClient(ctx, &genai.ClientConfig{
		APIKey:  key,
		Backend: backend,
	})
	if err != nil {
		return false, mode, "Không thể khởi tạo kết nối Gemini với khóa API này."
	}

	// Lightweight probe against Gemini 2.5 Flash Lite with maxOutputTokens=1.
	_, err = client.Models.GenerateContent(ctx, "gemini-2.5-flash-lite", genai.Text("ping"), &genai.GenerateContentConfig{
		MaxOutputTokens: 1,
	})
	if err != nil {
		return false, mode, "Khóa API không hợp lệ, đã hết hạn mức hoặc bị từ chối bởi Google AI."
	}
	return true, mode, "Khóa API hợp lệ và sẵn sàng sử dụng cho Duro AI Sensei (BYOK)."
}

func writeBillingJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
