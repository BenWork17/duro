<script lang="ts">
	import { ChevronLeft, ChevronRight, Download, History, Search, X } from '@lucide/svelte';
	import { browser } from '$app/environment';
	import type { AdminAuditLogEntry } from '$types/contracts';

	interface Props {
		logs: AdminAuditLogEntry[];
		total: number;
		page: number;
		pageSize: number;
		totalPages: number;
		actionFilter: string;
		searchQuery: string;
		loading?: boolean;
		onActionFilterChange: (action: string) => void;
		onSearchChange: (q: string) => void;
		onPageChange: (nextPage: number) => void;
	}

	let {
		logs,
		total,
		page,
		pageSize,
		totalPages,
		actionFilter,
		searchQuery,
		loading = false,
		onActionFilterChange,
		onSearchChange,
		onPageChange
	}: Props = $props();

	const ACTION_OPTIONS: ReadonlyArray<{ value: string; labelVi: string }> = [
		{ value: '', labelVi: 'Tất cả thao tác quản trị' },
		{ value: 'system.bootstrap_admin', labelVi: 'Khởi tạo Admin hệ thống' },
		{ value: 'user.create', labelVi: 'Tạo người dùng mới' },
		{ value: 'user.update', labelVi: 'Cập nhật hồ sơ người dùng' },
		{ value: 'user.role_change', labelVi: 'Thay đổi vai trò (User ⇄ Admin)' },
		{ value: 'user.suspend', labelVi: 'Khóa tài khoản' },
		{ value: 'user.activate', labelVi: 'Mở khóa tài khoản' },
		{ value: 'user.password_reset', labelVi: 'Đặt lại mật khẩu' },
		{ value: 'user.delete', labelVi: 'Xóa tài khoản' },
		{ value: 'user.plan_change', labelVi: 'Thay đổi gói cước (Free/Pro/Ultra)' },
		{ value: 'billing.toggle_enabled', labelVi: 'Bật / Tắt chế độ Tính phí toàn web' },
		{ value: 'billing.config_update', labelVi: 'Cập nhật cấu hình Gói & Giá' },
		{ value: 'billing.code_create', labelVi: 'Tạo mã kích hoạt (Redeem Code)' },
		{ value: 'billing.code_revoke', labelVi: 'Thu hồi mã kích hoạt' },
		{ value: 'ai.cache_purge', labelVi: 'Xóa bộ nhớ đệm AI Cache' },
		{ value: 'system.config_update', labelVi: 'Cập nhật cấu hình Hệ thống' }
	];

	function actionBadgeMeta(action: string): { labelVi: string; classes: string } {
		switch (action) {
			case 'system.bootstrap_admin':
				return {
					labelVi: 'Khởi tạo Admin',
					classes: 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
				};
			case 'user.create':
				return {
					labelVi: 'Tạo tài khoản',
					classes: 'border-brand-yellow/60 bg-bg-yellow-tint text-text-on-yellow'
				};
			case 'user.update':
				return {
					labelVi: 'Sửa hồ sơ',
					classes: 'border-border-strong bg-bg-subtle text-text-primary'
				};
			case 'user.role_change':
				return {
					labelVi: 'Đổi vai trò',
					classes: 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
				};
			case 'user.suspend':
				return {
					labelVi: 'Khóa tài khoản',
					classes: 'border-error-fg/25 bg-error-bg text-error-fg'
				};
			case 'user.activate':
			case 'user.reactivate':
				return {
					labelVi: 'Mở khóa',
					classes: 'border-brand-yellow/60 bg-bg-yellow-tint text-text-on-yellow'
				};
			case 'user.password_reset':
				return {
					labelVi: 'Đặt lại mật khẩu',
					classes: 'border-border-strong bg-bg-subtle text-text-primary'
				};
			case 'user.delete':
				return {
					labelVi: 'Xóa tài khoản',
					classes: 'border-error-fg/30 bg-error-bg text-error-fg'
				};
			case 'user.plan_change':
				return {
					labelVi: 'Đổi gói cước',
					classes: 'border-brand-yellow bg-brand-yellow text-text-on-yellow'
				};
			case 'billing.toggle_enabled':
				return {
					labelVi: 'Bật/Tắt Tính phí',
					classes: 'border-brand-yellow bg-brand-yellow text-text-on-yellow'
				};
			case 'billing.config_update':
				return {
					labelVi: 'Cấu hình Gói',
					classes: 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
				};
			case 'billing.code_create':
				return {
					labelVi: 'Tạo mã gói',
					classes: 'border-brand-yellow/60 bg-bg-yellow-tint text-text-on-yellow'
				};
			case 'billing.code_revoke':
				return {
					labelVi: 'Thu hồi mã',
					classes: 'border-error-fg/25 bg-error-bg text-error-fg'
				};
			case 'ai.cache_purge':
				return {
					labelVi: 'Xóa AI Cache',
					classes: 'border-border-strong bg-bg-subtle text-text-primary'
				};
			case 'system.config_update':
				return {
					labelVi: 'Cấu hình Hệ thống',
					classes: 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
				};
			default:
				return {
					labelVi: action,
					classes: 'border-border-strong bg-bg-subtle text-text-primary'
				};
		}
	}

	function formatAuditTime(iso: string): string {
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return iso;
		return d.toLocaleString('vi-VN', {
			day: '2-digit',
			month: '2-digit',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit'
		});
	}

	function escapeCsvCell(raw: string | undefined | null): string {
		const str = String(raw ?? '').replace(/\r?\n/g, ' ');
		// Neutralize CSV formula injection (Excel/Sheets)
		const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
		return `"${safe.replace(/"/g, '""')}"`;
	}

	function handleExportCsv() {
		if (!browser || logs.length === 0) return;
		const header = [
			'ID',
			'ThoiGianISO',
			'HanhDong',
			'NguoiThucHien',
			'EmailThucHien',
			'DoiTuong',
			'EmailDoiTuong',
			'NoiDung',
			'LyDo',
			'ClientIP'
		];
		const rows = logs.map((e) =>
			[
				escapeCsvCell(e.id),
				escapeCsvCell(e.createdAt),
				escapeCsvCell(e.action),
				escapeCsvCell(e.actorName),
				escapeCsvCell(e.actorEmail),
				escapeCsvCell(e.targetName),
				escapeCsvCell(e.targetEmail),
				escapeCsvCell(e.summaryVi),
				escapeCsvCell(e.reasonVi),
				escapeCsvCell(e.clientIp)
			].join(',')
		);
		const csvContent = `\uFEFF${header.join(',')}\n${rows.join('\n')}`;
		const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = `duro-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
		document.body.appendChild(a);
		a.click();
		document.body.removeChild(a);
		URL.revokeObjectURL(url);
	}
</script>

<div
	data-testid="admin-audit-log-section"
	class="space-y-4 rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]"
>
	<!-- Filter Controls -->
	<div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
		<div class="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
			<div>
				<label for="admin-audit-search" class="mb-1 block text-xs font-bold text-text-secondary">
					Tìm kiếm nhật ký kiểm toán
				</label>
				<div class="relative flex items-center">
					<Search
						class="pointer-events-none absolute left-3 h-4 w-4 text-text-muted"
						aria-hidden="true"
					/>
					<input
						id="admin-audit-search"
						data-testid="admin-audit-search-input"
						type="search"
						value={searchQuery}
						oninput={(e) => onSearchChange((e.currentTarget as HTMLInputElement).value)}
						placeholder="Người thực hiện, đối tượng, nội dung..."
						autocomplete="off"
						class="min-h-[42px] w-full rounded-xl border border-border-strong bg-bg-canvas pr-8 pl-9 text-xs font-semibold text-text-primary placeholder:text-text-muted focus:border-brand-yellow focus:shadow-[var(--shadow-focus-yellow)] focus:outline-none"
					/>
					{#if searchQuery}
						<button
							type="button"
							onclick={() => onSearchChange('')}
							aria-label="Xóa từ khóa tìm nhật ký"
							class="absolute right-2 rounded-lg p-1 text-text-muted hover:bg-bg-subtle hover:text-text-primary"
						>
							<X class="h-3.5 w-3.5" aria-hidden="true" />
						</button>
					{/if}
				</div>
			</div>

			<div>
				<label for="admin-audit-action" class="mb-1 block text-xs font-bold text-text-secondary">
					Loại hành động quản trị
				</label>
				<select
					id="admin-audit-action"
					data-testid="admin-audit-action-filter"
					value={actionFilter}
					onchange={(e) => onActionFilterChange((e.currentTarget as HTMLSelectElement).value)}
					class="min-h-[42px] w-full rounded-xl border border-border-strong bg-bg-canvas px-3 text-xs font-semibold text-text-primary focus:border-brand-yellow focus:shadow-[var(--shadow-focus-yellow)] focus:outline-none"
				>
					{#each ACTION_OPTIONS as opt (opt.value)}
						<option value={opt.value}>{opt.labelVi}</option>
					{/each}
				</select>
			</div>
		</div>

		<div class="flex flex-wrap items-center justify-between gap-2.5 sm:justify-end">
			<div class="flex items-center gap-1.5 text-xs font-bold text-text-secondary">
				<History class="h-4 w-4 text-brand-yellow-text" aria-hidden="true" />
				<span>Tổng cộng: <strong class="text-text-primary">{total}</strong> bản ghi</span>
			</div>

			<button
				type="button"
				data-testid="admin-audit-export-csv"
				disabled={logs.length === 0}
				onclick={handleExportCsv}
				class="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-border-strong bg-bg-canvas px-3 text-xs font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow disabled:cursor-not-allowed disabled:opacity-50"
			>
				<Download class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
				<span>Xuất CSV</span>
			</button>
		</div>
	</div>

	{#if loading && logs.length === 0}
		<div role="status" aria-live="polite" class="space-y-2.5 py-3">
			<p class="text-xs font-semibold text-text-secondary">Đang tải nhật ký quản trị...</p>
			{#each [1, 2, 3] as skel (skel)}
				<div class="h-14 animate-pulse rounded-xl bg-bg-subtle" aria-hidden="true"></div>
			{/each}
		</div>
	{:else if logs.length === 0}
		<div class="rounded-xl border border-border-default bg-bg-canvas p-6 text-center">
			<p class="text-sm font-extrabold text-text-primary">
				Chưa có nhật ký quản trị khớp bộ lọc
			</p>
			<p class="mt-1 text-xs text-text-secondary">
				Mọi thao tác quản lý người dùng, thay đổi gói cước, bật/tắt tính phí và cấu hình hệ thống đều được lưu vết bất biến tại đây.
			</p>
		</div>
	{:else}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div
			role="region"
			aria-label="Nhật ký thao tác quản trị"
			tabindex="0"
			class="overflow-x-auto rounded-xl border border-border-default"
		>
			<table class="w-full min-w-[740px] border-collapse text-left text-xs">
				<thead>
					<tr class="border-b border-border-default bg-bg-subtle text-[11px] font-extrabold tracking-wide text-text-secondary uppercase">
						<th scope="col" class="px-3.5 py-3">Thời gian &amp; IP</th>
						<th scope="col" class="px-3.5 py-3">Hành động</th>
						<th scope="col" class="px-3.5 py-3">Người thực hiện</th>
						<th scope="col" class="px-3.5 py-3">Đối tượng</th>
						<th scope="col" class="px-3.5 py-3">Chi tiết &amp; Lý do</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-border-default">
					{#each logs as entry (entry.id)}
						{@const badge = actionBadgeMeta(entry.action)}
						<tr data-testid="admin-audit-row" data-audit-action={entry.action} class="hover:bg-bg-canvas">
							<td class="px-3.5 py-3 align-top whitespace-nowrap font-mono text-[11px] text-text-secondary">
								<p>{formatAuditTime(entry.createdAt)}</p>
								{#if entry.clientIp}
									<p class="mt-0.5 text-[10px] text-text-muted">IP: {entry.clientIp}</p>
								{/if}
							</td>
							<td class="px-3.5 py-3 align-top">
								<span class="inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold whitespace-nowrap {badge.classes}">
									{badge.labelVi}
								</span>
							</td>
							<td class="px-3.5 py-3 align-top">
								<p class="font-bold text-text-primary">
									{entry.actorName || 'Hệ thống Duro'}
								</p>
								<p class="text-[11px] text-text-secondary">{entry.actorEmail}</p>
							</td>
							<td class="px-3.5 py-3 align-top">
								<p class="font-bold text-text-primary">
									{entry.targetName || '—'}
								</p>
								{#if entry.targetEmail}
									<p class="text-[11px] text-text-secondary">{entry.targetEmail}</p>
								{/if}
							</td>
							<td class="px-3.5 py-3 align-top">
								<p class="font-semibold text-text-primary">{entry.summaryVi}</p>
								{#if entry.reasonVi}
									<p class="mt-0.5 text-[11px] font-medium text-brand-yellow-text">
										Lý do: {entry.reasonVi}
									</p>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		{#if totalPages > 1}
			<div class="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
				<span class="text-text-secondary">
					Trang <strong class="text-text-primary">{page}</strong> / {totalPages} ({pageSize} dòng/trang)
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
