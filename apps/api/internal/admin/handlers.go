package admin

import (
	"encoding/json"
	"errors"
	"io"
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
)

// HandlerConfig parameterizes the /api/v1/admin/* HTTP handler suite.
type HandlerConfig struct {
	RatePerMinute int
}

// Handler serves all RBAC-protected /api/v1/admin/* routes.
type Handler struct {
	svc    *Service
	authMW *auth.Middleware
	cfg    HandlerConfig
	logger *slog.Logger
}

// NewHandler creates an Admin HTTP handler guarded by auth.Middleware.RequireAdmin.
func NewHandler(svc *Service, authMW *auth.Middleware, cfg HandlerConfig, logger *slog.Logger) *Handler {
	if logger == nil {
		logger = slog.Default()
	}
	if cfg.RatePerMinute <= 0 {
		cfg.RatePerMinute = 240
	}
	return &Handler{
		svc:    svc,
		authMW: authMW,
		cfg:    cfg,
		logger: logger,
	}
}

// Routes constructs the Chi sub-router mounted at /api/v1/admin.
func (h *Handler) Routes() chi.Router {
	r := chi.NewRouter()
	r.Use(auth.NoStore)
	if h.authMW != nil {
		r.Use(h.authMW.RequireAdmin)
	}
	r.Use(httprate.Limit(
		h.cfg.RatePerMinute,
		time.Minute,
		httprate.WithKeyFuncs(func(req *http.Request) (string, error) {
			if u, ok := auth.UserFromContext(req.Context()); ok && u.ID != "" {
				return "adm:" + u.ID, nil
			}
			return auth.ClientIPKey(req)
		}),
		httprate.WithLimitHandler(func(w http.ResponseWriter, req *http.Request) {
			httpx.WriteProblem(
				w, req, http.StatusTooManyRequests,
				"RATE_LIMIT_EXCEEDED",
				"Quá giới hạn thao tác quản trị",
				"Bạn đang thực hiện thao tác quản trị quá nhanh. Vui lòng thử lại sau ít giây.",
				10,
			)
		}),
	))
	r.Use(middleware.RequestSize(64 * 1024))
	r.Use(middleware.Timeout(10 * time.Second))

	r.Get("/overview", h.HandleOverview)
	r.Get("/users", h.HandleListUsers)
	r.Post("/users", h.HandleCreateUser)
	r.Get("/users/{id}", h.HandleGetUserDetail)
	r.Patch("/users/{id}", h.HandleUpdateUser)
	r.Patch("/users/{id}/role", h.HandleUpdateRole)
	r.Patch("/users/{id}/status", h.HandleUpdateStatus)
	r.Post("/users/{id}/reset-password", h.HandleResetPassword)
	r.Delete("/users/{id}", h.HandleDeleteUser)
	r.Get("/audit-logs", h.HandleListAuditLogs)

	return r
}

// HandleOverview serves GET /api/v1/admin/overview.
func (h *Handler) HandleOverview(w http.ResponseWriter, r *http.Request) {
	ov, err := h.svc.Store().GetOverview(r.Context(), time.Now().UTC())
	if err != nil {
		h.logger.ErrorContext(r.Context(), "admin overview failed", slog.String("error", err.Error()))
		httpx.WriteProblem(w, r, http.StatusInternalServerError, "INTERNAL_SERVER_ERROR", "Lỗi tải tổng quan quản trị", "Không thể tải số liệu tổng quan hệ thống lúc này.", 0)
		return
	}
	writeAdminJSON(w, http.StatusOK, ov)
}

// HandleListUsers serves GET /api/v1/admin/users.
func (h *Handler) HandleListUsers(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	page, _ := strconv.Atoi(q.Get("page"))
	pageSize, _ := strconv.Atoi(q.Get("pageSize"))
	jlpt := q.Get("jlpt")
	if jlpt == "" {
		jlpt = q.Get("targetJlptLevel")
	}

	res, err := h.svc.Store().ListUsers(r.Context(), UserFilter{
		Query:    q.Get("q"),
		Role:     q.Get("role"),
		Status:   q.Get("status"),
		Jlpt:     jlpt,
		Sort:     q.Get("sort"),
		Page:     page,
		PageSize: pageSize,
	})
	if err != nil {
		h.logger.ErrorContext(r.Context(), "admin list users failed", slog.String("error", err.Error()))
		httpx.WriteProblem(w, r, http.StatusInternalServerError, "INTERNAL_SERVER_ERROR", "Lỗi tải danh sách người dùng", "Không thể truy vấn danh sách người dùng lúc này.", 0)
		return
	}
	writeAdminJSON(w, http.StatusOK, res)
}

