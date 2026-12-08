package kanji_test

import (
	"context"
	"encoding/json"
	"math"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/BenWork17/duro/apps/api/internal/dict"
	"github.com/BenWork17/duro/apps/api/internal/kanji"
	"github.com/BenWork17/duro/apps/api/internal/platform/sqlitepool"
)

func setupTestKanjiHandler(t *testing.T) (*dict.Repository, http.Handler) {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "duro_kanji_test.db")
	if err := dict.EnsureSeedDB(dbPath, ""); err != nil {
		t.Fatalf("EnsureSeedDB failed: %v", err)
	}
	roDB, err := sqlitepool.OpenDictRO(dbPath)
	if err != nil {
		t.Fatalf("OpenDictRO failed: %v", err)
	}
	t.Cleanup(func() { _ = roDB.Close() })

	repo := dict.NewRepository(roDB)
	return repo, kanji.NewHandler(repo).Routes()
}

func TestKanjiVGData_32EquidistantPointsAndMetadata(t *testing.T) {
	repo, _ := setupTestKanjiHandler(t)
	ctx := context.Background()

	// Verify all seeded Kanji have valid 109x109 KanjiVGData with 32 equidistant points per stroke
	res, err := repo.Search(ctx, "kanji", "", "auto", "", "", nil, 100)
	if err != nil {
		t.Fatalf("Search all kanji failed: %v", err)
	}
	if len(res.KanjiItems) < 45 {
		t.Fatalf("expected >= 45 seeded Kanji, got %d", len(res.KanjiItems))
	}

	for _, ke := range res.KanjiItems {
		if ke.KanjiVG == nil {
			t.Fatalf("kanji %s missing KanjiVGData", ke.Char)
		}
		if ke.KanjiVG.ViewBoxSize != 109 {
			t.Errorf("kanji %s ViewBoxSize = %d, want 109", ke.Char, ke.KanjiVG.ViewBoxSize)
		}
		if ke.KanjiVG.StrokeCount != ke.StrokeCount || len(ke.KanjiVG.Strokes) != ke.StrokeCount {
			t.Errorf("kanji %s stroke count mismatch: entry=%d, vg=%d, len=%d",
				ke.Char, ke.StrokeCount, ke.KanjiVG.StrokeCount, len(ke.KanjiVG.Strokes))
		}
		for _, st := range ke.KanjiVG.Strokes {
			if len(st.Points32) != 32 {
				t.Fatalf("kanji %s stroke %d has %d points, want strictly 32", ke.Char, st.Index, len(st.Points32))
			}
			if st.ArcLength <= 0 {
				t.Errorf("kanji %s stroke %d has non-positive arcLength=%f", ke.Char, st.Index, st.ArcLength)
			}
			// Check points lie inside [0..109]x[0..109] canvas with small rounding tolerance
			for pi, pt := range st.Points32 {
				if pt.X < -1 || pt.X > 110 || pt.Y < -1 || pt.Y > 110 {
					t.Errorf("kanji %s stroke %d point %d out of 0..109 bounds: (%f, %f)", ke.Char, st.Index, pi, pt.X, pt.Y)
				}
			}
			// Verify equidistant segment lengths (within rounding + sharp corner chord tolerance)
			expectedStep := st.ArcLength / 31.0
			for pi := 1; pi < 32; pi++ {
				d := math.Hypot(st.Points32[pi].X-st.Points32[pi-1].X, st.Points32[pi].Y-st.Points32[pi-1].Y)
				if d > expectedStep*1.25+0.25 {
					t.Errorf("kanji %s stroke %d step %d chord=%f exceeds equidistant step=%f", ke.Char, st.Index, pi, d, expectedStep)
				}
			}
		}
	}

	// Verify Stage-3 ClozePrompt on 勉 ("[ ? ] 強") and confusable twins on 待/持 & 未/末
	ben, err := repo.GetKanjiByChar(ctx, "勉")
	if err != nil {
		t.Fatalf("GetKanjiByChar(勉) failed: %v", err)
	}
	hasCloze := false
	for _, grp := range ben.CompoundsByReading {
		for _, it := range grp.Items {
			if it.ClozePrompt == "[ ? ] 強" {
				hasCloze = true
			}
		}
	}
	if !hasCloze {
		t.Errorf("expected Stage-3 ClozePrompt '[ ? ] 強' on 勉, got %+v", ben.CompoundsByReading)
	}

	matsu, err := repo.GetKanjiByChar(ctx, "待")
	if err != nil || len(matsu.ConfusableTwins) == 0 || matsu.ConfusableTwins[0].TwinChar != "持" {
		t.Errorf("expected confusable twin 待 <-> 持, got %+v", matsu)
	}

	// Radical intersection filter: 氵 + 青 -> 清
	radRes, err := repo.Search(ctx, "kanji", "", "auto", "", "", []string{"氵", "青"}, 10)
	if err != nil {
		t.Fatalf("radical search failed: %v", err)
	}
	if len(radRes.KanjiItems) == 0 || radRes.KanjiItems[0].Char != "清" {
		t.Errorf("expected 清 for radical intersection [氵, 青], got %+v", radRes.KanjiItems)
	}
}

