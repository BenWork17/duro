import type { AISuggestedReply, JlptLevel } from '$types/contracts';

export type TutorTargetType = 'vocab' | 'kanji' | 'grammar' | 'sentence' | 'jlpt_question';

export interface SmartPromptChip {
	id: string;
	labelVi: string;
	questionVi: string;
}

export const SMART_PROMPT_CHIPS_BY_TYPE: Record<TutorTargetType, SmartPromptChip[]> = {
	vocab: [
		{
			id: 'vocab_synonyms',
			labelVi: 'Phân biệt từ đồng nghĩa',
			questionVi: 'Phân biệt từ này với các từ đồng nghĩa dễ nhầm trong tiếng Nhật cho người Việt.'
		},
		{
			id: 'vocab_nuance',
			labelVi: 'Sắc thái & Văn phong',
			questionVi: 'Giải thích sắc thái tự nhiên, văn nói hay văn viết và lỗi người Việt hay dùng sai.'
		},
		{
			id: 'vocab_collocations',
			labelVi: 'Collocations đi kèm',
			questionVi: 'Liệt kê các cụm từ đi kèm (collocations) và trợ từ chuẩn hay xuất hiện nhất.'
		},
		{
			id: 'vocab_examples_3',
			labelVi: 'Đặt 3 câu ví dụ',
			questionVi: 'Đặt 3 câu ví dụ thực tế từ dễ đến tự nhiên theo cấp độ JLPT của tôi.'
		}
	],
	kanji: [
		{
			id: 'kanji_etymology',
			labelVi: 'Câu chuyện triết tự Hán Việt',
			questionVi: 'Chiết tự bộ thủ và tạo câu chuyện dễ nhớ gắn với âm Hán Việt của chữ Kanji này.'
		},
		{
			id: 'kanji_hanviet_on',
			labelVi: 'Quy tắc Hán Việt → Âm On',
			questionVi: 'Chỉ ra quy tắc chuyển âm từ Hán Việt sang Âm On và các chữ cùng họ thanh phù.'
		},
		{
			id: 'kanji_confusable',
			labelVi: 'Kanji dễ nhìn nhầm',
			questionVi: 'So sánh chữ Kanji này với các chữ Hán có hình dáng gần giống dễ bị nhầm nét.'
		},
		{
			id: 'kanji_compounds',
			labelVi: 'Từ ghép hay thi JLPT',
			questionVi: 'Tổng hợp các từ ghép quan trọng nhất của chữ Kanji này hay ra trong đề JLPT.'
		}
	],
	grammar: [
		{
			id: 'grammar_contrast',
			labelVi: 'Ma trận đối chiếu mẫu dễ nhầm',
			questionVi: 'Lập bảng ma trận đối chiếu mẫu ngữ pháp này với các mẫu tương đồng dễ nhầm.'
		},
		{
			id: 'grammar_forbidden',
			labelVi: 'Khi nào CẤM dùng?',
			questionVi: 'Chỉ rõ các trường hợp CẤM dùng mẫu ngữ pháp này (cặp câu Đúng vs Sai).'
		},
		{
			id: 'grammar_kaiwa',
			labelVi: 'Ví dụ hội thoại thực tế',
			questionVi: 'Đặt đoạn hội thoại ngắn tự nhiên sử dụng đúng sắc thái của mẫu ngữ pháp này.'
		}
	],
	sentence: [
		{
			id: 'sentence_sov',
			labelVi: 'Mổ xẻ mệnh đề SOV câu dài',
			questionVi: 'Tách xương sống Chủ ngữ – Định ngữ – Vị ngữ cuối câu (SOV) của câu tiếng Nhật này.'
		},
		{
			id: 'sentence_particles',
			labelVi: 'Giải thích từng trợ từ',
			questionVi: 'Giải thích vai trò ngữ pháp của từng trợ từ và cách chia thể trong câu này.'
		},
		{
			id: 'sentence_simplify',
			labelVi: 'Diễn đạt lại chuẩn N5–N4',
			questionVi: 'Viết lại ý chính của câu này bằng từ vựng và cấu trúc N5–N4 đơn giản, dễ hiểu hơn.'
		}
	],
	jlpt_question: [
		{
			id: 'jlpt_trap',
			labelVi: 'Vì sao đáp án đã chọn bị bẫy?',
			questionVi: 'Giải thích rõ vì sao phương án tôi chọn lại rơi vào bẫy của đề thi JLPT.'
		},
		{
			id: 'jlpt_clue',
			labelVi: 'Dấu hiệu nhận biết nhanh',
			questionVi: 'Chỉ ra từ khóa hoặc quy tắc kết nối trong câu giúp chọn đúng đáp án trong 10 giây.'
		},
		{
			id: 'jlpt_drill',
			labelVi: 'Ra 1 câu tương tự thử lại',
			questionVi: 'Tạo thêm 1 câu trắc nghiệm ngắn cùng bẫy ngữ pháp này để tôi kiểm tra lại.'
		}
	]
};

export interface ScenarioVocabHint {
	word: string;
	reading: string;
	rubyNotation: string;
	sinoVi?: string;
	meaningVi: string;
}

export interface ScenarioMissionDef {
	id: string;
	labelVi: string;
	matchKeywords: string[];
	nextAiReplyRuby: string;
	nextAiReplyVi: string;
	nextSuggestions: AISuggestedReply[];
}

export interface KaiwaScenario {
	id: string;
	jlptLevel: JlptLevel;
	isFreeSample?: boolean;
	categoryVi: string;
	titleVi: string;
	aiPersonaVi: string;
	guardrailVi: string;
	openingRuby: string;
	openingVi: string;
	keyVocab: ScenarioVocabHint[];
	initialSuggestions: AISuggestedReply[];
	missions: [ScenarioMissionDef, ScenarioMissionDef, ScenarioMissionDef];
}

