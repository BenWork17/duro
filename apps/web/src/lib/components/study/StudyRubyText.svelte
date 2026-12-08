<script lang="ts">
	import StreamingRubyText from '$components/ai/StreamingRubyText.svelte';

	interface Props {
		text: string;
		class?: string;
		hideFurigana?: boolean;
	}

	let { text, class: className = '', hideFurigana = false }: Props = $props();

	const BLANK_TOKEN = '[ _____ ]';
	const chunks = $derived(text ? text.split(BLANK_TOKEN) : []);
</script>

<span class="jp-prose-ruby leading-[2.0] {className}">
	{#each chunks as chunk, idx (idx)}
		{#if chunk}
			<StreamingRubyText text={chunk} {hideFurigana} isStreaming={false} />
		{/if}
		{#if idx < chunks.length - 1}
			<span
				class="mx-1 inline-flex min-w-14 items-center justify-center rounded-lg border-2 border-dashed border-brand-yellow bg-bg-yellow-soft px-2.5 py-0.5 font-sans text-sm font-bold text-text-on-yellow"
			>
				_____
			</span>
		{/if}
	{/each}
</span>
