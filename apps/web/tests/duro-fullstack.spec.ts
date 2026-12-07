import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LOCAL_ARTIFACT_DIR = path.resolve(__dirname, '../test-results/ui-artifacts');
const OPTIONAL_BRAIN_ARTIFACT_DIR = path.resolve(
	os.homedir(),
	'.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/b6da6fd7-1b57-44ec-a25f-2ac2efcbe0a6'
);

function resolveScreenshotMirrorDirs(): string[] {
	const extraDirs: string[] = [];
	if (process.env.DURO_ARTIFACT_DIR) {
		extraDirs.push(path.resolve(process.env.DURO_ARTIFACT_DIR));
	} else if (existsSync(OPTIONAL_BRAIN_ARTIFACT_DIR)) {
		extraDirs.push(OPTIONAL_BRAIN_ARTIFACT_DIR);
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

test.describe('Duro Milestone 1 Full-Stack Live E2E & WCAG Verification', () => {
	test('Luồng 1: Dashboard Figma (Desktop 1440x900 & Mobile 390x844), Learning Profile Rail & Axe WCAG', async ({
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

		await page.goto('/', { waitUntil: 'networkidle' });

		await expect(
			page.getByRole('heading', { name: /15 Phút Chống Quên Hôm Nay/i })
		).toBeVisible();
		await expect(page.getByRole('link', { name: /Bắt đầu 15 phút chống quên/i })).toBeVisible();
		await expect(page.getByRole('heading', { name: /Tiếp tục lộ trình đang học/i })).toBeVisible();

		if (!isMobile) {
			await expect(page.getByText('Hồ sơ học tập').first()).toBeVisible();
			await expect(page.getByText('Hoạt động & Độ nhớ 7 ngày').first()).toBeVisible();
		} else {
			const mobileNav = page.getByRole('navigation', { name: /Điều hướng di động/i });
			await expect(mobileNav).toBeVisible();
		}

		await assertWcagContrastAndNoWhiteOnYellow(
			page,
			isMobile ? 'Dashboard Mobile 390x844' : 'Dashboard Desktop 1440x900'
		);

		await saveUiScreenshot(page, isMobile ? 'ui_mobile_dashboard.png' : 'ui_dashboard_figma.png');

		monitor.assertCleanRuntime();
	});

	test('Luồng 2: Mazii Search (Tiếng Việt & Hán Việt dir=auto, IME Guard, Back Sync, Listbox ARIA Axe, Quick-Lookup, De-inflection & Translate)', async ({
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
			name: /Ô tìm kiếm từ điển đa năng Mazii Omni-Search/i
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

		await assertWcagContrastAndNoWhiteOnYellow(page, 'Mazii Search 5-Tab De-inflection');

		if (!isMobile) {
			await saveUiScreenshot(page, 'ui_search_mazii.png');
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

		// 4. Kana Copybook Studio smoke + WCAG verification
		await page.goto('/kanji-studio/kana', { waitUntil: 'networkidle' });
		await assertWcagContrastAndNoWhiteOnYellow(page, 'Kana Copybook Studio');

		monitor.assertCleanRuntime();
	});

	test('Luồng 4: Đồng bộ /settings (93% & N2) ⇄ IndexedDB DuroUnifiedDB (userSettings) & Công cụ Đổi Tên (/tools/convert-name)', async ({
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

		await assertWcagContrastAndNoWhiteOnYellow(page, 'Settings FSRS & JLPT Sync');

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

	test('Luồng 6: Đọc Báo Phân Cấp (/reading/[slug]) — Bật/Tắt Furigana Zero-CLS, Bookmark Số 0|1 & Chuyển Bài Không Tràn Câu', async ({
		page
	}) => {
		const monitor = attachRuntimeMonitors(page);

		await page.goto('/reading/mua-hoa-anh-dao-va-van-hoa-hanami', { waitUntil: 'networkidle' });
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
		}
		await expect(toolbar).toContainText('Câu 5/5');

		await page
			.locator('a[href$="/reading/duro-easy-eco-bag-habit-n4"]')
			.first()
			.click();
		await expect(page).toHaveURL(/\/reading\/duro-easy-eco-bag-habit-n4$/);
		await expect(toolbar).toContainText('Câu 1/4');
		await expect(toolbar).not.toContainText('Câu 5/4');

		await assertWcagContrastAndNoWhiteOnYellow(page, 'Graded News Article Reader');

		monitor.assertCleanRuntime();
	});

	test('Luồng 7: Phiên học FSRS (/study), Đồ thị Thanh phù (/study/knowledge-graph) & Sổ tay BYOD CSV + Backup JSON (/study/notebooks)', async ({
		page
	}, testInfo) => {
		const monitor = attachRuntimeMonitors(page);
		const isMobile = testInfo.project.name === 'mobile-chromium';

		// 1. /study FSRS v5 Hub + grade 1 card to verify srsReviewLogs persistence
		await page.goto('/study', { waitUntil: 'networkidle' });
		await expect(
			page.getByRole('heading', { name: /15 Phút Chống Quên Hôm Nay/i })
		).toBeVisible();
		await assertWcagContrastAndNoWhiteOnYellow(page, 'FSRS Study Hub');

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

		// 2. /study/knowledge-graph — 5-Color Mastery Map, Phonetic Series 青 -> セイ & 12-Axis Grammar Matrix
		await page.goto('/study/knowledge-graph', { waitUntil: 'networkidle' });
		await expect(
			page.getByRole('heading', { name: /Toàn cảnh Sức khỏe Trí nhớ Cá nhân/i })
		).toBeVisible();
		await expect(page.getByText(/THANH/i).first()).toBeVisible();
		await expect(page.getByText(/セイ/).first()).toBeVisible();
		await assertWcagContrastAndNoWhiteOnYellow(page, 'Knowledge Graph & Phonetic Series 青');

		if (!isMobile) {
			await saveUiScreenshot(page, 'ui_knowledge_fsrs.png');
		}

		await page.getByRole('button', { name: /Ma trận Đối chiếu 12 Trục Ngữ pháp/i }).click();
		await expect(
			page.getByRole('heading', { name: /Ma trận Đối chiếu Trực diện Các Mẫu Ngữ pháp Dễ Nhầm/i })
		).toBeVisible();
		await assertWcagContrastAndNoWhiteOnYellow(page, '12-Axis Grammar Contrast Matrix');

		// 3. /study/notebooks — Create 2-tier folder, BYOD CSV Import & Full Study Backup JSON Export/Restore
		await page.goto('/study/notebooks', { waitUntil: 'networkidle' });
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

		monitor.assertCleanRuntime();
	});
});
