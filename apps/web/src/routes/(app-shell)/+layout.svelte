<script lang="ts">
	import type { Snippet } from 'svelte';
	import HybridAppShell from '$components/shell/HybridAppShell.svelte';

	interface Props {
		children: Snippet;
	}

	let { children }: Props = $props();
</script>

<HybridAppShell>
	{@render children()}
</HybridAppShell>
