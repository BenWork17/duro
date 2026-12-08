<script lang="ts">
	import {
		ArrowUpRight,
		BookOpen,
		Cpu,
		PenTool,
		Pin,
		PinOff,
		Scale,
		Send,
		Sparkles,
		Square,
		Volume2,
		X,
		Zap
	} from '@lucide/svelte';
	import { beforeNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { cancelJapaneseSpeech } from '$japanese/tts';
	import { SMART_PROMPT_CHIPS_BY_TYPE, type TutorTargetType } from '$lib/ai/scenarios';
	import { aiDrawer } from '$runes/ai-drawer.svelte';
	import type { JlptLevel } from '$types/contracts';
	import RegisterDiffCard from './RegisterDiffCard.svelte';
	import StreamingRubyText from './StreamingRubyText.svelte';

	let customQuestion = $state('');

	beforeNavigate(() => {
		cancelJapaneseSpeech();
		if (aiDrawer.isOpen && !aiDrawer.isPinned) {
			aiDrawer.close();
		} else {
			aiDrawer.stopStreaming();
		}
	});

	$effect(() => {
		return () => {
			cancelJapaneseSpeech();
			aiDrawer.stopStreaming();
		};
	});

	const JLPT_LEVELS: JlptLevel[] = ['N5', 'N4', 'N3', 'N2', 'N1'];

	const resolvedTargetType = $derived.by<TutorTargetType>(() => {
		const raw = aiDrawer.activeRequest?.targetType ?? 'vocab';
		if (
			raw === 'vocab' ||
			raw === 'kanji' ||
			raw === 'grammar' ||
			raw === 'sentence' ||
			raw === 'jlpt_question'
		) {
			return raw;
		}
		return 'vocab';
	});

	const targetTypeLabelVi = $derived.by<string>(() => {
		if (aiDrawer.activeRequest?.mode === 'register_check') {
			return 'Chấm văn phong 3 lớp';
		}
		switch (resolvedTargetType) {
			case 'vocab':
				return 'Gia sư Từ vựng';
			case 'kanji':
				return 'Triết tự Hán tự';
			case 'grammar':
				return 'Ma trận Ngữ pháp';
			case 'sentence':
				return 'Mổ xẻ câu dài SOV';
			case 'jlpt_question':
				return 'Giải bẫy đề JLPT';
		}
	});

	const promptChips = $derived(SMART_PROMPT_CHIPS_BY_TYPE[resolvedTargetType]);

	const extractedKanjiParam = $derived.by<string>(() => {
		const txt = aiDrawer.activeRequest?.targetText ?? '';
		const chars: string[] = [];
		for (const ch of Array.from(txt)) {
			const code = ch.codePointAt(0) ?? 0;
			if (
				((code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3400 && code <= 0x4dbf)) &&
				!chars.includes(ch)
			) {
				chars.push(ch);
			}
			if (chars.length >= 6) break;
		}
		return chars.join(',');
	});

	const backendBadge = $derived.by(() => {
		if (aiDrawer.cacheHit) {
			return {
				label: 'Cached',
				classes: 'bg-bg-yellow-soft text-text-on-yellow border-brand-yellow'
			};
		}
		if (aiDrawer.backendMode === 'gemini_developer_api') {
			return {
				label: 'Gemini Live',
				classes: 'bg-bg-yellow-soft text-text-on-yellow border-brand-yellow'
			};
		}
		if (aiDrawer.backendMode === 'vertex_ai_express') {
			return {
				label: 'Vertex Express',
				classes: 'bg-bg-yellow-soft text-text-on-yellow border-brand-yellow'
			};
		}
		return {
			label: 'Chế độ Gia sư Cục bộ',
			classes: 'bg-bg-yellow-tint text-text-on-yellow border-border-strong'
		};
	});

	function handleWindowKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && aiDrawer.isOpen && !aiDrawer.isPinned) {
			aiDrawer.close();
		}
	}

	function handleAskSubmit(e: SubmitEvent) {
		e.preventDefault();
		const q = customQuestion.trim();
		if (!q) return;
		customQuestion = '';
		aiDrawer.askFollowUp(q);
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if aiDrawer.isOpen}
	{#if !aiDrawer.isPinned}
		<button
			type="button"
			onclick={aiDrawer.close}
			aria-label="Đóng ngăn kéo Duro AI Sensei"
			class="fixed inset-0 z-40 bg-text-primary/20 backdrop-blur-[1px] transition-opacity md:bg-text-primary/10"
		></button>
	{/if}

	<aside
		aria-label="Ngăn kéo Gia sư ngữ cảnh Duro AI Sensei"
		class="fixed inset-x-0 bottom-0 z-50 flex h-[82vh] flex-col rounded-t-3xl border-t border-border-default bg-bg-canvas shadow-2xl md:inset-y-0 md:right-0 md:left-auto md:h-full md:w-[400px] md:rounded-none md:border-t-0 md:border-l"
	>
		<!-- Mobile Bottom-Sheet Drag Handle Indicator -->
		<div class="flex justify-center pt-2 pb-0.5 md:hidden">
			<span class="h-1.5 w-11 rounded-full bg-border-strong"></span>
		</div>

		<!-- HEADER -->
		<header class="border-b border-border-default bg-bg-surface px-4 py-3">
			<div class="flex items-center justify-between gap-2">
				<div class="flex min-w-0 items-center gap-2">
					<span
						class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-yellow text-text-on-yellow shadow-xs"
					>
						<Sparkles class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
					</span>
					<div class="min-w-0">
						<div class="flex flex-wrap items-center gap-1.5">
							<h2 class="truncate text-sm font-bold text-text-primary">Duro AI Sensei</h2>
							<span
								class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold {backendBadge.classes}"
							>
								{#if aiDrawer.cacheHit}
									<Zap class="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
								{:else}
									<Cpu class="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
								{/if}
								{backendBadge.label}
							</span>
						</div>
						<p class="truncate text-xs text-text-secondary">{targetTypeLabelVi}</p>
					</div>
				</div>

				<div class="flex shrink-0 items-center gap-1">
					<a
						href={resolve('/ai-sensei')}
						onclick={() => {
							if (!aiDrawer.isPinned) aiDrawer.close();
						}}
						class="inline-flex h-8 items-center gap-1 rounded-lg border border-border-default bg-bg-subtle px-2 text-xs font-semibold text-text-primary transition-colors hover:bg-bg-yellow-tint"
						title="Mở Phòng Kaiwa & Nhập vai toàn màn hình"
					>
						<span>Studio</span>
						<ArrowUpRight class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					</a>

					<button
						type="button"
						onclick={aiDrawer.togglePin}
						class="hidden h-8 w-8 items-center justify-center rounded-lg border border-border-default transition-colors md:inline-flex {aiDrawer.isPinned
							? 'bg-brand-yellow text-text-on-yellow'
							: 'bg-bg-surface text-text-secondary hover:bg-bg-subtle hover:text-text-primary'}"
						aria-label={aiDrawer.isPinned ? 'Bỏ ghim ngăn kéo AI' : 'Ghim ngăn kéo AI bên phải'}
						title={aiDrawer.isPinned ? 'Đang ghim cố định' : 'Ghim cố định bên phải'}
					>
						{#if aiDrawer.isPinned}
							<PinOff class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						{:else}
							<Pin class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						{/if}
					</button>

					<button
						type="button"
						onclick={aiDrawer.close}
						class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-default bg-bg-surface text-text-secondary transition-colors hover:bg-bg-subtle hover:text-text-primary"
						aria-label="Đóng Duro AI Sensei"
					>
						<X class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
					</button>
				</div>
			</div>

			<!-- Secondary Controls: User JLPT Guardrail + TTS 0.75x/1.0x -->
			<div class="mt-2.5 flex items-center justify-between gap-2 text-xs">
				<div class="flex items-center gap-1">
					<span class="font-medium text-text-secondary">Trình độ:</span>
					<div class="inline-flex rounded-lg bg-bg-subtle p-0.5">
						{#each JLPT_LEVELS as lvl (lvl)}
							<button
								type="button"
								onclick={() => aiDrawer.setJlptLevel(lvl)}
								class="rounded-md px-2 py-0.5 text-xs font-semibold transition-colors {aiDrawer.userJlptLevel ===
								lvl
									? 'bg-brand-yellow text-text-on-yellow'
									: 'text-text-secondary hover:text-text-primary'}"
							>
								{lvl}
							</button>
						{/each}
					</div>
				</div>

				<div class="flex items-center gap-1">
					<div
						class="inline-flex rounded-lg border border-border-default bg-bg-subtle p-0.5"
						role="group"
						aria-label="Tốc độ giọng đọc tiếng Nhật"
					>
						<button
							type="button"
							onclick={() => aiDrawer.setTtsRate(0.75)}
							class="rounded-md px-1.5 py-0.5 text-[11px] font-semibold transition-colors {aiDrawer.ttsRate ===
							0.75
								? 'bg-brand-yellow text-text-on-yellow'
								: 'text-text-secondary hover:text-text-primary'}"
						>
							0.75x
						</button>
						<button
							type="button"
							onclick={() => aiDrawer.setTtsRate(1.0)}
							class="rounded-md px-1.5 py-0.5 text-[11px] font-semibold transition-colors {aiDrawer.ttsRate ===
							1.0
								? 'bg-brand-yellow text-text-on-yellow'
								: 'text-text-secondary hover:text-text-primary'}"
						>
							1.0x
						</button>
					</div>

					<button
						type="button"
						onclick={() => aiDrawer.speakActiveTargetJapanese()}
						class="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-border-default bg-bg-surface text-text-primary transition-colors hover:bg-bg-yellow-tint"
						aria-label="Nghe đọc tiếng Nhật mục tiêu"
						title="Đọc câu/từ tiếng Nhật mục tiêu (ja-JP)"
					>
						<Volume2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					</button>
				</div>
			</div>
		</header>

		<!-- SCROLLABLE BODY -->
		<div class="flex-1 space-y-4 overflow-y-auto px-4 py-3.5">
			<!-- Target Context Banner -->
			{#if aiDrawer.activeRequest}
				<div class="rounded-2xl border border-border-default bg-bg-surface p-3.5 shadow-card">
					<div class="flex items-start justify-between gap-2">
						<div class="min-w-0 flex-1">
							<span class="inline-flex items-center gap-1 text-[11px] font-bold tracking-wide text-text-secondary uppercase">
								<BookOpen class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								Ngữ cảnh đang phân tích
							</span>
							<p class="mt-1 break-words font-jp text-lg font-bold text-text-primary">
								{aiDrawer.activeRequest.targetText}
							</p>
						</div>

						<button
							type="button"
							onclick={() => aiDrawer.speakActiveTargetJapanese()}
							class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-border-default bg-bg-subtle text-text-primary transition-colors hover:bg-bg-yellow-tint"
							aria-label="Nghe phát âm mục đang tra"
						>
							<Volume2 class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						</button>
					</div>

					<div class="mt-2.5 flex flex-wrap items-center gap-2">
						{#if resolvedTargetType === 'kanji' || extractedKanjiParam}
							<a
								href={resolve(
									`/kanji-studio?kanji=${encodeURIComponent(extractedKanjiParam || aiDrawer.activeRequest.targetText)}`
								)}
								onclick={() => {
									if (!aiDrawer.isPinned) aiDrawer.close();
								}}
								class="inline-flex items-center gap-1.5 rounded-xl bg-bg-yellow-soft px-3 py-1.5 text-xs font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow"
							>
								<PenTool class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								<span>Mở Vở Tập Chép chữ này</span>
							</a>
						{/if}

						{#if aiDrawer.activeRequest.mode !== 'register_check'}
							<button
								type="button"
								onclick={() =>
									aiDrawer.openRegisterCheck(aiDrawer.activeRequest?.targetText ?? '')}
								class="inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-subtle px-3 py-1.5 text-xs font-semibold text-text-primary transition-colors hover:bg-bg-yellow-tint"
							>
								<Scale class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								<span>Chấm 3 thanh ghi Keigo</span>
							</button>
						{:else}
							<button
								type="button"
								onclick={() =>
									aiDrawer.openExplain({
										mode: 'micro_tutor',
										targetType: 'sentence',
										targetText: aiDrawer.activeRequest?.targetText ?? ''
									})}
								class="inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-subtle px-3 py-1.5 text-xs font-semibold text-text-primary transition-colors hover:bg-bg-yellow-tint"
							>
								<Sparkles class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								<span>Mổ xẻ cấu trúc SOV</span>
							</button>
						{/if}
					</div>
				</div>
			{/if}

			<!-- 5 Contextual Smart Prompt Chips (Auto-switches by targetType) -->
			<div class="space-y-1.5">
				<p class="text-xs font-bold tracking-wide text-text-secondary uppercase">
					Gợi ý hỏi nhanh 1 chạm
				</p>
				<div class="flex flex-wrap gap-1.5">
					{#each promptChips as chip (chip.id)}
						{@const isActiveChip = aiDrawer.activeRequest?.promptChipId === chip.id}
						<button
							type="button"
							onclick={() => aiDrawer.selectPromptChip(chip.id, chip.questionVi)}
							class="rounded-xl border px-3 py-1.5 text-left text-xs font-semibold transition-all {isActiveChip
								? 'border-brand-yellow bg-brand-yellow text-text-on-yellow shadow-xs'
								: 'border-border-default bg-bg-surface text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-tint'}"
						>
							{chip.labelVi}
						</button>
					{/each}
				</div>
			</div>

			<!-- Error Alert -->
			{#if aiDrawer.errorMessageVi}
				<div
					role="alert"
					class="rounded-2xl border border-error-fg/25 bg-error-bg p-3.5 text-sm font-medium text-error-fg"
				>
					{aiDrawer.errorMessageVi}
				</div>
			{/if}

			<!-- 3-Layer Register Diff Card (when in register_check mode or when variants returned) -->
			{#if (aiDrawer.activeRequest?.mode === 'register_check' || aiDrawer.registerVariants.length > 0) && (aiDrawer.grammarFix || aiDrawer.registerVariants.length > 0 || aiDrawer.naturalnessScore !== null)}
				<RegisterDiffCard
					originalText={aiDrawer.activeRequest?.targetText ?? ''}
					grammarFix={aiDrawer.grammarFix}
					naturalnessScore={aiDrawer.naturalnessScore}
					registerVariants={aiDrawer.registerVariants}
					ttsRate={aiDrawer.ttsRate}
					onSpeak={(txt, rate) => aiDrawer.speakJapanese(txt, rate)}
				/>
			{/if}

			<!-- Streamed AI Explanation Bubble -->
			{#if aiDrawer.isStreaming && !aiDrawer.streamedText}
				<div
					class="space-y-2.5 rounded-2xl border border-border-default bg-bg-surface p-4 shadow-card"
					aria-busy="true"
					aria-label="Đang phân tích câu trả lời"
				>
					<div class="h-4 w-2/3 animate-pulse rounded-lg bg-bg-subtle"></div>
					<div class="h-4 w-full animate-pulse rounded-lg bg-bg-subtle"></div>
					<div class="h-4 w-5/6 animate-pulse rounded-lg bg-bg-subtle"></div>
				</div>
			{:else if aiDrawer.streamedText}
				<article class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-card">
					<div class="mb-2 flex items-center justify-between gap-2">
						<span class="text-xs font-bold text-text-secondary">Lời giải thích từ Duro Sensei</span>
						{#if aiDrawer.isStreaming}
							<button
								type="button"
								onclick={aiDrawer.stopStreaming}
								aria-label="Dừng phản hồi AI"
								class="inline-flex items-center gap-1 rounded-lg bg-bg-subtle px-2 py-0.5 text-xs font-semibold text-text-primary hover:bg-bg-yellow-tint"
							>
								<Square class="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
								<span>Dừng</span>
							</button>
						{/if}
					</div>

					<div class="text-sm text-text-primary sm:text-[15px]">
						<StreamingRubyText
							text={aiDrawer.streamedText}
							isStreaming={aiDrawer.isStreaming}
						/>
						{#if aiDrawer.isStreaming}
							<span
								class="ml-1 inline-block h-3.5 w-1.5 animate-pulse rounded-sm bg-brand-yellow align-middle"
							></span>
						{/if}
					</div>

					{#if aiDrawer.translationVi}
						<p class="mt-3 rounded-xl bg-bg-subtle px-3 py-2 text-xs leading-relaxed text-text-secondary">
							<strong class="font-semibold text-text-primary">Nghĩa tham khảo:</strong>
							{aiDrawer.translationVi}
						</p>
					{/if}
				</article>
			{/if}

			<!-- Follow-up Chips -->
			{#if aiDrawer.followUpChips.length > 0 && !aiDrawer.isStreaming}
				<div class="space-y-1.5">
					<p class="text-xs font-semibold text-text-secondary">Đào sâu tiếp theo:</p>
					<div class="flex flex-col gap-1.5">
						{#each aiDrawer.followUpChips as fChip, i (i)}
							<button
								type="button"
								onclick={() => aiDrawer.askFollowUp(fChip)}
								class="inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-surface px-3 py-2 text-left text-xs font-medium text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-tint"
							>
								<Sparkles class="h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
								<span>{fChip}</span>
							</button>
						{/each}
					</div>
				</div>
			{/if}
		</div>

		<!-- FOOTER: CUSTOM QUESTION FORM -->
		<form
			onsubmit={handleAskSubmit}
			class="border-t border-border-default bg-bg-surface p-3"
		>
			<div class="flex items-center gap-2">
				<label for="duro-ai-drawer-input" class="sr-only">
					Hỏi thêm Duro AI Sensei bằng tiếng Việt hoặc tiếng Nhật
				</label>
				<input
					id="duro-ai-drawer-input"
					type="text"
					maxlength="500"
					bind:value={customQuestion}
					placeholder="Hỏi thêm về sắc thái, trợ từ, cách chia thể..."
					class="min-w-0 flex-1 rounded-xl border border-border-strong bg-bg-canvas px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:border-brand-yellow focus:outline-none"
				/>
				<button
					type="submit"
					disabled={!customQuestion.trim() || aiDrawer.isStreaming}
					class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-yellow font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow-hover disabled:cursor-not-allowed disabled:opacity-50"
					aria-label="Gửi câu hỏi tới Duro AI Sensei"
				>
					<Send class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				</button>
			</div>
		</form>
	</aside>
{/if}
