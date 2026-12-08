import Dexie, { type DBCore, type DBCoreMutateRequest, type EntityTable } from 'dexie';
import {
	applyTelemetryGradeGuard,
	computeBacklogRescueScore,
	computeRetrievability,
	createInitialFsrsFields,
	deriveFsrsRatingFromCopybook,
	scheduleNextCardState
} from './fsrs-scheduler';
import {
	DEFAULT_FSRS_V5_WEIGHTS,
	LEECH_THRESHOLD,
	MAX_ACTIVE_GHOSTS,
	type AiConversationMessageRecord,
	type AiConversationThread,
	type DailyStudySession,
	type ErrorBankEntry,
	type ErrorCategory,
	type FolderColorTag,
	type FsrsCardStateNum,
	type FsrsGradeNum,
	type GhostFailedContext,
	type GhostReviewItem,
	type GhostSourceTrigger,
	type ItemPersonalNote,
	type JlptExamAttempt,
	type KanjiCopybookSession,
	type KnowledgeItemType,
	type LocalAccountSnapshotRecord,
	type LocalAdminAuditLogRecord,
	type LocalVaultAccount,
	type LocalVaultSessionRecord,
	type ReadingArticleProgress,
	type RecallModality,
	type SearchHistoryItem,
	type SearchHistoryMeta,
	type SrsCard,
	type SrsReviewLog,
	type StudyDatasetSnapshot,
	type StudyFolder,
	type SyncedUIPrefsRecord,
	type SyncMetadata,
	type UserUnifiedSettings
} from './schema';

export * from './schema';

export const SYSTEM_DEFAULT_FOLDER_ID = 'folder-default-core';

const LOCAL_VAULT_TABLE_NAMES = new Set([
	'localAccounts',
	'localVaultSessions',
	'localAccountSnapshots',
	'localAuditLogs'
]);

type WorkspaceMutationListener = (tableName: string) => void;
const workspaceMutationListeners = new Set<WorkspaceMutationListener>();
let suppressWorkspaceMutationDepth = 0;

export function onStudyWorkspaceMutated(listener: WorkspaceMutationListener): () => void {
	workspaceMutationListeners.add(listener);
	return () => {
		workspaceMutationListeners.delete(listener);
	};
}

export function hasIndexedDb(): boolean {
	return typeof indexedDB !== 'undefined';
}

export function normalizeBookmarkedFlag(val: boolean | number | null | undefined): 0 | 1 {
	return val === true || val === 1 ? 1 : 0;
}

/**
 * Strips ES6 Proxy wrappers (including Svelte 5 $state proxies) cleanly before writing to IndexedDB
 * so Chromium never throws DataCloneError.
 */
export function toPlainCloneable<T>(value: T): T {
	if (value === null || value === undefined || typeof value !== 'object') {
		return value;
	}
	return JSON.parse(JSON.stringify(value)) as T;
}

