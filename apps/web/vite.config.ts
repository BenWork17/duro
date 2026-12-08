import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, type Plugin, type ProxyOptions } from 'vite';

const goApiTarget = process.env.GO_API_DEV_TARGET ?? 'http://127.0.0.1:8080';

/**
 * Normalizes HTTP/1.1 absolute-form request targets (`GET http://localhost:4173/api/...`)
 * sent by forward/sandbox proxies into origin-form (`/api/...`) before Vite's
 * `proxyMiddleware` (`url.startsWith('/api')`) and SvelteKit's preview handler run.
 */
function normalizeProxyRequestUrl(): Plugin {
	const stripAbsoluteOrigin = (req: { url?: string }) => {
		if (req.url && /^https?:\/\//i.test(req.url)) {
			try {
				const parsed = new URL(req.url);
				req.url = `${parsed.pathname}${parsed.search}`;
			} catch {
				// Leave malformed URLs untouched
			}
		}
	};

	return {
		name: 'duro-normalize-proxy-request-url',
		configureServer(server) {
			server.middlewares.use((req, _res, next) => {
				stripAbsoluteOrigin(req);
				next();
			});
		},
		configurePreviewServer(server) {
			server.middlewares.use((req, _res, next) => {
				stripAbsoluteOrigin(req);
				next();
			});
		}
	};
}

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
		normalizeProxyRequestUrl(),
		tailwindcss(), // Must precede sveltekit() for Tailwind CSS v4 LightningCSS pipeline
		sveltekit()
	],
	worker: {
		format: 'es'
	},
	server: {
		port: 5173,
		strictPort: true,
		allowedHosts: true,
		proxy: apiProxy
	},
	preview: {
		port: 4173,
		strictPort: true,
		allowedHosts: true,
		proxy: apiProxy
	},
	build: {
		target: 'es2022',
		cssMinify: 'lightningcss'
	}
});
