import { browser } from '$app/environment';
import { liveQuery, type Table } from 'dexie';
import { createSubscriber } from 'svelte/reactivity';
import { duroDb } from '$db/duro-db';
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
	isBookmarked: boolean | number;
	lastSentenceIndex?: number;
	scrollPercent?: number;
	progressPct?: number;
	createdAt?: string;
	updatedAt: string;
	syncedAt?: string | null;
	deletedAt?: string | null;
	version?: number;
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
		isBookmarked: Boolean(raw.isBookmarked),
		lastSentenceIndex: typeof raw.lastSentenceIndex === 'number' ? raw.lastSentenceIndex : 0,
		progressPct: Math.min(100, Math.max(0, Math.round(rawPct))),
		updatedAt: raw.updatedAt
	};
}

/**
 * Svelte 5 Reactive Subscription kết nối trực tiếp bảng `duroDb.readingProgress` qua `Dexie.liveQuery`.
 * An toàn tuyệt đối với SSR (trả về `{}` trên server, tự hủy subscription khi unmount trên browser).
 */
export function createReadingProgressMapLive(): {
	readonly current: Record<string, ReadingProgressView>;
	readonly isLoading: boolean;
} {
	let mapState = $state.raw<Record<string, ReadingProgressView>>({});
	let loading = $state(browser);

	const subscribe = createSubscriber((update) => {
		if (!browser) return () => {};
		const table = getReadingTable();
		const sub = liveQuery(async () => {
			const rows = await table.toArray();
			const out: Record<string, ReadingProgressView> = {};
			for (const r of rows) {
				if (r && r.articleSlug && !r.deletedAt) {
					out[r.articleSlug] = normalizeRecord(r);
				}
			}
			return out;
		}).subscribe({
			next: (nextMap) => {
				mapState = nextMap;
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
 * Bật / Tắt đánh dấu sao "Đã lưu ⭐" cho một bài báo vào `duroDb.readingProgress`.
 */
export async function toggleArticleBookmark(articleSlug: string): Promise<boolean> {
	if (!browser) return false;
	const table = getReadingTable();
	const nowIso = nowIsoString();
	const existing = await findExistingBySlug(table, articleSlug);
	const nextBookmarked = existing ? !existing.isBookmarked : true;

	const nextRecord: RawReadingProgressRecord = {
		id: existing?.id ?? `reading:${articleSlug}`,
		userId: existing?.userId ?? null,
		articleSlug,
		status: existing?.status ?? 'unread',
		isBookmarked: nextBookmarked,
		lastSentenceIndex: existing?.lastSentenceIndex ?? 0,
		progressPct: existing?.progressPct ?? existing?.scrollPercent ?? 0,
		scrollPercent: existing?.scrollPercent ?? existing?.progressPct ?? 0,
		createdAt: existing?.createdAt ?? nowIso,
		updatedAt: nowIso,
		syncedAt: null,
		deletedAt: null,
		version: (existing?.version ?? 0) + 1
	};

	await table.put(nextRecord);
	return nextBookmarked;
}

/**
 * Cập nhật tiến độ đang đọc bài báo (chỉ số câu hiện tại & phần trăm hoàn thành).
 */
export async function updateArticleReadingProgress(params: {
	articleSlug: string;
	sentenceIndex: number;
	totalSentences: number;
	forceComplete?: boolean;
}): Promise<void> {
	if (!browser) return;
	const table = getReadingTable();
	const nowIso = nowIsoString();
	const existing = await findExistingBySlug(table, params.articleSlug);

	const safeTotal = Math.max(1, params.totalSentences);
	const computedPct = params.forceComplete
		? 100
		: Math.min(95, Math.max(15, Math.round(((params.sentenceIndex + 1) / safeTotal) * 100)));

	const prevPct = existing?.progressPct ?? existing?.scrollPercent ?? 0;
	const wasCompleted = existing?.status === 'completed';
	const finalCompleted = Boolean(params.forceComplete || wasCompleted);
	const finalPct = finalCompleted ? 100 : Math.max(prevPct, computedPct);

	const nextRecord: RawReadingProgressRecord = {
		id: existing?.id ?? `reading:${params.articleSlug}`,
		userId: existing?.userId ?? null,
		articleSlug: params.articleSlug,
		status: finalCompleted ? 'completed' : 'reading',
		isBookmarked: Boolean(existing?.isBookmarked),
		lastSentenceIndex: params.sentenceIndex,
		progressPct: finalPct,
		scrollPercent: finalPct,
		createdAt: existing?.createdAt ?? nowIso,
		updatedAt: nowIso,
		syncedAt: null,
		deletedAt: null,
		version: (existing?.version ?? 0) + 1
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
	if (!browser) return 'unread';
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
		isBookmarked: Boolean(existing?.isBookmarked),
		lastSentenceIndex:
			nextStatus === 'completed'
				? Math.max(0, totalSentences - 1)
				: (existing?.lastSentenceIndex ?? 0),
		progressPct: nextPct,
		scrollPercent: nextPct,
		createdAt: existing?.createdAt ?? nowIso,
		updatedAt: nowIso,
		syncedAt: null,
		deletedAt: null,
		version: (existing?.version ?? 0) + 1
	});

	return nextStatus;
}
