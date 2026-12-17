import {
	deleteAiConversationThread,
	getAiConversationThread,
	upsertAiConversationThread,
	type AiConversationMessageRecord
} from '$db/duro-db';
import { streamAiExplain } from '$lib/ai/ndjson-client';
import { cancelJapaneseSpeech, speakJapaneseText } from '$japanese/tts';
import { uiPrefs } from '$runes/ui-prefs.svelte';
import type {
	AIBackendMode,
	AIExplainRequest,
	AIGrammarFix,
	AIRegisterVariant,
	AIStreamEvent,
	JlptLevel
} from '$types/contracts';

function buildDrawerThreadContextKey(req: AIExplainRequest): string {
	const tType = req.targetType ?? 'vocab';
	const rawKey = (req.targetId ?? req.targetText ?? 'general').trim().slice(0, 120);
	return `drawer:${tType}:${rawKey}`;
}

class AiSenseiDrawerController {
	isOpen = $state(false);
	isPinned = $state(false);
	activeRequest = $state<AIExplainRequest | null>(null);
	isStreaming = $state(false);

	userJlptLevel = $state<JlptLevel>('N3');
	backendMode = $state<AIBackendMode>('local_demo');
	cacheHit = $state(false);

	streamedText = $state('');
	grammarFix = $state<AIGrammarFix | null>(null);
	naturalnessScore = $state<number | null>(null);
	registerVariants = $state.raw<AIRegisterVariant[]>([]);
	translationVi = $state<string | null>(null);
	followUpChips = $state.raw<string[]>([]);
	historyMessages = $state.raw<AiConversationMessageRecord[]>([]);
	errorMessageVi = $state<string | null>(null);
	ttsRate = $state<0.75 | 1.0>(1.0);

	#abortCtrl: AbortController | null = null;
	#requestSeq = 0;
	#historyEpoch = 0;
	#hasExplicitLevelOverride = false;

	#resolveLevel(explicit?: JlptLevel | string): JlptLevel {
		if (
			explicit === 'N5' ||
			explicit === 'N4' ||
			explicit === 'N3' ||
			explicit === 'N2' ||
			explicit === 'N1'
		) {
			return explicit;
		}
		if (this.#hasExplicitLevelOverride) {
			return this.userJlptLevel;
		}
		return uiPrefs.targetJlpt;
	}

	openExplain = (req: AIExplainRequest): void => {
		const resolvedLvl = this.#resolveLevel(req.userJlptLevel);
		if (!this.#hasExplicitLevelOverride) {
			this.userJlptLevel = resolvedLvl;
		}
		const normalized: AIExplainRequest = {
			...req,
			mode: req.mode ?? 'micro_tutor',
			targetType: req.targetType ?? 'vocab',
			userJlptLevel: resolvedLvl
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
			userJlptLevel: this.#resolveLevel()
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
			userJlptLevel: this.#resolveLevel()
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
			userJlptLevel: this.#resolveLevel()
		};
		this.activeRequest = nextReq;
		this.isOpen = true;
		void this.#executeExplain(nextReq);
	};

	setJlptLevel = (level: JlptLevel): void => {
		this.#hasExplicitLevelOverride = true;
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
		speakJapaneseText(rubyOrPlainText, {
			rate: customRate ?? this.ttsRate,
			voiceURI: uiPrefs.ttsVoiceURI
		});
	};

	/**
	 * Chỉ đọc câu/từ tiếng Nhật mục tiêu trên header Drawer (không đọc đoạn giải thích tiếng Việt).
	 */
	speakActiveTargetJapanese = (): void => {
		if (this.grammarFix?.correctedRubyText) {
			this.speakJapanese(this.grammarFix.correctedRubyText);
			return;
		}
		const rawTarget = (this.activeRequest?.targetText ?? '')
			.replace(
				/\[[^\]]*(?:[àáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵđ]|Chọn)[^\]]*\]/gi,
				''
			)
			.trim();
		if (rawTarget) {
			this.speakJapanese(rawTarget);
		}
	};

	resetConversationHistory = async (): Promise<void> => {
		this.#historyEpoch += 1;
		this.stopStreaming();
		const current = this.activeRequest;
		this.historyMessages = [];
		this.streamedText = '';
		if (!current) return;
		const contextKey = buildDrawerThreadContextKey(current);
		await deleteAiConversationThread(contextKey);
	};

	stopStreaming = (): void => {
		this.#requestSeq += 1;
		this.#abortCtrl?.abort();
		this.#abortCtrl = null;
		this.isStreaming = false;
	};

	close = (): void => {
		this.stopStreaming();
		cancelJapaneseSpeech();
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
		const historyEpoch = this.#historyEpoch;
		const contextKey = buildDrawerThreadContextKey(req);

		this.isStreaming = true;
		this.cacheHit = false;
		this.streamedText = '';
		this.grammarFix = null;
		this.naturalnessScore = null;
		this.registerVariants = [];
		this.translationVi = null;
		this.followUpChips = [];
		this.errorMessageVi = null;

		let priorMessages: AiConversationMessageRecord[] = [];
		try {
			const existingThread = await getAiConversationThread(contextKey);
			if (seq === this.#requestSeq && historyEpoch === this.#historyEpoch && !ctrl.signal.aborted) {
				priorMessages = existingThread?.messages ?? [];
				this.historyMessages = priorMessages;
			}
		} catch {
			// Ignore IndexedDB lookup failure
		}

		if (seq !== this.#requestSeq || historyEpoch !== this.#historyEpoch || ctrl.signal.aborted) {
			return;
		}

		try {
			await streamAiExplain(
				req,
				(ev: AIStreamEvent) => {
					if (seq !== this.#requestSeq || historyEpoch !== this.#historyEpoch || ctrl.signal.aborted) {
						return;
					}
					this.#applyStreamEvent(ev);
				},
				ctrl.signal
			);
		} catch (err) {
			if (seq !== this.#requestSeq || historyEpoch !== this.#historyEpoch || ctrl.signal.aborted) {
				return;
			}
			this.errorMessageVi =
				err instanceof Error ? err.message : 'Không thể kết nối tới Duro AI Sensei.';
		} finally {
			if (seq === this.#requestSeq) {
				this.isStreaming = false;
				if (
					historyEpoch === this.#historyEpoch &&
					!ctrl.signal.aborted &&
					this.streamedText.trim()
				) {
					const nowIso = new Date().toISOString();
					const promptLabel =
						req.customQuestionVi?.trim() ||
						req.promptChipId?.trim() ||
						req.targetText.trim();
					const nextMessages: AiConversationMessageRecord[] = [
						...priorMessages.slice(-10),
						{
							id: `u-${Date.now()}`,
							role: 'user',
							contentRuby: promptLabel,
							timestamp: nowIso
						},
						{
							id: `a-${Date.now() + 1}`,
							role: 'assistant',
							contentRuby: this.streamedText,
							translationVi: this.translationVi ?? undefined,
							timestamp: nowIso
						}
					];
					this.historyMessages = nextMessages;
					void upsertAiConversationThread({
						mode: req.mode ?? 'micro_tutor',
						contextKey,
						messages: nextMessages
					}).catch(() => {});
				}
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
