<script lang="ts">
	import { browser } from '$app/environment';
	import { SvelteMap } from 'svelte/reactivity';
	import { buildApiUrl } from '$api/client';
	import { saveItemToSrs } from '$db/duro-db';
	import { FALLBACK_GRAMMAR_CLUSTERS, GRAMMAR_12_AXES } from '$db/phonetic-graph';
	import { aiDrawer } from '$runes/ai-drawer.svelte';
	import { stripRubyForSpeech, uiPrefs } from '$runes/ui-prefs.svelte';
	import type { GrammarContrastCluster } from '$types/contracts';
	import {
		BookmarkPlus,
		Check,
		CheckCircle2,
		Database,
		Lightbulb,
		Scale,
		Sparkles,
		Volume2,
		XCircle,
		Zap
	} from '@lucide/svelte';
	import StudyRubyText from './StudyRubyText.svelte';

	let clusters = $state.raw<readonly GrammarContrastCluster[]>(FALLBACK_GRAMMAR_CLUSTERS);
	let apiSourceLabel = $state<'local_fallback' | 'go_api'>('local_fallback');
	let selectedAxisCode = $state<string>('all');
	let savedNoticeVi = $state<string | null>(null);

	$effect(() => {
		if (!browser) return;
		const ctrl = new AbortController();
		fetch(buildApiUrl('/api/v1/dict/grammar-clusters'), {
			headers: { Accept: 'application/json' },
			signal: ctrl.signal
		})
			.then(async (res) => {
				if (res.ok) return res.json();
				await res.body?.cancel().catch(() => {});
				return null;
			})
			.then((data: unknown) => {
				const arr = Array.isArray(data)
					? (data as GrammarContrastCluster[])
					: typeof data === 'object' &&
						  data !== null &&
						  'clusters' in data &&
						  Array.isArray((data as { clusters: GrammarContrastCluster[] }).clusters)
						? (data as { clusters: GrammarContrastCluster[] }).clusters
						: null;
				if (arr && arr.length > 0) {
					const byId = new SvelteMap<string, GrammarContrastCluster>();
					for (const c of arr) byId.set(c.id, c);
					for (const fb of FALLBACK_GRAMMAR_CLUSTERS) {
						if (!byId.has(fb.id)) byId.set(fb.id, fb);
					}
					clusters = Array.from(byId.values());
					apiSourceLabel = 'go_api';
				}
			})
			.catch(() => {
				// Keep rich local fallback seamlessly when offline or server is stopped
			});

		return () => ctrl.abort();
	});

	const filteredClusters = $derived(
		selectedAxisCode === 'all'
			? clusters
			: clusters.filter((c) => c.axisCode === selectedAxisCode)
	);

	async function handleSavePattern(
		cluster: GrammarContrastCluster,
		item: GrammarContrastCluster['items'][number]
	) {
		await saveItemToSrs({
			targetType: 'grammar',
			targetId: item.grammarId,
			headword: item.pattern,
			reading: item.pattern.replace(/^〜|^~/, ''),
			jlptLevel: item.jlptLevel,
			meaningVi: item.coreNuanceVi,
			exampleRuby: item.sampleJpRuby,
			exampleVi: item.sampleVi,
			tags: [cluster.axisTitleVi]
		});
		savedNoticeVi = `Đã thêm mẫu ngữ pháp 「${item.pattern}」 vào Sổ tay FSRS!`;
	}
</script>

