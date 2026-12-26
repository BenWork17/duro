<script lang="ts">
	import {
		ArrowRight,
		BookOpen,
		BrainCircuit,
		ChevronDown,
		ChevronLeft,
		ChevronRight,
		ChevronUp,
		GraduationCap,
		Grid2x2,
		Languages,
		Lightbulb,
		Newspaper,
		PenTool,
		Play,
		Search,
		SlidersHorizontal,
		Sparkles
	} from '@lucide/svelte';
	import { resolve } from '$app/paths';
	import StreamingRubyText from '$components/ai/StreamingRubyText.svelte';
	import QuickOnboardingCard from '$components/home/QuickOnboardingCard.svelte';
	import { duroDb, hasIndexedDb, isUntouchedDemoRecord } from '$db/duro-db';
	import { aiDrawer } from '$runes/ai-drawer.svelte';
	import { useDashboardLearningStats, useLiveDexie } from '$runes/dexie-live.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import type { Component } from 'svelte';

	const statsResource = useDashboardLearningStats();
	const stats = $derived(statsResource.current);

	// Detect whether user has real study records beyond the untouched first-visit demo seed
	const realActivityResource = useLiveDexie(
		async () => {
			if (!hasIndexedDb()) return { hasRealActivity: false, realCardsCount: 0, realKanjiCount: 0 };
			const [cards, copybooks, exams] = await Promise.all([
				duroDb.srsCards.toArray(),
				duroDb.kanjiCopybookSessions.toArray(),
				duroDb.jlptExamAttempts.toArray()
			]);
			const realCards = cards.filter((c) => !c.deletedAt && !isUntouchedDemoRecord(c));
			const realKanji = copybooks.filter(
				(k) => !k.deletedAt && !isUntouchedDemoRecord(k) && k.completedCells > 0
			);
			const realExams = exams.filter((e) => !e.deletedAt && !isUntouchedDemoRecord(e));
			return {
				hasRealActivity: realCards.length > 0 || realKanji.length > 0 || realExams.length > 0,
				realCardsCount: realCards.length,
				realKanjiCount: realKanji.length
			};
		},
		{ hasRealActivity: false, realCardsCount: 0, realKanjiCount: 0 }
	);

	const isOnboardingUser = $derived(
		!realActivityResource.isLoading && !realActivityResource.current.hasRealActivity
	);

	const targetJlpt = $derived(uiPrefs.targetJlpt || stats.targetJlpt || 'N3');
	const totalDueToday = $derived(
		(stats.dueCount ?? 0) + (stats.ghostCount ?? 0) + (stats.blindKanjiDueCount ?? 0)
	);

	// Strictly compute 0% when 0 cards/kanji (no fake `|| 1` inflation!)
	const vocabPct = $derived(
		Math.min(
			100,
			Math.round(((stats.vocabMasteredCount ?? 0) / Math.max(stats.vocabTotalTarget || 100, 1)) * 100)
		)
	);

	const kanjiPct = $derived(
		Math.min(
			100,
			Math.round(((stats.kanjiPracticedCount ?? 0) / Math.max(stats.kanjiTotalTarget || 80, 1)) * 100)
		)
	);

	interface SimplePathwayCard {
		id: string;
		badge: string;
		title: string;
		desc: string;
		cta: string;
		href:
			| '/search?q=%E5%8B%89%E5%BC%B7&tab=vocab'
			| '/translate'
			| '/reading'
			| '/jlpt'
			| '/study'
			| '/kanji-studio/kana'
			| '/kanji-studio?kanji=%E5%AD%A6'
			| '/kanji-studio?kanji=%E5%AD%A6,%E5%8B%89,%E5%BC%B7';
		icon: Component<{
			class?: string;
			strokeWidth?: number;
			'aria-hidden'?: boolean | 'true' | 'false';
		}>;
	}

	const simplePathwayCards = $derived.by((): SimplePathwayCard[] => {
		if (uiPrefs.learningGoal === 'lookup') {
			return [
				{
					id: 'lookup-dict',
					badge: 'TRA TỪ NHANH',
					title: 'Tra từ điển Nhật – Việt & Hán Việt',
					desc: 'Thử tra từ 勉強 để xem nghĩa, cách đọc, phát âm chuẩn và lưu vào Sổ tay 1 chạm.',
					cta: 'Tra thử ngay',
					href: '/search?q=%E5%8B%89%E5%BC%B7&tab=vocab',
					icon: Search
				},
				{
					id: 'lookup-translate',
					badge: 'DỊCH & TÁCH TỪ',
					title: 'Dịch câu tiếng Nhật kèm cách đọc',
					desc: 'Dán đoạn văn bất kỳ để tự gắn Furigana và bấm xem nghĩa từng từ trong câu.',
					cta: 'Mở khung dịch câu',
					href: '/translate',
					icon: Languages
				},
				{
					id: 'lookup-reading',
					badge: 'ĐỌC HIỂU THỰC TẾ',
					title: 'Đọc báo tiếng Nhật phân cấp dễ – khó',
					desc: 'Chạm trực tiếp vào từ mới trong bài đọc để xem nghĩa và lưu học ngay.',
					cta: 'Mở phòng đọc báo',
					href: '/reading',
					icon: Newspaper
				}
			];
		}

		if (uiPrefs.learningGoal === 'jlpt_exam') {
			return [
				{
					id: 'exam-jlpt',
					badge: `MỤC TIÊU JLPT ${targetJlpt}`,
					title: `Làm thử đề thi JLPT ${targetJlpt} chuẩn giờ`,
					desc: 'Đủ 4 kỹ năng Từ vựng, Ngữ pháp, Đọc hiểu & Nghe hiểu có chấm điểm chi tiết.',
					cta: 'Vào phòng thi thử',
					href: '/jlpt',
					icon: GraduationCap
				},
				{
					id: 'exam-review',
					badge: 'ÔN TẬP THÔNG MINH',
					title: 'Ôn gọn từ vựng sắp quên mỗi ngày',
					desc: 'Tự gom các từ sắp quên và câu từng làm sai để bạn củng cố trong 15 phút.',
					cta: 'Vào phiên ôn hôm nay',
					href: '/study',
					icon: BrainCircuit
				},
				{
					id: 'exam-reading',
					badge: 'LUYỆN ĐỌC & NGHE',
					title: 'Đọc báo phân cấp kèm phát âm mẫu',
					desc: 'Luyện đọc hiểu với công tắc bật/tắt Furigana 1 chạm và nghe tốc độ tùy chỉnh.',
					cta: 'Đọc 1 bài ngắn',
					href: '/reading',
					icon: Newspaper
				}
			];
		}

		if (targetJlpt === 'N5') {
			return [
				{
					id: 'n5-kana',
					badge: 'NỀN TẢNG N5',
					title: 'Học bảng chữ cái Hiragana & Katakana',
					desc: 'Làm quen từng chữ cái kèm phát âm bản xứ và thứ tự nét viết cơ bản.',
					cta: 'Mở bảng chữ cái',
					href: '/kanji-studio/kana',
					icon: Grid2x2
				},
				{
					id: 'n5-dict',
					badge: 'TRA & LƯU TỪ',
					title: 'Tra cứu & lưu từ vựng đầu tiên',
					desc: 'Thử tra từ 勉強, nghe phát âm và lưu vào Sổ tay để hệ thống tự nhắc ôn.',
					cta: 'Tra thử từ mẫu',
					href: '/search?q=%E5%8B%89%E5%BC%B7&tab=vocab',
					icon: Search
				},
				{
					id: 'n5-kanji',
					badge: 'TẬP VIẾT KANJI',
					title: 'Tập viết chữ Hán từng bước (学)',
					desc: 'Tô theo bóng nét dẫn đường rồi tự viết lại để nhớ mặt chữ tự nhiên.',
					cta: 'Mở vở tập viết',
					href: '/kanji-studio?kanji=%E5%AD%A6',
					icon: PenTool
				}
			];
		}

		return [
			{
				id: 'daily-dict',
				badge: `TRA TỪ ${targetJlpt}`,
				title: 'Tra cứu & lưu từ mới vào Sổ tay',
				desc: 'Tra bằng tiếng Việt, Romaji hoặc chữ Hán rồi lưu 1 chạm để ôn lâu dài.',
				cta: 'Tra thử từ 勉強',
				href: '/search?q=%E5%8B%89%E5%BC%B7&tab=vocab',
				icon: Search
			},
			{
				id: 'daily-kanji',
				badge: 'TẬP VIẾT KANJI',
				title: 'Luyện viết chữ Hán từng bước dễ nhớ',
				desc: 'Tô theo nét chuẩn, giảm dần chữ mờ rồi tự viết lại từ ghép có phát âm.',
				cta: 'Mở vở tập viết',
				href: '/kanji-studio?kanji=%E5%AD%A6,%E5%8B%89,%E5%BC%B7',
				icon: PenTool
			},
			{
				id: 'daily-reading',
				badge: 'ĐỌC BÁO & NGHE',
				title: 'Đọc 1 bài báo ngắn có sẵn Furigana',
				desc: '18 bài đọc chia cấp dễ – khó kèm phát âm mẫu và chạm từ để tra ngay.',
				cta: 'Mở phòng đọc báo',
				href: '/reading',
				icon: Newspaper
			}
		];
	});

	interface MistakeTip {
		id: string;
		badge: string;
		title: string;
		wrongRuby: string;
		rightRuby: string;
		explanationVi: string;
		aiTargetText: string;
	}

	const DAILY_TIPS: MistakeTip[] = [
		{
			id: 'tip-benkyou-narau',
			badge: 'Từ vựng dễ nhầm N5–N4',
			title: 'Phân biệt 勉強する (Tự học bài) và 習う (Thọ giáo kỹ năng từ thầy cô)',
			wrongRuby: '× [先生]{せんせい}にピアノを[勉強]{べんきょう}しました。',
			rightRuby: '○ [先生]{せんせい}にピアノを[習]{なら}いました。',
			explanationVi:
				'Khi học một kỹ năng thực hành (nhạc cụ, bơi lội, trà đạo) có người hướng dẫn trực tiếp, tiếng Nhật dùng 習う (TẬP). 勉強する (MIỄN CƯỜNG) dùng cho tự ôn bài hoặc nghiên cứu kiến thức.',
			aiTargetText: '勉強する と 習う と 学ぶ の違い'
		},
		{
			id: 'tip-matsu-motsu',
			badge: 'Cặp Kanji sinh đôi N4',
			title: 'Đừng nhầm bộ Xích 彳 của 待 (ĐÃI - Chờ đợi) với bộ Thủ 扌 của 持 (TRÌ - Cầm nắm)',
			wrongRuby: '× バス[停]{てい}で[友達]{ともだち}を[持]{ま}っています。',
			rightRuby: '○ バス[停]{てい}で[友達]{ともだち}を[待]{ま}っています。',
			explanationVi:
				'待 có bộ Xích (彳 - bước chân dừng lại trên đường để CHỜ ĐỢI). 持 có bộ Thủ (扌 - bàn tay CẦM NẮM đồ vật). Cả hai đều ghép với thanh phù 寺 (TỰ).',
			aiTargetText: '待 と 持 の見分け方'
		},
		{
			id: 'tip-okagede-seide',
			badge: 'Ngữ pháp N3',
			title: '〜おかげで (Nhờ có...) chỉ đi với kết quả tích cực; kết quả xấu phải dùng 〜せいで',
			wrongRuby: '× [風邪]{かぜ}のおかげで、[試験]{しけん}に[落]{お}ちてしまった。',
			rightRuby: '○ [風邪]{かぜ}のせいで、[試験]{しけん}に[落]{お}ちてしまった。',
			explanationVi:
				'Dùng 〜おかげで cho chuyện buồn/thất bại sẽ mang sắc thái mỉa mai châm biếm trong tiếng Nhật. Khi nêu nguyên nhân dẫn tới hậu quả không mong muốn, hãy dùng 〜せいで.',
			aiTargetText: '〜おかげで と 〜せいで の使い分け'
		}
	];

	let tipIdx = $state(0);
	let simpleTipOpen = $state(false);
	const currentTip = $derived(DAILY_TIPS[tipIdx % DAILY_TIPS.length]);

	function nextTip() {
		tipIdx = (tipIdx + 1) % DAILY_TIPS.length;
	}

	function prevTip() {
		tipIdx = (tipIdx - 1 + DAILY_TIPS.length) % DAILY_TIPS.length;
	}
