<script lang="ts">
	import { untrack } from 'svelte';
	import { browser } from '$app/environment';
	import { beforeNavigate, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		Flag,
		ChevronLeft,
		ChevronRight,
		Play,
		AlertTriangle,
		CheckCircle2,
		X,
		Zap,
		Lock,
		Sparkles
	} from '@lucide/svelte';
	import StreamingRubyText from '$components/ai/StreamingRubyText.svelte';
	import ChoukaiAudioPlayer from '$components/jlpt/ChoukaiAudioPlayer.svelte';
	import DokkaiSplitPane from '$components/jlpt/DokkaiSplitPane.svelte';
	import JlptQuestionPalette from '$components/jlpt/JlptQuestionPalette.svelte';
	import JlptResultReview from '$components/jlpt/JlptResultReview.svelte';
	import JlptTimerHeader from '$components/jlpt/JlptTimerHeader.svelte';
	import {
		autoSaveJlptAttemptNow,
		loadOrCreateExamAttempt,
		startFreshExamAttempt,
		submitExamAttemptAndRecordGhosts,
		type JlptAttemptRecord
	} from '$components/jlpt/jlpt-attempt.svelte';
	import {
		evaluateJlptAttempt,
		FALLBACK_JLPT_EXAMS,
		fetchJlptExamById,
		flattenExamQuestions,
		getFreeSampleJlptExamIds,
		getSkillTypeLabelVi,
		type EvaluatedExamResult
	} from '$components/jlpt/jlpt-data';
	import { entitlements } from '$runes/entitlements.svelte';
	import { quickLookup } from '$runes/quick-lookup.svelte';
	import type { JlptExam } from '$types/contracts';

	const examId = $derived(page.params.examId ?? '');
	const queryMode = $derived(page.url.searchParams.get('mode'));

	let remoteExam = $state<JlptExam | null>(null);
	let isFetchingExam = $state(false);

	const localExam = $derived(FALLBACK_JLPT_EXAMS.find((e) => e.id === examId) ?? null);
	const activeExam = $derived<JlptExam | null>(
		remoteExam && remoteExam.id === examId ? remoteExam : localExam
	);

	const freeSampleExamIds = $derived(getFreeSampleJlptExamIds(FALLBACK_JLPT_EXAMS));
	const isLockedProExam = $derived(
		Boolean(
			activeExam &&
				entitlements.showBillingUI &&
				!entitlements.can('jlptAllExams') &&
				!freeSampleExamIds.has(activeExam.id)
		)
	);

	const allFlattened = $derived(activeExam ? flattenExamQuestions(activeExam) : []);

	let attempt = $state<JlptAttemptRecord | null>(null);
	let restoredBanner = $state(false);
	let lastSavedLabel = $state('Tự động lưu tức thì');
	let showPaletteMobile = $state(false);
	let showSubmitConfirmModal = $state(false);
	let isSubmitting = $state(false);
	let submittedEvaluation = $state<EvaluatedExamResult | null>(null);
	let ghostPushedCount = $state(0);

	// Exam Focus Mode: tạm tắt QuickLookup và gắn data-jlpt-exam-active="true" khi đang làm bài
	$effect(() => {
		if (!browser) return;
		const isInProgressExam = Boolean(
			activeExam && attempt && attempt.status === 'in_progress' && !isLockedProExam
		);
		if (isInProgressExam) {
			quickLookup.setSuppressed(true);
			document.documentElement.dataset.jlptExamActive = 'true';
		} else {
			quickLookup.setSuppressed(false);
			delete document.documentElement.dataset.jlptExamActive;
		}
		return () => {
			quickLookup.setSuppressed(false);
			delete document.documentElement.dataset.jlptExamActive;
		};
	});

	// Đẩy Auto-save tức thì trước khi điều hướng rời phòng thi để không mất giây đếm ngược / đáp án mới chọn
	beforeNavigate(() => {
		const latest = untrack(() => attempt);
		if (latest && latest.status === 'in_progress' && !untrack(() => isSubmitting)) {
			void autoSaveJlptAttemptNow(latest);
		}
	});

	// Tải cấu trúc đề từ API (kèm fallback tức thì) & khôi phục phiên Auto-save từ duroDb.jlptExamAttempts
	$effect(() => {
		if (!examId) return;
		const targetExamId = examId;
		const targetMode = queryMode;
		const ctrl = new AbortController();

		if (!localExam && browser) {
			isFetchingExam = true;
		}

		const initForExam = async (resolvedExam: JlptExam) => {
			if (ctrl.signal.aborted) return;
			if (targetMode === 'retake') {
				const fresh = await startFreshExamAttempt(resolvedExam);
				if (ctrl.signal.aborted) return;
				attempt = fresh;
				restoredBanner = false;
				submittedEvaluation = null;
				ghostPushedCount = 0;
				if (browser) {
					replaceState(resolve(`/jlpt/${resolvedExam.id}`), {});
				}
				return;
			}

			const { attempt: loaded, restoredFromInProgress } = await loadOrCreateExamAttempt(
				resolvedExam,
				targetMode === 'review'
			);
			if (ctrl.signal.aborted) return;
			attempt = loaded;
			restoredBanner = restoredFromInProgress && Object.keys(loaded.answersMap).length > 0;
			if (loaded.status === 'completed') {
				submittedEvaluation = evaluateJlptAttempt(resolvedExam, loaded.answersMap);
				ghostPushedCount = loaded.ghostPushedCount ?? 0;
			} else {
				submittedEvaluation = null;
				ghostPushedCount = 0;
			}
		};

		if (localExam && !browser) {
			void initForExam(localExam);
		} else if (browser) {
			const cachedRemote = untrack(() => remoteExam);
			if (cachedRemote && cachedRemote.id === targetExamId) {
				isFetchingExam = false;
				void initForExam(cachedRemote);
			} else {
				void untrack(() => fetchJlptExamById(targetExamId, fetch, ctrl.signal)).then((fetched) => {
					if (ctrl.signal.aborted) return;
					isFetchingExam = false;
					if (fetched) {
						remoteExam = fetched;
						void initForExam(fetched);
					}
				});
			}
		}

		return () => ctrl.abort();
	});

	// Đồng hồ đếm ngược neo theo Date.now() (chống trôi giờ khi tab ẩn) + Auto-save chuẩn xác mỗi >= 3.000ms
	const activeExamId = $derived(activeExam?.id ?? null);
	const activeAttemptId = $derived(attempt?.id ?? null);
	const activeAttemptStatus = $derived(attempt?.status ?? null);
	const activeAttemptPaused = $derived(Boolean(attempt?.isPaused));

	$effect(() => {
		if (
			!browser ||
			!activeExamId ||
			isLockedProExam ||
			!activeAttemptId ||
			activeAttemptStatus !== 'in_progress' ||
			activeAttemptPaused ||
			isSubmitting
		) {
			return;
		}

		const initialRemaining = untrack(() => attempt?.remainingSeconds ?? 0);
		const deadlineMs = Date.now() + initialRemaining * 1000;
		let lastSavedAtMs = Date.now();

		const syncWallClock = () => {
			const cur = untrack(() => attempt);
			if (!cur || cur.status !== 'in_progress' || cur.isPaused || untrack(() => isSubmitting)) {
				return;
			}
			const nextRemaining = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));
			if (nextRemaining !== cur.remainingSeconds) {
				attempt = {
					...cur,
					remainingSeconds: nextRemaining
				};
			}

			if (nextRemaining === 0) {
				clearInterval(interval);
				void handleFinalSubmit();
				return;
			}

			if (Date.now() - lastSavedAtMs >= 3000) {
				lastSavedAtMs = Date.now();
				const latest = untrack(() => attempt);
				if (latest && latest.status === 'in_progress' && !untrack(() => isSubmitting)) {
					void persistAttemptQuietly(latest);
				}
			}
		};

		const interval = setInterval(syncWallClock, 500);

		const handleVisibilityOrUnload = () => {
			syncWallClock();
			const latest = untrack(() => attempt);
			if (latest && latest.status === 'in_progress' && !untrack(() => isSubmitting)) {
				void autoSaveJlptAttemptNow(latest);
			}
		};

		document.addEventListener('visibilitychange', handleVisibilityOrUnload);
		window.addEventListener('pagehide', handleVisibilityOrUnload);

		return () => {
			clearInterval(interval);
			document.removeEventListener('visibilitychange', handleVisibilityOrUnload);
			window.removeEventListener('pagehide', handleVisibilityOrUnload);
		};
	});

	// Phím tắt làm bài nhanh chuẩn CBT (1..4 / A..D chọn đáp án, Mũi tên Trái/Phải chuyển câu, F cắm cờ)
	$effect(() => {
		if (!browser) return;
		const onKeyDown = (e: KeyboardEvent) => {
			if (
				!attempt ||
				attempt.status !== 'in_progress' ||
				attempt.isPaused ||
				showSubmitConfirmModal ||
				isSubmitting
			) {
				return;
			}
			const target = e.target as HTMLElement | null;
			if (
				target &&
				(target.tagName === 'INPUT' ||
					target.tagName === 'TEXTAREA' ||
					target.isContentEditable)
			) {
				return;
			}
			if (e.ctrlKey || e.metaKey || e.altKey) return;

			const currentItem = currentQuestionEntry;
			if (!currentItem) return;

			const keyUpper = e.key.toUpperCase();
			if (keyUpper === '1' || keyUpper === 'A') {
				const opt = currentItem.question.options[0];
				if (opt) void handleSelectOption(currentItem.question.id, opt.id);
			} else if (keyUpper === '2' || keyUpper === 'B') {
				const opt = currentItem.question.options[1];
				if (opt) void handleSelectOption(currentItem.question.id, opt.id);
			} else if (keyUpper === '3' || keyUpper === 'C') {
				const opt = currentItem.question.options[2];
				if (opt) void handleSelectOption(currentItem.question.id, opt.id);
			} else if (keyUpper === '4' || keyUpper === 'D') {
				const opt = currentItem.question.options[3];
				if (opt) void handleSelectOption(currentItem.question.id, opt.id);
			} else if (keyUpper === 'F') {
				e.preventDefault();
				void handleToggleFlag();
			} else if (e.key === 'ArrowRight') {
				handleNextQuestion();
			} else if (e.key === 'ArrowLeft') {
				handlePrevQuestion();
			}
		};

		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	});

	const currentQuestionEntry = $derived.by(() => {
		if (allFlattened.length === 0) return null;
		const currentId = attempt?.currentQuestionId;
		if (currentId) {
			const found = allFlattened.find((x) => x.question.id === currentId);
			if (found) return found;
		}
		return allFlattened[0];
	});

	const answeredCount = $derived(
		attempt ? Object.keys(attempt.answersMap).length : 0
	);
	const unansweredCount = $derived(
		Math.max(0, allFlattened.length - answeredCount)
	);
	const flaggedIds = $derived(attempt?.flaggedQuestionIds ?? []);
	const isCurrentFlagged = $derived(
		currentQuestionEntry ? flaggedIds.includes(currentQuestionEntry.question.id) : false
	);
	const isDokkaiSplitView = $derived(
		Boolean(
			currentQuestionEntry &&
				(currentQuestionEntry.question.skillType === 'dokkai' ||
					currentQuestionEntry.question.passageRuby)
		)
	);

	async function persistAttemptQuietly(nextRecord: JlptAttemptRecord) {
		if (isSubmitting || nextRecord.status !== 'in_progress') return;
		const saved = await autoSaveJlptAttemptNow(nextRecord);
		if (saved.status !== 'in_progress') return;
		const now = new Date(saved.updatedAt);
		const hh = String(now.getHours()).padStart(2, '0');
		const mm = String(now.getMinutes()).padStart(2, '0');
		const ss = String(now.getSeconds()).padStart(2, '0');
		lastSavedLabel = `Đã lưu tự động ${hh}:${mm}:${ss}`;
	}

	async function handleSelectOption(questionId: string, optionId: string) {
		if (!attempt || attempt.status !== 'in_progress' || isSubmitting) return;
		const nextAnswers = {
			...attempt.answersMap,
			[questionId]: optionId
		};
		const nextAttempt: JlptAttemptRecord = {
			...attempt,
			answersMap: nextAnswers,
			currentQuestionId: questionId
		};
		attempt = nextAttempt;
		await persistAttemptQuietly(nextAttempt);
	}

	async function handleToggleFlag() {
		if (!attempt || !currentQuestionEntry || attempt.status !== 'in_progress' || isSubmitting) {
			return;
		}
		const qId = currentQuestionEntry.question.id;
		const exists = attempt.flaggedQuestionIds.includes(qId);
		const nextFlags = exists
			? attempt.flaggedQuestionIds.filter((id) => id !== qId)
			: [...attempt.flaggedQuestionIds, qId];
		const nextAttempt: JlptAttemptRecord = {
			...attempt,
			flaggedQuestionIds: nextFlags
		};
		attempt = nextAttempt;
		await persistAttemptQuietly(nextAttempt);
	}

	function handleJumpToQuestion(questionId: string) {
		if (!attempt || attempt.status !== 'in_progress' || isSubmitting) return;
		const nextAttempt: JlptAttemptRecord = {
			...attempt,
			currentQuestionId: questionId
		};
		attempt = nextAttempt;
		showPaletteMobile = false;
		void persistAttemptQuietly(nextAttempt);
	}

	function handleSelectSection(sectionIdx: number) {
		if (!activeExam) return;
		const firstInSec = activeExam.sections[sectionIdx]?.questions[0];
		if (firstInSec) {
			handleJumpToQuestion(firstInSec.id);
		}
	}

	function handlePrevQuestion() {
		if (!currentQuestionEntry || currentQuestionEntry.flatIndex <= 0) return;
		const prev = allFlattened[currentQuestionEntry.flatIndex - 1];
		if (prev) handleJumpToQuestion(prev.question.id);
	}

	function handleNextQuestion() {
		if (!currentQuestionEntry || currentQuestionEntry.flatIndex >= allFlattened.length - 1) return;
		const next = allFlattened[currentQuestionEntry.flatIndex + 1];
		if (next) handleJumpToQuestion(next.question.id);
	}

	async function handleTogglePause() {
		if (!attempt || attempt.status !== 'in_progress' || isSubmitting) return;
		const nextAttempt: JlptAttemptRecord = {
			...attempt,
			isPaused: !attempt.isPaused
		};
		attempt = nextAttempt;
		await persistAttemptQuietly(nextAttempt);
	}

	async function handleFinalSubmit() {
		if (!activeExam || !attempt || attempt.status === 'completed' || isSubmitting) return;
		isSubmitting = true;
		showSubmitConfirmModal = false;
		try {
			const result = await submitExamAttemptAndRecordGhosts(activeExam, attempt);
			attempt = result.completedAttempt;
			submittedEvaluation = result.evaluation;
			ghostPushedCount = result.ghostPushedCount;
			if (browser) {
				window.scrollTo({ top: 0, behavior: 'smooth' });
			}
		} finally {
			isSubmitting = false;
		}
	}

	async function handleRetakeExam() {
		if (!activeExam || isSubmitting) return;
		const fresh = await startFreshExamAttempt(activeExam);
		attempt = fresh;
		submittedEvaluation = null;
		ghostPushedCount = 0;
		restoredBanner = false;
		if (browser) {
			replaceState(resolve(`/jlpt/${activeExam.id}`), {});
			window.scrollTo({ top: 0, behavior: 'smooth' });
		}
	}
