<script lang="ts">
	import {
		ChevronLeft,
		ChevronRight,
		Eye,
		Flame,
		KeyRound,
		Lock,
		Shield,
		Trash2,
		Unlock
	} from '@lucide/svelte';
	import PlanBadge from '$components/billing/PlanBadge.svelte';
	import type { AdminUserListItem } from '$types/contracts';

	interface Props {
		users: AdminUserListItem[];
		total: number;
		page: number;
		pageSize: number;
		totalPages: number;
		currentUserId: string;
		activeAdminCount: number;
		billingEnabled?: boolean;
		loading?: boolean;
		onPageChange: (nextPage: number) => void;
		onInspectUser: (user: AdminUserListItem) => void;
		onRequestToggleRole: (user: AdminUserListItem) => void;
		onRequestToggleStatus: (user: AdminUserListItem) => void;
		onRequestResetPassword: (user: AdminUserListItem) => void;
		onRequestDeleteUser: (user: AdminUserListItem) => void;
	}

	let {
		users,
		total,
		page,
		pageSize,
		totalPages,
		currentUserId,
		activeAdminCount,
		billingEnabled = false,
		loading = false,
		onPageChange,
		onInspectUser,
		onRequestToggleRole,
		onRequestToggleStatus,
		onRequestResetPassword,
		onRequestDeleteUser
	}: Props = $props();

	function getInitials(user: AdminUserListItem): string {
		const raw = (user.displayName || user.email || 'U').trim();
		const parts = raw.split(/\s+/).filter(Boolean);
		if (parts.length >= 2) {
			return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
		}
		return raw.slice(0, 2).toUpperCase();
	}

	function formatDateTimeVi(iso?: string | null): string {
		if (!iso) return 'Chưa ghi nhận';
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return 'Chưa ghi nhận';
		return d.toLocaleString('vi-VN', {
			day: '2-digit',
			month: '2-digit',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	function formatShortDateVi(iso?: string | null): string {
		if (!iso) return '';
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return '';
		return d.toLocaleDateString('vi-VN', {
			day: '2-digit',
			month: '2-digit',
			year: 'numeric'
		});
	}

	function jlptBadgeClass(level?: string): string {
		switch (level) {
			case 'N5':
				return 'border border-border-strong bg-bg-subtle text-text-primary';
			case 'N4':
				return 'border border-border-strong bg-bg-canvas text-text-primary';
			case 'N2':
				return 'border border-brand-yellow bg-bg-yellow-soft text-text-on-yellow';
			case 'N1':
				return 'border border-brand-yellow bg-brand-yellow text-text-on-yellow';
			default:
				return 'border border-brand-yellow/60 bg-bg-yellow-tint text-text-on-yellow';
		}
	}
</script>

<div
	data-testid="admin-users-section"
	class="rounded-2xl border border-border-default bg-bg-surface shadow-[var(--shadow-card)]"
>
	{#if loading && users.length === 0}
		<div class="space-y-3 p-5" role="status" aria-live="polite">
			<p class="text-xs font-semibold text-text-secondary">Đang tải danh sách người dùng...</p>
			{#each [1, 2, 3] as item (item)}
				<div class="h-16 animate-pulse rounded-xl bg-bg-subtle" aria-hidden="true"></div>
			{/each}
		</div>
	{:else if users.length === 0}
		<div class="p-8 text-center">
			<p class="text-sm font-extrabold text-text-primary">
				Không tìm thấy người dùng khớp bộ lọc hiện tại
			</p>
			<p class="mt-1 text-xs text-text-secondary">
				Hãy thử đổi từ khóa tìm kiếm, xóa bộ lọc hoặc bấm "+ Tạo người dùng mới".
			</p>
		</div>
	{:else}
		<!-- Desktop Table (>= 768px) with scrollable-region-focusable -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div
			role="region"
			aria-label="Bảng danh sách người dùng hệ thống"
			tabindex="0"
			class="hidden overflow-x-auto md:block"
		>
			<table class="w-full min-w-[820px] border-collapse text-left text-xs">
				<thead>
					<tr class="border-b border-border-default bg-bg-subtle text-[11px] font-extrabold tracking-wide text-text-secondary uppercase">
						<th scope="col" class="px-4 py-3">Người dùng</th>
						<th scope="col" class="px-3 py-3">Vai trò &amp; Trạng thái</th>
						<th scope="col" class="px-3 py-3">Gói cước</th>
						<th scope="col" class="px-3 py-3">Tiến độ FSRS &amp; Học tập</th>
						<th scope="col" class="px-3 py-3">Hoạt động gần nhất</th>
						<th scope="col" class="px-4 py-3 text-right">Thao tác quản trị</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-border-default">
					{#each users as row (row.id)}
						{@const isSelf = row.id === currentUserId}
						{@const isLastActiveAdmin =
							row.role === 'admin' && row.status === 'active' && activeAdminCount <= 1}
						{@const lockRoleChange = isSelf || (row.role === 'admin' && isLastActiveAdmin)}
						{@const lockStatusChange = isSelf || (row.status === 'active' && isLastActiveAdmin)}
						{@const lockDelete = isSelf || isLastActiveAdmin}
						{@const summary = row.studySummary}

						<tr
							data-testid="admin-user-row"
							data-user-email={row.email}
							data-is-self={isSelf ? 'true' : 'false'}
							class="transition-colors hover:bg-bg-canvas"
						>
							<td class="px-4 py-3.5 align-top">
								<div class="flex items-start gap-2.5">
									<span
										class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-brand-yellow bg-bg-yellow-soft text-xs font-extrabold text-text-on-yellow"
										aria-hidden="true"
									>
										{getInitials(row)}
									</span>
									<div class="min-w-0">
										<div class="flex flex-wrap items-center gap-1.5">
											<span class="font-extrabold text-text-primary">{row.displayName}</span>
											{#if isSelf}
												<span
													data-testid="admin-self-badge"
													class="rounded-full border border-brand-yellow bg-brand-yellow px-2 py-0.5 text-[10px] font-extrabold text-text-on-yellow"
												>
													Bạn
												</span>
											{/if}
										</div>
										<p class="truncate text-text-secondary">{row.email}</p>
										<p class="mt-0.5 font-mono text-[10px] text-text-muted">ID: {row.id}</p>
									</div>
								</div>
							</td>

							<td class="px-3 py-3.5 align-top">
								<div class="flex flex-wrap items-center gap-1.5">
									{#if row.role === 'admin'}
										<span
											class="rounded-full border border-brand-yellow bg-bg-yellow-soft px-2.5 py-0.5 text-[11px] font-extrabold text-text-on-yellow"
										>
											Quản trị viên
										</span>
									{:else}
										<span
											class="rounded-full border border-border-strong bg-bg-subtle px-2.5 py-0.5 text-[11px] font-bold text-text-primary"
										>
											Học viên
										</span>
									{/if}

									{#if row.status === 'active'}
										<span
											class="rounded-full border border-brand-yellow/60 bg-bg-yellow-tint px-2.5 py-0.5 text-[11px] font-extrabold text-text-on-yellow"
										>
											Hoạt động
										</span>
									{:else}
										<span
											class="rounded-full bg-error-bg px-2.5 py-0.5 text-[11px] font-extrabold text-error-fg"
										>
											Đã khóa
										</span>
									{/if}

									<span
										class="rounded-full px-2 py-0.5 text-[10px] font-extrabold {jlptBadgeClass(
											row.targetJlptLevel
										)}"
									>
										{row.targetJlptLevel || 'N3'}
									</span>
								</div>

								{#if row.status === 'suspended' && row.suspendedReason}
									<p class="mt-1 max-w-[200px] truncate text-[11px] font-medium text-error-fg">
										Lý do: {row.suspendedReason}
									</p>
								{/if}
							</td>

							<!-- Plan Tier Column -->
							<td class="px-3 py-3.5 align-top">
								<div class="space-y-1">
									<PlanBadge tier={row.planTier ?? 'free'} planStatus={row.planStatus ?? 'active'} />
									{#if row.planTier === 'pro' && row.planExpiresAt}
										<p class="text-[10px] text-text-secondary">
											Hạn: {formatShortDateVi(row.planExpiresAt)}
										</p>
									{/if}
									{#if !billingEnabled}
										<p class="text-[10px] font-medium text-text-muted">
											Đang mở Free toàn web
										</p>
									{/if}
								</div>
							</td>

							<td class="px-3 py-3.5 align-top">
								<div class="space-y-1">
									<div class="flex flex-wrap items-center gap-2 font-bold text-text-primary">
										<span>{summary?.totalCards ?? 0} thẻ FSRS</span>
										<span class="text-text-muted">·</span>
										<span>R {summary?.retentionPct ?? 0}%</span>
									</div>
									<div class="flex flex-wrap items-center gap-2 text-[11px] text-text-secondary">
										<span class="inline-flex items-center gap-0.5 font-semibold text-brand-yellow-text">
											<Flame class="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
											{summary?.streakDays ?? 0} ngày
										</span>
										<span>· {summary?.notebooksCount ?? 0} sổ tay</span>
										<span>· {summary?.kanjiSessionsCount ?? 0} Kanji</span>
									</div>
								</div>
							</td>

							<td class="px-3 py-3.5 align-top text-[11px] text-text-secondary">
								<p class="font-semibold text-text-primary">
									{formatDateTimeVi(row.lastActiveAt || row.lastSyncAt || row.lastLoginAt || row.createdAt)}
								</p>
								<p class="mt-0.5 text-text-muted">
									Tạo: {formatDateTimeVi(row.createdAt)}
								</p>
							</td>

							<td class="px-4 py-3.5 align-top">
								<div class="flex flex-wrap items-center justify-end gap-1">
									<button
										type="button"
										data-testid="admin-action-inspect"
										onclick={() => onInspectUser(row)}
										class="inline-flex items-center gap-1 rounded-lg border border-brand-yellow bg-bg-yellow-soft px-2.5 py-1.5 text-[11px] font-extrabold text-text-on-yellow transition-colors hover:bg-brand-yellow"
									>
										<Eye class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
										<span>Chi tiết</span>
										<span class="sr-only"> tiến độ của {row.displayName}</span>
									</button>

									<button
										type="button"
										data-testid="admin-action-role"
										disabled={lockRoleChange}
										onclick={() => onRequestToggleRole(row)}
										title={isSelf
											? 'Chốt an toàn: Không thể tự hạ quyền chính mình'
											: isLastActiveAdmin
												? 'Chốt an toàn: Phải giữ ít nhất 1 Admin đang hoạt động'
												: undefined}
										class="inline-flex items-center gap-1 rounded-lg border border-border-strong bg-bg-canvas px-2 py-1.5 text-[11px] font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow disabled:cursor-not-allowed disabled:border-border-default disabled:bg-bg-subtle disabled:text-text-muted"
									>
										<Shield class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
										<span>{row.role === 'admin' ? 'Hạ quyền' : 'Nâng Admin'}</span>
										<span class="sr-only"> cho {row.displayName}</span>
									</button>

									<button
										type="button"
										data-testid="admin-action-status"
										disabled={lockStatusChange}
										onclick={() => onRequestToggleStatus(row)}
										title={isSelf
											? 'Chốt an toàn: Không thể tự khóa tài khoản đang đăng nhập'
											: isLastActiveAdmin
												? 'Chốt an toàn: Không thể khóa Admin cuối cùng'
												: undefined}
										class="inline-flex items-center gap-1 rounded-lg border border-border-strong bg-bg-canvas px-2 py-1.5 text-[11px] font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow disabled:cursor-not-allowed disabled:border-border-default disabled:bg-bg-subtle disabled:text-text-muted"
									>
										{#if row.status === 'active'}
											<Lock class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
											<span>Khóa</span>
										{:else}
											<Unlock class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
											<span>Mở khóa</span>
										{/if}
										<span class="sr-only"> tài khoản {row.displayName}</span>
									</button>

									<button
										type="button"
										data-testid="admin-action-reset-pw"
										onclick={() => onRequestResetPassword(row)}
										class="inline-flex items-center gap-1 rounded-lg border border-border-strong bg-bg-canvas px-2 py-1.5 text-[11px] font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow"
									>
										<KeyRound class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
										<span>Đặt MK</span>
										<span class="sr-only"> cho {row.displayName}</span>
									</button>

									<button
										type="button"
										data-testid="admin-action-delete"
										disabled={lockDelete}
										onclick={() => onRequestDeleteUser(row)}
										title={isSelf
											? 'Chốt an toàn: Không thể tự xóa chính mình'
											: isLastActiveAdmin
												? 'Chốt an toàn: Không thể xóa Admin cuối cùng'
												: undefined}
										class="inline-flex items-center gap-1 rounded-lg border border-error-fg/30 bg-error-bg px-2 py-1.5 text-[11px] font-bold text-error-fg transition-colors hover:bg-error-fg hover:text-bg-surface disabled:cursor-not-allowed disabled:border-border-default disabled:bg-bg-subtle disabled:text-text-muted"
									>
										<Trash2 class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
										<span>Xóa</span>
										<span class="sr-only"> tài khoản {row.displayName}</span>
									</button>
								</div>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		<!-- Mobile Card List (< 768px) -->
		<div class="divide-y divide-border-default md:hidden">
			{#each users as row (row.id)}
				{@const isSelf = row.id === currentUserId}
				{@const isLastActiveAdmin =
					row.role === 'admin' && row.status === 'active' && activeAdminCount <= 1}
				{@const lockRoleChange = isSelf || (row.role === 'admin' && isLastActiveAdmin)}
				{@const lockStatusChange = isSelf || (row.status === 'active' && isLastActiveAdmin)}
				{@const lockDelete = isSelf || isLastActiveAdmin}
				{@const summary = row.studySummary}

				<article
					data-testid="admin-user-card"
					data-user-email={row.email}
					data-is-self={isSelf ? 'true' : 'false'}
					class="space-y-3 p-4"
				>
					<div class="flex items-start justify-between gap-2">
						<div class="flex min-w-0 items-center gap-2.5">
							<span
								class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-brand-yellow bg-bg-yellow-soft text-xs font-extrabold text-text-on-yellow"
								aria-hidden="true"
							>
								{getInitials(row)}
							</span>
							<div class="min-w-0">
								<div class="flex flex-wrap items-center gap-1.5">
									<h3 class="truncate text-sm font-extrabold text-text-primary">
										{row.displayName}
									</h3>
									{#if isSelf}
										<span
											class="rounded-full bg-brand-yellow px-2 py-0.5 text-[10px] font-extrabold text-text-on-yellow"
										>
											Bạn
										</span>
									{/if}
								</div>
								<p class="truncate text-xs text-text-secondary">{row.email}</p>
							</div>
						</div>

						<div class="flex shrink-0 flex-col items-end gap-1">
							<PlanBadge tier={row.planTier ?? 'free'} planStatus={row.planStatus ?? 'active'} />
							<span
								class="rounded-full px-2 py-0.5 text-[10px] font-extrabold {jlptBadgeClass(
									row.targetJlptLevel
								)}"
							>
								{row.targetJlptLevel || 'N3'}
							</span>
						</div>
					</div>

					<div class="flex flex-wrap items-center gap-1.5 text-[11px]">
						{#if row.role === 'admin'}
							<span class="rounded-full border border-brand-yellow bg-bg-yellow-soft px-2.5 py-0.5 font-extrabold text-text-on-yellow">
								Quản trị viên
							</span>
						{:else}
							<span class="rounded-full border border-border-strong bg-bg-subtle px-2.5 py-0.5 font-bold text-text-primary">
								Học viên
							</span>
						{/if}

						{#if row.status === 'active'}
							<span class="rounded-full border border-brand-yellow/60 bg-bg-yellow-tint px-2.5 py-0.5 font-extrabold text-text-on-yellow">
								Hoạt động
							</span>
						{:else}
							<span class="rounded-full bg-error-bg px-2.5 py-0.5 font-extrabold text-error-fg">
								Đã khóa
							</span>
						{/if}

						<span class="rounded-full bg-bg-subtle px-2.5 py-0.5 font-semibold text-text-primary">
							{summary?.totalCards ?? 0} thẻ · R {summary?.retentionPct ?? 0}% · Streak {summary?.streakDays ?? 0} ngày
						</span>
					</div>

					<div class="grid grid-cols-2 gap-2 sm:grid-cols-5">
						<button
							type="button"
							onclick={() => onInspectUser(row)}
							class="col-span-2 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3 text-xs font-extrabold text-text-on-yellow transition-colors hover:bg-brand-yellow sm:col-span-1"
						>
							<Eye class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
							<span>Chi tiết</span>
							<span class="sr-only"> tiến độ của {row.displayName}</span>
						</button>

						<button
							type="button"
							disabled={lockRoleChange}
							onclick={() => onRequestToggleRole(row)}
							class="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-border-strong bg-bg-canvas px-2.5 text-xs font-bold text-text-primary disabled:cursor-not-allowed disabled:border-border-default disabled:bg-bg-subtle disabled:text-text-muted"
						>
							<Shield class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
							<span>{row.role === 'admin' ? 'Hạ quyền' : 'Nâng Admin'}</span>
							<span class="sr-only"> cho {row.displayName}</span>
						</button>

						<button
							type="button"
							disabled={lockStatusChange}
							onclick={() => onRequestToggleStatus(row)}
							class="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-border-strong bg-bg-canvas px-2.5 text-xs font-bold text-text-primary disabled:cursor-not-allowed disabled:border-border-default disabled:bg-bg-subtle disabled:text-text-muted"
						>
							{#if row.status === 'active'}
								<Lock class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
								<span>Khóa</span>
							{:else}
								<Unlock class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
								<span>Mở khóa</span>
							{/if}
							<span class="sr-only"> tài khoản {row.displayName}</span>
						</button>

						<button
							type="button"
							onclick={() => onRequestResetPassword(row)}
							class="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-border-strong bg-bg-canvas px-2.5 text-xs font-bold text-text-primary"
						>
							<KeyRound class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
							<span>Đặt MK</span>
							<span class="sr-only"> cho {row.displayName}</span>
						</button>

						<button
							type="button"
							disabled={lockDelete}
							onclick={() => onRequestDeleteUser(row)}
							class="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-error-fg/30 bg-error-bg px-2.5 text-xs font-bold text-error-fg disabled:cursor-not-allowed disabled:border-border-default disabled:bg-bg-subtle disabled:text-text-muted"
						>
							<Trash2 class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
							<span>Xóa</span>
							<span class="sr-only"> tài khoản {row.displayName}</span>
						</button>
					</div>
				</article>
			{/each}
		</div>

		<!-- Pagination Footer -->
		{#if totalPages > 1}
			<div class="flex flex-wrap items-center justify-between gap-2 border-t border-border-default px-4 py-3 text-xs">
				<span class="text-text-secondary">
					Trang <strong class="text-text-primary">{page}</strong> / {totalPages} ({total} tài khoản, {pageSize}/trang)
				</span>
				<div class="flex items-center gap-1.5">
					<button
						type="button"
						disabled={page <= 1}
						onclick={() => onPageChange(page - 1)}
						class="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-border-strong bg-bg-canvas px-3 font-bold text-text-primary hover:border-brand-yellow disabled:cursor-not-allowed disabled:border-border-default disabled:bg-bg-subtle disabled:text-text-muted"
					>
						<ChevronLeft class="h-3.5 w-3.5" aria-hidden="true" />
						<span>Trước</span>
					</button>
					<button
						type="button"
						disabled={page >= totalPages}
						onclick={() => onPageChange(page + 1)}
						class="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-border-strong bg-bg-canvas px-3 font-bold text-text-primary hover:border-brand-yellow disabled:cursor-not-allowed disabled:border-border-default disabled:bg-bg-subtle disabled:text-text-muted"
					>
						<span>Sau</span>
						<ChevronRight class="h-3.5 w-3.5" aria-hidden="true" />
					</button>
				</div>
			</div>
		{/if}
	{/if}
</div>
