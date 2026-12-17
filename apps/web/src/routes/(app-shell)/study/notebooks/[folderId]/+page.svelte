<script lang="ts">
	import { browser } from '$app/environment';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { SvelteSet } from 'svelte/reactivity';
	import ByodImportExportModal from '$components/study/ByodImportExportModal.svelte';
	import MultiModalStudyPlayer from '$components/study/MultiModalStudyPlayer.svelte';
	import NotebookOnboardingGuide from '$components/study/NotebookOnboardingGuide.svelte';
	import StudyRubyText from '$components/study/StudyRubyText.svelte';
	import StudySubNav from '$components/study/StudySubNav.svelte';
	import {
		buildClozePromptForCard,
		composeDaily15MinSession,
		type StudyQueueItem
	} from '$db/daily-queue-builder';
	import {
		deleteSrsCard,
		KANJI_CHAR_RE,
		saveItemToSrs,
		SYSTEM_DEFAULT_FOLDER_ID,
		updateSrsCardMetadata,
		type KnowledgeItemType,
		type SrsCard
	} from '$db/duro-db';
	import {
		computeMasteryVisualState,
		computeRetrievability,
		extractPrimaryKanjiChar,
		MASTERY_STATE_META,
		MODALITY_LADDER_META
	} from '$db/fsrs-scheduler';
	import { buildSmartMcqOptions } from '$db/phonetic-graph';
	import { useStudyWorkspaceLive } from '$runes/dexie-live.svelte';
	import { entitlements } from '$runes/entitlements.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import type { MasteryVisualState } from '$types/contracts';
	import {
		ArrowLeft,
		BookOpen,
		CheckCircle2,
		Crown,
		EyeOff,
		FileSpreadsheet,
		Grid2x2,
		HelpCircle,
		Layers,
		PenTool,
		Plus,
		Puzzle,
		RotateCcw,
		Search,
		Sparkles,
		Trash2,
		Upload,
		Volume2
	} from '@lucide/svelte';

	const NOTEBOOK_GUIDE_STORAGE_KEY = 'duro:notebook-guide-dismissed:v1';

	function wasGuideDismissed(): boolean {
		if (!browser) return false;
		try {
			return window.localStorage.getItem(NOTEBOOK_GUIDE_STORAGE_KEY) === '1';
		} catch {
			return false;
		}
	}

	const workspace = useStudyWorkspaceLive();
	const snap = $derived(workspace.current);

	const folderId = $derived(page.params.folderId || SYSTEM_DEFAULT_FOLDER_ID);

	const currentFolder = $derived(
		snap.folders.find((f) => f.id === folderId) ?? snap.folders[0] ?? null
	);

	const childFolderIds = $derived(
		snap.folders.filter((f) => f.parentFolderId === folderId).map((f) => f.id)
	);

	const folderCards = $derived.by(() => {
		const validIds = new SvelteSet([folderId, ...childFolderIds]);
		return snap.cards.filter((c) => c.folderIds.some((fid) => validIds.has(fid)));
	});

	let isGuideOpen = $state(false);
	let guideHydrated = $state(false);
	let activePracticeTab = $state<'list' | 'flashcard' | 'quiz' | 'matching'>('list');
	let stateFilter = $state<'all' | MasteryVisualState>('all');
	let showAddCardForm = $state(false);
	let showByodModal = $state(false);
	let confirmDeleteCardId = $state<string | null>(null);

	$effect(() => {
		if (guideHydrated || workspace.isLoading) return;
		guideHydrated = true;
		if (folderCards.length === 0 && snap.cards.length === 0 && !wasGuideDismissed()) {
			isGuideOpen = true;
		}
	});

	const cardLimitCheck = $derived(entitlements.checkLimit('srsCards', snap.cards.length));
	const cardLimitReached = $derived(entitlements.showBillingUI && !cardLimitCheck.allowed);

	function openAddCardPanel() {
		if (cardLimitReached) {
			entitlements.openUpgradeModal({
				feature: 'unlimitedSrs',
				titleVi: 'Lưu trữ thẻ SRS không giới hạn',
				descVi: `Gói hiện tại giới hạn ${cardLimitCheck.limit} thẻ SRS. Nâng cấp Pro để lưu và ôn tập không giới hạn cùng thuật toán FSRS v5.`
			});
			return;
		}
		showAddCardForm = !showAddCardForm;
	}

	async function handleConfirmDeleteCard(cardId: string) {
		confirmDeleteCardId = null;
		await deleteSrsCard(cardId);
	}

	function dismissGuide() {
		isGuideOpen = false;
		if (browser) {
			try {
				window.localStorage.setItem(NOTEBOOK_GUIDE_STORAGE_KEY, '1');
			} catch {
				// Ignore storage quota errors
			}
		}
	}

	function toggleGuide() {
		if (isGuideOpen) {
			dismissGuide();
		} else {
			isGuideOpen = true;
			if (browser) {
				try {
					window.localStorage.removeItem(NOTEBOOK_GUIDE_STORAGE_KEY);
				} catch {
					// Ignore storage errors
				}
			}
		}
	}

	// Quick add card state
	let addType = $state<KnowledgeItemType>('vocab');
	let addHeadword = $state('');
	let addReading = $state('');
	let addSinoVi = $state('');
	let addMeaningVi = $state('');
	let addJlpt = $state('N4');
	let addExampleRuby = $state('');

	const filteredListCards = $derived(
		folderCards.filter((c) => {
			if (stateFilter === 'all') return true;
			return computeMasteryVisualState(c) === stateFilter;
		})
	);

	// Build custom practice items covering ALL non-suspended cards in this notebook (even if not yet due!)
	const customStudyQueue = $derived.by<StudyQueueItem[]>(() => {
		const activeCards = folderCards.filter((c) => !c.isSuspended);
		const forcedStep: 1 | 2 = activePracticeTab === 'quiz' ? 1 : 2;
		const modality = forcedStep === 1 ? 'mcq_smart' : 'flashcard_jp_vi';
		const siblingPool = activeCards.map((c) => ({
			id: c.id,
			targetType: c.targetType,
			headword: c.headword,
			reading: c.reading,
			sinoVi: c.sinoVi,
			meaningVi: c.meaningVi
		}));

		const basePlan = composeDaily15MinSession({
			allCards: activeCards,
			activeGhosts: snap.activeGhosts,
			settings: snap.settings,
			folderFilterId: folderId,
			forceStep: forcedStep
		});

		if (basePlan.items.length >= activeCards.length) {
			return basePlan.items;
		}

		// Include all cards in folder for on-demand cram/drill with proper Cloze blanking & primary Kanji extraction
		return activeCards.map((card) => ({
			queueKey: `folder-drill:${card.id}:${activePracticeTab}`,
			bucketRole: 'due_70',
			kind: 'srs_card',
			card,
			modality,
			estimatedSeconds: MODALITY_LADDER_META[modality].estimatedSeconds,
			retrievabilityPct: card.reps === 0 ? 0 : Math.round(computeRetrievability(card) * 100),
			mcqOptions: buildSmartMcqOptions(
				{
					id: card.id,
					targetType: card.targetType,
					headword: card.headword,
					reading: card.reading,
					sinoVi: card.sinoVi,
					meaningVi: card.meaningVi,
					confusableHint: card.confusableHint
				},
				siblingPool
			),
			clozeSpec: buildClozePromptForCard(card),
			primaryKanjiChar: extractPrimaryKanjiChar(card.headword)
		}));
	});

	// =========================================================================
	// Matching Pair Mini-Game State (Ghép cặp Từ Nhật <-> Nghĩa Việt)
	// =========================================================================
	interface MatchTile {
		tileId: string;
		pairId: string;
		side: 'jp' | 'vi';
		label: string;
		subLabel?: string;
	}

	let matchTiles = $state.raw<MatchTile[]>([]);
	let selectedTile = $state<MatchTile | null>(null);
	let matchedPairIds = $state<string[]>([]);
	let wrongFlashTileIds = $state<string[]>([]);
	let matchMoves = $state(0);

	function initMatchingGame(sourceCards: SrsCard[]) {
		const pool = [...sourceCards.filter((c) => !c.isSuspended)];
		for (let i = pool.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			const tmp = pool[i]!;
			pool[i] = pool[j]!;
			pool[j] = tmp;
		}
		const sample = pool.slice(0, 6);
		const tiles: MatchTile[] = [];
		for (const c of sample) {
			tiles.push({
				tileId: `jp:${c.id}`,
				pairId: c.id,
				side: 'jp',
				label: c.headword,
				subLabel: c.reading
			});
			tiles.push({
				tileId: `vi:${c.id}`,
				pairId: c.id,
				side: 'vi',
				label: c.meaningVi,
				subLabel: c.sinoVi
			});
		}
		// Fisher-Yates shuffle of the 12 tiles
		for (let i = tiles.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			const tmp = tiles[i]!;
			tiles[i] = tiles[j]!;
			tiles[j] = tmp;
		}
		matchTiles = tiles;
		selectedTile = null;
		matchedPairIds = [];
		wrongFlashTileIds = [];
		matchMoves = 0;
	}

	function handleTileClick(tile: MatchTile) {
		if (matchedPairIds.includes(tile.pairId) || wrongFlashTileIds.length > 0) return;
		if (tile.side === 'jp') {
			uiPrefs.speakJapanese(tile.label, 1.0);
		}
		if (!selectedTile) {
			selectedTile = tile;
			return;
		}
		if (selectedTile.tileId === tile.tileId) {
			selectedTile = null;
			return;
		}

		matchMoves += 1;
		if (selectedTile.pairId === tile.pairId && selectedTile.side !== tile.side) {
			matchedPairIds = [...matchedPairIds, tile.pairId];
			selectedTile = null;
		} else {
			const firstId = selectedTile.tileId;
			wrongFlashTileIds = [firstId, tile.tileId];
			selectedTile = null;
			setTimeout(() => {
				wrongFlashTileIds = [];
			}, 550);
		}
	}

	async function handleQuickAddCard(e: SubmitEvent) {
		e.preventDefault();
		if (!addHeadword.trim() || !addMeaningVi.trim()) return;
		if (cardLimitReached) {
			entitlements.openUpgradeModal({
				feature: 'unlimitedSrs',
				titleVi: 'Lưu trữ thẻ SRS không giới hạn',
				descVi: `Bạn đã đạt giới hạn ${cardLimitCheck.limit} thẻ SRS của gói hiện tại. Nâng cấp Pro để lưu và ôn tập không giới hạn.`
			});
			return;
		}
		await saveItemToSrs({
			targetType: addType,
			targetId:
				addType === 'kanji' ? addHeadword.trim() : `manual_${addType}_${Date.now()}`,
			headword: addHeadword.trim(),
			reading: addReading.trim(),
			sinoVi: addSinoVi.trim() || undefined,
			meaningVi: addMeaningVi.trim(),
			jlptLevel: addJlpt,
			exampleRuby: addExampleRuby.trim() || undefined,
			folderId
		});
		addHeadword = '';
		addReading = '';
		addSinoVi = '';
		addMeaningVi = '';
		addExampleRuby = '';
		showAddCardForm = false;
	}
