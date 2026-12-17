<script lang="ts">
	import { untrack } from 'svelte';
	import { browser } from '$app/environment';
	import { beforeNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		Award,
		BookmarkPlus,
		Brain,
		Check,
		CheckCircle2,
		Circle,
		Cpu,
		Eye,
		EyeOff,
		Languages,
		Lightbulb,
		Lock,
		MessageSquare,
		Mic,
		MicOff,
		PenTool,
		RefreshCw,
		RotateCcw,
		Scale,
		Send,
		Sparkles,
		TriangleAlert,
		Volume2,
		X,
		Zap
	} from '@lucide/svelte';
	import { searchDictionary } from '$api/client';
	import {
		deleteAiConversationThread,
		duroDb,
		ensureInitialDemoStudyData,
		getAiConversationThread,
		hasIndexedDb,
		incrementCardAiVerifiedUsage,
		saveItemToSrs,
		upsertAiConversationThread,
		type AiConversationMessageRecord
	} from '$db/duro-db';
	import { streamAiChat, streamAiExplain } from '$lib/ai/ndjson-client';
	import {
		FALLBACK_SRS_TARGETS,
		INLINE_WORD_GLOSSARY,
		KAIWA_SCENARIOS,
		REGISTER_SAMPLE_SENTENCES,
		type KaiwaScenario,
		type QuickGlossaryEntry,
		type SrsRecallTargetCard
	} from '$lib/ai/scenarios';
	import { stripRubyToPlain } from '$japanese/ruby-parser';
	import { cancelJapaneseSpeech, speakJapaneseText } from '$japanese/tts';
	import { aiDrawer } from '$runes/ai-drawer.svelte';
	import { entitlements } from '$runes/entitlements.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import type {
		AIBackendMode,
		AIChatMessage,
		AIGrammarFix,
		AIMissionItem,
		AIRegisterVariant,
		AIStreamEvent,
		AISuggestedReply,
		JlptLevel
	} from '$types/contracts';
	import RegisterDiffCard from './RegisterDiffCard.svelte';
	import StreamingRubyText from './StreamingRubyText.svelte';

	export type StudioMainTab = 'roleplay' | 'register' | 'srs_recall';
	type SttTargetTab = 'roleplay' | 'register' | 'srs';

	interface Props {
		initialTab?: StudioMainTab;
		requestedCardsCsv?: string;
	}

	let { initialTab, requestedCardsCsv }: Props = $props();

	// =========================================================================
	// Web Speech Recognition (ja-JP Push-to-Talk) Minimal Safe Type Definitions
	// =========================================================================
	interface SpeechRecAlternative {
		transcript: string;
	}
	interface SpeechRecResult {
		isFinal: boolean;
		0: SpeechRecAlternative;
		length: number;
	}
	interface SpeechRecEvent {
		resultIndex: number;
		results: ArrayLike<SpeechRecResult>;
	}
	interface BrowserSpeechRecognition {
		lang: string;
		continuous: boolean;
		interimResults: boolean;
		onresult: ((ev: SpeechRecEvent) => void) | null;
		onerror: (() => void) | null;
		onend: (() => void) | null;
		start: () => void;
		stop: () => void;
	}
	type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

	function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
		if (!browser) return null;
		const win = window as unknown as {
			SpeechRecognition?: SpeechRecognitionCtor;
			webkitSpeechRecognition?: SpeechRecognitionCtor;
		};
		return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
	}

	// =========================================================================
	// Global Studio State (Backend Mode, TTS 0.75x/1.0x, Active Tab)
	// =========================================================================
	let activeTab = $state<StudioMainTab>('roleplay');
	let backendMode = $state<AIBackendMode>('local_demo');
	let lastCacheHit = $state(false);
	let ttsRate = $state<0.75 | 1.0>(1.0);
	let autoSpeakAi = $state(true);

	// Chat scroll containers for smooth auto-scroll on Tab 1 & Tab 3
	let roleplayChatEl = $state<HTMLDivElement | null>(null);
	let srsChatEl = $state<HTMLDivElement | null>(null);

	// Push-to-talk STT state separated per tab (`M-P3-13`)
	let listeningTarget = $state<SttTargetTab | null>(null);
	let sttNoticeVi = $state<string | null>(null);
	let activeRecognizer: BrowserSpeechRecognition | null = null;

	// Stream controllers, lookup abort & timers with full unmount cleanup
	let roleplayAbort: AbortController | null = null;
	let registerAbort: AbortController | null = null;
	let srsAbort: AbortController | null = null;
	let inlineLookupAbort: AbortController | null = null;
	let savedWordToastTimer: ReturnType<typeof setTimeout> | null = null;
	let sttNoticeTimer: ReturnType<typeof setTimeout> | null = null;
	let roleplaySeq = 0;
	let registerSeq = 0;
	let srsSeq = 0;
	let inlineLookupSeq = 0;

	const resolvedCardsQuery = $derived(
		(requestedCardsCsv ?? page.url?.searchParams?.get('cards') ?? '').trim()
	);
	const requestedCardTokens = $derived.by<string[]>(() => {
		if (!resolvedCardsQuery) return [];
		return resolvedCardsQuery
			.split(',')
			.map((part) => {
				try {
					return decodeURIComponent(part).trim();
				} catch {
					return part.trim();
				}
			})
			.filter(Boolean);
	});
	let ignoreUrlCardFilter = $state(false);
	const srsContextKey = $derived(
		!ignoreUrlCardFilter && requestedCardTokens.length > 0
			? `srs:cards:${requestedCardTokens.join(',')}`
			: 'srs:active_recall'
	);

	function stopActiveSpeechRecognition() {
		const rec = activeRecognizer;
		activeRecognizer = null;
		listeningTarget = null;
		if (rec) {
			rec.onresult = null;
			rec.onerror = null;
			rec.onend = null;
			try {
				rec.stop();
			} catch {
				// Ignore recognizer stop errors
			}
		}
	}

	function cleanupAllStudioStreamsAndAudio() {
		roleplaySeq += 1;
		registerSeq += 1;
		srsSeq += 1;
		inlineLookupSeq += 1;
		roleplayAbort?.abort();
		roleplayAbort = null;
		registerAbort?.abort();
		registerAbort = null;
		srsAbort?.abort();
		srsAbort = null;
		inlineLookupAbort?.abort();
		inlineLookupAbort = null;
		if (savedWordToastTimer !== null) {
			clearTimeout(savedWordToastTimer);
			savedWordToastTimer = null;
		}
		if (sttNoticeTimer !== null) {
			clearTimeout(sttNoticeTimer);
			sttNoticeTimer = null;
		}
		roleplayStreaming = false;
		registerStreaming = false;
		srsStreaming = false;
		inlineLookupLoading = false;
		stopActiveSpeechRecognition();
		cancelJapaneseSpeech();
	}

	function switchStudioTab(nextTab: StudioMainTab) {
		if (listeningTarget !== null) {
			stopActiveSpeechRecognition();
		}
		activeTab = nextTab;
	}

	// Cleanup toàn diện TTS, Micro SpeechRecognition, Timers & AbortControllers khi rời trang
	beforeNavigate(() => {
		cleanupAllStudioStreamsAndAudio();
	});

	$effect(() => {
		return () => {
			cleanupAllStudioStreamsAndAudio();
		};
	});

	// Sync initialTab prop or URL `?tab=srs&cards=...` query on mount / URL change
	$effect(() => {
		const qTab = page.url?.searchParams?.get('tab');
		const qCards = page.url?.searchParams?.get('cards');
		let resolved: StudioMainTab | null = null;
		if (qTab === 'register' || qTab === 'keigo') {
			resolved = 'register';
		} else if (qTab === 'srs' || qTab === 'srs_recall') {
			resolved = 'srs_recall';
		} else if (qTab === 'roleplay') {
			resolved = 'roleplay';
		} else if (qCards) {
			resolved = 'srs_recall';
		} else if (initialTab) {
			resolved = initialTab;
		}
		if (resolved && untrack(() => activeTab) !== resolved) {
			untrack(() => switchStudioTab(resolved!));
		}
	});

	const backendBadge = $derived.by(() => {
		if (lastCacheHit) {
			return {
				label: 'Cached',
				classes: 'bg-bg-yellow-soft text-text-on-yellow border-brand-yellow'
			};
		}
		if (backendMode === 'gemini_developer_api') {
			return {
				label: 'Gemini Live',
				classes: 'bg-bg-yellow-soft text-text-on-yellow border-brand-yellow'
			};
		}
		if (backendMode === 'vertex_ai_express') {
			return {
				label: 'Vertex Express',
				classes: 'bg-bg-yellow-soft text-text-on-yellow border-brand-yellow'
			};
		}
		return {
			label: 'Chế độ Gia sư Cục bộ',
			classes: 'bg-bg-yellow-tint text-text-on-yellow border-border-strong'
		};
	});

	function speakJapanese(rubyOrPlain: string, overrideRate?: number) {
		speakJapaneseText(rubyOrPlain, {
			rate: overrideRate ?? ttsRate,
			voiceURI: uiPrefs.ttsVoiceURI
		});
	}

	// =========================================================================
	// TAB 1: JLPT SCENARIO ROLEPLAY (N5 -> N1) & PUSH-TO-TALK VOICE KAIWA
	// =========================================================================
	interface StudioChatBubble {
		id: string;
		role: 'user' | 'assistant';
		contentRuby: string;
		translationVi?: string;
		showFurigana: boolean;
		translationRevealed: boolean;
		grammarFix?: AIGrammarFix;
		isStreaming?: boolean;
	}

	let levelFilter = $state<'ALL' | JlptLevel>('ALL');
	let selectedScenarioId = $state<string>(KAIWA_SCENARIOS[0].id);
	let completedMissionSet = $state<string[]>([]);
	let roleplayMessages = $state<StudioChatBubble[]>([
		{
			id: `opening-${KAIWA_SCENARIOS[0].id}`,
			role: 'assistant',
			contentRuby: KAIWA_SCENARIOS[0].openingRuby,
			translationVi: KAIWA_SCENARIOS[0].openingVi,
			showFurigana: true,
			translationRevealed: false
		}
	]);
	let roleplayInput = $state('');
	let roleplayStreaming = $state(false);
	let showSuggestionLifeline = $state(true);
	let currentSuggestions = $state.raw<AISuggestedReply[]>(
		KAIWA_SCENARIOS[0].initialSuggestions
	);
	let inlineLookupEntry = $state<QuickGlossaryEntry | null>(null);
	let inlineLookupLoading = $state(false);
	let savedWordToast = $state<string | null>(null);
	let hydratedScenarioId = '';

	const shouldGateScenarios = $derived(
		entitlements.showBillingUI && !entitlements.can('aiAllScenarios')
	);

	function isScenarioLocked(sc: KaiwaScenario): boolean {
		return shouldGateScenarios && !sc.isFreeSample;
	}

	const filteredScenarios = $derived.by<KaiwaScenario[]>(() => {
		if (levelFilter === 'ALL') return KAIWA_SCENARIOS;
		return KAIWA_SCENARIOS.filter((s) => s.jlptLevel === levelFilter);
	});

	const activeScenario = $derived<KaiwaScenario>(
		KAIWA_SCENARIOS.find((s) => s.id === selectedScenarioId) ?? KAIWA_SCENARIOS[0]
	);

	const completedMissionsCount = $derived(completedMissionSet.length);

	function setLevelFilter(lvl: 'ALL' | JlptLevel) {
		levelFilter = lvl;
		const matching =
			lvl === 'ALL' ? KAIWA_SCENARIOS : KAIWA_SCENARIOS.filter((s) => s.jlptLevel === lvl);
		if (matching.length === 0) return;
		const currentStillVisible = matching.some((s) => s.id === selectedScenarioId);
		if (!currentStillVisible) {
			const preferred = matching.find((s) => !isScenarioLocked(s)) ?? matching[0];
			if (preferred && !isScenarioLocked(preferred)) {
				selectScenario(preferred.id);
			}
		}
	}

	function buildDefaultRoleplayOpening(scenario: KaiwaScenario): StudioChatBubble[] {
		return [
			{
				id: `opening-${scenario.id}`,
				role: 'assistant',
				contentRuby: scenario.openingRuby,
				translationVi: scenario.openingVi,
				showFurigana: true,
				translationRevealed: false
			}
		];
	}

	function mapSavedMessagesToBubbles(
		prefix: string,
		records: AiConversationMessageRecord[]
	): StudioChatBubble[] {
		return records.map((rec, idx) => ({
			id: rec.id ?? `${prefix}-restored-${idx}`,
			role: rec.role,
			contentRuby: rec.contentRuby,
			translationVi: rec.translationVi,
			showFurigana: true,
			translationRevealed: rec.role === 'user',
			isStreaming: false
		}));
	}

	function mapBubblesToSavedMessages(bubbles: StudioChatBubble[]): AiConversationMessageRecord[] {
		const nowIso = new Date().toISOString();
		return bubbles
			.filter((m) => m.contentRuby.trim().length > 0)
			.map((m) => ({
				id: m.id,
				role: m.role,
				contentRuby: m.contentRuby,
				translationVi: m.translationVi,
				timestamp: nowIso
			}));
	}

	async function persistRoleplayThread(
		scenario: KaiwaScenario,
		bubbles: StudioChatBubble[],
		missionsDone: string[]
	): Promise<void> {
		if (!hasIndexedDb()) return;
		const serialized = mapBubblesToSavedMessages(bubbles);
		if (serialized.length === 0) return;
		try {
			await upsertAiConversationThread({
				mode: 'roleplay',
				contextKey: `roleplay:${scenario.id}`,
				scenarioId: scenario.id,
				completedMissions: [...missionsDone],
				messages: serialized
			});
		} catch {
			// Ignore Dexie persistence errors in strict private modes
		}
	}

	async function hydrateRoleplayScenario(scenario: KaiwaScenario, deleteStoredFirst = false) {
		const seq = ++roleplaySeq;
		roleplayAbort?.abort();
		roleplayAbort = null;
		roleplayStreaming = false;
		cancelJapaneseSpeech();
		completedMissionSet = [];
		currentSuggestions = scenario.initialSuggestions;
		inlineLookupEntry = null;
		inlineLookupLoading = false;
		roleplayMessages = buildDefaultRoleplayOpening(scenario);
		hydratedScenarioId = scenario.id;

		if (!hasIndexedDb()) return;
		const contextKey = `roleplay:${scenario.id}`;

		if (deleteStoredFirst) {
			try {
				await deleteAiConversationThread(contextKey);
			} catch {
				// Ignore delete error
			}
			return;
		}

		try {
			const saved = await getAiConversationThread(contextKey);
			if (seq !== roleplaySeq || !saved || saved.messages.length === 0) return;
			roleplayMessages = mapSavedMessagesToBubbles(`rp-${scenario.id}`, saved.messages);
			completedMissionSet = Array.isArray(saved.completedMissions)
				? saved.completedMissions
				: [];
		} catch {
			// Fallback to fresh opening message
		}
	}

	function resetRoleplaySession(scenario: KaiwaScenario) {
		void hydrateRoleplayScenario(scenario, true);
	}

	// Hydrate persisted conversation thread from duroDb.aiConversations on mount / scenario change
	$effect(() => {
		const sc = activeScenario;
		if (!browser) return;
		if (hydratedScenarioId !== sc.id) {
			untrack(() => {
				void hydrateRoleplayScenario(sc, false);
			});
		}
	});

	// Auto-scroll mượt Tab 1 (Kaiwa) khi có tin nhắn mới hoặc đang stream
	$effect(() => {
		const count = roleplayMessages.length;
		const lastLen = roleplayMessages[count - 1]?.contentRuby.length ?? 0;
		const streaming = roleplayStreaming;
		void count;
		void lastLen;
		if (!browser || !roleplayChatEl || activeTab !== 'roleplay') return;
		const el = roleplayChatEl;
		const rafId = requestAnimationFrame(() => {
			el.scrollTo({ top: el.scrollHeight, behavior: streaming ? 'auto' : 'smooth' });
		});
		return () => cancelAnimationFrame(rafId);
	});

	function selectScenario(id: string) {
		const sc = KAIWA_SCENARIOS.find((s) => s.id === id);
		if (!sc) return;
		if (isScenarioLocked(sc)) {
			entitlements.openUpgradeModal({
				feature: 'aiAllScenarios',
				titleVi: 'Mở khóa toàn bộ kịch bản Kaiwa N5–N1',
				descVi: `Kịch bản "${sc.titleVi}" (${sc.jlptLevel}) thuộc kho tình huống mở rộng Duro Pro. Nâng cấp để nhập vai không giới hạn mọi tình huống thực tế.`
			});
			return;
		}
		if (id === selectedScenarioId) return;
		selectedScenarioId = id;
		void hydrateRoleplayScenario(sc, false);
	}

	function toggleBubbleFurigana(msgId: string) {
		roleplayMessages = roleplayMessages.map((m) =>
			m.id === msgId ? { ...m, showFurigana: !m.showFurigana } : m
		);
	}

	function toggleBubbleTranslation(msgId: string) {
		roleplayMessages = roleplayMessages.map((m) =>
			m.id === msgId ? { ...m, translationRevealed: !m.translationRevealed } : m
		);
	}

	function showSavedWordToast(msg: string) {
		if (savedWordToastTimer !== null) {
			clearTimeout(savedWordToastTimer);
			savedWordToastTimer = null;
		}
		savedWordToast = msg;
		savedWordToastTimer = setTimeout(() => {
			savedWordToastTimer = null;
			savedWordToast = null;
		}, 2600);
	}

	function showSttNotice(msg: string) {
		if (sttNoticeTimer !== null) {
			clearTimeout(sttNoticeTimer);
			sttNoticeTimer = null;
		}
		sttNoticeVi = msg;
		sttNoticeTimer = setTimeout(() => {
			sttNoticeTimer = null;
			sttNoticeVi = null;
		}, 3500);
	}

	function toJlptLevel(raw: string | undefined, fallback: JlptLevel): JlptLevel {
		if (raw === 'N5' || raw === 'N4' || raw === 'N3' || raw === 'N2' || raw === 'N1') {
			return raw;
		}
		return fallback;
	}

	async function lookupInlineWordInDictionary(
		word: string,
		signal: AbortSignal
	): Promise<QuickGlossaryEntry | null> {
		try {
			const vocabRes = await searchDictionary({
				q: word,
				tab: 'vocab',
				dir: 'auto',
				limit: 5,
				signal
			});
			const vList = vocabRes.vocabItems ?? [];
			const exact =
				vList.find((v) => v.kanjiHeadword === word || v.kanaReading === word) ??
				vList.find((v) => v.kanjiHeadword.includes(word)) ??
				vList[0];
			if (exact) {
				const gloss = exact.sensesVi
					?.flatMap((s) => s.glossesVi ?? [])
					.filter(Boolean)
					.slice(0, 3)
					.join('; ');
				if (gloss) {
					return {
						word: exact.kanjiHeadword || word,
						reading: exact.kanaReading || word,
						sinoVi: exact.sinoVietnamese,
						jlpt: toJlptLevel(exact.jlptLevel, activeScenario.jlptLevel),
						meaningVi: gloss
					};
				}
			}

			if ([...word].length === 1) {
				const kanjiRes = await searchDictionary({
					q: word,
					tab: 'kanji',
					dir: 'auto',
					limit: 3,
					signal
				});
				const kList = kanjiRes.kanjiItems ?? [];
				const exactK = kList.find((k) => k.char === word) ?? kList[0];
				if (exactK && exactK.meaningVi) {
					return {
						word: exactK.char,
						reading: exactK.kunyomi?.[0] || exactK.onyomi?.[0] || word,
						sinoVi: exactK.sinoVietnamese,
						jlpt: toJlptLevel(exactK.jlptLevel, activeScenario.jlptLevel),
						meaningVi: exactK.meaningVi
					};
				}
			}
		} catch {
			// Ignore abort or offline error
		}
		return null;
	}

	function handleInlineWordSelect(word: string) {
		const clean = word.trim();
		if (!clean) return;

		inlineLookupAbort?.abort();
		inlineLookupAbort = null;
		const seq = ++inlineLookupSeq;
		inlineLookupLoading = false;

		const fromScenario = activeScenario.keyVocab.find(
			(v) => v.word === clean || v.word.includes(clean) || clean.includes(v.word)
		);
		if (fromScenario) {
			inlineLookupEntry = {
				word: fromScenario.word,
				reading: fromScenario.reading,
				sinoVi: fromScenario.sinoVi,
				jlpt: activeScenario.jlptLevel,
				meaningVi: fromScenario.meaningVi
			};
			return;
		}
		const fromGlossary = INLINE_WORD_GLOSSARY[clean];
		if (fromGlossary) {
			inlineLookupEntry = fromGlossary;
			return;
		}

		inlineLookupLoading = true;
		inlineLookupEntry = {
			word: clean,
			reading: clean,
			jlpt: activeScenario.jlptLevel,
			meaningVi: ''
		};

		const ctrl = new AbortController();
		inlineLookupAbort = ctrl;
		void lookupInlineWordInDictionary(clean, ctrl.signal).then((resolved) => {
			if (seq !== inlineLookupSeq || ctrl.signal.aborted) return;
			inlineLookupLoading = false;
			if (resolved) {
				inlineLookupEntry = resolved;
			}
		});
	}

	async function saveWordToNotebook(item: {
		word: string;
		reading: string;
		sinoVi?: string;
		jlpt?: string;
		meaningVi: string;
	}) {
		let resolvedItem = item;
		if (!resolvedItem.meaningVi.trim()) {
			const ctrl = new AbortController();
			const dictHit = await lookupInlineWordInDictionary(resolvedItem.word, ctrl.signal);
			if (dictHit) {
				resolvedItem = dictHit;
				if (inlineLookupEntry?.word === item.word) {
					inlineLookupEntry = dictHit;
				}
			}
		}

		if (!resolvedItem.meaningVi.trim()) {
			showSavedWordToast(
				`Chưa có nghĩa từ điển cho 「${resolvedItem.word}」 — bấm "Hỏi sâu AI Sensei" để xem giải thích trước.`
			);
			return;
		}

		if (hasIndexedDb()) {
			try {
				await saveItemToSrs({
					targetType: 'vocab',
					targetId: `vocab:${resolvedItem.word}`,
					headword: resolvedItem.word,
					reading: resolvedItem.reading,
					meaningVi: resolvedItem.meaningVi,
					sinoVi: resolvedItem.sinoVi,
					jlptLevel: resolvedItem.jlpt ?? activeScenario.jlptLevel
				});
			} catch {
				// Fallback local toast even if IndexedDB is locked
			}
		}
		showSavedWordToast(`Đã lưu 「${resolvedItem.word}」 vào Sổ tay FSRS!`);
	}

	function togglePushToTalk(target: SttTargetTab) {
		const Ctor = getSpeechRecognitionCtor();
		if (!Ctor) {
			showSttNotice(
				'Trình duyệt hiện tại chưa bật Web Speech Recognition (ja-JP). Bạn có thể dùng gợi ý hoặc gõ trực tiếp.'
			);
			return;
		}

		if (listeningTarget === target && activeRecognizer) {
			stopActiveSpeechRecognition();
			return;
		}

		if (activeRecognizer) {
			stopActiveSpeechRecognition();
		}

		sttNoticeVi = null;
		const rec = new Ctor();
		rec.lang = 'ja-JP';
		rec.continuous = false;
		rec.interimResults = true;

		const basePrefix =
			target === 'roleplay'
				? roleplayInput
				: target === 'register'
					? registerInput
					: srsChatInput;

		rec.onresult = (ev: SpeechRecEvent) => {
			let transcript = '';
			for (let i = ev.resultIndex; i < ev.results.length; i++) {
				transcript += ev.results[i][0].transcript;
			}
			const combined = basePrefix ? `${basePrefix} ${transcript}`.trim() : transcript;
			if (target === 'roleplay') {
				roleplayInput = combined;
			} else if (target === 'register') {
				registerInput = combined;
			} else {
				srsChatInput = combined;
			}
		};

		rec.onerror = () => {
			if (activeRecognizer === rec) {
				activeRecognizer = null;
				listeningTarget = null;
			}
			sttNoticeVi = 'Không nhận diện được âm thanh Micro. Hãy kiểm tra quyền Micro trình duyệt.';
		};

		rec.onend = () => {
			if (activeRecognizer === rec) {
				activeRecognizer = null;
				listeningTarget = null;
			}
		};

		activeRecognizer = rec;
		listeningTarget = target;
		try {
			rec.start();
		} catch {
			listeningTarget = null;
			activeRecognizer = null;
			sttNoticeVi = 'Không thể khởi động Micro nhận diện giọng nói. Hãy thử lại.';
		}
	}

	function evaluateLocalMissionKeywords(userText: string) {
		const lower = userText.toLowerCase();
		const nextCompleted = [...completedMissionSet];
		for (const mDef of activeScenario.missions) {
			if (nextCompleted.includes(mDef.id)) continue;
			if (mDef.matchKeywords.some((kw) => lower.includes(kw.toLowerCase()))) {
				nextCompleted.push(mDef.id);
			}
		}
		if (nextCompleted.length > completedMissionSet.length) {
			completedMissionSet = nextCompleted;
		}
	}

	async function sendRoleplayTurn(overrideRubyOrPlain?: string) {
		const rawInput = (overrideRubyOrPlain ?? roleplayInput).trim();
		if (!rawInput || roleplayStreaming) return;

		if (listeningTarget === 'roleplay') {
			stopActiveSpeechRecognition();
		}

		const scenarioSnapshot = activeScenario;
		const plainUserMsg = stripRubyToPlain(rawInput);
		roleplayInput = '';

		const historyPayload: AIChatMessage[] = roleplayMessages.slice(-8).map((m) => ({
			role: m.role,
			contentRuby: m.contentRuby
		}));

		const missionsPayload: AIMissionItem[] = scenarioSnapshot.missions.map((m) => ({
			id: m.id,
			labelVi: m.labelVi,
			isCompleted: completedMissionSet.includes(m.id)
		}));

		const userBubbleId = `u-${Date.now()}`;
		const aiBubbleId = `a-${Date.now() + 1}`;

		roleplayMessages = [
			...roleplayMessages,
			{
				id: userBubbleId,
				role: 'user',
				contentRuby: rawInput,
				showFurigana: true,
				translationRevealed: true
			},
			{
				id: aiBubbleId,
				role: 'assistant',
				contentRuby: '',
				showFurigana: true,
				translationRevealed: false,
				isStreaming: true
			}
		];

		// Immediately check mission keywords locally as well so checkboxes feel snappy
		evaluateLocalMissionKeywords(plainUserMsg);

		roleplayAbort?.abort();
		const ctrl = new AbortController();
		roleplayAbort = ctrl;
		const seq = ++roleplaySeq;
		roleplayStreaming = true;

		let finalAiText = '';

		try {
			await streamAiChat(
				{
					mode: 'roleplay',
					scenarioId: scenarioSnapshot.id,
					userJlptLevel: scenarioSnapshot.jlptLevel,
					userMessage: plainUserMsg,
					history: historyPayload,
					missions: missionsPayload
				},
				(ev: AIStreamEvent) => {
					if (seq !== roleplaySeq || ctrl.signal.aborted) return;
					if (ev.backendMode) backendMode = ev.backendMode;
					if (typeof ev.cacheHit === 'boolean') lastCacheHit = ev.cacheHit;

					if (ev.type === 'turn_evaluation') {
						if (ev.grammarFix) {
							roleplayMessages = roleplayMessages.map((m) =>
								m.id === userBubbleId ? { ...m, grammarFix: ev.grammarFix } : m
							);
						}
						if (ev.completedMissionIds && ev.completedMissionIds.length > 0) {
							const merged = new Set([...completedMissionSet, ...ev.completedMissionIds]);
							completedMissionSet = Array.from(merged);
						}
					} else if (ev.type === 'reply_delta' && ev.deltaText) {
						finalAiText += ev.deltaText;
						roleplayMessages = roleplayMessages.map((m) =>
							m.id === aiBubbleId ? { ...m, contentRuby: finalAiText } : m
						);
					} else if (ev.type === 'turn_metadata') {
						if (ev.suggestedReplies && ev.suggestedReplies.length > 0) {
							currentSuggestions = ev.suggestedReplies;
						}
						if (ev.completedMissionIds && ev.completedMissionIds.length > 0) {
							const merged = new Set([...completedMissionSet, ...ev.completedMissionIds]);
							completedMissionSet = Array.from(merged);
						}
						roleplayMessages = roleplayMessages.map((m) =>
							m.id === aiBubbleId
								? {
										...m,
										translationVi: ev.translationVi ?? m.translationVi,
										isStreaming: false
									}
								: m
						);
					} else if (ev.type === 'error') {
						roleplayMessages = roleplayMessages.map((m) =>
							m.id === aiBubbleId
								? {
										...m,
										contentRuby:
											m.contentRuby ||
											'すみません、[通信]{つうしん}エラーが[発生]{はっせい}しました。',
										translationVi: ev.detailVi ?? 'Đã xảy ra lỗi kết nối.',
										isStreaming: false
									}
								: m
						);
					}
				},
				ctrl.signal
			);
		} finally {
			if (seq === roleplaySeq) {
				roleplayStreaming = false;
				roleplayMessages = roleplayMessages.map((m) =>
					m.id === aiBubbleId ? { ...m, isStreaming: false } : m
				);
				if (!ctrl.signal.aborted) {
					void persistRoleplayThread(scenarioSnapshot, roleplayMessages, completedMissionSet);
					if (autoSpeakAi && finalAiText) {
						speakJapanese(finalAiText);
					}
				}
			}
		}
	}

	// =========================================================================
	// TAB 2: SAKUBUN & KEIGO 3-REGISTER CHECKER
	// =========================================================================
	let registerInput = $state(REGISTER_SAMPLE_SENTENCES[0].sentenceJp);
	let registerAnalyzedSource = $state('');
	let registerStreaming = $state(false);
	let registerGrammarFix = $state<AIGrammarFix | null>(null);
	let registerScore = $state<number | null>(null);
	let registerVariants = $state.raw<AIRegisterVariant[]>([]);
	let registerExplanationRuby = $state('');
	let registerTranslationVi = $state<string | null>(null);
	let registerFollowUps = $state.raw<string[]>([]);

	async function runRegisterAnalysis(customSentence?: string) {
		const target = (customSentence ?? registerInput).trim();
		if (!target || (!customSentence && registerStreaming)) return;
		if (customSentence) registerInput = customSentence;

		if (listeningTarget === 'register') {
			stopActiveSpeechRecognition();
		}

		registerAbort?.abort();
		const ctrl = new AbortController();
		registerAbort = ctrl;
		const seq = ++registerSeq;

		registerAnalyzedSource = target;
		registerStreaming = true;
		registerGrammarFix = null;
		registerScore = null;
		registerVariants = [];
		registerExplanationRuby = '';
		registerTranslationVi = null;
		registerFollowUps = [];

		try {
			await streamAiExplain(
				{
					mode: 'register_check',
					targetType: 'sentence',
					targetText: target,
					userJlptLevel: uiPrefs.targetJlpt
				},
				(ev: AIStreamEvent) => {
					if (seq !== registerSeq || ctrl.signal.aborted) return;
					if (ev.backendMode) backendMode = ev.backendMode;
					if (typeof ev.cacheHit === 'boolean') lastCacheHit = ev.cacheHit;

					if (ev.type === 'register_breakdown' || ev.type === 'turn_evaluation') {
						if (ev.grammarFix) registerGrammarFix = ev.grammarFix;
						if (typeof ev.naturalnessScore === 'number') {
							registerScore = ev.naturalnessScore;
						}
						if (ev.registerVariants && ev.registerVariants.length > 0) {
							registerVariants = ev.registerVariants;
						}
					} else if (ev.type === 'reply_delta' && ev.deltaText) {
						registerExplanationRuby += ev.deltaText;
					} else if (ev.type === 'turn_metadata') {
						if (ev.translationVi) registerTranslationVi = ev.translationVi;
						if (ev.followUpChips) registerFollowUps = ev.followUpChips;
						if (ev.registerVariants && ev.registerVariants.length > 0) {
							registerVariants = ev.registerVariants;
						}
						if (typeof ev.naturalnessScore === 'number') {
							registerScore = ev.naturalnessScore;
						}
						if (ev.grammarFix) registerGrammarFix = ev.grammarFix;
					}
				},
				ctrl.signal
			);
		} finally {
			if (seq === registerSeq) {
				registerStreaming = false;
			}
		}
	}

	// =========================================================================
	// TAB 3: MEMORY-LINKED SRS ACTIVE RECALL CHAT (duroDb.srsCards Integration)
	// =========================================================================
	let srsTargets = $state<SrsRecallTargetCard[]>(
		FALLBACK_SRS_TARGETS.map((c) => ({ ...c }))
	);
	let srsSourceLabel = $state<'dexie' | 'fallback'>('fallback');
	let hardModeHideKanji = $state(false);
	let srsMessages = $state<StudioChatBubble[]>([]);
	let srsChatInput = $state('');
	let srsStreaming = $state(false);
	let srsSuggestions = $state.raw<AISuggestedReply[]>([]);
	let hydratedSrsContextKey = '';
	let srsBatchRotationIndex = 0;

	const srsMatchedCount = $derived(srsTargets.filter((t) => t.matched).length);

	function buildSocraticOpening(cards: SrsRecallTargetCard[]): {
		ruby: string;
		vi: string;
	} {
		const meanings = cards
			.slice(0, 4)
			.map((c) => `「${c.meaningVi}」`)
			.join('、');
		return {
			ruby:
				`こんにちは！[今日]{きょう}はあなたの[単語帳]{たんごちょう}から[忘]{わす}れかけていることばを[実際]{じっさい}の[会話]{かいわ}で[使]{つか}ってみましょう！\n` +
				`[最近]{さいきん}、[日本語]{にほんご}の[勉強]{べんきょう}や[仕事]{しごと}で[難]{むずか}しいことがあったとき、どうしていますか？（ヒント：上のキーワードを[使]{つか}って[一文]{いちぶん}[作]{つく}ってみてください！）`,
			vi: `Xin chào! Hôm nay chúng ta hãy kích hoạt các mục từ sắp quên trong Sổ tay SRS (${meanings}) bằng hội thoại thực tế nhé! Gần đây khi gặp chuyện khó trong việc học tiếng Nhật hay công việc, bạn thường xử lý thế nào? (Hãy tự đặt câu dùng từ khóa phía trên — Sensei sẽ không nói hộ từ mục tiêu đâu nhé!)`
		};
	}

	async function persistSrsRecallThread(
		contextKey: string,
		cards: SrsRecallTargetCard[],
		bubbles: StudioChatBubble[]
	): Promise<void> {
		if (!hasIndexedDb()) return;
		const serialized = mapBubblesToSavedMessages(bubbles);
		if (serialized.length === 0) return;
		const matchedIds = cards
			.filter((c) => c.matched)
			.flatMap((c) => [c.cardId, c.targetId]);
		try {
			await upsertAiConversationThread({
				mode: 'srs_recall',
				contextKey,
				completedMissions: Array.from(new Set(matchedIds)),
				messages: serialized
			});
		} catch {
			// Ignore Dexie write errors
		}
	}

	async function hydrateSrsTargetsFromDexie(options: {
		forceFresh?: boolean;
		drawNewBatch?: boolean;
	} = {}) {
		const { forceFresh = false, drawNewBatch = false } = options;
		const seq = ++srsSeq;
		srsAbort?.abort();
		srsAbort = null;
		srsStreaming = false;
		if (forceFresh || drawNewBatch) {
			cancelJapaneseSpeech();
		}

		const previousIds = new Set(srsTargets.map((t) => t.cardId));
		const previousHeadwords = new Set(srsTargets.map((t) => t.headword));

		if (drawNewBatch) {
			ignoreUrlCardFilter = true;
		}

		const targetTokens = ignoreUrlCardFilter ? [] : requestedCardTokens;
		const contextKey = ignoreUrlCardFilter ? 'srs:active_recall' : srsContextKey;
		hydratedSrsContextKey = contextKey;

		if ((forceFresh || drawNewBatch) && hasIndexedDb()) {
			try {
				await deleteAiConversationThread(contextKey);
			} catch {
				// Ignore delete error
			}
		}

		// "Làm lại": giữ nguyên bộ 4 từ hiện tại, chỉ xóa luồng chat & reset trạng thái Đã đạt
		if (forceFresh && !drawNewBatch && srsTargets.length > 0) {
			const resetCards = srsTargets.map((c) => ({
				...c,
				matched: false,
				usedHiraganaOnly: false
			}));
			srsTargets = resetCards;
			const opening = buildSocraticOpening(resetCards);
			srsMessages = [
				{
					id: `srs-open-${Date.now()}`,
					role: 'assistant',
					contentRuby: opening.ruby,
					translationVi: opening.vi,
					showFurigana: true,
					translationRevealed: false
				}
			];
			srsSuggestions = [];
			return;
		}

		let loadedCards: SrsRecallTargetCard[] = [];

		if (hasIndexedDb()) {
			try {
				await ensureInitialDemoStudyData();
				const allRaw = await duroDb.srsCards.toArray();
				const nowIso = new Date().toISOString();
				const active = allRaw.filter(
					(c) =>
						!c.deletedAt &&
						c.activeNum !== 0 &&
						!c.isSuspended &&
						c.suspendedNum !== 1 &&
						c.headword &&
						c.meaningVi
				);

				const toRecallCard = (c: (typeof active)[number]): SrsRecallTargetCard => {
					const isLeech =
						Boolean(c.isLeech) ||
						c.leechNum === 1 ||
						(c.lapses ?? 0) >= 3 ||
						(c.totalWrongCount ?? 0) >= 3;
					const isDue = (c.dueAt ?? '') <= nowIso;
					return {
						cardId: c.id,
						targetId: c.targetId,
						targetType: c.targetType,
						headword: c.headword,
						reading: c.reading || c.headword,
						sinoVi: c.sinoVi,
						meaningVi: c.meaningVi,
						jlptLevel: c.jlptLevel ?? uiPrefs.targetJlpt,
						isLeech,
						isDue,
						matched: false,
						socraticHintVi: `Đặt câu tiếng Nhật vận dụng nghĩa "${c.meaningVi}"`
					};
				};

				if (targetTokens.length > 0) {
					const pickedIds: string[] = [];
					for (const tok of targetTokens) {
						const match = active.find(
							(c) =>
								!pickedIds.includes(c.id) &&
								(c.id === tok || c.targetId === tok || c.headword === tok)
						);
						if (match) {
							pickedIds.push(match.id);
							loadedCards.push(toRecallCard(match));
							continue;
						}
						const fbMatch = FALLBACK_SRS_TARGETS.find(
							(f) => f.cardId === tok || f.targetId === tok || f.headword === tok
						);
						if (fbMatch && !pickedIds.includes(fbMatch.cardId)) {
							pickedIds.push(fbMatch.cardId);
							loadedCards.push({ ...fbMatch, matched: false });
						}
					}
				}

				if (loadedCards.length === 0) {
					// Priority: (1) Leech / high lapses -> (2) Due cards -> (3) Lowest stability
					active.sort((a, b) => {
						const aLeech =
							Boolean(a.isLeech) ||
							a.leechNum === 1 ||
							(a.lapses ?? 0) >= 3 ||
							(a.totalWrongCount ?? 0) >= 3
								? 1
								: 0;
						const bLeech =
							Boolean(b.isLeech) ||
							b.leechNum === 1 ||
							(b.lapses ?? 0) >= 3 ||
							(b.totalWrongCount ?? 0) >= 3
								? 1
								: 0;
						if (aLeech !== bLeech) return bLeech - aLeech;

						const aDue = (a.dueAt ?? '') <= nowIso ? 1 : 0;
						const bDue = (b.dueAt ?? '') <= nowIso ? 1 : 0;
						if (aDue !== bDue) return bDue - aDue;

						return (a.stability ?? 0) - (b.stability ?? 0);
					});

					if (drawNewBatch && active.length > 0) {
						const unseen = active.filter(
							(c) => !previousIds.has(c.id) && !previousHeadwords.has(c.headword)
						);
						if (unseen.length >= 4) {
							srsBatchRotationIndex = (srsBatchRotationIndex + 4) % unseen.length;
							const rotated = [
								...unseen.slice(srsBatchRotationIndex),
								...unseen.slice(0, srsBatchRotationIndex)
							];
							loadedCards = rotated.slice(0, 4).map(toRecallCard);
						} else if (unseen.length > 0) {
							const picked = [...unseen];
							for (const c of active) {
								if (picked.length >= 4) break;
								if (!picked.some((existing) => existing.id === c.id)) {
									picked.push(c);
								}
							}
							loadedCards = picked.slice(0, 4).map(toRecallCard);
						} else if (active.length > 1) {
							srsBatchRotationIndex = (srsBatchRotationIndex + 1) % active.length;
							const rotated = [
								...active.slice(srsBatchRotationIndex),
								...active.slice(0, srsBatchRotationIndex)
							];
							loadedCards = rotated.slice(0, 4).map(toRecallCard);
						} else {
							loadedCards = active.slice(0, 4).map(toRecallCard);
						}
					} else {
						loadedCards = active.slice(0, 4).map(toRecallCard);
					}
				}
			} catch {
				loadedCards = [];
			}
		}

		if (seq !== srsSeq) return;

		let resolvedTargets: SrsRecallTargetCard[];
		if (loadedCards.length >= 1) {
			resolvedTargets = loadedCards;
			srsSourceLabel = 'dexie';
		} else {
			if (drawNewBatch && FALLBACK_SRS_TARGETS.length > 1) {
				srsBatchRotationIndex = (srsBatchRotationIndex + 1) % FALLBACK_SRS_TARGETS.length;
				const rotated = [
					...FALLBACK_SRS_TARGETS.slice(srsBatchRotationIndex),
					...FALLBACK_SRS_TARGETS.slice(0, srsBatchRotationIndex)
				];
				resolvedTargets = rotated.slice(0, 4).map((c) => ({ ...c, matched: false }));
			} else {
				resolvedTargets = FALLBACK_SRS_TARGETS.map((c) => ({ ...c, matched: false }));
			}
			srsSourceLabel = 'fallback';
		}

		if (!forceFresh && !drawNewBatch && hasIndexedDb()) {
			try {
				const savedThread = await getAiConversationThread(contextKey);
				if (seq === srsSeq && savedThread && savedThread.messages.length > 0) {
					const matchedSet = new Set(savedThread.completedMissions ?? []);
					srsTargets = resolvedTargets.map((card) => ({
						...card,
						matched: matchedSet.has(card.cardId) || matchedSet.has(card.targetId)
					}));
					srsMessages = mapSavedMessagesToBubbles('srs', savedThread.messages);
					srsSuggestions = [];
					return;
				}
			} catch {
				// Fallback to fresh opening
			}
		}

		if (seq !== srsSeq) return;

		srsTargets = resolvedTargets;
		const opening = buildSocraticOpening(resolvedTargets);
		srsMessages = [
			{
				id: `srs-open-${Date.now()}`,
				role: 'assistant',
				contentRuby: opening.ruby,
				translationVi: opening.vi,
				showFurigana: true,
				translationRevealed: false
			}
		];
		srsSuggestions = [];
	}

	function resetSrsRecallSession() {
		void hydrateSrsTargetsFromDexie({ forceFresh: true, drawNewBatch: false });
	}

	function drawFreshSrsBatch() {
		void hydrateSrsTargetsFromDexie({ forceFresh: true, drawNewBatch: true });
	}

	// Hydrate SRS cards and persisted thread on mount or whenever `?cards=...` query changes
	$effect(() => {
		const targetKey = srsContextKey;
		if (!browser) return;
		if (hydratedSrsContextKey !== targetKey || untrack(() => srsMessages.length === 0)) {
			untrack(() => {
				void hydrateSrsTargetsFromDexie({ forceFresh: false, drawNewBatch: false });
			});
		}
	});

	// Auto-scroll mượt Tab 3 (SRS Active Recall) khi có tin nhắn mới hoặc đang stream
	$effect(() => {
		const count = srsMessages.length;
		const lastLen = srsMessages[count - 1]?.contentRuby.length ?? 0;
		const streaming = srsStreaming;
		void count;
		void lastLen;
		if (!browser || !srsChatEl || activeTab !== 'srs_recall') return;
		const el = srsChatEl;
		const rafId = requestAnimationFrame(() => {
			el.scrollTo({ top: el.scrollHeight, behavior: streaming ? 'auto' : 'smooth' });
		});
		return () => cancelAnimationFrame(rafId);
	});

	function extractKanjiChars(str: string): string {
		const out: string[] = [];
		for (const ch of Array.from(str)) {
			const cp = ch.codePointAt(0) ?? 0;
			if (((cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf)) && !out.includes(ch)) {
				out.push(ch);
			}
		}
		return out.join(',');
	}

	async function markSrsTargetsMatched(userSentence: string, serverMatchedIds: string[] = []) {
		const serverSet = new Set(serverMatchedIds);
		const newlyVerifiedCardIds: string[] = [];

		srsTargets = srsTargets.map((card) => {
			if (card.matched) return card;

			const cleanHead = card.headword.replace(/^〜/, '').replace(/する$/, '').trim();
			const cleanStem = cleanHead.length > 1 ? cleanHead.slice(0, -1) : cleanHead;
			const cleanRead = card.reading.replace(/^〜/, '').replace(/する$/, '').trim();
			const readStem = cleanRead.length > 2 ? cleanRead.slice(0, -1) : cleanRead;

			const usedKanji =
				(cleanHead.length > 0 && userSentence.includes(cleanHead)) ||
				(cleanStem.length >= 1 &&
					extractKanjiChars(cleanStem).length > 0 &&
					userSentence.includes(cleanStem));

			const usedKana =
				(cleanRead.length >= 2 && userSentence.includes(cleanRead)) ||
				(readStem.length >= 2 && userSentence.includes(readStem));

			if (usedKanji || usedKana || serverSet.has(card.targetId) || serverSet.has(card.cardId)) {
				newlyVerifiedCardIds.push(card.cardId);
				return {
					...card,
					matched: true,
					usedHiraganaOnly: !usedKanji && usedKana && extractKanjiChars(card.headword).length > 0
				};
			}
			return card;
		});

		if (newlyVerifiedCardIds.length > 0 && hasIndexedDb()) {
			try {
				await incrementCardAiVerifiedUsage(newlyVerifiedCardIds);
			} catch {
				// Ignore demo fallback IDs not present in duroDb.srsCards
			}
		}
	}

	async function sendSrsRecallTurn(overrideText?: string) {
		const raw = (overrideText ?? srsChatInput).trim();
		if (!raw || srsStreaming) return;

		if (listeningTarget === 'srs') {
			stopActiveSpeechRecognition();
		}

		const contextKeySnapshot = srsContextKey;
		const plainMsg = stripRubyToPlain(raw);
		srsChatInput = '';

		const uId = `srs-u-${Date.now()}`;
		const aId = `srs-a-${Date.now() + 1}`;

		const historyPayload: AIChatMessage[] = srsMessages.slice(-8).map((m) => ({
			role: m.role,
			contentRuby: m.contentRuby
		}));

		srsMessages = [
			...srsMessages,
			{
				id: uId,
				role: 'user',
				contentRuby: raw,
				showFurigana: true,
				translationRevealed: true
			},
			{
				id: aId,
				role: 'assistant',
				contentRuby: '',
				showFurigana: true,
				translationRevealed: false,
				isStreaming: true
			}
		];

		await markSrsTargetsMatched(plainMsg);

		srsAbort?.abort();
		const ctrl = new AbortController();
		srsAbort = ctrl;
		const seq = ++srsSeq;
		srsStreaming = true;

		let replyText = '';

		try {
			await streamAiChat(
				{
					mode: 'srs_recall',
					userJlptLevel: uiPrefs.targetJlpt,
					userMessage: plainMsg,
					history: historyPayload,
					srsTargetIds: srsTargets.map((t) => t.targetId)
				},
				(ev: AIStreamEvent) => {
					if (seq !== srsSeq || ctrl.signal.aborted) return;
					if (ev.backendMode) backendMode = ev.backendMode;
					if (typeof ev.cacheHit === 'boolean') lastCacheHit = ev.cacheHit;

					if (ev.type === 'turn_evaluation') {
						if (ev.grammarFix) {
							srsMessages = srsMessages.map((m) =>
								m.id === uId ? { ...m, grammarFix: ev.grammarFix } : m
							);
						}
						if (ev.matchedSrsTargetIds && ev.matchedSrsTargetIds.length > 0) {
							void markSrsTargetsMatched(plainMsg, ev.matchedSrsTargetIds);
						}
					} else if (ev.type === 'reply_delta' && ev.deltaText) {
						replyText += ev.deltaText;
						srsMessages = srsMessages.map((m) =>
							m.id === aId ? { ...m, contentRuby: replyText } : m
						);
					} else if (ev.type === 'turn_metadata') {
						if (ev.suggestedReplies) srsSuggestions = ev.suggestedReplies;
						srsMessages = srsMessages.map((m) =>
							m.id === aId
								? {
										...m,
										translationVi: ev.translationVi ?? m.translationVi,
										isStreaming: false
									}
								: m
						);
					} else if (ev.type === 'error') {
						srsMessages = srsMessages.map((m) =>
							m.id === aId
								? {
										...m,
										contentRuby:
											m.contentRuby ||
											'すみません、[通信]{つうしん}エラーが[発生]{はっせい}しました。',
										translationVi: ev.detailVi ?? 'Đã xảy ra lỗi kết nối.',
										isStreaming: false
									}
								: m
						);
					}
				},
				ctrl.signal
			);
		} finally {
			if (seq === srsSeq) {
				srsStreaming = false;
				srsMessages = srsMessages.map((m) =>
					m.id === aId ? { ...m, isStreaming: false } : m
				);
				if (!ctrl.signal.aborted) {
					void persistSrsRecallThread(contextKeySnapshot, srsTargets, srsMessages);
					if (autoSpeakAi && replyText) {
						speakJapanese(replyText);
					}
				}
			}
		}
	}

	function toggleSrsBubbleFurigana(msgId: string) {
		srsMessages = srsMessages.map((m) =>
			m.id === msgId ? { ...m, showFurigana: !m.showFurigana } : m
		);
	}

	function toggleSrsBubbleTranslation(msgId: string) {
		srsMessages = srsMessages.map((m) =>
			m.id === msgId ? { ...m, translationRevealed: !m.translationRevealed } : m
		);
	}
