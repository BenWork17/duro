/**
 * Canonical 1:1 TypeScript data contracts matching apps/api/internal/contracts/contracts.go.
 * Shared across all Svelte 5 Runes stores, API clients, Web Workers, and UI components.
 */

export type JlptLevel = 'N5' | 'N4' | 'N3' | 'N2' | 'N1';
export type SearchTab = 'vocab' | 'kanji' | 'grammar' | 'examples' | 'jaja';
export type SearchDirection = 'auto' | 'javi' | 'vija';
export type PosGroup =
	| 'godan'
	| 'ichidan'
	| 'suru'
	| 'kuru'
	| 'adj-i'
	| 'adj-na'
	| 'noun'
	| 'other'
	| '';
export type MasteryVisualState = 'unseen' | 'learning' | 'memorizing' | 'fading_due' | 'mastered';

// =============================================================================
// 1. Ruby & Furigana Primitives
// =============================================================================

export interface RubySegment {
	t: string;
	f?: string;
}

export interface PitchAccent {
	kana: string;
	dropAfterMora: number;
	patternTag?: 'heiban' | 'atamadaka' | 'nakadaka' | 'odaka' | string;
}

// =============================================================================
// 2. Dictionary: Vocabulary (VocabEntry)
// =============================================================================

export interface VocabExample {
	id?: string;
	jpText?: string;
	jpRuby: string;
	viText: string;
}

export interface VocabSense {
	index: number;
	posTagsVi?: string[];
	glossesVi: string[];
	glossesEn?: string[];
	usageNoteVi?: string;
	fieldTagVi?: string;
	examples?: VocabExample[];
}

export interface KanjiMiniCard {
	char: string;
	sinoVietnamese: string;
	meaningVi: string;
	jlptLevel?: JlptLevel | string;
	strokeCount: number;
}

export interface VocabRelation {
	entryId?: string;
	headword: string;
	kanaReading: string;
	sinoVietnamese?: string;
	shortGlossVi: string;
	relationNoteVi?: string;
}

export interface VocabEntry {
	id: string;
	kanjiHeadword: string;
	kanaReading: string;
	romaji?: string;
	rubyNotation: string;
	rubySegments?: RubySegment[];
	sinoVietnamese?: string;
	jlptLevel?: JlptLevel | string;
	freqRank?: number;
	posTags?: string[];
	posGroup?: PosGroup;
	posLabelsVi?: string[];
	pitchAccents?: PitchAccent[];
	sensesVi: VocabSense[];
	sensesJa?: string[];
	kanjiBreakdown?: KanjiMiniCard[];
	conjugations?: ConjugationForm[];
	transitivityPair?: VocabRelation;
	synonyms?: VocabRelation[];
	antonyms?: VocabRelation[];
	collocations?: string[];
}

// =============================================================================
// 3. Dictionary & Studio: Kanji & KanjiVG Vectors (KanjiEntry, KanjiVGData)
// =============================================================================

export interface Point2D {
	x: number;
	y: number;
}

export interface KanjiStrokeVector {
	index: number;
	svgPath: string;
	points32: Point2D[];
	arcLength: number;
	hasHaneHook: boolean;
	cornerIndices?: number[];
	partGroup?: 'radical' | 'phonetic' | 'other' | string;
}

export interface KanjiVGData {
	char: string;
	unicodeHex: string;
	viewBoxSize: number; // Canonical 109 (KanjiVG 0..109)
	strokeCount: number;
	strokes: KanjiStrokeVector[];
}

export interface KanjiComponent {
	part: string;
	role?: 'radical' | 'phonetic' | 'semantic' | string;
	sinoVi?: string;
	meaningVi: string;
}

export interface PhoneticFamilyRef {
	clusterId: string;
	phoneticRoot: string;
	rootSinoVi: string;
	primaryOnyomi: string;
	ruleSummaryVi: string;
	siblingChars: string[];
}

