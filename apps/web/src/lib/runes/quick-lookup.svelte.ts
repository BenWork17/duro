import { searchDictionary } from '$api/client';
import { uiPrefs } from '$runes/ui-prefs.svelte';
import type { KanjiEntry, TokenInfo, VocabEntry } from '$types/contracts';

export interface AnchorBox {
	top: number;
	left: number;
	bottom: number;
	width: number;
}

const JP_CHAR_REGEX = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\u{20000}-\u{2ebef}]/u;
const HAN_CHAR_REGEX = /[\u3400-\u4dbf\u4e00-\u9fff\u{20000}-\u{2ebef}]/u;

class QuickLookupController {
	isOpen = $state(false);
	suppressed = $state(false);
	selectedText = $state('');
	anchor = $state<AnchorBox>({ top: 0, left: 0, bottom: 0, width: 0 });
	isLoading = $state(false);
	matchedVocab = $state.raw<VocabEntry | null>(null);
	matchedKanji = $state.raw<KanjiEntry | null>(null);
	tokenHint = $state.raw<TokenInfo | null>(null);

	#abortCtrl: AbortController | null = null;
	#lookupSeq = 0;

	setSuppressed = (suppressed: boolean) => {
		this.suppressed = suppressed;
		if (suppressed) {
			this.close();
		}
	};

	openAt = (params: { text: string; rect: DOMRect | AnchorBox; token?: TokenInfo | null }) => {
		if (this.suppressed) return;
		const cleaned = params.text.trim();
		if (!cleaned || [...cleaned].length > 48) return;

		this.selectedText = cleaned;
		this.tokenHint = params.token ?? null;
		this.anchor = {
			top: params.rect.top,
			left: params.rect.left,
			bottom: params.rect.bottom,
			width: params.rect.width
		};
		this.isOpen = true;
		void this.#lookupTerm(
			params.token?.baseForm && params.token.baseForm !== '*' ? params.token.baseForm : cleaned
		);
	};

	handleDocumentSelection = () => {
		if (this.suppressed || !uiPrefs.quickLookup || typeof window === 'undefined') return;
		const sel = window.getSelection();
		if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;

		const activeEl = document.activeElement;
		if (
			activeEl &&
			(activeEl.tagName === 'INPUT' ||
				activeEl.tagName === 'TEXTAREA' ||
				activeEl.tagName === 'SELECT' ||
				(activeEl as HTMLElement).isContentEditable)
		) {
			return;
		}

		for (const node of [sel.anchorNode, sel.focusNode]) {
			const el = node instanceof Element ? node : node?.parentElement;
			if (
				el?.closest('[data-quick-lookup-popover]') ||
				el?.closest('[data-quick-lookup-disabled]') ||
				el?.closest('input, textarea, select, [contenteditable="true"]')
			) {
				return;
			}
		}

		const text = sel.toString().trim();
		if (!text || [...text].length > 36 || !JP_CHAR_REGEX.test(text)) {
			return;
		}

		const range = sel.getRangeAt(0);
		const rect = range.getBoundingClientRect();
		if (rect.width === 0 && rect.height === 0) return;

		this.openAt({ text, rect, token: null });
	};

	close = () => {
		this.#lookupSeq += 1;
		this.#abortCtrl?.abort();
		this.isOpen = false;
		this.isLoading = false;
	};

	async #lookupTerm(term: string) {
		const seq = ++this.#lookupSeq;
		this.#abortCtrl?.abort();
		this.#abortCtrl = new AbortController();
		this.isLoading = true;
		this.matchedVocab = null;
		this.matchedKanji = null;

		try {
			const isSingleKanji = [...term].length === 1 && HAN_CHAR_REGEX.test(term);
			const res = await searchDictionary({
				q: term,
				tab: isSingleKanji ? 'kanji' : 'vocab',
				dir: 'auto',
				limit: 4,
				signal: this.#abortCtrl.signal
			});
			if (seq !== this.#lookupSeq) return;

			this.matchedVocab = res.vocabItems?.[0] ?? null;
			this.matchedKanji = res.kanjiItems?.[0] ?? null;
			this.isLoading = false;
		} catch (err) {
			if ((err as Error).name === 'AbortError') return;
			if (seq === this.#lookupSeq) {
				this.isLoading = false;
			}
		}
	}
}

export const quickLookup = new QuickLookupController();
