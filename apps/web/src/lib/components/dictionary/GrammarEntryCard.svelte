<script lang="ts">
	import {
		AlertCircle,
		Check,
		FileEdit,
		GitCompareArrows,
		Lightbulb,
		Sparkles,
		Star,
		Volume2
	} from '@lucide/svelte';
	import { resolve } from '$app/paths';
	import StreamingRubyText from '$components/ai/StreamingRubyText.svelte';
	import {
		getPersonalNote,
		isItemSavedInSrs,
		saveItemToSrs,
		savePersonalNote
	} from '$db/duro-db';
	import { aiDrawer } from '$runes/ai-drawer.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';
	import type { GrammarEntry } from '$types/contracts';

	interface Props {
		entry: GrammarEntry;
	}

	let { entry }: Props = $props();

	let savedInSrs = $state(false);
	let saving = $state(false);
	let noteOpen = $state(false);
	let noteText = $state('');
	let noteSaved = $state(false);

	$effect(() => {
		const id = entry.id;
		let cancelled = false;
		void isItemSavedInSrs('grammar', id)
			.then((ok) => {
				if (!cancelled) savedInSrs = ok;
			})
			.catch(() => {});

		void getPersonalNote('grammar', id)
			.then((existing) => {
				if (cancelled) return;
				noteText = existing ?? '';
				noteOpen = Boolean(existing);
			})
			.catch(() => {});

		return () => {
			cancelled = true;
		};
	});

	async function handleSaveGrammar() {
		if (saving) return;
		saving = true;
		try {
			const ex = entry.examples[0];
			await saveItemToSrs({
				targetType: 'grammar',
				targetId: entry.id,
				headword: entry.title,
				reading: entry.functionLabelVi ?? entry.jlptLevel,
				meaningVi: entry.meaningVi,
				jlptLevel: entry.jlptLevel,
				exampleRuby: ex?.jpRuby,
				exampleVi: ex?.viText
			});
			savedInSrs = true;
		} finally {
			saving = false;
		}
	}

	async function handleSaveNote() {
		const clean = noteText.slice(0, 1000);
		noteText = clean;
		await savePersonalNote('grammar', entry.id, clean);
		noteSaved = true;
		setTimeout(() => {
			noteSaved = false;
		}, 1800);
	}

	function handleAskAi() {
		aiDrawer.openExplain({
			mode: 'micro_tutor',
			targetType: 'grammar',
			targetId: entry.id,
			targetText: entry.title,
			userJlptLevel: uiPrefs.targetJlpt
		});
	}

	const registerBadgeVi = $derived.by(() => {
		switch (entry.register) {
			case 'casual':
				return 'Thân mật (Khẩu ngữ)';
			case 'polite':
				return 'Lịch sự (丁寧語)';
			case 'formal':
				return 'Trang trọng';
			case 'written':
				return 'Văn viết (書き言葉)';
			default:
				return 'Mọi ngữ cảnh';
		}
	});
</script>

<article
	class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)] transition-all hover:border-border-strong"
