<script lang="ts">
	import { resolve } from '$app/paths';
	import MultiModalStudyPlayer from '$components/study/MultiModalStudyPlayer.svelte';
	import StudySubNav from '$components/study/StudySubNav.svelte';
	import VacationBacklogModal from '$components/study/VacationBacklogModal.svelte';
	import { composeDaily15MinSession } from '$db/daily-queue-builder';
	import { MAX_ACTIVE_GHOSTS, toggleVacationFreeze, updateUserSettings } from '$db/duro-db';
	import { MASTERY_STATE_META, MODALITY_LADDER_META } from '$db/fsrs-scheduler';
	import { useStudyWorkspaceLive } from '$runes/dexie-live.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import type { MasteryVisualState } from '$types/contracts';
	import {
		Bot,
		CalendarOff,
		CheckCircle2,
		Flame,
		Ghost,
		HeartPulse,
		Layers,
		LifeBuoy,
		PenTool,
		Play,
		Sparkles,
		Volume2
	} from '@lucide/svelte';

	const workspace = useStudyWorkspaceLive();

	let isPlayingSession = $state(false);
	let forcedStep = $state<1 | 2 | 3 | 4 | 5 | 6 | undefined>(undefined);
	let showFreezeModal = $state(false);
	let isTogglingFreeze = $state(false);

	const snap = $derived(workspace.current);

	const dailyPlan = $derived(
		composeDaily15MinSession({
			allCards: snap.cards,
			activeGhosts: snap.activeGhosts,
			settings: snap.settings,
			forceStep: forcedStep
		})
	);

	const leechCount = $derived(snap.activeLeechCount);

	// Auto-reset persisted backlogRescueMode to 'off' once overdue backlog drops back below safe daily threshold
	$effect(() => {
		if (workspace.isLoading || snap.settings.vacationFreeze.isActive) return;
		if (snap.settings.backlogRescueMode === 'off') return;
		const totalSlotTarget = Math.max(10, Math.min(28, snap.settings.dailyCardTarget || 24));
		const safeThreshold = Math.round(totalSlotTarget * 0.7);
		if (dailyPlan.overdueBacklogCount <= safeThreshold) {
			void updateUserSettings({ backlogRescueMode: 'off' });
		}
	});

	function start15MinSession(step?: 1 | 2 | 3 | 4 | 5 | 6) {
		forcedStep = step;
		isPlayingSession = true;
	}

	async function handleUnfreezeBanner() {
		if (isTogglingFreeze) return;
		isTogglingFreeze = true;
		try {
			await toggleVacationFreeze(false);
		} finally {
			isTogglingFreeze = false;
		}
	}

	async function handleRetentionPreset(val: 0.85 | 0.9 | 0.93) {
		uiPrefs.setFsrsRetention(val);
		await updateUserSettings({ desiredRetention: val });
	}

	const masteryKeys: MasteryVisualState[] = [
		'fading_due',
		'learning',
		'memorizing',
		'mastered',
		'unseen'
	];
</script>

<svelte:head>
	<title>Trung tâm Ôn tập FSRS v5 · 15 Phút Chống Quên — Duro</title>
</svelte:head>

