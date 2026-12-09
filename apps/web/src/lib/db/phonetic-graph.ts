import type { GrammarContrastCluster, JlptLevel } from '$types/contracts';
import type { KnowledgeItemType } from './schema';

// =============================================================================
// 1. Sino-Vietnamese (Hán Việt) <-> Onyomi (音読み) Conversion Rules Engine
// =============================================================================

export interface SinoVietConversionRule {
	id: string;
	category: 'rime' | 'initial';
	sinoPatternVi: string;
	onyomiPatternJp: string;
	shortFormula: string;
	confidencePct: number;
	explanationVi: string;
	examples: Array<{
		kanji: string;
		sinoVi: string;
		onyomi: string;
		sampleWordRuby: string;
		sampleMeaningVi: string;
	}>;
}

export const SINO_VIET_PHONETIC_RULES: readonly SinoVietConversionRule[] = [
	{
		id: 'rime_ng_nh',
		category: 'rime',
		sinoPatternVi: 'Đuôi -NG / -NH',
		onyomiPatternJp: 'Trường âm -Ō (おう/こう/どう) hoặc -EI (せい/けい/めい)',
		shortFormula: '-NG / -NH  →  Trường âm (-おう / -えい)',
		confidencePct: 89,
		explanationVi:
			'Âm mũi ngạc mềm cuối từ Hán Việt (-ng, -nh) chuyển gần như nhất quán sang nguyên âm kéo dài trong âm On. Vần -ANH/-INH thường ra -EI (セイ/メイ); vần -ÔNG/-ƯƠNG/-ĂNG thường ra -Ō (コウ/ドウ).',
		examples: [
			{
				kanji: '青 / 精 / 晴',
				sinoVi: 'THANH / TINH / TÌNH',
				onyomi: 'セイ (sei)',
				sampleWordRuby: '[晴天]{せいてん}・[精神]{せいしん}',
				sampleMeaningVi: 'Trời nắng đẹp · Tinh thần'
			},
			{
				kanji: '同 / 働',
				sinoVi: 'ĐỒNG / ĐỘNG',
				onyomi: 'ドウ (dō)',
				sampleWordRuby: '[同時]{どうじ}・[労働]{ろうどう}',
				sampleMeaningVi: 'Đồng thời · Lao động'
			},
			{
				kanji: '明 / 命',
				sinoVi: 'MINH / MỆNH',
				onyomi: 'メイ (mei)',
				sampleWordRuby: '[説明]{せつめい}・[生命]{せいめい}',
				sampleMeaningVi: 'Giải thích · Sinh mệnh'
			}
		]
	},
	{
		id: 'rime_t',
		category: 'rime',
		sinoPatternVi: 'Đuôi -T',
		onyomiPatternJp: 'Âm cuối -TSU (つ) hoặc -CHI (ち) · ghép từ biến thành っ',
		shortFormula: '-T  →  -つ / -ち (dễ biến thành âm ngắt っ)',
		confidencePct: 94,
		explanationVi:
			'Âm tắc đầu lưỡi -t cổ được tiếng Nhật giữ bằng âm tiết mở つ hoặc ち. Khi đứng trước phụ âm vô thanh (k, s, t, h->p), つ/ち rút gọn thành âm ngắt っ!',
		examples: [
			{
				kanji: '発',
				sinoVi: 'PHÁT',
				onyomi: 'ハツ (hatsu)',
				sampleWordRuby: '[出発]{しゅっぱつ}',
				sampleMeaningVi: 'Xuất phát (しゅつ + はつ → しゅっぱつ)'
			},
			{
				kanji: '一 / 日',
				sinoVi: 'NHẤT / NHẬT',
				onyomi: 'イチ / ニチ',
				sampleWordRuby: '[一日]{いちにち}',
				sampleMeaningVi: 'Một ngày'
			},
			{
				kanji: '失 / 室',
				sinoVi: 'THẤT',
				onyomi: 'シツ (shitsu)',
				sampleWordRuby: '[失敗]{しっぱい}・[教室]{きょうしつ}',
				sampleMeaningVi: 'Thất bại · Phòng học'
			}
		]
	},
	{
		id: 'rime_c_ch',
		category: 'rime',
		sinoPatternVi: 'Đuôi -C / -CH',
		onyomiPatternJp: 'Âm cuối -KU (く) hoặc -KI (き) · ghép từ dễ biến thành っ',
		shortFormula: '-C / -CH  →  -く / -き (ghép k/s/t/p biến thành っ)',
		confidencePct: 93,
		explanationVi:
			'Âm tắc gốc lưỡi -c và -ch trong Hán Việt chuyển thành -ku (く) hoặc -ki (き). Đặc biệt hữu ích để đoán ngay khi nào từ ghép có âm ngắt っ (như 学校 がっこう).',
		examples: [
			{
				kanji: '学',
				sinoVi: 'HỌC',
				onyomi: 'ガク (gaku)',
				sampleWordRuby: '[学校]{がっこう}',
				sampleMeaningVi: 'Trường học (がく + こう → がっこう)'
			},
			{
				kanji: '的 / 席',
				sinoVi: 'ĐÍCH / TỊCH',
				onyomi: 'テキ / セキ',
				sampleWordRuby: '[目的]{もくてき}・[出席]{しゅっせき}',
				sampleMeaningVi: 'Mục đích · Tham dự'
			},
			{
				kanji: '目 / 読',
				sinoVi: 'MỤC / ĐỘC',
				onyomi: 'モク / ドク',
				sampleWordRuby: '[読書]{どくしょ}',
				sampleMeaningVi: 'Đọc sách'
			}
		]
	},
	{
		id: 'rime_m_n',
		category: 'rime',
		sinoPatternVi: 'Đuôi -M / -N',
		onyomiPatternJp: 'Âm mũi -N (ん) 100% nhất quán',
		shortFormula: '-M / -N  →  -ん (-n)',
		confidencePct: 99,
		explanationVi:
			'Tiếng Nhật hiện đại gộp cả âm cuối -m và -n thời trung đại thành duy nhất chữ ん. Hễ âm Hán Việt kết thúc bằng M hoặc N thì âm On chắc chắn kết thúc bằng ん!',
		examples: [
			{
				kanji: '心 / 新',
				sinoVi: 'TÂM / TÂN',
				onyomi: 'シン (shin)',
				sampleWordRuby: '[安心]{あんしん}・[新聞]{しんぶん}',
				sampleMeaningVi: 'An tâm · Báo chí'
			},
			{
				kanji: '安 / 案',
				sinoVi: 'AN / ÁN',
				onyomi: 'アン (an)',
				sampleWordRuby: '[案内]{あんない}',
				sampleMeaningVi: 'Hướng dẫn'
			},
			{
				kanji: '本 / 反',
				sinoVi: 'BẢN / PHẢN',
				onyomi: 'ホン / ハン',
				sampleWordRuby: '[基本]{きほん}・[反対]{はんたい}',
				sampleMeaningVi: 'Cơ bản · Phản đối'
			}
		]
	},
	{
		id: 'rime_p',
		category: 'rime',
		sinoPatternVi: 'Đuôi -P',
		onyomiPatternJp: 'Trường âm -Ō (ごう/ぎょう) hoặc -YŪ (しゅう/にゅう/きゅう)',
		shortFormula: '-P  →  Trường âm (-おう / -ゅう)',
		confidencePct: 86,
		explanationVi:
			'Âm nhập -p cổ từng biến thành -fu (ふ) trong tiếng Nhật cổ rồi đọc lướt thành trường âm -ō hoặc -yū. Biết quy tắc này không bao giờ nhầm chữ HỢP/TẬP có đuôi つ hay く.',
		examples: [
			{
				kanji: '合 / 業',
				sinoVi: 'HỢP / NGHIỆP',
				onyomi: 'ゴウ / ギョウ',
				sampleWordRuby: '[合格]{ごうかく}・[授業]{じゅぎょう}',
				sampleMeaningVi: 'Thi đỗ · Giờ học'
			},
			{
				kanji: '習 / 入 / 急',
				sinoVi: 'TẬP / NHẬP / CẤP',
				onyomi: 'シュウ / ニュウ / キュウ',
				sampleWordRuby: '[練習]{れんしゅう}・[輸入]{ゆにゅう}',
				sampleMeaningVi: 'Luyện tập · Nhập khẩu'
			}
		]
	},
	{
		id: 'initial_consonants',
		category: 'initial',
		sinoPatternVi: 'Phụ âm đầu Hán Việt',
		onyomiPatternJp: 'K/Kh→か · G/Ng→が · T/Th/S→さ/た · B/Ph→は/ば · M→ま · L→ら',
		shortFormula: 'Phụ âm đầu  →  Hàng Kana tương ứng',
		confidencePct: 85,
		explanationVi:
			'Kết hợp Phụ âm đầu + Quy tắc Âm đuôi giúp người Việt nhẩm trúng âm On của 80% chữ Hán N3–N1 ngay lần đầu nhìn thấy Hán Việt!',
		examples: [
			{
				kanji: '勉 / 強',
				sinoVi: 'MIỄN / CƯỜNG',
				onyomi: 'ベン / キョウ',
				sampleWordRuby: '[勉強]{べんきょう}',
				sampleMeaningVi: 'M/B → べ + -N → ん = ベン; C/K → き + -NG → ょう = キョウ'
			},
			{
				kanji: '旅 / 料',
				sinoVi: 'LỮ / LIỆU',
				onyomi: 'リョ / リョウ',
				sampleWordRuby: '[旅行]{りょこう}・[料理]{りょうり}',
				sampleMeaningVi: 'L → Hàng ら (R): Du lịch · Nấu ăn'
			}
		]
	}
];

export interface SinoVietAnalysisResult {
	normalizedSyllable: string;
	initialHintVi: string;
	rimeRule: SinoVietConversionRule | null;
	predictedOnyomiHint: string;
}

function stripVietnameseDiacritics(input: string): string {
	return input
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/đ/g, 'd')
		.replace(/Đ/g, 'D')
		.toUpperCase()
		.trim();
}

/**
 * Predict Onyomi family & phonetic conversion rule from any Vietnamese Sino-Viet syllable (e.g. "THANH", "HỌC", "PHÁT", "TÂM").
 */
export function analyzeSinoVietToOnyomi(sinoViRaw: string): SinoVietAnalysisResult {
	const firstToken = sinoViRaw.trim().split(/[\s,;/]+/)[0] ?? '';
	const folded = stripVietnameseDiacritics(firstToken);
	if (!folded) {
		return {
			normalizedSyllable: '',
			initialHintVi: 'Nhập 1 âm Hán Việt (VD: THANH, HỌC, PHÁT, TÂM, ĐỒNG)',
			rimeRule: null,
			predictedOnyomiHint: '—'
		};
	}

	let initialKana = 'Hàng nguyên âm / か・さ';
	if (/^(KH|K|C|Q)/.test(folded)) initialKana = 'Hàng か (K: か・き・く・け・こ)';
	else if (/^(NGH|NG|G)/.test(folded)) initialKana = 'Hàng が (G: が・ぎ・ぐ・げ・ご)';
	else if (/^(TH|TR|T|X|S)/.test(folded)) initialKana = 'Hàng さ / た (S/T: さ・し・せ・そ / た・ち・つ)';
	else if (/^(PH|B)/.test(folded)) initialKana = 'Hàng は / ば (H/B: は・ひ・ふ・へ・ほ / ば・び・ぶ)';
	else if (/^M/.test(folded)) initialKana = 'Hàng ま / ば (M/B: ま・み・む・め・も)';
	else if (/^(NH|N)/.test(folded)) initialKana = 'Hàng な / じ (N/J: な・に・ぬ / じ・にん)';
	else if (/^L/.test(folded)) initialKana = 'Hàng ら (R: ら・り・る・れ・ろ)';
	else if (/^H/.test(folded)) initialKana = 'Hàng か / が / わ (K/G/W: HỌC→ガク, HÒA→ワ)';
	else if (/^D/.test(folded)) initialKana = 'Hàng だ / ど / よう (D/Y: ĐỒNG→ドウ, DƯƠNG→ヨウ)';
	else if (/^V/.test(folded)) initialKana = 'Hàng ぶ / む / う (B/M/U: VĂN→ブン, VÔ→ム)';

	let rimeId: string | null = null;
	let rimeEnding = 'Nguyên âm mở / bán nguyên âm';
	if (/(NG|NH)$/.test(folded)) {
		rimeId = 'rime_ng_nh';
		rimeEnding = /(ANH|INH|ENH)$/.test(folded)
			? 'Trường âm -EI (-えい, VD: セイ / ケイ / メイ)'
			: 'Trường âm -Ō (-おう / -ょう, VD: コウ / ドウ / キョウ)';
	} else if (/T$/.test(folded)) {
		rimeId = 'rime_t';
		rimeEnding = 'Đuôi -TSU (つ) hoặc -CHI (ち)';
	} else if (/(CH|C)$/.test(folded)) {
		rimeId = 'rime_c_ch';
		rimeEnding = /CH$/.test(folded) ? 'Đuôi -KI (き) hoặc -KU (く)' : 'Đuôi -KU (く) hoặc -KI (き)';
	} else if (/(M|N)$/.test(folded)) {
		rimeId = 'rime_m_n';
		rimeEnding = 'Đuôi âm mũi -N (ん) 100%';
	} else if (/P$/.test(folded)) {
		rimeId = 'rime_p';
		rimeEnding = 'Trường âm -Ō (-おう) hoặc -YŪ (-ゅう)';
	}

	const rimeRule = rimeId
		? (SINO_VIET_PHONETIC_RULES.find((r) => r.id === rimeId) ?? null)
		: null;

	return {
		normalizedSyllable: firstToken.toUpperCase(),
		initialHintVi: initialKana,
		rimeRule,
		predictedOnyomiHint: `${initialKana}  +  ${rimeEnding}`
	};
}

// =============================================================================
// 2. Phonetic Series Clusters (Thanh phù) & Semantic Radical Clusters (Bộ thủ)
// =============================================================================

export interface PhoneticKanjiMember {
	kanji: string;
	radical: string;
	radicalMeaningVi: string;
	sinoVi: string;
	onyomi: string;
	kunyomi?: string;
	meaningVi: string;
	jlptLevel: JlptLevel;
	regularity: 'exact' | 'close';
	coreWords: Array<{
		word: string;
		reading: string;
		ruby: string;
		meaningVi: string;
	}>;
}

export interface PhoneticSeriesCluster {
	clusterId: string;
	phoneticRoot: string;
	rootSinoVi: string;
	primaryOnyomi: string;
	secondaryOnyomi?: string;
	ruleBadgeVi: string;
	ruleSummaryVi: string;
	members: PhoneticKanjiMember[];
}

