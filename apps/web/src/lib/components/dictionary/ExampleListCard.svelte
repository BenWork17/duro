<script lang="ts">
	import { Check, Sparkles, Star, Volume2 } from '@lucide/svelte';
	import StreamingRubyText from '$components/ai/StreamingRubyText.svelte';
	import { isItemSavedInSrs, saveItemToSrs } from '$db/duro-db';
	import { aiDrawer } from '$runes/ai-drawer.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import type { ExampleSentence } from '$types/contracts';

	interface Props {
		example: ExampleSentence;
		queryHighlight?: string;
	}

	let { example, queryHighlight }: Props = $props();

	let saved = $state(false);
	let saving = $state(false);

	$effect(() => {
		const id = example.id;
		let cancelled = false;
		void isItemSavedInSrs('vocab', `sent:${id}`)
			.then((ok) => {
				if (!cancelled) saved = ok;
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	});

	async function handleSaveSentence() {
		if (saving) return;
		saving = true;
		try {
			await saveItemToSrs({
				targetType: 'vocab',
				targetId: `sent:${example.id}`,
				headword: example.jpText,
				reading: example.romaji ?? example.jpText,
				meaningVi: example.viText,
				jlptLevel: example.jlptLevel,
				exampleRuby: example.jpRuby,
				exampleVi: example.viText
			});
			saved = true;
		} finally {
			saving = false;
		}
	}

	function handleAskAi() {
		aiDrawer.openExplain({
			mode: 'micro_tutor',
			targetType: 'sentence',
			targetId: example.id,
			targetText: example.jpText,
			userJlptLevel: uiPrefs.targetJlpt
		});
	}
</script>

<article
	class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)] transition-all hover:border-border-strong hover:shadow-[var(--shadow-card-hover)]"
>
	<div class="flex flex-wrap items-start justify-between gap-3">
		<div class="min-w-0 flex-1">
			<p class="jp-prose-ruby text-lg font-medium text-text-primary leading-[2.05]">
				<StreamingRubyText
					text={example.jpRuby || example.jpText}
					highlightTerm={queryHighlight || example.highlightTerm}
				/>
			</p>
			<p class="mt-1.5 text-sm font-medium text-text-secondary">{example.viText}</p>
			{#if example.romaji}
				<p class="mt-1 text-xs text-text-muted italic">{example.romaji}</p>
			{/if}
		</div>

		<div class="flex shrink-0 items-center gap-1.5">
			{#if example.jlptLevel}
				<span
					class="rounded-full border border-border-strong bg-bg-subtle px-2.5 py-0.5 text-xs font-bold text-text-primary"
				>
					{example.jlptLevel}
				</span>
			{/if}
			{#if example.source}
				<span class="rounded-full bg-bg-subtle px-2 py-0.5 text-[11px] text-text-muted">
					{example.source === 'tatoeba' ? 'Tatoeba CC-BY' : 'Duro Curated'}
				</span>
			{/if}
		</div>
	</div>

	<div class="mt-3 flex flex-wrap items-center gap-2 border-t border-border-default pt-2.5">
		<button
			type="button"
			onclick={() => uiPrefs.speakJapanese(example.jpText, 1.0)}
			class="inline-flex items-center gap-1.5 rounded-full border border-border-default bg-bg-subtle px-3 py-1 text-xs font-semibold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft"
		>
			<Volume2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
			Nghe chuẩn
		</button>

		<button
			type="button"
			onclick={() => uiPrefs.speakJapanese(example.jpText, 0.75)}
			class="inline-flex items-center gap-1 rounded-full border border-border-default bg-bg-surface px-2.5 py-1 text-xs font-medium text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary"
		>
			0.75x Chậm
		</button>

		<button
			type="button"
			onclick={handleSaveSentence}
			class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors {saved
				? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
				: 'border-border-default bg-bg-surface text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft'}"
		>
			{#if saved}
				<Check class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				Đã lưu SRS
			{:else}
				<Star class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				Lưu câu mẫu
			{/if}
		</button>

		<button
			type="button"
			onclick={handleAskAi}
			class="ml-auto inline-flex items-center gap-1.5 rounded-full border border-brand-yellow bg-bg-yellow-soft px-3 py-1 text-xs font-semibold text-text-on-yellow transition-colors hover:bg-brand-yellow"
		>
			<Sparkles class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
			Hỏi Duro AI mổ xẻ câu
		</button>
	</div>
</article>
