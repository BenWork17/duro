<script lang="ts">
	import {
		AlertTriangle,
		CheckCircle2,
		Cloud,
		HardDrive,
		LogIn,
		LogOut,
		RefreshCw,
		Settings,
		ShieldCheck,
		UserPlus
	} from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { authStore } from '$runes/auth-sync.svelte';

	let menuOpen = $state(false);
	let containerEl = $state<HTMLDivElement | null>(null);
	let syncingManual = $state(false);

	const avatarInitials = $derived.by(() => {
		const raw = (authStore.user?.displayName || authStore.user?.email || 'D').trim();
		const parts = raw.split(/\s+/).filter(Boolean);
		if (parts.length >= 2) {
			return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
		}
		return raw.slice(0, 2).toUpperCase();
	});

	const syncBadgeMeta = $derived.by(() => {
		switch (authStore.visualSyncState) {
			case 'syncing':
				return {
					labelVi: 'Đang đồng bộ...',
					pillClass: 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
				};
			case 'synced_cloud':
				return {
					labelVi: 'Đã đồng bộ Cloud',
					pillClass: 'border-brand-yellow/60 bg-bg-yellow-tint text-text-on-yellow'
				};
			case 'local_account':
				return {
					labelVi: 'Kho tài khoản cục bộ',
					pillClass: 'border-border-strong bg-bg-subtle text-text-primary'
				};
			case 'sync_error':
				return {
					labelVi: 'Lỗi đồng bộ',
					pillClass: 'border-error-fg/30 bg-error-bg text-error-fg'
				};
			default:
				return {
					labelVi: 'Chưa đồng bộ',
					pillClass: 'border-border-default bg-bg-subtle text-text-secondary'
				};
		}
	});

	function handleWindowClick(e: MouseEvent) {
		if (!menuOpen) return;
		const target = e.target as Node | null;
		if (containerEl && target && !containerEl.contains(target)) {
			menuOpen = false;
		}
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (menuOpen && e.key === 'Escape') {
			menuOpen = false;
		}
	}

	async function handleSyncNow() {
		if (syncingManual) return;
		syncingManual = true;
		try {
			await authStore.syncNow();
		} catch {
			// Error surfaced via authStore.syncErrorVi
		} finally {
			syncingManual = false;
		}
	}

	async function handleLogout() {
		menuOpen = false;
		await authStore.logout();
		await goto(resolve('/'));
	}
</script>

<svelte:window onclick={handleWindowClick} onkeydown={handleWindowKeydown} />

