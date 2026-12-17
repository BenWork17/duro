<script lang="ts">
	import { browser } from '$app/environment';
	import { resolve } from '$app/paths';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import ByodImportExportModal from '$components/study/ByodImportExportModal.svelte';
	import NotebookOnboardingGuide from '$components/study/NotebookOnboardingGuide.svelte';
	import StudySubNav from '$components/study/StudySubNav.svelte';
	import {
		createStudyFolder,
		deleteStudyFolder,
		type FolderColorTag,
		type StudyFolder
	} from '$db/duro-db';
	import { computeMasteryVisualState, MASTERY_STATE_META } from '$db/fsrs-scheduler';
	import { useStudyWorkspaceLive } from '$runes/dexie-live.svelte';
	import { entitlements } from '$runes/entitlements.svelte';
	import type { MasteryVisualState } from '$types/contracts';
	import {
		ArrowRight,
		BookMarked,
		Crown,
		FileSpreadsheet,
		FolderPlus,
		FolderTree,
		HelpCircle,
		Plus,
		Search,
		Tag,
		Trash2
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

	// Collapsed by default when user already created custom notebooks or dismissed; auto-opens on first notebook visit
	let isGuideOpen = $state(false);
	let guideHydrated = $state(false);
	let searchQuery = $state('');
	let selectedStateFilter = $state<'all' | MasteryVisualState>('all');
	let selectedTagFilter = $state<string>('all');
	let showCreateForm = $state(false);
	let showByodModal = $state(false);
	let confirmDeleteFolderId = $state<string | null>(null);

	$effect(() => {
		if (guideHydrated || workspace.isLoading) return;
		guideHydrated = true;
		const userCustomFoldersCount = snap.folders.filter(
			(f) => !f.isSystemDefault && !f.isDemoSeed
		).length;
		if (userCustomFoldersCount === 0 && !wasGuideDismissed()) {
			isGuideOpen = true;
		}
	});

	// New 2-tier folder form state
	let newFolderName = $state('');
	let newFolderDesc = $state('');
	let newParentId = $state<string>('');
	let newColorTag = $state<FolderColorTag>('honey');
	let newTagsCsv = $state('Tự học, JLPT');

	const notebookLimitCheck = $derived(entitlements.checkLimit('notebooks', snap.folders.length));
	const notebookLimitReached = $derived(entitlements.showBillingUI && !notebookLimitCheck.allowed);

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

	const rootFolders = $derived(snap.folders.filter((f) => !f.parentFolderId));

	const childrenByParent = $derived.by(() => {
		const map = new SvelteMap<string, StudyFolder[]>();
		for (const f of snap.folders) {
			if (!f.parentFolderId) continue;
			const arr = map.get(f.parentFolderId) ?? [];
			arr.push(f);
			map.set(f.parentFolderId, arr);
		}
		return map;
	});

	const allTags = $derived.by(() => {
		const s = new SvelteSet<string>();
		for (const f of snap.folders) f.tags.forEach((t) => s.add(t));
		for (const c of snap.cards) c.tags.forEach((t) => s.add(t));
		return Array.from(s);
	});

	const ghostKeySet = $derived(
		new SvelteSet(snap.activeGhosts.map((g) => `${g.targetType}:${g.targetId}`))
	);

	function getCardsForFolderTree(folder: StudyFolder) {
		const childIds = (childrenByParent.get(folder.id) ?? []).map((c) => c.id);
		const validIds = new SvelteSet([folder.id, ...childIds]);
		return snap.cards.filter((c) => c.folderIds.some((fid) => validIds.has(fid)));
	}

	function countStates(folderCards: typeof snap.cards) {
		const counts: Record<MasteryVisualState, number> = {
			unseen: 0,
			learning: 0,
			memorizing: 0,
			fading_due: 0,
			mastered: 0
		};
		for (const c of folderCards) {
			const st = computeMasteryVisualState(
				c,
				ghostKeySet.has(`${c.targetType}:${c.targetId}`)
			);
			counts[st]++;
		}
		return counts;
	}

	const filteredCardsPreview = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		return snap.cards.filter((c) => {
			const st = computeMasteryVisualState(
				c,
				ghostKeySet.has(`${c.targetType}:${c.targetId}`)
			);
			if (selectedStateFilter !== 'all' && st !== selectedStateFilter) return false;
			if (selectedTagFilter !== 'all' && !c.tags.includes(selectedTagFilter)) return false;
			if (!q) return true;
			return (
				c.headword.toLowerCase().includes(q) ||
				c.reading.toLowerCase().includes(q) ||
				(c.sinoVi?.toLowerCase().includes(q) ?? false) ||
				c.meaningVi.toLowerCase().includes(q)
			);
		});
	});

	function openCreateFolderPanel() {
		if (notebookLimitReached) {
			entitlements.openUpgradeModal({
				feature: 'unlimitedNotebooks',
				titleVi: 'Mở rộng Sổ tay Cá nhân không giới hạn',
				descVi: `Gói hiện tại giới hạn tối đa ${notebookLimitCheck.limit} Sổ tay. Nâng cấp Pro để tạo Sổ tay 2 tầng không giới hạn theo từng giáo trình và cấp độ JLPT.`
			});
			return;
		}
		showCreateForm = !showCreateForm;
	}

	async function handleCreateFolder(e: SubmitEvent) {
		e.preventDefault();
		if (!newFolderName.trim()) return;
		if (notebookLimitReached) {
			entitlements.openUpgradeModal({
				feature: 'unlimitedNotebooks',
				titleVi: 'Mở rộng Sổ tay Cá nhân không giới hạn',
				descVi: `Bạn đã đạt giới hạn ${notebookLimitCheck.limit} Sổ tay của gói hiện tại. Nâng cấp Pro để tạo thêm không giới hạn.`
			});
			return;
		}
		await createStudyFolder({
			name: newFolderName,
			description: newFolderDesc,
			parentFolderId: newParentId || null,
			colorTag: newColorTag,
			tags: newTagsCsv
				.split(',')
				.map((t) => t.trim())
				.filter(Boolean)
		});
		newFolderName = '';
		newFolderDesc = '';
		newParentId = '';
		showCreateForm = false;
	}

	async function handleConfirmDeleteFolder(folderId: string) {
		confirmDeleteFolderId = null;
		await deleteStudyFolder(folderId);
	}

	const masteryFilterOptions: Array<{ key: 'all' | MasteryVisualState; label: string }> = [
		{ key: 'all', label: 'Tất cả 5 cấp độ' },
		{ key: 'fading_due', label: 'Cấp 3 · Sắp quên / Cần ôn' },
		{ key: 'learning', label: 'Cấp 1 · Đang làm quen' },
		{ key: 'memorizing', label: 'Cấp 2 · Đang ghi nhớ' },
		{ key: 'mastered', label: 'Cấp 4 · Đã khắc sâu' },
		{ key: 'unseen', label: 'Cấp 0 · Chưa học' }
	];
