import { untrack } from 'svelte';
import { buildApiUrl, getApiOrigin, isStaticOnlyHost } from '$api/client';
import { authStore } from '$runes/auth-sync.svelte';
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
	},
	{
		id: "jlpt-n5-full-02",
		examType: "JLPT",
		level: "N5",
		titleVi: "Đề Thi Thử JLPT N5 Đầy Đủ — Đề Số 02 (14 Câu · 4 Kỹ Năng CBT)",
		durationMinutes: 50,
		totalMaxScore: 180,
		passTotalScore: 80,
		sections: [
			{
				id: "n5f-sec-lang",
				titleVi: "Phần 1: Kiến thức Ngôn ngữ (Chữ Hán · Từ vựng · Ngữ pháp)",
				skillCategory: "language_knowledge",
				durationMinutes: 20,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: "n5f-q1",
						number: 1,
						skillType: "moji_goi",
						promptRuby: "「**天気**が いいですから、[公園]{こうえん}へ [行]{い}きましょう。」— Từ in đậm đọc đúng là gì?",
						options: [
							{
								id: "A",
								textRuby: "でんき"
							},
							{
								id: "B",
								textRuby: "てんき"
							},
							{
								id: "C",
								textRuby: "てんぎ"
							},
							{
								id: "D",
								textRuby: "げんき"
							}
						],
						correctOptionId: "B",
						explanationVi: "「天気」(THIÊN KHÍ — thời tiết) đọc là **てんき**. Bẫy kinh điển N5: でんき là 「電気」(điện) và げんき là 「元気」(khỏe mạnh).",
						points: 8,
						relatedEntryIds: ["vocab:てんき"]
					},
					{
						id: "n5f-q2",
						number: 2,
						skillType: "moji_goi",
						promptRuby: "「[駅]{えき}の **ちかく**に [便利]{べんり}な コンビニが あります。」— Từ in đậm viết bằng chữ Hán nào?",
						options: [
							{
								id: "A",
								textRuby: "遠く"
							},
							{
								id: "B",
								textRuby: "低く"
							},
							{
								id: "C",
								textRuby: "近く"
							},
							{
								id: "D",
								textRuby: "広く"
							}
						],
						correctOptionId: "C",
						explanationVi: "「近く」(ちかく — CẬN) nghĩa là vùng lân cận, gần. Bẫy chữ gần nghĩa/trái nghĩa: 遠く (とおく - xa), 低く (ひくく - thấp), 広く (ひろく - rộng).",
						points: 8,
						relatedEntryIds: ["vocab:ちかく"]
					},
					{
						id: "n5f-q3",
						number: 3,
						skillType: "moji_goi",
						promptRuby: "[冬]{ふゆ}に なると [寒]{さむ}いですから、[暖]{あたた}かい コートを （　　）。",
						options: [
							{
								id: "A",
								textRuby: "[履]{は}きます"
							},
							{
								id: "B",
								textRuby: "[着]{き}ます"
							},
							{
								id: "C",
								textRuby: "かぶります"
							},
							{
								id: "D",
								textRuby: "かけます"
							}
						],
						correctOptionId: "B",
						explanationVi: "Mặc trang phục phần thân trên (áo khoác コート, áo sơ mi) dùng động từ 「着ます (きます)」. Bẫy: 履きます cho quần/giày, かぶります cho mũ, かけます cho kính mắt.",
						points: 8,
						relatedEntryIds: ["vocab:きる"]
					},
					{
						id: "n5f-q4",
						number: 4,
						skillType: "moji_goi",
						promptRuby: "テーブルの [上]{うえ}に りんごが （　　） あります。",
						options: [
							{
								id: "A",
								textRuby: "[三本]{さんぼん}"
							},
							{
								id: "B",
								textRuby: "[三枚]{さんまい}"
							},
							{
								id: "C",
								textRuby: "[三冊]{さんさつ}"
							},
							{
								id: "D",
								textRuby: "[三]{みっ}つ"
							}
						],
						correctOptionId: "D",
						explanationVi: "Đếm hoa quả tròn vừa như táo (りんご) ở N5 dùng bộ đếm thuần Nhật **つ** (ひとつ、ふたつ、**みっつ**). 本 đếm vật dài, 枚 đếm vật mỏng dẹt, 冊 đếm sách vở.",
						points: 8,
						relatedEntryIds: ["vocab:みっつ"]
					},
					{
						id: "n5f-q5",
						number: 5,
						skillType: "bunpou",
						promptRuby: "[毎日]{まいにち} バス（　　） [大学]{だいがく}へ [通]{かよ}っています。",
						options: [
							{
								id: "A",
								textRuby: "で"
							},
							{
								id: "B",
								textRuby: "を"
							},
							{
								id: "C",
								textRuby: "に"
							},
							{
								id: "D",
								textRuby: "が"
							}
						],
						correctOptionId: "A",
						explanationVi: "Trợ từ **で** đứng sau phương tiện di chuyển (バスで = bằng xe buýt). Bẫy: nhiều người Việt nhầm dùng に vì nghĩ đến động từ 乗る (バスに乗る), nhưng với động từ di chuyển 通う/行く bắt buộc dùng で.",
						points: 7,
						relatedEntryIds: ["grammar:で"]
					},
					{
						id: "n5f-q6",
						number: 6,
						skillType: "bunpou",
						promptRuby: "[昨日]{きのう} [見]{み}た [映画]{えいが}は あまり （　　）。",
						options: [
							{
								id: "A",
								textRuby: "[面白]{おもしろ}かったです"
							},
							{
								id: "B",
								textRuby: "[面白]{おもしろ}くないでした"
							},
							{
								id: "C",
								textRuby: "[面白]{おもしろ}くなかったです"
							},
							{
								id: "D",
								textRuby: "[面白]{おもしろ}いじゃありません"
							}
						],
						correctOptionId: "C",
						explanationVi: "Phó từ 「あまり」 luôn đi với dạng **phủ định**, và có mốc quá khứ 「昨日」 -> tính từ đuôi -i 「面白い」 chia quá khứ phủ định chuẩn là **面白くなかったです**. Bẫy B (くないでした) và D (いじゃありません) là lỗi chia sai rất hay gặp.",
						points: 7,
						relatedEntryIds: ["grammar:あまり"]
					},
					{
						id: "n5f-q7",
						number: 7,
						skillType: "bunpou",
						promptRuby: "[美術館]{びじゅつかん}の [中]{なか}で [写真]{しゃしん}を [撮]{と}って（　　）。",
						options: [
							{
								id: "A",
								textRuby: "ください"
							},
							{
								id: "B",
								textRuby: "はいけません"
							},
							{
								id: "C",
								textRuby: "あります"
							},
							{
								id: "D",
								textRuby: "しまいます"
							}
						],
						correctOptionId: "B",
						explanationVi: "Ngữ cảnh bảo tàng mỹ thuật (美術館) nhắc quy định cấm chụp ảnh: dùng mẫu cấm đoán **V-てはいけません** (không được phép chụp ảnh bên trong bảo tàng).",
						points: 7,
						relatedEntryIds: ["grammar:てはいけません"]
					},
					{
						id: "n5f-q8",
						number: 8,
						skillType: "bunpou",
						promptRuby: "[夏休]{なつやす}みに [北海道]{ほっかいどう}へ [行]{い}く（　　）です。",
						options: [
							{
								id: "A",
								textRuby: "こと"
							},
							{
								id: "B",
								textRuby: "もの"
							},
							{
								id: "C",
								textRuby: "つもり"
							},
							{
								id: "D",
								textRuby: "ところ"
							}
						],
						correctOptionId: "C",
						explanationVi: "Diễn tả dự định cá nhân cho kỳ nghỉ hè sắp tới: dùng **V-る + つもりです** (Tôi dự định sẽ đi Hokkaido vào kỳ nghỉ hè).",
						points: 7,
						relatedEntryIds: ["grammar:つもり"]
					}
				]
			},
			{
				id: "n5f-sec-read",
				titleVi: "Phần 2: Đọc hiểu (Dokkai Split-Pane)",
				skillCategory: "reading",
				durationMinutes: 15,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: "n5f-q9",
						number: 9,
						skillType: "dokkai",
						passageRuby: "【[日本語]{にほんご}[教室]{きょうしつ}の お[知]{し}らせ】\n[来週]{らいしゅう}の [水曜日]{すいようび}は [祝日]{しゅくじつ}ですから、クラスは [休]{やす}みです。[次]{つぎ}の [授業]{じゅぎょう}は [金曜日]{きんようび}の [午後]{ごご}[六時]{ろくじ}から [始]{はじ}まります。[新]{あたら}しい [教科書]{きょうかしょ}を [使]{つか}いますから、[必]{かなら}ず [持]{も}って[来]{き}てください。[教室]{きょうしつ}は いつもの [二階]{にかい}の 203[号室]{ごうしつ}です。",
						promptRuby: "[次]{つぎ}の [日本語]{にほんご}の [授業]{じゅぎょう}は いつ ありますか。",
						options: [
							{
								id: "A",
								textRuby: "[来週]{らいしゅう}の [水曜日]{すいようび}の [午後]{ごご}[六時]{ろくじ}"
							},
							{
								id: "B",
								textRuby: "[来週]{らいしゅう}の [金曜日]{きんようび}の [午前]{ごぜん}[六時]{ろくじ}"
							},
							{
								id: "C",
								textRuby: "[来週]{らいしゅう}の [金曜日]{きんようび}の [午後]{ごご}[六時]{ろくじ}"
							},
							{
								id: "D",
								textRuby: "[今週]{こんしゅう}の [水曜日]{すいようび}の [午後]{ごご}[六時]{ろくじ}"
							}
						],
						correctOptionId: "C",
						explanationVi: "Thông báo nêu rõ thứ Tư tuần tới là ngày lễ nên nghỉ, buổi học tiếp theo bắt đầu từ **6 giờ chiều thứ Sáu** (金曜日の午後六時から). Bẫy B đổi 午後 (chiều) thành 午前 (sáng).",
						points: 20,
						relatedEntryIds: ["vocab:じゅぎょう"]
					},
					{
						id: "n5f-q10",
						number: 10,
						skillType: "dokkai",
						passageRuby: "[私]{わたし}の [趣味]{しゅみ}は [料理]{りょうり}です。[毎週]{まいしゅう}[日曜日]{にちようび}に [近所]{きんじょ}の スーパーへ [行]{い}って、[新鮮]{しんせん}な [野菜]{やさい}や [肉]{にく}を [買]{か}います。[先週]{せんしゅう}は [友達]{ともだち}の ランさんと [一緒]{いっしょ}に ベトナムの フォーを [作]{つく}りました。[少]{すこ}し [時間]{じかん}が かかりましたが、とても おいしく できました。[来月]{らいげつ}は [日本]{にほん}の カレーライスに [挑戦]{ちょうせん}したいです。",
						promptRuby: "[先週]{せんしゅう}、[筆者]{ひっしゃ}は [何]{なに}を しましたか。",
						options: [
							{
								id: "A",
								textRuby: "[一人]{ひとり}で [日本]{にほん}の カレーライスを [作]{つく}った"
							},
							{
								id: "B",
								textRuby: "[友達]{ともだち}と スーパーで [働]{はたら}いた"
							},
							{
								id: "C",
								textRuby: "レストランで フォーを [食]{た}べた"
							},
							{
								id: "D",
								textRuby: "[友達]{ともだち}と ベトナムの フォーを [作]{つく}った"
							}
						],
						correctOptionId: "D",
						explanationVi: "Câu 3 ghi rõ: 「先週は友達のランさんと一緒にベトナムのフォーを作りました」 (Tuần trước đã cùng bạn Lan nấu món phở Việt Nam). Bẫy A là dự định tháng sau (来月).",
						points: 20,
						relatedEntryIds: ["vocab:りょうり"]
					},
					{
						id: "n5f-q11",
						number: 11,
						skillType: "dokkai",
						passageRuby: "[田中]{たなか}さんへ\n[明日]{あした}の ハイキングですが、[天気予報]{てんきよほう}によると [午前中]{ごぜんちゅう}は [雨]{あめ}が [降]{ふ}るそうです。[山]{やま}の [道]{みち}が [滑]{すべ}りやすくて [危]{あぶ}ないですから、[明日]{あした}は やめて、[来週]{らいしゅう}の [土曜日]{どようび}に [行]{い}きませんか。[都合]{つごう}が いいかどうか、[今夜]{こんや}[九時]{くじ}までに [返事]{へんじ}を ください。\nミンより",
						promptRuby: "ミンさんは どうして [明日]{あした}の ハイキングを やめたいと [言]{い}っていますか。",
						options: [
							{
								id: "A",
								textRuby: "[仕事]{しごと}が [忙]{いそが}しく なったから"
							},
							{
								id: "B",
								textRuby: "[午前中]{ごぜんちゅう}に [雨]{あめ}が [降]{ふ}って [山道]{やまみち}が [危]{あぶ}ないから"
							},
							{
								id: "C",
								textRuby: "[田中]{たなか}さんが [風邪]{かぜ}を ひいたから"
							},
							{
								id: "D",
								textRuby: "[山]{やま}の [公園]{こうえん}が [休]{やす}みだから"
							}
						],
						correctOptionId: "B",
						explanationVi: "Minh giải thích rõ lý do sau 「〜から」: dự báo thời tiết sáng mai có mưa, đường núi trơn trượt nguy hiểm (午前中は雨が降るそうです。山の道が滑りやすくて危ないですから) nên đề nghị dời sang thứ Bảy tuần sau.",
						points: 20,
						relatedEntryIds: ["vocab:てんきよほう"]
					}
				]
			},
			{
				id: "n5f-sec-listen",
				titleVi: "Phần 3: Nghe hiểu (Choukai Web Speech TTS)",
				skillCategory: "listening",
				durationMinutes: 15,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: "n5f-q12",
						number: 12,
						skillType: "choukai",
						transcriptRuby: "[駅]{えき}の [前]{まえ}で [男]{おとこ}の[人]{ひと}と [女]{おんな}の[人]{ひと}が [話]{はな}しています。[二人]{ふたり}は どうやって [美術館]{びじゅつかん}へ [行]{い}きますか。\n[女]{おんな}：[美術館]{びじゅつかん}まで [歩]{ある}いて [行]{い}きましょうか。\n[男]{おとこ}：[歩]{ある}くと [三十分]{さんじゅっぷん}ぐらい かかりますよ。[今日]{きょう}は [暑]{あつ}いですから、バスに [乗]{の}りましょう。\n[女]{おんな}：そうですね。あ、バス[停]{てい}は あそこですね。タクシーより [安]{やす}いし、いいですね。",
						promptRuby: "[二人]{ふたり}は どうやって [美術館]{びじゅつかん}へ [行]{い}きますか。",
						options: [
							{
								id: "A",
								textRuby: "バスで [行]{い}く"
							},
							{
								id: "B",
								textRuby: "[歩]{ある}いて [行]{い}く"
							},
							{
								id: "C",
								textRuby: "タクシーで [行]{い}く"
							},
							{
								id: "D",
								textRuby: "[電車]{でんしゃ}で [行]{い}く"
							}
						],
						correctOptionId: "A",
						explanationVi: "Người nữ ban đầu gợi ý đi bộ (bẫy B), nhưng người nam nói đi bộ mất 30 phút và trời nóng nên đề xuất đi **xe buýt** (バスに乗りましょう), người nữ đồng tình khen rẻ hơn taxi (bẫy C).",
						points: 20,
						relatedEntryIds: ["vocab:バス"]
					},
					{
						id: "n5f-q13",
						number: 13,
						skillType: "choukai",
						transcriptRuby: "[家]{いえ}で [母]{はは}と [息子]{むすこ}が [話]{はな}しています。[息子]{むすこ}は これから [何]{なに}を しますか。\n[母]{はは}：ケン、[晩]{ばん}ごはんの [前]{まえ}に [宿題]{しゅくだい}は [終]{お}わったの？\n[息子]{むすこ}：うん、[学校]{がっこう}の [図書館]{としょかん}で もう [全部]{ぜんぶ} やったよ。\n[母]{はは}：えらいね！じゃあ、[食事]{しょくじ}の [準備]{じゅんび}が もうすぐ できるから、[手]{て}を [洗]{あら}って お[箸]{はし}を [並]{なら}べてくれる？\n[息子]{むすこ}：はーい、わかった！",
						promptRuby: "[息子]{むすこ}は これから [何]{なに}を しますか。",
						options: [
							{
								id: "A",
								textRuby: "[学校]{がっこう}の [宿題]{しゅくだい}を する"
							},
							{
								id: "B",
								textRuby: "[図書館]{としょかん}へ [行]{い}く"
							},
							{
								id: "C",
								textRuby: "[手]{て}を [洗]{あら}って お[箸]{はし}を [並]{なら}べる"
							},
							{
								id: "D",
								textRuby: "[晩]{ばん}ごはんを [作]{つく}る"
							}
						],
						correctOptionId: "C",
						explanationVi: "Bài tập về nhà con trai đã làm xong ở thư viện rồi (loại A, B). Mẹ nhờ việc sắp làm ngay bây giờ là **rửa tay và xếp đũa** (手を洗ってお箸を並べてくれる？).",
						points: 20,
						relatedEntryIds: ["vocab:はし"]
					},
					{
						id: "n5f-q14",
						number: 14,
						skillType: "choukai",
						transcriptRuby: "[店]{みせ}で [店員]{てんいん}と [客]{きゃく}が [話]{はな}しています。[客]{きゃく}は いくら [払]{はら}いますか。\n[客]{きゃく}：すみません、この [白]{しろ}い [傘]{かさ}は いくらですか。\n[店員]{てんいん}：こちらは [千円]{せんえん}です。[青]{あお}い [傘]{かさ}は [八百円]{はっぴゃくえん}に なります。\n[客]{きゃく}：うーん、[白]{しろ}い ほうが きれいですね。じゃあ、[白]{しろ}い [傘]{かさ}を [一本]{いっぽん} ください。\n[店員]{てんいん}：はい、[千円]{せんえん}に なります。",
						promptRuby: "[客]{きゃく}は [傘]{かさ}の お[金]{かね}を いくら [払]{はら}いますか。",
						options: [
							{
								id: "A",
								textRuby: "[八百円]{はっぴゃくえん}"
							},
							{
								id: "B",
								textRuby: "[二千円]{にせんえん}"
							},
							{
								id: "C",
								textRuby: "[千八百円]{せんはっぴゃくえん}"
							},
							{
								id: "D",
								textRuby: "[千円]{せんえん}"
							}
						],
						correctOptionId: "D",
						explanationVi: "Ô màu trắng giá 1.000 yên (千円), ô màu xanh giá 800 yên (bẫy A). Khách chọn mua 1 chiếc màu trắng nên tổng tiền thanh toán là **1.000 yên** (D).",
						points: 20,
						relatedEntryIds: ["vocab:かさ"]
					}
				]
			}
		]
	},
	{
		id: "jlpt-n4-full-02",
		examType: "JLPT",
		level: "N4",
		titleVi: "Đề Thi Thử JLPT N4 Đầy Đủ — Đề Số 02 (14 Câu · 4 Kỹ Năng CBT)",
		durationMinutes: 60,
		totalMaxScore: 180,
		passTotalScore: 90,
		sections: [
			{
				id: "n4f-sec-lang",
				titleVi: "Phần 1: Kiến thức Ngôn ngữ (Chữ Hán · Từ vựng · Ngữ pháp)",
				skillCategory: "language_knowledge",
				durationMinutes: 20,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: "n4f-q1",
						number: 1,
						skillType: "moji_goi",
						promptRuby: "「[友達]{ともだち}と [映画]{えいが}を [見]{み}る **約束**を しました。」— Từ in đậm đọc đúng là gì?",
						options: [
							{
								id: "A",
								textRuby: "やくそく"
							},
							{
								id: "B",
								textRuby: "やくぞく"
							},
							{
								id: "C",
								textRuby: "やそく"
							},
							{
								id: "D",
								textRuby: "らくそく"
							}
						],
						correctOptionId: "A",
						explanationVi: "「約束」(ƯỚC THÚC — lời hứa, cuộc hẹn) đọc chuẩn là **やくそく** (không có trường âm, âm 束 là そく không có tenten).",
						points: 8,
						relatedEntryIds: ["vocab:やくそく"]
					},
					{
						id: "n4f-q2",
						number: 2,
						skillType: "moji_goi",
						promptRuby: "「この [問題]{もんだい}の [答]{こた}えを もう[一度]{いちど} **たしかめ**ましょう。」— Từ in đậm viết bằng chữ Hán nào?",
						options: [
							{
								id: "A",
								textRuby: "調べ"
							},
							{
								id: "B",
								textRuby: "決め"
							},
							{
								id: "C",
								textRuby: "集め"
							},
							{
								id: "D",
								textRuby: "確かめ"
							}
						],
						correctOptionId: "D",
						explanationVi: "「確かめる」(たしかめる — XÁC) nghĩa là kiểm chứng, xác minh lại cho chắc chắn. 調べる là しらべる (tra cứu), 集める là あつめる (thu thập), 決める là きめる (quyết định).",
						points: 8,
						relatedEntryIds: ["vocab:たしかめる"]
					},
					{
						id: "n4f-q3",
						number: 3,
						skillType: "moji_goi",
						promptRuby: "[部屋]{へや}が [暗]{くら}く なりましたから、[電気]{でんき}を （　　）ください。",
						options: [
							{
								id: "A",
								textRuby: "ついて"
							},
							{
								id: "B",
								textRuby: "つけて"
							},
							{
								id: "C",
								textRuby: "[消]{け}えて"
							},
							{
								id: "D",
								textRuby: "[消]{け}して"
							}
						],
						correctOptionId: "B",
						explanationVi: "Trợ từ 「を」 đòi hỏi Tha động từ: bật đèn lên là **電気をつける -> つけて**. Bẫy A 「つく」 là tự động từ (đèn tự sáng, đi với が); D 「消す」 là tắt đèn (ngược nghĩa câu).",
						points: 8,
						relatedEntryIds: ["vocab:つける"]
					},
					{
						id: "n4f-q4",
						number: 4,
						skillType: "moji_goi",
						promptRuby: "[引っ越]{ひっこ}しの [日]{ひ}に、[友達]{ともだち}が [重]{おも}い [荷物]{にもつ}を [運]{はこ}ぶのを （　　）くれました。",
						options: [
							{
								id: "A",
								textRuby: "[直]{なお}して"
							},
							{
								id: "B",
								textRuby: "[届]{とど}けて"
							},
							{
								id: "C",
								textRuby: "[手伝]{てつだ}って"
							},
							{
								id: "D",
								textRuby: "[誘]{さそ}って"
							}
						],
						correctOptionId: "C",
						explanationVi: "「手伝う (てつだう)」 là phụ giúp việc gì đó (giúp khuân hành lý nặng trong ngày chuyển nhà). 届ける (giao gửi), 直す (sửa chữa), 誘う (rủ rê).",
						points: 8,
						relatedEntryIds: ["vocab:てつだう"]
					},
					{
						id: "n4f-q5",
						number: 5,
						skillType: "bunpou",
						promptRuby: "[日本]{にほん}の [生活]{せいかつ}に [早]{はや}く [慣]{な}れる（　　）、[毎日]{まいにち} [近所]{きんじょ}の [人]{ひと}と [話]{はな}しています。",
						options: [
							{
								id: "A",
								textRuby: "ために"
							},
							{
								id: "B",
								textRuby: "ように"
							},
							{
								id: "C",
								textRuby: "そうに"
							},
							{
								id: "D",
								textRuby: "ことに"
							}
						],
						correctOptionId: "B",
						explanationVi: "「慣れる」(quen dần với điều gì) là động từ phi ý chí (không điều khiển trực tiếp bằng ý chí) -> chỉ mục đích phải dùng **V(phi ý chí) + ように**, KHÔNG dùng ために (bẫy A rất hay gặp ở N4).",
						points: 7,
						relatedEntryIds: ["grammar:ように"]
					},
					{
						id: "n4f-q6",
						number: 6,
						skillType: "bunpou",
						promptRuby: "[弟]{おとうと}に [大切]{たいせつ}な カメラを （　　）、とても [困]{こま}りました。",
						options: [
							{
								id: "A",
								textRuby: "[壊]{こわ}して"
							},
							{
								id: "B",
								textRuby: "[壊]{こわ}させて"
							},
							{
								id: "C",
								textRuby: "[壊]{こわ}されて"
							},
							{
								id: "D",
								textRuby: "[壊]{こわ}れて"
							}
						],
						correctOptionId: "C",
						explanationVi: "Thể Bị động gây phiền toái (迷惑の受身): bị em trai làm hỏng chiếc máy ảnh quý -> **弟にカメラを壊されて** (C). Bẫy B là thể sai khiến (bắt em làm hỏng), D là tự động từ.",
						points: 7,
						relatedEntryIds: ["grammar:られる"]
					},
					{
						id: "n4f-q7",
						number: 7,
						skillType: "bunpou",
						promptRuby: "[空]{そら}に [暗]{くら}い [雲]{くも}が たくさん [出]{で}てきましたね。[今]{いま}にも [雨]{あめ}が （　　）です。",
						options: [
							{
								id: "A",
								textRuby: "[降]{ふ}るそう"
							},
							{
								id: "B",
								textRuby: "[降]{ふ}るらしい"
							},
							{
								id: "C",
								textRuby: "[降]{ふ}ったそう"
							},
							{
								id: "D",
								textRuby: "[降]{ふ}りそう"
							}
						],
						correctOptionId: "D",
						explanationVi: "Phó từ 「今にも」(sắp sửa ngay tức khắc) đi cố định với **V-ます(bỏ ます) + そうだ** diễn tả dấu hiệu trông sắp xảy ra trước mắt: **降りそうです** (trông sắp mưa đến nơi rồi). Bẫy A/C (thể thường + そうだ) mang nghĩa 'nghe nói'.",
						points: 7,
						relatedEntryIds: ["grammar:そうだ"]
					},
					{
						id: "n4f-q8",
						number: 8,
						skillType: "bunpou",
						promptRuby: "[お客]{おきゃく}さんが [来]{く}る [前]{まえ}に、[部屋]{へや}を [掃除]{そうじ}して（　　）ましょう。",
						options: [
							{
								id: "A",
								textRuby: "おき"
							},
							{
								id: "B",
								textRuby: "しまい"
							},
							{
								id: "C",
								textRuby: "あり"
							},
							{
								id: "D",
								textRuby: "き"
							}
						],
						correctOptionId: "A",
						explanationVi: "Mẫu **V-ておく** diễn tả hành động chuẩn bị sẵn sàng trước khi sự việc diễn ra (dọn sẵn phòng trước khi khách tới -> 掃除しておきましょう). Bẫy C (てある) chỉ trạng thái kết quả đã tồn tại, không dùng kèm ましょう.",
						points: 7,
						relatedEntryIds: ["grammar:ておく"]
					}
				]
			},
			{
				id: "n4f-sec-read",
				titleVi: "Phần 2: Đọc hiểu (Dokkai Split-Pane)",
				skillCategory: "reading",
				durationMinutes: 20,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: "n4f-q9",
						number: 9,
						skillType: "dokkai",
						passageRuby: "【[国際交流]{こくさいこうりゅう}センター [料理]{りょうり}[教室]{きょうしつ}のご案内】\n[来月]{らいげつ}15[日]{にち}（[日]{にち}）に、みんなで [日本]{にほん}の [家庭料理]{かていりょうり}を [作]{つく}る イベントを [開]{ひら}きます。\n・[時間]{じかん}：[午前]{ごぜん}10[時]{じ}〜[午後]{ごご}1[時]{じ}\n・[参加費]{さんかひ}：500[円]{えん}（[当日]{とうじつ}、[受付]{うけつけ}で お[払]{はら}いください）\n・[持ち物]{もちもの}：エプロンと タオル（[材料]{ざいりょう}は センターで [用意]{ようい}します）\n※[申]{もう}し[込]{こ}みは 10[日]{にち}までに ホームページか [電話]{でんわ}で お[願]{ねが}いします。",
						promptRuby: "この [料理]{りょうり}[教室]{きょうしつ}に [参加]{さんか}する [人]{ひと}について、[正]{ただ}しい ものは どれですか。",
						options: [
							{
								id: "A",
								textRuby: "[野菜]{やさい}などの [材料]{ざいりょう}を [自分]{じぶん}で [持]{も}って[行]{い}かなければならない"
							},
							{
								id: "B",
								textRuby: "[参加費]{さんかひ}の 500[円]{えん}は 10[日]{にち}までに [銀行]{ぎんこう}で [払]{はら}う"
							},
							{
								id: "C",
								textRuby: "エプロンと タオルを [持]{も}って[行]{い}き、[当日]{とうじつ} [受付]{うけつけ}で 500[円]{えん}を [払]{はら}う"
							},
							{
								id: "D",
								textRuby: "15[日]{にち}に [直接]{ちょくせつ} [行]{い}けば、[申]{もう}し[込]{こ}みは いらない"
							}
						],
						correctOptionId: "C",
						explanationVi: "Thông báo nêu rõ: nguyên liệu trung tâm chuẩn bị sẵn (loại A), lệ phí 500 yên đóng trực tiếp tại quầy lễ tân vào ngày diễn ra sự kiện (当日、受付でお払いください -> loại B), cần đăng ký trước ngày 10 (loại D) và mang tạp dề + khăn (C đúng).",
						points: 20,
						relatedEntryIds: ["vocab:さんかひ"]
					},
					{
						id: "n4f-q10",
						number: 10,
						skillType: "dokkai",
						passageRuby: "[私]{わたし}は [三か月]{さんかげつ}[前]{まえ}から [毎朝]{まいあさ} 20[分]{ぷん} ジョギングを [続]{つづ}けています。[最初]{さいしょ}の [一週間]{いっしゅうかん}は [足]{あし}が [痛]{いた}くて やめようと [思]{おも}いました。しかし、[同]{おな}じ [公園]{こうえん}を [走]{はし}る [近所]{きんじょ}の [人]{ひと}たちと 「おはようございます」と [挨拶]{あいさつ}する ように なってから、[毎朝]{まいあさ} [走]{はし}るのが [楽]{たの}しみに なりました。[最近]{さいきん}は [夜]{よる}も よく [眠]{ねむ}れるように なり、[仕事]{しごと}の [集中力]{しゅうちゅうりょく}も [上]{あ}がったと [感]{かん}じています。",
						promptRuby: "[筆者]{ひっしゃ}が ジョギングを [続]{つづ}けられるように なった きっかけは [何]{なん}ですか。",
						options: [
							{
								id: "A",
								textRuby: "[高]{たか}い ジョギングシューズを [買]{か}ったこと"
							},
							{
								id: "B",
								textRuby: "[公園]{こうえん}で [走]{はし}る [近所]{きんじょ}の [人]{ひと}と [挨拶]{あいさつ}する ように なったこと"
							},
							{
								id: "C",
								textRuby: "[医者]{いしゃ}に [毎日]{まいにち} [走]{はし}るように [言]{い}われたこと"
							},
							{
								id: "D",
								textRuby: "[仕事]{しごと}が [少]{すこ}し [暇]{ひま}に なったこと"
							}
						],
						correctOptionId: "B",
						explanationVi: "Bước ngoặt nằm sau 「しかし」: từ sau khi bắt đầu chào hỏi với những người hàng xóm cùng chạy trong công viên (近所の人たちと挨拶するようになってから), tác giả bắt đầu háo hức chạy mỗi sáng.",
						points: 20,
						relatedEntryIds: ["grammar:ようになる"]
					},
					{
						id: "n4f-q11",
						number: 11,
						skillType: "dokkai",
						passageRuby: "【[社員]{しゃいん}の [皆]{みな}さまへ — [会議室]{かいぎしつ}の [利用]{りよう}について】\n[最近]{さいきん}、[会議]{かいぎ}が [終]{お}わった あとに エアコンや [照明]{しょうめい}が ついたままに なっている ことが [増]{ふ}えています。[電気]{でんき}を [大切]{たいせつ}に [使]{つか}う ために、[最後]{さいご}に [部屋]{へや}を [出]{で}る [人]{ひと}は、[必]{かなら}ず スイッチを [消]{け}して ホワイトボードを きれいに [拭]{ふ}いてください。なお、[次]{つぎ}の [会議]{かいぎ}が 10[分]{ぷん}[以内]{いない}に [始]{はじ}まる [場合]{ばあい}は、エアコンは そのままに して おいても かまいません。",
						promptRuby: "[次]{つぎ}の [会議]{かいぎ}が 5[分]{ふん}[後]{ご}に [始]{はじ}まるとき、[部屋]{へや}を [出]{で}る [人]{ひと}は どうすれば いいですか。",
						options: [
							{
								id: "A",
								textRuby: "エアコンも [照明]{しょうめい}も [必]{かなら}ず [消]{け}す"
							},
							{
								id: "B",
								textRuby: "[管理人]{かんりにん}を [呼]{よ}んで [鍵]{かぎ}を [閉]{し}める"
							},
							{
								id: "C",
								textRuby: "ホワイトボードを [拭]{ふ}かずに [部屋]{へや}を [出]{で}る"
							},
							{
								id: "D",
								textRuby: "エアコンは つけたままに しても いい"
							}
						],
						correctOptionId: "D",
						explanationVi: "Câu lưu ý cuối 「なお、…」 là ngoại lệ quan trọng nhất: Nếu cuộc họp kế tiếp bắt đầu trong vòng 10 phút (5 phút thuộc trường hợp này), **có thể cứ để nguyên điều hòa bật** (エアコンはそのままにしておいてもかまいません).",
						points: 20,
						relatedEntryIds: ["grammar:まま"]
					}
				]
			},
			{
				id: "n4f-sec-listen",
				titleVi: "Phần 3: Nghe hiểu (Choukai Web Speech TTS)",
				skillCategory: "listening",
				durationMinutes: 20,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: "n4f-q12",
						number: 12,
						skillType: "choukai",
						transcriptRuby: "[大学]{だいがく}で [男]{おとこ}の[学生]{がくせい}と [女]{おんな}の[学生]{がくせい}が [話]{はな}しています。[女]{おんな}の[学生]{がくせい}は どうして [今日]{きょう} [自転車]{じてんしゃ}で [来]{き}ませんでしたか。\n[男]{おとこ}：あれ、ユイさん、[今日]{きょう}は [電車]{でんしゃ}で [来]{き}たの？いつも [自転車]{じてんしゃ}なのに。\n[女]{おんな}：うん、[昨日]{きのう}の [帰り道]{かえりみち}に タイヤが パンクしちゃってね。[今日]{きょう}の [夕方]{ゆうがた}に [自転車屋]{じてんしゃや}さんへ [直]{なお}しに [行]{い}く [予定]{よてい}なんだ。\n[男]{おとこ}：そっか、それは [大変]{たいへん}だったね。[雨]{あめ}が [降]{ふ}るかと [思]{おも}ったからかと [思]{おも}ったよ。",
						promptRuby: "[女]{おんな}の[学生]{がくせい}は どうして [今日]{きょう} [電車]{でんしゃ}で [来]{き}ましたか。",
						options: [
							{
								id: "A",
								textRuby: "[今日]{きょう}は [雨]{あめ}が [降]{ふ}りそうだから"
							},
							{
								id: "B",
								textRuby: "[昨日]{きのう} [自転車]{じてんしゃ}の タイヤが パンクしたから"
							},
							{
								id: "C",
								textRuby: "[足]{あし}が [痛]{いた}くて [自転車]{じてんしゃ}に [乗]{の}れないから"
							},
							{
								id: "D",
								textRuby: "[友達]{ともだち}に [自転車]{じてんしゃ}を [貸]{か}したから"
							}
						],
						correctOptionId: "B",
						explanationVi: "Bạn nữ giải thích rõ: 「昨日の帰り道にタイヤがパンクしちゃってね」 (Hôm qua trên đường về lốp xe đạp bị thủng). Bẫy A là suy đoán sai của bạn nam ở câu cuối.",
						points: 20,
						relatedEntryIds: ["grammar:てしまう"]
					},
					{
						id: "n4f-q13",
						number: 13,
						skillType: "choukai",
						transcriptRuby: "[図書館]{としょかん}の カウンターで [職員]{しょくいん}と [利用者]{りようしゃ}が [話]{はな}しています。[本]{ほん}は いつまでに [返]{かえ}さなければなりませんか。\n[利用者]{りようしゃ}：すみません、この [本]{ほん}を [二冊]{にさつ} [借]{か}りたいんですが、[何日間]{なんにちかん} [借]{か}りられますか。\n[職員]{しょくいん}：[普通]{ふつう}の [本]{ほん}は [二週間]{にしゅうかん}です。あ、でも こちらの [新刊]{しんかん}コーナーの [本]{ほん}だけは [一週間]{いっしゅうかん}に なります。\n[利用者]{りようしゃ}：わかりました。じゃあ、[新刊]{しんかん}は やめて、[普通]{ふつう}の [本]{ほん}だけ [借]{か}ります。",
						promptRuby: "[利用者]{りようしゃ}が [借]{か}りた [本]{ほん}は いつまでに [返]{かえ}せば いいですか。",
						options: [
							{
								id: "A",
								textRuby: "[三日後]{みっかご}まで"
							},
							{
								id: "B",
								textRuby: "[一週間後]{いっしゅうかんご}まで"
							},
							{
								id: "C",
								textRuby: "[二週間後]{にしゅうかんご}まで"
							},
							{
								id: "D",
								textRuby: "[一か月後]{いっかげつご}まで"
							}
						],
						correctOptionId: "C",
						explanationVi: "Nhân viên nói sách thường mượn được 2 tuần, sách mới xuất bản (新刊) chỉ 1 tuần (bẫy B). Câu cuối người mượn quyết định không mượn cuốn sách mới mà chỉ mượn cuốn thường -> hạn trả là **2 tuần sau** (C).",
						points: 20,
						relatedEntryIds: ["vocab:としょかん"]
					},
					{
						id: "n4f-q14",
						number: 14,
						skillType: "choukai",
						transcriptRuby: "[店]{みせ}で [男]{おとこ}の[人]{ひと}と [女]{おんな}の[人]{ひと}が [誕生日]{たんじょうび}プレゼントを [選]{えら}んでいます。[二人]{ふたり}は [何]{なに}を [買]{か}う ことに しましたか。\n[男]{おとこ}：[佐藤]{さとう}さんの [誕生日]{たんじょうび}、マグカップは どうかな？\n[女]{おんな}：うーん、[佐藤]{さとう}さん、マグカップは もう たくさん [持]{も}っていると [言]{い}っていたよ。[毎日]{まいにち} コーヒーを [飲]{の}むから、おいしい コーヒー[豆]{まめ}の ほうが [喜]{よろこ}ぶと [思]{おも}うな。\n[男]{おとこ}：なるほど！じゃあ、それに しよう。きれいな [箱]{はこ}に [入]{い}れて もらおうね。",
						promptRuby: "[二人]{ふたり}は [佐藤]{さとう}さんに [何]{なに}を [買]{か}う ことに しましたか。",
						options: [
							{
								id: "A",
								textRuby: "コーヒー[豆]{まめ}"
							},
							{
								id: "B",
								textRuby: "マグカップ"
							},
							{
								id: "C",
								textRuby: "[紅茶]{こうちゃ}の セット"
							},
							{
								id: "D",
								textRuby: "ケーキ"
							}
						],
						correctOptionId: "A",
						explanationVi: "Người nam đề xuất cốc sứ (bẫy B) nhưng người nữ cho biết anh Sato đã có rất nhiều cốc rồi, nên mua **hạt cà phê ngon** (おいしいコーヒー豆) sẽ thích hợp hơn -> người nam chốt 「それにしよう」 (A).",
						points: 20,
						relatedEntryIds: ["vocab:えらぶ"]
					}
				]
			}
		]
	},
	{
		id: "jlpt-n3-full-01",
		examType: "JLPT",
		level: "N3",
		titleVi: "Đề Thi Thử JLPT N3 Đầy Đủ — Đề Số 01 (14 Câu · Đời Sống & Công Sở)",
		durationMinutes: 65,
		totalMaxScore: 180,
		passTotalScore: 95,
		sections: [
			{
				id: "n3f-sec-lang",
				titleVi: "Phần 1: Kiến thức Ngôn ngữ (Chữ Hán · Từ vựng · Ngữ pháp)",
				skillCategory: "language_knowledge",
				durationMinutes: 20,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: "n3f-q1",
						number: 1,
						skillType: "moji_goi",
						promptRuby: "「[会議]{かいぎ}の [資料]{しりょう}を [事前]{じぜん}に **確認**して おいてください。」— Từ in đậm đọc đúng là gì?",
						options: [
							{
								id: "A",
								textRuby: "かくにん"
							},
							{
								id: "B",
								textRuby: "こうにん"
							},
							{
								id: "C",
								textRuby: "がくにん"
							},
							{
								id: "D",
								textRuby: "かくりん"
							}
						],
						correctOptionId: "A",
						explanationVi: "「確認」(XÁC NHẬN — kiểm tra, xác nhận kỹ) đọc chuẩn là **かくにん**. Tránh nhầm với 公認 (こうにん - công nhận) hay 学習 (がくしゅう).",
						points: 8,
						relatedEntryIds: ["vocab:かくにん"]
					},
					{
						id: "n3f-q2",
						number: 2,
						skillType: "moji_goi",
						promptRuby: "「[仕事]{しごと}と [勉強]{べんきょう}の バランスを とるのは **けっして** [簡単]{かんたん}ではない。」— Từ in đậm viết bằng chữ Hán nào?",
						options: [
							{
								id: "A",
								textRuby: "定して"
							},
							{
								id: "B",
								textRuby: "必して"
							},
							{
								id: "C",
								textRuby: "決して"
							},
							{
								id: "D",
								textRuby: "結して"
							}
						],
						correctOptionId: "C",
						explanationVi: "「決して〜ない」(QUYẾT — tuyệt đối không / chẳng hề dễ dàng chút nào) luôn đi cùng dạng phủ định và viết bằng chữ **決**.",
						points: 8,
						relatedEntryIds: ["vocab:けっして"]
					},
					{
						id: "n3f-q3",
						number: 3,
						skillType: "moji_goi",
						promptRuby: "[天気]{てんき}が [悪]{わる}く なって きたので、[屋外]{おくがい}の コンサートは （　　）に なった。",
						options: [
							{
								id: "A",
								textRuby: "[集中]{しゅうちゅう}"
							},
							{
								id: "B",
								textRuby: "[中止]{ちゅうし}"
							},
							{
								id: "C",
								textRuby: "[停止]{ていし}"
							},
							{
								id: "D",
								textRuby: "[禁止]{きんし}"
							}
						],
						correctOptionId: "B",
						explanationVi: "Hủy bỏ sự kiện, buổi biểu diễn, giải đấu do thời tiết xấu dùng **中止 (ちゅうし — TRUNG CHỈ)**. Bẫy C 「停止」 dùng cho máy móc/điện/giao thông dừng tạm thời; D 「禁止」 là nghiêm cấm.",
						points: 8,
						relatedEntryIds: ["vocab:ちゅうし"]
					},
					{
						id: "n3f-q4",
						number: 4,
						skillType: "moji_goi",
						promptRuby: "[長]{なが}い [説明]{せつめい}を [聞]{き}いて、ようやく その [仕組み]{しくみ}に （　　）した。",
						options: [
							{
								id: "A",
								textRuby: "[感謝]{かんしゃ}"
							},
							{
								id: "B",
								textRuby: "[主張]{しゅちょう}"
							},
							{
								id: "C",
								textRuby: "[遠慮]{えんりょ}"
							},
							{
								id: "D",
								textRuby: "[納得]{なっとく}"
							}
						],
						correctOptionId: "D",
						explanationVi: "「〜に納得する」(NẠP ĐẮC) nghĩa là thấu hiểu và cảm thấy hợp lý, tâm phục khẩu phục trước lời giải thích hoặc cơ chế nào đó.",
						points: 8,
						relatedEntryIds: ["vocab:なっとく"]
					},
					{
						id: "n3f-q5",
						number: 5,
						skillType: "bunpou",
						promptRuby: "[台風]{たいふう}の （　　）、[新幹線]{しんかんせん}が [二時間]{にじかん}も [遅]{おく}れて しまった。",
						options: [
							{
								id: "A",
								textRuby: "おかげで"
							},
							{
								id: "B",
								textRuby: "せいで"
							},
							{
								id: "C",
								textRuby: "かわりに"
							},
							{
								id: "D",
								textRuby: "ついでに"
							}
						],
						correctOptionId: "B",
						explanationVi: "Tàu Shinkansen bị trễ 2 tiếng là kết quả **tiêu cực** -> bắt buộc chọn **〜せいで** (tại vì bão). Bẫy A 「おかげで」 chỉ dùng cho kết quả tốt đẹp mang ơn.",
						points: 7,
						relatedEntryIds: ["grammar:せいで"]
					},
					{
						id: "n3f-q6",
						number: 6,
						skillType: "bunpou",
						promptRuby: "[最近]{さいきん}、[夜遅]{よるおそ}くまで スマホを [見]{み}て しまうので、[朝]{あさ} [寝坊]{ねぼう}し（　　）だ。",
						options: [
							{
								id: "A",
								textRuby: "がち"
							},
							{
								id: "B",
								textRuby: "っぽい"
							},
							{
								id: "C",
								textRuby: "かけ"
							},
							{
								id: "D",
								textRuby: "だらけ"
							}
						],
						correctOptionId: "A",
						explanationVi: "Mẫu **V-ます(bỏ ます) + がち** diễn tả khuynh hướng hay lặp lại một thói quen/trạng thái không tốt (hay ngủ quên vào buổi sáng). Bẫy B 「っぽい」 nối với danh từ/tính từ nghĩa 'trông giống/có vẻ', D 「だらけ」 là 'đầy rẫy'.",
						points: 7,
						relatedEntryIds: ["grammar:がち"]
					},
					{
						id: "n3f-q7",
						number: 7,
						skillType: "bunpou",
						promptRuby: "[郵便局]{ゆうびんきょく}へ [行]{い}く （　　）、スーパーで [牛乳]{ぎゅうにゅう}を [買]{か}って [来]{き}て くれませんか。",
						options: [
							{
								id: "A",
								textRuby: "かわりに"
							},
							{
								id: "B",
								textRuby: "とおりに"
							},
							{
								id: "C",
								textRuby: "あいだに"
							},
							{
								id: "D",
								textRuby: "ついでに"
							}
						],
						correctOptionId: "D",
						explanationVi: "Mẫu **V-る/V-た + ついでに** nghĩa là 'nhân tiện làm việc chính A thì ghé làm luôn việc phụ B' (nhân tiện ra bưu điện mua hộ hộp sữa ở siêu thị).",
						points: 7,
						relatedEntryIds: ["grammar:ついでに"]
					},
					{
						id: "n3f-q8",
						number: 8,
						skillType: "bunpou",
						promptRuby: "あの [選手]{せんしゅ}は [大]{おお}きな けがを したのに、[練習]{れんしゅう}を [続]{つづ}けた。[本当]{ほんとう}に [強]{つよ}い [意志]{いし}を [持]{も}っている（　　）。",
						options: [
							{
								id: "A",
								textRuby: "わけがない"
							},
							{
								id: "B",
								textRuby: "わけではない"
							},
							{
								id: "C",
								textRuby: "に[違]{ちが}いない"
							},
							{
								id: "D",
								textRuby: "はずがない"
							}
						],
						correctOptionId: "C",
						explanationVi: "Phán đoán đầy tin chắc dựa trên sự thật vận động viên vẫn kiên trì tập dù chấn thương nặng: chọn **〜に違いない** (chắc chắn là có ý chí rất mạnh mẽ). A và D mang nghĩa 'không đời nào có chuyện'.",
						points: 7,
						relatedEntryIds: ["grammar:にちがいない"]
					}
				]
			},
			{
				id: "n3f-sec-read",
				titleVi: "Phần 2: Đọc hiểu (Dokkai Split-Pane)",
				skillCategory: "reading",
				durationMinutes: 25,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: "n3f-q9",
						number: 9,
						skillType: "dokkai",
						passageRuby: "[最近]{さいきん}、[買]{か}い[物]{もの}を するときに インターネットの [口コミ]{くちこみ}を [参考]{さんこう}にする [人]{ひと}が [増]{ふ}えている。[実際]{じっさい}に [使]{つか}った [人]{ひと}の [感想]{かんそう}を [知]{し}ることが できるのは [大変]{たいへん}[便利]{べんり}だ。しかし、[評価]{ひょうか}の [星]{ほし}の [数]{かず}だけを [見]{み}て [決]{き}めるのは [注意]{ちゅうい}が [必要]{ひつよう}である。[人]{ひと}によって [重視]{じゅうし}する [点]{てん}は [異]{こと}なるため、なぜ [高]{たか}く [評価]{ひょうか}されているのか、[理由]{りゆう}まで [読]{よ}んで [自分]{じぶん}に [合]{あ}うかを [判断]{はんだん}することが [大切]{たいせつ}だ。",
						promptRuby: "インターネットの [口コミ]{くちこみ}を [見]{み}るとき、[筆者]{ひっしゃ}は [何]{なに}が [大切]{たいせつ}だと [述]{の}べているか。",
						options: [
							{
								id: "A",
								textRuby: "[評価]{ひょうか}の [理由]{りゆう}まで [読]{よ}み、[自分]{じぶん}の [基準]{きじゅん}に [合]{あ}うか [判断]{はんだん}すること"
							},
							{
								id: "B",
								textRuby: "[星]{ほし}の [数]{かず}が [一番]{いちばん} [多]{おお}い [商品]{しょうひん}だけを [選]{えら}ぶこと"
							},
							{
								id: "C",
								textRuby: "[口コミ]{くちこみ}を [一切]{いっさい} [見]{み}ないで [店]{みせ}で [買]{か}うこと"
							},
							{
								id: "D",
								textRuby: "[値段]{ねだん}が [最]{もっと}も [安]{やす}い ものから [試]{ため}すこと"
							}
						],
						correctOptionId: "A",
						explanationVi: "Câu cuối đúc kết quan điểm tác giả: Không nên chỉ nhìn số sao (loại B), mà cần đọc kỹ cả lý do đánh giá xem có phù hợp với nhu cầu bản thân không (理由まで読んで自分に合うかを判断することが大切だ).",
						points: 20,
						relatedEntryIds: ["vocab:はんだん"]
					},
					{
						id: "n3f-q10",
						number: 10,
						skillType: "dokkai",
						passageRuby: "[件名]{けんめい}：[来週]{らいしゅう}の [社内]{しゃない}ワークショップ [開催]{かいさい}[場所]{ばしょ}[変更]{へんこう}の お[知]{し}らせ\n[関係]{かんけい}[各位]{かくい}\nお[疲]{つか}れさまです。[人事部]{じんじぶ}の [高橋]{たかはし}です。\n[来週]{らいしゅう}[木曜日]{もくようび}の [午後]{ごご}[二時]{にじ}から [予定]{よてい}している「[異文化]{いぶんか}コミュニケーション」ワークショップですが、[参加]{さんか}[希望者]{きぼうしゃ}が [当初]{とうしょ}の [予想]{よそう}を [大]{おお}きく [上回]{うわまわ}った ため、[会場]{かいじょう}を 3[階]{かい}[小会議室]{しょうかいぎしつ}から 5[階]{かい}[大会議室]{だいかいぎしつ}へ [変更]{へんこう}いたします。[開始]{かいし}[時刻]{じこく}と [持ち物]{もちもの}に [変更]{へんこう}は ございません。[当日]{とうじつ}、お[間違]{まちが}えの ないよう ご[注意]{ちゅうい}ください。",
						promptRuby: "この メールで [変更]{へんこう}されたのは [何]{なに}か。",
						options: [
							{
								id: "A",
								textRuby: "ワークショップの [開催日]{かいさいび}と [開始]{かいし}[時刻]{じこく}"
							},
							{
								id: "B",
								textRuby: "[参加者]{さんかしゃ}が [持]{も}って[行]{い}く [資料]{しりょう}"
							},
							{
								id: "C",
								textRuby: "ワークショップを [行]{おこな}う [部屋]{へや}"
							},
							{
								id: "D",
								textRuby: "ワークショップの [担当]{たんとう}[講師]{こうし}"
							}
						],
						correctOptionId: "C",
						explanationVi: "Vì số lượng người đăng ký vượt xa dự kiến ban đầu nên **địa điểm tổ chức** (会場) được chuyển từ phòng họp nhỏ tầng 3 lên phòng họp lớn tầng 5. Giờ bắt đầu và đồ mang theo không đổi (変更はございません).",
						points: 20,
						relatedEntryIds: ["vocab:かいじょう"]
					},
					{
						id: "n3f-q11",
						number: 11,
						skillType: "dokkai",
						passageRuby: "[私]{わたし}は [日本]{にほん}で [働]{はたら}き[始]{はじ}めたころ、「[検討]{けんとう}します」という [言葉]{ことば}を [文字通]{もじどお}り「[前向]{まえむ}きに [考]{かんが}えて くれる」と [受]{う}け[取]{と}っていた。ところが、[実際]{じっさい}の ビジネスでは、[相手]{あいて}を [傷]{きず}つけずに [遠回]{とおまわ}しに [断]{ことわ}る ときに [使]{つか}われる [場合]{ばあい}も [少]{すく}なくない。もちろん [本当]{ほんとう}に [社内]{しゃない}で [相談]{そうだん}する ことも あるため、[言葉]{ことば}の [表面]{ひょうめん}だけでなく、[話]{はな}し[方]{かた}や [返事]{へんじ}の [期限]{きげん}を [確認]{かくにん}する ことで [真意]{しんい}を [見極]{みきわ}める [力]{ちから}が [身]{み}についてきた。",
						promptRuby: "[筆者]{ひっしゃ}が 「[検討]{けんとう}します」の [意味]{いみ}について [学]{まな}んだ ことは どれか。",
						options: [
							{
								id: "A",
								textRuby: "いつ [聞]{き}いても 100%[賛成]{さんせい}して いるという [合図]{あいず}だ"
							},
							{
								id: "B",
								textRuby: "[婉曲]{えんきょく}な [断]{ことわ}りの [場合]{ばあい}も あるので、[状況]{じょうきょう}や [期限]{きげん}から [真意]{しんい}を [見極]{みきわ}める [必要]{ひつよう}が ある"
							},
							{
								id: "C",
								textRuby: "ビジネスの [現場]{げんば}では [絶対]{ぜったい}に [使]{つか}っては いけない [表現]{ひょうげん}だ"
							},
							{
								id: "D",
								textRuby: "[相手]{あいて}に [直接]{ちょくせつ}「[断]{ことわ}っていますか」と [聞]{き}くのが [一番]{いちばん} よい"
							}
						],
						correctOptionId: "B",
						explanationVi: "Tác giả rút ra bài học: 「検討します」 đôi khi là cách từ chối khéo để không làm tổn thương đối phương, nhưng cũng có lúc là bàn bạc thật, nên cần nhìn vào cách nói và xác nhận hạn phản hồi để nắm bắt ý thật (B).",
						points: 20,
						relatedEntryIds: ["vocab:けんとう"]
					}
				]
			},
			{
				id: "n3f-sec-listen",
				titleVi: "Phần 3: Nghe hiểu (Choukai Web Speech TTS)",
				skillCategory: "listening",
				durationMinutes: 20,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: "n3f-q12",
						number: 12,
						skillType: "choukai",
						transcriptRuby: "[会社]{かいしゃ}で [先輩]{せんぱい}と [後輩]{こうはい}が [話]{はな}しています。[後輩]{こうはい}は [顧客]{こきゃく}へ メールを [送]{おく}る [前]{まえ}に [何]{なに}を しますか。\n[後輩]{こうはい}：[先輩]{せんぱい}、[見積書]{みつもりしょ}の メールを [作]{つく}ったんですが、もう [送]{おく}っても よろしいでしょうか。\n[先輩]{せんぱい}：ちょっと [見]{み}せて。[内容]{ないよう}は わかりやすいね。あ、でも [添付]{てんぷ}ファイルの [日付]{ひづけ}が [先月]{せんげつ}の ままに なっているよ。[日付]{ひづけ}を [直]{なお}して、もう[一度]{いちど} [私]{わたし}に [確認]{かくにん}させてから [送]{おく}ってくれる？\n[後輩]{こうはい}：あっ、[本当]{ほんとう}ですね！すぐ [修正]{しゅうせい}して お[見]{み}せします。",
						promptRuby: "[後輩]{こうはい}は メールを [送]{おく}る [前]{まえ}に [何]{なに}を しますか。",
						options: [
							{
								id: "A",
								textRuby: "メールの [文章]{ぶんしょう}を [全部]{ぜんぶ} [書]{か}き[直]{なお}す"
							},
							{
								id: "B",
								textRuby: "[添付]{てんぷ}ファイルの [日付]{ひづけ}を [直]{なお}して [先輩]{せんぱい}に [確認]{かくにん}して もらう"
							},
							{
								id: "C",
								textRuby: "[顧客]{こきゃく}に [電話]{でんわ}を かけて [謝]{あやま}る"
							},
							{
								id: "D",
								textRuby: "[日付]{ひづけ}を [直]{なお}したら そのまま すぐ [送信]{そうしん}する"
							}
						],
						correctOptionId: "B",
						explanationVi: "Bẫy D bỏ sót bước cuối! Tiền bối dặn rõ: sửa ngày trên file đính kèm RỒI **cho mình kiểm tra lại lần nữa trước khi gửi** (日付を直して、もう一度私に確認させてから送ってくれる？).",
						points: 20,
						relatedEntryIds: ["vocab:しゅうせい"]
					},
					{
						id: "n3f-q13",
						number: 13,
						skillType: "choukai",
						transcriptRuby: "ラジオで [町]{まち}の イベントについて [案内]{あんない}して います。[雨]{あめ}が [降]{ふ}った [場合]{ばあい}、フリーマーケットは どう なりますか。\nアナウンサー：[今度]{こんど}の [日曜日]{にちようび}、[中央公園]{ちゅうおうこうえん}で [秋]{あき}の フリーマーケットが [開]{ひら}かれます。[服]{ふく}や [本]{ほん}、[手作]{てづく}りの [雑貨]{ざっか}など 50[店舗]{てんぽ}が [集]{あつ}まります。なお、[雨]{あめ}の [場合]{ばあい}は [中止]{ちゅうし}には ならず、[公園]{こうえん}の [隣]{となり}にある [市民会館]{しみんかいかん}の [一階]{いっかい}ホールで [開催]{かいさい}されます。",
						promptRuby: "[日曜日]{にちようび}に [雨]{あめ}が [降]{ふ}ったら、フリーマーケットは どう なりますか。",
						options: [
							{
								id: "A",
								textRuby: "[中止]{ちゅうし}に なる"
							},
							{
								id: "B",
								textRuby: "[来週]{らいしゅう}の [日曜日]{にちようび}に [延期]{えんき}される"
							},
							{
								id: "C",
								textRuby: "[市民会館]{しみんかいかん}の [一階]{いっかい}ホールで [開]{ひら}かれる"
							},
							{
								id: "D",
								textRuby: "[中央公園]{ちゅうおうこうえん}で [傘]{かさ}を さして [行]{おこな}われる"
							}
						],
						correctOptionId: "C",
						explanationVi: "Phát thanh viên nhấn mạnh sau 「なお、…」: Nếu trời mưa **sẽ không bị hủy** (中止にはならず) mà chuyển sang tổ chức tại **hội trường tầng 1 Nhà văn hóa công dân** bên cạnh công viên (C).",
						points: 20,
						relatedEntryIds: ["vocab:かいさい"]
					},
					{
						id: "n3f-q14",
						number: 14,
						skillType: "choukai",
						transcriptRuby: "[不動産屋]{ふどうさんや}で [店員]{てんいん}と [客]{きゃく}が アパートを [探]{さが}しています。[客]{きゃく}が [一番]{いちばん} [重視]{じゅうし}して いる [条件]{じょうけん}は [何]{なん}ですか。\n[店員]{てんいん}：[駅]{えき}から [近]{ちか}い [部屋]{へや}と、[広]{ひろ}くて [日当]{ひあ}たりの いい [部屋]{へや}、どちらが ご[希望]{きぼう}ですか。\n[客]{きゃく}：そうですね、[朝]{あさ}の [通勤]{つうきん}が [楽]{らく}な ほうが いいので、[広]{ひろ}さよりも [駅]{えき}から [歩]{ある}いて 10[分]{ぷん}[以内]{いない}で [行]{い}ける ことを [優先]{ゆうせん}したいです。[家賃]{やちん}は 7[万円]{ななまんえん}までなら [大丈夫]{だいじょうぶ}です。",
						promptRuby: "[客]{きゃく}が [部屋]{へや}[探]{さが}しで [最]{もっと}も [優先]{ゆうせん}したい [条件]{じょうけん}は どれですか。",
						options: [
							{
								id: "A",
								textRuby: "[部屋]{へや}が [広]{ひろ}くて [日当]{ひあ}たりが いいこと"
							},
							{
								id: "B",
								textRuby: "[築年数]{ちくねんすう}が [新]{あたら}しい こと"
							},
							{
								id: "C",
								textRuby: "[家賃]{やちん}が 5[万円]{ごまんえん}[以下]{いか}で あること"
							},
							{
								id: "D",
								textRuby: "[駅]{えき}から [徒歩]{とほ}10[分]{ぷん}[以内]{いない}で [通勤]{つうきん}しやすいこと"
							}
						],
						correctOptionId: "D",
						explanationVi: "Khách nêu rõ mức ưu tiên bằng mẫu 「AよりもBを優先したい」: hơn là diện tích rộng (loại A), muốn ưu tiên **đi bộ tới ga trong vòng 10 phút** để tiện đi làm buổi sáng (D).",
						points: 20,
						relatedEntryIds: ["vocab:ゆうせん"]
					}
				]
			}
		]
	},
	{
		id: "jlpt-n2-full-01",
		examType: "JLPT",
		level: "N2",
		titleVi: "Đề Thi Thử JLPT N2 Đầy Đủ — Đề Số 01 (14 Câu · Business & Nghị Luận)",
		durationMinutes: 70,
		totalMaxScore: 180,
		passTotalScore: 90,
		sections: [
			{
				id: "n2f-sec-lang",
				titleVi: "Phần 1: Kiến thức Ngôn ngữ (Chữ Hán · Từ vựng · Ngữ pháp)",
				skillCategory: "language_knowledge",
				durationMinutes: 20,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: "n2f-q1",
						number: 1,
						skillType: "moji_goi",
						promptRuby: "「[新規]{しんき}[事業]{じぎょう}の **把握**が [不十分]{ふじゅうぶん}な まま、[予算]{よさん}を [組]{く}むべきではない。」— Từ in đậm đọc đúng là gì?",
						options: [
							{
								id: "A",
								textRuby: "はわく"
							},
							{
								id: "B",
								textRuby: "ばあく"
							},
							{
								id: "C",
								textRuby: "はあく"
							},
							{
								id: "D",
								textRuby: "ひあく"
							}
						],
						correctOptionId: "C",
						explanationVi: "「把握」(BẢ ÁC — nắm bắt chính xác tình hình/dữ liệu) đọc chuẩn là **はあく**. Từ rất hay xuất hiện trong cả Đọc hiểu lẫn Nghe hiểu công sở N2.",
						points: 8,
						relatedEntryIds: ["vocab:はあく"]
					},
					{
						id: "n2f-q2",
						number: 2,
						skillType: "moji_goi",
						promptRuby: "「[地域]{ちいき}[住民]{じゅうみん}の [意見]{いけん}を **とりいれ**て、[防災]{ぼうさい}[計画]{けいかく}を [見直]{みなお}した。」— Từ in đậm viết bằng chữ Hán nào?",
						options: [
							{
								id: "A",
								textRuby: "取り付け"
							},
							{
								id: "B",
								textRuby: "取り入れ"
							},
							{
								id: "C",
								textRuby: "取り組み"
							},
							{
								id: "D",
								textRuby: "取り消し"
							}
						],
						correctOptionId: "B",
						explanationVi: "「取り入れる」(とりいれる) là tiếp thu, đưa ý kiến/phương pháp mới vào áp dụng. Bẫy từ ghép với 取る: 取り付ける (lắp đặt), 取り組む (nỗ lực giải quyết), 取り消す (hủy bỏ).",
						points: 8,
						relatedEntryIds: ["vocab:とりいれる"]
					},
					{
						id: "n2f-q3",
						number: 3,
						skillType: "moji_goi",
						promptRuby: "[作業]{さぎょう}の [効率]{こうりつ}を [上]{あ}げる ために、[不要]{ふよう}な [書類]{しょるい}[手続]{てつづ}きを [大幅]{おおはば}に （　　）した。",
						options: [
							{
								id: "A",
								textRuby: "[蓄積]{ちくせき}"
							},
							{
								id: "B",
								textRuby: "[延長]{えんちょう}"
							},
							{
								id: "C",
								textRuby: "[普及]{ふきゅう}"
							},
							{
								id: "D",
								textRuby: "[削減]{さくげん}"
							}
						],
						correctOptionId: "D",
						explanationVi: "「削減する」(TƯỚC GIẢM — cắt giảm mạnh chi phí, thủ tục thừa, lượng khí thải) kết hợp tự nhiên với 「大幅に」 (một cách mạnh mẽ/đáng kể).",
						points: 8,
						relatedEntryIds: ["vocab:さくげん"]
					},
					{
						id: "n2f-q4",
						number: 4,
						skillType: "moji_goi",
						promptRuby: "[相手]{あいて}の [立場]{たちば}を [理解]{りかい}しようと する [誠実]{せいじつ}な （　　）が、[長]{なが}い [信頼]{しんらい}[関係]{かんけい}を [生]{う}む。",
						options: [
							{
								id: "A",
								textRuby: "[施設]{しせつ}"
							},
							{
								id: "B",
								textRuby: "[事情]{じじょう}"
							},
							{
								id: "C",
								textRuby: "[姿勢]{しせい}"
							},
							{
								id: "D",
								textRuby: "[仕様]{しよう}"
							}
						],
						correctOptionId: "C",
						explanationVi: "「誠実な姿勢」(TƯ THẾ — thái độ, lập trường làm việc chân thành). 事情 (hoàn cảnh), 施設 (cơ sở vật chất), 仕様 (đặc tả kỹ thuật).",
						points: 8,
						relatedEntryIds: ["vocab:しせい"]
					},
					{
						id: "n2f-q5",
						number: 5,
						skillType: "bunpou",
						promptRuby: "テストを [省略]{しょうりゃく}して そのまま リリース すれば、[重大]{じゅうだい}な [障害]{しょうがい}を [引]{ひ}き[起]{お}こし（　　）。",
						options: [
							{
								id: "A",
								textRuby: "かねない"
							},
							{
								id: "B",
								textRuby: "かねる"
							},
							{
								id: "C",
								textRuby: "ざるを[得]{え}ない"
							},
							{
								id: "D",
								textRuby: "どころではない"
							}
						],
						correctOptionId: "A",
						explanationVi: "Mẫu **V-ます(bỏ ます) + かねない** cảnh báo nguy cơ rất có thể xảy ra hậu quả xấu (có thể gây ra sự cố nghiêm trọng). Bẫy kinh điển: B 「かねる」 nghĩa là 'khó lòng làm được / xin phép từ chối' (sắc thái ngược hẳn!).",
						points: 7,
						relatedEntryIds: ["grammar:かねない"]
					},
					{
						id: "n2f-q6",
						number: 6,
						skillType: "bunpou",
						promptRuby: "[大雨]{おおあめ}で [鉄道]{てつどう}が [全線]{ぜんせん}[運休]{うんきゅう}と なった ため、[出張]{しゅっちょう}を [延期]{えんき}（　　）。",
						options: [
							{
								id: "A",
								textRuby: "したに[過]{す}ぎない"
							},
							{
								id: "B",
								textRuby: "するわけには いかなかった"
							},
							{
								id: "C",
								textRuby: "しないわけでは なかった"
							},
							{
								id: "D",
								textRuby: "せざるを[得]{え}なかった"
							}
						],
						correctOptionId: "D",
						explanationVi: "Bất đắc dĩ phải hoãn chuyến công tác vì tàu ngừng chạy toàn tuyến -> **V-ない + ざるを得ない** (với する chia bất quy tắc thành **せざるを得ない**). Bẫy B (するわけにはいかない) mang nghĩa 'không thể nào làm' (ngược logic câu).",
						points: 7,
						relatedEntryIds: ["grammar:ざるをえない"]
					},
					{
						id: "n2f-q7",
						number: 7,
						skillType: "bunpou",
						promptRuby: "[経験]{けいけん}の [有無]{うむ}（　　）、[意欲]{いよく}の ある [方]{かた}は どなたでも ご[応募]{おうぼ} いただけます。",
						options: [
							{
								id: "A",
								textRuby: "を[中心]{ちゅうしん}に"
							},
							{
								id: "B",
								textRuby: "を[問]{と}わず"
							},
							{
								id: "C",
								textRuby: "をもとに"
							},
							{
								id: "D",
								textRuby: "に[反]{はん}して"
							}
						],
						correctOptionId: "B",
						explanationVi: "「〜を問わず」(bất kể / không phân biệt) đi cực kỳ tự nhiên với danh từ đối lập như 「有無 (có hay không)」, 「年齢 (tuổi tác)」, 「国籍 (quốc tịch)」.",
						points: 7,
						relatedEntryIds: ["grammar:をとわず"]
					},
					{
						id: "n2f-q8",
						number: 8,
						skillType: "bunpou",
						promptRuby: "[昨年]{さくねん}の アンケート[結果]{けっか}（　　）、[今年度]{こんねんど}の [研修]{けんしゅう}プログラムを [大幅]{おおはば}に [改定]{かいてい}した。",
						options: [
							{
								id: "A",
								textRuby: "をめぐって"
							},
							{
								id: "B",
								textRuby: "にもかかわらず"
							},
							{
								id: "C",
								textRuby: "にくらべて"
							},
							{
								id: "D",
								textRuby: "をもとに"
							}
						],
						correctOptionId: "D",
						explanationVi: "「〜をもとに」(dựa trên dữ liệu/kết quả làm cơ sở nền tảng để xây dựng, chỉnh sửa). Bẫy A 「をめぐって」 dùng khi có tranh luận/mâu thuẫn xoay quanh một chủ đề.",
						points: 7,
						relatedEntryIds: ["grammar:をもとに"]
					}
				]
			},
			{
				id: "n2f-sec-read",
				titleVi: "Phần 2: Đọc hiểu (Dokkai Split-Pane)",
				skillCategory: "reading",
				durationMinutes: 30,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: "n2f-q9",
						number: 9,
						skillType: "dokkai",
						passageRuby: "[職場]{しょくば}での [失敗]{しっぱい}を [防]{ふせ}ごうと する あまり、[細]{こま}かい [規則]{きそく}を [次々]{つぎつぎ}と [増]{ふ}やす [組織]{そしき}が [少]{すく}なくない。たしかに [手順]{てじゅん}を [統一]{とういつ}する ことで [初歩的]{しょほてき}な ミスは [減]{へ}るだろう。しかし、[規則]{きそく}が [過剰]{かじょう}に なると、[現場]{げんば}の [社員]{しゃいん}は 「なぜ この [作業]{さぎょう}が [必要]{ひつよう}なのか」を [考]{かんが}えなく なり、[環境]{かんきょう}の [変化]{へんか}に [柔軟]{じゅうなん}に [対応]{たいおう}する [力]{ちから}を [失]{うしな}って しまう。[本来]{ほんらい}、ルールとは [人]{ひと}を [縛]{しば}る ための ものではなく、[判断]{はんだん}の [質]{しつ}を [高]{たか}める [土台]{どだい}で あるべきなのだ。",
						promptRuby: "[規則]{きそく}を [増]{ふ}やしすぎることの [弊害]{へいがい}として、[筆者]{ひっしゃ}が [指摘]{してき}しているのは どれか。",
						options: [
							{
								id: "A",
								textRuby: "[初歩的]{しょほてき}な ミスが かえって [急増]{きゅうぞう}して しまうこと"
							},
							{
								id: "B",
								textRuby: "[社員]{しゃいん}が [作業]{さぎょう}の [意味]{いみ}を [考]{かんが}えなくなり、[変化]{へんか}への [柔軟]{じゅうなん}な [対応力]{たいおうりょく}が [失]{うしな}われること"
							},
							{
								id: "C",
								textRuby: "[手順]{てじゅん}を [統一]{とういつ}するための [印刷]{いんさつ}[費用]{ひよう}が [膨]{ふく}らむこと"
							},
							{
								id: "D",
								textRuby: "[新入]{しんにゅう}[社員]{しゃいん}が [規則]{きそく}を [全]{まった}く [守]{まも}らなく なること"
							}
						],
						correctOptionId: "B",
						explanationVi: "Tác giả thừa nhận quy tắc giúp giảm lỗi sơ đẳng (loại A), nhưng sau 「しかし」 nêu rõ tác hại: khi quy tắc quá mức, nhân viên không còn tự suy nghĩ ý nghĩa công việc và đánh mất năng lực thích ứng linh hoạt với thay đổi (B).",
						points: 20,
						relatedEntryIds: ["vocab:じゅうなん"]
					},
					{
						id: "n2f-q10",
						number: 10,
						skillType: "dokkai",
						passageRuby: "[最近]{さいきん}、[地方]{ちほう}の [古民家]{こみんか}を [改装]{かいそう}した [宿泊]{しゅくはく}[施設]{しせつ}や カフェが [人気]{にんき}を [集]{あつ}めている。[新]{あたら}しい ビルには ない [木]{き}の [温]{ぬく}もりや、[土地]{とち}の [歴史]{れきし}を [感]{かん}じられる [空間]{くうかん}が、[効率]{こうりつ}や スピードばかりを [求]{もと}めがちな [都会]{とかい}の [人々]{ひとびと}に とって [心地]{ここち}よい [余白]{よはく}を [提供]{ていきょう}しているからである。[単]{たん}に [古]{ふる}い ものを [懐]{なつ}かしむ のではなく、[現代]{げんだい}の [快適]{かいてき}さと [伝統]{でんとう}の [美]{うつく}しさを [調和]{ちょうわ}させた [点]{てん}に、この [動]{うご}きが 一時的な ブームで [終]{お}わらない [理由]{りゆう}が ある。",
						promptRuby: "[筆者]{ひっしゃ}は、[古民家]{こみんか}[再生]{さいせい}が [一時的]{いちじてき}な ブームで [終]{お}わらない [理由]{りゆう}を どこに [見]{み}ているか。",
						options: [
							{
								id: "A",
								textRuby: "[都会]{とかい}の ビルよりも [建設]{けんせつ}[費用]{ひよう}が [常]{つね}に [半額]{はんがく}[以下]{いか}で [済]{す}む点"
							},
							{
								id: "B",
								textRuby: "[古]{ふる}い [時代]{じだい}の [不便]{ふべん}な [生活]{せいかつ}を そのまま [再現]{さいげん}している点"
							},
							{
								id: "C",
								textRuby: "[現代的]{げんだいてき}な [快適]{かいてき}さと [伝統的]{でんとうてき}な [美]{うつく}しさを [調和]{ちょうわ}させている点"
							},
							{
								id: "D",
								textRuby: "[外国人]{がいこくじん}[観光客]{かんこうきゃく}だけを [対象]{たいしょう}に [宣伝]{せんでん}している点"
							}
						],
						correctOptionId: "C",
						explanationVi: "Câu cuối trả lời trực diện cấu trúc 「〜点に、〜理由がある」: Không chỉ hoài niệm cái cũ (loại B), mà biết dung hòa giữa sự tiện nghi hiện đại và vẻ đẹp truyền thống (C).",
						points: 20,
						relatedEntryIds: ["vocab:ちょうわ"]
					},
					{
						id: "n2f-q11",
						number: 11,
						skillType: "dokkai",
						passageRuby: "【[社内]{しゃない}[図書]{としょ}[購入]{こうにゅう}[補助]{ほじょ}[制度]{せいど}の [ご案内]{あんない}】\n[業務]{ぎょうむ}に [関]{かん}する [専門書]{せんもんしょ}・[語学書]{ごがくしょ}の [購入]{こうにゅう}[費用]{ひよう}を、[一人]{ひとり}[年間]{ねんかん} 3[万円]{さんまんえん}まで [会社]{かいしゃ}が [補助]{ほじょ}します。\n1. [対象]{たいしょう}：[正社員]{せいしゃいん} および [契約]{けいやく}[社員]{しゃいん}（[入社]{にゅうしゃ}3か月[以上]{いじょう}）\n2. [申請]{しんせい}[手順]{てじゅん}：[購入]{こうにゅう}**[前]{まえ}**に [上長]{じょうちょう}の [承認]{しょうにん}を [得]{え}た [上]{うえ}で [購入]{こうにゅう}し、[領収書]{りょうしゅうしょ}を [購入日]{こうにゅうび}から 14[日]{か}[以内]{いない}に [経理]{けいり}システムへ [提出]{ていしゅつ}してください。\n※[事前]{じぜん}[承認]{しょうにん}なしで [購入]{こうにゅう}した [書籍]{しょせき}は [補助]{ほじょ}の [対象外]{たいしょうがい}と なります。[読了後]{どくりょうご}は [社内]{しゃない}[本棚]{ほんだな}へ [共有]{きょうゆう}してください。",
						promptRuby: "この [制度]{せいど}を [利用]{りよう}して [書籍]{しょせき}の [補助]{ほじょ}を [受]{う}ける ために [正]{ただ}しい [行動]{こうどう}は どれか。",
						options: [
							{
								id: "A",
								textRuby: "[先]{さき}に [書店]{しょてん}で [買]{か}ってから、[領収書]{りょうしゅうしょ}と [一緒]{いっしょ}に [上長]{じょうちょう}の [承認]{しょうにん}を もらう"
							},
							{
								id: "B",
								textRuby: "[購入前]{こうにゅうまえ}に [上長]{じょうちょう}の [承認]{しょうにん}を [得]{え}て [購入]{こうにゅう}し、14[日]{か}[以内]{いない}に [領収書]{りょうしゅうしょ}を [提出]{ていしゅつ}する"
							},
							{
								id: "C",
								textRuby: "[入社]{にゅうしゃ}1か月の [新入]{しんにゅう}[社員]{しゃいん}が 5[万円]{ごまんえん}の [専門書]{せんもんしょ}を [申請]{しんせい}する"
							},
							{
								id: "D",
								textRuby: "[読]{よ}み[終]{お}わった [本]{ほん}は [自宅]{じたく}の [本棚]{ほんだな}に [保管]{ほかん}する"
							}
						],
						correctOptionId: "B",
						explanationVi: "Dạng câu đọc quy định công ty rất sát đề N2: Bẫy A mua trước xin duyệt sau (bị loại theo dòng ※事前承認なしは対象外); Bẫy C chưa đủ 3 tháng làm việc và vượt trần 3 man; Bẫy D giữ ở nhà thay vì chia sẻ lên giá sách công ty. Chỉ có B đúng trọn vẹn.",
						points: 20,
						relatedEntryIds: ["vocab:しょうにん"]
					}
				]
			},
			{
				id: "n2f-sec-listen",
				titleVi: "Phần 3: Nghe hiểu (Choukai Web Speech TTS)",
				skillCategory: "listening",
				durationMinutes: 20,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: "n2f-q12",
						number: 12,
						skillType: "choukai",
						transcriptRuby: "[食品]{しょくひん}メーカーの [会議]{かいぎ}で [部長]{ぶちょう}と [担当者]{たんとうしゃ}が [新商品]{しんしょうひん}の パッケージについて [話]{はな}しています。[担当者]{たんとうしゃ}は [次]{つぎ}の [会議]{かいぎ}までに [何]{なに}を [準備]{じゅんび}しますか。\n[担当者]{たんとうしゃ}：[新]{あたら}しい [緑茶]{りょくちゃ}の ボトルデザインですが、A[案]{あん}は [若者向]{わかものむ}けに [明]{あか}るい [色]{いろ}、B[案]{あん}は [伝統的]{でんとうてき}な [落]{お}ち[着]{つ}いた [色]{いろ}に しました。\n[部長]{ぶちょう}：どちらも いいけど、B[案]{あん}の ほうが [高級感]{こうきゅうかん}が あるね。ただ、コンビニの [棚]{たな}に [並]{なら}べたとき [文字]{もじ}が [少]{すこ}し [小]{ちい}さくて [目立]{めだ}たないかも しれない。B[案]{あん}を ベースに [商品名]{しょうひんめい}の [文字]{もじ}を [大]{おお}きく した [修正案]{しゅうせいあん}を [次回]{じかい}までに [用意]{ようい}して くれる？\n[担当者]{たんとうしゃ}：かしこまりました。",
						promptRuby: "[担当者]{たんとうしゃ}は [次]{つぎ}の [会議]{かいぎ}までに [何]{なに}を [用意]{ようい}しますか。",
						options: [
							{
								id: "A",
								textRuby: "A[案]{あん}の [色]{いろ}を さらに [明]{あか}るく した デザイン"
							},
							{
								id: "B",
								textRuby: "B[案]{あん}をもとに [商品名]{しょうひんめい}の [文字]{もじ}を [大]{おお}きく した [修正案]{しゅうせいあん}"
							},
							{
								id: "C",
								textRuby: "A[案]{あん}と B[案]{あん}を [合]{あ}わせた C[案]{あん}の [見積書]{みつもりしょ}"
							},
							{
								id: "D",
								textRuby: "コンビニの [棚]{たな}の [写真]{しゃしん}データ"
							}
						],
						correctOptionId: "B",
						explanationVi: "Trưởng phòng chọn phương án B làm nền vì có nét sang trọng, nhưng góp ý chữ hơi nhỏ khó nổi bật trên kệ Konbini -> yêu cầu chuẩn bị **bản chỉnh sửa dựa trên B với chữ tên sản phẩm lớn hơn** (B).",
						points: 20,
						relatedEntryIds: ["vocab:しゅうせい"]
					},
					{
						id: "n2f-q13",
						number: 13,
						skillType: "choukai",
						transcriptRuby: "[大学]{だいがく}の [研究室]{けんきゅうしつ}で [教授]{きょうじゅ}と [留学生]{りゅうがくせい}が [論文]{ろんぶん}について [話]{はな}しています。[教授]{きょうじゅ}は [留学生]{りゅうがくせい}の [下書]{したが}きについて どう [評価]{ひょうか}していますか。\n[留学生]{りゅうがくせい}：[先生]{せんせい}、[卒業論文]{そつぎょうろんぶん}の [下書]{したが}きを お[読]{よ}み いただけましたでしょうか。\n[教授]{きょうじゅ}：ええ、とても [興味深]{きょうみぶか}い テーマだし、[先行研究]{せんこうけんきゅう}も よく [調]{しら}べて あるね。ただ、[結論]{けつろん}の [部分]{ぶぶん}で [自分]{じぶん}の [調査]{ちょうさ}データとの [結]{むす}びつけが まだ [弱]{よわ}いんだ。そこを [補強]{ほきょう}すれば ずっと [説得力]{せっとくりょく}が [出]{で}るよ。\n[留学生]{りゅうがくせい}：ありがとうございます。データの [分析]{ぶんせき}を もう[一度]{いちど} [整理]{せいり}して みます。",
						promptRuby: "[教授]{きょうじゅ}が [改善]{かいぜん}すべきだと [指摘]{してき}しているのは どの [部分]{ぶぶん}か。",
						options: [
							{
								id: "A",
								textRuby: "[論文]{ろんぶん}の テーマ[設定]{せってい}"
							},
							{
								id: "B",
								textRuby: "[先行研究]{せんこうけんきゅう}の [調査量]{ちょうさりょう}"
							},
							{
								id: "C",
								textRuby: "[結論]{けつろん}と [自身]{じしん}の [調査]{ちょうさ}データとの [結]{むす}びつけ"
							},
							{
								id: "D",
								textRuby: "[日本語]{にほんご}の [敬語]{けいご}の [使]{つか}い[方]{かた}"
							}
						],
						correctOptionId: "C",
						explanationVi: "Giáo sư khen đề tài thú vị và tra cứu nghiên cứu đi trước tốt (loại A, B), nhưng chỉ ra điểm cần củng cố sau 「ただ、…」: sự liên kết giữa phần **kết luận và dữ liệu khảo sát của bản thân** còn yếu (C).",
						points: 20,
						relatedEntryIds: ["vocab:せっとくりょく"]
					},
					{
						id: "n2f-q14",
						number: 14,
						skillType: "choukai",
						transcriptRuby: "ニュース[番組]{ばんぐみ}で [専門家]{せんもんか}が [防災]{ぼうさい}[備蓄]{びちく}について [話]{はな}しています。[専門家]{せんもんか}が 「ローリングストック」を [勧]{すす}める [一番]{いちばん}の [理由]{りゆう}は [何]{なん}ですか。\n[専門家]{せんもんか}：[非常食]{ひじょうしょく}を [押入]{おしい}れの [奥]{おく}に しまい[込]{こ}んだまま、[気]{き}づいたら [賞味期限]{しょうみきげん}が [切]{き}れていたという ご[家庭]{かてい}は [多]{おお}いものです。その[点]{てん}、[普段]{ふだん} [食]{た}べている [缶詰]{かんづめ}や レトルト[食品]{しょくひん}を [少]{すこ}し [多]{おお}めに [買]{か}って、[食]{た}べた[分]{ぶん}だけ [買]{か}い[足]{た}す ローリングストックなら、[無駄]{むだ}なく [新]{あたら}しい [状態]{じょうたい}を [保]{たも}てますし、[災害時]{さいがいじ}も [食]{た}べ[慣]{な}れた [味]{あじ}で [安心]{あんしん}できます。",
						promptRuby: "[専門家]{せんもんか}が ローリングストックを [勧]{すす}める [理由]{りゆう}として [合]{あ}っているものは どれか。",
						options: [
							{
								id: "A",
								textRuby: "[期限切]{きげんぎ}れの [無駄]{むだ}を [防]{ふせ}ぎつつ、[食]{た}べ[慣]{な}れた [食品]{しょくひん}を [新鮮]{しんせん}に [保]{たも}てるから"
							},
							{
								id: "B",
								textRuby: "[特別]{とくべつ}な [専用]{せんよう}[冷蔵庫]{れいぞうこ}が [必要]{ひつよう}ないから"
							},
							{
								id: "C",
								textRuby: "[一度]{いちど} [買]{か}えば 10[年間]{じゅうねんかん} [買]{か}い[替]{か}えなくて よいから"
							},
							{
								id: "D",
								textRuby: "[自治体]{じちたい}から [無料]{むりょう}で [毎月]{まいつき}[配布]{はいふ}されるから"
							}
						],
						correctOptionId: "A",
						explanationVi: "Chuyên gia nêu hai ưu điểm cốt lõi của Rolling Stock: tránh lãng phí hết hạn sử dụng bằng cách ăn xoay vòng đồ hộp/đồ ăn sẵn thường ngày, vừa giữ luôn mới vừa có hương vị quen thuộc giúp an tâm lúc thiên tai (A).",
						points: 20,
						relatedEntryIds: ["vocab:びちく"]
					}
				]
			}
		]
	},
	{
		id: "jlpt-n1-full-01",
		examType: "JLPT",
		level: "N1",
		titleVi: "Đề Thi Thử JLPT N1 Đầy Đủ — Đề Số 01 (14 Câu · Học Thuật & Chính Sách)",
		durationMinutes: 75,
		totalMaxScore: 180,
		passTotalScore: 100,
		sections: [
			{
				id: "n1f-sec-lang",
				titleVi: "Phần 1: Kiến thức Ngôn ngữ (Chữ Hán · Từ vựng · Ngữ pháp)",
				skillCategory: "language_knowledge",
				durationMinutes: 25,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: "n1f-q1",
						number: 1,
						skillType: "moji_goi",
						promptRuby: "「[国際]{こくさい}[情勢]{じょうせい}の [変化]{へんか}に [応]{おう}じて、[戦略]{せんりゃく}の **抜本的**な [見直]{みなお}しが [迫]{せま}られている。」— Từ in đậm đọc đúng là gì?",
						options: [
							{
								id: "A",
								textRuby: "ぬきほんてき"
							},
							{
								id: "B",
								textRuby: "ばっぽんてき"
							},
							{
								id: "C",
								textRuby: "ばつほんてき"
							},
							{
								id: "D",
								textRuby: "はっぽんてき"
							}
						],
						correctOptionId: "B",
						explanationVi: "「抜本的」(BẠT BẢN ĐÍCH — tận gốc rễ, triệt để) có biến âm xúc âm và bán trọc âm っ + ぽ: đọc chuẩn là **ばっぽんてき**. Bẫy C đọc tách âm On không biến âm.",
						points: 8,
						relatedEntryIds: ["vocab:ばっぽんてき"]
					},
					{
						id: "n1f-q2",
						number: 2,
						skillType: "moji_goi",
						promptRuby: "「[新]{あら}たな [技術]{ぎじゅつ}の [可能性]{かのうせい}を **もさく**し[続]{つづ}ける [姿勢]{しせい}が [組織]{そしき}を [進化]{しんか}させる。」— Từ in đậm viết bằng chữ Hán nào?",
						options: [
							{
								id: "A",
								textRuby: "思索"
							},
							{
								id: "B",
								textRuby: "検索"
							},
							{
								id: "C",
								textRuby: "探索"
							},
							{
								id: "D",
								textRuby: "模索"
							}
						],
						correctOptionId: "D",
						explanationVi: "「模索する」(もさく — MÔ SÁCH) nghĩa là mày mò, tìm tòi hướng đi mới trong bối cảnh chưa có sẵn đáp án. Bẫy cùng chữ 索: 検索 (けんさく - tra cứu), 探索 (たんさく - thăm dò), 思索 (しさく - trầm tư suy ngẫm).",
						points: 8,
						relatedEntryIds: ["vocab:もさく"]
					},
					{
						id: "n1f-q3",
						number: 3,
						skillType: "moji_goi",
						promptRuby: "[関係者]{かんけいしゃ}の [利害]{りがい}が [複雑]{ふくざつ}に [絡]{から}み[合]{あ}い、[合意]{ごうい}[形成]{けいせい}は [依然]{いぜん}として （　　）して いる。",
						options: [
							{
								id: "A",
								textRuby: "[移行]{いこう}"
							},
							{
								id: "B",
								textRuby: "[遂行]{すいこう}"
							},
							{
								id: "C",
								textRuby: "[難航]{なんこう}"
							},
							{
								id: "D",
								textRuby: "[流行]{りゅうこう}"
							}
						],
						correctOptionId: "C",
						explanationVi: "「難航する」(NAN HÀNG — gặp nhiều trắc trở, đình trệ khó tiến triển, hay dùng cho đàm phán/đồng thuận/dự luật). 遂行 (hoàn thành nhiệm vụ), 移行 (chuyển đổi), 流行 (thịnh hành).",
						points: 8,
						relatedEntryIds: ["vocab:なんこう"]
					},
					{
						id: "n1f-q4",
						number: 4,
						skillType: "moji_goi",
						promptRuby: "[過去]{かこ}の [成功]{せいこう}[体験]{たいけん}に （　　）していては、[市場]{しじょう}の [構造]{こうぞう}[変化]{へんか}に [取]{と}り[残]{のこ}される。",
						options: [
							{
								id: "A",
								textRuby: "[貢献]{こうけん}"
							},
							{
								id: "B",
								textRuby: "[普及]{ふきゅう}"
							},
							{
								id: "C",
								textRuby: "[連携]{れんけい}"
							},
							{
								id: "D",
								textRuby: "[固執]{こしつ}"
							}
						],
						correctOptionId: "D",
						explanationVi: "「〜に固執する」(CỐ CHẤP — bám víu cố chấp vào kinh nghiệm cũ/quan điểm cũ không chịu thay đổi).",
						points: 8,
						relatedEntryIds: ["vocab:こしつ"]
					},
					{
						id: "n1f-q5",
						number: 5,
						skillType: "bunpou",
						promptRuby: "[深刻]{しんこく}な [部品]{ぶひん}[不足]{ぶそく}により、その [工場]{こうじょう}は [一時的]{いちじてき}な [操業]{そうぎょう}[停止]{ていし}（　　）。",
						options: [
							{
								id: "A",
								textRuby: "を[余儀]{よぎ}なく された"
							},
							{
								id: "B",
								textRuby: "に[堪]{た}えなかった"
							},
							{
								id: "C",
								textRuby: "を[禁]{きん}じ[得]{え}なかった"
							},
							{
								id: "D",
								textRuby: "の[極]{きわ}みで あった"
							}
						],
						correctOptionId: "A",
						explanationVi: "Mẫu văn viết trang trọng N1 **N + を余儀なくされる**: bị đẩy vào thế buộc phải chấp nhận một biện pháp bất đắc dĩ (buộc phải tạm dừng vận hành nhà máy vì thiếu linh kiện trầm trọng).",
						points: 7,
						relatedEntryIds: ["grammar:をよぎなくされる"]
					},
					{
						id: "n1f-q6",
						number: 6,
						skillType: "bunpou",
						promptRuby: "[職人]{しょくにん}が [一つ]{ひとつ}[一つ]{ひとつ}[手作業]{てさぎょう}で [仕上]{しあ}げる [漆器]{しっき}には、[大量]{たいりょう}[生産品]{せいさんひん}にはない [工芸品]{こうげいひん}（　　）の [深]{ふか}みが ある。",
						options: [
							{
								id: "A",
								textRuby: "ともなると"
							},
							{
								id: "B",
								textRuby: "ならでは"
							},
							{
								id: "C",
								textRuby: "にしたって"
							},
							{
								id: "D",
								textRuby: "ばかりに"
							}
						],
						correctOptionId: "B",
						explanationVi: "Mẫu **N + ならではの + N** ca ngợi nét độc đáo, tinh túy chỉ riêng N mới có được (chiều sâu chỉ có ở đồ thủ công mỹ nghệ mà hàng sản xuất hàng loạt không có).",
						points: 7,
						relatedEntryIds: ["grammar:ならでは"]
					},
					{
						id: "n1f-q7",
						number: 7,
						skillType: "bunpou",
						promptRuby: "[災害]{さいがい}[対策]{たいさく}[本部]{ほんぶ}は、[警報]{けいほう}が [発令]{はつれい}される（　　）、[直]{ただ}ちに [避難所]{ひなんじょ}の [開設]{かいせつ}[手続]{てつづ}きに [入]{はい}った。",
						options: [
							{
								id: "A",
								textRuby: "ものを"
							},
							{
								id: "B",
								textRuby: "そばから"
							},
							{
								id: "C",
								textRuby: "ながらも"
							},
							{
								id: "D",
								textRuby: "や[否]{いな}や"
							}
						],
						correctOptionId: "D",
						explanationVi: "Mẫu N1 **V-る + や否や** (vừa mới làm A là ngay lập tức B xảy ra). Bẫy B 「そばから」 diễn tả sự việc lặp đi lặp lại theo chiều hướng bất lực (vừa học xong đã quên), không hợp hành động ứng phó khẩn cấp 1 lần.",
						points: 7,
						relatedEntryIds: ["grammar:やいなや"]
					},
					{
						id: "n1f-q8",
						number: 8,
						skillType: "bunpou",
						promptRuby: "[安全]{あんぜん}[確認]{かくにん}を [怠]{おこた}って [旅客]{りょかく}を [危険]{きけん}に さらす とは、[運行]{うんこう}[管理者]{かんりしゃ}として ある（　　）[行為]{こうい}だ。",
						options: [
							{
								id: "A",
								textRuby: "んばかり"
							},
							{
								id: "B",
								textRuby: "べく"
							},
							{
								id: "C",
								textRuby: "まじき"
							},
							{
								id: "D",
								textRuby: "きわまりない"
							}
						],
						correctOptionId: "C",
						explanationVi: "Cụm cố định N1 **〜としてあるまじき + Danh từ**: hành vi tuyệt đối không thể dung thứ đối với cương vị/trách nhiệm của người quản lý vận hành. Bẫy B 「べく」 chỉ mục đích, A 「んばかり」 là 'như chực vỡ òa'.",
						points: 7,
						relatedEntryIds: ["grammar:まじき"]
					}
				]
			},
			{
				id: "n1f-sec-read",
				titleVi: "Phần 2: Đọc hiểu (Dokkai Split-Pane)",
				skillCategory: "reading",
				durationMinutes: 30,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: "n1f-q9",
						number: 9,
						skillType: "dokkai",
						passageRuby: "[情報]{じょうほう}が [溢]{あふ}れる [現代]{げんだい}[社会]{しゃかい}では、[膨大]{ぼうだい}な [知識]{ちしき}を ただ [頭]{あたま}に [詰]{つ}め[込]{こ}む ことの [価値]{かち}は [相対的]{そうたいてき}に [低下]{ていか}しつつ ある。しかし、だからといって [基礎]{きそ}[知識]{ちしき}の [習得]{しゅうとく}が [不要]{ふよう}に なった わけでは けっして ない。むしろ、[断片的]{だんぺんてき}な [情報]{じょうほう}の [真偽]{しんぎ}を [見抜]{みぬ}き、[異]{こと}なる [領域]{りょういき}の [知見]{ちけん}を [結]{むす}びつけて [新]{あら}たな [問い]{とい}を [立]{た}てる ためには、[自分]{じぶん}の [内側]{うちがわ}に [構造化]{こうぞうか}された [知識]{ちしき}の [枠組]{わくぐ}みを [持]{も}って いることが [不可欠]{ふかけつ}なので ある。",
						promptRuby: "[現代]{げんだい}[社会]{しゃかい}における [知識]{ちしき}の [役割]{やくわり}について、[筆者]{ひっしゃ}の [主張]{しゅちょう}に [最]{もっと}も [合致]{がっち}するのは どれか。",
						options: [
							{
								id: "A",
								textRuby: "いつでも [検索]{けんさく}できる ため、[基礎]{きそ}[知識]{ちしき}を [学]{まな}ぶ [意義]{いぎ}は もはや [失]{うしな}われた"
							},
							{
								id: "B",
								textRuby: "[単]{たん}なる [暗記]{あんき}の [価値]{かち}は [下が]{さが}ったが、[情報]{じょうほう}を [見極]{みきわ}め [問い]{とい}を [立]{た}てる [枠組]{わくぐ}みとしての [体系的]{たいけいてき}[知識]{ちしき}は [不可欠]{ふかけつ}だ"
							},
							{
								id: "C",
								textRuby: "[一つ]{ひとつ}の [専門]{せんもん}[領域]{りょういき}に [絞]{しぼ}って [断片的]{だんぺんてき}な [情報]{じょうほう}を [多]{おお}く [集]{あつ}めるべきだ"
							},
							{
								id: "D",
								textRuby: "[情報量]{じょうほうりょう}を [減]{へ}らさない [限]{かぎ}り、[新]{あら}たな [問い]{とい}を [生]{う}み[出]{だ}すことは [不可能]{ふかのう}だ"
							}
						],
						correctOptionId: "B",
						explanationVi: "Cấu trúc phản biện đặc trưng N1 「〜つつある。しかし、〜わけではけっしてない。むしろ、〜が不可欠なのである」: Giá trị nhồi nhét kiến thức đơn thuần giảm đi, NHƯNG khung kiến thức có cấu trúc bên trong là thiết yếu để phân biệt thật giả và đặt câu hỏi mới (B).",
						points: 20,
						relatedEntryIds: ["vocab:ふかけつ"]
					},
					{
						id: "n1f-q10",
						number: 10,
						skillType: "dokkai",
						passageRuby: "[都市]{とし}[開発]{かいはつ}において、[効率性]{こうりつせい}と [利便性]{りべんせい}だけを [追求]{ついきゅう}した [空間]{くうかん}は、[一見]{いっけん}[機能的]{きのうてき}で ありながら、[人々]{ひとびと}が [偶発的]{ぐうはつてき}に [出会]{であ}い [語]{かた}らう 「[余白]{よはく}」を [奪]{うば}いがちだ。[広場]{ひろば}の ベンチや [路地裏]{ろじうら}の [小]{ちい}さな [書店]{しょてん}の ような、[明確]{めいかく}な [目的]{もくてき}を [持]{も}たずに [滞在]{たいざい}できる [場所]{ばしょ}が [存在]{そんざい}して こそ、[世代]{せだい}や [立場]{たちば}を [超]{こ}えた [緩]{ゆる}やかな [連帯]{れんたい}が [育]{はぐく}まれる。[効率]{こうりつ}の [尺度]{しゃくど}からは [無駄]{むだ}と [見]{み}なされやすい [空間]{くうかん}にこそ、[街]{まち}の [持続]{じぞく}[可能]{かのう}な [魅力]{みりょく}の [源泉]{げんせん}が [宿]{やど}っている。",
						promptRuby: "[筆者]{ひっしゃ}が [述]{の}べる 「[余白]{よはく}」のある [空間]{くうかん}の [意義]{いぎ}は [何]{なに}か。",
						options: [
							{
								id: "A",
								textRuby: "[商業]{しょうぎょう}[施設]{しせつ}の [売上]{うりあげ}を [短期間]{たんきかん}で [最大化]{さいだいか}できる こと"
							},
							{
								id: "B",
								textRuby: "[明確]{めいかく}な [目的]{もくてき}が なくても [滞在]{たいざい}でき、[多様]{たよう}な [人々]{ひとびと}の [偶発的]{ぐうはつてき}な [出会]{であ}いと [緩]{ゆる}やかな [連帯]{れんたい}を [育]{はぐく}むこと"
							},
							{
								id: "C",
								textRuby: "[交通]{こうつう}[渋滞]{じゅうたい}を [解消]{かいしょう}して [移動]{いどう}[時間]{じかん}を [短縮]{たんしゅく}する こと"
							},
							{
								id: "D",
								textRuby: "[歴史的]{れきしてき}[建造物]{けんぞうぶつ}を すべて [解体]{かいたい}して [公園]{こうえん}に すること"
							}
						],
						correctOptionId: "B",
						explanationVi: "Tác giả đối lập không gian thuần hiệu suất với không gian có 'khoảng thở' (余白): chính nơi có thể lưu lại không cần mục đích rõ ràng như ghế công viên hay tiệm sách nhỏ trong ngõ mới nuôi dưỡng cuộc gặp ngẫu nhiên và sự gắn kết ôn hòa vượt thế hệ (B).",
						points: 20,
						relatedEntryIds: ["vocab:れんたい"]
					},
					{
						id: "n1f-q11",
						number: 11,
						skillType: "dokkai",
						passageRuby: "[脱炭素]{だつたんそ}[社会]{しゃかい}への [転換]{てんかん}をめぐる [議論]{ぎろん}では、[再生可能]{さいせいかのう}エネルギーの [技術的]{ぎじゅつてき}[課題]{かだい}ばかりが [強調]{きょうちょう}されがちだが、[実]{じつ}は [社会]{しゃかい}[受容性]{じゅようせい}の [醸成]{じょうせい}こそが [最大]{さいだい}の [関門]{かんもん}と [言]{い}っても [過言]{かごん}ではない。[発電]{はつでん}[設備]{せつび}の [立地]{りっち}に [伴]{ともな}う [景観]{けいかん}への [影響]{えいきょう}や [災害時]{さいがいじ}の [安全性]{あんぜんせい}について、[事業者]{じぎょうしゃ}が [不都合]{ふつごう}な データも [含]{ふく}めて [透明性]{とうめいせい}を [持]{も}って [開示]{かいじ}し、[地域]{ちいき}[住民]{じゅうみん}と [対等]{たいとう}な [対話]{たいわ}を [重]{かさ}ねない [限]{かぎ}り、どれほど [優]{すぐ}れた [技術]{ぎじゅつ}であっても [現場]{げんば}に [根付]{ねづ}く ことは ない。",
						promptRuby: "[本文]{ほんぶん}から、[再生可能]{さいせいかのう}エネルギーが [地域]{ちいき}に [根付]{ねづ}く ために [欠]{か}かせないと [筆者]{ひっしゃ}が [考]{かんが}えているのは どれか。",
						options: [
							{
								id: "A",
								textRuby: "[事業者]{じぎょうしゃ}に [有利]{ゆうり}な データだけを [抜粋]{ばっすい}して [素早]{すばや}く [着工]{ちゃっこう}すること"
							},
							{
								id: "B",
								textRuby: "[発電]{はつでん}[効率]{こうりつ}の [技術革新]{ぎじゅつかくしん}だけを [最優先]{さいゆうせん}し、[住民]{じゅうみん}[説明]{せつめい}を [簡略化]{かんりゃくか}すること"
							},
							{
								id: "C",
								textRuby: "[不都合]{ふつごう}な データを [含]{ふく}め [透明]{とうめい}に [開示]{かいじ}し、[住民]{じゅうみん}と [対等]{たいとう}な [対話]{たいわ}を [重]{かさ}ねて [社会]{しゃかい}[受容性]{じゅようせい}を [築]{きず}くこと"
							},
							{
								id: "D",
								textRuby: "[既存]{きそん}の [送電網]{そうでんもう}を すべて [廃止]{はいし}すること"
							}
						],
						correctOptionId: "C",
						explanationVi: "Cấu trúc N1 「〜ない限り、〜ことはない」 nhấn mạnh điều kiện tiên quyết: doanh nghiệp phải công khai minh bạch cả dữ liệu bất lợi và đối thoại bình đẳng với người dân để vun đắp sự đồng thuận xã hội (C).",
						points: 20,
						relatedEntryIds: ["vocab:とうめいせい"]
					}
				]
			},
			{
				id: "n1f-sec-listen",
				titleVi: "Phần 3: Nghe hiểu (Choukai Web Speech TTS)",
				skillCategory: "listening",
				durationMinutes: 20,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: "n1f-q12",
						number: 12,
						skillType: "choukai",
						transcriptRuby: "[市役所]{しやくしょ}の [検討会]{けんとうかい}で [男]{おとこ}の [委員]{いいん}と [女]{おんな}の [委員]{いいん}が [空き家]{あきや}[活用]{かつよう}[施策]{しさく}について [議論]{ぎろん}して います。[女]{おんな}の [委員]{いいん}は [何]{なに}を [問題視]{もんだいし}して いますか。\n[男]{おとこ}：[改修]{かいしゅう}[補助金]{ほじょきん}の [上限]{じょうげん}を [引]{ひ}き[上]{あ}げれば、[移住者]{いじゅうしゃ}による [古民家]{こみんか}[活用]{かつよう}は 一気に [進]{すす}むと [思]{おも}うんですが。\n[女]{おんな}：たしかに [資金面]{しきんめん}の [後押]{あとお}しは [有効]{ゆうこう}です。ただ、[所有者]{しょゆうしゃ}の [多]{おお}くが 「[見知]{みし}らぬ [人]{ひと}に [貸]{か}すのは [不安]{ふあん}だ」と [手放]{てばな}すことを [躊躇]{ちゅうちょ}している [現状]{げんじょう}を [放置]{ほうち}した ままでは、[市場]{しじょう}に [物件]{ぶっけん}そのものが [出回]{でまわ}りません。まずは [所有者]{しょゆうしゃ}の [心理的]{しんりてき}[障壁]{しょうへき}を [下]{さ}げる [仲介]{ちゅうかい}[支援]{しえん}が [先決]{せんけつ}ではないでしょうか。",
						promptRuby: "[女]{おんな}の [委員]{いいん}が [補助金]{ほじょきん}[拡充]{かくじゅう}より [先]{さき}に [対処]{たいしょ}すべきだと [考]{かんが}えている [課題]{かだい}は [何]{なに}か。",
						options: [
							{
								id: "A",
								textRuby: "[補助金]{ほじょきん}の [申請]{しんせい}[書類]{しょるい}の [書式]{しょしき}"
							},
							{
								id: "B",
								textRuby: "[物件]{ぶっけん}[所有者]{しょゆうしゃ}が [他人]{たにん}に [貸]{か}すことへ [抱]{いだ}く [心理的]{しんりてき}な [不安]{ふあん}"
							},
							{
								id: "C",
								textRuby: "[古民家]{こみんか}を [解体]{かいたい}する [工事業者]{こうじぎょうしゃ}の [不足]{ぶそく}"
							},
							{
								id: "D",
								textRuby: "[移住者]{いじゅうしゃ}の [年齢]{ねんれい}[制限]{せいげん}"
							}
						],
						correctOptionId: "B",
						explanationVi: "Ủy viên nữ ghi nhận trợ cấp là hữu ích (loại A), nhưng chỉ ra nút thắt cốt lõi là chủ nhà còn do dự lo ngại khi cho người lạ thuê khiến nguồn nhà không ra thị trường -> cần hỗ trợ trung gian giảm **rào cản tâm lý của chủ sở hữu** trước tiên (先決 - B).",
						points: 20,
						relatedEntryIds: ["vocab:ちゅうちょ"]
					},
					{
						id: "n1f-q13",
						number: 13,
						skillType: "choukai",
						transcriptRuby: "シンポジウムで [研究者]{けんきゅうしゃ}が [自動]{じどう}[翻訳]{ほんやく}と [通訳者]{つうやくしゃ}の [役割]{やくわり}について [講演]{こうえん}して います。[研究者]{けんきゅうしゃ}の [見解]{けんかい}に [合]{あ}っているものは どれですか。\n[研究者]{けんきゅうしゃ}：ＡＩ[翻訳]{ほんやく}の [精度]{せいど}が [飛躍的]{ひやくてき}に [高]{たか}まった [結果]{けっか}、[定型]{ていけい}[文書]{ぶんしょ}の [処理]{しょり}や [逐語的]{ちくごてき}な [情報]{じょうほう}[伝達]{でんたつ}は [機械]{きかい}が [担]{にな}う [領域]{りょういき}へと [移行]{いこう}しました。しかし、[国際]{こくさい}[交渉]{こうしょう}の [場]{ば}では、[発言]{はつげん}の [背後]{はいご}にある [文化的]{ぶんかてき}[前提]{ぜんてい}や [微妙]{びみょう}な [妥協点]{だきょうてん}を [汲]{く}み[取]{と}り、[双方]{そうほう}の [摩擦]{まさつ}を [和]{やわ}らげる [調整役]{ちょうせいやく}としての [人間]{にんげん}の [価値]{かち}は、むしろ これまで [以上]{いじょう}に [高]{たか}まっているのです。",
						promptRuby: "[研究者]{けんきゅうしゃ}は [今後]{こんご}の [人間]{にんげん}の [通訳者]{つうやくしゃ}の [役割]{やくわり}について どう [述]{の}べていますか。",
						options: [
							{
								id: "A",
								textRuby: "ＡＩに すべて [代替]{だいたい}され、[必要]{ひつよう}なく なる"
							},
							{
								id: "B",
								textRuby: "[定型]{ていけい}[文書]{ぶんしょ}の [逐語]{ちくご}[翻訳]{ほんやく}に [専念]{せんねん}すべきだ"
							},
							{
								id: "C",
								textRuby: "[文化的]{ぶんかてき}[背景]{はいけい}や [微妙]{びみょう}な [意図]{いと}を [汲]{く}み[取]{と}る [調整役]{ちょうせいやく}としての [価値]{かち}が いっそう [高]{たか}まっている"
							},
							{
								id: "D",
								textRuby: "[交渉]{こうしょう}の [場]{ば}では [機械]{きかい}[翻訳]{ほんやく}の [使用]{しよう}を [全面]{ぜんめん}[禁止]{きんし}すべきだ"
							}
						],
						correctOptionId: "C",
						explanationVi: "Diễn giả phân vai rõ ràng: máy móc đảm nhận văn bản khuôn mẫu và dịch từng chữ (loại B), còn giá trị của con người trong vai trò cầu nối cảm nhận bối cảnh văn hóa và điểm thỏa hiệp tinh tế lại **tăng cao hơn bao giờ hết** (これまで以上に高まっている -> C).",
						points: 20,
						relatedEntryIds: ["vocab:ちょうせい"]
					},
					{
						id: "n1f-q14",
						number: 14,
						skillType: "choukai",
						transcriptRuby: "[企業]{きぎょう}の [役員会]{やくいんかい}で [社長]{しゃちょう}と [開発]{かいはつ}[本部長]{ほんぶちょう}が [新]{しん}サービスの [料金]{りょうきん}[体系]{たいけい}について [話]{はな}して います。[最終的]{さいしゅうてき}に どのような [方針]{ほうしん}で [進]{すす}める ことに なりましたか。\n[開発本部長]{かいはつほんぶちょう}：[初期]{しょき}[導入]{どうにゅう}の ハードルを [下]{さ}げる ため、[基本]{きほん}[機能]{きのう}を [三か月]{さんかげつ}[無料]{むりょう}に する A[案]{あん}と、[初月]{しょげつ}から [低価格]{ていかかく}で [課金]{かきん}する B[案]{あん}を [比較]{ひかく}しました。\n[社長]{しゃちょう}：うーん、[三か月]{さんかげつ}[無料]{むりょう}だと [本気度]{ほんきど}の [低]{ひく}い [登録]{とうろく}が [増]{ふ}えて サポート[負荷]{ふか}が [跳]{は}ね[上]{あ}がりかねないな。かといって [初月]{しょげつ}から [有料]{ゆうりょう}では [試]{ため}しにくい。[無料]{むりょう}[期間]{きかん}を [二週間]{にしゅうかん}に [短縮]{たんしゅく}し、その [間]{あいだ}に [導入]{どうにゅう}[効果]{こうか}を [実感]{じっかん}して もらう [折衷案]{せっちゅうあん}で [詳細]{しょうさい}を [詰]{つ}めて くれ。",
						promptRuby: "[社長]{しゃちょう}が [決定]{けってい}した [料金]{りょうきん}[体系]{たいけい}の [方針]{ほうしん}は どれか。",
						options: [
							{
								id: "A",
								textRuby: "[基本]{きほん}[機能]{きのう}を [三か月間]{さんかげつかん}[無料]{むりょう}に する A[案]{あん}"
							},
							{
								id: "B",
								textRuby: "[初月]{しょげつ}から [低価格]{ていかかく}で [課金]{かきん}する B[案]{あん}"
							},
							{
								id: "C",
								textRuby: "[全機能]{ぜんきのう}を [永久]{えいきゅう}[無料]{むりょう}に する [広告]{こうこく}モデル"
							},
							{
								id: "D",
								textRuby: "[無料]{むりょう}[期間]{きかん}を [二週間]{にしゅうかん}に [絞]{しぼ}った [折衷案]{せっちゅうあん}"
							}
						],
						correctOptionId: "D",
						explanationVi: "Cấu trúc N1 chốt phương án dung hòa (折衷案 - せっちゅうあん): Giám đốc bác cả A (miễn phí 3 tháng dễ quá tải hỗ trợ) lẫn B (thu phí ngay tháng đầu khó dùng thử) bằng 「かといって…」 rồi chốt **rút gọn miễn phí xuống 2 tuần** (D).",
						points: 20,
						relatedEntryIds: ["vocab:せっちゅうあん"]
					}
				]
			}
		]
	},
	{
		id: "jft-basic-a2-full-01",
		examType: "JFT_BASIC",
		level: "A2",
		titleVi: "Đề Thi Thử JFT-Basic A2 (Tokutei Ginou) Đầy Đủ — Đề Số 01 (14 Câu · 4 Phần)",
		durationMinutes: 55,
		totalMaxScore: 250,
		passTotalScore: 200,
		sections: [
			{
				id: "jftf-sec-lang",
				titleVi: "Phần 1: Chữ viết, Từ vựng & Hội thoại Đời sống / Nơi làm việc",
				skillCategory: "language_knowledge",
				durationMinutes: 20,
				maxScore: 90,
				minPassScore: 0,
				questions: [
					{
						id: "jftf-q1",
						number: 1,
						skillType: "moji_goi",
						promptRuby: "[駅]{えき}の [改札]{かいさつ}の [近]{ちか}くに 「**非常口**」と [書]{か}いて あります。[何]{なん}の ための ドアですか。",
						options: [
							{
								id: "A",
								textRuby: "Cửa dành riêng cho nhân viên vệ sinh"
							},
							{
								id: "B",
								textRuby: "Cửa vào phòng bán vé tháng"
							},
							{
								id: "C",
								textRuby: "Cửa thoát hiểm khi xảy ra hỏa hoạn hoặc động đất"
							},
							{
								id: "D",
								textRuby: "Cửa gửi hành lý ký gửi tự động"
							}
						],
						correctOptionId: "C",
						explanationVi: "「非常口」(ひじょうぐち — PHI THƯỜNG KHẨU) là **lối thoát hiểm khẩn cấp** — biển báo an toàn bắt buộc phải nhận diện trong đề JFT-Basic A2 và cuộc sống tại Nhật.",
						points: 12,
						relatedEntryIds: ["vocab:ひじょうぐち"]
					},
					{
						id: "jftf-q2",
						number: 2,
						skillType: "moji_goi",
						promptRuby: "[銀行]{ぎんこう}の ＡＴＭの [画面]{がめん}に 「**振込**」と [出]{で}ました。どんな [手続]{てつづ}きですか。",
						options: [
							{
								id: "A",
								textRuby: "Rút tiền mặt tại cây ATM"
							},
							{
								id: "B",
								textRuby: "Chuyển khoản sang tài khoản ngân hàng khác"
							},
							{
								id: "C",
								textRuby: "Đổi mật khẩu thẻ ngân hàng"
							},
							{
								id: "D",
								textRuby: "Kiểm tra số dư tài khoản"
							}
						],
						correctOptionId: "B",
						explanationVi: "「振込」(ふりこみ — CHẤN NHẬP) là **chuyển khoản ngân hàng** (thường dùng khi trả tiền nhà, học phí). Bẫy: rút tiền là お引き出し, kiểm tra số dư là 残高照会.",
						points: 12,
						relatedEntryIds: ["vocab:ふりこみ"]
					},
					{
						id: "jftf-q3",
						number: 3,
						skillType: "moji_goi",
						promptRuby: "[食品]{しょくひん}[工場]{こうじょう}に [入]{はい}る [前]{まえ}に、[石]{せっ}けんで [手]{て}を [洗]{あら}って アルコールで （　　）します。",
						options: [
							{
								id: "A",
								textRuby: "[翻訳]{ほんやく}"
							},
							{
								id: "B",
								textRuby: "[予約]{よやく}"
							},
							{
								id: "C",
								textRuby: "[注文]{ちゅうもん}"
							},
							{
								id: "D",
								textRuby: "[消毒]{しょうどく}"
							}
						],
						correctOptionId: "D",
						explanationVi: "「消毒する」(しょうどく — TIÊU ĐỘC) nghĩa là **khử khuẩn / sát trùng** — thuật ngữ cốt lõi trong ngành chế biến thực phẩm, nhà hàng và điều dưỡng Tokutei Ginou.",
						points: 11,
						relatedEntryIds: ["vocab:しょうどく"]
					},
					{
						id: "jftf-q4",
						number: 4,
						skillType: "moji_goi",
						promptRuby: "[郵便局]{ゆうびんきょく}で ベトナムの [家族]{かぞく}に [荷物]{にもつ}を [送]{おく}りたいです。「[船便]{ふなびん}」と 「[航空便]{こうくうびん}」では、[早]{はや}く [着]{つ}くのは どちらですか。",
						options: [
							{
								id: "A",
								textRuby: "[船便]{ふなびん}"
							},
							{
								id: "B",
								textRuby: "[航空便]{こうくうびん}"
							},
							{
								id: "C",
								textRuby: "どちらも [同]{おな}じ [日数]{にっすう}"
							},
							{
								id: "D",
								textRuby: "[普通]{ふつう}は [届]{とど}かない"
							}
						],
						correctOptionId: "B",
						explanationVi: "「航空便」(こうくうびん — HÀNG KHÔNG TIỆN) là gửi đường hàng không (nhanh hơn nhiều), còn 「船便」(ふなびん) là gửi đường tàu biển (rẻ nhưng mất nhiều tuần).",
						points: 11,
						relatedEntryIds: ["vocab:こうくうびん"]
					},
					{
						id: "jftf-q5",
						number: 5,
						skillType: "bunpou",
						promptRuby: "Ａ：「すみません、[市役所]{しやくしょ}へ [行]{い}きたいんですが、この バスで [行]{い}けますか。」\nＢ：「いいえ、この バスは [市役所]{しやくしょ}には （　　）。[次]{つぎ}の 3[番]{ばん}の バスに [乗]{の}ってください。」",
						options: [
							{
								id: "A",
								textRuby: "[止]{と}まりません"
							},
							{
								id: "B",
								textRuby: "[止]{と}まります"
							},
							{
								id: "C",
								textRuby: "[乗]{の}りましょう"
							},
							{
								id: "D",
								textRuby: "[降]{お}りてください"
							}
						],
						correctOptionId: "A",
						explanationVi: "Người B trả lời phủ định 「いいえ、…」 và hướng dẫn lên chuyến số 3 kế tiếp -> tuyến xe buýt này **không dừng** ở tòa thị chính (止まりません).",
						points: 11,
						relatedEntryIds: ["vocab:とまる"]
					},
					{
						id: "jftf-q6",
						number: 6,
						skillType: "bunpou",
						promptRuby: "[寮]{りょう}の [洗濯機]{せんたくき}が [動]{うご}きません。[管理人]{かんりにん}さんに どう [伝]{つた}えますか。",
						options: [
							{
								id: "A",
								textRuby: "すみません、[洗濯機]{せんたくき}は いりません。"
							},
							{
								id: "B",
								textRuby: "すみません、[洗濯機]{せんたくき}を [買]{か}って あげました。"
							},
							{
								id: "C",
								textRuby: "すみません、[洗濯機]{せんたくき}が とても [上手]{じょうず}ですね。"
							},
							{
								id: "D",
								textRuby: "すみません、2[階]{かい}の [洗濯機]{せんたくき}が [壊]{こわ}れている みたいなんですが。"
							}
						],
						correctOptionId: "D",
						explanationVi: "Cách báo sự cố thiết bị tự nhiên chuẩn đời sống Nhật A2: 「〜が壊れているみたいなんですが」 (Xin lỗi, máy giặt tầng 2 hình như đang bị hỏng ạ).",
						points: 11,
						relatedEntryIds: ["grammar:みたいだ"]
					},
					{
						id: "jftf-q7",
						number: 7,
						skillType: "bunpou",
						promptRuby: "[仕事]{しごと}の [手順]{てじゅん}が わからなくなった とき、[先輩]{せんぱい}に ていねいに [聞]{き}く [言い方]{いいかた}は どれですか。",
						options: [
							{
								id: "A",
								textRuby: "[早]{はや}く [教]{おし}えろよ。"
							},
							{
								id: "B",
								textRuby: "すみません、ここの やり[方]{かた}を もう[一度]{いちど} [教]{おし}えて いただけますか。"
							},
							{
								id: "C",
								textRuby: "やり[方]{かた}を [教]{おし}えて あげましょうか。"
							},
							{
								id: "D",
								textRuby: "もう [全部]{ぜんぶ} [分]{わ}かりましたから [大丈夫]{だいじょうぶ}です。"
							}
						],
						correctOptionId: "B",
						explanationVi: "Nhờ tiền bối chỉ lại cách làm lịch sự nơi công sở dùng **〜ていただけますか** (Anh/chị có thể vui lòng chỉ lại giúp em cách làm chỗ này một lần nữa không ạ?). Bẫy A bất lịch sự, C là 'để em chỉ cho anh/chị nhé'.",
						points: 11,
						relatedEntryIds: ["grammar:ていただけますか"]
					},
					{
						id: "jftf-q8",
						number: 8,
						skillType: "bunpou",
						promptRuby: "[薬局]{やっきょく}で：「この [薬]{くすり}を [飲]{の}んだ あとは、[眠]{ねむ}く なる ことが ありますから、[車]{くるま}を （　　）ください。」",
						options: [
							{
								id: "A",
								textRuby: "[運転]{うんてん}して"
							},
							{
								id: "B",
								textRuby: "[運転]{うんてん}してから"
							},
							{
								id: "C",
								textRuby: "[運転]{うんてん}しても"
							},
							{
								id: "D",
								textRuby: "[運転]{うんてん}しないで"
							}
						],
						correctOptionId: "D",
						explanationVi: "Sau khi uống thuốc có thể bị buồn ngủ (眠くなることがありますから) -> lời nhắc an toàn bắt buộc là **V-ないでください** (xin đừng lái xe).",
						points: 11,
						relatedEntryIds: ["grammar:ないでください"]
					}
				]
			},
			{
				id: "jftf-sec-read",
				titleVi: "Phần 2: Đọc hiểu Thông báo Đời sống & Nơi làm việc",
				skillCategory: "reading",
				durationMinutes: 15,
				maxScore: 80,
				minPassScore: 0,
				questions: [
					{
						id: "jftf-q9",
						number: 9,
						skillType: "dokkai",
						passageRuby: "【さくら[内科]{ないか}クリニック [診療時間]{しんりょうじかん}のご案内】\n・[月]{げつ}〜[金]{きん}：[午前]{ごぜん} 9:00〜12:30 ／ [午後]{ごご} 14:30〜18:00\n・[土曜日]{どようび}：[午前]{ごぜん} 9:00〜13:00（[午後]{ごご}は [休診]{きゅうしん}）\n・[休診日]{きゅうしんび}：[日曜日]{にちようび}・[祝日]{しゅくじつ}・[水曜日]{すいようび}の [午後]{ごご}\n※[初]{はじ}めて [来]{く}る [人]{ひと}は [受付]{うけつけ}[終了]{しゅうりょう}の 30[分前]{ぷんまえ}までに [保険証]{ほけんしょう}を [持]{も}って [来]{き}てください。",
						promptRuby: "[初]{はじ}めて この クリニックへ [行]{い}く [人]{ひと}が、[土曜日]{どようび}に [診察]{しんさつ}を [受]{う}けたい [場合]{ばあい}、[何時]{なんじ}までに [行]{い}けば いいですか。",
						options: [
							{
								id: "A",
								textRuby: "[土曜日]{どようび}の 12:30 まで"
							},
							{
								id: "B",
								textRuby: "[土曜日]{どようび}の 13:00 まで"
							},
							{
								id: "C",
								textRuby: "[土曜日]{どようび}の 17:30 まで"
							},
							{
								id: "D",
								textRuby: "[土曜日]{どようび}は [一日中]{いちにちじゅう} [休診]{きゅうしん}"
							}
						],
						correctOptionId: "A",
						explanationVi: "Thứ Bảy khám từ 9:00 đến 13:00 (chiều nghỉ). Dòng lưu ý ※ ghi rõ: người đến khám lần đầu cần tới **trước giờ kết thúc tiếp nhận 30 phút** -> 13:00 trừ 30 phút = **12:30** (A). Bẫy B quên trừ 30 phút!",
						points: 27,
						relatedEntryIds: ["vocab:ほけんしょう"]
					},
					{
						id: "jftf-q10",
						number: 10,
						skillType: "dokkai",
						passageRuby: "【[社員寮]{しゃいんりょう} [防災]{ぼうさい}[訓練]{くんれん}の お[知]{し}らせ】\n[今月]{こんげつ}20[日]{か}（[土]{ど}）の [朝]{あさ} 9[時]{じ}[半]{はん}から 10[時]{じ}[半]{はん}まで、[寮]{りょう}の [全員]{ぜんいん}で [地震]{じしん}の [避難]{ひなん}[訓練]{くんれん}を [行]{おこな}います。\n・[集合]{しゅうごう}[場所]{ばしょ}：[寮]{りょう}の [前]{まえ}の [駐車場]{ちゅうしゃじょう}\n・[服装]{ふくそう}：[動]{うご}きやすい [服]{ふく}と [運動靴]{うんどうぐつ}（サンダルは [危]{あぶ}ないので [禁止]{きんし}）\n※[仕事]{しごと}の シフトで [参加]{さんか}できない [人]{ひと}は、18[日]{にち}までに [管理人室]{かんりにんしつ}へ [連絡]{れんらく}して ください。",
						promptRuby: "[防災]{ぼうさい}[訓練]{くんれん}に [参加]{さんか}する [人]{ひと}が [守]{まも}らなければならない ことは どれですか。",
						options: [
							{
								id: "A",
								textRuby: "サンダルを [履]{は}いて [駐車場]{ちゅうしゃじょう}へ [集]{あつ}まる"
							},
							{
								id: "B",
								textRuby: "[動]{うご}きやすい [服]{ふく}と [運動靴]{うんどうぐつ}で [寮]{りょう}の [前]{まえ}の [駐車場]{ちゅうしゃじょう}へ [集]{あつ}まる"
							},
							{
								id: "C",
								textRuby: "[参加]{さんか}する [人]{ひと}も 18[日]{にち}までに [管理人室]{かんりにんしつ}へ [電話]{でんわ}する"
							},
							{
								id: "D",
								textRuby: "[夜]{よる} 9[時]{じ}[半]{はん}から [部屋]{へや}の [中]{なか}で [待]{ま}つ"
							}
						],
						correctOptionId: "B",
						explanationVi: "Thông báo nêu rõ: tập trung lúc 9:30 sáng tại bãi đỗ xe trước ký túc xá, mặc đồ dễ vận động và **giày thể thao** (cấm đi dép lê サンダル -> loại A). Chỉ người bận ca làm không dự được mới cần báo phòng quản lý trước ngày 18 (loại C).",
						points: 27,
						relatedEntryIds: ["vocab:ひなん"]
					},
					{
						id: "jftf-q11",
						number: 11,
						skillType: "dokkai",
						passageRuby: "【[工場]{こうじょう}[作業場]{さぎょうば} ルール[確認]{かくにん}】\n1. [作業場]{さぎょうば}に [入]{はい}るときは、ヘルメットと [安全靴]{あんぜんぐつ}を [必]{かなら}ず つけて ください。\n2. [機械]{きかい}の [調子]{ちょうし}が [変]{へん}だと [感]{かん}じたら、[自分]{じぶん}で [直]{なお}そうと せず、すぐ [機械]{きかい}を [止]{と}めて リーダーを [呼]{よ}んで ください。\n3. [休憩時間]{きゅうけいじかん}に [飲み物]{のみもの}を [飲]{の}むときは、[休憩室]{きゅうけいしつ}を [利用]{りよう}して ください（[作業場]{さぎょうば}[内]{ない}は [飲食]{いんしょく}[禁止]{きんし}）。",
						promptRuby: "[機械]{きかい}の [音]{おと}が いつもと [違]{ちが}うとき、まず どう しますか。",
						options: [
							{
								id: "A",
								textRuby: "[自分]{じぶん}で [中]{なか}を [開]{あ}けて [修理]{しゅうり}する"
							},
							{
								id: "B",
								textRuby: "[機械]{きかい}を [動]{うご}かしたまま [休憩室]{きゅうけいしつ}へ [行]{い}く"
							},
							{
								id: "C",
								textRuby: "すぐ [機械]{きかい}を [止]{と}めて リーダーを [呼]{よ}ぶ"
							},
							{
								id: "D",
								textRuby: "[作業]{さぎょう}が [終]{お}わるまで そのまま [使]{つか}い[続]{つづ}ける"
							}
						],
						correctOptionId: "C",
						explanationVi: "Quy tắc số 2 tại phân xưởng cực kỳ quan trọng: Khi thấy máy có dấu hiệu lạ, **không tự ý sửa mà lập tức tắt máy và gọi tổ trưởng** (すぐ機械を止めてリーダーを呼んでください -> C).",
						points: 26,
						relatedEntryIds: ["vocab:あんぜん"]
					}
				]
			},
			{
				id: "jftf-sec-listen",
				titleVi: "Phần 3: Nghe hiểu Giao tiếp Thực tế (Choukai TTS)",
				skillCategory: "listening",
				durationMinutes: 20,
				maxScore: 80,
				minPassScore: 0,
				questions: [
					{
						id: "jftf-q12",
						number: 12,
						skillType: "choukai",
						transcriptRuby: "[薬局]{やっきょく}で [薬剤師]{やくざいし}と ランさんが [話]{はな}して います。ランさんは [白]{しろ}い [薬]{くすり}を いつ [飲]{の}みますか。\n[薬剤師]{やくざいし}：ランさん、お[薬]{くすり}が [二種類]{にしゅるい} [出]{で}て います。[白]{しろ}い [薬]{くすり}は [朝]{あさ}と [夜]{よる}の [食後]{しょくご}に [一錠]{いちじょう}ずつ [飲]{の}んで ください。[赤]{あか}い [薬]{くすり}は [熱]{ねつ}が 38[度]{ど}[以上]{いじょう} [出]{で}たとき だけ [飲]{の}んで ください。\nラン：はい、[白]{しろ}いのは [朝]{あさ}と [夜]{よる}の [食後]{しょくご}ですね。わかりました。",
						promptRuby: "ランさんは [白]{しろ}い [薬]{くすり}を いつ [飲]{の}みますか。",
						options: [
							{
								id: "A",
								textRuby: "[朝]{あさ}と [夜]{よる}の [食後]{しょくご}"
							},
							{
								id: "B",
								textRuby: "[朝]{あさ}・[昼]{ひる}・[夜]{よる}の [食前]{しょくぜん}"
							},
							{
								id: "C",
								textRuby: "[熱]{ねつ}が 38[度]{ど}[以上]{いじょう}の ときだけ"
							},
							{
								id: "D",
								textRuby: "[夜]{よる} [寝]{ね}る [前]{まえ}だけ"
							}
						],
						correctOptionId: "A",
						explanationVi: "Dược sĩ phân biệt rõ 2 loại thuốc: viên trắng uống **sau bữa sáng và bữa tối** (朝と夜の食後 -> A), còn viên đỏ mới uống khi sốt trên 38 độ (bẫy C).",
						points: 27,
						relatedEntryIds: ["vocab:しょくご"]
					},
					{
						id: "jftf-q13",
						number: 13,
						skillType: "choukai",
						transcriptRuby: "[介護]{かいご}[施設]{しせつ}で [先輩]{せんぱい}と ズンさんが [話]{はな}して います。ズンさんは このあと [何]{なに}を しますか。\n[先輩]{せんぱい}：ズンさん、[昼]{ひる}ごはんの [後片付]{あとかたづ}け、ありがとう！\nズン：いいえ！[次]{つぎ}は [食堂]{しょくどう}の [床]{ゆか}を [掃除]{そうじ}しましょうか。\n[先輩]{せんぱい}：あ、[床]{ゆか}の [掃除]{そうじ}は [私]{わたし}が やっておくから、ズンさんは [利用者]{りようしゃ}さんに [午後]{ごご}の お[茶]{ちゃ}を [配]{くば}って くれる？\nズン：はい、わかりました！すぐ [準備]{じゅんび}します。",
						promptRuby: "ズンさんは このあと [何]{なに}を しますか。",
						options: [
							{
								id: "A",
								textRuby: "[昼]{ひる}ごはんの [後片付]{あとかたづ}けを する"
							},
							{
								id: "B",
								textRuby: "[食堂]{しょくどう}の [床]{ゆか}を [掃除]{そうじ}する"
							},
							{
								id: "C",
								textRuby: "[利用者]{りようしゃ}さんに お[茶]{ちゃ}を [配]{くば}る"
							},
							{
								id: "D",
								textRuby: "[休憩室]{きゅうけいしつ}で [休]{やす}む"
							}
						],
						correctOptionId: "C",
						explanationVi: "Dũng đã dọn xong bữa trưa (loại A), định lau sàn nhà ăn nhưng tiền bối nhận làm việc đó (床の掃除は私がやっておくから -> loại B) và nhờ Dũng **rót/phát trà chiều cho các cụ** (C).",
						points: 27,
						relatedEntryIds: ["vocab:かいご"]
					},
					{
						id: "jftf-q14",
						number: 14,
						skillType: "choukai",
						transcriptRuby: "[電話]{でんわ}で アパートの [管理会社]{かんりがいしゃ}の [人]{ひと}と トゥアンさんが [話]{はな}して います。[修理]{しゅうり}の [人]{ひと}は いつ [来]{き}ますか。\nトゥアン：もしもし、302[号室]{ごうしつ}の トゥアンですが、エアコンが [冷]{つめ}たく ならないんです。\n[管理会社]{かんりがいしゃ}：ご[不便]{ふべん}を おかけします。[明日]{あした}の [午後]{ごご}2[時]{じ}は ご[在宅]{ざいたく}ですか。\nトゥアン：すみません、[明日]{あした}は [夕方]{ゆうがた}5[時]{じ}まで [仕事]{しごと}なんです。[明後日]{あさって}の [土曜日]{どようび}の [午前]{ごぜん}10[時]{じ}なら [家]{いえ}に います。\n[管理会社]{かんりがいしゃ}：わかりました。では、[土曜日]{どようび}の [午前]{ごぜん}10[時]{じ}に [修理]{しゅうり}[担当]{たんとう}を [伺]{うかが}わせます。",
						promptRuby: "エアコンの [修理]{しゅうり}の [人]{ひと}は いつ [来]{き}ますか。",
						options: [
							{
								id: "A",
								textRuby: "[明日]{あした}の [午後]{ごご}2[時]{じ}"
							},
							{
								id: "B",
								textRuby: "[明日]{あした}の [夕方]{ゆうがた}5[時]{じ}"
							},
							{
								id: "C",
								textRuby: "[土曜日]{どようび}の [午前]{ごぜん}10[時]{じ}"
							},
							{
								id: "D",
								textRuby: "[日曜日]{にちようび}の [午前]{ごぜん}10[時]{じ}"
							}
						],
						correctOptionId: "C",
						explanationVi: "Công ty quản lý gợi ý 2 giờ chiều mai (bẫy A), nhưng Tuấn đi làm đến 5 giờ chiều (bẫy B) và hẹn **10 giờ sáng thứ Bảy ngày kia** -> nhân viên chốt đúng lịch đó (C).",
						points: 26,
						relatedEntryIds: ["vocab:しゅうり"]
					}
				]
			}
		]
	},
	{
		id: "jlpt-n5-mock-01",
		examType: "JLPT",
		level: "N5",
		titleVi: "Đề Thi Thử JLPT N5 Tiêu Chuẩn — Đề Số 01 (Đủ 3 Kỹ Năng CBT)",
		durationMinutes: 45,
		totalMaxScore: 180,
		passTotalScore: 80,
		sections: [
			{
				id: "n5-sec-lang",
				titleVi: "Phần 1: Kiến thức Ngôn ngữ (Chữ Hán · Từ vựng · Ngữ pháp)",
				skillCategory: "language_knowledge",
				durationMinutes: 15,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: "n5-q1",
						number: 1,
						skillType: "moji_goi",
						promptRuby: "「**学校**」の　よみかたは　どれですか。",
						options: [
							{
								id: "A",
								textRuby: "がっこう"
							},
							{
								id: "B",
								textRuby: "がこう"
							},
							{
								id: "C",
								textRuby: "かっごう"
							},
							{
								id: "D",
								textRuby: "がっこ"
							}
						],
						correctOptionId: "A",
						explanationVi: "「学校」 (HỌC HIỆU - trường học) có biến âm xúc âm っ và trường âm う: đọc chuẩn là **がっこう** (gakkou). Người mới học rất dễ thiếu っ (B) hoặc thiếu う ở cuối (D).",
						points: 15,
						relatedEntryIds: ["vocab-gakkou"]
					},
					{
						id: "n5-q2",
						number: 2,
						skillType: "moji_goi",
						promptRuby: "[毎朝]{まいあさ}　しんぶんを　（　　）から、[会社]{かいしゃ}へ　[行]{い}きます。",
						options: [
							{
								id: "A",
								textRuby: "[飲]{の}んで"
							},
							{
								id: "B",
								textRuby: "[読]{よ}んで"
							},
							{
								id: "C",
								textRuby: "[聞]{き}いて"
							},
							{
								id: "D",
								textRuby: "[登]{のぼ}って"
							}
						],
						correctOptionId: "B",
						explanationVi: "Đi với 「新聞 (しんぶん - tờ báo)」 dùng động từ 「読む (よむ - đọc)」 -> chia thể て để nối với 〜てから (sau khi làm A thì làm B): **読んで**.",
						points: 15,
						relatedEntryIds: ["vocab-yomu"]
					},
					{
						id: "n5-q3",
						number: 3,
						skillType: "bunpou",
						promptRuby: "[明日]{あした}は　[大切]{たいせつ}な　[試験]{しけん}が　ありますから、[早]{はや}く　（　　）ほうが　いいですよ。",
						options: [
							{
								id: "A",
								textRuby: "[寝]{ね}る"
							},
							{
								id: "B",
								textRuby: "[寝]{ね}た"
							},
							{
								id: "C",
								textRuby: "[寝]{ね}て"
							},
							{
								id: "D",
								textRuby: "[寝]{ね}ます"
							}
						],
						correctOptionId: "B",
						explanationVi: "Cấu trúc đưa lời khuyên nên làm gì trong tiếng Nhật dùng động từ chia thể quá khứ **V-た + ほうがいい** (「寝たほうがいい」 = nên đi ngủ sớm).",
						points: 15,
						relatedEntryIds: ["gram-tahougaii"]
					},
					{
						id: "n5-q4",
						number: 4,
						skillType: "bunpou",
						promptRuby: "わたしは　ひらがな（　　）　わかりません。カタカナは　まだ　[難]{むずか}しいです。",
						options: [
							{
								id: "A",
								textRuby: "だけ"
							},
							{
								id: "B",
								textRuby: "しか"
							},
							{
								id: "C",
								textRuby: "ごろ"
							},
							{
								id: "D",
								textRuby: "など"
							}
						],
						correctOptionId: "B",
						explanationVi: "Phía sau có đuôi phủ định 「わかりません」, đồng thời nhấn mạnh mới chỉ biết mỗi Hiragana (chưa biết Katakana), nên bắt buộc chọn **しか** (〜しか〜ない).",
						points: 15,
						relatedEntryIds: ["gram-shika"]
					}
				]
			},
			{
				id: "n5-sec-read",
				titleVi: "Phần 2: Đọc hiểu (Dokkai Split-Pane)",
				skillCategory: "reading",
				durationMinutes: 15,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: "n5-q5",
						number: 5,
						skillType: "dokkai",
						passageRuby: "ミンさんへ\n[今日]{きょう}の　[午後]{ごご}、[図書館]{としょかん}で　[一緒]{いっしょ}に　[日本語]{にほんご}を　[勉強]{べんきょう}しませんか。わたしは　[二時]{にじ}に　[授業]{じゅぎょう}が　[終]{お}わりますから、[二時半]{にじはん}に　[駅]{えき}の　[前]{まえ}で　[待]{ま}っています。[新]{あたら}しい　[辞書]{じしょ}も　[持]{も}って[行]{い}きますね。\nさくらより",
						promptRuby: "さくらさんと　ミンさんは　[何時]{なんじ}に　どこで　[会]{あ}いますか。",
						options: [
							{
								id: "A",
								textRuby: "[二時]{にじ}に　[図書館]{としょかん}の　[中]{なか}"
							},
							{
								id: "B",
								textRuby: "[二時半]{にじはん}に　[駅]{えき}の　[前]{まえ}"
							},
							{
								id: "C",
								textRuby: "[二時]{にじ}に　[学校]{がっこう}の　[前]{まえ}"
							},
							{
								id: "D",
								textRuby: "[二時半]{にじはん}に　[図書館]{としょかん}の　[前]{まえ}"
							}
						],
						correctOptionId: "B",
						explanationVi: "Trong tin nhắn, Sakura viết 2 giờ mới tan học (「二時に授業が終わりますから」) nên sẽ đợi ở **trước nhà ga lúc 2 giờ rưỡi** (「二時半に駅の前で待っています」). Bẫy thường gặp là nhầm mốc 2 giờ hoặc địa điểm thư viện!",
						points: 30,
						relatedEntryIds: ["vocab-benkyou-suru", "vocab-matsu"]
					},
					{
						id: "n5-q6",
						number: 6,
						skillType: "dokkai",
						passageRuby: "わたしは　[先週]{せんしゅう}、[駅]{えき}の　[近]{ちか}くの　[本屋]{ほんや}で　[漢字]{かんじ}の　ノートを　[買]{か}いました。[値段]{ねだん}は　[三百円]{さんびゃくえん}で、とても　[安]{やす}かったです。[今]{いま}は　[毎日]{まいにち}　[十個]{じゅっこ}ずつ　[漢字]{かんじ}を　[書]{か}く　[練習]{れんしゅう}を　しています。",
						promptRuby: "この[人]{ひと}は　[今]{いま}、[毎日]{まいにち}　[何]{なに}を　していますか。",
						options: [
							{
								id: "A",
								textRuby: "[本屋]{ほんや}で　ノートを　[買]{か}っています。"
							},
							{
								id: "B",
								textRuby: "[漢字]{かんじ}を　[書]{か}く　[練習]{れんしゅう}を　しています。"
							},
							{
								id: "C",
								textRuby: "[駅]{えき}の　[近]{ちか}くで　[働]{はたら}いています。"
							},
							{
								id: "D",
								textRuby: "[英語]{えいご}の　[本]{ほん}を　[読]{よ}んでいます。"
							}
						],
						correctOptionId: "B",
						explanationVi: "Câu cuối nêu rõ thói quen hiện tại: 「今は毎日十個ずつ漢字を書く練習をしています」 (Hiện tại mỗi ngày đang luyện viết 10 chữ Hán).",
						points: 30,
						relatedEntryIds: ["vocab-kaku", "vocab-yasui"]
					}
				]
			},
			{
				id: "n5-sec-listen",
				titleVi: "Phần 3: Nghe hiểu (Choukai Web Speech TTS)",
				skillCategory: "listening",
				durationMinutes: 15,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: "n5-q7",
						number: 7,
						skillType: "choukai",
						transcriptRuby: "[女]{おんな}の[人]{ひと}と　[男]{おとこ}の[人]{ひと}が　レストランで　[話]{はな}しています。[男]{おとこ}の[人]{ひと}は　[何]{なに}を　[飲]{の}みますか。\n[女]{おんな}：わたしは　ホットコーヒーに　します。アンさんは　[冷]{つめ}たい　お[茶]{ちゃ}に　しますか。\n[男]{おとこ}：うーん、[今日]{きょう}は　ちょっと　[寒]{さむ}いから、[温]{あたた}かい　お[茶]{ちゃ}を　お[願]{ねが}いします。\n[女]{おんな}：わかりました。じゃあ、そうしましょう。",
						promptRuby: "[男]{おとこ}の[人]{ひと}は　[何]{なに}を　[飲]{の}みますか。",
						options: [
							{
								id: "A",
								textRuby: "ホットコーヒー"
							},
							{
								id: "B",
								textRuby: "[冷]{つめ}たい　お[茶]{ちゃ}"
							},
							{
								id: "C",
								textRuby: "[温]{あたた}かい　お[茶]{ちゃ}"
							},
							{
								id: "D",
								textRuby: "[冷]{つめ}たい　[水]{みず}"
							}
						],
						correctOptionId: "C",
						explanationVi: "Người nữ gợi ý trà lạnh (冷たいお茶), nhưng người nam trả lời vì hôm nay hơi lạnh nên chọn **trà ấm** (「温かいお茶をお願いします」).",
						points: 30,
						relatedEntryIds: ["vocab-nomu"]
					},
					{
						id: "n5-q8",
						number: 8,
						skillType: "choukai",
						transcriptRuby: "[先生]{せんせい}が　[教室]{きょうしつ}で　[学生]{がくせい}に　[話]{はな}しています。[学生]{がくせい}は　[明日]{あした}　[何]{なに}を　[持]{も}って[来]{き}ますか。\n[先生]{せんせい}：みなさん、[明日]{あした}の　テストでは　[辞書]{じしょ}は　[使]{つか}えませんから、かばんに　[入]{い}れないでください。[鉛筆]{えんぴつ}と　[消]{け}しゴムだけ　[机]{つくえ}の　[上]{うえ}に　[出]{だ}してくださいね。",
						promptRuby: "[学生]{がくせい}は　[明日]{あした}の　テストで　[何]{なに}を　[使]{つか}いますか。",
						options: [
							{
								id: "A",
								textRuby: "[辞書]{じしょ}と　[鉛筆]{えんぴつ}"
							},
							{
								id: "B",
								textRuby: "[鉛筆]{えんぴつ}と　[消]{け}しゴム"
							},
							{
								id: "C",
								textRuby: "[教科書]{きょうかしょ}と　ノート"
							},
							{
								id: "D",
								textRuby: "[辞書]{じしょ}だけ"
							}
						],
						correctOptionId: "B",
						explanationVi: "Giáo viên dặn không được dùng từ điển (辞書は使えません), chỉ để **bút chì và tẩy** (鉛筆と消しゴムだけ) lên bàn.",
						points: 30,
						relatedEntryIds: ["gram-dake"]
					}
				]
			}
		]
	},
	{
		id: "jlpt-n4-mock-01",
		examType: "JLPT",
		level: "N4",
		titleVi: "Đề Thi Thử JLPT N4 Thực Chiến — Đề Số 01 (Đủ 3 Kỹ Năng CBT)",
		durationMinutes: 55,
		totalMaxScore: 180,
		passTotalScore: 90,
		sections: [
			{
				id: "n4-sec-lang",
				titleVi: "Phần 1: Kiến thức Ngôn ngữ (Chữ Hán · Từ vựng · Ngữ pháp)",
				skillCategory: "language_knowledge",
				durationMinutes: 20,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: "n4-q1",
						number: 1,
						skillType: "moji_goi",
						promptRuby: "なくした　かぎを　[一時間]{いちじかん}　[探]{さが}して、やっと　かばんの　[中]{なか}で　（　　）。",
						options: [
							{
								id: "A",
								textRuby: "[見]{み}つかりました"
							},
							{
								id: "B",
								textRuby: "[見]{み}せました"
							},
							{
								id: "C",
								textRuby: "[開]{あ}けました"
							},
							{
								id: "D",
								textRuby: "[集]{あつ}めました"
							}
						],
						correctOptionId: "A",
						explanationVi: "Chìa khóa đi với chủ ngữ ẩn / kết quả tự xuất hiện sau khi tìm kiếm (探して): dùng tự động từ **見つかりました** (đã được tìm thấy / tìm ra rồi).",
						points: 15,
						relatedEntryIds: ["vocab-mitsukaru", "vocab-sagasu"]
					},
					{
						id: "n4-q2",
						number: 2,
						skillType: "moji_goi",
						promptRuby: "「**晴天**」の　ただしい　よみかたは　どれですか。",
						options: [
							{
								id: "A",
								textRuby: "せいてん"
							},
							{
								id: "B",
								textRuby: "しょうてん"
							},
							{
								id: "C",
								textRuby: "じょうてん"
							},
							{
								id: "D",
								textRuby: "しんてん"
							}
						],
						correctOptionId: "A",
						explanationVi: "Chữ 「晴」 (TÌNH - nắng quang) thuộc họ Thanh phù 「青」 (THANH -> âm On セイ), ghép với 「天」 (THIÊN -> テン) đọc là **せいてん** (trời nắng đẹp quang đãng).",
						points: 15,
						relatedEntryIds: ["vocab-seiten"]
					},
					{
						id: "n4-q3",
						number: 3,
						skillType: "bunpou",
						promptRuby: "[日本語]{にほんご}の　ニュースが　[少]{すこ}しずつ　[聞]{き}き[取]{と}れる（　　）　なりました。",
						options: [
							{
								id: "A",
								textRuby: "ことに"
							},
							{
								id: "B",
								textRuby: "ように"
							},
							{
								id: "C",
								textRuby: "ために"
							},
							{
								id: "D",
								textRuby: "そうに"
							}
						],
						correctOptionId: "B",
						explanationVi: "「聞き取れる」 là động từ thể khả năng (nghe hiểu được). Diễn tả sự biến đổi năng lực từ chưa làm được sang làm được bắt buộc dùng **V(khả năng) + ようになりました**.",
						points: 15,
						relatedEntryIds: ["gram-youni-naru"]
					},
					{
						id: "n4-q4",
						number: 4,
						skillType: "bunpou",
						promptRuby: "[電車]{でんしゃ}が　[止]{と}まってしまった（　　）、[会議]{かいぎ}に　[十五分]{じゅうごふん}　[遅]{おく}れてしまいました。",
						options: [
							{
								id: "A",
								textRuby: "なら"
							},
							{
								id: "B",
								textRuby: "ので"
							},
							{
								id: "C",
								textRuby: "のに"
							},
							{
								id: "D",
								textRuby: "ために"
							}
						],
						correctOptionId: "B",
						explanationVi: "Trình bày nguyên nhân khách quan dẫn đến việc đến muộn cuộc họp một cách lịch sự, tự nhiên: chọn **ので**.",
						points: 15,
						relatedEntryIds: ["gram-node"]
					}
				]
			},
			{
				id: "n4-sec-read",
				titleVi: "Phần 2: Đọc hiểu (Dokkai Split-Pane)",
				skillCategory: "reading",
				durationMinutes: 20,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: "n4-q5",
						number: 5,
						skillType: "dokkai",
						passageRuby: "【さくら[市民体育館]{しみんたいいくかん}を　[利用]{りよう}する　みなさまへ】\n[来週]{らいしゅう}の　[月曜日]{げつようび}から　[水曜日]{すいようび}まで、[体育館]{たいいくかん}の　[照明]{しょうめい}の　[工事]{こうじ}を　おこないます。そのため、この[三日間]{みっかかん}は　プールと　トレーニング[室]{しつ}を　[使]{つか}うことが　できません。\nなお、[一階]{いっかい}の　[受付]{うけつけ}で　[来月]{らいげつ}の　ヨガ[教室]{きょうしつ}の　[申]{もう}し[込]{こ}みを　することは　できます（[午前九時]{ごぜんくじ}から　[午後五時]{ごごごじ}まで）。[木曜日]{もくようび}からは　いつもどおり　すべての　[部屋]{へや}が　[開]{あ}きます。",
						promptRuby: "[来週]{らいしゅう}の　[火曜日]{かようび}に　この[体育館]{たいいくかん}で　できることは　どれですか。",
						options: [
							{
								id: "A",
								textRuby: "プールで　[泳]{およ}ぐこと"
							},
							{
								id: "B",
								textRuby: "トレーニング[室]{しつ}で　[運動]{うんどう}すること"
							},
							{
								id: "C",
								textRuby: "[来月]{らいげつ}の　ヨガ[教室]{きょうしつ}に　[申]{もう}し[込]{こ}むこと"
							},
							{
								id: "D",
								textRuby: "[夜]{よる}　[八時]{はちじ}に　[受付]{うけつけ}へ　[行]{い}くこと"
							}
						],
						correctOptionId: "C",
						explanationVi: "Thứ Ba tuần sau nằm trong 3 ngày sửa điện (Thứ Hai -> Thứ Tư): hồ bơi và phòng tập đóng cửa, NHƯNG quầy lễ tân tầng 1 vẫn nhận **đăng ký lớp Yoga tháng sau** từ 9h sáng đến 5h chiều!",
						points: 30,
						relatedEntryIds: ["vocab-aku", "gram-toori-ni"]
					},
					{
						id: "n4-q6",
						number: 6,
						skillType: "dokkai",
						passageRuby: "[私]{わたし}は　[以前]{いぜん}、[新]{あたら}しい　[単語]{たんご}を　[覚]{おぼ}えるとき、[目]{め}で　[見]{み}るだけで　[勉強]{べんきょう}していました。しかし、[一週間]{いっしゅうかん}も　すると　すぐ　[忘]{わす}れてしまいました。そこで、[先生]{せんせい}に　[相談]{そうだん}したら、「[声]{こえ}に　[出]{だ}して　[読]{よ}みながら、[短]{みじか}い　[例文]{れいぶん}を　[手]{て}で　[書]{か}くといいですよ」と　[教]{おし}えてくれました。それを　[続]{つづ}けたおかげで、[今]{いま}は　[言葉]{ことば}が　しっかり　[記憶]{きおく}に　[残]{のこ}るようになりました。",
						promptRuby: "[筆者]{ひっしゃ}が　[単語]{たんご}を　[忘]{わす}れなくなった　[理由]{りゆう}は　[何]{なん}ですか。",
						options: [
							{
								id: "A",
								textRuby: "[目]{め}で　[見]{み}るだけの　[時間]{じかん}を　[長]{なが}くしたから"
							},
							{
								id: "B",
								textRuby: "[声]{こえ}に　[出]{だ}して　[読]{よ}みながら　[例文]{れいぶん}を　[手]{て}で　[書]{か}き[続]{つづ}けたから"
							},
							{
								id: "C",
								textRuby: "[一週間]{いっしゅうかん}に　[一回]{いっかい}だけ　まとめて　[勉強]{べんきょう}したから"
							},
							{
								id: "D",
								textRuby: "[難]{むずか}しい　[漢字]{かんじ}の　[勉強]{べんきょう}を　やめたから"
							}
						],
						correctOptionId: "B",
						explanationVi: "Nhờ kiên trì làm theo lời khuyên của thầy giáo: **vừa đọc thành tiếng vừa tự tay viết câu ví dụ ngắn** (「声に出して読みながら、短い例文を手で書く」 -> 「それを続けたおかげで」).",
						points: 30,
						relatedEntryIds: ["vocab-soudan-suru", "gram-okagede"]
					}
				]
			},
			{
				id: "n4-sec-listen",
				titleVi: "Phần 3: Nghe hiểu (Choukai Web Speech TTS)",
				skillCategory: "listening",
				durationMinutes: 15,
				maxScore: 60,
				minPassScore: 19,
				questions: [
					{
						id: "n4-q7",
						number: 7,
						skillType: "choukai",
						transcriptRuby: "[会社]{かいしゃ}で　[男]{おとこ}の[人]{ひと}と　[女]{おんな}の[人]{ひと}が　[話]{はな}しています。[女]{おんな}の[人]{ひと}は　このあと　まず　[何]{なに}を　しますか。\n[男]{おとこ}：トゥアンさん、[午後]{ごご}の　[会議]{かいぎ}の　[資料]{しりょう}は　もう　コピーしましたか。\n[女]{おんな}：はい、[二十部]{にじゅうぶ}　[準備]{じゅんび}してあります。[今]{いま}から　[会議室]{かいぎしつ}の　いすを　[並]{なら}べようと　[思]{おも}っています。\n[男]{おとこ}：ありがとう。あ、その[前]{まえ}に、[田中部長]{たなかぶちょう}に　[時間変更]{じかんへんこう}の　メールを　[送]{おく}っておいてくれますか。\n[女]{おんな}：かしこまりました。すぐ　[送]{おく}ります。",
						promptRuby: "[女]{おんな}の[人]{ひと}は　このあと　**まず**　[何]{なに}を　しますか。",
						options: [
							{
								id: "A",
								textRuby: "[資料]{しりょう}を　[二十部]{にじゅうぶ}　コピーする"
							},
							{
								id: "B",
								textRuby: "[会議室]{かいぎしつ}の　いすを　[並]{なら}べる"
							},
							{
								id: "C",
								textRuby: "[田中部長]{たなかぶちょう}に　メールを　[送]{おく}る"
							},
							{
								id: "D",
								textRuby: "[資料]{しりょう}を　[買]{か}いに　[行]{い}く"
							}
						],
						correctOptionId: "C",
						explanationVi: "Bẫy kinh điển của Choukai N4 ('まず何をしますか' - làm việc gì TRƯỚC TIÊN ngay sau đây): tài liệu đã photo xong rồi (A loại); định đi xếp ghế (B) nhưng người nam nhờ 'その前に' (trước việc đó) hãy **gửi email báo đổi giờ cho Trưởng phòng Tanaka** (C)!",
						points: 30,
						relatedEntryIds: ["vocab-junbi-suru", "gram-tekureru"]
					},
					{
						id: "n4-q8",
						number: 8,
						skillType: "choukai",
						transcriptRuby: "[電話]{でんわ}で　[男]{おとこ}の[学生]{がくせい}が　アルバイト[先]{さき}の　[店長]{てんちょう}と　[話]{はな}しています。[学生]{がくせい}は　どうして　[連絡]{れんらく}しましたか。\n[男]{おとこ}：もしもし、グエンです。おはようございます。[今日]{きょう}は　[夕方]{ゆうがた}[五時]{ごじ}からの　シフトなんですが、[大学]{だいがく}の　ゼミが　[長引]{ながび}きそうで、[三十分]{さんじっぷん}ほど　[遅]{おく}れてしまいそうなんです。[申]{もう}し[訳]{わけ}ありません。\n[店長]{てんちょう}：そうか、わかったよ。[気]{き}をつけて　[来]{き}てね。ちゃんとに　[連絡]{れんらく}してくれて　ありがとう。",
						promptRuby: "[男]{おとこ}の[学生]{がくせい}は　どうして　[店長]{てんちょう}に　[電話]{でんわ}を　かけましたか。",
						options: [
							{
								id: "A",
								textRuby: "[今日]{きょう}の　アルバイトを　[休]{やす}みたいから"
							},
							{
								id: "B",
								textRuby: "アルバイトに　[三十分]{さんじっぷん}ぐらい　[遅]{おく}れそうだから"
							},
							{
								id: "C",
								textRuby: "[五時]{ごじ}より　[早]{はや}く　[店]{みせ}に　[着]{つ}いたから"
							},
							{
								id: "D",
								textRuby: "[来週]{らいしゅう}の　シフトを　[変]{か}えたいから"
							}
						],
						correctOptionId: "B",
						explanationVi: "Sinh viên gọi báo trước vì buổi seminar ở đại học có vẻ kéo dài nên **có khả năng đến chỗ làm thêm muộn khoảng 30 phút** (「三十分ほど遅れてしまいそうなんです」).",
						points: 30,
						relatedEntryIds: ["vocab-renraku-suru", "gram-souda-look"]
					}
				]
			}
		]
	}
];

