<script lang="ts">
	import { Activity, BrainCircuit, ShieldCheck, Users } from '@lucide/svelte';
	import type { AdminOverview } from '$types/contracts';

	interface Props {
		overview: AdminOverview | null;
		loading?: boolean;
	}

	let { overview, loading = false }: Props = $props();
</script>

<section aria-label="Chỉ số tổng quan hệ thống" data-testid="admin-kpi-grid" class="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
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

		<!-- KPI 4: Phân bổ Tài khoản & Quyền -->
		<article
			data-testid="admin-kpi-breakdown"
			class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]"
		>
			<div class="flex items-center justify-between gap-2">
				<span class="text-xs font-extrabold tracking-wide text-text-secondary uppercase">
					Phân bổ Tài khoản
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
			<div class="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
				<span class="rounded-full bg-bg-yellow-soft px-2 py-0.5 text-text-on-yellow">
					{overview?.adminUsersCount ?? 0} Admin
				</span>
				<span class="rounded-full bg-bg-subtle px-2 py-0.5 text-text-primary">
					{overview?.learnerUsersCount ??
						Math.max(0, (overview?.totalUsers ?? 0) - (overview?.adminUsersCount ?? 0))} Học viên
				</span>
				{#if (overview?.suspendedUsersCount ?? 0) > 0}
					<span class="rounded-full bg-error-bg px-2 py-0.5 text-error-fg">
						{overview?.suspendedUsersCount} Đã khóa
					</span>
				{/if}
			</div>
		</article>
	{/if}
</section>
