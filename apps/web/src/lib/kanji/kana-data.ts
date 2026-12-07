import type { KanjiStrokeVector, KanjiVGData, Point2D } from '$types/contracts';
import { parseSvgPathDense, resampleEquidistant32 } from './spline-smoother';

export type KanaCategory = 'seion' | 'dakuon' | 'yoon';
export type KanaScript = 'hiragana' | 'katakana';

export interface KanaEntry {
	id: string;
	hiragana: string;
	katakana: string;
	romaji: string;
	category: KanaCategory;
	rowKey: string;
	rowLabelVi: string;
	colVowel: 'a' | 'i' | 'u' | 'e' | 'o' | 'ya' | 'yu' | 'yo' | 'n';
	exampleJp: string;
	exampleReading: string;
	exampleMeaningVi: string;
}

export interface KanaGridRow {
	rowKey: string;
	rowLabelJp: string;
	rowLabelRomaji: string;
	cells: Array<KanaEntry | null>;
}

function entry(
	hiragana: string,
	katakana: string,
	romaji: string,
	category: KanaCategory,
	rowKey: string,
	rowLabelVi: string,
	colVowel: KanaEntry['colVowel'],
	exampleJp: string,
	exampleReading: string,
	exampleMeaningVi: string
): KanaEntry {
	return {
		id: `${category}:${romaji}:${hiragana}`,
		hiragana,
		katakana,
		romaji,
		category,
		rowKey,
		rowLabelVi,
		colVowel,
		exampleJp,
		exampleReading,
		exampleMeaningVi
	};
}

export const SEION_ROWS: ReadonlyArray<KanaGridRow> = [
	{
		rowKey: 'a',
		rowLabelJp: 'あ行',
		rowLabelRomaji: 'A',
		cells: [
			entry('あ', 'ア', 'a', 'seion', 'a', 'Hàng A (Nguyên âm)', 'a', '朝', 'あさ', 'buổi sáng'),
			entry('い', 'イ', 'i', 'seion', 'a', 'Hàng A (Nguyên âm)', 'i', '家', 'いえ', 'ngôi nhà'),
			entry('う', 'ウ', 'u', 'seion', 'a', 'Hàng A (Nguyên âm)', 'u', '海', 'うみ', 'biển'),
			entry('え', 'エ', 'e', 'seion', 'a', 'Hàng A (Nguyên âm)', 'e', '駅', 'えき', 'nhà ga'),
			entry('お', 'オ', 'o', 'seion', 'a', 'Hàng A (Nguyên âm)', 'o', 'お茶', 'おちゃ', 'trà xanh')
		]
	},
	{
		rowKey: 'ka',
		rowLabelJp: 'か行',
		rowLabelRomaji: 'K',
		cells: [
			entry('か', 'カ', 'ka', 'seion', 'ka', 'Hàng KA', 'a', '傘', 'かさ', 'cái ô'),
			entry('き', 'キ', 'ki', 'seion', 'ka', 'Hàng KA', 'i', '聞く', 'きく', 'nghe, hỏi'),
			entry('く', 'ク', 'ku', 'seion', 'ka', 'Hàng KA', 'u', '車', 'くるま', 'xe ô tô'),
			entry('け', 'ケ', 'ke', 'seion', 'ka', 'Hàng KA', 'e', '今朝', 'けさ', 'sáng nay'),
			entry('こ', 'コ', 'ko', 'seion', 'ka', 'Hàng KA', 'o', '言葉', 'ことば', 'từ ngữ')
		]
	},
	{
		rowKey: 'sa',
		rowLabelJp: 'さ行',
		rowLabelRomaji: 'S',
		cells: [
			entry('さ', 'サ', 'sa', 'seion', 'sa', 'Hàng SA', 'a', '桜', 'さくら', 'hoa anh đào'),
			entry('し', 'シ', 'shi', 'seion', 'sa', 'Hàng SA', 'i', '仕事', 'しごと', 'công việc'),
			entry('す', 'ス', 'su', 'seion', 'sa', 'Hàng SA', 'u', '好き', 'すき', 'yêu thích'),
			entry('せ', 'セ', 'se', 'seion', 'sa', 'Hàng SA', 'e', '先生', 'せんせい', 'giáo viên'),
			entry('そ', 'ソ', 'so', 'seion', 'sa', 'Hàng SA', 'o', '空', 'そら', 'bầu trời')
		]
	},
	{
		rowKey: 'ta',
		rowLabelJp: 'た行',
		rowLabelRomaji: 'T',
		cells: [
			entry('た', 'タ', 'ta', 'seion', 'ta', 'Hàng TA', 'a', '食べる', 'たべる', 'ăn'),
			entry('ち', 'チ', 'chi', 'seion', 'ta', 'Hàng TA', 'i', '地図', 'ちず', 'bản đồ'),
			entry('つ', 'ツ', 'tsu', 'seion', 'ta', 'Hàng TA', 'u', '月', 'つき', 'mặt trăng'),
			entry('て', 'テ', 'te', 'seion', 'ta', 'Hàng TA', 'e', '手紙', 'てがみ', 'bức thư'),
			entry('と', 'ト', 'to', 'seion', 'ta', 'Hàng TA', 'o', '友達', 'ともだち', 'bạn bè')
		]
	},
	{
		rowKey: 'na',
		rowLabelJp: 'な行',
		rowLabelRomaji: 'N',
		cells: [
			entry('な', 'ナ', 'na', 'seion', 'na', 'Hàng NA', 'a', '夏', 'なつ', 'mùa hè'),
			entry('に', 'ニ', 'ni', 'seion', 'na', 'Hàng NA', 'i', '日本', 'にほん', 'Nhật Bản'),
			entry('ぬ', 'ヌ', 'nu', 'seion', 'na', 'Hàng NA', 'u', '犬', 'いぬ', 'con chó'),
			entry('ね', 'ネ', 'ne', 'seion', 'na', 'Hàng NA', 'e', '猫', 'ねこ', 'con mèo'),
			entry('の', 'ノ', 'no', 'seion', 'na', 'Hàng NA', 'o', '飲む', 'のむ', 'uống')
		]
	},
	{
		rowKey: 'ha',
		rowLabelJp: 'は行',
		rowLabelRomaji: 'H',
		cells: [
			entry('は', 'ハ', 'ha', 'seion', 'ha', 'Hàng HA', 'a', '花', 'はな', 'bông hoa'),
			entry('ひ', 'ヒ', 'hi', 'seion', 'ha', 'Hàng HA', 'i', '人', 'ひと', 'con người'),
			entry('ふ', 'フ', 'fu', 'seion', 'ha', 'Hàng HA', 'u', '冬', 'ふゆ', 'mùa đông'),
			entry('へ', 'ヘ', 'he', 'seion', 'ha', 'Hàng HA', 'e', '部屋', 'へや', 'căn phòng'),
			entry('ほ', 'ホ', 'ho', 'seion', 'ha', 'Hàng HA', 'o', '本', 'ほん', 'quyển sách')
		]
	},
	{
		rowKey: 'ma',
		rowLabelJp: 'ま行',
		rowLabelRomaji: 'M',
		cells: [
			entry('ま', 'マ', 'ma', 'seion', 'ma', 'Hàng MA', 'a', '待つ', 'まつ', 'chờ đợi'),
			entry('み', 'ミ', 'mi', 'seion', 'ma', 'Hàng MA', 'i', '水', 'みず', 'nước'),
			entry('む', 'ム', 'mu', 'seion', 'ma', 'Hàng MA', 'u', '虫', 'むし', 'côn trùng'),
			entry('め', 'メ', 'me', 'seion', 'ma', 'Hàng MA', 'e', '目', 'め', 'đôi mắt'),
			entry('も', 'モ', 'mo', 'seion', 'ma', 'Hàng MA', 'o', '森', 'もり', 'khu rừng')
		]
	},
	{
		rowKey: 'ya',
		rowLabelJp: 'や行',
		rowLabelRomaji: 'Y',
		cells: [
			entry('や', 'ヤ', 'ya', 'seion', 'ya', 'Hàng YA', 'a', '山', 'やま', 'ngọn núi'),
			null,
			entry('ゆ', 'ユ', 'yu', 'seion', 'ya', 'Hàng YA', 'u', '雪', 'ゆき', 'tuyết'),
			null,
			entry('よ', 'ヨ', 'yo', 'seion', 'ya', 'Hàng YA', 'o', '読む', 'よむ', 'đọc sách')
		]
	},
	{
		rowKey: 'ra',
		rowLabelJp: 'ら行',
		rowLabelRomaji: 'R',
		cells: [
			entry('ら', 'ラ', 'ra', 'seion', 'ra', 'Hàng RA', 'a', '来年', 'らいねん', 'năm sau'),
			entry('り', 'リ', 'ri', 'seion', 'ra', 'Hàng RA', 'i', '料理', 'りょうり', 'nấu ăn'),
			entry('る', 'ル', 'ru', 'seion', 'ra', 'Hàng RA', 'u', '昼', 'ひる', 'buổi trưa'),
			entry('れ', 'レ', 're', 'seion', 'ra', 'Hàng RA', 'e', '練習', 'れんしゅう', 'luyện tập'),
			entry('ろ', 'ロ', 'ro', 'seion', 'ra', 'Hàng RA', 'o', '六', 'ろく', 'số sáu')
		]
	},
	{
		rowKey: 'wa',
		rowLabelJp: 'わ行',
		rowLabelRomaji: 'W',
		cells: [
			entry('わ', 'ワ', 'wa', 'seion', 'wa', 'Hàng WA', 'a', '私', 'わたし', 'tôi'),
			null,
			null,
			null,
			entry('を', 'ヲ', 'wo', 'seion', 'wa', 'Hàng WA', 'o', '本を読む', 'ほんをよむ', 'trợ từ tân ngữ を')
		]
	},
	{
		rowKey: 'n',
		rowLabelJp: 'ん',
		rowLabelRomaji: 'N',
		cells: [
			entry('ん', 'ン', 'n', 'seion', 'n', 'Âm mũi N', 'n', '時間', 'じかん', 'thời gian'),
			null,
			null,
			null,
			null
		]
	}
];