>
	<div class="flex flex-wrap items-start justify-between gap-3">
		<div>
			<div class="flex flex-wrap items-center gap-2">
				<span
					class="rounded-full border border-brand-yellow bg-bg-yellow-soft px-2.5 py-0.5 text-xs font-bold text-text-on-yellow"
				>
					JLPT {entry.jlptLevel}
				</span>
				{#if entry.functionLabelVi}
					<span
						class="rounded-full border border-border-default bg-bg-subtle px-2.5 py-0.5 text-xs font-semibold text-text-secondary"
					>
						Trục: {entry.functionLabelVi}
					</span>
				{/if}
				<span class="rounded-full bg-bg-subtle px-2.5 py-0.5 text-xs text-text-muted">
					{registerBadgeVi}
				</span>
			</div>

			<h2 class="mt-2 font-jp text-2xl font-bold text-text-primary">
				{#if entry.rubyTitle}
					<StreamingRubyText text={entry.rubyTitle} />
				{:else}
					{entry.title}
				{/if}
			</h2>
			<p class="mt-1 text-base font-semibold text-brand-yellow-text">{entry.meaningVi}</p>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<button
				type="button"
				onclick={handleSaveGrammar}
				class="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors {savedInSrs
					? 'border-brand-yellow bg-brand-yellow text-text-on-yellow'
					: 'border-border-strong bg-bg-surface text-text-primary hover:border-brand-yellow hover:bg-bg-yellow-soft'}"
			>
				{#if savedInSrs}
					<Check class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					Đã lưu Sổ tay
				{:else}
					<Star class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					Lưu mẫu này
				{/if}
			</button>

			<button
				type="button"
				onclick={handleAskAi}
				class="inline-flex items-center gap-1.5 rounded-xl border border-brand-yellow bg-bg-yellow-soft px-3.5 py-2 text-xs font-bold text-text-on-yellow transition-colors hover:bg-brand-yellow"
			>
				<Sparkles class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				Hỏi Duro AI phân biệt
			</button>

			<button
				type="button"
				onclick={() => (noteOpen = !noteOpen)}
				class="inline-flex items-center gap-1 rounded-xl border border-border-default bg-bg-canvas px-3 py-2 text-xs font-medium text-text-secondary hover:text-text-primary"
			>
				<FileEdit class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
				Ghi chú
			</button>
		</div>
	</div>

	<!-- Formation Rules -->
	{#if entry.formationRules && entry.formationRules.length > 0}
		<div class="mt-4 rounded-xl border border-border-strong bg-bg-subtle p-3.5">
			<p class="text-xs font-bold tracking-wide text-text-secondary uppercase">
				Cấu trúc chia & Kết hợp (接続)
			</p>
			<ul class="mt-1.5 space-y-1">
				{#each entry.formationRules as rule, rIdx (rIdx)}
					<li class="font-jp text-sm font-medium text-text-primary">• {rule.replace(/<\/?s>/g, '')}</li>
				{/each}
			</ul>
		</div>
	{/if}

	<!-- Core Explanation & Common Vietnamese Learner Mistake -->
	<p class="mt-3.5 text-sm text-text-primary leading-relaxed">{entry.explanationVi}</p>

	{#if entry.commonMistakeVi}
		<div class="mt-3 flex items-start gap-2.5 rounded-xl border border-brand-yellow/60 bg-bg-yellow-tint/75 p-3">
			<AlertCircle class="mt-0.5 h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
			<p class="text-xs font-medium text-text-on-yellow leading-relaxed">
				<strong class="text-brand-yellow-text">Bẫy lỗi sai người Việt hay gặp:</strong>
				{entry.commonMistakeVi}
			</p>
		</div>
	{/if}

	<!-- Examples -->
	{#if entry.examples && entry.examples.length > 0}
		<div class="mt-4 space-y-2.5">
			<p class="text-xs font-bold tracking-wide text-text-secondary uppercase">Câu ví dụ thực tế</p>
			{#each entry.examples as ex, idx (idx)}
				<div class="rounded-xl border border-border-default bg-bg-canvas p-3">
					<div class="flex items-start justify-between gap-2">
						<p class="jp-prose-ruby text-base font-medium text-text-primary leading-[2.05]">
							<StreamingRubyText text={ex.jpRuby} />
						</p>
						<button
							type="button"
							onclick={() => uiPrefs.speakJapanese(ex.jpRuby)}
							class="shrink-0 rounded-lg p-1.5 text-text-secondary hover:bg-bg-yellow-soft hover:text-text-primary"
							aria-label="Nghe câu ví dụ ngữ pháp"
						>
							<Volume2 class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
						</button>
					</div>
					<p class="mt-1 text-xs font-medium text-text-secondary">{ex.viText}</p>
					{#if ex.noteVi}
						<p class="mt-1 flex items-start gap-1.5 text-[11px] text-text-muted italic">
							<Lightbulb class="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							<span>{ex.noteVi}</span>
						</p>
					{/if}
				</div>
			{/each}
		</div>
	{/if}

	<!-- Related Contrast Patterns -->
	{#if entry.relatedPatterns && entry.relatedPatterns.length > 0}
		<div class="mt-4 border-t border-border-default pt-3.5">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<span class="inline-flex items-center gap-1.5 text-xs font-bold text-text-secondary">
					<GitCompareArrows class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
					Đối chiếu mẫu ngữ pháp cùng nhóm dễ nhầm
				</span>
				<a
					href={resolve('/study/knowledge-graph')}
					class="text-xs font-semibold text-brand-yellow-text hover:underline"
				>
					Xem Ma trận 12 trục đối chiếu →
				</a>
			</div>
			<div class="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
				{#each entry.relatedPatterns as rel (rel.grammarId)}
					<a
						href={resolve(`/search?q=${encodeURIComponent(rel.title)}&tab=grammar`)}
						class="rounded-xl border border-border-default bg-bg-canvas p-2.5 transition-colors hover:border-brand-yellow hover:bg-bg-yellow-soft/50"
					>
						<p class="font-jp text-sm font-bold text-text-primary">{rel.title}</p>
						<p class="mt-0.5 text-xs text-text-secondary">{rel.shortNuanceVi}</p>
					</a>
				{/each}
			</div>
		</div>
	{/if}

	<!-- Personal Note (0-1000 chars) -->
	{#if noteOpen}
		<div class="mt-4 rounded-xl border border-border-strong bg-bg-subtle p-3.5">
			<div class="flex items-center justify-between">
				<label for="gram-note-{entry.id}" class="text-xs font-bold text-text-primary">
					Ghi chú cá nhân cho {entry.title}
				</label>
				<span class="text-[11px] text-text-muted">{noteText.length} / 1000</span>
			</div>
			<textarea
				id="gram-note-{entry.id}"
				bind:value={noteText}
				maxlength="1000"
				rows="2"
				placeholder="Ghi câu đặt thử của bạn với mẫu ngữ pháp này..."
				class="mt-2 w-full rounded-xl border border-border-default bg-bg-surface p-2.5 text-xs text-text-primary focus:border-brand-yellow focus:outline-none"
			></textarea>
			<div class="mt-2 flex items-center justify-end gap-2">
				{#if noteSaved}
					<span class="text-xs font-semibold text-brand-yellow-text">Đã lưu!</span>
				{/if}
				<button
					type="button"
					onclick={handleSaveNote}
					class="rounded-xl bg-brand-yellow px-3.5 py-1.5 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
				>
					Lưu ghi chú
				</button>
			</div>
		</div>
	{/if}
</article>
