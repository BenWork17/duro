<script lang="ts">
	import { RotateCcw, Search, UserPlus, X } from '@lucide/svelte';
	import type { AccountStatus, AdminUserFilterParams, JlptLevel, UserRole } from '$types/contracts';

	export type AdminPlanFilter = '' | 'free' | 'pro' | 'pro_expiring' | 'pro_expired' | 'ultra';
	export type AdminSortOption = NonNullable<AdminUserFilterParams['sort']>;

	interface Props {
		searchQuery: string;
		roleFilter: '' | UserRole;
		statusFilter: '' | AccountStatus;
		jlptFilter: '' | JlptLevel;
		planFilter: AdminPlanFilter;
		sortOrder: AdminSortOption;
		totalCount: number;
		onSearchChange: (q: string) => void;
		onRoleChange: (role: '' | UserRole) => void;
		onStatusChange: (status: '' | AccountStatus) => void;
		onJlptChange: (jlpt: '' | JlptLevel) => void;
		onPlanChange: (plan: AdminPlanFilter) => void;
		onSortChange: (sort: AdminSortOption) => void;
		onResetFilters: () => void;
		onOpenCreateUser: () => void;
	}

	let {
		searchQuery,
		roleFilter,
		statusFilter,
		jlptFilter,
		planFilter,
		sortOrder,
		totalCount,
		onSearchChange,
		onRoleChange,
		onStatusChange,
		onJlptChange,
		onPlanChange,
		onSortChange,
		onResetFilters,
		onOpenCreateUser
	}: Props = $props();

	const hasActiveFilter = $derived(
		Boolean(
			searchQuery.trim() ||
				roleFilter ||
				statusFilter ||
				jlptFilter ||
				planFilter ||
				(sortOrder && sortOrder !== 'created_desc')
		)
	);
</script>

<div
	data-testid="admin-user-filters"
	class="space-y-3 rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]"
>
	<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
		<!-- Instant Search Input -->
		<div class="sm:col-span-2 lg:col-span-2">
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

		<!-- Plan Tier Filter -->
		<div>
			<label for="admin-filter-plan" class="mb-1 block text-xs font-bold text-text-secondary">
				Gói cước
			</label>
			<select
				id="admin-filter-plan"
				data-testid="admin-filter-plan"
				value={planFilter}
				onchange={(e) =>
					onPlanChange((e.currentTarget as HTMLSelectElement).value as AdminPlanFilter)}
				class="min-h-[42px] w-full rounded-xl border border-border-strong bg-bg-canvas px-3 text-xs font-semibold text-text-primary focus:border-brand-yellow focus:shadow-[var(--shadow-focus-yellow)] focus:outline-none"
			>
				<option value="">Tất cả gói</option>
				<option value="free">Free</option>
				<option value="pro">Pro đang hoạt động</option>
				<option value="pro_expiring">Pro sắp hết hạn (7 ngày)</option>
				<option value="pro_expired">Pro đã hết hạn</option>
				<option value="ultra">Ultra Vĩnh viễn ∞</option>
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

	<div class="flex flex-wrap items-center justify-between gap-2.5 border-t border-border-default pt-3">
		<div class="flex flex-wrap items-center gap-3">
			<span class="text-xs font-bold text-text-secondary">
				Kết quả: <strong class="text-text-primary">{totalCount}</strong> tài khoản
			</span>

			<div class="flex items-center gap-1.5">
				<label for="admin-sort-users" class="text-xs font-bold text-text-secondary">
					Sắp xếp:
				</label>
				<select
					id="admin-sort-users"
					data-testid="admin-sort-users"
					value={sortOrder}
					onchange={(e) => onSortChange((e.currentTarget as HTMLSelectElement).value)}
					class="min-h-[36px] rounded-xl border border-border-strong bg-bg-canvas px-2.5 text-xs font-semibold text-text-primary focus:border-brand-yellow focus:outline-none"
				>
					<option value="created_desc">Mới tạo gần nhất</option>
					<option value="created_asc">Tạo sớm nhất</option>
					<option value="active_desc">Hoạt động gần nhất</option>
					<option value="cards_desc">Nhiều thẻ FSRS nhất</option>
					<option value="name_asc">Tên A → Z</option>
				</select>
			</div>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			{#if hasActiveFilter}
				<button
					type="button"
					onclick={onResetFilters}
					class="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-border-strong bg-bg-canvas px-3 text-xs font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow"
				>
					<RotateCcw class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
					<span>Xóa lọc</span>
				</button>
			{/if}

			<button
				type="button"
				data-testid="admin-create-user-btn"
				onclick={onOpenCreateUser}
				class="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs font-extrabold text-text-on-yellow shadow-2xs transition-colors hover:bg-brand-yellow-hover active:bg-brand-yellow-active"
			>
				<UserPlus class="h-4 w-4 shrink-0" aria-hidden="true" />
				<span>+ Tạo người dùng mới</span>
			</button>
		</div>
	</div>
</div>
