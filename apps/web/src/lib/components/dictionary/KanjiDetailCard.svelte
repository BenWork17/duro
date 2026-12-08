<script lang="ts">
	import {
		AlertTriangle,
		Check,
		FileEdit,
		Lightbulb,
		Network,
		PenTool,
		Sparkles,
		Star,
		Volume2
	} from '@lucide/svelte';
	import { resolve } from '$app/paths';
	import StreamingRubyText from '$components/ai/StreamingRubyText.svelte';
	import {
		getPersonalNote,
		isItemSavedInSrs,
		saveItemToSrs,
		savePersonalNote
	} from '$db/duro-db';
	import { aiDrawer } from '$runes/ai-drawer.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import type { KanjiEntry } from '$types/contracts';

	interface Props {
		entry: KanjiEntry;
	}

	let { entry }: Props = $props();

	let savedInSrs = $state(false);
	let savingSrs = $state(false);
	let noteOpen = $state(false);
	let noteText = $state('');
	let noteSaved = $state(false);

	$effect(() => {
		const ch = entry.char;
		let cancelled = false;
		void isItemSavedInSrs('kanji', ch)
			.then((ok) => {
				if (!cancelled) savedInSrs = ok;
			})
			.catch(() => {});

		void getPersonalNote('kanji', ch)
			.then((existing) => {
				if (cancelled) return;
				noteText = existing ?? '';
				noteOpen = Boolean(existing);
			})
			.catch(() => {});

		return () => {
			cancelled = true;
		};
	});

	async function handleSaveKanji() {
		if (savingSrs) return;
		savingSrs = true;
		try {
			await saveItemToSrs({
				targetType: 'kanji',
				targetId: entry.char,
				headword: entry.char,
				reading: [...(entry.onyomi ?? []), ...(entry.kunyomi ?? [])].slice(0, 3).join('・'),
				meaningVi: entry.meaningVi,
				sinoVi: entry.sinoVietnamese,
				jlptLevel: entry.jlptLevel
			});
			savedInSrs = true;
		} finally {
			savingSrs = false;
		}
	}

	async function handleSaveNote() {
		const clean = noteText.slice(0, 1000);
		noteText = clean;
		await savePersonalNote('kanji', entry.char, clean);
		noteSaved = true;
		setTimeout(() => {
			noteSaved = false;
		}, 1800);
	}

	function handleAskAi() {
		aiDrawer.openExplain({
			mode: 'micro_tutor',
			targetType: 'kanji',
			targetId: entry.char,
			targetText: entry.char,
			userJlptLevel: uiPrefs.targetJlpt
		});
	}
</script>

<article
	class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)] transition-all hover:border-border-strong"