export const KAIWA_SCENARIOS: KaiwaScenario[] = [
	{
		id: 'konbini-n5',
		jlptLevel: 'N5',
		isFreeSample: true,
		categoryVi: 'Đời sống Nhật Bản',
		titleVi: 'Mua cơm hộp & Thanh toán PayPay ở Konbini',
		aiPersonaVi: 'Nhân viên cửa hàng tiện lợi (nói chậm, rõ chữ)',
		guardrailVi: 'Giới hạn từ vựng N5, câu ngắn 1 mệnh đề, thể 〜ます / 〜てください.',
		openingRuby:
			'いらっしゃいませ！お[弁当]{べんとう}ですね。温めますか？',
		openingVi: 'Xin kính chào quý khách! Là cơm hộp Bento phải không ạ. Quý khách có muốn hâm nóng không?',
		keyVocab: [
			{
				word: 'お弁当',
				reading: 'おべんとう',
				rubyNotation: 'お[弁当]{べんとう}',
				sinoVi: 'BIỆN ĐƯƠNG',
				meaningVi: 'Cơm hộp Bento'
			},
			{
				word: '温める',
				reading: 'あたためる',
				rubyNotation: '[温]{あたた}める',
				sinoVi: 'ÔN',
				meaningVi: 'Hâm nóng (thức ăn)'
			},
			{
				word: '袋',
				reading: 'ふくろ',
				rubyNotation: '[袋]{ふくろ}',
				sinoVi: 'ĐẠI',
				meaningVi: 'Túi nilon / túi đựng'
			},
			{
				word: 'お箸',
				reading: 'おはし',
				rubyNotation: 'お[箸]{はし}',
				sinoVi: 'TRỨ',
				meaningVi: 'Đôi đũa'
			}
		],
		initialSuggestions: [
			{
				level: 'basic',
				labelVi: 'Mức 1 (Ngắn gọn)',
				japaneseRubyText: 'はい、お[願]{ねが}いします。'
			},
			{
				level: 'standard',
				labelVi: 'Mức 2 (Chuẩn N5)',
				japaneseRubyText: 'はい、このお[弁当]{べんとう}を[温]{あたた}めてください。'
			},
			{
				level: 'native',
				labelVi: 'Mức 3 (Tự nhiên)',
				japaneseRubyText: 'お[願]{ねが}いします。あと、お[箸]{はし}も[一膳]{いちぜん}もらえますか。'
			}
		],
		missions: [
			{
				id: 'konbini-m1',
				labelVi: '1. Nhờ nhân viên hâm nóng cơm hộp Bento',
				matchKeywords: ['温', 'あたた', 'お願い', 'おねがい', 'はい', '弁当', 'べんとう'],
				nextAiReplyRuby:
					'かしこまりました、お[弁当]{べんとう}を[温]{あたた}めますね。レジ[袋]{ぶくろ}はご[利用]{りよう}ですか？',
				nextAiReplyVi: 'Vâng ạ, tôi sẽ hâm nóng cơm hộp ngay. Quý khách có dùng túi nilon không ạ?',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Mức 1 (Ngắn gọn)',
						japaneseRubyText: '[袋]{ふくろ}はいりません。お[箸]{はし}をください。'
					},
					{
						level: 'standard',
						labelVi: 'Mức 2 (Chuẩn N5)',
						japaneseRubyText: '[袋]{ふくろ}は[大丈夫]{だいじょうぶ}です。お[箸]{はし}を[一]{ひと}つお[願]{ねが}いします。'
					},
					{
						level: 'native',
						labelVi: 'Mức 3 (Tự nhiên)',
						japaneseRubyText: '[袋]{ふくろ}は[結構]{けっこう}です。お[箸]{はし}だけつけてください。'
					}
				]
			},
			{
				id: 'konbini-m2',
				labelVi: '2. Từ chối túi nilon nhưng xin 1 đôi đũa',
				matchKeywords: ['袋', 'ふくろ', 'いりません', '大丈夫', '結構', '箸', 'はし'],
				nextAiReplyRuby:
					'はい、お[箸]{はし}をお[入]{い}れしますね。お[会計]{かいけい}は[五百八十円]{ごひゃくはちじゅうえん}になります。お[支払]{しはら}いはどうなさいますか？',
				nextAiReplyVi: 'Vâng, tôi xin gửi kèm đũa ạ. Tổng cộng là 580 yên. Quý khách thanh toán bằng hình thức nào ạ?',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Mức 1 (Ngắn gọn)',
						japaneseRubyText: 'PayPayでもいいですか？'
					},
					{
						level: 'standard',
						labelVi: 'Mức 2 (Chuẩn N5)',
						japaneseRubyText: 'PayPayで[払]{はら}いたいです。'
					},
					{
						level: 'native',
						labelVi: 'Mức 3 (Tự nhiên)',
						japaneseRubyText: 'PayPayでお[願]{ねが}いします！バーコードを[見]{み}せますね。'
					}
				]
			},
			{
				id: 'konbini-m3',
				labelVi: '3. Hỏi thanh toán bằng PayPay / Mã QR',
				matchKeywords: ['paypay', 'ペイペイ', 'qr', 'コード', '払', 'はら', 'カード'],
				nextAiReplyRuby:
					'はい、PayPayですね！ピッ！ ありがとうございました。お[気]{き}をつけてお[帰]{かえ}りくださいませ！',
				nextAiReplyVi: 'Vâng, PayPay ạ! *Bíp* Xin cảm ơn quý khách rất nhiều. Chúc quý khách về bình an ạ!',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Cảm ơn ra về',
						japaneseRubyText: 'ありがとうございます！'
					},
					{
						level: 'standard',
						labelVi: 'Chuẩn lịch sự',
						japaneseRubyText: 'どうもありがとうございました。'
					},
					{
						level: 'native',
						labelVi: 'Tự nhiên',
						japaneseRubyText: 'ありがとうございます、ごちそうさま！'
					}
				]
			}
		]
	},
	{
		id: 'izakaya-n5',
		jlptLevel: 'N5',
		isFreeSample: true,
		categoryVi: 'Ẩm thực & Giao tiếp',
		titleVi: 'Gọi món & Tính tiền tại Quán Izakaya / Ramen',
		aiPersonaVi: 'Đầu bếp / Nhân viên quán Izakaya thân thiện',
		guardrailVi: 'Mẫu câu đếm người 〜人, gọi món 〜をください, hỏi tính tiền お会計.',
		openingRuby:
			'いらっしゃいませ！[何名様]{なんめいさま}ですか？カウンターとテーブル、どちらがいいですか？',
		openingVi: 'Xin chào mừng quý khách! Quý khách đi mấy người ạ? Quầy bar hay bàn riêng quý khách thích chỗ nào hơn?',
		keyVocab: [
			{
				word: '二人',
				reading: 'ふたり',
				rubyNotation: '[二人]{ふたり}',
				sinoVi: 'NHỊ NHÂN',
				meaningVi: 'Hai người (đếm đặc biệt)'
			},
			{
				word: '注文',
				reading: 'ちゅうもん',
				rubyNotation: '[注文]{ちゅうもん}',
				sinoVi: 'CHÚ VĂN',
				meaningVi: 'Gọi món / Đặt hàng'
			},
			{
				word: 'お会計',
				reading: 'おかいけい',
				rubyNotation: 'お[会計]{かいけい}',
				sinoVi: 'HỘI KẾ',
				meaningVi: 'Thanh toán / Tính tiền'
			}
		],
		initialSuggestions: [
			{
				level: 'basic',
				labelVi: 'Mức 1 (Ngắn gọn)',
				japaneseRubyText: '[二人]{ふたり}です。テーブルがいいです。'
			},
			{
				level: 'standard',
				labelVi: 'Mức 2 (Chuẩn N5)',
				japaneseRubyText: '[二人]{ふたり}です。テーブルの[席]{せき}をお[願]{ねが}いします。'
			},
			{
				level: 'native',
				labelVi: 'Mức 3 (Tự nhiên)',
				japaneseRubyText: '[二人]{ふたり}なんですけど、テーブル[席]{せき}は[空]{あ}いていますか？'
			}
		],
		missions: [
			{
				id: 'izakaya-m1',
				labelVi: '1. Cho biết đi 2 người và xin ngồi bàn (テーブル)',
				matchKeywords: ['二人', 'ふたり', '2人', 'テーブル', '席', 'せき', '一人', 'ひとり'],
				nextAiReplyRuby:
					'はい、[二人]{ふたり}ですね！こちらのテーブルへどうぞ。ご[注文]{ちゅうもん}はお[決]{き}まりですか？',
				nextAiReplyVi: 'Vâng, 2 vị ạ! Xin mời ngồi bàn này. Quý khách đã chọn được món chưa ạ?',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Mức 1 (Ngắn gọn)',
						japaneseRubyText: 'ラーメンと[水]{みず}をください。'
					},
					{
						level: 'standard',
						labelVi: 'Mức 2 (Chuẩn N5)',
						japaneseRubyText: '[味噌]{みそ}ラーメンを[二]{ふた}つと、お[水]{みず}をお[願]{ねが}いします。'
					},
					{
						level: 'native',
						labelVi: 'Mức 3 (Tự nhiên)',
						japaneseRubyText: 'すみません、ラーメン[二]{ふた}つと[餃子]{ぎょうざ}を[一皿]{ひとさら}ください。'
					}
				]
			},
			{
				id: 'izakaya-m2',
				labelVi: '2. Gọi món chính kèm nước uống',
				matchKeywords: ['ラーメン', 'ください', '水', 'みず', 'お茶', 'ビール', '餃子', 'お願い'],
				nextAiReplyRuby:
					'はい、よろこんで！…お[待]{ま}たせしました、どうぞごゆっくりお[召]{め}し[上]{あ}がりください！（食後）ほかにご[注文]{ちゅうもん}はありますか？',
				nextAiReplyVi: 'Dạ có ngay ạ! ...Xin lỗi để quý khách đợi, chúc quý khách ngon miệng! (Sau bữa ăn) Quý khách có gọi thêm gì nữa không ạ?',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Mức 1 (Ngắn gọn)',
						japaneseRubyText: 'いいえ。お[会計]{かいけい}をください。'
					},
					{
						level: 'standard',
						labelVi: 'Mức 2 (Chuẩn N5)',
						japaneseRubyText: '[大丈夫]{だいじょうぶ}です。すみません、お[会計]{かいけい}をお[願]{ねが}いします。'
					},
					{
						level: 'native',
						labelVi: 'Mức 3 (Tự nhiên)',
						japaneseRubyText: 'とてもおいしかったです！ごちそうさまでした、お[会計]{かいけい}お[願]{ねが}いします。'
					}
				]
			},
			{
				id: 'izakaya-m3',
				labelVi: '3. Khen ngon và nhờ nhân viên tính tiền (お会計)',
				matchKeywords: ['会計', 'かいけい', 'ごちそうさま', 'おいしかった', '勘定', '払'],
				nextAiReplyRuby:
					'ありがとうございます！レジでのお[会計]{かいけい}になります。またのお[越]{こ}しをお[待]{ま}ちしております！',
				nextAiReplyVi: 'Cảm ơn quý khách nhiều lắm! Mời quý khách thanh toán tại quầy thu ngân. Hẹn gặp lại quý khách lần sau!',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Chào tạm biệt',
						japaneseRubyText: 'ありがとうございました。'
					},
					{
						level: 'standard',
						labelVi: 'Hẹn quay lại',
						japaneseRubyText: 'また[来]{き}ます。ありがとうございます！'
					},
					{
						level: 'native',
						labelVi: 'Bản xứ thân thiện',
						japaneseRubyText: 'ごちそうさまでした！また[来]{き}ますね。'
					}
				]
			}
		]
	},
	{
		id: 'clinic-n4',
		jlptLevel: 'N4',
		categoryVi: 'Y tế & Sức khỏe',
		titleVi: 'Khám bệnh tại Phòng khám (Mô tả triệu chứng)',
		aiPersonaVi: 'Bác sĩ phòng khám Nội khoa ân cần',
		guardrailVi: 'Mẫu câu N4: 〜から (từ khi), 〜が痛いです, 〜ので, 〜たほうがいいですか.',
		openingRuby:
			'こんにちは。[今日]{きょう}はどうしましたか？いつから[具合]{ぐあい}が[悪]{わる}いですか？',
		openingVi: 'Xin chào bạn. Hôm nay bạn gặp triệu chứng gì? Bạn thấy trong người không khỏe từ khi nào?',
		keyVocab: [
			{
				word: '熱',
				reading: 'ねつ',
				rubyNotation: '[熱]{ねつ}',
				sinoVi: 'NHIỆT',
				meaningVi: 'Cơn sốt'
			},
			{
				word: '喉が痛い',
				reading: 'のどがいたい',
				rubyNotation: '[喉]{のど}が[痛]{いた}い',
				sinoVi: 'HẦU / THỐNG',
				meaningVi: 'Đau họng'
			},
			{
				word: '保険証',
				reading: 'ほけんしょう',
				rubyNotation: '[保険証]{ほけんしょう}',
				sinoVi: 'BẢO HIỂM CHỨNG',
				meaningVi: 'Thẻ bảo hiểm y tế'
			},
			{
				word: '食後',
				reading: 'しょくご',
				rubyNotation: '[食後]{しょくご}',
				sinoVi: 'THỰC HẬU',
				meaningVi: 'Sau bữa ăn'
			}
		],
		initialSuggestions: [
			{
				level: 'basic',
				labelVi: 'Mức 1 (Ngắn gọn)',
				japaneseRubyText: '[昨日]{きのう}から[熱]{ねつ}があります。[喉]{のど}も[痛]{いた}いです。'
			},
			{
				level: 'standard',
				labelVi: 'Mức 2 (Chuẩn N4)',
				japaneseRubyText: '[昨日]{きのう}の[夜]{よる}から[熱]{ねつ}があって、[喉]{のど}がとても[痛]{いた}いんです。'
			},
			{
				level: 'native',
				labelVi: 'Mức 3 (Tự nhiên)',
				japaneseRubyText: '[昨日]{きのう}から[三十八度]{さんじゅうはちど}ぐらい[熱]{ねつ}が[出]{で}て、つばを[飲]{の}むと[喉]{のど}が[痛]{いた}いです。'
			}
		],
		missions: [
			{
				id: 'clinic-m1',
				labelVi: '1. Mô tả triệu chứng sốt và đau họng từ hôm qua',
				matchKeywords: ['熱', 'ねつ', '喉', 'のど', '痛', 'いた', '昨日', 'きのう', '風邪'],
				nextAiReplyRuby:
					'それはつらいですね。[喉]{のど}が[赤]{あか}くなっていますね。[薬]{くすり}のアレルギーはありますか？また、[保険証]{ほけんしょう}はお[持]{も}ちですか？',
				nextAiReplyVi: 'Chắc bạn mệt lắm nhỉ. Cổ họng bạn đang sưng đỏ đây. Bạn có dị ứng thuốc nào không, và có mang Thẻ bảo hiểm y tế không?',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Mức 1 (Ngắn gọn)',
						japaneseRubyText: 'アレルギーはありません。[保険証]{ほけんしょう}はこれです。'
					},
					{
						level: 'standard',
						labelVi: 'Mức 2 (Chuẩn N4)',
						japaneseRubyText: '[薬]{くすり}のアレルギーは[特]{とく}にありません。[保険証]{ほけんしょう}を[持]{も}ってきました。'
					},
					{
						level: 'native',
						labelVi: 'Mức 3 (Tự nhiên)',
						japaneseRubyText: 'アレルギーは[大丈夫]{だいじょうぶ}です。[保険証]{ほけんしょう}はさっき[受付]{うけつけ}に[出]{だ}しました。'
					}
				]
			},
			{
				id: 'clinic-m2',
				labelVi: '2. Xác nhận không dị ứng thuốc & có Thẻ bảo hiểm',
				matchKeywords: ['アレルギー', 'ありません', '大丈夫', '保険証', 'ほけんしょう', '持', '受付'],
				nextAiReplyRuby:
					'わかりました。では、[熱]{ねつ}を[下]{さ}げる[薬]{くすり}と[喉]{のど}の[薬]{くすり}を[四日分]{よっかぶん}[出]{だ}しておきますね。ほかに[聞]{き}きたいことはありますか？',
				nextAiReplyVi: 'Tôi hiểu rồi. Vậy tôi sẽ kê thuốc hạ sốt và thuốc đau họng trong 4 ngày nhé. Bạn còn câu hỏi nào muốn hỏi không?',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Mức 1 (Ngắn gọn)',
						japaneseRubyText: '[薬]{くすり}は[一日]{いちにち}[何回]{なんかい}[飲]{の}みますか？'
					},
					{
						level: 'standard',
						labelVi: 'Mức 2 (Chuẩn N4)',
						japaneseRubyText: 'この[薬]{くすり}は[食後]{しょくご}に[飲]{の}んだほうがいいですか？'
					},
					{
						level: 'native',
						labelVi: 'Mức 3 (Tự nhiên)',
						japaneseRubyText: 'お[薬]{くすり}は[一日]{いちにち}[何回]{なんかい}、[食後]{しょくご}に[飲]{の}めばいいでしょうか？'
					}
				]
			},
			{
				id: 'clinic-m3',
				labelVi: '3. Hỏi cách uống thuốc (mấy lần/ngày, sau bữa ăn)',
				matchKeywords: ['薬', 'くすり', '何回', 'なんかい', '食後', 'しょくご', '飲', 'のめば', '時間'],
				nextAiReplyRuby:
					'[朝]{あさ}・[昼]{ひる}・[晩]{ばん}の[食後]{しょくご}に[一日]{いちにち}[三回]{さんかい}[飲]{の}んでください。[今日]{きょう}はゆっくり[休]{やす}んでね。お[大事]{だいじ}に！',
				nextAiReplyVi: 'Bạn hãy uống ngày 3 lần sau bữa sáng, trưa, tối nhé. Hôm nay hãy nghỉ ngơi thật tốt. Chúc bạn mau khỏe!',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Cảm ơn bác sĩ',
						japaneseRubyText: 'ありがとうございます！'
					},
					{
						level: 'standard',
						labelVi: 'Chuẩn N4',
						japaneseRubyText: 'わかりました。[先生]{せんせい}、ありがとうございました。'
					},
					{
						level: 'native',
						labelVi: 'Tự nhiên',
						japaneseRubyText: 'ありがとうございます。しっかり[休]{やす}みます！'
					}
				]
			}
		]
	},
	{
		id: 'baito-n4',
		jlptLevel: 'N4',
		categoryVi: 'Làm thêm (Baito)',
		titleVi: 'Xin đổi ca làm thêm Baito với Quản lý (Tenchou)',
		aiPersonaVi: 'Quản lý cửa hàng (Tenchou) cởi mở nhưng bận rộn',
		guardrailVi: 'Mẫu N4: 〜ので (lý do lịch sự), 〜てもいいですか, 〜代わりに (làm bù).',
		openingRuby:
			'お[疲]{つか}れさま！[来週]{らいしゅう}のシフトのことかな？どうしたの？',
		openingVi: 'Cảm ơn em đã vất vả! Có chuyện gì về lịch ca tuần sau hả em? Sao thế?',
		keyVocab: [
			{
				word: '試験',
				reading: 'しけん',
				rubyNotation: '[試験]{しけん}',
				sinoVi: 'THÍ NGHIỆM',
				meaningVi: 'Kỳ thi / Bài kiểm tra'
			},
			{
				word: '代わりに',
				reading: 'かわりに',
				rubyNotation: '[代]{か}わりに',
				sinoVi: 'ĐẠI',
				meaningVi: 'Thay vào đó / Làm bù'
			},
			{
				word: '確認',
				reading: 'かくにん',
				rubyNotation: '[確認]{かくにん}',
				sinoVi: 'XÁC NHẬN',
				meaningVi: 'Xác nhận / Kiểm tra lại'
			}
		],
		initialSuggestions: [
			{
				level: 'basic',
				labelVi: 'Mức 1 (Ngắn gọn)',
				japaneseRubyText: '[来週]{らいしゅう}の[水曜日]{すいようび}、[学校]{がっこう}の[試験]{しけん}があるので[休]{やす}みたいです。'
			},
			{
				level: 'standard',
				labelVi: 'Mức 2 (Chuẩn N4)',
				japaneseRubyText: 'すみません、[来週]{らいしゅう}は[学校]{がっこう}の[試験]{しけん}があるので、シフトを[変]{か}えてもいいですか？'
			},
			{
				level: 'native',
				labelVi: 'Mức 3 (Tự nhiên)',
				japaneseRubyText: '[店長]{てんちょう}、すみません。[来週]{らいしゅう}[水曜日]{すいようび}に[大事]{だいじ}な[試験]{しけん}が入ってしまって、お[休]{やす}みいただけないでしょうか。'
			}
		],
		missions: [
			{
				id: 'baito-m1',
				labelVi: '1. Giải thích lý do chính đáng xin đổi ca tuần sau (〜ので)',
				matchKeywords: ['試験', 'しけん', '学校', 'ので', 'シフト', '休', '変えて'],
				nextAiReplyRuby:
					'[学校]{がっこう}の[試験]{しけん}なら[仕方]{しかた}ないね！でも[水曜日]{すいようび}は[少]{すこ}し[忙]{いそが}しいから、[別]{べつ}の[日]{ひ}に[入]{はい}れる[日]{ひ}はある？',
				nextAiReplyVi: 'Thi ở trường thì đành chịu thôi nhỉ! Nhưng thứ Tư hơi đông khách, em có ngày nào khác trong tuần vào làm bù được không?',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Mức 1 (Ngắn gọn)',
						japaneseRubyText: 'はい、[日曜日]{にちようび}なら[働]{はたら}けます。'
					},
					{
						level: 'standard',
						labelVi: 'Mức 2 (Chuẩn N4)',
						japaneseRubyText: '[代]{か}わりに、[土曜日]{どようび}か[日曜日]{にちようび}に[入]{はい}ることができます。'
					},
					{
						level: 'native',
						labelVi: 'Mức 3 (Tự nhiên)',
						japaneseRubyText: 'その[代]{か}わりに、[日曜日]{にちようび}は[一日中]{いちにちじゅう}[空]{あ}いているのでシフトに[入]{はい}れます！'
					}
				]
			},
			{
				id: 'baito-m2',
				labelVi: '2. Đề xuất ngày làm bù thay thế (代わりに / 〜ことができます)',
				matchKeywords: ['代わり', 'かわり', '日曜', '土曜', '週末', '働け', '入れ', 'できます'],
				nextAiReplyRuby:
					'おっ、[日曜日]{にちようび}に[入]{はい}ってくれるならすごく[助]{たす}かるよ！じゃあ、[水曜日]{すいようび}を[休]{やす}みにして[日曜日]{にちようび}の[十時]{じゅうじ}からに[変更]{へんこう}しておくね。',
				nextAiReplyVi: 'Ồ, em vào ca Chủ nhật được thì cứu anh quá! Vậy anh đổi thứ Tư nghỉ và xếp em Chủ nhật từ 10 giờ sáng nhé.',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Mức 1 (Ngắn gọn)',
						japaneseRubyText: 'ありがとうございます！[日曜日]{にちようび}[十時]{じゅうじ}ですね。'
					},
					{
						level: 'standard',
						labelVi: 'Mức 2 (Chuẩn N4)',
						japaneseRubyText: 'ありがとうございます！[日曜日]{にちようび}の[十時]{じゅうじ}からですね、[確認]{かくにん}しました。'
					},
					{
						level: 'native',
						labelVi: 'Mức 3 (Tự nhiên)',
						japaneseRubyText: '[助]{たす}かります、ありがとうございます！[日曜日]{にちようび}[十時]{じゅうじ}からよろしくお[願]{ねが}いします！'
					}
				]
			},
			{
				id: 'baito-m3',
				labelVi: '3. Cảm ơn Tenchou và xác nhận lại giờ ca mới',
				matchKeywords: ['ありがとう', '確認', 'かくにん', '十時', '10時', 'よろしく', '助かり'],
				nextAiReplyRuby:
					'こちらこそありがとう！[試験]{しけん}も[頑張]{がんば}ってね！[日曜日]{にちようび}よろしく！',
				nextAiReplyVi: 'Anh cũng cảm ơn em! Thi tốt nhé em! Hẹn Chủ nhật nha!',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Đáp lại',
						japaneseRubyText: 'はい、[頑張]{がんば}ります！'
					},
					{
						level: 'standard',
						labelVi: 'Lịch sự',
						japaneseRubyText: 'ありがとうございます、[頑張]{がんば}ります！'
					},
					{
						level: 'native',
						labelVi: 'Tự nhiên',
						japaneseRubyText: 'はい！お[疲]{つか}れさまです！'
					}
				]
			}
		]
	},
	{
		id: 'shiyakusho-n3',
		jlptLevel: 'N3',
		categoryVi: 'Thủ tục Hành chính',
		titleVi: 'Thủ tục Chuyển địa chỉ & Bảo hiểm tại Quận (Shiyakusho)',
		aiPersonaVi: 'Công chức quầy hành chính Quận (lịch sự, chuẩn mực)',
		guardrailVi: 'Từ vựng hành chính N3: 住所変更, 在留カード, 国民健康保険, 手続き.',
		openingRuby:
			'こんにちは。[総合案内]{そうごうあんない}です。[本日]{ほんじつ}はどのようなご[用件]{ようけん}でしょうか？',
		openingVi: 'Xin chào anh/chị. Đây là quầy hướng dẫn tổng hợp. Hôm nay anh/chị cần làm thủ tục gì ạ?',
		keyVocab: [
			{
				word: '住所変更',
				reading: 'じゅうしょへんこう',
				rubyNotation: '[住所変更]{じゅうしょへんこう}',
				sinoVi: 'TRÚ SỞ BIẾN CANH',
				meaningVi: 'Thay đổi địa chỉ cư trú'
			},
			{
				word: '在留カード',
				reading: 'ざいりゅうかーど',
				rubyNotation: '[在留]{ざいりゅう}カード',
				sinoVi: 'TẠI LƯU',
				meaningVi: 'Thẻ cư trú ngoại kiều'
			},
			{
				word: '国民健康保険',
				reading: 'こくみんけんこうほけん',
				rubyNotation: '[国民健康保険]{こくみんけんこうほけん}',
				sinoVi: 'QUỐC DÂN KIỆN KHANG BẢO HIỂM',
				meaningVi: 'Bảo hiểm Y tế Quốc dân'
			}
		],
		initialSuggestions: [
			{
				level: 'basic',
				labelVi: 'Mức 1 (Ngắn gọn)',
				japaneseRubyText: '[引]{ひ}っ[越]{こ}しをしたので、[住所変更]{じゅうしょへんこう}をしたいです。'
			},
			{
				level: 'standard',
				labelVi: 'Mức 2 (Chuẩn N3)',
				japaneseRubyText: '[先週]{せんしゅう}[引]{ひ}っ[越]{こ}してきたので、[在留]{ざいりゅう}カードの[住所変更]{じゅうしょへんこう}をお[願]{ねが}いします。'
			},
			{
				level: 'native',
				labelVi: 'Mức 3 (Tự nhiên)',
				japaneseRubyText: 'すみません、[他]{ほか}の[区]{く}から[引]{ひ}っ[越]{こ}してきまして、[転入届]{てんにゅうとどけ}と[在留]{ざいりゅう}カードの[住所変更]{じゅうしょへんこう}をしたいのですが。'
			}
		],
		missions: [
			{
				id: 'shiyakusho-m1',
				labelVi: '1. Nêu mục đích đăng ký chuyển địa chỉ & cập nhật Thẻ cư trú',
				matchKeywords: ['引っ越し', '引越', '住所', 'じゅうしょ', '在留', 'ざいりゅう', '転入'],
				nextAiReplyRuby:
					'[転入]{てんにゅう}と[在留]{ざいりゅう}カードの[住所変更]{じゅうしょへんこう}ですね。[三番窓口]{さんばんまどぐち}になります。ほかに[一緒]{いっしょ}になさりたい[手続]{てつづ}きはございますか？',
				nextAiReplyVi: 'Đăng ký chuyển đến và đổi địa chỉ trên Thẻ cư trú phải không ạ. Mời anh/chị qua quầy số 3. Anh/chị còn thủ tục nào muốn làm cùng lúc không ạ?',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Mức 1 (Ngắn gọn)',
						japaneseRubyText: '[健康保険]{けんこうほけん}の[手続]{てつづ}きもしたいです。'
					},
					{
						level: 'standard',
						labelVi: 'Mức 2 (Chuẩn N3)',
						japaneseRubyText: '[国民健康保険]{こくみんけんこうほけん}の[住所]{じゅうしょ}も[一緒]{いっしょ}に[変更]{へんこう}したいのですが、どこでできますか？'
					},
					{
						level: 'native',
						labelVi: 'Mức 3 (Tự nhiên)',
						japaneseRubyText: 'あわせて[国民健康保険]{こくみんけんこうほけん}の[手続]{てつづ}きも[必要]{ひつよう}だと[聞]{き}いたのですが、[同]{おな}じ[窓口]{まどぐち}で[大丈夫]{だいじょうぶ}でしょうか？'
					}
				]
			},
			{
				id: 'shiyakusho-m2',
				labelVi: '2. Hỏi thủ tục cập nhật Bảo hiểm Y tế Quốc dân',
				matchKeywords: ['保険', 'ほけん', '手続', 'てつづき', '窓口', 'まどぐち'],
				nextAiReplyRuby:
					'[国民健康保険]{こくみんけんこうほけん}は、[三番窓口]{さんばんまどぐち}が[終]{お}わってから[隣]{となり}の[五番窓口]{ごばんまどぐち}でご[案内]{あんない}いたします。[転出証明書]{てんしゅつしょうめいしょ}はお[持]{も}ちですか？',
				nextAiReplyVi: 'Bảo hiểm Y tế Quốc dân sẽ được hướng dẫn tại quầy số 5 kế bên sau khi anh/chị xong ở quầy số 3 ạ. Anh/chị có mang Giấy chứng nhận chuyển đi không?',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Mức 1 (Ngắn gọn)',
						japaneseRubyText: 'はい、[持]{も}っています。どのぐらい[時間]{じかん}がかかりますか？'
					},
					{
						level: 'standard',
						labelVi: 'Mức 2 (Chuẩn N3)',
						japaneseRubyText: 'はい、[書類]{しょるい}はぜんぶ[持]{も}ってきました。[今日]{きょう}はどのぐらい[待]{ま}ちますか？'
					},
					{
						level: 'native',
						labelVi: 'Mức 3 (Tự nhiên)',
						japaneseRubyText: 'はい、こちらに[揃]{そろ}えております。ちなみに、[番号札]{ばんごうふだ}を[取]{と}ってからどれくらい[時間]{じかん}がかかりますでしょうか？'
					}
				]
			},
			{
				id: 'shiyakusho-m3',
				labelVi: '3. Xác nhận giấy tờ đã mang đủ và hỏi thời gian chờ',
				matchKeywords: ['書類', 'しょるい', '持', '揃', '時間', 'じかん', '待', '番号札', 'どれくらい', 'どのぐらい'],
				nextAiReplyRuby:
					'[本日]{ほんじつ}は[少]{すこ}し[混]{こ}み[合]{あ}っておりますので、[三十分]{さんじっぷん}ほどお[時間]{じかん}をいただいております。こちらの[番号札]{ばんごうふだ}をお[取]{と}りになってお[待]{ま}ちください。',
				nextAiReplyVi: 'Hôm nay quầy hơi đông nên dự kiến mất khoảng 30 phút ạ. Xin mời anh/chị lấy phiếu số thứ tự tại đây và ngồi đợi nhé.',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Cảm ơn',
						japaneseRubyText: 'わかりました、ありがとうございます。'
					},
					{
						level: 'standard',
						labelVi: 'Chuẩn N3',
						japaneseRubyText: 'かしこまりました。ご[丁寧]{ていねい}にありがとうございます。'
					},
					{
						level: 'native',
						labelVi: 'Tự nhiên',
						japaneseRubyText: '承知しました。[案内]{あんない}していただき、ありがとうございます。'
					}
				]
			}
		]
	},
	{
		id: 'mensetsu-n2',
		jlptLevel: 'N2',
		categoryVi: 'Sự nghiệp & Tuyển dụng',
		titleVi: 'Phỏng vấn xin việc Công ty Nhật (Mensetsu)',
		aiPersonaVi: 'Trưởng phòng Nhân sự Nhật Bản (Jinji Buchou)',
		guardrailVi: 'Dùng chuẩn Kính ngữ phỏng vấn: 〜と申します, 御社 (Onsha), 貢献 (cống hiến), 逆質問.',
		openingRuby:
			'[本日]{ほんじつ}はお[忙]{いそが}しい[中]{なか}、[面接]{めんせつ}にお[越]{こ}しいただきありがとうございます。まずは[簡単]{かんたん}に[自己紹介]{じこしょうかい}をお[願]{ねが}いできますでしょうか。',
		openingVi: 'Cảm ơn bạn đã dành thời gian bận rộn đến buổi phỏng vấn hôm nay. Trước tiên, bạn có thể giới thiệu ngắn gọn về bản thân được không?',
		keyVocab: [
			{
				word: '申します',
				reading: 'もうします',
				rubyNotation: '[申]{もう}します',
				sinoVi: 'THÂN',
				meaningVi: 'Tên là... (Khiêm nhường ngữ của 言います)'
			},
			{
				word: '御社',
				reading: 'おんしゃ',
				rubyNotation: '[御社]{おんしゃ}',
				sinoVi: 'NGỰ XÃ',
				meaningVi: 'Quý công ty (dùng khi nói trong phỏng vấn)'
			},
			{
				word: '貢献',
				reading: 'こうけん',
				rubyNotation: '[貢献]{こうけん}',
				sinoVi: 'CỐNG HIẾN',
				meaningVi: 'Đóng góp / Cống hiến'
			}
		],
		initialSuggestions: [
			{
				level: 'basic',
				labelVi: 'Mức 1 (Cơ bản lịch sự)',
				japaneseRubyText: 'グエンと[申]{もう}します。ベトナムでWebエンジニアとして[二年間]{にねんかん}[働]{はたら}いていました。よろしくお[願]{ねが}いいたします。'
			},
			{
				level: 'standard',
				labelVi: 'Mức 2 (Chuẩn N2)',
				japaneseRubyText: '[本日]{ほんじつ}は[貴重]{きちょう}なお[時間]{じかん}をいただきありがとうございます。グエンと[申]{もう}します。[現在]{げんざい}までWebシステム[開発]{かいはつ}の[経験]{けいけん}を[積]{つ}んでまいりました。'
			},
			{
				level: 'native',
				labelVi: 'Mức 3 (Chuyên nghiệp)',
				japaneseRubyText: 'グエンと[申]{もう}します。[大学]{だいがく}で[情報工学]{じょうほうこうがく}を[専攻]{せんこう}し、[卒業後]{そつぎょうご}はバックエンド[開発]{かいはつ}に[携]{たずさ}わってまいりました。[本日]{ほんじつ}はどうぞよろしくお[願]{ねが}いいたします。'
			}
		],
		missions: [
			{
				id: 'mensetsu-m1',
				labelVi: '1. Tự giới thiệu bản thân & kinh nghiệm bằng Khiêm nhường ngữ (〜と申します)',
				matchKeywords: ['申します', 'もうします', '経験', 'けいけん', '開発', '勉強', '専攻', '働'],
				nextAiReplyRuby:
					'ありがとうございます。とてもしっかりしたご[経歴]{けいれき}ですね。では、[数多]{かずおお}くの[企業]{きぎょう}の[中]{なか}から[弊社]{へいしゃ}を[志望]{しぼう}された[理由]{りゆう}をお[聞]{き}かせいただけますか？',
				nextAiReplyVi: 'Xin cảm ơn. Lý lịch chuyên môn của bạn rất vững vàng. Vậy giữa rất nhiều doanh nghiệp, bạn có thể chia sẻ lý do ứng tuyển vào công ty chúng tôi không?',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Mức 1 (Ngắn gọn)',
						japaneseRubyText: '[御社]{おんしゃ}のプロダクトに[興味]{きょうみ}があり、[自分]{じぶん}のスキルで[貢献]{こうけん}したいからです。'
					},
					{
						level: 'standard',
						labelVi: 'Mức 2 (Chuẩn N2)',
						japaneseRubyText: '[御社]{おんしゃ}の[技術力]{ぎじゅつりょく}の[高]{たか}さに[魅力]{みりょく}を[感]{かん}じ、これまでの[開発経験]{かいはつけいけん}を[活]{い}かして[貢献]{こうけん}したいと[考]{かんが}えたためです。'
					},
					{
						level: 'native',
						labelVi: 'Mức 3 (Ấn tượng)',
						japaneseRubyText: '[御社]{おんしゃ}が[展開]{てんかい}されているグローバルサービスに[強]{つよ}く[共感]{きょうかん}いたしました。[日越]{にちえつ}バイリンガルの[強]{つよ}みを[活]{い}かし、[即戦力]{そくせんりょく}として[貢献]{こうけん}したいと[存]{ぞん}じます。'
					}
				]
			},
			{
				id: 'mensetsu-m2',
				labelVi: '2. Trình bày lý do ứng tuyển (御社 / 志望 / 貢献)',
				matchKeywords: ['御社', 'おんしゃ', '志望', '貢献', 'こうけん', '活か', '魅力', '興味', '共感'],
				nextAiReplyRuby:
					'なるほど、[弊社]{へいしゃ}のサービスをよく[研究]{けんきゅう}してくださっていますね。それでは[最後]{さいご}に、[私]{わたし}どもに[何]{なに}か[質問]{しつもん}はございますか？',
				nextAiReplyVi: 'Ra vậy, bạn đã tìm hiểu rất kỹ sản phẩm của công ty chúng tôi. Vậy cuối cùng, bạn có câu hỏi nào muốn hỏi chúng tôi không?',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Mức 1 (Ngắn gọn)',
						japaneseRubyText: '[入社]{にゅうしゃ}までに[勉強]{べんきょう}しておくべきことはありますか？'
					},
					{
						level: 'standard',
						labelVi: 'Mức 2 (Chuẩn N2)',
						japaneseRubyText: '[一]{ひと}つ[伺]{うかが}ってもよろしいでしょうか。[御社]{おんしゃ}のチームで[活躍]{かつやく}されている[方]{かた}にはどのような[共通点]{きょうつうてん}がありますか？'
					},
					{
						level: 'native',
						labelVi: 'Mức 3 (Chuyên nghiệp)',
						japaneseRubyText: '[一点]{いってん}[伺]{うかが}わせていただけますでしょうか。[入社後]{にゅうしゃご}すぐに[戦力]{せんりょく}となるために、[現在]{げんざい}のうちに[習得]{しゅうとく}しておくべき[技術領域]{ぎじゅつりょういき}があればご[教示]{きょうじ}いただけますと[幸]{さいわ}いです。'
					}
				]
			},
			{
				id: 'mensetsu-m3',
				labelVi: '3. Đặt câu hỏi ngược tinh tế cuối buổi (逆質問 — 伺う / 入社後)',
				matchKeywords: ['伺', 'うかが', '質問', '入社', '勉強', 'チーム', '活躍', '習得', 'でしょうか'],
				nextAiReplyRuby:
					'[大変]{たいへん}[意欲的]{いよくてき}なご[質問]{しつもん}をありがとうございます。[選考結果]{せんこうけっか}は[一週間以内]{いっしゅうかんいない}にご[連絡]{れんらく}いたします。[本日]{ほんじつ}はありがとうございました！',
				nextAiReplyVi: 'Cảm ơn câu hỏi rất cầu tiến của bạn. Kết quả tuyển chọn sẽ được thông báo trong vòng 1 tuần. Cảm ơn bạn rất nhiều vì buổi hôm nay!',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Chào kết thúc',
						japaneseRubyText: '[本日]{ほんじつ}はありがとうございました。'
					},
					{
						level: 'standard',
						labelVi: 'Chuẩn mực',
						japaneseRubyText: '[本日]{ほんじつ}はお[時間]{じかん}をいただき、まことにありがとうございました。[失礼]{しつれい}いたします。'
					},
					{
						level: 'native',
						labelVi: 'Kính ngữ hoàn chỉnh',
						japaneseRubyText: '[貴重]{きちょう}なお[時間]{じかん}を[頂戴]{ちょうだい}し、ありがとうございました。どうぞよろしくお[願]{ねが}い[申]{もう}し[上]{あ}げます。'
					}
				]
			}
		]
	},
	{
		id: 'hourensou-n2',
		jlptLevel: 'N2',
		categoryVi: 'Công sở IT / BrSE',
		titleVi: 'Báo cáo Tiến độ & Xin ý kiến Sếp (Hou-Ren-Sou IT/BrSE)',
		aiPersonaVi: 'Project Manager người Nhật (Tanaka PM)',
		guardrailVi: 'Quy tắc Báo-Liên-Thương (報連相): xin phép thời gian -> nêu rủi ro sớm -> đề xuất 2 phương án.',
		openingRuby:
			'お[疲]{つか}れさまです。[今]{いま}[開発中]{かいはつちゅう}の[検索]{けんさく}モジュールの[件]{けん}かな？どうしましたか？',
		openingVi: 'Chào bạn, cảm ơn đã làm việc vất vả. Là chuyện module tìm kiếm đang phát triển phải không? Có vấn đề gì thế?',
		keyVocab: [
			{
				word: '進捗',
				reading: 'しんちょく',
				rubyNotation: '[進捗]{しんちょく}',
				sinoVi: 'TIẾN TRỆ',
				meaningVi: 'Tiến độ công việc'
			},
			{
				word: '遅延',
				reading: 'ちえん',
				rubyNotation: '[遅延]{ちえん}',
				sinoVi: 'TRÌ DIÊN',
				meaningVi: 'Chậm trễ tiến độ / Độ trễ'
			},
			{
				word: '対策',
				reading: 'たいさく',
				rubyNotation: '[対策]{たいさく}',
				sinoVi: 'ĐỐI SÁCH',
				meaningVi: 'Đối sách / Biện pháp xử lý'
			}
		],
		initialSuggestions: [
			{
				level: 'basic',
				labelVi: 'Mức 1 (Ngắn gọn)',
				japaneseRubyText: '[今]{いま}[五分]{ごふん}ほどお[時間]{じかん}よろしいでしょうか。[進捗]{しんちょく}の[報告]{ほうこく}があります。'
			},
			{
				level: 'standard',
				labelVi: 'Mức 2 (Chuẩn N2)',
				japaneseRubyText: '[田中]{たなか}さん、[今]{いま}[少]{すこ}しお[時間]{じかん}よろしいでしょうか。[検索機能]{けんさくきのう}の[進捗]{しんちょく}についてご[報告]{ほうこく}とご[相談]{そうだん}がございます。'
			},
			{
				level: 'native',
				labelVi: 'Mức 3 (Chuẩn BrSE)',
				japaneseRubyText: 'お[忙]{いそが}しいところ[恐]{おそ}れ[入]{い}ります。[検索]{けんさく}APIのスケジュールに[関]{かん}して[早急]{そうきゅう}にご[報告]{ほうこく}したい[件]{けん}があり、[五分]{ごふん}ほどお[時間]{じかん}いただけますでしょうか。'
			}
		],
		missions: [
			{
				id: 'hourensou-m1',
				labelVi: '1. Xin phép thời gian PM để báo cáo tiến độ (お時間よろしいでしょうか)',
				matchKeywords: ['時間', 'じかん', '報告', 'ほうこく', '進捗', 'しんちょく', '恐れ入り', 'よろしい'],
				nextAiReplyRuby:
					'はい、[今]{いま}なら[大丈夫]{だいじょうぶ}ですよ。[結論]{けつろん}から[聞]{き}かせてもらえますか？スケジュールに[影響]{えいきょう}が[出]{で}そうですか？',
				nextAiReplyVi: 'Ừ, bây giờ anh rảnh. Em nói từ kết luận trước được không? Liệu có ảnh hưởng đến lịch trình không?',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Mức 1 (Ngắn gọn)',
						japaneseRubyText: '[仕様変更]{しようへんこう}があったため、[二日]{ふつか}ほど[遅延]{ちえん}する[可能性]{かのうせい}があります。'
					},
					{
						level: 'standard',
						labelVi: 'Mức 2 (Chuẩn N2)',
						japaneseRubyText: '[結論]{けつろん}から[申]{もう}し[上]{あ}げますと、[外部]{がいぶ}APIの[仕様]{しよう}に[変更]{へんこう}があり、[現状]{げんじょう}のままだと[二日]{ふつか}ほど[遅延]{ちえん}する[見込]{みこ}みです。'
					},
					{
						level: 'native',
						labelVi: 'Mức 3 (Chuyên nghiệp)',
						japaneseRubyText: '[結論]{けつろん}から[申]{もう}しますと、[金曜日]{きんようび}のリリースに[二日]{ふつか}の[遅延]{ちえん}リスクが[発生]{はっせい}しております。[原因]{げんいん}は[決済]{けっさい}APIのレスポンス[仕様]{しよう}の[差異]{さい}です。'
					}
				]
			},
			{
				id: 'hourensou-m2',
				labelVi: '2. Nêu kết luận rủi ro trễ tiến độ & nguyên nhân kỹ thuật',
				matchKeywords: ['結論', '遅延', 'ちえん', '遅れ', '原因', 'げんいん', '仕様', 'リスク', '二日'],
				nextAiReplyRuby:
					'[早]{はや}めに[共有]{きょうゆう}してくれて[助]{たす}かります。それについて、チームとしてどんな[対策]{たいさく}が[考]{かんが}えられそうでしょうか？',
				nextAiReplyVi: 'Cảm ơn em đã báo sớm, rất kịp thời. Về việc này, nhóm mình có thể đưa ra phương án xử lý nào?',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Mức 1 (Ngắn gọn)',
						japaneseRubyText: '[基本機能]{きほんきのう}を[先]{さき}にリリースする[案]{あん}をご[提案]{ていあん}したいです。'
					},
					{
						level: 'standard',
						labelVi: 'Mức 2 (Chuẩn N2)',
						japaneseRubyText: '[対策]{たいさく}を[二案]{にあん}[考]{かんが}えました。A[案]{あん}は[テスト工数]{こうすう}の[応援]{おうえん}を[頼]{たの}むこと、B[案]{あん}は[一部機能]{いちぶきのう}を[来週]{らいしゅう}に[分]{わ}けてリリースすることです。'
					},
					{
						level: 'native',
						labelVi: 'Mức 3 (Chuẩn BrSE)',
						japaneseRubyText: '[対応策]{たいおうさく}として[二案]{にあん}ご[提案]{ていあん}いたします。[一]{ひと}つ[目]{め}はサブメンバーを[一名]{いちめい}[追加]{ついか}して[納期]{のうき}を[守]{まも}る[案]{あん}、[二]{ふた}つ[目]{め}はコア[機能]{きのう}のみ[先行]{せんこう}リリースする[案]{あん}です。どちらで[進]{すす}めるべきかご[判断]{はんだん}を[仰]{あお}げますでしょうか。'
					}
				]
			},
			{
				id: 'hourensou-m3',
				labelVi: '3. Đề xuất phương án xử lý cụ thể (対策 / 提案) để PM quyết định',
				matchKeywords: ['対策', 'たいさく', '提案', 'ていあん', '案', 'リリース', '応援', '追加', '判断', '相談'],
				nextAiReplyRuby:
					'[二案]{にあん}とも[具体的]{ぐたいてき}で[判断]{はんだん}しやすいです！コア[機能]{きのう}を[先行]{せんこう}リリースするB[案]{あん}で[進]{すす}めましょう。[素晴らしい]{すばらしい}ホウレンソウをありがとう！',
				nextAiReplyVi: 'Cả 2 phương án đều rất cụ thể và dễ ra quyết định! Mình triển khai theo phương án B — release tính năng cốt lõi trước nhé. Cảm ơn màn Hou-Ren-Sou tuyệt vời của em!',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Tiếp nhận',
						japaneseRubyText: '承知しました！すぐ[進]{すす}めます。'
					},
					{
						level: 'standard',
						labelVi: 'Chuẩn N2',
						japaneseRubyText: 'かしこまりました。B[案]{あん}でスケジュールを[更新]{こうしん}して[共有]{きょうゆう}いたします。'
					},
					{
						level: 'native',
						labelVi: 'Chuyên nghiệp',
						japaneseRubyText: 'ご[判断]{はんだん}ありがとうございます。ただちにB[案]{あん}にて[修正計画]{しゅうせいけいかく}をチケットに[反映]{はんえい}いたします。'
					}
				]
			}
		]
	},
	{
		id: 'hourensou-b2b-n1',
		jlptLevel: 'N1',
		categoryVi: 'Đàm phán B2B & Quản trị N1',
		titleVi: 'Giải trình Sự cố & Cam kết Phòng ngừa Tái diễn với Khách hàng B2B',
		aiPersonaVi: 'Giám đốc Kỹ thuật đối tác Nhật Bản (khắt khe về logic & cam kết)',
		guardrailVi: 'Kính ngữ thương mại N1: ご迷惑をおかけし, 暫定対応, 根本原因, 再発防止策, ご承認.',
		openingRuby:
			'[本日]{ほんじつ}[午前]{ごぜん}に[発生]{はっせい}したバッチ[処理]{しょり}の[停止]{ていし}について、[現状]{げんじょう}と[御社]{おんしゃ}の[見解]{けんかい}を[至急]{しきゅう}ご[説明]{せつめい}いただけますか。',
		openingVi: 'Về sự cố dừng tiến trình xử lý hàng loạt xảy ra sáng nay, quý công ty có thể giải trình gấp hiện trạng và quan điểm xử lý được không?',
		keyVocab: [
			{
				word: '暫定対応',
				reading: 'ざんていたいおう',
				rubyNotation: '[暫定対応]{ざんていたいおう}',
				sinoVi: 'TẠM ĐỊNH ĐỐI ỨNG',
				meaningVi: 'Giải pháp khắc phục tạm thời'
			},
			{
				word: '根本原因',
				reading: 'こんぽんげんいん',
				rubyNotation: '[根本原因]{こんぽんげんいん}',
				sinoVi: 'CĂN BẢN NGUYÊN NHÂN',
				meaningVi: 'Nguyên nhân gốc rễ (Root cause)'
			},
			{
				word: '再発防止策',
				reading: 'さいはつぼうしさく',
				rubyNotation: '[再発防止策]{さいはつぼうしさく}',
				sinoVi: 'TÁI PHÁT PHÒNG CHỈ SÁCH',
				meaningVi: 'Biện pháp phòng ngừa tái diễn'
			}
		],
		initialSuggestions: [
			{
				level: 'basic',
				labelVi: 'Mức 1 (Chuẩn mực)',
				japaneseRubyText: '[多大]{ただい}なご[迷惑]{めいわく}をおかけし、[誠]{まこと}に[申]{もう}し[訳]{わけ}ございません。'
			},
			{
				level: 'standard',
				labelVi: 'Mức 2 (Chuẩn N1)',
				japaneseRubyText: 'このたびは[貴社]{きしゃ}の[業務]{ぎょうむ}に[多大]{ただい}なるご[迷惑]{めいわく}をおかけしており、[深]{ふか}くお[詫]{わ}び[申]{もう}し[上]{あ}げます。'
			},
			{
				level: 'native',
				labelVi: 'Mức 3 (Thương mại cao cấp)',
				japaneseRubyText: 'このたびの[障害]{しょうがい}により、[貴社]{きしゃ}ならびにエンドユーザーの[皆様]{みなさま}に[多大]{ただい}なご[迷惑]{めいわく}をおかけしておりますこと、[心より]{こころより}[お詫び]{おわび}[申]{もう}し[上]{あ}げます。'
			}
		],
		missions: [
			{
				id: 'b2b-m1',
				labelVi: '1. Xin lỗi trang trọng bằng Khiêm nhường ngữ thương mại (お詫び申し上げます)',
				matchKeywords: ['迷惑', 'めいわく', '申し訳', 'お詫び', 'わび', '陳謝', '貴社'],
				nextAiReplyRuby:
					'[状況]{じょうきょう}の[重]{おも}さは[理解]{りかい}しました。まずは[業務]{ぎょうむ}が[再開]{さいかい}できているのか、[暫定対応]{ざんていたいおう}と[根本原因]{こんぽんげんいん}についてお[聞]{き}かせください。',
				nextAiReplyVi: 'Tôi ghi nhận sự nghiêm túc của quý vị. Trước hết, nghiệp vụ đã chạy lại chưa, xin hãy cho biết giải pháp tạm thời và nguyên nhân gốc rễ.',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Mức 1 (Rõ ý)',
						japaneseRubyText: '[暫定対応]{ざんていたいおう}は[完了]{かんりょう}し、[復旧]{ふっきゅう}しました。[根本原因]{こんぽんげんいん}はDBのタイムアウトです。'
					},
					{
						level: 'standard',
						labelVi: 'Mức 2 (Chuẩn N1)',
						japaneseRubyText: '[十時三十分]{じゅうじさんじっぷん}に[暫定対応]{ざんていたいおう}を[完了]{かんりょう}し、[現在]{げんざい}は[正常稼働]{せいじょうかどう}しております。[根本原因]{こんぽんげんいん}は[大量]{たいりょう}データ[処理時]{しょりじ}のDBロック[競合]{きょうごう}でございます。'
					},
					{
						level: 'native',
						labelVi: 'Mức 3 (Chuẩn Enterprise)',
						japaneseRubyText: '[暫定対応]{ざんていたいおう}といたしましてワーカー[数]{すう}の[制御]{せいぎょ}を[実施]{じっし}し、[既]{すで}に[全件復旧]{ぜんけんふっきゅう}しております。[調査]{ちょうさ}の[結果]{けっか}、[根本原因]{こんぽんげんいん}はトランザクション[分離]{ぶんり}設定に[起因]{きいん}するデッドロックと[特定]{とくてい}いたしました。'
					}
				]
			},
			{
				id: 'b2b-m2',
				labelVi: '2. Giải trình rõ Giải pháp tạm thời (暫定対応) & Nguyên nhân gốc (根本原因)',
				matchKeywords: ['暫定', 'ざんてい', '復旧', 'ふっきゅう', '根本原因', '原因', '稼働', 'DB', 'ロック'],
				nextAiReplyRuby:
					'[復旧]{ふっきゅう}の[事実]{じじつ}と[原因特定]{げんいんとくてい}は[確認]{かくにん}できました。では、[同様]{どうよう}の[事象]{じしょう}を[二度]{にど}と[起]{お}こさないための[恒久対策]{こうきゅうたいさく}・[再発防止策]{さいはつぼうしさく}はどう[計画]{けいかく}されていますか？',
				nextAiReplyVi: 'Tôi đã nắm được việc khôi phục và xác định nguyên nhân. Vậy kế hoạch khắc phục triệt để và phòng ngừa tái diễn để không lặp lại lần hai được lập ra sao?',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Mức 1 (Rõ ràng)',
						japaneseRubyText: '[再発防止策]{さいはつぼうしさく}としてクエリを[改修]{かいしゅう}します。[明日]{あした}のリリースをご[承認]{しょうにん}いただけますか。'
					},
					{
						level: 'standard',
						labelVi: 'Mức 2 (Chuẩn N1)',
						japaneseRubyText: '[再発防止策]{さいはつぼうしさく}としてバッチの[分割処理]{ぶんかつしょり}と[負荷試験]{ふかしけん}を[実施]{じっし}いたします。[明日夜間]{あしたやかん}のパッチ[適用]{てきよう}をご[承認]{しょうにん}いただけますでしょうか。'
					},
					{
						level: 'native',
						labelVi: 'Mức 3 (Thuyết phục cao)',
						japaneseRubyText: '[再発防止策]{さいはつぼうしさく}としてチャンク[分割処理]{ぶんかつしょり}への[改修]{かいしゅう}および[閾値監視]{いきちかんし}アラートを[導入]{どうにゅう}いたします。[本日中]{ほんじつちゅう}に[報告書]{ほうこくしょ}をご[提出]{ていしゅつ}の上、[明日深夜]{あしたしんや}の本番リリースにつきご[承認]{しょうにん}を[賜]{たまわ}れますでしょうか。'
					}
				]
			},
			{
				id: 'b2b-m3',
				labelVi: '3. Cam kết Biện pháp phòng ngừa tái diễn (再発防止策) & Xin phê duyệt lịch release',
				matchKeywords: ['再発防止', 'さいはつぼうし', '恒久', '承認', 'しょうにん', '改修', '報告書', '監視'],
				nextAiReplyRuby:
					'[筋道]{すじみち}の[通]{とお}った[対応計画]{たいおうけいかく}ですね。[本日夕方]{ほんじつゆうがた}の[書面報告書]{しょめんほうこくしょ}を[確認]{かくにん}した[上]{うえ}で、[明日深夜]{あしたしんや}のリリースを[承認]{しょうにん}いたします。[引]{ひ}き[続]{つづ}きよろしくお[願]{ねが}いします。',
				nextAiReplyVi: 'Kế hoạch ứng phó rất mạch lạc và chặt chẽ. Sau khi xem báo cáo văn bản chiều nay, chúng tôi sẽ phê duyệt lịch release đêm mai. Mong quý vị tiếp tục phối hợp sát sao.',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Xác nhận',
						japaneseRubyText: 'ありがとうございます。[報告書]{ほうこくしょ}をお[送]{おく}りいたします。'
					},
					{
						level: 'standard',
						labelVi: 'Chuẩn N1',
						japaneseRubyText: 'ご[承認]{しょうにん}いただきありがとうございます。[十七時]{じゅうしちじ}までに[報告書]{ほうこくしょ}をご[提出]{ていしゅつ}いたします。'
					},
					{
						level: 'native',
						labelVi: 'Trang trọng',
						japaneseRubyText: 'ご[理解]{りかい}とご[承認]{しょうにん}を[賜]{たまわ}り、[厚]{あつ}く[御礼]{おんれい}[申]{もう}し[上]{あ}げます。[万全]{ばんぜん}の[体制]{たいせい}で[対応]{たいおう}にあたります。'
					}
				]
			}
		]
	},
	{
		id: 'fudousan-n3',
		jlptLevel: 'N3',
		categoryVi: 'Nhà ở & Hợp đồng',
		titleVi: 'Thuê nhà & Hỏi chi phí hợp đồng tại Công ty Bất động sản (Fudousanya)',
		aiPersonaVi: 'Nhân viên tư vấn bất động sản Nhật Bản (nhiệt tình, giải thích rõ điều khoản)',
		guardrailVi: 'Từ vựng thuê nhà N3: 家賃 (tiền nhà), 徒歩〜分, 敷金・礼金 (tiền cọc/lễ), 共益費, 初期費用, 内見 (xem phòng).',
		openingRuby:
			'いらっしゃいませ！お[部屋]{へや}[探]{さが}しですね。ご[希望]{きぼう}のエリアや[家賃]{やちん}、こだわり[条件]{じょうけん}を[教]{おし}えていただけますか？',
		openingVi: 'Xin kính chào quý khách! Anh/chị đang tìm thuê phòng phải không ạ? Anh/chị có thể cho biết khu vực mong muốn, mức tiền nhà và điều kiện ưu tiên không ạ?',
		keyVocab: [
			{
				word: '家賃',
				reading: 'やちん',
				rubyNotation: '[家賃]{やちん}',
				sinoVi: 'GIA NHẪM',
				meaningVi: 'Tiền thuê nhà hằng tháng'
			},
			{
				word: '敷金・礼金',
				reading: 'しききん・れいきん',
				rubyNotation: '[敷金]{しききん}・[礼金]{れいきん}',
				sinoVi: 'PHU KIM / LỄ KIM',
				meaningVi: 'Tiền đặt cọc và tiền lễ cho chủ nhà'
			},
			{
				word: '初期費用',
				reading: 'しょきひよう',
				rubyNotation: '[初期費用]{しょきひよう}',
				sinoVi: 'SƠ KỲ PHÍ DỤNG',
				meaningVi: 'Tổng chi phí đầu vào khi ký hợp đồng'
			},
			{
				word: '内見',
				reading: 'ないけん',
				rubyNotation: '[内見]{ないけん}',
				sinoVi: 'NỘI KIẾN',
				meaningVi: 'Đi xem trực tiếp bên trong căn hộ'
			}
		],
		initialSuggestions: [
			{
				level: 'basic',
				labelVi: 'Mức 1 (Ngắn gọn)',
				japaneseRubyText: '[家賃]{やちん}は[七万円]{ななまんえん}[以内]{いない}で、[駅]{えき}から[近]{ちか}い[部屋]{へや}がいいです。'
			},
			{
				level: 'standard',
				labelVi: 'Mức 2 (Chuẩn N3)',
				japaneseRubyText: '[共益費]{きょうえきひ}[込]{こ}みで[七万円]{ななまんえん}[以内]{いない}、[駅]{えき}から[徒歩]{とほ}[十分]{じゅっぷん}[以内]{いない}の[部屋]{へや}を[探]{さが}しています。'
			},
			{
				level: 'native',
				labelVi: 'Mức 3 (Tự nhiên)',
				japaneseRubyText: '[通勤]{つうきん}しやすい[路線]{ろせん}で、[家賃]{やちん}は[共益費]{きょうえきひ}[込]{こ}み[七万円]{ななまんえん}[以下]{いか}、[二階以上]{にかいいじょう}の[物件]{ぶっけん}を[希望]{きぼう}しています。'
			}
		],
		missions: [
			{
				id: 'fudousan-m1',
				labelVi: '1. Nêu ngân sách tiền nhà (家賃) và điều kiện khoảng cách tới ga (徒歩)',
				matchKeywords: ['家賃', 'やちん', '万円', '駅', '徒歩', 'とほ', '共益費', '探して', '希望'],
				nextAiReplyRuby:
					'かしこまりました！それでしたら、[駅]{えき}[徒歩]{とほ}[八分]{はっぷん}、[家賃]{やちん}[六万五千円]{ろくまんごせんえん}・[共益費]{きょうえきひ}[三千円]{さんぜんえん}の[明]{あか}るい1Kの[物件]{ぶっけん}がございます。ご[質問]{しつもん}はありますか？',
				nextAiReplyVi: 'Vâng ạ! Nếu vậy chúng tôi có căn hộ 1K sáng sủa cách ga 8 phút đi bộ, tiền nhà 65.000 yên và phí quản lý 3.000 yên. Anh/chị có thắc mắc gì không ạ?',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Mức 1 (Ngắn gọn)',
						japaneseRubyText: '[敷金]{しききん}と[礼金]{れいきん}はかかりますか？'
					},
					{
						level: 'standard',
						labelVi: 'Mức 2 (Chuẩn N3)',
						japaneseRubyText: '[敷金]{しききん}・[礼金]{れいきん}や[初期費用]{しょきひよう}は[全部]{ぜんぶ}でいくらぐらいかかりますか？'
					},
					{
						level: 'native',
						labelVi: 'Mức 3 (Tự nhiên)',
						japaneseRubyText: 'その[物件]{ぶっけん}は[敷金]{しききん}・[礼金]{れいきん}ありでしょうか。[初期費用]{しょきひよう}の[目安]{めやす}と[外国人]{がいこくじん}[契約]{けいやく}が[可能]{かのう}か[教]{おし}えていただけますか？'
					}
				]
			},
			{
				id: 'fudousan-m2',
				labelVi: '2. Hỏi rõ tiền cọc/lễ (敷金・礼金), chi phí đầu vào (初期費用) & điều kiện hợp đồng',
				matchKeywords: ['敷金', 'しききん', '礼金', 'れいきん', '初期費用', '契約', '外国人', 'いくら'],
				nextAiReplyRuby:
					'[敷金]{しききん}は[一か月分]{いっかげつぶん}、[礼金]{れいきん}はゼロで、[初期費用]{しょきひよう}は[合計]{ごうけい}[二十二万円]{にじゅうにまんえん}ほどです。[外国人]{がいこくじん}の[方]{かた}も[保証会社]{ほしょうがいしゃ}[利用]{りよう}でご[契約]{けいやく}[可能]{かのう}ですよ。よろしければ[内見]{ないけん}してみませんか？',
				nextAiReplyVi: 'Tiền cọc 1 tháng, miễn tiền lễ, tổng chi phí đầu vào khoảng 220.000 yên ạ. Người nước ngoài có thể ký hợp đồng thông qua công ty bảo lãnh. Nếu ưng ý, anh/chị có muốn đi xem phòng trực tiếp không ạ?',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Mức 1 (Ngắn gọn)',
						japaneseRubyText: 'はい、[土曜日]{どようび}に[内見]{ないけん}したいです。'
					},
					{
						level: 'standard',
						labelVi: 'Mức 2 (Chuẩn N3)',
						japaneseRubyText: 'ぜひお[願]{ねが}いします。[今度]{こんど}の[土曜日]{どようび}の[午前]{ごぜん}[十時]{じゅうじ}に[内見]{ないけん}の[予約]{よやく}はできますか？'
					},
					{
						level: 'native',
						labelVi: 'Mức 3 (Tự nhiên)',
						japaneseRubyText: '[条件]{じょうけん}がすごく[合]{あ}いそうなので、ぜひ[内見]{ないけん}させてください。[土曜日]{どようび}の[午前中]{ごぜんちゅう}で[空]{あ}いているお[時間]{じかん}はございますか？'
					}
				]
			},
			{
				id: 'fudousan-m3',
				labelVi: '3. Hẹn lịch đi xem phòng trực tiếp (内見) vào cuối tuần',
				matchKeywords: ['内見', 'ないけん', '予約', '土曜', '日曜', '午前', '午後', '見たい', 'お願い'],
				nextAiReplyRuby:
					'ありがとうございます！では[土曜日]{どようび}[午前]{ごぜん}[十時]{じゅうじ}に[当店]{とうてん}にてお[待]{ま}ちしております。[当日]{とうじつ}は[在留]{ざいりゅう}カードがあると[手続]{てつづ}きのご[相談]{そうだん}もスムーズです！',
				nextAiReplyVi: 'Cảm ơn anh/chị rất nhiều! Vậy chúng tôi xin hẹn đón anh/chị lúc 10 giờ sáng thứ Bảy tại văn phòng. Hôm đó mang theo Thẻ cư trú thì việc tư vấn thủ tục sẽ rất thuận tiện ạ!',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Xác nhận lịch hẹn',
						japaneseRubyText: 'わかりました。[土曜日]{どようび}よろしくお[願]{ねが}いします。'
					},
					{
						level: 'standard',
						labelVi: 'Chuẩn N3',
						japaneseRubyText: '承知しました。[在留]{ざいりゅう}カードを[持]{も}って[伺]{うかが}います。ありがとうございます。'
					},
					{
						level: 'native',
						labelVi: 'Tự nhiên lịch sự',
						japaneseRubyText: 'ご[丁寧]{ていねい}なご[案内]{あんない}をありがとうございます。[土曜日]{どようび}の[十時]{じゅうじ}に[伺]{うかが}いますので、よろしくお[願]{ねが}いいたします。'
					}
				]
			}
		]
	},
	{
		id: 'kaigi-proposal-n1',
		jlptLevel: 'N1',
		categoryVi: 'Đàm phán & Chiến lược N1',
		titleVi: 'Thuyết trình Đề xuất Cải tiến & Bảo vệ Ngân sách trước Ban Giám đốc (Keigo N1)',
		aiPersonaVi: 'Giám đốc Điều hành Nhật Bản (sắc sảo về chi phí, ROI và rủi ro vận hành)',
		guardrailVi: 'Kính ngữ thương mại N1: 提案申し上げます, 費用対効果 (ROI), 段階的導入, ご決裁 (phê duyệt).',
		openingRuby:
			'[本日]{ほんじつ}の[議題]{ぎだい}である[業務]{ぎょうむ}[自動化]{じどうか}プロジェクトの[予算]{よさん}[申請]{しんせい}について、まずは[導入]{どうにゅう}の[背景]{はいけい}と[狙]{ねら}いを[簡潔]{かんけつ}にご[説明]{せつめい}いただけますか。',
		openingVi: 'Về hồ sơ xin phê duyệt ngân sách dự án tự động hóa nghiệp vụ trong chương trình họp hôm nay, trước tiên bạn có thể trình bày ngắn gọn bối cảnh và mục tiêu triển khai không?',
		keyVocab: [
			{
				word: '費用対効果',
				reading: 'ひようたいこうか',
				rubyNotation: '[費用対効果]{ひようたいこうか}',
				sinoVi: 'PHÍ DỤNG ĐỐI HIỆU QUẢ',
				meaningVi: 'Hiệu quả đầu tư so với chi phí (ROI)'
			},
			{
				word: '段階的導入',
				reading: 'だんかいてきどうにゅう',
				rubyNotation: '[段階的導入]{だんかいてきどうにゅう}',
				sinoVi: 'GIAI ĐOẠN ĐÍCH ĐẠO NHẬP',
				meaningVi: 'Triển khai từng giai đoạn để kiểm soát rủi ro'
			},
			{
				word: 'ご決裁',
				reading: 'ごけっさい',
				rubyNotation: 'ご[決裁]{けっさい}',
				sinoVi: 'QUYẾT TÀI',
				meaningVi: 'Sự phê duyệt chính thức của lãnh đạo'
			}
		],
		initialSuggestions: [
			{
				level: 'basic',
				labelVi: 'Mức 1 (Rõ trọng tâm)',
				japaneseRubyText: '[手作業]{てさぎょう}の[集計]{しゅうけい}[業務]{ぎょうむ}を[自動化]{じどうか}し、[月間]{げっかん}[百時間]{ひゃくじかん}の[工数]{こうすう}を[削減]{さくげん}することが[狙]{ねら}いです。'
			},
			{
				level: 'standard',
				labelVi: 'Mức 2 (Chuẩn N1)',
				japaneseRubyText: '[現在]{げんざい}[毎月]{まいつき}[百二十時間]{ひゃくにじゅうじかん}を[要]{よう}している[請求]{せいきゅう}[突合]{とつごう}[業務]{ぎょうむ}を[自動化]{じどうか}し、[人的]{じんてき}ミス[防止]{ぼうし}と[生産性]{せいさんせい}[向上]{こうじょう}を[図]{はか}る[提案]{ていあん}でございます。'
			},
			{
				level: 'native',
				labelVi: 'Mức 3 (Hội đồng quản trị)',
				japaneseRubyText: '[事業]{じぎょう}[拡大]{かくだい}に[伴]{ともな}い[経理]{けいり}[部門]{ぶもん}の[手作業]{てさぎょう}[負荷]{ふか}が[限界]{げんかい}に[達]{たっ}しております。[自動化]{じどうか}[基盤]{きばん}の[導入]{どうにゅう}により、[工数]{こうすう}を[七割]{ななわり}[削減]{さくげん}しつつ[監査]{かんさ}[品質]{ひんしつ}を[底上]{そこあ}げする[所存]{しょぞん}でございます。'
			}
		],
		missions: [
			{
				id: 'kaigi-m1',
				labelVi: '1. Trình bày ngắn gọn nút thắt hiện tại & mục tiêu định lượng của đề xuất',
				matchKeywords: ['自動化', 'じどうか', '削減', 'さくげん', '工数', '負荷', '生産性', '提案', '時間'],
				nextAiReplyRuby:
					'[課題認識]{かだいにんしき}は[妥当]{だとう}ですね。ただ、[初期]{しょき}[投資]{とうし}[三百万円]{さんびゃくまんえん}に[見合]{みあ}う[費用対効果]{ひようたいこうか}は[何]{なん}か月で[回収]{かいしゅう}できる[見込]{みこ}みでしょうか？また、[現場]{げんば}の[混乱]{こんらん}リスクはどう[抑]{おさ}えますか？',
				nextAiReplyVi: 'Nhận diện vấn đề khá xác đáng. Tuy nhiên, hiệu quả đầu tư tương xứng với khoản chi ban đầu 3 triệu yên dự kiến thu hồi trong bao nhiêu tháng? Ngoài ra, bạn kiểm soát rủi ro xáo trộn ở bộ phận vận hành ra sao?',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Mức 1 (Rõ số liệu)',
						japaneseRubyText: '[費用対効果]{ひようたいこうか}は[八か月]{はちかげつ}で[回収]{かいしゅう}[見込]{みこ}みです。まず[一部]{いちぶ}[部署]{ぶしょ}で[試験]{しけん}[導入]{どうにゅう}します。'
					},
					{
						level: 'standard',
						labelVi: 'Mức 2 (Chuẩn N1)',
						japaneseRubyText: '[工数]{こうすう}[削減]{さくげん}[効果]{こうか}により[約]{やく}[九か月]{きゅうかげつ}で[投資]{とうし}[回収]{かいしゅう}できる[試算]{しさん}です。リスク[軽減]{けいげん}のため、[一部署]{いちぶしょ}での[試験]{しけん}[運用]{うんよう}から[段階的導入]{だんかいてきどうにゅう}を[進]{すす}めます。'
					},
					{
						level: 'native',
						labelVi: 'Mức 3 (Thuyết phục cao)',
						japaneseRubyText: '[保守的]{ほしゅてき}な[試算]{しさん}でも[九か月以内]{きゅうかげついない}に[費用対効果]{ひようたいこうか}が[黒字化]{くろじか}する[見通]{みとお}しでございます。[現場]{げんば}[混乱]{こんらん}を[防]{ふせ}ぐべく、[一か月間]{いっかげつかん}の[並行稼働]{へいこうかどう}を[設]{もう}けた[段階的導入]{だんかいてきどうにゅう}を[計画]{けいかく}しております。'
					}
				]
			},
			{
				id: 'kaigi-m2',
				labelVi: '2. Trả lời phản biện về thời gian thu hồi vốn (費用対効果) & lộ trình kiểm soát rủi ro (段階的導入)',
				matchKeywords: ['費用対効果', '回収', 'かいしゅう', '段階的', '試験', '試算', '並行', 'リスク', 'か月'],
				nextAiReplyRuby:
					'[並行稼働]{へいこうかどう}[期間]{きかん}を[設]{もう}けている[点]{てん}と[保守的]{ほしゅてき}な[回収]{かいしゅう}[試算]{しさん}は[評価]{ひょうか}できます。では、[最終的]{さいしゅうてき}に[本日]{ほんじつ}この[場]{ば}で[私]{わたし}どもに[求]{もと}める[意思決定]{いしけってい}を[明確]{めいかく}にしてください。',
				nextAiReplyVi: 'Tôi đánh giá cao việc có giai đoạn chạy song song và bài toán thu hồi vốn thận trọng. Vậy cuối cùng, xin hãy nêu rõ quyết định cụ thể bạn mong muốn Ban Giám đốc phê duyệt ngay tại buổi họp hôm nay.',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Mức 1 (Trực diện)',
						japaneseRubyText: '[第一段階]{だいいちだんかい}の[予算]{よさん}と[来月]{らいげつ}からの[着手]{ちゃくしゅ}をご[承認]{しょうにん}いただけますでしょうか。'
					},
					{
						level: 'standard',
						labelVi: 'Mức 2 (Chuẩn N1)',
						japaneseRubyText: '[本日]{ほんじつ}は[試験]{しけん}[運用]{うんよう}フェーズの[予算]{よさん}[執行]{しっこう}につきご[決裁]{けっさい}を[賜]{たまわ}れますでしょうか。[一か月後]{いっかげつご}に[効果]{こうか}[検証]{けんしょう}をご[報告]{ほうこく}いたします。'
					},
					{
						level: 'native',
						labelVi: 'Mức 3 (Chốt nghị quyết)',
						japaneseRubyText: '[初期]{しょき}[構築費]{こうちくひ}[三百万円]{さんびゃくまんえん}のご[決裁]{けっさい}および[来月]{らいげつ}[一日]{ついたち}からの[試験]{しけん}[運用]{うんよう}[開始]{かいし}をご[承認]{しょうにん}いただけますと[幸]{さいわ}いです。[四半期末]{しはんきまつ}にKPI[達成度]{たっせいど}を[役員会]{やくいんかい}へご[報告]{ほうこく}[申]{もう}し[上]{あ}げます。'
					}
				]
			},
			{
				id: 'kaigi-m3',
				labelVi: '3. Đề nghị Ban Giám đốc phê duyệt ngân sách & cam kết mốc báo cáo KPI (ご決裁 / ご承認)',
				matchKeywords: ['決裁', 'けっさい', '承認', 'しょうにん', '予算', '着手', '報告', 'KPI', '開始'],
				nextAiReplyRuby:
					'[承知]{しょうち}しました。[段階的導入]{だんかいてきどうにゅう}と[四半期末]{しはんきまつ}のKPI[検証]{けんしょう}を[条件]{じょうけん}に、[本案]{ほんあん}を[決裁]{けっさい}いたします。[着実]{ちゃくじつ}な[推進]{すいしん}を[期待]{きたい}していますよ。',
				nextAiReplyVi: 'Nhất trí. Với điều kiện triển khai từng giai đoạn và kiểm chứng KPI cuối quý, tôi chính thức phê duyệt đề xuất này. Rất kỳ vọng vào quá trình triển khai vững chắc của bạn.',
				nextSuggestions: [
					{
						level: 'basic',
						labelVi: 'Cảm ơn lãnh đạo',
						japaneseRubyText: 'ご[承認]{しょうにん}ありがとうございます。[早速]{さっそく}[進]{すす}めます。'
					},
					{
						level: 'standard',
						labelVi: 'Chuẩn N1',
						japaneseRubyText: 'ご[決裁]{けっさい}いただきありがとうございます。[関係]{かんけい}[部署]{ぶしょ}と[連携]{れんけい}し、[着実]{ちゃくじつ}に[遂行]{すいこう}いたします。'
					},
					{
						level: 'native',
						labelVi: 'Trang trọng',
						japaneseRubyText: 'ご[決裁]{けっさい}を[賜]{たまわ}り[厚]{あつ}く[御礼]{おんれい}[申]{もう}し[上]{あ}げます。ご[期待]{きたい}に[沿]{そ}えるよう[全社]{ぜんしゃ}[横断]{おうだん}で[推進]{すいしん}してまいります。'
					}
				]
			}
		]
	}
];

