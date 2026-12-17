<script lang="ts">
	import { Crown, ShieldCheck, Sparkles, Zap } from '@lucide/svelte';
	import type { AdminBillingSettingsResponse, AdminOverview } from '$types/contracts';

	interface Props {
		billingResponse: AdminBillingSettingsResponse | null;
		overview: AdminOverview | null;
		loading?: boolean;
		onRequestToggleBilling: (nextEnabled: boolean) => void;
	}

	let {
		billingResponse,
		overview,
		loading = false,
		onRequestToggleBilling
	}: Props = $props();

	const billingEnabled = $derived(
		billingResponse?.settings?.billingEnabled ?? overview?.billingEnabled ?? false
	);
	const planBreakdown = $derived(
		overview?.planBreakdown ?? {
			free: 0,
			proActive: 0,
			proExpired: 0,
			ultra: 0
		}
	);
	const freeModeCap = $derived(billingResponse?.settings?.freeModeGlobalAiDailyCap ?? 40);
	const configVersion = $derived(billingResponse?.configVersion ?? 0);
</script>

<section
	data-testid="admin-billing-master-card"
	aria-label="Công tắc tổng chế độ Tính phí và Mở miễn phí toàn hệ thống"
	class="rounded-2xl border-2 p-5 shadow-[var(--shadow-card)] transition-colors {billingEnabled
		? 'border-brand-yellow bg-bg-surface'
		: 'border-brand-yellow bg-bg-yellow-soft/65 text-text-on-yellow'}"
>
	<div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
		<div class="min-w-0 flex-1 space-y-2">
			<div class="flex flex-wrap items-center gap-2">
				<span
					class="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-extrabold {billingEnabled
						? 'bg-brand-yellow text-text-on-yellow'
						: 'border border-brand-yellow bg-bg-surface text-text-on-yellow'}"
				>
					{#if billingEnabled}
						<Crown class="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
						<span>ĐANG BẬT CHẾ ĐỘ TÍNH PHÍ (FREE / PRO / ULTRA)</span>
					{:else}
						<Sparkles class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
						<span>ĐANG TẮT — MỞ MIỄN PHÍ 100% TOÀN WEB</span>
					{/if}
				</span>

				{#if configVersion > 0}
					<span class="rounded-full border border-border-strong bg-bg-surface px-2.5 py-0.5 font-mono text-[10px] font-bold text-text-secondary">
						Config v{configVersion}
					</span>
				{/if}
			</div>

			<p class="text-xs leading-relaxed font-medium {billingEnabled ? 'text-text-secondary' : 'text-text-on-yellow'}">
				{#if billingEnabled}
					Hệ thống đang thực thi hạn mức theo từng gói Free / Pro / Ultra Vĩnh viễn trên toàn bộ web, AI Sensei, PDF A4 và phòng thi JLPT.
				{:else}
					Toàn bộ người học đang được mở miễn phí 100% tính năng Pro &amp; Ultra (0 thanh chắn, 0 nút nâng cấp). Tắt tính phí KHÔNG xóa dữ liệu gói đã mua.
				{/if}
			</p>

			<div class="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] font-bold">
				<span
					class="inline-flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-surface px-2.5 py-1 text-text-primary"
				>
					<ShieldCheck class="h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					<span>
						<strong>{planBreakdown.proActive}</strong> Pro · <strong>{planBreakdown.ultra}</strong> Ultra ∞ được bảo toàn trong DB
						{#if planBreakdown.proExpired > 0}
							({planBreakdown.proExpired} Pro hết hạn)
						{/if}
					</span>
				</span>

				<span
					class="inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-surface px-2.5 py-1 text-text-secondary"
				>
					<Zap class="h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					<span>
						Trần AI Free-Mode: <strong class="text-text-primary">{freeModeCap}</strong> Credits/ngày · Đã dùng hôm nay: <strong class="text-text-primary">{overview?.aiCreditsTodayTotal ?? 0}</strong>
					</span>
				</span>
			</div>
		</div>

		<!-- Master Kill-Switch Button -->
		<div class="flex shrink-0 flex-col items-stretch gap-1.5 sm:items-end">
			<button
				type="button"
				role="switch"
				data-testid="admin-billing-master-switch"
				aria-checked={billingEnabled}
				disabled={loading}
				onclick={() => onRequestToggleBilling(!billingEnabled)}
				class="inline-flex min-h-[46px] items-center justify-center gap-3 rounded-2xl border-2 px-5 py-2.5 text-xs font-extrabold shadow-xs transition-all disabled:cursor-not-allowed disabled:opacity-55 {billingEnabled
					? 'border-brand-yellow bg-brand-yellow text-text-on-yellow hover:bg-brand-yellow-hover active:bg-brand-yellow-active'
					: 'border-text-primary bg-text-primary text-bg-canvas hover:opacity-95'}"
			>
				<span class="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-current/25 {billingEnabled ? 'bg-text-primary/20' : 'bg-bg-canvas/20'}">
					<span
						class="inline-block h-3.5 w-3.5 rounded-full transition-transform {billingEnabled
							? 'translate-x-4 bg-text-primary'
							: 'translate-x-1 bg-brand-yellow'}"
					></span>
				</span>
				<span>
					{billingEnabled ? 'Tắt thu phí → Mở Free 100%' : 'Bật chế độ Tính phí (Free/Pro/Ultra)'}
				</span>
			</button>
			<span class="text-[11px] font-medium {billingEnabled ? 'text-text-muted' : 'text-text-on-yellow/80'}">
				Yêu cầu xác nhận 2 bước &amp; lưu Nhật ký Kiểm toán
			</span>
		</div>
	</div>
</section>
