package auth

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/BenWork17/duro/apps/api/internal/dict"
)

var (
	ErrEmailExists          = errors.New("email already registered")
	ErrUserNotFound         = errors.New("user not found")
	ErrInvalidCredentials   = errors.New("invalid email or password")
	ErrSessionExpired       = errors.New("session expired or revoked")
	ErrAccountSuspended     = errors.New("account is suspended")
	ErrInvalidInput         = errors.New("invalid input")
	ErrInvalidOAuthState    = errors.New("invalid or expired oauth state")
	ErrInvalidOAuthTicket   = errors.New("invalid or expired oauth ticket")
	ErrOAuthEmailUnverified = errors.New("oauth email is not verified")
)

// UserRecord wraps contracts.AuthUser with internal security fields stored in SQLite.
type UserRecord struct {
	User            contracts.AuthUser
	PasswordHash    string
	SuspendedReason string
	LastActiveAt    string
}

// SessionInfo holds a validated user and session metadata attached to request context.
type SessionInfo struct {
	User      contracts.AuthUser
	SessionID string
	ExpiresAt string
}

// Store manages persistence for users, SHA-256 sessions, and Google OAuth PKCE states/tickets
// on duro_runtime.db (1-Writer / N-Readers WAL pool).
type Store struct {
	writer         *sql.DB
	reader         *sql.DB
	sessionTTL     time.Duration
	allowLocalHTTP bool
}

// NewStore creates an Auth Store over the duro_runtime.db writer and reader pools.
func NewStore(writer, reader *sql.DB) *Store {
	if reader == nil {
		reader = writer
	}
	return &Store{
		writer:     writer,
		reader:     reader,
		sessionTTL: DefaultSessionTTL,
	}
}

// SetAllowLocalHTTP configures whether http://localhost avatar URLs are accepted in local/dev environments.
func (s *Store) SetAllowLocalHTTP(allow bool) {
	if s != nil {
		s.allowLocalHTTP = allow
	}
}

// Writer exposes the underlying single-connection WAL writer pool.
func (s *Store) Writer() *sql.DB { return s.writer }

// Reader exposes the underlying concurrent WAL reader pool.
func (s *Store) Reader() *sql.DB { return s.reader }

type rowScanner interface {
	Scan(dest ...any) error
}

const userSelectCols = `
	u.id, u.email, u.display_name, u.avatar_url, u.password_hash,
	u.role, u.status, u.target_jlpt_level, u.auth_providers, u.email_verified,
	u.plan_tier, u.plan_status, u.plan_started_at, u.plan_expires_at,
	u.plan_source, u.plan_granted_by, u.plan_note,
	u.suspended_reason, COALESCE(u.last_login_at, ''), COALESCE(u.last_active_at, ''),
	COALESCE(u.last_sync_at, ''), u.sync_seq, u.created_at, u.updated_at
`

func scanUserRecord(sc rowScanner) (UserRecord, error) {
	var (
		rec           UserRecord
		providersJSON string
		emailVerified int
	)
	err := sc.Scan(
		&rec.User.ID,
		&rec.User.Email,
		&rec.User.DisplayName,
		&rec.User.AvatarURL,
		&rec.PasswordHash,
		&rec.User.Role,
		&rec.User.Status,
		&rec.User.TargetJlptLevel,
		&providersJSON,
		&emailVerified,
		&rec.User.PlanTier,
		&rec.User.PlanStatus,
		&rec.User.PlanStartedAt,
		&rec.User.PlanExpiresAt,
		&rec.User.PlanSource,
		&rec.User.PlanGrantedBy,
		&rec.User.PlanNote,
		&rec.SuspendedReason,
		&rec.User.LastLoginAt,
		&rec.LastActiveAt,
		&rec.User.LastSyncAt,
		&rec.User.SyncSeq,
		&rec.User.CreatedAt,
		&rec.User.UpdatedAt,
	)
	if err != nil {
		return UserRecord{}, err
	}
	rec.User.EmailVerified = emailVerified != 0
	rec.User.AuthProviders = parseProvidersJSON(providersJSON)
	if rec.User.PlanTier == "" {
		rec.User.PlanTier = "free"
	}
	if rec.User.PlanStatus == "" {
		rec.User.PlanStatus = "active"
	}
	return rec, nil
}

func parseProvidersJSON(raw string) []string {
	var list []string
	if err := json.Unmarshal([]byte(raw), &list); err == nil && len(list) > 0 {
		return list
	}
	return []string{"password"}
}

