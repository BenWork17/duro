<script lang="ts">
	import { resolve } from '$app/paths';
	import { SvelteMap } from 'svelte/reactivity';
	import { duroDb, hasIndexedDb, KANJI_CHAR_RE, saveItemToSrs, type SrsCard } from '$db/duro-db';
	import { computeMasteryVisualState, MASTERY_STATE_META } from '$db/fsrs-scheduler';
	import {
		analyzeSinoVietToOnyomi,
		PHONETIC_SERIES_CLUSTERS,
		SEMANTIC_RADICAL_CLUSTERS,
		SINO_VIET_PHONETIC_RULES
	} from '$db/phonetic-graph';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import { BookmarkPlus, Check, Compass, Network, PenTool, Sparkles, Volume2 } from '@lucide/svelte';
	import StudyRubyText from './StudyRubyText.svelte';

	interface Props {
		cards: SrsCard[];
	}

	let { cards }: Props = $props();

	let selectedClusterId = $state<string>(PHONETIC_SERIES_CLUSTERS[0]!.clusterId);
	let selectedRadicalChar = $state<string>(SEMANTIC_RADICAL_CLUSTERS[0]!.radical);
	let predictorInput = $state('THANH');
	let savedToastVi = $state<string | null>(null);
	let savingCluster = $state(false);

	const activeCluster = $derived(
		PHONETIC_SERIES_CLUSTERS.find((c) => c.clusterId === selectedClusterId) ??
			PHONETIC_SERIES_CLUSTERS[0]!
	);

	const activeRadical = $derived(
		SEMANTIC_RADICAL_CLUSTERS.find((r) => r.radical === selectedRadicalChar) ??
			SEMANTIC_RADICAL_CLUSTERS[0]!
	);

	const livePrediction = $derived(analyzeSinoVietToOnyomi(predictorInput));

	const cardMapByKanji = $derived.by(() => {
		const m = new SvelteMap<string, SrsCard>();
		for (const c of cards) {
			if (c.targetType === 'kanji') m.set(c.headword, c);
			else {
				for (const ch of c.headword) {
					if (KANJI_CHAR_RE.test(ch) && !m.has(ch)) m.set(ch, c);
				}
			}
		}
		return m;
	});

	async function handleSaveMemberKanji(member: (typeof activeCluster.members)[number]) {
		const readingJoined = member.kunyomi
			? `${member.onyomi}・${member.kunyomi.replace(/\./g, '')}`
			: member.onyomi;
		await saveItemToSrs({
			targetType: 'kanji',
			targetId: member.kanji,
			headword: member.kanji,
			reading: readingJoined,
			sinoVi: member.sinoVi,
			jlptLevel: member.jlptLevel,
			meaningVi: member.meaningVi,
			exampleRuby: member.coreWords[0]?.ruby,
			exampleVi: member.coreWords[0]?.meaningVi,
			tags: [`Thanh phù ${activeCluster.phoneticRoot}`]
		});
		savedToastVi = `Đã lưu chữ ${member.kanji} (${member.sinoVi} → ${member.onyomi}) vào Sổ tay FSRS!`;
	}

	async function handleSaveWholeCluster() {
		if (savingCluster) return;
		savingCluster = true;
		try {
			const persistAll = async () => {
				for (const member of activeCluster.members) {
					const readingJoined = member.kunyomi
						? `${member.onyomi}・${member.kunyomi.replace(/\./g, '')}`
						: member.onyomi;
					await saveItemToSrs({
						targetType: 'kanji',
						targetId: member.kanji,
						headword: member.kanji,
						reading: readingJoined,
						sinoVi: member.sinoVi,
						jlptLevel: member.jlptLevel,
						meaningVi: member.meaningVi,
						exampleRuby: member.coreWords[0]?.ruby,
						exampleVi: member.coreWords[0]?.meaningVi,
						tags: [`Thanh phù ${activeCluster.phoneticRoot}`]
					});
				}
			};

			if (hasIndexedDb()) {
				await duroDb.transaction('rw', [duroDb.srsCards, duroDb.studyFolders], persistAll);
			} else {
				await persistAll();
			}
			savedToastVi = `Đã gom trọn bộ ${activeCluster.members.length} chữ họ Thanh phù 「${activeCluster.phoneticRoot}」 vào Sổ tay!`;
		} finally {
			savingCluster = false;
		}
	}
