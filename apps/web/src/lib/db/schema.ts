import type {
	AccountStatus,
	AdminAuditAction,
	AuthRuntimeMode,
	BillingEventItem,
	JlptLevel,
	MasteryVisualCounts,
	MasteryVisualState,
	PlanStatus,
	PlanTier,
	UserRole,
	UserStudySummary
} from '$types/contracts';

export type {
	AccountStatus,
	AdminAuditAction,
	AuthRuntimeMode,
	BillingEventItem,
	JlptLevel,
	MasteryVisualCounts,
	MasteryVisualState,
	PlanStatus,
	PlanTier,
	UserRole,
	UserStudySummary
};

export type KnowledgeItemType = 'vocab' | 'kanji' | 'grammar';

/**
 * Mirrors ts-fsrs State enum (0 = New, 1 = Learning, 2 = Review, 3 = Relearning)
 */
export type FsrsCardStateNum = 0 | 1 | 2 | 3;

/**
 * Mirrors ts-fsrs Grade / Rating (1 = Again, 2 = Hard, 3 = Good, 4 = Easy)
 */
export type FsrsGradeNum = 1 | 2 | 3 | 4;

/**
 * 6-Step Adaptive Multi-Modal Active Recall Ladder
 */
export type RecallModality =
	| 'mcq_smart'
	| 'flashcard_jp_vi'
	| 'flashcard_vi_jp'
	| 'cloze_context'
	| 'audio_dictation'
	| 'kanji_copybook'
	| 'ai_roleplay';

export type GhostSourceTrigger = 'srs' | 'jlpt_mock' | 'ai_chat' | 'copybook';

export type GhostStatus = 'active' | 'slain' | 'queued' | 'dismissed';

export type ErrorCategory =
	| 'reading_onyomi_kunyomi'
	| 'meaning_confusion'
	| 'grammar_nuance_connection'
	| 'transitivity_particle'
	| 'kanji_stroke_lookalike';

export type FolderColorTag = 'honey' | 'emerald' | 'amber' | 'sky' | 'stone';

export const MAX_ACTIVE_GHOSTS = 15;
export const LEECH_THRESHOLD = 3;

/**
 * Shared Kanji character matcher covering CJK Unified Ideographs, CJK Extension A, and iteration mark 々.
 */
export const KANJI_CHAR_RE = /[\u4e00-\u9fff\u3400-\u4dbf\u3005]/;

/**
 * Canonical 19 FSRS-5 default weights matching go-fsrs / ts-fsrs v4.7+
 */
export const DEFAULT_FSRS_V5_WEIGHTS: readonly number[] = [
	0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925,
	1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621
];

export interface SyncMetadata {
	id: string;
	userId: string | null;
	createdAt: string;
	updatedAt: string;
	syncedAt: string | null;
	deletedAt: string | null;
	version: number;
	/** W3C IndexedDB numeric key: 1 = active (deletedAt === null), 0 = soft-deleted */
	activeNum?: 0 | 1;
	/** W3C IndexedDB numeric key: 1 = pending cloud sync (syncedAt === null), 0 = synced */
	syncPending?: 0 | 1;
	/** True for untouched first-visit demo seed records so they never pollute brand-new real accounts */
	isDemoSeed?: boolean;
}

export interface OptionalSyncMetadata {
	userId?: string | null;
	createdAt?: string;
	updatedAt: string;
	syncedAt?: string | null;
	deletedAt?: string | null;
	version?: number;
	activeNum?: 0 | 1;
	syncPending?: 0 | 1;
	isDemoSeed?: boolean;
}

// =============================================================================
// 1. studyFolders — 2-Tier Personal Notebooks & Custom Collections
// =============================================================================

export interface StudyFolder extends SyncMetadata {
	name: string;
	description?: string;
	parentFolderId: string | null;
	/** W3C IndexedDB valid string key: '' for root folders, parentFolderId for tier-2 folders */
	parentFolderKey?: string;
	icon: string;
	colorTag: FolderColorTag;
	tags: string[];
	isSystemDefault: boolean;
	sortOrder: number;
}

