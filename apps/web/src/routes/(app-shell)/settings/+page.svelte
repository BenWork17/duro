<script lang="ts">
	import {
		BrainCircuit,
		CheckCircle2,
		Eye,
		PenTool,
		Settings,
		Target,
		Volume2
	} from '@lucide/svelte';
	import {
		cancelJapaneseSpeech,
		getJapaneseVoices,
		isJapaneseTtsSupported
	} from '$japanese/tts';
	import {
		uiPrefs,
		type FsrsRetentionPreset,
		type KanjiGradingProfile
	} from '$runes/ui-prefs.svelte';
	import type { JlptLevel } from '$types/contracts';

	const JLPT_LEVELS: Array<{ level: JlptLevel; desc: string }> = [
		{ level: 'N5', desc: 'Sơ cấp nền tảng (~800 từ, 100 Kanji)' },
		{ level: 'N4', desc: 'Giao tiếp cơ bản (~1.500 từ, 300 Kanji)' },
		{ level: 'N3', desc: 'Trung cấp thực tế (~3.750 từ, 650 Kanji)' },
		{ level: 'N2', desc: 'Công sở & Đọc báo (~6.000 từ, 1.000 Kanji)' },
		{ level: 'N1', desc: 'Cao cấp học thuật (~10.000+ từ, 2.136 Kanji)' }
	];

	const TTS_RATES: Array<{ rate: number; label: string }> = [
		{ rate: 0.75, label: '0.75x (Nghe chậm)' },
		{ rate: 0.9, label: '0.90x (Vừa phải)' },
		{ rate: 1.0, label: '1.00x (Chuẩn bản xứ)' },
		{ rate: 1.15, label: '1.15x (Luyện phản xạ)' },
		{ rate: 1.25, label: '1.25x (Tốc độ JLPT N2/N1)' }
	];

	const FSRS_PRESETS: Array<{ value: FsrsRetentionPreset; title: string; note: string }> = [
		{
			value: 0.85,
			title: '85% — Nhịp độ Thư thả',
			note: 'Giảm ~30% khối lượng thẻ ôn mỗi ngày, phù hợp khi bận rộn.'
		},
		{
			value: 0.9,
			title: '90% — Điểm cân bằng Vàng (Khuyên dùng)',
			note: 'Tối ưu giữa tốc độ nhớ lâu dài và thời gian 15 phút/ngày.'
		},
		{
			value: 0.93,
			title: '93% — Nước rút trước kỳ thi JLPT',
			note: 'Ôn dày hơn để khóa chặt độ chính xác cao nhất trong phòng thi.'
		}
	];

	let jaVoices = $state<SpeechSynthesisVoice[]>([]);
	let savedNotice = $state(false);
	let savedNoticeTimer: ReturnType<typeof setTimeout> | null = null;

	$effect(() => {
		void uiPrefs.syncWithDexie();
		if (!isJapaneseTtsSupported()) return;
		const loadVoices = () => {
			jaVoices = getJapaneseVoices();
		};
		loadVoices();
		window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
		return () => {
			window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
			if (savedNoticeTimer) clearTimeout(savedNoticeTimer);
			cancelJapaneseSpeech();
		};
	});

	function flashSaved() {
		savedNotice = true;
		if (savedNoticeTimer) clearTimeout(savedNoticeTimer);
		savedNoticeTimer = setTimeout(() => {
			savedNotice = false;
		}, 1600);
	}
</script>

<svelte:head>
	<title>Cài Đặt Học Tập, FSRS & Hiển Thị Furigana | Duro</title>
</svelte:head>

