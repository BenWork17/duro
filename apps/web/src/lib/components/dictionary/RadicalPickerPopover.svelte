<script lang="ts">
	import { Eraser, Puzzle, Search, X } from '@lucide/svelte';
	import { page } from '$app/state';
	import { SvelteSet } from 'svelte/reactivity';
	import { FALLBACK_RADICALS, foldVietnamese, listRadicals } from '$api/client';
	import type { Radical214 } from '$types/contracts';

	interface Props {
		open: boolean;
		selectedRadicals: string[];
		onToggleRadical: (radicalChar: string) => void;
		onClear: () => void;
		onClose: () => void;
		onSelectKanji?: (kanjiChar: string) => void;
	}

	let {
		open,
		selectedRadicals,
		onToggleRadical,
		onClear,
		onClose,
		onSelectKanji
	}: Props = $props();

	let radicals = $state.raw<Radical214[]>(FALLBACK_RADICALS);
	let strokeFilter = $state<number | null>(null);
	let searchFilter = $state('');

	$effect(() => {
		if (!open) return;
		let cancelled = false;
		void listRadicals().then((list) => {
			if (!cancelled && list.length > 0) radicals = list;
		});
		return () => {
			cancelled = true;
		};
	});

	let lastRouteHref = '';
	$effect(() => {
		const cur = page.url.href;
		if (lastRouteHref && lastRouteHref !== cur && open) {
			onClose();
		}
		lastRouteHref = cur;
	});

	const availableStrokeCounts = $derived.by(() => {
		const counts = new SvelteSet<number>();
		for (const r of radicals) counts.add(r.strokeCount);
		return [...counts].sort((a, b) => a - b);
	});

	const filteredRadicals = $derived.by(() => {
		const q = foldVietnamese(searchFilter);
		return radicals.filter((r) => {
			if (strokeFilter !== null && r.strokeCount !== strokeFilter) return false;
			if (!q) return true;
			return (
				r.char.includes(searchFilter.trim()) ||
				(r.variants ?? []).some((v) => v.includes(searchFilter.trim())) ||
				foldVietnamese(r.sinoVi).includes(q) ||
				foldVietnamese(r.nameVi).includes(q)
			);
		});
	});

	const candidateKanjis = $derived.by(() => {
		if (selectedRadicals.length === 0) return [] as string[];
		const sets = selectedRadicals.map((sel) => {
			const rad = radicals.find((r) => r.char === sel || r.variants?.includes(sel));
			const chars = new SvelteSet<string>();
			for (const sample of rad?.sampleKanji ?? []) {
				for (const ch of Array.from(sample)) {
					if (/[\u4e00-\u9fff]/.test(ch)) chars.add(ch);
				}
			}
			return chars;
		});

		if (sets.length === 1) return [...sets[0]].slice(0, 18);
		const intersection = [...sets[0]].filter((ch) => sets.every((s) => s.has(ch)));
		if (intersection.length > 0) return intersection.slice(0, 18);
		const union = new SvelteSet<string>();
		for (const s of sets) {
			for (const ch of s) union.add(ch);
		}
		return [...union].slice(0, 18);
	});
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape' && open) {
			onClose();
		}
	}}
/>

<svelte:document
	onpointerdown={(e) => {
		if (!open) return;
		const target = e.target as Element | null;
		if (!target?.closest('[data-radical-picker]') && !target?.closest('[data-radical-trigger]')) {
			onClose();
		}
	}}
/>

