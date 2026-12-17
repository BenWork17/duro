// Package sync implements Duro's 2-way FSRS-aware CRDT/LWW cloud synchronization
// engine, 1-RTT Guest auto-merge, and atomic UserStudySummary aggregation.
package sync

import (
	"encoding/json"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/auth"
	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/BenWork17/duro/apps/api/internal/srs"
)

const (
	ColSrsCards        = "srsCards"
	ColNotebooks       = "notebooks"
	ColNotebookItems   = "notebookItems"
	ColKanjiCopyLogs   = "kanjiCopyLogs"
	ColExamAttempts    = "examAttempts"
	ColDailyStats      = "dailyStats"
	ColUIPrefs         = "uiPrefs"
	ColSrsReviewLogs   = "srsReviewLogs"
	ColGhostReviews    = "ghostReviews"
	ColErrorBank       = "errorBank"
	ColReadingProgress = "readingProgress"

	SystemDefaultFolderID = "folder-default-core"
)

// OrderedCollections processes notebooks and srsCards first so canonical card ID
// remapping can be applied to dependent logs/ghosts/copybooks in the same batch.
var OrderedCollections = []string{
	ColNotebooks,
	ColSrsCards,
	ColNotebookItems,
	ColKanjiCopyLogs,
	ColExamAttempts,
	ColDailyStats,
	ColUIPrefs,
	ColSrsReviewLogs,
	ColGhostReviews,
	ColErrorBank,
	ColReadingProgress,
}

var fsrsDSRFields = []string{
	"dueAt",
	"stability",
	"difficulty",
	"elapsedDays",
	"scheduledDays",
	"learningSteps",
	"reps",
	"lapses",
	"state",
	"lastReviewAt",
	"pendingFreezeOffsetMs",
	"lastModality",
}

// ExtractRecordID extracts or derives the canonical primary key for a sync document.
func ExtractRecordID(collection string, doc map[string]any) (string, error) {
	if collection == ColUIPrefs {
		return "default", nil
	}
	id := strings.TrimSpace(strField(doc, "id"))
	if id != "" {
		return id, nil
	}
	switch collection {
	case ColReadingProgress:
		if slug := strings.TrimSpace(strField(doc, "articleSlug")); slug != "" {
			id = "reading-" + slug
			doc["id"] = id
			return id, nil
		}
	case ColDailyStats:
		if d := strings.TrimSpace(strField(doc, "studyDateLocal")); d != "" {
			mode := strings.TrimSpace(strField(doc, "sessionMode"))
			if mode == "" || mode == "daily_15min" {
				id = "session-" + d
			} else {
				id = "session-" + d + "-" + mode
			}
			doc["id"] = id
			return id, nil
		}
	}
	return "", fmt.Errorf("missing record id in collection %s", collection)
}

// ExtractNaturalKey returns the natural uniqueness key matching Dexie v3 compound unique indexes
// (e.g. &[targetType+targetId], &articleSlug, studyDateLocal::sessionMode) so records created
// independently offline with different UUIDs merge cleanly without IndexedDB ConstraintError.
// Note: ColGhostReviews is intentionally excluded because multiple historical/resolved ghosts
// may share the same (targetType, targetId) with distinct UUIDs.
func ExtractNaturalKey(collection string, doc map[string]any) string {
	switch collection {
	case ColSrsCards, ColNotebookItems, ColErrorBank:
		tt := strings.TrimSpace(strField(doc, "targetType"))
		tid := strings.TrimSpace(strField(doc, "targetId"))
		if tt != "" && tid != "" {
			return tt + "::" + tid
		}
	case ColReadingProgress:
		if slug := strings.TrimSpace(strField(doc, "articleSlug")); slug != "" {
			return slug
		}
	case ColDailyStats:
		if d := strings.TrimSpace(strField(doc, "studyDateLocal")); d != "" {
			mode := strings.TrimSpace(strField(doc, "sessionMode"))
			if mode == "" {
				mode = "daily_15min"
			}
			return d + "::" + mode
		}
	case ColUIPrefs:
		return "default"
	}
	return ""
}

// MergeOutcome describes the result of merging an incoming document with an existing server document.
type MergeOutcome struct {
	Doc        map[string]any
	UpdatedAt  string
	DeletedAt  string // empty if active
	Version    int
	Changed    bool // server state changed and needs a new server_seq
	Conflict   bool // concurrent divergent edit resolved via CRDT/LWW
	EchoToPush bool // merged server result differs from incoming payload -> return in RemoteChanges
}

