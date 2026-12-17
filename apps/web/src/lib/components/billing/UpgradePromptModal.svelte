<script lang="ts">
	import {
		ArrowRight,
		Check,
		CheckCircle2,
		Crown,
		KeyRound,
		LogIn,
		Sparkles,
		Ticket,
		X
	} from '@lucide/svelte';
	import { resolve } from '$app/paths';
	import { authStore } from '$runes/auth-sync.svelte';
	import { entitlements } from '$runes/entitlements.svelte';

	let codeInput = $state('');
	let redeeming = $state(false);
	let redeemErrorVi = $state<string | null>(null);
	let redeemSuccessVi = $state<string | null>(null);

	const isOpen = $derived(entitlements.upgradePrompt.open && entitlements.billingEnabled);
	const promptCtx = $derived(entitlements.upgradePrompt);

	const pricing = $derived(
		entitlements.plansConfig?.pricing ?? {
			currency: 'VND',
			proMonthlyVnd: 79000,
			proYearlyVnd: 590000,
			ultraLifetimeVnd: 1490000
		}
	);

	function formatVnd(amount: number): string {
		return `${Math.max(0, Math.round(amount)).toLocaleString('vi-VN')}₫`;
	}

	const defaultTitleVi = $derived(
		promptCtx.titleVi?.trim() ||
			(promptCtx.requiredTier === 'ultra'
				? 'Mở khóa đặc quyền Ultra Vĩnh viễn ∞'
				: 'Nâng cấp Duro Pro hoặc Ultra Vĩnh viễn')
	);

	const defaultDescVi = $derived(
		promptCtx.descVi?.trim() ||
			'Mở khóa không giới hạn thẻ FSRS v5, trọn bộ 14 đề JLPT/JFT, 18 báo DURO 新聞, dịch 5.000 ký tự và AI Sensei công suất cao.'
	);

	$effect(() => {
		if (isOpen) {
			redeemErrorVi = null;
			redeemSuccessVi = null;
			if (!entitlements.plansConfig) {
				void entitlements.fetchPlans().catch(() => {});
			}
		}
	});

	async function handleRedeem(e: SubmitEvent) {
		e.preventDefault();
		const clean = codeInput.trim();
		if (!clean || redeeming) return;
		redeeming = true;
		redeemErrorVi = null;
		redeemSuccessVi = null;
		try {
			const res = await entitlements.redeemCode(clean);
			redeemSuccessVi = res.messageVi || 'Đã kích hoạt mã nâng cấp thành công!';
			codeInput = '';
			setTimeout(() => {
				entitlements.closeUpgradeModal();
			}, 1100);
		} catch (err) {
			redeemErrorVi =
				err instanceof Error ? err.message : 'Mã kích hoạt không hợp lệ hoặc đã hết lượt sử dụng.';
		} finally {
			redeeming = false;
		}
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (isOpen && e.key === 'Escape') {
			e.preventDefault();
			entitlements.closeUpgradeModal();
		}
	}}
/>