export interface KanjiCompoundItem {
	vocabId?: string;
	word: string;
	readingHira: string;
	rubyNotation: string;
	sinoVietnamese?: string;
	meaningVi: string;
	jlptLevel?: JlptLevel | string;
	clozePrompt?: string;
}

export interface KanjiCompoundGroup {
	readingType: 'onyomi' | 'kunyomi' | 'special' | string;
	reading: string;
	items: KanjiCompoundItem[];
}

export interface ConfusableKanjiPair {
	twinChar: string;
	twinSinoVi: string;
	twinMeaningVi: string;
	distinctionTip: string;
}

export interface KanjiEntry {
	char: string;
	unicodeHex?: string;
	sinoVietnamese: string;
	meaningVi: string;
	onyomi?: string[];
	kunyomi?: string[];
	jlptLevel?: JlptLevel | string;
	strokeCount: number;
	freqRank?: number;
	radical?: string;
	radicalNumber?: number;
	radicalNameVi?: string;
	components?: KanjiComponent[];
	phoneticFamily?: PhoneticFamilyRef;
	mnemonicVi?: string;
	compoundsByReading?: KanjiCompoundGroup[];
	confusableTwins?: ConfusableKanjiPair[];
	kanjiVg?: KanjiVGData;
}

export interface Radical214 {
	number: number;
	char: string;
	variants?: string[];
	strokeCount: number;
	sinoVi: string;
	nameVi: string;
	sampleKanji?: string[];
}

// =============================================================================
// 4. Dictionary: Grammar, Contrast Matrix & Example Sentences
// =============================================================================

export interface GrammarExample {
	jpRuby: string;
	viText: string;
	noteVi?: string;
}

export interface GrammarRelatedRef {
	grammarId: string;
	title: string;
	shortNuanceVi: string;
}

export interface GrammarEntry {
	id: string;
	title: string;
	rubyTitle?: string;
	jlptLevel: JlptLevel | string;
	functionAxis?: string;
	functionLabelVi?: string;
	register?: 'casual' | 'polite' | 'formal' | 'written' | 'all' | string;
	formationRules: string[];
	meaningVi: string;
	explanationVi: string;
	commonMistakeVi?: string;
	examples: GrammarExample[];
	contrastClusterId?: string;
	relatedPatterns?: GrammarRelatedRef[];
}

export interface GrammarContrastItem {
	grammarId: string;
	pattern: string;
	jlptLevel: JlptLevel | string;
	coreNuanceVi: string;
	dimensionValues: Record<string, string>;
	sampleJpRuby: string;
	sampleVi: string;
}

export interface GrammarContrastCluster {
	id: string;
	axisCode: string;
	axisTitleVi: string;
	summaryVi: string;
	dimensionLabelsVi: string[];
	items: GrammarContrastItem[];
}

export interface ExampleSentence {
	id: string;
	jpText: string;
	jpRuby: string;
	viText: string;
	romaji?: string;
	jlptLevel?: JlptLevel | string;
	source?: 'tatoeba' | 'duro_curated' | string;
	highlightTerm?: string;
}

// =============================================================================
// 5. Search & Morphology (SearchResponse, Deinflection, 15-Form, Kagome NLP)
// =============================================================================

export interface DeinflectionStep {
	fromSurface: string;
	toSurface: string;
	ruleKey: string;
	ruleLabelVi: string;
}

export interface DeinflectionChain {
	surface: string;
	matchedBaseForm: string;
	kanaReading?: string;
	dictEntryId?: string;
	posGroup?: PosGroup;
	chainVi: string[];
	steps?: DeinflectionStep[];
}

export interface SearchResponse {
	query: string;
	tab: SearchTab;
	direction: SearchDirection;
	detectedScript?: string;
	romajiConverted?: string;
	deinflectionHint?: DeinflectionChain;
	tookMicroseconds: number;
	total: number;
	vocabItems?: VocabEntry[];
	kanjiItems?: KanjiEntry[];
	grammarItems?: GrammarEntry[];
	exampleItems?: ExampleSentence[];
}

