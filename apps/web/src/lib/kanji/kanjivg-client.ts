import * as wanakana from 'wanakana';
import {
	cancelJapaneseSpeech,
	speakJapaneseText as speakJapaneseTts
} from '$japanese/tts';
import type {
	JlptLevel,
	KanjiEntry,
	KanjiStrokeVector,
	KanjiVGData
} from '$types/contracts';
import { sampleSvgPath32 } from './spline-smoother';

export { cancelJapaneseSpeech };

export interface CopybookClozePrompt {
	word: string;
	clozeDisplay: string;
	readingHiragana: string;
	sinoVietnamese: string;
	meaningVi: string;
	isSentence?: boolean;
}

export interface KanjiPracticeProfile {
	char: string;
	sinoVietnamese: string;
	meaningVi: string;
	onyomi: string[];
	kunyomi: string[];
	jlptLevel: JlptLevel | string;
	radical: string;
	radicalNameVi: string;
	phoneticComponent?: string;
	mnemonicVi?: string;
	vg: KanjiVGData;
	clozePrompts: CopybookClozePrompt[];
}

interface RawStrokeDef {
	d: string;
	role?: 'radical' | 'phonetic' | 'other';
	hane?: boolean;
	corners?: number[];
}

function buildVg(char: string, strokesDef: RawStrokeDef[]): KanjiVGData {
	const codePoint = char.codePointAt(0) ?? 0;
	const unicodeHex = codePoint.toString(16).padStart(5, '0');
	const strokes: KanjiStrokeVector[] = strokesDef.map((def, idx) => {
		const { points, arcLength } = sampleSvgPath32(def.d, 32);
		return {
			index: idx,
			svgPath: def.d,
			points32: points,
			arcLength,
			hasHaneHook: def.hane ?? false,
			cornerIndices: def.corners,
			partGroup: def.role ?? 'other'
		};
	});
	return {
		char,
		unicodeHex,
		viewBoxSize: 109,
		strokeCount: strokes.length,
		strokes
	};
}

/**
 * Reusable sub-component stroke builders in [0, 109]x[0, 109] (MEXT Japanese standard order)
 */
function leftGonStrokes(role: 'radical' | 'phonetic' = 'radical'): RawStrokeDef[] {
	return [
		{ d: 'M 23 15 L 33 24', role },
		{ d: 'M 11 33 L 43 33', role },
		{ d: 'M 17 46 L 38 46', role },
		{ d: 'M 17 58 L 38 58', role },
		{ d: 'M 17 71 L 19 90', role },
		{ d: 'M 18 72 L 39 72 L 37 89', role, corners: [16] },
		{ d: 'M 20 89 L 37 89', role }
	];
}

function rightSeiStrokes(
	offsetX: number,
	scaleX: number,
	role: 'radical' | 'phonetic' = 'phonetic'
): RawStrokeDef[] {
	const tx = (x: number) => Number((offsetX + (x - 16) * scaleX).toFixed(1));
	return [
		{ d: `M ${tx(29)} 23 L ${tx(79)} 23`, role },
		{ d: `M ${tx(53)} 12 L ${tx(53)} 47`, role },
		{ d: `M ${tx(33)} 35 L ${tx(75)} 35`, role },
		{ d: `M ${tx(16)} 48 L ${tx(93)} 48`, role },
		{ d: `M ${tx(35)} 57 L ${tx(35)} 94`, role },
		{
			d: `M ${tx(36)} 58 L ${tx(74)} 58 L ${tx(74)} 93 L ${tx(65)} 86`,
			role,
			corners: [12],
			hane: true
		},
		{ d: `M ${tx(36)} 69 L ${tx(73)} 69`, role },
		{ d: `M ${tx(36)} 81 L ${tx(73)} 81`, role }
	];
}

function rightJiStrokes(role: 'radical' | 'phonetic' = 'phonetic'): RawStrokeDef[] {
	return [
		{ d: 'M 47 28 L 86 28', role },
		{ d: 'M 66 13 L 66 44', role },
		{ d: 'M 40 45 L 94 45', role },
		{ d: 'M 41 62 L 93 62', role },
		{ d: 'M 75 48 L 75 92 L 65 84', role, hane: true },
		{ d: 'M 51 71 L 61 81', role }
	];
}

/**
 * Embedded instant 0ms Offline Core Kanji Dataset (24 essential N5-N3 Kanji including
 * all 20 required characters + confusable proportion twins 未/末 & 土/士).
 * Derived under KanjiVG CC BY-SA 3.0 & KANJIDIC2 CC BY-SA 4.0 conventions.
 */
