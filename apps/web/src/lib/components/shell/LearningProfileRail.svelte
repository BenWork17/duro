<script lang="ts">
	import {
		BrainCircuit,
		CheckCircle2,
		Cloud,
		Flame,
		Ghost,
		HardDrive,
		PenTool,
		RefreshCw,
		Settings,
		SlidersHorizontal,
		Sparkles,
		Stethoscope
	} from '@lucide/svelte';
	import { browser } from '$app/environment';
	import { resolve } from '$app/paths';
	import { authStore } from '$runes/auth-sync.svelte';
	import { useDashboardLearningStats } from '$runes/dexie-live.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';

	const statsResource = useDashboardLearningStats();

	const stats = $derived(statsResource.current);
	const targetLevel = $derived(
		authStore.user?.targetJlptLevel || uiPrefs.targetJlpt || stats.targetJlpt || 'N3'
	);
	const progressPct = $derived(Math.min(100, Math.max(0, Math.round(stats.jlptProgressPct || 0))));

	// SVG concentric ring geometry (r = 40 -> circumference = 251.33)
	const RADIUS = 40;
	const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
	const dashOffset = $derived(CIRCUMFERENCE * (1 - progressPct / 100));

	const greetingVi = $derived.by(() => {
		if (!browser) return 'Xin chào';
		const hour = new Date().getHours();
		if (hour < 12) return 'Chào buổi sáng';
		if (hour < 18) return 'Chào buổi chiều';
		return 'Chào buổi tối';
	});

	const profileInitials = $derived.by(() => {
		if (authStore.status !== 'authenticated' || !authStore.user) return '学';
		const raw = (authStore.user.displayName || authStore.user.email || 'D').trim();
		const parts = raw.split(/\s+/).filter(Boolean);
		if (parts.length >= 2) {
			return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
		}
		return raw.slice(0, 2).toUpperCase();
	});

	const syncLabelVi = $derived.by(() => {
		switch (authStore.visualSyncState) {
			case 'syncing':
				return 'Đang đồng bộ...';
			case 'synced_cloud':
				return 'Đã đồng bộ Cloud';
			case 'local_account':
				return 'Kho cục bộ trình duyệt';
			case 'sync_error':
				return 'Chờ đồng bộ lại';
			default:
				return 'Khách · Lưu cục bộ';
		}
	});

	const maxBarValue = $derived.by(() => {
		let max = 20;
		for (const b of stats.weeklyBars ?? []) {
			if (b.target > max) max = b.target;
			if (b.completed > max) max = b.completed;
		}
		return max;
	});

	const totalQueueToday = $derived(
		(stats.dueCount ?? 0) + (stats.ghostCount ?? 0) + (stats.blindKanjiDueCount ?? 0)
	);

	const combinedMistakeCount = $derived((stats.ghostCount ?? 0) + (stats.leechCount ?? 0));
</script>

