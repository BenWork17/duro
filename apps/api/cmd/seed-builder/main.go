// Command seed-builder compiles apps/api/data/seed/*.json open-data files into
// apps/api/data/duro_dict.db (SQLite FTS5 trigram + unicode61, optimized & analyzed)
// and exports apps/web/static/data/{core-seed.json,kanjivg-bundle.json}.
package main

import (
	"flag"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/dict"
)

func resolveDefaultWebStaticDir() string {
	candidates := []string{
		"../web/static/data",
		"apps/web/static/data",
		"../../apps/web/static/data",
	}
	for _, c := range candidates {
		parent := filepath.Dir(c) // .../static
		if info, err := os.Stat(parent); err == nil && info.IsDir() {
			return c
		}
	}
	return ""
}

func main() {
	var (
		inputDir     string
		outputDB     string
		webStaticDir string
		skipWeb      bool
	)

	flag.StringVar(&inputDir, "input", "./data/seed", "Path to seed JSON directory")
	flag.StringVar(&outputDB, "output", "./data/duro_dict.db", "Output SQLite FTS5 duro_dict.db path")
	flag.StringVar(&webStaticDir, "web-static", "", "Output directory for core-seed.json and kanjivg-bundle.json (auto-detected if empty)")
	flag.BoolVar(&skipWeb, "skip-web", false, "Skip exporting apps/web/static/data JSON bundles")
	flag.Parse()

	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	start := time.Now()

	resolvedSeedDir, err := dict.ResolveSeedDir(inputDir)
	if err != nil {
		logger.Error("failed to locate seed directory", slog.String("input", inputDir), slog.Any("error", err))
		os.Exit(1)
	}

	corpus, stats, err := dict.BuildSeedDB(outputDB, resolvedSeedDir)
	if err != nil {
		logger.Error("failed to build duro_dict.db", slog.Any("error", err))
		os.Exit(1)
	}

	if !skipWeb {
		targetWebDir := webStaticDir
		if targetWebDir == "" {
			targetWebDir = resolveDefaultWebStaticDir()
		}
		if targetWebDir != "" {
			if err := dict.ExportWebStaticBundles(corpus, targetWebDir); err != nil {
				logger.Error("failed to export web static JSON bundles", slog.String("dir", targetWebDir), slog.Any("error", err))
				os.Exit(1)
			}
			logger.Info("exported web static bundles",
				slog.String("core_seed", filepath.Join(targetWebDir, "core-seed.json")),
				slog.String("kanjivg_bundle", filepath.Join(targetWebDir, "kanjivg-bundle.json")),
			)
		}
	}

	fmt.Printf(
		"seed-builder complete in %s -> %s (vocab=%d, kanji=%d, radicals=%d, grammar=%d, clusters=%d, phonetic_families=%d, examples=%d, reading=%d, jlpt_exams=%d)\n",
		time.Since(start).Round(time.Millisecond),
		outputDB,
		stats.VocabCount,
		stats.KanjiCount,
		stats.RadicalCount,
		stats.GrammarCount,
		stats.GrammarClusterCount,
		stats.PhoneticFamilyCount,
		stats.ExampleCount,
		stats.ReadingArticleCount,
		stats.JlptExamCount,
	)
}
