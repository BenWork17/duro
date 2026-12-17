import { base as appBase } from '$app/paths';
import { env } from '$env/dynamic/public';
import type {
	ConjugateRequest,
	ConjugateResponse,
	ConjugationForm,
	DeinflectionChain,
	DeinflectionStep,
	ExampleSentence,
	GrammarEntry,
	HealthStatusResponse,
	KanjiEntry,
	KanjiNameSuggestion,
	NameConvertResponse,
	NameSyllableMapping,
	OmniSuggestItem,
	PosGroup,
	ProblemDetail,
	Radical214,
	RubySegment,
	SearchDirection,
	SearchResponse,
	SearchTab,
	SuggestResponse,
	TokenInfo,
	TokenizeRequest,
	TokenizeResponse,
	VocabEntry
} from '$types/contracts';
import * as wanakana from 'wanakana';

const API_ORIGIN = (env.PUBLIC_API_BASE_URL ?? '').replace(/\/$/, '');

let authTokenGetter: (() => string | null) | null = null;
let deviceIdGetter: (() => string | null) | null = null;
let configVersionListener: ((version: number) => void) | null = null;

export function setApiAuthTokenGetter(getter: (() => string | null) | null): void {
	authTokenGetter = getter;
}

export function getApiAuthToken(): string | null {
	return authTokenGetter?.() ?? null;
}

export function setApiDeviceIdGetter(getter: (() => string | null) | null): void {
	deviceIdGetter = getter;
}

export function getApiDeviceId(): string | null {
	return deviceIdGetter?.() ?? null;
}

export function setApiConfigVersionListener(listener: ((version: number) => void) | null): void {
	configVersionListener = listener;
}

export function notifyApiConfigVersion(rawHeaderOrNumber: string | number | null | undefined): void {
	if (rawHeaderOrNumber === null || rawHeaderOrNumber === undefined) return;
	const parsed =
		typeof rawHeaderOrNumber === 'number'
			? rawHeaderOrNumber
			: Number.parseInt(String(rawHeaderOrNumber).trim(), 10);
	if (Number.isFinite(parsed) && parsed > 0) {
		try {
			configVersionListener?.(parsed);
		} catch {
			// Ignore listener errors
		}
	}
}

export function getApiOrigin(): string {
	return API_ORIGIN;
}

/**
 * Returns true when running on a static-only host (`*.github.io` without a configured
 * `PUBLIC_API_BASE_URL`), enabling 0-404 direct lookups against `/data/core-seed.json`.
 */
export function isStaticOnlyHost(): boolean {
	if (API_ORIGIN !== '') return false;
	if (typeof window !== 'undefined') {
		const host = (window.location?.hostname ?? '').toLowerCase();
		if (host.endsWith('.github.io')) {
			return true;
		}
	}
	return false;
}

function resolveStaticBasePath(): string {
	if (typeof appBase === 'string' && appBase.startsWith('/')) {
		return appBase.replace(/\/$/, '');
	}
	const viteBase = (import.meta.env?.BASE_URL ?? '').trim();
	if (viteBase.startsWith('/') && viteBase !== '/') {
		return viteBase.replace(/\/$/, '');
	}
	return '';
}

/**
 * Resolves a static asset path (e.g. `/data/core-seed.json`) safely across root builds,
 * GitHub Pages subpath builds (`BASE_PATH=/duro`), SSR, and Vitest.
 */
export function resolveStaticDataUrl(assetPath: string): string {
	const basePath = resolveStaticBasePath();
	const normalized = assetPath.startsWith('/') ? assetPath : `/${assetPath}`;
	return `${basePath}${normalized}`;
}

export type QueryParams = Record<string, string | number | boolean | string[] | undefined>;

export function buildApiUrl(path: string, params?: QueryParams): string {
	const normalizedPath = path.startsWith('/') ? path : `/${path}`;
	const base = `${API_ORIGIN}${normalizedPath}`;
	if (!params) return base;

	const qs = new URLSearchParams();
	for (const [key, val] of Object.entries(params)) {
		if (val === undefined || val === '') continue;
		if (Array.isArray(val)) {
			if (val.length > 0) qs.set(key, val.join(','));
		} else {
			qs.set(key, String(val));
		}
	}
	const query = qs.toString();
	return query ? `${base}?${query}` : base;
}

export class ApiClientError extends Error {
	readonly status: number;
	readonly problem?: ProblemDetail;

	constructor(message: string, status: number, problem?: ProblemDetail) {
		super(message);
		this.name = 'ApiClientError';
		this.status = status;
		this.problem = problem;
	}

	get code(): string | undefined {
		return this.problem?.code;
	}
}

export interface ApiRequestOptions {
	method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
	params?: QueryParams;
	body?: unknown;
	headers?: Record<string, string>;
	fetchFn?: typeof fetch;
	signal?: AbortSignal;
	includeAuth?: boolean;
	timeoutMs?: number;
}

const DEFAULT_API_TIMEOUT_MS = 15_000;

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
	const method = options.method ?? 'GET';
	const f = options.fetchFn ?? fetch;

	const headers: Record<string, string> = {
		Accept: 'application/json',
		...options.headers
	};

	if (options.body !== undefined && !headers['Content-Type']) {
		headers['Content-Type'] = 'application/json';
	}

	if (options.includeAuth !== false) {
		const token = authTokenGetter?.();
		if (token && !headers.Authorization) {
			headers.Authorization = `Bearer ${token}`;
		}
		const deviceId = deviceIdGetter?.();
		if (deviceId && !headers['X-Duro-Device-ID']) {
			headers['X-Duro-Device-ID'] = deviceId;
		}
	}

	const timeoutMs = options.timeoutMs ?? DEFAULT_API_TIMEOUT_MS;
	let timeoutController: AbortController | null = null;
	let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
	let externalAbortHandler: (() => void) | null = null;
	let effectiveSignal: AbortSignal | undefined = options.signal;

	if (timeoutMs > 0) {
		timeoutController = new AbortController();
		if (options.signal) {
			if (options.signal.aborted) {
				timeoutController.abort(options.signal.reason);
			} else {
				externalAbortHandler = () => timeoutController?.abort(options.signal?.reason);
				options.signal.addEventListener('abort', externalAbortHandler, { once: true });
			}
		}
		timeoutHandle = setTimeout(() => {
			timeoutController?.abort(new DOMException('Request timeout', 'TimeoutError'));
		}, timeoutMs);
		effectiveSignal = timeoutController.signal;
	}

	let res: Response;
	try {
		res = await f(buildApiUrl(path, options.params), {
			method,
			credentials: 'include',
			headers,
			body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
			signal: effectiveSignal
		});
	} finally {
		if (timeoutHandle !== null) clearTimeout(timeoutHandle);
		if (externalAbortHandler && options.signal) {
			options.signal.removeEventListener('abort', externalAbortHandler);
		}
	}

	const configVerHeader = res.headers?.get?.('X-Duro-Config-Version');
	if (configVerHeader) {
		notifyApiConfigVersion(configVerHeader);
	}

	const contentType = (res.headers?.get?.('content-type') ?? '').toLowerCase();
	const isJsonResponse = contentType === '' || contentType.includes('json');

	if (!res.ok) {
		let problem: ProblemDetail | undefined;
		if (isJsonResponse) {
			try {
				problem = (await res.json()) as ProblemDetail;
			} catch {
				// Ignore non-JSON error body
			}
		}
		const fallbackLabel =
			method === 'GET'
				? `Lỗi kết nối API (${res.status}): ${path}`
				: `Lỗi gửi yêu cầu API (${res.status}): ${path}`;
		throw new ApiClientError(problem?.detailVi ?? fallbackLabel, res.status, problem);
	}

	if (res.status === 204) {
		return undefined as T;
	}

	if (!isJsonResponse) {
		throw new ApiClientError(
			`Máy chủ trả về định dạng không phải JSON (${contentType || 'unknown'}) cho ${path}`,
			res.status
		);
	}

	return (await res.json()) as T;
}

export async function apiGet<T>(
	path: string,
	options: {
		params?: QueryParams;
		fetchFn?: typeof fetch;
		signal?: AbortSignal;
		timeoutMs?: number;
	} = {}
): Promise<T> {
	return apiRequest<T>(path, {
		method: 'GET',
		params: options.params,
		fetchFn: options.fetchFn,
		signal: options.signal,
		timeoutMs: options.timeoutMs
	});
}

export async function apiPost<T>(
	path: string,
	body: unknown,
	options: {
		params?: QueryParams;
		fetchFn?: typeof fetch;
		signal?: AbortSignal;
	} = {}
): Promise<T> {
	return apiRequest<T>(path, {
		method: 'POST',
		params: options.params,
		body,
		fetchFn: options.fetchFn,
		signal: options.signal
	});
}

export async function apiPatch<T>(
	path: string,
	body: unknown,
	options: {
		params?: QueryParams;
		fetchFn?: typeof fetch;
		signal?: AbortSignal;
	} = {}
): Promise<T> {
	return apiRequest<T>(path, {
		method: 'PATCH',
		params: options.params,
		body,
		fetchFn: options.fetchFn,
		signal: options.signal
	});
}

export async function apiDelete<T = { ok: boolean }>(
	path: string,
	options: {
		params?: QueryParams;
		body?: unknown;
		fetchFn?: typeof fetch;
		signal?: AbortSignal;
	} = {}
): Promise<T> {
	return apiRequest<T>(path, {
		method: 'DELETE',
		params: options.params,
		body: options.body,
		fetchFn: options.fetchFn,
		signal: options.signal
	});
}

// =============================================================================
// Vietnamese Folding & Open-License Local Fallback Corpus (Offline / SSR Safe)
// =============================================================================

export function foldVietnamese(input: string): string {
	return input
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/đ/g, 'd')
		.replace(/Đ/g, 'D')
		.toLowerCase()
		.trim();
}

export const FALLBACK_VOCAB: VocabEntry[] = [
	{
		id: 'vocab:benkyou',
		kanjiHeadword: '勉強',
		kanaReading: 'べんきょう',
		romaji: 'benkyou',
		rubyNotation: '[勉強]{べんきょう}',
		rubySegments: [{ t: '勉強', f: 'べんきょう' }],
		sinoVietnamese: 'MIỄN CƯỜNG',
		jlptLevel: 'N5',
		freqRank: 180,
		posGroup: 'suru',
		posLabelsVi: ['Danh từ', 'Động từ nhóm III (する)'],
		pitchAccents: [{ kana: 'べんきょう', dropAfterMora: 0, patternTag: 'heiban' }],
		sensesVi: [
			{
				index: 1,
				posTagsVi: ['Danh từ', 'Tha động từ する'],
				glossesVi: ['Học tập, sự học hành, nghiên cứu bài vở'],
				glossesEn: ['study', 'diligence'],
				usageNoteVi: 'Dùng cho việc tự học hoặc học kiến thức sách vở có ý thức rèn luyện.',
				examples: [
					{
						id: 'ex:benkyou-1',
						jpText: '毎日日本語を勉強しています。',
						jpRuby: '[毎日]{まいにち}[日本語]{にほんご}を[勉強]{べんきょう}しています。',
						viText: 'Ngày nào tôi cũng học tiếng Nhật.'
					},
					{
						id: 'ex:benkyou-2',
						jpText: '図書館で試験の勉強をする。',
						jpRuby: '[図書館]{としょかん}で[試験]{しけん}の[勉強]{べんきょう}をする。',
						viText: 'Ôn thi ở thư viện.'
					}
				]
			},
			{
				index: 2,
				posTagsVi: ['Danh từ'],
				glossesVi: ['Kinh nghiệm quý báu, bài học bổ ích (いい勉強になる)'],
				examples: [
					{
						id: 'ex:benkyou-3',
						jpRuby: '今回の失敗はとてもいい[勉強]{べんきょう}になりました。',
						viText: 'Thất bại lần này đã trở thành một bài học rất bổ ích.'
					}
				]
			},
			{
				index: 3,
				posTagsVi: ['Động từ する (Khẩu ngữ thương mại)'],
				glossesVi: ['Giảm giá, bớt giá ưu đãi cho khách hàng'],
				examples: [
					{
						id: 'ex:benkyou-4',
						jpRuby: 'もう[少]{すこ}し[勉強]{べんきょう}していただけませんか。',
						viText: 'Anh/chị có thể bớt giá thêm một chút nữa được không?'
					}
				]
			}
		],
		sensesJa: [
			'学問や技芸などを学ぶこと。精を出して努めること。',
			'将来のためになる経験をすること。「いい勉強になる」',
			'商人が商品の値段を安くして売ること。値引き。'
		],
		kanjiBreakdown: [
			{
				char: '勉',
				sinoVietnamese: 'MIỄN',
				meaningVi: 'Cố gắng, nỗ lực hết sức',
				jlptLevel: 'N4',
				strokeCount: 10
			},
			{
				char: '強',
				sinoVietnamese: 'CƯỜNG',
				meaningVi: 'Mạnh mẽ, bền bỉ',
				jlptLevel: 'N4',
				strokeCount: 11
			}
		],
		synonyms: [
			{
				entryId: 'vocab:manabu',
				headword: '学ぶ',
				kanaReading: 'まなぶ',
				sinoVietnamese: 'HỌC',
				shortGlossVi: 'Học hỏi sâu (tri thức, học thuật, kinh nghiệm sống)',
				relationNoteVi: 'Trang trọng và sâu sắc hơn 勉強する'
			},
			{
				entryId: 'vocab:narau',
				headword: '習う',
				kanaReading: 'ならう',
				sinoVietnamese: 'TẬP',
				shortGlossVi: 'Học kỹ năng từ thầy cô / người hướng dẫn',
				relationNoteVi: 'Cần có người dạy trực tiếp (như học đàn, bơi, thư pháp)'
			}
		],
		collocations: ['勉強になる', '勉強不足', '猛勉強する', '試験勉強']
	},
	{
		id: 'vocab:taberu',
		kanjiHeadword: '食べる',
		kanaReading: 'たべる',
		romaji: 'taberu',
		rubyNotation: '[食]{た}べる',
		rubySegments: [
			{ t: '食', f: 'た' },
			{ t: 'べる' }
		],
		sinoVietnamese: 'THỰC',
		jlptLevel: 'N5',
		freqRank: 95,
		posGroup: 'ichidan',
		posLabelsVi: ['Động từ nhóm II (Ichidan)', 'Tha động từ'],
		pitchAccents: [{ kana: 'たべる', dropAfterMora: 2, patternTag: 'nakadaka' }],
		sensesVi: [
			{
				index: 1,
				posTagsVi: ['Tha động từ nhóm II'],
				glossesVi: ['Ăn, dùng bữa'],
				glossesEn: ['to eat'],
				examples: [
					{
						id: 'ex:taberu-1',
						jpText: '朝ご飯をしっかり食べる。',
						jpRuby: '[朝]{あさ}ご[飯]{はん}をしっかり[食]{た}べる。',
						viText: 'Ăn bữa sáng đầy đủ.'
					}
				]
			},
			{
				index: 2,
				posTagsVi: ['Động từ nhóm II'],
				glossesVi: ['Kiếm sống, sinh nhai bằng nghề nghiệp'],
				examples: [
					{
						id: 'ex:taberu-2',
						jpRuby: 'デザインのお[仕事]{しごと}で[食]{た}べていく。',
						viText: 'Sống bằng nghề thiết kế.'
					}
				]
			}
		],
		sensesJa: ['食物をかんで飲み込む。食事をする。', '生計を立てる。暮らしていく。'],
		kanjiBreakdown: [
			{
				char: '食',
				sinoVietnamese: 'THỰC',
				meaningVi: 'Ăn uống, lương thực, bữa ăn',
				jlptLevel: 'N5',
				strokeCount: 9
			}
		],
		collocations: ['朝ご飯を食べる', '外で食べる', '食べていく', '食べ過ぎる']
	},
	{
		id: 'vocab:nihongo',
		kanjiHeadword: '日本語',
		kanaReading: 'にほんご',
		romaji: 'nihongo',
		rubyNotation: '[日本語]{にほんご}',
		rubySegments: [{ t: '日本語', f: 'にほんご' }],
		sinoVietnamese: 'NHẬT BẢN NGỮ',
		jlptLevel: 'N5',
		freqRank: 110,
		posGroup: 'noun',
		posLabelsVi: ['Danh từ'],
		pitchAccents: [{ kana: 'にほんご', dropAfterMora: 0, patternTag: 'heiban' }],
		sensesVi: [
			{
				index: 1,
				posTagsVi: ['Danh từ'],
				glossesVi: ['Tiếng Nhật, Nhật ngữ'],
				examples: [
					{
						id: 'ex:nihongo-1',
						jpRuby: '[日本語]{にほんご}の[発音]{はつおん}と[漢字]{かんじ}を[練習]{れんしゅう}する。',
						viText: 'Luyện phát âm và chữ Hán tiếng Nhật.'
					}
				]
			}
		],
		sensesJa: ['主として日本列島で使用されてきた言語。国語。'],
		kanjiBreakdown: [
			{ char: '日', sinoVietnamese: 'NHẬT', meaningVi: 'Mặt trời, ngày, Nhật Bản', jlptLevel: 'N5', strokeCount: 4 },
			{ char: '本', sinoVietnamese: 'BẢN', meaningVi: 'Gốc rễ, sách vở', jlptLevel: 'N5', strokeCount: 5 },
			{ char: '語', sinoVietnamese: 'NGỮ', meaningVi: 'Ngôn ngữ, từ ngữ', jlptLevel: 'N5', strokeCount: 14 }
		],
		collocations: ['日本語能力試験', '自然な日本語', '日本語で話す']
	},
	{
		id: 'vocab:nattoku',
		kanjiHeadword: '納得',
		kanaReading: 'なっとく',
		romaji: 'nattoku',
		rubyNotation: '[納得]{なっとく}',
		rubySegments: [{ t: '納得', f: 'なっとく' }],
		sinoVietnamese: 'NẠP ĐẮC',
		jlptLevel: 'N3',
		freqRank: 940,
		posGroup: 'suru',
		posLabelsVi: ['Danh từ', 'Động từ nhóm III (する)'],
		pitchAccents: [{ kana: 'なっとく', dropAfterMora: 0, patternTag: 'heiban' }],
		sensesVi: [
			{
				index: 1,
				posTagsVi: ['Danh từ', 'Động từ する'],
				glossesVi: ['Hiểu rõ và đồng tình, tâm phục khẩu phục, bị thuyết phục'],
				usageNoteVi: 'Không chỉ hiểu mặt logic (理解) mà còn chấp nhận từ trong lòng.',
				examples: [
					{
						id: 'ex:nattoku-1',
						jpRuby: '[彼]{かれ}の[説明]{せつめい}にはどうしても[納得]{なっとく}できない。',
						viText: 'Tôi dù thế nào cũng không thể đồng tình với lời giải thích của anh ấy.'
					}
				]
			}
		],
		sensesJa: ['他人の考えや行動などを十分に理解して得心すること。'],
		kanjiBreakdown: [
			{ char: '納', sinoVietnamese: 'NẠP', meaningVi: 'Thu nạp, nộp vào', jlptLevel: 'N3', strokeCount: 10 },
			{ char: '得', sinoVietnamese: 'ĐẮC', meaningVi: 'Đạt được, thu được', jlptLevel: 'N3', strokeCount: 11 }
		],
		collocations: ['納得がいく', '納得できない', '説明に納得する']
	},
	{
		id: 'vocab:akirameru',
		kanjiHeadword: '諦める',
		kanaReading: 'あきらめる',
		romaji: 'akirameru',
		rubyNotation: '[諦]{あきら}める',
		rubySegments: [
			{ t: '諦', f: 'あきら' },
			{ t: 'める' }
		],
		sinoVietnamese: 'ĐẾ',
		jlptLevel: 'N4',
		freqRank: 1120,
		posGroup: 'ichidan',
		posLabelsVi: ['Động từ nhóm II (Ichidan)', 'Tha động từ'],
		pitchAccents: [{ kana: 'あきらめる', dropAfterMora: 4, patternTag: 'nakadaka' }],
		sensesVi: [
			{
				index: 1,
				posTagsVi: ['Tha động từ nhóm II'],
				glossesVi: ['Từ bỏ, bỏ cuộc, dứt bỏ hy vọng'],
				examples: [
					{
						id: 'ex:akirameru-1',
						jpRuby: '[最後]{さいご}まで[夢]{ゆめ}を[諦]{あきら}めないでください。',
						viText: 'Xin đừng từ bỏ ước mơ cho đến phút cuối cùng.'
					}
				]
			}
		],
		sensesJa: ['見込みがない、しかたがないと思い切る。断念する。'],
		kanjiBreakdown: [
			{ char: '諦', sinoVietnamese: 'ĐẾ', meaningVi: 'Nhìn rõ sự thật, từ bỏ', jlptLevel: 'N2', strokeCount: 16 }
		],
		collocations: ['夢を諦める', '途中で諦める', '諦めが悪い']
	},
	{
		id: 'vocab:akeru',
		kanjiHeadword: '開ける',
		kanaReading: 'あける',
		romaji: 'akeru',
		rubyNotation: '[開]{あ}ける',
		rubySegments: [
			{ t: '開', f: 'あ' },
			{ t: 'ける' }
		],
		sinoVietnamese: 'KHAI',
		jlptLevel: 'N5',
		freqRank: 320,
		posGroup: 'ichidan',
		posLabelsVi: ['Động từ nhóm II (Ichidan)', 'Tha động từ'],
		pitchAccents: [{ kana: 'あける', dropAfterMora: 0, patternTag: 'heiban' }],
		transitivityPair: {
			entryId: 'vocab:aku',
			headword: '開く',
			kanaReading: 'あく',
			sinoVietnamese: 'KHAI',
			shortGlossVi: '(Tự động từ) Cửa/cửa sổ tự mở ra',
			relationNoteVi: 'ドアが開く (Cửa mở) ⇄ ドアを開ける (Mở cửa)'
		},
		sensesVi: [
			{
				index: 1,
				posTagsVi: ['Tha động từ nhóm II'],
				glossesVi: ['Mở ra (cửa, cửa sổ, nắp hộp, trang sách)'],
				examples: [
					{
						id: 'ex:akeru-1',
						jpRuby: '[少]{すこ}し[暑]{あつ}いので、[窓]{まど}を[開]{あ}けてもいいですか。',
						viText: 'Hơi nóng một chút nên tôi mở cửa sổ có được không?'
					}
				]
			}
		],
		sensesJa: ['閉じているものを開いた状態にする。隔てを取り除く。'],
		kanjiBreakdown: [
			{ char: '開', sinoVietnamese: 'KHAI', meaningVi: 'Mở ra, khai mở', jlptLevel: 'N5', strokeCount: 12 }
		],
		collocations: ['窓を開ける', 'ドアを開ける', '穴を開ける']
	}
];

