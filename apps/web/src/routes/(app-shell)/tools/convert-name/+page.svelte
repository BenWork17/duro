<script lang="ts">
	import {
		AlertTriangle,
		Check,
		Copy,
		Eraser,
		Lightbulb,
		PenTool,
		Sparkles,
		UserCheck,
		Volume2
	} from '@lucide/svelte';
	import { resolve } from '$app/paths';
	import { convertVietnameseNameApi, foldVietnamese } from '$api/client';
	import { cancelJapaneseSpeech } from '$japanese/tts';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import type { NameConvertResponse } from '$types/contracts';

	const PRESET_NAMES = [
		'Nguyễn Minh Tuấn',
		'Trần Thị Thanh Thảo',
		'Lê Hoàng Anh',
		'Phạm Quang Hải'
	];

	let fullNameInput = $state('Nguyễn Minh Tuấn');
	let isConverting = $state(false);
	let errorVi = $state<string | null>(null);
	let copiedField = $state<string | null>(null);
	let converted = $state.raw<NameConvertResponse | null>(null);

	let convertAbort: AbortController | null = null;
	let convertSeq = 0;

	const passportAsciiUpper = $derived(
		converted
			? foldVietnamese(converted.originalName || converted.normalizedVi)
					.replace(/\s+/g, ' ')
					.trim()
					.toUpperCase()
			: ''
	);

	async function handleConvert(name = fullNameInput) {
		const trimmed = name.trim();
		errorVi = null;
		if (!trimmed) {
			convertAbort?.abort();
			converted = null;
			isConverting = false;
			return;
		}
		const seq = ++convertSeq;
		convertAbort?.abort();
		const ctrl = new AbortController();
		convertAbort = ctrl;
		isConverting = true;
		try {
			const res = await convertVietnameseNameApi(trimmed, { signal: ctrl.signal });
			if (seq === convertSeq && !ctrl.signal.aborted) {
				converted = res;
			}
		} catch (err) {
			if ((err as Error).name === 'AbortError') return;
			if (seq === convertSeq) {
				errorVi =
					err instanceof Error
						? err.message
						: 'Không thể chuyển đổi họ tên lúc này. Vui lòng kiểm tra kết nối và thử lại.';
			}
		} finally {
			if (seq === convertSeq) {
				isConverting = false;
			}
		}
	}

	// Run initial conversion on mount & clean up on teardown
	$effect(() => {
		void handleConvert('Nguyễn Minh Tuấn');
		return () => {
			convertAbort?.abort();
			cancelJapaneseSpeech();
		};
	});

	async function copyText(key: string, value: string) {
		if (!value) return;
		try {
			await navigator.clipboard?.writeText(value);
			copiedField = key;
			setTimeout(() => {
				if (copiedField === key) copiedField = null;
			}, 1600);
		} catch {
			// Ignore clipboard permission blocks in restricted contexts
		}
	}
</script>

<svelte:head>
	<title>Chuyển Đổi Họ Tên Tiếng Việt Sang Katakana &amp; Hán Tự Chuẩn CV Nhật | Duro</title>
</svelte:head>