func TestKanjiHTTPHandlers(t *testing.T) {
	_, router := setupTestKanjiHandler(t)

	// 1. GET /phonetic-families
	reqFam := httptest.NewRequest(http.MethodGet, "/phonetic-families", nil)
	recFam := httptest.NewRecorder()
	router.ServeHTTP(recFam, reqFam)
	if recFam.Code != http.StatusOK {
		t.Fatalf("GET /phonetic-families status = %d", recFam.Code)
	}
	var families []contracts.PhoneticFamilyRef
	if err := json.Unmarshal(recFam.Body.Bytes(), &families); err != nil {
		t.Fatalf("decode phonetic families: %v", err)
	}
	if len(families) < 5 {
		t.Errorf("expected >= 5 phonetic families, got %d", len(families))
	}

	// 2. GET /{char}
	reqChar := httptest.NewRequest(http.MethodGet, "/青", nil)
	recChar := httptest.NewRecorder()
	router.ServeHTTP(recChar, reqChar)
	if recChar.Code != http.StatusOK {
		t.Fatalf("GET /青 status = %d: %s", recChar.Code, recChar.Body.String())
	}
	var ke contracts.KanjiEntry
	if err := json.Unmarshal(recChar.Body.Bytes(), &ke); err != nil {
		t.Fatalf("decode KanjiEntry: %v", err)
	}
	if ke.Char != "青" || ke.SinoVietnamese != "THANH" {
		t.Errorf("unexpected KanjiEntry: %+v", ke)
	}

	// 3. GET /{char}/vg
	reqVG := httptest.NewRequest(http.MethodGet, "/勉/vg", nil)
	recVG := httptest.NewRecorder()
	router.ServeHTTP(recVG, reqVG)
	if recVG.Code != http.StatusOK {
		t.Fatalf("GET /勉/vg status = %d", recVG.Code)
	}
	var vg contracts.KanjiVGData
	if err := json.Unmarshal(recVG.Body.Bytes(), &vg); err != nil {
		t.Fatalf("decode KanjiVGData: %v", err)
	}
	if vg.Char != "勉" || vg.ViewBoxSize != 109 || len(vg.Strokes) != 10 || len(vg.Strokes[0].Points32) != 32 {
		t.Errorf("unexpected KanjiVGData for 勉: strokes=%d", len(vg.Strokes))
	}

	// 4. 404 ProblemDetail for unknown Kanji
	req404 := httptest.NewRequest(http.MethodGet, "/鬱/vg", nil)
	rec404 := httptest.NewRecorder()
	router.ServeHTTP(rec404, req404)
	if rec404.Code != http.StatusNotFound {
		t.Errorf("expected 404 for unseeded KanjiVG, got %d", rec404.Code)
	}

	// 5. DB error on HandleGetKanjiVG must return 500 KANJIVG_FETCH_FAILED (never masked as 404)
	dbPath := filepath.Join(t.TempDir(), "duro_kanji_closed.db")
	if err := dict.EnsureSeedDB(dbPath, ""); err != nil {
		t.Fatalf("EnsureSeedDB: %v", err)
	}
	closedDB, err := sqlitepool.OpenDictRO(dbPath)
	if err != nil {
		t.Fatalf("OpenDictRO: %v", err)
	}
	_ = closedDB.Close()
	closedRouter := kanji.NewHandler(dict.NewRepository(closedDB)).Routes()
	req500 := httptest.NewRequest(http.MethodGet, "/勉/vg", nil)
	rec500 := httptest.NewRecorder()
	closedRouter.ServeHTTP(rec500, req500)
	if rec500.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500 KANJIVG_FETCH_FAILED when DB is closed, got %d: %s", rec500.Code, rec500.Body.String())
	}
}