export type JlptExamFormatTier = 'standard' | 'quick';

export interface JlptExamFormatInfo {
	tier: JlptExamFormatTier;
	questionCount: number;
	badgeLabelVi: string;
}

/**
 * Phân biệt rõ đề đầy đủ / chuẩn rút gọn (>= 6 câu) vs đề kiểm tra nhanh (4 câu).
 */
export function getJlptExamFormatInfo(exam: JlptExam): JlptExamFormatInfo {
	const questionCount = flattenExamQuestions(exam).length;
	if (questionCount >= 10) {
		return {
			tier: 'standard',
			questionCount,
			badgeLabelVi: `Đề chuẩn rút gọn (${questionCount} câu)`
		};
	}
	if (questionCount >= 6) {
		return {
			tier: 'standard',
			questionCount,
			badgeLabelVi: `Đề thực chiến (${questionCount} câu)`
		};
	}
	return {
		tier: 'quick',
		questionCount,
		badgeLabelVi: `Đề nhanh (${questionCount} câu)`
	};
}

const LEVEL_SORT_ORDER: Record<string, number> = {
	N5: 1,
	N4: 2,
	N3: 3,
	N2: 4,
	N1: 5,
	A2: 6
};

/**
 * Sắp xếp đề đầy đủ nhiều câu lên đầu (14 câu -> 8 câu -> 4 câu),
 * giữ thứ tự cấp độ tự nhiên N5 -> N4 -> N3 -> N2 -> N1 -> JFT A2 trong cùng nhóm.
 */