// =============================================================================
// 2. itemNotes — Personal Notes & Mnemonics (0-1000 chars) across Dictionary/SRS
// =============================================================================

export interface ItemPersonalNote extends SyncMetadata {
	targetType: string;
	targetId: string;
	content: string;
}

// =============================================================================
// 3. srsCards — Primary FSRS v5 Cards
// =============================================================================

export interface CardExampleItem {
	jpRuby: string;
	viText: string;
	nuanceHintVi?: string;
}

export interface ConfusableTwinHint {
	targetId?: string;
	headword: string;
	reading?: string;
	sinoVi?: string;
	meaningVi: string;
	distinctionTipVi: string;
}

export interface SrsCard extends SyncMetadata {
	targetType: KnowledgeItemType;
	targetId: string;
	headword: string;
	reading: string;
	meaningVi: string;
	sinoVi?: string;
	jlptLevel: JlptLevel | string | null;
	exampleRuby?: string;
	exampleVi?: string;
	examplesPool?: CardExampleItem[];
	phoneticClusterId?: string;
	grammarAxis?: string;
	folderIds: string[];
	tags: string[];

	// Core ts-fsrs DSR fields
	dueAt: string;
	stability: number;
	difficulty: number;
	elapsedDays: number;
	scheduledDays: number;
	learningSteps: number;
	reps: number;
	lapses: number;
	state: FsrsCardStateNum;
	lastReviewAt: string | null;
	/** Accumulated Vacation Freeze shift (ms) applied to last_review until the next review of this card */
	pendingFreezeOffsetMs?: number;

	// Multi-modal & Cross-pillar extensions
	lastModality: RecallModality | null;
	lastExampleSentenceIndex: number;
	kanjiWriteMasteryScore: number;
	aiUsageVerifiedCount: number;

	// Leech Clinic & Error Tracking
	totalWrongCount: number;
	isLeech: boolean;
	leechNum?: 0 | 1;
	leechFlaggedAt: string | null;
	leechResolvedCount: number;
	confusedWithIds: string[];
	confusableHint?: ConfusableTwinHint;
	personalMnemonicVi: string | null;

	isSuspended: boolean;
	suspendedNum?: 0 | 1;
}

// =============================================================================
// 4. srsReviewLogs — Append-Only Immutable Event Log (Event-Sourcing Replay)
// =============================================================================

export interface SrsReviewLog {
	id: string;
	userId: string | null;
	cardId: string;
	sessionId: string | null;
	isGhostReview: boolean;
	rating: FsrsGradeNum;
	stateBefore: FsrsCardStateNum;
	dueBefore: string;
	stabilityBefore: number;
	difficultyBefore: number;
	elapsedDays: number;
	lastElapsedDays: number;
	scheduledDays: number;
	learningStepsBefore: number;
	modality: RecallModality;
	responseTimeMs: number;
	hintsUsedCount: number;
	editsCount?: number;
	copybookAccuracy?: number;
	confusedDistractorId?: string | null;
	reviewedAt: string;
	syncedAt: string | null;
	syncPending?: 0 | 1;
}

// =============================================================================
// 5. ghostReviews — Parallel Accelerated Error Ghosts (+4h -> +24h -> +48h, cap 15)
// =============================================================================

export interface GhostFailedContext {
	clozeSentenceJp?: string;
	translationVi?: string;
	nuanceHintVi?: string;
	wrongAnswerTyped?: string;
	confusedWithTargetId?: string;
}

export interface GhostReviewItem extends SyncMetadata {
	parentCardId: string | null;
	targetType: KnowledgeItemType;
	targetId: string;
	headword: string;
	reading?: string;
	sinoVi?: string;
	meaningVi: string;
	promptContext: string;
	failedPromptContext?: GhostFailedContext;
	source: GhostSourceTrigger;
	ghostStage: 1 | 2 | 3;
	consecutiveCorrect: number;
	dueAt: string;
	status: GhostStatus;
	slainAt: string | null;
}

// =============================================================================
// 6. errorBank — Unified Error Aggregator & 3-Minute Leech Clinic Profiles
// =============================================================================

