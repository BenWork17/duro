<script lang="ts">
	import {
		BrainCircuit,
		Crown,
		FolderKanban,
		GraduationCap,
		Grid2x2,
		Info,
		Languages,
		LayoutDashboard,
		Menu,
		Network,
		Newspaper,
		PenTool,
		Search,
		Settings,
		ShieldCheck,
		SlidersHorizontal,
		Sparkles,
		Stethoscope,
		UserCheck,
		X
	} from '@lucide/svelte';
	import { page } from '$app/state';
	import { base, resolve } from '$app/paths';
	import { stripBasePath } from '$components/shell/HybridAppShell.svelte';
	import { authStore } from '$runes/auth-sync.svelte';
	import { useDashboardLearningStats } from '$runes/dexie-live.svelte';
	import { entitlements } from '$runes/entitlements.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import type { Component } from 'svelte';

	type BottomRoute = '/' | '/search' | '/study' | '/kanji-studio';
	type MoreRoute =
		| '/jlpt'
		| '/reading'
		| '/translate'
		| '/ai-sensei'
		| '/kanji-studio'
		| '/kanji-studio/kana'
		| '/study/notebooks'
		| '/study/knowledge-graph'
		| '/study/leech-clinic'
		| '/tools/convert-name'
		| '/settings'
		| '/about/credits'
		| '/pricing'
		| '/admin';

	interface BottomItem {
		href: BottomRoute;
		label: string;
		icon: Component<{
			class?: string;
			strokeWidth?: number;
			'aria-hidden'?: boolean | 'true' | 'false';
		}>;
		exact?: boolean;
		showBadge?: boolean;
	}

	interface MoreNavItem {
		href: MoreRoute;
		label: string;
		desc: string;
		icon: Component<{
			class?: string;
			strokeWidth?: number;
			'aria-hidden'?: boolean | 'true' | 'false';
		}>;
	}

	const stats = useDashboardLearningStats();
	const dueBadge = $derived((stats.current?.dueCount ?? 0) + (stats.current?.ghostCount ?? 0));
	const currentPath = $derived(stripBasePath(page.url.pathname, base));

	let moreDrawerOpen = $state(false);
	let lastPath = '';

	$effect(() => {
		const cur = page.url.pathname + page.url.search;
		if (lastPath && lastPath !== cur && moreDrawerOpen) {
			moreDrawerOpen = false;
		}
		lastPath = cur;
	});

	const bottomItems = $derived<BottomItem[]>([
		{
			href: '/',
			label: uiPrefs.isFullMode ? 'Tổng quan' : 'Trang chủ',
			icon: LayoutDashboard,
			exact: true
		},
		{ href: '/search', label: 'Tra cứu', icon: Search },
		{
			href: '/study',
			label: uiPrefs.isFullMode ? 'Ôn SRS' : 'Ôn tập',
			icon: BrainCircuit,
			showBadge: true
		},
		{
			href: '/kanji-studio',
			label: uiPrefs.isFullMode ? 'Tập chép' : 'Tập viết',
			icon: PenTool
		}
	]);

	const primaryMoreItems = $derived.by((): MoreNavItem[] => {
		const items: MoreNavItem[] = [
			{
				href: '/ai-sensei',
				label: uiPrefs.isFullMode ? 'Gia sư Duro AI' : 'Gia sư AI',
				desc: 'Luyện hội thoại & giải thích nhanh',
				icon: Sparkles
			},
			{
				href: '/translate',
				label: uiPrefs.isFullMode ? 'Dịch & Phân tích' : 'Dịch câu',
				desc: uiPrefs.isFullMode
					? 'Tách từ Kagome v2 & văn phong 3 lớp'
					: 'Dịch đoạn văn & tách từ có cách đọc',
				icon: Languages
			},
			{
				href: '/reading',
				label: 'Đọc báo tiếng Nhật',
				desc: '18 bài đọc dễ/khó có phát âm mẫu',
				icon: Newspaper
			},
			{
				href: '/jlpt',
				label: 'Thi thử JLPT',
				desc: 'Đề thi thử N5–N1 & JFT A2',
				icon: GraduationCap
			},
			{
				href: '/study/notebooks',
				label: 'Sổ tay từ vựng',
				desc: 'Quản lý danh sách từ & nhập CSV',
				icon: FolderKanban
			}
		];

		if (uiPrefs.isFullMode) {
			items.push(
				{
					href: '/study/knowledge-graph',
					label: 'Bản đồ & Đối chiếu',
					desc: '12 trục ngữ pháp & họ Thanh phù',
					icon: Network
				},
				{
					href: '/study/leech-clinic',
					label: 'Phòng đặc trị',
					desc: 'Chữa lỗi hay nhầm >= 3 lần',
					icon: Stethoscope
				}
			);
		}

		return items;
	});

	const utilityMoreItems = $derived.by((): MoreNavItem[] => {
		const items: MoreNavItem[] = [
			{
				href: '/kanji-studio/kana',
				label: 'Bảng chữ cái Kana',
				desc: 'Hiragana & Katakana có âm thanh',
				icon: Grid2x2
			},
			{
				href: '/tools/convert-name',
				label: 'Đổi tên tiếng Nhật',
				desc: 'Katakana chuẩn CV & gợi ý Kanji',
				icon: UserCheck
			},
			{
				href: '/settings',
				label: 'Cài đặt',
				desc: 'Trình độ, giao diện & đồng bộ',
				icon: Settings
			},
			{
				href: '/about/credits',
				label: 'Bản quyền',
				desc: 'Nguồn dữ liệu mở & ghi công',
				icon: Info
			}
		];

		if (entitlements.showBillingUI) {
			items.push({
				href: '/pricing',
				label: 'Gói cước & Hạn mức',
				desc: 'So sánh Free · Pro · Ultra ∞',
				icon: Crown
			});
		}

		if (authStore.isAdmin) {
			items.push({
				href: '/admin',
				label: 'Quản trị Web',
				desc: 'Người dùng, Billing & Kiểm toán',
				icon: ShieldCheck
			});
		}

		return items;
	});

	const allMoreItems = $derived([...primaryMoreItems, ...utilityMoreItems]);

	const isMoreRouteActive = $derived(
		allMoreItems.some(
			(item) => currentPath === item.href || currentPath.startsWith(`${item.href}/`)
		)
	);

	function isActive(item: BottomItem, pathname: string): boolean {
		if (item.exact) return pathname === item.href;
		return pathname === item.href || pathname.startsWith(`${item.href}/`);
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (moreDrawerOpen && e.key === 'Escape') {
			e.preventDefault();
			moreDrawerOpen = false;
		}
	}}
