<script lang="ts">
	import { BookOpen, Check, Compass, GraduationCap, Search, X } from '@lucide/svelte';
	import { authStore } from '$runes/auth-sync.svelte';
	import { uiPrefs, type LearningGoal } from '$runes/ui-prefs.svelte';
	import type { JlptLevel } from '$types/contracts';

	let selectedLevel = $state<JlptLevel>(uiPrefs.targetJlpt);
	let selectedGoal = $state<LearningGoal>(uiPrefs.learningGoal ?? 'daily_study');

	const LEVEL_OPTIONS: Array<{ level: JlptLevel; label: string }> = [
		{ level: 'N5', label: 'N5 · Mới bắt đầu' },
		{ level: 'N4', label: 'N4 · Sơ cấp' },
		{ level: 'N3', label: 'N3 · Trung cấp' },
		{ level: 'N2', label: 'N2 · Khá' },
		{ level: 'N1', label: 'N1 · Cao cấp' }
	];

	const GOAL_OPTIONS: Array<{
		id: LearningGoal;
		label: string;
		desc: string;
		icon: typeof Search;
	}> = [
		{
			id: 'lookup',
			label: 'Tra từ & Dịch nhanh',
			desc: 'Ưu tiên từ điển, dịch câu và đọc hiểu',
			icon: Search
		},
		{
			id: 'daily_study',
			label: 'Tự học mỗi ngày',
			desc: 'Cân bằng tra từ, viết Kanji và ôn tập',
			icon: BookOpen
		},
		{
			id: 'jlpt_exam',
			label: 'Ôn thi JLPT',
			desc: 'Ưu tiên luyện đề, đọc báo và ôn từ sắp quên',
			icon: GraduationCap
		}
	];

	function handleApply() {
		uiPrefs.completeQuickOnboarding({
			jlpt: selectedLevel,
			goal: selectedGoal
		});
		if (authStore.status === 'authenticated') {
			void authStore.updateProfile({ targetJlptLevel: selectedLevel }).catch(() => {});
		}
	}
</script>

<section
	data-testid="home-quick-onboarding"
	aria-label="Chọn nhanh trình độ và mục tiêu học tiếng Nhật"
	class="rounded-2xl border border-brand-yellow/60 bg-bg-surface p-5 shadow-[var(--shadow-card)]"
>
	<div class="flex items-start justify-between gap-3">
		<div class="flex items-center gap-2">
			<span
				class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-bg-yellow-soft text-text-on-yellow"
			>
				<Compass class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
			</span>
			<div>
				<h2 class="text-sm font-extrabold text-text-primary">
					Tùy chỉnh nhanh theo nhu cầu của bạn (10 giây)
				</h2>
				<p class="text-xs text-text-secondary">
					Chọn trình độ &amp; mục tiêu để Duro gợi ý đúng nội dung phù hợp ngay trên Trang chủ.
				</p>
			</div>
		</div>

		<button
			type="button"
			data-testid="quick-onboarding-skip"
			onclick={() => uiPrefs.dismissQuickOnboarding()}
			class="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-text-secondary transition-colors hover:bg-bg-subtle hover:text-text-primary"
			aria-label="Bỏ qua bước chọn nhanh mục tiêu"
		>
			<span>Bỏ qua</span>
			<X class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
		</button>
	</div>

	<!-- Step 1: JLPT Level -->
	<div class="mt-4">
		<p class="text-[11px] font-bold tracking-wide text-text-secondary uppercase">
			1. Trình độ mục tiêu của bạn
		</p>
		<div class="mt-2 flex flex-wrap gap-1.5">
			{#each LEVEL_OPTIONS as opt (opt.level)}
				{@const active = selectedLevel === opt.level}
				<button
					type="button"
					aria-pressed={active}
					data-testid="quick-onboarding-level-{opt.level}"
					onclick={() => (selectedLevel = opt.level)}
					class="rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors {active
						? 'border-brand-yellow bg-brand-yellow text-text-on-yellow shadow-2xs'
						: 'border-border-default bg-bg-canvas text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft'}"
				>
					{opt.label}
				</button>
			{/each}
		</div>
	</div>

	<!-- Step 2: Primary Goal -->
	<div class="mt-4">
		<p class="text-[11px] font-bold tracking-wide text-text-secondary uppercase">
			2. Bạn muốn dùng Duro làm gì trước?
		</p>
		<div class="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
			{#each GOAL_OPTIONS as goal (goal.id)}
				{@const active = selectedGoal === goal.id}
				{@const Icon = goal.icon}
				<button
					type="button"
					aria-pressed={active}
					data-testid="quick-onboarding-goal-{goal.id}"
					onclick={() => (selectedGoal = goal.id)}
					class="flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors {active
						? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
						: 'border-border-default bg-bg-canvas text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-tint/45'}"
				>
					<span
						class="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg {active
							? 'bg-brand-yellow text-text-on-yellow'
							: 'bg-bg-subtle text-text-primary'}"
					>
						<Icon class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					</span>
					<span class="min-w-0">
						<span class="block text-xs font-extrabold">{goal.label}</span>
						<span class="mt-0.5 block text-[11px] leading-snug text-text-secondary">
							{goal.desc}
						</span>
					</span>
				</button>
			{/each}
		</div>
	</div>

	<div class="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border-default pt-3">
		<p class="text-[11px] text-text-secondary">
			Bạn luôn có thể đổi trình độ hoặc bật giao diện <strong>Đầy đủ</strong> bất cứ lúc nào.
		</p>
		<button
			type="button"
			data-testid="quick-onboarding-apply"
			onclick={handleApply}
			class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs font-extrabold text-text-on-yellow shadow-2xs transition-colors hover:bg-brand-yellow-hover active:bg-brand-yellow-active"
		>
			<Check class="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
			<span>Áp dụng lộ trình này</span>
		</button>
	</div>
</section>