<div class="mx-auto max-w-5xl space-y-5 pb-10">
	<StudySubNav
		dueCount={snap.dueCardCount}
		ghostCount={snap.activeGhosts.length}
		leechCount={snap.activeLeechCount}
		foldersCount={snap.folders.length}
		isFrozen={snap.settings.vacationFreeze.isActive}
		onOpenFreezeTriage={() => (showFreezeModal = true)}
	/>

	{#if isPlayingSession && dailyPlan.items.length > 0}
		<MultiModalStudyPlayer
			items={dailyPlan.items}
			settings={snap.settings}
			sessionTitleVi={forcedStep
				? `Luyện chuyên sâu Bậc ${forcedStep} trên Hàng đợi Hôm nay`
				: 'Chu trình 15 Phút Chống Quên (70% Due · 20% Ghost/Leech · 10% Mới)'}
			onExitSession={() => {
				isPlayingSession = false;
				forcedStep = undefined;
			}}
		/>
	{:else}
		{#if snap.settings.vacationFreeze.isActive}
			<section class="rounded-2xl border border-brand-yellow bg-bg-yellow-soft p-5 text-text-on-yellow shadow-card">
				<div class="flex flex-wrap items-center justify-between gap-4">
					<div class="flex items-start gap-3">
						<CalendarOff class="mt-0.5 h-6 w-6 shrink-0 text-text-on-yellow" />
						<div>
							<h2 class="text-base font-bold text-text-on-yellow">
								❄️ Đang bật Đóng băng Kỳ nghỉ ({snap.settings.vacationFreeze.plannedDays} ngày)
							</h2>
							<p class="mt-1 text-xs text-text-primary sm:text-sm">
								Chuỗi <strong>🔥 {snap.settings.streakDays} ngày Streak</strong> đang được bảo toàn.
								Khi bạn bấm mở lại, toàn bộ lịch FSRS sẽ tịnh tiến êm ái không gây dồn bài!
							</p>
						</div>
					</div>
					<button
						type="button"
						disabled={isTogglingFreeze}
						onclick={handleUnfreezeBanner}
						class="rounded-xl bg-brand-yellow px-4 py-2.5 text-xs font-bold text-text-on-yellow shadow-xs hover:bg-brand-yellow-hover disabled:cursor-not-allowed disabled:opacity-50"
					>
						Kết thúc kỳ nghỉ & Học ngay
					</button>
				</div>
			</section>
		{/if}

		{#if dailyPlan.overdueBacklogCount >= 10 && !snap.settings.vacationFreeze.isActive}
			<section class="rounded-2xl border border-warning-fg/30 bg-warning-bg p-4 text-warning-fg">
				<div class="flex flex-wrap items-center justify-between gap-3">
					<div class="flex items-center gap-2.5">
						<LifeBuoy class="h-5 w-5 shrink-0" />
						<p class="text-xs font-semibold sm:text-sm">
							Bạn có <strong>{dailyPlan.overdueBacklogCount} mục đang chờ ôn</strong>. Đừng lo —
							Phễu Giải cứu Bài tồn đọng sẽ san tải theo xác suất nhớ R(t) để bạn không bị ngợp!
						</p>
					</div>
					<button
						type="button"
						onclick={() => (showFreezeModal = true)}
						class="rounded-xl bg-brand-yellow px-3.5 py-2 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
					>
						Mở Phễu Giải cứu 7 ngày
					</button>
				</div>
			</section>
		{/if}

		<section
			class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card sm:p-6"
		>
			<div class="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
				<div class="space-y-3">
					<div class="flex flex-wrap items-center gap-2">
						<span
							class="inline-flex items-center gap-1.5 rounded-full bg-bg-yellow-soft px-3 py-1 text-xs font-bold text-text-on-yellow"
						>
							<Flame class="h-3.5 w-3.5" />
							Khẩu phần Vàng 70 / 20 / 10 · Giảm 30% lượt ôn thừa nhờ FSRS v5
						</span>
						<span class="rounded-full bg-bg-subtle px-2.5 py-1 text-xs font-semibold text-text-secondary">
							🔥 Streak {snap.settings.streakDays} ngày
						</span>
					</div>

					<h2 class="text-2xl font-bold tracking-tight text-text-primary">
						15 Phút Chống Quên Hôm Nay
						{#if dailyPlan.totalItems > 0}
							<span class="text-text-secondary">· {dailyPlan.totalItems} mục (~{dailyPlan.estimatedMinutes} phút)</span>
						{/if}
					</h2>

					<p class="max-w-2xl text-sm text-text-secondary">
						Tự động phối trộn thẻ sắp rơi khỏi ngưỡng nhớ 90%, xen kẽ tiêu diệt Bóng ma lỗi sai từ
						JLPT/SRS và nối thêm từ mới cùng họ Thanh phù Hán Việt.
					</p>

					<div class="flex flex-wrap gap-2 pt-1">
						<span
							class="inline-flex items-center gap-1.5 rounded-xl border border-brand-yellow/60 bg-bg-yellow-soft px-3 py-1.5 text-xs font-bold text-text-on-yellow"
						>
							🔥 {dailyPlan.quotaBreakdown.dueCount} Sắp quên (70%)
						</span>
						<span
							class="inline-flex items-center gap-1.5 rounded-xl border border-warning-fg/25 bg-warning-bg px-3 py-1.5 text-xs font-bold text-warning-fg"
						>
							👻 {dailyPlan.quotaBreakdown.ghostLeechCount} Ghost & Leech (20%)
						</span>
						<span
							class="inline-flex items-center gap-1.5 rounded-xl border border-success-fg/25 bg-success-bg px-3 py-1.5 text-xs font-bold text-success-fg"
						>
							🌱 {dailyPlan.quotaBreakdown.newGraphCount} Từ mới cùng họ chữ (10%)
						</span>
					</div>
				</div>

				<div class="flex shrink-0 flex-col items-stretch gap-2.5 sm:items-end">
					{#if dailyPlan.totalItems > 0}
						<button
							type="button"
							onclick={() => start15MinSession()}
							class="inline-flex items-center justify-center gap-2 rounded-2xl bg-brand-yellow px-6 py-3.5 text-base font-bold text-text-on-yellow shadow-xs transition hover:bg-brand-yellow-hover"
						>
							<Play class="h-5 w-5 fill-current text-text-on-yellow" />
							Bắt đầu Ôn ngay · {dailyPlan.totalItems} mục
						</button>
					{:else if !snap.settings.vacationFreeze.isActive}
						<div class="flex items-center gap-2 rounded-2xl bg-success-bg px-5 py-3 text-sm font-bold text-success-fg">
							<CheckCircle2 class="h-5 w-5" />
							Hàng đợi hôm nay đã xanh sạch 100%!
						</div>
					{/if}

					<div class="flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-canvas p-1.5 text-xs">
						<span class="px-1.5 font-semibold text-text-muted">Mức nhớ FSRS:</span>
						{#each [{ val: 0.85, label: '85% Thong thả' }, { val: 0.9, label: '90% Chuẩn' }, { val: 0.93, label: '93% Thi JLPT' }] as preset (preset.val)}
							<button
								type="button"
								onclick={() => handleRetentionPreset(preset.val as 0.85 | 0.9 | 0.93)}
								class="rounded-lg px-2 py-1 font-bold transition {Math.abs(
									(snap.settings.desiredRetention || 0.9) - preset.val
								) < 0.01
									? 'bg-brand-yellow text-text-on-yellow'
									: 'text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary'}"
							>
								{preset.label}
							</button>
						{/each}
					</div>
				</div>
			</div>
		</section>

		<section class="grid grid-cols-2 gap-3 sm:grid-cols-5">
			{#each masteryKeys as key (key)}
				{@const meta = MASTERY_STATE_META[key]}
				<a
					href={resolve('/study/knowledge-graph')}
					class="rounded-2xl border p-3.5 transition hover:shadow-xs {meta.cssClass}"
				>
					<div class="text-xs font-bold">{meta.labelVi}</div>
					<div class="mt-1 text-2xl font-bold">{snap.masteryCounts[key]}</div>
					<div class="mt-0.5 text-[11px] font-medium">thẻ trong kho</div>
				</a>
			{/each}
		</section>

		<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<div>
					<h3 class="text-base font-bold text-text-primary sm:text-lg">
						Thang 6 Bậc Truy xuất Đa Giác Quan (Adaptive Active Recall Ladder)
					</h3>
					<p class="text-xs text-text-secondary">
						Mỗi thẻ tự động thăng bậc theo Độ bền trí nhớ S — hoặc bấm chọn 1 bậc bên dưới để luyện
						tập trung kỹ năng bạn muốn:
					</p>
				</div>
				<span class="rounded-full bg-bg-yellow-tint px-3 py-1 text-xs font-bold text-text-on-yellow">
					🔒 Khóa nút Easy nếu &gt; 12s hoặc mở gợi ý
				</span>
			</div>

			<div class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
				{#each [
					{ step: 1, key: 'mcq_smart', icon: Layers, sub: 'S < 1 ngày · Nhiễu từ cùng Thanh phù & Ngữ pháp' },
					{ step: 2, key: 'flashcard_jp_vi', icon: Sparkles, sub: '1 ≤ S < 3 ngày · Xoay 2 chiều Nhật⇄Việt tùy biến mặt thẻ' },
					{ step: 3, key: 'cloze_context', icon: Flame, sub: '3 ≤ S < 14 ngày · Đục lỗ câu thực tế, tự đổi Romaji→Kana' },
					{ step: 4, key: 'audio_dictation', icon: Volume2, sub: '14 ≤ S < 30 ngày · Nghe Web Speech ja-JP 1.0x/0.75x gõ chữ' },
					{ step: 5, key: 'kanji_copybook', icon: PenTool, sub: 'Chép 3 ô Kanji mù Genkouyoushi nhúng trực tiếp' },
					{ step: 6, key: 'ai_roleplay', icon: Bot, sub: 'S ≥ 30 ngày · Đặt câu & Hội thoại với Duro AI Sensei Mode 4' }
				] as ladder (ladder.step)}
					{@const meta = MODALITY_LADDER_META[ladder.key as keyof typeof MODALITY_LADDER_META]}
					{@const IconComp = ladder.icon}
					<button
						type="button"
						disabled={dailyPlan.totalItems === 0}
						onclick={() => start15MinSession(ladder.step as 1 | 2 | 3 | 4 | 5 | 6)}
						class="flex flex-col items-start justify-between rounded-2xl border border-border-default bg-bg-canvas p-4 text-left transition hover:border-brand-yellow hover:bg-bg-yellow-tint disabled:opacity-50"
					>
						<div>
							<div class="flex items-center gap-2">
								<span
									class="flex h-8 w-8 items-center justify-center rounded-xl bg-bg-yellow-soft text-text-on-yellow"
								>
									<IconComp class="h-4 w-4" />
								</span>
								<span class="text-xs font-bold text-text-primary">{meta.badgeVi}</span>
							</div>
							<p class="mt-2 text-xs text-text-secondary">{ladder.sub}</p>
						</div>
						<span class="mt-3 text-xs font-bold text-text-primary underline decoration-brand-yellow decoration-2 underline-offset-4">
							Luyện bậc này →
						</span>
					</button>
				{/each}
			</div>
		</section>

		<div class="grid gap-4 lg:grid-cols-2">
			<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card">
				<div class="flex items-center justify-between">
					<div class="flex items-center gap-2">
						<Ghost class="h-5 w-5 text-text-primary" />
						<h3 class="text-base font-bold text-text-primary">
							Bóng ma Lỗi sai Song song ({snap.activeGhosts.length}/{MAX_ACTIVE_GHOSTS})
						</h3>
					</div>
					<span class="rounded-full bg-bg-subtle px-2.5 py-0.5 text-xs font-semibold text-text-secondary">
						Đã diệt: {snap.slainGhostCount} · Hàng chờ: {snap.queuedGhostCount}
					</span>
				</div>
				<p class="mt-1 text-xs text-text-secondary">
					Nhắc lại tăng tốc (+4h → +24h → +48h) cho đúng ngữ cảnh câu làm sai mà không phá hỏng
					Stability dài hạn. Trần tối đa 15 Ghost chống ngập lụt.
				</p>

				<div class="mt-3 space-y-2">
					{#if snap.activeGhosts.length === 0}
						<div class="rounded-xl bg-bg-canvas p-3 text-xs text-text-muted">
							Không có Bóng ma lỗi sai nào đang ám — trí nhớ ngữ cảnh rất vững!
						</div>
					{:else}
						{#each snap.activeGhosts.slice(0, 4) as g (g.id)}
							<div class="flex items-center justify-between gap-2 rounded-xl border border-border-default bg-bg-canvas p-3">
								<div class="min-w-0">
									<div class="flex items-center gap-2">
										<span class="font-jp text-sm font-bold text-text-primary">{g.headword}</span>
										<span class="rounded-md bg-bg-yellow-soft px-2 py-0.5 text-[11px] font-bold text-text-on-yellow">
											Cấp {g.ghostStage} · Chuỗi {g.consecutiveCorrect}/3
										</span>
									</div>
									<p class="mt-0.5 truncate text-xs text-text-secondary">{g.promptContext}</p>
								</div>
								<button
									type="button"
									onclick={() => start15MinSession()}
									class="shrink-0 rounded-lg bg-brand-yellow px-3 py-1.5 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
								>
									Diệt ngay
								</button>
							</div>
						{/each}
					{/if}
				</div>
			</section>

			<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card">
				<div class="flex items-center justify-between">
					<div class="flex items-center gap-2">
						<HeartPulse class="h-5 w-5 text-warning-fg" />
						<h3 class="text-base font-bold text-text-primary">
							Phòng Đặc trị Từ hay quên ({leechCount} mục Leech ≥ 3 lần sai)
						</h3>
					</div>
					<a
						href={resolve('/study/leech-clinic')}
						class="text-xs font-bold text-text-primary underline decoration-brand-yellow decoration-2 underline-offset-4"
					>
						Vào Phòng Đặc trị →
					</a>
				</div>
				<p class="mt-1 text-xs text-text-secondary">
					Thay vì treo bỏ rơi thẻ khó như Anki, Duro trị tận gốc bằng khóa 3 phút: Soi cặp sinh đôi
					→ Neo câu chuyện Hán Việt / AI → Drill tương phản.
				</p>

				<div class="mt-3 space-y-2">
					{#each snap.errors.filter((e) => e.isLeech).slice(0, 3) as err (err.id)}
						<a
							href={resolve('/study/leech-clinic')}
							class="flex items-center justify-between gap-2 rounded-xl border border-warning-fg/25 bg-warning-bg/50 p-3 transition hover:bg-warning-bg"
						>
							<div class="min-w-0">
								<div class="flex items-center gap-2">
									<span class="font-jp text-sm font-bold text-text-primary">{err.headword}</span>
									<span class="text-xs font-semibold text-warning-fg">
										Sai {err.occurrenceCount} lần
									</span>
								</div>
								<p class="mt-0.5 truncate text-xs text-text-secondary">
									{err.sampleMistakeSnapshot}
								</p>
							</div>
							<span class="shrink-0 rounded-lg bg-brand-yellow px-3 py-1.5 text-xs font-bold text-text-on-yellow">
								Trị 3 phút
							</span>
						</a>
					{/each}
				</div>
			</section>
		</div>
	{/if}

	<VacationBacklogModal
		open={showFreezeModal}
		settings={snap.settings}
		overdueCount={dailyPlan.overdueBacklogCount}
		onClose={() => (showFreezeModal = false)}
	/>
</div>
