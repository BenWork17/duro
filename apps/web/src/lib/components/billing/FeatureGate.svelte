<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Crown, Lock, Sparkles } from '@lucide/svelte';
	import { entitlements } from '$runes/entitlements.svelte';
	import type { FeatureKey } from '$types/contracts';

	interface Props {
		feature: FeatureKey;
		requiredTier?: 'pro' | 'ultra';
		titleVi?: string;
		descVi?: string;
		children: Snippet;
		locked?: Snippet;
	}

	let {
		feature,
		requiredTier = undefined,
		titleVi = 'Tính năng nâng cao dành cho thành viên Pro / Ultra',
		descVi = 'Nâng cấp gói để mở khóa không giới hạn công cụ luyện tập và tăng tốc lộ trình JLPT.',
		children,
		locked
	}: Props = $props();

	const isUnlocked = $derived(entitlements.can(feature));
	const effectiveRequired = $derived<'pro' | 'ultra'>(
		requiredTier ?? (feature === 'byokAi' ? 'ultra' : 'pro')
	);
</script>

{#if isUnlocked}
	{@render children()}
{:else if locked}
	{@render locked()}
{:else}
	<div
		data-testid="feature-gate-locked"
		data-feature={feature}
		class="rounded-2xl border border-brand-yellow/60 bg-bg-yellow-tint/45 p-5 text-text-on-yellow shadow-[var(--shadow-card)]"
	>
		<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
			<div class="flex items-start gap-3">
				<span
					class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-yellow text-text-on-yellow shadow-2xs"
					aria-hidden="true"
				>
					{#if effectiveRequired === 'ultra'}
						<Crown class="h-5 w-5" strokeWidth={1.8} />
					{:else}
						<Lock class="h-5 w-5" strokeWidth={1.8} />
					{/if}
				</span>

				<div class="min-w-0">
					<div class="flex flex-wrap items-center gap-1.5">
						<h3 class="text-sm font-extrabold text-text-primary">{titleVi}</h3>
						<span
							class="rounded-full border border-brand-yellow bg-bg-yellow-soft px-2 py-0.5 text-[10px] font-extrabold text-text-on-yellow"
						>
							{effectiveRequired === 'ultra' ? 'Ultra ∞' : 'Pro / Ultra'}
						</span>
					</div>
					<p class="mt-1 text-xs leading-relaxed text-text-secondary">{descVi}</p>
				</div>
			</div>

			<button
				type="button"
				onclick={() =>
					entitlements.openUpgradeModal({
						feature,
						requiredTier: effectiveRequired,
						titleVi,
						descVi
					})}
				class="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs font-extrabold text-text-on-yellow shadow-2xs transition-colors hover:bg-brand-yellow-hover active:bg-brand-yellow-active"
			>
				<Sparkles class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
				<span>Mở khóa ngay</span>
			</button>
		</div>
	</div>
{/if}
