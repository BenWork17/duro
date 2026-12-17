// Package contracts defines the canonical 1:1 JSON data contracts shared
// between apps/api (Go 1.24) and apps/web (Svelte 5 src/lib/types/contracts.ts).
package contracts

import "encoding/json"

// =============================================================================
// 1. Ruby & Furigana Primitives
// =============================================================================

// RubySegment represents an atomic text or Furigana-annotated span so Svelte 5
// can render <ruby class="duro-ruby"> directly without {@html} or client regex.
type RubySegment struct {
	Text     string `json:"t"`
	Furigana string `json:"f,omitempty"`
}

// PitchAccent describes mora-level pitch accent metadata (from Kanjium open data).
type PitchAccent struct {
	Kana          string `json:"kana"`
	DropAfterMora int    `json:"dropAfterMora"`
	PatternTag    string `json:"patternTag,omitempty"` // "heiban" | "atamadaka" | "nakadaka" | "odaka"
}

// =============================================================================
// 2. Dictionary: Vocabulary (VocabEntry)
// =============================================================================

type VocabExample struct {
	ID     string `json:"id,omitempty"`
	JpText string `json:"jpText,omitempty"`
	JpRuby string `json:"jpRuby"`
	ViText string `json:"viText"`
}

type VocabSense struct {
	Index        int            `json:"index"`
	PosTagsVi    []string       `json:"posTagsVi,omitempty"`
	GlossesVi    []string       `json:"glossesVi"`
	GlossesEn    []string       `json:"glossesEn,omitempty"`
	UsageNoteVi  string         `json:"usageNoteVi,omitempty"`
	FieldTagVi   string         `json:"fieldTagVi,omitempty"`
	Examples     []VocabExample `json:"examples,omitempty"`
}

type KanjiMiniCard struct {
	Char           string `json:"char"`
	SinoVietnamese string `json:"sinoVietnamese"`
	MeaningVi      string `json:"meaningVi"`
	JlptLevel      string `json:"jlptLevel,omitempty"`
	StrokeCount    int    `json:"strokeCount"`
}

type VocabRelation struct {
	EntryID        string `json:"entryId,omitempty"`
	Headword       string `json:"headword"`
	KanaReading    string `json:"kanaReading"`
	SinoVietnamese string `json:"sinoVietnamese,omitempty"`
	ShortGlossVi   string `json:"shortGlossVi"`
	RelationNoteVi string `json:"relationNoteVi,omitempty"`
}

type VocabEntry struct {
	ID               string            `json:"id"`
	KanjiHeadword    string            `json:"kanjiHeadword"`
	KanaReading      string            `json:"kanaReading"`
	Romaji           string            `json:"romaji,omitempty"`
	RubyNotation     string            `json:"rubyNotation"`
	RubySegments     []RubySegment     `json:"rubySegments,omitempty"`
	SinoVietnamese   string            `json:"sinoVietnamese,omitempty"`
	JlptLevel        string            `json:"jlptLevel,omitempty"`
	FreqRank         int               `json:"freqRank,omitempty"`
	PosTags          []string          `json:"posTags,omitempty"`
	PosGroup         string            `json:"posGroup,omitempty"` // "godan" | "ichidan" | "suru" | "kuru" | "adj-i" | "adj-na" | "noun" | "other"
	PosLabelsVi      []string          `json:"posLabelsVi,omitempty"`
	PitchAccents     []PitchAccent     `json:"pitchAccents,omitempty"`
	SensesVi         []VocabSense      `json:"sensesVi"`
	SensesJa         []string          `json:"sensesJa,omitempty"`
	KanjiBreakdown   []KanjiMiniCard   `json:"kanjiBreakdown,omitempty"`
	Conjugations     []ConjugationForm `json:"conjugations,omitempty"`
	TransitivityPair *VocabRelation    `json:"transitivityPair,omitempty"`
	Synonyms         []VocabRelation   `json:"synonyms,omitempty"`
	Antonyms         []VocabRelation   `json:"antonyms,omitempty"`
	Collocations     []string          `json:"collocations,omitempty"`
}

// =============================================================================
// 3. Dictionary & Studio: Kanji & KanjiVG Vectors (KanjiEntry, KanjiVGData)
// =============================================================================

type Point2D struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

type KanjiStrokeVector struct {
	Index         int       `json:"index"`
	SvgPath       string    `json:"svgPath"`
	Points32      []Point2D `json:"points32"`
	ArcLength     float64   `json:"arcLength"`
	HasHaneHook   bool      `json:"hasHaneHook"`
	CornerIndices []int     `json:"cornerIndices,omitempty"`
	PartGroup     string    `json:"partGroup,omitempty"` // "radical" | "phonetic" | "other"
}

type KanjiVGData struct {
	Char        string              `json:"char"`
	UnicodeHex  string              `json:"unicodeHex"`
	ViewBoxSize int                 `json:"viewBoxSize"` // Canonical 109 (KanjiVG 0..109)
	StrokeCount int                 `json:"strokeCount"`
	Strokes     []KanjiStrokeVector `json:"strokes"`
}

type KanjiComponent struct {
	Part      string `json:"part"`
	Role      string `json:"role,omitempty"` // "radical" | "phonetic" | "semantic"
	SinoVi    string `json:"sinoVi,omitempty"`
	MeaningVi string `json:"meaningVi"`
}

type PhoneticFamilyRef struct {
	ClusterID       string   `json:"clusterId"`
	PhoneticRoot    string   `json:"phoneticRoot"`
	RootSinoVi      string   `json:"rootSinoVi"`
	PrimaryOnyomi   string   `json:"primaryOnyomi"`
	RuleSummaryVi   string   `json:"ruleSummaryVi"`
	SiblingChars    []string `json:"siblingChars"`
}

type KanjiCompoundItem struct {
	VocabID        string `json:"vocabId,omitempty"`
	Word           string `json:"word"`
	ReadingHira    string `json:"readingHira"`
	RubyNotation   string `json:"rubyNotation"`
	SinoVietnamese string `json:"sinoVietnamese,omitempty"`
	MeaningVi      string `json:"meaningVi"`
	JlptLevel      string `json:"jlptLevel,omitempty"`
	ClozePrompt    string `json:"clozePrompt,omitempty"` // Used for Stage 3 Blind Copybook (e.g. "[ ? ] 強")
}

type KanjiCompoundGroup struct {
	ReadingType string              `json:"readingType"` // "onyomi" | "kunyomi" | "special"
	Reading     string              `json:"reading"`
	Items       []KanjiCompoundItem `json:"items"`
}