export const FALLBACK_KANJI: KanjiEntry[] = [
	{
		char: '青',
		unicodeHex: '09752',
		sinoVietnamese: 'THANH',
		meaningVi: 'Màu xanh lam, xanh da trời, tươi trẻ',
		onyomi: ['セイ', 'ショウ'],
		kunyomi: ['あお', 'あお.い'],
		jlptLevel: 'N5',
		strokeCount: 8,
		freqRank: 274,
		radical: '青',
		radicalNumber: 174,
		radicalNameVi: 'Bộ Thanh (Xanh)',
		components: [
			{ part: '生', role: 'semantic', sinoVi: 'SINH', meaningVi: 'Cây cỏ sinh sôi nảy mầm' },
			{ part: '円/丹', role: 'semantic', sinoVi: 'ĐAN', meaningVi: 'Giếng khoáng chất màu xanh' }
		],
		phoneticFamily: {
			clusterId: 'phonetic:sei-ao',
			phoneticRoot: '青',
			rootSinoVi: 'THANH',
			primaryOnyomi: 'セイ',
			ruleSummaryVi: 'Quy luật vàng: Đuôi Hán Việt -ANH (THANH, TÌNH, TINH, THỈNH) đồng loạt chuyển sang âm On là セイ (SEI)!',
			siblingChars: ['清', '晴', '精', '請', '情']
		},
		mnemonicVi: 'Mầm cây (生) mọc lên bên miệng giếng trong vắt ánh lên sắc XANH (青 - THANH).',
		compoundsByReading: [
			{
				readingType: 'onyomi',
				reading: 'セイ',
				items: [
					{
						word: '青年',
						readingHira: 'せいねん',
						rubyNotation: '[青年]{せいねん}',
						sinoVietnamese: 'THANH NIÊN',
						meaningVi: 'Thanh niên, tuổi trẻ',
						jlptLevel: 'N3',
						clozePrompt: '[ ? ] 年'
					},
					{
						word: '青春',
						readingHira: 'せいしゅん',
						rubyNotation: '[青春]{せいしゅん}',
						sinoVietnamese: 'THANH XUÂN',
						meaningVi: 'Tuổi thanh xuân',
						jlptLevel: 'N2',
						clozePrompt: '[ ? ] 春'
					}
				]
			},
			{
				readingType: 'kunyomi',
				reading: 'あお / あおい',
				items: [
					{
						word: '青い',
						readingHira: 'あおい',
						rubyNotation: '[青]{あお}い',
						sinoVietnamese: 'THANH',
						meaningVi: 'Màu xanh da trời; còn non',
						jlptLevel: 'N5',
						clozePrompt: '[ ? ] い空'
					},
					{
						word: '青空',
						readingHira: 'あおぞら',
						rubyNotation: '[青空]{あおぞら}',
						sinoVietnamese: 'THANH KHÔNG',
						meaningVi: 'Bầu trời xanh trong',
						jlptLevel: 'N4',
						clozePrompt: '[ ? ] 空'
					}
				]
			}
		],
		confusableTwins: [
			{
				twinChar: '清',
				twinSinoVi: 'THANH',
				twinMeaningVi: 'Trong sạch, thanh khiết',
				distinctionTip: 'Thêm bộ Thủy (氵 - nước) ở bên trái -> dòng nước trong xanh (清).'
			},
			{
				twinChar: '晴',
				twinSinoVi: 'TÌNH',
				twinMeaningVi: 'Trời nắng quang đãng',
				distinctionTip: 'Thêm bộ Nhật (日 - mặt trời) ở bên trái -> mặt trời tỏa nắng giữa trời xanh (晴).'
			}
		]
	},
	{
		char: '勉',
		unicodeHex: '052c9',
		sinoVietnamese: 'MIỄN',
		meaningVi: 'Cố gắng, nỗ lực, chăm chỉ',
		onyomi: ['ベン'],
		kunyomi: ['つと.める'],
		jlptLevel: 'N4',
		strokeCount: 10,
		freqRank: 512,
		radical: '力',
		radicalNumber: 19,
		radicalNameVi: 'Bộ Lực (Sức mạnh)',
		components: [
			{ part: '免', role: 'phonetic', sinoVi: 'MIỄN', meaningVi: 'Gợi âm đọc ベン (MIỄN -> BEN)' },
			{ part: '力', role: 'radical', sinoVi: 'LỰC', meaningVi: 'Dồn sức lực cố gắng' }
		],
		mnemonicVi: 'Muốn tránh khỏi (免 - MIỄN) thất bại thì phải bỏ SỨC LỰC (力) ra nỗ lực học tập (勉).',
		compoundsByReading: [
			{
				readingType: 'onyomi',
				reading: 'ベン',
				items: [
					{
						word: '勉強',
						readingHira: 'べんきょう',
						rubyNotation: '[勉強]{べんきょう}',
						sinoVietnamese: 'MIỄN CƯỜNG',
						meaningVi: 'Học tập, nghiên cứu',
						jlptLevel: 'N5',
						clozePrompt: '[ ? ] 強'
					},
					{
						word: '勤勉',
						readingHira: 'きんべん',
						rubyNotation: '[勤勉]{きんべん}',
						sinoVietnamese: 'CẦN MIỄN',
						meaningVi: 'Chăm chỉ, cần cù',
						jlptLevel: 'N2',
						clozePrompt: '勤 [ ? ]'
					}
				]
			}
		],
		confusableTwins: [
			{
				twinChar: '免',
				twinSinoVi: 'MIỄN',
				twinMeaningVi: 'Miễn trừ, giấy phép (免許)',
				distinctionTip: '免 không có bộ Lực (力) bên phải.'
			}
		]
	},
	{
		char: '強',
		unicodeHex: '05f37',
		sinoVietnamese: 'CƯỜNG',
		meaningVi: 'Mạnh mẽ, kiên cường, ép buộc',
		onyomi: ['キョウ', 'ゴウ'],
		kunyomi: ['つよ.い', 'つよ.まる', 'し.いる'],
		jlptLevel: 'N4',
		strokeCount: 11,
		freqRank: 195,
		radical: '弓',
		radicalNumber: 57,
		radicalNameVi: 'Bộ Cung (Cây cung)',
		components: [
			{ part: '弓', role: 'radical', sinoVi: 'CUNG', meaningVi: 'Cây cung kéo căng' },
			{ part: '厶', role: 'other', sinoVi: 'KHƯ', meaningVi: 'Mũi tên lắp sẵn' },
			{ part: '虫', role: 'other', sinoVi: 'TRÙNG', meaningVi: 'Sức sống dẻo dai bền bỉ' }
		],
		mnemonicVi: 'Cây CUNG (弓) giương hết cỡ tạo ra sức MẠNH (強 - CƯỜNG) phi thường.',
		compoundsByReading: [
			{
				readingType: 'onyomi',
				reading: 'キョウ',
				items: [
					{
						word: '勉強',
						readingHira: 'べんきょう',
						rubyNotation: '[勉強]{べんきょう}',
						sinoVietnamese: 'MIỄN CƯỜNG',
						meaningVi: 'Học tập',
						jlptLevel: 'N5',
						clozePrompt: '勉 [ ? ]'
					},
					{
						word: '強調',
						readingHira: 'きょうちょう',
						rubyNotation: '[強調]{きょうちょう}',
						sinoVietnamese: 'CƯỜNG ĐIỆU',
						meaningVi: 'Nhấn mạnh',
						jlptLevel: 'N3',
						clozePrompt: '[ ? ] 調'
					}
				]
			},
			{
				readingType: 'kunyomi',
				reading: 'つよい',
				items: [
					{
						word: '強い',
						readingHira: 'つよい',
						rubyNotation: '[強]{つよ}い',
						sinoVietnamese: 'CƯỜNG',
						meaningVi: 'Mạnh, khỏe',
						jlptLevel: 'N4',
						clozePrompt: '風が [ ? ] い'
					}
				]
			}
		]
	},
	{
		char: '食',
		unicodeHex: '098df',
		sinoVietnamese: 'THỰC',
		meaningVi: 'Ăn uống, thức ăn, bữa ăn',
		onyomi: ['ショク', 'ジキ'],
		kunyomi: ['た.べる', 'く.う'],
		jlptLevel: 'N5',
		strokeCount: 9,
		freqRank: 245,
		radical: '食',
		radicalNumber: 184,
		radicalNameVi: 'Bộ Thực (Ăn)',
		components: [
			{ part: '人', role: 'semantic', sinoVi: 'NHÂN', meaningVi: 'Mái nhà / con người quây quần' },
			{ part: '良', role: 'semantic', sinoVi: 'LƯƠNG', meaningVi: 'Tốt lành, ngon lành' }
		],
		mnemonicVi: 'Con người (人) thưởng thức món ăn tốt lành (良) -> THỰC (食).',
		compoundsByReading: [
			{
				readingType: 'onyomi',
				reading: 'ショク',
				items: [
					{
						word: '食事',
						readingHira: 'しょくじ',
						rubyNotation: '[食事]{しょくじ}',
						sinoVietnamese: 'THỰC SỰ',
						meaningVi: 'Bữa ăn, dùng bữa',
						jlptLevel: 'N4',
						clozePrompt: '[ ? ] 事'
					}
				]
			},
			{
				readingType: 'kunyomi',
				reading: 'た.べる',
				items: [
					{
						word: '食べる',
						readingHira: 'たべる',
						rubyNotation: '[食]{た}べる',
						sinoVietnamese: 'THỰC',
						meaningVi: 'Ăn',
						jlptLevel: 'N5',
						clozePrompt: '[ ? ] べる'
					}
				]
			}
		]
	}
];

export const FALLBACK_GRAMMAR: GrammarEntry[] = [
	{
		id: 'grammar:tara',
		title: '〜たら',
		rubyTitle: '〜たら',
		jlptLevel: 'N4',
		functionAxis: 'condition',
		functionLabelVi: 'Điều kiện giả định & Trình tự thời gian',
		register: 'all',
		formationRules: [
			'Động từ thể た (V-た) + ら',
			'Tính từ đuôi -i: <s>い</s> → かったら',
			'Tính từ đuôi -na / Danh từ: + だったら'
		],
		meaningVi: 'Nếu... thì... / Sau khi... thì...',
		explanationVi:
			'Mẫu điều kiện linh hoạt nhất trong tiếng Nhật: dùng được cho cả giả định một lần cụ thể và hành động xảy ra sau khi điều kiện hoàn tất. Vế sau thoải mái đi với câu mệnh lệnh, rủ rê, xin phép (khác với 〜と và 〜ば).',
		commonMistakeVi:
			'Tránh dùng 〜たら cho chân lý tự nhiên lặp lại 100% như máy bán hàng tự động (khi đó ưu tiên dùng 〜と).',
		examples: [
			{
				jpRuby: '[家]{いえ}に[帰]{かえ}ったら、すぐ[連絡]{れんらく}してください。',
				viText: 'Sau khi về đến nhà, hãy liên lạc ngay cho tôi nhé.',
				noteVi: 'Vế sau là câu yêu cầu 〜てください nên 〜たら là lựa chọn tự nhiên nhất.'
			},
			{
				jpRuby: 'もし[時間]{じかん}があったら、[一緒]{いっしょ}に[映画]{えいが}を[見]{み}ませんか。',
				viText: 'Nếu có thời gian, bạn có muốn đi xem phim cùng tôi không?'
			}
		],
		contrastClusterId: 'cluster:conditions',
		relatedPatterns: [
			{ grammarId: 'grammar:ba', title: '〜ば', shortNuanceVi: 'Nhấn mạnh điều kiện cần để đạt kết quả tốt; hạn chế ý chí vế sau.' },
			{ grammarId: 'grammar:to', title: '〜と', shortNuanceVi: 'Kết quả tất yếu, tự động, chân lý tự nhiên (CẤM rủ rê/mệnh lệnh).' },
			{ grammarId: 'grammar:nara', title: '〜なら', shortNuanceVi: 'Đưa ra lời khuyên dựa trên thông tin đối phương vừa nhắc tới.' }
		]
	},
	{
		id: 'grammar:temoii',
		title: '〜てもいい（ですか）',
		rubyTitle: '〜てもいい（ですか）',
		jlptLevel: 'N5',
		functionAxis: 'permission',
		functionLabelVi: 'Xin phép & Cho phép',
		register: 'polite',
		formationRules: ['Động từ thể て (V-て) + もいい（ですか）', 'Tính từ -i: くて + もいい', 'Tính từ -na / Danh từ: で + もいい'],
		meaningVi: 'Làm... cũng được / Tôi có thể làm... được không?',
		explanationVi: 'Dùng để cho phép ai đó làm việc gì, hoặc đặt câu hỏi lịch sự xin phép làm điều gì đó.',
		commonMistakeVi: 'Với cấp trên hoặc khách hàng trong công sở, nên nâng cấp lên 〜てもよろしいでしょうか hoặc 〜ていただいてもよろしいでしょうか.',
		examples: [
			{
				jpRuby: 'ここで[写真]{しゃしん}を[撮]{と}ってもいいですか。',
				viText: 'Tôi chụp ảnh ở đây có được không?'
			}
		],
		relatedPatterns: [
			{ grammarId: 'grammar:tewaikenai', title: '〜てはいけない', shortNuanceVi: 'Cấm đoán: Không được phép làm...' }
		]
	},
	{
		id: 'grammar:okagede',
		title: '〜おかげで',
		rubyTitle: '〜おかげで',
		jlptLevel: 'N3',
		functionAxis: 'cause_reason',
		functionLabelVi: 'Nguyên nhân tích cực & Biết ơn',
		register: 'all',
		formationRules: [
			'Động từ / Tính từ -i thể thông thường + おかげで',
			'Tính từ -na + な + おかげで',
			'Danh từ + の + おかげで'
		],
		meaningVi: 'Nhờ có... mà (đạt kết quả tốt đẹp)',
		explanationVi: 'Diễn tả nguyên nhân dẫn đến kết quả tích cực, hàm chứa lòng biết ơn của người nói.',
		commonMistakeVi: 'Không dùng cho kết quả tiêu cực (trừ khi nói mỉa mai). Với kết quả xấu do lỗi ai/cái gì, phải dùng 〜せいで.',
		examples: [
			{
				jpRuby: '[先生]{せんせい}の[丁寧]{ていねい}な[指導]{しどう}のおかげで、N3に[合格]{ごうかく}できました。',
				viText: 'Nhờ có sự hướng dẫn tận tình của thầy cô mà em đã đỗ N3.'
			}
		],
		relatedPatterns: [
			{ grammarId: 'grammar:seide', title: '〜せいで', shortNuanceVi: 'Tại vì... (nguyên nhân dẫn đến kết quả xấu, đổ lỗi).' }
		]
	}
];

export const FALLBACK_EXAMPLES: ExampleSentence[] = [
	{
		id: 'sent:1',
		jpText: '毎日少しずつ日本語を勉強すると、必ず上手になります。',
		jpRuby: '[毎日]{まいにち}[少]{すこ}しずつ[日本語]{にほんご}を[勉強]{べんきょう}すると、[必]{かなら}ず[上手]{じょうず}になります。',
		viText: 'Hễ mỗi ngày đều học tiếng Nhật từng chút một, chắc chắn bạn sẽ giỏi lên.',
		romaji: 'mainichi sukoshizutsu nihongo o benkyou suru to, kanarazu jouzu ni narimasu.',
		jlptLevel: 'N4',
		source: 'duro_curated',
		highlightTerm: '勉強'
	},
	{
		id: 'sent:2',
		jpText: 'お腹がいっぱいで、もう何も食べられません。',
		jpRuby: 'お[腹]{なか}がいっぱいで、もう[何]{なに}も[食]{た}べられません。',
		viText: 'Vì bụng đã no căng nên tôi không thể ăn thêm bất cứ thứ gì nữa.',
		romaji: 'onaka ga ippai de, mou nani mo taberaremasen.',
		jlptLevel: 'N4',
		source: 'duro_curated',
		highlightTerm: '食べ'
	},
	{
		id: 'sent:3',
		jpText: '綺麗な青空を見上げると、気持ちがすっきりします。',
		jpRuby: '[綺麗]{きれい}な[青空]{あおぞら}を[見上]{みあ}げると、[気持]{きも}ちがすっきりします。',
		viText: 'Mỗi khi ngước nhìn bầu trời xanh trong trẻo, tâm trạng tôi lại sảng khoái hẳn lên.',
		romaji: 'kirei na aozora o miageru to, kimochi ga sukkiri shimasu.',
		jlptLevel: 'N3',
		source: 'duro_curated',
		highlightTerm: '青空'
	},
	{
		id: 'sent:4',
		jpText: '雨が降ったら、明日のハイキングは来週に延期しましょう。',
		jpRuby: '[雨]{あめ}が[降]{ふ}ったら、[明日]{あした}のハイキングは[来週]{らいしゅう}に[延期]{えんき}しましょう。',
		viText: 'Nếu trời mưa thì chúng ta hãy dời chuyến đi bộ đường dài ngày mai sang tuần sau nhé.',
		romaji: 'ame ga futtara, ashita no haikingu wa raishuu ni enki shimashou.',
		jlptLevel: 'N3',
		source: 'duro_curated',
		highlightTerm: 'たら'
	}
];