export interface RegisterSampleItem {
	id: string;
	labelVi: string;
	sentenceJp: string;
}

export const REGISTER_SAMPLE_SENTENCES: RegisterSampleItem[] = [
	{
		id: 'reg-anata',
		labelVi: 'Bẫy dịch từng từ "あなた"',
		sentenceJp: 'あなたは何を食べたいですか？'
	},
	{
		id: 'reg-i-adj',
		labelVi: 'Sai chia quá khứ tính từ -i',
		sentenceJp: '昨日の映画はとても面白いでした。'
	},
	{
		id: 'reg-keigo-boss',
		labelVi: 'Nhờ sếp/khách hàng xem tài liệu',
		sentenceJp: 'すみません、この資料を見てもらえますか？'
	},
	{
		id: 'reg-soudan-particle',
		labelVi: 'Sai trợ từ với 相談する',
		sentenceJp: '将来のことについて先生を相談したいです。'
	},
	{
		id: 'reg-transitivity-door',
		labelVi: 'Nhầm tự/tha động từ (開ける vs 開く)',
		sentenceJp: '風が強いので、窓が急に開けました。'
	},
	{
		id: 'reg-okagede-seide',
		labelVi: 'Nhầm sắc thái おかげで vs せいで',
		sentenceJp: '電車が遅れたおかげで、面接に遅刻しました。'
	},
	{
		id: 'reg-keigo-confirm',
		labelVi: 'Nhờ khách hàng kiểm tra file đính kèm',
		sentenceJp: '添付の資料を確認して、返事をください。'
	},
	{
		id: 'reg-keigo-visit',
		labelVi: 'Báo lịch đến thăm công ty đối tác',
		sentenceJp: '来週の火曜日にそちらの会社へ行きます。'
	},
	{
		id: 'reg-invite-lunch',
		labelVi: 'Chuyển đổi lời mời ăn trưa (Bạn bè → Sếp)',
		sentenceJp: '今度、一緒にランチを食べに行かない？'
	},
	{
		id: 'reg-apology-delay',
		labelVi: 'Xin lỗi vì phản hồi email muộn',
		sentenceJp: 'メールの返事が遅くなってごめんなさい。'
	},
	{
		id: 'reg-decline-polite',
		labelVi: 'Từ chối khéo yêu cầu vượt ngân sách',
		sentenceJp: 'その条件は予算が合わないので無理です。'
	},
	{
		id: 'reg-report-done',
		labelVi: 'Báo cáo xong việc & hỏi chỉ thị kế tiếp',
		sentenceJp: 'さっき頼まれた作業が終わったよ。次は何をすればいい？'
	}
];

