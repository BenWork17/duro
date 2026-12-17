package auth

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"strings"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/dict"
)

const (
	DevDemoAdminEmail       = "admin@duro.local"
	DevDemoAdminPassword    = "DuroAdmin!2026"
	DevDemoAdminDisplayName = "Quản trị viên Duro (Demo)"
)

// BootstrapResult describes the outcome of admin account bootstrapping at server startup.
type BootstrapResult struct {
	DemoAdminEnabled  bool
	DemoAdminEmail    string
	AdminBootstrapped bool
}

// BootstrapAdmin safely ensures an administrator account exists according to environment policy:
//  1. Explicit DURO_ADMIN_EMAIL + DURO_ADMIN_PASSWORD (>= 8 chars): creates or promotes to active admin
//     (overwriting password only on initial creation or when DURO_ADMIN_FORCE_RESET_PASSWORD=true).
//  2. Non-production development mode (DURO_ENV != "production") without DURO_ADMIN_EMAIL and
//     DURO_DISABLE_DEV_ADMIN != "true": idempotently seeds admin@duro.local / DuroAdmin!2026 when no
//     admin exists yet, and exposes demoAdminEnabled=true whenever admin@duro.local is active.
//  3. Production mode (DURO_ENV == "production"): NEVER creates a default password account and
//     always returns DemoAdminEnabled=false, logging a warning if no admin exists.
func BootstrapAdmin(ctx context.Context, writer *sql.DB, envMode string, logger *slog.Logger) (BootstrapResult, error) {
	if logger == nil {
		logger = slog.Default()
	}
	isProd := strings.EqualFold(strings.TrimSpace(envMode), "production")
	adminEmail := NormalizeEmail(os.Getenv("DURO_ADMIN_EMAIL"))
	adminPassword := os.Getenv("DURO_ADMIN_PASSWORD")
	adminDisplayName := strings.TrimSpace(os.Getenv("DURO_ADMIN_DISPLAY_NAME"))
	if adminDisplayName == "" {
		adminDisplayName = "Quản trị viên Duro"
	}
	forceReset := strings.EqualFold(strings.TrimSpace(os.Getenv("DURO_ADMIN_FORCE_RESET_PASSWORD")), "true")
	disableDevAdmin := strings.EqualFold(strings.TrimSpace(os.Getenv("DURO_DISABLE_DEV_ADMIN")), "true")

	// Path 1: Explicit DURO_ADMIN_EMAIL + DURO_ADMIN_PASSWORD
	if adminEmail != "" && adminPassword != "" {
		if !IsValidEmail(adminEmail) {
			return BootstrapResult{}, fmt.Errorf("auth.BootstrapAdmin: invalid DURO_ADMIN_EMAIL %q", adminEmail)
		}
		if err := ValidatePasswordLength(adminPassword); err != nil {
			return BootstrapResult{}, fmt.Errorf("auth.BootstrapAdmin: invalid DURO_ADMIN_PASSWORD: %w", err)
		}
		changed, err := upsertBootstrapAdmin(ctx, writer, adminEmail, adminPassword, adminDisplayName, `["password"]`, forceReset, "bootstrap_env")
		if err != nil {
			return BootstrapResult{}, err
		}
		if changed {
			logger.Info("bootstrapped admin account from environment", slog.String("email", adminEmail))
		}
		return BootstrapResult{
			DemoAdminEnabled:  false,
			AdminBootstrapped: changed,
		}, nil
	}

	// Path 2: Strict Production Guard — NEVER seed default credentials!
	if isProd {
		var activeAdmins int
		if err := writer.QueryRowContext(ctx, `SELECT COUNT(*) FROM users WHERE role = 'admin' AND status = 'active'`).Scan(&activeAdmins); err != nil {
			return BootstrapResult{}, fmt.Errorf("auth.BootstrapAdmin count prod admins: %w", err)
		}
		if activeAdmins == 0 {
			logger.Warn("no active admin user configured in production; set DURO_ADMIN_EMAIL and DURO_ADMIN_PASSWORD")
		}
		return BootstrapResult{
			DemoAdminEnabled:  false,
			AdminBootstrapped: false,
		}, nil
	}

	// Path 3: Local/Dev Safe Demo Admin Bootstrap
	if disableDevAdmin {
		return BootstrapResult{DemoAdminEnabled: false}, nil
	}

	var totalAdmins int
	if err := writer.QueryRowContext(ctx, `SELECT COUNT(*) FROM users WHERE role = 'admin'`).Scan(&totalAdmins); err != nil {
		return BootstrapResult{}, fmt.Errorf("auth.BootstrapAdmin count dev admins: %w", err)
	}

	bootstrapped := false
	if totalAdmins == 0 {
		changed, err := upsertBootstrapAdmin(
			ctx,
			writer,
			DevDemoAdminEmail,
			DevDemoAdminPassword,
			DevDemoAdminDisplayName,
			`["password","demo"]`,
			false,
			"dev_demo_seed",
		)
		if err != nil {
			return BootstrapResult{}, err
		}
		bootstrapped = changed
		if changed {
			logger.Info("seeded local development demo admin", slog.String("email", DevDemoAdminEmail))
		}
	}

	var demoActiveCount int
	_ = writer.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM users WHERE email = ? AND role = 'admin' AND status = 'active'
	`, DevDemoAdminEmail).Scan(&demoActiveCount)

	if demoActiveCount > 0 {
		return BootstrapResult{
			DemoAdminEnabled:  true,
			DemoAdminEmail:    DevDemoAdminEmail,
			AdminBootstrapped: bootstrapped,
		}, nil
	}

	return BootstrapResult{
		DemoAdminEnabled:  false,
		AdminBootstrapped: bootstrapped,
	}, nil
}

func upsertBootstrapAdmin(
	ctx context.Context,
	writer *sql.DB,
	email, password, displayName, providersJSON string,
	forceReset bool,
	source string,
) (bool, error) {
	now := time.Now().UTC()
	nowISO := FormatISO(now)

	// Check existing user outside Argon2id work when password hash may not be needed.
	var (
		existingID     string
		existingRole   string
		existingStatus string
		existingHash   string
		existingName   string
	)
	err := writer.QueryRowContext(ctx, `
		SELECT id, role, status, password_hash, display_name FROM users WHERE email = ?
	`, email).Scan(&existingID, &existingRole, &existingStatus, &existingHash, &existingName)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return false, fmt.Errorf("auth.upsertBootstrapAdmin query: %w", err)
	}

	needHash := existingID == "" || existingHash == "" || forceReset
	var pwHash string
	if needHash {
		pwHash, err = HashPasswordArgon2id(password)
		if err != nil {
			return false, err
		}
	}

	userID := existingID
	if userID == "" {
		userID, err = NewID("usr")
		if err != nil {
			return false, err
		}
	}
	auditID, err := NewID("aud")
	if err != nil {
		return false, err
	}

	tx, err := writer.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer func() { _ = tx.Rollback() }()

	changed := false
	targetName := displayName
	if existingID == "" {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO users (
				id, email, display_name, display_name_folded, avatar_url, password_hash,
				role, status, target_jlpt_level, auth_providers, email_verified,
				plan_tier, plan_status, plan_started_at, plan_expires_at, plan_source, plan_granted_by, plan_note,
				suspended_reason, last_login_at, last_active_at, last_sync_at,
				sync_seq, created_at, updated_at
			) VALUES (?, ?, ?, ?, '', ?, 'admin', 'active', 'N2', ?, 1, 'ultra', 'active', ?, '', 'system', 'system', 'Quản trị viên hệ thống', '', NULL, NULL, NULL, 0, ?, ?)
		`, userID, email, displayName, dict.FoldVietnamese(displayName), pwHash, providersJSON, nowISO, nowISO, nowISO); err != nil {
			return false, fmt.Errorf("auth.upsertBootstrapAdmin insert: %w", err)
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO user_study_summaries (user_id, updated_at) VALUES (?, ?)
			ON CONFLICT(user_id) DO NOTHING
		`, userID, nowISO); err != nil {
			return false, err
		}
		changed = true
	} else {
		if existingName != "" {
			targetName = existingName
		}
		nextHash := existingHash
		if needHash {
			nextHash = pwHash
		}
		if existingRole != "admin" || existingStatus != "active" || nextHash != existingHash {
			if _, err := tx.ExecContext(ctx, `
				UPDATE users
				SET role = 'admin', status = 'active', suspended_reason = '',
				    password_hash = ?, updated_at = ?
				WHERE id = ?
			`, nextHash, nowISO, existingID); err != nil {
				return false, fmt.Errorf("auth.upsertBootstrapAdmin promote: %w", err)
			}
			changed = true
		}
	}

	if changed {
		summaryVi := fmt.Sprintf("Hệ thống khởi tạo quyền Quản trị viên cho %s (%s).", targetName, email)
		metaJSON := fmt.Sprintf(`{"source":%q}`, source)
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO admin_audit_logs (
				id, actor_user_id, actor_name, actor_email, action,
				target_user_id, target_name, target_email, summary_vi,
				reason_vi, metadata_json, client_ip, created_at
			) VALUES (?, NULL, 'Hệ thống Duro', 'system@duro.local', 'system.bootstrap_admin', ?, ?, ?, ?, 'Khởi tạo tài khoản quản trị mặc định khi khởi động máy chủ', ?, '127.0.0.1', ?)
		`, auditID, userID, targetName, email, summaryVi, metaJSON, nowISO); err != nil {
			return false, fmt.Errorf("auth.upsertBootstrapAdmin audit: %w", err)
		}
	}

	if err := tx.Commit(); err != nil {
		return false, err
	}
	return changed, nil
}