// MergeRecord performs deterministic FSRS-aware CRDT + Last-Write-Wins merging while
// preserving 100% of Dexie v3 JSON properties.
func MergeRecord(
	collection string,
	canonicalID string,
	existingDoc map[string]any,
	incomingDoc map[string]any,
	isConcurrent bool,
	isGuestMerge bool,
	userID string,
	syncedAtISO string,
) MergeOutcome {
	// Brand-new record on server
	if existingDoc == nil {
		merged := cloneMap(incomingDoc)
		idRewritten := strField(merged, "id") != canonicalID
		merged["id"] = canonicalID
		normalizeStandaloneFields(collection, merged)
		stampServerMetadata(collection, merged, userID, syncedAtISO)
		return MergeOutcome{
			Doc:        merged,
			UpdatedAt:  strField(merged, "updatedAt"),
			DeletedAt:  strField(merged, "deletedAt"),
			Version:    max(1, intField(merged, "version")),
			Changed:    true,
			Conflict:   false,
			EchoToPush: idRewritten,
		}
	}

	// Immutable append-only event log: keep existing without bumping server_seq.
	if collection == ColSrsReviewLogs {
		kept := cloneMap(existingDoc)
		stampServerMetadata(collection, kept, userID, strField(kept, "syncedAt"))
		return MergeOutcome{
			Doc:        kept,
			UpdatedAt:  nonEmptyISO(strField(kept, "reviewedAt"), strField(kept, "updatedAt"), syncedAtISO),
			DeletedAt:  "",
			Version:    1,
			Changed:    false,
			Conflict:   false,
			EchoToPush: false,
		}
	}

	existUpdated := effectiveUpdatedAt(existingDoc, syncedAtISO)
	incUpdated := effectiveUpdatedAt(incomingDoc, syncedAtISO)
	incNewer := compareISO(incUpdated, existUpdated) > 0 ||
		(compareISO(incUpdated, existUpdated) == 0 && intField(incomingDoc, "version") >= intField(existingDoc, "version"))

	// Resolve tombstone soft-deletion (deletedAt vs latest active mutation/review).
	deletedAt := resolveTombstone(collection, canonicalID, existingDoc, incomingDoc)
	existDel := strField(existingDoc, "deletedAt")

	// Resurrecting a previously deleted tombstone with a strictly newer incoming active record:
	// start cleanly from incomingDoc so stale DSR/tags/folders/mnemonics from the tombstone do not leak.
	if existDel != "" && deletedAt == "" {
		merged := cloneMap(incomingDoc)
		merged["id"] = canonicalID
		merged["deletedAt"] = nil
		if collection != ColSrsReviewLogs && collection != ColUIPrefs {
			merged["activeNum"] = 1
		}
		normalizeStandaloneFields(collection, merged)
		bestUpdated := maxISO(incUpdated, syncedAtISO)
		if bestUpdated == "" {
			bestUpdated = syncedAtISO
		}
		merged["updatedAt"] = bestUpdated
		merged["version"] = max(1, max(intField(existingDoc, "version")+1, intField(incomingDoc, "version")))
		stampServerMetadata(collection, merged, userID, syncedAtISO)
		echo := !mapsSemanticallyEqual(incomingDoc, merged)
		return MergeOutcome{
			Doc:        merged,
			UpdatedAt:  bestUpdated,
			DeletedAt:  "",
			Version:    intField(merged, "version"),
			Changed:    true,
			Conflict:   false,
			EchoToPush: echo,
		}
	}

	var merged map[string]any
	if incNewer {
		merged = overlayMaps(existingDoc, incomingDoc)
	} else {
		merged = overlayMaps(incomingDoc, existingDoc)
	}
	merged["id"] = canonicalID

	unionSets := isConcurrent || isGuestMerge

	switch collection {
	case ColSrsCards:
		mergeSrsCardFields(merged, existingDoc, incomingDoc, incNewer, unionSets)
	case ColNotebooks:
		if unionSets {
			merged["tags"] = unionStringSlices(stringSliceField(existingDoc, "tags"), stringSliceField(incomingDoc, "tags"))
		} else if incNewer {
			merged["tags"] = nonNilStringSlice(stringSliceField(incomingDoc, "tags"))
		} else {
			merged["tags"] = nonNilStringSlice(stringSliceField(existingDoc, "tags"))
		}
		if pid := strField(merged, "parentFolderId"); pid == "" {
			merged["parentFolderId"] = nil
			merged["parentFolderKey"] = ""
		} else {
			merged["parentFolderKey"] = pid
		}
	case ColKanjiCopyLogs:
		mergeKanjiCopyLogFields(merged, existingDoc, incomingDoc)
	case ColExamAttempts:
		mergeExamAttemptFields(merged, existingDoc, incomingDoc, incNewer)
	case ColDailyStats:
		mergeDailyStatFields(merged, existingDoc, incomingDoc)
	case ColErrorBank:
		merged["occurrenceCount"] = max(intField(existingDoc, "occurrenceCount"), intField(incomingDoc, "occurrenceCount"))
		merged["sourceHistory"] = unionStringSlices(stringSliceField(existingDoc, "sourceHistory"), stringSliceField(incomingDoc, "sourceHistory"))
		// Use LWW winner (merged) for isLeech so cured leeches stay cured instead of monotonic OR.
		if boolField(merged, "isLeech") {
			merged["isLeech"] = true
			merged["leechNum"] = 1
		} else {
			merged["isLeech"] = false
			merged["leechNum"] = 0
		}
	case ColReadingProgress:
		if boolField(merged, "isBookmarked") || intField(merged, "isBookmarked") == 1 {
			merged["isBookmarked"] = 1
		} else {
			merged["isBookmarked"] = 0
		}
	}

	if deletedAt != "" {
		merged["deletedAt"] = deletedAt
		merged["activeNum"] = 0
	} else {
		merged["deletedAt"] = nil
		if collection != ColSrsReviewLogs && collection != ColUIPrefs {
			merged["activeNum"] = 1
		}
	}

	bestUpdated := maxISO(existUpdated, incUpdated, deletedAt)
	if bestUpdated == "" {
		bestUpdated = syncedAtISO
	}
	merged["updatedAt"] = bestUpdated
	merged["version"] = max(1, max(intField(existingDoc, "version"), intField(incomingDoc, "version")))
	stampServerMetadata(collection, merged, userID, syncedAtISO)

	changed := !mapsSemanticallyEqual(existingDoc, merged)
	echo := !mapsSemanticallyEqual(incomingDoc, merged)
	conflict := isConcurrent && changed && echo

	return MergeOutcome{
		Doc:        merged,
		UpdatedAt:  bestUpdated,
		DeletedAt:  deletedAt,
		Version:    intField(merged, "version"),
		Changed:    changed,
		Conflict:   conflict,
		EchoToPush: echo,
	}
}