export const PHONETIC_SERIES_CLUSTERS: readonly PhoneticSeriesCluster[] = [
	{
		clusterId: 'phon_sei_ao_青',
		phoneticRoot: '青',
		rootSinoVi: 'THANH',
		primaryOnyomi: 'セイ',
		secondaryOnyomi: 'ショウ / ジョウ',
		ruleBadgeVi: 'Vần -ANH / -INH → Trường âm セイ (SEI)',
		ruleSummaryVi: 'Họ chữ Hình thanh kinh điển nhất tiếng Nhật: chữ gốc 青 (THANH) truyền âm On セイ cho toàn bộ anh em có đuôi -ANH/-INH, chỉ đổi Bộ thủ bên trái để phân nhánh ý nghĩa!',
		members: [
			{
				kanji: '青',
				radical: '青',
				radicalMeaningVi: 'Màu xanh cây cỏ',
				sinoVi: 'THANH',
				onyomi: 'セイ・ショウ',
				kunyomi: 'あお',
				meaningVi: 'Màu xanh, tuổi trẻ',
				jlptLevel: 'N5',
				regularity: 'exact',
				coreWords: [
					{ word: '青年', reading: 'せいねん', ruby: '[青年]{せいねん}', meaningVi: 'Thanh niên' },
					{ word: '青い', reading: 'あおい', ruby: '[青]{あお}い', meaningVi: 'Màu xanh' }
				]
			},
			{
				kanji: '清',
				radical: '氵',
				radicalMeaningVi: 'Bộ Thủy (Nước)',
				sinoVi: 'THANH',
				onyomi: 'セイ',
				kunyomi: 'きよ.い',
				meaningVi: 'Trong sạch, thanh khiết',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '清潔', reading: 'せいけつ', ruby: '[清潔]{せいけつ}', meaningVi: 'Sạch sẽ, vệ sinh' }
				]
			},
			{
				kanji: '晴',
				radical: '日',
				radicalMeaningVi: 'Bộ Nhật (Mặt trời)',
				sinoVi: 'TÌNH',
				onyomi: 'セイ',
				kunyomi: 'は.れる',
				meaningVi: 'Trời nắng quang đãng',
				jlptLevel: 'N4',
				regularity: 'exact',
				coreWords: [
					{ word: '晴天', reading: 'せいてん', ruby: '[晴天]{せいてん}', meaningVi: 'Trời quang mây tạnh' }
				]
			},
			{
				kanji: '精',
				radical: '米',
				radicalMeaningVi: 'Bộ Mễ (Hạt gạo sàng kỹ)',
				sinoVi: 'TINH',
				onyomi: 'セイ・ショウ',
				meaningVi: 'Tinh túy, tinh thần, quyết toán',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '精神', reading: 'せいしん', ruby: '[精神]{せいしん}', meaningVi: 'Tinh thần' },
					{ word: '精算', reading: 'せいさん', ruby: '[精算]{せいさん}', meaningVi: 'Thanh quyết toán vé/chi phí' }
				]
			},
			{
				kanji: '請',
				radical: '言',
				radicalMeaningVi: 'Bộ Ngôn (Lời nói)',
				sinoVi: 'THỈNH',
				onyomi: 'セイ・シン',
				kunyomi: 'こ.う',
				meaningVi: 'Thỉnh cầu, yêu cầu thanh toán',
				jlptLevel: 'N2',
				regularity: 'exact',
				coreWords: [
					{ word: '請求', reading: 'せいきゅう', ruby: '[請求]{せいきゅう}', meaningVi: 'Yêu cầu thanh toán, đòi hỏi' }
				]
			},
			{
				kanji: '情',
				radical: '忄',
				radicalMeaningVi: 'Bộ Tâm đứng (Trái tim)',
				sinoVi: 'TÌNH',
				onyomi: 'ジョウ・セイ',
				kunyomi: 'なさ.け',
				meaningVi: 'Tình cảm, thông tin',
				jlptLevel: 'N3',
				regularity: 'close',
				coreWords: [
					{ word: '情報', reading: 'じょうほう', ruby: '[情報]{じょうほう}', meaningVi: 'Thông tin' },
					{ word: '感情', reading: 'かんじょう', ruby: '[感情]{かんじょう}', meaningVi: 'Cảm xúc' }
				]
			},
			{
				kanji: '静',
				radical: '青',
				radicalMeaningVi: 'Bộ Thanh + Tranh (Lắng dịu tranh chấp)',
				sinoVi: 'TĨNH',
				onyomi: 'セイ・ジョウ',
				kunyomi: 'しず.か',
				meaningVi: 'Yên tĩnh, bình lặng',
				jlptLevel: 'N4',
				regularity: 'exact',
				coreWords: [
					{ word: '静か', reading: 'しずか', ruby: '[静]{しず}か', meaningVi: 'Yên tĩnh' },
					{ word: '安静', reading: 'あんせい', ruby: '[安静]{あんせい}', meaningVi: 'Tĩnh dưỡng nghỉ ngơi' }
				]
			}
		]
	},
	{
		clusterId: 'phon_ji_tera_寺',
		phoneticRoot: '寺',
		rootSinoVi: 'TỰ',
		primaryOnyomi: 'ジ / シ',
		secondaryOnyomi: 'タイ / トク',
		ruleBadgeVi: 'Cụm chữ sinh đôi dễ nhầm nét: 待 ⇄ 持 ⇄ 時 ⇄ 詩',
		ruleSummaryVi: 'Các chữ mang thanh phù 寺 (TỰ — ngôi chùa) xoay quanh âm On ジ (TỰ/TRÌ/THỜI) hoặc シ (THI). Rất dễ nhìn nhầm bộ Xích 彳 (bước chân → chờ đợi 待) với bộ Thủ 扌 (bàn tay → cầm nắm 持)!',
		members: [
			{
				kanji: '寺',
				radical: '寸',
				radicalMeaningVi: 'Bộ Thốn (Phép tắc nơi cửa thiền)',
				sinoVi: 'TỰ',
				onyomi: 'ジ',
				kunyomi: 'てら',
				meaningVi: 'Ngôi chùa',
				jlptLevel: 'N4',
				regularity: 'exact',
				coreWords: [
					{ word: '寺院', reading: 'じいん', ruby: '[寺院]{じいん}', meaningVi: 'Chùa chiền' }
				]
			},
			{
				kanji: '時',
				radical: '日',
				radicalMeaningVi: 'Bộ Nhật (Mặt trời/Thời gian)',
				sinoVi: 'THỜI',
				onyomi: 'ジ',
				kunyomi: 'とき',
				meaningVi: 'Thời gian, giờ giấc',
				jlptLevel: 'N5',
				regularity: 'exact',
				coreWords: [
					{ word: '時間', reading: 'じかん', ruby: '[時間]{じかん}', meaningVi: 'Thời gian' }
				]
			},
			{
				kanji: '持',
				radical: '扌',
				radicalMeaningVi: 'Bộ Thủ gảy (Bàn tay cầm)',
				sinoVi: 'TRÌ',
				onyomi: 'ジ',
				kunyomi: 'も.つ',
				meaningVi: 'Cầm, nắm, mang, duy trì',
				jlptLevel: 'N5',
				regularity: 'exact',
				coreWords: [
					{ word: '維持', reading: 'いじ', ruby: '[維持]{いじ}', meaningVi: 'Duy trì' },
					{ word: '持つ', reading: 'もつ', ruby: '[持]{も}つ', meaningVi: 'Cầm, sở hữu' }
				]
			},
			{
				kanji: '待',
				radical: '彳',
				radicalMeaningVi: 'Bộ Xích (Bước chân đứng chờ)',
				sinoVi: 'ĐÃI',
				onyomi: 'タイ',
				kunyomi: 'ま.つ',
				meaningVi: 'Chờ đợi, chiêu đãi, kỳ vọng',
				jlptLevel: 'N5',
				regularity: 'close',
				coreWords: [
					{ word: '期待', reading: 'きたい', ruby: '[期待]{きたい}', meaningVi: 'Kỳ vọng' },
					{ word: '待つ', reading: 'まつ', ruby: '[待]{ま}つ', meaningVi: 'Chờ đợi' }
				]
			},
			{
				kanji: '詩',
				radical: '言',
				radicalMeaningVi: 'Bộ Ngôn (Lời thơ)',
				sinoVi: 'THI',
				onyomi: 'シ',
				meaningVi: 'Thơ ca, thi phú',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '詩人', reading: 'しじん', ruby: '[詩人]{しじん}', meaningVi: 'Nhà thơ' }
				]
			},
			{
				kanji: '特',
				radical: '牛',
				radicalMeaningVi: 'Bộ Ngưu (Trâu bò tế lễ tuyển chọn)',
				sinoVi: 'ĐẶC',
				onyomi: 'トク',
				meaningVi: 'Đặc biệt, đặc trưng',
				jlptLevel: 'N4',
				regularity: 'close',
				coreWords: [
					{ word: '特別', reading: 'とくべつ', ruby: '[特別]{とくべつ}', meaningVi: 'Đặc biệt' }
				]
			}
		]
	},
	{
		clusterId: 'phon_dou_onaji_同',
		phoneticRoot: '同',
		rootSinoVi: 'ĐỒNG',
		primaryOnyomi: 'ドウ',
		secondaryOnyomi: 'トウ',
		ruleBadgeVi: 'Vần -ÔNG / -ỘNG → Trường âm ドウ (DŌ)',
		ruleSummaryVi: 'Mọi chữ Hán chứa thanh phù 同 (ĐỒNG) đều đọc âm On là ドウ (hoặc トウ với 筒): Đồng thời (同時), Kim loại đồng (銅), Hang động (洞), Thân mình (胴).',
		members: [
			{
				kanji: '同',
				radical: '口',
				radicalMeaningVi: 'Bộ Khẩu (Cùng một lời)',
				sinoVi: 'ĐỒNG',
				onyomi: 'ドウ',
				kunyomi: 'おな.じ',
				meaningVi: 'Cùng nhau, giống nhau',
				jlptLevel: 'N4',
				regularity: 'exact',
				coreWords: [
					{ word: '同時', reading: 'どうじ', ruby: '[同時]{どうじ}', meaningVi: 'Đồng thời' }
				]
			},
			{
				kanji: '働',
				radical: '亻',
				radicalMeaningVi: 'Bộ Nhân đứng (Con người vận động)',
				sinoVi: 'ĐỘNG',
				onyomi: 'ドウ',
				kunyomi: 'はたら.く',
				meaningVi: 'Lao động, làm việc',
				jlptLevel: 'N4',
				regularity: 'exact',
				coreWords: [
					{ word: '労働', reading: 'ろうどう', ruby: '[労働]{ろうどう}', meaningVi: 'Lao động' }
				]
			},
			{
				kanji: '銅',
				radical: '金',
				radicalMeaningVi: 'Bộ Kim (Kim loại)',
				sinoVi: 'ĐỒNG',
				onyomi: 'ドウ',
				meaningVi: 'Kim loại đồng (huy chương đồng)',
				jlptLevel: 'N2',
				regularity: 'exact',
				coreWords: [
					{ word: '銅貨', reading: 'どうか', ruby: '[銅貨]{どうか}', meaningVi: 'Đồng xu đồng' }
				]
			},
			{
				kanji: '洞',
				radical: '氵',
				radicalMeaningVi: 'Bộ Thủy (Dòng chảy xuyên hang sâu)',
				sinoVi: 'ĐỘNG',
				onyomi: 'ドウ',
				kunyomi: 'ほら',
				meaningVi: 'Hang động, thấu suốt (động sát)',
				jlptLevel: 'N1',
				regularity: 'exact',
				coreWords: [
					{ word: '洞窟', reading: 'どうくつ', ruby: '[洞窟]{どうくつ}', meaningVi: 'Hang động' }
				]
			},
			{
				kanji: '筒',
				radical: '竹',
				radicalMeaningVi: 'Bộ Trúc (Ống tre rỗng)',
				sinoVi: 'ĐỒNG',
				onyomi: 'トウ',
				kunyomi: 'つつ',
				meaningVi: 'Cái ống, phong bì (封筒)',
				jlptLevel: 'N2',
				regularity: 'close',
				coreWords: [
					{ word: '封筒', reading: 'ふうとう', ruby: '[封筒]{ふうとう}', meaningVi: 'Phong bì thư' }
				]
			}
		]
	},
	{
		clusterId: 'phon_kou_takumi_工',
		phoneticRoot: '工',
		rootSinoVi: 'CÔNG',
		primaryOnyomi: 'コウ',
		secondaryOnyomi: 'ク / クウ',
		ruleBadgeVi: 'Vần -ÔNG / -ỒNG → Trường âm コウ (KŌ)',
		ruleSummaryVi: 'Thanh phù 工 (CÔNG) giữ âm On コウ cực kỳ ổn định qua các chữ Công nghiệp (工), Thành công (功), Tấn công (攻), Hồng trà (紅), Cống hiến (貢) và Không trung (空).',
		members: [
			{
				kanji: '工',
				radical: '工',
				radicalMeaningVi: 'Bộ Công (Thợ khéo)',
				sinoVi: 'CÔNG',
				onyomi: 'コウ・ク',
				meaningVi: 'Công việc, kỹ thuật, chế tác',
				jlptLevel: 'N4',
				regularity: 'exact',
				coreWords: [
					{ word: '工場', reading: 'こうじょう', ruby: '[工場]{こうじょう}', meaningVi: 'Nhà máy' }
				]
			},
			{
				kanji: '空',
				radical: '穴',
				radicalMeaningVi: 'Bộ Huyệt (Khoảng không trên cao)',
				sinoVi: 'KHÔNG',
				onyomi: 'クウ・コウ',
				kunyomi: 'そら・あ.く',
				meaningVi: 'Bầu trời, trống rỗng',
				jlptLevel: 'N5',
				regularity: 'close',
				coreWords: [
					{ word: '空港', reading: 'くうこう', ruby: '[空港]{くうこう}', meaningVi: 'Sân bay' }
				]
			},
			{
				kanji: '功',
				radical: '力',
				radicalMeaningVi: 'Bộ Lực (Sức lao động tạo thành quả)',
				sinoVi: 'CÔNG',
				onyomi: 'コウ・ク',
				meaningVi: 'Công lao, thành công',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '成功', reading: 'せいこう', ruby: '[成功]{せいこう}', meaningVi: 'Thành công' }
				]
			},
			{
				kanji: '攻',
				radical: '攵',
				radicalMeaningVi: 'Bộ Phộc (Cầm gậy tiến đánh)',
				sinoVi: 'CÔNG',
				onyomi: 'コウ',
				kunyomi: 'せ.める',
				meaningVi: 'Tấn công, chuyên sâu học thuật',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '専攻', reading: 'せんこう', ruby: '[専攻]{せんこう}', meaningVi: 'Chuyên ngành đại học' }
				]
			},
			{
				kanji: '紅',
				radical: '糸',
				radicalMeaningVi: 'Bộ Mịch (Sợi tơ nhuộm đỏ)',
				sinoVi: 'HỒNG',
				onyomi: 'コウ',
				kunyomi: 'べに',
				meaningVi: 'Đỏ thẫm, hồng trà',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '紅茶', reading: 'こうちゃ', ruby: '[紅茶]{こうちゃ}', meaningVi: 'Hồng trà' }
				]
			},
			{
				kanji: '貢',
				radical: '貝',
				radicalMeaningVi: 'Bộ Bối (Tiền tài vật phẩm)',
				sinoVi: 'CỐNG',
				onyomi: 'コウ',
				meaningVi: 'Cống hiến, đóng góp',
				jlptLevel: 'N1',
				regularity: 'exact',
				coreWords: [
					{ word: '貢献', reading: 'こうけん', ruby: '[貢献]{こうけん}', meaningVi: 'Cống hiến, đóng góp' }
				]
			}
		]
	},
	{
		clusterId: 'phon_kou_majiwaru_交',
		phoneticRoot: '交',
		rootSinoVi: 'GIAO',
		primaryOnyomi: 'コウ',
		ruleBadgeVi: 'Âm GIAO / HIỆU / GIẢO → Trường âm コウ (KŌ) 100%',
		ruleSummaryVi: 'Toàn bộ gia đình mang thanh phù 交 (GIAO) đều đọc âm On là コウ 100% nhất quán: Giao thông (交通), Trường học (学校), Hiệu quả (効果), Ngoại ô (郊外), So sánh (比較).',
		members: [
			{
				kanji: '交',
				radical: '亠',
				radicalMeaningVi: 'Bộ Đầu (Bắt chéo qua lại)',
				sinoVi: 'GIAO',
				onyomi: 'コウ',
				kunyomi: 'まじ.わる',
				meaningVi: 'Giao lưu, trao đổi, giao thông',
				jlptLevel: 'N4',
				regularity: 'exact',
				coreWords: [
					{ word: '交通', reading: 'こうつう', ruby: '[交通]{こうつう}', meaningVi: 'Giao thông' }
				]
			},
			{
				kanji: '校',
				radical: '木',
				radicalMeaningVi: 'Bộ Mộc (Ngôi trường dựng bằng gỗ)',
				sinoVi: 'HIỆU',
				onyomi: 'コウ',
				meaningVi: 'Trường học, hiệu đính',
				jlptLevel: 'N5',
				regularity: 'exact',
				coreWords: [
					{ word: '学校', reading: 'がっこう', ruby: '[学校]{がっこう}', meaningVi: 'Trường học' }
				]
			},
			{
				kanji: '効',
				radical: '力',
				radicalMeaningVi: 'Bộ Lực (Phát huy sức mạnh)',
				sinoVi: 'HIỆU',
				onyomi: 'コウ',
				kunyomi: 'き.く',
				meaningVi: 'Hiệu quả, công hiệu',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '効果', reading: 'こうか', ruby: '[効果]{こうか}', meaningVi: 'Hiệu quả' }
				]
			},
			{
				kanji: '郊',
				radical: '阝',
				radicalMeaningVi: 'Bộ Ấp phải (Vùng đất ven đô)',
				sinoVi: 'GIAO',
				onyomi: 'コウ',
				meaningVi: 'Vùng ngoại ô',
				jlptLevel: 'N2',
				regularity: 'exact',
				coreWords: [
					{ word: '郊外', reading: 'こうがい', ruby: '[郊外]{こうがい}', meaningVi: 'Ngoại ô thành phố' }
				]
			},
			{
				kanji: '較',
				radical: '車',
				radicalMeaningVi: 'Bộ Xa (Đặt hai cỗ xe cạnh nhau đo)',
				sinoVi: 'GIẢO',
				onyomi: 'コウ',
				meaningVi: 'So sánh, đối chiếu',
				jlptLevel: 'N2',
				regularity: 'exact',
				coreWords: [
					{ word: '比較', reading: 'ひかく', ruby: '[比較]{ひかく}', meaningVi: 'So sánh (đọc biến âm カク khi đi cùng 比)' }
				]
			}
		]
	},
	{
		clusterId: 'phon_sei_ikiru_生',
		phoneticRoot: '生',
		rootSinoVi: 'SINH',
		primaryOnyomi: 'セイ',
		secondaryOnyomi: 'ショウ',
		ruleBadgeVi: 'Vần -INH / -ÍNH → Trường âm セイ (SEI) 100%',
		ruleSummaryVi: 'Thanh phù 生 (SINH — mầm sống vươn lên) truyền trọn vẹn âm On セイ sang Tính cách (性), Ngôi sao (星), Họ tên (姓) và Hy sinh (牲).',
		members: [
			{
				kanji: '生',
				radical: '生',
				radicalMeaningVi: 'Bộ Sinh (Cây non đâm chồi)',
				sinoVi: 'SINH',
				onyomi: 'セイ・ショウ',
				kunyomi: 'い.きる・う.まれる',
				meaningVi: 'Sinh sống, sinh ra, tươi sống',
				jlptLevel: 'N5',
				regularity: 'exact',
				coreWords: [
					{ word: '生活', reading: 'せいかつ', ruby: '[生活]{せいかつ}', meaningVi: 'Đời sống, sinh hoạt' }
				]
			},
			{
				kanji: '性',
				radical: '忄',
				radicalMeaningVi: 'Bộ Tâm đứng (Bản tính bên trong)',
				sinoVi: 'TÍNH',
				onyomi: 'セイ・ショウ',
				meaningVi: 'Tính cách, giới tính, đặc tính',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '性格', reading: 'せいかく', ruby: '[性格]{せいかく}', meaningVi: 'Tính cách' }
				]
			},
			{
				kanji: '星',
				radical: '日',
				radicalMeaningVi: 'Bộ Nhật (Ánh sáng tinh tú)',
				sinoVi: 'TINH',
				onyomi: 'セイ',
				kunyomi: 'ほし',
				meaningVi: 'Ngôi sao, hành tinh',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '惑星', reading: 'わくせい', ruby: '[惑星]{わくせい}', meaningVi: 'Hành tinh' }
				]
			},
			{
				kanji: '姓',
				radical: '女',
				radicalMeaningVi: 'Bộ Nữ (Dòng họ khởi nguồn từ mẫu hệ)',
				sinoVi: 'TÍNH',
				onyomi: 'セイ・ショウ',
				meaningVi: 'Họ (họ tên gia tộc)',
				jlptLevel: 'N2',
				regularity: 'exact',
				coreWords: [
					{ word: '姓名', reading: 'せいめい', ruby: '[姓名]{せいめい}', meaningVi: 'Họ và tên' }
				]
			},
			{
				kanji: '牲',
				radical: '牛',
				radicalMeaningVi: 'Bộ Ngưu (Gia súc dâng tế lễ)',
				sinoVi: 'SINH',
				onyomi: 'セイ',
				meaningVi: 'Vật hiến tế, sự hy sinh',
				jlptLevel: 'N1',
				regularity: 'exact',
				coreWords: [
					{ word: '犠牲', reading: 'ぎせい', ruby: '[犠牲]{ぎせい}', meaningVi: 'Sự hy sinh' }
				]
			}
		]
	},
	{
		clusterId: 'phon_hou_kata_方',
		phoneticRoot: '方',
		rootSinoVi: 'PHƯƠNG',
		primaryOnyomi: 'ホウ',
		secondaryOnyomi: 'ボウ',
		ruleBadgeVi: 'Phụ âm PH/B + vần -ƯƠNG/-ÒNG → ホウ / ボウ (HŌ/BŌ)',
		ruleSummaryVi: 'Nhóm thanh phù 方 (PHƯƠNG) chia rõ hai nhánh: âm vô thanh ホウ (Phương pháp 方, Phát sóng 放, Thăm viếng 訪, Hương thơm 芳) và âm hữu thanh ボウ (Phòng chống 防, Cản trở 妨).',
		members: [
			{
				kanji: '方',
				radical: '方',
				radicalMeaningVi: 'Bộ Phương (Hướng đi, phương thức)',
				sinoVi: 'PHƯƠNG',
				onyomi: 'ホウ',
				kunyomi: 'かた',
				meaningVi: 'Phương hướng, cách thức, vị (kính ngữ)',
				jlptLevel: 'N4',
				regularity: 'exact',
				coreWords: [
					{ word: '方法', reading: 'ほうほう', ruby: '[方法]{ほうほう}', meaningVi: 'Phương pháp' }
				]
			},
			{
				kanji: '放',
				radical: '攵',
				radicalMeaningVi: 'Bộ Phộc (Thả tay phóng đi)',
				sinoVi: 'PHÓNG',
				onyomi: 'ホウ',
				kunyomi: 'はな.す',
				meaningVi: 'Thả ra, phát sóng, phóng thích',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '放送', reading: 'ほうそう', ruby: '[放送]{ほうそう}', meaningVi: 'Phát sóng truyền hình/radio' }
				]
			},
			{
				kanji: '訪',
				radical: '言',
				radicalMeaningVi: 'Bộ Ngôn (Hỏi thăm khi ghé đến)',
				sinoVi: 'PHỎNG',
				onyomi: 'ホウ',
				kunyomi: 'おとず.れる・たず.ねる',
				meaningVi: 'Thăm viếng, ghé thăm',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '訪問', reading: 'ほうもん', ruby: '[訪問]{ほうもん}', meaningVi: 'Chuyến thăm, đến thăm' }
				]
			},
			{
				kanji: '防',
				radical: '阝',
				radicalMeaningVi: 'Bộ Phụ trái (Bờ đê ngăn lũ)',
				sinoVi: 'PHÒNG',
				onyomi: 'ボウ',
				kunyomi: 'ふせ.ぐ',
				meaningVi: 'Phòng chống, ngăn ngừa',
				jlptLevel: 'N3',
				regularity: 'close',
				coreWords: [
					{ word: '防災', reading: 'ぼうさい', ruby: '[防災]{ぼうさい}', meaningVi: 'Phòng chống thiên tai' }
				]
			},
			{
				kanji: '妨',
				radical: '女',
				radicalMeaningVi: 'Bộ Nữ (Can ngăn cản trở)',
				sinoVi: 'PHƯƠNG',
				onyomi: 'ボウ',
				kunyomi: 'さまた.げる',
				meaningVi: 'Cản trở, quấy rầy',
				jlptLevel: 'N1',
				regularity: 'close',
				coreWords: [
					{ word: '妨害', reading: 'ぼうがい', ruby: '[妨害]{ぼうがい}', meaningVi: 'Cản trở, phá rối' }
				]
			},
			{
				kanji: '芳',
				radical: '艹',
				radicalMeaningVi: 'Bộ Thảo (Cỏ hoa tỏa hương)',
				sinoVi: 'PHƯƠNG',
				onyomi: 'ホウ',
				kunyomi: 'かんば.しい',
				meaningVi: 'Hương thơm ngát, danh tiếng tốt',
				jlptLevel: 'N1',
				regularity: 'exact',
				coreWords: [
					{ word: '芳香', reading: 'ほうこう', ruby: '[芳香]{ほうこう}', meaningVi: 'Hương thơm ngào ngạt' }
				]
			}
		]
	},
	{
		clusterId: 'phon_han_soru_反',
		phoneticRoot: '反',
		rootSinoVi: 'PHẢN',
		primaryOnyomi: 'ハン',
		secondaryOnyomi: 'バン',
		ruleBadgeVi: 'Phụ âm PH/B + đuôi -N → ハン / バン (HAN/BAN) 100%',
		ruleSummaryVi: 'Quy tắc đuôi -N → ん cực kỳ lợi hại: toàn bộ họ 反 (PHẢN) kết thúc bằng ん — Phản đối (反), Buôn bán (販), Cơm (飯), Xuất bản (版), Tấm ván (板), Con dốc (坂).',
		members: [
			{
				kanji: '反',
				radical: '又',
				radicalMeaningVi: 'Bộ Hựu (Bàn tay lật ngược lại)',
				sinoVi: 'PHẢN',
				onyomi: 'ハン',
				kunyomi: 'そ.る',
				meaningVi: 'Phản đối, trái ngược, vi phạm',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '反対', reading: 'はんたい', ruby: '[反対]{はんたい}', meaningVi: 'Phản đối, đối diện' }
				]
			},
			{
				kanji: '飯',
				radical: '食',
				radicalMeaningVi: 'Bộ Thực (Đồ ăn, cơm)',
				sinoVi: 'PHẠN',
				onyomi: 'ハン',
				kunyomi: 'めし',
				meaningVi: 'Cơm, bữa ăn',
				jlptLevel: 'N4',
				regularity: 'exact',
				coreWords: [
					{ word: 'ご飯', reading: 'ごはん', ruby: 'ご[飯]{はん}', meaningVi: 'Cơm, bữa ăn' }
				]
			},
			{
				kanji: '販',
				radical: '貝',
				radicalMeaningVi: 'Bộ Bối (Tiền bạc buôn bán)',
				sinoVi: 'PHIẾN',
				onyomi: 'ハン',
				meaningVi: 'Kinh doanh, bán hàng',
				jlptLevel: 'N2',
				regularity: 'exact',
				coreWords: [
					{ word: '販売', reading: 'はんばい', ruby: '[販売]{はんばい}', meaningVi: 'Bán hàng, tiêu thụ' }
				]
			},
			{
				kanji: '版',
				radical: '片',
				radicalMeaningVi: 'Bộ Phiến (Bản khắc gỗ in sách)',
				sinoVi: 'BẢN',
				onyomi: 'ハン',
				meaningVi: 'Ấn bản, xuất bản',
				jlptLevel: 'N2',
				regularity: 'exact',
				coreWords: [
					{ word: '出版', reading: 'しゅっぱん', ruby: '[出版]{しゅっぱん}', meaningVi: 'Xuất bản' }
				]
			},
			{
				kanji: '板',
				radical: '木',
				radicalMeaningVi: 'Bộ Mộc (Tấm ván xẻ từ gỗ)',
				sinoVi: 'BẢN',
				onyomi: 'ハン・バン',
				kunyomi: 'いた',
				meaningVi: 'Tấm bảng, tấm ván',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '黒板', reading: 'こくばん', ruby: '[黒板]{こくばん}', meaningVi: 'Bảng đen' }
				]
			},
			{
				kanji: '坂',
				radical: '土',
				radicalMeaningVi: 'Bộ Thổ (Mặt đất nghiêng dốc)',
				sinoVi: 'PHẢN',
				onyomi: 'ハン',
				kunyomi: 'さか',
				meaningVi: 'Con dốc, triền dốc',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '坂道', reading: 'さかみち', ruby: '[坂道]{さかみち}', meaningVi: 'Đường dốc' }
				]
			}
		]
	},
	{
		clusterId: 'phon_haku_shiro_白',
		phoneticRoot: '白',
		rootSinoVi: 'BẠCH',
		primaryOnyomi: 'ハク',
		secondaryOnyomi: 'ヒャク / ビャク',
		ruleBadgeVi: 'Phụ âm B/PH + đuôi -CH/-C → ハク (HAKU)',
		ruleSummaryVi: 'Quy tắc đuôi -CH/-C → く tỏa sáng rõ rệt ở họ 白 (BẠCH): Vỗ tay (拍), Trọ lại (泊), Áp sát (迫), Bác trai (伯) đều đọc chuẩn xác ハク!',
		members: [
			{
				kanji: '白',
				radical: '白',
				radicalMeaningVi: 'Bộ Bạch (Màu trắng sáng)',
				sinoVi: 'BẠCH',
				onyomi: 'ハク・ビャク',
				kunyomi: 'しろ.い',
				meaningVi: 'Màu trắng, rõ ràng minh bạch',
				jlptLevel: 'N5',
				regularity: 'exact',
				coreWords: [
					{ word: '白紙', reading: 'はくし', ruby: '[白紙]{はくし}', meaningVi: 'Giấy trắng' }
				]
			},
			{
				kanji: '泊',
				radical: '氵',
				radicalMeaningVi: 'Bộ Thủy (Thuyền neo đậu bên bến nước)',
				sinoVi: 'BẠC',
				onyomi: 'ハク',
				kunyomi: 'と.まる',
				meaningVi: 'Ở trọ qua đêm, neo đậu',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '宿泊', reading: 'しゅくはく', ruby: '[宿泊]{しゅくはく}', meaningVi: 'Lưu trú qua đêm' }
				]
			},
			{
				kanji: '拍',
				radical: '扌',
				radicalMeaningVi: 'Bộ Thủ (Hai bàn tay vỗ vào nhau)',
				sinoVi: 'PHÁCH',
				onyomi: 'ハク・ヒョウ',
				meaningVi: 'Nhịp phách, vỗ tay',
				jlptLevel: 'N2',
				regularity: 'exact',
				coreWords: [
					{ word: '拍手', reading: 'はくしゅ', ruby: '[拍手]{はくしゅ}', meaningVi: 'Vỗ tay tán thưởng' }
				]
			},
			{
				kanji: '迫',
				radical: '辶',
				radicalMeaningVi: 'Bộ Sước (Bước nhanh áp sát tới)',
				sinoVi: 'BÁCH',
				onyomi: 'ハク',
				kunyomi: 'せま.る',
				meaningVi: 'Áp sát, cấp bách, sức cuốn hút',
				jlptLevel: 'N1',
				regularity: 'exact',
				coreWords: [
					{ word: '迫力', reading: 'はくりょく', ruby: '[迫力]{はくりょく}', meaningVi: 'Sức lôi cuốn mãnh liệt' }
				]
			},
			{
				kanji: '伯',
				radical: '亻',
				radicalMeaningVi: 'Bộ Nhân (Người anh lớn tôn kính)',
				sinoVi: 'BÁ',
				onyomi: 'ハク',
				meaningVi: 'Bác, bá tước, danh họa',
				jlptLevel: 'N1',
				regularity: 'exact',
				coreWords: [
					{ word: '画伯', reading: 'がはく', ruby: '[画伯]{がはく}', meaningVi: 'Danh họa bậc thầy' }
				]
			},
			{
				kanji: '百',
				radical: '白',
				radicalMeaningVi: 'Bộ Nhất trên Bạch (Số một trăm)',
				sinoVi: 'BÁCH',
				onyomi: 'ヒャク',
				meaningVi: 'Một trăm',
				jlptLevel: 'N5',
				regularity: 'close',
				coreWords: [
					{ word: '百貨店', reading: 'ひゃっかてん', ruby: '[百貨店]{ひゃっかてん}', meaningVi: 'Trung tâm bách hóa' }
				]
			}
		]
	},
	{
		clusterId: 'phon_ka_yoi_可',
		phoneticRoot: '可',
		rootSinoVi: 'KHẢ',
		primaryOnyomi: 'カ',
		ruleBadgeVi: 'Phụ âm KH/H/C + nguyên âm mở -A → カ (KA) 100%',
		ruleSummaryVi: 'Họ thanh phù 可 (KHẢ) gần như 100% giữ nguyên âm ngắn カ: Khả năng (可能), Hà nội/Sông lớn (河川), Cái gì (幾何), Hành lý (入荷), Ca hát (歌手).',
		members: [
			{
				kanji: '可',
				radical: '口',
				radicalMeaningVi: 'Bộ Khẩu (Lời chấp thuận)',
				sinoVi: 'KHẢ',
				onyomi: 'カ',
				meaningVi: 'Có thể, chấp thuận',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '可能', reading: 'かのう', ruby: '[可能]{かのう}', meaningVi: 'Khả năng, có thể' }
				]
			},
			{
				kanji: '何',
				radical: '亻',
				radicalMeaningVi: 'Bộ Nhân (Người gánh đồ hỏi han)',
				sinoVi: 'HÀ',
				onyomi: 'カ',
				kunyomi: 'なに・なん',
				meaningVi: 'Cái gì, bao nhiêu',
				jlptLevel: 'N5',
				regularity: 'exact',
				coreWords: [
					{ word: '幾何学', reading: 'きかがく', ruby: '[幾何学]{きかがく}', meaningVi: 'Hình học' }
				]
			},
			{
				kanji: '河',
				radical: '氵',
				radicalMeaningVi: 'Bộ Thủy (Dòng sông lớn)',
				sinoVi: 'HÀ',
				onyomi: 'カ',
				kunyomi: 'かわ',
				meaningVi: 'Con sông lớn, ngân hà',
				jlptLevel: 'N2',
				regularity: 'exact',
				coreWords: [
					{ word: '河川', reading: 'かせん', ruby: '[河川]{かせん}', meaningVi: 'Sông ngòi' }
				]
			},
			{
				kanji: '荷',
				radical: '艹',
				radicalMeaningVi: 'Bộ Thảo (Bó cỏ/hành lý vác trên vai)',
				sinoVi: 'HÀ',
				onyomi: 'カ',
				kunyomi: 'に',
				meaningVi: 'Hành lý, hàng hóa vận chuyển',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '荷物', reading: 'にもつ', ruby: '[荷物]{にもつ}', meaningVi: 'Hành lý' },
					{ word: '出荷', reading: 'しゅっか', ruby: '[出荷]{しゅっか}', meaningVi: 'Xuất hàng' }
				]
			},
			{
				kanji: '歌',
				radical: '欠',
				radicalMeaningVi: 'Bộ Khiếm (Mở miệng cất tiếng hát)',
				sinoVi: 'CA',
				onyomi: 'カ',
				kunyomi: 'うた・うた.う',
				meaningVi: 'Bài hát, ca hát',
				jlptLevel: 'N4',
				regularity: 'exact',
				coreWords: [
					{ word: '歌手', reading: 'かしゅ', ruby: '[歌手]{かしゅ}', meaningVi: 'Ca sĩ' }
				]
			}
		]
	},
	{
		clusterId: 'phon_ko_furui_古',
		phoneticRoot: '古',
		rootSinoVi: 'CỔ',
		primaryOnyomi: 'コ',
		ruleBadgeVi: 'Phụ âm C/H + nguyên âm -O/-Ô → コ (KO) 100%',
		ruleSummaryVi: 'Một trong những họ thanh phù đều nhất Jōyō Kanji: Cổ đại (古), Lý do/Sự cố (故), Kiên cố (固), Cá nhân (個), Hồ nước (湖), Khô héo (枯) đều đọc chuẩn 100% âm コ!',
		members: [
			{
				kanji: '古',
				radical: '口',
				radicalMeaningVi: 'Thập + Khẩu (Truyền miệng mười đời)',
				sinoVi: 'CỔ',
				onyomi: 'コ',
				kunyomi: 'ふる.い',
				meaningVi: 'Cũ kỹ, cổ xưa',
				jlptLevel: 'N5',
				regularity: 'exact',
				coreWords: [
					{ word: '古代', reading: 'こだい', ruby: '[古代]{こだい}', meaningVi: 'Thời cổ đại' }
				]
			},
			{
				kanji: '故',
				radical: '攵',
				radicalMeaningVi: 'Bộ Phộc (Nguyên cớ tác động)',
				sinoVi: 'CỐ',
				onyomi: 'コ',
				kunyomi: 'ゆえ',
				meaningVi: 'Sự cố, quê hương cũ, nguyên cớ',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '事故', reading: 'じこ', ruby: '[事故]{じこ}', meaningVi: 'Tai nạn, sự cố' }
				]
			},
			{
				kanji: '固',
				radical: '囗',
				radicalMeaningVi: 'Bộ Vi (Bao bọc kín xung quanh)',
				sinoVi: 'CỐ',
				onyomi: 'コ',
				kunyomi: 'かた.い',
				meaningVi: 'Cứng chắc, cố định',
				jlptLevel: 'N2',
				regularity: 'exact',
				coreWords: [
					{ word: '固定', reading: 'こてい', ruby: '[固定]{こてい}', meaningVi: 'Cố định' }
				]
			},
			{
				kanji: '個',
				radical: '亻',
				radicalMeaningVi: 'Bộ Nhân (Từng cá thể riêng biệt)',
				sinoVi: 'CÁ',
				onyomi: 'コ',
				meaningVi: 'Cá nhân, đơn vị đếm đồ vật nhỏ',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '個人', reading: 'こじん', ruby: '[個人]{こじん}', meaningVi: 'Cá nhân' }
				]
			},
			{
				kanji: '湖',
				radical: '氵',
				radicalMeaningVi: 'Bộ Thủy (Mặt nước hồ rộng)',
				sinoVi: 'HỒ',
				onyomi: 'コ',
				kunyomi: 'みずうみ',
				meaningVi: 'Hồ nước',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '湖畔', reading: 'こはん', ruby: '[湖畔]{こはん}', meaningVi: 'Ven hồ' }
				]
			},
			{
				kanji: '枯',
				radical: '木',
				radicalMeaningVi: 'Bộ Mộc (Cây gỗ già héo khô)',
				sinoVi: 'KHÔ',
				onyomi: 'コ',
				kunyomi: 'か.れる',
				meaningVi: 'Khô héo, tàn úa',
				jlptLevel: 'N2',
				regularity: 'exact',
				coreWords: [
					{ word: '枯葉', reading: 'かれは', ruby: '[枯葉]{かれは}', meaningVi: 'Lá khô rụng' }
				]
			}
		]
	},
	{
		clusterId: 'phon_hou_tsutsumu_包',
		phoneticRoot: '包',
		rootSinoVi: 'BAO',
		primaryOnyomi: 'ホウ',
		ruleBadgeVi: 'Vần -AO (BAO/PHÁO/BÀO/BÃO) → Trường âm ホウ (HŌ) 100%',
		ruleSummaryVi: 'Toàn bộ 6 anh em mang thanh phù 包 (BAO — bọc lại) đều đọc âm On là ホウ 100% không ngoại lệ: Bao bọc (包), Ôm ấp (抱), Bọt nước (泡), Pháo binh (砲), Tế bào (胞), No chán (飽).',
		members: [
			{
				kanji: '包',
				radical: '勹',
				radicalMeaningVi: 'Bộ Bao (Ôm bọc bào thai bên trong)',
				sinoVi: 'BAO',
				onyomi: 'ホウ',
				kunyomi: 'つつ.む',
				meaningVi: 'Gói bọc, bao hàm',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '包装', reading: 'ほうそう', ruby: '[包装]{ほうそう}', meaningVi: 'Đóng gói bao bì' }
				]
			},
			{
				kanji: '抱',
				radical: '扌',
				radicalMeaningVi: 'Bộ Thủ (Dùng tay ôm vào lòng)',
				sinoVi: 'BÃO',
				onyomi: 'ホウ',
				kunyomi: 'だ.く・かか.える',
				meaningVi: 'Ôm ấp, gánh vác (vấn đề)',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '抱負', reading: 'ほうふ', ruby: '[抱負]{ほうふ}', meaningVi: 'Hoài bão, nguyện vọng' }
				]
			},
			{
				kanji: '泡',
				radical: '氵',
				radicalMeaningVi: 'Bộ Thủy (Bong bóng bọc khí trên nước)',
				sinoVi: 'BÀO',
				onyomi: 'ホウ',
				kunyomi: 'あわ',
				meaningVi: 'Bọt nước, bong bóng',
				jlptLevel: 'N1',
				regularity: 'exact',
				coreWords: [
					{ word: '気泡', reading: 'きほう', ruby: '[気泡]{きほう}', meaningVi: 'Bọt khí' }
				]
			},
			{
				kanji: '砲',
				radical: '石',
				radicalMeaningVi: 'Bộ Thạch (Đá đạn bắn từ pháo cổ)',
				sinoVi: 'PHÁO',
				onyomi: 'ホウ',
				meaningVi: 'Đại bác, khẩu pháo',
				jlptLevel: 'N1',
				regularity: 'exact',
				coreWords: [
					{ word: '大砲', reading: 'たいほう', ruby: '[大砲]{たいほう}', meaningVi: 'Khẩu đại bác' }
				]
			},
			{
				kanji: '胞',
				radical: '月',
				radicalMeaningVi: 'Bộ Nhục (Màng bọc cơ thể sinh học)',
				sinoVi: 'BÀO',
				onyomi: 'ホウ',
				meaningVi: 'Tế bào, đồng bào',
				jlptLevel: 'N1',
				regularity: 'exact',
				coreWords: [
					{ word: '細胞', reading: 'さいぼう', ruby: '[細胞]{さいぼう}', meaningVi: 'Tế bào' }
				]
			},
			{
				kanji: '飽',
				radical: '食',
				radicalMeaningVi: 'Bộ Thực (Ăn no tràn bụng)',
				sinoVi: 'BÃO',
				onyomi: 'ホウ',
				kunyomi: 'あ.きる',
				meaningVi: 'Chán ngán, bão hòa',
				jlptLevel: 'N2',
				regularity: 'exact',
				coreWords: [
					{ word: '飽和', reading: 'ほうわ', ruby: '[飽和]{ほうわ}', meaningVi: 'Trạng thái bão hòa' }
				]
			}
		]
	},
	{
		clusterId: 'phon_shu_nushi_主',
		phoneticRoot: '主',
		rootSinoVi: 'CHỦ',
		primaryOnyomi: 'シュ / チュウ',
		secondaryOnyomi: 'ジュウ',
		ruleBadgeVi: 'Họ CHỦ / TRÚ / CHÚ → シュ / チュウ / ジュウ',
		ruleSummaryVi: 'Thanh phù 主 (CHỦ — ngọn đèn sáng làm trụ cột) kết hợp với bộ Nhân (住 cư trú), bộ Thủy (注 rót nước chú ý), bộ Mộc (柱 cây cột trụ) và bộ Mã (駐 đỗ xe/đóng quân).',
		members: [
			{
				kanji: '主',
				radical: '丶',
				radicalMeaningVi: 'Bộ Chủ (Ngọn lửa đèn trung tâm)',
				sinoVi: 'CHỦ',
				onyomi: 'シュ・ス',
				kunyomi: 'ぬし・おも',
				meaningVi: 'Chủ nhân, chủ yếu, chủ đề',
				jlptLevel: 'N4',
				regularity: 'exact',
				coreWords: [
					{ word: '主人', reading: 'しゅじん', ruby: '[主人]{しゅじん}', meaningVi: 'Chủ nhà, chồng' }
				]
			},
			{
				kanji: '住',
				radical: '亻',
				radicalMeaningVi: 'Bộ Nhân đứng (Người định cư)',
				sinoVi: 'TRÚ',
				onyomi: 'ジュウ',
				kunyomi: 'す.む',
				meaningVi: 'Sinh sống, cư trú',
				jlptLevel: 'N4',
				regularity: 'close',
				coreWords: [
					{ word: '住所', reading: 'じゅうしょ', ruby: '[住所]{じゅうしょ}', meaningVi: 'Địa chỉ cư trú' }
				]
			},
			{
				kanji: '注',
				radical: '氵',
				radicalMeaningVi: 'Bộ Thủy (Rót dòng nước tập trung)',
				sinoVi: 'CHÚ',
				onyomi: 'チュウ',
				kunyomi: 'そそ.ぐ',
				meaningVi: 'Chú ý, rót vào, đặt món',
				jlptLevel: 'N4',
				regularity: 'exact',
				coreWords: [
					{ word: '注意', reading: 'ちゅうい', ruby: '[注意]{ちゅうい}', meaningVi: 'Chú ý, cẩn thận' },
					{ word: '注文', reading: 'ちゅうもん', ruby: '[注文]{ちゅうもん}', meaningVi: 'Đặt hàng, gọi món' }
				]
			},
			{
				kanji: '柱',
				radical: '木',
				radicalMeaningVi: 'Bộ Mộc (Cột trụ bằng gỗ)',
				sinoVi: 'TRỤ',
				onyomi: 'チュウ',
				kunyomi: 'はしら',
				meaningVi: 'Cây cột, trụ cột',
				jlptLevel: 'N2',
				regularity: 'exact',
				coreWords: [
					{ word: '電柱', reading: 'でんちゅう', ruby: '[電柱]{でんちゅう}', meaningVi: 'Cột điện' }
				]
			},
			{
				kanji: '駐',
				radical: '馬',
				radicalMeaningVi: 'Bộ Mã (Dừng ngựa đóng lại)',
				sinoVi: 'TRÚ',
				onyomi: 'チュウ',
				meaningVi: 'Đỗ xe, thường trú',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '駐車場', reading: 'ちゅうしゃじょう', ruby: '[駐車場]{ちゅうしゃじょう}', meaningVi: 'Bãi đỗ xe' }
				]
			}
		]
	},
	{
		clusterId: 'phon_bun_wakeru_分',
		phoneticRoot: '分',
		rootSinoVi: 'PHÂN',
		primaryOnyomi: 'フン / ブン',
		secondaryOnyomi: 'ボン',
		ruleBadgeVi: 'Phụ âm PH/B + đuôi -N → フン / ブン (FUN/BUN)',
		ruleSummaryVi: 'Thanh phù 分 (PHÂN — dùng dao 刀 chia tám phần 八) tạo loạt từ gắn đuôi ん cực chuẩn: Phân chia (分), Bột mịn (粉), Nhầm lẫn (紛), Bầu không khí (雰), Cái khay/Lễ Vu Lan (盆).',
		members: [
			{
				kanji: '分',
				radical: '刀',
				radicalMeaningVi: 'Bộ Đao (Con dao cắt chia đều)',
				sinoVi: 'PHÂN',
				onyomi: 'ブン・フン',
				kunyomi: 'わ.ける・わ.かる',
				meaningVi: 'Phân chia, phút, hiểu ra',
				jlptLevel: 'N5',
				regularity: 'exact',
				coreWords: [
					{ word: '自分', reading: 'じぶん', ruby: '[自分]{じぶん}', meaningVi: 'Bản thân' },
					{ word: '十分', reading: 'じゅうぶん', ruby: '[十分]{じゅうぶん}', meaningVi: 'Đầy đủ' }
				]
			},
			{
				kanji: '粉',
				radical: '米',
				radicalMeaningVi: 'Bộ Mễ (Hạt gạo xay nhỏ thành bột)',
				sinoVi: 'PHẤN',
				onyomi: 'フン',
				kunyomi: 'こな・こ',
				meaningVi: 'Bột mịn, phấn hoa',
				jlptLevel: 'N2',
				regularity: 'exact',
				coreWords: [
					{ word: '花粉', reading: 'かふん', ruby: '[花粉]{かふん}', meaningVi: 'Phấn hoa' }
				]
			},
			{
				kanji: '紛',
				radical: '糸',
				radicalMeaningVi: 'Bộ Mịch (Sợi tơ rối lẫn vào nhau)',
				sinoVi: 'PHÂN',
				onyomi: 'フン',
				kunyomi: 'まぎ.れる',
				meaningVi: 'Tranh chấp, dễ gây nhầm lẫn',
				jlptLevel: 'N1',
				regularity: 'exact',
				coreWords: [
					{ word: '紛争', reading: 'ふんそう', ruby: '[紛争]{ふんそう}', meaningVi: 'Xung đột, tranh chấp' }
				]
			},
			{
				kanji: '雰',
				radical: '雨',
				radicalMeaningVi: 'Bộ Vũ (Hơi sương mây bao quanh)',
				sinoVi: 'PHÂN',
				onyomi: 'フン',
				meaningVi: 'Bầu không khí (chỉ dùng trong 雰囲気)',
				jlptLevel: 'N2',
				regularity: 'exact',
				coreWords: [
					{ word: '雰囲気', reading: 'ふんいき', ruby: '[雰囲気]{ふんいき}', meaningVi: 'Bầu không khí' }
				]
			},
			{
				kanji: '盆',
				radical: '皿',
				radicalMeaningVi: 'Bộ Mãnh (Cái mâm đựng lễ vật)',
				sinoVi: 'BỒN',
				onyomi: 'ボン',
				meaningVi: 'Cái khay, lễ Obon, bồn địa',
				jlptLevel: 'N2',
				regularity: 'close',
				coreWords: [
					{ word: '盆地', reading: 'ぼんち', ruby: '[盆地]{ぼんち}', meaningVi: 'Vùng bồn địa' }
				]
			}
		]
	},
	{
		clusterId: 'phon_hi_kawa_皮',
		phoneticRoot: '皮',
		rootSinoVi: 'BÌ',
		primaryOnyomi: 'ヒ',
		secondaryOnyomi: 'ハ',
		ruleBadgeVi: 'Họ BÌ / BỊ / BỈ → ヒ (HI) · BA / PHÁ → ハ (HA)',
		ruleSummaryVi: 'Họ thanh phù 皮 (BÌ — lớp da vỏ ngoài) gom gọn 6 chữ cực hay thi N3–N2: Da vỏ (皮), Anh ấy (彼), Bị hại/Mặc lên (被), Mệt mỏi (疲) đọc ヒ; Sóng nước (波), Phá vỡ (破) đọc ハ.',
		members: [
			{
				kanji: '皮',
				radical: '皮',
				radicalMeaningVi: 'Bộ Bì (Lớp da, vỏ trái cây)',
				sinoVi: 'BÌ',
				onyomi: 'ヒ',
				kunyomi: 'かわ',
				meaningVi: 'Da, lớp vỏ bên ngoài',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '皮膚', reading: 'ひふ', ruby: '[皮膚]{ひふ}', meaningVi: 'Da (y học)' }
				]
			},
			{
				kanji: '彼',
				radical: '彳',
				radicalMeaningVi: 'Bộ Xích (Người ở phía bên kia)',
				sinoVi: 'BỈ',
				onyomi: 'ヒ',
				kunyomi: 'かれ・かの',
				meaningVi: 'Anh ấy, bạn trai',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '彼女', reading: 'かのじょ', ruby: '[彼女]{かのじょ}', meaningVi: 'Cô ấy, bạn gái' }
				]
			},
			{
				kanji: '被',
				radical: '衤',
				radicalMeaningVi: 'Bộ Y (Áo khoác phủ lên người)',
				sinoVi: 'BỊ',
				onyomi: 'ヒ',
				kunyomi: 'こうむ.る',
				meaningVi: 'Hứng chịu, bị thiệt hại',
				jlptLevel: 'N2',
				regularity: 'exact',
				coreWords: [
					{ word: '被害', reading: 'ひがい', ruby: '[被害]{ひがい}', meaningVi: 'Thiệt hại, bị hại' }
				]
			},
			{
				kanji: '疲',
				radical: '疒',
				radicalMeaningVi: 'Bộ Nạch (Cơ thể mệt mỏi sinh bệnh)',
				sinoVi: 'BÌ',
				onyomi: 'ヒ',
				kunyomi: 'つか.れる',
				meaningVi: 'Mệt mỏi, kiệt sức',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '疲労', reading: 'ひろう', ruby: '[疲労]{ひろう}', meaningVi: 'Sự mệt mỏi' }
				]
			},
			{
				kanji: '波',
				radical: '氵',
				radicalMeaningVi: 'Bộ Thủy (Lớp sóng lăn tăn mặt nước)',
				sinoVi: 'BA',
				onyomi: 'ハ',
				kunyomi: 'なみ',
				meaningVi: 'Con sóng, làn sóng',
				jlptLevel: 'N3',
				regularity: 'close',
				coreWords: [
					{ word: '津波', reading: 'つなみ', ruby: '[津波]{つなみ}', meaningVi: 'Sóng thần' }
				]
			},
			{
				kanji: '破',
				radical: '石',
				radicalMeaningVi: 'Bộ Thạch (Đá đập vỡ tan)',
				sinoVi: 'PHÁ',
				onyomi: 'ハ',
				kunyomi: 'やぶ.る',
				meaningVi: 'Phá vỡ, xé rách, thất hứa',
				jlptLevel: 'N3',
				regularity: 'close',
				coreWords: [
					{ word: '破壊', reading: 'はかい', ruby: '[破壊]{はかい}', meaningVi: 'Phá hủy' }
				]
			}
		]
	},
	{
		clusterId: 'phon_han_nakaba_半',
		phoneticRoot: '半',
		rootSinoVi: 'BÁN',
		primaryOnyomi: 'ハン',
		secondaryOnyomi: 'バン',
		ruleBadgeVi: 'Phụ âm B/PH + đuôi -N → ハン / バン (HAN/BAN)',
		ruleSummaryVi: 'Thanh phù 半 (BÁN — chia đôi một nửa) tạo thành nhóm âm On ハン cực đều: Một nửa (半), Phán đoán (判), Đồng hành (伴), Bờ hồ (畔) và Sợi dây gắn kết (絆).',
		members: [
			{
				kanji: '半',
				radical: '十',
				radicalMeaningVi: 'Bộ Thập (Chia đôi làm hai nửa)',
				sinoVi: 'BÁN',
				onyomi: 'ハン',
				kunyomi: 'なか.ば',
				meaningVi: 'Một nửa, rưỡi',
				jlptLevel: 'N5',
				regularity: 'exact',
				coreWords: [
					{ word: '半分', reading: 'はんぶん', ruby: '[半分]{はんぶん}', meaningVi: 'Một nửa' }
				]
			},
			{
				kanji: '判',
				radical: '刂',
				radicalMeaningVi: 'Bộ Đao đứng (Phân định đúng sai rõ ràng)',
				sinoVi: 'PHÁN',
				onyomi: 'ハン・バン',
				meaningVi: 'Phán đoán, xét xử, con dấu',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '判断', reading: 'はんだん', ruby: '[判断]{はんだん}', meaningVi: 'Phán đoán' }
				]
			},
			{
				kanji: '伴',
				radical: '亻',
				radicalMeaningVi: 'Bộ Nhân đứng (Người đồng hành sóng đôi)',
				sinoVi: 'BẠN',
				onyomi: 'ハン・バン',
				kunyomi: 'ともな.う',
				meaningVi: 'Đi cùng, kéo theo (伴う)',
				jlptLevel: 'N2',
				regularity: 'exact',
				coreWords: [
					{ word: '同伴', reading: 'どうはん', ruby: '[同伴]{どうはん}', meaningVi: 'Đi cùng nhau' }
				]
			},
			{
				kanji: '畔',
				radical: '田',
				radicalMeaningVi: 'Bộ Điền (Bờ ruộng, ven hồ)',
				sinoVi: 'BẠN',
				onyomi: 'ハン',
				meaningVi: 'Bờ hồ, ven bờ',
				jlptLevel: 'N1',
				regularity: 'exact',
				coreWords: [
					{ word: '湖畔', reading: 'こはん', ruby: '[湖畔]{こはん}', meaningVi: 'Bên bờ hồ' }
				]
			},
			{
				kanji: '絆',
				radical: '糸',
				radicalMeaningVi: 'Bộ Mịch (Sợi dây tơ gắn kết bền chặt)',
				sinoVi: 'BÁN',
				onyomi: 'ハン',
				kunyomi: 'きずな',
				meaningVi: 'Mối gắn kết tình cảm (Kizuna)',
				jlptLevel: 'N1',
				regularity: 'exact',
				coreWords: [
					{ word: '絆', reading: 'きずな', ruby: '[絆]{きずな}', meaningVi: 'Sợi dây gắn kết tình thân' }
				]
			}
		]
	},
	{
		clusterId: 'phon_ka_bakeru_化',
		phoneticRoot: '化',
		rootSinoVi: 'HÓA',
		primaryOnyomi: 'カ',
		secondaryOnyomi: 'ケ',
		ruleBadgeVi: 'Họ HÓA / HOA / NGOA → カ (KA) 100%',
		ruleSummaryVi: 'Thanh phù 化 (HÓA — biến hóa) mang âm On カ nhất quán tuyệt đối trong cả 4 chữ thường gặp: Biến hóa (化), Bông hoa (花), Tiền tệ/Hàng hóa (貨) và Đôi giày (靴).',
		members: [
			{
				kanji: '化',
				radical: '匕',
				radicalMeaningVi: 'Nhân + Chủy (Người xoay chuyển biến hóa)',
				sinoVi: 'HÓA',
				onyomi: 'カ・ケ',
				kunyomi: 'ば.ける',
				meaningVi: 'Biến hóa, văn hóa, hóa học',
				jlptLevel: 'N4',
				regularity: 'exact',
				coreWords: [
					{ word: '文化', reading: 'ぶんか', ruby: '[文化]{ぶんか}', meaningVi: 'Văn hóa' }
				]
			},
			{
				kanji: '花',
				radical: '艹',
				radicalMeaningVi: 'Bộ Thảo (Bông hoa nở từ cành cỏ)',
				sinoVi: 'HOA',
				onyomi: 'カ',
				kunyomi: 'はな',
				meaningVi: 'Bông hoa',
				jlptLevel: 'N5',
				regularity: 'exact',
				coreWords: [
					{ word: '花瓶', reading: 'かびん', ruby: '[花瓶]{かびん}', meaningVi: 'Bình cắm hoa' }
				]
			},
			{
				kanji: '貨',
				radical: '貝',
				radicalMeaningVi: 'Bộ Bối (Tiền tài lưu thông trao đổi)',
				sinoVi: 'HÓA',
				onyomi: 'カ',
				meaningVi: 'Hàng hóa, tiền tệ',
				jlptLevel: 'N2',
				regularity: 'exact',
				coreWords: [
					{ word: '通貨', reading: 'つうか', ruby: '[通貨]{つうか}', meaningVi: 'Tiền tệ lưu hành' }
				]
			},
			{
				kanji: '靴',
				radical: '革',
				radicalMeaningVi: 'Bộ Cách (Da thuộc đóng giày)',
				sinoVi: 'NGOA',
				onyomi: 'カ',
				kunyomi: 'くつ',
				meaningVi: 'Đôi giày',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '製靴', reading: 'せいか', ruby: '[製靴]{せいか}', meaningVi: 'Sản xuất giày dép' }
				]
			}
		]
	},
	{
		clusterId: 'phon_kan_tsukasa_官',
		phoneticRoot: '官',
		rootSinoVi: 'QUAN',
		primaryOnyomi: 'カン',
		ruleBadgeVi: 'Phụ âm Q/K + đuôi -N → カン (KAN) 100%',
		ruleSummaryVi: 'Bộ tứ họ 官 (QUAN) đọc đồng loạt カン không một ngoại lệ: Cơ quan công quyền (官), Tòa nhà lớn (館), Ống dẫn/Quản lý (管) và Quan tài (棺).',
		members: [
			{
				kanji: '官',
				radical: '宀',
				radicalMeaningVi: 'Bộ Miên (Mái nhà công sở)',
				sinoVi: 'QUAN',
				onyomi: 'カン',
				meaningVi: 'Quan chức, cơ quan nhà nước',
				jlptLevel: 'N3',
				regularity: 'exact',
				coreWords: [
					{ word: '警察官', reading: 'けいさつかん', ruby: '[警察官]{けいさつかん}', meaningVi: 'Cảnh sát viên' }
				]
			},
			{
				kanji: '館',
				radical: '食',
				radicalMeaningVi: 'Bộ Thực (Dinh thự tiếp khách)',
				sinoVi: 'QUÁN',
				onyomi: 'カン',
				meaningVi: 'Tòa nhà công cộng, thư viện, bảo tàng',
				jlptLevel: 'N4',
				regularity: 'exact',
				coreWords: [
					{ word: '図書館', reading: 'としょかん', ruby: '[図書館]{としょかん}', meaningVi: 'Thư viện' },
					{ word: '旅館', reading: 'りょかん', ruby: '[旅館]{りょかん}', meaningVi: 'Lữ quán truyền thống Nhật' }
				]
			},
			{
				kanji: '管',
				radical: '竹',
				radicalMeaningVi: 'Bộ Trúc (Ống sáo tre, ống dẫn)',
				sinoVi: 'QUẢN',
				onyomi: 'カン',
				kunyomi: 'くだ',
				meaningVi: 'Quản lý, đường ống dẫn',
				jlptLevel: 'N2',
				regularity: 'exact',
				coreWords: [
					{ word: '管理', reading: 'かんり', ruby: '[管理]{かんり}', meaningVi: 'Quản lý' }
				]
			},
			{
				kanji: '棺',
				radical: '木',
				radicalMeaningVi: 'Bộ Mộc (Hòm gỗ mai táng)',
				sinoVi: 'QUAN',
				onyomi: 'カン',
				meaningVi: 'Quan tài',
				jlptLevel: 'N1',
				regularity: 'exact',
				coreWords: [
					{ word: '棺桶', reading: 'かんおけ', ruby: '[棺桶]{かんおけ}', meaningVi: 'Quan tài gỗ' }
				]
			}
		]
	}
];

