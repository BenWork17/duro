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
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import RadicalPickerPopover from '$components/dictionary/RadicalPickerPopover.svelte';
	import HandwritingLookupModal from '$components/kanji/HandwritingLookupModal.svelte';
	import { recordSearchHistory } from '$db/duro-db';
	import { useDashboardLearningStats } from '$runes/dexie-live.svelte';
	import { omniSearch } from '$runes/omni-search.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import type { OmniSuggestItem } from '$types/contracts';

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
	let recognitionRef: WebSpeechRecognitionInstance | null = null;

	// Sync input box when navigating directly to /search?q=...
	$effect(() => {
		if (page.url.pathname === '/search') {
			const urlQ = page.url.searchParams.get('q') ?? '';
			if (urlQ && omniSearch.query !== urlQ && !omniSearch.isDropdownOpen) {
				omniSearch.query = urlQ;
			}
		}
	});

	function handleGlobalKeydown(e: KeyboardEvent) {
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

	function submitSearch(customQuery?: string, customTab = omniSearch.activeTab) {
		const q = (customQuery ?? omniSearch.query).trim();
		omniSearch.closeDropdown();
		radicalOpen = false;

		if (!q && omniSearch.selectedRadicals.length === 0) {
			void goto(resolve('/search'));
			return;
		}

		if (q) {
			void recordSearchHistory(customTab, q).catch(() => {});
		}

		const params = new SvelteURLSearchParams();
		if (q) params.set('q', q);
		params.set('tab', customTab);
		params.set('dir', omniSearch.direction);
		if (omniSearch.selectedRadicals.length > 0) {
			params.set('radicals', omniSearch.selectedRadicals.join(','));
		}
		void goto(resolve(`/search?${params.toString()}`));
	}

	function handleSelectSuggest(hit: OmniSuggestItem) {
		const targetTab =
			hit.type === 'kanji'
				? 'kanji'
				: hit.type === 'grammar'
					? 'grammar'
					: hit.type === 'example'
						? 'examples'
						: 'vocab';
		omniSearch.query = hit.headword;
		omniSearch.setTab(targetTab);
		submitSearch(hit.headword, targetTab);
	}

	function handleInputKeydown(e: KeyboardEvent) {
		const hits = omniSearch.mergedHits;
		if (e.key === 'Escape') {
			omniSearch.closeDropdown();
			return;
		}
		if (e.key === 'ArrowDown' && hits.length > 0) {
			e.preventDefault();
			omniSearch.isDropdownOpen = true;
			omniSearch.activeHighlightIdx = (omniSearch.activeHighlightIdx + 1) % hits.length;
			return;
		}
		if (e.key === 'ArrowUp' && hits.length > 0) {
			e.preventDefault();
			omniSearch.activeHighlightIdx =
				omniSearch.activeHighlightIdx <= 0 ? hits.length - 1 : omniSearch.activeHighlightIdx - 1;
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
			recognitionRef.stop();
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
			setTimeout(() => {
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
		rec.start();
	}
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

<header
	class="no-print sticky top-0 z-30 border-b border-border-default bg-bg-canvas/95 px-3 py-2.5 backdrop-blur-md sm:px-5"
>
	<div class="mx-auto flex max-w-5xl flex-wrap items-center gap-2">
		<!-- Mobile Brand Badge -->
		<a
			href={resolve('/')}
			class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-yellow text-base font-extrabold text-text-on-yellow md:hidden"
			aria-label="Trang chủ Duro"
		>
			D
		</a>

		<!-- Direction Pill: Nhật ⇄ Việt -->
		<button
			type="button"
			onclick={() => omniSearch.toggleDirection()}
			class="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-border-strong bg-bg-surface px-3 text-xs font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft"
			title="Chuyển chiều tra cứu Nhật ⇄ Việt"
		>
			<ArrowLeftRight class="h-3.5 w-3.5" />
			<span class="hidden sm:inline">
				{omniSearch.direction === 'vija' ? 'Việt → Nhật' : 'Nhật → Việt'}
			</span>
			<span class="sm:hidden">{omniSearch.direction === 'vija' ? 'VI→JA' : 'JA→VI'}</span>
		</button>

		<!-- Mazii Omni-Search Input Box + Grouped Instant Autocomplete -->
		<div class="relative min-w-[180px] flex-1">
			<div
				class="flex h-11 items-center rounded-xl border border-border-strong bg-bg-surface px-3 transition-shadow focus-within:border-brand-yellow focus-within:shadow-[var(--shadow-focus-yellow)]"
			>
				<Search class="h-4 w-4 shrink-0 text-text-muted" />

				<input
					bind:this={searchInputEl}
					type="search"
					value={omniSearch.query}
					oninput={(e) => omniSearch.setQuery((e.currentTarget as HTMLInputElement).value, true)}
					onfocus={() => {
						if (omniSearch.query.trim()) omniSearch.isDropdownOpen = true;
					}}
					onkeydown={handleInputKeydown}
					placeholder="Tra từ vựng, Kanji, ngữ pháp, Romaji (benkyou), từ đã chia... [ / ]"
					aria-label="Ô tìm kiếm từ điển đa năng Mazii Omni-Search"
					autocomplete="off"
					class="h-full min-w-0 flex-1 bg-transparent px-2.5 text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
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
						<X class="h-4 w-4" />
					</button>
				{/if}

				<!-- Inline Multimodal Input Triggers: Vẽ tay | 214 Bộ thủ | Giọng nói -->
				<div class="ml-1 flex items-center gap-0.5 border-l border-border-default pl-1.5">
					<button
						type="button"
						onclick={() => {
							handwritingOpen = !handwritingOpen;
							radicalOpen = false;
							omniSearch.closeDropdown();
						}}
						class="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors {handwritingOpen
							? 'bg-brand-yellow text-text-on-yellow'
							: 'text-text-secondary hover:bg-bg-yellow-soft hover:text-text-on-yellow'}"
						title="Vẽ tay nhận diện chữ Hán bất biến thứ tự nét"
						aria-label="Vẽ tay tra Kanji"
					>
						<PenTool class="h-3.5 w-3.5" />
						<span class="hidden lg:inline">Vẽ tay</span>
					</button>

					<button
						type="button"
						onclick={() => {
							radicalOpen = !radicalOpen;
							handwritingOpen = false;
							omniSearch.closeDropdown();
						}}
						class="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors {radicalOpen ||
						omniSearch.selectedRadicals.length > 0
							? 'bg-bg-yellow-soft text-text-on-yellow'
							: 'text-text-secondary hover:bg-bg-yellow-soft hover:text-text-on-yellow'}"
						title="Tra Kanji theo 214 Bộ thủ Kangxi"
						aria-label="Bộ thủ 214"
					>
						<Puzzle class="h-3.5 w-3.5" />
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
						<Mic class="h-3.5 w-3.5" />
					</button>
				</div>
			</div>

			<!-- Grouped Instant Autocomplete Dropdown -->
			{#if omniSearch.isDropdownOpen && omniSearch.mergedHits.length > 0}
				<div
					class="absolute top-[calc(100%+6px)] right-0 left-0 z-50 max-h-[420px] overflow-y-auto rounded-2xl border border-border-strong bg-bg-surface p-2 shadow-[var(--shadow-card-hover)]"
					role="listbox"
					aria-label="Gợi ý tra cứu tức thì"
				>
					<div class="flex items-center justify-between px-2.5 py-1 text-[11px] text-text-muted">
						<span>
							Gợi ý tức thì ({omniSearch.localWorkerTookMs > 0
								? `${omniSearch.localWorkerTookMs}ms Local`
								: '< 3ms'} + FTS5)
						</span>
						<button
							type="button"
							onclick={() => omniSearch.closeDropdown()}
							class="font-semibold hover:text-text-primary"
						>
							Đóng [Esc]
						</button>
					</div>

					{#each [
						{ label: 'Từ vựng', items: omniSearch.groupedHits.vocab },
						{ label: 'Hán tự', items: omniSearch.groupedHits.kanji },
						{ label: 'Ngữ pháp', items: omniSearch.groupedHits.grammar },
						{ label: 'Câu mẫu', items: omniSearch.groupedHits.examples }
					] as section (section.label)}
						{#if section.items.length > 0}
							<div class="mt-1">
								<p class="px-2.5 py-1 text-[10px] font-extrabold tracking-wider text-text-muted uppercase">
									{section.label}
								</p>
								{#each section.items as hit (`${hit.type}:${hit.id}:${hit.headword}`)}
									{@const flatIdx = omniSearch.mergedHits.indexOf(hit)}
									<button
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
			{/if}
		</div>

		<!-- Primary CTA Button: Tra cứu (#F5B800 background, #1C1917 dark text AAA 10.4:1) -->
		<button
			type="button"
			onclick={() => submitSearch()}
			class="inline-flex h-11 shrink-0 items-center justify-center rounded-xl bg-brand-yellow px-4 text-sm font-extrabold text-text-on-yellow shadow-2xs transition-colors hover:bg-brand-yellow-hover active:bg-brand-yellow-active"
		>
			Tra cứu
		</button>

		<!-- 0ms Global Furigana Switch -->
		<button
			type="button"
			onclick={() => uiPrefs.toggleFurigana()}
			aria-pressed={uiPrefs.furigana}
			class="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors {uiPrefs.furigana
				? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
				: 'border-border-default bg-bg-surface text-text-secondary hover:text-text-primary'}"
			title="Bật/Tắt Furigana toàn cục 0ms (Không giật trang)"
		>
			<span class="font-jp text-sm font-extrabold">あ</span>
			<span class="hidden sm:inline">Furigana: {uiPrefs.furigana ? 'BẬT' : 'TẮT'}</span>
		</button>

		<!-- Compact Mobile/Tablet Profile Drawer Pill (< 1280px) -->
		<button
			type="button"
			onclick={() => (uiPrefs.mobileProfileDrawerOpen = !uiPrefs.mobileProfileDrawerOpen)}
			class="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-border-default bg-bg-surface px-2.5 text-xs font-bold text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft xl:hidden"
			title="Mở hồ sơ học tập & nhiệm vụ hôm nay"
			aria-label="Mở hồ sơ học tập"
		>
			<Flame class="h-3.5 w-3.5 text-brand-yellow-active" />
			<span>{stats.current?.streakDays ?? 14}</span>
		</button>
	</div>

	{#if voiceToast}
		<p class="mx-auto mt-2 max-w-5xl rounded-xl bg-bg-yellow-tint px-3 py-1.5 text-xs font-semibold text-text-on-yellow">
			{voiceToast}
		</p>
	{/if}

	<!-- 214 Radical Picker Popover -->
	<div class="mx-auto max-w-5xl">
		<RadicalPickerPopover
			open={radicalOpen}
			selectedRadicals={omniSearch.selectedRadicals}
			onToggleRadical={(r) => omniSearch.toggleRadical(r)}
			onClear={() => omniSearch.clearRadicals()}
			onClose={() => (radicalOpen = false)}
			onSelectKanji={(ch) => {
				omniSearch.appendChar(ch);
				omniSearch.setTab('kanji');
				submitSearch(omniSearch.query, 'kanji');
			}}
		/>
	</div>
</header>

<!-- Handwriting Recognition Modal from @web-kanji-copy -->
<HandwritingLookupModal
	open={handwritingOpen}
	onClose={() => (handwritingOpen = false)}
	onSelect={handleHandwritingPick}
/>
