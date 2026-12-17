package dict_test

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"runtime/debug"
	"sync"
	"testing"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/BenWork17/duro/apps/api/internal/dict"
	"github.com/BenWork17/duro/apps/api/internal/platform/sqlitepool"
)

func setupTestDictRepo(t *testing.T) (*dict.Repository, *sql.DB) {
	t.Helper()
	tmpDir := t.TempDir()
	dbPath := filepath.Join(tmpDir, "duro_dict_test.db")
	if err := dict.EnsureSeedDB(dbPath, ""); err != nil {
		t.Fatalf("EnsureSeedDB failed: %v", err)
	}
	roDB, err := sqlitepool.OpenDictRO(dbPath)
	if err != nil {
		t.Fatalf("OpenDictRO failed: %v", err)
	}
	t.Cleanup(func() { _ = roDB.Close() })
	return dict.NewRepository(roDB), roDB
}

func TestSQLitePools_ROAndRuntimeWAL(t *testing.T) {
	_, roDB := setupTestDictRepo(t)

	// Read-only enforcement on DictRO pool
	if _, err := roDB.Exec(`CREATE TABLE illegal_write (id INT)`); err == nil {
		t.Fatalf("expected OpenDictRO to reject write statements")
	}

	// Runtime WAL 1-writer / N-readers concurrency check
	walPath := filepath.Join(t.TempDir(), "duro_runtime_test.db")
	writer, reader, err := sqlitepool.OpenRuntimeWAL(walPath)
	if err != nil {
		t.Fatalf("OpenRuntimeWAL failed: %v", err)
	}
	defer func() {
		_ = reader.Close()
		_ = writer.Close()
	}()

	var journalMode string
	if err := writer.QueryRow(`PRAGMA journal_mode`).Scan(&journalMode); err != nil {
		t.Fatalf("query journal_mode: %v", err)
	}
	if journalMode != "wal" {
		t.Fatalf("expected WAL journal_mode, got %q", journalMode)
	}

	if _, err := writer.Exec(`CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT)`); err != nil {
		t.Fatalf("create kv table: %v", err)
	}

	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(2)
		go func(n int) {
			defer wg.Done()
			_, err := writer.Exec(`INSERT OR REPLACE INTO kv(k, v) VALUES (?, ?)`, "key", "val")
			if err != nil {
				t.Errorf("concurrent WAL write failed: %v", err)
			}
		}(i)
		go func() {
			defer wg.Done()
			var cnt int
			if err := reader.QueryRow(`SELECT COUNT(*) FROM kv`).Scan(&cnt); err != nil {
				t.Errorf("concurrent WAL read failed: %v", err)
			}
		}()
	}
	wg.Wait()
}