// HandleCreateUser serves POST /api/v1/admin/users.
func (h *Handler) HandleCreateUser(w http.ResponseWriter, r *http.Request) {
	actor, ok := auth.UserFromContext(r.Context())
	if !ok {
		httpx.WriteProblem(w, r, http.StatusUnauthorized, "AUTH_REQUIRED", "Yêu cầu đăng nhập", "Vui lòng đăng nhập quyền Quản trị viên.", 0)
		return
	}

	var req contracts.AdminCreateUserRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		httpx.WriteProblem(w, r, http.StatusBadRequest, "AUTH_INVALID_INPUT", "Dữ liệu tạo người dùng không hợp lệ", "Không thể đọc dữ liệu JSON. Vui lòng kiểm tra lại thông tin.", 0)
		return
	}

	created, err := h.svc.CreateUser(r.Context(), actor, req, auth.ExtractClientIP(r), time.Now().UTC())
	if err != nil {
		h.writeMutationError(w, r, err)
		return
	}
	writeAdminJSON(w, http.StatusCreated, created)
}

// HandleGetUserDetail serves GET /api/v1/admin/users/{id}.
func (h *Handler) HandleGetUserDetail(w http.ResponseWriter, r *http.Request) {
	targetID := chi.URLParam(r, "id")
	detail, err := h.svc.Store().GetUserDetail(r.Context(), targetID, time.Now().UTC())
	if err != nil {
		h.writeMutationError(w, r, err)
		return
	}
	writeAdminJSON(w, http.StatusOK, detail)
}

// HandleUpdateUser serves PATCH /api/v1/admin/users/{id}.
func (h *Handler) HandleUpdateUser(w http.ResponseWriter, r *http.Request) {
	targetID := chi.URLParam(r, "id")
	var req contracts.AdminUpdateUserRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		httpx.WriteProblem(w, r, http.StatusBadRequest, "AUTH_INVALID_INPUT", "Dữ liệu cập nhật không hợp lệ", "Vui lòng kiểm tra lại tên hiển thị và mục tiêu JLPT.", 0)
		return
	}

	updated, err := h.svc.UpdateUser(r.Context(), targetID, req, time.Now().UTC())
	if err != nil {
		h.writeMutationError(w, r, err)
		return
	}
	writeAdminJSON(w, http.StatusOK, updated)
}

// HandleUpdateRole serves PATCH /api/v1/admin/users/{id}/role.
func (h *Handler) HandleUpdateRole(w http.ResponseWriter, r *http.Request) {
	actor, _ := auth.UserFromContext(r.Context())
	targetID := chi.URLParam(r, "id")

	var req contracts.AdminUpdateRoleRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		httpx.WriteProblem(w, r, http.StatusBadRequest, "AUTH_INVALID_INPUT", "Dữ liệu phân quyền không hợp lệ", "Vai trò phải là 'user' hoặc 'admin'.", 0)
		return
	}

	updated, err := h.svc.UpdateRole(r.Context(), actor, targetID, req, auth.ExtractClientIP(r), time.Now().UTC())
	if err != nil {
		h.writeMutationError(w, r, err)
		return
	}
	writeAdminJSON(w, http.StatusOK, updated)
}

// HandleUpdateStatus serves PATCH /api/v1/admin/users/{id}/status.
func (h *Handler) HandleUpdateStatus(w http.ResponseWriter, r *http.Request) {
	actor, _ := auth.UserFromContext(r.Context())
	targetID := chi.URLParam(r, "id")

	var req contracts.AdminUpdateStatusRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		httpx.WriteProblem(w, r, http.StatusBadRequest, "AUTH_INVALID_INPUT", "Dữ liệu trạng thái không hợp lệ", "Trạng thái phải là 'active' hoặc 'suspended'.", 0)
		return
	}

	updated, err := h.svc.UpdateStatus(r.Context(), actor, targetID, req, auth.ExtractClientIP(r), time.Now().UTC())
	if err != nil {
		h.writeMutationError(w, r, err)
		return
	}
	writeAdminJSON(w, http.StatusOK, updated)
}

// HandleResetPassword serves POST /api/v1/admin/users/{id}/reset-password.
func (h *Handler) HandleResetPassword(w http.ResponseWriter, r *http.Request) {
	sessInfo, _ := auth.SessionFromContext(r.Context())
	targetID := chi.URLParam(r, "id")

	var req contracts.AdminResetPasswordRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		httpx.WriteProblem(w, r, http.StatusBadRequest, "AUTH_INVALID_INPUT", "Dữ liệu mật khẩu không hợp lệ", "Mật khẩu mới cần tối thiểu 8 ký tự.", 0)
		return
	}

	if err := h.svc.ResetPassword(r.Context(), sessInfo.User, sessInfo.SessionID, targetID, req, auth.ExtractClientIP(r), time.Now().UTC()); err != nil {
		h.writeMutationError(w, r, err)
		return
	}
	writeAdminJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// HandleDeleteUser serves DELETE /api/v1/admin/users/{id} (accepting reasonVi from ?reasonVi= query or JSON body).
