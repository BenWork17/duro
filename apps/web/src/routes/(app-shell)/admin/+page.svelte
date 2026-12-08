<script lang="ts">
	import { CheckCircle2, Cloud, HardDrive, History, RefreshCw, ShieldCheck, Users } from '@lucide/svelte';
	import { browser } from '$app/environment';
	import { adminClient } from '$api/admin-client';
	import AdminActionConfirmModal, {
		type AdminConfirmActionKind
	} from '$components/admin/AdminActionConfirmModal.svelte';
	import AdminAuditLogTable from '$components/admin/AdminAuditLogTable.svelte';
	import AdminCreateUserModal from '$components/admin/AdminCreateUserModal.svelte';
	import AdminGuardState from '$components/admin/AdminGuardState.svelte';
	import AdminKpiGrid from '$components/admin/AdminKpiGrid.svelte';
	import AdminResetPasswordModal from '$components/admin/AdminResetPasswordModal.svelte';
	import AdminUserDetailDrawer from '$components/admin/AdminUserDetailDrawer.svelte';
	import AdminUserFiltersBar from '$components/admin/AdminUserFiltersBar.svelte';
	import AdminUsersTable from '$components/admin/AdminUsersTable.svelte';
	import { authStore } from '$runes/auth-sync.svelte';
	import type {
		AccountStatus,
		AdminAuditLogEntry,
		AdminCreateUserRequest,
		AdminOverview,
		AdminResetPasswordRequest,
		AdminUserDetail,
		AdminUserListItem,
		JlptLevel,
		UserRole
	} from '$types/contracts';

	type AdminTab = 'users' | 'audit';

	let activeTab = $state<AdminTab>('users');

	// Overview state
	let overview = $state<AdminOverview | null>(null);
	let loadingOverview = $state(false);

	// Users list & filters state
	let users = $state<AdminUserListItem[]>([]);
	let usersTotal = $state(0);
	let usersPage = $state(1);
	let usersPageSize = $state(15);
	let usersTotalPages = $state(1);
	let loadingUsers = $state(false);

	let userSearch = $state('');
	let roleFilter = $state<'' | UserRole>('');
	let statusFilter = $state<'' | AccountStatus>('');
	let jlptFilter = $state<'' | JlptLevel>('');

	// Audit logs state
	let auditLogs = $state<AdminAuditLogEntry[]>([]);
	let auditTotal = $state(0);
	let auditPage = $state(1);
	let auditPageSize = $state(20);
	let auditTotalPages = $state(1);
	let loadingAudit = $state(false);
	let auditActionFilter = $state('');
	let auditSearch = $state('');

	// Feedback & error banners
	let pageErrorVi = $state<string | null>(null);
	let toastNoticeVi = $state<string | null>(null);
	let toastTimer: ReturnType<typeof setTimeout> | null = null;

	// Slide-over Drawer state
	let drawerOpen = $state(false);
	let inspectingUserId = $state<string | null>(null);
	let selectedUserDetail = $state<AdminUserDetail | null>(null);
	let loadingDetail = $state(false);
	let detailErrorVi = $state<string | null>(null);

	// Modals state
	let createModalOpen = $state(false);
	let createSubmitting = $state(false);
	let createErrorVi = $state<string | null>(null);

	let resetPwTarget = $state<AdminUserListItem | null>(null);
	let resetPwSubmitting = $state(false);
	let resetPwErrorVi = $state<string | null>(null);

	let confirmActionKind = $state<AdminConfirmActionKind | null>(null);
	let confirmTargetUser = $state<AdminUserListItem | null>(null);
	let confirmSubmitting = $state(false);
	let confirmErrorVi = $state<string | null>(null);

	let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
	let auditSearchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
	let hydratedForAdminUserId = '';

	/**
	 * Because the signed-in admin (`authStore.user.id`) is guaranteed to be an active admin,
	 * any *other* active admin row in the table means there are at least 2 active admins in total,
	 * even when search filters narrow the visible table rows to 1 item.
	 */
	const effectiveActiveAdminCount = $derived.by(() => {
		const currentId = authStore.user?.id ?? '';
		const otherActiveAdminsVisible = users.filter(
			(u) => u.id !== currentId && u.role === 'admin' && u.status === 'active'
		).length;
		const minKnownActiveAdmins = (authStore.isAdmin ? 1 : 0) + otherActiveAdminsVisible;
		return Math.max(overview?.adminUsersCount ?? 0, minKnownActiveAdmins);
	});

	function showToast(msg: string) {
		toastNoticeVi = msg;
		if (toastTimer) clearTimeout(toastTimer);
		toastTimer = setTimeout(() => {
			toastNoticeVi = null;
		}, 3500);
	}

	async function loadOverview() {
		if (!authStore.isAdmin) return;
		loadingOverview = true;
		try {
			overview = await adminClient.getOverview();
		} catch (err) {
			pageErrorVi =
				err instanceof Error ? err.message : 'Không thể tải chỉ số tổng quan hệ thống.';
		} finally {
			loadingOverview = false;
		}
	}

	async function loadUsers(targetPage = usersPage) {
		if (!authStore.isAdmin) return;
		loadingUsers = true;
		try {
			const res = await adminClient.listUsers({
				q: userSearch.trim() || undefined,
				role: roleFilter || undefined,
				status: statusFilter || undefined,
				jlpt: jlptFilter || undefined,
				page: targetPage,
				pageSize: usersPageSize
			});
			users = res.items;
			usersTotal = res.total;
			usersPage = res.page;
			usersPageSize = res.pageSize;
			usersTotalPages = Math.max(1, res.totalPages);
		} catch (err) {
			pageErrorVi =
				err instanceof Error ? err.message : 'Không thể tải danh sách người dùng.';
		} finally {
			loadingUsers = false;
		}
	}

	async function loadAuditLogs(targetPage = auditPage) {
		if (!authStore.isAdmin) return;
		loadingAudit = true;
		try {
			const res = await adminClient.listAuditLogs({
				q: auditSearch.trim() || undefined,
				action: (auditActionFilter || undefined) as never,
				page: targetPage,
				pageSize: auditPageSize
			});
			auditLogs = res.items;
			auditTotal = res.total;
			auditPage = res.page;
			auditPageSize = res.pageSize;
			auditTotalPages = Math.max(1, res.totalPages);
		} catch (err) {
			pageErrorVi =
				err instanceof Error ? err.message : 'Không thể tải nhật ký quản trị.';
		} finally {
			loadingAudit = false;
		}
	}

	async function refreshAllAdminData() {
		if (!authStore.isAdmin) return;
		pageErrorVi = null;
		await Promise.all([loadOverview(), loadUsers(usersPage), loadAuditLogs(auditPage)]);
	}

	$effect(() => {
		if (!browser) return;
		const adminUid = authStore.isAdmin && authStore.user ? authStore.user.id : '';
		if (adminUid && hydratedForAdminUserId !== adminUid) {
			hydratedForAdminUserId = adminUid;
			void refreshAllAdminData();
		} else if (!adminUid) {
			hydratedForAdminUserId = '';
		}
	});

	$effect(() => {
		return () => {
			if (toastTimer) clearTimeout(toastTimer);
			if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
			if (auditSearchDebounceTimer) clearTimeout(auditSearchDebounceTimer);
		};
	});

	function handleUserSearchChange(q: string) {
		userSearch = q;
		usersPage = 1;
		if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
		searchDebounceTimer = setTimeout(() => {
			void loadUsers(1);
		}, 160);
	}

	function handleRoleFilterChange(role: '' | UserRole) {
		roleFilter = role;
		usersPage = 1;
		void loadUsers(1);
	}

	function handleStatusFilterChange(status: '' | AccountStatus) {
		statusFilter = status;
		usersPage = 1;
		void loadUsers(1);
	}

	function handleJlptFilterChange(jlpt: '' | JlptLevel) {
		jlptFilter = jlpt;
		usersPage = 1;
		void loadUsers(1);
	}

	function handleResetUserFilters() {
		userSearch = '';
		roleFilter = '';
		statusFilter = '';
		jlptFilter = '';
		usersPage = 1;
		void loadUsers(1);
	}

	function handleAuditSearchChange(q: string) {
		auditSearch = q;
		auditPage = 1;
		if (auditSearchDebounceTimer) clearTimeout(auditSearchDebounceTimer);
		auditSearchDebounceTimer = setTimeout(() => {
			void loadAuditLogs(1);
		}, 160);
	}

	function handleAuditActionChange(action: string) {
		auditActionFilter = action;
		auditPage = 1;
		void loadAuditLogs(1);
	}

	async function handleInspectUser(row: AdminUserListItem) {
		inspectingUserId = row.id;
		selectedUserDetail = null;
		detailErrorVi = null;
		drawerOpen = true;
		loadingDetail = true;
		try {
			selectedUserDetail = await adminClient.getUserDetail(row.id);
		} catch (err) {
			detailErrorVi =
				err instanceof Error ? err.message : 'Không thể tải chi tiết tiến độ học viên.';
		} finally {
			loadingDetail = false;
		}
	}

	async function handleCreateUser(payload: AdminCreateUserRequest) {
		createSubmitting = true;
		createErrorVi = null;
		try {
			const created = await adminClient.createUser(payload);
			createModalOpen = false;
			showToast(`Đã tạo tài khoản ${created.displayName} (${created.email}).`);
			await refreshAllAdminData();
		} catch (err) {
			createErrorVi =
				err instanceof Error ? err.message : 'Không thể tạo tài khoản người dùng mới.';
		} finally {
			createSubmitting = false;
		}
	}

	async function handleResetPassword(userId: string, payload: AdminResetPasswordRequest) {
		resetPwSubmitting = true;
		resetPwErrorVi = null;
		try {
			await adminClient.resetUserPassword(userId, payload);
			const targetEmail = resetPwTarget?.email ?? '';
			resetPwTarget = null;
			showToast(`Đã đặt lại mật khẩu và thu hồi phiên cũ của ${targetEmail}.`);
			await refreshAllAdminData();
		} catch (err) {
			resetPwErrorVi =
				err instanceof Error ? err.message : 'Không thể đặt lại mật khẩu cho người dùng.';
		} finally {
			resetPwSubmitting = false;
		}
	}

	function openConfirmModal(kind: AdminConfirmActionKind, user: AdminUserListItem) {
		confirmActionKind = kind;
		confirmTargetUser = user;
		confirmErrorVi = null;
	}

	async function handleConfirmAdminAction(reasonVi: string) {
		if (!confirmTargetUser || !confirmActionKind) return;
		confirmSubmitting = true;
		confirmErrorVi = null;
		const target = confirmTargetUser;
		const kind = confirmActionKind;

		try {
			if (kind === 'role_change') {
				const nextRole: UserRole = target.role === 'admin' ? 'user' : 'admin';
				await adminClient.setUserRole(target.id, {
					role: nextRole,
					reasonVi: reasonVi || undefined
				});
				showToast(
					`Đã chuyển vai trò ${target.displayName} sang ${nextRole === 'admin' ? 'Quản trị viên' : 'Học viên'}.`
				);
			} else if (kind === 'status_change') {
				const nextStatus: AccountStatus = target.status === 'active' ? 'suspended' : 'active';
				await adminClient.setUserStatus(target.id, {
					status: nextStatus,
					reasonVi: reasonVi || undefined
				});
				showToast(
					nextStatus === 'suspended'
						? `Đã tạm khóa tài khoản ${target.displayName}.`
						: `Đã mở khóa tài khoản ${target.displayName}.`
				);
			} else if (kind === 'delete') {
				await adminClient.deleteUser(target.id, reasonVi || undefined);
				if (inspectingUserId === target.id) {
					drawerOpen = false;
					selectedUserDetail = null;
					inspectingUserId = null;
				}
				showToast(`Đã xóa vĩnh viễn tài khoản ${target.displayName} (${target.email}).`);
			}

			confirmTargetUser = null;
			confirmActionKind = null;
			await refreshAllAdminData();

			if (drawerOpen && inspectingUserId) {
				selectedUserDetail = await adminClient.getUserDetail(inspectingUserId);
			}
		} catch (err) {
			confirmErrorVi =
				err instanceof Error ? err.message : 'Thao tác quản trị không thành công.';
		} finally {
			confirmSubmitting = false;
		}
	}