type ConfusableKanjiPair struct {
	TwinChar       string `json:"twinChar"`
	TwinSinoVi     string `json:"twinSinoVi"`
	TwinMeaningVi  string `json:"twinMeaningVi"`
	DistinctionTip string `json:"distinctionTip"`
}

type KanjiEntry struct {
	Char               string                `json:"char"`
	UnicodeHex         string                `json:"unicodeHex,omitempty"`
	SinoVietnamese     string                `json:"sinoVietnamese"`
	MeaningVi          string                `json:"meaningVi"`
	Onyomi             []string              `json:"onyomi,omitempty"`
	Kunyomi            []string              `json:"kunyomi,omitempty"`
	JlptLevel          string                `json:"jlptLevel,omitempty"`
	StrokeCount        int                   `json:"strokeCount"`
	FreqRank           int                   `json:"freqRank,omitempty"`
	Radical            string                `json:"radical,omitempty"`
	RadicalNumber      int                   `json:"radicalNumber,omitempty"`
	RadicalNameVi      string                `json:"radicalNameVi,omitempty"`
	Components         []KanjiComponent      `json:"components,omitempty"`
	PhoneticFamily     *PhoneticFamilyRef    `json:"phoneticFamily,omitempty"`
	MnemonicVi         string                `json:"mnemonicVi,omitempty"`
	CompoundsByReading []KanjiCompoundGroup  `json:"compoundsByReading,omitempty"`
	ConfusableTwins    []ConfusableKanjiPair `json:"confusableTwins,omitempty"`
	KanjiVG            *KanjiVGData          `json:"kanjiVg,omitempty"`
}

type Radical214 struct {
	Number      int      `json:"number"`
	Char        string   `json:"char"`
	Variants    []string `json:"variants,omitempty"`
	StrokeCount int      `json:"strokeCount"`
	SinoVi      string   `json:"sinoVi"`
	NameVi      string   `json:"nameVi"`
	SampleKanji []string `json:"sampleKanji,omitempty"`
}

// =============================================================================
// 4. Dictionary: Grammar, Contrast Matrix & Example Sentences
// =============================================================================

type GrammarExample struct {
	JpRuby string `json:"jpRuby"`
	ViText string `json:"viText"`
	NoteVi string `json:"noteVi,omitempty"`
}

type GrammarRelatedRef struct {
	GrammarID      string `json:"grammarId"`
	Title          string `json:"title"`
	ShortNuanceVi  string `json:"shortNuanceVi"`
}

type GrammarEntry struct {
	ID                string              `json:"id"`
	Title             string              `json:"title"`
	RubyTitle         string              `json:"rubyTitle,omitempty"`
	JlptLevel         string              `json:"jlptLevel"`
	FunctionAxis      string              `json:"functionAxis,omitempty"`
	FunctionLabelVi   string              `json:"functionLabelVi,omitempty"`
	Register          string              `json:"register,omitempty"` // "casual" | "polite" | "formal" | "written" | "all"
	FormationRules    []string            `json:"formationRules"`
	MeaningVi         string              `json:"meaningVi"`
	ExplanationVi     string              `json:"explanationVi"`
	CommonMistakeVi   string              `json:"commonMistakeVi,omitempty"`
	Examples          []GrammarExample    `json:"examples"`
	ContrastClusterID string              `json:"contrastClusterId,omitempty"`
	RelatedPatterns   []GrammarRelatedRef `json:"relatedPatterns,omitempty"`
}

type GrammarContrastItem struct {
	GrammarID       string            `json:"grammarId"`
	Pattern         string            `json:"pattern"`
	JlptLevel       string            `json:"jlptLevel"`
	CoreNuanceVi    string            `json:"coreNuanceVi"`
	DimensionValues map[string]string `json:"dimensionValues"`
	SampleJpRuby    string            `json:"sampleJpRuby"`
	SampleVi        string            `json:"sampleVi"`
}

type GrammarContrastCluster struct {
	ID                string                `json:"id"`
	AxisCode          string                `json:"axisCode"`
	AxisTitleVi       string                `json:"axisTitleVi"`
	SummaryVi         string                `json:"summaryVi"`
	DimensionLabelsVi []string              `json:"dimensionLabelsVi"`
	Items             []GrammarContrastItem `json:"items"`
}

type ExampleSentence struct {
	ID            string `json:"id"`
	JpText        string `json:"jpText"`
	JpRuby        string `json:"jpRuby"`
	ViText        string `json:"viText"`
	Romaji        string `json:"romaji,omitempty"`
	JlptLevel     string `json:"jlptLevel,omitempty"`
	Source        string `json:"source,omitempty"` // "tatoeba" | "duro_curated"
	HighlightTerm string `json:"highlightTerm,omitempty"`
}

// =============================================================================
// 5. Search & Morphology (SearchResponse, Deinflection, 15-Form, Kagome NLP)
// =============================================================================

type DeinflectionStep struct {
	FromSurface string `json:"fromSurface"`
	ToSurface   string `json:"toSurface"`
	RuleKey     string `json:"ruleKey"`
	RuleLabelVi string `json:"ruleLabelVi"`
}

type DeinflectionChain struct {
	Surface         string             `json:"surface"`
	MatchedBaseForm string             `json:"matchedBaseForm"`
	KanaReading     string             `json:"kanaReading,omitempty"`
	DictEntryID     string             `json:"dictEntryId,omitempty"`
	PosGroup        string             `json:"posGroup,omitempty"`
	ChainVi         []string           `json:"chainVi"`
	Steps           []DeinflectionStep `json:"steps,omitempty"`
}

type SearchResponse struct {
	Query            string             `json:"query"`
	Tab              string             `json:"tab"`       // "vocab" | "kanji" | "grammar" | "examples" | "jaja"
	Direction        string             `json:"direction"` // "auto" | "javi" | "vija"
	DetectedScript   string             `json:"detectedScript,omitempty"`
	RomajiConverted  string             `json:"romajiConverted,omitempty"`
	DeinflectionHint *DeinflectionChain `json:"deinflectionHint,omitempty"`
	TookMicroseconds int64              `json:"tookMicroseconds"`
	Total            int                `json:"total"`
	VocabItems       []VocabEntry       `json:"vocabItems,omitempty"`
	KanjiItems       []KanjiEntry       `json:"kanjiItems,omitempty"`
	GrammarItems     []GrammarEntry     `json:"grammarItems,omitempty"`
	ExampleItems     []ExampleSentence  `json:"exampleItems,omitempty"`
}