export const DAKUON_ROWS: ReadonlyArray<KanaGridRow> = [
	{
		rowKey: 'ga',
		rowLabelJp: 'が行',
		rowLabelRomaji: 'G',
		cells: [
			entry('が', 'ガ', 'ga', 'dakuon', 'ga', 'Hàng GA (Âm đục)', 'a', '学校', 'がっこう', 'trường học'),
			entry('ぎ', 'ギ', 'gi', 'dakuon', 'ga', 'Hàng GA (Âm đục)', 'i', '銀行', 'ぎんこう', 'ngân hàng'),
			entry('ぐ', 'グ', 'gu', 'dakuon', 'ga', 'Hàng GA (Âm đục)', 'u', '道具', 'どうぐ', 'dụng cụ'),
			entry('げ', 'ゲ', 'ge', 'dakuon', 'ga', 'Hàng GA (Âm đục)', 'e', '元気', 'げんき', 'khỏe mạnh'),
			entry('ご', 'ゴ', 'go', 'dakuon', 'ga', 'Hàng GA (Âm đục)', 'o', '日本語', 'にほんご', 'tiếng Nhật')
		]
	},
	{
		rowKey: 'za',
		rowLabelJp: 'ざ行',
		rowLabelRomaji: 'Z',
		cells: [
			entry('ざ', 'ザ', 'za', 'dakuon', 'za', 'Hàng ZA (Âm đục)', 'a', '雑誌', 'ざっし', 'tạp chí'),
			entry('じ', 'ジ', 'ji', 'dakuon', 'za', 'Hàng ZA (Âm đục)', 'i', '辞書', 'じしょ', 'từ điển'),
			entry('ず', 'ズ', 'zu', 'dakuon', 'za', 'Hàng ZA (Âm đục)', 'u', '地図', 'ちず', 'bản đồ'),
			entry('ぜ', 'ゼ', 'ze', 'dakuon', 'za', 'Hàng ZA (Âm đục)', 'e', '全部', 'ぜんぶ', 'toàn bộ'),
			entry('ぞ', 'ゾ', 'zo', 'dakuon', 'za', 'Hàng ZA (Âm đục)', 'o', '家族', 'かぞく', 'gia đình')
		]
	},
	{
		rowKey: 'da',
		rowLabelJp: 'だ行',
		rowLabelRomaji: 'D',
		cells: [
			entry('だ', 'ダ', 'da', 'dakuon', 'da', 'Hàng DA (Âm đục)', 'a', '大学', 'だいがく', 'đại học'),
			entry('ぢ', 'ヂ', 'ji (di)', 'dakuon', 'da', 'Hàng DA (Âm đục)', 'i', '鼻血', 'はなぢ', 'chảy máu mũi'),
			entry('づ', 'ヅ', 'zu (du)', 'dakuon', 'da', 'Hàng DA (Âm đục)', 'u', '続く', 'つづく', 'tiếp tục'),
			entry('で', 'デ', 'de', 'dakuon', 'da', 'Hàng DA (Âm đục)', 'e', '電車', 'でんしゃ', 'tàu điện'),
			entry('ど', 'ド', 'do', 'dakuon', 'da', 'Hàng DA (Âm đục)', 'o', '土曜日', 'どようび', 'thứ Bảy')
		]
	},
	{
		rowKey: 'ba',
		rowLabelJp: 'ば行',
		rowLabelRomaji: 'B',
		cells: [
			entry('ば', 'バ', 'ba', 'dakuon', 'ba', 'Hàng BA (Âm đục)', 'a', '場所', 'ばしょ', 'địa điểm'),
			entry('び', 'ビ', 'bi', 'dakuon', 'ba', 'Hàng BA (Âm đục)', 'i', '病院', 'びょういん', 'bệnh viện'),
			entry('ぶ', 'ブ', 'bu', 'dakuon', 'ba', 'Hàng BA (Âm đục)', 'u', '文化', 'ぶんか', 'văn hóa'),
			entry('べ', 'ベ', 'be', 'dakuon', 'ba', 'Hàng BA (Âm đục)', 'e', '勉強', 'べんきょう', 'học tập'),
			entry('ぼ', 'ボ', 'bo', 'dakuon', 'ba', 'Hàng BA (Âm đục)', 'o', '帽子', 'ぼうし', 'chiếc mũ')
		]
	},
	{
		rowKey: 'pa',
		rowLabelJp: 'ぱ行',
		rowLabelRomaji: 'P',
		cells: [
			entry('ぱ', 'パ', 'pa', 'dakuon', 'pa', 'Hàng PA (Âm bán đục)', 'a', 'パン', 'ぱん', 'bánh mì'),
			entry('ぴ', 'ピ', 'pi', 'dakuon', 'pa', 'Hàng PA (Âm bán đục)', 'i', '鉛筆', 'えんぴつ', 'bút chì'),
			entry('ぷ', 'プ', 'pu', 'dakuon', 'pa', 'Hàng PA (Âm bán đục)', 'u', '天ぷら', 'てんぷら', 'món Tempura'),
			entry('ぺ', 'ペ', 'pe', 'dakuon', 'pa', 'Hàng PA (Âm bán đục)', 'e', 'ペン', 'ぺん', 'cây bút mực'),
			entry('ぽ', 'ポ', 'po', 'dakuon', 'pa', 'Hàng PA (Âm bán đục)', 'o', '散歩', 'さんぽ', 'đi dạo')
		]
	}
];

