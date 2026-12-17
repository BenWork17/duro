// Package httpx configures the Chi v5.5.0 HTTP router, flush-safe structured
// slog middleware, Brotli/Gzip compression (bypassing NDJSON/SSE streams),
// CORS, sliding-window IP rate limiting, and RFC 9457 Problem Details.
package httpx

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"runtime/debug"
	"strconv"
	"strings"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/go-chi/chi/v5/middleware"
)

// statusRecorder wraps http.ResponseWriter to capture status code and response size
// while exposing Unwrap() so Go 1.24 http.NewResponseController(w).Flush() and
// SetWriteDeadline() pass straight through to the underlying connection.
type statusRecorder struct {
	http.ResponseWriter
	status       int
	bytesWritten int64
	wroteHeader  bool
}

func (sr *statusRecorder) WriteHeader(code int) {
	if sr.wroteHeader {
		return
	}
	sr.status = code
	sr.wroteHeader = true
	sr.ResponseWriter.WriteHeader(code)
}

func (sr *statusRecorder) Write(b []byte) (int, error) {
	if !sr.wroteHeader {
		sr.status = http.StatusOK
		sr.wroteHeader = true
	}
	n, err := sr.ResponseWriter.Write(b)
	sr.bytesWritten += int64(n)
	return n, err
}

// Unwrap preserves http.Flusher and http.ResponseController capabilities across middleware layers.
func (sr *statusRecorder) Unwrap() http.ResponseWriter {
	return sr.ResponseWriter
}

// Flush also implements http.Flusher directly for older stdlib/proxy callers.
func (sr *statusRecorder) Flush() {
	if f, ok := sr.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

// SlogRequestLogger logs structured request metrics using Go 1.24 log/slog.
func SlogRequestLogger(logger *slog.Logger) func(http.Handler) http.Handler {
	if logger == nil {
		logger = slog.Default()
	}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			start := time.Now()
			reqID := middleware.GetReqID(r.Context())
			if reqID != "" {
				w.Header().Set("X-Request-ID", reqID)
			}

			rec := &statusRecorder{
				ResponseWriter: w,
				status:         http.StatusOK,
			}

			next.ServeHTTP(rec, r)

			durUs := time.Since(start).Microseconds()
			level := slog.LevelInfo
			if rec.status >= 500 {
				level = slog.LevelError
			} else if rec.status >= 400 {
				level = slog.LevelWarn
			}

			logger.LogAttrs(r.Context(), level, "http_request",
				slog.String("method", r.Method),
				slog.String("path", r.URL.Path),
				slog.Int("status", rec.status),
				slog.Int64("bytes", rec.bytesWritten),
				slog.Int64("duration_us", durUs),
				slog.String("client_ip", middleware.GetClientIP(r.Context())),
				slog.String("request_id", reqID),
			)
		})
	}
}

// SlogRecoverer catches unexpected panics, logs the stack trace via slog, and returns
// an RFC 9457 ProblemDetail response in Vietnamese if headers were not yet sent.
func SlogRecoverer(logger *slog.Logger) func(http.Handler) http.Handler {
	if logger == nil {
		logger = slog.Default()
	}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			rec := &statusRecorder{
				ResponseWriter: w,
				status:         http.StatusOK,
			}
			defer func() {
				if rvr := recover(); rvr != nil {
					if rvr == http.ErrAbortHandler {
						panic(rvr)
					}
					logger.ErrorContext(r.Context(), "panic recovered in HTTP handler",
						slog.Any("panic", rvr),
						slog.String("path", r.URL.Path),
						slog.String("request_id", middleware.GetReqID(r.Context())),
						slog.String("stack", string(debug.Stack())),
					)
					if !rec.wroteHeader {
						WriteProblem(
							rec,
							r,
							http.StatusInternalServerError,
							"INTERNAL_SERVER_ERROR",
							"Lỗi máy chủ nội bộ",
							"Đã xảy ra sự cố bất ngờ khi xử lý yêu cầu. Vui lòng thử lại sau giây lát.",
							0,
						)
					}
				}
			}()
			next.ServeHTTP(rec, r)
		})
	}
}

// WriteProblem writes an RFC 9457 application/problem+json response matching contracts.ProblemDetail.
func WriteProblem(w http.ResponseWriter, r *http.Request, status int, code, title, detailVi string, retryAfterSec int) {
	w.Header().Set("Content-Type", "application/problem+json; charset=utf-8")
	if retryAfterSec > 0 {
		w.Header().Set("Retry-After", strconv.Itoa(retryAfterSec))
	}
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(contracts.ProblemDetail{
		Type:              "https://duro.vn/problems/" + strings.ToLower(strings.ReplaceAll(code, "_", "-")),
		Title:             title,
		Status:            status,
		Code:              code,
		DetailVi:          detailVi,
		RetryAfterSeconds: retryAfterSec,
		RequestID:         middleware.GetReqID(r.Context()),
	})
}
