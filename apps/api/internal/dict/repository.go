package dict

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
	_ "modernc.org/sqlite"
)

// SeedCorpus holds the complete normalized Milestone 1 open-data corpus.
type SeedCorpus struct {
	Vocab           []contracts.VocabEntry             `json:"vocab"`
	Kanji           []contracts.KanjiEntry             `json:"kanji"`
	Radicals        []contracts.Radical214             `json:"radicals"`
	Grammar         []contracts.GrammarEntry           `json:"grammar"`
	GrammarClusters []contracts.GrammarContrastCluster `json:"grammarClusters"`
	Examples        []contracts.ExampleSentence        `json:"examples"`
	Reading         []contracts.ReadingArticle         `json:"reading"`
	JlptExams       []contracts.JlptExam               `json:"jlptExams"`
}

// SeedStats summarizes record counts compiled into duro_dict.db and static bundles.
type SeedStats struct {
	VocabCount           int
	KanjiCount           int
	RadicalCount         int
	GrammarCount         int
	GrammarClusterCount  int
	PhoneticFamilyCount  int
	ExampleCount         int
	ReadingArticleCount  int
	JlptExamCount        int
}

// CoreSeedWebBundle is exported to apps/web/static/data/core-seed.json for < 3ms Web Worker search.
type CoreSeedWebBundle struct {
	Version   string                     `json:"version"`
	Hits      []contracts.OmniSuggestItem `json:"hits"`
	Vocab     []contracts.VocabEntry     `json:"vocab"`
	Kanji     []contracts.KanjiEntry     `json:"kanji"`
	Grammar   []contracts.GrammarEntry   `json:"grammar"`
	Examples  []contracts.ExampleSentence `json:"examples"`
	Radicals  []contracts.Radical214     `json:"radicals"`
}

// KanjiVGBundleItem embeds KanjiVGData alongside Sino-Vietnamese metadata for 1-vs-N handwriting worker.
type KanjiVGBundleItem struct {
	contracts.KanjiVGData
	SinoVietnamese string `json:"sinoVietnamese,omitempty"`
	MeaningVi      string `json:"meaningVi,omitempty"`
	JlptLevel      string `json:"jlptLevel,omitempty"`
}

// ResolveSeedDir locates the directory containing vocab.json across common working directories.
func ResolveSeedDir(seedDir string) (string, error) {
	candidates := make([]string, 0, 8)
	if strings.TrimSpace(seedDir) != "" {
		candidates = append(candidates, seedDir)
	}
	candidates = append(candidates,
		"data/seed",
		"apps/api/data/seed",
		"../data/seed",
		"../../data/seed",
		"../../../data/seed",
		"seed/m1-curated",
		"apps/api/seed/m1-curated",
	)

	for _, c := range candidates {
		vocabPath := filepath.Join(c, "vocab.json")
		if info, err := os.Stat(vocabPath); err == nil && !info.IsDir() {
			abs, err := filepath.Abs(c)
			if err == nil {
				return abs, nil
			}
			return c, nil
		}
	}
	return "", fmt.Errorf("dict.ResolveSeedDir: could not find vocab.json in %q or standard seed paths", seedDir)
}

func readSeedJSONFile[T any](dir, filename string) (T, error) {
	var out T
	fullPath := filepath.Join(dir, filename)
	raw, err := os.ReadFile(fullPath)
	if err != nil {
		return out, fmt.Errorf("read %s: %w", fullPath, err)
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return out, fmt.Errorf("decode %s: %w", fullPath, err)
	}
	return out, nil
}

// LoadAndNormalizeCorpus reads all JSON seed files from seedDir, interpolates 32-point
// KanjiVG vectors from SVG paths, and enriches cross-referenced RubySegments & KanjiBreakdown.
func LoadAndNormalizeCorpus(seedDir string) (*SeedCorpus, error) {
	resolvedDir, err := ResolveSeedDir(seedDir)
	if err != nil {
		return nil, err
	}

	radicals, err := readSeedJSONFile[[]contracts.Radical214](resolvedDir, "radicals.json")
	if err != nil {
		return nil, err
	}
	kanjiList, err := readSeedJSONFile[[]contracts.KanjiEntry](resolvedDir, "kanji.json")
	if err != nil {
		return nil, err
	}
	vocabList, err := readSeedJSONFile[[]contracts.VocabEntry](resolvedDir, "vocab.json")
	if err != nil {
		return nil, err
	}
	grammarList, err := readSeedJSONFile[[]contracts.GrammarEntry](resolvedDir, "grammar.json")
	if err != nil {
		return nil, err
	}
	clusters, err := readSeedJSONFile[[]contracts.GrammarContrastCluster](resolvedDir, "grammar_clusters.json")
	if err != nil {
		return nil, err
	}
	examples, err := readSeedJSONFile[[]contracts.ExampleSentence](resolvedDir, "examples.json")
	if err != nil {
		return nil, err
	}
	readingList, err := readSeedJSONFile[[]contracts.ReadingArticle](resolvedDir, "reading.json")
	if err != nil {
		return nil, err
	}
	exams, err := readSeedJSONFile[[]contracts.JlptExam](resolvedDir, "jlpt_exams.json")
	if err != nil {
		return nil, err
	}

	kanjiByChar := make(map[string]contracts.KanjiEntry, len(kanjiList))

	// 1. Normalize Kanji & interpolate exact 32 equidistant points from SVG paths
	for i := range kanjiList {
		k := &kanjiList[i]
		r, _ := utf8.DecodeRuneInString(k.Char)
		if k.UnicodeHex == "" && r != utf8.RuneError {
			k.UnicodeHex = fmt.Sprintf("%05x", r)
		}
		if k.KanjiVG != nil {
			k.KanjiVG.Char = k.Char
			if k.KanjiVG.UnicodeHex == "" {
				k.KanjiVG.UnicodeHex = k.UnicodeHex
			}
			k.KanjiVG.ViewBoxSize = 109
			for si := range k.KanjiVG.Strokes {
				st := &k.KanjiVG.Strokes[si]
				st.Index = si + 1
				pts32, arcLen, corners, detectedHane, err := InterpolateSVGPath32(st.SvgPath)
				if err != nil {
					return nil, fmt.Errorf("kanji %s stroke %d SVG interpolation failed: %w", k.Char, st.Index, err)
				}
				st.Points32 = pts32
				st.ArcLength = arcLen
				if len(st.CornerIndices) == 0 && len(corners) > 0 {
					st.CornerIndices = corners
				}
				if detectedHane {
					st.HasHaneHook = true
				}
			}
			k.KanjiVG.StrokeCount = len(k.KanjiVG.Strokes)
			if k.StrokeCount == 0 {
				k.StrokeCount = k.KanjiVG.StrokeCount
			}
		}
		kanjiByChar[k.Char] = *k
	}

	// 2. Normalize Vocab entries
	for i := range vocabList {
		v := &vocabList[i]
		if v.Romaji == "" {
			v.Romaji = HiraganaToRomaji(v.KanaReading)
		}
		if v.RubyNotation == "" {
			if v.KanjiHeadword != v.KanaReading && len(ExtractKanjiChars(v.KanjiHeadword)) > 0 {
				v.RubyNotation = fmt.Sprintf("[%s]{%s}", v.KanjiHeadword, v.KanaReading)
			} else {
				v.RubyNotation = v.KanjiHeadword
			}
		}
		if len(v.RubySegments) == 0 {
			v.RubySegments = ParseRubyNotation(v.RubyNotation)
		}
		if len(v.KanjiBreakdown) == 0 {
			for _, ch := range ExtractKanjiChars(v.KanjiHeadword) {
				if ke, ok := kanjiByChar[ch]; ok {
					v.KanjiBreakdown = append(v.KanjiBreakdown, contracts.KanjiMiniCard{
						Char:           ke.Char,
						SinoVietnamese: ke.SinoVietnamese,
						MeaningVi:      ke.MeaningVi,
						JlptLevel:      ke.JlptLevel,
						StrokeCount:    ke.StrokeCount,
					})
				}
			}
		}
		for si := range v.SensesVi {
			if v.SensesVi[si].Index == 0 {
				v.SensesVi[si].Index = si + 1
			}
			for ei := range v.SensesVi[si].Examples {
				ex := &v.SensesVi[si].Examples[ei]
				if ex.JpText == "" && ex.JpRuby != "" {
					ex.JpText = StripRubyNotation(ex.JpRuby)
				}
			}
		}
	}

	// 3. Normalize Examples & Reading Sentences
	for i := range examples {
		ex := &examples[i]
		if ex.JpText == "" && ex.JpRuby != "" {
			ex.JpText = StripRubyNotation(ex.JpRuby)
		}
	}
	for i := range readingList {
		art := &readingList[i]
		for si := range art.Sentences {
			sent := &art.Sentences[si]
			if sent.Index == 0 {
				sent.Index = si + 1
			}
			if len(sent.RubySegments) == 0 && sent.JpRuby != "" {
				sent.RubySegments = ParseRubyNotation(sent.JpRuby)
			}
		}
	}

	return &SeedCorpus{
		Vocab:           vocabList,
		Kanji:           kanjiList,
		Radicals:        radicals,
		Grammar:         grammarList,
		GrammarClusters: clusters,
		Examples:        examples,
		Reading:         readingList,
		JlptExams:       exams,
	}, nil
}

