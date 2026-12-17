package sync_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/auth"
	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/BenWork17/duro/apps/api/internal/platform/httpx"
	"github.com/BenWork17/duro/apps/api/internal/platform/sqlitepool"
	durosync "github.com/BenWork17/duro/apps/api/internal/sync"
)

func setupTestSyncEnv(t *testing.T, maxBytes int64) (http.Handler, string, func()) {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "duro_sync_test.db")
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

	authStore := auth.NewStore(writer, reader)
	sess, err := authStore.RegisterUser(ctx, contracts.AuthRegisterRequest{
		Email:           "sync.learner@duro.local",
		Password:        "SyncPass!2026",
		DisplayName:     "Trần Hoàng Nam",
		TargetJlptLevel: "N3",
	}, "127.0.0.1", "go-test", time.Now().UTC())
	if err != nil {
		t.Fatalf("RegisterUser: %v", err)
	}

	authMW := auth.NewMiddleware(authStore, false)
	syncStore := durosync.NewStore(writer, reader)
	syncHandler := durosync.NewHandler(syncStore, authMW, durosync.HandlerConfig{
		RatePerMinute: 300,
		MaxBodyBytes:  maxBytes,
	}, nil)

	router := httpx.NewRouter(
		httpx.RouterConfig{AllowLocalOrigins: true},
		nil,
		httpx.Handlers{Sync: syncHandler.Routes()},
	)
	cleanup := func() {
		_ = reader.Close()
		_ = writer.Close()
	}
	return router, sess.SessionToken, cleanup
}

func mustRaw(t *testing.T, v any) json.RawMessage {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatalf("json.Marshal: %v", err)
	}
	return json.RawMessage(b)
}

