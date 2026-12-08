import Dexie from 'dexie';
import { ApiClientError } from '$api/client';
import type {
	AuthChangePasswordRequest,
	AuthLoginRequest,
	AuthRegisterRequest,
	AuthRuntimeMode,
	AuthSessionResponse,
	AuthUpdateProfileRequest,
	AuthUser,
	JlptLevel,
	ProblemDetail,
	UserRole
} from '$types/contracts';
import {
	createDefaultUserSettings,
	createEmptyStudyDatasetSnapshot,
	duroDb,
	hasIndexedDb,
	SYSTEM_DEFAULT_FOLDER_ID,
	toPlainCloneable
} from './duro-db';
import type {
	DailyStudySession,
	JlptExamAttempt,
	KanjiCopybookSession,
	LocalAccountSnapshotRecord,
	LocalAdminAuditLogRecord,
	LocalVaultAccount,
	LocalVaultSessionRecord,
	SrsCard,
	StudyDatasetSnapshot,
	StudyFolder
} from './schema';
import { computeUserStudySummary } from './study-sync-merger';

export const LOCAL_VAULT_PBKDF2_ITERATIONS = 120_000;
export const LOCAL_VAULT_SALT_BYTES = 16;
export const LOCAL_VAULT_KEY_BITS = 256;
export const LOCAL_VAULT_SESSION_TTL_MS = 30 * 86_400_000; // 30 days

export const DEMO_ADMIN_EMAIL = 'admin@duro.local';
export const DEMO_ADMIN_PASSWORD = 'DuroAdmin!2026';
export const DEMO_LEARNER_EMAIL = 'hocvien@duro.local';
export const DEMO_LEARNER_PASSWORD = 'DuroUser!2026';
export const DEMO_LEARNER_2_EMAIL = 'hoang.nam@duro.local';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_JLPT = new Set<JlptLevel>(['N5', 'N4', 'N3', 'N2', 'N1']);

export function normalizeVaultEmail(email: string): string {
	return email.trim().toLowerCase();
}

export function normalizeJlptLevel(raw: string | undefined | null, fallback: JlptLevel = 'N3'): JlptLevel {
	const upper = (raw ?? '').trim().toUpperCase() as JlptLevel;
	return VALID_JLPT.has(upper) ? upper : fallback;
}

export function makeVaultProblemError(
	status: number,
	code: string,
	title: string,
	detailVi: string
): ApiClientError {
	const problem: ProblemDetail = {
		type: `https://duro.app/problems/${code.toLowerCase().replace(/_/g, '-')}`,
		title,
		status,
		code,
		detailVi
	};
	return new ApiClientError(detailVi, status, problem);
}

function bytesToBase64Url(bytes: Uint8Array): string {
	let binary = '';
	for (let i = 0; i < bytes.length; i++) {
		binary += String.fromCharCode(bytes[i]!);
	}
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
	const padded = b64url.replace(/-/g, '+').replace(/_/g, '/');
	const padLen = (4 - (padded.length % 4)) % 4;
	const binary = atob(padded + '='.repeat(padLen));
	const out = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		out[i] = binary.charCodeAt(i);
	}
	return out;
}

function bytesToHex(bytes: Uint8Array): string {
	let hex = '';
	for (let i = 0; i < bytes.length; i++) {
		hex += bytes[i]!.toString(16).padStart(2, '0');
	}
	return hex;
}

/**
 * Constant-time byte slice equality check (XOR accumulator across all bytes).
 */
export function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
	if (a.length !== b.length || a.length === 0) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) {
		diff |= a[i]! ^ b[i]!;
	}
	return diff === 0;
}

function makeVaultId(prefix: string): string {
	const bytes = new Uint8Array(12);
	crypto.getRandomValues(bytes);
	return `${prefix}_${bytesToHex(bytes)}`;
}

/**
 * Derives a 256-bit key via Web Crypto PBKDF2-HMAC-SHA256 using NFC-normalized UTF-8 password bytes.
 * MUST ALWAYS be awaited outside `duroDb.transaction(...)` to avoid `TransactionInactiveError`.
 */
async function derivePbkdf2Bytes(
	password: string,
	salt: Uint8Array,
	iterations: number
): Promise<Uint8Array> {
	const normalizedPw = password.normalize('NFC');
	const pwBytes = new TextEncoder().encode(normalizedPw);
	const keyMaterial = await crypto.subtle.importKey('raw', pwBytes, 'PBKDF2', false, [
		'deriveBits'
	]);
	const safeSalt = new Uint8Array(salt.byteLength);
	safeSalt.set(salt);
	const bits = await crypto.subtle.deriveBits(
		{
			name: 'PBKDF2',
			hash: 'SHA-256',
			salt: safeSalt,
			iterations
		},
		keyMaterial,
		LOCAL_VAULT_KEY_BITS
	);
	return new Uint8Array(bits);
}

export async function hashPasswordPbkdf2(
	password: string,
	iterations = LOCAL_VAULT_PBKDF2_ITERATIONS
): Promise<{
	passwordAlgo: 'PBKDF2-SHA256';
	passwordIterations: number;
	passwordSaltB64: string;
	passwordHashB64: string;
}> {
	const salt = new Uint8Array(LOCAL_VAULT_SALT_BYTES);
	crypto.getRandomValues(salt);
	const hashBytes = await derivePbkdf2Bytes(password, salt, iterations);
	return {
		passwordAlgo: 'PBKDF2-SHA256',
		passwordIterations: iterations,
		passwordSaltB64: bytesToBase64Url(salt),
		passwordHashB64: bytesToBase64Url(hashBytes)
	};
}

