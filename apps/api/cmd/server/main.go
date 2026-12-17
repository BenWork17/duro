// Command server boots the Duro Go 1.24 High-Performance API (:8080),
// automatically loading .env.local, ensuring duro_dict.db is compiled from open
// seed data, opening pure-Go SQLite RO/WAL pools, initializing the Kagome v2
// IPADIC singleton, and serving Dictionary, KanjiVG, NLP, and Duro AI Sensei streams.
package main

import (
	"bufio"
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/admin"
	"github.com/BenWork17/duro/apps/api/internal/ai"
	"github.com/BenWork17/duro/apps/api/internal/auth"
	"github.com/BenWork17/duro/apps/api/internal/billing"
	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/BenWork17/duro/apps/api/internal/dict"
	"github.com/BenWork17/duro/apps/api/internal/kanji"
	"github.com/BenWork17/duro/apps/api/internal/nlp"
	"github.com/BenWork17/duro/apps/api/internal/platform/httpx"
	"github.com/BenWork17/duro/apps/api/internal/platform/sqlitepool"
	durosync "github.com/BenWork17/duro/apps/api/internal/sync"
)

const duroAPIVersion = "3.0.0-m1"

func main() {
	if code := runServer(); code != 0 {
		os.Exit(code)
	}
}

func runServer() int {
	loadDotEnvLocal()

	envMode := strings.ToLower(strings.TrimSpace(envOrDefault("DURO_ENV", "development")))
	var logHandler slog.Handler
	if envMode == "production" {
		logHandler = slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo})
	} else {
		logHandler = slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo})
	}
	logger := slog.New(logHandler)
	slog.SetDefault(logger)

	bootStart := time.Now()
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	port := envOrDefault("PORT", "8080")
	dictDBPath := envOrDefault("DURO_DICT_DB_PATH", "./data/duro_dict.db")
	runtimeDBPath := envOrDefault("DURO_RUNTIME_DB_PATH", "./data/duro_runtime.db")
	seedDir := strings.TrimSpace(os.Getenv("DURO_SEED_DIR"))

	if err := os.MkdirAll(filepath.Dir(dictDBPath), 0o755); err != nil {
		logger.Error("failed to create dictionary DB directory", slog.String("error", err.Error()))
		return 1
	}
	if err := os.MkdirAll(filepath.Dir(runtimeDBPath), 0o755); err != nil {
		logger.Error("failed to create runtime DB directory", slog.String("error", err.Error()))
		return 1
	}

	// 1. Ensure duro_dict.db exists (auto-builds from open seed JSON if missing)
	if err := dict.EnsureSeedDB(dictDBPath, seedDir); err != nil {
		logger.Error("failed to ensure duro_dict.db seed database",
			slog.String("dict_db_path", dictDBPath),
			slog.String("error", err.Error()),
		)
		return 1
	}

	// 2. Open Read-Only mmap dictionary pool & WAL 1-writer/N-readers runtime pool
	roDB, err := sqlitepool.OpenDictRO(dictDBPath)
	if err != nil {
		logger.Error("failed to open duro_dict.db RO pool", slog.String("error", err.Error()))
		return 1
	}
	defer roDB.Close()

	rtWriter, rtReader, err := sqlitepool.OpenRuntimeWAL(runtimeDBPath)
	if err != nil {
		logger.Error("failed to open duro_runtime.db WAL pools", slog.String("error", err.Error()))
		return 1
	}
	// LIFO defer ordering: close rtReader BEFORE rtWriter so WAL checkpoints cleanly on shutdown.
	defer rtWriter.Close()
	defer rtReader.Close()

	// 3. Ensure Auth, Billing, 2-Way Sync & Admin SQLite schema + safe Admin Bootstrap
	if err := auth.EnsureRuntimeSchema(ctx, rtWriter); err != nil {
		logger.Error("failed to initialize runtime auth/sync/admin schema", slog.String("error", err.Error()))
		return 1
	}
	bootAdmin, err := auth.BootstrapAdmin(ctx, rtWriter, envMode, logger)
	if err != nil {
		logger.Error("failed to bootstrap admin account", slog.String("error", err.Error()))
		return 1
	}

	billingStore, err := billing.NewStore(ctx, rtWriter, rtReader)
	if err != nil {
		logger.Error("failed to initialize billing & system settings store", slog.String("error", err.Error()))
		return 1
	}

	// 4. Initialize Kagome v2 IPADIC singleton tokenizer
	tok, err := nlp.GetTokenizer()
	if err != nil {
		logger.Error("failed to initialize Kagome v2 IPADIC tokenizer", slog.String("error", err.Error()))
		return 1
	}

	// 5. Wire Dictionary Repository <-> 4-Layer BFS De-inflector & 15-Form Conjugator
	repo := dict.NewRepository(roDB)
	deinflector := nlp.NewDeinflector(repo, tok)
	repo.SetDeinflector(deinflector.Deinflect)
	repo.SetConjugator(nlp.Conjugate)

	// 6. Initialize Duro AI Sensei (Auto-Key AQ./AIza/LocalDemo + SQLite SHA-256 Cache)
	aiCache, err := ai.NewCacheStore(rtWriter, rtReader)
	if err != nil {
		logger.Error("failed to initialize AI SQLite cache schema", slog.String("error", err.Error()))
		return 1
	}
	aiClients := ai.NewClientManagerFromEnv(ctx, logger)

	// 7. Wire Auth, Billing, 2-Way Cloud Sync & RBAC Admin Handlers
	allowedOrigins := parseCSVEnv("ALLOWED_ORIGINS")
	trustedProxies := parseCSVEnv("DURO_TRUSTED_PROXIES")
	isProd := envMode == "production"

	googleOAuthCfg := auth.GoogleOAuthConfigFromEnv(allowedOrigins)
	googleOAuthCfg.AllowLocalOrigins = !isProd

	authStore := auth.NewStore(rtWriter, rtReader)
	authMW := auth.NewMiddleware(authStore, isProd)
	authHandler := auth.NewHandler(
		authStore,
		authMW,
		nil,
		auth.HandlerConfig{
			ForceSecureCookies: isProd,
			DemoAdminEnabled:   bootAdmin.DemoAdminEnabled,
			DemoAdminEmail:     bootAdmin.DemoAdminEmail,
			GoogleOAuth:        googleOAuthCfg,
			Entitlements:       billingStore,
		},
		logger,
	)

	billingHandler := billing.NewHandler(
		billingStore,
		authMW,
		billing.HandlerConfig{
			AllowLocalOrigins: !isProd,
		},
		logger,
	)

	syncRate := 180
	if isProd {
		syncRate = 60
	}
	syncStore := durosync.NewStore(rtWriter, rtReader)
	syncHandler := durosync.NewHandler(
		syncStore,
		authMW,
		durosync.HandlerConfig{
			RatePerMinute: syncRate,
			Billing:       billingStore,
		},
		logger,
	)

	adminRate := 240
	if isProd {
		adminRate = 120
	}
	adminStore := admin.NewStore(rtWriter, rtReader)
	adminSvc := admin.NewService(adminStore)
	adminHandler := admin.NewHandler(
		adminSvc,
		authMW,
		admin.HandlerConfig{
			RatePerMinute: adminRate,
			Billing:       billingStore,
			AICache:       aiCache,
			AIBackendMode: string(aiClients.Mode()),
		},
		logger,
	)

	// 8. Mount HTTP handlers onto Chi v5.5.0 router
	dictHandler := dict.NewHandler(repo)
	kanjiHandler := kanji.NewHandler(repo)
	nlpHandler := nlp.NewHandler(tok, deinflector, repo, dict.ConvertVietnameseName).SetAuthBilling(authMW, billingStore)
	aiHandler := ai.NewHandler(aiClients, aiCache, repo, tok, deinflector, logger).SetAuthBilling(authMW, billingStore)

	router := httpx.NewRouter(
		httpx.RouterConfig{
			AllowedOrigins:          allowedOrigins,
			AllowLocalOrigins:       !isProd,
			ProxyMode:               os.Getenv("DURO_PROXY_MODE"),
			TrustedProxies:          trustedProxies,
			Version:                 duroAPIVersion,
			ConfigVersionMiddleware: billing.AttachConfigVersionHeader(billingStore),
		},
		logger,
		httpx.Handlers{
			Dict:         dictHandler.Routes(),
			Kanji:        kanjiHandler.Routes(),
			NLP:          nlpHandler.Routes(),
			AI:           aiHandler.Routes(),
			Auth:         authHandler.Routes(),
			Entitlements: billingHandler.EntitlementsRoutes(),
			Billing:      billingHandler.BillingRoutes(),
			Sync:         syncHandler.Routes(),
			Admin:        adminHandler.Routes(),
			ConvertName:  dictHandler.HandleConvertName,
			HealthCheck: func(checkCtx context.Context) contracts.HealthStatusResponse {
				roOK := roDB.PingContext(checkCtx) == nil
				rtOK := rtReader.PingContext(checkCtx) == nil && rtWriter.PingContext(checkCtx) == nil
				return contracts.HealthStatusResponse{
					Status:         "ok",
					Version:        duroAPIVersion,
					AIBackendMode:  string(aiClients.Mode()),
					DictReady:      roOK && rtOK,
					TokenizerReady: tok.Ready(),
					AuthReady:      rtOK,
				}
			},
		},
	)

	// 9. Start graceful background retention cleanup worker (expired sessions/OAuth, old quotas/usage/cache)
	var cleanupWG sync.WaitGroup
	cleanupWG.Add(1)
	go func() {
		defer cleanupWG.Done()
		runRetentionCleanup := func() {
			cleanCtx, cancelClean := context.WithTimeout(ctx, 15*time.Second)
			defer cancelClean()
			now := time.Now().UTC()
			if err := authStore.CleanupExpired(cleanCtx, now); err != nil && cleanCtx.Err() == nil {
				logger.Warn("runtime cleanup: auth expired prune failed", slog.String("error", err.Error()))
			}
			if err := billingStore.CleanupOldUsage(cleanCtx, now); err != nil && cleanCtx.Err() == nil {
				logger.Warn("runtime cleanup: usage counters prune failed", slog.String("error", err.Error()))
			}
			if err := aiCache.CleanupOld(cleanCtx, now); err != nil && cleanCtx.Err() == nil {
				logger.Warn("runtime cleanup: ai cache/quotas prune failed", slog.String("error", err.Error()))
			}
		}

		ticker := time.NewTicker(30 * time.Minute)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				runRetentionCleanup()
			}
		}
	}()

	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           router,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       45 * time.Second,
		WriteTimeout:      90 * time.Second, // Extended by ResponseController.SetWriteDeadline per stream chunk
		IdleTimeout:       120 * time.Second,
	}

	listenErrCh := make(chan error, 1)
	go func() {
		logger.Info("Duro Go 1.24 API server listening",
			slog.String("addr", srv.Addr),
			slog.String("env", envMode),
			slog.String("ai_backend_mode", string(aiClients.Mode())),
			slog.Bool("billing_enabled", billingStore.Snapshot().Settings.BillingEnabled),
			slog.Int64("boot_ms", time.Since(bootStart).Milliseconds()),
		)
		if listenErr := srv.ListenAndServe(); listenErr != nil && !errors.Is(listenErr, http.ErrServerClosed) {
			listenErrCh <- listenErr
		}
		close(listenErrCh)
	}()

	exitCode := 0
	select {
	case listenErr := <-listenErrCh:
		if listenErr != nil {
			logger.Error("HTTP server stopped unexpectedly", slog.String("error", listenErr.Error()))
			exitCode = 1
		}
		stop()
	case <-ctx.Done():
		logger.Info("shutting down Duro API server gracefully...")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
		defer cancel()
		if err := srv.Shutdown(shutdownCtx); err != nil {
			logger.Warn("graceful HTTP shutdown timed out", slog.String("error", err.Error()))
		}
	}

	cleanupWG.Wait()
	return exitCode
}

