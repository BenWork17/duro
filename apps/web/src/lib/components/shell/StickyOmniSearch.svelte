<script lang="ts">
	import {
		ArrowLeftRight,
		Flame,
		Mic,
		PenTool,
		Puzzle,
		Search,
		X
	} from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { base, resolve } from '$app/paths';
	import { page } from '$app/state';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import AccountMenuChip from '$components/auth/AccountMenuChip.svelte';
	import DuroPenguinLogo from '$components/brand/DuroPenguinLogo.svelte';
	import RadicalPickerPopover from '$components/dictionary/RadicalPickerPopover.svelte';
	import HandwritingLookupModal from '$components/kanji/HandwritingLookupModal.svelte';
	import { stripBasePath } from '$components/shell/HybridAppShell.svelte';
	import { recordSearchHistory, type SearchHistoryMeta } from '$db/duro-db';
	import { useDashboardLearningStats } from '$runes/dexie-live.svelte';
	import { omniSearch } from '$runes/omni-search.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import type { OmniSuggestItem, SearchTab } from '$types/contracts';

	interface WebSpeechRecognitionInstance {
		lang: string;
		interimResults: boolean;
		maxAlternatives: number;
		onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
		onerror: (() => void) | null;
		onend: (() => void) | null;
		start: () => void;
		stop: () => void;
	}

	let searchInputEl = $state<HTMLInputElement | null>(null);
	let handwritingOpen = $state(false);
	let radicalOpen = $state(false);
	let isListeningVoice = $state(false);
	let voiceToast = $state<string | null>(null);

	const stats = useDashboardLearningStats();
	const currentPath = $derived(stripBasePath(page.url.pathname, base));
	const isAuthRoute = $derived(currentPath === '/auth' || currentPath.startsWith('/auth/'));
	const isWideAdminStage = $derived(
		currentPath === '/admin' || currentPath.startsWith('/admin/')
	);
	const isUltraWideStudioStage = $derived(
		currentPath === '/jlpt' ||
			currentPath.startsWith('/jlpt/') ||
			currentPath === '/ai-sensei' ||
			currentPath.startsWith('/ai-sensei/') ||
			currentPath === '/kanji-studio' ||
			currentPath.startsWith('/kanji-studio/')
	);
	const containerMaxClass = $derived(
		isUltraWideStudioStage ? 'max-w-[1360px]' : isWideAdminStage ? 'max-w-6xl' : 'max-w-5xl'
	);

	let recognitionRef: WebSpeechRecognitionInstance | null = null;
	let voiceToastTimer: ReturnType<typeof setTimeout> | null = null;
	let lastSyncedSearchHref = '';

	const isListboxVisible = $derived(
		omniSearch.isDropdownOpen && omniSearch.visualHits.length > 0
	);

	// Sync input box, direction & radicals whenever /search URL changes (including Browser Back to empty /search)
	$effect(() => {
		const href = page.url.href;
		if (currentPath === '/search' && href !== lastSyncedSearchHref) {
			lastSyncedSearchHref = href;
			const urlQ = page.url.searchParams.get('q') ?? '';
			const urlDir = page.url.searchParams.get('dir');
			const urlRads = page.url.searchParams.get('radicals');
			omniSearch.closeDropdown();
			omniSearch.query = urlQ;
			if (urlDir === 'auto' || urlDir === 'javi' || urlDir === 'vija') {
				omniSearch.direction = urlDir;
			} else {
				omniSearch.direction = 'auto';
			}
			omniSearch.selectedRadicals = urlRads
				? urlRads
						.split(',')
						.map((s) => s.trim())
						.filter(Boolean)
				: [];
		} else if (currentPath !== '/search') {
			lastSyncedSearchHref = '';
		}
	});

	// Clean up Web Speech recognition & toast timer on component teardown
	$effect(() => {
		return () => {
			if (voiceToastTimer) clearTimeout(voiceToastTimer);
			try {
				recognitionRef?.stop();
			} catch {
				// Ignore inactive recognition stop errors
			}
			recognitionRef = null;
		};
	});

	function handleGlobalKeydown(e: KeyboardEvent) {
		if (isAuthRoute) return;
		const isCmdK = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k';
		if (isCmdK) {
			e.preventDefault();
			searchInputEl?.focus();
			searchInputEl?.select();
			return;
		}

		const target = e.target as HTMLElement | null;
		const isEditable =
			target &&
			(target.tagName === 'INPUT' ||
				target.tagName === 'TEXTAREA' ||
				target.tagName === 'SELECT' ||
				target.isContentEditable);

		if (!isEditable && e.key === '/') {
			e.preventDefault();
			searchInputEl?.focus();
		}
	}

	function submitSearch(
		customQuery?: string,
		customTab?: SearchTab,
		historyMeta?: SearchHistoryMeta
	) {
		const q = (customQuery ?? omniSearch.query).trim();
		// Reset tab to 'vocab' when submitting a fresh query from outside /search unless caller specified a tab
		const resolvedTab: SearchTab =
			customTab ?? (currentPath === '/search' ? omniSearch.activeTab : 'vocab');
		if (!customTab && currentPath !== '/search') {
			omniSearch.setTab('vocab');
		}
		omniSearch.closeDropdown();
		radicalOpen = false;

		if (!q && omniSearch.selectedRadicals.length === 0) {
			void goto(resolve('/search'));
			return;
		}

		if (q) {
			void recordSearchHistory(resolvedTab, q, historyMeta).catch(() => {});
		}

		const params = new SvelteURLSearchParams();
		if (q) params.set('q', q);
		params.set('tab', resolvedTab);
		params.set('dir', omniSearch.direction);
		if (omniSearch.selectedRadicals.length > 0) {
			params.set('radicals', omniSearch.selectedRadicals.join(','));
		}
		void goto(resolve(`/search?${params.toString()}`));
	}

	function handleToggleDirection() {
		omniSearch.toggleDirection();
		if (currentPath === '/search') {
			const q = omniSearch.query.trim();
			const urlTab = (page.url.searchParams.get('tab') as SearchTab | null) ?? omniSearch.activeTab;
			const urlJlpt = page.url.searchParams.get('jlpt') ?? '';
			const params = new SvelteURLSearchParams();
			if (q) params.set('q', q);
			params.set('tab', urlTab);
			params.set('dir', omniSearch.direction);
			if (urlJlpt) params.set('jlpt', urlJlpt);
			if (omniSearch.selectedRadicals.length > 0) {
				params.set('radicals', omniSearch.selectedRadicals.join(','));
			}
			omniSearch.closeDropdown();
			void goto(resolve(`/search?${params.toString()}`), { keepFocus: true, noScroll: true });
		}
	}

	function handleSelectSuggest(hit: OmniSuggestItem) {
		const targetTab: SearchTab =
			hit.type === 'kanji'
				? 'kanji'
				: hit.type === 'grammar'
					? 'grammar'
					: hit.type === 'example'
						? 'examples'
						: 'vocab';
		omniSearch.query = hit.headword;
		omniSearch.setTab(targetTab);
		submitSearch(hit.headword, targetTab, {
			headword: hit.headword,
			reading: hit.reading,
			sinoVi: hit.sinoVietnamese,
			jlptLevel: hit.jlptLevel,
			summaryVi: hit.shortMeaningVi,
			targetType: hit.type === 'kanji' ? 'kanji' : hit.type === 'grammar' ? 'grammar' : 'vocab',
			targetId: hit.id
		});
	}

	function handleInputKeydown(e: KeyboardEvent) {
		if (e.isComposing || e.keyCode === 229) return;
		const hits = omniSearch.visualHits;
		if (e.key === 'Escape') {
			omniSearch.closeDropdown();
			return;
		}
		if (e.key === 'ArrowDown' && hits.length > 0) {
			e.preventDefault();
			omniSearch.isDropdownOpen = true;
			omniSearch.activeHighlightIdx = (omniSearch.activeHighlightIdx + 1) % hits.length;
			queueMicrotask(() => {
				document
					.getElementById(`omni-opt-${omniSearch.activeHighlightIdx}`)
					?.scrollIntoView({ block: 'nearest' });
			});
			return;
		}
		if (e.key === 'ArrowUp' && hits.length > 0) {
			e.preventDefault();
			omniSearch.isDropdownOpen = true;
			omniSearch.activeHighlightIdx =
				omniSearch.activeHighlightIdx <= 0 ? hits.length - 1 : omniSearch.activeHighlightIdx - 1;
			queueMicrotask(() => {
				document
					.getElementById(`omni-opt-${omniSearch.activeHighlightIdx}`)
					?.scrollIntoView({ block: 'nearest' });
			});
			return;
		}
		if (e.key === 'Enter') {
			e.preventDefault();
			if (
				omniSearch.isDropdownOpen &&
				omniSearch.activeHighlightIdx >= 0 &&
				hits[omniSearch.activeHighlightIdx]
			) {
				handleSelectSuggest(hits[omniSearch.activeHighlightIdx]);
			} else {
				submitSearch();
			}
		}
	}

	function handleHandwritingPick(char: string) {
		omniSearch.appendChar(char);
		searchInputEl?.focus();
	}

	function handleToggleVoiceSearch() {
		if (typeof window === 'undefined') return;
		if (isListeningVoice && recognitionRef) {
			try {
				recognitionRef.stop();
			} catch {
				// Ignore stop error
			}
			isListeningVoice = false;
			return;
		}

		const win = window as unknown as {
			SpeechRecognition?: new () => WebSpeechRecognitionInstance;
			webkitSpeechRecognition?: new () => WebSpeechRecognitionInstance;
		};
		const SpeechCtor = win.SpeechRecognition ?? win.webkitSpeechRecognition;

		if (!SpeechCtor) {
			voiceToast = 'Trình duyệt hiện tại chưa hỗ trợ nhận diện giọng nói Web Speech.';
			if (voiceToastTimer) clearTimeout(voiceToastTimer);
			voiceToastTimer = setTimeout(() => {
				voiceToast = null;
			}, 3000);
			return;
		}

		const rec = new SpeechCtor();
		rec.lang = omniSearch.direction === 'vija' ? 'vi-VN' : 'ja-JP';
		rec.interimResults = false;
		rec.maxAlternatives = 1;
		rec.onresult = (ev) => {
			const transcript = ev.results?.[0]?.[0]?.transcript?.trim() ?? '';
			if (transcript) {
				omniSearch.setQuery(transcript, true);
				submitSearch(transcript);
			}
		};
		rec.onerror = () => {
			isListeningVoice = false;
		};
		rec.onend = () => {
			isListeningVoice = false;
		};

		recognitionRef = rec;
		isListeningVoice = true;
		try {
			rec.start();
		} catch {
			isListeningVoice = false;
		}
	}
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

