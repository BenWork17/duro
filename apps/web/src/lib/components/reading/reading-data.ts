import { untrack } from 'svelte';
import { buildApiUrl, getApiOrigin, isStaticOnlyHost } from '$api/client';
import { parseRubyNotation } from '$japanese/ruby-parser';
import { authStore } from '$runes/auth-sync.svelte';
import type { JlptLevel, ReadingArticle, RubySegment } from '$types/contracts';

export interface ArticleVocabItem {
	id: string;
	headword: string;
	reading: string;
	sinoVi?: string;
	meaningVi: string;
	jlptLevel: JlptLevel | string;
}

export function nowIsoString(): string {
	return new Date().toISOString();
}

/**
 * Ủy quyền hoàn toàn phân tích `[漢字]{ふりがな}` sang bộ Finite-State Scanner chuẩn `parseRubyNotation(..., false)`.
 * Bảo toàn 100% ngoặc vuông tĩnh, xử lý đúng `[` lồng nhau, chuẩn hóa Katakana -> Hiragana, 0% XSS.
 */
export function parseArticleRubySegments(raw: string): RubySegment[] {
	return parseRubyNotation(raw, undefined, false);
}

/**
 * Chuyển ký pháp `[漢字]{ふりがな}` về câu tiếng Nhật thuần `漢字` để truyền vào Web Speech API `ja-JP`
 * (tránh TTS đọc lặp lại phần furigana trong ngoặc nhọn).
 */
export function stripRubyNotation(input: string): string {
	const segs = parseArticleRubySegments(input);
	return segs.map((s) => s.t).join('');
}

/**
 * Trích xuất chuỗi Hiragana thuần từ ký pháp `[漢字]{ふりがな}` phục vụ lưu thẻ FSRS.
 */
export function extractHiraganaReading(input: string): string {
	const segs = parseArticleRubySegments(input);
	return segs.map((s) => s.f ?? s.t).join('');
}

/**
 * Lớp màu Badge cấp độ JLPT đồng nhất hệ màu Trắng Kem (#FFFDF7) – Cát Ấm (#FAF6EA) – Vàng Mật Ong (#F5B800)
 * (0 mảng xanh dương/xanh bạc hà/tím lạc tông, tương phản chữ tối >= 6.5:1 chuẩn WCAG AA/AAA).
 */
export function getJlptBadgeStyle(level: string): string {
	switch (level.toUpperCase()) {
		case 'N5':
			return 'bg-bg-subtle text-text-primary border-border-strong';
		case 'N4':
			return 'bg-bg-yellow-tint text-text-on-yellow border-brand-yellow/60';
		case 'N3':
			return 'bg-bg-yellow-soft text-text-on-yellow border-brand-yellow';
		case 'N2':
			return 'bg-brand-yellow text-text-on-yellow border-brand-yellow-hover';
		case 'N1':
			return 'bg-text-primary text-bg-canvas border-text-primary';
		default:
			return 'bg-bg-yellow-soft text-text-on-yellow border-brand-yellow';
	}
}

/**
 * Chuẩn hóa đường dẫn ảnh minh họa bài báo tương thích 100% với cả localhost (`base = ''`)
 * lẫn GitHub Pages (`BASE_PATH=/duro` -> `base = '/duro'`).
 */
