import type { JlptExam, JlptQuestion, JlptSection } from '$types/contracts';
import {
	extractHiraganaReading,
	parseArticleRubySegments,
	stripRubyNotation
} from '$components/reading/reading-data';

export { extractHiraganaReading, parseArticleRubySegments, stripRubyNotation };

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

export interface EvaluatedSectionResult {
	sectionId: string;
	titleVi: string;
	skillCategory: string;
	score: number;
	maxScore: number;
	minPassScore: number;
	correctCount: number;
	totalQuestions: number;
	passedMinScore: boolean;
}

export interface EvaluatedExamResult {
	totalScore: number;
	totalMaxScore: number;
	passTotalScore: number;
	correctCount: number;
	wrongCount: number;
	unansweredCount: number;
	totalQuestions: number;
	hasParalysisFailure: boolean;
	failedSectionTitles: string[];
	isPassed: boolean;
	sectionResults: EvaluatedSectionResult[];
}

export function getSkillTypeLabelVi(skillType: string): string {
	switch (skillType) {
		case 'moji_goi':
			return 'Từ vựng · Chữ Hán (文字・語彙)';
		case 'bunpou':
			return 'Ngữ pháp · Cấu trúc câu (文法)';
		case 'dokkai':
			return 'Đọc hiểu văn bản (読解 · Split-pane)';
		case 'choukai':
			return 'Nghe hiểu giọng Nhật (聴解 · Audio)';
		default:
			return 'Kỹ năng tổng hợp';
	}
}

/**
 * Trải phẳng toàn bộ câu hỏi của đề thi kèm tham chiếu phần thi chứa câu đó.
 */
export interface FlattenedExamQuestion {
	flatIndex: number;
	sectionIndex: number;
	section: JlptSection;
	question: JlptQuestion;
}

export function flattenExamQuestions(exam: JlptExam): FlattenedExamQuestion[] {
	const list: FlattenedExamQuestion[] = [];
	let flatIndex = 0;
	exam.sections.forEach((section, sectionIndex) => {
		for (const question of section.questions) {
			list.push({
				flatIndex,
				sectionIndex,
				section,
				question
			});
			flatIndex += 1;
		}
	});
	return list;
}

/**
 * Chấm điểm chuẩn JLPT / JFT-Basic CBT:
 * - Quy chuẩn điểm từng phần theo `section.maxScore`
 * - Kiểm tra chặt chẽ Điểm liệt từng phần (`score >= section.minPassScore`)
 * - Kết luận ĐẠT chỉ khi `totalScore >= exam.passTotalScore` VÀ không có phần nào bị điểm liệt!
 */
export function evaluateJlptAttempt(
	exam: JlptExam,
	answersMap: Record<string, string>
): EvaluatedExamResult {
	const sectionResults: EvaluatedSectionResult[] = [];
	let totalScore = 0;
	let totalCorrect = 0;
	let totalWrong = 0;
	let totalUnanswered = 0;
	let totalQuestions = 0;
	const failedSectionTitles: string[] = [];

	for (const section of exam.sections) {
		let rawSum = 0;
		let rawEarned = 0;
		let secCorrect = 0;

		for (const q of section.questions) {
			const pts = q.points > 0 ? q.points : 1;
			rawSum += pts;
			totalQuestions += 1;
			const picked = answersMap[q.id];
			if (!picked) {
				totalUnanswered += 1;
			} else if (picked === q.correctOptionId) {
				rawEarned += pts;
				secCorrect += 1;
				totalCorrect += 1;
			} else {
				totalWrong += 1;
			}
		}

		const score =
			rawSum > 0
				? rawSum === section.maxScore
					? rawEarned
					: Math.round((rawEarned / rawSum) * section.maxScore)
				: 0;

		const passedMinScore = score >= section.minPassScore;
		if (!passedMinScore) {
			failedSectionTitles.push(section.titleVi);
		}

		totalScore += score;
		sectionResults.push({
			sectionId: section.id,
			titleVi: section.titleVi,
			skillCategory: section.skillCategory,
			score,
			maxScore: section.maxScore,
			minPassScore: section.minPassScore,
			correctCount: secCorrect,
			totalQuestions: section.questions.length,
			passedMinScore
		});
	}

	const hasParalysisFailure = failedSectionTitles.length > 0;
	const isPassed = totalScore >= exam.passTotalScore && !hasParalysisFailure;

	return {
		totalScore,
		totalMaxScore: exam.totalMaxScore,
		passTotalScore: exam.passTotalScore,
		correctCount: totalCorrect,
		wrongCount: totalWrong,
		unansweredCount: totalUnanswered,
		totalQuestions,
		hasParalysisFailure,
		failedSectionTitles,
		isPassed,
		sectionResults
	};
}

/**
 * Kho đề thi thử CBT biên soạn gốc 100% của Duro (JLPT N5 -> N1 & JFT-Basic A2)
 * Bao phủ đầy đủ 4 dạng kỹ năng: moji_goi, bunpou, dokkai (Split-pane) và choukai (Audio TTS).
 */
