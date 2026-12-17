<script lang="ts">
	import {
		ArrowRight,
		BookOpen,
		BrainCircuit,
		Check,
		CheckCircle2,
		Cloud,
		Crown,
		GraduationCap,
		HelpCircle,
		KeyRound,
		Languages,
		LogIn,
		Mail,
		Newspaper,
		PenTool,
		Play,
		Search,
		ShieldCheck,
		Sparkles,
		Ticket
	} from '@lucide/svelte';
	import { resolve } from '$app/paths';
	import PlanBadge from '$components/billing/PlanBadge.svelte';
	import { authStore } from '$runes/auth-sync.svelte';
	import { entitlements } from '$runes/entitlements.svelte';

	type CurrencyMode = 'VND' | 'USD';
	type ProCycle = 'monthly' | 'semiannual' | 'yearly';

	let currency = $state<CurrencyMode>('VND');
	let proCycle = $state<ProCycle>('yearly');

	let redeemCodeInput = $state('');
	let redeeming = $state(false);
	let redeemErrorVi = $state<string | null>(null);
	let redeemSuccessVi = $state<string | null>(null);

	$effect(() => {
		void entitlements.fetchPlans().catch(() => {});
	});

	const pricing = $derived(
		entitlements.plansConfig?.pricing ?? {
			currency: 'VND',
			proMonthlyVnd: 79000,
			proYearlyVnd: 590000,
			ultraLifetimeVnd: 1490000,
			supportEmail: 'support@duro.app',
			upgradeNoteVi: ''
		}
	);

	const limits = $derived(entitlements.plansConfig?.plans);

	const proSixMonthVnd = $derived(Math.round((pricing.proMonthlyVnd * 6 * 0.74) / 1000) * 1000);

	function formatPrice(vndAmount: number): string {
		if (currency === 'USD') {
			const usd = Math.max(0.99, Math.round((vndAmount / 25000) * 10) / 10);
			return `$${usd.toFixed(usd % 1 === 0 ? 0 : 2)}`;
		}
		return `${Math.max(0, Math.round(vndAmount)).toLocaleString('vi-VN')}₫`;
	}

	const activeProPriceLabel = $derived.by(() => {
		if (proCycle === 'monthly') {
			return {
				main: formatPrice(pricing.proMonthlyVnd),
				unit: '/tháng',
				sub: 'Linh hoạt theo tháng, hủy bất kỳ lúc nào'
			};
		}
		if (proCycle === 'semiannual') {
			return {
				main: formatPrice(proSixMonthVnd),
				unit: '/6 tháng',
				sub: `Chỉ ~${formatPrice(Math.round(proSixMonthVnd / 6))}/tháng · Tiết kiệm ~26%`
			};
		}
		return {
			main: formatPrice(pricing.proYearlyVnd),
			unit: '/năm',
			sub: `Chỉ ~${formatPrice(Math.round(pricing.proYearlyVnd / 12))}/tháng · Tiết kiệm 38%`
		};
	});

	const proratedUltraCredit = $derived.by(() => {
		if (entitlements.effectiveTier !== 'pro') return null;
		const expIso = entitlements.data.planExpiresAt;
		if (!expIso) return null;
		const remainingDays = Math.max(0, Math.ceil((Date.parse(expIso) - Date.now()) / 86_400_000));
		if (remainingDays <= 0) return null;
		const estCreditVnd = Math.min(
			pricing.proYearlyVnd,
			Math.round(((pricing.proYearlyVnd / 365) * remainingDays) / 1000) * 1000
		);
		return {
			remainingDays,
			estCreditLabel: formatPrice(estCreditVnd)
		};
	});

	interface MatrixSection {
		id: string;
		titleVi: string;
		rows: Array<{ labelVi: string; free: string; pro: string; ultra: string }>;
	}

	const FEATURE_MATRIX = $derived.by((): MatrixSection[] => {
		const freeSrs = limits?.free.maxSrsCards ?? 200;
		const freeNb = limits?.free.maxNotebooks ?? 3;
		const freeChars = limits?.free.maxTranslateChars ?? 500;
		const freeAiDay = limits?.free.aiCreditsDaily ?? 8;
		const proAiDay = limits?.pro.aiCreditsDaily ?? 120;
		const proAiMonth = limits?.pro.aiCreditsMonthly ?? 2500;
		const ultraAiMonth = limits?.ultra.aiCreditsMonthly ?? 2500;
		const freePdf = limits?.free.kanjiPdfPagesDaily ?? 2;

		return [
			{
				id: 'dict',
				titleVi: '1. Từ điển 5 Tab & Tra cứu đa phương thức',
				rows: [
					{
						labelVi: 'Tra cứu 5 Tab (Từ vựng, Kanji, Ngữ pháp, Câu mẫu, Nhật–Nhật)',
						free: 'Không giới hạn',
						pro: 'Không giới hạn',
						ultra: 'Không giới hạn'
					},
					{
						labelVi: 'Vẽ tay Kanji 1-vs-N, 214 Bộ thủ, Romaji & Bóc ngược 15 thể',
						free: 'Đầy đủ',
						pro: 'Đầy đủ',
						ultra: 'Đầy đủ'
					}
				]
			},
			{
				id: 'fsrs',
				titleVi: '2. Hệ thống Chống quên FSRS v5 & Sổ tay',
				rows: [
					{
						labelVi: 'Số thẻ FSRS v5 & Sổ tay từ vựng cá nhân',
						free: `${freeSrs > 0 ? `${freeSrs} thẻ` : 'Không giới hạn'} · ${freeNb > 0 ? `${freeNb} sổ tay` : 'Không giới hạn'}`,
						pro: 'Không giới hạn',
						ultra: 'Không giới hạn'
					},
					{
						labelVi: 'Tùy chỉnh ngưỡng nhớ FSRS (85%/90%/93%), Vacation Freeze & Leech Clinic',
						free: 'Cơ bản (90%)',
						pro: 'Đầy đủ không giới hạn',
						ultra: 'Đầy đủ không giới hạn'
					},
					{
						labelVi: 'Bản đồ Tri thức 12 trục Ngữ pháp & Họ Thanh phù',
						free: 'Xem thử nhóm lõi',
						pro: 'Toàn bộ 12 trục',
						ultra: 'Toàn bộ 12 trục'
					}
				]
			},
			{
				id: 'kanji',
				titleVi: '3. Vở tập chép Kanji Genkouyoushi & PDF A4',
				rows: [
					{
						labelVi: 'Vở tập chép 10 ô chấm nét 5 cổng Fréchet (440 KanjiVG)',
						free: 'Cấp N5–N4',
						pro: 'Đầy đủ N5–N1',
						ultra: 'Đầy đủ N5–N1'
					},
					{
						labelVi: 'Xuất phiếu luyện viết PDF Vector A4 không watermark',
						free: `${freePdf > 0 ? `${freePdf} trang/ngày` : 'Không giới hạn'}`,
						pro: 'Không giới hạn (sạch)',
						ultra: 'Không giới hạn (sạch)'
					}
				]
			},
			{
				id: 'reading',
				titleVi: '4. Đọc báo DURO 新聞 & Luyện Shadowing',
				rows: [
					{
						labelVi: 'Kho 18 bài báo Easy & Hard News kèm Furigana chạm tra từ',
						free: 'Bài đọc mở miễn phí',
						pro: 'Toàn bộ 18 bài + cập nhật',
						ultra: 'Toàn bộ 18 bài + cập nhật'
					},
					{
						labelVi: 'Tốc độ đọc Shadowing đa tốc độ (0.75x – 1.25x)',
						free: 'Chuẩn 1.0x',
						pro: '0.75x – 1.25x',
						ultra: '0.75x – 1.25x'
					}
				]
			},
			{
				id: 'jlpt',
				titleVi: '5. Phòng thi thử JLPT N5–N1 & JFT-Basic A2 CBT',
				rows: [
					{
						labelVi: 'Kho 14 đề CBT chuẩn cấu trúc kèm Đồng hồ, Điểm liệt & Ghost Review',
						free: '1 đề mẫu mỗi cấp',
						pro: 'Trọn bộ 14 đề + đề mới',
						ultra: 'Trọn bộ 14 đề + đề mới'
					}
				]
			},
			{
				id: 'translate',
				titleVi: '6. Dịch & Phân tích Hình thái học Kagome v2',
				rows: [
					{
						labelVi: 'Độ dài đoạn văn phân tích & tách từ mỗi lần',
						free: `Tối đa ${freeChars.toLocaleString('vi-VN')} ký tự`,
						pro: 'Tối đa 5.000 ký tự',
						ultra: 'Tối đa 5.000 ký tự'
					}
				]
			},
			{
				id: 'ai',
				titleVi: '7. Gia sư Duro AI Sensei & Chìa khóa BYOK',
				rows: [
					{
						labelVi: 'Hạn mức AI Credits (Giải thích, Dịch sâu, Văn phong 3 lớp, Hội thoại)',
						free: `${freeAiDay} Credits/ngày`,
						pro: `${proAiDay}/ngày · ${proAiMonth.toLocaleString('vi-VN')}/tháng`,
						ultra: `${ultraAiMonth.toLocaleString('vi-VN')}/tháng Fair-Use`
					},
					{
						labelVi: 'Gắn khóa Gemini / Vertex API cá nhân (BYOK — dùng không giới hạn)',
						free: 'Không hỗ trợ',
						pro: 'Không hỗ trợ',
						ultra: 'Độc quyền Ultra ∞'
					}
				]
			},
			{
				id: 'sync',
				titleVi: '8. Đồng bộ Đám mây & Quyền lợi Dữ liệu',
				rows: [
					{
						labelVi: 'Đồng bộ 2 chiều Cloud Sync đa thiết bị & Nhập/Xuất CSV BYOD',
						free: 'Cơ bản (100 dòng CSV)',
						pro: 'Không giới hạn',
						ultra: 'Không giới hạn trọn đời'
					}
				]
			}
		];
	});

	const FAQ_ITEMS = [
		{
			q: 'Chính sách 2.500 AI Credits/tháng Fair-Use hoạt động ra sao?',
			a: 'Mỗi lượt hỏi Duro AI Sensei (giải thích từ, mổ xẻ câu, đối thoại roleplay) tiêu tốn 1 AI Credit. Hạn mức 2.500 Credits/tháng đủ dùng thoải mái cho học viên ôn thi JLPT cường độ cao (~80 lượt AI mới mỗi ngày) đồng thời ngăn chặn lạm dụng tự động.'
		},
		{
			q: 'Tại sao kết quả trùng lặp (Cache Hit) chỉ tốn 0 Credit?',
			a: 'Khi bạn tra giải thích cho một từ vựng, chữ Hán hoặc mẫu ngữ pháp đã có sẵn trong bộ nhớ đệm ngữ nghĩa của Duro, hệ thống trả về tức thì trong vài mili-giây và KHÔNG trừ AI Credit của bạn.'
		},
		{
			q: 'Chìa khóa BYOK (Bring Your Own Key) của gói Ultra Vĩnh viễn là gì?',
			a: 'Thành viên Ultra có thể nhập khóa Google Gemini API (AIza...) hoặc Vertex AI Express (AQ...) cá nhân trong Cài đặt. Khi bật BYOK, toàn bộ yêu cầu AI đi trực tiếp qua khóa của bạn với hạn mức gần như vô hạn. Khóa mặc định chỉ lưu trong sessionStorage để bảo vệ an toàn trước XSS.'
		},
		{
			q: 'Nếu gói Pro hết hạn, dữ liệu thẻ FSRS và Sổ tay của tôi có bị xóa không?',
			a: 'Tuyệt đối KHÔNG. Toàn bộ thẻ FSRS v5, Sổ tay, lịch sử tập chép Kanji và bài thi JLPT của bạn vẫn được giữ nguyên vẹn và ôn tập tiếp tục mà không mất bất kỳ dữ liệu nào.'
		}
	];

	async function handleRedeemSubmit(e: SubmitEvent) {
		e.preventDefault();
		const code = redeemCodeInput.trim();
		if (!code || redeeming) return;
		redeeming = true;
		redeemErrorVi = null;
		redeemSuccessVi = null;
		try {
			const res = await entitlements.redeemCode(code);
			redeemSuccessVi = res.messageVi || 'Đã kích hoạt gói nâng cấp thành công!';
			redeemCodeInput = '';
		} catch (err) {
			redeemErrorVi =
				err instanceof Error ? err.message : 'Mã kích hoạt không hợp lệ hoặc đã hết lượt sử dụng.';
		} finally {
			redeeming = false;
		}
	}