</script>

<div class="space-y-6">
	{#if savedToastVi}
		<div
			role="status"
			class="flex items-center gap-2 rounded-xl border border-brand-yellow bg-bg-yellow-tint px-4 py-2.5 text-xs font-bold text-text-on-yellow"
		>
			<Check class="h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
			<span>{savedToastVi}</span>
		</div>
	{/if}

	<!-- 1. INTERACTIVE PHONETIC SERIES GRAPH (THANH PHÙ HÁN VIỆT <-> ÂM ON) -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card">
		<div class="flex flex-wrap items-start justify-between gap-3">
			<div>
				<span
					class="inline-flex items-center gap-1.5 rounded-full bg-bg-yellow-soft px-3 py-1 text-xs font-bold text-text-on-yellow"
				>
					<Network class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					Vũ khí Độc quyền Người Việt · Chữ Hình thanh (85% Jōyō Kanji)
				</span>
				<h2 class="mt-1.5 text-lg font-bold text-text-primary sm:text-xl">
					Đồ thị Thanh phù & Gia đình Từ ghép (Học 1 Suy ra 6)
				</h2>
			</div>

			<div class="flex flex-wrap items-center gap-2">
				<button
					type="button"
					disabled={savingCluster}
					onclick={handleSaveWholeCluster}
					class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-3.5 py-2 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow-hover disabled:opacity-50"
				>
					<BookmarkPlus class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
					Lưu cả cụm 「{activeCluster.phoneticRoot}」
				</button>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
				<a href="{resolve('/kanji-studio')}?kanji={encodeURIComponent(activeCluster.members.map((m) => m.kanji).join(','))}"
					class="inline-flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-subtle px-3.5 py-2 text-xs font-bold text-text-primary hover:bg-bg-yellow-tint"
				>
					<PenTool class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					Tập chép cả cụm
				</a>
			</div>
		</div>

		<!-- Cluster selector pills -->
		<div class="mt-4 flex flex-wrap gap-2">
			{#each PHONETIC_SERIES_CLUSTERS as cl (cl.clusterId)}
				{@const isSelected = cl.clusterId === activeCluster.clusterId}
				<button
					type="button"
					onclick={() => (selectedClusterId = cl.clusterId)}
					class="inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition {isSelected
						? 'border-brand-yellow bg-brand-yellow text-text-on-yellow shadow-xs'
						: 'border-border-default bg-bg-canvas text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-tint'}"
				>
					<span class="font-jp text-base">{cl.phoneticRoot}</span>
					<span>{cl.rootSinoVi} → {cl.primaryOnyomi}</span>
				</button>
			{/each}
		</div>

		<!-- Central Root Hub & Rule Summary -->
		<div class="mt-4 rounded-2xl border border-brand-yellow/60 bg-bg-yellow-tint/60 p-4">
			<div class="flex flex-wrap items-center gap-3">
				<div
					class="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl bg-brand-yellow text-text-on-yellow shadow-xs"
				>
					<span class="font-jp text-2xl font-bold leading-none">{activeCluster.phoneticRoot}</span>
					<span class="mt-0.5 text-[10px] font-bold">{activeCluster.primaryOnyomi}</span>
				</div>
				<div class="min-w-0 flex-1">
					<div class="flex flex-wrap items-center gap-2">
						<span class="rounded-lg bg-bg-yellow-soft px-2.5 py-0.5 text-xs font-bold text-text-on-yellow">
							{activeCluster.ruleBadgeVi}
						</span>
						{#if activeCluster.secondaryOnyomi}
							<span class="text-xs font-semibold text-text-secondary">
								Biến âm phụ: {activeCluster.secondaryOnyomi}
							</span>
						{/if}
					</div>
					<p class="mt-1 text-xs text-text-primary sm:text-sm">
						{activeCluster.ruleSummaryVi}
					</p>
				</div>
			</div>
		</div>

		<!-- Sibling Kanji Graph Cards -->
		<div class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
			{#each activeCluster.members as m (m.kanji)}
				{@const matchedCard = cardMapByKanji.get(m.kanji)}
				{@const visualState = computeMasteryVisualState(matchedCard)}
				{@const stateMeta = MASTERY_STATE_META[visualState]}
				<article
					class="flex flex-col justify-between rounded-2xl border border-border-default bg-bg-canvas p-4 transition hover:border-brand-yellow"
				>
					<div>
						<div class="flex items-start justify-between gap-2">
							<div class="flex items-center gap-2.5">
								<button
									type="button"
									onclick={() => uiPrefs.speakJapanese(m.coreWords[0]?.word ?? m.kanji, 1.0)}
									class="flex h-12 w-12 items-center justify-center rounded-xl border border-border-strong bg-bg-surface font-jp text-2xl font-bold text-text-primary hover:bg-bg-yellow-tint"
									title="Nghe phát âm"
								>
									{m.kanji}
								</button>
								<div>
									<div class="flex items-center gap-1.5">
										<span class="rounded-md bg-bg-yellow-soft px-2 py-0.5 text-xs font-bold text-text-on-yellow">
											{m.sinoVi}
										</span>
										<span class="font-jp text-sm font-bold text-text-primary">{m.onyomi}</span>
									</div>
									<div class="mt-0.5 text-xs text-text-muted">
										Ý phù: <strong class="font-jp text-text-primary">{m.radical}</strong> ({m.radicalMeaningVi})
									</div>
								</div>
							</div>

							<span class="rounded-full border px-2 py-0.5 text-[11px] font-bold {stateMeta.cssClass}">
								{stateMeta.shortVi}
							</span>
						</div>

						<p class="mt-2.5 text-sm font-semibold text-text-primary">{m.meaningVi}</p>

						<div class="mt-2 space-y-1 rounded-xl bg-bg-surface p-2.5">
							{#each m.coreWords as cw (cw.word)}
								<div class="flex items-center justify-between gap-2 text-xs">
									<span class="text-sm text-text-primary">
										<StudyRubyText text={cw.ruby} />
									</span>
									<span class="text-text-secondary">{cw.meaningVi}</span>
								</div>
							{/each}
						</div>
					</div>

					<div class="mt-3 flex items-center justify-between border-t border-border-default pt-2.5 text-xs">
						<div class="flex items-center gap-2">
							<button
								type="button"
								onclick={() => uiPrefs.speakJapanese(m.coreWords[0]?.word ?? m.kanji, 1.0)}
								class="inline-flex items-center gap-1 font-semibold text-text-secondary hover:text-text-primary"
							>
								<Volume2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								Nghe
							</button>
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
							<a href="{resolve('/kanji-studio')}?kanji={encodeURIComponent(m.kanji)}"
								class="inline-flex items-center gap-1 font-semibold text-text-secondary hover:text-text-primary"
							>
								<PenTool class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								Viết
							</a>
						</div>

						<button
							type="button"
							onclick={() => handleSaveMemberKanji(m)}
							class="inline-flex items-center gap-1 rounded-lg bg-bg-yellow-soft px-2.5 py-1 font-bold text-text-on-yellow hover:bg-brand-yellow"
						>
							<BookmarkPlus class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
							Lưu SRS
						</button>
					</div>
				</article>
			{/each}
		</div>
	</section>

	<!-- 2. SINO-VIETNAMESE <-> ONYOMI 6 CONVERSION RULES & LIVE PREDICTOR -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div>
				<h3 class="text-lg font-bold text-text-primary">
					6 Quy tắc Vàng Chuyển âm Hán Việt ⇄ Âm On (音読み)
				</h3>
				<p class="text-xs text-text-secondary sm:text-sm">
					Nhập bất kỳ 1 âm Hán Việt nào bên dưới để giải mã tức thì khuôn âm On tiếng Nhật:
				</p>
			</div>

			<div class="flex items-center gap-2 rounded-xl border border-brand-yellow bg-bg-yellow-tint p-2">
				<Sparkles class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				<input
					type="text"
					bind:value={predictorInput}
					placeholder="VD: THANH, HỌC, PHÁT, TÂM..."
					aria-label="Nhập âm Hán Việt để đoán âm On"
					class="w-40 rounded-lg border border-border-strong bg-bg-surface px-2.5 py-1 text-xs font-bold uppercase text-text-primary focus:outline-none"
				/>
				<span class="text-xs font-bold text-text-on-yellow">
					→ {livePrediction.predictedOnyomiHint}
				</span>
			</div>
		</div>

		<div class="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
			{#each SINO_VIET_PHONETIC_RULES as rule (rule.id)}
				{@const isMatchedRule = livePrediction.rimeRule?.id === rule.id}
				<div
					class="rounded-2xl border p-4 transition {isMatchedRule
						? 'border-brand-yellow bg-bg-yellow-tint/70 ring-1 ring-brand-yellow'
						: 'border-border-default bg-bg-canvas'}"
				>
					<div class="flex items-center justify-between gap-2">
						<span class="rounded-lg bg-bg-yellow-soft px-2.5 py-0.5 text-xs font-bold text-text-on-yellow">
							{rule.sinoPatternVi}
						</span>
						<span class="rounded-md bg-bg-yellow-tint px-2 py-0.5 text-xs font-bold text-brand-yellow-text">
							Khớp ~{rule.confidencePct}%
						</span>
					</div>
					<div class="mt-2 font-jp text-sm font-bold text-text-primary">
						{rule.shortFormula}
					</div>
					<p class="mt-1 text-xs text-text-secondary">
						{rule.explanationVi}
					</p>
					<div class="mt-3 space-y-1.5 border-t border-border-default pt-2.5">
						{#each rule.examples as ex (ex.kanji)}
							<div class="text-xs">
								<span class="font-jp font-bold text-text-primary">{ex.kanji}</span>
								<span class="font-semibold text-text-secondary"> ({ex.sinoVi} → {ex.onyomi}): </span>
								<StudyRubyText text={ex.sampleWordRuby} />
							</div>
						{/each}
					</div>
				</div>
			{/each}
		</div>
	</section>

	<!-- 3. SEMANTIC RADICAL CLUSTERS (TRỤC Ý NGHĨA BỘ THỦ) -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card">
		<div class="flex items-center gap-2">
			<Compass class="h-5 w-5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
			<h3 class="text-lg font-bold text-text-primary">
				Trục Ý nghĩa — Gom nhóm Họ chữ theo Bộ thủ (Ý phù)
			</h3>
		</div>

		<div class="mt-3 flex flex-wrap gap-2">
			{#each SEMANTIC_RADICAL_CLUSTERS as rad (rad.radical)}
				<button
					type="button"
					onclick={() => (selectedRadicalChar = rad.radical)}
					class="rounded-xl border px-3.5 py-1.5 text-xs font-bold transition {rad.radical ===
					activeRadical.radical
						? 'border-brand-yellow bg-brand-yellow text-text-on-yellow'
						: 'border-border-default bg-bg-canvas text-text-primary hover:bg-bg-yellow-tint'}"
				>
					<span class="font-jp text-sm">{rad.radical}</span> · {rad.nameVi}
				</button>
			{/each}
		</div>

		<p class="mt-3 text-xs text-text-secondary sm:text-sm">
			<strong>Trường nghĩa {activeRadical.nameVi}:</strong> {activeRadical.meaningThemeVi}
		</p>

		<div class="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
			{#each activeRadical.kanjiList as k (k.kanji)}
				{@const cardHit = cardMapByKanji.get(k.kanji)}
				{@const st = computeMasteryVisualState(cardHit)}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
				<a href="{resolve('/search')}?tab=kanji&q={encodeURIComponent(k.kanji)}"
					class="flex flex-col items-center rounded-xl border p-3 text-center transition hover:shadow-xs {MASTERY_STATE_META[
						st
					].cssClass}"
				>
					<span class="font-jp text-2xl font-bold text-text-primary">{k.kanji}</span>
					<span class="mt-1 text-xs font-bold">{k.sinoVi} · {k.jlptLevel}</span>
					<span class="mt-0.5 line-clamp-1 text-[11px] font-medium">{k.meaningVi}</span>
				</a>
			{/each}
		</div>
	</section>
</div>