>
	<div class="flex flex-col gap-5 sm:flex-row">
		<!-- Genkouyoushi Specimen Cell (109x109 KanjiVG or Crisp Font) -->
		<div class="flex shrink-0 flex-col items-center">
			<div
				class="relative flex h-32 w-32 items-center justify-center rounded-2xl border-2 border-border-strong bg-bg-canvas shadow-inner"
			>
				<svg viewBox="0 0 109 109" class="pointer-events-none absolute inset-0 h-full w-full">
					<line
						x1="54.5"
						y1="0"
						x2="54.5"
						y2="109"
						stroke="#EDE6D6"
						stroke-width="1"
						stroke-dasharray="3 3"
					/>
					<line
						x1="0"
						y1="54.5"
						x2="109"
						y2="54.5"
						stroke="#EDE6D6"
						stroke-width="1"
						stroke-dasharray="3 3"
					/>
					{#if entry.kanjiVg && entry.kanjiVg.strokes.length > 0}
						{#each entry.kanjiVg.strokes as stroke (stroke.index)}
							<path
								d={stroke.svgPath}
								fill="none"
								stroke={stroke.partGroup === 'radical' ? '#B47B00' : '#1C1917'}
								stroke-width="4.1"
								stroke-linecap="round"
								stroke-linejoin="round"
							/>
						{/each}
					{/if}
				</svg>

				{#if !entry.kanjiVg || entry.kanjiVg.strokes.length === 0}
					<span class="relative z-10 font-jp text-6xl font-bold text-text-primary">
						{entry.char}
					</span>
				{/if}
			</div>

			<div class="mt-2 flex items-center gap-1.5 text-xs font-semibold text-text-secondary">
				<span>{entry.strokeCount} nét</span>
				{#if entry.jlptLevel}
					<span>·</span>
					<span class="rounded-full bg-bg-yellow-soft px-2 py-0.5 font-bold text-text-on-yellow">
						{entry.jlptLevel}
					</span>
				{/if}
			</div>
		</div>

		<!-- Core Metadata: Hán Việt, Meaning, Onyomi, Kunyomi, Radical -->
		<div class="min-w-0 flex-1">
			<div class="flex flex-wrap items-center gap-2">
				<span
					data-hanviet-badge
					class="rounded-xl border border-brand-yellow bg-brand-yellow px-3 py-1 text-sm font-extrabold tracking-wide text-text-on-yellow uppercase"
				>
					{entry.sinoVietnamese}
				</span>
				<h2 class="text-xl font-bold text-text-primary">{entry.meaningVi}</h2>
			</div>

			<div class="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
				<div class="rounded-xl border border-border-default bg-bg-canvas px-3 py-2">
					<span class="text-[11px] font-bold text-text-muted uppercase">Âm On (音読み)</span>
					<div class="mt-1 flex flex-wrap items-center gap-1.5">
						{#each entry.onyomi ?? ['—'] as on (on)}
							<button
								type="button"
								onclick={() => uiPrefs.speakJapanese(on)}
								class="inline-flex items-center gap-1 rounded-lg bg-bg-yellow-tint px-2 py-0.5 font-jp text-sm font-semibold text-text-on-yellow hover:bg-brand-yellow"
							>
								{on}
								{#if on !== '—'}
									<Volume2 class="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
								{/if}
							</button>
						{/each}
					</div>
				</div>

				<div class="rounded-xl border border-border-default bg-bg-canvas px-3 py-2">
					<span class="text-[11px] font-bold text-text-muted uppercase">Âm Kun (訓読み)</span>
					<div class="mt-1 flex flex-wrap items-center gap-1.5">
						{#each entry.kunyomi ?? ['—'] as kun (kun)}
							<button
								type="button"
								onclick={() => uiPrefs.speakJapanese(kun.replace(/\./g, ''))}
								class="inline-flex items-center gap-1 rounded-lg bg-bg-subtle px-2 py-0.5 font-jp text-sm font-semibold text-text-primary hover:bg-bg-yellow-soft"
							>
								{kun}
								{#if kun !== '—'}
									<Volume2 class="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
								{/if}
							</button>
						{/each}
					</div>
				</div>
			</div>

			{#if entry.radical}
				<p class="mt-2.5 text-xs text-text-secondary">
					<span class="font-semibold text-text-primary">Bộ thủ gốc:</span>
					<span class="font-jp font-bold">{entry.radical}</span>
					{#if entry.radicalNameVi}
						({entry.radicalNameVi}{entry.radicalNumber ? ` · Bộ số ${entry.radicalNumber}` : ''})
					{/if}
				</p>
			{/if}

			{#if entry.components && entry.components.length > 0}
				<div class="mt-2 flex flex-wrap items-center gap-1.5">
					<span class="text-xs font-semibold text-text-secondary">Cấu tạo:</span>
					{#each entry.components as comp, idx (idx)}
						<span
							class="rounded-lg border border-border-default bg-bg-subtle px-2 py-0.5 text-xs text-text-primary"
						>
							<strong class="font-jp">{comp.part}</strong>
							{#if comp.sinoVi}
								({comp.sinoVi})
							{/if}
							: {comp.meaningVi}
						</span>
					{/each}
				</div>
			{/if}
		</div>
	</div>

	<!-- Action Buttons -->
	<div class="mt-4 flex flex-wrap items-center gap-2 border-y border-border-default py-3">
		<a
			href={resolve(`/kanji-studio?kanji=${encodeURIComponent(entry.char)}`)}
			class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow-hover"
		>
			<PenTool class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
			Tập chép 10 ô chữ {entry.char}
		</a>

		<button
			type="button"
			onclick={handleSaveKanji}
			class="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors {savedInSrs
				? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
				: 'border-border-strong bg-bg-surface text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft'}"
		>
			{#if savedInSrs}
				<Check class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				Đã lưu Sổ tay
			{:else}
				<Star class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				Lưu vào Sổ tay
			{/if}
		</button>

		<button
			type="button"
			onclick={handleAskAi}
			class="inline-flex items-center gap-1.5 rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3.5 py-2 text-xs font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow"
		>
			<Sparkles class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
			Hỏi Duro AI triết tự
		</button>

		<button
			type="button"
			onclick={() => (noteOpen = !noteOpen)}
			class="ml-auto inline-flex items-center gap-1 rounded-xl border border-border-default bg-bg-canvas px-3 py-2 text-xs font-medium text-text-secondary hover:text-text-primary"
		>
			<FileEdit class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
			Ghi chú
		</button>
	</div>

	<!-- Mnemonic & Phonetic Family Rule (Hán Việt ⇄ Âm On) -->
	{#if entry.mnemonicVi || entry.phoneticFamily}
		<div class="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
			{#if entry.mnemonicVi}
				<div class="rounded-xl border border-brand-yellow/40 bg-bg-yellow-tint/60 p-3.5">
					<div class="flex items-center gap-1.5 text-xs font-bold text-text-on-yellow">
						<Lightbulb class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						Mẹo nhớ hình tượng & Hán Việt
					</div>
					<p class="mt-1 text-xs font-medium text-text-primary leading-relaxed">
						{entry.mnemonicVi}
					</p>
				</div>
			{/if}

			{#if entry.phoneticFamily}
				<div class="rounded-xl border border-border-default bg-bg-subtle p-3.5">
					<div class="flex items-center justify-between gap-2">
						<div class="flex items-center gap-1.5 text-xs font-bold text-text-primary">
							<Network class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
							Họ Thanh phù [{entry.phoneticFamily.phoneticRoot}] → {entry.phoneticFamily.primaryOnyomi}
						</div>
						<a
							href={resolve('/study/knowledge-graph')}
							class="text-[11px] font-semibold text-brand-yellow-text hover:underline"
						>
							Mở bản đồ →
						</a>
					</div>
					<p class="mt-1 text-xs text-text-secondary">{entry.phoneticFamily.ruleSummaryVi}</p>
					<div class="mt-2 flex flex-wrap gap-1.5">
						{#each entry.phoneticFamily.siblingChars as sib (sib)}
							<a
								href={resolve(`/search?q=${encodeURIComponent(sib)}&tab=kanji`)}
								class="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-border-strong bg-bg-surface font-jp text-sm font-bold text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft"
							>
								{sib}
							</a>
						{/each}
					</div>
				</div>
			{/if}
		</div>
	{/if}

	<!-- Compounds Grouped by Reading -->
	{#if entry.compoundsByReading && entry.compoundsByReading.length > 0}
		<div class="mt-4 space-y-3">
			<h3 class="text-xs font-bold tracking-wide text-text-secondary uppercase">
				Từ ghép tiêu biểu phân theo âm đọc
			</h3>
			<div class="grid grid-cols-1 gap-3 md:grid-cols-2">
				{#each entry.compoundsByReading as grp, gIdx (gIdx)}
					<div class="rounded-xl border border-border-default bg-bg-canvas p-3">
						<span
							class="inline-block rounded-full bg-bg-yellow-soft px-2.5 py-0.5 font-jp text-xs font-bold text-text-on-yellow"
						>
							{grp.readingType === 'onyomi' ? 'Âm On' : 'Âm Kun'}: {grp.reading}
						</span>
						<div class="mt-2 space-y-1.5">
							{#each grp.items as item (item.word)}
								<div class="flex items-center justify-between gap-2 text-xs">
									<a
										href={resolve(`/search?q=${encodeURIComponent(item.word)}&tab=vocab`)}
										class="jp-prose-ruby font-semibold text-text-primary hover:underline leading-[2.0]"
									>
										<StreamingRubyText text={item.rubyNotation || item.word} />
									</a>
									<span class="truncate text-text-secondary">
										{#if item.sinoVietnamese}
											<strong data-hanviet-badge class="text-text-primary"
												>[{item.sinoVietnamese}]</strong
											>
										{/if}
										{item.meaningVi}
									</span>
								</div>
							{/each}
						</div>
					</div>
				{/each}
			</div>
		</div>
	{/if}

	<!-- Confusable Kanji Twins Warning -->
	{#if entry.confusableTwins && entry.confusableTwins.length > 0}
		<div class="mt-4 rounded-xl border border-brand-yellow/55 bg-bg-yellow-tint/65 p-3.5">
			<div class="flex items-center gap-1.5 text-xs font-bold text-brand-yellow-text">
				<AlertTriangle class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				Cặp Hán tự sinh đôi dễ nhầm lẫn với {entry.char}
			</div>
			<div class="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
				{#each entry.confusableTwins as twin (twin.twinChar)}
					<a
						href={resolve(`/search?q=${encodeURIComponent(twin.twinChar)}&tab=kanji`)}
						class="flex items-start gap-2.5 rounded-xl border border-border-default bg-bg-surface p-2.5 transition-colors hover:border-brand-yellow"
					>
						<span
							class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-bg-subtle font-jp text-xl font-bold text-text-primary"
						>
							{twin.twinChar}
						</span>
						<div class="min-w-0 text-xs">
							<p class="font-bold text-text-primary">
								{twin.twinSinoVi} — {twin.twinMeaningVi}
							</p>
							<p class="mt-0.5 text-text-secondary">{twin.distinctionTip}</p>
						</div>
					</a>
				{/each}
			</div>
		</div>
	{/if}

	<!-- Personal Note (0-1000 chars) -->
	{#if noteOpen}
		<div class="mt-4 rounded-xl border border-border-strong bg-bg-subtle p-3.5">
			<div class="flex items-center justify-between">
				<label for="kanji-note-{entry.char}" class="text-xs font-bold text-text-primary">
					Ghi chú chữ {entry.char} ({entry.sinoVietnamese})
				</label>
				<span class="text-[11px] text-text-muted">{noteText.length} / 1000</span>
			</div>
			<textarea
				id="kanji-note-{entry.char}"
				bind:value={noteText}
				maxlength="1000"
				rows="2"
				placeholder="Ghi câu chuyện chiết tự của riêng bạn..."
				class="mt-2 w-full rounded-xl border border-border-default bg-bg-surface p-2.5 text-xs text-text-primary focus:border-brand-yellow focus:outline-none"
			></textarea>
			<div class="mt-2 flex items-center justify-end gap-2">
				{#if noteSaved}
					<span class="text-xs font-semibold text-brand-yellow-text">Đã lưu!</span>
				{/if}
				<button
					type="button"
					onclick={handleSaveNote}
					class="rounded-xl bg-brand-yellow px-3.5 py-1.5 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
				>
					Lưu ghi chú
				</button>
			</div>
		</div>
	{/if}
</article>