export const YOON_ROWS: ReadonlyArray<KanaGridRow> = [
	{
		rowKey: 'kya',
		rowLabelJp: 'きゃ',
		rowLabelRomaji: 'KY',
		cells: [
			entry('きゃ', 'キャ', 'kya', 'yoon', 'kya', 'Âm ghép KYA', 'ya', '客', 'きゃく', 'khách'),
			entry('きゅ', 'キュ', 'kyu', 'yoon', 'kya', 'Âm ghép KYA', 'yu', '休日', 'きゅうじつ', 'ngày nghỉ'),
			entry('きょ', 'キョ', 'kyo', 'yoon', 'kya', 'Âm ghép KYA', 'yo', '今日', 'きょう', 'hôm nay')
		]
	},
	{
		rowKey: 'sha',
		rowLabelJp: 'しゃ',
		rowLabelRomaji: 'SH',
		cells: [
			entry('しゃ', 'シャ', 'sha', 'yoon', 'sha', 'Âm ghép SHA', 'ya', '写真', 'しゃしん', 'bức ảnh'),
			entry('しゅ', 'シュ', 'shu', 'yoon', 'sha', 'Âm ghép SHA', 'yu', '趣味', 'しゅみ', 'sở thích'),
			entry('しょ', 'ショ', 'sho', 'yoon', 'sha', 'Âm ghép SHA', 'yo', '辞書', 'じしょ', 'từ điển')
		]
	},
	{
		rowKey: 'cha',
		rowLabelJp: 'ちゃ',
		rowLabelRomaji: 'CH',
		cells: [
			entry('ちゃ', 'チャ', 'cha', 'yoon', 'cha', 'Âm ghép CHA', 'ya', 'お茶', 'おちゃ', 'trà'),
			entry('ちゅ', 'チュ', 'chu', 'yoon', 'cha', 'Âm ghép CHA', 'yu', '注意', 'ちゅうい', 'chú ý'),
			entry('ちょ', 'チョ', 'cho', 'yoon', 'cha', 'Âm ghép CHA', 'yo', '手帳', 'てちょう', 'sổ tay')
		]
	},
	{
		rowKey: 'nya',
		rowLabelJp: 'にゃ',
		rowLabelRomaji: 'NY',
		cells: [
			entry('にゃ', 'ニャ', 'nya', 'yoon', 'nya', 'Âm ghép NYA', 'ya', 'こんにゃく', 'こんにゃく', 'thạch Konnyaku'),
			entry('にゅ', 'ニュ', 'nyu', 'yoon', 'nya', 'Âm ghép NYA', 'yu', '入学', 'にゅうがく', 'nhập học'),
			entry('にょ', 'ニョ', 'nyo', 'yoon', 'nya', 'Âm ghép NYA', 'yo', '女房', 'にょうぼう', 'người vợ')
		]
	},
	{
		rowKey: 'hya',
		rowLabelJp: 'ひゃ',
		rowLabelRomaji: 'HY',
		cells: [
			entry('ひゃ', 'ヒャ', 'hya', 'yoon', 'hya', 'Âm ghép HYA', 'ya', '百', 'ひゃく', 'một trăm'),
			entry('ひゅ', 'ヒュ', 'hyu', 'yoon', 'hya', 'Âm ghép HYA', 'yu', '比喩', 'ひゆ', 'ẩn dụ'),
			entry('ひょ', 'ヒョ', 'hyo', 'yoon', 'hya', 'Âm ghép HYA', 'yo', '表現', 'ひょうげん', 'biểu hiện')
		]
	},
	{
		rowKey: 'mya',
		rowLabelJp: 'みゃ',
		rowLabelRomaji: 'MY',
		cells: [
			entry('みゃ', 'ミャ', 'mya', 'yoon', 'mya', 'Âm ghép MYA', 'ya', '脈', 'みゃく', 'mạch đập'),
			entry('みゅ', 'ミュ', 'myu', 'yoon', 'mya', 'Âm ghép MYA', 'yu', 'ミュージック', 'みゅーじっく', 'âm nhạc'),
			entry('みょ', 'ミョ', 'myo', 'yoon', 'mya', 'Âm ghép MYA', 'yo', '名字', 'みょうじ', 'họ (tên)')
		]
	},
	{
		rowKey: 'rya',
		rowLabelJp: 'りゃ',
		rowLabelRomaji: 'RY',
		cells: [
			entry('りゃ', 'リャ', 'rya', 'yoon', 'rya', 'Âm ghép RYA', 'ya', '略語', 'りゃくご', 'từ viết tắt'),
			entry('りゅ', 'リュ', 'ryu', 'yoon', 'rya', 'Âm ghép RYA', 'yu', '留学', 'りゅうがく', 'du học'),
			entry('りょ', 'リョ', 'ryo', 'yoon', 'rya', 'Âm ghép RYA', 'yo', '旅行', 'りょこう', 'du lịch')
		]
	},
	{
		rowKey: 'gya',
		rowLabelJp: 'ぎゃ',
		rowLabelRomaji: 'GY',
		cells: [
			entry('ぎゃ', 'ギャ', 'gya', 'yoon', 'gya', 'Âm ghép GYA', 'ya', '逆', 'ぎゃく', 'ngược lại'),
			entry('ぎゅ', 'ギュ', 'gyu', 'yoon', 'gya', 'Âm ghép GYA', 'yu', '牛乳', 'ぎゅうにゅう', 'sữa bò'),
			entry('ぎょ', 'ギョ', 'gyo', 'yoon', 'gya', 'Âm ghép GYA', 'yo', '授業', 'じゅぎょう', 'giờ học')
		]
	},
	{
		rowKey: 'ja',
		rowLabelJp: 'じゃ',
		rowLabelRomaji: 'J',
		cells: [
			entry('じゃ', 'ジャ', 'ja', 'yoon', 'ja', 'Âm ghép JA', 'ya', '邪魔', 'じゃま', 'làm phiền'),
			entry('じゅ', 'ジュ', 'ju', 'yoon', 'ja', 'Âm ghép JA', 'yu', '準備', 'じゅんび', 'chuẩn bị'),
			entry('じょ', 'ジョ', 'jo', 'yoon', 'ja', 'Âm ghép JA', 'yo', '情報', 'じょうほう', 'thông tin')
		]
	},
	{
		rowKey: 'bya',
		rowLabelJp: 'びゃ',
		rowLabelRomaji: 'BY',
		cells: [
			entry('びゃ', 'ビャ', 'bya', 'yoon', 'bya', 'Âm ghép BYA', 'ya', '三百', 'さんびゃく', 'ba trăm'),
			entry('びゅ', 'ビュ', 'byu', 'yoon', 'bya', 'Âm ghép BYA', 'yu', 'レビュー', 'れびゅー', 'đánh giá'),
			entry('びょ', 'ビョ', 'byo', 'yoon', 'bya', 'Âm ghép BYA', 'yo', '病院', 'びょういん', 'bệnh viện')
		]
	},
	{
		rowKey: 'pya',
		rowLabelJp: 'ぴゃ',
		rowLabelRomaji: 'PY',
		cells: [
			entry('ぴゃ', 'ピャ', 'pya', 'yoon', 'pya', 'Âm ghép PYA', 'ya', '六百', 'ろっぴゃく', 'sáu trăm'),
			entry('ぴゅ', 'ピュ', 'pyu', 'yoon', 'pya', 'Âm ghép PYA', 'yu', 'コンピュータ', 'こんぴゅーた', 'máy tính'),
			entry('ぴょ', 'ピョ', 'pyo', 'yoon', 'pya', 'Âm ghép PYA', 'yo', '発表', 'はっぴょう', 'phát biểu')
		]
	}
];

