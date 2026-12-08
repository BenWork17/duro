// Package ai implements Duro AI Sensei using google.golang.org/genai (v1.64.0)
// with automatic API key detection (Gemini Developer API "AIza..." vs Vertex AI
// Express Mode "AQ...."), seamless runtime fallback to SmartLocalDemoProvider,
// deterministic SHA-256 SQLite caching, dictionary fact grounding, and 3-phase NDJSON streaming.
package ai

import (
	"context"
	"iter"
	"log/slog"
	"net/http"
	"os"
	"strings"

	"google.golang.org/genai"
)

// BackendMode identifies the active inference engine reported in AIStreamEvent and /healthz.
type BackendMode string

const (
	ModeLocalDemo     BackendMode = "local_demo"
	ModeGeminiDevAPI  BackendMode = "gemini_developer_api"
	ModeVertexExpress BackendMode = "vertex_ai_express"
)

const (
	ModelFastLite      = "gemini-2.5-flash-lite"
	ModelStandardTutor = "gemini-2.5-flash"
)

// DetectBackendMode inspects GEMINI_API_KEY and selects the appropriate backend:
//   - ""        -> ModeLocalDemo ("local_demo")
//   - "AQ...."  -> ModeVertexExpress ("vertex_ai_express", genai.BackendVertexAI)
//   - otherwise -> ModeGeminiDevAPI ("gemini_developer_api", genai.BackendGeminiAPI)
func DetectBackendMode(rawKey string) BackendMode {
	key := strings.TrimSpace(rawKey)
	if key == "" {
		return ModeLocalDemo
	}
	if strings.HasPrefix(key, "AQ.") {
		return ModeVertexExpress
	}
	return ModeGeminiDevAPI
}

// ClientOption customizes ClientManager construction (e.g. injecting a test HTTP client).
type ClientOption func(*clientOptions)

type clientOptions struct {
	httpClient *http.Client
}

// WithHTTPClient injects a custom *http.Client into genai.ClientConfig (used for deterministic tests).
func WithHTTPClient(hc *http.Client) ClientOption {
	return func(o *clientOptions) {
		o.httpClient = hc
	}
}

// ClientManager wraps *genai.Client and exposes safe streaming + automatic mode detection.
type ClientManager struct {
	client *genai.Client
	mode   BackendMode
	logger *slog.Logger
}

// NewClientManagerFromEnv initializes ClientManager from GEMINI_API_KEY.
func NewClientManagerFromEnv(ctx context.Context, logger *slog.Logger, opts ...ClientOption) *ClientManager {
	return NewClientManager(ctx, os.Getenv("GEMINI_API_KEY"), logger, opts...)
}

// NewClientManager creates a Gemini client matching the provided API key format.
// If key is empty or client initialization fails, it safely degrades to ModeLocalDemo.
func NewClientManager(ctx context.Context, rawKey string, logger *slog.Logger, opts ...ClientOption) *ClientManager {
	if logger == nil {
		logger = slog.Default()
	}
	var options clientOptions
	for _, fn := range opts {
		if fn != nil {
			fn(&options)
		}
	}

	key := strings.TrimSpace(rawKey)
	mode := DetectBackendMode(key)
	if mode == ModeLocalDemo {
		logger.Info("GEMINI_API_KEY empty: activating SmartLocalDemoProvider",
			slog.String("backend_mode", string(ModeLocalDemo)))
		return &ClientManager{
			client: nil,
			mode:   ModeLocalDemo,
			logger: logger,
		}
	}

	var cfg *genai.ClientConfig
	if mode == ModeVertexExpress {
		// Vertex AI Express Mode ("AQ." key): pass BackendVertexAI + APIKey WITHOUT Project/Location.
		cfg = &genai.ClientConfig{
			APIKey:     key,
			Backend:    genai.BackendVertexAI,
			HTTPClient: options.httpClient,
		}
	} else {
		cfg = &genai.ClientConfig{
			APIKey:     key,
			Backend:    genai.BackendGeminiAPI,
			HTTPClient: options.httpClient,
		}
	}

	c, err := genai.NewClient(ctx, cfg)
	if err != nil {
		logger.Warn("failed to initialize google.golang.org/genai client; falling back to SmartLocalDemoProvider",
			slog.String("attempted_mode", string(mode)),
			slog.String("error", err.Error()),
		)
		return &ClientManager{
			client: nil,
			mode:   ModeLocalDemo,
			logger: logger,
		}
	}

	logger.Info("initialized Duro AI Sensei client", slog.String("backend_mode", string(mode)))
	return &ClientManager{
		client: c,
		mode:   mode,
		logger: logger,
	}
}

// Mode returns the configured BackendMode.
func (m *ClientManager) Mode() BackendMode {
	if m == nil {
		return ModeLocalDemo
	}
	return m.mode
}

// IsLive reports whether a live Gemini / Vertex Express client is configured.
func (m *ClientManager) IsLive() bool {
	return m != nil && m.client != nil && m.mode != ModeLocalDemo
}

// SelectModel picks the optimal Gemini 2.5 tier for the requested pedagogical task.
func SelectModel(taskMode string) string {
	switch strings.ToLower(strings.TrimSpace(taskMode)) {
	case "micro_tutor":
		return ModelFastLite
	default:
		return ModelStandardTutor
	}
}

// GenerateStream wraps client.Models.GenerateContentStream (Go 1.24 iter.Seq2).
func (m *ClientManager) GenerateStream(
	ctx context.Context,
	model string,
	contents []*genai.Content,
	cfg *genai.GenerateContentConfig,
) iter.Seq2[*genai.GenerateContentResponse, error] {
	return m.client.Models.GenerateContentStream(ctx, model, contents, cfg)
}