{#if isOpen}
	<div class="no-print fixed inset-0 z-50 flex items-center justify-center p-4">
		<button
			type="button"
			onclick={() => entitlements.closeUpgradeModal()}
			aria-label="Đóng hộp thoại nâng cấp gói cước"
			class="fixed inset-0 bg-text-primary/40 backdrop-blur-[1px]"
		></button>

		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="upgrade-prompt-modal-title"
			data-testid="upgrade-prompt-modal"
			class="relative z-10 max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-border-strong bg-bg-surface p-5 shadow-2xl sm:p-6"
		>
			<!-- Header -->
			<div class="flex items-start justify-between gap-3 border-b border-border-default pb-4">
				<div class="flex items-start gap-3">
					<span
						class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-brand-yellow text-text-on-yellow shadow-2xs"
						aria-hidden="true"
					>
						{#if promptCtx.requiredTier === 'ultra'}
							<Crown class="h-5 w-5" strokeWidth={1.8} />
						{:else}
							<Sparkles class="h-5 w-5" strokeWidth={1.8} />
						{/if}
					</span>
					<div class="min-w-0">
						<h2 id="upgrade-prompt-modal-title" class="text-base font-extrabold text-text-primary sm:text-lg">
							{defaultTitleVi}
						</h2>
						<p class="mt-1 text-xs leading-relaxed text-text-secondary">
							{defaultDescVi}
						</p>
					</div>
				</div>

				<button
					type="button"
					onclick={() => entitlements.closeUpgradeModal()}
					aria-label="Đóng hộp thoại"
					class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-text-secondary hover:bg-bg-subtle hover:text-text-primary"
				>
					<X class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				</button>
			</div>

			<!-- Pro vs Ultra Comparison -->
			<div class="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
				<!-- Pro Card -->
				<div class="flex flex-col justify-between rounded-2xl border border-border-strong bg-bg-canvas p-4">
					<div>
						<div class="flex items-center justify-between gap-2">
							<span class="rounded-full bg-brand-yellow px-2.5 py-0.5 text-[11px] font-extrabold text-text-on-yellow">
								Duro Pro
							</span>
							<span class="text-[11px] font-bold text-brand-yellow-text">Tiết kiệm 38%/năm</span>
						</div>
						<p class="mt-2.5 text-xl font-extrabold text-text-primary">
							{formatVnd(pricing.proMonthlyVnd)}<span class="text-xs font-semibold text-text-secondary">/tháng</span>
						</p>
						<p class="text-xs font-semibold text-text-secondary">
							Hoặc {formatVnd(pricing.proYearlyVnd)}/năm
						</p>

						<ul class="mt-3 space-y-1.5 text-xs text-text-primary">
							<li class="flex items-start gap-1.5">
								<Check class="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={2} aria-hidden="true" />
								<span>Không giới hạn thẻ FSRS v5 &amp; Sổ tay</span>
							</li>
							<li class="flex items-start gap-1.5">
								<Check class="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={2} aria-hidden="true" />
								<span>Trọn bộ 14 đề JLPT/JFT, 18 báo &amp; 5.000 ký tự dịch</span>
							</li>
							<li class="flex items-start gap-1.5">
								<Check class="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={2} aria-hidden="true" />
								<span>120 AI Credits/ngày · 2.500 Credits/tháng (Cache 0 Credit)</span>
							</li>
						</ul>
					</div>
				</div>

				<!-- Ultra Lifetime Card -->
				<div class="flex flex-col justify-between rounded-2xl border-2 border-brand-yellow bg-bg-yellow-soft/65 p-4 text-text-on-yellow">
					<div>
						<div class="flex items-center justify-between gap-2">
							<span class="inline-flex items-center gap-1 rounded-full border-2 border-brand-yellow bg-bg-surface px-2.5 py-0.5 text-[11px] font-extrabold text-text-on-yellow">
								<Crown class="h-3 w-3" strokeWidth={2} aria-hidden="true" />
								<span>Ultra Vĩnh viễn ∞</span>
							</span>
							<span class="text-[11px] font-extrabold text-text-on-yellow">Trả 1 lần duy nhất</span>
						</div>
						<p class="mt-2.5 text-xl font-extrabold text-text-on-yellow">
							{formatVnd(pricing.ultraLifetimeVnd)}
						</p>
						<p class="text-xs font-semibold text-text-on-yellow/85">
							Không gia hạn hàng tháng · Mở khóa trọn đời
						</p>

						<ul class="mt-3 space-y-1.5 text-xs font-medium text-text-on-yellow">
							<li class="flex items-start gap-1.5">
								<Check class="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-on-yellow" strokeWidth={2.2} aria-hidden="true" />
								<span>Toàn bộ tính năng Pro vĩnh viễn mọi bản cập nhật</span>
							</li>
							<li class="flex items-start gap-1.5">
								<Check class="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-on-yellow" strokeWidth={2.2} aria-hidden="true" />
								<span>Hạn mức AI Fair-Use 2.500 Credits/tháng</span>
							</li>
							<li class="flex items-start gap-1.5">
								<KeyRound class="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-on-yellow" strokeWidth={2} aria-hidden="true" />
								<span>Độc quyền gắn khóa Gemini / Vertex BYOK dùng không giới hạn</span>
							</li>
						</ul>
					</div>
				</div>
			</div>

			<!-- Primary CTA to /pricing -->
			<div class="mt-4 flex flex-wrap items-center justify-between gap-2.5">
				<a
					href={resolve('/pricing')}
					onclick={() => entitlements.closeUpgradeModal()}
					class="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-brand-yellow px-5 py-2.5 text-sm font-extrabold text-text-on-yellow shadow-2xs transition-colors hover:bg-brand-yellow-hover active:bg-brand-yellow-active"
				>
					<span>Xem chi tiết bảng giá &amp; 8 nhóm tính năng</span>
					<ArrowRight class="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
				</a>
			</div>

			<!-- Inline Quick Redeem Code -->
			<div class="mt-4 rounded-2xl border border-border-default bg-bg-subtle p-4">
				<div class="flex items-center gap-1.5 text-xs font-extrabold text-text-primary">
					<Ticket class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					<span>Đã có mã kích hoạt (Redeem Code)? Nhập nhanh tại đây</span>
				</div>

				{#if authStore.status !== 'authenticated'}
					<div class="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
						<span>Vui lòng đăng nhập tài khoản Duro để kích hoạt mã nâng cấp.</span>
						<a
							href={resolve('/auth/login?returnTo=%2Fpricing')}
							onclick={() => entitlements.closeUpgradeModal()}
							class="inline-flex items-center gap-1 rounded-lg border border-brand-yellow bg-bg-yellow-soft px-3 py-1.5 text-xs font-extrabold text-text-on-yellow hover:bg-brand-yellow"
						>
							<LogIn class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
							<span>Đăng nhập ngay</span>
						</a>
					</div>
				{:else}
					<form onsubmit={handleRedeem} class="mt-2.5 flex flex-col gap-2 sm:flex-row">
						<input
							type="text"
							bind:value={codeInput}
							placeholder="VD: DURO-PRO-XXXXXX hoặc DURO-ULTRA-XXXXXX"
							aria-label="Mã kích hoạt gói nâng cấp"
							class="min-h-[40px] flex-1 rounded-xl border border-border-strong bg-bg-surface px-3 font-mono text-xs font-bold uppercase text-text-primary placeholder:font-sans placeholder:font-normal placeholder:normal-case placeholder:text-text-muted focus:border-brand-yellow focus:outline-none"
						/>
						<button
							type="submit"
							disabled={redeeming || !codeInput.trim()}
							class="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-xl border border-brand-yellow bg-bg-yellow-soft px-4 text-xs font-extrabold text-text-on-yellow transition-colors hover:bg-brand-yellow disabled:cursor-not-allowed disabled:opacity-50"
						>
							{redeeming ? 'Đang kích hoạt...' : 'Kích hoạt mã'}
						</button>
					</form>

					{#if redeemErrorVi}
						<p role="alert" class="mt-2 text-xs font-semibold text-error-fg">{redeemErrorVi}</p>
					{/if}
					{#if redeemSuccessVi}
						<p
							role="status"
							class="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-success-fg"
						>
							<CheckCircle2 class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
							<span>{redeemSuccessVi}</span>
						</p>
					{/if}
				{/if}
			</div>
		</div>
	</div>
{/if}