export const FALLBACK_RADICALS: Radical214[] = [
	{ number: 1, char: '一', strokeCount: 1, sinoVi: 'NHẤT', nameVi: 'Số một', sampleKanji: ['一', '三', '上', '下', '本'] },
	{ number: 9, char: '人', variants: ['亻'], strokeCount: 2, sinoVi: 'NHÂN', nameVi: 'Con người', sampleKanji: ['人', '休', '体', '住', '仕事'] },
	{ number: 18, char: '刀', variants: ['刂'], strokeCount: 2, sinoVi: 'ĐAO', nameVi: 'Con dao', sampleKanji: ['切', '分', '別', '前', '判'] },
	{ number: 19, char: '力', strokeCount: 2, sinoVi: 'LỰC', nameVi: 'Sức mạnh', sampleKanji: ['力', '勉', '動', '働', '助'] },
	{ number: 30, char: '口', strokeCount: 3, sinoVi: 'KHẨU', nameVi: 'Cái miệng', sampleKanji: ['口', '味', '問', '答', '図書館'] },
	{ number: 32, char: '土', strokeCount: 3, sinoVi: 'THỔ', nameVi: 'Đất đai', sampleKanji: ['土', '地', '場', '塩', '報'] },
	{ number: 38, char: '女', strokeCount: 3, sinoVi: 'NỮ', nameVi: 'Phụ nữ', sampleKanji: ['女', '好', '妹', '姉', '始'] },
	{ number: 40, char: '宀', strokeCount: 3, sinoVi: 'MIÊN', nameVi: 'Mái nhà', sampleKanji: ['安', '家', '室', '定', '宿'] },
	{ number: 57, char: '弓', strokeCount: 3, sinoVi: 'CUNG', nameVi: 'Cây cung', sampleKanji: ['引', '強', '弱', '弟', '張'] },
	{ number: 60, char: '彳', strokeCount: 3, sinoVi: 'XÍCH', nameVi: 'Bước chân trái', sampleKanji: ['行', '待', '後', '得', '彼'] },
	{ number: 61, char: '心', variants: ['忄'], strokeCount: 4, sinoVi: 'TÂM', nameVi: 'Trái tim, tâm trí', sampleKanji: ['心', '思', '情', '忘', '急'] },
	{ number: 64, char: '手', variants: ['扌'], strokeCount: 4, sinoVi: 'THỦ', nameVi: 'Bàn tay', sampleKanji: ['手', '持', '探', '指', '授'] },
	{ number: 72, char: '日', strokeCount: 4, sinoVi: 'NHẬT', nameVi: 'Mặt trời, ngày', sampleKanji: ['日', '明', '時', '晴', '曜'] },
	{ number: 75, char: '木', strokeCount: 4, sinoVi: 'MỘC', nameVi: 'Cây gỗ', sampleKanji: ['木', '本', '校', '休', '森'] },
	{ number: 85, char: '水', variants: ['氵'], strokeCount: 4, sinoVi: 'THỦY', nameVi: 'Dòng nước', sampleKanji: ['水', '清', '泳', '海', '消'] },
	{ number: 86, char: '火', variants: ['灬'], strokeCount: 4, sinoVi: 'HỎA', nameVi: 'Ngọn lửa', sampleKanji: ['火', '熱', '焼', '照', '然'] },
	{ number: 119, char: '米', strokeCount: 6, sinoVi: 'MỄ', nameVi: 'Hạt gạo', sampleKanji: ['米', '精', '料', '粉', '粋'] },
	{ number: 120, char: '糸', strokeCount: 6, sinoVi: 'MỊCH', nameVi: 'Sợi tơ', sampleKanji: ['納', '続', '終', '練', '絵'] },
	{ number: 147, char: '見', strokeCount: 7, sinoVi: 'KIẾN', nameVi: 'Nhìn thấy', sampleKanji: ['見', '親', '覚', '観', '規'] },
	{ number: 149, char: '言', strokeCount: 7, sinoVi: 'NGÔN', nameVi: 'Lời nói', sampleKanji: ['言', '語', '話', '読', '請', '諦'] },
	{ number: 154, char: '貝', strokeCount: 7, sinoVi: 'BỐI', nameVi: 'Vỏ sò, tiền bạc', sampleKanji: ['買', '員', '質', '費', '賛'] },
	{ number: 162, char: '辶', strokeCount: 3, sinoVi: 'SƯỚC', nameVi: 'Chợt đi chợt dừng', sampleKanji: ['近', '通', '道', '進', '選'] },
	{ number: 174, char: '青', strokeCount: 8, sinoVi: 'THANH', nameVi: 'Màu xanh', sampleKanji: ['青', '清', '晴', '精', '請', '情', '静'] },
	{ number: 184, char: '食', strokeCount: 9, sinoVi: 'THỰC', nameVi: 'Thức ăn', sampleKanji: ['食', '飲', '飯', '館', '養'] }
];

// =============================================================================
// Client-Side Deterministic 15-Form Conjugator & De-inflection Fallback
// =============================================================================

const GODAN_ENDINGS: Record<
	string,
	{ a: string; i: string; e: string; o: string; te: string; ta: string }
> = {
	う: { a: 'わ', i: 'い', e: 'え', o: 'お', te: 'って', ta: 'った' },
	く: { a: 'か', i: 'き', e: 'け', o: 'こ', te: 'いて', ta: 'いた' },
	ぐ: { a: 'が', i: 'ぎ', e: 'げ', o: 'ご', te: 'いで', ta: 'いだ' },
	す: { a: 'さ', i: 'し', e: 'せ', o: 'そ', te: 'して', ta: 'した' },
	つ: { a: 'た', i: 'ち', e: 'て', o: 'と', te: 'って', ta: 'った' },
	ぬ: { a: 'な', i: 'に', e: 'ね', o: 'の', te: 'んで', ta: 'んだ' },
	ぶ: { a: 'ば', i: 'び', e: 'べ', o: 'ぼ', te: 'んで', ta: 'んだ' },
	む: { a: 'ま', i: 'み', e: 'め', o: 'も', te: 'んで', ta: 'んだ' },
	る: { a: 'ら', i: 'り', e: 'れ', o: 'ろ', te: 'って', ta: 'った' }
};

function buildAlignedRuby(surface: string, reading: string): string {
	const hiraReading = wanakana.toHiragana(reading);
	if (surface === hiraReading || !/[\u4e00-\u9fff\u3400-\u4dbf\u3005]/.test(surface)) {
		return surface;
	}

	let sStart = 0;
	let rStart = 0;
	while (
		sStart < surface.length &&
		rStart < hiraReading.length &&
		surface[sStart] === hiraReading[rStart] &&
		wanakana.isHiragana(surface[sStart]!)
	) {
		sStart++;
		rStart++;
	}

	let sEnd = surface.length;
	let rEnd = hiraReading.length;
	while (
		sEnd > sStart &&
		rEnd > rStart &&
		surface[sEnd - 1] === hiraReading[rEnd - 1] &&
		wanakana.isHiragana(surface[sEnd - 1]!)
	) {
		sEnd--;
		rEnd--;
	}

	const lead = surface.slice(0, sStart);
	const midSurf = surface.slice(sStart, sEnd);
	const midRead = hiraReading.slice(rStart, rEnd);
	const tail = surface.slice(sEnd);

	if (!midSurf || !midRead || midSurf === midRead) {
		return surface;
	}

	// Support 2-block compound verbs/nouns separated by a Hiragana connector (e.g. 連れて来る -> [連]{つ}れて[来]{き}る)
	const compoundMatch = midSurf.match(
		/^([\u4e00-\u9fff\u3400-\u4dbf\u3005]+)([\u3041-\u3096]+)([\u4e00-\u9fff\u3400-\u4dbf\u3005]+)$/
	);
	if (compoundMatch) {
		const [, k1, anchor, k2] = compoundMatch;
		if (k1 && anchor && k2) {
			const idx = midRead.lastIndexOf(anchor, midRead.length - anchor.length - 1);
			if (idx > 0) {
				const r1 = midRead.slice(0, idx);
				const r2 = midRead.slice(idx + anchor.length);
				if (r1 && r2) {
					return `${lead}[${k1}]{${r1}}${anchor}[${k2}]{${r2}}${tail}`;
				}
			}
		}
	}

	return `${lead}[${midSurf}]{${midRead}}${tail}`;
}

function isIrregularIiAdjLocal(hw: string, rd: string): boolean {
	if (hw === 'いい' || hw === 'よい' || hw === '良い') return true;
	if (rd.endsWith('かわいい') || hw.endsWith('可愛い')) return false;
	const suffixes = [
		'かっこいい',
		'カッコいい',
		'がいい',
		'もいい',
		'はいい',
		'ていい',
		'でいい',
		'ばいい',
		'らいい',
		'といい',
		'ちょうどいい',
		'気持ちいい',
		'心地いい',
		'運がいい',
		'仲がいい',
		'頭がいい'
	];
	if (suffixes.some((suf) => hw.endsWith(suf) || rd.endsWith(suf))) return true;
	return hw.endsWith('良い') && (rd.endsWith('いい') || rd.endsWith('よい'));
}

export function generate15ConjugationsLocal(
	headword: string,
	readingHira: string,
	posGroup: PosGroup
): ConjugationForm[] {
	const hw = headword.trim();
	const rd = wanakana.toHiragana(readingHira.trim() || hw);
	if (!hw) return [];

	const mk = (
		formKey: string,
		labelVi: string,
		labelJp: string,
		surface: string,
		reading: string,
		formulaVi?: string
	): ConjugationForm => ({
		formKey,
		labelVi,
		labelJp,
		surface,
		readingHira: reading,
		rubyNotation: buildAlignedRuby(surface, reading),
		formulaVi
	});

	if (posGroup === 'ichidan') {
		const sStem = hw.endsWith('る') ? hw.slice(0, -1) : hw;
		const rStem = rd.endsWith('る') ? rd.slice(0, -1) : rd;
		return [
			mk('dictionary', 'Thể từ điển (Nguyên mẫu)', '辞書形', `${sStem}る`, `${rStem}る`, 'Nguyên mẫu động từ nhóm II (-る)'),
			mk('polite', 'Thể lịch sự (〜ます)', 'ます形', `${sStem}ます`, `${rStem}ます`, 'Bỏ る + ます'),
			mk('negative', 'Thể phủ định (〜ない)', 'ない形', `${sStem}ない`, `${rStem}ない`, 'Bỏ る + ない'),
			mk('past', 'Thể quá khứ (〜た)', 'た形', `${sStem}た`, `${rStem}た`, 'Bỏ る + た'),
			mk('te', 'Thể nối tiếp (〜て)', 'て形', `${sStem}て`, `${rStem}て`, 'Bỏ る + て'),
			mk('potential', 'Thể khả năng (Có thể)', '可能形', `${sStem}られる`, `${rStem}られる`, 'Bỏ る + られる'),
			mk('passive', 'Thể bị động (Bị / Được)', '受身形', `${sStem}られる`, `${rStem}られる`, 'Bỏ る + られる'),
			mk('causative', 'Thể sai khiến (Bắt / Cho phép)', '使役形', `${sStem}させる`, `${rStem}させる`, 'Bỏ る + させる'),
			mk('causative_passive', 'Thể bị động sai khiến', '使役受身形', `${sStem}させられる`, `${rStem}させられる`, 'Bỏ る + させられる'),
			mk('volitional', 'Thể ý chí (Hãy cùng 〜)', '意向形', `${sStem}よう`, `${rStem}よう`, 'Bỏ る + よう'),
			mk('imperative', 'Thể mệnh lệnh', '命令形', `${sStem}ろ`, `${rStem}ろ`, 'Bỏ る + ろ'),
			mk('prohibitive', 'Thể cấm chỉ (〜な)', '禁止形', `${sStem}るな`, `${rStem}るな`, 'Thể từ điển + な'),
			mk('conditional_ba', 'Thể điều kiện giả định (〜ば)', 'ば形', `${sStem}れば`, `${rStem}れば`, 'Bỏ る + れば'),
			mk('conditional_tara', 'Thể điều kiện (〜たら)', 'たら形', `${sStem}たら`, `${rStem}たら`, 'Bỏ る + たら'),
			mk('desiderative', 'Thể mong muốn (〜たい)', 'たい形', `${sStem}たい`, `${rStem}たい`, 'Bỏ る + たい')
		];
	}

	if (posGroup === 'suru') {
		const nounS = hw.endsWith('する') ? hw.slice(0, -2) : hw;
		const nounR = rd.endsWith('する') ? rd.slice(0, -2) : rd;
		return [
			mk('dictionary', 'Thể từ điển (Nguyên mẫu)', '辞書形', `${nounS}する`, `${nounR}する`, 'Danh động từ nhóm III (N + する)'),
			mk('polite', 'Thể lịch sự (〜ます)', 'ます形', `${nounS}します`, `${nounR}します`, 'する → します'),
			mk('negative', 'Thể phủ định (〜ない)', 'ない形', `${nounS}しない`, `${nounR}しない`, 'する → しない'),
			mk('past', 'Thể quá khứ (〜た)', 'た形', `${nounS}した`, `${nounR}した`, 'する → した'),
			mk('te', 'Thể nối tiếp (〜て)', 'て形', `${nounS}して`, `${nounR}して`, 'する → して'),
			mk('potential', 'Thể khả năng (Có thể)', '可能形', `${nounS}できる`, `${nounR}できる`, 'する → できる'),
			mk('passive', 'Thể bị động (Bị / Được)', '受身形', `${nounS}される`, `${nounR}される`, 'する → される'),
			mk('causative', 'Thể sai khiến (Bắt / Cho phép)', '使役形', `${nounS}させる`, `${nounR}させる`, 'する → させる'),
			mk('causative_passive', 'Thể bị động sai khiến', '使役受身形', `${nounS}させられる`, `${nounR}させられる`, 'する → させられる'),
			mk('volitional', 'Thể ý chí (Hãy cùng 〜)', '意向形', `${nounS}しよう`, `${nounR}しよう`, 'する → しよう'),
			mk('imperative', 'Thể mệnh lệnh', '命令形', `${nounS}しろ`, `${nounR}しろ`, 'する → しろ'),
			mk('prohibitive', 'Thể cấm chỉ (〜な)', '禁止形', `${nounS}するな`, `${nounR}するな`, 'する + な'),
			mk('conditional_ba', 'Thể điều kiện giả định (〜ば)', 'ば形', `${nounS}すれば`, `${nounR}すれば`, 'する → すれば'),
			mk('conditional_tara', 'Thể điều kiện (〜たら)', 'たら形', `${nounS}したら`, `${nounR}したら`, 'する → したら'),
			mk('desiderative', 'Thể mong muốn (〜たい)', 'たい形', `${nounS}したい`, `${nounR}したい`, 'する → したい')
		];
	}

	if (posGroup === 'kuru') {
		const hasKanjiKuru = hw.endsWith('来る');
		const sPre = hasKanjiKuru ? hw.slice(0, -2) : hw.endsWith('くる') ? hw.slice(0, -2) : '';
		const rPre = rd.endsWith('くる') ? rd.slice(0, -2) : '';
		const kSurf = (kanaStem: string, suffix: string) =>
			hasKanjiKuru ? `${sPre}来${suffix}` : `${sPre}${kanaStem}${suffix}`;

		return [
			mk('dictionary', 'Thể từ điển (Nguyên mẫu)', '辞書形', kSurf('く', 'る'), `${rPre}くる`, 'Động từ bất quy tắc nhóm III (来る — くる)'),
			mk('polite', 'Thể lịch sự (〜ます)', 'ます形', kSurf('き', 'ます'), `${rPre}きます`, 'くる → きます (âm き)'),
			mk('negative', 'Thể phủ định (〜ない)', 'ない形', kSurf('こ', 'ない'), `${rPre}こない`, 'くる → こない (âm こ)'),
			mk('past', 'Thể quá khứ (〜た)', 'た形', kSurf('き', 'た'), `${rPre}きた`, 'くる → きた (âm き)'),
			mk('te', 'Thể nối tiếp (〜て)', 'て形', kSurf('き', 'て'), `${rPre}きて`, 'くる → きて (âm き)'),
			mk('potential', 'Thể khả năng (Có thể)', '可能形', kSurf('こ', 'られる'), `${rPre}こられる`, 'くる → こられる (âm こ)'),
			mk('passive', 'Thể bị động (Bị / Được)', '受身形', kSurf('こ', 'られる'), `${rPre}こられる`, 'くる → こられる (âm こ)'),
			mk('causative', 'Thể sai khiến (Bắt / Cho phép)', '使役形', kSurf('こ', 'させる'), `${rPre}こさせる`, 'くる → こさせる (âm こ)'),
			mk('causative_passive', 'Thể bị động sai khiến', '使役受身形', kSurf('こ', 'させられる'), `${rPre}こさせられる`, 'くる → こさせられる (âm こ)'),
			mk('volitional', 'Thể ý chí (Hãy cùng 〜)', '意向形', kSurf('こ', 'よう'), `${rPre}こよう`, 'くる → こよう (âm こ)'),
			mk('imperative', 'Thể mệnh lệnh', '命令形', kSurf('こ', 'い'), `${rPre}こい`, 'くる → こい (âm こ)'),
			mk('prohibitive', 'Thể cấm chỉ (〜な)', '禁止形', kSurf('く', 'るな'), `${rPre}くるな`, 'くる + な'),
			mk('conditional_ba', 'Thể điều kiện giả định (〜ば)', 'ば形', kSurf('く', 'れば'), `${rPre}くれば`, 'くる → くれば (âm く)'),
			mk('conditional_tara', 'Thể điều kiện (〜たら)', 'たら形', kSurf('き', 'たら'), `${rPre}きたら`, 'くる → きたら (âm き)'),
			mk('desiderative', 'Thể mong muốn (〜たい)', 'たい形', kSurf('き', 'たい'), `${rPre}きたい`, 'くる → きたい (âm き)')
		];
	}

	if (posGroup === 'godan') {
		const lastRd = rd.slice(-1);
		const lastHw = hw.slice(-1);
		const lastChar = GODAN_ENDINGS[lastRd] ? lastRd : lastHw;
		const map = GODAN_ENDINGS[lastChar];
		if (!map) return [];

		const sStem = hw.slice(0, -1);
		const rStem = rd.slice(0, -1);
		const isIku =
			hw.endsWith('行く') ||
			hw.endsWith('ゆく') ||
			(hw.endsWith('いく') && (hw === 'いく' || hw.endsWith('ていく') || hw.endsWith('でいく'))) ||
			((rd === 'いく' || rd === 'ゆく' || rd.endsWith('ていく') || rd.endsWith('でいく')) &&
				lastChar === 'く');
		const isUOnbin =
			lastChar === 'う' &&
			(hw.endsWith('問う') || hw.endsWith('請う') || hw.endsWith('乞う') || hw.endsWith('厭う'));
		const isAru = (hw === 'ある' || hw === '有る' || hw === '在る') && rd === 'ある';
		const isHonorificAru =
			rd === 'いらっしゃる' ||
			rd === 'おっしゃる' ||
			rd === 'くださる' ||
			rd === 'なさる' ||
			rd === 'ござる';

		const teEnd = isIku ? 'って' : isUOnbin ? 'うて' : map.te;
		const taEnd = isIku ? 'った' : isUOnbin ? 'うた' : map.ta;
		const iEnd = isHonorificAru ? 'い' : map.i;
		const impEnd = isHonorificAru ? 'い' : map.e;
		const negSurf = isAru ? 'ない' : `${sStem}${map.a}ない`;
		const negRead = isAru ? 'ない' : `${rStem}${map.a}ない`;
		const negFormula = isAru
			? 'Ngoại lệ bất quy tắc: phủ định của ある là ない'
			: `Cột う → ${map.a} + ない`;

		return [
			mk('dictionary', 'Thể từ điển (Nguyên mẫu)', '辞書形', hw, rd, `Nguyên mẫu động từ nhóm I (-${lastChar})`),
			mk('polite', 'Thể lịch sự (〜ます)', 'ます形', `${sStem}${iEnd}ます`, `${rStem}${iEnd}ます`, `Cột う → ${iEnd} + ます`),
			mk('negative', 'Thể phủ định (〜ない)', 'ない形', negSurf, negRead, negFormula),
			mk('past', 'Thể quá khứ (〜た)', 'た形', `${sStem}${taEnd}`, `${rStem}${taEnd}`, `Biến âm đuôi -${lastChar} → ${taEnd}`),
			mk('te', 'Thể nối tiếp (〜て)', 'て形', `${sStem}${teEnd}`, `${rStem}${teEnd}`, `Biến âm đuôi -${lastChar} → ${teEnd}`),
			mk('potential', 'Thể khả năng (Có thể)', '可能形', `${sStem}${map.e}る`, `${rStem}${map.e}る`, `Cột う → ${map.e} + る`),
			mk('passive', 'Thể bị động (Bị / Được)', '受身形', `${sStem}${map.a}れる`, `${rStem}${map.a}れる`, `Cột う → ${map.a} + れる`),
			mk('causative', 'Thể sai khiến (Bắt / Cho phép)', '使役形', `${sStem}${map.a}せる`, `${rStem}${map.a}せる`, `Cột う → ${map.a} + せる`),
			mk('causative_passive', 'Thể bị động sai khiến', '使役受身形', `${sStem}${map.a}せられる`, `${rStem}${map.a}せられる`, `Cột う → ${map.a} + せられる`),
			mk('volitional', 'Thể ý chí (Hãy cùng 〜)', '意向形', `${sStem}${map.o}う`, `${rStem}${map.o}う`, `Cột う → ${map.o}う`),
			mk('imperative', 'Thể mệnh lệnh', '命令形', `${sStem}${impEnd}`, `${rStem}${impEnd}`, `Cột う → ${impEnd}`),
			mk('prohibitive', 'Thể cấm chỉ (〜な)', '禁止形', `${hw}な`, `${rd}な`, 'Thể từ điển + な'),
			mk('conditional_ba', 'Thể điều kiện giả định (〜ば)', 'ば形', `${sStem}${map.e}ば`, `${rStem}${map.e}ば`, `Cột う → ${map.e} + ば`),
			mk('conditional_tara', 'Thể điều kiện (〜たら)', 'たら形', `${sStem}${taEnd}ら`, `${rStem}${taEnd}ら`, 'Thể quá khứ + ら'),
			mk('desiderative', 'Thể mong muốn (〜たい)', 'たい形', `${sStem}${iEnd}たい`, `${rStem}${iEnd}たい`, 'Bỏ ます + たい')
		];
	}

	if (posGroup === 'adj-i') {
		let sStem: string;
		let rStem: string;
		let isIi = false;

		if (isIrregularIiAdjLocal(hw, rd) && hw.endsWith('いい') && rd.endsWith('いい')) {
			sStem = `${hw.slice(0, -2)}よ`;
			rStem = `${rd.slice(0, -2)}よ`;
			isIi = true;
		} else if (hw.endsWith('良い') && (rd.endsWith('いい') || rd.endsWith('よい'))) {
			sStem = hw.slice(0, -1);
			rStem = rd.endsWith('いい') ? `${rd.slice(0, -2)}よ` : rd.slice(0, -1);
			isIi = true;
		} else if (hw === 'よい' || rd === 'よい') {
			sStem = hw.slice(0, -1);
			rStem = rd.slice(0, -1);
			isIi = true;
		} else {
			sStem = hw.endsWith('い') ? hw.slice(0, -1) : hw;
			rStem = rd.endsWith('い') ? rd.slice(0, -1) : rd;
		}

		const souSuffix = isIi || hw === 'ない' || hw === '無い' ? 'さそう' : 'そう';
		const notePrefix = isIi ? 'Ngoại lệ いい đổi gốc sang よ' : 'Bỏ い';

		return [
			mk('dictionary', 'Thể từ điển (Nguyên mẫu)', '辞書形', hw, rd, 'Tính từ đuôi -i nguyên mẫu'),
			mk('polite', 'Thể lịch sự (〜です)', '丁寧形', `${hw}です`, `${rd}です`, 'Tính từ -i + です'),
			mk('negative', 'Thể phủ định (〜くない)', 'ない形', `${sStem}くない`, `${rStem}くない`, `${notePrefix} + くない`),
			mk('polite_negative', 'Phủ định lịch sự (〜くないです)', '丁寧否定形', `${sStem}くないです`, `${rStem}くないです`, `${notePrefix} + くないです`),
			mk('past', 'Thể quá khứ (〜かった)', 'た形', `${sStem}かった`, `${rStem}かった`, `${notePrefix} + かった`),
			mk('polite_past', 'Quá khứ lịch sự (〜かったです)', '丁寧過去形', `${sStem}かったです`, `${rStem}かったです`, `${notePrefix} + かったです`),
			mk('past_negative', 'Quá khứ phủ định (〜くなかった)', '過去否定形', `${sStem}くなかった`, `${rStem}くなかった`, `${notePrefix} + くなかった`),
			mk('te', 'Thể nối tiếp (〜くて)', 'て形', `${sStem}くて`, `${rStem}くて`, `${notePrefix} + くて`),
			mk('adverbial', 'Phó từ hóa (〜く)', '連用形', `${sStem}く`, `${rStem}く`, `${notePrefix} + く`),
			mk('become', 'Trở nên (〜くなる)', '変化形', `${sStem}くなる`, `${rStem}くなる`, `${notePrefix} + くなる`),
			mk('conditional_ba', 'Thể điều kiện giả định (〜ければ)', 'ば形', `${sStem}ければ`, `${rStem}ければ`, `${notePrefix} + ければ`),
			mk('conditional_tara', 'Thể điều kiện (〜かったら)', 'たら形', `${sStem}かったら`, `${rStem}かったら`, `${notePrefix} + かったら`),
			mk('presumptive', 'Thể suy đoán (〜だろう)', '推量形', `${hw}だろう`, `${rd}だろう`, 'Tính từ -i + だろう'),
			mk('appearance', 'Trông có vẻ (〜そう)', '様態形', `${sStem}${souSuffix}`, `${rStem}${souSuffix}`, `${notePrefix} + ${souSuffix}`),
			mk('excessive', 'Quá mức (〜すぎる)', '過度形', `${sStem}すぎる`, `${rStem}すぎる`, `${notePrefix} + すぎる`)
		];
	}

	if (posGroup === 'adj-na') {
		const baseHw = hw.replace(/(だ|な)$/, '');
		const baseRd = rd.replace(/(だ|な)$/, '');
		return [
			mk('dictionary', 'Thể từ điển (〜だ)', '辞書形', `${baseHw}だ`, `${baseRd}だ`, 'Tính từ đuôi -na + だ'),
			mk('attributive', 'Định ngữ bổ nghĩa danh từ (〜な)', '連体形', `${baseHw}な`, `${baseRd}な`, 'Tính từ đuôi -na + な + Danh từ'),
			mk('polite', 'Thể lịch sự (〜です)', '丁寧形', `${baseHw}です`, `${baseRd}です`, 'Tính từ đuôi -na + です'),
			mk('negative', 'Thể phủ định (〜じゃない)', 'ない形', `${baseHw}じゃない`, `${baseRd}じゃない`, 'Tính từ đuôi -na + じゃない / ではない'),
			mk('polite_negative', 'Phủ định lịch sự', '丁寧否定形', `${baseHw}じゃありません`, `${baseRd}じゃありません`, 'Tính từ đuôi -na + じゃありません'),
			mk('past', 'Thể quá khứ (〜だった)', 'た形', `${baseHw}だった`, `${baseRd}だった`, 'Tính từ đuôi -na + だった'),
			mk('polite_past', 'Quá khứ lịch sự (〜でした)', '丁寧過去形', `${baseHw}でした`, `${baseRd}でした`, 'Tính từ đuôi -na + でした'),
			mk('past_negative', 'Quá khứ phủ định', '過去否定形', `${baseHw}じゃなかった`, `${baseRd}じゃなかった`, 'Tính từ đuôi -na + じゃなかった'),
			mk('te', 'Thể nối tiếp (〜で)', 'て形', `${baseHw}で`, `${baseRd}で`, 'Tính từ đuôi -na + で'),
			mk('adverbial', 'Phó từ hóa (〜に)', '連用形', `${baseHw}に`, `${baseRd}に`, 'Tính từ đuôi -na + に'),
			mk('become', 'Trở nên (〜になる)', '変化形', `${baseHw}になる`, `${baseRd}になる`, 'Tính từ đuôi -na + になる'),
			mk('conditional_ba', 'Thể điều kiện giả định (〜なら)', 'ば形', `${baseHw}なら`, `${baseRd}なら`, 'Tính từ đuôi -na + なら(ば)'),
			mk('conditional_tara', 'Thể điều kiện (〜だったら)', 'たら形', `${baseHw}だったら`, `${baseRd}だったら`, 'Tính từ đuôi -na + だったら'),
			mk('appearance', 'Trông có vẻ (〜そう)', '様態形', `${baseHw}そう`, `${baseRd}そう`, 'Tính từ đuôi -na + そう'),
			mk('excessive', 'Quá mức (〜すぎる)', '過度形', `${baseHw}すぎる`, `${baseRd}すぎる`, 'Tính từ đuôi -na + すぎる')
		];
	}

	return [];
}

