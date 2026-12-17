package billing

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync/atomic"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/auth"
	"github.com/BenWork17/duro/apps/api/internal/contracts"
)

var (
	ErrUserNotFound       = errors.New("billing target user not found")
	ErrInvalidInput       = errors.New("invalid billing input")
	ErrCodeNotFound       = errors.New("redemption code not found")
	ErrCodeExpired        = errors.New("redemption code expired")
	ErrCodeRevoked        = errors.New("redemption code revoked")
	ErrCodeExhausted      = errors.New("redemption code usage limit reached")
	ErrCodeAlreadyUsed    = errors.New("user already redeemed this code")
	ErrCodeExists         = errors.New("redemption code already exists")
	ErrAlreadyUltra       = errors.New("user already has active ultra lifetime plan")
)

// Store persists system_settings, usage_counters, billing_events, and redemption_codes on
// duro_runtime.db while serving BillingSettings reads lock-free via atomic.Pointer (< 1µs).
type Store struct {
	writer *sql.DB
	reader *sql.DB
	snap   atomic.Pointer[ConfigSnapshot]
}

// NewStore initializes the Billing Store, seeding default system_settings if absent and
// populating the lock-free atomic snapshot.
func NewStore(ctx context.Context, writer, reader *sql.DB) (*Store, error) {
	if writer == nil {
		return nil, fmt.Errorf("billing.NewStore: nil writer db")
	}
	if reader == nil {
		reader = writer
	}
	s := &Store{
		writer: writer,
		reader: reader,
	}
	if err := s.loadOrSeedSettings(ctx); err != nil {
		return nil, err
	}
	return s, nil
}

func (s *Store) loadOrSeedSettings(ctx context.Context) error {
	var (
		rawJSON   string
		version   int64
		updatedBy string
		updatedAt string
	)
	err := s.reader.QueryRowContext(ctx, `
		SELECT value_json, config_version, updated_by, updated_at
		FROM system_settings
		WHERE key = ?
	`, SettingKeyBillingConfig).Scan(&rawJSON, &version, &updatedBy, &updatedAt)

	if errors.Is(err, sql.ErrNoRows) {
		def := DefaultBillingSettings()
		nowISO := auth.FormatISO(time.Now().UTC())
		payload, mErr := json.Marshal(def)
		if mErr != nil {
			return fmt.Errorf("billing.loadOrSeedSettings marshal default: %w", mErr)
		}
		if _, insErr := s.writer.ExecContext(ctx, `
			INSERT INTO system_settings (key, value_json, config_version, updated_by, updated_at)
			VALUES (?, ?, 1, 'system', ?)
			ON CONFLICT(key) DO NOTHING
		`, SettingKeyBillingConfig, string(payload), nowISO); insErr != nil {
			return fmt.Errorf("billing.loadOrSeedSettings insert default: %w", insErr)
		}
		snap := &ConfigSnapshot{
			Settings:      def,
			ConfigVersion: 1,
			UpdatedAt:     nowISO,
			UpdatedBy:     "system",
		}
		s.snap.Store(snap)
		return nil
	}
	if err != nil {
		return fmt.Errorf("billing.loadOrSeedSettings query: %w", err)
	}

	cfg := DefaultBillingSettings()
	if err := json.Unmarshal([]byte(rawJSON), &cfg); err != nil {
		cfg = DefaultBillingSettings()
	}
	cfg = sanitizeBillingSettings(cfg)
	if version <= 0 {
		version = 1
	}
	s.snap.Store(&ConfigSnapshot{
		Settings:      cfg,
		ConfigVersion: version,
		UpdatedAt:     updatedAt,
		UpdatedBy:     updatedBy,
	})
	return nil
}

// Snapshot returns the current immutable ConfigSnapshot in < 1µs without acquiring any mutex.
func (s *Store) Snapshot() ConfigSnapshot {
	if s == nil {
		return ConfigSnapshot{
			Settings:      DefaultBillingSettings(),
			ConfigVersion: 1,
		}
	}
	if ptr := s.snap.Load(); ptr != nil {
		return *ptr
	}
	return ConfigSnapshot{
		Settings:      DefaultBillingSettings(),
		ConfigVersion: 1,
	}
}

// IsRegistrationEnabled implements auth.EntitlementProvider.
func (s *Store) IsRegistrationEnabled() bool {
	return s.Snapshot().Settings.RegistrationEnabled
}

// ResolveForRequest implements auth.EntitlementProvider for /auth/session, /auth/me, and /entitlements/me.
func (s *Store) ResolveForRequest(ctx context.Context, r *http.Request, user *contracts.AuthUser) *contracts.EffectiveEntitlements {
	now := time.Now().UTC()
	snap := s.Snapshot()
	primaryKey, _ := SubjectForRequest(r, user)
	usage := s.GetUsageSnapshot(ctx, primaryKey, now)
	ent := ResolveEntitlements(snap.Settings, snap.ConfigVersion, user, usage, now)
	return &ent
}

// GetSettingsResponse returns the current AdminBillingSettingsResponse from the lock-free snapshot.
func (s *Store) GetSettingsResponse() contracts.AdminBillingSettingsResponse {
	snap := s.Snapshot()
	return contracts.AdminBillingSettingsResponse{
		ConfigVersion: snap.ConfigVersion,
		UpdatedAt:     snap.UpdatedAt,
		UpdatedBy:     snap.UpdatedBy,
		Settings:      snap.Settings,
	}
}

