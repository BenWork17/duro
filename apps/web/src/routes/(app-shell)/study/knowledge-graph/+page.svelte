<script lang="ts">
	import { SvelteDate, SvelteSet } from 'svelte/reactivity';
	import GrammarContrastMatrix from '$components/study/GrammarContrastMatrix.svelte';
	import PhoneticGraphExplorer from '$components/study/PhoneticGraphExplorer.svelte';
	import StudySubNav from '$components/study/StudySubNav.svelte';
	import {
		computeMasteryVisualState,
		computeRetrievability,
		isBurnedMastery,
		MASTERY_STATE_META
	} from '$db/fsrs-scheduler';
	import { useStudyWorkspaceLive } from '$runes/dexie-live.svelte';
	import type { MasteryVisualState } from '$types/contracts';
	import { Grid3x3, Network, Scale, Star } from '@lucide/svelte';

	const workspace = useStudyWorkspaceLive();
	const snap = $derived(workspace.current);

	let activeSection = $state<'phonetic' | 'grammar' | 'coverage'>('phonetic');
	let jlptFilter = $state<'ALL' | 'N5' | 'N4' | 'N3' | 'N2' | 'N1'>('ALL');
	let stateFilter = $state<'ALL' | MasteryVisualState>('ALL');

	const ghostKeySet = $derived(
		new SvelteSet(snap.activeGhosts.map((g) => `${g.targetType}:${g.targetId}`))
	);

	const coverageItems = $derived.by(() => {
		const now = new SvelteDate();
		const nowMs = now.getTime();
		const vf = snap.settings.vacationFreeze;
		const activeFreezeMs =
			vf?.isActive && vf.startedAt
				? Math.min(
						Math.min(14, Math.max(1, vf.plannedDays || 3)) * 86_400_000,
						Math.max(0, nowMs - Date.parse(vf.startedAt))
					)
				: 0;

		return snap.cards
			.filter((c) => {
				if (c.isSuspended) return false;
				if (jlptFilter !== 'ALL' && c.jlptLevel !== jlptFilter) return false;
				const st = computeMasteryVisualState(
					c,
					ghostKeySet.has(`${c.targetType}:${c.targetId}`),
					now,
					activeFreezeMs
				);
				if (stateFilter !== 'ALL' && st !== stateFilter) return false;
				return true;
			})
			.map((c) => {
				const st = computeMasteryVisualState(
					c,
					ghostKeySet.has(`${c.targetType}:${c.targetId}`),
					now,
					activeFreezeMs
				);
				return {
					card: c,
					visualState: st,
					retrievabilityPct:
						c.reps === 0 ? 0 : Math.round(computeRetrievability(c, now, activeFreezeMs) * 100),
					burned: isBurnedMastery(c)
				};
			});
	});

	const stateLegendKeys: MasteryVisualState[] = [
		'unseen',
		'learning',
		'memorizing',
		'fading_due',
		'mastered'
	];
</script>

<svelte:head>
	<title>Bản đồ Độ phủ 5 Màu, Đồ thị Thanh phù & Ma trận 12 Trục Ngữ pháp — Duro</title>
</svelte:head>

