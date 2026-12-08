package auth

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/BenWork17/duro/apps/api/internal/platform/httpx"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/httprate"
)

// HandlerConfig configures the /api/v1/auth/* HTTP handler suite.
type HandlerConfig struct {
	ForceSecureCookies     bool
	DemoAdminEnabled       bool
	DemoAdminEmail         string
	GoogleOAuth            GoogleOAuthConfig
	SensitiveRatePerMinute int // Default: 12 in production, 120 in dev/test
	ReadRatePerMinute      int // Default: 120 in production, 300 in dev/test
	OAuthRatePerMinute     int // Default: 30 in production, 120 in dev/test
}

// Handler serves /api/v1/auth/* endpoints.
type Handler struct {
	store      *Store
	mw         *Middleware
	bruteForce *BruteForceGuard
	cfg        HandlerConfig
	logger     *slog.Logger
}

// NewHandler creates a ready-to-mount Auth HTTP handler.
func NewHandler(
	store *Store,
	mw *Middleware,
	bruteForce *BruteForceGuard,
	cfg HandlerConfig,
	logger *slog.Logger,
) *Handler {
	if logger == nil {
		logger = slog.Default()
	}
	if mw == nil {
		mw = NewMiddleware(store, cfg.ForceSecureCookies)
	}
	if bruteForce == nil {
		bruteForce = NewBruteForceGuard(DefaultBruteForceMaxFailures, DefaultBruteForceWindow, DefaultBruteForceLockout)
	}
	if cfg.SensitiveRatePerMinute <= 0 {
		if cfg.ForceSecureCookies {
			cfg.SensitiveRatePerMinute = 12
		} else {
			cfg.SensitiveRatePerMinute = 120
		}
	}
	if cfg.ReadRatePerMinute <= 0 {
		if cfg.ForceSecureCookies {
			cfg.ReadRatePerMinute = 120
		} else {
			cfg.ReadRatePerMinute = 300
		}
	}
	if cfg.OAuthRatePerMinute <= 0 {
		if cfg.ForceSecureCookies {
			cfg.OAuthRatePerMinute = 30
		} else {
			cfg.OAuthRatePerMinute = 120
		}
	}
	return &Handler{
		store:      store,
		mw:         mw,
		bruteForce: bruteForce,
		cfg:        cfg,
		logger:     logger,
	}
}

// Middleware exposes the shared auth Middleware instance for mounting /sync and /admin.
func (h *Handler) Middleware() *Middleware {
	return h.mw
}