// GetPlansResponse returns public plan tiers, pricing, and kill-switch status.
func (s *Store) GetPlansResponse() contracts.BillingPlansResponse {
	snap := s.Snapshot()
	return contracts.BillingPlansResponse{
		BillingEnabled:        snap.Settings.BillingEnabled,
		AllAccessMode:         !snap.Settings.BillingEnabled,
		ConfigVersion:         snap.ConfigVersion,
		FreeModeBannerEnabled: snap.Settings.FreeModeBannerEnabled && !snap.Settings.BillingEnabled,
		FreeModeBannerTextVi:  snap.Settings.FreeModeBannerTextVi,
		Plans:                 snap.Settings.Plans,
		Pricing:               snap.Settings.Pricing,
	}
}

// UpdateSettings atomically patches system_settings, increments config_version, writes audit log(s),
// and atomically swaps the in-memory ConfigSnapshot pointer on commit.
func (s *Store) UpdateSettings(
	ctx context.Context,
	actor contracts.AuthUser,
	req contracts.AdminUpdateBillingSettingsRequest,
	clientIP string,
	now time.Time,
) (contracts.AdminBillingSettingsResponse, error) {
	nowISO := auth.FormatISO(now)

	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return contracts.AdminBillingSettingsResponse{}, fmt.Errorf("billing.UpdateSettings begin: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	var rawJSON string
	var curVer int64
	err = tx.QueryRowContext(ctx, `
		SELECT value_json, config_version FROM system_settings WHERE key = ?
	`, SettingKeyBillingConfig).Scan(&rawJSON, &curVer)
	cur := DefaultBillingSettings()
	if err == nil {
		_ = json.Unmarshal([]byte(rawJSON), &cur)
	} else if !errors.Is(err, sql.ErrNoRows) {
		return contracts.AdminBillingSettingsResponse{}, fmt.Errorf("billing.UpdateSettings read: %w", err)
	}
	if curVer <= 0 {
		curVer = 1
	}

	next := cur
	toggledBilling := false
	billingChanged := false
	systemChanged := false

	if req.BillingEnabled != nil && *req.BillingEnabled != cur.BillingEnabled {
		next.BillingEnabled = *req.BillingEnabled
		toggledBilling = true
	}
	if req.FreeModeBannerEnabled != nil {
		if *req.FreeModeBannerEnabled != cur.FreeModeBannerEnabled {
			billingChanged = true
		}
		next.FreeModeBannerEnabled = *req.FreeModeBannerEnabled
	}
	if req.FreeModeBannerTextVi != nil {
		txt := strings.TrimSpace(*req.FreeModeBannerTextVi)
		if len([]rune(txt)) > 400 {
			return contracts.AdminBillingSettingsResponse{}, fmt.Errorf("%w: freeModeBannerTextVi", ErrInvalidInput)
		}
		if txt != cur.FreeModeBannerTextVi {
			billingChanged = true
		}
		next.FreeModeBannerTextVi = txt
	}
	if req.FreeModeGlobalAiDailyCap != nil {
		if *req.FreeModeGlobalAiDailyCap < 0 || *req.FreeModeGlobalAiDailyCap > 10000 {
			return contracts.AdminBillingSettingsResponse{}, fmt.Errorf("%w: freeModeGlobalAiDailyCap", ErrInvalidInput)
		}
		if *req.FreeModeGlobalAiDailyCap != cur.FreeModeGlobalAiDailyCap {
			billingChanged = true
		}
		next.FreeModeGlobalAiDailyCap = *req.FreeModeGlobalAiDailyCap
	}
	if req.MaintenanceMode != nil {
		if *req.MaintenanceMode != cur.MaintenanceMode {
			systemChanged = true
		}
		next.MaintenanceMode = *req.MaintenanceMode
	}
	if req.MaintenanceMessageVi != nil {
		txt := strings.TrimSpace(*req.MaintenanceMessageVi)
		if len([]rune(txt)) > 500 {
			return contracts.AdminBillingSettingsResponse{}, fmt.Errorf("%w: maintenanceMessageVi", ErrInvalidInput)
		}
		if txt != cur.MaintenanceMessageVi {
			systemChanged = true
		}
		next.MaintenanceMessageVi = txt
	}
	if req.GlobalAnnouncementEnabled != nil {
		if *req.GlobalAnnouncementEnabled != cur.GlobalAnnouncementEnabled {
			systemChanged = true
		}
		next.GlobalAnnouncementEnabled = *req.GlobalAnnouncementEnabled
	}
	if req.GlobalAnnouncementTextVi != nil {
		txt := strings.TrimSpace(*req.GlobalAnnouncementTextVi)
		if len([]rune(txt)) > 500 {
			return contracts.AdminBillingSettingsResponse{}, fmt.Errorf("%w: globalAnnouncementTextVi", ErrInvalidInput)
		}
		if txt != cur.GlobalAnnouncementTextVi {
			systemChanged = true
		}
		next.GlobalAnnouncementTextVi = txt
	}
	if req.RegistrationEnabled != nil {
		if *req.RegistrationEnabled != cur.RegistrationEnabled {
			systemChanged = true
		}
		next.RegistrationEnabled = *req.RegistrationEnabled
	}
	if req.Plans != nil {
		next.Plans = *req.Plans
		billingChanged = true
	}
	if req.Pricing != nil {
		next.Pricing = *req.Pricing
		billingChanged = true
	}

	next = sanitizeBillingSettings(next)
	nextVer := curVer + 1
	encoded, err := json.Marshal(next)
	if err != nil {
		return contracts.AdminBillingSettingsResponse{}, err
	}

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO system_settings (key, value_json, config_version, updated_by, updated_at)
		VALUES (?, ?, ?, ?, ?)
		ON CONFLICT(key) DO UPDATE SET
			value_json     = excluded.value_json,
			config_version = excluded.config_version,
			updated_by     = excluded.updated_by,
			updated_at     = excluded.updated_at
	`, SettingKeyBillingConfig, string(encoded), nextVer, actor.Email, nowISO); err != nil {
		return contracts.AdminBillingSettingsResponse{}, fmt.Errorf("billing.UpdateSettings upsert: %w", err)
	}

	if toggledBilling {
		stateLabel := "TẮT thu phí (Mở Toàn quyền Miễn phí All-Access)"
		if next.BillingEnabled {
			stateLabel = "BẬT thu phí theo gói Free / Pro / Ultra"
		}
		if err := insertBillingAuditTx(
			ctx, tx, actor, "billing.toggle_enabled",
			"", "", "",
			fmt.Sprintf("Chuyển công tắc thu phí hệ thống sang: %s (v%d).", stateLabel, nextVer),
			req.ReasonVi,
			map[string]any{"fromBillingEnabled": cur.BillingEnabled, "toBillingEnabled": next.BillingEnabled, "configVersion": nextVer},
			clientIP, nowISO,
		); err != nil {
			return contracts.AdminBillingSettingsResponse{}, err
		}
	}
	if billingChanged {
		if err := insertBillingAuditTx(
			ctx, tx, actor, "billing.config_update",
			"", "", "",
			fmt.Sprintf("Cập nhật cấu hình gói cước, hạn mức hoặc banner miễn phí (v%d).", nextVer),
			req.ReasonVi,
			map[string]any{"configVersion": nextVer, "freeModeGlobalAiDailyCap": next.FreeModeGlobalAiDailyCap},
			clientIP, nowISO,
		); err != nil {
			return contracts.AdminBillingSettingsResponse{}, err
		}
	}
	if systemChanged {
		if err := insertBillingAuditTx(
			ctx, tx, actor, "system.config_update",
			"", "", "",
			fmt.Sprintf("Cập nhật cài đặt hệ thống (bảo trì=%v, thông báo=%v, đăng ký=%v, v%d).", next.MaintenanceMode, next.GlobalAnnouncementEnabled, next.RegistrationEnabled, nextVer),
			req.ReasonVi,
			map[string]any{
				"maintenanceMode":           next.MaintenanceMode,
				"globalAnnouncementEnabled": next.GlobalAnnouncementEnabled,
				"registrationEnabled":       next.RegistrationEnabled,
				"configVersion":             nextVer,
			},
			clientIP, nowISO,
		); err != nil {
			return contracts.AdminBillingSettingsResponse{}, err
		}
	}
	if !toggledBilling && !billingChanged && !systemChanged {
		if err := insertBillingAuditTx(
			ctx, tx, actor, "billing.config_update",
			"", "", "",
			fmt.Sprintf("Lưu cấu hình hệ thống & gói cước (v%d).", nextVer),
			req.ReasonVi,
			map[string]any{"configVersion": nextVer},
			clientIP, nowISO,
		); err != nil {
			return contracts.AdminBillingSettingsResponse{}, err
		}
	}

	if err := tx.Commit(); err != nil {
		return contracts.AdminBillingSettingsResponse{}, fmt.Errorf("billing.UpdateSettings commit: %w", err)
	}

	newSnap := &ConfigSnapshot{
		Settings:      next,
		ConfigVersion: nextVer,
		UpdatedAt:     nowISO,
		UpdatedBy:     actor.Email,
	}
	s.snap.Store(newSnap)

	return contracts.AdminBillingSettingsResponse{
		ConfigVersion: nextVer,
		UpdatedAt:     nowISO,
		UpdatedBy:     actor.Email,
		Settings:      next,
	}, nil
}

// =============================================================================
// Atomic Usage Counters (day / week / month)
// =============================================================================

func periodKeys(now time.Time) (dayKey, weekKey, monthKey string) {
	u := now.UTC()
	dayKey = u.Format("2006-01-02")
	yr, wk := u.ISOWeek()
	weekKey = fmt.Sprintf("%04d-W%02d", yr, wk)
	monthKey = u.Format("2006-01")
	return dayKey, weekKey, monthKey
}

// GetUsageSnapshot loads current day/week/month usage counters for subjectKey from rtReader.
func (s *Store) GetUsageSnapshot(ctx context.Context, subjectKey string, now time.Time) contracts.UsageSnapshot {
	if s == nil || s.reader == nil || subjectKey == "" {
		return contracts.UsageSnapshot{}
	}
	dayKey, weekKey, monthKey := periodKeys(now)

	rows, err := s.reader.QueryContext(ctx, `
		SELECT metric, period_kind, count
		FROM usage_counters
		WHERE subject_key = ?
		  AND (
		      (period_kind = 'day'   AND period_key = ?)
		   OR (period_kind = 'week'  AND period_key = ?)
		   OR (period_kind = 'month' AND period_key = ?)
		  )
	`, subjectKey, dayKey, weekKey, monthKey)
	if err != nil {
		return contracts.UsageSnapshot{}
	}
	defer rows.Close()

	var snap contracts.UsageSnapshot
	for rows.Next() {
		var metric, kind string
		var cnt int
		if rows.Scan(&metric, &kind, &cnt) != nil {
			continue
		}
		switch {
		case metric == MetricAICredits && kind == PeriodDay:
			snap.AiCreditsToday = cnt
		case metric == MetricAICredits && kind == PeriodMonth:
			snap.AiCreditsMonth = cnt
		case metric == MetricKanjiPDFPages && kind == PeriodDay:
			snap.KanjiPdfPagesToday = cnt
		case metric == MetricLeechSessions && kind == PeriodWeek:
			snap.LeechSessionsWeek = cnt
		case metric == MetricSrsRecallSessions && kind == PeriodWeek:
			snap.SrsRecallSessionsWeek = cnt
		}
	}
	return snap
}

// GetUserAICredits returns today's and this month's AI credit usage for a specific userID.
func (s *Store) GetUserAICredits(ctx context.Context, userID string, now time.Time) (today int, month int) {
	if s == nil || userID == "" {
		return 0, 0
	}
	snap := s.GetUsageSnapshot(ctx, "usr:"+strings.TrimSpace(userID), now)
	return snap.AiCreditsToday, snap.AiCreditsMonth
}

// GetGlobalAICreditsTotals aggregates total AI credits consumed across all subjects today and this month.
func (s *Store) GetGlobalAICreditsTotals(ctx context.Context, now time.Time) (today int, month int) {
	if s == nil || s.reader == nil {
		return 0, 0
	}
	dayKey, _, monthKey := periodKeys(now)
	_ = s.reader.QueryRowContext(ctx, `
		SELECT COALESCE(SUM(count), 0)
		FROM usage_counters
		WHERE metric = ? AND period_kind = 'day' AND period_key = ?
	`, MetricAICredits, dayKey).Scan(&today)
	_ = s.reader.QueryRowContext(ctx, `
		SELECT COALESCE(SUM(count), 0)
		FROM usage_counters
		WHERE metric = ? AND period_kind = 'month' AND period_key = ?
	`, MetricAICredits, monthKey).Scan(&month)
	return today, month
}

// ConsumeAICredit atomically checks and increments daily + monthly AI credit usage counters
// for the request's subject (and optional wider IP safety cap for device-ID guests).
// On any DB error, it returns (false, 0, "db_error", err) so callers fail closed.
func (s *Store) ConsumeAICredit(
	ctx context.Context,
	r *http.Request,
	user *contracts.AuthUser,
	ent contracts.EffectiveEntitlements,
	now time.Time,
) (allowed bool, remaining int, reason string, err error) {
	if s == nil || s.writer == nil {
		return false, 0, "store_unavailable", errors.New("billing store unavailable")
	}

	primaryKey, ipSafetyKey := SubjectForRequest(r, user)
	dailyLim := ent.Limits.AiCreditsDaily
	monthlyLim := ent.Limits.AiCreditsMonthly

	// Wider IP safety cap for guests using X-Duro-Device-ID (prevents device-ID rotation abuse
	// without causing false positives for Vietnam CGNAT / campus Wi-Fi users).
	ipSafetyLim := 0
	if ipSafetyKey != "" && dailyLim > 0 {
		ipSafetyLim = max(dailyLim*5, 100)
	}

	dayKey, _, monthKey := periodKeys(now)
	nowISO := auth.FormatISO(now)

	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return false, 0, "db_error", err
	}
	defer func() { _ = tx.Rollback() }()

	readCount := func(subj, kind, pKey string) (int, error) {
		var c int
		qErr := tx.QueryRowContext(ctx, `
			SELECT count FROM usage_counters
			WHERE subject_key = ? AND metric = ? AND period_kind = ? AND period_key = ?
		`, subj, MetricAICredits, kind, pKey).Scan(&c)
		if errors.Is(qErr, sql.ErrNoRows) {
			return 0, nil
		}
		return c, qErr
	}

	curDay, err := readCount(primaryKey, PeriodDay, dayKey)
	if err != nil {
		return false, 0, "db_error", err
	}
	if dailyLim > 0 && curDay >= dailyLim {
		return false, 0, "daily_limit", nil
	}

	curMonth, err := readCount(primaryKey, PeriodMonth, monthKey)
	if err != nil {
		return false, 0, "db_error", err
	}
	if monthlyLim > 0 && curMonth >= monthlyLim {
		return false, 0, "monthly_limit", nil
	}

	if ipSafetyKey != "" && ipSafetyLim > 0 {
		curIP, ipErr := readCount(ipSafetyKey, PeriodDay, dayKey)
		if ipErr != nil {
			return false, 0, "db_error", ipErr
		}
		if curIP >= ipSafetyLim {
			return false, 0, "ip_safety_limit", nil
		}
	}

	incCounter := func(subj, kind, pKey string) error {
		_, e := tx.ExecContext(ctx, `
			INSERT INTO usage_counters (subject_key, metric, period_kind, period_key, count, updated_at)
			VALUES (?, ?, ?, ?, 1, ?)
			ON CONFLICT(subject_key, metric, period_kind, period_key) DO UPDATE SET
				count      = usage_counters.count + 1,
				updated_at = excluded.updated_at
		`, subj, MetricAICredits, kind, pKey, nowISO)
		return e
	}

	if err := incCounter(primaryKey, PeriodDay, dayKey); err != nil {
		return false, 0, "db_error", err
	}
	if err := incCounter(primaryKey, PeriodMonth, monthKey); err != nil {
		return false, 0, "db_error", err
	}
	if ipSafetyKey != "" && ipSafetyLim > 0 {
		if err := incCounter(ipSafetyKey, PeriodDay, dayKey); err != nil {
			return false, 0, "db_error", err
		}
	}

	if err := tx.Commit(); err != nil {
		return false, 0, "db_error", err
	}

	rem := -1
	if dailyLim > 0 {
		rem = max(0, dailyLim-(curDay+1))
	}
	if monthlyLim > 0 {
		mRem := max(0, monthlyLim-(curMonth+1))
		if rem < 0 || mRem < rem {
			rem = mRem
		}
	}
	return true, rem, "", nil
}

// CleanupOldUsage removes usage_counters rows older than 45 days.
func (s *Store) CleanupOldUsage(ctx context.Context, now time.Time) error {
	if s == nil || s.writer == nil {
		return nil
	}
	cutoffISO := auth.FormatISO(now.Add(-45 * 24 * time.Hour))
	_, err := s.writer.ExecContext(ctx, `DELETE FROM usage_counters WHERE updated_at <= ?`, cutoffISO)
	return err
}

// =============================================================================
// User Plan Management & Billing Events
// =============================================================================

// UpdateUserPlan atomically updates a user's stored plan (Free / Pro / Ultra), records a
// billing_events entry, and writes a user.plan_change audit log.
func (s *Store) UpdateUserPlan(
	ctx context.Context,
	actor contracts.AuthUser,
	targetUserID string,
	req contracts.AdminUpdateUserPlanRequest,
	clientIP string,
	now time.Time,
) (contracts.AuthUser, error) {
	targetID := strings.TrimSpace(targetUserID)
	if targetID == "" {
		return contracts.AuthUser{}, ErrUserNotFound
	}
	nextTier, ok := NormalizePlanTier(req.PlanTier)
	if !ok {
		return contracts.AuthUser{}, fmt.Errorf("%w: planTier must be free, pro, or ultra", ErrInvalidInput)
	}
	nextStatus, ok := NormalizePlanStatus(req.PlanStatus)
	if !ok {
		return contracts.AuthUser{}, fmt.Errorf("%w: planStatus must be active, expired, or revoked", ErrInvalidInput)
	}
	note := strings.TrimSpace(req.Note)
	if len([]rune(note)) > 300 {
		return contracts.AuthUser{}, fmt.Errorf("%w: note too long", ErrInvalidInput)
	}
	nowISO := auth.FormatISO(now)

	var nextExpires string
	switch nextTier {
	case TierFree, TierUltra:
		// Free & Ultra (Vĩnh viễn) have no expiration date.
		nextExpires = ""
	case TierPro:
		if req.PlanExpiresAt != nil {
			trimmedExp := strings.TrimSpace(*req.PlanExpiresAt)
			if trimmedExp != "" {
				parsed, valid := auth.ParseISO(trimmedExp)
				if !valid {
					return contracts.AuthUser{}, fmt.Errorf("%w: invalid planExpiresAt", ErrInvalidInput)
				}
				nextExpires = auth.FormatISO(parsed)
			}
		} else if req.DurationDays > 0 {
			nextExpires = auth.FormatISO(now.Add(time.Duration(req.DurationDays) * 24 * time.Hour))
		} else if nextStatus == PlanStatusActive {
			// Default Pro grant to 30 days if neither durationDays nor planExpiresAt specified.
			nextExpires = auth.FormatISO(now.Add(30 * 24 * time.Hour))
		}
	}

	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return contracts.AuthUser{}, err
	}
	defer func() { _ = tx.Rollback() }()

	var (
		email, displayName, curTier, curStatus, curExpires string
	)
	err = tx.QueryRowContext(ctx, `
		SELECT email, display_name, plan_tier, plan_status, plan_expires_at
		FROM users WHERE id = ?
	`, targetID).Scan(&email, &displayName, &curTier, &curStatus, &curExpires)
	if errors.Is(err, sql.ErrNoRows) {
		return contracts.AuthUser{}, ErrUserNotFound
	}
	if err != nil {
		return contracts.AuthUser{}, err
	}

	if _, err := tx.ExecContext(ctx, `
		UPDATE users
		SET plan_tier = ?, plan_status = ?, plan_started_at = ?, plan_expires_at = ?,
		    plan_source = 'admin_grant', plan_granted_by = ?, plan_note = ?, updated_at = ?
		WHERE id = ?
	`, nextTier, nextStatus, nowISO, nextExpires, actor.Email, note, nowISO, targetID); err != nil {
		return contracts.AuthUser{}, err
	}

	evID, err := auth.NewID("bev")
	if err != nil {
		return contracts.AuthUser{}, err
	}
	evNote := strings.TrimSpace(req.ReasonVi)
	if evNote == "" {
		evNote = note
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO billing_events (
			id, user_id, user_email, event_type, from_tier, to_tier,
			provider, external_ref, amount_vnd, actor_user_id, actor_email, note_vi, created_at
		) VALUES (?, ?, ?, 'admin_plan_change', ?, ?, 'admin', '', 0, ?, ?, ?, ?)
	`, evID, targetID, email, curTier, nextTier, actor.ID, actor.Email, evNote, nowISO); err != nil {
		return contracts.AuthUser{}, err
	}

	summaryVi := fmt.Sprintf("Cập nhật gói cước của %s (%s): %s → %s (%s).", displayName, email, strings.ToUpper(curTier), strings.ToUpper(nextTier), nextStatus)
	if err := insertBillingAuditTx(
		ctx, tx, actor, "user.plan_change",
		targetID, displayName, email,
		summaryVi, req.ReasonVi,
		map[string]any{
			"fromTier":      curTier,
			"toTier":        nextTier,
			"fromStatus":    curStatus,
			"toStatus":      nextStatus,
			"planExpiresAt": nextExpires,
			"note":          note,
		},
		clientIP, nowISO,
	); err != nil {
		return contracts.AuthUser{}, err
	}

	if err := tx.Commit(); err != nil {
		return contracts.AuthUser{}, err
	}

	authStore := auth.NewStore(s.writer, s.reader)
	rec, err := authStore.GetUserByID(ctx, targetID)
	if err != nil {
		return contracts.AuthUser{}, err
	}
	return rec.User, nil
}

