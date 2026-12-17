<script lang="ts">
	import { browser } from '$app/environment';
	import { Check, CheckCircle2, Copy, Scale, Sparkles, TriangleAlert, Volume2 } from '@lucide/svelte';
	import { stripRubyToPlain } from '$japanese/ruby-parser';
	import { cancelJapaneseSpeech, speakJapaneseText } from '$japanese/tts';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import type { AIGrammarFix, AIRegisterVariant } from '$types/contracts';
	import StreamingRubyText from './StreamingRubyText.svelte';

	interface Props {
		originalText: string;
		grammarFix?: AIGrammarFix | null;
		naturalnessScore?: number | null;
		registerVariants?: AIRegisterVariant[];
		ttsRate?: 0.75 | 1.0;
		onSpeak?: (rubyText: string, rate?: number) => void;
	}

	let {
		originalText,
		grammarFix = null,
		naturalnessScore = null,
		registerVariants = [],
		ttsRate = 1.0,
		onSpeak
	}: Props = $props();

	let copyTimer: ReturnType<typeof setTimeout> | null = null;

	$effect(() => {
		return () => {
			if (copyTimer !== null) {
				clearTimeout(copyTimer);
				copyTimer = null;
			}
			if (!onSpeak) {
				cancelJapaneseSpeech();
			}
		};
	});

	type RegisterKey = 'tameguchi' | 'teineigo' | 'keigo';

	let selectedTab = $state<RegisterKey>('keigo');
	let copiedRegister = $state<string | null>(null);

	const REGISTER_TABS: Array<{ key: RegisterKey; shortLabel: string; subLabelJp: string }> = [
		{ key: 'tameguchi', shortLabel: 'Tameguchi', subLabelJp: 'タメ口 · Bạn bè' },
		{ key: 'teineigo', shortLabel: 'Teineigo', subLabelJp: '丁寧語 · Lịch sự' },
		{ key: 'keigo', shortLabel: 'Business Keigo', subLabelJp: '敬語 · Công sở' }
	];

	interface InlineDiffParts {
		prefix: string;
		removed: string;
		added: string;
		suffix: string;
	}

	const inlineDiff = $derived.by<InlineDiffParts | null>(() => {
		if (!grammarFix?.correctedRubyText) return null;
		const src = stripRubyToPlain(originalText).trim();
		const dst = stripRubyToPlain(grammarFix.correctedRubyText).trim();
		if (!src || !dst || src === dst) return null;

		let preLen = 0;
		const minLen = Math.min(src.length, dst.length);
		while (preLen < minLen && src[preLen] === dst[preLen]) {
			preLen++;
		}

		let sufLen = 0;
		while (
			sufLen < src.length - preLen &&
			sufLen < dst.length - preLen &&
			src[src.length - 1 - sufLen] === dst[dst.length - 1 - sufLen]
		) {
			sufLen++;
		}

		return {
			prefix: src.slice(0, preLen),
			removed: src.slice(preLen, src.length - sufLen),
			added: dst.slice(preLen, dst.length - sufLen),
			suffix: src.slice(src.length - sufLen)
		};
	});

	const scoreValue = $derived(
		typeof naturalnessScore === 'number'
			? Math.min(100, Math.max(0, Math.round(naturalnessScore)))
			: null
	);

	const scoreVerdict = $derived.by(() => {
		if (scoreValue === null) return null;
		if (scoreValue >= 88) {
			return {
				labelVi: 'Tự nhiên chuẩn người Nhật bản xứ',
				pillClass: 'bg-brand-yellow text-text-on-yellow border-brand-yellow-hover',
				barClass: 'bg-brand-yellow'
			};
		}
		if (scoreValue >= 70) {
			return {
				labelVi: 'Đúng ngữ pháp · Có thể trau chuốt mượt hơn',
				pillClass: 'bg-bg-yellow-soft text-text-on-yellow border-brand-yellow',
				barClass: 'bg-brand-yellow-hover'
			};
		}
		return {
			labelVi: 'Hơi cứng · Dấu vết dịch từng từ (Translationese)',
			pillClass: 'bg-bg-subtle text-brand-yellow-text border-border-strong',
			barClass: 'bg-brand-yellow-text'
		};
	});

	const activeVariant = $derived.by<AIRegisterVariant | null>(() => {
		if (!registerVariants || registerVariants.length === 0) return null;
		const matched = registerVariants.find((v) =>
			v.register.toLowerCase().includes(selectedTab)
		);
		return matched ?? registerVariants[0] ?? null;
	});

	function speakText(rubyText: string) {
		if (onSpeak) {
			onSpeak(rubyText, ttsRate);
			return;
		}
		speakJapaneseText(rubyText, {
			rate: ttsRate,
			voiceURI: uiPrefs.ttsVoiceURI
		});
	}

	async function copyVariant(rubyText: string, regKey: string) {
		if (!browser || !navigator.clipboard) return;
		const plain = stripRubyToPlain(rubyText).trim();
		try {
			await navigator.clipboard.writeText(plain);
			copiedRegister = regKey;
			if (copyTimer !== null) {
				clearTimeout(copyTimer);
			}
			copyTimer = setTimeout(() => {
				copyTimer = null;
				if (copiedRegister === regKey) copiedRegister = null;
			}, 1800);
		} catch {
			// Ignore clipboard permission denial in restricted iframe contexts
		}
	}
