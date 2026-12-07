import { searchDictionary } from '$api/client';
import { uiPrefs } from '$runes/ui-prefs.svelte';
import type { KanjiEntry, TokenInfo, VocabEntry } from '$types/contracts';

export interface AnchorBox {
	top: number;
	left: number;
	bottom: number;
	width: number;
}

const JP_CHAR_REGEX = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/;

class QuickLookupController {
	isOpen = $state(false);
	selectedText = $state('');
	anchor = $state<AnchorBox>({ top: 0, left: 0, bottom: 0, width: 0 });
	isLoading = $state(false);
	matchedVocab = $state.raw<VocabEntry | null>(null);
	matchedKanji = $state.raw<KanjiEntry | null>(null);
	tokenHint = $state.raw<TokenInfo | null>(null);

	#abortCtrl: AbortController | null = null;

	openAt = (params: { text: string; rect: DOMRect | AnchorBox; token?: TokenInfo | null }) => {
		const cleaned = params.text.trim();
		if (!cleaned || cleaned.length > 48) return;

		this.selectedText = cleaned;
		this.tokenHint = params.token ?? null;
		this.anchor = {
			top: params.rect.top,
			left: params.rect.left,
			bottom: params.rect.bottom,
			width: params.rect.width
		};
		this.isOpen = true;
		void this.#lookupTerm(params.token?.baseForm && params.token.baseForm !== '*' ? params.token.baseForm : cleaned);
	};

	handleDocumentSelection = () => {
		if (!uiPrefs.quickLookup || typeof window === 'undefined') return;
		const sel = window.getSelection();
		if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;

		const activeEl = document.activeElement;
		if (
			activeEl &&
			(activeEl.tagName === 'INPUT' ||
				activeEl.tagName === 'TEXTAREA' ||
				(activeEl as HTMLElement).isContentEditable)
		) {
			return;
		}

		const anchorNode = sel.anchorNode;
		if (anchorNode instanceof Element && anchorNode.closest('[data-quick-lookup-popover]')) {
			return;
		}
		if (anchorNode?.parentElement?.closest('[data-quick-lookup-popover]')) {
			return;
		}

		const text = sel.toString().trim();
		if (!text || text.length > 36 || !JP_CHAR_REGEX.test(text)) {
			return;
		}

		const range = sel.getRangeAt(0);
		const rect = range.getBoundingClientRect();
		if (rect.width === 0 && rect.height === 0) return;

		this.openAt({ text, rect, token: null });
	};

	close = () => {
		this.#abortCtrl?.abort();
		this.isOpen = false;
		this.isLoading = false;
	};

	async #lookupTerm(term: string) {
		this.#abortCtrl?.abort();
		this.#abortCtrl = new AbortController();
		this.isLoading = true;
		this.matchedVocab = null;
		this.matchedKanji = null;

		try {
			const res = await searchDictionary({
				q: term,
				tab: term.length === 1 && /[\u4e00-\u9fff]/.test(term) ? 'kanji' : 'vocab',
				dir: 'javi',
				limit: 4,
				signal: this.#abortCtrl.signal
			});

			this.matchedVocab = res.vocabItems?.[0] ?? null;
			this.matchedKanji = res.kanjiItems?.[0] ?? null;
			this.isLoading = false;
		} catch (err) {
			if ((err as Error).name === 'AbortError') return;
			this.isLoading = false;
		}
	}
}

export const quickLookup = new QuickLookupController();
