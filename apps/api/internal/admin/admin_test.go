package admin_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/admin"
	"github.com/BenWork17/duro/apps/api/internal/auth"
	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/BenWork17/duro/apps/api/internal/platform/httpx"
	"github.com/BenWork17/duro/apps/api/internal/platform/sqlitepool"
	durosync "github.com/BenWork17/duro/apps/api/internal/sync"
)

type adminTestRig struct {
	router       http.Handler
	adminSvc     *admin.Service
	adminUser    contracts.AuthUser
	adminToken   string
	learnerUser  contracts.AuthUser
	learnerToken string
	cleanup      func()
}

func setupAdminRig(t *testing.T) adminTestRig {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "duro_admin_test.db")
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

	t.Setenv("DURO_ADMIN_EMAIL", "")
	t.Setenv("DURO_ADMIN_PASSWORD", "")
	t.Setenv("DURO_DISABLE_DEV_ADMIN", "")

	bootRes, err := auth.BootstrapAdmin(ctx, writer, "development", nil)
	if err != nil {
		t.Fatalf("BootstrapAdmin: %v", err)
	}

	authStore := auth.NewStore(writer, reader)
	authMW := auth.NewMiddleware(authStore, false)
	authHandler := auth.NewHandler(authStore, authMW, nil, auth.HandlerConfig{
		DemoAdminEnabled: bootRes.DemoAdminEnabled,
		DemoAdminEmail:   bootRes.DemoAdminEmail,
	}, nil)

	syncStore := durosync.NewStore(writer, reader)
	syncHandler := durosync.NewHandler(syncStore, authMW, durosync.HandlerConfig{}, nil)

	adminStore := admin.NewStore(writer, reader)
	adminSvc := admin.NewService(adminStore)
	adminHandler := admin.NewHandler(adminSvc, authMW, admin.HandlerConfig{}, nil)

	router := httpx.NewRouter(
		httpx.RouterConfig{AllowLocalOrigins: true},
		nil,
		httpx.Handlers{
			Auth:  authHandler.Routes(),
			Sync:  syncHandler.Routes(),
			Admin: adminHandler.Routes(),
		},
	)

	now := time.Now().UTC()
	adminSess, err := authStore.AuthenticatePassword(ctx, auth.DevDemoAdminEmail, auth.DevDemoAdminPassword, "127.0.0.1", "go-test", now)
	if err != nil {
		t.Fatalf("login bootstrap admin: %v", err)
	}
	learnerSess, err := authStore.RegisterUser(ctx, contracts.AuthRegisterRequest{
		Email:           "learner1@duro.local",
		Password:        "LearnerPass!2026",
		DisplayName:     "Lê Thu Hà",
		TargetJlptLevel: "N3",
	}, "127.0.0.1", "go-test", now)
	if err != nil {
		t.Fatalf("register learner: %v", err)
	}

	// Sync 1 notebook + 1 card for learner1 to test AdminUserDetail inspection
	nbRaw, _ := json.Marshal(map[string]any{
		"id":        "nb-grammar-n3",
		"name":      "Ngữ pháp N3 trọng tâm",
		"colorTag":  "honey",
		"updatedAt": auth.FormatISO(now),
	})
	cardRaw, _ := json.Marshal(map[string]any{
		"id":           "card-n3-1",
		"targetType":   "grammar",
		"targetId":     "g-okagede",
		"headword":     "〜おかげで",
		"reading":      "おかげで",
		"meaningVi":    "nhờ có...",
		"jlptLevel":    "N3",
		"folderIds":    []string{"nb-grammar-n3"},
		"state":        2,
		"stability":    25.0,
		"reps":         4,
		"dueAt":        auth.FormatISO(now.Add(10 * 24 * time.Hour)),
		"lastReviewAt": auth.FormatISO(now.Add(-1 * time.Hour)),
		"updatedAt":    auth.FormatISO(now),
	})
	if _, err := syncStore.Sync(ctx, learnerSess.User.ID, contracts.SyncRequest{
		SinceSeq: 0,
		Changes: contracts.SyncPayload{
			Notebooks: []json.RawMessage{nbRaw},
			SrsCards:  []json.RawMessage{cardRaw},
		},
	}, now); err != nil {
		t.Fatalf("seed learner sync: %v", err)
	}

	return adminTestRig{
		router:       router,
		adminSvc:     adminSvc,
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

func doJSONReq(t *testing.T, router http.Handler, method, path, token string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("encode request json: %v", err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	return rec
}

func TestAdminRBACGuardsCRUDDetailAndAuditTrail(t *testing.T) {
	rig := setupAdminRig(t)
	defer rig.cleanup()

	// 1. RBAC: Guest -> 401 AUTH_REQUIRED, Standard Learner -> 403 ADMIN_FORBIDDEN
	if rec := doJSONReq(t, rig.router, http.MethodGet, "/api/v1/admin/overview", "", nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("Guest /admin/overview = %d, want 401", rec.Code)
	}
	learnerTry := doJSONReq(t, rig.router, http.MethodGet, "/api/v1/admin/overview", rig.learnerToken, nil)
	if learnerTry.Code != http.StatusForbidden {
		t.Fatalf("Learner /admin/overview = %d, want 403", learnerTry.Code)
	}
	var forbidProb contracts.ProblemDetail
	_ = json.Unmarshal(learnerTry.Body.Bytes(), &forbidProb)
	if forbidProb.Code != "ADMIN_FORBIDDEN" {
		t.Fatalf("Learner ProblemDetail.Code = %q, want ADMIN_FORBIDDEN", forbidProb.Code)
	}

	// 2. Admin Overview & User Detail inspection (5-color FSRS + notebook cardCount)
	ovRec := doJSONReq(t, rig.router, http.MethodGet, "/api/v1/admin/overview", rig.adminToken, nil)
	if ovRec.Code != http.StatusOK {
		t.Fatalf("Admin /admin/overview = %d: %s", ovRec.Code, ovRec.Body.String())
	}
	var ov contracts.AdminOverview
	_ = json.Unmarshal(ovRec.Body.Bytes(), &ov)
	if ov.TotalUsers != 2 || ov.AdminUsersCount != 1 || ov.LearnerUsersCount != 1 || ov.TotalSyncedSrsCards != 1 {
		t.Fatalf("unexpected AdminOverview: %+v", ov)
	}

	detRec := doJSONReq(t, rig.router, http.MethodGet, "/api/v1/admin/users/"+rig.learnerUser.ID, rig.adminToken, nil)
	if detRec.Code != http.StatusOK {
		t.Fatalf("GET /admin/users/{id} = %d: %s", detRec.Code, detRec.Body.String())
	}
	var detail contracts.AdminUserDetail
	_ = json.Unmarshal(detRec.Body.Bytes(), &detail)
	if detail.MasteryCounts.Mastered != 1 || len(detail.Notebooks) != 1 || detail.Notebooks[0].CardCount != 1 {
		t.Fatalf("unexpected AdminUserDetail: %+v", detail)
	}

	// 3. Immutable Self-Protection Guards (409)
	selfLock := doJSONReq(t, rig.router, http.MethodPatch, "/api/v1/admin/users/"+rig.adminUser.ID+"/status", rig.adminToken, contracts.AdminUpdateStatusRequest{
		Status:   "suspended",
		ReasonVi: "Thử tự khóa",
	})
	if selfLock.Code != http.StatusConflict {
		t.Fatalf("self-lock = %d, want 409", selfLock.Code)
	}
	var p1 contracts.ProblemDetail
	_ = json.Unmarshal(selfLock.Body.Bytes(), &p1)
	if p1.Code != "ADMIN_SELF_LOCK_FORBIDDEN" {
		t.Fatalf("self-lock code = %q, want ADMIN_SELF_LOCK_FORBIDDEN", p1.Code)
	}

	selfDemote := doJSONReq(t, rig.router, http.MethodPatch, "/api/v1/admin/users/"+rig.adminUser.ID+"/role", rig.adminToken, contracts.AdminUpdateRoleRequest{
		Role: "user",
	})
	_ = json.Unmarshal(selfDemote.Body.Bytes(), &p1)
	if selfDemote.Code != http.StatusConflict || p1.Code != "ADMIN_SELF_DEMOTE_FORBIDDEN" {
		t.Fatalf("self-demote = (%d, %q), want (409, ADMIN_SELF_DEMOTE_FORBIDDEN)", selfDemote.Code, p1.Code)
	}

	selfDel := doJSONReq(t, rig.router, http.MethodDelete, "/api/v1/admin/users/"+rig.adminUser.ID+"?reasonVi=tu-xoa", rig.adminToken, nil)
	_ = json.Unmarshal(selfDel.Body.Bytes(), &p1)
	if selfDel.Code != http.StatusConflict || p1.Code != "ADMIN_SELF_DELETE_FORBIDDEN" {
		t.Fatalf("self-delete = (%d, %q), want (409, ADMIN_SELF_DELETE_FORBIDDEN)", selfDel.Code, p1.Code)
	}

	// Direct service check for ADMIN_LAST_ADMIN_PROTECTED when a hypothetical system/other actor targets the sole active admin
	_, lastAdmErr := rig.adminSvc.UpdateRole(
		context.Background(),
		contracts.AuthUser{ID: "usr_external_system", DisplayName: "System", Email: "sys@duro.local"},
		rig.adminUser.ID,
		contracts.AdminUpdateRoleRequest{Role: "user"},
		"127.0.0.1",
		time.Now().UTC(),
	)
	if lastAdmErr != admin.ErrLastAdminProtected {
		t.Fatalf("expected ErrLastAdminProtected, got %v", lastAdmErr)
	}

	// 4. Create new user -> Search -> Promote/Demote -> Suspend (verifying session revocation & 403 login) -> Reactivate -> Reset Password -> Delete
	createRec := doJSONReq(t, rig.router, http.MethodPost, "/api/v1/admin/users", rig.adminToken, contracts.AdminCreateUserRequest{
		Email:           "learner2@duro.test",
		DisplayName:     "Phạm Quốc Bảo",
		Password:        "InitialPass!2026",
		Role:            "user",
		TargetJlptLevel: "N2",
	})
	if createRec.Code != http.StatusCreated {
		t.Fatalf("POST /admin/users = %d: %s", createRec.Code, createRec.Body.String())
	}
	var createdUser contracts.AdminUserListItem
	_ = json.Unmarshal(createRec.Body.Bytes(), &createdUser)

	// Filter GET /admin/users?q=learner2&jlpt=N2
	listRec := doJSONReq(t, rig.router, http.MethodGet, "/api/v1/admin/users?q=learner2&jlpt=N2", rig.adminToken, nil)
	var listResp contracts.AdminUserListResponse
	_ = json.Unmarshal(listRec.Body.Bytes(), &listResp)
	if listResp.Total != 1 || listResp.Items[0].ID != createdUser.ID {
		t.Fatalf("filtered /admin/users unexpected: %+v", listResp)
	}

	// Log in as learner2 before suspension
	l2Login := doJSONReq(t, rig.router, http.MethodPost, "/api/v1/auth/login", "", contracts.AuthLoginRequest{
		Email:    "learner2@duro.test",
		Password: "InitialPass!2026",
	})
	if l2Login.Code != http.StatusOK {
		t.Fatalf("learner2 login = %d", l2Login.Code)
	}
	var l2Sess contracts.AuthSessionResponse
	_ = json.Unmarshal(l2Login.Body.Bytes(), &l2Sess)

	// Role change: user -> admin -> user
	if r := doJSONReq(t, rig.router, http.MethodPatch, "/api/v1/admin/users/"+createdUser.ID+"/role", rig.adminToken, contracts.AdminUpdateRoleRequest{Role: "admin", ReasonVi: "Hỗ trợ kiểm duyệt"}); r.Code != http.StatusOK {
		t.Fatalf("promote role = %d", r.Code)
	}
	if r := doJSONReq(t, rig.router, http.MethodPatch, "/api/v1/admin/users/"+createdUser.ID+"/role", rig.adminToken, contracts.AdminUpdateRoleRequest{Role: "user", ReasonVi: "Kết thúc đợt hỗ trợ"}); r.Code != http.StatusOK {
		t.Fatalf("demote role = %d", r.Code)
	}

	// Suspend learner2 -> existing token AND new login must both return 403 AUTH_ACCOUNT_SUSPENDED
	suspRec := doJSONReq(t, rig.router, http.MethodPatch, "/api/v1/admin/users/"+createdUser.ID+"/status", rig.adminToken, contracts.AdminUpdateStatusRequest{
		Status:   "suspended",
		ReasonVi: "Kiểm tra bảo mật tài khoản",
	})
	if suspRec.Code != http.StatusOK {
		t.Fatalf("suspend user = %d: %s", suspRec.Code, suspRec.Body.String())
	}

	meSusp := doJSONReq(t, rig.router, http.MethodGet, "/api/v1/auth/me", l2Sess.SessionToken, nil)
	_ = json.Unmarshal(meSusp.Body.Bytes(), &p1)
	if meSusp.Code != http.StatusForbidden || p1.Code != "AUTH_ACCOUNT_SUSPENDED" {
		t.Fatalf("suspended token on /auth/me = (%d, %q), want (403, AUTH_ACCOUNT_SUSPENDED)", meSusp.Code, p1.Code)
	}

	loginSusp := doJSONReq(t, rig.router, http.MethodPost, "/api/v1/auth/login", "", contracts.AuthLoginRequest{
		Email:    "learner2@duro.test",
		Password: "InitialPass!2026",
	})
	_ = json.Unmarshal(loginSusp.Body.Bytes(), &p1)
	if loginSusp.Code != http.StatusForbidden || p1.Code != "AUTH_ACCOUNT_SUSPENDED" {
		t.Fatalf("suspended user login = (%d, %q), want (403, AUTH_ACCOUNT_SUSPENDED)", loginSusp.Code, p1.Code)
	}

	// Reactivate + Reset Password
	if r := doJSONReq(t, rig.router, http.MethodPatch, "/api/v1/admin/users/"+createdUser.ID+"/status", rig.adminToken, contracts.AdminUpdateStatusRequest{Status: "active", ReasonVi: "Đã xác minh an toàn"}); r.Code != http.StatusOK {
		t.Fatalf("reactivate user = %d", r.Code)
	}
	if r := doJSONReq(t, rig.router, http.MethodPost, "/api/v1/admin/users/"+createdUser.ID+"/reset-password", rig.adminToken, contracts.AdminResetPasswordRequest{NewPassword: "AdminResetPass!2026", ReasonVi: "Cấp lại mật khẩu"}); r.Code != http.StatusOK {
		t.Fatalf("reset password = %d: %s", r.Code, r.Body.String())
	}
	if r := doJSONReq(t, rig.router, http.MethodPost, "/api/v1/auth/login", "", contracts.AuthLoginRequest{Email: "learner2@duro.test", Password: "AdminResetPass!2026"}); r.Code != http.StatusOK {
		t.Fatalf("login after admin password reset = %d", r.Code)
	}

	// Delete learner2 with JSON body reasonVi
	delRec := doJSONReq(t, rig.router, http.MethodDelete, "/api/v1/admin/users/"+createdUser.ID, rig.adminToken, map[string]string{
		"reasonVi": "Dọn tài khoản kiểm thử tự động",
	})
	if delRec.Code != http.StatusOK {
		t.Fatalf("DELETE /admin/users/{id} = %d: %s", delRec.Code, delRec.Body.String())
	}

	// Verify 404 after deletion
	if r := doJSONReq(t, rig.router, http.MethodGet, "/api/v1/admin/users/"+createdUser.ID, rig.adminToken, nil); r.Code != http.StatusNotFound {
		t.Fatalf("GET deleted user = %d, want 404", r.Code)
	}

	// 5. Audit logs must retain full targetName, targetEmail, actorName, and reasonVi even after user.delete!
	audRec := doJSONReq(t, rig.router, http.MethodGet, "/api/v1/admin/audit-logs?action=user.delete", rig.adminToken, nil)
	if audRec.Code != http.StatusOK {
		t.Fatalf("GET /admin/audit-logs = %d", audRec.Code)
	}
	var audResp contracts.AdminAuditLogListResponse
	_ = json.Unmarshal(audRec.Body.Bytes(), &audResp)
	if audResp.Total != 1 {
		t.Fatalf("expected 1 user.delete audit log, got %d", audResp.Total)
	}
	entry := audResp.Items[0]
	if entry.TargetName != "Phạm Quốc Bảo" || entry.TargetEmail != "learner2@duro.test" || entry.ReasonVi != "Dọn tài khoản kiểm thử tự động" {
		t.Fatalf("unexpected user.delete audit entry: %+v", entry)
	}
}

func TestAdminReviewFixes_AuditNoOpFoldedSearchLikeEscapeAndOverview(t *testing.T) {
	rig := setupAdminRig(t)
	defer rig.cleanup()

	// 1. ActiveAdminsCount populated accurately in AdminOverview
	ovRec := doJSONReq(t, rig.router, http.MethodGet, "/api/v1/admin/overview", rig.adminToken, nil)
	var ov contracts.AdminOverview
	_ = json.Unmarshal(ovRec.Body.Bytes(), &ov)
	if ov.ActiveAdminsCount != 1 || ov.PlanBreakdown == nil {
		t.Fatalf("expected ActiveAdminsCount=1 & non-nil PlanBreakdown, got %+v", ov)
	}

	// 2. PATCH /admin/users/{id} records user.update audit log & updates display_name_folded
	newName := "Nguyễn Thị Hồng Nhung"
	updRec := doJSONReq(t, rig.router, http.MethodPatch, "/api/v1/admin/users/"+rig.learnerUser.ID, rig.adminToken, contracts.AdminUpdateUserRequest{
		DisplayName: &newName,
	})
	if updRec.Code != http.StatusOK {
		t.Fatalf("PATCH /admin/users/{id} = %d: %s", updRec.Code, updRec.Body.String())
	}
	audUpd := doJSONReq(t, rig.router, http.MethodGet, "/api/v1/admin/audit-logs?action=user.update", rig.adminToken, nil)
	var audResp contracts.AdminAuditLogListResponse
	_ = json.Unmarshal(audUpd.Body.Bytes(), &audResp)
	if audResp.Total != 1 {
		t.Fatalf("expected 1 user.update audit log, got %d", audResp.Total)
	}

	// 3. Vietnamese accent-insensitive search via display_name_folded AND LIKE wildcard escaping
	foldedRec := doJSONReq(t, rig.router, http.MethodGet, "/api/v1/admin/users?q=nguyen+thi+hong", rig.adminToken, nil)
	var listResp contracts.AdminUserListResponse
	_ = json.Unmarshal(foldedRec.Body.Bytes(), &listResp)
	if listResp.Total != 1 || listResp.Items[0].ID != rig.learnerUser.ID {
		t.Fatalf("accent-insensitive folded search failed: %+v", listResp)
	}
	wildRec := doJSONReq(t, rig.router, http.MethodGet, "/api/v1/admin/users?q=%25", rig.adminToken, nil)
	_ = json.Unmarshal(wildRec.Body.Bytes(), &listResp)
	if listResp.Total != 0 {
		t.Fatalf("LIKE wildcard %% must be escaped and return 0 users, got %d", listResp.Total)
	}

	// 4. UpdateStatus idempotent no-op guard: activating an already-active user MUST NOT write an audit log
	noopRec := doJSONReq(t, rig.router, http.MethodPatch, "/api/v1/admin/users/"+rig.learnerUser.ID+"/status", rig.adminToken, contracts.AdminUpdateStatusRequest{
		Status: "active",
	})
	if noopRec.Code != http.StatusOK {
		t.Fatalf("same-status PATCH = %d", noopRec.Code)
	}
	audAct := doJSONReq(t, rig.router, http.MethodGet, "/api/v1/admin/audit-logs?action=user.activate", rig.adminToken, nil)
	_ = json.Unmarshal(audAct.Body.Bytes(), &audResp)
	if audResp.Total != 0 {
		t.Fatalf("same-status no-op must NOT record duplicate user.activate audit log, got %d", audResp.Total)
	}

	// 5. ?plan=free vs ?plan=ultra filter
	freeList := doJSONReq(t, rig.router, http.MethodGet, "/api/v1/admin/users?plan=free", rig.adminToken, nil)
	_ = json.Unmarshal(freeList.Body.Bytes(), &listResp)
	if listResp.Total != 1 || listResp.Items[0].ID != rig.learnerUser.ID {
		t.Fatalf("?plan=free filter unexpected: %+v", listResp)
	}
	ultraList := doJSONReq(t, rig.router, http.MethodGet, "/api/v1/admin/users?plan=ultra", rig.adminToken, nil)
	_ = json.Unmarshal(ultraList.Body.Bytes(), &listResp)
	if listResp.Total != 1 || listResp.Items[0].ID != rig.adminUser.ID {
		t.Fatalf("?plan=ultra filter unexpected: %+v", listResp)
	}
}