const EMBEDDED_PROFILES_LIST: KanjiPracticeProfile[] = [
	{
		char: '日',
		sinoVietnamese: 'NHẬT',
		meaningVi: 'mặt trời, ngày, Nhật Bản',
		onyomi: ['ニチ', 'ジツ'],
		kunyomi: ['ひ', 'か'],
		jlptLevel: 'N5',
		radical: '日',
		radicalNameVi: 'Bộ Nhật (mặt trời)',
		mnemonicVi: 'Hình mặt trời vuông vức có vạch mây ngang ở giữa tỏa sáng mỗi ngày.',
		vg: buildVg('日', [
			{ d: 'M 30 20 L 30 87', role: 'radical' },
			{ d: 'M 31 21 L 78 21 L 78 87', role: 'radical', corners: [13] },
			{ d: 'M 31 53 L 77 53', role: 'radical' },
			{ d: 'M 31 86 L 77 86', role: 'radical' }
		]),
		clozePrompts: [
			{
				word: '日本',
				clozeDisplay: '[ ? ] 本',
				readingHiragana: 'にほん',
				sinoVietnamese: 'NHẬT BẢN',
				meaningVi: 'nước Nhật Bản'
			},
			{
				word: '毎日',
				clozeDisplay: '毎 [ ? ]',
				readingHiragana: 'まいにち',
				sinoVietnamese: 'MỖI NHẬT',
				meaningVi: 'mỗi ngày, hằng ngày'
			},
			{
				word: '休日',
				clozeDisplay: '休 [ ? ]',
				readingHiragana: 'きゅうじつ',
				sinoVietnamese: 'HƯU NHẬT',
				meaningVi: 'ngày nghỉ'
			},
			{
				word: '日曜日',
				clozeDisplay: '[ ? ] 曜 [ ? ] に休みます',
				readingHiragana: 'にちようびにやすみます',
				sinoVietnamese: 'NHẬT DIỆU NHẬT',
				meaningVi: 'Nghỉ ngơi vào Chủ nhật',
				isSentence: true
			}
		]
	},
	{
		char: '本',
		sinoVietnamese: 'BẢN',
		meaningVi: 'sách, gốc rễ, cơ bản',
		onyomi: ['ホン'],
		kunyomi: ['もと'],
		jlptLevel: 'N5',
		radical: '木',
		radicalNameVi: 'Bộ Mộc (cây)',
		mnemonicVi: 'Cây (木) có thêm một nét gạch ngang đánh dấu phần GỐC RỄ (本) ở dưới.',
		vg: buildVg('本', [
			{ d: 'M 20 33 L 88 33', role: 'radical' },
			{ d: 'M 54 13 L 54 95', role: 'radical' },
			{ d: 'M 52 33 C 42 52 28 68 15 80', role: 'radical' },
			{ d: 'M 56 33 C 67 52 80 68 94 80', role: 'radical' },
			{ d: 'M 35 73 L 73 73', role: 'other' }
		]),
		clozePrompts: [
			{
				word: '日本語',
				clozeDisplay: '日 [ ? ] 語',
				readingHiragana: 'にほんご',
				sinoVietnamese: 'NHẬT BẢN NGỮ',
				meaningVi: 'tiếng Nhật'
			},
			{
				word: '基本',
				clozeDisplay: '基 [ ? ]',
				readingHiragana: 'きほん',
				sinoVietnamese: 'CƠ BẢN',
				meaningVi: 'cơ bản, nền tảng'
			},
			{
				word: '本屋',
				clozeDisplay: '[ ? ] 屋',
				readingHiragana: 'ほんや',
				sinoVietnamese: 'BẢN ỐC',
				meaningVi: 'hiệu sách'
			},
			{
				word: '日本語の本',
				clozeDisplay: 'この [ ? ] を読みます',
				readingHiragana: 'このほんをよみます',
				sinoVietnamese: 'BẢN',
				meaningVi: 'Tôi đọc quyển sách này',
				isSentence: true
			}
		]
	},
	{
		char: '語',
		sinoVietnamese: 'NGỮ',
		meaningVi: 'ngôn ngữ, tiếng, từ ngữ',
		onyomi: ['ゴ'],
		kunyomi: ['かた.る'],
		jlptLevel: 'N5',
		radical: '言',
		radicalNameVi: 'Bộ Ngôn (lời nói)',
		phoneticComponent: '吾',
		mnemonicVi: 'Dùng lời nói (言) phát ra từ năm (五) miệng (口) tạo thành NGÔN NGỮ (語).',
		vg: buildVg('語', [
			...leftGonStrokes('radical'),
			{ d: 'M 50 20 L 88 20', role: 'phonetic' },
			{ d: 'M 67 21 L 60 54', role: 'phonetic' },
			{ d: 'M 52 37 L 84 37 L 81 54', role: 'phonetic', corners: [17] },
			{ d: 'M 45 55 L 94 55', role: 'phonetic' },
			{ d: 'M 53 67 L 56 91', role: 'other' },
			{ d: 'M 54 68 L 87 68 L 84 90', role: 'other', corners: [17] },
			{ d: 'M 57 90 L 84 90', role: 'other' }
		]),
		clozePrompts: [
			{
				word: '日本語',
				clozeDisplay: '日本 [ ? ]',
				readingHiragana: 'にほんご',
				sinoVietnamese: 'NHẬT BẢN NGỮ',
				meaningVi: 'tiếng Nhật'
			},
			{
				word: '敬語',
				clozeDisplay: '敬 [ ? ]',
				readingHiragana: 'けいご',
				sinoVietnamese: 'KÍNH NGỮ',
				meaningVi: 'kính ngữ lịch sự'
			},
			{
				word: '物語',
				clozeDisplay: '物 [ ? ]',
				readingHiragana: 'ものがたり',
				sinoVietnamese: 'VẬT NGỮ',
				meaningVi: 'câu chuyện kể'
			},
			{
				word: '外国語',
				clozeDisplay: '外国 [ ? ] を話します',
				readingHiragana: 'がいこくごをはなします',
				sinoVietnamese: 'NGOẠI QUỐC NGỮ',
				meaningVi: 'Nói ngoại ngữ',
				isSentence: true
			}
		]
	},
	{
		char: '学',
		sinoVietnamese: 'HỌC',
		meaningVi: 'học tập, khoa học',
		onyomi: ['ガク'],
		kunyomi: ['まな.ぶ'],
		jlptLevel: 'N5',
		radical: '子',
		radicalNameVi: 'Bộ Tử (đứa trẻ)',
		mnemonicVi: 'Đứa trẻ (子) ngồi dưới mái trường (冖) có ba ngọn đèn sáng để HỌC TẬP (学).',
		vg: buildVg('学', [
			{ d: 'M 29 14 L 35 24', role: 'other' },
			{ d: 'M 50 11 L 55 22', role: 'other' },
			{ d: 'M 78 11 L 68 24', role: 'other' },
			{ d: 'M 21 29 L 19 44', role: 'other' },
			{ d: 'M 22 30 L 87 30 L 81 42', role: 'other', corners: [22], hane: true },
			{ d: 'M 37 46 L 71 46 L 54 60', role: 'radical', corners: [18] },
			{ d: 'M 53 60 C 57 72 57 84 53 93 L 44 86', role: 'radical', hane: true },
			{ d: 'M 18 71 L 91 71', role: 'radical' }
		]),
		clozePrompts: [
			{
				word: '学校',
				clozeDisplay: '[ ? ] 校',
				readingHiragana: 'がっこう',
				sinoVietnamese: 'HỌC HIỆU',
				meaningVi: 'trường học'
			},
			{
				word: '大学',
				clozeDisplay: '大 [ ? ]',
				readingHiragana: 'だいがく',
				sinoVietnamese: 'ĐẠI HỌC',
				meaningVi: 'trường đại học'
			},
			{
				word: '学生',
				clozeDisplay: '[ ? ] 生',
				readingHiragana: 'がくせい',
				sinoVietnamese: 'HỌC SINH',
				meaningVi: 'học sinh, sinh viên'
			},
			{
				word: '学ぶ',
				clozeDisplay: '歴史を [ ? ] びます',
				readingHiragana: 'れきしをまなびます',
				sinoVietnamese: 'HỌC',
				meaningVi: 'Học hỏi lịch sử',
				isSentence: true
			}
		]
	},
	{
		char: '校',
		sinoVietnamese: 'HIỆU',
		meaningVi: 'trường học, hiệu đính',
		onyomi: ['コウ'],
		kunyomi: [],
		jlptLevel: 'N5',
		radical: '木',
		radicalNameVi: 'Bộ Mộc (cây)',
		phoneticComponent: '交',
		mnemonicVi: 'Ngôi trường (校) rợp bóng cây xanh (木), nơi thầy trò giao lưu (交) tri thức.',
		vg: buildVg('校', [
			{ d: 'M 13 38 L 43 38', role: 'radical' },
			{ d: 'M 29 15 L 29 93', role: 'radical' },
			{ d: 'M 29 39 C 23 55 16 68 10 77', role: 'radical' },
			{ d: 'M 31 46 L 41 56', role: 'radical' },
			{ d: 'M 66 14 L 66 26', role: 'phonetic' },
			{ d: 'M 46 28 L 91 28', role: 'phonetic' },
			{ d: 'M 58 35 L 47 50', role: 'phonetic' },
			{ d: 'M 76 35 L 89 50', role: 'phonetic' },
			{ d: 'M 78 49 C 70 68 57 82 42 92', role: 'phonetic' },
			{ d: 'M 54 53 C 64 68 77 82 93 92', role: 'phonetic' }
		]),
		clozePrompts: [
			{
				word: '学校',
				clozeDisplay: '学 [ ? ]',
				readingHiragana: 'がっこう',
				sinoVietnamese: 'HỌC HIỆU',
				meaningVi: 'trường học'
			},
			{
				word: '高校',
				clozeDisplay: '高 [ ? ]',
				readingHiragana: 'こうこう',
				sinoVietnamese: 'CAO HIỆU',
				meaningVi: 'trường cấp ba (THPT)'
			},
			{
				word: '校長',
				clozeDisplay: '[ ? ] 長',
				readingHiragana: 'こうちょう',
				sinoVietnamese: 'HIỆU TRƯỞNG',
				meaningVi: 'hiệu trưởng'
			},
			{
				word: '学校へ行く',
				clozeDisplay: '毎朝八時に学 [ ? ] へ行きます',
				readingHiragana: 'まいあさはちじにがっこうへいきます',
				sinoVietnamese: 'HỌC HIỆU',
				meaningVi: 'Mỗi sáng 8 giờ đi đến trường',
				isSentence: true
			}
		]
	},
	{
		char: '勉',
		sinoVietnamese: 'MIỄN',
		meaningVi: 'cố gắng, nỗ lực, chăm chỉ',
		onyomi: ['ベン'],
		kunyomi: ['つと.める'],
		jlptLevel: 'N4',
		radical: '力',
		radicalNameVi: 'Bộ Lực (sức mạnh)',
		phoneticComponent: '免',
		mnemonicVi: 'Muốn tránh khỏi (免) thất bại thì phải bỏ SỨC LỰC (力) ra NỖ LỰC (勉) học tập!',
		vg: buildVg('勉', [
			{ d: 'M 33 14 C 28 24 21 32 14 39', role: 'phonetic' },
			{ d: 'M 31 21 L 51 21 L 41 37', role: 'phonetic', corners: [15] },
			{ d: 'M 20 40 L 22 57', role: 'phonetic' },
			{ d: 'M 21 40 L 58 40 L 55 56', role: 'phonetic', corners: [19] },
			{ d: 'M 39 40 L 39 56', role: 'phonetic' },
			{ d: 'M 23 56 L 55 56', role: 'phonetic' },
			{ d: 'M 31 59 C 28 73 21 85 12 93', role: 'phonetic' },
			{
				d: 'M 44 58 L 44 85 C 44 91 52 93 74 93 L 94 93 L 94 82',
				role: 'phonetic',
				corners: [11],
				hane: true
			},
			{ d: 'M 63 39 L 90 39 L 85 75 L 77 69', role: 'radical', corners: [12], hane: true },
			{ d: 'M 76 18 C 75 44 69 65 57 80', role: 'radical' }
		]),
		clozePrompts: [
			{
				word: '勉強',
				clozeDisplay: '[ ? ] 強',
				readingHiragana: 'べんきょう',
				sinoVietnamese: 'MIỄN CƯỜNG',
				meaningVi: 'học tập, nghiên cứu'
			},
			{
				word: '勤勉',
				clozeDisplay: '勤 [ ? ]',
				readingHiragana: 'きんべん',
				sinoVietnamese: 'CẦN MIỄN',
				meaningVi: 'chăm chỉ, cần cù'
			},
			{
				word: '勉励',
				clozeDisplay: '[ ? ] 励',
				readingHiragana: 'べんれい',
				sinoVietnamese: 'MIỄN LỆ',
				meaningVi: 'nỗ lực, khích lệ'
			},
			{
				word: '勉強する',
				clozeDisplay: '毎日日本語を [ ? ] 強します',
				readingHiragana: 'まいにちにほんごをべんきょうします',
				sinoVietnamese: 'MIỄN CƯỜNG',
				meaningVi: 'Mỗi ngày tôi đều học tiếng Nhật',
				isSentence: true
			}
		]
	},
	{
		char: '強',
		sinoVietnamese: 'CƯỜNG',
		meaningVi: 'mạnh mẽ, bền bỉ, kiên cường',
		onyomi: ['キョウ', 'ゴウ'],
		kunyomi: ['つよ.い', 'つよ.める'],
		jlptLevel: 'N4',
		radical: '弓',
		radicalNameVi: 'Bộ Cung (cây cung)',
		phoneticComponent: '雖',
		mnemonicVi: 'Cây cung (弓) kéo căng bền bỉ cùng sức sống dẻo dai của loài côn trùng (虫) -> MẠNH MẼ (強).',
		vg: buildVg('強', [
			{ d: 'M 15 20 L 38 20 L 36 37', role: 'radical', corners: [17] },
			{ d: 'M 17 38 L 36 38', role: 'radical' },
			{
				d: 'M 17 38 L 15 55 L 38 55 L 35 88 L 26 81',
				role: 'radical',
				corners: [7, 15],
				hane: true
			},
			{ d: 'M 65 13 L 50 32 L 84 30', role: 'phonetic', corners: [14] },
			{ d: 'M 78 21 L 89 35', role: 'phonetic' },
			{ d: 'M 49 46 L 52 63', role: 'phonetic' },
			{ d: 'M 50 47 L 88 47 L 85 62', role: 'phonetic', corners: [20] },
			{ d: 'M 53 62 L 85 62', role: 'phonetic' },
			{ d: 'M 68 34 L 68 85', role: 'phonetic' },
			{ d: 'M 47 89 L 86 81', role: 'phonetic' },
			{ d: 'M 82 73 L 93 90', role: 'phonetic' }
		]),
		clozePrompts: [
			{
				word: '勉強',
				clozeDisplay: '勉 [ ? ]',
				readingHiragana: 'べんきょう',
				sinoVietnamese: 'MIỄN CƯỜNG',
				meaningVi: 'học tập'
			},
			{
				word: '強い',
				clozeDisplay: '[ ? ] い風',
				readingHiragana: 'つよいかぜ',
				sinoVietnamese: 'CƯỜNG',
				meaningVi: 'gió mạnh'
			},
			{
				word: '強調',
				clozeDisplay: '[ ? ] 調',
				readingHiragana: 'きょうちょう',
				sinoVietnamese: 'CƯỜNG ĐIỆU',
				meaningVi: 'nhấn mạnh'
			},
			{
				word: '勉強会',
				clozeDisplay: '週末に勉 [ ? ] 会があります',
				readingHiragana: 'しゅうまつにべんきょうかいがあります',
				sinoVietnamese: 'MIỄN CƯỜNG HỘI',
				meaningVi: 'Cuối tuần có buổi học nhóm',
				isSentence: true
			}
		]
	},
	{
		char: '食',
		sinoVietnamese: 'THỰC',
		meaningVi: 'ăn, bữa ăn, thực phẩm',
		onyomi: ['ショク', 'ジキ'],
		kunyomi: ['た.べる', 'く.う'],
		jlptLevel: 'N5',
		radical: '食',
		radicalNameVi: 'Bộ Thực (ăn uống)',
		mnemonicVi: 'Dưới mái nhà (人) có món ngon tốt lành (良) dọn lên bàn -> ĂN UỐNG (食).',
		vg: buildVg('食', [
			{ d: 'M 53 11 C 41 26 26 39 12 48', role: 'radical' },
			{ d: 'M 54 13 C 66 26 80 38 95 46', role: 'radical' },
			{ d: 'M 53 28 L 53 38', role: 'radical' },
			{ d: 'M 38 40 L 71 40 L 71 64', role: 'radical', corners: [18] },
			{ d: 'M 39 52 L 70 52', role: 'radical' },
			{ d: 'M 39 64 L 70 64', role: 'radical' },
			{ d: 'M 38 40 L 38 91 L 54 82', role: 'radical', hane: true },
			{ d: 'M 78 68 L 63 79', role: 'radical' },
			{ d: 'M 53 71 C 64 80 77 88 90 93', role: 'radical' }
		]),
		clozePrompts: [
			{
				word: '食べる',
				clozeDisplay: '[ ? ] べる',
				readingHiragana: 'たべる',
				sinoVietnamese: 'THỰC',
				meaningVi: 'ăn'
			},
			{
				word: '食事',
				clozeDisplay: '[ ? ] 事',
				readingHiragana: 'しょくじ',
				sinoVietnamese: 'THỰC SỰ',
				meaningVi: 'bữa ăn, việc dùng bữa'
			},
			{
				word: '和食',
				clozeDisplay: '和 [ ? ]',
				readingHiragana: 'わしょく',
				sinoVietnamese: 'HÒA THỰC',
				meaningVi: 'ẩm thực Nhật Bản'
			},
			{
				word: '朝ご飯を食べる',
				clozeDisplay: '朝ご飯を [ ? ] べました',
				readingHiragana: 'あさごはんをたべました',
				sinoVietnamese: 'THỰC',
				meaningVi: 'Tôi đã ăn sáng rồi',
				isSentence: true
			}
		]
	},
	{
		char: '見',
		sinoVietnamese: 'KIẾN',
		meaningVi: 'nhìn, xem, trông thấy',
		onyomi: ['ケン'],
		kunyomi: ['み.る', 'み.える', 'み.せる'],
		jlptLevel: 'N5',
		radical: '見',
		radicalNameVi: 'Bộ Kiến (trông thấy)',
		mnemonicVi: 'Đôi mắt (目) gắn trên đôi chân (儿) bước đi quan sát thế giới -> NHÌN THẤY (見).',
		vg: buildVg('見', [
			{ d: 'M 32 16 L 32 63', role: 'radical' },
			{ d: 'M 33 17 L 75 17 L 75 63', role: 'radical', corners: [15] },
			{ d: 'M 33 32 L 74 32', role: 'radical' },
			{ d: 'M 33 47 L 74 47', role: 'radical' },
			{ d: 'M 33 62 L 74 62', role: 'radical' },
			{ d: 'M 44 65 C 40 79 29 90 15 95', role: 'radical' },
			{
				d: 'M 60 64 L 60 85 C 60 92 67 93 81 93 L 93 93 L 93 82',
				role: 'radical',
				corners: [11],
				hane: true
			}
		]),
		clozePrompts: [
			{
				word: '見る',
				clozeDisplay: '映画を [ ? ] る',
				readingHiragana: 'えいがをみる',
				sinoVietnamese: 'KIẾN',
				meaningVi: 'xem phim'
			},
			{
				word: '意見',
				clozeDisplay: '意 [ ? ]',
				readingHiragana: 'いけん',
				sinoVietnamese: 'Ý KIẾN',
				meaningVi: 'ý kiến, quan điểm'
			},
			{
				word: '見学',
				clozeDisplay: '[ ? ] 学',
				readingHiragana: 'けんがく',
				sinoVietnamese: 'KIẾN HỌC',
				meaningVi: 'tham quan học tập'
			},
			{
				word: '花見',
				clozeDisplay: '春に花 [ ? ] をします',
				readingHiragana: 'はるにはなみをします',
				sinoVietnamese: 'HOA KIẾN',
				meaningVi: 'Ngắm hoa anh đào vào mùa xuân',
				isSentence: true
			}
		]
	},
	{
		char: '聞',
		sinoVietnamese: 'VĂN',
		meaningVi: 'nghe, hỏi thăm, tin tức',
		onyomi: ['ブン', 'モン'],
		kunyomi: ['き.く', 'き.こえる'],
		jlptLevel: 'N5',
		radical: '耳',
		radicalNameVi: 'Bộ Nhĩ (cái tai)',
		phoneticComponent: '門',
		mnemonicVi: 'Áp cái tai (耳) ngay giữa cánh cổng (門) để lắng NGHE (聞) tin tức.',
		vg: buildVg('聞', [
			{ d: 'M 18 16 L 18 93', role: 'phonetic' },
			{ d: 'M 19 17 L 44 17 L 44 43', role: 'phonetic', corners: [15] },
			{ d: 'M 19 30 L 43 30', role: 'phonetic' },
			{ d: 'M 19 43 L 43 43', role: 'phonetic' },
			{ d: 'M 64 16 L 64 43', role: 'phonetic' },
			{ d: 'M 65 17 L 90 17 L 90 91 L 81 84', role: 'phonetic', corners: [8], hane: true },
			{ d: 'M 65 30 L 89 30', role: 'phonetic' },
			{ d: 'M 65 43 L 89 43', role: 'phonetic' },
			{ d: 'M 34 52 L 73 52', role: 'radical' },
			{ d: 'M 42 53 L 42 81', role: 'radical' },
			{ d: 'M 43 62 L 64 62', role: 'radical' },
			{ d: 'M 43 71 L 64 71', role: 'radical' },
			{ d: 'M 32 83 L 72 77', role: 'radical' },
			{ d: 'M 65 53 L 65 95', role: 'radical' }
		]),
		clozePrompts: [
			{
				word: '新聞',
				clozeDisplay: '新 [ ? ]',
				readingHiragana: 'しんぶん',
				sinoVietnamese: 'TÂN VĂN',
				meaningVi: 'báo chí'
			},
			{
				word: '聞く',
				clozeDisplay: '音楽を [ ? ] く',
				readingHiragana: 'おんがくをきく',
				sinoVietnamese: 'VĂN',
				meaningVi: 'nghe nhạc'
			},
			{
				word: '聞こえる',
				clozeDisplay: '声が [ ? ] こえる',
				readingHiragana: 'こえがきこえる',
				sinoVietnamese: 'VĂN',
				meaningVi: 'nghe thấy tiếng nói'
			},
			{
				word: '先生に聞く',
				clozeDisplay: '先生に質問を [ ? ] きます',
				readingHiragana: 'せんせいにしつもんをききます',
				sinoVietnamese: 'VĂN',
				meaningVi: 'Hỏi giáo viên câu hỏi',
				isSentence: true
			}
		]
	},
	{
		char: '書',
		sinoVietnamese: 'THƯ',
		meaningVi: 'viết, sách vở, văn thư',
		onyomi: ['ショ'],
		kunyomi: ['か.く'],
		jlptLevel: 'N5',
		radical: '曰',
		radicalNameVi: 'Bộ Viết (nói/ghi)',
		mnemonicVi: 'Cầm cây bút lông (聿) ở trên ghi lời nói (曰) xuống trang giấy -> VIẾT SÁCH (書).',
		vg: buildVg('書', [
			{ d: 'M 30 21 L 76 21 L 76 41', role: 'other', corners: [21] },
			{ d: 'M 15 31 L 93 31', role: 'other' },
			{ d: 'M 30 41 L 76 41', role: 'other' },
			{ d: 'M 30 51 L 77 51', role: 'other' },
			{ d: 'M 17 62 L 92 62', role: 'other' },
			{ d: 'M 53 11 L 53 61', role: 'other' },
			{ d: 'M 33 70 L 35 94', role: 'radical' },
			{ d: 'M 34 71 L 75 71 L 73 94', role: 'radical', corners: [19] },
			{ d: 'M 35 82 L 73 82', role: 'radical' },
			{ d: 'M 36 94 L 73 94', role: 'radical' }
		]),
		clozePrompts: [
			{
				word: '辞書',
				clozeDisplay: '辞 [ ? ]',
				readingHiragana: 'じしょ',
				sinoVietnamese: 'TỪ THƯ',
				meaningVi: 'từ điển'
			},
			{
				word: '図書館',
				clozeDisplay: '図 [ ? ] 館',
				readingHiragana: 'としょかん',
				sinoVietnamese: 'ĐỒ THƯ QUÁN',
				meaningVi: 'thư viện'
			},
			{
				word: '書類',
				clozeDisplay: '[ ? ] 類',
				readingHiragana: 'しょるい',
				sinoVietnamese: 'THƯ LOẠI',
				meaningVi: 'tài liệu, giấy tờ'
			},
			{
				word: '手紙を書く',
				clozeDisplay: '漢字をきれいに [ ? ] きます',
				readingHiragana: 'かんじをきれいにかきます',
				sinoVietnamese: 'THƯ',
				meaningVi: 'Viết chữ Kanji thật đẹp',
				isSentence: true
			}
		]
	},
	{
		char: '読',
		sinoVietnamese: 'ĐỘC',
		meaningVi: 'đọc, đọc sách',
		onyomi: ['ドク', 'トク', 'トウ'],
		kunyomi: ['よ.む'],
		jlptLevel: 'N5',
		radical: '言',
		radicalNameVi: 'Bộ Ngôn (lời nói)',
		phoneticComponent: '売',
		mnemonicVi: 'Nhìn lời chữ (言) trong sách bán ở hiệu (売) và cất tiếng ĐỌC (読).',
		vg: buildVg('読', [
			...leftGonStrokes('radical'),
			{ d: 'M 48 25 L 89 25', role: 'phonetic' },
			{ d: 'M 68 13 L 68 38', role: 'phonetic' },
			{ d: 'M 53 39 L 84 39', role: 'phonetic' },
			{ d: 'M 47 49 L 45 62', role: 'phonetic' },
			{ d: 'M 48 50 L 91 50 L 85 61', role: 'phonetic', corners: [21], hane: true },
			{ d: 'M 60 59 C 57 75 49 87 39 94', role: 'phonetic' },
			{
				d: 'M 74 58 L 74 85 C 74 92 79 93 88 93 L 95 93 L 95 83',
				role: 'phonetic',
				corners: [12],
				hane: true
			}
		]),
		clozePrompts: [
			{
				word: '読書',
				clozeDisplay: '[ ? ] 書',
				readingHiragana: 'どくしょ',
				sinoVietnamese: 'ĐỘC THƯ',
				meaningVi: 'việc đọc sách'
			},
			{
				word: '読み方',
				clozeDisplay: '[ ? ] み方',
				readingHiragana: 'よみかた',
				sinoVietnamese: 'ĐỘC PHƯƠNG',
				meaningVi: 'cách đọc'
			},
			{
				word: '音読み',
				clozeDisplay: '音 [ ? ] み',
				readingHiragana: 'おんよみ',
				sinoVietnamese: 'ÂM ĐỘC',
				meaningVi: 'âm đọc On'
			},
			{
				word: '本を読む',
				clozeDisplay: '毎晩小説を [ ? ] みます',
				readingHiragana: 'まいばんしょうせつをよみます',
				sinoVietnamese: 'ĐỘC',
				meaningVi: 'Mỗi tối đều đọc tiểu thuyết',
				isSentence: true
			}
		]
	},
	{
		char: '青',
		sinoVietnamese: 'THANH',
		meaningVi: 'màu xanh, tươi trẻ, thanh xuân',
		onyomi: ['セイ', 'ショウ'],
		kunyomi: ['あお', 'あお.い'],
		jlptLevel: 'N4',
		radical: '青',
		radicalNameVi: 'Bộ Thanh (màu xanh)',
		phoneticComponent: '青',
		mnemonicVi: 'Mầm cây (生) mọc lên bên miệng giếng đọng ánh trăng (月) xanh biếc -> THANH (青 -> セイ).',
		vg: buildVg('青', rightSeiStrokes(16, 1.0, 'radical')),
		clozePrompts: [
			{
				word: '青い',
				clozeDisplay: '[ ? ] い空',
				readingHiragana: 'あおいそら',
				sinoVietnamese: 'THANH',
				meaningVi: 'bầu trời xanh'
			},
			{
				word: '青年',
				clozeDisplay: '[ ? ] 年',
				readingHiragana: 'せいねん',
				sinoVietnamese: 'THANH NIÊN',
				meaningVi: 'thanh niên'
			},
			{
				word: '青春',
				clozeDisplay: '[ ? ] 春',
				readingHiragana: 'せいしゅん',
				sinoVietnamese: 'THANH XUÂN',
				meaningVi: 'tuổi thanh xuân'
			},
			{
				word: '青信号',
				clozeDisplay: '[ ? ] 信号で渡ります',
				readingHiragana: 'あおしんごうでわたります',
				sinoVietnamese: 'THANH TÍN HIỆU',
				meaningVi: 'Sang đường khi đèn xanh',
				isSentence: true
			}
		]
	},
	{
		char: '清',
		sinoVietnamese: 'THANH',
		meaningVi: 'trong sạch, thanh khiết',
		onyomi: ['セイ', 'ショウ'],
		kunyomi: ['きよ.い', 'きよ.める'],
		jlptLevel: 'N3',
		radical: '氵',
		radicalNameVi: 'Bộ Thủy (nước)',
		phoneticComponent: '青',
		mnemonicVi: 'Dòng nước (氵) xanh trong (青) mát lành -> THANH KHIẾT (清, âm On vẫn là セイ!).',
		vg: buildVg('清', [
			{ d: 'M 18 18 L 28 27', role: 'radical' },
			{ d: 'M 14 42 L 25 51', role: 'radical' },
			{ d: 'M 15 88 L 29 66', role: 'radical' },
			...rightSeiStrokes(36, 0.74, 'phonetic')
		]),
		clozePrompts: [
			{
				word: '清潔',
				clozeDisplay: '[ ? ] 潔',
				readingHiragana: 'せいけつ',
				sinoVietnamese: 'THANH KHIẾT',
				meaningVi: 'sạch sẽ, vệ sinh'
			},
			{
				word: '清掃',
				clozeDisplay: '[ ? ] 掃',
				readingHiragana: 'せいそう',
				sinoVietnamese: 'THANH TẢO',
				meaningVi: 'dọn dẹp vệ sinh'
			},
			{
				word: '清水',
				clozeDisplay: '[ ? ] 水',
				readingHiragana: 'しみず',
				sinoVietnamese: 'THANH THỦY',
				meaningVi: 'dòng nước trong'
			},
			{
				word: '清潔な部屋',
				clozeDisplay: '部屋を [ ? ] 潔に保ちます',
				readingHiragana: 'へやをせいけつにたもちます',
				sinoVietnamese: 'THANH KHIẾT',
				meaningVi: 'Giữ căn phòng sạch sẽ',
				isSentence: true
			}
		]
	},
	{
		char: '晴',
		sinoVietnamese: 'TÌNH',
		meaningVi: 'trời nắng đẹp, quang đãng',
		onyomi: ['セイ'],
		kunyomi: ['は.れる', 'は.らす'],
		jlptLevel: 'N3',
		radical: '日',
		radicalNameVi: 'Bộ Nhật (mặt trời)',
		phoneticComponent: '青',
		mnemonicVi: 'Có mặt trời (日) tỏa sáng giữa bầu trời xanh (青) -> TRỜI NẮNG ĐẸP (晴, âm On: セイ!).',
		vg: buildVg('晴', [
			{ d: 'M 14 26 L 14 78', role: 'radical' },
			{ d: 'M 15 27 L 33 27 L 33 78', role: 'radical', corners: [9] },
			{ d: 'M 15 52 L 32 52', role: 'radical' },
			{ d: 'M 15 77 L 32 77', role: 'radical' },
			...rightSeiStrokes(40, 0.7, 'phonetic')
		]),
		clozePrompts: [
			{
				word: '晴天',
				clozeDisplay: '[ ? ] 天',
				readingHiragana: 'せいてん',
				sinoVietnamese: 'TÌNH THIÊN',
				meaningVi: 'trời quang mây tạnh'
			},
			{
				word: '晴れる',
				clozeDisplay: '明日は [ ? ] れる',
				readingHiragana: 'あしたははれる',
				sinoVietnamese: 'TÌNH',
				meaningVi: 'ngày mai trời nắng'
			},
			{
				word: '素晴らしい',
				clozeDisplay: '素 [ ? ] らしい',
				readingHiragana: 'すばらしい',
				sinoVietnamese: 'TỐ TÌNH',
				meaningVi: 'tuyệt vời'
			},
			{
				word: 'よく晴れた日',
				clozeDisplay: '今日はよく [ ? ] れています',
				readingHiragana: 'きょうはよくはれています',
				sinoVietnamese: 'TÌNH',
				meaningVi: 'Hôm nay trời nắng rất đẹp',
				isSentence: true
			}
		]
	},
	{
		char: '精',
		sinoVietnamese: 'TINH',
		meaningVi: 'tinh thần, tinh túy, tinh thông',
		onyomi: ['セイ', 'ショウ'],
		kunyomi: [],
		jlptLevel: 'N3',
		radical: '米',
		radicalNameVi: 'Bộ Mễ (lúa gạo)',
		phoneticComponent: '青',
		mnemonicVi: 'Hạt gạo (米) được sàng lọc kỹ càng tươi xanh (青) nhất -> TINH TÚY / TINH THẦN (精, セイ!).',
		vg: buildVg('精', [
			{ d: 'M 14 26 L 21 36', role: 'radical' },
			{ d: 'M 38 24 L 31 36', role: 'radical' },
			{ d: 'M 11 45 L 39 45', role: 'radical' },
			{ d: 'M 26 14 L 26 93', role: 'radical' },
			{ d: 'M 25 46 C 20 61 15 72 10 81', role: 'radical' },
			{ d: 'M 28 53 L 38 64', role: 'radical' },
			...rightSeiStrokes(42, 0.67, 'phonetic')
		]),
		clozePrompts: [
			{
				word: '精神',
				clozeDisplay: '[ ? ] 神',
				readingHiragana: 'せいしん',
				sinoVietnamese: 'TINH THẦN',
				meaningVi: 'tinh thần, tâm trí'
			},
			{
				word: '精密',
				clozeDisplay: '[ ? ] 密',
				readingHiragana: 'せいみつ',
				sinoVietnamese: 'TINH MẬT',
				meaningVi: 'tinh vi, chính xác'
			},
			{
				word: '精一杯',
				clozeDisplay: '[ ? ] 一杯',
				readingHiragana: 'せいいっぱい',
				sinoVietnamese: 'TINH NHẤT BÔI',
				meaningVi: 'hết sức mình'
			},
			{
				word: '精神的',
				clozeDisplay: '[ ? ] 神的に成長する',
				readingHiragana: 'せいしんてきにせいちょうする',
				sinoVietnamese: 'TINH THẦN ĐÍCH',
				meaningVi: 'Trưởng thành về mặt tinh thần',
				isSentence: true
			}
		]
	},
	{
		char: '請',
		sinoVietnamese: 'THỈNH',
		meaningVi: 'thỉnh cầu, yêu cầu, xin phép',
		onyomi: ['セイ', 'シン'],
		kunyomi: ['こ.う', 'う.ける'],
		jlptLevel: 'N2',
		radical: '言',
		radicalNameVi: 'Bộ Ngôn (lời nói)',
		phoneticComponent: '青',
		mnemonicVi: 'Dùng lời nói (言) chân thành trong sáng (青) để THỈNH CẦU / YÊU CẦU (請, セイ!).',
		vg: buildVg('請', [...leftGonStrokes('radical'), ...rightSeiStrokes(45, 0.64, 'phonetic')]),
		clozePrompts: [
			{
				word: '請求',
				clozeDisplay: '[ ? ] 求',
				readingHiragana: 'せいきゅう',
				sinoVietnamese: 'THỈNH CẦU',
				meaningVi: 'yêu cầu thanh toán, đòi hỏi'
			},
			{
				word: '申請',
				clozeDisplay: '申 [ ? ]',
				readingHiragana: 'しんせい',
				sinoVietnamese: 'THÂN THỈNH',
				meaningVi: 'đăng ký, nộp đơn xin'
			},
			{
				word: '請求書',
				clozeDisplay: '[ ? ] 求書',
				readingHiragana: 'せいきゅうしょ',
				sinoVietnamese: 'THỈNH CẦU THƯ',
				meaningVi: 'hóa đơn thanh toán'
			},
			{
				word: 'ビザを申請する',
				clozeDisplay: 'ビザを申 [ ? ] します',
				readingHiragana: 'びざをしんせいします',
				sinoVietnamese: 'THÂN THỈNH',
				meaningVi: 'Nộp đơn xin thị thực (visa)',
				isSentence: true
			}
		]
	},
	{
		char: '情',
		sinoVietnamese: 'TÌNH',
		meaningVi: 'tình cảm, thông tin, tình hình',
		onyomi: ['ジョウ', 'セイ'],
		kunyomi: ['なさ.け'],
		jlptLevel: 'N3',
		radical: '忄',
		radicalNameVi: 'Bộ Tâm đứng (trái tim)',
		phoneticComponent: '青',
		mnemonicVi: 'Trái tim (忄) luôn giữ sắc xanh chân thật (青) -> TÌNH CẢM / THÔNG TIN (情).',
		vg: buildVg('情', [
			{ d: 'M 16 36 L 13 55', role: 'radical' },
			{ d: 'M 31 32 L 38 44', role: 'radical' },
			{ d: 'M 25 14 L 25 94', role: 'radical' },
			...rightSeiStrokes(40, 0.7, 'phonetic')
		]),
		clozePrompts: [
			{
				word: '情報',
				clozeDisplay: '[ ? ] 報',
				readingHiragana: 'じょうほう',
				sinoVietnamese: 'TÌNH BÁO',
				meaningVi: 'thông tin'
			},
			{
				word: '感情',
				clozeDisplay: '感 [ ? ]',
				readingHiragana: 'かんじょう',
				sinoVietnamese: 'CẢM TÌNH',
				meaningVi: 'cảm xúc, tình cảm'
			},
			{
				word: '事情',
				clozeDisplay: '事 [ ? ]',
				readingHiragana: 'じじょう',
				sinoVietnamese: 'SỰ TÌNH',
				meaningVi: 'hoàn cảnh, sự tình'
			},
			{
				word: '情報を集める',
				clozeDisplay: '新しい [ ? ] 報を集めます',
				readingHiragana: 'あたらしいじょうほうをあつめます',
				sinoVietnamese: 'TÌNH BÁO',
				meaningVi: 'Thu thập thông tin mới',
				isSentence: true
			}
		]
	},
	{
		char: '待',
		sinoVietnamese: 'ĐÃI',
		meaningVi: 'chờ đợi, đối đãi, kỳ vọng',
		onyomi: ['タイ'],
		kunyomi: ['ま.つ'],
		jlptLevel: 'N4',
		radical: '彳',
		radicalNameVi: 'Bộ Xích (bước chân)',
		phoneticComponent: '寺',
		mnemonicVi: 'Dừng bước chân (彳 - 2 phẩy + 1 sổ) đứng trước cổng chùa (寺) để CHỜ ĐỢI (待). Đừng nhầm với 持 (bàn tay 扌)!',
		vg: buildVg('待', [
			{ d: 'M 31 16 C 25 24 19 31 12 37', role: 'radical' },
			{ d: 'M 34 34 C 27 45 19 54 10 62', role: 'radical' },
			{ d: 'M 26 48 L 26 94', role: 'radical' },
			...rightJiStrokes('phonetic')
		]),
		clozePrompts: [
			{
				word: '待つ',
				clozeDisplay: 'バスを [ ? ] つ',
				readingHiragana: 'ばすをまつ',
				sinoVietnamese: 'ĐÃI',
				meaningVi: 'đợi xe buýt'
			},
			{
				word: '期待',
				clozeDisplay: '期 [ ? ]',
				readingHiragana: 'きたい',
				sinoVietnamese: 'KỲ ĐÃI',
				meaningVi: 'kỳ vọng, mong đợi'
			},
			{
				word: '招待',
				clozeDisplay: '招 [ ? ]',
				readingHiragana: 'しょうたい',
				sinoVietnamese: 'CHIÊU ĐÃI',
				meaningVi: 'mời, chiêu đãi'
			},
			{
				word: '少々お待ちください',
				clozeDisplay: '少々お [ ? ] ちください',
				readingHiragana: 'しょうしょうおまちください',
				sinoVietnamese: 'ĐÃI',
				meaningVi: 'Xin vui lòng chờ một chút',
				isSentence: true
			}
		]
	},
	{
		char: '持',
		sinoVietnamese: 'TRÌ',
		meaningVi: 'cầm, nắm, mang theo, duy trì',
		onyomi: ['ジ'],
		kunyomi: ['も.つ'],
		jlptLevel: 'N4',
		radical: '扌',
		radicalNameVi: 'Bộ Thủ gãy (bàn tay)',
		phoneticComponent: '寺',
		mnemonicVi: 'Dùng bàn tay (扌) CẦM GIỮ (持) đồ vật mang lên chùa (寺). Phân biệt với 待 (bộ Xích 彳 - bước chân chờ đợi)!',
		vg: buildVg('持', [
			{ d: 'M 12 37 L 37 37', role: 'radical' },
			{ d: 'M 26 14 L 26 92 L 18 85', role: 'radical', hane: true },
			{ d: 'M 11 67 L 36 53', role: 'radical' },
			...rightJiStrokes('phonetic')
		]),
		clozePrompts: [
			{
				word: '持つ',
				clozeDisplay: '荷物を [ ? ] つ',
				readingHiragana: 'にもつをもつ',
				sinoVietnamese: 'TRÌ',
				meaningVi: 'cầm hành lý'
			},
			{
				word: '気持ち',
				clozeDisplay: '気 [ ? ] ち',
				readingHiragana: 'きもち',
				sinoVietnamese: 'KHÍ TRÌ',
				meaningVi: 'cảm giác, tâm trạng'
			},
			{
				word: '維持',
				clozeDisplay: '維 [ ? ]',
				readingHiragana: 'いじ',
				sinoVietnamese: 'DUY TRÌ',
				meaningVi: 'duy trì'
			},
			{
				word: '傘を持って行く',
				clozeDisplay: '傘を [ ? ] って行きます',
				readingHiragana: 'かさをもっていきます',
				sinoVietnamese: 'TRÌ',
				meaningVi: 'Mang theo ô đi ra ngoài',
				isSentence: true
			}
		]
	},
	{
		char: '未',
		sinoVietnamese: 'VỊ',
		meaningVi: 'chưa, vị lai (nét ngang trên NGẮN)',
		onyomi: ['ミ'],
		kunyomi: ['いま.だ'],
		jlptLevel: 'N3',
		radical: '木',
		radicalNameVi: 'Bộ Mộc (cây)',
		mnemonicVi: 'Ngọn cây (nét ngang trên) còn NGẮN chưa mọc hết -> CHƯA / TƯƠNG LAI (未). Khác với 末 (ngọn dài)!',
		vg: buildVg('未', [
			{ d: 'M 31 31 L 77 31', role: 'other' },
			{ d: 'M 16 50 L 92 50', role: 'radical' },
			{ d: 'M 54 12 L 54 95', role: 'radical' },
			{ d: 'M 52 50 C 40 67 26 80 12 89', role: 'radical' },
			{ d: 'M 56 50 C 68 67 82 80 96 89', role: 'radical' }
		]),
		clozePrompts: [
			{
				word: '未来',
				clozeDisplay: '[ ? ] 来',
				readingHiragana: 'みらい',
				sinoVietnamese: 'VỊ LAI',
				meaningVi: 'tương lai'
			},
			{
				word: '未定',
				clozeDisplay: '[ ? ] 定',
				readingHiragana: 'みてい',
				sinoVietnamese: 'VỊ ĐỊNH',
				meaningVi: 'chưa quyết định'
			},
			{
				word: '未成年',
				clozeDisplay: '[ ? ] 成年',
				readingHiragana: 'みせいねん',
				sinoVietnamese: 'VỊ THÀNH NIÊN',
				meaningVi: 'vị thành niên'
			},
			{
				word: '明るい未来',
				clozeDisplay: '明るい [ ? ] 来を信じます',
				readingHiragana: 'あかるいみらいをしんじます',
				sinoVietnamese: 'VỊ LAI',
				meaningVi: 'Tin vào tương lai tươi sáng',
				isSentence: true
			}
		]
	},
	{
		char: '末',
		sinoVietnamese: 'MẠT',
		meaningVi: 'cuối cùng, ngọn cây (nét ngang trên DÀI)',
		onyomi: ['マツ', 'バツ'],
		kunyomi: ['すえ'],
		jlptLevel: 'N3',
		radical: '木',
		radicalNameVi: 'Bộ Mộc (cây)',
		mnemonicVi: 'Cành ngọn trên cùng vươn DÀI hết cỡ -> CUỐI CÙNG (末, 週末 cuối tuần). Khác với 未 (ngọn ngắn)!',
		vg: buildVg('末', [
			{ d: 'M 16 31 L 92 31', role: 'other' },
			{ d: 'M 31 50 L 77 50', role: 'radical' },
			{ d: 'M 54 12 L 54 95', role: 'radical' },
			{ d: 'M 52 50 C 40 67 26 80 12 89', role: 'radical' },
			{ d: 'M 56 50 C 68 67 82 80 96 89', role: 'radical' }
		]),
		clozePrompts: [
			{
				word: '週末',
				clozeDisplay: '週 [ ? ]',
				readingHiragana: 'しゅうまつ',
				sinoVietnamese: 'CHU MẠT',
				meaningVi: 'cuối tuần'
			},
			{
				word: '月末',
				clozeDisplay: '月 [ ? ]',
				readingHiragana: 'げつまつ',
				sinoVietnamese: 'NGUYỆT MẠT',
				meaningVi: 'cuối tháng'
			},
			{
				word: '年末',
				clozeDisplay: '年 [ ? ]',
				readingHiragana: 'ねんまつ',
				sinoVietnamese: 'NIÊN MẠT',
				meaningVi: 'cuối năm'
			},
			{
				word: '週末の予定',
				clozeDisplay: '週 [ ? ] に旅行します',
				readingHiragana: 'しゅうまつにりょこうします',
				sinoVietnamese: 'CHU MẠT',
				meaningVi: 'Đi du lịch vào dịp cuối tuần',
				isSentence: true
			}
		]
	},
	{
		char: '土',
		sinoVietnamese: 'THỔ',
		meaningVi: 'đất đai, thứ Bảy (nét đáy DÀI)',
		onyomi: ['ド', 'ト'],
		kunyomi: ['つち'],
		jlptLevel: 'N5',
		radical: '土',
		radicalNameVi: 'Bộ Thổ (đất)',
		mnemonicVi: 'Mầm cây chữ thập (+) mọc vững trên mặt ĐẤT rộng DÀI ở dưới -> THỔ (土). Khác với 士 (ngang trên dài)!',
		vg: buildVg('土', [
			{ d: 'M 28 47 L 80 47', role: 'radical' },
			{ d: 'M 54 18 L 54 84', role: 'radical' },
			{ d: 'M 15 85 L 93 85', role: 'radical' }
		]),
		clozePrompts: [
			{
				word: '土曜日',
				clozeDisplay: '[ ? ] 曜日',
				readingHiragana: 'どようび',
				sinoVietnamese: 'THỔ DIỆU NHẬT',
				meaningVi: 'thứ Bảy'
			},
			{
				word: '土地',
				clozeDisplay: '[ ? ] 地',
				readingHiragana: 'とち',
				sinoVietnamese: 'THỔ ĐỊA',
				meaningVi: 'đất đai'
			},
			{
				word: 'お土産',
				clozeDisplay: 'お [ ? ] 産',
				readingHiragana: 'おみやげ',
				sinoVietnamese: 'THỔ SẢN',
				meaningVi: 'quà lưu niệm đặc sản'
			},
			{
				word: '土曜日',
				clozeDisplay: '[ ? ] 曜日に友達と会います',
				readingHiragana: 'どようびにともだちとあいます',
				sinoVietnamese: 'THỔ DIỆU NHẬT',
				meaningVi: 'Gặp bạn bè vào thứ Bảy',
				isSentence: true
			}
		]
	},
	{
		char: '士',
		sinoVietnamese: 'SĨ',
		meaningVi: 'chiến sĩ, học sĩ, chuyên gia (nét trên DÀI)',
		onyomi: ['シ'],
		kunyomi: ['さむらい'],
		jlptLevel: 'N4',
		radical: '士',
		radicalNameVi: 'Bộ Sĩ (kẻ sĩ)',
		mnemonicVi: 'Kẻ SĨ (士) bờ vai ngang trên rộng DÀI vững chãi, chân đứng gọn ở dưới. Khác với 土 (đáy dài)!',
		vg: buildVg('士', [
			{ d: 'M 16 44 L 92 44', role: 'radical' },
			{ d: 'M 54 16 L 54 84', role: 'radical' },
			{ d: 'M 27 85 L 81 85', role: 'radical' }
		]),
		clozePrompts: [
			{
				word: '武士',
				clozeDisplay: '武 [ ? ]',
				readingHiragana: 'ぶし',
				sinoVietnamese: 'VÕ SĨ',
				meaningVi: 'võ sĩ Samurai'
			},
			{
				word: '弁護士',
				clozeDisplay: '弁護 [ ? ]',
				readingHiragana: 'べんごし',
				sinoVietnamese: 'BIỆN HỘ SĨ',
				meaningVi: 'luật sư'
			},
			{
				word: '富士山',
				clozeDisplay: '富 [ ? ] 山',
				readingHiragana: 'ふじさん',
				sinoVietnamese: 'PHÚ SĨ SƠN',
				meaningVi: 'núi Phú Sĩ'
			},
			{
				word: '会計士',
				clozeDisplay: '兄は公認会計 [ ? ] です',
				readingHiragana: 'あにはこうにんかいけいしです',
				sinoVietnamese: 'HỘI KẾ SĨ',
				meaningVi: 'Anh trai tôi là kế toán viên công chứng',
				isSentence: true
			}
		]
	}
];