export const FALLBACK_JLPT_EXAMS: JlptExam[] = [
	{
		id: 'duro-jlpt-n5-cbt-01',
		examType: 'JLPT',
		level: 'N5',
		titleVi: 'Đề thi thử JLPT N5 Chuẩn CBT — Đề số 01 (Đủ 4 Kỹ năng)',
		durationMinutes: 40,
		totalMaxScore: 180,
		passTotalScore: 80,
		sections: [
			{
				id: 'n5-sec-lang',
				titleVi: 'Phần 1: Kiến thức Ngôn ngữ (Từ vựng · Ngữ pháp)',
				skillCategory: 'language_knowledge',
				durationMinutes: 15,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: 'n5-q1',
						number: 1,
						skillType: 'moji_goi',
						promptRuby:
							'「**まいにち** [日本語]{にほんご}の [新聞]{しんぶん}を よみます。」— Từ gạch chân viết bằng chữ Hán đúng là câu nào?',
						options: [
							{ id: 'A', textRuby: '毎日' },
							{ id: 'B', textRuby: '毎週' },
							{ id: 'C', textRuby: '毎月' },
							{ id: 'D', textRuby: '毎年' }
						],
						correctOptionId: 'A',
						explanationVi:
							'「毎日」(まいにち — MỖI NHẬT) là "mỗi ngày". Bẫy thường gặp: 毎週 (まいしゅう - mỗi tuần), 毎月 (まいつき - mỗi tháng), 毎年 (まいとし/まいねん - mỗi năm).',
						points: 30,
						relatedEntryIds: ['vocab:まいにち']
					},
					{
						id: 'n5-q2',
						number: 2,
						skillType: 'bunpou',
						promptRuby:
							'[昨日]{きのう}は [雨]{あめ}が [強]{つよ}かった（　　）、どこへも [行]{い}きませんでした。',
						options: [
							{ id: 'A', textRuby: 'から' },
							{ id: 'B', textRuby: 'けど' },
							{ id: 'C', textRuby: 'たり' },
							{ id: 'D', textRuby: 'より' }
						],
						correctOptionId: 'A',
						explanationVi:
							'「〜から」 chỉ nguyên nhân ("Vì hôm qua mưa lớn nên tôi đã không đi đâu cả"). 「けど」 là "nhưng", 「たり」 liệt kê hành động, 「より」 dùng trong so sánh hơn.',
						points: 30,
						relatedEntryIds: ['grammar:から']
					}
				]
			},
			{
				id: 'n5-sec-dokkai',
				titleVi: 'Phần 2: Đọc hiểu (Dokkai)',
				skillCategory: 'reading',
				durationMinutes: 15,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: 'n5-q3',
						number: 3,
						skillType: 'dokkai',
						passageRuby:
							'リンさんへ\n[今日]{きょう}の[午後]{ごご}、[学校]{がっこう}の[前]{まえ}の[図書館]{としょかん}で[一緒]{いっしょ}に[日本語]{にほんご}を[勉強]{べんきょう}しませんか。[私]{わたし}は[三時]{さんじ}に[授業]{じゅぎょう}が[終]{お}わりますから、[三時]{さんじ}[半]{はん}に[図書館]{としょかん}の[入口]{いりぐち}で[待]{ま}っています。[辞書]{じしょ}は[私]{わたし}が[二冊]{にさつ}[持]{も}っていきますから、リンさんはノートだけ[持]{も}ってきてくださいね。\nさくらより',
						promptRuby: 'リンさんは [今日]{きょう}、なにを [持]{も}っていきますか。',
						options: [
							{ id: 'A', textRuby: '[辞書]{じしょ}と ノート' },
							{ id: 'B', textRuby: 'ノートだけ' },
							{ id: 'C', textRuby: '[辞書]{じしょ}だけ' },
							{ id: 'D', textRuby: '[何]{なに}も [持]{も}っていきません' }
						],
						correctOptionId: 'B',
						explanationVi:
							'Cuối thư Sakura nhắn rõ: 「辞書は私が二冊持っていきますから、リンさんはノートだけ持ってきてくださいね」 ("Từ điển thì mình mang 2 quyển rồi, nên Linh chỉ cần mang theo vở ghi thôi nhé"). Do đó đáp án đúng là B.',
						points: 60,
						relatedEntryIds: ['grammar:だけ']
					}
				]
			},
			{
				id: 'n5-sec-choukai',
				titleVi: 'Phần 3: Nghe hiểu (Choukai)',
				skillCategory: 'listening',
				durationMinutes: 10,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: 'n5-q4',
						number: 4,
						skillType: 'choukai',
						transcriptRuby:
							'[男]{おとこ}の[人]{ひと}と[女]{おんな}の[人]{ひと}がパン[屋]{や}で[話]{はな}しています。[女]{おんな}の[人]{ひと}は[何]{なに}を[買]{か}いますか。\n[男]{おとこ}：いらっしゃいませ。\n[女]{おんな}：すみません、このたまごサンドを[二]{ふた}つください。あと、[牛乳]{ぎゅうにゅう}も[一]{ひと}つお[願]{ねが}いします。コーヒーは[家]{いえ}にありますから、けっこうです。',
						promptRuby: '[女]{おんな}の[人]{ひと}は [何]{なに}を [買]{か}いますか。',
						options: [
							{ id: 'A', textRuby: 'たまごサンド[二]{ふた}つと コーヒー[一]{ひと}つ' },
							{ id: 'B', textRuby: 'たまごサンド[二]{ふた}つと [牛乳]{ぎゅうにゅう}[一]{ひと}つ' },
							{ id: 'C', textRuby: 'たまごサンド[一]{ひと}つと [牛乳]{ぎゅうにゅう}[二]{ふた}つ' },
							{ id: 'D', textRuby: '[牛乳]{ぎゅうにゅう}と コーヒー' }
						],
						correctOptionId: 'B',
						explanationVi:
							'Người nữ gọi 2 bánh sandwich trứng (たまごサンドを二つ) và 1 hộp sữa bò (牛乳も一つ). Câu cuối 「コーヒーは家にありますから、けっこうです」 là bẫy quen thuộc: "Cà phê ở nhà có rồi nên tôi không lấy".',
						points: 60,
						relatedEntryIds: ['vocab:ぎゅうにゅう']
					}
				]
			}
		]
	},
	{
		id: 'duro-jlpt-n4-cbt-01',
		examType: 'JLPT',
		level: 'N4',
		titleVi: 'Đề thi thử JLPT N4 Chuẩn CBT — Đề số 01 (Từ ghép · Tự/Tha động từ)',
		durationMinutes: 45,
		totalMaxScore: 180,
		passTotalScore: 90,
		sections: [
			{
				id: 'n4-sec-lang',
				titleVi: 'Phần 1: Kiến thức Ngôn ngữ (Từ vựng · Ngữ pháp)',
				skillCategory: 'language_knowledge',
				durationMinutes: 15,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: 'n4-q1',
						number: 1,
						skillType: 'moji_goi',
						promptRuby:
							'[風]{かぜ}が [強]{つよ}くて、まどが [急]{きゅう}に （　　）しまいました。',
						options: [
							{ id: 'A', textRuby: '[閉]{し}まって' },
							{ id: 'B', textRuby: '[閉]{し}めて' },
							{ id: 'C', textRuby: '[止]{と}めて' },
							{ id: 'D', textRuby: '[消]{け}して' }
						],
						correctOptionId: 'A',
						explanationVi:
							'Đi với trợ từ 「が」 chỉ trạng thái tự nhiên do gió lớn làm cửa sổ tự đóng lại nên bắt buộc dùng Tự động từ 「閉まる -> 閉まって」. 「閉める」 là Tha động từ (ai đó đóng cửa, đi với を).',
						points: 30,
						relatedEntryIds: ['vocab:しまる']
					},
					{
						id: 'n4-q2',
						number: 2,
						skillType: 'bunpou',
						promptRuby:
							'[先生]{せんせい}の [説明]{せつめい}を [聞]{き}いた（　　）、むずかしい [文法]{ぶんぽう}が よく わかりました。',
						options: [
							{ id: 'A', textRuby: 'せいで' },
							{ id: 'B', textRuby: 'おかげで' },
							{ id: 'C', textRuby: 'ために' },
							{ id: 'D', textRuby: 'ように' }
						],
						correctOptionId: 'B',
						explanationVi:
							'「〜おかげで」 diễn tả nguyên nhân dẫn đến kết quả tích cực kèm sắc thái biết ơn ("Nhờ nghe lời giải thích của thầy cô mà em đã hiểu rõ ngữ pháp khó"). 「〜せいで」 chỉ dùng cho kết quả tiêu cực (đổ lỗi).',
						points: 30,
						relatedEntryIds: ['grammar:おかげで']
					}
				]
			},
			{
				id: 'n4-sec-dokkai',
				titleVi: 'Phần 2: Đọc hiểu (Dokkai)',
				skillCategory: 'reading',
				durationMinutes: 15,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: 'n4-q3',
						number: 3,
						skillType: 'dokkai',
						passageRuby:
							'【アパートの[皆]{みな}さんへのお[知]{し}らせ】\n[来週]{らいしゅう}の[火曜日]{かようび}（[十日]{とおか}）の[午前]{ごぜん}[九時]{くじ}から[正午]{しょうご}まで、[水道]{すいどう}の[点検]{てんけん}[工事]{こうじ}を[行]{おこな}います。その[間]{あいだ}はキッチンやお[風呂]{ふろ}の[水]{みず}が[使]{つか}えなくなりますので、[月曜日]{げつようび}の[夜]{よる}のうちに[飲]{の}み[水]{みず}などをペットボトルに[準備]{じゅんび}しておいてください。なお、[大雨]{おおあめ}の[場合]{ばあい}は[金曜日]{きんようび}に[変更]{へんこう}します。',
						promptRuby:
							'このお[知]{し}らせを[読]{よ}んだ[人]{ひと}は、[月曜日]{げつようび}の[夜]{よる}までに [何]{なに}を しておかなければなりませんか。',
						options: [
							{ id: 'A', textRuby: '[管理人]{かんりにん}に [電話]{でんわ}を かけること' },
							{ id: 'B', textRuby: '[使]{つか}う[水]{みず}を あらかじめ [用意]{ようい}しておくこと' },
							{ id: 'C', textRuby: '[金曜日]{きんようび}の [午前中]{ごぜんちゅう}に [家]{いえ}に いること' },
							{ id: 'D', textRuby: 'お[風呂]{ふろ}の [掃除]{そうじ}を すること' }
						],
						correctOptionId: 'B',
						explanationVi:
							'Thông báo nêu rõ: 「月曜日の夜のうちに飲み水などをペットボトルに準備しておいてください」 ("Trong tối thứ Hai, xin hãy chuẩn bị sẵn nước uống vào chai nhựa") vì sáng thứ Ba từ 9h đến 12h trưa cắt nước bảo trì.',
						points: 60,
						relatedEntryIds: ['grammar:ておく']
					}
				]
			},
			{
				id: 'n4-sec-choukai',
				titleVi: 'Phần 3: Nghe hiểu (Choukai)',
				skillCategory: 'listening',
				durationMinutes: 15,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: 'n4-q4',
						number: 4,
						skillType: 'choukai',
						transcriptRuby:
							'[会社]{かいしゃ}で[男]{おとこ}の[社員]{しゃいん}と[女]{おんな}の[社員]{しゃいん}が[話]{はな}しています。[男]{おとこ}の[人]{ひと}はこのあと、[最初]{さいしょ}に[何]{なに}をしますか。\n[女]{おんな}：ナムさん、[午後]{ごご}の[会議]{かいぎ}の[資料]{しりょう}はもうコピーしましたか。\n[男]{おとこ}：あ、これからコピーするところです。\n[女]{おんな}：すみませんが、その[前]{まえ}に[会議室]{かいぎしつ}のエアコンをつけて、いすを[十個]{じゅっこ}[並]{なら}べてくれませんか。コピーの[前]{まえ}にお[願]{ねが}いします。',
						promptRuby:
							'[男]{おとこ}の[人]{ひと}はこのあと、[最初]{さいしょ}に [何]{なに}を しますか。',
						options: [
							{ id: 'A', textRuby: '[資料]{しりょう}を コピーする' },
							{ id: 'B', textRuby: '[会議室]{かいぎしつ}の [準備]{じゅんび}を する' },
							{ id: 'C', textRuby: '[部長]{ぶちょう}に メールを [送]{おく}る' },
							{ id: 'D', textRuby: '[資料]{しりょう}を [直]{なお}す' }
						],
						correctOptionId: 'B',
						explanationVi:
							'Dạng câu hỏi hành động đầu tiên 「最初に何をしますか」: Nam định đi photo tài liệu, nhưng đồng nghiệp nhờ 「その前に会議室のエアコンをつけて、いすを十個並べてくれませんか」 ("Trước đó hãy bật điều hòa phòng họp và xếp 10 chiếc ghế giúp tôi"). Vậy việc đầu tiên là chuẩn bị phòng họp (B).',
						points: 60,
						relatedEntryIds: ['grammar:ところだ']
					}
				]
			}
		]
	},
	{
		id: 'duro-jlpt-n3-cbt-01',
		examType: 'JLPT',
		level: 'N3',
		titleVi: 'Đề thi thử JLPT N3 Chuẩn CBT — Đề số 01 (Thực chiến Đọc & Nghe N3)',
		durationMinutes: 50,
		totalMaxScore: 180,
		passTotalScore: 95,
		sections: [
			{
				id: 'n3-sec-lang',
				titleVi: 'Phần 1: Kiến thức Ngôn ngữ (Từ vựng · Ngữ pháp)',
				skillCategory: 'language_knowledge',
				durationMinutes: 15,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: 'n3-q1',
						number: 1,
						skillType: 'moji_goi',
						promptRuby:
							'[新]{あたら}しい パソコンの [買]{か}い[方]{かた}について、[詳]{くわ}しい [先輩]{せんぱい}に （　　）してみた。',
						options: [
							{ id: 'A', textRuby: '[相談]{そうだん}' },
							{ id: 'B', textRuby: '[納得]{なっとく}' },
							{ id: 'C', textRuby: '[我慢]{がまん}' },
							{ id: 'D', textRuby: '[競争]{きょうそう}' }
						],
						correctOptionId: 'A',
						explanationVi:
							'「〜に相談する」(TƯƠNG ĐÀM) là "tham khảo ý kiến / bàn bạc với ai đó". 納得 (nattoku - thuyết phục/hiểu ra), 我慢 (gaman - nhẫn nại), 競争 (kyousou - cạnh tranh).',
						points: 30,
						relatedEntryIds: ['vocab:そうだん']
					},
					{
						id: 'n3-q2',
						number: 2,
						skillType: 'bunpou',
						promptRuby:
							'この[店]{みせ}の ラーメンは スープが [熱]{あつ}い（　　）おいしいから、[早]{はや}く [食]{た}べましょう。',
						options: [
							{ id: 'A', textRuby: 'うちに' },
							{ id: 'B', textRuby: 'あいだに' },
							{ id: 'C', textRuby: 'ついでに' },
							{ id: 'D', textRuby: 'かわりに' }
						],
						correctOptionId: 'A',
						explanationVi:
							'「熱いうちに」 ("tranh thủ lúc còn đang nóng, trước khi nguội mất"). 「〜うちに」 nhấn mạnh làm hành động trước khi trạng thái biến đổi sang hướng không mong muốn, khác với 「〜あいだに」 chỉ mốc thời gian trung tính.',
						points: 30,
						relatedEntryIds: ['grammar:うちに']
					}
				]
			},
			{
				id: 'n3-sec-dokkai',
				titleVi: 'Phần 2: Đọc hiểu (Dokkai)',
				skillCategory: 'reading',
				durationMinutes: 20,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: 'n3-q3',
						number: 3,
						skillType: 'dokkai',
						passageRuby:
							'[外国語]{がいこくご}の[単語]{たんご}を[覚]{おぼ}えるとき、[一度]{いちど}に[何時間]{なんじかん}もノートに[書]{か}き[続]{つづ}ける[人]{ひと}がいる。もちろん[書]{か}くこと[自体]{じたい}は[悪]{わる}くないが、[人間]{にんげん}の[脳]{のう}は「[忘]{わす}れかけたころに[思]{おも}い[出]{だ}す」という[作業]{さぎょう}を[繰]{く}り[返]{かえ}すことで、[記憶]{きおく}を[長期間]{ちょうきかん}[定着]{ていちゃく}させる[性質]{せいしつ}を[持]{も}っている。したがって、[一日]{いちにち}で[完璧]{かんぺき}にしようとするよりも、[短]{みじか}い[時間]{じかん}でもいいから[数日]{すうじつ}おきにテストの[形]{かたち}で[思]{おも}い[出]{だ}すほうがずっと[効果的]{こうかてき}なのである。',
						promptRuby: '[筆者]{ひっしゃ}が [最]{もっと}も [言]{い}いたいことは [何]{なに}か。',
						options: [
							{
								id: 'A',
								textRuby: '[単語]{たんご}は ノートに [書]{か}かずに [耳]{みみ}だけで [覚]{おぼ}えるべきだ'
							},
							{
								id: 'B',
								textRuby:
									'[一度]{いちど}に [長時間]{ちょうじかん}やるより、[間隔]{かんかく}をあけて [思]{おも}い[出]{だ}す[練習]{れんしゅう}が [大切]{たいせつ}だ'
							},
							{
								id: 'C',
								textRuby: '[一日]{いちにち}で [完璧]{かんぺき}に [覚]{おぼ}えないと [意味]{いみ}が ない'
							},
							{
								id: 'D',
								textRuby: '[難]{むずか}しい [単語]{たんご}は [覚]{おぼ}えなくても よい'
							}
						],
						correctOptionId: 'B',
						explanationVi:
							'Luận điểm chính nằm ở câu kết sau 「したがって」: Thay vì cố học hoàn hảo trong 1 ngày, việc ôn truy xuất trí nhớ cách quãng vài ngày một lần dù trong thời gian ngắn sẽ hiệu quả hơn nhiều (đúng nguyên lý FSRS).',
						points: 60,
						relatedEntryIds: ['vocab:きおく']
					}
				]
			},
			{
				id: 'n3-sec-choukai',
				titleVi: 'Phần 3: Nghe hiểu (Choukai)',
				skillCategory: 'listening',
				durationMinutes: 15,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: 'n3-q4',
						number: 4,
						skillType: 'choukai',
						transcriptRuby:
							'[電話]{でんわ}で[客]{きゃく}とホテルのスタッフが[話]{はな}しています。[客]{きゃく}はどうして[予約]{よやく}の[時間]{じかん}を[変更]{へんこう}しますか。\n[客]{きゃく}：もしもし、[今夜]{こんや}[七時]{しちじ}にチェックインの[予約]{よやく}をしているグエンですが、[到着]{とうちゃく}が[九時]{くじ}ごろになりそうなんです。\nスタッフ：かしこまりました。[電車]{でんしゃ}の[遅]{おく}れでしょうか。\n[客]{きゃく}：いいえ、[急]{きゅう}に[取引先]{とりひきさき}との[打]{う}ち[合]{あ}わせが[長引]{ながび}いてしまいまして。ご[迷惑]{めいわく}をおかけします。',
						promptRuby:
							'[客]{きゃく}は どうして チェックインの[時間]{じかん}を [遅]{おく}らせますか。',
						options: [
							{ id: 'A', textRuby: '[電車]{でんしゃ}が [遅]{おく}れているから' },
							{ id: 'B', textRuby: '[道]{みち}に [迷]{まよ}ってしまったから' },
							{ id: 'C', textRuby: '[仕事]{しごと}の [打]{う}ち[合]{あ}わせが [長]{なが}くなったから' },
							{ id: 'D', textRuby: '[予約]{よやく}の [日]{ひ}を [間違]{まちが}えたから' }
						],
						correctOptionId: 'C',
						explanationVi:
							'Nhân viên hỏi có phải do tàu trễ không (bẫy A), nhưng khách phủ nhận 「いいえ、急に取引先との打ち合わせが長引いてしまいまして」 ("Không, do cuộc họp với đối tác đột xuất kéo dài"). Đáp án đúng là C.',
						points: 60,
						relatedEntryIds: ['vocab:うちあわせ']
					}
				]
			}
		]
	},
	{
		id: 'duro-jlpt-n2-cbt-01',
		examType: 'JLPT',
		level: 'N2',
		titleVi: 'Đề thi thử JLPT N2 Chuẩn CBT — Đề số 01 (Kính ngữ Business & Nghị luận)',
		durationMinutes: 55,
		totalMaxScore: 180,
		passTotalScore: 90,
		sections: [
			{
				id: 'n2-sec-lang',
				titleVi: 'Phần 1: Kiến thức Ngôn ngữ (Từ vựng · Ngữ pháp)',
				skillCategory: 'language_knowledge',
				durationMinutes: 15,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: 'n2-q1',
						number: 1,
						skillType: 'moji_goi',
						promptRuby:
							'[新]{あたら}しい セキュリティシステムを [来月]{らいげつ}から 全社に （　　）する [予定]{よてい}だ。',
						options: [
							{ id: 'A', textRuby: '[導入]{どうにゅう}' },
							{ id: 'B', textRuby: '[輸入]{ゆにゅう}' },
							{ id: 'C', textRuby: '[侵入]{しんにゅう}' },
							{ id: 'D', textRuby: '[収入]{しゅうにゅう}' }
						],
						correctOptionId: 'A',
						explanationVi:
							'「導入する」(ĐẠO NHẬP) nghĩa là đưa vào triển khai/áp dụng hệ thống, công nghệ hoặc chế độ mới. 輸入 (nhập khẩu hàng hóa), 侵入 (xâm nhập trái phép), 収入 (thu nhập).',
						points: 30,
						relatedEntryIds: ['vocab:どうにゅう']
					},
					{
						id: 'n2-q2',
						number: 2,
						skillType: 'bunpou',
						promptRuby:
							'お[客様]{きゃくさま}、こちらの [申込書]{もうしこみしょ}に ご[住所]{じゅうしょ}を ご[記入]{きにゅう}（　　）でしょうか。',
						options: [
							{ id: 'A', textRuby: 'させていただけます' },
							{ id: 'B', textRuby: 'いただけます' },
							{ id: 'C', textRuby: 'いたします' },
							{ id: 'D', textRuby: '申し上げます' }
						],
						correctOptionId: 'B',
						explanationVi:
							'Mẫu kính ngữ nhờ khách hàng thực hiện hành động: 「ご/お + Danh từ する + いただけますでしょうか」 ("Quý khách có thể vui lòng điền địa chỉ vào đơn đăng ký này giúp chúng tôi được không ạ?"). Bẫy A (させていただけます) là xin phép tự mình làm, C và D là khiêm nhường ngữ cho hành động của bản thân.',
						points: 30,
						relatedEntryIds: ['grammar:いただけますでしょうか']
					}
				]
			},
			{
				id: 'n2-sec-dokkai',
				titleVi: 'Phần 2: Đọc hiểu (Dokkai)',
				skillCategory: 'reading',
				durationMinutes: 25,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: 'n2-q3',
						number: 3,
						skillType: 'dokkai',
						passageRuby:
							'[近年]{きんねん}、マニュアルどおりに[正確]{せいかく}に[業務]{ぎょうむ}をこなすだけでなく、[想定外]{そうていがい}のトラブルが[生]{しょう}じた[際]{さい}に[柔軟]{じゅうなん}に[判断]{はんだん}できる[人材]{じんざい}が[求]{もと}められている。マニュアルは[過去]{かこ}の[経験]{けいけん}から[導]{みちび}かれた「[失敗]{しっぱい}を[防]{ふせ}ぐための[基準]{きじゅん}」としては[極]{きわ}めて[有効]{ゆうこう}だが、それに[頼]{たよ}りすぎると、「[書]{か}いていないことは[何]{なに}もしない」という[受動的]{じゅどうてき}な[姿勢]{しせい}におちいりかねないからである。',
						promptRuby:
							'[筆者]{ひっしゃ}は マニュアルの [問題点]{もんだいてん}として どのようなことを [挙]{あ}げているか。',
						options: [
							{
								id: 'A',
								textRuby: '[過去]{かこ}の [失敗]{しっぱい}を [防]{ふせ}ぐには [全]{まった}く [役]{やく}に [立]{た}たないこと'
							},
							{
								id: 'B',
								textRuby:
									'[依存]{いぞん}しすぎると、[自]{みずか}ら [考]{かんが}えて [動]{うご}く [姿勢]{しせい}が [失]{うしな}われやすいこと'
							},
							{
								id: 'C',
								textRuby: '[作成]{さくせい}するのに [費用]{ひよう}と [時間]{じかん}が かかりすぎること'
							},
							{
								id: 'D',
								textRuby: '[新入]{しんにゅう}[社員]{しゃいん}が [読]{よ}んでも [理解]{りかい}できないこと'
							}
						],
						correctOptionId: 'B',
						explanationVi:
							'Tác giả khẳng định manual rất hữu hiệu để phòng lỗi cũ, NHƯNG nếu phụ thuộc quá mức (頼りすぎると) thì dễ rơi vào thái độ thụ động "việc gì không ghi thì không làm" (〜におちいりかねない) — tức là mất đi sự chủ động suy nghĩ (B).',
						points: 60,
						relatedEntryIds: ['grammar:かねない']
					}
				]
			},
			{
				id: 'n2-sec-choukai',
				titleVi: 'Phần 3: Nghe hiểu (Choukai)',
				skillCategory: 'listening',
				durationMinutes: 15,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: 'n2-q4',
						number: 4,
						skillType: 'choukai',
						transcriptRuby:
							'ＩＴ[企業]{きぎょう}のミーティングでプロジェクトリーダーとメンバーが[話]{はな}しています。メンバーは[今日中]{きょうじゅう}に[何]{なに}を[優先]{ゆうせん}して[行]{おこな}いますか。\nリーダー：[来週]{らいしゅう}リリースのアプリですが、ログイン[画面]{がめん}の[表示]{ひょうじ}[速度]{そくど}がまだ[遅]{おそ}いという[報告]{ほうこく}がありました。\nメンバー：はい、[デザイン]{でざいん}の[微調整]{びちょうせい}とマニュアルの[翻訳]{ほんやく}も[残]{のこ}っていますが……。\nリーダー：マニュアルは[明日]{あした}でも[構]{かま}いませんし、デザインも[後回]{あとまわ}しにしましょう。まずは[速度]{そくど}[低下]{ていか}の[原因]{げんいん}[調査]{ちょうさ}と[修正]{しゅうせい}を[今日中]{きょうじゅう}にお[願]{ねが}いします。',
						promptRuby:
							'メンバーは [今日中]{きょうじゅう}に [何]{なに}を [最優先]{さいゆうせん}で [行]{おこな}いますか。',
						options: [
							{ id: 'A', textRuby: '[画面]{がめん}デザインの [微調整]{びちょうせい}' },
							{ id: 'B', textRuby: '[操作]{そうさ}マニュアルの [翻訳]{ほんやく}' },
							{ id: 'C', textRuby: '[表示]{ひょうじ}[速度]{そくど}の [原因]{げんいん}[調査]{ちょうさ}と [修正]{しゅうせい}' },
							{ id: 'D', textRuby: '[来週]{らいしゅう}の リリース[日程]{にってい}の [延期]{えんき}' }
						],
						correctOptionId: 'C',
						explanationVi:
							'Leader phân loại rõ mức ưu tiên: Manual để ngày mai cũng được (明日でも構いません), Design gác lại sau (後回しにしましょう), trước tiên trong hôm nay phải điều tra nguyên nhân và sửa lỗi chậm tốc độ hiển thị (C).',
						points: 60,
						relatedEntryIds: ['vocab:ゆうせん']
					}
				]
			}
		]
	},
	{
		id: 'duro-jlpt-n1-cbt-01',
		examType: 'JLPT',
		level: 'N1',
		titleVi: 'Đề thi thử JLPT N1 Chuẩn CBT — Đề số 01 (Văn viết Trang trọng & Học thuật)',
		durationMinutes: 60,
		totalMaxScore: 180,
		passTotalScore: 100,
		sections: [
			{
				id: 'n1-sec-lang',
				titleVi: 'Phần 1: Kiến thức Ngôn ngữ (Từ vựng · Ngữ pháp)',
				skillCategory: 'language_knowledge',
				durationMinutes: 20,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: 'n1-q1',
						number: 1,
						skillType: 'moji_goi',
						promptRuby:
							'[地域]{ちいき}[医療]{いりょう}の [体制]{たいせい}を [維持]{いじ}するためには、[自治体]{じちたい}と [病院]{びょういん}の [連携]{れんけい}が （　　）である。',
						options: [
							{ id: 'A', textRuby: '[不可欠]{ふかけつ}' },
							{ id: 'B', textRuby: '[不思義]{ふしぎ}' },
							{ id: 'C', textRuby: '[不都合]{ふつごう}' },
							{ id: 'D', textRuby: '[不本意]{ふほんい}' }
						],
						correctOptionId: 'A',
						explanationVi:
							'「不可欠」(BẤT KHẢ KHUYẾT) nghĩa là "thiết yếu, không thể thiếu được" — từ vựng cốt lõi của văn nghị luận N1. 不都合 (bất tiện/trục trặc), 不本意 (ngoài ý muốn).',
						points: 30,
						relatedEntryIds: ['vocab:ふかけつ']
					},
					{
						id: 'n1-q2',
						number: 2,
						skillType: 'bunpou',
						promptRuby:
							'いかに [最新]{さいしん}の ＡＩ[技術]{ぎじゅつ}が [発達]{はったつ}した（　　）、[人間]{にんげん}の [共感力]{きょうかんりょく}の すべてを [代替]{だいたい}することは [容易]{ようい}ではない。',
						options: [
							{ id: 'A', textRuby: 'といえども' },
							{ id: 'B', textRuby: 'とばかりに' },
							{ id: 'C', textRuby: 'ともなると' },
							{ id: 'D', textRuby: 'とあいまって' }
						],
						correctOptionId: 'A',
						explanationVi:
							'「いかに〜といえども」 là cấu trúc nhượng bộ trang trọng N1: "Dẫu cho công nghệ AI tối tân có phát triển đến mức nào đi chăng nữa...". とばかりに (như thể muốn nói), ともなると (khi đã lên tới tầm), とあいまって (kết hợp cộng hưởng với).',
						points: 30,
						relatedEntryIds: ['grammar:といえども']
					}
				]
			},
			{
				id: 'n1-sec-dokkai',
				titleVi: 'Phần 2: Đọc hiểu (Dokkai)',
				skillCategory: 'reading',
				durationMinutes: 25,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: 'n1-q3',
						number: 3,
						skillType: 'dokkai',
						passageRuby:
							'[科学的]{かがくてき}な[発見]{はっけん}とは、すでに[確立]{かくりつ}された[定説]{ていせつ}をただ[積]{つ}み[重]{かさ}ねるだけで[生]{う}まれるものではない。むしろ、これまで「[当然]{とうぜん}」とみなされてきた[前提]{ぜんてい}そのものに[疑問]{ぎもん}の[目]{め}を[向]{む}け、[例外]{れいがい}として[見過]{みす}ごされがちな[微細]{びさい}な[違和感]{いわかん}を[手放]{てばな}さずに[検証]{けんしょう}し[続]{つづ}ける[態度]{たいど}からこそ、[新]{あら}たな[知]{ち}の地平が[開]{ひら}かれるのである。',
						promptRuby:
							'[本文]{ほんぶん}によると、[新]{あら}たな[科学的]{かがくてき}[発見]{はっけん}をもたらす[上]{うえ}で[重要]{じゅうよう}なことは[何]{なに}か。',
						options: [
							{
								id: 'A',
								textRuby: '[既存]{きそん}の[定説]{ていせつ}を[疑]{うたが}わずにそのまま[暗記]{あんき}すること'
							},
							{
								id: 'B',
								textRuby: '[例外]{れいがい}をすべて[切]{き}り[捨]{す}てて[単純]{たんじゅん}なモデルを[作]{つく}ること'
							},
							{
								id: 'C',
								textRuby:
									'[常識]{じょうしき}とされる[前提]{ぜんてい}を[問]{と}い[直]{なお}し、[小]{ちい}さな[違和感]{いわかん}を[粘]{ねば}り[強]{づよ}く[検証]{けんしょう}すること'
							},
							{
								id: 'D',
								textRuby: '[過去]{かこ}の[研究]{けんきゅう}[成果]{せいか}を[一切]{いっさい}[参照]{さんしょう}しないこと'
							}
						],
						correctOptionId: 'C',
						explanationVi:
							'Cấu trúc nhấn mạnh 「〜態度からこそ、新たな知の地平が開かれる」 chỉ thẳng luận điểm: Đặt dấu hỏi với những tiền đề vốn được coi là đương nhiên và kiên trì kiểm chứng những bất thường nhỏ dễ bị bỏ qua như ngoại lệ (C).',
						points: 60,
						relatedEntryIds: ['vocab:ぜんてい']
					}
				]
			},
			{
				id: 'n1-sec-choukai',
				titleVi: 'Phần 3: Nghe hiểu (Choukai)',
				skillCategory: 'listening',
				durationMinutes: 15,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: 'n1-q4',
						number: 4,
						skillType: 'choukai',
						transcriptRuby:
							'[経営]{けいえい}[会議]{かいぎ}で[部長]{ぶちょう}と[課長]{かちょう}が[新規]{しんき}[事業]{じぎょう}について[議論]{ぎろん}しています。[部長]{ぶちょう}は[計画案]{けいかくあん}のどこを[見直]{みなお}すべきだと[言]{い}っていますか。\n[課長]{かちょう}：[来期]{らいき}の[海外]{かいがい}[展開]{てんかい}プランですが、[市場]{しじょう}[規模]{きぼ}の[予測]{よそく}データは[十分]{じゅうぶん}に[揃]{そろ}いました。\n[部長]{ぶちょう}：うん、[需要]{じゅよう}の[見通]{みとお}しには[説得力]{せっとくりょく}があるね。ただ、[現地]{げんち}での[保守]{ほしゅ}サポート[要員]{よういん}をどう[確保]{かくほ}するかという[運用面]{うんようめん}の[裏付]{うらづ}けがまだ[手薄]{てうす}じゃないかな。そこを[詰]{つ}めないと[承認]{しょうにん}は[難]{むずか}しいよ。',
						promptRuby:
							'[部長]{ぶちょう}は [計画案]{けいかくあん}の [何]{なに}を [見直]{みなお}す[必要]{ひつよう}があると [指摘]{してき}していますか。',
						options: [
							{ id: 'A', textRuby: '[市場]{しじょう}[規模]{きぼ}の [需要]{じゅよう}[予測]{よそく}データ' },
							{ id: 'B', textRuby: '[現地]{げんち}の サポート[人材]{じんざい}を [確保]{かくほ}する[運用]{うんよう}[計画]{けいかく}' },
							{ id: 'C', textRuby: '[製品]{せいひん}の [販売]{はんばい}[価格]{かかく}の [設定]{せってい}' },
							{ id: 'D', textRuby: '[広告]{こうこく}[宣伝費]{せんでんひ}の [削減]{さくげん}' }
						],
						correctOptionId: 'B',
						explanationVi:
							'Trưởng phòng khen dữ liệu dự báo nhu cầu rất thuyết phục (loại A), nhưng chỉ ra điểm yếu sau 「ただ、…」: cơ sở vận hành về việc đảm bảo nhân sự hỗ trợ bảo trì tại bản địa còn mỏng (手薄 — teusu), cần làm chặt phần đó mới phê duyệt được (B).',
						points: 60,
						relatedEntryIds: ['vocab:かくほ']
					}
				]
			}
		]
	},
	{
		id: 'duro-jft-basic-a2-01',
		examType: 'JFT_BASIC',
		level: 'A2',
		titleVi: 'Đề thi thử JFT-Basic A2 (Kỹ năng đặc định Tokutei Ginou) — Đề CBT 01',
		durationMinutes: 45,
		totalMaxScore: 250,
		passTotalScore: 200,
		sections: [
			{
				id: 'jft-sec-script',
				titleVi: 'Phần 1: Chữ viết, Từ vựng & Hội thoại đời sống',
				skillCategory: 'language_knowledge',
				durationMinutes: 15,
				maxScore: 90,
				minPassScore: 0,
				questions: [
					{
						id: 'jft-q1',
						number: 1,
						skillType: 'moji_goi',
						promptRuby:
							'[病院]{びょういん}の [受付]{うけつけ}で 「[保険証]{ほけんしょう}を [出]{だ}してください」と [言]{い}われました。なにを [出]{だ}しますか。',
						options: [
							{ id: 'A', textRuby: 'Thẻ bảo hiểm y tế' },
							{ id: 'B', textRuby: 'Vé tàu điện ngầm' },
							{ id: 'C', textRuby: 'Sổ tay ghi chép công việc' },
							{ id: 'D', textRuby: 'Bằng lái xe đạp' }
						],
						correctOptionId: 'A',
						explanationVi:
							'「保険証」(ほけんしょう — BẢO HIỂM CHỨNG) là thẻ bảo hiểm y tế — từ vựng sinh hoạt bắt buộc khi đi khám bệnh tại Nhật trong kỳ thi JFT-Basic A2.',
						points: 45,
						relatedEntryIds: ['vocab:ほけんしょう']
					},
					{
						id: 'jft-q2',
						number: 2,
						skillType: 'bunpou',
						promptRuby:
							'[工場]{こうじょう}の [中]{なか}は あぶないですから、ヘルメットを （　　）ください。',
						options: [
							{ id: 'A', textRuby: 'かぶって' },
							{ id: 'B', textRuby: 'はいて' },
							{ id: 'C', textRuby: 'かけて' },
							{ id: 'D', textRuby: 'しめて' }
						],
						correctOptionId: 'A',
						explanationVi:
							'Động từ mặc/đội lên đầu (mũ, mũ bảo hộ ヘルメット) dùng 「かぶる -> かぶって」. 「はく」 dùng cho quần/giày, 「かける」 cho kính mắt, 「しめる」 cho cà vạt/dây an toàn.',
						points: 45,
						relatedEntryIds: ['vocab:かぶる']
					}
				]
			},
			{
				id: 'jft-sec-reading',
				titleVi: 'Phần 2: Đọc hiểu Thông báo Sinh hoạt & Nơi làm việc',
				skillCategory: 'reading',
				durationMinutes: 15,
				maxScore: 80,
				minPassScore: 0,
				questions: [
					{
						id: 'jft-q3',
						number: 3,
						skillType: 'dokkai',
						passageRuby:
							'【ゴミを[出]{だ}すときのルール】\n・[燃]{も}えるゴミ：[毎週]{まいしゅう}[月曜日]{げつようび}と[木曜日]{もくようび}の[朝]{あさ}[八時]{はちじ}までに[出]{だ}してください。\n・ペットボトルとビン：[毎週]{まいしゅう}[水曜日]{すいようび}の[朝]{あさ}[八時]{はちじ}までに、[中]{なか}を[水]{みず}で[洗]{あら}ってから[出]{だ}してください。\n※[夜]{よる}のうちにゴミを[出]{だ}さないでください。',
						promptRuby: 'ペットボトルのゴミは いつ、どうやって [出]{だ}しますか。',
						options: [
							{
								id: 'A',
								textRuby: '[火曜日]{かようび}の [夜]{よる}に そのまま [出]{だ}す'
							},
							{
								id: 'B',
								textRuby: '[水曜日]{すいようび}の [朝]{あさ}[八時]{はちじ}までに、[中]{なか}を [洗]{あら}って [出]{だ}す'
							},
							{
								id: 'C',
								textRuby: '[木曜日]{もくようび}の [朝]{あさ}[八時]{はちじ}までに [燃]{も}えるゴミと [一緒]{いっしょ}に [出]{だ}す'
							},
							{
								id: 'D',
								textRuby: 'いつでも [好]{す}きなときに [出]{だ}していい'
							}
						],
						correctOptionId: 'B',
						explanationVi:
							'Theo bảng phân loại rác tại khu nhà: Chai nhựa PET và chai thủy tinh vứt trước 8 giờ sáng thứ Tư sau khi tráng sạch bên trong bằng nước (B). Tuyệt đối không vứt từ tối hôm trước.',
						points: 80,
						relatedEntryIds: ['vocab:ペットボトル']
					}
				]
			},
			{
				id: 'jft-sec-listening',
				titleVi: 'Phần 3: Nghe hiểu Giao tiếp Thực tế',
				skillCategory: 'listening',
				durationMinutes: 15,
				maxScore: 80,
				minPassScore: 0,
				questions: [
					{
						id: 'jft-q4',
						number: 4,
						skillType: 'choukai',
						transcriptRuby:
							'レストランのキッチンで[店長]{てんちょう}とアルバイトのホアさんが[話]{はな}しています。ホアさんは[明日]{あした}[何時]{なんじ}に[店]{みせ}に[来]{き}ますか。\n[店長]{てんちょう}：ホアさん、いつもは[十時]{じゅうじ}からですが、[明日]{あした}は[予約]{よやく}のお[客]{きゃく}さんが[多]{おお}いので、[三十分]{さんじゅっぷん}[早]{はや}く[来]{き}てもらえますか。\nホア：はい、わかりました！では[九時]{くじ}[半]{はん}に[来]{き}ますね。',
						promptRuby: 'ホアさんは [明日]{あした}、[何時]{なんじ}に [店]{みせ}へ [来]{き}ますか。',
						options: [
							{ id: 'A', textRuby: '[九時]{くじ}' },
							{ id: 'B', textRuby: '[九時]{くじ}[半]{はん}' },
							{ id: 'C', textRuby: '[十時]{じゅうじ}' },
							{ id: 'D', textRuby: '[十時]{じゅうじ}[半]{はん}' }
						],
						correctOptionId: 'B',
						explanationVi:
							'Mọi khi làm từ 10 giờ, ngày mai đông khách đặt bàn nên quản lý nhờ đến sớm hơn 30 phút (三十分早く -> 9 giờ 30 phút). Hoa xác nhận 「九時半に来ますね」 (B).',
						points: 80,
						relatedEntryIds: ['vocab:よやく']
					}
				]
			}
		]
	}
];

