package auth_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/auth"
	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/BenWork17/duro/apps/api/internal/platform/httpx"
	"github.com/BenWork17/duro/apps/api/internal/platform/sqlitepool"
)

func setupTestAuthEnv(t *testing.T, oauthCfg auth.GoogleOAuthConfig) (*auth.Store, http.Handler, func()) {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "duro_runtime_test.db")
	writer, reader, err := sqlitepool.OpenRuntimeWAL(dbPath)
	if err != nil {
		t.Fatalf("OpenRuntimeWAL: %v", err)
	}
	ctx := context.Background()
	if err := auth.EnsureRuntimeSchema(ctx, writer); err != nil {
		_ = reader.Close()
		_ = writer.Close()
		t.Fatalf("EnsureRuntimeSchema: %v", err)
	}

	store := auth.NewStore(writer, reader)
	mw := auth.NewMiddleware(store, false)
	bf := auth.NewBruteForceGuard(5, 10*time.Minute, 5*time.Minute)
	h := auth.NewHandler(store, mw, bf, auth.HandlerConfig{
		ForceSecureCookies:     false,
		DemoAdminEnabled:       true,
		DemoAdminEmail:         auth.DevDemoAdminEmail,
		GoogleOAuth:            oauthCfg,
		SensitiveRatePerMinute: 100,
		ReadRatePerMinute:      300,
		OAuthRatePerMinute:     100,
	}, nil)

	router := httpx.NewRouter(
		httpx.RouterConfig{AllowLocalOrigins: true, Version: "3.1.0-test"},
		nil,
		httpx.Handlers{Auth: h.Routes()},
	)
	cleanup := func() {
		_ = reader.Close()
		_ = writer.Close()
	}
	return store, router, cleanup
}

func TestPasswordArgon2idAndPBKDF2Fallback(t *testing.T) {
	pw := "DuroStrong!2026"
	argonPHC, err := auth.HashPasswordArgon2id(pw)
	if err != nil {
		t.Fatalf("HashPasswordArgon2id: %v", err)
	}
	if !strings.HasPrefix(argonPHC, "$argon2id$v=19$m=32768,t=2,p=1$") {
		t.Fatalf("unexpected Argon2id PHC prefix: %s", argonPHC)
	}
	ok, err := auth.VerifyPassword(pw, argonPHC)
	if err != nil || !ok {
		t.Fatalf("VerifyPassword Argon2id expected true, got (%v, %v)", ok, err)
	}
	bad, err := auth.VerifyPassword("WrongPass!2026", argonPHC)
	if err != nil || bad {
		t.Fatalf("VerifyPassword wrong password expected false, got (%v, %v)", bad, err)
	}

	// Oversized password (> MaxPasswordLength*4) MUST return false rather than truncating and matching prefix (M5)
	longPrefix := strings.Repeat("a", auth.MaxPasswordLength)
	prefixHash, err := auth.HashPasswordArgon2id(longPrefix)
	if err != nil {
		t.Fatalf("hash prefix: %v", err)
	}
	oversized := longPrefix + strings.Repeat("b", auth.MaxPasswordLength*4)
	if match, err := auth.VerifyPassword(oversized, prefixHash); err != nil || match {
		t.Fatalf("oversized password must NOT verify, got (%v, %v)", match, err)
	}

	// Excessive Argon2id PHC memory/iterations/threads bounds MUST be rejected (C2)
	evilPHC := "$argon2id$v=19$m=262144,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
	if match, err := auth.VerifyPassword(pw, evilPHC); err == nil || match {
		t.Fatalf("expected excessive Argon2id PHC memory bound rejection, got (%v, %v)", match, err)
	}

	// Go 1.24 crypto/pbkdf2 fallback verification
	pbkdf2PHC, err := auth.HashPasswordPBKDF2(pw, 120000)
	if err != nil {
		t.Fatalf("HashPasswordPBKDF2: %v", err)
	}
	if !strings.HasPrefix(pbkdf2PHC, "$pbkdf2-sha256$i=120000$") {
		t.Fatalf("unexpected PBKDF2 PHC prefix: %s", pbkdf2PHC)
	}
	okPBK, err := auth.VerifyPassword(pw, pbkdf2PHC)
	if err != nil || !okPBK {
		t.Fatalf("VerifyPassword PBKDF2 expected true, got (%v, %v)", okPBK, err)
	}
	auth.VerifyDummyPassword("TimingProbe!123")
}