const dictSchemaDDL = `
PRAGMA page_size = 4096;
PRAGMA journal_mode = OFF;
PRAGMA synchronous = OFF;

CREATE TABLE vocab_entries (
	id              TEXT PRIMARY KEY,
	kanji_headword  TEXT NOT NULL,
	kana_reading    TEXT NOT NULL,
	romaji_norm     TEXT NOT NULL,
	sino_vietnamese TEXT NOT NULL,
	sino_vi_folded  TEXT NOT NULL,
	jlpt_level      TEXT NOT NULL,
	freq_rank       INTEGER NOT NULL,
	pos_group       TEXT NOT NULL,
	short_gloss_vi  TEXT NOT NULL,
	gloss_vi_folded TEXT NOT NULL,
	has_jaja        INTEGER NOT NULL DEFAULT 0,
	payload_json    TEXT NOT NULL
);

CREATE INDEX idx_vocab_headword ON vocab_entries(kanji_headword, freq_rank);
CREATE INDEX idx_vocab_kana     ON vocab_entries(kana_reading, freq_rank);
CREATE INDEX idx_vocab_romaji   ON vocab_entries(romaji_norm, freq_rank);
CREATE INDEX idx_vocab_sino     ON vocab_entries(sino_vi_folded, freq_rank);
CREATE INDEX idx_vocab_jlpt     ON vocab_entries(jlpt_level, freq_rank);

CREATE VIRTUAL TABLE vocab_fts_ja USING fts5(
	entry_id UNINDEXED,
	kanji_headword,
	kana_reading,
	senses_ja_text,
	tokenize = 'trigram'
);

CREATE VIRTUAL TABLE vocab_fts_vi USING fts5(
	entry_id UNINDEXED,
	sino_vietnamese,
	sino_vi_folded,
	gloss_vi,
	gloss_vi_folded,
	tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TABLE kanji_entries (
	char                TEXT PRIMARY KEY,
	unicode_hex         TEXT NOT NULL,
	sino_vietnamese     TEXT NOT NULL,
	sino_vi_folded      TEXT NOT NULL,
	meaning_vi          TEXT NOT NULL,
	meaning_vi_folded   TEXT NOT NULL,
	onyomi_hira         TEXT NOT NULL,
	kunyomi_hira        TEXT NOT NULL,
	readings_romaji     TEXT NOT NULL,
	jlpt_level          TEXT NOT NULL,
	stroke_count        INTEGER NOT NULL,
	freq_rank           INTEGER NOT NULL,
	radical             TEXT NOT NULL,
	radicals_search     TEXT NOT NULL,
	phonetic_cluster_id TEXT NOT NULL,
	payload_json        TEXT NOT NULL
);

CREATE INDEX idx_kanji_sino   ON kanji_entries(sino_vi_folded, freq_rank);
CREATE INDEX idx_kanji_jlpt   ON kanji_entries(jlpt_level, freq_rank);
CREATE INDEX idx_kanji_stroke ON kanji_entries(stroke_count, freq_rank);

CREATE VIRTUAL TABLE kanji_fts_vi USING fts5(
	char UNINDEXED,
	sino_vi_folded,
	meaning_vi_folded,
	readings_romaji,
	tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TABLE radicals (
	number          INTEGER PRIMARY KEY,
	char            TEXT NOT NULL,
	stroke_count    INTEGER NOT NULL,
	sino_vi_folded  TEXT NOT NULL,
	payload_json    TEXT NOT NULL
);

CREATE TABLE phonetic_families (
	cluster_id   TEXT PRIMARY KEY,
	sort_order   INTEGER NOT NULL,
	payload_json TEXT NOT NULL
);

CREATE TABLE grammar_entries (
	id                 TEXT PRIMARY KEY,
	title              TEXT NOT NULL,
	title_clean        TEXT NOT NULL,
	jlpt_level         TEXT NOT NULL,
	function_axis      TEXT NOT NULL,
	meaning_vi         TEXT NOT NULL,
	meaning_vi_folded  TEXT NOT NULL,
	explanation_folded TEXT NOT NULL,
	sort_order         INTEGER NOT NULL,
	payload_json       TEXT NOT NULL
);

CREATE INDEX idx_grammar_jlpt ON grammar_entries(jlpt_level, sort_order);
CREATE INDEX idx_grammar_axis ON grammar_entries(function_axis, sort_order);

CREATE VIRTUAL TABLE grammar_fts USING fts5(
	grammar_id UNINDEXED,
	title_clean,
	meaning_vi,
	meaning_vi_folded,
	explanation_folded,
	tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TABLE grammar_clusters (
	id           TEXT PRIMARY KEY,
	axis_code    TEXT NOT NULL,
	sort_order   INTEGER NOT NULL,
	payload_json TEXT NOT NULL
);

CREATE TABLE example_sentences (
	id           TEXT PRIMARY KEY,
	jp_text      TEXT NOT NULL,
	vi_text      TEXT NOT NULL,
	vi_folded    TEXT NOT NULL,
	jlpt_level   TEXT NOT NULL,
	sort_order   INTEGER NOT NULL,
	payload_json TEXT NOT NULL
);

CREATE INDEX idx_examples_jlpt ON example_sentences(jlpt_level, sort_order);

CREATE VIRTUAL TABLE examples_fts_ja USING fts5(
	example_id UNINDEXED,
	jp_text,
	tokenize = 'trigram'
);

CREATE VIRTUAL TABLE examples_fts_vi USING fts5(
	example_id UNINDEXED,
	vi_text,
	vi_folded,
	tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TABLE reading_articles (
	id              TEXT PRIMARY KEY,
	slug            TEXT NOT NULL UNIQUE,
	difficulty_tier TEXT NOT NULL,
	jlpt_level      TEXT NOT NULL,
	sort_order      INTEGER NOT NULL,
	payload_json    TEXT NOT NULL
);

CREATE TABLE jlpt_exams (
	id           TEXT PRIMARY KEY,
	level        TEXT NOT NULL,
	exam_type    TEXT NOT NULL,
	sort_order   INTEGER NOT NULL,
	payload_json TEXT NOT NULL
);
`