func normalizeStandaloneFields(collection string, doc map[string]any) {
	switch collection {
	case ColSrsCards:
		folders := nonNilStringSlice(stringSliceField(doc, "folderIds"))
		if len(folders) == 0 {
			folders = []string{SystemDefaultFolderID}
		}
		doc["folderIds"] = folders
		if boolField(doc, "isLeech") {
			doc["leechNum"] = 1
		} else {
			doc["leechNum"] = 0
		}
		if boolField(doc, "isSuspended") {
			doc["suspendedNum"] = 1
		} else {
			doc["suspendedNum"] = 0
		}
	case ColNotebooks:
		if pid := strField(doc, "parentFolderId"); pid == "" {
			doc["parentFolderId"] = nil
			doc["parentFolderKey"] = ""
		} else {
			doc["parentFolderKey"] = pid
		}
	case ColErrorBank:
		if boolField(doc, "isLeech") {
			doc["isLeech"] = true
			doc["leechNum"] = 1
		} else {
			doc["isLeech"] = false
			doc["leechNum"] = 0
		}
	case ColReadingProgress:
		if boolField(doc, "isBookmarked") || intField(doc, "isBookmarked") == 1 {
			doc["isBookmarked"] = 1
		} else {
			doc["isBookmarked"] = 0
		}
	}
}

func resolveTombstone(collection, canonicalID string, existingDoc, incomingDoc map[string]any) string {
	if collection == ColNotebooks && (canonicalID == SystemDefaultFolderID || boolField(existingDoc, "isSystemDefault") || boolField(incomingDoc, "isSystemDefault")) {
		return ""
	}
	if collection == ColUIPrefs || collection == ColSrsReviewLogs {
		return ""
	}

	existDel := strField(existingDoc, "deletedAt")
	incDel := strField(incomingDoc, "deletedAt")
	if existDel == "" && incDel == "" {
		return ""
	}

	existActiveTS := maxISO(strField(existingDoc, "updatedAt"), strField(existingDoc, "lastReviewAt"))
	incActiveTS := maxISO(strField(incomingDoc, "updatedAt"), strField(incomingDoc, "lastReviewAt"))

	if existDel != "" && incDel != "" {
		return maxISO(existDel, incDel)
	}
	if incDel != "" {
		// Incoming deletion wins if it is at least as recent as server's active state.
		if compareISO(incDel, existActiveTS) >= 0 {
			return incDel
		}
		return ""
	}
	// Existing tombstone on server: only resurrect if incoming active edit/review is strictly newer than deletedAt!
	if compareISO(incActiveTS, existDel) > 0 {
		return ""
	}
	return existDel
}

