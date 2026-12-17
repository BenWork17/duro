import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import {
	expect,
	request as playwrightRequest,
	test,
	type Locator,
	type Page
} from '@playwright/test';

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
 * Runs @axe-core/playwright WCAG 2.1 A/AA analysis (strictly enforcing 0 WCAG violations)
 * AND performs a direct DOM computed-style audit verifying 0 white text (#FFFFFF) on any
 * warm yellow surface across Cream & Honey Gold UI states.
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

function getAdminUserEntry(page: Page, isMobile: boolean, email: string): Locator {
	const selector = isMobile
		? `article[data-testid="admin-user-card"][data-user-email="${email}"]`
		: `tr[data-testid="admin-user-row"][data-user-email="${email}"]`;
	return page.locator(selector);
}

async function assertZeroRawEmojiInUiControls(page: Page, screenName: string): Promise<void> {
	const offenders = await page.evaluate(() => {
		const emojiRegex = /\p{Extended_Pictographic}/gu;
		const selector =
			'button, a, [role="button"], [role="tab"], [role="switch"], span[class*="rounded-full"], div[class*="rounded-full"], [class*="badge"], [class*="pill"]';
		const found: Array<{ tag: string; text: string }> = [];
		for (const el of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
			const rect = el.getBoundingClientRect();
			if (rect.width === 0 || rect.height === 0) continue;
			const style = window.getComputedStyle(el);
			if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) {
				continue;
			}
			const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
			if (text && emojiRegex.test(text)) {
				found.push({ tag: el.tagName.toLowerCase(), text: text.slice(0, 80) });
			}
		}
		return found;
	});
	expect(
		offenders,
		`[${screenName}] Expected 0 raw OS emojis in UI controls, found: ${JSON.stringify(offenders)}`
	).toHaveLength(0);
}

