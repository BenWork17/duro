<script lang="ts">
	import {
		BarChart3,
		BrainCircuit,
		CheckCircle2,
		Crown,
		Flame,
		FolderKanban,
		GraduationCap,
		History,
		PenTool,
		Receipt,
		Save,
		UserCog,
		X
	} from '@lucide/svelte';
	import { browser } from '$app/environment';
	import PlanBadge from '$components/billing/PlanBadge.svelte';
	import type {
		AdminUpdateUserPlanRequest,
		AdminUpdateUserRequest,
		AdminUserDetail,
		JlptLevel,
		MasteryVisualState,
		PlanTier
	} from '$types/contracts';

	interface Props {
		open: boolean;
		detail: AdminUserDetail | null;
		loading?: boolean;
		errorVi?: string | null;
		billingEnabled?: boolean;
		onClose: () => void;
		onUpdatePlan?: (userId: string, req: AdminUpdateUserPlanRequest) => Promise<void>;
		onUpdateProfile?: (userId: string, req: AdminUpdateUserRequest) => Promise<void>;
	}

	let {
		open,
		detail,
		loading = false,
		errorVi = null,
		billingEnabled = false,
		onClose,
		onUpdatePlan,
		onUpdateProfile
	}: Props = $props();

	let closeBtnEl = $state<HTMLButtonElement | null>(null);
	let previousFocusEl: HTMLElement | null = null;

	// Plan management form state
	let customTier = $state<PlanTier>('pro');
	let customDurationDays = $state(30);
	let customPlanNote = $state('');
	let planBusy = $state(false);
	let planFeedbackVi = $state<string | null>(null);
	let planErrorVi = $state<string | null>(null);

	// Inline profile edit state
	let editName = $state('');
	let editJlpt = $state<JlptLevel>('N3');
	let profileBusy = $state(false);
	let profileFeedbackVi = $state<string | null>(null);
	let profileErrorVi = $state<string | null>(null);
	let syncedUserId = '';

	$effect(() => {
		const uid = detail?.user?.id ?? '';
		if (uid && uid !== syncedUserId) {
			syncedUserId = uid;
			editName = detail?.user?.displayName ?? '';
			editJlpt = (detail?.user?.targetJlptLevel as JlptLevel) || 'N3';
			customTier = detail?.user?.planTier ?? 'pro';
			customDurationDays = 30;
			customPlanNote = '';
			planFeedbackVi = null;
			planErrorVi = null;
			profileFeedbackVi = null;
			profileErrorVi = null;
		} else if (!uid) {
			syncedUserId = '';
		}
	});

	$effect(() => {
		if (!browser) return;
		if (open) {
			previousFocusEl = document.activeElement as HTMLElement | null;
			queueMicrotask(() => {
				closeBtnEl?.focus();
			});
		} else if (previousFocusEl) {
			const toRestore = previousFocusEl;
			previousFocusEl = null;
			queueMicrotask(() => {
				toRestore?.focus?.();
			});
		}
	});

	const MASTERY_BANDS: Array<{
		key: MasteryVisualState;
		labelVi: string;
		descVi: string;
		surfaceClass: string;
		barColor: string;
	}> = [
		{
			key: 'unseen',
			labelVi: 'Chưa học',
			descVi: 'Mới lưu / chưa ôn lần nào',
			surfaceClass: 'duro-mastery-unseen',
			barColor: 'bg-[#D6CCB8]'
		},
		{
			key: 'learning',
			labelVi: 'Đang làm quen',
			descVi: 'Stability S < 3 ngày',
			surfaceClass: 'duro-mastery-learning',
			barColor: 'bg-[#E5D3A3]'
		},
		{
			key: 'memorizing',
			labelVi: 'Đang ghi nhớ',
			descVi: '3 <= S < 21 ngày',
			surfaceClass: 'duro-mastery-memorizing',
			barColor: 'bg-[#F2CF6B]'
		},
		{
			key: 'fading_due',
			labelVi: 'Sắp quên / Đến hạn',
			descVi: 'Retrievability R < 88% / Ghost',
			surfaceClass: 'duro-mastery-fading',
			barColor: 'bg-[#D97706]'
		},
		{
			key: 'mastered',
			labelVi: 'Đã khắc sâu',
			descVi: 'Stability S >= 21 ngày & R >= 88%',
			surfaceClass: 'duro-mastery-mastered',
			barColor: 'bg-brand-yellow'
		}
	];

	const masteryCounts = $derived(
		detail?.masteryCounts ??
			detail?.user?.studySummary?.masteryCounts ?? {
				unseen: 0,
				learning: 0,
				memorizing: 0,
				fading_due: 0,
				mastered: 0
			}
	);

	const totalMasterySum = $derived(
		Math.max(
			1,
			(masteryCounts.unseen ?? 0) +
				(masteryCounts.learning ?? 0) +
				(masteryCounts.memorizing ?? 0) +
				(masteryCounts.fading_due ?? 0) +
				(masteryCounts.mastered ?? 0)
		)
	);

	const daily14dMax = $derived.by(() => {
		let max = 10;
		for (const pt of detail?.dailyStats14d ?? []) {
			if (pt.completedCount > max) max = pt.completedCount;
			if (pt.targetCount > max) max = pt.targetCount;
		}
		return max;
	});

	function formatDateVi(iso?: string | null): string {
		if (!iso) return '—';
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return '—';
		return d.toLocaleString('vi-VN', {
			day: '2-digit',
			month: '2-digit',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	function shortDateLabel(dateStr: string): string {
		const parts = dateStr.split('-');
		if (parts.length === 3) return `${parts[2]}/${parts[1]}`;
		return dateStr;
	}

	async function applyPlanChange(req: AdminUpdateUserPlanRequest, successText: string) {
		if (!detail?.user || !onUpdatePlan || planBusy) return;
		planBusy = true;
		planErrorVi = null;
		planFeedbackVi = null;
		try {
			await onUpdatePlan(detail.user.id, req);
			planFeedbackVi = successText;
			customPlanNote = '';
		} catch (err) {
			planErrorVi = err instanceof Error ? err.message : 'Không thể cập nhật gói cước người dùng.';
		} finally {
			planBusy = false;
		}
	}

	async function handleCustomPlanSubmit(e: SubmitEvent) {
		e.preventDefault();
		const note = customPlanNote.trim() || undefined;
		await applyPlanChange(
			{
				planTier: customTier,
				planStatus: 'active',
				durationDays: customTier === 'pro' ? Math.max(1, Math.round(Number(customDurationDays) || 30)) : undefined,
				note,
				reasonVi: note
			},
			`Đã cập nhật gói ${customTier.toUpperCase()} thành công.`
		);
	}

	async function handleSaveProfileInline(e: SubmitEvent) {
		e.preventDefault();
		if (!detail?.user || !onUpdateProfile || profileBusy) return;
		const cleanName = editName.trim();
		profileErrorVi = null;
		profileFeedbackVi = null;
		if (cleanName.length < 2) {
			profileErrorVi = 'Tên hiển thị phải có tối thiểu 2 ký tự.';
			return;
		}
		profileBusy = true;
		try {
			await onUpdateProfile(detail.user.id, {
				displayName: cleanName,
				targetJlptLevel: editJlpt
			});
			profileFeedbackVi = 'Đã lưu cập nhật hồ sơ học viên.';
		} catch (err) {
			profileErrorVi = err instanceof Error ? err.message : 'Không thể cập nhật hồ sơ.';
		} finally {
			profileBusy = false;
		}
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (open && e.key === 'Escape') {
			e.preventDefault();
			onClose();
		}
	}}
/>

{#if open}
	<div class="no-print fixed inset-0 z-50 flex justify-end">
		<button
			type="button"
			onclick={onClose}
			aria-label="Đóng ngăn chi tiết tiến độ học viên"
			class="fixed inset-0 bg-text-primary/30 backdrop-blur-[1px]"
		></button>

		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="admin-user-drawer-title"
			data-testid="admin-user-detail-drawer"
			class="relative z-10 flex h-full w-full max-w-[540px] flex-col overflow-hidden border-l border-border-default bg-bg-canvas shadow-2xl"
		>
			<!-- Sticky Drawer Header -->
			<div class="flex items-center justify-between gap-3 border-b border-border-default bg-bg-surface px-5 py-4">
				<div class="min-w-0">
					<div class="flex flex-wrap items-center gap-2">
						<h2 id="admin-user-drawer-title" class="truncate text-base font-extrabold text-text-primary">
							{detail?.user?.displayName || 'Hồ sơ & Tiến độ Học viên'}
						</h2>
						{#if detail?.user}
							<PlanBadge
								tier={detail.user.planTier ?? 'free'}
								planStatus={detail.user.planStatus ?? 'active'}
							/>
						{/if}
					</div>
					{#if detail?.user}
						<p class="truncate text-xs text-text-secondary">
							{detail.user.email} · JLPT {detail.user.targetJlptLevel || 'N3'}
						</p>
					{/if}
				</div>

				<button
					bind:this={closeBtnEl}
					type="button"
					data-testid="admin-drawer-close-btn"
					onclick={onClose}
					aria-label="Đóng ngăn chi tiết học viên"
					class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border-default bg-bg-canvas text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow"
				>
					<X class="h-4 w-4" aria-hidden="true" />
				</button>
			</div>

			<!-- Scrollable Drawer Body -->
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<div
				role="region"
				aria-label="Chi tiết tiến độ học tập FSRS của học viên"
				tabindex="0"
				class="flex-1 space-y-5 overflow-y-auto p-5"
			>
				{#if loading && !detail}
					<div role="status" aria-live="polite" class="space-y-3">
						<p class="text-xs font-semibold text-text-secondary">
							Đang tải dữ liệu tiến độ học tập FSRS...
						</p>
						<div class="h-24 animate-pulse rounded-2xl bg-bg-subtle" aria-hidden="true"></div>
						<div class="h-44 animate-pulse rounded-2xl bg-bg-subtle" aria-hidden="true"></div>
						<div class="h-32 animate-pulse rounded-2xl bg-bg-subtle" aria-hidden="true"></div>
					</div>
				{:else if errorVi}
					<div
						role="alert"
						class="rounded-2xl border border-error-fg/30 bg-error-bg p-4 text-xs font-semibold text-error-fg"
					>
						{errorVi}
					</div>
				{:else if detail}
					{@const summary = detail.user.studySummary}

					<!-- 1. Streak, Retention & Summary Pills -->
					<section class="grid grid-cols-3 gap-2.5">
						<div class="rounded-2xl border border-brand-yellow bg-bg-yellow-soft p-3 text-text-on-yellow">
							<div class="flex items-center gap-1 text-[11px] font-extrabold uppercase">
								<Flame class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								<span>Streak</span>
							</div>
							<p data-testid="drawer-streak-days" class="mt-1 text-xl font-extrabold">
								{summary?.streakDays ?? 0} ngày
							</p>
						</div>

						<div class="rounded-2xl border border-border-default bg-bg-surface p-3">
							<span class="text-[11px] font-extrabold text-text-secondary uppercase">
								Độ bền nhớ R
							</span>
							<p data-testid="drawer-retention-pct" class="mt-1 text-xl font-extrabold text-text-primary">
								{summary?.retentionPct ?? 0}%
							</p>
						</div>

						<div class="rounded-2xl border border-border-default bg-bg-surface p-3">
							<span class="text-[11px] font-extrabold text-text-secondary uppercase">
								Tổng thẻ FSRS
							</span>
							<p data-testid="drawer-total-cards" class="mt-1 text-xl font-extrabold text-text-primary">
								{summary?.totalCards ?? 0}
							</p>
						</div>
					</section>

					<div class="flex flex-wrap items-center gap-2 rounded-2xl border border-border-default bg-bg-surface px-4 py-2.5 text-xs text-text-secondary">
						<span>
							Phiên mở: <strong class="text-text-primary">{detail.activeSessionsCount ?? 0}</strong>
						</span>
						<span>·</span>
						<span>
							Ghost: <strong class="text-brand-yellow-text">{detail.activeGhostCount ?? 0}</strong>
						</span>
						<span>·</span>
						<span>
							Leech: <strong class="text-error-fg">{detail.activeLeechCount ?? 0}</strong>
						</span>
						<span>·</span>
						<span>
							AI hôm nay/tháng: <strong class="text-text-primary">{detail.aiCreditsToday ?? 0}/{detail.aiCreditsMonth ?? 0}</strong>
						</span>
					</div>

					<!-- 1B. Quản lý Gói cước (Free / Pro / Ultra Vĩnh viễn) -->
					{#if onUpdatePlan}
						<section
							data-testid="drawer-plan-management"
							class="space-y-3 rounded-2xl border border-brand-yellow/60 bg-bg-surface p-4 shadow-[var(--shadow-card)]"
						>
							<div class="flex flex-wrap items-center justify-between gap-2">
								<h3 class="flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-text-primary uppercase">
									<Crown class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
									<span>Quản lý Gói cước (Free / Pro / Ultra ∞)</span>
								</h3>
								<PlanBadge
									tier={detail.user.planTier ?? 'free'}
									planStatus={detail.user.planStatus ?? 'active'}
								/>
							</div>

							<p class="text-[11px] text-text-secondary">
								{#if detail.user.planTier === 'pro' && detail.user.planExpiresAt}
									Hết hạn Pro: <strong class="text-text-primary">{formatDateVi(detail.user.planExpiresAt)}</strong>
								{:else if detail.user.planTier === 'ultra'}
									Quyền lợi: <strong class="text-brand-yellow-text">Ultra Vĩnh viễn ∞ (Không hết hạn)</strong>
								{:else}
									Gói lưu trữ: <strong class="text-text-primary">Free tiêu chuẩn</strong>
								{/if}
								{#if !billingEnabled}
									· <span class="text-text-muted">(Toàn web đang ở chế độ mở Free 100%)</span>
								{/if}
							</p>

							{#if planFeedbackVi}
								<p role="status" class="flex items-center gap-1.5 rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3 py-2 text-xs font-bold text-text-on-yellow">
									<CheckCircle2 class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
									<span>{planFeedbackVi}</span>
								</p>
							{/if}
							{#if planErrorVi}
								<p role="alert" class="rounded-xl border border-error-fg/30 bg-error-bg px-3 py-2 text-xs font-semibold text-error-fg">
									{planErrorVi}
								</p>
							{/if}

							<!-- 1-Click Presets -->
							<div class="grid grid-cols-2 gap-2">
								<button
									type="button"
									disabled={planBusy}
									onclick={() =>
										void applyPlanChange(
											{ planTier: 'pro', planStatus: 'active', durationDays: 30, note: 'Admin cấp nhanh +30 ngày Pro' },
											'Đã cấp gói Pro (+30 ngày).'
										)}
									class="rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3 py-2 text-xs font-extrabold text-text-on-yellow transition-colors hover:bg-brand-yellow disabled:opacity-50"
								>
									+30 ngày Pro
								</button>
								<button
									type="button"
									disabled={planBusy}
									onclick={() =>
										void applyPlanChange(
											{ planTier: 'pro', planStatus: 'active', durationDays: 365, note: 'Admin cấp nhanh +365 ngày Pro' },
											'Đã cấp gói Pro (+365 ngày).'
										)}
									class="rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3 py-2 text-xs font-extrabold text-text-on-yellow transition-colors hover:bg-brand-yellow disabled:opacity-50"
								>
									+365 ngày Pro
								</button>
								<button
									type="button"
									disabled={planBusy}
									onclick={() =>
										void applyPlanChange(
											{ planTier: 'ultra', planStatus: 'active', note: 'Admin cấp Ultra Vĩnh viễn' },
											'Đã cấp gói Ultra Vĩnh viễn ∞.'
										)}
									class="inline-flex items-center justify-center gap-1 rounded-xl bg-brand-yellow px-3 py-2 text-xs font-extrabold text-text-on-yellow transition-colors hover:bg-brand-yellow-hover disabled:opacity-50"
								>
									<Crown class="h-3.5 w-3.5" aria-hidden="true" />
									<span>Cấp Ultra Vĩnh viễn ∞</span>
								</button>
								<button
									type="button"
									disabled={planBusy}
									onclick={() =>
										void applyPlanChange(
											{ planTier: 'free', planStatus: 'active', note: 'Admin thu hồi về gói Free' },
											'Đã chuyển tài khoản về gói Free.'
										)}
									class="rounded-xl border border-border-strong bg-bg-canvas px-3 py-2 text-xs font-bold text-text-primary transition-colors hover:border-error-fg/40 hover:bg-error-bg hover:text-error-fg disabled:opacity-50"
								>
									Thu hồi về Free
								</button>
							</div>

							<!-- Custom Duration & Note Form -->
							<form onsubmit={handleCustomPlanSubmit} class="space-y-2 rounded-xl border border-border-default bg-bg-canvas p-3">
								<p class="text-[11px] font-bold text-text-secondary">Tùy chỉnh gói, số ngày &amp; ghi chú:</p>
								<div class="grid grid-cols-2 gap-2">
									<select
										aria-label="Chọn gói tùy chỉnh"
										bind:value={customTier}
										class="min-h-[36px] rounded-lg border border-border-strong bg-bg-surface px-2.5 text-xs font-bold text-text-primary focus:border-brand-yellow focus:outline-none"
									>
										<option value="free">Free</option>
										<option value="pro">Pro</option>
										<option value="ultra">Ultra Vĩnh viễn ∞</option>
									</select>

									<input
										type="number"
										min="1"
										max="3650"
										disabled={customTier !== 'pro'}
										aria-label="Số ngày hiệu lực Pro"
										bind:value={customDurationDays}
										placeholder="Số ngày Pro"
										class="min-h-[36px] rounded-lg border border-border-strong bg-bg-surface px-2.5 text-xs font-bold text-text-primary focus:border-brand-yellow focus:outline-none disabled:bg-bg-subtle disabled:text-text-muted"
									/>
								</div>
								<div class="flex gap-2">
									<input
										type="text"
										bind:value={customPlanNote}
										placeholder="Ghi chú cấp gói / mã đối soát..."
										class="min-h-[36px] flex-1 rounded-lg border border-border-strong bg-bg-surface px-2.5 text-xs text-text-primary focus:border-brand-yellow focus:outline-none"
									/>
									<button
										type="submit"
										disabled={planBusy}
										class="rounded-lg bg-brand-yellow px-3 text-xs font-extrabold text-text-on-yellow hover:bg-brand-yellow-hover disabled:opacity-50"
									>
										Áp dụng
									</button>
								</div>
							</form>

							<!-- Recent Billing Events Ledger -->
							{#if detail.billingEvents && detail.billingEvents.length > 0}
								<div class="pt-1">
									<p class="flex items-center gap-1 text-[11px] font-extrabold text-text-secondary uppercase">
										<Receipt class="h-3.5 w-3.5 text-brand-yellow-text" aria-hidden="true" />
										<span>Lịch sử biến động gói gần đây ({detail.billingEvents.length})</span>
									</p>
									<ul class="mt-1.5 divide-y divide-border-default text-[11px]">
										{#each detail.billingEvents.slice(0, 6) as evt (evt.id)}
											<li class="py-1.5">
												<div class="flex items-center justify-between gap-2">
													<span class="font-bold text-text-primary">
														{evt.fromTier.toUpperCase()} → {evt.toTier.toUpperCase()}
													</span>
													<span class="font-mono text-[10px] text-text-muted">{formatDateVi(evt.createdAt)}</span>
												</div>
												{#if evt.noteVi}
													<p class="text-text-secondary">{evt.noteVi}</p>
												{/if}
											</li>
										{/each}
									</ul>
								</div>
							{/if}
						</section>
					{/if}

					<!-- 1C. Inline Chỉnh sửa hồ sơ -->
					{#if onUpdateProfile}
						<form
							onsubmit={handleSaveProfileInline}
							class="space-y-2.5 rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]"
						>
							<h3 class="flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-text-primary uppercase">
								<UserCog class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
								<span>Chỉnh sửa hồ sơ nhanh</span>
							</h3>

							{#if profileFeedbackVi}
								<p role="status" class="rounded-lg border border-brand-yellow bg-bg-yellow-soft px-3 py-1.5 text-xs font-bold text-text-on-yellow">
									{profileFeedbackVi}
								</p>
							{/if}
							{#if profileErrorVi}
								<p role="alert" class="rounded-lg border border-error-fg/30 bg-error-bg px-3 py-1.5 text-xs font-semibold text-error-fg">
									{profileErrorVi}
								</p>
							{/if}

							<div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
								<input
									type="text"
									minlength={2}
									aria-label="Tên hiển thị học viên"
									bind:value={editName}
									class="min-h-[38px] rounded-xl border border-border-strong bg-bg-canvas px-3 text-xs font-semibold text-text-primary focus:border-brand-yellow focus:outline-none sm:col-span-2"
								/>
								<select
									aria-label="Mục tiêu JLPT học viên"
									bind:value={editJlpt}
									class="min-h-[38px] rounded-xl border border-border-strong bg-bg-canvas px-2.5 text-xs font-bold text-text-primary focus:border-brand-yellow focus:outline-none"
								>
									<option value="N5">JLPT N5</option>
									<option value="N4">JLPT N4</option>
									<option value="N3">JLPT N3</option>
									<option value="N2">JLPT N2</option>
									<option value="N1">JLPT N1</option>
								</select>
							</div>
							<div class="flex justify-end">
								<button
									type="submit"
									disabled={profileBusy}
									class="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-border-strong bg-bg-canvas px-3.5 text-xs font-bold text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow disabled:opacity-50"
								>
									<Save class="h-3.5 w-3.5" aria-hidden="true" />
									<span>{profileBusy ? 'Đang lưu...' : 'Lưu hồ sơ'}</span>
								</button>
							</div>
						</form>
					{/if}

					<!-- 2. Bản đồ 5 màu FSRS (MasteryVisualState) -->
					<section
						data-testid="drawer-fsrs-mastery-map"
						class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]"
					>
						<div class="flex items-center justify-between gap-2">
							<h3 class="flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-text-primary uppercase">
								<BrainCircuit class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
								<span>Bản đồ 5 Cấp Độ Phủ Trí Nhớ FSRS v5</span>
							</h3>
							<span class="text-[11px] font-bold text-text-secondary">
								{summary?.totalCards ?? 0} thẻ đồng bộ
							</span>
						</div>

						<!-- Proportional 5-level warm progress bar -->
						<div
							class="mt-3 flex h-3 w-full overflow-hidden rounded-full border border-border-default bg-bg-subtle"
							aria-hidden="true"
						>
							{#each MASTERY_BANDS as band (band.key)}
								{@const count = masteryCounts[band.key] ?? 0}
								{#if count > 0}
									<div
										style="width: {(count / totalMasterySum) * 100}%"
										class="{band.barColor} transition-all"
									></div>
								{/if}
							{/each}
						</div>

						<div class="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
							{#each MASTERY_BANDS as band (band.key)}
								{@const count = masteryCounts[band.key] ?? 0}
								<div
									class="flex items-center justify-between rounded-xl border px-3 py-2 {band.surfaceClass}"
								>
									<div class="min-w-0">
										<p class="text-xs font-extrabold">{band.labelVi}</p>
										<p class="truncate text-[10px]">{band.descVi}</p>
									</div>
									<span class="ml-2 text-sm font-extrabold">{count}</span>
								</div>
							{/each}
						</div>
					</section>

					<!-- 2B. Biểu đồ mini hoạt động 14 ngày (dailyStats14d) -->
					{#if detail.dailyStats14d && detail.dailyStats14d.length > 0}
						<section class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]">
							<div class="flex items-center justify-between gap-2">
								<h3 class="flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-text-primary uppercase">
									<BarChart3 class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
									<span>Hoạt động ôn tập 14 ngày gần nhất</span>
								</h3>
								<span class="text-[11px] text-text-muted">{detail.dailyStats14d.length} ngày có dữ liệu</span>
							</div>

							<div class="mt-3 flex h-24 items-end gap-1.5 rounded-xl bg-bg-canvas px-2.5 pt-3 pb-2">
								{#each detail.dailyStats14d as pt (pt.studyDateLocal)}
									{@const heightPct = Math.max(12, Math.min(100, Math.round((pt.completedCount / daily14dMax) * 100)))}
									<div
										class="flex h-full flex-1 flex-col items-center justify-end"
										title="{pt.studyDateLocal}: {pt.completedCount}/{pt.targetCount} thẻ · {Math.round(pt.durationSeconds / 60)} phút"
									>
										<div
											style="height: {heightPct}%"
											class="w-full max-w-[18px] rounded-t-sm bg-brand-yellow"
										></div>
										<span class="mt-1 text-[9px] font-semibold text-text-muted">
											{shortDateLabel(pt.studyDateLocal)}
										</span>
									</div>
								{/each}
							</div>
						</section>
					{/if}

					<!-- 3. Sổ tay từ vựng (notebooks) -->
					<section
						data-testid="drawer-notebooks-section"
						class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]"
					>
						<h3 class="flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-text-primary uppercase">
							<FolderKanban class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							<span>Sổ tay đã đồng bộ ({detail.notebooks?.length ?? 0})</span>
						</h3>

						{#if !detail.notebooks || detail.notebooks.length === 0}
							<p class="mt-2 text-xs text-text-secondary">Chưa có sổ tay nào được đồng bộ.</p>
						{:else}
							<ul class="mt-2.5 divide-y divide-border-default">
								{#each detail.notebooks as nb (nb.id)}
									<li class="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
										<div class="min-w-0">
											<p class="truncate text-xs font-bold text-text-primary">{nb.name}</p>
											<p class="text-[10px] text-text-muted">
												Cập nhật: {formatDateVi(nb.updatedAt)}
											</p>
										</div>
										<span
											class="shrink-0 rounded-full border border-brand-yellow bg-bg-yellow-soft px-2.5 py-0.5 text-[11px] font-extrabold text-text-on-yellow"
										>
											{nb.cardCount} thẻ
										</span>
									</li>
								{/each}
							</ul>
						{/if}
					</section>

					<!-- 4. Phiên tập chép Kanji Genkouyoushi -->
					<section
						data-testid="drawer-kanji-section"
						class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]"
					>
						<h3 class="flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-text-primary uppercase">
							<PenTool class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							<span>Lịch sử Tập chép Kanji ({detail.kanjiCopyLogs?.length ?? 0})</span>
						</h3>

						{#if !detail.kanjiCopyLogs || detail.kanjiCopyLogs.length === 0}
							<p class="mt-2 text-xs text-text-secondary">
								Chưa có phiên luyện viết Kanji Genkouyoushi nào.
							</p>
						{:else}
							<ul class="mt-2.5 space-y-2">
								{#each detail.kanjiCopyLogs.slice(0, 8) as log (log.id)}
									<li class="flex items-center justify-between gap-2 rounded-xl border border-border-default bg-bg-canvas px-3 py-2">
										<div class="flex items-center gap-2.5">
											<span class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-brand-yellow bg-bg-yellow-tint font-jp text-base font-extrabold text-text-on-yellow">
												{log.kanji}
											</span>
											<div>
												<p class="text-xs font-bold text-text-primary">
													{log.completedCells}/{log.totalCells} ô chữ điền
												</p>
												<p class="text-[10px] text-text-muted">{formatDateVi(log.updatedAt)}</p>
											</div>
										</div>
										<span class="rounded-full border border-brand-yellow/60 bg-bg-yellow-tint px-2.5 py-0.5 text-[11px] font-extrabold text-text-on-yellow">
											{Math.round(
												log.stage3AvgAccuracy <= 1
													? log.stage3AvgAccuracy * 100
													: log.stage3AvgAccuracy
											)}% nét chuẩn
										</span>
									</li>
								{/each}
							</ul>
						{/if}
					</section>

					<!-- 5. Lịch sử Thi thử JLPT CBT -->
					<section
						data-testid="drawer-jlpt-section"
						class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]"
					>
						<h3 class="flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-text-primary uppercase">
							<GraduationCap class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							<span>Bài thi thử JLPT CBT ({detail.examAttempts?.length ?? 0})</span>
						</h3>

						{#if !detail.examAttempts || detail.examAttempts.length === 0}
							<p class="mt-2 text-xs text-text-secondary">Chưa có bài thi thử JLPT nào.</p>
						{:else}
							<ul class="mt-2.5 space-y-2">
								{#each detail.examAttempts.slice(0, 6) as ex (ex.id)}
									<li class="flex items-center justify-between gap-2 rounded-xl border border-border-default bg-bg-canvas px-3 py-2">
										<div class="min-w-0">
											<p class="truncate text-xs font-bold text-text-primary">
												{ex.examTitleVi || ex.examId} ({ex.jlptLevel})
											</p>
											<p class="text-[10px] text-text-muted">{formatDateVi(ex.updatedAt)}</p>
										</div>
										<span
											class="shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold {ex.passed
												? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
												: 'border-border-strong bg-bg-subtle text-text-secondary'}"
										>
											{ex.totalScore}/{ex.maxScore} · {ex.passed ? 'ĐẠT' : 'CHƯA ĐẠT'}
										</span>
									</li>
								{/each}
							</ul>
						{/if}
					</section>

					<!-- 6. Nhật ký Quản trị gần nhất trên tài khoản này -->
					<section
						data-testid="drawer-audit-section"
						class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]"
					>
						<h3 class="flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-text-primary uppercase">
							<History class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							<span>Nhật ký quản trị liên quan ({detail.recentAuditLogs?.length ?? 0})</span>
						</h3>

						{#if !detail.recentAuditLogs || detail.recentAuditLogs.length === 0}
							<p class="mt-2 text-xs text-text-secondary">
								Chưa có thao tác quản trị nào ghi nhận trên tài khoản này.
							</p>
						{:else}
							<ul class="mt-2.5 divide-y divide-border-default text-xs">
								{#each detail.recentAuditLogs.slice(0, 6) as entry (entry.id)}
									<li class="space-y-0.5 py-2 first:pt-0 last:pb-0">
										<p class="font-bold text-text-primary">{entry.summaryVi}</p>
										{#if entry.reasonVi}
											<p class="text-[11px] text-brand-yellow-text">Lý do: {entry.reasonVi}</p>
										{/if}
										<p class="text-[10px] text-text-muted">
											{entry.actorName || entry.actorEmail} · {formatDateVi(entry.createdAt)}
										</p>
									</li>
								{/each}
							</ul>
						{/if}
					</section>
				{/if}
			</div>
		</div>
	</div>
{/if}
