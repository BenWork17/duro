<script lang="ts">
	import {
		AlertTriangle,
		CheckCircle2,
		Cloud,
		Crown,
		HardDrive,
		History,
		RefreshCw,
		ShieldCheck,
		Sliders,
		Sparkles,
		Users,
		Wrench
	} from '@lucide/svelte';
	import { browser } from '$app/environment';
	import { adminClient } from '$api/admin-client';
	import AdminActionConfirmModal, {
		type AdminConfirmActionKind
	} from '$components/admin/AdminActionConfirmModal.svelte';
	import AdminAuditLogTable from '$components/admin/AdminAuditLogTable.svelte';
	import AdminBillingMasterCard from '$components/admin/AdminBillingMasterCard.svelte';
	import AdminBillingPanel from '$components/admin/AdminBillingPanel.svelte';
	import AdminBillingToggleConfirmModal from '$components/admin/AdminBillingToggleConfirmModal.svelte';
	import AdminCreateUserModal from '$components/admin/AdminCreateUserModal.svelte';
	import AdminGuardState from '$components/admin/AdminGuardState.svelte';
	import AdminKpiGrid from '$components/admin/AdminKpiGrid.svelte';
	import AdminResetPasswordModal from '$components/admin/AdminResetPasswordModal.svelte';
	import AdminUserDetailDrawer from '$components/admin/AdminUserDetailDrawer.svelte';
	import AdminUserFiltersBar, {
		type AdminPlanFilter,
		type AdminSortOption
	} from '$components/admin/AdminUserFiltersBar.svelte';
	import AdminUsersTable from '$components/admin/AdminUsersTable.svelte';
	import { authStore } from '$runes/auth-sync.svelte';
	import { entitlements } from '$runes/entitlements.svelte';
	import type {
		AccountStatus,
		AdminAuditLogEntry,
		AdminBillingSettingsResponse,
		AdminCreateRedeemCodeRequest,
		AdminCreateUserRequest,
		AdminOverview,
		AdminResetPasswordRequest,
		AdminUpdateBillingSettingsRequest,
		AdminUpdateUserPlanRequest,
		AdminUpdateUserRequest,
		AdminUserDetail,
		AdminUserListItem,
		JlptLevel,
		RedemptionCodeItem,
		UserRole
	} from '$types/contracts';

	type AdminTab = 'users' | 'billing' | 'system' | 'audit';

	let activeTab = $state<AdminTab>('users');

	// Overview & Billing settings state
	let overview = $state<AdminOverview | null>(null);
	let loadingOverview = $state(false);
	let billingResponse = $state<AdminBillingSettingsResponse | null>(null);
	let loadingBilling = $state(false);

	// Redeem codes state (lazy-loaded on billing tab)
	let redeemCodes = $state<RedemptionCodeItem[]>([]);
	let loadingCodes = $state(false);
	let codesLoadedOnce = false;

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
	let planFilter = $state<AdminPlanFilter>('');
	let sortOrder = $state<AdminSortOption>('created_desc');

	// Audit logs state (lazy-loaded on audit tab)
	let auditLogs = $state<AdminAuditLogEntry[]>([]);
	let auditTotal = $state(0);
	let auditPage = $state(1);
	let auditPageSize = $state(20);
	let auditTotalPages = $state(1);
	let loadingAudit = $state(false);
	let auditActionFilter = $state('');
	let auditSearch = $state('');
	let auditLoadedOnce = $state(false);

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

	// Billing toggle 2-step modal state
	let billingToggleModalOpen = $state(false);
	let billingToggleTarget = $state(false);
	let billingToggleSubmitting = $state(false);
	let billingToggleErrorVi = $state<string | null>(null);

	let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
	let auditSearchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
	let hydratedForAdminUserId = '';

	const effectiveActiveAdminCount = $derived.by(() => {
		const currentId = authStore.user?.id ?? '';
		const otherActiveAdminsVisible = users.filter(
			(u) => u.id !== currentId && u.role === 'admin' && u.status === 'active'
		).length;
		const minKnownActiveAdmins = (authStore.isAdmin ? 1 : 0) + otherActiveAdminsVisible;
		return Math.max(
			overview?.activeAdminsCount ?? overview?.adminUsersCount ?? 0,
			minKnownActiveAdmins
		);
	});

	const billingEnabledLive = $derived(
		billingResponse?.settings?.billingEnabled ?? overview?.billingEnabled ?? false
	);
	const maintenanceModeLive = $derived(
		Boolean(billingResponse?.settings?.maintenanceMode ?? entitlements.data.maintenanceMode)
	);

	function showToast(msg: string) {
		toastNoticeVi = msg;
		if (toastTimer) clearTimeout(toastTimer);
		toastTimer = setTimeout(() => {
			toastNoticeVi = null;
		}, 4000);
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

	async function loadBillingSettings() {
		if (!authStore.isAdmin) return;
		loadingBilling = true;
		try {
			billingResponse = await adminClient.getBillingSettings();
		} catch (err) {
			pageErrorVi =
				err instanceof Error ? err.message : 'Không thể tải cấu hình Billing & Hệ thống.';
		} finally {
			loadingBilling = false;
		}
	}

	async function loadRedeemCodes() {
		if (!authStore.isAdmin) return;
		loadingCodes = true;
		try {
			redeemCodes = await adminClient.listRedeemCodes();
			codesLoadedOnce = true;
		} catch (err) {
			pageErrorVi =
				err instanceof Error ? err.message : 'Không thể tải danh sách mã kích hoạt.';
		} finally {
			loadingCodes = false;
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
				plan: planFilter || undefined,
				sort: sortOrder || 'created_desc',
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
			auditLoadedOnce = true;
		} catch (err) {
			pageErrorVi =
				err instanceof Error ? err.message : 'Không thể tải nhật ký quản trị.';
		} finally {
			loadingAudit = false;
		}
	}

	async function refreshActiveAdminData() {
		if (!authStore.isAdmin) return;
		pageErrorVi = null;
		const tasks: Promise<unknown>[] = [loadOverview(), loadBillingSettings(), loadUsers(usersPage)];
		if (activeTab === 'billing' || codesLoadedOnce) {
			tasks.push(loadRedeemCodes());
		}
		if (activeTab === 'audit' || auditLoadedOnce) {
			tasks.push(loadAuditLogs(auditPage));
		}
		await Promise.all(tasks);
	}

	function selectTab(tab: AdminTab) {
		activeTab = tab;
		if (tab === 'billing' && !codesLoadedOnce) {
			void loadRedeemCodes();
		}
		if (tab === 'audit') {
			void loadAuditLogs(auditPage);
		}
	}

	$effect(() => {
		if (!browser) return;
		const adminUid = authStore.isAdmin && authStore.user ? authStore.user.id : '';
		if (adminUid && hydratedForAdminUserId !== adminUid) {
			hydratedForAdminUserId = adminUid;
			codesLoadedOnce = false;
			auditLoadedOnce = false;
			// Do NOT eagerly fetch audit logs while on the default 'users' tab
			void Promise.all([loadOverview(), loadBillingSettings(), loadUsers(1)]);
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

	function handlePlanFilterChange(plan: AdminPlanFilter) {
		planFilter = plan;
		usersPage = 1;
		void loadUsers(1);
	}

	function handleSortChange(sort: AdminSortOption) {
		sortOrder = sort;
		usersPage = 1;
		void loadUsers(1);
	}

	function handleResetUserFilters() {
		userSearch = '';
		roleFilter = '';
		statusFilter = '';
		jlptFilter = '';
		planFilter = '';
		sortOrder = 'created_desc';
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

	async function handleUpdateUserPlan(userId: string, req: AdminUpdateUserPlanRequest) {
		await adminClient.updateUserPlan(userId, req);
		await entitlements.refresh({ broadcast: true });
		showToast(`Đã cập nhật gói cước (${req.planTier.toUpperCase()}) cho người dùng.`);
		await refreshActiveAdminData();
		if (drawerOpen && inspectingUserId === userId) {
			selectedUserDetail = await adminClient.getUserDetail(userId);
		}
	}

	async function handleUpdateUserProfile(userId: string, req: AdminUpdateUserRequest) {
		await adminClient.updateUser(userId, req);
		showToast('Đã cập nhật hồ sơ học viên thành công.');
		await refreshActiveAdminData();
		if (drawerOpen && inspectingUserId === userId) {
			selectedUserDetail = await adminClient.getUserDetail(userId);
		}
	}

	async function handleConfirmBillingToggle(targetEnabled: boolean, reasonVi: string) {
		billingToggleSubmitting = true;
		billingToggleErrorVi = null;
		try {
			billingResponse = await adminClient.updateBillingSettings({
				billingEnabled: targetEnabled,
				reasonVi
			});
			await entitlements.refresh({ broadcast: true });
			billingToggleModalOpen = false;
			showToast(
				targetEnabled
					? 'Đã BẬT chế độ tính phí Free / Pro / Ultra trên toàn hệ thống.'
					: 'Đã TẮT thu phí — toàn hệ thống đang mở miễn phí 100%.'
			);
			await refreshActiveAdminData();
		} catch (err) {
			billingToggleErrorVi =
				err instanceof Error ? err.message : 'Không thể chuyển chế độ tính phí.';
		} finally {
			billingToggleSubmitting = false;
		}
	}

	async function handleSaveBillingOrSystemSettings(req: AdminUpdateBillingSettingsRequest) {
		billingResponse = await adminClient.updateBillingSettings(req);
		await entitlements.refresh({ broadcast: true });
		showToast('Đã lưu cấu hình hệ thống & gói cước (Config v' + billingResponse.configVersion + ').');
		await refreshActiveAdminData();
	}

	async function handleCreateRedeemCode(req: AdminCreateRedeemCodeRequest) {
		const created = await adminClient.createRedeemCode(req);
		showToast(`Đã tạo mã kích hoạt ${created.code} (${created.planTier.toUpperCase()}).`);
		await loadRedeemCodes();
		if (auditLoadedOnce) void loadAuditLogs(auditPage);
	}

	async function handleRevokeRedeemCode(code: string) {
		await adminClient.revokeRedeemCode(code, 'Quản trị viên thu hồi mã kích hoạt');
		showToast(`Đã thu hồi mã ${code}.`);
		await loadRedeemCodes();
		if (auditLoadedOnce) void loadAuditLogs(auditPage);
	}

	async function handlePurgeAiCache(): Promise<string> {
		const res = await adminClient.purgeAiCache();
		const msg = res.messageVi || 'Đã làm sạch bộ nhớ đệm AI Sensei.';
		showToast(msg);
		await loadOverview();
		if (auditLoadedOnce) void loadAuditLogs(auditPage);
		return msg;
	}

	async function handleCreateUser(payload: AdminCreateUserRequest) {
		createSubmitting = true;
		createErrorVi = null;
		try {
			const created = await adminClient.createUser(payload);
			createModalOpen = false;
			showToast(`Đã tạo tài khoản ${created.displayName} (${created.email}).`);
			await refreshActiveAdminData();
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
			await refreshActiveAdminData();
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
			await refreshActiveAdminData();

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
	<title>Cổng Quản Trị Người Dùng, Gói Cước, AI &amp; Nhật Ký Hệ Thống | Duro</title>
</svelte:head>

<div class="space-y-5">
	<!-- Top Page Header with Live Status Pills -->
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

					{#if authStore.status === 'authenticated' && authStore.isAdmin}
						<span
							data-testid="admin-header-billing-pill"
							class="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold {billingEnabledLive
								? 'bg-brand-yellow text-text-on-yellow'
								: 'border border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'}"
						>
							<Crown class="h-3 w-3" aria-hidden="true" />
							<span>Billing: {billingEnabledLive ? 'BẬT' : 'TẮT (Free 100%)'}</span>
						</span>

						<span
							class="inline-flex items-center gap-1 rounded-full border border-border-default bg-bg-canvas px-2.5 py-0.5 text-[11px] font-bold text-text-secondary"
						>
							<Sparkles class="h-3 w-3 text-brand-yellow-text" aria-hidden="true" />
							<span>AI: {overview?.aiBackendMode || 'local_demo'}</span>
						</span>

						{#if maintenanceModeLive}
							<span
								class="inline-flex items-center gap-1 rounded-full bg-warning-bg px-2.5 py-0.5 text-[11px] font-extrabold text-warning-fg"
							>
								<Wrench class="h-3 w-3" aria-hidden="true" />
								<span>Đang Bảo trì</span>
							</span>
						{/if}
					{/if}
				</div>
				<p class="mt-0.5 text-xs text-text-secondary">
					Quản lý người dùng RBAC, bật/tắt chế độ tính phí Free/Pro/Ultra, hạn mức AI, mã kích hoạt và nhật ký kiểm toán.
				</p>
			</div>
		</div>

		{#if authStore.status === 'authenticated' && authStore.isAdmin}
			<button
				type="button"
				data-testid="admin-refresh-btn"
				onclick={() => void refreshActiveAdminData()}
				disabled={loadingOverview || loadingUsers || loadingAudit || loadingBilling}
				class="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-border-strong bg-bg-canvas px-3.5 py-2 text-xs font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow disabled:cursor-not-allowed disabled:text-text-muted"
			>
				<RefreshCw
					class="h-3.5 w-3.5 {loadingOverview || loadingUsers || loadingAudit || loadingBilling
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
				void refreshActiveAdminData();
			}}
		/>
	{:else if !authStore.isAdmin}
		<AdminGuardState mode="forbidden" />
	{:else}
		{#if authStore.mode === 'local_vault'}
			<div
				role="status"
				class="flex items-start gap-2.5 rounded-2xl border border-warning-fg/30 bg-warning-bg px-4 py-3 text-xs font-medium text-warning-fg"
			>
				<AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
				<p>
					<strong>Chế độ Local Vault SPA (Trình duyệt cục bộ):</strong> Mọi thay đổi người dùng, gói cước và cấu hình đang được lưu trực tiếp trong IndexedDB của trình duyệt này, chưa kết nối Go Cloud API tập trung.
				</p>
			</div>
		{/if}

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

		<!-- Master Billing Kill-Switch Card -->
		<AdminBillingMasterCard
			{billingResponse}
			{overview}
			loading={loadingBilling}
			onRequestToggleBilling={(next) => {
				billingToggleTarget = next;
				billingToggleErrorVi = null;
				billingToggleModalOpen = true;
			}}
		/>

		<!-- Overview KPI Cards + FSRS & JLPT Distribution -->
		<AdminKpiGrid {overview} loading={loadingOverview} />

		<!-- WAI-ARIA 1.2 4-Tab Bar -->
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
				onclick={() => selectTab('users')}
				class="inline-flex min-h-[40px] items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-extrabold transition-colors {activeTab ===
				'users'
					? 'bg-brand-yellow text-text-on-yellow shadow-2xs'
					: 'text-text-secondary hover:bg-bg-subtle hover:text-text-primary'}"
			>
				<Users class="h-4 w-4 shrink-0" aria-hidden="true" />
				<span>Tổng quan &amp; Người dùng ({usersTotal})</span>
			</button>

			<button
				type="button"
				role="tab"
				id="admin-tab-billing"
				data-testid="admin-tab-billing"
				aria-selected={activeTab === 'billing'}
				aria-controls="admin-panel-billing"
				onclick={() => selectTab('billing')}
				class="inline-flex min-h-[40px] items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-extrabold transition-colors {activeTab ===
				'billing'
					? 'bg-brand-yellow text-text-on-yellow shadow-2xs'
					: 'text-text-secondary hover:bg-bg-subtle hover:text-text-primary'}"
			>
				<Crown class="h-4 w-4 shrink-0" aria-hidden="true" />
				<span>Gói &amp; Tính phí</span>
			</button>

			<button
				type="button"
				role="tab"
				id="admin-tab-system"
				data-testid="admin-tab-system"
				aria-selected={activeTab === 'system'}
				aria-controls="admin-panel-system"
				onclick={() => selectTab('system')}
				class="inline-flex min-h-[40px] items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-extrabold transition-colors {activeTab ===
				'system'
					? 'bg-brand-yellow text-text-on-yellow shadow-2xs'
					: 'text-text-secondary hover:bg-bg-subtle hover:text-text-primary'}"
			>
				<Sliders class="h-4 w-4 shrink-0" aria-hidden="true" />
				<span>Hệ thống &amp; AI</span>
			</button>

			<button
				type="button"
				role="tab"
				id="admin-tab-audit"
				data-testid="admin-tab-audit"
				aria-selected={activeTab === 'audit'}
				aria-controls="admin-panel-audit"
				onclick={() => selectTab('audit')}
				class="inline-flex min-h-[40px] items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-extrabold transition-colors {activeTab ===
				'audit'
					? 'bg-brand-yellow text-text-on-yellow shadow-2xs'
					: 'text-text-secondary hover:bg-bg-subtle hover:text-text-primary'}"
			>
				<History class="h-4 w-4 shrink-0" aria-hidden="true" />
				<span>Nhật ký Kiểm toán{auditLoadedOnce ? ` (${auditTotal})` : ''}</span>
			</button>
		</div>

		<!-- Tabpanel 1: Users Management -->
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
				{planFilter}
				{sortOrder}
				totalCount={usersTotal}
				onSearchChange={handleUserSearchChange}
				onRoleChange={handleRoleFilterChange}
				onStatusChange={handleStatusFilterChange}
				onJlptChange={handleJlptFilterChange}
				onPlanChange={handlePlanFilterChange}
				onSortChange={handleSortChange}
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
				billingEnabled={billingEnabledLive}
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

		<!-- Tabpanel 2: Billing Plans & Redeem Codes -->
		<div
			id="admin-panel-billing"
			role="tabpanel"
			aria-labelledby="admin-tab-billing"
			class={activeTab === 'billing' ? 'space-y-4' : 'hidden'}
		>
			<AdminBillingPanel
				section="billing"
				{billingResponse}
				{overview}
				{redeemCodes}
				{loadingCodes}
				onSaveSettings={handleSaveBillingOrSystemSettings}
				onCreateCode={handleCreateRedeemCode}
				onRevokeCode={handleRevokeRedeemCode}
				onPurgeAiCache={handlePurgeAiCache}
			/>
		</div>

		<!-- Tabpanel 3: System & AI Controls -->
		<div
			id="admin-panel-system"
			role="tabpanel"
			aria-labelledby="admin-tab-system"
			class={activeTab === 'system' ? 'space-y-4' : 'hidden'}
		>
			<AdminBillingPanel
				section="system"
				{billingResponse}
				{overview}
				{redeemCodes}
				{loadingCodes}
				onSaveSettings={handleSaveBillingOrSystemSettings}
				onCreateCode={handleCreateRedeemCode}
				onRevokeCode={handleRevokeRedeemCode}
				onPurgeAiCache={handlePurgeAiCache}
			/>
		</div>

		<!-- Tabpanel 4: Admin Audit Logs (Lazy-loaded on tab click) -->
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
			billingEnabled={billingEnabledLive}
			onClose={() => (drawerOpen = false)}
			onUpdatePlan={handleUpdateUserPlan}
			onUpdateProfile={handleUpdateUserProfile}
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

		<!-- Master Billing Toggle 2-Step Confirmation Modal -->
		<AdminBillingToggleConfirmModal
			open={billingToggleModalOpen}
			targetEnabled={billingToggleTarget}
			{overview}
			submitting={billingToggleSubmitting}
			errorVi={billingToggleErrorVi}
			onClose={() => (billingToggleModalOpen = false)}
			onConfirm={handleConfirmBillingToggle}
		/>
	{/if}
</div>