// Routes constructs the Chi sub-router mounted at /api/v1/auth.
func (h *Handler) Routes() chi.Router {
	r := chi.NewRouter()
	r.Use(NoStore)

	rateLimitHandler := func(w http.ResponseWriter, req *http.Request) {
		httpx.WriteProblem(
			w, req, http.StatusTooManyRequests,
			"AUTH_RATE_LIMITED",
			"Thử đăng nhập quá nhanh",
			"Bạn đã gửi quá nhiều yêu cầu xác thực liên tiếp. Vui lòng đợi ít giây rồi thử lại.",
			10,
		)
	}

	readLimiter := httprate.Limit(
		h.cfg.ReadRatePerMinute,
		time.Minute,
		httprate.WithKeyFuncs(ClientIPKey),
		httprate.WithLimitHandler(rateLimitHandler),
	)
	oauthLimiter := httprate.Limit(
		h.cfg.OAuthRatePerMinute,
		time.Minute,
		httprate.WithKeyFuncs(ClientIPKey),
		httprate.WithLimitHandler(rateLimitHandler),
	)
	sensitiveLimiter := httprate.Limit(
		h.cfg.SensitiveRatePerMinute,
		time.Minute,
		httprate.WithKeyFuncs(ClientIPKey),
		httprate.WithLimitHandler(rateLimitHandler),
	)

	// Public & Session Read Tier (32 KB body cap)
	r.Group(func(readGroup chi.Router) {
		readGroup.Use(readLimiter)
		readGroup.Use(middleware.RequestSize(32 * 1024))

		readGroup.Get("/config", h.HandleConfig)
		readGroup.Get("/google/status", h.HandleGoogleStatus)
		readGroup.With(h.mw.OptionalAuth).Get("/session", h.HandleSessionStatus)
		readGroup.With(h.mw.OptionalAuth).Post("/logout", h.HandleLogout)
		readGroup.With(h.mw.RequireAuth).Get("/me", h.HandleMe)
		readGroup.With(h.mw.RequireAuth).Patch("/profile", h.HandleUpdateProfile)
	})

	// Google OAuth Redirect Tier
	r.Group(func(oauthGroup chi.Router) {
		oauthGroup.Use(oauthLimiter)
		oauthGroup.Get("/google/start", h.HandleGoogleStart)
		oauthGroup.Get("/google/callback", h.HandleGoogleCallback)
	})

	// Sensitive Credential Mutation Tier (32 KB body cap)
	r.Group(func(writeGroup chi.Router) {
		writeGroup.Use(sensitiveLimiter)
		writeGroup.Use(middleware.RequestSize(32 * 1024))

		writeGroup.Post("/register", h.HandleRegister)
		writeGroup.Post("/login", h.HandleLogin)
		writeGroup.Post("/oauth/exchange", h.HandleOAuthExchange)
		writeGroup.With(h.mw.RequireAuth).Post("/password", h.HandleChangePassword)
	})

	return r
}

// ClientIPKey extracts the spoof-resistant client IP resolved by Chi middleware.
func ClientIPKey(req *http.Request) (string, error) {
	return ExtractClientIP(req), nil
}

// ExtractClientIP extracts the resolved client IP from Chi context or RemoteAddr.
func ExtractClientIP(req *http.Request) string {
	if req == nil {
		return "local"
	}
	if ip := middleware.GetClientIP(req.Context()); ip != "" {
		return ip
	}
	if host, _, err := net.SplitHostPort(req.RemoteAddr); err == nil && host != "" {
		return host
	}
	if req.RemoteAddr != "" {
		return req.RemoteAddr
	}
	return "local"
}

// HandleConfig serves GET /api/v1/auth/config (always 200 OK).
func (h *Handler) HandleConfig(w http.ResponseWriter, _ *http.Request) {
	oauthStatus := h.cfg.GoogleOAuth.Status()
	resp := contracts.AuthPublicConfigResponse{
		AuthMode:          "cloud_api",
		PasswordMinLength: MinPasswordLength,
		GoogleOAuth:       oauthStatus,
		DemoAdminEnabled:  h.cfg.DemoAdminEnabled,
	}
	if h.cfg.DemoAdminEnabled {
		resp.DemoAdminEmail = h.cfg.DemoAdminEmail
	}
	writeJSON(w, http.StatusOK, resp)
}

// HandleSessionStatus serves GET /api/v1/auth/session (OptionalAuth -> ALWAYS 200 OK).
// Returning 200 OK with { authenticated: false, user: null } for Guests prevents console 401
// noise and keeps attachRuntimeMonitors green across all E2E suites.
func (h *Handler) HandleSessionStatus(w http.ResponseWriter, r *http.Request) {
	oauthStatus := h.cfg.GoogleOAuth.Status()
	resp := contracts.AuthSessionStatusResponse{
		Authenticated:      false,
		User:               nil,
		AuthMode:           "cloud_api",
		PasswordMinLength:  MinPasswordLength,
		GoogleOAuth:        oauthStatus,
		GoogleOAuthEnabled: oauthStatus.Enabled,
		DemoAdminAvailable: h.cfg.DemoAdminEnabled,
		DemoAdminEnabled:   h.cfg.DemoAdminEnabled,
	}
	if h.cfg.DemoAdminEnabled {
		resp.DemoAdminEmail = h.cfg.DemoAdminEmail
	}

	if info, ok := SessionFromContext(r.Context()); ok {
		userCopy := info.User
		resp.Authenticated = true
		resp.User = &userCopy
		resp.SessionExpiresAt = info.ExpiresAt
	}
	writeJSON(w, http.StatusOK, resp)
}