export const ALL_KANA_ENTRIES: ReadonlyArray<KanaEntry> = [
	...SEION_ROWS.flatMap((r) => r.cells.filter((c): c is KanaEntry => c !== null)),
	...DAKUON_ROWS.flatMap((r) => r.cells.filter((c): c is KanaEntry => c !== null)),
	...YOON_ROWS.flatMap((r) => r.cells.filter((c): c is KanaEntry => c !== null))
];

/**
 * Base SVG stroke paths in [0, 109]x[0, 109] following authentic Japanese stroke order
 * for all 46 Seion Hiragana & 46 Seion Katakana characters.
 */
const BASE_KANA_PATHS: Record<string, string[]> = {
	// Hiragana Seion (46)
	あ: ['M 24 33 L 82 31', 'M 51 15 C 48 42 47 68 50 90', 'M 71 45 C 58 72 30 88 22 72 C 16 58 42 42 72 48 C 90 52 90 77 70 89'],
	い: ['M 28 26 C 25 50 28 74 37 83 L 44 72', 'M 73 30 C 81 45 84 62 82 77'],
	う: ['M 42 17 L 66 25', 'M 28 45 C 52 38 78 42 78 62 C 78 78 58 89 37 93'],
	え: ['M 44 16 L 64 24', 'M 25 43 L 76 39 L 27 83 C 42 70 57 70 62 82 C 66 89 76 89 88 87'],
	お: ['M 22 36 L 62 34', 'M 43 16 L 43 84 C 31 87 21 80 24 69 C 28 57 56 52 76 62 C 88 68 85 84 69 90', 'M 78 24 L 89 35'],
	か: ['M 20 44 L 62 39 C 62 62 56 80 47 87 L 38 78', 'M 43 17 C 38 46 28 72 18 88', 'M 75 34 C 84 46 89 59 91 72'],
	き: ['M 26 31 L 76 26', 'M 28 48 L 78 43', 'M 48 15 L 62 66 L 52 64', 'M 29 73 C 38 87 58 91 77 86'],
	く: ['M 68 18 L 30 53 L 72 90'],
	け: ['M 25 23 C 22 48 23 71 29 86 L 35 76', 'M 47 41 L 87 38', 'M 69 19 C 70 50 66 75 51 91'],
	こ: ['M 28 30 C 46 27 66 27 78 32 L 66 40', 'M 28 72 C 36 84 58 86 81 82'],
	さ: ['M 24 36 L 80 31', 'M 46 16 L 63 63 L 52 61', 'M 30 72 C 39 87 59 90 78 85'],
	し: ['M 36 18 L 35 68 C 35 86 58 90 83 74'],
	す: ['M 20 35 L 86 33', 'M 58 15 L 58 67 C 46 72 36 64 40 53 C 45 42 62 47 61 65 C 60 80 51 90 41 95'],
	せ: ['M 18 46 L 89 42', 'M 69 21 L 68 61 L 58 56', 'M 36 25 L 36 74 C 36 86 52 88 82 85'],
	そ: ['M 31 21 L 73 20 L 29 53 L 82 49 C 52 57 42 74 52 85 C 60 92 73 92 84 89'],
	た: ['M 20 34 L 58 31', 'M 41 16 C 35 45 26 71 17 89', 'M 56 51 C 67 49 79 50 87 53', 'M 56 76 C 64 86 76 88 89 85'],
	ち: ['M 24 32 L 77 29', 'M 48 15 L 36 57 C 56 48 80 53 80 71 C 80 86 60 92 40 91'],
	つ: ['M 20 43 C 48 34 84 39 84 62 C 84 79 64 89 42 91'],
	て: ['M 21 30 L 82 27 C 56 41 44 61 50 78 C 55 89 69 91 84 89'],
	と: ['M 39 19 L 48 50', 'M 81 36 C 46 48 27 65 32 79 C 37 90 61 91 85 86'],
	な: ['M 19 33 L 53 30', 'M 38 16 C 33 41 25 64 17 81', 'M 68 23 L 83 34', 'M 69 42 L 69 78 C 56 85 43 79 46 69 C 50 59 71 64 86 78'],
	に: ['M 24 23 C 21 48 23 72 29 86 L 35 76', 'M 50 35 C 63 33 76 33 85 36', 'M 50 73 C 58 84 72 86 87 83'],
	ぬ: ['M 26 30 C 31 53 38 72 47 84', 'M 63 20 C 56 54 37 82 22 76 C 14 71 29 45 62 45 C 83 45 87 68 74 80 C 64 88 56 80 63 72 C 70 65 82 72 91 83'],
	ね: ['M 29 17 L 29 90', 'M 17 39 L 41 34 L 18 68 C 43 44 74 41 78 62 C 81 78 68 86 59 79 C 53 73 65 65 88 82'],
	の: ['M 57 25 C 53 55 39 79 25 75 C 15 71 21 40 53 33 C 81 27 89 56 76 81 C 69 90 59 93 49 94'],
	は: ['M 24 23 C 21 48 23 72 29 87 L 35 77', 'M 47 37 L 87 35', 'M 70 17 L 70 78 C 57 85 45 79 48 69 C 52 59 73 64 89 79'],
	ひ: ['M 21 31 L 41 29 C 28 53 26 78 44 86 C 62 93 77 74 75 30 C 79 47 85 61 93 70'],
	ふ: ['M 45 16 L 63 26', 'M 42 42 C 56 53 62 69 52 81 C 46 88 38 85 35 78', 'M 21 58 C 17 68 16 77 19 85', 'M 78 55 C 85 64 89 73 91 82'],
	へ: ['M 16 64 L 41 40 L 92 78'],
	ほ: ['M 23 23 C 20 48 22 72 28 87 L 34 77', 'M 47 30 L 86 28', 'M 47 47 L 86 45', 'M 70 18 L 70 79 C 57 86 45 80 48 70 C 52 60 73 65 89 80'],
	ま: ['M 23 32 L 85 30', 'M 26 51 L 82 49', 'M 56 15 L 56 79 C 42 86 28 80 32 69 C 36 59 63 64 84 81'],
	み: ['M 28 24 L 62 22 L 32 76 C 21 82 16 73 22 63 C 32 49 65 54 88 73', 'M 75 43 C 73 63 66 80 54 92'],
	む: ['M 20 35 L 59 33', 'M 42 16 L 42 66 C 30 72 21 65 25 55 C 29 45 45 50 44 68 C 43 85 60 89 83 84 L 83 71', 'M 76 28 L 89 40'],
	め: ['M 28 28 C 33 52 41 72 51 84', 'M 66 19 C 58 55 37 84 22 77 C 14 72 30 43 65 44 C 86 45 88 72 68 90'],
	も: ['M 47 16 L 44 74 C 43 88 64 91 79 79 C 85 73 86 63 82 53', 'M 23 38 L 66 36', 'M 22 57 L 67 55'],
	や: ['M 18 47 L 78 33 C 88 31 90 45 77 54', 'M 53 18 L 58 34', 'M 33 25 L 55 91'],
	ゆ: ['M 23 26 L 26 78 C 38 45 68 35 82 51 C 92 63 85 81 69 86', 'M 63 16 C 65 48 62 75 51 94'],
	よ: ['M 56 38 L 84 36', 'M 54 16 L 54 79 C 40 86 26 80 30 69 C 34 59 62 64 84 81'],
	ら: ['M 39 17 L 63 26', 'M 33 39 L 30 64 C 50 51 80 55 80 73 C 80 87 60 93 39 92'],
	り: ['M 32 23 C 30 43 31 59 35 68 L 42 58', 'M 71 20 C 74 49 71 75 53 92'],
	る: ['M 29 22 L 72 20 L 29 58 C 56 46 84 52 84 71 C 84 87 62 93 46 86 C 39 82 46 72 61 75 C 70 77 76 82 79 87'],
	れ: ['M 29 17 L 29 90', 'M 17 39 L 41 34 L 19 69 C 45 43 72 37 73 59 L 72 82 C 72 88 80 89 91 84'],
	ろ: ['M 29 22 L 73 20 L 28 59 C 56 47 84 53 84 72 C 84 87 61 93 39 92'],
	わ: ['M 29 17 L 29 90', 'M 17 39 L 41 34 L 19 69 C 46 42 82 42 83 66 C 84 82 70 90 54 92'],
	を: ['M 23 28 L 76 26', 'M 48 14 L 31 55 C 47 46 62 49 63 66 L 63 78', 'M 83 48 C 46 58 28 73 34 85 C 40 93 64 93 87 89'],
	ん: ['M 57 18 L 23 84 C 36 62 53 58 58 75 C 62 88 76 89 90 73'],

	// Katakana Seion (46)
	ア: ['M 22 25 L 84 25 L 63 49', 'M 55 41 C 53 63 43 81 26 92'],
	イ: ['M 76 17 C 60 36 40 53 19 65', 'M 56 43 L 56 92'],
	ウ: ['M 54 13 L 54 29', 'M 24 31 L 24 53', 'M 25 32 L 84 32 C 81 62 65 82 38 93'],
	エ: ['M 26 29 L 83 29', 'M 54 30 L 54 81', 'M 17 82 L 92 82'],
	オ: ['M 18 37 L 89 37', 'M 63 15 L 63 89 L 52 81', 'M 61 38 C 48 58 32 73 16 83'],
	カ: ['M 21 39 L 83 39 L 76 86 L 64 78', 'M 53 16 C 50 48 39 74 21 91'],
	キ: ['M 24 35 L 81 28', 'M 20 58 L 87 51', 'M 49 15 L 61 93'],
	ク: ['M 46 17 C 39 33 29 47 18 57', 'M 43 29 L 80 29 C 73 59 55 81 29 93'],
	ケ: ['M 38 17 C 32 35 23 50 13 61', 'M 34 35 L 87 35', 'M 63 36 C 60 61 48 80 28 92'],
	コ: ['M 26 27 L 81 27 L 81 80', 'M 25 80 L 81 80'],
	サ: ['M 16 40 L 92 40', 'M 36 20 L 36 62', 'M 71 17 C 71 54 60 79 38 92'],
	シ: ['M 23 24 L 39 34', 'M 18 47 L 35 57', 'M 25 87 C 53 76 75 56 89 29'],
	ス: ['M 26 26 L 78 26 C 68 55 48 77 21 90', 'M 56 58 C 69 68 81 79 90 89'],
	セ: ['M 18 43 L 86 36 L 67 59', 'M 40 19 L 40 75 C 40 86 52 88 83 86'],
	ソ: ['M 26 25 L 40 44', 'M 83 22 C 74 55 55 79 29 92'],
	タ: ['M 46 16 C 39 33 29 47 18 57', 'M 44 28 L 81 28 C 74 59 55 81 28 93', 'M 38 49 L 58 63'],
	チ: ['M 74 17 C 59 24 41 29 24 32', 'M 16 52 L 92 52', 'M 55 30 C 56 59 46 80 27 93'],
	ツ: ['M 22 24 L 31 44', 'M 46 20 L 54 40', 'M 86 22 C 77 56 57 80 29 92'],
	テ: ['M 29 23 L 80 23', 'M 17 45 L 92 45', 'M 56 46 C 56 68 46 83 28 93'],
	ト: ['M 43 16 L 43 92', 'M 45 45 L 81 64'],
	ナ: ['M 18 39 L 90 39', 'M 55 16 C 55 53 44 77 25 92'],
	ニ: ['M 28 33 L 80 33', 'M 19 77 L 90 77'],
	ヌ: ['M 27 26 L 79 26 C 68 56 47 78 21 91', 'M 37 47 C 55 59 73 74 88 89'],
	ネ: ['M 51 13 L 57 25', 'M 24 31 L 80 31 C 64 50 43 66 19 77', 'M 54 53 L 54 93', 'M 63 56 L 86 73'],
	ノ: ['M 76 19 C 66 51 47 76 23 90'],
	ハ: ['M 39 31 C 33 52 24 70 14 83', 'M 68 31 C 78 50 87 68 94 83'],
	ヒ: ['M 32 48 L 81 36', 'M 31 20 L 31 76 C 31 86 46 88 84 85'],
	フ: ['M 23 28 L 84 28 C 77 58 58 80 30 91'],
	ヘ: ['M 16 63 L 41 39 L 92 78'],
	ホ: ['M 19 37 L 90 37', 'M 54 15 L 54 90 L 44 82', 'M 33 55 C 27 67 20 77 14 84', 'M 75 55 C 82 66 88 76 93 84'],
	マ: ['M 22 29 L 85 29 L 55 62', 'M 39 51 C 51 62 62 74 71 86'],
	ミ: ['M 29 25 C 48 29 66 34 80 40', 'M 26 49 C 46 53 64 58 78 64', 'M 22 75 C 46 79 68 85 86 92'],
	ム: ['M 53 19 L 23 78 L 82 74', 'M 71 58 L 90 86'],
	メ: ['M 77 19 C 64 52 44 76 20 90', 'M 34 39 C 53 51 70 65 83 80'],
	モ: ['M 26 28 L 80 28', 'M 19 53 L 88 53', 'M 47 29 L 47 77 C 47 86 59 88 84 86'],
	ヤ: ['M 18 45 L 84 33 L 68 55', 'M 39 18 L 60 92'],
	ユ: ['M 29 31 L 76 31 L 72 78', 'M 18 79 L 91 79'],
	ヨ: ['M 28 26 L 80 26 L 80 82', 'M 29 53 L 79 53', 'M 26 82 L 80 82'],
	ラ: ['M 31 24 L 77 24', 'M 21 46 L 85 46 C 76 69 57 84 31 92'],
	リ: ['M 34 23 L 34 61', 'M 71 19 C 72 54 63 78 41 92'],
	ル: ['M 37 25 C 37 55 29 76 16 89', 'M 61 20 L 61 81 C 67 76 79 66 91 53'],
	レ: ['M 33 21 L 33 85 C 52 78 73 65 89 48'],
	ロ: ['M 26 28 L 29 81', 'M 27 29 L 82 29 L 79 80', 'M 30 80 L 79 80'],
	ワ: ['M 24 27 L 24 51', 'M 25 28 L 84 28 C 80 60 63 81 36 92'],
	ヲ: ['M 26 26 L 82 26', 'M 28 48 L 76 48', 'M 82 27 C 74 58 55 80 28 92'],
	ン: ['M 24 29 L 43 42', 'M 24 85 C 54 74 76 54 89 27']
};

