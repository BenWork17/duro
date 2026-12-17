package ai

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
)

const runtimeCacheDDL = `
CREATE TABLE IF NOT EXISTS ai_explanation_cache (
	cache_key      TEXT PRIMARY KEY,
	mode           TEXT NOT NULL,
	target_type    TEXT NOT NULL DEFAULT '',
	target_id      TEXT NOT NULL DEFAULT '',
	prompt_chip_id TEXT NOT NULL DEFAULT '',
	jlpt_level     TEXT NOT NULL DEFAULT '',
	events_json    TEXT NOT NULL,
	hit_count      INTEGER NOT NULL DEFAULT 0,
	created_at     INTEGER NOT NULL,
	updated_at     INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_cache_target
	ON ai_explanation_cache(mode, target_type, target_id);

CREATE TABLE IF NOT EXISTS ai_usage_quotas (
	quota_date  TEXT NOT NULL,
	client_key  TEXT NOT NULL,
	request_cnt INTEGER NOT NULL DEFAULT 0,
	token_est   INTEGER NOT NULL DEFAULT 0,
	updated_at  INTEGER NOT NULL,
	PRIMARY KEY (quota_date, client_key)
);
`

// CacheStore manages deterministic SHA-256 explanation caching (< 1ms hit) and
// daily token/request quotas on duro_runtime.db (1 WAL writer, N readers).
type CacheStore struct {
	writer  *sql.DB
	reader  *sql.DB
	writeMu sync.Mutex
}

// NewCacheStore wraps writer and reader SQLite pools for duro_runtime.db.
// If reader is nil, writer is used for reads as well (convenient for single-conn tests).
func NewCacheStore(writer, reader *sql.DB) (*CacheStore, error) {
	if writer == nil && reader == nil {
		return &CacheStore{}, nil
	}
	if reader == nil {
		reader = writer
	}
	if writer == nil {
		writer = reader
	}
	cs := &CacheStore{
		writer: writer,
		reader: reader,
	}
	if err := cs.InitSchema(context.Background()); err != nil {
		return nil, err
	}
	return cs, nil
}

// InitSchema ensures ai_explanation_cache and ai_usage_quotas exist on duro_runtime.db.
func (c *CacheStore) InitSchema(ctx context.Context) error {
	if c == nil || c.writer == nil {
		return nil
	}
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	if _, err := c.writer.ExecContext(ctx, runtimeCacheDDL); err != nil {
		return fmt.Errorf("init duro_runtime.db ai cache schema: %w", err)
	}
	return nil
}

// BuildExplainCacheKey computes a collision-free deterministic SHA-256 hex digest for Mode 1 & Mode 3 requests.
func BuildExplainCacheKey(req contracts.AIExplainRequest) string {
	norm := func(s string) string {
		return strings.Join(strings.Fields(strings.ToLower(strings.TrimSpace(s))), " ")
	}
	raw, _ := json.Marshal([]string{
		"duro-ai-v1",
		norm(req.Mode),
		norm(req.TargetType),
		norm(req.TargetID),
		norm(req.PromptChipID),
		norm(req.UserJlptLevel),
		strings.TrimSpace(req.TargetText),
		norm(req.CustomQuestionVi),
	})
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

// MaxExplainCacheEntries bounds ai_explanation_cache growth on Fly 512MB/local volumes.
const MaxExplainCacheEntries = 5000

// IsCacheableExplain returns true for deterministic Mode 1 (Micro-Tutor / Smart Prompt Chips /
// Deep Translate) and Mode 3 (Register Check) requests. Free-form CustomQuestionVi requests
// are intentionally excluded to prevent cache pollution and unbounded table growth.
func IsCacheableExplain(req contracts.AIExplainRequest) bool {
	if strings.TrimSpace(req.CustomQuestionVi) != "" {
		return false
	}
	mode := strings.ToLower(strings.TrimSpace(req.Mode))
	switch mode {
	case "", "micro_tutor", "register_check", "deep_translate":
		return strings.TrimSpace(req.TargetText) != "" ||
			strings.TrimSpace(req.TargetID) != ""
	default:
		return false
	}
}

// GetExplain retrieves a cached NDJSON event sequence in < 1ms and records hit_count.
func (c *CacheStore) GetExplain(ctx context.Context, cacheKey string) ([]contracts.AIStreamEvent, bool, error) {
	if c == nil || c.reader == nil || cacheKey == "" {
		return nil, false, nil
	}
	var rawJSON string
	err := c.reader.QueryRowContext(
		ctx,
		`SELECT events_json FROM ai_explanation_cache WHERE cache_key = ?`,
		cacheKey,
	).Scan(&rawJSON)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, err
	}

	var events []contracts.AIStreamEvent
	if err := json.Unmarshal([]byte(rawJSON), &events); err != nil {
		return nil, false, err
	}
	for i := range events {
		if events[i].Type == "turn_evaluation" {
			events[i].CacheHit = true
		}
	}

	if c.writer != nil {
		now := time.Now().UTC().Unix()
		hitCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 1*time.Second)
		c.writeMu.Lock()
		_, _ = c.writer.ExecContext(
			hitCtx,
			`UPDATE ai_explanation_cache SET hit_count = hit_count + 1, updated_at = ? WHERE cache_key = ?`,
			now, cacheKey,
		)
		c.writeMu.Unlock()
		cancel()
	}

	return events, true, nil
}