</script>

<svelte:head>
	<title>Sổ tay Cá nhân 2 Tầng & BYOD CSV/JSON — Duro</title>
</svelte:head>

<div class="mx-auto max-w-5xl space-y-5 pb-10">
	<StudySubNav
		dueCount={snap.dueCardCount}
		ghostCount={snap.activeGhosts.length}
		leechCount={snap.activeLeechCount}
		foldersCount={snap.folders.length}
		isFrozen={snap.settings.vacationFreeze.isActive}
	/>

	<!-- FIRST-TIME ONBOARDING GUIDE (3 QUICK STEPS) -->
	<NotebookOnboardingGuide
		open={isGuideOpen}
		onDismiss={dismissGuide}
		onOpenCreateAction={openCreateFolderPanel}
		onOpenByodModal={() => (showByodModal = true)}
	/>

	<!-- ACTION TOOLBAR -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div>
				<span
					class="inline-flex items-center gap-1.5 rounded-full bg-bg-yellow-soft px-3 py-1 text-xs font-bold text-text-on-yellow"
				>
					<FolderTree class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					Cấu trúc Sổ tay 2 Tầng · Gắn Tag · Tự học Sạch Bản Quyền 100%
				</span>
				<h2 class="mt-1.5 text-xl font-bold text-text-primary">
					Kho Sổ tay Cá nhân & Nhập/Xuất BYOD ({snap.cards.length} mục)
				</h2>
				<p class="mt-0.5 text-xs text-text-secondary">
					Gom từ theo chủ đề hoặc bài học, nhập CSV/TSV xuất từ Excel hoặc Anki và tự động ôn theo lịch chống quên FSRS v5.
				</p>
			</div>

			<div class="flex flex-wrap items-center gap-2">
				<button
					type="button"
					aria-expanded={isGuideOpen}
					onclick={toggleGuide}
					class="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-bold transition {isGuideOpen
						? 'border-brand-yellow bg-bg-yellow-tint text-text-on-yellow'
						: 'border-border-strong bg-bg-surface text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-tint'}"
				>
					<HelpCircle class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					<span>Hướng dẫn thao tác</span>
				</button>
				<button
					type="button"
					onclick={() => (showByodModal = true)}
					class="inline-flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-subtle px-4 py-2.5 text-xs font-bold text-text-primary transition hover:border-brand-yellow hover:bg-bg-yellow-tint"
				>
					<FileSpreadsheet class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					BYOD Nhập / Xuất CSV & JSON
				</button>
				<button
					type="button"
					onclick={openCreateFolderPanel}
					class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2.5 text-xs font-bold text-text-on-yellow transition hover:bg-brand-yellow-hover"
				>
					{#if notebookLimitReached}
						<Crown class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						<span>Tạo Sổ tay ({snap.folders.length}/{notebookLimitCheck.limit} · PRO)</span>
					{:else}
						<FolderPlus class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						<span>Tạo Sổ tay mới</span>
					{/if}
				</button>
			</div>
		</div>

		{#if showCreateForm}
			<form
				onsubmit={handleCreateFolder}
				class="mt-4 grid gap-3 rounded-2xl border border-brand-yellow/60 bg-bg-canvas p-4 sm:grid-cols-2"
			>
				<label class="block">
					<span class="text-xs font-bold text-text-primary">Tên Sổ tay *</span>
					<input
						type="text"
						required
						bind:value={newFolderName}
						placeholder="VD: Từ vựng Bài 28 tự tổng hợp / Chuyên ngành IT..."
						class="mt-1 w-full rounded-xl border border-border-strong bg-bg-surface px-3 py-2 text-sm text-text-primary"
					/>
				</label>

				<label class="block">
					<span class="text-xs font-bold text-text-primary">Thuộc Nhóm Sổ tay Cha (Tầng 1 — tùy chọn)</span>
					<select
						bind:value={newParentId}
						class="mt-1 w-full rounded-xl border border-border-strong bg-bg-surface px-3 py-2 text-sm text-text-primary"
					>
						<option value="">— Đặt làm Sổ tay Gốc (Tầng 1) —</option>
						{#each rootFolders as rf (rf.id)}
							<option value={rf.id}>↳ Bài học con của: {rf.name}</option>
						{/each}
					</select>
				</label>

				<label class="block">
					<span class="text-xs font-bold text-text-primary">Mô tả ngắn</span>
					<input
						type="text"
						bind:value={newFolderDesc}
						placeholder="Mục tiêu ôn tập của bộ thẻ này..."
						class="mt-1 w-full rounded-xl border border-border-strong bg-bg-surface px-3 py-2 text-sm text-text-primary"
					/>
				</label>

				<div class="grid grid-cols-2 gap-2">
					<label class="block">
						<span class="text-xs font-bold text-text-primary">Nhãn Tag (phẩy)</span>
						<input
							type="text"
							bind:value={newTagsCsv}
							class="mt-1 w-full rounded-xl border border-border-strong bg-bg-surface px-3 py-2 text-sm text-text-primary"
						/>
					</label>
					<label class="block">
						<span class="text-xs font-bold text-text-primary">Sắc độ nhãn</span>
						<select
							bind:value={newColorTag}
							class="mt-1 w-full rounded-xl border border-border-strong bg-bg-surface px-3 py-2 text-sm text-text-primary"
						>
							<option value="honey">Vàng mật ong</option>
							<option value="amber">Hổ phách ấm</option>
							<option value="stone">Kem đá trầm</option>
						</select>
					</label>
				</div>

				<div class="flex justify-end gap-2 sm:col-span-2">
					<button
						type="button"
						onclick={() => (showCreateForm = false)}
						class="rounded-xl border border-border-default bg-bg-surface px-4 py-2 text-xs font-semibold text-text-secondary"
					>
						Hủy
					</button>
					<button
						type="submit"
						class="rounded-xl bg-brand-yellow px-5 py-2 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
					>
						Lưu Sổ tay
					</button>
				</div>
			</form>
		{/if}
	</section>

	<!-- 2-TIER NOTEBOOK HIERARCHY CARDS -->
	<section class="grid gap-4 md:grid-cols-2">
		{#each rootFolders as folder (folder.id)}
			{@const treeCards = getCardsForFolderTree(folder)}
			{@const stCounts = countStates(treeCards)}
			{@const subFolders = childrenByParent.get(folder.id) ?? []}
			<article
				class="flex flex-col justify-between rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card transition hover:border-brand-yellow"
			>
				<div>
					<div class="flex items-start justify-between gap-2">
						<div class="flex items-center gap-2.5">
							<div
								class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-bg-yellow-soft text-text-on-yellow"
							>
								<BookMarked class="h-5 w-5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							</div>
							<div>
								<div class="flex flex-wrap items-center gap-1.5">
									<a
										href={resolve('/(app-shell)/study/notebooks/[folderId]', { folderId: folder.id })}
										class="text-base font-bold text-text-primary hover:underline"
									>
										{folder.name}
									</a>
									<span class="rounded-md bg-bg-subtle px-1.5 py-0.5 text-[10px] font-bold text-text-secondary">
										Sổ tay Tầng 1
									</span>
								</div>
								<div class="text-xs text-text-muted">
									{treeCards.length} thẻ lưu trữ
									{#if subFolders.length > 0}
										· {subFolders.length} bài học con
									{/if}
								</div>
							</div>
						</div>

						{#if !folder.isSystemDefault}
							{#if confirmDeleteFolderId === folder.id}
								<div class="flex items-center gap-1.5 rounded-xl border border-error-fg/40 bg-error-bg px-2 py-1 text-[11px] font-bold">
									<span class="text-error-fg">Xóa sổ?</span>
									<button
										type="button"
										onclick={() => handleConfirmDeleteFolder(folder.id)}
										class="rounded-md bg-error-fg px-2 py-0.5 text-white hover:opacity-90"
									>
										Xóa
									</button>
									<button
										type="button"
										onclick={() => (confirmDeleteFolderId = null)}
										class="rounded-md bg-bg-surface px-2 py-0.5 text-text-primary hover:bg-bg-subtle"
									>
										Hủy
									</button>
								</div>
							{:else}
								<button
									type="button"
									onclick={() => (confirmDeleteFolderId = folder.id)}
									class="rounded-lg p-1.5 text-text-muted hover:bg-error-bg hover:text-error-fg"
									title="Xóa sổ tay (các thẻ vẫn được giữ an toàn ở Sổ tay gốc)"
									aria-label="Xóa sổ tay {folder.name}"
								>
									<Trash2 class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
								</button>
							{/if}
						{/if}
					</div>

					{#if folder.description}
						<p class="mt-2 text-xs text-text-secondary">{folder.description}</p>
					{/if}

					<!-- 5-level warm mastery mini distribution or beginner empty hint -->
					{#if treeCards.length === 0}
						<div class="mt-3 rounded-xl border border-dashed border-border-strong bg-bg-canvas p-3 text-xs text-text-secondary">
							Sổ tay chưa có thẻ nào — bấm <strong class="text-text-primary">Mở & Thêm thẻ</strong> bên
							dưới để ghi từ mới, nhập CSV/TSV xuất từ Excel hoặc Anki hoặc lưu 1 chạm khi tra từ điển.
						</div>
					{:else}
						<div class="mt-3 flex flex-wrap gap-1.5 text-[11px] font-bold">
							{#if stCounts.fading_due > 0}
								<span class="duro-mastery-fading rounded-md border px-2 py-0.5">
									Cần ôn: {stCounts.fading_due}
								</span>
							{/if}
							{#if stCounts.learning > 0}
								<span class="duro-mastery-learning rounded-md border px-2 py-0.5">
									Làm quen: {stCounts.learning}
								</span>
							{/if}
							{#if stCounts.memorizing > 0}
								<span class="duro-mastery-memorizing rounded-md border px-2 py-0.5">
									Đang nhớ: {stCounts.memorizing}
								</span>
							{/if}
							{#if stCounts.mastered > 0}
								<span class="duro-mastery-mastered rounded-md border px-2 py-0.5">
									Khắc sâu: {stCounts.mastered}
								</span>
							{/if}
							{#if stCounts.unseen > 0}
								<span class="duro-mastery-unseen rounded-md border px-2 py-0.5">
									Mới: {stCounts.unseen}
								</span>
							{/if}
						</div>
					{/if}

					<!-- Tier-2 Child Sub-folders -->
					{#if subFolders.length > 0}
						<div class="mt-3 space-y-1.5 border-t border-border-default pt-3">
							<div class="text-[11px] font-bold uppercase tracking-wider text-text-muted">
								Bài học con bên trong (Tầng 2):
							</div>
							{#each subFolders as sub (sub.id)}
								{@const subCount = snap.cards.filter((c) => c.folderIds.includes(sub.id)).length}
								<div class="flex items-center justify-between gap-2 rounded-xl bg-bg-canvas px-3 py-2 text-xs">
									<a
										href={resolve('/(app-shell)/study/notebooks/[folderId]', { folderId: sub.id })}
										class="font-semibold text-text-primary hover:underline"
									>
										↳ {sub.name}
									</a>
									<div class="flex items-center gap-2">
										<span class="rounded-full bg-bg-yellow-tint px-2 py-0.5 font-bold text-text-on-yellow">
											{subCount} thẻ
										</span>
										{#if confirmDeleteFolderId === sub.id}
											<div class="flex items-center gap-1 text-[11px] font-bold">
												<button
													type="button"
													onclick={() => handleConfirmDeleteFolder(sub.id)}
													class="rounded-md bg-error-fg px-2 py-0.5 text-white hover:opacity-90"
												>
													Xóa
												</button>
												<button
													type="button"
													onclick={() => (confirmDeleteFolderId = null)}
													class="rounded-md border border-border-default bg-bg-surface px-1.5 py-0.5 text-text-primary"
												>
													Hủy
												</button>
											</div>
										{:else}
											<button
												type="button"
												onclick={() => (confirmDeleteFolderId = sub.id)}
												class="text-text-muted hover:text-error-fg"
												aria-label="Xóa sổ tay con {sub.name}"
											>
												<Trash2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
											</button>
										{/if}
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</div>

				<div class="mt-4 flex items-center justify-between border-t border-border-default pt-3">
					<div class="flex flex-wrap gap-1">
						{#each folder.tags.slice(0, 3) as tg (tg)}
							<span class="inline-flex items-center gap-0.5 rounded-md bg-bg-subtle px-2 py-0.5 text-[11px] font-medium text-text-secondary">
								<Tag class="h-2.5 w-2.5" strokeWidth={1.8} aria-hidden="true" />
								{tg}
							</span>
						{/each}
					</div>

					<a
						href={resolve('/(app-shell)/study/notebooks/[folderId]', { folderId: folder.id })}
						class="inline-flex items-center gap-1 rounded-xl bg-bg-yellow-soft px-3.5 py-1.5 text-xs font-bold text-text-on-yellow transition hover:bg-brand-yellow"
					>
						{#if treeCards.length === 0}
							<Plus class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							<span>Mở & Thêm thẻ</span>
						{:else}
							<span>Mở & Luyện nhanh</span>
							<ArrowRight class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						{/if}
					</a>
				</div>
			</article>
		{/each}
	</section>

	<!-- GLOBAL 5-LEVEL & TAG FILTER ACROSS ALL CARDS -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<h3 class="text-base font-bold text-text-primary">
				Tra lọc Nhanh Toàn bộ Thẻ theo 5 Cấp độ Thành thạo & Tag ({filteredCardsPreview.length} kết quả)
			</h3>

			<div class="flex flex-wrap items-center gap-2">
				<div class="relative">
					<Search class="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" strokeWidth={1.8} aria-hidden="true" />
					<input
						type="text"
						bind:value={searchQuery}
						placeholder="Tìm Kanji, Kana, Hán Việt, nghĩa..."
						class="rounded-xl border border-border-strong bg-bg-canvas py-1.5 pr-3 pl-8 text-xs text-text-primary"
					/>
				</div>

				<select
					bind:value={selectedStateFilter}
					aria-label="Lọc theo trạng thái trí nhớ 5 cấp độ"
					class="rounded-xl border border-border-strong bg-bg-canvas px-3 py-1.5 text-xs font-semibold text-text-primary"
				>
					{#each masteryFilterOptions as opt (opt.key)}
						<option value={opt.key}>{opt.label}</option>
					{/each}
				</select>

				<select
					bind:value={selectedTagFilter}
					aria-label="Lọc theo nhãn Tag"
					class="rounded-xl border border-border-strong bg-bg-canvas px-3 py-1.5 text-xs font-semibold text-text-primary"
				>
					<option value="all">Mọi Tag ({allTags.length})</option>
					{#each allTags as tg (tg)}
						<option value={tg}>#{tg}</option>
					{/each}
				</select>
			</div>
		</div>

		<div class="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
			{#each filteredCardsPreview as c (c.id)}
				{@const st = computeMasteryVisualState(
					c,
					ghostKeySet.has(`${c.targetType}:${c.targetId}`)
				)}
				{@const meta = MASTERY_STATE_META[st]}
				<div class="flex items-start justify-between gap-2 rounded-xl border border-border-default bg-bg-canvas p-3">
					<div class="min-w-0">
						<div class="flex items-center gap-1.5">
							<span class="font-jp text-base font-bold text-text-primary">{c.headword}</span>
							<span class="font-jp text-xs text-text-secondary">{c.reading}</span>
							{#if c.sinoVi}
								<span class="rounded bg-bg-yellow-tint px-1.5 py-0.5 text-[10px] font-bold text-text-on-yellow">
									{c.sinoVi}
								</span>
							{/if}
						</div>
						<p class="mt-0.5 line-clamp-1 text-xs text-text-primary">{c.meaningVi}</p>
					</div>
					<span class="shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold {meta.cssClass}">
						{meta.shortVi}
					</span>
				</div>
			{/each}
		</div>
	</section>

	<ByodImportExportModal
		open={showByodModal}
		folders={snap.folders}
		cardsForExport={filteredCardsPreview}
		onClose={() => (showByodModal = false)}
	/>
</div>