function makeUuid(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return crypto.randomUUID();
	}
	return `duro-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatLocalDate(d: Date = new Date()): string {
	const yyyy = d.getFullYear();
	const mm = String(d.getMonth() + 1).padStart(2, '0');
	const dd = String(d.getDate()).padStart(2, '0');
	return `${yyyy}-${mm}-${dd}`;
}

function makeSyncMeta(id: string, nowIso: string): SyncMetadata {
	return {
		id,
		userId: null,
		createdAt: nowIso,
		updatedAt: nowIso,
		syncedAt: null,
		deletedAt: null,
		version: 1,
		activeNum: 1,
		syncPending: 1
	};
}

function normalizeRecordForW3cIndexes(
	tableName: string,
	raw: unknown
): unknown {
	if (!raw || typeof raw !== 'object') return raw;
	const rec = raw as Record<string, unknown>;

	switch (tableName) {
		case 'localAccounts': {
			const emailSource =
				typeof rec.email === 'string' && rec.email.trim().length > 0
					? rec.email
					: String(rec.emailNormalized ?? '');
			rec.emailNormalized = emailSource.trim().toLowerCase();
			rec.activeStatusNum = rec.status === 'suspended' ? 0 : 1;
			rec.isDemoAccountNum = rec.isDemoAccountNum === 1 ? 1 : 0;
			return rec;
		}
		case 'localVaultSessions': {
			rec.revokedNum = rec.revokedNum === 1 || Boolean(rec.revokedAt) ? 1 : 0;
			return rec;
		}
		case 'localAccountSnapshots': {
			rec.dirtySyncNum = rec.dirtySyncNum === 1 ? 1 : 0;
			return rec;
		}
		case 'localAuditLogs': {
			rec.actorUserIdKey = typeof rec.actorUserId === 'string' ? rec.actorUserId : '';
			rec.targetUserIdKey = typeof rec.targetUserId === 'string' ? rec.targetUserId : '';
			return rec;
		}
	}

	if (tableName !== 'searchHistory') {
		rec.syncPending = rec.syncedAt ? 0 : 1;
	}
	if (
		tableName !== 'searchHistory' &&
		tableName !== 'srsReviewLogs' &&
		tableName !== 'userSettings'
	) {
		rec.activeNum = rec.deletedAt ? 0 : 1;
	}

	switch (tableName) {
		case 'studyFolders': {
			const pid = typeof rec.parentFolderId === 'string' ? rec.parentFolderId : null;
			rec.parentFolderId = pid;
			rec.parentFolderKey = pid ?? '';
			break;
		}
		case 'srsCards': {
			rec.suspendedNum = rec.isSuspended ? 1 : 0;
			rec.leechNum = rec.isLeech ? 1 : 0;
			if (typeof rec.pendingFreezeOffsetMs !== 'number') {
				rec.pendingFreezeOffsetMs = 0;
			}
			if (typeof rec.leechResolvedCount !== 'number') {
				rec.leechResolvedCount = 0;
			}
			break;
		}
		case 'errorBank': {
			rec.leechNum = rec.isLeech ? 1 : 0;
			break;
		}
		case 'readingProgress': {
			rec.isBookmarked = rec.isBookmarked === true || rec.isBookmarked === 1 ? 1 : 0;
			if (typeof rec.progressPct === 'number' && rec.scrollPct === undefined) {
				rec.scrollPct = rec.progressPct;
			} else if (typeof rec.scrollPct === 'number' && rec.progressPct === undefined) {
				rec.progressPct = rec.scrollPct;
			} else if (typeof rec.scrollPercent === 'number' && rec.progressPct === undefined) {
				rec.progressPct = rec.scrollPercent;
			}
			break;
		}
		case 'jlptExamAttempts': {
			if (typeof rec.isPassed === 'boolean' && rec.passed === undefined) {
				rec.passed = rec.isPassed;
			} else if (typeof rec.passed === 'boolean' && rec.isPassed === undefined) {
				rec.isPassed = rec.passed;
			}
			if (rec.status === 'completed' && rec.submittedAt === undefined) {
				rec.submittedAt = typeof rec.updatedAt === 'string' ? rec.updatedAt : null;
			}
			break;
		}
	}
	return rec;
}

// =============================================================================
// DuroDatabase — Unified 17-Table Local-First IndexedDB (Dexie.js v4, Schema v3)
// =============================================================================

export class DuroDatabase extends Dexie {
	studyFolders!: EntityTable<StudyFolder, 'id'>; // 1. 2-tier personal notebooks
	itemNotes!: EntityTable<ItemPersonalNote, 'id'>; // 2. Personal notes (0-1000 chars)
	srsCards!: EntityTable<SrsCard, 'id'>; // 3. Primary FSRS v5 cards
	srsReviewLogs!: EntityTable<SrsReviewLog, 'id'>; // 4. Immutable append-only event log
	ghostReviews!: EntityTable<GhostReviewItem, 'id'>; // 5. Parallel error ghosts (max 15 active)
	errorBank!: EntityTable<ErrorBankEntry, 'id'>; // 6. Unified Error Bank & Leech Clinic
	dailySessions!: EntityTable<DailyStudySession, 'id'>; // 7. 15-min habit sessions & streak
	kanjiCopybookSessions!: EntityTable<KanjiCopybookSession, 'id'>; // 8. 3-stage Genkouyoushi copybook
	jlptExamAttempts!: EntityTable<JlptExamAttempt, 'id'>; // 9. CBT JLPT offline auto-save
	readingProgress!: EntityTable<ReadingArticleProgress, 'id'>; // 10. Graded reading progress
	aiConversations!: EntityTable<AiConversationThread, 'id'>; // 11. Duro AI Sensei threads
	searchHistory!: EntityTable<SearchHistoryItem, 'id'>; // 12. Recent dictionary queries
	userSettings!: EntityTable<UserUnifiedSettings, 'id'>; // 13. Personal FSRS & UI settings
	localAccounts!: EntityTable<LocalVaultAccount, 'id'>; // 14. Local Browser Auth Vault accounts
	localVaultSessions!: EntityTable<LocalVaultSessionRecord, 'id'>; // 15. SHA-256 hashed local sessions
	localAccountSnapshots!: EntityTable<LocalAccountSnapshotRecord, 'accountId'>; // 16. Isolated per-user snapshots
	localAuditLogs!: EntityTable<LocalAdminAuditLogRecord, 'id'>; // 17. Local Admin audit trail

	constructor(name = 'DuroUnifiedDB') {
		super(name);

		// Keep version(1) schema 100% intact for seamless IndexedDB upgrade history
		this.version(1).stores({
			studyFolders: 'id, parentFolderId, sortOrder, *tags, updatedAt, syncedAt, deletedAt',
			itemNotes: 'id, &[targetType+targetId], updatedAt, syncedAt, deletedAt',
			srsCards:
				'id, &[targetType+targetId], jlptLevel, state, dueAt, *folderIds, *tags, updatedAt, syncedAt',
			srsReviewLogs:
				'id, cardId, sessionId, reviewedAt, [cardId+reviewedAt], modality, rating, syncedAt',
			ghostReviews:
				'id, parentCardId, status, [status+dueAt], [targetType+targetId], dueAt, updatedAt, syncedAt',
			errorBank:
				'id, &[targetType+targetId], cardId, errorCategory, occurrenceCount, lastErrorAt, updatedAt, syncedAt',
			dailySessions: 'id, studyDateLocal, sessionMode, completedAt, updatedAt, syncedAt',
			kanjiCopybookSessions:
				'id, kanji, status, [kanji+status], linkedCardId, updatedAt, syncedAt',
			jlptExamAttempts: 'id, examId, status, [examId+status], jlptLevel, updatedAt, syncedAt',
			readingProgress: 'id, &articleSlug, status, isBookmarked, updatedAt, syncedAt',
			aiConversations: 'id, mode, contextKey, updatedAt, syncedAt',
			searchHistory: 'id, [tab+query], tab, searchedAt',
			userSettings: 'id, updatedAt, syncedAt'
		});

		// Version 2: W3C IndexedDB valid numeric/string index keys (0 | 1, '' for root) while keeping parentFolderId
		this.version(2)
			.stores({
				studyFolders:
					'id, parentFolderId, parentFolderKey, activeNum, sortOrder, *tags, updatedAt, syncPending',
				itemNotes: 'id, &[targetType+targetId], activeNum, updatedAt, syncPending',
				srsCards:
					'id, &[targetType+targetId], [suspendedNum+dueAt], suspendedNum, leechNum, activeNum, jlptLevel, state, dueAt, *folderIds, *tags, updatedAt, syncPending',
				srsReviewLogs:
					'id, cardId, sessionId, reviewedAt, [cardId+reviewedAt], modality, rating, syncPending',
				ghostReviews:
					'id, parentCardId, status, [status+dueAt], [targetType+targetId], dueAt, updatedAt, syncPending',
				errorBank:
					'id, &[targetType+targetId], leechNum, cardId, errorCategory, occurrenceCount, lastErrorAt, updatedAt, syncPending',
				dailySessions: 'id, studyDateLocal, sessionMode, completedAt, updatedAt, syncPending',
				kanjiCopybookSessions:
					'id, kanji, status, [kanji+status], linkedCardId, updatedAt, syncPending',
				jlptExamAttempts:
					'id, examId, status, [examId+status], jlptLevel, updatedAt, syncPending',
				readingProgress: 'id, &articleSlug, status, isBookmarked, updatedAt, syncPending',
				aiConversations: 'id, mode, contextKey, updatedAt, syncPending',
				searchHistory: 'id, [tab+query], tab, searchedAt',
				userSettings: 'id, updatedAt, syncPending'
			})
			.upgrade(async (tx) => {
				const allTableNames = [
					'studyFolders',
					'itemNotes',
					'srsCards',
					'srsReviewLogs',
					'ghostReviews',
					'errorBank',
					'dailySessions',
					'kanjiCopybookSessions',
					'jlptExamAttempts',
					'readingProgress',
					'aiConversations',
					'searchHistory',
					'userSettings'
				] as const;

				for (const tableName of allTableNames) {
					await tx
						.table(tableName)
						.toCollection()
						.modify((rec: Record<string, unknown>) => {
							if (tableName === 'searchHistory') {
								if (!rec.headword && typeof rec.query === 'string') {
									rec.headword = rec.query;
								}
								return;
							}
							if (tableName === 'userSettings') {
								rec.syncPending = rec.syncedAt ? 0 : 1;
								const vf = rec.vacationFreeze as Record<string, unknown> | undefined;
								if (vf && vf.graceStudyDateLocal === undefined) {
									vf.graceStudyDateLocal = null;
								}
								return;
							}
							normalizeRecordForW3cIndexes(tableName, rec);
						});
				}
			});

		// Version 3: Add 4 Local Auth Vault & Per-Account Isolated Snapshot tables (100% W3C string/0|1 keys)
		this.version(3).stores({
			studyFolders:
				'id, parentFolderId, parentFolderKey, activeNum, sortOrder, *tags, updatedAt, syncPending',
			itemNotes: 'id, &[targetType+targetId], activeNum, updatedAt, syncPending',
			srsCards:
				'id, &[targetType+targetId], [suspendedNum+dueAt], suspendedNum, leechNum, activeNum, jlptLevel, state, dueAt, *folderIds, *tags, updatedAt, syncPending',
			srsReviewLogs:
				'id, cardId, sessionId, reviewedAt, [cardId+reviewedAt], modality, rating, syncPending',
			ghostReviews:
				'id, parentCardId, status, [status+dueAt], [targetType+targetId], dueAt, updatedAt, syncPending',
			errorBank:
				'id, &[targetType+targetId], leechNum, cardId, errorCategory, occurrenceCount, lastErrorAt, updatedAt, syncPending',
			dailySessions: 'id, studyDateLocal, sessionMode, completedAt, updatedAt, syncPending',
			kanjiCopybookSessions:
				'id, kanji, status, [kanji+status], linkedCardId, updatedAt, syncPending',
			jlptExamAttempts:
				'id, examId, status, [examId+status], jlptLevel, updatedAt, syncPending',
			readingProgress: 'id, &articleSlug, status, isBookmarked, updatedAt, syncPending',
			aiConversations: 'id, mode, contextKey, updatedAt, syncPending',
			searchHistory: 'id, [tab+query], tab, searchedAt',
			userSettings: 'id, updatedAt, syncPending',
			localAccounts:
				'id, &emailNormalized, role, status, [role+status], targetJlptLevel, activeStatusNum, isDemoAccountNum, createdAt, updatedAt',
			localVaultSessions: 'id, accountId, [accountId+revokedNum], revokedNum, expiresAt',
			localAccountSnapshots: 'accountId, backendMode, dirtySyncNum, savedAt, updatedAt',
			localAuditLogs: 'id, actorUserIdKey, targetUserIdKey, action, createdAt'
		});

		// Ensure all runtime writes (add/put/bulkPut/update/modify) preserve valid W3C IndexedDB numeric keys
		this.use({
			stack: 'dbcore',
			name: 'DuroW3cIndexKeyNormalizer',
			create(downlevelDatabase: DBCore): DBCore {
				return {
					...downlevelDatabase,
					table(tableName: string) {
						const downlevelTable = downlevelDatabase.table(tableName);
						return {
							...downlevelTable,
							mutate(req: DBCoreMutateRequest) {
								if (req.type === 'add' || req.type === 'put') {
									for (let i = 0; i < req.values.length; i++) {
										normalizeRecordForW3cIndexes(tableName, req.values[i]);
									}
								}
								const res = downlevelTable.mutate(req);
								if (
									suppressWorkspaceMutationDepth === 0 &&
									workspaceMutationListeners.size > 0 &&
									!LOCAL_VAULT_TABLE_NAMES.has(tableName)
								) {
									void res.then(() => {
										if (suppressWorkspaceMutationDepth > 0) return;
										for (const listener of workspaceMutationListeners) {
											try {
												listener(tableName);
											} catch {
												// Ignore listener errors
											}
										}
									});
								}
								return res;
							}
						};
					}
				};
			}
		});
	}
}

export const duroDb = new DuroDatabase();
export const db = duroDb;

// =============================================================================
// Default User Settings & Initial N5–N3 Demo Study Seeder
// =============================================================================

export function createDefaultUserSettings(nowIso = new Date().toISOString()): UserUnifiedSettings {
	return {
		id: 'default',
		displayName: 'Học viên Duro',
		targetJlptLevel: 'N3',
		dailyHabitMinutes: 15,
		dailyCardTarget: 24,
		desiredRetention: 0.9,
		fsrsWeights: [...DEFAULT_FSRS_V5_WEIGHTS],
		maxNewItemsPerDay: 5,
		ghostMode: 'standard',
		maxActiveGhosts: MAX_ACTIVE_GHOSTS,
		streakDays: 6,
		lastStudyDateLocal: formatLocalDate(new Date(Date.now() - 86_400_000)),
		vacationFreeze: {
			isActive: false,
			startedAt: null,
			plannedEndAt: null,
			plannedDays: 3,
			accumulatedFreezeDays: 0,
			freezeOffsetMs: 0,
			graceStudyDateLocal: null
		},
		backlogRescueMode: 'off',
		silentCommuteMode: false,
		typingFallbackForKanji: false,
		createdAt: nowIso,
		updatedAt: nowIso,
		syncedAt: null,
		deletedAt: null,
		version: 1,
		activeNum: 1,
		syncPending: 1
	};
}

let seedInFlight: Promise<void> | null = null;

/**
 * Seeds a realistic, rich N5–N3 local study dataset on first visit (~13 SRS cards across all
 * mastery states, 2-level notebooks, 2 active Ghost cards, 2 Leech Clinic profiles, and 7-day
 * habit bars) so the Figma Learning Dashboard & FSRS Study Center are immediately alive.
 * Respects `userSettings.get('default')` so users who clear their demo cards never get re-seeded.
 */
export async function ensureInitialDemoStudyData(): Promise<void> {
	if (!hasIndexedDb()) return;
	if (seedInFlight) return seedInFlight;

	seedInFlight = Dexie.ignoreTransaction(() =>
		(async () => {
			const [existingSettings, existingCards, existingFolders] = await Promise.all([
				duroDb.userSettings.get('default'),
				duroDb.srsCards.count(),
				duroDb.studyFolders.count()
			]);
		if (existingSettings?.id === 'default') {
			return;
		}
		if (existingCards > 0 || existingFolders > 0) {
			await duroDb.userSettings.put(createDefaultUserSettings());
			return;
		}

		const now = new Date();
		const nowMs = now.getTime();
		const nowIso = now.toISOString();
		const hr = 3_600_000;
		const day = 86_400_000;

		const folders: StudyFolder[] = [
			{
				...makeSyncMeta(SYSTEM_DEFAULT_FOLDER_ID, nowIso),
				name: 'Sổ tay Cốt lõi N5–N3',
				description: 'Từ vựng, Kanji và Ngữ pháp trọng tâm đang ôn luyện mỗi ngày',
				parentFolderId: null,
				parentFolderKey: '',
				icon: 'BookMarked',
				colorTag: 'honey',
				tags: ['JLPT', 'Cốt lõi'],
				isSystemDefault: true,
				sortOrder: 1
			},
			{
				...makeSyncMeta('folder-phonetic-sei', nowIso),
				name: 'Họ Thanh phù 青 (THANH → セイ)',
				description: 'Nhóm chữ Hình thanh chung âm On セイ để học 1 nhớ 6',
				parentFolderId: SYSTEM_DEFAULT_FOLDER_ID,
				parentFolderKey: SYSTEM_DEFAULT_FOLDER_ID,
				icon: 'Network',
				colorTag: 'amber',
				tags: ['Thanh phù', 'Hán Việt', 'N4-N2'],
				isSystemDefault: false,
				sortOrder: 2
			},
			{
				...makeSyncMeta('folder-grammar-contrast', nowIso),
				name: 'Ngữ pháp Đối chiếu Dễ nhầm',
				description: 'Các cặp mẫu câu dễ chọn nhầm trong bài thi JLPT N4–N3',
				parentFolderId: SYSTEM_DEFAULT_FOLDER_ID,
				parentFolderKey: SYSTEM_DEFAULT_FOLDER_ID,
				icon: 'Scale',
				colorTag: 'stone',
				tags: ['Ngữ pháp', 'Đối chiếu'],
				isSystemDefault: false,
				sortOrder: 3
			},
			{
				...makeSyncMeta('folder-reading-news', nowIso),
				name: 'Từ vựng Đọc báo Duro News',
				description: 'Từ mới trích ra khi đọc tin tức phân cấp tiếng Nhật',
				parentFolderId: null,
				parentFolderKey: '',
				icon: 'Newspaper',
				colorTag: 'emerald',
				tags: ['Đọc báo', 'Đời sống'],
				isSystemDefault: false,
				sortOrder: 4
			},
			{
				...makeSyncMeta('folder-it-workplace', nowIso),
				name: 'Giao tiếp Công sở & IT Nhật Bản',
				description: 'Từ vựng Hou-Ren-Sou, thanh toán và báo cáo dự án',
				parentFolderId: null,
				parentFolderKey: '',
				icon: 'Briefcase',
				colorTag: 'sky',
				tags: ['Công sở', 'Kaiwa'],
				isSystemDefault: false,
				sortOrder: 5
			}
		];

		const makeDemoCard = (
			partial: Partial<SrsCard> &
				Pick<
					SrsCard,
					'id' | 'targetType' | 'targetId' | 'headword' | 'reading' | 'meaningVi'
				>
		): SrsCard => {
			const isLeech = partial.isLeech ?? false;
			return {
				...makeSyncMeta(partial.id, nowIso),
				targetType: partial.targetType,
				targetId: partial.targetId,
				headword: partial.headword,
				reading: partial.reading,
				meaningVi: partial.meaningVi,
				sinoVi: partial.sinoVi,
				jlptLevel: partial.jlptLevel ?? 'N4',
				exampleRuby: partial.exampleRuby,
				exampleVi: partial.exampleVi,
				examplesPool: partial.examplesPool,
				phoneticClusterId: partial.phoneticClusterId,
				grammarAxis: partial.grammarAxis,
				folderIds: partial.folderIds ?? [SYSTEM_DEFAULT_FOLDER_ID],
				tags: partial.tags ?? [],
				dueAt: partial.dueAt ?? nowIso,
				stability: partial.stability ?? 0,
				difficulty: partial.difficulty ?? 5.2,
				elapsedDays: partial.elapsedDays ?? 0,
				scheduledDays: partial.scheduledDays ?? 0,
				learningSteps: partial.learningSteps ?? 0,
				reps: partial.reps ?? 0,
				lapses: partial.lapses ?? 0,
				state: partial.state ?? 0,
				lastReviewAt: partial.lastReviewAt ?? null,
				pendingFreezeOffsetMs: 0,
				lastModality: partial.lastModality ?? null,
				lastExampleSentenceIndex: 0,
				kanjiWriteMasteryScore: partial.kanjiWriteMasteryScore ?? 65,
				aiUsageVerifiedCount: partial.aiUsageVerifiedCount ?? 0,
				totalWrongCount: partial.totalWrongCount ?? 0,
				isLeech,
				leechNum: isLeech ? 1 : 0,
				leechFlaggedAt: partial.leechFlaggedAt ?? null,
				leechResolvedCount: partial.leechResolvedCount ?? 0,
				confusedWithIds: partial.confusedWithIds ?? [],
				confusableHint: partial.confusableHint,
				personalMnemonicVi: partial.personalMnemonicVi ?? null,
				isSuspended: false,
				suspendedNum: 0
			};
		};

		const demoCards: SrsCard[] = [
			makeDemoCard({
				id: 'card-demo-benkyou',
				targetType: 'vocab',
				targetId: 'vocab_benkyou',
				headword: '勉強',
				reading: 'べんきょう',
				sinoVi: 'MIỄN CƯỜNG',
				jlptLevel: 'N5',
				meaningVi: 'Học tập, nghiên cứu',
				exampleRuby: '[毎日]{まいにち}15[分]{ふん}[日本語]{にほんご}を[勉強]{べんきょう}します。',
				exampleVi: 'Mỗi ngày tôi học tiếng Nhật 15 phút.',
				examplesPool: [
					{
						jpRuby: '[毎日]{まいにち}15[分]{ふん}[日本語]{にほんご}を[勉強]{べんきょう}します。',
						viText: 'Mỗi ngày tôi học tiếng Nhật 15 phút.',
						nuanceHintVi: 'Danh động từ nhóm III (+ します)'
					},
					{
						jpRuby: '[図書館]{としょかん}で[静]{しず}かに[勉強]{べんきょう}しています。',
						viText: 'Tôi đang yên lặng học bài trong thư viện.',
						nuanceHintVi: 'Điền từ chỉ việc học tập'
					}
				],
				folderIds: [SYSTEM_DEFAULT_FOLDER_ID],
				tags: ['N5', 'Động từ する'],
				state: 2,
				reps: 5,
				stability: 6.5,
				difficulty: 4.4,
				elapsedDays: 7,
				scheduledDays: 6,
				lastReviewAt: new Date(nowMs - 7 * day).toISOString(),
				dueAt: new Date(nowMs - 8 * hr).toISOString(),
				kanjiWriteMasteryScore: 72
			}),
			makeDemoCard({
				id: 'card-demo-seiten',
				targetType: 'vocab',
				targetId: 'vocab_seiten',
				headword: '晴天',
				reading: 'せいてん',
				sinoVi: 'TÌNH THIÊN',
				jlptLevel: 'N4',
				meaningVi: 'Trời quang mây tạnh, nắng đẹp',
				exampleRuby: '[明日]{あした}は[全国的]{ぜんこくてき}に[晴天]{せいてん}になるでしょう。',
				exampleVi: 'Ngày mai trên toàn quốc có lẽ trời sẽ nắng đẹp.',
				phoneticClusterId: 'phon_sei_ao_青',
				folderIds: [SYSTEM_DEFAULT_FOLDER_ID, 'folder-phonetic-sei', 'folder-reading-news'],
				tags: ['Thanh phù 青', 'Thời tiết'],
				state: 2,
				reps: 4,
				stability: 4.8,
				difficulty: 5.1,
				elapsedDays: 5,
				scheduledDays: 5,
				lastReviewAt: new Date(nowMs - 5 * day).toISOString(),
				dueAt: new Date(nowMs - 3 * hr).toISOString(),
				kanjiWriteMasteryScore: 68
			}),
			makeDemoCard({
				id: 'card-demo-okagede',
				targetType: 'grammar',
				targetId: 'gram_okagede',
				headword: '〜おかげで',
				reading: 'おかげで',
				jlptLevel: 'N3',
				meaningVi: 'Nhờ có / Nhờ ơn... (dẫn tới kết quả tích cực, biết ơn)',
				exampleRuby: '[先生]{せんせい}のおかげで、[試験]{しけん}に[合格]{ごうかく}しました。',
				exampleVi: 'Nhờ ơn thầy cô mà em đã thi đỗ kỳ thi.',
				grammarAxis: 'cause_reason',
				folderIds: [SYSTEM_DEFAULT_FOLDER_ID, 'folder-grammar-contrast'],
				tags: ['Nguyên nhân', 'JLPT N3'],
				state: 2,
				reps: 4,
				lapses: 1,
				totalWrongCount: 2,
				stability: 5.2,
				difficulty: 6.3,
				elapsedDays: 6,
				scheduledDays: 5,
				lastReviewAt: new Date(nowMs - 6 * day).toISOString(),
				dueAt: new Date(nowMs - 2 * hr).toISOString(),
				confusableHint: {
					targetId: 'gram_seide',
					headword: '〜せいで',
					reading: 'せいで',
					meaningVi: 'Tại vì... (dẫn đến kết quả xấu, đổ lỗi)',
					distinctionTipVi: 'Vế sau tích cực/biết ơn bắt buộc dùng おかげで; hậu quả xấu dùng せいで.'
				}
			}),
			makeDemoCard({
				id: 'card-demo-matsu',
				targetType: 'kanji',
				targetId: '待',
				headword: '待',
				reading: 'タイ・まつ',
				sinoVi: 'ĐÃI',
				jlptLevel: 'N5',
				meaningVi: 'Chờ đợi, chiêu đãi, kỳ vọng (Bộ Hành 彳)',
				exampleRuby: '[改札]{かいさつ}の[前]{まえ}で[友達]{ともだち}を[待]{ま}っています。',
				exampleVi: 'Tôi đang đợi bạn ở trước cửa soát vé.',
				phoneticClusterId: 'phon_ji_tera_寺',
				folderIds: [SYSTEM_DEFAULT_FOLDER_ID],
				tags: ['Kanji sinh đôi', 'Leech'],
				state: 3,
				reps: 7,
				lapses: 3,
				totalWrongCount: 3,
				isLeech: true,
				leechFlaggedAt: new Date(nowMs - 1 * day).toISOString(),
				stability: 2.1,
				difficulty: 7.8,
				elapsedDays: 2,
				scheduledDays: 2,
				lastReviewAt: new Date(nowMs - 2 * day).toISOString(),
				dueAt: new Date(nowMs - 4 * hr).toISOString(),
				kanjiWriteMasteryScore: 58,
				confusableHint: {
					targetId: '持',
					headword: '持',
					reading: 'ジ・もつ',
					sinoVi: 'TRÌ',
					meaningVi: 'Cầm, nắm, mang (Bộ Thủ gảy 扌)',
					distinctionTipVi:
						'待 (ĐÃI - chờ đợi) bên trái là bộ Hành 彳 (bước chân đứng chờ ở chùa 寺); 持 (TRÌ - cầm) bên trái là bộ Thủ 扌 (bàn tay cầm nắm).'
				},
				personalMnemonicVi: 'Bước chân (彳) đứng trước cổng chùa (寺) ĐÃI / chờ người thương → 待.'
			}),
			makeDemoCard({
				id: 'card-demo-seisan',
				targetType: 'vocab',
				targetId: 'vocab_seisan',
				headword: '精算',
				reading: 'せいさん',
				sinoVi: 'TINH TOÁN',
				jlptLevel: 'N3',
				meaningVi: 'Quyết toán, thanh toán bù trừ (vé tàu, công tác phí)',
				exampleRuby: '[出張]{しゅっちょう}の[交通費]{こうつうひ}を[精算]{せいさん}する。',
				exampleVi: 'Quyết toán chi phí đi lại của chuyến công tác.',
				phoneticClusterId: 'phon_sei_ao_青',
				folderIds: [SYSTEM_DEFAULT_FOLDER_ID, 'folder-phonetic-sei', 'folder-it-workplace'],
				tags: ['Thanh phù 青', 'Công sở'],
				state: 1,
				reps: 2,
				stability: 1.8,
				difficulty: 5.6,
				elapsedDays: 0.4,
				scheduledDays: 2,
				lastReviewAt: new Date(nowMs - 9 * hr).toISOString(),
				dueAt: new Date(nowMs + 28 * hr).toISOString(),
				kanjiWriteMasteryScore: 62
			}),
			makeDemoCard({
				id: 'card-demo-sagasu',
				targetType: 'vocab',
				targetId: 'vocab_sagasu',
				headword: '探す',
				reading: 'さがす',
				sinoVi: 'THÁM',
				jlptLevel: 'N4',
				meaningVi: 'Tìm kiếm (thứ đang muốn thấy / bị mất)',
				exampleRuby: '[新]{あたら}しいアパートを[探]{さが}しています。',
				exampleVi: 'Tôi đang tìm một căn hộ mới.',
				folderIds: [SYSTEM_DEFAULT_FOLDER_ID, 'folder-reading-news'],
				tags: ['Động từ nhóm I'],
				state: 2,
				reps: 2,
				stability: 2.4,
				difficulty: 4.9,
				elapsedDays: 0.5,
				scheduledDays: 2,
				lastReviewAt: new Date(nowMs - 10 * hr).toISOString(),
				dueAt: new Date(nowMs + 36 * hr).toISOString(),
				kanjiWriteMasteryScore: 76
			}),
			makeDemoCard({
				id: 'card-demo-todokeru',
				targetType: 'vocab',
				targetId: 'vocab_todokeru',
				headword: '届ける',
				reading: 'とどける',
				sinoVi: 'GIỚI',
				jlptLevel: 'N4',
				meaningVi: 'Giao nộp, chuyển tới tận nơi (Tha động từ — đi với を)',
				exampleRuby: '[拾]{ひろ}った[財布]{さいふ}を[交番]{こうばん}に[届]{とど}けました。',
				exampleVi: 'Tôi đã đem nộp chiếc ví nhặt được tới đồn cảnh sát.',
				folderIds: [SYSTEM_DEFAULT_FOLDER_ID],
				tags: ['Tự/Tha động từ', 'Leech'],
				state: 2,
				reps: 6,
				lapses: 3,
				totalWrongCount: 4,
				isLeech: true,
				leechFlaggedAt: new Date(nowMs - 2 * day).toISOString(),
				stability: 8.5,
				difficulty: 7.4,
				elapsedDays: 1,
				scheduledDays: 8,
				lastReviewAt: new Date(nowMs - 18 * hr).toISOString(),
				dueAt: new Date(nowMs + 7 * day).toISOString(),
				confusableHint: {
					targetId: 'vocab_todoku',
					headword: '届く',
					reading: 'とどく',
					sinoVi: 'GIỚI',
					meaningVi: 'Bưu kiện/tin tức tới nơi (Tự động từ — đi với が)',
					distinctionTipVi:
						'荷物が届く (hàng tự tới nơi — が) vs 荷物を届ける (tôi đem giao hàng — を, đuôi -eru là Tha động từ!).'
				}
			}),
			makeDemoCard({
				id: 'card-demo-tara',
				targetType: 'grammar',
				targetId: 'gram_tara_cond',
				headword: '〜たら',
				reading: 'たら',
				jlptLevel: 'N4',
				meaningVi: 'Nếu / Sau khi... (giả định 1 lần, vế sau dùng mệnh lệnh được)',
				exampleRuby: '[駅]{えき}に[着]{つ}いたら、[電話]{でんわ}してください。',
				exampleVi: 'Khi nào tới nhà ga thì hãy gọi điện nhé.',
				grammarAxis: 'condition',
				folderIds: [SYSTEM_DEFAULT_FOLDER_ID, 'folder-grammar-contrast'],
				tags: ['Điều kiện', 'JLPT N4'],
				state: 2,
				reps: 5,
				stability: 12.4,
				difficulty: 4.5,
				elapsedDays: 1,
				scheduledDays: 12,
				lastReviewAt: new Date(nowMs - 1 * day).toISOString(),
				dueAt: new Date(nowMs + 11 * day).toISOString()
			}),
			makeDemoCard({
				id: 'card-demo-soudan',
				targetType: 'vocab',
				targetId: 'vocab_soudan',
				headword: '相談',
				reading: 'そうだん',
				sinoVi: 'TƯƠNG ĐÀM',
				jlptLevel: 'N3',
				meaningVi: 'Bàn bạc, trao đổi, tham khảo ý kiến',
				exampleRuby: '[進路]{しんろ}について[両親]{りょうしん}と[相談]{そうだん}する。',
				exampleVi: 'Bàn bạc với bố mẹ về định hướng tương lai.',
				folderIds: [SYSTEM_DEFAULT_FOLDER_ID, 'folder-it-workplace'],
				tags: ['Hou-Ren-Sou', 'Công sở'],
				state: 2,
				reps: 6,
				stability: 15.2,
				difficulty: 4.2,
				elapsedDays: 2,
				scheduledDays: 15,
				lastReviewAt: new Date(nowMs - 2 * day).toISOString(),
				dueAt: new Date(nowMs + 13 * day).toISOString(),
				kanjiWriteMasteryScore: 84
			}),
			makeDemoCard({
				id: 'card-demo-nihongo',
				targetType: 'vocab',
				targetId: 'vocab_nihongo',
				headword: '日本語',
				reading: 'にほんご',
				sinoVi: 'NHẬT BẢN NGỮ',
				jlptLevel: 'N5',
				meaningVi: 'Tiếng Nhật',
				exampleRuby: '[日本語]{にほんご}でメールを[書]{か}きます。',
				exampleVi: 'Viết email bằng tiếng Nhật.',
				folderIds: [SYSTEM_DEFAULT_FOLDER_ID],
				tags: ['Cơ bản', 'Vĩnh cửu'],
				state: 2,
				reps: 11,
				stability: 132,
				difficulty: 2.3,
				elapsedDays: 10,
				scheduledDays: 130,
				lastReviewAt: new Date(nowMs - 10 * day).toISOString(),
				dueAt: new Date(nowMs + 120 * day).toISOString(),
				kanjiWriteMasteryScore: 96,
				aiUsageVerifiedCount: 3
			}),
			makeDemoCard({
				id: 'card-demo-ao-kanji',
				targetType: 'kanji',
				targetId: '青',
				headword: '青',
				reading: 'セイ・あお',
				sinoVi: 'THANH',
				jlptLevel: 'N5',
				meaningVi: 'Màu xanh, thanh niên (Gốc thanh phù セイ)',
				exampleRuby: '[青]{あお}い[空]{そら}がとてもきれいです。',
				exampleVi: 'Bầu trời xanh thật đẹp.',
				phoneticClusterId: 'phon_sei_ao_青',
				folderIds: [SYSTEM_DEFAULT_FOLDER_ID, 'folder-phonetic-sei'],
				tags: ['Thanh phù gốc', 'N5'],
				state: 2,
				reps: 8,
				stability: 34,
				difficulty: 3.1,
				elapsedDays: 3,
				scheduledDays: 34,
				lastReviewAt: new Date(nowMs - 3 * day).toISOString(),
				dueAt: new Date(nowMs + 31 * day).toISOString(),
				kanjiWriteMasteryScore: 92
			}),
			makeDemoCard({
				id: 'card-demo-seikyuu',
				targetType: 'vocab',
				targetId: 'vocab_seikyuu',
				headword: '請求',
				reading: 'せいきゅう',
				sinoVi: 'THỈNH CẦU',
				jlptLevel: 'N2',
				meaningVi: 'Yêu cầu thanh toán, xuất hóa đơn đòi tiền',
				exampleRuby: '[月末]{げつまつ}に[請求書]{せいきゅうしょ}を[送]{おく}ります。',
				exampleVi: 'Gửi hóa đơn yêu cầu thanh toán vào cuối tháng.',
				phoneticClusterId: 'phon_sei_ao_青',
				folderIds: [SYSTEM_DEFAULT_FOLDER_ID, 'folder-phonetic-sei', 'folder-it-workplace'],
				tags: ['Thanh phù 青', 'Công sở'],
				state: 0,
				reps: 0,
				stability: 0,
				difficulty: 0,
				dueAt: nowIso,
				kanjiWriteMasteryScore: 0
			}),
			makeDemoCard({
				id: 'card-demo-seiketsu',
				targetType: 'vocab',
				targetId: 'vocab_seiketsu',
				headword: '清潔',
				reading: 'せいけつ',
				sinoVi: 'THANH KHIẾT',
				jlptLevel: 'N3',
				meaningVi: 'Sạch sẽ, tinh tươm, hợp vệ sinh',
				exampleRuby: '[台所]{だいどころ}をいつも[清潔]{せいけつ}に[保]{たも}つ。',
				exampleVi: 'Luôn giữ nhà bếp sạch sẽ hợp vệ sinh.',
				phoneticClusterId: 'phon_sei_ao_青',
				folderIds: [SYSTEM_DEFAULT_FOLDER_ID, 'folder-phonetic-sei'],
				tags: ['Thanh phù 青', 'Đời sống'],
				state: 0,
				reps: 0,
				stability: 0,
				difficulty: 0,
				dueAt: nowIso,
				kanjiWriteMasteryScore: 0
			})
		];

		const demoGhosts: GhostReviewItem[] = [
			{
				...makeSyncMeta('ghost:vocab:vocab_todokeru', nowIso),
				parentCardId: 'card-demo-todokeru',
				targetType: 'vocab',
				targetId: 'vocab_todokeru',
				headword: '届ける',
				reading: 'とどける',
				sinoVi: 'GIỚI',
				meaningVi: 'Giao nộp, chuyển tới tận nơi (Tha động từ — を)',
				promptContext:
					'Điền sai tự động từ 届く trong câu có tân ngữ を: 「拾った財布を交番に [ _____ ]。」',
				failedPromptContext: {
					clozeSentenceJp: '[拾]{ひろ}った[財布]{さいふ}を[交番]{こうばん}に [ _____ ]。',
					translationVi: 'Tôi đã đem nộp chiếc ví nhặt được tới đồn cảnh sát.',
					nuanceHintVi: 'Có trợ từ を → cần Tha động từ',
					wrongAnswerTyped: '届く',
					confusedWithTargetId: 'vocab_todoku'
				},
				source: 'jlpt_mock',
				ghostStage: 1,
				consecutiveCorrect: 0,
				dueAt: new Date(nowMs - 30 * 60_000).toISOString(),
				status: 'active',
				slainAt: null
			},
			{
				...makeSyncMeta('ghost:grammar:gram_okagede', nowIso),
				parentCardId: 'card-demo-okagede',
				targetType: 'grammar',
				targetId: 'gram_okagede',
				headword: '〜おかげで',
				reading: 'おかげで',
				meaningVi: 'Nhờ ơn... (kết quả tích cực, biết ơn)',
				promptContext:
					'Chọn nhầm 〜せいで cho câu mang hàm ý biết ơn: 「先生 [ _____ ]、試験に合格しました。」',
				failedPromptContext: {
					clozeSentenceJp: '[先生]{せんせい}の [ _____ ]、[試験]{しけん}に[合格]{ごうかく}しました。',
					translationVi: 'Nhờ ơn thầy cô mà em đã thi đỗ.',
					nuanceHintVi: 'Kết quả tích cực, hàm ý cảm kích',
					wrongAnswerTyped: 'せいで',
					confusedWithTargetId: 'gram_seide'
				},
				source: 'srs',
				ghostStage: 2,
				consecutiveCorrect: 1,
				dueAt: new Date(nowMs - 15 * 60_000).toISOString(),
				status: 'active',
				slainAt: null
			}
		];

		const demoErrors: ErrorBankEntry[] = [
			{
				...makeSyncMeta('err:vocab:vocab_todokeru', nowIso),
				targetType: 'vocab',
				targetId: 'vocab_todokeru',
				headword: '届ける',
				reading: 'とどける',
				sinoVi: 'GIỚI',
				meaningVi: 'Giao nộp, chuyển tới tận nơi (Tha động từ — を)',
				jlptLevel: 'N4',
				cardId: 'card-demo-todokeru',
				errorCategory: 'transitivity_particle',
				occurrenceCount: 4,
				isLeech: true,
				lastErrorAt: new Date(nowMs - 5 * hr).toISOString(),
				sampleMistakeSnapshot:
					'Nhầm 届ける (Tha động từ có tân ngữ を) với 届く (Tự động từ đi với が) trong cả SRS và Đề thi thử N4.',
				confusableHint: {
					targetId: 'vocab_todoku',
					headword: '届く',
					reading: 'とどく',
					sinoVi: 'GIỚI',
					meaningVi: 'Hàng/thư tự gửi tới nơi (Tự động từ — が)',
					distinctionTipVi:
						'Nhìn trợ từ ngay trước động từ: 〜が + 届く (tự tới) vs 〜を + 届ける (mình mang đi giao).'
				},
				personalMnemonicVi: 'Đuôi -ERU (届ける) = Em Rinh Ủng hộ tận tay (có tân ngữ を)!',
				clinicCompletedAt: null,
				sourceHistory: ['srs', 'jlpt_mock', 'srs', 'srs']
			},
			{
				...makeSyncMeta('err:kanji:待', nowIso),
				targetType: 'kanji',
				targetId: '待',
				headword: '待',
				reading: 'タイ・まつ',
				sinoVi: 'ĐÃI',
				meaningVi: 'Chờ đợi, kỳ vọng (Bộ Hành 彳)',
				jlptLevel: 'N5',
				cardId: 'card-demo-matsu',
				errorCategory: 'kanji_stroke_lookalike',
				occurrenceCount: 3,
				isLeech: true,
				lastErrorAt: new Date(nowMs - 8 * hr).toISOString(),
				sampleMistakeSnapshot:
					'Nhìn nhầm bộ Hành 彳 của chữ 待 (ĐÃI — chờ đợi) với bộ Thủ 扌 của chữ 持 (TRÌ — cầm nắm).',
				confusableHint: {
					targetId: '持',
					headword: '持',
					reading: 'ジ・もつ',
					sinoVi: 'TRÌ',
					meaningVi: 'Cầm, nắm, mang (Bộ Thủ 扌)',
					distinctionTipVi:
						'待 = 彳 (bước chân đi đứng chờ trước chùa 寺); 持 = 扌 (ngón tay gảy cầm đồ vật).'
				},
				personalMnemonicVi: 'Bước chân (彳) đứng trước cổng chùa (寺) ĐÃI / chờ người thương → 待.',
				clinicCompletedAt: null,
				sourceHistory: ['srs', 'copybook', 'srs']
			}
		];

		const pastCompletions = [18, 24, 21, 25, 19, 26, 8];
		const demoSessions: DailyStudySession[] = pastCompletions.map((doneCount, idx) => {
			const daysAgo = 6 - idx;
			const dateObj = new Date(nowMs - daysAgo * day);
			const dateStr = formatLocalDate(dateObj);
			const iso = dateObj.toISOString();
			return {
				...makeSyncMeta(`session-demo-${dateStr}`, iso),
				studyDateLocal: dateStr,
				sessionMode: 'daily_15min',
				plannedQuota: { dueFsrsCount: 17, ghostAndLeechCount: 5, graphNewCount: 2 },
				completedCount: doneCount,
				correctCount: Math.max(1, Math.round(doneCount * 0.91)),
				targetCount: 24,
				durationSeconds: doneCount * 35,
				avgRetrievabilityBefore: 0.85,
				avgRetrievabilityAfter: 0.94,
				completedAt: daysAgo === 0 ? null : iso
			};
		});

		const demoCopybooks: KanjiCopybookSession[] = [
			{
				id: 'copybook-demo-ao',
				kanji: '青',
				sourceMode: 'studio_10',
				status: 'completed',
				completedCells: 10,
				totalCells: 10,
				stage3AvgAccuracy: 93,
				stage3HintsUsed: 0,
				derivedFsrsRating: 4,
				linkedCardId: 'card-demo-ao-kanji',
				createdAt: new Date(nowMs - 3 * day).toISOString(),
				updatedAt: new Date(nowMs - 3 * day).toISOString()
			},
			{
				id: 'copybook-demo-ben',
				kanji: '勉',
				sourceMode: 'studio_10',
				status: 'completed',
				completedCells: 10,
				totalCells: 10,
				stage3AvgAccuracy: 84,
				stage3HintsUsed: 0,
				derivedFsrsRating: 3,
				linkedCardId: 'card-demo-benkyou',
				createdAt: new Date(nowMs - 2 * day).toISOString(),
				updatedAt: new Date(nowMs - 2 * day).toISOString()
			},
			{
				id: 'copybook-demo-sei',
				kanji: '晴',
				sourceMode: 'studio_5',
				status: 'completed',
				completedCells: 5,
				totalCells: 5,
				stage3AvgAccuracy: 81,
				stage3HintsUsed: 1,
				derivedFsrsRating: 2,
				linkedCardId: 'card-demo-seiten',
				createdAt: new Date(nowMs - 1 * day).toISOString(),
				updatedAt: new Date(nowMs - 1 * day).toISOString()
			}
		];

		const demoSearchHistory: SearchHistoryItem[] = [
			{
				id: 'hist-1',
				tab: 'vocab',
				query: '精算',
				headword: '精算',
				reading: 'せいさん',
				sinoVi: 'TINH TOÁN',
				jlptLevel: 'N3',
				summaryVi: 'Quyết toán, thanh toán chi phí',
				searchedAt: new Date(nowMs - 25 * 60_000).toISOString()
			},
			{
				id: 'hist-2',
				tab: 'grammar',
				query: '〜おかげで',
				headword: '〜おかげで',
				reading: 'おかげで',
				jlptLevel: 'N3',
				summaryVi: 'Nhờ có... (kết quả tích cực)',
				searchedAt: new Date(nowMs - 2 * hr).toISOString()
			},
			{
				id: 'hist-3',
				tab: 'kanji',
				query: '晴',
				headword: '晴',
				reading: 'セイ・はれる',
				sinoVi: 'TÌNH',
				jlptLevel: 'N4',
				summaryVi: 'Trời nắng quang đãng',
				searchedAt: new Date(nowMs - 5 * hr).toISOString()
			}
		];

		const demoNotes: ItemPersonalNote[] = [
			{
				...makeSyncMeta('note:kanji:待', nowIso),
				targetType: 'kanji',
				targetId: '待',
				content: 'Bước chân (彳) đứng trước cổng chùa (寺) ĐÃI / chờ người thương → 待 (khác 持 dùng tay 扌).'
			}
		];

		await duroDb.transaction(
			'rw',
			[
				duroDb.userSettings,
				duroDb.studyFolders,
				duroDb.srsCards,
				duroDb.ghostReviews,
				duroDb.errorBank,
				duroDb.dailySessions,
				duroDb.kanjiCopybookSessions,
				duroDb.searchHistory,
				duroDb.itemNotes
			],
			async () => {
				const [settingsCheck, countCheck] = await Promise.all([
					duroDb.userSettings.get('default'),
					duroDb.srsCards.count()
				]);
				if (settingsCheck?.id === 'default' || countCheck > 0) return;
				await duroDb.userSettings.put(createDefaultUserSettings(nowIso));
				await duroDb.studyFolders.bulkPut(folders);
				await duroDb.srsCards.bulkPut(demoCards);
				await duroDb.ghostReviews.bulkPut(demoGhosts);
				await duroDb.errorBank.bulkPut(demoErrors);
				await duroDb.dailySessions.bulkPut(demoSessions);
				await duroDb.kanjiCopybookSessions.bulkPut(demoCopybooks);
				await duroDb.searchHistory.bulkPut(demoSearchHistory);
				await duroDb.itemNotes.bulkPut(demoNotes);
			}
		);
	})()
	).finally(() => {
		seedInFlight = null;
	});

	return seedInFlight;
}

// =============================================================================
// Mandatory Cross-Module Export Contracts (Dictionary, Kanji, Reading, JLPT, AI)
// =============================================================================

export async function saveItemToSrs(params: {
	targetType: 'vocab' | 'kanji' | 'grammar';
	targetId: string;
	headword: string;
	reading: string;
	meaningVi: string;
	sinoVi?: string;
	jlptLevel?: string;
	exampleRuby?: string;
	exampleVi?: string;
	folderId?: string;
	tags?: string[];
}): Promise<string> {
	if (!hasIndexedDb()) return '';

	const now = new Date();
	const nowIso = now.toISOString();
	const targetFolder = params.folderId || SYSTEM_DEFAULT_FOLDER_ID;

	return duroDb.transaction('rw', [duroDb.srsCards, duroDb.studyFolders], async () => {
		const defaultFolder = await duroDb.studyFolders.get(SYSTEM_DEFAULT_FOLDER_ID);
		if (!defaultFolder) {
			await duroDb.studyFolders.put({
				...makeSyncMeta(SYSTEM_DEFAULT_FOLDER_ID, nowIso),
				name: 'Sổ tay Cốt lõi N5–N3',
				parentFolderId: null,
				parentFolderKey: '',
				icon: 'BookMarked',
				colorTag: 'honey',
				tags: ['Cốt lõi'],
				isSystemDefault: true,
				sortOrder: 1
			});
		}

		const existing = await duroDb.srsCards
			.where('[targetType+targetId]')
			.equals([params.targetType, params.targetId])
			.first();

		if (existing) {
			const mergedFolders = Array.from(new Set([...existing.folderIds, targetFolder]));
			const mergedTags = params.tags
				? Array.from(new Set([...existing.tags, ...params.tags]))
				: existing.tags;
			await duroDb.srsCards.update(existing.id, {
				headword: params.headword || existing.headword,
				reading: params.reading || existing.reading,
				meaningVi: params.meaningVi || existing.meaningVi,
				sinoVi: params.sinoVi ?? existing.sinoVi,
				jlptLevel: params.jlptLevel ?? existing.jlptLevel,
				exampleRuby: params.exampleRuby ?? existing.exampleRuby,
				exampleVi: params.exampleVi ?? existing.exampleVi,
				folderIds: mergedFolders,
				tags: mergedTags,
				deletedAt: null,
				activeNum: 1,
				isSuspended: false,
				suspendedNum: 0,
				updatedAt: nowIso,
				syncedAt: null,
				syncPending: 1,
				version: existing.version + 1
			});
			return existing.id;
		}

		const cardId = makeUuid();
		const fsrsInit = createInitialFsrsFields(now);
		const newCard: SrsCard = {
			...makeSyncMeta(cardId, nowIso),
			targetType: params.targetType,
			targetId: params.targetId,
			headword: params.headword,
			reading: params.reading,
			meaningVi: params.meaningVi,
			sinoVi: params.sinoVi,
			jlptLevel: params.jlptLevel ?? null,
			exampleRuby: params.exampleRuby,
			exampleVi: params.exampleVi,
			folderIds: [targetFolder],
			tags: params.tags ?? (params.jlptLevel ? [params.jlptLevel] : []),
			...fsrsInit,
			pendingFreezeOffsetMs: 0,
			lastModality: null,
			lastExampleSentenceIndex: 0,
			kanjiWriteMasteryScore: 0,
			aiUsageVerifiedCount: 0,
			totalWrongCount: 0,
			isLeech: false,
			leechNum: 0,
			leechFlaggedAt: null,
			leechResolvedCount: 0,
			confusedWithIds: [],
			personalMnemonicVi: null,
			isSuspended: false,
			suspendedNum: 0
		};

		await duroDb.srsCards.add(newCard);
		return cardId;
	});
}

export async function isItemSavedInSrs(targetType: string, targetId: string): Promise<boolean> {
	if (!hasIndexedDb() || !targetType || !targetId) return false;
	const found = await duroDb.srsCards
		.where('[targetType+targetId]')
		.equals([targetType, targetId])
		.first();
	return Boolean(found && !found.deletedAt);
}

function inferErrorCategory(targetType: KnowledgeItemType, promptContext: string): ErrorCategory {
	if (targetType === 'kanji') return 'kanji_stroke_lookalike';
	if (targetType === 'grammar') return 'grammar_nuance_connection';
	const lower = promptContext.toLowerCase();
	if (
		lower.includes('tự động') ||
		lower.includes('tha động') ||
		lower.includes('を') ||
		lower.includes('が')
	) {
		return 'transitivity_particle';
	}
	if (lower.includes('âm') || lower.includes('onyomi') || lower.includes('kunyomi')) {
		return 'reading_onyomi_kunyomi';
	}
	return 'meaning_confusion';
}

export async function recordWrongAnswerGhost(params: {
	targetType: 'vocab' | 'kanji' | 'grammar';
	targetId: string;
	headword: string;
	reading?: string;
	sinoVi?: string;
	meaningVi: string;
	promptContext: string;
	failedPromptContext?: GhostFailedContext;
	confusedWithTargetId?: string;
	source: GhostSourceTrigger;
}): Promise<void> {
	if (!hasIndexedDb()) return;

	const now = new Date();
	const nowIso = now.toISOString();
	const due4hIso = new Date(now.getTime() + 4 * 3_600_000).toISOString();
	const resolvedConfusedId =
		params.confusedWithTargetId ?? params.failedPromptContext?.confusedWithTargetId;

	await duroDb.transaction(
		'rw',
		[duroDb.srsCards, duroDb.ghostReviews, duroDb.errorBank, duroDb.userSettings],
		async () => {
			const settings = await duroDb.userSettings.get('default');
			const maxActive = settings?.maxActiveGhosts ?? MAX_ACTIVE_GHOSTS;
			const ghostMode = settings?.ghostMode ?? 'standard';

			let card = await duroDb.srsCards
				.where('[targetType+targetId]')
				.equals([params.targetType, params.targetId])
				.first();

			if (!card) {
				const cardId = makeUuid();
				const fsrsInit = createInitialFsrsFields(now);
				card = {
					...makeSyncMeta(cardId, nowIso),
					targetType: params.targetType,
					targetId: params.targetId,
					headword: params.headword,
					reading: params.reading ?? '',
					sinoVi: params.sinoVi,
					meaningVi: params.meaningVi,
					jlptLevel: null,
					folderIds: [SYSTEM_DEFAULT_FOLDER_ID],
					tags: [params.source === 'jlpt_mock' ? 'Sai đề JLPT' : 'Cần ôn kỹ'],
					...fsrsInit,
					pendingFreezeOffsetMs: 0,
					lastModality: null,
					lastExampleSentenceIndex: 0,
					kanjiWriteMasteryScore: 0,
					aiUsageVerifiedCount: 0,
					totalWrongCount: 1,
					isLeech: false,
					leechNum: 0,
					leechFlaggedAt: null,
					leechResolvedCount: 0,
					confusedWithIds: resolvedConfusedId ? [resolvedConfusedId] : [],
					personalMnemonicVi: null,
					isSuspended: false,
					suspendedNum: 0
				};
				await duroDb.srsCards.add(card);
			} else {
				const effectiveThreshold = ((card.leechResolvedCount ?? 0) + 1) * LEECH_THRESHOLD;
				const nextConfusedIds = resolvedConfusedId
					? Array.from(new Set([...(card.confusedWithIds ?? []), resolvedConfusedId]))
					: card.confusedWithIds;

				if (params.source !== 'srs') {
					const nextWrong = card.totalWrongCount + 1;
					const nextLeech =
						card.isLeech ||
						nextWrong >= effectiveThreshold ||
						card.lapses >= effectiveThreshold;
					await duroDb.srsCards.update(card.id, {
						totalWrongCount: nextWrong,
						isLeech: nextLeech,
						leechNum: nextLeech ? 1 : 0,
						leechFlaggedAt: nextLeech && !card.leechFlaggedAt ? nowIso : card.leechFlaggedAt,
						confusedWithIds: nextConfusedIds,
						updatedAt: nowIso,
						syncedAt: null,
						syncPending: 1,
						version: card.version + 1
					});
					card = {
						...card,
						totalWrongCount: nextWrong,
						isLeech: nextLeech,
						leechNum: nextLeech ? 1 : 0,
						confusedWithIds: nextConfusedIds
					};
				} else if (resolvedConfusedId && nextConfusedIds.length !== card.confusedWithIds.length) {
					await duroDb.srsCards.update(card.id, {
						confusedWithIds: nextConfusedIds,
						updatedAt: nowIso,
						syncedAt: null,
						syncPending: 1
					});
					card = { ...card, confusedWithIds: nextConfusedIds };
				}
			}

			const effectiveLeechThreshold = ((card.leechResolvedCount ?? 0) + 1) * LEECH_THRESHOLD;

			const existingError = await duroDb.errorBank
				.where('[targetType+targetId]')
				.equals([params.targetType, params.targetId])
				.first();

			const nextOccurrence = (existingError?.occurrenceCount ?? 0) + 1;
			const promoteLeech =
				nextOccurrence >= effectiveLeechThreshold ||
				card.lapses >= effectiveLeechThreshold ||
				card.totalWrongCount >= effectiveLeechThreshold;

			if (existingError) {
				const nextErrLeech = existingError.isLeech || promoteLeech;
				await duroDb.errorBank.update(existingError.id, {
					headword: params.headword || existingError.headword,
					reading: params.reading ?? existingError.reading,
					sinoVi: params.sinoVi ?? existingError.sinoVi ?? card.sinoVi,
					meaningVi: params.meaningVi || existingError.meaningVi,
					cardId: card.id,
					occurrenceCount: nextOccurrence,
					isLeech: nextErrLeech,
					leechNum: nextErrLeech ? 1 : 0,
					lastErrorAt: nowIso,
					sampleMistakeSnapshot: params.promptContext || existingError.sampleMistakeSnapshot,
					sourceHistory: [...existingError.sourceHistory, params.source],
					deletedAt: null,
					activeNum: 1,
					updatedAt: nowIso,
					syncedAt: null,
					syncPending: 1,
					version: existingError.version + 1
				});
			} else {
				await duroDb.errorBank.add({
					...makeSyncMeta(`err:${params.targetType}:${params.targetId}`, nowIso),
					targetType: params.targetType,
					targetId: params.targetId,
					headword: params.headword,
					reading: params.reading,
					sinoVi: params.sinoVi ?? card.sinoVi,
					meaningVi: params.meaningVi,
					cardId: card.id,
					errorCategory: inferErrorCategory(params.targetType, params.promptContext),
					occurrenceCount: 1,
					isLeech: promoteLeech,
					leechNum: promoteLeech ? 1 : 0,
					lastErrorAt: nowIso,
					sampleMistakeSnapshot: params.promptContext,
					clinicCompletedAt: null,
					sourceHistory: [params.source]
				});
			}

			if (promoteLeech && !card.isLeech) {
				await duroDb.srsCards.update(card.id, {
					isLeech: true,
					leechNum: 1,
					leechFlaggedAt: card.leechFlaggedAt ?? nowIso,
					updatedAt: nowIso,
					syncedAt: null,
					syncPending: 1
				});
			}

			if (ghostMode === 'off') return;
			if (ghostMode === 'minimal' && nextOccurrence < 2) return;

			const ghostId = `ghost:${params.targetType}:${params.targetId}`;
			const existingGhost = await duroDb.ghostReviews.get(ghostId);
			const nextFailedPromptContext =
				params.failedPromptContext ?? existingGhost?.failedPromptContext;

			if (existingGhost && existingGhost.status === 'active') {
				await duroDb.ghostReviews.update(ghostId, {
					promptContext: params.promptContext,
					failedPromptContext: nextFailedPromptContext,
					source: params.source,
					ghostStage: 1,
					consecutiveCorrect: 0,
					dueAt: due4hIso,
					deletedAt: null,
					activeNum: 1,
					updatedAt: nowIso,
					syncedAt: null,
					syncPending: 1,
					version: existingGhost.version + 1
				});
				return;
			}

			const activeGhostCount = await duroDb.ghostReviews.where('status').equals('active').count();
			const targetStatus = activeGhostCount < maxActive ? 'active' : 'queued';

			await duroDb.ghostReviews.put({
				...makeSyncMeta(ghostId, nowIso),
				parentCardId: card.id,
				targetType: params.targetType,
				targetId: params.targetId,
				headword: params.headword,
				reading: params.reading ?? card.reading,
				sinoVi: params.sinoVi ?? card.sinoVi,
				meaningVi: params.meaningVi,
				promptContext: params.promptContext,
				failedPromptContext: nextFailedPromptContext,
				source: params.source,
				ghostStage: 1,
				consecutiveCorrect: 0,
				dueAt: due4hIso,
				status: targetStatus,
				slainAt: null,
				version: existingGhost ? existingGhost.version + 1 : 1
			});
		}
	);
}

export async function recordKanjiCopybookResult(params: {
	kanji: string;
	totalCells: number;
	completedCells: number;
	stage3AvgAccuracy: number;
	stage3HintsUsed: number;
	linkedCardId?: string;
}): Promise<1 | 2 | 3 | 4> {
	const rating = deriveFsrsRatingFromCopybook(params);
	if (!hasIndexedDb()) return rating;

	const now = new Date();
	const nowIso = now.toISOString();

	await duroDb.transaction(
		'rw',
		[
			duroDb.kanjiCopybookSessions,
			duroDb.srsCards,
			duroDb.srsReviewLogs,
			duroDb.ghostReviews,
			duroDb.errorBank,
			duroDb.dailySessions,
			duroDb.userSettings
		],
		async () => {
			let card: SrsCard | undefined;
			if (params.linkedCardId) {
				card = await duroDb.srsCards.get(params.linkedCardId);
			}
			if (!card) {
				card = await duroDb.srsCards
					.where('[targetType+targetId]')
					.equals(['kanji', params.kanji])
					.first();
			}

			await duroDb.kanjiCopybookSessions.put({
				id: makeUuid(),
				kanji: params.kanji,
				sourceMode: params.linkedCardId ? 'srs_blind' : `studio_${params.totalCells}`,
				status: 'completed',
				completedCells: params.completedCells,
				totalCells: params.totalCells,
				stage3AvgAccuracy: params.stage3AvgAccuracy,
				stage3HintsUsed: params.stage3HintsUsed,
				derivedFsrsRating: rating,
				linkedCardId: card?.id ?? params.linkedCardId ?? null,
				createdAt: nowIso,
				updatedAt: nowIso,
				syncedAt: null,
				activeNum: 1,
				syncPending: 1
			});

			if (card) {
				await applySrsReviewInsideTx({
					card,
					grade: rating,
					modality: 'kanji_copybook',
					responseTimeMs: Math.max(5_000, params.completedCells * 4_500),
					hintsUsedCount: params.stage3HintsUsed,
					copybookAccuracy: params.stage3AvgAccuracy,
					bypassTelemetryClamp: true,
					now
				});
			}
		}
	);

	return rating;
}

/**
 * Backwards-compatible search history recorder supporting:
 * - `recordSearchHistory(tab, query)`
 * - `recordSearchHistory(tab, query, summaryVi)`
 * - `recordSearchHistory(tab, query, summaryVi, meta)`
 * - `recordSearchHistory(tab, query, meta)`
 */
export async function recordSearchHistory(
	tab: string,
	query: string,
	summaryViOrMeta?: string | SearchHistoryMeta,
	meta?: SearchHistoryMeta
): Promise<void> {
	if (!hasIndexedDb()) return;
	const trimmed = query.trim();
	if (!trimmed) return;

	const resolvedMeta: SearchHistoryMeta =
		typeof summaryViOrMeta === 'object' && summaryViOrMeta !== null
			? summaryViOrMeta
			: (meta ?? {});
	const resolvedSummaryVi =
		typeof summaryViOrMeta === 'string'
			? summaryViOrMeta
			: resolvedMeta.summaryVi;

	const nowIso = new Date().toISOString();
	await duroDb.transaction('rw', [duroDb.searchHistory], async () => {
		const existing = await duroDb.searchHistory
			.where('[tab+query]')
			.equals([tab, trimmed])
			.first();
		if (existing) {
			await duroDb.searchHistory.update(existing.id, {
				headword: resolvedMeta.headword ?? existing.headword,
				reading: resolvedMeta.reading ?? existing.reading,
				sinoVi: resolvedMeta.sinoVi ?? existing.sinoVi,
				jlptLevel: resolvedMeta.jlptLevel ?? existing.jlptLevel,
				targetType: resolvedMeta.targetType ?? existing.targetType,
				targetId: resolvedMeta.targetId ?? existing.targetId,
				summaryVi: resolvedSummaryVi ?? existing.summaryVi,
				searchedAt: nowIso
			});
		} else {
			await duroDb.searchHistory.add({
				id: makeUuid(),
				tab,
				query: trimmed,
				headword: resolvedMeta.headword ?? trimmed,
				reading: resolvedMeta.reading,
				sinoVi: resolvedMeta.sinoVi,
				jlptLevel: resolvedMeta.jlptLevel,
				targetType: resolvedMeta.targetType,
				targetId: resolvedMeta.targetId,
				summaryVi: resolvedSummaryVi,
				searchedAt: nowIso
			});
		}

		const total = await duroDb.searchHistory.count();
		if (total > 100) {
			const oldest = await duroDb.searchHistory
				.orderBy('searchedAt')
				.limit(total - 100)
				.primaryKeys();
			await duroDb.searchHistory.bulkDelete(oldest);
		}
	});
}

export async function savePersonalNote(
	targetType: string,
	targetId: string,
	content: string
): Promise<void> {
	if (!hasIndexedDb() || !targetType || !targetId) return;
	const clamped = content.slice(0, 1000);
	const nowIso = new Date().toISOString();

	await duroDb.transaction('rw', [duroDb.itemNotes, duroDb.srsCards], async () => {
		const existing = await duroDb.itemNotes
			.where('[targetType+targetId]')
			.equals([targetType, targetId])
			.first();

		if (!clamped.trim()) {
			if (existing) {
				await duroDb.itemNotes.delete(existing.id);
			}
		} else if (existing) {
			await duroDb.itemNotes.update(existing.id, {
				content: clamped,
				deletedAt: null,
				activeNum: 1,
				updatedAt: nowIso,
				syncedAt: null,
				syncPending: 1,
				version: existing.version + 1
			});
		} else {
			await duroDb.itemNotes.add({
				...makeSyncMeta(`note:${targetType}:${targetId}`, nowIso),
				targetType,
				targetId,
				content: clamped
			});
		}

		const linkedCard = await duroDb.srsCards
			.where('[targetType+targetId]')
			.equals([targetType, targetId])
			.first();
		if (linkedCard) {
			await duroDb.srsCards.update(linkedCard.id, {
				personalMnemonicVi: clamped.trim() || null,
				updatedAt: nowIso,
				syncedAt: null,
				syncPending: 1
			});
		}
	});
}

export async function getPersonalNote(targetType: string, targetId: string): Promise<string> {
	if (!hasIndexedDb() || !targetType || !targetId) return '';
	const note = await duroDb.itemNotes
		.where('[targetType+targetId]')
		.equals([targetType, targetId])
		.first();
	if (note && !note.deletedAt) return note.content;

	const card = await duroDb.srsCards
		.where('[targetType+targetId]')
		.equals([targetType, targetId])
		.first();
	return card?.personalMnemonicVi ?? '';
}

/**
 * Atomically increments `aiUsageVerifiedCount` and records `lastModality: 'ai_roleplay'`
 * for SRS cards actively produced by the learner in Duro AI Sensei Mode 4.
 */
export async function incrementCardAiVerifiedUsage(cardIds: string[]): Promise<void> {
	if (!hasIndexedDb() || !Array.isArray(cardIds) || cardIds.length === 0) return;
	const uniqueIds = Array.from(
		new Set(cardIds.filter((id) => typeof id === 'string' && id.trim().length > 0))
	);
	if (uniqueIds.length === 0) return;

	const nowIso = new Date().toISOString();
	await duroDb.transaction('rw', [duroDb.srsCards], async () => {
		await duroDb.srsCards
			.where('id')
			.anyOf(uniqueIds)
			.modify((card) => {
				card.lastModality = 'ai_roleplay';
				card.aiUsageVerifiedCount = (card.aiUsageVerifiedCount ?? 0) + 1;
				card.updatedAt = nowIso;
				card.syncedAt = null;
				card.syncPending = 1;
				card.version = (card.version ?? 1) + 1;
			});
	});
}

// =============================================================================
// Duro AI Sensei Local Conversation Persistence (duroDb.aiConversations)
// =============================================================================

export async function getAiConversationThread(
	contextKey: string
): Promise<AiConversationThread | null> {
	if (!hasIndexedDb() || !contextKey.trim()) return null;
	const matches = await duroDb.aiConversations
		.where('contextKey')
		.equals(contextKey.trim())
		.toArray();
	const active = matches
		.filter((t) => !t.deletedAt)
		.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
	return active[0] ?? null;
}

export async function upsertAiConversationThread(params: {
	id?: string;
	mode: string;
	contextKey: string;
	scenarioId?: string;
	completedMissions?: string[];
	messages: AiConversationMessageRecord[];
}): Promise<AiConversationThread> {
	const nowIso = new Date().toISOString();
	const cleanKey = params.contextKey.trim();
	const fallbackRecord: AiConversationThread = {
		id: params.id ?? `ai-thread:${cleanKey}`,
		userId: null,
		mode: params.mode,
		contextKey: cleanKey,
		scenarioId: params.scenarioId,
		completedMissions: params.completedMissions,
		messages: params.messages,
		createdAt: nowIso,
		updatedAt: nowIso,
		syncedAt: null,
		deletedAt: null,
		version: 1,
		activeNum: 1,
		syncPending: 1
	};

	if (!hasIndexedDb() || !cleanKey) {
		return fallbackRecord;
	}

	return duroDb.transaction('rw', [duroDb.aiConversations], async () => {
		const existing = await duroDb.aiConversations
			.where('contextKey')
			.equals(cleanKey)
			.first();

		const nextRecord: AiConversationThread = {
			id: existing?.id ?? params.id ?? `ai-thread:${cleanKey}`,
			userId: existing?.userId ?? null,
			mode: params.mode,
			contextKey: cleanKey,
			scenarioId: params.scenarioId ?? existing?.scenarioId,
			completedMissions: params.completedMissions ?? existing?.completedMissions,
			messages: params.messages,
			createdAt: existing?.createdAt ?? nowIso,
			updatedAt: nowIso,
			syncedAt: null,
			deletedAt: null,
			version: (existing?.version ?? 0) + 1,
			activeNum: 1,
			syncPending: 1
		};

		await duroDb.aiConversations.put(nextRecord);
		return nextRecord;
	});
}

export async function deleteAiConversationThread(contextKey: string): Promise<void> {
	if (!hasIndexedDb() || !contextKey.trim()) return;
	const cleanKey = contextKey.trim();
	await duroDb.transaction('rw', [duroDb.aiConversations], async () => {
		await duroDb.aiConversations.where('contextKey').equals(cleanKey).delete();
		await duroDb.aiConversations.delete(cleanKey);
		await duroDb.aiConversations.delete(`ai-thread:${cleanKey}`);
	});
}

// =============================================================================
// Study Center Core Transactions: FSRS Reviews, Ghost Slaying, Leech Cure, Freeze
// =============================================================================

async function applySrsReviewInsideTx(params: {
	card: SrsCard;
	grade: FsrsGradeNum;
	modality: RecallModality;
	responseTimeMs: number;
	hintsUsedCount: number;
	editsCount?: number;
	copybookAccuracy?: number;
	confusedDistractorId?: string | null;
	failedPromptContext?: GhostFailedContext;
	sessionId?: string | null;
	bypassTelemetryClamp?: boolean;
	now?: Date;
}): Promise<{ effectiveGrade: FsrsGradeNum; updatedCard: SrsCard }> {
	const now = params.now ?? new Date();
	const nowIso = now.toISOString();
	const settings = await duroDb.userSettings.get('default');
	const desiredRetention = settings?.desiredRetention ?? 0.9;

	const effectiveGrade = params.bypassTelemetryClamp
		? params.grade
		: applyTelemetryGradeGuard(params.grade, {
				responseTimeMs: params.responseTimeMs,
				hintsUsedCount: params.hintsUsedCount,
				editsCount: params.editsCount,
				copybookAccuracy: params.copybookAccuracy
			});

	const record = scheduleNextCardState(params.card, effectiveGrade, now, {
		requestRetention: desiredRetention,
		weights: settings?.fsrsWeights
	});

	const nextFsrs = record.card;
	const revLog = record.log;
	const isWrong = effectiveGrade === 1;
	const nextTotalWrong = isWrong ? params.card.totalWrongCount + 1 : params.card.totalWrongCount;
	const nextLapses = nextFsrs.lapses;
	const effectiveLeechThreshold = ((params.card.leechResolvedCount ?? 0) + 1) * LEECH_THRESHOLD;
	const nextIsLeech =
		params.card.isLeech ||
		nextLapses >= effectiveLeechThreshold ||
		nextTotalWrong >= effectiveLeechThreshold;

	const nextWriteScore =
		params.copybookAccuracy !== undefined
			? Math.round(params.copybookAccuracy)
			: params.card.kanjiWriteMasteryScore;

	const nextAiCount =
		params.modality === 'ai_roleplay' && effectiveGrade >= 3
			? params.card.aiUsageVerifiedCount + 1
			: params.card.aiUsageVerifiedCount;

	const nextConfusedIds = params.confusedDistractorId
		? Array.from(new Set([...(params.card.confusedWithIds ?? []), params.confusedDistractorId]))
		: params.card.confusedWithIds;

	const patch: Partial<SrsCard> = {
		dueAt: nextFsrs.due.toISOString(),
		stability: nextFsrs.stability,
		difficulty: nextFsrs.difficulty,
		elapsedDays: nextFsrs.elapsed_days,
		scheduledDays: nextFsrs.scheduled_days,
		reps: nextFsrs.reps,
		lapses: nextLapses,
		state: nextFsrs.state as unknown as FsrsCardStateNum,
		lastReviewAt: nowIso,
		pendingFreezeOffsetMs: 0,
		lastModality: params.modality,
		lastExampleSentenceIndex: params.card.lastExampleSentenceIndex + 1,
		kanjiWriteMasteryScore: nextWriteScore,
		aiUsageVerifiedCount: nextAiCount,
		totalWrongCount: nextTotalWrong,
		isLeech: nextIsLeech,
		leechNum: nextIsLeech ? 1 : 0,
		leechFlaggedAt:
			nextIsLeech && !params.card.leechFlaggedAt ? nowIso : params.card.leechFlaggedAt,
		confusedWithIds: nextConfusedIds,
		updatedAt: nowIso,
		syncedAt: null,
		syncPending: 1,
		version: params.card.version + 1
	};

	await duroDb.srsCards.update(params.card.id, patch);

	await duroDb.srsReviewLogs.add({
		id: makeUuid(),
		userId: null,
		cardId: params.card.id,
		sessionId: params.sessionId ?? null,
		isGhostReview: false,
		rating: effectiveGrade,
		stateBefore: params.card.state,
		dueBefore: params.card.dueAt,
		stabilityBefore: params.card.stability,
		difficultyBefore: params.card.difficulty,
		elapsedDays: revLog.elapsed_days,
		lastElapsedDays: revLog.last_elapsed_days,
		scheduledDays: revLog.scheduled_days,
		learningStepsBefore: params.card.learningSteps,
		modality: params.modality,
		responseTimeMs: params.responseTimeMs,
		hintsUsedCount: params.hintsUsedCount,
		editsCount: params.editsCount,
		copybookAccuracy: params.copybookAccuracy,
		confusedDistractorId: params.confusedDistractorId ?? null,
		reviewedAt: nowIso,
		syncedAt: null,
		syncPending: 1
	});

	const clampedCardSeconds = Math.min(90, Math.max(3, Math.round(params.responseTimeMs / 1000)));
	await bumpTodayHabitProgressInsideTx(!isWrong, clampedCardSeconds, now);

	if (isWrong) {
		const pool = params.card.examplesPool ?? [];
		const pickedExample =
			pool.length > 0
				? pool[params.card.lastExampleSentenceIndex % pool.length]
				: undefined;
		const autoClozeJp = pickedExample?.jpRuby ?? params.card.exampleRuby;
		const autoTransVi =
			pickedExample?.viText ?? params.card.exampleVi ?? params.card.meaningVi;

		const resolvedFailedContext: GhostFailedContext | undefined = params.failedPromptContext
			? {
					...params.failedPromptContext,
					confusedWithTargetId:
						params.failedPromptContext.confusedWithTargetId ??
						params.confusedDistractorId ??
						undefined
				}
			: autoClozeJp
				? {
						clozeSentenceJp: autoClozeJp,
						translationVi: autoTransVi,
						nuanceHintVi: pickedExample?.nuanceHintVi ?? params.card.meaningVi,
						confusedWithTargetId: params.confusedDistractorId ?? undefined
					}
				: params.confusedDistractorId
					? { confusedWithTargetId: params.confusedDistractorId }
					: undefined;

		await recordWrongAnswerGhost({
			targetType: params.card.targetType,
			targetId: params.card.targetId,
			headword: params.card.headword,
			reading: params.card.reading,
			sinoVi: params.card.sinoVi,
			meaningVi: params.card.meaningVi,
			promptContext: `Quên trong phiên ôn FSRS (${params.modality})`,
			failedPromptContext: resolvedFailedContext,
			confusedWithTargetId: params.confusedDistractorId ?? undefined,
			source: 'srs'
		});
	}

	return {
		effectiveGrade,
		updatedCard: { ...params.card, ...patch }
	};
}

async function bumpTodayHabitProgressInsideTx(
	wasCorrect: boolean,
	spentSeconds: number,
	now: Date
): Promise<void> {
	const todayStr = formatLocalDate(now);
	const yesterdayStr = formatLocalDate(new Date(now.getTime() - 86_400_000));
	const nowIso = now.toISOString();

	const settings = (await duroDb.userSettings.get('default')) ?? createDefaultUserSettings(nowIso);
	const targetCount = settings.dailyCardTarget || 24;

	const existingSession = await duroDb.dailySessions
		.where('studyDateLocal')
		.equals(todayStr)
		.first();

	if (existingSession) {
		const nextCompleted = existingSession.completedCount + 1;
		await duroDb.dailySessions.update(existingSession.id, {
			completedCount: nextCompleted,
			correctCount: existingSession.correctCount + (wasCorrect ? 1 : 0),
			durationSeconds: existingSession.durationSeconds + Math.max(3, spentSeconds),
			completedAt:
				nextCompleted >= targetCount
					? (existingSession.completedAt ?? nowIso)
					: existingSession.completedAt,
			updatedAt: nowIso,
			syncedAt: null,
			syncPending: 1
		});
	} else {
		await duroDb.dailySessions.add({
			...makeSyncMeta(`session-${todayStr}`, nowIso),
			studyDateLocal: todayStr,
			sessionMode: 'daily_15min',
			plannedQuota: { dueFsrsCount: 17, ghostAndLeechCount: 5, graphNewCount: 2 },
			completedCount: 1,
			correctCount: wasCorrect ? 1 : 0,
			targetCount,
			durationSeconds: Math.max(5, spentSeconds),
			avgRetrievabilityBefore: 0.86,
			avgRetrievabilityAfter: 0.92,
			completedAt: null
		});
	}

	if (settings.lastStudyDateLocal !== todayStr) {
		const isProtectedByFreeze =
			settings.vacationFreeze.isActive ||
			settings.vacationFreeze.graceStudyDateLocal === todayStr;
		const nextStreak =
			settings.lastStudyDateLocal === yesterdayStr || isProtectedByFreeze
				? settings.streakDays + 1
				: 1;
		await duroDb.userSettings.put({
			...settings,
			streakDays: nextStreak,
			lastStudyDateLocal: todayStr,
			updatedAt: nowIso,
			syncedAt: null,
			syncPending: 1
		});
	}
}

export async function submitSrsCardReview(params: {
	cardId: string;
	grade: FsrsGradeNum;
	modality: RecallModality;
	responseTimeMs: number;
	hintsUsedCount?: number;
	editsCount?: number;
	copybookAccuracy?: number;
	confusedDistractorId?: string | null;
	failedPromptContext?: GhostFailedContext;
	sessionId?: string | null;
	now?: Date;
}): Promise<{ effectiveGrade: FsrsGradeNum; updatedCard: SrsCard } | null> {
	if (!hasIndexedDb()) return null;

	return duroDb.transaction(
		'rw',
		[
			duroDb.srsCards,
			duroDb.srsReviewLogs,
			duroDb.ghostReviews,
			duroDb.errorBank,
			duroDb.dailySessions,
			duroDb.userSettings
		],
		async () => {
			const card = await duroDb.srsCards.get(params.cardId);
			if (!card) return null;
			return applySrsReviewInsideTx({
				card,
				grade: params.grade,
				modality: params.modality,
				responseTimeMs: params.responseTimeMs,
				hintsUsedCount: params.hintsUsedCount ?? 0,
				editsCount: params.editsCount,
				copybookAccuracy: params.copybookAccuracy,
				confusedDistractorId: params.confusedDistractorId,
				failedPromptContext: params.failedPromptContext,
				sessionId: params.sessionId,
				now: params.now
			});
		}
	);
}

async function promoteOldestQueuedGhostInsideTx(nowMs: number, nowIso: string): Promise<void> {
	const hr = 3_600_000;
	const settings = await duroDb.userSettings.get('default');
	const maxActive = settings?.maxActiveGhosts ?? MAX_ACTIVE_GHOSTS;
	const activeCount = await duroDb.ghostReviews.where('status').equals('active').count();
	if (activeCount >= maxActive) return;

	const slotsAvailable = maxActive - activeCount;
	const oldestQueued = await duroDb.ghostReviews
		.where('status')
		.equals('queued')
		.sortBy('createdAt');

	const candidates = oldestQueued.filter((g) => !g.deletedAt).slice(0, slotsAvailable);
	for (const candidate of candidates) {
		await duroDb.ghostReviews.update(candidate.id, {
			status: 'active',
			dueAt: new Date(nowMs + 4 * hr).toISOString(),
			updatedAt: nowIso,
			syncedAt: null,
			syncPending: 1
		});
	}
}

export async function submitGhostReview(params: {
	ghostId: string;
	isCorrect: boolean;
	hintsUsedCount?: number;
	responseTimeMs?: number;
	now?: Date;
}): Promise<{ status: 'active' | 'slain'; consecutiveCorrect: number; nextDueAt: string } | null> {
	if (!hasIndexedDb()) return null;

	const now = params.now ?? new Date();
	const nowMs = now.getTime();
	const nowIso = now.toISOString();
	const hr = 3_600_000;

	return duroDb.transaction(
		'rw',
		[
			duroDb.ghostReviews,
			duroDb.srsCards,
			duroDb.srsReviewLogs,
			duroDb.dailySessions,
			duroDb.userSettings
		],
		async () => {
			const ghost = await duroDb.ghostReviews.get(params.ghostId);
			if (!ghost) return null;

			const cleanSuccess = params.isCorrect && (params.hintsUsedCount ?? 0) === 0;
			let nextStatus: 'active' | 'slain' = 'active';
			let nextStage: 1 | 2 | 3 = 1;
			let nextStreak = 0;
			let nextDueAt = new Date(nowMs + 4 * hr).toISOString();

			if (cleanSuccess) {
				nextStreak = ghost.consecutiveCorrect + 1;
				if (nextStreak >= 3) {
					nextStatus = 'slain';
					nextStage = 3;
					nextDueAt = nowIso;
				} else if (nextStreak === 1) {
					nextStage = 2;
					nextDueAt = new Date(nowMs + 24 * hr).toISOString();
				} else {
					nextStage = 3;
					nextDueAt = new Date(nowMs + 48 * hr).toISOString();
				}
			}

			await duroDb.ghostReviews.update(ghost.id, {
				status: nextStatus,
				ghostStage: nextStage,
				consecutiveCorrect: nextStreak,
				dueAt: nextDueAt,
				slainAt: nextStatus === 'slain' ? nowIso : null,
				updatedAt: nowIso,
				syncedAt: null,
				syncPending: 1,
				version: ghost.version + 1
			});

			if (ghost.parentCardId) {
				const parentCard = await duroDb.srsCards.get(ghost.parentCardId);
				await duroDb.srsReviewLogs.add({
					id: makeUuid(),
					userId: null,
					cardId: ghost.parentCardId,
					sessionId: null,
					isGhostReview: true,
					rating: cleanSuccess ? 3 : 1,
					stateBefore: parentCard?.state ?? 2,
					dueBefore: ghost.dueAt,
					stabilityBefore: parentCard?.stability ?? 0,
					difficultyBefore: parentCard?.difficulty ?? 0,
					elapsedDays: 0,
					lastElapsedDays: 0,
					scheduledDays: nextStatus === 'slain' ? 0 : nextStage === 2 ? 1 : 2,
					learningStepsBefore: parentCard?.learningSteps ?? 0,
					modality: 'cloze_context',
					responseTimeMs: params.responseTimeMs ?? 8_000,
					hintsUsedCount: params.hintsUsedCount ?? 0,
					reviewedAt: nowIso,
					syncedAt: null,
					syncPending: 1
				});
			}

			const clampedSeconds = Math.min(
				90,
				Math.max(3, Math.round((params.responseTimeMs ?? 8_000) / 1000))
			);
			await bumpTodayHabitProgressInsideTx(cleanSuccess, clampedSeconds, now);

			if (nextStatus === 'slain') {
				await promoteOldestQueuedGhostInsideTx(nowMs, nowIso);
			}

			return {
				status: nextStatus,
				consecutiveCorrect: nextStreak,
				nextDueAt
			};
		}
	);
}

export async function completeLeechClinicCure(params: {
	errorEntryId: string;
	personalMnemonicVi: string;
}): Promise<void> {
	if (!hasIndexedDb()) return;
	const now = new Date();
	const nowMs = now.getTime();
	const nowIso = now.toISOString();
	const mnemonic = params.personalMnemonicVi.trim().slice(0, 1000);

	await duroDb.transaction(
		'rw',
		[
			duroDb.errorBank,
			duroDb.srsCards,
			duroDb.itemNotes,
			duroDb.ghostReviews,
			duroDb.dailySessions,
			duroDb.userSettings
		],
		async () => {
			const errEntry = await duroDb.errorBank.get(params.errorEntryId);
			if (!errEntry) return;

			await duroDb.errorBank.update(errEntry.id, {
				isLeech: false,
				leechNum: 0,
				personalMnemonicVi: mnemonic || errEntry.personalMnemonicVi,
				clinicCompletedAt: nowIso,
				updatedAt: nowIso,
				syncedAt: null,
				syncPending: 1,
				version: errEntry.version + 1
			});

			const card = errEntry.cardId
				? await duroDb.srsCards.get(errEntry.cardId)
				: await duroDb.srsCards
						.where('[targetType+targetId]')
						.equals([errEntry.targetType, errEntry.targetId])
						.first();

			if (card) {
				const wasUnseen = card.state === 0 || card.reps === 0;
				await duroDb.srsCards.update(card.id, {
					isLeech: false,
					leechNum: 0,
					leechResolvedCount: (card.leechResolvedCount ?? 0) + 1,
					personalMnemonicVi: mnemonic || card.personalMnemonicVi,
					state: wasUnseen ? 1 : card.state,
					reps: wasUnseen ? Math.max(1, card.reps) : card.reps,
					lastReviewAt: card.lastReviewAt ?? nowIso,
					stability: Math.max(card.stability, 3.5),
					dueAt: new Date(nowMs + 2 * 86_400_000).toISOString(),
					updatedAt: nowIso,
					syncedAt: null,
					syncPending: 1,
					version: card.version + 1
				});
			}

			if (mnemonic) {
				await duroDb.itemNotes.put({
					...makeSyncMeta(`note:${errEntry.targetType}:${errEntry.targetId}`, nowIso),
					targetType: errEntry.targetType,
					targetId: errEntry.targetId,
					content: mnemonic
				});
			}

			const ghostId = `ghost:${errEntry.targetType}:${errEntry.targetId}`;
			const ghost = await duroDb.ghostReviews.get(ghostId);
			if (ghost && (ghost.status === 'active' || ghost.status === 'queued')) {
				await duroDb.ghostReviews.update(ghostId, {
					status: 'slain',
					consecutiveCorrect: 3,
					slainAt: nowIso,
					updatedAt: nowIso,
					syncedAt: null,
					syncPending: 1
				});
			}

			await promoteOldestQueuedGhostInsideTx(nowMs, nowIso);
			await bumpTodayHabitProgressInsideTx(true, 180, now);
		}
	);
}

// =============================================================================
// Vacation Freeze & Backlog Triage Rescue Engine
// =============================================================================

export async function getUserSettings(): Promise<UserUnifiedSettings> {
	if (!hasIndexedDb()) return createDefaultUserSettings();
	const found = await duroDb.userSettings.get('default');
	if (found) return found;
	return createDefaultUserSettings();
}

export async function updateUserSettings(
	patch: Partial<UserUnifiedSettings>
): Promise<UserUnifiedSettings> {
	const nowIso = new Date().toISOString();
	if (!hasIndexedDb()) {
		const fallback = createDefaultUserSettings(nowIso);
		return {
			...fallback,
			...patch,
			vacationFreeze: patch.vacationFreeze
				? { ...fallback.vacationFreeze, ...patch.vacationFreeze }
				: fallback.vacationFreeze,
			id: 'default',
			updatedAt: nowIso
		};
	}

	return duroDb.transaction('rw', [duroDb.userSettings], async () => {
		const current = (await duroDb.userSettings.get('default')) ?? createDefaultUserSettings(nowIso);
		const updated: UserUnifiedSettings = {
			...current,
			...patch,
			vacationFreeze: patch.vacationFreeze
				? { ...current.vacationFreeze, ...patch.vacationFreeze }
				: current.vacationFreeze,
			id: 'default',
			updatedAt: nowIso,
			syncedAt: null,
			syncPending: 1
		};
		await duroDb.userSettings.put(updated);
		return updated;
	});
}

export async function toggleVacationFreeze(
	activate: boolean,
	plannedDays = 3,
	now: Date = new Date()
): Promise<UserUnifiedSettings> {
	const nowIso = now.toISOString();

	if (!hasIndexedDb()) {
		const fallback = createDefaultUserSettings(nowIso);
		if (activate) {
			const clampedDays = Math.max(1, Math.min(14, plannedDays));
			return {
				...fallback,
				vacationFreeze: {
					...fallback.vacationFreeze,
					isActive: true,
					startedAt: nowIso,
					plannedEndAt: new Date(now.getTime() + clampedDays * 86_400_000).toISOString(),
					plannedDays: clampedDays
				}
			};
		}
		return fallback;
	}

	if (activate) {
		const clampedDays = Math.max(1, Math.min(14, plannedDays));
		const plannedEndIso = new Date(now.getTime() + clampedDays * 86_400_000).toISOString();
		return duroDb.transaction('rw', [duroDb.userSettings], async () => {
			const current =
				(await duroDb.userSettings.get('default')) ?? createDefaultUserSettings(nowIso);
			const nextSettings: UserUnifiedSettings = {
				...current,
				updatedAt: nowIso,
				syncedAt: null,
				syncPending: 1,
				vacationFreeze: {
					isActive: true,
					startedAt: nowIso,
					plannedEndAt: plannedEndIso,
					plannedDays: clampedDays,
					accumulatedFreezeDays: current.vacationFreeze.accumulatedFreezeDays,
					freezeOffsetMs: current.vacationFreeze.freezeOffsetMs,
					graceStudyDateLocal: current.vacationFreeze.graceStudyDateLocal ?? null
				}
			};
			await duroDb.userSettings.put(nextSettings);
			return nextSettings;
		});
	}

	return duroDb.transaction(
		'rw',
		[duroDb.userSettings, duroDb.srsCards, duroDb.ghostReviews],
		async () => {
			const fresh =
				(await duroDb.userSettings.get('default')) ?? createDefaultUserSettings(nowIso);
			if (!fresh.vacationFreeze.isActive) {
				return fresh;
			}

			const clampedPlannedDays = Math.min(14, Math.max(1, fresh.vacationFreeze.plannedDays || 3));
			const maxAllowedMs = clampedPlannedDays * 86_400_000;
			const startedMs = fresh.vacationFreeze.startedAt
				? new Date(fresh.vacationFreeze.startedAt).getTime()
				: now.getTime();
			const rawElapsedMs = Math.max(0, now.getTime() - startedMs);
			const frozenDurationMs = Math.min(maxAllowedMs, rawElapsedMs);
			const frozenDays = Math.round(frozenDurationMs / 86_400_000);

			if (frozenDurationMs > 60_000) {
				const cards = await duroDb.srsCards.toArray();
				const updatedCards = cards
					.filter((c) => !c.deletedAt && c.state !== 0)
					.map((c) => ({
						...c,
						dueAt: new Date(new Date(c.dueAt).getTime() + frozenDurationMs).toISOString(),
						pendingFreezeOffsetMs: (c.pendingFreezeOffsetMs ?? 0) + frozenDurationMs,
						updatedAt: nowIso,
						syncedAt: null,
						syncPending: 1 as const
					}));
				if (updatedCards.length > 0) {
					await duroDb.srsCards.bulkPut(updatedCards);
				}

				const ghosts = await duroDb.ghostReviews.where('status').equals('active').toArray();
				if (ghosts.length > 0) {
					await duroDb.ghostReviews.bulkPut(
						ghosts.map((g) => ({
							...g,
							dueAt: new Date(new Date(g.dueAt).getTime() + frozenDurationMs).toISOString(),
							updatedAt: nowIso,
							syncedAt: null,
							syncPending: 1 as const
						}))
					);
				}
			}

			const nextSettings: UserUnifiedSettings = {
				...fresh,
				updatedAt: nowIso,
				syncedAt: null,
				syncPending: 1,
				vacationFreeze: {
					isActive: false,
					startedAt: null,
					plannedEndAt: null,
					plannedDays: clampedPlannedDays,
					accumulatedFreezeDays: fresh.vacationFreeze.accumulatedFreezeDays + frozenDays,
					freezeOffsetMs: fresh.vacationFreeze.freezeOffsetMs + frozenDurationMs,
					graceStudyDateLocal: formatLocalDate(now)
				}
			};
			await duroDb.userSettings.put(nextSettings);
			return nextSettings;
		}
	);
}

export async function applyBacklogRescueStrategy(
	strategy: 'retrievability_7d' | 'safe_postpone' | 'micro_restart'
): Promise<{ affectedCount: number; messageVi: string }> {
	if (!hasIndexedDb()) {
		return { affectedCount: 0, messageVi: 'Chưa có dữ liệu tồn đọng.' };
	}

	const now = new Date();
	const nowMs = now.getTime();
	const nowIso = now.toISOString();
	const day = 86_400_000;

	const allCards = await duroDb.srsCards.toArray();
	const overdueCards = allCards.filter(
		(c) => !c.deletedAt && !c.isSuspended && c.state !== 0 && new Date(c.dueAt).getTime() <= nowMs
	);

	if (strategy === 'retrievability_7d') {
		const ranked = [...overdueCards].sort(
			(a, b) => computeBacklogRescueScore(b, now) - computeBacklogRescueScore(a, now)
		);
		const dailyCap = 18;
		let rescheduled = 0;

		await duroDb.transaction('rw', [duroDb.srsCards, duroDb.userSettings], async () => {
			for (let idx = 0; idx < ranked.length; idx++) {
				const dayBucket = Math.min(6, Math.floor(idx / dailyCap));
				if (dayBucket === 0) continue;
				const card = ranked[idx]!;
				const nextDue = new Date(nowMs + dayBucket * day).toISOString();
				await duroDb.srsCards.update(card.id, {
					dueAt: nextDue,
					updatedAt: nowIso,
					syncedAt: null,
					syncPending: 1
				});
				rescheduled++;
			}
			await updateUserSettings({ backlogRescueMode: 'retrievability_7d' });
		});

		return {
			affectedCount: ranked.length,
			messageVi: `Đã kích hoạt San tải Thông minh 7 ngày: ưu tiên ${Math.min(dailyCap, ranked.length)} thẻ ở vùng cứu vãn R ≈ 65%–89% hôm nay, rải mượt ${rescheduled} thẻ còn lại và tạm khóa thẻ mới.`
		};
	}

	if (strategy === 'safe_postpone') {
		const matureOverdue = overdueCards.filter((c) => c.stability >= 21);
		await duroDb.transaction('rw', [duroDb.srsCards, duroDb.userSettings], async () => {
			for (let idx = 0; idx < matureOverdue.length; idx++) {
				const card = matureOverdue[idx]!;
				const offsetDays = 3 + (idx % 10);
				await duroDb.srsCards.update(card.id, {
					dueAt: new Date(nowMs + offsetDays * day).toISOString(),
					updatedAt: nowIso,
					syncedAt: null,
					syncPending: 1
				});
			}
			await updateUserSettings({ backlogRescueMode: 'safe_postpone' });
		});

		return {
			affectedCount: matureOverdue.length,
			messageVi: `Đã giãn lịch êm ái ${matureOverdue.length} thẻ bền vững (S ≥ 21 ngày) sang 10 ngày tới, chỉ giữ lại các thẻ trí nhớ mỏng cần cứu ngay.`
		};
	}

	const sortedByFamiliarity = [...overdueCards].sort(
		(a, b) => computeRetrievability(b, now) - computeRetrievability(a, now)
	);
	const deferred = sortedByFamiliarity.slice(10);
	await duroDb.transaction('rw', [duroDb.srsCards, duroDb.userSettings], async () => {
		for (let idx = 0; idx < deferred.length; idx++) {
			const card = deferred[idx]!;
			const offsetDays = 1 + Math.floor(idx / 15);
			await duroDb.srsCards.update(card.id, {
				dueAt: new Date(nowMs + offsetDays * day).toISOString(),
				updatedAt: nowIso,
				syncedAt: null,
				syncPending: 1
			});
		}
		await updateUserSettings({ backlogRescueMode: 'micro_restart' });
	});

	return {
		affectedCount: Math.min(10, sortedByFamiliarity.length),
		messageVi: `Phiên Khởi động lại 5 Phút sẵn sàng: chỉ giữ ${Math.min(10, sortedByFamiliarity.length)} thẻ quen thuộc nhất hôm nay để bạn lấy lại đà nhẹ nhàng!`
	};
}

// =============================================================================
// 2-Tier Notebook (StudyFolder) & Card Management Helpers
// =============================================================================

async function validateAndResolveParentFolderId(
	rawParentId: string | null | undefined,
	selfFolderId?: string
): Promise<string | null> {
	const cleanParentId = typeof rawParentId === 'string' ? rawParentId.trim() : '';
	if (!cleanParentId) return null;

	if (selfFolderId && cleanParentId === selfFolderId) {
		throw new Error('FOLDER_CYCLE_DETECTED: Sổ tay không thể tự trỏ làm thư mục cha của chính nó.');
	}

	if (!hasIndexedDb()) return cleanParentId;

	const parent = await duroDb.studyFolders.get(cleanParentId);
	if (!parent || parent.deletedAt) {
		throw new Error('PARENT_FOLDER_NOT_FOUND: Thư mục cha không tồn tại hoặc đã bị xóa.');
	}

	if (parent.parentFolderId !== null) {
		throw new Error(
			'MAX_FOLDER_DEPTH_EXCEEDED: Sổ tay Duro chỉ hỗ trợ tối đa 2 tầng thư mục (Thư mục gốc → Thư mục con).'
		);
	}

	if (selfFolderId) {
		const existingChildren = await duroDb.studyFolders
			.where('parentFolderId')
			.equals(selfFolderId)
			.toArray();
		if (existingChildren.some((c) => !c.deletedAt)) {
			throw new Error(
				'MAX_FOLDER_DEPTH_EXCEEDED: Không thể chuyển thư mục gốc đang chứa thư mục con xuống tầng 2.'
			);
		}
	}

	return parent.id;
}

export async function createStudyFolder(params: {
	name: string;
	description?: string;
	parentFolderId?: string | null;
	colorTag?: FolderColorTag;
	tags?: string[];
	icon?: string;
}): Promise<StudyFolder> {
	const nowIso = new Date().toISOString();
	if (!hasIndexedDb()) {
		const cleanParent = params.parentFolderId?.trim() || null;
		return {
			...makeSyncMeta(makeUuid(), nowIso),
			name: params.name.trim() || 'Sổ tay mới',
			description: params.description?.trim(),
			parentFolderId: cleanParent,
			parentFolderKey: cleanParent ?? '',
			icon: params.icon ?? 'FolderHeart',
			colorTag: params.colorTag ?? 'honey',
			tags: params.tags ?? [],
			isSystemDefault: false,
			sortOrder: 1
		};
	}

	return duroDb.transaction('rw', [duroDb.studyFolders], async () => {
		const resolvedParentId = await validateAndResolveParentFolderId(params.parentFolderId);
		const count = await duroDb.studyFolders.count();
		const folder: StudyFolder = {
			...makeSyncMeta(makeUuid(), nowIso),
			name: params.name.trim() || 'Sổ tay mới',
			description: params.description?.trim(),
			parentFolderId: resolvedParentId,
			parentFolderKey: resolvedParentId ?? '',
			icon: params.icon ?? 'FolderHeart',
			colorTag: params.colorTag ?? 'honey',
			tags: params.tags ?? [],
			isSystemDefault: false,
			sortOrder: count + 1
		};
		await duroDb.studyFolders.add(folder);
		return folder;
	});
}

export async function updateStudyFolder(
	folderId: string,
	patch: Partial<
		Pick<StudyFolder, 'name' | 'description' | 'parentFolderId' | 'colorTag' | 'tags'>
	>
): Promise<void> {
	if (!hasIndexedDb()) return;
	await duroDb.transaction('rw', [duroDb.studyFolders], async () => {
		const existing = await duroDb.studyFolders.get(folderId);
		if (!existing) return;

		const nextParentId =
			'parentFolderId' in patch
				? await validateAndResolveParentFolderId(patch.parentFolderId, folderId)
				: existing.parentFolderId;

		await duroDb.studyFolders.update(folderId, {
			...patch,
			...(patch.name !== undefined ? { name: patch.name.trim() || existing.name } : {}),
			parentFolderId: nextParentId,
			parentFolderKey: nextParentId ?? '',
			updatedAt: new Date().toISOString(),
			syncedAt: null,
			syncPending: 1,
			version: existing.version + 1
		});
	});
}

export async function deleteStudyFolder(folderId: string): Promise<void> {
	if (!hasIndexedDb() || folderId === SYSTEM_DEFAULT_FOLDER_ID) return;
	const nowIso = new Date().toISOString();

	await duroDb.transaction('rw', [duroDb.studyFolders, duroDb.srsCards], async () => {
		const folder = await duroDb.studyFolders.get(folderId);
		if (!folder || folder.isSystemDefault) return;

		const children = await duroDb.studyFolders.where('parentFolderId').equals(folderId).toArray();
		for (const child of children) {
			await duroDb.studyFolders.update(child.id, {
				parentFolderId: null,
				parentFolderKey: '',
				updatedAt: nowIso,
				syncedAt: null,
				syncPending: 1
			});
		}

		const cardsInFolder = await duroDb.srsCards.where('folderIds').equals(folderId).toArray();
		for (const c of cardsInFolder) {
			const remaining = c.folderIds.filter((id) => id !== folderId);
			await duroDb.srsCards.update(c.id, {
				folderIds: remaining.length > 0 ? remaining : [SYSTEM_DEFAULT_FOLDER_ID],
				updatedAt: nowIso,
				syncedAt: null,
				syncPending: 1
			});
		}

		await duroDb.studyFolders.update(folderId, {
			deletedAt: nowIso,
			activeNum: 0,
			updatedAt: nowIso,
			syncedAt: null,
			syncPending: 1
		});
	});
}

export async function updateSrsCardMetadata(
	cardId: string,
	patch: Partial<
		Pick<
			SrsCard,
			| 'headword'
			| 'reading'
			| 'meaningVi'
			| 'sinoVi'
			| 'jlptLevel'
			| 'tags'
			| 'folderIds'
			| 'isSuspended'
			| 'personalMnemonicVi'
		>
	>
): Promise<void> {
	if (!hasIndexedDb()) return;
	const card = await duroDb.srsCards.get(cardId);
	if (!card) return;
	const nextSuspended = patch.isSuspended ?? card.isSuspended;
	await duroDb.srsCards.update(cardId, {
		...patch,
		suspendedNum: nextSuspended ? 1 : 0,
		updatedAt: new Date().toISOString(),
		syncedAt: null,
		syncPending: 1,
		version: card.version + 1
	});
}

export async function deleteSrsCard(cardId: string): Promise<void> {
	if (!hasIndexedDb()) return;
	const nowIso = new Date().toISOString();
	await duroDb.transaction('rw', [duroDb.srsCards, duroDb.ghostReviews], async () => {
		await duroDb.srsCards.update(cardId, {
			deletedAt: nowIso,
			activeNum: 0,
			updatedAt: nowIso,
			syncedAt: null,
			syncPending: 1
		});
		const ghosts = await duroDb.ghostReviews.where('parentCardId').equals(cardId).toArray();
		for (const g of ghosts) {
			await duroDb.ghostReviews.update(g.id, {
				status: 'dismissed',
				updatedAt: nowIso,
				syncedAt: null,
				syncPending: 1
			});
		}
	});
}

const UI_PREFS_STORAGE_KEY = 'duro:ui-prefs:v1';

function readLocalStorageUiPrefsOverlay(): Partial<SyncedUIPrefsRecord> {
	if (typeof localStorage === 'undefined') return {};
	try {
		const raw = localStorage.getItem(UI_PREFS_STORAGE_KEY);
		if (!raw) return {};
		const parsed = JSON.parse(raw) as Record<string, unknown>;
		const overlay: Partial<SyncedUIPrefsRecord> = {};
		if (typeof parsed.furigana === 'boolean') overlay.furigana = parsed.furigana;
		if (typeof parsed.hanViet === 'boolean') overlay.hanViet = parsed.hanViet;
		if (typeof parsed.pitchAccent === 'boolean') overlay.pitchAccent = parsed.pitchAccent;
		if (typeof parsed.quickLookup === 'boolean') overlay.quickLookup = parsed.quickLookup;
		if (typeof parsed.sidebarCollapsed === 'boolean') {
			overlay.sidebarCollapsed = parsed.sidebarCollapsed;
		}
		if (typeof parsed.ttsRate === 'number' && Number.isFinite(parsed.ttsRate)) {
			overlay.ttsRate = parsed.ttsRate;
		}
		if (typeof parsed.ttsVoiceURI === 'string' || parsed.ttsVoiceURI === null) {
			overlay.ttsVoiceURI = parsed.ttsVoiceURI;
		}
		if (parsed.gradingProfile === 'lenient' || parsed.gradingProfile === 'strict') {
			overlay.gradingProfile = parsed.gradingProfile;
		}
		return overlay;
	} catch {
		return {};
	}
}

function persistLocalStorageUiPrefsFromRecord(prefs: SyncedUIPrefsRecord): void {
	if (typeof localStorage === 'undefined') return;
	try {
		const existingRaw = localStorage.getItem(UI_PREFS_STORAGE_KEY);
		const existing = existingRaw ? (JSON.parse(existingRaw) as Record<string, unknown>) : {};
		const next = {
			furigana: prefs.furigana ?? existing.furigana ?? true,
			hanViet: prefs.hanViet ?? existing.hanViet ?? true,
			pitchAccent: prefs.pitchAccent ?? existing.pitchAccent ?? true,
			quickLookup: prefs.quickLookup ?? existing.quickLookup ?? true,
			sidebarCollapsed: prefs.sidebarCollapsed ?? existing.sidebarCollapsed ?? false,
			targetJlpt: prefs.targetJlptLevel ?? existing.targetJlpt ?? 'N3',
			ttsRate: prefs.ttsRate ?? existing.ttsRate ?? 1.0,
			ttsVoiceURI:
				prefs.ttsVoiceURI !== undefined ? prefs.ttsVoiceURI : (existing.ttsVoiceURI ?? null),
			fsrsRetention:
				prefs.desiredRetention === 0.85 ||
				prefs.desiredRetention === 0.9 ||
				prefs.desiredRetention === 0.93
					? prefs.desiredRetention
					: (existing.fsrsRetention ?? 0.9),
			gradingProfile: prefs.gradingProfile ?? existing.gradingProfile ?? 'lenient'
		};
		localStorage.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(next));
	} catch {
		// Ignore storage quota or private mode restrictions
	}
}

export function createEmptyStudyDatasetSnapshot(): StudyDatasetSnapshot {
	return {
		srsCards: [],
		notebooks: [],
		notebookItems: [],
		kanjiCopyLogs: [],
		examAttempts: [],
		dailyStats: [],
		uiPrefs: null,
		srsReviewLogs: [],
		ghostReviews: [],
		errorBank: [],
		readingProgress: [],
		aiConversations: [],
		searchHistory: []
	};
}

function getStudyTables(targetDb: DuroDatabase) {
	return [
		targetDb.studyFolders,
		targetDb.itemNotes,
		targetDb.srsCards,
		targetDb.srsReviewLogs,
		targetDb.ghostReviews,
		targetDb.errorBank,
		targetDb.dailySessions,
		targetDb.kanjiCopybookSessions,
		targetDb.jlptExamAttempts,
		targetDb.readingProgress,
		targetDb.aiConversations,
		targetDb.searchHistory,
		targetDb.userSettings
	] as const;
}

/**
 * Atomically captures all 13 active study/settings tables into a plain cloneable snapshot
 * without touching the 4 Local Auth Vault tables.
 */
export async function captureActiveWorkspaceSnapshot(
	options: {
		uiPrefsOverlay?: Partial<SyncedUIPrefsRecord>;
		targetDatabase?: DuroDatabase;
	} = {}
): Promise<StudyDatasetSnapshot> {
	if (!hasIndexedDb()) return createEmptyStudyDatasetSnapshot();
	const targetDb = options.targetDatabase ?? duroDb;
	const localOverlay = readLocalStorageUiPrefsOverlay();

	const snapshot = await targetDb.transaction('r', getStudyTables(targetDb), async () => {
		const [
			notebooks,
			notebookItems,
			srsCards,
			srsReviewLogs,
			ghostReviews,
			errorBank,
			dailyStats,
			kanjiCopyLogs,
			examAttempts,
			readingProgress,
			aiConversations,
			searchHistory,
			settingsRow
		] = await Promise.all([
			targetDb.studyFolders.toArray(),
			targetDb.itemNotes.toArray(),
			targetDb.srsCards.toArray(),
			targetDb.srsReviewLogs.toArray(),
			targetDb.ghostReviews.toArray(),
			targetDb.errorBank.toArray(),
			targetDb.dailySessions.toArray(),
			targetDb.kanjiCopybookSessions.toArray(),
			targetDb.jlptExamAttempts.toArray(),
			targetDb.readingProgress.toArray(),
			targetDb.aiConversations.toArray(),
			targetDb.searchHistory.toArray(),
			targetDb.userSettings.get('default')
		]);

		const uiPrefs: SyncedUIPrefsRecord | null = settingsRow
			? {
					...settingsRow,
					...localOverlay,
					...options.uiPrefsOverlay
				}
			: null;

		return {
			srsCards,
			notebooks,
			notebookItems,
			kanjiCopyLogs,
			examAttempts,
			dailyStats,
			uiPrefs,
			srsReviewLogs,
			ghostReviews,
			errorBank,
			readingProgress,
			aiConversations,
			searchHistory
		};
	});

	return toPlainCloneable(snapshot);
}

/**
 * Atomically replaces the 13 study/settings tables with an isolated user dataset while
 * keeping the 4 Local Auth Vault tables (`localAccounts`, `localVaultSessions`,
 * `localAccountSnapshots`, `localAuditLogs`) 100% untouched.
 */
export async function replaceActiveWorkspaceWithDataset(
	rawDataset: StudyDatasetSnapshot,
	options: {
		ownerUserId?: string | null;
		displayName?: string;
		targetJlptLevel?: UserUnifiedSettings['targetJlptLevel'];
		syncedAt?: string | null;
		targetDatabase?: DuroDatabase;
	} = {}
): Promise<void> {
	if (!hasIndexedDb()) return;
	const targetDb = options.targetDatabase ?? duroDb;
	const dataset = toPlainCloneable(rawDataset);
	const nowIso = new Date().toISOString();
	const hasOwnerOverride = 'ownerUserId' in options;
	const ownerUserId = options.ownerUserId ?? null;
	const hasSyncedOverride = 'syncedAt' in options;

	const stampMeta = <T extends { userId?: string | null; syncedAt?: string | null }>(
		items: T[]
	): T[] =>
		items.map((item) => ({
			...item,
			...(hasOwnerOverride ? { userId: ownerUserId } : {}),
			...(hasSyncedOverride ? { syncedAt: options.syncedAt ?? null } : {})
		}));

	const baseSettings = dataset.uiPrefs
		? { ...createDefaultUserSettings(nowIso), ...dataset.uiPrefs }
		: {
				...createDefaultUserSettings(nowIso),
				streakDays: 0,
				lastStudyDateLocal: null
			};

	const resolvedSettings: SyncedUIPrefsRecord = toPlainCloneable({
		...baseSettings,
		id: 'default',
		userId: hasOwnerOverride ? ownerUserId : (baseSettings.userId ?? null),
		displayName: options.displayName?.trim() || baseSettings.displayName || 'Học viên Duro',
		targetJlptLevel: options.targetJlptLevel ?? baseSettings.targetJlptLevel ?? 'N3',
		...(hasSyncedOverride ? { syncedAt: options.syncedAt ?? null } : {})
	});

	const stampedNotebooks = stampMeta(dataset.notebooks ?? []);
	if (!stampedNotebooks.some((f) => f.id === SYSTEM_DEFAULT_FOLDER_ID)) {
		stampedNotebooks.unshift({
			...makeSyncMeta(SYSTEM_DEFAULT_FOLDER_ID, nowIso),
			userId: hasOwnerOverride ? ownerUserId : null,
			syncedAt: hasSyncedOverride ? (options.syncedAt ?? null) : null,
			name: 'Sổ tay Cốt lõi N5–N3',
			description: 'Từ vựng, Kanji và Ngữ pháp trọng tâm đang ôn luyện mỗi ngày',
			parentFolderId: null,
			parentFolderKey: '',
			icon: 'BookMarked',
			colorTag: 'honey',
			tags: ['JLPT', 'Cốt lõi'],
			isSystemDefault: true,
			sortOrder: 1
		});
	}

	const stampedCards = stampMeta(dataset.srsCards ?? []);
	const stampedNotes = stampMeta(dataset.notebookItems ?? []);
	const stampedReviews = stampMeta(dataset.srsReviewLogs ?? []);
	const stampedGhosts = stampMeta(dataset.ghostReviews ?? []);
	const stampedErrors = stampMeta(dataset.errorBank ?? []);
	const stampedDaily = stampMeta(dataset.dailyStats ?? []);
	const stampedKanji = stampMeta(dataset.kanjiCopyLogs ?? []);
	const stampedExams = stampMeta(dataset.examAttempts ?? []);
	const stampedReading = stampMeta(dataset.readingProgress ?? []);
	const stampedAi = stampMeta(dataset.aiConversations ?? []);
	const cleanSearch = toPlainCloneable(dataset.searchHistory ?? []);

	suppressWorkspaceMutationDepth += 1;
	try {
		const studyTables = getStudyTables(targetDb);
		await targetDb.transaction('rw', studyTables, async () => {
			await Promise.all(studyTables.map((table) => table.clear()));

			const settingsToStore: UserUnifiedSettings = {
				id: 'default',
				userId: resolvedSettings.userId ?? null,
				displayName: resolvedSettings.displayName,
				targetJlptLevel: resolvedSettings.targetJlptLevel,
				dailyHabitMinutes: resolvedSettings.dailyHabitMinutes,
				dailyCardTarget: resolvedSettings.dailyCardTarget,
				desiredRetention: resolvedSettings.desiredRetention,
				fsrsWeights: resolvedSettings.fsrsWeights,
				maxNewItemsPerDay: resolvedSettings.maxNewItemsPerDay,
				ghostMode: resolvedSettings.ghostMode,
				maxActiveGhosts: resolvedSettings.maxActiveGhosts,
				streakDays: resolvedSettings.streakDays,
				lastStudyDateLocal: resolvedSettings.lastStudyDateLocal,
				vacationFreeze: resolvedSettings.vacationFreeze,
				backlogRescueMode: resolvedSettings.backlogRescueMode,
				silentCommuteMode: resolvedSettings.silentCommuteMode,
				typingFallbackForKanji: resolvedSettings.typingFallbackForKanji,
				createdAt: resolvedSettings.createdAt ?? nowIso,
				updatedAt: resolvedSettings.updatedAt ?? nowIso,
				syncedAt: resolvedSettings.syncedAt ?? null,
				deletedAt: null,
				version: resolvedSettings.version ?? 1,
				activeNum: 1,
				syncPending: resolvedSettings.syncedAt ? 0 : 1
			};

			await targetDb.userSettings.put(settingsToStore);
			if (stampedNotebooks.length > 0) await targetDb.studyFolders.bulkPut(stampedNotebooks);
			if (stampedNotes.length > 0) await targetDb.itemNotes.bulkPut(stampedNotes);
			if (stampedCards.length > 0) await targetDb.srsCards.bulkPut(stampedCards);
			if (stampedReviews.length > 0) await targetDb.srsReviewLogs.bulkPut(stampedReviews);
			if (stampedGhosts.length > 0) await targetDb.ghostReviews.bulkPut(stampedGhosts);
			if (stampedErrors.length > 0) await targetDb.errorBank.bulkPut(stampedErrors);
			if (stampedDaily.length > 0) await targetDb.dailySessions.bulkPut(stampedDaily);
			if (stampedKanji.length > 0) await targetDb.kanjiCopybookSessions.bulkPut(stampedKanji);
			if (stampedExams.length > 0) await targetDb.jlptExamAttempts.bulkPut(stampedExams);
			if (stampedReading.length > 0) await targetDb.readingProgress.bulkPut(stampedReading);
			if (stampedAi.length > 0) await targetDb.aiConversations.bulkPut(stampedAi);
			if (cleanSearch.length > 0) await targetDb.searchHistory.bulkPut(cleanSearch);
		});

		persistLocalStorageUiPrefsFromRecord(resolvedSettings);
	} finally {
		suppressWorkspaceMutationDepth = Math.max(0, suppressWorkspaceMutationDepth - 1);
	}
}

/**
 * Atomically wipes active study tables after Logout into a clean 0-card Guest workspace
 * (`userSettings.get('default')` present with `userId: null`, `streakDays: 0`) so:
 * 1) `ensureInitialDemoStudyData()` does NOT re-inject 13 demo cards after logout, and
 * 2) Logging into User B immediately afterward starts with 0 guest data (0% leakage from User A).
 */
export async function resetActiveWorkspaceToCleanGuest(
	options: {
		now?: Date;
		targetDatabase?: DuroDatabase;
	} = {}
): Promise<void> {
	if (!hasIndexedDb()) return;
	const targetDb = options.targetDatabase ?? duroDb;
	const nowIso = (options.now ?? new Date()).toISOString();

	const cleanGuestSettings: UserUnifiedSettings = {
		...createDefaultUserSettings(nowIso),
		id: 'default',
		userId: null,
		displayName: 'Học viên Duro',
		targetJlptLevel: 'N3',
		streakDays: 0,
		lastStudyDateLocal: null,
		createdAt: nowIso,
		updatedAt: nowIso,
		syncedAt: null,
		deletedAt: null,
		version: 1,
		activeNum: 1,
		syncPending: 1
	};

	const defaultFolder: StudyFolder = {
		...makeSyncMeta(SYSTEM_DEFAULT_FOLDER_ID, nowIso),
		userId: null,
		name: 'Sổ tay Cốt lõi N5–N3',
		description: 'Từ vựng, Kanji và Ngữ pháp trọng tâm đang ôn luyện mỗi ngày',
		parentFolderId: null,
		parentFolderKey: '',
		icon: 'BookMarked',
		colorTag: 'honey',
		tags: ['JLPT', 'Cốt lõi'],
		isSystemDefault: true,
		sortOrder: 1
	};

	suppressWorkspaceMutationDepth += 1;
	try {
		const studyTables = getStudyTables(targetDb);
		await targetDb.transaction('rw', studyTables, async () => {
			await Promise.all(studyTables.map((table) => table.clear()));
			await targetDb.userSettings.put(cleanGuestSettings);
			await targetDb.studyFolders.put(defaultFolder);
		});
		persistLocalStorageUiPrefsFromRecord(cleanGuestSettings);
	} finally {
		suppressWorkspaceMutationDepth = Math.max(0, suppressWorkspaceMutationDepth - 1);
	}
}

export async function clearAllStudyDataForTesting(): Promise<void> {
	if (!hasIndexedDb()) return;
	seedInFlight = null;
	suppressWorkspaceMutationDepth += 1;
	try {
		await Promise.all(duroDb.tables.map((t) => t.clear()));
	} finally {
		suppressWorkspaceMutationDepth = Math.max(0, suppressWorkspaceMutationDepth - 1);
	}
}
