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
		ruleSummaryVi:
			'Họ chữ Hình thanh kinh điển nhất tiếng Nhật: chữ gốc 青 (THANH) truyền âm On セイ cho toàn bộ anh em có đuôi -ANH/-INH, chỉ đổi Bộ thủ bên trái để phân nhánh ý nghĩa!',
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
					{
						word: '清潔',
						reading: 'せいけつ',
						ruby: '[清潔]{せいけつ}',
						meaningVi: 'Sạch sẽ, vệ sinh'
					}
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
					{
						word: '晴天',
						reading: 'せいてん',
						ruby: '[晴天]{せいてん}',
						meaningVi: 'Trời quang mây tạnh'
					}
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
					{
						word: '精算',
						reading: 'せいさん',
						ruby: '[精算]{せいさん}',
						meaningVi: 'Thanh quyết toán vé/chi phí'
					}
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
					{
						word: '請求',
						reading: 'せいきゅう',
						ruby: '[請求]{せいきゅう}',
						meaningVi: 'Yêu cầu thanh toán, đòi hỏi'
					}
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
			}
		]
	},
	{
		clusterId: 'phon_ji_tera_寺',
		phoneticRoot: '寺',
		rootSinoVi: 'TỰ',
		primaryOnyomi: 'ジ / シ',
		ruleBadgeVi: 'Cụm chữ sinh đôi dễ nhầm nét: 待 ⇄ 持 ⇄ 時 ⇄ 詩',
		ruleSummaryVi:
			'Các chữ mang thanh phù 寺 (TỰ — ngôi chùa) đều xoay quanh âm On ジ (TỰ/TRÌ/THỜI) hoặc シ (THI). Rất dễ nhìn nhầm bộ Hành 彳 (đi đứng → chờ đợi 待) với bộ Thủ 扌 (bàn tay → cầm nắm 持)!',
		members: [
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
				radicalMeaningVi: 'Bộ Hành (Bước chân đứng chờ)',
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
			}
		]
	},
	{
		clusterId: 'phon_dou_onaji_同',
		phoneticRoot: '同',
		rootSinoVi: 'ĐỒNG',
		primaryOnyomi: 'ドウ',
		ruleBadgeVi: 'Vần -ÔNG / -ỘNG → Trường âm ドウ (DŌ) 100%',
		ruleSummaryVi:
			'Mọi chữ Hán chứa thành phần 同 (ĐỒNG) đều đọc âm On là ドウ (trường âm ō). Học 1 chữ đọc thông suốt từ N5 tới N2.',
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
			}
		]
	},
	{
		clusterId: 'phon_kou_takumi_工',
		phoneticRoot: '工',
		rootSinoVi: 'CÔNG',
		primaryOnyomi: 'コウ',
		secondaryOnyomi: 'ク',
		ruleBadgeVi: 'Vần -ÔNG / -ỒNG → Trường âm コウ (KŌ)',
		ruleSummaryVi:
			'Thanh phù 工 (CÔNG) giữ âm On コウ cực kỳ ổn định qua các chữ Công nghiệp, Không trung, Cống hiến, Hồng trà.',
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
					{
						word: '貢献',
						reading: 'こうけん',
						ruby: '[貢献]{こうけん}',
						meaningVi: 'Cống hiến, đóng góp'
					}
				]
			}
		]
	},
	{
		clusterId: 'phon_kou_majiwaru_交',
		phoneticRoot: '交',
		rootSinoVi: 'GIAO',
		primaryOnyomi: 'コウ',
		ruleBadgeVi: 'Âm GIAO / HIỆU → Trường âm コウ (KŌ) 100%',
		ruleSummaryVi:
			'Toàn bộ gia đình mang thanh phù 交 (GIAO) đều đọc âm On là コウ: Giao thông (交通), Trường học (学校), Hiệu quả (効果), Ngoại ô (郊外).',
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
		id: 'cluster_cond_to_ba_tara_nara',
		axisCode: 'condition',
		axisTitleVi: 'Giả định & Điều kiện: 〜と · 〜ば · 〜たら · 〜なら',
		summaryVi:
			'Bẫy kinh điển JLPT N4–N3: Kiểm tra xem vế sau có chứa Ý chí / Mệnh lệnh / Nhờ vả (〜てください / 〜たい / 〜よう) hay không!',
		dimensionLabelsVi: ['Cấu trúc nối', 'Vế sau dùng Mệnh lệnh/Ý chí?', 'Sắc thái cốt lõi'],
		items: [
			{
				grammarId: 'gram_to_cond',
				pattern: '〜と',
				jlptLevel: 'N4',
				coreNuanceVi: 'Quy luật tự nhiên, máy móc, sự thật tất yếu 100%',
				dimensionValues: {
					'Cấu trúc nối': 'V-る / V-ない + と',
					'Vế sau dùng Mệnh lệnh/Ý chí?': '✗ CẤM TUYỆT ĐỐI',
					'Sắc thái cốt lõi': 'Hễ A xảy ra là tự khắc kéo theo B'
				},
				sampleJpRuby: '[春]{はる}になると、[桜]{さくら}が[咲]{さ}く。',
				sampleVi: 'Hễ mùa xuân sang là hoa anh đào nở.'
			},
			{
				grammarId: 'gram_ba_cond',
				pattern: '〜ば',
				jlptLevel: 'N4',
				coreNuanceVi: 'Điều kiện giả định logic chung, tục ngữ, điều kiện cần',
				dimensionValues: {
					'Cấu trúc nối': 'V-えば / A-ければ',
					'Vế sau dùng Mệnh lệnh/Ý chí?': '✗ Hạn chế (chỉ được khi động từ trạng thái / khác chủ ngữ)',
					'Sắc thái cốt lõi': 'Nhấn mạnh điều kiện cần để đạt kết quả tốt'
				},
				sampleJpRuby: '[安]{やす}ければ、[買]{か}います。',
				sampleVi: 'Nếu rẻ thì tôi sẽ mua.'
			},
			{
				grammarId: 'gram_tara_cond',
				pattern: '〜たら',
				jlptLevel: 'N4',
				coreNuanceVi: 'Giả định 1 lần cụ thể; vế sau xảy ra SAU khi vế trước hoàn tất',
				dimensionValues: {
					'Cấu trúc nối': 'V-た / A-かった / N-だった + ら',
					'Vế sau dùng Mệnh lệnh/Ý chí?': '✓ ĐƯỢC PHÉP THOẢI MÁI',
					'Sắc thái cốt lõi': 'Đa năng nhất trong giao tiếp hằng ngày'
				},
				sampleJpRuby: '[駅]{えき}に[着]{つ}いたら、[電話]{でんわ}してください。',
				sampleVi: 'Khi nào tới nhà ga thì hãy gọi điện cho tôi nhé.'
			},
			{
				grammarId: 'gram_nara_cond',
				pattern: '〜なら',
				jlptLevel: 'N4',
				coreNuanceVi: 'Đón lấy chủ đề đối phương vừa nêu để khuyên nhủ / đề xuất',
				dimensionValues: {
					'Cấu trúc nối': 'V / A / N thể thường + なら',
					'Vế sau dùng Mệnh lệnh/Ý chí?': '✓ RẤT HAY DÙNG (khuyên nhủ)',
					'Sắc thái cốt lõi': 'Vế sau có thể làm TRƯỚC cả khi vế đầu diễn ra!'
				},
				sampleJpRuby: '[日本]{にほん}へ[行]{い}くなら、カメラを[買]{か}ったほうがいいよ。',
				sampleVi: 'Nếu bạn định đi Nhật thì nên mua máy ảnh (trước khi đi) đấy.'
			}
		]
	},
	{
		id: 'cluster_cause_kara_node_okage_sei',
		axisCode: 'cause_reason',
		axisTitleVi: 'Nguyên nhân & Hệ quả: 〜から · 〜ので · 〜おかげで · 〜せいで',
		summaryVi:
			'Phân biệt theo 2 trục: (1) Chủ quan cá nhân vs Khách quan lịch sự, và (2) Kết quả tích cực biết ơn vs Kết quả tiêu cực đổ lỗi.',
		dimensionLabelsVi: ['Cấu trúc nối', 'Thái độ / Cảm xúc', 'Vế sau dùng Mệnh lệnh/Rủ rê?'],
		items: [
			{
				grammarId: 'gram_kara',
				pattern: '〜から',
				jlptLevel: 'N5',
				coreNuanceVi: 'Lý do chủ quan của người nói, giải thích thẳng thắn',
				dimensionValues: {
					'Cấu trúc nối': 'Thể thường / Thể lịch sự + から',
					'Thái độ / Cảm xúc': 'Trung tính · Chủ quan',
					'Vế sau dùng Mệnh lệnh/Rủ rê?': '✓ Được phép (〜ましょう / 〜てください)'
				},
				sampleJpRuby: '[時間]{じかん}がないから、[急]{いそ}ぎましょう。',
				sampleVi: 'Vì không có thời gian nên chúng ta nhanh lên nào.'
			},
			{
				grammarId: 'gram_node',
				pattern: '〜ので',
				jlptLevel: 'N4',
				coreNuanceVi: 'Lý do khách quan, mềm mỏng, hay dùng khi xin phép/từ chối khéo',
				dimensionValues: {
					'Cấu trúc nối': 'Thể thường (N/Aな + な) + ので',
					'Thái độ / Cảm xúc': 'Lịch sự · Khách quan',
					'Vế sau dùng Mệnh lệnh/Rủ rê?': '✗ Không dùng mệnh lệnh gắt'
				},
				sampleJpRuby: '[用事]{ようじ}があるので、[先]{さき}に[失礼]{しつれい}します。',
				sampleVi: 'Do có việc bận nên tôi xin phép về trước ạ.'
			},
			{
				grammarId: 'gram_okagede',
				pattern: '〜おかげで',
				jlptLevel: 'N3',
				coreNuanceVi: 'Nhờ ơn ai / điều gì mà đạt được kết quả TỐT ĐẸP',
				dimensionValues: {
					'Cấu trúc nối': 'V/A thường · N + の + おかげで',
					'Thái độ / Cảm xúc': '⊕ Tích cực · Biết ơn',
					'Vế sau dùng Mệnh lệnh/Rủ rê?': '✗ Vế sau là kết quả đã/sắp đạt'
				},
				sampleJpRuby: '[先生]{せんせい}のおかげで、[試験]{しけん}に[合格]{ごうかく}しました。',
				sampleVi: 'Nhờ ơn thầy cô mà em đã thi đỗ kỳ thi.'
			},
			{
				grammarId: 'gram_seide',
				pattern: '〜せいで',
				jlptLevel: 'N3',
				coreNuanceVi: 'Tại vì ai / điều gì mà dẫn tới kết quả XẤU, đáng tiếc',
				dimensionValues: {
					'Cấu trúc nối': 'V/A thường · N + の + せいで',
					'Thái độ / Cảm xúc': '⊖ Tiêu cực · Trách móc / Tiếc nuối',
					'Vế sau dùng Mệnh lệnh/Rủ rê?': '✗ Vế sau là hậu quả xấu'
				},
				sampleJpRuby: '[雨]{あめ}のせいで、[試合]{しあい}が[中止]{ちゅうし}になった。',
				sampleVi: 'Tại trời mưa mà trận đấu bị hủy mất.'
			}
		]
	},
	{
		id: 'cluster_scope_dake_shika_bakari',
		axisCode: 'scope_emphasis',
		axisTitleVi: 'Giới hạn & Thiên lệch: 〜だけ · 〜しか〜ない · 〜ばかり',
		summaryVi:
			'Cùng dịch là "chỉ / toàn là" trong tiếng Việt nhưng sắc thái chủ quan và đuôi câu khẳng định/phủ định khác hẳn nhau.',
		dimensionLabelsVi: ['Đuôi động từ đi kèm', 'Cảm nhận người nói', 'Ý nghĩa cốt lõi'],
		items: [
			{
				grammarId: 'gram_dake',
				pattern: '〜だけ',
				jlptLevel: 'N4',
				coreNuanceVi: 'Chỉ bấy nhiêu (mô tả số lượng/phạm vi trung tính khách quan)',
				dimensionValues: {
					'Đuôi động từ đi kèm': 'Khẳng định hoặc Phủ định đều được',
					'Cảm nhận người nói': 'Trung tính (không chê ít)',
					'Ý nghĩa cốt lõi': 'Giới hạn đúng ở mức đó'
				},
				sampleJpRuby: '[水]{みず}だけ[飲]{の}みました。',
				sampleVi: 'Tôi chỉ uống nước thôi.'
			},
			{
				grammarId: 'gram_shika',
				pattern: '〜しか〜ない',
				jlptLevel: 'N4',
				coreNuanceVi: 'Chỉ còn có... (chê ít, không đủ so với mong đợi)',
				dimensionValues: {
					'Đuôi động từ đi kèm': 'BẮT BUỘC đi với Phủ định (〜ない)',
					'Cảm nhận người nói': 'Thấy ít ỏi, thiếu thốn',
					'Ý nghĩa cốt lõi': 'Ngoài X ra không còn gì khác'
				},
				sampleJpRuby: '[千円]{せんえん}しか[持]{も}っていません。',
				sampleVi: 'Tôi chỉ còn đúng 1.000 yên trong người thôi.'
			},
			{
				grammarId: 'gram_bakari',
				pattern: '〜ばかり',
				jlptLevel: 'N4',
				coreNuanceVi: 'Toàn là / suốt ngày chỉ làm X (thiên lệch lặp đi lặp lại)',
				dimensionValues: {
					'Đuôi động từ đi kèm': 'N + ばかり / V-て + ばかりいる',
					'Cảm nhận người nói': 'Phê phán nhẹ sự mất cân đối',
					'Ý nghĩa cốt lõi': 'Lặp đi lặp lại một thứ duy nhất'
				},
				sampleJpRuby: '[弟]{おとうと}はゲームをしてばかりいる。',
				sampleVi: 'Em trai tôi suốt ngày chỉ toàn chơi game.'
			}
		]
	},
	{
		id: 'cluster_conjecture_sou_you_rashii',
		axisCode: 'conjecture',
		axisTitleVi: 'Suy đoán & Cảm quan: 〜そうだ · 〜ようだ · 〜らしい',
		summaryVi:
			'Phân biệt nguồn thông tin: nhìn trực diện ngay trước mắt (そうだ), suy luận tổng hợp từ dấu hiệu (ようだ) hay tin có căn cứ khách quan (らしい).',
		dimensionLabelsVi: ['Cách chia với Tính từ -i', 'Nguồn căn cứ suy đoán', 'Độ khách quan'],
		items: [
			{
				grammarId: 'gram_souda_look',
				pattern: '〜そうだ (Trông có vẻ)',
				jlptLevel: 'N4',
				coreNuanceVi: 'Nhìn bằng mắt thấy ngay dấu hiệu sắp xảy ra hoặc vẻ bề ngoài',
				dimensionValues: {
					'Cách chia với Tính từ -i': 'Bỏ い + そうだ (おいしそうだ, いい → よさそうだ)',
					'Nguồn căn cứ suy đoán': 'Thị giác trực tiếp ngay tại chỗ',
					'Độ khách quan': 'Cảm nhận tức thời của người nói'
				},
				sampleJpRuby: 'このケーキはおいしそうですね。',
				sampleVi: 'Chiếc bánh kem này trông ngon quá nhỉ.'
			},
			{
				grammarId: 'gram_youda',
				pattern: '〜ようだ',
				jlptLevel: 'N4',
				coreNuanceVi: 'Hình như / Dường như (suy luận từ âm thanh, cảm giác, bối cảnh)',
				dimensionValues: {
					'Cách chia với Tính từ -i': 'Giữ い + ようだ (おいしいようだ)',
					'Nguồn căn cứ suy đoán': '5 giác quan + suy luận chủ quan',
					'Độ khách quan': 'Suy đoán cẩn trọng của cá nhân'
				},
				sampleJpRuby: '[隣]{となり}の[部屋]{へや}に[誰]{だれ}かいるようだ。',
				sampleVi: 'Hình như có ai đó ở phòng bên cạnh (nghe thấy tiếng động).'
			},
			{
				grammarId: 'gram_rashii',
				pattern: '〜らしい',
				jlptLevel: 'N4',
				coreNuanceVi: 'Nghe nói hình như / Đúng chất (dựa trên tin tức, lời đồn có cơ sở)',
				dimensionValues: {
					'Cách chia với Tính từ -i': 'Giữ い + らしい (おいしいらしい)',
					'Nguồn căn cứ suy đoán': 'Thông tin nghe được / dữ kiện bên ngoài',
					'Độ khách quan': 'Khách quan cao, người nói không tự bịa'
				},
				sampleJpRuby: 'あの[店]{みせ}のラーメンは[有名]{ゆうめい}らしい。',
				sampleVi: 'Nghe bảo mì Ramen ở quán kia nổi tiếng lắm.'
			}
		]
	},
	{
		id: 'cluster_giving_ageru_kureru_morau',
		axisCode: 'giving_receiving',
		axisTitleVi: 'Cho – Nhận Ân huệ: 〜てあげる · 〜てくれる · 〜てもらう',
		summaryVi:
			'Ai là chủ ngữ (〜は/が) và hướng mũi tên hành động đi ra khỏi tôi hay hướng về phía tôi?',
		dimensionLabelsVi: ['Chủ ngữ thực hiện (〜は/が)', 'Người nhận lợi ích', 'Mẹo tránh thất lễ'],
		items: [
			{
				grammarId: 'gram_te_ageru',
				pattern: '〜てあげる',
				jlptLevel: 'N4',
				coreNuanceVi: 'Tôi (hoặc người phe tôi) làm giúp cho người khác',
				dimensionValues: {
					'Chủ ngữ thực hiện (〜は/が)': 'Tôi / Người thân → Đối phương (に)',
					'Người nhận lợi ích': 'Đối phương / Người thứ 3',
					'Mẹo tránh thất lễ': 'Tránh nói thẳng với cấp trên (nghe kể công — thay bằng 〜ましょうか)'
				},
				sampleJpRuby: '[友達]{ともだち}に[荷物]{にもつ}を[持]{も}ってあげた。',
				sampleVi: 'Tôi đã xách đồ giúp bạn.'
			},
			{
				grammarId: 'gram_te_kureru',
				pattern: '〜てくれる',
				jlptLevel: 'N4',
				coreNuanceVi: 'Người khác chủ động làm giúp cho TÔI (hàm ý cảm kích)',
				dimensionValues: {
					'Chủ ngữ thực hiện (〜は/が)': 'Đối phương (が/は) → Cho tôi',
					'Người nhận lợi ích': 'Tôi / Người thân của tôi',
					'Mẹo tránh thất lễ': 'Thể hiện lòng biết ơn rất tự nhiên'
				},
				sampleJpRuby: '[母]{はは}がお[弁当]{べんとう}を[作]{つく}ってくれた。',
				sampleVi: 'Mẹ đã làm cơm hộp cho tôi.'
			},
			{
				grammarId: 'gram_te_morau',
				pattern: '〜てもらう (〜ていただく)',
				jlptLevel: 'N4',
				coreNuanceVi: 'Tôi nhận được sự giúp đỡ từ ai đó (thường do tôi nhờ)',
				dimensionValues: {
					'Chủ ngữ thực hiện (〜は/が)': 'Tôi (は) nhận từ Đối phương (に)',
					'Người nhận lợi ích': 'Tôi (người đứng làm chủ ngữ câu)',
					'Mẹo tránh thất lễ': 'Với thầy cô/cấp trên nâng lên 〜ていただく'
				},
				sampleJpRuby: '[先輩]{せんぱい}に[日本語]{にほんご}を[教]{おし}えてもらった。',
				sampleVi: 'Tôi được tiền bối chỉ dạy tiếng Nhật cho.'
			}
		]
	},
	{
		id: 'cluster_purpose_tameni_youni',
		axisCode: 'purpose',
		axisTitleVi: 'Mục đích: 〜ために vs 〜ように',
		summaryVi:
			'Kiểm tra động từ đứng ngay trước: có tự kiểm soát bằng ý chí được không (買う → ために) hay là trạng thái khả năng/phủ định (話せる / 忘れない → ように)?',
		dimensionLabelsVi: ['Động từ đứng trước', 'Chủ ngữ hai vế', 'Ví dụ nhận diện 1 giây'],
		items: [
			{
				grammarId: 'gram_tameni_purpose',
				pattern: '〜ために',
				jlptLevel: 'N4',
				coreNuanceVi: 'Để thực hiện mục tiêu có chủ đích rõ ràng (hoặc Danh từ + のために)',
				dimensionValues: {
					'Động từ đứng trước': 'Động từ Ý CHÍ (V-る) hoặc N + の',
					'Chủ ngữ hai vế': 'Bắt buộc CÙNG chủ ngữ',
					'Ví dụ nhận diện 1 giây': '家を買うために / 健康のために'
				},
				sampleJpRuby: '[日本]{にほん}へ[留学]{りゅうがく}するために、[貯金]{ちょきん}しています。',
				sampleVi: 'Tôi đang tiết kiệm tiền để đi du học Nhật Bản.'
			},
			{
				grammarId: 'gram_youni_purpose',
				pattern: '〜ように',
				jlptLevel: 'N4',
				coreNuanceVi: 'Để đạt tới trạng thái có thể làm được / để khỏi bị...',
				dimensionValues: {
					'Động từ đứng trước': 'Động từ KHẢ NĂNG / Tự động từ / V-ない',
					'Chủ ngữ hai vế': 'Cùng hoặc khác chủ ngữ đều được',
					'Ví dụ nhận diện 1 giây': '話せるように / 忘れないように'
				},
				sampleJpRuby: '[忘]{わす}れないように、メモをしておきます。',
				sampleVi: 'Tôi ghi chú sẵn để khỏi quên.'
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

const FALLBACK_DISTRACTOR_POOL: Array<{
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
		meaningVi: 'Chờ đợi, kỳ vọng (bộ Hành 彳)'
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