<div class="mx-auto max-w-5xl space-y-5 pb-10">
	<StudySubNav
		dueCount={snap.dueCardCount}
		ghostCount={snap.activeGhosts.length}
		leechCount={snap.activeLeechCount}
		foldersCount={snap.folders.length}
		isFrozen={snap.settings.vacationFreeze.isActive}
	/>

	<!-- 1. 5-COLOR MASTERY COVERAGE MAP -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card">
		<div class="flex flex-wrap items-start justify-between gap-3">
			<div>
				<span
					class="inline-flex items-center gap-1.5 rounded-full bg-bg-yellow-soft px-3 py-1 text-xs font-bold text-text-on-yellow"
				>
					<Grid3x3 class="h-3.5 w-3.5" />
					Bản đồ Độ phủ Trí nhớ 5 Trạng thái Màu (FSRS Real-Time DSR)
				</span>
				<h2 class="mt-1.5 text-lg font-bold text-text-primary sm:text-xl">
					Toàn cảnh Sức khỏe Trí nhớ Cá nhân ({snap.cards.length} mục đã gom)
				</h2>
			</div>

			<div class="flex flex-wrap items-center gap-1.5">
				{#each ['ALL', 'N5', 'N4', 'N3', 'N2', 'N1'] as lv (lv)}
					<button
						type="button"
						onclick={() => (jlptFilter = lv as typeof jlptFilter)}
						class="rounded-lg px-2.5 py-1 text-xs font-bold transition {jlptFilter === lv
							? 'bg-brand-yellow text-text-on-yellow'
							: 'bg-bg-subtle text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary'}"
					>
						{lv === 'ALL' ? 'Tất cả JLPT' : lv}
					</button>
				{/each}
			</div>
		</div>

		<!-- 5-State Interactive Color Legend -->
		<div class="mt-4 flex flex-wrap gap-2">
			<button
				type="button"
				onclick={() => (stateFilter = 'ALL')}
				class="rounded-xl border px-3 py-1.5 text-xs font-bold {stateFilter === 'ALL'
					? 'border-brand-yellow bg-brand-yellow text-text-on-yellow'
					: 'border-border-default bg-bg-canvas text-text-secondary'}"
			>
				Tất cả ({snap.cards.length})
			</button>
			{#each stateLegendKeys as stKey (stKey)}
				{@const meta = MASTERY_STATE_META[stKey]}
				<button
					type="button"
					onclick={() => (stateFilter = stateFilter === stKey ? 'ALL' : stKey)}
					class="rounded-xl border px-3 py-1.5 text-xs font-bold transition {meta.cssClass} {stateFilter ===
					stKey
						? 'ring-2 ring-brand-yellow'
						: ''}"
				>
					{meta.labelVi}: {snap.masteryCounts[stKey]}
				</button>
			{/each}
		</div>

		<!-- Heatmap Tile Grid -->
		<div class="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4 md:grid-cols-6">
			{#each coverageItems as item (item.card.id)}
				{@const meta = MASTERY_STATE_META[item.visualState]}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
				<a href="/search?tab={item.card.targetType}&q={encodeURIComponent(item.card.headword)}"
					class="group relative flex flex-col justify-between rounded-xl border p-2.5 transition hover:shadow-xs {meta.cssClass}"
					title="{item.card.headword} ({item.card.reading}) — {item.card.meaningVi} | S={item.card.stability.toFixed(1)}d, R={item.retrievabilityPct}%"
				>
					<div class="flex items-start justify-between gap-1">
						<span class="font-jp text-base font-bold leading-snug">{item.card.headword}</span>
						{#if item.burned}
							<Star class="h-3.5 w-3.5 shrink-0 fill-current" />
						{/if}
					</div>
					<div class="mt-1 flex items-center justify-between text-[10px] font-bold">
						<span>{item.card.sinoVi ?? item.card.jlptLevel ?? item.card.targetType}</span>
						<span>{item.card.reps > 0 ? `R ${item.retrievabilityPct}%` : 'Mới'}</span>
					</div>
				</a>
			{/each}
		</div>
	</section>

	<!-- 2. SECTION TAB SWITCHER: PHONETIC GRAPH vs 12-AXIS GRAMMAR CONTRAST MATRIX -->
	<div class="flex flex-wrap gap-2">
		<button
			type="button"
			onclick={() => (activeSection = 'phonetic')}
			class="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition {activeSection ===
			'phonetic'
				? 'bg-brand-yellow text-text-on-yellow shadow-xs'
				: 'border border-border-default bg-bg-surface text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary'}"
		>
			<Network class="h-4 w-4" />
			Đồ thị Bộ thủ & Thanh phù (Hán Việt ⇄ Âm On)
		</button>

		<button
			type="button"
			onclick={() => (activeSection = 'grammar')}
			class="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition {activeSection ===
			'grammar'
				? 'bg-brand-yellow text-text-on-yellow shadow-xs'
				: 'border border-border-default bg-bg-surface text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary'}"
		>
			<Scale class="h-4 w-4" />
			Ma trận Đối chiếu 12 Trục Ngữ pháp
		</button>
	</div>

	{#if activeSection === 'phonetic'}
		<PhoneticGraphExplorer cards={snap.cards} />
	{:else}
		<GrammarContrastMatrix />
	{/if}
</div>
