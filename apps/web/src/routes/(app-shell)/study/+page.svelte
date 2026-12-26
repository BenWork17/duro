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
		Award,
		BookOpen,
		Bot,
		CalendarOff,
		CheckCircle2,
		ChevronDown,
		ChevronUp,
		Flame,
		Ghost,
		HeartPulse,
		Layers,
		LifeBuoy,
		Lock,
		Network,
		PenTool,
		Play,
		SlidersHorizontal,
		Snowflake,
		Sparkles,
		Sprout,
		Volume2
	} from '@lucide/svelte';

	const workspace = useStudyWorkspaceLive();

	let isPlayingSession = $state(false);
	let forcedStep = $state<1 | 2 | 3 | 4 | 5 | 6 | undefined>(undefined);
	let showFreezeModal = $state(false);
	let isTogglingFreeze = $state(false);
	let simpleAdvancedOpen = $state(false);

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

	const simpleMasteryLabels: Record<MasteryVisualState, string> = {
		fading_due: 'Cần ôn ngay',
		learning: 'Mới học',
		memorizing: 'Đang nhớ',
		mastered: 'Đã thuộc',
		unseen: 'Chưa học'
	};

	const masteryVisualSpec: Record<
		MasteryVisualState,
		{
			icon: typeof Flame;
			filledBars: 0 | 1 | 2 | 3 | 4;
			badgeLabel: string;
			badgeClass: string;
			labelClass: string;
			activeBarClass: string;
			emptyBarClass: string;
		}
	> = {
		unseen: {
			icon: BookOpen,
			filledBars: 0,
			badgeLabel: '0/4',
			badgeClass: 'border border-border-default bg-bg-subtle text-text-secondary',
			labelClass: 'text-text-secondary',
			activeBarClass: 'bg-brand-yellow',
			emptyBarClass: 'bg-border-default'
		},
		learning: {
			icon: Sprout,
			filledBars: 1,
			badgeLabel: '1/4',
			badgeClass: 'border border-[#E5D3A3] bg-[#FAF5E6] text-text-primary',
			labelClass: 'text-text-primary',
			activeBarClass: 'bg-brand-yellow',
			emptyBarClass: 'bg-border-default'
		},
		memorizing: {
			icon: Sparkles,
			filledBars: 2,
			badgeLabel: '2/4',
			badgeClass: 'border border-[#F2CF6B] bg-bg-yellow-soft text-text-on-yellow',
			labelClass: 'text-text-primary',
			activeBarClass: 'bg-brand-yellow',
			emptyBarClass: 'bg-[#E5D3A3]'
		},
		fading_due: {
			icon: Flame,
			filledBars: 3,
			badgeLabel: 'Ưu tiên',
			badgeClass: 'bg-[#FDE68A] text-brand-yellow-text',
			labelClass: 'text-brand-yellow-text',
			activeBarClass: 'bg-[#D97706]',
			emptyBarClass: 'bg-[#F2CF6B]'
		},
		mastered: {
			icon: Award,
			filledBars: 4,
			badgeLabel: '4/4',
			badgeClass: 'bg-brand-yellow text-text-on-yellow',
			labelClass: 'text-text-primary',
			activeBarClass: 'bg-[#C28800]',
			emptyBarClass: 'bg-[#F2CF6B]'
		}
	};
</script>

<svelte:head>
	<title>Ôn tập Thông minh · 15 Phút Chống Quên — Duro</title>
</svelte:head>