func mergeSrsCardFields(merged, existingDoc, incomingDoc map[string]any, incMetaNewer, unionSets bool) {
	existReps := intField(existingDoc, "reps")
	incReps := intField(incomingDoc, "reps")
	existLastRev := strField(existingDoc, "lastReviewAt")
	incLastRev := strField(incomingDoc, "lastReviewAt")
	existReviewed := existReps > 0 && existLastRev != ""
	incReviewed := incReps > 0 && incLastRev != ""

	incWinsDSR := false
	switch {
	case incReviewed && !existReviewed:
		incWinsDSR = true
	case !incReviewed && existReviewed:
		incWinsDSR = false
	case !incReviewed && !existReviewed:
		incWinsDSR = incMetaNewer
	default:
		cmpRev := compareISO(incLastRev, existLastRev)
		if cmpRev > 0 {
			incWinsDSR = true
		} else if cmpRev < 0 {
			incWinsDSR = false
		} else {
			cmpUpd := compareISO(strField(incomingDoc, "updatedAt"), strField(existingDoc, "updatedAt"))
			if cmpUpd > 0 {
				incWinsDSR = true
			} else if cmpUpd < 0 {
				incWinsDSR = false
			} else if incReps != existReps {
				incWinsDSR = incReps > existReps
			} else {
				incWinsDSR = floatField(incomingDoc, "stability") >= floatField(existingDoc, "stability")
			}
		}
	}

	dsrSource := existingDoc
	if incWinsDSR {
		dsrSource = incomingDoc
	}
	for _, k := range fsrsDSRFields {
		if val, exists := dsrSource[k]; exists {
			merged[k] = deepCopyValue(val)
		}
	}

	if unionSets {
		folders := unionStringSlices(stringSliceField(existingDoc, "folderIds"), stringSliceField(incomingDoc, "folderIds"))
		if len(folders) == 0 {
			folders = []string{SystemDefaultFolderID}
		}
		merged["folderIds"] = folders
		merged["tags"] = unionStringSlices(stringSliceField(existingDoc, "tags"), stringSliceField(incomingDoc, "tags"))
		merged["confusedWithIds"] = unionStringSlices(stringSliceField(existingDoc, "confusedWithIds"), stringSliceField(incomingDoc, "confusedWithIds"))

		// Preserve non-empty personalMnemonicVi only during concurrent edits or guest merges.
		if strField(merged, "personalMnemonicVi") == "" {
			if mnem := strField(existingDoc, "personalMnemonicVi"); mnem != "" {
				merged["personalMnemonicVi"] = mnem
			} else if mnem := strField(incomingDoc, "personalMnemonicVi"); mnem != "" {
				merged["personalMnemonicVi"] = mnem
			}
		}
	} else {
		// Sequential update: respect intentional removal of folders, tags, confusedWithIds, or mnemonic.
		winner := existingDoc
		if incMetaNewer {
			winner = incomingDoc
		}
		folders := nonNilStringSlice(stringSliceField(winner, "folderIds"))
		if len(folders) == 0 {
			folders = []string{SystemDefaultFolderID}
		}
		merged["folderIds"] = folders
		if _, hasTags := winner["tags"]; hasTags {
			merged["tags"] = nonNilStringSlice(stringSliceField(winner, "tags"))
		}
		if _, hasConfused := winner["confusedWithIds"]; hasConfused {
			merged["confusedWithIds"] = nonNilStringSlice(stringSliceField(winner, "confusedWithIds"))
		}
		if val, hasMnem := winner["personalMnemonicVi"]; hasMnem {
			merged["personalMnemonicVi"] = deepCopyValue(val)
		}
	}

	merged["kanjiWriteMasteryScore"] = math.Max(floatField(existingDoc, "kanjiWriteMasteryScore"), floatField(incomingDoc, "kanjiWriteMasteryScore"))
	merged["aiUsageVerifiedCount"] = max(intField(existingDoc, "aiUsageVerifiedCount"), intField(incomingDoc, "aiUsageVerifiedCount"))
	merged["totalWrongCount"] = max(intField(existingDoc, "totalWrongCount"), intField(incomingDoc, "totalWrongCount"))
	merged["leechResolvedCount"] = max(intField(existingDoc, "leechResolvedCount"), intField(incomingDoc, "leechResolvedCount"))

	if boolField(merged, "isLeech") {
		merged["leechNum"] = 1
	} else {
		merged["leechNum"] = 0
	}
	if boolField(merged, "isSuspended") {
		merged["suspendedNum"] = 1
	} else {
		merged["suspendedNum"] = 0
	}
}

func mergeKanjiCopyLogFields(merged, existingDoc, incomingDoc map[string]any) {
	existDone := strField(existingDoc, "status") == "completed"
	incDone := strField(incomingDoc, "status") == "completed"
	if existDone || incDone {
		merged["status"] = "completed"
	}
	merged["completedCells"] = max(intField(existingDoc, "completedCells"), intField(incomingDoc, "completedCells"))
	merged["totalCells"] = max(intField(existingDoc, "totalCells"), intField(incomingDoc, "totalCells"))
	merged["stage3AvgAccuracy"] = math.Max(floatField(existingDoc, "stage3AvgAccuracy"), floatField(incomingDoc, "stage3AvgAccuracy"))
}

func mergeExamAttemptFields(merged, existingDoc, incomingDoc map[string]any, incNewer bool) {
	existDone := strField(existingDoc, "status") == "completed"
	incDone := strField(incomingDoc, "status") == "completed"

	switch {
	case existDone && !incDone:
		for k, v := range existingDoc {
			merged[k] = deepCopyValue(v)
		}
		return
	case incDone && !existDone:
		for k, v := range incomingDoc {
			merged[k] = deepCopyValue(v)
		}
		return
	case !existDone && !incDone:
		// Both in_progress: merge answersMap keys
		ans := make(map[string]any)
		older, newer := existingDoc, incomingDoc
		if !incNewer {
			older, newer = incomingDoc, existingDoc
		}
		if m, ok := older["answersMap"].(map[string]any); ok {
			for k, v := range m {
				ans[k] = deepCopyValue(v)
			}
		}
		if m, ok := newer["answersMap"].(map[string]any); ok {
			for k, v := range m {
				ans[k] = deepCopyValue(v)
			}
		}
		merged["answersMap"] = ans
	}
}

func mergeDailyStatFields(merged, existingDoc, incomingDoc map[string]any) {
	merged["completedCount"] = max(intField(existingDoc, "completedCount"), intField(incomingDoc, "completedCount"))
	merged["correctCount"] = max(intField(existingDoc, "correctCount"), intField(incomingDoc, "correctCount"))
	merged["targetCount"] = max(intField(existingDoc, "targetCount"), intField(incomingDoc, "targetCount"))
	merged["durationSeconds"] = max(intField(existingDoc, "durationSeconds"), intField(incomingDoc, "durationSeconds"))
}

