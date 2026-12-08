import { env } from '$env/dynamic/public';
import type {
	ConjugateRequest,
	ConjugateResponse,
	ConjugationForm,
	DeinflectionChain,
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

export function setApiAuthTokenGetter(getter: (() => string | null) | null): void {
	authTokenGetter = getter;
}

export function setApiDeviceIdGetter(getter: (() => string | null) | null): void {
	deviceIdGetter = getter;
}

export function getApiOrigin(): string {
	return API_ORIGIN;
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
}

export interface ApiRequestOptions {
	method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
	params?: QueryParams;
	body?: unknown;
	headers?: Record<string, string>;
	fetchFn?: typeof fetch;
	signal?: AbortSignal;
	includeAuth?: boolean;
}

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

	const res = await f(buildApiUrl(path, options.params), {
		method,
		credentials: 'include',
		headers,
		body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
		signal: options.signal
	});

	if (!res.ok) {
		let problem: ProblemDetail | undefined;
		try {
			problem = (await res.json()) as ProblemDetail;
		} catch {
			// Ignore non-JSON error body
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

	return (await res.json()) as T;
}

export async function apiGet<T>(
	path: string,
	options: {
		params?: QueryParams;
		fetchFn?: typeof fetch;
		signal?: AbortSignal;
	} = {}
): Promise<T> {
	return apiRequest<T>(path, {
		method: 'GET',
		params: options.params,
		fetchFn: options.fetchFn,
		signal: options.signal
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

function detectLocalDeinflection(query: string): DeinflectionChain | undefined {
	const q = query.trim();
	if (q === '食べさせられなかった' || q === 'たべさせられなかった') {
		return {
			surface: q,
			matchedBaseForm: '食べる',
			kanaReading: 'たべる',
			dictEntryId: 'vocab:taberu',
			posGroup: 'ichidan',
			chainVi: [
				'Quá khứ (〜かった)',
				'Phủ định (〜ない)',
				'Bị động sai khiến (〜させられる)',
				'Nguyên mẫu động từ nhóm II: 食べる (Ăn)'
			]
		};
	}
	if (q === '食べられなかった' || q === 'たべられなかった') {
		return {
			surface: q,
			matchedBaseForm: '食べる',
			kanaReading: 'たべる',
			dictEntryId: 'vocab:taberu',
			posGroup: 'ichidan',
			chainVi: ['Quá khứ (〜かった)', 'Phủ định (〜ない)', 'Khả năng / Bị động (〜られる)', 'Nguyên mẫu: 食べる']
		};
	}
	if (q === '諦めないで' || q === '諦めない') {
		return {
			surface: q,
			matchedBaseForm: '諦める',
			kanaReading: 'あきらめる',
			dictEntryId: 'vocab:akirameru',
			posGroup: 'ichidan',
			chainVi: ['Phủ định (〜ない)', 'Nguyên mẫu động từ nhóm II: 諦める (Từ bỏ)']
		};
	}
	return undefined;
}

function localFallbackSearch(params: {
	q: string;
	tab: SearchTab;
	dir: SearchDirection;
	jlpt?: string;
	radicals?: string[];
}): SearchResponse {
	const rawQ = params.q.trim();
	const deinflectionHint = detectLocalDeinflection(rawQ);
	const effectiveQ = deinflectionHint?.matchedBaseForm ?? rawQ;
	const folded = foldVietnamese(effectiveQ);
	const hira = wanakana.isRomaji(effectiveQ) ? wanakana.toHiragana(effectiveQ) : effectiveQ;

	const matchVocab = (v: VocabEntry): boolean => {
		if (params.jlpt && v.jlptLevel !== params.jlpt) return false;
		if (!effectiveQ) return true;
		return (
			v.kanjiHeadword.includes(effectiveQ) ||
			v.kanaReading.includes(hira) ||
			(v.romaji ?? '').toLowerCase().includes(folded) ||
			foldVietnamese(v.sinoVietnamese ?? '').includes(folded) ||
			v.sensesVi.some((s) => s.glossesVi.some((g) => foldVietnamese(g).includes(folded)))
		);
	};

	const matchKanji = (k: KanjiEntry): boolean => {
		if (params.jlpt && k.jlptLevel !== params.jlpt) return false;
		if (params.radicals && params.radicals.length > 0) {
			const hasRad = params.radicals.every(
				(r) => k.radical === r || k.components?.some((c) => c.part.includes(r))
			);
			if (!hasRad) return false;
		}
		if (!effectiveQ) return true;
		return (
			effectiveQ.includes(k.char) ||
			k.char === effectiveQ ||
			foldVietnamese(k.sinoVietnamese).includes(folded) ||
			foldVietnamese(k.meaningVi).includes(folded) ||
			(k.onyomi ?? []).some((o) => wanakana.toHiragana(o).includes(hira)) ||
			(k.kunyomi ?? []).some((ku) => ku.replace('.', '').includes(hira))
		);
	};

	const matchGrammar = (g: GrammarEntry): boolean => {
		if (params.jlpt && g.jlptLevel !== params.jlpt) return false;
		if (!effectiveQ) return true;
		const cleanQ = effectiveQ.replace(/^[〜～~]/, '');
		return (
			g.title.includes(cleanQ) ||
			foldVietnamese(g.meaningVi).includes(folded) ||
			foldVietnamese(g.explanationVi).includes(folded)
		);
	};

	const matchExample = (e: ExampleSentence): boolean => {
		if (!effectiveQ) return true;
		return (
			e.jpText.includes(effectiveQ) ||
			e.jpRuby.includes(hira) ||
			foldVietnamese(e.viText).includes(folded)
		);
	};

	const vocabItems = FALLBACK_VOCAB.filter(matchVocab).map((v) => ({
		...v,
		conjugations:
			v.conjugations && v.conjugations.length > 0
				? v.conjugations
				: v.posGroup
					? generate15ConjugationsLocal(v.kanjiHeadword, v.kanaReading, v.posGroup)
					: []
	}));
	const kanjiItems = FALLBACK_KANJI.filter(matchKanji);
	const grammarItems = FALLBACK_GRAMMAR.filter(matchGrammar);
	const exampleItems = FALLBACK_EXAMPLES.filter(matchExample);

	const totalByTab: Record<SearchTab, number> = {
		vocab: vocabItems.length,
		kanji: kanjiItems.length,
		grammar: grammarItems.length,
		examples: exampleItems.length,
		jaja: vocabItems.length
	};

	return {
		query: rawQ,
		tab: params.tab,
		direction: params.dir,
		detectedScript: wanakana.isRomaji(rawQ) ? 'romaji' : 'ja_vi',
		romajiConverted: wanakana.isRomaji(rawQ) ? hira : undefined,
		deinflectionHint,
		tookMicroseconds: 780,
		total: totalByTab[params.tab],
		vocabItems,
		kanjiItems,
		grammarItems,
		exampleItems
	};
}

// =============================================================================
// High-Level Typed Domain API Functions (Go API Primary + Resilient Fallback)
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
	try {
		const res = await apiGet<SearchResponse>('/api/v1/dict/search', {
			params: {
				q: params.q,
				tab,
				dir,
				jlpt: params.jlpt,
				radicals: params.radicals,
				limit: params.limit ?? 24
			},
			fetchFn: params.fetchFn,
			signal: params.signal
		});
		return {
			...res,
			vocabItems: (res.vocabItems ?? []).map((v) => ({
				...v,
				conjugations:
					v.conjugations && v.conjugations.length > 0
						? v.conjugations
						: v.posGroup
							? generate15ConjugationsLocal(v.kanjiHeadword, v.kanaReading, v.posGroup)
							: []
			}))
		};
	} catch (err) {
		if ((err as Error).name === 'AbortError') throw err;
		return localFallbackSearch({
			q: params.q,
			tab,
			dir,
			jlpt: params.jlpt,
			radicals: params.radicals
		});
	}
}

export async function suggestDictionary(params: {
	q: string;
	limit?: number;
	fetchFn?: typeof fetch;
	signal?: AbortSignal;
}): Promise<SuggestResponse> {
	try {
		return await apiGet<SuggestResponse>('/api/v1/dict/suggest', {
			params: { q: params.q, limit: params.limit ?? 12 },
			fetchFn: params.fetchFn,
			signal: params.signal
		});
	} catch (err) {
		if ((err as Error).name === 'AbortError') throw err;
		const fallback = localFallbackSearch({ q: params.q, tab: 'vocab', dir: 'auto' });
		const hits: OmniSuggestItem[] = [
			...(fallback.vocabItems ?? []).map((v) => ({
				id: v.id,
				type: 'vocab' as const,
				headword: v.kanjiHeadword,
				reading: v.kanaReading,
				sinoVietnamese: v.sinoVietnamese,
				jlptLevel: v.jlptLevel,
				shortMeaningVi: v.sensesVi[0]?.glossesVi[0] ?? '',
				deinflectedLabel:
					fallback.deinflectionHint?.matchedBaseForm === v.kanjiHeadword
						? fallback.deinflectionHint.chainVi[0]
						: undefined
			})),
			...(fallback.kanjiItems ?? []).map((k) => ({
				id: `kanji:${k.char}`,
				type: 'kanji' as const,
				headword: k.char,
				reading: [...(k.onyomi ?? []), ...(k.kunyomi ?? [])].slice(0, 2).join('・'),
				sinoVietnamese: k.sinoVietnamese,
				jlptLevel: k.jlptLevel,
				shortMeaningVi: k.meaningVi
			})),
			...(fallback.grammarItems ?? []).map((g) => ({
				id: g.id,
				type: 'grammar' as const,
				headword: g.title,
				reading: g.functionLabelVi ?? 'Ngữ pháp',
				jlptLevel: g.jlptLevel,
				shortMeaningVi: g.meaningVi
			}))
		];
		return {
			query: params.q,
			tookMicroseconds: 420,
			hits: hits.slice(0, params.limit ?? 12)
		};
	}
}

export async function getKanjiDetail(
	char: string,
	fetchFn?: typeof fetch
): Promise<KanjiEntry | null> {
	try {
		return await apiGet<KanjiEntry>(`/api/v1/kanji/${encodeURIComponent(char)}`, { fetchFn });
	} catch {
		return FALLBACK_KANJI.find((k) => k.char === char) ?? null;
	}
}

export async function listRadicals(fetchFn?: typeof fetch): Promise<Radical214[]> {
	try {
		const res = await apiGet<Radical214[] | { radicals: Radical214[] }>('/api/v1/dict/radicals', {
			fetchFn
		});
		return Array.isArray(res) ? res : (res.radicals ?? FALLBACK_RADICALS);
	} catch {
		return FALLBACK_RADICALS;
	}
}

export async function conjugateWord(
	req: ConjugateRequest,
	fetchFn?: typeof fetch
): Promise<ConjugateResponse> {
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
	try {
		return await apiPost<TokenizeResponse>('/api/v1/nlp/tokenize', req, options);
	} catch (err) {
		if ((err as Error).name === 'AbortError') throw err;
		return fallbackLocalTokenize(req.text);
	}
}

function fallbackLocalTokenize(text: string): TokenizeResponse {
	const tokens: TokenInfo[] = [];
	let i = 0;
	const sortedVocab = [...FALLBACK_VOCAB].sort(
		(a, b) => b.kanjiHeadword.length - a.kanjiHeadword.length
	);
	const particles = new Set(['は', 'が', 'を', 'に', 'で', 'と', 'へ', 'から', 'まで', 'も', 'の', 'や']);

	while (i < text.length) {
		const rest = text.slice(i);
		const matchedVocab = sortedVocab.find((v) => rest.startsWith(v.kanjiHeadword));
		if (matchedVocab) {
			const surface = matchedVocab.kanjiHeadword;
			const segs: RubySegment[] = matchedVocab.rubySegments ?? [
				{ t: surface, f: matchedVocab.kanaReading }
			];
			tokens.push({
				surface,
				baseForm: matchedVocab.kanjiHeadword,
				readingHira: matchedVocab.kanaReading,
				romaji: matchedVocab.romaji ?? wanakana.toRomaji(matchedVocab.kanaReading),
				pos: matchedVocab.posLabelsVi?.[0] ?? 'Từ vựng',
				rubyNotation: matchedVocab.rubyNotation,
				rubySegments: segs,
				dictEntryId: matchedVocab.id,
				sinoVi: matchedVocab.sinoVietnamese,
				shortGlossVi: matchedVocab.sensesVi[0]?.glossesVi[0]
			});
			i += surface.length;
			continue;
		}

		const ch = text[i];
		if (particles.has(ch)) {
			tokens.push({
				surface: ch,
				baseForm: ch,
				readingHira: ch,
				romaji: ch === 'は' ? 'wa' : ch === 'を' ? 'o' : ch === 'へ' ? 'e' : wanakana.toRomaji(ch),
				pos: 'Trợ từ',
				rubyNotation: ch,
				rubySegments: [{ t: ch }]
			});
			i += 1;
			continue;
		}

		if (/[\s。、！？「」（）・\n]/.test(ch)) {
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

		// Group contiguous Hiragana or Katakana or single Kanji
		let end = i + 1;
		if (wanakana.isHiragana(ch)) {
			while (end < text.length && wanakana.isHiragana(text[end]) && !particles.has(text[end])) {
				end++;
			}
		} else if (wanakana.isKatakana(ch)) {
			while (end < text.length && (wanakana.isKatakana(text[end]) || text[end] === 'ー')) {
				end++;
			}
		}
		const chunk = text.slice(i, end);
		const knownKanji = chunk.length === 1 ? FALLBACK_KANJI.find((k) => k.char === chunk) : undefined;
		const readingHira = knownKanji
			? wanakana.toHiragana(knownKanji.onyomi?.[0] ?? knownKanji.kunyomi?.[0] ?? chunk)
			: wanakana.isKatakana(chunk)
				? wanakana.toHiragana(chunk)
				: chunk;
		const hasKanji = /[\u4e00-\u9faf]/.test(chunk);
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

	return {
		charCount: text.length,
		tookMicroseconds: 890,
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
		const entry = VI_SYLLABLE_KATAKANA[key];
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
	try {
		return await apiPost<NameConvertResponse>(
			'/api/v1/dict/convert-name',
			{ fullName },
			options
		);
	} catch (err) {
		if ((err as Error).name === 'AbortError') throw err;
		return convertVietnameseNameLocal(fullName);
	}
}

export async function getHealthStatus(fetchFn?: typeof fetch): Promise<HealthStatusResponse> {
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

export function getDailyFeaturedWord(): VocabEntry {
	const dayOfYear = Math.floor(Date.now() / 86_400_000);
	return FALLBACK_VOCAB[dayOfYear % FALLBACK_VOCAB.length] ?? FALLBACK_VOCAB[0];
}

export async function fetchDailyFeaturedWord(
	params: {
		jlpt?: string;
		fetchFn?: typeof fetch;
		signal?: AbortSignal;
	} = {}
): Promise<VocabEntry> {
	try {
		const res = await apiGet<DailyFeaturedResponse>('/api/v1/dict/daily', {
			params: { jlpt: params.jlpt },
			fetchFn: params.fetchFn,
			signal: params.signal
		});
		if (res.vocab) {
			return {
				...res.vocab,
				conjugations:
					res.vocab.conjugations && res.vocab.conjugations.length > 0
						? res.vocab.conjugations
						: res.vocab.posGroup
							? generate15ConjugationsLocal(
									res.vocab.kanjiHeadword,
									res.vocab.kanaReading,
									res.vocab.posGroup
								)
							: []
			};
		}
		return getDailyFeaturedWord();
	} catch (err) {
		if ((err as Error).name === 'AbortError') throw err;
		return getDailyFeaturedWord();
	}
}
