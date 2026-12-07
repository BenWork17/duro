<script lang="ts">
	import {
		detectMarkdownMode,
		parseInlineMarkdownRuby,
		parseMarkdownRubyBlocks,
		parseRubyNotation,
		type MarkdownInlineSpan,
		type MarkdownRubyBlock,
		type RubySegment
	} from '$japanese/ruby-parser';

	interface Props {
		text?: string;
		segments?: RubySegment[];
		class?: string;
		highlightTerm?: string;
		hideFurigana?: boolean;
		isStreaming?: boolean;
		verifiedReadings?: ReadonlyMap<string, string>;
		interactiveLookup?: boolean;
		onWordSelect?: (word: string, anchorRect: DOMRect) => void;
	}

	let {
		text = '',
		segments,
		class: className = '',
		highlightTerm = '',
		hideFurigana = false,
		isStreaming = false,
		verifiedReadings,
		interactiveLookup = false,
		onWordSelect
	}: Props = $props();

	interface PlainPart {
		part: string;
		matched: boolean;
	}

	const markdownMode = $derived.by<'none' | 'inline' | 'block'>(() => {
		if (segments && segments.length > 0) {
			return 'none';
		}
		return detectMarkdownMode(text, isStreaming);
	});

	const resolvedSegments = $derived.by<RubySegment[]>(() => {
		if (segments && segments.length > 0) {
			return segments;
		}
		if (markdownMode !== 'none') {
			return [];
		}
		return parseRubyNotation(text, verifiedReadings, isStreaming);
	});

	const inlineSpans = $derived.by<MarkdownInlineSpan[]>(() => {
		if (markdownMode !== 'inline') return [];
		return parseInlineMarkdownRuby(text, verifiedReadings, isStreaming);
	});

	const markdownBlocks = $derived.by<MarkdownRubyBlock[]>(() => {
		if (markdownMode !== 'block') return [];
		return parseMarkdownRubyBlocks(text, verifiedReadings, isStreaming);
	});

	const normalizedTerm = $derived(highlightTerm.trim());

	function isRubyHighlighted(surface: string, term: string): boolean {
		if (!term) return false;
		return surface === term || surface.includes(term);
	}

	function splitPlainText(surface: string, term: string): PlainPart[] {
		if (!term || !surface.includes(term)) {
			return [{ part: surface, matched: false }];
		}
		const parts: PlainPart[] = [];
		let cursor = 0;
		while (cursor < surface.length) {
			const idx = surface.indexOf(term, cursor);
			if (idx === -1) {
				parts.push({ part: surface.slice(cursor), matched: false });
				break;
			}
			if (idx > cursor) {
				parts.push({ part: surface.slice(cursor, idx), matched: false });
			}
			parts.push({ part: term, matched: true });
			cursor = idx + term.length;
		}
		return parts;
	}

	function handleWordClick(word: string, event: MouseEvent) {
		if (!interactiveLookup || !onWordSelect) return;
		const target = event.currentTarget as HTMLElement;
		onWordSelect(word, target.getBoundingClientRect());
	}
</script>