export interface SemanticRadicalCluster {
	radical: string;
	variants: string[];
	sinoVi: string;
	nameVi: string;
	meaningThemeVi: string;
	kanjiList: Array<{
		kanji: string;
		sinoVi: string;
		meaningVi: string;
		jlptLevel: JlptLevel;
	}>;
}

export const SEMANTIC_RADICAL_CLUSTERS: readonly SemanticRadicalCluster[] = [
	{
		radical: '言',
		variants: ['訁'],
		sinoVi: 'NGÔN',
		nameVi: 'Bộ Ngôn (Lời nói, ngôn ngữ)',
		meaningThemeVi: 'Giao tiếp, giải thích, hỏi han, hứa hẹn, ghi nhớ bằng lời',
		kanjiList: [
			{ kanji: '語', sinoVi: 'NGỮ', meaningVi: 'Ngôn ngữ, từ ngữ', jlptLevel: 'N5' },
			{ kanji: '話', sinoVi: 'THOẠI', meaningVi: 'Nói chuyện, câu chuyện', jlptLevel: 'N5' },
			{ kanji: '読', sinoVi: 'ĐỘC', meaningVi: 'Đọc sách', jlptLevel: 'N5' },
			{ kanji: '記', sinoVi: 'KÝ', meaningVi: 'Ghi chép, ký ức', jlptLevel: 'N4' },
			{ kanji: '説', sinoVi: 'THUYẾT', meaningVi: 'Giải thích, thuyết minh', jlptLevel: 'N4' },
			{ kanji: '談', sinoVi: 'ĐÀM', meaningVi: 'Trao đổi, bàn bạc (相談)', jlptLevel: 'N3' },
			{ kanji: '請', sinoVi: 'THỈNH', meaningVi: 'Thỉnh cầu, thanh toán (請求)', jlptLevel: 'N2' }
		]
	},
	{
		radical: '氵',
		variants: ['水'],
		sinoVi: 'THỦY',
		nameVi: 'Bộ Thủy (Nước, dòng chảy)',
		meaningThemeVi: 'Chất lỏng, sự trong sạch, biển hồ, hoạt động rửa/bơi/quyết định',
		kanjiList: [
			{ kanji: '水', sinoVi: 'THỦY', meaningVi: 'Nước', jlptLevel: 'N5' },
			{ kanji: '海', sinoVi: 'HẢI', meaningVi: 'Biển cả', jlptLevel: 'N4' },
			{ kanji: '洗', sinoVi: 'TẨY', meaningVi: 'Rửa, giặt', jlptLevel: 'N4' },
			{ kanji: '決', sinoVi: 'QUYẾT', meaningVi: 'Quyết định (khơi dòng nước)', jlptLevel: 'N3' },
			{ kanji: '清', sinoVi: 'THANH', meaningVi: 'Trong sạch, thanh khiết', jlptLevel: 'N3' },
			{ kanji: '満', sinoVi: 'MÃN', meaningVi: 'Đầy đủ, thỏa mãn', jlptLevel: 'N3' }
		]
	},
	{
		radical: '忄',
		variants: ['心'],
		sinoVi: 'TÂM',
		nameVi: 'Bộ Tâm (Trái tim, cảm xúc)',
		meaningThemeVi: 'Suy nghĩ, tình cảm, tâm trạng, sự bận rộn hoặc lo âu',
		kanjiList: [
			{ kanji: '心', sinoVi: 'TÂM', meaningVi: 'Trái tim, tấm lòng', jlptLevel: 'N4' },
			{ kanji: '思', sinoVi: 'TƯ', meaningVi: 'Suy nghĩ, nhớ tưởng', jlptLevel: 'N4' },
			{ kanji: '急', sinoVi: 'CẤP', meaningVi: 'Gấp gáp, khẩn cấp', jlptLevel: 'N4' },
			{ kanji: '情', sinoVi: 'TÌNH', meaningVi: 'Tình cảm, thông tin', jlptLevel: 'N3' },
			{ kanji: '忙', sinoVi: 'MANG', meaningVi: 'Bận rộn', jlptLevel: 'N3' },
			{ kanji: '忘', sinoVi: 'VONG', meaningVi: 'Quên lãng', jlptLevel: 'N3' }
		]
	},
	{
		radical: '扌',
		variants: ['手'],
		sinoVi: 'THỦ',
		nameVi: 'Bộ Thủ (Bàn tay thao tác)',
		meaningThemeVi: 'Cầm nắm, tìm kiếm, vứt bỏ, chỉ dẫn, kỹ năng tay nghề',
		kanjiList: [
			{ kanji: '手', sinoVi: 'THỦ', meaningVi: 'Bàn tay', jlptLevel: 'N5' },
			{ kanji: '持', sinoVi: 'TRÌ', meaningVi: 'Cầm, mang, duy trì', jlptLevel: 'N5' },
			{ kanji: '探', sinoVi: 'THÁM', meaningVi: 'Tìm kiếm (探す)', jlptLevel: 'N3' },
			{ kanji: '指', sinoVi: 'CHỈ', meaningVi: 'Ngón tay, chỉ định', jlptLevel: 'N3' },
			{ kanji: '払', sinoVi: 'PHẤT', meaningVi: 'Chi trả, thanh toán', jlptLevel: 'N3' },
			{ kanji: '捨', sinoVi: 'XẢ', meaningVi: 'Vứt bỏ, từ bỏ', jlptLevel: 'N3' }
		]
	},
	{
		radical: '亻',
		variants: ['人'],
		sinoVi: 'NHÂN',
		nameVi: 'Bộ Nhân (Con người, hành vi xã hội)',
		meaningThemeVi: 'Nghỉ ngơi, công việc, niềm tin, cư trú, vay mượn và quan hệ giữa người với người',
		kanjiList: [
			{ kanji: '休', sinoVi: 'HƯU', meaningVi: 'Nghỉ ngơi (người tựa gốc cây)', jlptLevel: 'N5' },
			{ kanji: '体', sinoVi: 'THỂ', meaningVi: 'Cơ thể, thân thể', jlptLevel: 'N4' },
			{ kanji: '仕', sinoVi: 'SĨ', meaningVi: 'Phụng sự, công việc (仕事)', jlptLevel: 'N4' },
			{ kanji: '住', sinoVi: 'TRÚ', meaningVi: 'Sinh sống, cư trú', jlptLevel: 'N4' },
			{ kanji: '働', sinoVi: 'ĐỘNG', meaningVi: 'Lao động, làm việc', jlptLevel: 'N4' },
			{ kanji: '信', sinoVi: 'TÍN', meaningVi: 'Tin tưởng, tín hiệu', jlptLevel: 'N3' }
		]
	},
	{
		radical: '木',
		variants: ['朩'],
		sinoVi: 'MỘC',
		nameVi: 'Bộ Mộc (Cây gỗ, kiến trúc)',
		meaningThemeVi: 'Cây cối, vật liệu gỗ, bàn ghế, cầu cống, ngôi trường và rừng cây',
		kanjiList: [
			{ kanji: '本', sinoVi: 'BẢN', meaningVi: 'Gốc rễ, cuốn sách', jlptLevel: 'N5' },
			{ kanji: '校', sinoVi: 'HIỆU', meaningVi: 'Trường học (学校)', jlptLevel: 'N5' },
			{ kanji: '村', sinoVi: 'THÔN', meaningVi: 'Làng mạc, nông thôn', jlptLevel: 'N4' },
			{ kanji: '橋', sinoVi: 'KIỀU', meaningVi: 'Cây cầu bắc qua sông', jlptLevel: 'N3' },
			{ kanji: '機', sinoVi: 'CƠ', meaningVi: 'Máy móc, cơ hội (機会)', jlptLevel: 'N3' },
			{ kanji: '権', sinoVi: 'QUYỀN', meaningVi: 'Quyền hạn, quyền lợi', jlptLevel: 'N2' }
		]
	},
	{
		radical: '日',
		variants: ['曰'],
		sinoVi: 'NHẬT',
		nameVi: 'Bộ Nhật (Mặt trời, ánh sáng, thời gian)',
		meaningThemeVi: 'Ngày tháng, thời tiết quang đãng, ánh sáng, buổi sáng – tối và độ ấm',
		kanjiList: [
			{ kanji: '明', sinoVi: 'MINH', meaningVi: 'Sáng sủa, rõ ràng (説明)', jlptLevel: 'N4' },
			{ kanji: '時', sinoVi: 'THỜI', meaningVi: 'Thời gian, giờ giấc', jlptLevel: 'N5' },
			{ kanji: '晴', sinoVi: 'TÌNH', meaningVi: 'Trời nắng quang đãng', jlptLevel: 'N4' },
			{ kanji: '早', sinoVi: 'TẢO', meaningVi: 'Sớm, nhanh chóng', jlptLevel: 'N4' },
			{ kanji: '映', sinoVi: 'ÁNH', meaningVi: 'Chiếu phim, phản chiếu (映画)', jlptLevel: 'N4' },
			{ kanji: '暖', sinoVi: 'NOÃN', meaningVi: 'Ấm áp (khí hậu)', jlptLevel: 'N3' }
		]
	},
	{
		radical: '辶',
		variants: ['辵'],
		sinoVi: 'SƯỚC',
		nameVi: 'Bộ Sước (Bước đi, di chuyển)',
		meaningThemeVi: 'Đường sá, khoảng cách gần xa, vận chuyển, tiến bước và lựa chọn lối đi',
		kanjiList: [
			{ kanji: '道', sinoVi: 'ĐẠO', meaningVi: 'Con đường, đạo lý', jlptLevel: 'N5' },
			{ kanji: '通', sinoVi: 'THÔNG', meaningVi: 'Đi qua, giao thông, đi làm đều', jlptLevel: 'N4' },
			{ kanji: '近', sinoVi: 'CẬN', meaningVi: 'Gần gũi, cận kề', jlptLevel: 'N4' },
			{ kanji: '送', sinoVi: 'TỐNG', meaningVi: 'Gửi đi, tiễn đưa', jlptLevel: 'N4' },
			{ kanji: '進', sinoVi: 'TIẾN', meaningVi: 'Tiến lên, tiến bộ', jlptLevel: 'N3' },
			{ kanji: '選', sinoVi: 'TUYỂN', meaningVi: 'Lựa chọn, bầu cử', jlptLevel: 'N3' }
		]
	},
	{
		radical: '糸',
		variants: ['糹'],
		sinoVi: 'MỊCH',
		nameVi: 'Bộ Mịch (Sợi tơ, kết nối, hệ thống)',
		meaningThemeVi: 'Sợi chỉ, giấy tờ, tiếp nối, luyện tập, kinh nghiệm, lời hứa và tổ chức',
		kanjiList: [
			{ kanji: '紙', sinoVi: 'CHỈ', meaningVi: 'Tờ giấy (手紙)', jlptLevel: 'N4' },
			{ kanji: '終', sinoVi: 'CHUNG', meaningVi: 'Kết thúc, cuối cùng', jlptLevel: 'N4' },
			{ kanji: '続', sinoVi: 'TỤC', meaningVi: 'Tiếp tục, liên tục', jlptLevel: 'N3' },
			{ kanji: '練', sinoVi: 'LUYỆN', meaningVi: 'Luyện tập (練習)', jlptLevel: 'N4' },
			{ kanji: '経', sinoVi: 'KINH', meaningVi: 'Kinh tế, kinh nghiệm', jlptLevel: 'N3' },
			{ kanji: '結', sinoVi: 'KẾT', meaningVi: 'Kết nối, kết quả, kết hôn', jlptLevel: 'N3' }
		]
	},
	{
		radical: '金',
		variants: ['釒'],
		sinoVi: 'KIM',
		nameVi: 'Bộ Kim (Kim loại, tiền tệ, công cụ)',
		meaningThemeVi: 'Vàng bạc đồng sắt, đồng tiền ngân hàng, chìa khóa, gương soi và bản ghi',
		kanjiList: [
			{ kanji: '金', sinoVi: 'KIM', meaningVi: 'Tiền bạc, vàng, thứ Sáu', jlptLevel: 'N5' },
			{ kanji: '銀', sinoVi: 'NGÂN', meaningVi: 'Bạc, ngân hàng (銀行)', jlptLevel: 'N4' },
			{ kanji: '鉄', sinoVi: 'THIẾT', meaningVi: 'Sắt thép, tàu điện ngầm (地下鉄)', jlptLevel: 'N3' },
			{ kanji: '録', sinoVi: 'LỤC', meaningVi: 'Ghi âm, đăng ký (登録)', jlptLevel: 'N2' },
			{ kanji: '鏡', sinoVi: 'KÍNH', meaningVi: 'Cái gương soi', jlptLevel: 'N2' },
			{ kanji: '銅', sinoVi: 'ĐỒNG', meaningVi: 'Kim loại đồng', jlptLevel: 'N2' }
		]
	},
	{
		radical: '口',
		variants: [],
		sinoVi: 'KHẨU',
		nameVi: 'Bộ Khẩu (Cái miệng, âm thanh, hương vị)',
		meaningThemeVi: 'Mùi vị, tiếng gọi, hít thở, câu hỏi, niềm vui và nhân sự thành viên',
		kanjiList: [
			{ kanji: '口', sinoVi: 'KHẨU', meaningVi: 'Cái miệng, cửa ra vào', jlptLevel: 'N5' },
			{ kanji: '味', sinoVi: 'VỊ', meaningVi: 'Hương vị, ý nghĩa (意味)', jlptLevel: 'N4' },
			{ kanji: '問', sinoVi: 'VẤN', meaningVi: 'Hỏi han, vấn đề (質問)', jlptLevel: 'N4' },
			{ kanji: '員', sinoVi: 'VIÊN', meaningVi: 'Thành viên, nhân viên (会社員)', jlptLevel: 'N4' },
			{ kanji: '呼', sinoVi: 'HÔ', meaningVi: 'Gọi tên, hô hấp', jlptLevel: 'N3' },
			{ kanji: '喜', sinoVi: 'HỶ', meaningVi: 'Vui mừng, hân hoan', jlptLevel: 'N3' }
		]
	},
	{
		radical: '貝',
		variants: [],
		sinoVi: 'BỐI',
		nameVi: 'Bộ Bối (Vỏ sò, tiền tài, giá trị)',
		meaningThemeVi: 'Mua bán, cho vay, tích trữ, chi phí, chất lượng, tài nguyên và giải thưởng',
		kanjiList: [
			{ kanji: '買', sinoVi: 'MÃI', meaningVi: 'Mua sắm', jlptLevel: 'N5' },
			{ kanji: '貸', sinoVi: 'THẢI', meaningVi: 'Cho mượn, cho vay', jlptLevel: 'N4' },
			{ kanji: '質', sinoVi: 'CHẤT', meaningVi: 'Chất lượng, câu hỏi (質問)', jlptLevel: 'N4' },
			{ kanji: '費', sinoVi: 'PHÍ', meaningVi: 'Chi phí, tiêu dùng', jlptLevel: 'N3' },
			{ kanji: '資', sinoVi: 'TƯ', meaningVi: 'Tài liệu, nguồn vốn (資料)', jlptLevel: 'N3' },
			{ kanji: '貯', sinoVi: 'TRỮ', meaningVi: 'Tiết kiệm, dự trữ (貯金)', jlptLevel: 'N2' }
		]
	},
	{
		radical: '女',
		variants: [],
		sinoVi: 'NỮ',
		nameVi: 'Bộ Nữ (Phụ nữ, gia đình, khởi đầu)',
		meaningThemeVi: 'Người thân nữ giới, sự yêu thích, khởi đầu, hôn nhân và cảm xúc tinh tế',
		kanjiList: [
			{ kanji: '女', sinoVi: 'NỮ', meaningVi: 'Phụ nữ, con gái', jlptLevel: 'N5' },
			{ kanji: '好', sinoVi: 'HẢO', meaningVi: 'Thích, tốt đẹp', jlptLevel: 'N4' },
			{ kanji: '始', sinoVi: 'THỦY', meaningVi: 'Bắt đầu, khởi đầu', jlptLevel: 'N4' },
			{ kanji: '姉', sinoVi: 'TỶ', meaningVi: 'Chị gái', jlptLevel: 'N4' },
			{ kanji: '婚', sinoVi: 'HÔN', meaningVi: 'Kết hôn (結婚)', jlptLevel: 'N3' },
			{ kanji: '嫌', sinoVi: 'HIỀM', meaningVi: 'Ghét, không ưa', jlptLevel: 'N3' }
		]
	},
	{
		radical: '宀',
		variants: [],
		sinoVi: 'MIÊN',
		nameVi: 'Bộ Miên (Mái nhà, an định, không gian)',
		meaningThemeVi: 'Gia đình, sự yên tâm, căn phòng, quy định, khách đến nhà và sự hoàn thiện',
		kanjiList: [
			{ kanji: '家', sinoVi: 'GIA', meaningVi: 'Ngôi nhà, gia đình', jlptLevel: 'N5' },
			{ kanji: '安', sinoVi: 'AN', meaningVi: 'An toàn, yên tâm, giá rẻ', jlptLevel: 'N5' },
			{ kanji: '室', sinoVi: 'THẤT', meaningVi: 'Căn phòng (教室)', jlptLevel: 'N4' },
			{ kanji: '定', sinoVi: 'ĐỊNH', meaningVi: 'Quyết định, dự định (予定)', jlptLevel: 'N3' },
			{ kanji: '客', sinoVi: 'KHÁCH', meaningVi: 'Khách hàng, vị khách', jlptLevel: 'N3' },
			{ kanji: '守', sinoVi: 'THỦ', meaningVi: 'Gìn giữ, bảo vệ, tuân thủ', jlptLevel: 'N3' }
		]
	}
];

