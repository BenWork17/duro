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
 * Finite-State Scanner O(n) tách chuỗi ký pháp `[漢字]{ふりがな}` sang mảng `RubySegment[]`.
 * Tuyệt đối không dùng RegExp backtracking và không dùng `{@html}` (0% XSS).
 */
export function parseArticleRubySegments(raw: string): RubySegment[] {
	const segments: RubySegment[] = [];
	const len = raw.length;
	let i = 0;
	let plainStart = 0;

	const flushPlain = (end: number) => {
		if (end > plainStart) {
			const text = raw.slice(plainStart, end);
			if (text) segments.push({ t: text });
		}
	};

	while (i < len) {
		if (raw.charCodeAt(i) !== 91 /* '[' */) {
			i++;
			continue;
		}
		const closeBracket = raw.indexOf(']', i + 1);
		if (closeBracket === -1) {
			flushPlain(i);
			const rest = raw.slice(i + 1);
			if (rest) segments.push({ t: rest });
			return segments;
		}

		const base = raw.slice(i + 1, closeBracket);
		if (closeBracket + 1 < len && raw.charCodeAt(closeBracket + 1) === 123 /* '{' */) {
			const closeBrace = raw.indexOf('}', closeBracket + 2);
			flushPlain(i);
			if (closeBrace === -1) {
				if (base) segments.push({ t: base });
				return segments;
			}
			const furi = raw.slice(closeBracket + 2, closeBrace).trim();
			segments.push(furi ? { t: base, f: furi } : { t: base });
			i = closeBrace + 1;
			plainStart = i;
			continue;
		}
		i = closeBracket + 1;
	}

	flushPlain(len);
	return segments;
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
 * Lớp màu Badge cấp độ JLPT đồng bộ 100% với DESIGN_SYSTEM.md (tương phản chuẩn WCAG AA/AAA).
 */
export function getJlptBadgeStyle(level: string): string {
	switch (level.toUpperCase()) {
		case 'N5':
			return 'bg-[var(--color-jlpt-n5-bg)] text-[var(--color-jlpt-n5-fg)] border-[#BBF7D0]';
		case 'N4':
			return 'bg-[var(--color-jlpt-n4-bg)] text-[var(--color-jlpt-n4-fg)] border-[#BAE6FD]';
		case 'N3':
			return 'bg-[var(--color-jlpt-n3-bg)] text-[#1C1917] border-[#F5B800]';
		case 'N2':
			return 'bg-[var(--color-jlpt-n2-bg)] text-[var(--color-jlpt-n2-fg)] border-[#FED7AA]';
		case 'N1':
			return 'bg-[var(--color-jlpt-n1-bg)] text-[var(--color-jlpt-n1-fg)] border-[#FECACA]';
		default:
			return 'bg-bg-yellow-soft text-[#1C1917] border-brand-yellow';
	}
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
	}
};

/**
 * Bộ bài báo biên soạn gốc 100% "Duro Easy News" (N5–N4) & "Duro Hard News" (N3–N1)
 * sạch bản quyền tuyệt đối, phục vụ SSR tức thì và chế độ Offline Local-First.
 */