func TestFsrsAwareGuestMergeNaturalKeyDedupTombstoneAndSummary(t *testing.T) {
	router, token, cleanup := setupTestSyncEnv(t, durosync.MaxSyncBodyBytes)
	defer cleanup()

	now := time.Now().UTC()
	t1 := auth.FormatISO(now.Add(-2 * time.Hour))
	t2 := auth.FormatISO(now.Add(-1 * time.Hour))
	dueFuture := auth.FormatISO(now.Add(15 * 24 * time.Hour))

	todayStr := now.Format("2006-01-02")
	uiPrefsRaw := mustRaw(t, map[string]any{
		"id":                 "default",
		"streakDays":         6,
		"lastStudyDateLocal": todayStr,
		"updatedAt":          t1,
	})

	// Device A pushes initial study state (1 mastered card, 1 unseen card, 2 notebooks, kanji log, exam, dailyStat)
	push1 := contracts.SyncRequest{
		SinceSeq:     0,
		IsGuestMerge: true,
		DeviceID:     "device-a",
		Changes: contracts.SyncPayload{
			Notebooks: []json.RawMessage{
				mustRaw(t, map[string]any{
					"id":              "folder-default-core",
					"name":            "Sổ tay mặc định",
					"colorTag":        "honey",
					"isSystemDefault": true,
					"tags":            []string{"core"},
					"updatedAt":       t1,
				}),
				mustRaw(t, map[string]any{
					"id":        "folder-jlpt-n3",
					"name":      "Từ vựng N3",
					"colorTag":  "emerald",
					"tags":      []string{"n3"},
					"updatedAt": t1,
				}),
			},
			SrsCards: []json.RawMessage{
				mustRaw(t, map[string]any{
					"id":                     "card-uuid-cloud-1",
					"targetType":             "vocab",
					"targetId":               "v-taberu",
					"headword":               "食べる",
					"reading":                "たべる",
					"meaningVi":              "ăn",
					"jlptLevel":              "N5",
					"folderIds":              []string{"folder-default-core"},
					"tags":                   []string{"verb"},
					"state":                  2,
					"stability":              28.5,
					"difficulty":             4.8,
					"reps":                   5,
					"lapses":                 0,
					"dueAt":                  dueFuture,
					"lastReviewAt":           t1,
					"kanjiWriteMasteryScore": 75,
					"customDexieField":       "preserved-100%",
					"updatedAt":              t1,
				}),
				mustRaw(t, map[string]any{
					"id":         "card-to-delete",
					"targetType": "vocab",
					"targetId":   "v-nomu",
					"headword":   "飲む",
					"reading":    "のむ",
					"meaningVi":  "uống",
					"folderIds":  []string{"folder-default-core"},
					"state":      0,
					"reps":       0,
					"dueAt":      t1,
					"updatedAt":  t1,
				}),
			},
			KanjiCopyLogs: []json.RawMessage{
				mustRaw(t, map[string]any{
					"id":                "klog-1",
					"kanji":             "食",
					"status":            "completed",
					"completedCells":    10,
					"totalCells":        10,
					"stage3AvgAccuracy": 92.4,
					"updatedAt":         t1,
				}),
			},
			ExamAttempts: []json.RawMessage{
				mustRaw(t, map[string]any{
					"id":         "exam-att-1",
					"examId":     "jlpt-n3-mock-1",
					"jlptLevel":  "N3",
					"status":     "completed",
					"totalScore": 142,
					"maxScore":   180,
					"passed":     true,
					"updatedAt":  t1,
				}),
			},
			DailyStats: []json.RawMessage{
				mustRaw(t, map[string]any{
					"id":              "session-" + todayStr,
					"studyDateLocal":  todayStr,
					"sessionMode":     "daily_15min",
					"completedCount":  12,
					"correctCount":    11,
					"targetCount":     15,
					"durationSeconds": 640,
					"updatedAt":       t1,
				}),
			},
			UIPrefs: &uiPrefsRaw,
		},
	}

	b1, _ := json.Marshal(push1)
	r1 := httptest.NewRequest(http.MethodPost, "/api/v1/sync", bytes.NewReader(b1))
	r1.Header.Set("Authorization", "Bearer "+token)
	w1 := httptest.NewRecorder()
	router.ServeHTTP(w1, r1)
	if w1.Code != http.StatusOK {
		t.Fatalf("push1 = %d: %s", w1.Code, w1.Body.String())
	}
	var resp1 contracts.SyncResponse
	if err := json.Unmarshal(w1.Body.Bytes(), &resp1); err != nil {
		t.Fatalf("decode resp1: %v", err)
	}
	if resp1.Summary.TotalCards != 2 || resp1.Summary.MasteryCounts.Mastered != 1 || resp1.Summary.MasteryCounts.Unseen != 1 {
		t.Fatalf("unexpected summary after push1: %+v", resp1.Summary)
	}
	if resp1.Summary.StreakDays != 6 || resp1.Summary.JlptBestScore != 142 || resp1.Summary.NotebooksCount != 2 {
		t.Fatalf("unexpected aggregate metrics: %+v", resp1.Summary)
	}

	// Device A soft-deletes card-to-delete at t2
	delPush := contracts.SyncRequest{
		SinceSeq: resp1.ServerSeq,
		Changes: contracts.SyncPayload{
			SrsCards: []json.RawMessage{
				mustRaw(t, map[string]any{
					"id":         "card-to-delete",
					"targetType": "vocab",
					"targetId":   "v-nomu",
					"headword":   "飲む",
					"deletedAt":  t2,
					"updatedAt":  t2,
				}),
			},
		},
	}
	bDel, _ := json.Marshal(delPush)
	rDel := httptest.NewRequest(http.MethodPost, "/api/v1/sync/push", bytes.NewReader(bDel))
	rDel.Header.Set("Authorization", "Bearer "+token)
	wDel := httptest.NewRecorder()
	router.ServeHTTP(wDel, rDel)
	if wDel.Code != http.StatusOK {
		t.Fatalf("delPush = %d: %s", wDel.Code, wDel.Body.String())
	}

	// Device B merges Guest data (sinceSeq=0):
	//  - Same vocab::v-taberu with DIFFERENT UUID ("card-uuid-guest-99"), unreviewed (reps=0), in "folder-jlpt-n3"
	//    -> Server MUST preserve canonical "card-uuid-cloud-1" & reviewed FSRS stability=28.5, union folderIds,
	//       remap srsReviewLogs.cardId -> "card-uuid-cloud-1", and echo merged card back in RemoteChanges!
	//  - Older non-deleted copy of "card-to-delete" (updatedAt = t1 < deletedAt t2)
	//    -> Server MUST NOT resurrect the tombstone!
	guestMerge := contracts.SyncRequest{
		SinceSeq:     0,
		IsGuestMerge: true,
		Changes: contracts.SyncPayload{
			SrsCards: []json.RawMessage{
				mustRaw(t, map[string]any{
					"id":                     "card-uuid-guest-99",
					"targetType":             "vocab",
					"targetId":               "v-taberu",
					"headword":               "食べる",
					"reading":                "たべる",
					"meaningVi":              "ăn",
					"folderIds":              []string{"folder-jlpt-n3"},
					"tags":                   []string{"guest-tag"},
					"state":                  0,
					"stability":              0,
					"reps":                   0,
					"kanjiWriteMasteryScore": 95,
					"updatedAt":              t2,
				}),
				mustRaw(t, map[string]any{
					"id":         "card-to-delete",
					"targetType": "vocab",
					"targetId":   "v-nomu",
					"headword":   "飲む",
					"state":      0,
					"reps":       0,
					"updatedAt":  t1, // older than t2 tombstone!
				}),
			},
			SrsReviewLogs: []json.RawMessage{
				mustRaw(t, map[string]any{
					"id":         "revlog-guest-1",
					"cardId":     "card-uuid-guest-99",
					"rating":     3,
					"reviewedAt": t1,
				}),
			},
		},
	}
	bGM, _ := json.Marshal(guestMerge)
	rGM := httptest.NewRequest(http.MethodPost, "/api/v1/sync", bytes.NewReader(bGM))
	rGM.Header.Set("Authorization", "Bearer "+token)
	wGM := httptest.NewRecorder()
	router.ServeHTTP(wGM, rGM)
	if wGM.Code != http.StatusOK {
		t.Fatalf("guestMerge = %d: %s", wGM.Code, wGM.Body.String())
	}
	var respGM contracts.SyncResponse
	_ = json.Unmarshal(wGM.Body.Bytes(), &respGM)

	// Deleted card must stay deleted -> TotalCards == 1
	if respGM.Summary.TotalCards != 1 {
		t.Fatalf("tombstone card was resurrected! TotalCards = %d, want 1", respGM.Summary.TotalCards)
	}

	// Pull full snapshot and inspect merged card & remapped review log
	pullReq := httptest.NewRequest(http.MethodGet, "/api/v1/sync/pull?sinceSeq=0&limit=100", nil)
	pullReq.Header.Set("Authorization", "Bearer "+token)
	pullRec := httptest.NewRecorder()
	router.ServeHTTP(pullRec, pullReq)
	if pullRec.Code != http.StatusOK {
		t.Fatalf("GET /sync/pull = %d: %s", pullRec.Code, pullRec.Body.String())
	}
	var pullResp contracts.SyncPullResponse
	_ = json.Unmarshal(pullRec.Body.Bytes(), &pullResp)
	if len(pullResp.Payload.SrsCards) != 1 {
		t.Fatalf("pulled srsCards len = %d, want 1", len(pullResp.Payload.SrsCards))
	}

	var mergedCard map[string]any
	_ = json.Unmarshal(pullResp.Payload.SrsCards[0], &mergedCard)
	if mergedCard["id"] != "card-uuid-cloud-1" {
		t.Fatalf("canonical id = %v, want card-uuid-cloud-1", mergedCard["id"])
	}
	if mergedCard["stability"].(float64) != 28.5 || mergedCard["customDexieField"] != "preserved-100%" {
		t.Fatalf("expected FSRS stability=28.5 and customDexieField preserved, got: %+v", mergedCard)
	}
	if mergedCard["kanjiWriteMasteryScore"].(float64) != 95 {
		t.Fatalf("expected max kanjiWriteMasteryScore=95, got %v", mergedCard["kanjiWriteMasteryScore"])
	}
	folders := mergedCard["folderIds"].([]any)
	if len(folders) != 2 {
		t.Fatalf("expected union of 2 folderIds, got %v", folders)
	}

	var remappedLog map[string]any
	_ = json.Unmarshal(pullResp.Payload.SrsReviewLogs[0], &remappedLog)
	if remappedLog["cardId"] != "card-uuid-cloud-1" {
		t.Fatalf("expected srsReviewLogs.cardId remapped to card-uuid-cloud-1, got %v", remappedLog["cardId"])
	}

	// Verify pagination (limit=2 -> hasMore=true)
	pageReq := httptest.NewRequest(http.MethodGet, "/api/v1/sync/pull?sinceSeq=0&limit=2", nil)
	pageReq.Header.Set("Authorization", "Bearer "+token)
	pageRec := httptest.NewRecorder()
	router.ServeHTTP(pageRec, pageReq)
	var pageResp contracts.SyncPullResponse
	_ = json.Unmarshal(pageRec.Body.Bytes(), &pageResp)
	if !pageResp.HasMore {
		t.Fatalf("expected HasMore=true when limit=2")
	}
}