// GetPlanBreakdown computes real-time Free / ProActive / ProExpired / Ultra counts across users.
func (s *Store) GetPlanBreakdown(ctx context.Context, now time.Time) (contracts.AdminPlanBreakdown, error) {
	if s == nil || s.reader == nil {
		return contracts.AdminPlanBreakdown{}, nil
	}
	nowISO := auth.FormatISO(now)
	var b contracts.AdminPlanBreakdown
	err := s.reader.QueryRowContext(ctx, `
		SELECT
			COALESCE(SUM(CASE WHEN plan_tier = 'free' THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN plan_tier = 'pro' AND plan_status = 'active' AND (plan_expires_at = '' OR plan_expires_at > ?) THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN plan_tier = 'pro' AND (plan_status != 'active' OR (plan_expires_at != '' AND plan_expires_at <= ?)) THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN plan_tier = 'ultra' THEN 1 ELSE 0 END), 0)
		FROM users
	`, nowISO, nowISO).Scan(&b.Free, &b.ProActive, &b.ProExpired, &b.Ultra)
	return b, err
}

// ListBillingEventsForUser fetches recent billing_events for a specific user.
func (s *Store) ListBillingEventsForUser(ctx context.Context, userID string, limit int) ([]contracts.BillingEventItem, error) {
	if s == nil || s.reader == nil {
		return []contracts.BillingEventItem{}, nil
	}
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	rows, err := s.reader.QueryContext(ctx, `
		SELECT id, COALESCE(user_id, ''), user_email, event_type, from_tier, to_tier,
		       provider, external_ref, amount_vnd, actor_user_id, actor_email, note_vi, created_at
		FROM billing_events
		WHERE user_id = ?
		ORDER BY created_at DESC
		LIMIT ?
	`, strings.TrimSpace(userID), limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]contracts.BillingEventItem, 0, limit)
	for rows.Next() {
		var e contracts.BillingEventItem
		if err := rows.Scan(
			&e.ID, &e.UserID, &e.UserEmail, &e.EventType, &e.FromTier, &e.ToTier,
			&e.Provider, &e.ExternalRef, &e.AmountVnd, &e.ActorUserID, &e.ActorEmail, &e.NoteVi, &e.CreatedAt,
		); err != nil {
			return nil, err
		}
		items = append(items, e)
	}
	return items, rows.Err()
}