export const FALLBACK_READING_ARTICLES: ReadingArticle[] = [
	{
		id: 'duro-news-01',
		slug: 'duro-easy-sakura-spring-n5',
		difficultyTier: 'easy',
		jlptLevel: 'N5',
		categoryVi: 'Đời sống Nhật Bản',
		titleRuby: '[東京]{とうきょう}の[公園]{こうえん}でお[花見]{はなみ}の[季節]{きせつ}が[始]{はじ}まりました',
		titleVi: 'Mùa ngắm hoa anh đào đã bắt đầu tại các công viên ở Tokyo',
		summaryVi:
			'Bài đọc Duro Easy News cấp độ N5 về không khí mùa xuân ấm áp, thưởng thức cơm hộp bento và chụp ảnh dưới tán hoa anh đào.',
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
		categoryVi: 'Giao thông & An toàn',
		titleRuby: '[自転車]{じてんしゃ}に[乗]{の}るときの[安全]{あんぜん}ルールを[確認]{かくにん}しましょう',
		titleVi: 'Cùng kiểm tra lại các quy tắc an toàn khi đi xe đạp tại Nhật Bản',
		summaryVi:
			'Bài đọc Duro Easy News cấp độ N4 tổng hợp những lưu ý giao thông quan trọng hằng ngày dành cho du học sinh và người đi làm bằng xe đạp.',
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
		categoryVi: 'Môi trường & Đời sống',
		titleRuby: '[買]{か}い[物]{もの}にマイバッグを[持]{も}っていく[習慣]{しゅうかん}が[広]{ひろ}がっています',
		titleVi: 'Thói quen mang theo túi cá nhân khi đi mua sắm ngày càng lan rộng',
		summaryVi:
			'Bài đọc Duro Easy News N4 giúp luyện mẫu câu mục đích 〜ために và từ vựng đời sống siêu thị, bảo vệ môi trường.',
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
		categoryVi: 'Công nghệ & Việc làm',
		titleRuby: '[日本]{にほん}のＩＴ[企業]{きぎょう}におけるハイブリッド[勤務]{きんむ}と[働]{はたら}き[方]{かた}の[変化]{へんか}',
		titleVi: 'Chế độ làm việc kết hợp (Hybrid Work) và sự thay đổi cách làm việc tại các doanh nghiệp IT Nhật Bản',
		summaryVi:
			'Bài báo Duro Hard News cấp độ N3 phân tích cách các kỹ sư phần mềm kết hợp làm việc tại nhà và lên văn phòng để nâng cao hiệu suất.',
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
		categoryVi: 'Giáo dục & Ngôn ngữ',
		titleRuby: 'ＡＩ[翻訳]{ほんやく}[時代]{じだい}における[外国語]{がいこくご}[学習]{がくしゅう}の[本質的]{ほんしつてき}な[価値]{かち}',
		titleVi: 'Giá trị cốt lõi của việc học ngoại ngữ trong kỷ nguyên dịch thuật AI',
		summaryVi:
			'Bài bình luận chuyên sâu Duro Hard News cấp độ N2 về tầm quan trọng của việc thấu hiểu ngữ cảnh văn hóa, kính ngữ và xây dựng lòng tin trực tiếp.',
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
		categoryVi: 'Kinh tế & Xã hội',
		titleRuby: '[少子高齢化]{しょうしこうれいか}に[伴]{ともな}う[介護]{かいご}ロボット[導入]{どうにゅう}の[展望]{てんぼう}と[課題]{かだい}',
		titleVi: 'Triển vọng và thách thức trong việc triển khai robot điều dưỡng trước bối cảnh già hóa dân số',
		summaryVi:
			'Bài đọc học thuật Duro Hard News cấp độ N1 luyện cấu trúc văn viết trang trọng (〜に伴って, 〜といえども, 不可欠) thường gặp trong Dokkai N1.',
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

/**
 * Tải danh sách bài đọc từ Go API `GET /api/v1/dict/reading` và hợp nhất mượt với kho bài gốc cục bộ.
 */
export async function fetchReadingArticles(
	fetchFn: typeof fetch = fetch,
	signal?: AbortSignal
): Promise<ReadingArticle[]> {
	try {
		const res = await fetchFn('/api/v1/dict/reading', {
			method: 'GET',
			headers: { Accept: 'application/json' },
			signal
		});
		if (!res.ok) return FALLBACK_READING_ARTICLES;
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

/**
 * Tải chi tiết 1 bài báo từ Go API `GET /api/v1/dict/reading/{slug}` kèm fallback cục bộ tức thì.
 */
export async function fetchReadingArticleBySlug(
	slug: string,
	fetchFn: typeof fetch = fetch,
	signal?: AbortSignal
): Promise<ReadingArticle | null> {
	try {
		const res = await fetchFn(`/api/v1/dict/reading/${encodeURIComponent(slug)}`, {
			method: 'GET',
			headers: { Accept: 'application/json' },
			signal
		});
		if (res.ok) {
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
		}
	} catch {
		// Offline / SSR fallback
	}
	return FALLBACK_READING_ARTICLES.find((a) => a.slug === slug) ?? null;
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

	for (const sentence of article.sentences) {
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
					meaningVi: `Từ xuất hiện trong câu ${sentence.index + 1}: "${sentence.viText}"`,
					jlptLevel: article.jlptLevel
				});
			}
		}
	}

	return result;
}
