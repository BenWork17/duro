<script module lang="ts">
	/**
	 * Strips SvelteKit's configured `base` prefix (e.g. `/duro` on GitHub Pages)
	 * and trailing slashes so route matching works identically across `/` and `/duro`.
	 */
	export function stripBasePath(pathname: string, basePath: string): string {
		const cleanBase =
			basePath && basePath.startsWith('/') && basePath !== '/'
				? basePath.replace(/\/+$/, '')
				: '';
		let rest = pathname || '/';
		if (cleanBase && (rest === cleanBase || rest.startsWith(`${cleanBase}/`))) {
			rest = rest.slice(cleanBase.length) || '/';
		}
		if (rest.length > 1 && rest.endsWith('/')) {
			rest = rest.replace(/\/+$/, '');
		}
		return rest || '/';
	}
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { browser } from '$app/environment';
	import { base } from '$app/paths';
	import { page } from '$app/state';
	import AiSenseiDrawer from '$components/ai/AiSenseiDrawer.svelte';
	import FreeModeBanner from '$components/billing/FreeModeBanner.svelte';
	import UpgradePromptModal from '$components/billing/UpgradePromptModal.svelte';
	import QuickLookupPopover from '$components/dictionary/QuickLookupPopover.svelte';
	import AdaptiveRightRail from '$components/shell/AdaptiveRightRail.svelte';
	import LeftNavRail from '$components/shell/LeftNavRail.svelte';
	import MobileBottomNav from '$components/shell/MobileBottomNav.svelte';
	import SakuraFallingBackground from '$components/shell/SakuraFallingBackground.svelte';
	import StickyOmniSearch from '$components/shell/StickyOmniSearch.svelte';
	import { authStore } from '$runes/auth-sync.svelte';
	import { omniSearch } from '$runes/omni-search.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';

	interface Props {
		children: Snippet;
	}

	let { children }: Props = $props();

	let mainEl = $state<HTMLElement | null>(null);
	let examFocusActive = $state(false);

	const currentPath = $derived(stripBasePath(page.url.pathname, base));
	const isWideAdminStage = $derived(
		currentPath === '/admin' || currentPath.startsWith('/admin/')
	);
	const isUltraWideStudioStage = $derived(
		currentPath === '/jlpt' ||
			currentPath.startsWith('/jlpt/') ||
			currentPath === '/ai-sensei' ||
			currentPath.startsWith('/ai-sensei/') ||
			currentPath === '/kanji-studio' ||
			currentPath.startsWith('/kanji-studio/')
	);
	const isJlptExamRoute = $derived(currentPath.startsWith('/jlpt/') && currentPath.length > 6);

	const mainMaxWidthClass = $derived(
		isUltraWideStudioStage ? 'max-w-[1360px]' : isWideAdminStage ? 'max-w-6xl' : 'max-w-5xl'
	);

	$effect(() => {
		if (browser) {
			void authStore.init();
		}
	});

	// Detect Exam Focus Mode via [data-jlpt-exam-active] on root/body/main OR mounted JlptTimerHeader on /jlpt/[examId]
	$effect(() => {
		if (!browser) return;
		const onExamSubroute = isJlptExamRoute;
		const mainNode = mainEl;

		const checkExamFocus = () => {
			const htmlFlag = document.documentElement.getAttribute('data-jlpt-exam-active');
			const bodyFlag = document.body.getAttribute('data-jlpt-exam-active');
			if (
				(htmlFlag !== null && htmlFlag !== 'false') ||
				(bodyFlag !== null && bodyFlag !== 'false')
			) {
				examFocusActive = true;
				return;
			}
			const flaggedChild = mainNode?.querySelector(
				'[data-jlpt-exam-active]:not([data-jlpt-exam-active="false"])'
			);
			if (flaggedChild) {
				examFocusActive = true;
				return;
			}
			if (onExamSubroute && mainNode?.querySelector('header.sticky')) {
				examFocusActive = true;
				return;
			}
			examFocusActive = false;
		};

		checkExamFocus();

		const observer = new MutationObserver(checkExamFocus);
		observer.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ['data-jlpt-exam-active']
		});
		observer.observe(document.body, {
			attributes: true,
			attributeFilter: ['data-jlpt-exam-active']
		});
		if (mainNode) {
			observer.observe(mainNode, {
				childList: true,
				subtree: true,
				attributes: true,
				attributeFilter: ['data-jlpt-exam-active']
			});
		}

		return () => {
			observer.disconnect();
		};
	});

	function handleShellKeydown(e: KeyboardEvent) {
		if (e.ctrlKey || e.metaKey || e.altKey) return;
		const target = e.target as HTMLElement | null;
		const isEditable =
			target &&
			(target.tagName === 'INPUT' ||
				target.tagName === 'TEXTAREA' ||
				target.tagName === 'SELECT' ||
				target.isContentEditable);

		if (!isEditable && e.key === '[') {
			e.preventDefault();
			uiPrefs.toggleSidebar();
		}
	}
</script>

<svelte:window onkeydown={handleShellKeydown} />

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	onclick={(e) => {
		const el = e.target as HTMLElement | null;
		if (omniSearch.isDropdownOpen && !el?.closest('header')) {
			omniSearch.closeDropdown();
		}
	}}
	class="relative flex min-h-dvh w-full bg-bg-canvas text-text-primary"
>
	<!-- Gentle Falling Sakura Petals Layer (z-0 over #FFFDF7 canvas, beneath z-10 cards & UI) -->
	<SakuraFallingBackground />

	<!-- Zone 1: Collapsible Left Navigation Rail (232px ⇄ 72px) -->
	<LeftNavRail />

	<!-- Zone 2: Center Workspace (Sticky Omni-Search + Free/Announcement Banner + Main Stage) -->
	<div class="relative z-10 flex min-w-0 flex-1 flex-col pb-20 md:pb-6">
		{#if !examFocusActive}
			<StickyOmniSearch />
			<FreeModeBanner />
		{/if}

		<main
			bind:this={mainEl}
			class="mx-auto w-full flex-1 px-3 py-5 sm:px-6 {mainMaxWidthClass}"
		>
			{@render children()}
		</main>
	</div>

	<!-- Zone 3: Adaptive Right Rail (320px on >= 1280px) -->
	<AdaptiveRightRail />
</div>

<!-- Mobile Bottom Navigation Bar (< 768px) -->
<MobileBottomNav />

<!-- Global Cross-Pillar Overlays: Highlight Quick-Lookup, Duro AI Sensei Drawer & Billing Upgrade Modal -->
<QuickLookupPopover />
<AiSenseiDrawer />
<UpgradePromptModal />
