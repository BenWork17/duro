<script lang="ts">
	import { ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, LogIn, Mail, ShieldCheck } from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { base, resolve } from '$app/paths';
	import { page } from '$app/state';
	import DemoAdminQuickCard from '$components/auth/DemoAdminQuickCard.svelte';
	import GoogleOAuthButton from '$components/auth/GoogleOAuthButton.svelte';
	import GuestMergeNoticeCard from '$components/auth/GuestMergeNoticeCard.svelte';
	import { stripBasePath } from '$components/shell/HybridAppShell.svelte';
	import { authStore } from '$runes/auth-sync.svelte';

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

	let email = $state('');
	let password = $state('');
	let showPassword = $state(false);
	let submitting = $state(false);
	let errorVi = $state<string | null>(null);

	async function handleLoginSubmit(e: SubmitEvent) {
		e.preventDefault();
		if (submitting) return;
		errorVi = null;

		const cleanEmail = email.trim().toLowerCase();
		if (!cleanEmail || !cleanEmail.includes('@')) {
			errorVi = 'Vui lòng nhập địa chỉ email hợp lệ.';
			return;
		}
		if (!password) {
			errorVi = 'Vui lòng nhập mật khẩu của bạn.';
			return;
		}

		submitting = true;
		try {
			const signedInUser = await authStore.login({
				email: cleanEmail,
				password
			});
			const targetDest: SafeInternalRoute =
				safeReturnTo !== '/'
					? safeReturnTo
					: signedInUser.role === 'admin'
						? '/admin'
						: '/';
			await goto(resolve(targetDest));
		} catch (err) {
			errorVi =
				err instanceof Error
					? err.message
					: 'Đăng nhập không thành công. Vui lòng kiểm tra lại email và mật khẩu.';
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head>
	<title>Đăng Nhập &amp; Đồng Bộ Tiến Độ FSRS | Duro</title>
</svelte:head>

<div class="mx-auto max-w-lg space-y-5 py-2">
	<!-- Top Active Session Notice (if user visits /auth/login while already signed in) -->
	{#if authStore.status === 'authenticated' && authStore.user}
		<div
			data-testid="login-active-session-banner"
			class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-success-fg/25 bg-success-bg p-4 text-xs text-success-fg"
		>
			<div class="flex items-center gap-2.5">
				<CheckCircle2 class="h-4 w-4 shrink-0" aria-hidden="true" />
				<div>
					<p class="font-extrabold">
						Đang đăng nhập: {authStore.user.displayName} ({authStore.user.email})
					</p>
					<p class="mt-0.5 font-medium">
						Bạn có thể tiếp tục học hoặc đăng nhập tài khoản khác bên dưới (dữ liệu sẽ tự động cách ly an toàn).
					</p>
				</div>
			</div>

			<div class="flex items-center gap-2">
				{#if authStore.isAdmin}
					<a
						href={resolve('/admin')}
						class="inline-flex items-center gap-1 rounded-xl bg-brand-yellow px-3 py-1.5 font-extrabold text-text-on-yellow"
					>
						<ShieldCheck class="h-3.5 w-3.5" aria-hidden="true" />
						<span>Vào /admin</span>
					</a>
				{/if}
				<a
					href={resolve('/')}
					class="inline-flex items-center gap-1 rounded-xl border border-success-fg/30 bg-bg-surface px-3 py-1.5 font-bold text-text-primary"
				>
					<span>Bảng học tập</span>
				</a>
			</div>
		</div>
	{/if}

	<!-- Main Login Card -->
	<section class="space-y-5 rounded-2xl border border-border-default bg-bg-surface p-6 shadow-[var(--shadow-card)]">
		<div class="flex items-start gap-3.5">
			<span
				class="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-yellow text-lg font-extrabold text-text-on-yellow shadow-xs"
				aria-hidden="true"
			>
				<LogIn class="h-5 w-5" />
			</span>
			<div>
				<h1 class="text-xl font-extrabold text-text-primary">Đăng nhập tài khoản Duro</h1>
				<p class="mt-1 text-xs leading-relaxed text-text-secondary">
					Đồng bộ 2 chiều thẻ ôn FSRS v5, Sổ tay từ vựng, lịch sử tập chép Kanji và chuỗi ngày học Streak trên mọi thiết bị.
				</p>
			</div>
		</div>

		<GuestMergeNoticeCard />

		<form onsubmit={handleLoginSubmit} class="space-y-4" novalidate>
			{#if errorVi}
				<div
					id="login-error-box"
					role="alert"
					data-testid="login-error-alert"
					class="rounded-xl border border-error-fg/30 bg-error-bg px-3.5 py-2.5 text-xs font-semibold text-error-fg"
				>
					{errorVi}
				</div>
			{/if}

			<div>
				<label for="login-email" class="mb-1.5 block text-xs font-bold text-text-primary">
					Địa chỉ Email
				</label>
				<div class="relative flex items-center">
					<Mail
						class="pointer-events-none absolute left-3.5 h-4 w-4 text-text-muted"
						aria-hidden="true"
					/>
					<input
						id="login-email"
						data-testid="login-email-input"
						type="email"
						required
						autocomplete="email"
						aria-describedby={errorVi ? 'login-error-box' : undefined}
						bind:value={email}
						placeholder="ban@example.com"
						class="min-h-[44px] w-full rounded-xl border border-border-strong bg-bg-canvas pr-3.5 pl-10 text-sm text-text-primary placeholder:text-text-muted focus:border-brand-yellow focus:shadow-[var(--shadow-focus-yellow)] focus:outline-none"
					/>
				</div>
			</div>

			<div>
				<label for="login-password" class="mb-1.5 block text-xs font-bold text-text-primary">
					Mật khẩu
				</label>
				<div class="relative flex items-center">
					<KeyRound
						class="pointer-events-none absolute left-3.5 h-4 w-4 text-text-muted"
						aria-hidden="true"
					/>
					<input
						id="login-password"
						data-testid="login-password-input"
						type={showPassword ? 'text' : 'password'}
						required
						autocomplete="current-password"
						aria-describedby={errorVi ? 'login-error-box' : undefined}
						bind:value={password}
						placeholder="Nhập mật khẩu của bạn..."
						class="min-h-[44px] w-full rounded-xl border border-border-strong bg-bg-canvas pr-11 pl-10 text-sm text-text-primary placeholder:text-text-muted focus:border-brand-yellow focus:shadow-[var(--shadow-focus-yellow)] focus:outline-none"
					/>
					<button
						type="button"
						data-testid="login-toggle-password"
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
			</div>

			<button
				type="submit"
				data-testid="login-submit-btn"
				disabled={submitting}
				class="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-brand-yellow px-4 py-2.5 text-sm font-extrabold text-text-on-yellow shadow-2xs transition-colors hover:bg-brand-yellow-hover active:bg-brand-yellow-active disabled:cursor-not-allowed disabled:border disabled:border-border-default disabled:bg-bg-subtle disabled:text-text-muted"
			>
				<span>{submitting ? 'Đang xác thực & đồng bộ...' : 'Đăng nhập & Đồng bộ'}</span>
				<ArrowRight class="h-4 w-4 shrink-0" aria-hidden="true" />
			</button>
		</form>

		<div class="relative py-1">
			<div class="absolute inset-0 flex items-center" aria-hidden="true">
				<div class="w-full border-t border-border-default"></div>
			</div>
			<div class="relative flex justify-center">
				<span class="bg-bg-surface px-3 text-[11px] font-bold text-text-muted uppercase">
					Hoặc đăng nhập liên kết
				</span>
			</div>
		</div>

		<GoogleOAuthButton returnTo={safeReturnTo} />

		<p class="border-t border-border-default pt-4 text-center text-xs text-text-secondary">
			Chưa có tài khoản học viên?
			<a
				href={resolve(
					safeReturnTo === '/admin' ? '/auth/register?returnTo=%2Fadmin' : '/auth/register'
				)}
				data-testid="login-to-register-link"
				class="ml-1 font-extrabold text-brand-yellow-text hover:underline"
			>
				Tạo tài khoản miễn phí →
			</a>
		</p>
	</section>

	<!-- 1-Tap Demo Admin Card (Static SPA local_vault & Dev mode only) -->
	<DemoAdminQuickCard
		onSuccess={(dest) => {
			const target: SafeInternalRoute = safeReturnTo === '/admin' ? '/admin' : dest;
			void goto(resolve(target));
		}}
	/>
</div>
