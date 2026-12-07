import { browser } from '$app/environment';
import { streamAiExplain } from '$lib/ai/ndjson-client';
import { stripRubyToPlain } from '$japanese/ruby-parser';
import type {
	AIBackendMode,
	AIExplainRequest,
	AIGrammarFix,
	AIRegisterVariant,
	AIStreamEvent,
	JlptLevel
} from '$types/contracts';

class AiSenseiDrawerController {
	isOpen = $state(false);
	isPinned = $state(false);
	activeRequest = $state<AIExplainRequest | null>(null);
	isStreaming = $state(false);

	userJlptLevel = $state<JlptLevel>('N4');
	backendMode = $state<AIBackendMode>('local_demo');
	cacheHit = $state(false);

	streamedText = $state('');
	grammarFix = $state<AIGrammarFix | null>(null);
	naturalnessScore = $state<number | null>(null);
	registerVariants = $state.raw<AIRegisterVariant[]>([]);
	translationVi = $state<string | null>(null);
	followUpChips = $state.raw<string[]>([]);
	errorMessageVi = $state<string | null>(null);
	ttsRate = $state<0.75 | 1.0>(1.0);

	#abortCtrl: AbortController | null = null;
	#requestSeq = 0;

	openExplain = (req: AIExplainRequest): void => {
		const normalized: AIExplainRequest = {
			...req,
			mode: req.mode ?? 'micro_tutor',
			targetType: req.targetType ?? 'vocab',
			userJlptLevel: req.userJlptLevel ?? this.userJlptLevel
		};
		this.activeRequest = normalized;
		this.isOpen = true;
		void this.#executeExplain(normalized);
	};

	openRegisterCheck = (sentence: string): void => {
		const cleaned = sentence.trim() || 'あなたは何を食べたいですか？';
		this.openExplain({
			mode: 'register_check',
			targetType: 'sentence',
			targetText: cleaned,
			userJlptLevel: this.userJlptLevel
		});
	};

	selectPromptChip = (chipId: string, questionVi?: string): void => {
		const base = this.activeRequest;
		if (!base) return;
		const nextReq: AIExplainRequest = {
			...base,
			mode: 'micro_tutor',
			promptChipId: chipId,
			customQuestionVi: questionVi,
			userJlptLevel: this.userJlptLevel
		};
		this.activeRequest = nextReq;
		void this.#executeExplain(nextReq);
	};

	askFollowUp = (questionVi: string): void => {
		const trimmed = questionVi.trim();
		if (!trimmed) return;
		const base = this.activeRequest ?? {
			mode: 'micro_tutor',
			targetType: 'vocab',
			targetText: trimmed
		};
		const nextReq: AIExplainRequest = {
			...base,
			customQuestionVi: trimmed,
			promptChipId: undefined,
			userJlptLevel: this.userJlptLevel
		};
		this.activeRequest = nextReq;
		this.isOpen = true;
		void this.#executeExplain(nextReq);
	};

	setJlptLevel = (level: JlptLevel): void => {
		this.userJlptLevel = level;
		if (this.activeRequest) {
			const updated: AIExplainRequest = {
				...this.activeRequest,
				userJlptLevel: level
			};
			this.activeRequest = updated;
			void this.#executeExplain(updated);
		}
	};

	setTtsRate = (rate: 0.75 | 1.0): void => {
		this.ttsRate = rate;
	};

	speakJapanese = (rubyOrPlainText: string, customRate?: number): void => {
		if (!browser || !('speechSynthesis' in window)) return;
		const plain = stripRubyToPlain(rubyOrPlainText).trim();
		if (!plain) return;
		window.speechSynthesis.cancel();
		const utter = new SpeechSynthesisUtterance(plain);
		utter.lang = 'ja-JP';
		utter.rate = customRate ?? this.ttsRate;
		const voices = window.speechSynthesis.getVoices();
		const jaVoice = voices.find((v) => v.lang === 'ja-JP' || v.lang.startsWith('ja'));
		if (jaVoice) utter.voice = jaVoice;
		window.speechSynthesis.speak(utter);
	};

	stopStreaming = (): void => {
		this.#abortCtrl?.abort();
		this.#abortCtrl = null;
		this.isStreaming = false;
	};

	close = (): void => {
		this.stopStreaming();
		if (browser && 'speechSynthesis' in window) {
			window.speechSynthesis.cancel();
		}
		this.isOpen = false;
	};

	togglePin = (): void => {
		this.isPinned = !this.isPinned;
	};

	async #executeExplain(req: AIExplainRequest): Promise<void> {
		this.#abortCtrl?.abort();
		const ctrl = new AbortController();
		this.#abortCtrl = ctrl;
		const seq = ++this.#requestSeq;

		this.isStreaming = true;
		this.cacheHit = false;
		this.streamedText = '';
		this.grammarFix = null;
		this.naturalnessScore = null;
		this.registerVariants = [];
		this.translationVi = null;
		this.followUpChips = [];
		this.errorMessageVi = null;

		try {
			await streamAiExplain(
				req,
				(ev: AIStreamEvent) => {
					if (seq !== this.#requestSeq) return;
					this.#applyStreamEvent(ev);
				},
				ctrl.signal
			);
		} catch (err) {
			if (seq !== this.#requestSeq || ctrl.signal.aborted) return;
			this.errorMessageVi =
				err instanceof Error ? err.message : 'Không thể kết nối tới Duro AI Sensei.';
		} finally {
			if (seq === this.#requestSeq) {
				this.isStreaming = false;
			}
		}
	}

	#applyStreamEvent(ev: AIStreamEvent): void {
		if (ev.backendMode) {
			this.backendMode = ev.backendMode;
		}
		if (ev.cacheHit) {
			this.cacheHit = true;
		}

		switch (ev.type) {
			case 'demo_notice':
				this.backendMode = ev.backendMode ?? 'local_demo';
				break;

			case 'turn_evaluation':
			case 'register_breakdown':
				if (ev.grammarFix) {
					this.grammarFix = ev.grammarFix;
				}
				if (typeof ev.naturalnessScore === 'number') {
					this.naturalnessScore = ev.naturalnessScore;
				}
				if (ev.registerVariants && ev.registerVariants.length > 0) {
					this.registerVariants = ev.registerVariants;
				}
				break;

			case 'reply_delta':
				if (ev.deltaText) {
					this.streamedText += ev.deltaText;
				}
				break;

			case 'turn_metadata':
				if (ev.translationVi) {
					this.translationVi = ev.translationVi;
				}
				if (ev.followUpChips && ev.followUpChips.length > 0) {
					this.followUpChips = ev.followUpChips;
				}
				if (ev.registerVariants && ev.registerVariants.length > 0) {
					this.registerVariants = ev.registerVariants;
				}
				if (typeof ev.naturalnessScore === 'number') {
					this.naturalnessScore = ev.naturalnessScore;
				}
				if (ev.grammarFix) {
					this.grammarFix = ev.grammarFix;
				}
				break;

			case 'error':
				this.errorMessageVi =
					ev.detailVi ?? 'Đã xảy ra lỗi khi phân tích cùng Duro AI Sensei.';
				break;
		}
	}
}

export const aiDrawer = new AiSenseiDrawerController();
