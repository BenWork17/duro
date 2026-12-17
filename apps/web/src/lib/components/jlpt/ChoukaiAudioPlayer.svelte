<script lang="ts">
	import { browser } from '$app/environment';
	import {
		AlertTriangle,
		Headphones,
		Play,
		Square,
		Lock,
		Unlock,
		Volume2
	} from '@lucide/svelte';
	import StreamingRubyText from '$components/ai/StreamingRubyText.svelte';
	import {
		cancelJapaneseSpeech,
		isJapaneseTtsSupported,
		speakJapaneseText
	} from '$japanese/tts';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import { stripRubyNotation } from './jlpt-data';

	interface Props {
		questionId: string;
		transcriptRuby?: string;
		audioUrl?: string;
		isSubmitted: boolean;
	}

	let { questionId, transcriptRuby = '', audioUrl, isSubmitted }: Props = $props();

	let isSpeaking = $state(false);
	let rate = $state<0.85 | 1.0>(1.0);
	let playCount = $state(0);
	let audioEl = $state<HTMLAudioElement | null>(null);
	let audioNoticeVi = $state<string | null>(null);
	let safetyTimer: ReturnType<typeof setTimeout> | null = null;
	let sessionSeq = 0;

	const ttsAvailable = $derived(!browser || Boolean(audioUrl) || isJapaneseTtsSupported());

	const transcriptLines = $derived(
		transcriptRuby
			.split('\n')
			.map((l) => l.trim())
			.filter(Boolean)
	);

	// Khi chuyển sang câu hỏi Choukai khác: Dừng phát audio của câu trước ngay lập tức
	$effect(() => {
		const id = questionId;
		void id;
		stopPlayback();
		playCount = 0;
		audioNoticeVi = null;
		return () => {
			stopPlayback();
		};
	});

	function stopPlayback() {
		sessionSeq += 1;
		if (safetyTimer !== null) {
			clearTimeout(safetyTimer);
			safetyTimer = null;
		}
		if (audioEl) {
			audioEl.pause();
			audioEl.currentTime = 0;
		}
		cancelJapaneseSpeech();
		isSpeaking = false;
	}

	function prepareSpokenChoukaiTranscript(rawRuby: string): string {
		const plain = stripRubyNotation(rawRuby);
		return plain
			.split('\n')
			.map((line) => line.trim().replace(/^[^\s。、！？「」『』（）()：:]{1,14}[：:]\s*/, '').trim())
			.filter(Boolean)
			.join('。 ');
	}

	function speakFallbackTranscript(mySeq: number) {
		const plainScript = prepareSpokenChoukaiTranscript(transcriptRuby);
		if (!plainScript) {
			isSpeaking = false;
			audioNoticeVi = 'Câu hỏi Nghe hiểu này chưa có nội dung âm thanh khả dụng.';
			return;
		}
		if (!isJapaneseTtsSupported()) {
			isSpeaking = false;
			audioNoticeVi =
				'Trình duyệt hiện tại không hỗ trợ bộ đọc giọng tiếng Nhật (Web Speech TTS). Hãy sử dụng Chrome, Edge hoặc Safari để nghe hội thoại Choukai.';
			return;
		}

		const estimatedMs = Math.max(2600, Math.round((plainScript.length * 145) / rate));
		safetyTimer = setTimeout(() => {
			if (mySeq === sessionSeq) {
				safetyTimer = null;
				isSpeaking = false;
			}
		}, estimatedMs + 1500);

		const started = speakJapaneseText(plainScript, {
			rate,
			voiceURI: uiPrefs.ttsVoiceURI,
			onEnd: () => {
				if (mySeq === sessionSeq) {
					if (safetyTimer !== null) {
						clearTimeout(safetyTimer);
						safetyTimer = null;
					}
					isSpeaking = false;
				}
			},
			onError: () => {
				if (mySeq === sessionSeq) {
					if (safetyTimer !== null) {
						clearTimeout(safetyTimer);
						safetyTimer = null;
					}
					isSpeaking = false;
				}
			}
		});

		if (!started) {
			if (safetyTimer !== null) {
				clearTimeout(safetyTimer);
				safetyTimer = null;
			}
			isSpeaking = false;
			audioNoticeVi =
				'Không thể khởi chạy giọng đọc tiếng Nhật trên thiết bị này. Hãy kiểm tra cài đặt âm thanh hệ thống.';
		}
	}

	function handleAudioElementError() {
		if (safetyTimer !== null) {
			clearTimeout(safetyTimer);
			safetyTimer = null;
		}
		if (isSpeaking && transcriptRuby.trim() && isJapaneseTtsSupported()) {
			audioNoticeVi = 'Không tải được tệp audio gốc — đã tự động chuyển sang giọng đọc tiếng Nhật dự phòng.';
			speakFallbackTranscript(sessionSeq);
			return;
		}
		isSpeaking = false;
		audioNoticeVi = 'Không thể tải tệp âm thanh Choukai. Vui lòng kiểm tra kết nối mạng và thử lại.';
	}

	function startPlayback() {
		if (!browser) return;
		if (isSpeaking) {
			stopPlayback();
			return;
		}

		stopPlayback();
		audioNoticeVi = null;

		if (!audioUrl && !isJapaneseTtsSupported()) {
			audioNoticeVi =
				'Trình duyệt hiện tại không hỗ trợ bộ đọc giọng tiếng Nhật (Web Speech TTS). Hãy sử dụng Chrome, Edge hoặc Safari để nghe hội thoại Choukai.';
			return;
		}

		const mySeq = sessionSeq;
		isSpeaking = true;
		playCount += 1;

		if (audioUrl && audioEl) {
			audioEl.playbackRate = rate;
			void audioEl.play().catch(() => {
				if (mySeq !== sessionSeq) return;
				handleAudioElementError();
			});
			return;
		}

		speakFallbackTranscript(mySeq);
	}

	function handleChangeRate(nextRate: 0.85 | 1.0) {
		rate = nextRate;
		if (isSpeaking) {
			stopPlayback();
			startPlayback();
		}
	}
