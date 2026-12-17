<script lang="ts">
	import { Activity, BrainCircuit, Crown, ShieldCheck, Users } from '@lucide/svelte';
	import type { AdminOverview, MasteryVisualState } from '$types/contracts';

	interface Props {
		overview: AdminOverview | null;
		loading?: boolean;
	}

	let { overview, loading = false }: Props = $props();

	const MASTERY_SEGMENTS: Array<{
		key: MasteryVisualState;
		labelVi: string;
		barClass: string;
	}> = [
		{ key: 'unseen', labelVi: 'Chưa học', barClass: 'bg-[#D6CCB8]' },
		{ key: 'learning', labelVi: 'Làm quen', barClass: 'bg-[#E5D3A3]' },
		{ key: 'memorizing', labelVi: 'Ghi nhớ', barClass: 'bg-[#F2CF6B]' },
		{ key: 'fading_due', labelVi: 'Sắp quên', barClass: 'bg-[#D97706]' },
		{ key: 'mastered', labelVi: 'Khắc sâu', barClass: 'bg-brand-yellow' }
	];

	const JLPT_ORDER = ['N5', 'N4', 'N3', 'N2', 'N1'] as const;

	const masteryDist = $derived(
		overview?.masteryDistribution ?? {
			unseen: 0,
			learning: 0,
			memorizing: 0,
			fading_due: 0,
			mastered: 0
		}
	);

	const totalMasteryCards = $derived(
		(masteryDist.unseen ?? 0) +
			(masteryDist.learning ?? 0) +
			(masteryDist.memorizing ?? 0) +
			(masteryDist.fading_due ?? 0) +
			(masteryDist.mastered ?? 0)
	);

	const planBreakdown = $derived(
		overview?.planBreakdown ?? {
			free: 0,
			proActive: 0,
			proExpired: 0,
			ultra: 0
		}
	);
</script>