export interface OmniSuggestItem {
	id: string;
	type: 'vocab' | 'kanji' | 'grammar' | 'example';
	headword: string;
	reading: string;
	sinoVietnamese?: string;
	jlptLevel?: JlptLevel | string;
	shortMeaningVi: string;
	deinflectedLabel?: string;
}

export interface SuggestResponse {
	query: string;
	tookMicroseconds: number;
	hits: OmniSuggestItem[];
}

export interface ConjugationForm {
	formKey: string;
	labelJp: string;
	labelVi: string;
	surface: string;
	readingHira: string;
	rubyNotation: string;
	formulaVi?: string;
}

export interface ConjugateRequest {
	headword: string;
	readingHira: string;
	posGroup: PosGroup;
	posTag?: string;
}

export interface ConjugateResponse {
	headword: string;
	readingHira: string;
	posGroup: PosGroup;
	forms: ConjugationForm[];
}

export interface TokenizeRequest {
	text: string;
	includeDictPreview?: boolean;
}

export interface TokenInfo {
	surface: string;
	baseForm: string;
	readingHira: string;
	romaji: string;
	pos: string;
	rawPos?: string[];
	rubyNotation: string;
	rubySegments?: RubySegment[];
	dictEntryId?: string;
	sinoVi?: string;
	shortGlossVi?: string;
}

export interface TokenizeResponse {
	charCount: number;
	tookMicroseconds: number;
	fullRubyNotation: string;
	fullRomaji: string;
	tokens: TokenInfo[];
}

// =============================================================================
// 6. Vietnamese Name -> Katakana Converter
// =============================================================================

export interface NameConvertRequest {
	fullName: string;
}

export interface NameSyllableMapping {
	syllableVi: string;
	katakana: string;
	hiragana: string;
	romaji: string;
}

export interface KanjiNameSuggestion {
	syllableVi: string;
	kanji: string;
	sinoVietnamese: string;
	readingKana: string;
	meaningVi: string;
}

export interface NameConvertResponse {
	originalName: string;
	normalizedVi: string;
	katakana: string;
	katakanaSpaced: string;
	hiragana: string;
	romaji: string;
	syllables: NameSyllableMapping[];
	kanjiSuggestions?: KanjiNameSuggestion[];
}

// =============================================================================
// 7. Duro AI Sensei (Micro-Tutor, Roleplay, 3-Layer Register & SRS Recall)
// =============================================================================

export type AIExplainMode = 'micro_tutor' | 'register_check' | 'deep_translate';
export type AIChatMode = 'roleplay' | 'srs_recall' | 'free_tutor';
export type AIBackendMode = 'local_demo' | 'gemini_developer_api' | 'vertex_ai_express';

export interface AIExplainRequest {
	mode: AIExplainMode;
	targetType?: 'vocab' | 'kanji' | 'grammar' | 'sentence' | 'jlpt_question' | string;
	targetId?: string;
	targetText: string;
	promptChipId?: string;
	customQuestionVi?: string;
	userJlptLevel?: JlptLevel | string;
}

export interface AIChatMessage {
	role: 'user' | 'assistant';
	contentRuby: string;
}

export interface AIMissionItem {
	id: string;
	labelVi: string;
	isCompleted: boolean;
}

export interface AIChatRequest {
	mode: AIChatMode;
	scenarioId?: string;
	userJlptLevel?: JlptLevel | string;
	userMessage: string;
	history?: AIChatMessage[];
	missions?: AIMissionItem[];
	srsTargetIds?: string[];
}

export interface AIGrammarFix {
	hasError: boolean;
	correctedRubyText?: string;
	shortReasonVi?: string;
}

export interface AIRegisterVariant {
	register: 'tameguchi' | 'teineigo' | 'keigo' | string;
	labelVi: string;
	japaneseRubyText: string;
	nuanceNoteVi: string;
}

export interface AISuggestedReply {
	level: 'basic' | 'standard' | 'native' | string;
	labelVi: string;
	japaneseRubyText: string;
}