// =============================================================================
// 3. 12 Functional Grammar Axes & Contrastive Matrices (with API Fallback)
// =============================================================================

export interface GrammarAxisMeta {
	axisCode: string;
	order: number;
	titleVi: string;
	samplePatterns: string[];
	summaryVi: string;
}

export const GRAMMAR_12_AXES: readonly GrammarAxisMeta[] = [
	{
		axisCode: 'condition',
		order: 1,
		titleVi: '1. Giả định & Điều kiện',
		samplePatterns: ['〜と', '〜ば', '〜たら', '〜なら'],
		summaryVi: 'Phân biệt quy luật tự nhiên, điều kiện cần, giả định 1 lần và lời khuyên đón ý.'
	},
	{
		axisCode: 'cause_reason',
		order: 2,
		titleVi: '2. Nguyên nhân & Lý do',
		samplePatterns: ['〜から', '〜ので', '〜おかげで', '〜せいで'],
		summaryVi: 'Tách biệt lý do chủ quan/khách quan và sắc thái biết ơn (+) hay đổ lỗi (-).'
	},
	{
		axisCode: 'concession',
		order: 3,
		titleVi: '3. Nhượng bộ & Nghịch chuyển',
		samplePatterns: ['〜ても', '〜のに', '〜ものの', '〜にもかかわらず'],
		summaryVi: 'Phân biệt giả định nhượng bộ ("dù có...") và sự thật trái kỳ vọng gây tiếc nuối.'
	},
	{
		axisCode: 'purpose',
		order: 4,
		titleVi: '4. Mục đích & Hướng đích',
		samplePatterns: ['〜ために', '〜ように', '〜べく'],
		summaryVi: 'Động từ có ý chí (ために) đối lập với động từ khả năng/trạng thái (ように).'
	},
	{
		axisCode: 'conjecture',
		order: 5,
		titleVi: '5. Suy đoán, Cảm quan & Truyền đạt',
		samplePatterns: ['〜そうだ', '〜ようだ', '〜らしい', '〜みたいだ'],
		summaryVi: 'Nhìn trực tiếp bằng mắt, suy luận từ giác quan hay nghe đồn có căn cứ khách quan.'
	},
	{
		axisCode: 'time_aspect',
		order: 6,
		titleVi: '6. Thời điểm, Trạng thái & Tiến trình',
		samplePatterns: ['〜ている', '〜てある', '〜ておく', '〜ところだ', '〜ばかりだ'],
		summaryVi: 'Trạng thái tự nhiên, kết quả chuẩn bị có chủ đích và cảm nhận vừa mới xong.'
	},
	{
		axisCode: 'giving_receiving',
		order: 7,
		titleVi: '7. Cho – Nhận & Ân huệ',
		samplePatterns: ['〜てあげる', '〜てくれる', '〜てもらう', '〜ていただく'],
		summaryVi: 'Góc nhìn camera chủ ngữ (tôi làm cho ai vs ai làm giúp tôi) và bậc khiêm nhường.'
	},
	{
		axisCode: 'passive_causative',
		order: 8,
		titleVi: '8. Bị động, Sai khiến & Bị động Sai khiến',
		samplePatterns: ['〜(ら)れる', '〜(さ)せる', '〜(さ)せられる'],
		summaryVi: 'Bị tác động phiền toái, cho phép/bắt buộc và tâm thế miễn cưỡng phải làm.'
	},
	{
		axisCode: 'obligation',
		order: 9,
		titleVi: '9. Nghĩa vụ, Cấm đoán & Khuyên nhủ',
		samplePatterns: ['〜なければならない', '〜べきだ', '〜わけにはいかない', '〜ざるを得ない'],
		summaryVi: 'Từ bắt buộc thông thường đến rào cản đạo lý xã hội không thể làm khác.'
	},
	{
		axisCode: 'scope_emphasis',
		order: 10,
		titleVi: '10. Giới hạn, Phạm vi & Nhấn mạnh',
		samplePatterns: ['〜だけ', '〜しか〜ない', '〜ばかり', '〜に限る'],
		summaryVi: 'Giới hạn khách quan (だけ), chê ít đi kèm phủ định (しか) và lặp lại suốt (ばかり).'
	},
	{
		axisCode: 'keigo',
		order: 11,
		titleVi: '11. Hệ thống Kính ngữ 3 Trục',
		samplePatterns: ['お/ご〜になる (Tôn kính)', 'お/ご〜する (Khiêm nhường)', '〜でございます (Lịch sự)'],
		summaryVi: 'Nâng hành động khách hàng/cấp trên hay hạ mình xuống để tôn đối phương.'
	},
	{
		axisCode: 'discourse',
		order: 12,
		titleVi: '12. Liên kết Văn viết & Diễn ngôn N2–N1',
		samplePatterns: ['〜に関して', '〜に対して', '〜をめぐって', '〜を踏まえて'],
		summaryVi: 'Giới từ học thuật/báo chí phân biệt đối tượng xoay quanh, đối lập hay dựa trên nền tảng.'
	}
];