export function sortJlptExamsForDisplay(list: readonly JlptExam[]): JlptExam[] {
	return [...list].sort((a, b) => {
		const countDiff = flattenExamQuestions(b).length - flattenExamQuestions(a).length;
		if (countDiff !== 0) return countDiff;
		const aRank = LEVEL_SORT_ORDER[a.level.toUpperCase()] ?? 99;
		const bRank = LEVEL_SORT_ORDER[b.level.toUpperCase()] ?? 99;
		return aRank - bRank;
	});
}

/**
 * Chọn 1 đề miễn phí đầy đủ nhất cho mỗi cấp độ (N5, N4, N3, N2, N1, JFT-Basic A2)
 * phục vụ soft paywall khi billingEnabled = true.
 */
export function getFreeSampleJlptExamIds(list: readonly JlptExam[]): Set<string> {
	const sorted = sortJlptExamsForDisplay(list);
	const seenBuckets = new Set<string>();
	const freeIds = new Set<string>();
	for (const exam of sorted) {
		const bucket =
			exam.examType === 'JFT_BASIC' ? 'JFT_BASIC' : exam.level.toUpperCase();
		if (!seenBuckets.has(bucket)) {
			seenBuckets.add(bucket);
			freeIds.add(exam.id);
		}
	}
	return freeIds;
}