export interface ErrorBankEntry extends SyncMetadata {
	targetType: KnowledgeItemType;
	targetId: string;
	headword: string;
	reading?: string;
	sinoVi?: string;
	meaningVi: string;
	jlptLevel?: string;
	cardId: string | null;
	errorCategory: ErrorCategory;
	occurrenceCount: number;
	isLeech: boolean;
	leechNum?: 0 | 1;
	lastErrorAt: string;
	sampleMistakeSnapshot: string;
	confusableHint?: ConfusableTwinHint;
	personalMnemonicVi?: string | null;
	clinicCompletedAt: string | null;
	sourceHistory: GhostSourceTrigger[];
}

// =============================================================================
// 7. dailySessions — "15 Minutes Per Day" Sessions & Streak History
// =============================================================================

export interface DailyStudySession extends SyncMetadata {
	studyDateLocal: string; // YYYY-MM-DD
	sessionMode: 'daily_15min' | 'backlog_rescue' | 'leech_clinic' | 'folder_custom';
	plannedQuota: {
		dueFsrsCount: number;
		ghostAndLeechCount: number;
		graphNewCount: number;
	};
	completedCount: number;
	correctCount: number;
	targetCount: number;
	durationSeconds: number;
	avgRetrievabilityBefore: number;
	avgRetrievabilityAfter: number;
	completedAt: string | null;
}

// =============================================================================
// 8. kanjiCopybookSessions — Genkouyoushi 3-Stage Copybook Progress & Stage 3 Blind Score
// =============================================================================

export interface KanjiCopybookSession extends OptionalSyncMetadata {
	id: string;
	kanji: string;
	sourceMode?: 'studio_5' | 'studio_10' | 'studio_15' | 'studio_free' | 'srs_blind' | string;
	status: 'in_progress' | 'completed';
	completedCells: number;
	totalCells: number;
	stage3AvgAccuracy: number;
	stage3HintsUsed: number;
	derivedFsrsRating: FsrsGradeNum | null;
	linkedCardId?: string | null;
	cellsSnapshot?: unknown;
}

// =============================================================================
// 9. jlptExamAttempts — Offline-Resilient CBT Mock Exam Auto-Save & Section Scores
// =============================================================================

export interface JlptSectionScoreRecord {
	sectionId?: string;
	titleVi?: string;
	score: number;
	maxScore: number;
	minPassScore: number;
	passed: boolean;
	isPassed?: boolean;
}

export interface JlptExamAttempt extends OptionalSyncMetadata {
	id: string;
	examId: string;
	examTitleVi?: string;
	jlptLevel: string;
	status: 'in_progress' | 'completed';
	remainingSeconds: number;
	answersMap: Record<string, string>;
	flaggedQuestionIds?: string[];
	currentQuestionIndex?: number;
	currentQuestionId?: string;
	isPaused?: boolean;
	totalScore?: number;
	maxScore?: number;
	passed?: boolean;
	isPassed?: boolean;
	hasParalysisFailure?: boolean;
	ghostPushedCount?: number;
	sectionScores?: Record<string, number | JlptSectionScoreRecord> | JlptSectionScoreRecord[];
	submittedAt?: string | null;
}

// =============================================================================
// 10. readingProgress — Graded Japanese News Reading & Bookmarking
// =============================================================================

export interface ReadingArticleProgress extends OptionalSyncMetadata {
	id: string;
	articleSlug: string;
	articleId?: string;
	status: 'unread' | 'in_progress' | 'reading' | 'completed' | string;
	/** Stored as 0 | 1 in Dexie v2 for valid W3C IndexedDB indexing; accepts boolean for write compatibility */
	isBookmarked: 0 | 1 | boolean | number;
	progressPct?: number;
	scrollPct?: number;
	scrollPercent?: number;
	lastSentenceIndex?: number;
	completedAt?: string | null;
}

// =============================================================================
// 11. aiConversations — Duro AI Sensei Local Conversation History
// =============================================================================

export interface AiConversationMessageRecord {
	id?: string;
	role: 'user' | 'assistant';
	contentRuby: string;
	translationVi?: string;
	missionCompletedIds?: string[];
	timestamp?: string;
}