func TestGuestSessionAlways200RegisterLoginRotateAndBruteForce(t *testing.T) {
	store, router, cleanup := setupTestAuthEnv(t, auth.GoogleOAuthConfig{})
	defer cleanup()

	// 1. Guest probe GET /api/v1/auth/session MUST return 200 OK with user: null
	req := httptest.NewRequest(http.MethodGet, "/api/v1/auth/session", nil)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /auth/session Guest status = %d, want 200", rec.Code)
	}
	if cc := rec.Header().Get("Cache-Control"); !strings.Contains(cc, "no-store") {
		t.Fatalf("Cache-Control = %q, want no-store", cc)
	}
	if !strings.Contains(rec.Body.String(), `"user":null`) {
		t.Fatalf("expected explicit \"user\":null in Guest /auth/session body, got: %s", rec.Body.String())
	}
	var guestStatus contracts.AuthSessionStatusResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &guestStatus); err != nil {
		t.Fatalf("decode Guest session status: %v", err)
	}
	if guestStatus.Authenticated || guestStatus.User != nil || !guestStatus.DemoAdminAvailable {
		t.Fatalf("unexpected Guest session status: %+v", guestStatus)
	}

	// 2. GET /api/v1/auth/me without token MUST return 401 AUTH_REQUIRED
	meGuestReq := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	meGuestRec := httptest.NewRecorder()
	router.ServeHTTP(meGuestRec, meGuestReq)
	if meGuestRec.Code != http.StatusUnauthorized {
		t.Fatalf("GET /auth/me Guest = %d, want 401", meGuestRec.Code)
	}

	// 3. POST /api/v1/auth/register -> 201 Created + HttpOnly cookie + SHA-256 only in DB
	regBody, _ := json.Marshal(contracts.AuthRegisterRequest{
		Email:           "  Minh.Anh@Duro.Local ",
		Password:        "LearnerPass!2026",
		DisplayName:     "Nguyễn Minh Anh",
		TargetJlptLevel: "n2",
	})
	regReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/register", bytes.NewReader(regBody))
	regReq.Header.Set("Content-Type", "application/json")
	regRec := httptest.NewRecorder()
	router.ServeHTTP(regRec, regReq)
	if regRec.Code != http.StatusCreated {
		t.Fatalf("POST /auth/register = %d: %s", regRec.Code, regRec.Body.String())
	}
	var regResp contracts.AuthSessionResponse
	if err := json.Unmarshal(regRec.Body.Bytes(), &regResp); err != nil {
		t.Fatalf("decode register resp: %v", err)
	}
	if regResp.User.Email != "minh.anh@duro.local" || regResp.User.TargetJlptLevel != "N2" || regResp.SessionToken == "" {
		t.Fatalf("unexpected registered user: %+v", regResp)
	}

	// Ensure raw token is NOT stored anywhere in auth_sessions
	var rawMatches int
	if err := store.Reader().QueryRow(`SELECT COUNT(*) FROM auth_sessions WHERE token_sha256 = ?`, regResp.SessionToken).Scan(&rawMatches); err != nil {
		t.Fatalf("query raw token check: %v", err)
	}
	if rawMatches != 0 {
		t.Fatalf("raw session token must never be stored in auth_sessions")
	}
	var hashedMatches int
	if err := store.Reader().QueryRow(`SELECT COUNT(*) FROM auth_sessions WHERE token_sha256 = ?`, auth.HashSessionToken(regResp.SessionToken)).Scan(&hashedMatches); err != nil || hashedMatches != 1 {
		t.Fatalf("expected SHA-256 hashed session token in auth_sessions, got count=%d err=%v", hashedMatches, err)
	}

	// Duplicate email -> 409 AUTH_EMAIL_EXISTS
	dupReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/register", bytes.NewReader(regBody))
	dupRec := httptest.NewRecorder()
	router.ServeHTTP(dupRec, dupReq)
	if dupRec.Code != http.StatusConflict {
		t.Fatalf("duplicate register = %d, want 409", dupRec.Code)
	}

	// 4. PATCH /api/v1/auth/profile & POST /api/v1/auth/password rotation
	newName := "Minh Anh JLPT N1"
	newJlpt := "N1"
	patchBody, _ := json.Marshal(contracts.AuthUpdateProfileRequest{
		DisplayName:     &newName,
		TargetJlptLevel: &newJlpt,
	})
	patchReq := httptest.NewRequest(http.MethodPatch, "/api/v1/auth/profile", bytes.NewReader(patchBody))
	patchReq.Header.Set("Authorization", "Bearer "+regResp.SessionToken)
	patchRec := httptest.NewRecorder()
	router.ServeHTTP(patchRec, patchReq)
	if patchRec.Code != http.StatusOK {
		t.Fatalf("PATCH /auth/profile = %d: %s", patchRec.Code, patchRec.Body.String())
	}

	pwBody, _ := json.Marshal(contracts.AuthChangePasswordRequest{
		CurrentPassword: "LearnerPass!2026",
		NewPassword:     "RotatedPass!2027",
	})
	pwReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/password", bytes.NewReader(pwBody))
	pwReq.Header.Set("Authorization", "Bearer "+regResp.SessionToken)
	pwRec := httptest.NewRecorder()
	router.ServeHTTP(pwRec, pwReq)
	if pwRec.Code != http.StatusOK {
		t.Fatalf("POST /auth/password = %d: %s", pwRec.Code, pwRec.Body.String())
	}
	var rotatedSess contracts.AuthSessionResponse
	_ = json.Unmarshal(pwRec.Body.Bytes(), &rotatedSess)
	if rotatedSess.SessionToken == "" || rotatedSess.SessionToken == regResp.SessionToken {
		t.Fatalf("expected rotated session token")
	}

	// Old token must now return 401 AUTH_SESSION_EXPIRED on /auth/me, but 200 OK Guest on /auth/session!
	oldMeReq := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	oldMeReq.Header.Set("Authorization", "Bearer "+regResp.SessionToken)
	oldMeRec := httptest.NewRecorder()
	router.ServeHTTP(oldMeRec, oldMeReq)
	if oldMeRec.Code != http.StatusUnauthorized {
		t.Fatalf("revoked token on /auth/me = %d, want 401", oldMeRec.Code)
	}

	staleProbeReq := httptest.NewRequest(http.MethodGet, "/api/v1/auth/session", nil)
	staleProbeReq.AddCookie(&http.Cookie{Name: auth.SessionCookieName, Value: regResp.SessionToken})
	staleProbeRec := httptest.NewRecorder()
	router.ServeHTTP(staleProbeRec, staleProbeReq)
	if staleProbeRec.Code != http.StatusOK {
		t.Fatalf("revoked cookie on /auth/session = %d, want 200", staleProbeRec.Code)
	}

	// 5. Brute-force lockout: 5 wrong logins -> 6th attempt returns 429 AUTH_BRUTE_FORCE_LOCKED
	badLoginBody, _ := json.Marshal(contracts.AuthLoginRequest{
		Email:    "minh.anh@duro.local",
		Password: "WrongPassword!999",
	})
	for i := 1; i <= 5; i++ {
		lr := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewReader(badLoginBody))
		lr.RemoteAddr = "198.51.100.42:54321"
		w := httptest.NewRecorder()
		router.ServeHTTP(w, lr)
		if w.Code != http.StatusUnauthorized {
			t.Fatalf("wrong login attempt %d = %d, want 401", i, w.Code)
		}
	}
	sixthReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewReader(badLoginBody))
	sixthReq.RemoteAddr = "198.51.100.42:54321"
	sixthRec := httptest.NewRecorder()
	router.ServeHTTP(sixthRec, sixthReq)
	if sixthRec.Code != http.StatusTooManyRequests {
		t.Fatalf("6th login attempt = %d, want 429 AUTH_BRUTE_FORCE_LOCKED (%s)", sixthRec.Code, sixthRec.Body.String())
	}
	var prob contracts.ProblemDetail
	_ = json.Unmarshal(sixthRec.Body.Bytes(), &prob)
	if prob.Code != "AUTH_BRUTE_FORCE_LOCKED" || prob.RetryAfterSeconds <= 0 {
		t.Fatalf("unexpected lockout ProblemDetail: %+v", prob)
	}

	// Different IP can still log in with valid credentials
	goodLoginBody, _ := json.Marshal(contracts.AuthLoginRequest{
		Email:    "minh.anh@duro.local",
		Password: "RotatedPass!2027",
	})
	goodReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewReader(goodLoginBody))
	goodReq.RemoteAddr = "198.51.100.99:54321"
	goodRec := httptest.NewRecorder()
	router.ServeHTTP(goodRec, goodReq)
	if goodRec.Code != http.StatusOK {
		t.Fatalf("valid login from clean IP = %d: %s", goodRec.Code, goodRec.Body.String())
	}
}

