<script lang="ts">
	import {
		applyBacklogRescueStrategy,
		toggleVacationFreeze,
		updateUserSettings,
		type UserUnifiedSettings
	} from '$db/duro-db';
	import { entitlements } from '$runes/entitlements.svelte';
	import {
		CalendarClock,
		Crown,
		Flame,
		LifeBuoy,
		PauseCircle,
		PlayCircle,
		RotateCcw,
		ShieldCheck,
		Sprout,
		Star,
		X,
		Zap
	} from '@lucide/svelte';

	interface Props {
		open: boolean;
		settings: UserUnifiedSettings;
		overdueCount: number;
		onClose: () => void;
	}

	let { open, settings, overdueCount, onClose }: Props = $props();

	let plannedDays = $state(4);
	let busy = $state(false);
	let statusBanner = $state<string | null>(null);

	const freezeLocked = $derived(entitlements.showBillingUI && !entitlements.can('vacationFreeze'));

	async function handleToggleFreeze(activate: boolean) {
		if (busy) return;
		if (activate && freezeLocked) {
			entitlements.openUpgradeModal({
				feature: 'vacationFreeze',
				titleVi: 'Đóng băng Kỳ nghỉ (Vacation Freeze)',
				descVi:
					'Nâng cấp gói Pro để bật khiên bảo vệ chuỗi Streak và tự động tịnh tiến lịch ôn tập FSRS khi bận thi cử hoặc đi du lịch.'
			});
			return;
		}
		busy = true;
		try {
			await toggleVacationFreeze(activate, plannedDays);
			statusBanner = activate
				? `Đã bật Đóng băng Kỳ nghỉ (${plannedDays} ngày): Chuỗi Streak được bảo vệ và tạm ngưng phát thẻ mới.`
				: 'Đã mở khóa kỳ nghỉ và tự động dời lịch ôn tập tương ứng để không bị dồn thẻ!';
		} finally {
			busy = false;
		}
	}

	async function handleRescue(strategy: 'retrievability_7d' | 'safe_postpone' | 'micro_restart') {
		if (busy) return;
		busy = true;
		try {
			const res = await applyBacklogRescueStrategy(strategy);
			statusBanner = res.messageVi;
		} finally {
			busy = false;
		}
	}

	async function handleExitRescueMode() {
		if (busy) return;
		busy = true;
		try {
			await updateUserSettings({ backlogRescueMode: 'off' });
			statusBanner =
				'Đã thoát chế độ Giải cứu Tồn đọng và mở khóa lại hạn ngạch từ mới hằng ngày!';
		} finally {
			busy = false;
		}
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (!open) return;
		if (e.key === 'Escape') {
			e.preventDefault();
			onClose();
		}
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if open}
	<div
		class="fixed inset-0 z-50 flex items-center justify-center p-4"
	>
		<button
			type="button"
			onclick={onClose}
			aria-label="Đóng cửa sổ đóng băng kỳ nghỉ"
			class="fixed inset-0 bg-text-primary/35 backdrop-blur-[2px]"
		></button>
		<div
			role="dialog"
			aria-modal="true"
			aria-label="Chế độ Đóng băng Kỳ nghỉ và Phễu Giải cứu Bài tồn đọng"
			class="relative z-10 max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card-hover sm:p-6"
		>
			<div class="flex items-start justify-between gap-3 border-b border-border-default pb-4">
				<div>
					<span
						class="inline-flex items-center gap-1.5 rounded-full bg-bg-yellow-soft px-3 py-1 text-xs font-semibold text-text-on-yellow"
					>
						<ShieldCheck class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						Hệ thống Chống Quá Tải & Chống Bỏ Cuộc
					</span>
					<h2 class="mt-1.5 text-lg font-bold text-text-primary sm:text-xl">
						Đóng băng Kỳ nghỉ & Phễu Giải cứu Bài tồn đọng
					</h2>
				</div>
				<button
					type="button"
					onclick={onClose}
					class="rounded-xl border border-border-default bg-bg-subtle p-2 text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary"
					aria-label="Đóng cửa sổ"
				>
					<X class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				</button>
			</div>

			{#if statusBanner}
				<div
					role="status"
					class="mt-4 rounded-xl border border-brand-yellow bg-bg-yellow-tint px-4 py-3 text-sm font-medium text-text-on-yellow"
				>
					{statusBanner}
				</div>
			{/if}

			<!-- SECTION 1: VACATION FREEZE -->
			<section class="mt-5 rounded-2xl border border-border-default bg-bg-canvas p-4">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="flex items-center gap-2">
						<CalendarClock class="h-5 w-5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						<h3 class="text-base font-bold text-text-primary">
							1. Đóng băng Kỳ nghỉ (Vacation Freeze 1–14 ngày)
						</h3>
						{#if freezeLocked}
							<span class="inline-flex items-center gap-1 rounded-full bg-brand-yellow px-2 py-0.5 text-[10px] font-bold text-text-on-yellow">
								<Crown class="h-3 w-3" strokeWidth={2} aria-hidden="true" />
								PRO
							</span>
						{/if}
					</div>
					<span
						class="rounded-full px-2.5 py-0.5 text-xs font-bold {settings.vacationFreeze.isActive
							? 'bg-brand-yellow text-text-on-yellow'
							: 'bg-bg-subtle text-text-secondary'}"
					>
						{settings.vacationFreeze.isActive ? 'Đang bật khiên bảo vệ' : 'Đang hoạt động bình thường'}
					</span>
				</div>
				<p class="mt-1.5 text-sm text-text-secondary">
					Khi bận thi cử, công tác hoặc du lịch: bật đóng băng để khóa thẻ mới, giữ nguyên chuỗi
					<strong class="inline-flex items-center gap-1 align-baseline text-text-primary">
						<Flame class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						<span>{settings.streakDays} ngày Streak</span>
					</strong>, và tự động tịnh tiến lịch FSRS khi quay lại để hàng đợi không bị "nổ tung".
				</p>

				{#if settings.vacationFreeze.isActive}
					<div class="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-bg-yellow-soft p-3 text-text-on-yellow">
						<div class="text-xs font-medium">
							Dự kiến nghỉ: <strong>{settings.vacationFreeze.plannedDays} ngày</strong> · Bấm kết thúc
							kỳ nghỉ bất cứ lúc nào để tiếp tục học êm ái.
						</div>
						<button
							type="button"
							disabled={busy}
							onclick={() => handleToggleFreeze(false)}
							class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs font-bold text-text-on-yellow transition hover:bg-brand-yellow-hover disabled:opacity-50"
						>
							<PlayCircle class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
							Kết thúc kỳ nghỉ & Học lại ngay
						</button>
					</div>
				{:else}
					<div class="mt-3 flex flex-wrap items-center gap-3">
						<label class="flex items-center gap-2 text-xs font-semibold text-text-primary">
							<span>Số ngày tạm nghỉ:</span>
							<select
								bind:value={plannedDays}
								class="rounded-xl border border-border-strong bg-bg-surface px-3 py-1.5 text-sm font-semibold text-text-primary"
							>
								{#each [1, 2, 3, 4, 5, 7, 10, 14] as d (d)}
									<option value={d}>{d} ngày</option>
								{/each}
							</select>
						</label>

						<button
							type="button"
							disabled={busy}
							onclick={() => handleToggleFreeze(true)}
							class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs font-bold text-text-on-yellow transition hover:bg-brand-yellow-hover disabled:opacity-50"
						>
							{#if freezeLocked}
								<Crown class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
								<span>Mở khóa Đóng băng (Pro)</span>
							{:else}
								<PauseCircle class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
								<span>Bật Đóng băng Giữ Streak</span>
							{/if}
						</button>
					</div>
				{/if}
			</section>

			<!-- SECTION 2: BACKLOG TRIAGE WIZARD -->
			<section class="mt-5 rounded-2xl border border-border-default bg-bg-canvas p-4">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="flex items-center gap-2">
						<LifeBuoy class="h-5 w-5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						<h3 class="text-base font-bold text-text-primary">
							2. Phễu Giải cứu Bài tồn đọng (Backlog Triage)
						</h3>
					</div>
					<span class="rounded-full bg-bg-yellow-soft px-2.5 py-0.5 text-xs font-bold text-brand-yellow-text">
						{overdueCount} thẻ đang chờ ôn
					</span>
				</div>
				<p class="mt-1.5 text-sm text-text-secondary">
					Nếu lỡ nghỉ vài ngày khiến bài ôn dồn lại, chọn 1 trong 3 chiến lược toán học FSRS dưới đây
					thay vì cố nhồi nhét gây kiệt sức:
				</p>

				{#if settings.backlogRescueMode !== 'off'}
					<div class="mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-brand-yellow bg-bg-yellow-tint px-3.5 py-2.5 text-xs text-text-on-yellow">
						<span class="inline-flex items-center gap-1.5 font-semibold">
							<LifeBuoy class="h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							<span>
								Đang kích hoạt Giải cứu Tồn đọng (<strong>{settings.backlogRescueMode}</strong>) · Tạm
								ngưng phát từ mới
							</span>
						</span>
						<button
							type="button"
							disabled={busy}
							onclick={handleExitRescueMode}
							class="inline-flex items-center gap-1 rounded-lg bg-bg-surface px-3 py-1.5 text-xs font-bold text-text-primary transition hover:bg-bg-yellow-soft disabled:opacity-50"
						>
							<RotateCcw class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
							Thoát chế độ Giải cứu & Mở lại từ mới
						</button>
					</div>
				{/if}

				<div class="mt-3 grid gap-2.5">
					<button
						type="button"
						disabled={busy}
						onclick={() => handleRescue('retrievability_7d')}
						class="flex flex-col items-start rounded-xl border border-brand-yellow bg-bg-yellow-soft/70 p-3.5 text-left transition hover:bg-bg-yellow-soft"
					>
						<div class="flex w-full items-center justify-between gap-2">
							<span class="inline-flex items-center gap-1.5 text-sm font-bold text-text-on-yellow">
								<Star class="h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
								<span>Khuyên dùng: San tải Thông minh 7 ngày (Retrievability Rescue)</span>
							</span>
							<span
								class="shrink-0 rounded-full bg-brand-yellow px-2.5 py-0.5 text-[11px] font-bold text-text-on-yellow"
							>
								Tối ưu R ≈ 65%–89%
							</span>
						</div>
						<span class="mt-1 text-xs text-text-primary">
							Tạm khóa thẻ mới, mỗi ngày chỉ rút tối đa 18 thẻ có xác suất cứu sống trí nhớ cao nhất
							hôm nay và rải đều phần còn lại sang 7 ngày.
						</span>
					</button>

					<button
						type="button"
						disabled={busy}
						onclick={() => handleRescue('safe_postpone')}
						class="flex flex-col items-start rounded-xl border border-border-default bg-bg-surface p-3.5 text-left transition hover:border-brand-yellow hover:bg-bg-yellow-tint"
					>
						<span class="inline-flex items-center gap-1.5 text-sm font-bold text-text-primary">
							<Sprout class="h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							<span>Giãn lịch Êm ái (FSRS Safe Postpone cho thẻ S ≥ 21 ngày)</span>
						</span>
						<span class="mt-1 text-xs text-text-secondary">
							Dời các thẻ đã khắc sâu (mỗi ngày trễ chỉ giảm &lt; 0.3% xác suất nhớ) sang 10 ngày tới,
							giữ lại ngay hôm nay các thẻ trí nhớ còn mỏng.
						</span>
					</button>

					<button
						type="button"
						disabled={busy}
						onclick={() => handleRescue('micro_restart')}
						class="flex flex-col items-start rounded-xl border border-border-default bg-bg-surface p-3.5 text-left transition hover:border-brand-yellow hover:bg-bg-yellow-tint"
					>
						<span class="inline-flex items-center gap-1.5 text-sm font-bold text-text-primary">
							<Zap class="h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							<span>Phiên Khởi động lại 5 Phút (Micro-Restart 10 thẻ)</span>
						</span>
						<span class="mt-1 text-xs text-text-secondary">
							Chỉ giữ đúng 10 thẻ quen thuộc nhất hôm nay để lấy lại cảm giác chiến thắng trước.
						</span>
					</button>
				</div>
			</section>
		</div>
	</div>
{/if}
