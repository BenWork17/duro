<script lang="ts">
	import {
		BrainCircuit,
		CheckCircle2,
		Cloud,
		Eye,
		EyeOff,
		Flower2,
		HardDrive,
		KeyRound,
		LogIn,
		LogOut,
		PenTool,
		RefreshCw,
		Settings,
		ShieldCheck,
		Target,
		User,
		UserPlus,
		Volume2
	} from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import GuestMergeNoticeCard from '$components/auth/GuestMergeNoticeCard.svelte';
	import PasswordStrengthMeter from '$components/auth/PasswordStrengthMeter.svelte';
	import {
		cancelJapaneseSpeech,
		getJapaneseVoices,
		isJapaneseTtsSupported
	} from '$japanese/tts';
	import { authStore } from '$runes/auth-sync.svelte';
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
		if (!isJapaneseTtsSupported()) return;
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
		}, 1600);
	}

	async function handleSaveDisplayName(e: SubmitEvent) {
		e.preventDefault();
		const clean = editDisplayName.trim();
		accountErrorVi = null;
		accountMessageVi = null;
		if (!clean) {
			accountErrorVi = 'Tên hiển thị không được để trống.';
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
			await authStore.syncNow();
			accountMessageVi = 'Đã đồng bộ dữ liệu học tập FSRS thành công.';
			flashSaved();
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
	<title>Cài Đặt Học Tập, Tài Khoản Đồng Bộ &amp; Hiển Thị Furigana | Duro</title>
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

		{#if savedNotice}
			<span class="inline-flex items-center gap-1.5 rounded-full border border-brand-yellow bg-bg-yellow-soft px-3 py-1 text-xs font-bold text-text-on-yellow">
				<CheckCircle2 class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				Đã áp dụng tức thì
			</span>
		{/if}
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

		{#if accountMessageVi}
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

					<button
						type="button"
						onclick={() => (showPasswordPanel = !showPasswordPanel)}
						aria-expanded={showPasswordPanel}
						class="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-border-strong bg-bg-surface px-3.5 py-2 text-xs font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow"
					>
						<KeyRound class="h-3.5 w-3.5" aria-hidden="true" />
						<span>Đổi mật khẩu</span>
					</button>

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
						Tên hiển thị trên Hồ sơ Học tập
					</label>
					<input
						id="settings-display-name"
						type="text"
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

			{#if showPasswordPanel}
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
								Mật khẩu mới (>= 8 ký tự)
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
					href={resolve('/auth/login')}
					data-testid="settings-login-link"
					class="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs font-extrabold text-text-on-yellow transition-colors hover:bg-brand-yellow-hover active:bg-brand-yellow-active"
				>
					<LogIn class="h-3.5 w-3.5" aria-hidden="true" />
					<span>Đăng nhập &amp; Đồng bộ tiến độ</span>
				</a>

				<a
					href={resolve('/auth/register')}
					data-testid="settings-register-link"
					class="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-border-strong bg-bg-canvas px-4 py-2 text-xs font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow"
				>
					<UserPlus class="h-3.5 w-3.5" aria-hidden="true" />
					<span>Tạo tài khoản mới</span>
				</a>
			</div>
		{/if}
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
					<p class="mt-1 text-xs text-text-secondary leading-relaxed">{preset.note}</p>
				</button>
			{/each}
		</div>
	</section>

	<!-- 3. Display, Furigana, Han-Viet, Quick-Lookup, Sakura Petals & Kanji Copybook Grading -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
		<div class="flex items-center gap-2 text-sm font-extrabold text-text-primary">
			<Eye class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
			<h2>Hiển thị Tiếng Nhật & Tương tác Thông minh</h2>
		</div>

		<div class="mt-3 divide-y divide-border-default">
			<div class="flex items-center justify-between gap-4 py-3 first:pt-0">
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
						Tự bật thanh nổi mini (Nghe · Lưu SRS · Hỏi AI · Tra chi tiết) khi bôi đen từ tiếng Nhật ở bất kỳ trang nào.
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
						Hiển thị cánh hoa anh đào rơi nhẹ nhàng trên nền trang học tập. Tắt nếu bạn muốn không gian tối giản tuyệt đối.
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
				<h2>Giọng đọc & Tốc độ Phát âm Tiếng Nhật (ja-JP TTS)</h2>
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
		{/if}
	</section>
</div>