// BuildSeedDB compiles seedDir/*.json into an optimized, immutable SQLite FTS5 duro_dict.db file atomically.
func BuildSeedDB(dbPath, seedDir string) (*SeedCorpus, *SeedStats, error) {
	corpus, err := LoadAndNormalizeCorpus(seedDir)
	if err != nil {
		return nil, nil, err
	}

	absDB, err := filepath.Abs(dbPath)
	if err != nil {
		return nil, nil, fmt.Errorf("resolve dbPath: %w", err)
	}
	if err := os.MkdirAll(filepath.Dir(absDB), 0o755); err != nil {
		return nil, nil, fmt.Errorf("mkdir db dir: %w", err)
	}

	tmpPath := fmt.Sprintf("%s.tmp.%d", absDB, os.Getpid())
	_ = os.Remove(tmpPath)
	defer func() { _ = os.Remove(tmpPath) }()

	db, err := sql.Open("sqlite", tmpPath)
	if err != nil {
		return nil, nil, fmt.Errorf("open temp sqlite: %w", err)
	}
	db.SetMaxOpenConns(1)

	if _, err := db.Exec(dictSchemaDDL); err != nil {
		_ = db.Close()
		return nil, nil, fmt.Errorf("apply dict schema DDL: %w", err)
	}

	tx, err := db.Begin()
	if err != nil {
		_ = db.Close()
		return nil, nil, fmt.Errorf("begin seed tx: %w", err)
	}

	// Build radical lookup maps so Kanji radical filtering works across canonical & variant glyphs
	kanjiExtraRadicals := make(map[string][]string)
	radicalVariants := make(map[string][]string)
	stmtRad, err := tx.Prepare(`INSERT INTO radicals(number, char, stroke_count, sino_vi_folded, payload_json) VALUES (?, ?, ?, ?, ?)`)
	if err != nil {
		_ = tx.Rollback()
		_ = db.Close()
		return nil, nil, err
	}
	for _, rad := range corpus.Radicals {
		payload, _ := json.Marshal(rad)
		if _, err := stmtRad.Exec(rad.Number, rad.Char, rad.StrokeCount, FoldVietnamese(rad.SinoVi+" "+rad.NameVi), string(payload)); err != nil {
			_ = stmtRad.Close()
			_ = tx.Rollback()
			_ = db.Close()
			return nil, nil, fmt.Errorf("insert radical %s: %w", rad.Char, err)
		}
		allForms := append([]string{rad.Char}, rad.Variants...)
		for _, f := range allForms {
			radicalVariants[f] = allForms
		}
		for _, sk := range rad.SampleKanji {
			kanjiExtraRadicals[sk] = append(kanjiExtraRadicals[sk], allForms...)
		}
	}
	_ = stmtRad.Close()

	// Insert Kanji + collect Phonetic Families
	phoneticMap := make(map[string]contracts.PhoneticFamilyRef)
	var phoneticOrder []string

	stmtKanji, err := tx.Prepare(`INSERT INTO kanji_entries(
		char, unicode_hex, sino_vietnamese, sino_vi_folded, meaning_vi, meaning_vi_folded,
		onyomi_hira, kunyomi_hira, readings_romaji, jlpt_level, stroke_count, freq_rank,
		radical, radicals_search, phonetic_cluster_id, payload_json
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
	if err != nil {
		_ = tx.Rollback()
		_ = db.Close()
		return nil, nil, err
	}
	stmtKanjiFTS, err := tx.Prepare(`INSERT INTO kanji_fts_vi(char, sino_vi_folded, meaning_vi_folded, readings_romaji) VALUES (?, ?, ?, ?)`)
	if err != nil {
		_ = stmtKanji.Close()
		_ = tx.Rollback()
		_ = db.Close()
		return nil, nil, err
	}

	for idx, k := range corpus.Kanji {
		freq := k.FreqRank
		if freq <= 0 {
			freq = idx + 1
		}
		var onHiraList, kunHiraList, romList []string
		for _, on := range k.Onyomi {
			clean := strings.Trim(KatakanaToHiragana(on), ".- ")
			onHiraList = append(onHiraList, clean)
			romList = append(romList, HiraganaToRomaji(clean))
		}
		for _, kun := range k.Kunyomi {
			clean := strings.ReplaceAll(KatakanaToHiragana(kun), ".", "")
			clean = strings.Trim(clean, "- ")
			kunHiraList = append(kunHiraList, clean)
			romList = append(romList, HiraganaToRomaji(clean))
		}

		// Build radical token set "|rad1|rad2|comp1|..."
		radSet := make(map[string]struct{})
		addRad := func(tok string) {
			if tok == "" {
				return
			}
			radSet[tok] = struct{}{}
			for _, v := range radicalVariants[tok] {
				radSet[v] = struct{}{}
			}
		}
		addRad(k.Radical)
		addRad(k.Char)
		for _, comp := range k.Components {
			addRad(comp.Part)
		}
		for _, ex := range kanjiExtraRadicals[k.Char] {
			addRad(ex)
		}
		var radTokens []string
		for tok := range radSet {
			radTokens = append(radTokens, tok)
		}
		sort.Strings(radTokens)
		radSearch := "|" + strings.Join(radTokens, "|") + "|"

		clusterID := ""
		if k.PhoneticFamily != nil && k.PhoneticFamily.ClusterID != "" {
			clusterID = k.PhoneticFamily.ClusterID
			if _, seen := phoneticMap[clusterID]; !seen {
				phoneticMap[clusterID] = *k.PhoneticFamily
				phoneticOrder = append(phoneticOrder, clusterID)
			}
		}

		sinoFolded := FoldVietnamese(k.SinoVietnamese)
		meaningFolded := FoldVietnamese(k.MeaningVi)
		readingsRom := strings.Join(romList, " ")
		payload, _ := json.Marshal(k)

		if _, err := stmtKanji.Exec(
			k.Char, k.UnicodeHex, k.SinoVietnamese, sinoFolded, k.MeaningVi, meaningFolded,
			strings.Join(onHiraList, " "), strings.Join(kunHiraList, " "), readingsRom,
			strings.ToUpper(k.JlptLevel), k.StrokeCount, freq,
			k.Radical, radSearch, clusterID, string(payload),
		); err != nil {
			_ = stmtKanjiFTS.Close()
			_ = stmtKanji.Close()
			_ = tx.Rollback()
			_ = db.Close()
			return nil, nil, fmt.Errorf("insert kanji %s: %w", k.Char, err)
		}
		if _, err := stmtKanjiFTS.Exec(k.Char, sinoFolded, meaningFolded, readingsRom); err != nil {
			_ = stmtKanjiFTS.Close()
			_ = stmtKanji.Close()
			_ = tx.Rollback()
			_ = db.Close()
			return nil, nil, err
		}
	}
	_ = stmtKanjiFTS.Close()
	_ = stmtKanji.Close()

	stmtPhon, err := tx.Prepare(`INSERT INTO phonetic_families(cluster_id, sort_order, payload_json) VALUES (?, ?, ?)`)
	if err != nil {
		_ = tx.Rollback()
		_ = db.Close()
		return nil, nil, err
	}
	for i, cid := range phoneticOrder {
		pf := phoneticMap[cid]
		payload, _ := json.Marshal(pf)
		if _, err := stmtPhon.Exec(cid, i+1, string(payload)); err != nil {
			_ = stmtPhon.Close()
			_ = tx.Rollback()
			_ = db.Close()
			return nil, nil, err
		}
	}
	_ = stmtPhon.Close()

	// Insert Vocab + FTS5 JA (trigram) + FTS5 VI (unicode61)
	stmtVocab, err := tx.Prepare(`INSERT INTO vocab_entries(
		id, kanji_headword, kana_reading, romaji_norm, sino_vietnamese, sino_vi_folded,
		jlpt_level, freq_rank, pos_group, short_gloss_vi, gloss_vi_folded, has_jaja, payload_json
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
	if err != nil {
		_ = tx.Rollback()
		_ = db.Close()
		return nil, nil, err
	}
	stmtVocabJA, err := tx.Prepare(`INSERT INTO vocab_fts_ja(entry_id, kanji_headword, kana_reading, senses_ja_text) VALUES (?, ?, ?, ?)`)
	if err != nil {
		_ = stmtVocab.Close()
		_ = tx.Rollback()
		_ = db.Close()
		return nil, nil, err
	}
	stmtVocabVI, err := tx.Prepare(`INSERT INTO vocab_fts_vi(entry_id, sino_vietnamese, sino_vi_folded, gloss_vi, gloss_vi_folded) VALUES (?, ?, ?, ?, ?)`)
	if err != nil {
		_ = stmtVocabJA.Close()
		_ = stmtVocab.Close()
		_ = tx.Rollback()
		_ = db.Close()
		return nil, nil, err
	}

	for idx, v := range corpus.Vocab {
		freq := v.FreqRank
		if freq <= 0 {
			freq = idx + 1
		}
		var allGlosses []string
		shortGloss := ""
		for _, s := range v.SensesVi {
			if shortGloss == "" && len(s.GlossesVi) > 0 {
				shortGloss = strings.Join(s.GlossesVi, "; ")
			}
			allGlosses = append(allGlosses, s.GlossesVi...)
			if s.UsageNoteVi != "" {
				allGlosses = append(allGlosses, s.UsageNoteVi)
			}
		}
		fullGlossVi := strings.Join(allGlosses, " ; ")
		glossFolded := FoldVietnamese(fullGlossVi)
		sinoFolded := FoldVietnamese(v.SinoVietnamese)
		romNorm := strings.ToLower(strings.TrimSpace(v.Romaji))
		if romNorm == "" {
			romNorm = HiraganaToRomaji(v.KanaReading)
		}
		hasJaJa := 0
		if len(v.SensesJa) > 0 {
			hasJaJa = 1
		}
		payload, _ := json.Marshal(v)

		if _, err := stmtVocab.Exec(
			v.ID, v.KanjiHeadword, v.KanaReading, romNorm,
			v.SinoVietnamese, sinoFolded, strings.ToUpper(v.JlptLevel),
			freq, v.PosGroup, shortGloss, glossFolded, hasJaJa, string(payload),
		); err != nil {
			_ = stmtVocabVI.Close()
			_ = stmtVocabJA.Close()
			_ = stmtVocab.Close()
			_ = tx.Rollback()
			_ = db.Close()
			return nil, nil, fmt.Errorf("insert vocab %s: %w", v.ID, err)
		}
		if _, err := stmtVocabJA.Exec(v.ID, v.KanjiHeadword, v.KanaReading, strings.Join(v.SensesJa, " ")); err != nil {
			_ = stmtVocabVI.Close()
			_ = stmtVocabJA.Close()
			_ = stmtVocab.Close()
			_ = tx.Rollback()
			_ = db.Close()
			return nil, nil, err
		}
		if _, err := stmtVocabVI.Exec(v.ID, v.SinoVietnamese, sinoFolded, fullGlossVi, glossFolded); err != nil {
			_ = stmtVocabVI.Close()
			_ = stmtVocabJA.Close()
			_ = stmtVocab.Close()
			_ = tx.Rollback()
			_ = db.Close()
			return nil, nil, err
		}
	}
	_ = stmtVocabVI.Close()
	_ = stmtVocabJA.Close()
	_ = stmtVocab.Close()

	// Insert Grammar & Clusters
	stmtGram, err := tx.Prepare(`INSERT INTO grammar_entries(
		id, title, title_clean, jlpt_level, function_axis, meaning_vi, meaning_vi_folded, explanation_folded, sort_order, payload_json
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
	if err != nil {
		_ = tx.Rollback()
		_ = db.Close()
		return nil, nil, err
	}
	stmtGramFTS, err := tx.Prepare(`INSERT INTO grammar_fts(grammar_id, title_clean, meaning_vi, meaning_vi_folded, explanation_folded) VALUES (?, ?, ?, ?, ?)`)
	if err != nil {
		_ = stmtGram.Close()
		_ = tx.Rollback()
		_ = db.Close()
		return nil, nil, err
	}
	for i, g := range corpus.Grammar {
		titleClean := cleanGrammarTitle(g.Title)
		meaningFolded := FoldVietnamese(g.MeaningVi)
		explFolded := FoldVietnamese(g.ExplanationVi + " " + g.FunctionLabelVi)
		payload, _ := json.Marshal(g)
		if _, err := stmtGram.Exec(
			g.ID, g.Title, titleClean, strings.ToUpper(g.JlptLevel),
			g.FunctionAxis, g.MeaningVi, meaningFolded, explFolded, i+1, string(payload),
		); err != nil {
			_ = stmtGramFTS.Close()
			_ = stmtGram.Close()
			_ = tx.Rollback()
			_ = db.Close()
			return nil, nil, fmt.Errorf("insert grammar %s: %w", g.ID, err)
		}
		if _, err := stmtGramFTS.Exec(g.ID, titleClean+" "+HiraganaToRomaji(titleClean), g.MeaningVi, meaningFolded, explFolded); err != nil {
			_ = stmtGramFTS.Close()
			_ = stmtGram.Close()
			_ = tx.Rollback()
			_ = db.Close()
			return nil, nil, err
		}
	}
	_ = stmtGramFTS.Close()
	_ = stmtGram.Close()

	stmtCluster, err := tx.Prepare(`INSERT INTO grammar_clusters(id, axis_code, sort_order, payload_json) VALUES (?, ?, ?, ?)`)
	if err != nil {
		_ = tx.Rollback()
		_ = db.Close()
		return nil, nil, err
	}
	for i, cl := range corpus.GrammarClusters {
		payload, _ := json.Marshal(cl)
		if _, err := stmtCluster.Exec(cl.ID, cl.AxisCode, i+1, string(payload)); err != nil {
			_ = stmtCluster.Close()
			_ = tx.Rollback()
			_ = db.Close()
			return nil, nil, err
		}
	}
	_ = stmtCluster.Close()

	// Insert Examples
	stmtEx, err := tx.Prepare(`INSERT INTO example_sentences(id, jp_text, vi_text, vi_folded, jlpt_level, sort_order, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?)`)
	if err != nil {
		_ = tx.Rollback()
		_ = db.Close()
		return nil, nil, err
	}
	stmtExJA, err := tx.Prepare(`INSERT INTO examples_fts_ja(example_id, jp_text) VALUES (?, ?)`)
	if err != nil {
		_ = stmtEx.Close()
		_ = tx.Rollback()
		_ = db.Close()
		return nil, nil, err
	}
	stmtExVI, err := tx.Prepare(`INSERT INTO examples_fts_vi(example_id, vi_text, vi_folded) VALUES (?, ?, ?)`)
	if err != nil {
		_ = stmtExJA.Close()
		_ = stmtEx.Close()
		_ = tx.Rollback()
		_ = db.Close()
		return nil, nil, err
	}
	for i, ex := range corpus.Examples {
		viFolded := FoldVietnamese(ex.ViText)
		payload, _ := json.Marshal(ex)
		if _, err := stmtEx.Exec(ex.ID, ex.JpText, ex.ViText, viFolded, strings.ToUpper(ex.JlptLevel), i+1, string(payload)); err != nil {
			_ = stmtExVI.Close()
			_ = stmtExJA.Close()
			_ = stmtEx.Close()
			_ = tx.Rollback()
			_ = db.Close()
			return nil, nil, fmt.Errorf("insert example %s: %w", ex.ID, err)
		}
		if _, err := stmtExJA.Exec(ex.ID, ex.JpText); err != nil {
			_ = stmtExVI.Close()
			_ = stmtExJA.Close()
			_ = stmtEx.Close()
			_ = tx.Rollback()
			_ = db.Close()
			return nil, nil, err
		}
		if _, err := stmtExVI.Exec(ex.ID, ex.ViText, viFolded); err != nil {
			_ = stmtExVI.Close()
			_ = stmtExJA.Close()
			_ = stmtEx.Close()
			_ = tx.Rollback()
			_ = db.Close()
			return nil, nil, err
		}
	}
	_ = stmtExVI.Close()
	_ = stmtExJA.Close()
	_ = stmtEx.Close()

	// Insert Reading Articles
	stmtRead, err := tx.Prepare(`INSERT INTO reading_articles(id, slug, difficulty_tier, jlpt_level, sort_order, payload_json) VALUES (?, ?, ?, ?, ?, ?)`)
	if err != nil {
		_ = tx.Rollback()
		_ = db.Close()
		return nil, nil, err
	}
	for i, art := range corpus.Reading {
		payload, _ := json.Marshal(art)
		if _, err := stmtRead.Exec(art.ID, art.Slug, art.DifficultyTier, strings.ToUpper(art.JlptLevel), i+1, string(payload)); err != nil {
			_ = stmtRead.Close()
			_ = tx.Rollback()
			_ = db.Close()
			return nil, nil, err
		}
	}
	_ = stmtRead.Close()

	// Insert JLPT Exams
	stmtExam, err := tx.Prepare(`INSERT INTO jlpt_exams(id, level, exam_type, sort_order, payload_json) VALUES (?, ?, ?, ?, ?)`)
	if err != nil {
		_ = tx.Rollback()
		_ = db.Close()
		return nil, nil, err
	}
	for i, ex := range corpus.JlptExams {
		payload, _ := json.Marshal(ex)
		if _, err := stmtExam.Exec(ex.ID, strings.ToUpper(ex.Level), ex.ExamType, i+1, string(payload)); err != nil {
			_ = stmtExam.Close()
			_ = tx.Rollback()
			_ = db.Close()
			return nil, nil, err
		}
	}
	_ = stmtExam.Close()

	if err := tx.Commit(); err != nil {
		_ = db.Close()
		return nil, nil, fmt.Errorf("commit seed tx: %w", err)
	}

	// Optimize all FTS5 B-trees, run ANALYZE and compact via VACUUM
	optimizeStmts := []string{
		`INSERT INTO vocab_fts_ja(vocab_fts_ja) VALUES('optimize')`,
		`INSERT INTO vocab_fts_vi(vocab_fts_vi) VALUES('optimize')`,
		`INSERT INTO kanji_fts_vi(kanji_fts_vi) VALUES('optimize')`,
		`INSERT INTO grammar_fts(grammar_fts) VALUES('optimize')`,
		`INSERT INTO examples_fts_ja(examples_fts_ja) VALUES('optimize')`,
		`INSERT INTO examples_fts_vi(examples_fts_vi) VALUES('optimize')`,
		`PRAGMA analysis_limit = 1000`,
		`ANALYZE`,
		`VACUUM`,
	}
	for _, q := range optimizeStmts {
		if _, err := db.Exec(q); err != nil {
			_ = db.Close()
			return nil, nil, fmt.Errorf("optimize step %q: %w", q, err)
		}
	}

	if err := db.Close(); err != nil {
		return nil, nil, fmt.Errorf("close temp db: %w", err)
	}

	if err := os.Rename(tmpPath, absDB); err != nil {
		return nil, nil, fmt.Errorf("atomic rename seed db to %s: %w", absDB, err)
	}

	stats := &SeedStats{
		VocabCount:          len(corpus.Vocab),
		KanjiCount:          len(corpus.Kanji),
		RadicalCount:        len(corpus.Radicals),
		GrammarCount:        len(corpus.Grammar),
		GrammarClusterCount: len(corpus.GrammarClusters),
		PhoneticFamilyCount: len(phoneticOrder),
		ExampleCount:        len(corpus.Examples),
		ReadingArticleCount: len(corpus.Reading),
		JlptExamCount:       len(corpus.JlptExams),
	}
	return corpus, stats, nil
}

// ExportWebStaticBundles writes core-seed.json and kanjivg-bundle.json into webStaticDataDir.
func ExportWebStaticBundles(corpus *SeedCorpus, webStaticDataDir string) error {
	if err := os.MkdirAll(webStaticDataDir, 0o755); err != nil {
		return fmt.Errorf("mkdir web static data dir: %w", err)
	}

	hits := make([]contracts.OmniSuggestItem, 0, len(corpus.Vocab)+len(corpus.Kanji)+len(corpus.Grammar))
	for _, v := range corpus.Vocab {
		shortMeaning := ""
		if len(v.SensesVi) > 0 && len(v.SensesVi[0].GlossesVi) > 0 {
			shortMeaning = strings.Join(v.SensesVi[0].GlossesVi, "; ")
		}
		hits = append(hits, contracts.OmniSuggestItem{
			ID:             v.ID,
			Type:           "vocab",
			Headword:       v.KanjiHeadword,
			Reading:        v.KanaReading,
			SinoVietnamese: v.SinoVietnamese,
			JlptLevel:      v.JlptLevel,
			ShortMeaningVi: shortMeaning,
		})
	}
	for _, k := range corpus.Kanji {
		reading := strings.Join(append(append([]string{}, k.Onyomi...), k.Kunyomi...), "・")
		hits = append(hits, contracts.OmniSuggestItem{
			ID:             k.Char,
			Type:           "kanji",
			Headword:       k.Char,
			Reading:        reading,
			SinoVietnamese: k.SinoVietnamese,
			JlptLevel:      k.JlptLevel,
			ShortMeaningVi: k.MeaningVi,
		})
	}
	for _, g := range corpus.Grammar {
		hits = append(hits, contracts.OmniSuggestItem{
			ID:             g.ID,
			Type:           "grammar",
			Headword:       g.Title,
			Reading:        cleanGrammarTitle(g.Title),
			JlptLevel:      g.JlptLevel,
			ShortMeaningVi: g.MeaningVi,
		})
	}

	// Keep SVG paths & partGroup in core-seed.json for instant KanjiDetailCard previews,
	// while avoiding 3.2MB duplication of pre-interpolated 32-point vectors already shipped in kanjivg-bundle.json.
	coreKanji := make([]contracts.KanjiEntry, len(corpus.Kanji))
	for i, k := range corpus.Kanji {
		kCopy := k
		if k.KanjiVG != nil {
			vgCopy := *k.KanjiVG
			vgCopy.Strokes = make([]contracts.KanjiStrokeVector, len(k.KanjiVG.Strokes))
			for si, st := range k.KanjiVG.Strokes {
				st.Points32 = []contracts.Point2D{}
				vgCopy.Strokes[si] = st
			}
			kCopy.KanjiVG = &vgCopy
		}
		coreKanji[i] = kCopy
	}

	coreBundle := CoreSeedWebBundle{
		Version:  "1.1.0-expanded",
		Hits:     hits,
		Vocab:    corpus.Vocab,
		Kanji:    coreKanji,
		Grammar:  corpus.Grammar,
		Examples: corpus.Examples,
		Radicals: corpus.Radicals,
	}
	coreBytes, err := json.Marshal(coreBundle)
	if err != nil {
		return fmt.Errorf("marshal core-seed.json: %w", err)
	}
	if err := os.WriteFile(filepath.Join(webStaticDataDir, "core-seed.json"), coreBytes, 0o644); err != nil {
		return fmt.Errorf("write core-seed.json: %w", err)
	}

	vgMap := make(map[string]KanjiVGBundleItem, len(corpus.Kanji))
	for _, k := range corpus.Kanji {
		if k.KanjiVG == nil {
			continue
		}
		vgMap[k.Char] = KanjiVGBundleItem{
			KanjiVGData:    *k.KanjiVG,
			SinoVietnamese: k.SinoVietnamese,
			MeaningVi:      k.MeaningVi,
			JlptLevel:      k.JlptLevel,
		}
	}
	vgBytes, err := json.Marshal(vgMap)
	if err != nil {
		return fmt.Errorf("marshal kanjivg-bundle.json: %w", err)
	}
	if err := os.WriteFile(filepath.Join(webStaticDataDir, "kanjivg-bundle.json"), vgBytes, 0o644); err != nil {
		return fmt.Errorf("write kanjivg-bundle.json: %w", err)
	}

	return nil
}

// EnsureSeedDB checks whether duro_dict.db exists and has populated tables;
// if absent or empty on boot, it compiles duro_dict.db from seedDir automatically.
func EnsureSeedDB(dbPath, seedDir string) error {
	if dbPath == "" {
		return fmt.Errorf("dict.EnsureSeedDB: empty dbPath")
	}
	if info, err := os.Stat(dbPath); err == nil && !info.IsDir() && info.Size() > 4096 {
		return nil
	}
	_, _, err := BuildSeedDB(dbPath, seedDir)
	return err
}

func cleanGrammarTitle(t string) string {
	s := strings.TrimSpace(t)
	s = strings.TrimLeft(s, "〜～~-")
	return strings.TrimSpace(s)
}

func escapeSQLiteLike(s string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return r.Replace(s)
}

func btreePrefixUpper(s string) string {
	return s + "\U0010ffff"
}

func buildFTS5UnicodeQuery(folded string) string {
	cleaned := strings.ReplaceAll(folded, "\x00", "")
	var tokens []string
	var cur strings.Builder
	for _, r := range cleaned {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') ||
			IsKanjiRune(r) || IsHiraganaRune(r) || IsKatakanaRune(r) {
			cur.WriteRune(r)
		} else if cur.Len() > 0 {
			tokens = append(tokens, cur.String())
			cur.Reset()
		}
	}
	if cur.Len() > 0 {
		tokens = append(tokens, cur.String())
	}
	if len(tokens) == 0 {
		return ""
	}
	parts := make([]string, 0, len(tokens))
	for _, tok := range tokens {
		parts = append(parts, `"`+tok+`"*`)
	}
	return strings.Join(parts, " ")
}

func buildFTS5TrigramQuery(q string) string {
	cleaned := strings.ReplaceAll(q, "\x00", "")
	trimmed := strings.TrimSpace(cleaned)
	if utf8.RuneCountInString(trimmed) < 3 {
		return ""
	}
	escaped := strings.ReplaceAll(trimmed, `"`, `""`)
	return `"` + escaped + `"`
}

// =============================================================================
// Repository (Read-Only FTS5 + B-Tree Concurrent Reader)
// =============================================================================

type DeinflectFunc func(ctx context.Context, q string) *contracts.DeinflectionChain
type ConjugateFunc func(headword, readingHira, posGroup, posTag string) []contracts.ConjugationForm

type Repository struct {
	db          *sql.DB
	mu          sync.RWMutex
	deinflector DeinflectFunc
	conjugator  ConjugateFunc
}

func NewRepository(roDB *sql.DB) *Repository {
	return &Repository{db: roDB}
}

func (r *Repository) SetDeinflector(fn func(ctx context.Context, q string) *contracts.DeinflectionChain) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.deinflector = fn
}

func (r *Repository) SetConjugator(fn func(headword, readingHira, posGroup, posTag string) []contracts.ConjugationForm) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.conjugator = fn
}

func (r *Repository) getDeinflector() DeinflectFunc {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return r.deinflector
}

func (r *Repository) getConjugator() ConjugateFunc {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return r.conjugator
}

func (r *Repository) enrichVocabConjugations(v *contracts.VocabEntry) {
	if v == nil || len(v.Conjugations) > 0 {
		return
	}
	fn := r.getConjugator()
	if fn == nil {
		return
	}
	switch v.PosGroup {
	case "godan", "ichidan", "suru", "kuru", "adj-i", "adj-na":
		posTag := strings.Join(v.PosTags, ",")
		v.Conjugations = fn(v.KanjiHeadword, v.KanaReading, v.PosGroup, posTag)
	}
}

func normalizeJLPT(jlpt string) string {
	s := strings.ToUpper(strings.TrimSpace(jlpt))
	switch s {
	case "N5", "N4", "N3", "N2", "N1":
		return s
	default:
		return ""
	}
}

func clampLimit(limit, def, maxLim int) int {
	if limit <= 0 {
		return def
	}
	if limit > maxLim {
		return maxLim
	}
	return limit
}

// Search executes sub-2ms multi-tab FTS5 + B-Tree search across vocab, kanji, grammar, examples, and jaja.
func (r *Repository) Search(
	ctx context.Context,
	tab, query, dir, jlpt, axis string,
	radicals []string,
	limit int,
) (*contracts.SearchResponse, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	start := time.Now()
	tab = strings.ToLower(strings.TrimSpace(tab))
	if tab == "" {
		tab = "vocab"
	}
	dir = strings.ToLower(strings.TrimSpace(dir))
	if dir == "" {
		dir = "auto"
	}
	jlptNorm := normalizeJLPT(jlpt)
	limit = clampLimit(limit, 20, 100)
	cleanedQuery := strings.ReplaceAll(query, "\x00", "")
	trimmed := strings.TrimSpace(cleanedQuery)

	script := DetectScript(trimmed)
	romajiHira := ""
	if (script == "romaji" || dir == "javi") && !HasVietnameseDiacritics(trimmed) {
		romajiHira = RomajiToHiragana(trimmed)
	}

	resp := &contracts.SearchResponse{
		Query:           cleanedQuery,
		Tab:             tab,
		Direction:       dir,
		DetectedScript:  script,
		RomajiConverted: romajiHira,
	}

	var err error
	switch tab {
	case "kanji":
		var items []contracts.KanjiEntry
		items, err = r.searchKanji(ctx, trimmed, romajiHira, jlptNorm, radicals, limit)
		resp.KanjiItems = items
		resp.Total = len(items)
	case "grammar":
		var items []contracts.GrammarEntry
		items, err = r.searchGrammar(ctx, trimmed, romajiHira, jlptNorm, strings.TrimSpace(axis), limit)
		resp.GrammarItems = items
		resp.Total = len(items)
	case "examples":
		var items []contracts.ExampleSentence
		items, err = r.searchExamples(ctx, trimmed, romajiHira, jlptNorm, limit)
		resp.ExampleItems = items
		resp.Total = len(items)
	case "jaja":
		var items []contracts.VocabEntry
		var hint *contracts.DeinflectionChain
		items, hint, err = r.searchVocab(ctx, trimmed, dir, script, romajiHira, jlptNorm, true, true, limit)
		resp.VocabItems = items
		resp.DeinflectionHint = hint
		resp.Total = len(items)
	default:
		resp.Tab = "vocab"
		var items []contracts.VocabEntry
		var hint *contracts.DeinflectionChain
		items, hint, err = r.searchVocab(ctx, trimmed, dir, script, romajiHira, jlptNorm, false, true, limit)
		resp.VocabItems = items
		resp.DeinflectionHint = hint
		resp.Total = len(items)
	}
	if err != nil {
		return nil, err
	}

	elapsed := time.Since(start).Microseconds()
	if elapsed <= 0 {
		elapsed = 1
	}
	resp.TookMicroseconds = elapsed
	return resp, nil
}

type scoredVocab struct {
	entry contracts.VocabEntry
	score float64
	freq  int
}

func (r *Repository) searchVocab(
	ctx context.Context,
	q, dir, script, romajiHira, jlpt string,
	requireJaJa bool,
	enrichConj bool,
	limit int,
) ([]contracts.VocabEntry, *contracts.DeinflectionChain, error) {
	// Empty query -> return popular curated entries sorted by JLPT / freq_rank
	if q == "" {
		return r.listDefaultVocab(ctx, jlpt, requireJaJa, enrichConj, limit)
	}

	candidates := make(map[string]*scoredVocab)
	addCandidateEntry := func(entry contracts.VocabEntry, freq int, score float64) {
		totalScore := score + 100.0/float64(freq+10)
		if existing, ok := candidates[entry.ID]; ok {
			if totalScore > existing.score {
				existing.score = totalScore
			}
			return
		}
		candidates[entry.ID] = &scoredVocab{
			entry: entry,
			score: totalScore,
			freq:  freq,
		}
	}
	addCandidate := func(id string, freq int, payload string, score float64) {
		totalScore := score + 100.0/float64(freq+10)
		if existing, ok := candidates[id]; ok {
			if totalScore > existing.score {
				existing.score = totalScore
			}
			return
		}
		var entry contracts.VocabEntry
		if err := json.Unmarshal([]byte(payload), &entry); err != nil {
			return
		}
		candidates[id] = &scoredVocab{
			entry: entry,
			score: totalScore,
			freq:  freq,
		}
	}

	jaFilter := ""
	if requireJaJa {
		jaFilter = " AND v.has_jaja = 1"
	}
	jlptFilter := ""
	var baseArgs []any
	if jlpt != "" {
		jlptFilter = " AND v.jlpt_level = ?"
		baseArgs = append(baseArgs, jlpt)
	}

	hiraQuery := KatakanaToHiragana(q)
	foldedVi := FoldVietnamese(q)
	romNorm := strings.ToLower(q)
	hasExactDirect := false

	isPureJapaneseScript := script == "kanji" || script == "hiragana" || script == "katakana" || script == "kanji_kana"
	isPureVietnameseQuery := HasVietnameseDiacritics(q) || strings.Contains(q, " ")

	// 1. Japanese / Romaji / Prefix B-Tree lookup
	if dir != "vija" && !isPureVietnameseQuery {
		searchHira := hiraQuery
		if romajiHira != "" {
			searchHira = romajiHira
		}
		sqlPrefix := `SELECT v.id, v.kanji_headword, v.kana_reading, v.romaji_norm, v.freq_rank, v.payload_json
			FROM vocab_entries v
			WHERE (
				(v.kanji_headword >= ? AND v.kanji_headword < ?)
				OR (? != '' AND v.kana_reading >= ? AND v.kana_reading < ?)
				OR (? != '' AND v.romaji_norm >= ? AND v.romaji_norm < ?)
			)` + jaFilter + jlptFilter + ` ORDER BY v.freq_rank ASC LIMIT ?`

		args := []any{
			q, btreePrefixUpper(q),
			searchHira, searchHira, btreePrefixUpper(searchHira),
			romNorm, romNorm, btreePrefixUpper(romNorm),
		}
		args = append(args, baseArgs...)
		args = append(args, limit*2)

		if err := func() error {
			rows, err := r.db.QueryContext(ctx, sqlPrefix, args...)
			if err != nil {
				return err
			}
			defer func() { _ = rows.Close() }()
			for rows.Next() {
				var id, hw, kana, rom string
				var freq int
				var payload string
				if err := rows.Scan(&id, &hw, &kana, &rom, &freq, &payload); err == nil {
					score := 600.0
					if hw == q || kana == q || kana == searchHira || (romNorm != "" && rom == romNorm) {
						score = 1000.0
						hasExactDirect = true
					}
					addCandidate(id, freq, payload, score)
				}
			}
			return rows.Err()
		}(); err != nil {
			return nil, nil, err
		}

		// Trigram FTS5 substring match for >= 3-rune Japanese queries
		runVocabTrigram := func(probeStr string) error {
			trigramQ := buildFTS5TrigramQuery(probeStr)
			if trigramQ == "" || len(candidates) >= limit {
				return nil
			}
			sqlTri := `SELECT v.id, v.freq_rank, v.payload_json
				FROM vocab_fts_ja f
				JOIN vocab_entries v ON v.id = f.entry_id
				WHERE vocab_fts_ja MATCH ?` + jaFilter + jlptFilter + ` LIMIT ?`
			tArgs := []any{trigramQ}
			tArgs = append(tArgs, baseArgs...)
			tArgs = append(tArgs, limit)
			tRows, err := r.db.QueryContext(ctx, sqlTri, tArgs...)
			if err != nil {
				return err
			}
			defer func() { _ = tRows.Close() }()
			for tRows.Next() {
				var id, payload string
				var freq int
				if err := tRows.Scan(&id, &freq, &payload); err == nil {
					addCandidate(id, freq, payload, 450.0)
				}
			}
			return tRows.Err()
		}

		if err := runVocabTrigram(searchHira); err != nil {
			return nil, nil, err
		}
		if q != searchHira {
			if err := runVocabTrigram(q); err != nil {
				return nil, nil, err
			}
		}
	}

	// 2. Vietnamese (accented & unaccented) + Sino-Vietnamese (Hán Việt) lookup
	if dir != "javi" && !isPureJapaneseScript && foldedVi != "" {
		// Exact / prefix Sino-Vietnamese B-Tree check
		sqlSino := `SELECT v.id, v.sino_vi_folded, v.gloss_vi_folded, v.freq_rank, v.payload_json
			FROM vocab_entries v
			WHERE (v.sino_vi_folded >= ? AND v.sino_vi_folded < ?)` + jaFilter + jlptFilter + ` ORDER BY v.freq_rank ASC LIMIT ?`
		sArgs := []any{foldedVi, btreePrefixUpper(foldedVi)}
		sArgs = append(sArgs, baseArgs...)
		sArgs = append(sArgs, limit)

		if err := func() error {
			sRows, err := r.db.QueryContext(ctx, sqlSino, sArgs...)
			if err != nil {
				return err
			}
			defer func() { _ = sRows.Close() }()
			for sRows.Next() {
				var id, sinoF, glossF, payload string
				var freq int
				if err := sRows.Scan(&id, &sinoF, &glossF, &freq, &payload); err == nil {
					score := 650.0
					if sinoF == foldedVi {
						score = 1000.0
						hasExactDirect = true
					}
					addCandidate(id, freq, payload, score)
				}
			}
			return sRows.Err()
		}(); err != nil {
			return nil, nil, err
		}

		// FTS5 unicode61 Vietnamese gloss & Sino-Vietnamese search
		if ftsQ := buildFTS5UnicodeQuery(foldedVi); ftsQ != "" {
			sqlVi := `SELECT v.id, v.sino_vi_folded, v.gloss_vi_folded, v.freq_rank, v.payload_json,
				bm25(vocab_fts_vi, 0.0, 8.0, 8.0, 10.0, 9.0) AS rank_bm25
				FROM vocab_fts_vi f
				JOIN vocab_entries v ON v.id = f.entry_id
				WHERE vocab_fts_vi MATCH ?` + jaFilter + jlptFilter + ` ORDER BY rank_bm25 ASC LIMIT ?`
			vArgs := []any{ftsQ}
			vArgs = append(vArgs, baseArgs...)
			vArgs = append(vArgs, limit*2)

			if err := func() error {
				vRows, err := r.db.QueryContext(ctx, sqlVi, vArgs...)
				if err != nil {
					return err
				}
				defer func() { _ = vRows.Close() }()
				for vRows.Next() {
					var id, sinoF, glossF, payload string
					var freq int
					var bm25 float64
					if err := vRows.Scan(&id, &sinoF, &glossF, &freq, &payload, &bm25); err == nil {
						// bm25 in SQLite FTS5 is negative (more negative = better match)
						score := 350.0 - bm25*12.0
						if sinoF == foldedVi || glossF == foldedVi || strings.HasPrefix(glossF, foldedVi+";") || strings.HasPrefix(glossF, foldedVi+" ;") {
							score = 920.0
						} else if strings.Contains(" "+glossF+" ", " "+foldedVi+" ") {
							score += 180.0
						}
						addCandidate(id, freq, payload, score)
					}
				}
				return vRows.Err()
			}(); err != nil {
				return nil, nil, err
			}
		}
	}

	// 3. De-inflector callback when no direct exact match was found
	var deinflectHint *contracts.DeinflectionChain
	if !hasExactDirect && dir != "vija" {
		if fn := r.getDeinflector(); fn != nil {
			probe := q
			if script == "romaji" && romajiHira != "" {
				probe = romajiHira
			}
			if chain := fn(ctx, probe); chain != nil && chain.MatchedBaseForm != "" {
				baseEntry, err := r.LookupTerm(ctx, chain.MatchedBaseForm)
				if err != nil && !errors.Is(err, sql.ErrNoRows) {
					return nil, nil, err
				}
				if err == nil && baseEntry != nil {
					if (!requireJaJa || len(baseEntry.SensesJa) > 0) && (jlpt == "" || strings.EqualFold(baseEntry.JlptLevel, jlpt)) {
						if chain.DictEntryID == "" {
							chain.DictEntryID = baseEntry.ID
						}
						if chain.KanaReading == "" {
							chain.KanaReading = baseEntry.KanaReading
						}
						if chain.PosGroup == "" {
							chain.PosGroup = baseEntry.PosGroup
						}
						if chain.Surface == "" {
							chain.Surface = q
						}
						deinflectHint = chain
						addCandidateEntry(*baseEntry, baseEntry.FreqRank, 880.0)
					}
				}
			}
		}
	}

	if err := ctx.Err(); err != nil {
		return nil, nil, err
	}

	results := make([]scoredVocab, 0, len(candidates))
	for _, sc := range candidates {
		results = append(results, *sc)
	}
	sort.Slice(results, func(i, j int) bool {
		if results[i].score != results[j].score {
			return results[i].score > results[j].score
		}
		return results[i].freq < results[j].freq
	})
	if len(results) > limit {
		results = results[:limit]
	}

	out := make([]contracts.VocabEntry, 0, len(results))
	for i := range results {
		if enrichConj {
			r.enrichVocabConjugations(&results[i].entry)
		}
		out = append(out, results[i].entry)
	}
	return out, deinflectHint, nil
}

func (r *Repository) listDefaultVocab(ctx context.Context, jlpt string, requireJaJa bool, enrichConj bool, limit int) ([]contracts.VocabEntry, *contracts.DeinflectionChain, error) {
	q := `SELECT payload_json FROM vocab_entries WHERE 1=1`
	var args []any
	if requireJaJa {
		q += ` AND has_jaja = 1`
	}
	if jlpt != "" {
		q += ` AND jlpt_level = ?`
		args = append(args, jlpt)
	}
	q += ` ORDER BY freq_rank ASC LIMIT ?`
	args = append(args, limit)

	rows, err := r.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, nil, err
	}
	defer func() { _ = rows.Close() }()

	var out []contracts.VocabEntry
	for rows.Next() {
		var payload string
		if err := rows.Scan(&payload); err == nil {
			var v contracts.VocabEntry
			if json.Unmarshal([]byte(payload), &v) == nil {
				if enrichConj {
					r.enrichVocabConjugations(&v)
				}
				out = append(out, v)
			}
		}
	}
	if err := rows.Err(); err != nil {
		return nil, nil, err
	}
	return out, nil, nil
}