func TestSyncReviewFixes_DeleteFieldsCuredLeechTombstoneGhostAndSummary(t *testing.T) {
	now := time.Now().UTC()
	t1 := auth.FormatISO(now.Add(-3 * time.Hour))
	t2 := auth.FormatISO(now.Add(-2 * time.Hour))
	t3 := auth.FormatISO(now.Add(-1 * time.Hour))

	// 1. Sequential update MUST allow deleting folders, tags, confusedWithIds, and personalMnemonicVi
	existingCard := map[string]any{
		"id":                 "card-1",
		"targetType":         "vocab",
		"targetId":           "v-1",
		"folderIds":          []string{"folder-default-core", "folder-n3"},
		"tags":               []string{"hard", "verb"},
		"confusedWithIds":    []string{"v-2"},
		"personalMnemonicVi": "Ghi nhớ cũ",
		"state":              2,
		"reps":               3,
		"stability":          10.0,
		"lastReviewAt":       t1,
		"updatedAt":          t1,
		"version":            1,
	}
	seqDeleteCard := map[string]any{
		"id":                 "card-1",
		"targetType":         "vocab",
		"targetId":           "v-1",
		"folderIds":          []string{"folder-default-core"},
		"tags":               []string{},
		"confusedWithIds":    []string{},
		"personalMnemonicVi": "",
		"state":              2,
		"reps":               3,
		"stability":          10.0,
		"lastReviewAt":       t1,
		"updatedAt":          t2,
		"version":            2,
	}
	outSeq := durosync.MergeRecord(durosync.ColSrsCards, "card-1", existingCard, seqDeleteCard, false, false, "u1", t2)
	if fids, ok := outSeq.Doc["folderIds"].([]string); !ok || len(fids) != 1 || fids[0] != "folder-default-core" {
		t.Fatalf("sequential folder removal failed, got %#v", outSeq.Doc["folderIds"])
	}
	if tags, ok := outSeq.Doc["tags"].([]string); !ok || len(tags) != 0 {
		t.Fatalf("sequential tag removal failed, got %#v", outSeq.Doc["tags"])
	}
	if outSeq.Doc["personalMnemonicVi"] != "" {
		t.Fatalf("sequential mnemonic deletion failed, got %#v", outSeq.Doc["personalMnemonicVi"])
	}

	// 2. Cured errorBank.isLeech MUST stay cured (LWW, not monotonic OR)
	existingEB := map[string]any{
		"id":         "eb-1",
		"targetType": "vocab",
		"targetId":   "v-1",
		"isLeech":    true,
		"leechNum":   1,
		"updatedAt":  t1,
		"version":    1,
	}
	curedEB := map[string]any{
		"id":         "eb-1",
		"targetType": "vocab",
		"targetId":   "v-1",
		"isLeech":    false,
		"updatedAt":  t2,
		"version":    2,
	}
	outEB := durosync.MergeRecord(durosync.ColErrorBank, "eb-1", existingEB, curedEB, false, false, "u1", t2)
	if outEB.Doc["isLeech"] != false || outEB.Doc["leechNum"] != 0 {
		t.Fatalf("cured leech was reverted to isLeech=true! got %+v", outEB.Doc)
	}

	// 3. Tombstone resurrection MUST start clean without retaining stale DSR/tags from deleted record
	deletedCard := map[string]any{
		"id":         "card-res",
		"targetType": "vocab",
		"targetId":   "v-res",
		"folderIds":  []string{"folder-old"},
		"tags":       []string{"stale-tag"},
		"reps":       9,
		"stability":  50.0,
		"deletedAt":  t2,
		"updatedAt":  t2,
		"version":    3,
	}
	resurrected := map[string]any{
		"id":         "card-res",
		"targetType": "vocab",
		"targetId":   "v-res",
		"folderIds":  []string{"folder-default-core"},
		"tags":       []string{"fresh"},
		"reps":       0,
		"stability":  0.0,
		"state":      0,
		"updatedAt":  t3,
		"version":    1,
	}
	outRes := durosync.MergeRecord(durosync.ColSrsCards, "card-res", deletedCard, resurrected, false, false, "u1", t3)
	if outRes.DeletedAt != "" || outRes.Doc["reps"] != 0 {
		t.Fatalf("tombstone resurrection retained stale DSR: %+v", outRes.Doc)
	}
	if tags, ok := outRes.Doc["tags"].([]any); ok {
		if len(tags) != 1 || tags[0] != "fresh" {
			t.Fatalf("tombstone resurrection retained stale tags: %v", tags)
		}
	} else if tagsS, ok := outRes.Doc["tags"].([]string); !ok || len(tagsS) != 1 || tagsS[0] != "fresh" {
		t.Fatalf("tombstone resurrection retained stale tags: %#v", outRes.Doc["tags"])
	}

	// 4. ColGhostReviews has NO natural key collision
	if nk := durosync.ExtractNaturalKey(durosync.ColGhostReviews, map[string]any{"targetType": "vocab", "targetId": "v-1"}); nk != "" {
		t.Fatalf("ColGhostReviews must not collide via natural key, got %q", nk)
	}

	// 5. Permanent drift fix: when server adjusts any field (e.g. max kanjiWriteMasteryScore), EchoToPush MUST be true even if !isConcurrent && incNewer!
	exDrift := map[string]any{
		"id":                     "card-drift",
		"folderIds":              []string{"folder-default-core"},
		"kanjiWriteMasteryScore": 90.0,
		"updatedAt":              t1,
		"version":                1,
	}
	incDrift := map[string]any{
		"id":                     "card-drift",
		"userId":                 "u1",
		"folderIds":              []string{"folder-default-core"},
		"kanjiWriteMasteryScore": 50.0, // server will elevate to 90.0
		"createdAt":              t1,
		"updatedAt":              t2,
		"version":                2,
	}
	outDrift := durosync.MergeRecord(durosync.ColSrsCards, "card-drift", exDrift, incDrift, false, false, "u1", t2)
	if !outDrift.EchoToPush {
		t.Fatalf("expected EchoToPush=true when merged server doc differs from incoming payload (anti-drift)")
	}

	// 6. ComputeStudySummary: stale streak resets to 0, suspended card excluded from FadingDue, active vacationFreeze computes elapsed capped at maxAllowedDays
	staleDate := now.AddDate(0, 0, -5).Format("2006-01-02")
	sum, _ := durosync.ComputeStudySummary(map[string][]map[string]any{
		durosync.ColUIPrefs: {
			{
				"id":                 "default",
				"streakDays":         12,
				"lastStudyDateLocal": staleDate,
				"vacationFreeze": map[string]any{
					"isActive":       true,
					"startedAt":      auth.FormatISO(now.Add(-5 * 24 * time.Hour)),
					"maxAllowedDays": 30,
					"freezeOffsetMs": 1e30, // huge overflow value must be clamped safely!
				},
			},
		},
		durosync.ColDailyStats: {
			{
				"id":             "session-" + staleDate,
				"studyDateLocal": staleDate,
				"completedCount": 10,
			},
		},
		durosync.ColSrsCards: {
			{
				// Suspended due card MUST NOT count toward DueCards OR MasteryCounts.FadingDue!
				"id":           "card-susp",
				"state":        2,
				"reps":         4,
				"stability":    25.0,
				"isSuspended":  true,
				"dueAt":        auth.FormatISO(now.Add(-40 * 24 * time.Hour)),
				"lastReviewAt": auth.FormatISO(now.Add(-45 * 24 * time.Hour)),
			},
		},
	}, now)
	if sum.StreakDays != 0 {
		t.Fatalf("stale streak from %s must reset to 0, got %d", staleDate, sum.StreakDays)
	}
	if sum.DueCards != 0 || sum.MasteryCounts.FadingDue != 0 {
		t.Fatalf("suspended card must be excluded from DueCards and FadingDue, got due=%d fading=%d", sum.DueCards, sum.MasteryCounts.FadingDue)
	}
}

