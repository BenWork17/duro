// Package sqlitepool provides pure-Go SQLite connection pools (modernc.org/sqlite, CGO_ENABLED=0)
// separated into an immutable Read-Only memory-mapped dictionary pool (duro_dict.db)
// and a WAL-mode 1-Writer / N-Readers runtime pool (duro_runtime.db).
package sqlitepool

import (
	"database/sql"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"runtime"

	_ "modernc.org/sqlite"
)

// buildFileURI constructs a driver-compatible file: URI for modernc.org/sqlite
// with explicit query parameters and PRAGMAs applied to every connection in the pool.
func buildFileURI(absPath string, queryParams []string) string {
	slashPath := filepath.ToSlash(absPath)
	u := url.URL{
		Scheme: "file",
		Path:   slashPath,
	}
	raw := u.String()
	if len(queryParams) == 0 {
		return raw
	}
	q := ""
	for i, p := range queryParams {
		if i > 0 {
			q += "&"
		}
		q += p
	}
	return raw + "?" + q
}

// OpenDictRO opens duro_dict.db in strict Read-Only mode with 512MB mmap,
// in-memory temp store, query_only enforcement, and concurrent reader connections.
func OpenDictRO(dbPath string) (*sql.DB, error) {
	if dbPath == "" {
		return nil, fmt.Errorf("sqlitepool.OpenDictRO: empty dbPath")
	}
	absPath, err := filepath.Abs(dbPath)
	if err != nil {
		return nil, fmt.Errorf("sqlitepool.OpenDictRO resolve path: %w", err)
	}
	info, err := os.Stat(absPath)
	if err != nil {
		return nil, fmt.Errorf("sqlitepool.OpenDictRO stat %s: %w", absPath, err)
	}
	if info.IsDir() {
		return nil, fmt.Errorf("sqlitepool.OpenDictRO path %s is a directory", absPath)
	}

	dsn := buildFileURI(absPath, []string{
		"mode=ro",
		"_pragma=mmap_size(536870912)",
		"_pragma=temp_store(MEMORY)",
		"_pragma=query_only(ON)",
		"_pragma=cache_size(-65536)",
	})

	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("sqlitepool.OpenDictRO open: %w", err)
	}

	maxConns := max(4, 2*runtime.NumCPU())
	db.SetMaxOpenConns(maxConns)
	db.SetMaxIdleConns(maxConns)
	db.SetConnMaxLifetime(0)

	if err := db.Ping(); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("sqlitepool.OpenDictRO ping: %w", err)
	}

	// Explicitly verify/apply required PRAGMAs on initial warm connection.
	if _, err := db.Exec(`PRAGMA mmap_size=536870912; PRAGMA temp_store=MEMORY; PRAGMA query_only=ON;`); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("sqlitepool.OpenDictRO apply pragmas: %w", err)
	}

	return db, nil
}

// OpenRuntimeWAL opens duro_runtime.db in WAL mode with NORMAL synchronous durability
// and 5000ms busy_timeout, returning a serialized single-connection writer pool
// and a concurrent multi-connection reader pool.
func OpenRuntimeWAL(dbPath string) (writer *sql.DB, reader *sql.DB, err error) {
	if dbPath == "" {
		return nil, nil, fmt.Errorf("sqlitepool.OpenRuntimeWAL: empty dbPath")
	}
	absPath, err := filepath.Abs(dbPath)
	if err != nil {
		return nil, nil, fmt.Errorf("sqlitepool.OpenRuntimeWAL resolve path: %w", err)
	}
	if err := os.MkdirAll(filepath.Dir(absPath), 0o755); err != nil {
		return nil, nil, fmt.Errorf("sqlitepool.OpenRuntimeWAL mkdir: %w", err)
	}

	writerDSN := buildFileURI(absPath, []string{
		"mode=rwc",
		"_txlock=immediate",
		"_pragma=journal_mode(WAL)",
		"_pragma=synchronous(NORMAL)",
		"_pragma=busy_timeout(5000)",
		"_pragma=temp_store(MEMORY)",
		"_pragma=foreign_keys(ON)",
	})

	writer, err = sql.Open("sqlite", writerDSN)
	if err != nil {
		return nil, nil, fmt.Errorf("sqlitepool.OpenRuntimeWAL open writer: %w", err)
	}
	writer.SetMaxOpenConns(1)
	writer.SetMaxIdleConns(1)
	writer.SetConnMaxLifetime(0)

	if err := writer.Ping(); err != nil {
		_ = writer.Close()
		return nil, nil, fmt.Errorf("sqlitepool.OpenRuntimeWAL ping writer: %w", err)
	}
	if _, err := writer.Exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000;`); err != nil {
		_ = writer.Close()
		return nil, nil, fmt.Errorf("sqlitepool.OpenRuntimeWAL init WAL pragmas: %w", err)
	}

	readerDSN := buildFileURI(absPath, []string{
		"mode=ro",
		"_pragma=journal_mode(WAL)",
		"_pragma=synchronous(NORMAL)",
		"_pragma=busy_timeout(5000)",
		"_pragma=query_only(ON)",
		"_pragma=temp_store(MEMORY)",
		"_pragma=mmap_size(67108864)",
	})

	reader, err = sql.Open("sqlite", readerDSN)
	if err != nil {
		_ = writer.Close()
		return nil, nil, fmt.Errorf("sqlitepool.OpenRuntimeWAL open reader: %w", err)
	}

	readerConns := max(4, runtime.NumCPU())
	reader.SetMaxOpenConns(readerConns)
	reader.SetMaxIdleConns(readerConns)
	reader.SetConnMaxLifetime(0)

	if err := reader.Ping(); err != nil {
		_ = reader.Close()
		_ = writer.Close()
		return nil, nil, fmt.Errorf("sqlitepool.OpenRuntimeWAL ping reader: %w", err)
	}

	return writer, reader, nil
}
