import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, type ProxyOptions } from 'vite';

const goApiTarget = process.env.GO_API_DEV_TARGET ?? 'http://127.0.0.1:8080';

const apiProxy: Record<string, string | ProxyOptions> = {
	'/api': {
		target: goApiTarget,
		changeOrigin: true,
		secure: false,
		// Preserve flush-safe real-time NDJSON / SSE streaming from Go 1.24 http.ResponseController
		configure: (proxy) => {
			proxy.on('proxyRes', (proxyRes) => {
				const ct = proxyRes.headers['content-type'] ?? '';
				if (ct.includes('application/x-ndjson') || ct.includes('text/event-stream')) {
					proxyRes.headers['cache-control'] = 'no-cache, no-transform';
					proxyRes.headers['x-accel-buffering'] = 'no';
				}
			});
		}
	},
	'/healthz': {
		target: goApiTarget,
		changeOrigin: true
	},
	'/readyz': {
		target: goApiTarget,
		changeOrigin: true
	}
};

export default defineConfig({
	plugins: [
		tailwindcss(), // Must precede sveltekit() for Tailwind CSS v4 LightningCSS pipeline
		sveltekit()
	],
	worker: {
		format: 'es'
	},
	server: {
		port: 5173,
		strictPort: true,
		proxy: apiProxy
	},
	preview: {
		port: 4173,
		strictPort: true,
		proxy: apiProxy
	},
	build: {
		target: 'es2022',
		cssMinify: 'lightningcss'
	}
});
