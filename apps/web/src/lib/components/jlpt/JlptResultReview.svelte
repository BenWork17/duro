<script lang="ts">
	import { resolve } from '$app/paths';
	import {
		Trophy,
		AlertTriangle,
		CheckCircle2,
		CircleX,
		Sparkles,
		RotateCcw,
		Star,
		Check,
		BookOpen,
		ShieldAlert
	} from '@lucide/svelte';
	import StreamingRubyText from '$components/ai/StreamingRubyText.svelte';
	import { saveItemToSrs } from '$db/duro-db';
	import { aiDrawer } from '$runes/ai-drawer.svelte';
	import type { JlptExam, JlptQuestion } from '$types/contracts';
	import ChoukaiAudioPlayer from './ChoukaiAudioPlayer.svelte';
	import {
		extractHiraganaReading,
		flattenExamQuestions,
		getJlptBadgeStyle,
		getSkillTypeLabelVi,
		stripRubyNotation,
		type EvaluatedExamResult
	} from './jlpt-data';

	type ReviewFilter = 'all' | 'wrong' | 'flagged';

	interface Props {
		exam: JlptExam;
		answersMap: Record<string, string>;
		flaggedIds: string[];
		evaluation: EvaluatedExamResult;
		ghostPushedCount: number;
		onRetakeExam: () => void;
	}

	let {
		exam,
		answersMap,
		flaggedIds,
		evaluation,
		ghostPushedCount,
		onRetakeExam
	}: Props = $props();

	let filter = $state<ReviewFilter>('all');
	let savedQuestions = $state<Record<string, boolean>>({});
	let expandedPassages = $state<Record<string, boolean>>({});

	const allFlattened = $derived(flattenExamQuestions(exam));
	const flaggedSet = $derived(new Set(flaggedIds));

	const filteredItems = $derived(
		allFlattened.filter(({ question }) => {
			const picked = answersMap[question.id];
			if (filter === 'wrong') return picked !== question.correctOptionId;
			if (filter === 'flagged') return flaggedSet.has(question.id);
			return true;
		})
	);

	function handleAskAiWhyWrong(q: JlptQuestion) {
		const pickedId = answersMap[q.id];
		const pickedOpt = q.options.find((o) => o.id === pickedId);
		const correctOpt = q.options.find((o) => o.id === q.correctOptionId);

		const promptPlain = stripRubyNotation(q.promptRuby);
		const pickedPlain = pickedOpt ? stripRubyNotation(pickedOpt.textRuby) : 'Chưa chọn đáp án';
		const correctPlain = correctOpt ? stripRubyNotation(correctOpt.textRuby) : q.correctOptionId;
		const isWrong = pickedId !== q.correctOptionId;

		aiDrawer.openExplain({
			mode: 'micro_tutor',
			targetType: 'jlpt_question',
			targetId: `${exam.id}:${q.id}`,
			targetText: `Câu ${q.number}: ${promptPlain}\nĐáp án đã chọn: ${pickedId ?? 'Trống'} (${pickedPlain})\nĐáp án đúng: ${q.correctOptionId} (${correctPlain})`,
			customQuestionVi: isWrong
				? `Trong đề ${exam.titleVi} (Câu ${q.number}), vì sao đáp án tôi chọn "${pickedId ?? 'Bỏ trống'}: ${pickedPlain}" bị SAI / dính bẫy, còn đáp án đúng là "${q.correctOptionId}: ${correctPlain}"? Hãy phân tích rõ mẹo tránh bẫy cho người Việt.`
				: `Hãy phân tích mở rộng cấu trúc ngữ pháp, sắc thái từ vựng và các bẫy liên quan của Câu ${q.number} (${exam.level}): "${promptPlain}".`,
			userJlptLevel: exam.level
		});
	}

	async function handleSaveQuestionKnowledge(q: JlptQuestion) {
		const correctOpt = q.options.find((o) => o.id === q.correctOptionId);
		const headword = correctOpt ? stripRubyNotation(correctOpt.textRuby) : `Câu ${q.number}`;
		const reading = correctOpt ? extractHiraganaReading(correctOpt.textRuby) : headword;
		const targetType: 'vocab' | 'grammar' =
			q.skillType === 'bunpou' ? 'grammar' : 'vocab';
		const targetId = q.relatedEntryIds?.[0] ?? `jlpt:${exam.id}:${q.id}`;

		await saveItemToSrs({
			targetType,
			targetId,
			headword,
			reading,
			meaningVi: q.explanationVi,
			jlptLevel: exam.level,
			exampleRuby: q.promptRuby,
			exampleVi: q.explanationVi
		});

		savedQuestions = { ...savedQuestions, [q.id]: true };
	}
