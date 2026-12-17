<script lang="ts">
	import { browser } from '$app/environment';
	import { resolve } from '$app/paths';
	import {
		GraduationCap,
		ShieldCheck,
		Trophy,
		Clock,
		Filter,
		BookOpen,
		Sparkles,
		Award,
		ChevronDown,
		ChevronUp,
		Info
	} from '@lucide/svelte';
	import type { JlptExam } from '$types/contracts';
	import JlptExamCard from '$components/jlpt/JlptExamCard.svelte';
	import {
		FALLBACK_JLPT_EXAMS,
		fetchJlptExams,
		getFreeSampleJlptExamIds,
		sortJlptExamsForDisplay
	} from '$components/jlpt/jlpt-data';
	import {
		createExamAttemptsSummaryLive,
		type ExamListingStatus
	} from '$components/jlpt/jlpt-attempt.svelte';
	import { entitlements } from '$runes/entitlements.svelte';

	type LevelTab = 'ALL' | 'N5' | 'N4' | 'N3' | 'N2' | 'N1' | 'JFT_A2';
	type StatusTab = 'all' | ExamListingStatus;

	let exams = $state<JlptExam[]>(sortJlptExamsForDisplay(FALLBACK_JLPT_EXAMS));
	let activeLevel = $state<LevelTab>('ALL');
	let activeStatus = $state<StatusTab>('all');
	let showExamGuide = $state(false);

	const summariesLive = createExamAttemptsSummaryLive(() => exams);
	const summariesMap = $derived(summariesLive.current);

	const shouldGateJlptExams = $derived(
		entitlements.showBillingUI && !entitlements.can('jlptAllExams')
	);
	const freeSampleExamIds = $derived(getFreeSampleJlptExamIds(exams));

	function isExamLocked(examId: string): boolean {
		return shouldGateJlptExams && !freeSampleExamIds.has(examId);
	}

	function handleLockedExamClick(exam: JlptExam) {
		entitlements.openUpgradeModal({
			feature: 'jlptAllExams',
			titleVi: 'Mở khóa toàn bộ kho đề thi thử JLPT CBT',
			descVi: `Gói miễn phí mở sẵn 1 đề đầy đủ cho mỗi cấp độ (N5–N1 & JFT A2). Nâng cấp Duro Pro để làm không giới hạn "${exam.titleVi}" cùng toàn bộ bộ đề mở rộng.`
		});
	}

	$effect(() => {
		if (!browser) return;
		const ctrl = new AbortController();
		void fetchJlptExams(fetch, ctrl.signal).then((merged) => {
			if (!ctrl.signal.aborted && merged.length > 0) {
				exams = merged;
			}
		});
		return () => ctrl.abort();
	});

	const levelTabs: Array<{ id: LevelTab; label: string }> = [
		{ id: 'ALL', label: 'Tất cả đề' },
		{ id: 'N5', label: 'JLPT N5' },
		{ id: 'N4', label: 'JLPT N4' },
		{ id: 'N3', label: 'JLPT N3' },
		{ id: 'N2', label: 'JLPT N2' },
		{ id: 'N1', label: 'JLPT N1' },
		{ id: 'JFT_A2', label: 'JFT-Basic A2' }
	];

	const statusTabs: Array<{ id: StatusTab; label: string }> = [
		{ id: 'all', label: 'Mọi trạng thái' },
		{ id: 'unstarted', label: 'Chưa làm' },
		{ id: 'in_progress', label: 'Đang làm dở' },
		{ id: 'passed', label: 'Đã nộp — Đạt' },
		{ id: 'failed', label: 'Đã nộp — Chưa đạt' }
	];

	const overallStats = $derived.by(() => {
		let inProgress = 0;
		let passed = 0;
		let failed = 0;
		let totalAttempts = 0;

		for (const ex of exams) {
			const s = summariesMap[ex.id];
			if (!s) continue;
			totalAttempts += s.completedCount;
			if (s.listingStatus === 'in_progress') inProgress += 1;
			else if (s.listingStatus === 'passed') passed += 1;
			else if (s.listingStatus === 'failed') failed += 1;
		}

		return { inProgress, passed, failed, totalAttempts };
	});

	const filteredExams = $derived(
		exams.filter((exam) => {
			const st = summariesMap[exam.id]?.listingStatus ?? 'unstarted';
			if (activeLevel === 'JFT_A2') {
				if (exam.examType !== 'JFT_BASIC' && exam.level.toUpperCase() !== 'A2') return false;
			} else if (activeLevel !== 'ALL') {
				if (exam.level.toUpperCase() !== activeLevel) return false;
			}

			if (activeStatus !== 'all' && st !== activeStatus) {
				return false;
			}
			return true;
		})
	);

	function resetFilters() {
		activeLevel = 'ALL';
		activeStatus = 'all';
	}
