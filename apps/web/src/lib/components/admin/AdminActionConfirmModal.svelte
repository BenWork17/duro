<script lang="ts">
	import { AlertTriangle, Lock, Shield, Trash2, Unlock, X } from '@lucide/svelte';
	import { browser } from '$app/environment';
	import type { AdminUserListItem } from '$types/contracts';

	export type AdminConfirmActionKind = 'role_change' | 'status_change' | 'delete';

	interface Props {
		open: boolean;
		actionKind: AdminConfirmActionKind | null;
		targetUser: AdminUserListItem | null;
		submitting?: boolean;
		errorVi?: string | null;
		onClose: () => void;
		onConfirm: (reasonVi: string) => Promise<void> | void;
	}

	let {
		open,
		actionKind,
		targetUser,
		submitting = false,
		errorVi = null,
		onClose,
		onConfirm
	}: Props = $props();

	let reasonVi = $state('');
	let confirmEmailInput = $state('');
	let reasonInputEl = $state<HTMLTextAreaElement | null>(null);
	let previousFocusEl: HTMLElement | null = null;
	let wasOpen = false;

	const isDeleteAction = $derived(actionKind === 'delete');
	const isDeleteEmailMatched = $derived(
		!isDeleteAction ||
			(Boolean(targetUser?.email) &&
				confirmEmailInput.trim().toLowerCase() === (targetUser?.email ?? '').trim().toLowerCase())
	);

	$effect(() => {
		if (!browser) return;
		if (open && !wasOpen) {
			wasOpen = true;
			reasonVi = '';
			confirmEmailInput = '';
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

	const dialogConfig = $derived.by(() => {
		if (!targetUser || !actionKind) {
			return {
				title: 'Xác nhận thao tác quản trị',
				desc: '',
				confirmLabel: 'Xác nhận',
				destructive: false,
				suggestions: [] as string[]
			};
		}

		if (actionKind === 'role_change') {
			const promoting = targetUser.role !== 'admin';
			return {
				title: promoting
					? 'Nâng quyền lên Quản trị viên (Admin)'
					: 'Hạ quyền xuống Học viên (User)',
				desc: promoting
					? `Tài khoản ${targetUser.displayName} (${targetUser.email}) sẽ có toàn quyền truy cập Cổng Quản trị /admin.`
					: `Tài khoản ${targetUser.displayName} (${targetUser.email}) sẽ trở về vai trò Học viên thường và không còn quyền truy cập /admin.`,
				confirmLabel: promoting ? 'Xác nhận nâng quyền Admin' : 'Xác nhận hạ quyền Học viên',
				destructive: false,
				suggestions: promoting
					? ['Bổ sung nhân sự quản trị hệ thống', 'Cấp quyền kiểm duyệt nội dung']
					: ['Hoàn tất đợt phân quyền tạm thời', 'Điều chuyển về tài khoản học viên']
			};
		}

		if (actionKind === 'status_change') {
			const suspending = targetUser.status === 'active';
			return {
				title: suspending ? 'Tạm khóa tài khoản người dùng' : 'Mở khóa kích hoạt lại tài khoản',
				desc: suspending
					? `Toàn bộ phiên đăng nhập của ${targetUser.displayName} (${targetUser.email}) sẽ bị thu hồi tức thì và người dùng không thể đăng nhập cho tới khi mở khóa.`
					: `Khôi phục quyền đăng nhập và đồng bộ bình thường cho ${targetUser.displayName} (${targetUser.email}).`,
				confirmLabel: suspending ? 'Xác nhận khóa tài khoản' : 'Xác nhận mở khóa tài khoản',
				destructive: suspending,
				suggestions: suspending
					? ['Tạm khóa kiểm tra bảo mật', 'Vi phạm quy định sử dụng hệ thống']
					: ['Đã xác minh chủ tài khoản hợp lệ', 'Hoàn tất kiểm tra bảo mật']
			};
		}

		return {
			title: 'Xóa vĩnh viễn tài khoản người dùng',
			desc: `Tài khoản ${targetUser.displayName} (${targetUser.email}) cùng toàn bộ phiên đăng nhập và bản ghi đồng bộ của tài khoản này sẽ bị xóa vĩnh viễn. Nhật ký kiểm toán vẫn được lưu trữ.`,
			confirmLabel: 'Xác nhận xóa tài khoản',
			destructive: true,
			suggestions: ['Dọn dẹp tài khoản kiểm thử', 'Xóa theo yêu cầu chính chủ']
		};
	});

	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		if (!isDeleteEmailMatched) return;
		await onConfirm(reasonVi.trim());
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

{#if open && targetUser && actionKind}
	<div class="no-print fixed inset-0 z-50 flex items-center justify-center p-4">
		<button
			type="button"
			onclick={() => {
				if (!submitting) onClose();
			}}
			aria-label="Đóng hộp thoại xác nhận quản trị"
			class="fixed inset-0 bg-text-primary/35 backdrop-blur-[1px]"
		></button>

		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="admin-action-confirm-title"
			data-testid="admin-action-confirm-modal"
			class="relative z-10 w-full max-w-md rounded-2xl border border-border-strong bg-bg-surface p-5 shadow-2xl"
		>
			<div class="flex items-start justify-between gap-3 border-b border-border-default pb-3.5">
				<div class="flex items-center gap-2.5">
					<span
						class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl {dialogConfig.destructive
							? 'bg-error-bg text-error-fg'
							: 'bg-bg-yellow-soft text-text-on-yellow'}"
						aria-hidden="true"
					>
						{#if actionKind === 'delete'}
							<Trash2 class="h-5 w-5" />
						{:else if actionKind === 'status_change' && targetUser.status === 'active'}
							<Lock class="h-5 w-5" />
						{:else if actionKind === 'status_change'}
							<Unlock class="h-5 w-5" />
						{:else}
							<Shield class="h-5 w-5" />
						{/if}
					</span>
					<div>
						<h2 id="admin-action-confirm-title" class="text-base font-extrabold text-text-primary">
							{dialogConfig.title}
						</h2>
						<p class="text-xs text-text-secondary">{targetUser.email}</p>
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
				{#if errorVi}
					<div
						role="alert"
						class="rounded-xl border border-error-fg/30 bg-error-bg px-3.5 py-2.5 text-xs font-semibold text-error-fg"
					>
						{errorVi}
					</div>
				{/if}

				<div
					class="flex items-start gap-2 rounded-xl border p-3 text-xs leading-relaxed {dialogConfig.destructive
						? 'border-error-fg/25 bg-error-bg text-error-fg'
						: 'border-border-default bg-bg-subtle text-text-primary'}"
				>
					{#if dialogConfig.destructive}
						<AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
					{/if}
					<p>{dialogConfig.desc}</p>
				</div>

				<div>
					<label for="admin-confirm-reason" class="mb-1 block text-xs font-bold text-text-primary">
						Lý do thực hiện thao tác (lưu vào Nhật ký Quản trị)
					</label>
					<textarea
						bind:this={reasonInputEl}
						id="admin-confirm-reason"
						data-testid="admin-confirm-reason-input"
						rows={2}
						bind:value={reasonVi}
						placeholder="Nhập lý do quản trị rõ ràng để đối soát..."
						class="w-full rounded-xl border border-border-strong bg-bg-canvas p-3 text-xs text-text-primary placeholder:text-text-muted focus:border-brand-yellow focus:shadow-[var(--shadow-focus-yellow)] focus:outline-none"
					></textarea>

					{#if dialogConfig.suggestions.length > 0}
						<div class="mt-1.5 flex flex-wrap gap-1.5">
							{#each dialogConfig.suggestions as chip (chip)}
								<button
									type="button"
									onclick={() => (reasonVi = chip)}
									class="rounded-full border border-border-default bg-bg-subtle px-2.5 py-1 text-[11px] font-semibold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow"
								>
									{chip}
								</button>
							{/each}
						</div>
					{/if}
				</div>

				{#if isDeleteAction}
					<div>
						<label for="admin-confirm-delete-email" class="mb-1 block text-xs font-bold text-error-fg">
							Nhập chính xác email <code class="rounded bg-error-bg px-1 py-0.5 font-mono">{targetUser.email}</code> để mở khóa nút Xóa vĩnh viễn:
						</label>
						<input
							id="admin-confirm-delete-email"
							data-testid="admin-confirm-email-input"
							type="email"
							autocomplete="off"
							bind:value={confirmEmailInput}
							placeholder={targetUser.email}
							class="min-h-[42px] w-full rounded-xl border border-error-fg/40 bg-bg-canvas px-3 text-xs font-semibold text-text-primary placeholder:text-text-muted focus:border-error-fg focus:outline-none"
						/>
					</div>
				{/if}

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
						data-testid="admin-confirm-submit-btn"
						disabled={submitting || !isDeleteEmailMatched}
						class="inline-flex min-h-[42px] items-center justify-center rounded-xl px-4 text-xs font-extrabold transition-colors disabled:cursor-not-allowed disabled:border disabled:border-border-default disabled:bg-bg-subtle disabled:text-text-muted {dialogConfig.destructive
							? 'bg-error-fg text-bg-surface hover:opacity-95'
							: 'bg-brand-yellow text-text-on-yellow hover:bg-brand-yellow-hover active:bg-brand-yellow-active'}"
					>
						{submitting ? 'Đang thực thi...' : dialogConfig.confirmLabel}
					</button>
				</div>
			</form>
		</div>
	</div>
{/if}
