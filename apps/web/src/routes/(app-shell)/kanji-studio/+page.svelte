<script lang="ts">
	import { browser } from '$app/environment';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		BookMarked,
		BookOpen,
		CheckCircle2,
		ChevronDown,
		ChevronUp,
		Layers,
		Library,
		PenTool,
		Plus,
		Printer,
		Search,
		Sparkles
	} from '@lucide/svelte';
	import GenkouyoushiCopybook from '$components/kanji/GenkouyoushiCopybook.svelte';
	import PrintableWorksheetModal from '$components/kanji/PrintableWorksheetModal.svelte';
	import { duroDb, saveItemToSrs } from '$db/duro-db';
	import {
		cancelJapaneseSpeech,
		createFallbackKanjiProfile,
		EMBEDDED_KANJI_PROFILES,
		getAvailableKanjiCatalog,
		getKanjiProfileSync,
		loadAvailableKanjiCatalog,
		loadKanjiPracticeProfile,
		parseKanjiQueryList,
		preloadCoreSeedProfiles,
		preloadKanjiVgBundle,
		PRESET_KANJI_DECKS,
		type KanjiCatalogItem,
		type KanjiPracticeProfile
	} from '$lib/kanji/kanjivg-client';

	let activeDeckId = $state<string>('n4-core');
	let activeChars = $state<string[]>(['勉', '強', '待', '持', '青', '士']);
	let activeCharIdx = $state<number>(0);
	let completedSet = $state<Record<string, number>>({});
	let customInput = $state<string>('');
	let notebookKanjiChars = $state<string[]>([]);
	let printModalOpen = $state<boolean>(false);
	let savedToast = $state<string | null>(null);
	let toastTimer: ReturnType<typeof setTimeout> | null = null;

	// Offline 440-Kanji Catalog Explorer state
	let catalogOpen = $state<boolean>(false);
	let catalogLoading = $state<boolean>(false);
	let catalogReady = $state<boolean>(false);
	let catalogTotalCount = $state<number>(EMBEDDED_KANJI_PROFILES.size);
	let catalogJlptFilter = $state<'ALL' | 'N5' | 'N4' | 'N3' | 'N2' | 'N1'>('ALL');
	let catalogSearchQuery = $state<string>('');
	let catalogVersion = $state<number>(0);

	// Cache loaded KanjiPracticeProfiles for activeChars so switching & PDF export are instant
	let loadedProfilesMap = $state<Record<string, KanjiPracticeProfile>>(
		Object.fromEntries(EMBEDDED_KANJI_PROFILES.entries())
	);

	// React to URL query `?kanji=勉,強` (or `?kanji=勉強`) whenever user navigates from Dictionary / AI Drawer
	const urlKanjiQuery = $derived(page.url.searchParams.get('kanji'));

	$effect(() => {
		const parsed = parseKanjiQueryList(urlKanjiQuery);
		if (parsed.length > 0) {
			activeDeckId = 'query';
			activeChars = parsed;
			activeCharIdx = 0;
		}
	});

	// Warm static KanjiVG bundle & core-seed metadata (440+ offline Kanji) + load saved Kanji from Sổ tay FSRS on mount
	$effect(() => {
		if (!browser) return;
		catalogLoading = true;
		void loadAvailableKanjiCatalog({ onlyWithStrokes: true })
			.then((allItems) => {
				catalogTotalCount = allItems.length;
				catalogReady = true;
				catalogVersion += 1;
			})
			.finally(() => {
				catalogLoading = false;
			});

		void preloadKanjiVgBundle();
		void preloadCoreSeedProfiles();

		if (typeof indexedDB !== 'undefined') {
			void (async () => {
				try {
					const cards = await duroDb.srsCards.limit(60).toArray();
					const extracted: string[] = [];
					const seen: Record<string, boolean> = {};
					for (const c of cards) {
						const found = parseKanjiQueryList(c.headword);
						for (const k of found) {
							if (!seen[k]) {
								seen[k] = true;
								extracted.push(k);
							}
						}
					}
					if (extracted.length > 0) {
						notebookKanjiChars = extracted.slice(0, 16);
					}
				} catch {
					// Ignore offline DB error
				}
			})();
		}

		return () => {
			if (toastTimer) clearTimeout(toastTimer);
			cancelJapaneseSpeech();
		};
	});

	const filteredCatalogItems = $derived.by<KanjiCatalogItem[]>(() => {
		// Re-evaluate once static bundles finish hydrating
		void catalogVersion;
		return getAvailableKanjiCatalog({
			jlpt: catalogJlptFilter === 'ALL' ? undefined : catalogJlptFilter,
			query: catalogSearchQuery,
			onlyWithStrokes: true
		});
	});

	// Ensure all activeChars have their full KanjiPracticeProfile hydrated
	$effect(() => {
		if (!browser) return;
		const list = activeChars;
		for (const ch of list) {
			if (!loadedProfilesMap[ch] || loadedProfilesMap[ch].vg.strokes.length === 0) {
				void loadKanjiPracticeProfile(ch).then((loaded) => {
					if (loaded.char === ch) {
						loadedProfilesMap = { ...loadedProfilesMap, [ch]: loaded };
					}
				});
			}
		}
	});

	const currentChar = $derived(activeChars[activeCharIdx] ?? '勉');
	const currentProfile = $derived<KanjiPracticeProfile>(
		loadedProfilesMap[currentChar] ??
			getKanjiProfileSync(currentChar) ??
			createFallbackKanjiProfile(currentChar)
	);

	const activeProfilesList = $derived<KanjiPracticeProfile[]>(
		activeChars.map(
			(ch) =>
				loadedProfilesMap[ch] ??
				getKanjiProfileSync(ch) ??
				createFallbackKanjiProfile(ch)
		)
	);

	function selectPresetDeck(deckId: string, chars: string[]) {
		if (chars.length === 0) return;
		activeDeckId = deckId;
		activeChars = Array.from(new Set(chars));
		activeCharIdx = 0;
	}

	function handlePickCatalogKanji(item: KanjiCatalogItem) {
		const existingIdx = activeChars.indexOf(item.char);
		if (existingIdx !== -1) {
			activeCharIdx = existingIdx;
		} else {
			activeDeckId = 'catalog';
			const next = [...activeChars, item.char];
			activeChars = next;
			activeCharIdx = next.length - 1;
		}
	}

	function handleLoadCatalogBatch() {
		const batch = filteredCatalogItems.slice(0, 8).map((it) => it.char);
		if (batch.length === 0) return;
		activeDeckId = 'catalog';
		activeChars = batch;
		activeCharIdx = 0;
		catalogOpen = false;
	}

	function handleApplyCustomKanji(e: SubmitEvent) {
		e.preventDefault();
		const parsed = parseKanjiQueryList(customInput);
		if (parsed.length === 0) return;
		activeDeckId = 'custom';
		activeChars = parsed;
		activeCharIdx = 0;
		customInput = '';
	}

	async function handleSaveCurrentKanjiToNotebook() {
		if (!browser) return;
		try {
			await saveItemToSrs({
				targetType: 'kanji',
				targetId: currentProfile.char,
				headword: currentProfile.char,
				reading:
					currentProfile.onyomi[0] ||
					currentProfile.kunyomi[0] ||
					currentProfile.clozePrompts[0]?.readingHiragana ||
					currentProfile.char,
				meaningVi: currentProfile.meaningVi,
				sinoVi: currentProfile.sinoVietnamese,
				jlptLevel: String(currentProfile.jlptLevel),
				exampleRuby: currentProfile.clozePrompts[0]?.word,
				exampleVi: currentProfile.clozePrompts[0]?.meaningVi
			});
			savedToast = `Đã lưu chữ 「${currentProfile.char}」 (${currentProfile.sinoVietnamese}) vào Sổ tay chống quên FSRS!`;
			if (toastTimer) clearTimeout(toastTimer);
			toastTimer = setTimeout(() => {
				savedToast = null;
				toastTimer = null;
			}, 2800);
		} catch {
			// Safe fallback
		}
	}