func encodeProvidersJSON(providers []string) string {
	seen := make(map[string]bool, len(providers))
	clean := make([]string, 0, len(providers))
	for _, p := range providers {
		t := strings.ToLower(strings.TrimSpace(p))
		if t != "" && !seen[t] {
			seen[t] = true
			clean = append(clean, t)
		}
	}
	if len(clean) == 0 {
		clean = []string{"password"}
	}
	b, _ := json.Marshal(clean)
	return string(b)
}

func isUniqueConstraintErr(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "unique constraint failed") || strings.Contains(msg, "constraint failed: unique")
}

// GetUserByID fetches a user by primary key from the WAL reader pool.
func (s *Store) GetUserByID(ctx context.Context, userID string) (UserRecord, error) {
	row := s.reader.QueryRowContext(ctx,
		`SELECT `+userSelectCols+` FROM users u WHERE u.id = ?`,
		strings.TrimSpace(userID),
	)
	rec, err := scanUserRecord(row)
	if errors.Is(err, sql.ErrNoRows) {
		return UserRecord{}, ErrUserNotFound
	}
	if err != nil {
		return UserRecord{}, fmt.Errorf("auth.GetUserByID: %w", err)
	}
	return rec, nil
}

// GetUserByEmail fetches a user by normalized email from the WAL reader pool.
func (s *Store) GetUserByEmail(ctx context.Context, email string) (UserRecord, error) {
	norm := NormalizeEmail(email)
	row := s.reader.QueryRowContext(ctx,
		`SELECT `+userSelectCols+` FROM users u WHERE u.email = ?`,
		norm,
	)
	rec, err := scanUserRecord(row)
	if errors.Is(err, sql.ErrNoRows) {
		return UserRecord{}, ErrUserNotFound
	}
	if err != nil {
		return UserRecord{}, fmt.Errorf("auth.GetUserByEmail: %w", err)
	}
	return rec, nil
}

