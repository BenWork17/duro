<script lang="ts">
	import { Megaphone, Sparkles, Wrench, X } from '@lucide/svelte';
	import { authStore } from '$runes/auth-sync.svelte';
	import { entitlements } from '$runes/entitlements.svelte';

	const showMaintenance = $derived(entitlements.ready && Boolean(entitlements.data.maintenanceMode));
	const maintenanceText = $derived(
		entitlements.data.maintenanceMessageVi?.trim() ||
			'Hệ thống Duro đang trong chế độ bảo trì ngắn hạn. Dữ liệu cục bộ vẫn được bảo toàn.'
	);
</script>

{#if showMaintenance}
	<div
		role="alert"
		data-testid="maintenance-notice-banner"
		class="no-print border-b border-warning-fg/30 bg-warning-bg px-3 py-2 text-xs font-bold text-warning-fg sm:px-5"
	>
		<div class="mx-auto flex max-w-6xl items-center justify-between gap-2.5">
			<div class="flex min-w-0 items-center gap-2">
				<Wrench class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
				<p class="leading-snug">
					<span>{maintenanceText}</span>
					{#if authStore.isAdmin}
						<span class="ml-1.5 rounded-full border border-warning-fg/30 bg-bg-surface/80 px-2 py-0.5 text-[10px] font-extrabold text-warning-fg">
							Quản trị viên vẫn thao tác bình thường
						</span>
					{/if}
				</p>
			</div>
		</div>
	</div>
{/if}

{#if entitlements.showAnnouncementBanner}
	<div
		role="status"
		aria-live="polite"
		data-testid="global-announcement-banner"
		class="no-print border-b border-brand-yellow/60 bg-bg-yellow-tint px-3 py-2 text-xs font-semibold text-text-on-yellow sm:px-5"
	>
		<div class="mx-auto flex max-w-6xl items-center justify-between gap-2.5">
			<div class="flex min-w-0 items-center gap-2">
				<Megaphone class="h-3.5 w-3.5 shrink-0 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
				<p class="leading-snug">{entitlements.data.globalAnnouncementTextVi}</p>
			</div>
			<button
				type="button"
				onclick={() => entitlements.dismissAnnouncement()}
				aria-label="Đóng thông báo hệ thống"
				class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-text-on-yellow transition-colors hover:bg-brand-yellow/35"
			>
				<X class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
			</button>
		</div>
	</div>
{/if}

{#if entitlements.showFreeModeBanner}
	<div
		role="status"
		aria-live="polite"
		data-testid="free-mode-banner"
		class="no-print border-b border-brand-yellow/60 bg-bg-yellow-soft px-3 py-2 text-xs font-semibold text-text-on-yellow sm:px-5"
	>
		<div class="mx-auto flex max-w-6xl items-center justify-between gap-2.5">
			<div class="flex min-w-0 items-center gap-2">
				<Sparkles class="h-3.5 w-3.5 shrink-0 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
				<p class="leading-snug">{entitlements.data.freeModeBannerTextVi}</p>
			</div>
			<button
				type="button"
				data-testid="free-mode-banner-dismiss"
				onclick={() => entitlements.dismissBanner()}
				aria-label="Ẩn thông báo chế độ miễn phí"
				class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-text-on-yellow transition-colors hover:bg-brand-yellow/35"
			>
				<X class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
			</button>
		</div>
	</div>
{/if}