export interface SrsRecallTargetCard {
	cardId: string;
	targetId: string;
	targetType: 'vocab' | 'kanji' | 'grammar';
	headword: string;
	reading: string;
	sinoVi?: string;
	meaningVi: string;
	jlptLevel: JlptLevel | string;
	isLeech: boolean;
	isDue: boolean;
	matched: boolean;
	usedHiraganaOnly?: boolean;
	socraticHintVi: string;
}

export const FALLBACK_SRS_TARGETS: SrsRecallTargetCard[] = [
	{
		cardId: 'demo-srs-akirameru',
		targetId: 'vocab:akirameru',
		targetType: 'vocab',
		headword: '諦める',
		reading: 'あきらめる',
		sinoVi: 'ĐẾ',
		meaningVi: 'Từ bỏ, bỏ cuộc',
		jlptLevel: 'N3',
		isLeech: true,
		isDue: true,
		matched: false,
		socraticHintVi: 'Nói về lúc gặp bài đọc hiểu khó nhưng bạn quyết không bỏ cuộc'
	},
	{
		cardId: 'demo-srs-soudan',
		targetId: 'vocab:soudan',
		targetType: 'vocab',
		headword: '相談する',
		reading: 'そうだんする',
		sinoVi: 'TƯƠNG ĐÀM',
		meaningVi: 'Bàn bạc, hỏi ý kiến (đi với trợ từ に)',
		jlptLevel: 'N4',
		isLeech: true,
		isDue: true,
		matched: false,
		socraticHintVi: 'Nói xem khi gặp khó khăn bạn sẽ bàn bạc với giáo viên hay đàn anh'
	},
	{
		cardId: 'demo-srs-kakunin',
		targetId: 'vocab:kakunin',
		targetType: 'vocab',
		headword: '確認する',
		reading: 'かくにんする',
		sinoVi: 'XÁC NHẬN',
		meaningVi: 'Kiểm tra lại, xác nhận',
		jlptLevel: 'N3',
		isLeech: false,
		isDue: true,
		matched: false,
		socraticHintVi: 'Nói về thói quen kiểm tra lại lịch trình hoặc lỗi sai trước khi nộp bài'
	},
	{
		cardId: 'demo-srs-nimokakawarazu',
		targetId: 'grammar:nimokakawarazu',
		targetType: 'grammar',
		headword: '〜にもかかわらず',
		reading: 'にもかかわらず',
		meaningVi: 'Mặc dù / Bất chấp...',
		jlptLevel: 'N2',
		isLeech: false,
		isDue: true,
		matched: false,
		socraticHintVi: 'Đặt câu diễn tả mặc dù bận đi làm/đi học nhưng vẫn duy trì ôn tiếng Nhật'
	},
	{
		cardId: 'demo-srs-benri',
		targetId: 'vocab:benri',
		targetType: 'vocab',
		headword: '便利',
		reading: 'べんり',
		sinoVi: 'TIỆN LỢI',
		meaningVi: 'Tiện lợi, thuận tiện',
		jlptLevel: 'N5',
		isLeech: false,
		isDue: true,
		matched: false,
		socraticHintVi: 'Kể về một dịch vụ ở Konbini hoặc ứng dụng học tập mà bạn thấy rất tiện lợi'
	},
	{
		cardId: 'demo-srs-nareru',
		targetId: 'vocab:nareru',
		targetType: 'vocab',
		headword: '慣れる',
		reading: 'なれる',
		sinoVi: 'QUÁN',
		meaningVi: 'Quen dần với (đi với trợ từ に)',
		jlptLevel: 'N4',
		isLeech: true,
		isDue: true,
		matched: false,
		socraticHintVi: 'Kể xem bạn đã quen dần với cuộc sống mới hay thói quen học mỗi ngày chưa'
	},
	{
		cardId: 'demo-srs-junbi',
		targetId: 'vocab:junbi',
		targetType: 'vocab',
		headword: '準備する',
		reading: 'じゅんびする',
		sinoVi: 'CHUẨN BỊ',
		meaningVi: 'Chuẩn bị sẵn sàng',
		jlptLevel: 'N4',
		isLeech: false,
		isDue: true,
		matched: false,
		socraticHintVi: 'Nói về việc chuẩn bị tài liệu trước buổi họp hoặc chuẩn bị cho kỳ thi JLPT'
	},
	{
		cardId: 'demo-srs-youninaru',
		targetId: 'grammar:youninaru',
		targetType: 'grammar',
		headword: '〜ようになる',
		reading: 'ようになる',
		meaningVi: 'Trở nên có thể / Dần hình thành thói quen mới',
		jlptLevel: 'N4',
		isLeech: false,
		isDue: true,
		matched: false,
		socraticHintVi: 'Chia sẻ một kỹ năng tiếng Nhật mà gần đây bạn đã làm được nhờ luyện tập'
	},
	{
		cardId: 'demo-srs-eikyou',
		targetId: 'vocab:eikyou',
		targetType: 'vocab',
		headword: '影響',
		reading: 'えいきょう',
		sinoVi: 'ẢNH HƯỞNG',
		meaningVi: 'Sự ảnh hưởng, tác động',
		jlptLevel: 'N3',
		isLeech: false,
		isDue: true,
		matched: false,
		socraticHintVi: 'Đặt câu nói về ảnh hưởng của thời tiết đến lịch trình hoặc AI đến công việc'
	},
	{
		cardId: 'demo-srs-kaizen',
		targetId: 'vocab:kaizen',
		targetType: 'vocab',
		headword: '改善する',
		reading: 'かいぜんする',
		sinoVi: 'CẢI THIỆN',
		meaningVi: 'Cải thiện, khắc phục cho tốt hơn',
		jlptLevel: 'N3',
		isLeech: false,
		isDue: true,
		matched: false,
		socraticHintVi: 'Nêu một điểm trong phương pháp học hoặc quy trình làm việc bạn muốn cải thiện'
	},
	{
		cardId: 'demo-srs-dounyuu',
		targetId: 'vocab:dounyuu',
		targetType: 'vocab',
		headword: '導入する',
		reading: 'どうにゅうする',
		sinoVi: 'ĐẠO NHẬP',
		meaningVi: 'Đưa vào triển khai, áp dụng hệ thống mới',
		jlptLevel: 'N2',
		isLeech: false,
		isDue: true,
		matched: false,
		socraticHintVi: 'Nói về việc công ty hoặc trường học đưa một công cụ số mới vào áp dụng'
	},
	{
		cardId: 'demo-srs-fukaketsu',
		targetId: 'vocab:fukaketsu',
		targetType: 'vocab',
		headword: '不可欠',
		reading: 'ふかけつ',
		sinoVi: 'BẤT KHẢ KHUYẾT',
		meaningVi: 'Thiết yếu, không thể thiếu được',
		jlptLevel: 'N1',
		isLeech: true,
		isDue: true,
		matched: false,
		socraticHintVi: 'Nêu một yếu tố không thể thiếu để xây dựng lòng tin hoặc đạt JLPT N1'
	}
];