{#snippet renderAdvancedStudyPanels()}
	<div class="space-y-5">
		{#if !uiPrefs.isFullMode}
			<!-- Retention Preset & Knowledge Graph shortcut inside Simple Mode's Advanced Accordion -->
			<div
				class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-default bg-bg-canvas p-4"
			>
				<div class="flex flex-wrap items-center gap-2 text-xs">
					<span class="font-bold text-text-primary">Nhịp độ nhớ mục tiêu (FSRS v5):</span>
					<div class="flex flex-wrap items-center gap-1 rounded-xl border border-border-default bg-bg-surface p-1">
						{#each [{ val: 0.85, label: '85% Thong thả' }, { val: 0.9, label: '90% Chuẩn' }, { val: 0.93, label: '93% Thi JLPT' }] as preset (preset.val)}
							<button
								type="button"
								onclick={() => handleRetentionPreset(preset.val as 0.85 | 0.9 | 0.93)}
								class="rounded-lg px-2.5 py-1 font-bold transition {Math.abs(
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

				<a
					href={resolve('/study/knowledge-graph')}
					class="inline-flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-surface px-3 py-1.5 text-xs font-bold text-text-primary transition hover:border-brand-yellow hover:bg-bg-yellow-tint"
				>
					<Network class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					<span>Bản đồ Thanh phù &amp; 12 trục Ngữ pháp →</span>
				</a>
			</div>
		{/if}

		<!-- 6-Step Multi-Modal Recall Ladder -->
		<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<div>
					<h3 class="text-base font-bold text-text-primary sm:text-lg">
						{uiPrefs.isFullMode
							? 'Thang 6 Bậc Truy xuất Đa Giác Quan (Adaptive Active Recall Ladder)'
							: 'Chọn cách luyện tập riêng (6 chế độ từ dễ đến khó)'}
					</h3>
					<p class="text-xs text-text-secondary">
						{#if uiPrefs.isFullMode}
							Mỗi thẻ tự động thăng bậc theo Độ bền trí nhớ S — hoặc bấm chọn 1 bậc bên dưới để luyện
							tập trung kỹ năng bạn muốn:
						{:else}
							Hệ thống tự tăng độ khó khi bạn nhớ vững hơn — hoặc bạn có thể chọn sẵn 1 kiểu luyện bên dưới:
						{/if}
					</p>
				</div>
				{#if uiPrefs.isFullMode}
					<span class="inline-flex items-center gap-1.5 rounded-full bg-bg-yellow-tint px-3 py-1 text-xs font-bold text-text-on-yellow">
						<Lock class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						Khóa nút Easy nếu &gt; 12s hoặc mở gợi ý
					</span>
				{/if}
			</div>

			<div class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
				{#each [
					{
						step: 1,
						key: 'mcq_smart',
						icon: Layers,
						subFull: 'S < 1 ngày · Nhiễu từ cùng Thanh phù & Ngữ pháp',
						subSimple: 'Chọn đáp án đúng trong 4 lựa chọn dễ nhầm'
					},
					{
						step: 2,
						key: 'flashcard_jp_vi',
						icon: Sparkles,
						subFull: '1 ≤ S < 3 ngày · Xoay 2 chiều Nhật⇄Việt tùy biến mặt thẻ',
						subSimple: 'Lật thẻ ghi nhớ 2 chiều Nhật ⇄ Việt'
					},
					{
						step: 3,
						key: 'cloze_context',
						icon: Flame,
						subFull: '3 ≤ S < 14 ngày · Đục lỗ câu thực tế, tự đổi Romaji→Kana',
						subSimple: 'Điền từ còn thiếu vào câu ví dụ thực tế'
					},
					{
						step: 4,
						key: 'audio_dictation',
						icon: Volume2,
						subFull: '14 ≤ S < 30 ngày · Nghe Web Speech ja-JP 1.0x/0.75x gõ chữ',
						subSimple: 'Nghe phát âm tiếng Nhật rồi gõ lại từ'
					},
					{
						step: 5,
						key: 'kanji_copybook',
						icon: PenTool,
						subFull: 'Chép 3 ô Kanji mù Genkouyoushi nhúng trực tiếp',
						subSimple: 'Tự viết lại chữ Hán theo trí nhớ'
					},
					{
						step: 6,
						key: 'ai_roleplay',
						icon: Bot,
						subFull: 'S ≥ 30 ngày · Đặt câu & Hội thoại với Duro AI Sensei Mode 4',
						subSimple: 'Dùng từ đã học để hội thoại cùng Gia sư AI'
					}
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
									<IconComp class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
								</span>
								<span class="text-xs font-bold text-text-primary">{meta.badgeVi}</span>
							</div>
							<p class="mt-2 text-xs text-text-secondary">
								{uiPrefs.isFullMode ? ladder.subFull : ladder.subSimple}
							</p>
						</div>
						<span class="mt-3 text-xs font-bold text-text-primary underline decoration-brand-yellow decoration-2 underline-offset-4">
							Luyện bậc này →
						</span>
					</button>
				{/each}
			</div>
		</section>

		<!-- Ghost Reviews & Leech Clinic -->
		<div class="grid min-w-0 gap-4 lg:grid-cols-2">
			<section class="min-w-0 rounded-2xl border border-border-default bg-bg-surface p-4 shadow-card sm:p-5">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="flex min-w-0 items-center gap-2">
						<Ghost class="h-5 w-5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						<h3
							class="text-base font-bold text-text-primary"
							title="Bóng ma lỗi sai (Ghost Reviews): nhắc lại tăng tốc +4h -> +24h -> +48h"
						>
							{uiPrefs.isFullMode
								? `Bóng ma Lỗi sai Song song (${snap.activeGhosts.length}/${MAX_ACTIVE_GHOSTS})`
								: `Ôn lại lỗi sai gần đây (${snap.activeGhosts.length}/${MAX_ACTIVE_GHOSTS})`}
						</h3>
					</div>
					<span class="shrink-0 rounded-full bg-bg-subtle px-2.5 py-0.5 text-xs font-semibold text-text-secondary">
						Đã sửa: {snap.slainGhostCount} · Hàng chờ: {snap.queuedGhostCount}
					</span>
				</div>
				<p class="mt-1 text-xs text-text-secondary">
					{#if uiPrefs.isFullMode}
						Nhắc lại tăng tốc (+4h → +24h → +48h) cho đúng ngữ cảnh câu làm sai mà không phá hỏng
						Stability dài hạn. Trần tối đa 15 Ghost chống ngập lụt.
					{:else}
						Tự động nhắc lại các câu bạn vừa làm sai sau vài giờ để sửa lỗi ngay, tối đa 15 mục để không bị quá tải.
					{/if}
				</p>

				<div class="mt-3 space-y-2">
					{#if snap.activeGhosts.length === 0}
						<div class="rounded-xl bg-bg-canvas p-3 text-xs text-text-muted">
							Không có lỗi sai ngắn hạn nào cần ôn lại — trí nhớ ngữ cảnh rất vững!
						</div>
					{:else}
						{#each snap.activeGhosts.slice(0, 4) as g (g.id)}
							<div class="flex items-center justify-between gap-2 rounded-xl border border-border-default bg-bg-canvas p-3">
								<div class="min-w-0 flex-1">
									<div class="flex flex-wrap items-center gap-1.5">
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
									{uiPrefs.isFullMode ? 'Diệt ngay' : 'Ôn lại'}
								</button>
							</div>
						{/each}
					{/if}
				</div>
			</section>

			<section class="min-w-0 rounded-2xl border border-border-default bg-bg-surface p-4 shadow-card sm:p-5">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="flex min-w-0 items-center gap-2">
						<HeartPulse class="h-5 w-5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						<h3
							class="text-base font-bold text-text-primary"
							title="Phòng Đặc trị Leech Clinic cho các từ sai >= 3 lần"
						>
							{uiPrefs.isFullMode
								? `Phòng Đặc trị Từ hay quên (${leechCount} mục Leech ≥ 3 lần sai)`
								: `Từ hay nhầm cần luyện kỹ (${leechCount} mục)`}
						</h3>
					</div>
					<a
						href={resolve('/study/leech-clinic')}
						class="shrink-0 text-xs font-bold text-text-primary underline decoration-brand-yellow decoration-2 underline-offset-4"
					>
						Luyện riêng 3 phút →
					</a>
				</div>
				<p class="mt-1 text-xs text-text-secondary">
					{#if uiPrefs.isFullMode}
						Thay vì treo bỏ rơi thẻ khó như Anki, Duro trị tận gốc bằng khóa 3 phút: Soi cặp sinh đôi
						→ Neo câu chuyện Hán Việt / AI → Drill tương phản.
					{:else}
						Gom riêng những từ bạn hay nhầm từ 3 lần trở lên để so sánh cặp dễ lẫn và luyện tập trung trong 3 phút.
					{/if}
				</p>

				<div class="mt-3 space-y-2">
					{#each snap.errors.filter((e) => e.isLeech).slice(0, 3) as err (err.id)}
						<a
							href={resolve('/study/leech-clinic')}
							class="flex items-center justify-between gap-2 rounded-xl border border-border-strong bg-bg-canvas p-3 transition hover:border-brand-yellow hover:bg-bg-yellow-tint"
						>
							<div class="min-w-0 flex-1">
								<div class="flex flex-wrap items-center gap-1.5">
									<span class="font-jp text-sm font-bold text-text-primary">{err.headword}</span>
									<span class="rounded-md bg-bg-yellow-soft px-2 py-0.5 text-xs font-semibold text-brand-yellow-text">
										Sai {err.occurrenceCount} lần
									</span>
								</div>
								<p class="mt-0.5 truncate text-xs text-text-secondary">
									{err.sampleMistakeSnapshot}
								</p>
							</div>
							<span class="shrink-0 rounded-lg bg-brand-yellow px-3 py-1.5 text-xs font-bold text-text-on-yellow">
								Luyện 3 phút
							</span>
						</a>
					{/each}
				</div>
			</section>
		</div>
	</div>
{/snippet}

<div class="mx-auto max-w-5xl space-y-5 pb-10">
	<StudySubNav
		dueCount={snap.dueCardCount}
		ghostCount={snap.activeGhosts.length}
		leechCount={snap.activeLeechCount}
		foldersCount={snap.folders.length}
		overdueCount={dailyPlan.overdueBacklogCount}
		isFrozen={snap.settings.vacationFreeze.isActive}
		onOpenFreezeTriage={() => (showFreezeModal = true)}
	/>

	{#if isPlayingSession && dailyPlan.items.length > 0}
		<MultiModalStudyPlayer
			items={dailyPlan.items}
			settings={snap.settings}
			sessionTitleVi={forcedStep
				? `Luyện chuyên sâu Bậc ${forcedStep} trên Hàng đợi Hôm nay`
				: uiPrefs.isFullMode
					? 'Chu trình 15 Phút Chống Quên (70% Due · 20% Ghost/Leech · 10% Mới)'
					: 'Phiên 15 Phút Chống Quên Hôm Nay'}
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
						<CalendarOff class="mt-0.5 h-6 w-6 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						<div>
							<h2 class="inline-flex items-center gap-2 text-base font-bold text-text-on-yellow">
								<Snowflake class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
								<span>Đang bật Đóng băng Kỳ nghỉ ({snap.settings.vacationFreeze.plannedDays} ngày)</span>
							</h2>
							<p class="mt-1 text-xs text-text-primary sm:text-sm">
								Chuỗi
								<strong class="inline-flex items-center gap-1 align-baseline">
									<Flame class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
									<span>{snap.settings.streakDays} ngày Streak</span>
								</strong>
								đang được bảo toàn. Khi bạn bấm mở lại, toàn bộ lịch ôn sẽ tịnh tiến êm ái không gây dồn bài!
							</p>
						</div>
					</div>
					<button
						type="button"
						disabled={isTogglingFreeze}
						onclick={handleUnfreezeBanner}
						class="rounded-xl bg-brand-yellow px-4 py-2.5 text-xs font-bold text-text-on-yellow shadow-xs hover:bg-brand-yellow-hover disabled:cursor-not-allowed disabled:opacity-50"
					>
						Kết thúc kỳ nghỉ &amp; Học ngay
					</button>
				</div>
			</section>
		{/if}

		{#if dailyPlan.overdueBacklogCount >= 10 && !snap.settings.vacationFreeze.isActive}
			<section class="rounded-2xl border border-brand-yellow bg-bg-yellow-tint p-4 text-text-primary">
				<div class="flex flex-wrap items-center justify-between gap-3">
					<div class="flex items-center gap-2.5">
						<LifeBuoy class="h-5 w-5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						<p class="text-xs font-semibold sm:text-sm">
							Bạn có <strong>{dailyPlan.overdueBacklogCount} mục đang chờ ôn</strong>. Đừng lo —
							chế độ giảm tải 7 ngày sẽ chia nhỏ bài tồn đọng để bạn không bị ngợp!
						</p>
					</div>
					<button
						type="button"
						onclick={() => (showFreezeModal = true)}
						class="rounded-xl bg-brand-yellow px-3.5 py-2 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
					>
						Mở chế độ giảm tải 7 ngày
					</button>
				</div>
			</section>
		{/if}

		<!-- Primary Study Session Card -->
		<section
			class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card sm:p-6"
		>
			<div class="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
				<div class="space-y-3">
					<div class="flex flex-wrap items-center gap-2">
						<span
							title="Tự động phân bổ 70% thẻ sắp quên · 20% lỗi sai Ghost/Leech · 10% từ mới theo thuật toán FSRS v5"
							class="inline-flex items-center gap-1.5 rounded-full bg-bg-yellow-soft px-3 py-1 text-xs font-bold text-text-on-yellow"
						>
							<Flame class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							{uiPrefs.isFullMode
								? 'Khẩu phần Vàng 70 / 20 / 10 · Giảm 30% lượt ôn thừa nhờ FSRS v5'
								: 'Lịch ôn thông minh hôm nay'}
						</span>
						<span class="inline-flex items-center gap-1.5 rounded-full border border-border-default bg-bg-subtle px-2.5 py-1 text-xs font-semibold text-text-secondary">
							<Flame class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							Streak {snap.settings.streakDays} ngày
						</span>
					</div>

					<h2 class="text-2xl font-bold tracking-tight text-text-primary">
						15 Phút Chống Quên Hôm Nay
						{#if dailyPlan.totalItems > 0}
							<span class="text-text-secondary">· {dailyPlan.totalItems} mục (~{dailyPlan.estimatedMinutes} phút)</span>
						{/if}
					</h2>

					<p class="max-w-2xl text-sm text-text-secondary">
						{#if uiPrefs.isFullMode}
							Tự động phối trộn thẻ sắp rơi khỏi ngưỡng nhớ 90%, xen kẽ tiêu diệt Bóng ma lỗi sai từ
							JLPT/SRS và nối thêm từ mới cùng họ Thanh phù Hán Việt.
						{:else}
							Hệ thống tự gom sẵn những từ bạn sắp quên và các lỗi hay nhầm gần đây để bạn ôn gọn trong một phiên ngắn.
						{/if}
					</p>

					<div class="flex flex-wrap gap-2 pt-1">
						<span
							title="70% thời lượng ưu tiên từ sắp quên (FSRS Due)"
							class="inline-flex items-center gap-1.5 rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3 py-1.5 text-xs font-bold text-text-on-yellow"
						>
							<Flame class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							{uiPrefs.isFullMode
								? `${dailyPlan.quotaBreakdown.dueCount} Sắp quên (70%)`
								: `${dailyPlan.quotaBreakdown.dueCount} Từ sắp quên`}
						</span>
						<span
							title="20% thời lượng nhắc lại lỗi sai gần đây (Ghost) & từ hay nhầm (Leech)"
							class="inline-flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-yellow-tint px-3 py-1.5 text-xs font-bold text-text-on-yellow"
						>
							<Ghost class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							{uiPrefs.isFullMode
								? `${dailyPlan.quotaBreakdown.ghostLeechCount} Ghost & Leech (20%)`
								: `${dailyPlan.quotaBreakdown.ghostLeechCount} Lỗi hay nhầm`}
						</span>
						<span
							title="10% thời lượng bổ sung từ mới liên kết cùng chủ đề / họ chữ"
							class="inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-subtle px-3 py-1.5 text-xs font-bold text-text-primary"
						>
							<Sprout class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							{uiPrefs.isFullMode
								? `${dailyPlan.quotaBreakdown.newGraphCount} Từ mới cùng họ chữ (10%)`
								: `${dailyPlan.quotaBreakdown.newGraphCount} Từ mới`}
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
							<Play class="h-5 w-5 fill-current text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
							Bắt đầu Ôn ngay · {dailyPlan.totalItems} mục
						</button>
					{:else if !snap.settings.vacationFreeze.isActive}
						<div class="flex items-center gap-2 rounded-2xl border border-brand-yellow bg-bg-yellow-tint px-5 py-3 text-sm font-bold text-text-on-yellow">
							<CheckCircle2 class="h-5 w-5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							Hàng đợi hôm nay đã hoàn tất 100%!
						</div>
					{/if}

					{#if uiPrefs.isFullMode}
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
					{/if}
				</div>
			</div>
		</section>

		<!-- 5-Tier Warm Monochromatic Mastery Overview -->
		<section class="grid grid-cols-2 gap-3 sm:grid-cols-5">
			{#each masteryKeys as key (key)}
				{@const meta = MASTERY_STATE_META[key]}
				{@const spec = masteryVisualSpec[key]}
				{@const StateIcon = spec.icon}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
				<a
					href="{resolve('/study/knowledge-graph')}?state={key}"
					title="{meta.labelVi} · {meta.shortVi}"
					class="flex flex-col justify-between rounded-2xl border p-3.5 transition hover:shadow-xs {meta.cssClass}"
				>
					<div class="flex items-start justify-between gap-1.5">
						<div class="inline-flex items-center gap-1.5 text-xs font-bold {spec.labelClass}">
							<StateIcon class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
							<span>{uiPrefs.isFullMode ? meta.labelVi : simpleMasteryLabels[key]}</span>
						</div>
						<span class="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold {spec.badgeClass}">
							{spec.badgeLabel}
						</span>
					</div>

					<div class="mt-2">
						<div class="text-2xl font-bold text-text-primary">{snap.masteryCounts[key]}</div>
						<div class="mt-0.5 text-[11px] font-medium text-text-secondary">thẻ trong kho</div>
					</div>

					<div class="mt-2.5 grid grid-cols-4 gap-1" aria-hidden="true">
						{#each [1, 2, 3, 4] as seg (seg)}
							<span
								class="h-1 rounded-full {seg <= spec.filledBars
									? spec.activeBarClass
									: spec.emptyBarClass}"
							></span>
						{/each}
					</div>
				</a>
			{/each}
		</section>

		<!-- Progressive Disclosure: Collapsed Accordion in Simple Mode, Open Panels in Full Mode -->
		{#if uiPrefs.isFullMode}
			{@render renderAdvancedStudyPanels()}
		{:else}
			<section
				data-testid="study-advanced-accordion"
				class="rounded-2xl border border-border-default bg-bg-surface shadow-card"
			>
				<button
					type="button"
					data-testid="study-advanced-toggle"
					aria-expanded={simpleAdvancedOpen}
					aria-controls="study-advanced-panel-body"
					onclick={() => (simpleAdvancedOpen = !simpleAdvancedOpen)}
					class="flex w-full flex-wrap items-center justify-between gap-3 rounded-2xl p-4 text-left transition hover:bg-bg-subtle/60 sm:px-5"
				>
					<div class="flex min-w-0 items-center gap-3">
						<span
							class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-bg-yellow-soft text-text-on-yellow"
						>
							<SlidersHorizontal class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						</span>
						<div class="min-w-0">
							<p class="text-sm font-bold text-text-primary">
								Tùy chọn luyện tập nâng cao
							</p>
							<p class="text-xs text-text-secondary">
								6 chế độ ôn riêng · Chỉnh nhịp độ nhớ FSRS · Ôn lỗi sai ({snap.activeGhosts.length}) &amp; Từ hay nhầm ({leechCount})
							</p>
						</div>
					</div>

					<span
						class="inline-flex shrink-0 items-center gap-1 rounded-xl border border-border-strong bg-bg-canvas px-3 py-1.5 text-xs font-bold text-text-primary"
					>
						<span>{simpleAdvancedOpen ? 'Thu gọn' : 'Mở rộng'}</span>
						{#if simpleAdvancedOpen}
							<ChevronUp class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						{:else}
							<ChevronDown class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						{/if}
					</span>
				</button>

				{#if simpleAdvancedOpen}
					<div
						id="study-advanced-panel-body"
						class="space-y-4 border-t border-border-default p-4 sm:p-5"
					>
						{@render renderAdvancedStudyPanels()}

						<div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-default bg-bg-subtle px-4 py-3">
							<p class="text-xs text-text-secondary">
								Thường xuyên dùng các bảng điều khiển chi tiết này?
							</p>
							<button
								type="button"
								onclick={() => uiPrefs.setWorkspaceMode('full')}
								class="rounded-xl bg-brand-yellow px-3.5 py-1.5 text-xs font-bold text-text-on-yellow transition hover:bg-brand-yellow-hover"
							>
								Bật chế độ Đầy đủ mặc định
							</button>
						</div>
					</div>
				{/if}
			</section>
		{/if}
	{/if}

	<VacationBacklogModal
		open={showFreezeModal}
		settings={snap.settings}
		overdueCount={dailyPlan.overdueBacklogCount}
		onClose={() => (showFreezeModal = false)}
	/>
</div>