function shouldPreferLiveJlptApi(): boolean {
	if (isStaticOnlyHost()) return false;
	return (
		getApiOrigin() !== '' ||
		untrack(() => authStore.status !== 'initializing' && authStore.mode === 'cloud_api')
	);
}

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
 * Tải danh sách đề thi qua `buildApiUrl('/api/v1/dict/jlpt')` (ưu tiên API live khi kết nối cloud_api),
 * hợp nhất với kho đề N5–N1 + JFT-Basic A2 cục bộ và sắp xếp đề đầy đủ lên trước.
 */
export async function fetchJlptExams(
	fetchFn: typeof fetch = fetch,
	signal?: AbortSignal
): Promise<JlptExam[]> {
	if (isStaticOnlyHost() && !shouldPreferLiveJlptApi()) {
		return sortJlptExamsForDisplay(FALLBACK_JLPT_EXAMS);
	}

	try {
		const res = await fetchFn(buildApiUrl('/api/v1/dict/jlpt'), {
			method: 'GET',
			headers: { Accept: 'application/json' },
			signal
		});
		if (!res.ok) {
			await res.body?.cancel().catch(() => {});
			return sortJlptExamsForDisplay(FALLBACK_JLPT_EXAMS);
		}
		const json: unknown = await res.json();
		const remoteExams = extractExamsFromJson(json);
		if (!remoteExams || remoteExams.length === 0) {
			return sortJlptExamsForDisplay(FALLBACK_JLPT_EXAMS);
		}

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
		return sortJlptExamsForDisplay(merged);
	} catch {
		return sortJlptExamsForDisplay(FALLBACK_JLPT_EXAMS);
	}
}