<div class="space-y-6">
	{#if savedNoticeVi}
		<div
			role="status"
			class="flex items-center gap-2 rounded-xl border border-brand-yellow bg-bg-yellow-tint px-4 py-2.5 text-xs font-bold text-text-on-yellow"
		>
			<Check class="h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
			<span>{savedNoticeVi}</span>
		</div>
	{/if}

	<!-- 12 FUNCTIONAL GRAMMAR AXES OVERVIEW GRID -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div>
				<span
					class="inline-flex items-center gap-1.5 rounded-full bg-bg-yellow-soft px-3 py-1 text-xs font-bold text-text-on-yellow"
				>
					<Scale class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					12 Trục Chức năng Giao tiếp · Chống Chập Mạch Ngữ Pháp N5–N1
				</span>
				<h2 class="mt-1.5 text-lg font-bold text-text-primary sm:text-xl">
					Ma trận Đối chiếu Trực diện Các Mẫu Ngữ pháp Dễ Nhầm
				</h2>
			</div>

			<span class="inline-flex items-center gap-1.5 rounded-full border border-border-default bg-bg-subtle px-3 py-1 text-xs font-semibold text-text-secondary">
				{#if apiSourceLabel === 'go_api'}
					<Zap class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					<span>Đồng bộ Go Dictionary API</span>
				{:else}
					<Database class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					<span>Kho Đối chiếu Cục bộ</span>
				{/if}
			</span>
		</div>

		<div class="mt-4 flex flex-wrap gap-2">
			<button
				type="button"
				onclick={() => (selectedAxisCode = 'all')}
				class="rounded-xl px-3 py-1.5 text-xs font-bold transition {selectedAxisCode === 'all'
					? 'bg-brand-yellow text-text-on-yellow'
					: 'bg-bg-subtle text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary'}"
			>
				Tất cả 12 trục ({clusters.length} bàn cân)
			</button>
			{#each GRAMMAR_12_AXES as ax (ax.axisCode)}
				<button
					type="button"
					onclick={() => (selectedAxisCode = ax.axisCode)}
					class="rounded-xl px-3 py-1.5 text-xs font-bold transition {selectedAxisCode ===
					ax.axisCode
						? 'bg-brand-yellow text-text-on-yellow'
						: 'bg-bg-subtle text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary'}"
				>
					{ax.titleVi}
				</button>
			{/each}
		</div>

		{#if selectedAxisCode !== 'all'}
			{@const activeAxis = GRAMMAR_12_AXES.find((a) => a.axisCode === selectedAxisCode)}
			{#if activeAxis}
				<div class="mt-3 rounded-xl bg-bg-canvas p-3.5 text-xs text-text-primary">
					<strong>{activeAxis.titleVi}:</strong> {activeAxis.summaryVi}
					<span class="ml-2 font-jp font-semibold text-text-secondary">
						({activeAxis.samplePatterns.join(' · ')})
					</span>
				</div>
			{/if}
		{/if}
	</section>

	<!-- SIDE-BY-SIDE CONTRAST TABLES -->
	{#if filteredClusters.length === 0}
		<div class="rounded-2xl border border-border-default bg-bg-surface p-6 text-center">
			<p class="text-sm text-text-secondary">
				Trục chức năng này đang dùng các mẫu đại diện ở trên — bấm
				<button
					type="button"
					onclick={() => (selectedAxisCode = 'all')}
					class="font-bold text-text-primary underline decoration-brand-yellow"
				>
					Xem toàn bộ các bàn cân đối chiếu chi tiết
				</button>
				hoặc hỏi Duro AI Sensei so sánh cặp bất kỳ!
			</p>
		</div>
	{:else}
		{#each filteredClusters as cluster (cluster.id)}
			<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card">
				<div class="flex flex-wrap items-start justify-between gap-3">
					<div>
						<h3 class="text-base font-bold text-text-primary sm:text-lg">
							{cluster.axisTitleVi}
						</h3>
						<p class="mt-1 flex items-start gap-1.5 text-xs text-text-secondary sm:text-sm">
							<Lightbulb class="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							<span><strong>Quy tắc phân biệt 1 giây:</strong> {cluster.summaryVi}</span>
						</p>
					</div>

					<button
						type="button"
						onclick={() =>
							aiDrawer.openExplain({
								mode: 'micro_tutor',
								targetType: 'grammar',
								targetText: cluster.items.map((i) => i.pattern).join(' vs '),
								customQuestionVi: `Đặt bài tập phân biệt nhanh cho cụm ${cluster.axisTitleVi}`
							})}
						class="inline-flex items-center gap-1.5 rounded-xl bg-bg-yellow-soft px-3.5 py-2 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow"
					>
						<Sparkles class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						Hỏi Duro AI đặt câu bẫy JLPT
					</button>
				</div>

				<div class="mt-4 overflow-x-auto">
					<table class="w-full min-w-[680px] border-collapse text-left text-xs sm:text-sm">
						<thead>
							<tr class="border-b border-border-strong bg-bg-subtle text-xs font-bold text-text-primary">
								<th class="rounded-tl-xl px-3 py-2.5">Mẫu ngữ pháp</th>
								{#each cluster.dimensionLabelsVi as dim (dim)}
									<th class="px-3 py-2.5">{dim}</th>
								{/each}
								<th class="px-3 py-2.5">Câu đối chiếu tối thiểu (Minimal Pair)</th>
								<th class="rounded-tr-xl px-3 py-2.5 text-right">Thao tác</th>
							</tr>
						</thead>
						<tbody>
							{#each cluster.items as item (item.grammarId)}
								<tr class="border-b border-border-default align-top hover:bg-bg-canvas">
									<td class="px-3 py-3 whitespace-nowrap">
										<div class="font-jp text-base font-bold text-text-primary">{item.pattern}</div>
										<span
											class="mt-1 inline-block rounded-md bg-bg-yellow-tint px-2 py-0.5 text-[11px] font-bold text-text-on-yellow"
										>
											{item.jlptLevel}
										</span>
									</td>

									{#each cluster.dimensionLabelsVi as dim (dim)}
										{@const cellVal = item.dimensionValues[dim] ?? item.coreNuanceVi}
										<td class="px-3 py-3 text-xs text-text-primary">
											{#if cellVal.includes('✗') || cellVal.toUpperCase().includes('CẤM')}
												<span class="inline-flex items-center gap-1 rounded-md border border-border-strong bg-bg-subtle px-2 py-0.5 font-bold text-text-primary">
													<XCircle class="h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
													<span>{cellVal.replace(/^[✗✓]\s*/, '')}</span>
												</span>
											{:else if cellVal.includes('✓')}
												<span class="inline-flex items-center gap-1 rounded-md border border-brand-yellow/60 bg-bg-yellow-soft px-2 py-0.5 font-bold text-text-on-yellow">
													<CheckCircle2 class="h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
													<span>{cellVal.replace(/^[✗✓]\s*/, '')}</span>
												</span>
											{:else}
												{cellVal}
											{/if}
										</td>
									{/each}

									<td class="px-3 py-3">
										<div class="text-sm text-text-primary">
											<StudyRubyText text={item.sampleJpRuby} />
										</div>
										<div class="mt-0.5 text-xs text-text-secondary">{item.sampleVi}</div>
									</td>

									<td class="px-3 py-3 text-right whitespace-nowrap">
										<div class="inline-flex items-center gap-1.5">
											<button
												type="button"
												onclick={() =>
													uiPrefs.speakJapanese(stripRubyForSpeech(item.sampleJpRuby), 1.0)}
												class="rounded-lg border border-border-default bg-bg-surface p-1.5 text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary"
												title="Nghe câu mẫu"
											>
												<Volume2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
											</button>
											<button
												type="button"
												onclick={() => handleSavePattern(cluster, item)}
												class="inline-flex items-center gap-1 rounded-lg bg-bg-yellow-soft px-2.5 py-1.5 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow"
											>
												<BookmarkPlus class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
												Lưu
											</button>
										</div>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			</section>
		{/each}
	{/if}
</div>
