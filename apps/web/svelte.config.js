import fs from 'node:fs';
import path from 'node:path';
import adapterAuto from '@sveltejs/adapter-auto';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/**
 * Built-in SvelteKit 2 static SPA adapter (`index.html` + `404.html` + `.nojekyll`)
 * enabled via `DURO_ADAPTER=static` for GitHub Pages, Nginx containers, and static CDNs.
 * @param {string} out
 * @returns {import('@sveltejs/kit').Adapter}
 */
function createStaticSpaAdapter(out = 'build') {
	return {
		name: 'duro-adapter-static-spa',
		async adapt(builder) {
			builder.rimraf(out);
			builder.mkdirp(out);
			builder.generateEnvModule();
			builder.writeClient(out);
			builder.writePrerendered(out);

			const fallback404 = path.join(out, '404.html');
			await builder.generateFallback(fallback404);

			const indexHtml = path.join(out, 'index.html');
			if (!fs.existsSync(indexHtml)) {
				fs.copyFileSync(fallback404, indexHtml);
			}
			fs.writeFileSync(path.join(out, '.nojekyll'), '');
			builder.log.minor(`Wrote static SPA bundle (index.html + 404.html) to "${out}"`);
		}
	};
}

const rawBasePath = (process.env.BASE_PATH ?? '').trim().replace(/\/$/, '');
const normalizedBasePath = /** @type {'' | `/${string}`} */ (
	rawBasePath && !rawBasePath.startsWith('/') ? `/${rawBasePath}` : rawBasePath
);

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
		adapter: process.env.DURO_ADAPTER === 'static' ? createStaticSpaAdapter('build') : adapterAuto(),
		paths: {
			base: normalizedBasePath
		},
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