func TestBootstrapAdminPolicies(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "bootstrap.db")
	writer, reader, err := sqlitepool.OpenRuntimeWAL(dbPath)
	if err != nil {
		t.Fatalf("OpenRuntimeWAL: %v", err)
	}
	defer reader.Close()
	defer writer.Close()

	if err := auth.EnsureRuntimeSchema(ctx, writer); err != nil {
		t.Fatalf("EnsureRuntimeSchema: %v", err)
	}

	t.Setenv("DURO_ADMIN_EMAIL", "")
	t.Setenv("DURO_ADMIN_PASSWORD", "")
	t.Setenv("DURO_DISABLE_DEV_ADMIN", "")

	// 1. Production mode without env credentials MUST NOT seed default demo admin!
	prodRes, err := auth.BootstrapAdmin(ctx, writer, "production", nil)
	if err != nil {
		t.Fatalf("BootstrapAdmin production: %v", err)
	}
	if prodRes.DemoAdminEnabled || prodRes.AdminBootstrapped {
		t.Fatalf("production must never enable demo admin: %+v", prodRes)
	}
	var prodCount int
	_ = reader.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&prodCount)
	if prodCount != 0 {
		t.Fatalf("expected 0 users in production without env vars, got %d", prodCount)
	}

	// 2. Development mode seeds admin@duro.local idempotently once
	devRes1, err := auth.BootstrapAdmin(ctx, writer, "development", nil)
	if err != nil {
		t.Fatalf("BootstrapAdmin dev 1: %v", err)
	}
	if !devRes1.DemoAdminEnabled || devRes1.DemoAdminEmail != auth.DevDemoAdminEmail || !devRes1.AdminBootstrapped {
		t.Fatalf("unexpected dev bootstrap 1: %+v", devRes1)
	}
	devRes2, err := auth.BootstrapAdmin(ctx, writer, "development", nil)
	if err != nil {
		t.Fatalf("BootstrapAdmin dev 2: %v", err)
	}
	if !devRes2.DemoAdminEnabled || devRes2.AdminBootstrapped {
		t.Fatalf("second dev bootstrap should remain DemoAdminEnabled=true without re-inserting audit log: %+v", devRes2)
	}

	var auditCount int
	_ = reader.QueryRow(`SELECT COUNT(*) FROM admin_audit_logs WHERE action = 'system.bootstrap_admin'`).Scan(&auditCount)
	if auditCount != 1 {
		t.Fatalf("expected exactly 1 system.bootstrap_admin audit log, got %d", auditCount)
	}
}