export type AIStreamEventType =
	| 'turn_evaluation'
	| 'reply_delta'
	| 'turn_metadata'
	| 'register_breakdown'
	| 'demo_notice'
	| 'error';

export interface AIStreamEvent {
	type: AIStreamEventType;
	backendMode?: AIBackendMode;
	cacheHit?: boolean;
	deltaText?: string;
	grammarFix?: AIGrammarFix;
	naturalnessScore?: number;
	registerVariants?: AIRegisterVariant[];
	completedMissionIds?: string[];
	matchedSrsTargetIds?: string[];
	translationVi?: string;
	suggestedReplies?: AISuggestedReply[];
	followUpChips?: string[];
	referencedDictIds?: string[];
	errorCode?: string;
	detailVi?: string;
}

// =============================================================================
// 8. Reading News & JLPT CBT Mock Exams
// =============================================================================

export interface ReadingSentence {
	index: number;
	jpRuby: string;
	rubySegments?: RubySegment[];
	viText: string;
	audioStartMs?: number;
}

export interface ReadingArticle {
	id: string;
	slug: string;
	difficultyTier: 'easy' | 'hard';
	jlptLevel: JlptLevel | string;
	categoryVi: string;
	titleRuby: string;
	titleVi: string;
	summaryVi: string;
	imageUrl?: string;
	imageAltVi?: string;
	imageCaptionJp?: string;
	imageCaptionVi?: string;
	estimatedMinutes: number;
	publishedAt: string;
	sentences: ReadingSentence[];
	keyVocabIds?: string[];
	keyGrammarIds?: string[];
}

export interface JlptOption {
	id: 'A' | 'B' | 'C' | 'D' | string;
	textRuby: string;
}

export interface JlptQuestion {
	id: string;
	number: number;
	skillType: 'moji_goi' | 'bunpou' | 'dokkai' | 'choukai' | string;
	passageRuby?: string;
	audioUrl?: string;
	transcriptRuby?: string;
	promptRuby: string;
	options: JlptOption[];
	correctOptionId: string;
	explanationVi: string;
	points: number;
	relatedEntryIds?: string[];
}

export interface JlptSection {
	id: string;
	titleVi: string;
	skillCategory: 'language_knowledge' | 'reading' | 'listening' | string;
	durationMinutes: number;
	maxScore: number;
	minPassScore: number;
	questions: JlptQuestion[];
}

export interface JlptExam {
	id: string;
	examType: 'JLPT' | 'JFT_BASIC';
	level: JlptLevel | 'A2' | string;
	titleVi: string;
	durationMinutes: number;
	totalMaxScore: number;
	passTotalScore: number;
	sections: JlptSection[];
}

// =============================================================================
// 9. Health & RFC 9457 Problem Details
// =============================================================================

export interface HealthStatusResponse {
	status: string;
	version: string;
	aiBackendMode: AIBackendMode | string;
	dictReady: boolean;
	tokenizerReady: boolean;
	authReady?: boolean;
}

export interface ProblemDetail {
	type: string;
	title: string;
	status: number;
	code: string;
	detailVi: string;
	retryAfterSeconds?: number;
	requestId?: string;
}

// =============================================================================
// 10. User Identity, Local Auth Vault & Google OAuth 2.0 PKCE
// =============================================================================

export type UserRole = 'user' | 'admin';
export type AccountStatus = 'active' | 'suspended';
export type AuthRuntimeMode = 'cloud_api' | 'local_vault';
export type CloudSyncVisualState =
	| 'guest_unsynced'
	| 'syncing'
	| 'synced_cloud'
	| 'local_account'
	| 'sync_error';

export interface AuthUser {
	id: string;
	email: string;
	displayName: string;
	avatarUrl?: string;
	role: UserRole;
	status: AccountStatus;
	targetJlptLevel: JlptLevel;
	authProviders: string[];
	emailVerified: boolean;
	planTier?: PlanTier;
	planStatus?: PlanStatus;
	planStartedAt?: string | null;
	planExpiresAt?: string | null;
	planSource?: string;
	planGrantedBy?: string;
	planNote?: string;
	lastLoginAt?: string | null;
	lastSyncAt?: string | null;
	syncSeq: number;
	createdAt: string;
	updatedAt: string;
}