export interface AiConversationThread extends OptionalSyncMetadata {
	id: string;
	mode: string;
	contextKey: string;
	scenarioId?: string;
	completedMissions?: string[];
	messages: AiConversationMessageRecord[];
}

// =============================================================================
// 12. searchHistory — Recent Dictionary & Translation Queries
// =============================================================================

export interface SearchHistoryMeta {
	headword?: string;
	reading?: string;
	sinoVi?: string;
	jlptLevel?: string;
	summaryVi?: string;
	targetType?: string;
	targetId?: string;
}

export interface SearchHistoryItem {
	id: string;
	tab: string;
	query: string;
	summaryVi?: string;
	headword?: string;
	reading?: string;
	sinoVi?: string;
	jlptLevel?: string;
	targetType?: string;
	targetId?: string;
	searchedAt: string;
}

// =============================================================================
// 13. userSettings — Personal FSRS Retention, Vacation Freeze, JLPT Target
// =============================================================================

export interface VacationFreezeConfig {
	isActive: boolean;
	startedAt: string | null;
	plannedEndAt: string | null;
	plannedDays: number;
	accumulatedFreezeDays: number;
	freezeOffsetMs: number;
	/** Local YYYY-MM-DD date on which Vacation Freeze ended, protecting streak continuity when resuming study */
	graceStudyDateLocal?: string | null;
}

export interface UserUnifiedSettings extends OptionalSyncMetadata {
	id: string;
	displayName: string;
	targetJlptLevel: JlptLevel;
	dailyHabitMinutes: 10 | 15 | 25;
	dailyCardTarget: number;
	desiredRetention: number; // 0.85 | 0.90 | 0.93
	fsrsWeights: number[];
	maxNewItemsPerDay: number;
	ghostMode: 'off' | 'minimal' | 'standard';
	maxActiveGhosts: number;
	streakDays: number;
	lastStudyDateLocal: string | null;
	vacationFreeze: VacationFreezeConfig;
	backlogRescueMode: 'off' | 'retrievability_7d' | 'safe_postpone' | 'micro_restart';
	silentCommuteMode: boolean;
	typingFallbackForKanji: boolean;
}

// =============================================================================
// Dashboard & Queue View Models
// =============================================================================

export interface DashboardWeeklyBar {
	dayLabel: string;
	dateLocal?: string;
	completed: number;
	target: number;
}

export interface DashboardRecentItem {
	targetType: string;
	targetId: string;
	headword: string;
	reading: string;
	sinoVi?: string;
	jlptLevel?: string;
	meaningVi: string;
}

export interface DashboardLearningStats {
	targetJlpt: string;
	jlptProgressPct: number;
	streakDays: number;
	retentionPct: number;
	dueCount: number;
	ghostCount: number;
	leechCount: number;
	blindKanjiDueCount: number;
	vocabMasteredCount: number;
	vocabTotalTarget: number;
	kanjiPracticedCount: number;
	kanjiTotalTarget: number;
	weeklyBars: DashboardWeeklyBar[];
	recentItems: DashboardRecentItem[];
}

// =============================================================================
// 14–17. Dexie v3 Local Auth Vault, Isolated Per-User Snapshots & Cloud Sync
// =============================================================================

export interface SyncedUIPrefsRecord extends UserUnifiedSettings {
	furigana?: boolean;
	hanViet?: boolean;
	pitchAccent?: boolean;
	quickLookup?: boolean;
	sakuraEnabled?: boolean;
	sidebarCollapsed?: boolean;
	ttsRate?: number;
	ttsVoiceURI?: string | null;
	gradingProfile?: 'lenient' | 'strict';
}

export interface StudyDatasetSnapshot {
	srsCards: SrsCard[];
	notebooks: StudyFolder[];
	notebookItems: ItemPersonalNote[];
	kanjiCopyLogs: KanjiCopybookSession[];
	examAttempts: JlptExamAttempt[];
	dailyStats: DailyStudySession[];
	uiPrefs: SyncedUIPrefsRecord | null;
	srsReviewLogs: SrsReviewLog[];
	ghostReviews: GhostReviewItem[];
	errorBank: ErrorBankEntry[];
	readingProgress: ReadingArticleProgress[];
	aiConversations: AiConversationThread[];
	searchHistory: SearchHistoryItem[];
}