// RegisterUser creates a new learner account (hashing Argon2id outside the SQLite lock),
// initializes user_study_summaries, and issues an opaque SHA-256 session.
func (s *Store) RegisterUser(
	ctx context.Context,
	req contracts.AuthRegisterRequest,
	clientIP, userAgent string,
	now time.Time,
) (contracts.AuthSessionResponse, error) {
	normEmail := NormalizeEmail(req.Email)
	if !IsValidEmail(normEmail) {
		return contracts.AuthSessionResponse{}, fmt.Errorf("%w: email", ErrInvalidInput)
	}
	if err := ValidatePasswordLength(req.Password); err != nil {
		return contracts.AuthSessionResponse{}, fmt.Errorf("%w: %w", ErrInvalidInput, err)
	}
	displayName := strings.TrimSpace(req.DisplayName)
	if displayName == "" || len([]rune(displayName)) > 80 {
		return contracts.AuthSessionResponse{}, fmt.Errorf("%w: displayName", ErrInvalidInput)
	}
	jlpt, ok := NormalizeJlptLevel(req.TargetJlptLevel)
	if !ok {
		return contracts.AuthSessionResponse{}, fmt.Errorf("%w: targetJlptLevel", ErrInvalidInput)
	}

	// Derive Argon2id hash before acquiring the serialized rtWriter lock.
	pwHash, err := HashPasswordArgon2id(req.Password)
	if err != nil {
		return contracts.AuthSessionResponse{}, err
	}
	userID, err := NewID("usr")
	if err != nil {
		return contracts.AuthSessionResponse{}, err
	}
	sessionID, err := NewID("ses")
	if err != nil {
		return contracts.AuthSessionResponse{}, err
	}
	rawToken, tokenSHA, err := GenerateSessionToken()
	if err != nil {
		return contracts.AuthSessionResponse{}, err
	}

	nowISO := FormatISO(now)
	expiresISO := FormatISO(now.Add(s.sessionTTL))
	providers := []string{"password"}
	providersJSON := encodeProvidersJSON(providers)
	foldedName := dict.FoldVietnamese(displayName)

	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return contracts.AuthSessionResponse{}, fmt.Errorf("auth.RegisterUser begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.ExecContext(ctx, `
		INSERT INTO users (
			id, email, display_name, display_name_folded, avatar_url, password_hash,
			role, status, target_jlpt_level, auth_providers, email_verified,
			plan_tier, plan_status, plan_started_at, plan_expires_at, plan_source, plan_granted_by, plan_note,
			suspended_reason, last_login_at, last_active_at, last_sync_at,
			sync_seq, created_at, updated_at
		) VALUES (?, ?, ?, ?, '', ?, 'user', 'active', ?, ?, 0, 'free', 'active', ?, '', 'system', '', '', '', ?, ?, NULL, 0, ?, ?)
	`, userID, normEmail, displayName, foldedName, pwHash, jlpt, providersJSON, nowISO, nowISO, nowISO, nowISO, nowISO)
	if err != nil {
		if isUniqueConstraintErr(err) {
			return contracts.AuthSessionResponse{}, ErrEmailExists
		}
		return contracts.AuthSessionResponse{}, fmt.Errorf("auth.RegisterUser insert user: %w", err)
	}

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO user_study_summaries (user_id, updated_at) VALUES (?, ?)
		ON CONFLICT(user_id) DO NOTHING
	`, userID, nowISO); err != nil {
		return contracts.AuthSessionResponse{}, fmt.Errorf("auth.RegisterUser init summary: %w", err)
	}

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO auth_sessions (
			id, user_id, token_sha256, client_ip, user_agent,
			expires_at, revoked_at, last_seen_at, created_at
		) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)
	`, sessionID, userID, tokenSHA, truncateStr(clientIP, 64), truncateStr(userAgent, 256), expiresISO, nowISO, nowISO); err != nil {
		return contracts.AuthSessionResponse{}, fmt.Errorf("auth.RegisterUser insert session: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return contracts.AuthSessionResponse{}, fmt.Errorf("auth.RegisterUser commit: %w", err)
	}

	return contracts.AuthSessionResponse{
		User: contracts.AuthUser{
			ID:              userID,
			Email:           normEmail,
			DisplayName:     displayName,
			Role:            "user",
			Status:          "active",
			TargetJlptLevel: jlpt,
			AuthProviders:   providers,
			EmailVerified:   false,
			PlanTier:        "free",
			PlanStatus:      "active",
			PlanStartedAt:   nowISO,
			PlanSource:      "system",
			LastLoginAt:     nowISO,
			SyncSeq:         0,
			CreatedAt:       nowISO,
			UpdatedAt:       nowISO,
		},
		SessionToken: rawToken,
		ExpiresAt:    expiresISO,
	}, nil
}

// AuthenticatePassword verifies email & password in constant time (running VerifyDummyPassword
// when an email is unknown or OAuth-only) and creates a new SHA-256 session.
func (s *Store) AuthenticatePassword(
	ctx context.Context,
	email, password, clientIP, userAgent string,
	now time.Time,
) (contracts.AuthSessionResponse, error) {
	normEmail := NormalizeEmail(email)
	if normEmail == "" || password == "" {
		VerifyDummyPassword(password)
		return contracts.AuthSessionResponse{}, ErrInvalidCredentials
	}

	rec, err := s.GetUserByEmail(ctx, normEmail)
	if errors.Is(err, ErrUserNotFound) || rec.PasswordHash == "" {
		VerifyDummyPassword(password)
		return contracts.AuthSessionResponse{}, ErrInvalidCredentials
	}
	if err != nil {
		return contracts.AuthSessionResponse{}, err
	}

	ok, err := VerifyPassword(password, rec.PasswordHash)
	if err != nil || !ok {
		return contracts.AuthSessionResponse{}, ErrInvalidCredentials
	}
	if rec.User.Status == "suspended" {
		return contracts.AuthSessionResponse{}, ErrAccountSuspended
	}

	return s.createSessionForUser(ctx, rec.User.ID, clientIP, userAgent, now)
}

func (s *Store) createSessionForUser(
	ctx context.Context,
	userID, clientIP, userAgent string,
	now time.Time,
) (contracts.AuthSessionResponse, error) {
	sessionID, err := NewID("ses")
	if err != nil {
		return contracts.AuthSessionResponse{}, err
	}
	rawToken, tokenSHA, err := GenerateSessionToken()
	if err != nil {
		return contracts.AuthSessionResponse{}, err
	}
	nowISO := FormatISO(now)
	expiresISO := FormatISO(now.Add(s.sessionTTL))

	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return contracts.AuthSessionResponse{}, fmt.Errorf("auth.createSessionForUser begin: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	if _, err := tx.ExecContext(ctx, `
		UPDATE users SET last_login_at = ?, last_active_at = ? WHERE id = ?
	`, nowISO, nowISO, userID); err != nil {
		return contracts.AuthSessionResponse{}, fmt.Errorf("auth.createSessionForUser touch user: %w", err)
	}

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO auth_sessions (
			id, user_id, token_sha256, client_ip, user_agent,
			expires_at, revoked_at, last_seen_at, created_at
		) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)
	`, sessionID, userID, tokenSHA, truncateStr(clientIP, 64), truncateStr(userAgent, 256), expiresISO, nowISO, nowISO); err != nil {
		return contracts.AuthSessionResponse{}, fmt.Errorf("auth.createSessionForUser insert session: %w", err)
	}

	row := tx.QueryRowContext(ctx, `SELECT `+userSelectCols+` FROM users u WHERE u.id = ?`, userID)
	rec, err := scanUserRecord(row)
	if err != nil {
		return contracts.AuthSessionResponse{}, fmt.Errorf("auth.createSessionForUser reload user: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return contracts.AuthSessionResponse{}, fmt.Errorf("auth.createSessionForUser commit: %w", err)
	}

	return contracts.AuthSessionResponse{
		User:         rec.User,
		SessionToken: rawToken,
		ExpiresAt:    expiresISO,
	}, nil
}

