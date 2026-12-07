import { browser } from '$app/environment';
import { SvelteSet } from 'svelte/reactivity';
import * as wanakana from 'wanakana';
import {
	FALLBACK_VOCAB,
	searchDictionary,
	suggestDictionary
} from '$api/client';
import type {
	KanjiMiniCard,
	OmniSuggestItem,
	SearchDirection,
	SearchResponse,
	SearchTab,
	VocabEntry
} from '$types/contracts';
import type { WorkerSearchReply } from '$workers/core-search.worker';

class OmniSearchController {
	query = $state('');
	activeTab = $state<SearchTab>('vocab');
	direction = $state<SearchDirection>('auto');
	selectedRadicals = $state.raw<string[]>([]);
	isDropdownOpen = $state(false);
	isSuggestLoading = $state(false);
	isSearchLoading = $state(false);
	activeHighlightIdx = $state(-1);
	localWorkerTookMs = $state(0);

	// Use $state.raw so large dictionary arrays bypass deep Proxy wrapping overhead
	instantHits = $state.raw<OmniSuggestItem[]>([]);
	mergedHits = $state.raw<OmniSuggestItem[]>([]);
	activeSearchResult = $state.raw<SearchResponse | null>(null);

	// Contextual word & Kanji breakdown synced to ContextualStudyRail in AdaptiveRightRail
	focusedVocab = $state.raw<VocabEntry>(FALLBACK_VOCAB[0]);
	focusedKanjiList = $state.raw<KanjiMiniCard[]>(FALLBACK_VOCAB[0].kanjiBreakdown ?? []);