func TestFoldVietnameseAndRomaji(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{"đồng", "dong"},
		{"ĐỒNG HỒ", "dong ho"},
		{"MIỄN CƯỜNG", "mien cuong"},
		{"  Học   tập  tiếng   Nhật ", "hoc tap tieng nhat"},
		{"đo\u0302\u0300ng", "dong"}, // NFD decomposed
		{"Trường Đại học", "truong dai hoc"},
	}
	for _, tc := range cases {
		got := dict.FoldVietnamese(tc.in)
		if got != tc.want {
			t.Errorf("FoldVietnamese(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}

	romajiCases := map[string]string{
		"benkyou":    "べんきょう",
		"gakkou":     "がっこう",
		"nihongo":    "にほんご",
		"konnichiwa": "こんにちわ",
		"shinbun":    "しんぶん",
		"chotto":     "ちょっと",
	}
	for rom, wantHira := range romajiCases {
		if got := dict.RomajiToHiragana(rom); got != wantHira {
			t.Errorf("RomajiToHiragana(%q) = %q, want %q", rom, got, wantHira)
		}
	}
}

func isRaceDetectorEnabled() bool {
	if info, ok := debug.ReadBuildInfo(); ok {
		for _, s := range info.Settings {
			if s.Key == "-race" && s.Value == "true" {
				return true
			}
		}
	}
	return false
}

func TestFTS5Search_AccuracyAndSub2msLatency(t *testing.T) {
	repo, _ := setupTestDictRepo(t)
	ctx := context.Background()

	// Warm up SQLite mmap pages & FTS5 virtual table constructors once before measuring steady-state query SLA
	_, _ = repo.Search(ctx, "vocab", "benkyou", "auto", "", "", nil, 10)
	_, _ = repo.Search(ctx, "vocab", "hoc tap", "auto", "", "", nil, 10)
	_, _ = repo.Search(ctx, "vocab", "MIEN CUONG", "auto", "", "", nil, 10)
	_, _ = repo.Search(ctx, "kanji", "日本語", "auto", "", "", nil, 10)

	// 1. Romaji search: "benkyou" -> 勉強
	start := time.Now()
	resRom, err := repo.Search(ctx, "vocab", "benkyou", "auto", "", "", nil, 10)
	romDur := time.Since(start)
	if err != nil {
		t.Fatalf("Search romaji failed: %v", err)
	}
	if resRom.RomajiConverted != "べんきょう" {
		t.Errorf("expected RomajiConverted='べんきょう', got %q", resRom.RomajiConverted)
	}
	if len(resRom.VocabItems) == 0 || resRom.VocabItems[0].KanjiHeadword != "勉強" {
		t.Fatalf("expected top hit '勉強' for query 'benkyou', got %+v", resRom.VocabItems)
	}

	// 2. Unaccented Vietnamese search: "hoc tap" -> 勉強
	start = time.Now()
	resVi, err := repo.Search(ctx, "vocab", "hoc tap", "auto", "", "", nil, 10)
	viDur := time.Since(start)
	if err != nil {
		t.Fatalf("Search unaccented Vi failed: %v", err)
	}
	foundBenkyou := false
	for _, it := range resVi.VocabItems {
		if it.KanjiHeadword == "勉強" || it.KanjiHeadword == "勉強する" {
			foundBenkyou = true
			break
		}
	}
	if !foundBenkyou {
		t.Fatalf("expected '勉強' in unaccented Vietnamese search 'hoc tap', got %d hits", len(resVi.VocabItems))
	}

	// 3. Sino-Vietnamese (Hán Việt) search: "MIEN CUONG" -> 勉強
	start = time.Now()
	resSino, err := repo.Search(ctx, "vocab", "MIEN CUONG", "auto", "", "", nil, 10)
	sinoDur := time.Since(start)
	if err != nil {
		t.Fatalf("Search Sino-Vietnamese failed: %v", err)
	}
	if len(resSino.VocabItems) == 0 || resSino.VocabItems[0].KanjiHeadword != "勉強" {
		t.Fatalf("expected top hit '勉強' for Sino-Vietnamese 'MIEN CUONG', got %+v", resSino.VocabItems)
	}

	// 4. Multi-Kanji extraction on kanji tab: "日本語" -> ["日", "本", "語"]
	start = time.Now()
	resKanji, err := repo.Search(ctx, "kanji", "日本語", "auto", "", "", nil, 10)
	kanjiDur := time.Since(start)
	if err != nil {
		t.Fatalf("Search multi-kanji failed: %v", err)
	}
	if len(resKanji.KanjiItems) != 3 ||
		resKanji.KanjiItems[0].Char != "日" ||
		resKanji.KanjiItems[1].Char != "本" ||
		resKanji.KanjiItems[2].Char != "語" {
		t.Fatalf("expected exact multi-kanji decomposition [日, 本, 語], got %d items", len(resKanji.KanjiItems))
	}

	avgUs := (romDur.Microseconds() + viDur.Microseconds() + sinoDur.Microseconds() + kanjiDur.Microseconds()) / 4
	maxAllowedUs := int64(2000) // Strict < 2.0ms SLA on pure-Go production binary
	if isRaceDetectorEnabled() {
		// ThreadSanitizer (-race) instruments every pointer access inside modernc.org/libc (~40x overhead)
		maxAllowedUs = 120000
	}
	t.Logf("Measured steady-state FTS5 search latencies (race=%v): romaji=%s, vi_folded=%s, sino_vi=%s, multi_kanji=%s (avg=%dµs)",
		isRaceDetectorEnabled(), romDur, viDur, sinoDur, kanjiDur, avgUs)
	if avgUs > maxAllowedUs {
		t.Errorf("expected average FTS5 search <= %dµs, got %dµs", maxAllowedUs, avgUs)
	}

	// Concurrent FTS5 reader goroutine stress test (verifies zero data races across pool connections)
	var wg sync.WaitGroup
	queries := []string{"benkyou", "hoc tap", "MIEN CUONG", "食べる", "晴天", "納得"}
	for g := 0; g < 12; g++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			q := queries[idx%len(queries)]
			res, err := repo.Search(ctx, "vocab", q, "auto", "", "", nil, 5)
			if err != nil || len(res.VocabItems) == 0 {
				t.Errorf("concurrent search(%q) failed: err=%v, count=%d", q, err, len(res.VocabItems))
			}
		}(g)
	}
	wg.Wait()

	// 5. Deinflector & Conjugator hook integration (verifies ctx propagation)
	var sawCtx context.Context
	repo.SetDeinflector(func(dCtx context.Context, q string) *contracts.DeinflectionChain {
		sawCtx = dCtx
		if q == "食べさせられなかった" {
			return &contracts.DeinflectionChain{
				Surface:         q,
				MatchedBaseForm: "食べる",
				ChainVi:         []string{"Quá khứ phủ định", "Bị động sai khiến", "食べる"},
			}
		}
		return nil
	})
	repo.SetConjugator(func(headword, readingHira, posGroup, posTag string) []contracts.ConjugationForm {
		return []contracts.ConjugationForm{
			{FormKey: "polite", LabelJp: "ます形", LabelVi: "Lịch sự", Surface: "食べます", ReadingHira: "たべます", RubyNotation: "[食]{た}べます"},
		}
	})

	resDeinf, err := repo.Search(ctx, "vocab", "食べさせられなかった", "javi", "", "", nil, 5)
	if err != nil {
		t.Fatalf("Deinflected search failed: %v", err)
	}
	if sawCtx == nil {
		t.Fatalf("expected request context propagated into DeinflectFunc")
	}
	if resDeinf.DeinflectionHint == nil || resDeinf.DeinflectionHint.MatchedBaseForm != "食べる" {
		t.Fatalf("expected DeinflectionHint for 食べさせられなかった -> 食べる, got %+v", resDeinf.DeinflectionHint)
	}
	if len(resDeinf.VocabItems) == 0 || len(resDeinf.VocabItems[0].Conjugations) == 0 {
		t.Fatalf("expected conjugations populated on deinflected 食べる result")
	}
}

