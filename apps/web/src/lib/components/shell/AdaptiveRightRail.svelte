<script lang="ts">
	import { X } from '@lucide/svelte';
	import { base } from '$app/paths';
	import { page } from '$app/state';
	import ContextualStudyRail from '$components/shell/ContextualStudyRail.svelte';
	import { stripBasePath } from '$components/shell/HybridAppShell.svelte';
	import LearningProfileRail from '$components/shell/LearningProfileRail.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';

	type RailMode = 'profile' | 'context' | 'hidden';

	const currentPath = $derived(stripBasePath(page.url.pathname, base));

	const railMode = $derived.by((): RailMode => {
		const path = currentPath;
		if (
			path === '/auth' ||
			path.startsWith('/auth/') ||
			path === '/admin' ||
			path.startsWith('/admin/') ||
			path.startsWith('/kanji-studio') ||
			path.startsWith('/jlpt') ||
			path.startsWith('/ai-sensei')
		) {
			return 'hidden';
		}
		if (path === '/' || path.startsWith('/study')) {
			return 'profile';
		}
		if (
			path.startsWith('/search') ||
			path.startsWith('/translate') ||
			path.startsWith('/reading')
		) {
			return 'context';
		}
		return 'hidden';
	});

	let prevPath = '';
	$effect(() => {
		const cur = page.url.pathname + page.url.search;
		if (prevPath && prevPath !== cur && uiPrefs.mobileProfileDrawerOpen) {
			uiPrefs.mobileProfileDrawerOpen = false;
		}
		prevPath = cur;
	});
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape' && uiPrefs.mobileProfileDrawerOpen) {
			uiPrefs.mobileProfileDrawerOpen = false;
		}
	}}
/>

<!-- Desktop Adaptive Right Rail (320px on >= 1280px) -->
{#if railMode !== 'hidden'}
	<aside
		aria-label={railMode === 'profile' ? 'Hồ sơ học tập & Tiến độ FSRS' : 'Bối cảnh Hán tự & Tra cứu'}
		class="no-print sticky top-0 z-10 hidden h-dvh w-[320px] shrink-0 overflow-y-auto border-l border-border-default bg-bg-canvas/75 xl:block"
	>
		{#if railMode === 'profile'}
			<LearningProfileRail />
		{:else}
			<ContextualStudyRail />
		{/if}
	</aside>
{/if}

<!-- Tablet / Mobile Slide-over Profile Drawer (< 1280px) -->
{#if uiPrefs.mobileProfileDrawerOpen}
	<div class="no-print fixed inset-0 z-50 flex justify-end xl:hidden">
		<button
			type="button"
			onclick={() => (uiPrefs.mobileProfileDrawerOpen = false)}
			class="fixed inset-0 bg-text-primary/25 backdrop-blur-[1px]"
			aria-label="Đóng ngăn hồ sơ học tập"
		></button>

		<div
			role="dialog"
			aria-modal="true"
			aria-label={railMode === 'context' ? 'Bóc tách & Hồ sơ học tập' : 'Hồ sơ học tập Duro'}
			class="relative z-10 flex h-full w-[320px] max-w-[90vw] flex-col overflow-y-auto border-l border-border-default bg-bg-canvas shadow-2xl"
		>
			<div class="flex items-center justify-between border-b border-border-default bg-bg-surface px-4 py-3">
				<span class="text-xs font-extrabold tracking-wide text-text-primary uppercase">
					{railMode === 'context' ? 'Bóc tách & Hồ sơ' : 'Hồ sơ học tập Duro'}
				</span>
				<button
					type="button"
					onclick={() => (uiPrefs.mobileProfileDrawerOpen = false)}
					class="rounded-lg p-1 text-text-secondary hover:bg-bg-subtle hover:text-text-primary"
					aria-label="Đóng"
				>
					<X class="h-4 w-4" />
				</button>
			</div>

			{#if railMode === 'context'}
				<ContextualStudyRail />
			{:else}
				<LearningProfileRail />
			{/if}
		</div>
	</div>
{/if}