export interface GoogleOAuthStatusResponse {
	enabled: boolean;
	configured: boolean;
	provider: string;
	reasonVi?: string;
}

export interface AuthPublicConfigResponse {
	authMode: AuthRuntimeMode | string;
	passwordMinLength: number;
	googleOAuth: GoogleOAuthStatusResponse;
	demoAdminEnabled: boolean;
	demoAdminEmail?: string;
	registrationEnabled?: boolean;
}

export interface AuthSessionStatusResponse {
	authenticated: boolean;
	user: AuthUser | null;
	sessionExpiresAt?: string;
	authMode?: AuthRuntimeMode | string;
	passwordMinLength?: number;
	googleOAuth: GoogleOAuthStatusResponse;
	googleOAuthEnabled: boolean;
	demoAdminAvailable: boolean;
	demoAdminEnabled?: boolean;
	demoAdminEmail?: string;
	entitlements?: EffectiveEntitlements;
}

export interface AuthRegisterRequest {
	email: string;
	password: string;
	displayName: string;
	targetJlptLevel?: JlptLevel | string;
}

export interface AuthLoginRequest {
	email: string;
	password: string;
}

export interface AuthUpdateProfileRequest {
	displayName?: string;
	targetJlptLevel?: JlptLevel | string;
	avatarUrl?: string;
}

export interface AuthChangePasswordRequest {
	currentPassword: string;
	newPassword: string;
}

export interface AuthOAuthExchangeRequest {
	ticket: string;
}

export interface AuthSessionResponse {
	user: AuthUser;
	sessionToken: string;
	expiresAt: string;
	entitlements?: EffectiveEntitlements;
}

export interface AuthMeResponse {
	user: AuthUser;
	sessionExpiresAt: string;
	entitlements?: EffectiveEntitlements;
}

// =============================================================================
// 11. 2-Way Cloud Sync, Guest Auto-Merge & Study Summary Contracts
// =============================================================================

export type MasteryVisualCounts = {
	unseen: number;
	learning: number;
	memorizing: number;
	fading_due: number;
	mastered: number;
};

export interface UserStudySummary {
	totalCards: number;
	newCards: number;
	learningCards: number;
	youngCards: number;
	matureCards: number;
	masteredCards: number;
	dueCards: number;
	leechCards: number;
	retentionPct: number;
	masteryCounts: MasteryVisualCounts;
	notebooksCount: number;
	notebookItemsCount: number;
	kanjiSessionsCount: number;
	kanjiAvgAccuracy: number;
	jlptAttemptsCount: number;
	jlptBestScore: number;
	streakDays: number;
	lastStudyDateLocal?: string;
	totalStudySeconds: number;
	updatedAt: string;
}

export interface SyncPayload {
	srsCards?: unknown[];
	notebooks?: unknown[];
	notebookItems?: unknown[];
	kanjiCopyLogs?: unknown[];
	examAttempts?: unknown[];
	dailyStats?: unknown[];
	uiPrefs?: unknown | null;
	srsReviewLogs?: unknown[];
	ghostReviews?: unknown[];
	errorBank?: unknown[];
	readingProgress?: unknown[];
}

export interface SyncRequest {
	sinceSeq: number;
	isGuestMerge?: boolean;
	deviceId?: string;
	changes: SyncPayload;
}

export interface SyncResponse {
	serverSeq: number;
	syncedAt: string;
	acceptedCounts: Record<string, number>;
	conflictCount: number;
	remoteChanges: SyncPayload;
	summary: UserStudySummary;
}

export interface SyncPullResponse {
	serverSeq: number;
	hasMore: boolean;
	syncedAt: string;
	payload: SyncPayload;
	summary: UserStudySummary;
}