func (r *Repository) searchKanji(
	ctx context.Context,
	q, romajiHira, jlpt string,
	radicals []string,
	limit int,
) ([]contracts.KanjiEntry, error) {
	var cleanRads []string
	seenRads := make(map[string]struct{}, 12)
	for _, rad := range radicals {
		t := strings.TrimSpace(strings.ReplaceAll(rad, "\x00", ""))
		if t == "" {
			continue
		}
		if _, dup := seenRads[t]; dup {
			continue
		}
		seenRads[t] = struct{}{}
		cleanRads = append(cleanRads, t)
		if len(cleanRads) >= 12 {
			break
		}
	}

	// Multi-Kanji extraction: e.g. user types "日本語" or "勉強する" on Kanji tab (capped at 30)
	extractedKanji := ExtractKanjiChars(q)
	if len(extractedKanji) > 30 {
		extractedKanji = extractedKanji[:30]
	}
	if len(extractedKanji) > 0 && len(cleanRads) == 0 {
		placeholders := make([]string, len(extractedKanji))
		args := make([]any, 0, len(extractedKanji)+2)
		for i, ch := range extractedKanji {
			placeholders[i] = "?"
			args = append(args, ch)
		}
		sqlStr := `SELECT char, payload_json FROM kanji_entries WHERE char IN (` + strings.Join(placeholders, ",") + `)`
		if jlpt != "" {
			sqlStr += ` AND jlpt_level = ?`
			args = append(args, jlpt)
		}
		foundByChar := make(map[string]contracts.KanjiEntry)
		if err := func() error {
			rows, err := r.db.QueryContext(ctx, sqlStr, args...)
			if err != nil {
				return err
			}
			defer func() { _ = rows.Close() }()
			for rows.Next() {
				var ch, payload string
				if rows.Scan(&ch, &payload) == nil {
					var ke contracts.KanjiEntry
					if json.Unmarshal([]byte(payload), &ke) == nil {
						foundByChar[ch] = ke
					}
				}
			}
			return rows.Err()
		}(); err != nil {
			return nil, err
		}

		if len(foundByChar) > 0 {
			out := make([]contracts.KanjiEntry, 0, len(foundByChar))
			for _, ch := range extractedKanji {
				if ke, ok := foundByChar[ch]; ok {
					out = append(out, ke)
					if len(out) >= limit {
						break
					}
				}
			}
			return out, nil
		}
	}

	// Radical intersection + optional text / Sino-Vietnamese / Kana / Romaji filter
	whereClauses := []string{"1=1"}
	var args []any
	if jlpt != "" {
		whereClauses = append(whereClauses, "k.jlpt_level = ?")
		args = append(args, jlpt)
	}
	for _, rad := range cleanRads {
		whereClauses = append(whereClauses, `k.radicals_search LIKE ? ESCAPE '\'`)
		args = append(args, "%|"+escapeSQLiteLike(rad)+"|%")
	}

	if q == "" {
		sqlStr := `SELECT k.payload_json FROM kanji_entries k WHERE ` + strings.Join(whereClauses, " AND ") + ` ORDER BY k.stroke_count ASC, k.freq_rank ASC LIMIT ?`
		args = append(args, limit)
		rows, err := r.db.QueryContext(ctx, sqlStr, args...)
		if err != nil {
			return nil, err
		}
		defer func() { _ = rows.Close() }()
		var out []contracts.KanjiEntry
		for rows.Next() {
			var payload string
			if rows.Scan(&payload) == nil {
				var ke contracts.KanjiEntry
				if json.Unmarshal([]byte(payload), &ke) == nil {
					out = append(out, ke)
				}
			}
		}
		if err := rows.Err(); err != nil {
			return nil, err
		}
		return out, nil
	}

	folded := FoldVietnamese(q)
	hiraQ := KatakanaToHiragana(q)
	if romajiHira != "" {
		hiraQ = romajiHira
	}

	type scoredKanji struct {
		entry contracts.KanjiEntry
		score float64
	}
	scored := make(map[string]scoredKanji)

	// Direct SQL check on Sino-Vietnamese, Onyomi/Kunyomi Hira, Romaji, or Char
	directSQL := `SELECT k.char, k.sino_vi_folded, k.meaning_vi_folded, k.freq_rank, k.payload_json
		FROM kanji_entries k
		WHERE (` + strings.Join(whereClauses, " AND ") + `)
		AND (
			k.char = ?
			OR (? != '' AND (k.sino_vi_folded = ? OR k.sino_vi_folded LIKE ? || '%' ESCAPE '\'))
			OR k.onyomi_hira LIKE '%' || ? || '%' ESCAPE '\'
			OR k.kunyomi_hira LIKE '%' || ? || '%' ESCAPE '\'
			OR k.readings_romaji LIKE '%' || ? || '%' ESCAPE '\'
		)
		ORDER BY k.freq_rank ASC LIMIT ?`
	dArgs := append([]any{}, args...)
	dArgs = append(
		dArgs,
		q,
		folded, folded, escapeSQLiteLike(folded),
		escapeSQLiteLike(hiraQ),
		escapeSQLiteLike(hiraQ),
		escapeSQLiteLike(strings.ToLower(q)),
		limit*2,
	)

	if err := func() error {
		rows, err := r.db.QueryContext(ctx, directSQL, dArgs...)
		if err != nil {
			return err
		}
		defer func() { _ = rows.Close() }()
		for rows.Next() {
			var ch, sinoF, meanF, payload string
			var freq int
			if rows.Scan(&ch, &sinoF, &meanF, &freq, &payload) == nil {
				var ke contracts.KanjiEntry
				if json.Unmarshal([]byte(payload), &ke) == nil {
					sc := 650.0 + 50.0/float64(freq+5)
					if ch == q || (folded != "" && sinoF == folded) {
						sc = 1000.0 + 50.0/float64(freq+5)
					}
					scored[ch] = scoredKanji{entry: ke, score: sc}
				}
			}
		}
		return rows.Err()
	}(); err != nil {
		return nil, err
	}

	// FTS5 search on Kanji Vietnamese meanings & Sino-Vietnamese
	if ftsQ := buildFTS5UnicodeQuery(folded); ftsQ != "" {
		ftsSQL := `SELECT k.char, k.freq_rank, k.payload_json
			FROM kanji_fts_vi f
			JOIN kanji_entries k ON k.char = f.char
			WHERE kanji_fts_vi MATCH ? AND (` + strings.Join(whereClauses, " AND ") + `)
			LIMIT ?`
		fArgs := []any{ftsQ}
		fArgs = append(fArgs, args...)
		fArgs = append(fArgs, limit*2)
		if err := func() error {
			fRows, err := r.db.QueryContext(ctx, ftsSQL, fArgs...)
			if err != nil {
				return err
			}
			defer func() { _ = fRows.Close() }()
			for fRows.Next() {
				var ch, payload string
				var freq int
				if fRows.Scan(&ch, &freq, &payload) == nil {
					if _, exists := scored[ch]; !exists {
						var ke contracts.KanjiEntry
						if json.Unmarshal([]byte(payload), &ke) == nil {
							scored[ch] = scoredKanji{entry: ke, score: 420.0 + 50.0/float64(freq+5)}
						}
					}
				}
			}
			return fRows.Err()
		}(); err != nil {
			return nil, err
		}
	}

	list := make([]scoredKanji, 0, len(scored))
	for _, item := range scored {
		list = append(list, item)
	}
	sort.Slice(list, func(i, j int) bool {
		return list[i].score > list[j].score
	})
	if len(list) > limit {
		list = list[:limit]
	}
	out := make([]contracts.KanjiEntry, 0, len(list))
	for _, item := range list {
		out = append(out, item.entry)
	}
	return out, nil
}