export async function verifyPasswordPbkdf2(
	password: string,
	record: Pick<LocalVaultAccount, 'passwordIterations' | 'passwordSaltB64' | 'passwordHashB64'>
): Promise<boolean> {
	try {
		const salt = base64UrlToBytes(record.passwordSaltB64);
		const expected = base64UrlToBytes(record.passwordHashB64);
		const iters = Math.max(10_000, record.passwordIterations || LOCAL_VAULT_PBKDF2_ITERATIONS);
		const derived = await derivePbkdf2Bytes(password, salt, iters);
		return constantTimeEqualBytes(derived, expected);
	} catch {
		return false;
	}
}

export async function sha256Hex(rawToken: string): Promise<string> {
	const data = new TextEncoder().encode(rawToken);
	const digest = await crypto.subtle.digest('SHA-256', data);
	return bytesToHex(new Uint8Array(digest));
}

export async function createOpaqueSessionTokenPair(): Promise<{
	rawToken: string;
	tokenSha256: string;
}> {
	const randomBytes = new Uint8Array(32);
	crypto.getRandomValues(randomBytes);
	const rawToken = `duro_lv_${bytesToBase64Url(randomBytes)}`;
	const tokenSha256 = await sha256Hex(rawToken);
	return { rawToken, tokenSha256 };
}

export function toAuthUserFromVaultAccount(account: LocalVaultAccount): AuthUser {
	return {
		id: account.id,
		email: account.email,
		displayName: account.displayName,
		avatarUrl: account.avatarUrl,
		role: account.role,
		status: account.status,
		targetJlptLevel: account.targetJlptLevel,
		authProviders: [...(account.authProviders ?? ['password'])],
		emailVerified: account.emailVerified,
		lastLoginAt: account.lastLoginAt ?? undefined,
		lastSyncAt: account.lastSyncAt ?? undefined,
		syncSeq: account.syncSeq,
		createdAt: account.createdAt,
		updatedAt: account.updatedAt
	};
}

function formatLocalDate(d: Date): string {
	const yyyy = d.getFullYear();
	const mm = String(d.getMonth() + 1).padStart(2, '0');
	const dd = String(d.getDate()).padStart(2, '0');
	return `${yyyy}-${mm}-${dd}`;
}