</script>

<svelte:head>
	<title>Duro — Bảng Học Tập &amp; Từ Điển Tiếng Nhật Chống Quên Thông Minh</title>
</svelte:head>

<div class="space-y-6">
	<!-- 1. Warm Honey-Yellow Hero Banner (Strict #1C1917 Dark Text on Yellow!) -->
	<section
		style="background: linear-gradient(135deg, #FEF3C7 0%, #FDE68A 62%, #FACC15 100%);"
		class="relative overflow-hidden rounded-[20px] border border-brand-yellow/45 p-5 text-text-on-yellow shadow-[var(--shadow-card)] sm:p-6"
	>
		<div class="relative z-10 max-w-2xl">
			<div class="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-full border border-text-primary/15 bg-bg-surface/80 px-3 py-1 text-xs font-extrabold text-text-on-yellow">
				<span>{isOnboardingUser ? 'CHÀO MỪNG BẠN ĐẾN VỚI DURO' : 'LỊCH ÔN TẬP HÔM NAY'}</span>
				<span>·</span>
				<span>MỤC TIÊU JLPT {targetJlpt}</span>
			</div>

			<h1 class="mt-3 text-xl font-extrabold tracking-tight text-text-on-yellow sm:text-2xl">
				{#if isOnboardingUser}
					Chào mừng đến Duro — 15 Phút Chống Quên Hôm Nay!
				{:else}
					15 Phút Chống Quên Hôm Nay — Đừng để kiến thức rơi rụng!
				{/if}
			</h1>

			<p class="mt-1.5 text-sm leading-relaxed font-medium text-text-on-yellow/90">
				{#if isOnboardingUser}
					{#if uiPrefs.isFullMode}
						Hãy tra thử từ vựng đầu tiên, lưu vào Sổ tay FSRS v5 hoặc chép thử 1 chữ Kanji để hệ thống tự xây dựng lịch ôn JLPT {targetJlpt} cá nhân hóa cho bạn.
					{:else}
						Bắt đầu đơn giản: tra một từ tiếng Nhật, tập viết chữ Kanji hoặc ôn nhanh 15 phút để nhớ lâu mỗi ngày.
					{/if}
				{:else if totalDueToday > 0}
					{#if uiPrefs.isFullMode}
						Bạn có <strong>{totalDueToday} mục</strong> đang tiến gần ngưỡng quên (70% Ôn FSRS · 20%
						Sửa lỗi Ghost · 10% Chép mù Kanji Genkouyoushi).
					{:else}
						Bạn có <strong>{totalDueToday} mục</strong> cần ôn nhanh hôm nay để giữ kiến thức không bị rơi rụng.
					{/if}
				{:else}
					Tuyệt vời! Bạn đã hoàn thành sạch hàng đợi ôn tập hôm nay. Hãy khám phá từ mới hoặc luyện viết Kanji nhé!
				{/if}
			</p>

			<div class="mt-4 flex flex-wrap items-center gap-3">
				<a
					href={resolve('/study')}
					class="inline-flex items-center gap-2 rounded-full bg-text-primary px-5 py-2.5 text-sm font-extrabold text-bg-canvas shadow-sm transition-transform hover:-translate-y-0.5"
				>
					<Play class="h-4 w-4 fill-current" strokeWidth={1.8} aria-hidden="true" />
					Bắt đầu 15 phút chống quên
				</a>
				<a
					href={resolve('/search')}
					class="inline-flex items-center gap-1.5 rounded-full border border-text-primary/25 bg-bg-surface/85 px-4 py-2.5 text-xs font-extrabold text-text-on-yellow transition-colors hover:bg-bg-surface"
				>
					<Search class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					{uiPrefs.isFullMode ? 'Không gian Tra cứu 5 Tab' : 'Tra từ điển ngay'}
				</a>
			</div>
		</div>

		<!-- Subtle decorative Kanji watermark in dark ink at 7% opacity -->
		<span
			aria-hidden="true"
			class="pointer-events-none absolute -right-3 -bottom-6 select-none font-jp text-[128px] font-extrabold text-text-primary/[0.07]"
		>
			強
		</span>
	</section>

	<!-- 1B. Non-blocking 10-Second Level & Goal Picker for New Users -->
	{#if isOnboardingUser && !uiPrefs.onboardingDismissed}
		<QuickOnboardingCard />
	{/if}

	<!-- 2. Strip of 3 Detailed Stat Cards (Shown in Full Mode only; Simple Mode relies on Right Rail to avoid duplication) -->
	{#if uiPrefs.isFullMode}
		<section
			data-testid="home-full-stats-strip"
			aria-label="Chỉ số học tập cốt lõi"
			class="grid grid-cols-1 gap-4 sm:grid-cols-3"
		>
			<!-- Stat Card 1: JLPT Vocab & Grammar -->
			<a
				href={resolve('/study/notebooks')}
				class="group rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)] transition-all hover:-translate-y-0.5 hover:border-border-strong hover:shadow-[var(--shadow-card-hover)]"
			>
				<div class="flex items-center justify-between">
					<span class="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-bg-yellow-soft text-text-on-yellow">
						<BookOpen class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
					</span>
					<span class="rounded-full bg-bg-subtle px-2.5 py-0.5 text-xs font-bold text-text-primary">
						JLPT {targetJlpt}
					</span>
				</div>
				<p class="mt-3 text-xs font-semibold text-text-secondary">Từ &amp; Ngữ pháp JLPT</p>
				<div class="mt-0.5 flex items-baseline justify-between">
					<span class="text-lg font-extrabold text-text-primary">
						{stats.vocabMasteredCount} / {stats.vocabTotalTarget}
					</span>
					<span class="text-xs font-bold text-brand-yellow-text">{vocabPct}%</span>
				</div>
				<div class="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-bg-subtle">
					<div
						style="width: {vocabPct}%"
						class="h-full rounded-full bg-brand-yellow transition-all duration-500"
					></div>
				</div>
			</a>

			<!-- Stat Card 2: Kanji Genkouyoushi Copybook -->
			<a
				href={resolve('/kanji-studio')}
				class="group rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)] transition-all hover:-translate-y-0.5 hover:border-border-strong hover:shadow-[var(--shadow-card-hover)]"
			>
				<div class="flex items-center justify-between">
					<span class="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-bg-yellow-soft text-text-on-yellow">
						<PenTool class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
					</span>
					<span class="rounded-full bg-bg-subtle px-2.5 py-0.5 text-xs font-bold text-text-primary">
						Genkouyoushi
					</span>
				</div>
				<p class="mt-3 text-xs font-semibold text-text-secondary">Vở tập chép Kanji</p>
				<div class="mt-0.5 flex items-baseline justify-between">
					<span class="text-lg font-extrabold text-text-primary">
						{stats.kanjiPracticedCount} / {stats.kanjiTotalTarget} chữ
					</span>
					<span class="text-xs font-bold text-brand-yellow-text">{kanjiPct}%</span>
				</div>
				<div class="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-bg-subtle">
					<div
						style="width: {kanjiPct}%"
						class="h-full rounded-full bg-brand-yellow transition-all duration-500"
					></div>
				</div>
			</a>

			<!-- Stat Card 3: FSRS Memory Retention -->
			<a
				href={resolve('/study')}
				class="group rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)] transition-all hover:-translate-y-0.5 hover:border-border-strong hover:shadow-[var(--shadow-card-hover)]"
			>
				<div class="flex items-center justify-between">
					<span class="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-bg-yellow-soft text-text-on-yellow">
						<BrainCircuit class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
					</span>
					<span class="rounded-full border border-brand-yellow/60 bg-bg-yellow-tint px-2.5 py-0.5 text-xs font-bold text-text-on-yellow">
						FSRS v5
					</span>
				</div>
				<p class="mt-3 text-xs font-semibold text-text-secondary">Độ bền trí nhớ FSRS</p>
				<div class="mt-0.5 flex items-baseline justify-between">
					<span class="text-lg font-extrabold text-text-primary">{stats.retentionPct}%</span>
					<span class="text-xs font-semibold text-brand-yellow-text">
						Mục tiêu {Math.round(uiPrefs.fsrsRetention * 100)}%
					</span>
				</div>
				<div class="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-bg-subtle">
					<div
						style="width: {Math.min(100, stats.retentionPct)}%"
						class="h-full rounded-full bg-brand-yellow transition-all duration-500"
					></div>
				</div>
			</a>
		</section>
	{/if}

	<!-- 3. Curated Study Pathways (Personalized Simple Cards vs Full Academic Pathways) -->
	<section>
		<div class="flex flex-wrap items-center justify-between gap-2">
			<h2 class="text-base font-extrabold text-text-primary">Tiếp tục lộ trình đang học</h2>
			{#if uiPrefs.isFullMode}
				<a
					href={resolve('/study/knowledge-graph')}
					class="inline-flex items-center gap-1 text-xs font-bold text-brand-yellow-text hover:underline"
				>
					Bản đồ tổng thể
					<ArrowRight class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				</a>
			{:else}
				<button
					type="button"
					onclick={() => uiPrefs.setWorkspaceMode('full')}
					class="inline-flex items-center gap-1 text-xs font-bold text-brand-yellow-text hover:underline"
				>
					<SlidersHorizontal class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					<span>Mở giao diện Đầy đủ</span>
				</button>
			{/if}
		</div>

		{#if !uiPrefs.isFullMode}
			<div class="mt-3 grid grid-cols-1 gap-4 md:grid-cols-3">
				{#each simplePathwayCards as card (card.id)}
					{@const CardIcon = card.icon}
					<a
						href={resolve(card.href)}
						class="flex flex-col justify-between rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)] transition-all hover:-translate-y-0.5 hover:border-brand-yellow"
					>
						<div>
							<span
								class="inline-flex items-center gap-1 rounded-full border border-brand-yellow/60 bg-bg-yellow-soft px-2.5 py-0.5 text-[11px] font-extrabold text-text-on-yellow"
							>
								<CardIcon class="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
								{card.badge}
							</span>
							<h3 class="mt-2.5 text-sm leading-snug font-bold text-text-primary">
								{card.title}
							</h3>
							<p class="mt-1 text-xs leading-relaxed text-text-secondary">
								{card.desc}
							</p>
						</div>

						<div class="mt-4 flex items-center justify-between border-t border-border-default pt-2.5 text-xs font-bold text-brand-yellow-text">
							<span>{card.cta}</span>
							<ArrowRight class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						</div>
					</a>
				{/each}
			</div>
		{:else}
			<div class="mt-3 grid grid-cols-1 gap-4 md:grid-cols-3">
				<!-- Pathway Card 1 -->
				<a
					href={resolve('/study/knowledge-graph')}
					class="flex flex-col justify-between rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)] transition-all hover:-translate-y-0.5 hover:border-brand-yellow"
				>
					<div>
						<span
							class="inline-block rounded-full border border-brand-yellow bg-bg-yellow-soft px-2.5 py-0.5 text-[11px] font-extrabold text-text-on-yellow"
						>
							{targetJlpt} · MA TRẬN NGỮ PHÁP
						</span>
						<h3 class="mt-2.5 font-jp text-sm leading-snug font-bold text-text-primary">
							Phân biệt 4 mẫu điều kiện: 〜たら, 〜ば, 〜と, 〜なら
						</h3>
						<p class="mt-1 text-xs text-text-secondary">
							Soi rõ khi nào được dùng mệnh lệnh &amp; rủ rê ở vế sau trên Ma trận 12 trục.
						</p>
					</div>

					<div class="mt-4 flex items-center justify-between border-t border-border-default pt-2.5 text-xs font-bold text-brand-yellow-text">
						<span>12 trục đối chiếu ngữ pháp</span>
						<ArrowRight class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					</div>
				</a>

				<!-- Pathway Card 2 -->
				<a
					href={resolve('/kanji-studio?kanji=%E9%9D%92,%E6%B8%85,%E6%99%B4,%E7%B2%BE')}
					class="flex flex-col justify-between rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)] transition-all hover:-translate-y-0.5 hover:border-brand-yellow"
				>
					<div>
						<span
							class="inline-block rounded-full border border-border-strong bg-bg-subtle px-2.5 py-0.5 text-[11px] font-extrabold text-text-primary"
						>
							VỞ CHÉP GENKOUYOUSHI
						</span>
						<h3 class="mt-2.5 text-sm leading-snug font-bold text-text-primary">
							Họ Thanh phù [青] THANH → Âm On セイ (青 · 清 · 晴 · 精)
						</h3>
						<p class="mt-1 text-xs text-text-secondary">
							Luyện viết 3 giai đoạn từ tô mờ đến chép mù từ ghép kèm xuất PDF A4.
						</p>
					</div>

					<div class="mt-4 flex items-center justify-between border-t border-border-default pt-2.5 text-xs font-bold text-brand-yellow-text">
						<span>Vào Vở tập chép 10 ô</span>
						<ArrowRight class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					</div>
				</a>

				<!-- Pathway Card 3 -->
				<a
					href={resolve('/reading')}
					class="flex flex-col justify-between rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)] transition-all hover:-translate-y-0.5 hover:border-brand-yellow"
				>
					<div>
						<span
							class="inline-flex items-center gap-1 rounded-full border border-brand-yellow/60 bg-bg-yellow-tint px-2.5 py-0.5 text-[11px] font-extrabold text-text-on-yellow"
						>
							<Newspaper class="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
							ĐỌC BÁO DURO 新聞
						</span>
						<h3 class="mt-2.5 text-sm leading-snug font-bold text-text-primary">
							18 Bài đọc hiểu Easy &amp; Hard News kèm Shadowing
						</h3>
						<p class="mt-1 text-xs text-text-secondary">
							Nghe giọng Nhật 0.75x–1.25x &amp; chạm từ bất kỳ lưu thẳng vào thẻ SRS.
						</p>
					</div>

					<div class="mt-4 flex items-center justify-between border-t border-border-default pt-2.5 text-xs font-bold text-brand-yellow-text">
						<span>Mở phòng đọc báo</span>
						<ArrowRight class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					</div>
				</a>
			</div>
		{/if}
	</section>

	<!-- 4. Daily Mistake-Prevention Tip Block (Compact Collapsible in Simple Mode, Always Expanded in Full Mode) -->
	<section
		class="rounded-2xl border border-brand-yellow/45 bg-bg-yellow-tint/45 shadow-[var(--shadow-card)] {uiPrefs.isFullMode ||
		simpleTipOpen
			? 'p-5'
			: 'p-3.5 sm:px-5'}"
	>
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex min-w-0 flex-1 items-center gap-2.5">
				<span
					class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-yellow text-text-on-yellow"
				>
					<Lightbulb class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				</span>
				<div class="min-w-0">
					<span class="text-[11px] font-extrabold tracking-wide text-text-secondary uppercase">
						Mẹo tránh lỗi sai mỗi ngày · {currentTip.badge}
					</span>
					<h2 class="truncate text-sm font-extrabold text-text-primary">{currentTip.title}</h2>
				</div>
			</div>

			<div class="flex shrink-0 items-center gap-1.5">
				{#if uiPrefs.isFullMode || simpleTipOpen}
					<button
						type="button"
						onclick={prevTip}
						class="rounded-lg border border-border-strong bg-bg-surface p-1.5 text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft"
						aria-label="Mẹo trước"
					>
						<ChevronLeft class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
					</button>
					<button
						type="button"
						onclick={nextTip}
						class="rounded-lg border border-border-strong bg-bg-surface p-1.5 text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft"
						aria-label="Mẹo tiếp theo"
					>
						<ChevronRight class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
					</button>
				{/if}

				{#if !uiPrefs.isFullMode}
					<button
						type="button"
						aria-expanded={simpleTipOpen}
						onclick={() => (simpleTipOpen = !simpleTipOpen)}
						class="inline-flex items-center gap-1 rounded-xl border border-border-strong bg-bg-surface px-3 py-1.5 text-xs font-bold text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft"
					>
						<span>{simpleTipOpen ? 'Thu gọn' : 'Xem mẹo'}</span>
						{#if simpleTipOpen}
							<ChevronUp class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						{:else}
							<ChevronDown class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						{/if}
					</button>
				{/if}
			</div>
		</div>

		{#if uiPrefs.isFullMode || simpleTipOpen}
			<div class="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
				<div class="rounded-xl border border-error-fg/20 bg-error-bg/55 px-3.5 py-2.5">
					<p class="jp-prose-ruby text-sm leading-[2.0] font-semibold text-error-fg">
						<StreamingRubyText text={currentTip.wrongRuby} />
					</p>
				</div>
				<div class="rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3.5 py-2.5">
					<p class="jp-prose-ruby text-sm leading-[2.0] font-semibold text-text-on-yellow">
						<StreamingRubyText text={currentTip.rightRuby} />
					</p>
				</div>
			</div>

			<div class="mt-3 flex flex-wrap items-center justify-between gap-3">
				<p class="flex-1 text-xs leading-relaxed font-medium text-text-primary">
					{currentTip.explanationVi}
				</p>
				<button
					type="button"
					onclick={() =>
						aiDrawer.openExplain({
							mode: 'micro_tutor',
							targetType: 'grammar',
							targetText: currentTip.aiTargetText,
							userJlptLevel: targetJlpt
						})}
					class="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-brand-yellow bg-brand-yellow px-3.5 py-1.5 text-xs font-extrabold text-text-on-yellow hover:bg-brand-yellow-hover"
				>
					<Sparkles class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					Hỏi Duro AI thêm ví dụ
				</button>
			</div>
		{/if}
	</section>

	<!-- 5. Recent Lookups & Saved Items (Empty state + Mobile Cards + Desktop Table) -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
		<div class="flex items-center justify-between">
			<h2 class="text-base font-extrabold text-text-primary">Vừa tra cứu &amp; Ghi nhớ gần đây</h2>
			<a href={resolve('/study/notebooks')} class="text-xs font-bold text-brand-yellow-text hover:underline">
				Mở Sổ tay →
			</a>
		</div>

		{#if stats.recentItems.length === 0}
			<div class="mt-3 rounded-xl border border-dashed border-border-strong bg-bg-canvas p-6 text-center">
				<p class="text-sm font-bold text-text-primary">
					Chưa có lịch sử tra cứu hoặc thẻ ôn gần đây
				</p>
				<p class="mt-1 text-xs text-text-secondary">
					Hãy tra thử một từ vựng, chữ Hán hoặc mẫu ngữ pháp để bắt đầu lưu lịch sử thông minh.
				</p>
				<div class="mt-3 flex flex-wrap justify-center gap-1.5">
					{#each ['勉強', '食べる', '納得', '青', '〜たら'] as q (q)}
						<a
							href={resolve(`/search?q=${encodeURIComponent(q)}`)}
							class="rounded-full border border-border-strong bg-bg-surface px-3 py-1 font-jp text-xs font-bold text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft"
						>
							{q}
						</a>
					{/each}
				</div>
			</div>
		{:else}
			<!-- Desktop Table (>= 768px) -->
			<div class="mt-3 hidden overflow-x-auto md:block">
				<table class="w-full text-left text-sm">
					<thead>
						<tr class="border-b border-border-default text-[11px] font-bold tracking-wide text-text-muted uppercase">
							<th class="pr-4 pb-2.5">Mục từ / Cách đọc</th>
							<th class="pr-4 pb-2.5">Phân loại</th>
							<th class="pr-4 pb-2.5">Âm Hán Việt &amp; Nghĩa</th>
							<th class="pb-2.5 text-right">Thao tác nhanh</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-border-default">
						{#each stats.recentItems.slice(0, 6) as item (`${item.targetType}:${item.targetId}`)}
							{@const recentTab =
								item.targetType === 'kanji'
									? 'kanji'
									: item.targetType === 'grammar'
										? 'grammar'
										: 'vocab'}
							{@const recentKanjiCsv = Array.from(item.headword)
								.filter((c) => /[\u4e00-\u9fff]/.test(c))
								.join(',')}
							<tr class="transition-colors hover:bg-bg-canvas">
								<td class="py-3 pr-4">
									<a
										href={resolve(`/search?q=${encodeURIComponent(item.headword)}&tab=${recentTab}`)}
										class="font-jp font-bold text-text-primary hover:text-brand-yellow-text"
									>
										{item.headword}
									</a>
									{#if item.reading && item.reading !== item.headword}
										<span class="ml-1.5 font-jp text-xs text-text-secondary">({item.reading})</span>
									{/if}
								</td>

								<td class="py-3 pr-4">
									<span
										class="inline-flex items-center rounded-full border border-border-default bg-bg-subtle px-2.5 py-0.5 text-xs font-semibold text-text-primary"
									>
										{item.jlptLevel ? `${item.jlptLevel} · ` : ''}{item.targetType === 'kanji'
											? 'Hán tự'
											: item.targetType === 'grammar'
												? 'Ngữ pháp'
												: 'Từ vựng'}
									</span>
								</td>

								<td class="py-3 pr-4 text-xs text-text-secondary">
									{#if item.sinoVi}
										<strong data-hanviet-badge class="mr-1 text-text-primary uppercase">
											{item.sinoVi} ·
										</strong>
									{/if}
									{item.meaningVi}
								</td>

								<td class="py-3 text-right">
									<div class="inline-flex items-center justify-end gap-1.5">
										{#if recentKanjiCsv}
											<a
												href={resolve(`/kanji-studio?kanji=${encodeURIComponent(recentKanjiCsv)}`)}
												class="inline-flex items-center gap-1 rounded-full border border-border-default bg-bg-subtle px-2.5 py-1 text-xs font-semibold text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft"
												title="Tập chép chữ Hán"
											>
												<PenTool class="h-3 w-3 shrink-0" strokeWidth={1.8} aria-hidden="true" />
												<span>Chép</span>
											</a>
										{/if}
										<button
											type="button"
											onclick={() =>
												aiDrawer.openExplain({
													mode: 'micro_tutor',
													targetType: item.targetType,
													targetId: item.targetId,
													targetText: item.headword,
													userJlptLevel: targetJlpt
												})}
											class="inline-flex items-center gap-1 rounded-full border border-brand-yellow bg-bg-yellow-soft px-2.5 py-1 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow"
										>
											<Sparkles class="h-3 w-3 shrink-0" strokeWidth={1.8} aria-hidden="true" />
											<span>AI</span>
										</button>
									</div>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>

			<!-- Mobile Cards (< 768px) -->
			<div class="mt-3 space-y-2.5 md:hidden">
				{#each stats.recentItems.slice(0, 6) as item (`m:${item.targetType}:${item.targetId}`)}
					{@const recentTab =
						item.targetType === 'kanji'
							? 'kanji'
							: item.targetType === 'grammar'
								? 'grammar'
								: 'vocab'}
					{@const recentKanjiCsv = Array.from(item.headword)
						.filter((c) => /[\u4e00-\u9fff]/.test(c))
						.join(',')}
					<div class="rounded-xl border border-border-default bg-bg-canvas p-3">
						<div class="flex items-start justify-between gap-2">
							<div class="min-w-0">
								<a
									href={resolve(`/search?q=${encodeURIComponent(item.headword)}&tab=${recentTab}`)}
									class="font-jp text-sm font-bold text-text-primary hover:text-brand-yellow-text"
								>
									{item.headword}
								</a>
								{#if item.reading && item.reading !== item.headword}
									<span class="ml-1 font-jp text-xs text-text-secondary">({item.reading})</span>
								{/if}
							</div>
							<span class="shrink-0 rounded-full border border-border-default bg-bg-surface px-2 py-0.5 text-[10px] font-bold text-text-primary">
								{item.jlptLevel ? `${item.jlptLevel} · ` : ''}{item.targetType === 'kanji'
									? 'Hán tự'
									: item.targetType === 'grammar'
										? 'Ngữ pháp'
										: 'Từ vựng'}
							</span>
						</div>

						<p class="mt-1 text-xs text-text-secondary">
							{#if item.sinoVi}
								<strong data-hanviet-badge class="mr-1 text-text-primary uppercase">{item.sinoVi} ·</strong>
							{/if}
							{item.meaningVi}
						</p>

						<div class="mt-2.5 flex items-center justify-end gap-1.5">
							{#if recentKanjiCsv}
								<a
									href={resolve(`/kanji-studio?kanji=${encodeURIComponent(recentKanjiCsv)}`)}
									class="inline-flex items-center gap-1 rounded-full border border-border-default bg-bg-surface px-2.5 py-1 text-xs font-semibold text-text-primary"
								>
									<PenTool class="h-3 w-3 shrink-0" strokeWidth={1.8} aria-hidden="true" />
									<span>Chép</span>
								</a>
							{/if}
							<button
								type="button"
								onclick={() =>
									aiDrawer.openExplain({
										mode: 'micro_tutor',
										targetType: item.targetType,
										targetId: item.targetId,
										targetText: item.headword,
										userJlptLevel: targetJlpt
									})}
								class="inline-flex items-center gap-1 rounded-full border border-brand-yellow bg-bg-yellow-soft px-2.5 py-1 text-xs font-bold text-text-on-yellow"
							>
								<Sparkles class="h-3 w-3 shrink-0" strokeWidth={1.8} aria-hidden="true" />
								<span>Hỏi AI</span>
							</button>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</section>
</div>