func (r *Repository) searchGrammar(
	ctx context.Context,
	q, romajiHira, jlpt, axis string,
	limit int,
) ([]contracts.GrammarEntry, error) {
	where := []string{"1=1"}
	var args []any
	if jlpt != "" {
		where = append(where, "g.jlpt_level = ?")
		args = append(args, jlpt)
	}
	if axis != "" && !strings.EqualFold(axis, "all") {
		where = append(where, "g.function_axis = ?")
		args = append(args, axis)
	}

	cleanQ := cleanGrammarTitle(q)
	if cleanQ == "" {
		sqlStr := `SELECT g.payload_json FROM grammar_entries g WHERE ` + strings.Join(where, " AND ") + ` ORDER BY g.sort_order ASC LIMIT ?`
		args = append(args, limit)
		rows, err := r.db.QueryContext(ctx, sqlStr, args...)
		if err != nil {
			return nil, err
		}
		defer func() { _ = rows.Close() }()
		var out []contracts.GrammarEntry
		for rows.Next() {
			var payload string
			if rows.Scan(&payload) == nil {
				var ge contracts.GrammarEntry
				if json.Unmarshal([]byte(payload), &ge) == nil {
					out = append(out, ge)
				}
			}
		}
		if err := rows.Err(); err != nil {
			return nil, err
		}
		return out, nil
	}

	hiraQ := cleanQ
	if romajiHira != "" {
		hiraQ = romajiHira
	}
	folded := FoldVietnamese(cleanQ)

	sqlStr := `SELECT g.id, g.title_clean, g.payload_json FROM grammar_entries g
		WHERE (` + strings.Join(where, " AND ") + `)
		AND (
			g.title LIKE '%' || ? || '%' ESCAPE '\'
			OR g.title_clean LIKE '%' || ? || '%' ESCAPE '\'
			OR (? != '' AND g.meaning_vi_folded LIKE '%' || ? || '%' ESCAPE '\')
		)
		ORDER BY CASE WHEN g.title_clean = ? OR g.title_clean = ? THEN 0 ELSE 1 END, g.sort_order ASC
		LIMIT ?`
	dArgs := append([]any{}, args...)
	dArgs = append(
		dArgs,
		escapeSQLiteLike(cleanQ),
		escapeSQLiteLike(hiraQ),
		folded, escapeSQLiteLike(folded),
		cleanQ,
		hiraQ,
		limit,
	)

	seen := make(map[string]struct{})
	var out []contracts.GrammarEntry
	if err := func() error {
		rows, err := r.db.QueryContext(ctx, sqlStr, dArgs...)
		if err != nil {
			return err
		}
		defer func() { _ = rows.Close() }()
		for rows.Next() {
			var id, tc, payload string
			if rows.Scan(&id, &tc, &payload) == nil {
				var ge contracts.GrammarEntry
				if json.Unmarshal([]byte(payload), &ge) == nil {
					seen[id] = struct{}{}
					out = append(out, ge)
				}
			}
		}
		return rows.Err()
	}(); err != nil {
		return nil, err
	}

	if len(out) < limit {
		ftsInput := folded
		if hiraQ != cleanQ {
			ftsInput = folded + " " + hiraQ
		}
		if ftsQ := buildFTS5UnicodeQuery(ftsInput); ftsQ != "" {
			ftsSQL := `SELECT g.id, g.payload_json FROM grammar_fts f
				JOIN grammar_entries g ON g.id = f.grammar_id
				WHERE grammar_fts MATCH ? AND (` + strings.Join(where, " AND ") + `)
				LIMIT ?`
			fArgs := []any{ftsQ}
			fArgs = append(fArgs, args...)
			fArgs = append(fArgs, limit)
			if err := func() error {
				fRows, err := r.db.QueryContext(ctx, ftsSQL, fArgs...)
				if err != nil {
					return err
				}
				defer func() { _ = fRows.Close() }()
				for fRows.Next() {
					var id, payload string
					if fRows.Scan(&id, &payload) == nil {
						if _, ok := seen[id]; !ok && len(out) < limit {
							var ge contracts.GrammarEntry
							if json.Unmarshal([]byte(payload), &ge) == nil {
								seen[id] = struct{}{}
								out = append(out, ge)
							}
						}
					}
				}
				return fRows.Err()
			}(); err != nil {
				return nil, err
			}
		}
	}
	return out, nil
}