</script>

<svelte:head>
	<title>
		{entitlements.billingEnabled
			? 'Bảng Giá Gói Free, Pro & Ultra Vĩnh Viễn | Duro'
			: 'Toàn Quyền Miễn Phí 100% | Duro'}
	</title>
</svelte:head>

<div class="space-y-6">
	{#if !entitlements.billingEnabled}
		<!-- Cheerful All-Access Screen when Billing Mode is OFF (Zero paywall/buy clutter!) -->
		<section
			data-testid="pricing-free-all-access"
			style="background: linear-gradient(135deg, #FEF3C7 0%, #FDE68A 62%, #FACC15 100%);"
			class="relative overflow-hidden rounded-3xl border border-brand-yellow p-6 text-text-on-yellow shadow-[var(--shadow-card)] sm:p-8"
		>
			<div class="relative z-10 max-w-2xl">
				<span
					class="inline-flex items-center gap-1.5 rounded-full border border-text-primary/15 bg-bg-surface/85 px-3 py-1 text-xs font-extrabold text-text-on-yellow"
				>
					<Sparkles class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
					<span>CHẾ ĐỘ MỞ TOÀN QUYỀN MIỄN PHÍ</span>
				</span>

				<h1 class="mt-3 text-2xl font-extrabold tracking-tight text-text-on-yellow sm:text-3xl">
					Duro hiện đang mở miễn phí 100% toàn bộ tính năng Pro &amp; Ultra!
				</h1>

				<p class="mt-2.5 text-sm leading-relaxed font-medium text-text-on-yellow/90">
					Mọi công cụ học tiếng Nhật từ từ điển 5 Tab siêu tốc, thuật toán chống quên FSRS v5, Vở tập chép 440 chữ Kanji kèm xuất PDF A4, 18 bài báo DURO 新聞, 14 đề thi thử JLPT/JFT CBT và Gia sư Duro AI đều đang mở không giới hạn cho tất cả người học.
				</p>

				{#if entitlements.storedTier === 'pro' || entitlements.storedTier === 'ultra'}
					<div
						class="mt-4 inline-flex flex-wrap items-center gap-2 rounded-2xl border border-text-primary/15 bg-bg-surface/90 px-3.5 py-2 text-xs font-bold text-text-primary"
					>
						<ShieldCheck class="h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						<span>Gói thành viên đã kích hoạt của bạn:</span>
						<PlanBadge tier={entitlements.storedTier} planStatus={entitlements.data.storedPlanStatus} />
						<span class="font-medium text-text-secondary">— luôn được bảo toàn nguyên vẹn trong hệ thống.</span>
					</div>
				{/if}

				<div class="mt-6 flex flex-wrap items-center gap-3">
					<a
						href={resolve('/study')}
						class="inline-flex min-h-[46px] items-center gap-2 rounded-full bg-text-primary px-6 py-2.5 text-sm font-extrabold text-bg-canvas shadow-sm transition-transform hover:-translate-y-0.5"
					>
						<Play class="h-4 w-4 fill-current" strokeWidth={1.8} aria-hidden="true" />
						<span>Bắt đầu học ngay</span>
					</a>

					<a
						href={resolve('/search')}
						class="inline-flex min-h-[46px] items-center gap-2 rounded-full border border-text-primary/20 bg-bg-surface/90 px-5 py-2.5 text-sm font-extrabold text-text-on-yellow transition-colors hover:bg-bg-surface"
					>
						<Search class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						<span>Khám phá từ điển 5 Tab</span>
					</a>
				</div>
			</div>
		</section>

		<section class="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
			{#each [
				{
					id: 'fsrs',
					icon: BrainCircuit,
					title: 'Ôn tập FSRS v5 không giới hạn',
					desc: 'Lưu không giới hạn thẻ, sổ tay, Vacation Freeze & Phòng đặc trị Leech.'
				},
				{
					id: 'kanji',
					icon: PenTool,
					title: 'Vở tập chép 440 chữ KanjiVG',
					desc: 'Chấm nét 5 cổng Fréchet N5–N1 và xuất PDF A4 Genkouyoushi sạch.'
				},
				{
					id: 'jlpt',
					icon: GraduationCap,
					title: '14 Đề JLPT/JFT & 18 Báo',
					desc: 'Phòng thi CBT chấm điểm liệt tự động & báo đọc hiểu Shadowing.'
				},
				{
					id: 'ai',
					icon: Sparkles,
					title: 'Gia sư Duro AI Sensei',
					desc: 'Giải thích ngữ cảnh, dịch sâu 5.000 ký tự & chấm văn phong 3 lớp.'
				}
			] as perk (perk.id)}
				{@const Icon = perk.icon}
				<div class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]">
					<span class="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-bg-yellow-soft text-text-on-yellow">
						<Icon class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
					</span>
					<h2 class="mt-3 text-sm font-extrabold text-text-primary">{perk.title}</h2>
					<p class="mt-1 text-xs leading-relaxed text-text-secondary">{perk.desc}</p>
				</div>
			{/each}
		</section>
	{:else}
		<!-- Active Billing Pricing Page (Free / Pro / Ultra Vĩnh viễn) -->
		<section
			data-testid="pricing-active-plans"
			class="rounded-3xl border border-border-default bg-bg-surface p-6 shadow-[var(--shadow-card)] sm:p-8"
		>
			<div class="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
				<div class="max-w-2xl">
					<span
						class="inline-flex items-center gap-1.5 rounded-full border border-brand-yellow bg-bg-yellow-soft px-3 py-1 text-xs font-extrabold text-text-on-yellow"
					>
						<Crown class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
						<span>GÓI HỌC TẬP MINH BẠCH · KHÔNG QUẢNG CÁO</span>
					</span>
					<h1 class="mt-3 text-2xl font-extrabold tracking-tight text-text-primary sm:text-3xl">
						Chọn gói phù hợp cho hành trình chinh phục JLPT
					</h1>
					<p class="mt-1.5 text-sm leading-relaxed text-text-secondary">
						Tra từ điển 5 Tab luôn miễn phí. Nâng cấp lên Pro hoặc Ultra Vĩnh viễn để mở khóa toàn bộ FSRS v5, 440 KanjiVG, 14 đề JLPT và Gia sư AI.
					</p>
				</div>

				<!-- Currency & Pro Cycle Toggles -->
				<div class="flex flex-wrap items-center gap-2.5">
					<div
						role="group"
						aria-label="Chọn đơn vị tiền tệ"
						class="inline-flex rounded-xl border border-border-strong bg-bg-canvas p-1"
					>
						{#each ['VND', 'USD'] as cur (cur)}
							<button
								type="button"
								onclick={() => (currency = cur as CurrencyMode)}
								aria-pressed={currency === cur}
								class="rounded-lg px-3 py-1.5 text-xs font-extrabold transition-colors {currency ===
								cur
									? 'bg-brand-yellow text-text-on-yellow'
									: 'text-text-secondary hover:text-text-primary'}"
							>
								{cur === 'VND' ? 'VND (₫)' : 'USD ($)'}
							</button>
						{/each}
					</div>

					<div
						role="group"
						aria-label="Chọn chu kỳ gói Pro"
						class="inline-flex rounded-xl border border-border-strong bg-bg-canvas p-1"
					>
						{#each [
							{ id: 'monthly', label: 'Tháng' },
							{ id: 'semiannual', label: '6 Tháng' },
							{ id: 'yearly', label: 'Năm -38%' }
						] as cycle (cycle.id)}
							<button
								type="button"
								onclick={() => (proCycle = cycle.id as ProCycle)}
								aria-pressed={proCycle === cycle.id}
								class="rounded-lg px-3 py-1.5 text-xs font-extrabold transition-colors {proCycle ===
								cycle.id
									? 'bg-brand-yellow text-text-on-yellow'
									: 'text-text-secondary hover:text-text-primary'}"
							>
								{cycle.label}
							</button>
						{/each}
					</div>
				</div>
			</div>

			{#if proratedUltraCredit}
				<div
					class="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-brand-yellow bg-bg-yellow-tint/70 px-4 py-3 text-xs text-text-on-yellow"
				>
					<p class="font-medium">
						<strong class="font-extrabold">Ưu đãi nâng cấp Pro → Ultra Vĩnh viễn:</strong> Bạn còn
						<strong>{proratedUltraCredit.remainingDays} ngày</strong> gói Pro — được khấu trừ tương ứng khoảng
						<strong>{proratedUltraCredit.estCreditLabel}</strong> khi nâng cấp lên Ultra trọn đời.
					</p>
					<PlanBadge tier="pro" size="md" />
				</div>
			{/if}

			<!-- 3-Column Pricing Cards -->
			<div class="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
				<!-- Tier 1: Free -->
				<article
					class="flex flex-col justify-between rounded-2xl border border-border-default bg-bg-canvas p-5"
				>
					<div>
						<div class="flex items-center justify-between gap-2">
							<h2 class="text-base font-extrabold text-text-primary">Duro Free</h2>
							<PlanBadge tier="free" />
						</div>
						<p class="mt-1 text-xs text-text-secondary">
							Khởi đầu vững chắc với từ điển đa tab &amp; ôn tập FSRS cơ bản.
						</p>

						<div class="mt-4">
							<p class="text-3xl font-extrabold text-text-primary">
								{currency === 'USD' ? '$0' : '0₫'}
							</p>
							<p class="mt-0.5 text-xs text-text-muted">Miễn phí trọn đời · Không cần thẻ</p>
						</div>

						<ul class="mt-5 space-y-2 text-xs text-text-primary">
							<li class="flex items-start gap-2">
								<Check class="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={2} aria-hidden="true" />
								<span>Tra cứu 5 Tab không giới hạn, Vẽ tay &amp; 214 Bộ thủ</span>
							</li>
							<li class="flex items-start gap-2">
								<Check class="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={2} aria-hidden="true" />
								<span>Tối đa {(limits?.free.maxSrsCards ?? 200).toLocaleString('vi-VN')} thẻ FSRS &amp; {limits?.free.maxNotebooks ?? 3} sổ tay</span>
							</li>
							<li class="flex items-start gap-2">
								<Check class="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={2} aria-hidden="true" />
								<span>{limits?.free.aiCreditsDaily ?? 8} AI Credits/ngày (Cache Hit = 0 Credit)</span>
							</li>
							<li class="flex items-start gap-2">
								<Check class="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={2} aria-hidden="true" />
								<span>Dịch &amp; tách từ Kagome v2 tối đa {(limits?.free.maxTranslateChars ?? 500).toLocaleString('vi-VN')} ký tự</span>
							</li>
						</ul>
					</div>

					<a
						href={resolve('/study')}
						class="mt-6 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-border-strong bg-bg-surface px-4 text-xs font-extrabold text-text-primary transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft hover:text-text-on-yellow"
					>
						{entitlements.effectiveTier === 'free' || entitlements.effectiveTier === 'guest'
							? 'Gói hiện tại — Tiếp tục học'
							: 'Trải nghiệm bản Free'}
					</a>
				</article>

				<!-- Tier 2: Pro -->
				<article
					class="flex flex-col justify-between rounded-2xl border-2 border-brand-yellow bg-bg-surface p-5 shadow-[var(--shadow-card-hover)]"
				>
					<div>
						<div class="flex items-center justify-between gap-2">
							<h2 class="text-base font-extrabold text-text-primary">Duro Pro</h2>
							<span class="rounded-full bg-brand-yellow px-2.5 py-0.5 text-[11px] font-extrabold text-text-on-yellow">
								Phổ biến nhất
							</span>
						</div>
						<p class="mt-1 text-xs text-text-secondary">
							Mở khóa toàn bộ FSRS v5, 14 đề JLPT, 18 báo đọc hiểu &amp; AI Sensei công suất cao.
						</p>

						<div class="mt-4">
							<p class="text-3xl font-extrabold text-text-primary">
								{activeProPriceLabel.main}<span class="text-sm font-bold text-text-secondary"
									>{activeProPriceLabel.unit}</span
								>
							</p>
							<p class="mt-0.5 text-xs font-semibold text-brand-yellow-text">
								{activeProPriceLabel.sub}
							</p>
						</div>

						<ul class="mt-5 space-y-2 text-xs text-text-primary">
							<li class="flex items-start gap-2">
								<Check class="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={2} aria-hidden="true" />
								<span>Không giới hạn thẻ FSRS, Sổ tay, Vacation Freeze &amp; Leech Clinic</span>
							</li>
							<li class="flex items-start gap-2">
								<Check class="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={2} aria-hidden="true" />
								<span>Đầy đủ 440 KanjiVG N5–N1 &amp; Xuất PDF A4 sạch không giới hạn</span>
							</li>
							<li class="flex items-start gap-2">
								<Check class="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={2} aria-hidden="true" />
								<span>Trọn bộ 14 đề JLPT/JFT CBT &amp; 18 báo Shadowing 0.75x–1.25x</span>
							</li>
							<li class="flex items-start gap-2">
								<Check class="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={2} aria-hidden="true" />
								<span>Dịch 5.000 ký tự · {(limits?.pro.aiCreditsDaily ?? 120)} AI Credits/ngày · {(limits?.pro.aiCreditsMonthly ?? 2500).toLocaleString('vi-VN')}/tháng</span>
							</li>
						</ul>
					</div>

					<a
						href="#redeem-code-section"
						class="mt-6 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-brand-yellow px-4 text-xs font-extrabold text-text-on-yellow shadow-2xs transition-colors hover:bg-brand-yellow-hover active:bg-brand-yellow-active"
					>
						<span>
							{entitlements.effectiveTier === 'pro'
								? 'Đang sử dụng gói Pro — Gia hạn bằng mã'
								: 'Kích hoạt Duro Pro ngay'}
						</span>
						<ArrowRight class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
					</a>
				</article>

				<!-- Tier 3: Ultra Vĩnh viễn -->
				<article
					class="flex flex-col justify-between rounded-2xl border-2 border-brand-yellow bg-bg-yellow-soft/75 p-5 text-text-on-yellow shadow-[var(--shadow-card-hover)]"
				>
					<div>
						<div class="flex items-center justify-between gap-2">
							<h2 class="text-base font-extrabold text-text-on-yellow">Duro Ultra Vĩnh viễn</h2>
							<PlanBadge tier="ultra" />
						</div>
						<p class="mt-1 text-xs font-medium text-text-on-yellow/90">
							Trả 1 lần sở hữu trọn đời — kèm đặc quyền gắn khóa Gemini / Vertex BYOK không giới hạn.
						</p>

						<div class="mt-4">
							<p class="text-3xl font-extrabold text-text-on-yellow">
								{formatPrice(pricing.ultraLifetimeVnd)}
							</p>
							<p class="mt-0.5 text-xs font-bold text-text-on-yellow/85">
								Thanh toán 1 lần duy nhất · Không gia hạn định kỳ
							</p>
						</div>

						<ul class="mt-5 space-y-2 text-xs font-medium text-text-on-yellow">
							<li class="flex items-start gap-2">
								<Check class="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-on-yellow" strokeWidth={2.2} aria-hidden="true" />
								<span>Toàn bộ quyền lợi Duro Pro mở khóa vĩnh viễn</span>
							</li>
							<li class="flex items-start gap-2">
								<Check class="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-on-yellow" strokeWidth={2.2} aria-hidden="true" />
								<span>Hạn mức Fair-Use {(limits?.ultra.aiCreditsMonthly ?? 2500).toLocaleString('vi-VN')} AI Credits/tháng</span>
							</li>
							<li class="flex items-start gap-2">
								<KeyRound class="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-on-yellow" strokeWidth={2} aria-hidden="true" />
								<span><strong>BYOK Gemini / Vertex API Key</strong> dùng AI không giới hạn</span>
							</li>
							<li class="flex items-start gap-2">
								<Check class="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-on-yellow" strokeWidth={2.2} aria-hidden="true" />
								<span>Huy hiệu Ultra ∞ &amp; cập nhật toàn bộ kho đề, báo đọc mới về sau</span>
							</li>
						</ul>
					</div>

					<a
						href="#redeem-code-section"
						class="mt-6 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-text-primary px-4 text-xs font-extrabold text-bg-canvas shadow-xs transition-opacity hover:opacity-95"
					>
						<Crown class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
						<span>
							{entitlements.effectiveTier === 'ultra'
								? 'Bạn đã sở hữu Ultra Vĩnh viễn ∞'
								: 'Nâng cấp Ultra Vĩnh viễn ∞'}
						</span>
					</a>
				</article>
			</div>
		</section>

		<!-- Redeem Code Card -->
		<section
			id="redeem-code-section"
			data-testid="pricing-redeem-section"
			class="rounded-2xl border border-brand-yellow/60 bg-bg-surface p-5 shadow-[var(--shadow-card)] sm:p-6"
		>
			<div class="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
				<div class="max-w-xl">
					<div class="flex items-center gap-2">
						<span class="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-bg-yellow-soft text-text-on-yellow">
							<Ticket class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						</span>
						<div>
							<h2 class="text-sm font-extrabold text-text-primary">
								Kích hoạt Mã nâng cấp (Redeem Code)
							</h2>
							<p class="text-xs text-text-secondary">
								Nhập mã Pro hoặc Ultra Vĩnh viễn từ đội ngũ Duro để mở khóa tức thì trong 1 giây.
							</p>
						</div>
					</div>
				</div>

				{#if authStore.status !== 'authenticated'}
					<a
						href={resolve('/auth/login?returnTo=%2Fpricing')}
						class="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-brand-yellow px-4 py-2 text-xs font-extrabold text-text-on-yellow hover:bg-brand-yellow-hover"
					>
						<LogIn class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						<span>Đăng nhập để nhập mã</span>
					</a>
				{:else}
					<form onsubmit={handleRedeemSubmit} class="flex w-full max-w-md flex-col gap-2 sm:flex-row">
						<input
							type="text"
							data-testid="pricing-redeem-input"
							bind:value={redeemCodeInput}
							placeholder="DURO-PRO-XXXXXX"
							aria-label="Nhập mã kích hoạt gói Pro hoặc Ultra"
							class="min-h-[44px] flex-1 rounded-xl border border-border-strong bg-bg-canvas px-3.5 font-mono text-xs font-bold uppercase text-text-primary placeholder:font-sans placeholder:font-normal placeholder:normal-case placeholder:text-text-muted focus:border-brand-yellow focus:outline-none"
						/>
						<button
							type="submit"
							data-testid="pricing-redeem-submit"
							disabled={redeeming || !redeemCodeInput.trim()}
							class="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl bg-brand-yellow px-5 text-xs font-extrabold text-text-on-yellow transition-colors hover:bg-brand-yellow-hover disabled:cursor-not-allowed disabled:opacity-50"
						>
							{redeeming ? 'Đang kích hoạt...' : 'Kích hoạt ngay'}
						</button>
					</form>
				{/if}
			</div>

			{#if redeemErrorVi}
				<p role="alert" class="mt-3 rounded-xl border border-error-fg/30 bg-error-bg px-3.5 py-2 text-xs font-semibold text-error-fg">
					{redeemErrorVi}
				</p>
			{/if}

			{#if redeemSuccessVi}
				<p
					role="status"
					class="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3.5 py-2 text-xs font-bold text-text-on-yellow"
				>
					<CheckCircle2 class="h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					<span>{redeemSuccessVi}</span>
				</p>
			{/if}

			{#if pricing.supportEmail}
				<p class="mt-3 flex items-center gap-1.5 text-[11px] text-text-muted">
					<Mail class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
					<span>
						Cần hỗ trợ xuất hóa đơn hoặc nâng cấp nhóm/trung tâm tiếng Nhật? Liên hệ:
						<strong class="text-text-primary">{pricing.supportEmail}</strong>
					</span>
				</p>
			{/if}
		</section>

		<!-- Full 8-Section Feature Matrix -->
		<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)] sm:p-6">
			<h2 class="text-base font-extrabold text-text-primary">
				So sánh chi tiết 8 nhóm tính năng Free · Pro · Ultra Vĩnh viễn
			</h2>

			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<div
				role="region"
				aria-label="Bảng so sánh chi tiết 8 nhóm tính năng"
				tabindex="0"
				class="mt-4 overflow-x-auto rounded-xl border border-border-default"
			>
				<table class="w-full min-w-[640px] border-collapse text-left text-xs">
					<thead>
						<tr class="border-b border-border-default bg-bg-subtle text-[11px] font-extrabold text-text-secondary uppercase">
							<th scope="col" class="px-4 py-3">Tính năng học tập</th>
							<th scope="col" class="w-36 px-3 py-3 text-center">Free</th>
							<th scope="col" class="w-40 bg-bg-yellow-tint/55 px-3 py-3 text-center text-text-on-yellow">Pro</th>
							<th scope="col" class="w-44 bg-bg-yellow-soft px-3 py-3 text-center text-text-on-yellow">Ultra Vĩnh viễn ∞</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-border-default">
						{#each FEATURE_MATRIX as section (section.id)}
							<tr class="bg-bg-canvas">
								<th
									colspan="4"
									scope="colgroup"
									class="px-4 py-2.5 text-xs font-extrabold text-text-primary"
								>
									<span class="inline-flex items-center gap-1.5">
										{#if section.id === 'dict'}
											<BookOpen class="h-3.5 w-3.5 text-brand-yellow-text" aria-hidden="true" />
										{:else if section.id === 'fsrs'}
											<BrainCircuit class="h-3.5 w-3.5 text-brand-yellow-text" aria-hidden="true" />
										{:else if section.id === 'kanji'}
											<PenTool class="h-3.5 w-3.5 text-brand-yellow-text" aria-hidden="true" />
										{:else if section.id === 'reading'}
											<Newspaper class="h-3.5 w-3.5 text-brand-yellow-text" aria-hidden="true" />
										{:else if section.id === 'jlpt'}
											<GraduationCap class="h-3.5 w-3.5 text-brand-yellow-text" aria-hidden="true" />
										{:else if section.id === 'translate'}
											<Languages class="h-3.5 w-3.5 text-brand-yellow-text" aria-hidden="true" />
										{:else if section.id === 'ai'}
											<Sparkles class="h-3.5 w-3.5 text-brand-yellow-text" aria-hidden="true" />
										{:else}
											<Cloud class="h-3.5 w-3.5 text-brand-yellow-text" aria-hidden="true" />
										{/if}
										<span>{section.titleVi}</span>
									</span>
								</th>
							</tr>
							{#each section.rows as row (row.labelVi)}
								<tr class="hover:bg-bg-canvas/70">
									<td class="px-4 py-2.5 font-medium text-text-primary">{row.labelVi}</td>
									<td class="px-3 py-2.5 text-center text-text-secondary">{row.free}</td>
									<td class="bg-bg-yellow-tint/30 px-3 py-2.5 text-center font-semibold text-text-on-yellow">{row.pro}</td>
									<td class="bg-bg-yellow-soft/45 px-3 py-2.5 text-center font-extrabold text-text-on-yellow">{row.ultra}</td>
								</tr>
							{/each}
						{/each}
					</tbody>
				</table>
			</div>
		</section>

		<!-- Transparent FAQ Section -->
		<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)] sm:p-6">
			<div class="flex items-center gap-2">
				<HelpCircle class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				<h2 class="text-base font-extrabold text-text-primary">
					Câu hỏi thường gặp về AI Credits, Cache &amp; BYOK
				</h2>
			</div>

			<div class="mt-4 grid grid-cols-1 gap-3.5 md:grid-cols-2">
				{#each FAQ_ITEMS as item (item.q)}
					<article class="rounded-2xl border border-border-default bg-bg-canvas p-4">
						<h3 class="text-xs font-extrabold text-text-primary">{item.q}</h3>
						<p class="mt-1.5 text-xs leading-relaxed text-text-secondary">{item.a}</p>
					</article>
				{/each}
			</div>
		</section>
	{/if}
</div>
