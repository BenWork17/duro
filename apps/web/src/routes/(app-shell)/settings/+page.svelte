<script lang="ts">
	import {
		AlertTriangle,
		BookCheck,
		BrainCircuit,
		CheckCircle2,
		Cloud,
		Compass,
		Crown,
		Database,
		Eye,
		EyeOff,
		Flower2,
		HardDrive,
		Info,
		KeyRound,
		LogIn,
		LogOut,
		PenTool,
		RefreshCw,
		Settings,
		ShieldCheck,
		SlidersHorizontal,
		Sparkles,
		Target,
		Ticket,
		Trash2,
		User,
		UserPlus,
		Volume2
	} from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import GuestMergeNoticeCard from '$components/auth/GuestMergeNoticeCard.svelte';
	import PasswordStrengthMeter from '$components/auth/PasswordStrengthMeter.svelte';
	import FeatureGate from '$components/billing/FeatureGate.svelte';
	import PlanBadge from '$components/billing/PlanBadge.svelte';
	import { clearDemoSeedData } from '$db/duro-db';
	import {
		cancelJapaneseSpeech,
		getJapaneseVoices,
		isJapaneseTtsSupported
	} from '$japanese/tts';
	import { authStore } from '$runes/auth-sync.svelte';
	import { entitlements } from '$runes/entitlements.svelte';
	import {
		uiPrefs,
		type FsrsRetentionPreset,
		type KanjiGradingProfile
	} from '$runes/ui-prefs.svelte';
	import type { JlptLevel } from '$types/contracts';

	const JLPT_LEVELS: Array<{ level: JlptLevel; desc: string }> = [
		{ level: 'N5', desc: 'Sơ cấp nền tảng (~800 từ, 100 Kanji)' },
		{ level: 'N4', desc: 'Giao tiếp cơ bản (~1.500 từ, 300 Kanji)' },
		{ level: 'N3', desc: 'Trung cấp thực tế (~3.750 từ, 650 Kanji)' },
		{ level: 'N2', desc: 'Công sở & Đọc báo (~6.000 từ, 1.000 Kanji)' },
		{ level: 'N1', desc: 'Cao cấp học thuật (~10.000+ từ, 2.136 Kanji)' }
	];

	const TTS_RATES: Array<{ rate: number; label: string }> = [
		{ rate: 0.75, label: '0.75x (Nghe chậm)' },
		{ rate: 0.9, label: '0.90x (Vừa phải)' },
		{ rate: 1.0, label: '1.00x (Chuẩn bản xứ)' },
		{ rate: 1.15, label: '1.15x (Luyện phản xạ)' },
		{ rate: 1.25, label: '1.25x (Tốc độ JLPT N2/N1)' }
	];

	const FSRS_PRESETS: Array<{ value: FsrsRetentionPreset; title: string; note: string }> = [
		{
			value: 0.85,
			title: '85% — Nhịp độ Thư thả',
			note: 'Giảm ~30% khối lượng thẻ ôn mỗi ngày, phù hợp khi bận rộn.'
		},
		{
			value: 0.9,
			title: '90% — Điểm cân bằng Vàng (Khuyên dùng)',
			note: 'Tối ưu giữa tốc độ nhớ lâu dài và thời gian 15 phút/ngày.'
		},
		{
			value: 0.93,
			title: '93% — Nước rút trước kỳ thi JLPT',
			note: 'Ôn dày hơn để khóa chặt độ chính xác cao nhất trong phòng thi.'
		}
	];

	let jaVoices = $state<SpeechSynthesisVoice[]>([]);
	let ttsSupported = $state(true);
	let savedNotice = $state(false);
	let savedNoticeTimer: ReturnType<typeof setTimeout> | null = null;

	// Account, Cloud Sync & Password Security State
	let editDisplayName = $state('');
	let lastLoadedUserId = '';
	let savingProfile = $state(false);
	let syncingManual = $state(false);
	let showPasswordPanel = $state(false);
	let currentPassword = $state('');
	let newPassword = $state('');
	let showCurrentPw = $state(false);
	let showNewPw = $state(false);
	let changingPassword = $state(false);
	let accountMessageVi = $state<string | null>(null);
	let accountErrorVi = $state<string | null>(null);

	// Billing Redeem & BYOK State
	let redeemCode = $state('');
	let redeemingCode = $state(false);
	let redeemFeedbackVi = $state<string | null>(null);
	let redeemErrorVi = $state<string | null>(null);

	let byokInput = $state(entitlements.byokKey);
	let showByokKey = $state(false);
	let verifyingByok = $state(false);
	let byokFeedbackVi = $state<string | null>(null);
	let byokErrorVi = $state<string | null>(null);

	// Demo Data Reset State
	let confirmClearDemo = $state(false);
	let clearingDemo = $state(false);
	let clearDemoResultVi = $state<string | null>(null);

	const hasPasswordProvider = $derived(
		(authStore.user?.authProviders ?? ['password']).includes('password')
	);

	$effect(() => {
		const uid = authStore.user?.id ?? '';
		if (uid && uid !== lastLoadedUserId) {
			lastLoadedUserId = uid;
			editDisplayName = authStore.user?.displayName ?? '';
		} else if (!uid) {
			lastLoadedUserId = '';
			editDisplayName = '';
		}
	});

	$effect(() => {
		void uiPrefs.syncWithDexie();
		ttsSupported = isJapaneseTtsSupported();
		if (!ttsSupported) return;
		const loadVoices = () => {
			jaVoices = getJapaneseVoices();
		};
		loadVoices();
		window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
		return () => {
			window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
			if (savedNoticeTimer) clearTimeout(savedNoticeTimer);
			cancelJapaneseSpeech();
		};
	});

	function flashSaved() {
		savedNotice = true;
		if (savedNoticeTimer) clearTimeout(savedNoticeTimer);
		savedNoticeTimer = setTimeout(() => {
			savedNotice = false;
		}, 1800);
	}

	async function handleSaveDisplayName(e: SubmitEvent) {
		e.preventDefault();
		const clean = editDisplayName.trim();
		accountErrorVi = null;
		accountMessageVi = null;
		if (clean.length < 2) {
			accountErrorVi = 'Tên hiển thị cần có tối thiểu 2 ký tự.';
			return;
		}
		savingProfile = true;
		try {
			await authStore.updateProfile({
				displayName: clean,
				targetJlptLevel: uiPrefs.targetJlpt
			});
			accountMessageVi = 'Đã cập nhật hồ sơ tài khoản thành công.';
			flashSaved();
		} catch (err) {
			accountErrorVi = err instanceof Error ? err.message : 'Không thể cập nhật hồ sơ.';
		} finally {
			savingProfile = false;
		}
	}

	async function handleManualSync() {
		if (syncingManual) return;
		syncingManual = true;
		accountErrorVi = null;
		accountMessageVi = null;
		try {
			const res = await authStore.syncNow();
			if (res && !authStore.syncErrorVi) {
				accountMessageVi = 'Đã đồng bộ dữ liệu học tập FSRS thành công.';
				flashSaved();
			} else if (authStore.syncErrorVi) {
				accountErrorVi = authStore.syncErrorVi;
			} else {
				accountErrorVi = 'Chưa thể đồng bộ lúc này. Vui lòng kiểm tra kết nối mạng và thử lại.';
			}
		} catch (err) {
			accountErrorVi = err instanceof Error ? err.message : 'Đồng bộ không thành công.';
		} finally {
			syncingManual = false;
		}
	}

	async function handlePasswordChange(e: SubmitEvent) {
		e.preventDefault();
		accountErrorVi = null;
		accountMessageVi = null;
		if (!currentPassword) {
			accountErrorVi = 'Vui lòng nhập mật khẩu hiện tại.';
			return;
		}
		if (newPassword.length < 8) {
			accountErrorVi = 'Mật khẩu mới cần có tối thiểu 8 ký tự.';
			return;
		}
		changingPassword = true;
		try {
			await authStore.changePassword({
				currentPassword,
				newPassword
			});
			currentPassword = '';
			newPassword = '';
			showPasswordPanel = false;
			accountMessageVi = 'Đã đổi mật khẩu và làm mới khóa phiên bảo mật.';
			flashSaved();
		} catch (err) {
			accountErrorVi = err instanceof Error ? err.message : 'Không thể đổi mật khẩu.';
		} finally {
			changingPassword = false;
		}
	}

	async function handleLogoutFromSettings() {
		await authStore.logout();
		await goto(resolve('/'));
	}

	async function handleRedeemCode(e: SubmitEvent) {
		e.preventDefault();
		const clean = redeemCode.trim();
		if (!clean || redeemingCode) return;
		redeemingCode = true;
		redeemErrorVi = null;
		redeemFeedbackVi = null;
		try {
			const res = await entitlements.redeemCode(clean);
			redeemFeedbackVi = res.messageVi || 'Đã kích hoạt gói nâng cấp thành công!';
			redeemCode = '';
			flashSaved();
		} catch (err) {
			redeemErrorVi =
				err instanceof Error ? err.message : 'Mã kích hoạt không hợp lệ hoặc đã hết lượt.';
		} finally {
			redeemingCode = false;
		}
	}

	async function handleVerifyAndSaveByok(e: SubmitEvent) {
		e.preventDefault();
		const key = byokInput.trim();
		byokErrorVi = null;
		byokFeedbackVi = null;
		if (!key) {
			byokErrorVi = 'Vui lòng nhập khóa Gemini API (AIza...) hoặc Vertex AI Express (AQ...).';
			return;
		}
		verifyingByok = true;
		try {
			const check = await entitlements.verifyByokKey(key);
			if (!check.valid) {
				byokErrorVi = check.messageVi;
				return;
			}
			entitlements.setByokConfig({ key, enabled: true });
			byokFeedbackVi = check.messageVi;
			flashSaved();
		} catch (err) {
			byokErrorVi = err instanceof Error ? err.message : 'Không thể kiểm tra khóa API.';
		} finally {
			verifyingByok = false;
		}
	}

	async function handleClearDemoData() {
		if (!confirmClearDemo) {
			confirmClearDemo = true;
			return;
		}
		clearingDemo = true;
		clearDemoResultVi = null;
		try {
			const result = await clearDemoSeedData();
			clearDemoResultVi =
				result.removedCards > 0 || result.removedFolders > 0
					? `Đã dọn sạch ${result.removedCards} thẻ mẫu và ${result.removedFolders} sổ tay mẫu (giữ nguyên toàn bộ thẻ thật của bạn).`
					: 'Không có dữ liệu mẫu chưa chạm nào cần dọn dẹp.';
			confirmClearDemo = false;
			flashSaved();
		} finally {
			clearingDemo = false;
		}
	}

	function formatLastSyncVi(iso: string | null): string {
		if (!iso) return 'Chưa có mốc đồng bộ';
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return 'Vừa đồng bộ';
		return d.toLocaleString('vi-VN', {
			day: '2-digit',
			month: '2-digit',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit'
		});
	}
