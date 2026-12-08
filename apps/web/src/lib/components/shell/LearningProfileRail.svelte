<script lang="ts">
	import {
		BrainCircuit,
		Flame,
		Ghost,
		PenTool,
		Settings,
		Sparkles,
		Stethoscope
	} from '@lucide/svelte';
	import { browser } from '$app/environment';
	import { resolve } from '$app/paths';
	import { useDashboardLearningStats } from '$runes/dexie-live.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';

	const statsResource = useDashboardLearningStats();

	const stats = $derived(statsResource.current);
	const targetLevel = $derived(uiPrefs.targetJlpt || stats.targetJlpt || 'N3');
	const progressPct = $derived(Math.min(100, Math.max(0, Math.round(stats.jlptProgressPct || 68))));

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
</script>

<div class="space-y-5 p-4">
	<!-- Section 1: Figma Concentric JLPT Progress Avatar + Greeting + Streak -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]">
		<div class="flex items-center justify-between">
			<span class="text-xs font-extrabold tracking-wide text-text-secondary uppercase">
				Hồ sơ học tập
			</span>
			<span
				class="inline-flex items-center gap-1 rounded-full border border-brand-yellow bg-bg-yellow-soft px-2.5 py-0.5 text-xs font-extrabold text-text-on-yellow"
			>
				<Flame class="h-3.5 w-3.5" />
				{stats.streakDays} ngày
			</span>
		</div>

		<div class="mt-3 flex flex-col items-center text-center">
			<div class="relative flex h-24 w-24 items-center justify-center">
				<svg viewBox="0 0 96 96" class="h-full w-full -rotate-90">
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
					<span>学</span>
				</div>

				<span
					class="absolute -bottom-1 rounded-full border border-brand-yellow bg-brand-yellow px-2 py-0.5 text-[10px] font-extrabold text-text-on-yellow shadow-xs"
				>
					{targetLevel} · {progressPct}%
				</span>
			</div>

			<h3 class="mt-3 text-sm font-bold text-text-primary">
				{greetingVi}, Học viên Duro! 🔥
			</h3>
			<p class="mt-0.5 text-xs text-text-secondary">
				Độ bền trí nhớ FSRS đạt <strong>{stats.retentionPct}%</strong>
			</p>

			<!-- 3 Figma Circular Quick Action Buttons -->
			<div class="mt-3 flex items-center justify-center gap-2.5">
				<a
					href={resolve('/study')}
					class="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border-default bg-bg-subtle text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft"
					title="Vào phiên ôn FSRS ngay"
					aria-label="Vào phiên ôn FSRS ngay"
				>
					<BrainCircuit class="h-4 w-4" />
				</a>
				<a
					href={resolve('/ai-sensei')}
					class="inline-flex h-9 w-9 items-center justify-center rounded-full border border-brand-yellow bg-bg-yellow-soft text-text-on-yellow transition-colors hover:bg-brand-yellow"
					title="Luyện hội thoại cùng Duro AI Sensei"
					aria-label="Luyện hội thoại cùng Duro AI Sensei"
				>
					<Sparkles class="h-4 w-4" />
				</a>
				<a
					href={resolve('/settings')}
					class="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border-default bg-bg-subtle text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft"
					title="Cài đặt mục tiêu JLPT & FSRS"
					aria-label="Cài đặt mục tiêu JLPT"
				>
					<Settings class="h-4 w-4" />
				</a>
			</div>
		</div>
	</section>

	<!-- Section 2: Figma Two-Tone 7-Day Activity Bar Chart -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]">
		<div class="flex items-center justify-between">
			<h3 class="text-xs font-extrabold tracking-wide text-text-secondary uppercase">
				Hoạt động & Độ nhớ 7 ngày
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
					<!-- Tooltip on hover -->
					<span
						class="pointer-events-none absolute -top-6 z-10 hidden rounded-md bg-text-primary px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap text-bg-canvas group-hover:block"
					>
						{bar.completed}/{bar.target}
					</span>

					<!-- Two-tone stacked bar: Soft target shell + Honey Yellow completed fill -->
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

		<div class="mt-3 space-y-2.5">
			<div class="flex items-center justify-between gap-2 rounded-xl border border-border-default bg-bg-canvas px-3 py-2.5">
				<div class="flex min-w-0 items-center gap-2.5">
					<span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-bg-yellow-soft text-text-on-yellow">
						<BrainCircuit class="h-4 w-4" />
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
						<PenTool class="h-4 w-4" />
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
					<span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-warning-bg text-warning-fg">
						<Ghost class="h-4 w-4" />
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
					<span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-error-bg text-error-fg">
						<Stethoscope class="h-4 w-4" />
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
	</section>
</div>