// HandleRegister serves POST /api/v1/auth/register.
func (h *Handler) HandleRegister(w http.ResponseWriter, r *http.Request) {
	var req contracts.AuthRegisterRequest
	if err := decodeJSONBody(r, &req); err != nil {
		httpx.WriteProblem(
			w, r, http.StatusBadRequest,
			"AUTH_INVALID_INPUT",
			"Dữ liệu đăng ký/đăng nhập không hợp lệ",
			"Không thể đọc dữ liệu JSON. Vui lòng kiểm tra lại thông tin đăng ký.",
			0,
		)
		return
	}

	now := time.Now().UTC()
	sess, err := h.store.RegisterUser(r.Context(), req, ExtractClientIP(r), r.UserAgent(), now)
	if err != nil {
		switch {
		case errors.Is(err, ErrEmailExists):
			httpx.WriteProblem(
				w, r, http.StatusConflict,
				"AUTH_EMAIL_EXISTS",
				"Email đã được sử dụng",
				"Địa chỉ email này đã được đăng ký. Vui lòng đăng nhập hoặc dùng email khác.",
				0,
			)
		case errors.Is(err, ErrInvalidInput), errors.Is(err, ErrPasswordTooShort), errors.Is(err, ErrPasswordTooLong):
			httpx.WriteProblem(
				w, r, http.StatusBadRequest,
				"AUTH_INVALID_INPUT",
				"Dữ liệu đăng ký/đăng nhập không hợp lệ",
				"Email không đúng định dạng, tên hiển thị trống hoặc mật khẩu chưa đủ tối thiểu 8 ký tự.",
				0,
			)
		default:
			h.logger.ErrorContext(r.Context(), "auth register failed", slog.String("error", err.Error()))
			httpx.WriteProblem(
				w, r, http.StatusInternalServerError,
				"INTERNAL_SERVER_ERROR",
				"Lỗi máy chủ nội bộ",
				"Không thể khởi tạo tài khoản lúc này. Vui lòng thử lại sau giây lát.",
				0,
			)
		}
		return
	}

	if expTime, ok := ParseISO(sess.ExpiresAt); ok {
		SetSessionCookie(w, r, sess.SessionToken, expTime, h.cfg.ForceSecureCookies)
	}
	writeJSON(w, http.StatusCreated, sess)
}

