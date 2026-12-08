<script lang="ts">
	import { Info } from '@lucide/svelte';
	import { authStore, buildGoogleOAuthStartUrl } from '$runes/auth-sync.svelte';

	interface Props {
		returnTo?: string;
		label?: string;
	}

	let { returnTo = '/', label = 'Tiếp tục với Google' }: Props = $props();

	let showExtraSetup = $state(false);

	const googleCfg = $derived(authStore.publicConfig?.googleOAuth);
	const isGoogleReady = $derived(
		authStore.mode === 'cloud_api' && Boolean(googleCfg?.enabled && googleCfg?.configured)
	);

	function handleGoogleClick() {
		if (isGoogleReady) {
			window.location.assign(buildGoogleOAuthStartUrl(returnTo));
			return;
		}
		showExtraSetup = !showExtraSetup;
	}
</script>

<div class="space-y-2.5">
	<button
		type="button"
		data-testid="google-oauth-btn"
		aria-expanded={!isGoogleReady ? showExtraSetup : undefined}
		onclick={handleGoogleClick}
		class="inline-flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-xl border border-border-strong bg-bg-surface px-4 py-2.5 text-sm font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow"
	>
		<!-- Official 4-color Google G SVG Vector -->
		<svg class="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
			<path
				fill="#4285F4"
				d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.54-5.17 3.54-8.97z"
			/>
			<path
				fill="#34A853"
				d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
			/>
			<path
				fill="#FBBC05"
				d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
			/>
			<path
				fill="#EA4335"
				d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
			/>
		</svg>
		<span>{label}</span>
	</button>

	{#if !isGoogleReady}
		<div
			data-testid="google-oauth-guide"
			class="rounded-xl border border-border-default bg-bg-subtle p-3 text-xs text-text-secondary"
		>
			<div class="flex items-start gap-2">
				<Info class="mt-0.5 h-4 w-4 shrink-0 text-brand-yellow-text" aria-hidden="true" />
				<div class="min-w-0 flex-1 space-y-1">
					<p class="font-bold text-text-primary">
						Hướng dẫn kích hoạt Google OAuth 2.0 (PKCE S256)
					</p>
					<p class="leading-relaxed">
						{#if authStore.mode === 'local_vault'}
							Ứng dụng đang vận hành ở chế độ <strong>Local Browser Vault (Static SPA)</strong> không phụ thuộc máy chủ ngoài. Khi triển khai Go API, khai báo <code class="rounded bg-bg-surface px-1 py-0.5 font-mono text-[11px] text-text-primary">GOOGLE_CLIENT_ID</code> để bật đăng nhập Google 1 chạm.
						{:else}
							{googleCfg?.reasonVi || 'Máy chủ hiện chưa khai báo khóa GOOGLE_CLIENT_ID.'} Bạn có thể đăng nhập trực tiếp bằng <strong>Email &amp; Mật khẩu</strong> bên trên hoặc cấu hình <code class="rounded bg-bg-surface px-1 py-0.5 font-mono text-[11px] text-text-primary">GOOGLE_CLIENT_ID</code> trên Go Backend.
						{/if}
					</p>

					{#if showExtraSetup}
						<div class="mt-2 rounded-lg border border-border-default bg-bg-surface p-2.5 font-mono text-[11px] text-text-primary">
							<p>GOOGLE_CLIENT_ID=&lt;oauth-client-id&gt;.apps.googleusercontent.com</p>
							<p>GOOGLE_CLIENT_SECRET=&lt;oauth-client-secret&gt;</p>
							<p>GOOGLE_REDIRECT_URL=http://localhost:8080/api/v1/auth/google/callback</p>
						</div>
					{/if}
				</div>
			</div>
		</div>
	{/if}
</div>