// loadDotEnvLocal loads key-value pairs from the first existing .env.local (or .env)
// in the current working directory or repository root without overriding already-set process env vars.
func loadDotEnvLocal() {
	loadDotEnvCandidates([]string{
		".env.local",
		"../../.env.local",
		"../.env.local",
		".env",
		"../../.env",
	})
}

func loadDotEnvCandidates(candidates []string) {
	for _, path := range candidates {
		f, err := os.Open(path)
		if err != nil {
			continue
		}
		scanner := bufio.NewScanner(f)
		for scanner.Scan() {
			key, val, ok := parseDotEnvLine(scanner.Text())
			if !ok {
				continue
			}
			if _, exists := os.LookupEnv(key); !exists {
				_ = os.Setenv(key, val)
			}
		}
		_ = scanner.Err()
		_ = f.Close()
		break
	}
}

func parseDotEnvLine(rawLine string) (string, string, bool) {
	line := strings.TrimSpace(rawLine)
	if line == "" || strings.HasPrefix(line, "#") {
		return "", "", false
	}
	line = strings.TrimPrefix(line, "export ")
	eq := strings.IndexByte(line, '=')
	if eq <= 0 {
		return "", "", false
	}
	key := strings.TrimSpace(line[:eq])
	if key == "" {
		return "", "", false
	}
	val := strings.TrimSpace(line[eq+1:])
	quoted := false
	if len(val) >= 2 {
		if (val[0] == '"' && val[len(val)-1] == '"') || (val[0] == '\'' && val[len(val)-1] == '\'') {
			val = val[1 : len(val)-1]
			quoted = true
		}
	}
	if !quoted {
		for idx := 0; idx < len(val); idx++ {
			if val[idx] == '#' && (idx == 0 || val[idx-1] == ' ' || val[idx-1] == '\t') {
				val = strings.TrimSpace(val[:idx])
				break
			}
		}
	}
	return key, val, true
}

func envOrDefault(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func parseCSVEnv(key string) []string {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return nil
	}
	parts := strings.Split(raw, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if trimmed := strings.TrimSpace(p); trimmed != "" {
			out = append(out, trimmed)
		}
	}
	return out
}
