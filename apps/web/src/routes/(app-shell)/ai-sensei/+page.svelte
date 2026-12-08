<script lang="ts">
	import { page } from '$app/state';
	import { BookOpen, FileQuestion, Languages, PenTool, Sparkles } from '@lucide/svelte';
	import KaiwaRoleplayStudio, {
		type StudioMainTab
	} from '$components/ai/KaiwaRoleplayStudio.svelte';
	import { aiDrawer } from '$runes/ai-drawer.svelte';
	import type { AIExplainRequest } from '$types/contracts';

	const queryTab = $derived.by<StudioMainTab | undefined>(() => {
		const raw = page.url.searchParams.get('tab');
		if (raw === 'srs' || raw === 'srs_recall') return 'srs_recall';
		if (raw === 'register' || raw === 'keigo') return 'register';
		if (raw === 'roleplay') return 'roleplay';
		if (page.url.searchParams.get('cards')) return 'srs_recall';
		return undefined;
	});

	const queryCardsCsv = $derived(page.url.searchParams.get('cards') ?? '');

	const QUICK_TUTOR_DEMOS: Array<{
		labelVi: string;
		subVi: string;
		req: AIExplainRequest;
	}> = [
		{
			labelVi: 'Từ vựng: わかる vs 知る',
			subVi: 'Phân biệt đồng nghĩa & trợ từ',
			req: {
				mode: 'micro_tutor',
				targetType: 'vocab',
				targetId: 'vocab:wakaru',
				targetText: 'わかる',
				promptChipId: 'vocab_synonyms'
			}
		},
		{
			labelVi: 'Hán tự: 強 (CƯỜNG)',
			subVi: 'Triết tự & quy tắc Hán Việt → On',
			req: {
				mode: 'micro_tutor',
				targetType: 'kanji',
				targetId: 'kanji:強',
				targetText: '強',
				promptChipId: 'kanji_hanviet_on'
			}
		},
		{
			labelVi: 'Ngữ pháp: 〜たら vs 〜と',
			subVi: 'Ma trận điều kiện & khi nào CẤM dùng',
			req: {
				mode: 'micro_tutor',
				targetType: 'grammar',
				targetId: 'grammar:tara',
				targetText: '〜たら',
				promptChipId: 'grammar_contrast'
			}
		},
		{
			labelVi: 'Câu dài SOV (Dokkai N3)',
			subVi: 'Tách mệnh đề định ngữ & vị ngữ cuối',
			req: {
				mode: 'micro_tutor',
				targetType: 'sentence',
				targetText:
					'昨日先生が紹介してくれた本は、日本語を勉強しているベトナム人にとって非常に役に立つ。',
				promptChipId: 'sentence_sov'
			}
		},
		{
			labelVi: 'Giải bẫy câu sai JLPT',
			subVi: 'Phân tích đáp án nhiễu 〜おかげで / 〜せいで',
			req: {
				mode: 'micro_tutor',
				targetType: 'jlpt_question',
				targetText: '毎日練習した（ A. せいで / B. おかげで ）、会話が上手になった。[Chọn nhầm: A]',
				promptChipId: 'jlpt_trap'
			}
		}
	];
</script>

<svelte:head>
	<title>Gia sư Duro AI Sensei — Nhập vai Kaiwa, Chấm Keigo 3 Lớp & Kích hoạt SRS | Duro</title>
	<meta
		name="description"
		content="Luyện hội thoại nhập vai tiếng Nhật JLPT N5–N1 có 3 nhiệm vụ, chấm văn phong Tameguchi/Teineigo/Business Keigo 3 lớp và ôn tập chủ động kết nối Sổ tay FSRS cùng Duro AI Sensei."
	/>
</svelte:head>

<div class="min-h-full bg-bg-canvas pb-10">
	<KaiwaRoleplayStudio initialTab={queryTab} requestedCardsCsv={queryCardsCsv} />

	<!-- Quick Contextual Micro-Tutor Drawer Launcher Strip (Mode 1 Demo Triggers) -->
	<section class="mx-auto mt-2 max-w-7xl px-3 sm:px-6" aria-label="Khởi chạy nhanh Gia sư Ngữ cảnh Micro-Tutor">
		<div class="rounded-3xl border border-border-default bg-bg-surface p-4 shadow-card sm:p-5">
			<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
				<div class="flex items-center gap-2">
					<span
						class="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-bg-yellow-soft text-text-on-yellow"
					>
						<Sparkles class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
					</span>
					<div>
						<h2 class="text-sm font-bold text-text-primary">
							Gia sư Ngữ cảnh Tức thì (Contextual Micro-Tutor Drawer)
						</h2>
						<p class="text-xs text-text-secondary">
							Xuất hiện xuyên suốt trên mọi thẻ Từ điển, Kanji, Ngữ pháp, Đọc báo & Đề thi JLPT — bấm thử 1 ngữ cảnh bên dưới:
						</p>
					</div>
				</div>
			</div>

			<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
				{#each QUICK_TUTOR_DEMOS as item, idx (idx)}
					<button
						type="button"
						onclick={() => aiDrawer.openExplain(item.req)}
						class="flex flex-col justify-between rounded-2xl border border-border-default bg-bg-canvas p-3 text-left transition-all hover:border-brand-yellow hover:bg-bg-yellow-tint"
					>
						<div class="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-text-primary">
							{#if item.req.targetType === 'kanji'}
								<PenTool class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
							{:else if item.req.targetType === 'sentence'}
								<Languages class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
							{:else if item.req.targetType === 'jlpt_question'}
								<FileQuestion class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
							{:else}
								<BookOpen class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
							{/if}
							<span>{item.labelVi}</span>
						</div>
						<span class="text-[11px] leading-snug text-text-secondary">{item.subVi}</span>
					</button>
				{/each}
			</div>
		</div>
	</section>
</div>
