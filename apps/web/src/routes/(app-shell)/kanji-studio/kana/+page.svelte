<script lang="ts">
	import { resolve } from '$app/paths';
	import {
		ArrowLeft,
		CheckCircle2,
		Eraser,
		Eye,
		Lightbulb,
		PenTool,
		RotateCcw,
		Sparkles,
		Undo2,
		Volume2,
		Zap
	} from '@lucide/svelte';
	import { kanjiPointerCanvas } from '$actions/kanjiPointerCanvas';
	import {
		ALL_KANA_ENTRIES,
		DAKUON_ROWS,
		getKanaPracticeVGData,
		SEION_ROWS,
		YOON_ROWS,
		type KanaCategory,
		type KanaEntry,
		type KanaScript
	} from '$lib/kanji/kana-data';
	import { cancelJapaneseSpeech, speakJapaneseText } from '$lib/kanji/kanjivg-client';
	import type { StrokeGradeResult } from '$lib/kanji/stroke-grader';

	type ScriptViewMode = 'hiragana' | 'katakana' | 'both';

	let scriptView = $state<ScriptViewMode>('hiragana');
	let activeCategory = $state<KanaCategory>('seion');
	let selectedEntry = $state<KanaEntry>(SEION_ROWS[0]!.cells[0]!);
	let practiceScript = $state<KanaScript>('hiragana');
	let ghostGuideOn = $state<boolean>(true);

	// 5-Gate Stroke Practice Pad State
	let currentStrokeIdx = $state(0);
	let userStrokePaths = $state<string[]>([]);
	let strokeScores = $state<number[]>([]);
	let consecutiveMisses = $state(0);
	let flashRescueStroke = $state(false);
	let padFeedback = $state<{ kind: 'ok' | 'error'; text: string } | null>(null);

	// Optional 60s Kana Speed Reflex Mini-Quiz
	let quizOpen = $state(false);
	let quizPromptEntry = $state<KanaEntry>(SEION_ROWS[0]!.cells[0]!);
	let quizOptions = $state<KanaEntry[]>([]);
	let quizStreak = $state(0);
	let quizFeedback = $state<string | null>(null);

	let quizTimer: ReturnType<typeof setTimeout> | null = null;
	let rescueFlashTimer: ReturnType<typeof setTimeout> | null = null;
	let writingPadEl = $state<HTMLElement | null>(null);

	function clearRescueFlash() {
		if (rescueFlashTimer) {
			clearTimeout(rescueFlashTimer);
			rescueFlashTimer = null;
		}
		flashRescueStroke = false;
	}

	function triggerRescueFlash() {
		flashRescueStroke = true;
		if (rescueFlashTimer) clearTimeout(rescueFlashTimer);
		rescueFlashTimer = setTimeout(() => {
			flashRescueStroke = false;
			rescueFlashTimer = null;
		}, 1100);
	}

	$effect(() => {
		return () => {
			if (quizTimer) clearTimeout(quizTimer);
			clearRescueFlash();
			cancelJapaneseSpeech();
		};
	});

	const activeRows = $derived(
		activeCategory === 'seion'
			? SEION_ROWS
			: activeCategory === 'dakuon'
				? DAKUON_ROWS
				: YOON_ROWS
	);

	const activePracticeGlyph = $derived(
		practiceScript === 'hiragana' ? selectedEntry.hiragana : selectedEntry.katakana
	);

	const activeVgData = $derived(getKanaPracticeVGData(activePracticeGlyph));
	const expectedStroke = $derived(activeVgData.strokes[currentStrokeIdx] ?? null);
	const remainingStrokes = $derived(activeVgData.strokes.slice(currentStrokeIdx + 1));
	const isPadCompleted = $derived(
		activeVgData.strokes.length > 0 && currentStrokeIdx >= activeVgData.strokes.length
	);

	const avgPadAccuracy = $derived(
		strokeScores.length > 0
			? Math.round(strokeScores.reduce((a, b) => a + b, 0) / strokeScores.length)
			: 0
	);

	function resetPracticePad() {
		clearRescueFlash();
		consecutiveMisses = 0;
		currentStrokeIdx = 0;
		userStrokePaths = [];
		strokeScores = [];
		padFeedback = null;
	}

	function selectKanaCell(item: KanaEntry) {
		selectedEntry = item;
		if (scriptView === 'katakana') {
			practiceScript = 'katakana';
		} else if (scriptView === 'hiragana') {
			practiceScript = 'hiragana';
		}
		resetPracticePad();
		speakJapaneseText(practiceScript === 'katakana' ? item.katakana : item.hiragana);
		if (typeof window !== 'undefined' && window.innerWidth < 1024 && writingPadEl) {
			writingPadEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
		}
	}

	function speakEntireRow(cells: Array<KanaEntry | null>) {
		const valid = cells.filter((c): c is KanaEntry => c !== null);
		const text = valid
			.map((c) => (scriptView === 'katakana' ? c.katakana : c.hiragana))
			.join('、');
		speakJapaneseText(text, 0.88);
	}

	function undoPadStroke() {
		if (currentStrokeIdx <= 0) return;
		clearRescueFlash();
		consecutiveMisses = 0;
		currentStrokeIdx -= 1;
		userStrokePaths = userStrokePaths.slice(0, -1);
		strokeScores = strokeScores.slice(0, -1);
		padFeedback = null;
	}

	function handleKanaStrokeGraded(res: StrokeGradeResult) {
		if (res.passed) {
			clearRescueFlash();
			consecutiveMisses = 0;
			const path = expectedStroke ? expectedStroke.svgPath : res.userSvgPath;
			const nextScores = [...strokeScores, res.score];
			userStrokePaths = [...userStrokePaths, path];
			strokeScores = nextScores;
			currentStrokeIdx += 1;
			padFeedback = null;

			if (currentStrokeIdx >= activeVgData.strokes.length) {
				speakJapaneseText(`${activePracticeGlyph}、${selectedEntry.exampleReading}`);
				padFeedback = {
					kind: 'ok',
					text: `Viết chuẩn chữ 「${activePracticeGlyph}」 (${selectedEntry.romaji}) — Độ chính xác ${Math.round(
						nextScores.reduce((a, b) => a + b, 0) / Math.max(nextScores.length, 1)
					)}%!`
				};
			}
		} else {
			consecutiveMisses += 1;
			padFeedback = {
				kind: 'error',
				text: res.feedbackVi
			};
			if (consecutiveMisses >= 2) {
				triggerRescueFlash();
			}
		}
	}

	function nextQuizQuestion() {
		const pool = ALL_KANA_ENTRIES.filter((e) => e.category === activeCategory);
		const target = pool[Math.floor(Math.random() * pool.length)] ?? ALL_KANA_ENTRIES[0]!;
		const distractors = pool
			.filter((e) => e.id !== target.id)
			.sort(() => Math.random() - 0.5)
			.slice(0, 3);
		const choices = [target, ...distractors].sort(() => Math.random() - 0.5);
		quizPromptEntry = target;
		quizOptions = choices;
		quizFeedback = null;
	}

	function toggleQuiz() {
		quizOpen = !quizOpen;
		if (quizTimer) {
			clearTimeout(quizTimer);
			quizTimer = null;
		}
		if (quizOpen) {
			quizStreak = 0;
			nextQuizQuestion();
		}
	}

	function answerQuiz(choice: KanaEntry) {
		if (choice.id === quizPromptEntry.id) {
			quizStreak += 1;
			speakJapaneseText(quizPromptEntry.hiragana);
			quizFeedback = `Chính xác! ${quizPromptEntry.hiragana} / ${quizPromptEntry.katakana} = "${quizPromptEntry.romaji}"`;
			if (quizTimer) clearTimeout(quizTimer);
			quizTimer = setTimeout(() => {
				quizTimer = null;
				if (quizOpen) nextQuizQuestion();
			}, 650);
		} else {
			quizStreak = 0;
			quizFeedback = `Chưa đúng — "${choice.romaji}" là ${choice.hiragana}/${choice.katakana}. Hãy thử lại!`;
		}
	}