test.describe('Duro v3.1 Auth, Guest FSRS Auto-Merge, Snapshot Isolation & Admin Portal E2E', () => {
	test.setTimeout(90_000);

	test('Luồng E2E-1 → E2E-4: Guest Auto-Merge (/auth/register), RBAC 403 (/admin), Logout Snapshot Isolation, Admin CRUD, 5-Color FSRS Drawer & Audit Logs', async ({
		page
	}, testInfo) => {
		const monitor = attachRuntimeMonitors(page);
		const isMobile = testInfo.project.name === 'mobile-chromium';
		const baseURL = testInfo.project.use.baseURL ?? 'http://localhost:4173';
		const runTag = `${isMobile ? 'mob' : 'desk'}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

		const learnerName = isMobile ? 'Phạm Thảo Vy' : 'Nguyễn Minh Anh';
		const learnerEmail = `hocvien.${runTag}@duro.test`;
		const learnerPassword = 'DuroLearner!2026';

		const managedName = isMobile ? 'Trần Quốc Bảo' : 'Lê Thu Hà';
		const managedEmail = `testuser.${runTag}@duro.test`;
		const managedInitialPassword = 'InitialPass!2026';
		const managedResetPassword = 'ResetPass!2026';

		let registeredLearnerId = '';

		const isolatedApi = await playwrightRequest.newContext({ baseURL });
		try {
			await test.step('Luồng E2E-1: Trạng thái Guest (13 thẻ FSRS & 5 sổ tay) → /auth/register Auto-Merge không mất dữ liệu', async () => {
				const readyRes = await isolatedApi.get('/readyz');
				expect(readyRes.status()).toBe(200);
				const readyBody = (await readyRes.json()) as {
					status: string;
					authReady?: boolean;
				};
				expect(readyBody.status).toBe('ok');
				expect(readyBody.authReady).toBe(true);

				const sessionProbe = await isolatedApi.get('/api/v1/auth/session');
				expect(sessionProbe.status()).toBe(200);
				const sessionProbeJson = (await sessionProbe.json()) as {
					authenticated: boolean;
					user: unknown;
				};
				expect(sessionProbeJson.authenticated).toBe(false);
				expect(sessionProbeJson.user).toBeNull();

				await page.goto('/', { waitUntil: 'networkidle' });
				await expect(page.getByTestId('header-login-link')).toBeVisible();
				await expect(page.getByTestId('left-rail-admin-link')).toHaveCount(0);

				if (!isMobile) {
					await expect(page.getByText('Khách · Lưu cục bộ')).toBeVisible();
				}

				await expect
					.poll(async () => {
						const cards = await readDuroIdbStoreAll<{ id: string; deletedAt?: string | null }>(
							page,
							'srsCards'
						);
						const folders = await readDuroIdbStoreAll<{ id: string; deletedAt?: string | null }>(
							page,
							'studyFolders'
						);
						return {
							cards: cards.filter((c) => !c.deletedAt).length,
							folders: folders.filter((f) => !f.deletedAt).length
						};
					})
					.toEqual({ cards: 13, folders: 5 });

				// Untouched demo seed must NOT show a fake guest-merge notice on /auth/register
				await page.goto('/auth/register', { waitUntil: 'networkidle' });
				await expect(page.getByTestId('guest-merge-notice')).toHaveCount(0);

				// Save 1 real vocab card as Guest so Guest-to-Account merge preserves real study progress
				await page.goto('/search?q=%E9%A3%9F%E3%81%B9%E3%82%8B', { waitUntil: 'networkidle' });
				await page.getByRole('button', { name: /Lưu vào Sổ tay/i }).first().click();
				await expect(page.getByRole('button', { name: /Đã lưu vào Sổ tay/i }).first()).toBeVisible();

				await page.goto('/auth/register', { waitUntil: 'networkidle' });
				await expect(
					page.getByRole('heading', { name: /Tạo tài khoản học viên Duro/i })
				).toBeVisible();

				const mergeNotice = page.getByTestId('guest-merge-notice');
				await expect(mergeNotice).toBeVisible();
				await expect(mergeNotice).toContainText('1 thẻ FSRS');

				// PasswordStrengthMeter 4-tier live reactivity + show/hide password toggle
				const pwMeter = page.getByTestId('password-strength-meter');
				await expect(pwMeter).toContainText(/Chưa nhập mật khẩu/i);

				const pwInput = page.getByTestId('register-password-input');
				const pwToggle = page.getByTestId('register-toggle-password');
				await expect(pwInput).toHaveAttribute('type', 'password');
				await expect(pwToggle).toHaveAttribute('aria-label', 'Hiện mật khẩu');

				await pwInput.fill('abc12');
				await expect(pwMeter).toContainText(/Độ mạnh: Yếu/i);

				await pwInput.fill(learnerPassword);
				await expect(pwMeter).toContainText(/Độ mạnh: Rất mạnh/i);

				await pwToggle.click();
				await expect(pwInput).toHaveAttribute('type', 'text');
				await expect(pwToggle).toHaveAttribute('aria-label', 'Ẩn mật khẩu');
				await pwToggle.click();
				await expect(pwInput).toHaveAttribute('type', 'password');

				// Google OAuth button & developer setup guide MUST be completely hidden when GOOGLE_CLIENT_ID is not configured
				await expect(page.getByTestId('google-oauth-btn')).toHaveCount(0);
				await expect(page.getByTestId('google-oauth-guide')).toHaveCount(0);

				await page.getByTestId('register-jlpt-N2').click();
				await expect(page.getByTestId('register-jlpt-N2')).toHaveAttribute('aria-pressed', 'true');

				await page.getByTestId('register-name-input').fill(learnerName);
				await page.getByTestId('register-email-input').fill(learnerEmail);

				await assertWcagContrastAndNoWhiteOnYellow(
					page,
					isMobile ? 'Auth Register Mobile 390x844' : 'Auth Register Desktop 1440x900'
				);

				const registerApiPromise = page.waitForResponse(
					(res) =>
						res.url().includes('/api/v1/auth/register') &&
						res.request().method() === 'POST' &&
						res.status() === 201
				);
				const guestSyncApiPromise = page.waitForResponse(
					(res) =>
						res.url().includes('/api/v1/sync') &&
						res.request().method() === 'POST' &&
						res.status() === 200
				);

				await page.getByTestId('register-submit-btn').click();
				const [registerApiRes, guestSyncRes] = await Promise.all([
					registerApiPromise,
					guestSyncApiPromise
				]);

				const registerJson = (await registerApiRes.json()) as {
					user: { id: string; email: string; role: string };
				};
				expect(registerJson.user.email).toBe(learnerEmail);
				expect(registerJson.user.role).toBe('user');
				registeredLearnerId = registerJson.user.id;

				const syncJson = (await guestSyncRes.json()) as {
					summary: { totalCards: number; notebooksCount: number };
				};
				expect(syncJson.summary.totalCards).toBe(1);
				expect(syncJson.summary.notebooksCount).toBe(1);

				await expect(page).toHaveURL(/\/$/);
				const accountChip = page.getByTestId('account-menu-trigger');
				await expect(accountChip).toBeVisible();
				await expect(accountChip).toContainText(learnerName);

				if (!isMobile) {
					await expect(page.getByTestId('profile-rail-greeting')).toContainText(learnerName);
					await expect(page.getByTestId('profile-rail-role-badge')).toContainText('Học viên');
				}

				// Verify the real saved FSRS card & default notebook survived Guest merge (while untouched demo seed was stripped)
				await expect
					.poll(async () => {
						const cards = await readDuroIdbStoreAll<{
							id: string;
							userId: string | null;
							deletedAt?: string | null;
						}>(page, 'srsCards');
						const folders = await readDuroIdbStoreAll<{
							id: string;
							deletedAt?: string | null;
						}>(page, 'studyFolders');
						const activeCards = cards.filter((c) => !c.deletedAt);
						return {
							cardCount: activeCards.length,
							allOwnedByLearner: activeCards.every((c) => c.userId === registeredLearnerId),
							folderCount: folders.filter((f) => !f.deletedAt).length
						};
					})
					.toEqual({
						cardCount: 1,
						allOwnedByLearner: true,
						folderCount: 1
					});
			});

			await test.step('Luồng E2E-2: Chặn quyền RBAC 403 cho Học viên thường trên /admin & Axe WCAG', async () => {
				await expect(page.getByTestId('left-rail-admin-link')).toHaveCount(0);

				// Open AccountMenuChip popover -> verify learner has 0 admin shortcut & passes WCAG
				await page.getByTestId('account-menu-trigger').click();
				const popover = page.getByTestId('account-menu-popover');
				await expect(popover).toBeVisible();
				await expect(popover).toContainText(learnerEmail);
				await expect(popover.getByTestId('account-menu-admin-link')).toHaveCount(0);
				await assertWcagContrastAndNoWhiteOnYellow(page, 'AccountMenuChip Popover (Learner)');
				await page.keyboard.press('Escape');
				await expect(popover).toHaveCount(0);

				// Verify same-origin cloud_api relies on HttpOnly cookie (never leaking session token to localStorage)
				// and Go RBAC middleware rejects learner session on /api/v1/admin/overview with 403 ADMIN_FORBIDDEN
				const leakedLocalStorageToken = await page.evaluate(() =>
					window.localStorage.getItem('duro:auth-token:cloud_api:v1')
				);
				expect(leakedLocalStorageToken).toBeNull();
				const learnerSessionCookie = (await page.context().cookies()).find(
					(c) => c.name === 'duro_session'
				);
				expect(learnerSessionCookie?.httpOnly).toBe(true);
				expect(learnerSessionCookie?.value).toBeTruthy();
				const rbacApiRes = await isolatedApi.get('/api/v1/admin/overview', {
					headers: { Authorization: `Bearer ${learnerSessionCookie!.value}` }
				});
				expect(rbacApiRes.status()).toBe(403);
				const rbacProblem = (await rbacApiRes.json()) as { code?: string };
				expect(rbacProblem.code).toBe('ADMIN_FORBIDDEN');

				// Direct browser navigation to /admin shows friendly Vietnamese 403 guard state
				await page.goto('/admin', { waitUntil: 'networkidle' });
				const guard403 = page.getByTestId('admin-guard-403');
				await expect(guard403).toBeVisible();
				await expect(guard403).toContainText(/Mã 403 · Từ chối quyền truy cập/i);
				await expect(guard403).toContainText(/Tài khoản hiện tại không có quyền Quản trị viên/i);
				await expect(guard403).toContainText(learnerEmail);
				await expect(page.getByTestId('admin-403-back-home')).toBeVisible();

				await assertWcagContrastAndNoWhiteOnYellow(
					page,
					isMobile ? 'Admin 403 Guard Mobile' : 'Admin 403 Guard Desktop'
				);
			});

			await test.step('Luồng E2E-3: Đăng xuất Cách ly Snapshot & Đăng nhập Bootstrap Admin (/auth/login → /admin)', async () => {
				// Sign out safely via AccountMenuChip
				await page.getByTestId('account-menu-trigger').click();
				await page.getByTestId('account-menu-logout-btn').click();
				await expect(page).toHaveURL(/\/$/);
				await expect(page.getByTestId('header-login-link')).toBeVisible();

				// Verify Snapshot Isolation in DuroUnifiedDB: active workspace wiped to 0 cards while learner's 13-card snapshot is preserved
				await expect
					.poll(async () => {
						const activeCards = await readDuroIdbStoreAll<{ id: string }>(page, 'srsCards');
						const settingsRows = await readDuroIdbStoreAll<{ id: string; userId: string | null }>(
							page,
							'userSettings'
						);
						const snapshots = await readDuroIdbStoreAll<{
							accountId: string;
							dataset?: { srsCards?: unknown[] };
						}>(page, 'localAccountSnapshots');
						const learnerSnap = snapshots.find((s) => s.accountId === registeredLearnerId);
						const defSettings = settingsRows.find((s) => s.id === 'default');
						return {
							activeCardCount: activeCards.length,
							activeOwnerUserId: defSettings?.userId ?? null,
							savedLearnerSnapshotCards: learnerSnap?.dataset?.srsCards?.length ?? 0
						};
					})
					.toEqual({
						activeCardCount: 0,
						activeOwnerUserId: null,
						savedLearnerSnapshotCards: 1
					});

				await page.goto('/auth/login', { waitUntil: 'networkidle' });
				await expect(
					page.getByRole('heading', { name: /Đăng nhập tài khoản Duro/i })
				).toBeVisible();
				await expect(page.locator('main').getByTestId('duro-penguin-logo').first()).toBeVisible();
				await expect(page.getByTestId('guest-merge-notice')).toHaveCount(0);
				await expect(page.getByTestId('google-oauth-btn')).toHaveCount(0);
				await expect(page.getByTestId('demo-admin-quick-card')).toHaveCount(0);

				// DemoAdminQuickCard only renders when ?demo=1 is explicitly provided
				await page.goto('/auth/login?demo=1', { waitUntil: 'networkidle' });
				await expect(page.getByTestId('demo-admin-quick-card')).toBeVisible();
				await expect(page.getByTestId('demo-admin-login-btn')).toBeVisible();

				await assertZeroRawEmojiInUiControls(page, 'Auth Login /auth/login');
				await assertWcagContrastAndNoWhiteOnYellow(
					page,
					isMobile ? 'Auth Login Mobile 390x844' : 'Auth Login Desktop 1440x900'
				);

				if (!isMobile) {
					await saveUiScreenshot(page, 'ui_auth_login.png');
				}

				// Sign in as Bootstrap/Dev Admin (admin@duro.local / DuroAdmin!2026)
				await page.getByTestId('login-email-input').fill('admin@duro.local');
				await page.getByTestId('login-password-input').fill('DuroAdmin!2026');

				const loginToggle = page.getByTestId('login-toggle-password');
				await loginToggle.click();
				await expect(page.getByTestId('login-password-input')).toHaveAttribute('type', 'text');
				await loginToggle.click();

				const adminLoginApiPromise = page.waitForResponse(
					(res) =>
						res.url().includes('/api/v1/auth/login') &&
						res.request().method() === 'POST' &&
						res.status() === 200
				);
				await page.getByTestId('login-submit-btn').click();
				await adminLoginApiPromise;

				await expect(page).toHaveURL(/\/admin$/);
				await expect(page.getByTestId('header-admin-badge')).toBeVisible();

				if (!isMobile) {
					const leftAdminLink = page.getByTestId('left-rail-admin-link');
					await expect(leftAdminLink).toBeVisible();
					await expect(leftAdminLink).toContainText('Quản trị Web');
					await expect(leftAdminLink).toHaveAttribute('aria-current', 'page');
				}

				// Confirm zero cross-account leakage: learner's 13 Guest cards were NOT merged into admin@duro.local
				const adminWorkspaceCards = await readDuroIdbStoreAll<{ id: string }>(page, 'srsCards');
				expect(adminWorkspaceCards).toHaveLength(0);
			});

			await test.step('Luồng E2E-4: 4 Thẻ KPI, Chốt isSelf, Slide-over Bản đồ 5 màu FSRS (13 thẻ), CRUD User & Nhật ký Quản trị (/admin)', async () => {
				await expect(
					page.getByRole('heading', { name: /Cổng Quản Trị Hệ Thống Duro/i })
				).toBeVisible();

				// 1. Verify all 4 KPI cards
				await expect(page.getByTestId('admin-kpi-total-users')).toBeVisible();
				await expect(page.getByTestId('admin-kpi-active-7d')).toBeVisible();
				await expect(page.getByTestId('admin-kpi-synced-fsrs')).toBeVisible();
				await expect(page.getByTestId('admin-kpi-breakdown')).toBeVisible();

				// 2. Verify `isSelf` safety locks on admin@duro.local row/card
				const selfEntry = getAdminUserEntry(page, isMobile, 'admin@duro.local');
				await expect(selfEntry).toBeVisible();
				await expect(selfEntry).toHaveAttribute('data-is-self', 'true');
				await expect(selfEntry).toContainText('Bạn');
				await expect(selfEntry.getByRole('button', { name: /Hạ quyền cho/i })).toBeDisabled();
				await expect(selfEntry.getByRole('button', { name: /^Khóa tài khoản/i })).toBeDisabled();
				await expect(selfEntry.getByRole('button', { name: /^Xóa tài khoản/i })).toBeDisabled();

				// Verify same-origin admin session uses HttpOnly cookie (not localStorage)
				// and Go backend transactional self-lock guard returns 409 ADMIN_SELF_LOCK_FORBIDDEN
				const leakedAdminToken = await page.evaluate(() =>
					window.localStorage.getItem('duro:auth-token:cloud_api:v1')
				);
				expect(leakedAdminToken).toBeNull();
				const adminSessionCookie = (await page.context().cookies()).find(
					(c) => c.name === 'duro_session'
				);
				expect(adminSessionCookie?.httpOnly).toBe(true);
				expect(adminSessionCookie?.value).toBeTruthy();
				const meRes = await isolatedApi.get('/api/v1/auth/me', {
					headers: { Authorization: `Bearer ${adminSessionCookie!.value}` }
				});
				expect(meRes.status()).toBe(200);
				const meJson = (await meRes.json()) as { user: { id: string } };
				const selfLockApiRes = await isolatedApi.patch(
					`/api/v1/admin/users/${meJson.user.id}/status`,
					{
						headers: { Authorization: `Bearer ${adminSessionCookie!.value}` },
						data: { status: 'suspended', reasonVi: 'Kiểm thử tự khóa' }
					}
				);
				expect(selfLockApiRes.status()).toBe(409);
				const selfLockProblem = (await selfLockApiRes.json()) as { code?: string };
				expect(selfLockProblem.code).toBe('ADMIN_SELF_LOCK_FORBIDDEN');

				await assertZeroRawEmojiInUiControls(page, 'Admin Portal Overview /admin');
				await assertWcagContrastAndNoWhiteOnYellow(
					page,
					isMobile ? 'Admin Portal Overview Mobile' : 'Admin Portal Overview Desktop'
				);

				if (!isMobile) {
					await saveUiScreenshot(page, 'ui_admin_portal.png');
				}

				// 3. Open AdminUserDetailDrawer on the learner registered in E2E-1 -> verify 1 synced FSRS card, 5-color map, Streak & 1 notebook + Axe WCAG
				const userSearchInput = page.getByTestId('admin-user-search-input');
				await userSearchInput.fill(learnerEmail);

				const learnerEntry = getAdminUserEntry(page, isMobile, learnerEmail);
				await expect(learnerEntry).toBeVisible();
				await expect(learnerEntry).toContainText('1 thẻ');

				await learnerEntry.getByRole('button', { name: /Chi tiết tiến độ của/i }).click();

				const detailDrawer = page.getByTestId('admin-user-detail-drawer');
				await expect(detailDrawer).toBeVisible();
				await expect(detailDrawer).toContainText(learnerName);
				await expect(detailDrawer).toContainText(learnerEmail);
				await expect(detailDrawer.getByTestId('drawer-total-cards')).toHaveText('1');
				await expect(detailDrawer.getByTestId('drawer-streak-days')).toBeVisible();
				await expect(detailDrawer.getByTestId('drawer-retention-pct')).toBeVisible();

				const masteryMap = detailDrawer.getByTestId('drawer-fsrs-mastery-map');
				await expect(masteryMap).toBeVisible();
				await expect(masteryMap).toContainText('1 thẻ đồng bộ');
				for (const label of [
					'Chưa học',
					'Đang làm quen',
					'Đang ghi nhớ',
					'Sắp quên / Đến hạn',
					'Đã khắc sâu'
				]) {
					await expect(masteryMap).toContainText(label);
				}

				const notebooksSection = detailDrawer.getByTestId('drawer-notebooks-section');
				await expect(notebooksSection).toBeVisible();
				await expect(notebooksSection).toContainText('Sổ tay đã đồng bộ (1)');

				await assertZeroRawEmojiInUiControls(page, 'AdminUserDetailDrawer Open /admin');
				await assertWcagContrastAndNoWhiteOnYellow(
					page,
					isMobile ? 'AdminUserDetailDrawer Open Mobile' : 'AdminUserDetailDrawer Open Desktop'
				);

				await detailDrawer.getByTestId('admin-drawer-close-btn').click();
				await expect(detailDrawer).toHaveCount(0);

				// 4. Create new test user (+ Tạo người dùng mới) -> Search & Filter -> Role (User -> Admin -> User) -> Suspend (403 AUTH_ACCOUNT_SUSPENDED) -> Reactivate -> Reset Password -> Delete
				await page.getByTestId('admin-create-user-btn').click();
				const createModal = page.getByTestId('admin-create-user-modal');
				await expect(createModal).toBeVisible();
				await assertWcagContrastAndNoWhiteOnYellow(page, 'AdminCreateUserModal Open');

				await createModal.getByTestId('create-user-name-input').fill(managedName);
				await createModal.getByTestId('create-user-email-input').fill(managedEmail);
				await createModal.getByTestId('create-user-jlpt-select').selectOption('N2');
				await createModal.getByTestId('create-user-password-input').fill(managedInitialPassword);
				await createModal.getByTestId('create-user-submit-btn').click();
				await expect(createModal).toHaveCount(0);

				// Filter by search + role=user + jlpt=N2
				await userSearchInput.fill(managedEmail);
				await page.getByTestId('admin-filter-role').selectOption('user');
				await page.getByTestId('admin-filter-jlpt').selectOption('N2');

				const managedEntry = getAdminUserEntry(page, isMobile, managedEmail);
				await expect(managedEntry).toBeVisible();
				await expect(managedEntry).toContainText(managedName);
				await expect(managedEntry).toContainText('Học viên');
				await expect(managedEntry).toContainText('N2');

				// Clear role/status dropdown filters (keep email search focused on managedEmail) before toggling role & status
				await page.getByTestId('admin-filter-role').selectOption('');
				await page.getByTestId('admin-filter-jlpt').selectOption('');
				await expect(managedEntry).toBeVisible();

				// Role change: User -> Admin
				await managedEntry.getByRole('button', { name: /Nâng Admin cho/i }).click();
				const confirmModal = page.getByTestId('admin-action-confirm-modal');
				await expect(confirmModal).toBeVisible();
				await assertWcagContrastAndNoWhiteOnYellow(page, 'AdminActionConfirmModal Promote Role');
				await confirmModal
					.getByTestId('admin-confirm-reason-input')
					.fill('Cấp quyền quản trị thử nghiệm E2E');
				await confirmModal.getByTestId('admin-confirm-submit-btn').click();
				await expect(confirmModal).toHaveCount(0);
				await expect(managedEntry).toContainText('Quản trị viên');

				// Role change: Admin -> User
				await managedEntry.getByRole('button', { name: /Hạ quyền cho/i }).click();
				await expect(confirmModal).toBeVisible();
				await confirmModal
					.getByTestId('admin-confirm-reason-input')
					.fill('Thu hồi quyền quản trị về Học viên E2E');
				await confirmModal.getByTestId('admin-confirm-submit-btn').click();
				await expect(confirmModal).toHaveCount(0);
				await expect(managedEntry).toContainText('Học viên');

				// Suspend account: active -> suspended & verify POST /api/v1/auth/login returns 403 AUTH_ACCOUNT_SUSPENDED
				await managedEntry.getByRole('button', { name: /^Khóa tài khoản/i }).click();
				await expect(confirmModal).toBeVisible();
				await assertWcagContrastAndNoWhiteOnYellow(
					page,
					'AdminActionConfirmModal Destructive Suspend'
				);
				await confirmModal
					.getByTestId('admin-confirm-reason-input')
					.fill('Tạm khóa kiểm tra bảo mật E2E');
				await confirmModal.getByTestId('admin-confirm-submit-btn').click();
				await expect(confirmModal).toHaveCount(0);
				await expect(managedEntry).toContainText('Đã khóa');

				const suspendedLoginRes = await isolatedApi.post('/api/v1/auth/login', {
					data: {
						email: managedEmail,
						password: managedInitialPassword
					}
				});
				expect(suspendedLoginRes.status()).toBe(403);
				const suspendedProblem = (await suspendedLoginRes.json()) as { code?: string };
				expect(suspendedProblem.code).toBe('AUTH_ACCOUNT_SUSPENDED');

				// Reactivate account: suspended -> active
				await managedEntry.getByRole('button', { name: /^Mở khóa tài khoản/i }).click();
				await expect(confirmModal).toBeVisible();
				await confirmModal
					.getByTestId('admin-confirm-reason-input')
					.fill('Mở khóa lại sau xác minh E2E');
				await confirmModal.getByTestId('admin-confirm-submit-btn').click();
				await expect(confirmModal).toHaveCount(0);
				await expect(managedEntry).toContainText('Hoạt động');

				// Reset password & verify login succeeds with new password
				await managedEntry.getByRole('button', { name: /Đặt MK cho/i }).click();
				const resetModal = page.getByTestId('admin-reset-password-modal');
				await expect(resetModal).toBeVisible();
				await assertWcagContrastAndNoWhiteOnYellow(page, 'AdminResetPasswordModal Open');
				await resetModal.getByTestId('reset-password-input').fill(managedResetPassword);
				await resetModal
					.getByTestId('reset-password-reason-input')
					.fill('Đặt lại mật khẩu khôi phục E2E');
				await resetModal.getByTestId('reset-password-submit-btn').click();
				await expect(resetModal).toHaveCount(0);

				const reactivatedLoginRes = await isolatedApi.post('/api/v1/auth/login', {
					data: {
						email: managedEmail,
						password: managedResetPassword
					}
				});
				expect(reactivatedLoginRes.status()).toBe(200);

				// Delete test account (requires typing exact target email to confirm destructive action)
				await managedEntry.getByRole('button', { name: /^Xóa tài khoản/i }).click();
				await expect(confirmModal).toBeVisible();
				await expect(confirmModal.getByTestId('admin-confirm-submit-btn')).toBeDisabled();
				await confirmModal.getByTestId('admin-confirm-email-input').fill(managedEmail);
				await expect(confirmModal.getByTestId('admin-confirm-submit-btn')).toBeEnabled();
				await confirmModal
					.getByTestId('admin-confirm-reason-input')
					.fill('Dọn dẹp tài khoản kiểm thử E2E');
				await confirmModal.getByTestId('admin-confirm-submit-btn').click();
				await expect(confirmModal).toHaveCount(0);
				await expect(managedEntry).toHaveCount(0);

				// 5. Switch to Admin Audit Logs tab -> verify full immutable trail for managedEmail + Axe WCAG
				await page.getByTestId('admin-tab-audit').click();
				const auditSection = page.getByTestId('admin-audit-log-section');
				await expect(auditSection).toBeVisible();

				await page.getByTestId('admin-audit-search-input').fill(managedEmail);

				await expect
					.poll(async () => {
						const actions = await auditSection
							.locator('tr[data-testid="admin-audit-row"]')
							.evaluateAll((rows) =>
								rows.map((r) => r.getAttribute('data-audit-action') ?? '').filter(Boolean)
							);
						return Array.from(new Set(actions)).sort();
					})
					.toEqual(
						[
							'user.activate',
							'user.create',
							'user.delete',
							'user.password_reset',
							'user.role_change',
							'user.suspend'
						].sort()
					);

				await expect(auditSection).toContainText(managedName);
				await expect(auditSection).toContainText(managedEmail);
				await expect(auditSection).toContainText('Tạm khóa kiểm tra bảo mật E2E');
				await expect(auditSection).toContainText('Dọn dẹp tài khoản kiểm thử E2E');

				await assertWcagContrastAndNoWhiteOnYellow(
					page,
					isMobile ? 'Admin Audit Logs Table Mobile' : 'Admin Audit Logs Table Desktop'
				);
			});

			monitor.assertCleanRuntime();
		} finally {
			await isolatedApi.dispose();
		}
	});
});