{#snippet rubySegmentList(segs: RubySegment[])}
	{#each segs as seg, idx (idx)}
		{#if seg.f}
			{@const rtHiddenClass = hideFurigana ? 'invisible opacity-0' : ''}
			{#if interactiveLookup}
				<button
					type="button"
					onclick={(e) => handleWordClick(seg.t, e)}
					class="inline cursor-pointer rounded px-0.5 text-left transition-colors hover:bg-bg-yellow-tint focus-visible:outline-2 focus-visible:outline-brand-yellow {isRubyHighlighted(
						seg.t,
						normalizedTerm
					)
						? 'bg-bg-yellow-tint font-semibold text-text-primary'
						: ''}"
				>
					<ruby class="duro-ruby"
						>{seg.t}<rp class={rtHiddenClass}>(</rp><rt class={rtHiddenClass}>{seg.f}</rt><rp
							class={rtHiddenClass}>)</rp
						></ruby
					>
				</button>
			{:else if isRubyHighlighted(seg.t, normalizedTerm)}
				<mark class="rounded bg-bg-yellow-tint px-0.5 font-semibold text-text-primary">
					<ruby class="duro-ruby"
						>{seg.t}<rp class={rtHiddenClass}>(</rp><rt class={rtHiddenClass}>{seg.f}</rt><rp
							class={rtHiddenClass}>)</rp
						></ruby
					>
				</mark>
			{:else}
				<ruby class="duro-ruby"
					>{seg.t}<rp class={rtHiddenClass}>(</rp><rt class={rtHiddenClass}>{seg.f}</rt><rp
						class={rtHiddenClass}>)</rp
					></ruby
				>
			{/if}
		{:else}
			{#each splitPlainText(seg.t, normalizedTerm) as p, pIdx (pIdx)}
				{#if p.matched}
					<mark class="rounded bg-bg-yellow-tint px-0.5 font-semibold text-text-primary"
						>{p.part}</mark
					>
				{:else}
					<span>{p.part}</span>
				{/if}
			{/each}
		{/if}
	{/each}
{/snippet}

{#snippet inlineSpanList(spans: MarkdownInlineSpan[])}
	{#each spans as span, sIdx (sIdx)}
		{#if span.kind === 'strong'}
			<strong class="font-semibold text-text-primary"
				>{@render rubySegmentList(span.segments)}</strong
			>
		{:else if span.kind === 'code'}
			<code
				class="rounded bg-bg-subtle px-1 py-0.5 font-jp text-[0.92em] text-text-primary {span.bold
					? 'font-semibold'
					: ''}">{@render rubySegmentList(span.segments)}</code
			>
		{:else if span.kind === 'em'}
			<em class="italic {span.bold ? 'font-semibold text-text-primary' : 'text-text-secondary'}"
				>{@render rubySegmentList(span.segments)}</em
			>
		{:else}
			{@render rubySegmentList(span.segments)}
		{/if}
	{/each}
{/snippet}

{#if markdownMode === 'block'}
	<div class="space-y-1.5 {className}">
		{#each markdownBlocks as block, bIdx (bIdx)}
			{#if block.kind === 'heading'}
				<div
					class="jp-prose-ruby border-l-[3px] border-brand-yellow py-0.5 pl-2.5 text-[15px] font-bold leading-[1.85] text-text-primary"
				>
					{@render inlineSpanList(block.spans)}
				</div>
			{:else if block.kind === 'bullet'}
				<div
					class="jp-prose-ruby flex items-start gap-2 leading-[1.85] text-text-primary {block.indented
						? 'pl-3.5'
						: ''}"
				>
					<span
						aria-hidden="true"
						class="mt-[0.72em] h-1.5 w-1.5 shrink-0 rounded-full bg-brand-yellow-hover"
					></span>
					<div class="min-w-0 flex-1">
						{@render inlineSpanList(block.spans)}
					</div>
				</div>
			{:else if block.kind === 'ordered'}
				<div
					class="jp-prose-ruby flex items-start gap-2 leading-[1.85] text-text-primary {block.indented
						? 'pl-3.5'
						: ''}"
				>
					<span class="min-w-[1.25rem] shrink-0 font-semibold text-text-secondary"
						>{block.orderLabel}.</span
					>
					<div class="min-w-0 flex-1">
						{@render inlineSpanList(block.spans)}
					</div>
				</div>
			{:else if block.kind === 'subline'}
				<div class="jp-prose-ruby pl-4 text-[0.95em] leading-[1.8] text-text-secondary">
					{@render inlineSpanList(block.spans)}
				</div>
			{:else if block.kind === 'divider'}
				<hr class="my-1 border-border-default" />
			{:else if block.kind === 'spacer'}
				<div class="h-1" aria-hidden="true"></div>
			{:else}
				<div class="jp-prose-ruby leading-[1.85] text-text-primary {block.indented ? 'pl-3.5' : ''}">
					{@render inlineSpanList(block.spans)}
				</div>
			{/if}
		{/each}
	</div>
{:else if markdownMode === 'inline'}
	<span
		class="jp-prose-ruby whitespace-pre-line leading-[2.0] {className}"
		style="line-height: 2.0;"
	>
		{@render inlineSpanList(inlineSpans)}
	</span>
{:else}
	<span
		class="jp-prose-ruby whitespace-pre-line leading-[2.0] {className}"
		style="line-height: 2.0;"
	>
		{@render rubySegmentList(resolvedSegments)}
	</span>
{/if}