</script>

<svelte:head>
	<title>{currentFolder?.name ?? 'Chi tiết Sổ tay'} · Sổ tay FSRS — Duro</title>
</svelte:head>

<div class="mx-auto max-w-5xl space-y-5 pb-10">
	<StudySubNav
		dueCount={snap.dueCardCount}
		ghostCount={snap.activeGhosts.length}
		leechCount={snap.activeLeechCount}
		foldersCount={snap.folders.length}
		isFrozen={snap.settings.vacationFreeze.isActive}
	/>

	<!-- CONTEXTUAL FOLDER ONBOARDING GUIDE -->
	<NotebookOnboardingGuide
		variant="folder"
		folderName={currentFolder?.name ?? 'Sổ tay Học tập'}
		open={isGuideOpen}
		onDismiss={dismissGuide}
		onOpenCreateAction={openAddCardPanel}
		onOpenByodModal={() => (showByodModal = true)}
	/>

	<!-- FOLDER HEADER & PRACTICE MODE SWITCHER -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card">
		<div class="flex flex-wrap items-start justify-between gap-3">
			<div>
				<a
					href={resolve('/study/notebooks')}
					class="inline-flex items-center gap-1 text-xs font-bold text-text-secondary hover:text-text-primary"
				>
					<ArrowLeft class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					Quay lại Danh sách Sổ tay 2 tầng
				</a>
				<h2 class="mt-1.5 text-xl font-bold text-text-primary sm:text-2xl">
					{currentFolder?.name ?? 'Sổ tay Học tập'}
					<span class="ml-1 text-base font-semibold text-text-muted">({folderCards.length} mục)</span>
				</h2>
				{#if currentFolder?.description}
					<p class="mt-0.5 text-xs text-text-secondary sm:text-sm">{currentFolder.description}</p>
				{/if}
			</div>

			<div class="flex flex-wrap items-center gap-2">
				<button
					type="button"
					aria-expanded={isGuideOpen}
					onclick={toggleGuide}
					class="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition {isGuideOpen
						? 'border-brand-yellow bg-bg-yellow-tint text-text-on-yellow'
						: 'border-border-strong bg-bg-surface text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-tint'}"
				>
					<HelpCircle class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					<span>Hướng dẫn thao tác</span>
				</button>
				<button
					type="button"
					onclick={() => (showByodModal = true)}
					class="inline-flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-subtle px-3.5 py-2 text-xs font-bold text-text-primary hover:bg-bg-yellow-tint"
				>
					<FileSpreadsheet class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					Nhập / Xuất CSV
				</button>
				<button
					type="button"
					onclick={openAddCardPanel}
					class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-3.5 py-2 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
				>
					{#if cardLimitReached}
						<Crown class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						<span>Thêm mục ({snap.cards.length}/{cardLimitCheck.limit} · PRO)</span>
					{:else}
						<Plus class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						<span>Thêm mục mới</span>
					{/if}
				</button>
			</div>
		</div>

		<!-- 4 Practice Modes Bar -->
		<div class="mt-4 flex flex-wrap gap-2 border-t border-border-default pt-3.5">
			<button
				type="button"
				onclick={() => (activePracticeTab = 'list')}
				class="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition {activePracticeTab ===
				'list'
					? 'bg-brand-yellow text-text-on-yellow'
					: 'bg-bg-subtle text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary'}"
			>
				<Grid2x2 class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				Danh sách thẻ ({folderCards.length})
			</button>

			<button
				type="button"
				disabled={folderCards.length === 0}
				onclick={() => (activePracticeTab = 'flashcard')}
				class="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-50 {activePracticeTab ===
				'flashcard'
					? 'bg-brand-yellow text-text-on-yellow'
					: 'bg-bg-subtle text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary'}"
			>
				<Sparkles class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				Luyện Flashcard 2 chiều
			</button>

			<button
				type="button"
				disabled={folderCards.length === 0}
				onclick={() => (activePracticeTab = 'quiz')}
				class="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-50 {activePracticeTab ===
				'quiz'
					? 'bg-brand-yellow text-text-on-yellow'
					: 'bg-bg-subtle text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary'}"
			>
				<Layers class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				Trắc nghiệm Quiz
			</button>

			<button
				type="button"
				disabled={folderCards.length < 2}
				onclick={() => {
					activePracticeTab = 'matching';
					initMatchingGame(folderCards);
				}}
				class="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-50 {activePracticeTab ===
				'matching'
					? 'bg-brand-yellow text-text-on-yellow'
					: 'bg-bg-subtle text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary'}"
			>
				<Puzzle class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				Ghép cặp phản xạ (Matching)
			</button>
		</div>

		{#if showAddCardForm}
			<form
				onsubmit={handleQuickAddCard}
				class="mt-4 grid gap-3 rounded-2xl border border-brand-yellow bg-bg-canvas p-4 sm:grid-cols-3"
			>
				<label class="block">
					<span class="text-xs font-bold text-text-primary">Loại mục</span>
					<select
						bind:value={addType}
						class="mt-1 w-full rounded-xl border border-border-strong bg-bg-surface px-3 py-2 text-xs font-semibold text-text-primary"
					>
						<option value="vocab">Từ vựng</option>
						<option value="kanji">Hán tự</option>
						<option value="grammar">Ngữ pháp</option>
					</select>
				</label>

				<label class="block">
					<span class="text-xs font-bold text-text-primary">Từ / Chữ Nhật *</span>
					<input
						type="text"
						required
						bind:value={addHeadword}
						placeholder="VD: 精算 / 〜たら"
						class="mt-1 w-full rounded-xl border border-border-strong bg-bg-surface px-3 py-2 font-jp text-sm text-text-primary"
					/>
				</label>

				<label class="block">
					<span class="text-xs font-bold text-text-primary">Cách đọc Kana</span>
					<input
						type="text"
						bind:value={addReading}
						placeholder="VD: せいさん"
						class="mt-1 w-full rounded-xl border border-border-strong bg-bg-surface px-3 py-2 font-jp text-sm text-text-primary"
					/>
				</label>

				<label class="block">
					<span class="text-xs font-bold text-text-primary">Âm Hán Việt</span>
					<input
						type="text"
						bind:value={addSinoVi}
						placeholder="VD: TINH TOÁN"
						class="mt-1 w-full rounded-xl border border-border-strong bg-bg-surface px-3 py-2 text-sm uppercase text-text-primary"
					/>
				</label>

				<label class="block">
					<span class="text-xs font-bold text-text-primary">Nghĩa tiếng Việt *</span>
					<input
						type="text"
						required
						bind:value={addMeaningVi}
						placeholder="VD: Quyết toán chi phí"
						class="mt-1 w-full rounded-xl border border-border-strong bg-bg-surface px-3 py-2 text-sm text-text-primary"
					/>
				</label>

				<label class="block">
					<span class="text-xs font-bold text-text-primary">Cấp JLPT</span>
					<select
						bind:value={addJlpt}
						class="mt-1 w-full rounded-xl border border-border-strong bg-bg-surface px-3 py-2 text-xs font-semibold text-text-primary"
					>
						{#each ['N5', 'N4', 'N3', 'N2', 'N1'] as lv (lv)}
							<option value={lv}>{lv}</option>
						{/each}
					</select>
				</label>

				<label class="block sm:col-span-2">
					<span class="text-xs font-bold text-text-primary">Câu ví dụ (hỗ trợ [漢字]&#123;ふりがな&#125;)</span>
					<input
						type="text"
						bind:value={addExampleRuby}
						placeholder={'VD: [交通費]{こうつうひ}を[精算]{せいさん}する。'}
						class="mt-1 w-full rounded-xl border border-border-strong bg-bg-surface px-3 py-2 font-jp text-sm text-text-primary"
					/>
				</label>

				<div class="flex items-end justify-end gap-2">
					<button
						type="button"
						onclick={() => (showAddCardForm = false)}
						class="rounded-xl border border-border-default bg-bg-surface px-3 py-2 text-xs font-semibold text-text-secondary"
					>
						Hủy
					</button>
					<button
						type="submit"
						class="rounded-xl bg-brand-yellow px-4 py-2 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
					>
						Lưu vào Sổ tay
					</button>
				</div>
			</form>
		{/if}
	</section>

	<!-- ACTIVE VIEW BY TAB -->
	{#if activePracticeTab === 'flashcard' || activePracticeTab === 'quiz'}
		{#key activePracticeTab}
			<MultiModalStudyPlayer
				items={customStudyQueue}
				settings={snap.settings}
				sessionTitleVi={`${currentFolder?.name ?? 'Sổ tay'} · ${activePracticeTab === 'quiz' ? 'Trắc nghiệm Quiz' : 'Flashcard 2 chiều'}`}
				onExitSession={() => (activePracticeTab = 'list')}
			/>
		{/key}
	{:else if activePracticeTab === 'matching'}
		<!-- MATCHING PAIR GAME -->
		<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<div>
					<h3 class="inline-flex items-center gap-2 text-lg font-bold text-text-primary">
						<Puzzle class="h-5 w-5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						<span>Trò chơi Ghép cặp Phản xạ (Chữ Nhật ⇄ Nghĩa Tiếng Việt)</span>
					</h3>
					<p class="mt-0.5 text-xs text-text-secondary">
						Chạm 1 ô tiếng Nhật rồi chạm ô nghĩa tiếng Việt tương ứng · Lượt ghép:
						<strong>{matchMoves}</strong>
					</p>
				</div>
				<button
					type="button"
					onclick={() => initMatchingGame(folderCards)}
					class="inline-flex items-center gap-1.5 rounded-xl bg-bg-yellow-soft px-3.5 py-2 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow"
				>
					<RotateCcw class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					Trộn bộ thẻ mới
				</button>
			</div>

			{#if matchTiles.length > 0 && matchedPairIds.length * 2 === matchTiles.length}
				<div class="mt-5 rounded-2xl border border-brand-yellow bg-bg-yellow-tint p-6 text-center text-text-on-yellow">
					<CheckCircle2 class="mx-auto h-10 w-10 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					<h4 class="mt-2 text-lg font-bold">
						Xuất sắc! Bạn đã ghép sạch {matchedPairIds.length} cặp trong {matchMoves} lượt chạm!
					</h4>
					<button
						type="button"
						onclick={() => initMatchingGame(folderCards)}
						class="mt-3 rounded-xl bg-brand-yellow px-5 py-2 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
					>
						Chơi ván tiếp theo
					</button>
				</div>
			{:else}
				<div class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
					{#each matchTiles as tile (tile.tileId)}
						{@const isSolved = matchedPairIds.includes(tile.pairId)}
						{@const isPicked = selectedTile?.tileId === tile.tileId}
						{@const isWrong = wrongFlashTileIds.includes(tile.tileId)}
						<button
							type="button"
							disabled={isSolved}
							onclick={() => handleTileClick(tile)}
							class="flex min-h-24 flex-col items-center justify-center rounded-2xl border p-3 text-center transition {isSolved
								? 'border-brand-yellow/60 bg-bg-yellow-tint text-brand-yellow-text opacity-80'
								: isWrong
									? 'border-error-fg bg-error-bg text-error-fg'
									: isPicked
										? 'border-brand-yellow bg-brand-yellow text-text-on-yellow shadow-xs'
										: 'border-border-default bg-bg-canvas text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-tint'}"
						>
							<span class={tile.side === 'jp' ? 'font-jp text-xl font-bold' : 'text-xs font-bold'}>
								{tile.label}
							</span>
							{#if tile.subLabel}
								<span class="mt-1 text-[11px] font-medium">{tile.subLabel}</span>
							{/if}
						</button>
					{/each}
				</div>
			{/if}
		</section>
	{:else}
		<!-- CARD LIST VIEW WITH 5-LEVEL WARM FILTER -->
		<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<div class="flex flex-wrap gap-1.5">
					{#each [
						{ k: 'all', label: 'Tất cả' },
						{ k: 'fading_due', label: 'Cần ôn' },
						{ k: 'learning', label: 'Làm quen' },
						{ k: 'memorizing', label: 'Đang nhớ' },
						{ k: 'mastered', label: 'Khắc sâu' },
						{ k: 'unseen', label: 'Chưa học' }
					] as fOpt (fOpt.k)}
						<button
							type="button"
							onclick={() => (stateFilter = fOpt.k as 'all' | MasteryVisualState)}
							class="rounded-xl px-3 py-1.5 text-xs font-bold transition {stateFilter === fOpt.k
								? 'bg-brand-yellow text-text-on-yellow'
								: 'bg-bg-subtle text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary'}"
						>
							{fOpt.label}
						</button>
					{/each}
				</div>
			</div>

			<div class="mt-4 space-y-2.5">
				{#if folderCards.length === 0}
					<div class="rounded-2xl border border-dashed border-border-strong bg-bg-canvas p-7 text-center">
						<div class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-bg-yellow-soft text-brand-yellow-text">
							<BookOpen class="h-6 w-6" strokeWidth={1.8} aria-hidden="true" />
						</div>
						<h3 class="mt-3 text-base font-bold text-text-primary">
							Sổ tay này đang trống — Hãy thêm những thẻ đầu tiên!
						</h3>
						<p class="mx-auto mt-1 max-w-lg text-xs leading-relaxed text-text-secondary">
							Bạn có thể tự thêm từ vựng/ngữ pháp thủ công, nhập CSV/TSV xuất từ Excel hoặc Anki,
							hoặc mở Từ điển tra từ rồi bấm <strong class="text-text-primary">Lưu vào Sổ tay</strong> chỉ với 1 chạm.
						</p>
						<div class="mt-4 flex flex-wrap items-center justify-center gap-2">
							<button
								type="button"
								onclick={openAddCardPanel}
								class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
							>
								<Plus class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								<span>Ghi thẻ đầu tiên</span>
							</button>
							<button
								type="button"
								onclick={() => (showByodModal = true)}
								class="inline-flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-surface px-4 py-2 text-xs font-bold text-text-primary hover:bg-bg-yellow-tint"
							>
								<Upload class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
								<span>Nhập CSV/TSV xuất từ Excel hoặc Anki</span>
							</button>
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
							<a href="{resolve('/search')}?q=%E5%8B%89%E5%BC%B7"
								class="inline-flex items-center gap-1.5 rounded-xl bg-bg-yellow-soft px-4 py-2 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow"
							>
								<Search class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
								<span>Tra từ điển & Lưu 1 chạm</span>
							</a>
						</div>
					</div>
				{:else if filteredListCards.length === 0}
					<div class="rounded-2xl bg-bg-canvas p-6 text-center text-sm text-text-secondary">
						Chưa có thẻ nào thuộc cấp độ đang lọc trong Sổ tay này — bấm chọn
						<button
							type="button"
							onclick={() => (stateFilter = 'all')}
							class="font-bold text-text-primary underline decoration-brand-yellow"
						>
							Tất cả ({folderCards.length} thẻ)
						</button>
						để xem toàn bộ danh sách.
					</div>
				{:else}
					{#each filteredListCards as card (card.id)}
						{@const st = computeMasteryVisualState(card)}
						{@const meta = MASTERY_STATE_META[st]}
						<article
							class="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-border-default bg-bg-canvas p-4 {card.isSuspended
								? 'opacity-55'
								: ''}"
						>
							<div class="min-w-0 flex-1">
								<div class="flex flex-wrap items-center gap-2">
									<span class="font-jp text-xl font-bold text-text-primary">{card.headword}</span>
									{#if card.reading}
										<span class="font-jp text-sm text-text-secondary">（{card.reading}）</span>
									{/if}
									{#if card.sinoVi}
										<span class="rounded-md bg-bg-yellow-soft px-2 py-0.5 text-xs font-bold text-text-on-yellow">
											{card.sinoVi}
										</span>
									{/if}
									{#if card.jlptLevel}
										<span class="rounded-md bg-bg-subtle px-2 py-0.5 text-xs font-bold text-text-secondary">
											{card.jlptLevel}
										</span>
									{/if}
									<span class="rounded-full border px-2.5 py-0.5 text-[11px] font-bold {meta.cssClass}">
										{meta.labelVi} · S={card.stability.toFixed(1)}d
									</span>
								</div>

								<p class="mt-1 text-sm font-semibold text-text-primary">{card.meaningVi}</p>

								{#if card.exampleRuby}
									<div class="mt-1.5 text-sm text-text-secondary">
										<StudyRubyText text={card.exampleRuby} />
									</div>
								{/if}
							</div>

							<div class="flex items-center gap-1.5">
								<button
									type="button"
									onclick={() => uiPrefs.speakJapanese(card.headword, 1.0)}
									class="rounded-xl border border-border-default bg-bg-surface p-2 text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary"
									title="Nghe phát âm"
								>
									<Volume2 class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
								</button>
								{#if KANJI_CHAR_RE.test(card.headword)}
									<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
									<a href="{resolve('/kanji-studio')}?kanji={encodeURIComponent(card.headword)}"
										class="rounded-xl border border-border-default bg-bg-surface p-2 text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary"
										title="Đưa vào Vở Tập Chép Kanji"
									>
										<PenTool class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
									</a>
								{/if}
								<button
									type="button"
									onclick={() =>
										updateSrsCardMetadata(card.id, { isSuspended: !card.isSuspended })}
									class="rounded-xl border border-border-default bg-bg-surface p-2 text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary"
									title={card.isSuspended ? 'Mở lại thẻ' : 'Tạm treo thẻ đã quá quen'}
								>
									<EyeOff class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
								</button>
								{#if confirmDeleteCardId === card.id}
									<div class="flex items-center gap-1 rounded-xl border border-error-fg/40 bg-error-bg px-2 py-1 text-[11px] font-bold">
										<span class="text-error-fg">Xóa?</span>
										<button
											type="button"
											onclick={() => handleConfirmDeleteCard(card.id)}
											class="rounded-md bg-error-fg px-2 py-0.5 text-white hover:opacity-90"
										>
											Xóa
										</button>
										<button
											type="button"
											onclick={() => (confirmDeleteCardId = null)}
											class="rounded-md bg-bg-surface px-2 py-0.5 text-text-primary hover:bg-bg-subtle"
										>
											Hủy
										</button>
									</div>
								{:else}
									<button
										type="button"
										onclick={() => (confirmDeleteCardId = card.id)}
										class="rounded-xl border border-border-default bg-bg-surface p-2 text-text-muted hover:bg-error-bg hover:text-error-fg"
										title="Xóa thẻ khỏi Sổ tay"
										aria-label="Xóa thẻ {card.headword}"
									>
										<Trash2 class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
									</button>
								{/if}
							</div>
						</article>
					{/each}
				{/if}
			</div>
		</section>
	{/if}

	<ByodImportExportModal
		open={showByodModal}
		folders={snap.folders}
		cardsForExport={folderCards}
		defaultFolderId={folderId}
		onClose={() => (showByodModal = false)}
	/>
</div>