// ValidateSession verifies a raw opaque session token by SHA-256 lookup against auth_sessions + users.
func (s *Store) ValidateSession(ctx context.Context, rawToken string, now time.Time) (SessionInfo, error) {
	tokenSHA := HashSessionToken(rawToken)
	if tokenSHA == "" {
		return SessionInfo{}, ErrSessionExpired
	}

	row := s.reader.QueryRowContext(ctx, `
		SELECT
			s.id, s.expires_at, COALESCE(s.revoked_at, ''), s.last_seen_at,
			`+userSelectCols+`
		FROM auth_sessions s
		JOIN users u ON u.id = s.user_id
		WHERE s.token_sha256 = ?
	`, tokenSHA)

	var (
		sessionID string
		expiresAt string
		revokedAt string
		lastSeen  string
		rec       UserRecord
		provJSON  string
		emailVer  int
	)
	err := row.Scan(
		&sessionID, &expiresAt, &revokedAt, &lastSeen,
		&rec.User.ID, &rec.User.Email, &rec.User.DisplayName, &rec.User.AvatarURL, &rec.PasswordHash,
		&rec.User.Role, &rec.User.Status, &rec.User.TargetJlptLevel, &provJSON, &emailVer,
		&rec.User.PlanTier, &rec.User.PlanStatus, &rec.User.PlanStartedAt, &rec.User.PlanExpiresAt,
		&rec.User.PlanSource, &rec.User.PlanGrantedBy, &rec.User.PlanNote,
		&rec.SuspendedReason, &rec.User.LastLoginAt, &rec.LastActiveAt, &rec.User.LastSyncAt,
		&rec.User.SyncSeq, &rec.User.CreatedAt, &rec.User.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return SessionInfo{}, ErrSessionExpired
	}
	if err != nil {
		return SessionInfo{}, fmt.Errorf("auth.ValidateSession scan: %w", err)
	}

	if rec.User.Status == "suspended" {
		return SessionInfo{}, ErrAccountSuspended
	}
	nowISO := FormatISO(now)
	if revokedAt != "" || expiresAt <= nowISO {
		return SessionInfo{}, ErrSessionExpired
	}

	rec.User.EmailVerified = emailVer != 0
	rec.User.AuthProviders = parseProvidersJSON(provJSON)
	if rec.User.PlanTier == "" {
		rec.User.PlanTier = "free"
	}
	if rec.User.PlanStatus == "" {
		rec.User.PlanStatus = "active"
	}

	// Throttle activity writes to at most once every 60 seconds per session to keep GET latency sub-millisecond.
	// C1: Execute as two separate statements inside a short transaction to avoid modernc.org/sqlite
	// multi-statement parameter re-binding corruption.
	if prev, ok := ParseISO(lastSeen); !ok || now.Sub(prev) >= 60*time.Second {
		if tx, txErr := s.writer.BeginTx(ctx, nil); txErr == nil {
			_, err1 := tx.ExecContext(ctx, `UPDATE auth_sessions SET last_seen_at = ? WHERE id = ?`, nowISO, sessionID)
			_, err2 := tx.ExecContext(ctx, `UPDATE users SET last_active_at = ? WHERE id = ?`, nowISO, rec.User.ID)
			if err1 == nil && err2 == nil {
				_ = tx.Commit()
			} else {
				_ = tx.Rollback()
			}
		}
	}

	return SessionInfo{
		User:      rec.User,
		SessionID: sessionID,
		ExpiresAt: expiresAt,
	}, nil
}

// RevokeSessionByToken revokes the session matching rawToken if it exists.
func (s *Store) RevokeSessionByToken(ctx context.Context, rawToken string, now time.Time) error {
	tokenSHA := HashSessionToken(rawToken)
	if tokenSHA == "" {
		return nil
	}
	nowISO := FormatISO(now)
	_, err := s.writer.ExecContext(ctx, `
		UPDATE auth_sessions SET revoked_at = ? WHERE token_sha256 = ? AND revoked_at IS NULL
	`, nowISO, tokenSHA)
	return err
}