func TestFTS5Regressions_ErrorPropagationWildcardsNulAndLoanwordRomaji(t *testing.T) {
	repo, _ := setupTestDictRepo(t)
	ctx := context.Background()

	// 1. Canceled context MUST return err != nil (preventing HTTP 200 Poison Cache)
	canceledCtx, cancel := context.WithCancel(ctx)
	cancel()
	for _, tab := range []string{"vocab", "kanji", "grammar", "examples", "jaja"} {
		if _, err := repo.Search(canceledCtx, tab, "勉強", "auto", "", "", nil, 10); err == nil {
			t.Fatalf("Search(canceledCtx, tab=%q) returned nil error; expected context.Canceled", tab)
		}
	}
	if _, err := repo.Suggest(canceledCtx, "勉強", 5); err == nil {
		t.Fatalf("Suggest(canceledCtx) returned nil error; expected context.Canceled")
	}

	// Handler must return 500 with Cache-Control: no-store on canceled context (never 200 max-age=3600)
	router := dict.NewHandler(repo).Routes()
	reqCanceled := httptest.NewRequest(http.MethodGet, "/search?tab=vocab&q=benkyou", nil).WithContext(canceledCtx)
	recCanceled := httptest.NewRecorder()
	router.ServeHTTP(recCanceled, reqCanceled)
	if recCanceled.Code == http.StatusOK {
		t.Fatalf("expected non-200 status for canceled search request, got 200")
	}
	if cc := recCanceled.Header().Get("Cache-Control"); cc != "no-store" {
		t.Errorf("expected Cache-Control=no-store on failed search, got %q", cc)
	}

	// 2. Wildcard injection '%', '___', and radical '%' must NOT match entire database
	for _, wild := range []string{"%", "___", `\%`} {
		resV, err := repo.Search(ctx, "vocab", wild, "auto", "", "", nil, 20)
		if err != nil {
			t.Fatalf("Search(vocab, %q) unexpected error: %v", wild, err)
		}
		if len(resV.VocabItems) != 0 {
			t.Errorf("Search(vocab, %q) matched %d items via unescaped LIKE wildcard; want 0", wild, len(resV.VocabItems))
		}

		resK, err := repo.Search(ctx, "kanji", wild, "auto", "", "", nil, 20)
		if err != nil {
			t.Fatalf("Search(kanji, %q) unexpected error: %v", wild, err)
		}
		if len(resK.KanjiItems) != 0 {
			t.Errorf("Search(kanji, %q) matched %d items via unescaped LIKE wildcard; want 0", wild, len(resK.KanjiItems))
		}
	}
	resRadWild, err := repo.Search(ctx, "kanji", "", "auto", "", "", []string{"%"}, 20)
	if err != nil {
		t.Fatalf("Search(kanji, radicals=[%%]) error: %v", err)
	}
	if len(resRadWild.KanjiItems) != 0 {
		t.Errorf("Search(kanji, radicals=[%%]) matched %d items; want 0", len(resRadWild.KanjiItems))
	}

	// 3. NUL byte inside Japanese trigram & unicode queries must not raise fts5: syntax error
	resNul, err := repo.Search(ctx, "vocab", "食べる\x00", "auto", "", "", nil, 10)
	if err != nil {
		t.Fatalf("Search with NUL byte failed: %v", err)
	}
	if len(resNul.VocabItems) == 0 {
		t.Errorf("expected NUL-sanitized query '食べる\\x00' to match 食べる")
	}

	// 4. Japanese query on grammar tab ('たら') matches cleanly
	resGram, err := repo.Search(ctx, "grammar", "たら", "auto", "", "", nil, 10)
	if err != nil {
		t.Fatalf("Search(grammar, 'たら') failed: %v", err)
	}
	if len(resGram.GrammarItems) == 0 {
		t.Fatalf("expected grammar hits for Japanese query 'たら', got 0")
	}

	// 5. Loanword Katakana/Hiragana -> Hepburn Romaji normalization (M-P3-01)
	loanCases := map[string]string{
		"ふぁいる":   "fairu",
		"ファイル":   "fairu",
		"ぱーてぃー":  "paatii",
		"パーティー":  "paatii",
		"ゔぁいおりん": "vaiorin",
		"ヴァイオリン": "vaiorin",
		"しぇふ":    "shefu",
		"ちぇっく":   "chekku",
	}
	for kana, wantRom := range loanCases {
		if got := dict.HiraganaToRomaji(kana); got != wantRom {
			t.Errorf("HiraganaToRomaji(%q) = %q, want %q", kana, got, wantRom)
		}
	}
	if !dict.IsKanjiRune('ヶ') || !dict.IsKanjiRune('ヵ') || !dict.IsKanjiRune('〆') {
		t.Errorf("expected dict.IsKanjiRune to include ヶ, ヵ, 〆")
	}

	// 6. SQL WHERE filtering for ListReadingArticlesFiltered & ListJlptExamsFiltered (M-P3-02)
	allReading, err := repo.ListReadingArticles(ctx)
	if err != nil || len(allReading) == 0 {
		t.Fatalf("ListReadingArticles failed: err=%v len=%d", err, len(allReading))
	}
	n5Reading, err := repo.ListReadingArticlesFiltered(ctx, "easy", "N5")
	if err != nil {
		t.Fatalf("ListReadingArticlesFiltered failed: %v", err)
	}
	for _, art := range n5Reading {
		if art.JlptLevel != "N5" {
			t.Errorf("expected N5 reading article, got %q", art.JlptLevel)
		}
	}
	n5Exams, err := repo.ListJlptExamsFiltered(ctx, "N5")
	if err != nil {
		t.Fatalf("ListJlptExamsFiltered failed: %v", err)
	}
	for _, ex := range n5Exams {
		if ex.Level != "N5" {
			t.Errorf("expected N5 exam, got %q", ex.Level)
		}
	}
}

