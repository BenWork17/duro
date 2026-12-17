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
		class="rounded-2xl border border-border-strong bg-bg-subtle p-4 text-text-primary shadow-[var(--shadow-card)]"
	>
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex items-center gap-2">
				<span
					class="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-brand-yellow bg-bg-yellow-soft text-text-on-yellow"
					aria-hidden="true"
				>
					<ShieldCheck class="h-4 w-4" />
				</span>
				<div>
					<h2 class="text-xs font-extrabold tracking-wide text-text-primary uppercase">
						Tài khoản trải nghiệm nhanh (Chế độ Demo)
					</h2>
					<p class="text-[11px] font-medium text-text-secondary">
						Quản trị mẫu: <code class="font-mono font-bold text-text-primary">{authStore.publicConfig?.demoAdminEmail || 'admin@duro.local'}</code>
					</p>
				</div>
			</div>

			<span
				class="rounded-full border border-border-strong bg-bg-surface px-2.5 py-0.5 text-[10px] font-bold text-text-secondary"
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
			{#if authStore.mode === 'local_vault'}
				<button
					type="button"
					data-testid="demo-learner-login-btn"
					disabled={busyRole !== null}
					onclick={handleQuickLearner}
					class="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-brand-yellow px-3.5 py-2 text-xs font-extrabold text-text-on-yellow shadow-2xs transition-colors hover:bg-brand-yellow-hover disabled:cursor-not-allowed disabled:opacity-55"
				>
					<UserCheck class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
					<span>{busyRole === 'learner' ? 'Đang mở...' : 'Dùng thử Học viên mẫu'}</span>
				</button>
			{/if}

			<button
				type="button"
				data-testid="demo-admin-login-btn"
				disabled={busyRole !== null}
				onclick={handleQuickAdmin}
				class="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-border-strong bg-bg-surface px-3.5 py-2 text-xs font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow disabled:cursor-not-allowed disabled:opacity-55"
			>
				<Zap class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
				<span>
					{busyRole === 'admin'
						? 'Đang mở quyền Admin...'
						: 'Đăng nhập Demo Admin (/admin)'}
				</span>
			</button>
		</div>
	</section>
{/if}
