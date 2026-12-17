// Package admin implements Duro's RBAC-protected Admin User Management, Learner
// Progress Inspection, Immutable Self/Last-Admin Transactional Guards, and Audit Trail.
package admin

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/auth"
	"github.com/BenWork17/duro/apps/api/internal/billing"
	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/BenWork17/duro/apps/api/internal/dict"
	durosync "github.com/BenWork17/duro/apps/api/internal/sync"
)

var (
	ErrUserNotFound       = errors.New("admin target user not found")
	ErrSelfLockForbidden  = errors.New("admin cannot suspend own active account")
	ErrSelfDemoteForbid   = errors.New("admin cannot demote own active account")
	ErrSelfDeleteForbid   = errors.New("admin cannot delete own active account")
	ErrLastAdminProtected = errors.New("cannot lock, demote, or delete the last active admin")
)

// AICacheAdmin exposes cache count and purge operations from internal/ai without creating a package cycle.
type AICacheAdmin interface {
	PurgeCache(ctx context.Context) (int64, error)
	CacheCount(ctx context.Context) (int, error)
}

// UserFilter parameterizes GET /api/v1/admin/users search, filtering, sorting, and pagination.
type UserFilter struct {
	Query    string
	Role     string
	Status   string
	Jlpt     string
	Plan     string
	Sort     string
	Page     int
	PageSize int
}

// AuditFilter parameterizes GET /api/v1/admin/audit-logs filtering and pagination.
type AuditFilter struct {
	Query    string
	Action   string
	ActorID  string
	TargetID string
	Page     int
	PageSize int
}

// Store executes read-optimized admin queries on rtReader and serialized transactional
// mutations with invariant guards on rtWriter.
type Store struct {
	writer        *sql.DB
	reader        *sql.DB
	billing       *billing.Store
	aiCache       AICacheAdmin
	aiBackendMode string
}

// NewStore creates an Admin Store backed by duro_runtime.db WAL writer and reader pools.
func NewStore(writer, reader *sql.DB) *Store {
	if reader == nil {
		reader = writer
	}
	return &Store{
		writer: writer,
		reader: reader,
	}
}

// SetBilling wires the billing store into Admin overview and user-detail queries.
func (s *Store) SetBilling(b *billing.Store) *Store {
	s.billing = b
	return s
}

// SetAIAdmin wires the AI cache admin handle and configured AI backend mode into Admin overview.
func (s *Store) SetAIAdmin(cache AICacheAdmin, backendMode string) *Store {
	s.aiCache = cache
	s.aiBackendMode = strings.TrimSpace(backendMode)
	return s
}

func escapeLikePattern(raw string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return r.Replace(raw)
}

