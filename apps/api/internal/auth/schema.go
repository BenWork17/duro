// Package auth implements Duro's pure-Go authentication, Argon2id/PBKDF2 password
// security, SHA-256 opaque sessions (Bearer + HttpOnly cookie), Google OAuth 2.0 PKCE
// with 60s one-time tickets, brute-force lockouts, and safe admin bootstrapping.
package auth

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"fmt"
	"net/mail"
	"strings"
	"time"
)

// ISO8601Millis matches JavaScript Date.prototype.toISOString() for lexicographical LWW ordering.
const ISO8601Millis = "2006-01-02T15:04:05.000Z"

// FormatISO formats a timestamp in UTC ISO-8601 with millisecond precision.
func FormatISO(t time.Time) string {
	return t.UTC().Format(ISO8601Millis)
}

// ParseISO parses ISO-8601 / RFC3339 timestamps with or without fractional seconds.
func ParseISO(raw string) (time.Time, bool) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return time.Time{}, false
	}
	for _, layout := range []string{
		time.RFC3339Nano,
		ISO8601Millis,
		time.RFC3339,
		"2006-01-02 15:04:05",
		"2006-01-02",
	} {
		if t, err := time.Parse(layout, s); err == nil {
			return t.UTC(), true
		}
	}
	return time.Time{}, false
}

// NewID generates a collision-resistant identifier formatted as "<prefix>_<24hex>".
func NewID(prefix string) (string, error) {
	var buf [12]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return "", fmt.Errorf("auth.NewID rand: %w", err)
	}
	return prefix + "_" + hex.EncodeToString(buf[:]), nil
}

// NormalizeEmail lowercases and trims surrounding whitespace from an email address.
func NormalizeEmail(raw string) string {
	return strings.ToLower(strings.TrimSpace(raw))
}

// IsValidEmail validates an email address, allowing standard TLDs as well as .local and .test domains.
func IsValidEmail(email string) bool {
	norm := NormalizeEmail(email)
	if len(norm) < 5 || len(norm) > 254 || strings.ContainsAny(norm, " \t\r\n") {
		return false
	}
	addr, err := mail.ParseAddress(norm)
	if err != nil || NormalizeEmail(addr.Address) != norm {
		return false
	}
	at := strings.LastIndexByte(norm, '@')
	if at <= 0 || at >= len(norm)-3 {
		return false
	}
	domain := norm[at+1:]
	dot := strings.IndexByte(domain, '.')
	return dot > 0 && dot < len(domain)-1
}

// NormalizeJlptLevel normalizes a JLPT target level ("N5".."N1"), defaulting empty values to "N3".
func NormalizeJlptLevel(raw string) (string, bool) {
	trimmed := strings.ToUpper(strings.TrimSpace(raw))
	if trimmed == "" {
		return "N3", true
	}
	switch trimmed {
	case "N5", "N4", "N3", "N2", "N1":
		return trimmed, true
	default:
		return "", false
	}
}

