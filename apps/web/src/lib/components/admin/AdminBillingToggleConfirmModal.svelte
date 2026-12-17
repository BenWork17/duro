<script lang="ts">
	import { AlertTriangle, Crown, Sparkles, X } from '@lucide/svelte';
	import { browser } from '$app/environment';
	import type { AdminOverview } from '$types/contracts';

	interface Props {
		open: boolean;
		targetEnabled: boolean;
		overview: AdminOverview | null;
		submitting?: boolean;
		errorVi?: string | null;
		onClose: () => void;
		onConfirm: (targetEnabled: boolean, reasonVi: string) => Promise<void> | void;
	}

	let {
		open,
		targetEnabled,
		overview,
		submitting = false,
		errorVi = null,
		onClose,
		onConfirm
	}: Props = $props();

	let reasonVi = $state('');
	let localErrorVi = $state<string | null>(null);
	let reasonInputEl = $state<HTMLTextAreaElement | null>(null);
	let previousFocusEl: HTMLElement | null = null;
	let wasOpen = false;

	const planBreakdown = $derived(
		overview?.planBreakdown ?? {
			free: 0,
			proActive: 0,
			proExpired: 0,
			ultra: 0
		}
	);

	const quickChips = $derived(
		targetEnabled
			? [
					'Khởi chạy chính thức mô hình gói Free / Pro / Ultra',
					'Kết thúc giai đoạn mở miễn phí toàn hệ thống',
					'Kích hoạt giới hạn hạn mức AI & tính phí chuẩn'
				]
			: [
					'Mở miễn phí toàn web nhân dịp ra mắt / cộng đồng',
					'Chiến dịch ôn thi trước kỳ thi JLPT toàn quốc',
					'Tạm ngưng thu phí để bảo trì cổng nâng cấp'
				]
	);

	$effect(() => {
		if (!browser) return;
		if (open && !wasOpen) {
			wasOpen = true;
			reasonVi = '';
			localErrorVi = null;
			previousFocusEl = document.activeElement as HTMLElement | null;
			queueMicrotask(() => {
				reasonInputEl?.focus();
			});
		} else if (!open && wasOpen) {
			wasOpen = false;
			const toRestore = previousFocusEl;
			previousFocusEl = null;
			queueMicrotask(() => {
				toRestore?.focus?.();
			});
		}
	});

	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		localErrorVi = null;
		const cleanReason = reasonVi.trim();
		if (cleanReason.length < 4) {
			localErrorVi = 'Vui lòng nhập lý do tối thiểu 4 ký tự (hoặc bấm 1 gợi ý nhanh) để lưu Nhật ký Kiểm toán.';
			return;
		}
		await onConfirm(targetEnabled, cleanReason);
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (open && !submitting && e.key === 'Escape') {
			e.preventDefault();
			onClose();
		}
	}}
/>

