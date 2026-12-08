<script lang="ts">
	import { ArrowLeft, Lock, LogIn, LogOut, ShieldAlert } from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import DemoAdminQuickCard from '$components/auth/DemoAdminQuickCard.svelte';
	import { authStore } from '$runes/auth-sync.svelte';

	interface Props {
		mode: 'initializing' | 'guest' | 'forbidden';
		onDemoAdminSuccess?: () => void;
	}

	let { mode, onDemoAdminSuccess }: Props = $props();

	let switchingAccount = $state(false);

	async function handleSwitchAccount() {
		if (switchingAccount) return;
		switchingAccount = true;
		try {
			await authStore.logout();
			await goto(resolve('/auth/login?returnTo=%2Fadmin'));
		} finally {
			switchingAccount = false;
		}
	}
</script>

{#if mode === 'initializing'}
	<div
		role="status"
		aria-live="polite"
		data-testid="admin-guard-loading"
		class="space-y-4 rounded-2xl border border-border-default bg-bg-surface p-6 shadow-[var(--shadow-card)]"
	>
		<p class="text-xs font-bold text-text-secondary">
			Đang kiểm tra phiên đăng nhập và phân quyền Quản trị viên...
		</p>
		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-hidden="true">
			{#each [1, 2, 3, 4] as item (item)}
				<div class="h-24 animate-pulse rounded-2xl border border-border-default bg-bg-subtle"></div>
			{/each}
		</div>
		<div class="h-56 animate-pulse rounded-2xl border border-border-default bg-bg-subtle" aria-hidden="true"></div>
	</div>
{:else if mode === 'guest'}
	<div
		data-testid="admin-guard-guest"
		class="mx-auto max-w-2xl space-y-4 rounded-2xl border border-border-default bg-bg-surface p-6 shadow-[var(--shadow-card)]"
	>
		<div class="flex items-start gap-3.5">
			<span
				class="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-brand-yellow bg-bg-yellow-soft text-text-on-yellow"
				aria-hidden="true"
			>
				<Lock class="h-6 w-6" />
			</span>

			<div class="min-w-0 flex-1">
				<span
					class="inline-block rounded-full border border-border-strong bg-bg-subtle px-2.5 py-0.5 text-[11px] font-extrabold text-text-primary"
				>
					Yêu cầu xác thực · 401
				</span>
				<h2 class="mt-2 text-lg font-extrabold text-text-primary">
					Vui lòng đăng nhập tài khoản Quản trị viên (Admin)
				</h2>
				<p class="mt-1 text-sm leading-relaxed text-text-secondary">
					Khu vực Quản trị Hệ thống Duro yêu cầu phiên đăng nhập có vai trò <strong>Quản trị viên (admin)</strong> để quản lý người dùng, tiến độ đồng bộ FSRS và nhật ký kiểm toán.
				</p>
			</div>
		</div>

		<div class="flex flex-wrap items-center gap-2.5 pt-1">
			<a
				href={resolve('/auth/login?returnTo=%2Fadmin')}
				data-testid="admin-guard-login-link"
				class="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-brand-yellow px-4 py-2.5 text-sm font-extrabold text-text-on-yellow shadow-2xs transition-colors hover:bg-brand-yellow-hover active:bg-brand-yellow-active"
			>
				<LogIn class="h-4 w-4 shrink-0" aria-hidden="true" />
				<span>Đăng nhập Quản trị viên</span>
			</a>

			<a
				href={resolve('/')}
				class="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-border-strong bg-bg-canvas px-4 py-2.5 text-sm font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow"
			>
				<ArrowLeft class="h-4 w-4 shrink-0" aria-hidden="true" />
				<span>Quay về Bảng học tập</span>
			</a>
		</div>

		<DemoAdminQuickCard onSuccess={() => onDemoAdminSuccess?.()} />
	</div>
{:else}
	<div
		data-testid="admin-guard-403"
		class="mx-auto max-w-2xl space-y-5 rounded-2xl border border-error-fg/30 bg-bg-surface p-6 shadow-[var(--shadow-card)]"
	>
		<div class="flex items-start gap-3.5">
			<span
				class="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-error-bg text-error-fg"
				aria-hidden="true"
			>
				<ShieldAlert class="h-6 w-6" />
			</span>

			<div class="min-w-0 flex-1">
				<span
					class="inline-block rounded-full bg-error-bg px-3 py-0.5 text-xs font-extrabold text-error-fg"
				>
					Mã 403 · Từ chối quyền truy cập (RBAC)
				</span>
				<h2 class="mt-2 text-lg font-extrabold text-text-primary">
					Tài khoản hiện tại không có quyền Quản trị viên
				</h2>
				<p class="mt-1 text-sm leading-relaxed text-text-secondary">
					Bạn đang đăng nhập với tư cách <strong>Học viên ({authStore.user?.email || 'user'})</strong>. Chỉ những tài khoản được cấp vai trò <strong>Quản trị viên (Admin)</strong> mới được phép truy cập Cổng Quản trị Hệ thống.
				</p>
			</div>
		</div>

		<div class="rounded-xl border border-border-default bg-bg-subtle p-3.5 text-xs text-text-secondary">
			Toàn bộ thẻ FSRS, Sổ tay, lịch sử tập chép Kanji và phòng thi JLPT của bạn vẫn hoạt động bình thường tại không gian học tập cá nhân.
		</div>

		<div class="flex flex-wrap items-center gap-2.5">
			<a
				href={resolve('/')}
				data-testid="admin-403-back-home"
				class="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-brand-yellow px-4 py-2.5 text-sm font-extrabold text-text-on-yellow shadow-2xs transition-colors hover:bg-brand-yellow-hover active:bg-brand-yellow-active"
			>
				<ArrowLeft class="h-4 w-4 shrink-0" aria-hidden="true" />
				<span>Quay về Bảng học tập</span>
			</a>

			<button
				type="button"
				data-testid="admin-403-switch-account"
				disabled={switchingAccount}
				onclick={handleSwitchAccount}
				class="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-border-strong bg-bg-canvas px-4 py-2.5 text-sm font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow disabled:cursor-not-allowed disabled:text-text-muted"
			>
				<LogOut class="h-4 w-4 shrink-0" aria-hidden="true" />
				<span>{switchingAccount ? 'Đang đăng xuất...' : 'Đăng xuất & Chuyển tài khoản'}</span>
			</button>
		</div>
	</div>
{/if}