func TestSyncPayloadTooLarge413AndConcurrentRace(t *testing.T) {
	// Small cap (1 KB) to verify 413 SYNC_PAYLOAD_TOO_LARGE
	smallRouter, smallToken, smallCleanup := setupTestSyncEnv(t, 1024)
	defer smallCleanup()

	bigJSON := `{"sinceSeq":0,"changes":{"notebooks":[{"id":"nb-big","name":"` + strings.Repeat("あ", 1500) + `"}]}}`
	bigReq := httptest.NewRequest(http.MethodPost, "/api/v1/sync", strings.NewReader(bigJSON))
	bigReq.Header.Set("Authorization", "Bearer "+smallToken)
	bigRec := httptest.NewRecorder()
	smallRouter.ServeHTTP(bigRec, bigReq)
	if bigRec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized sync status = %d, want 413 (%s)", bigRec.Code, bigRec.Body.String())
	}
	var prob contracts.ProblemDetail
	_ = json.Unmarshal(bigRec.Body.Bytes(), &prob)
	if prob.Code != "SYNC_PAYLOAD_TOO_LARGE" {
		t.Fatalf("ProblemDetail.Code = %q, want SYNC_PAYLOAD_TOO_LARGE", prob.Code)
	}

	// Concurrent sync pushes + pulls under -race
	router, token, cleanup := setupTestSyncEnv(t, durosync.MaxSyncBodyBytes)
	defer cleanup()

	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(2)
		idx := i
		go func() {
			defer wg.Done()
			payload, _ := json.Marshal(contracts.SyncRequest{
				SinceSeq: 0,
				Changes: contracts.SyncPayload{
					DailyStats: []json.RawMessage{
						mustRaw(t, map[string]any{
							"studyDateLocal":  time.Now().UTC().Format("2006-01-02"),
							"sessionMode":     "daily_15min",
							"completedCount":  10 + idx,
							"correctCount":    9 + idx,
							"durationSeconds": 300 + idx*10,
							"updatedAt":       auth.FormatISO(time.Now().UTC()),
						}),
					},
				},
			})
			req := httptest.NewRequest(http.MethodPost, "/api/v1/sync", bytes.NewReader(payload))
			req.Header.Set("Authorization", "Bearer "+token)
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, req)
			if rec.Code != http.StatusOK {
				t.Errorf("concurrent POST /sync = %d: %s", rec.Code, rec.Body.String())
			}
		}()
		go func() {
			defer wg.Done()
			req := httptest.NewRequest(http.MethodGet, "/api/v1/sync/pull?sinceSeq=0", nil)
			req.Header.Set("Authorization", "Bearer "+token)
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, req)
			if rec.Code != http.StatusOK {
				t.Errorf("concurrent GET /sync/pull = %d", rec.Code)
			}
		}()
	}
	wg.Wait()
}
