import { searchDictionary } from '$api/client';
import type { SearchDirection, SearchResponse, SearchTab } from '$types/contracts';
import type { PageLoad } from './$types';

const VALID_TABS = new Set<SearchTab>(['vocab', 'kanji', 'grammar', 'examples', 'jaja']);
const VALID_DIRS = new Set<SearchDirection>(['auto', 'javi', 'vija']);

export const load: PageLoad = async ({ url, fetch }) => {
	const q = (url.searchParams.get('q') ?? '').trim();
	const rawTab = (url.searchParams.get('tab') ?? 'vocab') as SearchTab;
	const rawDir = (url.searchParams.get('dir') ?? 'auto') as SearchDirection;
	const jlpt = url.searchParams.get('jlpt') ?? '';
	const radicalsParam = url.searchParams.get('radicals') ?? '';
	const radicals = radicalsParam
		? radicalsParam
				.split(',')
				.map((s) => s.trim())
				.filter(Boolean)
		: [];

	const tab: SearchTab = VALID_TABS.has(rawTab) ? rawTab : 'vocab';
	const dir: SearchDirection = VALID_DIRS.has(rawDir) ? rawDir : 'auto';

	// Allow browsing by JLPT filter or Grammar/Kanji tabs even when search query `q` is empty
	let result: SearchResponse | null = null;
	if (q || radicals.length > 0 || jlpt || tab === 'grammar' || tab === 'kanji') {
		result = await searchDictionary({
			q,
			tab,
			dir,
			jlpt: jlpt || undefined,
			radicals,
			limit: 24,
			fetchFn: fetch
		});
	}

	return {
		query: q,
		tab,
		dir,
		jlpt,
		radicals,
		result
	};
};