<section aria-label="Chỉ số tổng quan hệ thống" data-testid="admin-kpi-grid" class="space-y-3.5">
	<div class="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
		{#if loading && !overview}
			{#each [1, 2, 3, 4] as skeleton (skeleton)}
				<div
					aria-hidden="true"
					class="h-28 animate-pulse rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]"
				>
					<div class="h-3.5 w-28 rounded bg-bg-subtle"></div>
					<div class="mt-3 h-7 w-16 rounded bg-bg-subtle"></div>
					<div class="mt-3 h-3 w-36 rounded bg-bg-subtle"></div>
				</div>
			{/each}
		{:else}
			<!-- KPI 1: Tổng số người dùng -->
			<article
				data-testid="admin-kpi-total-users"
				class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]"
			>
				<div class="flex items-center justify-between gap-2">
					<span class="text-xs font-extrabold tracking-wide text-text-secondary uppercase">
						Tổng số người dùng
					</span>
					<span
						class="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-bg-yellow-soft text-text-on-yellow"
						aria-hidden="true"
					>
						<Users class="h-4 w-4" strokeWidth={1.8} />
					</span>
				</div>
				<p class="mt-2 text-2xl font-extrabold text-text-primary">
					{(overview?.totalUsers ?? 0).toLocaleString('vi-VN')}
				</p>
				<p class="mt-1 text-xs font-semibold text-brand-yellow-text">
					+{overview?.newRegistrations7d ?? 0} đăng ký mới trong 7 ngày
				</p>
			</article>

			<!-- KPI 2: Học viên hoạt động 7 ngày -->
			<article
				data-testid="admin-kpi-active-7d"
				class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]"
			>
				<div class="flex items-center justify-between gap-2">
					<span class="text-xs font-extrabold tracking-wide text-text-secondary uppercase">
						Hoạt động 7 ngày
					</span>
					<span
						class="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-bg-yellow-soft text-text-on-yellow"
						aria-hidden="true"
					>
						<Activity class="h-4 w-4" strokeWidth={1.8} />
					</span>
				</div>
				<p class="mt-2 text-2xl font-extrabold text-text-primary">
					{(overview?.activeUsers7d ?? 0).toLocaleString('vi-VN')}
				</p>
				<p class="mt-1 text-xs text-text-secondary">
					{overview?.totalKanjiCopySessions ?? 0} phiên Kanji · {overview?.totalJlptAttempts ?? 0} bài JLPT
				</p>
			</article>

			<!-- KPI 3: Thẻ FSRS & Sổ tay đồng bộ -->
			<article
				data-testid="admin-kpi-synced-fsrs"
				class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]"
			>
				<div class="flex items-center justify-between gap-2">
					<span class="text-xs font-extrabold tracking-wide text-text-secondary uppercase">
						Thẻ FSRS &amp; Sổ tay
					</span>
					<span
						class="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-bg-yellow-tint text-text-on-yellow"
						aria-hidden="true"
					>
						<BrainCircuit class="h-4 w-4" strokeWidth={1.8} />
					</span>
				</div>
				<p class="mt-2 text-2xl font-extrabold text-text-primary">
					{(overview?.totalSyncedSrsCards ?? 0).toLocaleString('vi-VN')}
					<span class="text-sm font-bold text-text-secondary">thẻ</span>
				</p>
				<p class="mt-1 text-xs text-text-secondary">
					{(overview?.totalSyncedNotebooks ?? 0).toLocaleString('vi-VN')} sổ tay từ vựng đã đồng bộ
				</p>
			</article>

			<!-- KPI 4: Phân bổ Tài khoản, Quyền & Gói Pro / Ultra -->
			<article
				data-testid="admin-kpi-breakdown"
				class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]"
			>
				<div class="flex items-center justify-between gap-2">
					<span class="text-xs font-extrabold tracking-wide text-text-secondary uppercase">
						Tài khoản &amp; Gói cước
					</span>
					<span
						class="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-bg-subtle text-text-primary"
						aria-hidden="true"
					>
						<ShieldCheck class="h-4 w-4" strokeWidth={1.8} />
					</span>
				</div>
				<p class="mt-2 text-2xl font-extrabold text-text-primary">
					{(overview?.activeAccountsCount ?? 0).toLocaleString('vi-VN')}
					<span class="text-sm font-bold text-brand-yellow-text">hoạt động</span>
				</p>
				<div class="mt-1.5 flex flex-wrap items-center gap-1 text-[10px] font-bold">
					<span class="rounded-full bg-bg-yellow-soft px-2 py-0.5 text-text-on-yellow">
						{overview?.activeAdminsCount ?? overview?.adminUsersCount ?? 0} Admin
					</span>
					<span class="rounded-full bg-brand-yellow px-2 py-0.5 text-text-on-yellow">
						{planBreakdown.proActive} Pro
					</span>
					<span class="inline-flex items-center gap-0.5 rounded-full border border-brand-yellow bg-bg-yellow-soft px-2 py-0.5 text-text-on-yellow">
						<Crown class="h-2.5 w-2.5" strokeWidth={2} aria-hidden="true" />
						{planBreakdown.ultra} Ultra ∞
					</span>
					{#if (overview?.suspendedUsersCount ?? 0) > 0}
						<span class="rounded-full bg-error-bg px-2 py-0.5 text-error-fg">
							{overview?.suspendedUsersCount} Khóa
						</span>
					{/if}
				</div>
			</article>
		{/if}
	</div>

	<!-- FSRS 5-Color & JLPT Distribution Summary Bar -->
	{#if overview}
		<div class="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
			<!-- FSRS 5-Color Bar -->
			<div class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]">
				<div class="flex flex-wrap items-center justify-between gap-2 text-xs">
					<span class="font-extrabold tracking-wide text-text-secondary uppercase">
						Phân bổ 5 cấp độ trí nhớ FSRS toàn hệ thống
					</span>
					<span class="font-bold text-text-primary">
						{totalMasteryCards.toLocaleString('vi-VN')} thẻ
					</span>
				</div>

				<div
					class="mt-2.5 flex h-2.5 w-full overflow-hidden rounded-full border border-border-default bg-bg-subtle"
					aria-hidden="true"
				>
					{#if totalMasteryCards > 0}
						{#each MASTERY_SEGMENTS as seg (seg.key)}
							{@const count = masteryDist[seg.key] ?? 0}
							{#if count > 0}
								<div
									style="width: {(count / totalMasteryCards) * 100}%"
									class={seg.barClass}
								></div>
							{/if}
						{/each}
					{/if}
				</div>

				<div class="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-text-secondary">
					{#each MASTERY_SEGMENTS as seg (seg.key)}
						<span class="inline-flex items-center gap-1.5">
							<span class="inline-block h-2.5 w-2.5 rounded-full border border-border-strong {seg.barClass}"></span>
							<span>{seg.labelVi}: <strong class="text-text-primary">{masteryDist[seg.key] ?? 0}</strong></span>
						</span>
					{/each}
				</div>
			</div>

			<!-- JLPT Distribution Bar -->
			<div class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]">
				<div class="flex flex-wrap items-center justify-between gap-2 text-xs">
					<span class="font-extrabold tracking-wide text-text-secondary uppercase">
						Phân bổ Mục tiêu JLPT của học viên
					</span>
					<span class="font-bold text-text-primary">
						{overview.totalUsers.toLocaleString('vi-VN')} tài khoản
					</span>
				</div>

				<div class="mt-2.5 grid grid-cols-5 gap-2">
					{#each JLPT_ORDER as lvl (lvl)}
						{@const count = overview.jlptDistribution?.[lvl] ?? 0}
						{@const pct = overview.totalUsers > 0 ? Math.round((count / overview.totalUsers) * 100) : 0}
						<div class="rounded-xl border border-border-default bg-bg-canvas px-2 py-1.5 text-center">
							<span class="text-[11px] font-extrabold text-brand-yellow-text">{lvl}</span>
							<p class="text-sm font-extrabold text-text-primary">{count}</p>
							<p class="text-[10px] font-semibold text-text-muted">{pct}%</p>
						</div>
					{/each}
				</div>
			</div>
		</div>
	{/if}
</section>
