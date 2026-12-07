<script lang="ts">
	import type { Snippet } from 'svelte';
	import AiSenseiDrawer from '$components/ai/AiSenseiDrawer.svelte';
	import QuickLookupPopover from '$components/dictionary/QuickLookupPopover.svelte';
	import AdaptiveRightRail from '$components/shell/AdaptiveRightRail.svelte';
	import LeftNavRail from '$components/shell/LeftNavRail.svelte';
	import MobileBottomNav from '$components/shell/MobileBottomNav.svelte';
	import StickyOmniSearch from '$components/shell/StickyOmniSearch.svelte';
	import { omniSearch } from '$runes/omni-search.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';

	interface Props {
		children: Snippet;
	}

	let { children }: Props = $props();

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
	class="flex min-h-dvh w-full bg-bg-canvas text-text-primary"
>
	<!-- Zone 1: Collapsible Left Navigation Rail (232px ⇄ 72px) -->
	<LeftNavRail />

	<!-- Zone 2: Center Workspace (Sticky Omni-Search + Main Stage) -->
	<div class="flex min-w-0 flex-1 flex-col pb-20 md:pb-6">
		<StickyOmniSearch />

		<main class="mx-auto w-full max-w-5xl flex-1 px-3 py-5 sm:px-6">
			{@render children()}
		</main>
	</div>

	<!-- Zone 3: Adaptive Right Rail (320px on >= 1280px) -->
	<AdaptiveRightRail />
</div>

<!-- Mobile Bottom Navigation Bar (< 768px) -->
<MobileBottomNav />

<!-- Global Cross-Pillar Overlays: Highlight Quick-Lookup & Duro AI Sensei Drawer -->
<QuickLookupPopover />
<AiSenseiDrawer />