// =============================================================================
// 12. Admin User Management, Learner Progress Inspection & Audit Logs
// =============================================================================

export interface AdminFsrsDistribution {
	newCards: number;
	learningCards: number;
	youngCards: number;
	matureCards: number;
	masteredCards: number;
	leechCards: number;
}

export interface AdminRoleStatusBreakdown {
	activeUsers: number;
	suspendedUsers: number;
	adminUsers: number;
	learnerUsers: number;
}

export interface AdminOverview {
	mode: AuthRuntimeMode;
	totalUsers: number;
	activeUsers7d: number;
	newRegistrations7d: number;
	activeAccountsCount: number;
	suspendedUsersCount: number;
	adminUsersCount: number;
	activeAdminsCount?: number;
	learnerUsersCount: number;
	totalSyncedSrsCards: number;
	totalSyncedNotebooks: number;
	totalKanjiCopySessions: number;
	totalJlptAttempts: number;
	masteryDistribution: MasteryVisualCounts;
	fsrsDistribution?: AdminFsrsDistribution;
	jlptDistribution: Record<string, number>;
	roleStatusBreakdown?: AdminRoleStatusBreakdown;
	billingEnabled?: boolean;
	planBreakdown?: AdminPlanBreakdown;
	aiCreditsTodayTotal?: number;
	aiCreditsMonthTotal?: number;
	aiBackendMode?: string;
	aiCacheEntries?: number;
	activeSessionsTotal?: number;
	generatedAt: string;
}

export interface AdminUserListItem extends AuthUser {
	suspendedReason?: string;
	lastActiveAt?: string | null;
	studySummary: UserStudySummary;
}

export type AdminUserRow = AdminUserListItem;

export interface AdminUserListResponse {
	items: AdminUserListItem[];
	total: number;
	page: number;
	pageSize: number;
	totalPages: number;
}

export interface AdminNotebookSummary {
	id: string;
	name: string;
	colorTag: string;
	cardCount: number;
	updatedAt: string;
}

export interface AdminKanjiLogSummary {
	id: string;
	kanji: string;
	status: string;
	completedCells: number;
	totalCells: number;
	stage3AvgAccuracy: number;
	updatedAt: string;
}

export interface AdminExamAttemptSummary {
	id: string;
	examId: string;
	examTitleVi?: string;
	jlptLevel: string;
	status: string;
	totalScore: number;
	maxScore: number;
	passed: boolean;
	submittedAt?: string | null;
	updatedAt: string;
}

export interface AdminDailyStatPoint {
	studyDateLocal: string;
	completedCount: number;
	correctCount: number;
	targetCount: number;
	durationSeconds: number;
}

export interface AdminSrsCardPreview {
	id: string;
	targetType: string;
	headword: string;
	reading: string;
	meaningVi: string;
	jlptLevel?: string;
	state: number;
	stability: number;
	reps: number;
	lapses: number;
	isLeech: boolean;
	dueAt: string;
}

export type AdminAuditAction =
	| 'system.bootstrap_admin'
	| 'user.create'
	| 'user.update'
	| 'user.role_change'
	| 'user.suspend'
	| 'user.activate'
	| 'user.reactivate'
	| 'user.password_reset'
	| 'user.delete'
	| 'billing.toggle_enabled'
	| 'billing.config_update'
	| 'user.plan_change'
	| 'billing.code_create'
	| 'billing.code_revoke'
	| 'ai.cache_purge'
	| 'system.config_update';

export interface AdminAuditLogEntry {
	id: string;
	actorUserId?: string;
	actorName: string;
	actorEmail: string;
	action: AdminAuditAction | string;
	targetUserId?: string;
	targetName: string;
	targetEmail: string;
	summaryVi: string;
	reasonVi?: string;
	metadataJson?: string;
	clientIp?: string;
	createdAt: string;
}

export interface AdminAuditLogListResponse {
	items: AdminAuditLogEntry[];
	total: number;
	page: number;
	pageSize: number;
	totalPages: number;
}

