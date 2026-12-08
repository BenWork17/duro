<script lang="ts">
	import { Check, Circle } from '@lucide/svelte';

	interface Props {
		password: string;
		id?: string;
	}

	let { password, id = 'password-strength-meter' }: Props = $props();

	const checks = $derived.by(() => {
		const minLen = password.length >= 8;
		const mixedCase = /[a-z]/.test(password) && /[A-Z]/.test(password);
		const hasDigit = /\d/.test(password);
		const hasSpecialOrLong = /[^A-Za-z0-9]/.test(password) || password.length >= 12;
		return {
			minLen,
			mixedCase,
			hasDigit,
			hasSpecialOrLong
		};
	});

	const score = $derived.by((): 0 | 1 | 2 | 3 | 4 => {
		if (!password) return 0;
		if (password.length < 8) return 1;
		let raw = 0;
		if (checks.minLen) raw += 1;
		if (checks.mixedCase) raw += 1;
		if (checks.hasDigit) raw += 1;
		if (checks.hasSpecialOrLong) raw += 1;
		return Math.min(4, Math.max(1, raw)) as 1 | 2 | 3 | 4;
	});

	const meta = $derived.by(() => {
		switch (score) {
			case 0:
				return {
					labelVi: 'Chưa nhập mật khẩu (tối thiểu 8 ký tự)',
					barClass: 'bg-border-strong',
					textClass: 'text-text-secondary'
				};
			case 1:
				return {
					labelVi: 'Độ mạnh: Yếu — cần đủ tối thiểu 8 ký tự',
					barClass: 'bg-error-fg',
					textClass: 'text-error-fg'
				};
			case 2:
				return {
					labelVi: 'Độ mạnh: Trung bình — nên thêm chữ hoa & chữ số',
					barClass: 'bg-warning-fg',
					textClass: 'text-warning-fg'
				};
			case 3:
				return {
					labelVi: 'Độ mạnh: Khá mạnh — đạt chuẩn bảo mật Duro',
					barClass: 'bg-brand-yellow',
					textClass: 'text-brand-yellow-text'
				};
			case 4:
				return {
					labelVi: 'Độ mạnh: Rất mạnh — mật khẩu an toàn cao',
					barClass: 'bg-success-fg',
					textClass: 'text-success-fg'
				};
		}
	});

	const criteriaList = $derived([
		{ key: 'len', ok: checks.minLen, text: 'Từ 8 ký tự trở lên' },
		{ key: 'case', ok: checks.mixedCase, text: 'Có chữ HOA & chữ thường' },
		{ key: 'digit', ok: checks.hasDigit, text: 'Có ít nhất 1 chữ số (0–9)' },
		{ key: 'special', ok: checks.hasSpecialOrLong, text: 'Ký tự đặc biệt hoặc >= 12 ký tự' }
	]);
</script>

<div {id} data-testid="password-strength-meter" class="mt-2 space-y-2 rounded-xl border border-border-default bg-bg-subtle p-3">
	<div class="grid grid-cols-4 gap-1.5" aria-hidden="true">
		{#each [1, 2, 3, 4] as step (step)}
			<span
				class="h-1.5 rounded-full transition-colors {score >= step
					? meta.barClass
					: 'bg-border-default'}"
			></span>
		{/each}
	</div>

	<p aria-live="polite" class="text-xs font-bold {meta.textClass}">
		{meta.labelVi}
	</p>

	<ul class="grid grid-cols-1 gap-1 sm:grid-cols-2">
		{#each criteriaList as item (item.key)}
			<li
				class="flex items-center gap-1.5 text-[11px] font-medium {item.ok
					? 'text-success-fg'
					: 'text-text-secondary'}"
			>
				{#if item.ok}
					<Check class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
				{:else}
					<Circle class="h-3 w-3 shrink-0 text-text-muted" aria-hidden="true" />
				{/if}
				<span>{item.text}</span>
			</li>
		{/each}
	</ul>
</div>