</script>

<section
	class="space-y-4 rounded-2xl border border-border-default bg-bg-surface p-4 shadow-card"
	aria-label="Thẻ Chấm & Chuẩn hóa Văn phong 3 Thanh ghi"
>
	<!-- TẦNG 1: VISUAL DIFF SỬA LỖI NGỮ PHÁP & TRỢ TỪ -->
	<div class="space-y-2.5">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<span class="inline-flex items-center gap-1.5 text-xs font-bold tracking-wide text-text-secondary uppercase">
				<Scale class="h-3.5 w-3.5 text-text-primary" strokeWidth={1.8} aria-hidden="true" />
				Tầng 1 · Ngữ pháp & Trợ từ
			</span>

			{#if grammarFix?.hasError}
				<span
					class="inline-flex items-center gap-1 rounded-full bg-error-bg px-2.5 py-0.5 text-xs font-semibold text-error-fg"
				>
					<TriangleAlert class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					Cần chỉnh lỗi ngữ pháp
				</span>
			{:else}
				<span
					class="inline-flex items-center gap-1 rounded-full border border-brand-yellow bg-bg-yellow-soft px-2.5 py-0.5 text-xs font-semibold text-text-on-yellow"
				>
					<CheckCircle2 class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					Ngữ pháp cơ bản hợp lệ
				</span>
			{/if}
		</div>

		{#if inlineDiff}
			<div class="rounded-xl border border-border-default bg-bg-canvas p-3 font-jp text-base leading-relaxed text-text-primary">
				<span>{inlineDiff.prefix}</span>{#if inlineDiff.removed}<del
						class="mx-0.5 rounded bg-error-bg px-1.5 py-0.5 font-medium text-error-fg line-through"
						>{inlineDiff.removed}</del
					>{/if}{#if inlineDiff.added}<ins
						class="mx-0.5 rounded border border-brand-yellow/60 bg-bg-yellow-soft px-1.5 py-0.5 font-semibold text-text-on-yellow no-underline"
						>{inlineDiff.added}</ins
					>{/if}<span>{inlineDiff.suffix}</span>
			</div>
		{/if}

		{#if grammarFix?.correctedRubyText}
			<div class="flex items-start justify-between gap-2 rounded-xl bg-bg-subtle px-3 py-2.5">
				<div class="min-w-0 flex-1">
					<p class="mb-0.5 text-xs font-semibold text-text-secondary">Câu chuẩn gợi ý (có Furigana):</p>
					<StreamingRubyText
						text={grammarFix.correctedRubyText}
						class="text-base font-medium text-text-primary"
					/>
				</div>
				<button
					type="button"
					onclick={() => speakText(grammarFix?.correctedRubyText ?? originalText)}
					class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border-default bg-bg-surface text-text-primary transition-colors hover:bg-bg-yellow-tint"
					aria-label="Nghe đọc câu đã sửa chuẩn"
					title="Nghe câu chuẩn"
				>
					<Volume2 class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				</button>
			</div>
		{/if}

		{#if grammarFix?.shortReasonVi}
			<p class="text-sm leading-relaxed text-text-secondary">
				{grammarFix.shortReasonVi}
			</p>
		{/if}
	</div>

	<!-- TẦNG 2: THANG ĐIỂM ĐỘ TỰ NHIÊN BẢN XỨ 0-100 -->
	{#if scoreValue !== null && scoreVerdict}
		<div class="space-y-2 border-t border-border-default pt-3.5">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<span class="inline-flex items-center gap-1.5 text-xs font-bold tracking-wide text-text-secondary uppercase">
					<Sparkles class="h-3.5 w-3.5 text-text-primary" strokeWidth={1.8} aria-hidden="true" />
					Tầng 2 · Độ tự nhiên bản xứ
				</span>
				<span
					class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold {scoreVerdict.pillClass}"
				>
					<span>{scoreValue}/100</span>
					<span>·</span>
					<span>{scoreVerdict.labelVi}</span>
				</span>
			</div>

			<div
				class="h-2.5 w-full overflow-hidden rounded-full bg-bg-subtle"
				role="progressbar"
				aria-label="Điểm độ tự nhiên tiếng Nhật"
				aria-valuenow={scoreValue}
				aria-valuemin={0}
				aria-valuemax={100}
			>
				<div
					class="h-full rounded-full transition-all duration-300 {scoreVerdict.barClass}"
					style="width: {scoreValue}%;"
				></div>
			</div>
		</div>
	{/if}

	<!-- TẦNG 3: BỘ CHUYỂN ĐỔI 3 THANH GHI (TAMEGUCHI / TEINEIGO / BUSINESS KEIGO) -->
	{#if registerVariants.length > 0}
		<div class="space-y-3 border-t border-border-default pt-3.5">
			<div class="flex items-center justify-between">
				<span class="text-xs font-bold tracking-wide text-text-secondary uppercase">
					Tầng 3 · Chuyển đổi 3 Thanh ghi Văn phong
				</span>
			</div>

			<div
				role="tablist"
				aria-label="Chọn thanh ghi văn phong tiếng Nhật"
				class="grid grid-cols-3 gap-1.5 rounded-xl bg-bg-subtle p-1"
			>
				{#each REGISTER_TABS as tab (tab.key)}
					{@const isSelected = selectedTab === tab.key}
					<button
						type="button"
						role="tab"
						aria-selected={isSelected}
						onclick={() => (selectedTab = tab.key)}
						class="flex flex-col items-center justify-center rounded-lg px-2 py-1.5 text-center transition-all {isSelected
							? 'bg-brand-yellow font-bold text-text-on-yellow shadow-xs'
							: 'text-text-secondary hover:bg-bg-surface hover:text-text-primary'}"
					>
						<span class="text-xs leading-tight font-semibold">{tab.shortLabel}</span>
						<span
							class="text-[11px] leading-tight {isSelected
								? 'text-text-on-yellow'
								: 'text-text-secondary'}"
						>
							{tab.subLabelJp}
						</span>
					</button>
				{/each}
			</div>

			{#if activeVariant}
				<div class="rounded-xl border border-border-default bg-bg-canvas p-3.5">
					<div class="mb-2 flex items-center justify-between gap-2">
						<span
							class="inline-flex items-center rounded-md bg-bg-yellow-tint px-2 py-0.5 text-xs font-semibold text-text-on-yellow"
						>
							{activeVariant.labelVi}
						</span>

						<div class="flex items-center gap-1.5">
							<button
								type="button"
								onclick={() => speakText(activeVariant.japaneseRubyText)}
								class="inline-flex items-center gap-1 rounded-lg border border-border-default bg-bg-surface px-2.5 py-1 text-xs font-medium text-text-primary transition-colors hover:bg-bg-yellow-tint"
								aria-label="Nghe phát âm thanh ghi {activeVariant.labelVi}"
							>
								<Volume2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								<span>Nghe</span>
							</button>

							<button
								type="button"
								onclick={() => copyVariant(activeVariant.japaneseRubyText, activeVariant.register)}
								class="inline-flex items-center gap-1 rounded-lg border border-border-default bg-bg-surface px-2.5 py-1 text-xs font-medium text-text-primary transition-colors hover:bg-bg-yellow-tint"
								aria-label={copiedRegister === activeVariant.register
									? `Đã chép câu ${activeVariant.labelVi}`
									: `Sao chép câu ${activeVariant.labelVi}`}
							>
								{#if copiedRegister === activeVariant.register}
									<Check class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
									<span class="text-brand-yellow-text">Đã chép</span>
								{:else}
									<Copy class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
									<span>Sao chép</span>
								{/if}
							</button>
						</div>
					</div>

					<div class="my-1">
						<StreamingRubyText
							text={activeVariant.japaneseRubyText}
							class="text-base font-medium text-text-primary sm:text-lg"
						/>
					</div>

					<p class="mt-2 border-t border-border-default/80 pt-2 text-xs leading-relaxed text-text-secondary">
						{activeVariant.nuanceNoteVi}
					</p>
				</div>
			{/if}
		</div>
	{/if}
</section>