function extractExamsFromJson(payload: unknown): JlptExam[] | null {
	if (Array.isArray(payload)) return payload as JlptExam[];
	if (payload && typeof payload === 'object') {
		const rec = payload as Record<string, unknown>;
		if (Array.isArray(rec.items)) return rec.items as JlptExam[];
		if (Array.isArray(rec.exams)) return rec.exams as JlptExam[];
	}
	return null;
}

/**
 * Tải danh sách đề thi từ Go API `GET /api/v1/dict/jlpt` và hợp nhất với kho đề N5–N1 + JFT-Basic A2 cục bộ.
 */
export async function fetchJlptExams(
	fetchFn: typeof fetch = fetch,
	signal?: AbortSignal
): Promise<JlptExam[]> {
	try {
		const res = await fetchFn('/api/v1/dict/jlpt', {
			method: 'GET',
			headers: { Accept: 'application/json' },
			signal
		});
		if (!res.ok) {
			await res.body?.cancel().catch(() => {});
			return FALLBACK_JLPT_EXAMS;
		}
		const json: unknown = await res.json();
		const remoteExams = extractExamsFromJson(json);
		if (!remoteExams || remoteExams.length === 0) return FALLBACK_JLPT_EXAMS;

		const seenIds = new Set<string>();
		const merged: JlptExam[] = [];
		for (const item of remoteExams) {
			if (item && item.id && !seenIds.has(item.id)) {
				seenIds.add(item.id);
				merged.push(item);
			}
		}
		for (const localExam of FALLBACK_JLPT_EXAMS) {
			if (!seenIds.has(localExam.id)) {
				seenIds.add(localExam.id);
				merged.push(localExam);
			}
		}
		return merged;
	} catch {
		return FALLBACK_JLPT_EXAMS;
	}
}

/**
 * Tải chi tiết cấu trúc đề thi từ Go API `GET /api/v1/dict/jlpt/{id}` kèm fallback cục bộ tức thì (0ms, không bắn 404 thừa cho đề local).
 */
export async function fetchJlptExamById(
	examId: string,
	fetchFn: typeof fetch = fetch,
	signal?: AbortSignal
): Promise<JlptExam | null> {
	const localMatch = FALLBACK_JLPT_EXAMS.find((e) => e.id === examId);
	if (localMatch) {
		return localMatch;
	}

	try {
		const res = await fetchFn(`/api/v1/dict/jlpt/${encodeURIComponent(examId)}`, {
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
			if (typeof rec.id === 'string' && Array.isArray(rec.sections)) {
				return json as JlptExam;
			}
			if (rec.exam && typeof rec.exam === 'object') {
				return rec.exam as JlptExam;
			}
			if (rec.item && typeof rec.item === 'object') {
				return rec.item as JlptExam;
			}
		}
	} catch {
		// Offline / SSR fallback
	}
	return null;
}