// HandleLogin serves POST /api/v1/auth/login with constant-time password verification
// and (email, clientIP) brute-force temporary lockouts.
func (h *Handler) HandleLogin(w http.ResponseWriter, r *http.Request) {
	var req contracts.AuthLoginRequest
	if err := decodeJSONBody(r, &req); err != nil {
		httpx.WriteProblem(
			w, r, http.StatusBadRequest,
			"AUTH_INVALID_INPUT",
			"Dữ liệu đăng ký/đăng nhập không hợp lệ",
			"Email hoặc mật khẩu gửi lên không hợp lệ.",
			0,
		)
		return
	}

	normEmail := NormalizeEmail(req.Email)
	if normEmail == "" || req.Password == "" {
		httpx.WriteProblem(
			w, r, http.StatusBadRequest,
			"AUTH_INVALID_INPUT",
			"Dữ liệu đăng ký/đăng nhập không hợp lệ",
			"Vui lòng nhập đầy đủ Email và Mật khẩu.",
			0,
		)
		return
	}

	now := time.Now().UTC()
	clientIP := ExtractClientIP(r)
	if locked, retrySec := h.bruteForce.Check(normEmail, clientIP, now); locked {
		httpx.WriteProblem(
			w, r, http.StatusTooManyRequests,
			"AUTH_BRUTE_FORCE_LOCKED",
			"Tạm khóa bảo vệ mật khẩu",
			"Nhập sai mật khẩu quá 5 lần liên tiếp. Vui lòng thử lại sau 5 phút.",
			retrySec,
		)
		return
	}

	sess, err := h.store.AuthenticatePassword(r.Context(), normEmail, req.Password, clientIP, r.UserAgent(), now)
	if err != nil {
		switch {
		case errors.Is(err, ErrInvalidCredentials):
			h.bruteForce.RecordFailure(normEmail, clientIP, now)
			httpx.WriteProblem(
				w, r, http.StatusUnauthorized,
				"AUTH_INVALID_CREDENTIALS",
				"Sai email hoặc mật khẩu",
				"Email hoặc mật khẩu không chính xác. Vui lòng kiểm tra lại.",
				0,
			)
		case errors.Is(err, ErrAccountSuspended):
			httpx.WriteProblem(
				w, r, http.StatusForbidden,
				"AUTH_ACCOUNT_SUSPENDED",
				"Tài khoản đang bị tạm khóa",
				"Tài khoản của bạn đã bị quản trị viên tạm khóa.",
				0,
			)
		default:
			h.logger.ErrorContext(r.Context(), "auth login failed", slog.String("error", err.Error()))
			httpx.WriteProblem(
				w, r, http.StatusInternalServerError,
				"INTERNAL_SERVER_ERROR",
				"Lỗi máy chủ nội bộ",
				"Không thể xác thực tài khoản lúc này. Vui lòng thử lại.",
				0,
			)
		}
		return
	}

	h.bruteForce.Reset(normEmail, clientIP)
	if expTime, ok := ParseISO(sess.ExpiresAt); ok {
		SetSessionCookie(w, r, sess.SessionToken, expTime, h.cfg.ForceSecureCookies)
	}
	writeJSON(w, http.StatusOK, sess)
}