function buildSeededLearnerDataset(params: {
	userId: string;
	displayName: string;
	jlptLevel: JlptLevel;
	variant: 'minh_anh_n3' | 'hoang_nam_n4' | 'admin_n2';
	now: Date;
}): StudyDatasetSnapshot {
	const nowMs = params.now.getTime();
	const nowIso = params.now.toISOString();
	const day = 86_400_000;
	const hr = 3_600_000;

	const baseFolder: StudyFolder = {
		id: SYSTEM_DEFAULT_FOLDER_ID,
		userId: params.userId,
		name: 'Sổ tay Cốt lõi N5–N3',
		description: 'Từ vựng, Kanji và Ngữ pháp trọng tâm đang ôn luyện mỗi ngày',
		parentFolderId: null,
		parentFolderKey: '',
		icon: 'BookMarked',
		colorTag: 'honey',
		tags: ['JLPT', 'Cốt lõi'],
		isSystemDefault: true,
		sortOrder: 1,
		createdAt: nowIso,
		updatedAt: nowIso,
		syncedAt: nowIso,
		deletedAt: null,
		version: 1,
		activeNum: 1,
		syncPending: 0
	};

	const customFolderId =
		params.variant === 'minh_anh_n3'
			? 'folder-seed-n3-dokkai'
			: params.variant === 'hoang_nam_n4'
				? 'folder-seed-n4-kaiwa'
				: 'folder-seed-admin-keigo';
	const customFolderName =
		params.variant === 'minh_anh_n3'
			? 'Từ vựng Đọc hiểu N3 Trọng tâm'
			: params.variant === 'hoang_nam_n4'
				? 'Hội thoại Đời sống & Động từ N4'
				: 'Kính ngữ Doanh nghiệp N2';

	const customFolder: StudyFolder = {
		id: customFolderId,
		userId: params.userId,
		name: customFolderName,
		parentFolderId: null,
		parentFolderKey: '',
		icon: 'FolderHeart',
		colorTag: params.variant === 'hoang_nam_n4' ? 'sky' : 'emerald',
		tags: [params.jlptLevel],
		isSystemDefault: false,
		sortOrder: 2,
		createdAt: nowIso,
		updatedAt: nowIso,
		syncedAt: nowIso,
		deletedAt: null,
		version: 1,
		activeNum: 1,
		syncPending: 0
	};

	const mkCard = (
		id: string,
		targetType: SrsCard['targetType'],
		targetId: string,
		headword: string,
		reading: string,
		sinoVi: string,
		meaningVi: string,
		state: SrsCard['state'],
		reps: number,
		stability: number,
		dueOffsetMs: number,
		isLeech = false
	): SrsCard => ({
		id,
		userId: params.userId,
		targetType,
		targetId,
		headword,
		reading,
		sinoVi,
		meaningVi,
		jlptLevel: params.jlptLevel,
		folderIds: [SYSTEM_DEFAULT_FOLDER_ID, customFolderId],
		tags: [params.jlptLevel],
		dueAt: new Date(nowMs + dueOffsetMs).toISOString(),
		stability,
		difficulty: 4.8,
		elapsedDays: reps > 0 ? 2 : 0,
		scheduledDays: Math.max(0, Math.round(stability)),
		learningSteps: 0,
		reps,
		lapses: isLeech ? 3 : 0,
		state,
		lastReviewAt: reps > 0 ? new Date(nowMs - 16 * hr).toISOString() : null,
		pendingFreezeOffsetMs: 0,
		lastModality: reps > 0 ? 'flashcard_jp_vi' : null,
		lastExampleSentenceIndex: 0,
		kanjiWriteMasteryScore: targetType === 'kanji' ? 88 : 75,
		aiUsageVerifiedCount: 1,
		totalWrongCount: isLeech ? 3 : 0,
		isLeech,
		leechNum: isLeech ? 1 : 0,
		leechFlaggedAt: isLeech ? nowIso : null,
		leechResolvedCount: 0,
		confusedWithIds: [],
		personalMnemonicVi: null,
		isSuspended: false,
		suspendedNum: 0,
		createdAt: nowIso,
		updatedAt: nowIso,
		syncedAt: nowIso,
		deletedAt: null,
		version: 1,
		activeNum: 1,
		syncPending: 0
	});

	const srsCards: SrsCard[] =
		params.variant === 'minh_anh_n3'
			? [
					mkCard('seed-ma-1', 'vocab', 'vocab_nattoku', '納得', 'なっとく', 'NẠP ĐẮC', 'Hiểu rõ và đồng tình', 2, 9, 28.5, 25 * day),
					mkCard('seed-ma-2', 'vocab', 'vocab_seisan', '精算', 'せいさん', 'TINH TOÁN', 'Quyết toán chi phí', 2, 5, 11.2, 9 * day),
					mkCard('seed-ma-3', 'kanji', '青', '青', 'セイ・あお', 'THANH', 'Màu xanh, thanh niên', 2, 8, 32.0, 28 * day),
					mkCard('seed-ma-4', 'grammar', 'gram_okagede', '〜おかげで', 'おかげで', '', 'Nhờ có... (kết quả tích cực)', 2, 4, 5.4, -3 * hr),
					mkCard('seed-ma-5', 'vocab', 'vocab_soudan', '相談', 'そうだん', 'TƯƠNG ĐÀM', 'Bàn bạc, trao đổi', 1, 2, 1.9, 18 * hr),
					mkCard('seed-ma-6', 'vocab', 'vocab_seikyuu', '請求', 'せいきゅう', 'THỈNH CẦU', 'Yêu cầu thanh toán', 0, 0, 0, 0)
				]
			: params.variant === 'hoang_nam_n4'
				? [
						mkCard('seed-hn-1', 'vocab', 'vocab_seiten', '晴天', 'せいてん', 'TÌNH THIÊN', 'Trời quang mây tạnh', 2, 7, 24.0, 20 * day),
						mkCard('seed-hn-2', 'vocab', 'vocab_todokeru', '届ける', 'とどける', 'GIỚI', 'Giao nộp tới tận nơi', 2, 5, 6.2, -4 * hr, true),
						mkCard('seed-hn-3', 'grammar', 'gram_tara_cond', '〜たら', 'たら', '', 'Nếu / Sau khi...', 2, 4, 9.5, 7 * day),
						mkCard('seed-hn-4', 'kanji', '待', '待', 'タイ・まつ', 'ĐÃI', 'Chờ đợi, kỳ vọng', 1, 2, 2.0, 12 * hr)
					]
				: [
						mkCard('seed-ad-1', 'vocab', 'vocab_nihongo', '日本語', 'にほんご', 'NHẬT BẢN NGỮ', 'Tiếng Nhật', 2, 12, 95.0, 80 * day),
						mkCard('seed-ad-2', 'vocab', 'vocab_benkyou', '勉強', 'べんきょう', 'MIỄN CƯỜNG', 'Học tập, nghiên cứu', 2, 9, 42.0, 35 * day),
						mkCard('seed-ad-3', 'vocab', 'vocab_seiketsu', '清潔', 'せいけつ', 'THANH KHIẾT', 'Sạch sẽ, tinh tươm', 2, 5, 14.0, 11 * day)
					];

	const streakLen = params.variant === 'minh_anh_n3' ? 5 : params.variant === 'hoang_nam_n4' ? 3 : 4;
	const dailyStats: DailyStudySession[] = [];
	for (let i = streakLen - 1; i >= 0; i--) {
		const d = new Date(nowMs - i * day);
		const dateLocal = formatLocalDate(d);
		const done = 16 + ((i * 3) % 10);
		dailyStats.push({
			id: `session-${params.userId}-${dateLocal}`,
			userId: params.userId,
			studyDateLocal: dateLocal,
			sessionMode: 'daily_15min',
			plannedQuota: { dueFsrsCount: 14, ghostAndLeechCount: 4, graphNewCount: 2 },
			completedCount: done,
			correctCount: Math.max(1, Math.round(done * 0.9)),
			targetCount: 20,
			durationSeconds: done * 36,
			avgRetrievabilityBefore: 0.86,
			avgRetrievabilityAfter: 0.94,
			completedAt: d.toISOString(),
			createdAt: d.toISOString(),
			updatedAt: d.toISOString(),
			syncedAt: nowIso,
			deletedAt: null,
			version: 1,
			activeNum: 1,
			syncPending: 0
		});
	}

	const kanjiCopyLogs: KanjiCopybookSession[] = [
		{
			id: `copy-${params.userId}-1`,
			userId: params.userId,
			kanji: params.variant === 'hoang_nam_n4' ? '待' : '青',
			sourceMode: 'studio_10',
			status: 'completed',
			completedCells: 10,
			totalCells: 10,
			stage3AvgAccuracy: params.variant === 'hoang_nam_n4' ? 84 : 93,
			stage3HintsUsed: 0,
			derivedFsrsRating: 4,
			createdAt: nowIso,
			updatedAt: nowIso,
			syncedAt: nowIso,
			deletedAt: null,
			version: 1
		}
	];

	const examAttempts: JlptExamAttempt[] = [
		{
			id: `exam-${params.userId}-1`,
			userId: params.userId,
			examId: `jlpt-${params.jlptLevel.toLowerCase()}-mock-1`,
			examTitleVi: `Đề thi thử JLPT ${params.jlptLevel} Chuẩn CBT #1`,
			jlptLevel: params.jlptLevel,
			status: 'completed',
			remainingSeconds: 420,
			answersMap: { q1: 'A', q2: 'C', q3: 'B' },
			totalScore: params.variant === 'hoang_nam_n4' ? 118 : 142,
			maxScore: 180,
			passed: true,
			isPassed: true,
			submittedAt: new Date(nowMs - 2 * day).toISOString(),
			createdAt: new Date(nowMs - 2 * day).toISOString(),
			updatedAt: new Date(nowMs - 2 * day).toISOString(),
			syncedAt: nowIso,
			deletedAt: null,
			version: 1
		}
	];

	return {
		...createEmptyStudyDatasetSnapshot(),
		notebooks: [baseFolder, customFolder],
		srsCards,
		dailyStats,
		kanjiCopyLogs,
		examAttempts,
		uiPrefs: {
			...createDefaultUserSettings(nowIso),
			id: 'default',
			userId: params.userId,
			displayName: params.displayName,
			targetJlptLevel: params.jlptLevel,
			streakDays: streakLen,
			lastStudyDateLocal: formatLocalDate(params.now),
			syncedAt: nowIso,
			syncPending: 0
		}
	};
}