// =============================================================================
// Static Core-Seed Singleton Loader, Merged Pools & Sub-5ms Local Search Index
// =============================================================================

export interface StaticCoreSeedBundle {
	version?: string;
	hits?: OmniSuggestItem[];
	vocab?: VocabEntry[];
	vocabItems?: VocabEntry[];
	kanji?: KanjiEntry[];
	kanjiItems?: KanjiEntry[];
	grammar?: GrammarEntry[];
	grammarItems?: GrammarEntry[];
	examples?: ExampleSentence[];
	exampleItems?: ExampleSentence[];
	radicals?: Radical214[];
}

interface IndexedVocabRecord {
	entry: VocabEntry;
	headwordLower: string;
	kanaHira: string;
	romajiLower: string;
	sinoFolded: string;
	primaryGlossFolded: string;
	glossesFolded: string;
	sensesJaText: string;
	hasJaJa: boolean;
	jlptUpper: string;
	freqRank: number;
}

interface IndexedKanjiRecord {
	entry: KanjiEntry;
	sinoFolded: string;
	meaningFolded: string;
	readingsHiraPacked: string;
	readingsRomajiPacked: string;
	radicalSet: Set<string>;
	jlptUpper: string;
	freqRank: number;
}

interface IndexedGrammarRecord {
	entry: GrammarEntry;
	titleClean: string;
	titleCleanHira: string;
	titleRomaji: string;
	meaningFolded: string;
	explanationFolded: string;
	functionAxisLower: string;
	jlptUpper: string;
	sortOrder: number;
}

interface IndexedExampleRecord {
	entry: ExampleSentence;
	jpText: string;
	jpRuby: string;
	viFolded: string;
	romajiLower: string;
	jlptUpper: string;
	sortOrder: number;
}

const VIETNAMESE_DIACRITIC_RE =
	/[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
const KANJI_CHAR_RE = /[\u4e00-\u9fff\u3400-\u4dbf\u3005]/;
const ASCII_ROMAJI_RE = /^[a-zA-Z0-9\s'-]+$/;

function stripRubyNotationLocal(rubyText: string): string {
	return rubyText.replace(/\[([^\]]+)\]\{[^}]+\}/g, '$1');
}

function cleanGrammarTitleLocal(title: string): string {
	return title
		.trim()
		.replace(/^[〜～~-]+/, '')
		.trim();
}

function normalizeGrammarDedupeKey(title: string): string {
	return cleanGrammarTitleLocal(title)
		.replace(/(?:（ですか）|\(ですか\))$/, '')
		.trim()
		.toLowerCase();
}

function extractKanjiCharsLocal(input: string): string[] {
	const seen = new Set<string>();
	const out: string[] = [];
	for (const ch of Array.from(input)) {
		if (KANJI_CHAR_RE.test(ch) && !seen.has(ch)) {
			seen.add(ch);
			out.push(ch);
		}
	}
	return out;
}

function inferPosGroupFromEntry(v: VocabEntry): PosGroup {
	if (v.posGroup) return v.posGroup;
	for (const rawTag of v.posTags ?? []) {
		const t = rawTag.toLowerCase().trim();
		if (t === 'v1' || t.startsWith('v1-')) return 'ichidan';
		if (t.startsWith('v5')) return 'godan';
		if (t === 'vs' || t.startsWith('vs-')) return 'suru';
		if (t === 'vk') return 'kuru';
		if (t === 'adj-i' || t === 'adj-ix') return 'adj-i';
		if (t === 'adj-na') return 'adj-na';
	}
	return '';
}

function isAbortError(err: unknown): boolean {
	return err instanceof Error && err.name === 'AbortError';
}

function throwIfAborted(signal?: AbortSignal): void {
	if (signal?.aborted) {
		const err = new Error('The operation was aborted.');
		err.name = 'AbortError';
		throw err;
	}
}

let coreSeedLoaded = false;
let coreSeedLoadPromise: Promise<boolean> | null = null;

let mergedVocabPool: VocabEntry[] = [...FALLBACK_VOCAB];
let mergedKanjiPool: KanjiEntry[] = [...FALLBACK_KANJI];
let mergedGrammarPool: GrammarEntry[] = [...FALLBACK_GRAMMAR];
let mergedExamplesPool: ExampleSentence[] = [...FALLBACK_EXAMPLES];
let mergedRadicalsPool: Radical214[] = [...FALLBACK_RADICALS].sort((a, b) => a.number - b.number);

let indexedVocab: IndexedVocabRecord[] = [];
let indexedKanji: IndexedKanjiRecord[] = [];
let indexedGrammar: IndexedGrammarRecord[] = [];
let indexedExamples: IndexedExampleRecord[] = [];

let vocabByExactKey = new Map<string, VocabEntry>();
let vocabByFirstChar = new Map<string, VocabEntry[]>();
let kanjiByChar = new Map<string, KanjiEntry>();

function rebuildLocalSearchIndex(): void {
	// 1. Build radical canonical/variant lookup maps & sampleKanji reverse map
	const radicalVariantsMap = new Map<string, string[]>();
	const kanjiExtraRadicals = new Map<string, string[]>();

	for (const rad of mergedRadicalsPool) {
		const allForms = [rad.char, ...(rad.variants ?? [])].filter(Boolean);
		for (const form of allForms) {
			radicalVariantsMap.set(form, allForms);
		}
		for (const sample of rad.sampleKanji ?? []) {
			for (const ch of Array.from(sample)) {
				if (!KANJI_CHAR_RE.test(ch)) continue;
				const prev = kanjiExtraRadicals.get(ch);
				if (prev) {
					prev.push(...allForms);
				} else {
					kanjiExtraRadicals.set(ch, [...allForms]);
				}
			}
		}
	}

	// 2. Index Kanji + O(1) lookup map
	const nextKanjiMap = new Map<string, KanjiEntry>();
	const nextIndexedKanji: IndexedKanjiRecord[] = new Array(mergedKanjiPool.length);

	for (let i = 0; i < mergedKanjiPool.length; i++) {
		const k = mergedKanjiPool[i]!;
		nextKanjiMap.set(k.char, k);

		const readingsHira: string[] = [];
		const readingsRomaji: string[] = [];

		for (const on of k.onyomi ?? []) {
			const clean = wanakana.toHiragana(on).replace(/[.\-\s]/g, '');
			if (clean) {
				readingsHira.push(clean);
				readingsRomaji.push(wanakana.toRomaji(clean).toLowerCase());
			}
		}
		for (const kun of k.kunyomi ?? []) {
			const clean = wanakana.toHiragana(kun).replace(/[.\-\s]/g, '');
			if (clean) {
				readingsHira.push(clean);
				readingsRomaji.push(wanakana.toRomaji(clean).toLowerCase());
			}
		}

		const radicalSet = new Set<string>();
		const addRad = (rawToken?: string) => {
			if (!rawToken) return;
			const parts = rawToken.split('/').map((s) => s.trim()).filter(Boolean);
			for (const tok of parts) {
				radicalSet.add(tok);
				for (const variant of radicalVariantsMap.get(tok) ?? []) {
					radicalSet.add(variant);
				}
			}
		};
		addRad(k.radical);
		addRad(k.char);
		for (const comp of k.components ?? []) {
			addRad(comp.part);
		}
		for (const extra of kanjiExtraRadicals.get(k.char) ?? []) {
			addRad(extra);
		}

		nextIndexedKanji[i] = {
			entry: k,
			sinoFolded: foldVietnamese(k.sinoVietnamese ?? ''),
			meaningFolded: foldVietnamese(k.meaningVi ?? ''),
			readingsHiraPacked:
				readingsHira.length > 0 ? `\u0001${readingsHira.join('\u0001')}\u0001` : '',
			readingsRomajiPacked:
				readingsRomaji.length > 0 ? `\u0001${readingsRomaji.join('\u0001')}\u0001` : '',
			radicalSet,
			jlptUpper: (k.jlptLevel ?? '').toUpperCase(),
			freqRank: k.freqRank && k.freqRank > 0 ? k.freqRank : i + 1
		};
	}

	// 3. Index Vocab + O(1) exact lookup + first-char longest-first buckets for tokenizer
	const nextVocabExact = new Map<string, VocabEntry>();
	const nextVocabBuckets = new Map<string, VocabEntry[]>();
	const nextIndexedVocab: IndexedVocabRecord[] = new Array(mergedVocabPool.length);

	for (let i = 0; i < mergedVocabPool.length; i++) {
		const v = mergedVocabPool[i]!;
		const freqRank = v.freqRank && v.freqRank > 0 ? v.freqRank : 5000 + i;
		const kanaHira = wanakana.toHiragana((v.kanaReading ?? '').trim());
		const romajiLower = (v.romaji?.trim() || wanakana.toRomaji(kanaHira)).toLowerCase();
		const primaryGlossFolded = foldVietnamese((v.sensesVi?.[0]?.glossesVi ?? []).join('; '));

		const allGlossParts: string[] = [];
		for (const s of v.sensesVi ?? []) {
			for (const g of s.glossesVi ?? []) {
				if (g) allGlossParts.push(g);
			}
			if (s.usageNoteVi) allGlossParts.push(s.usageNoteVi);
		}
		const glossesFolded = foldVietnamese(allGlossParts.join(' ; '));
		const sensesJaText = (v.sensesJa ?? []).join(' ');

		nextIndexedVocab[i] = {
			entry: v,
			headwordLower: v.kanjiHeadword.toLowerCase(),
			kanaHira,
			romajiLower,
			sinoFolded: foldVietnamese(v.sinoVietnamese ?? ''),
			primaryGlossFolded,
			glossesFolded,
			sensesJaText,
			hasJaJa: (v.sensesJa?.length ?? 0) > 0,
			jlptUpper: (v.jlptLevel ?? '').toUpperCase(),
			freqRank
		};

		const registerExact = (key: string, preferHeadword: boolean) => {
			if (!key) return;
			const cur = nextVocabExact.get(key);
			if (!cur) {
				nextVocabExact.set(key, v);
				return;
			}
			const curExactHw = cur.kanjiHeadword === key;
			const curFreq = cur.freqRank && cur.freqRank > 0 ? cur.freqRank : 999999;
			if ((preferHeadword && !curExactHw) || (preferHeadword === curExactHw && freqRank < curFreq)) {
				nextVocabExact.set(key, v);
			}
		};
		registerExact(v.kanjiHeadword, true);
		if (kanaHira && kanaHira !== v.kanjiHeadword) {
			registerExact(kanaHira, false);
		}

		const firstChar = v.kanjiHeadword[0];
		if (firstChar) {
			const bucket = nextVocabBuckets.get(firstChar);
			if (bucket) {
				bucket.push(v);
			} else {
				nextVocabBuckets.set(firstChar, [v]);
			}
		}
	}

	for (const bucket of nextVocabBuckets.values()) {
		bucket.sort((a, b) => {
			if (b.kanjiHeadword.length !== a.kanjiHeadword.length) {
				return b.kanjiHeadword.length - a.kanjiHeadword.length;
			}
			return (a.freqRank ?? 99999) - (b.freqRank ?? 99999);
		});
	}

	// 4. Index Grammar
	const nextIndexedGrammar: IndexedGrammarRecord[] = mergedGrammarPool.map((g, idx) => {
		const titleClean = cleanGrammarTitleLocal(g.title);
		const titleCleanHira = wanakana.toHiragana(titleClean).toLowerCase();
		const titleRomaji = wanakana.toRomaji(titleCleanHira).toLowerCase();
		return {
			entry: g,
			titleClean,
			titleCleanHira,
			titleRomaji,
			meaningFolded: foldVietnamese(g.meaningVi ?? ''),
			explanationFolded: foldVietnamese(`${g.explanationVi ?? ''} ${g.functionLabelVi ?? ''}`),
			functionAxisLower: (g.functionAxis ?? '').toLowerCase(),
			jlptUpper: (g.jlptLevel ?? '').toUpperCase(),
			sortOrder: idx
		};
	});

	// 5. Index Examples
	const nextIndexedExamples: IndexedExampleRecord[] = mergedExamplesPool.map((ex, idx) => {
		const jpText = ex.jpText || stripRubyNotationLocal(ex.jpRuby ?? '');
		const jpRuby = ex.jpRuby || jpText;
		return {
			entry: ex.jpText ? ex : { ...ex, jpText, jpRuby },
			jpText,
			jpRuby,
			viFolded: foldVietnamese(ex.viText ?? ''),
			romajiLower: (ex.romaji ?? '').toLowerCase(),
			jlptUpper: (ex.jlptLevel ?? '').toUpperCase(),
			sortOrder: idx
		};
	});

	kanjiByChar = nextKanjiMap;
	vocabByExactKey = nextVocabExact;
	vocabByFirstChar = nextVocabBuckets;
	indexedKanji = nextIndexedKanji;
	indexedVocab = nextIndexedVocab;
	indexedGrammar = nextIndexedGrammar;
	indexedExamples = nextIndexedExamples;
}

// Build initial index over FALLBACK_* immediately at module boot (< 0.5ms)
rebuildLocalSearchIndex();

/**
 * Merges a parsed `/data/core-seed.json` payload with all built-in `FALLBACK_*` records
 * (deduplicated so fallback entries are never lost and never duplicated) and rebuilds
 * the sub-5ms in-memory search index.
 */