// =============================================================================
// Redemption Codes (Pro & Ultra Lifetime)
// =============================================================================

// CreateRedemptionCode creates a Pro or Ultra redemption code and records a billing.code_create audit log.
func (s *Store) CreateRedemptionCode(
	ctx context.Context,
	actor contracts.AuthUser,
	req contracts.AdminCreateRedeemCodeRequest,
	clientIP string,
	now time.Time,
) (contracts.RedemptionCodeItem, error) {
	tier := strings.ToLower(strings.TrimSpace(req.PlanTier))
	if tier != TierPro && tier != TierUltra {
		return contracts.RedemptionCodeItem{}, fmt.Errorf("%w: planTier must be pro or ultra", ErrInvalidInput)
	}
	durationDays := req.DurationDays
	if tier == TierUltra {
		durationDays = 0
	} else if durationDays <= 0 || durationDays > 3650 {
		return contracts.RedemptionCodeItem{}, fmt.Errorf("%w: pro code requires durationDays in [1..3650]", ErrInvalidInput)
	}
	maxUses := req.MaxUses
	if maxUses <= 0 {
		maxUses = 1
	}
	if maxUses > 100000 {
		return contracts.RedemptionCodeItem{}, fmt.Errorf("%w: maxUses too large", ErrInvalidInput)
	}
	expiresAt := strings.TrimSpace(req.ExpiresAt)
	if expiresAt != "" {
		parsed, ok := auth.ParseISO(expiresAt)
		if !ok {
			return contracts.RedemptionCodeItem{}, fmt.Errorf("%w: invalid expiresAt", ErrInvalidInput)
		}
		expiresAt = auth.FormatISO(parsed)
	}

	code := NormalizeRedeemCode(req.Code)
	if code == "" {
		var err error
		code, err = generateRedeemCode(tier)
		if err != nil {
			return contracts.RedemptionCodeItem{}, err
		}
	} else {
		if len(code) < 4 || len(code) > 48 {
			return contracts.RedemptionCodeItem{}, fmt.Errorf("%w: code length must be 4..48", ErrInvalidInput)
		}
		for i := 0; i < len(code); i++ {
			c := code[i]
			if !((c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-' || c == '_') {
				return contracts.RedemptionCodeItem{}, fmt.Errorf("%w: code must be alphanumeric/-/_", ErrInvalidInput)
			}
		}
	}

	noteVi := strings.TrimSpace(req.NoteVi)
	nowISO := auth.FormatISO(now)

	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return contracts.RedemptionCodeItem{}, err
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.ExecContext(ctx, `
		INSERT INTO redemption_codes (
			code, plan_tier, duration_days, max_uses, used_count, note_vi, expires_at, revoked_at, created_by, created_at
		) VALUES (?, ?, ?, ?, 0, ?, ?, '', ?, ?)
	`, code, tier, durationDays, maxUses, noteVi, expiresAt, actor.Email, nowISO)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return contracts.RedemptionCodeItem{}, ErrCodeExists
		}
		return contracts.RedemptionCodeItem{}, err
	}

	summaryVi := fmt.Sprintf("Tạo mã nâng cấp %s (gói %s, %d ngày, tối đa %d lượt).", code, strings.ToUpper(tier), durationDays, maxUses)
	if tier == TierUltra {
		summaryVi = fmt.Sprintf("Tạo mã nâng cấp %s (gói ULTRA Vĩnh viễn, tối đa %d lượt).", code, maxUses)
	}
	if err := insertBillingAuditTx(
		ctx, tx, actor, "billing.code_create",
		"", "", "",
		summaryVi, noteVi,
		map[string]any{"code": code, "planTier": tier, "durationDays": durationDays, "maxUses": maxUses, "expiresAt": expiresAt},
		clientIP, nowISO,
	); err != nil {
		return contracts.RedemptionCodeItem{}, err
	}

	if err := tx.Commit(); err != nil {
		return contracts.RedemptionCodeItem{}, err
	}

	return contracts.RedemptionCodeItem{
		Code:         code,
		PlanTier:     tier,
		DurationDays: durationDays,
		MaxUses:      maxUses,
		UsedCount:    0,
		NoteVi:       noteVi,
		ExpiresAt:    expiresAt,
		CreatedBy:    actor.Email,
		CreatedAt:    nowISO,
	}, nil
}

