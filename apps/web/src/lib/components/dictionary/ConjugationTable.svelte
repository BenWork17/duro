<script lang="ts">
	import { ChevronDown, ChevronUp, Volume2 } from '@lucide/svelte';
	import { generate15ConjugationsLocal } from '$api/client';
	import StreamingRubyText from '$components/ai/StreamingRubyText.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import type { ConjugationForm, PosGroup } from '$types/contracts';

	interface Props {
		headword: string;
		readingHira: string;
		posGroup?: PosGroup;
		initialForms?: ConjugationForm[];
	}

	let { headword, readingHira, posGroup = '', initialForms = [] }: Props = $props();

	let expanded = $state(false);

	const forms = $derived.by(() => {
		if (initialForms && initialForms.length > 0) return initialForms;
		if (!posGroup || posGroup === 'noun' || posGroup === 'other') return [];
		return generate15ConjugationsLocal(headword, readingHira, posGroup);
	});

	const visibleForms = $derived(expanded ? forms : forms.slice(0, 6));

	function formatPosGroupVi(group: string): string {
		const key = group.trim().toLowerCase();
		if (key === 'ichidan') return 'Nhóm II (Ichidan)';
		if (key === 'godan' || key.startsWith('godan_')) return 'Nhóm I (Godan)';
		if (key === 'suru') return 'Nhóm III (する)';
		if (key === 'kuru') return 'Nhóm III (来る)';
		if (key === 'adj-i' || key === 'adj_i') return 'Tính từ đuôi -i';
		if (key === 'adj-na' || key === 'adj_na') return 'Tính từ đuôi -na';
		return group;
	}
</script>

{#if forms.length > 0}
	<div class="mt-4 rounded-2xl border border-border-default bg-bg-subtle/75 p-3.5">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex items-center gap-2">
				<span class="text-xs font-bold tracking-wide text-text-primary uppercase">
					Bảng chia {forms.length} thể ({headword})
				</span>
				{#if posGroup}
					<span
						class="rounded-full border border-border-strong bg-bg-surface px-2 py-0.5 text-[11px] font-medium text-text-secondary"
					>
						{formatPosGroupVi(posGroup)}
					</span>
				{/if}
			</div>

			{#if forms.length > 6}
				<button
					type="button"
					onclick={() => (expanded = !expanded)}
					class="inline-flex items-center gap-1 rounded-full border border-border-strong bg-bg-surface px-3 py-1 text-xs font-semibold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft"
				>
					{#if expanded}
						Thu gọn 6 thể chính
						<ChevronUp class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					{:else}
						Xem đủ {forms.length} thể
						<ChevronDown class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					{/if}
				</button>
			{/if}
		</div>

		<div class="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
			{#each visibleForms as form (form.formKey)}
				<div
					class="flex items-center justify-between gap-2 rounded-xl border border-border-default bg-bg-surface px-3 py-2 transition-colors hover:border-border-strong"
				>
					<div class="min-w-0">
						<div class="flex items-center gap-1.5">
							<span class="truncate text-[11px] font-semibold text-text-secondary">
								{form.labelVi}
							</span>
							<span class="text-[10px] text-text-muted">({form.labelJp})</span>
						</div>
						<div class="mt-0.5 text-sm font-semibold text-text-primary leading-[2.0]">
							<StreamingRubyText text={form.rubyNotation || form.surface} />
						</div>
						{#if form.formulaVi}
							<p class="text-[10px] text-text-muted">{form.formulaVi}</p>
						{/if}
					</div>

					<button
						type="button"
						onclick={() => uiPrefs.speakJapanese(form.surface)}
						class="shrink-0 rounded-lg p-1.5 text-text-secondary transition-colors hover:bg-bg-yellow-soft hover:text-text-primary"
						aria-label="Nghe phát âm {form.surface}"
						title="Nghe phát âm"
					>
						<Volume2 class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
					</button>
				</div>
			{/each}
		</div>
	</div>
{/if}