{#if !isAuthRoute}
	<header
		class="no-print sticky top-0 z-30 border-b border-border-default bg-bg-canvas/95 px-3 py-2 backdrop-blur-md sm:px-5 sm:py-2.5"
	>
		<div class="relative mx-auto flex flex-wrap items-center gap-1.5 sm:gap-2 {containerMaxClass}">
			<!-- Mobile Brand Badge -->
			<a
				href={resolve('/')}
				class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl md:hidden"
				aria-label="Trang chủ Duro"
			>
				<DuroPenguinLogo size={36} class="rounded-xl shadow-2xs" />
			</a>

			<!-- Direction Pill: Tự động (Nhật ⇄ Việt) -> Nhật → Việt -> Việt → Nhật -->
			<button
				type="button"
				onclick={handleToggleDirection}
				class="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border border-border-strong bg-bg-surface px-2.5 text-xs font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft sm:h-10 sm:gap-1.5 sm:px-3"
				title="Chuyển chiều tra cứu: Tự động (Nhật ⇄ Việt) → Nhật → Việt → Việt → Nhật"
			>
				<ArrowLeftRight class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				<span class="sr-only">
					Chiều tra cứu hiện tại: {omniSearch.direction === 'auto'
						? 'Tự động Nhật Việt'
						: omniSearch.direction === 'vija'
							? 'Việt sang Nhật'
							: 'Nhật sang Việt'} —
				</span>
				<span class="hidden sm:inline">
					{omniSearch.direction === 'auto'
						? 'Nhật ⇄ Việt'
						: omniSearch.direction === 'vija'
							? 'Việt → Nhật'
							: 'Nhật → Việt'}
				</span>
				<span class="sm:hidden">
					{omniSearch.direction === 'auto'
						? 'JA⇄VI'
						: omniSearch.direction === 'vija'
							? 'VI→JA'
							: 'JA→VI'}
				</span>
			</button>

			<!-- Duro Omni-Search Input Box + Grouped Instant Autocomplete -->
			<div class="relative order-last w-full sm:order-none sm:min-w-[180px] sm:flex-1">
				<div
					class="flex h-10 items-center rounded-xl border border-border-strong bg-bg-surface px-2.5 transition-shadow focus-within:border-brand-yellow focus-within:shadow-[var(--shadow-focus-yellow)] sm:h-11 sm:px-3"
				>
					<Search class="h-4 w-4 shrink-0 text-text-muted" strokeWidth={1.8} aria-hidden="true" />

					<input
						bind:this={searchInputEl}
						type="search"
						role="combobox"
						aria-autocomplete="list"
						aria-expanded={isListboxVisible}
						aria-controls="duro-omni-listbox"
						aria-activedescendant={isListboxVisible &&
						omniSearch.activeHighlightIdx >= 0 &&
						omniSearch.activeHighlightIdx < omniSearch.visualHits.length
							? `omni-opt-${omniSearch.activeHighlightIdx}`
							: undefined}
						value={omniSearch.query}
						oninput={(e) => omniSearch.setQuery((e.currentTarget as HTMLInputElement).value, true)}
						onfocus={() => {
							if (omniSearch.query.trim()) omniSearch.isDropdownOpen = true;
						}}
						onkeydown={handleInputKeydown}
						placeholder="Tra từ vựng, Kanji, ngữ pháp, Romaji (benkyou)... [ / ]"
						aria-label="Ô tìm kiếm từ điển đa năng Duro Omni-Search"
						autocomplete="off"
						class="h-full min-w-0 flex-1 bg-transparent px-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none sm:px-2.5"
					/>

					{#if omniSearch.kanaPreview}
						<span
							class="mr-1.5 hidden rounded-md bg-bg-yellow-tint px-2 py-0.5 font-jp text-xs font-semibold text-text-on-yellow sm:inline-block"
						>
							→ {omniSearch.kanaPreview}
						</span>
					{/if}

					{#if omniSearch.query}
						<button
							type="button"
							onclick={() => {
								omniSearch.setQuery('', false);
								searchInputEl?.focus();
							}}
							class="rounded-lg p-1 text-text-muted hover:bg-bg-subtle hover:text-text-primary"
							aria-label="Xóa từ khóa tìm kiếm"
						>
							<X class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						</button>
					{/if}

					<!-- Inline Multimodal Input Triggers: Vẽ tay | 214 Bộ thủ | Giọng nói -->
					<div class="ml-1 flex items-center gap-0.5 border-l border-border-default pl-1">
						<button
							type="button"
							onclick={() => {
								handwritingOpen = !handwritingOpen;
								radicalOpen = false;
								omniSearch.closeDropdown();
							}}
							class="inline-flex items-center gap-1 rounded-lg px-1.5 py-1.5 text-xs font-semibold transition-colors sm:px-2 {handwritingOpen
								? 'bg-brand-yellow text-text-on-yellow'
								: 'text-text-secondary hover:bg-bg-yellow-soft hover:text-text-on-yellow'}"
							title="Vẽ tay nhận diện chữ Hán bất biến thứ tự nét"
							aria-label="Vẽ tay tra Kanji"
						>
							<PenTool class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
							<span class="hidden lg:inline">Vẽ tay</span>
						</button>

						<button
							type="button"
							data-radical-trigger
							aria-expanded={radicalOpen}
							onclick={() => {
								radicalOpen = !radicalOpen;
								handwritingOpen = false;
								omniSearch.closeDropdown();
							}}
							class="inline-flex items-center gap-1 rounded-lg px-1.5 py-1.5 text-xs font-semibold transition-colors sm:px-2 {radicalOpen ||
							omniSearch.selectedRadicals.length > 0
								? 'bg-bg-yellow-soft text-text-on-yellow'
								: 'text-text-secondary hover:bg-bg-yellow-soft hover:text-text-on-yellow'}"
							title="Tra Kanji theo 214 Bộ thủ Kangxi"
							aria-label={omniSearch.selectedRadicals.length > 0
								? `Bộ thủ ${omniSearch.selectedRadicals.length} — Bộ thủ 214`
								: 'Bộ thủ 214'}
						>
							<Puzzle class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
							<span class="hidden lg:inline">Bộ thủ</span>
							{#if omniSearch.selectedRadicals.length > 0}
								<span
									class="rounded-full bg-brand-yellow px-1.5 text-[10px] font-extrabold text-text-on-yellow"
								>
									{omniSearch.selectedRadicals.length}
								</span>
							{/if}
						</button>

						<button
							type="button"
							onclick={handleToggleVoiceSearch}
							class="inline-flex items-center rounded-lg p-1.5 text-xs font-semibold transition-colors {isListeningVoice
								? 'animate-pulse bg-brand-yellow text-text-on-yellow'
								: 'text-text-secondary hover:bg-bg-yellow-soft hover:text-text-on-yellow'}"
							title="Tìm kiếm bằng giọng nói (ja-JP / vi-VN)"
							aria-label="Tìm kiếm bằng giọng nói"
						>
							<Mic class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						</button>
					</div>
				</div>

				<!-- Grouped Instant Autocomplete Dropdown (WAI-ARIA 1.2 Listbox) -->
				{#if isListboxVisible}
					<div
						class="absolute top-[calc(100%+6px)] right-0 left-0 z-50 max-h-[420px] overflow-y-auto rounded-2xl border border-border-strong bg-bg-surface p-2 shadow-[var(--shadow-card-hover)]"
					>
						<div class="flex items-center justify-between px-2.5 py-1 text-[11px] text-text-muted">
							<span>Gợi ý tra cứu tức thì</span>
							<button
								type="button"
								onclick={() => omniSearch.closeDropdown()}
								class="font-semibold hover:text-text-primary"
							>
								Đóng [Esc]
							</button>
						</div>

						<div id="duro-omni-listbox" role="listbox" aria-label="Gợi ý tra cứu tức thì">
							{#each [
								{ label: 'Từ vựng', items: omniSearch.groupedHits.vocab },
								{ label: 'Hán tự', items: omniSearch.groupedHits.kanji },
								{ label: 'Ngữ pháp', items: omniSearch.groupedHits.grammar },
								{ label: 'Câu mẫu', items: omniSearch.groupedHits.examples }
							] as section, sIdx (section.label)}
								{#if section.items.length > 0}
									<div role="group" aria-labelledby="omni-grp-{sIdx}" class="mt-1">
										<p
											id="omni-grp-{sIdx}"
											role="presentation"
											class="px-2.5 py-1 text-[10px] font-extrabold tracking-wider text-text-muted uppercase"
										>
											{section.label}
										</p>
										{#each section.items as hit (`${hit.type}:${hit.headword}`)}
											{@const flatIdx = omniSearch.visualHits.indexOf(hit)}
											<button
												id="omni-opt-{flatIdx}"
												type="button"
												role="option"
												aria-selected={omniSearch.activeHighlightIdx === flatIdx}
												onclick={() => handleSelectSuggest(hit)}
												class="flex w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left transition-colors {omniSearch.activeHighlightIdx ===
												flatIdx
													? 'bg-bg-yellow-soft text-text-on-yellow'
													: 'hover:bg-bg-subtle'}"
											>
												<div class="min-w-0 flex-1">
													<div class="flex flex-wrap items-baseline gap-2">
														<span class="font-jp text-sm font-bold text-text-primary">
															{hit.headword}
														</span>
														{#if hit.reading && hit.reading !== hit.headword}
															<span class="font-jp text-xs text-text-secondary">{hit.reading}</span>
														{/if}
														{#if hit.sinoVietnamese}
															<span
																data-hanviet-badge
																class="rounded bg-bg-yellow-tint px-1.5 py-0.5 text-[10px] font-bold text-text-on-yellow uppercase"
															>
																{hit.sinoVietnamese}
															</span>
														{/if}
														{#if hit.deinflectedLabel}
															<span
																class="rounded-full border border-brand-yellow bg-bg-yellow-soft px-2 py-0.5 text-[10px] font-semibold text-text-on-yellow"
															>
																{hit.deinflectedLabel}
															</span>
														{/if}
													</div>
													<p class="truncate text-xs text-text-secondary">{hit.shortMeaningVi}</p>
												</div>

												{#if hit.jlptLevel}
													<span
														class="shrink-0 rounded-full border border-border-strong bg-bg-canvas px-2 py-0.5 text-[10px] font-bold text-text-primary"
													>
														{hit.jlptLevel}
													</span>
												{/if}
											</button>
										{/each}
									</div>
								{/if}
							{/each}
						</div>
					</div>
				{/if}
			</div>

			<!-- Primary CTA Button: Tra cứu -->
			<button
				type="button"
				onclick={() => submitSearch()}
				class="hidden h-11 shrink-0 items-center justify-center rounded-xl bg-brand-yellow px-4 text-sm font-extrabold text-text-on-yellow shadow-2xs transition-colors hover:bg-brand-yellow-hover active:bg-brand-yellow-active sm:inline-flex"
			>
				Tra cứu
			</button>

			<!-- Right Utilities Cluster (keeps mobile top row compact) -->
			<div class="ml-auto flex shrink-0 items-center gap-1.5 sm:ml-0 sm:gap-2">
				<!-- 0ms Global Furigana Switch -->
				<button
					type="button"
					onclick={() => uiPrefs.toggleFurigana()}
					aria-pressed={uiPrefs.furigana}
					class="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold transition-colors sm:h-10 sm:px-3 {uiPrefs.furigana
						? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
						: 'border-border-default bg-bg-surface text-text-secondary hover:text-text-primary'}"
					title="Bật/Tắt Furigana toàn cục 0ms (Không giật trang)"
				>
					<span class="font-jp text-sm font-extrabold">あ</span>
					<span class="hidden md:inline">Furigana: {uiPrefs.furigana ? 'BẬT' : 'TẮT'}</span>
				</button>

				<!-- Compact Mobile/Tablet Profile Drawer Pill (< 1280px) -->
				<button
					type="button"
					onclick={() => (uiPrefs.mobileProfileDrawerOpen = !uiPrefs.mobileProfileDrawerOpen)}
					class="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border border-border-default bg-bg-surface px-2 text-xs font-bold text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft sm:h-10 sm:px-2.5 xl:hidden"
					title="Mở hồ sơ học tập & nhiệm vụ hôm nay"
				>
					<span class="sr-only">Mở hồ sơ cá nhân — </span>
					<Flame class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					<span>{stats.current?.streakDays ?? 0}</span>
					<span class="sr-only"> ngày Streak</span>
				</button>

				<!-- Account & Cloud Sync Menu Chip -->
				<AccountMenuChip />
			</div>

			<!-- Overlaid Floating 214 Radical Picker Popover (does NOT expand sticky header height!) -->
			{#if radicalOpen}
				<div class="absolute top-[calc(100%+8px)] right-0 left-0 z-50">
					<RadicalPickerPopover
						open={radicalOpen}
						selectedRadicals={omniSearch.selectedRadicals}
						onToggleRadical={(r) => omniSearch.toggleRadical(r)}
						onClear={() => omniSearch.clearRadicals()}
						onClose={() => (radicalOpen = false)}
						onSelectKanji={(ch) => {
							omniSearch.setQuery(ch, false);
							omniSearch.setTab('kanji');
							submitSearch(ch, 'kanji');
						}}
					/>
				</div>
			{/if}
		</div>

		{#if voiceToast}
			<p class="mx-auto mt-2 {containerMaxClass} rounded-xl bg-bg-yellow-tint px-3 py-1.5 text-xs font-semibold text-text-on-yellow">
				{voiceToast}
			</p>
		{/if}
	</header>

	<!-- Handwriting Recognition Modal -->
	<HandwritingLookupModal
		bind:open={handwritingOpen}
		onClose={() => (handwritingOpen = false)}
		onSelect={handleHandwritingPick}
	/>
{/if}