export const FALLBACK_GRAMMAR_CLUSTERS: readonly GrammarContrastCluster[] = [
	{
		id: 'cluster-cond',
		axisCode: 'condition',
		axisTitleVi: 'Trục 1: Giả định & Điều kiện (〜と · 〜ば · 〜たら · 〜なら)',
		summaryVi: '4 mẫu điều kiện kinh điển dễ chập mạch nhất từ N4–N3: kiểm tra vế sau có Mệnh lệnh / Ý chí (〜てください / 〜たい / 〜ましょう) không và thứ tự thời gian giữa hai vế.',
		dimensionLabelsVi: ['Cấu trúc nối', 'Vế sau dùng Mệnh lệnh/Ý chí?', 'Bẫy JLPT (Đúng vs Sai)'],
		items: [
			{
				grammarId: 'gram-to-cond',
				pattern: '〜と',
				jlptLevel: 'N4',
				coreNuanceVi: 'Quy luật tự nhiên, thao tác máy móc, chỉ đường hoặc thói quen tất yếu (hễ A là tự khắc B).',
				dimensionValues: {
					'Cấu trúc nối': 'V-る / V-ない + と · A-い + と · N/A-な + だと',
					'Vế sau dùng Mệnh lệnh/Ý chí?': '✗ CẤM TUYỆT ĐỐI (〜てください / 〜たい / 〜ましょう)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 春になると桜が咲く | SAI: 駅に着くと電話してください (phải đổi sang 着いたら)'
				},
				sampleJpRuby: '[春]{はる}になると、[桜]{さくら}が[咲]{さ}きます。',
				sampleVi: 'Hễ sang xuân là hoa anh đào nở.'
			},
			{
				grammarId: 'gram-ba-cond',
				pattern: '〜ば',
				jlptLevel: 'N4',
				coreNuanceVi: 'Điều kiện logic chung, châm ngôn hoặc câu xin lời khuyên (〜ばいいですか).',
				dimensionValues: {
					'Cấu trúc nối': 'V-えば · A-ければ (いい→よければ) · N/A-な + であれば',
					'Vế sau dùng Mệnh lệnh/Ý chí?': '✗ Hạn chế (chỉ được khi vế trước là trạng thái hoặc khác chủ ngữ)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 安ければ買いたい (trạng thái) | SAI: 日本へ行けば買ってください (cùng chủ ngữ + hành động)'
				},
				sampleJpRuby: '[毎日]{まいにち}[練習]{れんしゅう}すれば、[上手]{じょうず}になります。',
				sampleVi: 'Chỉ cần luyện tập mỗi ngày thì sẽ giỏi lên.'
			},
			{
				grammarId: 'gram-tara',
				pattern: '〜たら',
				jlptLevel: 'N4',
				coreNuanceVi: 'Linh hoạt nhất trong hội thoại: giả định đơn lẻ hoặc mốc hoàn tất A xong rồi mới làm B.',
				dimensionValues: {
					'Cấu trúc nối': 'V-た / A-かった / N・A-な + だったら',
					'Vế sau dùng Mệnh lệnh/Ý chí?': '✓ ĐƯỢC TỰ DO (〜てください, 〜ましょう, 〜たい đều chuẩn)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 家に着いたら連絡してください | LƯU Ý: Quy luật bật công tắc máy móc ưu tiên 〜と'
				},
				sampleJpRuby: '[家]{いえ}に[着]{つ}いたら、[連絡]{れんらく}してください。',
				sampleVi: 'Khi nào về đến nhà thì hãy liên lạc cho tôi nhé.'
			},
			{
				grammarId: 'gram-nara',
				pattern: '〜なら',
				jlptLevel: 'N4',
				coreNuanceVi: 'Đón lấy chủ đề/ý định đối phương vừa nêu để đưa ra lời khuyên; B có thể làm TRƯỚC A.',
				dimensionValues: {
					'Cấu trúc nối': 'V / A-い (thể thường) + なら · N / A-な (bỏ だ) + なら',
					'Vế sau dùng Mệnh lệnh/Ý chí?': '✓ RẤT TỰ NHIÊN (chuyên dùng khuyên nhủ, đề xuất)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 日本へ行くならカメラを買っておくといい | SAI: 春になら桜が咲く (trình tự tự nhiên)'
				},
				sampleJpRuby: '[日本]{にほん}へ[行]{い}くなら、[秋]{あき}がいちばんいいですよ。',
				sampleVi: 'Nếu bạn định đi Nhật thì mùa thu là tuyệt nhất đấy.'
			}
		]
	},
	{
		id: 'cluster-cause',
		axisCode: 'cause_reason',
		axisTitleVi: 'Trục 2: Nguyên nhân & Lý do (〜から · 〜ので · 〜おかげで · 〜せいで)',
		summaryVi: 'Tách bạch trên 2 trục: (1) Chủ quan cá nhân vs Khách quan lịch sự công sở, và (2) Kết quả tích cực biết ơn vs Hậu quả tiêu cực đổ lỗi.',
		dimensionLabelsVi: ['Cấu trúc & Sắc thái', 'Vế sau dùng Mệnh lệnh / Xin phép?', 'Bẫy JLPT (Đúng vs Sai)'],
		items: [
			{
				grammarId: 'gram-kara-reason',
				pattern: '〜から',
				jlptLevel: 'N5',
				coreNuanceVi: 'Lý do chủ quan của người nói, thích hợp dẫn sang ý chí, rủ rê hoặc mệnh lệnh.',
				dimensionValues: {
					'Cấu trúc & Sắc thái': 'Thể thường / lịch sự + から · Chủ quan, thẳng thắn',
					'Vế sau dùng Mệnh lệnh / Xin phép?': '✓ Hợp với rủ rê/mệnh lệnh (〜ましょう / 〜てください)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 時間がないから急ぎましょう | LƯU Ý: Xin lỗi/xin phép sếp tránh dùng から (dễ nghe biện hộ)'
				},
				sampleJpRuby: '[時間]{じかん}がないから、[急]{いそ}ぎましょう。',
				sampleVi: 'Vì không có thời gian nên chúng ta mau lên nào.'
			},
			{
				grammarId: 'gram-node',
				pattern: '〜ので',
				jlptLevel: 'N4',
				coreNuanceVi: 'Nguyên nhân khách quan, mềm mỏng, lịch sự chuẩn mực trong giao tiếp công sở.',
				dimensionValues: {
					'Cấu trúc & Sắc thái': 'V/A-い thường + ので · N/A-な + なので · Khách quan, lịch sự',
					'Vế sau dùng Mệnh lệnh / Xin phép?': '✓ Rất chuẩn để xin phép/xin lỗi (tránh mệnh lệnh gắt)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 静かなので集中できます | SAI: 静かだので / 日曜日だので (bắt buộc đổi だ → な)'
				},
				sampleJpRuby: '[電車]{でんしゃ}が[遅]{おく}れたので、[少]{すこ}し[遅刻]{ちこく}します。',
				sampleVi: 'Do tàu bị trễ nên tôi xin phép đến muộn một chút ạ.'
			},
			{
				grammarId: 'gram-okagede',
				pattern: '〜おかげで',
				jlptLevel: 'N3',
				coreNuanceVi: 'Nhờ ơn / nhờ có A mà đạt được kết quả TÍCH CỰC kèm lòng biết ơn.',
				dimensionValues: {
					'Cấu trúc & Sắc thái': 'V/A-い thường · A-な+な · N+の + おかげで · Tích cực (+)',
					'Vế sau dùng Mệnh lệnh / Xin phép?': '✗ Không dùng mệnh lệnh (vế sau phải là kết quả tốt đẹp)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 先生のおかげで合格できた | SAI: 渋滞のおかげで遅刻した (thành câu mỉa mai nặng)'
				},
				sampleJpRuby: '[先生]{せんせい}のおかげで、[試験]{しけん}に[合格]{ごうかく}できました。',
				sampleVi: 'Nhờ có thầy cô mà em đã thi đỗ kỳ thi.'
			},
			{
				grammarId: 'gram-seide',
				pattern: '〜せいで',
				jlptLevel: 'N3',
				coreNuanceVi: 'Tại vì / do lỗi của A mà dẫn tới hậu quả TIÊU CỰC đáng tiếc.',
				dimensionValues: {
					'Cấu trúc & Sắc thái': 'V/A-い thường · A-な+な · N+の + せいで · Tiêu cực (-)',
					'Vế sau dùng Mệnh lệnh / Xin phép?': '✗ Không dùng mệnh lệnh (vế sau là hậu quả xấu/thất bại)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 雨のせいで試合が中止になった | SAI: あなたのせいで成功した (sai cực tính kết quả)'
				},
				sampleJpRuby: '[雨]{あめ}のせいで、[試合]{しあい}が[中止]{ちゅうし}になりました。',
				sampleVi: 'Tại trời mưa mà trận đấu đã bị hủy bỏ.'
			}
		]
	},
	{
		id: 'cluster-concession',
		axisCode: 'concession',
		axisTitleVi: 'Trục 3: Nhượng bộ & Nghịch chuyển (〜ても · 〜のに · 〜ものの · 〜にもかかわらず)',
		summaryVi: 'Tách rõ giả định chưa xảy ra (〜ても) khỏi sự thật trái kỳ vọng (〜のに), sự thừa nhận điềm tĩnh văn viết (〜ものの) và nghịch chuyển mạnh trang trọng (〜にもかかわらず).',
		dimensionLabelsVi: ['Cấu trúc & Văn phong', 'Vế sau dùng Ý chí / Mệnh lệnh?', 'Bẫy JLPT (Đúng vs Sai)'],
		items: [
			{
				grammarId: 'gram-temo',
				pattern: '〜ても',
				jlptLevel: 'N5',
				coreNuanceVi: 'Giả định nhượng bộ (\'cho dù A có xảy ra đi nữa thì B cũng không đổi\').',
				dimensionValues: {
					'Cấu trúc & Văn phong': 'V-て / A-くて / N・A-な + でも · Mọi ngữ cảnh',
					'Vế sau dùng Ý chí / Mệnh lệnh?': '✓ ĐƯỢC TỰ DO (〜諦めません / 〜行ってください)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 雨が降っても出発します | LƯU Ý: Than vãn sự thật đã xảy ra trái kỳ vọng nên dùng 〜のに'
				},
				sampleJpRuby: '[雨]{あめ}が[降]{ふ}っても、[予定]{よてい}どおり[出発]{しゅっぱつ}します。',
				sampleVi: 'Cho dù trời có mưa thì chúng tôi vẫn xuất phát đúng kế hoạch.'
			},
			{
				grammarId: 'gram-noni',
				pattern: '〜のに',
				jlptLevel: 'N4',
				coreNuanceVi: 'Sự thật trái ngược kỳ vọng gây ngạc nhiên, bất mãn hoặc tiếc nuối trong đời sống.',
				dimensionValues: {
					'Cấu trúc & Văn phong': 'V/A-い thường · N/A-な + な + のに · Hội thoại & cảm xúc',
					'Vế sau dùng Ý chí / Mệnh lệnh?': '✗ CẤM TUYỆT ĐỐI (vế sau phải là sự thật thực tế)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 探したのに見つからなかった | SAI: 忙しいのに手伝ってください (phải đổi sang 忙しいけれど)'
				},
				sampleJpRuby: '[一生懸命]{いっしょうけんめい}[探]{さが}したのに、[見]{み}つかりませんでした。',
				sampleVi: 'Mặc dù đã tìm kiếm hết sức thế mà vẫn không tìm thấy.'
			},
			{
				grammarId: 'gram-monono',
				pattern: '〜ものの',
				jlptLevel: 'N2',
				coreNuanceVi: 'Thừa nhận vế A là đúng nhưng thực tế vế B vẫn chưa trọn vẹn như mong đợi.',
				dimensionValues: {
					'Cấu trúc & Văn phong': 'V/A-い thường · A-な+な · N+である + ものの · Văn viết nhã nhặn',
					'Vế sau dùng Ý chí / Mệnh lệnh?': '✗ Không dùng mệnh lệnh/rủ rê (nêu thực tế trái chiều)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 免許は取ったものの運転していない | SAI: 学生のものの (Danh từ phải dùng であるものの)'
				},
				sampleJpRuby: '[車]{くるま}の[免許]{めんきょ}は[取]{と}ったものの、まだ[一度]{いちど}も[運転]{うんてん}していません。',
				sampleVi: 'Tuy đã lấy được bằng lái ô tô rồi nhưng tôi vẫn chưa tự lái lần nào.'
			},
			{
				grammarId: 'gram-nimokakawarazu',
				pattern: '〜にもかかわらず',
				jlptLevel: 'N2',
				coreNuanceVi: 'Bất chấp trở ngại thực tế lớn ở A, kết quả B vẫn diễn ra hoàn toàn ngược dự đoán.',
				dimensionValues: {
					'Cấu trúc & Văn phong': 'V/A-い thường · N/A-な (bỏ だ) + にもかかわらず · Báo chí & Trang trọng',
					'Vế sau dùng Ý chí / Mệnh lệnh?': '✗ Không dùng mệnh lệnh (kết quả thực tế trái ngược mạnh)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 大雨にもかかわらず観客が集まった | SAI: Nhầm với 〜にかかわらず (bất kể A hay B)'
				},
				sampleJpRuby: '[大雨]{おおあめ}にもかかわらず、[多]{おお}くの[観客]{かんきゃく}が[会場]{かいじょう}に[集]{あつ}まりました。',
				sampleVi: 'Bất chấp mưa lớn, đông đảo khán giả vẫn tập trung tới hội trường.'
			}
		]
	},
	{
		id: 'cluster-purpose',
		axisCode: 'purpose',
		axisTitleVi: 'Trục 4: Mục đích & Hướng đích (〜ために · 〜ように · 〜べく)',
		summaryVi: 'Quy tắc 1 giây sống còn của JLPT N4–N1: Kiểm tra động từ đứng ngay trước có tự điều khiển bằng Ý CHÍ được không (買う → ために/べく) hay là KHẢ NĂNG / PHỦ ĐỊNH (話せる / 忘れない → ように)!',
		dimensionLabelsVi: ['Loại động từ đứng trước', 'Bắt buộc cùng chủ ngữ 2 vế?', 'Bẫy JLPT (Đúng vs Sai)'],
		items: [
			{
				grammarId: 'gram-tameni',
				pattern: '〜ために',
				jlptLevel: 'N4',
				coreNuanceVi: 'Mục tiêu chủ động rõ ràng (V-ý chí) hoặc lợi ích cho đối tượng (N + のために).',
				dimensionValues: {
					'Loại động từ đứng trước': 'Động từ CÓ Ý CHÍ (V-る) hoặc Danh từ + の',
					'Bắt buộc cùng chủ ngữ 2 vế?': '✗ Bắt buộc CÙNG 1 chủ ngữ (với động từ)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 日本で働くために勉強する | SAI: 日本語が話せるために練習する (thể khả năng phải dùng ように)'
				},
				sampleJpRuby: '[日本]{にほん}で[働]{はたら}くために、[日本語]{にほんご}を[勉強]{べんきょう}しています。',
				sampleVi: 'Tôi đang học tiếng Nhật để làm việc tại Nhật Bản.'
			},
			{
				grammarId: 'gram-youni-purpose',
				pattern: '〜ように',
				jlptLevel: 'N4',
				coreNuanceVi: 'Hướng tới một trạng thái đạt được (khả năng, tự động từ) hoặc tránh điều xấu (V-ない).',
				dimensionValues: {
					'Loại động từ đứng trước': 'Động từ KHẢ NĂNG / Tự động từ / V-ない (không nối N trực tiếp)',
					'Bắt buộc cùng chủ ngữ 2 vế?': '✓ Cùng hoặc khác chủ ngữ đều được phép',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 忘れないようにメモする / 聞こえるように話す | SAI: 家を買うように貯金する (ý chí dùng ために)'
				},
				sampleJpRuby: '[忘]{わす}れないように、ノートに[書]{か}いておきます。',
				sampleVi: 'Tôi viết sẵn vào sổ để không bị quên.'
			},
			{
				grammarId: 'gram-beku',
				pattern: '〜べく',
				jlptLevel: 'N1',
				coreNuanceVi: 'Phiên bản văn viết sắc sảo, trang trọng của 〜ために cho mục tiêu/sứ mệnh lớn.',
				dimensionValues: {
					'Loại động từ đứng trước': 'Động từ CÓ Ý CHÍ V-る (する → すべく / するべく)',
					'Bắt buộc cùng chủ ngữ 2 vế?': '✗ Bắt buộc CÙNG chủ ngữ; vế sau không dùng mệnh lệnh',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 夢を実現すべく研究に励む | SAI: 雨がやむべく祈る (phi ý chí không dùng べく)'
				},
				sampleJpRuby: '[長年]{ながねん}の[夢]{ゆめ}を[実現]{じつげん}すべく、[毎日]{まいにち}[研究]{けんきゅう}に[励]{はげ}んでいる。',
				sampleVi: 'Nhằm hiện thực hóa giấc mơ ấp ủ nhiều năm, tôi đang miệt mài nghiên cứu mỗi ngày.'
			}
		]
	},
	{
		id: 'cluster-evidential',
		axisCode: 'conjecture',
		axisTitleVi: 'Trục 5: Suy đoán, Cảm quan & Truyền đạt (〜そうだ [Dáng vẻ/Nghe nói] · 〜ようだ/みたいだ · 〜らしい)',
		summaryVi: 'Hệ thống bằng chứng thông tin (Evidentiality) đặc trưng của tiếng Nhật: nhìn trực tiếp bằng mắt, nghe truyền đạt trực tiếp, tự suy luận từ ngũ quan hay nghe nguồn tin khách quan.',
		dimensionLabelsVi: ['Cách nối (đặc biệt với A-い / N)', 'Nguồn căn cứ thông tin', 'Bẫy JLPT (Đúng vs Sai)'],
		items: [
			{
				grammarId: 'gram-souda-look',
				pattern: '〜そうだ (Dáng vẻ)',
				jlptLevel: 'N4',
				coreNuanceVi: 'Nhìn trực tiếp bằng mắt thấy vẻ bề ngoài hoặc dấu hiệu sắp xảy ra ngay trước mặt.',
				dimensionValues: {
					'Cách nối (đặc biệt với A-い / N)': 'V-ます / A-い (BỎ い) / A-な (bỏ な) + そうだ · KHÔNG nối Danh từ',
					'Nguồn căn cứ thông tin': 'Thị giác trực quan ngay tại hiện trường (ấn tượng tức thì)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: おいしそうだ · いい→よさそうだ | SAI: 雨そうだ (không nối N) / いいそうだ (nhầm sang Nghe nói)'
				},
				sampleJpRuby: '[空]{そら}が[暗]{くら}いですね。[雨]{あめ}が[降]{ふ}りそうです。',
				sampleVi: 'Trời tối sầm nhỉ. Trông có vẻ sắp mưa rồi.'
			},
			{
				grammarId: 'gram-souda-hearsay',
				pattern: '〜そうだ (Nghe nói)',
				jlptLevel: 'N4',
				coreNuanceVi: 'Truyền đạt trung thực thông tin nghe được từ người khác, báo đài (hay đi với 〜によると).',
				dimensionValues: {
					'Cách nối (đặc biệt với A-い / N)': 'Thể thông thường GIỮ NGUYÊN い / だ (おいしいそうだ, 雨だそうだ)',
					'Nguồn căn cứ thông tin': 'Nguồn tin trực tiếp nghe/đọc lại (không pha suy đoán riêng)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 天気予報によると明日は雨だそうです | SAI: おいしそうです khi muốn dịch \'Nghe nói ngon\''
				},
				sampleJpRuby: '[天気予報]{てんきよほう}によると、[明日]{あした}は[大雪]{おおゆき}になるそうです。',
				sampleVi: 'Theo dự báo thời tiết thì nghe nói ngày mai sẽ có tuyết rơi lớn.'
			},
			{
				grammarId: 'gram-youda',
				pattern: '〜ようだ / 〜みたいだ',
				jlptLevel: 'N4',
				coreNuanceVi: 'Người nói tự tổng hợp dấu hiệu (âm thanh, mùi vị, bối cảnh) để suy đoán chủ quan hoặc ví von.',
				dimensionValues: {
					'Cách nối (đặc biệt với A-い / N)': 'ようだ: A-い+ようだ, A-な+な, N+の | みたいだ: A-な/N bỏ だ',
					'Nguồn căn cứ thông tin': 'Ngũ quan + suy luận logic cá nhân ngay tại bối cảnh',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 学生のようだ = 学生みたいだ | SAI: 学生のみたいだ (dư の) hoặc 学生ようだ (thiếu の)'
				},
				sampleJpRuby: '[部屋]{へや}が[暗]{くら}いから、[誰]{だれ}もいないようです。',
				sampleVi: 'Vì phòng tối đèn nên dường như không có ai ở nhà.'
			},
			{
				grammarId: 'gram-rashii',
				pattern: '〜らしい',
				jlptLevel: 'N3',
				coreNuanceVi: 'Phỏng đoán khách quan từ tin tức/dấu hiệu bên ngoài; sau Danh từ còn nghĩa \'đúng chất N\'.',
				dimensionValues: {
					'Cách nối (đặc biệt với A-い / N)': 'V / A-い (thường) + らしい · N / A-な (bỏ だ) + らしい',
					'Nguồn căn cứ thông tin': 'Tin đồn, báo chí, dấu hiệu khách quan (người nói giữ khoảng cách)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 春らしい天気 / あの店は有名らしい | SAI: 私は頭が痛いらしい (không dùng cho cảm giác bản thân)'
				},
				sampleJpRuby: 'あの[新]{あたら}しいレストランはとても[有名]{ゆうめい}らしいです。',
				sampleVi: 'Nghe nói nhà hàng mới kia rất nổi tiếng.'
			}
		]
	},
	{
		id: 'cluster-time-aspect',
		axisCode: 'time_aspect',
		axisTitleVi: 'Trục 6: Thời điểm, Trạng thái & Tiến trình (〜ている · 〜てある · 〜ておく · 〜たばかり · 〜ところだ)',
		summaryVi: 'Tách bạch cặp Tự động từ (〜ている) vs Tha động từ có chủ đích (〜てある / 〜ておく), và phân biệt rạch ròi \'vừa mới xong cảm tính\' (〜たばかり) với \'vừa xong vài giây trước\' (〜たところ).',
		dimensionLabelsVi: ['Loại động từ / Cấu trúc', 'Trọng tâm ý nghĩa', 'Bẫy JLPT (Đúng vs Sai)'],
		items: [
			{
				grammarId: 'gram-teiru',
				pattern: '〜ている',
				jlptLevel: 'N5',
				coreNuanceVi: 'Hành động đang diễn ra, thói quen, hoặc trạng thái tự nhiên còn lưu giữ (tự động từ).',
				dimensionValues: {
					'Loại động từ / Cấu trúc': 'V-て + いる (trạng thái kết quả dùng Tự động từ: 開いている)',
					'Trọng tâm ý nghĩa': 'Mô tả khách quan trạng thái đang hiện hữu (không nhấn ai làm)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 窓が開いている / 知りません | SAI: 知っていません (phủ định của 知っています là 知りません!)'
				},
				sampleJpRuby: 'ドアが[開]{あ}いていますよ。',
				sampleVi: 'Cửa đang mở kìa.'
			},
			{
				grammarId: 'gram-tearu',
				pattern: '〜てある',
				jlptLevel: 'N4',
				coreNuanceVi: 'Trạng thái kết quả vẫn còn lưu giữ từ hành động ai đó đã cố ý chuẩn bị sẵn.',
				dimensionValues: {
					'Loại động từ / Cấu trúc': 'Tân ngữ が + THA ĐỘNG TỪ V-て + ある',
					'Trọng tâm ý nghĩa': 'Nhấn mạnh TRẠNG THÁI đã được làm sẵn có mục đích trước mắt',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 窓が開けてある / 予定表が貼ってある | SAI: 窓が開いてある (tuyệt đối không dùng tự động từ)'
				},
				sampleJpRuby: '[壁]{かべ}に[今週]{こんしゅう}の[予定表]{よていひょう}が[貼]{は}ってあります。',
				sampleVi: 'Trên tường có dán sẵn bảng lịch trình tuần này.'
			},
			{
				grammarId: 'gram-teoku',
				pattern: '〜ておく',
				jlptLevel: 'N4',
				coreNuanceVi: 'Chủ động thực hiện hành động chuẩn bị trước cho tương lai hoặc để nguyên trạng thái.',
				dimensionValues: {
					'Loại động từ / Cấu trúc': 'Tân ngữ を + V-て + おく (khẩu ngữ: 〜とく)',
					'Trọng tâm ý nghĩa': 'Nhấn mạnh HÀNH ĐỘNG chuẩn bị trước khi sự kiện diễn ra',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 旅行の前にホテルを予約しておきます | LƯU Ý: Khác 〜てある ở chỗ 〜ておく nói về hành động làm sẵn'
				},
				sampleJpRuby: '[旅行]{りょこう}の[前]{まえ}に、ホテルを[予約]{よやく}しておきます。',
				sampleVi: 'Trước chuyến du lịch, tôi sẽ đặt phòng khách sạn sẵn.'
			},
			{
				grammarId: 'gram-tabakari',
				pattern: '〜たばかり',
				jlptLevel: 'N4',
				coreNuanceVi: 'Vừa mới làm xong theo CẢM NHẬN CHỦ QUAN (dùng được cả mốc tuần trước, tháng trước).',
				dimensionValues: {
					'Loại động từ / Cấu trúc': 'V-た + ばかりだ / ばかりの + N',
					'Trọng tâm ý nghĩa': 'Cảm giác vẫn còn mới mẻ dù đã trôi qua vài tuần/vài tháng',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 先月日本に来たばかりです | LƯU Ý: Đừng nhầm với V-てばかりいる (suốt ngày chỉ làm...)'
				},
				sampleJpRuby: '[先月]{せんげつ}[日本]{にほん}に[来]{き}たばかりです。',
				sampleVi: 'Tôi vừa mới sang Nhật hồi tháng trước.'
			},
			{
				grammarId: 'gram-tokoroda',
				pattern: '〜ところだ',
				jlptLevel: 'N3',
				coreNuanceVi: 'Chụp đúng khoảnh khắc tức thời: sắp sửa (V-る), đang làm (V-ている), vừa xong tức thì (V-た).',
				dimensionValues: {
					'Loại động từ / Cấu trúc': 'V-る / V-ている / V-た + ところだ',
					'Trọng tâm ý nghĩa': 'Mốc thời gian khách quan sát nút (chỉ tính bằng giây/phút)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: さっき駅に着いたところだ | SAI: 去年結婚したところです (quá xa — bắt buộc dùng たばかり)'
				},
				sampleJpRuby: 'さっき[駅]{えき}に[着]{つ}いたところなので、すぐそちらへ[向]{む}かいます。',
				sampleVi: 'Tôi vừa mới đặt chân tới ga xong tức thì, sẽ đi qua đó ngay.'
			}
		]
	},
	{
		id: 'cluster-benefactive',
		axisCode: 'giving_receiving',
		axisTitleVi: 'Trục 7: Cho – Nhận & Ân huệ (〜てあげる · 〜てくれる · 〜てもらう · 〜ていただく)',
		summaryVi: 'Hệ quy chiếu camera Uchi/Soto (Trong – Ngoài) sống còn trong giao tiếp Nhật: xác định AI làm chủ ngữ và mũi tên ân huệ đi ra khỏi mình hay hướng về phía mình.',
		dimensionLabelsVi: ['Chủ ngữ & Trợ từ', 'Hướng mũi tên ân huệ', 'Bẫy JLPT (Đúng vs Sai)'],
		items: [
			{
				grammarId: 'gram-teageru',
				pattern: '〜てあげる',
				jlptLevel: 'N4',
				coreNuanceVi: 'Tôi (hoặc người nhà tôi) làm điều tốt giúp cho người khác.',
				dimensionValues: {
					'Chủ ngữ & Trợ từ': '私は + Người nhận に + V-てあげる',
					'Hướng mũi tên ân huệ': 'Từ Tôi / Phe trong → Ra người ngoài',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 友達に本を貸してあげた | SAI: 先生に手伝ってあげましょうか (thất lễ bề trên → dùng お手伝いしましょうか)'
				},
				sampleJpRuby: '[母]{はは}の[誕生日]{たんじょうび}に[料理]{りょうり}を[作]{つく}ってあげました。',
				sampleVi: 'Vào sinh nhật mẹ, tôi đã nấu ăn cho mẹ.'
			},
			{
				grammarId: 'gram-tekureru',
				pattern: '〜てくれる (くださる)',
				jlptLevel: 'N4',
				coreNuanceVi: 'Người khác tự nguyện làm điều tốt đẹp cho TÔI (hoặc người thân của tôi).',
				dimensionValues: {
					'Chủ ngữ & Trợ từ': 'Người làm が/は + (私に) + V-てくれる / くださる',
					'Hướng mũi tên ân huệ': 'Từ Người ngoài → Hướng về Tôi / Phe trong',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 友達が迎えに来てくれた | SAI: 私が友達に教えてくれた (Tôi không làm chủ ngữ của くれる!)'
				},
				sampleJpRuby: '[友達]{ともだち}が[駅]{えき}まで[迎]{むか}えに[来]{き}てくれました。',
				sampleVi: 'Bạn tôi đã ra tận nhà ga đón tôi.'
			},
			{
				grammarId: 'gram-temorau',
				pattern: '〜てもらう (いただく)',
				jlptLevel: 'N4',
				coreNuanceVi: 'Tôi nhận/nhờ được sự giúp đỡ từ ai đó (người nhận ơn đứng làm chủ ngữ).',
				dimensionValues: {
					'Chủ ngữ & Trợ từ': '私は + Người làm に/から + V-てもらう / いただく',
					'Hướng mũi tên ân huệ': 'Tôi đón nhận ân huệ từ đối phương (B に)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 先輩に確認してもらった | SAI: 先輩が確認してもらった (người làm phải đi với に chứ không phải が!)'
				},
				sampleJpRuby: '[日本]{にほん}の[友達]{ともだち}に[発音]{はつおん}を[直]{なお}してもらいました。',
				sampleVi: 'Tôi đã nhờ người bạn Nhật sửa phát âm giúp mình.'
			}
		]
	},
	{
		id: 'cluster-passive-causative',
		axisCode: 'passive_causative',
		axisTitleVi: 'Trục 8: Bị động, Sai khiến & Bị động Sai khiến (〜(ら)れる · 〜(さ)せる · 〜(さ)せられる)',
		summaryVi: 'Nhìn ngay đuôi chia và trợ từ に/を: bị tác động ngoài ý muốn (〜れる), chủ động bắt/cho phép người khác làm (〜せる), hay miễn cưỡng bị bắt phải làm (〜せられる/〜される).',
		dimensionLabelsVi: ['Công thức chia & Trợ từ', 'Góc nhìn chủ ngữ', 'Bẫy JLPT (Đúng vs Sai)'],
		items: [
			{
				grammarId: 'gram-passive',
				pattern: '〜(ら)れる (Bị động)',
				jlptLevel: 'N4',
				coreNuanceVi: 'Chủ ngữ chịu tác động trực tiếp hoặc chịu phiền toái từ hành động của người/thiên nhiên (に).',
				dimensionValues: {
					'Công thức chia & Trợ từ': 'I: V-a+れる · II: V-られる · Tác nhân に (hoặc によって)',
					'Góc nhìn chủ ngữ': 'Người chịu tác động / nạn nhân làm chủ ngữ',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 急な雨に降られて困った | SAI: 隣の人を足を踏まれた (tác nhân bắt buộc dùng に: 隣の人に)'
				},
				sampleJpRuby: '[満員電車]{まんいんでんしゃ}で[隣]{となり}の[人]{ひと}に[足]{あし}を[踏]{ふ}まれました。',
				sampleVi: 'Trên chuyến tàu đông nghịt tôi đã bị người bên cạnh giẫm lên chân.'
			},
			{
				grammarId: 'gram-causative',
				pattern: '〜(さ)せる (Sai khiến)',
				jlptLevel: 'N4',
				coreNuanceVi: 'Người có thẩm quyền bắt buộc (hoặc cho phép) đối phương thực hiện hành động.',
				dimensionValues: {
					'Công thức chia & Trợ từ': 'I: V-a+せる · II: V-させる · Tha động từ → Người làm に',
					'Góc nhìn chủ ngữ': 'Người ra lệnh / cho phép (sếp, bố mẹ) làm chủ ngữ',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 弟に野菜を食べさせる | SAI: 弟を野菜を食べさせる (không dùng 2 trợ từ を trong cùng mệnh đề!)'
				},
				sampleJpRuby: '[母]{はは}は[毎日]{まいにち}[弟]{おとうと}に[野菜]{やさい}を[食]{た}べさせます。',
				sampleVi: 'Mẹ tôi ngày nào cũng bắt em trai ăn rau.'
			},
			{
				grammarId: 'gram-causative-passive',
				pattern: '〜(さ)せられる (Bị động Sai khiến)',
				jlptLevel: 'N4',
				coreNuanceVi: 'Người bị giao việc/ép buộc đứng làm chủ ngữ, nhấn mạnh tâm thế miễn cưỡng phải làm.',
				dimensionValues: {
					'Công thức chia & Trợ từ': 'I: V-a+される (trừ đuôi す giữ させられる) · II: V-させられる',
					'Góc nhìn chủ ngữ': 'Người miễn cưỡng bị bắt làm đứng làm chủ ngữ',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 飲まされる / 話させられる / 食べさせられる | SAI: 食べされる hoặc 話さされる (không được rút gọn!)'
				},
				sampleJpRuby: '[子供]{こども}のころ、[毎日]{まいにち}[母]{はは}にピアノを[練習]{れんしゅう}させられました。',
				sampleVi: 'Hồi nhỏ ngày nào tôi cũng bị mẹ bắt phải tập đàn piano.'
			}
		]
	},
	{
		id: 'cluster-obligation',
		axisCode: 'obligation',
		axisTitleVi: 'Trục 9: Nghĩa vụ, Cấm đoán & Khuyên nhủ (〜なければならない · 〜べきだ · 〜たほうがいい · 〜わけにはいかない · 〜ざるを得ない)',
		summaryVi: 'Thang 5 nấc từ lời khuyên mềm (〜たほうがいい), luật lệ bắt buộc (〜なければならない), đạo lý xã hội (〜べきだ), rào cản trách nhiệm (〜わけにはいかない) đến thế bất đắc dĩ (〜ざるを得ない).',
		dimensionLabelsVi: ['Mức độ & Nguồn gốc', 'Dùng khuyên cấp trên được không?', 'Bẫy JLPT (Đúng vs Sai)'],
		items: [
			{
				grammarId: 'gram-tahougaii',
				pattern: '〜たほうがいい',
				jlptLevel: 'N5',
				coreNuanceVi: 'Lời khuyên thực tế chọn phương án có lợi hơn trong tình huống cụ thể.',
				dimensionValues: {
					'Mức độ & Nguồn gốc': 'Mềm · Lời khuyên thiện chí (V-た / V-ない + ほうがいい)',
					'Dùng khuyên cấp trên được không?': '✗ Cần bọc thêm 〜と思います để tránh nghe áp đặt',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 早く帰ったほうがいいですよ | LƯU Ý: Khẳng định ưu tiên V-た, phủ định dùng V-ない'
				},
				sampleJpRuby: '[暗]{くら}くなる[前]{まえ}に[帰]{かえ}ったほうがいいですよ。',
				sampleVi: 'Bạn nên về trước khi trời tối nhé.'
			},
			{
				grammarId: 'gram-nakereba',
				pattern: '〜なければならない',
				jlptLevel: 'N5',
				coreNuanceVi: 'Bắt buộc 100% theo quy định, luật lệ hoặc nghĩa vụ không thể tránh.',
				dimensionValues: {
					'Mức độ & Nguồn gốc': 'Bắt buộc 100% · Nội quy, pháp luật, lịch trình',
					'Dùng khuyên cấp trên được không?': '✗ Không dùng khuyên người khác (nói nghĩa vụ bản thân/quy chế)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: Phủ định nghĩa vụ là 〜なくてもいい | SAI: Dịch \'không cần làm\' sang 〜てはいけない'
				},
				sampleJpRuby: '[来週]{らいしゅう}までにレポートを[出]{だ}さなければなりません。',
				sampleVi: 'Tôi phải nộp báo cáo trước tuần sau.'
			},
			{
				grammarId: 'gram-bekida',
				pattern: '〜べきだ',
				jlptLevel: 'N3',
				coreNuanceVi: 'Đương nhiên nên làm xét theo đạo đức, lương tâm và trách nhiệm xã hội.',
				dimensionValues: {
					'Mức độ & Nguồn gốc': 'Cao về đạo lý · Lẽ thường (する → すべきだ / するべきだ)',
					'Dùng khuyên cấp trên được không?': '✗ CẤM (nghe giọng điệu giáo huấn bề trên)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 個人情報は守るべきだ | SAI: 先生はもっと休むべきです (thất lễ nặng với bề trên)'
				},
				sampleJpRuby: '[個人情報]{こじんじょうほう}は[大切]{たいせつ}に[守]{まも}るべきだ。',
				sampleVi: 'Thông tin cá nhân cần phải được bảo vệ cẩn trọng.'
			},
			{
				grammarId: 'gram-wakeniwaikanai',
				pattern: '〜わけにはいかない',
				jlptLevel: 'N2',
				coreNuanceVi: 'Không thể làm (hoặc không thể từ chối) vì vướng rào cản đạo lý, trách nhiệm xã hội.',
				dimensionValues: {
					'Mức độ & Nguồn gốc': 'Rào cản tâm lý/xã hội · V-る (không thể làm) / V-ない (buộc làm)',
					'Dùng khuyên cấp trên được không?': '✓ Thường dùng giải thích lý do từ chối lịch sự cho bản thân',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 試験があるので遊びに行くわけにはいかない | SAI: Dùng cho bất khả năng vật lý kiểu 泳ぐわけにはいかない'
				},
				sampleJpRuby: '[明日]{あした}は[大事]{だいじ}な[試験]{しけん}があるので、[今夜]{こんや}は[遊]{あそ}びに[行]{い}くわけにはいきません。',
				sampleVi: 'Ngày mai có kỳ thi quan trọng nên tối nay tôi không thể nào đi chơi được.'
			},
			{
				grammarId: 'gram-zaruwoenai',
				pattern: '〜ざるを得ない',
				jlptLevel: 'N2',
				coreNuanceVi: 'Bản thân không muốn nhưng hoàn cảnh ép buộc bất đắc dĩ không còn cách nào khác.',
				dimensionValues: {
					'Mức độ & Nguồn gốc': 'Bất đắc dĩ · V-ない (bỏ ない) + ざるを得ない · する→せざるを得ない',
					'Dùng khuyên cấp trên được không?': '✓ Dùng báo cáo quyết định bất khả kháng rất trang trọng',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 中止せざるを得ない | SAI: 中止しざるを得ない (bẫy kinh điển JLPT N2 với động từ する!)'
				},
				sampleJpRuby: '[台風]{たいふう}が[接近]{せっきん}しているため、イベントを[中止]{ちゅうし}せざるを[得]{え}なくなりました。',
				sampleVi: 'Do bão đang tiến sát gần nên chúng tôi bất đắc dĩ buộc phải hủy sự kiện.'
			}
		]
	},
	{
		id: 'cluster-scope',
		axisCode: 'scope_emphasis',
		axisTitleVi: 'Trục 10: Giới hạn, Phạm vi & Nhấn mạnh (〜だけ · 〜しか〜ない · 〜ばかり · 〜に限る)',
		summaryVi: 'Cùng dịch sang tiếng Việt là \'chỉ / toàn / nhất\', nhưng phân cực rõ về đuôi khẳng định–phủ định và sắc thái trung tính, chê ít, phàn nàn hay khen số 1.',
		dimensionLabelsVi: ['Đuôi động từ đi kèm', 'Thái độ người nói', 'Bẫy JLPT (Đúng vs Sai)'],
		items: [
			{
				grammarId: 'gram-dake',
				pattern: '〜だけ',
				jlptLevel: 'N5',
				coreNuanceVi: 'Giới hạn số lượng/phạm vi khách quan (\'chỉ ngần ấy, không thêm\').',
				dimensionValues: {
					'Đuôi động từ đi kèm': '✓ Khẳng định hoặc Phủ định đều dùng được',
					'Thái độ người nói': 'Khách quan, trung tính',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 現金だけで支払えます | LƯU Ý: Muốn nhấn mạnh cảm giác ít ỏi nên dùng 〜しか〜ない'
				},
				sampleJpRuby: '[休]{やす}みの[日]{ひ}は[家]{いえ}で[本]{ほん}を[読]{よ}むだけです。',
				sampleVi: 'Ngày nghỉ tôi chỉ đọc sách ở nhà thôi.'
			},
			{
				grammarId: 'gram-shika',
				pattern: '〜しか（〜ない）',
				jlptLevel: 'N4',
				coreNuanceVi: 'Nhấn mạnh chủ quan là ít ỏi, không còn lựa chọn nào khác ngoài X.',
				dimensionValues: {
					'Đuôi động từ đi kèm': '✗ BẮT BUỘC đi với Phủ định (〜ない / 〜ません)',
					'Thái độ người nói': 'Thấy ít ỏi, thiếu thốn hoặc bất đắc dĩ',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: ひらがなしか書けません | SAI: ひらがなしか書けます (quên phủ định ở cuối câu!)'
				},
				sampleJpRuby: 'ひらがなしか[書]{か}けません。',
				sampleVi: 'Tôi mới chỉ viết được mỗi chữ Hiragana thôi.'
			},
			{
				grammarId: 'gram-bakari',
				pattern: '〜ばかり',
				jlptLevel: 'N4',
				coreNuanceVi: 'Lặp đi lặp lại một thứ thiên lệch (suốt ngày chỉ toàn A), thường kèm phàn nàn nhẹ.',
				dimensionValues: {
					'Đuôi động từ đi kèm': 'N + ばかり / V-て + ばかりいる (khẳng định)',
					'Thái độ người nói': 'Phàn nàn nhẹ sự mất cân đối',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 甘いものばかり食べるとよくない | LƯU Ý: V-たばかり lại mang nghĩa \'vừa mới xong\''
				},
				sampleJpRuby: '[甘]{あま}いものばかり[食]{た}べると、[体]{からだ}によくありません。',
				sampleVi: 'Nếu cứ ăn toàn đồ ngọt thôi thì không tốt cho sức khỏe đâu.'
			},
			{
				grammarId: 'gram-nikagiru',
				pattern: '〜に限る',
				jlptLevel: 'N2',
				coreNuanceVi: 'Khẳng định lựa chọn số 1 tuyệt vời nhất, không gì sánh bằng trong hoàn cảnh đó.',
				dimensionValues: {
					'Đuôi động từ đi kèm': 'N / V-る / V-ない + に限る (câu khẳng định đề xuất)',
					'Thái độ người nói': 'Khen ngợi, tin chắc lựa chọn tốt nhất theo trải nghiệm',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 暑い日は冷たい麦茶に限る | SAI: Nhầm với 〜に限らず (không chỉ giới hạn ở...)'
				},
				sampleJpRuby: '[暑]{あつ}い[夏]{なつ}の[日]{ひ}は、[冷]{つめ}たい[麦茶]{むぎちゃ}に[限]{かぎ}りますね。',
				sampleVi: 'Vào ngày hè oi bức thì không gì tuyệt bằng một ly trà lúa mạch mát lạnh nhỉ.'
			}
		]
	},
	{
		id: 'cluster-keigo',
		axisCode: 'keigo',
		axisTitleVi: 'Trục 11: Hệ thống Kính ngữ 3 Trục (Tôn kính お/ご〜になる · Khiêm nhường お/ご〜する · Lịch sự 〜でございます)',
		summaryVi: 'Quy tắc bất di bất dịch trong mọi kỳ thi JLPT và phỏng vấn Nhật: Hỏi ngay \'AI là người làm hành động?\' — Đối phương làm → Tôn kính ngữ; Tôi/Công ty tôi làm → Khiêm nhường ngữ!',
		dimensionLabelsVi: ['Ai thực hiện hành động?', 'Công thức & Động từ vàng', 'Bẫy JLPT (Đúng vs Sai)'],
		items: [
			{
				grammarId: 'gram-keigo-sonkeigo',
				pattern: 'お/ご〜になる (Tôn kính ngữ)',
				jlptLevel: 'N4',
				coreNuanceVi: 'Nâng cao hành động của Khách hàng, Cấp trên, Thầy cô để bày tỏ sự kính trọng.',
				dimensionValues: {
					'Ai thực hiện hành động?': '✓ ĐỐI PHƯƠNG (Khách hàng, Sếp, Thầy cô)',
					'Công thức & Động từ vàng': 'お/ご〜になる · いらっしゃる · おっしゃる · 召し上がる · ご覧になる',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 社長はお読みになりました | SAI: 私がお読みになります (tuyệt đối không tự nâng mình!)'
				},
				sampleJpRuby: '[社長]{しゃちょう}はもう[資料]{しりょう}をお[読]{よ}みになりましたか。',
				sampleVi: 'Giám đốc đã xem qua tài liệu rồi chưa ạ?'
			},
			{
				grammarId: 'gram-keigo-kenjougo',
				pattern: 'お/ご〜する / 〜いたす (Khiêm nhường ngữ)',
				jlptLevel: 'N4',
				coreNuanceVi: 'Hạ thấp hành động của CHÍNH TÔI (hoặc phe công ty tôi) khi hướng về phía đối phương.',
				dimensionValues: {
					'Ai thực hiện hành động?': '✓ TÔI hoặc NGƯỜI PHE CÔNG TY TÔI (nói với khách)',
					'Công thức & Động từ vàng': 'お/ご〜いたします · 参る · 申す · 拝見する · 伺う',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 明日ご連絡いたします | SAI: お客様が拝見しました (khách xem phải dùng ご覧になりました!)'
				},
				sampleJpRuby: '[明日]{あした}の[午後]{ごご}、[改]{あらた}めてメールでご[連絡]{れんらく}いたします。',
				sampleVi: 'Chiều mai tôi xin phép sẽ liên lạc lại qua email ạ.'
			},
			{
				grammarId: 'gram-keigo-teineigo',
				pattern: '〜でございます / 〜ていただく',
				jlptLevel: 'N4',
				coreNuanceVi: 'Lịch sự trang trọng (thay です/あります) và cấu trúc khiêm nhường nhờ vả bề trên.',
				dimensionValues: {
					'Ai thực hiện hành động?': '✓ Mọi câu giao tiếp trang trọng / Tôi nhận ơn từ đối phương',
					'Công thức & Động từ vàng': 'N + でございます · ご〜いただけますでしょうか',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: ご確認いただけますでしょうか | SAI: ご確認していただく (dư して) / お召し上がりになられる (kính ngữ kép!)'
				},
				sampleJpRuby: '[書類]{しょるい}をご[確認]{かくにん}いただけますでしょうか。',
				sampleVi: 'Quý anh/chị có thể vui lòng kiểm tra giúp tài liệu này không ạ?'
			}
		]
	},
	{
		id: 'cluster-discourse',
		axisCode: 'discourse',
		axisTitleVi: 'Trục 12: Liên kết Văn viết & Diễn ngôn N2–N1 (〜に関して · 〜に対して · 〜をめぐって · 〜を踏まえて)',
		summaryVi: 'Bộ tứ giới từ diễn ngôn thống trị bài Đọc hiểu & Ngữ pháp N2–N1: phân biệt phạm vi liên quan rộng, hướng tác động/đối lập, tâm điểm tranh cãi hay nền tảng kinh nghiệm.',
		dimensionLabelsVi: ['Trục quan hệ với Danh từ N', 'Dạng bổ nghĩa Danh từ', 'Bẫy JLPT (Đúng vs Sai)'],
		items: [
			{
				grammarId: 'gram-nikanshite',
				pattern: '〜に関して',
				jlptLevel: 'N2',
				coreNuanceVi: 'Liên quan đến mọi khía cạnh rộng xung quanh chủ đề N (trang trọng hơn 〜について).',
				dimensionValues: {
					'Trục quan hệ với Danh từ N': 'Phạm vi chủ đề rộng (báo cáo, điều tra, giải thích)',
					'Dạng bổ nghĩa Danh từ': 'N + に関する + N2 / に関しての + N2',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 環境問題に関する資料を集める | LƯU Ý: Chuyện vặt đời thường ưu tiên 〜について'
				},
				sampleJpRuby: '[環境問題]{かんきょうもんだい}に[関]{かん}する[資料]{しりょう}を[集]{あつ}めています。',
				sampleVi: 'Tôi đang thu thập tài liệu liên quan đến các vấn đề môi trường.'
			},
			{
				grammarId: 'gram-nitaishite',
				pattern: '〜に対して',
				jlptLevel: 'N3',
				coreNuanceVi: 'Hướng trực tiếp thái độ/hành động tới N, hoặc đặt hai vế đối lập tương phản.',
				dimensionValues: {
					'Trục quan hệ với Danh từ N': 'Mũi tên hướng tới đối tượng tiếp nhận / Đối lập A vs B',
					'Dạng bổ nghĩa Danh từ': 'N + に対する + N2 (V/A + のに対して khi tương phản)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 客に対して丁寧に話す | SAI: Nhầm với 〜にとって (lập trường đánh giá: 客にとって便利だ)'
				},
				sampleJpRuby: '[店員]{てんいん}は[客]{きゃく}に[対]{たい}して、いつも[丁寧]{ていねい}な[言葉]{ことば}を[使]{つか}います。',
				sampleVi: 'Nhân viên cửa hàng luôn sử dụng ngôn từ lịch sự đối với khách hàng.'
			},
			{
				grammarId: 'gram-womegutte',
				pattern: '〜をめぐって',
				jlptLevel: 'N2',
				coreNuanceVi: 'Xoay quanh một tâm điểm đang gây tranh cãi, đối lập ý kiến hoặc cạnh tranh từ nhiều phía.',
				dimensionValues: {
					'Trục quan hệ với Danh từ N': 'Tâm điểm tranh luận, đàm phán, xung đột, dư luận nhiều chiều',
					'Dạng bổ nghĩa Danh từ': 'N + をめぐる + N2 (遺産をめぐる争い)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 空港建設をめぐって議論が続く | SAI: 料理の作り方をめぐって説明する (không có tranh cãi!)'
				},
				sampleJpRuby: '[新]{あたら}しい[空港]{くうこう}の[建設]{けんせつ}をめぐって、[住民]{じゅうみん}の[間]{あいだ}で[議論]{ぎろん}が[続]{つづ}いています。',
				sampleVi: 'Các cuộc tranh luận vẫn tiếp diễn giữa người dân xoay quanh việc xây dựng sân bay mới.'
			},
			{
				grammarId: 'gram-wofumaete',
				pattern: '〜を踏まえて',
				jlptLevel: 'N2',
				coreNuanceVi: 'Đứng trên nền tảng kết quả, kinh nghiệm hoặc phản hồi đã có để đề xuất bước đi mới.',
				dimensionValues: {
					'Trục quan hệ với Danh từ N': 'Nền tảng thực tiễn/bài học trước đó → Quyết định cải tiến sau',
					'Dạng bổ nghĩa Danh từ': 'N + を踏まえた + N2 (意見を踏まえた改善策)',
					'Bẫy JLPT (Đúng vs Sai)': 'ĐÚNG: 前回の失敗を踏まえて対策を立てる | LƯU Ý: Khác 〜をもとに (dùng chất liệu gốc để sáng tác)'
				},
				sampleJpRuby: '[前回]{ぜんかい}の[失敗]{しっぱい}を[踏]{ふ}まえて、[今回]{こんかい}は[事前]{じぜん}テストを[徹底]{てってい}しました。',
				sampleVi: 'Rút kinh nghiệm trên nền tảng thất bại lần trước, lần này chúng tôi đã kiểm thử trước thật kỹ lưỡng.'
			}
		]
	}
];