func (h *Handler) HandleDeleteUser(w http.ResponseWriter, r *http.Request) {
	actor, _ := auth.UserFromContext(r.Context())
	targetID := chi.URLParam(r, "id")

	reasonVi := strings.TrimSpace(r.URL.Query().Get("reasonVi"))
	if reasonVi == "" {
		reasonVi = strings.TrimSpace(r.URL.Query().Get("reason"))
	}
	if reasonVi == "" && r.Body != nil {
		var body struct {
			ReasonVi string `json:"reasonVi"`
			Reason   string `json:"reason"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 16*1024)).Decode(&body); err == nil {
			if strings.TrimSpace(body.ReasonVi) != "" {
				reasonVi = strings.TrimSpace(body.ReasonVi)
			} else if strings.TrimSpace(body.Reason) != "" {
				reasonVi = strings.TrimSpace(body.Reason)
			}
		}
	}

	if err := h.svc.DeleteUser(r.Context(), actor, targetID, reasonVi, auth.ExtractClientIP(r), time.Now().UTC()); err != nil {
		h.writeMutationError(w, r, err)
		return
	}
	writeAdminJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// HandleListAuditLogs serves GET /api/v1/admin/audit-logs.
func (h *Handler) HandleListAuditLogs(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	page, _ := strconv.Atoi(q.Get("page"))
	pageSize, _ := strconv.Atoi(q.Get("pageSize"))
	actorID := q.Get("actorId")
	if actorID == "" {
		actorID = q.Get("actorUserId")
	}
	targetID := q.Get("targetId")
	if targetID == "" {
		targetID = q.Get("targetUserId")
	}

	res, err := h.svc.Store().ListAuditLogs(r.Context(), AuditFilter{
		Query:    q.Get("q"),
		Action:   q.Get("action"),
		ActorID:  actorID,
		TargetID: targetID,
		Page:     page,
		PageSize: pageSize,
	})
	if err != nil {
		h.logger.ErrorContext(r.Context(), "admin list audit logs failed", slog.String("error", err.Error()))
		httpx.WriteProblem(w, r, http.StatusInternalServerError, "INTERNAL_SERVER_ERROR", "Lỗi tải nhật ký quản trị", "Không thể truy vấn nhật ký kiểm toán lúc này.", 0)
		return
	}
	writeAdminJSON(w, http.StatusOK, res)
}

func (h *Handler) writeMutationError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, ErrUserNotFound):
		httpx.WriteProblem(
			w, r, http.StatusNotFound,
			"ADMIN_USER_NOT_FOUND",
			"Không tìm thấy người dùng",
			"Tài khoản người dùng yêu cầu không tồn tại hoặc đã bị xóa.",
			0,
		)
	case errors.Is(err, auth.ErrEmailExists):
		httpx.WriteProblem(
			w, r, http.StatusConflict,
			"AUTH_EMAIL_EXISTS",
			"Email đã được sử dụng",
			"Địa chỉ email này đã được đăng ký. Vui lòng dùng email khác.",
			0,
		)
	case errors.Is(err, ErrSelfLockForbidden):
		httpx.WriteProblem(
			w, r, http.StatusConflict,
			"ADMIN_SELF_LOCK_FORBIDDEN",
			"Không thể tự khóa chính mình",
			"Bạn không thể tự tạm khóa tài khoản quản trị đang đăng nhập của chính mình.",
			0,
		)
	case errors.Is(err, ErrSelfDemoteForbid):
		httpx.WriteProblem(
			w, r, http.StatusConflict,
			"ADMIN_SELF_DEMOTE_FORBIDDEN",
			"Không thể tự hạ quyền chính mình",
			"Bạn không thể tự gỡ quyền Quản trị viên của chính mình.",
			0,
		)
	case errors.Is(err, ErrSelfDeleteForbid):
		httpx.WriteProblem(
			w, r, http.StatusConflict,
			"ADMIN_SELF_DELETE_FORBIDDEN",
			"Không thể tự xóa chính mình",
			"Bạn không thể tự xóa tài khoản quản trị đang đăng nhập của chính mình.",
			0,
		)
	case errors.Is(err, ErrLastAdminProtected):
		httpx.WriteProblem(
			w, r, http.StatusConflict,
			"ADMIN_LAST_ADMIN_PROTECTED",
			"Bảo vệ Admin cuối cùng",
			"Hệ thống phải có ít nhất 1 Quản trị viên đang hoạt động. Không thể khóa, hạ quyền hoặc xóa Admin cuối cùng.",
			0,
		)
	case errors.Is(err, auth.ErrInvalidInput), errors.Is(err, auth.ErrPasswordTooShort), errors.Is(err, auth.ErrPasswordTooLong):
		httpx.WriteProblem(
			w, r, http.StatusBadRequest,
			"AUTH_INVALID_INPUT",
			"Dữ liệu không hợp lệ",
			"Email không đúng định dạng, vai trò/trạng thái sai hoặc mật khẩu chưa đủ tối thiểu 8 ký tự.",
			0,
		)
	default:
		h.logger.ErrorContext(r.Context(), "admin mutation failed", slog.String("error", err.Error()))
		httpx.WriteProblem(
			w, r, http.StatusInternalServerError,
			"INTERNAL_SERVER_ERROR",
			"Lỗi máy chủ nội bộ",
			"Không thể hoàn tất thao tác quản trị lúc này. Vui lòng thử lại.",
			0,
		)
	}
}

func writeAdminJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