async function fetchRemoteJlptExamById(
	examId: string,
	fetchFn: typeof fetch,
	signal?: AbortSignal
): Promise<JlptExam | null> {
	try {
		const res = await fetchFn(
			buildApiUrl(`/api/v1/dict/jlpt/${encodeURIComponent(examId)}`),
			{
				method: 'GET',
				headers: { Accept: 'application/json' },
				signal
			}
		);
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

/**
 * Tải chi tiết cấu trúc đề thi qua `buildApiUrl('/api/v1/dict/jlpt/{id}')`.
 * Khi `cloud_api` sẵn sàng, ưu tiên API live rồi fallback cục bộ nếu mất mạng.
 * Trên static host / local_vault, trả về đề cục bộ 0ms không bắn 404 thừa.
 */
export async function fetchJlptExamById(
	examId: string,
	fetchFn: typeof fetch = fetch,
	signal?: AbortSignal
): Promise<JlptExam | null> {
	const localMatch = FALLBACK_JLPT_EXAMS.find((e) => e.id === examId) ?? null;

	if (shouldPreferLiveJlptApi()) {
		const remote = await fetchRemoteJlptExamById(examId, fetchFn, signal);
		return remote ?? localMatch;
	}

	if (localMatch) {
		return localMatch;
	}

	if (isStaticOnlyHost()) {
		return null;
	}

	return fetchRemoteJlptExamById(examId, fetchFn, signal);
}