export const EMBEDDED_KANJI_PROFILES = new Map<string, KanjiPracticeProfile>(
	EMBEDDED_PROFILES_LIST.map((p) => [p.char, p])
);

export const PRESET_KANJI_DECKS: ReadonlyArray<{
	id: string;
	labelVi: string;
	badge: string;
	descriptionVi: string;
	chars: string[];
}> = [
	{
		id: 'n4-core',
		labelVi: 'Từ vựng cốt lõi N4',
		badge: 'N4',
		descriptionVi: 'Cặp chữ thông dụng 勉強 · 待持 · 青士',
		chars: ['勉', '強', '待', '持', '青', '士']
	},
	{
		id: 'n5-foundation',
		labelVi: 'Nền tảng JLPT N5',
		badge: 'N5',
		descriptionVi: '11 chữ Hán nhập môn: 日本語 · 学校 · 食見聞書読 · 土',
		chars: ['日', '本', '語', '学', '校', '食', '見', '聞', '書', '読', '土']
	},
	{
		id: 'phonetic-sei',
		labelVi: 'Họ Thanh phù 青 (セイ)',
		badge: 'N3',
		descriptionVi: '6 chữ chung gốc âm THANH/TÌNH/TINH/THỈNH -> セイ',
		chars: ['青', '清', '晴', '精', '請', '情']
	},
	{
		id: 'confusable-twins',
		labelVi: 'Đặc trị Cặp chữ dễ nhầm',
		badge: 'Tỷ lệ nét',
		descriptionVi: 'Rèn mắt & tay phân biệt 未/末 · 土/士 · 待/持',
		chars: ['未', '末', '土', '士', '待', '持']
	}
];