// GetOverview computes system-wide KPIs, 5-color FSRS Mastery distribution, JLPT breakdown,
// active admins/sessions, billing breakdown, and AI usage metrics.
func (s *Store) GetOverview(ctx context.Context, now time.Time) (contracts.AdminOverview, error) {
	nowISO := auth.FormatISO(now)
	sevenDaysAgoISO := auth.FormatISO(now.Add(-7 * 24 * time.Hour))

	aiMode := s.aiBackendMode
	if aiMode == "" {
		aiMode = "local_demo"
	}

	ov := contracts.AdminOverview{
		Mode: "cloud_api",
		JlptDistribution: map[string]int{
			"N5": 0,
			"N4": 0,
			"N3": 0,
			"N2": 0,
			"N1": 0,
		},
		AiBackendMode: aiMode,
		GeneratedAt:   nowISO,
	}

	err := s.reader.QueryRowContext(ctx, `
		SELECT
			COUNT(*),
			COALESCE(SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN role = 'admin' THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN role = 'admin' AND status = 'active' THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN role = 'user' THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN COALESCE(last_active_at, last_login_at, '') >= ? THEN 1 ELSE 0 END), 0)
		FROM users
	`, sevenDaysAgoISO, sevenDaysAgoISO).Scan(
		&ov.TotalUsers,
		&ov.ActiveAccountsCount,
		&ov.SuspendedUsersCount,
		&ov.AdminUsersCount,
		&ov.ActiveAdminsCount,
		&ov.LearnerUsersCount,
		&ov.NewRegistrations7d,
		&ov.ActiveUsers7d,
	)
	if err != nil {
		return contracts.AdminOverview{}, fmt.Errorf("admin.GetOverview users aggregate: %w", err)
	}

	_ = s.reader.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM auth_sessions
		WHERE revoked_at IS NULL AND expires_at > ?
	`, nowISO).Scan(&ov.ActiveSessionsTotal)

	ov.RoleStatusBreakdown = &contracts.AdminRoleStatusBreakdown{
		ActiveUsers:    ov.ActiveAccountsCount,
		SuspendedUsers: ov.SuspendedUsersCount,
		AdminUsers:     ov.AdminUsersCount,
		LearnerUsers:   ov.LearnerUsersCount,
	}

	rows, err := s.reader.QueryContext(ctx, `
		SELECT target_jlpt_level, COUNT(*)
		FROM users
		GROUP BY target_jlpt_level
	`)
	if err != nil {
		return contracts.AdminOverview{}, fmt.Errorf("admin.GetOverview jlpt group: %w", err)
	}
	for rows.Next() {
		var lvl string
		var cnt int
		if err := rows.Scan(&lvl, &cnt); err != nil {
			_ = rows.Close()
			return contracts.AdminOverview{}, err
		}
		ov.JlptDistribution[lvl] = cnt
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return contracts.AdminOverview{}, err
	}
	_ = rows.Close()

	err = s.reader.QueryRowContext(ctx, `
		SELECT
			COALESCE(SUM(total_cards), 0),
			COALESCE(SUM(notebooks_count), 0),
			COALESCE(SUM(kanji_sessions_count), 0),
			COALESCE(SUM(jlpt_attempts_count), 0),
			COALESCE(SUM(mastery_unseen), 0),
			COALESCE(SUM(mastery_learning), 0),
			COALESCE(SUM(mastery_memorizing), 0),
			COALESCE(SUM(mastery_fading_due), 0),
			COALESCE(SUM(mastery_mastered), 0),
			COALESCE(SUM(new_cards), 0),
			COALESCE(SUM(learning_cards), 0),
			COALESCE(SUM(young_cards), 0),
			COALESCE(SUM(mature_cards), 0),
			COALESCE(SUM(mastered_cards), 0),
			COALESCE(SUM(leech_cards), 0)
		FROM user_study_summaries
	`).Scan(
		&ov.TotalSyncedSrsCards,
		&ov.TotalSyncedNotebooks,
		&ov.TotalKanjiCopySessions,
		&ov.TotalJlptAttempts,
		&ov.MasteryDistribution.Unseen,
		&ov.MasteryDistribution.Learning,
		&ov.MasteryDistribution.Memorizing,
		&ov.MasteryDistribution.FadingDue,
		&ov.MasteryDistribution.Mastered,
		&ov.FsrsDistribution.NewCards,
		&ov.FsrsDistribution.LearningCards,
		&ov.FsrsDistribution.YoungCards,
		&ov.FsrsDistribution.MatureCards,
		&ov.FsrsDistribution.MasteredCards,
		&ov.FsrsDistribution.LeechCards,
	)
	if err != nil {
		return contracts.AdminOverview{}, fmt.Errorf("admin.GetOverview study summaries: %w", err)
	}

	if s.billing != nil {
		snap := s.billing.Snapshot()
		ov.BillingEnabled = snap.Settings.BillingEnabled
		if bd, bErr := s.billing.GetPlanBreakdown(ctx, now); bErr == nil {
			ov.PlanBreakdown = &bd
		}
		ov.AiCreditsTodayTotal, ov.AiCreditsMonthTotal = s.billing.GetGlobalAICreditsTotals(ctx, now)
	} else {
		var bd contracts.AdminPlanBreakdown
		if err := s.reader.QueryRowContext(ctx, `
			SELECT
				COALESCE(SUM(CASE WHEN plan_tier = 'free' THEN 1 ELSE 0 END), 0),
				COALESCE(SUM(CASE WHEN plan_tier = 'pro' AND plan_status = 'active' AND (plan_expires_at = '' OR plan_expires_at > ?) THEN 1 ELSE 0 END), 0),
				COALESCE(SUM(CASE WHEN plan_tier = 'pro' AND (plan_status != 'active' OR (plan_expires_at != '' AND plan_expires_at <= ?)) THEN 1 ELSE 0 END), 0),
				COALESCE(SUM(CASE WHEN plan_tier = 'ultra' AND plan_status = 'active' THEN 1 ELSE 0 END), 0)
			FROM users
		`, nowISO, nowISO).Scan(
			&bd.Free, &bd.ProActive, &bd.ProExpired, &bd.Ultra,
		); err == nil {
			ov.PlanBreakdown = &bd
		}
	}

	if s.aiCache != nil {
		if cnt, cErr := s.aiCache.CacheCount(ctx); cErr == nil {
			ov.AiCacheEntries = cnt
		}
	}

	return ov, nil
}

const adminUserSelectCols = `
	u.id, u.email, u.display_name, u.avatar_url,
	u.role, u.status, u.target_jlpt_level, u.auth_providers, u.email_verified,
	u.suspended_reason, COALESCE(u.last_login_at, ''), COALESCE(u.last_active_at, ''),
	COALESCE(u.last_sync_at, ''), u.sync_seq,
	u.plan_tier, u.plan_status, COALESCE(u.plan_started_at, ''), COALESCE(u.plan_expires_at, ''),
	u.plan_source, u.plan_granted_by, u.plan_note,
	u.created_at, u.updated_at,
	COALESCE(s.total_cards, 0), COALESCE(s.new_cards, 0), COALESCE(s.learning_cards, 0),
	COALESCE(s.young_cards, 0), COALESCE(s.mature_cards, 0), COALESCE(s.mastered_cards, 0),
	COALESCE(s.due_cards, 0), COALESCE(s.leech_cards, 0), COALESCE(s.retention_pct, 0),
	COALESCE(s.mastery_unseen, 0), COALESCE(s.mastery_learning, 0), COALESCE(s.mastery_memorizing, 0),
	COALESCE(s.mastery_fading_due, 0), COALESCE(s.mastery_mastered, 0),
	COALESCE(s.notebooks_count, 0), COALESCE(s.notebook_items_count, 0),
	COALESCE(s.kanji_sessions_count, 0), COALESCE(s.kanji_avg_accuracy, 0),
	COALESCE(s.jlpt_attempts_count, 0), COALESCE(s.jlpt_best_score, 0),
	COALESCE(s.streak_days, 0), COALESCE(s.last_study_date_local, ''),
	COALESCE(s.total_study_seconds, 0), COALESCE(s.updated_at, u.updated_at)
`

type rowScanner interface {
	Scan(dest ...any) error
}

func scanAdminUserListItem(sc rowScanner) (contracts.AdminUserListItem, error) {
	var (
		item          contracts.AdminUserListItem
		providersJSON string
		emailVerified int
	)
	err := sc.Scan(
		&item.ID, &item.Email, &item.DisplayName, &item.AvatarURL,
		&item.Role, &item.Status, &item.TargetJlptLevel, &providersJSON, &emailVerified,
		&item.SuspendedReason, &item.LastLoginAt, &item.LastActiveAt,
		&item.LastSyncAt, &item.SyncSeq,
		&item.PlanTier, &item.PlanStatus, &item.PlanStartedAt, &item.PlanExpiresAt,
		&item.PlanSource, &item.PlanGrantedBy, &item.PlanNote,
		&item.CreatedAt, &item.UpdatedAt,
		&item.StudySummary.TotalCards, &item.StudySummary.NewCards, &item.StudySummary.LearningCards,
		&item.StudySummary.YoungCards, &item.StudySummary.MatureCards, &item.StudySummary.MasteredCards,
		&item.StudySummary.DueCards, &item.StudySummary.LeechCards, &item.StudySummary.RetentionPct,
		&item.StudySummary.MasteryCounts.Unseen, &item.StudySummary.MasteryCounts.Learning,
		&item.StudySummary.MasteryCounts.Memorizing, &item.StudySummary.MasteryCounts.FadingDue,
		&item.StudySummary.MasteryCounts.Mastered,
		&item.StudySummary.NotebooksCount, &item.StudySummary.NotebookItemsCount,
		&item.StudySummary.KanjiSessionsCount, &item.StudySummary.KanjiAvgAccuracy,
		&item.StudySummary.JlptAttemptsCount, &item.StudySummary.JlptBestScore,
		&item.StudySummary.StreakDays, &item.StudySummary.LastStudyDateLocal,
		&item.StudySummary.TotalStudySeconds, &item.StudySummary.UpdatedAt,
	)
	if err != nil {
		return contracts.AdminUserListItem{}, err
	}
	item.EmailVerified = emailVerified != 0
	var providers []string
	if err := json.Unmarshal([]byte(providersJSON), &providers); err == nil && len(providers) > 0 {
		item.AuthProviders = providers
	} else {
		item.AuthProviders = []string{"password"}
	}
	return item, nil
}

// GetUserItemByID loads a single AdminUserListItem from rtReader.
func (s *Store) GetUserItemByID(ctx context.Context, userID string) (contracts.AdminUserListItem, error) {
	row := s.reader.QueryRowContext(ctx, `
		SELECT `+adminUserSelectCols+`
		FROM users u
		LEFT JOIN user_study_summaries s ON s.user_id = u.id
		WHERE u.id = ?
	`, strings.TrimSpace(userID))
	item, err := scanAdminUserListItem(row)
	if errors.Is(err, sql.ErrNoRows) {
		return contracts.AdminUserListItem{}, ErrUserNotFound
	}
	if err != nil {
		return contracts.AdminUserListItem{}, fmt.Errorf("admin.GetUserItemByID: %w", err)
	}
	return item, nil
}

// ListUsers returns a filtered, sorted, paginated list of users with their study summaries.
func (s *Store) ListUsers(ctx context.Context, f UserFilter) (contracts.AdminUserListResponse, error) {
	page := max(1, f.Page)
	pageSize := f.PageSize
	if pageSize <= 0 {
		pageSize = 20
	}
	if pageSize > 100 {
		pageSize = 100
	}

	var where []string
	var args []any

	if q := strings.TrimSpace(f.Query); q != "" {
		like := "%" + escapeLikePattern(strings.ToLower(q)) + "%"
		folded := "%" + escapeLikePattern(dict.FoldVietnamese(q)) + "%"
		where = append(where, `(LOWER(u.email) LIKE ? ESCAPE '\' OR LOWER(u.display_name) LIKE ? ESCAPE '\' OR u.display_name_folded LIKE ? ESCAPE '\' OR LOWER(u.id) LIKE ? ESCAPE '\')`)
		args = append(args, like, like, folded, like)
	}
	if role := strings.ToLower(strings.TrimSpace(f.Role)); role == "user" || role == "admin" {
		where = append(where, `u.role = ?`)
		args = append(args, role)
	}
	if st := strings.ToLower(strings.TrimSpace(f.Status)); st == "active" || st == "suspended" {
		where = append(where, `u.status = ?`)
		args = append(args, st)
	}
	if jlpt := strings.ToUpper(strings.TrimSpace(f.Jlpt)); jlpt != "" && jlpt != "ALL" {
		if norm, ok := auth.NormalizeJlptLevel(jlpt); ok {
			where = append(where, `u.target_jlpt_level = ?`)
			args = append(args, norm)
		}
	}
	if plan := strings.ToLower(strings.TrimSpace(f.Plan)); plan != "" && plan != "all" {
		now := time.Now().UTC()
		nowISO := auth.FormatISO(now)
		plus7dISO := auth.FormatISO(now.Add(7 * 24 * time.Hour))
		switch plan {
		case "free":
			where = append(where, `u.plan_tier = 'free'`)
		case "ultra":
			where = append(where, `u.plan_tier = 'ultra' AND u.plan_status = 'active'`)
		case "pro":
			where = append(where, `u.plan_tier = 'pro' AND u.plan_status = 'active' AND (u.plan_expires_at = '' OR u.plan_expires_at > ?)`)
			args = append(args, nowISO)
		case "pro_expiring":
			where = append(where, `u.plan_tier = 'pro' AND u.plan_status = 'active' AND u.plan_expires_at != '' AND u.plan_expires_at > ? AND u.plan_expires_at <= ?`)
			args = append(args, nowISO, plus7dISO)
		case "pro_expired":
			where = append(where, `u.plan_tier = 'pro' AND (u.plan_status != 'active' OR (u.plan_expires_at != '' AND u.plan_expires_at <= ?))`)
			args = append(args, nowISO)
		}
	}

	whereSQL := ""
	if len(where) > 0 {
		whereSQL = "WHERE " + strings.Join(where, " AND ")
	}

	var total int
	countSQL := `SELECT COUNT(*) FROM users u ` + whereSQL
	if err := s.reader.QueryRowContext(ctx, countSQL, args...).Scan(&total); err != nil {
		return contracts.AdminUserListResponse{}, fmt.Errorf("admin.ListUsers count: %w", err)
	}

	orderBy := "u.created_at DESC, u.id DESC"
	switch strings.ToLower(strings.TrimSpace(f.Sort)) {
	case "created_asc":
		orderBy = "u.created_at ASC, u.id ASC"
	case "active_desc":
		orderBy = "COALESCE(u.last_active_at, u.last_login_at, u.created_at) DESC"
	case "name_asc":
		orderBy = "LOWER(u.display_name) ASC, u.email ASC"
	case "cards_desc":
		orderBy = "COALESCE(s.total_cards, 0) DESC, u.created_at DESC"
	case "streak_desc":
		orderBy = "COALESCE(s.streak_days, 0) DESC, u.created_at DESC"
	}

	offset := (page - 1) * pageSize
	queryArgs := append(append([]any{}, args...), pageSize, offset)
	querySQL := `
		SELECT ` + adminUserSelectCols + `
		FROM users u
		LEFT JOIN user_study_summaries s ON s.user_id = u.id
		` + whereSQL + `
		ORDER BY ` + orderBy + `
		LIMIT ? OFFSET ?
	`

	rows, err := s.reader.QueryContext(ctx, querySQL, queryArgs...)
	if err != nil {
		return contracts.AdminUserListResponse{}, fmt.Errorf("admin.ListUsers query: %w", err)
	}
	defer rows.Close()

	items := make([]contracts.AdminUserListItem, 0, pageSize)
	for rows.Next() {
		item, err := scanAdminUserListItem(rows)
		if err != nil {
			return contracts.AdminUserListResponse{}, err
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return contracts.AdminUserListResponse{}, err
	}

	totalPages := 1
	if total > 0 {
		totalPages = (total + pageSize - 1) / pageSize
	}

	return contracts.AdminUserListResponse{
		Items:      items,
		Total:      total,
		Page:       page,
		PageSize:   pageSize,
		TotalPages: totalPages,
	}, nil
}

// GetUserDetail constructs the full AdminUserDetail slide-over inspection payload for userID.
func (s *Store) GetUserDetail(ctx context.Context, userID string, now time.Time) (contracts.AdminUserDetail, error) {
	item, err := s.GetUserItemByID(ctx, userID)
	if err != nil {
		return contracts.AdminUserDetail{}, err
	}
	nowISO := auth.FormatISO(now)

	var activeSessions int
	_ = s.reader.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM auth_sessions
		WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?
	`, item.ID, nowISO).Scan(&activeSessions)

	rows, err := s.reader.QueryContext(ctx, `
		SELECT collection, payload_json
		FROM user_sync_records
		WHERE user_id = ? AND deleted_at IS NULL
		  AND collection NOT IN ('srsReviewLogs', 'readingProgress')
		ORDER BY updated_at DESC
	`, item.ID)
	if err != nil {
		return contracts.AdminUserDetail{}, fmt.Errorf("admin.GetUserDetail sync records: %w", err)
	}
	defer rows.Close()

	docsByCol := make(map[string][]map[string]any)
	totalRecords := 0
	for rows.Next() {
		var col, raw string
		if err := rows.Scan(&col, &raw); err != nil {
			return contracts.AdminUserDetail{}, err
		}
		var doc map[string]any
		if err := json.Unmarshal([]byte(raw), &doc); err == nil && doc != nil {
			docsByCol[col] = append(docsByCol[col], doc)
			totalRecords++
		}
	}
	if err := rows.Err(); err != nil {
		return contracts.AdminUserDetail{}, err
	}

	activeGhostCount := 0
	if totalRecords > 0 {
		liveSummary, ghosts := durosync.ComputeStudySummary(docsByCol, now)
		item.StudySummary = liveSummary
		activeGhostCount = ghosts
	}

	// Count cards per notebook from active srsCards.folderIds
	folderCardCounts := make(map[string]int)
	recentCards := make([]contracts.AdminSrsCardPreview, 0, min(30, len(docsByCol[durosync.ColSrsCards])))
	for _, c := range docsByCol[durosync.ColSrsCards] {
		for _, fid := range extractStringSlice(c, "folderIds") {
			folderCardCounts[fid]++
		}
		if len(recentCards) < 30 {
			recentCards = append(recentCards, contracts.AdminSrsCardPreview{
				ID:         extractStr(c, "id"),
				TargetType: extractStr(c, "targetType"),
				Headword:   extractStr(c, "headword"),
				Reading:    extractStr(c, "reading"),
				MeaningVi:  extractStr(c, "meaningVi"),
				JlptLevel:  extractStr(c, "jlptLevel"),
				State:      extractInt(c, "state"),
				Stability:  extractFloat(c, "stability"),
				Reps:       extractInt(c, "reps"),
				Lapses:     extractInt(c, "lapses"),
				IsLeech:    extractBool(c, "isLeech") || extractInt(c, "leechNum") == 1,
				DueAt:      extractStr(c, "dueAt"),
			})
		}
	}

	notebooks := make([]contracts.AdminNotebookSummary, 0, len(docsByCol[durosync.ColNotebooks]))
	for _, nb := range docsByCol[durosync.ColNotebooks] {
		nbID := extractStr(nb, "id")
		colorTag := extractStr(nb, "colorTag")
		if colorTag == "" {
			colorTag = "honey"
		}
		notebooks = append(notebooks, contracts.AdminNotebookSummary{
			ID:        nbID,
			Name:      extractStr(nb, "name"),
			ColorTag:  colorTag,
			CardCount: folderCardCounts[nbID],
			UpdatedAt: extractStr(nb, "updatedAt"),
		})
	}

	kanjiLogs := make([]contracts.AdminKanjiLogSummary, 0, min(20, len(docsByCol[durosync.ColKanjiCopyLogs])))
	for _, kl := range docsByCol[durosync.ColKanjiCopyLogs] {
		if len(kanjiLogs) >= 20 {
			break
		}
		kanjiLogs = append(kanjiLogs, contracts.AdminKanjiLogSummary{
			ID:                extractStr(kl, "id"),
			Kanji:             extractStr(kl, "kanji"),
			Status:            extractStr(kl, "status"),
			CompletedCells:    extractInt(kl, "completedCells"),
			TotalCells:        extractInt(kl, "totalCells"),
			Stage3AvgAccuracy: extractFloat(kl, "stage3AvgAccuracy"),
			UpdatedAt:         extractStr(kl, "updatedAt"),
		})
	}

	examAttempts := make([]contracts.AdminExamAttemptSummary, 0, min(20, len(docsByCol[durosync.ColExamAttempts])))
	for _, ex := range docsByCol[durosync.ColExamAttempts] {
		if len(examAttempts) >= 20 {
			break
		}
		passed := extractBool(ex, "passed") || extractBool(ex, "isPassed")
		examAttempts = append(examAttempts, contracts.AdminExamAttemptSummary{
			ID:          extractStr(ex, "id"),
			ExamID:      extractStr(ex, "examId"),
			ExamTitleVi: extractStr(ex, "examTitleVi"),
			JlptLevel:   extractStr(ex, "jlptLevel"),
			Status:      extractStr(ex, "status"),
			TotalScore:  extractInt(ex, "totalScore"),
			MaxScore:    extractInt(ex, "maxScore"),
			Passed:      passed,
			SubmittedAt: extractStr(ex, "submittedAt"),
			UpdatedAt:   extractStr(ex, "updatedAt"),
		})
	}

	// Aggregate dailyStats by studyDateLocal (up to 14 most recent days)
	dailyByDate := make(map[string]*contracts.AdminDailyStatPoint)
	for _, ds := range docsByCol[durosync.ColDailyStats] {
		d := strings.TrimSpace(extractStr(ds, "studyDateLocal"))
		if d == "" {
			continue
		}
		pt, exists := dailyByDate[d]
		if !exists {
			pt = &contracts.AdminDailyStatPoint{StudyDateLocal: d}
			dailyByDate[d] = pt
		}
		pt.CompletedCount = max(pt.CompletedCount, extractInt(ds, "completedCount"))
		pt.CorrectCount = max(pt.CorrectCount, extractInt(ds, "correctCount"))
		pt.TargetCount = max(pt.TargetCount, extractInt(ds, "targetCount"))
		pt.DurationSeconds = max(pt.DurationSeconds, extractInt(ds, "durationSeconds"))
	}
	dailyStats := make([]contracts.AdminDailyStatPoint, 0, len(dailyByDate))
	for _, pt := range dailyByDate {
		dailyStats = append(dailyStats, *pt)
	}
	sort.Slice(dailyStats, func(i, j int) bool {
		return dailyStats[i].StudyDateLocal > dailyStats[j].StudyDateLocal
	})
	if len(dailyStats) > 14 {
		dailyStats = dailyStats[:14]
	}

	auditRes, err := s.ListAuditLogs(ctx, AuditFilter{
		TargetID: item.ID,
		Page:     1,
		PageSize: 15,
	})
	if err != nil {
		return contracts.AdminUserDetail{}, err
	}

	var (
		billingEvents  []contracts.BillingEventItem
		aiCreditsToday int
		aiCreditsMonth int
	)
	if s.billing != nil {
		if evs, bErr := s.billing.ListBillingEventsForUser(ctx, item.ID, 30); bErr == nil {
			billingEvents = evs
		}
		aiCreditsToday, aiCreditsMonth = s.billing.GetUserAICredits(ctx, item.ID, now)
	}
	if billingEvents == nil {
		billingEvents = []contracts.BillingEventItem{}
	}

	return contracts.AdminUserDetail{
		User:                item,
		ActiveSessionsCount: activeSessions,
		MasteryCounts:       item.StudySummary.MasteryCounts,
		ActiveGhostCount:    activeGhostCount,
		ActiveLeechCount:    item.StudySummary.LeechCards,
		Notebooks:           notebooks,
		RecentCards:         recentCards,
		KanjiCopyLogs:       kanjiLogs,
		ExamAttempts:        examAttempts,
		DailyStats14d:       dailyStats,
		RecentAuditLogs:     auditRes.Items,
		BillingEvents:       billingEvents,
		AiCreditsToday:      aiCreditsToday,
		AiCreditsMonth:      aiCreditsMonth,
	}, nil
}

// ListAuditLogs queries admin_audit_logs with search, action/actor/target filters, and pagination.
func (s *Store) ListAuditLogs(ctx context.Context, f AuditFilter) (contracts.AdminAuditLogListResponse, error) {
	page := max(1, f.Page)
	pageSize := f.PageSize
	if pageSize <= 0 {
		pageSize = 25
	}
	if pageSize > 100 {
		pageSize = 100
	}

	var where []string
	var args []any

	if q := strings.TrimSpace(f.Query); q != "" {
		like := "%" + escapeLikePattern(strings.ToLower(q)) + "%"
		where = append(where, `(
			LOWER(actor_name) LIKE ? ESCAPE '\' OR LOWER(actor_email) LIKE ? ESCAPE '\' OR
			LOWER(target_name) LIKE ? ESCAPE '\' OR LOWER(target_email) LIKE ? ESCAPE '\' OR
			LOWER(summary_vi) LIKE ? ESCAPE '\' OR LOWER(reason_vi) LIKE ? ESCAPE '\'
		)`)
		args = append(args, like, like, like, like, like, like)
	}
	if act := strings.ToLower(strings.TrimSpace(f.Action)); act != "" && act != "all" {
		if act == "user.reactivate" || act == "user.activate" {
			where = append(where, `action IN ('user.activate', 'user.reactivate')`)
		} else {
			where = append(where, `action = ?`)
			args = append(args, act)
		}
	}
	if actorID := strings.TrimSpace(f.ActorID); actorID != "" {
		where = append(where, `actor_user_id = ?`)
		args = append(args, actorID)
	}
	if targetID := strings.TrimSpace(f.TargetID); targetID != "" {
		where = append(where, `target_user_id = ?`)
		args = append(args, targetID)
	}

	whereSQL := ""
	if len(where) > 0 {
		whereSQL = "WHERE " + strings.Join(where, " AND ")
	}

	var total int
	if err := s.reader.QueryRowContext(ctx, `SELECT COUNT(*) FROM admin_audit_logs `+whereSQL, args...).Scan(&total); err != nil {
		return contracts.AdminAuditLogListResponse{}, fmt.Errorf("admin.ListAuditLogs count: %w", err)
	}

	offset := (page - 1) * pageSize
	queryArgs := append(append([]any{}, args...), pageSize, offset)
	rows, err := s.reader.QueryContext(ctx, `
		SELECT
			id, COALESCE(actor_user_id, ''), actor_name, actor_email, action,
			target_user_id, target_name, target_email, summary_vi, reason_vi,
			metadata_json, client_ip, created_at
		FROM admin_audit_logs
		`+whereSQL+`
		ORDER BY created_at DESC, rowid DESC
		LIMIT ? OFFSET ?
	`, queryArgs...)
	if err != nil {
		return contracts.AdminAuditLogListResponse{}, fmt.Errorf("admin.ListAuditLogs query: %w", err)
	}
	defer rows.Close()

	items := make([]contracts.AdminAuditLogEntry, 0, pageSize)
	for rows.Next() {
		var e contracts.AdminAuditLogEntry
		if err := rows.Scan(
			&e.ID, &e.ActorUserID, &e.ActorName, &e.ActorEmail, &e.Action,
			&e.TargetUserID, &e.TargetName, &e.TargetEmail, &e.SummaryVi, &e.ReasonVi,
			&e.MetadataJSON, &e.ClientIP, &e.CreatedAt,
		); err != nil {
			return contracts.AdminAuditLogListResponse{}, err
		}
		items = append(items, e)
	}
	if err := rows.Err(); err != nil {
		return contracts.AdminAuditLogListResponse{}, err
	}

	totalPages := 1
	if total > 0 {
		totalPages = (total + pageSize - 1) / pageSize
	}

	return contracts.AdminAuditLogListResponse{
		Items:      items,
		Total:      total,
		Page:       page,
		PageSize:   pageSize,
		TotalPages: totalPages,
	}, nil
}

// RecordAuditLog writes a standalone admin audit log entry (e.g. ai.cache_purge).
func (s *Store) RecordAuditLog(
	ctx context.Context,
	actor contracts.AuthUser,
	action string,
	targetID, targetName, targetEmail string,
	summaryVi, reasonVi string,
	metadata map[string]any,
	clientIP string,
	now time.Time,
) error {
	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if err := insertAuditLogTx(
		ctx, tx, actor, action,
		targetID, targetName, targetEmail,
		summaryVi, reasonVi, metadata,
		clientIP, auth.FormatISO(now),
	); err != nil {
		return err
	}
	return tx.Commit()
}

func insertAuditLogTx(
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

func countOtherActiveAdminsTx(ctx context.Context, tx *sql.Tx, excludeUserID string) (int, error) {
	var cnt int
	err := tx.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM users WHERE role = 'admin' AND status = 'active' AND id != ?
	`, excludeUserID).Scan(&cnt)
	return cnt, err
}

func extractStr(m map[string]any, key string) string {
	if v, ok := m[key]; ok && v != nil {
		if s, ok := v.(string); ok {
			return s
		}
		return fmt.Sprintf("%v", v)
	}
	return ""
}

func extractInt(m map[string]any, key string) int {
	switch n := m[key].(type) {
	case float64:
		return int(n)
	case int:
		return n
	case int64:
		return int(n)
	}
	return 0
}

func extractFloat(m map[string]any, key string) float64 {
	switch n := m[key].(type) {
	case float64:
		return n
	case int:
		return float64(n)
	}
	return 0
}

func extractBool(m map[string]any, key string) bool {
	switch b := m[key].(type) {
	case bool:
		return b
	case float64:
		return b != 0
	case int:
		return b != 0
	}
	return false
}

func extractStringSlice(m map[string]any, key string) []string {
	raw, ok := m[key]
	if !ok || raw == nil {
		return nil
	}
	if list, ok := raw.([]any); ok {
		out := make([]string, 0, len(list))
		for _, elem := range list {
			if s, ok := elem.(string); ok && strings.TrimSpace(s) != "" {
				out = append(out, strings.TrimSpace(s))
			}
		}
		return out
	}
	return nil
}