</script>

<svelte:head>
	<title>Vở Tập Chép Kanji Điện Tử · Duro Genkouyoushi Studio</title>
</svelte:head>

<div class="mx-auto max-w-6xl space-y-5 px-4 py-5 sm:px-6">
	<!-- Studio Hero & Navigation Header -->
	<section
		class="rounded-2xl border border-brand-yellow/40 bg-gradient-to-br from-bg-yellow-soft via-bg-yellow-tint to-bg-surface p-5 shadow-card"
	>
		<div class="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
			<div class="space-y-1.5">
				<div class="flex flex-wrap items-center gap-2">
					<span
						class="inline-flex items-center gap-1.5 rounded-full bg-brand-yellow px-3 py-1 text-xs font-extrabold text-text-on-yellow"
					>
						<PenTool class="h-3.5 w-3.5" strokeWidth={1.8} />
						VỞ TẬP CHÉP GENKOUYOUSHI 3 GIAI ĐOẠN
					</span>
					<span
						class="rounded-full border border-border-strong bg-bg-surface/85 px-2.5 py-0.5 text-[11px] font-bold text-text-primary"
					>
						Chấm nét thông minh · Rèm che Trí nhớ chống chép vẹt
					</span>
				</div>
				<h1 class="text-xl font-extrabold tracking-tight text-text-on-yellow sm:text-2xl">
					Phòng Tập Chép Hán Tự Nhật Bản (漢字練習帳)
				</h1>
				<p class="max-w-3xl text-xs font-medium text-text-on-yellow/85 sm:text-sm">
					Tập tô dẫn đường (GĐ 1) → Giảm dần bóng mẫu 35%..0% (GĐ 2) → Rèm che Trí nhớ & Điền từ ghép Âm Hán Việt (GĐ 3), hoặc xuất Tờ bài tập Vector PDF A4 sắc nét.
				</p>
			</div>

			<div class="flex flex-wrap items-center gap-2.5">
				<a
					href={resolve('/kanji-studio/kana')}
					class="inline-flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-surface px-3.5 py-2 text-xs font-bold text-text-primary shadow-xs transition-colors hover:border-brand-yellow hover:bg-bg-canvas"
				>
					<BookOpen class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} />
					Bảng chữ cái Kana (あ/ア)
				</a>

				<button
					type="button"
					onclick={handleSaveCurrentKanjiToNotebook}
					class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-border-strong bg-bg-surface px-3.5 py-2 text-xs font-bold text-text-primary shadow-xs transition-colors hover:border-brand-yellow"
				>
					<BookMarked class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} />
					Lưu chữ 「{currentProfile.char}」 vào Sổ tay
				</button>

				<button
					type="button"
					onclick={() => (printModalOpen = true)}
					class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-text-primary px-4 py-2 text-xs font-bold text-bg-canvas shadow-xs transition-opacity hover:opacity-90"
				>
					<Printer class="h-4 w-4 text-brand-yellow" strokeWidth={1.8} />
					Xuất PDF A4 ({activeChars.length} chữ)
				</button>
			</div>
		</div>

		{#if savedToast}
			<p class="mt-3 rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3.5 py-2 text-xs font-bold text-text-on-yellow">
				{savedToast}
			</p>
		{/if}
	</section>

	<!-- Deck Selector Bar (Preset JLPT N5-N3, Offline 440 Kanji Catalog, Sổ tay FSRS, URL ?kanji=..., & Custom Input) -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-card">
		<div class="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
			<div class="flex flex-wrap items-center gap-2">
				<span class="flex items-center gap-1 text-xs font-bold text-text-secondary">
					<Layers class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
					Chọn bộ chữ:
				</span>

				{#if urlKanjiQuery && parseKanjiQueryList(urlKanjiQuery).length > 0}
					{@const qChars = parseKanjiQueryList(urlKanjiQuery)}
					<button
						type="button"
						onclick={() => selectPresetDeck('query', qChars)}
						class="cursor-pointer rounded-xl px-3 py-1.5 text-xs font-bold transition-colors {activeDeckId ===
						'query'
							? 'bg-brand-yellow text-text-on-yellow'
							: 'border border-border-default bg-bg-subtle text-text-primary hover:border-brand-yellow'}"
					>
						Từ đang tra ({qChars.join('·')})
					</button>
				{/if}

				{#each PRESET_KANJI_DECKS as deck (deck.id)}
					<button
						type="button"
						onclick={() => selectPresetDeck(deck.id, deck.chars)}
						title={deck.descriptionVi}
						class="cursor-pointer rounded-xl px-3 py-1.5 text-xs font-bold transition-colors {activeDeckId ===
						deck.id
							? 'bg-brand-yellow text-text-on-yellow'
							: 'border border-border-default bg-bg-subtle text-text-secondary hover:border-border-strong hover:text-text-primary'}"
					>
						{deck.labelVi}
						<span class="ml-1">({deck.badge})</span>
					</button>
				{/each}

				{#if notebookKanjiChars.length > 0}
					<button
						type="button"
						onclick={() => selectPresetDeck('notebook', notebookKanjiChars)}
						class="flex cursor-pointer items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold transition-colors {activeDeckId ===
						'notebook'
							? 'bg-brand-yellow text-text-on-yellow'
							: 'border border-border-default bg-bg-subtle text-text-secondary hover:border-border-strong hover:text-text-primary'}"
					>
						<Sparkles class="h-3.5 w-3.5" strokeWidth={1.8} />
						Chữ trong Sổ tay ({notebookKanjiChars.length})
					</button>
				{/if}

				<button
					type="button"
					aria-expanded={catalogOpen}
					onclick={() => (catalogOpen = !catalogOpen)}
					class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors {catalogOpen
						? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
						: 'border-border-strong bg-bg-canvas text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-tint'}"
				>
					<Library class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
					<span>Kho {catalogReady ? catalogTotalCount : '440+'} Kanji offline</span>
					{#if catalogOpen}
						<ChevronUp class="h-3.5 w-3.5" strokeWidth={1.8} />
					{:else}
						<ChevronDown class="h-3.5 w-3.5" strokeWidth={1.8} />
					{/if}
				</button>
			</div>

			<!-- Custom Kanji / Word Input -->
			<form onsubmit={handleApplyCustomKanji} class="flex items-center gap-2">
				<input
					type="text"
					bind:value={customInput}
					placeholder="Nhập từ/chữ Hán bất kỳ (VD: 勉強, 日本語)..."
					aria-label="Nhập danh sách chữ Hán cần tập chép"
					class="w-full min-w-[220px] rounded-xl border border-border-strong bg-bg-canvas px-3 py-1.5 font-jp text-xs text-text-primary placeholder:font-sans placeholder:text-text-muted focus:border-brand-yellow focus:outline-none sm:w-64"
				/>
				<button
					type="submit"
					class="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl bg-brand-yellow px-3 py-1.5 text-xs font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow-hover"
				>
					<Plus class="h-3.5 w-3.5" strokeWidth={1.8} />
					Nạp vào vở
				</button>
			</form>
		</div>

		<!-- Expandable Offline 440 Kanji Catalog Picker -->
		{#if catalogOpen}
			<div class="mt-3.5 rounded-2xl border border-brand-yellow/60 bg-bg-canvas p-4">
				<div class="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
					<div class="flex flex-wrap items-center gap-1.5">
						{#each ['ALL', 'N5', 'N4', 'N3', 'N2', 'N1'] as lv (lv)}
							<button
								type="button"
								onclick={() => (catalogJlptFilter = lv as typeof catalogJlptFilter)}
								class="cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold transition-colors {catalogJlptFilter ===
								lv
									? 'bg-brand-yellow text-text-on-yellow'
									: 'border border-border-default bg-bg-surface text-text-secondary hover:border-brand-yellow hover:text-text-primary'}"
							>
								{lv === 'ALL' ? `Tất cả (${catalogTotalCount})` : lv}
							</button>
						{/each}
					</div>

					<div class="flex flex-wrap items-center gap-2">
						<div class="relative flex-1 sm:w-60">
							<Search
								class="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-text-muted"
								strokeWidth={1.8}
							/>
							<input
								type="text"
								bind:value={catalogSearchQuery}
								placeholder="Tìm Hán Việt, Kana, nghĩa..."
								aria-label="Tìm trong kho Kanji offline"
								class="w-full rounded-xl border border-border-strong bg-bg-surface py-1.5 pr-3 pl-8 text-xs text-text-primary focus:border-brand-yellow focus:outline-none"
							/>
						</div>
						<button
							type="button"
							disabled={filteredCatalogItems.length === 0}
							onclick={handleLoadCatalogBatch}
							class="shrink-0 cursor-pointer rounded-xl bg-brand-yellow px-3 py-1.5 text-xs font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow-hover disabled:opacity-45"
						>
							Nạp 8 chữ đầu vào vở
						</button>
					</div>
				</div>

				<div class="mt-2.5 flex items-center justify-between text-[11px] text-text-secondary">
					<span>
						{#if catalogLoading}
							Đang nạp kho Kanji ngoại tuyến...
						{:else}
							Tìm thấy <strong class="text-text-primary">{filteredCatalogItems.length}</strong> chữ có đủ dữ liệu nét chuẩn MEXT — chạm để đưa ngay vào vở tập chép:
						{/if}
					</span>
				</div>

				{#if filteredCatalogItems.length === 0}
					<div class="mt-3 rounded-xl border border-dashed border-border-strong bg-bg-surface p-4 text-center text-xs text-text-secondary">
						Không tìm thấy chữ Kanji nào khớp "{catalogSearchQuery}" ở cấp độ đang chọn.
					</div>
				{:else}
					<div class="mt-3 grid max-h-64 grid-cols-3 gap-2 overflow-y-auto pr-1 sm:grid-cols-6 md:grid-cols-8">
						{#each filteredCatalogItems.slice(0, 120) as item (item.char)}
							{@const inQueue = activeChars.includes(item.char)}
							<button
								type="button"
								onclick={() => handlePickCatalogKanji(item)}
								title="{item.char} ({item.sinoVietnamese}) · {item.meaningVi} · {item.jlptLevel} · {item.strokeCount} nét"
								class="flex cursor-pointer flex-col items-center rounded-xl border px-2 py-2 text-center transition-all hover:border-brand-yellow hover:bg-bg-yellow-tint {inQueue
									? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
									: 'border-border-default bg-bg-surface text-text-primary'}"
							>
								<span class="font-jp text-xl font-bold leading-tight">{item.char}</span>
								<span class="mt-0.5 line-clamp-1 text-[10px] font-extrabold text-brand-yellow-text">
									{item.sinoVietnamese}
								</span>
								<span class="text-[9px] font-semibold text-text-muted">
									{item.jlptLevel} · {item.strokeCount}n
								</span>
							</button>
						{/each}
					</div>
					{#if filteredCatalogItems.length > 120}
						<p class="mt-2 text-center text-[11px] text-text-muted">
							Đang hiển thị 120/{filteredCatalogItems.length} chữ đầu — hãy lọc theo JLPT hoặc gõ Hán Việt/Kana để tìm nhanh hơn.
						</p>
					{/if}
				{/if}
			</div>
		{/if}

		<!-- Character Queue Strip -->
		<div class="mt-3.5 flex flex-wrap items-center gap-2 border-t border-border-default pt-3">
			{#each activeChars as ch, idx (`${idx}:${ch}`)}
				{@const meta = loadedProfilesMap[ch] ?? getKanjiProfileSync(ch)}
				{@const isSelected = idx === activeCharIdx}
				{@const doneScore = completedSet[ch]}
				<button
					type="button"
					onclick={() => (activeCharIdx = idx)}
					class="flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-left transition-all {isSelected
						? 'border-2 border-brand-yellow bg-bg-yellow-soft text-text-on-yellow shadow-xs'
						: doneScore !== undefined
							? 'border-brand-yellow/60 bg-bg-yellow-tint text-text-primary'
							: 'border-border-default bg-bg-canvas text-text-primary hover:border-border-strong'}"
				>
					<span class="font-jp text-lg font-bold">{ch}</span>
					<div class="leading-tight">
						<span data-hanviet-badge class="block text-[10px] font-extrabold text-brand-yellow-text">
							{meta?.sinoVietnamese ?? 'HÁN TỰ'}
						</span>
						<span class="block text-[10px] text-text-secondary">
							{doneScore !== undefined
								? `Đã chép ${doneScore}%`
								: meta && meta.vg.strokeCount > 0
									? `${meta.vg.strokeCount} nét`
									: '— nét'}
						</span>
					</div>
					{#if doneScore !== undefined}
						<CheckCircle2 class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
					{/if}
				</button>
			{/each}
		</div>
	</section>

	<!-- Main 3-Stage Genkouyoushi Copybook Workspace (PDF button lives once in Hero header above) -->
	<GenkouyoushiCopybook
		profile={currentProfile}
		hasNextKanji={activeCharIdx + 1 < activeChars.length}
		onNextKanji={() => {
			if (activeCharIdx + 1 < activeChars.length) {
				activeCharIdx += 1;
			}
		}}
		onRowCompleted={(summary) => {
			completedSet = { ...completedSet, [summary.kanji]: summary.overallAccuracy };
		}}
	/>
</div>

<!-- Native Vector A4 Printable Copybook Worksheet Modal -->
<PrintableWorksheetModal
	bind:open={printModalOpen}
	profiles={activeProfilesList}
	defaultTitle="Vở Tập Chép Kanji Duro ({activeChars.join(' · ')})"
	onClose={() => (printModalOpen = false)}
/>