let vaultSeedInFlight: Promise<void> | null = null;
let dummyPbkdf2RecordPromise: Promise<{
	passwordIterations: number;
	passwordSaltB64: string;
	passwordHashB64: string;
}> | null = null;

async function getDummyPbkdf2Record() {
	if (!dummyPbkdf2RecordPromise) {
		dummyPbkdf2RecordPromise = hashPasswordPbkdf2('DuroDummyConstantTimeGuard!2026');
	}
	return dummyPbkdf2RecordPromise;
}

/**
 * Idempotently seeds the Local Browser Auth Vault (`admin@duro.local` + 2 sample learners
 * with realistic FSRS v5 snapshots & `system.bootstrap_admin` audit log) for GitHub Pages
 * Static SPA (`local_vault` mode).
 * Performs all Web Crypto PBKDF2 derivations strictly OUTSIDE `duroDb.transaction(...)`.
 */
export async function ensureLocalVaultSeeded(): Promise<void> {
	if (!hasIndexedDb()) return;
	if (vaultSeedInFlight) return vaultSeedInFlight;

	vaultSeedInFlight = Dexie.ignoreTransaction(() =>
		(async () => {
			const existingCount = await duroDb.localAccounts.count();
			if (existingCount > 0) return;

			const now = new Date();
			const nowIso = now.toISOString();
			const day = 86_400_000;

			// Derive 3 salted PBKDF2-HMAC-SHA256 password hashes OUTSIDE IDBTransaction
			const [adminPw, learner1Pw, learner2Pw] = await Promise.all([
				hashPasswordPbkdf2(DEMO_ADMIN_PASSWORD),
				hashPasswordPbkdf2(DEMO_LEARNER_PASSWORD),
				hashPasswordPbkdf2(DEMO_LEARNER_PASSWORD)
			]);

			const adminId = 'usr_demo_admin';
			const learner1Id = 'usr_demo_minh_anh';
			const learner2Id = 'usr_demo_hoang_nam';

			const adminCreatedIso = new Date(now.getTime() - 14 * day).toISOString();
			const l1CreatedIso = new Date(now.getTime() - 5 * day).toISOString();
			const l2CreatedIso = new Date(now.getTime() - 3 * day).toISOString();

			const accounts: LocalVaultAccount[] = [
				{
					id: adminId,
					email: DEMO_ADMIN_EMAIL,
					emailNormalized: DEMO_ADMIN_EMAIL,
					displayName: 'Quản trị viên Duro (Demo)',
					role: 'admin',
					status: 'active',
					targetJlptLevel: 'N2',
					...adminPw,
					authProviders: ['password', 'demo'],
					emailVerified: true,
					isDemoAccountNum: 1,
					activeStatusNum: 1,
					lastLoginAt: nowIso,
					lastActiveAt: nowIso,
					lastSyncAt: nowIso,
					syncSeq: 1,
					createdAt: adminCreatedIso,
					updatedAt: nowIso
				},
				{
					id: learner1Id,
					email: DEMO_LEARNER_EMAIL,
					emailNormalized: DEMO_LEARNER_EMAIL,
					displayName: 'Nguyễn Minh Anh',
					role: 'user',
					status: 'active',
					targetJlptLevel: 'N3',
					...learner1Pw,
					authProviders: ['password', 'demo'],
					emailVerified: true,
					isDemoAccountNum: 1,
					activeStatusNum: 1,
					lastLoginAt: new Date(now.getTime() - 6 * 3_600_000).toISOString(),
					lastActiveAt: new Date(now.getTime() - 2 * 3_600_000).toISOString(),
					lastSyncAt: new Date(now.getTime() - 2 * 3_600_000).toISOString(),
					syncSeq: 3,
					createdAt: l1CreatedIso,
					updatedAt: nowIso
				},
				{
					id: learner2Id,
					email: DEMO_LEARNER_2_EMAIL,
					emailNormalized: DEMO_LEARNER_2_EMAIL,
					displayName: 'Trần Hoàng Nam',
					role: 'user',
					status: 'active',
					targetJlptLevel: 'N4',
					...learner2Pw,
					authProviders: ['password', 'demo'],
					emailVerified: true,
					isDemoAccountNum: 1,
					activeStatusNum: 1,
					lastLoginAt: new Date(now.getTime() - 18 * 3_600_000).toISOString(),
					lastActiveAt: new Date(now.getTime() - 12 * 3_600_000).toISOString(),
					lastSyncAt: new Date(now.getTime() - 12 * 3_600_000).toISOString(),
					syncSeq: 2,
					createdAt: l2CreatedIso,
					updatedAt: nowIso
				}
			];

			const adminDataset = buildSeededLearnerDataset({
				userId: adminId,
				displayName: 'Quản trị viên Duro (Demo)',
				jlptLevel: 'N2',
				variant: 'admin_n2',
				now
			});
			const l1Dataset = buildSeededLearnerDataset({
				userId: learner1Id,
				displayName: 'Nguyễn Minh Anh',
				jlptLevel: 'N3',
				variant: 'minh_anh_n3',
				now
			});
			const l2Dataset = buildSeededLearnerDataset({
				userId: learner2Id,
				displayName: 'Trần Hoàng Nam',
				jlptLevel: 'N4',
				variant: 'hoang_nam_n4',
				now
			});

			const snapshots: LocalAccountSnapshotRecord[] = [
				{
					accountId: adminId,
					backendMode: 'local_vault',
					dirtySyncNum: 0,
					serverSeq: 1,
					dataset: adminDataset,
					summary: computeUserStudySummary(adminDataset, now),
					savedAt: nowIso,
					updatedAt: nowIso
				},
				{
					accountId: learner1Id,
					backendMode: 'local_vault',
					dirtySyncNum: 0,
					serverSeq: 3,
					dataset: l1Dataset,
					summary: computeUserStudySummary(l1Dataset, now),
					savedAt: nowIso,
					updatedAt: nowIso
				},
				{
					accountId: learner2Id,
					backendMode: 'local_vault',
					dirtySyncNum: 0,
					serverSeq: 2,
					dataset: l2Dataset,
					summary: computeUserStudySummary(l2Dataset, now),
					savedAt: nowIso,
					updatedAt: nowIso
				}
			];

			const bootstrapAudit: LocalAdminAuditLogRecord = {
				id: 'aud_bootstrap_local_vault',
				actorUserId: null,
				actorUserIdKey: '',
				actorName: 'Hệ thống Duro',
				actorEmail: 'system@duro.local',
				action: 'system.bootstrap_admin',
				targetUserId: adminId,
				targetUserIdKey: adminId,
				targetName: 'Quản trị viên Duro (Demo)',
				targetEmail: DEMO_ADMIN_EMAIL,
				summaryVi:
					'Khởi tạo tài khoản Quản trị viên Demo mặc định (PBKDF2-HMAC-SHA256) trên Local Browser Auth Vault.',
				reasonVi: 'Tự động kích hoạt chế độ Static SPA / Local-First',
				metadataJson: JSON.stringify({ seededLearners: 2, pbkdf2Iterations: LOCAL_VAULT_PBKDF2_ITERATIONS }),
				createdAt: adminCreatedIso
			};

			await duroDb.transaction(
				'rw',
				[duroDb.localAccounts, duroDb.localAccountSnapshots, duroDb.localAuditLogs],
				async () => {
					if ((await duroDb.localAccounts.count()) > 0) return;
					await duroDb.localAccounts.bulkPut(accounts);
					await duroDb.localAccountSnapshots.bulkPut(snapshots);
					await duroDb.localAuditLogs.put(bootstrapAudit);
				}
			);
		})()
	).finally(() => {
		vaultSeedInFlight = null;
	});

	return vaultSeedInFlight;
}

