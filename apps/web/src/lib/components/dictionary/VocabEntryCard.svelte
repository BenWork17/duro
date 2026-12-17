<script lang="ts">
	import {
		ArrowLeftRight,
		BookOpen,
		Check,
		FileEdit,
		Maximize2,
		Minimize2,
		PenTool,
		Sparkles,
		Star,
		Volume2
	} from '@lucide/svelte';
	import { resolve } from '$app/paths';
	import { SvelteSet } from 'svelte/reactivity';
	import StreamingRubyText from '$components/ai/StreamingRubyText.svelte';
	import ConjugationTable from '$components/dictionary/ConjugationTable.svelte';
	import PitchAccentDiagram from '$components/dictionary/PitchAccentDiagram.svelte';
	import {
		getPersonalNote,
		isItemSavedInSrs,
		saveItemToSrs,
		savePersonalNote
	} from '$db/duro-db';
	import { aiDrawer } from '$runes/ai-drawer.svelte';
	import { omniSearch } from '$runes/omni-search.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import type { VocabEntry } from '$types/contracts';

	interface Props {
		entry: VocabEntry;
		mode?: 'javi' | 'jaja';
		defaultCompact?: boolean;
	}

	let { entry, mode = 'javi', defaultCompact = false }: Props = $props();

	let isCompact = $derived(defaultCompact);
	let savedInSrs = $state(false);
	let savingSrs = $state(false);
	let noteEditorOpen = $state(false);
	let noteText = $state('');
	let noteSavedFeedback = $state(false);

	$effect(() => {
		const id = entry.id;
		let cancelled = false;
		void isItemSavedInSrs('vocab', id)
			.then((ok) => {
				if (!cancelled) savedInSrs = ok;
			})
			.catch(() => {});

		void getPersonalNote('vocab', id)
			.then((existing) => {
				if (cancelled) return;
				noteText = existing ?? '';
				noteEditorOpen = Boolean(existing);
			})
			.catch(() => {});

		return () => {
			cancelled = true;
		};
	});

	const kanjiCharsCsv = $derived.by(() => {
		if (entry.kanjiBreakdown && entry.kanjiBreakdown.length > 0) {
			return entry.kanjiBreakdown.map((k) => k.char).join(',');
		}
		const chars = Array.from(entry.kanjiHeadword).filter((c) => /[\u4e00-\u9fff]/.test(c));
		return [...new SvelteSet(chars)].join(',');
	});

	function jlptBadgeClass(level?: string): string {
		switch (level) {
			case 'N5':
				return 'border border-border-strong bg-bg-subtle text-text-primary';
			case 'N4':
				return 'border border-brand-yellow/55 bg-bg-yellow-tint text-text-on-yellow';
			case 'N3':
				return 'border border-brand-yellow bg-bg-yellow-soft text-text-on-yellow';
			case 'N2':
				return 'border border-brand-yellow-hover bg-brand-yellow text-text-on-yellow';
			case 'N1':
				return 'border border-text-primary bg-text-primary text-bg-canvas';
			default:
				return 'border border-border-default bg-bg-subtle text-text-secondary';
		}
	}

	async function handleSaveToNotebook() {
		if (savingSrs) return;
		savingSrs = true;
		try {
			const firstEx = entry.sensesVi[0]?.examples?.[0];
			await saveItemToSrs({
				targetType: 'vocab',
				targetId: entry.id,
				headword: entry.kanjiHeadword,
				reading: entry.kanaReading,
				meaningVi: entry.sensesVi[0]?.glossesVi.join('; ') ?? '',
				sinoVi: entry.sinoVietnamese,
				jlptLevel: entry.jlptLevel,
				exampleRuby: firstEx?.jpRuby,
				exampleVi: firstEx?.viText
			});
			savedInSrs = true;
		} finally {
			savingSrs = false;
		}
	}

	async function handleSaveNote() {
		const trimmed = noteText.slice(0, 1000);
		noteText = trimmed;
		await savePersonalNote('vocab', entry.id, trimmed);
		noteSavedFeedback = true;
		setTimeout(() => {
			noteSavedFeedback = false;
		}, 1800);
	}

	function handleAskDuroAi() {
		aiDrawer.openExplain({
			mode: 'micro_tutor',
			targetType: 'vocab',
			targetId: entry.id,
			targetText: entry.kanjiHeadword,
			userJlptLevel: uiPrefs.targetJlpt
		});
	}
