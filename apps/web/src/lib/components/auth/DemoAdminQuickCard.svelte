<script lang="ts">
	import { ShieldCheck, UserCheck, Zap } from '@lucide/svelte';
	import { authStore } from '$runes/auth-sync.svelte';

	interface Props {
		onSuccess?: (targetPath: '/admin' | '/') => void;
	}

	let { onSuccess }: Props = $props();

	let busyRole = $state<'admin' | 'learner' | null>(null);
	let quickErrorVi = $state<string | null>(null);

	async function handleQuickAdmin() {
		if (busyRole) return;
		busyRole = 'admin';
		quickErrorVi = null;
		try {
			await authStore.loginDemoAdmin();
			onSuccess?.('/admin');
		} catch (err) {
			quickErrorVi =
				err instanceof Error ? err.message : 'Không thể đăng nhập nhanh tài khoản Demo Admin.';
		} finally {
			busyRole = null;
		}
	}

	async function handleQuickLearner() {
		if (busyRole) return;
		busyRole = 'learner';
		quickErrorVi = null;
		try {
			await authStore.loginDemoLearner();
			onSuccess?.('/');
		} catch (err) {
			quickErrorVi =
				err instanceof Error ? err.message : 'Không thể đăng nhập nhanh tài khoản Học viên Demo.';
		} finally {
			busyRole = null;
		}
	}
</script>

{#if authStore.demoAdminAvailable}
	<section
		data-testid="demo-admin-quick-card"
		aria-label="Đăng nhập nhanh tài khoản trải nghiệm"
		class="rounded-2xl border border-brand-yellow bg-bg-yellow-soft p-4 text-text-on-yellow shadow-[var(--shadow-card)]"
	>
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex items-center gap-2">
				<span
					class="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-brand-yellow text-text-on-yellow"
					aria-hidden="true"
				>
					<ShieldCheck class="h-4 w-4" />
				</span>
				<div>
					<h2 class="text-xs font-extrabold tracking-wide text-text-on-yellow uppercase">
						Trải nghiệm nhanh Cổng Quản trị (/admin)
					</h2>
					<p class="text-[11px] font-medium text-text-on-yellow">
						Tài khoản mẫu: <code class="font-mono font-bold">{authStore.publicConfig?.demoAdminEmail || 'admin@duro.local'}</code>
					</p>
				</div>
			</div>

			<span
				class="rounded-full border border-brand-yellow bg-bg-yellow-tint px-2.5 py-0.5 text-[10px] font-extrabold text-text-on-yellow"
			>
				{authStore.mode === 'local_vault' ? 'Local Vault SPA' : 'Dev Bootstrap'}
			</span>
		</div>

		{#if quickErrorVi}
			<p
				role="alert"
				class="mt-2.5 rounded-xl border border-error-fg/30 bg-error-bg px-3 py-2 text-xs font-semibold text-error-fg"
			>
				{quickErrorVi}
			</p>
		{/if}

		<div class="mt-3 flex flex-col gap-2 sm:flex-row">
			<button
				type="button"
				data-testid="demo-admin-login-btn"
				disabled={busyRole !== null}
				onclick={handleQuickAdmin}
				class="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-brand-yellow px-3.5 py-2 text-xs font-extrabold text-text-on-yellow shadow-2xs transition-colors hover:bg-brand-yellow-hover active:bg-brand-yellow-active disabled:cursor-not-allowed disabled:border disabled:border-border-default disabled:bg-bg-subtle disabled:text-text-muted"
			>
				<Zap class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
				<span>
					{busyRole === 'admin'
						? 'Đang mở quyền Admin...'
						: 'Đăng nhập nhanh Demo Admin 1 chạm'}
				</span>
			</button>

			{#if authStore.mode === 'local_vault'}
				<button
					type="button"
					data-testid="demo-learner-login-btn"
					disabled={busyRole !== null}
					onclick={handleQuickLearner}
					class="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border-strong bg-bg-surface px-3 py-2 text-xs font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-canvas disabled:cursor-not-allowed disabled:border-border-default disabled:bg-bg-subtle disabled:text-text-muted"
				>
					<UserCheck class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
					<span>{busyRole === 'learner' ? 'Đang chuyển...' : 'Học viên mẫu'}</span>
				</button>
			{/if}
		</div>
	</section>
{/if}