type OmniSuggestItem struct {
	ID               string `json:"id"`
	Type             string `json:"type"` // "vocab" | "kanji" | "grammar" | "example"
	Headword         string `json:"headword"`
	Reading          string `json:"reading"`
	SinoVietnamese   string `json:"sinoVietnamese,omitempty"`
	JlptLevel        string `json:"jlptLevel,omitempty"`
	ShortMeaningVi   string `json:"shortMeaningVi"`
	DeinflectedLabel string `json:"deinflectedLabel,omitempty"`
}

type SuggestResponse struct {
	Query            string            `json:"query"`
	TookMicroseconds int64             `json:"tookMicroseconds"`
	Hits             []OmniSuggestItem `json:"hits"`
}

type ConjugationForm struct {
	FormKey      string `json:"formKey"`
	LabelJp      string `json:"labelJp"`
	LabelVi      string `json:"labelVi"`
	Surface      string `json:"surface"`
	ReadingHira  string `json:"readingHira"`
	RubyNotation string `json:"rubyNotation"`
	FormulaVi    string `json:"formulaVi,omitempty"`
}

type ConjugateRequest struct {
	Headword    string `json:"headword"`
	ReadingHira string `json:"readingHira"`
	PosGroup    string `json:"posGroup"` // "godan" | "ichidan" | "suru" | "kuru" | "adj-i" | "adj-na"
	PosTag      string `json:"posTag,omitempty"`
}

type ConjugateResponse struct {
	Headword    string            `json:"headword"`
	ReadingHira string            `json:"readingHira"`
	PosGroup    string            `json:"posGroup"`
	Forms       []ConjugationForm `json:"forms"`
}

type TokenizeRequest struct {
	Text               string `json:"text"`
	IncludeDictPreview bool   `json:"includeDictPreview,omitempty"`
}

type TokenInfo struct {
	Surface      string        `json:"surface"`
	BaseForm     string        `json:"baseForm"`
	ReadingHira  string        `json:"readingHira"`
	Romaji       string        `json:"romaji"`
	POS          string        `json:"pos"`
	RawPOS       []string      `json:"rawPos,omitempty"`
	RubyNotation string        `json:"rubyNotation"`
	RubySegments []RubySegment `json:"rubySegments,omitempty"`
	DictEntryID  string        `json:"dictEntryId,omitempty"`
	SinoVi       string        `json:"sinoVi,omitempty"`
	ShortGlossVi string        `json:"shortGlossVi,omitempty"`
}

type TokenizeResponse struct {
	CharCount        int         `json:"charCount"`
	TookMicroseconds int64       `json:"tookMicroseconds"`
	FullRubyNotation string      `json:"fullRubyNotation"`
	FullRomaji       string      `json:"fullRomaji"`
	Tokens           []TokenInfo `json:"tokens"`
}

// =============================================================================
// 6. Vietnamese Name -> Katakana Converter
// =============================================================================

type NameConvertRequest struct {
	FullName string `json:"fullName"`
}

type NameSyllableMapping struct {
	SyllableVi string `json:"syllableVi"`
	Katakana   string `json:"katakana"`
	Hiragana   string `json:"hiragana"`
	Romaji     string `json:"romaji"`
}

type KanjiNameSuggestion struct {
	SyllableVi     string `json:"syllableVi"`
	Kanji          string `json:"kanji"`
	SinoVietnamese string `json:"sinoVietnamese"`
	ReadingKana    string `json:"readingKana"`
	MeaningVi      string `json:"meaningVi"`
}

type NameConvertResponse struct {
	OriginalName     string                `json:"originalName"`
	NormalizedVi     string                `json:"normalizedVi"`
	Katakana         string                `json:"katakana"`       // e.g. "グエン・ミン・トゥアン"
	KatakanaSpaced   string                `json:"katakanaSpaced"` // e.g. "グエン ミン トゥアン"
	Hiragana         string                `json:"hiragana"`
	Romaji           string                `json:"romaji"`
	Syllables        []NameSyllableMapping `json:"syllables"`
	KanjiSuggestions []KanjiNameSuggestion `json:"kanjiSuggestions,omitempty"`
}

// =============================================================================
// 7. Duro AI Sensei (Micro-Tutor, Roleplay, 3-Layer Register & SRS Recall)
// =============================================================================

type AIExplainRequest struct {
	Mode             string `json:"mode"` // "micro_tutor" | "register_check" | "deep_translate"
	TargetType       string `json:"targetType,omitempty"`
	TargetID         string `json:"targetId,omitempty"`
	TargetText       string `json:"targetText"`
	PromptChipID     string `json:"promptChipId,omitempty"`
	CustomQuestionVi string `json:"customQuestionVi,omitempty"`
	UserJlptLevel    string `json:"userJlptLevel,omitempty"`
}

type AIChatMessage struct {
	Role        string `json:"role"` // "user" | "assistant"
	ContentRuby string `json:"contentRuby"`
}

type AIMissionItem struct {
	ID          string `json:"id"`
	LabelVi     string `json:"labelVi"`
	IsCompleted bool   `json:"isCompleted"`
}

type AIChatRequest struct {
	Mode          string          `json:"mode"` // "roleplay" | "srs_recall" | "free_tutor"
	ScenarioID    string          `json:"scenarioId,omitempty"`
	UserJlptLevel string          `json:"userJlptLevel,omitempty"`
	UserMessage   string          `json:"userMessage"`
	History       []AIChatMessage `json:"history,omitempty"`
	Missions      []AIMissionItem `json:"missions,omitempty"`
	SrsTargetIDs  []string        `json:"srsTargetIds,omitempty"`
}

type AIGrammarFix struct {
	HasError          bool   `json:"hasError"`
	CorrectedRubyText string `json:"correctedRubyText,omitempty"`
	ShortReasonVi     string `json:"shortReasonVi,omitempty"`
}

type AIRegisterVariant struct {
	Register         string `json:"register"` // "tameguchi" | "teineigo" | "keigo"
	LabelVi          string `json:"labelVi"`
	JapaneseRubyText string `json:"japaneseRubyText"`
	NuanceNoteVi     string `json:"nuanceNoteVi"`
}

type AISuggestedReply struct {
	Level            string `json:"level"` // "basic" | "standard" | "native"
	LabelVi          string `json:"labelVi"`
	JapaneseRubyText string `json:"japaneseRubyText"`
}