</script>

<article
	onmouseenter={() => omniSearch.setFocusedContext(entry)}
	onfocusin={() => omniSearch.setFocusedContext(entry)}
	class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)] transition-all hover:border-border-strong hover:shadow-[var(--shadow-card-hover)]"
>
	<!-- Header: Headword + Kana + Pitch Accent + JLPT & POS Badges -->
	<div class="flex flex-wrap items-start justify-between gap-4">
		<div class="min-w-0 flex-1">
			<div class="flex flex-wrap items-center gap-2">
				{#if entry.jlptLevel}
					<span class="rounded-full px-2.5 py-0.5 text-xs font-bold {jlptBadgeClass(entry.jlptLevel)}">
						JLPT {entry.jlptLevel}
					</span>
				{/if}
				{#each entry.posLabelsVi ?? [] as pos (pos)}
					<span
						class="rounded-full border border-border-default bg-bg-subtle px-2.5 py-0.5 text-xs font-medium text-text-secondary"
					>
						{pos}
					</span>
				{/each}
				{#if entry.freqRank}
					<span class="text-xs text-text-muted">Top #{entry.freqRank} thông dụng</span>
				{/if}
			</div>

			<div class="mt-2 flex flex-wrap items-baseline gap-3">
				<h2 class="jp-prose-ruby text-3xl font-bold text-text-primary leading-[2.0]">
					<StreamingRubyText text={entry.rubyNotation} segments={entry.rubySegments} />
				</h2>

				<span class="font-jp text-base font-medium text-text-secondary">
					【{entry.kanaReading}】
				</span>

				{#if entry.romaji}
					<span class="text-sm text-text-muted">{entry.romaji}</span>
				{/if}

				<button
					type="button"
					onclick={() => uiPrefs.speakJapanese(entry.kanaReading || entry.kanjiHeadword)}
					class="inline-flex items-center gap-1 rounded-full border border-border-default bg-bg-subtle px-2.5 py-1 text-xs font-semibold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft"
					aria-label="Nghe phát âm JP {entry.kanjiHeadword}"
				>
					<Volume2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					JP
				</button>
			</div>

			<div class="mt-2 flex flex-wrap items-center gap-3">
				{#if entry.sinoVietnamese}
					<span
						data-hanviet-badge
						class="inline-flex items-center gap-1.5 rounded-xl border border-brand-yellow/60 bg-bg-yellow-tint px-3 py-1 text-xs font-bold tracking-wide text-text-on-yellow uppercase"
					>
						Âm Hán Việt: {entry.sinoVietnamese}
					</span>
				{/if}

				{#if uiPrefs.pitchAccent && entry.pitchAccents && entry.pitchAccents.length > 0}
					{#each entry.pitchAccents as pa, idx (idx)}
						<PitchAccentDiagram pitch={pa} />
					{/each}
				{/if}
			</div>
		</div>

		<!-- View density toggle: Compact vs Full -->
		<button
			type="button"
			onclick={() => (isCompact = !isCompact)}
			class="inline-flex items-center gap-1 rounded-xl border border-border-default bg-bg-canvas px-2.5 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary"
			title={isCompact ? 'Mở rộng đầy đủ nghĩa & ví dụ' : 'Thu gọn nghĩa'}
		>
			{#if isCompact}
				<Maximize2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				Đầy đủ
			{:else}
				<Minimize2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				Thu gọn
			{/if}
		</button>
	</div>

	<!-- Cross-Pillar Action Bar: Save SRS | Kanji Copybook | Ask Duro AI | Personal Note -->
	<div class="mt-4 flex flex-wrap items-center gap-2 border-y border-border-default py-3">
		<button
			type="button"
			onclick={handleSaveToNotebook}
			class="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition-all {savedInSrs
				? 'border-brand-yellow bg-brand-yellow text-text-on-yellow'
				: 'border-border-strong bg-bg-surface text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft'}"
		>
			{#if savedInSrs}
				<Check class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				Đã lưu vào Sổ tay
			{:else}
				<Star class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				Lưu vào Sổ tay
			{/if}
		</button>

		{#if kanjiCharsCsv}
			<a
				href={resolve(`/kanji-studio?kanji=${encodeURIComponent(kanjiCharsCsv)}`)}
				class="inline-flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-subtle px-3.5 py-2 text-xs font-semibold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft"
			>
				<PenTool class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				Tập chép chữ này ({kanjiCharsCsv.replace(/,/g, ' · ')})
			</a>
		{/if}

		<button
			type="button"
			onclick={handleAskDuroAi}
			class="inline-flex items-center gap-1.5 rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3.5 py-2 text-xs font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow"
		>
			<Sparkles class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
			Hỏi Duro AI
		</button>

		<button
			type="button"
			onclick={() => (noteEditorOpen = !noteEditorOpen)}
			class="ml-auto inline-flex items-center gap-1 rounded-xl border border-border-default bg-bg-canvas px-3 py-2 text-xs font-medium text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary"
		>
			<FileEdit class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
			{noteText ? 'Ghi chú đã lưu' : 'Ghi chú cá nhân'}
		</button>
	</div>

	<!-- Meanings: Japanese-Japanese Monolingual Mode OR Vietnamese Bilingual Mode -->
	{#if mode === 'jaja' && entry.sensesJa && entry.sensesJa.length > 0}
		<div class="mt-4 space-y-3">
			<div class="flex items-center gap-1.5 text-xs font-bold text-text-secondary uppercase">
				<BookOpen class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				Định nghĩa Quốc ngữ Nhật – Nhật (国語辞典)
			</div>
			<ol class="space-y-2.5">
				{#each entry.sensesJa as jaDef, idx (idx)}
					<li class="flex items-start gap-2.5 rounded-xl bg-bg-subtle/60 p-3">
						<span
							class="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-yellow text-xs font-bold text-text-on-yellow"
						>
							{idx + 1}
						</span>
						<div class="min-w-0 flex-1">
							<p class="font-jp text-sm font-medium text-text-primary leading-relaxed">{jaDef}</p>
							{#if !isCompact && entry.sensesVi[idx]}
								<p class="mt-1 text-xs text-text-muted">
									Đối chiếu Việt: {entry.sensesVi[idx].glossesVi.join('; ')}
								</p>
							{/if}
						</div>
					</li>
				{/each}
			</ol>
		</div>
	{:else}
		<ol class="mt-4 space-y-4">
			{#each entry.sensesVi as sense (sense.index)}
				<li class="space-y-2">
					<div class="flex items-start gap-2.5">
						<span
							class="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-bg-yellow-soft border border-brand-yellow text-xs font-bold text-text-on-yellow"
						>
							{sense.index}
						</span>
						<div class="min-w-0 flex-1">
							<p class="text-base font-semibold text-text-primary">
								{sense.glossesVi.join('; ')}
							</p>
							{#if !isCompact && sense.usageNoteVi}
								<p class="mt-0.5 text-xs text-text-secondary">
									Sắc thái: {sense.usageNoteVi}
								</p>
							{/if}
						</div>
					</div>

					{#if !isCompact && sense.examples && sense.examples.length > 0}
						<div class="ml-8 space-y-2 border-l-2 border-brand-yellow/60 pl-3.5">
							{#each sense.examples as ex, exIdx (ex.id ?? exIdx)}
								<div class="rounded-xl bg-bg-canvas px-3 py-2">
									<div class="flex items-start justify-between gap-2">
										<p class="jp-prose-ruby text-sm font-medium text-text-primary leading-[2.0]">
											<StreamingRubyText
												text={ex.jpRuby || ex.jpText || ''}
												highlightTerm={entry.kanjiHeadword}
											/>
										</p>
										<button
											type="button"
											onclick={() => uiPrefs.speakJapanese(ex.jpText || ex.jpRuby)}
											class="shrink-0 rounded-lg p-1 text-text-muted hover:bg-bg-yellow-soft hover:text-text-primary"
											aria-label="Nghe câu ví dụ"
										>
											<Volume2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
										</button>
									</div>
									<p class="mt-0.5 text-xs text-text-secondary">{ex.viText}</p>
								</div>
							{/each}
						</div>
					{/if}
				</li>
			{/each}
		</ol>
	{/if}

	<!-- Transitivity Pair, Synonyms & Collocations -->
	{#if !isCompact && (entry.transitivityPair || (entry.synonyms && entry.synonyms.length > 0) || (entry.collocations && entry.collocations.length > 0))}
		<div class="mt-4 grid grid-cols-1 gap-3 border-t border-border-default pt-4 md:grid-cols-2">
			{#if entry.transitivityPair}
				<div class="rounded-xl border border-border-default bg-bg-canvas p-3">
					<div class="flex items-center gap-1.5 text-xs font-bold text-text-secondary">
						<ArrowLeftRight class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						Cặp Tự động từ ⇄ Tha động từ
					</div>
					<a
						href={resolve(`/search?q=${encodeURIComponent(entry.transitivityPair.headword)}&tab=vocab`)}
						class="mt-1.5 flex items-baseline gap-2 font-jp text-sm font-bold text-text-primary hover:underline"
					>
						<span>{entry.transitivityPair.headword}</span>
						<span class="text-xs font-normal text-text-secondary">
							({entry.transitivityPair.kanaReading})
						</span>
					</a>
					<p class="mt-0.5 text-xs text-text-secondary">{entry.transitivityPair.shortGlossVi}</p>
					{#if entry.transitivityPair.relationNoteVi}
						<p class="mt-1 text-[11px] text-text-muted">{entry.transitivityPair.relationNoteVi}</p>
					{/if}
				</div>
			{/if}

			{#if entry.synonyms && entry.synonyms.length > 0}
				<div class="rounded-xl border border-border-default bg-bg-canvas p-3">
					<p class="text-xs font-bold text-text-secondary">Từ đồng nghĩa & Dễ nhầm</p>
					<div class="mt-1.5 space-y-1.5">
						{#each entry.synonyms as syn (syn.headword)}
							<div class="text-xs">
								<a
									href={resolve(`/search?q=${encodeURIComponent(syn.headword)}&tab=vocab`)}
									class="font-jp font-bold text-text-primary hover:underline"
								>
									{syn.headword} ({syn.kanaReading})
								</a>
								<span class="text-text-secondary"> — {syn.shortGlossVi}</span>
							</div>
						{/each}
					</div>
				</div>
			{/if}

			{#if entry.collocations && entry.collocations.length > 0}
				<div class="rounded-xl border border-border-default bg-bg-canvas p-3 md:col-span-2">
					<p class="text-xs font-bold text-text-secondary">Cụm kết hợp từ tự nhiên (Collocations)</p>
					<div class="mt-2 flex flex-wrap gap-1.5">
						{#each entry.collocations as col (col)}
							<a
								href={resolve(`/search?q=${encodeURIComponent(col)}&tab=examples`)}
								class="rounded-full border border-border-default bg-bg-surface px-3 py-1 font-jp text-xs font-medium text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft"
							>
								{col}
							</a>
						{/each}
					</div>
				</div>
			{/if}
		</div>
	{/if}

	<!-- 15-Form Deterministic Conjugation Table -->
	{#if !isCompact && entry.posGroup && entry.posGroup !== 'noun' && entry.posGroup !== 'other'}
		<ConjugationTable
			headword={entry.kanjiHeadword}
			readingHira={entry.kanaReading}
			posGroup={entry.posGroup}
			initialForms={entry.conjugations}
		/>
	{/if}

	<!-- Personal Note (0-1000 chars) stored in Dexie Local-First DB -->
	{#if noteEditorOpen}
		<div class="mt-4 rounded-xl border border-border-strong bg-bg-subtle p-3.5">
			<div class="flex items-center justify-between">
				<label for="note-{entry.id}" class="text-xs font-bold text-text-primary">
					Ghi chú & Mẹo nhớ cá nhân (Lưu ngoại tuyến vào Sổ tay)
				</label>
				<span class="text-[11px] text-text-muted">{noteText.length} / 1000 ký tự</span>
			</div>
			<textarea
				id="note-{entry.id}"
				bind:value={noteText}
				maxlength="1000"
				rows="2"
				placeholder="Viết mẹo nhớ Hán Việt, ngữ cảnh công việc hoặc ví dụ của riêng bạn..."
				class="mt-2 w-full rounded-xl border border-border-default bg-bg-surface p-2.5 text-xs text-text-primary placeholder:text-text-muted focus:border-brand-yellow focus:outline-none"
			></textarea>
			<div class="mt-2 flex items-center justify-end gap-2">
				{#if noteSavedFeedback}
					<span class="text-xs font-semibold text-brand-yellow-text">Đã lưu ghi chú!</span>
				{/if}
				<button
					type="button"
					onclick={handleSaveNote}
					class="rounded-xl bg-brand-yellow px-3.5 py-1.5 text-xs font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow-hover"
				>
					Lưu ghi chú
				</button>
			</div>
		</div>
	{/if}
</article>