func stampServerMetadata(collection string, doc map[string]any, userID, syncedAtISO string) {
	doc["userId"] = userID
	if syncedAtISO != "" {
		doc["syncedAt"] = syncedAtISO
	}
	doc["syncPending"] = 0
	if strField(doc, "updatedAt") == "" {
		if rev := strField(doc, "reviewedAt"); rev != "" {
			doc["updatedAt"] = rev
		} else {
			doc["updatedAt"] = syncedAtISO
		}
	}
	if strField(doc, "createdAt") == "" && collection != ColSrsReviewLogs {
		doc["createdAt"] = strField(doc, "updatedAt")
	}
	if _, hasVer := doc["version"]; !hasVer && collection != ColSrsReviewLogs {
		doc["version"] = 1
	}
}

const (
	maxFreezeOffsetMs      = 365.0 * 86_400_000.0 // 365 days in ms; prevents int64/Duration overflow
	defaultMaxVacationDays = 30.0
)

func clampFreezeMs(raw float64) float64 {
	if math.IsNaN(raw) || math.IsInf(raw, 0) || raw <= 0 {
		return 0
	}
	if raw > maxFreezeOffsetMs {
		return maxFreezeOffsetMs
	}
	return raw
}

// ComputeStudySummary aggregates FSRS 5-color MasteryVisualCounts, Retrievability retention %,
// notebooks, kanji copybook accuracy, JLPT best score, and streak days across a user's active records.
func ComputeStudySummary(recordsByCol map[string][]map[string]any, now time.Time) (contracts.UserStudySummary, int) {
	nowUTC := now.UTC()
	nowISO := auth.FormatISO(nowUTC)
	summary := contracts.UserStudySummary{
		UpdatedAt: nowISO,
	}

	// 1. Active Ghosts lookup (for fading_due visual state & activeGhostCount)
	ghostCardIDs := make(map[string]bool)
	ghostTargetKeys := make(map[string]bool)
	activeGhostCount := 0
	for _, g := range recordsByCol[ColGhostReviews] {
		if isDeletedDoc(g) {
			continue
		}
		if strField(g, "status") == "active" {
			activeGhostCount++
			if pid := strField(g, "parentCardId"); pid != "" {
				ghostCardIDs[pid] = true
			}
			tt := strings.TrimSpace(strField(g, "targetType"))
			tid := strings.TrimSpace(strField(g, "targetId"))
			if tt != "" && tid != "" {
				ghostTargetKeys[tt+"::"+tid] = true
			}
		}
	}

	// 2. Active Vacation Freeze offset from uiPrefs (if active)
	var freezeOffsetMs float64
	var prefsStreak int
	var prefsLastDate string
	for _, pref := range recordsByCol[ColUIPrefs] {
		prefsStreak = max(prefsStreak, intField(pref, "streakDays"))
		if ld := strings.TrimSpace(strField(pref, "lastStudyDateLocal")); ld > prefsLastDate {
			prefsLastDate = ld
		}
		if vf, ok := pref["vacationFreeze"].(map[string]any); ok {
			if boolField(vf, "isActive") {
				stored := clampFreezeMs(floatField(vf, "freezeOffsetMs"))
				maxDays := floatField(vf, "maxAllowedDays")
				if math.IsNaN(maxDays) || math.IsInf(maxDays, 0) || maxDays <= 0 {
					maxDays = defaultMaxVacationDays
				}
				maxAllowedMs := clampFreezeMs(maxDays * 86_400_000.0)
				computed := stored
				if startedAt := strField(vf, "startedAt"); startedAt != "" {
					if startT, ok := auth.ParseISO(startedAt); ok {
						elapsed := float64(nowUTC.Sub(startT).Milliseconds())
						if elapsed > computed {
							computed = elapsed
						}
					}
				}
				computed = clampFreezeMs(computed)
				if maxAllowedMs > 0 && computed > maxAllowedMs {
					computed = maxAllowedMs
				}
				if computed > freezeOffsetMs {
					freezeOffsetMs = computed
				}
			}
		}
	}

	// 3. FSRS v5 Cards & 5-Color Visual Mastery Distribution
	var retrievabilitySum float64
	var learnedCardsCount int
	leechKeys := make(map[string]bool)

	for _, c := range recordsByCol[ColSrsCards] {
		if isDeletedDoc(c) {
			continue
		}
		summary.TotalCards++

		state := intField(c, "state")
		reps := intField(c, "reps")
		stability := floatField(c, "stability")
		if math.IsNaN(stability) || math.IsInf(stability, 0) {
			stability = 0
		}
		dueAt := strField(c, "dueAt")
		lastReviewAt := strField(c, "lastReviewAt")
		isSuspended := boolField(c, "isSuspended") || intField(c, "suspendedNum") == 1
		isLeech := boolField(c, "isLeech") || intField(c, "leechNum") == 1
		pendingFreeze := clampFreezeMs(floatField(c, "pendingFreezeOffsetMs"))

		if isLeech {
			nk := ExtractNaturalKey(ColSrsCards, c)
			if nk == "" {
				nk = strField(c, "id")
			}
			leechKeys[nk] = true
		}

		// FSRS numeric bucket counts
		switch {
		case state == 0 || reps == 0:
			summary.NewCards++
		case state == 1 || state == 3:
			summary.LearningCards++
		case stability < 7:
			summary.YoungCards++
		case stability < 21:
			summary.MatureCards++
		default:
			summary.MasteredCards++
		}

		isDue := false
		if dueTime, ok := auth.ParseISO(dueAt); ok && state != 0 && reps > 0 {
			effectiveDue := dueTime.Add(time.Duration(int64(freezeOffsetMs)) * time.Millisecond)
			if !effectiveDue.After(nowUTC) {
				isDue = true
				if !isSuspended {
					summary.DueCards++
				}
			}
		}

		// Retrievability R(t, S) matching fsrs-scheduler.ts:computeRetrievability
		var rVal float64
		if state == 0 || reps == 0 || stability <= 0 || lastReviewAt == "" {
			if reps == 0 {
				rVal = 0
			} else {
				rVal = 1.0
			}
		} else if lastTime, ok := auth.ParseISO(lastReviewAt); ok {
			elapsedMs := float64(nowUTC.Sub(lastTime).Milliseconds()) - clampFreezeMs(freezeOffsetMs+pendingFreeze)
			if elapsedMs <= 0 {
				rVal = 1.0
			} else {
				rVal = srs.Retrievability(elapsedMs/86_400_000.0, stability)
			}
		} else {
			rVal = 1.0
		}

		if state != 0 && reps > 0 && !isSuspended {
			learnedCardsCount++
			retrievabilitySum += rVal
		}

		// 5-Color MasteryVisualState matching fsrs-scheduler.ts:174-195
		// Suspended cards are consistently excluded from FadingDue.
		hasGhost := ghostCardIDs[strField(c, "id")] || ghostTargetKeys[ExtractNaturalKey(ColSrsCards, c)]
		switch {
		case state == 0 || reps == 0:
			summary.MasteryCounts.Unseen++
		case !isSuspended && (hasGhost || isDue || rVal < 0.88):
			summary.MasteryCounts.FadingDue++
		case state == 1 || state == 3 || stability < 3:
			summary.MasteryCounts.Learning++
		case stability >= 21:
			summary.MasteryCounts.Mastered++
		default:
			summary.MasteryCounts.Memorizing++
		}
	}

	for _, eb := range recordsByCol[ColErrorBank] {
		if isDeletedDoc(eb) {
			continue
		}
		if boolField(eb, "isLeech") || intField(eb, "leechNum") == 1 {
			nk := ExtractNaturalKey(ColErrorBank, eb)
			if nk == "" {
				nk = strField(eb, "id")
			}
			leechKeys[nk] = true
		}
	}
	summary.LeechCards = len(leechKeys)

	if learnedCardsCount > 0 {
		summary.RetentionPct = int(math.Round((retrievabilitySum / float64(learnedCardsCount)) * 100.0))
	}

	// 4. Notebooks & Personal Notes
	for _, nb := range recordsByCol[ColNotebooks] {
		if !isDeletedDoc(nb) {
			summary.NotebooksCount++
		}
	}
	for _, item := range recordsByCol[ColNotebookItems] {
		if !isDeletedDoc(item) {
			summary.NotebookItemsCount++
		}
	}

	// 5. Kanji Copybook Sessions
	var accSum float64
	var accCount int
	for _, kl := range recordsByCol[ColKanjiCopyLogs] {
		if isDeletedDoc(kl) {
			continue
		}
		summary.KanjiSessionsCount++
		acc := floatField(kl, "stage3AvgAccuracy")
		if acc > 0 && !math.IsNaN(acc) && !math.IsInf(acc, 0) {
			accSum += acc
			accCount++
		}
	}
	if accCount > 0 {
		summary.KanjiAvgAccuracy = math.Round((accSum/float64(accCount))*10) / 10
	}

	// 6. JLPT Mock Exam Attempts
	for _, ex := range recordsByCol[ColExamAttempts] {
		if isDeletedDoc(ex) {
			continue
		}
		summary.JlptAttemptsCount++
		if score := intField(ex, "totalScore"); score > summary.JlptBestScore {
			summary.JlptBestScore = score
		}
	}

	// 7. Daily Study Sessions & Consecutive Streak Days
	activeDatesMap := make(map[string]bool)
	for _, ds := range recordsByCol[ColDailyStats] {
		if isDeletedDoc(ds) {
			continue
		}
		summary.TotalStudySeconds += max(0, intField(ds, "durationSeconds"))
		d := strings.TrimSpace(strField(ds, "studyDateLocal"))
		if d != "" && intField(ds, "completedCount") > 0 {
			activeDatesMap[d] = true
			if d > summary.LastStudyDateLocal {
				summary.LastStudyDateLocal = d
			}
		}
	}
	if prefsLastDate > summary.LastStudyDateLocal {
		summary.LastStudyDateLocal = prefsLastDate
	}

	streakFromDaily := computeConsecutiveStreak(activeDatesMap, nowUTC)
	if prefsStreak > 0 && !isDateWithinStreakWindow(prefsLastDate, nowUTC) {
		prefsStreak = 0
	}
	summary.StreakDays = max(streakFromDaily, prefsStreak)

	return summary, activeGhostCount
}

