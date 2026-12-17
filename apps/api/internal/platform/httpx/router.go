package httpx

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/andybalholm/brotli"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/go-chi/httprate"
)

type ctxKeyProxy int

const ctxKeyProxyMode ctxKeyProxy = 1

// RouterConfig parameterizes CORS, reverse-proxy IP extraction, trusted proxies,
// config-version header attachment, and rate limits.
type RouterConfig struct {
	AllowedOrigins          []string
	AllowLocalOrigins       bool     // Only true when DURO_ENV != "production"
	ProxyMode               string   // "fly" | "cloudflare" | "xff_trusted" | ""
	TrustedProxies          []string // Optional CIDRs/IPs from DURO_TRUSTED_PROXIES
	Version                 string
	FastRatePerMinute       int
	AIRatePerMinute         int
	ConfigVersionMiddleware func(http.Handler) http.Handler
}

// Handlers aggregates sub-routers and callbacks mounted onto the root Chi router.
type Handlers struct {
	Dict         http.Handler
	Kanji        http.Handler
	NLP          http.Handler
	AI           http.Handler
	Auth         http.Handler
	Sync         http.Handler
	Admin        http.Handler
	Entitlements http.Handler
	Billing      http.Handler
	ConvertName  http.HandlerFunc
	HealthCheck  func(ctx context.Context) contracts.HealthStatusResponse
}

// NormalizeOrigin extracts canonical "scheme://host" in lowercase via url.Parse so
// configured origins with subpaths (e.g. "https://benwork17.github.io/duro/") match
// standard browser Origin headers ("https://benwork17.github.io").
func NormalizeOrigin(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || trimmed == "*" {
		return trimmed
	}
	if u, err := url.Parse(trimmed); err == nil && (u.Scheme == "http" || u.Scheme == "https") && u.Host != "" {
		return strings.ToLower(u.Scheme) + "://" + strings.ToLower(u.Host)
	}
	return strings.ToLower(strings.TrimRight(trimmed, "/"))
}

func isLocalDevOrigin(norm string) bool {
	var port string
	switch {
	case strings.HasPrefix(norm, "http://localhost:"):
		port = strings.TrimPrefix(norm, "http://localhost:")
	case strings.HasPrefix(norm, "http://127.0.0.1:"):
		port = strings.TrimPrefix(norm, "http://127.0.0.1:")
	default:
		return false
	}
	if port == "" {
		return false
	}
	for i := 0; i < len(port); i++ {
		if port[i] < '0' || port[i] > '9' {
			return false
		}
	}
	return true
}

// ClientIPFromRequest resolves the spoof-resistant client IP without falling back to a shared
// reverse-proxy RemoteAddr when proxy mode is active and the proxy header was malformed/absent.
func ClientIPFromRequest(req *http.Request) string {
	if req == nil {
		return "local"
	}
	if ip := middleware.GetClientIP(req.Context()); ip != "" {
		return ip
	}
	if proxyActive, _ := req.Context().Value(ctxKeyProxyMode).(bool); proxyActive {
		return "malformed-proxy-ip"
	}
	if host, _, err := net.SplitHostPort(req.RemoteAddr); err == nil && host != "" {
		return host
	}
	if req.RemoteAddr != "" {
		return req.RemoteAddr
	}
	return "local"
}

func parseTrustedProxyPrefixes(raw []string, logger *slog.Logger) []string {
	if len(raw) == 0 {
		return nil
	}
	out := make([]string, 0, len(raw))
	for _, entry := range raw {
		s := strings.TrimSpace(entry)
		if s == "" {
			continue
		}
		if p, err := netip.ParsePrefix(s); err == nil {
			out = append(out, p.Masked().String())
			continue
		}
		if addr, err := netip.ParseAddr(s); err == nil {
			addr = addr.Unmap()
			out = append(out, netip.PrefixFrom(addr, addr.BitLen()).String())
			continue
		}
		if logger != nil {
			logger.Warn("ignoring invalid DURO_TRUSTED_PROXIES entry", slog.String("entry", s))
		}
	}
	return out
}