func TestConvertVietnameseName(t *testing.T) {
	res := dict.ConvertVietnameseName("Nguyễn Minh Tuấn")
	if res.Katakana != "グエン・ミン・トゥアン" {
		t.Fatalf("ConvertVietnameseName Katakana = %q, want 'グエン・ミン・トゥアン'", res.Katakana)
	}
	if res.KatakanaSpaced != "グエン ミン トゥアン" {
		t.Errorf("KatakanaSpaced = %q, want 'グエン ミン トゥアン'", res.KatakanaSpaced)
	}
	if len(res.Syllables) != 3 {
		t.Fatalf("expected 3 syllables, got %d", len(res.Syllables))
	}
	if len(res.KanjiSuggestions) < 3 {
		t.Errorf("expected KanjiSuggestions for Nguyễn Minh Tuấn, got %+v", res.KanjiSuggestions)
	}

	// Unaccented input & Đỗ / Phạm check
	res2 := dict.ConvertVietnameseName("Đỗ Phạm Thảo Linh")
	if res2.Katakana != "ドー・ファム・タオ・リン" {
		t.Errorf("ConvertVietnameseName('Đỗ Phạm Thảo Linh') = %q, want 'ドー・ファム・タオ・リン'", res2.Katakana)
	}
}

func TestDictHTTPHandlers(t *testing.T) {
	repo, _ := setupTestDictRepo(t)
	router := dict.NewHandler(repo).Routes()

	endpoints := []string{
		"/search?tab=vocab&q=benkyou",
		"/search?tab=jaja&q=食べる",
		"/search?tab=grammar&q=たら&axis=condition",
		"/search?tab=examples&q=図書館",
		"/suggest?q=hoc+tap&limit=5",
		"/entry/vocab/vocab-benkyou",
		"/entry/kanji/青",
		"/entry/grammar/gram-tara",
		"/radicals",
		"/grammar-clusters",
		"/reading",
		"/reading?tier=easy&jlpt=N5",
		"/reading/mua-hoa-anh-dao-va-van-hoa-hanami",
		"/jlpt",
		"/jlpt?level=N5",
		"/jlpt/jlpt-n5-mock-01",
	}

	for _, ep := range endpoints {
		req := httptest.NewRequest(http.MethodGet, ep, nil)
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s returned status %d: %s", ep, rec.Code, rec.Body.String())
		}
	}

	// POST /convert-name
	body, _ := json.Marshal(contracts.NameConvertRequest{FullName: "Nguyễn Minh Tuấn"})
	req := httptest.NewRequest(http.MethodPost, "/convert-name", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /convert-name returned %d", rec.Code)
	}
	var convResp contracts.NameConvertResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &convResp); err != nil {
		t.Fatalf("decode NameConvertResponse: %v", err)
	}
	if convResp.Katakana != "グエン・ミン・トゥアン" {
		t.Errorf("POST /convert-name Katakana = %q", convResp.Katakana)
	}

	// 404 ProblemDetail check
	req404 := httptest.NewRequest(http.MethodGet, "/entry/vocab/does-not-exist", nil)
	rec404 := httptest.NewRecorder()
	router.ServeHTTP(rec404, req404)
	if rec404.Code != http.StatusNotFound {
		t.Errorf("expected 404 for unknown vocab entry, got %d", rec404.Code)
	}
}