export async function localVaultRegister(
	input: AuthRegisterRequest
): Promise<AuthSessionResponse> {
	await ensureLocalVaultSeeded();

	const emailNorm = normalizeVaultEmail(input.email ?? '');
	const displayName = (input.displayName ?? '').trim();
	const password = input.password ?? '';
	const jlptLevel = normalizeJlptLevel(input.targetJlptLevel, 'N3');

	if (!EMAIL_RE.test(emailNorm) || displayName.length < 2 || password.length < 8) {
		throw makeVaultProblemError(
			400,
			'AUTH_INVALID_INPUT',
			'Dữ liệu đăng ký không hợp lệ',
			'Vui lòng nhập họ tên (tối thiểu 2 ký tự), email hợp lệ và mật khẩu từ 8 ký tự trở lên.'
		);
	}

	const precheck = await duroDb.localAccounts
		.where('emailNormalized')
		.equals(emailNorm)
		.first();
	if (precheck) {
		throw makeVaultProblemError(
			409,
			'AUTH_EMAIL_EXISTS',
			'Email đã được sử dụng',
			'Địa chỉ email này đã được đăng ký. Vui lòng đăng nhập hoặc dùng email khác.'
		);
	}

	// Execute Web Crypto PBKDF2 + SHA-256 token hashing OUTSIDE IDBTransaction
	const [pwHash, tokenPair] = await Promise.all([
		hashPasswordPbkdf2(password),
		createOpaqueSessionTokenPair()
	]);

	const now = new Date();
	const nowIso = now.toISOString();
	const expiresIso = new Date(now.getTime() + LOCAL_VAULT_SESSION_TTL_MS).toISOString();
	const accountId = makeVaultId('usr');

	const account: LocalVaultAccount = {
		id: accountId,
		email: emailNorm,
		emailNormalized: emailNorm,
		displayName,
		role: 'user',
		status: 'active',
		targetJlptLevel: jlptLevel,
		...pwHash,
		authProviders: ['password'],
		emailVerified: true,
		isDemoAccountNum: 0,
		activeStatusNum: 1,
		lastLoginAt: nowIso,
		lastActiveAt: nowIso,
		lastSyncAt: nowIso,
		syncSeq: 0,
		createdAt: nowIso,
		updatedAt: nowIso
	};

	const session: LocalVaultSessionRecord = {
		id: tokenPair.tokenSha256,
		accountId,
		revokedNum: 0,
		revokedAt: null,
		expiresAt: expiresIso,
		lastSeenAt: nowIso,
		createdAt: nowIso
	};

	await duroDb.transaction(
		'rw',
		[duroDb.localAccounts, duroDb.localVaultSessions],
		async () => {
			const raceCheck = await duroDb.localAccounts
				.where('emailNormalized')
				.equals(emailNorm)
				.first();
			if (raceCheck) {
				throw makeVaultProblemError(
					409,
					'AUTH_EMAIL_EXISTS',
					'Email đã được sử dụng',
					'Địa chỉ email này đã được đăng ký. Vui lòng đăng nhập hoặc dùng email khác.'
				);
			}
			await duroDb.localAccounts.add(account);
			await duroDb.localVaultSessions.put(session);
		}
	);

	return {
		user: toAuthUserFromVaultAccount(account),
		sessionToken: tokenPair.rawToken,
		expiresAt: expiresIso
	};
}