// isDateWithinStreakWindow validates YYYY-MM-DD against [todayUTC-1d, todayUTC+1d]
// (accounting for UTC-12..UTC+14 client time zones while resetting stale streaks to 0).
func isDateWithinStreakWindow(dateStr string, now time.Time) bool {
	if strings.TrimSpace(dateStr) == "" {
		return false
	}
	d, err := time.Parse("2006-01-02", strings.TrimSpace(dateStr))
	if err != nil {
		return false
	}
	todayUTC := time.Date(now.UTC().Year(), now.UTC().Month(), now.UTC().Day(), 0, 0, 0, 0, time.UTC)
	minAllowed := todayUTC.AddDate(0, 0, -1)
	maxAllowed := todayUTC.AddDate(0, 0, 1)
	return !d.Before(minAllowed) && !d.After(maxAllowed)
}

func computeConsecutiveStreak(activeDates map[string]bool, now time.Time) int {
	if len(activeDates) == 0 {
		return 0
	}
	dates := make([]string, 0, len(activeDates))
	for d := range activeDates {
		dates = append(dates, d)
	}
	sort.Strings(dates)

	latestStr := dates[len(dates)-1]
	latestDate, err := time.Parse("2006-01-02", latestStr)
	if err != nil {
		return 0
	}
	if !isDateWithinStreakWindow(latestStr, now) {
		return 0
	}

	streak := 1
	cursor := latestDate
	for {
		prev := cursor.AddDate(0, 0, -1).Format("2006-01-02")
		if activeDates[prev] {
			streak++
			cursor = cursor.AddDate(0, 0, -1)
		} else {
			break
		}
	}
	return streak
}

