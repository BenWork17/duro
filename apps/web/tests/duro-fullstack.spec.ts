import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ARTIFACT_DIR =
	process.env.DURO_ARTIFACT_DIR ??
	'/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/b6da6fd7-1b57-44ec-a25f-2ac2efcbe0a6';

const GO_API_ORIGIN = process.env.GO_API_DEV_TARGET ?? 'http://127.0.0.1:8080';
const API_DIR = path.resolve(__dirname, '../../api');
const API_BIN = path.join(API_DIR, 'bin/duro-api');

let spawnedApiProcess: ChildProcess | null = null;

async function isGoApiReady(): Promise<boolean> {
	try {
		const res = await fetch(`${GO_API_ORIGIN}/readyz`);
		if (!res.ok) return false;
		const body = (await res.json()) as { status?: string; dictReady?: boolean; tokenizerReady?: boolean };
		return body.status === 'ok' && body.dictReady === true && body.tokenizerReady === true;
	} catch {
		return false;
	}
}

async function ensureGoApiRunning(): Promise<void> {
	if (await isGoApiReady()) return;

	if (existsSync(API_BIN) && !spawnedApiProcess) {
		const tmpRuntimeDir = path.join(os.tmpdir(), 'duro-playwright-runtime');
		mkdirSync(tmpRuntimeDir, { recursive: true });

		const child = spawn(API_BIN, [], {
			cwd: API_DIR,
			env: {
				...process.env,
				DURO_RUNTIME_DB_PATH: path.join(tmpRuntimeDir, 'duro_runtime.db')
			},
			stdio: 'ignore'
		});
		child.on('error', () => {
			// Another parallel worker may already own port 8080
		});
		spawnedApiProcess = child;
	}

	const deadline = Date.now() + 15_000;
	while (Date.now() < deadline) {
		if (await isGoApiReady()) return;
		await new Promise((resolve) => setTimeout(resolve, 200));
	}

	throw new Error(`Go 1.24 API at ${GO_API_ORIGIN}/readyz did not become ready within 15s`);
}

interface YellowWhiteOffender {
	tag: string;
	text: string;
	bg: string;
	fg: string;
}

/**
 * Runs @axe-core/playwright WCAG 2.1 A/AA analysis (strictly enforcing 0 `color-contrast` violations)
 * AND performs a direct DOM computed-style audit verifying 0 white text (#FFFFFF) on any yellow background
 * (#F5B800, #FACC15, #FEF3C7, #FEF9C3, #FDE68A).
 */
async function assertWcagContrastAndNoWhiteOnYellow(page: Page, screenName: string): Promise<void> {
	const axeResults = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
		.analyze();

	const contrastViolations = axeResults.violations.filter((v) => v.id === 'color-contrast');
	expect(
		contrastViolations,
		`[${screenName}] Expected 0 WCAG color-contrast violations, found: ${JSON.stringify(
			contrastViolations.map((v) => ({
				id: v.id,
				impact: v.impact,
				nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary }))
			})),
			null,
			2
		)}`
	).toHaveLength(0);

	const whiteOnYellowOffenders = await page.evaluate<YellowWhiteOffender[]>(() => {
		const parseRgb = (raw: string): [number, number, number, number] | null => {
			const m = raw.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/);
			if (!m) return null;
			return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : 1];
		};

		const isWarmYellowBg = (r: number, g: number, b: number, a: number): boolean => {
			if (a < 0.35) return false;
			// Matches #F5B800 (245,184,0), #FACC15 (250,204,21), #FDE68A (253,230,138), #FEF3C7 (254,243,199), #FEF9C3 (254,249,195)
			const isHoneyGold = r >= 220 && g >= 165 && g <= 235 && b <= 65;
			const isYellowTint = r >= 245 && g >= 225 && b >= 120 && b <= 215 && r - b >= 35;
			return isHoneyGold || isYellowTint;
		};

		const isNearWhiteFg = (r: number, g: number, b: number): boolean => {
			return r >= 242 && g >= 242 && b >= 242;
		};

		const offenders: YellowWhiteOffender[] = [];
		const elements = Array.from(document.querySelectorAll<HTMLElement>('body *'));

		for (const el of elements) {
			const rect = el.getBoundingClientRect();
			if (rect.width === 0 || rect.height === 0) continue;
			const style = window.getComputedStyle(el);
			if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) {
				continue;
			}

			const directText = Array.from(el.childNodes)
				.filter((n) => n.nodeType === Node.TEXT_NODE)
				.map((n) => n.textContent?.trim() ?? '')
				.join('')
				.trim();
			if (!directText) continue;

			const bg = parseRgb(style.backgroundColor);
			const fg = parseRgb(style.color);
			if (!bg || !fg) continue;

			if (isWarmYellowBg(bg[0], bg[1], bg[2], bg[3]) && isNearWhiteFg(fg[0], fg[1], fg[2])) {
				offenders.push({
					tag: el.tagName.toLowerCase(),
					text: directText.slice(0, 60),
					bg: style.backgroundColor,
					fg: style.color
				});
			}
		}
		return offenders;
	});

	expect(
		whiteOnYellowOffenders,
		`[${screenName}] Forbidden white text on yellow surface detected`
	).toHaveLength(0);
}