// HandleLogout serves POST /api/v1/auth/logout.
func (h *Handler) HandleLogout(w http.ResponseWriter, r *http.Request) {
	if rawToken := ExtractSessionToken(r); rawToken != "" {
		_ = h.store.RevokeSessionByToken(r.Context(), rawToken, time.Now().UTC())
	}
	ClearSessionCookie(w, r, h.cfg.ForceSecureCookies)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// HandleMe serves GET /api/v1/auth/me (RequireAuth).
func (h *Handler) HandleMe(w http.ResponseWriter, r *http.Request) {
	info, ok := SessionFromContext(r.Context())
	if !ok {
		httpx.WriteProblem(
			w, r, http.StatusUnauthorized,
			"AUTH_REQUIRED",
			"Yêu cầu đăng nhập",
			"Vui lòng đăng nhập để xem thông tin tài khoản.",
			0,
		)
		return
	}
	writeJSON(w, http.StatusOK, contracts.AuthMeResponse{
		User:             info.User,
		SessionExpiresAt: info.ExpiresAt,
	})
}

// HandleUpdateProfile serves PATCH /api/v1/auth/profile (RequireAuth).
func (h *Handler) HandleUpdateProfile(w http.ResponseWriter, r *http.Request) {
	user, ok := UserFromContext(r.Context())
	if !ok {
		httpx.WriteProblem(w, r, http.StatusUnauthorized, "AUTH_REQUIRED", "Yêu cầu đăng nhập", "Vui lòng đăng nhập để cập nhật hồ sơ.", 0)
		return
	}

	var req contracts.AuthUpdateProfileRequest
	if err := decodeJSONBody(r, &req); err != nil {
		httpx.WriteProblem(w, r, http.StatusBadRequest, "AUTH_INVALID_INPUT", "Dữ liệu hồ sơ không hợp lệ", "Vui lòng kiểm tra lại tên hiển thị và mục tiêu JLPT.", 0)
		return
	}

	updated, err := h.store.UpdateProfile(r.Context(), user.ID, req, time.Now().UTC())
	if err != nil {
		if errors.Is(err, ErrInvalidInput) {
			httpx.WriteProblem(w, r, http.StatusBadRequest, "AUTH_INVALID_INPUT", "Dữ liệu hồ sơ không hợp lệ", "Tên hiển thị không được để trống và mục tiêu JLPT phải từ N5 đến N1.", 0)
			return
		}
		h.logger.ErrorContext(r.Context(), "auth update profile failed", slog.String("error", err.Error()))
		httpx.WriteProblem(w, r, http.StatusInternalServerError, "INTERNAL_SERVER_ERROR", "Lỗi máy chủ nội bộ", "Không thể cập nhật hồ sơ lúc này.", 0)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

// HandleChangePassword serves POST /api/v1/auth/password (RequireAuth), rotating the session token.
func (h *Handler) HandleChangePassword(w http.ResponseWriter, r *http.Request) {
	user, ok := UserFromContext(r.Context())
	if !ok {
		httpx.WriteProblem(w, r, http.StatusUnauthorized, "AUTH_REQUIRED", "Yêu cầu đăng nhập", "Vui lòng đăng nhập để đổi mật khẩu.", 0)
		return
	}

	var req contracts.AuthChangePasswordRequest
	if err := decodeJSONBody(r, &req); err != nil {
		httpx.WriteProblem(w, r, http.StatusBadRequest, "AUTH_INVALID_INPUT", "Dữ liệu mật khẩu không hợp lệ", "Vui lòng nhập mật khẩu hiện tại và mật khẩu mới (tối thiểu 8 ký tự).", 0)
		return
	}

	sess, err := h.store.ChangePassword(r.Context(), user.ID, req, ExtractClientIP(r), r.UserAgent(), time.Now().UTC())
	if err != nil {
		switch {
		case errors.Is(err, ErrInvalidCredentials):
			httpx.WriteProblem(w, r, http.StatusUnauthorized, "AUTH_INVALID_CREDENTIALS", "Mật khẩu hiện tại không đúng", "Mật khẩu hiện tại bạn nhập chưa chính xác.", 0)
		case errors.Is(err, ErrInvalidInput), errors.Is(err, ErrPasswordTooShort), errors.Is(err, ErrPasswordTooLong):
			httpx.WriteProblem(w, r, http.StatusBadRequest, "AUTH_INVALID_INPUT", "Mật khẩu mới chưa hợp lệ", "Mật khẩu mới cần có ít nhất 8 ký tự.", 0)
		default:
			h.logger.ErrorContext(r.Context(), "auth change password failed", slog.String("error", err.Error()))
			httpx.WriteProblem(w, r, http.StatusInternalServerError, "INTERNAL_SERVER_ERROR", "Lỗi máy chủ nội bộ", "Không thể cập nhật mật khẩu lúc này.", 0)
		}
		return
	}

	if expTime, ok := ParseISO(sess.ExpiresAt); ok {
		SetSessionCookie(w, r, sess.SessionToken, expTime, h.cfg.ForceSecureCookies)
	}
	writeJSON(w, http.StatusOK, sess)
}

// HandleGoogleStatus serves GET /api/v1/auth/google/status (always 200 OK).
func (h *Handler) HandleGoogleStatus(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, h.cfg.GoogleOAuth.Status())
}

// HandleGoogleStart serves GET /api/v1/auth/google/start (302 PKCE S256 redirect or 503 if unconfigured).
func (h *Handler) HandleGoogleStart(w http.ResponseWriter, r *http.Request) {
	if !h.cfg.GoogleOAuth.Configured() {
		httpx.WriteProblem(
			w, r, http.StatusServiceUnavailable,
			"OAUTH_GOOGLE_NOT_CONFIGURED",
			"Google OAuth chưa được cấu hình",
			"Máy chủ chưa thiết lập GOOGLE_CLIENT_ID. Vui lòng đăng nhập bằng Email và Mật khẩu.",
			0,
		)
		return
	}

	stateID, err := GenerateRandomToken("st_", 24)
	if err != nil {
		httpx.WriteProblem(w, r, http.StatusInternalServerError, "INTERNAL_SERVER_ERROR", "Lỗi máy chủ nội bộ", "Không thể khởi tạo phiên OAuth.", 0)
		return
	}
	codeVerifier, err := GenerateRandomToken("", 32)
	if err != nil {
		httpx.WriteProblem(w, r, http.StatusInternalServerError, "INTERNAL_SERVER_ERROR", "Lỗi máy chủ nội bộ", "Không thể khởi tạo mã PKCE.", 0)
		return
	}

	rawReturn := r.URL.Query().Get("returnTo")
	if rawReturn == "" {
		rawReturn = r.URL.Query().Get("redirectTo")
	}
	returnTo := h.cfg.GoogleOAuth.sanitizeReturnTarget(rawReturn)

	if err := h.store.SavePKCEState(r.Context(), stateID, codeVerifier, returnTo, 10*time.Minute, time.Now().UTC()); err != nil {
		h.logger.ErrorContext(r.Context(), "save PKCE state failed", slog.String("error", err.Error()))
		httpx.WriteProblem(w, r, http.StatusInternalServerError, "INTERNAL_SERVER_ERROR", "Lỗi máy chủ nội bộ", "Không thể lưu trạng thái OAuth.", 0)
		return
	}

	authEndpoint := h.cfg.GoogleOAuth.AuthEndpoint
	if authEndpoint == "" {
		authEndpoint = defaultGoogleAuthEndpoint
	}
	q := url.Values{
		"client_id":             {h.cfg.GoogleOAuth.ClientID},
		"redirect_uri":          {h.cfg.GoogleOAuth.resolveCallbackURI(r)},
		"response_type":         {"code"},
		"scope":                 {"openid email profile"},
		"state":                 {stateID},
		"code_challenge":        {computePKCES256Challenge(codeVerifier)},
		"code_challenge_method": {"S256"},
		"prompt":                {"select_account"},
	}
	http.Redirect(w, r, authEndpoint+"?"+q.Encode(), http.StatusFound)
}

// HandleGoogleCallback serves GET /api/v1/auth/google/callback, exchanging the authorization code
// + PKCE verifier server-side and redirecting back to the SPA with a 60s one-time ticket.
func (h *Handler) HandleGoogleCallback(w http.ResponseWriter, r *http.Request) {
	if !h.cfg.GoogleOAuth.Configured() {
		httpx.WriteProblem(
			w, r, http.StatusServiceUnavailable,
			"OAUTH_GOOGLE_NOT_CONFIGURED",
			"Google OAuth chưa được cấu hình",
			"Máy chủ chưa thiết lập GOOGLE_CLIENT_ID. Vui lòng đăng nhập bằng Email và Mật khẩu.",
			0,
		)
		return
	}

	if oauthErr := strings.TrimSpace(r.URL.Query().Get("error")); oauthErr != "" {
		params := url.Values{"error": {oauthErr}}
		http.Redirect(w, r, h.cfg.GoogleOAuth.buildSPACallbackRedirect("/", params), http.StatusFound)
		return
	}

	code := strings.TrimSpace(r.URL.Query().Get("code"))
	stateID := strings.TrimSpace(r.URL.Query().Get("state"))
	if code == "" || stateID == "" {
		params := url.Values{"error": {"missing_code_or_state"}}
		http.Redirect(w, r, h.cfg.GoogleOAuth.buildSPACallbackRedirect("/", params), http.StatusFound)
		return
	}

	now := time.Now().UTC()
	codeVerifier, returnTo, err := h.store.ConsumePKCEState(r.Context(), stateID, now)
	if err != nil {
		params := url.Values{"error": {"invalid_or_expired_state"}}
		http.Redirect(w, r, h.cfg.GoogleOAuth.buildSPACallbackRedirect("/", params), http.StatusFound)
		return
	}

	profile, err := h.cfg.GoogleOAuth.exchangeCodeAndFetchProfile(
		r.Context(),
		code,
		codeVerifier,
		h.cfg.GoogleOAuth.resolveCallbackURI(r),
	)
	if err != nil {
		h.logger.WarnContext(r.Context(), "google oauth code exchange failed", slog.String("error", err.Error()))
		params := url.Values{"error": {"oauth_exchange_failed"}}
		http.Redirect(w, r, h.cfg.GoogleOAuth.buildSPACallbackRedirect(returnTo, params), http.StatusFound)
		return
	}

	ticket, err := h.store.UpsertGoogleOAuthUser(
		r.Context(),
		profile.Sub,
		profile.Email,
		profile.Name,
		profile.Picture,
		profile.EmailVerified,
		returnTo,
		ExtractClientIP(r),
		r.UserAgent(),
		now,
	)
	if err != nil {
		errCode := "oauth_account_error"
		if errors.Is(err, ErrAccountSuspended) {
			errCode = "account_suspended"
		}
		params := url.Values{"error": {errCode}}
		http.Redirect(w, r, h.cfg.GoogleOAuth.buildSPACallbackRedirect(returnTo, params), http.StatusFound)
		return
	}

	params := url.Values{"ticket": {ticket}}
	if returnTo != "" && returnTo != "/" {
		params.Set("returnTo", returnTo)
	}
	http.Redirect(w, r, h.cfg.GoogleOAuth.buildSPACallbackRedirect(returnTo, params), http.StatusFound)
}

// HandleOAuthExchange serves POST /api/v1/auth/oauth/exchange, consuming a 60s single-use ticket.
func (h *Handler) HandleOAuthExchange(w http.ResponseWriter, r *http.Request) {
	var req contracts.AuthOAuthExchangeRequest
	if err := decodeJSONBody(r, &req); err != nil || strings.TrimSpace(req.Ticket) == "" {
		httpx.WriteProblem(
			w, r, http.StatusBadRequest,
			"AUTH_INVALID_INPUT",
			"Vé đăng nhập OAuth không hợp lệ",
			"Thiếu mã vé xác thực một lần (ticket). Vui lòng thử đăng nhập Google lại.",
			0,
		)
		return
	}

	sess, err := h.store.ConsumeOAuthTicket(r.Context(), req.Ticket, time.Now().UTC())
	if err != nil {
		if errors.Is(err, ErrAccountSuspended) {
			httpx.WriteProblem(w, r, http.StatusForbidden, "AUTH_ACCOUNT_SUSPENDED", "Tài khoản đang bị tạm khóa", "Tài khoản của bạn đã bị quản trị viên tạm khóa.", 0)
			return
		}
		httpx.WriteProblem(
			w, r, http.StatusUnauthorized,
			"AUTH_SESSION_EXPIRED",
			"Vé đăng nhập OAuth đã hết hạn",
			"Vé xác thực một lần đã hết hạn (60 giây) hoặc đã được sử dụng. Vui lòng thử lại.",
			0,
		)
		return
	}

	if expTime, ok := ParseISO(sess.ExpiresAt); ok {
		SetSessionCookie(w, r, sess.SessionToken, expTime, h.cfg.ForceSecureCookies)
	}
	writeJSON(w, http.StatusOK, sess)
}

func decodeJSONBody(r *http.Request, dst any) error {
	if r.Body == nil {
		return io.EOF
	}
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(dst); err != nil {
		return err
	}
	return nil
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
