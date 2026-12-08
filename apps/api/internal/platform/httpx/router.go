package httpx

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net"
	"net/http"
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

// RouterConfig parameterizes CORS, reverse-proxy IP extraction, and rate limits.
type RouterConfig struct {
	AllowedOrigins    []string
	AllowLocalOrigins bool   // Only true when DURO_ENV != "production"
	ProxyMode         string // "fly" | "cloudflare" | "xff_trusted" | ""
	Version           string
	FastRatePerMinute int
	AIRatePerMinute   int
}

// Handlers aggregates sub-routers and callbacks mounted onto the root Chi router.
type Handlers struct {
	Dict        http.Handler
	Kanji       http.Handler
	NLP         http.Handler
	AI          http.Handler
	Auth        http.Handler
	Sync        http.Handler
	Admin       http.Handler
	ConvertName http.HandlerFunc
	HealthCheck func(ctx context.Context) contracts.HealthStatusResponse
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

func withNoStore(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		h.ServeHTTP(w, r)
	})
}

// NewRouter constructs the production-grade Chi v5.5.0 HTTP pipeline with
// Brotli level 4 + Gzip compression (automatically bypassing /api/v1/ai/* streaming),
// flush-safe slog logging, CORS, sliding-window rate limits, and health probes.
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

	// 1. Request ID & panic recovery
	r.Use(middleware.RequestID)
	r.Use(SlogRecoverer(logger))

	// 2. Spoof-resistant Client IP extraction (Chi v5.5.0)
	switch strings.ToLower(strings.TrimSpace(cfg.ProxyMode)) {
	case "fly":
		r.Use(middleware.ClientIPFromHeader("Fly-Client-IP"))
	case "cloudflare":
		r.Use(middleware.ClientIPFromHeader("CF-Connecting-IP"))
	case "xff_trusted":
		r.Use(middleware.ClientIPFromXFFTrustedProxies(1))
	default:
		r.Use(middleware.ClientIPFromRemoteAddr)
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
		rawOrigins = []string{
			"http://localhost:5173",
			"http://127.0.0.1:5173",
			"http://localhost:4173",
			"http://127.0.0.1:4173",
			"https://benwork17.github.io",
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
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type", "X-Request-ID", "X-Duro-Client", "X-Duro-Device-ID"},
		ExposedHeaders:   []string{"X-Request-ID", "X-Cache-Hit", "X-Response-Time-Us", "Retry-After"},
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
		if ip := middleware.GetClientIP(req.Context()); ip != "" {
			return ip, nil
		}
		if host, _, err := net.SplitHostPort(req.RemoteAddr); err == nil && host != "" {
			return host, nil
		}
		if req.RemoteAddr != "" {
			return req.RemoteAddr, nil
		}
		return "local", nil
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
				fast.Mount("/dict", h.Dict)
			}
			if h.Kanji != nil {
				fast.Mount("/kanji", h.Kanji)
			}
			if h.NLP != nil {
				fast.Mount("/nlp", h.NLP)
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
				aiGroup.Mount("/ai", h.AI)
			})
		}

		// Tier C: Auth & Google OAuth 2.0 PKCE (Cache-Control: no-store, 32 KB cap, tiered rate limits)
		if h.Auth != nil {
			v1.Mount("/auth", withNoStore(h.Auth))
		}

		// Tier D: 2-Way FSRS Cloud Sync & Guest Auto-Merge (Cache-Control: no-store, 10 MB cap, 30s timeout)
		if h.Sync != nil {
			v1.Mount("/sync", withNoStore(h.Sync))
		}

		// Tier E: RBAC Admin Portal & Audit Logs (Cache-Control: no-store, RequireAdmin)
		if h.Admin != nil {
			v1.Mount("/admin", withNoStore(h.Admin))
		}
	})

	return r
}