	kanaPreview = $derived.by(() => {
		const q = this.query.trim();
		if (!q || !/^[a-zA-Z\s'-]+$/.test(q) || !wanakana.isRomaji(q)) return null;
		const hira = wanakana.toHiragana(q, { IMEMode: true });
		return hira !== q ? hira : null;
	});

	groupedHits = $derived.by(() => {
		const vocab: OmniSuggestItem[] = [];
		const kanji: OmniSuggestItem[] = [];
		const grammar: OmniSuggestItem[] = [];
		const examples: OmniSuggestItem[] = [];
		for (const h of this.mergedHits) {
			if (h.type === 'vocab') vocab.push(h);
			else if (h.type === 'kanji') kanji.push(h);
			else if (h.type === 'grammar') grammar.push(h);
			else examples.push(h);
		}
		return { vocab, kanji, grammar, examples };
	});

	visualHits = $derived.by(() => [
		...this.groupedHits.vocab,
		...this.groupedHits.kanji,
		...this.groupedHits.grammar,
		...this.groupedHits.examples
	]);

	#worker: Worker | null = null;
	#suggestAbort: AbortController | null = null;
	#searchAbort: AbortController | null = null;
	#debounceTimer: ReturnType<typeof setTimeout> | null = null;
	#suggestSeq = 0;
	#instantSeq = 0;
	#searchSeq = 0;

	initWorker() {
		if (!browser || this.#worker) return;
		try {
			this.#worker = new Worker(
				new URL('../workers/core-search.worker.ts', import.meta.url),
				{ type: 'module' }
			);
			this.#worker.onmessage = (ev: MessageEvent<WorkerSearchReply>) => {
				if (ev.data.seq !== this.#suggestSeq) return;
				this.#instantSeq = ev.data.seq;
				this.localWorkerTookMs = ev.data.tookMs;
				this.instantHits = ev.data.hits;
				if (
					(this.mergedHits.length === 0 || this.isSuggestLoading) &&
					ev.data.hits.length > 0
				) {
					this.mergedHits = ev.data.hits;
				}
			};
		} catch {
			// Safe fallback in test/headless environments without Worker constructor
			this.#worker = null;
		}
	}

	setQuery = (nextQuery: string, openDropdown = true) => {
		this.query = nextQuery;
		this.activeHighlightIdx = -1;
		const trimmed = nextQuery.trim();
		const seq = ++this.#suggestSeq;

		if (!trimmed) {
			this.#cancelSuggest();
			this.#instantSeq = seq;
			this.instantHits = [];
			this.mergedHits = [];
			this.isSuggestLoading = false;
			if (!openDropdown) this.isDropdownOpen = false;
			return;
		}

		this.instantHits = [];
		this.initWorker();
		if (openDropdown) this.isDropdownOpen = true;

		// Phase 1 (< 3ms, 0ms debounce): Instant Local Web Worker query
		this.#worker?.postMessage({
			seq,
			query: trimmed,
			tab: this.activeTab,
			dir: this.direction,
			limit: 14
		});

		// Phase 2 (Parallel): Go 1.24 SQLite FTS5 /api/v1/dict/suggest with AbortController
		this.#cancelSuggest();
		this.isSuggestLoading = true;
		this.#debounceTimer = setTimeout(() => {
			void this.#fetchRemoteSuggest(trimmed, seq);
		}, 45);
	};

	appendChar = (char: string) => {
		this.setQuery(`${this.query}${char}`, true);
	};

	toggleDirection = () => {
		this.direction =
			this.direction === 'auto'
				? 'javi'
				: this.direction === 'javi'
					? 'vija'
					: 'auto';
		if (this.query.trim()) {
			this.setQuery(this.query, this.isDropdownOpen);
		}
	};

	setTab = (tab: SearchTab) => {
		this.activeTab = tab;
	};

	toggleRadical = (radicalChar: string) => {
		if (this.selectedRadicals.includes(radicalChar)) {
			this.selectedRadicals = this.selectedRadicals.filter((r) => r !== radicalChar);
		} else {
			this.selectedRadicals = [...this.selectedRadicals, radicalChar];
		}
	};

	clearRadicals = () => {
		this.selectedRadicals = [];
	};

	closeDropdown = () => {
		this.isDropdownOpen = false;
		this.activeHighlightIdx = -1;
	};

	setFocusedContext = (vocab?: VocabEntry | null, extraKanji?: KanjiMiniCard[]) => {
		if (vocab) {
			this.focusedVocab = vocab;
			this.focusedKanjiList = vocab.kanjiBreakdown ?? extraKanji ?? [];
		} else if (extraKanji !== undefined) {
			this.focusedKanjiList = extraKanji;
		}
	};

	/** Full race-free search against GET /api/v1/dict/search (with AbortController) */
	runFullSearch = async (params: {
		q: string;
		tab?: SearchTab;
		dir?: SearchDirection;
		jlpt?: string;
		radicals?: string[];
	}): Promise<SearchResponse> => {
		const tab = params.tab ?? this.activeTab;
		const dir = params.dir ?? this.direction;
		const seq = ++this.#searchSeq;

		this.#searchAbort?.abort();
		this.#searchAbort = new AbortController();
		this.isSearchLoading = true;

		try {
			const res = await searchDictionary({
				q: params.q,
				tab,
				dir,
				jlpt: params.jlpt,
				radicals: params.radicals ?? this.selectedRadicals,
				limit: 24,
				signal: this.#searchAbort.signal
			});

			if (seq === this.#searchSeq) {
				this.activeSearchResult = res;
				if (res.vocabItems && res.vocabItems.length > 0) {
					this.setFocusedContext(res.vocabItems[0]);
				} else if (res.kanjiItems && res.kanjiItems.length > 0) {
					this.setFocusedContext(
						null,
						res.kanjiItems.slice(0, 4).map((k) => ({
							char: k.char,
							sinoVietnamese: k.sinoVietnamese,
							meaningVi: k.meaningVi,
							jlptLevel: k.jlptLevel,
							strokeCount: k.strokeCount
						}))
					);
				} else {
					this.focusedKanjiList = [];
				}
				this.isSearchLoading = false;
			}
			return res;
		} catch (err) {
			if (seq === this.#searchSeq) {
				this.isSearchLoading = false;
			}
			throw err;
		}
	};

	async #fetchRemoteSuggest(trimmed: string, seq: number) {
		this.#suggestAbort = new AbortController();
		try {
			const res = await suggestDictionary({
				q: trimmed,
				limit: 14,
				signal: this.#suggestAbort.signal
			});
			if (seq !== this.#suggestSeq) return;

			const seen = new SvelteSet<string>();
			const combined: OmniSuggestItem[] = [];

			for (const hit of res.hits ?? []) {
				const key = `${hit.type}:${hit.headword}`;
				seen.add(key);
				combined.push(hit);
			}
			if (this.#instantSeq === seq) {
				for (const localHit of this.instantHits) {
					const key = `${localHit.type}:${localHit.headword}`;
					if (!seen.has(key) && combined.length < 16) {
						seen.add(key);
						combined.push(localHit);
					}
				}
			}

			this.mergedHits = combined;
			this.isSuggestLoading = false;
		} catch (err) {
			if ((err as Error).name === 'AbortError') return;
			if (seq === this.#suggestSeq) {
				this.isSuggestLoading = false;
			}
		}
	}

	#cancelSuggest() {
		if (this.#debounceTimer) {
			clearTimeout(this.#debounceTimer);
			this.#debounceTimer = null;
		}
		this.#suggestAbort?.abort();
	}
}

export const omniSearch = new OmniSearchController();