{#if open}
	<div class="no-print fixed inset-0 z-50 flex items-center justify-center p-4">
		<button
			type="button"
			onclick={() => {
				if (!submitting) onClose();
			}}
			aria-label="Đóng hộp thoại xác nhận chuyển chế độ tính phí"
			class="fixed inset-0 bg-text-primary/40 backdrop-blur-[1px]"
		></button>

		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="billing-toggle-modal-title"
			data-testid="admin-billing-toggle-modal"
			class="relative z-10 w-full max-w-lg rounded-2xl border border-border-strong bg-bg-surface p-5 shadow-2xl"
		>
			<div class="flex items-start justify-between gap-3 border-b border-border-default pb-3.5">
				<div class="flex items-center gap-2.5">
					<span
						class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-yellow text-text-on-yellow"
						aria-hidden="true"
					>
						{#if targetEnabled}
							<Crown class="h-5 w-5" strokeWidth={1.8} />
						{:else}
							<Sparkles class="h-5 w-5" strokeWidth={1.8} />
						{/if}
					</span>
					<div>
						<h2 id="billing-toggle-modal-title" class="text-base font-extrabold text-text-primary">
							{targetEnabled
								? 'Xác nhận BẬT chế độ Tính phí (Free / Pro / Ultra)'
								: 'Xác nhận TẮT thu phí — Mở Miễn phí 100% Toàn Web'}
						</h2>
						<p class="text-xs text-text-secondary">
							Thay đổi có hiệu lực tức thì trên toàn hệ thống và được đồng bộ đa tab
						</p>
					</div>
				</div>

				<button
					type="button"
					disabled={submitting}
					onclick={onClose}
					aria-label="Đóng hộp thoại"
					class="inline-flex h-9 w-9 items-center justify-center rounded-xl text-text-secondary hover:bg-bg-subtle hover:text-text-primary"
				>
					<X class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				</button>
			</div>

			<form onsubmit={handleSubmit} class="mt-4 space-y-4">
				{#if localErrorVi || errorVi}
					<div
						role="alert"
						class="rounded-xl border border-error-fg/30 bg-error-bg px-3.5 py-2.5 text-xs font-semibold text-error-fg"
					>
						{localErrorVi || errorVi}
					</div>
				{/if}

				<!-- Affected Users Summary -->
				<div class="rounded-2xl border border-brand-yellow/60 bg-bg-yellow-tint/55 p-3.5 text-xs text-text-on-yellow">
					<div class="flex items-start gap-2">
						<AlertTriangle class="mt-0.5 h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						<div class="space-y-1.5">
							<p class="font-extrabold">Tác động trực tiếp lên nhóm người dùng hiện tại:</p>
							<div class="grid grid-cols-3 gap-2 pt-1">
								<div class="rounded-xl border border-border-default bg-bg-surface px-2.5 py-1.5 text-center">
									<p class="text-sm font-extrabold text-text-primary">{planBreakdown.free}</p>
									<p class="text-[10px] font-bold text-text-secondary">Tài khoản Free</p>
								</div>
								<div class="rounded-xl border border-brand-yellow bg-bg-yellow-soft px-2.5 py-1.5 text-center">
									<p class="text-sm font-extrabold text-text-on-yellow">{planBreakdown.proActive}</p>
									<p class="text-[10px] font-bold text-text-on-yellow">Pro hoạt động</p>
								</div>
								<div class="rounded-xl border border-brand-yellow bg-bg-surface px-2.5 py-1.5 text-center">
									<p class="text-sm font-extrabold text-text-primary">{planBreakdown.ultra}</p>
									<p class="text-[10px] font-bold text-brand-yellow-text">Ultra Vĩnh viễn ∞</p>
								</div>
							</div>
							<p class="pt-1 leading-relaxed font-medium">
								{#if targetEnabled}
									Tài khoản Free sẽ quay về giới hạn tiêu chuẩn (200 thẻ SRS, 8 AI Credits/ngày); toàn bộ thành viên Pro &amp; Ultra giữ nguyên toàn quyền mở khóa.
								{:else}
									Tất cả tài khoản (kể cả Free &amp; Khách) sẽ được mở toàn bộ tính năng Pro/Ultra. Quyền Pro &amp; Ultra trong cơ sở dữ liệu vẫn được bảo toàn nguyên vẹn.
								{/if}
							</p>
						</div>
					</div>
				</div>

				<!-- Reason Input & Quick Chips -->
				<div>
					<label for="billing-toggle-reason" class="mb-1 block text-xs font-bold text-text-primary">
						Lý do chuyển đổi (bắt buộc lưu vào Nhật ký Kiểm toán)
					</label>
					<textarea
						bind:this={reasonInputEl}
						id="billing-toggle-reason"
						data-testid="billing-toggle-reason-input"
						rows={2}
						required
						bind:value={reasonVi}
						placeholder="Nhập lý do rõ ràng cho thao tác chuyển chế độ Billing..."
						class="w-full rounded-xl border border-border-strong bg-bg-canvas p-3 text-xs text-text-primary placeholder:text-text-muted focus:border-brand-yellow focus:shadow-[var(--shadow-focus-yellow)] focus:outline-none"
					></textarea>

					<div class="mt-2 flex flex-wrap gap-1.5">
						{#each quickChips as chip (chip)}
							<button
								type="button"
								onclick={() => {
									reasonVi = chip;
									localErrorVi = null;
								}}
								class="rounded-full border border-border-default bg-bg-subtle px-2.5 py-1 text-[11px] font-semibold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow"
							>
								{chip}
							</button>
						{/each}
					</div>
				</div>

				<div class="flex flex-wrap items-center justify-end gap-2 border-t border-border-default pt-4">
					<button
						type="button"
						disabled={submitting}
						onclick={onClose}
						class="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-border-strong bg-bg-canvas px-4 text-xs font-bold text-text-primary hover:bg-bg-subtle"
					>
						Hủy bỏ
					</button>

					<button
						type="submit"
						data-testid="billing-toggle-confirm-btn"
						disabled={submitting}
						class="inline-flex min-h-[42px] items-center justify-center rounded-xl bg-brand-yellow px-4 text-xs font-extrabold text-text-on-yellow shadow-2xs transition-colors hover:bg-brand-yellow-hover active:bg-brand-yellow-active disabled:cursor-not-allowed disabled:opacity-55"
					>
						{submitting
							? 'Đang áp dụng...'
							: targetEnabled
								? 'Xác nhận BẬT chế độ Tính phí'
								: 'Xác nhận MỞ MIỄN PHÍ 100%'}
					</button>
				</div>
			</form>
		</div>
	</div>
{/if}
