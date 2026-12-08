import { browser } from '$app/environment';
import { liveQuery, type Table } from 'dexie';
import { createSubscriber } from 'svelte/reactivity';
import { duroDb, hasIndexedDb, normalizeBookmarkedFlag } from '$db/duro-db';
import { nowIsoString } from './reading-data';

export type ReadingProgressStatus = 'unread' | 'reading' | 'completed';

export interface ReadingProgressView {
	id: string;
	articleSlug: string;
	status: ReadingProgressStatus;
	isBookmarked: boolean;
	lastSentenceIndex: number;
	progressPct: number;
	updatedAt: string;
}

interface RawReadingProgressRecord {
	id: string;
	userId?: string | null;
	articleSlug: string;
	status: 'unread' | 'reading' | 'in_progress' | 'completed' | string;
	isBookmarked: 0 | 1 | boolean | number;
	lastSentenceIndex?: number;
	scrollPct?: number;
	scrollPercent?: number;
	progressPct?: number;
	createdAt?: string;
	updatedAt: string;
	syncedAt?: string | null;
	deletedAt?: string | null;
	version?: number;
	activeNum?: 0 | 1;
	syncPending?: 0 | 1;
}

function getReadingTable(): Table<RawReadingProgressRecord, string> {
	return duroDb.readingProgress as unknown as Table<RawReadingProgressRecord, string>;
}

function normalizeStatus(raw: string | undefined): ReadingProgressStatus {
	if (raw === 'completed') return 'completed';
	if (raw === 'reading' || raw === 'in_progress') return 'reading';
	return 'unread';
}

function normalizeRecord(raw: RawReadingProgressRecord): ReadingProgressView {
	const status = normalizeStatus(raw.status);
	const rawPct =
		typeof raw.progressPct === 'number'
			? raw.progressPct
			: typeof raw.scrollPct === 'number'
				? raw.scrollPct
				: typeof raw.scrollPercent === 'number'
					? raw.scrollPercent
					: status === 'completed'
						? 100
						: status === 'reading'
							? 25
							: 0;
	return {
		id: raw.id,
		articleSlug: raw.articleSlug,
		status,
		isBookmarked: normalizeBookmarkedFlag(raw.isBookmarked) === 1,
		lastSentenceIndex: typeof raw.lastSentenceIndex === 'number' ? raw.lastSentenceIndex : 0,
		progressPct: Math.min(100, Math.max(0, Math.round(rawPct))),
		updatedAt: raw.updatedAt
	};
}

/**
 * Truy vấn danh sách bài báo đã đánh dấu sao qua chỉ mục số W3C IndexedDB `.where('isBookmarked').equals(1)`.
 */
export async function listBookmarkedReadingProgress(): Promise<ReadingProgressView[]> {
	if (!hasIndexedDb()) return [];
	const table = getReadingTable();
	const rows = await table.where('isBookmarked').equals(1).toArray();
	return rows
		.filter((r) => r && r.articleSlug && !r.deletedAt && r.activeNum !== 0)
		.map(normalizeRecord);
}

/**
 * Svelte 5 Reactive Subscription kết nối trực tiếp bảng `duroDb.readingProgress` qua `Dexie.liveQuery`.
 * An toàn tuyệt đối với SSR (trả về `{}` trên server, tự hủy subscription khi unmount trên browser).
 */
export function createReadingProgressMapLive(): {
	readonly current: Record<string, ReadingProgressView>;
	readonly bookmarkedSlugs: string[];
	readonly isLoading: boolean;
} {
	let mapState = $state.raw<Record<string, ReadingProgressView>>({});
	let bookmarkedSlugsState = $state.raw<string[]>([]);
	let loading = $state(browser);

	const subscribe = createSubscriber((update) => {
		if (!browser || !hasIndexedDb()) return () => {};
		const table = getReadingTable();
		const sub = liveQuery(async () => {
			const [rows, bookmarkedRows] = await Promise.all([
				table.toArray(),
				table.where('isBookmarked').equals(1).toArray()
			]);
			const out: Record<string, ReadingProgressView> = {};
			for (const r of rows) {
				if (r && r.articleSlug && !r.deletedAt && r.activeNum !== 0) {
					out[r.articleSlug] = normalizeRecord(r);
				}
			}
			const slugs = bookmarkedRows
				.filter((r) => r && r.articleSlug && !r.deletedAt && r.activeNum !== 0)
				.map((r) => r.articleSlug);
			return { out, slugs };
		}).subscribe({
			next: ({ out, slugs }) => {
				mapState = out;
				bookmarkedSlugsState = slugs;
				loading = false;
				update();
			},
			error: () => {
				loading = false;
				update();
			}
		});

		return () => sub.unsubscribe();
	});

	return {
		get current() {
			subscribe();
			return mapState;
		},
		get bookmarkedSlugs() {
			subscribe();
			return bookmarkedSlugsState;
		},
		get isLoading() {
			subscribe();
			return loading;
		}
	};
}

async function findExistingBySlug(
	table: Table<RawReadingProgressRecord, string>,
	articleSlug: string
): Promise<RawReadingProgressRecord | undefined> {
	try {
		const byIndex = await table.where('articleSlug').equals(articleSlug).first();
		if (byIndex) return byIndex;
	} catch {
		// Fallback full scan if index shape differs
	}
	const all = await table.toArray();
	return all.find((item) => item.articleSlug === articleSlug);
}

