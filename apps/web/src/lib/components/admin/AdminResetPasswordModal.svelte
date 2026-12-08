<script lang="ts">
	import { Check, Copy, Eye, EyeOff, KeyRound, Sparkles, X } from '@lucide/svelte';
	import { browser } from '$app/environment';
	import PasswordStrengthMeter from '$components/auth/PasswordStrengthMeter.svelte';
	import type { AdminResetPasswordRequest, AdminUserListItem } from '$types/contracts';

	interface Props {
		open: boolean;
		targetUser: AdminUserListItem | null;
		submitting?: boolean;
		errorVi?: string | null;
		onClose: () => void;
		onSubmit: (userId: string, payload: AdminResetPasswordRequest) => Promise<void> | void;
	}

	let {
		open,
		targetUser,
		submitting = false,
		errorVi = null,
		onClose,
		onSubmit
	}: Props = $props();

	let newPassword = $state('');
	let reasonVi = $state('');
	let showPassword = $state(false);
	let copied = $state(false);
	let localErrorVi = $state<string | null>(null);

	let pwInputEl = $state<HTMLInputElement | null>(null);
	let previousFocusEl: HTMLElement | null = null;
	let wasOpen = false;

	$effect(() => {
		if (!browser) return;
		if (open && !wasOpen) {
			wasOpen = true;
			newPassword = '';
			reasonVi = '';
			showPassword = false;
			copied = false;
			localErrorVi = null;
			previousFocusEl = document.activeElement as HTMLElement | null;
			queueMicrotask(() => {
				pwInputEl?.focus();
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

	function generateStrongPassword() {
		const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
		const lower = 'abcdefghijkmnopqrstuvwxyz';
		const digits = '23456789';
		const specials = '!@#$%*?';
		const all = upper + lower + digits + specials;
		const rnd = new Uint32Array(14);
		crypto.getRandomValues(rnd);
		const chars = [
			upper[rnd[0] % upper.length],
			lower[rnd[1] % lower.length],
			digits[rnd[2] % digits.length],
			specials[rnd[3] % specials.length]
		];
		for (let i = 4; i < 14; i += 1) {
			chars.push(all[rnd[i] % all.length]);
		}
		newPassword = chars.join('');
		showPassword = true;
		copied = false;
		localErrorVi = null;
	}

	async function copyPassword() {
		if (!newPassword || !browser || !navigator.clipboard) return;
		try {
			await navigator.clipboard.writeText(newPassword);
			copied = true;
		} catch {
			copied = false;
		}
	}

	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		if (!targetUser) return;
		localErrorVi = null;

		if (newPassword.length < 8) {
			localErrorVi = 'Mật khẩu mới phải có tối thiểu 8 ký tự.';
			return;
		}

		await onSubmit(targetUser.id, {
			newPassword,
			reasonVi: reasonVi.trim() || undefined
		});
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

{#if open && targetUser}
	<div class="no-print fixed inset-0 z-50 flex items-center justify-center p-4">
		<button
			type="button"
			onclick={() => {
				if (!submitting) onClose();
			}}
			aria-label="Đóng hộp thoại đặt lại mật khẩu"
			class="fixed inset-0 bg-text-primary/35 backdrop-blur-[1px]"
		></button>

		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="admin-reset-pw-title"
			data-testid="admin-reset-password-modal"
			class="relative z-10 max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-border-strong bg-bg-surface p-5 shadow-2xl"
		>
			<div class="flex items-center justify-between gap-3 border-b border-border-default pb-3.5">
				<div class="flex items-center gap-2.5">
					<span
						class="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-bg-yellow-soft text-text-on-yellow"
						aria-hidden="true"
					>
						<KeyRound class="h-4 w-4" />
					</span>
					<div class="min-w-0">
						<h2 id="admin-reset-pw-title" class="text-base font-extrabold text-text-primary">
							Đặt lại mật khẩu tài khoản
						</h2>
						<p class="truncate text-xs text-text-secondary">
							{targetUser.displayName} ({targetUser.email})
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
					<X class="h-4 w-4" aria-hidden="true" />
				</button>
			</div>

			<form onsubmit={handleSubmit} class="mt-4 space-y-3.5">
				{#if localErrorVi || errorVi}
					<div
						role="alert"
						class="rounded-xl border border-error-fg/30 bg-error-bg px-3.5 py-2.5 text-xs font-semibold text-error-fg"
					>
						{localErrorVi || errorVi}
					</div>
				{/if}

				<div class="rounded-xl border border-border-default bg-bg-subtle p-3 text-xs text-text-secondary">
					Sau khi đặt lại mật khẩu, toàn bộ phiên đăng nhập cũ của người dùng này sẽ được thu hồi ngay lập tức.
				</div>

				<div>
					<div class="mb-1 flex flex-wrap items-center justify-between gap-2">
						<label for="admin-reset-new-pw" class="text-xs font-bold text-text-primary">
							Mật khẩu mới
						</label>
						<div class="flex items-center gap-2.5">
							<button
								type="button"
								onclick={generateStrongPassword}
								class="inline-flex items-center gap-1 text-[11px] font-bold text-brand-yellow-text hover:underline"
							>
								<Sparkles class="h-3 w-3" aria-hidden="true" />
								<span>Sinh ngẫu nhiên</span>
							</button>

							{#if newPassword}
								<button
									type="button"
									onclick={copyPassword}
									class="inline-flex items-center gap-1 text-[11px] font-bold text-text-primary hover:underline"
								>
									{#if copied}
										<Check class="h-3 w-3 text-success-fg" aria-hidden="true" />
										<span class="text-success-fg">Đã chép</span>
									{:else}
										<Copy class="h-3 w-3" aria-hidden="true" />
										<span>Sao chép</span>
									{/if}
								</button>
							{/if}
						</div>
					</div>

					<div class="relative flex items-center">
						<input
							bind:this={pwInputEl}
							id="admin-reset-new-pw"
							data-testid="reset-password-input"
							type={showPassword ? 'text' : 'password'}
							required
							minlength={8}
							autocomplete="new-password"
							aria-describedby="admin-reset-pw-meter"
							bind:value={newPassword}
							placeholder="Nhập mật khẩu mới (>= 8 ký tự)..."
							class="min-h-[42px] w-full rounded-xl border border-border-strong bg-bg-canvas pr-11 pl-3 text-sm text-text-primary placeholder:text-text-muted focus:border-brand-yellow focus:shadow-[var(--shadow-focus-yellow)] focus:outline-none"
						/>
						<button
							type="button"
							onclick={() => (showPassword = !showPassword)}
							aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
							class="absolute right-1.5 inline-flex h-9 w-9 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-subtle hover:text-text-primary"
						>
							{#if showPassword}
								<EyeOff class="h-4 w-4" aria-hidden="true" />
							{:else}
								<Eye class="h-4 w-4" aria-hidden="true" />
							{/if}
						</button>
					</div>

					<PasswordStrengthMeter id="admin-reset-pw-meter" password={newPassword} />
				</div>

				<div>
					<label for="admin-reset-reason" class="mb-1 block text-xs font-bold text-text-primary">
						Lý do quản trị (ghi vào Nhật ký kiểm toán)
					</label>
					<input
						id="admin-reset-reason"
						data-testid="reset-password-reason-input"
						type="text"
						bind:value={reasonVi}
						placeholder="VD: Hỗ trợ học viên khôi phục quyền truy cập"
						class="min-h-[42px] w-full rounded-xl border border-border-strong bg-bg-canvas px-3 text-xs text-text-primary placeholder:text-text-muted focus:border-brand-yellow focus:outline-none"
					/>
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
						data-testid="reset-password-submit-btn"
						disabled={submitting}
						class="inline-flex min-h-[42px] items-center justify-center rounded-xl bg-brand-yellow px-4 text-xs font-extrabold text-text-on-yellow shadow-2xs transition-colors hover:bg-brand-yellow-hover active:bg-brand-yellow-active disabled:cursor-not-allowed disabled:border disabled:border-border-default disabled:bg-bg-subtle disabled:text-text-muted"
					>
						{submitting ? 'Đang cập nhật...' : 'Xác nhận đặt lại mật khẩu'}
					</button>
				</div>
			</form>
		</div>
	</div>
{/if}