func isDeletedDoc(doc map[string]any) bool {
	if doc == nil {
		return true
	}
	if strField(doc, "deletedAt") != "" {
		return true
	}
	if raw, exists := doc["activeNum"]; exists {
		if intVal(raw) == 0 {
			return true
		}
	}
	return false
}

func effectiveUpdatedAt(doc map[string]any, fallback string) string {
	return nonEmptyISO(
		strField(doc, "updatedAt"),
		strField(doc, "lastReviewAt"),
		strField(doc, "reviewedAt"),
		strField(doc, "createdAt"),
		fallback,
	)
}

func nonEmptyISO(candidates ...string) string {
	for _, c := range candidates {
		if trimmed := strings.TrimSpace(c); trimmed != "" {
			return trimmed
		}
	}
	return ""
}

func maxISO(candidates ...string) string {
	best := ""
	for _, c := range candidates {
		trimmed := strings.TrimSpace(c)
		if trimmed == "" {
			continue
		}
		if best == "" || compareISO(trimmed, best) > 0 {
			best = trimmed
		}
	}
	return best
}

func compareISO(a, b string) int {
	a = strings.TrimSpace(a)
	b = strings.TrimSpace(b)
	if a == b {
		return 0
	}
	if a == "" {
		return -1
	}
	if b == "" {
		return 1
	}
	ta, oka := auth.ParseISO(a)
	tb, okb := auth.ParseISO(b)
	if oka && okb {
		if ta.Before(tb) {
			return -1
		}
		if ta.After(tb) {
			return 1
		}
		return 0
	}
	return strings.Compare(a, b)
}

func deepCopyValue(v any) any {
	switch val := v.(type) {
	case map[string]any:
		if val == nil {
			return nil
		}
		out := make(map[string]any, len(val))
		for k, item := range val {
			out[k] = deepCopyValue(item)
		}
		return out
	case []any:
		if val == nil {
			return nil
		}
		out := make([]any, len(val))
		for i, item := range val {
			out[i] = deepCopyValue(item)
		}
		return out
	case []string:
		if val == nil {
			return nil
		}
		out := make([]string, len(val))
		copy(out, val)
		return out
	default:
		return v
	}
}

func cloneMap(src map[string]any) map[string]any {
	if src == nil {
		return make(map[string]any)
	}
	out := make(map[string]any, len(src))
	for k, v := range src {
		out[k] = deepCopyValue(v)
	}
	return out
}

func overlayMaps(base, top map[string]any) map[string]any {
	out := cloneMap(base)
	for k, v := range top {
		out[k] = deepCopyValue(v)
	}
	return out
}

func isEphemeralSyncKey(k string) bool {
	return k == "syncedAt" || k == "syncPending"
}

func mapsSemanticallyEqual(a, b map[string]any) bool {
	countNonEphemeral := func(m map[string]any) int {
		n := 0
		for k := range m {
			if !isEphemeralSyncKey(k) {
				n++
			}
		}
		return n
	}
	if countNonEphemeral(a) != countNonEphemeral(b) {
		return false
	}
	for k, va := range a {
		if isEphemeralSyncKey(k) {
			continue
		}
		vb, ok := b[k]
		if !ok {
			return false
		}
		if !deepEqualValue(va, vb) {
			return false
		}
	}
	return true
}

func isNilJSONValue(v any) bool {
	if v == nil {
		return true
	}
	switch x := v.(type) {
	case map[string]any:
		return x == nil
	case []any:
		return x == nil
	case []string:
		return x == nil
	}
	return false
}