<div class="space-y-5 p-4">
	<!-- Section 1: Concentric JLPT Progress Avatar + Greeting + Status + Streak -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]">
		<div class="flex items-center justify-between">
			<span class="text-xs font-extrabold tracking-wide text-text-secondary uppercase">
				Hồ sơ học tập
			</span>
			<span
				class="inline-flex items-center gap-1 rounded-full border border-brand-yellow bg-bg-yellow-soft px-2.5 py-0.5 text-xs font-extrabold text-text-on-yellow"
			>
				<Flame class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				{stats.streakDays} ngày
			</span>
		</div>

		<div class="mt-3 flex flex-col items-center text-center">
			<div class="relative flex h-24 w-24 items-center justify-center">
				<svg viewBox="0 0 96 96" class="h-full w-full -rotate-90" aria-hidden="true">
					<circle
						cx="48"
						cy="48"
						r={RADIUS}
						fill="none"
						stroke="#FAF6EA"
						stroke-width="6.5"
					/>
					<circle
						cx="48"
						cy="48"
						r={RADIUS}
						fill="none"
						stroke="#F5B800"
						stroke-width="6.5"
						stroke-linecap="round"
						stroke-dasharray={CIRCUMFERENCE}
						stroke-dashoffset={dashOffset}
						class="transition-all duration-500"
					/>
				</svg>

				<div
					class="absolute inset-3 flex flex-col items-center justify-center rounded-full border border-border-default bg-bg-yellow-tint font-jp text-lg font-extrabold text-text-on-yellow"
				>
					<span>{profileInitials}</span>
				</div>

				<span
					class="absolute -bottom-1 rounded-full border border-brand-yellow bg-brand-yellow px-2 py-0.5 text-[10px] font-extrabold text-text-on-yellow shadow-xs"
				>
					{targetLevel} · {progressPct}%
				</span>
			</div>

			<h3
				data-testid="profile-rail-greeting"
				class="mt-3 inline-flex items-center justify-center gap-1.5 text-sm font-bold text-text-primary"
			>
				<span>
					{greetingVi}, {authStore.status === 'authenticated' && authStore.user
						? authStore.user.displayName
						: 'Học viên Duro'}!
				</span>
				<Sparkles class="h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
			</h3>
			<p
				class="mt-0.5 text-xs text-text-secondary"
				title="Tính theo thuật toán lặp lại ngắt quãng FSRS v5"
			>
				{#if uiPrefs.isFullMode}
					Độ bền trí nhớ FSRS đạt <strong>{stats.retentionPct}%</strong>
				{:else}
					Tỉ lệ nhớ bài đạt <strong>{stats.retentionPct}%</strong>
				{/if}
			</p>

			<!-- Subtle Role & Sync Status Chips -->
			<div class="mt-2 flex flex-wrap items-center justify-center gap-1.5">
				{#if authStore.status === 'authenticated' && authStore.user}
					{#if authStore.isAdmin}
						<span
							data-testid="profile-rail-admin-badge"
							class="rounded-full border border-brand-yellow bg-brand-yellow px-2.5 py-0.5 text-[10px] font-extrabold text-text-on-yellow"
						>
							Quản trị viên Admin
						</span>
					{:else}
						<span
							data-testid="profile-rail-role-badge"
							class="rounded-full border border-border-strong bg-bg-subtle px-2.5 py-0.5 text-[10px] font-bold text-text-primary"
						>
							Học viên
						</span>
					{/if}
				{/if}

				<span
					class="inline-flex items-center gap-1 rounded-full border border-border-default bg-bg-canvas px-2 py-0.5 text-[10px] font-bold text-text-primary"
				>
					{#if authStore.visualSyncState === 'syncing'}
						<RefreshCw class="h-3 w-3 animate-spin text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					{:else if authStore.visualSyncState === 'synced_cloud'}
						<CheckCircle2 class="h-3 w-3 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					{:else if authStore.visualSyncState === 'local_account'}
						<HardDrive class="h-3 w-3 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					{:else}
						<Cloud class="h-3 w-3 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					{/if}
					<span>{syncLabelVi}</span>
				</span>
			</div>

			<!-- 3 Circular Quick Action Buttons (Full Mode only — removes clutter & duplication in Simple Mode) -->
			{#if uiPrefs.isFullMode}
				<div class="mt-3 flex items-center justify-center gap-2.5">
					<a
						href={resolve('/study')}
						class="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border-default bg-bg-subtle text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft"
						title="Vào phiên ôn FSRS ngay"
						aria-label="Vào phiên ôn FSRS ngay"
					>
						<BrainCircuit class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
					</a>
					<a
						href={resolve('/ai-sensei')}
						class="inline-flex h-9 w-9 items-center justify-center rounded-full border border-brand-yellow bg-bg-yellow-soft text-text-on-yellow transition-colors hover:bg-brand-yellow"
						title="Luyện hội thoại cùng Duro AI Sensei"
						aria-label="Luyện hội thoại cùng Duro AI Sensei"
					>
						<Sparkles class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
					</a>
					<a
						href={resolve('/settings')}
						class="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border-default bg-bg-subtle text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft"
						title="Cài đặt mục tiêu JLPT & FSRS"
						aria-label="Cài đặt mục tiêu JLPT"
					>
						<Settings class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
					</a>
				</div>
			{/if}
		</div>
	</section>

	<!-- Section 2: Two-Tone 7-Day Activity Bar Chart -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]">
		<div class="flex items-center justify-between">
			<h3 class="text-xs font-extrabold tracking-wide text-text-secondary uppercase">
				Hoạt động &amp; Độ nhớ 7 ngày
			</h3>
			<span class="text-[11px] font-semibold text-text-muted">Thực đạt / Mục tiêu</span>
		</div>

		<div class="mt-3 flex h-32 items-end justify-between gap-2 rounded-xl bg-bg-canvas px-3 pt-4 pb-2">
			{#each stats.weeklyBars as bar (bar.dayLabel)}
				{@const targetHeightPct = Math.max(18, Math.min(100, Math.round((bar.target / maxBarValue) * 100)))}
				{@const completedHeightPct = Math.min(
					100,
					Math.round((bar.completed / Math.max(bar.target, 1)) * 100)
				)}
				<div
					class="group relative flex h-full flex-1 flex-col items-center justify-end"
					title="{bar.dayLabel}: Đã ôn {bar.completed} / {bar.target} thẻ"
				>
					<span
						class="pointer-events-none absolute -top-6 z-10 hidden rounded-md bg-text-primary px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap text-bg-canvas group-hover:block"
					>
						{bar.completed}/{bar.target}
					</span>

					<div
						style="height: {targetHeightPct}%"
						class="relative flex w-full max-w-[22px] items-end overflow-hidden rounded-t-md border border-brand-yellow/35 bg-bg-yellow-soft"
					>
						<div
							style="height: {completedHeightPct}%"
							class="w-full rounded-t-sm bg-brand-yellow transition-all duration-300"
						></div>
					</div>
					<span class="mt-1.5 text-[10px] font-semibold text-text-secondary">{bar.dayLabel}</span>
				</div>
			{/each}
		</div>
	</section>

	<!-- Section 3: Actionable Today Queue -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]">
		<div class="flex items-center justify-between">
			<h3 class="text-xs font-extrabold tracking-wide text-text-secondary uppercase">
				Nhiệm vụ hôm nay ({totalQueueToday})
			</h3>
			<a href={resolve('/study')} class="text-[11px] font-bold text-brand-yellow-text hover:underline">
				Tất cả →
			</a>
		</div>

		{#if !uiPrefs.isFullMode}
			<!-- Simple Mode: 2 Clean Everyday Tasks -->
			<div class="mt-3 space-y-2.5">
				<div
					class="flex items-center justify-between gap-2 rounded-xl border border-border-default bg-bg-canvas px-3 py-2.5"
					title="Lịch ôn tự động theo thuật toán FSRS v5"
				>
					<div class="flex min-w-0 items-center gap-2.5">
						<span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-bg-yellow-soft text-text-on-yellow">
							<BrainCircuit class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						</span>
						<div class="min-w-0">
							<p class="truncate text-xs font-bold text-text-primary">
								{stats.dueCount} từ cần ôn
							</p>
							<p class="truncate text-[11px] text-text-muted">Ôn nhanh trước khi quên</p>
						</div>
					</div>
					<a
						href={resolve('/study')}
						class="shrink-0 rounded-full border border-brand-yellow bg-brand-yellow px-3 py-1 text-[11px] font-extrabold text-text-on-yellow transition-colors hover:bg-brand-yellow-hover"
					>
						Ôn ngay
					</a>
				</div>

				{#if combinedMistakeCount > 0}
					<div
						class="flex items-center justify-between gap-2 rounded-xl border border-border-default bg-bg-canvas px-3 py-2.5"
						title="Gồm lỗi sai ngắn hạn (Ghost) và mục hay nhầm >= 3 lần (Leech)"
					>
						<div class="flex min-w-0 items-center gap-2.5">
							<span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-brand-yellow/60 bg-bg-yellow-tint text-brand-yellow-text">
								<Stethoscope class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
							</span>
							<div class="min-w-0">
								<p class="truncate text-xs font-bold text-text-primary">
									{combinedMistakeCount} từ hay nhầm
								</p>
								<p class="truncate text-[11px] text-text-muted">Xem lại tránh sai lặp lại</p>
							</div>
						</div>
						<a
							href={resolve(stats.leechCount > 0 ? '/study/leech-clinic' : '/study')}
							class="shrink-0 rounded-full border border-brand-yellow bg-bg-yellow-soft px-3 py-1 text-[11px] font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow"
						>
							Luyện lại
						</a>
					</div>
				{:else}
					<div class="flex items-center justify-between gap-2 rounded-xl border border-border-default bg-bg-canvas px-3 py-2.5">
						<div class="flex min-w-0 items-center gap-2.5">
							<span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-bg-subtle text-text-primary">
								<PenTool class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
							</span>
							<div class="min-w-0">
								<p class="truncate text-xs font-bold text-text-primary">
									Tập viết chữ Kanji
								</p>
								<p class="truncate text-[11px] text-text-muted">Luyện nét chuẩn từng bước</p>
							</div>
						</div>
						<a
							href={resolve('/kanji-studio')}
							class="shrink-0 rounded-full border border-brand-yellow bg-bg-yellow-soft px-3 py-1 text-[11px] font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow"
						>
							Viết
						</a>
					</div>
				{/if}
			</div>

			<button
				type="button"
				onclick={() => uiPrefs.setWorkspaceMode('full')}
				class="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-border-default bg-bg-subtle px-3 py-2 text-[11px] font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow"
			>
				<SlidersHorizontal class="h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				<span>Mở chi tiết FSRS · Ghost · Leech</span>
			</button>
		{:else}
			<!-- Full Mode: Detailed 4-Row Academic Queue -->
			<div class="mt-3 space-y-2.5">
				<div class="flex items-center justify-between gap-2 rounded-xl border border-border-default bg-bg-canvas px-3 py-2.5">
					<div class="flex min-w-0 items-center gap-2.5">
						<span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-bg-yellow-soft text-text-on-yellow">
							<BrainCircuit class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						</span>
						<div class="min-w-0">
							<p class="truncate text-xs font-bold text-text-primary">
								{stats.dueCount} thẻ FSRS đến hạn
							</p>
							<p class="truncate text-[11px] text-text-muted">Ôn ngay trước ngưỡng quên</p>
						</div>
					</div>
					<a
						href={resolve('/study')}
						class="shrink-0 rounded-full border border-brand-yellow bg-brand-yellow px-3 py-1 text-[11px] font-extrabold text-text-on-yellow transition-colors hover:bg-brand-yellow-hover"
					>
						Ôn ngay
					</a>
				</div>

				<div class="flex items-center justify-between gap-2 rounded-xl border border-border-default bg-bg-canvas px-3 py-2.5">
					<div class="flex min-w-0 items-center gap-2.5">
						<span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-bg-subtle text-text-primary">
							<PenTool class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						</span>
						<div class="min-w-0">
							<p class="truncate text-xs font-bold text-text-primary">
								{stats.blindKanjiDueCount} chữ Kanji chép mù
							</p>
							<p class="truncate text-[11px] text-text-muted">Vở Genkouyoushi GĐ 3</p>
						</div>
					</div>
					<a
						href={resolve('/kanji-studio')}
						class="shrink-0 rounded-full border border-brand-yellow bg-bg-yellow-soft px-3 py-1 text-[11px] font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow"
					>
						Viết
					</a>
				</div>

				<div class="flex items-center justify-between gap-2 rounded-xl border border-border-default bg-bg-canvas px-3 py-2.5">
					<div class="flex min-w-0 items-center gap-2.5">
						<span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-brand-yellow/60 bg-bg-yellow-tint text-brand-yellow-text">
							<Ghost class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						</span>
						<div class="min-w-0">
							<p class="truncate text-xs font-bold text-text-primary">
								{stats.ghostCount} lỗi sai Ghost
							</p>
							<p class="truncate text-[11px] text-text-muted">Nhắc lại ngắn hạn +4h/+24h</p>
						</div>
					</div>
					<a
						href={resolve('/study')}
						class="shrink-0 rounded-full border border-brand-yellow bg-bg-yellow-soft px-3 py-1 text-[11px] font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow"
					>
						Sửa lỗi
					</a>
				</div>

				<div class="flex items-center justify-between gap-2 rounded-xl border border-border-default bg-bg-canvas px-3 py-2.5">
					<div class="flex min-w-0 items-center gap-2.5">
						<span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border-strong bg-bg-subtle text-brand-yellow-text">
							<Stethoscope class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						</span>
						<div class="min-w-0">
							<p class="truncate text-xs font-bold text-text-primary">
								{stats.leechCount} mục Phòng đặc trị
							</p>
							<p class="truncate text-[11px] text-text-muted">Hay nhầm &ge; 3 lần</p>
						</div>
					</div>
					<a
						href={resolve('/study/leech-clinic')}
						class="shrink-0 rounded-full border border-border-strong bg-bg-surface px-3 py-1 text-[11px] font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft"
					>
						Đặc trị
					</a>
				</div>
			</div>
		{/if}
	</section>
</div>