const runtimeSchemaDDL = `
CREATE TABLE IF NOT EXISTS users (
    id                TEXT PRIMARY KEY,
    email             TEXT NOT NULL UNIQUE,
    display_name      TEXT NOT NULL,
    avatar_url        TEXT NOT NULL DEFAULT '',
    password_hash     TEXT NOT NULL DEFAULT '',
    role              TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    status            TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
    target_jlpt_level TEXT NOT NULL DEFAULT 'N3' CHECK (target_jlpt_level IN ('N5', 'N4', 'N3', 'N2', 'N1')),
    auth_providers    TEXT NOT NULL DEFAULT '["password"]',
    email_verified    INTEGER NOT NULL DEFAULT 0,
    suspended_reason  TEXT NOT NULL DEFAULT '',
    last_login_at     TEXT,
    last_active_at    TEXT,
    last_sync_at      TEXT,
    sync_seq          INTEGER NOT NULL DEFAULT 0,
    created_at        TEXT NOT NULL,
    updated_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_role_status ON users(role, status);
CREATE INDEX IF NOT EXISTS idx_users_target_jlpt ON users(target_jlpt_level);
CREATE INDEX IF NOT EXISTS idx_users_created_at  ON users(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_users_last_active ON users(last_active_at DESC);

CREATE TABLE IF NOT EXISTS auth_sessions (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_sha256 TEXT NOT NULL UNIQUE,
    client_ip    TEXT NOT NULL DEFAULT '',
    user_agent   TEXT NOT NULL DEFAULT '',
    expires_at   TEXT NOT NULL,
    revoked_at   TEXT,
    last_seen_at TEXT NOT NULL,
    created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_id    ON auth_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at ON auth_sessions(expires_at);

CREATE TABLE IF NOT EXISTS oauth_accounts (
    id               TEXT PRIMARY KEY,
    user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider         TEXT NOT NULL,
    provider_user_id TEXT NOT NULL,
    provider_email   TEXT NOT NULL DEFAULT '',
    avatar_url       TEXT NOT NULL DEFAULT '',
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL,
    UNIQUE (provider, provider_user_id)
);
CREATE INDEX IF NOT EXISTS idx_oauth_accounts_user_id ON oauth_accounts(user_id);

CREATE TABLE IF NOT EXISTS oauth_states (
    state_id      TEXT PRIMARY KEY,
    kind          TEXT NOT NULL CHECK (kind IN ('pkce', 'ticket')),
    provider      TEXT NOT NULL DEFAULT 'google',
    code_verifier TEXT NOT NULL DEFAULT '',
    redirect_to   TEXT NOT NULL DEFAULT '',
    user_id       TEXT NOT NULL DEFAULT '',
    session_token TEXT NOT NULL DEFAULT '',
    expires_at    TEXT NOT NULL,
    created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_oauth_states_expires_at ON oauth_states(expires_at);

CREATE TABLE IF NOT EXISTS user_sync_records (
    user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    collection     TEXT NOT NULL CHECK (collection IN (
                       'srsCards', 'notebooks', 'notebookItems',
                       'kanjiCopyLogs', 'examAttempts', 'dailyStats', 'uiPrefs',
                       'srsReviewLogs', 'ghostReviews', 'errorBank', 'readingProgress'
                   )),
    record_id      TEXT NOT NULL,
    updated_at     TEXT NOT NULL,
    deleted_at     TEXT,
    client_version INTEGER NOT NULL DEFAULT 1,
    server_seq     INTEGER NOT NULL,
    payload_json   TEXT NOT NULL,
    PRIMARY KEY (user_id, collection, record_id)
);
CREATE INDEX IF NOT EXISTS idx_sync_records_user_seq        ON user_sync_records(user_id, server_seq);
CREATE INDEX IF NOT EXISTS idx_sync_records_user_col_active ON user_sync_records(user_id, collection, deleted_at);

CREATE TABLE IF NOT EXISTS user_study_summaries (
    user_id               TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    total_cards           INTEGER NOT NULL DEFAULT 0,
    new_cards             INTEGER NOT NULL DEFAULT 0,
    learning_cards        INTEGER NOT NULL DEFAULT 0,
    young_cards           INTEGER NOT NULL DEFAULT 0,
    mature_cards          INTEGER NOT NULL DEFAULT 0,
    mastered_cards        INTEGER NOT NULL DEFAULT 0,
    due_cards             INTEGER NOT NULL DEFAULT 0,
    leech_cards           INTEGER NOT NULL DEFAULT 0,
    retention_pct         INTEGER NOT NULL DEFAULT 0,
    mastery_unseen        INTEGER NOT NULL DEFAULT 0,
    mastery_learning      INTEGER NOT NULL DEFAULT 0,
    mastery_memorizing    INTEGER NOT NULL DEFAULT 0,
    mastery_fading_due    INTEGER NOT NULL DEFAULT 0,
    mastery_mastered      INTEGER NOT NULL DEFAULT 0,
    active_ghost_count    INTEGER NOT NULL DEFAULT 0,
    notebooks_count       INTEGER NOT NULL DEFAULT 0,
    notebook_items_count  INTEGER NOT NULL DEFAULT 0,
    kanji_sessions_count  INTEGER NOT NULL DEFAULT 0,
    kanji_avg_accuracy    REAL    NOT NULL DEFAULT 0,
    jlpt_attempts_count   INTEGER NOT NULL DEFAULT 0,
    jlpt_best_score       INTEGER NOT NULL DEFAULT 0,
    streak_days           INTEGER NOT NULL DEFAULT 0,
    last_study_date_local TEXT    NOT NULL DEFAULT '',
    total_study_seconds   INTEGER NOT NULL DEFAULT 0,
    updated_at            TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
    id             TEXT PRIMARY KEY,
    actor_user_id  TEXT,
    actor_name     TEXT NOT NULL DEFAULT '',
    actor_email    TEXT NOT NULL,
    action         TEXT NOT NULL,
    target_user_id TEXT NOT NULL DEFAULT '',
    target_name    TEXT NOT NULL DEFAULT '',
    target_email   TEXT NOT NULL DEFAULT '',
    summary_vi     TEXT NOT NULL,
    reason_vi      TEXT NOT NULL DEFAULT '',
    metadata_json  TEXT NOT NULL DEFAULT '{}',
    client_ip      TEXT NOT NULL DEFAULT '',
    created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_admin_audit_created_at ON admin_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_actor      ON admin_audit_logs(actor_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_target     ON admin_audit_logs(target_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_action     ON admin_audit_logs(action, created_at DESC);
`