</script>

<div class="mx-auto max-w-7xl space-y-5 px-3 py-4 sm:px-6 sm:py-6">
	<!-- STUDIO TOP HEADER -->
	<header
		class="flex flex-col gap-4 rounded-3xl border border-border-default bg-bg-surface p-4 shadow-card sm:p-5"
	>
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div class="flex items-center gap-3">
				<span
					class="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-yellow text-text-on-yellow shadow-xs"
				>
					<Sparkles class="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
				</span>
				<div>
					<div class="flex flex-wrap items-center gap-2">
						<h1 class="text-lg font-bold text-text-primary sm:text-xl">
							Duro AI Sensei · Phòng Luyện Phản Xạ Tiếng Nhật
						</h1>
						<span
							class="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold {backendBadge.classes}"
						>
							{#if lastCacheHit}
								<Zap class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
							{:else}
								<Cpu class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
							{/if}
							{backendBadge.label}
						</span>
					</div>
					<p class="text-xs text-text-secondary sm:text-sm">
						Nhập vai Kaiwa N5→N1 có 3 nhiệm vụ · Chuẩn hóa văn phong Keigo 3 lớp · Kích hoạt Socratic từ sắp quên trong Sổ tay FSRS
					</p>
				</div>
			</div>

			<!-- Voice Speed 0.75x/1.0x & Auto-TTS Controls -->
			<div class="flex flex-wrap items-center gap-2">
				<div
					class="inline-flex items-center rounded-xl border border-border-default bg-bg-subtle p-1"
					role="group"
					aria-label="Tốc độ giọng đọc tiếng Nhật ja-JP"
				>
					<button
						type="button"
						onclick={() => (ttsRate = 0.75)}
						class="rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors {ttsRate === 0.75
							? 'bg-brand-yellow text-text-on-yellow'
							: 'text-text-secondary hover:text-text-primary'}"
					>
						0.75x Chậm rõ
					</button>
					<button
						type="button"
						onclick={() => (ttsRate = 1.0)}
						class="rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors {ttsRate === 1.0
							? 'bg-brand-yellow text-text-on-yellow'
							: 'text-text-secondary hover:text-text-primary'}"
					>
						1.0x Tự nhiên
					</button>
				</div>

				<button
					type="button"
					onclick={() => (autoSpeakAi = !autoSpeakAi)}
					class="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors {autoSpeakAi
						? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
						: 'border-border-default bg-bg-surface text-text-secondary hover:bg-bg-subtle hover:text-text-primary'}"
					aria-pressed={autoSpeakAi}
				>
					<Volume2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					<span>{autoSpeakAi ? 'Tự đọc: Bật' : 'Tự đọc: Tắt'}</span>
				</button>
			</div>
		</div>

		<!-- 3 LARGE MODE TABS -->
		<div
			role="tablist"
			aria-label="Chọn chế độ luyện tập cùng Duro AI Sensei"
			class="grid grid-cols-1 gap-2 rounded-2xl bg-bg-subtle p-1.5 md:grid-cols-3"
		>
			<button
				type="button"
				role="tab"
				aria-selected={activeTab === 'roleplay'}
				onclick={() => switchStudioTab('roleplay')}
				class="flex items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-bold transition-all {activeTab ===
				'roleplay'
					? 'bg-brand-yellow text-text-on-yellow shadow-xs'
					: 'text-text-secondary hover:bg-bg-surface hover:text-text-primary'}"
			>
				<MessageSquare class="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
				<span>1. Nhập vai Kaiwa (N5 → N1)</span>
			</button>

			<button
				type="button"
				role="tab"
				aria-selected={activeTab === 'register'}
				onclick={() => switchStudioTab('register')}
				class="flex items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-bold transition-all {activeTab ===
				'register'
					? 'bg-brand-yellow text-text-on-yellow shadow-xs'
					: 'text-text-secondary hover:bg-bg-surface hover:text-text-primary'}"
			>
				<Scale class="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
				<span>2. Chấm Văn phong 3 Thanh ghi</span>
			</button>

			<button
				type="button"
				role="tab"
				aria-selected={activeTab === 'srs_recall'}
				onclick={() => switchStudioTab('srs_recall')}
				class="flex items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-bold transition-all {activeTab ===
				'srs_recall'
					? 'bg-brand-yellow text-text-on-yellow shadow-xs'
					: 'text-text-secondary hover:bg-bg-surface hover:text-text-primary'}"
			>
				<Brain class="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
				<span>3. Hội thoại Kích hoạt Từ sắp quên</span>
			</button>
		</div>
	</header>

	{#if savedWordToast}
		<div
			role="status"
			class="flex items-center justify-between rounded-2xl border border-brand-yellow bg-bg-yellow-soft px-4 py-2.5 text-sm font-semibold text-text-on-yellow"
		>
			<span class="inline-flex items-center gap-1.5">
				<CheckCircle2 class="h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				<span>{savedWordToast}</span>
			</span>
			<a href={resolve('/study')} class="underline hover:no-underline">Mở Sổ tay FSRS →</a>
		</div>
	{/if}

	{#if sttNoticeVi}
		<div
			role="status"
			class="rounded-2xl border border-brand-yellow bg-bg-yellow-tint px-4 py-2.5 text-xs font-semibold text-text-on-yellow"
		>
			{sttNoticeVi}
		</div>
	{/if}

	<!-- =====================================================================
	     TAB 1: NHẬP VAI KAIWA THEO CẤP ĐỘ (N5 -> N1)
	     ===================================================================== -->
	{#if activeTab === 'roleplay'}
		<div class="grid grid-cols-1 gap-5 lg:grid-cols-12">
			<!-- LEFT COLUMN: SCENARIO LIBRARY & KEY VOCAB PREP -->
			<aside class="space-y-4 lg:col-span-4">
				<div class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-card">
					<div class="mb-3 flex items-center justify-between">
						<h2 class="text-sm font-bold text-text-primary">Thư viện Kịch bản thực tế</h2>
						<span class="text-xs font-medium text-text-secondary">
							{filteredScenarios.length} tình huống
						</span>
					</div>

					<!-- JLPT Filter Pills -->
					<div class="mb-3 flex flex-wrap gap-1.5">
						{#each ['ALL', 'N5', 'N4', 'N3', 'N2', 'N1'] as const as lvl (lvl)}
							<button
								type="button"
								onclick={() => setLevelFilter(lvl)}
								class="rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors {levelFilter ===
								lvl
									? 'border-brand-yellow bg-brand-yellow text-text-on-yellow'
									: 'border-border-default bg-bg-canvas text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary'}"
							>
								{lvl === 'ALL' ? 'Tất cả' : lvl}
							</button>
						{/each}
					</div>

					<!-- Scenario Cards List -->
					<div class="max-h-[360px] space-y-2 overflow-y-auto pr-1">
						{#each filteredScenarios as sc (sc.id)}
							{@const isSelected = sc.id === activeScenario.id}
							{@const isLocked = isScenarioLocked(sc)}
							<button
								type="button"
								onclick={() => selectScenario(sc.id)}
								class="w-full rounded-xl border p-3 text-left transition-all {isSelected
									? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow shadow-xs'
									: 'border-border-default bg-bg-canvas text-text-primary hover:border-brand-yellow/60 hover:bg-bg-subtle'}"
							>
								<div class="mb-1 flex items-center justify-between gap-2">
									<div class="flex items-center gap-1.5">
										<span
											class="inline-flex items-center rounded-md bg-brand-yellow px-2 py-0.5 text-[11px] font-bold text-text-on-yellow"
										>
											{sc.jlptLevel}
										</span>
										{#if isLocked}
											<span
												class="inline-flex items-center gap-0.5 rounded-full border border-brand-yellow bg-brand-yellow px-1.5 py-0.5 text-[10px] font-extrabold text-text-on-yellow"
											>
												<Lock class="h-2.5 w-2.5 text-text-on-yellow" strokeWidth={2.2} aria-hidden="true" />
												<span>PRO</span>
											</span>
										{/if}
									</div>
									<span class="truncate text-[11px] font-medium text-text-secondary">
										{sc.categoryVi}
									</span>
								</div>
								<p class="text-sm leading-snug font-bold text-text-primary">{sc.titleVi}</p>
								<p class="mt-0.5 truncate text-xs text-text-secondary">
									Vai AI: {sc.aiPersonaVi}
								</p>
							</button>
						{/each}
					</div>
				</div>

				<!-- Pre-Kaiwa Key Vocabulary Briefing -->
				<div class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-card">
					<h3 class="mb-2.5 text-xs font-bold tracking-wide text-text-secondary uppercase">
						Từ khóa bỏ túi trước khi nói
					</h3>
					<div class="space-y-2">
						{#each activeScenario.keyVocab as kv (kv.word)}
							<div
								class="flex items-center justify-between gap-2 rounded-xl border border-border-default bg-bg-canvas px-3 py-2"
							>
								<div class="min-w-0">
									<div class="flex flex-wrap items-baseline gap-1.5">
										<StreamingRubyText
											text={kv.rubyNotation}
											class="text-sm font-bold text-text-primary"
										/>
										{#if kv.sinoVi}
											<span
												data-hanviet-badge
												class="rounded bg-bg-subtle px-1.5 py-0.5 text-[10px] font-bold text-text-secondary"
											>
												{kv.sinoVi}
											</span>
										{/if}
									</div>
									<p class="truncate text-xs text-text-secondary">{kv.meaningVi}</p>
								</div>

								<div class="flex shrink-0 items-center gap-1">
									<button
										type="button"
										onclick={() => speakJapanese(kv.word)}
										class="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-border-default bg-bg-surface text-text-primary hover:bg-bg-yellow-tint"
										aria-label="Nghe từ {kv.word}"
									>
										<Volume2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
									</button>
									<button
										type="button"
										onclick={() =>
											saveWordToNotebook({
												word: kv.word,
												reading: kv.reading,
												sinoVi: kv.sinoVi,
												jlpt: activeScenario.jlptLevel,
												meaningVi: kv.meaningVi
											})}
										class="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-border-default bg-bg-surface text-text-primary hover:bg-bg-yellow-tint"
										aria-label="Lưu từ {kv.word} vào Sổ tay"
										title="Lưu vào Sổ tay SRS"
									>
										<BookmarkPlus class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
									</button>
								</div>
							</div>
						{/each}
					</div>
				</div>
			</aside>

			<!-- RIGHT COLUMN: 3 MISSIONS + KAIWA CHAT + LIFELINE + PUSH-TO-TALK -->
			<section class="flex flex-col rounded-3xl border border-border-default bg-bg-surface shadow-card lg:col-span-8">
				<!-- 3 MISSION CHECKBOXES BAR -->
				<div class="border-b border-border-default bg-bg-subtle/70 p-4">
					<div class="mb-2.5 flex flex-wrap items-center justify-between gap-2">
						<div>
							<div class="flex flex-wrap items-center gap-2">
								<span
									class="rounded-md bg-brand-yellow px-2 py-0.5 text-xs font-bold text-text-on-yellow"
								>
									{activeScenario.jlptLevel}
								</span>
								<h2 class="text-base font-bold text-text-primary">{activeScenario.titleVi}</h2>
							</div>
							<p class="mt-0.5 text-xs text-text-secondary">{activeScenario.guardrailVi}</p>
						</div>

						<div class="flex items-center gap-2">
							<span
								class="rounded-full border px-2.5 py-1 text-xs font-bold {completedMissionsCount === 3
									? 'border-brand-yellow-hover bg-brand-yellow text-text-on-yellow'
									: 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'}"
							>
								Nhiệm vụ: {completedMissionsCount}/3
							</span>
							<button
								type="button"
								onclick={() => resetRoleplaySession(activeScenario)}
								class="inline-flex items-center gap-1 rounded-xl border border-border-default bg-bg-surface px-2.5 py-1 text-xs font-semibold text-text-primary transition-colors hover:bg-bg-yellow-tint"
							>
								<RotateCcw class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								<span>Làm lại</span>
							</button>
						</div>
					</div>

					<div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
						{#each activeScenario.missions as mission (mission.id)}
							{@const isDone = completedMissionSet.includes(mission.id)}
							<div
								class="flex items-start gap-2 rounded-xl border px-3 py-2 text-xs transition-all {isDone
									? 'border-brand-yellow bg-bg-yellow-soft font-semibold text-text-on-yellow'
									: 'border-border-default bg-bg-surface text-text-primary'}"
							>
								{#if isDone}
									<CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
								{:else}
									<Circle class="mt-0.5 h-4 w-4 shrink-0 text-text-secondary" strokeWidth={1.8} aria-hidden="true" />
								{/if}
								<span class="leading-snug">{mission.labelVi}</span>
							</div>
						{/each}
					</div>

					{#if completedMissionsCount === 3}
						<div class="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3.5 py-2 text-xs font-semibold text-text-on-yellow">
							<span class="inline-flex items-center gap-1.5">
								<Award class="h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
								<span>Xuất sắc! Bạn đã hoàn thành trọn vẹn 3/3 nhiệm vụ hội thoại tình huống này!</span>
							</span>
							<button
								type="button"
								onclick={() => resetRoleplaySession(activeScenario)}
								class="rounded-lg bg-bg-surface px-2.5 py-1 text-xs font-bold text-text-primary hover:bg-bg-yellow-tint"
							>
								Luyện lại lần nữa
							</button>
						</div>
					{/if}
				</div>

				<!-- MESSAGE STREAM -->
				<div
					bind:this={roleplayChatEl}
					class="max-h-[470px] min-h-[320px] flex-1 space-y-4 overflow-y-auto bg-bg-canvas p-4"
				>
					{#each roleplayMessages as msg (msg.id)}
						{#if msg.role === 'assistant'}
							<div class="flex flex-col items-start">
								<div
									class="max-w-[92%] rounded-2xl border border-border-default bg-bg-surface p-3.5 shadow-card sm:max-w-[84%]"
								>
									<div class="mb-1 flex items-center justify-between gap-3">
										<span class="text-[11px] font-bold text-text-secondary">
											{activeScenario.aiPersonaVi}
										</span>
									</div>

									<div class="text-base text-text-primary sm:text-[17px]">
										<StreamingRubyText
											text={msg.contentRuby}
											hideFurigana={!msg.showFurigana}
											isStreaming={Boolean(msg.isStreaming)}
											interactiveLookup={true}
											onWordSelect={(w) => handleInlineWordSelect(w)}
										/>
										{#if msg.isStreaming}
											<span
												class="ml-1 inline-block h-4 w-1.5 animate-pulse rounded-sm bg-brand-yellow align-middle"
											></span>
										{/if}
									</div>

									<!-- Blur-to-Reveal Vietnamese Translation -->
									{#if msg.translationVi}
										<button
											type="button"
											onclick={() => toggleBubbleTranslation(msg.id)}
											class="mt-2.5 block w-full cursor-pointer rounded-xl bg-bg-subtle px-3 py-2 text-left text-xs leading-relaxed text-text-secondary transition-all hover:bg-bg-yellow-tint/50"
										>
											<span
												class="block transition-all duration-200 {msg.translationRevealed
													? 'blur-none'
													: 'blur-[4px] select-none'}"
											>
												{msg.translationVi}
											</span>
											{#if !msg.translationRevealed}
												<span class="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-text-primary">
													<Languages class="h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
													<span>Chạm để xem nghĩa tiếng Việt</span>
												</span>
											{/if}
										</button>
									{/if}

									<!-- Per-Message Scaffolding Toolbar: Furigana toggle, Translate toggle, TTS Listen -->
									<div class="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-border-default pt-2">
										<button
											type="button"
											onclick={() => toggleBubbleFurigana(msg.id)}
											class="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors {msg.showFurigana
												? 'border-brand-yellow bg-bg-yellow-tint text-text-on-yellow'
												: 'border-border-default bg-bg-canvas text-text-secondary hover:text-text-primary'}"
										>
											<span>あ Furigana: {msg.showFurigana ? 'Bật' : 'Tắt'}</span>
										</button>

										{#if msg.translationVi}
											<button
												type="button"
												onclick={() => toggleBubbleTranslation(msg.id)}
												class="inline-flex items-center gap-1 rounded-lg border border-border-default bg-bg-canvas px-2 py-1 text-[11px] font-semibold text-text-secondary transition-colors hover:bg-bg-yellow-tint hover:text-text-primary"
											>
												<Languages class="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
												<span>{msg.translationRevealed ? 'Làm mờ dịch' : 'Hiện dịch'}</span>
											</button>
										{/if}

										<button
											type="button"
											onclick={() => speakJapanese(msg.contentRuby)}
											class="inline-flex items-center gap-1 rounded-lg border border-border-default bg-bg-canvas px-2 py-1 text-[11px] font-semibold text-text-primary transition-colors hover:bg-bg-yellow-tint"
										>
											<Volume2 class="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
											<span>Nghe ({ttsRate}x)</span>
										</button>
									</div>
								</div>
							</div>
						{:else}
							<div class="flex flex-col items-end">
								<div
									class="max-w-[88%] rounded-2xl border border-brand-yellow/45 bg-bg-yellow-soft px-4 py-3 text-text-on-yellow shadow-xs sm:max-w-[78%]"
								>
									<StreamingRubyText
										text={msg.contentRuby}
										class="text-base font-medium text-text-on-yellow"
									/>
								</div>

								{#if msg.grammarFix?.hasError && msg.grammarFix.correctedRubyText}
									<div
										class="mt-1.5 max-w-[88%] rounded-xl border border-border-strong bg-bg-surface px-3 py-2 text-xs shadow-xs sm:max-w-[78%]"
									>
										<div class="flex items-center gap-1 font-bold text-brand-yellow-text">
											<TriangleAlert class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
											<span>Sensei sửa nhẹ giúp bạn:</span>
										</div>
										<div class="mt-0.5 font-medium text-text-primary">
											<StreamingRubyText text={msg.grammarFix.correctedRubyText} />
										</div>
										{#if msg.grammarFix.shortReasonVi}
											<p class="mt-0.5 text-text-secondary">{msg.grammarFix.shortReasonVi}</p>
										{/if}
									</div>
								{/if}
							</div>
						{/if}
					{/each}

					<!-- Inline Tap-to-Lookup Mini Card -->
					{#if inlineLookupEntry}
						<div class="sticky bottom-2 z-10 rounded-2xl border border-brand-yellow bg-bg-surface p-3.5 shadow-card-hover">
							<div class="flex items-start justify-between gap-2">
								<div>
									<div class="flex flex-wrap items-center gap-2">
										<span class="font-jp text-base font-bold text-text-primary">
											{inlineLookupEntry.word}
										</span>
										<span class="font-jp text-xs text-text-secondary">
											({inlineLookupEntry.reading})
										</span>
										{#if inlineLookupEntry.sinoVi}
											<span
												class="rounded bg-bg-yellow-tint px-1.5 py-0.5 text-[11px] font-bold text-text-on-yellow"
											>
												{inlineLookupEntry.sinoVi}
											</span>
										{/if}
									</div>
									{#if inlineLookupLoading}
										<p class="mt-1 text-xs font-medium text-text-muted">Đang tra nghĩa từ điển...</p>
									{:else if inlineLookupEntry.meaningVi}
										<p class="mt-1 text-xs text-text-secondary">{inlineLookupEntry.meaningVi}</p>
									{:else}
										<p class="mt-1 text-xs text-text-secondary">
											Chưa có nghĩa sẵn trong từ điển cục bộ — bấm <strong>Hỏi sâu AI Sensei</strong> để xem phân tích sắc thái & cách dùng.
										</p>
									{/if}
								</div>
								<button
									type="button"
									onclick={() => (inlineLookupEntry = null)}
									class="inline-flex h-7 w-7 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-subtle hover:text-text-primary"
									aria-label="Đóng thẻ tra nhanh"
								>
									<X class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
								</button>
							</div>
							<div class="mt-2.5 flex flex-wrap gap-2">
								<button
									type="button"
									onclick={() => speakJapanese(inlineLookupEntry?.word ?? '')}
									class="inline-flex items-center gap-1 rounded-lg border border-border-default bg-bg-subtle px-2.5 py-1 text-xs font-semibold text-text-primary hover:bg-bg-yellow-tint"
								>
									<Volume2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
									<span>Nghe</span>
								</button>
								<button
									type="button"
									disabled={inlineLookupLoading}
									onclick={() => {
										if (inlineLookupEntry) void saveWordToNotebook(inlineLookupEntry);
									}}
									class="inline-flex items-center gap-1 rounded-lg bg-brand-yellow px-2.5 py-1 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow-hover disabled:cursor-not-allowed disabled:opacity-50"
								>
									<BookmarkPlus class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
									<span>Lưu Sổ tay</span>
								</button>
								<button
									type="button"
									onclick={() => {
										if (inlineLookupEntry) {
											aiDrawer.openExplain({
												mode: 'micro_tutor',
												targetType: 'vocab',
												targetText: inlineLookupEntry.word,
												userJlptLevel: activeScenario.jlptLevel
											});
										}
									}}
									class="inline-flex items-center gap-1 rounded-lg border border-border-default bg-bg-surface px-2.5 py-1 text-xs font-semibold text-text-primary hover:bg-bg-yellow-tint"
								>
									<Sparkles class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
									<span>Hỏi sâu AI Sensei</span>
								</button>
							</div>
						</div>
					{/if}
				</div>

				<!-- LIFELINE: GỢI Ý 3 CÂU TRẢ LỜI MẪU + PUSH-TO-TALK INPUT -->
				<div class="border-t border-border-default bg-bg-surface p-4">
					<div class="mb-2.5 flex items-center justify-between">
						<button
							type="button"
							onclick={() => (showSuggestionLifeline = !showSuggestionLifeline)}
							class="inline-flex items-center gap-1.5 rounded-xl px-3 py-1 text-xs font-bold transition-colors {showSuggestionLifeline
								? 'bg-bg-yellow-soft text-text-on-yellow'
								: 'bg-bg-subtle text-text-secondary hover:text-text-primary'}"
						>
							<Lightbulb class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
							<span>
								{showSuggestionLifeline ? 'Ẩn phao gợi ý' : 'Gợi ý 3 câu trả lời mẫu'}
							</span>
						</button>

						<span class="text-[11px] text-text-secondary">
							Chạm chữ Nhật trong lời AI để tra nhanh · Bấm Micro để luyện nói
						</span>
					</div>

					{#if showSuggestionLifeline && currentSuggestions.length > 0}
						<div class="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
							{#each currentSuggestions as sug, idx (idx)}
								<div
									class="flex flex-col justify-between rounded-xl border border-border-default bg-bg-canvas p-2.5 transition-colors hover:border-brand-yellow"
								>
									<div>
										<div class="mb-1 flex items-center justify-between gap-1">
											<span class="rounded bg-bg-yellow-tint px-1.5 py-0.5 text-[10px] font-bold text-text-on-yellow">
												{sug.labelVi}
											</span>
											<button
												type="button"
												onclick={() => speakJapanese(sug.japaneseRubyText)}
												class="inline-flex h-6 w-6 items-center justify-center rounded-md text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary"
												aria-label="Nghe mẫu câu {sug.labelVi}"
											>
												<Volume2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
											</button>
										</div>
										<StreamingRubyText
											text={sug.japaneseRubyText}
											class="text-xs font-medium text-text-primary sm:text-sm"
										/>
									</div>

									<div class="mt-2 flex items-center gap-1.5 pt-1">
										<button
											type="button"
											onclick={() =>
												(roleplayInput = stripRubyToPlain(sug.japaneseRubyText))}
											class="flex-1 rounded-lg border border-border-default bg-bg-surface px-2 py-1 text-[11px] font-semibold text-text-primary hover:bg-bg-subtle"
										>
											Điền sửa
										</button>
										<button
											type="button"
											disabled={roleplayStreaming}
											onclick={() => void sendRoleplayTurn(sug.japaneseRubyText)}
											class="flex-1 rounded-lg bg-brand-yellow px-2 py-1 text-[11px] font-bold text-text-on-yellow hover:bg-brand-yellow-hover disabled:opacity-50"
										>
											Gửi ngay
										</button>
									</div>
								</div>
							{/each}
						</div>
					{/if}

					<form
						onsubmit={(e) => {
							e.preventDefault();
							void sendRoleplayTurn();
						}}
						class="flex items-center gap-2"
					>
						<button
							type="button"
							onclick={() => togglePushToTalk('roleplay')}
							aria-pressed={listeningTarget === 'roleplay'}
							class="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-all {listeningTarget ===
							'roleplay'
								? 'animate-pulse border-brand-yellow bg-brand-yellow text-text-on-yellow'
								: 'border-border-strong bg-bg-subtle text-text-primary hover:bg-bg-yellow-tint'}"
							aria-label={listeningTarget === 'roleplay'
								? 'Đang nghe... Bấm để dừng'
								: 'Nói Kaiwa — Nhấn để nói tiếng Nhật'}
						>
							{#if listeningTarget === 'roleplay'}
								<MicOff class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
								<span class="hidden sm:inline">Đang nghe...</span>
							{:else}
								<Mic class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
								<span class="hidden sm:inline">Nói Kaiwa</span>
							{/if}
						</button>

						<label for="kaiwa-roleplay-input" class="sr-only">
							Nhập hoặc nói câu hội thoại tiếng Nhật của bạn
						</label>
						<input
							id="kaiwa-roleplay-input"
							type="text"
							maxlength="500"
							bind:value={roleplayInput}
							placeholder="Gõ tiếng Nhật hoặc bấm Micro nói thử câu của bạn..."
							class="h-11 min-w-0 flex-1 rounded-xl border border-border-strong bg-bg-canvas px-3.5 font-jp text-sm text-text-primary placeholder:font-sans placeholder:text-text-muted focus:border-brand-yellow focus:outline-none"
						/>

						<button
							type="submit"
							disabled={!roleplayInput.trim() || roleplayStreaming}
							class="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-brand-yellow px-4 text-sm font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow-hover disabled:cursor-not-allowed disabled:opacity-50"
						>
							<span>Gửi</span>
							<Send class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						</button>
					</form>
				</div>
			</section>
		</div>

	<!-- =====================================================================
	     TAB 2: CHẤM & CHUẨN HÓA VĂN PHONG 3 THANH GHI (SAKUBUN & KEIGO CHECKER)
	     ===================================================================== -->
	{:else if activeTab === 'register'}
		<div class="grid grid-cols-1 gap-5 lg:grid-cols-12">
			<!-- LEFT INPUT COMPOSER -->
			<section
				class="space-y-4 rounded-3xl border border-border-default bg-bg-surface p-5 shadow-card lg:col-span-5"
			>
				<div>
					<h2 class="text-base font-bold text-text-primary">
						Nhập câu / Tin nhắn Slack / Email tiếng Nhật
					</h2>
					<p class="mt-0.5 text-xs text-text-secondary">
						Bắt bệnh dịch từng từ Việt→Nhật, sửa lỗi trợ từ & tự động chuyển đổi sang Tameguchi · Teineigo · Business Keigo.
					</p>
				</div>

				<!-- Sample Sentence Quick Pills -->
				<div class="space-y-1.5">
					<span class="text-xs font-bold tracking-wide text-text-secondary uppercase">
						Thử nhanh lỗi người Việt hay gặp:
					</span>
					<div class="flex flex-wrap gap-1.5">
						{#each REGISTER_SAMPLE_SENTENCES as sample (sample.id)}
							<button
								type="button"
								onclick={() => void runRegisterAnalysis(sample.sentenceJp)}
								class="rounded-xl border border-border-default bg-bg-canvas px-2.5 py-1.5 text-left text-xs font-semibold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-tint"
							>
								{sample.labelVi}
							</button>
						{/each}
					</div>
				</div>

				<div>
					<label for="sakubun-keigo-textarea" class="mb-1.5 block text-xs font-semibold text-text-secondary">
						Nội dung tiếng Nhật cần chấm ({registerInput.length}/1200 ký tự):
					</label>
					<textarea
						id="sakubun-keigo-textarea"
						rows="5"
						maxlength="1200"
						bind:value={registerInput}
						placeholder="Ví dụ: すみません、この資料を見てもらえますか？"
						class="w-full rounded-2xl border border-border-strong bg-bg-canvas p-3.5 font-jp text-base leading-relaxed text-text-primary placeholder:font-sans placeholder:text-sm placeholder:text-text-muted focus:border-brand-yellow focus:outline-none"
					></textarea>
				</div>

				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="flex items-center gap-2">
						<button
							type="button"
							onclick={() => togglePushToTalk('register')}
							aria-pressed={listeningTarget === 'register'}
							aria-label={listeningTarget === 'register'
								? 'Đang nghe... Bấm để dừng'
								: 'Đọc giọng nói — Nhập câu bằng Micro'}
							class="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-all {listeningTarget ===
							'register'
								? 'animate-pulse border-brand-yellow bg-brand-yellow font-bold text-text-on-yellow'
								: 'border-border-default bg-bg-subtle text-text-primary hover:bg-bg-yellow-tint'}"
						>
							{#if listeningTarget === 'register'}
								<MicOff class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								<span>Đang nghe...</span>
							{:else}
								<Mic class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								<span>Đọc giọng nói</span>
							{/if}
						</button>
						<button
							type="button"
							onclick={() => (registerInput = '')}
							class="rounded-xl border border-border-default bg-bg-surface px-3 py-2 text-xs font-semibold text-text-secondary hover:bg-bg-subtle hover:text-text-primary"
						>
							Xóa
						</button>
					</div>

					<button
						type="button"
						disabled={!registerInput.trim() || registerStreaming}
						onclick={() => void runRegisterAnalysis()}
						class="inline-flex items-center gap-2 rounded-xl bg-brand-yellow px-4 py-2.5 text-sm font-bold text-text-on-yellow shadow-xs transition-colors hover:bg-brand-yellow-hover disabled:opacity-50"
					>
						<Sparkles class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						<span>{registerStreaming ? 'Đang chấm 3 lớp...' : 'Chấm & Chuẩn hóa 3 Thanh ghi'}</span>
					</button>
				</div>
			</section>

			<!-- RIGHT 3-LAYER DIAGNOSTIC RESULT -->
			<section class="space-y-4 lg:col-span-7">
				{#if registerStreaming && !registerGrammarFix && registerVariants.length === 0}
					<div class="space-y-3 rounded-3xl border border-border-default bg-bg-surface p-6 shadow-card">
						<div class="h-5 w-1/2 animate-pulse rounded-lg bg-bg-subtle"></div>
						<div class="h-16 w-full animate-pulse rounded-xl bg-bg-subtle"></div>
						<div class="h-28 w-full animate-pulse rounded-xl bg-bg-subtle"></div>
					</div>
				{:else if registerAnalyzedSource}
					<RegisterDiffCard
						originalText={registerAnalyzedSource}
						grammarFix={registerGrammarFix}
						naturalnessScore={registerScore}
						registerVariants={registerVariants}
						{ttsRate}
						onSpeak={(txt, r) => speakJapanese(txt, r)}
					/>

					{#if registerExplanationRuby}
						<article class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-card">
							<h3 class="mb-2 text-xs font-bold tracking-wide text-text-secondary uppercase">
								Phân tích chuyên sâu từ Duro AI Sensei
							</h3>
							<div class="text-sm text-text-primary sm:text-[15px]">
								<StreamingRubyText
									text={registerExplanationRuby}
									isStreaming={registerStreaming}
								/>
							</div>
							{#if registerTranslationVi}
								<p class="mt-3 rounded-xl bg-bg-subtle px-3 py-2 text-xs text-text-secondary">
									<strong class="text-text-primary">Ý nghĩa câu:</strong>
									{registerTranslationVi}
								</p>
							{/if}
						</article>
					{/if}

					{#if registerFollowUps.length > 0}
						<div class="flex flex-wrap gap-2">
							{#each registerFollowUps as fChip, idx (idx)}
								<button
									type="button"
									onclick={() =>
										aiDrawer.openExplain({
											mode: 'micro_tutor',
											targetType: 'sentence',
											targetText: registerAnalyzedSource,
											customQuestionVi: fChip
										})}
									class="inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-surface px-3 py-1.5 text-xs font-semibold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-tint"
								>
									<Sparkles class="h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
									<span>{fChip}</span>
								</button>
							{/each}
						</div>
					{/if}
				{:else}
					<div
						class="flex flex-col items-center justify-center rounded-3xl border border-border-default bg-bg-surface p-8 text-center shadow-card space-y-3"
					>
						<span
							class="inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-brand-yellow bg-bg-yellow-soft text-text-on-yellow"
						>
							<Scale class="h-6 w-6 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
						</span>
						<h3 class="text-base font-bold text-text-primary">
							Sẵn sàng chấm văn phong 3 thanh ghi
						</h3>
						<p class="max-w-md text-xs leading-relaxed text-text-secondary sm:text-sm">
							Nhập câu tiếng Nhật ở khung bên trái (hoặc chọn 1 mẫu lỗi phổ biến), rồi bấm <strong>Chấm & Chuẩn hóa 3 Thanh ghi</strong> để xem sửa lỗi ngữ pháp, điểm tự nhiên bản xứ và phiên bản Tameguchi / Teineigo / Business Keigo.
						</p>
						<button
							type="button"
							disabled={!registerInput.trim() || registerStreaming}
							onclick={() => void runRegisterAnalysis()}
							class="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-brand-yellow px-4 py-2 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow-hover disabled:opacity-50 sm:text-sm"
						>
							<Sparkles class="h-4 w-4 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
							<span>Chấm thử câu mẫu hiện tại</span>
						</button>
					</div>
				{/if}
			</section>
		</div>

	<!-- =====================================================================
	     TAB 3: HỘI THOẠI KÍCH HOẠT TỪ SẮP QUÊN (MEMORY-LINKED SRS CHAT)
	     ===================================================================== -->
	{:else}
		<section class="rounded-3xl border border-border-default bg-bg-surface shadow-card">
			<!-- TARGET VOCABULARY MISSION CHIPS BAR -->
			<div class="border-b border-border-default bg-bg-subtle/70 p-4 sm:p-5">
				<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
					<div>
						<div class="flex flex-wrap items-center gap-2">
							<h2 class="text-base font-bold text-text-primary">
								Thanh Nhiệm vụ Từ khóa Sắp quên (Active Recall Missions)
							</h2>
							<span
								class="rounded-full bg-bg-yellow-soft px-2.5 py-0.5 text-xs font-bold text-text-on-yellow"
							>
								Đã vận dụng: {srsMatchedCount}/{srsTargets.length}
							</span>
							<span class="rounded-md border border-border-default bg-bg-surface px-2 py-0.5 text-[11px] font-medium text-text-secondary">
								{srsSourceLabel === 'dexie' ? 'Đồng bộ từ Sổ tay FSRS' : 'Bộ từ mẫu N4–N2'}
							</span>
						</div>
						<p class="mt-0.5 text-xs text-text-secondary">
							Luật Socratic: Sensei gợi mở tình huống nhưng KHÔNG nói hộ từ khóa — bạn hãy tự đặt câu tiếng Nhật chứa các từ này!
						</p>
					</div>

					<div class="flex flex-wrap items-center gap-2">
						<button
							type="button"
							onclick={() => (hardModeHideKanji = !hardModeHideKanji)}
							class="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors {hardModeHideKanji
								? 'border-brand-yellow bg-brand-yellow text-text-on-yellow'
								: 'border-border-default bg-bg-surface text-text-primary hover:bg-bg-yellow-tint'}"
							aria-pressed={hardModeHideKanji}
						>
							{#if hardModeHideKanji}
								<EyeOff class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								<span>Hard Mode: Đang ẩn Kanji</span>
							{:else}
								<Eye class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								<span>Hard Mode: Ẩn Kanji</span>
							{/if}
						</button>

						<button
							type="button"
							onclick={resetSrsRecallSession}
							title="Làm lại phiên hội thoại với cùng 4 từ hiện tại"
							class="inline-flex items-center gap-1 rounded-xl border border-border-default bg-bg-surface px-3 py-1.5 text-xs font-semibold text-text-primary hover:bg-bg-yellow-tint"
						>
							<RotateCcw class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
							<span>Làm lại</span>
						</button>

						<button
							type="button"
							onclick={drawFreshSrsBatch}
							title="Rút 4 thẻ SRS khác để luyện tập mới"
							class="inline-flex items-center gap-1 rounded-xl border border-border-default bg-bg-surface px-3 py-1.5 text-xs font-semibold text-text-primary hover:bg-bg-yellow-tint"
						>
							<RefreshCw class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
							<span>Rút bộ từ mới</span>
						</button>
					</div>
				</div>

				<!-- Target Chips Grid -->
				<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
					{#each srsTargets as card (card.cardId)}
						{@const kanjiOnly = extractKanjiChars(card.headword)}
						<div
							class="flex flex-col justify-between rounded-2xl border p-3 transition-all {card.matched
								? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
								: 'border-brand-yellow/60 bg-bg-yellow-tint text-text-on-yellow'}"
						>
							<div>
								<div class="mb-1 flex items-center justify-between gap-1.5">
									<span class="rounded bg-bg-surface/85 px-1.5 py-0.5 text-[10px] font-bold text-text-primary">
										{card.jlptLevel}
										{#if card.isLeech}
											· Hay sai
										{:else if card.isDue}
											· Đến hạn
										{/if}
									</span>

									{#if card.matched}
										<span class="inline-flex items-center gap-0.5 text-xs font-bold text-brand-yellow-text">
											<Check class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
											Đã đạt
										</span>
									{:else if !hardModeHideKanji}
										<button
											type="button"
											onclick={() => speakJapanese(card.headword)}
											class="inline-flex h-6 w-6 items-center justify-center rounded-md bg-bg-surface/85 text-text-primary hover:bg-bg-surface"
											aria-label="Nghe từ mục tiêu {card.headword}"
										>
											<Volume2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
										</button>
									{/if}
								</div>

								{#if hardModeHideKanji && !card.matched}
									<p class="font-jp text-base font-bold text-text-on-yellow">
										[ ??? · Tự nhớ chữ Nhật ]
									</p>
								{:else}
									<p class="font-jp text-base font-bold">
										{card.headword}
										<span class="text-xs font-normal">({card.reading})</span>
									</p>
								{/if}

								{#if card.sinoVi && (!hardModeHideKanji || card.matched)}
									<p class="text-[11px] font-bold opacity-85">Hán Việt: {card.sinoVi}</p>
								{/if}

								<p class="mt-1 text-xs font-medium leading-snug">
									Nghĩa: {card.meaningVi}
								</p>
							</div>

							{#if card.usedHiraganaOnly && kanjiOnly}
								<a
									href={resolve(`/kanji-studio?kanji=${encodeURIComponent(kanjiOnly)}`)}
									class="mt-2 inline-flex items-center gap-1 rounded-lg bg-bg-surface px-2 py-1 text-[11px] font-bold text-text-primary hover:bg-bg-yellow-soft"
								>
									<PenTool class="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
									<span>Quên Kanji {card.headword}? Tập chép 3 ô</span>
								</a>
							{/if}
						</div>
					{/each}
				</div>
			</div>

			<!-- SOCRATIC ACTIVE RECALL CONVERSATION -->
			<div
				bind:this={srsChatEl}
				class="max-h-[430px] min-h-[280px] space-y-4 overflow-y-auto bg-bg-canvas p-4 sm:p-5"
			>
				{#each srsMessages as msg (msg.id)}
					{#if msg.role === 'assistant'}
						<div class="flex flex-col items-start">
							<div class="max-w-[90%] rounded-2xl border border-border-default bg-bg-surface p-4 shadow-card sm:max-w-[82%]">
								<span class="mb-1 block text-[11px] font-bold text-text-secondary">
									Duro AI Sensei · Người dẫn dắt Socratic
								</span>
								<div class="text-base text-text-primary">
									<StreamingRubyText
										text={msg.contentRuby}
										hideFurigana={!msg.showFurigana}
										isStreaming={Boolean(msg.isStreaming)}
									/>
									{#if msg.isStreaming}
										<span
											class="ml-1 inline-block h-4 w-1.5 animate-pulse rounded-sm bg-brand-yellow align-middle"
										></span>
									{/if}
								</div>

								{#if msg.translationVi}
									<button
										type="button"
										onclick={() => toggleSrsBubbleTranslation(msg.id)}
										class="mt-2.5 block w-full cursor-pointer rounded-xl bg-bg-subtle px-3 py-2 text-left text-xs leading-relaxed text-text-secondary"
									>
										<span class={msg.translationRevealed ? 'blur-none' : 'blur-[4px] select-none'}>
											{msg.translationVi}
										</span>
										{#if !msg.translationRevealed}
											<span class="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-text-primary">
												<Languages class="h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
												<span>Chạm để mở gợi ý nghĩa tiếng Việt</span>
											</span>
										{/if}
									</button>
								{/if}

								<div class="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-border-default pt-2">
									<button
										type="button"
										onclick={() => toggleSrsBubbleFurigana(msg.id)}
										class="rounded-lg border px-2 py-1 text-[11px] font-semibold {msg.showFurigana
											? 'border-brand-yellow bg-bg-yellow-tint text-text-on-yellow'
											: 'border-border-default bg-bg-canvas text-text-secondary'}"
									>
										あ Furigana: {msg.showFurigana ? 'Bật' : 'Tắt'}
									</button>
									<button
										type="button"
										onclick={() => speakJapanese(msg.contentRuby)}
										class="inline-flex items-center gap-1 rounded-lg border border-border-default bg-bg-canvas px-2 py-1 text-[11px] font-semibold text-text-primary hover:bg-bg-yellow-tint"
									>
										<Volume2 class="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
										<span>Nghe</span>
									</button>
								</div>
							</div>
						</div>
					{:else}
						<div class="flex flex-col items-end">
							<div class="max-w-[85%] rounded-2xl border border-brand-yellow/45 bg-bg-yellow-soft px-4 py-3 text-text-on-yellow">
								<StreamingRubyText
									text={msg.contentRuby}
									class="text-base font-medium text-text-on-yellow"
								/>
							</div>
							{#if msg.grammarFix?.hasError && msg.grammarFix.correctedRubyText}
								<div class="mt-1.5 max-w-[85%] rounded-xl border border-border-strong bg-bg-surface px-3 py-2 text-xs">
									<span class="font-bold text-brand-yellow-text">Sửa nhẹ trợ từ / chia thể: </span>
									<StreamingRubyText
										text={msg.grammarFix.correctedRubyText}
										class="font-semibold text-text-primary"
									/>
									{#if msg.grammarFix.shortReasonVi}
										<p class="mt-0.5 text-text-secondary">{msg.grammarFix.shortReasonVi}</p>
									{/if}
								</div>
							{/if}
						</div>
					{/if}
				{/each}
			</div>

			<!-- SRS RECALL FOOTER INPUT -->
			<div class="border-t border-border-default bg-bg-surface p-4">
				{#if srsSuggestions.length > 0 && !hardModeHideKanji}
					<div class="mb-3 flex flex-wrap gap-2">
						{#each srsSuggestions as sug, i (i)}
							<button
								type="button"
								onclick={() => (srsChatInput = stripRubyToPlain(sug.japaneseRubyText))}
								class="inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-canvas px-3 py-1.5 text-left text-xs font-medium text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-tint"
							>
								<Lightbulb class="h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
								<StreamingRubyText text={sug.japaneseRubyText} />
							</button>
						{/each}
					</div>
				{/if}

				<form
					onsubmit={(e) => {
						e.preventDefault();
						void sendSrsRecallTurn();
					}}
					class="flex items-center gap-2"
				>
					<button
						type="button"
						onclick={() => togglePushToTalk('srs')}
						aria-pressed={listeningTarget === 'srs'}
						class="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-all {listeningTarget ===
						'srs'
							? 'animate-pulse border-brand-yellow bg-brand-yellow text-text-on-yellow'
							: 'border-border-strong bg-bg-subtle text-text-primary hover:bg-bg-yellow-tint'}"
						aria-label={listeningTarget === 'srs'
							? 'Đang nghe... Bấm để dừng'
							: 'Nói câu — Đặt câu vận dụng bằng Micro'}
					>
						{#if listeningTarget === 'srs'}
							<MicOff class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
							<span class="hidden sm:inline">Đang nghe...</span>
						{:else}
							<Mic class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
							<span class="hidden sm:inline">Nói câu</span>
						{/if}
					</button>

					<label for="srs-recall-chat-input" class="sr-only">
						Đặt câu tiếng Nhật vận dụng các từ vựng mục tiêu
					</label>
					<input
						id="srs-recall-chat-input"
						type="text"
						maxlength="500"
						bind:value={srsChatInput}
						placeholder="Tự đặt câu tiếng Nhật chứa 1–2 từ khóa trên thanh nhiệm vụ..."
						class="h-11 min-w-0 flex-1 rounded-xl border border-border-strong bg-bg-canvas px-3.5 font-jp text-sm text-text-primary placeholder:font-sans placeholder:text-text-muted focus:border-brand-yellow focus:outline-none"
					/>

					<button
						type="submit"
						disabled={!srsChatInput.trim() || srsStreaming}
						class="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-brand-yellow px-4 text-sm font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow-hover disabled:opacity-50"
					>
						<span>Kiểm chứng</span>
						<Send class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
					</button>
				</form>
			</div>
		</section>
	{/if}
</div>