export interface GuestWorkspacePreview {
	hasGuestData: boolean;
	srsCardCount: number;
	notebookCount: number;
	customNotebookCount: number;
	kanjiSessionCount: number;
	examAttemptCount: number;
	streakDays: number;
}

export interface LocalVaultAccount {
	id: string;
	email: string;
	/** W3C IndexedDB unique key: lower(trim(email)) */
	emailNormalized: string;
	displayName: string;
	avatarUrl?: string;
	role: UserRole;
	status: AccountStatus;
	suspendedReason?: string;
	targetJlptLevel: JlptLevel;
	passwordAlgo: 'PBKDF2-SHA256';
	passwordIterations: number;
	passwordSaltB64: string;
	passwordHashB64: string;
	authProviders: string[];
	emailVerified: boolean;
	/** Billing tier fields (Dexie v4, non-destructive across billingEnabled toggle) */
	planTier?: PlanTier;
	planStatus?: PlanStatus;
	planStartedAt?: string | null;
	planExpiresAt?: string | null;
	planSource?: string;
	planGrantedBy?: string;
	planNote?: string;
	/** W3C IndexedDB numeric key: 1 = demo seeded account, 0 = user-created */
	isDemoAccountNum: 0 | 1;
	/** W3C IndexedDB numeric key: 1 = active, 0 = suspended */
	activeStatusNum: 0 | 1;
	lastLoginAt: string | null;
	lastActiveAt: string | null;
	lastSyncAt: string | null;
	syncSeq: number;
	createdAt: string;
	updatedAt: string;
}

export interface LocalVaultSessionRecord {
	/** SHA-256 hex digest of raw opaque session token (never stores plaintext token) */
	id: string;
	accountId: string;
	/** W3C IndexedDB numeric key: 0 = active, 1 = revoked */
	revokedNum: 0 | 1;
	revokedAt: string | null;
	expiresAt: string;
	lastSeenAt: string;
	createdAt: string;
}

export interface LocalAccountSnapshotRecord {
	accountId: string;
	backendMode: AuthRuntimeMode;
	/** W3C IndexedDB numeric key: 1 = pending cloud sync, 0 = clean */
	dirtySyncNum: 0 | 1;
	serverSeq: number;
	dataset: StudyDatasetSnapshot;
	summary: UserStudySummary;
	savedAt: string;
	updatedAt: string;
}

export interface LocalAdminAuditLogRecord {
	id: string;
	actorUserId: string | null;
	/** W3C IndexedDB string key: '' for system bootstrap, actorUserId otherwise */
	actorUserIdKey: string;
	actorName: string;
	actorEmail: string;
	action: AdminAuditAction | string;
	targetUserId: string | null;
	/** W3C IndexedDB string key: '' when none, targetUserId otherwise */
	targetUserIdKey: string;
	targetName: string;
	targetEmail: string;
	summaryVi: string;
	reasonVi?: string;
	metadataJson?: string;
	createdAt: string;
}

// =============================================================================
// 18–20. Dexie v4 Local System Settings, Billing Events & Redemption Codes
// =============================================================================

export interface LocalSystemSettingRecord {
	key: string;
	valueJson: string;
	configVersion: number;
	updatedBy?: string;
	updatedAt: string;
}

export interface LocalBillingEventRecord extends BillingEventItem {
	userId: string;
}

export interface LocalRedemptionCodeRecord {
	code: string;
	planTier: PlanTier;
	durationDays: number;
	maxUses: number;
	usedCount: number;
	/** W3C IndexedDB numeric key: 1 = active, 0 = revoked/inactive */
	isActiveNum: 0 | 1;
	noteVi?: string;
	expiresAt: string | null;
	revokedAt: string | null;
	createdBy?: string;
	createdAt: string;
}