export async function localVaultLogin(input: AuthLoginRequest): Promise<AuthSessionResponse> {
	await ensureLocalVaultSeeded();

	const emailNorm = normalizeVaultEmail(input.email ?? '');
	const password = input.password ?? '';

	if (!emailNorm || !password) {
		throw makeVaultProblemError(
			400,
			'AUTH_INVALID_INPUT',
			'Thiếu thông tin đăng nhập',
			'Vui lòng nhập đầy đủ địa chỉ email và mật khẩu.'
		);
	}

	const account = await duroDb.localAccounts
		.where('emailNormalized')
		.equals(emailNorm)
		.first();

	if (!account) {
		// Timing-enumeration defense: still run full 120k PBKDF2 derivation
		const dummy = await getDummyPbkdf2Record();
		await verifyPasswordPbkdf2(password, dummy);
		throw makeVaultProblemError(
			401,
			'AUTH_INVALID_CREDENTIALS',
			'Sai email hoặc mật khẩu',
			'Email hoặc mật khẩu không chính xác. Vui lòng kiểm tra lại.'
		);
	}

	const isValid = await verifyPasswordPbkdf2(password, account);
	if (!isValid) {
		throw makeVaultProblemError(
			401,
			'AUTH_INVALID_CREDENTIALS',
			'Sai email hoặc mật khẩu',
			'Email hoặc mật khẩu không chính xác. Vui lòng kiểm tra lại.'
		);
	}

	if (account.status === 'suspended') {
		throw makeVaultProblemError(
			403,
			'AUTH_ACCOUNT_SUSPENDED',
			'Tài khoản đang bị tạm khóa',
			account.suspendedReason
				? `Tài khoản của bạn đang bị tạm khóa: ${account.suspendedReason}`
				: 'Tài khoản của bạn đã bị quản trị viên tạm khóa.'
		);
	}

	const tokenPair = await createOpaqueSessionTokenPair();
	const now = new Date();
	const nowIso = now.toISOString();
	const expiresIso = new Date(now.getTime() + LOCAL_VAULT_SESSION_TTL_MS).toISOString();

	const session: LocalVaultSessionRecord = {
		id: tokenPair.tokenSha256,
		accountId: account.id,
		revokedNum: 0,
		revokedAt: null,
		expiresAt: expiresIso,
		lastSeenAt: nowIso,
		createdAt: nowIso
	};

	let updatedAccount: LocalVaultAccount = {
		...account,
		lastLoginAt: nowIso,
		lastActiveAt: nowIso,
		updatedAt: nowIso
	};

	await duroDb.transaction(
		'rw',
		[duroDb.localAccounts, duroDb.localVaultSessions],
		async () => {
			const fresh = await duroDb.localAccounts.get(account.id);
			if (!fresh || fresh.status === 'suspended') {
				throw makeVaultProblemError(
					403,
					'AUTH_ACCOUNT_SUSPENDED',
					'Tài khoản đang bị tạm khóa',
					'Tài khoản của bạn đã bị quản trị viên tạm khóa.'
				);
			}
			updatedAccount = {
				...fresh,
				lastLoginAt: nowIso,
				lastActiveAt: nowIso,
				updatedAt: nowIso
			};
			await duroDb.localAccounts.put(updatedAccount);
			await duroDb.localVaultSessions.put(session);
		}
	);

	return {
		user: toAuthUserFromVaultAccount(updatedAccount),
		sessionToken: tokenPair.rawToken,
		expiresAt: expiresIso
	};
}