const DAKUON_BASE_MAP: Record<string, { base: string; mark: 'dakuten' | 'handakuten' }> = {
	が: { base: 'か', mark: 'dakuten' },
	ぎ: { base: 'き', mark: 'dakuten' },
	ぐ: { base: 'く', mark: 'dakuten' },
	げ: { base: 'け', mark: 'dakuten' },
	ご: { base: 'こ', mark: 'dakuten' },
	ざ: { base: 'さ', mark: 'dakuten' },
	じ: { base: 'し', mark: 'dakuten' },
	ず: { base: 'す', mark: 'dakuten' },
	ぜ: { base: 'せ', mark: 'dakuten' },
	ぞ: { base: 'そ', mark: 'dakuten' },
	だ: { base: 'た', mark: 'dakuten' },
	ぢ: { base: 'ち', mark: 'dakuten' },
	づ: { base: 'つ', mark: 'dakuten' },
	で: { base: 'て', mark: 'dakuten' },
	ど: { base: 'と', mark: 'dakuten' },
	ば: { base: 'は', mark: 'dakuten' },
	び: { base: 'ひ', mark: 'dakuten' },
	ぶ: { base: 'ふ', mark: 'dakuten' },
	べ: { base: 'へ', mark: 'dakuten' },
	ぼ: { base: 'ほ', mark: 'dakuten' },
	ぱ: { base: 'は', mark: 'handakuten' },
	ぴ: { base: 'ひ', mark: 'handakuten' },
	ぷ: { base: 'ふ', mark: 'handakuten' },
	ぺ: { base: 'へ', mark: 'handakuten' },
	ぽ: { base: 'ほ', mark: 'handakuten' },
	ガ: { base: 'カ', mark: 'dakuten' },
	ギ: { base: 'キ', mark: 'dakuten' },
	グ: { base: 'ク', mark: 'dakuten' },
	ゲ: { base: 'ケ', mark: 'dakuten' },
	ゴ: { base: 'コ', mark: 'dakuten' },
	ザ: { base: 'サ', mark: 'dakuten' },
	ジ: { base: 'シ', mark: 'dakuten' },
	ズ: { base: 'ス', mark: 'dakuten' },
	ゼ: { base: 'セ', mark: 'dakuten' },
	ゾ: { base: 'ソ', mark: 'dakuten' },
	ダ: { base: 'タ', mark: 'dakuten' },
	ヂ: { base: 'チ', mark: 'dakuten' },
	ヅ: { base: 'ツ', mark: 'dakuten' },
	デ: { base: 'テ', mark: 'dakuten' },
	ド: { base: 'ト', mark: 'dakuten' },
	バ: { base: 'ハ', mark: 'dakuten' },
	ビ: { base: 'ヒ', mark: 'dakuten' },
	ブ: { base: 'フ', mark: 'dakuten' },
	ベ: { base: 'ヘ', mark: 'dakuten' },
	ボ: { base: 'ホ', mark: 'dakuten' },
	パ: { base: 'ハ', mark: 'handakuten' },
	ピ: { base: 'ヒ', mark: 'handakuten' },
	プ: { base: 'フ', mark: 'handakuten' },
	ペ: { base: 'ヘ', mark: 'handakuten' },
	ポ: { base: 'ホ', mark: 'handakuten' }
};