// =============================================================================
// 4. Smart Distractor Pool for Step 1 MCQ & Matching Drills
// =============================================================================

export interface McqOptionItem {
	id: string;
	labelPrimary: string;
	labelSub?: string;
	isCorrect: boolean;
}

export const FALLBACK_DISTRACTOR_POOL: Array<{
	targetType: KnowledgeItemType;
	id: string;
	headword: string;
	reading: string;
	sinoVi?: string;
	meaningVi: string;
}> = [
	{
		targetType: 'vocab',
		id: 'pool_seisan',
		headword: '精算',
		reading: 'せいさん',
		sinoVi: 'TINH TOÁN',
		meaningVi: 'Quyết toán, thanh toán chi phí'
	},
	{
		targetType: 'vocab',
		id: 'pool_seikyuu',
		headword: '請求',
		reading: 'せいきゅう',
		sinoVi: 'THỈNH CẦU',
		meaningVi: 'Yêu cầu thanh toán, đòi hỏi'
	},
	{
		targetType: 'vocab',
		id: 'pool_seiketsu',
		headword: '清潔',
		reading: 'せいけつ',
		sinoVi: 'THANH KHIẾT',
		meaningVi: 'Sạch sẽ, vệ sinh'
	},
	{
		targetType: 'vocab',
		id: 'pool_seiten',
		headword: '晴天',
		reading: 'せいてん',
		sinoVi: 'TÌNH THIÊN',
		meaningVi: 'Trời nắng quang đãng'
	},
	{
		targetType: 'vocab',
		id: 'pool_todoku',
		headword: '届く',
		reading: 'とどく',
		sinoVi: 'GIỚI',
		meaningVi: 'Được gửi tới nơi (tự động từ — が)'
	},
	{
		targetType: 'vocab',
		id: 'pool_todokeru',
		headword: '届ける',
		reading: 'とどける',
		sinoVi: 'GIỚI',
		meaningVi: 'Giao nộp, chuyển tới (tha động từ — を)'
	},
	{
		targetType: 'kanji',
		id: 'pool_matsu',
		headword: '待',
		reading: 'タイ・まつ',
		sinoVi: 'ĐÃI',
		meaningVi: 'Chờ đợi, kỳ vọng (bộ Xích 彳)'
	},
	{
		targetType: 'kanji',
		id: 'pool_motsu',
		headword: '持',
		reading: 'ジ・もつ',
		sinoVi: 'TRÌ',
		meaningVi: 'Cầm, nắm, duy trì (bộ Thủ 扌)'
	},
	{
		targetType: 'grammar',
		id: 'pool_seide',
		headword: '〜せいで',
		reading: 'せいで',
		meaningVi: 'Tại vì... (dẫn đến hậu quả tiêu cực)'
	},
	{
		targetType: 'grammar',
		id: 'pool_okagede',
		headword: '〜おかげで',
		reading: 'おかげで',
		meaningVi: 'Nhờ có... (mang lại kết quả tốt đẹp)'
	},
	{
		targetType: 'grammar',
		id: 'pool_tara',
		headword: '〜たら',
		reading: 'たら',
		meaningVi: 'Nếu / Sau khi... (vế sau dùng mệnh lệnh được)'
	},
	{
		targetType: 'grammar',
		id: 'pool_to',
		headword: '〜と',
		reading: 'と',
		meaningVi: 'Hễ... thì tất yếu (cấm mệnh lệnh/ý chí ở vế sau)'
	},
	{
		targetType: 'vocab',
		id: 'pool_kimeru',
		headword: '決める',
		reading: 'きめる',
		sinoVi: 'QUYẾT',
		meaningVi: 'Chủ động quyết định (tha động từ — を)'
	},
	{
		targetType: 'vocab',
		id: 'pool_kimaru',
		headword: '決まる',
		reading: 'きまる',
		sinoVi: 'QUYẾT',
		meaningVi: 'Được ấn định, chốt xong (tự động từ — が)'
	},
	{
		targetType: 'vocab',
		id: 'pool_mitsukeru',
		headword: '見つける',
		reading: 'みつける',
		sinoVi: 'KIẾN',
		meaningVi: 'Tìm thấy, phát hiện ra (tha động từ — を)'
	},
	{
		targetType: 'vocab',
		id: 'pool_mitsukaru',
		headword: '見つかる',
		reading: 'みつかる',
		sinoVi: 'KIẾN',
		meaningVi: 'Được tìm thấy, lộ ra (tự động từ — が)'
	},
	{
		targetType: 'vocab',
		id: 'pool_kaeru',
		headword: '変える',
		reading: 'かえる',
		sinoVi: 'BIẾN',
		meaningVi: 'Chủ động thay đổi (tha động từ — を)'
	},
	{
		targetType: 'vocab',
		id: 'pool_kawaru',
		headword: '変わる',
		reading: 'かわる',
		sinoVi: 'BIẾN',
		meaningVi: 'Tự biến đổi, khác đi (tự động từ — が)'
	},
	{
		targetType: 'vocab',
		id: 'pool_jouhou',
		headword: '情報',
		reading: 'じょうほう',
		sinoVi: 'TÌNH BÁO',
		meaningVi: 'Thông tin, tin tức dữ liệu'
	},
	{
		targetType: 'vocab',
		id: 'pool_kanjou',
		headword: '感情',
		reading: 'かんじょう',
		sinoVi: 'CẢM TÌNH',
		meaningVi: 'Cảm xúc, tình cảm nội tâm'
	},
	{
		targetType: 'vocab',
		id: 'pool_seikaku',
		headword: '正確',
		reading: 'せいかく',
		sinoVi: 'CHÍNH XÁC',
		meaningVi: 'Chính xác, chuẩn mực'
	},
	{
		targetType: 'vocab',
		id: 'pool_seikaku_char',
		headword: '性格',
		reading: 'せいかく',
		sinoVi: 'TÍNH CÁCH',
		meaningVi: 'Tính cách, cá tính con người'
	},
	{
		targetType: 'vocab',
		id: 'pool_ishiki',
		headword: '意識',
		reading: 'いしき',
		sinoVi: 'Ý THỨC',
		meaningVi: 'Ý thức, nhận thức chủ động'
	},
	{
		targetType: 'vocab',
		id: 'pool_chishiki',
		headword: '知識',
		reading: 'ちしき',
		sinoVi: 'TRI THỨC',
		meaningVi: 'Kiến thức, hiểu biết tích lũy'
	},
	{
		targetType: 'vocab',
		id: 'pool_jissen',
		headword: '実践',
		reading: 'じっせん',
		sinoVi: 'THỰC TIỄN',
		meaningVi: 'Thực hành áp dụng vào thực tế'
	},
	{
		targetType: 'vocab',
		id: 'pool_jitsugen',
		headword: '実現',
		reading: 'じつげん',
		sinoVi: 'THỰC HIỆN',
		meaningVi: 'Hiện thực hóa ước mơ hoặc kế hoạch'
	},
	{
		targetType: 'vocab',
		id: 'pool_hantai',
		headword: '反対',
		reading: 'はんたい',
		sinoVi: 'PHẢN ĐỐI',
		meaningVi: 'Phản đối, chiều ngược lại'
	},
	{
		targetType: 'vocab',
		id: 'pool_sansei',
		headword: '賛成',
		reading: 'さんせい',
		sinoVi: 'TÁN THÀNH',
		meaningVi: 'Đồng ý, tán thành ý kiến'
	},
	{
		targetType: 'vocab',
		id: 'pool_bousai',
		headword: '防災',
		reading: 'ぼうさい',
		sinoVi: 'PHÒNG TAI',
		meaningVi: 'Phòng chống thiên tai'
	},
	{
		targetType: 'vocab',
		id: 'pool_hinan',
		headword: '避難',
		reading: 'ひなん',
		sinoVi: 'TỴ NẠN',
		meaningVi: 'Sơ tán khẩn cấp tránh nguy hiểm'
	},
	{
		targetType: 'vocab',
		id: 'pool_kouken',
		headword: '貢献',
		reading: 'こうけん',
		sinoVi: 'CỐNG HIẾN',
		meaningVi: 'Cống hiến, đóng góp cho cộng đồng'
	},
	{
		targetType: 'vocab',
		id: 'pool_kaizen',
		headword: '改善',
		reading: 'かいぜん',
		sinoVi: 'CẢI THIỆN',
		meaningVi: 'Cải thiện, khắc phục cho tốt hơn'
	},
	{
		targetType: 'vocab',
		id: 'pool_kankyou',
		headword: '環境',
		reading: 'かんきょう',
		sinoVi: 'HOÀN CẢNH',
		meaningVi: 'Môi trường sống và làm việc'
	},
	{
		targetType: 'vocab',
		id: 'pool_kyouryoku',
		headword: '協力',
		reading: 'きょうりょく',
		sinoVi: 'HIỆP LỰC',
		meaningVi: 'Hợp tác, chung sức hỗ trợ'
	},
	{
		targetType: 'kanji',
		id: 'pool_k_toki',
		headword: '時',
		reading: 'ジ・とき',
		sinoVi: 'THỜI',
		meaningVi: 'Thời gian, giờ giấc (bộ Nhật 日)'
	},
	{
		targetType: 'kanji',
		id: 'pool_k_shi',
		headword: '詩',
		reading: 'シ',
		sinoVi: 'THI',
		meaningVi: 'Thơ ca, thi phú (bộ Ngôn 言)'
	},
	{
		targetType: 'kanji',
		id: 'pool_k_hare',
		headword: '晴',
		reading: 'セイ・はれる',
		sinoVi: 'TÌNH',
		meaningVi: 'Trời nắng quang đãng (bộ Nhật 日)'
	},
	{
		targetType: 'kanji',
		id: 'pool_k_kiyo',
		headword: '清',
		reading: 'セイ・きよい',
		sinoVi: 'THANH',
		meaningVi: 'Trong sạch, thanh khiết (bộ Thủy 氵)'
	},
	{
		targetType: 'kanji',
		id: 'pool_k_sei_rice',
		headword: '精',
		reading: 'セイ・ショウ',
		sinoVi: 'TINH',
		meaningVi: 'Tinh thần, tinh túy (bộ Mễ 米)'
	},
	{
		targetType: 'kanji',
		id: 'pool_k_jou',
		headword: '情',
		reading: 'ジョウ・なさけ',
		sinoVi: 'TÌNH',
		meaningVi: 'Tình cảm, thông tin (bộ Tâm 忄)'
	},
	{
		targetType: 'kanji',
		id: 'pool_k_shizu',
		headword: '静',
		reading: 'セイ・しずか',
		sinoVi: 'TĨNH',
		meaningVi: 'Yên tĩnh, tĩnh lặng'
	},
	{
		targetType: 'kanji',
		id: 'pool_k_mi',
		headword: '未',
		reading: 'ミ・いまだ',
		sinoVi: 'VỊ',
		meaningVi: 'Chưa tới, tương lai (nét trên ngắn hơn)'
	},
	{
		targetType: 'kanji',
		id: 'pool_k_matsu_end',
		headword: '末',
		reading: 'マツ・すえ',
		sinoVi: 'MẠT',
		meaningVi: 'Cuối cùng, ngọn (nét trên dài hơn)'
	},
	{
		targetType: 'kanji',
		id: 'pool_k_tsuchi',
		headword: '土',
		reading: 'ド・つち',
		sinoVi: 'THỔ',
		meaningVi: 'Đất đai, thổ địa (nét dưới dài hơn)'
	},
	{
		targetType: 'kanji',
		id: 'pool_k_shi_samurai',
		headword: '士',
		reading: 'シ',
		sinoVi: 'SĨ',
		meaningVi: 'Kẻ sĩ, học giả, võ sĩ (nét trên dài hơn)'
	},
	{
		targetType: 'kanji',
		id: 'pool_k_bou',
		headword: '防',
		reading: 'ボウ・ふせぐ',
		sinoVi: 'PHÒNG',
		meaningVi: 'Phòng chống, ngăn ngừa (bộ Phụ 阝)'
	},
	{
		targetType: 'kanji',
		id: 'pool_k_hou_visit',
		headword: '訪',
		reading: 'ホウ・おとずれる',
		sinoVi: 'PHỎNG',
		meaningVi: 'Thăm viếng, ghé thăm (bộ Ngôn 言)'
	},
	{
		targetType: 'kanji',
		id: 'pool_k_han_sell',
		headword: '販',
		reading: 'ハン',
		sinoVi: 'PHIẾN',
		meaningVi: 'Buôn bán, kinh doanh (bộ Bối 貝)'
	},
	{
		targetType: 'kanji',
		id: 'pool_k_han_print',
		headword: '版',
		reading: 'ハン',
		sinoVi: 'BẢN',
		meaningVi: 'Xuất bản, ấn bản (bộ Phiến 片)'
	},
	{
		targetType: 'kanji',
		id: 'pool_k_haku_stay',
		headword: '泊',
		reading: 'ハク・とまる',
		sinoVi: 'BẠC',
		meaningVi: 'Ở trọ qua đêm (bộ Thủy 氵)'
	},
	{
		targetType: 'kanji',
		id: 'pool_k_haku_clap',
		headword: '拍',
		reading: 'ハク・ヒョウ',
		sinoVi: 'PHÁCH',
		meaningVi: 'Vỗ tay, nhịp phách (bộ Thủ 扌)'
	},
	{
		targetType: 'kanji',
		id: 'pool_k_kan_hall',
		headword: '館',
		reading: 'カン',
		sinoVi: 'QUÁN',
		meaningVi: 'Tòa nhà công cộng, thư viện'
	},
	{
		targetType: 'kanji',
		id: 'pool_k_kan_pipe',
		headword: '管',
		reading: 'カン・くだ',
		sinoVi: 'QUẢN',
		meaningVi: 'Quản lý, đường ống dẫn (bộ Trúc 竹)'
	},
	{
		targetType: 'kanji',
		id: 'pool_k_hi_tired',
		headword: '疲',
		reading: 'ヒ・つかれる',
		sinoVi: 'BÌ',
		meaningVi: 'Mệt mỏi, kiệt sức (bộ Nạch 疒)'
	},
	{
		targetType: 'grammar',
		id: 'pool_ba',
		headword: '〜ば',
		reading: 'ば',
		meaningVi: 'Nếu..., chỉ cần... (điều kiện giả định logic chung)'
	},
	{
		targetType: 'grammar',
		id: 'pool_nara',
		headword: '〜なら',
		reading: 'なら',
		meaningVi: 'Nếu bạn định... (đón chủ đề để khuyên nhủ)'
	},
	{
		targetType: 'grammar',
		id: 'pool_node',
		headword: '〜ので',
		reading: 'ので',
		meaningVi: 'Do..., vì... (lý do khách quan, mềm mỏng lịch sự)'
	},
	{
		targetType: 'grammar',
		id: 'pool_noni',
		headword: '〜のに',
		reading: 'のに',
		meaningVi: 'Mặc dù... thế mà lại... (bất ngờ, tiếc nuối)'
	},
	{
		targetType: 'grammar',
		id: 'pool_temo',
		headword: '〜ても',
		reading: 'ても',
		meaningVi: 'Cho dù... thì vẫn không đổi (giả định nhượng bộ)'
	},
	{
		targetType: 'grammar',
		id: 'pool_tameni',
		headword: '〜ために',
		reading: 'ために',
		meaningVi: 'Để... (mục đích với động từ có ý chí cùng chủ ngữ)'
	},
	{
		targetType: 'grammar',
		id: 'pool_youni',
		headword: '〜ように',
		reading: 'ように',
		meaningVi: 'Để có thể / Để không bị (động từ khả năng, V-ない)'
	},
	{
		targetType: 'grammar',
		id: 'pool_shika',
		headword: '〜しか〜ない',
		reading: 'しか〜ない',
		meaningVi: 'Chỉ còn có... (nhấn mạnh ít ỏi, bắt buộc đi phủ định)'
	},
	{
		targetType: 'grammar',
		id: 'pool_bakari',
		headword: '〜ばかり',
		reading: 'ばかり',
		meaningVi: 'Suốt ngày chỉ toàn... (lặp lại thiên lệch)'
	},
	{
		targetType: 'grammar',
		id: 'pool_tearu',
		headword: '〜てある',
		reading: 'てある',
		meaningVi: 'Đã được làm sẵn và vẫn giữ trạng thái kết quả'
	},
	{
		targetType: 'grammar',
		id: 'pool_teoku',
		headword: '〜ておく',
		reading: 'ておく',
		meaningVi: 'Làm sẵn trước để chuẩn bị cho việc sắp tới'
	},
	{
		targetType: 'grammar',
		id: 'pool_bekida',
		headword: '〜べきだ',
		reading: 'べきだ',
		meaningVi: 'Nên..., đáng lẽ phải (theo đạo lý và trách nhiệm)'
	},
	{
		targetType: 'grammar',
		id: 'pool_wakeniwaikanai',
		headword: '〜わけにはいかない',
		reading: 'わけにはいかない',
		meaningVi: 'Không thể làm vì vướng đạo lý hoặc trách nhiệm xã hội'
	},
	{
		targetType: 'grammar',
		id: 'pool_zaruwoenai',
		headword: '〜ざるを得ない',
		reading: 'ざるをえない',
		meaningVi: 'Bất đắc dĩ buộc phải làm dù bản thân không muốn'
	},
	{
		targetType: 'grammar',
		id: 'pool_kanenai',
		headword: '〜かねない',
		reading: 'かねない',
		meaningVi: 'Rất có nguy cơ sẽ xảy ra hậu quả xấu'
	},
	{
		targetType: 'grammar',
		id: 'pool_kaneru',
		headword: '〜かねる',
		reading: 'かねる',
		meaningVi: 'Khó lòng mà đáp ứng được (từ chối khéo lịch sự)'
	},
	{
		targetType: 'grammar',
		id: 'pool_nimokakawarazu',
		headword: '〜にもかかわらず',
		reading: 'にもかかわらず',
		meaningVi: 'Bất chấp..., mặc dù... nhưng vẫn (văn viết trang trọng)'
	},
	{
		targetType: 'grammar',
		id: 'pool_wofumaete',
		headword: '〜を踏まえて',
		reading: 'をふまえて',
		meaningVi: 'Dựa trên nền tảng, cân nhắc kỹ thực tế trước đó'
	}
];

