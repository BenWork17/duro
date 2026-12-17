package billing_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/admin"
	"github.com/BenWork17/duro/apps/api/internal/ai"
	"github.com/BenWork17/duro/apps/api/internal/auth"
	"github.com/BenWork17/duro/apps/api/internal/billing"
	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/BenWork17/duro/apps/api/internal/nlp"
	"github.com/BenWork17/duro/apps/api/internal/platform/httpx"
	"github.com/BenWork17/duro/apps/api/internal/platform/sqlitepool"
	durosync "github.com/BenWork17/duro/apps/api/internal/sync"
)

type mockGeminiStreamRT struct {
	hits atomic.Int32
}

func (m *mockGeminiStreamRT) RoundTrip(req *http.Request) (*http.Response, error) {
	m.hits.Add(1)
	sseBody := "data: {\"candidates\":[{\"content\":{\"role\":\"model\",\"parts\":[{\"text\":\"[勉強]{べんきょう} nghĩa là học tập.\"}]}}]}\n\n"
	return &http.Response{
		StatusCode: http.StatusOK,
		Header:     http.Header{"Content-Type": []string{"text/event-stream"}},
		Body:       io.NopCloser(strings.NewReader(sseBody)),
		Request:    req,
	}, nil
}

type billingTestRig struct {
	router        http.Handler
	billingStore  *billing.Store
	authStore     *auth.Store
	aiCache       *ai.CacheStore
	geminiRT      *mockGeminiStreamRT
	adminUser     contracts.AuthUser
	adminToken    string
	learnerUser   contracts.AuthUser
	learnerToken  string
	cleanup       func()
}