interface BundleKanjiMeta {
	sinoVietnamese?: string;
	meaningVi?: string;
	jlptLevel?: string;
}

type EnrichedKanjiVGData = KanjiVGData & BundleKanjiMeta;

export interface KanjiCatalogItem {
	char: string;
	sinoVietnamese: string;
	meaningVi: string;
	onyomi: string[];
	kunyomi: string[];
	jlptLevel: JlptLevel | string;
	strokeCount: number;
	radical?: string;
	radicalNameVi?: string;
	hasStrokes: boolean;
	freqRank?: number;
}

export interface KanjiCatalogFilterOptions {
	jlpt?: string;
	query?: string;
	onlyWithStrokes?: boolean;
}

// Runtime caches for fetched /data/kanjivg-bundle.json (360+ real KanjiVG), /data/core-seed.json, and API responses
const vgCache = new Map<string, KanjiVGData>(
	EMBEDDED_PROFILES_LIST.map((p) => [p.char, p.vg])
);
const profileCache = new Map<string, KanjiPracticeProfile>(EMBEDDED_KANJI_PROFILES);
const provisionalProfileChars = new Set<string>();
const bundleMetaCache = new Map<string, BundleKanjiMeta>();
const coreSeedEntryCache = new Map<string, KanjiEntry>();
let bundleLoadPromise: Promise<void> | null = null;
let coreSeedLoadPromise: Promise<void> | null = null;

