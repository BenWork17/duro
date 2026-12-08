<script lang="ts">
	import type { PitchAccent } from '$types/contracts';

	interface Props {
		pitch: PitchAccent;
		class?: string;
	}

	let { pitch, class: className = '' }: Props = $props();

	const SMALL_YOON = new Set([
		'ゃ',
		'ゅ',
		'ょ',
		'ぁ',
		'ぃ',
		'ぅ',
		'ぇ',
		'ぉ',
		'ゎ',
		'ャ',
		'ュ',
		'ョ',
		'ァ',
		'ィ',
		'ゥ',
		'ェ',
		'ォ',
		'ヮ'
	]);

	function splitMorae(kana: string): string[] {
		const chars = Array.from(kana.normalize('NFC').trim());
		const morae: string[] = [];
		for (const ch of chars) {
			if ((SMALL_YOON.has(ch) || ch === '\u3099' || ch === '\u309A') && morae.length > 0) {
				morae[morae.length - 1] += ch;
			} else {
				morae.push(ch);
			}
		}
		return morae;
	}

	const morae = $derived(splitMorae(pitch.kana));

	/**
	 * Compute high (true) / low (false) pitch level for each mora + trailing particle (が)
	 * Standard Tokyo accent rules:
	 * - dropAfterMora = 0 (Heiban): L - H - H ... - (H)
	 * - dropAfterMora = 1 (Atamadaka): H - L - L ... - (L)
	 * - dropAfterMora = k (2 <= k < N, Nakadaka): L - H ... H(k) - L ... - (L)
	 * - dropAfterMora = N (Odaka): L - H ... H(N) - (L on particle)
	 */
	const levels = $derived.by(() => {
		const n = morae.length;
		if (n === 0) return [] as boolean[];
		const d = pitch.dropAfterMora;
		const out: boolean[] = [];

		for (let i = 0; i < n; i++) {
			const moraPos = i + 1;
			if (d === 0) {
				out.push(n === 1 ? false : moraPos >= 2);
			} else if (d === 1) {
				out.push(moraPos === 1);
			} else {
				out.push(moraPos >= 2 && moraPos <= d);
			}
		}
		// Trailing particle pitch level
		out.push(d === 0);
		return out;
	});

	const patternLabel = $derived.by(() => {
		const d = pitch.dropAfterMora;
		if (d === 0) return '⓪ Heiban';
		if (d === 1) return '① Atamadaka';
		if (d >= morae.length) return `[${d}] Odaka`;
		return `[${d}] Nakadaka`;
	});

	const STEP_X = 26;
	const PAD_X = 16;
	const HIGH_Y = 11;
	const LOW_Y = 27;

	const svgWidth = $derived(Math.max(64, PAD_X * 2 + morae.length * STEP_X));

	const polylinePoints = $derived(
		levels
			.map((isHigh, idx) => `${PAD_X + idx * STEP_X},${isHigh ? HIGH_Y : LOW_Y}`)
			.join(' ')
	);
</script>

{#if morae.length > 0}
	<div
		class="inline-flex items-center gap-2 rounded-xl border border-border-default bg-bg-subtle px-2.5 py-1 {className}"
		title="Biểu đồ trọng âm chuẩn Tokyo ({patternLabel})"
	>
		<svg
			width={svgWidth}
			height="46"
			viewBox="0 0 {svgWidth} 46"
			class="shrink-0 overflow-visible"
			role="img"
			aria-label="Trọng âm {pitch.kana} ({patternLabel})"
		>
			<!-- Pitch contour line -->
			<polyline
				points={polylinePoints}
				fill="none"
				stroke="#B47B00"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
			/>

			<!-- Mora nodes & labels -->
			{#each morae as mora, idx (idx)}
				{@const cx = PAD_X + idx * STEP_X}
				{@const cy = levels[idx] ? HIGH_Y : LOW_Y}
				{@const isDropPoint = pitch.dropAfterMora === idx + 1}
				<circle
					{cx}
					{cy}
					r={isDropPoint ? 4.2 : 3.3}
					fill={isDropPoint ? '#F5B800' : '#1C1917'}
					stroke="#1C1917"
					stroke-width={isDropPoint ? 1.6 : 0}
				/>
				<text
					x={cx}
					y="42"
					text-anchor="middle"
					font-size="11"
					font-family="var(--font-jp)"
					fill="#1C1917"
					font-weight={isDropPoint ? '700' : '500'}
				>
					{mora}
				</text>
			{/each}

			<!-- Trailing particle hollow node to distinguish Heiban vs Odaka -->
			{#if levels.length > morae.length}
				{@const px = PAD_X + morae.length * STEP_X}
				{@const py = levels[morae.length] ? HIGH_Y : LOW_Y}
				<circle
					cx={px}
					cy={py}
					r="3.2"
					fill="#FFFDF7"
					stroke="#5F5953"
					stroke-width="1.4"
					stroke-dasharray="2 1.5"
				/>
				<text
					x={px}
					y="42"
					text-anchor="middle"
					font-size="9.5"
					font-family="var(--font-jp)"
					fill="#5F5953"
				>
					が
				</text>
			{/if}
		</svg>

		<span
			class="rounded-full border border-brand-yellow bg-bg-yellow-soft px-2 py-0.5 text-[11px] font-semibold text-text-on-yellow"
		>
			{patternLabel}
		</span>
	</div>
{/if}
