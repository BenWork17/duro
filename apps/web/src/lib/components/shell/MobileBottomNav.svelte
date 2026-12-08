<script lang="ts">
	import {
		BrainCircuit,
		LayoutDashboard,
		PenTool,
		Search,
		Sparkles
	} from '@lucide/svelte';
	import { page } from '$app/state';
	import { base, resolve } from '$app/paths';
	import { stripBasePath } from '$components/shell/HybridAppShell.svelte';
	import { useDashboardLearningStats } from '$runes/dexie-live.svelte';
	import type { Component } from 'svelte';

	type BottomRoute = '/' | '/search' | '/study' | '/kanji-studio' | '/ai-sensei';

	interface BottomItem {
		href: BottomRoute;
		label: string;
		icon: Component<{ class?: string; strokeWidth?: number; 'aria-hidden'?: boolean | 'true' | 'false' }>;
		exact?: boolean;
		showBadge?: boolean;
	}

	const stats = useDashboardLearningStats();
	const dueBadge = $derived((stats.current?.dueCount ?? 0) + (stats.current?.ghostCount ?? 0));
	const currentPath = $derived(stripBasePath(page.url.pathname, base));

	const ITEMS: BottomItem[] = [
		{ href: '/', label: 'Tổng quan', icon: LayoutDashboard, exact: true },
		{ href: '/search', label: 'Tra cứu', icon: Search },
		{ href: '/study', label: 'Ôn SRS', icon: BrainCircuit, showBadge: true },
		{ href: '/kanji-studio', label: 'Tập chép', icon: PenTool },
		{ href: '/ai-sensei', label: 'AI Sensei', icon: Sparkles }
	];

	function isActive(item: BottomItem, pathname: string): boolean {
		if (item.exact) return pathname === item.href;
		return pathname === item.href || pathname.startsWith(`${item.href}/`);
	}
</script>

<nav
	aria-label="Điều hướng di động"
	class="no-print fixed right-0 bottom-0 left-0 z-40 border-t border-border-default bg-bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
>
	<ul class="grid h-16 grid-cols-5 items-center px-1">
		{#each ITEMS as item (item.href)}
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
	</ul>
</nav>