function foldKanjiQueryVi(input: string): string {
	return input
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/đ/g, 'd')
		.replace(/Đ/g, 'D')
		.toLowerCase()
		.trim();
}

function jlptSortRank(level?: string): number {
	switch ((level ?? '').toUpperCase()) {
		case 'N5':
			return 1;
		case 'N4':
			return 2;
		case 'N3':
			return 3;
		case 'N2':
			return 4;
		case 'N1':
			return 5;
		default:
			return 6;
	}
}

function isStaticOnlyKanjiHost(): boolean {
	if (typeof window === 'undefined') return false;
	const host = (window.location?.hostname ?? '').toLowerCase();
	if (!host.endsWith('.github.io')) return false;
	const envApi = (
		(import.meta.env as Record<string, string | undefined> | undefined)?.PUBLIC_API_BASE_URL ?? ''
	).trim();
	return envApi === '';
}

function createEmptyVgForChar(char: string, strokeCount = 0): KanjiVGData {
	return {
		char,
		unicodeHex: (char.codePointAt(0) ?? 0).toString(16).padStart(5, '0'),
		viewBoxSize: 109,
		strokeCount,
		strokes: []
	};
}

function normalizeLoadedVg(raw: KanjiVGData): KanjiVGData {
	const strokes: KanjiStrokeVector[] = (raw.strokes ?? []).map((s, idx) => {
		if (s.points32 && s.points32.length === 32 && s.arcLength > 0) {
			return { ...s, index: idx };
		}
		const sampled = sampleSvgPath32(s.svgPath ?? '', 32);
		return {
			...s,
			index: idx,
			points32: sampled.points,
			arcLength: s.arcLength > 0 ? s.arcLength : sampled.arcLength
		};
	});
	return {
		char: raw.char,
		unicodeHex: raw.unicodeHex || (raw.char.codePointAt(0) ?? 0).toString(16).padStart(5, '0'),
		viewBoxSize: raw.viewBoxSize || 109,
		strokeCount: strokes.length || raw.strokeCount || 0,
		strokes
	};
}