// UpdateProfile updates DisplayName, TargetJlptLevel, and/or AvatarURL for userID.
func (s *Store) UpdateProfile(
	ctx context.Context,
	userID string,
	req contracts.AuthUpdateProfileRequest,
	now time.Time,
) (contracts.AuthUser, error) {
	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return contracts.AuthUser{}, err
	}
	defer func() { _ = tx.Rollback() }()

	row := tx.QueryRowContext(ctx, `SELECT `+userSelectCols+` FROM users u WHERE u.id = ?`, userID)
	rec, err := scanUserRecord(row)
	if errors.Is(err, sql.ErrNoRows) {
		return contracts.AuthUser{}, ErrUserNotFound
	}
	if err != nil {
		return contracts.AuthUser{}, err
	}

	displayName := rec.User.DisplayName
	if req.DisplayName != nil {
		trimmed := strings.TrimSpace(*req.DisplayName)
		if trimmed == "" || len([]rune(trimmed)) > 80 {
			return contracts.AuthUser{}, fmt.Errorf("%w: displayName", ErrInvalidInput)
		}
		displayName = trimmed
	}

	jlpt := rec.User.TargetJlptLevel
	if req.TargetJlptLevel != nil {
		norm, ok := NormalizeJlptLevel(*req.TargetJlptLevel)
		if !ok {
			return contracts.AuthUser{}, fmt.Errorf("%w: targetJlptLevel", ErrInvalidInput)
		}
		jlpt = norm
	}

	avatarURL := rec.User.AvatarURL
	if req.AvatarURL != nil {
		validURL, ok := ValidateAvatarURL(*req.AvatarURL, s.allowLocalHTTP)
		if !ok {
			return contracts.AuthUser{}, fmt.Errorf("%w: avatarUrl", ErrInvalidInput)
		}
		avatarURL = validURL
	}

	nowISO := FormatISO(now)
	foldedName := dict.FoldVietnamese(displayName)
	if _, err := tx.ExecContext(ctx, `
		UPDATE users
		SET display_name = ?, display_name_folded = ?, target_jlpt_level = ?, avatar_url = ?, updated_at = ?, last_active_at = ?
		WHERE id = ?
	`, displayName, foldedName, jlpt, avatarURL, nowISO, nowISO, userID); err != nil {
		return contracts.AuthUser{}, err
	}

	rec.User.DisplayName = displayName
	rec.User.TargetJlptLevel = jlpt
	rec.User.AvatarURL = avatarURL
	rec.User.UpdatedAt = nowISO

	if err := tx.Commit(); err != nil {
		return contracts.AuthUser{}, err
	}
	return rec.User, nil
}

// ChangePassword verifies currentPassword (if the account already has a password_hash),
// hashes newPassword with Argon2id, revokes all prior sessions of userID, and issues a
// rotated session token so the current device remains logged in seamlessly.
func (s *Store) ChangePassword(
	ctx context.Context,
	userID string,
	req contracts.AuthChangePasswordRequest,
	clientIP, userAgent string,
	now time.Time,
) (contracts.AuthSessionResponse, error) {
	if err := ValidatePasswordLength(req.NewPassword); err != nil {
		return contracts.AuthSessionResponse{}, fmt.Errorf("%w: %w", ErrInvalidInput, err)
	}

	rec, err := s.GetUserByID(ctx, userID)
	if err != nil {
		return contracts.AuthSessionResponse{}, err
	}
	if rec.PasswordHash != "" {
		ok, verifyErr := VerifyPassword(req.CurrentPassword, rec.PasswordHash)
		if verifyErr != nil || !ok {
			return contracts.AuthSessionResponse{}, ErrInvalidCredentials
		}
	} else {
		VerifyDummyPassword(req.CurrentPassword)
	}

	newHash, err := HashPasswordArgon2id(req.NewPassword)
	if err != nil {
		return contracts.AuthSessionResponse{}, err
	}
	sessionID, err := NewID("ses")
	if err != nil {
		return contracts.AuthSessionResponse{}, err
	}
	rawToken, tokenSHA, err := GenerateSessionToken()
	if err != nil {
		return contracts.AuthSessionResponse{}, err
	}

	providers := append([]string{}, rec.User.AuthProviders...)
	providers = append(providers, "password")
	providersJSON := encodeProvidersJSON(providers)
	nowISO := FormatISO(now)
	expiresISO := FormatISO(now.Add(s.sessionTTL))

	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return contracts.AuthSessionResponse{}, err
	}
	defer func() { _ = tx.Rollback() }()

	if _, err := tx.ExecContext(ctx, `
		UPDATE users
		SET password_hash = ?, auth_providers = ?, updated_at = ?, last_active_at = ?
		WHERE id = ?
	`, newHash, providersJSON, nowISO, nowISO, userID); err != nil {
		return contracts.AuthSessionResponse{}, err
	}

	if _, err := tx.ExecContext(ctx, `
		UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL
	`, nowISO, userID); err != nil {
		return contracts.AuthSessionResponse{}, err
	}

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO auth_sessions (
			id, user_id, token_sha256, client_ip, user_agent,
			expires_at, revoked_at, last_seen_at, created_at
		) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)
	`, sessionID, userID, tokenSHA, truncateStr(clientIP, 64), truncateStr(userAgent, 256), expiresISO, nowISO, nowISO); err != nil {
		return contracts.AuthSessionResponse{}, err
	}

	row := tx.QueryRowContext(ctx, `SELECT `+userSelectCols+` FROM users u WHERE u.id = ?`, userID)
	updatedRec, err := scanUserRecord(row)
	if err != nil {
		return contracts.AuthSessionResponse{}, err
	}

	if err := tx.Commit(); err != nil {
		return contracts.AuthSessionResponse{}, err
	}

	return contracts.AuthSessionResponse{
		User:         updatedRec.User,
		SessionToken: rawToken,
		ExpiresAt:    expiresISO,
	}, nil
}

// SavePKCEState stores a short-lived Google OAuth 2.0 PKCE state & code_verifier (TTL 10m).
func (s *Store) SavePKCEState(ctx context.Context, stateID, codeVerifier, redirectTo string, ttl time.Duration, now time.Time) error {
	nowISO := FormatISO(now)
	expISO := FormatISO(now.Add(ttl))
	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	_, _ = tx.ExecContext(ctx, `DELETE FROM oauth_states WHERE expires_at <= ?`, nowISO)
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO oauth_states (
			state_id, kind, provider, code_verifier, redirect_to,
			user_id, session_token, expires_at, created_at
		) VALUES (?, 'pkce', 'google', ?, ?, '', '', ?, ?)
	`, stateID, codeVerifier, redirectTo, expISO, nowISO); err != nil {
		return err
	}
	return tx.Commit()
}

