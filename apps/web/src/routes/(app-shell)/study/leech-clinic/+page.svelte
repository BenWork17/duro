<script lang="ts">
	import { resolve } from '$app/paths';
	import { FALLBACK_KANJI, FALLBACK_VOCAB, searchDictionary } from '$api/client';
	import StudyRubyText from '$components/study/StudyRubyText.svelte';
	import StudySubNav from '$components/study/StudySubNav.svelte';
	import { completeLeechClinicCure, KANJI_CHAR_RE, type ErrorBankEntry } from '$db/duro-db';
	import { PHONETIC_SERIES_CLUSTERS } from '$db/phonetic-graph';
	import { aiDrawer } from '$runes/ai-drawer.svelte';
	import { useStudyWorkspaceLive } from '$runes/dexie-live.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import {
		Award,
		CheckCircle2,
		HeartPulse,
		KeyRound,
		Lightbulb,
		PenTool,
		Scale,
		Sparkles,
		Stethoscope,
		Volume2
	} from '@lucide/svelte';

	interface ResolvedContrastTwin {
		headword: string;
		reading?: string;
		meaningVi: string;
		distinctionTipVi: string;
		exampleRuby?: string;
		exampleVi?: string;
	}

	const workspace = useStudyWorkspaceLive();
	const snap = $derived(workspace.current);

	const activeLeeches = $derived(snap.errors.filter((e) => e.isLeech));
	const graduatedCases = $derived(snap.errors.filter((e) => !e.isLeech && e.clinicCompletedAt));

	let selectedErrorId = $state<string | null>(null);
	let cureStep = $state<1 | 2 | 3>(1);
	let mnemonicDraft = $state('');
	let drillAnswer1 = $state<'target' | 'twin' | null>(null);
	let drillAnswer2 = $state<'target' | 'twin' | null>(null);
	let cureSuccessBanner = $state<string | null>(null);
	let curing = $state(false);
	let dictTwinByCaseId = $state<Record<string, ResolvedContrastTwin>>({});

	const currentCase = $derived<ErrorBankEntry | null>(
		activeLeeches.find((e) => e.id === selectedErrorId) ?? activeLeeches[0] ?? null
	);

	const linkedTargetCard = $derived.by(() => {
		if (!currentCase) return null;
		return (
			snap.cards.find(
				(c) =>
					(c.targetType === currentCase.targetType && c.targetId === currentCase.targetId) ||
					c.headword === currentCase.headword
			) ?? null
		);
	});

	// Async dictionary lookup for a real contrast twin when the Leech card has no explicit confusableHint
	$effect(() => {
		const entry = currentCase;
		if (!entry || entry.confusableHint?.headword || dictTwinByCaseId[entry.id]) return;

		const ctrl = new AbortController();
		const querySeed =
			entry.targetType === 'kanji'
				? entry.sinoVi || entry.headword
				: Array.from(entry.headword).find((ch) => KANJI_CHAR_RE.test(ch)) ||
					(entry.reading ?? '').slice(0, 2) ||
					entry.headword;

		void searchDictionary({
			q: querySeed,
			tab: entry.targetType === 'kanji' ? 'kanji' : entry.targetType === 'grammar' ? 'grammar' : 'vocab',
			dir: 'auto',
			limit: 6,
			signal: ctrl.signal
		})
			.then((res) => {
				if (ctrl.signal.aborted) return;
				let found: ResolvedContrastTwin | null = null;
				if (entry.targetType === 'kanji') {
					const alt = (res.kanjiItems ?? []).find((k) => k.char !== entry.headword && k.meaningVi);
					if (alt) {
						found = {
							headword: alt.char,
							reading: [...(alt.onyomi ?? []), ...(alt.kunyomi ?? [])].slice(0, 2).join('・'),
							meaningVi: alt.meaningVi,
							distinctionTipVi: `So sánh bộ thủ: 「${entry.headword}」 (${entry.sinoVi ?? entry.meaningVi}) khác với 「${alt.char}」 (${alt.sinoVietnamese} — ${alt.meaningVi}).`
						};
					}
				} else if (entry.targetType === 'grammar') {
					const alt = (res.grammarItems ?? []).find((g) => g.title !== entry.headword && g.meaningVi);
					if (alt) {
						found = {
							headword: alt.title,
							meaningVi: alt.meaningVi,
							distinctionTipVi: `Tách sắc thái ngữ pháp: 「${entry.headword}」 (${entry.meaningVi}) vs 「${alt.title}」 (${alt.meaningVi}).`,
							exampleRuby: alt.examples?.[0]?.jpRuby,
							exampleVi: alt.examples?.[0]?.viText
						};
					}
				} else {
					const alt = (res.vocabItems ?? []).find(
						(v) => v.kanjiHeadword !== entry.headword && v.sensesVi?.[0]?.glossesVi?.[0]
					);
					if (alt) {
						const gloss = alt.sensesVi[0]!.glossesVi[0]!;
						found = {
							headword: alt.kanjiHeadword,
							reading: alt.kanaReading,
							meaningVi: gloss,
							distinctionTipVi: `Phân biệt mặt chữ và nghĩa: 「${entry.headword}」 (${entry.meaningVi}) ≠ 「${alt.kanjiHeadword}」 (${gloss}).`,
							exampleRuby: alt.sensesVi[0]?.examples?.[0]?.jpRuby,
							exampleVi: alt.sensesVi[0]?.examples?.[0]?.viText
						};
					}
				}
				if (found) {
					dictTwinByCaseId = { ...dictTwinByCaseId, [entry.id]: found };
				}
			})
			.catch(() => {
				// Fallback to local SRS cards / phonetic graph seamlessly
			});

		return () => ctrl.abort();
	});

	// Build a guaranteed real Japanese contrast item for ANY Leech card (never generic placeholder text)
	const resolvedTwin = $derived.by<ResolvedContrastTwin | null>(() => {
		if (!currentCase) return null;

		if (currentCase.confusableHint?.headword) {
			const hint = currentCase.confusableHint;
			const matchingCard = snap.cards.find((c) => c.headword === hint.headword);
			return {
				headword: hint.headword,
				reading: hint.reading || matchingCard?.reading,
				meaningVi: hint.meaningVi,
				distinctionTipVi: hint.distinctionTipVi,
				exampleRuby: matchingCard?.exampleRuby,
				exampleVi: matchingCard?.exampleVi
			};
		}

		// 1. Check same phonetic cluster sibling for Kanji or Kanji-containing words
		const firstKanji = Array.from(currentCase.headword).find((ch) => KANJI_CHAR_RE.test(ch));
		if (firstKanji) {
			const cluster = PHONETIC_SERIES_CLUSTERS.find((cl) =>
				cl.members.some((m) => m.kanji === firstKanji)
			);
			const sibling = cluster?.members.find((m) => m.kanji !== firstKanji);
			if (sibling && currentCase.targetType === 'kanji') {
				return {
					headword: sibling.kanji,
					reading: sibling.onyomi,
					meaningVi: sibling.meaningVi,
					distinctionTipVi: `Cùng thanh phù 「${cluster!.phoneticRoot}」 (${cluster!.primaryOnyomi}) nhưng khác ý phù: 「${sibling.kanji}」 dùng bộ ${sibling.radical} (${sibling.radicalMeaningVi}).`,
					exampleRuby: sibling.coreWords[0]?.ruby,
					exampleVi: sibling.coreWords[0]?.meaningVi
				};
			}
		}

		// 2. Check dictionary async match
		const dictMatch = dictTwinByCaseId[currentCase.id];
		if (dictMatch) return dictMatch;

		// 3. Pick closest real contrast card from learner's SRS deck
		const candidateCards = snap.cards.filter(
			(c) =>
				c.headword !== currentCase.headword &&
				c.meaningVi.trim().toLowerCase() !== currentCase.meaningVi.trim().toLowerCase()
		);
		if (candidateCards.length > 0) {
			const scored = [...candidateCards].sort((a, b) => {
				const score = (card: typeof a) => {
					let s = 0;
					if (card.targetType === currentCase.targetType) s += 5;
					if (card.jlptLevel && card.jlptLevel === currentCase.jlptLevel) s += 3;
					if (
						currentCase.reading &&
						card.reading &&
						card.reading.slice(0, 1) === currentCase.reading.slice(0, 1)
					) {
						s += 4;
					}
					if (firstKanji && card.headword.includes(firstKanji)) s += 6;
					return s;
				};
				return score(b) - score(a);
			});
			const best = scored[0]!;
			return {
				headword: best.headword,
				reading: best.reading,
				meaningVi: best.meaningVi,
				distinctionTipVi: `Đối chiếu với thẻ cùng kho 「${best.headword}」 (${best.reading || best.jlptLevel || ''}): chú ý sắc thái 「${currentCase.meaningVi}」 ≠ 「${best.meaningVi}」.`,
				exampleRuby: best.exampleRuby,
				exampleVi: best.exampleVi
			};
		}

		// 4. Guaranteed real fallback from core dictionary corpus
		if (currentCase.targetType === 'kanji') {
			const altKanji =
				FALLBACK_KANJI.find((k) => k.char !== currentCase.headword) ?? FALLBACK_KANJI[0]!;
			return {
				headword: altKanji.char,
				reading: altKanji.onyomi?.[0] ?? altKanji.kunyomi?.[0],
				meaningVi: altKanji.meaningVi,
				distinctionTipVi: `Soi bộ thủ: 「${currentCase.headword}」 (${currentCase.meaningVi}) khác hoàn toàn với 「${altKanji.char}」 (${altKanji.sinoVietnamese} — ${altKanji.meaningVi}).`
			};
		}
		const altVocab =
			FALLBACK_VOCAB.find((v) => v.kanjiHeadword !== currentCase.headword) ?? FALLBACK_VOCAB[0]!;
		const altGloss = altVocab.sensesVi[0]?.glossesVi[0] ?? 'Nghĩa khác trong từ điển';
		return {
			headword: altVocab.kanjiHeadword,
			reading: altVocab.kanaReading,
			meaningVi: altGloss,
			distinctionTipVi: `Phân biệt rõ: 「${currentCase.headword}」 (${currentCase.meaningVi}) khác với 「${altVocab.kanjiHeadword}」 (${altGloss}).`,
			exampleRuby: altVocab.sensesVi[0]?.examples?.[0]?.jpRuby,
			exampleVi: altVocab.sensesVi[0]?.examples?.[0]?.viText
		};
	});

	// Hydrate mnemonic draft when switching case
	$effect(() => {
		if (currentCase) {
			mnemonicDraft =
				currentCase.personalMnemonicVi ??
				(currentCase.sinoVi
					? `Liên kết Hán Việt ${currentCase.headword} (${currentCase.sinoVi}): ${currentCase.meaningVi}`
					: `Mẹo phân biệt ${currentCase.headword}: ${resolvedTwin?.distinctionTipVi ?? currentCase.meaningVi}`);
		}
	});

	interface ContrastDrillQuestion {
		promptVi: string;
		sentenceRuby: string;
		correctRole: 'target' | 'twin';
	}

	function blankOutHeadword(exampleRuby: string | undefined, headword: string): string | null {
		if (!exampleRuby || !headword) return null;
		const cleanHead = headword.replace(/^〜|^~/, '').trim();
		if (!cleanHead) return null;
		const rubyWrappedRe = new RegExp(`\\[${cleanHead.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]\\{[^}]+\\}`);
		if (rubyWrappedRe.test(exampleRuby)) {
			return exampleRuby.replace(rubyWrappedRe, '[ _____ ]');
		}
		if (exampleRuby.includes(cleanHead)) {
			return exampleRuby.replace(cleanHead, '[ _____ ]');
		}
		return null;
	}

	const drillPair = $derived.by<[ContrastDrillQuestion, ContrastDrillQuestion]>(() => {
		if (!currentCase) {
			return [
				{ promptVi: '', sentenceRuby: '', correctRole: 'target' },
				{ promptVi: '', sentenceRuby: '', correctRole: 'twin' }
			];
		}

		if (currentCase.headword === '届ける') {
			return [
				{
					promptVi: 'Câu 1: Có trợ từ tân ngữ を (tôi tự tay mang ví đi nộp cho đồn cảnh sát)',
					sentenceRuby: '[拾]{ひろ}った[財布]{さいふ}を[交番]{こうばん}に [ _____ ]。',
					correctRole: 'target'
				},
				{
					promptVi: 'Câu 2: Có trợ từ chủ ngữ が (bưu kiện từ quê tự gửi tới nhà)',
					sentenceRuby: '[故郷]{ふるさと}から[荷物]{にもつ}が [ _____ ]。',
					correctRole: 'twin'
				}
			];
		}

		if (currentCase.headword === '待') {
			return [
				{
					promptVi: 'Câu 1: Đứng chờ bạn trước cửa soát vé nhà ga (bộ Hành 彳 — bước chân)',
					sentenceRuby: '[駅]{えき}の[前]{まえ}で[友達]{ともだち}を [ _____ ]つ。',
					correctRole: 'target'
				},
				{
					promptVi: 'Câu 2: Xách / cầm hành lý nặng bằng tay (bộ Thủ 扌 — bàn tay)',
					sentenceRuby: '[重]{おも}いカバンを[両手]{りょうて}で [ _____ ]つ。',
					correctRole: 'twin'
				}
			];
		}

		const twin = resolvedTwin;
		const targetBlank = blankOutHeadword(linkedTargetCard?.exampleRuby, currentCase.headword);
		const twinBlank = blankOutHeadword(twin?.exampleRuby, twin?.headword ?? '');

		const q1: ContrastDrillQuestion = {
			promptVi: linkedTargetCard?.exampleVi
				? `Câu 1: ${linkedTargetCard.exampleVi} (${currentCase.meaningVi})`
				: `Câu 1: Chọn đúng mục mang nghĩa "${currentCase.meaningVi}"${currentCase.reading ? ` (đọc là ${currentCase.reading})` : ''}`,
			sentenceRuby:
				targetBlank ??
				`Chọn đúng từ cho nghĩa: 「${currentCase.meaningVi}」${currentCase.sinoVi ? ` · Hán Việt: ${currentCase.sinoVi}` : ''}`,
			correctRole: 'target'
		};

		const q2: ContrastDrillQuestion = {
			promptVi: twin?.exampleVi
				? `Câu 2: ${twin.exampleVi} (${twin.meaningVi})`
				: `Câu 2: Chọn đúng mục đối chiếu mang nghĩa "${twin?.meaningVi ?? ''}"${twin?.reading ? ` (đọc là ${twin.reading})` : ''}`,
			sentenceRuby:
				twinBlank ??
				`Chọn đúng từ cho nghĩa: 「${twin?.meaningVi ?? ''}」${twin?.reading ? ` (${twin.reading})` : ''}`,
			correctRole: 'twin'
		};

		return [q1, q2];
	});

	const isDrillPassed = $derived(
		drillAnswer1 === drillPair[0].correctRole && drillAnswer2 === drillPair[1].correctRole
	);

	function selectCase(entry: ErrorBankEntry) {
		selectedErrorId = entry.id;
		cureStep = 1;
		drillAnswer1 = null;
		drillAnswer2 = null;
		cureSuccessBanner = null;
	}

	function askAiMnemonic(entry: ErrorBankEntry) {
		const twinWord = resolvedTwin?.headword;
		aiDrawer.openExplain({
			mode: 'micro_tutor',
			targetType: entry.targetType,
			targetId: entry.targetId,
			targetText: entry.headword,
			customQuestionVi: twinWord
				? `Tạo câu chuyện triết tự Hán Việt thật ấn tượng để không bao giờ nhầm ${entry.headword} với ${twinWord}.`
				: `Tạo mẹo nhớ Hán Việt ngắn gọn dễ thuộc cho ${entry.headword} (${entry.meaningVi}).`
		});
	}

	async function handleFinishCure() {
		if (!currentCase || !isDrillPassed || curing) return;
		curing = true;
		try {
			const curedHeadword = currentCase.headword;
			await completeLeechClinicCure({
				errorEntryId: currentCase.id,
				personalMnemonicVi: mnemonicDraft
			});
			cureSuccessBanner = `Đã trị dứt điểm 「${curedHeadword}」! Ghi chú mẹo nhớ đã được đính vào mặt sau thẻ SRS và xóa cờ Leech.`;
			cureStep = 1;
			drillAnswer1 = null;
			drillAnswer2 = null;
			selectedErrorId = null;
		} finally {
			curing = false;
		}
	}
