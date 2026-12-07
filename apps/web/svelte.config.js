import adapter from '@sveltejs/adapter-auto';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: vitePreprocess(),

	// Enforce Svelte 5 Runes mode on all Duro project files while allowing 3rd-party packages to self-detect
	vitePlugin: {
		dynamicCompileOptions({ filename }) {
			if (!filename.includes('node_modules')) {
				return { runes: true };
			}
		}
	},

	kit: {
		adapter: adapter(),
		alias: {
			$components: 'src/lib/components',
			$runes: 'src/lib/runes',
			$actions: 'src/lib/actions',
			$db: 'src/lib/db',
			$api: 'src/lib/api',
			$workers: 'src/lib/workers',
			$japanese: 'src/lib/japanese',
			$types: 'src/lib/types'
		},
		prerender: {
			handleHttpError: 'warn'
		}
	}
};

export default config;