// ConsumePKCEState atomically reads and deletes a one-time PKCE state row.
func (s *Store) ConsumePKCEState(ctx context.Context, stateID string, now time.Time) (codeVerifier, redirectTo string, err error) {
	trimmed := strings.TrimSpace(stateID)
	if trimmed == "" {
		return "", "", ErrInvalidOAuthState
	}
	nowISO := FormatISO(now)

	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return "", "", err
	}
	defer func() { _ = tx.Rollback() }()

	var expiresAt string
	err = tx.QueryRowContext(ctx, `
		SELECT code_verifier, redirect_to, expires_at
		FROM oauth_states
		WHERE state_id = ? AND kind = 'pkce'
	`, trimmed).Scan(&codeVerifier, &redirectTo, &expiresAt)
	if errors.Is(err, sql.ErrNoRows) {
		return "", "", ErrInvalidOAuthState
	}
	if err != nil {
		return "", "", err
	}

	if _, err := tx.ExecContext(ctx, `DELETE FROM oauth_states WHERE state_id = ?`, trimmed); err != nil {
		return "", "", err
	}
	if err := tx.Commit(); err != nil {
		return "", "", err
	}

	if expiresAt <= nowISO {
		return "", "", ErrInvalidOAuthState
	}
	return codeVerifier, redirectTo, nil
}