function attachRuntimeMonitors(page: Page): { assertCleanRuntime: () => void } {
	const pageErrors: string[] = [];
	const apiErrors: string[] = [];

	page.on('pageerror', (err) => {
		pageErrors.push(err.message);
	});

	page.on('response', (res) => {
		const url = res.url();
		if ((url.includes('/api/v1/') || url.endsWith('/readyz')) && res.status() >= 400) {
			apiErrors.push(`${res.status()} ${res.request().method()} ${url}`);
		}
	});

	return {
		assertCleanRuntime: () => {
			expect(pageErrors, `Uncaught browser page errors: ${pageErrors.join(' | ')}`).toHaveLength(0);
			expect(apiErrors, `Backend API 4xx/5xx errors: ${apiErrors.join(' | ')}`).toHaveLength(0);
		}
	};
}

test.beforeAll(async () => {
	mkdirSync(ARTIFACT_DIR, { recursive: true });
	await ensureGoApiRunning();
});

test.afterAll(async () => {
	if (spawnedApiProcess && !spawnedApiProcess.killed) {
		spawnedApiProcess.kill('SIGTERM');
		spawnedApiProcess = null;
	}
});

test.describe('Duro Milestone 1 Full-Stack Live E2E & WCAG Verification', () => {
	test('Luồng 1: Dashboard Figma (Desktop 1440x900 & Mobile 390x844), Learning Profile Rail & Axe WCAG', async ({
		page
	}, testInfo) => {
		const monitor = attachRuntimeMonitors(page);
		const isMobile = testInfo.project.name === 'mobile-chromium';

		// Verify SvelteKit -> Go 1.24 /readyz proxy is live
		const readyRes = await page.request.get('/readyz');
		expect(readyRes.status()).toBe(200);
		const readyBody = (await readyRes.json()) as {
			status: string;
			dictReady: boolean;
			tokenizerReady: boolean;
		};
		expect(readyBody.status).toBe('ok');
		expect(readyBody.dictReady).toBe(true);
		expect(readyBody.tokenizerReady).toBe(true);

		await page.goto('/', { waitUntil: 'networkidle' });

		// Hero "15 Phút Chống Quên Hôm Nay"
		const heroHeading = page.getByRole('heading', {
			name: /15 Phút Chống Quên Hôm Nay/i
		});
		await expect(heroHeading).toBeVisible();
		await expect(page.getByRole('link', { name: /Bắt đầu 15 phút chống quên/i })).toBeVisible();
		await expect(page.getByRole('heading', { name: /Tiếp tục lộ trình đang học/i })).toBeVisible();

		if (!isMobile) {
			// Desktop 1440x900: Verify Right Learning Profile Rail is visible in 3-zone Hybrid App Shell
			await expect(page.getByText('Hồ sơ học tập').first()).toBeVisible();
			await expect(page.getByText('Hoạt động & Độ nhớ 7 ngày').first()).toBeVisible();
		} else {
			// Mobile 390x844: Verify Mobile Bottom Navigation Bar is visible with ergonomic touch targets
			const mobileNav = page.getByRole('navigation', { name: /Điều hướng di động/i });
			await expect(mobileNav).toBeVisible();
		}

		// WCAG 2.1 AA color-contrast + 0 white-on-yellow check
		await assertWcagContrastAndNoWhiteOnYellow(
			page,
			isMobile ? 'Dashboard Mobile 390x844' : 'Dashboard Desktop 1440x900'
		);

		const screenshotName = isMobile ? 'ui_mobile_dashboard.png' : 'ui_dashboard_figma.png';
		await page.screenshot({
			path: path.join(ARTIFACT_DIR, screenshotName),
			fullPage: false
		});

		monitor.assertCleanRuntime();
	});

	test('Luồng 2: Mazii Search 5 Tab + De-inflection (食べさせられなかった -> 食べる) + Translate Kagome Go API', async ({
		page
	}, testInfo) => {
		const monitor = attachRuntimeMonitors(page);
		const isMobile = testInfo.project.name === 'mobile-chromium';

		// 1. Live Go API De-inflection + FTS5 Search verification through SvelteKit /api proxy
		const apiSearchStart = Date.now();
		const apiSearchRes = await page.request.get(
			'/api/v1/dict/search?q=%E9%A3%9F%E3%81%B9%E3%81%95%E3%81%9B%E3%82%89%E3%82%8C%E3%81%AA%E3%81%8B%E3%81%A3%E3%81%9F&tab=vocab'
		);
		const apiSearchMs = Date.now() - apiSearchStart;
		expect(apiSearchRes.status()).toBe(200);
		expect(apiSearchMs).toBeLessThan(500);
		const apiSearchJson = (await apiSearchRes.json()) as {
			deinflectionHint?: { matchedBaseForm?: string; chainVi?: string[] };
			vocabItems?: Array<{ kanjiHeadword: string; conjugations?: unknown[] }>;
		};
		expect(apiSearchJson.deinflectionHint?.matchedBaseForm).toBe('食べる');
		expect((apiSearchJson.deinflectionHint?.chainVi ?? []).length).toBeGreaterThanOrEqual(2);

		// 2. Open /search?q=食べさせられなかった in browser
		await page.goto('/search?q=%E9%A3%9F%E3%81%B9%E3%81%95%E3%81%9B%E3%82%89%E3%82%8C%E3%81%AA%E3%81%8B%E3%81%A3%E3%81%9F', {
			waitUntil: 'networkidle'
		});

		// Verify all 5 Mazii tabs
		const tablist = page.getByRole('tablist', { name: /5 chế độ tra cứu từ điển/i });
		await expect(tablist).toBeVisible();
		for (const tabLabel of ['Từ vựng', 'Hán tự', 'Ngữ pháp', 'Câu mẫu', 'Nhật–Nhật']) {
			await expect(tablist.getByRole('tab', { name: new RegExp(tabLabel, 'i') })).toBeVisible();
		}

		// Verify De-inflection banner restoring 食べさせられなかった -> 食べる
		await expect(page.getByText(/Đã nhận diện từ đã chia/i)).toBeVisible();
		await expect(page.getByRole('button', { name: '食べる', exact: true }).first()).toBeVisible();

		// Verify Pitch Accent SVG diagram & 15-form Conjugation Table
		await expect(page.locator('svg[role="img"][aria-label*="Trọng âm"]').first()).toBeVisible();
		await expect(page.getByText(/Bảng chia 15 thể \(食べる\)/i)).toBeVisible();

		const expand15Btn = page.getByRole('button', { name: /Xem đủ 15 thể/i }).first();
		if (await expand15Btn.isVisible()) {
			await expand15Btn.click();
			await expect(page.getByRole('button', { name: /Thu gọn 6 thể chính/i }).first()).toBeVisible();
		}

		if (!isMobile) {
			// Verify Right Contextual Study Rail Kanji breakdown for 食 (THỰC)
			await expect(page.getByText(/Chữ Hán trong từ/i)).toBeVisible();
			await expect(page.getByText('THỰC').first()).toBeVisible();
		}

		await assertWcagContrastAndNoWhiteOnYellow(page, 'Mazii Search 5-Tab De-inflection');

		if (!isMobile) {
			await page.screenshot({
				path: path.join(ARTIFACT_DIR, 'ui_search_mazii.png'),
				fullPage: false
			});
		}

		// 3. Open /translate and verify live Kagome v2 Go API morphological tokenization
		const tokenizePromise = page.waitForResponse(
			(res) => res.url().includes('/api/v1/nlp/tokenize') && res.status() === 200
		);
		await page.goto('/translate', { waitUntil: 'domcontentloaded' });
		const tokenizeRes = await tokenizePromise;
		const tokenizeJson = (await tokenizeRes.json()) as {
			tokens: Array<{ surface: string; baseForm: string }>;
			fullRubyNotation: string;
		};
		expect(tokenizeJson.tokens.length).toBeGreaterThan(5);
		expect(tokenizeJson.fullRubyNotation).toContain('[日本語]{にほんご}');

		await expect(
			page.getByRole('heading', { name: /Dịch & Phân Tích Hình Thái Học Tiếng Nhật/i })
		).toBeVisible();
		await assertWcagContrastAndNoWhiteOnYellow(page, 'Translate Kagome Analyzer');

		monitor.assertCleanRuntime();
	});

	test('Luồng 3: Vở Tập Chép Kanji 3 Giai đoạn (/kanji-studio?kanji=勉,強), Chấm nét & Xuất PDF A4 Vector', async ({
		page
	}, testInfo) => {
		const monitor = attachRuntimeMonitors(page);
		const isMobile = testInfo.project.name === 'mobile-chromium';

		// Verify live Go KanjiVG API returns 32-point equidistant stroke vectors for 勉
		const vgRes = await page.request.get('/api/v1/kanji/%E5%8B%89/vg');
		expect(vgRes.status()).toBe(200);
		const vgData = (await vgRes.json()) as {
			strokes: Array<{ index: number; points32: Array<{ x: number; y: number }> }>;
		};
		expect(vgData.strokes.length).toBe(10);
		expect(vgData.strokes[0]?.points32.length).toBe(32);

		await page.goto('/kanji-studio?kanji=%E5%8B%89,%E5%BC%B7', { waitUntil: 'networkidle' });

		await expect(
			page.getByRole('heading', { name: /Phòng Tập Chép Hán Tự Nhật Bản/i })
		).toBeVisible();
		await expect(page.getByText('MIỄN').first()).toBeVisible();

		// Verify 10-cell Genkouyoushi 田 ribbon & 3-stage scaffolding badges
		await expect(page.getByText(/GĐ 1: Tập tô dẫn đường/i)).toBeVisible();
		await expect(page.getByText(/GĐ 2: Mờ dần/i)).toBeVisible();
		await expect(page.getByText(/GĐ 3: Chép nhớ ngữ cảnh/i)).toBeVisible();
		for (let i = 1; i <= 10; i++) {
			await expect(page.getByRole('button', { name: `Ô tập chép số ${i}`, exact: true })).toBeVisible();
		}

		// Simulate drawing stroke #1 of 勉 onto the magnified pointer canvas using KanjiVG points32
		const padCanvas = page.getByLabel('Khung tập viết chữ Hán phóng đại Ô 1');
		await expect(padCanvas).toBeVisible();
		await padCanvas.scrollIntoViewIfNeeded();
		const box = await padCanvas.boundingBox();
		const stroke1Pts = vgData.strokes[0]?.points32 ?? [];
		if (box && stroke1Pts.length >= 2) {
			const toScreen = (pt: { x: number; y: number }) => ({
				x: box.x + (pt.x / 109) * box.width,
				y: box.y + (pt.y / 109) * box.height
			});
			const first = toScreen(stroke1Pts[0]!);
			await page.mouse.move(first.x, first.y);
			await page.mouse.down();
			for (let idx = 4; idx < stroke1Pts.length; idx += 4) {
				const p = toScreen(stroke1Pts[idx]!);
				await page.mouse.move(p.x, p.y);
			}
			const last = toScreen(stroke1Pts[stroke1Pts.length - 1]!);
			await page.mouse.move(last.x, last.y);
			await page.mouse.up();
		}

		// Axe WCAG scan on Genkouyoushi Copybook view
		await assertWcagContrastAndNoWhiteOnYellow(page, 'Kanji Copybook Studio');

		if (!isMobile) {
			await page.screenshot({
				path: path.join(ARTIFACT_DIR, 'ui_kanji_copybook.png'),
				fullPage: false
			});
		}

		// Open Printable A4 Vector PDF Worksheet Modal & verify live SVG A4 sheet + WCAG contrast
		await page
			.getByRole('button', { name: /Xuất PDF A4 \(2 chữ\)/i })
			.first()
			.click();

		const pdfDialog = page.getByRole('dialog');
		await expect(pdfDialog).toBeVisible();
		await expect(
			pdfDialog.getByRole('heading', { name: /Xuất PDF Vở Tập Chép Vector Chuẩn A4/i })
		).toBeVisible();
		await expect(pdfDialog.locator('svg[viewBox="0 0 210 297"]').first()).toBeVisible();

		await assertWcagContrastAndNoWhiteOnYellow(page, 'Kanji A4 Vector PDF Modal');

		await pdfDialog.getByRole('button', { name: /Đóng hộp thoại xuất PDF/i }).click();
		await expect(pdfDialog).toBeHidden();

		monitor.assertCleanRuntime();
	});

	test('Luồng 4: Trung tâm FSRS (/study) & Đồ thị Thanh phù Hán Việt 青 -> セイ + Ma trận Ngữ pháp (/study/knowledge-graph)', async ({
		page
	}, testInfo) => {
		const monitor = attachRuntimeMonitors(page);
		const isMobile = testInfo.project.name === 'mobile-chromium';

		// 1. Open /study FSRS v5 Hub
		await page.goto('/study', { waitUntil: 'networkidle' });
		await expect(
			page.getByRole('heading', { name: /15 Phút Chống Quên Hôm Nay/i })
		).toBeVisible();
		await expect(page.getByText(/Sắp quên \(70%\)/i)).toBeVisible();
		await expect(page.getByText(/Ghost & Leech \(20%\)/i)).toBeVisible();
		await assertWcagContrastAndNoWhiteOnYellow(page, 'FSRS Study Hub');

		// 2. Open /study/knowledge-graph — 5-Color Mastery Map & Phonetic Series Graph 青 (THANH/TÌNH/TINH -> セイ)
		await page.goto('/study/knowledge-graph', { waitUntil: 'networkidle' });
		await expect(
			page.getByRole('heading', { name: /Toàn cảnh Sức khỏe Trí nhớ Cá nhân/i })
		).toBeVisible();
		await expect(
			page.getByRole('heading', { name: /Đồ thị Thanh phù & Gia đình Từ ghép/i })
		).toBeVisible();

		// Verify Phonetic cluster 青 (THANH / TÌNH / TINH -> セイ)
		await expect(page.getByText(/THANH/i).first()).toBeVisible();
		await expect(page.getByText(/セイ/).first()).toBeVisible();

		await assertWcagContrastAndNoWhiteOnYellow(page, 'Knowledge Graph & Phonetic Series 青');

		if (!isMobile) {
			await page.screenshot({
				path: path.join(ARTIFACT_DIR, 'ui_knowledge_fsrs.png'),
				fullPage: false
			});
		}

		// Switch to 12-Axis Grammar Contrast Matrix and verify Go API sync + WCAG contrast
		await page.getByRole('button', { name: /Ma trận Đối chiếu 12 Trục Ngữ pháp/i }).click();
		await expect(
			page.getByRole('heading', { name: /Ma trận Đối chiếu Trực diện Các Mẫu Ngữ pháp Dễ Nhầm/i })
		).toBeVisible();
		await assertWcagContrastAndNoWhiteOnYellow(page, '12-Axis Grammar Contrast Matrix');

		monitor.assertCleanRuntime();
	});

	test('Luồng 5: Gia sư Duro AI Sensei (<ruby> Streaming) + Đọc báo (/reading) + Phòng thi JLPT CBT (/jlpt)', async ({
		page
	}, testInfo) => {
		const monitor = attachRuntimeMonitors(page);
		const isMobile = testInfo.project.name === 'mobile-chromium';

		// 1. Verify /reading Graded Japanese News
		await page.goto('/reading', { waitUntil: 'networkidle' });
		await expect(
			page.getByRole('heading', { name: /Đọc Báo Tiếng Nhật Phân Cấp/i })
		).toBeVisible();
		await expect(page.getByText(/Duro Easy & Hard News/i).first()).toBeVisible();
		await assertWcagContrastAndNoWhiteOnYellow(page, 'Reading News Hub');

		// 2. Verify /jlpt CBT Mock Test Center
		await page.goto('/jlpt', { waitUntil: 'networkidle' });
		await expect(
			page.getByRole('heading', { name: /Luyện Đề Thi Thử JLPT \(N5 → N1\) & JFT-Basic A2/i })
		).toBeVisible();
		await assertWcagContrastAndNoWhiteOnYellow(page, 'JLPT CBT Exam Center');

		// 3. Verify /ai-sensei Kaiwa Roleplay Studio + Contextual Micro-Tutor Drawer live NDJSON <ruby> streaming
		await page.goto('/ai-sensei', { waitUntil: 'networkidle' });
		await expect(
			page.getByRole('heading', { name: /Gia sư Ngữ cảnh Tức thì/i })
		).toBeVisible();

		// Trigger live `✨ Hỏi Duro AI` Contextual Micro-Tutor Drawer via Go API `/api/v1/ai/explain`
		const aiStreamResponsePromise = page.waitForResponse(
			(res) => res.url().includes('/api/v1/ai/explain') && res.status() === 200
		);
		await page.getByRole('button', { name: /Từ vựng: わかる vs 知る/i }).click();
		await aiStreamResponsePromise;

		const drawer = page.getByRole('complementary', {
			name: /Ngăn kéo Gia sư ngữ cảnh Duro AI Sensei/i
		});
		await expect(drawer).toBeVisible();

		// Wait until streaming finishes and rendered <ruby class="duro-ruby"> elements appear cleanly
		await expect(drawer.locator('ruby.duro-ruby').first()).toBeVisible({ timeout: 20_000 });
		await expect(drawer.locator('ruby.duro-ruby rt').first()).toBeVisible();

		// Wait briefly for trailing chunks to settle if live LLM streaming is active
		await page
			.waitForFunction(
				() => {
					const aside = document.querySelector(
						'aside[aria-label="Ngăn kéo Gia sư ngữ cảnh Duro AI Sensei"]'
					);
					if (!aside) return false;
					const stopBtn = aside.querySelector('button[aria-label*="Dừng"]');
					return !stopBtn && aside.querySelectorAll('ruby.duro-ruby').length >= 1;
				},
				{ timeout: 25_000 }
			)
			.catch(() => {
				// Proceed to ruby & XSS assertions even if UI omits stop button label
			});

		// Verify ZERO leaked raw [Kanji]{furigana} bracket syntax and ZERO <script> XSS injection
		const drawerText = (await drawer.textContent()) ?? '';
		expect(drawerText).not.toMatch(/\[[^[\]]+\]\{[^{}]+\}/);
		expect(drawerText.toLowerCase()).not.toContain('<script>');
		const injectedScripts = await drawer.locator('script').count();
		expect(injectedScripts).toBe(0);

		await assertWcagContrastAndNoWhiteOnYellow(page, 'Duro AI Sensei Studio & Drawer');

		if (!isMobile) {
			await page.screenshot({
				path: path.join(ARTIFACT_DIR, 'ui_ai_sensei.png'),
				fullPage: false
			});
		}

		monitor.assertCleanRuntime();
	});
});