/**
 * Bật / Tắt đánh dấu sao "Đã lưu ⭐" cho một bài báo vào `duroDb.readingProgress` (lưu `0 | 1` chuẩn W3C IndexedDB).
 */
export async function toggleArticleBookmark(articleSlug: string): Promise<boolean> {
	if (!hasIndexedDb()) return false;
	const table = getReadingTable();
	const nowIso = nowIsoString();
	const existing = await findExistingBySlug(table, articleSlug);
	const wasBookmarked = normalizeBookmarkedFlag(existing?.isBookmarked) === 1;
	const nextBookmarkedFlag: 0 | 1 = wasBookmarked ? 0 : 1;
	const pct = existing?.progressPct ?? existing?.scrollPct ?? existing?.scrollPercent ?? 0;

	const nextRecord: RawReadingProgressRecord = {
		id: existing?.id ?? `reading:${articleSlug}`,
		userId: existing?.userId ?? null,
		articleSlug,
		status: existing?.status ?? 'unread',
		isBookmarked: nextBookmarkedFlag,
		lastSentenceIndex: existing?.lastSentenceIndex ?? 0,
		progressPct: pct,
		scrollPct: pct,
		scrollPercent: pct,
		createdAt: existing?.createdAt ?? nowIso,
		updatedAt: nowIso,
		syncedAt: null,
		deletedAt: null,
		version: (existing?.version ?? 0) + 1,
		activeNum: 1,
		syncPending: 1
	};

	await table.put(nextRecord);
	return nextBookmarkedFlag === 1;
}

/**
 * Cập nhật tiến độ đang đọc bài báo (chỉ số câu hiện tại & phần trăm hoàn thành).
 */
export async function updateArticleReadingProgress(params: {
	articleSlug: string;
	sentenceIndex: number;
	totalSentences: number;
	forceComplete?: boolean;
	onlyIfUnread?: boolean;
}): Promise<void> {
	if (!hasIndexedDb()) return;
	const table = getReadingTable();
	const nowIso = nowIsoString();
	const existing = await findExistingBySlug(table, params.articleSlug);

	if (
		params.onlyIfUnread &&
		existing &&
		!existing.deletedAt &&
		normalizeStatus(existing.status) !== 'unread'
	) {
		return;
	}

	const safeTotal = Math.max(1, params.totalSentences);
	const computedPct = params.forceComplete
		? 100
		: Math.min(95, Math.max(15, Math.round(((params.sentenceIndex + 1) / safeTotal) * 100)));

	const prevPct = existing?.progressPct ?? existing?.scrollPct ?? existing?.scrollPercent ?? 0;
	const wasCompleted = existing?.status === 'completed';
	const finalCompleted = Boolean(params.forceComplete || wasCompleted);
	const finalPct = finalCompleted ? 100 : Math.max(prevPct, computedPct);

	const nextRecord: RawReadingProgressRecord = {
		id: existing?.id ?? `reading:${params.articleSlug}`,
		userId: existing?.userId ?? null,
		articleSlug: params.articleSlug,
		status: finalCompleted ? 'completed' : 'reading',
		isBookmarked: normalizeBookmarkedFlag(existing?.isBookmarked),
		lastSentenceIndex: params.sentenceIndex,
		progressPct: finalPct,
		scrollPct: finalPct,
		scrollPercent: finalPct,
		createdAt: existing?.createdAt ?? nowIso,
		updatedAt: nowIso,
		syncedAt: null,
		deletedAt: null,
		version: (existing?.version ?? 0) + 1,
		activeNum: 1,
		syncPending: 1
	};

	await table.put(nextRecord);
}

/**
 * Chuyển đổi trạng thái Hoàn thành / Đang đọc thủ công cho người học.
 */
export async function toggleArticleCompleted(
	articleSlug: string,
	totalSentences: number
): Promise<ReadingProgressStatus> {
	if (!hasIndexedDb()) return 'unread';
	const table = getReadingTable();
	const nowIso = nowIsoString();
	const existing = await findExistingBySlug(table, articleSlug);
	const nextStatus: ReadingProgressStatus =
		existing?.status === 'completed' ? 'reading' : 'completed';
	const nextPct = nextStatus === 'completed' ? 100 : 50;

	await table.put({
		id: existing?.id ?? `reading:${articleSlug}`,
		userId: existing?.userId ?? null,
		articleSlug,
		status: nextStatus,
		isBookmarked: normalizeBookmarkedFlag(existing?.isBookmarked),
		lastSentenceIndex:
			nextStatus === 'completed'
				? Math.max(0, totalSentences - 1)
				: (existing?.lastSentenceIndex ?? 0),
		progressPct: nextPct,
		scrollPct: nextPct,
		scrollPercent: nextPct,
		createdAt: existing?.createdAt ?? nowIso,
		updatedAt: nowIso,
		syncedAt: null,
		deletedAt: null,
		version: (existing?.version ?? 0) + 1,
		activeNum: 1,
		syncPending: 1
	});

	return nextStatus;
}