// UpsertGoogleOAuthUser links or creates a Duro user from verified Google OIDC claims
// and stores a 60-second SHA-256 hashed one-time exchange ticket referencing user_id.
// No plaintext session token is ever stored in oauth_states; the auth_sessions row is
// created ONLY when ConsumeOAuthTicket succeeds.
func (s *Store) UpsertGoogleOAuthUser(
	ctx context.Context,
	googleSub, email, displayName, avatarURL string,
	emailVerified bool,
	redirectTo, clientIP, userAgent string,
	now time.Time,
) (ticket string, err error) {
	_ = clientIP
	_ = userAgent
	if !emailVerified {
		return "", ErrOAuthEmailUnverified
	}
	normEmail := NormalizeEmail(email)
	if googleSub == "" || !IsValidEmail(normEmail) {
		return "", ErrInvalidInput
	}
	cleanName := strings.TrimSpace(displayName)
	if cleanName == "" {
		if at := strings.IndexByte(normEmail, '@'); at > 0 {
			cleanName = normEmail[:at]
		} else {
			cleanName = "Học viên Duro"
		}
	}
	safeAvatar, okAvatar := ValidateAvatarURL(avatarURL, s.allowLocalHTTP)
	if !okAvatar {
		safeAvatar = ""
	}

	ticketID, err := GenerateRandomToken(OAuthTicketPref, 32)
	if err != nil {
		return "", err
	}
	ticketHash := HashSessionToken(ticketID)
	oauthRowID, err := NewID("oa")
	if err != nil {
		return "", err
	}
	newUserID, err := NewID("usr")
	if err != nil {
		return "", err
	}

	nowISO := FormatISO(now)
	ticketExpiresISO := FormatISO(now.Add(60 * time.Second))
	foldedName := dict.FoldVietnamese(cleanName)

	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer func() { _ = tx.Rollback() }()

	var userID string
	linkedByEmail := false
	// 1. Check existing oauth_accounts link
	err = tx.QueryRowContext(ctx, `
		SELECT user_id FROM oauth_accounts WHERE provider = 'google' AND provider_user_id = ?
	`, googleSub).Scan(&userID)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}

	// 2. Fallback: link to existing user with same email (only allowed because emailVerified == true)
	if userID == "" && emailVerified {
		err = tx.QueryRowContext(ctx, `SELECT id FROM users WHERE email = ?`, normEmail).Scan(&userID)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return "", err
		}
		if userID != "" {
			linkedByEmail = true
		}
	}

	if userID == "" {
		userID = newUserID
		providersJSON := encodeProvidersJSON([]string{"google"})
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO users (
				id, email, display_name, display_name_folded, avatar_url, password_hash,
				role, status, target_jlpt_level, auth_providers, email_verified,
				plan_tier, plan_status, plan_started_at, plan_expires_at, plan_source, plan_granted_by, plan_note,
				suspended_reason, last_login_at, last_active_at, last_sync_at,
				sync_seq, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, '', 'user', 'active', 'N3', ?, 1, 'free', 'active', ?, '', 'system', '', '', '', ?, ?, NULL, 0, ?, ?)
		`, userID, normEmail, cleanName, foldedName, safeAvatar, providersJSON, nowISO, nowISO, nowISO, nowISO, nowISO); err != nil {
			return "", err
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO user_study_summaries (user_id, updated_at) VALUES (?, ?)
			ON CONFLICT(user_id) DO NOTHING
		`, userID, nowISO); err != nil {
			return "", err
		}
	} else {
		row := tx.QueryRowContext(ctx, `SELECT `+userSelectCols+` FROM users u WHERE u.id = ?`, userID)
		existing, scanErr := scanUserRecord(row)
		if scanErr != nil {
			return "", scanErr
		}
		if existing.User.Status == "suspended" {
			return "", ErrAccountSuspended
		}

		nextAvatar := existing.User.AvatarURL
		if nextAvatar == "" && safeAvatar != "" {
			nextAvatar = safeAvatar
		}

		// C3 Pre-hijacking protection: when linking via verified Google email onto an existing account
		// that had email_verified == 0, revoke all prior sessions and clear password_hash so an attacker
		// who pre-registered the victim's unverified email loses all access!
		if linkedByEmail && !existing.User.EmailVerified {
			if _, err := tx.ExecContext(ctx, `
				UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL
			`, nowISO, userID); err != nil {
				return "", err
			}
			googleOnlyProviders := encodeProvidersJSON([]string{"google"})
			if _, err := tx.ExecContext(ctx, `
				UPDATE users
				SET password_hash = '', auth_providers = ?, avatar_url = ?, email_verified = 1,
				    last_login_at = ?, last_active_at = ?, updated_at = ?
				WHERE id = ?
			`, googleOnlyProviders, nextAvatar, nowISO, nowISO, nowISO, userID); err != nil {
				return "", err
			}
		} else {
			mergedProviders := encodeProvidersJSON(append(existing.User.AuthProviders, "google"))
			if _, err := tx.ExecContext(ctx, `
				UPDATE users
				SET auth_providers = ?, avatar_url = ?, email_verified = 1,
				    last_login_at = ?, last_active_at = ?, updated_at = ?
				WHERE id = ?
			`, mergedProviders, nextAvatar, nowISO, nowISO, nowISO, userID); err != nil {
				return "", err
			}
		}
	}

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO oauth_accounts (
			id, user_id, provider, provider_user_id, provider_email, avatar_url, created_at, updated_at
		) VALUES (?, ?, 'google', ?, ?, ?, ?, ?)
		ON CONFLICT(provider, provider_user_id) DO UPDATE SET
			provider_email = excluded.provider_email,
			avatar_url     = excluded.avatar_url,
			updated_at     = excluded.updated_at
	`, oauthRowID, userID, googleSub, normEmail, safeAvatar, nowISO, nowISO); err != nil {
		return "", err
	}

	// Store only SHA-256(ticketID) + user_id with empty session_token; mint session on ConsumeOAuthTicket.
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO oauth_states (
			state_id, kind, provider, code_verifier, redirect_to,
			user_id, session_token, expires_at, created_at
		) VALUES (?, 'ticket', 'google', '', ?, ?, '', ?, ?)
	`, ticketHash, redirectTo, userID, ticketExpiresISO, nowISO); err != nil {
		return "", err
	}

	if err := tx.Commit(); err != nil {
		return "", err
	}
	return ticketID, nil
}

