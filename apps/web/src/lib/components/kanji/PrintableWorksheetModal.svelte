<script lang="ts">
	import { browser } from '$app/environment';
	import { Check, Crown, FileText, Printer, X } from '@lucide/svelte';
	import type { KanjiPracticeProfile } from '$lib/kanji/kanjivg-client';
	import { entitlements } from '$runes/entitlements.svelte';
	import type { GenkouyoushiGridStyle } from './GenkouyoushiCopybook.svelte';

	export type WorksheetTemplateMode = 'standard_8' | 'deep_5' | 'dictation_test';

	interface Props {
		open: boolean;
		profiles: ReadonlyArray<KanjiPracticeProfile>;
		defaultTitle?: string;
		onClose: () => void;
	}

	let {
		open = $bindable(false),
		profiles,
		defaultTitle = 'Vở Tập Chép Hán Tự Duro (JLPT)',
		onClose
	}: Props = $props();

	let worksheetTitle = $state('Vở Tập Chép Hán Tự Duro');
	let templateMode = $state<WorksheetTemplateMode>('standard_8');
	let gridStyle = $state<GenkouyoushiGridStyle>('ta');
	let includeFadingTrace = $state(true);
	let includeProgressionStrip = $state(true);
	let includeAnswerKey = $state(true);

	$effect(() => {
		if (defaultTitle) {
			worksheetTitle = defaultTitle;
		}
	});

	function chunkArray<T>(items: ReadonlyArray<T>, size: number): T[][] {
		const pages: T[][] = [];
		for (let i = 0; i < items.length; i += size) {
			pages.push(items.slice(i, i + size));
		}
		return pages.length > 0 ? pages : [[]];
	}

	const itemsPerPage = $derived(
		templateMode === 'standard_8' ? 8 : templateMode === 'deep_5' ? 5 : 10
	);
	const paginatedProfiles = $derived(chunkArray(profiles, itemsPerPage));
	const totalPrintablePages = $derived(
		templateMode === 'dictation_test' && includeAnswerKey
			? paginatedProfiles.length * 2
			: paginatedProfiles.length
	);
	const pdfQuotaCheck = $derived(entitlements.checkLimit('kanjiPdfPagesDaily'));
	const pdfQuotaBlocked = $derived(
		entitlements.showBillingUI &&
			(!pdfQuotaCheck.allowed ||
				(pdfQuotaCheck.limit >= 0 && pdfQuotaCheck.used + totalPrintablePages > pdfQuotaCheck.limit))
	);
	const showSubtleWatermark = $derived(
		entitlements.billingEnabled && !entitlements.can('kanjiPdfClean')
	);

	function clearPrintingBodyClass() {
		if (browser && typeof document !== 'undefined') {
			document.body.classList.remove('duro-printing-a4');
		}
	}

	function closeDialog() {
		clearPrintingBodyClass();
		open = false;
		onClose();
	}

	function triggerPrintPdf() {
		if (!browser || typeof document === 'undefined') return;
		if (pdfQuotaBlocked) {
			entitlements.openUpgradeModal({
				feature: 'kanjiPdfClean',
				titleVi: 'Xuất PDF Vở Tập Chép A4 không giới hạn',
				descVi: `Bạn đã dùng ${pdfQuotaCheck.used}/${pdfQuotaCheck.limit} trang PDF miễn phí hôm nay. Nâng cấp Pro để in không giới hạn trang và bỏ dòng chân trang duro.vn.`
			});
			return;
		}
		if (entitlements.showBillingUI) {
			entitlements.recordLocalUsage('kanjiPdfPages', totalPrintablePages);
		}
		document.body.classList.add('duro-printing-a4');
		window.print();
	}

	function handleBeforePrint() {
		if (open && browser && typeof document !== 'undefined') {
			document.body.classList.add('duro-printing-a4');
		}
	}

	function handleAfterPrint() {
		clearPrintingBodyClass();
	}

	function portalToBody(node: HTMLElement) {
		if (typeof document !== 'undefined' && document.body) {
			document.body.appendChild(node);
		}
		return {
			destroy() {
				clearPrintingBodyClass();
				node.remove();
			}
		};
	}

	$effect(() => {
		if (!open) {
			clearPrintingBodyClass();
		}
		return () => {
			clearPrintingBodyClass();
		};
	});

	function handleKeydown(e: KeyboardEvent) {
		if (open && e.key === 'Escape') {
			closeDialog();
		}
	}