/>

<nav
	aria-label="Điều hướng di động"
	class="no-print fixed right-0 bottom-0 left-0 z-40 border-t border-border-default bg-bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
>
	<ul class="grid h-16 grid-cols-5 items-center px-1">
		{#each bottomItems as item (item.href)}
			{@const active = isActive(item, currentPath)}
			{@const Icon = item.icon}
			<li class="flex justify-center">
				<a
					href={resolve(item.href)}
					aria-current={active ? 'page' : undefined}
					class="relative flex min-h-[48px] min-w-[56px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-[11px] transition-colors {active
						? 'bg-bg-yellow-soft font-bold text-text-on-yellow'
						: 'font-medium text-text-secondary hover:text-text-primary'}"
				>
					<Icon class="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
					<span class="truncate">{item.label}</span>

					{#if item.showBadge && dueBadge > 0}
						<span
							class="absolute top-0.5 right-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-yellow px-1 text-[9px] font-extrabold text-text-on-yellow"
						>
							{dueBadge > 99 ? '99+' : dueBadge}
						</span>
					{/if}
				</a>
			</li>
		{/each}

		<!-- 5th Tab: "Thêm" opening Mobile Navigation Sheet -->
		<li class="flex justify-center">
			<button
				type="button"
				data-testid="mobile-nav-more-btn"
				aria-expanded={moreDrawerOpen}
				aria-controls="duro-mobile-more-sheet"
				onclick={() => (moreDrawerOpen = !moreDrawerOpen)}
				class="relative flex min-h-[48px] min-w-[56px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-[11px] transition-colors {moreDrawerOpen ||
				isMoreRouteActive
					? 'bg-bg-yellow-soft font-bold text-text-on-yellow'
					: 'font-medium text-text-secondary hover:text-text-primary'}"
			>
				<Menu class="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
				<span class="truncate">Thêm</span>
			</button>
		</li>
	</ul>
</nav>