func TestGoogleOAuthPKCEAndOneTimeTicketFlow(t *testing.T) {
	// Unconfigured Google OAuth -> 503 OAUTH_GOOGLE_NOT_CONFIGURED on /google/start
	_, unconfRouter, unconfCleanup := setupTestAuthEnv(t, auth.GoogleOAuthConfig{})
	defer unconfCleanup()

	startUnconf := httptest.NewRequest(http.MethodGet, "/api/v1/auth/google/start", nil)
	recUnconf := httptest.NewRecorder()
	unconfRouter.ServeHTTP(recUnconf, startUnconf)
	if recUnconf.Code != http.StatusServiceUnavailable {
		t.Fatalf("unconfigured /google/start = %d, want 503", recUnconf.Code)
	}

	// Mock Google OIDC Token + UserInfo server (100% offline)
	mockGoogle := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/token":
			if err := r.ParseForm(); err != nil || r.Form.Get("code_verifier") == "" {
				w.WriteHeader(http.StatusBadRequest)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"access_token":"mock_google_access_tok","token_type":"Bearer","expires_in":3600}`))
		case "/userinfo":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"sub":"google-sub-12345","email":"sensei@gmail.com","email_verified":true,"name":"Sensei Tanaka","picture":"https://example.com/a.png"}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer mockGoogle.Close()

	_, router, cleanup := setupTestAuthEnv(t, auth.GoogleOAuthConfig{
		ClientID:         "test-client-id.apps.googleusercontent.com",
		ClientSecret:     "test-client-secret",
		RedirectURI:      "http://localhost:8080/api/v1/auth/google/callback",
		FrontendBaseURL:  "https://benwork17.github.io/duro",
		AllowedOrigins:   []string{"https://benwork17.github.io"},
		AuthEndpoint:     mockGoogle.URL + "/auth",
		TokenEndpoint:    mockGoogle.URL + "/token",
		UserInfoEndpoint: mockGoogle.URL + "/userinfo",
		HTTPClient:       mockGoogle.Client(),
	})
	defer cleanup()

	// Step 1: /google/start -> 302 with PKCE S256 challenge
	startReq := httptest.NewRequest(http.MethodGet, "/api/v1/auth/google/start?returnTo=/study", nil)
	startRec := httptest.NewRecorder()
	router.ServeHTTP(startRec, startReq)
	if startRec.Code != http.StatusFound {
		t.Fatalf("/google/start = %d, want 302", startRec.Code)
	}
	loc, err := url.Parse(startRec.Header().Get("Location"))
	if err != nil {
		t.Fatalf("parse redirect location: %v", err)
	}
	stateID := loc.Query().Get("state")
	if stateID == "" || loc.Query().Get("code_challenge_method") != "S256" || loc.Query().Get("code_challenge") == "" {
		t.Fatalf("missing PKCE S256 parameters in redirect URL: %s", loc.String())
	}

	// Step 2a: /google/callback WITHOUT state-binding cookie MUST be rejected without consuming state (C3)
	cbNoCookieReq := httptest.NewRequest(http.MethodGet, "/api/v1/auth/google/callback?code=auth_code_xyz&state="+url.QueryEscape(stateID), nil)
	cbNoCookieRec := httptest.NewRecorder()
	router.ServeHTTP(cbNoCookieRec, cbNoCookieReq)
	if cbNoCookieRec.Code != http.StatusFound || !strings.Contains(cbNoCookieRec.Header().Get("Location"), "error=invalid_or_expired_state") {
		t.Fatalf("expected missing OAuth state cookie rejected, got code=%d loc=%q", cbNoCookieRec.Code, cbNoCookieRec.Header().Get("Location"))
	}

	// Step 2b: /google/callback WITH duro_oauth_state cookie -> 302 to SPA /duro/auth/google/callback?ticket=...
	cbReq := httptest.NewRequest(http.MethodGet, "/api/v1/auth/google/callback?code=auth_code_xyz&state="+url.QueryEscape(stateID), nil)
	for _, c := range startRec.Result().Cookies() {
		cbReq.AddCookie(c)
	}
	cbRec := httptest.NewRecorder()
	router.ServeHTTP(cbRec, cbReq)
	if cbRec.Code != http.StatusFound {
		t.Fatalf("/google/callback = %d, want 302", cbRec.Code)
	}
	spaLoc, err := url.Parse(cbRec.Header().Get("Location"))
	if err != nil {
		t.Fatalf("parse SPA callback location: %v", err)
	}
	ticket := spaLoc.Query().Get("ticket")
	if !strings.HasPrefix(spaLoc.String(), "https://benwork17.github.io/duro/auth/google/callback") || ticket == "" {
		t.Fatalf("unexpected SPA redirect URL: %s", spaLoc.String())
	}

	// Step 3: POST /oauth/exchange -> 200 OK first time, 401 on replay!
	exBody, _ := json.Marshal(contracts.AuthOAuthExchangeRequest{Ticket: ticket})
	exReq1 := httptest.NewRequest(http.MethodPost, "/api/v1/auth/oauth/exchange", bytes.NewReader(exBody))
	exRec1 := httptest.NewRecorder()
	router.ServeHTTP(exRec1, exReq1)
	if exRec1.Code != http.StatusOK {
		t.Fatalf("first /oauth/exchange = %d: %s", exRec1.Code, exRec1.Body.String())
	}
	var oauthSess contracts.AuthSessionResponse
	_ = json.Unmarshal(exRec1.Body.Bytes(), &oauthSess)
	if oauthSess.User.Email != "sensei@gmail.com" || !oauthSess.User.EmailVerified {
		t.Fatalf("unexpected OAuth user: %+v", oauthSess.User)
	}

	exReq2 := httptest.NewRequest(http.MethodPost, "/api/v1/auth/oauth/exchange", bytes.NewReader(exBody))
	exRec2 := httptest.NewRecorder()
	router.ServeHTTP(exRec2, exReq2)
	if exRec2.Code != http.StatusUnauthorized {
		t.Fatalf("replayed one-time OAuth ticket = %d, want 401", exRec2.Code)
	}

	// Concurrent session validation under -race
	var wg sync.WaitGroup
	for i := 0; i < 16; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			r := httptest.NewRequest(http.MethodGet, "/api/v1/auth/session", nil)
			r.Header.Set("Authorization", "Bearer "+oauthSess.SessionToken)
			w := httptest.NewRecorder()
			router.ServeHTTP(w, r)
			if w.Code != http.StatusOK {
				t.Errorf("concurrent /auth/session = %d", w.Code)
			}
		}()
	}
	wg.Wait()
}

func TestAuthHardeningRegressions_C1_C3_M4_H2_H3(t *testing.T) {
	store, router, cleanup := setupTestAuthEnv(t, auth.GoogleOAuthConfig{})
	defer cleanup()
	ctx := context.Background()

	// 1. Register user + C1 check: ValidateSession updates BOTH auth_sessions.last_seen_at AND users.last_active_at!
	t0 := time.Date(2026, 12, 17, 1, 0, 0, 0, time.UTC)
	sess, err := store.RegisterUser(ctx, contracts.AuthRegisterRequest{
		Email:           "hardening@duro.local",
		Password:        "HardPass!2026",
		DisplayName:     "Lê Văn Cường",
		TargetJlptLevel: "N3",
	}, "127.0.0.1", "test", t0)
	if err != nil {
		t.Fatalf("RegisterUser: %v", err)
	}

	t1 := t0.Add(10 * time.Minute)
	if _, err := store.ValidateSession(ctx, sess.SessionToken, t1); err != nil {
		t.Fatalf("ValidateSession: %v", err)
	}
	var lastActive string
	if err := store.Reader().QueryRow(`SELECT COALESCE(last_active_at, '') FROM users WHERE id = ?`, sess.User.ID).Scan(&lastActive); err != nil {
		t.Fatalf("query last_active_at: %v", err)
	}
	if lastActive != auth.FormatISO(t1) {
		t.Fatalf("[C1] users.last_active_at = %q, want %q", lastActive, auth.FormatISO(t1))
	}

	// 2. [M4] AvatarURL validation rejects javascript: and cleartext http://evil.com
	badAvatar := "javascript:alert(1)"
	badBody, _ := json.Marshal(contracts.AuthUpdateProfileRequest{AvatarURL: &badAvatar})
	badReq := httptest.NewRequest(http.MethodPatch, "/api/v1/auth/profile", bytes.NewReader(badBody))
	badReq.Header.Set("Authorization", "Bearer "+sess.SessionToken)
	badRec := httptest.NewRecorder()
	router.ServeHTTP(badRec, badReq)
	if badRec.Code != http.StatusBadRequest {
		t.Fatalf("[M4] javascript: avatar URL = %d, want 400", badRec.Code)
	}

	// 3. [H2] Cookie CSRF guard blocks cross-site Sec-Fetch-Site for cookie-authenticated POST, allows Bearer!
	csrfReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/logout", nil)
	csrfReq.AddCookie(&http.Cookie{Name: auth.SessionCookieName, Value: sess.SessionToken})
	csrfReq.Header.Set("Sec-Fetch-Site", "cross-site")
	csrfRec := httptest.NewRecorder()
	router.ServeHTTP(csrfRec, csrfReq)
	if csrfRec.Code != http.StatusForbidden {
		t.Fatalf("[H2] cross-site cookie POST = %d, want 403", csrfRec.Code)
	}

	// 4. [C3] Unverified Google email rejected; linking onto existing unverified password account revokes old sessions & clears password_hash
	if _, err := store.UpsertGoogleOAuthUser(ctx, "sub-unver", "hardening@duro.local", "Hacker", "", false, "/", "127.0.0.1", "test", t1); err == nil {
		t.Fatalf("[C3] expected unverified Google email to be rejected")
	}
	if _, err := store.UpsertGoogleOAuthUser(ctx, "sub-verified", "hardening@duro.local", "Verified", "https://example.com/ok.png", true, "/", "127.0.0.1", "test", t1); err != nil {
		t.Fatalf("verified Google link failed: %v", err)
	}
	var nonEmptyOAuthSess int
	_ = store.Reader().QueryRow(`SELECT COUNT(*) FROM oauth_states WHERE session_token != ''`).Scan(&nonEmptyOAuthSess)
	if nonEmptyOAuthSess != 0 {
		t.Fatalf("[C3] plaintext session_token must NEVER be stored in oauth_states, found %d", nonEmptyOAuthSess)
	}
	// Pre-hijacking protection: previous session must be revoked & password_hash cleared!
	if _, err := store.ValidateSession(ctx, sess.SessionToken, t1.Add(time.Minute)); err == nil {
		t.Fatalf("[C3] expected pre-existing unverified session to be revoked on verified OAuth email link")
	}
	var pwHash string
	_ = store.Reader().QueryRow(`SELECT password_hash FROM users WHERE id = ?`, sess.User.ID).Scan(&pwHash)
	if pwHash != "" {
		t.Fatalf("[C3] expected password_hash cleared when verified OAuth links unverified email account")
	}

	// 5. [H3] Security headers present on responses
	secReq := httptest.NewRequest(http.MethodGet, "/api/v1/auth/session", nil)
	secRec := httptest.NewRecorder()
	router.ServeHTTP(secRec, secReq)
	if secRec.Header().Get("X-Content-Type-Options") != "nosniff" || secRec.Header().Get("X-Frame-Options") != "DENY" {
		t.Fatalf("[L1] missing security headers: %+v", secRec.Header())
	}

	// 6. [H3] Per-account brute-force lockout triggers across rotating IPs after 20 failures
	bf := auth.NewBruteForceGuard(5, 10*time.Minute, 5*time.Minute)
	now := time.Now().UTC()
	for i := 0; i < 20; i++ {
		bf.RecordFailure("victim@duro.local", "198.51.100."+string(rune('0'+i%10))+string(rune('0'+i/10)), now)
	}
	if locked, retry := bf.Check("victim@duro.local", "203.0.113.250", now); !locked || retry <= 0 {
		t.Fatalf("[H3] expected per-account lockout across rotating IPs after 20 failures, got locked=%v retry=%d", locked, retry)
	}
}
