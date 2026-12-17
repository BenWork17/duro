<script lang="ts">
	import {
		Ban,
		Check,
		Copy,
		Database,
		Megaphone,
		Plus,
		Save,
		Sliders,
		Sparkles,
		Ticket,
		Trash2,
		UserPlus,
		Wrench
	} from '@lucide/svelte';
	import { browser } from '$app/environment';
	import PlanBadge from '$components/billing/PlanBadge.svelte';
	import type {
		AdminBillingSettingsResponse,
		AdminCreateRedeemCodeRequest,
		AdminOverview,
		AdminUpdateBillingSettingsRequest,
		BillingSettings,
		PlanLimits,
		PlanTier,
		RedemptionCodeItem,
		TierPlansConfig
	} from '$types/contracts';

	interface Props {
		section: 'billing' | 'system';
		billingResponse: AdminBillingSettingsResponse | null;
		overview: AdminOverview | null;
		redeemCodes: RedemptionCodeItem[];
		loadingCodes?: boolean;
		onSaveSettings: (req: AdminUpdateBillingSettingsRequest) => Promise<void>;
		onCreateCode: (req: AdminCreateRedeemCodeRequest) => Promise<void>;
		onRevokeCode: (code: string) => Promise<void>;
		onPurgeAiCache: () => Promise<string>;
	}

	let {
		section,
		billingResponse,
		overview,
		redeemCodes,
		loadingCodes = false,
		onSaveSettings,
		onCreateCode,
		onRevokeCode,
		onPurgeAiCache
	}: Props = $props();

	// Editable System & Free-Mode state
	let freeModeBannerEnabled = $state(true);
	let freeModeBannerTextVi = $state('');
	let freeModeGlobalAiDailyCap = $state(40);
	let maintenanceMode = $state(false);
	let maintenanceMessageVi = $state('');
	let globalAnnouncementEnabled = $state(false);
	let globalAnnouncementTextVi = $state('');
	let registrationEnabled = $state(true);
	let systemReasonVi = $state('');
	let savingSystem = $state(false);
	let purgingCache = $state(false);
	let cacheMessageVi = $state<string | null>(null);

	// Editable Plan Limits & Pricing state
	let plansDraft = $state<TierPlansConfig | null>(null);
	let proMonthlyVnd = $state(79000);
	let proYearlyVnd = $state(590000);
	let ultraLifetimeVnd = $state(1490000);
	let supportEmail = $state('');
	let upgradeNoteVi = $state('');
	let pricingReasonVi = $state('');
	let savingPlans = $state(false);

	// Redeem code creation form state
	let newCodeTier = $state<PlanTier>('pro');
	let newCodeDurationDays = $state(30);
	let newCodeMaxUses = $state(1);
	let newCodeCustom = $state('');
	let newCodeNoteVi = $state('');
	let creatingCode = $state(false);
	let revokingCode = $state<string | null>(null);
	let copiedCode = $state<string | null>(null);
	let panelErrorVi = $state<string | null>(null);

	let lastHydratedVersion = -1;

	function cloneLimits(src: PlanLimits): PlanLimits {
		return { ...src };
	}

	function hydrateFromSettings(settings: BillingSettings, version: number) {
		lastHydratedVersion = version;
		freeModeBannerEnabled = settings.freeModeBannerEnabled;
		freeModeBannerTextVi = settings.freeModeBannerTextVi ?? '';
		freeModeGlobalAiDailyCap = settings.freeModeGlobalAiDailyCap ?? 40;
		maintenanceMode = settings.maintenanceMode;
		maintenanceMessageVi = settings.maintenanceMessageVi ?? '';
		globalAnnouncementEnabled = settings.globalAnnouncementEnabled;
		globalAnnouncementTextVi = settings.globalAnnouncementTextVi ?? '';
		registrationEnabled = settings.registrationEnabled;

		plansDraft = {
			guest: cloneLimits(settings.plans.guest),
			free: cloneLimits(settings.plans.free),
			pro: cloneLimits(settings.plans.pro),
			ultra: cloneLimits(settings.plans.ultra)
		};
		proMonthlyVnd = settings.pricing.proMonthlyVnd;
		proYearlyVnd = settings.pricing.proYearlyVnd;
		ultraLifetimeVnd = settings.pricing.ultraLifetimeVnd;
		supportEmail = settings.pricing.supportEmail ?? '';
		upgradeNoteVi = settings.pricing.upgradeNoteVi ?? '';
	}

	$effect(() => {
		if (billingResponse && billingResponse.configVersion !== lastHydratedVersion) {
			hydrateFromSettings(billingResponse.settings, billingResponse.configVersion);
		}
	});

	const TIER_KEYS: Array<{ key: keyof TierPlansConfig; labelVi: string }> = [
		{ key: 'guest', labelVi: 'Khách (Guest)' },
		{ key: 'free', labelVi: 'Free' },
		{ key: 'pro', labelVi: 'Pro' },
		{ key: 'ultra', labelVi: 'Ultra ∞' }
	];

	const LIMIT_FIELDS: Array<{ key: keyof PlanLimits; labelVi: string }> = [
		{ key: 'aiCreditsDaily', labelVi: 'AI Credits / ngày' },
		{ key: 'aiCreditsMonthly', labelVi: 'AI Credits / tháng' },
		{ key: 'maxSrsCards', labelVi: 'Thẻ SRS tối đa' },
		{ key: 'maxNotebooks', labelVi: 'Sổ tay tối đa' },
		{ key: 'maxTranslateChars', labelVi: 'Ký tự dịch tối đa' },
		{ key: 'kanjiPdfPagesDaily', labelVi: 'Trang PDF A4 / ngày' }
	];

	function estimateUsd(vnd: number): string {
		const usd = Math.max(0, Math.round((vnd / 25000) * 100) / 100);
		return `~$${usd.toFixed(2)}`;
	}

	function formatDateVi(iso?: string | null): string {
		if (!iso) return 'Không hết hạn';
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return '—';
		return d.toLocaleDateString('vi-VN', {
			day: '2-digit',
			month: '2-digit',
			year: 'numeric'
		});
	}

	async function handleSaveSystemControls(e: SubmitEvent) {
		e.preventDefault();
		if (savingSystem) return;
		savingSystem = true;
		panelErrorVi = null;
		try {
			await onSaveSettings({
				freeModeBannerEnabled,
				freeModeBannerTextVi: freeModeBannerTextVi.trim(),
				freeModeGlobalAiDailyCap: Math.max(1, Math.round(Number(freeModeGlobalAiDailyCap) || 40)),
				maintenanceMode,
				maintenanceMessageVi: maintenanceMessageVi.trim(),
				globalAnnouncementEnabled,
				globalAnnouncementTextVi: globalAnnouncementTextVi.trim(),
				registrationEnabled,
				reasonVi: systemReasonVi.trim() || 'Cập nhật cấu hình hệ thống & Free-Mode'
			});
			systemReasonVi = '';
		} catch (err) {
			panelErrorVi = err instanceof Error ? err.message : 'Không thể lưu cấu hình hệ thống.';
		} finally {
			savingSystem = false;
		}
	}

	async function handleSavePlansAndPricing(e: SubmitEvent) {
		e.preventDefault();
		if (!plansDraft || savingPlans) return;
		savingPlans = true;
		panelErrorVi = null;
		try {
			await onSaveSettings({
				plans: plansDraft,
				pricing: {
					currency: 'VND',
					proMonthlyVnd: Math.max(0, Math.round(Number(proMonthlyVnd) || 0)),
					proYearlyVnd: Math.max(0, Math.round(Number(proYearlyVnd) || 0)),
					ultraLifetimeVnd: Math.max(0, Math.round(Number(ultraLifetimeVnd) || 0)),
					supportEmail: supportEmail.trim() || undefined,
					upgradeNoteVi: upgradeNoteVi.trim() || undefined
				},
				reasonVi: pricingReasonVi.trim() || 'Cập nhật hạn mức gói cước & bảng giá'
			});
			pricingReasonVi = '';
		} catch (err) {
			panelErrorVi = err instanceof Error ? err.message : 'Không thể lưu cấu hình gói cước.';
		} finally {
			savingPlans = false;
		}
	}

	async function handleCreateRedeemCode(e: SubmitEvent) {
		e.preventDefault();
		if (creatingCode) return;
		creatingCode = true;
		panelErrorVi = null;
		try {
			await onCreateCode({
				code: newCodeCustom.trim() || undefined,
				planTier: newCodeTier === 'ultra' ? 'ultra' : 'pro',
				durationDays: newCodeTier === 'ultra' ? 0 : Math.max(1, Math.round(Number(newCodeDurationDays) || 30)),
				maxUses: Math.max(1, Math.round(Number(newCodeMaxUses) || 1)),
				noteVi: newCodeNoteVi.trim() || undefined
			});
			newCodeCustom = '';
			newCodeNoteVi = '';
		} catch (err) {
			panelErrorVi = err instanceof Error ? err.message : 'Không thể tạo mã kích hoạt.';
		} finally {
			creatingCode = false;
		}
	}

	async function handleRevoke(code: string) {
		if (revokingCode) return;
		revokingCode = code;
		panelErrorVi = null;
		try {
			await onRevokeCode(code);
		} catch (err) {
			panelErrorVi = err instanceof Error ? err.message : 'Không thể thu hồi mã kích hoạt.';
		} finally {
			revokingCode = null;
		}
	}

	async function handleCopyCode(code: string) {
		if (!browser || !navigator.clipboard) return;
		try {
			await navigator.clipboard.writeText(code);
			copiedCode = code;
			setTimeout(() => {
				if (copiedCode === code) copiedCode = null;
			}, 1600);
		} catch {
			// Ignore clipboard block
		}
	}

	async function handlePurgeCacheClick() {
		if (purgingCache) return;
		purgingCache = true;
		cacheMessageVi = null;
		panelErrorVi = null;
		try {
			cacheMessageVi = await onPurgeAiCache();
		} catch (err) {
			panelErrorVi = err instanceof Error ? err.message : 'Không thể xóa bộ nhớ đệm AI.';
		} finally {
			purgingCache = false;
		}
	}