// ConsumeOAuthTicket atomically exchanges and deletes a 60s single-use OAuth ticket,
// creating a fresh SHA-256 auth_sessions row ONLY when the ticket exchange succeeds.
func (s *Store) ConsumeOAuthTicket(
	ctx context.Context,
	ticket, clientIP, userAgent string,
	now time.Time,
) (contracts.AuthSessionResponse, error) {
	trimmed := strings.TrimSpace(ticket)
	if trimmed == "" {
		return contracts.AuthSessionResponse{}, ErrInvalidOAuthTicket
	}
	ticketHash := HashSessionToken(trimmed)
	nowISO := FormatISO(now)

	sessionID, err := NewID("ses")
	if err != nil {
		return contracts.AuthSessionResponse{}, err
	}
	rawSessionToken, tokenSHA, err := GenerateSessionToken()
	if err != nil {
		return contracts.AuthSessionResponse{}, err
	}
	sessionExpiresISO := FormatISO(now.Add(s.sessionTTL))

	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return contracts.AuthSessionResponse{}, err
	}
	defer func() { _ = tx.Rollback() }()

	var (
		userID        string
		ticketExpires string
	)
	err = tx.QueryRowContext(ctx, `
		SELECT user_id, expires_at
		FROM oauth_states
		WHERE state_id = ? AND kind = 'ticket'
	`, ticketHash).Scan(&userID, &ticketExpires)
	if errors.Is(err, sql.ErrNoRows) {
		return contracts.AuthSessionResponse{}, ErrInvalidOAuthTicket
	}
	if err != nil {
		return contracts.AuthSessionResponse{}, err
	}

	// Strictly single-use: delete ticket immediately before checking expiry.
	if _, err := tx.ExecContext(ctx, `DELETE FROM oauth_states WHERE state_id = ?`, ticketHash); err != nil {
		return contracts.AuthSessionResponse{}, err
	}

	if ticketExpires <= nowISO || userID == "" {
		_ = tx.Commit()
		return contracts.AuthSessionResponse{}, ErrInvalidOAuthTicket
	}

	row := tx.QueryRowContext(ctx, `SELECT `+userSelectCols+` FROM users u WHERE u.id = ?`, userID)
	rec, err := scanUserRecord(row)
	if err != nil {
		_ = tx.Commit()
		return contracts.AuthSessionResponse{}, ErrInvalidOAuthTicket
	}
	if rec.User.Status == "suspended" {
		_ = tx.Commit()
		return contracts.AuthSessionResponse{}, ErrAccountSuspended
	}

	if _, err := tx.ExecContext(ctx, `
		UPDATE users SET last_login_at = ?, last_active_at = ? WHERE id = ?
	`, nowISO, nowISO, userID); err != nil {
		return contracts.AuthSessionResponse{}, err
	}

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO auth_sessions (
			id, user_id, token_sha256, client_ip, user_agent,
			expires_at, revoked_at, last_seen_at, created_at
		) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)
	`, sessionID, userID, tokenSHA, truncateStr(clientIP, 64), truncateStr(userAgent, 256), sessionExpiresISO, nowISO, nowISO); err != nil {
		return contracts.AuthSessionResponse{}, err
	}

	if err := tx.Commit(); err != nil {
		return contracts.AuthSessionResponse{}, err
	}
	rec.User.LastLoginAt = nowISO

	return contracts.AuthSessionResponse{
		User:         rec.User,
		SessionToken: rawSessionToken,
		ExpiresAt:    sessionExpiresISO,
	}, nil
}

// CleanupExpired purges expired/revoked auth_sessions older than 7 days and expired oauth_states.
func (s *Store) CleanupExpired(ctx context.Context, now time.Time) error {
	if s == nil || s.writer == nil {
		return nil
	}
	nowISO := FormatISO(now)
	sevenDaysAgoISO := FormatISO(now.Add(-7 * 24 * time.Hour))

	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	if _, err := tx.ExecContext(ctx, `
		DELETE FROM auth_sessions
		WHERE expires_at <= ? OR (revoked_at IS NOT NULL AND revoked_at <= ?)
	`, sevenDaysAgoISO, sevenDaysAgoISO); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `
		DELETE FROM oauth_states WHERE expires_at <= ?
	`, nowISO); err != nil {
		return err
	}
	return tx.Commit()
}

func truncateStr(s string, maxLen int) string {
	s = strings.TrimSpace(s)
	if len(s) <= maxLen {
		return s
	}
	return s[:maxLen]
}