export function resolveNewsImageSrc(
	basePath: string,
	imageUrl?: string,
	slug?: string
): string {
	const raw = imageUrl && imageUrl.trim().length > 0 ? imageUrl.trim() : slug ? `/images/news/${slug}.webp` : '/images/news/duro-easy-sakura-spring-n5.webp';
	if (/^https?:\/\//i.test(raw)) return raw;
	const cleanPath = raw.startsWith('/') ? raw : `/${raw}`;
	return `${basePath}${cleanPath}`;
}

/**
 * Từ điển thu nhỏ gắn kèm các từ khóa trọng tâm trong kho bài báo Duro Easy/Hard News.
 */
export const ARTICLE_VOCAB_GLOSSARY: Record<string, ArticleVocabItem> = {
	公園: {
		id: 'vocab:こうえん',
		headword: '公園',
		reading: 'こうえん',
		sinoVi: 'CÔNG VIÊN',
		meaningVi: 'Công viên công cộng',
		jlptLevel: 'N5'
	},
	花見: {
		id: 'vocab:はなみ',
		headword: '花見',
		reading: 'はなみ',
		sinoVi: 'HOA KIẾN',
		meaningVi: 'Ngắm hoa anh đào mùa xuân',
		jlptLevel: 'N4'
	},
	季節: {
		id: 'vocab:きせつ',
		headword: '季節',
		reading: 'きせつ',
		sinoVi: 'QUÝ TIẾT',
		meaningVi: 'Mùa trong năm',
		jlptLevel: 'N4'
	},
	弁当: {
		id: 'vocab:べんとう',
		headword: '弁当',
		reading: 'べんとう',
		sinoVi: 'BIỆN ĐƯƠNG',
		meaningVi: 'Cơm hộp bento',
		jlptLevel: 'N5'
	},
	写真: {
		id: 'vocab:しゃしん',
		headword: '写真',
		reading: 'しゃしん',
		sinoVi: 'TẢ CHÂN',
		meaningVi: 'Bức ảnh, tấm hình',
		jlptLevel: 'N5'
	},
	家族: {
		id: 'vocab:かぞく',
		headword: '家族',
		reading: 'かぞく',
		sinoVi: 'GIA TỘC',
		meaningVi: 'Gia đình',
		jlptLevel: 'N5'
	},
	自転車: {
		id: 'vocab:じてんしゃ',
		headword: '自転車',
		reading: 'じてんしゃ',
		sinoVi: 'TỰ CHUYỂN XA',
		meaningVi: 'Xe đạp',
		jlptLevel: 'N5'
	},
	安全: {
		id: 'vocab:あんぜん',
		headword: '安全',
		reading: 'あんぜん',
		sinoVi: 'AN TOÀN',
		meaningVi: 'Sự an toàn',
		jlptLevel: 'N4'
	},
	確認: {
		id: 'vocab:かくにん',
		headword: '確認',
		reading: 'かくにん',
		sinoVi: 'XÁC NHẬN',
		meaningVi: 'Kiểm tra, xác nhận kỹ',
		jlptLevel: 'N3'
	},
	習慣: {
		id: 'vocab:しゅうかん',
		headword: '習慣',
		reading: 'しゅうかん',
		sinoVi: 'TẬP QUÁN',
		meaningVi: 'Thói quen, tập quán',
		jlptLevel: 'N4'
	},
	環境: {
		id: 'vocab:かんきょう',
		headword: '環境',
		reading: 'かんきょう',
		sinoVi: 'HOÀN CẢNH',
		meaningVi: 'Môi trường sống, hoàn cảnh',
		jlptLevel: 'N3'
	},
	便利: {
		id: 'vocab:べんり',
		headword: '便利',
		reading: 'べんり',
		sinoVi: 'TIỆN LỢI',
		meaningVi: 'Tiện lợi, thuận tiện',
		jlptLevel: 'N5'
	},
	企業: {
		id: 'vocab:きぎょう',
		headword: '企業',
		reading: 'きぎょう',
		sinoVi: 'XÍ NGHIỆP',
		meaningVi: 'Doanh nghiệp, công ty',
		jlptLevel: 'N3'
	},
	勤務: {
		id: 'vocab:きんむ',
		headword: '勤務',
		reading: 'きんむ',
		sinoVi: 'CẦN VỤ',
		meaningVi: 'Làm việc, công tác tại cơ quan',
		jlptLevel: 'N3'
	},
	効率: {
		id: 'vocab:こうりつ',
		headword: '効率',
		reading: 'こうりつ',
		sinoVi: 'HIỆU SUẤT',
		meaningVi: 'Hiệu suất, năng suất công việc',
		jlptLevel: 'N2'
	},
	相談: {
		id: 'vocab:そうだん',
		headword: '相談',
		reading: 'そうだん',
		sinoVi: 'TƯƠNG ĐÀM',
		meaningVi: 'Trao đổi, bàn bạc, tham khảo ý kiến',
		jlptLevel: 'N4'
	},
	翻訳: {
		id: 'vocab:ほんやく',
		headword: '翻訳',
		reading: 'ほんやく',
		sinoVi: 'PHIÊN DỊCH',
		meaningVi: 'Biên dịch, dịch thuật văn bản',
		jlptLevel: 'N3'
	},
	文脈: {
		id: 'vocab:ぶんみゃく',
		headword: '文脈',
		reading: 'ぶんみゃく',
		sinoVi: 'VĂN MẠCH',
		meaningVi: 'Ngữ cảnh, mạch văn',
		jlptLevel: 'N2'
	},
	敬語: {
		id: 'vocab:けいご',
		headword: '敬語',
		reading: 'けいご',
		sinoVi: 'KÍNH NGỮ',
		meaningVi: 'Kính ngữ tiếng Nhật',
		jlptLevel: 'N3'
	},
	信頼: {
		id: 'vocab:しんらい',
		headword: '信頼',
		reading: 'しんらい',
		sinoVi: 'TÍN LẠI',
		meaningVi: 'Sự tin cậy, tín nhiệm',
		jlptLevel: 'N3'
	},
	少子高齢化: {
		id: 'vocab:しょうしこうれいか',
		headword: '少子高齢化',
		reading: 'しょうしこうれいか',
		sinoVi: 'THIỂU TỬ CAO LÃNH HÓA',
		meaningVi: 'Tình trạng tỷ lệ sinh giảm và dân số già hóa',
		jlptLevel: 'N1'
	},
	介護: {
		id: 'vocab:かいご',
		headword: '介護',
		reading: 'かいご',
		sinoVi: 'GIỚI HỘ',
		meaningVi: 'Chăm sóc điều dưỡng người cao tuổi',
		jlptLevel: 'N2'
	},
	導入: {
		id: 'vocab:どうにゅう',
		headword: '導入',
		reading: 'どうにゅう',
		sinoVi: 'ĐẠO NHẬP',
		meaningVi: 'Đưa vào áp dụng, triển khai hệ thống mới',
		jlptLevel: 'N2'
	},
	不可欠: {
		id: 'vocab:ふかけつ',
		headword: '不可欠',
		reading: 'ふかけつ',
		sinoVi: 'BẤT KHẢ KHUYẾT',
		meaningVi: 'Thiết yếu, không thể thiếu được',
		jlptLevel: 'N1'
	},
	焼き芋: {
		id: 'vocab:やきいも',
		headword: '焼き芋',
		reading: 'やきいも',
		sinoVi: 'THIÊU VU',
		meaningVi: 'Khoai lang nướng mùa thu',
		jlptLevel: 'N5'
	},
	電気: {
		id: 'vocab:でんき',
		headword: '電気',
		reading: 'でんき',
		sinoVi: 'ĐIỆN KHÍ',
		meaningVi: 'Điện, ánh sáng điện',
		jlptLevel: 'N5'
	},
	荷物: {
		id: 'vocab:にもつ',
		headword: '荷物',
		reading: 'にもつ',
		sinoVi: 'HÀ VẬT',
		meaningVi: 'Hành lý, bưu kiện',
		jlptLevel: 'N5'
	},
	新幹線: {
		id: 'vocab:しんかんせん',
		headword: '新幹線',
		reading: 'しんかんせん',
		sinoVi: 'TÂN CÁN TUYẾN',
		meaningVi: 'Tàu cao tốc Shinkansen',
		jlptLevel: 'N5'
	},
	駅弁: {
		id: 'vocab:えきべん',
		headword: '駅弁',
		reading: 'えきべん',
		sinoVi: 'DỊCH BIỆN',
		meaningVi: 'Cơm hộp đặc sản bán tại nhà ga',
		jlptLevel: 'N4'
	},
	正確: {
		id: 'vocab:せいかく',
		headword: '正確',
		reading: 'せいかく',
		sinoVi: 'CHÍNH XÁC',
		meaningVi: 'Chính xác, chuẩn xác',
		jlptLevel: 'N3'
	},
	景色: {
		id: 'vocab:けしき',
		headword: '景色',
		reading: 'けしき',
		sinoVi: 'CẢNH SẮC',
		meaningVi: 'Phong cảnh, khung cảnh',
		jlptLevel: 'N4'
	},
	温泉: {
		id: 'vocab:おんせん',
		headword: '温泉',
		reading: 'おんせん',
		sinoVi: 'ÔN TUYỀN',
		meaningVi: 'Suối nước nóng Onsen',
		jlptLevel: 'N4'
	},
	文化: {
		id: 'vocab:ぶんか',
		headword: '文化',
		reading: 'ぶんか',
		sinoVi: 'VĂN HÓA',
		meaningVi: 'Văn hóa, truyền thống',
		jlptLevel: 'N4'
	},
	湯船: {
		id: 'vocab:ゆぶね',
		headword: '湯船',
		reading: 'ゆぶね',
		sinoVi: 'THANG THUYỀN',
		meaningVi: 'Bồn tắm ngâm nước nóng',
		jlptLevel: 'N3'
	},
	脱衣所: {
		id: 'vocab:だついじょ',
		headword: '脱衣所',
		reading: 'だついじょ',
		sinoVi: 'THOÁT Y SỞ',
		meaningVi: 'Phòng thay đồ (tại nhà tắm / suối nước nóng)',
		jlptLevel: 'N3'
	},
	決済: {
		id: 'vocab:けっさい',
		headword: '決済',
		reading: 'けっさい',
		sinoVi: 'QUYẾT TẾ',
		meaningVi: 'Thanh toán, quyết toán giao dịch',
		jlptLevel: 'N2'
	},
	普及: {
		id: 'vocab:ふきゅう',
		headword: '普及',
		reading: 'ふきゅう',
		sinoVi: 'PHỔ CẬP',
		meaningVi: 'Phổ cập, lan rộng trong xã hội',
		jlptLevel: 'N2'
	},
	商店街: {
		id: 'vocab:しょうてんがい',
		headword: '商店街',
		reading: 'しょうてんがい',
		sinoVi: 'THƯƠNG ĐIẾM NHAI',
		meaningVi: 'Khu phố thương mại truyền thống',
		jlptLevel: 'N3'
	},
	手数料: {
		id: 'vocab:てすうりょう',
		headword: '手数料',
		reading: 'てすうりょう',
		sinoVi: 'THỦ SỐ LIỆU',
		meaningVi: 'Phí giao dịch, lệ phí dịch vụ',
		jlptLevel: 'N3'
	},
	空き家: {
		id: 'vocab:あきや',
		headword: '空き家',
		reading: 'あきや',
		sinoVi: 'KHÔNG GIA',
		meaningVi: 'Nhà bỏ trống, nhà hoang (Akiya)',
		jlptLevel: 'N2'
	},
	古民家: {
		id: 'vocab:こみんか',
		headword: '古民家',
		reading: 'こみんか',
		sinoVi: 'CỔ DÂN GIA',
		meaningVi: 'Nhà dân cổ truyền thống bằng gỗ',
		jlptLevel: 'N2'
	},
	再生: {
		id: 'vocab:さいせい',
		headword: '再生',
		reading: 'さいせい',
		sinoVi: 'TÁI SINH',
		meaningVi: 'Tái sinh, cải tạo hồi sinh',
		jlptLevel: 'N2'
	},
	補助金: {
		id: 'vocab:ほじょきん',
		headword: '補助金',
		reading: 'ほじょきん',
		sinoVi: 'BỔ TRỢ KIM',
		meaningVi: 'Tiền trợ cấp, khoản hỗ trợ từ chính quyền',
		jlptLevel: 'N2'
	},
	地域活性化: {
		id: 'vocab:ちいきかっせいか',
		headword: '地域活性化',
		reading: 'ちいきかっせいか',
		sinoVi: 'ĐỊA VỰC HOẠT TÍNH HÓA',
		meaningVi: 'Hồi sinh, phát triển sức sống cho địa phương',
		jlptLevel: 'N2'
	},
	防災: {
		id: 'vocab:ぼうさい',
		headword: '防災',
		reading: 'ぼうさい',
		sinoVi: 'PHÒNG TAI',
		meaningVi: 'Phòng chống thiên tai',
		jlptLevel: 'N2'
	},
	避難: {
		id: 'vocab:ひなん',
		headword: '避難',
		reading: 'ひなん',
		sinoVi: 'TỊ NẠN',
		meaningVi: 'Sơ tán, lánh nạn khẩn cấp',
		jlptLevel: 'N2'
	},
	備蓄: {
		id: 'vocab:びちく',
		headword: '備蓄',
		reading: 'びちく',
		sinoVi: 'BỊ SÚC',
		meaningVi: 'Dự trữ lương thực, vật tư khẩn cấp',
		jlptLevel: 'N1'
	},
	警報: {
		id: 'vocab:けいほう',
		headword: '警報',
		reading: 'けいほう',
		sinoVi: 'CẢNH BÁO',
		meaningVi: 'Cảnh báo khẩn cấp (thời tiết, thiên tai)',
		jlptLevel: 'N2'
	},
	再生可能: {
		id: 'vocab:さいせいかのう',
		headword: '再生可能',
		reading: 'さいせいかのう',
		sinoVi: 'TÁI SINH KHẢ NĂNG',
		meaningVi: 'Có thể tái tạo (năng lượng sạch)',
		jlptLevel: 'N2'
	},
	蓄電池: {
		id: 'vocab:ちくでんち',
		headword: '蓄電池',
		reading: 'ちくでんち',
		sinoVi: 'SÚC ĐIỆN TRÌ',
		meaningVi: 'Pin sạc, hệ thống lưu trữ điện năng',
		jlptLevel: 'N1'
	},
	脱炭素: {
		id: 'vocab:だつたんそ',
		headword: '脱炭素',
		reading: 'だつたんそ',
		sinoVi: 'THOÁT THÁN TỐ',
		meaningVi: 'Khử carbon, giảm phát thải khí nhà kính',
		jlptLevel: 'N1'
	},
	合意形成: {
		id: 'vocab:ごういけいせい',
		headword: '合意形成',
		reading: 'ごういけいせい',
		sinoVi: 'HỢP Ý HÌNH THÀNH',
		meaningVi: 'Xây dựng đồng thuận giữa các bên liên quan',
		jlptLevel: 'N1'
	},
	分別: {
		id: 'vocab:ぶんべつ',
		headword: '分別',
		reading: 'ぶんべつ',
		sinoVi: 'PHÂN BIỆT',
		meaningVi: 'Phân loại (rác thải sinh hoạt)',
		jlptLevel: 'N3'
	},
	図書館: {
		id: 'vocab:としょかん',
		headword: '図書館',
		reading: 'としょかん',
		sinoVi: 'ĐỒ THƯ QUÁN',
		meaningVi: 'Thư viện',
		jlptLevel: 'N5'
	},
	報告: {
		id: 'vocab:ほうこく',
		headword: '報告',
		reading: 'ほうこく',
		sinoVi: 'BÁO CÁO',
		meaningVi: 'Báo cáo công việc',
		jlptLevel: 'N3'
	},
	連絡: {
		id: 'vocab:れんらく',
		headword: '連絡',
		reading: 'れんらく',
		sinoVi: 'LIÊN LẠC',
		meaningVi: 'Liên lạc, thông tin kịp thời',
		jlptLevel: 'N4'
	}
};

/**
 * Bộ bài báo biên soạn gốc 100% "Duro Easy News" (N5–N4) & "Duro Hard News" (N3–N1)
 * sạch bản quyền tuyệt đối, kèm ảnh minh họa báo chí 16:9 phục vụ SSR tức thì và chế độ Offline Local-First.
 */
export const FALLBACK_READING_ARTICLES: ReadingArticle[] = [
	{
		id: 'duro-news-01',
		slug: 'duro-easy-sakura-spring-n5',
		difficultyTier: 'easy',
		jlptLevel: 'N5',
		categoryVi: 'Đời sống Tokyo',
		titleRuby: '[東京]{とうきょう}の[公園]{こうえん}でお[花見]{はなみ}の[季節]{きせつ}が[始]{はじ}まりました',
		titleVi: 'Mùa ngắm hoa anh đào đã bắt đầu tại các công viên ở Tokyo',
		summaryVi:
			'Bài đọc Duro Easy News cấp độ N5 về không khí mùa xuân ấm áp, thưởng thức cơm hộp bento và chụp ảnh dưới tán hoa anh đào.',
		imageUrl: '/images/news/duro-easy-sakura-spring-n5.webp',
		imageAltVi: 'Các gia đình và sinh viên thưởng thức cơm hộp bento dưới tán hoa anh đào nở rộ tại công viên gần ga tàu ở Tokyo',
		imageCaptionJp:
			'写真：[駅]{えき}[近]{ちか}くの[公園]{こうえん}で[満開]{まんかい}の[桜]{さくら}の[下]{した}、お[弁当]{べんとう}を[囲]{かこ}んでお[花見]{はなみ}を[楽]{たの}しむ[家族]{かぞく}や[学生]{がくせい}たち',
		imageCaptionVi:
			'Ảnh: Các gia đình và sinh viên quây quần thưởng thức cơm hộp bento dưới tán hoa anh đào nở rộ tại công viên gần nhà ga ở Tokyo.',
		estimatedMinutes: 3,
		publishedAt: '2026-03-28',
		keyVocabIds: ['公園', '花見', '季節', '弁当', '写真', '家族'],
		sentences: [
			{
				index: 0,
				jpRuby: '[今週]{こんしゅう}から[東京]{とうきょう}は[暖]{あたた}かい[春]{はる}の[天気]{てんき}になりました。',
				viText: 'Từ tuần này, thời tiết ở Tokyo đã chuyển sang mùa xuân ấm áp.'
			},
			{
				index: 1,
				jpRuby: '[駅]{えき}の[近]{ちか}くにある[大]{おお}きい[公園]{こうえん}では、[白]{しろ}やピンクの[桜]{さくら}がきれいに[咲]{さ}いています。',
				viText: 'Tại công viên lớn gần nhà ga, hoa anh đào màu trắng và hồng đang nở rất đẹp.'
			},
			{
				index: 2,
				jpRuby: '[週末]{しゅうまつ}には、たくさんの[家族]{かぞく}や[学生]{がくせい}がお[花見]{はなみ}に[来]{き}ました。',
				viText: 'Vào dịp cuối tuần, rất nhiều gia đình và học sinh đã đến để ngắm hoa.'
			},
			{
				index: 3,
				jpRuby: 'みんなは[木]{き}の[下]{した}でおいしいお[弁当]{べんとう}を[食]{た}べたり、[写真]{しゃしん}を[撮]{と}ったりして[楽]{たの}しみました。',
				viText: 'Mọi người vừa ăn cơm hộp ngon lành dưới gốc cây, vừa chụp ảnh và tận hưởng niềm vui.'
			},
			{
				index: 4,
				jpRuby: '[公園]{こうえん}の[人]{ひと}は「ゴミは[自分]{じぶん}の[家]{いえ}へ[持]{も}って[帰]{かえ}ってください」と[話]{はな}しています。',
				viText: 'Nhân viên quản lý công viên nhắn nhủ: "Xin hãy mang rác của mình về nhà nhé."'
			}
		]
	},
	{
		id: 'duro-news-02',
		slug: 'duro-easy-bicycle-rules-n4',
		difficultyTier: 'easy',
		jlptLevel: 'N4',
		categoryVi: 'An toàn giao thông',
		titleRuby: '[自転車]{じてんしゃ}に[乗]{の}るときの[安全]{あんぜん}ルールを[確認]{かくにん}しましょう',
		titleVi: 'Cùng kiểm tra lại các quy tắc an toàn khi đi xe đạp tại Nhật Bản',
		summaryVi:
			'Bài đọc Duro Easy News cấp độ N4 tổng hợp những lưu ý giao thông quan trọng hằng ngày dành cho du học sinh và người đi làm bằng xe đạp.',
		imageUrl: '/images/news/duro-easy-bicycle-rules-n4.webp',
		imageAltVi: 'Học sinh và người đi làm bật đèn xe đạp và quan sát hai bên trái phải khi qua ngã tư lúc chiều tối tại Nhật Bản',
		imageCaptionJp:
			'写真：[夕暮]{ゆうぐ}れの[交差点]{こうさてん}でライトを[点灯]{てんとう}し、[左右]{さゆう}の[安全]{あんぜん}をしっかり[確認]{かくにん}する[自転車]{じてんしゃ}の[利用者]{りようしゃ}',
		imageCaptionVi:
			'Ảnh: Người đi xe đạp bật đèn chiếu sáng và quan sát kỹ hai bên trái phải trước vạch qua đường lúc chập tối.',
		estimatedMinutes: 4,
		publishedAt: '2026-04-02',
		keyVocabIds: ['自転車', '安全', '確認'],
		sentences: [
			{
				index: 0,
				jpRuby: '[日本]{にほん}では、[毎日]{まいにち}の[通学]{つうがく}や[買]{か}い[物]{もの}に[自転車]{じてんしゃ}を[使]{つか}う[人]{ひと}がとても[多]{おお}いです。',
				viText: 'Ở Nhật Bản, có rất nhiều người sử dụng xe đạp để đi học và đi mua sắm mỗi ngày.'
			},
			{
				index: 1,
				jpRuby: 'しかし、[携帯]{けいたい}[電話]{でんわ}を[見]{み}ながら[自転車]{じてんしゃ}を[運転]{うんてん}すると、[大]{おお}きな[事故]{じこ}になりやすいです。',
				viText: 'Tuy nhiên, nếu vừa nhìn điện thoại di động vừa lái xe đạp thì rất dễ gây ra tai nạn nghiêm trọng.'
			},
			{
				index: 2,
				jpRuby: '[雨]{あめ}の[日]{ひ}に[傘]{かさ}をさして[片手]{かたて}で[走]{はし}ることも[法律]{ほうりつ}で[禁止]{きんし}されています。',
				viText: 'Việc che ô và chạy xe bằng một tay vào ngày mưa cũng bị pháp luật nghiêm cấm.'
			},
			{
				index: 3,
				jpRuby: '[夜]{よる}に[帰]{かえ}るときは、[必]{かなら}ずライトをつけて、[交差点]{こうさてん}で[左右]{さゆう}をよく[確認]{かくにん}しなければなりません。',
				viText: 'Khi trở về vào buổi tối, nhất định phải bật đèn xe và kiểm tra kỹ hai bên trái phải tại ngã tư.'
			},
			{
				index: 4,
				jpRuby: '[一人]{ひとり}ひとりが[安全]{あんぜん}ルールを[守]{まも}れば、[町]{まち}のみんなが[安心]{あんしん}して[歩]{ある}くことができます。',
				viText: 'Nếu mỗi người đều tuân thủ quy tắc an toàn thì tất cả mọi người trong phố đều có thể yên tâm đi bộ.'
			}
		]
	},
	{
		id: 'duro-news-03',
		slug: 'duro-easy-eco-bag-habit-n4',
		difficultyTier: 'easy',
		jlptLevel: 'N4',
		categoryVi: 'Môi trường',
		titleRuby: '[買]{か}い[物]{もの}にマイバッグを[持]{も}っていく[習慣]{しゅうかん}が[広]{ひろ}がっています',
		titleVi: 'Thói quen mang theo túi cá nhân khi đi mua sắm ngày càng lan rộng',
		summaryVi:
			'Bài đọc Duro Easy News N4 giúp luyện mẫu câu mục đích 〜ために và từ vựng đời sống siêu thị, bảo vệ môi trường.',
		imageUrl: '/images/news/duro-easy-eco-bag-habit-n4.webp',
		imageAltVi: 'Khách hàng tại quầy thu ngân siêu thị Nhật Bản xếp rau củ tươi vào túi vải sinh thái cá nhân thay cho túi nhựa',
		imageCaptionJp:
			'写真：スーパーのレジでレジ[袋]{ぶくろ}を[断]{ことわ}り、[持参]{じさん}したマイバッグに[食材]{しょくざい}を[入]{い}れる[買]{か}い[物客]{ものきゃく}',
		imageCaptionVi:
			'Ảnh: Khách mua hàng từ chối túi ni-lông tại quầy thu ngân siêu thị và xếp thực phẩm vào túi sinh thái mang theo.',
		estimatedMinutes: 4,
		publishedAt: '2026-04-05',
		keyVocabIds: ['習慣', '環境', '便利'],
		sentences: [
			{
				index: 0,
				jpRuby: 'プラスチックのゴミを[減]{へ}らすために、スーパーやコンビニでマイバッグを[使]{つか}う[人]{ひと}が[増]{ふ}えています。',
				viText: 'Để giảm lượng rác thải nhựa, số người sử dụng túi cá nhân tại siêu thị và cửa hàng tiện lợi đang tăng lên.'
			},
			{
				index: 1,
				jpRuby: '[小]{ちい}さくたたんでカバンに[入]{い}れられるエコバッグは、[軽]{かる}くてとても[便利]{べんり}です。',
				viText: 'Những chiếc túi sinh thái có thể gấp nhỏ bỏ vào cặp vừa nhẹ vừa vô cùng tiện lợi.'
			},
			{
				index: 2,
				jpRuby: 'レジで「[袋]{ふくろ}はいりません」と[日本語]{にほんご}で[言]{い}えるようになると、[買]{か}い[物]{もの}がもっとスムーズになります。',
				viText: 'Khi bạn có thể nói bằng tiếng Nhật tại quầy thu ngân rằng "Tôi không cần túi", việc mua sắm sẽ trở nên trôi chảy hơn.'
			},
			{
				index: 3,
				jpRuby: '[毎日]{まいにち}の[小]{ちい}さな[習慣]{しゅうかん}が、[美]{うつく}しい[自然]{しぜん}や[環境]{かんきょう}を[守]{まも}ることにつながります。',
				viText: 'Những thói quen nhỏ hằng ngày sẽ góp phần bảo vệ thiên nhiên tươi đẹp và môi trường sống.'
			}
		]
	},
	{
		id: 'duro-news-04',
		slug: 'duro-hard-hybrid-work-engineers-n3',
		difficultyTier: 'hard',
		jlptLevel: 'N3',
		categoryVi: 'Công nghệ & IT',
		titleRuby: '[日本]{にほん}のＩＴ[企業]{きぎょう}におけるハイブリッド[勤務]{きんむ}と[働]{はたら}き[方]{かた}の[変化]{へんか}',
		titleVi: 'Chế độ làm việc kết hợp (Hybrid Work) và sự thay đổi cách làm việc tại các doanh nghiệp IT Nhật Bản',
		summaryVi:
			'Bài báo Duro Hard News cấp độ N3 phân tích cách các kỹ sư phần mềm kết hợp làm việc tại nhà và lên văn phòng để nâng cao hiệu suất.',
		imageUrl: '/images/news/duro-hard-hybrid-work-engineers-n3.webp',
		imageAltVi: 'Nhóm kỹ sư phần mềm Nhật Bản thảo luận thiết kế hệ thống trực tiếp bên bảng trắng tại văn phòng Tokyo trong ngày làm việc kết hợp',
		imageCaptionJp:
			'写真：[チーム出社日]{ちーむしゅっしゃび}にホワイトボードを[囲]{かこ}み、[対面]{たいめん}でシステム[設計]{せっけい}を[議論]{ぎろん}するＩＴエンジニアたち',
		imageCaptionVi:
			'Ảnh: Các kỹ sư CNTT quây quần thảo luận kiến trúc hệ thống bên bảng trắng vào ngày toàn nhóm lên văn phòng.',
		estimatedMinutes: 6,
		publishedAt: '2026-04-08',
		keyVocabIds: ['企業', '勤務', '効率', '相談'],
		sentences: [
			{
				index: 0,
				jpRuby: '[近年]{きんねん}、[日本]{にほん}の[多]{おお}くのＩＴ[企業]{きぎょう}では、[在宅]{ざいたく}[勤務]{きんむ}と[出社]{しゅっしゃ}を[組]{く}み[合]{あ}わせるハイブリッド[型]{がた}の[働]{はたら}き[方]{かた}が[定着]{ていちゃく}しつつある。',
				viText: 'Những năm gần đây, tại nhiều doanh nghiệp CNTT Nhật Bản, hình thức làm việc kết hợp giữa làm tại nhà và lên công ty đang dần trở nên phổ biến bền vững.'
			},
			{
				index: 1,
				jpRuby: '[満員]{まんいん}[電車]{でんしゃ}での[通勤]{つうきん}[時間]{じかん}を[節約]{せつやく}できるため、[集中]{しゅうちゅう}が[必要]{ひつよう}なプログラミング[作業]{さぎょう}の[効率]{こうりつ}が[上]{あ}がったという[声]{こえ}が[多]{おお}い。',
				viText: 'Nhờ tiết kiệm được thời gian đi lại trên những chuyến tàu đông đúc, nhiều ý kiến cho biết hiệu suất của các công việc lập trình cần sự tập trung đã tăng lên.'
			},
			{
				index: 2,
				jpRuby: '[一方]{いっぽう}で、[新入]{しんにゅう}[社員]{しゃいん}からは「オンラインだけでは[先輩]{せんぱい}に[気軽]{きがる}に[相談]{そうだん}しにくい」という[課題]{かだい}も[指摘]{してき}されている。',
				viText: 'Mặt khác, từ phía nhân viên mới cũng chỉ ra vấn đề rằng "nếu chỉ làm trực tuyến thì khó có thể thoải mái trao đổi, hỏi ý kiến các đàn anh đi trước".'
			},
			{
				index: 3,
				jpRuby: 'そのため、[週]{しゅう}に[二日]{ふつか}をチーム全員の[出社]{しゅっしゃ}[日]{び}と[定]{さだ}め、[対面]{たいめん}で[設計]{せっけい}を[議論]{ぎろん}する[工夫]{くふう}を[行]{おこな}う[職場]{しょくば}が[増]{ふ}えている。',
				viText: 'Chính vì vậy, ngày càng nhiều nơi làm việc áp dụng sáng kiến quy định hai ngày mỗi tuần làm ngày toàn nhóm lên văn phòng để trực tiếp thảo luận thiết kế.'
			}
		]
	},
	{
		id: 'duro-news-05',
		slug: 'duro-hard-ai-translation-language-value-n2',
		difficultyTier: 'hard',
		jlptLevel: 'N2',
		categoryVi: 'Giáo dục',
		titleRuby: 'ＡＩ[翻訳]{ほんやく}[時代]{じだい}における[外国語]{がいこくご}[学習]{がくしゅう}の[本質的]{ほんしつてき}な[価値]{かち}',
		titleVi: 'Giá trị cốt lõi của việc học ngoại ngữ trong kỷ nguyên dịch thuật AI',
		summaryVi:
			'Bài bình luận chuyên sâu Duro Hard News cấp độ N2 về tầm quan trọng của việc thấu hiểu ngữ cảnh văn hóa, kính ngữ và xây dựng lòng tin trực tiếp.',
		imageUrl: '/images/news/duro-hard-ai-translation-language-value-n2.webp',
		imageAltVi: 'Hai đối tác trò chuyện trực tiếp chân thành bằng tiếng Nhật bên bàn trà gỗ với máy tính bảng hỗ trợ dịch AI đặt gọn bên cạnh',
		imageCaptionJp:
			'写真：ＡＩ[翻訳]{ほんやく}[技術]{ぎじゅつ}を[相棒]{あいぼう}としつつ、[敬語]{けいご}と[自分]{じぶん}の[言葉]{ことば}で[信頼]{しんらい}[関係]{かんけい}を[築]{きず}く[対話]{たいわ}の[現場]{げんば}',
		imageCaptionVi:
			'Ảnh: Đối thoại trực tiếp bằng lời nói chân thành và kính ngữ chuẩn mực vẫn là nền tảng cốt lõi xây dựng lòng tin trong kỷ nguyên AI.',
		estimatedMinutes: 7,
		publishedAt: '2026-04-10',
		keyVocabIds: ['翻訳', '文脈', '敬語', '信頼'],
		sentences: [
			{
				index: 0,
				jpRuby: '[自動]{じどう}[翻訳]{ほんやく}[技術]{ぎじゅつ}の[飛躍的]{ひやくてき}な[進歩]{しんぽ}により、[旅行]{りょこう}や[日常]{にちじょう}の[定型]{ていけい}[業務]{ぎょうむ}における[言葉]{ことば}の[壁]{かべ}は[急速]{きゅうそく}に[低]{ひく}くなっている。',
				viText: 'Nhờ bước tiến vượt bậc của công nghệ dịch tự động, rào cản ngôn ngữ trong du lịch và các nghiệp vụ khuôn mẫu hằng ngày đang giảm xuống nhanh chóng.'
			},
			{
				index: 1,
				jpRuby: 'しかしながら、[日本語]{にほんご}のように[主語]{しゅご}が[省略]{しょうりゃく}されやすく、[相手]{あいて}との[関係性]{かんけいせい}によって[敬語]{けいご}が[変化]{へんか}する[言語]{げんご}では、[文脈]{ぶんみゃく}の[正確]{せいかく}な[把握]{はあく}が[欠]{か}かせない。',
				viText: 'Tuy nhiên, đối với một ngôn ngữ dễ lược bỏ chủ ngữ và kính ngữ biến đổi tùy theo mối quan hệ với người đối diện như tiếng Nhật, việc nắm bắt chính xác ngữ cảnh là điều không thể thiếu.'
			},
			{
				index: 2,
				jpRuby: 'ビジネスの[現場]{げんば}において、[自分]{じぶん}の[言葉]{ことば}で[誠実]{せいじつ}に[意図]{いと}を[伝]{つた}えようとする[姿勢]{しせい}こそが、[深]{ふか}い[信頼]{しんらい}[関係]{かんけい}を[築]{きず}く[土台]{どだい}となる。',
				viText: 'Tại hiện trường kinh doanh, chính thái độ chân thành nỗ lực truyền đạt ý định bằng lời nói của bản thân mới là nền tảng xây dựng mối quan hệ tin cậy sâu sắc.'
			},
			{
				index: 3,
				jpRuby: 'したがって、ＡＩは[語学]{ごがく}[学習]{がくしゅう}を[不要]{ふよう}にするものではなく、[学習者]{がくしゅうしゃ}がより[高度]{こうど}な[表現力]{ひょうげんりょく}を[磨]{みが}くための[頼]{たよ}もしい[相棒]{あいぼう}と[言]{い}えるだろう。',
				viText: 'Do đó, có thể nói AI không phải là thứ khiến việc học ngoại ngữ trở nên thừa thãi, mà là người bạn đồng hành đáng tin cậy giúp người học mài giũa năng lực biểu đạt ở tầm cao hơn.'
			}
		]
	},
	{
		id: 'duro-news-06',
		slug: 'duro-hard-care-robotics-society-n1',
		difficultyTier: 'hard',
		jlptLevel: 'N1',
		categoryVi: 'Xã hội',
		titleRuby: '[少子高齢化]{しょうしこうれいか}に[伴]{ともな}う[介護]{かいご}ロボット[導入]{どうにゅう}の[展望]{てんぼう}と[課題]{かだい}',
		titleVi: 'Triển vọng và thách thức trong việc triển khai robot điều dưỡng trước bối cảnh già hóa dân số',
		summaryVi:
			'Bài đọc học thuật Duro Hard News cấp độ N1 luyện cấu trúc văn viết trang trọng (〜に伴って, 〜といえども, 不可欠) thường gặp trong Dokkai N1.',
		imageUrl: '/images/news/duro-hard-care-robotics-society-n1.webp',
		imageAltVi: 'Robot hỗ trợ điều dưỡng và nhân viên chăm sóc ân cần đồng hành cùng cụ bà tươi cười trong viện dưỡng lão ấm cúng tại Nhật Bản',
		imageCaptionJp:
			'写真：[福祉]{ふくし}の[現場]{げんば}で[介護]{かいご}ロボットと[職員]{しょくいん}が[役割]{やくわり}を[分担]{ぶんたん}し、[利用者]{りようしゃ}の[安]{やす}らぎを[支]{ささ}える[様子]{ようす}',
		imageCaptionVi:
			'Ảnh: Robot điều dưỡng phối hợp cùng nhân viên chăm sóc giảm tải gánh nặng thể chất và giữ trọn sự ấm áp cho người cao tuổi.',
		estimatedMinutes: 9,
		publishedAt: '2026-04-12',
		keyVocabIds: ['少子高齢化', '介護', '導入', '不可欠'],
		sentences: [
			{
				index: 0,
				jpRuby: '[少子高齢化]{しょうしこうれいか}が[一段]{いちだん}と[深刻化]{しんこくか}するのに[伴]{ともな}い、[福祉]{ふくし}の[現場]{げんば}では[慢性的]{まんせいてき}な[人材]{じんざい}[不足]{ぶそく}をいかに[補]{おぎな}うかが[喫緊]{きっきん}の[課題]{かだい}となっている。',
				viText: 'Cùng với việc tình trạng giảm sinh và già hóa dân số ngày càng trở nên trầm trọng hơn, tại các cơ sở phúc lợi, làm thế nào để bù đắp sự thiếu hụt nhân lực kinh niên đã trở thành bài toán cấp bách.'
			},
			{
				index: 1,
				jpRuby: '[移乗]{いじょう}や[見守]{みまも}りを[支援]{しえん}する[介護]{かいご}ロボットの[導入]{どうにゅう}は、[職員]{しょくいん}の[身体的]{しんたいてき}[負担]{ふたん}を[軽減]{けいげん}する[有効]{ゆうこう}な[手段]{しゅだん}として[期待]{きたい}を[集]{あつ}めている。',
				viText: 'Việc đưa vào sử dụng robot điều dưỡng hỗ trợ di chuyển và theo dõi an toàn đang thu hút nhiều kỳ vọng như một giải pháp hữu hiệu giúp giảm nhẹ gánh nặng thể chất cho nhân viên.'
			},
			{
				index: 2,
				jpRuby: 'いかに[先端]{せんたん}[機器]{きき}が[発達]{はったつ}したといえども、[利用者]{りようしゃ}の[心理的]{しんりてき}な[安らぎ]{やすらぎ}を[支]{ささ}える[人間]{にんげん}ならではの[温]{あたた}かい[対話]{たいわ}まで[代替]{だいたい}することは[容易]{ようい}ではない。',
				viText: 'Dẫu thiết bị tiên tiến có phát triển đến đâu đi chăng nữa, việc thay thế cả những cuộc trò chuyện ấm áp vốn chỉ con người mới mang lại để nâng đỡ sự an tâm về tâm lý cho người sử dụng cũng không hề dễ dàng.'
			},
			{
				index: 3,
				jpRuby: '[今後]{こんご}は[技術]{ぎじゅつ}と[人的]{じんてき}ケアの[役割]{やくわり}[分担]{ぶんたん}を[明確]{めいかく}にし、[現場]{げんば}が[持続]{じぞく}[可能]{かのう}な[運用]{うんよう}[体制]{たいせい}を[整]{ととの}えることが[不可欠]{ふかけつ}である。',
				viText: 'Trong thời gian tới, việc phân định rõ vai trò giữa công nghệ và sự chăm sóc của con người, đồng thời thiết lập cơ chế vận hành bền vững tại cơ sở là điều thiết yếu không thể thiếu.'
			}
		]
	},
	{
		id: 'duro-news-07',
		slug: 'duro-easy-konbini-autumn-n5',
		difficultyTier: 'easy',
		jlptLevel: 'N5',
		categoryVi: 'Đời sống Nhật Bản',
		titleRuby: '[秋]{あき}のコンビニで[温]{あたた}かい[食]{た}べ[物]{もの}が[人気]{にんき}です',
		titleVi: 'Món ăn mùa thu ấm nóng và dịch vụ tiện lợi tại cửa hàng Konbini Nhật Bản',
		summaryVi:
			'Bài đọc Duro Easy News cấp độ N5 khám phá món Oden, khoai lang nướng mùa thu và những tiện ích 24 giờ quen thuộc tại cửa hàng tiện lợi Nhật Bản.',
		imageUrl: '/images/news/duro-easy-konbini-autumn-n5.webp',
		imageAltVi:
			'Quầy bán món Oden bốc khói ấm nóng, khoai lang nướng, bánh hạt dẻ và cơm hộp mùa thu bên trong cửa hàng tiện lợi Konbini Nhật Bản',
		imageCaptionJp:
			'写真：[涼]{すず}しい[秋]{あき}の[夕方]{ゆうがた}、コンビニのレジ[横]{よこ}に[並]{なら}ぶおでんや[焼]{や}き[芋]{いも}、[季節]{きせつ}のお[弁当]{べんとう}',
		imageCaptionVi:
			'Ảnh: Quầy Oden nghi ngút khói, khoai lang nướng và các hộp cơm mùa thu bày gọn gàng bên cạnh quầy thu ngân cửa hàng tiện lợi buổi chiều thu.',
		estimatedMinutes: 3,
		publishedAt: '2026-04-14',
		keyVocabIds: ['季節', '弁当', '焼き芋', '電気', '荷物', '便利'],
		sentences: [
			{
				index: 0,
				jpRuby: '[日本]{にほん}では、[十月]{じゅうがつ}になると[朝]{あさ}と[夜]{よる}が[少]{すこ}し[涼]{すず}しくなります。',
				viText: 'Ở Nhật Bản, hễ sang tháng Mười thì buổi sáng và buổi tối bắt đầu hơi se lạnh.'
			},
			{
				index: 1,
				jpRuby: 'その[季節]{きせつ}になると、コンビニのレジの[近]{ちか}くに[温]{あたた}かいおでんや[焼]{や}き[芋]{いも}が[並]{なら}びます。',
				viText: 'Khi mùa ấy tới, gần quầy thu ngân cửa hàng tiện lợi sẽ bày bán món Oden ấm nóng và khoai lang nướng.'
			},
			{
				index: 2,
				jpRuby: '[栗]{くり}を[使]{つか}った[甘]{あま}いお[菓子]{かし}や、[秋]{あき}の[魚]{さかな}が[入]{はい}ったお[弁当]{べんとう}もとてもおいしいです。',
				viText: 'Những món bánh ngọt làm từ hạt dẻ và cơm hộp Bento có cá mùa thu cũng vô cùng ngon miệng.'
			},
			{
				index: 3,
				jpRuby: '[日本]{にほん}のコンビニでは、[食]{た}べ[物]{もの}を[買]{か}うだけでなく、[電気]{でんき}[代]{だい}を[払]{はら}ったり、[荷物]{にもつ}を[送]{おく}ったりできます。',
				viText: 'Tại cửa hàng tiện lợi ở Nhật, không chỉ mua đồ ăn mà bạn còn có thể đóng tiền điện hay gửi bưu kiện nữa.'
			},
			{
				index: 4,
				jpRuby: '[二十四時間]{にじゅうよじかん}[開]{あ}いている[店]{みせ}が[多]{おお}いので、[留学生]{りゅうがくせい}や[働]{はたら}く[人]{ひと}にとても[便利]{べんり}です。',
				viText: 'Vì có nhiều cửa hàng mở cửa suốt 24 giờ nên nơi đây cực kỳ tiện lợi với du học sinh và người đi làm.'
			}
		]
	},
	{
		id: 'duro-news-08',
		slug: 'duro-easy-shinkansen-travel-n5',
		difficultyTier: 'easy',
		jlptLevel: 'N5',
		categoryVi: 'Du lịch & Giao thông',
		titleRuby: '[新幹線]{しんかんせん}の[旅]{たび}と[駅弁]{えきべん}の[楽]{たの}しみ',
		titleVi: 'Trải nghiệm đi tàu cao tốc Shinkansen và thưởng thức hộp cơm Ekiben',
		summaryVi:
			'Bài đọc Duro Easy News cấp độ N5 về chuyến đi tàu Shinkansen đúng giờ, ngắm núi Phú Sĩ qua ô cửa sổ và nét văn hóa cơm hộp nhà ga Ekiben.',
		imageUrl: '/images/news/duro-easy-shinkansen-travel-n5.webp',
		imageAltVi:
			'Hộp cơm gỗ Ekiben nhiều món đặc sản mùa thu và chai trà xanh đặt trên bàn gấp cạnh ô cửa sổ tàu cao tốc Shinkansen nhìn ra núi Phú Sĩ',
		imageCaptionJp:
			'写真：[新幹線]{しんかんせん}の[窓]{まど}から[富士山]{ふじさん}を[眺]{なが}めながら、[土地]{とち}の[味]{あじ}がつまった[駅弁]{えきべん}を[味]{あじ}わう[旅]{たび}のひととき',
		imageCaptionVi:
			'Ảnh: Khoảnh khắc vừa ngắm núi Phú Sĩ qua khung cửa sổ tàu Shinkansen vừa thưởng thức hộp cơm đặc sản nhà ga Ekiben.',
		estimatedMinutes: 3,
		publishedAt: '2026-04-16',
		keyVocabIds: ['新幹線', '駅弁', '正確', '景色', '弁当'],
		sentences: [
			{
				index: 0,
				jpRuby: '[新幹線]{しんかんせん}は、[日本]{にほん}の[大]{おお}きい[町]{まち}を[速]{はや}く[結]{むす}ぶ[有名]{ゆうめい}な[電車]{でんしゃ}です。',
				viText: 'Shinkansen là tuyến tàu cao tốc nổi tiếng kết nối nhanh chóng các thành phố lớn của Nhật Bản.'
			},
			{
				index: 1,
				jpRuby: '[東京]{とうきょう}から[京都]{きょうと}まで、[二時間]{にじかん}[少]{すこ}しで[着]{つ}きますし、[時間]{じかん}もとても[正確]{せいかく}です。',
				viText: 'Từ Tokyo tới Kyoto chỉ mất hơn hai tiếng một chút, và giờ tàu chạy cũng vô cùng chính xác.'
			},
			{
				index: 2,
				jpRuby: '[新幹線]{しんかんせん}に[乗]{の}る[前]{まえ}に、[駅]{えき}の[売店]{ばいてん}で「[駅弁]{えきべん}」を[買]{か}う[人]{ひと}がたくさんいます。',
				viText: "Trước khi lên tàu Shinkansen, có rất nhiều người mua cơm hộp nhà ga 'Ekiben' tại quầy bán hàng trong ga."
			},
			{
				index: 3,
				jpRuby: '[駅弁]{えきべん}には、その[町]{まち}の[有名]{ゆうめい}な[魚]{さかな}や[野菜]{やさい}がきれいに[入]{はい}っていて、[見]{み}るだけでも[楽]{たの}しいです。',
				viText: 'Bên trong hộp cơm Ekiben xếp đầy các món cá và rau củ đặc sản địa phương rất đẹp mắt, chỉ ngắm thôi cũng thấy thích thú.'
			},
			{
				index: 4,
				jpRuby: '[晴]{は}れた[日]{ひ}は、[窓]{まど}から[美]{うつく}しい[富士山]{ふじさん}の[景色]{けしき}を[見]{み}ながらお[弁当]{べんとう}を[食]{た}べることができます。',
				viText: 'Vào ngày trời nắng đẹp, bạn có thể vừa ngắm khung cảnh núi Phú Sĩ hùng vĩ qua cửa sổ vừa thưởng thức cơm hộp.'
			}
		]
	},
	{
		id: 'duro-news-09',
		slug: 'duro-easy-onsen-etiquette-n4',
		difficultyTier: 'easy',
		jlptLevel: 'N4',
		categoryVi: 'Văn hóa & Du lịch',
		titleRuby: '[温泉]{おんせん}を[気持]{きも}ちよく[楽]{たの}しむための[四]{よっ}つのマナー',
		titleVi: 'Văn hóa tắm suối nước nóng Onsen và 4 quy tắc cần nhớ',
		summaryVi:
			'Bài đọc Duro Easy News cấp độ N4 hướng dẫn 4 phép lịch sự cơ bản khi đi tắm suối nước nóng Onsen để thư giãn đúng chuẩn văn hóa Nhật Bản.',
		imageUrl: '/images/news/duro-easy-onsen-etiquette-n4.webp',
		imageAltVi:
			'Bồn tắm suối nước nóng ngoài trời bằng đá tự nhiên và gỗ bách bốc hơi ấm áp, đặt sẵn chiếc khăn bông trắng gấp gọn trên chậu gỗ bên tán lá đỏ mùa thu',
		imageCaptionJp:
			'写真：[紅葉]{こうよう}に[囲]{かこ}まれた[露天風呂]{ろてんぶろ}と、[浴槽]{よくそう}の[外]{そと}にきちんと[置]{お}かれた[木桶]{きおけ}と[小]{ちい}さなタオル',
		imageCaptionVi:
			'Ảnh: Bồn tắm suối nước nóng ngoài trời giữa rừng lá đỏ mùa thu cùng chậu gỗ và chiếc khăn nhỏ đặt gọn ngoài thành bồn.',
		estimatedMinutes: 4,
		publishedAt: '2026-04-18',
		keyVocabIds: ['温泉', '文化', '湯船', '脱衣所', '習慣'],
		sentences: [
			{
				index: 0,
				jpRuby: '[日本]{にほん}には[全国]{ぜんこく}にたくさんの[温泉]{おんせん}があり、[旅]{たび}の[疲]{つか}れを[癒]{いや}す[文化]{ぶんか}として[親]{した}しまれています。',
				viText: 'Nhật Bản có rất nhiều suối nước nóng trên khắp cả nước và được yêu mến như một nét văn hóa giúp xua tan mệt mỏi sau chuyến đi.'
			},
			{
				index: 1,
				jpRuby: '[最初]{さいしょ}に[覚]{おぼ}えておきたいのは、[大]{おお}きい[湯船]{ゆぶね}に[入]{はい}る[前]{まえ}に、[必]{かなら}ずシャワーで[体]{からだ}を[洗]{あら}うことです。',
				viText: 'Điều đầu tiên cần nhớ sẵn là trước khi bước vào bồn tắm lớn, nhất định phải tắm tráng sạch cơ thể dưới vòi sen.'
			},
			{
				index: 2,
				jpRuby: '[二]{ふた}つ[目]{め}に、[小]{ちい}さなタオルは[湯船]{ゆぶね}の[中]{なか}に[入]{い}れず、[頭]{あたま}の[上]{うえ}か[横]{よこ}の[岩]{いわ}に[置]{お}くのがマナーです。',
				viText: 'Thứ hai, phép lịch sự là không nhúng chiếc khăn nhỏ vào trong nước bồn tắm mà đặt lên trên đầu hoặc lên tảng đá bên cạnh.'
			},
			{
				index: 3,
				jpRuby: '[三]{みっ}つ[目]{め}に、[長]{なが}い[髪]{かみ}は[湯]{ゆ}につかないようにゴムで[結]{むす}び、[浴場]{よくじょう}では[走]{はし}ったり[騒]{さわ}いだりしないようにします。',
				viText: 'Thứ ba, tóc dài cần buộc gọn bằng dây thun để không chạm xuống nước, và tránh chạy nhảy hay gây ồn ào trong khu tắm.'
			},
			{
				index: 4,
				jpRuby: '[最後]{さいご}に、[脱衣所]{だついじょ}へ[戻]{もど}る[前]{まえ}に[体]{からだ}の[水滴]{すいてき}をよく[拭]{ふ}いておけば、みんなが[気持]{きも}ちよく[温泉]{おんせん}を[利用]{りよう}できます。',
				viText: 'Cuối cùng, nếu lau khô nước trên người thật kỹ trước khi bước ra phòng thay đồ thì tất cả mọi người đều có thể tận hưởng Onsen thật dễ chịu.'
			}
		]
	},
	{
		id: 'duro-news-10',
		slug: 'duro-hard-cashless-japan-n3',
		difficultyTier: 'hard',
		jlptLevel: 'N3',
		categoryVi: 'Kinh tế & Đời sống',
		titleRuby: 'キャッシュレス[決済]{けっさい}の[普及]{ふきゅう}が[変]{か}える[日本]{にほん}の[商店街]{しょうてんがい}',
		titleVi: 'Xu hướng thanh toán không tiền mặt đang thay đổi các cửa hàng truyền thống ở Nhật',
		summaryVi:
			'Bài đọc Duro Hard News cấp độ N3 phân tích tác động hai mặt của thanh toán mã QR và thẻ IC tại các khu phố thương mại lâu đời ở Nhật Bản.',
		imageUrl: '/images/news/duro-hard-cashless-japan-n3.webp',
		imageAltVi:
			'Chủ tiệm bánh truyền thống Wagashi thân thiện trao hộp bánh trong khi khách hàng trẻ chạm điện thoại qua máy thanh toán không tiền mặt tại khu phố cổ Shotengai',
		imageCaptionJp:
			'写真：[昔]{むかし}ながらの[和菓子店]{わがしてん}の[店頭]{てんとう}で、スマートフォンによるキャッシュレス[決済]{けっさい}を[利用]{りよう}する[若]{わか}い[客]{きゃく}',
		imageCaptionVi:
			'Ảnh: Khách hàng trẻ chạm điện thoại thanh toán không tiền mặt ngay tại quầy một tiệm bánh truyền thống lâu đời ở khu phố thương mại.',
		estimatedMinutes: 6,
		publishedAt: '2026-04-20',
		keyVocabIds: ['決済', '普及', '商店街', '手数料', '導入'],
		sentences: [
			{
				index: 0,
				jpRuby: 'かつて[現金]{げんきん}[中心]{ちゅうしん}と[言]{い}われてきた[日本]{にほん}でも、[近年]{きんねん}はＱＲコードや[交通系]{こうつうけい}ＩＣカードによるキャッシュレス[決済]{けっさい}が[急速]{きゅうそく}に[普及]{ふきゅう}している。',
				viText: 'Ngay cả tại Nhật Bản — nơi từng được xem là xã hội chuộng tiền mặt — những năm gần đây thanh toán không tiền mặt qua mã QR và thẻ IC giao thông đang lan rộng nhanh chóng.'
			},
			{
				index: 1,
				jpRuby: '[大型]{おおがた}チェーン[店]{てん}だけでなく、[昔]{むかし}ながらの[商店街]{しょうてんがい}にある[和菓子店]{わがしてん}や[八百屋]{やおや}でも、[専用]{せんよう}[端末]{たんまつ}を[導入]{どうにゅう}する[店]{みせ}が[増]{ふ}えてきた。',
				viText: 'Không chỉ các chuỗi cửa hàng lớn, mà ngay cả những tiệm bánh truyền thống hay cửa hàng rau củ trong các khu phố thương mại lâu đời cũng ngày càng nhiều nơi lắp đặt thiết bị thanh toán chuyên dụng.'
			},
			{
				index: 2,
				jpRuby: '[店主]{てんしゅ}からは「お[釣]{つ}りの[計算]{けいさん}ミスが[減]{へ}り、[外国人]{がいこくじん}[観光客]{かんこうきゃく}や[若]{わか}い[客]{きゃく}にも[気軽]{きがる}に[買]{か}ってもらえるようになった」という[前向]{まえむ}きな[声]{こえ}が[聞]{き}かれる。',
				viText: "Từ các chủ tiệm có nhiều phản hồi tích cực rằng 'sai sót khi thối tiền thừa giảm hẳn, đồng thời du khách nước ngoài và khách trẻ cũng thoải mái ghé mua hơn'."
			},
			{
				index: 3,
				jpRuby: '[一方]{いっぽう}で、[売上]{うりあげ}の[一部]{いちぶ}が[決済]{けっさい}[手数料]{てすうりょう}としてかかることや、[停電時]{ていでんじ}への[備]{そな}えを[心配]{しんぱい}する[小規模]{しょうきぼ}[店舗]{てんぽ}も[少]{すく}なくない。',
				viText: 'Mặt khác, không ít cửa hàng quy mô nhỏ vẫn băn khoăn về việc mất một phần doanh thu cho phí giao dịch thanh toán cũng như phương án dự phòng khi mất điện.'
			},
			{
				index: 4,
				jpRuby: 'そのため、[現金]{げんきん}を[好]{この}む[高齢]{こうれい}の[常連客]{じょうれんきゃく}とキャッシュレス[派]{は}の[双方]{そうほう}に[対応]{たいおう}しながら、[地域]{ちいき}に[愛]{あい}される[店]{みせ}づくりを[続]{つづ}ける[工夫]{くふう}が[広]{ひろ}がっている。',
				viText: 'Vì vậy, cách làm vừa phục vụ khách quen cao tuổi thích dùng tiền mặt vừa đáp ứng nhóm khách không tiền mặt để duy trì cửa hàng được địa phương yêu mến đang ngày càng phổ biến.'
			}
		]
	},
	{
		id: 'duro-news-11',
		slug: 'duro-hard-akiya-renovation-n2',
		difficultyTier: 'hard',
		jlptLevel: 'N2',
		categoryVi: 'Kiến trúc & Địa phương',
		titleRuby: '[地方]{ちほう}の「[空]{あ}き[家]{や}」をカフェや[仕事場]{しごとば}へ——[古民家]{こみんか}[再生]{さいせい}の[挑戦]{ちょうせん}',
		titleVi: 'Phong trào cải tạo nhà cổ (Akiya) thành quán cà phê và không gian làm việc tại vùng nông thôn Nhật Bản',
		summaryVi:
			'Bài đọc Duro Hard News cấp độ N2 về xu hướng hồi sinh nhà hoang truyền thống (Akiya / Kominka) bằng hỗ trợ địa phương và làm việc từ xa.',
		imageUrl: '/images/news/duro-hard-akiya-renovation-n2.webp',
		imageAltVi:
			'Ngôi nhà gỗ truyền thống Nhật Bản được cải tạo thành quán cà phê và không gian làm việc chung sáng ấm với xà gỗ cổ nhìn ra cánh đồng lúa xanh',
		imageCaptionJp:
			'写真：[立派]{りっぱ}な[梁]{はり}を[残]{のこ}して[改修]{かいしゅう}された[古民家]{こみんか}コワーキングスペースで、[田園]{でんえん}[風景]{ふうけい}を[望]{のぞ}みながら[働]{はたら}く[利用者]{りようしゃ}',
		imageCaptionVi:
			'Ảnh: Người làm việc từ xa tập trung bên máy tính trong không gian coworking cải tạo từ ngôi nhà gỗ cổ vẫn giữ nguyên hàng xà gỗ nguyên bản nhìn ra đồng lúa.',
		estimatedMinutes: 7,
		publishedAt: '2026-04-22',
		keyVocabIds: ['空き家', '古民家', '再生', '補助金', '地域活性化'],
		sentences: [
			{
				index: 0,
				jpRuby: '[人口]{じんこう}[減少]{げんしょう}が[進]{すす}む[日本]{にほん}の[地方]{ちほう}では、[所有者]{しょゆうしゃ}の[高齢化]{こうれいか}などに[伴]{ともな}い、[使]{つか}われなくなった「[空]{あ}き[家]{や}」の[増加]{ぞうか}が[深刻]{しんこく}な[社会]{しゃかい}[課題]{かだい}となっている。',
				viText: "Tại các vùng nông thôn Nhật Bản nơi dân số đang suy giảm, đi kèm quá trình già hóa của chủ sở hữu, tình trạng gia tăng những ngôi 'nhà bỏ trống' (Akiya) đã trở thành vấn đề xã hội nan giải."
			},
			{
				index: 1,
				jpRuby: 'こうした[中]{なか}、[築]{ちく}[数十年]{すうじゅうねん}の[木造]{もくぞう}[古民家]{こみんか}を[解体]{かいたい}せず、[太]{ふと}い[梁]{はり}や[建具]{たてぐ}を[活]{い}かしてカフェやコワーキングスペースへと[再生]{さいせい}する[動]{うご}きが[各地]{かくち}で[注目]{ちゅうもく}を[集]{あつ}めている。',
				viText: 'Trong bối cảnh đó, phong trào không phá bỏ những ngôi nhà cổ bằng gỗ hàng chục năm tuổi mà tận dụng lại hệ xà gỗ lớn và cửa trượt truyền thống để cải tạo thành quán cà phê hay không gian làm việc chung đang thu hút sự chú ý khắp nơi.'
			},
			{
				index: 2,
				jpRuby: '[自治体]{じちたい}も[改修]{かいしゅう}[費用]{ひよう}の[補助金]{ほじょきん}や[移住]{いじゅう}[相談]{そうだん}[窓口]{まどぐち}を[整備]{せいび}し、[都市部]{としぶ}の[若]{わか}い[起業家]{きぎょうか}やリモートワーカーの[誘致]{ゆうち}に[力]{ちから}を[入]{い}れている。',
				viText: 'Chính quyền địa phương cũng thiết lập các khoản trợ cấp chi phí cải tạo cùng quầy tư vấn di cư, dồn lực thu hút các nhà khởi nghiệp trẻ và người làm việc từ xa từ khu vực đô thị.'
			},
			{
				index: 3,
				jpRuby: '[老朽化]{ろうきゅうか}した[断熱]{だんねつ}[性能]{せいのう}や[耐震]{たいしん}[補強]{ほきょう}には[相応]{そうおう}のコストがかかるものの、[地域]{ちいき}[住民]{じゅうみん}と[移住者]{いじゅうしゃ}が[交流]{こうりゅう}する[拠点]{きょてん}が[生]{う}まれたことで、[周辺]{しゅうへん}の[商店街]{しょうてんがい}にも[活気]{かっき}が[戻]{もど}りつつある。',
				viText: 'Dù việc nâng cấp khả năng cách nhiệt đã xuống cấp và gia cố chống động đất đòi hỏi chi phí đáng kể, nhưng nhờ hình thành điểm giao lưu giữa cư dân bản địa và người mới chuyển đến mà sức sống đang dần trở lại với các khu phố xung quanh.'
			},
			{
				index: 4,
				jpRuby: '[古]{ふる}い[建物]{たてもの}を「[負]{ふ}の[遺産]{いさん}」ではなく[未来]{みらい}の[資源]{しげん}として[捉]{とら}え[直]{なお}す[視点]{してん}が、[持続]{じぞく}[可能]{かのう}な[地域活性化]{ちいきかっせいか}の[鍵]{かぎ}を[握]{にぎ}っている。',
				viText: "Góc nhìn đánh giá lại những công trình cũ không phải là 'di sản gánh nặng' mà là nguồn tài nguyên cho tương lai chính là chìa khóa cho công cuộc hồi sinh địa phương bền vững."
			}
		]
	},
	{
		id: 'duro-news-12',
		slug: 'duro-hard-disaster-prep-bousai-n2',
		difficultyTier: 'hard',
		jlptLevel: 'N2',
		categoryVi: 'An toàn & Xã hội',
		titleRuby: '[日常]{にちじょう}に[根付]{ねづ}く[防災]{ぼうさい}[文化]{ぶんか}と[早期]{そうき}[警報]{けいほう}アプリの[役割]{やくわり}',
		titleVi: 'Văn hóa phòng chống thiên tai (Bousai) và ứng dụng cảnh báo sớm tại Nhật Bản',
		summaryVi:
			'Bài đọc Duro Hard News cấp độ N2 giới thiệu thói quen chuẩn bị ứng phó thiên tai thường nhật, bản đồ vùng nguy hiểm và ứng dụng cảnh báo đa ngôn ngữ tại Nhật.',
		imageUrl: '/images/news/duro-hard-disaster-prep-bousai-n2.webp',
		imageAltVi:
			'Các gia đình và cư dân địa phương Nhật Bản quây quần bên bản đồ phòng chống thiên tai Hazard Map cùng ba lô cứu hộ, nước uống và đèn pin radio quay tay tại nhà văn hóa khu phố',
		imageCaptionJp:
			'写真：[地域]{ちいき}の[公民館]{こうみんかん}でハザードマップを[広]{ひろ}げ、[避難]{ひなん}[経路]{けいろ}や[非常用]{ひじょうよう}[持]{も}ち[出]{だ}し[袋]{ぶくろ}の[中身]{なかみ}を[確認]{かくにん}し[合]{あ}う[住民]{じゅうみん}たち',
		imageCaptionVi:
			'Ảnh: Cư dân khu phố cùng trải bản đồ phòng chống thiên tai Hazard Map kiểm tra tuyến đường sơ tán và vật dụng trong ba lô khẩn cấp tại nhà văn hóa địa phương.',
		estimatedMinutes: 7,
		publishedAt: '2026-04-24',
		keyVocabIds: ['防災', '避難', '備蓄', '警報', '確認'],
		sentences: [
			{
				index: 0,
				jpRuby: '[地震]{じしん}や[台風]{たいふう}が[多]{おお}い[日本]{にほん}では、[災害]{さいがい}が[起]{お}きてから[慌]{あわ}てるのではなく、[普段]{ふだん}の[暮]{く}らしの[中]{なか}で[備]{そな}える「[防災]{ぼうさい}[文化]{ぶんか}」が[根付]{ねづ}いている。',
				viText: "Tại Nhật Bản — quốc gia thường xuyên chịu động đất và bão lớn — thay vì hoảng loạn sau khi thiên tai xảy ra, 'văn hóa phòng chống thiên tai' (Bousai) chủ động chuẩn bị ngay trong đời sống thường ngày đã bén rễ sâu sắc."
			},
			{
				index: 1,
				jpRuby: '[各家庭]{かくかてい}では[非常用]{ひじょうよう}[持]{も}ち[出]{だ}し[袋]{ぶくろ}を[用意]{ようい}するほか、[普段]{ふだん}[食]{た}べる[保存食]{ほぞんしょく}を[多]{おお}めに[買]{か}って[消費]{しょうひ}しながら[補充]{ほじゅう}する「ローリングストック」という[備蓄]{びちく}[方法]{ほうほう}が[広]{ひろ}く[実践]{じっせん}されている。',
				viText: "Bên cạnh việc chuẩn bị sẵn ba lô thoát hiểm khẩn cấp, mỗi gia đình còn áp dụng rộng rãi phương pháp dự trữ 'Rolling Stock' — mua dư thực phẩm bảo quản ăn thường ngày rồi vừa dùng vừa bổ sung mới."
			},
			{
				index: 2,
				jpRuby: 'さらに、[自治体]{じちたい}が[配布]{はいふ}するハザードマップで[自宅]{じたく}[周辺]{しゅうへん}の[浸水]{しんすい}[想定]{そうてい}[区域]{くいき}や[最寄]{もよ}りの[避難場所]{ひなんばしょ}を[事前]{じぜん}に[確認]{かくにん}しておくことが[推奨]{すいしょう}されている。',
				viText: 'Hơn nữa, người dân được khuyến nghị kiểm tra trước khu vực dự báo ngập lụt quanh nhà và điểm sơ tán gần nhất thông qua bản đồ rủi ro thiên tai (Hazard Map) do chính quyền địa phương phát hành.'
			},
			{
				index: 3,
				jpRuby: '[近年]{きんねん}では、[緊急]{きんきゅう}[地震]{じしん}[速報]{そくほう}や[避難]{ひなん}[指示]{しじ}を[多言語]{たげんご}で[即座]{そくざ}に[通知]{つうち}する[防災]{ぼうさい}アプリが[進化]{しんか}し、[日本]{にほん}で[暮]{く}らす[外国人]{がいこくじん}にとっても[心強]{こころづよ}い[命綱]{いのちづな}となっている。',
				viText: 'Những năm gần đây, các ứng dụng phòng chống thiên tai gửi thông báo tức thời cảnh báo động đất khẩn cấp và lệnh sơ tán bằng nhiều ngôn ngữ đã phát triển vượt bậc, trở thành phao cứu sinh đáng tin cậy cả với người nước ngoài sống tại Nhật.'
			},
			{
				index: 4,
				jpRuby: '[最新]{さいしん}のデジタル[警報]{けいほう}と[近所]{きんじょ}[同士]{どうし}の[顔]{かお}の[見]{み}える[助]{たす}け[合]{あ}いを[両立]{りょうりつ}させることこそが、[被害]{ひがい}を[最小限]{さいしょうげん}に[抑]{おさ}える[確実]{かくじつ}な[道]{みち}なのである。',
				viText: 'Chính sự kết hợp hài hòa giữa hệ thống cảnh báo số hiện đại và tinh thần tương trợ gắn kết giữa hàng xóm láng giềng mới là con đường chắc chắn nhất để giảm thiểu tối đa thiệt hại.'
			}
		]
	},
	{
		id: 'duro-news-13',
		slug: 'duro-hard-renewable-microgrid-n1',
		difficultyTier: 'hard',
		jlptLevel: 'N1',
		categoryVi: 'Năng lượng & Chính sách',
		titleRuby: '[地域]{ちいき}[分散型]{ぶんさんがた}マイクログリッドと2050[年]{ねん}カーボンニュートラルへの[展望]{てんぼう}',
		titleVi: 'Mạng lưới năng lượng tái tạo cộng đồng và chiến lược trung hòa carbon 2050 của Nhật Bản',
		summaryVi:
			'Bài đọc học thuật Duro Hard News cấp độ N1 phân tích vai trò của lưới điện siêu nhỏ năng lượng tái tạo địa phương, pin lưu trữ và quản trị chính sách hướng tới trung hòa carbon 2050.',
		imageUrl: '/images/news/duro-hard-renewable-microgrid-n1.webp',
		imageAltVi:
			'Thị trấn ven đồi Nhật Bản trong ánh nắng chiều với tấm pin mặt trời trên mái ngói truyền thống, trạm lưu trữ điện cộng đồng và tua-bin gió trên đỉnh núi xa',
		imageCaptionJp:
			'写真：[住宅]{じゅうたく}の[太陽光]{たいようこう}[発電]{はつでん}・[大型]{おおがた}[蓄電池]{ちくでんち}・[風力]{ふうりょく}を[統合]{とうごう}[制御]{せいぎょ}し、[電力]{でんりょく}の[地産地消]{ちさんちしょう}を[目指]{めざ}す[地域]{ちいき}マイクログリッドの[景観]{けいかん}',
		imageCaptionVi:
			'Ảnh: Toàn cảnh mô hình lưới điện siêu nhỏ địa phương tích hợp điện mặt trời áp mái, trạm pin lưu trữ công suất lớn và điện gió hướng tới tự chủ năng lượng sạch tại chỗ.',
		estimatedMinutes: 9,
		publishedAt: '2026-04-26',
		keyVocabIds: ['再生可能', '蓄電池', '脱炭素', '合意形成', '不可欠'],
		sentences: [
			{
				index: 0,
				jpRuby: '2050[年]{ねん}までのカーボンニュートラル[実現]{じつげん}を[掲]{かか}げる[日本]{にほん}において、[大規模]{だいきぼ}[発電所]{はつでんしょ}に[一極]{いっきょく}[依存]{いぞん}する[従来型]{じゅうらいがた}[電力網]{でんりょくもう}から、[地域]{ちいき}[分散型]{ぶんさんがた}マイクログリッドへの[転換]{てんかん}が[模索]{もさく}されている。',
				viText: 'Tại Nhật Bản — quốc gia đặt mục tiêu đạt trung hòa carbon vào năm 2050 — tiến trình chuyển đổi từ lưới điện tập trung truyền thống phụ thuộc vào các nhà máy điện quy mô lớn sang mô hình lưới điện siêu nhỏ phân tán tại địa phương đang được tích cực tìm tòi triển khai.'
			},
			{
				index: 1,
				jpRuby: '[太陽光]{たいようこう}や[風力]{ふうりょく}といった[再生可能]{さいせいかのう}エネルギーは[天候]{てんこう}による[出力]{しゅつりょく}[変動]{へんどう}が[避]{さ}けられないものの、ＡＩによる[需給]{じゅきゅう}[予測]{よそく}と[大型]{おおがた}[蓄電池]{ちくでんち}の[協調]{きょうちょう}[制御]{せいぎょ}によって[安定]{あんてい}[供給]{きょうきゅう}の[精度]{せいど}は[着実]{ちゃくじつ}に[高]{たか}まっている。',
				viText: 'Mặc dù các nguồn năng lượng tái tạo như điện mặt trời hay điện gió khó tránh khỏi dao động công suất theo thời tiết, song nhờ dự báo cung cầu bằng AI kết hợp điều khiển phối hợp trạm pin lưu trữ cỡ lớn, độ chính xác của nguồn cung ổn định đang không ngừng được nâng cao.'
			},
			{
				index: 2,
				jpRuby: 'とりわけ、[大規模]{だいきぼ}[災害時]{さいがいじ}に[基幹]{きかん}[送電網]{そうでんもう}が[寸断]{すんだん}された[際]{さい}にも、[地域内]{ちいきない}の[医療機関]{いりょうきかん}や[避難所]{ひなんじょ}へ[自立的]{じりつてき}に[電力]{でんりょく}を[供給]{きょうきゅう}し[続]{つづ}けられる[点]{てん}は、[防災]{ぼうさい}[面]{めん}のレジリエンス[強化]{きょうか}に[直結]{ちょっけつ}する。',
				viText: 'Đặc biệt, khả năng tiếp tục tự chủ cấp điện cho các cơ sở y tế và điểm sơ tán trong nội khu ngay cả khi đường dây truyền tải trục chính bị chia cắt lúc thiên tai lớn gắn liền trực tiếp với việc nâng cao sức chống chịu trước thảm họa.'
			},
			{
				index: 3,
				jpRuby: '[反面]{はんめん}、[初期]{しょき}[投資]{とうし}の[回収]{かいしゅう}スキームや[送配電]{そうはいでん}[設備]{せつび}の[維持管理費]{いじかんりひ}、さらには[景観]{けいかん}[保全]{ほぜん}をめぐる[住民]{じゅうみん}[間]{かん}の[合意形成]{ごういけいせい}など、[制度面]{せいどめん}で[解決]{かいけつ}を[要]{よう}する[論点]{ろんてん}も[山積]{さんせき}している。',
				viText: 'Ở chiều ngược lại, các vấn đề thể chế cần tháo gỡ vẫn còn chồng chất, từ cơ chế thu hồi vốn đầu tư ban đầu, chi phí vận hành bảo trì hạ tầng truyền tải cho tới việc tạo đồng thuận giữa cư dân về bảo tồn cảnh quan.'
			},
			{
				index: 4,
				jpRuby: '[脱炭素]{だつたんそ}[社会]{しゃかい}への[移行]{いこう}を[絵空事]{えそらごと}に[終]{お}わらせないためには、[技術革新]{ぎじゅつかくしん}にとどまらず、[自治体]{じちたい}・[企業]{きぎょう}・[住民]{じゅうみん}が[便益]{べんえき}と[責任]{せきにん}を[分かち合]{わかちあ}う[持続的]{じぞくてき}なガバナンス[設計]{せっけい}が[不可欠]{ふかけつ}である。',
				viText: 'Để tiến trình chuyển dịch sang xã hội khử carbon không dừng lại ở viễn cảnh trên giấy, không chỉ dừng ở đổi mới công nghệ, việc kiến tạo một cơ chế quản trị bền vững nơi chính quyền địa phương, doanh nghiệp và người dân cùng chia sẻ lợi ích lẫn trách nhiệm là điều thiết yếu không thể thiếu.'
			}
		]
	},
	{
		id: 'read-sakura-hanami-n5',
		slug: 'mua-hoa-anh-dao-va-van-hoa-hanami',
		difficultyTier: 'easy',
		jlptLevel: 'N5',
		categoryVi: 'Đời sống Tokyo',
		titleRuby: '[春]{はる}の[桜]{さくら}と[花見]{はなみ}の[楽]{たの}しみ[方]{かた}',
		titleVi: 'Hoa anh đào mùa xuân và nét đẹp thưởng hoa Hanami',
		summaryVi:
			'Bài đọc sơ cấp N5 giúp làm quen với từ vựng mùa xuân, thời gian, địa điểm và mẫu câu điều kiện tự nhiên 〜と.',
		imageUrl: '/images/news/mua-hoa-anh-dao-va-van-hoa-hanami.webp',
		imageAltVi:
			'Gia đình và bạn bè quây quần thưởng trà xanh và cơm hộp Bento dưới tán hoa anh đào mùa xuân bên bờ sông Nhật Bản',
		imageCaptionJp:
			'写真：[満開]{まんかい}の[桜]{さくら}の[下]{した}でお[弁当]{べんとう}とお[茶]{ちゃ}を[囲]{かこ}み、[春]{はる}のひとときを[大切]{たいせつ}に[楽]{たの}しむ[家族]{かぞく}や[友達]{ともだち}',
		imageCaptionVi:
			'Ảnh: Gia đình và bạn bè quây quần bên hộp cơm Bento và ấm trà nóng, trân trọng khoảnh khắc mùa hoa anh đào nở rộ.',
		estimatedMinutes: 3,
		publishedAt: '2026-03-28',
		keyVocabIds: ['公園', '花見', '季節', '弁当', '家族'],
		sentences: [
			{
				index: 0,
				jpRuby: '[日本]{にほん}では、[三月]{さんがつ}の[終]{お}わりごろに[春]{はる}が[来]{き}ます。',
				viText: 'Ở Nhật Bản, vào khoảng cuối tháng Ba thì mùa xuân tới.'
			},
			{
				index: 1,
				jpRuby: '[暖]{あたた}かくなると、[公園]{こうえん}や[学校]{がっこう}の[桜]{さくら}がきれいに[咲]{さ}きます。',
				viText: 'Hễ trời ấm lên là hoa anh đào ở công viên và trường học lại nở rộ tuyệt đẹp.'
			},
			{
				index: 2,
				jpRuby: '[休]{やす}みの[日]{ひ}に、[家族]{かぞく}や[友達]{ともだち}と[桜]{さくら}の[下]{した}へ[行]{い}きます。',
				viText: 'Vào ngày nghỉ, mọi người cùng gia đình và bạn bè đi đến dưới những tán hoa anh đào.'
			},
			{
				index: 3,
				jpRuby: 'みんなでお[弁当]{べんとう}を[食]{た}べたり、お[茶]{ちゃ}を[飲]{の}んだりして、たくさん[話]{はな}します。',
				viText: 'Mọi người cùng nhau ăn cơm hộp Bento, uống trà và trò chuyện thật nhiều.'
			},
			{
				index: 4,
				jpRuby: '[桜]{さくら}の[季節]{きせつ}は[短]{みじか}いから、[日本]{にほん}の[人]{ひと}はこの[時間]{じかん}をとても[大切]{たいせつ}にしています。',
				viText: 'Vì mùa hoa anh đào rất ngắn ngủi nên người Nhật vô cùng trân trọng khoảng thời gian này.'
			}
		]
	},
	{
		id: 'read-garbage-sorting-n4',
		slug: 'meo-phan-loai-rac-sinh-hoat-tai-nhat',
		difficultyTier: 'easy',
		jlptLevel: 'N4',
		categoryVi: 'Môi trường',
		titleRuby: '[日本]{にほん}で[暮]{く}らすためのごみの[分]{わ}け[方]{かた}ルール',
		titleVi: 'Quy tắc phân loại rác sinh hoạt cần nhớ khi sống tại Nhật',
		summaryVi:
			'Bài đọc thực tế trình độ N4 hướng dẫn cách xem lịch đổ rác tại địa phương, phân biệt rác cháy được và chai nhựa tái chế.',
		imageUrl: '/images/news/meo-phan-loai-rac-sinh-hoat-tai-nhat.webp',
		imageAltVi:
			'Du học sinh tại Nhật xem lịch thu gom rác của quận và phân loại chai nhựa PET, báo cũ, rác cháy được trước 8 giờ sáng',
		imageCaptionJp:
			'写真：[市役所]{しやくしょ}のカレンダーを[確認]{かくにん}しながら、[燃]{も}えるごみとペットボトルを[丁寧]{ていねい}に[分別]{ぶんべつ}する[留学生]{りゅうがくせい}',
		imageCaptionVi:
			'Ảnh: Du học sinh kiểm tra lịch thu gom của địa phương và phân loại riêng chai nhựa PET, giấy báo cũ cùng rác cháy được.',
		estimatedMinutes: 4,
		publishedAt: '2026-04-05',
		keyVocabIds: ['分別', '確認', '相談', '習慣'],
		sentences: [
			{
				index: 0,
				jpRuby: '[日本]{にほん}に[来]{き}たばかりの[留学生]{りゅうがくせい}が[最初]{さいしょ}に[驚]{おどろ}くのは、ごみの[細]{こま}かいルールです。',
				viText: 'Điều đầu tiên khiến du học sinh vừa mới sang Nhật bất ngờ chính là quy định phân loại rác rất chi tiết.'
			},
			{
				index: 1,
				jpRuby: '[燃]{も}えるごみとペットボトルと[古]{ふる}い[紙]{かみ}は、[別々]{べつべつ}の[袋]{ふくろ}に[入]{い}れなければなりません。',
				viText: 'Rác cháy được, chai nhựa PET và giấy cũ bắt buộc phải bỏ vào các túi riêng biệt.'
			},
			{
				index: 2,
				jpRuby: '[出]{だ}す[曜日]{ようび}も[決]{き}まっているので、[朝]{あさ}[八時]{はちじ}までに[指定]{してい}の[場所]{ばしょ}へ[持]{も}って[行]{い}きます。',
				viText: 'Do ngày thu gom trong tuần cũng đã được ấn định nên bạn cần mang ra đúng điểm tập kết trước 8 giờ sáng.'
			},
			{
				index: 3,
				jpRuby: '[間]{ま}[違]{ちが}えないように、[市役所]{しやくしょ}でもらったカレンダーをよく[確認]{かくにん}しておきましょう。',
				viText: 'Để không bị nhầm lẫn, hãy kiểm tra thật kỹ tờ lịch thu gom nhận được ở tòa thị chính nhé.'
			},
			{
				index: 4,
				jpRuby: 'もし[分]{わ}け[方]{かた}がわからなかったら、[近所]{きんじょ}の[人]{ひと}や[先生]{せんせい}に[相談]{そうだん}すると[優]{やさ}しく[教]{おし}えてくれます。',
				viText: 'Nếu chưa rõ cách phân loại, khi trao đổi với hàng xóm hoặc thầy cô thì mọi người sẽ chỉ dẫn rất tận tình.'
			}
		]
	},
	{
		id: 'read-digital-library-n4',
		slug: 'thu-vien-so-mien-phi-cho-nguoi-hoc-tieng-nhat',
		difficultyTier: 'easy',
		jlptLevel: 'N4',
		categoryVi: 'Giáo dục',
		titleRuby: '[夜]{よる}でも[本]{ほん}が[読]{よ}めるデジタル[図書館]{としょかん}が[人気]{にんき}',
		titleVi: 'Thư viện số đọc sách ban đêm thu hút đông đảo người học',
		summaryVi:
			'Khám phá cách các thư viện thành phố tại Nhật mở dịch vụ mượn sách điện tử miễn phí có gắn sẵn Furigana và giọng đọc.',
		imageUrl: '/images/news/thu-vien-so-mien-phi-cho-nguoi-hoc-tieng-nhat.webp',
		imageAltVi:
			'Người học tiếng Nhật đeo tai nghe đọc sách điện tử có gắn Furigana từ thư viện số thành phố dưới ánh đèn bàn ấm áp buổi tối',
		imageCaptionJp:
			'写真：[夜]{よる}の[自宅]{じたく}でふりがなと[音声]{おんせい}つきのデジタル[図書]{としょ}を[楽]{たの}しむ[日本語]{にほんご}[学習者]{がくしゅうしゃ}',
		imageCaptionVi:
			'Ảnh: Người học tiếng Nhật thong thả đọc sách điện tử có sẵn Furigana và giọng đọc từ thư viện số ngay tại nhà vào buổi tối.',
		estimatedMinutes: 4,
		publishedAt: '2026-04-12',
		keyVocabIds: ['図書館', '便利', '習慣'],
		sentences: [
			{
				index: 0,
				jpRuby: '[最近]{さいきん}、スマートフォンやパソコンで[本]{ほん}を[借]{か}りられる[市立図書館]{しりつとしょかん}が[増]{ふ}えています。',
				viText: 'Gần đây, ngày càng có nhiều thư viện thành phố cho phép mượn sách ngay trên điện thoại thông minh và máy tính.'
			},
			{
				index: 1,
				jpRuby: '[仕事]{しごと}や[学校]{がっこう}で[忙]{いそが}しい[人]{ひと}でも、[夜遅]{よるおそ}く[家]{いえ}でゆっくり[読書]{どくしょ}ができるようになりました。',
				viText: 'Ngay cả những người bận rộn vì công việc hay trường lớp nay cũng đã có thể thong thả đọc sách tại nhà vào đêm muộn.'
			},
			{
				index: 2,
				jpRuby: '[特]{とく}に、ふりがなや[音声]{おんせい}がついている[本]{ほん}は、[日本語]{にほんご}を[勉強]{べんきょう}する[外国人]{がいこくじん}にとても[便利]{べんり}です。',
				viText: 'Đặc biệt, những cuốn sách có gắn sẵn Furigana và âm thanh vô cùng tiện lợi đối với người nước ngoài đang học tiếng Nhật.'
			},
			{
				index: 3,
				jpRuby: 'このサービスのおかげで、[毎日]{まいにち}[新]{あたら}しい[言葉]{ことば}や[漢字]{かんじ}を[楽]{たの}しく[覚]{おぼ}える[人]{ひと}が[多]{おお}くなっています。',
				viText: 'Nhờ có dịch vụ này mà ngày càng nhiều người ghi nhớ từ vựng và chữ Hán mới mỗi ngày một cách hứng thú.'
			}
		]
	},
	{
		id: 'read-ai-it-workplace-n3',
		slug: 'ung-dung-ai-trong-doanh-nghiep-cong-nghe-nhat-ban',
		difficultyTier: 'hard',
		jlptLevel: 'N3',
		categoryVi: 'Công nghệ & IT',
		titleRuby: '[日本]{にほん}のIT[企業]{きぎょう}で[広]{ひろ}がるAI[活用]{かつよう}と[情報確認]{じょうほうかくにん}の[重要性]{じゅうようせい}',
		titleVi: 'Xu hướng ứng dụng AI tại doanh nghiệp IT Nhật và tầm quan trọng của kiểm chứng thông tin',
		summaryVi:
			'Bài đọc trung cấp N3 luyện từ vựng chuyên ngành công sở – IT, kỹ năng kiểm chứng dữ liệu và các mẫu câu 〜に関して, 〜べきだ.',
		imageUrl: '/images/news/ung-dung-ai-trong-doanh-nghiep-cong-nghe-nhat-ban.webp',
		imageAltVi:
			'Kỹ sư IT và BrSE tại doanh nghiệp Nhật Bản đối chiếu kiểm chứng kỹ tài liệu do AI tổng hợp trước khi gửi đề xuất cho khách hàng',
		imageCaptionJp:
			'写真：[顧客]{こきゃく}への[提案]{ていあん}[前]{まえ}に、AIが[作成]{さくせい}した[技術]{ぎじゅつ}[資料]{しりょう}を[人間]{にんげん}の[目]{め}で[正確]{せいかく}に[確認]{かくにん}するエンジニアチーム',
		imageCaptionVi:
			'Ảnh: Đội ngũ kỹ sư trực tiếp rà soát và kiểm chứng độ chính xác của tài liệu kỹ thuật do AI hỗ trợ soạn thảo trước khi trình khách hàng.',
		estimatedMinutes: 6,
		publishedAt: '2026-04-18',
		keyVocabIds: ['企業', '正確', '確認', '効率'],
		sentences: [
			{
				index: 0,
				jpRuby: '[日本]{にほん}の[多]{おお}くのIT[企業]{きぎょう}では、[会議]{かいぎ}の[記録]{きろく}やプログラムの[調査]{ちょうさ}にAIを[使]{つか}うチームが[急増]{きゅうぞう}しているらしい。',
				viText: 'Nghe nói tại nhiều doanh nghiệp CNTT Nhật Bản, số lượng nhóm sử dụng AI để ghi biên bản họp và tra cứu lập trình đang tăng mạnh.'
			},
			{
				index: 1,
				jpRuby: '[資料]{しりょう}を[準備]{じゅんび}する[時間]{じかん}が[半分以下]{はんぶんいか}になったおかげで、エンジニアは[設計]{せっけい}に[集中]{しゅうちゅう}できるようになった。',
				viText: 'Nhờ thời gian chuẩn bị tài liệu giảm xuống dưới một nửa, các kỹ sư đã có thể tập trung sâu hơn vào việc thiết kế hệ thống.'
			},
			{
				index: 2,
				jpRuby: 'しかし、AIが[作]{つく}った[文章]{ぶんしょう}の[中]{なか}には、[事実]{じじつ}と[違]{ちが}う[情報]{じょうほう}が[含]{ふく}まれていることもある。',
				viText: 'Tuy nhiên, trong văn bản do AI tạo ra đôi khi vẫn lẫn những thông tin sai lệch so với thực tế.'
			},
			{
				index: 3,
				jpRuby: 'そのため、[顧客]{こきゃく}に[提案]{ていあん}する[前]{まえ}に、[必]{かなら}ず[人間]{にんげん}の[目]{め}で[内容]{ないよう}を[正確]{せいかく}に[確認]{かくにん}するべきだ。',
				viText: 'Chính vì vậy, trước khi đề xuất tới khách hàng, con người đương nhiên phải trực tiếp kiểm chứng lại nội dung cho thật chính xác.'
			},
			{
				index: 4,
				jpRuby: '[技術]{ぎじゅつ}がどれほど[進歩]{しんぽ}しても、[相手]{あいて}が[納得]{なっとく}できるように[丁寧]{ていねい}に[説明]{せつめい}する[力]{ちから}はこれからも[大切]{たいせつ}であり[続]{つづ}けるだろう。',
				viText: 'Cho dù công nghệ tiến bộ đến đâu, năng lực giải thích tận tình để đối tác thấu hiểu và đồng thuận chắc chắn vẫn luôn giữ vai trò cốt lõi.'
			}
		]
	},
	{
		id: 'read-hourensou-business-n2',
		slug: 'nghe-thuat-giao-tiep-hou-ren-sou-noi-cong-so-nhat',
		difficultyTier: 'hard',
		jlptLevel: 'N2',
		categoryVi: 'Xã hội',
		titleRuby: '[信頼]{しんらい}を[築]{きず}く「[報連相]{ほうれんそう}」——[問題]{もんだい}が[起]{お}きたときこそ[早]{はや}めの[相談]{そうだん}を',
		titleVi: 'Xây dựng chữ Tín qua quy tắc Hou-Ren-Sou: Càng gặp sự cố càng phải trao đổi sớm',
		summaryVi:
			'Bài đọc N2 phân tích sâu văn hóa Báo cáo – Liên lạc – Thảo luận (報・連・相) trong môi trường làm việc chuyên nghiệp tại Nhật Bản.',
		imageUrl: '/images/news/nghe-thuat-giao-tiep-hou-ren-sou-noi-cong-so-nhat.webp',
		imageAltVi:
			'Nhân viên trẻ chủ động báo cáo sớm tiến độ dự án và tham vấn ý kiến người quản lý tại văn phòng Nhật Bản theo nguyên tắc Hou-Ren-Sou',
		imageCaptionJp:
			'写真：[予定]{よてい}の[遅]{おく}れに[気]{き}づいた[段階]{だんかい}で[上司]{じょうし}へ[早]{はや}めに[現状]{げんじょう}を[報告]{ほうこく}・[相談]{そうだん}する[職場]{しょくば}の[様子]{ようす}',
		imageCaptionVi:
			'Ảnh: Nhân viên chủ động báo cáo hiện trạng và trao đổi sớm với cấp trên ngay khi phát hiện nguy cơ chậm tiến độ theo văn hóa Hou-Ren-Sou.',
		estimatedMinutes: 7,
		publishedAt: '2026-04-22',
		keyVocabIds: ['報告', '連絡', '相談', '信頼', '習慣'],
		sentences: [
			{
				index: 0,
				jpRuby: '[日本]{にほん}の[職場]{しょくば}において、「[報告]{ほうこく}・[連絡]{れんらく}・[相談]{そうだん}」はチーム[全体]{ぜんたい}の[仕事]{しごと}を[円滑]{えんかつ}に[進]{すす}めるための[基本]{きほん}とされている。',
				viText: "Tại môi trường công sở Nhật Bản, 'Báo cáo – Liên lạc – Thảo luận' được xem là nền tảng cốt lõi giúp công việc của cả tập thể vận hành trôi chảy."
			},
			{
				index: 1,
				jpRuby: '[計画]{けいかく}どおりに[進]{すす}んでいるときは[誰]{だれ}でも[報告]{ほうこく}しやすいが、[予定]{よてい}より[遅]{おく}れているときに[黙]{だま}ってしまう[人]{ひと}は[少]{すく}なくない。',
				viText: 'Khi mọi việc tiến triển đúng kế hoạch thì ai cũng dễ báo cáo, nhưng không ít người lại im lặng chịu đựng khi tiến độ bị chậm hơn dự kiến.'
			},
			{
				index: 2,
				jpRuby: '[自分]{じぶん}だけで[解決]{かいけつ}しようとしたのに、かえって[問題]{もんだい}が[複雑]{ふくざつ}になってしまったケースも[多]{おお}い。',
				viText: 'Có rất nhiều trường hợp mặc dù cá nhân cố tự mình giải quyết, thế mà ngược lại càng khiến sự cố trở nên phức tạp hơn.'
			},
			{
				index: 3,
				jpRuby: 'トラブルに[関]{かん}しては、[原因]{げんいん}がすべてわかる[前]{まえ}であっても、まず[現状]{げんじょう}の[事実]{じじつ}を[正確]{せいかく}に[上司]{じょうし}へ[伝]{つた}えることが[求]{もと}められる。',
				viText: 'Liên quan đến sự cố phát sinh, ngay cả khi chưa rõ toàn bộ nguyên nhân, điều được đòi hỏi trước tiên là truyền đạt chính xác hiện trạng thực tế cho cấp trên.'
			},
			{
				index: 4,
				jpRuby: '[早]{はや}めに[相談]{そうだん}する[習慣]{しゅうかん}を[身]{み}につければ、[精神的]{せいしんてき}な[負担]{ふたん}も[軽]{かる}くなり、[周囲]{しゅうい}からの[信頼]{しんらい}もいっそう[深]{ふか}まるに[違]{ちが}いない。',
				viText: 'Chỉ cần rèn luyện thói quen trao đổi sớm, gánh nặng tinh thần sẽ nhẹ đi và sự tin cậy từ đồng nghiệp xung quanh chắc chắn càng thêm bền chặt.'
			}
		]
	}
];

function extractArticlesFromJson(payload: unknown): ReadingArticle[] | null {
	if (Array.isArray(payload)) {
		return payload as ReadingArticle[];
	}
	if (payload && typeof payload === 'object') {
		const record = payload as Record<string, unknown>;
		if (Array.isArray(record.items)) return record.items as ReadingArticle[];
		if (Array.isArray(record.articles)) return record.articles as ReadingArticle[];
	}
	return null;
}

function shouldPreferLiveReadingApi(): boolean {
	if (isStaticOnlyHost()) return false;
	return (
		getApiOrigin() !== '' ||
		untrack(() => authStore.status !== 'initializing' && authStore.mode === 'cloud_api')
	);
}

/**
 * Xác định các bài mẫu miễn phí (3 bài Dễ đầu tiên + 2 bài Khó đầu tiên) khi bật chế độ thu phí.
 */
export function getFreeSampleReadingSlugs(articles: readonly ReadingArticle[]): Set<string> {
	const freeSlugs = new Set<string>();
	let easyCount = 0;
	let hardCount = 0;
	for (const a of articles) {
		const isEasy = a.difficultyTier === 'easy' || a.jlptLevel === 'N5' || a.jlptLevel === 'N4';
		if (isEasy && easyCount < 3) {
			freeSlugs.add(a.slug);
			easyCount += 1;
		} else if (!isEasy && hardCount < 2) {
			freeSlugs.add(a.slug);
			hardCount += 1;
		}
	}
	return freeSlugs;
}

/**
 * Tải danh sách bài đọc từ Go API `GET /api/v1/dict/reading` qua `buildApiUrl()`
 * (ưu tiên dữ liệu live API khi khả dụng, fallback mượt về kho bài cục bộ khi offline / static host).
 */
export async function fetchReadingArticles(
	fetchFn: typeof fetch = fetch,
	signal?: AbortSignal
): Promise<ReadingArticle[]> {
	if (isStaticOnlyHost()) {
		return FALLBACK_READING_ARTICLES;
	}

	try {
		const res = await fetchFn(buildApiUrl('/api/v1/dict/reading'), {
			method: 'GET',
			headers: { Accept: 'application/json' },
			signal
		});
		if (!res.ok) {
			await res.body?.cancel().catch(() => {});
			return FALLBACK_READING_ARTICLES;
		}
		const json: unknown = await res.json();
		const remoteList = extractArticlesFromJson(json);
		if (!remoteList || remoteList.length === 0) return FALLBACK_READING_ARTICLES;

		const seenSlugs = new Set<string>();
		const merged: ReadingArticle[] = [];
		for (const item of remoteList) {
			if (item && item.slug && !seenSlugs.has(item.slug)) {
				seenSlugs.add(item.slug);
				merged.push(item);
			}
		}
		for (const localItem of FALLBACK_READING_ARTICLES) {
			if (!seenSlugs.has(localItem.slug)) {
				seenSlugs.add(localItem.slug);
				merged.push(localItem);
			}
		}
		return merged;
	} catch {
		return FALLBACK_READING_ARTICLES;
	}
}

async function fetchRemoteReadingArticle(
	slug: string,
	fetchFn: typeof fetch,
	signal?: AbortSignal
): Promise<ReadingArticle | null> {
	try {
		const res = await fetchFn(buildApiUrl(`/api/v1/dict/reading/${encodeURIComponent(slug)}`), {
			method: 'GET',
			headers: { Accept: 'application/json' },
			signal
		});
		if (!res.ok) {
			await res.body?.cancel().catch(() => {});
			return null;
		}
		const json: unknown = await res.json();
		if (json && typeof json === 'object') {
			const rec = json as Record<string, unknown>;
			if (typeof rec.slug === 'string' && Array.isArray(rec.sentences)) {
				return json as ReadingArticle;
			}
			if (rec.article && typeof rec.article === 'object') {
				return rec.article as ReadingArticle;
			}
			if (rec.item && typeof rec.item === 'object') {
				return rec.item as ReadingArticle;
			}
		}
	} catch {
		// Offline / SSR fallback
	}
	return null;
}

/**
 * Tải chi tiết 1 bài báo qua `buildApiUrl('/api/v1/dict/reading/{slug}')`.
 * Khi `cloud_api` sẵn sàng, ưu tiên gọi live API trước rồi fallback về kho cục bộ nếu mất mạng.
 * Trên static host / local_vault, trả về bài cục bộ 0ms không bắn 404 thừa.
 */
export async function fetchReadingArticleBySlug(
	slug: string,
	fetchFn: typeof fetch = fetch,
	signal?: AbortSignal
): Promise<ReadingArticle | null> {
	const localMatch = FALLBACK_READING_ARTICLES.find((a) => a.slug === slug) ?? null;

	if (shouldPreferLiveReadingApi()) {
		const remote = await fetchRemoteReadingArticle(slug, fetchFn, signal);
		return remote ?? localMatch;
	}

	if (localMatch) {
		return localMatch;
	}

	if (isStaticOnlyHost()) {
		return null;
	}

	return fetchRemoteReadingArticle(slug, fetchFn, signal);
}

/**
 * Lấy danh sách từ vựng trọng tâm của một bài đọc (kết hợp `keyVocabIds` và các từ `[漢字]{ふりがな}` xuất hiện trong bài).
 */
export function resolveArticleKeyVocab(article: ReadingArticle): ArticleVocabItem[] {
	const result: ArticleVocabItem[] = [];
	const seen = new Set<string>();

	for (const key of article.keyVocabIds ?? []) {
		const cleanKey = key.replace(/^vocab:/, '');
		const hit = ARTICLE_VOCAB_GLOSSARY[cleanKey];
		if (hit && !seen.has(hit.headword)) {
			seen.add(hit.headword);
			result.push(hit);
		}
	}

	for (let sIdx = 0; sIdx < article.sentences.length; sIdx++) {
		const sentence = article.sentences[sIdx];
		const segs =
			sentence.rubySegments && sentence.rubySegments.length > 0
				? sentence.rubySegments
				: parseArticleRubySegments(sentence.jpRuby);
		for (const seg of segs) {
			if (!seg.f || seg.t.length < 2 || seen.has(seg.t)) continue;
			const known = ARTICLE_VOCAB_GLOSSARY[seg.t];
			if (known) {
				seen.add(known.headword);
				result.push(known);
			} else if (result.length < 10) {
				seen.add(seg.t);
				result.push({
					id: `vocab:${seg.t}`,
					headword: seg.t,
					reading: seg.f,
					meaningVi: `Từ xuất hiện trong câu ${sIdx + 1}: "${sentence.viText}"`,
					jlptLevel: article.jlptLevel
				});
			}
		}
	}

	return result;
}