// AIStreamEvent is emitted over application/x-ndjson in 3 phases:
// turn_evaluation -> reply_delta -> turn_metadata (plus demo_notice / error).
type AIStreamEvent struct {
	Type                string              `json:"type"`
	BackendMode         string              `json:"backendMode,omitempty"` // "local_demo" | "gemini_developer_api" | "vertex_ai_express"
	CacheHit            bool                `json:"cacheHit,omitempty"`
	DeltaText           string              `json:"deltaText,omitempty"`
	GrammarFix          *AIGrammarFix       `json:"grammarFix,omitempty"`
	NaturalnessScore    *int                `json:"naturalnessScore,omitempty"`
	RegisterVariants    []AIRegisterVariant `json:"registerVariants,omitempty"`
	CompletedMissionIDs []string            `json:"completedMissionIds,omitempty"`
	MatchedSrsTargetIDs []string            `json:"matchedSrsTargetIds,omitempty"`
	TranslationVi       string              `json:"translationVi,omitempty"`
	SuggestedReplies    []AISuggestedReply  `json:"suggestedReplies,omitempty"`
	FollowUpChips       []string            `json:"followUpChips,omitempty"`
	ReferencedDictIDs   []string            `json:"referencedDictIds,omitempty"`
	ErrorCode           string              `json:"errorCode,omitempty"`
	DetailVi            string              `json:"detailVi,omitempty"`
}

// =============================================================================
// 8. Reading News & JLPT CBT Mock Exams
// =============================================================================

type ReadingSentence struct {
	Index        int           `json:"index"`
	JpRuby       string        `json:"jpRuby"`
	RubySegments []RubySegment `json:"rubySegments,omitempty"`
	ViText       string        `json:"viText"`
	AudioStartMs int           `json:"audioStartMs,omitempty"`
}

type ReadingArticle struct {
	ID               string            `json:"id"`
	Slug             string            `json:"slug"`
	DifficultyTier   string            `json:"difficultyTier"` // "easy" | "hard"
	JlptLevel        string            `json:"jlptLevel"`
	CategoryVi       string            `json:"categoryVi"`
	TitleRuby        string            `json:"titleRuby"`
	TitleVi          string            `json:"titleVi"`
	SummaryVi        string            `json:"summaryVi"`
	ImageURL         string            `json:"imageUrl,omitempty"`
	ImageAltVi       string            `json:"imageAltVi,omitempty"`
	ImageCaptionJp   string            `json:"imageCaptionJp,omitempty"`
	ImageCaptionVi   string            `json:"imageCaptionVi,omitempty"`
	EstimatedMinutes int               `json:"estimatedMinutes"`
	PublishedAt      string            `json:"publishedAt"`
	Sentences        []ReadingSentence `json:"sentences"`
	KeyVocabIDs      []string          `json:"keyVocabIds,omitempty"`
	KeyGrammarIDs    []string          `json:"keyGrammarIds,omitempty"`
}

type JlptOption struct {
	ID       string `json:"id"` // "A" | "B" | "C" | "D"
	TextRuby string `json:"textRuby"`
}

type JlptQuestion struct {
	ID              string       `json:"id"`
	Number          int          `json:"number"`
	SkillType       string       `json:"skillType"` // "moji_goi" | "bunpou" | "dokkai" | "choukai"
	PassageRuby     string       `json:"passageRuby,omitempty"`
	AudioURL        string       `json:"audioUrl,omitempty"`
	TranscriptRuby  string       `json:"transcriptRuby,omitempty"`
	PromptRuby      string       `json:"promptRuby"`
	Options         []JlptOption `json:"options"`
	CorrectOptionID string       `json:"correctOptionId"`
	ExplanationVi   string       `json:"explanationVi"`
	Points          int          `json:"points"`
	RelatedEntryIDs []string     `json:"relatedEntryIds,omitempty"`
}

type JlptSection struct {
	ID              string         `json:"id"`
	TitleVi         string         `json:"titleVi"`
	SkillCategory   string         `json:"skillCategory"` // "language_knowledge" | "reading" | "listening"
	DurationMinutes int            `json:"durationMinutes"`
	MaxScore        int            `json:"maxScore"`
	MinPassScore    int            `json:"minPassScore"` // Cutoff score ("điểm liệt")
	Questions       []JlptQuestion `json:"questions"`
}

type JlptExam struct {
	ID              string        `json:"id"`
	ExamType        string        `json:"examType"` // "JLPT" | "JFT_BASIC"
	Level           string        `json:"level"`    // "N5" | "N4" | "N3" | "N2" | "N1" | "A2"
	TitleVi         string        `json:"titleVi"`
	DurationMinutes int           `json:"durationMinutes"`
	TotalMaxScore   int           `json:"totalMaxScore"`
	PassTotalScore  int           `json:"passTotalScore"`
	Sections        []JlptSection `json:"sections"`
}

// =============================================================================
// 9. Health & RFC 9457 Problem Details
// =============================================================================

type HealthStatusResponse struct {
	Status         string `json:"status"`
	Version        string `json:"version"`
	AIBackendMode  string `json:"aiBackendMode"`
	DictReady      bool   `json:"dictReady"`
	TokenizerReady bool   `json:"tokenizerReady"`
	AuthReady      bool   `json:"authReady"`
}

type ProblemDetail struct {
	Type              string `json:"type"`
	Title             string `json:"title"`
	Status            int    `json:"status"`
	Code              string `json:"code"`
	DetailVi          string `json:"detailVi"`
	RetryAfterSeconds int    `json:"retryAfterSeconds,omitempty"`
	RequestID         string `json:"requestId,omitempty"`
}

// =============================================================================
// 10. Auth & Google OAuth 2.0 PKCE Contracts
// =============================================================================