export interface AdminUserDetail {
	user: AdminUserListItem;
	activeSessionsCount: number;
	masteryCounts: MasteryVisualCounts;
	activeGhostCount: number;
	activeLeechCount: number;
	notebooks: AdminNotebookSummary[];
	recentCards: AdminSrsCardPreview[];
	kanjiCopyLogs: AdminKanjiLogSummary[];
	examAttempts: AdminExamAttemptSummary[];
	dailyStats14d: AdminDailyStatPoint[];
	recentAuditLogs: AdminAuditLogEntry[];
	billingEvents?: BillingEventItem[];
	aiCreditsToday?: number;
	aiCreditsMonth?: number;
}

export interface AdminCreateUserRequest {
	email: string;
	displayName: string;
	password: string;
	role: UserRole;
	targetJlptLevel?: JlptLevel | string;
}

export interface AdminUpdateUserRequest {
	displayName?: string;
	targetJlptLevel?: JlptLevel | string;
}

export interface AdminUpdateRoleRequest {
	role: UserRole;
	reasonVi?: string;
}

export interface AdminUpdateStatusRequest {
	status: AccountStatus;
	reasonVi?: string;
}

export interface AdminResetPasswordRequest {
	newPassword: string;
	reasonVi?: string;
}

export interface AdminUserFilterParams {
	q?: string;
	role?: UserRole | 'all' | '';
	status?: AccountStatus | 'all' | '';
	jlpt?: JlptLevel | 'all' | '';
	plan?: 'all' | '' | 'free' | 'pro' | 'pro_expiring' | 'pro_expired' | 'ultra';
	sort?: 'created_desc' | 'created_asc' | 'active_desc' | 'name_asc' | 'cards_desc' | string;
	page?: number;
	pageSize?: number;
}

export interface AdminAuditFilterParams {
	q?: string;
	action?: AdminAuditAction | 'all' | string;
	actorId?: string;
	targetId?: string;
	page?: number;
	pageSize?: number;
}

// =============================================================================
// 13. Free / Pro / Ultra (Vĩnh viễn) Billing, Entitlements & System Settings
// =============================================================================

export type PlanTier = 'free' | 'pro' | 'ultra';
export type EffectiveTier = 'guest' | PlanTier;
export type PlanStatus = 'active' | 'expired' | 'revoked';

export type FeatureKey =
	| 'cloudSync'
	| 'unlimitedSrs'
	| 'unlimitedNotebooks'
	| 'fsrsCustomRetention'
	| 'fullKnowledgeGraph'
	| 'unlimitedLeechClinic'
	| 'vacationFreeze'
	| 'byodUnlimited'
	| 'kanjiAllLevels'
	| 'kanjiPdfClean'
	| 'readingAllArticles'
	| 'readingShadowingSpeeds'
	| 'jlptAllExams'
	| 'translate5000Chars'
	| 'aiAllScenarios'
	| 'aiRegisterUnlimited'
	| 'aiSrsRecallUnlimited'
	| 'byokAi';

export interface PlanLimits {
	/** -1 = unlimited */
	maxSrsCards: number;
	maxNotebooks: number;
	aiCreditsDaily: number;
	aiCreditsMonthly: number;
	maxTranslateChars: number;
	kanjiPdfPagesDaily: number;
	leechSessionsWeekly: number;
	srsRecallSessionsWeekly: number;
	byodMaxEntries: number;
	readingArticlesVisible: number;
	jlptExamsPerLevel: number;
}

export interface TierPlansConfig {
	guest: PlanLimits;
	free: PlanLimits;
	pro: PlanLimits;
	ultra: PlanLimits;
}

export interface PricingDisplay {
	currency: string;
	proMonthlyVnd: number;
	proYearlyVnd: number;
	ultraLifetimeVnd: number;
	supportEmail?: string;
	supportUrl?: string;
	upgradeNoteVi?: string;
}