func toNumber(v any) (float64, bool) {
	switch n := v.(type) {
	case float64:
		return n, true
	case float32:
		return float64(n), true
	case int:
		return float64(n), true
	case int64:
		return float64(n), true
	case int32:
		return float64(n), true
	case uint:
		return float64(n), true
	case uint64:
		return float64(n), true
	case json.Number:
		f, err := n.Float64()
		return f, err == nil
	}
	return 0, false
}

func deepEqualValue(a, b any) bool {
	if isNilJSONValue(a) || isNilJSONValue(b) {
		return isNilJSONValue(a) && isNilJSONValue(b)
	}
	if fa, oka := toNumber(a); oka {
		fb, okb := toNumber(b)
		if !okb {
			return false
		}
		if math.IsNaN(fa) && math.IsNaN(fb) {
			return true
		}
		return fa == fb
	}
	switch va := a.(type) {
	case string:
		vb, ok := b.(string)
		return ok && va == vb
	case bool:
		vb, ok := b.(bool)
		return ok && va == vb
	case map[string]any:
		vb, ok := b.(map[string]any)
		if !ok || len(va) != len(vb) {
			return false
		}
		for k, elemA := range va {
			elemB, exists := vb[k]
			if !exists || !deepEqualValue(elemA, elemB) {
				return false
			}
		}
		return true
	case []any:
		switch vb := b.(type) {
		case []any:
			if len(va) != len(vb) {
				return false
			}
			for i := range va {
				if !deepEqualValue(va[i], vb[i]) {
					return false
				}
			}
			return true
		case []string:
			if len(va) != len(vb) {
				return false
			}
			for i := range va {
				s, ok := va[i].(string)
				if !ok || s != vb[i] {
					return false
				}
			}
			return true
		default:
			return false
		}
	case []string:
		switch vb := b.(type) {
		case []string:
			if len(va) != len(vb) {
				return false
			}
			for i := range va {
				if va[i] != vb[i] {
					return false
				}
			}
			return true
		case []any:
			if len(va) != len(vb) {
				return false
			}
			for i := range va {
				s, ok := vb[i].(string)
				if !ok || va[i] != s {
					return false
				}
			}
			return true
		default:
			return false
		}
	default:
		return a == b
	}
}

func strField(doc map[string]any, key string) string {
	if doc == nil {
		return ""
	}
	v, ok := doc[key]
	if !ok || v == nil {
		return ""
	}
	if s, ok := v.(string); ok {
		return s
	}
	return fmt.Sprintf("%v", v)
}

func intField(doc map[string]any, key string) int {
	if doc == nil {
		return 0
	}
	return intVal(doc[key])
}

func intVal(v any) int {
	switch n := v.(type) {
	case int:
		return n
	case int64:
		return int(n)
	case float64:
		return int(n)
	case json.Number:
		if i, err := n.Int64(); err == nil {
			return int(i)
		}
		if f, err := n.Float64(); err == nil {
			return int(f)
		}
	case bool:
		if n {
			return 1
		}
	}
	return 0
}

func floatField(doc map[string]any, key string) float64 {
	if doc == nil {
		return 0
	}
	switch n := doc[key].(type) {
	case float64:
		return n
	case int:
		return float64(n)
	case int64:
		return float64(n)
	case json.Number:
		if f, err := n.Float64(); err == nil {
			return f
		}
	}
	return 0
}

func boolField(doc map[string]any, key string) bool {
	if doc == nil {
		return false
	}
	switch b := doc[key].(type) {
	case bool:
		return b
	case float64:
		return b != 0
	case int:
		return b != 0
	}
	return false
}

func stringSliceField(doc map[string]any, key string) []string {
	if doc == nil {
		return nil
	}
	raw, ok := doc[key]
	if !ok || raw == nil {
		return nil
	}
	switch list := raw.(type) {
	case []string:
		out := make([]string, 0, len(list))
		for _, s := range list {
			if t := strings.TrimSpace(s); t != "" {
				out = append(out, t)
			}
		}
		return out
	case []any:
		out := make([]string, 0, len(list))
		for _, item := range list {
			if s, ok := item.(string); ok && strings.TrimSpace(s) != "" {
				out = append(out, strings.TrimSpace(s))
			}
		}
		return out
	}
	return nil
}

func nonNilStringSlice(s []string) []string {
	if len(s) == 0 {
		return []string{}
	}
	seen := make(map[string]bool, len(s))
	out := make([]string, 0, len(s))
	for _, item := range s {
		t := strings.TrimSpace(item)
		if t != "" && !seen[t] {
			seen[t] = true
			out = append(out, t)
		}
	}
	return out
}

func unionStringSlices(a, b []string) []string {
	seen := make(map[string]bool, len(a)+len(b))
	out := make([]string, 0, len(a)+len(b))
	for _, s := range a {
		t := strings.TrimSpace(s)
		if t != "" && !seen[t] {
			seen[t] = true
			out = append(out, t)
		}
	}
	for _, s := range b {
		t := strings.TrimSpace(s)
		if t != "" && !seen[t] {
			seen[t] = true
			out = append(out, t)
		}
	}
	return out
}