func (r *Repository) searchExamples(
	ctx context.Context,
	q, romajiHira, jlpt string,
	limit int,
) ([]contracts.ExampleSentence, error) {
	where := []string{"1=1"}
	var args []any
	if jlpt != "" {
		where = append(where, "e.jlpt_level = ?")
		args = append(args, jlpt)
	}

	if q == "" {
		sqlStr := `SELECT e.payload_json FROM example_sentences e WHERE ` + strings.Join(where, " AND ") + ` ORDER BY e.sort_order ASC LIMIT ?`
		args = append(args, limit)
		rows, err := r.db.QueryContext(ctx, sqlStr, args...)
		if err != nil {
			return nil, err
		}
		defer func() { _ = rows.Close() }()
		var out []contracts.ExampleSentence
		for rows.Next() {
			var payload string
			if rows.Scan(&payload) == nil {
				var ex contracts.ExampleSentence
				if json.Unmarshal([]byte(payload), &ex) == nil {
					out = append(out, ex)
				}
			}
		}
		if err := rows.Err(); err != nil {
			return nil, err
		}
		return out, nil
	}

	seen := make(map[string]struct{})
	var out []contracts.ExampleSentence
	jpProbe := q
	if romajiHira != "" {
		jpProbe = romajiHira
	}

	// Trigram FTS5 for >= 3-char Japanese query, else escaped LIKE
	if triQ := buildFTS5TrigramQuery(jpProbe); triQ != "" {
		sqlJA := `SELECT e.id, e.payload_json FROM examples_fts_ja f
			JOIN example_sentences e ON e.id = f.example_id
			WHERE examples_fts_ja MATCH ? AND (` + strings.Join(where, " AND ") + `)
			LIMIT ?`
		jArgs := []any{triQ}
		jArgs = append(jArgs, args...)
		jArgs = append(jArgs, limit)
		if err := func() error {
			rows, err := r.db.QueryContext(ctx, sqlJA, jArgs...)
			if err != nil {
				return err
			}
			defer func() { _ = rows.Close() }()
			for rows.Next() {
				var id, payload string
				if rows.Scan(&id, &payload) == nil {
					var ex contracts.ExampleSentence
					if json.Unmarshal([]byte(payload), &ex) == nil {
						seen[id] = struct{}{}
						out = append(out, ex)
					}
				}
			}
			return rows.Err()
		}(); err != nil {
			return nil, err
		}
	} else {
		sqlLike := `SELECT e.id, e.payload_json FROM example_sentences e
			WHERE (` + strings.Join(where, " AND ") + `) AND e.jp_text LIKE '%' || ? || '%' ESCAPE '\'
			ORDER BY e.sort_order ASC LIMIT ?`
		lArgs := append([]any{}, args...)
		lArgs = append(lArgs, escapeSQLiteLike(jpProbe), limit)
		if err := func() error {
			rows, err := r.db.QueryContext(ctx, sqlLike, lArgs...)
			if err != nil {
				return err
			}
			defer func() { _ = rows.Close() }()
			for rows.Next() {
				var id, payload string
				if rows.Scan(&id, &payload) == nil {
					var ex contracts.ExampleSentence
					if json.Unmarshal([]byte(payload), &ex) == nil {
						seen[id] = struct{}{}
						out = append(out, ex)
					}
				}
			}
			return rows.Err()
		}(); err != nil {
			return nil, err
		}
	}

	// Vietnamese FTS5 match on examples
	if len(out) < limit {
		folded := FoldVietnamese(q)
		if ftsQ := buildFTS5UnicodeQuery(folded); ftsQ != "" {
			sqlVI := `SELECT e.id, e.payload_json FROM examples_fts_vi f
				JOIN example_sentences e ON e.id = f.example_id
				WHERE examples_fts_vi MATCH ? AND (` + strings.Join(where, " AND ") + `)
				LIMIT ?`
			vArgs := []any{ftsQ}
			vArgs = append(vArgs, args...)
			vArgs = append(vArgs, limit)
			if err := func() error {
				rows, err := r.db.QueryContext(ctx, sqlVI, vArgs...)
				if err != nil {
					return err
				}
				defer func() { _ = rows.Close() }()
				for rows.Next() {
					var id, payload string
					if rows.Scan(&id, &payload) == nil {
						if _, exists := seen[id]; !exists && len(out) < limit {
							var ex contracts.ExampleSentence
							if json.Unmarshal([]byte(payload), &ex) == nil {
								seen[id] = struct{}{}
								out = append(out, ex)
							}
						}
					}
				}
				return rows.Err()
			}(); err != nil {
				return nil, err
			}
		}
	}

	return out, nil
}