function sanitizeClozeDisplay(rawCloze: string, targetChar: string): string {
	const trimmed = rawCloze.trim();
	if (!trimmed) return '[ ? ]';
	if (targetChar && trimmed.includes(targetChar)) {
		return trimmed.split(targetChar).join('[ ? ]');
	}
	return trimmed;
}

function buildClozePromptsFromEntry(entry: KanjiEntry): CopybookClozePrompt[] {
	const prompts: CopybookClozePrompt[] = [];
	for (const group of entry.compoundsByReading ?? []) {
		for (const item of group.items ?? []) {
			const rawCloze =
				item.clozePrompt && item.clozePrompt.trim()
					? item.clozePrompt
					: item.word.split(entry.char).join('[ ? ]');
			prompts.push({
				word: item.word,
				clozeDisplay: sanitizeClozeDisplay(rawCloze, entry.char),
				readingHiragana:
					item.readingHira && !item.readingHira.includes(entry.char) ? item.readingHira : '',
				sinoVietnamese: item.sinoVietnamese || entry.sinoVietnamese || 'HÁN TỰ',
				meaningVi: item.meaningVi
			});
		}
	}
	if (prompts.length > 0) return prompts;

	const rawFallbackReading = entry.onyomi?.[0] ?? entry.kunyomi?.[0] ?? '';
	const fallbackReading = rawFallbackReading.includes(entry.char) ? '' : rawFallbackReading;
	const sino = entry.sinoVietnamese || 'HÁN TỰ';
	return [
		{
			word: entry.char,
			clozeDisplay: `[ ? ] (${sino})`,
			readingHiragana: fallbackReading,
			sinoVietnamese: sino,
			meaningVi: entry.meaningVi || 'Viết chữ Hán tương ứng từ trí nhớ'
		}
	];
}

function buildProfileFromSeedOrApiEntry(
	target: string,
	entry: KanjiEntry,
	vg: KanjiVGData
): KanjiPracticeProfile {
	const bMeta = bundleMetaCache.get(target);
	const sino = entry.sinoVietnamese || bMeta?.sinoVietnamese || 'HÁN TỰ';
	const meaning =
		(entry.meaningVi && entry.meaningVi !== target ? entry.meaningVi : '') ||
		bMeta?.meaningVi ||
		'Chữ Hán chuẩn MEXT';
	return {
		char: target,
		sinoVietnamese: sino,
		meaningVi: meaning,
		onyomi: entry.onyomi ?? [],
		kunyomi: entry.kunyomi ?? [],
		jlptLevel: entry.jlptLevel ?? bMeta?.jlptLevel ?? 'N4',
		radical: entry.radical ?? target,
		radicalNameVi: entry.radicalNameVi ?? `Bộ ${entry.radical ?? target}`,
		phoneticComponent: entry.phoneticFamily?.phoneticRoot,
		mnemonicVi: entry.mnemonicVi,
		vg,
		clozePrompts: buildClozePromptsFromEntry({
			...entry,
			char: target,
			sinoVietnamese: sino,
			meaningVi: meaning
		})
	};
}