func setupBillingRig(t *testing.T, allowLocalOrigins bool, byokVerifier billing.ByokVerifyFunc) billingTestRig {
	t.Helper()
	t.Setenv("DURO_BILLING_DEFAULT_ENABLED", "false")
	t.Setenv("DURO_ADMIN_EMAIL", "")
	t.Setenv("DURO_ADMIN_PASSWORD", "")
	t.Setenv("DURO_DISABLE_DEV_ADMIN", "")

	dbPath := filepath.Join(t.TempDir(), "duro_billing_test.db")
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
	bootRes, err := auth.BootstrapAdmin(ctx, writer, "development", nil)
	if err != nil {
		t.Fatalf("BootstrapAdmin: %v", err)
	}

	billingStore, err := billing.NewStore(ctx, writer, reader)
	if err != nil {
		t.Fatalf("billing.NewStore: %v", err)
	}
	aiCache, err := ai.NewCacheStore(writer, reader)
	if err != nil {
		t.Fatalf("ai.NewCacheStore: %v", err)
	}

	silentLogger := slog.New(slog.NewTextHandler(io.Discard, nil))
	geminiRT := &mockGeminiStreamRT{}
	aiClients := ai.NewClientManager(ctx, "AIzaTestMockLiveKey123", silentLogger, ai.WithHTTPClient(&http.Client{Transport: geminiRT}))

	tok, err := nlp.GetTokenizer()
	if err != nil {
		t.Fatalf("GetTokenizer: %v", err)
	}

	authStore := auth.NewStore(writer, reader)
	authMW := auth.NewMiddleware(authStore, false)
	authHandler := auth.NewHandler(authStore, authMW, nil, auth.HandlerConfig{
		DemoAdminEnabled: bootRes.DemoAdminEnabled,
		DemoAdminEmail:   bootRes.DemoAdminEmail,
		Entitlements:     billingStore,
	}, silentLogger)

	billingHandler := billing.NewHandler(billingStore, authMW, billing.HandlerConfig{
		AllowLocalOrigins:      allowLocalOrigins,
		SensitiveRatePerMinute: 120,
		ByokVerifier:           byokVerifier,
	}, silentLogger)

	syncStore := durosync.NewStore(writer, reader)
	syncHandler := durosync.NewHandler(syncStore, authMW, durosync.HandlerConfig{
		RatePerMinute: 300,
		Billing:       billingStore,
	}, silentLogger)

	nlpHandler := nlp.NewHandler(tok, nil, nil, nil).SetAuthBilling(authMW, billingStore)
	aiHandler := ai.NewHandler(aiClients, aiCache, nil, tok, nil, silentLogger).
		SetAuthBilling(authMW, billingStore).
		SetByokClientFactory(func(c context.Context, key string) *ai.ClientManager {
			return ai.NewClientManager(c, key, silentLogger, ai.WithHTTPClient(&http.Client{Transport: geminiRT}))
		})

	adminStore := admin.NewStore(writer, reader)
	adminSvc := admin.NewService(adminStore)
	adminHandler := admin.NewHandler(adminSvc, authMW, admin.HandlerConfig{
		RatePerMinute: 300,
		Billing:       billingStore,
		AICache:       aiCache,
		AIBackendMode: string(aiClients.Mode()),
	}, silentLogger)

	// Stub public /dict handler to confirm ConfigVersionMiddleware is NOT attached on /dict
	dictStub := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "public, max-age=300")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"items":[]}`))
	})

	router := httpx.NewRouter(
		httpx.RouterConfig{
			AllowLocalOrigins:       true,
			ConfigVersionMiddleware: billing.AttachConfigVersionHeader(billingStore),
		},
		silentLogger,
		httpx.Handlers{
			Dict:         dictStub,
			NLP:          nlpHandler.Routes(),
			AI:           aiHandler.Routes(),
			Auth:         authHandler.Routes(),
			Entitlements: billingHandler.EntitlementsRoutes(),
			Billing:      billingHandler.BillingRoutes(),
			Sync:         syncHandler.Routes(),
			Admin:        adminHandler.Routes(),
		},
	)

	now := time.Now().UTC()
	adminSess, err := authStore.AuthenticatePassword(ctx, auth.DevDemoAdminEmail, auth.DevDemoAdminPassword, "127.0.0.1", "go-test", now)
	if err != nil {
		t.Fatalf("login admin: %v", err)
	}
	learnerSess, err := authStore.RegisterUser(ctx, contracts.AuthRegisterRequest{
		Email:           "free.learner@duro.local",
		Password:        "FreePass!2026",
		DisplayName:     "Nguyễn Minh Anh",
		TargetJlptLevel: "N4",
	}, "127.0.0.1", "go-test", now)
	if err != nil {
		t.Fatalf("register learner: %v", err)
	}

	return billingTestRig{
		router:       router,
		billingStore: billingStore,
		authStore:    authStore,
		aiCache:      aiCache,
		geminiRT:     geminiRT,
		adminUser:    adminSess.User,
		adminToken:   adminSess.SessionToken,
		learnerUser:  learnerSess.User,
		learnerToken: learnerSess.SessionToken,
		cleanup: func() {
			_ = reader.Close()
			_ = writer.Close()
		},
	}
}

func reqJSON(t *testing.T, router http.Handler, method, path, token string, body any, extraHeaders map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("encode json: %v", err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	for k, v := range extraHeaders {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	return rec
}

func TestResolveEntitlementsAllAccessVsBillingEnabled(t *testing.T) {
	now := time.Date(2026, 12, 17, 10, 0, 0, 0, time.UTC)
	cfg := billing.DefaultBillingSettings()
	usage := contracts.UsageSnapshot{AiCreditsToday: 2, AiCreditsMonth: 10}

	// 1. Kill-switch OFF (default Free All-Access Mode)
	cfg.BillingEnabled = false
	cfg.FreeModeGlobalAiDailyCap = 60

	guestAll := billing.ResolveEntitlements(cfg, 1, nil, usage, now)
	if !guestAll.AllAccessMode || guestAll.EffectiveTier != billing.TierUltra || guestAll.StoredTier != billing.TierGuest {
		t.Fatalf("guest all-access unexpected: %+v", guestAll)
	}
	if guestAll.Features[billing.FeatureCloudSync] {
		t.Fatalf("guest should not have cloudSync enabled even in all-access mode")
	}
	if !guestAll.Features[billing.FeatureByokAi] || !guestAll.Features[billing.FeatureAiAllScenarios] || guestAll.Limits.AiCreditsDaily != 60 || guestAll.Limits.MaxTranslateChars != 5000 {
		t.Fatalf("guest all-access features/limits unexpected: %+v %+v", guestAll.Features, guestAll.Limits)
	}

	freeUser := &contracts.AuthUser{ID: "u1", Role: "user", PlanTier: billing.TierFree, PlanStatus: billing.PlanStatusActive}
	freeAll := billing.ResolveEntitlements(cfg, 1, freeUser, usage, now)
	if !freeAll.AllAccessMode || freeAll.EffectiveTier != billing.TierUltra || freeAll.StoredTier != billing.TierFree || !freeAll.Features[billing.FeatureCloudSync] {
		t.Fatalf("logged-in free user in all-access mode unexpected: %+v", freeAll)
	}

	// 2. Kill-switch ON (Billing Enforced)
	cfg.BillingEnabled = true

	guestEnf := billing.ResolveEntitlements(cfg, 2, nil, usage, now)
	if guestEnf.AllAccessMode || guestEnf.EffectiveTier != billing.TierGuest || guestEnf.Features[billing.FeatureCloudSync] || guestEnf.Features[billing.FeatureByokAi] || guestEnf.Limits.MaxTranslateChars != 800 {
		t.Fatalf("guest billing-enforced unexpected: %+v", guestEnf)
	}

	freeEnf := billing.ResolveEntitlements(cfg, 2, freeUser, usage, now)
	if freeEnf.EffectiveTier != billing.TierFree || freeEnf.Features[billing.FeatureCloudSync] || freeEnf.Features[billing.FeatureAiAllScenarios] || freeEnf.Features[billing.FeatureByokAi] {
		t.Fatalf("free billing-enforced unexpected: %+v", freeEnf)
	}

	proActive := &contracts.AuthUser{
		ID:            "u2",
		Role:          "user",
		PlanTier:      billing.TierPro,
		PlanStatus:    billing.PlanStatusActive,
		PlanExpiresAt: auth.FormatISO(now.Add(10 * 24 * time.Hour)),
	}
	proEnf := billing.ResolveEntitlements(cfg, 2, proActive, usage, now)
	if proEnf.EffectiveTier != billing.TierPro || !proEnf.Features[billing.FeatureCloudSync] || !proEnf.Features[billing.FeatureAiAllScenarios] || proEnf.Features[billing.FeatureByokAi] {
		t.Fatalf("pro active unexpected: %+v", proEnf)
	}

	// Real-time Pro expiry degrades effectiveTier to "free" while preserving storedTier="pro"
	proExpired := &contracts.AuthUser{
		ID:            "u3",
		Role:          "user",
		PlanTier:      billing.TierPro,
		PlanStatus:    billing.PlanStatusActive,
		PlanExpiresAt: auth.FormatISO(now.Add(-1 * time.Minute)),
	}
	proExpEnf := billing.ResolveEntitlements(cfg, 2, proExpired, usage, now)
	if proExpEnf.StoredTier != billing.TierPro || proExpEnf.EffectiveTier != billing.TierFree || proExpEnf.Features[billing.FeatureCloudSync] {
		t.Fatalf("pro expired must degrade to free in real-time: %+v", proExpEnf)
	}

	// Ultra Lifetime
	ultraUser := &contracts.AuthUser{ID: "u4", Role: "user", PlanTier: billing.TierUltra, PlanStatus: billing.PlanStatusActive}
	ultraEnf := billing.ResolveEntitlements(cfg, 2, ultraUser, usage, now)
	if ultraEnf.EffectiveTier != billing.TierUltra || !ultraEnf.Features[billing.FeatureByokAi] || !ultraEnf.Features[billing.FeatureCloudSync] ||
		ultraEnf.Limits.AiCreditsDaily != cfg.Plans.Ultra.AiCreditsDaily || ultraEnf.Limits.MaxSrsCards != -1 {
		t.Fatalf("ultra lifetime unexpected: %+v", ultraEnf)
	}

	// Admin always gets Ultra regardless of stored planTier
	adminUser := &contracts.AuthUser{ID: "u5", Role: "admin", PlanTier: billing.TierFree, PlanStatus: billing.PlanStatusActive}
	adminEnf := billing.ResolveEntitlements(cfg, 2, adminUser, usage, now)
	if adminEnf.EffectiveTier != billing.TierUltra || !adminEnf.Features[billing.FeatureByokAi] || !adminEnf.Features[billing.FeatureCloudSync] {
		t.Fatalf("admin must always receive ultra entitlements: %+v", adminEnf)
	}
}

func TestAdminKillSwitchConfigVersionHeaderRegistrationAndAuditLogs(t *testing.T) {
	rig := setupBillingRig(t, true, nil)
	defer rig.cleanup()

	// 1. Verify X-Duro-Config-Version & X-Duro-Billing-Enabled headers on no-store routes, ABSENT on /dict
	entRec := reqJSON(t, rig.router, http.MethodGet, "/api/v1/entitlements/me", rig.learnerToken, nil, nil)
	if entRec.Code != http.StatusOK {
		t.Fatalf("GET /entitlements/me = %d: %s", entRec.Code, entRec.Body.String())
	}
	if entRec.Header().Get("X-Duro-Config-Version") != "1" || entRec.Header().Get("X-Duro-Billing-Enabled") != "false" {
		t.Fatalf("unexpected headers on /entitlements/me: ver=%q enabled=%q",
			entRec.Header().Get("X-Duro-Config-Version"), entRec.Header().Get("X-Duro-Billing-Enabled"))
	}

	dictRec := reqJSON(t, rig.router, http.MethodGet, "/api/v1/dict/search", "", nil, nil)
	if dictRec.Header().Get("X-Duro-Config-Version") != "" || dictRec.Header().Get("X-Duro-Billing-Enabled") != "" {
		t.Fatalf("/dict MUST NOT carry config-version headers (CDN cache safety), got ver=%q", dictRec.Header().Get("X-Duro-Config-Version"))
	}

	// /auth/session includes Entitlements
	sessRec := reqJSON(t, rig.router, http.MethodGet, "/api/v1/auth/session", rig.learnerToken, nil, nil)
	var sessResp contracts.AuthSessionStatusResponse
	_ = json.Unmarshal(sessRec.Body.Bytes(), &sessResp)
	if sessResp.Entitlements == nil || !sessResp.Entitlements.AllAccessMode || sessResp.Entitlements.EffectiveTier != "ultra" {
		t.Fatalf("expected all-access entitlements on /auth/session, got %+v", sessResp.Entitlements)
	}

	// 2. Admin toggles billingEnabled = true -> configVersion bumps to 2 & billing.toggle_enabled audit logged
	enableTrue := true
	patchRec := reqJSON(t, rig.router, http.MethodPatch, "/api/v1/admin/settings/billing", rig.adminToken, contracts.AdminUpdateBillingSettingsRequest{
		BillingEnabled: &enableTrue,
		ReasonVi:       "Kích hoạt thu phí chính thức",
	}, nil)
	if patchRec.Code != http.StatusOK {
		t.Fatalf("PATCH /admin/settings/billing = %d: %s", patchRec.Code, patchRec.Body.String())
	}
	var patchResp contracts.AdminBillingSettingsResponse
	_ = json.Unmarshal(patchRec.Body.Bytes(), &patchResp)
	if patchResp.ConfigVersion != 2 || !patchResp.Settings.BillingEnabled {
		t.Fatalf("expected v2 billingEnabled=true, got %+v", patchResp)
	}

	// Subsequent /entitlements/me reflects v2 immediately
	entRec2 := reqJSON(t, rig.router, http.MethodGet, "/api/v1/entitlements/me", rig.learnerToken, nil, nil)
	if entRec2.Header().Get("X-Duro-Config-Version") != "2" || entRec2.Header().Get("X-Duro-Billing-Enabled") != "true" {
		t.Fatalf("expected updated headers v2/true, got %q/%q",
			entRec2.Header().Get("X-Duro-Config-Version"), entRec2.Header().Get("X-Duro-Billing-Enabled"))
	}
	var ent2 contracts.EffectiveEntitlements
	_ = json.Unmarshal(entRec2.Body.Bytes(), &ent2)
	if ent2.EffectiveTier != "free" || ent2.AllAccessMode {
		t.Fatalf("free learner should now be on free tier, got %+v", ent2)
	}

	// 3. Admin disables registration -> POST /api/v1/auth/register returns 403 AUTH_REGISTRATION_DISABLED
	regFalse := false
	regPatch := reqJSON(t, rig.router, http.MethodPatch, "/api/v1/admin/settings/billing", rig.adminToken, contracts.AdminUpdateBillingSettingsRequest{
		RegistrationEnabled: &regFalse,
		ReasonVi:            "Tạm đóng đăng ký bảo trì",
	}, nil)
	if regPatch.Code != http.StatusOK {
		t.Fatalf("disable registration failed: %d %s", regPatch.Code, regPatch.Body.String())
	}
	regTry := reqJSON(t, rig.router, http.MethodPost, "/api/v1/auth/register", "", contracts.AuthRegisterRequest{
		Email:       "blocked@duro.local",
		Password:    "ValidPass!2026",
		DisplayName: "Người Dùng Mới",
	}, nil)
	var prob contracts.ProblemDetail
	_ = json.Unmarshal(regTry.Body.Bytes(), &prob)
	if regTry.Code != http.StatusForbidden || prob.Code != "AUTH_REGISTRATION_DISABLED" {
		t.Fatalf("expected 403 AUTH_REGISTRATION_DISABLED, got %d (%q)", regTry.Code, prob.Code)
	}

	// 4. Verify audit logs recorded billing.toggle_enabled and system.config_update
	audToggle := reqJSON(t, rig.router, http.MethodGet, "/api/v1/admin/audit-logs?action=billing.toggle_enabled", rig.adminToken, nil, nil)
	var audResp contracts.AdminAuditLogListResponse
	_ = json.Unmarshal(audToggle.Body.Bytes(), &audResp)
	if audResp.Total != 1 {
		t.Fatalf("expected 1 billing.toggle_enabled audit log, got %d", audResp.Total)
	}
	audSys := reqJSON(t, rig.router, http.MethodGet, "/api/v1/admin/audit-logs?action=system.config_update", rig.adminToken, nil, nil)
	_ = json.Unmarshal(audSys.Body.Bytes(), &audResp)
	if audResp.Total != 1 {
		t.Fatalf("expected 1 system.config_update audit log, got %d", audResp.Total)
	}
}

func TestRedeemCodesAndByokVerify(t *testing.T) {
	verifierCalled := false
	rig := setupBillingRig(t, false, func(_ context.Context, rawKey string) (bool, string, string) {
		verifierCalled = true
		if strings.HasPrefix(rawKey, "AIzaValid") {
			return true, "gemini_developer_api", "Hợp lệ"
		}
		return false, "gemini_developer_api", "Key sai"
	})
	defer rig.cleanup()

	// Enable billing
	on := true
	reqJSON(t, rig.router, http.MethodPatch, "/api/v1/admin/settings/billing", rig.adminToken, contracts.AdminUpdateBillingSettingsRequest{
		BillingEnabled: &on,
	}, nil)

	// 1. Admin creates Pro 30d code, Ultra code, and a code to revoke
	cPro := reqJSON(t, rig.router, http.MethodPost, "/api/v1/admin/billing/codes", rig.adminToken, contracts.AdminCreateRedeemCodeRequest{
		Code:         "DURO-PRO-30D",
		PlanTier:     "pro",
		DurationDays: 30,
		MaxUses:      5,
		NoteVi:       "Mã khuyến mãi 30 ngày",
	}, nil)
	if cPro.Code != http.StatusCreated {
		t.Fatalf("create Pro code = %d: %s", cPro.Code, cPro.Body.String())
	}

	cUltra := reqJSON(t, rig.router, http.MethodPost, "/api/v1/admin/billing/codes", rig.adminToken, contracts.AdminCreateRedeemCodeRequest{
		Code:     "DURO-ULTRA-VIP",
		PlanTier: "ultra",
		MaxUses:  2,
		NoteVi:   "Mã Ultra Vĩnh viễn",
	}, nil)
	if cUltra.Code != http.StatusCreated {
		t.Fatalf("create Ultra code = %d: %s", cUltra.Code, cUltra.Body.String())
	}

	cRev := reqJSON(t, rig.router, http.MethodPost, "/api/v1/admin/billing/codes", rig.adminToken, contracts.AdminCreateRedeemCodeRequest{
		Code:         "DURO-REVOKED",
		PlanTier:     "pro",
		DurationDays: 7,
		MaxUses:      1,
	}, nil)
	if cRev.Code != http.StatusCreated {
		t.Fatalf("create revoke code = %d", cRev.Code)
	}
	if del := reqJSON(t, rig.router, http.MethodDelete, "/api/v1/admin/billing/codes/DURO-REVOKED", rig.adminToken, nil, nil); del.Code != http.StatusOK {
		t.Fatalf("revoke code = %d: %s", del.Code, del.Body.String())
	}

	// Revoked code rejected
	tryRev := reqJSON(t, rig.router, http.MethodPost, "/api/v1/billing/redeem", rig.learnerToken, contracts.RedeemCodeRequest{Code: "DURO-REVOKED"}, nil)
	if tryRev.Code != http.StatusGone {
		t.Fatalf("revoked code = %d, want 410: %s", tryRev.Code, tryRev.Body.String())
	}

	// Free user redeems Pro 30d code -> succeeds
	redPro := reqJSON(t, rig.router, http.MethodPost, "/api/v1/billing/redeem", rig.learnerToken, contracts.RedeemCodeRequest{Code: "duro-pro-30d"}, nil)
	if redPro.Code != http.StatusOK {
		t.Fatalf("redeem Pro code = %d: %s", redPro.Code, redPro.Body.String())
	}
	var redResp contracts.RedeemCodeResponse
	_ = json.Unmarshal(redPro.Body.Bytes(), &redResp)
	if redResp.User.PlanTier != "pro" || redResp.User.PlanExpiresAt == "" || redResp.Entitlements.EffectiveTier != "pro" {
		t.Fatalf("unexpected Pro redeem response: %+v", redResp)
	}

	// Same user redeeming same Pro code again -> 409 BILLING_CODE_ALREADY_USED
	redDup := reqJSON(t, rig.router, http.MethodPost, "/api/v1/billing/redeem", rig.learnerToken, contracts.RedeemCodeRequest{Code: "DURO-PRO-30D"}, nil)
	var prob contracts.ProblemDetail
	_ = json.Unmarshal(redDup.Body.Bytes(), &prob)
	if redDup.Code != http.StatusConflict || prob.Code != "BILLING_CODE_ALREADY_USED" {
		t.Fatalf("duplicate redeem = (%d, %q), want (409, BILLING_CODE_ALREADY_USED)", redDup.Code, prob.Code)
	}

	// Pro user cannot use BYOK verify -> 402 BILLING_BYOK_REQUIRED (over HTTPS)
	byokPro := reqJSON(t, rig.router, http.MethodPost, "/api/v1/billing/byok/verify", rig.learnerToken, contracts.ByokVerifyRequest{ApiKey: "AIzaValidKey123"}, map[string]string{"X-Forwarded-Proto": "https"})
	if byokPro.Code != http.StatusPaymentRequired {
		t.Fatalf("Pro BYOK verify = %d, want 402: %s", byokPro.Code, byokPro.Body.String())
	}

	// Upgrade to Ultra via redeem code -> lifetime (planExpiresAt == "")
	redUltra := reqJSON(t, rig.router, http.MethodPost, "/api/v1/billing/redeem", rig.learnerToken, contracts.RedeemCodeRequest{Code: "DURO-ULTRA-VIP"}, nil)
	if redUltra.Code != http.StatusOK {
		t.Fatalf("redeem Ultra = %d: %s", redUltra.Code, redUltra.Body.String())
	}
	var redUltraResp contracts.RedeemCodeResponse
	_ = json.Unmarshal(redUltra.Body.Bytes(), &redUltraResp)
	if redUltraResp.User.PlanTier != "ultra" || redUltraResp.User.PlanExpiresAt != "" || !redUltraResp.Entitlements.Features[billing.FeatureByokAi] {
		t.Fatalf("unexpected Ultra redeem response: %+v", redUltraResp)
	}

	// Ultra user cannot downgrade via another Pro code -> 409 BILLING_ALREADY_ULTRA
	reqJSON(t, rig.router, http.MethodPost, "/api/v1/admin/billing/codes", rig.adminToken, contracts.AdminCreateRedeemCodeRequest{
		Code: "DURO-PRO-OTHER", PlanTier: "pro", DurationDays: 10, MaxUses: 5,
	}, nil)
	redDown := reqJSON(t, rig.router, http.MethodPost, "/api/v1/billing/redeem", rig.learnerToken, contracts.RedeemCodeRequest{Code: "DURO-PRO-OTHER"}, nil)
	_ = json.Unmarshal(redDown.Body.Bytes(), &prob)
	if redDown.Code != http.StatusConflict || prob.Code != "BILLING_ALREADY_ULTRA" {
		t.Fatalf("Ultra redeeming Pro code = (%d, %q), want (409, BILLING_ALREADY_ULTRA)", redDown.Code, prob.Code)
	}

	// BYOK verify in production mode (AllowLocalOrigins=false) rejects plain HTTP
	byokHTTP := reqJSON(t, rig.router, http.MethodPost, "/api/v1/billing/byok/verify", rig.learnerToken, contracts.ByokVerifyRequest{ApiKey: "AIzaValidTestKey123456"}, nil)
	if byokHTTP.Code != http.StatusBadRequest {
		t.Fatalf("BYOK verify over non-HTTPS in prod = %d, want 400", byokHTTP.Code)
	}

	// Short key format rejected with 400 BYOK_INVALID_KEY_FORMAT
	byokShort := reqJSON(t, rig.router, http.MethodPost, "/api/v1/billing/byok/verify", rig.learnerToken, contracts.ByokVerifyRequest{ApiKey: "short"}, map[string]string{"X-Forwarded-Proto": "https"})
	if byokShort.Code != http.StatusBadRequest {
		t.Fatalf("short BYOK key = %d, want 400", byokShort.Code)
	}

	// BYOK verify over HTTPS succeeds for Ultra user
	byokOK := reqJSON(t, rig.router, http.MethodPost, "/api/v1/billing/byok/verify", rig.learnerToken, contracts.ByokVerifyRequest{ApiKey: "AIzaValidTestKey123456"}, map[string]string{"X-Forwarded-Proto": "https"})
	if byokOK.Code != http.StatusOK || !verifierCalled {
		t.Fatalf("Ultra BYOK verify = %d (called=%v): %s", byokOK.Code, verifierCalled, byokOK.Body.String())
	}
}

func TestBillingEnforcementAcrossSyncNLPAndAIAndConcurrentRace(t *testing.T) {
	rig := setupBillingRig(t, true, nil)
	defer rig.cleanup()

	// 1. While billingEnabled=false: Free user CAN sync push AND tokenize 900 chars!
	syncBody := contracts.SyncRequest{SinceSeq: 0, Changes: contracts.SyncPayload{}}
	if rec := reqJSON(t, rig.router, http.MethodPost, "/api/v1/sync", rig.learnerToken, syncBody, nil); rec.Code != http.StatusOK {
		t.Fatalf("Free sync while billingEnabled=false = %d: %s", rec.Code, rec.Body.String())
	}
	longJP := strings.Repeat("日本語を勉強します。", 90) // 900 runes > 800 Free cap
	if rec := reqJSON(t, rig.router, http.MethodPost, "/api/v1/nlp/tokenize", rig.learnerToken, contracts.TokenizeRequest{Text: longJP}, nil); rec.Code != http.StatusOK {
		t.Fatalf("Free 900-char tokenize while billingEnabled=false = %d: %s", rec.Code, rec.Body.String())
	}

	// 2. Enable billing + set Free daily AI cap = 2 for clean quota verification
	snap := rig.billingStore.Snapshot()
	plans := snap.Settings.Plans
	plans.Free.AiCreditsDaily = 2
	on := true
	if rec := reqJSON(t, rig.router, http.MethodPatch, "/api/v1/admin/settings/billing", rig.adminToken, contracts.AdminUpdateBillingSettingsRequest{
		BillingEnabled: &on,
		Plans:          &plans,
	}, nil); rec.Code != http.StatusOK {
		t.Fatalf("enable billing = %d: %s", rec.Code, rec.Body.String())
	}

	// Free user POST /sync -> 402 BILLING_CLOUD_SYNC_REQUIRED, while GET /sync/pull -> 200 OK!
	syncBlocked := reqJSON(t, rig.router, http.MethodPost, "/api/v1/sync", rig.learnerToken, syncBody, nil)
	var prob contracts.ProblemDetail
	_ = json.Unmarshal(syncBlocked.Body.Bytes(), &prob)
	if syncBlocked.Code != http.StatusPaymentRequired || prob.Code != "BILLING_CLOUD_SYNC_REQUIRED" {
		t.Fatalf("Free POST /sync = (%d, %q), want (402, BILLING_CLOUD_SYNC_REQUIRED)", syncBlocked.Code, prob.Code)
	}
	if pullOK := reqJSON(t, rig.router, http.MethodGet, "/api/v1/sync/pull?sinceSeq=0", rig.learnerToken, nil, nil); pullOK.Code != http.StatusOK {
		t.Fatalf("Free GET /sync/pull MUST always remain allowed, got %d", pullOK.Code)
	}

	// Free user >800 char tokenize -> 402 BILLING_TRANSLATE_LIMIT_EXCEEDED; <=800 -> 200 OK
	tokBlocked := reqJSON(t, rig.router, http.MethodPost, "/api/v1/nlp/tokenize", rig.learnerToken, contracts.TokenizeRequest{Text: longJP}, nil)
	_ = json.Unmarshal(tokBlocked.Body.Bytes(), &prob)
	if tokBlocked.Code != http.StatusPaymentRequired || prob.Code != "BILLING_TRANSLATE_LIMIT_EXCEEDED" {
		t.Fatalf("Free 900-char tokenize = (%d, %q), want (402, BILLING_TRANSLATE_LIMIT_EXCEEDED)", tokBlocked.Code, prob.Code)
	}
	if tokShort := reqJSON(t, rig.router, http.MethodPost, "/api/v1/nlp/tokenize", rig.learnerToken, contracts.TokenizeRequest{Text: "日本語を勉強します。"}, nil); tokShort.Code != http.StatusOK {
		t.Fatalf("Free short tokenize = %d", tokShort.Code)
	}

	// Free user Pro roleplay scenario -> 402 BILLING_PRO_SCENARIO_REQUIRED
	proChat := reqJSON(t, rig.router, http.MethodPost, "/api/v1/ai/chat", rig.learnerToken, contracts.AIChatRequest{
		Mode:          "roleplay",
		ScenarioID:    "job_interview_n2",
		UserJlptLevel: "N2",
		UserMessage:   "よろしくお願いします。",
	}, nil)
	_ = json.Unmarshal(proChat.Body.Bytes(), &prob)
	if proChat.Code != http.StatusPaymentRequired || prob.Code != "BILLING_PRO_SCENARIO_REQUIRED" {
		t.Fatalf("Free Pro scenario = (%d, %q), want (402, BILLING_PRO_SCENARIO_REQUIRED)", proChat.Code, prob.Code)
	}

	// Free user AI credits (cap = 2) + Cache Hit = 0 credits + X-Duro-AI-Remaining header
	ex1Req := contracts.AIExplainRequest{Mode: "micro_tutor", TargetType: "vocab", TargetText: "勉強", UserJlptLevel: "N4"}
	ai1 := reqJSON(t, rig.router, http.MethodPost, "/api/v1/ai/explain", rig.learnerToken, ex1Req, nil)
	if ai1.Code != http.StatusOK || ai1.Header().Get("X-Cache-Hit") != "false" || ai1.Header().Get("X-Duro-AI-Remaining") != "1" {
		t.Fatalf("AI call 1 unexpected: code=%d cache=%q rem=%q", ai1.Code, ai1.Header().Get("X-Cache-Hit"), ai1.Header().Get("X-Duro-AI-Remaining"))
	}

	// Identical call -> Cache Hit, consumes 0 credits, remaining stays 1!
	ai2 := reqJSON(t, rig.router, http.MethodPost, "/api/v1/ai/explain", rig.learnerToken, ex1Req, nil)
	if ai2.Code != http.StatusOK || ai2.Header().Get("X-Cache-Hit") != "true" || ai2.Header().Get("X-Duro-AI-Remaining") != "1" {
		t.Fatalf("AI cache hit unexpected: code=%d cache=%q rem=%q", ai2.Code, ai2.Header().Get("X-Cache-Hit"), ai2.Header().Get("X-Duro-AI-Remaining"))
	}
	if rig.geminiRT.hits.Load() != 1 {
		t.Fatalf("expected upstream Gemini hit count=1 after cache hit, got %d", rig.geminiRT.hits.Load())
	}

	// Second distinct call -> consumes 2nd credit, remaining=0
	ex2Req := contracts.AIExplainRequest{Mode: "micro_tutor", TargetType: "vocab", TargetText: "相談", UserJlptLevel: "N4"}
	ai3 := reqJSON(t, rig.router, http.MethodPost, "/api/v1/ai/explain", rig.learnerToken, ex2Req, nil)
	if ai3.Code != http.StatusOK || ai3.Header().Get("X-Duro-AI-Remaining") != "0" {
		t.Fatalf("AI call 3 unexpected: code=%d rem=%q", ai3.Code, ai3.Header().Get("X-Duro-AI-Remaining"))
	}

	// Third distinct call -> 402 BILLING_AI_QUOTA_EXCEEDED
	ex3Req := contracts.AIExplainRequest{Mode: "micro_tutor", TargetType: "vocab", TargetText: "諦める", UserJlptLevel: "N3"}
	ai4 := reqJSON(t, rig.router, http.MethodPost, "/api/v1/ai/explain", rig.learnerToken, ex3Req, nil)
	_ = json.Unmarshal(ai4.Body.Bytes(), &prob)
	if ai4.Code != http.StatusPaymentRequired || prob.Code != "BILLING_AI_QUOTA_EXCEEDED" {
		t.Fatalf("AI call 4 over quota = (%d, %q), want (402, BILLING_AI_QUOTA_EXCEEDED)", ai4.Code, prob.Code)
	}

	// Admin upgrades learner to Ultra -> BYOK skips credit deduction & skips shared cache!
	if up := reqJSON(t, rig.router, http.MethodPatch, "/api/v1/admin/users/"+rig.learnerUser.ID+"/plan", rig.adminToken, contracts.AdminUpdateUserPlanRequest{
		PlanTier: "ultra", PlanStatus: "active", Note: "Cấp Ultra kiểm thử",
	}, nil); up.Code != http.StatusOK {
		t.Fatalf("admin grant Ultra = %d: %s", up.Code, up.Body.String())
	}
	cacheBeforeByok, _ := rig.aiCache.CacheCount(context.Background())
	byokAI := reqJSON(t, rig.router, http.MethodPost, "/api/v1/ai/explain", rig.learnerToken, ex3Req, map[string]string{
		"X-Duro-Byok-Key": "AIzaUserPersonalKey999",
	})
	if byokAI.Code != http.StatusOK || byokAI.Header().Get("X-Duro-AI-Remaining") != "-1" {
		t.Fatalf("Ultra BYOK AI = code=%d rem=%q", byokAI.Code, byokAI.Header().Get("X-Duro-AI-Remaining"))
	}
	cacheAfterByok, _ := rig.aiCache.CacheCount(context.Background())
	if cacheAfterByok != cacheBeforeByok {
		t.Fatalf("BYOK call must NOT write into shared ai_explanation_cache (before=%d after=%d)", cacheBeforeByok, cacheAfterByok)
	}

	// 3. Concurrent race test: 16 goroutines consuming AI credits (daily limit = 5) + concurrent Snapshot & UpdateSettings
	guestUser := &contracts.AuthUser{ID: "usr_race_subject", Role: "user", PlanTier: "free", PlanStatus: "active"}
	raceEnt := contracts.EffectiveEntitlements{
		BillingEnabled: true,
		Limits:         contracts.PlanLimits{AiCreditsDaily: 5, AiCreditsMonthly: -1},
	}
	var allowedCount atomic.Int32
	var deniedCount atomic.Int32
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i := 0; i < 16; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			<-start
			r := httptest.NewRequest(http.MethodPost, "/api/v1/ai/explain", nil)
			r.RemoteAddr = "203.0.113." + strconv.Itoa(10+idx) + ":12345"
			ok, _, _, err := rig.billingStore.ConsumeAICredit(context.Background(), r, guestUser, raceEnt, time.Now().UTC())
			if err != nil {
				t.Errorf("ConsumeAICredit error: %v", err)
				return
			}
			if ok {
				allowedCount.Add(1)
			} else {
				deniedCount.Add(1)
			}
		}(i)
	}
	wg.Add(2)
	go func() {
		defer wg.Done()
		<-start
		for i := 0; i < 20; i++ {
			_ = rig.billingStore.Snapshot()
		}
	}()
	go func() {
		defer wg.Done()
		<-start
		msg := "Thông báo hệ thống"
		_, _ = rig.billingStore.UpdateSettings(context.Background(), rig.adminUser, contracts.AdminUpdateBillingSettingsRequest{
			GlobalAnnouncementTextVi: &msg,
		}, "127.0.0.1", time.Now().UTC())
	}()
	close(start)
	wg.Wait()

	if allowedCount.Load() != 5 || deniedCount.Load() != 11 {
		t.Fatalf("concurrent ConsumeAICredit race: allowed=%d (want 5), denied=%d (want 11)", allowedCount.Load(), deniedCount.Load())
	}
}
