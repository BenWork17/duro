<script lang="ts">
	import {
		BrainCircuit,
		CheckCircle2,
		ChevronLeft,
		ChevronRight,
		Cloud,
		FolderKanban,
		GraduationCap,
		Grid2x2,
		HardDrive,
		Info,
		Languages,
		LayoutDashboard,
		LogIn,
		Network,
		Newspaper,
		PenTool,
		RefreshCw,
		Search,
		Settings,
		ShieldCheck,
		Sparkles,
		Stethoscope,
		UserCheck
	} from '@lucide/svelte';
	import { page } from '$app/state';
	import { base, resolve } from '$app/paths';
	import DuroPenguinLogo from '$components/brand/DuroPenguinLogo.svelte';
	import { stripBasePath } from '$components/shell/HybridAppShell.svelte';
	import { authStore } from '$runes/auth-sync.svelte';
	import { useDashboardLearningStats } from '$runes/dexie-live.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import type { Component } from 'svelte';

	type NavRoute =
		| '/'
		| '/search'
		| '/translate'
		| '/study'
		| '/study/notebooks'
		| '/study/knowledge-graph'
		| '/study/leech-clinic'
		| '/kanji-studio'
		| '/kanji-studio/kana'
		| '/reading'
		| '/jlpt'
		| '/ai-sensei'
		| '/tools/convert-name'
		| '/settings'
		| '/about/credits'
		| '/admin';

	interface NavItem {
		href: NavRoute;
		label: string;
		icon: Component<{ class?: string; strokeWidth?: number; 'aria-hidden'?: boolean | 'true' | 'false' }>;
		exact?: boolean;
		showDueBadge?: boolean;
	}

	interface NavGroup {
		title: string;
		items: NavItem[];
	}

	const stats = useDashboardLearningStats();
	const currentPath = $derived(stripBasePath(page.url.pathname, base));

	const totalDueBadge = $derived(
		(stats.current?.dueCount ?? 0) + (stats.current?.ghostCount ?? 0)
	);

	const BASE_NAV_GROUPS: NavGroup[] = [
		{
			title: 'Tổng quan & Tra cứu',
			items: [
				{ href: '/', label: 'Bảng học tập', icon: LayoutDashboard, exact: true },
				{ href: '/search', label: 'Tra cứu từ điển', icon: Search },
				{ href: '/translate', label: 'Dịch & Phân tích', icon: Languages }
			]
		},
		{
			title: 'Chống quên & Hệ thống',
			items: [
				{ href: '/study', label: 'Ôn FSRS', icon: BrainCircuit, exact: true, showDueBadge: true },
				{ href: '/study/notebooks', label: 'Sổ tay', icon: FolderKanban },
				{ href: '/study/knowledge-graph', label: 'Bản đồ & Đối chiếu', icon: Network },
				{ href: '/study/leech-clinic', label: 'Phòng đặc trị', icon: Stethoscope }
			]
		},
		{
			title: 'Vở chép Hán tự',
			items: [
				{ href: '/kanji-studio', label: 'Vở chép Kanji', icon: PenTool, exact: true },
				{ href: '/kanji-studio/kana', label: 'Bảng Kana', icon: Grid2x2 }
			]
		},
		{
			title: 'Thực chiến & Gia sư AI',
			items: [
				{ href: '/reading', label: 'Đọc báo', icon: Newspaper },
				{ href: '/jlpt', label: 'Thi thử JLPT', icon: GraduationCap },
				{ href: '/ai-sensei', label: 'Gia sư Duro AI', icon: Sparkles }
			]
		},
		{
			title: 'Tiện ích & Cài đặt',
			items: [
				{ href: '/tools/convert-name', label: 'Đổi tên tiếng Nhật', icon: UserCheck },
				{ href: '/settings', label: 'Cài đặt', icon: Settings },
				{ href: '/about/credits', label: 'Bản quyền', icon: Info }
			]
		}
	];

	const navGroups = $derived.by((): NavGroup[] => {
		if (!authStore.isAdmin) return BASE_NAV_GROUPS;
		return [
			...BASE_NAV_GROUPS,
			{
				title: 'Quản trị Hệ thống',
				items: [{ href: '/admin', label: 'Quản trị Web', icon: ShieldCheck }]
			}
		];
	});

	const railSyncText = $derived.by(() => {
		if (authStore.status !== 'authenticated' || !authStore.user) {
			return 'Khách · Lưu cục bộ';
		}
		switch (authStore.visualSyncState) {
			case 'syncing':
				return 'Đang đồng bộ...';
			case 'synced_cloud':
				return 'Đã đồng bộ Cloud';
			case 'local_account':
				return 'Kho cục bộ đã lưu';
			case 'sync_error':
				return 'Chờ thử đồng bộ lại';
			default:
				return 'Đã kết nối';
		}
	});

	function isActive(item: NavItem, pathname: string): boolean {
		if (item.exact) {
			return pathname === item.href;
		}
		return pathname === item.href || pathname.startsWith(`${item.href}/`);
	}
