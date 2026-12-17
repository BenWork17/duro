<script lang="ts">
	import { Crown } from '@lucide/svelte';
	import { entitlements } from '$runes/entitlements.svelte';
	import type { EffectiveTier, PlanStatus, PlanTier } from '$types/contracts';

	interface Props {
		/**
		 * Explicit tier override (e.g. in Admin tables or Settings stored-plan status).
		 * When omitted, the badge follows `entitlements.effectiveTier` and renders NOTHING
		 * while `!entitlements.showBillingUI`.
		 */
		tier?: EffectiveTier | PlanTier;
		planStatus?: PlanStatus;
		size?: 'sm' | 'md';
	}

	let { tier = undefined, planStatus = 'active', size = 'sm' }: Props = $props();

	const shouldRender = $derived(tier !== undefined || entitlements.showBillingUI);
	const resolvedTier = $derived<EffectiveTier>(tier ?? entitlements.effectiveTier);
	const isExpiredPro = $derived(resolvedTier === 'pro' && planStatus !== 'active');

	const sizeClasses = $derived(
		size === 'md' ? 'px-2.5 py-1 text-xs gap-1.5' : 'px-2 py-0.5 text-[10px] gap-1'
	);
</script>

{#if shouldRender}
	{#if resolvedTier === 'ultra'}
		<span
			data-testid="plan-badge-ultra"
			class="inline-flex shrink-0 items-center rounded-full border-2 border-brand-yellow bg-bg-yellow-soft font-extrabold text-text-on-yellow {sizeClasses}"
		>
			<Crown class={size === 'md' ? 'h-3.5 w-3.5 shrink-0' : 'h-3 w-3 shrink-0'} strokeWidth={2} aria-hidden="true" />
			<span>Ultra ∞</span>
		</span>
	{:else if resolvedTier === 'pro'}
		<span
			data-testid="plan-badge-pro"
			class="inline-flex shrink-0 items-center rounded-full font-extrabold {isExpiredPro
				? 'border border-warning-fg/35 bg-warning-bg text-warning-fg'
				: 'bg-brand-yellow text-text-on-yellow'} {sizeClasses}"
		>
			<span>{isExpiredPro ? 'Pro (Hết hạn)' : 'Pro'}</span>
		</span>
	{:else}
		<span
			data-testid="plan-badge-free"
			class="inline-flex shrink-0 items-center rounded-full border border-border-strong bg-bg-subtle font-bold text-text-primary {sizeClasses}"
		>
			<span>Free</span>
		</span>
	{/if}
{/if}