export async function localVaultResolveSession(
	rawToken: string | null | undefined
): Promise<{ user: AuthUser; expiresAt: string } | null> {
	if (!hasIndexedDb() || !rawToken) return null;
	await ensureLocalVaultSeeded();

	const tokenHash = await sha256Hex(rawToken);
	const session = await duroDb.localVaultSessions.get(tokenHash);
	if (!session || session.revokedNum === 1 || session.revokedAt) {
		return null;
	}
	if (Date.parse(session.expiresAt) <= Date.now()) {
		return null;
	}

	const account = await duroDb.localAccounts.get(session.accountId);
	if (!account || account.status !== 'active') {
		return null;
	}

	const nowIso = new Date().toISOString();
	await duroDb.transaction(
		'rw',
		[duroDb.localVaultSessions, duroDb.localAccounts],
		async () => {
			await duroDb.localVaultSessions.update(tokenHash, { lastSeenAt: nowIso });
			await duroDb.localAccounts.update(account.id, { lastActiveAt: nowIso });
		}
	);

	return {
		user: toAuthUserFromVaultAccount({ ...account, lastActiveAt: nowIso }),
		expiresAt: session.expiresAt
	};
}

export async function localVaultLogout(rawToken: string | null | undefined): Promise<void> {
	if (!hasIndexedDb() || !rawToken) return;
	const tokenHash = await sha256Hex(rawToken);
	const nowIso = new Date().toISOString();
	await duroDb.localVaultSessions.update(tokenHash, {
		revokedNum: 1,
		revokedAt: nowIso
	});
}

export async function localVaultUpdateProfile(
	accountId: string,
	patch: AuthUpdateProfileRequest
): Promise<AuthUser> {
	const nowIso = new Date().toISOString();
	return duroDb.transaction('rw', [duroDb.localAccounts], async () => {
		const existing = await duroDb.localAccounts.get(accountId);
		if (!existing) {
			throw makeVaultProblemError(
				404,
				'ADMIN_USER_NOT_FOUND',
				'Không tìm thấy người dùng',
				'Tài khoản người dùng không tồn tại hoặc đã bị xóa.'
			);
		}
		const nextDisplayName =
			patch.displayName !== undefined ? patch.displayName.trim() : existing.displayName;
		if (nextDisplayName.length < 2) {
			throw makeVaultProblemError(
				400,
				'AUTH_INVALID_INPUT',
				'Tên hiển thị không hợp lệ',
				'Tên hiển thị cần có tối thiểu 2 ký tự.'
			);
		}
		const nextJlpt =
			patch.targetJlptLevel !== undefined
				? normalizeJlptLevel(patch.targetJlptLevel, existing.targetJlptLevel)
				: existing.targetJlptLevel;

		const updated: LocalVaultAccount = {
			...existing,
			displayName: nextDisplayName,
			targetJlptLevel: nextJlpt,
			avatarUrl: patch.avatarUrl !== undefined ? patch.avatarUrl : existing.avatarUrl,
			lastActiveAt: nowIso,
			updatedAt: nowIso
		};
		await duroDb.localAccounts.put(updated);
		return toAuthUserFromVaultAccount(updated);
	});
}

export async function localVaultChangePassword(
	accountId: string,
	input: AuthChangePasswordRequest
): Promise<AuthSessionResponse> {
	const account = await duroDb.localAccounts.get(accountId);
	if (!account) {
		throw makeVaultProblemError(
			401,
			'AUTH_REQUIRED',
			'Yêu cầu đăng nhập',
			'Vui lòng đăng nhập lại để đổi mật khẩu.'
		);
	}

	if (!input.newPassword || input.newPassword.length < 8) {
		throw makeVaultProblemError(
			400,
			'AUTH_INVALID_INPUT',
			'Mật khẩu mới chưa đủ mạnh',
			'Mật khẩu mới cần có tối thiểu 8 ký tự.'
		);
	}

	const validCurrent = await verifyPasswordPbkdf2(input.currentPassword ?? '', account);
	if (!validCurrent) {
		throw makeVaultProblemError(
			401,
			'AUTH_INVALID_CREDENTIALS',
			'Mật khẩu hiện tại không đúng',
			'Mật khẩu hiện tại không chính xác. Vui lòng kiểm tra lại.'
		);
	}

	const [newPw, rotatedToken] = await Promise.all([
		hashPasswordPbkdf2(input.newPassword),
		createOpaqueSessionTokenPair()
	]);

	const now = new Date();
	const nowIso = now.toISOString();
	const expiresIso = new Date(now.getTime() + LOCAL_VAULT_SESSION_TTL_MS).toISOString();

	let updatedAccount: LocalVaultAccount = account;
	await duroDb.transaction(
		'rw',
		[duroDb.localAccounts, duroDb.localVaultSessions],
		async () => {
			const fresh = await duroDb.localAccounts.get(accountId);
			if (!fresh) {
				throw makeVaultProblemError(
					404,
					'ADMIN_USER_NOT_FOUND',
					'Không tìm thấy người dùng',
					'Tài khoản người dùng không tồn tại.'
				);
			}
			updatedAccount = {
				...fresh,
				...newPw,
				updatedAt: nowIso,
				lastActiveAt: nowIso
			};
			await duroDb.localAccounts.put(updatedAccount);

			// Revoke all previous sessions for this user and issue the rotated session
			const oldSessions = await duroDb.localVaultSessions
				.where('accountId')
				.equals(accountId)
				.toArray();
			for (const s of oldSessions) {
				if (s.revokedNum === 0) {
					await duroDb.localVaultSessions.update(s.id, {
						revokedNum: 1,
						revokedAt: nowIso
					});
				}
			}

			await duroDb.localVaultSessions.put({
				id: rotatedToken.tokenSha256,
				accountId,
				revokedNum: 0,
				revokedAt: null,
				expiresAt: expiresIso,
				lastSeenAt: nowIso,
				createdAt: nowIso
			});
		}
	);

	return {
		user: toAuthUserFromVaultAccount(updatedAccount),
		sessionToken: rotatedToken.rawToken,
		expiresAt: expiresIso
	};
}

