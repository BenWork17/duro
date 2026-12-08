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
