<script lang="ts">
	import { base, resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		BookMarked,
		Flame,
		Ghost,
		HeartPulse,
		Network,
		ShieldAlert,
		SlidersHorizontal,
		Snowflake,
		Sparkles
	} from '@lucide/svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';

	interface Props {
		dueCount?: number;
		ghostCount?: number;
		leechCount?: number;
		foldersCount?: number;
		overdueCount?: number;
		isFrozen?: boolean;
		onOpenFreezeTriage?: () => void;
	}

	let {
		dueCount = 0,
		ghostCount = 0,
		leechCount = 0,
		foldersCount = 0,
		overdueCount = 0,
		isFrozen = false,
		onOpenFreezeTriage
	}: Props = $props();

	const pathname = $derived(page.url.pathname);
	const normalizedPathname = $derived.by(() => {
		if (base && pathname.startsWith(base)) {
			const stripped = pathname.slice(base.length);
			return stripped.startsWith('/') ? stripped : `/${stripped}`;
		}
		return pathname;
	});

	function isTabActive(href: string): boolean {
		const cleanPath = normalizedPathname.replace(/\/+$/, '') || '/';
		const cleanHref = href.replace(/\/+$/, '') || '/';
		if (cleanHref === '/study') return cleanPath === '/study';
		return cleanPath === cleanHref || cleanPath.startsWith(`${cleanHref}/`);
	}

	const showKnowledgeGraphTab = $derived(
		uiPrefs.isFullMode || isTabActive('/study/knowledge-graph')
	);
	const showLeechTab = $derived(
		uiPrefs.isFullMode || leechCount > 0 || isTabActive('/study/leech-clinic')
	);
	const showFreezeBtn = $derived(
		Boolean(onOpenFreezeTriage) && (uiPrefs.isFullMode || isFrozen || overdueCount >= 10)
	);
</script>