</script>

<svelte:window
	onkeydown={handleKeydown}
	onbeforeprint={handleBeforePrint}
	onafterprint={handleAfterPrint}
/>

{#snippet svgGridBox(x: number, y: number, size: number, style: GenkouyoushiGridStyle, borderStroke = '#A8A29E')}
	<rect
		{x}
		{y}
		width={size}
		height={size}
		fill="#FFFFFF"
		stroke={borderStroke}
		stroke-width="0.28"
	/>
	{#if style === 'ta' || style === 'kome'}
		<line
			x1={x + size * 0.5}
			y1={y}
			x2={x + size * 0.5}
			y2={y + size}
			stroke="#D6CCB8"
			stroke-width="0.18"
			stroke-dasharray="0.9 0.9"
		/>
		<line
			x1={x}
			y1={y + size * 0.5}
			x2={x + size}
			y2={y + size * 0.5}
			stroke="#D6CCB8"
			stroke-width="0.18"
			stroke-dasharray="0.9 0.9"
		/>
	{/if}
	{#if style === 'kome'}
		<line
			x1={x}
			y1={y}
			x2={x + size}
			y2={y + size}
			stroke="#E7E0D0"
			stroke-width="0.14"
			stroke-dasharray="0.8 1.0"
		/>
		<line
			x1={x + size}
			y1={y}
			x2={x}
			y2={y + size}
			stroke="#E7E0D0"
			stroke-width="0.14"
			stroke-dasharray="0.8 1.0"
		/>
	{/if}
{/snippet}

{#snippet svgKanjiVector(
	item: KanjiPracticeProfile,
	x: number,
	y: number,
	size: number,
	opacity: number,
	maxStrokes?: number,
	showNumbers = false
)}
	{@const scale = (size / 109).toFixed(5)}
	{@const limit = maxStrokes ?? item.vg.strokes.length}
	{#if item.vg.strokes.length > 0}
		<g transform="translate({x}, {y}) scale({scale})" style="opacity: {opacity}">
			{#each item.vg.strokes.slice(0, limit) as st (st.index)}
				<path
					d={st.svgPath}
					fill="none"
					stroke="#1C1917"
					stroke-width="4.6"
					stroke-linecap="round"
					stroke-linejoin="round"
				/>
				{#if showNumbers}
					{@const p0 = st.points32[0] ?? { x: 54, y: 54 }}
					<circle cx={p0.x} cy={p0.y} r="5.5" fill="#F5B800" />
					<text
						x={p0.x}
						y={p0.y + 2}
						text-anchor="middle"
						font-size="6.2"
						font-weight="800"
						fill="#1C1917"
					>
						{st.index + 1}
					</text>
				{/if}
			{/each}
		</g>
	{:else}
		<text
			x={x + size * 0.5}
			y={y + size * 0.76}
			text-anchor="middle"
			font-size={(size * 0.72).toFixed(2)}
			font-weight="700"
			fill="#1C1917"
			style="opacity: {opacity}"
		>
			{item.char}
		</text>
	{/if}
{/snippet}

{#snippet a4SheetHeader(pageTitle: string, subtitle: string, pageNum: number, totalPages: number)}
	<!-- Duro Brand Yellow Mark (Dark text #1C1917 on #F5B800) -->
	<rect x="12" y="10" width="8" height="8" rx="1.8" fill="#F5B800" />
	<text x="16" y="15.6" text-anchor="middle" font-size="4.8" font-weight="800" fill="#1C1917">
		D
	</text>
	<text x="22.5" y="14.2" font-size="4.3" font-weight="800" fill="#1C1917">
		{pageTitle}
	</text>
	<text x="22.5" y="17.6" font-size="2.5" fill="#57534E">
		{subtitle} · Trang {pageNum}/{totalPages}
	</text>
	<text x="198" y="14.5" text-anchor="end" font-size="2.6" fill="#57534E">
		Họ tên: ______________________<tspan dx="4">Ngày: ____/____/202__</tspan>
	</text>
	<line x1="12" y1="20" x2="198" y2="20" stroke="#1C1917" stroke-width="0.35" />
{/snippet}

{#if open}
	<div
		class="no-print fixed inset-0 z-50 flex items-center justify-center bg-text-primary/45 p-3 backdrop-blur-xs sm:p-6"
		role="presentation"
		onclick={(e) => {
			if (e.target === e.currentTarget) closeDialog();
		}}
	>
		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="duro-pdf-modal-title"
			class="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-border-default bg-bg-surface shadow-card-hover"
		>
			<!-- Modal Header -->
			<div class="flex flex-wrap items-center justify-between gap-3 border-b border-border-default bg-bg-subtle px-5 py-3.5">
				<div class="flex items-center gap-2.5">
					<span class="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-yellow text-text-on-yellow">
						<FileText class="h-4 w-4" strokeWidth={1.8} />
					</span>
					<div>
						<h2 id="duro-pdf-modal-title" class="text-sm font-extrabold text-text-primary">
							Xuất PDF Vở Tập Chép Vector Chuẩn A4 (210 × 297mm · 300–1200 DPI)
						</h2>
						<p class="text-xs text-text-secondary">
							Đồ họa Vector SVG nguyên bản 0 KB font bloat — sắc nét tuyệt đối khi in giấy thật hoặc lưu PDF
						</p>
					</div>
				</div>

				<div class="flex items-center gap-2">
					<button
						type="button"
						onclick={triggerPrintPdf}
						class="flex cursor-pointer items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs font-extrabold text-text-on-yellow shadow-xs transition-colors hover:bg-brand-yellow-hover"
					>
						<Printer class="h-4 w-4" strokeWidth={1.8} />
						In ngay / Lưu File PDF A4
					</button>
					<button
						type="button"
						onclick={closeDialog}
						class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl text-text-secondary hover:bg-bg-surface hover:text-text-primary"
						aria-label="Đóng hộp thoại xuất PDF"
					>
						<X class="h-4 w-4" strokeWidth={1.8} />
					</button>
				</div>
			</div>

			<!-- Modal Workspace: Left Settings + Right Live Vector A4 Preview -->
			<div class="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[310px_1fr]">
				<!-- Settings Sidebar -->
				<div class="space-y-4 border-b border-border-default bg-bg-canvas p-5 lg:border-r lg:border-b-0">
					<div>
						<label for="duro-ws-title" class="block text-xs font-bold text-text-primary">
							Tiêu đề tờ bài tập in
						</label>
						<input
							id="duro-ws-title"
							type="text"
							bind:value={worksheetTitle}
							maxlength="60"
							class="mt-1.5 w-full rounded-xl border border-border-strong bg-bg-surface px-3 py-2 text-xs font-medium text-text-primary focus:border-brand-yellow focus:outline-none"
						/>
					</div>

					<div class="space-y-2">
						<span class="block text-xs font-bold text-text-primary">Chọn Mẫu Phiếu In A4 (3 chế độ):</span>
						{#each [
							{
								id: 'standard_8' as const,
								title: '1. Tiêu chuẩn (8 chữ / trang)',
								desc: 'Dải từng bước thứ tự nét + 1 ô mẫu số + 3 ô bóng mờ giảm dần + 7 ô tự viết'
							},
							{
								id: 'deep_5' as const,
								title: '2. Chuyên sâu (5 chữ / trang)',
								desc: '2 hàng × 10 ô tập chép + Ô luyện viết từ ghép Jukugo kèm Furigana & Hán Việt'
							},
							{
								id: 'dictation_test' as const,
								title: '3. Đề kiểm tra chép chính tả',
								desc: 'Đề từ ghép khuyết chữ ẩn Kanji + Trang Đáp án Vector tự chấm ở cuối file'
							}
						] as tmpl (tmpl.id)}
							<button
								type="button"
								onclick={() => (templateMode = tmpl.id)}
								class="flex w-full cursor-pointer flex-col rounded-xl border p-3 text-left transition-all {templateMode ===
								tmpl.id
									? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow'
									: 'border-border-default bg-bg-surface text-text-primary hover:border-border-strong'}"
							>
								<span class="flex items-center justify-between text-xs font-bold">
									{tmpl.title}
									{#if templateMode === tmpl.id}
										<Check class="h-3.5 w-3.5" strokeWidth={1.8} />
									{/if}
								</span>
								<span class="mt-1 text-[11px]">{tmpl.desc}</span>
							</button>
						{/each}
					</div>

					<div>
						<span class="block text-xs font-bold text-text-primary">Đường kẻ ô vuông:</span>
						<div class="mt-1.5 grid grid-cols-3 gap-1.5">
							{#each [
								{ id: 'ta' as const, label: '田 Điền' },
								{ id: 'kome' as const, label: '米 Mễ' },
								{ id: 'blank' as const, label: 'Ô trơn' }
							] as g (g.id)}
								<button
									type="button"
									onclick={() => (gridStyle = g.id)}
									class="cursor-pointer rounded-xl border py-1.5 text-xs font-bold {gridStyle === g.id
										? 'border-brand-yellow bg-brand-yellow text-text-on-yellow'
										: 'border-border-default bg-bg-surface text-text-secondary'}"
								>
									{g.label}
								</button>
							{/each}
						</div>
					</div>

					<div class="space-y-2 rounded-xl border border-border-default bg-bg-surface p-3 text-xs">
						{#if templateMode !== 'dictation_test'}
							<label class="flex cursor-pointer items-center gap-2 font-medium text-text-primary">
								<input
									type="checkbox"
									bind:checked={includeFadingTrace}
									class="accent-brand-yellow"
								/>
								In 3 ô bóng mờ giảm dần (38% → 22% → 10%)
							</label>
							<label class="flex cursor-pointer items-center gap-2 font-medium text-text-primary">
								<input
									type="checkbox"
									bind:checked={includeProgressionStrip}
									class="accent-brand-yellow"
								/>
								In dải từng bước thứ tự nét KanjiVG
							</label>
						{:else}
							<label class="flex cursor-pointer items-center gap-2 font-medium text-text-primary">
								<input
									type="checkbox"
									bind:checked={includeAnswerKey}
									class="accent-brand-yellow"
								/>
								Kèm Trang Đáp Án tự chấm ở cuối file
							</label>
						{/if}
					</div>

					<div class="rounded-xl bg-bg-subtle p-3 text-[11px] text-text-secondary">
						Danh sách in gồm <strong class="text-text-primary">{profiles.length}</strong> chữ Hán:
						<span class="mt-1 block font-jp text-sm font-bold text-text-primary">
							{profiles.map((p) => p.char).join(' · ')}
						</span>
					</div>

					{#if entitlements.showBillingUI}
						<div class="rounded-xl border border-brand-yellow/60 bg-bg-yellow-tint px-3 py-2.5 text-[11px] text-text-on-yellow">
							<div class="flex items-center justify-between gap-2 font-bold">
								<span class="inline-flex items-center gap-1">
									<Crown class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} />
									Hạn mức in PDF hôm nay
								</span>
								<span>
									{pdfQuotaCheck.limit < 0
										? 'Không giới hạn'
										: `${pdfQuotaCheck.used}/${pdfQuotaCheck.limit} trang`}
								</span>
							</div>
							{#if showSubtleWatermark}
								<p class="mt-1 text-[10px] text-text-secondary">
									Gói hiện tại đính kèm dòng chân trang nhỏ <strong>duro.vn</strong>. Nâng cấp Pro để in không giới hạn và bỏ chân trang.
								</p>
							{/if}
						</div>
					{/if}
				</div>

				<!-- Live A4 Preview Pane (Exact reuse of the Vector SVG pages below) -->
				<div
					role="region"
					aria-label="Xem trước các trang vở tập chép Vector A4"
					class="overflow-y-auto bg-bg-subtle/80 p-4 sm:p-6"
				>
					<p class="mb-3 text-center text-xs font-semibold text-text-secondary">
						Xem trước bản in Vector A4 ({templateMode === 'dictation_test' && includeAnswerKey
							? paginatedProfiles.length * 2
							: paginatedProfiles.length} trang) — Khi bấm In, chọn <strong>"Save as PDF / Lưu dưới dạng PDF"</strong> với khổ giấy <strong>A4</strong>.
					</p>

					<div class="mx-auto max-w-[680px] space-y-6">
						{#each paginatedProfiles as pageItems, pIdx (pIdx)}
							<div class="overflow-hidden rounded-xl border border-border-strong bg-white shadow-card">
								<svg viewBox="0 0 210 297" class="h-auto w-full bg-white">
									{@render renderA4PageSvgContent(
										pageItems,
										pIdx + 1,
										paginatedProfiles.length,
										false,
										'preview'
									)}
								</svg>
							</div>

							{#if templateMode === 'dictation_test' && includeAnswerKey}
								<div class="overflow-hidden rounded-xl border border-border-strong bg-white shadow-card">
									<svg viewBox="0 0 210 297" class="h-auto w-full bg-white">
										{@render renderA4PageSvgContent(
											pageItems,
											pIdx + 1,
											paginatedProfiles.length,
											true,
											'preview'
										)}
									</svg>
								</div>
							{/if}
						{/each}

						<div class="flex justify-center pt-1 pb-2">
							<button
								type="button"
								onclick={triggerPrintPdf}
								class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-brand-yellow bg-bg-yellow-soft px-4 py-2 text-xs font-extrabold text-text-on-yellow transition-colors hover:bg-brand-yellow"
							>
								<Printer class="h-3.5 w-3.5" strokeWidth={1.8} />
								In / Lưu toàn bộ {templateMode === 'dictation_test' && includeAnswerKey
									? paginatedProfiles.length * 2
									: paginatedProfiles.length} trang A4
							</button>
						</div>
					</div>
				</div>
			</div>
		</div>
	</div>

	<!-- Dedicated Print-Only Root Portaled Directly Under document.body (`@page { size: A4 portrait; margin: 0 }`) -->
	<div class="hidden" aria-hidden="true">
		<div id="duro-printable-worksheet" use:portalToBody class="hidden print:block">
			{#each paginatedProfiles as pageItems, pIdx (pIdx)}
				<div class="duro-a4-print-page">
					<svg viewBox="0 0 210 297" class="block h-full w-full">
						{@render renderA4PageSvgContent(
							pageItems,
							pIdx + 1,
							paginatedProfiles.length,
							false,
							'print'
						)}
					</svg>
				</div>

				{#if templateMode === 'dictation_test' && includeAnswerKey}
					<div class="duro-a4-print-page">
						<svg viewBox="0 0 210 297" class="block h-full w-full">
							{@render renderA4PageSvgContent(
								pageItems,
								pIdx + 1,
								paginatedProfiles.length,
								true,
								'print'
							)}
						</svg>
					</div>
				{/if}
			{/each}
		</div>
	</div>
{/if}

{#snippet renderA4PageSvgContent(
	pageItems: ReadonlyArray<KanjiPracticeProfile>,
	pageNum: number,
	totalPages: number,
	isAnswerKey: boolean,
	renderScope: 'preview' | 'print' = 'print'
)}
	{#if templateMode === 'standard_8'}
		{@render a4SheetHeader(
			worksheetTitle,
			'Mẫu Tiêu chuẩn 8 chữ/trang · Dải thứ tự nét KanjiVG & Ô chữ Điền',
			pageNum,
			totalPages
		)}

		{#each pageItems as item, rowIdx (`${rowIdx}:${item.char}`)}
			{@const y0 = 24 + rowIdx * 32.5}
			{@const hasProgressionStrip = includeProgressionStrip && item.vg.strokes.length > 0}
			{@const hdrClipId = `duro-ws-hdr-clip-${renderScope}-${isAnswerKey ? 'ans' : 'sheet'}-${pageNum}-${rowIdx}`}
			<g class="kanji-row-block">
				<!-- Info & Stroke Progression Header Strip (Clipped to 105mm when progression boxes are shown) -->
				<rect x="12" y={y0} width="186" height="10.5" rx="1.4" fill="#FAF6EA" stroke="#EDE6D6" stroke-width="0.2" />
				<defs>
					<clipPath id={hdrClipId}>
						<rect x="14" y={y0} width={hasProgressionStrip ? 105 : 182} height="10.5" />
					</clipPath>
				</defs>
				<g clip-path="url(#{hdrClipId})">
					<text x="15" y={y0 + 4.3} font-size="3.4" font-weight="800" fill="#1C1917">
						【{item.char}】 {item.sinoVietnamese} — {item.meaningVi}
					</text>
					<text x="15" y={y0 + 8.3} font-size="2.4" fill="#57534E">
						JLPT {item.jlptLevel} · {item.vg.strokeCount} nét · On: {item.onyomi.join(', ') || '—'} · Kun: {item.kunyomi.join(', ') || '—'} · Từ: {item.clozePrompts[0]?.word ?? item.char}{item.clozePrompts[0]?.readingHiragana ? ` (${item.clozePrompts[0].readingHiragana})` : ''}
					</text>
				</g>

				<!-- Stroke-by-Stroke Progression Mini Strip (up to 10 steps shown on right of header) -->
				{#if hasProgressionStrip}
					{@const totalSt = item.vg.strokes.length}
					{@const maxSteps = Math.min(totalSt, 10)}
					{#each Array.from({ length: maxSteps }, (_, sIdx) => {
						const stepCount =
							totalSt <= 10
								? sIdx + 1
								: Math.max(1, Math.round(((sIdx + 1) * totalSt) / maxSteps));
						return { boxIdx: sIdx, stepCount };
					}) as step (step.boxIdx)}
						{@const bx = 196 - (maxSteps - step.boxIdx) * 7.4}
						<rect
							x={bx}
							y={y0 + 1.7}
							width="6.8"
							height="6.8"
							rx="0.8"
							fill="#FFFFFF"
							stroke="#D6CCB8"
							stroke-width="0.18"
						/>
						{@render svgKanjiVector(item, bx + 0.3, y0 + 2.0, 6.2, 0.92, step.stepCount, false)}
					{/each}
				{/if}

				<!-- Master Reference Cell with Stroke Numbers (17x17mm) -->
				{@render svgGridBox(12, y0 + 12, 17, gridStyle, '#1C1917')}
				{@render svgKanjiVector(item, 12.5, y0 + 12.5, 16, 1.0, undefined, true)}

				<!-- 10 Genkouyoushi Practice Squares (16x16mm each) -->
				{#each Array.from({ length: 10 }, (_, cIdx) => cIdx) as cIdx (cIdx)}
					{@const cx = 32 + cIdx * 16.6}
					{@const cy = y0 + 12.5}
					{@render svgGridBox(cx, cy, 16, gridStyle)}

					{#if includeFadingTrace && cIdx < 3}
						{@const traceOpacity = cIdx === 0 ? 0.38 : cIdx === 1 ? 0.22 : 0.1}
						{@render svgKanjiVector(item, cx + 0.4, cy + 0.4, 15.2, traceOpacity, undefined, false)}
						<!-- First stroke start-point guide dot -->
						{@const firstPt = item.vg.strokes[0]?.points32[0]}
						{#if firstPt}
							<circle
								cx={cx + 0.4 + (firstPt.x * 15.2) / 109}
								cy={cy + 0.4 + (firstPt.y * 15.2) / 109}
								r="0.55"
								fill="#F5B800"
							/>
						{/if}
					{/if}
				{/each}
			</g>
		{/each}
	{:else if templateMode === 'deep_5'}
		{@render a4SheetHeader(
			worksheetTitle,
			'Mẫu Chuyên sâu 5 chữ/trang · 20 ô tập chép + Từ ghép Jukugo',
			pageNum,
			totalPages
		)}

		{#each pageItems as item, rowIdx (`${rowIdx}:${item.char}`)}
			{@const y0 = 24 + rowIdx * 52}
			<g class="kanji-row-block">
				<rect x="12" y={y0} width="186" height="8.5" rx="1.2" fill="#FAF6EA" stroke="#EDE6D6" stroke-width="0.2" />
				<text x="15" y={y0 + 5.4} font-size="3.3" font-weight="800" fill="#1C1917">
					【{item.char}】 {item.sinoVietnamese} ({item.meaningVi}) · {item.vg.strokeCount} nét · On: {item.onyomi.join('/')} · Kun: {item.kunyomi.join('/')}
				</text>

				<!-- Master numbered cell (22x22mm) -->
				{@render svgGridBox(12, y0 + 10, 22, gridStyle, '#1C1917')}
				{@render svgKanjiVector(item, 12.8, y0 + 10.8, 20.4, 1.0, undefined, true)}

				<!-- Jukugo compound reference below master cell -->
				<rect x="12" y={y0 + 33.5} width="22" height="14.5" rx="1" fill="#FFFDF7" stroke="#D6CCB8" stroke-width="0.2" />
				{#each item.clozePrompts.slice(0, 2) as cp, cpIdx (cpIdx)}
					<text x="13.5" y={y0 + 38 + cpIdx * 5.2} font-size="2.35" font-weight="700" fill="#1C1917">
						• {cp.word}
					</text>
					<text x="13.5" y={y0 + 40.3 + cpIdx * 5.2} font-size="1.9" fill="#57534E">
						{cp.readingHiragana ? `${cp.readingHiragana} ` : ''}({cp.meaningVi.slice(0, 12)})
					</text>
				{/each}

				<!-- 2 rows x 10 practice squares (15.5 x 15.5mm) -->
				{#each [0, 1] as r (r)}
					{#each Array.from({ length: 10 }, (_, c) => c) as c (c)}
						{@const linearIdx = r * 10 + c}
						{@const cx = 37 + c * 16.1}
						{@const cy = y0 + 10 + r * 19}
						{@render svgGridBox(cx, cy, 15.5, gridStyle)}
						{#if includeFadingTrace && linearIdx < 3}
							{@const op = linearIdx === 0 ? 0.38 : linearIdx === 1 ? 0.22 : 0.1}
							{@render svgKanjiVector(item, cx + 0.4, cy + 0.4, 14.7, op)}
						{/if}
					{/each}
				{/each}
			</g>
		{/each}
	{:else}
		<!-- Template 3: Dictation Cloze Test Sheet + Optional Answer Key Page -->
		{@render a4SheetHeader(
			isAnswerKey ? `${worksheetTitle} — ĐÁP ÁN TỰ CHẤM` : `${worksheetTitle} — ĐỀ CHÉP CHÍNH TẢ`,
			isAnswerKey
				? 'Trang Đáp án chuẩn thứ tự nét KanjiVG'
				: 'Đọc từ ghép Furigana & Âm Hán Việt rồi tự viết chữ Kanji còn thiếu vào ô vuông',
			pageNum,
			totalPages
		)}

		{#each pageItems as item, qIdx (`${qIdx}:${item.char}`)}
			{@const y0 = 25 + qIdx * 25}
			{@const prompt = item.clozePrompts[0]}
			{@const readingHint = prompt?.readingHiragana || item.onyomi[0] || item.kunyomi[0] || ''}
			<g class="kanji-row-block">
				<rect x="12" y={y0} width="186" height="22" rx="1.6" fill="#FFFDF7" stroke="#D6CCB8" stroke-width="0.22" />
				<circle cx="19" cy={y0 + 11} r="3.4" fill="#F5B800" />
				<text x="19" y={y0 + 12.1} text-anchor="middle" font-size="3.1" font-weight="800" fill="#1C1917">
					{qIdx + 1}
				</text>

				<text x="26" y={y0 + 8.2} font-size="3.6" font-weight="800" fill="#1C1917">
					{isAnswerKey ? (prompt?.word ?? item.char) : (prompt?.clozeDisplay ?? '[  ?  ]')}
					{#if readingHint}
						<tspan font-size="2.9" font-weight="500" fill="#57534E">
							({readingHint})
						</tspan>
					{/if}
				</text>

				<text x="26" y={y0 + 13.8} font-size="2.7" font-weight="700" fill="#854D0E">
					Âm Hán Việt: {item.sinoVietnamese} · {item.vg.strokeCount} nét · JLPT {item.jlptLevel}
				</text>
				<text x="26" y={y0 + 18.2} font-size="2.5" fill="#57534E">
					Nghĩa: {prompt?.meaningVi ?? item.meaningVi}
				</text>

				<!-- Answer Writing Square on Right (18x18mm) -->
				{@render svgGridBox(152, y0 + 2, 18, gridStyle, '#1C1917')}
				{#if isAnswerKey}
					{@render svgKanjiVector(item, 152.6, y0 + 2.6, 16.8, 1.0, undefined, true)}
				{/if}

				<!-- Second self-correction square -->
				{@render svgGridBox(174, y0 + 2, 18, gridStyle)}
				{#if isAnswerKey}
					{@render svgKanjiVector(item, 174.6, y0 + 2.6, 16.8, 0.28, undefined, false)}
				{/if}
			</g>
		{/each}
	{/if}

	<!-- Clean Footer (adds subtle duro.vn attribution only when billing is enabled on free tier) -->
	<line x1="12" y1="286" x2="198" y2="286" stroke="#EDE6D6" stroke-width="0.25" />
	<text x="12" y="290.5" font-size="2.2" fill="#78716C">
		{#if showSubtleWatermark}
			duro.vn · Vở Tập Chép Kanji Duro · KanjiVG (CC BY-SA 3.0) & KANJIDIC2 (CC BY-SA 4.0)
		{:else}
			Duro Kanji Genkouyoushi Studio · Dữ liệu nét viết KanjiVG (CC BY-SA 3.0) & KANJIDIC2 (CC BY-SA 4.0)
		{/if}
	</text>
	<text x="198" y="290.5" text-anchor="end" font-size="2.2" font-weight="700" fill="#57534E">
		Điểm tự chấm: ______ / {pageItems.length * 10}
	</text>
{/snippet}