</script>

<svelte:head>
	<title>Cài Đặt Học Tập, Tài Khoản Đồng Bộ, Hạn Mức AI &amp; Hiển Thị | Duro</title>
</svelte:head>

<div class="space-y-6">
	<!-- Header -->
	<div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
		<div class="flex items-center gap-3">
			<span class="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-bg-yellow-soft text-text-on-yellow">
				<Settings class="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
			</span>
			<div>
				<h1 class="text-lg font-extrabold text-text-primary">Cài Đặt Cá Nhân Hóa Duro</h1>
				<p class="text-xs text-text-secondary">
					Mọi tùy chỉnh được lưu tức thì trên thiết bị (Zero-FOUC, hoạt động mượt cả khi ngoại tuyến).
				</p>
			</div>
		</div>
	</div>

	<!-- 0. Tài khoản, Đồng bộ Đám mây & Bảo mật -->
	<section
		data-testid="settings-account-sync-section"
		class="space-y-4 rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]"
	>
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex items-center gap-2 text-sm font-extrabold text-text-primary">
				<User class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				<h2>Tài khoản, Đồng bộ Đám mây &amp; Bảo mật</h2>
			</div>

			<span class="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-bg-subtle px-2.5 py-0.5 text-[11px] font-bold text-text-primary">
				{#if authStore.mode === 'local_vault'}
					<HardDrive class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					<span>Chế độ Local Browser Vault</span>
				{:else}
					<Cloud class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					<span>Chế độ Cloud API 2 chiều</span>
				{/if}
			</span>
		</div>

		{#if accountMessageVi && !accountErrorVi && !authStore.syncErrorVi}
			<p
				role="status"
				aria-live="polite"
				class="rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3.5 py-2 text-xs font-bold text-text-on-yellow"
			>
				{accountMessageVi}
			</p>
		{/if}

		{#if accountErrorVi || authStore.syncErrorVi}
			<p
				role="alert"
				class="rounded-xl border border-error-fg/30 bg-error-bg px-3.5 py-2 text-xs font-semibold text-error-fg"
			>
				{accountErrorVi || authStore.syncErrorVi}
			</p>
		{/if}

		{#if authStore.status === 'authenticated' && authStore.user}
			<div class="flex flex-col gap-4 rounded-2xl border border-border-default bg-bg-canvas p-4 sm:flex-row sm:items-center sm:justify-between">
				<div class="space-y-1">
					<div class="flex flex-wrap items-center gap-2">
						<span class="text-sm font-extrabold text-text-primary">
							{authStore.user.displayName}
						</span>
						{#if authStore.isAdmin}
							<span class="rounded-full border border-brand-yellow bg-brand-yellow px-2.5 py-0.5 text-[10px] font-extrabold text-text-on-yellow">
								Quản trị viên Admin
							</span>
						{:else}
							<span class="rounded-full border border-border-strong bg-bg-subtle px-2.5 py-0.5 text-[10px] font-bold text-text-primary">
								Học viên · JLPT {authStore.user.targetJlptLevel || 'N3'}
							</span>
						{/if}
						{#if entitlements.showBillingUI}
							<PlanBadge />
						{/if}
					</div>
					<p class="text-xs text-text-secondary">{authStore.user.email}</p>
					<p class="text-[11px] text-text-muted">
						Đồng bộ gần nhất: {formatLastSyncVi(authStore.lastSyncedAt || authStore.user.lastSyncAt || null)}
					</p>
				</div>

				<div class="flex flex-wrap items-center gap-2">
					<button
						type="button"
						data-testid="settings-sync-now-btn"
						disabled={syncingManual || authStore.syncState === 'syncing'}
						onclick={handleManualSync}
						class="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-brand-yellow px-3.5 py-2 text-xs font-extrabold text-text-on-yellow transition-colors hover:bg-brand-yellow-hover active:bg-brand-yellow-active disabled:cursor-not-allowed disabled:border disabled:border-border-default disabled:bg-bg-subtle disabled:text-text-muted"
					>
						<RefreshCw
							class="h-3.5 w-3.5 {syncingManual || authStore.syncState === 'syncing'
								? 'animate-spin'
								: ''}"
							aria-hidden="true"
						/>
						<span>Đồng bộ ngay</span>
					</button>

					{#if authStore.isAdmin}
						<a
							href={resolve('/admin')}
							data-testid="settings-admin-link"
							class="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3.5 py-2 text-xs font-extrabold text-text-on-yellow transition-colors hover:bg-brand-yellow"
						>
							<ShieldCheck class="h-3.5 w-3.5" aria-hidden="true" />
							<span>Quản trị Web (/admin)</span>
						</a>
					{/if}

					{#if hasPasswordProvider}
						<button
							type="button"
							onclick={() => (showPasswordPanel = !showPasswordPanel)}
							aria-expanded={showPasswordPanel}
							class="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-border-strong bg-bg-surface px-3.5 py-2 text-xs font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow"
						>
							<KeyRound class="h-3.5 w-3.5" aria-hidden="true" />
							<span>Đổi mật khẩu</span>
						</button>
					{/if}

					<button
						type="button"
						data-testid="settings-logout-btn"
						onclick={handleLogoutFromSettings}
						class="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-error-fg/30 bg-error-bg px-3.5 py-2 text-xs font-bold text-error-fg transition-colors hover:bg-error-fg hover:text-bg-surface"
					>
						<LogOut class="h-3.5 w-3.5" aria-hidden="true" />
						<span>Đăng xuất</span>
					</button>
				</div>
			</div>

			<!-- Inline Display Name Update Form -->
			<form onsubmit={handleSaveDisplayName} class="flex flex-col gap-2.5 sm:flex-row sm:items-end">
				<div class="flex-1">
					<label for="settings-display-name" class="mb-1 block text-xs font-bold text-text-secondary">
						Tên hiển thị trên Hồ sơ Học tập (tối thiểu 2 ký tự)
					</label>
					<input
						id="settings-display-name"
						type="text"
						minlength={2}
						autocomplete="name"
						bind:value={editDisplayName}
						class="min-h-[40px] w-full max-w-md rounded-xl border border-border-strong bg-bg-canvas px-3 text-xs font-semibold text-text-primary focus:border-brand-yellow focus:outline-none"
					/>
				</div>

				<button
					type="submit"
					disabled={savingProfile}
					class="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-border-strong bg-bg-canvas px-4 text-xs font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow disabled:cursor-not-allowed disabled:text-text-muted"
				>
					{savingProfile ? 'Đang lưu...' : 'Lưu tên hiển thị'}
				</button>
			</form>

			{#if hasPasswordProvider && showPasswordPanel}
				<form
					onsubmit={handlePasswordChange}
					class="space-y-3 rounded-2xl border border-border-default bg-bg-subtle p-4"
				>
					<h3 class="text-xs font-extrabold text-text-primary uppercase">
						Đổi mật khẩu đăng nhập
					</h3>

					<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div>
							<label for="settings-current-pw" class="mb-1 block text-xs font-bold text-text-primary">
								Mật khẩu hiện tại
							</label>
							<div class="relative flex items-center">
								<input
									id="settings-current-pw"
									type={showCurrentPw ? 'text' : 'password'}
									required
									autocomplete="current-password"
									bind:value={currentPassword}
									class="min-h-[40px] w-full rounded-xl border border-border-strong bg-bg-surface pr-10 pl-3 text-xs text-text-primary focus:border-brand-yellow focus:outline-none"
								/>
								<button
									type="button"
									onclick={() => (showCurrentPw = !showCurrentPw)}
									aria-label={showCurrentPw ? 'Ẩn mật khẩu hiện tại' : 'Hiện mật khẩu hiện tại'}
									class="absolute right-1.5 inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:text-text-primary"
								>
									{#if showCurrentPw}
										<EyeOff class="h-3.5 w-3.5" aria-hidden="true" />
									{:else}
										<Eye class="h-3.5 w-3.5" aria-hidden="true" />
									{/if}
								</button>
							</div>
						</div>

						<div>
							<label for="settings-new-pw" class="mb-1 block text-xs font-bold text-text-primary">
								Mật khẩu mới (&ge; 8 ký tự)
							</label>
							<div class="relative flex items-center">
								<input
									id="settings-new-pw"
									type={showNewPw ? 'text' : 'password'}
									required
									minlength={8}
									autocomplete="new-password"
									aria-describedby="settings-new-pw-meter"
									bind:value={newPassword}
									class="min-h-[40px] w-full rounded-xl border border-border-strong bg-bg-surface pr-10 pl-3 text-xs text-text-primary focus:border-brand-yellow focus:outline-none"
								/>
								<button
									type="button"
									onclick={() => (showNewPw = !showNewPw)}
									aria-label={showNewPw ? 'Ẩn mật khẩu mới' : 'Hiện mật khẩu mới'}
									class="absolute right-1.5 inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:text-text-primary"
								>
									{#if showNewPw}
										<EyeOff class="h-3.5 w-3.5" aria-hidden="true" />
									{:else}
										<Eye class="h-3.5 w-3.5" aria-hidden="true" />
									{/if}
								</button>
							</div>
						</div>
					</div>

					<PasswordStrengthMeter id="settings-new-pw-meter" password={newPassword} />

					<div class="flex justify-end gap-2">
						<button
							type="button"
							onclick={() => (showPasswordPanel = false)}
							class="rounded-xl border border-border-strong bg-bg-surface px-3.5 py-2 text-xs font-bold text-text-primary"
						>
							Đóng
						</button>
						<button
							type="submit"
							disabled={changingPassword}
							class="rounded-xl bg-brand-yellow px-4 py-2 text-xs font-extrabold text-text-on-yellow hover:bg-brand-yellow-hover disabled:cursor-not-allowed disabled:bg-bg-subtle disabled:text-text-muted"
						>
							{changingPassword ? 'Đang cập nhật...' : 'Cập nhật mật khẩu'}
						</button>
					</div>
				</form>
			{/if}
		{:else}
			<GuestMergeNoticeCard compact />

			<div class="flex flex-wrap items-center gap-2.5">
				<a
					href={resolve('/auth/login?returnTo=%2Fsettings')}
					data-testid="settings-login-link"
					class="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs font-extrabold text-text-on-yellow transition-colors hover:bg-brand-yellow-hover active:bg-brand-yellow-active"
				>
					<LogIn class="h-3.5 w-3.5" aria-hidden="true" />
					<span>Đăng nhập &amp; Đồng bộ tiến độ</span>
				</a>

				<a
					href={resolve('/auth/register?returnTo=%2Fsettings')}
					data-testid="settings-register-link"
					class="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-border-strong bg-bg-canvas px-4 py-2 text-xs font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow"
				>
					<UserPlus class="h-3.5 w-3.5" aria-hidden="true" />
					<span>Tạo tài khoản mới</span>
				</a>
			</div>
		{/if}
	</section>

	<!-- 0B. Gói cước, Hạn mức AI & Chìa khóa BYOK -->
	<section
		data-testid="settings-billing-byok-section"
		class="space-y-4 rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]"
	>
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex items-center gap-2 text-sm font-extrabold text-text-primary">
				<Crown class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				<h2>Gói cước, Hạn mức AI &amp; Chìa khóa BYOK</h2>
			</div>

			{#if entitlements.billingEnabled}
				<a
					href={resolve('/pricing')}
					class="inline-flex items-center gap-1 rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3 py-1.5 text-xs font-extrabold text-text-on-yellow hover:bg-brand-yellow"
				>
					<span>Xem bảng giá &amp; nâng cấp</span>
				</a>
			{/if}
		</div>

		<!-- Plan & AI Credits Summary -->
		<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
			<div class="rounded-xl border border-border-default bg-bg-canvas p-3.5">
				<p class="text-[11px] font-bold text-text-secondary uppercase">Trạng thái gói hiện tại</p>
				<div class="mt-1.5 flex flex-wrap items-center gap-2">
					{#if !entitlements.billingEnabled}
						<span class="inline-flex items-center gap-1 rounded-full border border-brand-yellow bg-bg-yellow-soft px-2.5 py-0.5 text-xs font-extrabold text-text-on-yellow">
							<Sparkles class="h-3 w-3" aria-hidden="true" />
							<span>Mở miễn phí 100%</span>
						</span>
					{:else}
						<PlanBadge tier={entitlements.effectiveTier} planStatus={entitlements.data.storedPlanStatus} size="md" />
					{/if}
				</div>
				{#if !entitlements.billingEnabled && (entitlements.storedTier === 'pro' || entitlements.storedTier === 'ultra')}
					<p class="mt-1.5 text-[11px] text-text-secondary">
						Gói lưu trữ: <strong>{entitlements.storedTier === 'ultra' ? 'Ultra Vĩnh viễn ∞' : 'Pro'}</strong> luôn được bảo toàn trong cơ sở dữ liệu.
					</p>
				{/if}
			</div>

			<div class="rounded-xl border border-border-default bg-bg-canvas p-3.5">
				<p class="text-[11px] font-bold text-text-secondary uppercase">AI Credits còn hôm nay</p>
				<p class="mt-1 text-lg font-extrabold text-text-primary">
					{entitlements.aiRemainingToday < 0
						? 'Không giới hạn'
						: `${entitlements.aiRemainingToday} / ${entitlements.data.limits.aiCreditsDaily}`}
				</p>
				<p class="text-[11px] text-text-muted">
					Đã dùng hôm nay: {entitlements.data.usage.aiCreditsToday ?? 0} (Cache Hit = 0 Credit)
				</p>
			</div>

			<div class="rounded-xl border border-border-default bg-bg-canvas p-3.5">
				<p class="text-[11px] font-bold text-text-secondary uppercase">AI Credits còn trong tháng</p>
				<p class="mt-1 text-lg font-extrabold text-text-primary">
					{entitlements.aiRemainingMonth < 0
						? 'Không giới hạn'
						: `${entitlements.aiRemainingMonth.toLocaleString('vi-VN')} / ${entitlements.data.limits.aiCreditsMonthly.toLocaleString('vi-VN')}`}
				</p>
				<p class="text-[11px] text-text-muted">
					Đã dùng tháng này: {(entitlements.data.usage.aiCreditsMonth ?? 0).toLocaleString('vi-VN')}
				</p>
			</div>
		</div>

		<!-- Redeem Code Form (shown when billing is ON or user wants to activate a code while signed in) -->
		{#if entitlements.billingEnabled || authStore.status === 'authenticated'}
			<div class="rounded-xl border border-border-default bg-bg-subtle p-4">
				<div class="flex items-center gap-1.5 text-xs font-extrabold text-text-primary">
					<Ticket class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					<span>Nhập Mã kích hoạt gói (Redeem Code)</span>
				</div>

				{#if authStore.status !== 'authenticated'}
					<p class="mt-1.5 text-xs text-text-secondary">
						Vui lòng đăng nhập tài khoản ở mục trên để kích hoạt mã Pro hoặc Ultra Vĩnh viễn.
					</p>
				{:else}
					<form onsubmit={handleRedeemCode} class="mt-2.5 flex flex-col gap-2 sm:flex-row">
						<input
							type="text"
							bind:value={redeemCode}
							placeholder="DURO-PRO-XXXXXX hoặc DURO-ULTRA-XXXXXX"
							aria-label="Mã kích hoạt gói nâng cấp"
							class="min-h-[40px] flex-1 rounded-xl border border-border-strong bg-bg-surface px-3 font-mono text-xs font-bold uppercase text-text-primary placeholder:font-sans placeholder:font-normal placeholder:normal-case placeholder:text-text-muted focus:border-brand-yellow focus:outline-none"
						/>
						<button
							type="submit"
							disabled={redeemingCode || !redeemCode.trim()}
							class="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-xl bg-brand-yellow px-4 text-xs font-extrabold text-text-on-yellow hover:bg-brand-yellow-hover disabled:cursor-not-allowed disabled:opacity-50"
						>
							{redeemingCode ? 'Đang kích hoạt...' : 'Kích hoạt mã'}
						</button>
					</form>
					{#if redeemErrorVi}
						<p role="alert" class="mt-2 text-xs font-semibold text-error-fg">{redeemErrorVi}</p>
					{/if}
					{#if redeemFeedbackVi}
						<p role="status" class="mt-2 text-xs font-bold text-success-fg">{redeemFeedbackVi}</p>
					{/if}
				{/if}
			</div>
		{/if}

		<!-- BYOK Gemini / Vertex API Key (Ultra feature — open in free-mode, gated when billing ON) -->
		<FeatureGate
			feature="byokAi"
			requiredTier="ultra"
			titleVi="Gắn khóa Gemini / Vertex API cá nhân (BYOK — Độc quyền Ultra ∞)"
			descVi="Thành viên Ultra Vĩnh viễn có thể tự gắn API Key Google Gemini / Vertex AI để sử dụng Gia sư Duro AI không giới hạn Credit."
		>
			<div class="space-y-3 rounded-xl border border-border-default bg-bg-canvas p-4">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div>
						<p class="flex items-center gap-1.5 text-xs font-extrabold text-text-primary">
							<KeyRound class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							<span>Chìa khóa AI cá nhân (BYOK — Google Gemini / Vertex AI Express)</span>
						</p>
						<p class="mt-0.5 text-[11px] text-text-secondary">
							Khi bật, yêu cầu AI sẽ gửi kèm header <code class="font-mono font-bold">X-Duro-Byok-Key</code> và không trừ AI Credit hệ thống.
						</p>
					</div>

					<button
						type="button"
						role="switch"
						aria-checked={entitlements.byokEnabled}
						disabled={!entitlements.byokKey}
						onclick={() => {
							entitlements.setByokConfig({ enabled: !entitlements.byokEnabled });
							flashSaved();
						}}
						class="shrink-0 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition-colors disabled:cursor-not-allowed disabled:opacity-45 {entitlements.byokEnabled
							? 'bg-brand-yellow text-text-on-yellow'
							: 'border border-border-strong bg-bg-subtle text-text-secondary'}"
					>
						{entitlements.byokEnabled ? 'BYOK BẬT' : 'BYOK TẮT'}
					</button>
				</div>

				<form onsubmit={handleVerifyAndSaveByok} class="flex flex-col gap-2 sm:flex-row">
					<div class="relative flex flex-1 items-center">
						<input
							type={showByokKey ? 'text' : 'password'}
							bind:value={byokInput}
							autocomplete="off"
							placeholder="AIza... (Gemini Developer API) hoặc AQ... (Vertex AI Express)"
							aria-label="Khóa Google Gemini hoặc Vertex API cá nhân"
							class="min-h-[40px] w-full rounded-xl border border-border-strong bg-bg-surface pr-10 pl-3 font-mono text-xs text-text-primary placeholder:font-sans placeholder:text-text-muted focus:border-brand-yellow focus:outline-none"
						/>
						<button
							type="button"
							onclick={() => (showByokKey = !showByokKey)}
							aria-label={showByokKey ? 'Ẩn khóa API' : 'Hiện khóa API'}
							class="absolute right-1.5 inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:text-text-primary"
						>
							{#if showByokKey}
								<EyeOff class="h-3.5 w-3.5" aria-hidden="true" />
							{:else}
								<Eye class="h-3.5 w-3.5" aria-hidden="true" />
							{/if}
						</button>
					</div>

					<button
						type="submit"
						disabled={verifyingByok || !byokInput.trim()}
						class="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-xl bg-brand-yellow px-4 text-xs font-extrabold text-text-on-yellow hover:bg-brand-yellow-hover disabled:opacity-50"
					>
						{verifyingByok ? 'Đang kiểm tra...' : 'Kiểm tra & Lưu khóa'}
					</button>

					{#if entitlements.byokKey}
						<button
							type="button"
							onclick={() => {
								entitlements.clearByokKey();
								byokInput = '';
								byokFeedbackVi = 'Đã xóa khóa BYOK khỏi trình duyệt.';
								byokErrorVi = null;
							}}
							class="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-xl border border-error-fg/30 bg-error-bg px-3 text-xs font-bold text-error-fg hover:bg-error-fg hover:text-bg-surface"
						>
							Xóa khóa
						</button>
					{/if}
				</form>

				<!-- SessionStorage default vs localStorage opt-in warning -->
				<label class="flex items-start gap-2 text-[11px] text-text-secondary">
					<input
						type="checkbox"
						checked={entitlements.byokPersistLocal}
						onchange={(e) => {
							entitlements.setByokConfig({
								persistLocal: (e.currentTarget as HTMLInputElement).checked
							});
							flashSaved();
						}}
						class="mt-0.5 h-3.5 w-3.5 accent-brand-yellow"
					/>
					<span>
						Ghi nhớ khóa trong <code class="font-mono font-bold">localStorage</code> qua các phiên mở lại trình duyệt
						<strong class="text-warning-fg">(Mặc định chỉ lưu tạm trong sessionStorage — chỉ bật tùy chọn này trên máy cá nhân tin cậy để tránh rủi ro lộ khóa).</strong>
					</span>
				</label>

				{#if byokErrorVi}
					<p role="alert" class="text-xs font-semibold text-error-fg">{byokErrorVi}</p>
				{/if}
				{#if byokFeedbackVi}
					<p role="status" class="text-xs font-bold text-success-fg">{byokFeedbackVi}</p>
				{/if}
			</div>
		</FeatureGate>
	</section>

	<!-- 1. JLPT Target Level -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
		<div class="flex items-center gap-2 text-sm font-extrabold text-text-primary">
			<Target class="h-4 w-4 text-brand-yellow-text" />
			<h2>Cấp độ Mục tiêu JLPT (Hiển thị trên Vòng tiến độ Hồ sơ &amp; Gia sư AI)</h2>
		</div>

		<div class="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-5">
			{#each JLPT_LEVELS as item (item.level)}
				{@const active = uiPrefs.targetJlpt === item.level}
				<button
					type="button"
					onclick={() => {
						uiPrefs.setTargetJlpt(item.level);
						if (authStore.status === 'authenticated') {
							void authStore.updateProfile({ targetJlptLevel: item.level }).catch(() => {});
						}
						flashSaved();
					}}
					class="flex flex-col items-start rounded-xl border p-3 text-left transition-all {active
						? 'border-brand-yellow bg-brand-yellow text-text-on-yellow shadow-xs'
						: 'border-border-default bg-bg-canvas text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft'}"
				>
					<span class="text-base font-extrabold">JLPT {item.level}</span>
					<span class="mt-1 text-[11px] leading-snug">{item.desc}</span>
				</button>
			{/each}
		</div>
	</section>

	<!-- 2. FSRS Desired Retention (85% / 90% / 93%) -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
		<div class="flex items-center gap-2 text-sm font-extrabold text-text-primary">
			<BrainCircuit class="h-4 w-4 text-brand-yellow-text" />
			<h2>Mức Duy Trì Trí Nhớ Mục Tiêu Thuật Toán FSRS v5</h2>
		</div>

		<div class="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
			{#each FSRS_PRESETS as preset (preset.value)}
				{@const selected = uiPrefs.fsrsRetention === preset.value}
				<button
					type="button"
					onclick={() => {
						uiPrefs.setFsrsRetention(preset.value);
						flashSaved();
					}}
					class="rounded-xl border p-3.5 text-left transition-all {selected
						? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
						: 'border-border-default bg-bg-canvas text-text-primary hover:border-brand-yellow'}"
				>
					<p class="text-sm font-extrabold">{preset.title}</p>
					<p class="mt-1 text-xs leading-relaxed text-text-secondary">{preset.note}</p>
				</button>
			{/each}
		</div>
	</section>

	<!-- 3. Display, Furigana, Han-Viet, Quick-Lookup, Sakura Petals & Kanji Copybook Grading -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
		<div class="flex items-center gap-2 text-sm font-extrabold text-text-primary">
			<Eye class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
			<h2>Hiển thị Tiếng Nhật &amp; Tương tác Thông minh</h2>
		</div>

		<div class="mt-3 divide-y divide-border-default">
			<div class="flex flex-wrap items-center justify-between gap-4 py-3 first:pt-0">
				<div class="min-w-0 flex-1">
					<p class="flex items-center gap-1.5 text-sm font-bold text-text-primary">
						<SlidersHorizontal
							class="h-3.5 w-3.5 text-brand-yellow-text"
							strokeWidth={1.8}
							aria-hidden="true"
						/>
						<span>Chế độ Giao diện (Gọn nhẹ / Đầy đủ)</span>
					</p>
					<p class="text-xs text-text-secondary">
						"Gọn nhẹ" rút gọn thanh điều hướng còn 6 mục chính và dùng ngôn ngữ thân thiện cho người mới.
						"Đầy đủ" mở sẵn toàn bộ bảng điều khiển FSRS v5, Ghost, Leech và 12 trục Ngữ pháp.
					</p>
					{#if uiPrefs.onboardingDismissed}
						<button
							type="button"
							onclick={() => {
								uiPrefs.reopenQuickOnboarding();
								flashSaved();
							}}
							class="mt-1.5 inline-flex items-center gap-1 text-xs font-bold text-brand-yellow-text hover:underline"
						>
							<Compass class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
							<span>Hiện lại thẻ chọn nhanh mục tiêu trên Trang chủ</span>
						</button>
					{/if}
				</div>

				<div
					role="group"
					aria-label="Chọn chế độ giao diện"
					data-testid="settings-workspace-mode-group"
					class="inline-flex shrink-0 items-center gap-1 rounded-xl border border-border-strong bg-bg-canvas p-1"
				>
					<button
						type="button"
						data-testid="settings-workspace-mode-simple"
						aria-pressed={!uiPrefs.isFullMode}
						onclick={() => {
							uiPrefs.setWorkspaceMode('simple');
							flashSaved();
						}}
						class="rounded-lg px-3 py-1.5 text-xs font-extrabold transition-colors {!uiPrefs.isFullMode
							? 'bg-brand-yellow text-text-on-yellow shadow-2xs'
							: 'text-text-secondary hover:bg-bg-subtle hover:text-text-primary'}"
					>
						Gọn nhẹ
					</button>
					<button
						type="button"
						data-testid="settings-workspace-mode-full"
						aria-pressed={uiPrefs.isFullMode}
						onclick={() => {
							uiPrefs.setWorkspaceMode('full');
							flashSaved();
						}}
						class="rounded-lg px-3 py-1.5 text-xs font-extrabold transition-colors {uiPrefs.isFullMode
							? 'bg-brand-yellow text-text-on-yellow shadow-2xs'
							: 'text-text-secondary hover:bg-bg-subtle hover:text-text-primary'}"
					>
						Đầy đủ
					</button>
				</div>
			</div>

			<div class="flex items-center justify-between gap-4 py-3">
				<div>
					<p class="text-sm font-bold text-text-primary">Hiển thị Furigana (あ) toàn cục</p>
					<p class="text-xs text-text-secondary">
						Bật/tắt cách đọc Hiragana phía trên chữ Hán trong 0ms không làm xê dịch dòng chữ (Zero-CLS).
					</p>
				</div>
				<button
					type="button"
					role="switch"
					aria-checked={uiPrefs.furigana}
					onclick={() => {
						uiPrefs.toggleFurigana();
						flashSaved();
					}}
					class="shrink-0 rounded-full px-4 py-1.5 text-xs font-extrabold transition-colors {uiPrefs.furigana
						? 'bg-brand-yellow text-text-on-yellow'
						: 'border border-border-strong bg-bg-subtle text-text-secondary'}"
				>
					<span class="sr-only">Hiển thị Furigana toàn cục: </span>
					{uiPrefs.furigana ? 'ĐANG BẬT' : 'ĐANG TẮT'}
				</button>
			</div>

			<div class="flex items-center justify-between gap-4 py-3">
				<div>
					<p class="text-sm font-bold text-text-primary">Hiển thị Âm Hán Việt</p>
					<p class="text-xs text-text-secondary">
						Gắn nhãn Âm Hán Việt (VD: MIỄN CƯỜNG, NẠP ĐẮC) giúp người Việt liên kết từ ghép siêu tốc.
					</p>
				</div>
				<button
					type="button"
					role="switch"
					aria-checked={uiPrefs.hanViet}
					onclick={() => {
						uiPrefs.toggleHanViet();
						flashSaved();
					}}
					class="shrink-0 rounded-full px-4 py-1.5 text-xs font-extrabold transition-colors {uiPrefs.hanViet
						? 'bg-brand-yellow text-text-on-yellow'
						: 'border border-border-strong bg-bg-subtle text-text-secondary'}"
				>
					<span class="sr-only">Hiển thị Âm Hán Việt: </span>
					{uiPrefs.hanViet ? 'ĐANG BẬT' : 'ĐANG TẮT'}
				</button>
			</div>

			<div class="flex items-center justify-between gap-4 py-3">
				<div>
					<p class="text-sm font-bold text-text-primary">Biểu đồ Trọng âm Tokyo (Pitch Accent SVG)</p>
					<p class="text-xs text-text-secondary">
						Vẽ đường cao độ từng mora (Heiban ⓪, Atamadaka ①, Nakadaka, Odaka) ngay trên thẻ từ vựng.
					</p>
				</div>
				<button
					type="button"
					role="switch"
					aria-checked={uiPrefs.pitchAccent}
					onclick={() => {
						uiPrefs.togglePitchAccent();
						flashSaved();
					}}
					class="shrink-0 rounded-full px-4 py-1.5 text-xs font-extrabold transition-colors {uiPrefs.pitchAccent
						? 'bg-brand-yellow text-text-on-yellow'
						: 'border border-border-strong bg-bg-subtle text-text-secondary'}"
				>
					<span class="sr-only">Biểu đồ Trọng âm Tokyo: </span>
					{uiPrefs.pitchAccent ? 'ĐANG BẬT' : 'ĐANG TẮT'}
				</button>
			</div>

			<div class="flex items-center justify-between gap-4 py-3">
				<div>
					<p class="text-sm font-bold text-text-primary">Bôi đen chữ Nhật để Tra nhanh (Quick-Lookup)</p>
					<p class="text-xs text-text-secondary">
						Tự bật thanh nổi mini (Nghe · Lưu SRS · Hỏi AI · Tra từ) khi bôi đen từ tiếng Nhật ở bất kỳ trang nào.
					</p>
				</div>
				<button
					type="button"
					role="switch"
					aria-checked={uiPrefs.quickLookup}
					onclick={() => {
						uiPrefs.toggleQuickLookup();
						flashSaved();
					}}
					class="shrink-0 rounded-full px-4 py-1.5 text-xs font-extrabold transition-colors {uiPrefs.quickLookup
						? 'bg-brand-yellow text-text-on-yellow'
						: 'border border-border-strong bg-bg-subtle text-text-secondary'}"
				>
					<span class="sr-only">Bôi đen chữ Nhật để Tra nhanh: </span>
					{uiPrefs.quickLookup ? 'ĐANG BẬT' : 'ĐANG TẮT'}
				</button>
			</div>

			<div class="flex items-center justify-between gap-4 py-3">
				<div>
					<p class="flex items-center gap-1.5 text-sm font-bold text-text-primary">
						<Flower2 class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						<span>Hiệu ứng Hoa anh đào rơi trên nền</span>
					</p>
					<p class="text-xs text-text-secondary">
						Hiển thị cánh hoa anh đào rơi nhẹ nhàng (tự động tạm dừng trong Phòng thi JLPT, Vở chép Kanji &amp; chế độ Giảm chuyển động).
					</p>
				</div>
				<button
					type="button"
					role="switch"
					data-testid="settings-sakura-switch"
					aria-checked={uiPrefs.sakuraEnabled}
					onclick={() => {
						uiPrefs.toggleSakura();
						flashSaved();
					}}
					class="shrink-0 rounded-full px-4 py-1.5 text-xs font-extrabold transition-colors {uiPrefs.sakuraEnabled
						? 'bg-brand-yellow text-text-on-yellow'
						: 'border border-border-strong bg-bg-subtle text-text-secondary'}"
				>
					<span class="sr-only">Hiệu ứng Hoa anh đào rơi trên nền: </span>
					{uiPrefs.sakuraEnabled ? 'ĐANG BẬT' : 'ĐANG TẮT'}
				</button>
			</div>

			<div class="flex flex-wrap items-center justify-between gap-4 py-3 last:pb-0">
				<div>
					<p class="flex items-center gap-1.5 text-sm font-bold text-text-primary">
						<PenTool class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						Chế độ chấm nét Vở tập chép Kanji 5 Cổng
					</p>
					<p class="text-xs text-text-secondary">
						"Dễ chịu" phù hợp chuột/điện thoại (miễn trừ móc Hane nhỏ); "Khắt khe" dành cho Apple Pencil/luyện chữ chuẩn.
					</p>
				</div>

				<div class="flex items-center gap-1.5">
					{#each [
						{ id: 'lenient' as KanjiGradingProfile, label: 'Dễ chịu (Lenient)' },
						{ id: 'strict' as KanjiGradingProfile, label: 'Khắt khe (Strict)' }
					] as prof (prof.id)}
						<button
							type="button"
							onclick={() => {
								uiPrefs.setGradingProfile(prof.id);
								flashSaved();
							}}
							class="rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors {uiPrefs.gradingProfile ===
							prof.id
								? 'border-brand-yellow bg-brand-yellow text-text-on-yellow'
								: 'border-border-default bg-bg-canvas text-text-secondary hover:text-text-primary'}"
						>
							{prof.label}
						</button>
					{/each}
				</div>
			</div>
		</div>
	</section>

	<!-- 4. Japanese Web Speech TTS Speed & Voice -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex items-center gap-2 text-sm font-extrabold text-text-primary">
				<Volume2 class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				<h2>Giọng đọc &amp; Tốc độ Phát âm Tiếng Nhật (ja-JP TTS)</h2>
			</div>

			<button
				type="button"
				onclick={() =>
					uiPrefs.speakJapanese('こんにちは。毎日デュロで楽しく日本語を勉強しましょう！')}
				class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-3.5 py-1.5 text-xs font-extrabold text-text-on-yellow hover:bg-brand-yellow-hover"
			>
				<Volume2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				Nghe thử tốc độ {uiPrefs.ttsRate}x
			</button>
		</div>

		<div class="mt-3 flex flex-wrap gap-2">
			{#each TTS_RATES as item (item.rate)}
				<button
					type="button"
					onclick={() => {
						uiPrefs.setTtsRate(item.rate);
						flashSaved();
					}}
					class="rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors {uiPrefs.ttsRate ===
					item.rate
						? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
						: 'border-border-default bg-bg-canvas text-text-secondary hover:text-text-primary'}"
				>
					{item.label}
				</button>
			{/each}
		</div>

		{#if jaVoices.length > 0}
			<div class="mt-4">
				<label for="ja-voice-select" class="block text-xs font-bold text-text-secondary">
					Chọn giọng đọc tiếng Nhật có sẵn trên thiết bị ({jaVoices.length} giọng):
				</label>
				<select
					id="ja-voice-select"
					value={uiPrefs.ttsVoiceURI ?? ''}
					onchange={(e) => {
						const v = (e.currentTarget as HTMLSelectElement).value;
						uiPrefs.setTtsVoiceURI(v || null);
						flashSaved();
					}}
					class="mt-1.5 w-full max-w-md rounded-xl border border-border-strong bg-bg-canvas px-3 py-2 text-xs font-semibold text-text-primary focus:border-brand-yellow focus:outline-none"
				>
					<option value="">Tự động chọn giọng Nhật tốt nhất (ja-JP)</option>
					{#each jaVoices as voice (voice.voiceURI)}
						<option value={voice.voiceURI}>{voice.name} ({voice.lang})</option>
					{/each}
				</select>
			</div>
		{:else}
			<div class="mt-4 flex items-start gap-2 rounded-xl border border-border-default bg-bg-subtle p-3 text-xs text-text-secondary">
				<Info class="mt-0.5 h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				<p class="leading-relaxed">
					{#if !ttsSupported}
						Trình duyệt hiện tại chưa hỗ trợ Web Speech TTS. Hãy sử dụng Chrome, Edge hoặc Safari để nghe phát âm tiếng Nhật.
					{:else}
						Thiết bị chưa cài gói giọng đọc tiếng Nhật (<code class="font-mono font-bold text-text-primary">ja-JP</code>). Trên Windows/macOS/Android/iOS, bạn có thể vào <strong>Cài đặt hệ thống → Ngôn ngữ / Giọng nói</strong> để tải thêm giọng Nhật (Kyoko, Nanami hoặc Google 日本語) giúp phát âm tự nhiên hơn.
					{/if}
				</p>
			</div>
		{/if}
	</section>

	<!-- 5. Quản lý Dữ liệu & Bản quyền -->
	<section class="space-y-3 rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
		<div class="flex items-center gap-2 text-sm font-extrabold text-text-primary">
			<Database class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
			<h2>Quản lý Dữ liệu &amp; Bản quyền</h2>
		</div>

		<div class="flex flex-col gap-3 rounded-xl border border-border-default bg-bg-canvas p-4 sm:flex-row sm:items-center sm:justify-between">
			<div class="min-w-0">
				<p class="text-xs font-extrabold text-text-primary">
					Dọn dẹp dữ liệu mẫu trải nghiệm ban đầu
				</p>
				<p class="mt-0.5 text-xs text-text-secondary">
					Xóa các thẻ FSRS và sổ tay mẫu tự tạo lúc lần đầu mở ứng dụng mà bạn chưa chỉnh sửa. Toàn bộ thẻ tự lưu của bạn vẫn an toàn.
				</p>
			</div>

			<div class="flex shrink-0 items-center gap-2">
				{#if confirmClearDemo}
					<button
						type="button"
						onclick={() => (confirmClearDemo = false)}
						class="rounded-xl border border-border-strong bg-bg-surface px-3 py-2 text-xs font-bold text-text-primary"
					>
						Hủy
					</button>
					<button
						type="button"
						disabled={clearingDemo}
						onclick={() => void handleClearDemoData()}
						class="inline-flex items-center gap-1.5 rounded-xl bg-error-fg px-3.5 py-2 text-xs font-extrabold text-bg-surface"
					>
						<AlertTriangle class="h-3.5 w-3.5" aria-hidden="true" />
						<span>{clearingDemo ? 'Đang dọn...' : 'Xác nhận xóa dữ liệu mẫu'}</span>
					</button>
				{:else}
					<button
						type="button"
						data-testid="settings-clear-demo-btn"
						onclick={() => void handleClearDemoData()}
						class="inline-flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-surface px-3.5 py-2 text-xs font-bold text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft"
					>
						<Trash2 class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						<span>Xóa dữ liệu mẫu</span>
					</button>
				{/if}
			</div>
		</div>

		{#if clearDemoResultVi}
			<p role="status" class="rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3.5 py-2 text-xs font-bold text-text-on-yellow">
				{clearDemoResultVi}
			</p>
		{/if}

		<div class="flex flex-wrap items-center justify-between gap-2 border-t border-border-default pt-3 text-xs text-text-secondary">
			<span class="inline-flex items-center gap-1.5">
				<BookCheck class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				<span>Duro tuân thủ đầy đủ bản quyền dữ liệu mở JMdict, KanjiVG, Unihan &amp; Tatoeba.</span>
			</span>
			<a
				href={resolve('/about/credits')}
				class="font-extrabold text-brand-yellow-text hover:underline"
			>
				Xem trang Bản quyền &amp; Ghi công →
			</a>
		</div>
	</section>
</div>

<!-- Floating Bottom-Right Toast for Instant Settings Save -->
{#if savedNotice}
	<div
		role="status"
		aria-live="polite"
		class="no-print fixed right-4 bottom-20 z-50 inline-flex items-center gap-1.5 rounded-full border border-brand-yellow bg-brand-yellow px-4 py-2 text-xs font-extrabold text-text-on-yellow shadow-lg md:bottom-5"
	>
		<CheckCircle2 class="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden="true" />
		<span>Đã áp dụng tức thì</span>
	</div>
{/if}
