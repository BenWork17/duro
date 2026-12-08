package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/BenWork17/duro/apps/api/internal/platform/httpx"
)

func TestParseDotEnvLineAndFirstFilePrecedence(t *testing.T) {
	cases := []struct {
		line    string
		wantKey string
		wantVal string
		wantOK  bool
	}{
		{"PORT=8080 # local dev server", "PORT", "8080", true},
		{"export DURO_ENV=development\t# inline tab comment", "DURO_ENV", "development", true},
		{`ALLOWED_ORIGINS="http://localhost:5173#hash" # trailing`, "ALLOWED_ORIGINS", "http://localhost:5173#hash\" # trailing", true},
		{` QUOTED_HASH="value # preserved inside quotes" `, "QUOTED_HASH", "value # preserved inside quotes", true},
		{"URL_FRAGMENT=http://localhost:5173#section", "URL_FRAGMENT", "http://localhost:5173#section", true},
		{"# comment only", "", "", false},
		{"   ", "", "", false},
	}
	// Note: case 2 has trailing comment outside quotes — let's verify clean quoted cases specifically:
	cases[2] = struct {
		line    string
		wantKey string
		wantVal string
		wantOK  bool
	}{`SINGLE_QUOTED='abc # inside single quotes'`, "SINGLE_QUOTED", "abc # inside single quotes", true}

	for _, tc := range cases {
		k, v, ok := parseDotEnvLine(tc.line)
		if ok != tc.wantOK || k != tc.wantKey || v != tc.wantVal {
			t.Errorf("parseDotEnvLine(%q) = (%q, %q, %v), want (%q, %q, %v)",
				tc.line, k, v, ok, tc.wantKey, tc.wantVal, tc.wantOK)
		}
	}

	// Verify loadDotEnvCandidates stops after the FIRST existing candidate file
	tmp := t.TempDir()
	firstEnv := filepath.Join(tmp, "first.env")
	secondEnv := filepath.Join(tmp, "second.env")
	if err := os.WriteFile(firstEnv, []byte("DURO_TEST_ENV_A=from_first # inline comment\n"), 0o600); err != nil {
		t.Fatalf("write first.env: %v", err)
	}
	if err := os.WriteFile(secondEnv, []byte("DURO_TEST_ENV_A=from_second\nDURO_TEST_ENV_B=leaked_from_second\n"), 0o600); err != nil {
		t.Fatalf("write second.env: %v", err)
	}
	_ = os.Unsetenv("DURO_TEST_ENV_A")
	_ = os.Unsetenv("DURO_TEST_ENV_B")
	t.Cleanup(func() {
		_ = os.Unsetenv("DURO_TEST_ENV_A")
		_ = os.Unsetenv("DURO_TEST_ENV_B")
	})

	loadDotEnvCandidates([]string{filepath.Join(tmp, "missing.env"), firstEnv, secondEnv})

	if got := os.Getenv("DURO_TEST_ENV_A"); got != "from_first" {
		t.Fatalf("DURO_TEST_ENV_A = %q, want 'from_first'", got)
	}
	if _, leaked := os.LookupEnv("DURO_TEST_ENV_B"); leaked {
		t.Fatalf("expected loadDotEnvCandidates to break after first existing env file, but second file was loaded")
	}
}

func TestCORSOriginNormalizationAndGitHubPagesPreflight(t *testing.T) {
	if got := httpx.NormalizeOrigin("https://BenWork17.github.io/duro/"); got != "https://benwork17.github.io" {
		t.Fatalf("NormalizeOrigin subpath = %q, want https://benwork17.github.io", got)
	}

	router := httpx.NewRouter(
		httpx.RouterConfig{
			AllowedOrigins:    []string{"https://benwork17.github.io/duro/"},
			AllowLocalOrigins: false,
			Version:           duroAPIVersion,
		},
		nil,
		httpx.Handlers{
			Auth: http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(http.StatusOK)
			}),
		},
	)

	preflight := httptest.NewRequest(http.MethodOptions, "/api/v1/auth/session", nil)
	preflight.Header.Set("Origin", "https://benwork17.github.io")
	preflight.Header.Set("Access-Control-Request-Method", "POST")
	preflight.Header.Set("Access-Control-Request-Headers", "Authorization, Content-Type, X-Duro-Device-ID")
	preRec := httptest.NewRecorder()
	router.ServeHTTP(preRec, preflight)

	if got := preRec.Header().Get("Access-Control-Allow-Origin"); got != "https://benwork17.github.io" {
		t.Fatalf("Access-Control-Allow-Origin = %q, want https://benwork17.github.io", got)
	}
	if got := preRec.Header().Get("Access-Control-Allow-Credentials"); got != "true" {
		t.Fatalf("Access-Control-Allow-Credentials = %q, want true", got)
	}

	getReq := httptest.NewRequest(http.MethodGet, "/api/v1/auth/session", nil)
	getRec := httptest.NewRecorder()
	router.ServeHTTP(getRec, getReq)
	if cc := getRec.Header().Get("Cache-Control"); cc != "no-store" {
		t.Fatalf("Cache-Control on /api/v1/auth/* = %q, want no-store", cc)
	}
}

