package admin

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/auth"
	"github.com/BenWork17/duro/apps/api/internal/contracts"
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
		return contracts.AdminUserListItem{}, fmt.Errorf("%w: %v", auth.ErrInvalidInput, err)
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

	tx, err := svc.store.writer.BeginTx(ctx, nil)
	if err != nil {
		return contracts.AdminUserListItem{}, err
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.ExecContext(ctx, `
		INSERT INTO users (
			id, email, display_name, avatar_url, password_hash,
			role, status, target_jlpt_level, auth_providers, email_verified,
			suspended_reason, last_login_at, last_active_at, last_sync_at,
			sync_seq, created_at, updated_at
		) VALUES (?, ?, ?, '', ?, ?, 'active', ?, '["password"]', 0, '', NULL, NULL, NULL, 0, ?, ?)
	`, userID, normEmail, displayName, pwHash, role, jlpt, nowISO, nowISO)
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
		map[string]any{"role": role, "targetJlptLevel": jlpt},
		clientIP, nowISO,
	); err != nil {
		return contracts.AdminUserListItem{}, err
	}

	if err := tx.Commit(); err != nil {
		return contracts.AdminUserListItem{}, err
	}
	return svc.store.GetUserItemByID(ctx, userID)
}

// UpdateUser updates DisplayName and/or TargetJlptLevel of a user.
func (svc *Service) UpdateUser(
	ctx context.Context,
	targetUserID string,
	req contracts.AdminUpdateUserRequest,
	now time.Time,
) (contracts.AdminUserListItem, error) {
	tx, err := svc.store.writer.BeginTx(ctx, nil)
	if err != nil {
		return contracts.AdminUserListItem{}, err
	}
	defer func() { _ = tx.Rollback() }()

	var displayName, jlpt string
	err = tx.QueryRowContext(ctx, `
		SELECT display_name, target_jlpt_level FROM users WHERE id = ?
	`, strings.TrimSpace(targetUserID)).Scan(&displayName, &jlpt)
	if errors.Is(err, sql.ErrNoRows) {
		return contracts.AdminUserListItem{}, ErrUserNotFound
	}
	if err != nil {
		return contracts.AdminUserListItem{}, err
	}

	if req.DisplayName != nil {
		trimmed := strings.TrimSpace(*req.DisplayName)
		if trimmed == "" || len([]rune(trimmed)) > 80 {
			return contracts.AdminUserListItem{}, fmt.Errorf("%w: displayName", auth.ErrInvalidInput)
		}
		displayName = trimmed
	}
	if req.TargetJlptLevel != nil {
		norm, ok := auth.NormalizeJlptLevel(*req.TargetJlptLevel)
		if !ok {
			return contracts.AdminUserListItem{}, fmt.Errorf("%w: targetJlptLevel", auth.ErrInvalidInput)
		}
		jlpt = norm
	}

	nowISO := auth.FormatISO(now)
	if _, err := tx.ExecContext(ctx, `
		UPDATE users SET display_name = ?, target_jlpt_level = ?, updated_at = ? WHERE id = ?
	`, displayName, jlpt, nowISO, strings.TrimSpace(targetUserID)); err != nil {
		return contracts.AdminUserListItem{}, err
	}

	if err := tx.Commit(); err != nil {
		return contracts.AdminUserListItem{}, err
	}
	return svc.store.GetUserItemByID(ctx, targetUserID)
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

// ResetPassword resets a user's password to an Argon2id hash, revokes active sessions,
// and records a user.password_reset audit log atomically.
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
		return fmt.Errorf("%w: %v", auth.ErrInvalidInput, err)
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

	var curEmail, curName string
	err = tx.QueryRowContext(ctx, `
		SELECT email, display_name FROM users WHERE id = ?
	`, targetID).Scan(&curEmail, &curName)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrUserNotFound
	}
	if err != nil {
		return err
	}

	if _, err := tx.ExecContext(ctx, `
		UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?
	`, pwHash, nowISO, targetID); err != nil {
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
