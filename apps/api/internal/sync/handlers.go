package sync

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/auth"
	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/BenWork17/duro/apps/api/internal/platform/httpx"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/httprate"
)

const MaxSyncBodyBytes = 10 * 1024 * 1024 // 10 MB

// HandlerConfig parameterizes the /api/v1/sync* HTTP handler.
type HandlerConfig struct {
	RatePerMinute int
	MaxBodyBytes  int64
}

// Handler serves POST /api/v1/sync, POST /api/v1/sync/push, and GET /api/v1/sync/pull.
type Handler struct {
	store  *Store
	authMW *auth.Middleware
	cfg    HandlerConfig
	logger *slog.Logger
}

// NewHandler creates a Cloud Sync HTTP handler guarded by auth.Middleware.RequireAuth.
func NewHandler(store *Store, authMW *auth.Middleware, cfg HandlerConfig, logger *slog.Logger) *Handler {
	if logger == nil {
		logger = slog.Default()
	}
	if cfg.RatePerMinute <= 0 {
		cfg.RatePerMinute = 120
	}
	if cfg.MaxBodyBytes <= 0 {
		cfg.MaxBodyBytes = MaxSyncBodyBytes
	}
	return &Handler{
		store:  store,
		authMW: authMW,
		cfg:    cfg,
		logger: logger,
	}
}

// Routes builds the Chi sub-router mounted at /api/v1/sync.
func (h *Handler) Routes() chi.Router {
	r := chi.NewRouter()
	r.Use(auth.NoStore)
	if h.authMW != nil {
		r.Use(h.authMW.RequireAuth)
	}
	r.Use(httprate.Limit(
		h.cfg.RatePerMinute,
		time.Minute,
		httprate.WithKeyFuncs(func(req *http.Request) (string, error) {
			if u, ok := auth.UserFromContext(req.Context()); ok && u.ID != "" {
				return "usr:" + u.ID, nil
			}
			return auth.ClientIPKey(req)
		}),
		httprate.WithLimitHandler(func(w http.ResponseWriter, req *http.Request) {
			httpx.WriteProblem(
				w, req, http.StatusTooManyRequests,
				"RATE_LIMIT_EXCEEDED",
				"Đồng bộ quá nhanh",
				"Bạn đang gửi yêu cầu đồng bộ liên tiếp quá nhanh. Vui lòng thử lại sau ít giây.",
				10,
			)
		}),
	))
	r.Use(middleware.Timeout(30 * time.Second))

	r.Post("/", h.HandleSync)
	r.Post("/push", h.HandleSync)
	r.Get("/pull", h.HandlePull)
	return r
}

// HandleSync serves POST /api/v1/sync and POST /api/v1/sync/push.
func (h *Handler) HandleSync(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFromContext(r.Context())
	if !ok {
		httpx.WriteProblem(w, r, http.StatusUnauthorized, "AUTH_REQUIRED", "Yêu cầu đăng nhập", "Vui lòng đăng nhập để đồng bộ dữ liệu.", 0)
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, h.cfg.MaxBodyBytes)
	var req contracts.SyncRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			httpx.WriteProblem(
				w, r, http.StatusRequestEntityTooLarge,
				"SYNC_PAYLOAD_TOO_LARGE",
				"Dữ liệu đồng bộ vượt quá giới hạn",
				"Gói dữ liệu đồng bộ vượt quá ngưỡng 10 MB cho phép.",
				0,
			)
			return
		}
		httpx.WriteProblem(
			w, r, http.StatusBadRequest,
			"SYNC_INVALID_PAYLOAD",
			"Gói dữ liệu đồng bộ không hợp lệ",
			"Không thể phân tích cấu trúc JSON đồng bộ gửi lên.",
			0,
		)
		return
	}
	if req.DeviceID == "" {
		req.DeviceID = r.Header.Get("X-Duro-Device-ID")
	}

	resp, err := h.store.Sync(r.Context(), user.ID, req, time.Now().UTC())
	if err != nil {
		if errors.Is(err, ErrInvalidSyncDocument) {
			httpx.WriteProblem(
				w, r, http.StatusBadRequest,
				"SYNC_INVALID_PAYLOAD",
				"Bản ghi đồng bộ thiếu định danh",
				"Một hoặc nhiều bản ghi học tập trong gói đồng bộ không đúng định dạng.",
				0,
			)
			return
		}
		h.logger.ErrorContext(r.Context(), "cloud sync failed", slog.String("user_id", user.ID), slog.String("error", err.Error()))
		httpx.WriteProblem(
			w, r, http.StatusInternalServerError,
			"INTERNAL_SERVER_ERROR",
			"Lỗi đồng bộ máy chủ",
			"Không thể hoàn tất đồng bộ dữ liệu lúc này. Tiến độ trên máy bạn vẫn được giữ an toàn.",
			0,
		)
		return
	}

	writeSyncJSON(w, http.StatusOK, resp)
}

// HandlePull serves GET /api/v1/sync/pull?sinceSeq=0&limit=5000.
func (h *Handler) HandlePull(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFromContext(r.Context())
	if !ok {
		httpx.WriteProblem(w, r, http.StatusUnauthorized, "AUTH_REQUIRED", "Yêu cầu đăng nhập", "Vui lòng đăng nhập để tải dữ liệu đồng bộ.", 0)
		return
	}

	sinceSeq, _ := strconv.ParseInt(r.URL.Query().Get("sinceSeq"), 10, 64)
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))

	resp, err := h.store.Pull(r.Context(), user.ID, sinceSeq, limit, time.Now().UTC())
	if err != nil {
		h.logger.ErrorContext(r.Context(), "cloud sync pull failed", slog.String("user_id", user.ID), slog.String("error", err.Error()))
		httpx.WriteProblem(
			w, r, http.StatusInternalServerError,
			"INTERNAL_SERVER_ERROR",
			"Lỗi tải dữ liệu đồng bộ",
			"Không thể tải dữ liệu đồng bộ từ máy chủ lúc này.",
			0,
		)
		return
	}

	writeSyncJSON(w, http.StatusOK, resp)
}

func writeSyncJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