export function registerStaticCoreSeed(payload: StaticCoreSeedBundle): void {
	// 1. Merge Radicals (prefer seed entries, merge unique variants & sampleKanji from fallback)
	const radMap = new Map<number, Radical214>();
	for (const rad of payload.radicals ?? []) {
		if (!rad || typeof rad.number !== 'number' || !rad.char) continue;
		radMap.set(rad.number, rad);
	}
	for (const fb of FALLBACK_RADICALS) {
		const existing = radMap.get(fb.number);
		if (!existing) {
			radMap.set(fb.number, fb);
		} else {
			const mergedVariants = Array.from(
				new Set([...(existing.variants ?? []), ...(fb.variants ?? [])])
			);
			const mergedSamples = Array.from(
				new Set([...(existing.sampleKanji ?? []), ...(fb.sampleKanji ?? [])])
			);
			radMap.set(fb.number, {
				...existing,
				variants: mergedVariants.length > 0 ? mergedVariants : existing.variants,
				sampleKanji: mergedSamples.length > 0 ? mergedSamples : existing.sampleKanji
			});
		}
	}
	mergedRadicalsPool = Array.from(radMap.values()).sort((a, b) => a.number - b.number);

	// 2. Merge Kanji (dedupe by char, backfill missing optional fields from fallback)
	const kMap = new Map<string, KanjiEntry>();
	for (const k of payload.kanji ?? payload.kanjiItems ?? []) {
		if (!k?.char) continue;
		kMap.set(k.char, k);
	}
	for (const fb of FALLBACK_KANJI) {
		const existing = kMap.get(fb.char);
		if (!existing) {
			kMap.set(fb.char, fb);
		} else {
			kMap.set(fb.char, {
				...existing,
				phoneticFamily: existing.phoneticFamily ?? fb.phoneticFamily,
				confusableTwins:
					existing.confusableTwins && existing.confusableTwins.length > 0
						? existing.confusableTwins
						: fb.confusableTwins,
				compoundsByReading:
					existing.compoundsByReading && existing.compoundsByReading.length > 0
						? existing.compoundsByReading
						: fb.compoundsByReading,
				components:
					existing.components && existing.components.length > 0
						? existing.components
						: fb.components,
				mnemonicVi: existing.mnemonicVi || fb.mnemonicVi,
				radicalNameVi: existing.radicalNameVi || fb.radicalNameVi
			});
		}
	}
	mergedKanjiPool = Array.from(kMap.values());

	// 3. Merge Vocab (dedupe by id AND kanjiHeadword|kanaHira so fallback & seed never duplicate)
	const nextVocab: VocabEntry[] = [];
	const seenVocabId = new Set<string>();
	const vocabPairIndex = new Map<string, number>();

	const vocabPairKey = (v: VocabEntry): string =>
		`${v.kanjiHeadword.trim()}|${wanakana.toHiragana((v.kanaReading ?? '').trim())}`;

	for (const v of payload.vocab ?? payload.vocabItems ?? []) {
		if (!v?.kanjiHeadword) continue;
		const pKey = vocabPairKey(v);
		if ((v.id && seenVocabId.has(v.id)) || vocabPairIndex.has(pKey)) continue;
		if (v.id) seenVocabId.add(v.id);
		vocabPairIndex.set(pKey, nextVocab.length);
		nextVocab.push(v);
	}
	for (const fb of FALLBACK_VOCAB) {
		const pKey = vocabPairKey(fb);
		const existingIdx = vocabPairIndex.get(pKey);
		if (existingIdx !== undefined) {
			const ex = nextVocab[existingIdx]!;
			nextVocab[existingIdx] = {
				...ex,
				sinoVietnamese: ex.sinoVietnamese || fb.sinoVietnamese,
				pitchAccents: ex.pitchAccents?.length ? ex.pitchAccents : fb.pitchAccents,
				sensesJa: ex.sensesJa?.length ? ex.sensesJa : fb.sensesJa,
				kanjiBreakdown: ex.kanjiBreakdown?.length ? ex.kanjiBreakdown : fb.kanjiBreakdown,
				transitivityPair: ex.transitivityPair ?? fb.transitivityPair,
				synonyms: ex.synonyms?.length ? ex.synonyms : fb.synonyms,
				antonyms: ex.antonyms?.length ? ex.antonyms : fb.antonyms,
				collocations: ex.collocations?.length ? ex.collocations : fb.collocations
			};
		} else if (!seenVocabId.has(fb.id)) {
			seenVocabId.add(fb.id);
			vocabPairIndex.set(pKey, nextVocab.length);
			nextVocab.push(fb);
		}
	}
	mergedVocabPool = nextVocab;

	// 4. Merge Grammar (dedupe by id and cleaned title)
	const nextGrammar: GrammarEntry[] = [];
	const seenGrammarId = new Set<string>();
	const seenGrammarTitle = new Set<string>();

	const pushGrammar = (g: GrammarEntry) => {
		if (!g?.title) return;
		const normKey = normalizeGrammarDedupeKey(g.title);
		if ((g.id && seenGrammarId.has(g.id)) || seenGrammarTitle.has(normKey)) return;
		if (g.id) seenGrammarId.add(g.id);
		seenGrammarTitle.add(normKey);
		nextGrammar.push(g);
	};
	for (const g of payload.grammar ?? payload.grammarItems ?? []) pushGrammar(g);
	for (const fb of FALLBACK_GRAMMAR) pushGrammar(fb);
	mergedGrammarPool = nextGrammar;

	// 5. Merge Examples (dedupe by id and plain Japanese text)
	const nextExamples: ExampleSentence[] = [];
	const seenExId = new Set<string>();
	const seenExText = new Set<string>();

	const pushExample = (ex: ExampleSentence) => {
		if (!ex) return;
		const jpText = (ex.jpText || stripRubyNotationLocal(ex.jpRuby ?? '')).trim();
		if (!jpText) return;
		if ((ex.id && seenExId.has(ex.id)) || seenExText.has(jpText)) return;
		if (ex.id) seenExId.add(ex.id);
		seenExText.add(jpText);
		nextExamples.push(ex.jpText ? ex : { ...ex, jpText });
	};
	for (const ex of payload.examples ?? payload.exampleItems ?? []) pushExample(ex);
	for (const fb of FALLBACK_EXAMPLES) pushExample(fb);
	mergedExamplesPool = nextExamples;

	rebuildLocalSearchIndex();
	coreSeedLoaded = true;
}

/**
 * Lazily loads `${base}/data/core-seed.json` once (singleton promise), merges it with all
 * built-in fallback datasets, and builds the in-memory sub-5ms index for Static SPA & Offline modes.
 */
export async function ensureStaticCoreSeedLoaded(fetchFn?: typeof fetch): Promise<boolean> {
	if (coreSeedLoaded) return true;
	if (typeof window === 'undefined' && !fetchFn) return false;
	if (coreSeedLoadPromise) return coreSeedLoadPromise;

	coreSeedLoadPromise = (async () => {
		const f = fetchFn ?? (typeof fetch === 'function' ? fetch : null);
		if (!f) return false;
		const res = await f(resolveStaticDataUrl('/data/core-seed.json'), {
			headers: { Accept: 'application/json' }
		});
		if (!res.ok) {
			throw new Error(`HTTP ${res.status}`);
		}
		const payload = (await res.json()) as StaticCoreSeedBundle;
		registerStaticCoreSeed(payload);
		return true;
	})().catch(() => {
		coreSeedLoadPromise = null;
		return false;
	});

	return coreSeedLoadPromise;
}

export function isStaticCoreSeedLoaded(): boolean {
	return coreSeedLoaded;
}

export function getMergedVocabPool(): VocabEntry[] {
	return mergedVocabPool;
}

export function getMergedKanjiPool(): KanjiEntry[] {
	return mergedKanjiPool;
}

export function getMergedGrammarPool(): GrammarEntry[] {
	return mergedGrammarPool;
}

export function getMergedExamplesPool(): ExampleSentence[] {
	return mergedExamplesPool;
}

export function getMergedRadicalsPool(): Radical214[] {
	return mergedRadicalsPool;
}

// =============================================================================
// Client-Side 4-Layer BFS De-inflector (Validates Against Full Merged Vocab Pool)
// =============================================================================

const MASK_ICHIDAN = 1 << 0;
const MASK_GODAN_U = 1 << 1;
const MASK_GODAN_KU = 1 << 2;
const MASK_GODAN_GU = 1 << 3;
const MASK_GODAN_SU = 1 << 4;
const MASK_GODAN_TSU = 1 << 5;
const MASK_GODAN_NU = 1 << 6;
const MASK_GODAN_BU = 1 << 7;
const MASK_GODAN_MU = 1 << 8;
const MASK_GODAN_RU = 1 << 9;
const MASK_GODAN_IKU = 1 << 10;
const MASK_SURU = 1 << 11;
const MASK_KURU = 1 << 12;
const MASK_ADJ_I = 1 << 13;
const MASK_ADJ_II = 1 << 14;
const MASK_ADJ_NA = 1 << 15;
const MASK_SURFACE_START = 1 << 16;

const MASK_ALL_GODAN =
	MASK_GODAN_U |
	MASK_GODAN_KU |
	MASK_GODAN_GU |
	MASK_GODAN_SU |
	MASK_GODAN_TSU |
	MASK_GODAN_NU |
	MASK_GODAN_BU |
	MASK_GODAN_MU |
	MASK_GODAN_RU |
	MASK_GODAN_IKU;
const MASK_ALL_VERBS = MASK_ICHIDAN | MASK_ALL_GODAN | MASK_SURU | MASK_KURU;
const MASK_ANY_OUTER = MASK_SURFACE_START | MASK_ICHIDAN | MASK_ADJ_I;

interface LocalDeinflectRule {
	suffix: string;
	replacement: string;
	ruleKey: string;
	labelVi: string;
	fromMask: number;
	toMask: number;
}

