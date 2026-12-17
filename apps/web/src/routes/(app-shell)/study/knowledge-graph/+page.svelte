<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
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
	import {
		Award,
		BookOpen,
		Flame,
		Grid3x3,
		Network,
		Scale,
		Sparkles,
		Sprout
	} from '@lucide/svelte';

	const VALID_MASTERY_STATES: readonly MasteryVisualState[] = [
		'unseen',
		'learning',
		'memorizing',
		'fading_due',
		'mastered'
	];

	function parseStateParam(raw: string | null): 'ALL' | MasteryVisualState {
		if (raw && (VALID_MASTERY_STATES as readonly string[]).includes(raw)) {
			return raw as MasteryVisualState;
		}
		return 'ALL';
	}

	const workspace = useStudyWorkspaceLive();
	const snap = $derived(workspace.current);

	let activeSection = $state<'phonetic' | 'grammar' | 'coverage'>('phonetic');
	let jlptFilter = $state<'ALL' | 'N5' | 'N4' | 'N3' | 'N2' | 'N1'>('ALL');
	let stateFilter = $state<'ALL' | MasteryVisualState>('ALL');

	$effect(() => {
		const param = page.url.searchParams.get('state');
		if (param) {
			stateFilter = parseStateParam(param);
		}
	});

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

	const stateIconMap: Record<MasteryVisualState, typeof Flame> = {
		unseen: BookOpen,
		learning: Sprout,
		memorizing: Sparkles,
		fading_due: Flame,
		mastered: Award
	};
</script>

<svelte:head>
	<title>Bản đồ Độ phủ 5 Cấp độ, Đồ thị Thanh phù & Ma trận 12 Trục Ngữ pháp — Duro</title>
</svelte:head>

<div class="mx-auto max-w-5xl space-y-5 pb-10">
	<StudySubNav
		dueCount={snap.dueCardCount}
		ghostCount={snap.activeGhosts.length}
		leechCount={snap.activeLeechCount}
		foldersCount={snap.folders.length}
		isFrozen={snap.settings.vacationFreeze.isActive}
	/>

	<!-- 1. 5-LEVEL WARM MONOCHROMATIC MASTERY COVERAGE MAP -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card">
		<div class="flex flex-wrap items-start justify-between gap-3">
			<div>
				<span
					class="inline-flex items-center gap-1.5 rounded-full bg-bg-yellow-soft px-3 py-1 text-xs font-bold text-text-on-yellow"
				>
					<Grid3x3 class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					Bản đồ Độ phủ Trí nhớ 5 Cấp độ Ấm (FSRS Real-Time DSR)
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

		<!-- 5-State Interactive Warm Honey Scale Legend -->
		<div class="mt-4 flex flex-wrap gap-2">
			<button
				type="button"
				onclick={() => (stateFilter = 'ALL')}
				class="rounded-xl border px-3 py-1.5 text-xs font-bold {stateFilter === 'ALL'
					? 'border-brand-yellow bg-brand-yellow text-text-on-yellow'
					: 'border-border-default bg-bg-canvas text-text-secondary hover:text-text-primary'}"
			>
				Tất cả ({snap.cards.length})
			</button>
			{#each stateLegendKeys as stKey (stKey)}
				{@const meta = MASTERY_STATE_META[stKey]}
				{@const LegendIcon = stateIconMap[stKey]}
				<button
					type="button"
					onclick={() => (stateFilter = stateFilter === stKey ? 'ALL' : stKey)}
					class="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition {meta.cssClass} {stateFilter ===
					stKey
						? 'ring-2 ring-brand-yellow'
						: ''}"
				>
					<LegendIcon class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
					<span>{meta.labelVi}: {snap.masteryCounts[stKey]}</span>
				</button>
			{/each}
		</div>

		<!-- Heatmap Tile Grid -->
		<div class="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4 md:grid-cols-6">
			{#each coverageItems as item (item.card.id)}
				{@const meta = MASTERY_STATE_META[item.visualState]}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
				<a href="{resolve('/search')}?tab={item.card.targetType}&q={encodeURIComponent(item.card.headword)}"
					class="group relative flex flex-col justify-between rounded-xl border p-2.5 transition hover:shadow-xs {meta.cssClass}"
					title="{item.card.headword} ({item.card.reading}) — {item.card.meaningVi} | S={item.card.stability.toFixed(1)}d, R={item.retrievabilityPct}%"
				>
					<div class="flex items-start justify-between gap-1">
						<span class="font-jp text-base font-bold leading-snug text-text-primary">{item.card.headword}</span>
						{#if item.burned || item.visualState === 'mastered'}
							<Award class="h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						{:else if item.visualState === 'fading_due'}
							<Flame class="h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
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
			<Network class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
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
			<Scale class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
			Ma trận Đối chiếu 12 Trục Ngữ pháp
		</button>
	</div>

	{#if activeSection === 'phonetic'}
		<PhoneticGraphExplorer cards={snap.cards} />
	{:else}
		<GrammarContrastMatrix />
	{/if}
</div>
