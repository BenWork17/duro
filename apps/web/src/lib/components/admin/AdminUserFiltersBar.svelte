<script lang="ts">
	import { RotateCcw, Search, UserPlus, X } from '@lucide/svelte';
	import type { AccountStatus, JlptLevel, UserRole } from '$types/contracts';

	interface Props {
		searchQuery: string;
		roleFilter: '' | UserRole;
		statusFilter: '' | AccountStatus;
		jlptFilter: '' | JlptLevel;
		totalCount: number;
		onSearchChange: (q: string) => void;
		onRoleChange: (role: '' | UserRole) => void;
		onStatusChange: (status: '' | AccountStatus) => void;
		onJlptChange: (jlpt: '' | JlptLevel) => void;
		onResetFilters: () => void;
		onOpenCreateUser: () => void;
	}

	let {
		searchQuery,
		roleFilter,
		statusFilter,
		jlptFilter,
		totalCount,
		onSearchChange,
		onRoleChange,
		onStatusChange,
		onJlptChange,
		onResetFilters,
		onOpenCreateUser
	}: Props = $props();

	const hasActiveFilter = $derived(
		Boolean(searchQuery.trim() || roleFilter || statusFilter || jlptFilter)
	);
</script>

<div
	data-testid="admin-user-filters"
	class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]"
>
	<div class="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
		<div class="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
			<!-- Instant Search Input -->
			<div class="sm:col-span-2 lg:col-span-1">
				<label for="admin-user-search" class="mb-1 block text-xs font-bold text-text-secondary">
					Tìm kiếm người dùng
				</label>
				<div class="relative flex items-center">
					<Search
						class="pointer-events-none absolute left-3 h-4 w-4 text-text-muted"
						aria-hidden="true"
					/>
					<input
						id="admin-user-search"
						data-testid="admin-user-search-input"
						type="search"
						value={searchQuery}
						oninput={(e) => onSearchChange((e.currentTarget as HTMLInputElement).value)}
						placeholder="Tên, Email hoặc ID..."
						autocomplete="off"
						class="min-h-[42px] w-full rounded-xl border border-border-strong bg-bg-canvas pr-8 pl-9 text-xs font-semibold text-text-primary placeholder:text-text-muted focus:border-brand-yellow focus:shadow-[var(--shadow-focus-yellow)] focus:outline-none"
					/>
					{#if searchQuery}
						<button
							type="button"
							onclick={() => onSearchChange('')}
							aria-label="Xóa từ khóa tìm người dùng"
							class="absolute right-2 rounded-lg p-1 text-text-muted hover:bg-bg-subtle hover:text-text-primary"
						>
							<X class="h-3.5 w-3.5" aria-hidden="true" />
						</button>
					{/if}
				</div>
			</div>

			<!-- Role Filter -->
			<div>
				<label for="admin-filter-role" class="mb-1 block text-xs font-bold text-text-secondary">
					Vai trò (RBAC)
				</label>
				<select
					id="admin-filter-role"
					data-testid="admin-filter-role"
					value={roleFilter}
					onchange={(e) =>
						onRoleChange((e.currentTarget as HTMLSelectElement).value as '' | UserRole)}
					class="min-h-[42px] w-full rounded-xl border border-border-strong bg-bg-canvas px-3 text-xs font-semibold text-text-primary focus:border-brand-yellow focus:shadow-[var(--shadow-focus-yellow)] focus:outline-none"
				>
					<option value="">Tất cả vai trò</option>
					<option value="admin">Quản trị viên (Admin)</option>
					<option value="user">Học viên (User)</option>
				</select>
			</div>

			<!-- Status Filter -->
			<div>
				<label for="admin-filter-status" class="mb-1 block text-xs font-bold text-text-secondary">
					Trạng thái
				</label>
				<select
					id="admin-filter-status"
					data-testid="admin-filter-status"
					value={statusFilter}
					onchange={(e) =>
						onStatusChange((e.currentTarget as HTMLSelectElement).value as '' | AccountStatus)}
					class="min-h-[42px] w-full rounded-xl border border-border-strong bg-bg-canvas px-3 text-xs font-semibold text-text-primary focus:border-brand-yellow focus:shadow-[var(--shadow-focus-yellow)] focus:outline-none"
				>
					<option value="">Tất cả trạng thái</option>
					<option value="active">Đang hoạt động</option>
					<option value="suspended">Đã tạm khóa</option>
				</select>
			</div>

			<!-- Target JLPT Filter -->
			<div>
				<label for="admin-filter-jlpt" class="mb-1 block text-xs font-bold text-text-secondary">
					Mục tiêu JLPT
				</label>
				<select
					id="admin-filter-jlpt"
					data-testid="admin-filter-jlpt"
					value={jlptFilter}
					onchange={(e) =>
						onJlptChange((e.currentTarget as HTMLSelectElement).value as '' | JlptLevel)}
					class="min-h-[42px] w-full rounded-xl border border-border-strong bg-bg-canvas px-3 text-xs font-semibold text-text-primary focus:border-brand-yellow focus:shadow-[var(--shadow-focus-yellow)] focus:outline-none"
				>
					<option value="">Tất cả cấp JLPT</option>
					<option value="N5">JLPT N5</option>
					<option value="N4">JLPT N4</option>
					<option value="N3">JLPT N3</option>
					<option value="N2">JLPT N2</option>
					<option value="N1">JLPT N1</option>
				</select>
			</div>
		</div>

		<div class="flex flex-wrap items-center justify-between gap-2 lg:justify-end">
			<span class="text-xs font-bold text-text-secondary">
				Kết quả: <strong class="text-text-primary">{totalCount}</strong> tài khoản
			</span>

			{#if hasActiveFilter}
				<button
					type="button"
					onclick={onResetFilters}
					class="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-border-strong bg-bg-canvas px-3 text-xs font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow"
				>
					<RotateCcw class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
					<span>Xóa lọc</span>
				</button>
			{/if}

			<button
				type="button"
				data-testid="admin-create-user-btn"
				onclick={onOpenCreateUser}
				class="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs font-extrabold text-text-on-yellow shadow-2xs transition-colors hover:bg-brand-yellow-hover active:bg-brand-yellow-active"
			>
				<UserPlus class="h-4 w-4 shrink-0" aria-hidden="true" />
				<span>+ Tạo người dùng mới</span>
			</button>
		</div>
	</div>
</div>