<div class="space-y-6">
	<!-- Header -->
	<div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
		<div class="flex items-center gap-3">
			<span class="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-bg-yellow-soft text-text-on-yellow">
				<Settings class="h-5 w-5" />
			</span>
			<div>
				<h1 class="text-lg font-extrabold text-text-primary">Cài Đặt Cá Nhân Hóa Duro</h1>
				<p class="text-xs text-text-secondary">
					Mọi tùy chỉnh được lưu tức thì trên thiết bị (Zero-FOUC, hoạt động mượt cả khi ngoại tuyến).
				</p>
			</div>
		</div>

		{#if savedNotice}
			<span class="inline-flex items-center gap-1.5 rounded-full bg-success-bg px-3 py-1 text-xs font-bold text-success-fg">
				<CheckCircle2 class="h-3.5 w-3.5" />
				Đã áp dụng tức thì
			</span>
		{/if}
	</div>

	<!-- 1. JLPT Target Level -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
		<div class="flex items-center gap-2 text-sm font-extrabold text-text-primary">
			<Target class="h-4 w-4 text-brand-yellow-text" />
			<h2>Cấp độ Mục tiêu JLPT (Hiển thị trên Vòng tiến độ Hồ sơ & Gia sư AI)</h2>
		</div>

		<div class="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-5">
			{#each JLPT_LEVELS as item (item.level)}
				{@const active = uiPrefs.targetJlpt === item.level}
				<button
					type="button"
					onclick={() => {
						uiPrefs.setTargetJlpt(item.level);
						flashSaved();
					}}
					class="flex flex-col items-start rounded-xl border p-3 text-left transition-all {active
						? 'border-brand-yellow bg-brand-yellow text-text-on-yellow shadow-xs'
						: 'border-border-default bg-bg-canvas text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft'}"
				>
					<span class="text-base font-extrabold">JLPT {item.level}</span>
					<span class="mt-1 text-[11px] leading-snug">{item.desc}</span>
				</button>
			{/each}
		</div>
	</section>

	<!-- 2. FSRS Desired Retention (85% / 90% / 93%) -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
		<div class="flex items-center gap-2 text-sm font-extrabold text-text-primary">
			<BrainCircuit class="h-4 w-4 text-brand-yellow-text" />
			<h2>Mức Duy Trì Trí Nhớ Mục Tiêu Thuật Toán FSRS v5</h2>
		</div>

		<div class="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
			{#each FSRS_PRESETS as preset (preset.value)}
				{@const selected = uiPrefs.fsrsRetention === preset.value}
				<button
					type="button"
					onclick={() => {
						uiPrefs.setFsrsRetention(preset.value);
						flashSaved();
					}}
					class="rounded-xl border p-3.5 text-left transition-all {selected
						? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
						: 'border-border-default bg-bg-canvas text-text-primary hover:border-brand-yellow'}"
				>
					<p class="text-sm font-extrabold">{preset.title}</p>
					<p class="mt-1 text-xs text-text-secondary leading-relaxed">{preset.note}</p>
				</button>
			{/each}
		</div>
	</section>

	<!-- 3. Display, Furigana, Han-Viet, Quick-Lookup & Kanji Copybook Grading -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
		<div class="flex items-center gap-2 text-sm font-extrabold text-text-primary">
			<Eye class="h-4 w-4 text-brand-yellow-text" />
			<h2>Hiển thị Tiếng Nhật & Tương tác Thông minh</h2>
		</div>

		<div class="mt-3 divide-y divide-border-default">
			<div class="flex items-center justify-between gap-4 py-3 first:pt-0">
				<div>
					<p class="text-sm font-bold text-text-primary">Hiển thị Furigana (あ) toàn cục</p>
					<p class="text-xs text-text-secondary">
						Bật/tắt cách đọc Hiragana phía trên chữ Hán trong 0ms không làm xê dịch dòng chữ (Zero-CLS).
					</p>
				</div>
				<button
					type="button"
					role="switch"
					aria-checked={uiPrefs.furigana}
					onclick={() => {
						uiPrefs.toggleFurigana();
						flashSaved();
					}}
					class="rounded-full px-4 py-1.5 text-xs font-extrabold transition-colors {uiPrefs.furigana
						? 'bg-brand-yellow text-text-on-yellow'
						: 'border border-border-strong bg-bg-subtle text-text-secondary'}"
				>
					{uiPrefs.furigana ? 'ĐANG BẬT' : 'ĐANG TẮT'}
				</button>
			</div>

			<div class="flex items-center justify-between gap-4 py-3">
				<div>
					<p class="text-sm font-bold text-text-primary">Hiển thị Âm Hán Việt</p>
					<p class="text-xs text-text-secondary">
						Gắn nhãn Âm Hán Việt (VD: MIỄN CƯỜNG, NẠP ĐẮC) giúp người Việt liên kết từ ghép siêu tốc.
					</p>
				</div>
				<button
					type="button"
					role="switch"
					aria-checked={uiPrefs.hanViet}
					onclick={() => {
						uiPrefs.toggleHanViet();
						flashSaved();
					}}
					class="rounded-full px-4 py-1.5 text-xs font-extrabold transition-colors {uiPrefs.hanViet
						? 'bg-brand-yellow text-text-on-yellow'
						: 'border border-border-strong bg-bg-subtle text-text-secondary'}"
				>
					{uiPrefs.hanViet ? 'ĐANG BẬT' : 'ĐANG TẮT'}
				</button>
			</div>

			<div class="flex items-center justify-between gap-4 py-3">
				<div>
					<p class="text-sm font-bold text-text-primary">Biểu đồ Trọng âm Tokyo (Pitch Accent SVG)</p>
					<p class="text-xs text-text-secondary">
						Vẽ đường cao độ từng mora (Heiban ⓪, Atamadaka ①, Nakadaka, Odaka) ngay trên thẻ từ vựng.
					</p>
				</div>
				<button
					type="button"
					role="switch"
					aria-checked={uiPrefs.pitchAccent}
					onclick={() => {
						uiPrefs.togglePitchAccent();
						flashSaved();
					}}
					class="rounded-full px-4 py-1.5 text-xs font-extrabold transition-colors {uiPrefs.pitchAccent
						? 'bg-brand-yellow text-text-on-yellow'
						: 'border border-border-strong bg-bg-subtle text-text-secondary'}"
				>
					{uiPrefs.pitchAccent ? 'ĐANG BẬT' : 'ĐANG TẮT'}
				</button>
			</div>

			<div class="flex items-center justify-between gap-4 py-3">
				<div>
					<p class="text-sm font-bold text-text-primary">Bôi đen chữ Nhật để Tra nhanh (Quick-Lookup)</p>
					<p class="text-xs text-text-secondary">
						Tự bật thanh nổi mini (Nghe · Lưu SRS · Hỏi AI · Tra chi tiết) khi bôi đen từ tiếng Nhật ở bất kỳ trang nào.
					</p>
				</div>
				<button
					type="button"
					role="switch"
					aria-checked={uiPrefs.quickLookup}
					onclick={() => {
						uiPrefs.toggleQuickLookup();
						flashSaved();
					}}
					class="rounded-full px-4 py-1.5 text-xs font-extrabold transition-colors {uiPrefs.quickLookup
						? 'bg-brand-yellow text-text-on-yellow'
						: 'border border-border-strong bg-bg-subtle text-text-secondary'}"
				>
					{uiPrefs.quickLookup ? 'ĐANG BẬT' : 'ĐANG TẮT'}
				</button>
			</div>

			<div class="flex flex-wrap items-center justify-between gap-4 py-3 last:pb-0">
				<div>
					<p class="flex items-center gap-1.5 text-sm font-bold text-text-primary">
						<PenTool class="h-3.5 w-3.5" />
						Chế độ chấm nét Vở tập chép Kanji 5 Cổng
					</p>
					<p class="text-xs text-text-secondary">
						"Dễ chịu" phù hợp chuột/điện thoại (miễn trừ móc Hane nhỏ); "Khắt khe" dành cho Apple Pencil/luyện chữ chuẩn.
					</p>
				</div>

				<div class="flex items-center gap-1.5">
					{#each [
						{ id: 'lenient' as KanjiGradingProfile, label: 'Dễ chịu (Lenient)' },
						{ id: 'strict' as KanjiGradingProfile, label: 'Khắt khe (Strict)' }
					] as prof (prof.id)}
						<button
							type="button"
							onclick={() => {
								uiPrefs.setGradingProfile(prof.id);
								flashSaved();
							}}
							class="rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors {uiPrefs.gradingProfile ===
							prof.id
								? 'border-brand-yellow bg-brand-yellow text-text-on-yellow'
								: 'border-border-default bg-bg-canvas text-text-secondary hover:text-text-primary'}"
						>
							{prof.label}
						</button>
					{/each}
				</div>
			</div>
		</div>
	</section>

	<!-- 4. Japanese Web Speech TTS Speed & Voice -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex items-center gap-2 text-sm font-extrabold text-text-primary">
				<Volume2 class="h-4 w-4 text-brand-yellow-text" />
				<h2>Giọng đọc & Tốc độ Phát âm Tiếng Nhật (ja-JP TTS)</h2>
			</div>

			<button
				type="button"
				onclick={() =>
					uiPrefs.speakJapanese('こんにちは。毎日デュロで楽しく日本語を勉強しましょう！')}
				class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-3.5 py-1.5 text-xs font-extrabold text-text-on-yellow hover:bg-brand-yellow-hover"
			>
				<Volume2 class="h-3.5 w-3.5" />
				Nghe thử tốc độ {uiPrefs.ttsRate}x
			</button>
		</div>

		<div class="mt-3 flex flex-wrap gap-2">
			{#each TTS_RATES as item (item.rate)}
				<button
					type="button"
					onclick={() => {
						uiPrefs.setTtsRate(item.rate);
						flashSaved();
					}}
					class="rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors {uiPrefs.ttsRate ===
					item.rate
						? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
						: 'border-border-default bg-bg-canvas text-text-secondary hover:text-text-primary'}"
				>
					{item.label}
				</button>
			{/each}
		</div>

		{#if jaVoices.length > 0}
			<div class="mt-4">
				<label for="ja-voice-select" class="block text-xs font-bold text-text-secondary">
					Chọn giọng đọc tiếng Nhật có sẵn trên thiết bị ({jaVoices.length} giọng):
				</label>
				<select
					id="ja-voice-select"
					value={uiPrefs.ttsVoiceURI ?? ''}
					onchange={(e) => {
						const v = (e.currentTarget as HTMLSelectElement).value;
						uiPrefs.setTtsVoiceURI(v || null);
						flashSaved();
					}}
					class="mt-1.5 w-full max-w-md rounded-xl border border-border-strong bg-bg-canvas px-3 py-2 text-xs font-semibold text-text-primary focus:border-brand-yellow focus:outline-none"
				>
					<option value="">Tự động chọn giọng Nhật tốt nhất (ja-JP)</option>
					{#each jaVoices as voice (voice.voiceURI)}
						<option value={voice.voiceURI}>{voice.name} ({voice.lang})</option>
					{/each}
				</select>
			</div>
		{/if}
	</section>
</div>