export async function localVaultSaveAccountSnapshot(
	accountId: string,
	dataset: StudyDatasetSnapshot,
	backendMode: AuthRuntimeMode,
	options: {
		dirtySync?: boolean;
		serverSeq?: number;
		now?: Date;
	} = {}
): Promise<LocalAccountSnapshotRecord> {
	const now = options.now ?? new Date();
	const nowIso = now.toISOString();
	const plainDataset = toPlainCloneable(dataset);
	const summary = computeUserStudySummary(plainDataset, now);

	const existing = hasIndexedDb()
		? await duroDb.localAccountSnapshots.get(accountId)
		: undefined;
	const resolvedSeq =
		options.serverSeq !== undefined
			? options.serverSeq
			: backendMode === 'local_vault'
				? (existing?.serverSeq ?? 0) + 1
				: (existing?.serverSeq ?? 0);

	const record: LocalAccountSnapshotRecord = {
		accountId,
		backendMode,
		dirtySyncNum: options.dirtySync ? 1 : 0,
		serverSeq: resolvedSeq,
		dataset: plainDataset,
		summary,
		savedAt: nowIso,
		updatedAt: nowIso
	};

	if (hasIndexedDb()) {
		await duroDb.transaction(
			'rw',
			[duroDb.localAccountSnapshots, duroDb.localAccounts],
			async () => {
				await duroDb.localAccountSnapshots.put(record);
				if (backendMode === 'local_vault') {
					const acc = await duroDb.localAccounts.get(accountId);
					if (acc) {
						await duroDb.localAccounts.update(accountId, {
							lastSyncAt: nowIso,
							lastActiveAt: nowIso,
							syncSeq: resolvedSeq,
							updatedAt: nowIso
						});
					}
				}
			}
		);
	}

	return record;
}

export async function localVaultGetAccountSnapshot(
	accountId: string
): Promise<LocalAccountSnapshotRecord | undefined> {
	if (!hasIndexedDb()) return undefined;
	return duroDb.localAccountSnapshots.get(accountId);
}

/**
 * Helper used by `adminClient` in `local_vault` mode to create a brand-new user or admin account
 * with PBKDF2-HMAC-SHA256 hashing outside IndexedDB transactions.
 */
export async function createVaultAccountRecord(params: {
	email: string;
	displayName: string;
	password: string;
	role: UserRole;
	targetJlptLevel?: string;
}): Promise<{ account: LocalVaultAccount; snapshot: LocalAccountSnapshotRecord }> {
	const emailNorm = normalizeVaultEmail(params.email ?? '');
	const displayName = (params.displayName ?? '').trim();
	const password = params.password ?? '';
	const role: UserRole = params.role === 'admin' ? 'admin' : 'user';
	const jlptLevel = normalizeJlptLevel(params.targetJlptLevel, 'N3');

	if (!EMAIL_RE.test(emailNorm) || displayName.length < 2 || password.length < 8) {
		throw makeVaultProblemError(
			400,
			'AUTH_INVALID_INPUT',
			'Thông tin người dùng không hợp lệ',
			'Vui lòng nhập họ tên (tối thiểu 2 ký tự), email hợp lệ và mật khẩu từ 8 ký tự trở lên.'
		);
	}

	const pwHash = await hashPasswordPbkdf2(password);
	const now = new Date();
	const nowIso = now.toISOString();
	const accountId = makeVaultId('usr');

	const account: LocalVaultAccount = {
		id: accountId,
		email: emailNorm,
		emailNormalized: emailNorm,
		displayName,
		role,
		status: 'active',
		targetJlptLevel: jlptLevel,
		...pwHash,
		authProviders: ['password'],
		emailVerified: true,
		isDemoAccountNum: 0,
		activeStatusNum: 1,
		lastLoginAt: null,
		lastActiveAt: null,
		lastSyncAt: nowIso,
		syncSeq: 0,
		createdAt: nowIso,
		updatedAt: nowIso
	};

	const emptyDataset = createEmptyStudyDatasetSnapshot();
	emptyDataset.uiPrefs = {
		...createDefaultUserSettings(nowIso),
		id: 'default',
		userId: accountId,
		displayName,
		targetJlptLevel: jlptLevel,
		streakDays: 0,
		lastStudyDateLocal: null
	};

	const snapshot: LocalAccountSnapshotRecord = {
		accountId,
		backendMode: 'local_vault',
		dirtySyncNum: 0,
		serverSeq: 0,
		dataset: emptyDataset,
		summary: computeUserStudySummary(emptyDataset, now),
		savedAt: nowIso,
		updatedAt: nowIso
	};

	return { account, snapshot };
}