</script>

<svelte:head>
	<title>Bảng Chữ Cái Hiragana & Katakana Tương Tác · Duro Kana Studio</title>
</svelte:head>

<div class="mx-auto max-w-6xl space-y-5 px-4 py-5 sm:px-6">
	<!-- SVG Arrowhead Defs -->
	<svg width="0" height="0" class="sr-only" aria-hidden="true">
		<defs>
			<marker
				id="duro-kana-arrow"
				viewBox="0 0 10 10"
				refX="7"
				refY="5"
				markerWidth="5"
				markerHeight="5"
				orient="auto-start-reverse"
			>
				<path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#B47B00" />
			</marker>
		</defs>
	</svg>

	<!-- Top Header Banner -->
	<section
		class="rounded-2xl border border-brand-yellow/40 bg-gradient-to-br from-bg-yellow-soft via-bg-yellow-tint to-bg-surface p-5 shadow-card"
	>
		<div class="flex flex-col justify-between gap-4 md:flex-row md:items-center">
			<div>
				<a
					href={resolve('/kanji-studio')}
					class="inline-flex items-center gap-1.5 text-xs font-bold text-text-on-yellow/80 hover:text-text-on-yellow"
				>
					<ArrowLeft class="h-3.5 w-3.5" strokeWidth={1.8} />
					Quay lại Vở Tập Chép Kanji Genkouyoushi
				</a>
				<h1 class="mt-1 text-xl font-extrabold text-text-on-yellow sm:text-2xl">
					Bảng Chữ Cái Hiragana & Katakana Tương Tác (五十音図)
				</h1>
				<p class="mt-1 text-xs font-medium text-text-on-yellow/85 sm:text-sm">
					Đầy đủ 104 âm Seion, Dakuon/Handakuon & Yoon — Bấm vào bất kỳ chữ nào để nghe giọng chuẩn <code class="rounded bg-bg-surface/70 px-1">ja-JP</code>, xem từ vựng mẫu và tập viết từng nét!
				</p>
			</div>

			<div class="flex flex-wrap items-center gap-2">
				<button
					type="button"
					onclick={toggleQuiz}
					class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold transition-colors {quizOpen
						? 'bg-text-primary text-bg-canvas'
						: 'bg-brand-yellow text-text-on-yellow hover:bg-brand-yellow-hover'}"
				>
					<Zap class="h-4 w-4" strokeWidth={1.8} />
					{quizOpen ? 'Đóng Phản xạ Kana' : 'Phản xạ nhận mặt chữ'}
				</button>
			</div>
		</div>
	</section>

	<!-- Optional Quick Reflex Quiz Bar -->
	{#if quizOpen}
		<section class="rounded-2xl border-2 border-brand-yellow bg-bg-surface p-4 shadow-card">
			<div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
				<div>
					<span class="inline-flex items-center gap-1 rounded-full bg-bg-yellow-soft px-2.5 py-0.5 text-[11px] font-extrabold text-text-on-yellow">
						<Zap class="h-3 w-3 text-brand-yellow-text" strokeWidth={1.8} />
						Phản xạ nhanh · Chuỗi đúng: {quizStreak}
					</span>
					<p class="mt-2 text-sm font-bold text-text-primary">
						Âm Romaji <span class="rounded-lg bg-brand-yellow px-2.5 py-0.5 text-base font-extrabold text-text-on-yellow">{quizPromptEntry.romaji.toUpperCase()}</span> ứng với chữ Kana nào?
					</p>
					{#if quizFeedback}
						<p class="mt-1 text-xs font-semibold text-brand-yellow-text">{quizFeedback}</p>
					{/if}
				</div>

				<div class="grid grid-cols-4 gap-2">
					{#each quizOptions as opt (opt.id)}
						<button
							type="button"
							onclick={() => answerQuiz(opt)}
							class="flex h-14 min-w-[68px] cursor-pointer flex-col items-center justify-center rounded-xl border border-border-strong bg-bg-canvas px-2 font-jp font-bold text-text-primary transition-all hover:-translate-y-0.5 hover:border-brand-yellow hover:bg-bg-yellow-soft"
						>
							{#if scriptView === 'both'}
								<span class="flex items-baseline gap-1">
									<span class="text-lg leading-none">{opt.hiragana}</span>
									<span class="text-sm font-semibold leading-none text-text-secondary">{opt.katakana}</span>
								</span>
							{:else if scriptView === 'katakana'}
								<span class="text-xl">{opt.katakana}</span>
							{:else}
								<span class="text-xl">{opt.hiragana}</span>
							{/if}
						</button>
					{/each}
				</div>
			</div>
		</section>
	{/if}

	<!-- Filter Controls: Script Switcher (Hiragana / Katakana / Both) & Category Tabs (Seion / Dakuon / Yoon) -->
	<div
		class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-default bg-bg-surface px-4 py-3 shadow-card"
	>
		<!-- Script Mode -->
		<div class="inline-flex rounded-xl border border-border-default bg-bg-subtle p-1">
			{#each [
				{ id: 'hiragana' as const, label: 'あ Hiragana' },
				{ id: 'katakana' as const, label: 'ア Katakana' },
				{ id: 'both' as const, label: 'あ · ア Song song' }
			] as sm (sm.id)}
				<button
					type="button"
					onclick={() => {
						scriptView = sm.id;
						if (sm.id === 'hiragana') practiceScript = 'hiragana';
						if (sm.id === 'katakana') practiceScript = 'katakana';
						resetPracticePad();
					}}
					class="cursor-pointer rounded-lg px-3 py-1.5 text-xs font-bold transition-colors {scriptView ===
					sm.id
						? 'bg-brand-yellow text-text-on-yellow'
						: 'text-text-secondary hover:text-text-primary'}"
				>
					{sm.label}
				</button>
			{/each}
		</div>

		<!-- Category Tabs -->
		<div class="flex flex-wrap items-center gap-1.5">
			{#each [
				{ id: 'seion' as const, label: 'Seion · Âm cơ bản (46)' },
				{ id: 'dakuon' as const, label: 'Dakuon · Âm đục & bán đục (25)' },
				{ id: 'yoon' as const, label: 'Yoon · Âm ghép (33)' }
			] as cat (cat.id)}
				<button
					type="button"
					onclick={() => {
						activeCategory = cat.id;
						const first =
							(cat.id === 'seion'
								? SEION_ROWS
								: cat.id === 'dakuon'
									? DAKUON_ROWS
									: YOON_ROWS)[0]?.cells.find((c) => c !== null) ?? null;
						if (first) {
							selectedEntry = first;
							resetPracticePad();
						}
					}}
					class="cursor-pointer rounded-xl px-3 py-1.5 text-xs font-bold transition-colors {activeCategory ===
					cat.id
						? 'bg-brand-yellow text-text-on-yellow'
						: 'border border-border-default bg-bg-subtle text-text-secondary hover:text-text-primary'}"
				>
					{cat.label}
				</button>
			{/each}
		</div>
	</div>

	<!-- Main 2-Column Studio: Left Gojuuon Interactive Chart + Right Sticky Kana Detail & Stroke Writing Pad -->
	<div class="grid items-start gap-5 lg:grid-cols-[1fr_360px]">
		<!-- Left: Gojuuon Table -->
		<div class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-card sm:p-5">
			<!-- Vowel Column Headers -->
			<div
				class="mb-2 grid items-center gap-2 text-center text-[11px] font-extrabold text-text-muted uppercase {activeCategory ===
				'yoon'
					? 'grid-cols-[68px_repeat(3,1fr)]'
					: 'grid-cols-[68px_repeat(5,1fr)]'}"
			>
				<span>Hàng</span>
				{#if activeCategory === 'yoon'}
					<span>YA (ゃ/ャ)</span>
					<span>YU (ゅ/ュ)</span>
					<span>YO (ょ/ョ)</span>
				{:else}
					<span>A (あ/ア)</span>
					<span>I (い/イ)</span>
					<span>U (う/ウ)</span>
					<span>E (え/エ)</span>
					<span>O (お/オ)</span>
				{/if}
			</div>

			<div class="space-y-2">
				{#each activeRows as row (row.rowKey)}
					<div
						class="grid items-stretch gap-2 {activeCategory === 'yoon'
							? 'grid-cols-[68px_repeat(3,1fr)]'
							: 'grid-cols-[68px_repeat(5,1fr)]'}"
					>
						<!-- Row Header + Speak Entire Row Button -->
						<button
							type="button"
							onclick={() => speakEntireRow(row.cells)}
							title="Nghe đọc liên tiếp cả hàng {row.rowLabelJp}"
							class="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-border-default bg-bg-subtle px-1.5 py-2 text-center transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft"
						>
							<span class="font-jp text-xs font-bold text-text-primary">{row.rowLabelJp}</span>
							<span class="mt-0.5 flex items-center gap-0.5 text-[10px] font-semibold text-text-muted">
								<Volume2 class="h-2.5 w-2.5 text-brand-yellow-text" strokeWidth={1.8} />
								{row.rowLabelRomaji}
							</span>
						</button>

						{#each row.cells as cell, cIdx (cIdx)}
							{#if cell}
								{@const isSelected = selectedEntry.id === cell.id}
								<button
									type="button"
									onclick={() => selectKanaCell(cell)}
									class="group flex min-h-[68px] cursor-pointer flex-col items-center justify-center rounded-xl border px-2 py-2 text-center transition-all hover:-translate-y-0.5 hover:border-brand-yellow {isSelected
										? 'border-2 border-brand-yellow bg-bg-yellow-soft text-text-on-yellow shadow-card'
										: 'border-border-default bg-bg-canvas text-text-primary hover:bg-bg-yellow-tint/60'}"
								>
									{#if scriptView === 'hiragana'}
										<span class="font-jp text-2xl font-bold leading-tight">{cell.hiragana}</span>
									{:else if scriptView === 'katakana'}
										<span class="font-jp text-2xl font-bold leading-tight">{cell.katakana}</span>
									{:else}
										<div class="flex items-baseline gap-1.5 font-jp">
											<span class="text-xl font-bold">{cell.hiragana}</span>
											<span class="text-base font-semibold text-text-secondary">{cell.katakana}</span>
										</div>
									{/if}
									<span class="mt-0.5 text-[11px] font-bold text-brand-yellow-text">
										{cell.romaji}
									</span>
								</button>
							{:else}
								<div
									class="min-h-[68px] rounded-xl border border-dashed border-border-default/60 bg-bg-subtle/35"
									aria-hidden="true"
								></div>
							{/if}
						{/each}
					</div>
				{/each}
			</div>
		</div>

		<!-- Right: Sticky Kana Pronunciation, Example Word & Interactive 5-Gate Stroke Writing Pad -->
		<aside
			bind:this={writingPadEl}
			class="space-y-4 rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card lg:sticky lg:top-20"
		>
			<!-- Character Pair & Audio Header -->
			<div class="flex items-center justify-between border-b border-border-default pb-3.5">
				<div class="flex items-center gap-3">
					<div
						class="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-yellow font-jp text-2xl font-extrabold text-text-on-yellow"
					>
						{activePracticeGlyph}
					</div>
					<div>
						<div class="flex items-center gap-2">
							<span class="text-base font-extrabold text-text-primary uppercase">
								{selectedEntry.romaji}
							</span>
							<span class="rounded-full bg-bg-subtle px-2 py-0.5 text-[11px] font-semibold text-text-secondary">
								{selectedEntry.rowLabelVi}
							</span>
						</div>
						<p class="mt-0.5 font-jp text-xs text-text-secondary">
							Hiragana: <strong class="text-text-primary">{selectedEntry.hiragana}</strong> · Katakana:
							<strong class="text-text-primary">{selectedEntry.katakana}</strong>
						</p>
					</div>
				</div>

				<button
					type="button"
					onclick={() => speakJapaneseText(activePracticeGlyph)}
					class="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-border-strong bg-bg-subtle text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft"
					aria-label="Phát âm chữ {activePracticeGlyph}"
					title="Phát âm TTS ja-JP"
				>
					<Volume2 class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} />
				</button>
			</div>

			<!-- Example Vocabulary Card -->
			<div class="flex items-center justify-between rounded-xl border border-border-default bg-bg-subtle p-3">
				<div>
					<span class="text-[10px] font-bold text-text-muted uppercase">Từ vựng ví dụ</span>
					<p class="mt-0.5 font-jp text-base font-bold text-text-primary">
						{selectedEntry.exampleJp}
						<span class="ml-1 text-xs font-medium text-text-secondary">
							({selectedEntry.exampleReading})
						</span>
					</p>
					<p class="text-xs font-semibold text-brand-yellow-text">
						{selectedEntry.exampleMeaningVi}
					</p>
				</div>
				<button
					type="button"
					onclick={() => speakJapaneseText(selectedEntry.exampleReading)}
					class="flex cursor-pointer items-center gap-1 rounded-xl bg-bg-surface px-2.5 py-1.5 text-xs font-bold text-text-primary shadow-2xs transition-colors hover:bg-bg-yellow-soft"
				>
					<Volume2 class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
					Nghe từ
				</button>
			</div>

			<!-- Practice Script Switcher (Practice Hiragana vs Katakana of Selected Sound) -->
			<div class="flex items-center justify-between gap-2">
				<div class="inline-flex rounded-xl border border-border-default bg-bg-subtle p-0.5">
					<button
						type="button"
						onclick={() => {
							practiceScript = 'hiragana';
							resetPracticePad();
						}}
						class="cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold {practiceScript ===
						'hiragana'
							? 'bg-brand-yellow text-text-on-yellow'
							: 'text-text-secondary'}"
					>
						Viết {selectedEntry.hiragana}
					</button>
					<button
						type="button"
						onclick={() => {
							practiceScript = 'katakana';
							resetPracticePad();
						}}
						class="cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold {practiceScript ===
						'katakana'
							? 'bg-brand-yellow text-text-on-yellow'
							: 'text-text-secondary'}"
					>
						Viết {selectedEntry.katakana}
					</button>
				</div>

				<button
					type="button"
					onclick={() => (ghostGuideOn = !ghostGuideOn)}
					class="flex cursor-pointer items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-semibold {ghostGuideOn
						? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
						: 'border-border-default bg-bg-subtle text-text-secondary'}"
				>
					<Eye class="h-3.5 w-3.5" strokeWidth={1.8} />
					{ghostGuideOn ? 'Bóng mẫu: Bật' : 'Chép mù: 0%'}
				</button>
			</div>

			<!-- Interactive Genkouyoushi Kana Stroke Pad -->
			<div class="flex flex-col items-center">
				<div
					class="relative aspect-square w-full max-w-[264px] select-none overflow-hidden rounded-2xl border-2 border-brand-yellow bg-bg-canvas shadow-focus-yellow"
				>
					<svg viewBox="0 0 109 109" class="pointer-events-none absolute inset-0 h-full w-full">
						<line
							x1="54.5"
							y1="0"
							x2="54.5"
							y2="109"
							stroke="#EDE6D6"
							stroke-width="0.9"
							stroke-dasharray="3 3"
						/>
						<line
							x1="0"
							y1="54.5"
							x2="109"
							y2="54.5"
							stroke="#EDE6D6"
							stroke-width="0.9"
							stroke-dasharray="3 3"
						/>

						{#if ghostGuideOn}
							<g style="opacity: 0.42">
								{#each activeVgData.strokes as st (st.index)}
									<path
										d={st.svgPath}
										fill="none"
										stroke="#78716C"
										stroke-width="4.4"
										stroke-linecap="round"
										stroke-linejoin="round"
									/>
								{/each}
							</g>
						{/if}

						{#if flashRescueStroke && expectedStroke}
							<path
								d={expectedStroke.svgPath}
								fill="none"
								stroke="#F5B800"
								stroke-width="5.2"
								stroke-linecap="round"
								stroke-linejoin="round"
								class="animate-pulse"
							/>
						{/if}

						{#if (ghostGuideOn || flashRescueStroke) && expectedStroke}
							{@const startPt = expectedStroke.points32[0] ?? { x: 54.5, y: 54.5 }}
							<path
								d={expectedStroke.svgPath}
								fill="none"
								stroke="#B47B00"
								stroke-width="1.7"
								stroke-dasharray="3.2 2.6"
								marker-end="url(#duro-kana-arrow)"
							/>
							<!-- WCAG AAA Yellow Dot #F5B800 + Dark Number #1C1917 -->
							<circle
								cx={startPt.x}
								cy={startPt.y}
								r="5.6"
								fill="#F5B800"
								stroke="#FFFFFF"
								stroke-width="0.8"
							/>
							<text
								x={startPt.x}
								y={startPt.y + 2.1}
								text-anchor="middle"
								font-size="6"
								font-weight="800"
								fill="#1C1917"
							>
								{expectedStroke.index + 1}
							</text>
						{/if}

						{#each userStrokePaths as d, pIdx (pIdx)}
							<path
								{d}
								fill="none"
								stroke="#1C1917"
								stroke-width="4.6"
								stroke-linecap="round"
								stroke-linejoin="round"
							/>
						{/each}
					</svg>

					<canvas
						use:kanjiPointerCanvas={{
							mode: 'graded',
							expectedStroke,
							remainingStrokes,
							profile: 'lenient',
							disabled: isPadCompleted,
							onStrokeGraded: handleKanaStrokeGraded
						}}
						class="absolute inset-0 h-full w-full cursor-crosshair bg-transparent touch-none select-none"
						aria-label="Khung tập viết nét Kana {activePracticeGlyph}"
					></canvas>
				</div>

				<div class="mt-3 flex w-full max-w-[264px] items-center justify-between text-xs text-text-secondary">
					<span class="flex items-center gap-1 font-semibold text-text-primary">
						<PenTool class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
						Nét {Math.min(currentStrokeIdx + 1, activeVgData.strokes.length)} / {activeVgData.strokes.length}
					</span>
					{#if avgPadAccuracy > 0}
						<span class="font-bold text-brand-yellow-text">Độ chuẩn: {avgPadAccuracy}%</span>
					{/if}
				</div>

				<div class="mt-2.5 flex w-full max-w-[264px] items-center gap-2">
					<button
						type="button"
						onclick={undoPadStroke}
						disabled={currentStrokeIdx === 0 || isPadCompleted}
						class="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-xl border border-border-default bg-bg-subtle py-2 text-xs font-semibold text-text-primary hover:border-border-strong disabled:cursor-not-allowed disabled:opacity-45"
					>
						<Undo2 class="h-3.5 w-3.5" strokeWidth={1.8} />
						Hoàn tác
					</button>
					{#if !ghostGuideOn && !isPadCompleted}
						<button
							type="button"
							onclick={triggerRescueFlash}
							class="flex cursor-pointer items-center justify-center gap-1 rounded-xl bg-bg-yellow-soft px-2.5 py-2 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow"
							title="Nháy gợi ý nét đang viết trong 1.1 giây"
						>
							<Lightbulb class="h-3.5 w-3.5" strokeWidth={1.8} />
							Gợi ý
						</button>
					{/if}
					<button
						type="button"
						onclick={resetPracticePad}
						class="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-xl bg-brand-yellow py-2 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
					>
						{#if isPadCompleted}
							<RotateCcw class="h-3.5 w-3.5" strokeWidth={1.8} />
							Viết lại
						{:else}
							<Eraser class="h-3.5 w-3.5" strokeWidth={1.8} />
							Xóa ô
						{/if}
					</button>
				</div>

				{#if padFeedback}
					<div
						role="status"
						class="mt-3 flex w-full items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold {padFeedback.kind ===
						'ok'
							? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
							: 'border-error-fg/30 bg-error-bg text-error-fg'}"
					>
						{#if padFeedback.kind === 'ok'}
							<CheckCircle2 class="h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} />
						{:else}
							<Sparkles class="h-4 w-4 shrink-0" strokeWidth={1.8} />
						{/if}
						<span>{padFeedback.text}</span>
					</div>
				{/if}
			</div>
		</aside>
	</div>
</div>
