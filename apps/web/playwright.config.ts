import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const apiDir = path.resolve(__dirname, '../api');
const apiBin = path.join(apiDir, 'bin', 'duro-api');
const goApiOrigin = process.env.GO_API_DEV_TARGET ?? 'http://127.0.0.1:8080';
const tmpRuntimeDbPath = path.join(
	os.tmpdir(),
	`duro-playwright-runtime-${process.pid}`,
	'duro_runtime.db'
);

const cleanProcessEnv: Record<string, string> = Object.fromEntries(
	Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)
);

export default defineConfig({
	testDir: './tests',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	reporter: 'list',
	use: {
		baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:4173',
		trace: 'on-first-retry'
	},
	projects: [
		{
			name: 'desktop-chromium',
			use: {
				...devices['Desktop Chrome'],
				viewport: { width: 1440, height: 900 }
			}
		},
		{
			name: 'mobile-chromium',
			use: {
				...devices['Pixel 7'],
				viewport: { width: 390, height: 844 }
			}
		}
	],
	webServer: [
		{
			command: existsSync(apiBin) ? './bin/duro-api' : 'CGO_ENABLED=0 go run ./cmd/server',
			cwd: apiDir,
			url: `${goApiOrigin}/readyz`,
			reuseExistingServer: !process.env.CI,
			timeout: 120_000,
			env: {
				...cleanProcessEnv,
				PORT: '8080',
				DURO_RUNTIME_DB_PATH: process.env.DURO_RUNTIME_DB_PATH ?? tmpRuntimeDbPath
			}
		},
		{
			command: 'pnpm run build && pnpm run preview --port 4173',
			port: 4173,
			reuseExistingServer: !process.env.CI,
			timeout: 120_000,
			env: {
				...cleanProcessEnv,
				GO_API_DEV_TARGET: goApiOrigin
			}
		}
	]
});