<header class="mb-5 rounded-2xl border border-border-default bg-bg-surface p-4 shadow-card">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div>
			<div class="flex flex-wrap items-center gap-2">
				<span
					title="Động cơ lặp lại ngắt quãng FSRS v5 · Lưu trực tiếp trên trình duyệt"
					class="inline-flex items-center gap-1.5 rounded-full bg-bg-yellow-soft px-3 py-1 text-xs font-semibold text-text-on-yellow"
				>
					<Sparkles class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					{uiPrefs.isFullMode
						? 'Động cơ Chống Quên FSRS v5 · Local-First'
						: 'Ôn tập thông minh · Lưu ngay trên máy'}
				</span>
				{#if isFrozen}
					<span
						class="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-bg-subtle px-2.5 py-1 text-xs font-semibold text-text-primary"
					>
						<Snowflake class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						Đang đóng băng kỳ nghỉ
					</span>
				{/if}
			</div>
			<h1 class="mt-1.5 text-xl font-bold tracking-tight text-text-primary sm:text-2xl">
				{uiPrefs.isFullMode
					? 'Hệ thống hóa Kiến thức & Ôn tập Đa Giác Quan'
					: 'Ôn tập & Sổ tay của bạn'}
			</h1>
		</div>

		{#if showFreezeBtn && onOpenFreezeTriage}
			<button
				type="button"
				onclick={onOpenFreezeTriage}
				class="inline-flex items-center gap-2 rounded-xl border border-border-strong bg-bg-subtle px-3.5 py-2 text-xs font-semibold text-text-primary transition hover:border-brand-yellow hover:bg-bg-yellow-tint"
			>
				<ShieldAlert class="h-4 w-4 text-text-primary" strokeWidth={1.8} aria-hidden="true" />
				<span>
					{#if isFrozen}
						Quản lý Kỳ nghỉ
					{:else if uiPrefs.isFullMode}
						Kỳ nghỉ &amp; Giải cứu Tồn đọng
					{:else}
						Tạm nghỉ &amp; Giảm tải
					{/if}
				</span>
			</button>
		{/if}
	</div>

	<nav
		aria-label="Điều hướng phân hệ ôn tập"
		class="mt-4 flex flex-wrap items-center gap-2 border-t border-border-default pt-3.5"
	>
		<a
			href={resolve('/study')}
			aria-current={isTabActive('/study') ? 'page' : undefined}
			class="inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition {isTabActive(
				'/study'
			)
				? 'bg-brand-yellow text-text-on-yellow shadow-xs'
				: 'bg-bg-subtle text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary'}"
		>
			<Flame class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
			<span>{uiPrefs.isFullMode ? '15 Phút Chống Quên' : 'Ôn hôm nay'}</span>
			{#if dueCount + ghostCount > 0}
				<span
					class="rounded-full px-2 py-0.5 text-xs font-bold {isTabActive('/study')
						? 'bg-bg-surface text-text-primary'
						: 'bg-bg-yellow-soft text-text-on-yellow'}"
				>
					{dueCount + ghostCount}
				</span>
			{/if}
		</a>

		<a
			href={resolve('/study/notebooks')}
			aria-current={isTabActive('/study/notebooks') ? 'page' : undefined}
			class="inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition {isTabActive(
				'/study/notebooks'
			)
				? 'bg-brand-yellow text-text-on-yellow shadow-xs'
				: 'bg-bg-subtle text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary'}"
		>
			<BookMarked class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
			<span>{uiPrefs.isFullMode ? 'Sổ tay & BYOD' : 'Sổ tay từ vựng'}</span>
			{#if foldersCount > 0}
				<span class="rounded-full bg-bg-surface px-2 py-0.5 text-xs font-bold text-text-primary">
					{foldersCount}
				</span>
			{/if}
		</a>

		{#if showKnowledgeGraphTab}
			<a
				href={resolve('/study/knowledge-graph')}
				aria-current={isTabActive('/study/knowledge-graph') ? 'page' : undefined}
				title="Bản đồ 5 trạng thái trí nhớ, họ Thanh phù Hán Việt và Ma trận 12 trục Ngữ pháp"
				class="inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition {isTabActive(
					'/study/knowledge-graph'
				)
					? 'bg-brand-yellow text-text-on-yellow shadow-xs'
					: 'bg-bg-subtle text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary'}"
			>
				<Network class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				<span>{uiPrefs.isFullMode ? 'Bản đồ 5 Màu & Thanh phù' : 'Bản đồ tiến độ'}</span>
			</a>
		{/if}

		{#if showLeechTab}
			<a
				href={resolve('/study/leech-clinic')}
				aria-current={isTabActive('/study/leech-clinic') ? 'page' : undefined}
				title="Phòng đặc trị Leech cho các mục hay nhầm >= 3 lần"
				class="inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition {isTabActive(
					'/study/leech-clinic'
				)
					? 'bg-brand-yellow text-text-on-yellow shadow-xs'
					: 'bg-bg-subtle text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary'}"
			>
				<HeartPulse class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				<span>{uiPrefs.isFullMode ? 'Phòng Đặc trị Leech' : 'Từ hay nhầm'}</span>
				{#if leechCount > 0}
					<span
						class="rounded-full px-2 py-0.5 text-xs font-bold {isTabActive('/study/leech-clinic')
							? 'bg-bg-surface text-text-primary'
							: 'bg-bg-yellow-soft text-brand-yellow-text'}"
					>
						{leechCount}
					</span>
				{/if}
			</a>
		{/if}

		{#if uiPrefs.isFullMode && ghostCount > 0}
			<span
				class="ml-auto hidden items-center gap-1.5 rounded-full border border-border-default bg-bg-yellow-tint px-3 py-1 text-xs font-semibold text-text-on-yellow lg:inline-flex"
			>
				<Ghost class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				{ghostCount}/15 Bóng ma lỗi sai đang hoạt động
			</span>
		{:else if !uiPrefs.isFullMode}
			<button
				type="button"
				onclick={() => uiPrefs.setWorkspaceMode('full')}
				title="Mở Bản đồ Thanh phù, Ma trận 12 trục Ngữ pháp và các công cụ FSRS v5 chuyên sâu"
				class="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-canvas px-3 py-1.5 text-xs font-bold text-text-secondary transition hover:border-brand-yellow hover:bg-bg-yellow-tint hover:text-text-primary"
			>
				<SlidersHorizontal class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				<span>Công cụ chuyên sâu</span>
			</button>
		{/if}
	</nav>
</header>