<div class="space-y-5">
	<!-- Header & Input Form -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
		<div class="flex items-center gap-3">
			<span
				class="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-yellow text-text-on-yellow"
			>
				<UserCheck class="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
			</span>
			<div>
				<h1 class="text-lg font-extrabold text-text-primary">
					Đổi Họ Tên Tiếng Việt → Katakana, Furigana &amp; Chữ Hán Đẹp
				</h1>
				<p class="text-xs text-text-secondary">
					Chuẩn hóa phiên âm dùng cho Sơ yếu lý lịch Nhật Bản (履歴書), mở tài khoản ngân hàng, thẻ ngoại kiều &amp; đăng ký thi JLPT.
				</p>
			</div>
		</div>

		<form
			onsubmit={(e) => {
				e.preventDefault();
				void handleConvert();
			}}
			class="mt-4 flex flex-col gap-2.5 sm:flex-row"
		>
			<div class="relative flex flex-1 items-center">
				<input
					type="text"
					bind:value={fullNameInput}
					maxlength="120"
					placeholder="Nhập họ và tên tiếng Việt có dấu hoặc không dấu (VD: Nguyễn Minh Tuấn)..."
					aria-label="Họ và tên tiếng Việt"
					class="h-12 w-full rounded-xl border border-border-strong bg-bg-canvas pr-11 pl-4 text-base font-semibold text-text-primary placeholder:font-normal placeholder:text-text-muted focus:border-brand-yellow focus:outline-none"
				/>
				{#if fullNameInput}
					<button
						type="button"
						onclick={() => {
							fullNameInput = '';
							converted = null;
							errorVi = null;
						}}
						aria-label="Xóa họ tên đang nhập"
						title="Xóa họ tên"
						class="absolute right-2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-muted hover:bg-bg-subtle hover:text-text-primary"
					>
						<Eraser class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
					</button>
				{/if}
			</div>
			<button
				type="submit"
				disabled={!fullNameInput.trim() || isConverting}
				class="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-brand-yellow px-6 text-sm font-extrabold text-text-on-yellow transition-colors hover:bg-brand-yellow-hover disabled:cursor-not-allowed disabled:opacity-50"
			>
				<Sparkles class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				{isConverting ? 'Đang chuyển đổi...' : 'Chuyển sang tiếng Nhật'}
			</button>
		</form>

		{#if errorVi}
			<div
				role="alert"
				class="mt-3 flex items-start gap-2 rounded-xl border border-error-fg/30 bg-error-bg px-3.5 py-2.5 text-xs font-semibold text-error-fg"
			>
				<AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
				<span>{errorVi}</span>
			</div>
		{/if}

		<div class="mt-3 flex flex-wrap items-center gap-1.5">
			<span class="text-xs text-text-muted">Thử nhanh:</span>
			{#each PRESET_NAMES as sample (sample)}
				<button
					type="button"
					onclick={() => {
						fullNameInput = sample;
						void handleConvert(sample);
					}}
					class="rounded-full border border-border-default bg-bg-subtle px-3 py-1 text-xs font-semibold text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft"
				>
					{sample}
				</button>
			{/each}
		</div>
	</section>

	{#if converted}
		<!-- Primary Conversion Output Cards -->
		<section class="grid grid-cols-1 gap-4 md:grid-cols-2">
			<!-- Katakana Standard (Nakaguro ・) for Resume / Official Forms -->
			<div
				class="rounded-2xl border border-brand-yellow bg-bg-yellow-tint/65 p-5 shadow-[var(--shadow-card)]"
			>
				<div class="flex items-center justify-between">
					<span class="rounded-full bg-brand-yellow px-2.5 py-0.5 text-[11px] font-extrabold text-text-on-yellow">
						CHUẨN CV NHẬT (フリガナ)
					</span>
					<div class="flex items-center gap-1.5">
						<button
							type="button"
							onclick={() => uiPrefs.speakJapanese(converted?.katakanaSpaced ?? '')}
							class="rounded-lg border border-border-strong bg-bg-surface p-1.5 text-text-primary hover:bg-bg-yellow-soft"
							title="Nghe cách người Nhật đọc tên bạn"
							aria-label="Nghe phát âm Katakana"
						>
							<Volume2 class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						</button>
						<button
							type="button"
							onclick={() => copyText('kata', converted?.katakana ?? '')}
							class="inline-flex items-center gap-1 rounded-lg bg-bg-surface px-2.5 py-1.5 text-xs font-bold text-text-primary hover:bg-brand-yellow"
						>
							{#if copiedField === 'kata'}
								<Check class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
								Đã chép
							{:else}
								<Copy class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								Sao chép
							{/if}
						</button>
					</div>
				</div>

				<p class="mt-3 font-jp text-2xl font-extrabold tracking-wide text-text-on-yellow sm:text-3xl">
					{converted.katakana}
				</p>

				<div class="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-text-primary/10 bg-bg-surface/80 px-3 py-2 text-xs text-text-on-yellow">
					<p class="font-medium">
						Dạng khoảng trắng (Ngân hàng / Form Web):
						<strong class="font-jp">{converted.katakanaSpaced}</strong>
					</p>
					<button
						type="button"
						onclick={() => copyText('kataSpaced', converted?.katakanaSpaced ?? '')}
						class="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border-strong bg-bg-surface px-2 py-1 text-[11px] font-bold text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft"
					>
						{#if copiedField === 'kataSpaced'}
							<Check class="h-3 w-3 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							Đã chép
						{:else}
							<Copy class="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
							Chép dạng cách
						{/if}
					</button>
				</div>
			</div>

			<!-- Hiragana (ふりがな) & Romaji -->
			<div class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
				<div class="flex items-center justify-between">
					<span class="rounded-full border border-border-strong bg-bg-subtle px-2.5 py-0.5 text-[11px] font-extrabold text-text-primary">
						HIRAGANA (ふりがな) &amp; ROMAJI
					</span>
					<button
						type="button"
						onclick={() => copyText('hira', converted?.hiragana ?? '')}
						class="inline-flex items-center gap-1 rounded-lg border border-border-default bg-bg-subtle px-2.5 py-1.5 text-xs font-bold text-text-primary hover:border-brand-yellow"
					>
						{#if copiedField === 'hira'}
							<Check class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							Đã chép
						{:else}
							<Copy class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
							Sao chép
						{/if}
					</button>
				</div>

				<p class="mt-3 font-jp text-2xl font-bold text-text-primary">
					{converted.hiragana}
				</p>

				<div class="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-default bg-bg-canvas px-3 py-2 text-xs text-text-secondary">
					<p>
						Romaji: <strong class="text-text-primary">{converted.romaji}</strong> · Hộ chiếu:
						<strong class="font-mono text-text-primary">{passportAsciiUpper}</strong>
					</p>
					<button
						type="button"
						onclick={() => copyText('passport', passportAsciiUpper)}
						class="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border-strong bg-bg-surface px-2 py-1 text-[11px] font-bold text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft"
					>
						{#if copiedField === 'passport'}
							<Check class="h-3 w-3 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							Đã chép
						{:else}
							<Copy class="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
							Chép hộ chiếu
						{/if}
					</button>
				</div>

				<p class="mt-2 flex items-start gap-1.5 text-[11px] text-text-muted">
					<Lightbulb class="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					<span>
						Lưu ý trên CV Nhật: Nếu ô tiêu đề ghi <strong>フリガナ</strong> hãy điền Katakana; nếu ghi
						<strong>ふりがな</strong> hãy điền Hiragana.
					</span>
				</p>
			</div>
		</section>

		<!-- Syllable-by-Syllable Breakdown -->
		<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
			<h2 class="text-sm font-extrabold text-text-primary">Bảng đối chiếu từng âm tiết</h2>
			<div class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
				{#each converted.syllables as syl, idx (idx)}
					<div class="rounded-xl border border-border-default bg-bg-canvas p-3 text-center">
						<span class="text-xs font-bold text-text-muted uppercase">{syl.syllableVi}</span>
						<p class="mt-1 font-jp text-lg font-extrabold text-text-primary">{syl.katakana}</p>
						<p class="font-jp text-xs text-text-secondary">{syl.hiragana} · {syl.romaji}</p>
					</div>
				{/each}
			</div>
		</section>

		<!-- Auspicious Kanji Name Suggestions (Hanko / Signature Inspiration) -->
		{#if converted.kanjiSuggestions && converted.kanjiSuggestions.length > 0}
			<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div>
						<h2 class="text-sm font-extrabold text-text-primary">
							Gợi ý chữ Hán ý nghĩa tương ứng theo âm Hán Việt
						</h2>
						<p class="text-xs text-text-secondary">
							Tham khảo khi khắc con dấu cá nhân (印鑑 / ハンコ) hoặc hiểu nghĩa đẹp của tên bạn trong văn hóa Nhật – Việt.
						</p>
					</div>

					<a
						href={resolve(
							`/kanji-studio?kanji=${encodeURIComponent(
								converted.kanjiSuggestions.map((k) => k.kanji).join(',')
							)}`
						)}
						class="inline-flex items-center gap-1.5 rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3.5 py-2 text-xs font-extrabold text-text-on-yellow hover:bg-brand-yellow"
					>
						<PenTool class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						Tập viết tên mình bằng chữ Hán
					</a>
				</div>

				<div class="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
					{#each converted.kanjiSuggestions as ks, idx (`${ks.kanji}:${idx}`)}
						<div class="flex items-start gap-3 rounded-xl border border-border-default bg-bg-canvas p-3.5">
							<a
								href={resolve(`/search?q=${encodeURIComponent(ks.kanji)}&tab=kanji`)}
								class="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border-strong bg-bg-surface font-jp text-2xl font-extrabold text-text-primary hover:border-brand-yellow"
							>
								{ks.kanji}
							</a>
							<div class="min-w-0 text-xs">
								<div class="flex items-center gap-1.5">
									<span class="font-bold text-text-primary">{ks.syllableVi}</span>
									<span
										class="rounded bg-bg-yellow-tint px-1.5 py-0.5 text-[10px] font-extrabold text-text-on-yellow uppercase"
									>
										{ks.sinoVietnamese}
									</span>
									<span class="font-jp text-text-muted">({ks.readingKana})</span>
								</div>
								<p class="mt-1 leading-relaxed text-text-secondary">{ks.meaningVi}</p>
							</div>
						</div>
					{/each}
				</div>
			</section>
		{/if}
	{/if}
</div>
