package auth

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/BenWork17/duro/apps/api/internal/platform/httpx"
)

type ctxKey int

const (
	ctxKeySessionInfo ctxKey = iota + 1
	ctxKeyAuthState
)

type authResolution struct {
	hadToken bool
	err      error
}

// WithSessionInfo attaches an authenticated SessionInfo to a context (also handy in unit tests).
func WithSessionInfo(ctx context.Context, info SessionInfo) context.Context {
	return context.WithValue(ctx, ctxKeySessionInfo, info)
}

// UserFromContext returns the authenticated AuthUser attached by OptionalAuth / RequireAuth.
func UserFromContext(ctx context.Context) (contracts.AuthUser, bool) {
	if ctx == nil {
		return contracts.AuthUser{}, false
	}
	info, ok := ctx.Value(ctxKeySessionInfo).(SessionInfo)
	if !ok || info.User.ID == "" {
		return contracts.AuthUser{}, false
	}
	return info.User, true
}

// SessionFromContext returns the validated SessionInfo attached by OptionalAuth / RequireAuth.
func SessionFromContext(ctx context.Context) (SessionInfo, bool) {
	if ctx == nil {
		return SessionInfo{}, false
	}
	info, ok := ctx.Value(ctxKeySessionInfo).(SessionInfo)
	if !ok || info.User.ID == "" {
		return SessionInfo{}, false
	}
	return info, true
}

// Middleware provides OptionalAuth, RequireAuth, RequireAdmin, and NoStore HTTP middlewares.
type Middleware struct {
	store       *Store
	forceSecure bool
}

// NewMiddleware constructs an Auth Middleware bound to Store.
func NewMiddleware(store *Store, forceSecure bool) *Middleware {
	return &Middleware{
		store:       store,
		forceSecure: forceSecure,
	}
}

// NoStore sets strict Cache-Control: no-store headers on sensitive auth, sync, and admin responses.
func NoStore(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Pragma", "no-cache")
		next.ServeHTTP(w, r)
	})
}

// OptionalAuth attempts to resolve an authenticated session from Authorization: Bearer or
// the duro_session cookie without rejecting anonymous Guests.
func (m *Middleware) OptionalAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rawToken := ExtractSessionToken(r)
		if rawToken == "" || m == nil || m.store == nil {
			ctx := context.WithValue(r.Context(), ctxKeyAuthState, authResolution{hadToken: false})
			next.ServeHTTP(w, r.WithContext(ctx))
			return
		}

		info, err := m.store.ValidateSession(r.Context(), rawToken, time.Now().UTC())
		if err != nil {
			// Clear stale cookie if a cookie was present so browsers do not resend dead cookies.
			if _, cookieErr := r.Cookie(SessionCookieName); cookieErr == nil {
				ClearSessionCookie(w, r, m.forceSecure)
			}
			ctx := context.WithValue(r.Context(), ctxKeyAuthState, authResolution{
				hadToken: true,
				err:      err,
			})
			next.ServeHTTP(w, r.WithContext(ctx))
			return
		}

		ctx := WithSessionInfo(r.Context(), info)
		ctx = context.WithValue(ctx, ctxKeyAuthState, authResolution{hadToken: true})
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// RequireAuth enforces a valid, active user session, returning RFC 9457 Vietnamese ProblemDetails
// (401 AUTH_REQUIRED, 401 AUTH_SESSION_EXPIRED, or 403 AUTH_ACCOUNT_SUSPENDED) when unauthenticated.
func (m *Middleware) RequireAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, ok := UserFromContext(r.Context()); ok {
			next.ServeHTTP(w, r)
			return
		}

		// If OptionalAuth did not run upstream, validate directly now.
		res, hadRes := r.Context().Value(ctxKeyAuthState).(authResolution)
		if !hadRes {
			rawToken := ExtractSessionToken(r)
			if rawToken != "" && m != nil && m.store != nil {
				info, err := m.store.ValidateSession(r.Context(), rawToken, time.Now().UTC())
				if err == nil {
					next.ServeHTTP(w, r.WithContext(WithSessionInfo(r.Context(), info)))
					return
				}
				res = authResolution{hadToken: true, err: err}
				if _, cookieErr := r.Cookie(SessionCookieName); cookieErr == nil {
					ClearSessionCookie(w, r, m.forceSecure)
				}
			}
		}

		if res.hadToken {
			if errors.Is(res.err, ErrAccountSuspended) {
				httpx.WriteProblem(
					w, r, http.StatusForbidden,
					"AUTH_ACCOUNT_SUSPENDED",
					"Tài khoản đang bị tạm khóa",
					"Tài khoản của bạn đã bị quản trị viên tạm khóa.",
					0,
				)
				return
			}
			httpx.WriteProblem(
				w, r, http.StatusUnauthorized,
				"AUTH_SESSION_EXPIRED",
				"Phiên đăng nhập hết hạn",
				"Phiên đăng nhập đã hết hạn hoặc đã bị thu hồi. Vui lòng đăng nhập lại.",
				0,
			)
			return
		}

		httpx.WriteProblem(
			w, r, http.StatusUnauthorized,
			"AUTH_REQUIRED",
			"Yêu cầu đăng nhập",
			"Vui lòng đăng nhập để đồng bộ dữ liệu và truy cập tính năng này.",
			0,
		)
	})
}

// RequireAdmin enforces both RequireAuth and role == "admin", returning 403 ADMIN_FORBIDDEN for standard learners.
func (m *Middleware) RequireAdmin(next http.Handler) http.Handler {
	return m.RequireAuth(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, ok := UserFromContext(r.Context())
		if !ok || user.Role != "admin" {
			httpx.WriteProblem(
				w, r, http.StatusForbidden,
				"ADMIN_FORBIDDEN",
				"Không có quyền quản trị",
				"Bạn cần quyền Quản trị viên (Admin) để truy cập khu vực này.",
				0,
			)
			return
		}
		next.ServeHTTP(w, r)
	}))
}