<div bind:this={containerEl} class="relative shrink-0">
	{#if authStore.status === 'initializing'}
		<div
			aria-hidden="true"
			class="h-10 w-24 animate-pulse rounded-xl border border-border-default bg-bg-subtle"
		></div>
	{:else if authStore.status === 'authenticated' && authStore.user}
		<button
			type="button"
			data-testid="account-menu-trigger"
			aria-expanded={menuOpen}
			aria-controls="duro-account-popover"
			onclick={() => (menuOpen = !menuOpen)}
			class="inline-flex h-10 items-center gap-2 rounded-xl border border-border-strong bg-bg-surface px-2.5 text-xs font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow"
		>
			<span
				class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-yellow text-[11px] font-extrabold text-text-on-yellow"
				aria-hidden="true"
			>
				{avatarInitials}
			</span>

			<span class="sr-only sm:not-sr-only sm:max-w-[112px] sm:truncate">
				{authStore.user.displayName}
			</span>

			{#if authStore.isAdmin}
				<span
					data-testid="header-admin-badge"
					class="rounded-full bg-brand-yellow px-1.5 py-0.5 text-[10px] font-extrabold text-text-on-yellow"
				>
					Admin
				</span>
			{/if}

			<span class="sr-only"> — Tài khoản và đồng bộ</span>
		</button>

		{#if menuOpen}
			<div
				id="duro-account-popover"
				data-testid="account-menu-popover"
				class="absolute right-0 z-50 mt-2 w-72 rounded-2xl border border-border-strong bg-bg-surface p-3.5 shadow-[var(--shadow-card-hover)]"
			>
				<div class="border-b border-border-default pb-3">
					<div class="flex items-start justify-between gap-2">
						<div class="min-w-0">
							<p class="truncate text-sm font-extrabold text-text-primary">
								{authStore.user.displayName}
							</p>
							<p class="truncate text-xs text-text-secondary">{authStore.user.email}</p>
						</div>

						{#if authStore.isAdmin}
							<span
								class="shrink-0 rounded-full border border-brand-yellow bg-brand-yellow px-2 py-0.5 text-[10px] font-extrabold text-text-on-yellow"
							>
								Quản trị viên
							</span>
						{:else}
							<span
								class="shrink-0 rounded-full border border-border-strong bg-bg-subtle px-2 py-0.5 text-[10px] font-bold text-text-primary"
							>
								Học viên · {authStore.user.targetJlptLevel || 'N3'}
							</span>
						{/if}
					</div>

					<div class="mt-2.5 flex items-center justify-between gap-2">
						<span
							class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold {syncBadgeMeta.pillClass}"
						>
							{#if authStore.visualSyncState === 'syncing' || syncingManual}
								<RefreshCw class="h-3 w-3 animate-spin" aria-hidden="true" />
							{:else if authStore.visualSyncState === 'synced_cloud'}
								<CheckCircle2 class="h-3 w-3" aria-hidden="true" />
							{:else if authStore.visualSyncState === 'local_account'}
								<HardDrive class="h-3 w-3" aria-hidden="true" />
							{:else if authStore.visualSyncState === 'sync_error'}
								<AlertTriangle class="h-3 w-3" aria-hidden="true" />
							{:else}
								<Cloud class="h-3 w-3" aria-hidden="true" />
							{/if}
							<span>{syncBadgeMeta.labelVi}</span>
						</span>
					</div>

					{#if authStore.syncErrorVi}
						<p class="mt-1.5 text-[11px] font-semibold text-error-fg">
							{authStore.syncErrorVi}
						</p>
					{/if}
				</div>

				<div class="mt-2.5 space-y-1">
					{#if authStore.isAdmin}
						<a
							href={resolve('/admin')}
							data-testid="account-menu-admin-link"
							onclick={() => (menuOpen = false)}
							class="flex w-full items-center gap-2.5 rounded-xl bg-bg-yellow-soft px-3 py-2 text-xs font-extrabold text-text-on-yellow transition-colors hover:bg-brand-yellow"
						>
							<ShieldCheck class="h-4 w-4 shrink-0" aria-hidden="true" />
							<span>Quản trị Web (/admin)</span>
						</a>
					{/if}

					<button
						type="button"
						onclick={handleSyncNow}
						disabled={syncingManual || authStore.syncState === 'syncing'}
						class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-text-primary transition-colors hover:bg-bg-subtle disabled:cursor-not-allowed disabled:text-text-muted"
					>
						<RefreshCw
							class="h-4 w-4 shrink-0 {syncingManual ? 'animate-spin' : ''}"
							aria-hidden="true"
						/>
						<span>Đồng bộ tiến độ ngay</span>
					</button>

					<a
						href={resolve('/settings')}
						onclick={() => (menuOpen = false)}
						class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-text-primary transition-colors hover:bg-bg-subtle"
					>
						<Settings class="h-4 w-4 shrink-0" aria-hidden="true" />
						<span>Tài khoản &amp; Cài đặt</span>
					</a>

					<button
						type="button"
						data-testid="account-menu-logout-btn"
						onclick={handleLogout}
						class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-bold text-error-fg transition-colors hover:bg-error-bg"
					>
						<LogOut class="h-4 w-4 shrink-0" aria-hidden="true" />
						<span>Đăng xuất an toàn</span>
					</button>
				</div>
			</div>
		{/if}
	{:else}
		<div class="flex items-center gap-1.5">
			<a
				href={resolve('/auth/login')}
				data-testid="header-login-link"
				class="inline-flex h-10 items-center gap-1.5 rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3 text-xs font-extrabold text-text-on-yellow transition-colors hover:bg-brand-yellow"
			>
				<LogIn class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
				<span>Đăng nhập</span>
			</a>

			<a
				href={resolve('/auth/register')}
				data-testid="header-register-link"
				class="hidden h-10 items-center gap-1 rounded-xl border border-border-strong bg-bg-surface px-3 text-xs font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow lg:inline-flex"
			>
				<UserPlus class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
				<span>Đăng ký</span>
			</a>
		</div>
	{/if}
</div>
