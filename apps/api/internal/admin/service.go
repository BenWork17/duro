package admin

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/auth"
	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/BenWork17/duro/apps/api/internal/dict"
)

// Service coordinates admin user management workflows and enforces immutable
// RBAC safety invariants inside serialized rtWriter transactions:
//   - ADMIN_SELF_LOCK_FORBIDDEN
//   - ADMIN_SELF_DEMOTE_FORBIDDEN
//   - ADMIN_SELF_DELETE_FORBIDDEN
//   - ADMIN_LAST_ADMIN_PROTECTED
type Service struct {
	store *Store
}

// NewService creates an Admin Service wrapping Store.
func NewService(store *Store) *Service {
	return &Service{store: store}
}

// Store exposes the underlying Admin Store for read queries.
func (svc *Service) Store() *Store {
	return svc.store
}

// CreateUser creates a new learner or admin account and writes a user.create audit log atomically.
func (svc *Service) CreateUser(
	ctx context.Context,
	actor contracts.AuthUser,
	req contracts.AdminCreateUserRequest,
	clientIP string,
	now time.Time,
) (contracts.AdminUserListItem, error) {
	normEmail := auth.NormalizeEmail(req.Email)
	if !auth.IsValidEmail(normEmail) {
		return contracts.AdminUserListItem{}, fmt.Errorf("%w: email", auth.ErrInvalidInput)
	}
	if err := auth.ValidatePasswordLength(req.Password); err != nil {
		return contracts.AdminUserListItem{}, fmt.Errorf("%w: %w", auth.ErrInvalidInput, err)
	}
	displayName := strings.TrimSpace(req.DisplayName)
	if displayName == "" || len([]rune(displayName)) > 80 {
		return contracts.AdminUserListItem{}, fmt.Errorf("%w: displayName", auth.ErrInvalidInput)
	}
	role := strings.ToLower(strings.TrimSpace(req.Role))
	if role == "" {
		role = "user"
	}
	if role != "user" && role != "admin" {
		return contracts.AdminUserListItem{}, fmt.Errorf("%w: role", auth.ErrInvalidInput)
	}
	jlpt, ok := auth.NormalizeJlptLevel(req.TargetJlptLevel)
	if !ok {
		return contracts.AdminUserListItem{}, fmt.Errorf("%w: targetJlptLevel", auth.ErrInvalidInput)
	}

	pwHash, err := auth.HashPasswordArgon2id(req.Password)
	if err != nil {
		return contracts.AdminUserListItem{}, err
	}
	userID, err := auth.NewID("usr")
	if err != nil {
		return contracts.AdminUserListItem{}, err
	}
	nowISO := auth.FormatISO(now)
	foldedName := dict.FoldVietnamese(displayName)
	planTier := "free"
	if role == "admin" {
		planTier = "ultra"
	}

	tx, err := svc.store.writer.BeginTx(ctx, nil)
	if err != nil {
		return contracts.AdminUserListItem{}, err
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.ExecContext(ctx, `
		INSERT INTO users (
			id, email, display_name, display_name_folded, avatar_url, password_hash,
			role, status, target_jlpt_level, auth_providers, email_verified,
			suspended_reason, last_login_at, last_active_at, last_sync_at,
			sync_seq, plan_tier, plan_status, plan_started_at, plan_expires_at,
			plan_source, plan_granted_by, plan_note, created_at, updated_at
		) VALUES (?, ?, ?, ?, '', ?, ?, 'active', ?, '["password"]', 0, '', NULL, NULL, NULL, 0, ?, 'active', ?, '', 'system', '', '', ?, ?)
	`, userID, normEmail, displayName, foldedName, pwHash, role, jlpt, planTier, nowISO, nowISO, nowISO)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return contracts.AdminUserListItem{}, auth.ErrEmailExists
		}
		return contracts.AdminUserListItem{}, err
	}

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO user_study_summaries (user_id, updated_at) VALUES (?, ?)
		ON CONFLICT(user_id) DO NOTHING
	`, userID, nowISO); err != nil {
		return contracts.AdminUserListItem{}, err
	}

	roleVi := "Học viên"
	if role == "admin" {
		roleVi = "Quản trị viên (Admin)"
	}
	summaryVi := fmt.Sprintf("Tạo tài khoản %s mới cho %s (%s), mục tiêu JLPT %s.", roleVi, displayName, normEmail, jlpt)
	if err := insertAuditLogTx(
		ctx, tx, actor, "user.create",
		userID, displayName, normEmail,
		summaryVi, "",
		map[string]any{"role": role, "targetJlptLevel": jlpt, "planTier": planTier},
		clientIP, nowISO,
	); err != nil {
		return contracts.AdminUserListItem{}, err
	}

	if err := tx.Commit(); err != nil {
		return contracts.AdminUserListItem{}, err
	}
	return svc.store.GetUserItemByID(ctx, userID)
}

// UpdateUser updates DisplayName and/or TargetJlptLevel of a user and records a user.update audit log.
func (svc *Service) UpdateUser(
	ctx context.Context,
	actor contracts.AuthUser,
	targetUserID string,
	req contracts.AdminUpdateUserRequest,
	clientIP string,
	now time.Time,
) (contracts.AdminUserListItem, error) {
	targetID := strings.TrimSpace(targetUserID)
	tx, err := svc.store.writer.BeginTx(ctx, nil)
	if err != nil {
		return contracts.AdminUserListItem{}, err
	}
	defer func() { _ = tx.Rollback() }()

	var curEmail, curName, curJlpt string
	err = tx.QueryRowContext(ctx, `
		SELECT email, display_name, target_jlpt_level FROM users WHERE id = ?
	`, targetID).Scan(&curEmail, &curName, &curJlpt)
	if errors.Is(err, sql.ErrNoRows) {
		return contracts.AdminUserListItem{}, ErrUserNotFound
	}
	if err != nil {
		return contracts.AdminUserListItem{}, err
	}

	nextName := curName
	nextJlpt := curJlpt
	if req.DisplayName != nil {
		trimmed := strings.TrimSpace(*req.DisplayName)
		if trimmed == "" || len([]rune(trimmed)) > 80 {
			return contracts.AdminUserListItem{}, fmt.Errorf("%w: displayName", auth.ErrInvalidInput)
		}
		nextName = trimmed
	}
	if req.TargetJlptLevel != nil {
		norm, ok := auth.NormalizeJlptLevel(*req.TargetJlptLevel)
		if !ok {
			return contracts.AdminUserListItem{}, fmt.Errorf("%w: targetJlptLevel", auth.ErrInvalidInput)
		}
		nextJlpt = norm
	}

	if nextName != curName || nextJlpt != curJlpt {
		nowISO := auth.FormatISO(now)
		foldedName := dict.FoldVietnamese(nextName)
		if _, err := tx.ExecContext(ctx, `
			UPDATE users SET display_name = ?, display_name_folded = ?, target_jlpt_level = ?, updated_at = ? WHERE id = ?
		`, nextName, foldedName, nextJlpt, nowISO, targetID); err != nil {
			return contracts.AdminUserListItem{}, err
		}

		summaryVi := fmt.Sprintf("Cập nhật thông tin tài khoản %s (%s): tên %q → %q, JLPT %s → %s.", curName, curEmail, curName, nextName, curJlpt, nextJlpt)
		if err := insertAuditLogTx(
			ctx, tx, actor, "user.update",
			targetID, nextName, curEmail,
			summaryVi, "",
			map[string]any{
				"fromDisplayName":     curName,
				"toDisplayName":       nextName,
				"fromTargetJlptLevel": curJlpt,
				"toTargetJlptLevel":   nextJlpt,
			},
			clientIP, nowISO,
		); err != nil {
			return contracts.AdminUserListItem{}, err
		}

		if err := tx.Commit(); err != nil {
			return contracts.AdminUserListItem{}, err
		}
	}
	return svc.store.GetUserItemByID(ctx, targetID)
}

// UpdateRole promotes or demotes a user while enforcing Self-Demote and Last-Admin guards atomically.
func (svc *Service) UpdateRole(
	ctx context.Context,
	actor contracts.AuthUser,
	targetUserID string,
	req contracts.AdminUpdateRoleRequest,
	clientIP string,
	now time.Time,
) (contracts.AdminUserListItem, error) {
	nextRole := strings.ToLower(strings.TrimSpace(req.Role))
	if nextRole != "user" && nextRole != "admin" {
		return contracts.AdminUserListItem{}, fmt.Errorf("%w: role", auth.ErrInvalidInput)
	}
	targetID := strings.TrimSpace(targetUserID)
	nowISO := auth.FormatISO(now)

	tx, err := svc.store.writer.BeginTx(ctx, nil)
	if err != nil {
		return contracts.AdminUserListItem{}, err
	}
	defer func() { _ = tx.Rollback() }()

	var curEmail, curName, curRole, curStatus string
	err = tx.QueryRowContext(ctx, `
		SELECT email, display_name, role, status FROM users WHERE id = ?
	`, targetID).Scan(&curEmail, &curName, &curRole, &curStatus)
	if errors.Is(err, sql.ErrNoRows) {
		return contracts.AdminUserListItem{}, ErrUserNotFound
	}
	if err != nil {
		return contracts.AdminUserListItem{}, err
	}

	if actor.ID == targetID && nextRole != "admin" {
		return contracts.AdminUserListItem{}, ErrSelfDemoteForbid
	}
	if curRole == "admin" && curStatus == "active" && nextRole != "admin" {
		otherAdmins, err := countOtherActiveAdminsTx(ctx, tx, targetID)
		if err != nil {
			return contracts.AdminUserListItem{}, err
		}
		if otherAdmins == 0 {
			return contracts.AdminUserListItem{}, ErrLastAdminProtected
		}
	}

	if curRole != nextRole {
		if _, err := tx.ExecContext(ctx, `
			UPDATE users SET role = ?, updated_at = ? WHERE id = ?
		`, nextRole, nowISO, targetID); err != nil {
			return contracts.AdminUserListItem{}, err
		}

		// Immediately revoke active sessions when demoting an admin account.
		if curRole == "admin" && nextRole == "user" {
			if _, err := tx.ExecContext(ctx, `
				UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL
			`, nowISO, targetID); err != nil {
				return contracts.AdminUserListItem{}, err
			}
		}

		summaryVi := fmt.Sprintf("Thay đổi vai trò của %s (%s) từ %s sang %s.", curName, curEmail, curRole, nextRole)
		if err := insertAuditLogTx(
			ctx, tx, actor, "user.role_change",
			targetID, curName, curEmail,
			summaryVi, req.ReasonVi,
			map[string]any{"fromRole": curRole, "toRole": nextRole},
			clientIP, nowISO,
		); err != nil {
			return contracts.AdminUserListItem{}, err
		}
	}

	if err := tx.Commit(); err != nil {
		return contracts.AdminUserListItem{}, err
	}
	return svc.store.GetUserItemByID(ctx, targetID)
}

// UpdateStatus suspends or reactivates a user while enforcing Self-Lock and Last-Admin guards,
// revoking all active sessions immediately upon suspension in the same transaction.
func (svc *Service) UpdateStatus(
	ctx context.Context,
	actor contracts.AuthUser,
	targetUserID string,
	req contracts.AdminUpdateStatusRequest,
	clientIP string,
	now time.Time,
) (contracts.AdminUserListItem, error) {
	nextStatus := strings.ToLower(strings.TrimSpace(req.Status))
	if nextStatus != "active" && nextStatus != "suspended" {
		return contracts.AdminUserListItem{}, fmt.Errorf("%w: status", auth.ErrInvalidInput)
	}
	targetID := strings.TrimSpace(targetUserID)
	nowISO := auth.FormatISO(now)

	tx, err := svc.store.writer.BeginTx(ctx, nil)
	if err != nil {
		return contracts.AdminUserListItem{}, err
	}
	defer func() { _ = tx.Rollback() }()

	var curEmail, curName, curRole, curStatus string
	err = tx.QueryRowContext(ctx, `
		SELECT email, display_name, role, status FROM users WHERE id = ?
	`, targetID).Scan(&curEmail, &curName, &curRole, &curStatus)
	if errors.Is(err, sql.ErrNoRows) {
		return contracts.AdminUserListItem{}, ErrUserNotFound
	}
	if err != nil {
		return contracts.AdminUserListItem{}, err
	}

	if actor.ID == targetID && nextStatus == "suspended" {
		return contracts.AdminUserListItem{}, ErrSelfLockForbidden
	}
	if curRole == "admin" && curStatus == "active" && nextStatus == "suspended" {
		otherAdmins, err := countOtherActiveAdminsTx(ctx, tx, targetID)
		if err != nil {
			return contracts.AdminUserListItem{}, err
		}
		if otherAdmins == 0 {
			return contracts.AdminUserListItem{}, ErrLastAdminProtected
		}
	}

	// Idempotent no-op guard: avoid writing duplicate audit logs when status is unchanged.
	if curStatus == nextStatus {
		return svc.store.GetUserItemByID(ctx, targetID)
	}

	suspendedReason := ""
	if nextStatus == "suspended" {
		suspendedReason = strings.TrimSpace(req.ReasonVi)
		if suspendedReason == "" {
			suspendedReason = "Tạm khóa bởi Quản trị viên"
		}
	}

	if _, err := tx.ExecContext(ctx, `
		UPDATE users SET status = ?, suspended_reason = ?, updated_at = ? WHERE id = ?
	`, nextStatus, suspendedReason, nowISO, targetID); err != nil {
		return contracts.AdminUserListItem{}, err
	}

	if nextStatus == "suspended" {
		if _, err := tx.ExecContext(ctx, `
			UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL
		`, nowISO, targetID); err != nil {
			return contracts.AdminUserListItem{}, err
		}
	}

	action := "user.activate"
	summaryVi := fmt.Sprintf("Mở khóa kích hoạt lại tài khoản %s (%s).", curName, curEmail)
	if nextStatus == "suspended" {
		action = "user.suspend"
		summaryVi = fmt.Sprintf("Tạm khóa tài khoản %s (%s).", curName, curEmail)
	}
	if err := insertAuditLogTx(
		ctx, tx, actor, action,
		targetID, curName, curEmail,
		summaryVi, req.ReasonVi,
		map[string]any{"fromStatus": curStatus, "toStatus": nextStatus},
		clientIP, nowISO,
	); err != nil {
		return contracts.AdminUserListItem{}, err
	}

	if err := tx.Commit(); err != nil {
		return contracts.AdminUserListItem{}, err
	}
	return svc.store.GetUserItemByID(ctx, targetID)
}

// ResetPassword resets a user's password to an Argon2id hash, ensures "password" is listed in
// auth_providers, revokes active sessions, and records a user.password_reset audit log atomically.
func (svc *Service) ResetPassword(
	ctx context.Context,
	actor contracts.AuthUser,
	actorSessionID string,
	targetUserID string,
	req contracts.AdminResetPasswordRequest,
	clientIP string,
	now time.Time,
) error {
	if err := auth.ValidatePasswordLength(req.NewPassword); err != nil {
		return fmt.Errorf("%w: %w", auth.ErrInvalidInput, err)
	}
	pwHash, err := auth.HashPasswordArgon2id(req.NewPassword)
	if err != nil {
		return err
	}

	targetID := strings.TrimSpace(targetUserID)
	nowISO := auth.FormatISO(now)

	tx, err := svc.store.writer.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	var curEmail, curName, providersJSON string
	err = tx.QueryRowContext(ctx, `
		SELECT email, display_name, auth_providers FROM users WHERE id = ?
	`, targetID).Scan(&curEmail, &curName, &providersJSON)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrUserNotFound
	}
	if err != nil {
		return err
	}

	nextProvidersJSON := ensureProviderIncluded(providersJSON, "password")

	if _, err := tx.ExecContext(ctx, `
		UPDATE users SET password_hash = ?, auth_providers = ?, updated_at = ? WHERE id = ?
	`, pwHash, nextProvidersJSON, nowISO, targetID); err != nil {
		return err
	}

	if actor.ID == targetID && actorSessionID != "" {
		// Preserve actor's current admin session if resetting own password via Admin panel.
		if _, err := tx.ExecContext(ctx, `
			UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL
		`, nowISO, targetID, actorSessionID); err != nil {
			return err
		}
	} else {
		if _, err := tx.ExecContext(ctx, `
			UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL
		`, nowISO, targetID); err != nil {
			return err
		}
	}

	summaryVi := fmt.Sprintf("Đặt lại mật khẩu cho tài khoản %s (%s) và thu hồi các phiên đăng nhập cũ.", curName, curEmail)
	if err := insertAuditLogTx(
		ctx, tx, actor, "user.password_reset",
		targetID, curName, curEmail,
		summaryVi, req.ReasonVi,
		nil,
		clientIP, nowISO,
	); err != nil {
		return err
	}

	return tx.Commit()
}

func ensureProviderIncluded(rawJSON, provider string) string {
	var providers []string
	_ = json.Unmarshal([]byte(rawJSON), &providers)
	for _, p := range providers {
		if strings.EqualFold(strings.TrimSpace(p), provider) {
			b, err := json.Marshal(providers)
			if err == nil {
				return string(b)
			}
			return rawJSON
		}
	}
	providers = append(providers, provider)
	b, err := json.Marshal(providers)
	if err != nil {
		return `["password"]`
	}
	return string(b)
}

// DeleteUser permanently deletes a user account (cascading sessions, OAuth links, sync records,
// and study summary) while enforcing Self-Delete and Last-Admin guards and preserving full
// actor/target names in admin_audit_logs.
func (svc *Service) DeleteUser(
	ctx context.Context,
	actor contracts.AuthUser,
	targetUserID string,
	reasonVi string,
	clientIP string,
	now time.Time,
) error {
	targetID := strings.TrimSpace(targetUserID)
	nowISO := auth.FormatISO(now)

	tx, err := svc.store.writer.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	var curEmail, curName, curRole, curStatus string
	err = tx.QueryRowContext(ctx, `
		SELECT email, display_name, role, status FROM users WHERE id = ?
	`, targetID).Scan(&curEmail, &curName, &curRole, &curStatus)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrUserNotFound
	}
	if err != nil {
		return err
	}

	if actor.ID == targetID {
		return ErrSelfDeleteForbid
	}
	if curRole == "admin" && curStatus == "active" {
		otherAdmins, err := countOtherActiveAdminsTx(ctx, tx, targetID)
		if err != nil {
			return err
		}
		if otherAdmins == 0 {
			return ErrLastAdminProtected
		}
	}

	if _, err := tx.ExecContext(ctx, `DELETE FROM auth_sessions WHERE user_id = ?`, targetID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM users WHERE id = ?`, targetID); err != nil {
		return err
	}

	summaryVi := fmt.Sprintf("Xóa vĩnh viễn tài khoản %s (%s) khỏi hệ thống.", curName, curEmail)
	if err := insertAuditLogTx(
		ctx, tx, actor, "user.delete",
		targetID, curName, curEmail,
		summaryVi, reasonVi,
		map[string]any{"deletedRole": curRole, "deletedStatus": curStatus},
		clientIP, nowISO,
	); err != nil {
		return err
	}

	return tx.Commit()
}
