<script lang="ts">
	import { AlertTriangle, Home, Search } from '@lucide/svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import DuroPenguinLogo from '$components/brand/DuroPenguinLogo.svelte';

	const statusCode = $derived(page.status || 404);
	const isNotFound = $derived(statusCode === 404);
	const errorMessage = $derived(page.error?.message?.trim() || '');
</script>

<svelte:head>
	<title>{isNotFound ? 'Không tìm thấy trang (404)' : `Đã xảy ra sự cố (${statusCode})`} | Duro</title>
</svelte:head>

<div class="flex min-h-dvh items-center justify-center bg-bg-canvas px-4 py-12 text-text-primary">
	<section
		class="w-full max-w-lg rounded-3xl border border-border-default bg-bg-surface p-6 text-center shadow-[var(--shadow-card)] sm:p-8"
	>
		<div class="mx-auto flex flex-col items-center">
			<DuroPenguinLogo size={56} class="rounded-2xl shadow-xs" />

			<span
				class="mt-4 inline-flex items-center gap-1.5 rounded-full border border-brand-yellow bg-bg-yellow-soft px-3 py-1 text-xs font-extrabold text-text-on-yellow"
			>
				<AlertTriangle class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
				<span>Mã trạng thái {statusCode}</span>
			</span>

			<h1 class="mt-3 text-xl font-extrabold tracking-tight text-text-primary sm:text-2xl">
				{#if isNotFound}
					Trang bạn tìm không tồn tại trên Duro
				{:else}
					Rất tiếc, đã có sự cố tạm thời khi tải trang
				{/if}
			</h1>

			<p class="mt-2 text-sm leading-relaxed text-text-secondary">
				{#if isNotFound}
					Liên kết có thể đã thay đổi hoặc nhập chưa đúng. Bạn có thể quay về Bảng học tập hoặc tra cứu từ vựng, Kanji, ngữ pháp ngay bên dưới.
				{:else}
					Hệ thống gặp trục trặc ngoài ý muốn. Dữ liệu học tập FSRS và Sổ tay của bạn vẫn được lưu an toàn.
				{/if}
			</p>

			{#if errorMessage && !isNotFound}
				<p
					class="mt-3 w-full rounded-xl border border-border-default bg-bg-subtle px-3.5 py-2 font-mono text-xs text-text-secondary"
				>
					{errorMessage}
				</p>
			{/if}

			<div class="mt-6 flex flex-wrap items-center justify-center gap-2.5">
				<a
					href={resolve('/')}
					class="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-brand-yellow px-5 py-2.5 text-sm font-extrabold text-text-on-yellow shadow-2xs transition-colors hover:bg-brand-yellow-hover active:bg-brand-yellow-active"
				>
					<Home class="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
					<span>Về Bảng học tập</span>
				</a>

				<a
					href={resolve('/search')}
					class="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-border-strong bg-bg-canvas px-5 py-2.5 text-sm font-bold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow"
				>
					<Search class="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
					<span>Tra cứu từ điển</span>
				</a>
			</div>
		</div>
	</section>
</div>