type AuthUser struct {
	ID              string   `json:"id"`
	Email           string   `json:"email"`
	DisplayName     string   `json:"displayName"`
	AvatarURL       string   `json:"avatarUrl,omitempty"`
	Role            string   `json:"role"`            // "user" | "admin"
	Status          string   `json:"status"`          // "active" | "suspended"
	TargetJlptLevel string   `json:"targetJlptLevel"` // "N5".."N1"
	AuthProviders   []string `json:"authProviders"`   // ["password"] | ["google"] | ["demo"]
	EmailVerified   bool     `json:"emailVerified"`
	PlanTier        string   `json:"planTier"`                // "free" | "pro" | "ultra"
	PlanStatus      string   `json:"planStatus"`              // "active" | "expired" | "revoked"
	PlanStartedAt   string   `json:"planStartedAt,omitempty"` // ISO-8601 UTC
	PlanExpiresAt   string   `json:"planExpiresAt,omitempty"` // ISO-8601 UTC (empty for free / ultra lifetime)
	PlanSource      string   `json:"planSource,omitempty"`    // "system" | "admin_grant" | "redeem_code" | "payment"
	PlanGrantedBy   string   `json:"planGrantedBy,omitempty"`
	PlanNote        string   `json:"planNote,omitempty"`
	LastLoginAt     string   `json:"lastLoginAt,omitempty"`
	LastSyncAt      string   `json:"lastSyncAt,omitempty"`
	SyncSeq         int64    `json:"syncSeq"`
	CreatedAt       string   `json:"createdAt"`
	UpdatedAt       string   `json:"updatedAt"`
}

type GoogleOAuthStatusResponse struct {
	Enabled    bool   `json:"enabled"`
	Configured bool   `json:"configured"`
	Provider   string `json:"provider"` // "google"
	ReasonVi   string `json:"reasonVi,omitempty"`
}

type AuthPublicConfigResponse struct {
	AuthMode            string                    `json:"authMode"` // "cloud_api"
	PasswordMinLength   int                       `json:"passwordMinLength"`
	GoogleOAuth         GoogleOAuthStatusResponse `json:"googleOAuth"`
	DemoAdminEnabled    bool                      `json:"demoAdminEnabled"`
	DemoAdminEmail      string                    `json:"demoAdminEmail,omitempty"`
	RegistrationEnabled bool                      `json:"registrationEnabled"`
}

// AuthSessionStatusResponse is returned with 200 OK by GET /api/v1/auth/session
// for both authenticated users and anonymous Guests (user: null) so App Shell boot
// never triggers HTTP 401 errors in browser consoles or E2E runtime monitors.
type AuthSessionStatusResponse struct {
	Authenticated      bool                      `json:"authenticated"`
	User               *AuthUser                 `json:"user"`
	SessionExpiresAt   string                    `json:"sessionExpiresAt,omitempty"`
	AuthMode           string                    `json:"authMode"` // "cloud_api"
	PasswordMinLength  int                       `json:"passwordMinLength"`
	GoogleOAuth        GoogleOAuthStatusResponse `json:"googleOAuth"`
	GoogleOAuthEnabled bool                      `json:"googleOAuthEnabled"`
	DemoAdminAvailable bool                      `json:"demoAdminAvailable"`
	DemoAdminEnabled   bool                      `json:"demoAdminEnabled"`
	DemoAdminEmail     string                    `json:"demoAdminEmail,omitempty"`
	Entitlements       *EffectiveEntitlements    `json:"entitlements,omitempty"`
}

type AuthRegisterRequest struct {
	Email           string `json:"email"`
	Password        string `json:"password"`
	DisplayName     string `json:"displayName"`
	TargetJlptLevel string `json:"targetJlptLevel,omitempty"`
}

type AuthLoginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

type AuthUpdateProfileRequest struct {
	DisplayName     *string `json:"displayName,omitempty"`
	TargetJlptLevel *string `json:"targetJlptLevel,omitempty"`
	AvatarURL       *string `json:"avatarUrl,omitempty"`
}

type AuthChangePasswordRequest struct {
	CurrentPassword string `json:"currentPassword"`
	NewPassword     string `json:"newPassword"`
}

type AuthOAuthExchangeRequest struct {
	Ticket string `json:"ticket"`
}

type AuthSessionResponse struct {
	User         AuthUser `json:"user"`
	SessionToken string   `json:"sessionToken"`
	ExpiresAt    string   `json:"expiresAt"`
}

type AuthMeResponse struct {
	User             AuthUser               `json:"user"`
	SessionExpiresAt string                 `json:"sessionExpiresAt"`
	Entitlements     *EffectiveEntitlements `json:"entitlements,omitempty"`
}

// =============================================================================
// 11. 2-Way Cloud Sync & Guest Merge Contracts
// =============================================================================

type MasteryVisualCounts struct {
	Unseen     int `json:"unseen"`
	Learning   int `json:"learning"`
	Memorizing int `json:"memorizing"`
	FadingDue  int `json:"fading_due"`
	Mastered   int `json:"mastered"`
}

type UserStudySummary struct {
	TotalCards         int                 `json:"totalCards"`
	NewCards           int                 `json:"newCards"`
	LearningCards      int                 `json:"learningCards"`
	YoungCards         int                 `json:"youngCards"`
	MatureCards        int                 `json:"matureCards"`
	MasteredCards      int                 `json:"masteredCards"`
	DueCards           int                 `json:"dueCards"`
	LeechCards         int                 `json:"leechCards"`
	RetentionPct       int                 `json:"retentionPct"`
	MasteryCounts      MasteryVisualCounts `json:"masteryCounts"`
	NotebooksCount     int                 `json:"notebooksCount"`
	NotebookItemsCount int                 `json:"notebookItemsCount"`
	KanjiSessionsCount int                 `json:"kanjiSessionsCount"`
	KanjiAvgAccuracy   float64             `json:"kanjiAvgAccuracy"`
	JlptAttemptsCount  int                 `json:"jlptAttemptsCount"`
	JlptBestScore      int                 `json:"jlptBestScore"`
	StreakDays         int                 `json:"streakDays"`
	LastStudyDateLocal string              `json:"lastStudyDateLocal,omitempty"`
	TotalStudySeconds  int                 `json:"totalStudySeconds"`
	UpdatedAt          string              `json:"updatedAt"`
}

type SyncPayload struct {
	SrsCards        []json.RawMessage `json:"srsCards,omitempty"`
	Notebooks       []json.RawMessage `json:"notebooks,omitempty"`
	NotebookItems   []json.RawMessage `json:"notebookItems,omitempty"`
	KanjiCopyLogs   []json.RawMessage `json:"kanjiCopyLogs,omitempty"`
	ExamAttempts    []json.RawMessage `json:"examAttempts,omitempty"`
	DailyStats      []json.RawMessage `json:"dailyStats,omitempty"`
	UIPrefs         *json.RawMessage  `json:"uiPrefs,omitempty"`
	SrsReviewLogs   []json.RawMessage `json:"srsReviewLogs,omitempty"`
	GhostReviews    []json.RawMessage `json:"ghostReviews,omitempty"`
	ErrorBank       []json.RawMessage `json:"errorBank,omitempty"`
	ReadingProgress []json.RawMessage `json:"readingProgress,omitempty"`
}