func TestExpandedOpenDataCorpusIntegrity(t *testing.T) {
	repo, roDB := setupTestDictRepo(t)
	ctx := context.Background()

	countTable := func(table string) int {
		t.Helper()
		var n int
		if err := roDB.QueryRow(`SELECT COUNT(*) FROM ` + table).Scan(&n); err != nil {
			t.Fatalf("count %s: %v", table, err)
		}
		return n
	}

	vocabCount := countTable("vocab_entries")
	kanjiCount := countTable("kanji_entries")
	radicalCount := countTable("radicals")
	grammarCount := countTable("grammar_entries")
	clusterCount := countTable("grammar_clusters")
	exampleCount := countTable("example_sentences")
	readingCount := countTable("reading_articles")
	examCount := countTable("jlpt_exams")

	if vocabCount < 1200 {
		t.Errorf("expected vocab >= 1200, got %d", vocabCount)
	}
	if kanjiCount < 360 {
		t.Errorf("expected kanji >= 360, got %d", kanjiCount)
	}
	if radicalCount != 214 {
		t.Errorf("expected radicals == 214, got %d", radicalCount)
	}
	if grammarCount < 120 {
		t.Errorf("expected grammar >= 120, got %d", grammarCount)
	}
	if clusterCount != 12 {
		t.Errorf("expected grammar_clusters == 12, got %d", clusterCount)
	}
	if exampleCount < 400 {
		t.Errorf("expected examples >= 400, got %d", exampleCount)
	}
	if readingCount < 12 {
		t.Errorf("expected reading >= 12, got %d", readingCount)
	}
	if examCount < 6 {
		t.Errorf("expected jlpt_exams >= 6, got %d", examCount)
	}

	// Verify 214 Kangxi radicals cover 1..214 without gaps
	radicals, err := repo.ListRadicals(ctx)
	if err != nil {
		t.Fatalf("ListRadicals: %v", err)
	}
	if len(radicals) != 214 {
		t.Fatalf("ListRadicals returned %d, want 214", len(radicals))
	}

	// Verify 12/12 grammar contrast clusters
	clusters, err := repo.ListContrastClusters(ctx)
	if err != nil {
		t.Fatalf("ListContrastClusters: %v", err)
	}
	if len(clusters) != 12 {
		t.Fatalf("ListContrastClusters returned %d, want 12", len(clusters))
	}

	// Verify JLPT exams cover all 6 levels (N5, N4, N3, N2, N1, A2)
	exams, err := repo.ListJlptExams(ctx)
	if err != nil {
		t.Fatalf("ListJlptExams: %v", err)
	}
	levelsSeen := make(map[string]bool)
	for _, ex := range exams {
		levelsSeen[ex.Level] = true
	}
	for _, lvl := range []string{"N5", "N4", "N3", "N2", "N1", "A2"} {
		if !levelsSeen[lvl] {
			t.Errorf("missing JLPT/JFT exam level %q in jlpt_exams", lvl)
		}
	}

	// Verify expanded vocab lookup (new entries across N5/N3/N2)
	for _, headword := range []string{"新幹線", "解決", "効率", "温泉"} {
		res, err := repo.Search(ctx, "vocab", headword, "auto", "", "", nil, 10)
		if err != nil {
			t.Fatalf("Search(vocab, %q) failed: %v", headword, err)
		}
		found := false
		for _, item := range res.VocabItems {
			if item.KanjiHeadword == headword {
				found = true
				break
			}
		}
		if !found {
			t.Errorf("expected expanded vocab %q in search results", headword)
		}
	}

	// Verify expanded KanjiVG 32-point vectors for new Kanji (電, 駅, 静, 銀, 薬)
	for _, ch := range []string{"電", "駅", "静", "銀", "薬"} {
		k, err := repo.GetKanjiByChar(ctx, ch)
		if err != nil || k == nil {
			t.Fatalf("GetKanjiByChar(%q) failed: err=%v", ch, err)
		}
		if k.KanjiVG == nil || len(k.KanjiVG.Strokes) != k.StrokeCount || k.StrokeCount == 0 {
			t.Errorf("kanji %q missing valid KanjiVG strokes (strokeCount=%d)", ch, k.StrokeCount)
			continue
		}
		for _, st := range k.KanjiVG.Strokes {
			if len(st.Points32) != 32 {
				t.Errorf("kanji %q stroke %d has %d points, want 32", ch, st.Index, len(st.Points32))
			}
		}
	}

	// Verify expanded N2/N1 grammar search
	for _, gramQ := range []string{"にもかかわらず", "ならでは"} {
		res, err := repo.Search(ctx, "grammar", gramQ, "auto", "", "", nil, 10)
		if err != nil {
			t.Fatalf("Search(grammar, %q) failed: %v", gramQ, err)
		}
		if len(res.GrammarItems) == 0 {
			t.Errorf("expected expanded grammar hits for %q, got 0", gramQ)
		}
	}
}

