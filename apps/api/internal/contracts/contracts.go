// Package contracts defines the canonical 1:1 JSON data contracts shared
// between apps/api (Go 1.24) and apps/web (Svelte 5 src/lib/types/contracts.ts).
package contracts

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
	Status        string `json:"status"`
	Version       string `json:"version"`
	AIBackendMode string `json:"aiBackendMode"`
	DictReady     bool   `json:"dictReady"`
	TokenizerReady bool  `json:"tokenizerReady"`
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
