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
		Snowflake,
		Sparkles
	} from '@lucide/svelte';

	interface Props {
		dueCount?: number;
		ghostCount?: number;
		leechCount?: number;
		foldersCount?: number;
		isFrozen?: boolean;
		onOpenFreezeTriage?: () => void;
	}

	let {
		dueCount = 0,
		ghostCount = 0,
		leechCount = 0,
		foldersCount = 0,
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
</script>

<header class="mb-5 rounded-2xl border border-border-default bg-bg-surface p-4 shadow-card">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div>
			<div class="flex items-center gap-2">
				<span
					class="inline-flex items-center gap-1.5 rounded-full bg-bg-yellow-soft px-3 py-1 text-xs font-semibold text-text-on-yellow"
				>
					<Sparkles class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					Động cơ Chống Quên FSRS v5 · Local-First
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
				Hệ thống hóa Kiến thức & Ôn tập Đa Giác Quan
			</h1>
		</div>

		{#if onOpenFreezeTriage}
			<button
				type="button"
				onclick={onOpenFreezeTriage}
				class="inline-flex items-center gap-2 rounded-xl border border-border-strong bg-bg-subtle px-3.5 py-2 text-xs font-semibold text-text-primary transition hover:border-brand-yellow hover:bg-bg-yellow-tint"
			>
				<ShieldAlert class="h-4 w-4 text-text-primary" strokeWidth={1.8} aria-hidden="true" />
				<span>{isFrozen ? 'Quản lý Kỳ nghỉ' : 'Kỳ nghỉ & Giải cứu Tồn đọng'}</span>
			</button>
		{/if}
	</div>

	<nav
		aria-label="Điều hướng phân hệ ôn tập FSRS"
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
			<span>15 Phút Chống Quên</span>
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
			<span>Sổ tay & BYOD</span>
			{#if foldersCount > 0}
				<span class="rounded-full bg-bg-surface px-2 py-0.5 text-xs font-bold text-text-primary">
					{foldersCount}
				</span>
			{/if}
		</a>

		<a
			href={resolve('/study/knowledge-graph')}
			aria-current={isTabActive('/study/knowledge-graph') ? 'page' : undefined}
			class="inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition {isTabActive(
				'/study/knowledge-graph'
			)
				? 'bg-brand-yellow text-text-on-yellow shadow-xs'
				: 'bg-bg-subtle text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary'}"
		>
			<Network class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
			<span>Bản đồ 5 Màu & Thanh phù</span>
		</a>

		<a
			href={resolve('/study/leech-clinic')}
			aria-current={isTabActive('/study/leech-clinic') ? 'page' : undefined}
			class="inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition {isTabActive(
				'/study/leech-clinic'
			)
				? 'bg-brand-yellow text-text-on-yellow shadow-xs'
				: 'bg-bg-subtle text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary'}"
		>
			<HeartPulse class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
			<span>Phòng Đặc trị Leech</span>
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

		{#if ghostCount > 0}
			<span
				class="ml-auto hidden items-center gap-1.5 rounded-full border border-border-default bg-bg-yellow-tint px-3 py-1 text-xs font-semibold text-text-on-yellow lg:inline-flex"
			>
				<Ghost class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				{ghostCount}/15 Bóng ma lỗi sai đang hoạt động
			</span>
		{/if}
	</nav>
</header>