type SyncRequest struct {
	SinceSeq     int64       `json:"sinceSeq"`
	IsGuestMerge bool        `json:"isGuestMerge,omitempty"`
	DeviceID     string      `json:"deviceId,omitempty"`
	Changes      SyncPayload `json:"changes"`
}

type SyncResponse struct {
	ServerSeq      int64            `json:"serverSeq"`
	SyncedAt       string           `json:"syncedAt"`
	AcceptedCounts map[string]int   `json:"acceptedCounts"`
	ConflictCount  int              `json:"conflictCount"`
	RemoteChanges  SyncPayload      `json:"remoteChanges"`
	Summary        UserStudySummary `json:"summary"`
}

type SyncPullResponse struct {
	ServerSeq int64            `json:"serverSeq"`
	HasMore   bool             `json:"hasMore"`
	SyncedAt  string           `json:"syncedAt"`
	Payload   SyncPayload      `json:"payload"`
	Summary   UserStudySummary `json:"summary"`
}

// =============================================================================
// 12. Admin User Management, Progress Inspection & Audit Contracts
// =============================================================================

type AdminFsrsDistribution struct {
	NewCards      int `json:"newCards"`
	LearningCards int `json:"learningCards"`
	YoungCards    int `json:"youngCards"`
	MatureCards   int `json:"matureCards"`
	MasteredCards int `json:"masteredCards"`
	LeechCards    int `json:"leechCards"`
}

type AdminRoleStatusBreakdown struct {
	ActiveUsers    int `json:"activeUsers"`
	SuspendedUsers int `json:"suspendedUsers"`
	AdminUsers     int `json:"adminUsers"`
	LearnerUsers   int `json:"learnerUsers"`
}

type AdminOverview struct {
	Mode                   string                    `json:"mode"` // "cloud_api"
	TotalUsers             int                       `json:"totalUsers"`
	ActiveUsers7d          int                       `json:"activeUsers7d"`
	NewRegistrations7d     int                       `json:"newRegistrations7d"`
	ActiveAccountsCount    int                       `json:"activeAccountsCount"`
	SuspendedUsersCount    int                       `json:"suspendedUsersCount"`
	AdminUsersCount        int                       `json:"adminUsersCount"`
	ActiveAdminsCount      int                       `json:"activeAdminsCount"`
	LearnerUsersCount      int                       `json:"learnerUsersCount"`
	TotalSyncedSrsCards    int                       `json:"totalSyncedSrsCards"`
	TotalSyncedNotebooks   int                       `json:"totalSyncedNotebooks"`
	TotalKanjiCopySessions int                       `json:"totalKanjiCopySessions"`
	TotalJlptAttempts      int                       `json:"totalJlptAttempts"`
	MasteryDistribution    MasteryVisualCounts       `json:"masteryDistribution"`
	FsrsDistribution       AdminFsrsDistribution     `json:"fsrsDistribution"`
	JlptDistribution       map[string]int            `json:"jlptDistribution"` // N5..N1 -> count
	RoleStatusBreakdown    *AdminRoleStatusBreakdown `json:"roleStatusBreakdown,omitempty"`
	BillingEnabled         bool                      `json:"billingEnabled"`
	PlanBreakdown          *AdminPlanBreakdown       `json:"planBreakdown,omitempty"`
	AiCreditsTodayTotal    int                       `json:"aiCreditsTodayTotal"`
	AiCreditsMonthTotal    int                       `json:"aiCreditsMonthTotal"`
	AiBackendMode          string                    `json:"aiBackendMode,omitempty"`
	AiCacheEntries         int                       `json:"aiCacheEntries"`
	ActiveSessionsTotal    int                       `json:"activeSessionsTotal"`
	GeneratedAt            string                    `json:"generatedAt"`
}

type AdminUserListItem struct {
	AuthUser
	SuspendedReason string           `json:"suspendedReason,omitempty"`
	LastActiveAt    string           `json:"lastActiveAt,omitempty"`
	StudySummary    UserStudySummary `json:"studySummary"`
}

type AdminUserListResponse struct {
	Items      []AdminUserListItem `json:"items"`
	Total      int                 `json:"total"`
	Page       int                 `json:"page"`
	PageSize   int                 `json:"pageSize"`
	TotalPages int                 `json:"totalPages"`
}

type AdminNotebookSummary struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	ColorTag  string `json:"colorTag"`
	CardCount int    `json:"cardCount"`
	UpdatedAt string `json:"updatedAt"`
}

type AdminKanjiLogSummary struct {
	ID                string  `json:"id"`
	Kanji             string  `json:"kanji"`
	Status            string  `json:"status"`
	CompletedCells    int     `json:"completedCells"`
	TotalCells        int     `json:"totalCells"`
	Stage3AvgAccuracy float64 `json:"stage3AvgAccuracy"`
	UpdatedAt         string  `json:"updatedAt"`
}

type AdminExamAttemptSummary struct {
	ID          string `json:"id"`
	ExamID      string `json:"examId"`
	ExamTitleVi string `json:"examTitleVi,omitempty"`
	JlptLevel   string `json:"jlptLevel"`
	Status      string `json:"status"`
	TotalScore  int    `json:"totalScore"`
	MaxScore    int    `json:"maxScore"`
	Passed      bool   `json:"passed"`
	SubmittedAt string `json:"submittedAt,omitempty"`
	UpdatedAt   string `json:"updatedAt"`
}

type AdminDailyStatPoint struct {
	StudyDateLocal  string `json:"studyDateLocal"`
	CompletedCount  int    `json:"completedCount"`
	CorrectCount    int    `json:"correctCount"`
	TargetCount     int    `json:"targetCount"`
	DurationSeconds int    `json:"durationSeconds"`
}

type AdminSrsCardPreview struct {
	ID         string  `json:"id"`
	TargetType string  `json:"targetType"`
	Headword   string  `json:"headword"`
	Reading    string  `json:"reading"`
	MeaningVi  string  `json:"meaningVi"`
	JlptLevel  string  `json:"jlptLevel,omitempty"`
	State      int     `json:"state"`
	Stability  float64 `json:"stability"`
	Reps       int     `json:"reps"`
	Lapses     int     `json:"lapses"`
	IsLeech    bool    `json:"isLeech"`
	DueAt      string  `json:"dueAt"`
}