func TestDictBatchPreviewPrivateCacheAndInputCaps(t *testing.T) {
	repo, _ := setupTestDictRepo(t)
	ctx := context.Background()

	// 1. LookupTermPreviewsBatch resolves multiple terms in one batch query with zero conjugation enrichment
	previews, err := repo.LookupTermPreviewsBatch(ctx, []string{"勉強", "食べる", "にほんご", "存在しない語"})
	if err != nil {
		t.Fatalf("LookupTermPreviewsBatch: %v", err)
	}
	if previews["勉強"] == nil || previews["食べる"] == nil {
		t.Fatalf("expected 勉強 and 食べる in batch previews, got %+v", previews)
	}
	if len(previews["食べる"].Conjugations) != 0 {
		t.Fatalf("batch preview must skip conjugation enrichment")
	}

	// 2. HTTP Handler: private, no-store on /reading/{slug} & /jlpt/{id}
	h := dict.NewHandler(repo)
	router := h.Routes()

	readingListRec := httptest.NewRecorder()
	router.ServeHTTP(readingListRec, httptest.NewRequest(http.MethodGet, "/reading", nil))
	var articles []struct {
		Slug string `json:"slug"`
	}
	_ = json.Unmarshal(readingListRec.Body.Bytes(), &articles)
	if len(articles) == 0 {
		t.Fatalf("expected seeded reading articles")
	}
	artRec := httptest.NewRecorder()
	router.ServeHTTP(artRec, httptest.NewRequest(http.MethodGet, "/reading/"+articles[0].Slug, nil))
	if artRec.Code != http.StatusOK || artRec.Header().Get("Cache-Control") != "private, no-store" {
		t.Fatalf("/reading/{slug} status=%d Cache-Control=%q, want 200 private, no-store", artRec.Code, artRec.Header().Get("Cache-Control"))
	}

	jlptListRec := httptest.NewRecorder()
	router.ServeHTTP(jlptListRec, httptest.NewRequest(http.MethodGet, "/jlpt", nil))
	var exams []struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(jlptListRec.Body.Bytes(), &exams)
	if len(exams) == 0 {
		t.Fatalf("expected seeded JLPT exams")
	}
	exRec := httptest.NewRecorder()
	router.ServeHTTP(exRec, httptest.NewRequest(http.MethodGet, "/jlpt/"+exams[0].ID, nil))
	if exRec.Code != http.StatusOK || exRec.Header().Get("Cache-Control") != "private, no-store" {
		t.Fatalf("/jlpt/{id} status=%d Cache-Control=%q, want 200 private, no-store", exRec.Code, exRec.Header().Get("Cache-Control"))
	}
}