const SMALL_YOON_BASE: Record<string, string> = {
	ゃ: 'や',
	ゅ: 'ゆ',
	ょ: 'よ',
	ャ: 'ヤ',
	ュ: 'ユ',
	ョ: 'ヨ'
};

const DAKUTEN_SVG_PATHS: ReadonlyArray<string> = ['M 81 14 L 87 26', 'M 91 11 L 97 23'];

/**
 * Authentic Japanese counter-clockwise Handakuon maru (゜) starting at ~11 o'clock (87, 13),
 * sweeping down-left -> bottom -> up-right -> top (88.5, 12.5) with a subtle gap so the
 * direction arrow remains visible beside the yellow start-number badge.
 */
const HANDAKUTEN_SVG_PATH =
	'M 87 13 C 82 15 82 23 87 26 C 93 28 97 22 95 16 C 94 13 91 12 88.5 12.5';

interface PreparedKanaStroke {
	svgPath: string;
	densePoints: Point2D[];
	isDiacritic?: boolean;
}

function pointsToPolylineSvgPath(points: ReadonlyArray<Point2D>): string {
	return points
		.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
		.join(' ');
}

function prepareRawStroke(rawSvgPath: string, isDiacritic = false): PreparedKanaStroke {
	return {
		svgPath: rawSvgPath,
		densePoints: parseSvgPathDense(rawSvgPath),
		isDiacritic
	};
}