// Suggest returns sub-millisecond Omni-Search autocomplete suggestions across vocab, kanji, and grammar.
func (r *Repository) Suggest(ctx context.Context, query string, limit int) (*contracts.SuggestResponse, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	start := time.Now()
	limit = clampLimit(limit, 10, 30)
	cleanedQuery := strings.ReplaceAll(query, "\x00", "")
	trimmed := strings.TrimSpace(cleanedQuery)
	if trimmed == "" {
		return &contracts.SuggestResponse{
			Query:            cleanedQuery,
			TookMicroseconds: 1,
			Hits:             []contracts.OmniSuggestItem{},
		}, nil
	}

	script := DetectScript(trimmed)
	romajiHira := ""
	if !HasVietnameseDiacritics(trimmed) {
		romajiHira = RomajiToHiragana(trimmed)
	}

	hits := make([]contracts.OmniSuggestItem, 0, limit)
	seen := make(map[string]struct{})

	vocabLimit := max(4, limit-3)
	vocabItems, deinflectHint, err := r.searchVocab(ctx, trimmed, "auto", script, romajiHira, "", false, false, vocabLimit)
	if err != nil {
		return nil, err
	}
	for _, v := range vocabItems {
		shortMeaning := ""
		if len(v.SensesVi) > 0 && len(v.SensesVi[0].GlossesVi) > 0 {
			shortMeaning = strings.Join(v.SensesVi[0].GlossesVi, "; ")
		}
		deinfLabel := ""
		if deinflectHint != nil && deinflectHint.DictEntryID == v.ID && len(deinflectHint.ChainVi) > 0 {
			deinfLabel = strings.Join(deinflectHint.ChainVi, " ← ")
		}
		key := "vocab:" + v.ID
		seen[key] = struct{}{}
		hits = append(hits, contracts.OmniSuggestItem{
			ID:               v.ID,
			Type:             "vocab",
			Headword:         v.KanjiHeadword,
			Reading:          v.KanaReading,
			SinoVietnamese:   v.SinoVietnamese,
			JlptLevel:        v.JlptLevel,
			ShortMeaningVi:   shortMeaning,
			DeinflectedLabel: deinfLabel,
		})
	}

	// Include matching Kanji suggestions
	if len(hits) < limit {
		kanjiItems, err := r.searchKanji(ctx, trimmed, romajiHira, "", nil, 3)
		if err != nil {
			return nil, err
		}
		for _, k := range kanjiItems {
			if len(hits) >= limit {
				break
			}
			key := "kanji:" + k.Char
			if _, ok := seen[key]; ok {
				continue
			}
			seen[key] = struct{}{}
			reading := strings.Join(append(append([]string{}, k.Onyomi...), k.Kunyomi...), "・")
			hits = append(hits, contracts.OmniSuggestItem{
				ID:             k.Char,
				Type:           "kanji",
				Headword:       k.Char,
				Reading:        reading,
				SinoVietnamese: k.SinoVietnamese,
				JlptLevel:      k.JlptLevel,
				ShortMeaningVi: k.MeaningVi,
			})
		}
	}

	// Include matching Grammar suggestions
	if len(hits) < limit {
		gramItems, err := r.searchGrammar(ctx, trimmed, romajiHira, "", "", 2)
		if err != nil {
			return nil, err
		}
		for _, g := range gramItems {
			if len(hits) >= limit {
				break
			}
			key := "grammar:" + g.ID
			if _, ok := seen[key]; ok {
				continue
			}
			seen[key] = struct{}{}
			hits = append(hits, contracts.OmniSuggestItem{
				ID:             g.ID,
				Type:           "grammar",
				Headword:       g.Title,
				Reading:        cleanGrammarTitle(g.Title),
				JlptLevel:      g.JlptLevel,
				ShortMeaningVi: g.MeaningVi,
			})
		}
	}

	elapsed := time.Since(start).Microseconds()
	if elapsed <= 0 {
		elapsed = 1
	}
	return &contracts.SuggestResponse{
		Query:            cleanedQuery,
		TookMicroseconds: elapsed,
		Hits:             hits,
	}, nil
}

// LookupTerm looks up the highest-frequency vocabulary entry matching headword or reading exactly.
func (r *Repository) LookupTerm(ctx context.Context, term string) (*contracts.VocabEntry, error) {
	t := strings.TrimSpace(term)
	if t == "" {
		return nil, sql.ErrNoRows
	}
	hira := KatakanaToHiragana(t)
	var payload string
	err := r.db.QueryRowContext(
		ctx,
		`SELECT payload_json FROM vocab_entries
		 WHERE kanji_headword = ? OR kana_reading = ? OR kana_reading = ? OR id = ?
		 ORDER BY CASE WHEN kanji_headword = ? THEN 0 ELSE 1 END, freq_rank ASC
		 LIMIT 1`,
		t, t, hira, t, t,
	).Scan(&payload)
	if err != nil {
		return nil, err
	}
	var entry contracts.VocabEntry
	if err := json.Unmarshal([]byte(payload), &entry); err != nil {
		return nil, err
	}
	r.enrichVocabConjugations(&entry)
	return &entry, nil
}