// PutExplain stores a completed NDJSON event sequence into ai_explanation_cache and enforces MaxExplainCacheEntries.
func (c *CacheStore) PutExplain(ctx context.Context, cacheKey string, req contracts.AIExplainRequest, events []contracts.AIStreamEvent) error {
	if c == nil || c.writer == nil || cacheKey == "" || len(events) == 0 {
		return nil
	}
	payload, err := json.Marshal(events)
	if err != nil {
		return err
	}
	now := time.Now().UTC().Unix()
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	_, err = c.writer.ExecContext(
		ctx,
		`INSERT INTO ai_explanation_cache (
			cache_key, mode, target_type, target_id, prompt_chip_id, jlpt_level, events_json, hit_count, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
		ON CONFLICT(cache_key) DO UPDATE SET
			events_json = excluded.events_json,
			updated_at  = excluded.updated_at`,
		cacheKey,
		strings.TrimSpace(req.Mode),
		strings.TrimSpace(req.TargetType),
		strings.TrimSpace(req.TargetID),
		strings.TrimSpace(req.PromptChipID),
		strings.TrimSpace(req.UserJlptLevel),
		string(payload),
		now,
		now,
	)
	if err != nil {
		return err
	}
	_, _ = c.writer.ExecContext(
		ctx,
		`DELETE FROM ai_explanation_cache
		 WHERE cache_key IN (
			SELECT cache_key FROM ai_explanation_cache
			ORDER BY updated_at DESC, created_at DESC
			LIMIT -1 OFFSET ?
		 )`,
		MaxExplainCacheEntries,
	)
	return nil
}

// PurgeCache clears all cached AI explanations and returns the number of removed entries.
func (c *CacheStore) PurgeCache(ctx context.Context) (int64, error) {
	if c == nil || c.writer == nil {
		return 0, nil
	}
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	res, err := c.writer.ExecContext(ctx, `DELETE FROM ai_explanation_cache`)
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	return n, nil
}

// CacheCount returns the current number of cached AI explanations.
func (c *CacheStore) CacheCount(ctx context.Context) (int, error) {
	if c == nil || c.reader == nil {
		return 0, nil
	}
	var cnt int
	if err := c.reader.QueryRowContext(ctx, `SELECT COUNT(*) FROM ai_explanation_cache`).Scan(&cnt); err != nil {
		return 0, err
	}
	return cnt, nil
}

// CleanupOld prunes stale ai_usage_quotas (>45 days) and stale/excess ai_explanation_cache (>30 days or >MaxExplainCacheEntries).
func (c *CacheStore) CleanupOld(ctx context.Context, now time.Time) error {
	if c == nil || c.writer == nil {
		return nil
	}
	quotaCutoff := now.UTC().AddDate(0, 0, -45).Format("2006-01-02")
	cacheCutoff := now.UTC().AddDate(0, 0, -30).Unix()

	c.writeMu.Lock()
	defer c.writeMu.Unlock()

	if _, err := c.writer.ExecContext(ctx, `DELETE FROM ai_usage_quotas WHERE quota_date < ?`, quotaCutoff); err != nil {
		return fmt.Errorf("ai.CleanupOld quotas: %w", err)
	}
	if _, err := c.writer.ExecContext(ctx, `DELETE FROM ai_explanation_cache WHERE updated_at < ?`, cacheCutoff); err != nil {
		return fmt.Errorf("ai.CleanupOld cache age: %w", err)
	}
	if _, err := c.writer.ExecContext(
		ctx,
		`DELETE FROM ai_explanation_cache
		 WHERE cache_key IN (
			SELECT cache_key FROM ai_explanation_cache
			ORDER BY updated_at DESC, created_at DESC
			LIMIT -1 OFFSET ?
		 )`,
		MaxExplainCacheEntries,
	); err != nil {
		return fmt.Errorf("ai.CleanupOld cache cap: %w", err)
	}
	return nil
}

// CheckAndIncrementQuota atomically checks and increments daily fresh AI requests per clientKey on ai_usage_quotas.
func (c *CacheStore) CheckAndIncrementQuota(ctx context.Context, clientKey string, dailyLimit int, tokenEst int) (bool, int, error) {
	if c == nil || c.writer == nil || dailyLimit <= 0 {
		return true, dailyLimit, nil
	}
	if clientKey == "" {
		clientKey = "anonymous"
	}
	today := time.Now().UTC().Format("2006-01-02")
	now := time.Now().UTC().Unix()

	c.writeMu.Lock()
	defer c.writeMu.Unlock()

	var updatedCount int
	err := c.writer.QueryRowContext(
		ctx,
		`INSERT INTO ai_usage_quotas (quota_date, client_key, request_cnt, token_est, updated_at)
		 VALUES (?, ?, 1, ?, ?)
		 ON CONFLICT(quota_date, client_key) DO UPDATE SET
		   request_cnt = ai_usage_quotas.request_cnt + 1,
		   token_est   = ai_usage_quotas.token_est + excluded.token_est,
		   updated_at  = excluded.updated_at
		 WHERE ai_usage_quotas.request_cnt < ?
		 RETURNING request_cnt`,
		today, clientKey, max(0, tokenEst), now, dailyLimit,
	).Scan(&updatedCount)
	if errors.Is(err, sql.ErrNoRows) {
		return false, 0, nil
	}
	if err != nil {
		return false, 0, err
	}
	rem := max(0, dailyLimit-updatedCount)
	return true, rem, nil
}