function deterministicHash(seed: string): number {
	let h = 2166136261;
	for (let i = 0; i < seed.length; i++) {
		h ^= seed.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return h >>> 0;
}

export function buildSmartMcqOptions(
	target: {
		id: string;
		targetType: KnowledgeItemType;
		headword: string;
		reading: string;
		sinoVi?: string;
		meaningVi: string;
		confusableHint?: { headword: string; meaningVi: string; reading?: string };
	},
	siblingPool: Array<{
		id: string;
		targetType: KnowledgeItemType;
		headword: string;
		reading: string;
		sinoVi?: string;
		meaningVi: string;
	}> = []
): McqOptionItem[] {
	const chosenDistractors: McqOptionItem[] = [];
	const usedMeanings = new Set<string>([target.meaningVi.trim().toLowerCase()]);

	if (
		target.confusableHint &&
		!usedMeanings.has(target.confusableHint.meaningVi.trim().toLowerCase())
	) {
		usedMeanings.add(target.confusableHint.meaningVi.trim().toLowerCase());
		chosenDistractors.push({
			id: `confusable:${target.confusableHint.headword}`,
			labelPrimary: target.confusableHint.meaningVi,
			labelSub: `Bẫy dễ nhầm: ${target.confusableHint.headword}`,
			isCorrect: false
		});
	}

	const mergedCandidates = [
		...siblingPool.filter((c) => c.targetType === target.targetType && c.headword !== target.headword),
		...FALLBACK_DISTRACTOR_POOL.filter(
			(c) => c.targetType === target.targetType && c.headword !== target.headword
		),
		...FALLBACK_DISTRACTOR_POOL.filter((c) => c.headword !== target.headword)
	];

	for (const cand of mergedCandidates) {
		if (chosenDistractors.length >= 3) break;
		const norm = cand.meaningVi.trim().toLowerCase();
		if (usedMeanings.has(norm)) continue;
		usedMeanings.add(norm);
		chosenDistractors.push({
			id: cand.id,
			labelPrimary: cand.meaningVi,
			labelSub: cand.sinoVi ? `${cand.headword} (${cand.sinoVi})` : cand.headword,
			isCorrect: false
		});
	}

	const allOptions: McqOptionItem[] = [
		{
			id: target.id,
			labelPrimary: target.meaningVi,
			labelSub: target.sinoVi ? `${target.reading} · ${target.sinoVi}` : target.reading,
			isCorrect: true
		},
		...chosenDistractors.slice(0, 3)
	];

	// Deterministic shuffle seeded by target.id + headword so UI doesn't jitter on reactive updates
	return allOptions
		.map((opt, index) => ({
			opt,
			sortKey: deterministicHash(`${target.id}:${opt.id}:${index}`)
		}))
		.sort((a, b) => a.sortKey - b.sortKey)
		.map((entry) => entry.opt);
}