</script>

<div class="rounded-2xl border border-brand-yellow bg-bg-subtle/80 p-4 sm:p-5 space-y-4">
	{#if audioUrl}
		<audio
			bind:this={audioEl}
			src={audioUrl}
			onended={() => (isSpeaking = false)}
			onerror={handleAudioElementError}
			class="hidden"
		></audio>
	{/if}

	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="flex items-center gap-2.5">
			<div
				class="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand-yellow text-text-on-yellow"
			>
				<Headphones class="h-5 w-5 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
			</div>
			<div>
				<p class="text-sm font-bold text-text-primary">
					Trình phát Nghe hiểu Choukai (Giọng chuẩn ja-JP)
				</p>
				<p class="text-xs text-text-secondary">
					{#if isSpeaking}
						<span class="inline-flex items-center gap-1 font-semibold text-brand-yellow-text">
							<Volume2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
							Đang phát đoạn hội thoại tiếng Nhật...
						</span>
					{:else}
						Bấm Phát Audio để nghe hội thoại · Đã nghe {playCount} lần
					{/if}
				</p>
			</div>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<!-- Tốc độ nghe 0.85x / 1.0x -->
			<div class="inline-flex items-center rounded-lg border border-border-default bg-bg-surface p-0.5" role="group" aria-label="Tốc độ nghe Choukai">
				<button
					type="button"
					onclick={() => handleChangeRate(0.85)}
					aria-pressed={rate === 0.85}
					class="rounded-md px-2.5 py-1 text-xs font-bold cursor-pointer {rate === 0.85
						? 'bg-brand-yellow text-text-on-yellow'
						: 'text-text-secondary hover:text-text-primary'}"
				>
					0.85x
				</button>
				<button
					type="button"
					onclick={() => handleChangeRate(1.0)}
					aria-pressed={rate === 1.0}
					class="rounded-md px-2.5 py-1 text-xs font-bold cursor-pointer {rate === 1.0
						? 'bg-brand-yellow text-text-on-yellow'
						: 'text-text-secondary hover:text-text-primary'}"
				>
					1.0x
				</button>
			</div>

			<button
				type="button"
				onclick={startPlayback}
				class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs sm:text-sm font-bold text-text-on-yellow hover:bg-brand-yellow-hover transition-colors cursor-pointer"
			>
				{#if isSpeaking}
					<Square class="h-3.5 w-3.5 fill-current text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
					<span>Dừng Audio</span>
				{:else}
					<Play class="h-3.5 w-3.5 fill-current text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
					<span>{playCount > 0 ? 'Nghe lại hội thoại' : 'Phát Audio Choukai'}</span>
				{/if}
			</button>
		</div>
	</div>

	{#if !ttsAvailable || audioNoticeVi}
		<div
			role="alert"
			class="flex items-start gap-2.5 rounded-xl border border-brand-yellow bg-bg-yellow-tint px-3.5 py-2.5 text-xs font-medium text-text-on-yellow"
		>
			<AlertTriangle class="mt-0.5 h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
			<span>
				{audioNoticeVi ??
					'Trình duyệt hoặc thiết bị hiện tại chưa hỗ trợ giọng đọc tiếng Nhật (Web Speech TTS). Hãy mở bằng Chrome, Edge hoặc Safari để nghe hội thoại Choukai.'}
			</span>
		</div>
	{/if}

	<!-- Khóa Transcript trong lúc làm bài — Chỉ mở khóa sau khi Nộp bài -->
	{#if !isSubmitted}
		<div
			class="flex items-center gap-2.5 rounded-xl border border-border-default bg-bg-surface px-3.5 py-2.5 text-xs text-text-secondary"
		>
			<Lock class="h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
			<span>
				<strong>Chế độ thi nghiêm túc:</strong> Nội dung Transcript hội thoại đang được khóa và sẽ tự động mở khóa kèm Furigana ngay sau khi bạn <strong>Nộp bài</strong>.
			</span>
		</div>
	{:else if transcriptLines.length > 0}
		<div class="rounded-xl border border-border-default bg-bg-surface p-4 space-y-2.5">
			<div class="inline-flex items-center gap-1.5 text-xs font-bold text-brand-yellow-text">
				<Unlock class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				<span>Transcript hội thoại Nghe hiểu (Đã mở khóa sau khi nộp bài)</span>
			</div>
			<div class="space-y-2">
				{#each transcriptLines as line, lIdx (lIdx)}
					<p class="jp-prose-ruby font-jp text-sm sm:text-base text-text-primary leading-[2.05]">
						<StreamingRubyText text={line} class="jp-prose-ruby leading-[2.05]" />
					</p>
				{/each}
			</div>
		</div>
	{/if}
</div>
