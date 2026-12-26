import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LOCAL_ARTIFACT_DIR = path.resolve(__dirname, '../test-results/ui-artifacts');

function resolveScreenshotMirrorDirs(): string[] {
	const extraDirs: string[] = [];
	if (process.env.DURO_ARTIFACT_DIR) {
		extraDirs.push(path.resolve(process.env.DURO_ARTIFACT_DIR));
	}
	return Array.from(new Set(extraDirs)).filter((dir) => dir !== LOCAL_ARTIFACT_DIR);
}

async function saveUiScreenshot(page: Page, fileName: string): Promise<void> {
	mkdirSync(LOCAL_ARTIFACT_DIR, { recursive: true });
	const primaryPath = path.join(LOCAL_ARTIFACT_DIR, fileName);
	await page.screenshot({
		path: primaryPath,
		fullPage: false
	});

	for (const mirrorDir of resolveScreenshotMirrorDirs()) {
		try {
			if (existsSync(mirrorDir)) {
				copyFileSync(primaryPath, path.join(mirrorDir, fileName));
			} else if (process.env.DURO_ARTIFACT_DIR) {
				mkdirSync(mirrorDir, { recursive: true });
				copyFileSync(primaryPath, path.join(mirrorDir, fileName));
			}
		} catch {
			// Safe no-op in read-only CI containers
		}
	}
}

interface YellowWhiteOffender {
	tag: string;
	text: string;
	bg: string;
	fg: string;
}

/**
 * Runs @axe-core/playwright WCAG 2.1 A/AA analysis (strictly enforcing 0 WCAG violations,
 * including 0 `aria-required-children` and 0 `color-contrast` violations) AND performs
 * a direct DOM computed-style audit verifying 0 white text (#FFFFFF) on any warm yellow background.
 */