function buildProvisionalProfileFromVg(target: string, vg: KanjiVGData): KanjiPracticeProfile {
	const bMeta = bundleMetaCache.get(target);
	const sino = bMeta?.sinoVietnamese || 'HÁN TỰ';
	const meaning = bMeta?.meaningVi || 'Viết chữ Hán tương ứng từ trí nhớ';
	return {
		char: target,
		sinoVietnamese: sino,
		meaningVi: bMeta?.meaningVi || 'Chữ Hán chuẩn MEXT',
		onyomi: [],
		kunyomi: [],
		jlptLevel: bMeta?.jlptLevel || 'N3',
		radical: target,
		radicalNameVi: 'Chữ Hán chuẩn MEXT',
		vg,
		clozePrompts: [
			{
				word: target,
				clozeDisplay: `[ ? ] (${vg.strokeCount} nét)`,
				readingHiragana: '',
				sinoVietnamese: sino,
				meaningVi: meaning
			}
		]
	};
}

/**
 * Registers a parsed `/data/kanjivg-bundle.json` payload into memory caches (360+ real KanjiVG strokes + metadata).
 */
export function registerKanjiVgBundlePayload(
	payload:
		| Record<string, EnrichedKanjiVGData>
		| EnrichedKanjiVGData[]
		| { items?: EnrichedKanjiVGData[]; kanji?: Record<string, EnrichedKanjiVGData> }
): void {
	const registerVg = (vgRaw: EnrichedKanjiVGData) => {
		if (!vgRaw?.char || !Array.isArray(vgRaw.strokes) || vgRaw.strokes.length === 0) return;
		const normalized = normalizeLoadedVg(vgRaw);
		vgCache.set(normalized.char, normalized);

		if (vgRaw.sinoVietnamese || vgRaw.meaningVi || vgRaw.jlptLevel) {
			bundleMetaCache.set(normalized.char, {
				sinoVietnamese: vgRaw.sinoVietnamese,
				meaningVi: vgRaw.meaningVi,
				jlptLevel: vgRaw.jlptLevel ? String(vgRaw.jlptLevel) : undefined
			});
		}

		// Hydrate full profile immediately if core-seed entry is already cached;
		// otherwise register a provisional profile so all 360+ Kanji are immediately discoverable.
		if (!EMBEDDED_KANJI_PROFILES.has(normalized.char)) {
			const seedEntry = coreSeedEntryCache.get(normalized.char);
			if (seedEntry) {
				profileCache.set(
					normalized.char,
					buildProfileFromSeedOrApiEntry(normalized.char, seedEntry, normalized)
				);
				provisionalProfileChars.delete(normalized.char);
			} else if (!profileCache.has(normalized.char)) {
				profileCache.set(normalized.char, buildProvisionalProfileFromVg(normalized.char, normalized));
				provisionalProfileChars.add(normalized.char);
			}
		}
	};

	if (Array.isArray(payload)) {
		for (const item of payload) registerVg(item);
	} else if (payload && typeof payload === 'object') {
		if ('items' in payload && Array.isArray(payload.items)) {
			for (const item of payload.items) registerVg(item);
		} else if ('kanji' in payload && payload.kanji && typeof payload.kanji === 'object') {
			for (const item of Object.values(payload.kanji)) registerVg(item);
		} else {
			for (const val of Object.values(payload)) {
				if (val && typeof val === 'object' && 'char' in val && 'strokes' in val) {
					registerVg(val as EnrichedKanjiVGData);
				}
			}
		}
	}
}

/**
 * Registers a parsed `/data/core-seed.json` payload into memory caches (360+ rich KanjiEntry items).
 */
export function registerCoreSeedPayload(seedJson: {
	kanji?: KanjiEntry[];
	kanjiItems?: KanjiEntry[];
}): void {
	const kanjiList = seedJson.kanji ?? seedJson.kanjiItems ?? [];
	for (const entry of kanjiList) {
		if (!entry?.char) continue;
		coreSeedEntryCache.set(entry.char, entry);
		if (entry.kanjiVg && !vgCache.has(entry.char)) {
			vgCache.set(entry.char, normalizeLoadedVg(entry.kanjiVg));
		}
		if (!EMBEDDED_KANJI_PROFILES.has(entry.char)) {
			const vg =
				(entry.kanjiVg ? normalizeLoadedVg(entry.kanjiVg) : null) ?? vgCache.get(entry.char);
			if (vg && vg.strokes.length > 0) {
				profileCache.set(entry.char, buildProfileFromSeedOrApiEntry(entry.char, entry, vg));
				provisionalProfileChars.delete(entry.char);
			}
		}
	}
}

/**
 * Worker-safe, `BASE_PATH=/duro`-safe static asset resolver (never emits broken `./data/...`
 * on nested SPA routes such as `/duro/kanji-studio`).
 */
function resolveStaticBasePath(): string {
	try {
		if (
			typeof import.meta !== 'undefined' &&
			import.meta.url &&
			!import.meta.url.startsWith('file:') &&
			!import.meta.url.startsWith('blob:') &&
			!import.meta.url.startsWith('data:')
		) {
			const parsed = new URL(import.meta.url);
			const appIdx = parsed.pathname.indexOf('/_app/');
			if (appIdx >= 0) {
				return parsed.pathname.slice(0, appIdx).replace(/\/$/, '');
			}
		}
	} catch {
		// Ignore malformed URL
	}

	if (typeof document !== 'undefined' && typeof window !== 'undefined') {
		const assetNode = document.querySelector<HTMLLinkElement | HTMLScriptElement>(
			'link[href*="/_app/"], script[src*="/_app/"]'
		);
		const ref = assetNode?.getAttribute('href') ?? assetNode?.getAttribute('src') ?? '';
		if (ref) {
			try {
				const parsed = new URL(ref, window.location.href);
				const appIdx = parsed.pathname.indexOf('/_app/');
				if (appIdx >= 0) {
					return parsed.pathname.slice(0, appIdx).replace(/\/$/, '');
				}
			} catch {
				// Ignore malformed URL
			}
		}
	}

	const viteBase = (import.meta.env?.BASE_URL || '/').trim();
	if (viteBase.startsWith('/')) {
		return viteBase.replace(/\/$/, '');
	}

	return '';
}

function resolveStaticAssetUrl(assetPath: string): string {
	const base = resolveStaticBasePath();
	const clean = assetPath.startsWith('/') ? assetPath : `/${assetPath}`;
	return `${base}${clean}`;
}

/**
 * Lazily loads `${base}/data/kanjivg-bundle.json` once and merges into memory cache.
 */
export async function preloadKanjiVgBundle(fetchFn?: typeof fetch): Promise<void> {
	if (typeof window === 'undefined' && !fetchFn) return;
	if (bundleLoadPromise) return bundleLoadPromise;

	bundleLoadPromise = (async () => {
		const f = fetchFn ?? fetch;
		const res = await f(resolveStaticAssetUrl('/data/kanjivg-bundle.json'), {
			headers: { Accept: 'application/json' }
		});
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const payload = (await res.json()) as
			| Record<string, EnrichedKanjiVGData>
			| EnrichedKanjiVGData[]
			| { items?: EnrichedKanjiVGData[]; kanji?: Record<string, EnrichedKanjiVGData> };
		registerKanjiVgBundlePayload(payload);
	})().catch(() => {
		bundleLoadPromise = null;
	});

	return bundleLoadPromise;
}

/**
 * Lazily loads `${base}/data/core-seed.json` once for offline compound/reading metadata of all 360+ Kanji.
 */
export async function preloadCoreSeedProfiles(fetchFn?: typeof fetch): Promise<void> {
	if (typeof window === 'undefined' && !fetchFn) return;
	if (coreSeedLoadPromise) return coreSeedLoadPromise;

	coreSeedLoadPromise = (async () => {
		const f = fetchFn ?? fetch;
		const res = await f(resolveStaticAssetUrl('/data/core-seed.json'), {
			headers: { Accept: 'application/json' }
		});
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const seedJson = (await res.json()) as {
			kanji?: KanjiEntry[];
			kanjiItems?: KanjiEntry[];
		};
		registerCoreSeedPayload(seedJson);
	})().catch(() => {
		coreSeedLoadPromise = null;
	});

	return coreSeedLoadPromise;
}

/**
 * Synchronously retrieves an embedded or cached KanjiPracticeProfile in 0ms if available.
 */
export function getKanjiProfileSync(char: string): KanjiPracticeProfile | null {
	const first = Array.from(char.trim())[0];
	if (!first) return null;
	return profileCache.get(first) ?? null;
}

/**
 * Builds a safe, non-leaking fallback `KanjiPracticeProfile` for `char` WITHOUT ever replacing
 * the character with `'勉'` (preventing `each_key_duplicate` crashes and wrong-Kanji teaching).
 */
export function createFallbackKanjiProfile(char: string): KanjiPracticeProfile {
	const target = Array.from(char.trim())[0] || '勉';
	const cached = profileCache.get(target);
	if (cached) return cached;

	const vg = vgCache.get(target) ?? createEmptyVgForChar(target, 0);
	const seedEntry = coreSeedEntryCache.get(target);
	if (seedEntry) {
		return buildProfileFromSeedOrApiEntry(target, seedEntry, vg);
	}

	const bMeta = bundleMetaCache.get(target);
	const sino = bMeta?.sinoVietnamese || 'HÁN TỰ';
	const meaning = bMeta?.meaningVi || 'Viết chữ Hán tương ứng từ trí nhớ';
	const jlpt = bMeta?.jlptLevel || 'N3';
	const strokeLabel = vg.strokeCount > 0 ? `${vg.strokeCount} nét` : sino;

	return {
		char: target,
		sinoVietnamese: sino,
		meaningVi: bMeta?.meaningVi || 'Chữ Hán ngoài kho ngoại tuyến',
		onyomi: [],
		kunyomi: [],
		jlptLevel: jlpt,
		radical: target,
		radicalNameVi: 'Chữ Hán chuẩn MEXT',
		vg,
		clozePrompts: [
			{
				word: target,
				clozeDisplay: `[ ? ] (${strokeLabel})`,
				readingHiragana: '',
				sinoVietnamese: sino,
				meaningVi: meaning
			}
		]
	};
}

/**
 * Loads `KanjiVGData` for a character:
 * 1. Instant 0ms embedded/memory cache
 * 2. `${base}/data/kanjivg-bundle.json` (360+ real KanjiVG characters)
 * 3. `GET /api/v1/kanji/{char}/vg` (bypassed on static-only `*.github.io` hosts for 0 HTTP 404s)
 */