</script>

<div class="space-y-5">
	{#if panelErrorVi}
		<div
			role="alert"
			class="rounded-2xl border border-error-fg/30 bg-error-bg px-4 py-3 text-xs font-semibold text-error-fg"
		>
			{panelErrorVi}
		</div>
	{/if}

	{#if section === 'billing'}
		<!-- 1. Plan Limits & Pricing Editor -->
		<form
			onsubmit={handleSavePlansAndPricing}
			data-testid="admin-plan-limits-form"
			class="space-y-4 rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]"
		>
			<div class="flex flex-wrap items-center justify-between gap-2">
				<div class="flex items-center gap-2">
					<Sliders class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					<div>
						<h2 class="text-sm font-extrabold text-text-primary">
							Cấu hình Hạn mức 4 Tầng (Guest / Free / Pro / Ultra ∞) &amp; Bảng giá
						</h2>
						<p class="text-xs text-text-secondary">
							Nhập <code class="rounded bg-bg-subtle px-1 font-mono font-bold text-text-primary">-1</code> cho các ô Không giới hạn. Mọi thay đổi được ghi vào Nhật ký Kiểm toán.
						</p>
					</div>
				</div>
			</div>

			{#if plansDraft}
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<div
					role="region"
					aria-label="Bảng chỉnh sửa hạn mức các gói cước"
					tabindex="0"
					class="overflow-x-auto rounded-xl border border-border-default"
				>
					<table class="w-full min-w-[620px] border-collapse text-left text-xs">
						<thead>
							<tr class="border-b border-border-default bg-bg-subtle text-[11px] font-extrabold text-text-secondary uppercase">
								<th scope="col" class="px-3.5 py-2.5">Chỉ số hạn mức</th>
								{#each TIER_KEYS as tier (tier.key)}
									<th scope="col" class="px-3 py-2.5 text-center">{tier.labelVi}</th>
								{/each}
							</tr>
						</thead>
						<tbody class="divide-y divide-border-default">
							{#each LIMIT_FIELDS as field (field.key)}
								<tr class="hover:bg-bg-canvas/70">
									<td class="px-3.5 py-2.5 font-bold text-text-primary">{field.labelVi}</td>
									{#each TIER_KEYS as tier (tier.key)}
										<td class="px-2.5 py-2 text-center">
											<input
												type="number"
												aria-label="{field.labelVi} — {tier.labelVi}"
												bind:value={plansDraft[tier.key][field.key]}
												class="w-24 rounded-lg border border-border-strong bg-bg-canvas px-2 py-1.5 text-center font-mono text-xs font-bold text-text-primary focus:border-brand-yellow focus:outline-none"
											/>
										</td>
									{/each}
								</tr>
							{/each}
						</tbody>
					</table>
				</div>

				<!-- Pricing VND / USD Preview -->
				<div class="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-3">
					<div>
						<label for="admin-price-pro-mo" class="mb-1 block text-xs font-bold text-text-primary">
							Pro Tháng (VND) <span class="font-normal text-text-muted">({estimateUsd(proMonthlyVnd)})</span>
						</label>
						<input
							id="admin-price-pro-mo"
							type="number"
							min="0"
							step="1000"
							bind:value={proMonthlyVnd}
							class="min-h-[40px] w-full rounded-xl border border-border-strong bg-bg-canvas px-3 font-mono text-xs font-bold text-text-primary focus:border-brand-yellow focus:outline-none"
						/>
					</div>

					<div>
						<label for="admin-price-pro-yr" class="mb-1 block text-xs font-bold text-text-primary">
							Pro Năm (VND) <span class="font-normal text-text-muted">({estimateUsd(proYearlyVnd)})</span>
						</label>
						<input
							id="admin-price-pro-yr"
							type="number"
							min="0"
							step="1000"
							bind:value={proYearlyVnd}
							class="min-h-[40px] w-full rounded-xl border border-border-strong bg-bg-canvas px-3 font-mono text-xs font-bold text-text-primary focus:border-brand-yellow focus:outline-none"
						/>
					</div>

					<div>
						<label for="admin-price-ultra" class="mb-1 block text-xs font-bold text-text-primary">
							Ultra Vĩnh viễn (VND) <span class="font-normal text-text-muted">({estimateUsd(ultraLifetimeVnd)})</span>
						</label>
						<input
							id="admin-price-ultra"
							type="number"
							min="0"
							step="1000"
							bind:value={ultraLifetimeVnd}
							class="min-h-[40px] w-full rounded-xl border border-border-strong bg-bg-canvas px-3 font-mono text-xs font-bold text-text-primary focus:border-brand-yellow focus:outline-none"
						/>
					</div>
				</div>

				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<div>
						<label for="admin-support-email" class="mb-1 block text-xs font-bold text-text-secondary">
							Email hỗ trợ nâng cấp
						</label>
						<input
							id="admin-support-email"
							type="email"
							bind:value={supportEmail}
							placeholder="support@duro.app"
							class="min-h-[40px] w-full rounded-xl border border-border-strong bg-bg-canvas px-3 text-xs font-semibold text-text-primary focus:border-brand-yellow focus:outline-none"
						/>
					</div>
					<div>
						<label for="admin-pricing-reason" class="mb-1 block text-xs font-bold text-text-secondary">
							Ghi chú kiểm toán (tùy chọn)
						</label>
						<input
							id="admin-pricing-reason"
							type="text"
							bind:value={pricingReasonVi}
							placeholder="VD: Điều chỉnh hạn mức AI mùa thi JLPT tháng 12"
							class="min-h-[40px] w-full rounded-xl border border-border-strong bg-bg-canvas px-3 text-xs text-text-primary focus:border-brand-yellow focus:outline-none"
						/>
					</div>
				</div>

				<div class="flex justify-end border-t border-border-default pt-3">
					<button
						type="submit"
						data-testid="admin-save-plans-btn"
						disabled={savingPlans}
						class="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs font-extrabold text-text-on-yellow shadow-2xs transition-colors hover:bg-brand-yellow-hover disabled:cursor-not-allowed disabled:opacity-55"
					>
						<Save class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
						<span>{savingPlans ? 'Đang lưu cấu hình...' : 'Lưu Hạn mức & Bảng giá'}</span>
					</button>
				</div>
			{/if}
		</form>

		<!-- 2. Redemption Codes Manager -->
		<section
			data-testid="admin-redeem-codes-section"
			class="space-y-4 rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]"
		>
			<div class="flex items-center gap-2">
				<Ticket class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				<div>
					<h2 class="text-sm font-extrabold text-text-primary">
						Quản lý Mã kích hoạt Gói (Redemption Codes)
					</h2>
					<p class="text-xs text-text-secondary">
						Tạo mã Pro (30 / 180 / 365 ngày) hoặc Ultra Vĩnh viễn ∞ để cấp cho học viên, đối tác hoặc sự kiện.
					</p>
				</div>
			</div>

			<form
				onsubmit={handleCreateRedeemCode}
				class="grid grid-cols-1 gap-3 rounded-2xl border border-border-default bg-bg-canvas p-4 sm:grid-cols-2 lg:grid-cols-6"
			>
				<div>
					<label for="redeem-tier" class="mb-1 block text-[11px] font-bold text-text-secondary">
						Loại gói
					</label>
					<select
						id="redeem-tier"
						data-testid="admin-code-tier-select"
						bind:value={newCodeTier}
						class="min-h-[40px] w-full rounded-xl border border-border-strong bg-bg-surface px-2.5 text-xs font-bold text-text-primary focus:border-brand-yellow focus:outline-none"
					>
						<option value="pro">Pro (Có thời hạn)</option>
						<option value="ultra">Ultra Vĩnh viễn ∞</option>
					</select>
				</div>

				<div>
					<label for="redeem-duration" class="mb-1 block text-[11px] font-bold text-text-secondary">
						Thời hạn Pro
					</label>
					{#if newCodeTier === 'ultra'}
						<div class="flex min-h-[40px] items-center rounded-xl border border-border-default bg-bg-subtle px-3 text-xs font-extrabold text-brand-yellow-text">
							Vĩnh viễn ∞
						</div>
					{:else}
						<select
							id="redeem-duration"
							bind:value={newCodeDurationDays}
							class="min-h-[40px] w-full rounded-xl border border-border-strong bg-bg-surface px-2.5 text-xs font-bold text-text-primary focus:border-brand-yellow focus:outline-none"
						>
							<option value={30}>30 ngày (1 tháng)</option>
							<option value={180}>180 ngày (6 tháng)</option>
							<option value={365}>365 ngày (1 năm)</option>
						</select>
					{/if}
				</div>

				<div>
					<label for="redeem-max-uses" class="mb-1 block text-[11px] font-bold text-text-secondary">
						Số lượt dùng tối đa
					</label>
					<input
						id="redeem-max-uses"
						type="number"
						min="1"
						max="10000"
						bind:value={newCodeMaxUses}
						class="min-h-[40px] w-full rounded-xl border border-border-strong bg-bg-surface px-3 text-xs font-bold text-text-primary focus:border-brand-yellow focus:outline-none"
					/>
				</div>

				<div>
					<label for="redeem-custom-code" class="mb-1 block text-[11px] font-bold text-text-secondary">
						Mã tùy chỉnh (để trống = tự sinh)
					</label>
					<input
						id="redeem-custom-code"
						type="text"
						bind:value={newCodeCustom}
						placeholder="DURO-VIP-2026"
						class="min-h-[40px] w-full rounded-xl border border-border-strong bg-bg-surface px-3 font-mono text-xs font-bold uppercase text-text-primary placeholder:font-sans placeholder:font-normal placeholder:normal-case placeholder:text-text-muted focus:border-brand-yellow focus:outline-none"
					/>
				</div>

				<div>
					<label for="redeem-note" class="mb-1 block text-[11px] font-bold text-text-secondary">
						Ghi chú chiến dịch
					</label>
					<input
						id="redeem-note"
						type="text"
						bind:value={newCodeNoteVi}
						placeholder="VD: Quà tặng lớp N3"
						class="min-h-[40px] w-full rounded-xl border border-border-strong bg-bg-surface px-3 text-xs text-text-primary focus:border-brand-yellow focus:outline-none"
					/>
				</div>

				<div class="flex items-end">
					<button
						type="submit"
						data-testid="admin-create-code-btn"
						disabled={creatingCode}
						class="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-brand-yellow px-3.5 text-xs font-extrabold text-text-on-yellow transition-colors hover:bg-brand-yellow-hover disabled:opacity-55"
					>
						<Plus class="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
						<span>{creatingCode ? 'Đang tạo...' : 'Tạo mã'}</span>
					</button>
				</div>
			</form>

			{#if loadingCodes && redeemCodes.length === 0}
				<div class="h-24 animate-pulse rounded-xl bg-bg-subtle" aria-hidden="true"></div>
			{:else if redeemCodes.length === 0}
				<p class="rounded-xl border border-dashed border-border-strong bg-bg-canvas p-5 text-center text-xs text-text-secondary">
					Chưa có mã kích hoạt nào. Hãy tạo mã Pro hoặc Ultra đầu tiên ở biểu mẫu trên.
				</p>
			{:else}
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<div
					role="region"
					aria-label="Danh sách mã kích hoạt nâng cấp"
					tabindex="0"
					class="overflow-x-auto rounded-xl border border-border-default"
				>
					<table class="w-full min-w-[640px] border-collapse text-left text-xs">
						<thead>
							<tr class="border-b border-border-default bg-bg-subtle text-[11px] font-extrabold text-text-secondary uppercase">
								<th scope="col" class="px-3.5 py-2.5">Mã kích hoạt</th>
								<th scope="col" class="px-3 py-2.5">Gói &amp; Thời hạn</th>
								<th scope="col" class="px-3 py-2.5">Lượt dùng</th>
								<th scope="col" class="px-3 py-2.5">Ghi chú &amp; Trạng thái</th>
								<th scope="col" class="px-3.5 py-2.5 text-right">Thao tác</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-border-default">
							{#each redeemCodes as item (item.code)}
								{@const isRevoked = Boolean(item.revokedAt)}
								{@const isDepleted = item.usedCount >= item.maxUses}
								<tr data-testid="admin-redeem-code-row" class="hover:bg-bg-canvas/75">
									<td class="px-3.5 py-2.5 font-mono text-xs font-extrabold text-text-primary">
										{item.code}
									</td>
									<td class="px-3 py-2.5">
										<div class="flex items-center gap-1.5">
											<PlanBadge tier={item.planTier} />
											<span class="text-[11px] font-semibold text-text-secondary">
												{item.planTier === 'ultra' ? 'Vĩnh viễn' : `${item.durationDays} ngày`}
											</span>
										</div>
									</td>
									<td class="px-3 py-2.5 font-bold text-text-primary">
										{item.usedCount} / {item.maxUses}
									</td>
									<td class="px-3 py-2.5">
										<div class="flex flex-wrap items-center gap-1.5">
											{#if isRevoked}
												<span class="rounded-full bg-error-bg px-2 py-0.5 text-[10px] font-extrabold text-error-fg">
													Đã thu hồi
												</span>
											{:else if isDepleted}
												<span class="rounded-full bg-bg-subtle px-2 py-0.5 text-[10px] font-bold text-text-secondary">
													Đã dùng hết
												</span>
											{:else}
												<span class="rounded-full border border-brand-yellow/60 bg-bg-yellow-tint px-2 py-0.5 text-[10px] font-extrabold text-text-on-yellow">
													Còn hiệu lực
												</span>
											{/if}
											{#if item.noteVi}
												<span class="text-xs text-text-secondary">{item.noteVi}</span>
											{/if}
										</div>
										<p class="mt-0.5 text-[10px] text-text-muted">
											Tạo ngày {formatDateVi(item.createdAt)} bởi {item.createdBy || 'Admin'}
										</p>
									</td>
									<td class="px-3.5 py-2.5 text-right">
										<div class="inline-flex items-center gap-1.5">
											<button
												type="button"
												onclick={() => void handleCopyCode(item.code)}
												class="inline-flex items-center gap-1 rounded-lg border border-border-strong bg-bg-canvas px-2.5 py-1.5 text-[11px] font-bold text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft"
											>
												{#if copiedCode === item.code}
													<Check class="h-3 w-3 text-success-fg" aria-hidden="true" />
													<span>Đã chép</span>
												{:else}
													<Copy class="h-3 w-3" aria-hidden="true" />
													<span>Sao chép</span>
												{/if}
											</button>

											{#if !isRevoked}
												<button
													type="button"
													disabled={revokingCode === item.code}
													onclick={() => void handleRevoke(item.code)}
													class="inline-flex items-center gap-1 rounded-lg border border-error-fg/30 bg-error-bg px-2.5 py-1.5 text-[11px] font-bold text-error-fg hover:bg-error-fg hover:text-bg-surface disabled:opacity-50"
												>
													<Ban class="h-3 w-3" aria-hidden="true" />
													<span>Thu hồi</span>
												</button>
											{/if}
										</div>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</section>
	{:else}
		<!-- System & AI Controls Tab -->
		<form
			onsubmit={handleSaveSystemControls}
			data-testid="admin-system-controls-form"
			class="space-y-4 rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]"
		>
			<div class="flex items-center gap-2">
				<Wrench class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				<div>
					<h2 class="text-sm font-extrabold text-text-primary">
						Điều khiển Free-Mode, Bảo trì, Thông báo Toàn cục &amp; Đăng ký mới
					</h2>
					<p class="text-xs text-text-secondary">
						Quản lý tức thì thông điệp hiển thị cho toàn bộ học viên và giới hạn bảo vệ chi phí AI.
					</p>
				</div>
			</div>

			<div class="divide-y divide-border-default">
				<!-- Free-Mode Banner + Global AI Cap -->
				<div class="space-y-3 py-3.5 first:pt-0">
					<div class="flex flex-wrap items-center justify-between gap-3">
						<div>
							<p class="flex items-center gap-1.5 text-xs font-extrabold text-text-primary">
								<Sparkles class="h-3.5 w-3.5 text-brand-yellow-text" aria-hidden="true" />
								<span>Banner Chế độ Miễn phí (chỉ hiện khi Billing đang TẮT)</span>
							</p>
							<p class="text-[11px] text-text-secondary">
								Hiển thị thanh vàng ấm gọn nhẹ dưới thanh tìm kiếm thông báo toàn bộ tính năng đang mở miễn phí.
							</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={freeModeBannerEnabled}
							onclick={() => (freeModeBannerEnabled = !freeModeBannerEnabled)}
							class="shrink-0 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition-colors {freeModeBannerEnabled
								? 'bg-brand-yellow text-text-on-yellow'
								: 'border border-border-strong bg-bg-subtle text-text-secondary'}"
						>
							{freeModeBannerEnabled ? 'ĐANG BẬT' : 'ĐANG TẮT'}
						</button>
					</div>

					<div class="grid grid-cols-1 gap-3 md:grid-cols-3">
						<div class="md:col-span-2">
							<label for="sys-free-banner-text" class="mb-1 block text-[11px] font-bold text-text-secondary">
								Nội dung Banner Free-Mode
							</label>
							<input
								id="sys-free-banner-text"
								type="text"
								bind:value={freeModeBannerTextVi}
								class="min-h-[40px] w-full rounded-xl border border-border-strong bg-bg-canvas px-3 text-xs text-text-primary focus:border-brand-yellow focus:outline-none"
							/>
						</div>
						<div>
							<label for="sys-free-ai-cap" class="mb-1 block text-[11px] font-bold text-text-secondary">
								Trần AI/người/ngày khi Free-Mode
							</label>
							<input
								id="sys-free-ai-cap"
								type="number"
								min="1"
								max="5000"
								bind:value={freeModeGlobalAiDailyCap}
								class="min-h-[40px] w-full rounded-xl border border-border-strong bg-bg-canvas px-3 font-mono text-xs font-bold text-text-primary focus:border-brand-yellow focus:outline-none"
							/>
						</div>
					</div>
				</div>

				<!-- Global Announcement -->
				<div class="space-y-3 py-3.5">
					<div class="flex flex-wrap items-center justify-between gap-3">
						<div>
							<p class="flex items-center gap-1.5 text-xs font-extrabold text-text-primary">
								<Megaphone class="h-3.5 w-3.5 text-brand-yellow-text" aria-hidden="true" />
								<span>Thông báo Toàn hệ thống (Global Announcement)</span>
							</p>
							<p class="text-[11px] text-text-secondary">
								Phát thông báo lịch thi JLPT, cập nhật bộ đề mới hoặc tin quan trọng tới mọi người dùng.
							</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={globalAnnouncementEnabled}
							onclick={() => (globalAnnouncementEnabled = !globalAnnouncementEnabled)}
							class="shrink-0 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition-colors {globalAnnouncementEnabled
								? 'bg-brand-yellow text-text-on-yellow'
								: 'border border-border-strong bg-bg-subtle text-text-secondary'}"
						>
							{globalAnnouncementEnabled ? 'ĐANG BẬT' : 'ĐANG TẮT'}
						</button>
					</div>

					<div>
						<label for="sys-announcement-text" class="mb-1 block text-[11px] font-bold text-text-secondary">
							Nội dung Thông báo Toàn cục
						</label>
						<input
							id="sys-announcement-text"
							type="text"
							bind:value={globalAnnouncementTextVi}
							placeholder="VD: Đã bổ sung thêm 8 đề thi thử JLPT N5–N1 mới cho kỳ thi sắp tới!"
							class="min-h-[40px] w-full rounded-xl border border-border-strong bg-bg-canvas px-3 text-xs text-text-primary focus:border-brand-yellow focus:outline-none"
						/>
					</div>
				</div>

				<!-- Maintenance Mode -->
				<div class="space-y-3 py-3.5">
					<div class="flex flex-wrap items-center justify-between gap-3">
						<div>
							<p class="flex items-center gap-1.5 text-xs font-extrabold text-text-primary">
								<Wrench class="h-3.5 w-3.5 text-warning-fg" aria-hidden="true" />
								<span>Chế độ Bảo trì Hệ thống (Maintenance Mode)</span>
							</p>
							<p class="text-[11px] text-text-secondary">
								Hiển thị thanh cảnh báo bảo trì nổi bật trên toàn web (Quản trị viên vẫn truy cập &amp; vận hành bình thường).
							</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={maintenanceMode}
							onclick={() => (maintenanceMode = !maintenanceMode)}
							class="shrink-0 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition-colors {maintenanceMode
								? 'bg-warning-fg text-bg-surface'
								: 'border border-border-strong bg-bg-subtle text-text-secondary'}"
						>
							{maintenanceMode ? 'ĐANG BẢO TRÌ' : 'HOẠT ĐỘNG'}
						</button>
					</div>

					<div>
						<label for="sys-maintenance-msg" class="mb-1 block text-[11px] font-bold text-text-secondary">
							Thông điệp bảo trì hiển thị cho người dùng
						</label>
						<input
							id="sys-maintenance-msg"
							type="text"
							bind:value={maintenanceMessageVi}
							placeholder="VD: Duro đang nâng cấp máy chủ dữ liệu trong 10 phút..."
							class="min-h-[40px] w-full rounded-xl border border-border-strong bg-bg-canvas px-3 text-xs text-text-primary focus:border-brand-yellow focus:outline-none"
						/>
					</div>
				</div>

				<!-- Registration Enabled -->
				<div class="flex flex-wrap items-center justify-between gap-3 py-3.5 last:pb-0">
					<div>
						<p class="flex items-center gap-1.5 text-xs font-extrabold text-text-primary">
							<UserPlus class="h-3.5 w-3.5 text-brand-yellow-text" aria-hidden="true" />
							<span>Cho phép đăng ký tài khoản mới</span>
						</p>
						<p class="text-[11px] text-text-secondary">
							Tắt tạm thời nếu cần đóng cổng đăng ký mới trong lúc kiểm tra bảo mật hoặc sự kiện nội bộ.
						</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={registrationEnabled}
						onclick={() => (registrationEnabled = !registrationEnabled)}
						class="shrink-0 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition-colors {registrationEnabled
							? 'bg-brand-yellow text-text-on-yellow'
							: 'border border-border-strong bg-bg-subtle text-text-secondary'}"
					>
						{registrationEnabled ? 'ĐANG MỞ' : 'TẠM ĐÓNG'}
					</button>
				</div>
			</div>

			<div class="flex flex-col gap-3 border-t border-border-default pt-4 sm:flex-row sm:items-end sm:justify-between">
				<div class="flex-1">
					<label for="sys-audit-reason" class="mb-1 block text-[11px] font-bold text-text-secondary">
						Lý do thay đổi cấu hình (ghi Nhật ký Kiểm toán)
					</label>
					<input
						id="sys-audit-reason"
						type="text"
						bind:value={systemReasonVi}
						placeholder="VD: Bật thông báo đợt thi thử JLPT mới"
						class="min-h-[40px] w-full max-w-md rounded-xl border border-border-strong bg-bg-canvas px-3 text-xs text-text-primary focus:border-brand-yellow focus:outline-none"
					/>
				</div>

				<button
					type="submit"
					data-testid="admin-save-system-btn"
					disabled={savingSystem}
					class="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs font-extrabold text-text-on-yellow shadow-2xs transition-colors hover:bg-brand-yellow-hover disabled:opacity-55"
				>
					<Save class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
					<span>{savingSystem ? 'Đang lưu...' : 'Lưu Cấu hình Hệ thống'}</span>
				</button>
			</div>
		</form>

		<!-- AI Backend Status & Cache Purge Card -->
		<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
			<div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
				<div class="space-y-1">
					<div class="flex items-center gap-2">
						<Database class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						<h2 class="text-sm font-extrabold text-text-primary">
							Bộ nhớ đệm AI Sensei &amp; Thống kê Credit
						</h2>
					</div>
					<p class="text-xs text-text-secondary">
						Backend AI hiện tại: <strong class="font-mono text-text-primary">{overview?.aiBackendMode || 'local_demo'}</strong> ·
						Bản ghi Cache: <strong class="text-text-primary">{(overview?.aiCacheEntries ?? 0).toLocaleString('vi-VN')}</strong> ·
						AI Credits tháng này: <strong class="text-text-primary">{(overview?.aiCreditsMonthTotal ?? 0).toLocaleString('vi-VN')}</strong>
					</p>
				</div>

				<button
					type="button"
					data-testid="admin-purge-ai-cache-btn"
					disabled={purgingCache}
					onclick={() => void handlePurgeCacheClick()}
					class="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-error-fg/30 bg-error-bg px-4 py-2 text-xs font-extrabold text-error-fg transition-colors hover:bg-error-fg hover:text-bg-surface disabled:opacity-55"
				>
					<Trash2 class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
					<span>{purgingCache ? 'Đang xóa Cache...' : 'Xóa sạch AI Cache'}</span>
				</button>
			</div>

			{#if cacheMessageVi}
				<p
					role="status"
					class="mt-3 rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3.5 py-2 text-xs font-bold text-text-on-yellow"
				>
					{cacheMessageVi}
				</p>
			{/if}
		</section>
	{/if}
</div>