// EnsureRuntimeSchema idempotently initializes all Auth, Cloud Sync, Study Summary,
// and Admin Audit tables and indexes on the duro_runtime.db WAL writer connection.
func EnsureRuntimeSchema(ctx context.Context, writer *sql.DB) error {
	if writer == nil {
		return fmt.Errorf("auth.EnsureRuntimeSchema: nil writer db")
	}
	if _, err := writer.ExecContext(ctx, runtimeSchemaDDL); err != nil {
		return fmt.Errorf("auth.EnsureRuntimeSchema exec DDL: %w", err)
	}

	// Idempotent column upgrades if duro_runtime.db existed from an earlier revision.
	upgrades := []struct {
		table   string
		col     string
		colSpec string
	}{
		{"user_study_summaries", "retention_pct", "INTEGER NOT NULL DEFAULT 0"},
		{"user_study_summaries", "mastery_unseen", "INTEGER NOT NULL DEFAULT 0"},
		{"user_study_summaries", "mastery_learning", "INTEGER NOT NULL DEFAULT 0"},
		{"user_study_summaries", "mastery_memorizing", "INTEGER NOT NULL DEFAULT 0"},
		{"user_study_summaries", "mastery_fading_due", "INTEGER NOT NULL DEFAULT 0"},
		{"user_study_summaries", "mastery_mastered", "INTEGER NOT NULL DEFAULT 0"},
		{"user_study_summaries", "active_ghost_count", "INTEGER NOT NULL DEFAULT 0"},
		{"admin_audit_logs", "actor_name", "TEXT NOT NULL DEFAULT ''"},
		{"admin_audit_logs", "target_name", "TEXT NOT NULL DEFAULT ''"},
		{"admin_audit_logs", "reason_vi", "TEXT NOT NULL DEFAULT ''"},
	}
	for _, u := range upgrades {
		if err := ensureTableColumn(ctx, writer, u.table, u.col, u.colSpec); err != nil {
			return err
		}
	}
	return nil
}

func ensureTableColumn(ctx context.Context, writer *sql.DB, table, col, colSpec string) error {
	rows, err := writer.QueryContext(ctx, fmt.Sprintf("PRAGMA table_info(%s)", table))
	if err != nil {
		return fmt.Errorf("auth.ensureTableColumn pragma %s: %w", table, err)
	}
	defer rows.Close()

	for rows.Next() {
		var (
			cid       int
			name      string
			ctype     string
			notnull   int
			dfltValue sql.NullString
			pk        int
		)
		if err := rows.Scan(&cid, &name, &ctype, &notnull, &dfltValue, &pk); err != nil {
			return fmt.Errorf("auth.ensureTableColumn scan %s: %w", table, err)
		}
		if strings.EqualFold(name, col) {
			return nil
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}

	alterSQL := fmt.Sprintf("ALTER TABLE %s ADD COLUMN %s %s", table, col, colSpec)
	if _, err := writer.ExecContext(ctx, alterSQL); err != nil {
		return fmt.Errorf("auth.ensureTableColumn alter %s.%s: %w", table, col, err)
	}
	return nil
}