function buildLocalDeinflectRules(): LocalDeinflectRule[] {
	const rules: LocalDeinflectRule[] = [];
	const add = (
		suffix: string,
		replacement: string,
		ruleKey: string,
		labelVi: string,
		fromMask: number,
		toMask: number
	) => {
		rules.push({ suffix, replacement, ruleKey, labelVi, fromMask, toMask });
	};

	// Layer A: Outer polite, obligation, adj-i & adj-na endings
	add('ませんでした', 'ます', 'polite_past_neg', 'Quá khứ phủ định lịch sự (〜ませんでした)', MASK_SURFACE_START, MASK_ICHIDAN);
	add('ませんでした', 'る', 'ichidan_masendeshita', 'Quá khứ phủ định lịch sự (〜ませんでした)', MASK_SURFACE_START, MASK_ICHIDAN);
	add('ました', 'ます', 'polite_past', 'Quá khứ lịch sự (〜ました)', MASK_SURFACE_START, MASK_ICHIDAN);
	add('ません', 'ます', 'polite_neg', 'Phủ định lịch sự (〜ません)', MASK_SURFACE_START, MASK_ICHIDAN);
	add('ましょう', 'ます', 'polite_volitional', 'Rủ rê lịch sự (〜ましょう)', MASK_SURFACE_START, MASK_ICHIDAN);

	add('なければなりません', 'ない', 'must_polite', 'Nghĩa vụ bắt buộc (〜なければなりません)', MASK_SURFACE_START, MASK_ADJ_I);
	add('なければならない', 'ない', 'must_plain', 'Nghĩa vụ bắt buộc (〜なければならない)', MASK_SURFACE_START, MASK_ADJ_I);
	add('なきゃいけない', 'ない', 'must_colloq_full', 'Nghĩa vụ khẩu ngữ (〜なきゃいけない)', MASK_SURFACE_START, MASK_ADJ_I);
	add('なくちゃ', 'ない', 'must_nakucha', 'Nghĩa vụ khẩu ngữ (〜なくちゃ)', MASK_SURFACE_START, MASK_ADJ_I);
	add('なきゃ', 'ない', 'must_nakya', 'Nghĩa vụ khẩu ngữ (〜なきゃ)', MASK_SURFACE_START, MASK_ADJ_I);
	add('なければ', 'ない', 'neg_cond_ba', 'Điều kiện phủ định (〜なければ)', MASK_SURFACE_START, MASK_ADJ_I);
	add('なかったら', 'ない', 'neg_cond_tara', 'Điều kiện quá khứ phủ định (〜なかったら)', MASK_SURFACE_START, MASK_ADJ_I);
	add('ないでください', 'ない', 'neg_request', 'Yêu cầu đừng làm (〜ないでください)', MASK_SURFACE_START, MASK_ADJ_I);
	add('ないで', 'ない', 'neg_te_naide', 'Phủ định (〜ないで)', MASK_SURFACE_START, MASK_ADJ_I);

	add('くありませんでした', 'い', 'adji_polite_past_neg_formal', 'Quá khứ phủ định lịch sự (〜くありませんでした)', MASK_SURFACE_START, MASK_ADJ_I);
	add('くありません', 'い', 'adji_polite_neg_formal', 'Phủ định lịch sự (〜くありません)', MASK_SURFACE_START, MASK_ADJ_I);
	add('くなかったです', 'い', 'adji_polite_past_neg', 'Quá khứ phủ định lịch sự (〜くなかったです)', MASK_SURFACE_START, MASK_ADJ_I);
	add('かったです', 'い', 'adji_polite_past', 'Quá khứ lịch sự (〜かったです)', MASK_SURFACE_START, MASK_ADJ_I);
	add('くないです', 'い', 'adji_polite_neg', 'Phủ định lịch sự (〜くないです)', MASK_SURFACE_START, MASK_ADJ_I);
	add('いです', 'い', 'adji_polite', 'Thể lịch sự tính từ -i (〜いです)', MASK_SURFACE_START, MASK_ADJ_I | MASK_ADJ_II);
	add('くなかった', 'い', 'adji_past_neg', 'Quá khứ phủ định (〜くなかった)', MASK_ANY_OUTER, MASK_ADJ_I);
	add('かったら', 'い', 'adji_cond_tara', 'Điều kiện (〜かったら)', MASK_ANY_OUTER, MASK_ADJ_I);
	add('かった', 'い', 'adji_past', 'Quá khứ (〜かった)', MASK_ANY_OUTER, MASK_ADJ_I);
	add('くない', 'い', 'adji_neg', 'Phủ định (〜くない)', MASK_ANY_OUTER, MASK_ADJ_I);
	add('ければ', 'い', 'adji_cond_ba', 'Điều kiện giả định (〜ければ)', MASK_ANY_OUTER, MASK_ADJ_I);
	add('くて', 'い', 'adji_te', 'Thể nối tiếp (〜くて)', MASK_ANY_OUTER, MASK_ADJ_I);
	add('くなる', 'い', 'adji_become', 'Biến đổi trạng thái (〜くなる)', MASK_ANY_OUTER, MASK_ICHIDAN | MASK_GODAN_RU | MASK_ADJ_I);
	add('さそう', 'い', 'adji_appearance_sa', 'Trông có vẻ (〜さそう)', MASK_SURFACE_START, MASK_ADJ_I);
	add('そう', 'い', 'adji_appearance', 'Trông có vẻ (〜そう)', MASK_SURFACE_START, MASK_ADJ_I);
	add('く', 'い', 'adji_adverbial', 'Phó từ hóa tính từ -i (〜く)', MASK_SURFACE_START, MASK_ADJ_I);

	// Irregular いい / よい stems
	add('よくなかったです', 'いい', 'ii_polite_past_neg', 'Quá khứ phủ định lịch sự của いい', MASK_SURFACE_START, MASK_ADJ_II | MASK_ADJ_I);
	add('よくないです', 'いい', 'ii_polite_neg', 'Phủ định lịch sự của いい', MASK_SURFACE_START, MASK_ADJ_II | MASK_ADJ_I);
	add('よかったです', 'いい', 'ii_polite_past', 'Quá khứ lịch sự của いい', MASK_SURFACE_START, MASK_ADJ_II | MASK_ADJ_I);
	add('よかった', 'いい', 'ii_past', 'Quá khứ bất quy tắc của いい (〜よかった)', MASK_SURFACE_START, MASK_ADJ_II | MASK_ADJ_I);
	add('よくなかった', 'いい', 'ii_past_neg', 'Quá khứ phủ định của いい (〜よくなかった)', MASK_SURFACE_START, MASK_ADJ_II | MASK_ADJ_I);
	add('よくない', 'いい', 'ii_neg', 'Phủ định của いい (〜よくない)', MASK_ANY_OUTER, MASK_ADJ_II | MASK_ADJ_I);
	add('よければ', 'いい', 'ii_cond_ba', 'Điều kiện của いい (〜よければ)', MASK_SURFACE_START, MASK_ADJ_II | MASK_ADJ_I);
	add('よかったら', 'いい', 'ii_cond_tara', 'Điều kiện của いい (〜よかったら)', MASK_SURFACE_START, MASK_ADJ_II | MASK_ADJ_I);
	add('よくて', 'いい', 'ii_te', 'Thể nối tiếp của いい (〜よくて)', MASK_SURFACE_START, MASK_ADJ_II | MASK_ADJ_I);
	add('よさそう', 'いい', 'ii_appearance', 'Trông có vẻ (〜よさそう)', MASK_SURFACE_START, MASK_ADJ_II | MASK_ADJ_I);

	add('だろう', '', 'presumptive_darou', 'Thể suy đoán (〜だろう)', MASK_SURFACE_START, MASK_ADJ_I | MASK_ADJ_II | MASK_ADJ_NA | MASK_ALL_VERBS);
	add('でしょう', '', 'presumptive_deshou', 'Thể suy đoán lịch sự (〜でしょう)', MASK_SURFACE_START, MASK_ADJ_I | MASK_ADJ_II | MASK_ADJ_NA | MASK_ALL_VERBS);

	// Adj-na endings
	add('じゃありませんでした', '', 'adjna_polite_past_neg', 'Quá khứ phủ định lịch sự tính từ -na', MASK_SURFACE_START, MASK_ADJ_NA);
	add('ではありませんでした', '', 'adjna_polite_past_neg_formal', 'Quá khứ phủ định lịch sự tính từ -na', MASK_SURFACE_START, MASK_ADJ_NA);
	add('ではありません', '', 'adjna_polite_neg_formal', 'Phủ định lịch sự tính từ -na', MASK_SURFACE_START, MASK_ADJ_NA);
	add('じゃありません', '', 'adjna_polite_neg', 'Phủ định lịch sự tính từ -na', MASK_SURFACE_START, MASK_ADJ_NA);
	add('じゃなかったです', '', 'adjna_past_neg_polite', 'Quá khứ phủ định lịch sự tính từ -na', MASK_SURFACE_START, MASK_ADJ_NA);
	add('じゃないです', '', 'adjna_neg_polite', 'Phủ định lịch sự tính từ -na', MASK_SURFACE_START, MASK_ADJ_NA);
	add('じゃなかった', '', 'adjna_past_neg', 'Quá khứ phủ định tính từ -na (〜じゃなかった)', MASK_SURFACE_START, MASK_ADJ_NA);
	add('ではなかった', '', 'adjna_past_neg_formal', 'Quá khứ phủ định tính từ -na', MASK_SURFACE_START, MASK_ADJ_NA);
	add('じゃない', '', 'adjna_neg', 'Phủ định tính từ -na (〜じゃない)', MASK_SURFACE_START, MASK_ADJ_NA);
	add('ではない', '', 'adjna_neg_formal', 'Phủ định tính từ -na (〜ではない)', MASK_SURFACE_START, MASK_ADJ_NA);
	add('だったら', '', 'adjna_cond_tara', 'Điều kiện tính từ -na (〜だったら)', MASK_SURFACE_START, MASK_ADJ_NA);
	add('だった', '', 'adjna_past', 'Quá khứ tính từ -na (〜だった)', MASK_SURFACE_START, MASK_ADJ_NA);
	add('でした', '', 'adjna_polite_past', 'Quá khứ lịch sự tính từ -na (〜でした)', MASK_SURFACE_START, MASK_ADJ_NA);
	add('です', '', 'adjna_polite', 'Thể lịch sự tính từ -na (〜です)', MASK_SURFACE_START, MASK_ADJ_NA);
	add('だ', '', 'adjna_dict', 'Thể từ điển tính từ -na (〜だ)', MASK_SURFACE_START, MASK_ADJ_NA);
	add('な', '', 'adjna_attributive', 'Định ngữ tính từ -na (〜な)', MASK_SURFACE_START, MASK_ADJ_NA);

	// Layer B: Progressive, completion, preparation & colloquial te-auxiliaries
	add('ています', 'て', 'te_imasu', 'Tiếp diễn lịch sự (〜ています)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('でいます', 'で', 'de_imasu', 'Tiếp diễn lịch sự (〜でいます)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('ている', 'て', 'te_iru', 'Tiếp diễn / Trạng thái (〜ている)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('でいる', 'で', 'de_iru', 'Tiếp diễn / Trạng thái (〜でいる)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('ていない', 'て', 'te_inai', 'Phủ định tiếp diễn (〜ていない)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('でいない', 'で', 'de_inai', 'Phủ định tiếp diễn (〜でいない)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('ていた', 'て', 'te_ita', 'Quá khứ tiếp diễn (〜ていた)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('でいた', 'で', 'de_ita', 'Quá khứ tiếp diễn (〜でいた)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('てる', 'て', 'teru_colloq', 'Tiếp diễn rút gọn khẩu ngữ (〜てる)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('でる', 'で', 'deru_colloq', 'Tiếp diễn rút gọn khẩu ngữ (〜でる)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('てた', 'て', 'teta_colloq', 'Quá khứ tiếp diễn rút gọn (〜てた)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('でた', 'で', 'deta_colloq', 'Quá khứ tiếp diễn rút gọn (〜でた)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('てしまう', 'て', 'te_shimau', 'Hoàn tất / Lỡ làm (〜てしまう)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('でしまう', 'で', 'de_shimau', 'Hoàn tất / Lỡ làm (〜でしまう)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('てしまった', 'て', 'te_shimatta', 'Đã hoàn tất / Lỡ làm (〜てしまった)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('でしまった', 'で', 'de_shimatta', 'Đã hoàn tất / Lỡ làm (〜でしまった)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('ちゃった', 'て', 'chatta_colloq', 'Khẩu ngữ rút gọn của 〜てしまった', MASK_SURFACE_START, MASK_ICHIDAN);
	add('じゃった', 'で', 'jatta_colloq', 'Khẩu ngữ rút gọn của 〜でしまった', MASK_SURFACE_START, MASK_ICHIDAN);
	add('ちゃう', 'て', 'chau_colloq', 'Khẩu ngữ rút gọn của 〜てしまう', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('じゃう', 'で', 'jau_colloq', 'Khẩu ngữ rút gọn của 〜でしまう', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('ておく', 'て', 'te_oku', 'Làm sẵn trước (〜ておく)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('でおく', 'で', 'de_oku', 'Làm sẵn trước (〜でおく)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('てみる', 'て', 'te_miru', 'Thử làm (〜てみる)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('でみる', 'で', 'de_miru', 'Thử làm (〜でみる)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('てください', 'て', 'te_kudasai', 'Yêu cầu lịch sự (〜てください)', MASK_SURFACE_START, MASK_ICHIDAN);
	add('でください', 'で', 'de_kudasai', 'Yêu cầu lịch sự (〜でください)', MASK_SURFACE_START, MASK_ICHIDAN);

	// Layer C: Ichidan & auxiliary stems
	add('ない', 'る', 'ichidan_neg', 'Phủ định (〜ない)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('ます', 'る', 'ichidan_polite', 'Thể lịch sự (〜ます)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('たい', 'る', 'ichidan_tai', 'Mong muốn (〜たい)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('すぎる', 'る', 'ichidan_sugiru', 'Quá mức (〜すぎる)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('すぎ', 'る', 'ichidan_sugi', 'Quá mức (〜すぎ)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('た', 'る', 'ichidan_past', 'Quá khứ (〜た)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('て', 'る', 'ichidan_te', 'Thể nối tiếp (〜て)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('たら', 'る', 'ichidan_tara', 'Điều kiện (〜たら)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('れば', 'る', 'ichidan_ba', 'Điều kiện giả định (〜れば)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('よう', 'る', 'ichidan_volitional', 'Ý chí (〜よう)', MASK_SURFACE_START, MASK_ICHIDAN);
	add('ろ', 'る', 'ichidan_imperative', 'Mệnh lệnh (〜ろ)', MASK_SURFACE_START, MASK_ICHIDAN);
	add('るな', 'る', 'verb_prohibitive_ru', 'Thể cấm chỉ (〜るな)', MASK_SURFACE_START, MASK_ICHIDAN | MASK_GODAN_RU | MASK_SURU | MASK_KURU);

	add('させられる', 'る', 'ichidan_caus_pass', 'Bị động sai khiến (〜させられる)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('られる', 'る', 'ichidan_pass_pot', 'Bị động / Khả năng (〜られる)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('れる', 'る', 'ichidan_ranuki', 'Khả năng rút gọn Ra-nuki (〜れる)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('させる', 'る', 'ichidan_causative', 'Sai khiến (〜させる)', MASK_ANY_OUTER, MASK_ICHIDAN);
	add('すぎる', 'い', 'adji_sugiru', 'Quá mức tính từ -i (〜すぎる)', MASK_ANY_OUTER, MASK_ADJ_I);
	add('すぎる', '', 'adjna_sugiru', 'Quá mức tính từ -na (〜すぎる)', MASK_ANY_OUTER, MASK_ADJ_NA);

	// Layer D: Suru & Kuru irregular verbs
	add('させられる', 'する', 'suru_caus_pass', 'Bị động sai khiến (する → させられる)', MASK_ANY_OUTER, MASK_SURU);
	add('される', 'する', 'suru_passive', 'Bị động (する → される)', MASK_ANY_OUTER, MASK_SURU);
	add('させる', 'する', 'suru_causative', 'Sai khiến (する → させる)', MASK_ANY_OUTER, MASK_SURU);
	add('できる', 'する', 'suru_potential', 'Khả năng (する → できる)', MASK_ANY_OUTER, MASK_SURU);
	add('します', 'する', 'suru_polite', 'Lịch sự (する → します)', MASK_ANY_OUTER, MASK_SURU);
	add('しない', 'する', 'suru_neg', 'Phủ định (する → しない)', MASK_ANY_OUTER, MASK_SURU);
	add('したい', 'する', 'suru_tai', 'Mong muốn (する → したい)', MASK_ANY_OUTER, MASK_SURU);
	add('しすぎる', 'する', 'suru_sugiru', 'Quá mức (する → しすぎる)', MASK_ANY_OUTER, MASK_SURU);
	add('した', 'する', 'suru_past', 'Quá khứ (する → した)', MASK_ANY_OUTER, MASK_SURU);
	add('して', 'する', 'suru_te', 'Thể nối tiếp (する → して)', MASK_ANY_OUTER, MASK_SURU);
	add('したら', 'する', 'suru_tara', 'Điều kiện (する → したら)', MASK_ANY_OUTER, MASK_SURU);
	add('すれば', 'する', 'suru_ba', 'Điều kiện giả định (する → すれば)', MASK_ANY_OUTER, MASK_SURU);
	add('しよう', 'する', 'suru_volitional', 'Ý chí (する → しよう)', MASK_SURFACE_START, MASK_SURU);
	add('しろ', 'する', 'suru_imperative', 'Mệnh lệnh (する → しろ)', MASK_SURFACE_START, MASK_SURU);

	for (const [prefix, base] of [
		['来', '来る'],
		['', 'くる']
	] as const) {
		const kPre = (hira: string) => (prefix ? prefix : hira);
		add(`${kPre('こ')}させられる`, base, 'kuru_caus_pass', 'Bị động sai khiến của 来る', MASK_ANY_OUTER, MASK_KURU);
		add(`${kPre('こ')}られる`, base, 'kuru_pass_pot', 'Bị động / Khả năng của 来る', MASK_ANY_OUTER, MASK_KURU);
		add(`${kPre('こ')}れる`, base, 'kuru_ranuki', 'Khả năng rút gọn của 来る', MASK_ANY_OUTER, MASK_KURU);
		add(`${kPre('こ')}させる`, base, 'kuru_causative', 'Sai khiến của 来る', MASK_ANY_OUTER, MASK_KURU);
		add(`${kPre('き')}ます`, base, 'kuru_polite', 'Lịch sự của 来る', MASK_ANY_OUTER, MASK_KURU);
		add(`${kPre('こ')}ない`, base, 'kuru_neg', 'Phủ định của 来る', MASK_ANY_OUTER, MASK_KURU);
		add(`${kPre('き')}たい`, base, 'kuru_tai', 'Mong muốn của 来る', MASK_ANY_OUTER, MASK_KURU);
		add(`${kPre('き')}た`, base, 'kuru_past', 'Quá khứ của 来る', MASK_ANY_OUTER, MASK_KURU);
		add(`${kPre('き')}て`, base, 'kuru_te', 'Thể nối tiếp của 来る', MASK_ANY_OUTER, MASK_KURU);
		add(`${kPre('き')}たら`, base, 'kuru_tara', 'Điều kiện của 来る', MASK_ANY_OUTER, MASK_KURU);
		add(`${kPre('く')}れば`, base, 'kuru_ba', 'Điều kiện giả định của 来る', MASK_ANY_OUTER, MASK_KURU);
		add(`${kPre('こ')}よう`, base, 'kuru_volitional', 'Ý chí của 来る', MASK_SURFACE_START, MASK_KURU);
		add(`${kPre('こ')}い`, base, 'kuru_imperative', 'Mệnh lệnh của 来る', MASK_SURFACE_START, MASK_KURU);
	}

	// Layer E: All 9 Godan verb rows + 行く / honorific -aru exceptions
	const godanSpecs: Array<{
		base: string;
		a: string;
		i: string;
		e: string;
		o: string;
		te: string;
		ta: string;
		mask: number;
	}> = [
		{ base: 'う', a: 'わ', i: 'い', e: 'え', o: 'おう', te: 'って', ta: 'った', mask: MASK_GODAN_U },
		{ base: 'く', a: 'か', i: 'き', e: 'け', o: 'こう', te: 'いて', ta: 'いた', mask: MASK_GODAN_KU },
		{ base: 'ぐ', a: 'が', i: 'ぎ', e: 'げ', o: 'ごう', te: 'いで', ta: 'いだ', mask: MASK_GODAN_GU },
		{ base: 'す', a: 'さ', i: 'し', e: 'せ', o: 'そう', te: 'して', ta: 'した', mask: MASK_GODAN_SU },
		{ base: 'つ', a: 'た', i: 'ち', e: 'て', o: 'とう', te: 'って', ta: 'った', mask: MASK_GODAN_TSU },
		{ base: 'ぬ', a: 'な', i: 'に', e: 'ね', o: 'のう', te: 'んで', ta: 'んだ', mask: MASK_GODAN_NU },
		{ base: 'ぶ', a: 'ば', i: 'び', e: 'べ', o: 'ぼう', te: 'んで', ta: 'んだ', mask: MASK_GODAN_BU },
		{ base: 'む', a: 'ま', i: 'み', e: 'め', o: 'もう', te: 'んで', ta: 'んだ', mask: MASK_GODAN_MU },
		{ base: 'る', a: 'ら', i: 'り', e: 'れ', o: 'ろう', te: 'って', ta: 'った', mask: MASK_GODAN_RU }
	];

	for (const gs of godanSpecs) {
		add(`${gs.a}せられる`, gs.base, 'godan_caus_pass', `Bị động sai khiến (〜${gs.a}せられる → 〜${gs.base})`, MASK_ANY_OUTER, gs.mask);
		if (gs.base !== 'す') {
			add(`${gs.a}される`, gs.base, 'godan_caus_pass_short', `Bị động sai khiến rút gọn (〜${gs.a}される → 〜${gs.base})`, MASK_ANY_OUTER, gs.mask);
		}
		add(`${gs.a}れる`, gs.base, 'godan_passive', `Thể bị động (〜${gs.a}れる → 〜${gs.base})`, MASK_ANY_OUTER, gs.mask);
		add(`${gs.a}せる`, gs.base, 'godan_causative', `Thể sai khiến (〜${gs.a}せる → 〜${gs.base})`, MASK_ANY_OUTER, gs.mask);
		add(`${gs.a}ない`, gs.base, 'godan_neg', `Thể phủ định (〜${gs.a}ない → 〜${gs.base})`, MASK_ANY_OUTER, gs.mask);
		add(`${gs.i}ます`, gs.base, 'godan_polite', `Thể lịch sự (〜${gs.i}ます → 〜${gs.base})`, MASK_ANY_OUTER, gs.mask);
		add(`${gs.i}たい`, gs.base, 'godan_tai', `Thể mong muốn (〜${gs.i}たい → 〜${gs.base})`, MASK_ANY_OUTER, gs.mask);
		add(`${gs.i}すぎる`, gs.base, 'godan_sugiru', `Quá mức (〜${gs.i}すぎる → 〜${gs.base})`, MASK_ANY_OUTER, gs.mask);
		add(`${gs.e}る`, gs.base, 'godan_potential', `Thể khả năng (〜${gs.e}る → 〜${gs.base})`, MASK_ANY_OUTER, gs.mask);
		add(`${gs.e}ば`, gs.base, 'godan_ba', `Điều kiện giả định (〜${gs.e}ば → 〜${gs.base})`, MASK_ANY_OUTER, gs.mask);
		add(gs.e, gs.base, 'godan_imperative', `Thể mệnh lệnh (〜${gs.e} → 〜${gs.base})`, MASK_SURFACE_START, gs.mask);
		if (gs.base !== 'る') {
			add(`${gs.base}な`, gs.base, 'godan_prohibitive', `Thể cấm chỉ (〜${gs.base}な → 〜${gs.base})`, MASK_SURFACE_START, gs.mask);
		}
		add(gs.o, gs.base, 'godan_volitional', `Thể ý chí (〜${gs.o} → 〜${gs.base})`, MASK_SURFACE_START, gs.mask);
		add(gs.te, gs.base, 'godan_te', `Thể て biến âm (〜${gs.te} → 〜${gs.base})`, MASK_ANY_OUTER, gs.mask);
		add(`${gs.ta}ら`, gs.base, 'godan_tara', `Điều kiện (〜${gs.ta}ら → 〜${gs.base})`, MASK_ANY_OUTER, gs.mask);
		add(gs.ta, gs.base, 'godan_past', `Thể quá khứ biến âm (〜${gs.ta} → 〜${gs.base})`, MASK_ANY_OUTER, gs.mask);
	}

	add('います', 'る', 'honorific_aru_polite', 'Thể lịch sự kính ngữ nhóm -aru', MASK_ANY_OUTER, MASK_GODAN_RU);
	add('いたい', 'る', 'honorific_aru_tai', 'Thể mong muốn kính ngữ nhóm -aru', MASK_ANY_OUTER, MASK_GODAN_RU);
	for (const stem of ['くださ', '下さ', 'なさ', 'いらっしゃ', 'おっしゃ', 'ござ']) {
		add(`${stem}い`, `${stem}る`, 'honorific_aru_imperative', `Thể mệnh lệnh kính ngữ (${stem}い → ${stem}る)`, MASK_SURFACE_START, MASK_GODAN_RU);
	}

	for (const [stem, base] of [
		['行', '行く'],
		['い', 'いく'],
		['ゆ', 'ゆく']
	] as const) {
		add(`${stem}って`, base, 'iku_te', 'Thể て âm tiện đặc biệt của 行く', MASK_ANY_OUTER, MASK_GODAN_IKU | MASK_GODAN_KU);
		add(`${stem}った`, base, 'iku_past', 'Thể quá khứ âm tiện đặc biệt của 行く', MASK_ANY_OUTER, MASK_GODAN_IKU | MASK_GODAN_KU);
		add(`${stem}ったら`, base, 'iku_tara', 'Điều kiện âm tiện đặc biệt của 行く', MASK_ANY_OUTER, MASK_GODAN_IKU | MASK_GODAN_KU);
	}

	return rules;
}

const LOCAL_DEINFLECT_RULES = buildLocalDeinflectRules();

function isEntrySuruCapableLocal(entry: VocabEntry): boolean {
	if (entry.posGroup === 'suru') return true;
	return (entry.posTags ?? []).some((t) => {
		const lower = t.toLowerCase();
		return lower === 'vs' || lower.startsWith('vs-');
	});
}

function isVocabCompatibleWithMask(entry: VocabEntry, candidate: string, mask: number): boolean {
	if (isEntrySuruCapableLocal(entry) && (mask & MASK_SURU) !== 0) {
		return true;
	}
	const pg = inferPosGroupFromEntry(entry);
	switch (pg) {
		case 'ichidan':
			return (mask & MASK_ICHIDAN) !== 0;
		case 'suru':
			return (mask & MASK_SURU) !== 0;
		case 'kuru':
			return (mask & MASK_KURU) !== 0;
		case 'adj-i':
			return (mask & (MASK_ADJ_I | MASK_ADJ_II)) !== 0;
		case 'adj-na':
			return (mask & MASK_ADJ_NA) !== 0;
		case 'godan': {
			if ((mask & MASK_ALL_GODAN) === 0) return false;
			const checkWord = wanakana.toHiragana(entry.kanaReading || candidate);
			const last = checkWord.slice(-1);
			switch (last) {
				case 'う':
					return (mask & MASK_GODAN_U) !== 0;
				case 'く':
					return (mask & (MASK_GODAN_KU | MASK_GODAN_IKU)) !== 0;
				case 'ぐ':
					return (mask & MASK_GODAN_GU) !== 0;
				case 'す':
					return (mask & MASK_GODAN_SU) !== 0;
				case 'つ':
					return (mask & MASK_GODAN_TSU) !== 0;
				case 'ぬ':
					return (mask & MASK_GODAN_NU) !== 0;
				case 'ぶ':
					return (mask & MASK_GODAN_BU) !== 0;
				case 'む':
					return (mask & MASK_GODAN_MU) !== 0;
				case 'る':
					return (mask & MASK_GODAN_RU) !== 0;
				default:
					return false;
			}
		}
		default:
			return false;
	}
}

function matchLocalDeinflectCandidate(
	originalSurface: string,
	candidate: string,
	allowedMask: number,
	steps: DeinflectionStep[]
): DeinflectionChain | undefined {
	let entry = vocabByExactKey.get(candidate);

	// Support Suru nouns stored without trailing する (e.g. 勉強しています -> 勉強)
	if (!entry && (allowedMask & MASK_SURU) !== 0 && candidate.endsWith('する')) {
		const nounBase = candidate.slice(0, -2);
		if (nounBase) {
			const e2 = vocabByExactKey.get(nounBase);
			if (e2 && isEntrySuruCapableLocal(e2)) {
				entry = e2;
			}
		}
	}

	// Support いい <-> よい / 良い dictionary storage
	if (!entry && (allowedMask & MASK_ADJ_II) !== 0 && candidate.endsWith('いい')) {
		const yoi = `${candidate.slice(0, -2)}よい`;
		entry = vocabByExactKey.get(yoi) ?? vocabByExactKey.get(`${candidate.slice(0, -2)}良い`);
	}

	if (!entry || !isVocabCompatibleWithMask(entry, candidate, allowedMask)) {
		return undefined;
	}

	const chainVi = steps.map((s) => s.ruleLabelVi);
	chainVi.push(`Nguyên mẫu: ${entry.kanjiHeadword}`);

	return {
		surface: originalSurface,
		matchedBaseForm: entry.kanjiHeadword,
		kanaReading: entry.kanaReading,
		dictEntryId: entry.id,
		posGroup: inferPosGroupFromEntry(entry),
		chainVi,
		steps
	};
}

export function detectLocalDeinflection(query: string): DeinflectionChain | undefined {
	const raw = query.trim();
	if (!raw) return undefined;

	const q =
		ASCII_ROMAJI_RE.test(raw) && !VIETNAMESE_DIACRITIC_RE.test(raw) && wanakana.isRomaji(raw)
			? wanakana.toHiragana(raw)
			: wanakana.isKatakana(raw)
				? wanakana.toHiragana(raw)
				: raw;

	const charLen = Array.from(q).length;
	if (charLen < 2 || charLen > 32) return undefined;

	// If already an exact dictionary headword or reading, no de-inflection banner needed
	const exact = vocabByExactKey.get(q);
	if (exact && (exact.kanjiHeadword === q || wanakana.toHiragana(exact.kanaReading) === q)) {
		return undefined;
	}

	const maxDepth = 4;
	const queue: Array<{
		surface: string;
		mask: number;
		depth: number;
		steps: DeinflectionStep[];
	}> = [{ surface: q, mask: MASK_SURFACE_START, depth: 0, steps: [] }];
	const visited = new Map<string, number>([[q, MASK_SURFACE_START]]);

	for (let head = 0; head < queue.length; head++) {
		const cur = queue[head]!;
		if (cur.depth >= maxDepth) continue;

		for (const rule of LOCAL_DEINFLECT_RULES) {
			if ((cur.mask & rule.fromMask) === 0) continue;
			if (!cur.surface.endsWith(rule.suffix)) continue;

			const stem = cur.surface.slice(0, cur.surface.length - rule.suffix.length);
			const candidate = `${stem}${rule.replacement}`;
			if (!candidate || candidate === cur.surface) continue;
			if (candidate.length === 1 && !KANJI_CHAR_RE.test(candidate)) continue;

			const nextSteps: DeinflectionStep[] = [
				...cur.steps,
				{
					fromSurface: cur.surface,
					toSurface: candidate,
					ruleKey: rule.ruleKey,
					ruleLabelVi: rule.labelVi
				}
			];

			const matched = matchLocalDeinflectCandidate(raw, candidate, rule.toMask, nextSteps);
			if (matched) return matched;

			const nextFromMask = rule.toMask & (MASK_ICHIDAN | MASK_ADJ_I);
			if (nextFromMask !== 0 && cur.depth + 1 < maxDepth) {
				const prevMask = visited.get(candidate) ?? 0;
				if ((prevMask & nextFromMask) !== nextFromMask) {
					visited.set(candidate, prevMask | nextFromMask);
					queue.push({
						surface: candidate,
						mask: nextFromMask,
						depth: cur.depth + 1,
						steps: nextSteps
					});
				}
			}
		}
	}

	return undefined;
}

function enrichVocabConjugationsLocal(v: VocabEntry): VocabEntry {
	if (v.conjugations && v.conjugations.length > 0) return v;
	const pg = inferPosGroupFromEntry(v);
	return {
		...v,
		posGroup: pg || v.posGroup,
		conjugations: pg ? generate15ConjugationsLocal(v.kanjiHeadword, v.kanaReading, pg) : []
	};
}

function detectQueryScript(raw: string): string {
	if (!raw) return 'empty';
	if (VIETNAMESE_DIACRITIC_RE.test(raw)) return 'vietnamese';
	const hasKanji = KANJI_CHAR_RE.test(raw);
	const hasKana = /[\u3040-\u30ff]/.test(raw);
	if (hasKanji && hasKana) return 'kanji_kana';
	if (hasKanji) return 'kanji';
	if (wanakana.isHiragana(raw)) return 'hiragana';
	if (wanakana.isKatakana(raw)) return 'katakana';
	if (ASCII_ROMAJI_RE.test(raw) && wanakana.isRomaji(raw)) return 'romaji';
	return 'ja_vi';
}

function allTokensContained(haystack: string, tokens: string[]): boolean {
	if (tokens.length === 0) return false;
	for (const tok of tokens) {
		if (!haystack.includes(tok)) return false;
	}
	return true;
}

function localFallbackSearch(params: {
	q: string;
	tab: SearchTab;
	dir: SearchDirection;
	jlpt?: string;
	radicals?: string[];
	limit?: number;
}): SearchResponse {
	const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
	const rawQ = params.q.trim();
	const limit = Math.min(100, Math.max(1, params.limit ?? 24));
	const jlptNorm = (params.jlpt ?? '').trim().toUpperCase();
	const cleanRadicals = (params.radicals ?? []).map((r) => r.trim()).filter(Boolean);

	const script = detectQueryScript(rawQ);
	const isRomajiCandidate =
		rawQ.length > 0 &&
		!VIETNAMESE_DIACRITIC_RE.test(rawQ) &&
		ASCII_ROMAJI_RE.test(rawQ) &&
		wanakana.isRomaji(rawQ);
	const romajiConverted = isRomajiCandidate ? wanakana.toHiragana(rawQ) : undefined;

	const deinflectionHint = params.dir !== 'vija' ? detectLocalDeinflection(rawQ) : undefined;
	const effectiveQ = deinflectionHint?.matchedBaseForm ?? rawQ;
	const effectiveLower = effectiveQ.toLowerCase();
	const folded = foldVietnamese(effectiveQ);
	const foldedTokens = folded.split(/\s+/).filter((t) => t.length > 0);
	const hira =
		deinflectionHint?.kanaReading
			? wanakana.toHiragana(deinflectionHint.kanaReading)
			: romajiConverted
				? romajiConverted
				: wanakana.isJapanese(effectiveQ)
					? wanakana.toHiragana(effectiveQ)
					: effectiveLower;
	const cleanGrammarQ = cleanGrammarTitleLocal(effectiveQ);
	const cleanGrammarHira =
		romajiConverted && !KANJI_CHAR_RE.test(cleanGrammarQ)
			? romajiConverted
			: wanakana.toHiragana(cleanGrammarQ).toLowerCase();
	const isPureJapanese =
		script === 'kanji' || script === 'hiragana' || script === 'katakana' || script === 'kanji_kana';
	const isPureVi = script === 'vietnamese' || rawQ.includes(' ');
	const requireJaJa = params.tab === 'jaja';

	// 1. Score Vocab / Ja-Ja pool
	const scoredVocab: Array<{ score: number; freq: number; entry: VocabEntry }> = [];
	for (const rec of indexedVocab) {
		if (jlptNorm && rec.jlptUpper !== jlptNorm) continue;
		if (requireJaJa && !rec.hasJaJa) continue;

		if (!effectiveQ) {
			scoredVocab.push({ score: 100, freq: rec.freqRank, entry: rec.entry });
			continue;
		}

		let score = 0;

		if (deinflectionHint && (rec.entry.id === deinflectionHint.dictEntryId || rec.entry.kanjiHeadword === deinflectionHint.matchedBaseForm)) {
			score = 960;
		}

		if (params.dir !== 'vija' && !isPureVi) {
			if (
				rec.entry.kanjiHeadword === effectiveQ ||
				rec.kanaHira === hira ||
				(isRomajiCandidate && rec.romajiLower === effectiveLower)
			) {
				score = Math.max(score, 1000);
			} else if (
				rec.headwordLower.startsWith(effectiveLower) ||
				rec.kanaHira.startsWith(hira) ||
				(isRomajiCandidate && rec.romajiLower.startsWith(effectiveLower))
			) {
				score = Math.max(score, 760);
			} else if (
				rec.headwordLower.includes(effectiveLower) ||
				rec.kanaHira.includes(hira) ||
				(isRomajiCandidate && rec.romajiLower.includes(effectiveLower))
			) {
				score = Math.max(score, 480);
			}
			if (requireJaJa && rec.sensesJaText.includes(effectiveQ)) {
				score = Math.max(score, 520);
			}
		}

		if (params.dir !== 'javi' && !isPureJapanese && folded.length > 0) {
			const viBoost = params.dir === 'vija' ? 120 : 0;
			if (rec.sinoFolded === folded) {
				score = Math.max(score, 950 + viBoost);
			} else if (
				rec.primaryGlossFolded === folded ||
				rec.primaryGlossFolded.startsWith(`${folded};`) ||
				rec.primaryGlossFolded.startsWith(`${folded},`)
			) {
				score = Math.max(score, 900 + viBoost);
			} else if (rec.sinoFolded.startsWith(folded) && folded.length >= 2) {
				score = Math.max(score, 700 + viBoost);
			} else if (rec.primaryGlossFolded.includes(folded) && folded.length >= 2) {
				score = Math.max(score, 620 + viBoost);
			} else if (rec.sinoFolded.includes(folded) && folded.length >= 2) {
				score = Math.max(score, 580 + viBoost);
			} else if (rec.glossesFolded.includes(folded) && folded.length >= 2) {
				score = Math.max(score, 520 + viBoost);
			} else if (
				foldedTokens.length >= 2 &&
				(allTokensContained(rec.glossesFolded, foldedTokens) ||
					allTokensContained(rec.sinoFolded, foldedTokens))
			) {
				score = Math.max(score, 450 + viBoost);
			}
		}

		if (score > 0) {
			scoredVocab.push({
				score: score + 100 / (rec.freqRank + 10),
				freq: rec.freqRank,
				entry: rec.entry
			});
		}
	}
	scoredVocab.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.freq - b.freq));
	const vocabItems = scoredVocab.slice(0, limit).map((s) => enrichVocabConjugationsLocal(s.entry));

	// 2. Score Kanji pool (with radical intersection & multi-Kanji extraction)
	const extractedKanji = extractKanjiCharsLocal(effectiveQ);
	const extractedOrderMap = new Map<string, number>();
	extractedKanji.forEach((ch, idx) => extractedOrderMap.set(ch, idx));

	const hiraExact = hira ? `\u0001${hira}\u0001` : '';
	const hiraPrefix = hira ? `\u0001${hira}` : '';
	const romExact = isRomajiCandidate && effectiveLower ? `\u0001${effectiveLower}\u0001` : '';
	const romPrefix = isRomajiCandidate && effectiveLower ? `\u0001${effectiveLower}` : '';

	const scoredKanji: Array<{ score: number; strokes: number; freq: number; entry: KanjiEntry }> = [];
	for (const rec of indexedKanji) {
		if (jlptNorm && rec.jlptUpper !== jlptNorm) continue;
		if (cleanRadicals.length > 0) {
			let matchesAll = true;
			for (const r of cleanRadicals) {
				if (!rec.radicalSet.has(r)) {
					matchesAll = false;
					break;
				}
			}
			if (!matchesAll) continue;
		}

		if (!effectiveQ) {
			scoredKanji.push({
				score: 100,
				strokes: rec.entry.strokeCount ?? 99,
				freq: rec.freqRank,
				entry: rec.entry
			});
			continue;
		}

		let score = 0;
		const extractedIdx = extractedOrderMap.get(rec.entry.char);
		if (extractedIdx !== undefined) {
			score = 1000 - extractedIdx * 5;
		} else if (folded.length > 0 && rec.sinoFolded === folded) {
			score = 960;
		} else if (hiraExact !== '' && rec.readingsHiraPacked.includes(hiraExact)) {
			score = 860;
		} else if (romExact !== '' && rec.readingsRomajiPacked.includes(romExact)) {
			score = 840;
		} else if (folded.length >= 2 && rec.sinoFolded.startsWith(folded)) {
			score = 720;
		} else if (hiraPrefix !== '' && rec.readingsHiraPacked.includes(hiraPrefix)) {
			score = 680;
		} else if (romPrefix !== '' && rec.readingsRomajiPacked.includes(romPrefix)) {
			score = 650;
		} else if (folded.length >= 2 && rec.meaningFolded.includes(folded)) {
			score = 560;
		} else if (folded.length >= 2 && rec.sinoFolded.includes(folded)) {
			score = 520;
		} else if (foldedTokens.length >= 2 && allTokensContained(rec.meaningFolded, foldedTokens)) {
			score = 460;
		}

		if (score > 0) {
			scoredKanji.push({
				score: score + 50 / (rec.freqRank + 5),
				strokes: rec.entry.strokeCount ?? 99,
				freq: rec.freqRank,
				entry: rec.entry
			});
		}
	}
	scoredKanji.sort((a, b) => {
		if (!effectiveQ) {
			if (a.strokes !== b.strokes) return a.strokes - b.strokes;
			return a.freq - b.freq;
		}
		if (b.score !== a.score) return b.score - a.score;
		return a.freq - b.freq;
	});
	const kanjiItems = scoredKanji.slice(0, limit).map((s) => s.entry);

	// 3. Score Grammar pool
	const scoredGrammar: Array<{ score: number; sortOrder: number; entry: GrammarEntry }> = [];
	for (const rec of indexedGrammar) {
		if (jlptNorm && rec.jlptUpper !== jlptNorm) continue;
		if (!cleanGrammarQ) {
			scoredGrammar.push({ score: 100, sortOrder: rec.sortOrder, entry: rec.entry });
			continue;
		}

		let score = 0;
		if (rec.titleClean === cleanGrammarQ || rec.titleCleanHira === cleanGrammarHira) {
			score = 1000;
		} else if (
			rec.titleClean.startsWith(cleanGrammarQ) ||
			rec.titleCleanHira.startsWith(cleanGrammarHira) ||
			(isRomajiCandidate && rec.titleRomaji.startsWith(effectiveLower))
		) {
			score = 820;
		} else if (
			rec.entry.title.includes(cleanGrammarQ) ||
			rec.titleCleanHira.includes(cleanGrammarHira) ||
			(isRomajiCandidate && rec.titleRomaji.includes(effectiveLower))
		) {
			score = 680;
		} else if (folded.length >= 2 && rec.meaningFolded.includes(folded)) {
			score = 640;
		} else if (folded.length >= 2 && rec.explanationFolded.includes(folded)) {
			score = 520;
		} else if (
			foldedTokens.length >= 2 &&
			(allTokensContained(rec.meaningFolded, foldedTokens) ||
				allTokensContained(rec.explanationFolded, foldedTokens))
		) {
			score = 480;
		}

		if (score > 0) {
			scoredGrammar.push({ score, sortOrder: rec.sortOrder, entry: rec.entry });
		}
	}
	scoredGrammar.sort((a, b) =>
		b.score !== a.score ? b.score - a.score : a.sortOrder - b.sortOrder
	);
	const grammarItems = scoredGrammar.slice(0, limit).map((s) => s.entry);

	// 4. Score Examples pool
	const scoredExamples: Array<{ score: number; sortOrder: number; entry: ExampleSentence }> = [];
	for (const rec of indexedExamples) {
		if (jlptNorm && rec.jlptUpper !== jlptNorm) continue;
		if (!effectiveQ) {
			scoredExamples.push({ score: 100, sortOrder: rec.sortOrder, entry: rec.entry });
			continue;
		}

		let score = 0;
		if (rec.jpText.includes(effectiveQ)) {
			score = 900;
		} else if (hira.length >= 1 && rec.jpRuby.includes(hira)) {
			score = 780;
		} else if (isRomajiCandidate && rec.romajiLower.includes(effectiveLower)) {
			score = 700;
		} else if (folded.length >= 2 && rec.viFolded.includes(folded)) {
			score = 640;
		} else if (foldedTokens.length >= 2 && allTokensContained(rec.viFolded, foldedTokens)) {
			score = 520;
		}

		if (score > 0) {
			scoredExamples.push({ score, sortOrder: rec.sortOrder, entry: rec.entry });
		}
	}
	scoredExamples.sort((a, b) =>
		b.score !== a.score ? b.score - a.score : a.sortOrder - b.sortOrder
	);
	const exampleItems = scoredExamples.slice(0, limit).map((s) => s.entry);

	const totalByTab: Record<SearchTab, number> = {
		vocab: scoredVocab.length,
		kanji: scoredKanji.length,
		grammar: scoredGrammar.length,
		examples: scoredExamples.length,
		jaja: scoredVocab.length
	};

	const elapsedMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;

	return {
		query: rawQ,
		tab: params.tab,
		direction: params.dir,
		detectedScript: script,
		romajiConverted,
		deinflectionHint,
		tookMicroseconds: Math.max(1, Math.round(elapsedMs * 1000)),
		total: totalByTab[params.tab],
		vocabItems,
		kanjiItems,
		grammarItems,
		exampleItems
	};
}

function localFallbackSuggest(params: { q: string; limit?: number }): SuggestResponse {
	const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
	const rawQ = params.q.trim();
	const limit = Math.min(30, Math.max(1, params.limit ?? 12));
	if (!rawQ) {
		return { query: rawQ, tookMicroseconds: 1, hits: [] };
	}

	const vocabBudget = Math.max(4, limit - 4);
	const search = localFallbackSearch({
		q: rawQ,
		tab: 'vocab',
		dir: 'auto',
		limit: Math.max(limit, 12)
	});

	const hits: OmniSuggestItem[] = [];
	const seen = new Set<string>();
	const pushUnique = (item: OmniSuggestItem) => {
		const key = `${item.type}:${item.headword}`;
		if (seen.has(key) || hits.length >= limit) return;
		seen.add(key);
		hits.push(item);
	};

	for (const v of (search.vocabItems ?? []).slice(0, vocabBudget)) {
		pushUnique({
			id: v.id,
			type: 'vocab',
			headword: v.kanjiHeadword,
			reading: v.kanaReading,
			sinoVietnamese: v.sinoVietnamese,
			jlptLevel: v.jlptLevel,
			shortMeaningVi: v.sensesVi?.[0]?.glossesVi?.join('; ') ?? '',
			deinflectedLabel:
				search.deinflectionHint &&
				(search.deinflectionHint.dictEntryId === v.id ||
					search.deinflectionHint.matchedBaseForm === v.kanjiHeadword)
					? search.deinflectionHint.chainVi.join(' ← ')
					: undefined
		});
	}

	for (const k of (search.kanjiItems ?? []).slice(0, 4)) {
		pushUnique({
			id: k.char,
			type: 'kanji',
			headword: k.char,
			reading: [...(k.onyomi ?? []), ...(k.kunyomi ?? [])].slice(0, 2).join('・'),
			sinoVietnamese: k.sinoVietnamese,
			jlptLevel: k.jlptLevel,
			shortMeaningVi: k.meaningVi
		});
	}

	for (const g of (search.grammarItems ?? []).slice(0, 3)) {
		pushUnique({
			id: g.id,
			type: 'grammar',
			headword: g.title,
			reading: g.functionLabelVi ?? cleanGrammarTitleLocal(g.title),
			jlptLevel: g.jlptLevel,
			shortMeaningVi: g.meaningVi
		});
	}

	// Fill any remaining slots with additional vocab hits
	for (const v of (search.vocabItems ?? []).slice(vocabBudget)) {
		if (hits.length >= limit) break;
		pushUnique({
			id: v.id,
			type: 'vocab',
			headword: v.kanjiHeadword,
			reading: v.kanaReading,
			sinoVietnamese: v.sinoVietnamese,
			jlptLevel: v.jlptLevel,
			shortMeaningVi: v.sensesVi?.[0]?.glossesVi?.join('; ') ?? ''
		});
	}

	const elapsedMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
	return {
		query: rawQ,
		tookMicroseconds: Math.max(1, Math.round(elapsedMs * 1000)),
		hits
	};
}

// =============================================================================
// High-Level Typed Domain API Functions (Go API Primary + Static Core-Seed Fallback)
// =============================================================================

export async function searchDictionary(params: {
	q: string;
	tab?: SearchTab;
	dir?: SearchDirection;
	jlpt?: string;
	radicals?: string[];
	limit?: number;
	fetchFn?: typeof fetch;
	signal?: AbortSignal;
}): Promise<SearchResponse> {
	const tab = params.tab ?? 'vocab';
	const dir = params.dir ?? 'auto';
	const limit = params.limit ?? 24;

	if (isStaticOnlyHost()) {
		await ensureStaticCoreSeedLoaded(params.fetchFn);
		throwIfAborted(params.signal);
		return localFallbackSearch({
			q: params.q,
			tab,
			dir,
			jlpt: params.jlpt,
			radicals: params.radicals,
			limit
		});
	}

	try {
		const res = await apiGet<SearchResponse>('/api/v1/dict/search', {
			params: {
				q: params.q,
				tab,
				dir,
				jlpt: params.jlpt,
				radicals: params.radicals,
				limit
			},
			fetchFn: params.fetchFn,
			signal: params.signal
		});
		return {
			...res,
			vocabItems: (res.vocabItems ?? []).map(enrichVocabConjugationsLocal)
		};
	} catch (err) {
		if (isAbortError(err)) throw err;
		await ensureStaticCoreSeedLoaded(params.fetchFn);
		throwIfAborted(params.signal);
		return localFallbackSearch({
			q: params.q,
			tab,
			dir,
			jlpt: params.jlpt,
			radicals: params.radicals,
			limit
		});
	}
}

export async function suggestDictionary(params: {
	q: string;
	limit?: number;
	fetchFn?: typeof fetch;
	signal?: AbortSignal;
}): Promise<SuggestResponse> {
	const limit = params.limit ?? 12;

	if (isStaticOnlyHost()) {
		await ensureStaticCoreSeedLoaded(params.fetchFn);
		throwIfAborted(params.signal);
		return localFallbackSuggest({ q: params.q, limit });
	}

	try {
		return await apiGet<SuggestResponse>('/api/v1/dict/suggest', {
			params: { q: params.q, limit },
			fetchFn: params.fetchFn,
			signal: params.signal
		});
	} catch (err) {
		if (isAbortError(err)) throw err;
		await ensureStaticCoreSeedLoaded(params.fetchFn);
		throwIfAborted(params.signal);
		return localFallbackSuggest({ q: params.q, limit });
	}
}

export const fetchSuggest = suggestDictionary;

export async function getKanjiDetail(
	char: string,
	fetchFn?: typeof fetch
): Promise<KanjiEntry | null> {
	const target = Array.from(char.trim())[0];
	if (!target) return null;

	if (isStaticOnlyHost()) {
		await ensureStaticCoreSeedLoaded(fetchFn);
		return kanjiByChar.get(target) ?? null;
	}

	try {
		return await apiGet<KanjiEntry>(`/api/v1/kanji/${encodeURIComponent(target)}`, { fetchFn });
	} catch {
		await ensureStaticCoreSeedLoaded(fetchFn);
		return kanjiByChar.get(target) ?? null;
	}
}

export const fetchKanjiDetail = getKanjiDetail;

export async function listRadicals(fetchFn?: typeof fetch): Promise<Radical214[]> {
	if (isStaticOnlyHost()) {
		await ensureStaticCoreSeedLoaded(fetchFn);
		return getMergedRadicalsPool();
	}

	try {
		const res = await apiGet<Radical214[] | { radicals: Radical214[] }>('/api/v1/dict/radicals', {
			fetchFn
		});
		const list = Array.isArray(res) ? res : (res.radicals ?? []);
		if (list.length > 0) return list;
		await ensureStaticCoreSeedLoaded(fetchFn);
		return getMergedRadicalsPool();
	} catch {
		await ensureStaticCoreSeedLoaded(fetchFn);
		return getMergedRadicalsPool();
	}
}

export const fetchRadicals = listRadicals;

export async function conjugateWord(
	req: ConjugateRequest,
	fetchFn?: typeof fetch
): Promise<ConjugateResponse> {
	if (isStaticOnlyHost()) {
		return {
			headword: req.headword,
			readingHira: req.readingHira,
			posGroup: req.posGroup,
			forms: generate15ConjugationsLocal(req.headword, req.readingHira, req.posGroup)
		};
	}

	try {
		return await apiPost<ConjugateResponse>('/api/v1/nlp/conjugate', req, { fetchFn });
	} catch {
		return {
			headword: req.headword,
			readingHira: req.readingHira,
			posGroup: req.posGroup,
			forms: generate15ConjugationsLocal(req.headword, req.readingHira, req.posGroup)
		};
	}
}

// =============================================================================
// Kagome v2 Morphological Tokenizer API + Offline Segmenter Fallback
// =============================================================================

export async function tokenizeJapaneseText(
	req: TokenizeRequest,
	options: { signal?: AbortSignal; fetchFn?: typeof fetch } = {}
): Promise<TokenizeResponse> {
	if (isStaticOnlyHost()) {
		await ensureStaticCoreSeedLoaded(options.fetchFn);
		throwIfAborted(options.signal);
		return fallbackLocalTokenize(req.text);
	}

	try {
		return await apiPost<TokenizeResponse>('/api/v1/nlp/tokenize', req, options);
	} catch (err) {
		if (isAbortError(err)) throw err;
		await ensureStaticCoreSeedLoaded(options.fetchFn);
		throwIfAborted(options.signal);
		return fallbackLocalTokenize(req.text);
	}
}

export const tokenizeText = tokenizeJapaneseText;

const LOCAL_TOKEN_PARTICLES = new Set([
	'は',
	'が',
	'を',
	'に',
	'で',
	'と',
	'へ',
	'も',
	'の',
	'や',
	'か',
	'ね',
	'よ'
]);
const LOCAL_TOKEN_PUNCT_RE = /[\s。、！？「」（）・…\n]/;

function fallbackLocalTokenize(text: string): TokenizeResponse {
	const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
	const tokens: TokenInfo[] = [];
	let i = 0;

	while (i < text.length) {
		const rest = text.slice(i);
		const ch = text[i]!;

		// 1. O(1) first-char bucket longest-first match over entire 1,200+ merged vocab pool
		const bucket = vocabByFirstChar.get(ch);
		let matchedVocab: VocabEntry | undefined;
		if (bucket) {
			for (const candidate of bucket) {
				if (rest.startsWith(candidate.kanjiHeadword)) {
					matchedVocab = candidate;
					break;
				}
			}
		}

		if (matchedVocab) {
			const surface = matchedVocab.kanjiHeadword;
			const readingHira = wanakana.toHiragana(matchedVocab.kanaReading || surface);
			const segs: RubySegment[] =
				matchedVocab.rubySegments && matchedVocab.rubySegments.length > 0
					? matchedVocab.rubySegments
					: KANJI_CHAR_RE.test(surface)
						? [{ t: surface, f: readingHira }]
						: [{ t: surface }];
			tokens.push({
				surface,
				baseForm: matchedVocab.kanjiHeadword,
				readingHira,
				romaji: matchedVocab.romaji ?? wanakana.toRomaji(readingHira),
				pos: matchedVocab.posLabelsVi?.[0] ?? 'Từ vựng',
				rubyNotation: matchedVocab.rubyNotation || buildAlignedRuby(surface, readingHira),
				rubySegments: segs,
				dictEntryId: matchedVocab.id,
				sinoVi: matchedVocab.sinoVietnamese,
				shortGlossVi: matchedVocab.sensesVi?.[0]?.glossesVi?.[0]
			});
			i += surface.length;
			continue;
		}

		// 2. Try matching an inflected verb/adj starting with Kanji (e.g. 食べました, 行かなかった)
		if (KANJI_CHAR_RE.test(ch)) {
			let spanEnd = i + 1;
			while (
				spanEnd < text.length &&
				spanEnd - i < 12 &&
				wanakana.isHiragana(text[spanEnd]!) &&
				!LOCAL_TOKEN_PARTICLES.has(text[spanEnd]!)
			) {
				spanEnd++;
			}
			if (spanEnd > i + 1) {
				let deinflectedMatch: { surface: string; chain: DeinflectionChain } | undefined;
				for (let endTry = spanEnd; endTry > i + 1; endTry--) {
					const probe = text.slice(i, endTry);
					const chain = detectLocalDeinflection(probe);
					if (chain) {
						deinflectedMatch = { surface: probe, chain };
						break;
					}
				}
				if (deinflectedMatch) {
					const { surface, chain } = deinflectedMatch;
					const baseEntry = vocabByExactKey.get(chain.matchedBaseForm);
					const baseKana = wanakana.toHiragana(baseEntry?.kanaReading ?? chain.kanaReading ?? surface);
					const okurigana = surface.slice(1);
					const stemKanji = surface[0]!;
					const baseStemReading =
						baseEntry && baseEntry.kanjiHeadword.startsWith(stemKanji)
							? baseKana.slice(
									0,
									Math.max(1, baseKana.length - (baseEntry.kanjiHeadword.length - 1))
								)
							: baseKana;
					const surfaceReading = `${baseStemReading}${okurigana}`;
					tokens.push({
						surface,
						baseForm: chain.matchedBaseForm,
						readingHira: surfaceReading,
						romaji: wanakana.toRomaji(surfaceReading),
						pos: baseEntry?.posLabelsVi?.[0] ?? 'Động từ / Tính từ',
						rubyNotation: buildAlignedRuby(surface, surfaceReading),
						rubySegments: [{ t: stemKanji, f: baseStemReading }, { t: okurigana }],
						dictEntryId: baseEntry?.id ?? chain.dictEntryId,
						sinoVi: baseEntry?.sinoVietnamese,
						shortGlossVi: baseEntry?.sensesVi?.[0]?.glossesVi?.[0]
					});
					i += surface.length;
					continue;
				}
			}
		}

		if (LOCAL_TOKEN_PARTICLES.has(ch)) {
			tokens.push({
				surface: ch,
				baseForm: ch,
				readingHira: ch,
				romaji:
					ch === 'は' ? 'wa' : ch === 'を' ? 'o' : ch === 'へ' ? 'e' : wanakana.toRomaji(ch),
				pos: 'Trợ từ',
				rubyNotation: ch,
				rubySegments: [{ t: ch }]
			});
			i += 1;
			continue;
		}

		if (LOCAL_TOKEN_PUNCT_RE.test(ch)) {
			tokens.push({
				surface: ch,
				baseForm: ch,
				readingHira: ch,
				romaji: ch,
				pos: 'Dấu câu',
				rubyNotation: ch,
				rubySegments: [{ t: ch }]
			});
			i += 1;
			continue;
		}

		// Group contiguous Hiragana or Katakana or single Kanji (enriched via O(1) 360+ Kanji map)
		let end = i + 1;
		if (wanakana.isHiragana(ch)) {
			while (
				end < text.length &&
				wanakana.isHiragana(text[end]!) &&
				!LOCAL_TOKEN_PARTICLES.has(text[end]!) &&
				!vocabByFirstChar.has(text[end]!)
			) {
				end++;
			}
		} else if (wanakana.isKatakana(ch)) {
			while (end < text.length && (wanakana.isKatakana(text[end]!) || text[end] === 'ー')) {
				end++;
			}
		}
		const chunk = text.slice(i, end);
		const knownKanji = chunk.length === 1 ? kanjiByChar.get(chunk) : undefined;
		const readingHira = knownKanji
			? wanakana
					.toHiragana(knownKanji.onyomi?.[0] ?? knownKanji.kunyomi?.[0] ?? chunk)
					.replace(/[.-]/g, '')
			: wanakana.isKatakana(chunk)
				? wanakana.toHiragana(chunk)
				: chunk;
		const hasKanji = KANJI_CHAR_RE.test(chunk);
		tokens.push({
			surface: chunk,
			baseForm: chunk,
			readingHira,
			romaji: wanakana.toRomaji(readingHira),
			pos: hasKanji ? 'Hán tự / Từ' : 'Cụm Kana',
			rubyNotation: hasKanji && readingHira !== chunk ? `[${chunk}]{${readingHira}}` : chunk,
			rubySegments:
				hasKanji && readingHira !== chunk ? [{ t: chunk, f: readingHira }] : [{ t: chunk }],
			sinoVi: knownKanji?.sinoVietnamese,
			shortGlossVi: knownKanji?.meaningVi
		});
		i = end;
	}

	const elapsedMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;

	return {
		charCount: text.length,
		tookMicroseconds: Math.max(1, Math.round(elapsedMs * 1000)),
		fullRubyNotation: tokens.map((t) => t.rubyNotation).join(''),
		fullRomaji: tokens
			.map((t) => t.romaji)
			.join(' ')
			.replace(/\s+([。、！？])/g, '$1'),
		tokens
	};
}

// =============================================================================
// Vietnamese Name -> Katakana / Hiragana / Auspicious Kanji Converter
// =============================================================================

const VI_SYLLABLE_KATAKANA: Record<
	string,
	{ kata: string; romaji: string; kanji?: Array<{ k: string; sv: string; read: string; mean: string }> }
> = {
	nguyen: {
		kata: 'グエン',
		romaji: 'Guen',
		kanji: [{ k: '阮', sv: 'NGUYỄN', read: 'げん', mean: 'Họ Nguyễn truyền thống' }]
	},
	tran: {
		kata: 'チャン',
		romaji: 'Chan',
		kanji: [{ k: '陳', sv: 'TRẦN', read: 'ちん', mean: 'Họ Trần, bày tỏ sự chân thành' }]
	},
	le: {
		kata: 'レ',
		romaji: 'Re',
		kanji: [{ k: '黎', sv: 'LÊ', read: 'れい', mean: 'Họ Lê, ánh bình minh' }]
	},
	pham: {
		kata: 'ファム',
		romaji: 'Famu',
		kanji: [{ k: '范', sv: 'PHẠM', read: 'はん', mean: 'Họ Phạm, khuôn phép mẫu mực' }]
	},
	hoang: {
		kata: 'ホアン',
		romaji: 'Hoan',
		kanji: [{ k: '黄', sv: 'HOÀNG', read: 'こう', mean: 'Sắc vàng cao quý, rực rỡ' }]
	},
	huynh: {
		kata: 'フイン',
		romaji: 'Fuin',
		kanji: [{ k: '黄', sv: 'HUỲNH', read: 'こう', mean: 'Ánh sáng vàng ấm áp' }]
	},
	phan: {
		kata: 'ファン',
		romaji: 'Fan',
		kanji: [{ k: '潘', sv: 'PHAN', read: 'はん', mean: 'Họ Phan, dòng nước trong lành' }]
	},
	vu: {
		kata: 'ヴー',
		romaji: 'Vuu',
		kanji: [{ k: '武', sv: 'VŨ', read: 'ぶ', mean: 'Mạnh mẽ, khí chất anh dũng' }]
	},
	vo: {
		kata: 'ヴォー',
		romaji: 'Voo',
		kanji: [{ k: '武', sv: 'VÕ', read: 'ぶ', mean: 'Khí phách hiên ngang' }]
	},
	dang: {
		kata: 'ダン',
		romaji: 'Dan',
		kanji: [{ k: '鄧', sv: 'ĐẶNG', read: 'とう', mean: 'Họ Đặng truyền thống' }]
	},
	bui: {
		kata: 'ブイ',
		romaji: 'Bui',
		kanji: [{ k: '裴', sv: 'BÙI', read: 'はい', mean: 'Họ Bùi thanh lịch' }]
	},
	do: {
		kata: 'ドー',
		romaji: 'Doo',
		kanji: [{ k: '杜', sv: 'ĐỖ', read: 'と', mean: 'Họ Đỗ vững chãi' }]
	},
	ho: {
		kata: 'ホー',
		romaji: 'Hoo',
		kanji: [{ k: '胡', sv: 'HỒ', read: 'こ', mean: 'Họ Hồ trường thọ, phúc hậu' }]
	},
	ngo: {
		kata: 'ゴー',
		romaji: 'Goo',
		kanji: [{ k: '呉', sv: 'NGÔ', read: 'ご', mean: 'Họ Ngô truyền thống' }]
	},
	duong: {
		kata: 'ズオン',
		romaji: 'Zuon',
		kanji: [{ k: '楊', sv: 'DƯƠNG', read: 'よう', mean: 'Cây dương vươn cao đón nắng' }]
	},
	minh: {
		kata: 'ミン',
		romaji: 'Min',
		kanji: [
			{ k: '明', sv: 'MINH', read: 'めい', mean: 'Sáng suốt, quang minh, trí tuệ' },
			{ k: '銘', sv: 'MINH', read: 'めい', mean: 'Khắc ghi đạo lý tốt đẹp' }
		]
	},
	tuan: {
		kata: 'トゥアン',
		romaji: 'Tuan',
		kanji: [
			{ k: '俊', sv: 'TUẤN', read: 'しゅん', mean: 'Tài năng xuất chúng, tuấn tú' },
			{ k: '駿', sv: 'TUẤN', read: 'しゅん', mean: 'Tuấn mã phi nước đại tiến xa' }
		]
	},
	anh: {
		kata: 'アイン',
		romaji: 'Ain',
		kanji: [
			{ k: '英', sv: 'ANH', read: 'えい', mean: 'Tinh anh, kiệt xuất, tài hoa' },
			{ k: '瑛', sv: 'ANH', read: 'えい', mean: 'Ánh ngọc trong sáng lấp lánh' }
		]
	},
	duc: {
		kata: 'ドゥック',
		romaji: 'Dukku',
		kanji: [{ k: '徳', sv: 'ĐỨC', read: 'とく', mean: 'Phẩm đức cao quý, nhân hậu' }]
	},
	thao: {
		kata: 'タオ',
		romaji: 'Tao',
		kanji: [{ k: '草', sv: 'THẢO', read: 'そう', mean: 'Cỏ cây tươi mát, hiếu thảo' }]
	},
	linh: {
		kata: 'リン',
		romaji: 'Rin',
		kanji: [
			{ k: '玲', sv: 'LINH', read: 'れい', mean: 'Tiếng ngọc trong trẻo tinh tế' },
			{ k: '霊', sv: 'LINH', read: 'れい', mean: 'Linh mẫn, thông tuệ' }
		]
	},
	huong: {
		kata: 'フオン',
		romaji: 'Fuon',
		kanji: [{ k: '香', sv: 'HƯƠNG', read: 'こう', mean: 'Hương thơm thanh khiết' }]
	},
	hai: {
		kata: 'ハイ',
		romaji: 'Hai',
		kanji: [{ k: '海', sv: 'HẢI', read: 'かい', mean: 'Đại dương bao la rộng lớn' }]
	},
	nam: {
		kata: 'ナム',
		romaji: 'Namu',
		kanji: [{ k: '南', sv: 'NAM', read: 'なん', mean: 'Phương Nam ấm áp vững vàng' }]
	},
	phuong: {
		kata: 'フオン',
		romaji: 'Fuon',
		kanji: [{ k: '芳', sv: 'PHƯƠNG', read: 'ほう', mean: 'Thơm thảo, danh tiếng tốt đẹp' }]
	},
	thanh: {
		kata: 'タイン',
		romaji: 'Tain',
		kanji: [
			{ k: '青', sv: 'THANH', read: 'せい', mean: 'Trẻ trung, bầu trời xanh rộng mở' },
			{ k: '清', sv: 'THANH', read: 'せい', mean: 'Thanh khiết, trong sáng' },
			{ k: '成', sv: 'THÀNH', read: 'せい', mean: 'Thành công, thành tựu vững bền' }
		]
	},
	quang: {
		kata: 'クアン',
		romaji: 'Kuan',
		kanji: [{ k: '光', sv: 'QUANG', read: 'こう', mean: 'Ánh sáng rực rỡ soi đường' }]
	},
	hung: {
		kata: 'フン',
		romaji: 'Fun',
		kanji: [
			{ k: '雄', sv: 'HÙNG', read: 'ゆう', mean: 'Anh hùng, mạnh mẽ kiên cường' },
			{ k: '興', sv: 'HƯNG', read: 'こう', mean: 'Hưng thịnh, phát triển' }
		]
	},
	thi: {
		kata: 'ティ',
		romaji: 'Ti',
		kanji: [{ k: '氏', sv: 'THỊ', read: 'し', mean: 'Tên đệm truyền thống trang nhã' }]
	},
	van: {
		kata: 'ヴァン',
		romaji: 'Van',
		kanji: [
			{ k: '文', sv: 'VĂN', read: 'ぶん', mean: 'Văn chương, tri thức, lễ nghĩa' },
			{ k: '雲', sv: 'VÂN', read: 'うん', mean: 'Mây lành thanh thoát' }
		]
	},
	hoa: {
		kata: 'ホア',
		romaji: 'Hoa',
		kanji: [
			{ k: '花', sv: 'HOA', read: 'か', mean: 'Đóa hoa tươi đẹp rạng rỡ' },
			{ k: '和', sv: 'HÒA', read: 'わ', mean: 'Ôn hòa, hòa hợp an yên' }
		]
	},
	long: {
		kata: 'ロン',
		romaji: 'Ron',
		kanji: [{ k: '竜', sv: 'LONG', read: 'りゅう', mean: 'Rồng bay cao uy dũng' }]
	},
	bao: {
		kata: 'バオ',
		romaji: 'Bao',
		kanji: [{ k: '宝', sv: 'BẢO', read: 'ほう', mean: 'Châu báu trân quý' }]
	},
	khanh: {
		kata: 'カイン',
		romaji: 'Kain',
		kanji: [{ k: '慶', sv: 'KHÁNH', read: 'けい', mean: 'Niềm vui, phúc lành tốt đẹp' }]
	},
	ngoc: {
		kata: 'ゴック',
		romaji: 'Gokku',
		kanji: [{ k: '玉', sv: 'NGỌC', read: 'ぎょく', mean: 'Viên ngọc quý trong sáng' }]
	}
};

function convertVietnameseNameLocal(fullName: string): NameConvertResponse {
	const cleaned = fullName.trim().replace(/\s+/g, ' ');
	const rawSyllables = cleaned ? cleaned.split(' ') : [];
	const syllables: NameSyllableMapping[] = [];
	const kanjiSuggestions: KanjiNameSuggestion[] = [];

	for (const syl of rawSyllables) {
		const key = foldVietnamese(syl);
		const entry = Object.hasOwn(VI_SYLLABLE_KATAKANA, key)
			? VI_SYLLABLE_KATAKANA[key]
			: undefined;
		if (entry) {
			const hira = wanakana.toHiragana(entry.kata);
			syllables.push({
				syllableVi: syl,
				katakana: entry.kata,
				hiragana: hira,
				romaji: entry.romaji
			});
			for (const ks of entry.kanji ?? []) {
				kanjiSuggestions.push({
					syllableVi: syl,
					kanji: ks.k,
					sinoVietnamese: ks.sv,
					readingKana: ks.read,
					meaningVi: ks.mean
				});
			}
		} else {
			// Phonetic Vietnamese -> Japanese Katakana approximation
			const approx = key
				.replace(/^ng/, 'g')
				.replace(/^nh/, 'ny')
				.replace(/^tr/, 'ch')
				.replace(/^kh/, 'k')
				.replace(/^ph/, 'f')
				.replace(/^th/, 't')
				.replace(/^gi/, 'z')
				.replace(/^d/, 'z')
				.replace(/nh$/, 'n')
				.replace(/ng$/, 'n')
				.replace(/ch$/, 'kku')
				.replace(/c$/, 'kku')
				.replace(/p$/, 'ppu')
				.replace(/t$/, 'tto')
				.replace(/m$/, 'mu');
			const kata = wanakana.toKatakana(approx);
			const hira = wanakana.toHiragana(kata);
			const capRomaji = key.charAt(0).toUpperCase() + key.slice(1);
			syllables.push({
				syllableVi: syl,
				katakana: kata,
				hiragana: hira,
				romaji: capRomaji
			});
		}
	}

	return {
		originalName: cleaned,
		normalizedVi: foldVietnamese(cleaned).toUpperCase(),
		katakana: syllables.map((s) => s.katakana).join('・'),
		katakanaSpaced: syllables.map((s) => s.katakana).join(' '),
		hiragana: syllables.map((s) => s.hiragana).join('・'),
		romaji: syllables.map((s) => s.romaji).join(' '),
		syllables,
		kanjiSuggestions
	};
}

export async function convertVietnameseNameApi(
	fullName: string,
	options: { signal?: AbortSignal; fetchFn?: typeof fetch } = {}
): Promise<NameConvertResponse> {
	if (isStaticOnlyHost()) {
		return convertVietnameseNameLocal(fullName);
	}

	try {
		return await apiPost<NameConvertResponse>(
			'/api/v1/dict/convert-name',
			{ fullName },
			options
		);
	} catch (err) {
		if (isAbortError(err)) throw err;
		return convertVietnameseNameLocal(fullName);
	}
}

export async function getHealthStatus(fetchFn?: typeof fetch): Promise<HealthStatusResponse> {
	if (isStaticOnlyHost()) {
		return {
			status: 'offline_local_first',
			version: '0.1.0-m1',
			aiBackendMode: 'local_demo',
			dictReady: true,
			tokenizerReady: true
		};
	}

	try {
		return await apiGet<HealthStatusResponse>('/readyz', { fetchFn });
	} catch {
		return {
			status: 'offline_local_first',
			version: '0.1.0-m1',
			aiBackendMode: 'local_demo',
			dictReady: true,
			tokenizerReady: true
		};
	}
}

export interface DailyFeaturedResponse {
	date: string;
	vocab?: VocabEntry | null;
	kanji?: KanjiEntry | null;
}

function pickDailyFeaturedWordFromPool(jlpt?: string): VocabEntry {
	const pool = getMergedVocabPool();
	const jlptNorm = (jlpt ?? '').trim().toUpperCase();
	const filtered = jlptNorm
		? pool.filter((v) => (v.jlptLevel ?? '').toUpperCase() === jlptNorm)
		: pool;
	const candidates = filtered.length > 0 ? filtered : pool;
	const dayOfYear = Math.floor(Date.now() / 86_400_000);
	const chosen = candidates[dayOfYear % candidates.length] ?? FALLBACK_VOCAB[0]!;
	return enrichVocabConjugationsLocal(chosen);
}

export function getDailyFeaturedWord(jlpt?: string): VocabEntry {
	return pickDailyFeaturedWordFromPool(jlpt);
}

export async function fetchDailyFeaturedWord(
	params: {
		jlpt?: string;
		fetchFn?: typeof fetch;
		signal?: AbortSignal;
	} = {}
): Promise<VocabEntry> {
	if (isStaticOnlyHost()) {
		await ensureStaticCoreSeedLoaded(params.fetchFn);
		throwIfAborted(params.signal);
		return pickDailyFeaturedWordFromPool(params.jlpt);
	}

	try {
		const res = await apiGet<DailyFeaturedResponse>('/api/v1/dict/daily', {
			params: { jlpt: params.jlpt },
			fetchFn: params.fetchFn,
			signal: params.signal
		});
		if (res.vocab) {
			return enrichVocabConjugationsLocal(res.vocab);
		}
		await ensureStaticCoreSeedLoaded(params.fetchFn);
		throwIfAborted(params.signal);
		return pickDailyFeaturedWordFromPool(params.jlpt);
	} catch (err) {
		if (isAbortError(err)) throw err;
		await ensureStaticCoreSeedLoaded(params.fetchFn);
		throwIfAborted(params.signal);
		return pickDailyFeaturedWordFromPool(params.jlpt);
	}
}

export const getWordOfTheDay = fetchDailyFeaturedWord;