<!-- Mobile "Thêm" Slide-up Navigation Sheet -->
{#if moreDrawerOpen}
	<div class="no-print fixed inset-0 z-50 flex flex-col justify-end md:hidden">
		<button
			type="button"
			onclick={() => (moreDrawerOpen = false)}
			aria-label="Đóng danh mục tính năng"
			class="fixed inset-0 bg-text-primary/35 backdrop-blur-[1px]"
		></button>

		<div
			id="duro-mobile-more-sheet"
			role="dialog"
			aria-modal="true"
			aria-label="Tất cả tính năng học tập trên Duro"
			data-testid="mobile-nav-more-sheet"
			class="relative z-10 max-h-[82dvh] overflow-y-auto rounded-t-3xl border-t border-border-strong bg-bg-surface p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl"
		>
			<div class="mb-3 flex items-center justify-between gap-2 border-b border-border-default pb-3">
				<div>
					<h2 class="text-sm font-extrabold text-text-primary">Luyện thêm &amp; Tiện ích</h2>
					<p class="text-[11px] text-text-secondary">
						{uiPrefs.isFullMode
							? 'Đang mở đầy đủ công cụ chuyên sâu'
							: 'Giao diện gọn nhẹ — bật Đầy đủ bất cứ lúc nào'}
					</p>
				</div>
				<button
					type="button"
					onclick={() => (moreDrawerOpen = false)}
					aria-label="Đóng menu"
					class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border-default bg-bg-canvas text-text-primary"
				>
					<X class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				</button>
			</div>

			<!-- 1-Tap Simple / Full Mode Switcher -->
			<div
				class="mb-4 flex items-center justify-between gap-2 rounded-2xl border border-border-default bg-bg-canvas px-3 py-2"
			>
				<span class="inline-flex items-center gap-1.5 text-xs font-bold text-text-primary">
					<SlidersHorizontal
						class="h-3.5 w-3.5 text-brand-yellow-text"
						strokeWidth={1.8}
						aria-hidden="true"
					/>
					<span>Chế độ giao diện</span>
				</span>
				<div
					role="group"
					aria-label="Chuyển chế độ giao diện"
					data-testid="mobile-workspace-mode-toggle"
					class="inline-flex items-center gap-1 rounded-xl border border-border-strong bg-bg-surface p-0.5"
				>
					<button
						type="button"
						aria-pressed={!uiPrefs.isFullMode}
						onclick={() => uiPrefs.setWorkspaceMode('simple')}
						class="rounded-lg px-2.5 py-1 text-[11px] font-extrabold transition-colors {!uiPrefs.isFullMode
							? 'bg-brand-yellow text-text-on-yellow'
							: 'text-text-secondary'}"
					>
						Gọn nhẹ
					</button>
					<button
						type="button"
						aria-pressed={uiPrefs.isFullMode}
						onclick={() => uiPrefs.setWorkspaceMode('full')}
						class="rounded-lg px-2.5 py-1 text-[11px] font-extrabold transition-colors {uiPrefs.isFullMode
							? 'bg-brand-yellow text-text-on-yellow'
							: 'text-text-secondary'}"
					>
						Đầy đủ
					</button>
				</div>
			</div>

			<!-- Tier 1: Primary Learning Features -->
			<p class="mb-2 text-[10px] font-extrabold tracking-wider text-text-muted uppercase">
				{uiPrefs.isFullMode ? 'Luyện tập & Học thuật chuyên sâu' : 'Luyện tập & Học thêm'}
			</p>
			<div class="grid grid-cols-2 gap-2.5">
				{#each primaryMoreItems as item (item.href)}
					{@const Icon = item.icon}
					{@const active = currentPath === item.href || currentPath.startsWith(`${item.href}/`)}
					<a
						href={resolve(item.href)}
						onclick={() => (moreDrawerOpen = false)}
						aria-current={active ? 'page' : undefined}
						class="flex items-start gap-2.5 rounded-2xl border p-3 transition-colors {active
							? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
							: 'border-border-default bg-bg-canvas text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft/60'}"
					>
						<span
							class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl {active
								? 'bg-brand-yellow text-text-on-yellow'
								: 'bg-bg-yellow-soft text-text-on-yellow'}"
						>
							<Icon class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						</span>
						<div class="min-w-0">
							<p class="truncate text-xs font-extrabold">{item.label}</p>
							<p class="mt-0.5 line-clamp-2 text-[10px] leading-snug text-text-secondary">
								{item.desc}
							</p>
						</div>
					</a>
				{/each}
			</div>

			<!-- Tier 2: Compact Utilities & Settings -->
			<p class="mt-4 mb-2 text-[10px] font-extrabold tracking-wider text-text-muted uppercase">
				Tiện ích &amp; Cài đặt
			</p>
			<div class="flex flex-wrap gap-2">
				{#each utilityMoreItems as item (item.href)}
					{@const Icon = item.icon}
					{@const active = currentPath === item.href || currentPath.startsWith(`${item.href}/`)}
					<a
						href={resolve(item.href)}
						onclick={() => (moreDrawerOpen = false)}
						aria-current={active ? 'page' : undefined}
						class="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors {active
							? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
							: 'border-border-default bg-bg-canvas text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft/60'}"
					>
						<Icon class="h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						<span>{item.label}</span>
					</a>
				{/each}
			</div>
		</div>
	</div>
{/if}