function prepareTransformedStroke(
	rawSvgPath: string,
	scaleX: number,
	scaleY: number,
	dx: number,
	dy: number,
	isDiacritic = false
): PreparedKanaStroke {
	const dense = parseSvgPathDense(rawSvgPath).map((p) => ({
		x: p.x * scaleX + dx,
		y: p.y * scaleY + dy
	}));
	return {
		svgPath: pointsToPolylineSvgPath(dense),
		densePoints: dense,
		isDiacritic
	};
}

function prepareSingleKanaStrokes(ch: string): PreparedKanaStroke[] {
	const direct = BASE_KANA_PATHS[ch];
	if (direct) {
		return direct.map((d) => prepareRawStroke(d, false));
	}

	const daku = DAKUON_BASE_MAP[ch];
	if (daku) {
		const basePaths = BASE_KANA_PATHS[daku.base] ?? BASE_KANA_PATHS['あ']!;
		const shiftedBase = basePaths.map((d) => prepareTransformedStroke(d, 0.9, 0.94, 0, 4, false));
		if (daku.mark === 'dakuten') {
			return [...shiftedBase, ...DAKUTEN_SVG_PATHS.map((d) => prepareRawStroke(d, true))];
		}
		return [...shiftedBase, prepareRawStroke(HANDAKUTEN_SVG_PATH, true)];
	}

	const smallBase = SMALL_YOON_BASE[ch];
	if (smallBase) {
		const basePaths = BASE_KANA_PATHS[smallBase] ?? BASE_KANA_PATHS['や']!;
		return basePaths.map((d) => prepareTransformedStroke(d, 0.72, 0.72, 16, 22, false));
	}

	return BASE_KANA_PATHS['あ']!.map((d) => prepareRawStroke(d, false));
}