</script>

<div class="space-y-6">
	<!-- 1. Tổng kết Điểm số & Kiểm tra Điểm liệt từng phần (minPassScore) -->
	<section
		aria-label="Kết quả chấm điểm đề thi thử CBT"
		class="rounded-2xl border p-6 sm:p-7 shadow-[var(--shadow-card)] space-y-5 {evaluation.isPassed
			? 'border-success-fg bg-bg-surface'
			: 'border-brand-yellow bg-bg-surface'}"
	>
		<div class="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
			<div class="space-y-2">
				<div class="flex flex-wrap items-center gap-2">
					<span
						class="rounded-full px-3 py-1 text-xs font-bold border {exam.examType ===
						'JFT_BASIC'
							? 'bg-bg-yellow-soft text-[#1C1917] border-brand-yellow'
							: getJlptBadgeStyle(exam.level)}"
					>
						{exam.examType === 'JFT_BASIC' ? 'JFT-Basic A2' : `JLPT ${exam.level}`}
					</span>

					{#if evaluation.isPassed}
						<span
							class="inline-flex items-center gap-1.5 rounded-full bg-success-bg px-3 py-1 text-xs font-bold text-success-fg"
						>
							<Trophy class="h-3.5 w-3.5" />
							KẾT QUẢ: ĐẠT CHUẨN ĐỖ
						</span>
					{:else if evaluation.hasParalysisFailure && evaluation.totalScore >= evaluation.passTotalScore}
						<span
							class="inline-flex items-center gap-1.5 rounded-full bg-error-bg px-3 py-1 text-xs font-bold text-error-fg"
						>
							<ShieldAlert class="h-3.5 w-3.5" />
							CHƯA ĐẠT DO DÍNH ĐIỂM LIỆT PHẦN THI
						</span>
					{:else}
						<span
							class="inline-flex items-center gap-1.5 rounded-full bg-error-bg px-3 py-1 text-xs font-bold text-error-fg"
						>
							<AlertTriangle class="h-3.5 w-3.5" />
							KẾT QUẢ: CHƯA ĐẠT ĐIỂM CHUẨN
						</span>
					{/if}
				</div>

				<h1 class="text-xl sm:text-2xl font-bold text-text-primary">
					{exam.titleVi}
				</h1>

				{#if evaluation.hasParalysisFailure}
					<p class="text-sm font-semibold text-error-fg">
						⚠️ Cảnh báo điểm liệt: Phần <strong>{evaluation.failedSectionTitles.join(', ')}</strong> chưa đạt mức tối thiểu quy định (`minPassScore`).
					</p>
				{:else if evaluation.isPassed}
					<p class="text-sm text-text-secondary">
						Xuất sắc! Bạn vừa vượt tổng điểm chuẩn vừa vượt toàn bộ ngưỡng điểm liệt ở tất cả các phần kỹ năng.
					</p>
				{/if}
			</div>

			<!-- Khối Tổng Điểm Lớn -->
			<div
				class="flex shrink-0 flex-col items-center justify-center rounded-2xl border border-brand-yellow bg-bg-yellow-soft px-6 py-4 text-[#1C1917]"
			>
				<span class="text-xs font-bold uppercase tracking-wider text-[#1C1917]">
					Tổng điểm đạt được
				</span>
				<div class="mt-1 text-3xl sm:text-4xl font-extrabold text-[#1C1917]">
					{evaluation.totalScore}
					<span class="text-lg font-bold text-[#1C1917]/80">/ {evaluation.totalMaxScore}</span>
				</div>
				<span class="mt-1 text-xs font-semibold text-[#1C1917]">
					Điểm chuẩn đỗ: ≥ {evaluation.passTotalScore}đ · Đúng {evaluation.correctCount}/{evaluation.totalQuestions} câu
				</span>
			</div>
		</div>

		<!-- Bảng Điểm từng phần & Kiểm tra Điểm liệt (minPassScore) -->
		<div class="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
			{#each evaluation.sectionResults as sec (sec.sectionId)}
				{@const pct = sec.maxScore > 0 ? Math.round((sec.score / sec.maxScore) * 100) : 0}
				<div
					class="rounded-xl border p-4 space-y-2 {sec.passedMinScore
						? 'bg-bg-subtle/60 border-border-default'
						: 'bg-error-bg/50 border-error-fg'}"
				>
					<div class="flex items-start justify-between gap-2">
						<h2 class="text-xs sm:text-sm font-bold text-text-primary leading-snug">
							{sec.titleVi}
						</h2>
						<span
							class="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold {sec.passedMinScore
								? 'bg-success-bg text-success-fg'
								: 'bg-error-bg text-error-fg'}"
						>
							{sec.passedMinScore ? 'Qua điểm liệt ✓' : 'Điểm liệt ✗'}
						</span>
					</div>

					<div class="flex items-baseline justify-between">
						<span class="text-xl font-extrabold text-text-primary">
							{sec.score} <span class="text-xs font-semibold text-text-secondary">/ {sec.maxScore}đ</span>
						</span>
						<span class="text-xs text-text-secondary">
							{#if sec.minPassScore > 0}
								Tối thiểu ≥ <strong>{sec.minPassScore}đ</strong>
							{:else}
								Đúng {sec.correctCount}/{sec.totalQuestions}
							{/if}
						</span>
					</div>

					<div class="h-2 w-full overflow-hidden rounded-full bg-bg-surface border border-border-default">
						<div
							class="h-full rounded-full transition-all {sec.passedMinScore
								? 'bg-brand-yellow'
								: 'bg-error-fg'}"
							style="width: {pct}%"
						></div>
					</div>
				</div>
			{/each}
		</div>

		<!-- Thông báo tự động đẩy câu sai vào GhostReviews & ErrorBank -->
		<div
			class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-brand-yellow bg-[#FEF9C3] p-4 text-[#1C1917]"
		>
			<div class="space-y-0.5">
				{#if ghostPushedCount > 0}
					<p class="text-sm font-bold text-[#1C1917]">
						👻 Đã tự động đẩy {ghostPushedCount} câu làm sai vào Hàng đợi Ghost Reviews (+4h) & Error Bank!
					</p>
					<p class="text-xs text-[#1C1917]/90">
						Các câu sai sẽ tự động tái xuất hiện trong chu trình "15 Phút Chống Quên" và Phòng Đặc trị Leech Clinic để bạn không bao giờ mắc lại bẫy này.
					</p>
				{:else}
					<p class="text-sm font-bold text-[#1C1917]">
						🏆 Tuyệt đối 100%! Bạn không mắc lỗi câu nào trong đề thi này.
					</p>
				{/if}
			</div>

			<div class="flex shrink-0 flex-wrap items-center gap-2">
				{#if ghostPushedCount > 0}
					<a
						href={resolve('/study')}
						class="inline-flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-surface px-3.5 py-2 text-xs font-bold text-[#1C1917] hover:bg-bg-subtle"
					>
						<BookOpen class="h-3.5 w-3.5" />
						<span>Ôn Ghost FSRS</span>
					</a>
				{/if}
				<button
					type="button"
					onclick={onRetakeExam}
					class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs font-bold text-[#1C1917] hover:bg-brand-yellow-hover cursor-pointer"
				>
					<RotateCcw class="h-3.5 w-3.5 text-[#1C1917]" />
					<span>Làm lại đề này</span>
				</button>
			</div>
		</div>
	</section>

	<!-- 2. Bảng Giải Thích Chi Tiết & Hỏi Duro AI Từng Câu -->
	<section class="space-y-4" aria-label="Lời giải chi tiết từng câu hỏi">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<h2 class="text-lg sm:text-xl font-bold text-text-primary">
				Lời Giải Chi Tiết & Phân Tích Bẫy ({allFlattened.length} câu)
			</h2>

			<div class="flex flex-wrap items-center gap-1.5">
				<button
					type="button"
					onclick={() => (filter = 'all')}
					class="rounded-xl px-3 py-1.5 text-xs font-bold border cursor-pointer {filter === 'all'
						? 'bg-brand-yellow border-brand-yellow text-[#1C1917]'
						: 'bg-bg-surface border-border-default text-text-secondary hover:text-text-primary'}"
				>
					Tất cả ({allFlattened.length})
				</button>
				<button
					type="button"
					onclick={() => (filter = 'wrong')}
					class="rounded-xl px-3 py-1.5 text-xs font-bold border cursor-pointer {filter === 'wrong'
						? 'bg-error-bg border-error-fg text-error-fg'
						: 'bg-bg-surface border-border-default text-text-secondary hover:text-text-primary'}"
				>
					Câu làm sai / trống ({evaluation.wrongCount + evaluation.unansweredCount})
				</button>
				{#if flaggedIds.length > 0}
					<button
						type="button"
						onclick={() => (filter = 'flagged')}
						class="rounded-xl px-3 py-1.5 text-xs font-bold border cursor-pointer {filter ===
						'flagged'
							? 'bg-warning-bg border-warning-fg text-warning-fg'
							: 'bg-bg-surface border-border-default text-text-secondary hover:text-text-primary'}"
					>
						Đã cắm cờ 🚩 ({flaggedIds.length})
					</button>
				{/if}
			</div>
		</div>

		{#each filteredItems as { section, question } (question.id)}
			{@const userPicked = answersMap[question.id]}
			{@const isCorrect = userPicked === question.correctOptionId}
			{@const isSaved = Boolean(savedQuestions[question.id])}

			<article
				class="rounded-2xl border border-border-default bg-bg-surface p-5 sm:p-6 shadow-[var(--shadow-card)] space-y-4"
			>
				<!-- Question Header -->
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="flex flex-wrap items-center gap-2">
						<span class="rounded-xl bg-bg-subtle px-2.5 py-1 text-xs font-bold text-text-primary border border-border-default">
							Câu {question.number}
						</span>
						<span class="text-xs font-semibold text-text-secondary">
							{section.titleVi} · {getSkillTypeLabelVi(question.skillType)}
						</span>
					</div>

					{#if isCorrect}
						<span
							class="inline-flex items-center gap-1 rounded-full bg-success-bg px-3 py-1 text-xs font-bold text-success-fg"
						>
							<CheckCircle2 class="h-3.5 w-3.5" />
							Chính xác (+{question.points}đ raw)
						</span>
					{:else}
						<span
							class="inline-flex items-center gap-1 rounded-full bg-error-bg px-3 py-1 text-xs font-bold text-error-fg"
						>
							<CircleX class="h-3.5 w-3.5" />
							{userPicked ? `Chọn ${userPicked} · Đúng là ${question.correctOptionId}` : `Bỏ trống · Đúng là ${question.correctOptionId}`}
						</span>
					{/if}
				</div>

				<!-- Đoạn văn Dokkai (nếu có) -->
				{#if question.passageRuby}
					<div class="rounded-xl border border-border-default bg-[#FFFDF7] p-4 space-y-2">
						<div class="flex items-center justify-between">
							<span class="text-xs font-bold text-text-secondary">📖 Đoạn văn Dokkai</span>
							<button
								type="button"
								onclick={() =>
									(expandedPassages = {
										...expandedPassages,
										[question.id]: !expandedPassages[question.id]
									})}
								class="text-xs font-semibold text-brand-yellow-active underline cursor-pointer"
							>
								{expandedPassages[question.id] ? 'Thu gọn đoạn văn' : 'Xem toàn bộ đoạn văn'}
							</button>
						</div>
						<div class={expandedPassages[question.id] ? '' : 'line-clamp-3'}>
							<p class="jp-prose-ruby font-jp text-sm sm:text-base leading-[2.05] text-text-primary">
								<StreamingRubyText text={question.passageRuby} class="jp-prose-ruby leading-[2.05]" />
							</p>
						</div>
					</div>
				{/if}

				<!-- Audio & Mở khóa Transcript cho câu Choukai -->
				{#if question.skillType === 'choukai' && (question.transcriptRuby || question.audioUrl)}
					<ChoukaiAudioPlayer
						questionId={`review-${question.id}`}
						transcriptRuby={question.transcriptRuby}
						audioUrl={question.audioUrl}
						isSubmitted={true}
					/>
				{/if}

				<!-- Câu hỏi -->
				<p class="jp-prose-ruby font-jp text-base sm:text-lg font-bold text-text-primary leading-[2.05]">
					<StreamingRubyText text={question.promptRuby} class="jp-prose-ruby leading-[2.05]" />
				</p>

				<!-- Danh sách đáp án đối chiếu Đúng / Sai -->
				<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
					{#each question.options as opt (opt.id)}
						{@const isRightOpt = opt.id === question.correctOptionId}
						{@const isUserWrongOpt = userPicked === opt.id && !isRightOpt}

						<div
							class="flex items-start gap-2.5 rounded-xl border p-3 text-sm {isRightOpt
								? 'bg-success-bg/70 border-success-fg text-text-primary'
								: isUserWrongOpt
									? 'bg-error-bg/70 border-error-fg text-text-primary'
									: 'bg-bg-canvas border-border-default text-text-secondary'}"
						>
							<span
								class="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-bold {isRightOpt
									? 'bg-success-fg text-[#FFFFFF]'
									: isUserWrongOpt
										? 'bg-error-fg text-[#FFFFFF]'
										: 'bg-bg-subtle text-text-secondary border border-border-default'}"
							>
								{opt.id}
							</span>
							<div class="min-w-0 flex-1">
								<p class="jp-prose-ruby font-jp leading-[2.05] text-text-primary">
									<StreamingRubyText text={opt.textRuby} class="jp-prose-ruby leading-[2.05]" />
								</p>
								{#if isRightOpt}
									<span class="text-[11px] font-bold text-success-fg">✓ Đáp án đúng</span>
								{:else if isUserWrongOpt}
									<span class="text-[11px] font-bold text-error-fg">✗ Đáp án bạn đã chọn</span>
								{/if}
							</div>
						</div>
					{/each}
				</div>

				<!-- Lời giải chi tiết tiếng Việt + Nút Hỏi Duro AI vì sao sai -->
				<div class="rounded-xl border border-border-default bg-bg-subtle p-4 space-y-3">
					<div class="space-y-1">
						<p class="text-xs font-bold uppercase tracking-wide text-brand-yellow-active">
							Giải thích chi tiết tiếng Việt
						</p>
						<p class="text-sm text-text-primary leading-relaxed">
							{question.explanationVi}
						</p>
					</div>

					<div class="flex flex-wrap items-center gap-2 pt-1">
						<button
							type="button"
							onclick={() => handleAskAiWhyWrong(question)}
							class="inline-flex items-center gap-1.5 rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3.5 py-2 text-xs font-bold text-[#1C1917] hover:bg-brand-yellow transition-colors cursor-pointer"
						>
							<Sparkles class="h-3.5 w-3.5 text-[#1C1917]" />
							<span>
								{isCorrect
									? '✨ Hỏi Duro AI mở rộng kiến thức câu này'
									: '✨ Hỏi Duro AI vì sao đáp án của tôi sai'}
							</span>
						</button>

						<button
							type="button"
							onclick={() => void handleSaveQuestionKnowledge(question)}
							class="inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-surface px-3 py-2 text-xs font-semibold text-text-primary hover:bg-bg-yellow-tint cursor-pointer"
						>
							{#if isSaved}
								<Check class="h-3.5 w-3.5 text-success-fg" />
								<span class="text-success-fg">Đã lưu vào Sổ tay FSRS</span>
							{:else}
								<Star class="h-3.5 w-3.5 text-brand-yellow-active" />
								<span>Lưu mục này vào Sổ tay FSRS</span>
							{/if}
						</button>
					</div>
				</div>
			</article>
		{/each}
	</section>
</div>