export async function fetchKanjiVGData(
	char: string,
	fetchFn?: typeof fetch
): Promise<KanjiVGData | null> {
	const target = Array.from(char.trim())[0];
	if (!target) return null;

	const cached = vgCache.get(target);
	if (cached && cached.strokes.length > 0) return cached;

	await preloadKanjiVgBundle(fetchFn);
	const afterBundle = vgCache.get(target);
	if (afterBundle && afterBundle.strokes.length > 0) return afterBundle;

	if (isStaticOnlyKanjiHost()) {
		return null;
	}

	try {
		const f = fetchFn ?? (typeof fetch === 'function' ? fetch : null);
		if (f) {
			const res = await f(`/api/v1/kanji/${encodeURIComponent(target)}/vg`, {
				headers: { Accept: 'application/json' }
			});
			if (res.ok) {
				const data = normalizeLoadedVg((await res.json()) as KanjiVGData);
				if (data.strokes.length > 0) {
					vgCache.set(target, data);
					return data;
				}
			}
		}
	} catch {
		// Fall through
	}

	return null;
}

/**
 * Loads full `KanjiPracticeProfile` (KanjiVG vectors + Sino-Vietnamese + Stage-3 Cloze compounds).
 * Preserves 100% metadata for all 360+ static Kanji with 0 API 404s on GitHub Pages
 * and never silently coerces unknown Kanji into `'勉'`.
 */
export async function loadKanjiPracticeProfile(
	char: string,
	fetchFn?: typeof fetch
): Promise<KanjiPracticeProfile> {
	const target = Array.from(char.trim())[0];
	if (!target) {
		return EMBEDDED_KANJI_PROFILES.get('勉')!;
	}

	const existing = profileCache.get(target);
	if (existing && existing.vg.strokes.length > 0 && !provisionalProfileChars.has(target)) {
		void preloadKanjiVgBundle(fetchFn);
		return existing;
	}

	// 1. Hydrate from both static bundles in parallel (singleton cached -> 0ms after first load)
	await Promise.all([preloadKanjiVgBundle(fetchFn), preloadCoreSeedProfiles(fetchFn)]);

	const afterStaticProfile = profileCache.get(target);
	if (
		afterStaticProfile &&
		afterStaticProfile.vg.strokes.length > 0 &&
		!provisionalProfileChars.has(target)
	) {
		return afterStaticProfile;
	}

	// 2. Try Go API `/api/v1/kanji/{char}` only when not on a static-only host and still missing full profile
	if (!isStaticOnlyKanjiHost()) {
		try {
			const f = fetchFn ?? (typeof fetch === 'function' ? fetch : null);
			if (f) {
				const res = await f(`/api/v1/kanji/${encodeURIComponent(target)}`, {
					headers: { Accept: 'application/json' }
				});
				if (res.ok) {
					const entry = (await res.json()) as KanjiEntry;
					const vg =
						(entry.kanjiVg ? normalizeLoadedVg(entry.kanjiVg) : null) ??
						(await fetchKanjiVGData(target, fetchFn)) ??
						createEmptyVgForChar(target, entry.strokeCount ?? 0);

					const profile = buildProfileFromSeedOrApiEntry(target, entry, vg);
					if (vg.strokes.length > 0) {
						vgCache.set(target, vg);
						profileCache.set(target, profile);
						provisionalProfileChars.delete(target);
					}
					return profile;
				}
			}
		} catch {
			// Offline fallback below
		}
	}

	// 3. Offline synthesis from whatever static metadata / VG vectors exist for target
	const vgOnly = vgCache.get(target) ?? (await fetchKanjiVGData(target, fetchFn));
	const seedEntry = coreSeedEntryCache.get(target);
	if (seedEntry && vgOnly && vgOnly.strokes.length > 0) {
		const profile = buildProfileFromSeedOrApiEntry(target, seedEntry, vgOnly);
		profileCache.set(target, profile);
		provisionalProfileChars.delete(target);
		return profile;
	}

	if (vgOnly && vgOnly.strokes.length > 0) {
		const synth = buildProvisionalProfileFromVg(target, vgOnly);
		profileCache.set(target, synth);
		return synth;
	}

	if (seedEntry) {
		return buildProfileFromSeedOrApiEntry(
			target,
			seedEntry,
			createEmptyVgForChar(target, seedEntry.strokeCount ?? 0)
		);
	}

	// 4. Unknown character outside offline corpus: keep true `target` char with empty strokes (never `'勉'`)
	return createFallbackKanjiProfile(target);
}

/**
 * Returns a sorted, filterable catalog of ALL Kanji currently available for Genkouyoushi
 * copybook practice (starts with 24 embedded Kanji at 0ms and automatically expands to
 * all 360+ characters once `kanjivg-bundle.json` and `core-seed.json` finish loading).
 */
export function getAvailableKanjiCatalog(
	options: KanjiCatalogFilterOptions = {}
): KanjiCatalogItem[] {
	const jlptNorm = (options.jlpt ?? '').trim().toUpperCase();
	const rawQuery = (options.query ?? '').trim();
	const queryFolded = foldKanjiQueryVi(rawQuery);
	const queryHira = rawQuery
		? /^[a-zA-Z\s'-]+$/.test(rawQuery) && wanakana.isRomaji(rawQuery)
			? wanakana.toHiragana(rawQuery)
			: wanakana.isJapanese(rawQuery)
				? wanakana.toHiragana(rawQuery)
				: ''
		: '';
	const onlyWithStrokes = options.onlyWithStrokes ?? false;

	const allChars = new Set<string>();
	for (const ch of profileCache.keys()) allChars.add(ch);
	for (const ch of coreSeedEntryCache.keys()) allChars.add(ch);
	for (const ch of vgCache.keys()) allChars.add(ch);

	const items: KanjiCatalogItem[] = [];
	for (const ch of allChars) {
		const profile = profileCache.get(ch);
		const seed = coreSeedEntryCache.get(ch);
		const vg = vgCache.get(ch) ?? profile?.vg;
		const bMeta = bundleMetaCache.get(ch);

		const strokeCount = vg?.strokes.length || seed?.strokeCount || profile?.vg.strokeCount || 0;
		const hasStrokes = (vg?.strokes.length ?? 0) > 0;
		if (onlyWithStrokes && !hasStrokes) continue;

		const jlptLevel = seed?.jlptLevel ?? profile?.jlptLevel ?? bMeta?.jlptLevel ?? 'N3';
		if (jlptNorm && String(jlptLevel).toUpperCase() !== jlptNorm) continue;

		const sinoVietnamese = seed?.sinoVietnamese || profile?.sinoVietnamese || bMeta?.sinoVietnamese || 'HÁN TỰ';
		const meaningVi = seed?.meaningVi || profile?.meaningVi || bMeta?.meaningVi || '';
		const onyomi = seed?.onyomi ?? profile?.onyomi ?? [];
		const kunyomi = seed?.kunyomi ?? profile?.kunyomi ?? [];

		if (rawQuery) {
			const matchesChar = rawQuery.includes(ch) || ch === rawQuery;
			const matchesSino = queryFolded.length > 0 && foldKanjiQueryVi(sinoVietnamese).includes(queryFolded);
			const matchesMeaning = queryFolded.length > 0 && foldKanjiQueryVi(meaningVi).includes(queryFolded);
			const matchesReading =
				queryHira.length > 0 &&
				[...onyomi, ...kunyomi].some((r) =>
					wanakana.toHiragana(r).replace(/[.-]/g, '').includes(queryHira)
				);
			if (!matchesChar && !matchesSino && !matchesMeaning && !matchesReading) continue;
		}

		items.push({
			char: ch,
			sinoVietnamese,
			meaningVi,
			onyomi,
			kunyomi,
			jlptLevel,
			strokeCount,
			radical: seed?.radical ?? profile?.radical,
			radicalNameVi: seed?.radicalNameVi ?? profile?.radicalNameVi,
			hasStrokes,
			freqRank: seed?.freqRank
		});
	}

	items.sort((a, b) => {
		const jlptDiff = jlptSortRank(String(a.jlptLevel)) - jlptSortRank(String(b.jlptLevel));
		if (jlptDiff !== 0) return jlptDiff;
		const freqA = a.freqRank && a.freqRank > 0 ? a.freqRank : 99999;
		const freqB = b.freqRank && b.freqRank > 0 ? b.freqRank : 99999;
		if (freqA !== freqB) return freqA - freqB;
		if (a.strokeCount !== b.strokeCount) return a.strokeCount - b.strokeCount;
		return a.char.localeCompare(b.char);
	});

	return items;
}

/**
 * Ensures both `kanjivg-bundle.json` and `core-seed.json` are hydrated, then returns
 * the full practiceable Kanji catalog (360+ characters).
 */
export async function loadAvailableKanjiCatalog(
	options: KanjiCatalogFilterOptions & { fetchFn?: typeof fetch } = {}
): Promise<KanjiCatalogItem[]> {
	await Promise.all([
		preloadKanjiVgBundle(options.fetchFn),
		preloadCoreSeedProfiles(options.fetchFn)
	]);
	return getAvailableKanjiCatalog(options);
}

/**
 * Extracts CJK Kanji characters from a URL query like `?kanji=勉,強` or `?kanji=勉強する`.
 */
export function parseKanjiQueryList(rawParam: string | null | undefined): string[] {
	if (!rawParam) return [];
	const seen = new Set<string>();
	const out: string[] = [];
	for (const ch of Array.from(rawParam)) {
		const cp = ch.codePointAt(0) ?? 0;
		const isKanji =
			(cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf) || cp === 0x3005;
		if (isKanji && !seen.has(ch)) {
			seen.add(ch);
			out.push(ch);
		}
	}
	return out;
}

/**
 * Returns all currently cached KanjiPracticeProfiles (used by Handwriting Worker & PDF Exporter).
 */
export function listAllCachedKanjiProfiles(): KanjiPracticeProfile[] {
	return Array.from(profileCache.values());
}

/**
 * Speaks Japanese text via centralized `$japanese/tts` (`voiceschanged` cache + V8 GC pinning),
 * respecting `duro:ui-prefs:v1` speed/voice preferences.
 */
export function speakJapaneseText(text: string, customRate?: number): void {
	const cleaned = text.replace(/\[|\]|\{|\}|\?/g, '').trim();
	if (!cleaned) return;

	let rate = customRate ?? 0.95;
	let voiceURI: string | null = null;
	if (typeof localStorage !== 'undefined') {
		try {
			const raw = localStorage.getItem('duro:ui-prefs:v1');
			if (raw) {
				const parsed = JSON.parse(raw) as { ttsRate?: number; ttsVoiceURI?: string | null };
				if (customRate === undefined && typeof parsed.ttsRate === 'number') {
					rate = parsed.ttsRate;
				}
				if (typeof parsed.ttsVoiceURI === 'string') {
					voiceURI = parsed.ttsVoiceURI;
				}
			}
		} catch {
			// Ignore storage error
		}
	}

	speakJapaneseTts(cleaned, {
		rate: Math.min(1.5, Math.max(0.6, rate)),
		voiceURI
	});
}

