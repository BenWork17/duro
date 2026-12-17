<script lang="ts">
	import { CloudUpload } from '@lucide/svelte';
	import { authStore } from '$runes/auth-sync.svelte';

	interface Props {
		compact?: boolean;
	}

	let { compact = false }: Props = $props();

	const preview = $derived(authStore.guestPreview.current);
	const hasRealGuestData = $derived(
		Boolean(preview?.hasGuestData) &&
			((preview?.srsCardCount ?? 0) > 0 ||
				(preview?.customNotebookCount ?? 0) > 0 ||
				(preview?.kanjiSessionCount ?? 0) > 0 ||
				(preview?.examAttemptCount ?? 0) > 0)
	);
</script>

{#if hasRealGuestData}
	<div
		data-testid="guest-merge-notice"
		class="rounded-2xl border border-brand-yellow bg-bg-yellow-soft text-text-on-yellow {compact
			? 'p-3.5'
			: 'p-4'}"
	>
		<div class="flex items-start gap-3">
			<span
				class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-yellow text-text-on-yellow shadow-2xs"
				aria-hidden="true"
			>
				<CloudUpload class="h-4 w-4" />
			</span>

			<div class="min-w-0 flex-1">
				<p class="text-xs font-extrabold tracking-wide text-text-on-yellow uppercase">
					Tự động gộp dữ liệu học thử (0 mất mát)
				</p>
				<p class="mt-1 text-xs leading-relaxed font-medium text-text-on-yellow">
					Phát hiện <strong>{preview?.srsCardCount ?? 0} thẻ FSRS</strong> &amp;
					<strong>{preview?.notebookCount ?? 0} sổ tay</strong> bạn đã học trên máy{#if (preview?.streakDays ?? 0) > 0}
						(chuỗi Streak <strong>{preview.streakDays} ngày</strong>){/if} — toàn bộ sẽ tự động gộp an toàn vào tài khoản ngay sau khi xác thực.
				</p>
			</div>
		</div>
	</div>
{/if}