export interface QuickGlossaryEntry {
	word: string;
	reading: string;
	sinoVi?: string;
	jlpt?: JlptLevel;
	meaningVi: string;
}

export const INLINE_WORD_GLOSSARY: Record<string, QuickGlossaryEntry> = {
	弁当: { word: '弁当', reading: 'べんとう', sinoVi: 'BIỆN ĐƯƠNG', jlpt: 'N5', meaningVi: 'Cơm hộp Bento' },
	温: { word: '温める', reading: 'あたためる', sinoVi: 'ÔN', jlpt: 'N4', meaningVi: 'Hâm nóng đồ ăn' },
	袋: { word: '袋', reading: 'ふくろ', sinoVi: 'ĐẠI', jlpt: 'N5', meaningVi: 'Túi đựng / Túi nilon' },
	箸: { word: 'お箸', reading: 'おはし', sinoVi: 'TRỨ', jlpt: 'N5', meaningVi: 'Đôi đũa' },
	会計: { word: 'お会計', reading: 'おかいけい', sinoVi: 'HỘI KẾ', jlpt: 'N4', meaningVi: 'Thanh toán / Tính tiền' },
	熱: { word: '熱', reading: 'ねつ', sinoVi: 'NHIỆT', jlpt: 'N4', meaningVi: 'Sốt / Nhiệt độ' },
	喉: { word: '喉', reading: 'のど', sinoVi: 'HẦU', jlpt: 'N4', meaningVi: 'Cổ họng' },
	保険証: { word: '保険証', reading: 'ほけんしょう', sinoVi: 'BẢO HIỂM CHỨNG', jlpt: 'N3', meaningVi: 'Thẻ bảo hiểm y tế' },
	試験: { word: '試験', reading: 'しけん', sinoVi: 'THÍ NGHIỆM', jlpt: 'N4', meaningVi: 'Kỳ thi / Kiểm tra' },
	住所変更: { word: '住所変更', reading: 'じゅうしょへんこう', sinoVi: 'TRÚ SỞ BIẾN CANH', jlpt: 'N3', meaningVi: 'Đổi địa chỉ cư trú' },
	自己紹介: { word: '自己紹介', reading: 'じこしょうかい', sinoVi: 'TỰ KỶ GIỚI THIỆU', jlpt: 'N4', meaningVi: 'Tự giới thiệu bản thân' },
	進捗: { word: '進捗', reading: 'しんちょく', sinoVi: 'TIẾN TRỆ', jlpt: 'N2', meaningVi: 'Tiến độ dự án' },
	遅延: { word: '遅延', reading: 'ちえん', sinoVi: 'TRÌ DIÊN', jlpt: 'N2', meaningVi: 'Sự chậm trễ tiến độ' },
	対策: { word: '対策', reading: 'たいさく', sinoVi: 'ĐỐI SÁCH', jlpt: 'N2', meaningVi: 'Đối sách / Giải pháp' },
	暫定対応: { word: '暫定対応', reading: 'ざんていたいおう', sinoVi: 'TẠM ĐỊNH ĐỐI ỨNG', jlpt: 'N1', meaningVi: 'Khắc phục tạm thời' },
	根本原因: { word: '根本原因', reading: 'こんぽんげんいん', sinoVi: 'CĂN BẢN NGUYÊN NHÂN', jlpt: 'N1', meaningVi: 'Nguyên nhân gốc rễ' },
	再発防止策: { word: '再発防止策', reading: 'さいはつぼうしさく', sinoVi: 'TÁI PHÁT PHÒNG CHỈ SÁCH', jlpt: 'N1', meaningVi: 'Biện pháp chống tái diễn' },
	諦める: { word: '諦める', reading: 'あきらめる', sinoVi: 'ĐẾ', jlpt: 'N3', meaningVi: 'Từ bỏ, bỏ cuộc' },
	相談: { word: '相談', reading: 'そうだん', sinoVi: 'TƯƠNG ĐÀM', jlpt: 'N4', meaningVi: 'Thảo luận, hỏi ý kiến' },
	確認: { word: '確認', reading: 'かくにん', sinoVi: 'XÁC NHẬN', jlpt: 'N3', meaningVi: 'Kiểm tra, xác nhận' },
	勉強: { word: '勉強', reading: 'べんきょう', sinoVi: 'MIỄN CƯỜNG', jlpt: 'N5', meaningVi: 'Học tập, nghiên cứu' },
	家賃: { word: '家賃', reading: 'やちん', sinoVi: 'GIA NHẪM', jlpt: 'N3', meaningVi: 'Tiền thuê nhà hằng tháng' },
	敷金: { word: '敷金', reading: 'しききん', sinoVi: 'PHU KIM', jlpt: 'N3', meaningVi: 'Tiền đặt cọc khi thuê nhà' },
	礼金: { word: '礼金', reading: 'れいきん', sinoVi: 'LỄ KIM', jlpt: 'N3', meaningVi: 'Tiền lễ cảm ơn chủ nhà (không hoàn lại)' },
	共益費: { word: '共益費', reading: 'きょうえきひ', sinoVi: 'CỘNG ÍCH PHÍ', jlpt: 'N3', meaningVi: 'Phí quản lý chung cư hằng tháng' },
	初期費用: { word: '初期費用', reading: 'しょきひよう', sinoVi: 'SƠ KỲ PHÍ DỤNG', jlpt: 'N3', meaningVi: 'Tổng chi phí đầu vào khi thuê nhà' },
	内見: { word: '内見', reading: 'ないけん', sinoVi: 'NỘI KIẾN', jlpt: 'N3', meaningVi: 'Xem trực tiếp bên trong căn hộ' },
	契約: { word: '契約', reading: 'けいやく', sinoVi: 'KHẾ ƯỚC', jlpt: 'N3', meaningVi: 'Hợp đồng' },
	徒歩: { word: '徒歩', reading: 'とほ', sinoVi: 'ĐỒ BỘ', jlpt: 'N3', meaningVi: 'Đi bộ' },
	物件: { word: '物件', reading: 'ぶっけん', sinoVi: 'VẬT KIỆN', jlpt: 'N2', meaningVi: 'Bất động sản, căn hộ cho thuê' },
	提案: { word: '提案', reading: 'ていあん', sinoVi: 'ĐỀ ÁN', jlpt: 'N3', meaningVi: 'Đề xuất, kiến nghị' },
	予算: { word: '予算', reading: 'よさん', sinoVi: 'DỰ TOÁN', jlpt: 'N3', meaningVi: 'Ngân sách dự kiến' },
	費用対効果: { word: '費用対効果', reading: 'ひようたいこうか', sinoVi: 'PHÍ DỤNG ĐỐI HIỆU QUẢ', jlpt: 'N1', meaningVi: 'Hiệu quả đầu tư (ROI)' },
	段階的導入: { word: '段階的導入', reading: 'だんかいてきどうにゅう', sinoVi: 'GIAI ĐOẠN ĐÍCH ĐẠO NHẬP', jlpt: 'N1', meaningVi: 'Triển khai từng giai đoạn' },
	決裁: { word: '決裁', reading: 'けっさい', sinoVi: 'QUYẾT TÀI', jlpt: 'N1', meaningVi: 'Phê duyệt chính thức từ ban lãnh đạo' },
	承認: { word: '承認', reading: 'しょうにん', sinoVi: 'THỪA NHẬN', jlpt: 'N2', meaningVi: 'Phê duyệt, chấp thuận' },
	導入: { word: '導入', reading: 'どうにゅう', sinoVi: 'ĐẠO NHẬP', jlpt: 'N2', meaningVi: 'Đưa vào áp dụng, triển khai' },
	改善: { word: '改善', reading: 'かいぜん', sinoVi: 'CẢI THIỆN', jlpt: 'N3', meaningVi: 'Cải thiện, tối ưu' },
	影響: { word: '影響', reading: 'えいきょう', sinoVi: 'ẢNH HƯỞNG', jlpt: 'N3', meaningVi: 'Ảnh hưởng, tác động' },
	不可欠: { word: '不可欠', reading: 'ふかけつ', sinoVi: 'BẤT KHẢ KHUYẾT', jlpt: 'N1', meaningVi: 'Thiết yếu, không thể thiếu' },
	便利: { word: '便利', reading: 'べんり', sinoVi: 'TIỆN LỢI', jlpt: 'N5', meaningVi: 'Tiện lợi, thuận tiện' },
	慣れる: { word: '慣れる', reading: 'なれる', sinoVi: 'QUÁN', jlpt: 'N4', meaningVi: 'Quen dần với môi trường/việc gì' },
	準備: { word: '準備', reading: 'じゅんび', sinoVi: 'CHUẨN BỊ', jlpt: 'N4', meaningVi: 'Sự chuẩn bị' }
};