</script>

<svelte:head>
	<title>Phòng Thi Thử JLPT CBT (N5–N1) & JFT-Basic A2 · Duro</title>
	<meta
		name="description"
		content="Phòng thi thử JLPT CBT N5–N1 và JFT-Basic A2 bấm giờ chuyên nghiệp: Split-pane Dokkai, Audio Choukai, Auto-save chống mất bài, kiểm tra điểm liệt và giải thích AI."
	/>
</svelte:head>

<div class="mx-auto max-w-[1040px] px-4 py-6 sm:px-6 space-y-5">
	<!-- Hero Header: Phòng Thi Thử JLPT CBT & JFT-Basic A2 -->
	<header
		class="rounded-2xl border border-brand-yellow bg-gradient-to-br from-bg-yellow-tint via-bg-yellow-soft to-bg-canvas p-5 sm:p-6 text-text-on-yellow shadow-[var(--shadow-card)] space-y-4"
	>
		<div class="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
			<div class="space-y-2">
				<div class="inline-flex flex-wrap items-center gap-2">
					<span
						class="inline-flex items-center gap-1.5 rounded-full bg-brand-yellow px-3 py-1 text-xs font-bold text-text-on-yellow"
					>
						<GraduationCap class="h-3.5 w-3.5 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
						Phòng Thi Thử CBT Bấm Giờ
					</span>
					<span
						class="inline-flex items-center gap-1 rounded-full bg-bg-canvas px-2.5 py-1 text-xs font-semibold text-text-primary border border-border-strong"
					>
						<ShieldCheck class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						Auto-save IndexedDB · Không mất bài khi F5
					</span>
				</div>

				<h1 class="text-2xl sm:text-3xl font-bold text-text-on-yellow">
					Luyện Đề Thi Thử JLPT (N5 → N1) & JFT-Basic A2
				</h1>

				<p class="text-sm sm:text-[15px] text-text-on-yellow/90 max-w-2xl leading-relaxed">
					Mô phỏng chuẩn giao diện máy tính CBT đủ 4 kỹ năng: <strong>Từ vựng · Ngữ pháp</strong>,
					<strong>Đọc hiểu Split-pane 2 cột</strong>, <strong>Nghe hiểu Choukai</strong>, tự động xét ngưỡng điểm liệt từng phần và đẩy mục sai vào <strong>Ghost Reviews FSRS</strong>.
				</p>
			</div>

			<div class="flex shrink-0 flex-wrap items-center gap-2.5">
				<a
					href={resolve('/reading')}
					class="inline-flex items-center gap-2 rounded-xl border border-border-strong bg-bg-surface px-4 py-2.5 text-xs sm:text-sm font-bold text-text-primary hover:bg-bg-subtle transition-colors"
				>
					<BookOpen class="h-4 w-4 text-text-primary" strokeWidth={1.8} aria-hidden="true" />
					<span>Sang Đọc báo Phân cấp →</span>
				</a>
			</div>
		</div>

		<!-- Dải Thống kê Hồ sơ Thi thử từ duroDb.jlptExamAttempts -->
		<div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2">
			<div class="rounded-xl bg-bg-surface/95 border border-border-default p-3">
				<p class="text-xs text-text-secondary">Tổng số đề CBT</p>
				<p class="mt-0.5 text-lg font-extrabold text-text-primary">{exams.length} đề gốc</p>
			</div>
			<div class="rounded-xl bg-bg-surface/95 border border-border-default p-3">
				<p class="text-xs text-text-secondary">Đang làm dở (Auto-save)</p>
				<p class="mt-0.5 text-lg font-extrabold text-text-primary inline-flex items-center gap-1.5">
					<Clock class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					{overallStats.inProgress} đề
				</p>
			</div>
			<div class="rounded-xl bg-bg-surface/95 border border-border-default p-3">
				<p class="text-xs text-text-secondary">Đề đã nộp & Đạt</p>
				<p class="mt-0.5 text-lg font-extrabold text-text-primary inline-flex items-center gap-1.5">
					<Trophy class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					{overallStats.passed} đề
				</p>
			</div>
			<div class="rounded-xl bg-bg-surface/95 border border-border-default p-3">
				<p class="text-xs text-text-secondary">Tổng lượt đã chấm</p>
				<p class="mt-0.5 text-lg font-extrabold text-text-primary">{overallStats.totalAttempts} lượt</p>
			</div>
		</div>
	</header>

	<!-- Tóm tắt gọn chuẩn chấm điểm JLPT vs JFT-Basic A2 (thu gọn mặc định để đề thi nổi bật ngay trên màn hình đầu) -->
	<section
		aria-label="Quy chuẩn chấm điểm JLPT và JFT-Basic A2"
		class="rounded-2xl border border-border-default bg-bg-surface shadow-[var(--shadow-card)] overflow-hidden"
	>
		<button
			type="button"
			onclick={() => (showExamGuide = !showExamGuide)}
			aria-expanded={showExamGuide}
			class="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-bg-yellow-tint/50 sm:px-5"
		>
			<span class="flex flex-wrap items-center gap-2 text-xs font-semibold text-text-primary sm:text-sm">
				<Info class="h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				<span>
					<strong>Chuẩn chấm điểm:</strong> JLPT 180đ (liệt &lt;19đ/phần) · JFT-Basic A2 250đ (đạt ≥200đ) · Đề đầy đủ xếp ưu tiên đầu danh sách
				</span>
			</span>
			<span class="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-brand-yellow-text">
				<span>{showExamGuide ? 'Thu gọn' : 'Chi tiết'}</span>
				{#if showExamGuide}
					<ChevronUp class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				{:else}
					<ChevronDown class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				{/if}
			</span>
		</button>

		{#if showExamGuide}
			<div class="grid grid-cols-1 gap-3.5 border-t border-border-default bg-bg-canvas/70 p-4 md:grid-cols-2 sm:p-5">
				<div class="rounded-xl border border-border-default bg-bg-surface p-4 space-y-1.5">
					<div class="inline-flex items-center gap-2 text-xs font-bold text-brand-yellow-text">
						<ShieldCheck class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						<span>CHUẨN CHẤM ĐIỂM JLPT N5 – N1</span>
					</div>
					<h2 class="text-sm font-bold text-text-primary">
						Thang 180 điểm · Kiểm tra chặt chẽ ngưỡng điểm liệt từng phần
					</h2>
					<p class="text-xs text-text-secondary leading-relaxed">
						Mỗi đề JLPT gồm 3 phần điểm độc lập (60đ/phần). Thí sinh chỉ đỗ khi đạt đồng thời <strong>Tổng điểm chuẩn</strong> (80–100đ tùy cấp) và không phần nào rơi xuống dưới <strong>ngưỡng điểm liệt 19/60đ</strong>.
					</p>
				</div>

				<div class="rounded-xl border border-brand-yellow bg-bg-subtle/70 p-4 space-y-1.5">
					<div class="inline-flex items-center gap-2 text-xs font-bold text-text-primary">
						<Award class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						<span>KỲ THI JFT-BASIC A2 (TOKUTEI GINOU)</span>
					</div>
					<h2 class="text-sm font-bold text-text-primary">
						Thi máy tính CBT 100% · Thang 250 điểm (Đạt ≥ 200đ)
					</h2>
					<p class="text-xs text-text-secondary leading-relaxed">
						Kỳ thi của Japan Foundation dành cho diện <strong>Kỹ năng đặc định (Tokutei Ginou)</strong> đánh giá năng lực giao tiếp đời sống & công việc mức A2 (tương đương N4 thực chiến), chấm tổng 200/250 điểm và không áp điểm liệt phần lẻ.
					</p>
				</div>
			</div>
		{/if}
	</section>

	<!-- Thanh Lọc Cấp độ & Trạng thái Làm bài -->
	<section
		aria-label="Bộ lọc đề thi thử"
		class="rounded-2xl border border-border-default bg-bg-surface p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-3.5"
	>
		<!-- Hàng 1: Cấp độ -->
		<div role="tablist" aria-label="Cấp độ đề thi" class="flex flex-wrap items-center gap-2">
			{#each levelTabs as tab (tab.id)}
				{@const isActive = activeLevel === tab.id}
				<button
					type="button"
					role="tab"
					aria-selected={isActive}
					onclick={() => (activeLevel = tab.id)}
					class="rounded-xl px-3.5 py-2 text-xs sm:text-sm font-bold transition-all cursor-pointer {isActive
						? 'bg-brand-yellow text-text-on-yellow border border-brand-yellow shadow-xs'
						: 'bg-bg-subtle text-text-primary border border-border-default hover:bg-bg-yellow-tint'}"
				>
					{tab.label}
				</button>
			{/each}
		</div>

		<!-- Hàng 2: Trạng thái -->
		<div class="flex flex-wrap items-center gap-1.5 pt-3 border-t border-border-default">
			<span class="inline-flex items-center gap-1 text-xs font-semibold text-text-secondary mr-1">
				<Filter class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				Trạng thái:
			</span>
			{#each statusTabs as st (st.id)}
				{@const isStActive = activeStatus === st.id}
				<button
					type="button"
					onclick={() => (activeStatus = st.id)}
					class="rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer {isStActive
						? 'bg-bg-yellow-soft border border-brand-yellow text-text-on-yellow'
						: 'bg-bg-canvas border border-border-default text-text-secondary hover:bg-bg-subtle hover:text-text-primary'}"
				>
					{st.label}
				</button>
			{/each}
		</div>
	</section>

	<!-- Danh sách Thẻ Đề Thi -->
	{#if filteredExams.length > 0}
		<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
			{#each filteredExams as exam (exam.id)}
				<JlptExamCard
					{exam}
					summary={summariesMap[exam.id]}
					lockedPro={isExamLocked(exam.id)}
					onLockedClick={handleLockedExamClick}
				/>
			{/each}
		</div>
	{:else}
		<div
			class="rounded-2xl border border-border-default bg-bg-surface p-8 text-center shadow-[var(--shadow-card)] space-y-3"
		>
			<div
				class="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-bg-yellow-soft text-text-on-yellow border border-brand-yellow"
			>
				<Sparkles class="h-6 w-6 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
			</div>
			<h2 class="text-lg font-bold text-text-primary">
				Chưa có đề thi nào khớp với bộ lọc đã chọn
			</h2>
			<p class="mx-auto max-w-md text-sm text-text-secondary">
				Hãy thử chọn cấp độ khác hoặc bấm đặt lại bộ lọc để xem đầy đủ danh sách đề thi thử JLPT N5–N1 và JFT-Basic A2.
			</p>
			<div class="pt-2">
				<button
					type="button"
					onclick={resetFilters}
					class="inline-flex items-center gap-2 rounded-xl bg-brand-yellow px-4 py-2 text-sm font-bold text-text-on-yellow hover:bg-brand-yellow-hover cursor-pointer"
				>
					Hiện tất cả đề thi ({exams.length})
				</button>
			</div>
		</div>
	{/if}
</div>