export interface BillingSettings {
	billingEnabled: boolean;
	freeModeBannerEnabled: boolean;
	freeModeBannerTextVi: string;
	freeModeGlobalAiDailyCap: number;
	maintenanceMode: boolean;
	maintenanceMessageVi: string;
	globalAnnouncementEnabled: boolean;
	globalAnnouncementTextVi: string;
	registrationEnabled: boolean;
	plans: TierPlansConfig;
	pricing: PricingDisplay;
}

export interface UsageSnapshot {
	aiCreditsToday: number;
	aiCreditsMonth: number;
	kanjiPdfPagesToday: number;
	leechSessionsWeek: number;
	srsRecallSessionsWeek: number;
}

export interface EffectiveEntitlements {
	billingEnabled: boolean;
	allAccessMode: boolean;
	configVersion: number;
	storedTier: EffectiveTier;
	storedPlanStatus: PlanStatus;
	planExpiresAt?: string | null;
	effectiveTier: EffectiveTier;
	features: Record<FeatureKey, boolean>;
	limits: PlanLimits;
	usage: UsageSnapshot;
	freeModeBannerEnabled: boolean;
	freeModeBannerTextVi?: string;
	maintenanceMode: boolean;
	maintenanceMessageVi?: string;
	globalAnnouncementEnabled: boolean;
	globalAnnouncementTextVi?: string;
	registrationEnabled: boolean;
}

export interface BillingPlansResponse {
	billingEnabled: boolean;
	allAccessMode: boolean;
	configVersion: number;
	freeModeBannerEnabled: boolean;
	freeModeBannerTextVi?: string;
	plans: TierPlansConfig;
	pricing: PricingDisplay;
}

export interface AdminPlanBreakdown {
	free: number;
	proActive: number;
	proExpired: number;
	ultra: number;
}

export interface AdminBillingSettingsResponse {
	configVersion: number;
	updatedAt: string;
	updatedBy?: string;
	settings: BillingSettings;
}

export interface AdminUpdateBillingSettingsRequest {
	billingEnabled?: boolean;
	freeModeBannerEnabled?: boolean;
	freeModeBannerTextVi?: string;
	freeModeGlobalAiDailyCap?: number;
	maintenanceMode?: boolean;
	maintenanceMessageVi?: string;
	globalAnnouncementEnabled?: boolean;
	globalAnnouncementTextVi?: string;
	registrationEnabled?: boolean;
	plans?: TierPlansConfig;
	pricing?: PricingDisplay;
	reasonVi?: string;
}

export interface AdminUpdateUserPlanRequest {
	planTier: PlanTier;
	planStatus?: PlanStatus;
	durationDays?: number;
	planExpiresAt?: string | null;
	note?: string;
	reasonVi?: string;
}

export interface BillingEventItem {
	id: string;
	userId?: string;
	userEmail: string;
	eventType: string;
	fromTier: string;
	toTier: string;
	provider: string;
	externalRef?: string;
	amountVnd: number;
	actorUserId?: string;
	actorEmail?: string;
	noteVi?: string;
	createdAt: string;
}

export interface RedemptionCodeItem {
	code: string;
	planTier: PlanTier;
	durationDays: number;
	maxUses: number;
	usedCount: number;
	noteVi?: string;
	expiresAt?: string | null;
	revokedAt?: string | null;
	createdBy?: string;
	createdAt: string;
}

export interface AdminCreateRedeemCodeRequest {
	code?: string;
	planTier: PlanTier;
	durationDays?: number;
	maxUses?: number;
	expiresAt?: string | null;
	noteVi?: string;
}

export interface RedeemCodeRequest {
	code: string;
}

export interface RedeemCodeResponse {
	ok: boolean;
	code: string;
	messageVi: string;
	user: AuthUser;
	entitlements?: EffectiveEntitlements;
}

export interface ByokVerifyRequest {
	apiKey?: string;
}

export interface ByokVerifyResponse {
	valid: boolean;
	backendMode: string;
	messageVi: string;
}

