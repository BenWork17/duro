<script lang="ts">
	import { ArrowRight, Eye, EyeOff, KeyRound, Mail, Target, User, UserPlus } from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { base, resolve } from '$app/paths';
	import { page } from '$app/state';
	import GoogleOAuthButton from '$components/auth/GoogleOAuthButton.svelte';
	import GuestMergeNoticeCard from '$components/auth/GuestMergeNoticeCard.svelte';
	import PasswordStrengthMeter from '$components/auth/PasswordStrengthMeter.svelte';
	import { stripBasePath } from '$components/shell/HybridAppShell.svelte';
	import { authStore } from '$runes/auth-sync.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import type { JlptLevel } from '$types/contracts';

	type SafeInternalRoute =
		| '/'
		| '/admin'
		| '/study'
		| '/study/notebooks'
		| '/settings'
		| '/search'
		| '/kanji-studio'
		| '/jlpt'
		| '/reading'
		| '/ai-sensei'
		| '/translate';

	function normalizeReturnRoute(raw: string | null): SafeInternalRoute {
		if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return '/';
		const clean = stripBasePath(raw.split('?')[0] ?? '/', base);
		switch (clean) {
			case '/admin':
			case '/study':
			case '/study/notebooks':
			case '/settings':
			case '/search':
			case '/kanji-studio':
			case '/jlpt':
			case '/reading':
			case '/ai-sensei':
			case '/translate':
				return clean;
			default:
				return '/';
		}
	}

	const safeReturnTo = $derived(normalizeReturnRoute(page.url.searchParams.get('returnTo')));

	const JLPT_OPTIONS: ReadonlyArray<{ level: JlptLevel; hintVi: string }> = [
		{ level: 'N5', hintVi: 'Nhập môn' },
		{ level: 'N4', hintVi: 'Sơ cấp' },
		{ level: 'N3', hintVi: 'Trung cấp' },
		{ level: 'N2', hintVi: 'Công sở' },
		{ level: 'N1', hintVi: 'Học thuật' }
	];

	let displayName = $state('');
	let email = $state('');
	let password = $state('');
	let targetJlptLevel = $state<JlptLevel>(uiPrefs.targetJlpt || 'N3');
	let showPassword = $state(false);
	let submitting = $state(false);
	let errorVi = $state<string | null>(null);

	async function handleRegisterSubmit(e: SubmitEvent) {
		e.preventDefault();
		if (submitting) return;
		errorVi = null;

		const cleanName = displayName.trim();
		const cleanEmail = email.trim().toLowerCase();

		if (!cleanName) {
			errorVi = 'Vui lòng nhập họ và tên hiển thị của bạn.';
			return;
		}
		if (!cleanEmail || !cleanEmail.includes('@')) {
			errorVi = 'Vui lòng nhập địa chỉ email hợp lệ.';
			return;
		}
		if (password.length < 8) {
			errorVi = 'Mật khẩu cần có tối thiểu 8 ký tự.';
			return;
		}

		submitting = true;
		try {
			await authStore.register({
				displayName: cleanName,
				email: cleanEmail,
				password,
				targetJlptLevel
			});
			uiPrefs.setTargetJlpt(targetJlptLevel);
			await goto(resolve(safeReturnTo));
		} catch (err) {
			errorVi =
				err instanceof Error
					? err.message
					: 'Không thể đăng ký tài khoản. Vui lòng kiểm tra lại thông tin.';
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head>
	<title>Đăng Ký Tài Khoản Học Viên &amp; Lưu Tiến Độ FSRS | Duro</title>
</svelte:head>

<div class="mx-auto max-w-lg space-y-5 py-2">
	<section class="space-y-5 rounded-2xl border border-border-default bg-bg-surface p-6 shadow-[var(--shadow-card)]">
		<div class="flex items-start gap-3.5">
			<span
				class="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-yellow text-lg font-extrabold text-text-on-yellow shadow-xs"
				aria-hidden="true"
			>
				<UserPlus class="h-5 w-5" />
			</span>
			<div>
				<h1 class="text-xl font-extrabold text-text-primary">Tạo tài khoản học viên Duro</h1>
				<p class="mt-1 text-xs leading-relaxed text-text-secondary">
					Lưu trữ vĩnh viễn và gộp tự động toàn bộ thẻ ôn FSRS v5, Sổ tay từ vựng, nét viết Kanji và bài thi thử JLPT của bạn.
				</p>
			</div>
		</div>

		<GuestMergeNoticeCard />

		<form onsubmit={handleRegisterSubmit} class="space-y-4" novalidate>
			{#if errorVi}
				<div
					id="register-error-box"
					role="alert"
					data-testid="register-error-alert"
					class="rounded-xl border border-error-fg/30 bg-error-bg px-3.5 py-2.5 text-xs font-semibold text-error-fg"
				>
					{errorVi}
				</div>
			{/if}

			<div>
				<label for="register-name" class="mb-1.5 block text-xs font-bold text-text-primary">
					Họ và tên hiển thị
				</label>
				<div class="relative flex items-center">
					<User
						class="pointer-events-none absolute left-3.5 h-4 w-4 text-text-muted"
						aria-hidden="true"
					/>
					<input
						id="register-name"
						data-testid="register-name-input"
						type="text"
						required
						autocomplete="name"
						bind:value={displayName}
						placeholder="VD: Nguyễn Minh Anh"
						class="min-h-[44px] w-full rounded-xl border border-border-strong bg-bg-canvas pr-3.5 pl-10 text-sm text-text-primary placeholder:text-text-muted focus:border-brand-yellow focus:shadow-[var(--shadow-focus-yellow)] focus:outline-none"
					/>
				</div>
			</div>

			<div>
				<label for="register-email" class="mb-1.5 block text-xs font-bold text-text-primary">
					Địa chỉ Email
				</label>
				<div class="relative flex items-center">
					<Mail
						class="pointer-events-none absolute left-3.5 h-4 w-4 text-text-muted"
						aria-hidden="true"
					/>
					<input
						id="register-email"
						data-testid="register-email-input"
						type="email"
						required
						autocomplete="email"
						bind:value={email}
						placeholder="ban@example.com"
						class="min-h-[44px] w-full rounded-xl border border-border-strong bg-bg-canvas pr-3.5 pl-10 text-sm text-text-primary placeholder:text-text-muted focus:border-brand-yellow focus:shadow-[var(--shadow-focus-yellow)] focus:outline-none"
					/>
				</div>
			</div>

			<div>
				<label for="register-password" class="mb-1.5 block text-xs font-bold text-text-primary">
					Mật khẩu bảo mật
				</label>
				<div class="relative flex items-center">
					<KeyRound
						class="pointer-events-none absolute left-3.5 h-4 w-4 text-text-muted"
						aria-hidden="true"
					/>
					<input
						id="register-password"
						data-testid="register-password-input"
						type={showPassword ? 'text' : 'password'}
						required
						minlength={8}
						autocomplete="new-password"
						aria-describedby="register-pw-strength"
						bind:value={password}
						placeholder="Tối thiểu 8 ký tự..."
						class="min-h-[44px] w-full rounded-xl border border-border-strong bg-bg-canvas pr-11 pl-10 text-sm text-text-primary placeholder:text-text-muted focus:border-brand-yellow focus:shadow-[var(--shadow-focus-yellow)] focus:outline-none"
					/>
					<button
						type="button"
						data-testid="register-toggle-password"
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

				<PasswordStrengthMeter id="register-pw-strength" {password} />
			</div>

			<fieldset>
				<legend class="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-text-primary">
					<Target class="h-3.5 w-3.5 text-brand-yellow-text" aria-hidden="true" />
					<span>Cấp độ mục tiêu JLPT</span>
				</legend>
				<div class="grid grid-cols-5 gap-2">
					{#each JLPT_OPTIONS as opt (opt.level)}
						{@const selected = targetJlptLevel === opt.level}
						<button
							type="button"
							data-testid="register-jlpt-{opt.level}"
							aria-pressed={selected}
							onclick={() => (targetJlptLevel = opt.level)}
							class="flex min-h-[48px] flex-col items-center justify-center rounded-xl border px-2 py-1.5 text-center transition-colors {selected
								? 'border-brand-yellow bg-brand-yellow text-text-on-yellow shadow-2xs'
								: 'border-border-strong bg-bg-canvas text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow'}"
						>
							<span class="text-xs font-extrabold">{opt.level}</span>
							<span class="text-[10px] font-medium">{opt.hintVi}</span>
						</button>
					{/each}
				</div>
			</fieldset>

			<button
				type="submit"
				data-testid="register-submit-btn"
				disabled={submitting}
				class="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-brand-yellow px-4 py-2.5 text-sm font-extrabold text-text-on-yellow shadow-2xs transition-colors hover:bg-brand-yellow-hover active:bg-brand-yellow-active disabled:cursor-not-allowed disabled:border disabled:border-border-default disabled:bg-bg-subtle disabled:text-text-muted"
			>
				<span>
					{submitting ? 'Đang tạo tài khoản & gộp tiến độ...' : 'Tạo tài khoản & Gộp tiến độ'}
				</span>
				<ArrowRight class="h-4 w-4 shrink-0" aria-hidden="true" />
			</button>
		</form>

		<div class="relative py-1">
			<div class="absolute inset-0 flex items-center" aria-hidden="true">
				<div class="w-full border-t border-border-default"></div>
			</div>
			<div class="relative flex justify-center">
				<span class="bg-bg-surface px-3 text-[11px] font-bold text-text-muted uppercase">
					Hoặc đăng ký nhanh
				</span>
			</div>
		</div>

		<GoogleOAuthButton returnTo={safeReturnTo} />

		<p class="border-t border-border-default pt-4 text-center text-xs text-text-secondary">
			Đã có tài khoản Duro?
			<a
				href={resolve(
					safeReturnTo === '/admin' ? '/auth/login?returnTo=%2Fadmin' : '/auth/login'
				)}
				data-testid="register-to-login-link"
				class="ml-1 font-extrabold text-brand-yellow-text hover:underline"
			>
				Đăng nhập ngay →
			</a>
		</p>
	</section>
</div>