// LookupTermPreviewsBatch resolves lightweight dictionary previews (ID, SinoVietnamese, ShortGloss)
// for a batch of terms in a single SQL query (chunked safely under SQLite's bind parameter limit)
// without JSON unmarshaling or 15-form conjugation enrichment.
func (r *Repository) LookupTermPreviewsBatch(ctx context.Context, terms []string) (map[string]*contracts.VocabEntry, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if len(terms) == 0 {
		return map[string]*contracts.VocabEntry{}, nil
	}

	// Build deduplicated lookup keys (raw term + Hiragana normalization).
	cleanTerms := make([]string, 0, len(terms))
	seenClean := make(map[string]struct{}, len(terms))
	lookupKeys := make([]string, 0, len(terms)*2)
	seenKey := make(map[string]struct{}, len(terms)*2)
	for _, raw := range terms {
		t := strings.TrimSpace(raw)
		if t == "" {
			continue
		}
		if _, dup := seenClean[t]; !dup {
			seenClean[t] = struct{}{}
			cleanTerms = append(cleanTerms, t)
		}
		if _, dup := seenKey[t]; !dup {
			seenKey[t] = struct{}{}
			lookupKeys = append(lookupKeys, t)
		}
		if h := KatakanaToHiragana(t); h != "" && h != t {
			if _, dup := seenKey[h]; !dup {
				seenKey[h] = struct{}{}
				lookupKeys = append(lookupKeys, h)
			}
		}
	}
	if len(lookupKeys) == 0 {
		return map[string]*contracts.VocabEntry{}, nil
	}

	type previewHit struct {
		entry *contracts.VocabEntry
		freq  int
	}
	byHeadword := make(map[string]previewHit, len(lookupKeys))
	byKana := make(map[string]previewHit, len(lookupKeys))

	const chunkSize = 200
	for start := 0; start < len(lookupKeys); start += chunkSize {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		end := min(start+chunkSize, len(lookupKeys))
		chunk := lookupKeys[start:end]

		ph := make([]string, len(chunk))
		args := make([]any, 0, len(chunk)*2)
		for i, k := range chunk {
			ph[i] = "?"
			args = append(args, k)
		}
		for _, k := range chunk {
			args = append(args, k)
		}
		inClause := strings.Join(ph, ",")
		query := `SELECT id, kanji_headword, kana_reading, sino_vietnamese, short_gloss_vi, freq_rank
			FROM vocab_entries
			WHERE kanji_headword IN (` + inClause + `) OR kana_reading IN (` + inClause + `)
			ORDER BY freq_rank ASC`

		rows, err := r.db.QueryContext(ctx, query, args...)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var id, hw, kana, sino, shortGloss string
			var freq int
			if scanErr := rows.Scan(&id, &hw, &kana, &sino, &shortGloss, &freq); scanErr != nil {
				_ = rows.Close()
				return nil, scanErr
			}
			var senses []contracts.VocabSense
			if shortGloss != "" {
				senses = []contracts.VocabSense{{Index: 1, GlossesVi: []string{shortGloss}}}
			}
			entry := &contracts.VocabEntry{
				ID:             id,
				KanjiHeadword:  hw,
				KanaReading:    kana,
				SinoVietnamese: sino,
				FreqRank:       freq,
				SensesVi:       senses,
			}
			if hw != "" {
				if prev, exists := byHeadword[hw]; !exists || freq < prev.freq {
					byHeadword[hw] = previewHit{entry: entry, freq: freq}
				}
			}
			if kana != "" {
				if prev, exists := byKana[kana]; !exists || freq < prev.freq {
					byKana[kana] = previewHit{entry: entry, freq: freq}
				}
			}
		}
		if err := rows.Err(); err != nil {
			_ = rows.Close()
			return nil, err
		}
		_ = rows.Close()
	}

	out := make(map[string]*contracts.VocabEntry, len(cleanTerms))
	for _, t := range cleanTerms {
		if h, ok := byHeadword[t]; ok {
			out[t] = h.entry
			continue
		}
		if h, ok := byKana[t]; ok {
			out[t] = h.entry
			continue
		}
		if hira := KatakanaToHiragana(t); hira != t {
			if h, ok := byKana[hira]; ok {
				out[t] = h.entry
			}
		}
	}
	return out, nil
}

// GetVocabByID fetches a single VocabEntry by ID (with fallback to exact headword lookup).
func (r *Repository) GetVocabByID(ctx context.Context, id string) (*contracts.VocabEntry, error) {
	trimmed := strings.TrimSpace(id)
	if trimmed == "" {
		return nil, sql.ErrNoRows
	}
	var payload string
	err := r.db.QueryRowContext(ctx, `SELECT payload_json FROM vocab_entries WHERE id = ?`, trimmed).Scan(&payload)
	if errors.Is(err, sql.ErrNoRows) {
		return r.LookupTerm(ctx, trimmed)
	}
	if err != nil {
		return nil, err
	}
	var entry contracts.VocabEntry
	if err := json.Unmarshal([]byte(payload), &entry); err != nil {
		return nil, err
	}
	r.enrichVocabConjugations(&entry)
	return &entry, nil
}

// GetKanjiByChar fetches a single KanjiEntry (including 32-point KanjiVGData) by character.
func (r *Repository) GetKanjiByChar(ctx context.Context, char string) (*contracts.KanjiEntry, error) {
	trimmed := strings.TrimSpace(char)
	if trimmed == "" {
		return nil, sql.ErrNoRows
	}
	var payload string
	err := r.db.QueryRowContext(ctx, `SELECT payload_json FROM kanji_entries WHERE char = ?`, trimmed).Scan(&payload)
	if err != nil {
		return nil, err
	}
	var entry contracts.KanjiEntry
	if err := json.Unmarshal([]byte(payload), &entry); err != nil {
		return nil, err
	}
	return &entry, nil
}

// GetGrammarByID fetches a single GrammarEntry by ID or clean pattern title.
func (r *Repository) GetGrammarByID(ctx context.Context, id string) (*contracts.GrammarEntry, error) {
	trimmed := strings.TrimSpace(id)
	if trimmed == "" {
		return nil, sql.ErrNoRows
	}
	var payload string
	err := r.db.QueryRowContext(
		ctx,
		`SELECT payload_json FROM grammar_entries WHERE id = ? OR title = ? OR title_clean = ? LIMIT 1`,
		trimmed, trimmed, cleanGrammarTitle(trimmed),
	).Scan(&payload)
	if err != nil {
		return nil, err
	}
	var entry contracts.GrammarEntry
	if err := json.Unmarshal([]byte(payload), &entry); err != nil {
		return nil, err
	}
	return &entry, nil
}

// ListRadicals returns all curated Kangxi radicals ordered by Kangxi radical number.
func (r *Repository) ListRadicals(ctx context.Context) ([]contracts.Radical214, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT payload_json FROM radicals ORDER BY number ASC`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	out := make([]contracts.Radical214, 0, 64)
	for rows.Next() {
		var payload string
		if err := rows.Scan(&payload); err != nil {
			return nil, err
		}
		var item contracts.Radical214
		if err := json.Unmarshal([]byte(payload), &item); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

// ListContrastClusters returns all GrammarContrastCluster matrices ordered by sort_order.
func (r *Repository) ListContrastClusters(ctx context.Context) ([]contracts.GrammarContrastCluster, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT payload_json FROM grammar_clusters ORDER BY sort_order ASC`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	out := make([]contracts.GrammarContrastCluster, 0, 8)
	for rows.Next() {
		var payload string
		if err := rows.Scan(&payload); err != nil {
			return nil, err
		}
		var item contracts.GrammarContrastCluster
		if err := json.Unmarshal([]byte(payload), &item); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

// ListPhoneticFamilies returns all Sino-Vietnamese <-> On'yomi phonetic family clusters.
func (r *Repository) ListPhoneticFamilies(ctx context.Context) ([]contracts.PhoneticFamilyRef, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT payload_json FROM phonetic_families ORDER BY sort_order ASC`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	out := make([]contracts.PhoneticFamilyRef, 0, 8)
	for rows.Next() {
		var payload string
		if err := rows.Scan(&payload); err != nil {
			return nil, err
		}
		var item contracts.PhoneticFamilyRef
		if err := json.Unmarshal([]byte(payload), &item); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

// ListReadingArticles returns all Duro Easy/Hard News reading articles.
func (r *Repository) ListReadingArticles(ctx context.Context) ([]contracts.ReadingArticle, error) {
	return r.ListReadingArticlesFiltered(ctx, "", "")
}

// ListReadingArticlesFiltered returns Duro Easy/Hard News reading articles filtered directly in SQL by tier & JLPT level.
func (r *Repository) ListReadingArticlesFiltered(ctx context.Context, tier, jlpt string) ([]contracts.ReadingArticle, error) {
	q := `SELECT payload_json FROM reading_articles WHERE 1=1`
	var args []any
	tierTrim := strings.TrimSpace(tier)
	if tierTrim != "" && !strings.EqualFold(tierTrim, "all") {
		q += ` AND LOWER(difficulty_tier) = LOWER(?)`
		args = append(args, tierTrim)
	}
	jlptTrim := strings.TrimSpace(jlpt)
	if jlptTrim != "" && !strings.EqualFold(jlptTrim, "all") {
		if jlptNorm := normalizeJLPT(jlptTrim); jlptNorm != "" {
			q += ` AND jlpt_level = ?`
			args = append(args, jlptNorm)
		} else {
			return []contracts.ReadingArticle{}, nil
		}
	}
	q += ` ORDER BY sort_order ASC`

	rows, err := r.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	out := make([]contracts.ReadingArticle, 0, 8)
	for rows.Next() {
		var payload string
		if err := rows.Scan(&payload); err != nil {
			return nil, err
		}
		var item contracts.ReadingArticle
		if err := json.Unmarshal([]byte(payload), &item); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

// GetReadingArticle fetches a reading article by slug (or ID fallback).
func (r *Repository) GetReadingArticle(ctx context.Context, slug string) (*contracts.ReadingArticle, error) {
	trimmed := strings.TrimSpace(slug)
	if trimmed == "" {
		return nil, sql.ErrNoRows
	}
	var payload string
	err := r.db.QueryRowContext(ctx, `SELECT payload_json FROM reading_articles WHERE slug = ? OR id = ? LIMIT 1`, trimmed, trimmed).Scan(&payload)
	if err != nil {
		return nil, err
	}
	var item contracts.ReadingArticle
	if err := json.Unmarshal([]byte(payload), &item); err != nil {
		return nil, err
	}
	return &item, nil
}

// ListJlptExams returns all JLPT CBT mock exams.
func (r *Repository) ListJlptExams(ctx context.Context) ([]contracts.JlptExam, error) {
	return r.ListJlptExamsFiltered(ctx, "")
}

// ListJlptExamsFiltered returns JLPT CBT mock exams filtered directly in SQL by level.
func (r *Repository) ListJlptExamsFiltered(ctx context.Context, level string) ([]contracts.JlptExam, error) {
	q := `SELECT payload_json FROM jlpt_exams WHERE 1=1`
	var args []any
	lvl := strings.ToUpper(strings.TrimSpace(level))
	if lvl != "" && lvl != "ALL" {
		q += ` AND UPPER(level) = ?`
		args = append(args, lvl)
	}
	q += ` ORDER BY sort_order ASC`

	rows, err := r.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	out := make([]contracts.JlptExam, 0, 4)
	for rows.Next() {
		var payload string
		if err := rows.Scan(&payload); err != nil {
			return nil, err
		}
		var item contracts.JlptExam
		if err := json.Unmarshal([]byte(payload), &item); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

// GetJlptExam fetches a single JLPT CBT mock exam by ID (or level fallback like "N5").
func (r *Repository) GetJlptExam(ctx context.Context, id string) (*contracts.JlptExam, error) {
	trimmed := strings.TrimSpace(id)
	if trimmed == "" {
		return nil, sql.ErrNoRows
	}
	var payload string
	err := r.db.QueryRowContext(
		ctx,
		`SELECT payload_json FROM jlpt_exams WHERE id = ? OR UPPER(level) = UPPER(?) ORDER BY sort_order ASC LIMIT 1`,
		trimmed, trimmed,
	).Scan(&payload)
	if err != nil {
		return nil, err
	}
	var item contracts.JlptExam
	if err := json.Unmarshal([]byte(payload), &item); err != nil {
		return nil, err
	}
	return &item, nil
}

// IsAllLatinOrSpace checks if a string contains only ASCII letters and spaces.
func IsAllLatinOrSpace(s string) bool {
	for _, r := range s {
		if !((r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || unicode.IsSpace(r)) {
			return false
		}
	}
	return true
}