func withNoStore(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		h.ServeHTTP(w, r)
	})
}

func wrapWithConfigVersion(h http.Handler, mw func(http.Handler) http.Handler) http.Handler {
	if mw == nil {
		return h
	}
	return mw(h)
}

func securityHeadersMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
		next.ServeHTTP(w, r)
	})
}

func hasBearerAuthorization(r *http.Request) bool {
	authz := strings.TrimSpace(r.Header.Get("Authorization"))
	return len(authz) > 7 && strings.EqualFold(authz[:7], "Bearer ") && strings.TrimSpace(authz[7:]) != ""
}

func isStateChangingMethod(method string) bool {
	switch method {
	case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
		return true
	default:
		return false
	}
}

func csrfCookieGuardMiddleware(originSet map[string]bool, allowLocal bool, hasWildcard bool) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !isStateChangingMethod(r.Method) {
				next.ServeHTTP(w, r)
				return
			}
			// Only enforce CSRF on cookie-authenticated requests (Bearer tokens are not sent automatically by browsers).
			if hasBearerAuthorization(r) {
				next.ServeHTTP(w, r)
				return
			}
			c, err := r.Cookie("duro_session")
			if err != nil || strings.TrimSpace(c.Value) == "" {
				next.ServeHTTP(w, r)
				return
			}

			// 1. Reject cross-site Fetch Metadata requests.
			if strings.EqualFold(strings.TrimSpace(r.Header.Get("Sec-Fetch-Site")), "cross-site") {
				WriteProblem(
					w, r, http.StatusForbidden,
					"CSRF_FORBIDDEN",
					"Yêu cầu bị từ chối vì lý do bảo mật CSRF",
					"Không chấp nhận yêu cầu thay đổi dữ liệu cross-site bằng cookie phiên.",
					0,
				)
				return
			}

			// 2. Verify Origin header when present against allowed origins or same host.
			if origin := strings.TrimSpace(r.Header.Get("Origin")); origin != "" {
				norm := NormalizeOrigin(origin)
				allowed := false
				if !hasWildcard {
					if originSet[norm] {
						allowed = true
					} else if allowLocal && isLocalDevOrigin(norm) {
						allowed = true
					}
				}
				if !allowed && r.Host != "" {
					if u, parseErr := url.Parse(norm); parseErr == nil && strings.EqualFold(u.Host, r.Host) {
						allowed = true
					}
				}
				if !allowed {
					WriteProblem(
						w, r, http.StatusForbidden,
						"CSRF_FORBIDDEN",
						"Nguồn Origin không hợp lệ",
						"Origin của yêu cầu không nằm trong danh sách cho phép của Duro.",
						0,
					)
					return
				}
			}

			// 3. Enforce application/json Content-Type when a request body is present.
			if r.ContentLength > 0 || len(r.TransferEncoding) > 0 {
				ct := strings.ToLower(strings.TrimSpace(r.Header.Get("Content-Type")))
				if !strings.HasPrefix(ct, "application/json") {
					WriteProblem(
						w, r, http.StatusForbidden,
						"CSRF_FORBIDDEN",
						"Định dạng Content-Type không được chấp nhận",
						"Yêu cầu thay đổi dữ liệu sử dụng cookie phiên bắt buộc phải gửi Content-Type: application/json.",
						0,
					)
					return
				}
			}

			next.ServeHTTP(w, r)
		})
	}
}

