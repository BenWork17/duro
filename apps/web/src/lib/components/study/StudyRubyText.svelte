<script lang="ts">
	interface RubyPiece {
		kind: 'text' | 'ruby' | 'blank';
		base: string;
		rt?: string;
	}

	interface Props {
		text: string;
		class?: string;
	}

	let { text, class: className = '' }: Props = $props();

	function parsePieces(raw: string): RubyPiece[] {
		if (!raw) return [];
		const out: RubyPiece[] = [];
		const blankToken = '[ _____ ]';
		const chunks = raw.split(blankToken);

		chunks.forEach((chunk, chunkIdx) => {
			let i = 0;
			let plainStart = 0;
			const len = chunk.length;

			const flushPlain = (end: number) => {
				if (end > plainStart) {
					out.push({ kind: 'text', base: chunk.slice(plainStart, end) });
				}
			};

			while (i < len) {
				if (chunk.charCodeAt(i) !== 91 /* '[' */) {
					i++;
					continue;
				}
				const closeBracket = chunk.indexOf(']', i + 1);
				if (closeBracket === -1) break;

				if (closeBracket + 1 < len && chunk.charCodeAt(closeBracket + 1) === 123 /* '{' */) {
					const closeBrace = chunk.indexOf('}', closeBracket + 2);
					if (closeBrace !== -1) {
						flushPlain(i);
						const base = chunk.slice(i + 1, closeBracket);
						const rt = chunk.slice(closeBracket + 2, closeBrace).trim();
						out.push({ kind: 'ruby', base, rt });
						i = closeBrace + 1;
						plainStart = i;
						continue;
					}
				}
				i = closeBracket + 1;
			}
			flushPlain(len);

			if (chunkIdx < chunks.length - 1) {
				out.push({ kind: 'blank', base: '  ?  ' });
			}
		});

		return out;
	}

	const pieces = $derived(parsePieces(text));
</script>

<span class="jp-prose-ruby leading-[2.0] {className}">
	{#each pieces as p, idx (idx)}
		{#if p.kind === 'ruby'}
			<ruby class="duro-ruby">{p.base}<rp>(</rp><rt>{p.rt}</rt><rp>)</rp></ruby>
		{:else if p.kind === 'blank'}
			<span
				class="mx-1 inline-flex min-w-14 items-center justify-center rounded-lg border-2 border-dashed border-brand-yellow bg-bg-yellow-soft px-2.5 py-0.5 font-sans text-sm font-bold text-text-on-yellow"
			>
				_____
			</span>
		{:else}
			<span>{p.base}</span>
		{/if}
	{/each}
</span>