</script>

<svelte:head>
	<title>
		{activeExam ? `${activeExam.titleVi} · Phòng Thi CBT Duro` : 'Phòng Thi Thử JLPT CBT · Duro'}
	</title>
</svelte:head>

<div class="mx-auto max-w-[1360px] px-4 py-4 sm:px-6 space-y-5">
	{#if activeExam && isLockedProExam}
		<div class="flex items-center justify-between">
			<a
				href={resolve('/jlpt')}
				class="inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-surface px-3.5 py-2 text-xs sm:text-sm font-semibold text-text-primary hover:bg-bg-yellow-tint"
			>
				<ChevronLeft class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				<span>Danh sách đề thi JLPT & JFT-Basic</span>
			</a>
		</div>

		<section
			class="mx-auto max-w-xl rounded-2xl border border-brand-yellow bg-bg-surface p-6 text-center shadow-[var(--shadow-card)] sm:p-8 space-y-4"
		>
			<div
				class="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-brand-yellow bg-bg-yellow-soft text-text-on-yellow"
			>
				<Lock class="h-6 w-6 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
			</div>
			<div class="space-y-1.5">
				<span
					class="inline-flex items-center rounded-full bg-brand-yellow px-2.5 py-0.5 text-[11px] font-extrabold text-text-on-yellow"
				>
					DURO PRO · {activeExam.examType === 'JFT_BASIC' ? 'JFT-Basic A2' : `JLPT ${activeExam.level}`}
				</span>
				<h1 class="text-xl font-bold text-text-primary">{activeExam.titleVi}</h1>
			</div>
			<p class="text-xs sm:text-sm leading-relaxed text-text-secondary">
				Gói miễn phí bao gồm 1 đề thi thử đầy đủ cho mỗi cấp độ (N5–N1 & JFT-Basic A2). Nâng cấp Duro Pro để mở khóa không giới hạn toàn bộ bộ đề CBT bấm giờ.
			</p>
			<div class="flex flex-wrap items-center justify-center gap-2.5 pt-1">
				<a
					href={resolve('/jlpt')}
					class="inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-canvas px-4 py-2.5 text-xs sm:text-sm font-semibold text-text-primary hover:bg-bg-subtle"
				>
					<ChevronLeft class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
					<span>Chọn đề miễn phí</span>
				</a>
				<button
					type="button"
					onclick={() =>
						entitlements.openUpgradeModal({
							feature: 'jlptAllExams',
							titleVi: 'Mở khóa toàn bộ kho đề thi thử JLPT CBT',
							descVi: `Nâng cấp Duro Pro để thi thử "${activeExam.titleVi}" cùng trọn bộ đề N5–N1 & JFT-Basic A2.`
						})}
					class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2.5 text-xs sm:text-sm font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
				>
					<Sparkles class="h-4 w-4 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
					<span>Nâng cấp Duro Pro</span>
				</button>
			</div>
		</section>
	{:else if activeExam && attempt}
		{#if attempt.status === 'completed' && submittedEvaluation}
			<!-- CHẾ ĐỘ SAU KHI NỘP BÀI: Bảng điểm, Điểm liệt, Ghost Reviews & Giải thích AI -->
			<div class="flex items-center justify-between">
				<a
					href={resolve('/jlpt')}
					class="inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-surface px-3.5 py-2 text-xs sm:text-sm font-semibold text-text-primary hover:bg-bg-yellow-tint"
				>
					<ChevronLeft class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
					<span>Danh sách đề thi JLPT & JFT-Basic</span>
				</a>
			</div>

			<JlptResultReview
				exam={activeExam}
				answersMap={attempt.answersMap}
				{flaggedIds}
				evaluation={submittedEvaluation}
				{ghostPushedCount}
				onRetakeExam={() => void handleRetakeExam()}
			/>
		{:else if currentQuestionEntry}
			<!-- CHẾ ĐỘ ĐANG LÀM BÀI THI CBT BẤM GIỜ -->
			<JlptTimerHeader
				exam={activeExam}
				activeSectionIndex={currentQuestionEntry.sectionIndex}
				remainingSeconds={attempt.remainingSeconds}
				isPaused={attempt.isPaused}
				{answeredCount}
				totalQuestions={allFlattened.length}
				flaggedCount={flaggedIds.length}
				{lastSavedLabel}
				isPaletteOpenMobile={showPaletteMobile}
				onSelectSection={handleSelectSection}
				onTogglePause={() => void handleTogglePause()}
				onTogglePaletteMobile={() => (showPaletteMobile = !showPaletteMobile)}
				onRequestSubmit={() => (showSubmitConfirmModal = true)}
			/>

			<!-- Thông báo đã khôi phục Auto-save khi người học bấm F5 tải lại trang -->
			{#if restoredBanner}
				<div
					role="status"
					class="flex items-center justify-between gap-3 rounded-xl border border-brand-yellow bg-bg-yellow-tint px-4 py-2.5 text-xs sm:text-sm font-semibold text-text-on-yellow"
				>
					<span class="inline-flex items-center gap-2">
						<Zap class="h-4 w-4 shrink-0 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
						<span>
							Đã khôi phục bài thi đang làm dở từ Auto-save: tiếp tục ngay tại <strong>Câu {currentQuestionEntry.question.number}</strong> với nguyên vẹn đáp án & số giây còn lại!
						</span>
					</span>
					<button
						type="button"
						onclick={() => (restoredBanner = false)}
						aria-label="Đóng thông báo khôi phục"
						class="rounded-lg p-1 text-text-on-yellow hover:bg-brand-yellow/30 cursor-pointer"
					>
						<X class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
					</button>
				</div>
			{/if}

			<!-- Mobile/Tablet Collapsible Question Palette -->
			{#if showPaletteMobile}
				<div class="xl:hidden">
					<JlptQuestionPalette
						exam={activeExam}
						currentQuestionId={currentQuestionEntry.question.id}
						answersMap={attempt.answersMap}
						{flaggedIds}
						onJumpToQuestion={handleJumpToQuestion}
						onRequestSubmit={() => {
							showPaletteMobile = false;
							showSubmitConfirmModal = true;
						}}
					/>
				</div>
			{/if}

			<!-- Màn che khi Tạm dừng đồng hồ đếm ngược -->
			{#if attempt.isPaused}
				<div
					class="rounded-2xl border border-brand-yellow bg-bg-surface p-10 text-center shadow-[var(--shadow-card)] space-y-4"
				>
					<div
						class="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-bg-yellow-soft border border-brand-yellow text-text-on-yellow"
					>
						<Play class="h-7 w-7 fill-current text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
					</div>
					<h2 class="text-xl font-bold text-text-primary">
						Phòng thi CBT đang Tạm dừng
					</h2>
					<p class="mx-auto max-w-md text-sm text-text-secondary">
						Đồng hồ đếm ngược đã dừng và toàn bộ <strong>{answeredCount}/{allFlattened.length} đáp án</strong> của bạn đã được lưu an toàn vào bộ nhớ trình duyệt.
					</p>
					<div class="pt-2">
						<button
							type="button"
							onclick={() => void handleTogglePause()}
							class="inline-flex items-center gap-2 rounded-xl bg-brand-yellow px-5 py-2.5 text-sm font-bold text-text-on-yellow hover:bg-brand-yellow-hover cursor-pointer"
						>
							<Play class="h-4 w-4 fill-current text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
							<span>Tiếp tục làm bài ngay</span>
						</button>
					</div>
				</div>
			{:else}
				<!-- Workspace Chính + Cột Question Palette Desktop -->
				<div class="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
					<div class="xl:col-span-9">
						{#if isDokkaiSplitView}
							<!-- GIAO DIỆN SPLIT-PANE 2 CỘT CHO BÀI ĐỌC HIỂU DÀI (DOKKAI) -->
							<DokkaiSplitPane
								question={currentQuestionEntry.question}
								selectedOptionId={attempt.answersMap[currentQuestionEntry.question.id]}
								isFlagged={isCurrentFlagged}
								canGoPrev={currentQuestionEntry.flatIndex > 0}
								canGoNext={currentQuestionEntry.flatIndex < allFlattened.length - 1}
								{isSubmitting}
								onSelectOption={(optId) =>
									void handleSelectOption(currentQuestionEntry.question.id, optId)}
								onToggleFlag={() => void handleToggleFlag()}
								onPrev={handlePrevQuestion}
								onNext={handleNextQuestion}
								onRequestSubmit={() => (showSubmitConfirmModal = true)}
							/>
						{:else}
							<!-- GIAO DIỆN TỪ VỰNG (MOJI_GOI) · NGỮ PHÁP (BUNPOU) · NGHE HIỂU (CHOUKAI) -->
							{@const q = currentQuestionEntry.question}
							{@const selectedOpt = attempt.answersMap[q.id]}

							<section
								aria-label="Khung câu hỏi CBT Câu {q.number}"
								class="rounded-2xl border border-border-default bg-bg-surface p-5 sm:p-7 shadow-[var(--shadow-card)] space-y-6"
							>
								<div class="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-border-default">
									<div class="flex flex-wrap items-center gap-2.5">
										<span class="rounded-xl bg-brand-yellow px-3.5 py-1 text-xs sm:text-sm font-bold text-text-on-yellow">
											Câu {q.number} / {allFlattened.length}
										</span>
										<span class="rounded-full bg-bg-subtle px-3 py-1 text-xs font-semibold text-text-secondary border border-border-default">
											{getSkillTypeLabelVi(q.skillType)}
										</span>
									</div>

									<button
										type="button"
										onclick={() => void handleToggleFlag()}
										aria-pressed={isCurrentFlagged}
										class="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer {isCurrentFlagged
											? 'bg-bg-yellow-soft border-brand-yellow text-text-on-yellow'
											: 'bg-bg-canvas border-border-default text-text-secondary hover:text-text-primary'}"
									>
										<Flag class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
										<span>{isCurrentFlagged ? 'Đã cắm cờ Xem lại' : 'Cắm cờ Xem lại'}</span>
									</button>
								</div>

								<!-- Trình phát Audio Choukai (khóa Transcript trong lúc thi) -->
								{#if q.skillType === 'choukai'}
									<ChoukaiAudioPlayer
										questionId={q.id}
										transcriptRuby={q.transcriptRuby}
										audioUrl={q.audioUrl}
										isSubmitted={false}
									/>
								{/if}

								<!-- Đề bài tiếng Nhật (line-height: 2.05) -->
								<div class="rounded-2xl bg-bg-canvas border border-border-default p-4 sm:p-5">
									<p class="jp-prose-ruby font-jp text-lg sm:text-xl font-bold text-text-primary leading-[2.05]">
										<StreamingRubyText text={q.promptRuby} class="jp-prose-ruby leading-[2.05]" />
									</p>
								</div>

								<!-- 4 Phương án lựa chọn A / B / C / D -->
								<div role="radiogroup" aria-label="Lựa chọn đáp án Câu {q.number}" class="grid grid-cols-1 sm:grid-cols-2 gap-3">
									{#each q.options as opt (opt.id)}
										{@const isPicked = selectedOpt === opt.id}
										<button
											type="button"
											role="radio"
											aria-checked={isPicked}
											onclick={() => void handleSelectOption(q.id, opt.id)}
											class="flex items-start gap-3 rounded-xl border p-4 text-left transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-brand-yellow {isPicked
												? 'bg-bg-yellow-soft border-brand-yellow text-text-on-yellow shadow-xs'
												: 'bg-bg-canvas border-border-default text-text-primary hover:border-border-strong hover:bg-bg-subtle'}"
										>
											<span
												class="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border text-xs font-bold {isPicked
													? 'bg-brand-yellow border-brand-yellow text-text-on-yellow'
													: 'bg-bg-surface border-border-default text-text-secondary'}"
											>
												{opt.id}
											</span>
											<span class="jp-prose-ruby font-jp text-base leading-[2.05] text-text-primary">
												<StreamingRubyText text={opt.textRuby} class="jp-prose-ruby leading-[2.05]" />
											</span>
										</button>
									{/each}
								</div>

								<!-- Điều hướng Câu trước / Câu tiếp -->
								<div class="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-border-default">
									<button
										type="button"
										onclick={handlePrevQuestion}
										disabled={currentQuestionEntry.flatIndex <= 0}
										class="inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-canvas px-4 py-2.5 text-xs sm:text-sm font-semibold text-text-primary hover:bg-bg-subtle disabled:opacity-40 cursor-pointer"
									>
										<ChevronLeft class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
										<span>Câu trước</span>
									</button>

									<span class="hidden sm:inline text-xs text-text-muted">
										Phím tắt: <strong>1–4</strong> hoặc <strong>A–D</strong> chọn nhanh · <strong>F</strong> cắm cờ · <strong>← / →</strong> chuyển câu
									</span>

									{#if currentQuestionEntry.flatIndex < allFlattened.length - 1}
										<button
											type="button"
											onclick={handleNextQuestion}
											class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2.5 text-xs sm:text-sm font-bold text-text-on-yellow hover:bg-brand-yellow-hover cursor-pointer"
										>
											<span>Câu tiếp theo</span>
											<ChevronRight class="h-4 w-4 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
										</button>
									{:else}
										<button
											type="button"
											onclick={() => (showSubmitConfirmModal = true)}
											disabled={isSubmitting}
											class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2.5 text-xs sm:text-sm font-bold text-text-on-yellow hover:bg-brand-yellow-hover disabled:opacity-60 cursor-pointer"
										>
											<CheckCircle2 class="h-4 w-4 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
											<span>Kiểm tra & Nộp bài</span>
										</button>
									{/if}
								</div>
							</section>
						{/if}
					</div>

					<!-- Cột phải Desktop (3/12): Question Palette nhảy câu tự do -->
					<div class="hidden xl:block xl:col-span-3 sticky top-32">
						<JlptQuestionPalette
							exam={activeExam}
							currentQuestionId={currentQuestionEntry.question.id}
							answersMap={attempt.answersMap}
							{flaggedIds}
							onJumpToQuestion={handleJumpToQuestion}
							onRequestSubmit={() => (showSubmitConfirmModal = true)}
						/>
					</div>
				</div>
			{/if}
		{/if}
	{:else if isFetchingExam}
		<!-- Warm Skeleton Shimmer -->
		<div
			aria-busy="true"
			class="rounded-2xl border border-border-default bg-bg-surface p-6 space-y-4 animate-pulse"
		>
			<div class="h-12 w-full rounded-xl bg-bg-subtle"></div>
			<div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
				<div class="lg:col-span-8 h-72 rounded-2xl bg-bg-yellow-tint/50"></div>
				<div class="lg:col-span-4 h-72 rounded-2xl bg-bg-subtle"></div>
			</div>
		</div>
	{:else}
		<div
			class="rounded-2xl border border-border-default bg-bg-surface p-8 text-center shadow-[var(--shadow-card)] space-y-3"
		>
			<h1 class="text-xl font-bold text-text-primary">Không tìm thấy đề thi này</h1>
			<p class="text-sm text-text-secondary">
				Mã đề thi <code>{examId}</code> không tồn tại trong kho đề CBT hiện tại.
			</p>
			<div class="pt-2">
				<a
					href={resolve('/jlpt')}
					class="inline-flex items-center gap-2 rounded-xl bg-brand-yellow px-4 py-2.5 text-sm font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
				>
					Quay lại danh sách Đề thi thử JLPT CBT
				</a>
			</div>
		</div>
	{/if}
</div>

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape' && showSubmitConfirmModal && !isSubmitting) {
			showSubmitConfirmModal = false;
		}
	}}
/>

<!-- Hộp thoại xác nhận trước khi Nộp bài -->
{#if showSubmitConfirmModal && activeExam && attempt}
	<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
		<button
			type="button"
			aria-label="Đóng hộp thoại xác nhận nộp bài"
			onclick={() => {
				if (!isSubmitting) showSubmitConfirmModal = false;
			}}
			class="fixed inset-0 bg-text-primary/45 backdrop-blur-xs"
		></button>
		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="submit-exam-modal-title"
			class="relative z-10 w-full max-w-md rounded-2xl border border-border-strong bg-bg-surface p-6 shadow-xl space-y-4"
		>
			<div class="flex items-start justify-between gap-3">
				<h2 id="submit-exam-modal-title" class="text-lg font-bold text-text-primary">
					Xác nhận nộp bài chấm điểm CBT?
				</h2>
				<button
					type="button"
					onclick={() => (showSubmitConfirmModal = false)}
					aria-label="Đóng hộp thoại"
					class="rounded-lg p-1 text-text-secondary hover:bg-bg-subtle cursor-pointer"
				>
					<X class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				</button>
			</div>

			<div class="rounded-xl bg-bg-subtle p-3.5 border border-border-default space-y-1.5 text-sm">
				<p class="text-text-primary">
					• Đã chọn đáp án: <strong>{answeredCount} / {allFlattened.length} câu</strong>
				</p>
				{#if unansweredCount > 0}
					<p class="text-brand-yellow-text font-semibold inline-flex items-center gap-1.5">
						<AlertTriangle class="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
						<span>Còn {unansweredCount} câu chưa chọn đáp án!</span>
					</p>
				{/if}
				{#if flaggedIds.length > 0}
					<p class="text-text-secondary">
						• Đang cắm cờ Xem lại: <strong>{flaggedIds.length} câu</strong>
					</p>
				{/if}
			</div>

			<p class="text-xs text-text-secondary leading-relaxed">
				Sau khi nộp bài, hệ thống sẽ tính tổng điểm, xét ngưỡng điểm liệt từng phần, mở khóa Transcript phần Nghe hiểu Choukai và đẩy các mục Từ vựng / Ngữ pháp làm sai vào <strong>Ghost Reviews FSRS</strong>.
			</p>

			<div class="flex items-center justify-end gap-2.5 pt-2">
				<button
					type="button"
					onclick={() => (showSubmitConfirmModal = false)}
					disabled={isSubmitting}
					class="rounded-xl border border-border-default bg-bg-canvas px-4 py-2 text-xs sm:text-sm font-semibold text-text-primary hover:bg-bg-subtle disabled:opacity-60 cursor-pointer"
				>
					Quay lại kiểm tra
				</button>
				<button
					type="button"
					onclick={() => void handleFinalSubmit()}
					disabled={isSubmitting}
					class="rounded-xl bg-brand-yellow px-4 py-2 text-xs sm:text-sm font-bold text-text-on-yellow hover:bg-brand-yellow-hover disabled:opacity-60 cursor-pointer"
				>
					{isSubmitting ? 'Đang chấm điểm...' : 'Nộp bài & Chấm điểm ngay'}
				</button>
			</div>
		</div>
	</div>
{/if}