</script>

<aside
	data-left-nav-rail
	aria-label="Thanh điều hướng chính"
	class="no-print sticky top-0 z-10 hidden h-dvh shrink-0 flex-col border-r border-border-default bg-bg-surface transition-[width] duration-200 ease-out md:flex {uiPrefs.sidebarCollapsed
		? 'w-[72px]'
		: 'w-[232px]'}"
>
	<!-- Brand Header -->
	<div
		class="flex h-16 shrink-0 items-center border-b border-border-default px-3.5 {uiPrefs.sidebarCollapsed
			? 'justify-center'
			: 'justify-between'}"
	>
		<a
			href={resolve('/')}
			class="flex items-center gap-2.5 overflow-hidden rounded-xl focus-visible:outline-2 focus-visible:outline-brand-yellow"
			title="Duro — Từ điển Tốc độ cao & Chống quên Thông minh"
		>
			<DuroPenguinLogo size={40} class="shrink-0 rounded-xl shadow-xs" />
			{#if !uiPrefs.sidebarCollapsed}
				<div data-rail-expanded-only class="min-w-0">
					<span class="block text-base font-extrabold tracking-tight text-text-primary">DURO</span>
					<span class="block truncate text-[11px] font-medium text-text-muted">
						Từ điển &amp; Chống quên
					</span>
				</div>
			{:else}
				<span class="sr-only">DURO — Từ điển &amp; Chống quên</span>
			{/if}
		</a>
	</div>

	<!-- Navigation Groups -->
	<nav class="flex-1 space-y-4 overflow-y-auto px-2.5 py-3.5">
		{#each navGroups as group (group.title)}
			<div>
				{#if !uiPrefs.sidebarCollapsed}
					<p
						data-rail-expanded-only
						class="mb-1.5 px-2.5 text-[10px] font-bold tracking-[0.08em] text-text-muted uppercase"
					>
						{group.title}
					</p>
				{/if}

				<ul class="space-y-0.5">
					{#each group.items as item (item.href)}
						{@const active = isActive(item, currentPath)}
						{@const Icon = item.icon}
						<li>
							<a
								href={resolve(item.href)}
								data-testid={item.href === '/admin' ? 'left-rail-admin-link' : undefined}
								aria-current={active ? 'page' : undefined}
								title={uiPrefs.sidebarCollapsed ? item.label : undefined}
								class="group relative flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] transition-colors {uiPrefs.sidebarCollapsed
									? 'justify-center'
									: ''} {active
									? 'bg-bg-yellow-soft font-semibold text-text-on-yellow'
									: 'font-medium text-text-secondary hover:bg-bg-subtle hover:text-text-primary'}"
							>
								{#if active}
									<span
										class="absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-r-full bg-brand-yellow"
									></span>
								{/if}

								<Icon
									strokeWidth={1.8}
									aria-hidden="true"
									class="h-[18px] w-[18px] shrink-0 {active
										? 'text-text-on-yellow'
										: 'text-text-secondary group-hover:text-text-primary'}"
								/>

								{#if !uiPrefs.sidebarCollapsed}
									<span data-rail-label class="duro-rail-label min-w-0 flex-1 truncate">
										{item.label}
									</span>
								{:else}
									<span class="sr-only">{item.label}</span>
								{/if}

								{#if item.showDueBadge && totalDueBadge > 0}
									{#if uiPrefs.sidebarCollapsed}
										<span
											class="absolute top-1 right-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-yellow px-1 text-[9px] font-extrabold text-text-on-yellow"
										>
											{totalDueBadge > 99 ? '99+' : totalDueBadge}
										</span>
									{:else}
										<span
											data-rail-expanded-only
											class="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-yellow px-1.5 text-[11px] font-extrabold text-text-on-yellow"
										>
											{totalDueBadge}
										</span>
									{/if}
								{/if}
							</a>
						</li>
					{/each}
				</ul>
			</div>
		{/each}
	</nav>

	<!-- Mini Account & Cloud Sync Badge + Collapse / Expand Rail Toggle (Shortcut '[') -->
	<div class="shrink-0 space-y-2 border-t border-border-default p-2.5">
		{#if authStore.status === 'authenticated' && authStore.user}
			<a
				href={resolve('/settings')}
				data-testid="left-rail-sync-badge"
				title={uiPrefs.sidebarCollapsed ? `${authStore.user.displayName} — ${railSyncText}` : undefined}
				class="flex items-center gap-2 rounded-xl border border-border-default bg-bg-subtle px-2.5 py-2 text-xs transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow {uiPrefs.sidebarCollapsed
					? 'justify-center'
					: ''}"
			>
				{#if authStore.visualSyncState === 'syncing'}
					<RefreshCw class="h-4 w-4 shrink-0 animate-spin text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				{:else if authStore.visualSyncState === 'synced_cloud'}
					<CheckCircle2 class="h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				{:else if authStore.visualSyncState === 'local_account'}
					<HardDrive class="h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				{:else}
					<Cloud class="h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				{/if}

				{#if !uiPrefs.sidebarCollapsed}
					<div data-rail-expanded-only class="min-w-0 flex-1">
						<p class="truncate text-[11px] font-extrabold text-text-primary">
							{authStore.user.displayName}
						</p>
						<p class="truncate text-[10px] font-medium text-text-secondary">
							{railSyncText}
						</p>
					</div>
				{:else}
					<span class="sr-only">{authStore.user.displayName} — {railSyncText}</span>
				{/if}
			</a>
		{:else if authStore.status === 'guest'}
			<a
				href={resolve('/auth/login')}
				data-testid="left-rail-sync-badge"
				title={uiPrefs.sidebarCollapsed ? 'Đăng nhập đồng bộ tiến độ' : undefined}
				class="flex items-center gap-2 rounded-xl border border-brand-yellow bg-bg-yellow-soft px-2.5 py-2 text-xs font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow {uiPrefs.sidebarCollapsed
					? 'justify-center'
					: ''}"
			>
				<LogIn class="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
				{#if !uiPrefs.sidebarCollapsed}
					<span data-rail-expanded-only class="truncate text-[11px]">
						Đăng nhập &amp; Đồng bộ
					</span>
				{:else}
					<span class="sr-only">Đăng nhập &amp; Đồng bộ</span>
				{/if}
			</a>
		{/if}

		<button
			type="button"
			onclick={() => uiPrefs.toggleSidebar()}
			class="flex w-full items-center gap-2 rounded-xl border border-border-default bg-bg-canvas px-2.5 py-2 text-xs font-semibold text-text-secondary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow {uiPrefs.sidebarCollapsed
				? 'justify-center'
				: 'justify-between'}"
			aria-label={uiPrefs.sidebarCollapsed
				? 'Mở rộng thanh điều hướng (Phím [)'
				: undefined}
			title="Phím tắt: ["
		>
			{#if uiPrefs.sidebarCollapsed}
				<ChevronRight class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
			{:else}
				<span data-rail-expanded-only>Thu gọn khung</span>
				<span data-rail-expanded-only class="inline-flex items-center gap-1 text-[11px] text-text-muted">
					<kbd class="rounded border border-border-strong bg-bg-surface px-1 py-0.5 text-[10px]">[</kbd>
					<ChevronLeft class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				</span>
			{/if}
		</button>
	</div>
</aside>