function detectKanaCornersAndHane(
	points32: ReadonlyArray<Point2D>,
	isDiacritic = false
): { cornerIndices?: number[]; hasHaneHook: boolean } {
	if (isDiacritic || points32.length < 32) {
		return { hasHaneHook: false };
	}

	const corners: number[] = [];
	let hasHaneHook = false;

	for (let k = 5; k <= 29; k++) {
		const prev = points32[k - 1]!;
		const curr = points32[k]!;
		const next = points32[k + 1]!;
		const v1x = curr.x - prev.x;
		const v1y = curr.y - prev.y;
		const v2x = next.x - curr.x;
		const v2y = next.y - curr.y;
		const mag = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
		if (mag < 1e-4) continue;
		const cos = Math.min(1, Math.max(-1, (v1x * v2x + v1y * v2y) / mag));
		const deg = (Math.acos(cos) * 180) / Math.PI;

		if (k <= 23 && deg >= 58) {
			if (corners.length === 0 || k - corners[corners.length - 1]! >= 6) {
				corners.push(k);
			}
		} else if (k >= 24 && deg >= 65) {
			hasHaneHook = true;
		}
	}

	return {
		cornerIndices: corners.length > 0 ? corners : undefined,
		hasHaneHook
	};
}

/**
 * Generates authentic `KanjiVGData` (32 equidistant points per stroke in [0, 109]x[0, 109])
 * for ANY Hiragana or Katakana character (including Dakuon, Handakuon, and two-glyph Yoon!).
 * Performs coordinate transformation on dense Bezier polylines BEFORE resampling once.
 */
export function getKanaPracticeVGData(kanaText: string): KanjiVGData {
	const glyphs = Array.from(kanaText.trim());
	let prepared: PreparedKanaStroke[] = [];

	if (glyphs.length <= 1) {
		prepared = prepareSingleKanaStrokes(glyphs[0] ?? 'あ');
	} else {
		// Two-character Yoon (e.g., きゃ, ぴゃ, ピャ):
		// Transform base dense curves directly ONCE and scale diacritics uniformly (1:1 aspect ratio)
		const leadChar = glyphs[0]!;
		const leadDaku = DAKUON_BASE_MAP[leadChar];
		const leftPrepared: PreparedKanaStroke[] = [];

		if (leadDaku) {
			const basePaths = BASE_KANA_PATHS[leadDaku.base] ?? BASE_KANA_PATHS['あ']!;
			for (const d of basePaths) {
				leftPrepared.push(prepareTransformedStroke(d, 0.54 * 0.9, 0.84 * 0.94, 2, 10 + 4 * 0.84, false));
			}
			// Isotropic uniform scale (0.72, 0.72) around center (89, 19) -> (50.5, 18.5) so ゜ stays round!
			const markScale = 0.72;
			const markDx = 50.5 - 89 * markScale;
			const markDy = 18.5 - 19 * markScale;
			if (leadDaku.mark === 'dakuten') {
				for (const d of DAKUTEN_SVG_PATHS) {
					leftPrepared.push(prepareTransformedStroke(d, markScale, markScale, markDx, markDy, true));
				}
			} else {
				leftPrepared.push(
					prepareTransformedStroke(HANDAKUTEN_SVG_PATH, markScale, markScale, markDx, markDy, true)
				);
			}
		} else {
			const basePaths = BASE_KANA_PATHS[leadChar] ?? BASE_KANA_PATHS['あ']!;
			for (const d of basePaths) {
				leftPrepared.push(prepareTransformedStroke(d, 0.54, 0.84, 2, 10, false));
			}
		}

		const rightBase = SMALL_YOON_BASE[glyphs[1]!] ?? glyphs[1]!;
		const rightRawPaths = BASE_KANA_PATHS[rightBase] ?? BASE_KANA_PATHS['や']!;
		const rightPrepared = rightRawPaths.map((d) =>
			prepareTransformedStroke(d, 0.44, 0.64, 56, 30, false)
		);

		prepared = [...leftPrepared, ...rightPrepared];
	}

	const strokes: KanjiStrokeVector[] = prepared.map((item, idx) => {
		const { points, arcLength } = resampleEquidistant32(item.densePoints, 32);
		const { cornerIndices, hasHaneHook } = detectKanaCornersAndHane(points, item.isDiacritic);
		return {
			index: idx,
			svgPath: item.svgPath,
			points32: points,
			arcLength,
			hasHaneHook,
			cornerIndices,
			partGroup: idx === 0 ? 'radical' : 'other'
		};
	});

	const cp = (glyphs[0]?.codePointAt(0) ?? 0x3042).toString(16).padStart(5, '0');
	return {
		char: kanaText,
		unicodeHex: cp,
		viewBoxSize: 109,
		strokeCount: strokes.length,
		strokes
	};
}