</script>

<svelte:head>
	<title>Cổng Quản Trị Người Dùng, Phân Quyền RBAC &amp; Nhật Ký Hệ Thống | Duro</title>
</svelte:head>

<div class="space-y-5">
	<!-- Top Page Header -->
	<header class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
		<div class="flex items-center gap-3.5">
			<span
				class="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-yellow text-text-on-yellow shadow-2xs"
				aria-hidden="true"
			>
				<ShieldCheck class="h-5 w-5" />
			</span>
			<div>
				<div class="flex flex-wrap items-center gap-2">
					<h1 class="text-lg font-extrabold text-text-primary sm:text-xl">
						Cổng Quản Trị Hệ Thống Duro
					</h1>
					<span
						class="inline-flex items-center gap-1 rounded-full border border-border-strong bg-bg-subtle px-2.5 py-0.5 text-[11px] font-bold text-text-primary"
					>
						{#if authStore.mode === 'local_vault'}
							<HardDrive class="h-3 w-3 text-brand-yellow-text" aria-hidden="true" />
							<span>Local Vault SPA</span>
						{:else}
							<Cloud class="h-3 w-3 text-brand-yellow-text" aria-hidden="true" />
							<span>Cloud API (Go + SQLite)</span>
						{/if}
					</span>
				</div>
				<p class="mt-0.5 text-xs text-text-secondary">
					Quản lý người dùng, phân quyền RBAC, theo dõi tiến độ 5 màu FSRS v5 và nhật ký kiểm toán quản trị.
				</p>
			</div>
		</div>

		{#if authStore.status === 'authenticated' && authStore.isAdmin}
			<button
				type="button"
				data-testid="admin-refresh-btn"
				onclick={() => void refreshAllAdminData()}
				disabled={loadingOverview || loadingUsers || loadingAudit}
				class="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-border-strong bg-bg-canvas px-3.5 py-2 text-xs font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow disabled:cursor-not-allowed disabled:text-text-muted"
			>
				<RefreshCw
					class="h-3.5 w-3.5 {loadingOverview || loadingUsers || loadingAudit
						? 'animate-spin'
						: ''}"
					aria-hidden="true"
				/>
				<span>Làm mới dữ liệu</span>
			</button>
		{/if}
	</header>

	<!-- Guard States vs Authenticated Admin Workspace -->
	{#if authStore.status === 'initializing'}
		<AdminGuardState mode="initializing" />
	{:else if authStore.status === 'guest' || !authStore.user}
		<AdminGuardState
			mode="guest"
			onDemoAdminSuccess={() => {
				void refreshAllAdminData();
			}}
		/>
	{:else if !authStore.isAdmin}
		<AdminGuardState mode="forbidden" />
	{:else}
		{#if toastNoticeVi}
			<div
				role="status"
				aria-live="polite"
				data-testid="admin-toast-notice"
				class="flex items-center gap-2 rounded-2xl border border-brand-yellow bg-bg-yellow-soft px-4 py-3 text-xs font-bold text-text-on-yellow"
			>
				<CheckCircle2 class="h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				<span>{toastNoticeVi}</span>
			</div>
		{/if}

		{#if pageErrorVi}
			<div
				role="alert"
				class="rounded-2xl border border-error-fg/30 bg-error-bg px-4 py-3 text-xs font-semibold text-error-fg"
			>
				{pageErrorVi}
			</div>
		{/if}

		<!-- 4 Overview KPI Cards -->
		<AdminKpiGrid {overview} loading={loadingOverview} />

		<!-- WAI-ARIA 1.2 Tablist (Users vs Audit Logs) -->
		<div
			role="tablist"
			aria-label="Phân khu quản trị hệ thống"
			class="inline-flex flex-wrap items-center gap-1.5 rounded-2xl border border-border-default bg-bg-surface p-1.5 shadow-[var(--shadow-card)]"
		>
			<button
				type="button"
				role="tab"
				id="admin-tab-users"
				data-testid="admin-tab-users"
				aria-selected={activeTab === 'users'}
				aria-controls="admin-panel-users"
				onclick={() => (activeTab = 'users')}
				class="inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold transition-colors {activeTab ===
				'users'
					? 'bg-brand-yellow text-text-on-yellow shadow-2xs'
					: 'text-text-secondary hover:bg-bg-subtle hover:text-text-primary'}"
			>
				<Users class="h-4 w-4 shrink-0" aria-hidden="true" />
				<span>Người dùng ({usersTotal})</span>
			</button>

			<button
				type="button"
				role="tab"
				id="admin-tab-audit"
				data-testid="admin-tab-audit"
				aria-selected={activeTab === 'audit'}
				aria-controls="admin-panel-audit"
				onclick={() => {
					activeTab = 'audit';
					void loadAuditLogs(auditPage);
				}}
				class="inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold transition-colors {activeTab ===
				'audit'
					? 'bg-brand-yellow text-text-on-yellow shadow-2xs'
					: 'text-text-secondary hover:bg-bg-subtle hover:text-text-primary'}"
			>
				<History class="h-4 w-4 shrink-0" aria-hidden="true" />
				<span>Nhật ký Quản trị ({auditTotal})</span>
			</button>
		</div>

		<!-- Tabpanel 1: Users Management (kept in DOM so aria-controls always resolves) -->
		<div
			id="admin-panel-users"
			role="tabpanel"
			aria-labelledby="admin-tab-users"
			class={activeTab === 'users' ? 'space-y-4' : 'hidden'}
		>
			<AdminUserFiltersBar
				searchQuery={userSearch}
				{roleFilter}
				{statusFilter}
				{jlptFilter}
				totalCount={usersTotal}
				onSearchChange={handleUserSearchChange}
				onRoleChange={handleRoleFilterChange}
				onStatusChange={handleStatusFilterChange}
				onJlptChange={handleJlptFilterChange}
				onResetFilters={handleResetUserFilters}
				onOpenCreateUser={() => {
					createErrorVi = null;
					createModalOpen = true;
				}}
			/>

			<AdminUsersTable
				{users}
				total={usersTotal}
				page={usersPage}
				pageSize={usersPageSize}
				totalPages={usersTotalPages}
				currentUserId={authStore.user.id}
				activeAdminCount={effectiveActiveAdminCount}
				loading={loadingUsers}
				onPageChange={(next) => {
					usersPage = next;
					void loadUsers(next);
				}}
				onInspectUser={handleInspectUser}
				onRequestToggleRole={(u) => openConfirmModal('role_change', u)}
				onRequestToggleStatus={(u) => openConfirmModal('status_change', u)}
				onRequestResetPassword={(u) => {
					resetPwErrorVi = null;
					resetPwTarget = u;
				}}
				onRequestDeleteUser={(u) => openConfirmModal('delete', u)}
			/>
		</div>

		<!-- Tabpanel 2: Admin Audit Logs (kept in DOM so aria-controls always resolves) -->
		<div
			id="admin-panel-audit"
			role="tabpanel"
			aria-labelledby="admin-tab-audit"
			class={activeTab === 'audit' ? 'space-y-4' : 'hidden'}
		>
			<AdminAuditLogTable
				logs={auditLogs}
				total={auditTotal}
				page={auditPage}
				pageSize={auditPageSize}
				totalPages={auditTotalPages}
				actionFilter={auditActionFilter}
				searchQuery={auditSearch}
				loading={loadingAudit}
				onActionFilterChange={handleAuditActionChange}
				onSearchChange={handleAuditSearchChange}
				onPageChange={(next) => {
					auditPage = next;
					void loadAuditLogs(next);
				}}
			/>
		</div>

		<!-- Slide-over Learner Detail Drawer -->
		<AdminUserDetailDrawer
			open={drawerOpen}
			detail={selectedUserDetail}
			loading={loadingDetail}
			errorVi={detailErrorVi}
			onClose={() => (drawerOpen = false)}
		/>

		<!-- Create User Modal -->
		<AdminCreateUserModal
			open={createModalOpen}
			submitting={createSubmitting}
			errorVi={createErrorVi}
			onClose={() => (createModalOpen = false)}
			onSubmit={handleCreateUser}
		/>

		<!-- Reset Password Modal -->
		<AdminResetPasswordModal
			open={resetPwTarget !== null}
			targetUser={resetPwTarget}
			submitting={resetPwSubmitting}
			errorVi={resetPwErrorVi}
			onClose={() => (resetPwTarget = null)}
			onSubmit={handleResetPassword}
		/>

		<!-- Role / Status / Delete Confirmation Modal -->
		<AdminActionConfirmModal
			open={confirmTargetUser !== null && confirmActionKind !== null}
			actionKind={confirmActionKind}
			targetUser={confirmTargetUser}
			submitting={confirmSubmitting}
			errorVi={confirmErrorVi}
			onClose={() => {
				confirmTargetUser = null;
				confirmActionKind = null;
			}}
			onConfirm={handleConfirmAdminAction}
		/>
	{/if}
</div>
