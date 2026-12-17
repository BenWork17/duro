package sync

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
)

var ErrInvalidSyncDocument = errors.New("invalid sync document json")

type storedRecord struct {
	Collection string
	RecordID   string
	UpdatedAt  string
	DeletedAt  string
	Version    int
	ServerSeq  int64
	RawJSON    string
	Doc        map[string]any
}

// Store persists user_sync_records and user_study_summaries atomically in duro_runtime.db.
type Store struct {
	writer *sql.DB
	reader *sql.DB
}

// NewStore creates a 2-way Cloud Sync store over the WAL writer and reader pools.
func NewStore(writer, reader *sql.DB) *Store {
	if reader == nil {
		reader = writer
	}
	return &Store{
		writer: writer,
		reader: reader,
	}
}

// Sync executes a 1-RTT bidirectional delta/guest-merge transaction for userID:
//  1. Merges all incoming Changes against existing user_sync_records (FSRS-aware CRDT + LWW).
//  2. Collects remote records with server_seq > req.SinceSeq plus any CRDT-resolved conflicts.
//  3. Recomputes and persists user_study_summaries atomically in the same SQLite transaction.
func (s *Store) Sync(
	ctx context.Context,
	userID string,
	req contracts.SyncRequest,
	now time.Time,
) (contracts.SyncResponse, error) {
	nowISO := auth.FormatISO(now)
	incomingByCol, err := parseIncomingPayload(req.Changes)
	if err != nil {
		return contracts.SyncResponse{}, err
	}

	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return contracts.SyncResponse{}, fmt.Errorf("sync.Sync begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	var currentSeq int64
	if err := tx.QueryRowContext(ctx, `SELECT sync_seq FROM users WHERE id = ?`, userID).Scan(&currentSeq); err != nil {
		return contracts.SyncResponse{}, fmt.Errorf("sync.Sync load user seq: %w", err)
	}

	byColAndID, byColAndNatKey, err := loadUserRecordsTx(ctx, tx, userID, incomingByCol)
	if err != nil {
		return contracts.SyncResponse{}, err
	}

	acceptedCounts := make(map[string]int)
	conflictCount := 0
	cardIDRemap := make(map[string]string)
	pushedCanonical := make(map[string]bool) // "col|recordID"
	echoCanonical := make(map[string]bool)   // "col|recordID"

	for _, col := range OrderedCollections {
		incDocs := incomingByCol[col]
		if len(incDocs) == 0 {
			continue
		}
		if byColAndID[col] == nil {
			byColAndID[col] = make(map[string]*storedRecord)
		}
		if byColAndNatKey[col] == nil {
			byColAndNatKey[col] = make(map[string]*storedRecord)
		}

		for _, incDoc := range incDocs {
			remapForeignCardIDs(col, incDoc, cardIDRemap)

			origID, err := ExtractRecordID(col, incDoc)
			if err != nil {
				return contracts.SyncResponse{}, fmt.Errorf("%w: %v", ErrInvalidSyncDocument, err)
			}
			natKey := ExtractNaturalKey(col, incDoc)

			existing := byColAndID[col][origID]
			if existing == nil && natKey != "" {
				existing = byColAndNatKey[col][natKey]
			}

			canonicalID := origID
			var existingDoc map[string]any
			isConcurrent := false
			if existing != nil {
				canonicalID = existing.RecordID
				existingDoc = existing.Doc
				isConcurrent = existing.ServerSeq > req.SinceSeq
				if col == ColSrsCards && origID != canonicalID {
					cardIDRemap[origID] = canonicalID
				}
			}

			outcome := MergeRecord(col, canonicalID, existingDoc, incDoc, isConcurrent, req.IsGuestMerge, userID, nowISO)
			key := col + "|" + canonicalID
			pushedCanonical[key] = true
			if outcome.Conflict {
				conflictCount++
			}
			if outcome.EchoToPush {
				echoCanonical[key] = true
			}

			if !outcome.Changed && existing != nil {
				continue
			}

			currentSeq++
			acceptedCounts[col]++

			payloadBytes, err := json.Marshal(outcome.Doc)
			if err != nil {
				return contracts.SyncResponse{}, fmt.Errorf("sync.Sync marshal %s/%s: %w", col, canonicalID, err)
			}
			payloadStr := string(payloadBytes)

			var delPtr any
			if outcome.DeletedAt != "" {
				delPtr = outcome.DeletedAt
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO user_sync_records (
					user_id, collection, record_id, updated_at, deleted_at,
					client_version, server_seq, payload_json
				) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
				ON CONFLICT(user_id, collection, record_id) DO UPDATE SET
					updated_at     = excluded.updated_at,
					deleted_at     = excluded.deleted_at,
					client_version = excluded.client_version,
					server_seq     = excluded.server_seq,
					payload_json   = excluded.payload_json
			`, userID, col, canonicalID, outcome.UpdatedAt, delPtr, outcome.Version, currentSeq, payloadStr); err != nil {
				return contracts.SyncResponse{}, fmt.Errorf("sync.Sync upsert %s/%s: %w", col, canonicalID, err)
			}

			sr := &storedRecord{
				Collection: col,
				RecordID:   canonicalID,
				UpdatedAt:  outcome.UpdatedAt,
				DeletedAt:  outcome.DeletedAt,
				Version:    outcome.Version,
				ServerSeq:  currentSeq,
				RawJSON:    payloadStr,
				Doc:        outcome.Doc,
			}
			byColAndID[col][canonicalID] = sr
			if natKey != "" {
				byColAndNatKey[col][natKey] = sr
			}
		}
	}

	// Build RemoteChanges: all server records with ServerSeq > req.SinceSeq that were NOT
	// purely authored by this push without server divergence, plus any CRDT-altered records.
	// Note: srsReviewLogs and readingProgress are not needed for ComputeStudySummary and are
	// streamed directly from SQLite as raw payload_json without JSON unmarshaling.
	var remoteChanges contracts.SyncPayload
	allDocsForSummary := make(map[string][]map[string]any, len(OrderedCollections))

	for _, col := range OrderedCollections {
		if col == ColSrsReviewLogs || col == ColReadingProgress {
			continue
		}
		colMap := byColAndID[col]
		if len(colMap) == 0 {
			continue
		}
		for recID, sr := range colMap {
			allDocsForSummary[col] = append(allDocsForSummary[col], sr.Doc)

			key := col + "|" + recID
			wasPushed := pushedCanonical[key]
			shouldSend := false
			if !wasPushed && sr.ServerSeq > req.SinceSeq {
				// On initial full sync (sinceSeq == 0), skip historical tombstones unknown to client.
				if req.SinceSeq > 0 || sr.DeletedAt == "" {
					shouldSend = true
				}
			} else if wasPushed && echoCanonical[key] {
				shouldSend = true
			}
			if shouldSend {
				appendRawToPayload(&remoteChanges, col, json.RawMessage(sr.RawJSON))
			}
		}
	}

	if err := appendLazyRemoteChangesTx(
		ctx, tx, userID, req.SinceSeq,
		byColAndID, pushedCanonical, echoCanonical,
		&remoteChanges,
	); err != nil {
		return contracts.SyncResponse{}, err
	}

	summary, activeGhostCount := ComputeStudySummary(allDocsForSummary, now)
	if err := upsertStudySummaryTx(ctx, tx, userID, summary, activeGhostCount); err != nil {
		return contracts.SyncResponse{}, err
	}

	if _, err := tx.ExecContext(ctx, `
		UPDATE users
		SET sync_seq = ?, last_sync_at = ?, last_active_at = ?
		WHERE id = ?
	`, currentSeq, nowISO, nowISO, userID); err != nil {
		return contracts.SyncResponse{}, fmt.Errorf("sync.Sync update user sync_seq: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return contracts.SyncResponse{}, fmt.Errorf("sync.Sync commit: %w", err)
	}

	return contracts.SyncResponse{
		ServerSeq:      currentSeq,
		SyncedAt:       nowISO,
		AcceptedCounts: acceptedCounts,
		ConflictCount:  conflictCount,
		RemoteChanges:  remoteChanges,
		Summary:        summary,
	}, nil
}

// Pull fetches a full snapshot (sinceSeq == 0) or incremental delta (sinceSeq > 0) for userID
// inside a single read-only transaction so sync_seq, records, and summary come from a consistent WAL snapshot.
func (s *Store) Pull(
	ctx context.Context,
	userID string,
	sinceSeq int64,
	limit int,
	now time.Time,
) (contracts.SyncPullResponse, error) {
	if sinceSeq < 0 {
		sinceSeq = 0
	}
	if limit <= 0 || limit > 5000 {
		limit = 5000
	}
	nowISO := auth.FormatISO(now)

	tx, err := s.reader.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return contracts.SyncPullResponse{}, fmt.Errorf("sync.Pull begin read-only tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	var userMaxSeq int64
	if err := tx.QueryRowContext(ctx, `SELECT sync_seq FROM users WHERE id = ?`, userID).Scan(&userMaxSeq); err != nil {
		return contracts.SyncPullResponse{}, fmt.Errorf("sync.Pull query user seq: %w", err)
	}

	var rows *sql.Rows
	if sinceSeq == 0 {
		rows, err = tx.QueryContext(ctx, `
			SELECT collection, server_seq, payload_json
			FROM user_sync_records
			WHERE user_id = ? AND server_seq > 0 AND deleted_at IS NULL
			ORDER BY server_seq ASC
			LIMIT ?
		`, userID, limit+1)
	} else {
		rows, err = tx.QueryContext(ctx, `
			SELECT collection, server_seq, payload_json
			FROM user_sync_records
			WHERE user_id = ? AND server_seq > ?
			ORDER BY server_seq ASC
			LIMIT ?
		`, userID, sinceSeq, limit+1)
	}
	if err != nil {
		return contracts.SyncPullResponse{}, fmt.Errorf("sync.Pull query records: %w", err)
	}

	var (
		payload    contracts.SyncPayload
		count      int
		lastRowSeq = sinceSeq
		hasMore    bool
	)
	for rows.Next() {
		var (
			col       string
			seq       int64
			payloadJS string
		)
		if err := rows.Scan(&col, &seq, &payloadJS); err != nil {
			_ = rows.Close()
			return contracts.SyncPullResponse{}, err
		}
		if count >= limit {
			hasMore = true
			break
		}
		count++
		lastRowSeq = seq
		appendRawToPayload(&payload, col, json.RawMessage(payloadJS))
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return contracts.SyncPullResponse{}, err
	}
	_ = rows.Close()

	returnedSeq := userMaxSeq
	if hasMore {
		returnedSeq = lastRowSeq
	} else if lastRowSeq > returnedSeq {
		returnedSeq = lastRowSeq
	}

	summary, err := readStudySummaryQuery(ctx, tx, userID, nowISO)
	if err != nil {
		return contracts.SyncPullResponse{}, err
	}

	return contracts.SyncPullResponse{
		ServerSeq: returnedSeq,
		HasMore:   hasMore,
		SyncedAt:  nowISO,
		Payload:   payload,
		Summary:   summary,
	}, nil
}

type rowQuerier interface {
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

// ReadStudySummary reads a user's pre-aggregated UserStudySummary from user_study_summaries.
func ReadStudySummary(ctx context.Context, db *sql.DB, userID, fallbackUpdatedISO string) (contracts.UserStudySummary, error) {
	return readStudySummaryQuery(ctx, db, userID, fallbackUpdatedISO)
}

func readStudySummaryQuery(ctx context.Context, q rowQuerier, userID, fallbackUpdatedISO string) (contracts.UserStudySummary, error) {
	var sum contracts.UserStudySummary
	err := q.QueryRowContext(ctx, `
		SELECT
			total_cards, new_cards, learning_cards, young_cards, mature_cards, mastered_cards,
			due_cards, leech_cards, retention_pct,
			mastery_unseen, mastery_learning, mastery_memorizing, mastery_fading_due, mastery_mastered,
			notebooks_count, notebook_items_count, kanji_sessions_count, kanji_avg_accuracy,
			jlpt_attempts_count, jlpt_best_score, streak_days, last_study_date_local,
			total_study_seconds, updated_at
		FROM user_study_summaries
		WHERE user_id = ?
	`, userID).Scan(
		&sum.TotalCards, &sum.NewCards, &sum.LearningCards, &sum.YoungCards, &sum.MatureCards, &sum.MasteredCards,
		&sum.DueCards, &sum.LeechCards, &sum.RetentionPct,
		&sum.MasteryCounts.Unseen, &sum.MasteryCounts.Learning, &sum.MasteryCounts.Memorizing,
		&sum.MasteryCounts.FadingDue, &sum.MasteryCounts.Mastered,
		&sum.NotebooksCount, &sum.NotebookItemsCount, &sum.KanjiSessionsCount, &sum.KanjiAvgAccuracy,
		&sum.JlptAttemptsCount, &sum.JlptBestScore, &sum.StreakDays, &sum.LastStudyDateLocal,
		&sum.TotalStudySeconds, &sum.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return contracts.UserStudySummary{UpdatedAt: fallbackUpdatedISO}, nil
	}
	if err != nil {
		return contracts.UserStudySummary{}, fmt.Errorf("sync.ReadStudySummary: %w", err)
	}
	return sum, nil
}

func upsertStudySummaryTx(
	ctx context.Context,
	tx *sql.Tx,
	userID string,
	sum contracts.UserStudySummary,
	activeGhostCount int,
) error {
	_, err := tx.ExecContext(ctx, `
		INSERT INTO user_study_summaries (
			user_id, total_cards, new_cards, learning_cards, young_cards, mature_cards, mastered_cards,
			due_cards, leech_cards, retention_pct,
			mastery_unseen, mastery_learning, mastery_memorizing, mastery_fading_due, mastery_mastered,
			active_ghost_count, notebooks_count, notebook_items_count,
			kanji_sessions_count, kanji_avg_accuracy, jlpt_attempts_count, jlpt_best_score,
			streak_days, last_study_date_local, total_study_seconds, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(user_id) DO UPDATE SET
			total_cards           = excluded.total_cards,
			new_cards             = excluded.new_cards,
			learning_cards        = excluded.learning_cards,
			young_cards           = excluded.young_cards,
			mature_cards          = excluded.mature_cards,
			mastered_cards        = excluded.mastered_cards,
			due_cards             = excluded.due_cards,
			leech_cards           = excluded.leech_cards,
			retention_pct         = excluded.retention_pct,
			mastery_unseen        = excluded.mastery_unseen,
			mastery_learning      = excluded.mastery_learning,
			mastery_memorizing    = excluded.mastery_memorizing,
			mastery_fading_due    = excluded.mastery_fading_due,
			mastery_mastered      = excluded.mastery_mastered,
			active_ghost_count    = excluded.active_ghost_count,
			notebooks_count       = excluded.notebooks_count,
			notebook_items_count  = excluded.notebook_items_count,
			kanji_sessions_count  = excluded.kanji_sessions_count,
			kanji_avg_accuracy    = excluded.kanji_avg_accuracy,
			jlpt_attempts_count   = excluded.jlpt_attempts_count,
			jlpt_best_score       = excluded.jlpt_best_score,
			streak_days           = excluded.streak_days,
			last_study_date_local = excluded.last_study_date_local,
			total_study_seconds   = excluded.total_study_seconds,
			updated_at            = excluded.updated_at
	`,
		userID, sum.TotalCards, sum.NewCards, sum.LearningCards, sum.YoungCards, sum.MatureCards, sum.MasteredCards,
		sum.DueCards, sum.LeechCards, sum.RetentionPct,
		sum.MasteryCounts.Unseen, sum.MasteryCounts.Learning, sum.MasteryCounts.Memorizing,
		sum.MasteryCounts.FadingDue, sum.MasteryCounts.Mastered,
		activeGhostCount, sum.NotebooksCount, sum.NotebookItemsCount,
		sum.KanjiSessionsCount, sum.KanjiAvgAccuracy, sum.JlptAttemptsCount, sum.JlptBestScore,
		sum.StreakDays, sum.LastStudyDateLocal, sum.TotalStudySeconds, sum.UpdatedAt,
	)
	if err != nil {
		return fmt.Errorf("sync.upsertStudySummaryTx: %w", err)
	}
	return nil
}

func loadUserRecordsTx(
	ctx context.Context,
	tx *sql.Tx,
	userID string,
	incomingByCol map[string][]map[string]any,
) (map[string]map[string]*storedRecord, map[string]map[string]*storedRecord, error) {
	byID := make(map[string]map[string]*storedRecord)
	byNat := make(map[string]map[string]*storedRecord)

	scanInto := func(rows *sql.Rows) error {
		defer rows.Close()
		for rows.Next() {
			var sr storedRecord
			if err := rows.Scan(&sr.Collection, &sr.RecordID, &sr.UpdatedAt, &sr.DeletedAt, &sr.Version, &sr.ServerSeq, &sr.RawJSON); err != nil {
				return err
			}
			var doc map[string]any
			if err := json.Unmarshal([]byte(sr.RawJSON), &doc); err != nil || doc == nil {
				doc = map[string]any{"id": sr.RecordID, "updatedAt": sr.UpdatedAt}
			}
			sr.Doc = doc
			recCopy := sr

			if byID[sr.Collection] == nil {
				byID[sr.Collection] = make(map[string]*storedRecord)
			}
			if byNat[sr.Collection] == nil {
				byNat[sr.Collection] = make(map[string]*storedRecord)
			}
			byID[sr.Collection][sr.RecordID] = &recCopy
			if nk := ExtractNaturalKey(sr.Collection, doc); nk != "" {
				byNat[sr.Collection][nk] = &recCopy
			}
		}
		return rows.Err()
	}

	// 1. Load all non-log summary collections deterministically ordered by server_seq ASC.
	rows, err := tx.QueryContext(ctx, `
		SELECT collection, record_id, updated_at, COALESCE(deleted_at, ''), client_version, server_seq, payload_json
		FROM user_sync_records
		WHERE user_id = ? AND collection NOT IN ('srsReviewLogs', 'readingProgress')
		ORDER BY server_seq ASC
	`, userID)
	if err != nil {
		return nil, nil, fmt.Errorf("sync.loadUserRecordsTx core: %w", err)
	}
	if err := scanInto(rows); err != nil {
		return nil, nil, err
	}

	// 2. For append-only srsReviewLogs, only load existing rows matching incoming record IDs.
	if incLogs := incomingByCol[ColSrsReviewLogs]; len(incLogs) > 0 {
		seen := make(map[string]struct{}, len(incLogs))
		logIDs := make([]string, 0, len(incLogs))
		for _, doc := range incLogs {
			if id, err := ExtractRecordID(ColSrsReviewLogs, doc); err == nil && id != "" {
				if _, ok := seen[id]; !ok {
					seen[id] = struct{}{}
					logIDs = append(logIDs, id)
				}
			}
		}
		const chunkSize = 400
		for start := 0; start < len(logIDs); start += chunkSize {
			end := min(start+chunkSize, len(logIDs))
			chunk := logIDs[start:end]
			placeholders := strings.Repeat("?,", len(chunk))
			placeholders = placeholders[:len(placeholders)-1]
			args := make([]any, 0, len(chunk)+1)
			args = append(args, userID)
			for _, id := range chunk {
				args = append(args, id)
			}
			logRows, err := tx.QueryContext(ctx, `
				SELECT collection, record_id, updated_at, COALESCE(deleted_at, ''), client_version, server_seq, payload_json
				FROM user_sync_records
				WHERE user_id = ? AND collection = 'srsReviewLogs' AND record_id IN (`+placeholders+`)
				ORDER BY server_seq ASC
			`, args...)
			if err != nil {
				return nil, nil, fmt.Errorf("sync.loadUserRecordsTx review logs: %w", err)
			}
			if err := scanInto(logRows); err != nil {
				return nil, nil, err
			}
		}
	}

	// 3. For readingProgress, only load when incoming changes touch readingProgress.
	if len(incomingByCol[ColReadingProgress]) > 0 {
		rpRows, err := tx.QueryContext(ctx, `
			SELECT collection, record_id, updated_at, COALESCE(deleted_at, ''), client_version, server_seq, payload_json
			FROM user_sync_records
			WHERE user_id = ? AND collection = 'readingProgress'
			ORDER BY server_seq ASC
		`, userID)
		if err != nil {
			return nil, nil, fmt.Errorf("sync.loadUserRecordsTx readingProgress: %w", err)
		}
		if err := scanInto(rpRows); err != nil {
			return nil, nil, err
		}
	}

	return byID, byNat, nil
}

func appendLazyRemoteChangesTx(
	ctx context.Context,
	tx *sql.Tx,
	userID string,
	sinceSeq int64,
	byColAndID map[string]map[string]*storedRecord,
	pushedCanonical map[string]bool,
	echoCanonical map[string]bool,
	remoteChanges *contracts.SyncPayload,
) error {
	var (
		rows *sql.Rows
		err  error
	)
	if sinceSeq == 0 {
		rows, err = tx.QueryContext(ctx, `
			SELECT collection, record_id, payload_json
			FROM user_sync_records
			WHERE user_id = ? AND collection IN ('srsReviewLogs', 'readingProgress')
			  AND server_seq > 0 AND deleted_at IS NULL
			ORDER BY server_seq ASC
		`, userID)
	} else {
		rows, err = tx.QueryContext(ctx, `
			SELECT collection, record_id, payload_json
			FROM user_sync_records
			WHERE user_id = ? AND collection IN ('srsReviewLogs', 'readingProgress')
			  AND server_seq > ?
			ORDER BY server_seq ASC
		`, userID, sinceSeq)
	}
	if err != nil {
		return fmt.Errorf("sync.appendLazyRemoteChangesTx: %w", err)
	}
	defer rows.Close()

	sent := make(map[string]bool)
	for rows.Next() {
		var col, recID, rawJSON string
		if err := rows.Scan(&col, &recID, &rawJSON); err != nil {
			return err
		}
		key := col + "|" + recID
		wasPushed := pushedCanonical[key]
		if !wasPushed || echoCanonical[key] {
			appendRawToPayload(remoteChanges, col, json.RawMessage(rawJSON))
			sent[key] = true
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}

	// Ensure any echoed readingProgress/srsReviewLogs record whose server_seq <= sinceSeq is still sent.
	for _, col := range []string{ColSrsReviewLogs, ColReadingProgress} {
		for recID, sr := range byColAndID[col] {
			key := col + "|" + recID
			if echoCanonical[key] && !sent[key] {
				appendRawToPayload(remoteChanges, col, json.RawMessage(sr.RawJSON))
				sent[key] = true
			}
		}
	}
	return nil
}

func parseIncomingPayload(p contracts.SyncPayload) (map[string][]map[string]any, error) {
	out := make(map[string][]map[string]any, len(OrderedCollections))
	decodeSlice := func(col string, list []json.RawMessage) error {
		if len(list) == 0 {
			return nil
		}
		docs := make([]map[string]any, 0, len(list))
		for _, raw := range list {
			trimmed := strings.TrimSpace(string(raw))
			if trimmed == "" || trimmed == "null" {
				continue
			}
			var doc map[string]any
			if err := json.Unmarshal(raw, &doc); err != nil || doc == nil {
				return fmt.Errorf("%w in %s", ErrInvalidSyncDocument, col)
			}
			docs = append(docs, doc)
		}
		out[col] = docs
		return nil
	}

	if err := decodeSlice(ColSrsCards, p.SrsCards); err != nil {
		return nil, err
	}
	if err := decodeSlice(ColNotebooks, p.Notebooks); err != nil {
		return nil, err
	}
	if err := decodeSlice(ColNotebookItems, p.NotebookItems); err != nil {
		return nil, err
	}
	if err := decodeSlice(ColKanjiCopyLogs, p.KanjiCopyLogs); err != nil {
		return nil, err
	}
	if err := decodeSlice(ColExamAttempts, p.ExamAttempts); err != nil {
		return nil, err
	}
	if err := decodeSlice(ColDailyStats, p.DailyStats); err != nil {
		return nil, err
	}
	if err := decodeSlice(ColSrsReviewLogs, p.SrsReviewLogs); err != nil {
		return nil, err
	}
	if err := decodeSlice(ColGhostReviews, p.GhostReviews); err != nil {
		return nil, err
	}
	if err := decodeSlice(ColErrorBank, p.ErrorBank); err != nil {
		return nil, err
	}
	if err := decodeSlice(ColReadingProgress, p.ReadingProgress); err != nil {
		return nil, err
	}

	if p.UIPrefs != nil {
		trimmed := strings.TrimSpace(string(*p.UIPrefs))
		if trimmed != "" && trimmed != "null" {
			var doc map[string]any
			if err := json.Unmarshal(*p.UIPrefs, &doc); err != nil || doc == nil {
				return nil, fmt.Errorf("%w in uiPrefs", ErrInvalidSyncDocument)
			}
			out[ColUIPrefs] = []map[string]any{doc}
		}
	}

	return out, nil
}

func remapForeignCardIDs(col string, doc map[string]any, remap map[string]string) {
	if len(remap) == 0 || doc == nil {
		return
	}
	switch col {
	case ColSrsReviewLogs, ColErrorBank:
		if cid := strField(doc, "cardId"); cid != "" {
			if mapped, ok := remap[cid]; ok {
				doc["cardId"] = mapped
			}
		}
	case ColGhostReviews:
		if pid := strField(doc, "parentCardId"); pid != "" {
			if mapped, ok := remap[pid]; ok {
				doc["parentCardId"] = mapped
			}
		}
	case ColKanjiCopyLogs:
		if lid := strField(doc, "linkedCardId"); lid != "" {
			if mapped, ok := remap[lid]; ok {
				doc["linkedCardId"] = mapped
			}
		}
	}
}

func appendRawToPayload(dst *contracts.SyncPayload, col string, raw json.RawMessage) {
	switch col {
	case ColSrsCards:
		dst.SrsCards = append(dst.SrsCards, raw)
	case ColNotebooks:
		dst.Notebooks = append(dst.Notebooks, raw)
	case ColNotebookItems:
		dst.NotebookItems = append(dst.NotebookItems, raw)
	case ColKanjiCopyLogs:
		dst.KanjiCopyLogs = append(dst.KanjiCopyLogs, raw)
	case ColExamAttempts:
		dst.ExamAttempts = append(dst.ExamAttempts, raw)
	case ColDailyStats:
		dst.DailyStats = append(dst.DailyStats, raw)
	case ColUIPrefs:
		cp := make(json.RawMessage, len(raw))
		copy(cp, raw)
		dst.UIPrefs = &cp
	case ColSrsReviewLogs:
		dst.SrsReviewLogs = append(dst.SrsReviewLogs, raw)
	case ColGhostReviews:
		dst.GhostReviews = append(dst.GhostReviews, raw)
	case ColErrorBank:
		dst.ErrorBank = append(dst.ErrorBank, raw)
	case ColReadingProgress:
		dst.ReadingProgress = append(dst.ReadingProgress, raw)
	}
}
