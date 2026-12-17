<script lang="ts">
	import { AlertTriangle, ArrowLeft, RefreshCw } from '@lucide/svelte';
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { base, resolve } from '$app/paths';
	import { page } from '$app/state';
	import { stripBasePath } from '$components/shell/HybridAppShell.svelte';
	import { authStore } from '$runes/auth-sync.svelte';

	type SafeInternalRoute =
		| '/'
		| '/admin'
		| '/pricing'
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
			case '/pricing':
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

	let errorVi = $state<string | null>(null);
	let exchanging = $state(true);
	let processedKey = '';

	$effect(() => {
		if (!browser) return;
		const ticket = page.url.searchParams.get('ticket')?.trim() ?? '';
		const oauthError = page.url.searchParams.get('error')?.trim() ?? '';
		const returnTo = normalizeReturnRoute(page.url.searchParams.get('returnTo'));
		const currentKey = `${ticket}::${oauthError}`;

		if (processedKey === currentKey) return;
		processedKey = currentKey;

		if (oauthError) {
			exchanging = false;
			errorVi = `Xác thực Google OAuth bị từ chối hoặc thất bại (${oauthError}). Vui lòng thử lại.`;
			return;
		}

		if (!ticket) {
			exchanging = false;
			errorVi = 'Thiếu mã vé xác thực một lần (ticket) từ Google OAuth hoặc liên kết đã hết hạn (60 giây).';
			return;
		}

		exchanging = true;
		errorVi = null;

		void (async () => {
			try {
				await authStore.completeOAuthTicket(ticket);
				await goto(resolve(returnTo), { replaceState: true });
			} catch (err) {
				exchanging = false;
				errorVi =
					err instanceof Error
						? err.message
						: 'Không thể hoàn tất đổi vé phiên Google OAuth. Vui lòng đăng nhập lại.';
			}
		})();
	});
</script>

<svelte:head>
	<title>Xác Thực Google OAuth 2.0 | Duro</title>
</svelte:head>

<div class="mx-auto max-w-md py-8">
	<section class="space-y-4 rounded-2xl border border-border-default bg-bg-surface p-6 shadow-[var(--shadow-card)]">
		{#if exchanging && !errorVi}
			<div role="status" aria-live="polite" class="flex flex-col items-center py-4 text-center">
				<span
					class="inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-brand-yellow bg-bg-yellow-soft text-text-on-yellow"
					aria-hidden="true"
				>
					<RefreshCw class="h-6 w-6 animate-spin" />
				</span>
				<h1 class="mt-3 text-lg font-extrabold text-text-primary">
					Đang hoàn tất đăng nhập Google &amp; gộp tiến độ...
				</h1>
				<p class="mt-1 text-xs leading-relaxed text-text-secondary">
					Đang đổi vé bảo mật một lần (PKCE S256) và đồng bộ thẻ FSRS v5 của bạn.
				</p>
			</div>
		{:else}
			<div role="alert" class="space-y-3">
				<div class="flex items-start gap-3">
					<span
						class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-error-bg text-error-fg"
						aria-hidden="true"
					>
						<AlertTriangle class="h-5 w-5" />
					</span>
					<div>
						<h1 class="text-base font-extrabold text-text-primary">
							Không thể hoàn tất đăng nhập Google
						</h1>
						<p class="mt-1 text-xs leading-relaxed text-error-fg">
							{errorVi}
						</p>
					</div>
				</div>

				<div class="flex flex-wrap items-center gap-2 pt-2">
					<a
						href={resolve('/auth/login')}
						class="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-brand-yellow px-4 text-xs font-extrabold text-text-on-yellow hover:bg-brand-yellow-hover"
					>
						<ArrowLeft class="h-3.5 w-3.5" aria-hidden="true" />
						<span>Quay lại trang Đăng nhập</span>
					</a>
					<a
						href={resolve('/')}
						class="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-border-strong bg-bg-canvas px-4 text-xs font-bold text-text-primary hover:bg-bg-subtle"
					>
						Về Bảng học tập
					</a>
				</div>
			</div>
		{/if}
	</section>
</div>