// ListRedemptionCodes returns redemption codes ordered by newest first.
func (s *Store) ListRedemptionCodes(ctx context.Context, limit int) ([]contracts.RedemptionCodeItem, error) {
	if limit <= 0 || limit > 200 {
		limit = 100
	}
	rows, err := s.reader.QueryContext(ctx, `
		SELECT code, plan_tier, duration_days, max_uses, used_count, note_vi, expires_at, revoked_at, created_by, created_at
		FROM redemption_codes
		ORDER BY created_at DESC
		LIMIT ?
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]contracts.RedemptionCodeItem, 0, 16)
	for rows.Next() {
		var item contracts.RedemptionCodeItem
		if err := rows.Scan(
			&item.Code, &item.PlanTier, &item.DurationDays, &item.MaxUses, &item.UsedCount,
			&item.NoteVi, &item.ExpiresAt, &item.RevokedAt, &item.CreatedBy, &item.CreatedAt,
		); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

// RevokeRedemptionCode marks a code as revoked and writes a billing.code_revoke audit log.
func (s *Store) RevokeRedemptionCode(
	ctx context.Context,
	actor contracts.AuthUser,
	rawCode string,
	clientIP string,
	now time.Time,
) error {
	code := NormalizeRedeemCode(rawCode)
	if code == "" {
		return ErrCodeNotFound
	}
	nowISO := auth.FormatISO(now)

	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	var existingRevoked string
	err = tx.QueryRowContext(ctx, `SELECT revoked_at FROM redemption_codes WHERE code = ?`, code).Scan(&existingRevoked)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrCodeNotFound
	}
	if err != nil {
		return err
	}
	if existingRevoked != "" {
		return nil
	}

	if _, err := tx.ExecContext(ctx, `UPDATE redemption_codes SET revoked_at = ? WHERE code = ?`, nowISO, code); err != nil {
		return err
	}

	if err := insertBillingAuditTx(
		ctx, tx, actor, "billing.code_revoke",
		"", "", "",
		fmt.Sprintf("Thu hồi mã nâng cấp %s.", code), "",
		map[string]any{"code": code},
		clientIP, nowISO,
	); err != nil {
		return err
	}

	return tx.Commit()
}

// RedeemCode atomically validates and applies a redemption code to an authenticated user.
func (s *Store) RedeemCode(
	ctx context.Context,
	user contracts.AuthUser,
	rawCode string,
	now time.Time,
) (contracts.AuthUser, contracts.RedemptionCodeItem, error) {
	code := NormalizeRedeemCode(rawCode)
	if code == "" {
		return contracts.AuthUser{}, contracts.RedemptionCodeItem{}, ErrCodeNotFound
	}
	nowISO := auth.FormatISO(now)

	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return contracts.AuthUser{}, contracts.RedemptionCodeItem{}, err
	}
	defer func() { _ = tx.Rollback() }()

	var item contracts.RedemptionCodeItem
	err = tx.QueryRowContext(ctx, `
		SELECT code, plan_tier, duration_days, max_uses, used_count, note_vi, expires_at, revoked_at, created_by, created_at
		FROM redemption_codes
		WHERE code = ?
	`, code).Scan(
		&item.Code, &item.PlanTier, &item.DurationDays, &item.MaxUses, &item.UsedCount,
		&item.NoteVi, &item.ExpiresAt, &item.RevokedAt, &item.CreatedBy, &item.CreatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return contracts.AuthUser{}, contracts.RedemptionCodeItem{}, ErrCodeNotFound
	}
	if err != nil {
		return contracts.AuthUser{}, contracts.RedemptionCodeItem{}, err
	}

	if item.RevokedAt != "" {
		return contracts.AuthUser{}, contracts.RedemptionCodeItem{}, ErrCodeRevoked
	}
	if item.ExpiresAt != "" {
		if expT, ok := auth.ParseISO(item.ExpiresAt); ok && !expT.After(now.UTC()) {
			return contracts.AuthUser{}, contracts.RedemptionCodeItem{}, ErrCodeExpired
		}
	}
	if item.UsedCount >= item.MaxUses {
		return contracts.AuthUser{}, contracts.RedemptionCodeItem{}, ErrCodeExhausted
	}

	var curTier, curStatus, curExpires string
	err = tx.QueryRowContext(ctx, `
		SELECT plan_tier, plan_status, plan_expires_at FROM users WHERE id = ?
	`, user.ID).Scan(&curTier, &curStatus, &curExpires)
	if errors.Is(err, sql.ErrNoRows) {
		return contracts.AuthUser{}, contracts.RedemptionCodeItem{}, ErrUserNotFound
	}
	if err != nil {
		return contracts.AuthUser{}, contracts.RedemptionCodeItem{}, err
	}

	// Do not downgrade an active Ultra Lifetime account with a Pro code.
	if curTier == TierUltra && curStatus == PlanStatusActive && item.PlanTier == TierPro {
		return contracts.AuthUser{}, contracts.RedemptionCodeItem{}, ErrAlreadyUltra
	}

	// Idempotent per-user redemption guard via unique (provider, external_ref).
	extRef := code + ":" + user.ID
	evID, err := auth.NewID("bev")
	if err != nil {
		return contracts.AuthUser{}, contracts.RedemptionCodeItem{}, err
	}

	var nextExpires string
	if item.PlanTier == TierUltra {
		nextExpires = ""
	} else {
		baseTime := now.UTC()
		if curTier == TierPro && curStatus == PlanStatusActive && curExpires != "" {
			if curExpT, ok := auth.ParseISO(curExpires); ok && curExpT.After(baseTime) {
				baseTime = curExpT
			}
		}
		nextExpires = auth.FormatISO(baseTime.Add(time.Duration(item.DurationDays) * 24 * time.Hour))
	}

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO billing_events (
			id, user_id, user_email, event_type, from_tier, to_tier,
			provider, external_ref, amount_vnd, actor_user_id, actor_email, note_vi, created_at
		) VALUES (?, ?, ?, 'redeem_code', ?, ?, 'redeem_code', ?, 0, ?, ?, ?, ?)
	`, evID, user.ID, user.Email, curTier, item.PlanTier, extRef, user.ID, user.Email, "Kích hoạt mã "+code, nowISO); err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return contracts.AuthUser{}, contracts.RedemptionCodeItem{}, ErrCodeAlreadyUsed
		}
		return contracts.AuthUser{}, contracts.RedemptionCodeItem{}, err
	}

	res, err := tx.ExecContext(ctx, `
		UPDATE redemption_codes
		SET used_count = used_count + 1
		WHERE code = ? AND used_count < max_uses AND revoked_at = ''
	`, code)
	if err != nil {
		return contracts.AuthUser{}, contracts.RedemptionCodeItem{}, err
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		return contracts.AuthUser{}, contracts.RedemptionCodeItem{}, ErrCodeExhausted
	}

	note := "Kích hoạt bằng mã " + code
	if _, err := tx.ExecContext(ctx, `
		UPDATE users
		SET plan_tier = ?, plan_status = 'active', plan_started_at = ?, plan_expires_at = ?,
		    plan_source = 'redeem_code', plan_granted_by = ?, plan_note = ?, updated_at = ?
		WHERE id = ?
	`, item.PlanTier, nowISO, nextExpires, "code:"+code, note, nowISO, user.ID); err != nil {
		return contracts.AuthUser{}, contracts.RedemptionCodeItem{}, err
	}

	if err := tx.Commit(); err != nil {
		return contracts.AuthUser{}, contracts.RedemptionCodeItem{}, err
	}

	item.UsedCount++
	authStore := auth.NewStore(s.writer, s.reader)
	rec, err := authStore.GetUserByID(ctx, user.ID)
	if err != nil {
		return contracts.AuthUser{}, item, err
	}
	return rec.User, item, nil
}

func insertBillingAuditTx(
	ctx context.Context,
	tx *sql.Tx,
	actor contracts.AuthUser,
	action string,
	targetID, targetName, targetEmail string,
	summaryVi, reasonVi string,
	metadata map[string]any,
	clientIP, nowISO string,
) error {
	auditID, err := auth.NewID("aud")
	if err != nil {
		return err
	}
	metaJSON := "{}"
	if len(metadata) > 0 {
		if b, err := json.Marshal(metadata); err == nil {
			metaJSON = string(b)
		}
	}
	var actorIDPtr any
	if strings.TrimSpace(actor.ID) != "" {
		actorIDPtr = actor.ID
	}
	_, err = tx.ExecContext(ctx, `
		INSERT INTO admin_audit_logs (
			id, actor_user_id, actor_name, actor_email, action,
			target_user_id, target_name, target_email, summary_vi,
			reason_vi, metadata_json, client_ip, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`,
		auditID,
		actorIDPtr,
		actor.DisplayName,
		actor.Email,
		action,
		targetID,
		targetName,
		targetEmail,
		summaryVi,
		strings.TrimSpace(reasonVi),
		metaJSON,
		strings.TrimSpace(clientIP),
		nowISO,
	)
	return err
}