{#if open}
	<div
		data-radical-picker
		class="max-h-[70vh] overflow-y-auto rounded-2xl border border-border-strong bg-bg-surface p-4 shadow-2xl"
		role="dialog"
		aria-modal="true"
		aria-label="Tra cứu Hán tự theo 214 Bộ thủ Kangxi"
	>
		<div class="flex flex-wrap items-center justify-between gap-2 border-b border-border-default pb-3">
			<div class="flex items-center gap-2">
				<span
					class="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-bg-yellow-soft text-text-on-yellow"
				>
					<Puzzle class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				</span>
				<div>
					<h3 class="text-sm font-bold text-text-primary">Tra cứu Kanji theo 214 Bộ thủ</h3>
					<p class="text-xs text-text-muted">
						Chọn 1 hoặc nhiều bộ thủ (VD: 言 + 寺, 氵 + 青) kèm âm Hán Việt
					</p>
				</div>
			</div>

			<div class="flex items-center gap-2">
				{#if selectedRadicals.length > 0}
					<button
						type="button"
						onclick={onClear}
						class="inline-flex items-center gap-1 rounded-full border border-border-default bg-bg-subtle px-2.5 py-1 text-xs font-semibold text-text-primary hover:border-brand-yellow"
					>
						<Eraser class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						Xóa ({selectedRadicals.length})
					</button>
				{/if}
				<button
					type="button"
					onclick={onClose}
					class="rounded-lg p-1.5 text-text-secondary hover:bg-bg-subtle hover:text-text-primary"
					aria-label="Đóng bảng bộ thủ"
				>
					<X class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				</button>
			</div>
		</div>

		<!-- Filter by Hán Việt & Stroke Count -->
		<div class="mt-3 flex flex-wrap items-center gap-2">
			<div class="relative min-w-[180px] flex-1">
				<Search class="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-text-muted" strokeWidth={1.8} aria-hidden="true" />
				<input
					type="text"
					bind:value={searchFilter}
					aria-label="Tìm bộ thủ theo Hán Việt hoặc ký tự"
					placeholder="Tìm bộ thủ: TÂM, THỦY, NGÔN, 言..."
					class="w-full rounded-xl border border-border-default bg-bg-canvas py-1.5 pr-3 pl-8 text-xs text-text-primary placeholder:text-text-muted focus:border-brand-yellow focus:outline-none"
				/>
			</div>

			<div class="flex flex-wrap items-center gap-1">
				<button
					type="button"
					aria-pressed={strokeFilter === null}
					onclick={() => (strokeFilter = null)}
					class="rounded-full px-2.5 py-1 text-xs font-semibold transition-colors {strokeFilter ===
					null
						? 'bg-brand-yellow text-text-on-yellow'
						: 'bg-bg-subtle text-text-secondary hover:text-text-primary'}"
				>
					Tất cả nét
				</button>
				{#each availableStrokeCounts as sc (sc)}
					<button
						type="button"
						aria-pressed={strokeFilter === sc}
						onclick={() => (strokeFilter = strokeFilter === sc ? null : sc)}
						class="rounded-full px-2 py-1 text-xs font-semibold transition-colors {strokeFilter === sc
							? 'bg-brand-yellow text-text-on-yellow'
							: 'bg-bg-subtle text-text-secondary hover:text-text-primary'}"
					>
						{sc} nét
					</button>
				{/each}
			</div>
		</div>

		<!-- Matching Kanji candidates strip -->
		{#if candidateKanjis.length > 0}
			<div class="mt-3 rounded-xl border border-brand-yellow/50 bg-bg-yellow-tint/70 p-2.5">
				<p class="text-[11px] font-semibold text-text-on-yellow">
					Chữ Hán chứa bộ thủ [{selectedRadicals.join(' + ')}] — bấm để chèn vào ô tìm kiếm:
				</p>
				<div class="mt-1.5 flex flex-wrap gap-1.5">
					{#each candidateKanjis as ch (ch)}
						<button
							type="button"
							onclick={() => onSelectKanji?.(ch)}
							class="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-border-strong bg-bg-surface font-jp text-base font-bold text-text-primary transition-transform hover:-translate-y-0.5 hover:border-brand-yellow hover:bg-bg-yellow-soft"
						>
							{ch}
						</button>
					{/each}
				</div>
			</div>
		{/if}

		<!-- Radical Grid -->
		<div class="mt-3 grid max-h-56 grid-cols-3 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-5 md:grid-cols-6">
			{#each filteredRadicals as rad (rad.number)}
				{@const isSelected = selectedRadicals.includes(rad.char)}
				<button
					type="button"
					aria-pressed={isSelected}
					onclick={() => onToggleRadical(rad.char)}
					class="flex flex-col items-center rounded-xl border px-2 py-2 text-center transition-all {isSelected
						? 'border-brand-yellow bg-brand-yellow text-text-on-yellow shadow-sm'
						: 'border-border-default bg-bg-canvas text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft'}"
				>
					<div class="flex items-baseline gap-1">
						<span class="font-jp text-lg font-bold">{rad.char}</span>
						{#if rad.variants && rad.variants.length > 0}
							<span class="font-jp text-xs">({rad.variants[0]})</span>
						{/if}
					</div>
					<span class="mt-0.5 text-[10px] font-bold tracking-tight uppercase">{rad.sinoVi}</span>
					<span class="w-full truncate text-[10px]">{rad.strokeCount} nét · {rad.nameVi}</span>
				</button>
			{/each}
		</div>
	</div>
{/if}
