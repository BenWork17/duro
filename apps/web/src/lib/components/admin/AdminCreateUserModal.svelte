<script lang="ts">
	import { Check, Copy, Eye, EyeOff, Sparkles, UserPlus, X } from '@lucide/svelte';
	import { browser } from '$app/environment';
	import PasswordStrengthMeter from '$components/auth/PasswordStrengthMeter.svelte';
	import type { AdminCreateUserRequest, JlptLevel, UserRole } from '$types/contracts';

	interface Props {
		open: boolean;
		submitting?: boolean;
		errorVi?: string | null;
		onClose: () => void;
		onSubmit: (payload: AdminCreateUserRequest) => Promise<void> | void;
	}

	let {
		open,
		submitting = false,
		errorVi = null,
		onClose,
		onSubmit
	}: Props = $props();

	let displayName = $state('');
	let email = $state('');
	let password = $state('');
	let role = $state<UserRole>('user');
	let targetJlptLevel = $state<JlptLevel>('N3');
	let showPassword = $state(false);
	let copied = $state(false);
	let localValidationVi = $state<string | null>(null);

	let nameInputEl = $state<HTMLInputElement | null>(null);
	let previousFocusEl: HTMLElement | null = null;
	let wasOpen = false;

	$effect(() => {
		if (!browser) return;
		if (open && !wasOpen) {
			wasOpen = true;
			displayName = '';
			email = '';
			password = '';
			role = 'user';
			targetJlptLevel = 'N3';
			showPassword = false;
			copied = false;
			localValidationVi = null;
			previousFocusEl = document.activeElement as HTMLElement | null;
			queueMicrotask(() => {
				nameInputEl?.focus();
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
		const rnd = new Uint32Array(28);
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
		// Fisher-Yates shuffle using CSPRNG so character classes aren't predictably ordered
		for (let i = chars.length - 1; i > 0; i -= 1) {
			const j = rnd[14 + i] % (i + 1);
			const tmp = chars[i];
			chars[i] = chars[j];
			chars[j] = tmp;
		}
		password = chars.join('');
		showPassword = true;
		copied = false;
		localValidationVi = null;
	}

	async function copyPassword() {
		if (!password || !browser || !navigator.clipboard) return;
		try {
			await navigator.clipboard.writeText(password);
			copied = true;
			setTimeout(() => {
				copied = false;
			}, 1800);
		} catch {
			copied = false;
		}
	}

	async function handleFormSubmit(e: SubmitEvent) {
		e.preventDefault();
		localValidationVi = null;

		const cleanName = displayName.trim();
		const cleanEmail = email.trim().toLowerCase();
		if (cleanName.length < 2) {
			localValidationVi = 'Họ tên hiển thị cần có tối thiểu 2 ký tự.';
			return;
		}
		if (!cleanEmail || !cleanEmail.includes('@')) {
			localValidationVi = 'Địa chỉ email không hợp lệ.';
			return;
		}
		if (password.length < 8) {
			localValidationVi = 'Mật khẩu khởi tạo phải có tối thiểu 8 ký tự.';
			return;
		}

		await onSubmit({
			displayName: cleanName,
			email: cleanEmail,
			password,
			role,
			targetJlptLevel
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

{#if open}
	<div class="no-print fixed inset-0 z-50 flex items-center justify-center p-4">
		<button
			type="button"
			onclick={() => {
				if (!submitting) onClose();
			}}
			aria-label="Đóng hộp thoại tạo người dùng mới"
			class="fixed inset-0 bg-text-primary/35 backdrop-blur-[1px]"
		></button>

		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="admin-create-user-title"
			data-testid="admin-create-user-modal"
			class="relative z-10 max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border-strong bg-bg-surface p-5 shadow-2xl"
		>
			<div class="flex items-center justify-between gap-3 border-b border-border-default pb-3.5">
				<div class="flex items-center gap-2.5">
					<span
						class="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-brand-yellow text-text-on-yellow"
						aria-hidden="true"
					>
						<UserPlus class="h-4 w-4" />
					</span>
					<div>
						<h2 id="admin-create-user-title" class="text-base font-extrabold text-text-primary">
							Tạo tài khoản người dùng mới
						</h2>
						<p class="text-xs text-text-secondary">
							Thao tác sẽ được ghi nhận vào Nhật ký Kiểm toán Quản trị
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

			<form onsubmit={handleFormSubmit} class="mt-4 space-y-3.5">
				{#if localValidationVi || errorVi}
					<div
						role="alert"
						class="rounded-xl border border-error-fg/30 bg-error-bg px-3.5 py-2.5 text-xs font-semibold text-error-fg"
					>
						{localValidationVi || errorVi}
					</div>
				{/if}

				<div>
					<label for="create-user-name" class="mb-1 block text-xs font-bold text-text-primary">
						Họ và tên hiển thị
					</label>
					<input
						bind:this={nameInputEl}
						id="create-user-name"
						data-testid="create-user-name-input"
						type="text"
						required
						minlength={2}
						autocomplete="name"
						bind:value={displayName}
						placeholder="VD: Lê Thu Hà"
						class="min-h-[42px] w-full rounded-xl border border-border-strong bg-bg-canvas px-3 text-sm text-text-primary placeholder:text-text-muted focus:border-brand-yellow focus:shadow-[var(--shadow-focus-yellow)] focus:outline-none"
					/>
				</div>

				<div>
					<label for="create-user-email" class="mb-1 block text-xs font-bold text-text-primary">
						Địa chỉ Email đăng nhập
					</label>
					<input
						id="create-user-email"
						data-testid="create-user-email-input"
						type="email"
						required
						autocomplete="email"
						bind:value={email}
						placeholder="hocvien@duro.test"
						class="min-h-[42px] w-full rounded-xl border border-border-strong bg-bg-canvas px-3 text-sm text-text-primary placeholder:text-text-muted focus:border-brand-yellow focus:shadow-[var(--shadow-focus-yellow)] focus:outline-none"
					/>
				</div>

				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<div>
						<label for="create-user-role" class="mb-1 block text-xs font-bold text-text-primary">
							Vai trò hệ thống
						</label>
						<select
							id="create-user-role"
							data-testid="create-user-role-select"
							bind:value={role}
							class="min-h-[42px] w-full rounded-xl border border-border-strong bg-bg-canvas px-3 text-xs font-bold text-text-primary focus:border-brand-yellow focus:outline-none"
						>
							<option value="user">Học viên (user)</option>
							<option value="admin">Quản trị viên (admin)</option>
						</select>
					</div>

					<div>
						<label for="create-user-jlpt" class="mb-1 block text-xs font-bold text-text-primary">
							Mục tiêu JLPT
						</label>
						<select
							id="create-user-jlpt"
							data-testid="create-user-jlpt-select"
							bind:value={targetJlptLevel}
							class="min-h-[42px] w-full rounded-xl border border-border-strong bg-bg-canvas px-3 text-xs font-bold text-text-primary focus:border-brand-yellow focus:outline-none"
						>
							<option value="N5">JLPT N5</option>
							<option value="N4">JLPT N4</option>
							<option value="N3">JLPT N3</option>
							<option value="N2">JLPT N2</option>
							<option value="N1">JLPT N1</option>
						</select>
					</div>
				</div>

				<div>
					<div class="mb-1 flex flex-wrap items-center justify-between gap-2">
						<label for="create-user-password" class="text-xs font-bold text-text-primary">
							Mật khẩu khởi tạo
						</label>
						<div class="flex items-center gap-2.5">
							<button
								type="button"
								onclick={generateStrongPassword}
								class="inline-flex items-center gap-1 text-[11px] font-bold text-brand-yellow-text hover:underline"
							>
								<Sparkles class="h-3 w-3" aria-hidden="true" />
								<span>Sinh mật khẩu mạnh</span>
							</button>

							{#if password}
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
							id="create-user-password"
							data-testid="create-user-password-input"
							type={showPassword ? 'text' : 'password'}
							required
							minlength={8}
							autocomplete="new-password"
							aria-describedby="admin-create-pw-meter"
							bind:value={password}
							placeholder="Tối thiểu 8 ký tự..."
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

					<PasswordStrengthMeter id="admin-create-pw-meter" {password} />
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
						data-testid="create-user-submit-btn"
						disabled={submitting}
						class="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-brand-yellow px-4 text-xs font-extrabold text-text-on-yellow shadow-2xs transition-colors hover:bg-brand-yellow-hover active:bg-brand-yellow-active disabled:cursor-not-allowed disabled:border disabled:border-border-default disabled:bg-bg-subtle disabled:text-text-muted"
					>
						<span>{submitting ? 'Đang tạo tài khoản...' : 'Tạo người dùng'}</span>
					</button>
				</div>
			</form>
		</div>
	</div>
{/if}