// NewRouter constructs the production-grade Chi v5.5.0 HTTP pipeline with
// Brotli level 4 + Gzip compression (automatically bypassing /api/v1/ai/* streaming),
// flush-safe slog logging, security headers, CORS, CSRF cookie guard, trusted-proxy IP extraction,
// sliding-window rate limits, and health probes.
func NewRouter(cfg RouterConfig, logger *slog.Logger, h Handlers) http.Handler {
	if logger == nil {
		logger = slog.Default()
	}
	if cfg.Version == "" {
		cfg.Version = "3.0.0-m1"
	}
	if cfg.FastRatePerMinute <= 0 {
		cfg.FastRatePerMinute = 180
	}
	if cfg.AIRatePerMinute <= 0 {
		cfg.AIRatePerMinute = 30
	}

	r := chi.NewRouter()

	// 1. Request ID, security headers & panic recovery
	r.Use(middleware.RequestID)
	r.Use(securityHeadersMiddleware)
	r.Use(SlogRecoverer(logger))

	// 2. Spoof-resistant Client IP extraction (Chi v5.5.0 + DURO_TRUSTED_PROXIES CIDRs)
	trustedPrefixes := parseTrustedProxyPrefixes(cfg.TrustedProxies, logger)
	proxyMode := strings.ToLower(strings.TrimSpace(cfg.ProxyMode))
	proxyActive := proxyMode == "fly" || proxyMode == "cloudflare" || proxyMode == "xff_trusted" || len(trustedPrefixes) > 0
	if proxyActive {
		r.Use(func(next http.Handler) http.Handler {
			return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
				ctx := context.WithValue(req.Context(), ctxKeyProxyMode, true)
				next.ServeHTTP(w, req.WithContext(ctx))
			})
		})
	}

	switch proxyMode {
	case "fly":
		r.Use(middleware.ClientIPFromHeader("Fly-Client-IP", trustedPrefixes...))
	case "cloudflare":
		r.Use(middleware.ClientIPFromHeader("CF-Connecting-IP", trustedPrefixes...))
	case "xff_trusted":
		if len(trustedPrefixes) > 0 {
			r.Use(middleware.ClientIPFromXFF(trustedPrefixes...))
		} else {
			r.Use(middleware.ClientIPFromXFFTrustedProxies(1))
		}
	default:
		if len(trustedPrefixes) > 0 {
			r.Use(middleware.ClientIPFromXFF(trustedPrefixes...))
		} else {
			r.Use(middleware.ClientIPFromRemoteAddr)
		}
	}

	// 3. Flush-safe structured request logger (statusRecorder implements Unwrap())
	r.Use(SlogRequestLogger(logger))

	// 4. CORS policy bridging Svelte 5 (Vite :5173/:4173, GitHub Pages, Vercel, Cloudflare Pages) and Go API
	hasWildcard := false
	for _, ao := range cfg.AllowedOrigins {
		if strings.TrimSpace(ao) == "*" {
			hasWildcard = true
			break
		}
	}
	rawOrigins := cfg.AllowedOrigins
	if len(rawOrigins) == 0 {
		rawOrigins = []string{"https://benwork17.github.io"}
		if cfg.AllowLocalOrigins {
			rawOrigins = append([]string{
				"http://localhost:5173",
				"http://127.0.0.1:5173",
				"http://localhost:4173",
				"http://127.0.0.1:4173",
			}, rawOrigins...)
		}
	}
	originSet := make(map[string]bool, len(rawOrigins))
	allowedOrigins := make([]string, 0, len(rawOrigins))
	for _, ao := range rawOrigins {
		norm := NormalizeOrigin(ao)
		if norm != "" && norm != "*" && !originSet[norm] {
			originSet[norm] = true
			allowedOrigins = append(allowedOrigins, norm)
		}
	}

	corsOpts := cors.Options{
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type", "X-Request-ID", "X-Duro-Client", "X-Duro-Device-ID", "X-Duro-Byok-Key"},
		ExposedHeaders:   []string{"X-Request-ID", "X-Cache-Hit", "X-Response-Time-Us", "Retry-After", "X-Duro-Config-Version", "X-Duro-Billing-Enabled", "X-Duro-AI-Remaining"},
		AllowCredentials: !hasWildcard,
		MaxAge:           86400,
	}
	if hasWildcard {
		corsOpts.AllowedOrigins = []string{"*"}
	} else {
		corsOpts.AllowedOrigins = allowedOrigins
		corsOpts.AllowOriginFunc = func(_ *http.Request, origin string) bool {
			norm := NormalizeOrigin(origin)
			if originSet[norm] {
				return true
			}
			if !cfg.AllowLocalOrigins {
				return false
			}
			return isLocalDevOrigin(norm)
		}
	}
	r.Use(cors.Handler(corsOpts))

	// 4b. CSRF protection for cookie-authenticated state-changing requests
	r.Use(csrfCookieGuardMiddleware(originSet, cfg.AllowLocalOrigins, hasWildcard))

	// 5. Pure-Go Brotli (level 4) + Gzip compression — MUST bypass /api/v1/ai/* and NDJSON/SSE streams!
	compressor := middleware.NewCompressor(5,
		"application/json",
		"application/problem+json",
		"text/plain",
		"image/svg+xml",
	)
	compressor.SetEncoder("br", func(w io.Writer, _ int) io.Writer {
		return brotli.NewWriterLevel(w, 4)
	})
	r.Use(middleware.Maybe(compressor.Handler, func(req *http.Request) bool {
		if strings.HasPrefix(req.URL.Path, "/api/v1/ai/") || req.URL.Path == "/api/v1/ai" {
			return false
		}
		accept := req.Header.Get("Accept")
		if strings.Contains(accept, "application/x-ndjson") || strings.Contains(accept, "text/event-stream") {
			return false
		}
		return true
	}))

	// 6. RFC 9457 NotFound & MethodNotAllowed handlers
	r.NotFound(func(w http.ResponseWriter, req *http.Request) {
		WriteProblem(w, req, http.StatusNotFound, "ROUTE_NOT_FOUND", "Không tìm thấy đường dẫn API", "Endpoint bạn gọi không tồn tại trên Duro API v1.", 0)
	})
	r.MethodNotAllowed(func(w http.ResponseWriter, req *http.Request) {
		WriteProblem(w, req, http.StatusMethodNotAllowed, "METHOD_NOT_ALLOWED", "Phương thức HTTP không được hỗ trợ", "Vui lòng kiểm tra lại phương thức GET/POST cho endpoint này.", 0)
	})

	// 7. Zero-rate-limit Liveness & Readiness Probes
	serveHealth := func(requireReady bool) http.HandlerFunc {
		return func(w http.ResponseWriter, req *http.Request) {
			var status contracts.HealthStatusResponse
			if h.HealthCheck != nil {
				status = h.HealthCheck(req.Context())
			} else {
				status = contracts.HealthStatusResponse{
					Status:         "ok",
					Version:        cfg.Version,
					AIBackendMode:  "local_demo",
					DictReady:      true,
					TokenizerReady: true,
					AuthReady:      true,
				}
			}
			if status.Version == "" {
				status.Version = cfg.Version
			}
			code := http.StatusOK
			authRequired := h.Auth != nil
			if requireReady && (!status.DictReady || !status.TokenizerReady || (authRequired && !status.AuthReady)) {
				status.Status = "degraded"
				code = http.StatusServiceUnavailable
			} else if status.Status == "" {
				status.Status = "ok"
			}
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.Header().Set("Cache-Control", "no-store")
			w.WriteHeader(code)
			_ = json.NewEncoder(w).Encode(status)
		}
	}
	r.Get("/healthz", serveHealth(false))
	r.Get("/readyz", serveHealth(true))

	// 8. Versioned API v1 with tiered IP rate limits
	keyByClientIP := func(req *http.Request) (string, error) {
		return ClientIPFromRequest(req), nil
	}

	r.Route("/api/v1", func(v1 chi.Router) {
		v1.Get("/healthz", serveHealth(false))

		// Tier A: High-throughput Dictionary, Kanji, Kagome NLP & Tools
		v1.Group(func(fast chi.Router) {
			fast.Use(httprate.Limit(
				cfg.FastRatePerMinute,
				time.Minute,
				httprate.WithKeyFuncs(keyByClientIP),
				httprate.WithLimitHandler(func(w http.ResponseWriter, req *http.Request) {
					WriteProblem(
						w, req, http.StatusTooManyRequests,
						"RATE_LIMIT_EXCEEDED",
						"Quá giới hạn truy vấn tạm thời",
						"Bạn đang gửi quá nhiều yêu cầu tra cứu liên tiếp. Vui lòng thử lại sau ít giây.",
						10,
					)
				}),
			))
			fast.Use(middleware.RequestSize(128 * 1024))
			fast.Use(middleware.Timeout(5 * time.Second))

			if h.Dict != nil {
				// Cached public dictionary routes MUST NOT receive X-Duro-Config-Version headers.
				fast.Mount("/dict", h.Dict)
			}
			if h.Kanji != nil {
				fast.Mount("/kanji", h.Kanji)
			}
			if h.NLP != nil {
				fast.Mount("/nlp", wrapWithConfigVersion(h.NLP, cfg.ConfigVersionMiddleware))
			}
			if h.ConvertName != nil {
				fast.Post("/tools/convert-name", h.ConvertName)
				fast.Get("/tools/convert-name", h.ConvertName)
			}
		})

		// Tier B: Duro AI Sensei 3-Phase NDJSON Streaming (no buffering Timeout middleware!)
		if h.AI != nil {
			v1.Group(func(aiGroup chi.Router) {
				aiGroup.Use(httprate.Limit(
					cfg.AIRatePerMinute,
					time.Minute,
					httprate.WithKeyFuncs(keyByClientIP),
					httprate.WithLimitHandler(func(w http.ResponseWriter, req *http.Request) {
						WriteProblem(
							w, req, http.StatusTooManyRequests,
							"AI_RATE_LIMIT_EXCEEDED",
							"Quá giới hạn yêu cầu AI tạm thời",
							"Bạn đang gửi câu hỏi cho Duro AI Sensei quá nhanh. Vui lòng đợi 15 giây rồi tiếp tục.",
							15,
						)
					}),
				))
				aiGroup.Use(middleware.RequestSize(256 * 1024))
				aiGroup.Mount("/ai", wrapWithConfigVersion(h.AI, cfg.ConfigVersionMiddleware))
			})
		}

		// Tier C: Auth & Google OAuth 2.0 PKCE (Cache-Control: no-store, 32 KB cap, tiered rate limits)
		if h.Auth != nil {
			v1.Mount("/auth", wrapWithConfigVersion(withNoStore(h.Auth), cfg.ConfigVersionMiddleware))
		}

		// Tier C2: Entitlements & Billing (Cache-Control: no-store)
		if h.Entitlements != nil {
			v1.Mount("/entitlements", wrapWithConfigVersion(withNoStore(h.Entitlements), cfg.ConfigVersionMiddleware))
		}
		if h.Billing != nil {
			v1.Mount("/billing", wrapWithConfigVersion(withNoStore(h.Billing), cfg.ConfigVersionMiddleware))
		}

		// Tier D: 2-Way FSRS Cloud Sync & Guest Auto-Merge (Cache-Control: no-store, 10 MB cap, 30s timeout)
		if h.Sync != nil {
			v1.Mount("/sync", wrapWithConfigVersion(withNoStore(h.Sync), cfg.ConfigVersionMiddleware))
		}

		// Tier E: RBAC Admin Portal & Audit Logs (Cache-Control: no-store, RequireAdmin)
		if h.Admin != nil {
			v1.Mount("/admin", wrapWithConfigVersion(withNoStore(h.Admin), cfg.ConfigVersionMiddleware))
		}
	})

	return r
}