type AdminAuditLogEntry struct {
	ID           string `json:"id"`
	ActorUserID  string `json:"actorUserId,omitempty"`
	ActorName    string `json:"actorName"`
	ActorEmail   string `json:"actorEmail"`
	Action       string `json:"action"`
	TargetUserID string `json:"targetUserId,omitempty"`
	TargetName   string `json:"targetName"`
	TargetEmail  string `json:"targetEmail"`
	SummaryVi    string `json:"summaryVi"`
	ReasonVi     string `json:"reasonVi,omitempty"`
	MetadataJSON string `json:"metadataJson,omitempty"`
	ClientIP     string `json:"clientIp,omitempty"`
	CreatedAt    string `json:"createdAt"`
}

type AdminUserDetail struct {
	User                AdminUserListItem         `json:"user"`
	ActiveSessionsCount int                       `json:"activeSessionsCount"`
	MasteryCounts       MasteryVisualCounts       `json:"masteryCounts"`
	ActiveGhostCount    int                       `json:"activeGhostCount"`
	ActiveLeechCount    int                       `json:"activeLeechCount"`
	Notebooks           []AdminNotebookSummary    `json:"notebooks"`
	RecentCards         []AdminSrsCardPreview     `json:"recentCards"`
	KanjiCopyLogs       []AdminKanjiLogSummary    `json:"kanjiCopyLogs"`
	ExamAttempts        []AdminExamAttemptSummary `json:"examAttempts"`
	DailyStats14d       []AdminDailyStatPoint     `json:"dailyStats14d"`
	RecentAuditLogs     []AdminAuditLogEntry      `json:"recentAuditLogs"`
	BillingEvents       []BillingEventItem        `json:"billingEvents"`
	AiCreditsToday      int                       `json:"aiCreditsToday"`
	AiCreditsMonth      int                       `json:"aiCreditsMonth"`
}

type AdminCreateUserRequest struct {
	Email           string `json:"email"`
	DisplayName     string `json:"displayName"`
	Password        string `json:"password"`
	Role            string `json:"role"` // "user" | "admin"
	TargetJlptLevel string `json:"targetJlptLevel,omitempty"`
}

type AdminUpdateUserRequest struct {
	DisplayName     *string `json:"displayName,omitempty"`
	TargetJlptLevel *string `json:"targetJlptLevel,omitempty"`
}

type AdminUpdateRoleRequest struct {
	Role     string `json:"role"` // "user" | "admin"
	ReasonVi string `json:"reasonVi,omitempty"`
}

type AdminUpdateStatusRequest struct {
	Status   string `json:"status"` // "active" | "suspended"
	ReasonVi string `json:"reasonVi,omitempty"`
}

type AdminResetPasswordRequest struct {
	NewPassword string `json:"newPassword"`
	ReasonVi    string `json:"reasonVi,omitempty"`
}

type AdminAuditLogListResponse struct {
	Items      []AdminAuditLogEntry `json:"items"`
	Total      int                  `json:"total"`
	Page       int                  `json:"page"`
	PageSize   int                  `json:"pageSize"`
	TotalPages int                  `json:"totalPages"`
}

// =============================================================================
// 13. Free / Pro / Ultra (Vĩnh viễn) Billing, Entitlements & System Settings
// =============================================================================

type PlanLimits struct {
	MaxSrsCards             int `json:"maxSrsCards"`             // -1 = unlimited
	MaxNotebooks            int `json:"maxNotebooks"`            // -1 = unlimited
	AiCreditsDaily          int `json:"aiCreditsDaily"`          // -1 = unlimited
	AiCreditsMonthly        int `json:"aiCreditsMonthly"`        // -1 = unlimited
	MaxTranslateChars       int `json:"maxTranslateChars"`       // e.g. 800 (Free) vs 5000 (Pro/Ultra)
	KanjiPdfPagesDaily      int `json:"kanjiPdfPagesDaily"`      // -1 = unlimited
	LeechSessionsWeekly     int `json:"leechSessionsWeekly"`     // -1 = unlimited
	SrsRecallSessionsWeekly int `json:"srsRecallSessionsWeekly"` // -1 = unlimited
	ByodMaxEntries          int `json:"byodMaxEntries"`          // -1 = unlimited
	ReadingArticlesVisible  int `json:"readingArticlesVisible"`  // -1 = unlimited
	JlptExamsPerLevel       int `json:"jlptExamsPerLevel"`       // -1 = unlimited
}

type TierPlansConfig struct {
	Guest PlanLimits `json:"guest"`
	Free  PlanLimits `json:"free"`
	Pro   PlanLimits `json:"pro"`
	Ultra PlanLimits `json:"ultra"`
}

type PricingDisplay struct {
	Currency         string `json:"currency"` // "VND"
	ProMonthlyVnd    int    `json:"proMonthlyVnd"`
	ProYearlyVnd     int    `json:"proYearlyVnd"`
	UltraLifetimeVnd int    `json:"ultraLifetimeVnd"`
	SupportEmail     string `json:"supportEmail,omitempty"`
	SupportUrl       string `json:"supportUrl,omitempty"`
	UpgradeNoteVi    string `json:"upgradeNoteVi,omitempty"`
}

type BillingSettings struct {
	BillingEnabled            bool            `json:"billingEnabled"`
	FreeModeBannerEnabled     bool            `json:"freeModeBannerEnabled"`
	FreeModeBannerTextVi      string          `json:"freeModeBannerTextVi"`
	FreeModeGlobalAiDailyCap  int             `json:"freeModeGlobalAiDailyCap"`
	MaintenanceMode           bool            `json:"maintenanceMode"`
	MaintenanceMessageVi      string          `json:"maintenanceMessageVi"`
	GlobalAnnouncementEnabled bool            `json:"globalAnnouncementEnabled"`
	GlobalAnnouncementTextVi  string          `json:"globalAnnouncementTextVi"`
	RegistrationEnabled       bool            `json:"registrationEnabled"`
	Plans                     TierPlansConfig `json:"plans"`
	Pricing                   PricingDisplay  `json:"pricing"`
}

type UsageSnapshot struct {
	AiCreditsToday        int `json:"aiCreditsToday"`
	AiCreditsMonth        int `json:"aiCreditsMonth"`
	KanjiPdfPagesToday    int `json:"kanjiPdfPagesToday"`
	LeechSessionsWeek     int `json:"leechSessionsWeek"`
	SrsRecallSessionsWeek int `json:"srsRecallSessionsWeek"`
}