</script>

<svelte:head>
	<title>Phòng Đặc trị Từ hay quên (Leech Clinic 3 Phút) — Duro</title>
</svelte:head>

<div class="mx-auto max-w-5xl space-y-5 pb-10">
	<StudySubNav
		dueCount={snap.dueCardCount}
		ghostCount={snap.activeGhosts.length}
		leechCount={snap.activeLeechCount}
		foldersCount={snap.folders.length}
		isFrozen={snap.settings.vacationFreeze.isActive}
	/>

	{#if cureSuccessBanner}
		<div
			role="status"
			class="flex items-center gap-2.5 rounded-2xl border border-brand-yellow bg-bg-yellow-soft p-4 text-sm font-bold text-text-on-yellow shadow-card"
		>
			<Award class="h-5 w-5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
			<span>{cureSuccessBanner}</span>
		</div>
	{/if}

	<div class="grid gap-5 lg:grid-cols-12">
		<!-- LEFT COLUMN: ERROR BANK & LEECH QUEUE (>= 3 ERRORS) -->
		<aside class="space-y-4 lg:col-span-4">
			<section class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-card">
				<div class="flex items-center justify-between">
					<div class="flex items-center gap-2">
						<HeartPulse class="h-5 w-5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						<h2 class="text-base font-bold text-text-primary">
							Danh sách Cần Đặc trị ({activeLeeches.length})
						</h2>
					</div>
					<span class="rounded-full bg-bg-yellow-soft px-2 py-0.5 text-[11px] font-bold text-brand-yellow-text">
						Sai ≥ 3 lần
					</span>
				</div>
				<p class="mt-1 text-xs text-text-secondary">
					Tự động tổng hợp từ các lượt bấm Quên trong SRS, câu sai Phòng thi JLPT và Vở tập chép.
				</p>

				<div class="mt-3 space-y-2">
					{#if activeLeeches.length === 0}
						<div class="rounded-xl border border-brand-yellow/60 bg-bg-yellow-tint p-4 text-center text-xs font-bold text-text-on-yellow">
							<CheckCircle2 class="mx-auto mb-1 h-6 w-6 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							Tuyệt vời! Bạn không còn mục Leech nào tồn đọng!
						</div>
					{:else}
						{#each activeLeeches as item (item.id)}
							{@const isSelected = currentCase?.id === item.id}
							<button
								type="button"
								onclick={() => selectCase(item)}
								class="flex w-full flex-col items-start rounded-xl border p-3 text-left transition {isSelected
									? 'border-brand-yellow bg-bg-yellow-soft text-text-on-yellow shadow-xs'
									: 'border-border-default bg-bg-canvas text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-tint'}"
							>
								<div class="flex w-full items-center justify-between">
									<span class="font-jp text-base font-bold">{item.headword}</span>
									<span class="rounded-full border border-border-strong bg-bg-surface px-2 py-0.5 text-[11px] font-bold text-brand-yellow-text">
										Sai {item.occurrenceCount}×
									</span>
								</div>
								<span class="mt-0.5 text-xs font-medium">{item.meaningVi}</span>
							</button>
						{/each}
					{/if}
				</div>
			</section>

			{#if graduatedCases.length > 0}
				<section class="rounded-2xl border border-border-default bg-bg-surface p-4 shadow-card">
					<h3 class="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-brand-yellow-text">
						<Award class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						<span>Đã tốt nghiệp Khóa Đặc trị ({graduatedCases.length})</span>
					</h3>
					<div class="mt-2 space-y-1.5">
						{#each graduatedCases as g (g.id)}
							<div class="flex items-center justify-between rounded-xl bg-bg-canvas px-3 py-2 text-xs">
								<span class="font-jp font-bold text-text-primary">{g.headword}</span>
								<span class="font-semibold text-brand-yellow-text">Đã trị dứt điểm</span>
							</div>
						{/each}
					</div>
				</section>
			{/if}
		</aside>

		<!-- RIGHT COLUMN: 3-MINUTE LEECH CURE FLOW -->
		<div class="lg:col-span-8">
			{#if currentCase}
				<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card sm:p-6">
					<div class="flex flex-wrap items-center justify-between gap-3 border-b border-border-default pb-4">
						<div>
							<span
								class="inline-flex items-center gap-1.5 rounded-full bg-bg-yellow-soft px-3 py-1 text-xs font-bold text-text-on-yellow"
							>
								<Stethoscope class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
								Khóa Đặc trị 3 Phút · Chữa Tận Gốc Không Treo Bỏ Thẻ
							</span>
							<div class="mt-2 flex flex-wrap items-baseline gap-2">
								<h2 class="font-jp text-3xl font-bold text-text-primary">{currentCase.headword}</h2>
								{#if currentCase.reading}
									<span class="font-jp text-base text-text-secondary">（{currentCase.reading}）</span>
								{/if}
								{#if currentCase.sinoVi}
									<span class="rounded-md bg-bg-yellow-tint px-2 py-0.5 text-xs font-bold text-text-on-yellow">
										{currentCase.sinoVi}
									</span>
								{/if}
								<button
									type="button"
									onclick={() => uiPrefs.speakJapanese(currentCase.headword, 1.0)}
									class="rounded-lg border border-border-default bg-bg-subtle p-1.5 text-text-primary hover:bg-bg-yellow-tint"
									aria-label="Nghe phát âm"
								>
									<Volume2 class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
								</button>
							</div>
						</div>

						<!-- 3-Step Indicator Pills -->
						<div class="flex items-center gap-1.5">
							{#each [
								{ s: 1, label: '1. Soi cặp nhầm (30s)' },
								{ s: 2, label: '2. Neo Mnemonic (60s)' },
								{ s: 3, label: '3. Drill phân biệt (90s)' }
							] as st (st.s)}
								<button
									type="button"
									onclick={() => (cureStep = st.s as 1 | 2 | 3)}
									class="rounded-xl px-3 py-1.5 text-xs font-bold transition {cureStep === st.s
										? 'bg-brand-yellow text-text-on-yellow'
										: 'bg-bg-subtle text-text-secondary hover:text-text-primary'}"
								>
									{st.label}
								</button>
							{/each}
						</div>
					</div>

					<!-- STEP 1: CONFUSABLE PAIR DIAGNOSIS -->
					{#if cureStep === 1}
						<div class="mt-5 space-y-4">
							<div class="duro-mastery-fading rounded-2xl border p-4">
								<div class="text-xs font-bold uppercase text-brand-yellow-text">
									Hồ sơ Chẩn đoán Lỗi sai ({currentCase.occurrenceCount} lần mắc lỗi)
								</div>
								<p class="mt-1 text-sm font-medium text-text-primary">
									{currentCase.sampleMistakeSnapshot}
								</p>
							</div>

							<div class="rounded-2xl border border-border-default bg-bg-canvas p-4">
								<div class="flex items-center gap-2 text-sm font-bold text-text-primary">
									<Scale class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
									Bàn cân Soi chiếu Cặp Dễ Nhầm Trực Diện
								</div>

								<div class="mt-3 grid gap-3 sm:grid-cols-2">
									<div class="rounded-xl border-2 border-brand-yellow bg-bg-surface p-3.5">
										<div class="text-xs font-bold text-text-muted">Mục tiêu đang trị</div>
										<div class="mt-1 font-jp text-2xl font-bold text-text-primary">
											{currentCase.headword}
											{#if currentCase.reading}
												<span class="text-sm font-normal text-text-secondary">
													({currentCase.reading})
												</span>
											{/if}
										</div>
										<p class="mt-1 text-sm font-semibold text-text-primary">
											{currentCase.meaningVi}
										</p>
									</div>

									<div class="rounded-xl border border-border-strong bg-bg-surface p-3.5">
										<div class="text-xs font-bold text-brand-yellow-text">Đối thủ gây nhầm lẫn</div>
										<div class="mt-1 font-jp text-2xl font-bold text-text-primary">
											{resolvedTwin?.headword ?? ''}
											{#if resolvedTwin?.reading}
												<span class="text-sm font-normal text-text-secondary">
													({resolvedTwin.reading})
												</span>
											{/if}
										</div>
										<p class="mt-1 text-sm font-semibold text-text-primary">
											{resolvedTwin?.meaningVi ?? ''}
										</p>
									</div>
								</div>

								{#if resolvedTwin?.distinctionTipVi}
									<p class="mt-3 flex items-start gap-2 rounded-xl bg-bg-yellow-tint px-3.5 py-2.5 text-xs font-semibold text-text-on-yellow">
										<KeyRound class="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
										<span><strong>Chốt phân biệt 1 giây:</strong> {resolvedTwin.distinctionTipVi}</span>
									</p>
								{/if}
							</div>

							<div class="flex justify-end">
								<button
									type="button"
									onclick={() => (cureStep = 2)}
									class="rounded-xl bg-brand-yellow px-5 py-2.5 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
								>
									Sang Bước 2: Viết Mẹo nhớ Hán Việt →
								</button>
							</div>
						</div>

					<!-- STEP 2: SINO-VIET MNEMONIC & AI SENSEI -->
					{:else if cureStep === 2}
						<div class="mt-5 space-y-4">
							<div class="flex flex-wrap items-center justify-between gap-2">
								<div class="flex items-center gap-2 text-sm font-bold text-text-primary">
									<Lightbulb class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
									Tự tạo Neo Trí nhớ Cá nhân (hiện trên mặt sau thẻ SRS ở mọi lần ôn tới)
								</div>
								<div class="flex items-center gap-2">
									{#if currentCase.targetType === 'kanji' || KANJI_CHAR_RE.test(currentCase.headword)}
										<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
										<a href="{resolve('/kanji-studio')}?kanji={encodeURIComponent(currentCase.headword)}"
											class="inline-flex items-center gap-1 rounded-xl border border-border-strong bg-bg-subtle px-3 py-1.5 text-xs font-bold text-text-primary hover:bg-bg-yellow-tint"
										>
											<PenTool class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
											Tập chép chữ này
										</a>
									{/if}
									<button
										type="button"
										onclick={() => askAiMnemonic(currentCase)}
										class="inline-flex items-center gap-1.5 rounded-xl bg-bg-yellow-soft px-3 py-1.5 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow"
									>
										<Sparkles class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
										Nhờ Duro AI tạo câu chuyện vui
									</button>
								</div>
							</div>

							<textarea
								rows="4"
								maxlength="1000"
								bind:value={mnemonicDraft}
								placeholder="Viết câu chuyện chiết tự Bộ thủ + Âm Hán Việt của riêng bạn..."
								class="w-full rounded-2xl border border-border-strong bg-bg-canvas p-4 text-sm text-text-primary focus:border-brand-yellow focus:outline-none"
							></textarea>

							<div class="flex items-center justify-between">
								<button
									type="button"
									onclick={() => (cureStep = 1)}
									class="rounded-xl border border-border-default bg-bg-subtle px-4 py-2 text-xs font-semibold text-text-primary"
								>
									← Quay lại Bước 1
								</button>
								<button
									type="button"
									onclick={() => (cureStep = 3)}
									class="rounded-xl bg-brand-yellow px-5 py-2.5 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
								>
									Sang Bước 3: Bài tập Drill Phân biệt →
								</button>
							</div>
						</div>

					<!-- STEP 3: CONTRASTIVE MINIMAL-PAIR DRILL -->
					{:else}
						<div class="mt-5 space-y-4">
							<p class="text-sm font-semibold text-text-primary">
								Chọn chính xác từ phù hợp cho cả 2 câu đối chiếu dưới đây để xác nhận đã hết nhầm lẫn:
							</p>

							<!-- Question 1 -->
							<div class="rounded-2xl border border-border-default bg-bg-canvas p-4">
								<div class="text-xs font-bold text-text-secondary">{drillPair[0].promptVi}</div>
								<div class="mt-2 text-base font-semibold text-text-primary">
									<StudyRubyText text={drillPair[0].sentenceRuby} />
								</div>
								<div class="mt-3 flex flex-wrap gap-2">
									<button
										type="button"
										onclick={() => (drillAnswer1 = 'target')}
										class="rounded-xl border px-4 py-2 font-jp text-sm font-bold transition {drillAnswer1 ===
										'target'
											? 'border-brand-yellow bg-brand-yellow text-text-on-yellow'
											: 'border-border-strong bg-bg-surface text-text-primary hover:bg-bg-yellow-tint'}"
									>
										{currentCase.headword}
									</button>
									<button
										type="button"
										onclick={() => (drillAnswer1 = 'twin')}
										class="rounded-xl border px-4 py-2 font-jp text-sm font-bold transition {drillAnswer1 ===
										'twin'
											? 'border-brand-yellow bg-brand-yellow text-text-on-yellow'
											: 'border-border-strong bg-bg-surface text-text-primary hover:bg-bg-yellow-tint'}"
									>
										{resolvedTwin?.headword ?? ''}
									</button>
								</div>
							</div>

							<!-- Question 2 -->
							<div class="rounded-2xl border border-border-default bg-bg-canvas p-4">
								<div class="text-xs font-bold text-text-secondary">{drillPair[1].promptVi}</div>
								<div class="mt-2 text-base font-semibold text-text-primary">
									<StudyRubyText text={drillPair[1].sentenceRuby} />
								</div>
								<div class="mt-3 flex flex-wrap gap-2">
									<button
										type="button"
										onclick={() => (drillAnswer2 = 'target')}
										class="rounded-xl border px-4 py-2 font-jp text-sm font-bold transition {drillAnswer2 ===
										'target'
											? 'border-brand-yellow bg-brand-yellow text-text-on-yellow'
											: 'border-border-strong bg-bg-surface text-text-primary hover:bg-bg-yellow-tint'}"
									>
										{currentCase.headword}
									</button>
									<button
										type="button"
										onclick={() => (drillAnswer2 = 'twin')}
										class="rounded-xl border px-4 py-2 font-jp text-sm font-bold transition {drillAnswer2 ===
										'twin'
											? 'border-brand-yellow bg-brand-yellow text-text-on-yellow'
											: 'border-border-strong bg-bg-surface text-text-primary hover:bg-bg-yellow-tint'}"
									>
										{resolvedTwin?.headword ?? ''}
									</button>
								</div>
							</div>

							{#if drillAnswer1 && drillAnswer2 && !isDrillPassed}
								<p class="duro-mastery-fading rounded-xl border px-4 py-2.5 text-xs font-bold">
									Vẫn còn nhầm 1 vế! Hãy kiểm tra lại trợ từ / bộ thủ khu biệt ở Bước 1 rồi chọn lại nhé.
								</p>
							{/if}

							<div class="flex items-center justify-between pt-2">
								<button
									type="button"
									onclick={() => (cureStep = 2)}
									class="rounded-xl border border-border-default bg-bg-subtle px-4 py-2 text-xs font-semibold text-text-primary"
								>
									← Sửa lại Mnemonic
								</button>

								<button
									type="button"
									disabled={!isDrillPassed || curing}
									onclick={handleFinishCure}
									class="inline-flex items-center gap-2 rounded-xl bg-brand-yellow px-6 py-2.5 text-xs font-bold text-text-on-yellow shadow-xs transition hover:bg-brand-yellow-hover disabled:cursor-not-allowed disabled:opacity-45"
								>
									<CheckCircle2 class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
									Hoàn tất Khóa Đặc trị & Xóa nhãn Leech
								</button>
							</div>
						</div>
					{/if}
				</section>
			{:else}
				<section class="rounded-2xl border border-border-default bg-bg-surface p-8 text-center shadow-card">
					<Award class="mx-auto h-12 w-12 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					<h2 class="mt-3 text-xl font-bold text-text-primary">
						Phòng Đặc trị đang trống — Không có từ nào bị kẹt Leech!
					</h2>
					<p class="mx-auto mt-1 max-w-md text-sm text-text-secondary">
						Bất cứ khi nào một mục kiến thức bị làm sai từ 3 lần trở lên trong SRS hoặc Đề thi thử
						JLPT, Duro sẽ tự động đưa vào đây để giúp bạn gỡ rối trong 3 phút.
					</p>
					<a
						href={resolve('/study')}
						class="mt-5 inline-flex items-center gap-2 rounded-xl bg-brand-yellow px-5 py-2.5 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
					>
						Quay về Phiên 15 Phút Chống Quên
					</a>
				</section>
			{/if}
		</div>
	</div>
</div>