async function assertWcagContrastAndNoWhiteOnYellow(page: Page, screenName: string): Promise<void> {
	const axeResults = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
		.analyze();

	const ariaRequiredChildrenViolations = axeResults.violations.filter(
		(v) => v.id === 'aria-required-children'
	);
	expect(
		ariaRequiredChildrenViolations,
		`[${screenName}] Expected 0 WAI-ARIA aria-required-children violations`
	).toHaveLength(0);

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

	expect(
		axeResults.violations,
		`[${screenName}] Expected 0 WCAG 2.1 A/AA violations, found: ${JSON.stringify(
			axeResults.violations.map((v) => ({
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
			const m = raw.match(
				/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/
			);
			if (!m) return null;
			return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : 1];
		};

		const isWarmYellowBg = (r: number, g: number, b: number, a: number): boolean => {
			if (a < 0.35) return false;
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

async function readDuroIdbStoreAll<T = Record<string, unknown>>(
	page: Page,
	storeName: string
): Promise<T[]> {
	return page.evaluate<T[], string>((targetStore) => {
		return new Promise<T[]>((resolve, reject) => {
			const openReq = window.indexedDB.open('DuroUnifiedDB');
			openReq.onerror = () => reject(openReq.error ?? new Error('Failed to open DuroUnifiedDB'));
			openReq.onsuccess = () => {
				const db = openReq.result;
				if (!db.objectStoreNames.contains(targetStore)) {
					db.close();
					resolve([]);
					return;
				}
				const tx = db.transaction(targetStore, 'readonly');
				const store = tx.objectStore(targetStore);
				const allReq = store.getAll();
				allReq.onsuccess = () => {
					const rows = (allReq.result ?? []) as T[];
					db.close();
					resolve(rows);
				};
				allReq.onerror = () => {
					const err = allReq.error;
					db.close();
					reject(err ?? new Error(`Failed to read store ${targetStore}`));
				};
			};
		});
	}, storeName);
}

interface EmojiUiOffender {
	tag: string;
	role: string;
	text: string;
	emojis: string[];
}

/**
 * Check 5: Verifies 0 raw OS Extended_Pictographic emoji characters appear inside
 * any visible <button>, <a>, tab/switch/option control, or rounded badge/pill UI element.
 */
async function assertZeroRawEmojiInUiControls(page: Page, screenName: string): Promise<void> {
	const offenders = await page.evaluate<EmojiUiOffender[]>(() => {
		const emojiRegex = /\p{Extended_Pictographic}/gu;
		const selector = [
			'button',
			'a',
			'[role="button"]',
			'[role="tab"]',
			'[role="switch"]',
			'[role="option"]',
			'span[class*="rounded-full"]',
			'div[class*="rounded-full"]',
			'[class*="badge"]',
			'[class*="pill"]'
		].join(',');

		const seen = new Set<HTMLElement>();
		const results: EmojiUiOffender[] = [];

		for (const el of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
			if (seen.has(el)) continue;
			seen.add(el);
			const rect = el.getBoundingClientRect();
			if (rect.width === 0 || rect.height === 0) continue;
			const style = window.getComputedStyle(el);
			if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) {
				continue;
			}
			const rawText = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
			if (!rawText) continue;
			const matched = rawText.match(emojiRegex);
			if (matched && matched.length > 0) {
				results.push({
					tag: el.tagName.toLowerCase(),
					role: el.getAttribute('role') ?? '',
					text: rawText.slice(0, 80),
					emojis: Array.from(new Set(matched))
				});
			}
		}
		return results;
	});

	expect(
		offenders,
		`[${screenName}] Expected 0 raw OS emojis in buttons/links/badges/pills, found: ${JSON.stringify(offenders)}`
	).toHaveLength(0);
}

interface OffPaletteOffender {
	tag: string;
	className: string;
	text: string;
	bg: string;
}

/**
 * Check 3: Audits computed `backgroundColor` across visible cards, badges, and pills on
 * `/study` & `/study/knowledge-graph` to confirm 0 sky-blue, mint-green, cyan, teal, or purple
 * rainbow surfaces break the unified Warm Cream (#FFFDF7) & Honey Gold (#F5B800) palette.
 */
async function assertWarmCreamHoneyPaletteOnly(page: Page, screenName: string): Promise<void> {
	const offenders = await page.evaluate<OffPaletteOffender[]>(() => {
		const parseRgb = (raw: string): [number, number, number, number] | null => {
			const m = raw.match(
				/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/
			);
			if (!m) return null;
			return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : 1];
		};

		const found: OffPaletteOffender[] = [];
		for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
			const rect = el.getBoundingClientRect();
			if (rect.width === 0 || rect.height === 0) continue;
			const style = window.getComputedStyle(el);
			if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) {
				continue;
			}
			const parsed = parseRgb(style.backgroundColor);
			if (!parsed) continue;
			const [r, g, b, a] = parsed;
			if (a < 0.12) continue;

			// In Duro's Warm Cream / Champagne / Honey Gold / Espresso / Semantic Red system,
			// R >= G >= B always holds (within 1-2 rounding units). Cool mint/emerald (G > R)
			// and sky-blue/cyan/indigo/purple (B > R or B >> G) violate the warm monochromatic system.
			const isCoolMintOrGreen = g - r >= 8;
			const isCoolBlueOrPurple = b - r >= 8 || (b - g >= 12 && b >= 120);

			if (isCoolMintOrGreen || isCoolBlueOrPurple) {
				found.push({
					tag: el.tagName.toLowerCase(),
					className: (typeof el.className === 'string' ? el.className : '').slice(0, 80),
					text: (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60),
					bg: style.backgroundColor
				});
			}
		}
		return found;
	});

	expect(
		offenders,
		`[${screenName}] Expected 0 off-brand sky-blue / mint-green / purple surfaces, found: ${JSON.stringify(offenders)}`
	).toHaveLength(0);
}

interface CanvasBufferAudit {
	width: number;
	height: number;
	totalPixels: number;
	opaqueBlackPixels: number;
	inkPixels: number;
	transparentPixels: number;
	opaqueBlackRatio: number;
	transparentRatio: number;
	cssBgColor: string;
}

async function auditCanvasBufferPixels(canvasLocator: Locator): Promise<CanvasBufferAudit> {
	return canvasLocator.evaluate((el): CanvasBufferAudit => {
		const canvas = el as HTMLCanvasElement;
		const ctx = canvas.getContext('2d');
		const cssBgColor = window.getComputedStyle(canvas).backgroundColor;
		if (!ctx || canvas.width === 0 || canvas.height === 0) {
			return {
				width: canvas.width,
				height: canvas.height,
				totalPixels: 0,
				opaqueBlackPixels: 0,
				inkPixels: 0,
				transparentPixels: 0,
				opaqueBlackRatio: 0,
				transparentRatio: 1,
				cssBgColor
			};
		}
		const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
		const data = img.data;
		const totalPixels = canvas.width * canvas.height;
		let opaqueBlackPixels = 0;
		let inkPixels = 0;
		let transparentPixels = 0;

		for (let i = 0; i < data.length; i += 4) {
			const r = data[i]!;
			const g = data[i + 1]!;
			const b = data[i + 2]!;
			const a = data[i + 3]!;
			if (a === 0) {
				transparentPixels += 1;
			} else if (a >= 160 && r <= 55 && g <= 55 && b <= 55) {
				inkPixels += 1;
				if (a >= 220 && r <= 35 && g <= 35 && b <= 35) {
					opaqueBlackPixels += 1;
				}
			}
		}

		return {
			width: canvas.width,
			height: canvas.height,
			totalPixels,
			opaqueBlackPixels,
			inkPixels,
			transparentPixels,
			opaqueBlackRatio: totalPixels > 0 ? opaqueBlackPixels / totalPixels : 0,
			transparentRatio: totalPixels > 0 ? transparentPixels / totalPixels : 1,
			cssBgColor
		};
	});
}

interface CompositedPadAudit {
	totalPixels: number;
	opaqueBlackRatio: number;
	warmCreamRatio: number;
	darkStrokePixels: number;
	wrapperBgColor: string;
}

/**
 * Captures an actual composited PNG screenshot of the writing pad wrapper and inspects
 * rendered pixels so even GPU/compositor scanout black-box regressions (`desynchronized: true`)
 * are deterministically caught alongside `ctx.getImageData()`.
 */
async function auditCompositedPadScreenshot(
	page: Page,
	wrapperLocator: Locator
): Promise<CompositedPadAudit> {
	const wrapperBgColor = await wrapperLocator.evaluate(
		(el) => window.getComputedStyle(el).backgroundColor
	);
	const pngBase64 = (await wrapperLocator.screenshot({ animations: 'disabled' })).toString('base64');

	const decoded = await page.evaluate<
		Omit<CompositedPadAudit, 'wrapperBgColor'>,
		string
	>(async (b64) => {
		const img = new Image();
		await new Promise<void>((resolve, reject) => {
			img.onload = () => resolve();
			img.onerror = () => reject(new Error('Failed to decode pad screenshot PNG'));
			img.src = `data:image/png;base64,${b64}`;
		});
		const off = document.createElement('canvas');
		off.width = img.naturalWidth;
		off.height = img.naturalHeight;
		const offCtx = off.getContext('2d')!;
		offCtx.drawImage(img, 0, 0);
		const pixels = offCtx.getImageData(0, 0, off.width, off.height).data;
		const totalPixels = off.width * off.height;
		let opaqueBlackPixels = 0;
		let warmCreamPixels = 0;
		let darkStrokePixels = 0;

		for (let i = 0; i < pixels.length; i += 4) {
			const r = pixels[i]!;
			const g = pixels[i + 1]!;
			const b = pixels[i + 2]!;
			const a = pixels[i + 3]!;
			if (a >= 200 && r <= 42 && g <= 42 && b <= 42) {
				opaqueBlackPixels += 1;
				darkStrokePixels += 1;
			} else if (a >= 200 && r >= 242 && g >= 238 && b >= 224) {
				warmCreamPixels += 1;
			}
		}

		return {
			totalPixels,
			opaqueBlackRatio: totalPixels > 0 ? opaqueBlackPixels / totalPixels : 0,
			warmCreamRatio: totalPixels > 0 ? warmCreamPixels / totalPixels : 0,
			darkStrokePixels
		};
	}, pngBase64);

	return {
		...decoded,
		wrapperBgColor
	};
}

/**
 * Check 1: Draws a real pointer stroke in 0..109 KanjiVG coordinates onto `<canvas>`,
 * verifying BOTH mid-stroke wet ink (`getImageData`) AND post-stroke composited pad pixels
 * never turn solid black (`opaqueBlackRatio < 0.15`), keeping warm cream `#FFFDF7` visible.
 */
async function drawStrokeAndAssertTransparentCanvas(
	page: Page,
	canvasLocator: Locator,
	wrapperLocator: Locator,
	strokePts109: ReadonlyArray<{ x: number; y: number }>,
	label: string
): Promise<void> {
	await expect(canvasLocator).toBeVisible();
	await canvasLocator.scrollIntoViewIfNeeded();
	const box = await canvasLocator.boundingBox();
	expect(box, `[${label}] Expected visible bounding box for <canvas>`).not.toBeNull();
	expect(strokePts109.length, `[${label}] Expected >= 2 stroke points`).toBeGreaterThanOrEqual(2);

	const toScreen = (pt: { x: number; y: number }) => ({
		x: box!.x + (pt.x / 109) * box!.width,
		y: box!.y + (pt.y / 109) * box!.height
	});

	const first = toScreen(strokePts109[0]!);
	await page.mouse.move(first.x, first.y);
	await page.mouse.down();

	const step = Math.max(1, Math.floor(strokePts109.length / 10));
	for (let idx = step; idx < strokePts109.length - 1; idx += step) {
		const p = toScreen(strokePts109[idx]!);
		await page.mouse.move(p.x, p.y);
	}
	const last = toScreen(strokePts109[strokePts109.length - 1]!);
	await page.mouse.move(last.x, last.y);

	// Mid-stroke audit BEFORE mouse.up(): wet ink #1C1917 is actively painted on <canvas>,
	// while > 85% of the <canvas> buffer remains 100% transparent (never flooded #000000).
	const midCanvasAudit = await auditCanvasBufferPixels(canvasLocator);
	expect(
		midCanvasAudit.inkPixels,
		`[${label}] Expected visible wet ink pixels on <canvas> during active stroke`
	).toBeGreaterThan(20);
	expect(
		midCanvasAudit.opaqueBlackRatio,
		`[${label}] Mid-stroke <canvas> opaqueBlackRatio must stay < 0.15`
	).toBeLessThan(0.15);
	expect(
		midCanvasAudit.transparentRatio,
		`[${label}] Mid-stroke <canvas> background must stay > 85% transparent`
	).toBeGreaterThan(0.85);
	expect(midCanvasAudit.cssBgColor).toBe('rgba(0, 0, 0, 0)');

	// Also verify actual Chromium compositor pixels mid-stroke
	const midComposited = await auditCompositedPadScreenshot(page, wrapperLocator);
	expect(
		midComposited.opaqueBlackRatio,
		`[${label}] Mid-stroke composited screenshot opaqueBlackRatio must stay < 0.15`
	).toBeLessThan(0.15);
	expect(
		midComposited.warmCreamRatio,
		`[${label}] Mid-stroke composited screenshot must preserve warm cream #FFFDF7 surface`
	).toBeGreaterThan(0.6);

	await page.mouse.up();

	// Post-stroke audit AFTER mouse.up(): <canvas> clears cleanly & committed SVG stroke is visible over #FFFDF7
	const postCanvasAudit = await auditCanvasBufferPixels(canvasLocator);
	expect(
		postCanvasAudit.opaqueBlackRatio,
		`[${label}] Post-stroke <canvas> opaqueBlackRatio must stay < 0.15`
	).toBeLessThan(0.15);

	const postComposited = await auditCompositedPadScreenshot(page, wrapperLocator);
	expect(
		postComposited.opaqueBlackRatio,
		`[${label}] Post-stroke composited screenshot opaqueBlackRatio must stay < 0.15`
	).toBeLessThan(0.15);
	expect(
		postComposited.warmCreamRatio,
		`[${label}] Post-stroke composited screenshot must keep warm cream #FFFDF7 background`
	).toBeGreaterThan(0.6);
	expect(
		postComposited.darkStrokePixels,
		`[${label}] Post-stroke composited screenshot must clearly display committed ink strokes`
	).toBeGreaterThan(40);
	expect(postComposited.wrapperBgColor).toBe('rgb(255, 253, 247)');
}

/**
 * Check 2: Scrolls editorial news `<img>` illustrations into view (including lazy-loaded cards),
 * verifies `img.complete === true && img.naturalWidth > 200`, and confirms HTTP 200 image delivery.
 */
async function assertIllustratedNewsImagesLoaded(
	page: Page,
	imgSelector: string,
	minExpectedImages: number,
	screenLabel: string
): Promise<void> {
	const imgs = page.locator(imgSelector);
	const total = await imgs.count();
	expect(
		total,
		`[${screenLabel}] Expected at least ${minExpectedImages} editorial news <img> elements`
	).toBeGreaterThanOrEqual(minExpectedImages);

	for (let i = 0; i < total; i++) {
		const item = imgs.nth(i);
		await item.scrollIntoViewIfNeeded();
		await expect
			.poll(
				async () =>
					item.evaluate((el) => {
						const img = el as HTMLImageElement;
						return img.complete && img.naturalWidth > 200 && img.naturalHeight > 100;
					}),
				{
					timeout: 10_000,
					message: `[${screenLabel}] Expected news image #${i + 1} to finish loading with naturalWidth > 200`
				}
			)
			.toBe(true);
	}

	const uniqueSrcs = await imgs.evaluateAll((els) =>
		Array.from(
			new Set(
				els
					.map((el) => (el as HTMLImageElement).currentSrc || (el as HTMLImageElement).src)
					.filter(Boolean)
			)
		)
	);
	expect(uniqueSrcs.length).toBeGreaterThan(0);

	for (const src of uniqueSrcs) {
		const imgRes = await page.request.get(src);
		expect(imgRes.status(), `[${screenLabel}] Expected HTTP 200 for news image ${src}`).toBe(200);
		expect(imgRes.headers()['content-type'] ?? '').toMatch(/^image\//i);
	}
}

test.describe('Duro Milestone 1 Full-Stack Live E2E & WCAG Verification', () => {
	test('Luồng 1: Dashboard Figma (Desktop 1440x900 & Mobile 390x844), Logo Chim Cánh Cụt, Sakura Mặc Định, Learning Profile Rail & Axe WCAG', async ({
		page
	}, testInfo) => {
		const monitor = attachRuntimeMonitors(page);
		const isMobile = testInfo.project.name === 'mobile-chromium';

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

		// Check 4: /favicon.svg returns HTTP 200 with Duro Penguin vector identity
		const faviconRes = await page.request.get('/favicon.svg');
		expect(faviconRes.status()).toBe(200);
		const faviconSvg = await faviconRes.text();
		expect(faviconSvg).toContain('<svg');
		expect(faviconSvg).toContain('#F5B800');

		await page.goto('/', { waitUntil: 'networkidle' });

		await expect(
			page.getByRole('heading', { name: /15 Phút Chống Quên Hôm Nay/i })
		).toBeVisible();
		await expect(page.getByRole('link', { name: /Bắt đầu 15 phút chống quên/i })).toBeVisible();
		await expect(page.getByRole('heading', { name: /Tiếp tục lộ trình đang học/i })).toBeVisible();

		// Check 7 (Part A): SakuraFallingBackground is enabled by default on `/` & actively draws petals
		const sakuraBg = page.getByTestId('sakura-falling-background');
		await expect(sakuraBg).toHaveAttribute('data-sakura-enabled', 'true');
		await expect(sakuraBg).toBeVisible();
		await expect
			.poll(async () => {
				return page.getByTestId('sakura-canvas').evaluate((el) => {
					const c = el as HTMLCanvasElement;
					const ctx = c.getContext('2d');
					if (!ctx || c.width === 0 || c.height === 0) return 0;
					const data = ctx.getImageData(0, 0, c.width, c.height).data;
					let pinkPetalPixels = 0;
					for (let i = 0; i < data.length; i += 16) {
						const r = data[i]!;
						const b = data[i + 2]!;
						const a = data[i + 3]!;
						if (a > 20 && r >= 220 && b >= 180) pinkPetalPixels += 1;
					}
					return pinkPetalPixels;
				});
			})
			.toBeGreaterThan(5);

		if (!isMobile) {
			// Check 4: DuroPenguinLogo visible in LeftNavRail
			const railLogo = page
				.locator('aside[data-left-nav-rail]')
				.getByTestId('duro-penguin-logo')
				.first();
			await expect(railLogo).toBeVisible();
			await expect(page.getByText('Hồ sơ học tập').first()).toBeVisible();
			await expect(page.getByText('Hoạt động & Độ nhớ 7 ngày').first()).toBeVisible();
		} else {
			await expect(page.locator('header').getByTestId('duro-penguin-logo').first()).toBeVisible();
			const mobileNav = page.getByRole('navigation', { name: /Điều hướng di động/i });
			await expect(mobileNav).toBeVisible();
		}

		await assertZeroRawEmojiInUiControls(page, 'Dashboard /');
		await assertWcagContrastAndNoWhiteOnYellow(
			page,
			isMobile ? 'Dashboard Mobile 390x844' : 'Dashboard Desktop 1440x900'
		);

		await saveUiScreenshot(page, isMobile ? 'ui_mobile_dashboard.png' : 'ui_dashboard_figma.png');

		monitor.assertCleanRuntime();
	});

	test('Luồng 2: Duro Search (Tiếng Việt & Hán Việt dir=auto, IME Guard, Back Sync, Listbox ARIA Axe, Quick-Lookup, De-inflection & Translate)', async ({
		page
	}, testInfo) => {
		const monitor = attachRuntimeMonitors(page);
		const isMobile = testInfo.project.name === 'mobile-chromium';

		// 1. Default dir=auto Vietnamese ("học tập") & Sino-Vietnamese ("MIỄN CƯỜNG") -> returns 勉強 from Go FTS5 API
		const sinoApiRes = await page.request.get(
			'/api/v1/dict/search?q=MI%E1%BB%84N+C%C6%AF%E1%BB%9ENG&tab=vocab&dir=auto'
		);
		expect(sinoApiRes.status()).toBe(200);
		const sinoApiJson = (await sinoApiRes.json()) as {
			vocabItems?: Array<{ kanjiHeadword: string }>;
		};
		expect(sinoApiJson.vocabItems?.some((item) => item.kanjiHeadword === '勉強')).toBe(true);

		await page.goto('/search', { waitUntil: 'networkidle' });
		await expect(
			page.getByRole('button', { name: /Chiều tra cứu hiện tại:.*(Nhật ⇄ Việt|JA⇄VI)/i })
		).toBeVisible();

		await page.getByRole('button', { name: /học tập\s+Tra bằng tiếng Việt/i }).click();
		await expect
			.poll(() => new URL(page.url()).searchParams.get('q'))
			.toBe('học tập');
		expect(new URL(page.url()).searchParams.get('dir') ?? 'auto').toBe('auto');
		await expect(page.getByText('勉強').first()).toBeVisible();

		// Also verify Sino-Vietnamese query directly in UI with default dir=auto
		await page.goto('/search?q=MI%E1%BB%84N+C%C6%AF%E1%BB%9ENG', { waitUntil: 'networkidle' });
		await expect(page.getByText('勉強').first()).toBeVisible();

		// 2. IME Composition Guard: keydown Enter with isComposing: true MUST NOT hijack navigation
		const searchCombobox = page.getByRole('combobox', {
			name: /Ô tìm kiếm từ điển đa năng Duro Omni-Search/i
		});
		await searchCombobox.focus();
		const urlBeforeIme = page.url();
		await searchCombobox.evaluate((inputEl) => {
			const el = inputEl as HTMLInputElement;
			el.value = 'べんきょう';
			el.dispatchEvent(new Event('input', { bubbles: true }));
			const composingEnter = new KeyboardEvent('keydown', {
				key: 'Enter',
				code: 'Enter',
				isComposing: true,
				bubbles: true,
				cancelable: true
			});
			el.dispatchEvent(composingEnter);
		});
		await page.waitForTimeout(180);
		expect(page.url()).toBe(urlBeforeIme);

		// 3. Open Autocomplete Dropdown & run @axe-core/playwright (0 aria-required-children & 0 color-contrast)
		await searchCombobox.fill('勉強');
		const listbox = page.locator('#duro-omni-listbox[role="listbox"]');
		await expect(listbox).toBeVisible();
		await expect(listbox.locator('[role="option"]').first()).toBeVisible();
		await assertWcagContrastAndNoWhiteOnYellow(page, 'Omni-Search Autocomplete Listbox Open');
		await searchCombobox.press('Escape');
		await expect(listbox).toBeHidden();

		// 4. Same-route history sync: /search?q=食べる -> /search?q=する -> page.goBack() syncs input & Right Rail
		await page.goto('/search?q=%E9%A3%9F%E3%81%B9%E3%82%8B', { waitUntil: 'networkidle' });
		await expect(searchCombobox).toHaveValue('食べる');
		if (!isMobile) {
			await expect(page.getByText(/Chữ Hán trong từ \(1\)/i)).toBeVisible();
			await expect(page.getByText('THỰC').first()).toBeVisible();
		}

		await searchCombobox.fill('する');
		await searchCombobox.press('Enter');
		await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe('する');
		await expect(searchCombobox).toHaveValue('する');
		if (!isMobile) {
			await expect(page.getByText(/Chữ Hán trong từ \(0\)/i)).toBeVisible();
			await expect(
				page.getByText(/Tra một từ có chữ Hán \(VD: 勉強, 日本語, 納得\)/i)
			).toBeVisible();
		}

		await page.goBack({ waitUntil: 'networkidle' });
		await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe('食べる');
		await expect(searchCombobox).toHaveValue('食べる');
		if (!isMobile) {
			await expect(page.getByText(/Chữ Hán trong từ \(1\)/i)).toBeVisible();
			await expect(page.getByText('THỰC').first()).toBeVisible();
		}

		// 5. QuickLookupPopover: selecting Japanese text opens popover cleanly & passes WCAG
		await page.evaluate(() => {
			const walker = document.createTreeWalker(
				document.querySelector('main') ?? document.body,
				NodeFilter.SHOW_TEXT
			);
			let targetNode: Text | null = null;
			while (walker.nextNode()) {
				const node = walker.currentNode as Text;
				const parentTag = node.parentElement?.tagName ?? '';
				if (
					parentTag !== 'INPUT' &&
					parentTag !== 'TEXTAREA' &&
					parentTag !== 'RT' &&
					(node.textContent ?? '').includes('食')
				) {
					targetNode = node;
					break;
				}
			}
			if (targetNode) {
				const range = document.createRange();
				range.selectNodeContents(targetNode);
				const sel = window.getSelection();
				sel?.removeAllRanges();
				sel?.addRange(range);
				document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
			}
		});
		const quickPopover = page.locator('[data-quick-lookup-popover]');
		await expect(quickPopover).toBeVisible();
		await assertWcagContrastAndNoWhiteOnYellow(page, 'QuickLookupPopover Active');
		await page.keyboard.press('Escape');
		await expect(quickPopover).toBeHidden();

		// 6. De-inflection (食べさせられなかった -> 食べる), 5 Tabs, Pitch Accent SVG, 15-form table & Screenshot
		const apiSearchRes = await page.request.get(
			'/api/v1/dict/search?q=%E9%A3%9F%E3%81%B9%E3%81%95%E3%81%9B%E3%82%89%E3%82%8C%E3%81%AA%E3%81%8B%E3%81%A3%E3%81%9F&tab=vocab'
		);
		expect(apiSearchRes.status()).toBe(200);
		const apiSearchJson = (await apiSearchRes.json()) as {
			deinflectionHint?: { matchedBaseForm?: string; chainVi?: string[] };
		};
		expect(apiSearchJson.deinflectionHint?.matchedBaseForm).toBe('食べる');
		expect((apiSearchJson.deinflectionHint?.chainVi ?? []).length).toBeGreaterThanOrEqual(2);

		await page.goto(
			'/search?q=%E9%A3%9F%E3%81%B9%E3%81%95%E3%81%9B%E3%82%89%E3%82%8C%E3%81%AA%E3%81%8B%E3%81%A3%E3%81%9F',
			{ waitUntil: 'networkidle' }
		);

		const tablist = page.getByRole('tablist', { name: /5 chế độ tra cứu từ điển/i });
		await expect(tablist).toBeVisible();
		for (const tabLabel of ['Từ vựng', 'Hán tự', 'Ngữ pháp', 'Câu mẫu', 'Nhật–Nhật']) {
			await expect(tablist.getByRole('tab', { name: new RegExp(tabLabel, 'i') })).toBeVisible();
		}

		await expect(page.getByText(/Đã nhận diện từ đã chia/i)).toBeVisible();
		await expect(page.getByRole('button', { name: '食べる', exact: true }).first()).toBeVisible();
		await expect(page.locator('svg[role="img"][aria-label*="Trọng âm"]').first()).toBeVisible();
		await expect(page.getByText(/Bảng chia 15 thể \(食べる\)/i)).toBeVisible();

		await assertWcagContrastAndNoWhiteOnYellow(page, 'Duro Search 5-Tab De-inflection');

		if (!isMobile) {
			await saveUiScreenshot(page, 'ui_search_duro.png');
		}

		// 7. /translate live Kagome v2 Go API morphological tokenization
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

	test('Luồng 3: Vở Tập Chép Kanji (/kanji-studio?kanji=勉,強 & 中国), Portal PDF A4 Đa Trang (> 8 chữ) & Kana Studio', async ({
		page
	}, testInfo) => {
		const monitor = attachRuntimeMonitors(page);
		const isMobile = testInfo.project.name === 'mobile-chromium';

		// 1. Live Go KanjiVG API + 10-cell Genkouyoushi Copybook & Stroke #1 grading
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

		for (let i = 1; i <= 10; i++) {
			await expect(
				page.getByRole('button', { name: new RegExp(`^Ô tập chép số ${i}\\b`, 'i') })
			).toBeVisible();
		}

		// Check 1 (Part A): Draw 2 real strokes on /kanji-studio <canvas> & verify getImageData + composited pad screenshot never turn black (opaqueBlackRatio < 0.15)
		const padCanvas = page.getByLabel('Khung tập viết chữ Hán phóng đại Ô 1');
		const padWrapper = padCanvas.locator('..');
		await drawStrokeAndAssertTransparentCanvas(
			page,
			padCanvas,
			padWrapper,
			vgData.strokes[0]?.points32 ?? [],
			'Kanji 勉 Stroke 1'
		);
		await drawStrokeAndAssertTransparentCanvas(
			page,
			padCanvas,
			padWrapper,
			vgData.strokes[1]?.points32 ?? [],
			'Kanji 勉 Stroke 2'
		);

		await assertZeroRawEmojiInUiControls(page, 'Kanji Copybook Studio /kanji-studio');
		await assertWcagContrastAndNoWhiteOnYellow(page, 'Kanji Copybook Studio');

		if (!isMobile) {
			await saveUiScreenshot(page, 'ui_kanji_copybook.png');
		}

		// 2. /kanji-studio?kanji=中国 -> Open A4 PDF Modal without `each_key_duplicate` crash
		await page.goto('/kanji-studio?kanji=%E4%B8%AD%E5%9B%BD', { waitUntil: 'networkidle' });
		await expect(page.getByRole('button', { name: /Từ đang tra \(中·国\)/i })).toBeVisible();
		await page
			.getByRole('button', { name: /Xuất PDF A4 \(2 chữ\)/i })
			.first()
			.click();

		const pdfDialog = page.getByRole('dialog');
		await expect(pdfDialog).toBeVisible();
		await expect(
			pdfDialog.getByRole('heading', { name: /Xuất PDF Vở Tập Chép Vector Chuẩn A4/i })
		).toBeVisible();
		await expect(pdfDialog.getByText(/中 · 国/).first()).toBeVisible();
		await pdfDialog.getByRole('button', { name: /Đóng hộp thoại xuất PDF/i }).click();
		await expect(pdfDialog).toBeHidden();

		// 3. Select > 8 Kanji deck (Nền tảng JLPT N5 — 11 chars) & verify #duro-printable-worksheet portaled directly under document.body with 2 .duro-a4-print-page sheets
		await page.getByRole('button', { name: /Nền tảng JLPT N5/i }).click();
		await page
			.getByRole('button', { name: /Xuất PDF A4 \(11 chữ\)/i })
			.first()
			.click();
		await expect(pdfDialog).toBeVisible();

		const portalAudit = await page.evaluate(() => {
			const root = document.getElementById('duro-printable-worksheet');
			if (!root) return { exists: false, directChildOfBody: false, pageCount: 0 };
			return {
				exists: true,
				directChildOfBody: root.parentElement === document.body,
				pageCount: root.querySelectorAll('.duro-a4-print-page').length
			};
		});
		expect(portalAudit).toEqual({
			exists: true,
			directChildOfBody: true,
			pageCount: 2
		});

		await assertWcagContrastAndNoWhiteOnYellow(page, 'Kanji Multi-Page A4 PDF Portal Modal');
		await pdfDialog.getByRole('button', { name: /Đóng hộp thoại xuất PDF/i }).click();
		await expect(pdfDialog).toBeHidden();
		await expect(page.locator('#duro-printable-worksheet')).toHaveCount(0);

		// 4. Check 1 (Part B): Kana Copybook Studio (/kanji-studio/kana) — Draw 2 strokes on <canvas>, verify getImageData & composited screenshot (opaqueBlackRatio < 0.15, warm #FFFDF7), save ui_kana_canvas_fixed.png
		await page.goto('/kanji-studio/kana', { waitUntil: 'networkidle' });
		const kanaCanvas = page.getByLabel(/Khung tập viết nét Kana あ/i);
		const kanaWrapper = kanaCanvas.locator('..');
		await expect(kanaCanvas).toBeVisible();

		const kanaTwoStrokesPts = await kanaWrapper.evaluate((wrapper) => {
			const ghostPaths = Array.from(wrapper.querySelectorAll<SVGPathElement>('svg g path')).slice(
				0,
				2
			);
			return ghostPaths.map((pathEl) => {
				const totalLen = pathEl.getTotalLength();
				const pts: Array<{ x: number; y: number }> = [];
				const samples = 16;
				for (let i = 0; i < samples; i++) {
					const p = pathEl.getPointAtLength((i / (samples - 1)) * totalLen);
					pts.push({ x: p.x, y: p.y });
				}
				return pts;
			});
		});
		expect(kanaTwoStrokesPts).toHaveLength(2);

		await drawStrokeAndAssertTransparentCanvas(
			page,
			kanaCanvas,
			kanaWrapper,
			kanaTwoStrokesPts[0]!,
			'Kana あ Stroke 1'
		);
		await drawStrokeAndAssertTransparentCanvas(
			page,
			kanaCanvas,
			kanaWrapper,
			kanaTwoStrokesPts[1]!,
			'Kana あ Stroke 2'
		);

		await expect(page.getByText(/Nét 3 \/ 3/i)).toBeVisible();
		await expect(page.getByText(/Độ chuẩn:\s*\d+%/i)).toBeVisible();

		await assertZeroRawEmojiInUiControls(page, 'Kana Copybook Studio /kanji-studio/kana');
		await assertWcagContrastAndNoWhiteOnYellow(page, 'Kana Copybook Studio');

		if (!isMobile) {
			await page.evaluate(() => window.scrollTo(0, 0));
			await saveUiScreenshot(page, 'ui_kana_canvas_fixed.png');
		}

		monitor.assertCleanRuntime();
	});

	test('Luồng 4: Đồng bộ /settings (93%, N2 & Công tắc Hoa Anh Đào Rơi) ⇄ IndexedDB / localStorage & Công cụ Đổi Tên (/tools/convert-name)', async ({
		page
	}) => {
		const monitor = attachRuntimeMonitors(page);

		// 1. /settings -> select 93% retention & JLPT N2 -> verify IndexedDB DuroUnifiedDB.userSettings
		await page.goto('/settings', { waitUntil: 'networkidle' });
		await expect(
			page.getByRole('heading', { name: /Cài Đặt Cá Nhân Hóa Duro/i })
		).toBeVisible();

		await page.getByRole('button', { name: /^JLPT N2\b/i }).click();
		await page
			.getByRole('button', { name: /93% — Nước rút trước kỳ thi JLPT/i })
			.click();

		await expect
			.poll(async () => {
				const rows = await readDuroIdbStoreAll<{
					id: string;
					desiredRetention?: number;
					targetJlptLevel?: string;
				}>(page, 'userSettings');
				const def = rows.find((r) => r.id === 'default');
				return def
					? {
							desiredRetention: def.desiredRetention,
							targetJlptLevel: def.targetJlptLevel
						}
					: null;
			})
			.toEqual({
				desiredRetention: 0.93,
				targetJlptLevel: 'N2'
			});

		// Check 7 (Part B): Toggle Sakura Falling Background switch OFF -> stops immediately & survives reload -> toggle ON
		const sakuraSwitch = page.getByTestId('settings-sakura-switch');
		const sakuraBg = page.getByTestId('sakura-falling-background');
		await expect(sakuraSwitch).toBeVisible();
		await expect(sakuraSwitch).toHaveAttribute('role', 'switch');
		await expect(sakuraSwitch).toHaveAttribute('aria-checked', 'true');
		await expect(sakuraBg).toHaveAttribute('data-sakura-enabled', 'true');

		await sakuraSwitch.click();
		await expect(sakuraSwitch).toHaveAttribute('aria-checked', 'false');
		await expect(sakuraBg).toHaveAttribute('data-sakura-enabled', 'false');
		await expect(sakuraBg).toBeHidden();

		const clearedCanvasPixels = await page.getByTestId('sakura-canvas').evaluate((el) => {
			const c = el as HTMLCanvasElement;
			const ctx = c.getContext('2d');
			if (!ctx || c.width === 0 || c.height === 0) return 0;
			const data = ctx.getImageData(0, 0, c.width, c.height).data;
			let nonZeroAlpha = 0;
			for (let i = 3; i < data.length; i += 16) {
				if (data[i]! > 0) nonZeroAlpha += 1;
			}
			return nonZeroAlpha;
		});
		expect(clearedCanvasPixels).toBe(0);

		await page.reload({ waitUntil: 'networkidle' });
		const sakuraSwitchAfterReload = page.getByTestId('settings-sakura-switch');
		const sakuraBgAfterReload = page.getByTestId('sakura-falling-background');
		await expect(sakuraSwitchAfterReload).toHaveAttribute('aria-checked', 'false');
		await expect(sakuraBgAfterReload).toHaveAttribute('data-sakura-enabled', 'false');
		await expect(sakuraBgAfterReload).toBeHidden();

		await sakuraSwitchAfterReload.click();
		await expect(sakuraSwitchAfterReload).toHaveAttribute('aria-checked', 'true');
		await expect(sakuraBgAfterReload).toHaveAttribute('data-sakura-enabled', 'true');
		await expect(sakuraBgAfterReload).toBeVisible();

		await assertZeroRawEmojiInUiControls(page, 'Settings /settings');
		await assertWcagContrastAndNoWhiteOnYellow(page, 'Settings FSRS, Sakura Switch & JLPT Sync');

		// 2. /tools/convert-name -> verify NGUYEN MINH TUAN passport uppercase ASCII & Katakana
		const convertResPromise = page.waitForResponse(
			(res) => res.url().includes('/api/v1/dict/convert-name') && res.status() === 200
		);
		await page.goto('/tools/convert-name', { waitUntil: 'domcontentloaded' });
		await convertResPromise;

		await expect(
			page.getByRole('heading', {
				name: /Đổi Họ Tên Tiếng Việt → Katakana, Furigana & Chữ Hán Đẹp/i
			})
		).toBeVisible();
		await expect(page.getByText('NGUYEN MINH TUAN')).toBeVisible();
		await expect(page.getByText(/グエン/).first()).toBeVisible();

		await assertZeroRawEmojiInUiControls(page, 'Name Converter /tools/convert-name');
		await assertWcagContrastAndNoWhiteOnYellow(page, 'Vietnamese Name Converter');

		monitor.assertCleanRuntime();
	});

	test('Luồng 5: Phòng Thi JLPT CBT (/jlpt/jlpt-n5-mock-01) — Auto-save 3.2s + Reload, Mở khóa Transcript Choukai, Ghost Reviews & ?mode=retake', async ({
		page
	}) => {
		const monitor = attachRuntimeMonitors(page);

		await page.goto('/jlpt/jlpt-n5-mock-01', { waitUntil: 'networkidle' });
		await expect(
			page.getByRole('heading', { name: /Đề Thi Thử JLPT N5 Tiêu Chuẩn/i })
		).toBeVisible();

		// Select wrong option C on Question 1 (correct is A がっこう) so submission creates a Ghost Review
		const q1Radios = page.getByRole('radiogroup', { name: /Lựa chọn đáp án Câu 1/i });
		await expect(q1Radios).toBeVisible();
		await q1Radios.getByRole('radio', { name: /かっごう/i }).click();

		// Switch to Section 3 (Choukai — Question 7) & verify Transcript is locked before submission
		await page.getByRole('tab', { name: /Phần 3: Nghe hiểu/i }).click();
		await expect(
			page.getByText(/Nội dung Transcript hội thoại đang được khóa/i)
		).toBeVisible();
		await expect(
			page.getByText(/Transcript hội thoại Nghe hiểu \(Đã mở khóa sau khi nộp bài\)/i)
		).toHaveCount(0);

		const q7Radios = page.getByRole('radiogroup', { name: /Lựa chọn đáp án Câu 7/i });
		await q7Radios.getByRole('radio', { name: /ホットコーヒー/i }).click();

		// Poll up to 6s for periodic wall-clock Auto-save (>= 3000ms) to persist decremented remainingSeconds & answers
		let preReloadAttempt:
			| {
					id: string;
					examId: string;
					status: string;
					remainingSeconds: number;
					answersMap: Record<string, string>;
			  }
			| undefined;

		await expect
			.poll(
				async () => {
					const found = (
						await readDuroIdbStoreAll<{
							id: string;
							examId: string;
							status: string;
							remainingSeconds: number;
							answersMap: Record<string, string>;
						}>(page, 'jlptExamAttempts')
					).find((a) => a.examId === 'jlpt-n5-mock-01' && a.status === 'in_progress');
					preReloadAttempt = found;
					if (!found) return false;
					return (
						found.remainingSeconds < 45 * 60 &&
						found.answersMap['n5-q1'] === 'C' &&
						found.answersMap['n5-q7'] === 'A'
					);
				},
				{ timeout: 6000 }
			)
			.toBe(true);
		expect(preReloadAttempt).toBeDefined();

		// Reload page & verify answers + decremented countdown timer survive F5
		await page.reload({ waitUntil: 'networkidle' });
		await expect(
			page.getByText(/Đã khôi phục bài thi đang làm dở từ Auto-save/i)
		).toBeVisible();

		const postReloadAttempt = (
			await readDuroIdbStoreAll<{
				id: string;
				examId: string;
				status: string;
				remainingSeconds: number;
				answersMap: Record<string, string>;
			}>(page, 'jlptExamAttempts')
		).find((a) => a.examId === 'jlpt-n5-mock-01' && a.status === 'in_progress');
		expect(postReloadAttempt).toBeDefined();
		expect(postReloadAttempt!.remainingSeconds).toBeLessThanOrEqual(
			preReloadAttempt!.remainingSeconds
		);
		expect(postReloadAttempt!.answersMap['n5-q1']).toBe('C');
		expect(postReloadAttempt!.answersMap['n5-q7']).toBe('A');

		await assertWcagContrastAndNoWhiteOnYellow(page, 'JLPT CBT Active Exam Room');

		// Submit exam -> verify Choukai Transcript unlocks & Ghost Reviews are persisted in DuroUnifiedDB
		await page.getByRole('button', { name: /^Nộp bài \(/i }).click();
		const confirmDialog = page.getByRole('dialog');
		await expect(confirmDialog).toBeVisible();
		await confirmDialog.getByRole('button', { name: /Nộp bài & Chấm điểm ngay/i }).click();

		await expect(
			page.getByRole('region', { name: /Kết quả chấm điểm đề thi thử CBT/i })
		).toBeVisible();
		await expect(
			page.getByText(/Transcript hội thoại Nghe hiểu \(Đã mở khóa sau khi nộp bài\)/i).first()
		).toBeVisible();

		await expect
			.poll(async () => {
				const ghosts = await readDuroIdbStoreAll<{ id: string; source?: string }>(
					page,
					'ghostReviews'
				);
				return ghosts.length;
			})
			.toBeGreaterThanOrEqual(1);

		await assertWcagContrastAndNoWhiteOnYellow(page, 'JLPT CBT Submitted Review');

		// Open ?mode=retake -> verify URL automatically strips ?mode=retake via replaceState
		await page.goto('/jlpt/jlpt-n5-mock-01?mode=retake', { waitUntil: 'networkidle' });
		await expect(page).toHaveURL(/\/jlpt\/jlpt-n5-mock-01$/);
		await expect(page.getByRole('button', { name: /^Nộp bài \(0\/8\)/i })).toBeVisible();

		monitor.assertCleanRuntime();
	});

	test('Luồng 6: Đọc Báo Phân Cấp (/reading & /reading/[slug]) — Ảnh Báo Chí Minh Họa HTTP 200, Bật/Tắt Furigana Zero-CLS, Bookmark Số 0|1 & Chuyển Bài Không Tràn Câu', async ({
		page
	}, testInfo) => {
		const monitor = attachRuntimeMonitors(page);
		const isMobile = testInfo.project.name === 'mobile-chromium';

		// 0. Check 2 (Part A): /reading newspaper front page — verify Masthead, Lead Feature Story & all editorial <img> thumbnails (complete === true && naturalWidth > 200, HTTP 200)
		await page.goto('/reading', { waitUntil: 'networkidle' });
		await expect(
			page.getByRole('heading', { name: /Đọc Báo Tiếng Nhật Phân Cấp/i })
		).toBeVisible();
		await expect(page.getByText(/BÀI TIÊU ĐIỂM/i).first()).toBeVisible();

		await assertIllustratedNewsImagesLoaded(
			page,
			'main article img',
			4,
			'Illustrated Newspaper Front Page /reading'
		);
		await page.evaluate(() => window.scrollTo(0, 0));
		await assertZeroRawEmojiInUiControls(page, 'Reading Hub /reading');
		await assertWcagContrastAndNoWhiteOnYellow(page, 'Illustrated Newspaper Front Page /reading');

		if (!isMobile) {
			await saveUiScreenshot(page, 'ui_reading_illustrated.png');
		}

		// Check 2 (Part B): /reading/[slug] editorial hero illustration & caption
		await page.goto('/reading/mua-hoa-anh-dao-va-van-hoa-hanami', { waitUntil: 'networkidle' });
		await assertIllustratedNewsImagesLoaded(
			page,
			'main img',
			1,
			'Article Reader /reading/mua-hoa-anh-dao-va-van-hoa-hanami'
		);
		await page.evaluate(() => window.scrollTo(0, 0));

		const firstSentence = page.locator('#reading-sentence-0');
		const secondSentence = page.locator('#reading-sentence-1');
		await expect(firstSentence).toBeVisible();
		await expect(secondSentence).toBeVisible();

		// 1. Toggle Furigana ON -> OFF -> ON and measure Zero-CLS
		const beforeBox0 = await firstSentence.boundingBox();
		const beforeBox1 = await secondSentence.boundingBox();
		expect(beforeBox0).not.toBeNull();
		expect(beforeBox1).not.toBeNull();

		const toolbar = page.getByRole('toolbar', {
			name: /Thanh công cụ đọc báo và Audio Shadowing/i
		});
		const furiganaBtn = toolbar.getByRole('button', { name: /Furigana:/i });
		await expect(furiganaBtn).toContainText('Furigana: BẬT');
		await furiganaBtn.click();
		await expect(furiganaBtn).toContainText('Furigana: TẮT');

		const afterOffBox0 = await firstSentence.boundingBox();
		const afterOffBox1 = await secondSentence.boundingBox();
		expect(Math.abs((afterOffBox0?.height ?? 0) - (beforeBox0?.height ?? 0))).toBeLessThanOrEqual(
			1
		);
		expect(Math.abs((afterOffBox1?.y ?? 0) - (beforeBox1?.y ?? 0))).toBeLessThanOrEqual(1);

		await furiganaBtn.click();
		await expect(furiganaBtn).toContainText('Furigana: BẬT');

		// 2. Bookmark stores W3C-valid numeric 1 | 0 in IndexedDB DuroUnifiedDB.readingProgress
		const bookmarkBtn = toolbar.locator('button[aria-pressed]').last();
		await bookmarkBtn.click();

		await expect
			.poll(async () => {
				const rows = await readDuroIdbStoreAll<{
					articleSlug: string;
					isBookmarked: unknown;
				}>(page, 'readingProgress');
				const target = rows.find((r) => r.articleSlug === 'mua-hoa-anh-dao-va-van-hoa-hanami');
				return target
					? { type: typeof target.isBookmarked, val: target.isBookmarked }
					: null;
			})
			.toEqual({ type: 'number', val: 1 });

		await bookmarkBtn.click();
		await expect
			.poll(async () => {
				const rows = await readDuroIdbStoreAll<{
					articleSlug: string;
					isBookmarked: unknown;
				}>(page, 'readingProgress');
				const target = rows.find((r) => r.articleSlug === 'mua-hoa-anh-dao-va-van-hoa-hanami');
				return target
					? { type: typeof target.isBookmarked, val: target.isBookmarked }
					: null;
			})
			.toEqual({ type: 'number', val: 0 });

		// 3. Advance to Sentence 5/5, then navigate to 4-sentence recommended article -> no "Câu 5/4" overflow
		const nextSentenceBtn = page.getByRole('button', { name: 'Chuyển sang câu tiếp theo' });
		for (let step = 0; step < 5; step++) {
			await nextSentenceBtn.click();
			await expect(toolbar).toContainText(`Câu ${step + 1}/5`);
		}
		await expect(toolbar).toContainText('Câu 5/5');

		await page
			.locator('a[href$="/reading/duro-easy-eco-bag-habit-n4"]')
			.first()
			.click();
		await expect(page).toHaveURL(/\/reading\/duro-easy-eco-bag-habit-n4$/);
		await expect(toolbar).toContainText('Câu 1/4');
		await expect(toolbar).not.toContainText('Câu 5/4');

		await assertIllustratedNewsImagesLoaded(
			page,
			'main img',
			1,
			'Article Reader /reading/duro-easy-eco-bag-habit-n4'
		);
		await assertZeroRawEmojiInUiControls(page, 'Article Reader /reading/[slug]');
		await assertWcagContrastAndNoWhiteOnYellow(page, 'Graded News Article Reader');

		monitor.assertCleanRuntime();
	});

	test('Luồng 7: Phiên học FSRS Đồng Nhất Màu Kem-Vàng (/study), Đồ thị Thanh phù (/study/knowledge-graph), Hướng dẫn Sổ tay 3 Bước & BYOD (/study/notebooks)', async ({
		page
	}, testInfo) => {
		const monitor = attachRuntimeMonitors(page);
		const isMobile = testInfo.project.name === 'mobile-chromium';

		// 1. Check 3 (Part A): /study FSRS v5 Hub — Unified Warm Cream & Honey Gold palette (0 sky-blue/mint-green/purple, 0 emojis, 0 white-on-yellow) + ui_knowledge_fsrs.png
		await page.goto('/study', { waitUntil: 'networkidle' });
		await expect(
			page.getByRole('heading', { name: /15 Phút Chống Quên Hôm Nay/i })
		).toBeVisible();
		await assertWarmCreamHoneyPaletteOnly(page, 'FSRS Study Hub /study');
		await assertZeroRawEmojiInUiControls(page, 'FSRS Study Hub /study');
		await assertWcagContrastAndNoWhiteOnYellow(page, 'FSRS Study Hub');

		if (!isMobile) {
			await saveUiScreenshot(page, 'ui_knowledge_fsrs.png');
		}

		const startStudyBtn = page.getByRole('button', { name: /Bắt đầu Ôn ngay/i });
		await expect(startStudyBtn).toBeVisible();
		const initialLogsCount = (await readDuroIdbStoreAll(page, 'srsReviewLogs')).length;

		await startStudyBtn.click();
		await page.getByRole('button', { name: 'Bậc 2', exact: true }).click();
		await page.getByRole('button', { name: /Lật xem đáp án/i }).click();
		await page.getByRole('button', { name: /2 · Nhớ mang máng/i }).click();

		await expect
			.poll(async () => (await readDuroIdbStoreAll(page, 'srsReviewLogs')).length)
			.toBeGreaterThan(initialLogsCount);

		// 2. Check 3 (Part B): /study/knowledge-graph — Monochromatic 5-Tier Warm Mastery Map, Phonetic Series 青 -> セイ & 12-Axis Grammar Matrix
		await page.goto('/study/knowledge-graph', { waitUntil: 'networkidle' });
		await expect(
			page.getByRole('heading', { name: /Toàn cảnh Sức khỏe Trí nhớ Cá nhân/i })
		).toBeVisible();
		await expect(page.getByText(/THANH/i).first()).toBeVisible();
		await expect(page.getByText(/セイ/).first()).toBeVisible();
		await assertWarmCreamHoneyPaletteOnly(page, 'Knowledge Graph /study/knowledge-graph');
		await assertZeroRawEmojiInUiControls(page, 'Knowledge Graph /study/knowledge-graph');
		await assertWcagContrastAndNoWhiteOnYellow(page, 'Knowledge Graph & Phonetic Series 青');

		await page.getByRole('button', { name: /Ma trận Đối chiếu 12 Trục Ngữ pháp/i }).click();
		await expect(
			page.getByRole('heading', { name: /Ma trận Đối chiếu Trực diện Các Mẫu Ngữ pháp Dễ Nhầm/i })
		).toBeVisible();
		await assertWarmCreamHoneyPaletteOnly(page, '12-Axis Grammar Contrast Matrix');
		await assertWcagContrastAndNoWhiteOnYellow(page, '12-Axis Grammar Contrast Matrix');

		// 3. Check 6: /study/notebooks — First-Time 3-Step Onboarding Guide (open by default -> screenshot -> collapse -> reopen) + 2-Tier Folder + BYOD CSV & JSON Backup
		await page.goto('/study/notebooks', { waitUntil: 'networkidle' });

		const onboardingGuide = page.locator('[data-notebook-onboarding-guide]');
		await expect(onboardingGuide).toBeVisible();
		await expect(onboardingGuide).toContainText(/Bước 1/i);
		await expect(onboardingGuide).toContainText(/Bước 2/i);
		await expect(onboardingGuide).toContainText(/Bước 3/i);

		await assertWarmCreamHoneyPaletteOnly(page, 'Notebooks Onboarding Guide /study/notebooks');
		await assertZeroRawEmojiInUiControls(page, 'Notebooks /study/notebooks');
		await assertWcagContrastAndNoWhiteOnYellow(page, 'Notebooks Onboarding Guide Open');

		if (!isMobile) {
			await saveUiScreenshot(page, 'ui_notebooks_guide.png');
		}

		// Dismiss / collapse onboarding guide & confirm persistence in localStorage
		await onboardingGuide
			.getByRole('button', { name: /Đã hiểu, thu gọn hướng dẫn/i })
			.click();
		await expect(onboardingGuide).toHaveCount(0);
		const dismissedFlag = await page.evaluate(() =>
			window.localStorage.getItem('duro:notebook-guide-dismissed:v1')
		);
		expect(dismissedFlag).toBe('1');

		// Click "Hướng dẫn thao tác" toolbar button to reopen onboarding guide cleanly
		const reopenGuideBtn = page.getByRole('button', { name: 'Hướng dẫn thao tác', exact: true });
		await expect(reopenGuideBtn).toHaveAttribute('aria-expanded', 'false');
		await reopenGuideBtn.click();
		await expect(onboardingGuide).toBeVisible();
		await expect(reopenGuideBtn).toHaveAttribute('aria-expanded', 'true');

		await page.getByRole('button', { name: /Tạo Sổ tay mới/i }).click();
		await page
			.getByPlaceholder(/VD: Từ vựng Bài 28/i)
			.fill('Sổ tay E2E N2');
		await page.getByRole('button', { name: /Lưu Sổ tay/i }).click();
		await expect(page.getByText('Sổ tay E2E N2').first()).toBeVisible();

		await page.getByRole('button', { name: /BYOD Nhập \/ Xuất CSV & JSON/i }).click();
		const byodDialog = page.getByRole('dialog', {
			name: /BYOD Nhập và Xuất dữ liệu Sổ tay/i
		});
		await expect(byodDialog).toBeVisible();

		// Import sample CSV (3 rows: 学校, 精算, 〜ながら)
		await byodDialog.getByRole('button', { name: /Nhập 3 mục vào Sổ tay FSRS/i }).click();
		await expect(byodDialog.getByText(/Đã nhập thành công 3 mục/i)).toBeVisible();

		// Export Full JSON Backup via real Download event, then restore it & verify FSRS fields + folder survival
		await byodDialog.getByRole('button', { name: /Xuất CSV & Sao lưu JSON/i }).click();
		const downloadPromise = page.waitForEvent('download');
		await byodDialog.getByRole('button', { name: /Tải xuống JSON Backup/i }).click();
		const download = await downloadPromise;
		const downloadPath = await download.path();
		expect(downloadPath).toBeTruthy();

		const { readFileSync } = await import('node:fs');
		const backupJsonRaw = readFileSync(downloadPath!, 'utf-8');
		const backupParsed = JSON.parse(backupJsonRaw) as {
			format?: string;
			cards?: Array<Record<string, unknown>>;
		};
		expect(backupParsed.format).toBe('duro-study-backup-v1');
		const seisanCard = backupParsed.cards?.find((c) => c.headword === '精算');
		expect(seisanCard).toBeDefined();
		seisanCard!.stability = 24.5;
		seisanCard!.reps = 8;
		seisanCard!.state = 2;

		await byodDialog.getByRole('button', { name: /Nhập từ CSV \/ TSV \/ JSON/i }).click();
		await byodDialog.locator('input[type="file"]').setInputFiles({
			name: 'duro-e2e-backup.json',
			mimeType: 'application/json',
			buffer: Buffer.from(JSON.stringify(backupParsed), 'utf-8')
		});
		await expect(byodDialog.getByText(/Bản sao lưu Toàn vẹn FSRS/i).first()).toBeVisible();
		await byodDialog
			.getByRole('button', { name: /Khôi phục Bản sao lưu FSRS/i })
			.click();
		await expect(
			byodDialog.getByText(/Đã khôi phục nguyên vẹn 100% Bản sao lưu FSRS/i)
		).toBeVisible();

		await expect
			.poll(async () => {
				const cards = await readDuroIdbStoreAll<{
					headword: string;
					stability: number;
					reps: number;
				}>(page, 'srsCards');
				const target = cards.find((c) => c.headword === '精算');
				return target ? { stability: target.stability, reps: target.reps } : null;
			})
			.toEqual({ stability: 24.5, reps: 8 });

		await byodDialog.getByRole('button', { name: 'Đóng', exact: true }).first().click();
		await assertWcagContrastAndNoWhiteOnYellow(page, 'Notebooks 2-Tier & BYOD');

		monitor.assertCleanRuntime();
	});

	test('Luồng 8: Duro AI Sensei (/ai-sensei) & AiSenseiDrawer — Nút Dừng phản hồi AI, Chuyển nhanh 2 Smart Prompt Chips & Reload Khôi phục aiConversations', async ({
		page
	}, testInfo) => {
		const monitor = attachRuntimeMonitors(page);
		const isMobile = testInfo.project.name === 'mobile-chromium';

		await page.goto('/ai-sensei', { waitUntil: 'networkidle' });
		await expect(
			page.getByRole('heading', { name: /Gia sư Ngữ cảnh Tức thì/i })
		).toBeVisible();

		// 1. Live Go API `/api/v1/ai/explain` <ruby> streaming + screenshot
		const aiStreamResponsePromise = page.waitForResponse(
			(res) => res.url().includes('/api/v1/ai/explain') && res.status() === 200
		);
		await page.getByRole('button', { name: /Từ vựng: わかる vs 知る/i }).click();
		await aiStreamResponsePromise;

		const drawer = page.getByRole('complementary', {
			name: /Ngăn kéo Gia sư ngữ cảnh Duro AI Sensei/i
		});
		await expect(drawer).toBeVisible();
		await expect(drawer.locator('ruby.duro-ruby').first()).toBeVisible({ timeout: 20_000 });
		await expect(drawer.locator('ruby.duro-ruby rt').first()).toBeVisible();
		await expect(drawer.getByRole('button', { name: 'Dừng phản hồi AI' })).toHaveCount(0, {
			timeout: 25_000
		});

		const drawerText = (await drawer.textContent()) ?? '';
		expect(drawerText).not.toMatch(/\[[^[\]]+\]\{[^{}]+\}/);
		expect(drawerText.toLowerCase()).not.toContain('<script>');
		expect(await drawer.locator('script').count()).toBe(0);

		await assertWcagContrastAndNoWhiteOnYellow(page, 'Duro AI Sensei Studio & Drawer');

		if (!isMobile) {
			await saveUiScreenshot(page, 'ui_ai_sensei.png');
		}

		// 2. Verify `aria-label="Dừng phản hồi AI"` during active stream & rapid switching between 2 Smart Prompt Chips aborts stream 1 cleanly
		const slowStreamGate: { release: () => void } = { release: () => {} };
		let interceptedFirstChip = false;
		await page.route('**/api/v1/ai/explain', async (route) => {
			if (!interceptedFirstChip) {
				interceptedFirstChip = true;
				await new Promise<void>((resolve) => {
					slowStreamGate.release = resolve;
				});
				await route.fulfill({
					status: 200,
					contentType: 'application/x-ndjson',
					body:
						JSON.stringify({
							type: 'reply_delta',
							deltaText: 'LUONG_CU_DA_BI_HUY [古い]{ふるい}'
						}) +
						'\n' +
						JSON.stringify({ type: 'done' }) +
						'\n'
				});
				return;
			}
			await route.continue();
		});

		const promptChipsGroup = drawer
			.locator('p', { hasText: /Gợi ý hỏi nhanh 1 chạm/i })
			.locator('..')
			.locator('button');
		expect(await promptChipsGroup.count()).toBeGreaterThanOrEqual(2);

		// Click Smart Prompt Chip #1 (held pending in route) then immediately click Smart Prompt Chip #2 (continues to live Go API)
		await promptChipsGroup.nth(0).click();
		await promptChipsGroup.nth(1).click();
		slowStreamGate.release();

		await expect(drawer.locator('ruby.duro-ruby').first()).toBeVisible({ timeout: 20_000 });
		await expect(drawer.getByRole('button', { name: 'Dừng phản hồi AI' })).toHaveCount(0, {
			timeout: 20_000
		});
		expect((await drawer.textContent()) ?? '').not.toContain('LUONG_CU_DA_BI_HUY');
		await page.unroute('**/api/v1/ai/explain');

		// Also verify `button[aria-label="Dừng phản hồi AI"]` renders while streaming partial chunks & stops cleanly on click
		await page.evaluate(async () => {
			// Patch window.fetch once for /api/v1/ai/explain with a controlled ReadableStream so stop button is deterministically visible
			const origFetch = window.fetch.bind(window);
			let used = false;
			window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
				const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
				if (!used && url.includes('/api/v1/ai/explain')) {
					used = true;
					window.fetch = origFetch;
					const encoder = new TextEncoder();
					const stream = new ReadableStream<Uint8Array>({
						start(controller) {
							controller.enqueue(
								encoder.encode(
									JSON.stringify({
										type: 'reply_delta',
										deltaText: 'Đang giải thích [勉強]{べんきょう}...'
									}) + '\n'
								)
							);
							init?.signal?.addEventListener('abort', () => {
								try {
									controller.close();
								} catch {
									// Already closed
								}
							});
						}
					});
					return new Response(stream, {
						status: 200,
						headers: { 'Content-Type': 'application/x-ndjson' }
					});
				}
				return origFetch(input, init);
			};
		});

		await promptChipsGroup.nth(0).click();
		const stopAiBtn = drawer.getByRole('button', { name: 'Dừng phản hồi AI' });
		await expect(stopAiBtn).toBeVisible();
		await stopAiBtn.click();
		await expect(stopAiBtn).toHaveCount(0);

		// Close drawer so Kaiwa Roleplay Studio underneath is unobstructed on mobile & desktop
		await drawer.getByRole('button', { name: /Đóng/i }).first().click();

		// 3. Send Kaiwa Roleplay turn -> verify persisted in DuroUnifiedDB.aiConversations -> page.reload() restores chat history!
		const uniqueUtterance = 'すみません、このお弁当を温めてください。';
		const kaiwaInput = page.locator('#kaiwa-roleplay-input');
		await expect(kaiwaInput).toBeVisible();
		await kaiwaInput.fill(uniqueUtterance);

		const chatStreamResPromise = page.waitForResponse(
			(res) => res.url().includes('/api/v1/ai/chat') && res.status() === 200
		);
		await kaiwaInput.press('Enter');
		await chatStreamResPromise;

		await expect(page.getByText(uniqueUtterance).first()).toBeVisible();

		await expect
			.poll(
				async () => {
					const threads = await readDuroIdbStoreAll<{
						contextKey: string;
						messages?: Array<{ role: string; contentRuby: string }>;
					}>(page, 'aiConversations');
					const roleplayThread = threads.find((t) => t.contextKey.startsWith('roleplay:'));
					return roleplayThread?.messages?.length ?? 0;
				},
				{ timeout: 25_000 }
			)
			.toBeGreaterThanOrEqual(3);

		await page.reload({ waitUntil: 'networkidle' });
		await expect(page.getByText(uniqueUtterance).first()).toBeVisible();

		await assertZeroRawEmojiInUiControls(page, 'AI Sensei /ai-sensei');

		monitor.assertCleanRuntime();
	});

	test('Luồng 9: Kiểm Định Toàn Diện Logo Chim Cánh Cụt (DuroPenguinLogo + /favicon.svg) & Quét Sạch 100% Emoji Thô Trên 11 Màn Hình Chính + /auth/login', async ({
		page
	}, testInfo) => {
		test.setTimeout(90_000);
		const monitor = attachRuntimeMonitors(page);
		const isMobile = testInfo.project.name === 'mobile-chromium';

		// Check 4: /favicon.svg HTTP 200 & DuroPenguinLogo SVG on /auth/login + LeftNavRail/Header
		const favRes = await page.request.get('/favicon.svg');
		expect(favRes.status()).toBe(200);
		expect(await favRes.text()).toContain('#F5B800');

		await page.goto('/auth/login', { waitUntil: 'networkidle' });
		await expect(page.locator('main').getByTestId('duro-penguin-logo').first()).toBeVisible();
		await assertZeroRawEmojiInUiControls(page, '/auth/login');

		// Check 5: Sweep all 11 primary routes for 0 Extended_Pictographic raw OS emojis in <button>, <a>, and badge/pill UI
		const mainRoutes = [
			'/',
			'/search?q=%E5%8B%89%E5%BC%B7',
			'/study',
			'/study/notebooks',
			'/kanji-studio',
			'/kanji-studio/kana',
			'/reading',
			'/jlpt',
			'/ai-sensei',
			'/admin',
			'/settings'
		] as const;

		for (const route of mainRoutes) {
			await page.goto(route, { waitUntil: 'networkidle' });
			if (!isMobile) {
				await expect(
					page
						.locator('aside[data-left-nav-rail]')
						.getByTestId('duro-penguin-logo')
						.first()
				).toBeVisible();
			} else {
				await expect(
					page.locator('header').getByTestId('duro-penguin-logo').first()
				).toBeVisible();
			}
			await assertZeroRawEmojiInUiControls(page, `Sweep Route ${route}`);
		}

		monitor.assertCleanRuntime();
	});

	test('Luồng 10: Kiểm Chứng Kho Dữ Liệu Mở Rộng (1.200+ Từ vựng, 360+ KanjiVG, 214 Bộ thủ, 12 Trục Ngữ pháp, 18 Báo Minh Họa, Đủ Đề Thi N5–N1/A2 & Credits)', async ({
		page
	}) => {
		test.setTimeout(120_000);
		const monitor = attachRuntimeMonitors(page);

		// 1. Live Go KanjiVG API for newly added N5/N4/N3 Kanji (電, 駅, 静) -> 32-point vectors
		for (const expected of [
			{ char: '電', strokes: 13 },
			{ char: '駅', strokes: 14 },
			{ char: '静', strokes: 14 }
		]) {
			const res = await page.request.get(`/api/v1/kanji/${encodeURIComponent(expected.char)}/vg`);
			expect(res.status(), `KanjiVG API for ${expected.char} must return 200`).toBe(200);
			const body = (await res.json()) as {
				strokes: Array<{ svgPath: string; points32: Array<{ x: number; y: number }> }>;
			};
			expect(body.strokes.length).toBe(expected.strokes);
			expect(body.strokes[0]?.points32.length).toBe(32);
		}

		// 2. Expanded Kanji & Vocab & Grammar search UI
		await page.goto('/search?tab=kanji&q=%E9%9B%BB%E9%A7%85%E9%9D%99', { waitUntil: 'networkidle' });
		await expect(page.locator('main').getByText('ĐIỆN', { exact: true }).first()).toBeVisible();
		await expect(page.locator('main').getByText('DỊCH', { exact: true }).first()).toBeVisible();
		await expect(page.locator('main').getByText('TĨNH', { exact: true }).first()).toBeVisible();

		await page.goto('/search?tab=vocab&q=%E6%96%B0%E5%B9%B9%E7%B7%9A', { waitUntil: 'networkidle' });
		await expect(page.locator('main').getByText('新幹線').first()).toBeVisible();
		await expect(page.locator('main').getByText('TÂN CÁN TUYẾN').first()).toBeVisible();

		await page.goto(
			'/search?tab=grammar&q=%E3%81%AB%E3%82%82%E3%81%8B%E3%81%8B%E3%82%8F%E3%82%89%E3%81%9A',
			{ waitUntil: 'networkidle' }
		);
		await expect(page.locator('main').getByText(/にもかかわらず/).first()).toBeVisible();

		// 3. Radical Picker displays all 214/214 Kangxi Radicals (1 一 -> 214 龠 DƯỢC)
		const radicalTrigger = page.locator('[data-radical-trigger]').first();
		await radicalTrigger.click();
		const radicalPicker = page.locator('[data-radical-picker]');
		await expect(radicalPicker).toBeVisible();
		await expect
			.poll(async () => radicalPicker.locator('.grid button[aria-pressed]').count(), {
				timeout: 10_000
			})
			.toBe(214);

		await radicalPicker
			.getByLabel('Tìm bộ thủ theo Hán Việt hoặc ký tự')
			.fill('DƯỢC');
		await expect(radicalPicker.getByText('龠').first()).toBeVisible();
		await radicalPicker.getByRole('button', { name: 'Đóng bảng bộ thủ' }).click();
		await expect(radicalPicker).toBeHidden();

		// 4. Knowledge Graph 12/12 Grammar Axes Contrast Matrix
		await page.goto('/study/knowledge-graph', { waitUntil: 'networkidle' });
		await page.getByRole('button', { name: /Ma trận Đối chiếu 12 Trục Ngữ pháp/i }).click();
		await expect(page.getByRole('button', { name: /Tất cả 12 trục \(12 bàn cân\)/i })).toBeVisible();
		await expect(page.locator('main table')).toHaveCount(12);
		await assertWarmCreamHoneyPaletteOnly(page, 'Expanded 12-Axis Grammar Matrix');
		await assertZeroRawEmojiInUiControls(page, 'Expanded 12-Axis Grammar Matrix');

		// 5. Reading Hub displays all 18 illustrated articles with HTTP 200 images & new article loads cleanly
		await page.goto('/reading', { waitUntil: 'networkidle' });
		await expect
			.poll(async () => page.locator('main article img').count(), { timeout: 10_000 })
			.toBe(18);
		await assertIllustratedNewsImagesLoaded(
			page,
			'main article img',
			18,
			'Expanded 18 Illustrated News /reading'
		);

		await page.goto('/reading/duro-easy-konbini-autumn-n5', { waitUntil: 'networkidle' });
		await assertIllustratedNewsImagesLoaded(
			page,
			'main img',
			1,
			'New Reading Article /reading/duro-easy-konbini-autumn-n5'
		);
		await expect(page.locator('#reading-sentence-0')).toBeVisible();
		await assertZeroRawEmojiInUiControls(page, 'New Reading Article');

		// 6. JLPT Hub covers all 6 exam tiers (N5, N4, N3, N2, N1 & JFT-Basic A2)
		await page.goto('/jlpt', { waitUntil: 'networkidle' });
		for (const tabLabel of ['JLPT N5', 'JLPT N4', 'JLPT N3', 'JLPT N2', 'JLPT N1', 'JFT-Basic A2']) {
			await page.getByRole('tab', { name: tabLabel, exact: true }).click();
			const examCount = await page.locator('main a[href*="/jlpt/"]').count();
			expect(
				examCount,
				`Expected at least 1 exam card under tab ${tabLabel}`
			).toBeGreaterThanOrEqual(1);
		}
		await assertZeroRawEmojiInUiControls(page, 'Expanded JLPT Hub /jlpt');
		await assertWcagContrastAndNoWhiteOnYellow(page, 'Expanded JLPT Hub /jlpt');

		// 7. Open-Data Credits attribution page
		await page.goto('/about/credits', { waitUntil: 'networkidle' });
		await expect(page.getByText(/KanjiVG/i).first()).toBeVisible();
		await expect(page.getByText(/JMdict/i).first()).toBeVisible();
		await assertZeroRawEmojiInUiControls(page, 'Open-Data Credits /about/credits');
		await assertWcagContrastAndNoWhiteOnYellow(page, 'Open-Data Credits /about/credits');

		monitor.assertCleanRuntime();
	});

	test('Luồng 11: Chế Độ Static SPA Offline (Chặn /api/v1/dict/* -> Tra Cứu Toàn Kho core-seed.json: Từ Mới N2, Kanji Mới, Ngữ Pháp & 214 Bộ Thủ)', async ({
		page
	}) => {
		test.setTimeout(90_000);
		const pageErrors: string[] = [];
		page.on('pageerror', (err) => {
			pageErrors.push(err.message);
		});

		let blockedDictApiCalls = 0;
		let coreSeedHttp200 = false;

		page.on('response', (res) => {
			if (res.url().includes('/data/core-seed.json') && res.status() === 200) {
				coreSeedHttp200 = true;
			}
		});

		// Navigate to empty /search first, then block ALL /api/v1/dict/* traffic to force Static SPA offline fallback
		await page.goto('/search', { waitUntil: 'networkidle' });
		await page.route('**/api/v1/dict/**', async (route) => {
			blockedDictApiCalls += 1;
			await route.abort('failed');
		});

		// 1. Search expanded N2 vocab "解決" (NOT in legacy 6-word FALLBACK_VOCAB) via client-side Omni-Search
		const searchCombobox = page.getByRole('combobox', {
			name: /Ô tìm kiếm từ điển đa năng Duro Omni-Search/i
		});
		await searchCombobox.fill('解決');
		await searchCombobox.press('Enter');

		await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe('解決');
		await expect(page.locator('main').getByText('解決').first()).toBeVisible({ timeout: 15_000 });
		await expect(page.locator('main').getByText('GIẢI QUYẾT').first()).toBeVisible();
		expect(coreSeedHttp200, 'Expected browser to fetch /data/core-seed.json with HTTP 200').toBe(true);
		expect(blockedDictApiCalls, 'Expected /api/v1/dict/* requests to be intercepted').toBeGreaterThan(
			0
		);

		// 2. Switch to Hán tự tab & look up newly added N3 Kanji "静" (TĨNH) offline from core-seed.json
		await searchCombobox.fill('静');
		await searchCombobox.press('Enter');
		await page
			.getByRole('tablist', { name: /5 chế độ tra cứu từ điển/i })
			.getByRole('tab', { name: /Hán tự/i })
			.click();
		await expect(page.locator('main').getByText('TĨNH', { exact: true }).first()).toBeVisible({
			timeout: 15_000
		});

		// 3. Switch to Ngữ pháp tab & look up newly added N2 grammar "にもかかわらず" offline
		await searchCombobox.fill('にもかかわらず');
		await searchCombobox.press('Enter');
		await page
			.getByRole('tablist', { name: /5 chế độ tra cứu từ điển/i })
			.getByRole('tab', { name: /Ngữ pháp/i })
			.click();
		await expect(page.getByText(/にもかかわらず/).first()).toBeVisible({ timeout: 15_000 });

		// 4. Radical Picker still loads all 214/214 radicals offline from core-seed.json
		await page.locator('[data-radical-trigger]').first().click();
		const radicalPicker = page.locator('[data-radical-picker]');
		await expect(radicalPicker).toBeVisible();
		await expect
			.poll(async () => radicalPicker.locator('.grid button[aria-pressed]').count(), {
				timeout: 10_000
			})
			.toBe(214);
		await radicalPicker.getByRole('button', { name: 'Đóng bảng bộ thủ' }).click();

		await assertZeroRawEmojiInUiControls(page, 'Static SPA Offline /search');
		await assertWcagContrastAndNoWhiteOnYellow(page, 'Static SPA Offline /search');
		expect(pageErrors, `Uncaught page errors offline: ${pageErrors.join(' | ')}`).toHaveLength(0);
	});

	test('Luồng 12: Chế Độ Gọn Nhẹ Mặc Định (6 Mục Sidebar, Chọn Nhanh Mục Tiêu, /study Tinh Giản) ⇄ Chuyển Đầy Đủ 1 Chạm & Giữ Trạng Thái Sau Reload', async ({
		page
	}, testInfo) => {
		const monitor = attachRuntimeMonitors(page);
		const isMobile = testInfo.project.name === 'mobile-chromium';

		await page.goto('/', { waitUntil: 'networkidle' });

		// 1. Default Simple Mode check on Home & Navigation
		await expect(page.locator('html')).toHaveAttribute('data-workspace-mode', 'simple');
		await expect(page.getByTestId('home-full-stats-strip')).toHaveCount(0);

		if (!isMobile) {
			const leftRail = page.locator('aside[data-left-nav-rail]');
			await expect(leftRail).toHaveAttribute('data-workspace-mode', 'simple');
			await expect(leftRail.getByTestId('left-rail-simple-core-list').locator('a')).toHaveCount(6);

			const moreToggle = leftRail.getByTestId('left-rail-more-toggle');
			await expect(moreToggle).toHaveAttribute('aria-expanded', 'false');
			await moreToggle.click();
			await expect(moreToggle).toHaveAttribute('aria-expanded', 'true');
			await expect(leftRail.getByRole('link', { name: /Đọc báo tiếng Nhật/i })).toBeVisible();
			await expect(leftRail.getByRole('link', { name: /Thi thử JLPT/i })).toBeVisible();
		} else {
			await page.getByTestId('mobile-nav-more-btn').click();
			const mobileSheet = page.getByTestId('mobile-nav-more-sheet');
			await expect(mobileSheet).toBeVisible();
			await expect(mobileSheet.getByTestId('mobile-workspace-mode-toggle')).toBeVisible();
			await expect(mobileSheet.getByText(/Luyện tập & Học thêm/i)).toBeVisible();
			await expect(mobileSheet.getByText(/Tiện ích & Cài đặt/i)).toBeVisible();
			await mobileSheet.getByRole('button', { name: 'Đóng menu' }).click();
		}

		// 2. Non-blocking 10-second Quick Onboarding selects N5 + JLPT Exam goal
		const quickOnboarding = page.getByTestId('home-quick-onboarding');
		await expect(quickOnboarding).toBeVisible();
		await quickOnboarding.getByTestId('quick-onboarding-level-N5').click();
		await quickOnboarding.getByTestId('quick-onboarding-goal-jlpt_exam').click();
		await quickOnboarding.getByTestId('quick-onboarding-apply').click();

		await expect(quickOnboarding).toHaveCount(0);
		await expect(page.getByText(/MỤC TIÊU JLPT N5/i).first()).toBeVisible();
		await expect(page.getByText(/Làm thử đề thi JLPT N5 chuẩn giờ/i)).toBeVisible();

		await assertZeroRawEmojiInUiControls(page, 'Simple Mode Home /');
		await assertWcagContrastAndNoWhiteOnYellow(page, 'Simple Mode Home /');
		await saveUiScreenshot(
			page,
			isMobile ? 'ui_simple_home_mobile.png' : 'ui_simple_home_desktop.png'
		);

		// 3. /study in Simple Mode collapses advanced panels behind Warm Cream accordion
		await page.goto('/study', { waitUntil: 'networkidle' });
		const advancedAccordion = page.getByTestId('study-advanced-accordion');
		await expect(advancedAccordion).toBeVisible();
		const advancedToggle = page.getByTestId('study-advanced-toggle');
		await expect(advancedToggle).toHaveAttribute('aria-expanded', 'false');

		await assertWarmCreamHoneyPaletteOnly(page, 'Simple Mode Study /study (Collapsed)');
		await assertZeroRawEmojiInUiControls(page, 'Simple Mode Study /study');
		await assertWcagContrastAndNoWhiteOnYellow(page, 'Simple Mode Study /study');
		if (!isMobile) {
			await saveUiScreenshot(page, 'ui_simple_study_desktop.png');
		}

		await advancedToggle.click();
		await expect(advancedToggle).toHaveAttribute('aria-expanded', 'true');
		await expect(page.getByText(/Chọn cách luyện tập riêng/i)).toBeVisible();
		await assertWarmCreamHoneyPaletteOnly(page, 'Simple Mode Study /study (Expanded)');

		// 4. Switch 1-tap to Full Mode and confirm persistence across reload
		if (!isMobile) {
			await page.getByTestId('left-rail-workspace-mode-toggle').click();
		} else {
			await page.getByTestId('mobile-nav-more-btn').click();
			await page
				.getByTestId('mobile-workspace-mode-toggle')
				.getByRole('button', { name: 'Đầy đủ', exact: true })
				.click();
			await page.getByTestId('mobile-nav-more-sheet').getByRole('button', { name: 'Đóng menu' }).click();
		}

		await expect(page.locator('html')).toHaveAttribute('data-workspace-mode', 'full');
		await expect(page.getByTestId('study-advanced-accordion')).toHaveCount(0);
		await expect(page.getByText(/Thang 6 Bậc Truy xuất Đa Giác Quan/i)).toBeVisible();

		await page.reload({ waitUntil: 'networkidle' });
		await expect(page.locator('html')).toHaveAttribute('data-workspace-mode', 'full');
		await expect(page.getByText(/Thang 6 Bậc Truy xuất Đa Giác Quan/i)).toBeVisible();
		await assertWarmCreamHoneyPaletteOnly(page, 'Full Mode Study /study');
		await assertWcagContrastAndNoWhiteOnYellow(page, 'Full Mode Study /study');

		// 5. Verify Full Mode restores detailed stats strip on Home & Settings syncs switch
		await page.goto('/', { waitUntil: 'networkidle' });
		await expect(page.getByTestId('home-full-stats-strip')).toBeVisible();
		await assertWcagContrastAndNoWhiteOnYellow(page, 'Full Mode Home /');
		if (!isMobile) {
			await saveUiScreenshot(page, 'ui_full_home_desktop.png');
		}

		await page.goto('/settings', { waitUntil: 'networkidle' });
		await expect(page.getByTestId('settings-workspace-mode-full')).toHaveAttribute(
			'aria-pressed',
			'true'
		);
		await page.getByTestId('settings-workspace-mode-simple').click();
		await expect(page.locator('html')).toHaveAttribute('data-workspace-mode', 'simple');

		monitor.assertCleanRuntime();
	});
});