type EffectiveEntitlements struct {
	BillingEnabled            bool            `json:"billingEnabled"`
	AllAccessMode             bool            `json:"allAccessMode"`
	ConfigVersion             int64           `json:"configVersion"`
	StoredTier                string          `json:"storedTier"`       // "guest" | "free" | "pro" | "ultra"
	StoredPlanStatus          string          `json:"storedPlanStatus"` // "active" | "expired" | "revoked"
	PlanExpiresAt             string          `json:"planExpiresAt,omitempty"`
	EffectiveTier             string          `json:"effectiveTier"` // "guest" | "free" | "pro" | "ultra"
	Features                  map[string]bool `json:"features"`
	Limits                    PlanLimits      `json:"limits"`
	Usage                     UsageSnapshot   `json:"usage"`
	FreeModeBannerEnabled     bool            `json:"freeModeBannerEnabled"`
	FreeModeBannerTextVi      string          `json:"freeModeBannerTextVi,omitempty"`
	MaintenanceMode           bool            `json:"maintenanceMode"`
	MaintenanceMessageVi      string          `json:"maintenanceMessageVi,omitempty"`
	GlobalAnnouncementEnabled bool            `json:"globalAnnouncementEnabled"`
	GlobalAnnouncementTextVi  string          `json:"globalAnnouncementTextVi,omitempty"`
	RegistrationEnabled       bool            `json:"registrationEnabled"`
}

type BillingPlansResponse struct {
	BillingEnabled        bool            `json:"billingEnabled"`
	AllAccessMode         bool            `json:"allAccessMode"`
	ConfigVersion         int64           `json:"configVersion"`
	FreeModeBannerEnabled bool            `json:"freeModeBannerEnabled"`
	FreeModeBannerTextVi  string          `json:"freeModeBannerTextVi,omitempty"`
	Plans                 TierPlansConfig `json:"plans"`
	Pricing               PricingDisplay  `json:"pricing"`
}

type AdminPlanBreakdown struct {
	Free       int `json:"free"`
	ProActive  int `json:"proActive"`
	ProExpired int `json:"proExpired"`
	Ultra      int `json:"ultra"`
}

type AdminBillingSettingsResponse struct {
	ConfigVersion int64           `json:"configVersion"`
	UpdatedAt     string          `json:"updatedAt"`
	UpdatedBy     string          `json:"updatedBy,omitempty"`
	Settings      BillingSettings `json:"settings"`
}

type AdminUpdateBillingSettingsRequest struct {
	BillingEnabled            *bool            `json:"billingEnabled,omitempty"`
	FreeModeBannerEnabled     *bool            `json:"freeModeBannerEnabled,omitempty"`
	FreeModeBannerTextVi      *string          `json:"freeModeBannerTextVi,omitempty"`
	FreeModeGlobalAiDailyCap  *int             `json:"freeModeGlobalAiDailyCap,omitempty"`
	MaintenanceMode           *bool            `json:"maintenanceMode,omitempty"`
	MaintenanceMessageVi      *string          `json:"maintenanceMessageVi,omitempty"`
	GlobalAnnouncementEnabled *bool            `json:"globalAnnouncementEnabled,omitempty"`
	GlobalAnnouncementTextVi  *string          `json:"globalAnnouncementTextVi,omitempty"`
	RegistrationEnabled       *bool            `json:"registrationEnabled,omitempty"`
	Plans                     *TierPlansConfig `json:"plans,omitempty"`
	Pricing                   *PricingDisplay  `json:"pricing,omitempty"`
	ReasonVi                  string           `json:"reasonVi,omitempty"`
}

type AdminUpdateUserPlanRequest struct {
	PlanTier      string  `json:"planTier"`                // "free" | "pro" | "ultra"
	PlanStatus    string  `json:"planStatus,omitempty"`    // "active" | "expired" | "revoked"
	DurationDays  int     `json:"durationDays,omitempty"`  // e.g. 30, 365 for pro
	PlanExpiresAt *string `json:"planExpiresAt,omitempty"` // explicit ISO-8601 expiry or ""
	Note          string  `json:"note,omitempty"`
	ReasonVi      string  `json:"reasonVi,omitempty"`
}

type BillingEventItem struct {
	ID          string `json:"id"`
	UserID      string `json:"userId,omitempty"`
	UserEmail   string `json:"userEmail"`
	EventType   string `json:"eventType"`
	FromTier    string `json:"fromTier"`
	ToTier      string `json:"toTier"`
	Provider    string `json:"provider"`
	ExternalRef string `json:"externalRef,omitempty"`
	AmountVnd   int    `json:"amountVnd"`
	ActorUserID string `json:"actorUserId,omitempty"`
	ActorEmail  string `json:"actorEmail,omitempty"`
	NoteVi      string `json:"noteVi,omitempty"`
	CreatedAt   string `json:"createdAt"`
}

type RedemptionCodeItem struct {
	Code         string `json:"code"`
	PlanTier     string `json:"planTier"`     // "pro" | "ultra"
	DurationDays int    `json:"durationDays"` // 0 for ultra lifetime
	MaxUses      int    `json:"maxUses"`
	UsedCount    int    `json:"usedCount"`
	NoteVi       string `json:"noteVi,omitempty"`
	ExpiresAt    string `json:"expiresAt,omitempty"`
	RevokedAt    string `json:"revokedAt,omitempty"`
	CreatedBy    string `json:"createdBy,omitempty"`
	CreatedAt    string `json:"createdAt"`
}

type AdminCreateRedeemCodeRequest struct {
	Code         string `json:"code,omitempty"`
	PlanTier     string `json:"planTier"`               // "pro" | "ultra"
	DurationDays int    `json:"durationDays,omitempty"` // >0 for pro, 0 for ultra
	MaxUses      int    `json:"maxUses,omitempty"`      // default 1
	ExpiresAt    string `json:"expiresAt,omitempty"`    // optional ISO-8601
	NoteVi       string `json:"noteVi,omitempty"`
}

type RedeemCodeRequest struct {
	Code string `json:"code"`
}

type RedeemCodeResponse struct {
	OK           bool                   `json:"ok"`
	Code         string                 `json:"code"`
	MessageVi    string                 `json:"messageVi"`
	User         AuthUser               `json:"user"`
	Entitlements *EffectiveEntitlements `json:"entitlements,omitempty"`
}

type ByokVerifyRequest struct {
	ApiKey string `json:"apiKey,omitempty"`
}

type ByokVerifyResponse struct {
	Valid       bool   `json:"valid"`
	BackendMode string `json:"backendMode"`
	MessageVi   string `json:"messageVi"`
}

