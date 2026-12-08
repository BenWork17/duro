package nlp

import (
	"context"
	"strings"
	"unicode/utf8"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/ikawaha/kagome/v2/tokenizer"
)

// Grammatical class bitmask used by the 4-layer BFS de-inflector to enforce valid
// outer-to-inner morphological transitions without false-positive chains.
type posMask uint32

const (
	maskIchidan posMask = 1 << iota
	maskGodanU
	maskGodanKu
	maskGodanGu
	maskGodanSu
	maskGodanTsu
	maskGodanNu
	maskGodanBu
	maskGodanMu
	maskGodanRu
	maskGodanIku
	maskSuru
	maskKuru
	maskAdjI
	maskAdjIi
	maskAdjNa
	maskSurfaceStart

	maskAllGodan = maskGodanU | maskGodanKu | maskGodanGu | maskGodanSu |
		maskGodanTsu | maskGodanNu | maskGodanBu | maskGodanMu | maskGodanRu | maskGodanIku
	maskAllVerbs = maskIchidan | maskAllGodan | maskSuru | maskKuru
	maskAnyOuter = maskSurfaceStart | maskIchidan | maskAdjI
)

type deinflectRule struct {
	suffix      string
	replacement string
	ruleKey     string
	labelVi     string
	fromMask    posMask
	toMask      posMask
}

// deinflectRules covers 4-layer Japanese verb/adjective auxiliary chains including
// causative-passive, progressive, obligation, excess, desiderative, passive/potential,
// polite, te/ta onbin, and common spoken contractions.
var deinflectRules = buildDeinflectRules()

func buildDeinflectRules() []deinflectRule {
	var r []deinflectRule
	add := func(suf, rep, key, label string, from, to posMask) {
		r = append(r, deinflectRule{
			suffix:      suf,
			replacement: rep,
			ruleKey:     key,
			labelVi:     label,
			fromMask:    from,
			toMask:      to,
		})
	}

	// -------------------------------------------------------------------------
	// Layer A: Outer sentence endings & adj-i-like auxiliaries (ない / たい / やすい / にくい)
	// -------------------------------------------------------------------------
	add("ませんでした", "ます", "polite_past_neg", "Quá khứ phủ định lịch sự (～ませんでした)", maskSurfaceStart, maskIchidan)
	add("ませんでした", "る", "ichidan_masendeshita", "Quá khứ phủ định lịch sự (～ませんでした)", maskSurfaceStart, maskIchidan)
	add("ました", "ます", "polite_past", "Quá khứ lịch sự (～ました)", maskSurfaceStart, maskIchidan)
	add("ません", "ます", "polite_neg", "Phủ định lịch sự (～ません)", maskSurfaceStart, maskIchidan)
	add("ましょう", "ます", "polite_volitional", "Rủ rê lịch sự (～ましょう)", maskSurfaceStart, maskIchidan)

	add("なければなりません", "ない", "must_polite", "Nghĩa vụ bắt buộc (～なければなりません)", maskSurfaceStart, maskAdjI)
	add("なければならない", "ない", "must_plain", "Nghĩa vụ bắt buộc (～なければならない)", maskSurfaceStart, maskAdjI)
	add("なきゃいけない", "ない", "must_colloq_full", "Nghĩa vụ khẩu ngữ (～なきゃいけない)", maskSurfaceStart, maskAdjI)
	add("なくちゃ", "ない", "must_nakucha", "Nghĩa vụ khẩu ngữ (～なくちゃ)", maskSurfaceStart, maskAdjI)
	add("なきゃ", "ない", "must_nakya", "Nghĩa vụ khẩu ngữ (～なきゃ)", maskSurfaceStart, maskAdjI)
	add("なければ", "ない", "neg_cond_ba", "Điều kiện phủ định (～なければ)", maskSurfaceStart, maskAdjI)
	add("なかったら", "ない", "neg_cond_tara", "Điều kiện quá khứ phủ định (～なかったら)", maskSurfaceStart, maskAdjI)

	// Adj-i & auxiliary-i inflections (～ない -> ～なかった, ～たい -> ～たくない -> ～たくなかった, High -> 高かった)
	add("くありませんでした", "い", "adji_polite_past_neg_formal", "Quá khứ phủ định lịch sự (～くありませんでした)", maskSurfaceStart, maskAdjI)
	add("くありません", "い", "adji_polite_neg_formal", "Phủ định lịch sự (～くありません)", maskSurfaceStart, maskAdjI)
	add("くなかったです", "い", "adji_polite_past_neg", "Quá khứ phủ định lịch sự (～くなかったです)", maskSurfaceStart, maskAdjI)
	add("かったです", "い", "adji_polite_past", "Quá khứ lịch sự (～かったです)", maskSurfaceStart, maskAdjI)
	add("くないです", "い", "adji_polite_neg", "Phủ định lịch sự (～くないです)", maskSurfaceStart, maskAdjI)
	add("いです", "い", "adji_polite", "Thể lịch sự tính từ -i (～いです)", maskSurfaceStart, maskAdjI|maskAdjIi)
	add("くなかった", "い", "adji_past_neg", "Quá khứ phủ định (～くなかった)", maskAnyOuter, maskAdjI)
	add("かったら", "い", "adji_cond_tara", "Điều kiện (～かったら)", maskAnyOuter, maskAdjI)
	add("かった", "い", "adji_past", "Quá khứ (～かった)", maskAnyOuter, maskAdjI)
	add("くない", "い", "adji_neg", "Phủ định (～くない)", maskAnyOuter, maskAdjI)
	add("ければ", "い", "adji_cond_ba", "Điều kiện giả định (～ければ)", maskAnyOuter, maskAdjI)
	add("くて", "い", "adji_te", "Thể nối tiếp (～くて)", maskAnyOuter, maskAdjI)
	add("くなる", "い", "adji_become", "Biến đổi trạng thái (～くなる)", maskAnyOuter, maskIchidan|maskGodanRu|maskAdjI)
	add("さそう", "い", "adji_appearance_sa", "Trông có vẻ (～さそう)", maskSurfaceStart, maskAdjI)
	add("そう", "い", "adji_appearance", "Trông có vẻ (～そう)", maskSurfaceStart, maskAdjI)
	add("く", "い", "adji_adverbial", "Phó từ hóa tính từ -i (～く)", maskSurfaceStart, maskAdjI)

	// Special irregular いい / よい stems (よかった -> いい, かっこよかった -> かっこいい)
	add("よくありませんでした", "いい", "ii_polite_past_neg_formal", "Quá khứ phủ định lịch sự của いい", maskSurfaceStart, maskAdjIi|maskAdjI)
	add("よくありません", "いい", "ii_polite_neg_formal", "Phủ định lịch sự của いい", maskSurfaceStart, maskAdjIi|maskAdjI)
	add("よくなかったです", "いい", "ii_polite_past_neg", "Quá khứ phủ định lịch sự của いい (～よくなかったです)", maskSurfaceStart, maskAdjIi|maskAdjI)
	add("よくないです", "いい", "ii_polite_neg", "Phủ định lịch sự của いい (～よくないです)", maskSurfaceStart, maskAdjIi|maskAdjI)
	add("よかった", "いい", "ii_past", "Quá khứ bất quy tắc của いい (～よかった)", maskSurfaceStart, maskAdjIi|maskAdjI)
	add("よかったです", "いい", "ii_polite_past", "Quá khứ lịch sự của いい (～よかったです)", maskSurfaceStart, maskAdjIi|maskAdjI)
	add("よくなかった", "いい", "ii_past_neg", "Quá khứ phủ định của いい (～よくなかった)", maskSurfaceStart, maskAdjIi|maskAdjI)
	add("よくない", "いい", "ii_neg", "Phủ định của いい (～よくない)", maskAnyOuter, maskAdjIi|maskAdjI)
	add("よければ", "いい", "ii_cond_ba", "Điều kiện giả định của いい (～よければ)", maskSurfaceStart, maskAdjIi|maskAdjI)
	add("よかったら", "いい", "ii_cond_tara", "Điều kiện của いい (～よかったら)", maskSurfaceStart, maskAdjIi|maskAdjI)
	add("よくて", "いい", "ii_te", "Thể nối tiếp của いい (～よくて)", maskSurfaceStart, maskAdjIi|maskAdjI)
	add("よくなる", "いい", "ii_become", "Biến đổi trạng thái của いい (～よくなる)", maskAnyOuter, maskAdjIi|maskAdjI)
	add("よさそう", "いい", "ii_appearance", "Trông có vẻ (～よさそう)", maskSurfaceStart, maskAdjIi|maskAdjI)
	add("よすぎる", "いい", "ii_excess", "Quá mức (～よすぎる)", maskAnyOuter, maskAdjIi|maskAdjI)
	add("よく", "いい", "ii_adverbial", "Phó từ hóa của いい (～よく)", maskSurfaceStart, maskAdjIi|maskAdjI)

	// Presumptive endings (～だろう / ～でしょう)
	add("だろう", "", "presumptive_darou", "Thể suy đoán (～だろう)", maskSurfaceStart, maskAdjI|maskAdjIi|maskAdjNa|maskAllVerbs)
	add("でしょう", "", "presumptive_deshou", "Thể suy đoán lịch sự (～でしょう)", maskSurfaceStart, maskAdjI|maskAdjIi|maskAdjNa|maskAllVerbs)

	// Adj-na endings
	add("じゃありませんでした", "", "adjna_polite_past_neg", "Quá khứ phủ định lịch sự tính từ -na (～じゃありませんでした)", maskSurfaceStart, maskAdjNa)
	add("ではありませんでした", "", "adjna_polite_past_neg_formal", "Quá khứ phủ định lịch sự tính từ -na (～ではありませんでした)", maskSurfaceStart, maskAdjNa)
	add("ではありません", "", "adjna_polite_neg_formal", "Phủ định lịch sự tính từ -na (～ではありません)", maskSurfaceStart, maskAdjNa)
	add("じゃありません", "", "adjna_polite_neg", "Phủ định lịch sự tính từ -na (～じゃありません)", maskSurfaceStart, maskAdjNa)
	add("じゃなかったです", "", "adjna_past_neg_polite", "Quá khứ phủ định lịch sự tính từ -na (～じゃなかったです)", maskSurfaceStart, maskAdjNa)
	add("じゃないです", "", "adjna_neg_polite", "Phủ định lịch sự tính từ -na (～じゃないです)", maskSurfaceStart, maskAdjNa)
	add("じゃなかった", "", "adjna_past_neg", "Quá khứ phủ định tính từ -na (～じゃなかった)", maskSurfaceStart, maskAdjNa)
	add("ではなかった", "", "adjna_past_neg_formal", "Quá khứ phủ định tính từ -na (～ではなかった)", maskSurfaceStart, maskAdjNa)
	add("じゃない", "", "adjna_neg", "Phủ định tính từ -na (～じゃない)", maskSurfaceStart, maskAdjNa)
	add("ではない", "", "adjna_neg_formal", "Phủ định tính từ -na (～ではない)", maskSurfaceStart, maskAdjNa)
	add("だったら", "", "adjna_cond_tara", "Điều kiện tính từ -na (～だったら)", maskSurfaceStart, maskAdjNa)
	add("だった", "", "adjna_past", "Quá khứ tính từ -na (～だった)", maskSurfaceStart, maskAdjNa)
	add("でした", "", "adjna_polite_past", "Quá khứ lịch sự tính từ -na (～でした)", maskSurfaceStart, maskAdjNa)
	add("です", "", "adjna_polite", "Thể lịch sự tính từ -na (～です)", maskSurfaceStart, maskAdjNa)
	add("になる", "", "adjna_become", "Biến đổi trạng thái tính từ -na (～になる)", maskAnyOuter, maskAdjNa)
	add("ならば", "", "adjna_cond_naraba", "Điều kiện giả định tính từ -na (～ならば)", maskSurfaceStart, maskAdjNa)
	add("なら", "", "adjna_cond_ba", "Điều kiện giả định tính từ -na (～なら)", maskSurfaceStart, maskAdjNa)
	add("そう", "", "adjna_appearance", "Trông có vẻ tính từ -na (～そう)", maskSurfaceStart, maskAdjNa)
	add("だ", "", "adjna_dict", "Thể từ điển tính từ -na (～だ)", maskSurfaceStart, maskAdjNa)
	add("な", "", "adjna_attributive", "Định ngữ tính từ -na (～な)", maskSurfaceStart, maskAdjNa)
	add("に", "", "adjna_adverbial", "Phó từ hóa tính từ -na (～に)", maskSurfaceStart, maskAdjNa)
	add("で", "", "adjna_te", "Thể nối tiếp tính từ -na (～で)", maskSurfaceStart, maskAdjNa)

	// -------------------------------------------------------------------------
	// Layer B: Progressive, Completion, Preparation & Colloquial Te-auxiliaries
	// (Reduces ～ている / ～てしまう / ～ておく directly to ～て / ～で so Te-onbin rules finish cleanly)
	// -------------------------------------------------------------------------
	add("ています", "て", "te_imasu", "Tiếp diễn lịch sự (～ています)", maskAnyOuter, maskIchidan)
	add("でいます", "で", "de_imasu", "Tiếp diễn lịch sự (～でいます)", maskAnyOuter, maskIchidan)
	add("ている", "て", "te_iru", "Tiếp diễn / Trạng thái (～ている)", maskAnyOuter, maskIchidan)
	add("でいる", "で", "de_iru", "Tiếp diễn / Trạng thái (～でいる)", maskAnyOuter, maskIchidan)
	add("ていない", "て", "te_inai", "Phủ định tiếp diễn (～ていない)", maskAnyOuter, maskIchidan)
	add("でいない", "で", "de_inai", "Phủ định tiếp diễn (～でいない)", maskAnyOuter, maskIchidan)
	add("ていた", "て", "te_ita", "Quá khứ tiếp diễn (～ていた)", maskAnyOuter, maskIchidan)
	add("でいた", "で", "de_ita", "Quá khứ tiếp diễn (～でいた)", maskAnyOuter, maskIchidan)
	add("てる", "て", "teru_colloq", "Tiếp diễn rút gọn khẩu ngữ (～てる)", maskAnyOuter, maskIchidan)
	add("でる", "で", "deru_colloq", "Tiếp diễn rút gọn khẩu ngữ (～でる)", maskAnyOuter, maskIchidan)
	add("てた", "て", "teta_colloq", "Quá khứ tiếp diễn rút gọn (～てた)", maskAnyOuter, maskIchidan)
	add("でた", "で", "deta_colloq", "Quá khứ tiếp diễn rút gọn (～でた)", maskAnyOuter, maskIchidan)

	add("てしまう", "て", "te_shimau", "Hoàn tất / Lỡ làm (～てしまう)", maskAnyOuter, maskIchidan)
	add("でしまう", "で", "de_shimau", "Hoàn tất / Lỡ làm (～でしまう)", maskAnyOuter, maskIchidan)
	add("てしまった", "て", "te_shimatta", "Đã hoàn tất / Lỡ làm (～てしまった)", maskAnyOuter, maskIchidan)
	add("でしまった", "で", "de_shimatta", "Đã hoàn tất / Lỡ làm (～でしまった)", maskAnyOuter, maskIchidan)
	add("ちゃった", "て", "chatta_colloq", "Khẩu ngữ rút gọn của ～てしまった (～ちゃった)", maskSurfaceStart, maskIchidan)
	add("じゃった", "で", "jatta_colloq", "Khẩu ngữ rút gọn của ～でしまった (～じゃった)", maskSurfaceStart, maskIchidan)
	add("ちゃう", "て", "chau_colloq", "Khẩu ngữ rút gọn của ～てしまう (～ちゃう)", maskAnyOuter, maskIchidan)
	add("じゃう", "で", "jau_colloq", "Khẩu ngữ rút gọn của ～でしまう (～じゃう)", maskAnyOuter, maskIchidan)
	add("ておく", "て", "te_oku", "Làm sẵn trước (～ておく)", maskAnyOuter, maskIchidan)
	add("でおく", "で", "de_oku", "Làm sẵn trước (～でおく)", maskAnyOuter, maskIchidan)
	add("とく", "て", "toku_colloq", "Khẩu ngữ rút gọn của ～ておく (～とく)", maskAnyOuter, maskIchidan)
	add("てみる", "て", "te_miru", "Thử làm (～てみる)", maskAnyOuter, maskIchidan)
	add("でみる", "で", "de_miru", "Thử làm (～でみる)", maskAnyOuter, maskIchidan)
	add("てください", "て", "te_kudasai", "Yêu cầu lịch sự (～てください)", maskSurfaceStart, maskIchidan)
	add("でください", "で", "de_kudasai", "Yêu cầu lịch sự (～でください)", maskSurfaceStart, maskIchidan)

	// -------------------------------------------------------------------------
	// Layer C: Ichidan & Auxiliary Verb Stems (～られる, ～させる, ～させられる, ～すぎる, ～たい, ～ない, ～ます)
	// Note: Ichidan auxiliaries (られる, させる, させられる, すぎる) conjugate like Ichidan verbs!
	// -------------------------------------------------------------------------
	// Ichidan basic inflections (also peel outerた/て/ない/ます off Ichidan auxiliaries!)
	add("ない", "る", "ichidan_neg", "Phủ định (～ない)", maskAnyOuter, maskIchidan)
	add("ます", "る", "ichidan_polite", "Thể lịch sự (～ます)", maskAnyOuter, maskIchidan)
	add("たい", "る", "ichidan_tai", "Mong muốn (～たい)", maskAnyOuter, maskIchidan)
	add("すぎる", "る", "ichidan_sugiru", "Quá mức (～すぎる)", maskAnyOuter, maskIchidan)
	add("すぎ", "る", "ichidan_sugi", "Quá mức (～すぎ)", maskAnyOuter, maskIchidan)
	add("た", "る", "ichidan_past", "Quá khứ (～た)", maskAnyOuter, maskIchidan)
	add("て", "る", "ichidan_te", "Thể nối tiếp (～て)", maskAnyOuter, maskIchidan)
	add("たら", "る", "ichidan_tara", "Điều kiện (～たら)", maskAnyOuter, maskIchidan)
	add("れば", "る", "ichidan_ba", "Điều kiện giả định (～れば)", maskAnyOuter, maskIchidan)
	add("よう", "る", "ichidan_volitional", "Ý chí (～よう)", maskSurfaceStart, maskIchidan)
	add("ろ", "る", "ichidan_imperative", "Mệnh lệnh (～ろ)", maskSurfaceStart, maskIchidan)
	add("るな", "る", "verb_prohibitive_ru", "Thể cấm chỉ (～るな)", maskSurfaceStart, maskIchidan|maskGodanRu|maskSuru|maskKuru)

	// Ichidan voice auxiliaries (applied once inner form ends in ～る)
	add("させられる", "る", "ichidan_caus_pass", "Bị động sai khiến (～させられる)", maskAnyOuter, maskIchidan)
	add("られる", "る", "ichidan_pass_pot", "Bị động / Khả năng (～られる)", maskAnyOuter, maskIchidan)
	add("れる", "る", "ichidan_ranuki", "Khả năng rút gọn Ra-nuki (～れる)", maskAnyOuter, maskIchidan)
	add("させる", "る", "ichidan_causative", "Sai khiến (～させる)", maskAnyOuter, maskIchidan)

	// Adjective -すぎる (after すぎた -> すぎる via ichidan_past!)
	add("すぎる", "い", "adji_sugiru", "Quá mức tính từ -i (～すぎる)", maskAnyOuter, maskAdjI)
	add("すぎる", "", "adjna_sugiru", "Quá mức tính từ -na (～すぎる)", maskAnyOuter, maskAdjNa)

	// -------------------------------------------------------------------------
	// Layer D: Suru & Kuru Irregular Verbs
	// -------------------------------------------------------------------------
	add("させられる", "する", "suru_caus_pass", "Bị động sai khiến (する -> させられる)", maskAnyOuter, maskSuru)
	add("される", "する", "suru_passive", "Bị động (する -> される)", maskAnyOuter, maskSuru)
	add("させる", "する", "suru_causative", "Sai khiến (する -> させる)", maskAnyOuter, maskSuru)
	add("できる", "する", "suru_potential", "Khả năng (する -> できる)", maskAnyOuter, maskSuru)
	add("します", "する", "suru_polite", "Lịch sự (する -> します)", maskAnyOuter, maskSuru)
	add("しない", "する", "suru_neg", "Phủ định (する -> しない)", maskAnyOuter, maskSuru)
	add("したい", "する", "suru_tai", "Mong muốn (する -> したい)", maskAnyOuter, maskSuru)
	add("しすぎる", "する", "suru_sugiru", "Quá mức (する -> しすぎる)", maskAnyOuter, maskSuru)
	add("した", "する", "suru_past", "Quá khứ (する -> した)", maskAnyOuter, maskSuru)
	add("して", "する", "suru_te", "Thể nối tiếp (する -> して)", maskAnyOuter, maskSuru)
	add("したら", "する", "suru_tara", "Điều kiện (する -> したら)", maskAnyOuter, maskSuru)
	add("すれば", "する", "suru_ba", "Điều kiện giả định (する -> すれば)", maskAnyOuter, maskSuru)
	add("しよう", "する", "suru_volitional", "Ý chí (する -> しよう)", maskSurfaceStart, maskSuru)
	add("しろ", "する", "suru_imperative", "Mệnh lệnh (する -> しろ)", maskSurfaceStart, maskSuru)

	// Kuru (Kanji 来- and Hiragana こ-/き-/く-)
	for _, pair := range [][2]string{{"来", "来る"}, {"", "くる"}} {
		p, base := pair[0], pair[1]
		kPre := func(hira string) string {
			if p != "" {
				return p
			}
			return hira
		}
		add(kPre("こ")+"させられる", base, "kuru_caus_pass", "Bị động sai khiến của 来る (～こさせられる)", maskAnyOuter, maskKuru)
		add(kPre("こ")+"られる", base, "kuru_pass_pot", "Bị động / Khả năng của 来る (～こられる)", maskAnyOuter, maskKuru)
		add(kPre("こ")+"れる", base, "kuru_ranuki", "Khả năng rút gọn của 来る (～これる)", maskAnyOuter, maskKuru)
		add(kPre("こ")+"させる", base, "kuru_causative", "Sai khiến của 来る (～こさせる)", maskAnyOuter, maskKuru)
		add(kPre("き")+"ます", base, "kuru_polite", "Lịch sự của 来る (～きます)", maskAnyOuter, maskKuru)
		add(kPre("こ")+"ない", base, "kuru_neg", "Phủ định của 来る (～こない)", maskAnyOuter, maskKuru)
		add(kPre("き")+"たい", base, "kuru_tai", "Mong muốn của 来る (～きたい)", maskAnyOuter, maskKuru)
		add(kPre("き")+"すぎる", base, "kuru_sugiru", "Quá mức của 来る (～きすぎる)", maskAnyOuter, maskKuru)
		add(kPre("き")+"た", base, "kuru_past", "Quá khứ của 来る (～きた)", maskAnyOuter, maskKuru)
		add(kPre("き")+"て", base, "kuru_te", "Thể nối tiếp của 来る (～きて)", maskAnyOuter, maskKuru)
		add(kPre("き")+"たら", base, "kuru_tara", "Điều kiện của 来る (～きたら)", maskAnyOuter, maskKuru)
		add(kPre("く")+"れば", base, "kuru_ba", "Điều kiện giả định của 来る (～くれば)", maskAnyOuter, maskKuru)
		add(kPre("こ")+"よう", base, "kuru_volitional", "Ý chí của 来る (～こよう)", maskSurfaceStart, maskKuru)
		add(kPre("こ")+"い", base, "kuru_imperative", "Mệnh lệnh của 来る (～こい)", maskSurfaceStart, maskKuru)
	}

	// -------------------------------------------------------------------------
	// Layer E: Godan All 9 Endings + 行く / 問う / Honorific -aru Exceptions
	// -------------------------------------------------------------------------
	type godanSpec struct {
		base    string
		a, i, e string
		o       string
		te, ta  string
		mask    posMask
	}
	godanSpecs := []godanSpec{
		{"う", "わ", "い", "え", "おう", "って", "った", maskGodanU},
		{"く", "か", "き", "け", "こう", "いて", "いた", maskGodanKu},
		{"ぐ", "が", "ぎ", "げ", "ごう", "いで", "いだ", maskGodanGu},
		{"す", "さ", "し", "せ", "そう", "して", "した", maskGodanSu},
		{"つ", "た", "ち", "て", "とう", "って", "った", maskGodanTsu},
		{"ぬ", "な", "に", "ね", "のう", "んで", "んだ", maskGodanNu},
		{"ぶ", "ば", "び", "べ", "ぼう", "んで", "んだ", maskGodanBu},
		{"む", "ま", "み", "め", "もう", "んで", "んだ", maskGodanMu},
		{"る", "ら", "り", "れ", "ろう", "って", "った", maskGodanRu},
	}

	for _, gs := range godanSpecs {
		add(gs.a+"せられる", gs.base, "godan_caus_pass", "Bị động sai khiến (～"+gs.a+"せられる -> ～"+gs.base+")", maskAnyOuter, gs.mask)
		if gs.base != "す" {
			add(gs.a+"される", gs.base, "godan_caus_pass_short", "Bị động sai khiến rút gọn (～"+gs.a+"される -> ～"+gs.base+")", maskAnyOuter, gs.mask)
		}
		add(gs.a+"れる", gs.base, "godan_passive", "Thể bị động (～"+gs.a+"れる -> ～"+gs.base+")", maskAnyOuter, gs.mask)
		add(gs.a+"せる", gs.base, "godan_causative", "Thể sai khiến (～"+gs.a+"せる -> ～"+gs.base+")", maskAnyOuter, gs.mask)
		add(gs.a+"ない", gs.base, "godan_neg", "Thể phủ định (～"+gs.a+"ない -> ～"+gs.base+")", maskAnyOuter, gs.mask)
		add(gs.i+"ます", gs.base, "godan_polite", "Thể lịch sự (～"+gs.i+"ます -> ～"+gs.base+")", maskAnyOuter, gs.mask)
		add(gs.i+"たい", gs.base, "godan_tai", "Thể mong muốn (～"+gs.i+"たい -> ～"+gs.base+")", maskAnyOuter, gs.mask)
		add(gs.i+"すぎる", gs.base, "godan_sugiru", "Quá mức (～"+gs.i+"すぎる -> ～"+gs.base+")", maskAnyOuter, gs.mask)
		add(gs.e+"る", gs.base, "godan_potential", "Thể khả năng (～"+gs.e+"る -> ～"+gs.base+")", maskAnyOuter, gs.mask)
		add(gs.e+"ば", gs.base, "godan_ba", "Điều kiện giả định (～"+gs.e+"ば -> ～"+gs.base+")", maskAnyOuter, gs.mask)
		add(gs.e, gs.base, "godan_imperative", "Thể mệnh lệnh (～"+gs.e+" -> ～"+gs.base+")", maskSurfaceStart, gs.mask)
		if gs.base != "る" {
			add(gs.base+"な", gs.base, "godan_prohibitive", "Thể cấm chỉ (～"+gs.base+"な -> ～"+gs.base+")", maskSurfaceStart, gs.mask)
		}
		add(gs.o, gs.base, "godan_volitional", "Thể ý chí (～"+gs.o+" -> ～"+gs.base+")", maskSurfaceStart, gs.mask)
		add(gs.te, gs.base, "godan_te", "Thể て biến âm (～"+gs.te+" -> ～"+gs.base+")", maskAnyOuter, gs.mask)
		add(gs.ta+"ら", gs.base, "godan_tara", "Điều kiện (～"+gs.ta+"ら -> ～"+gs.base+")", maskAnyOuter, gs.mask)
		add(gs.ta, gs.base, "godan_past", "Thể quá khứ biến âm (～"+gs.ta+" -> ～"+gs.base+")", maskAnyOuter, gs.mask)
	}

	// Honorific -aru polite / desiderative / imperative stems (くださいます / くださいたい / ください -> くださる)
	add("います", "る", "honorific_aru_polite", "Thể lịch sự kính ngữ nhóm -aru (～います -> ～る)", maskAnyOuter, maskGodanRu)
	add("いたい", "る", "honorific_aru_tai", "Thể mong muốn kính ngữ nhóm -aru (～いたい -> ～る)", maskAnyOuter, maskGodanRu)
	for _, stem := range []string{"くださ", "下さ", "なさ", "いらっしゃ", "おっしゃ", "ござ"} {
		add(stem+"い", stem+"る", "honorific_aru_imperative", "Thể mệnh lệnh kính ngữ nhóm -aru ("+stem+"い -> "+stem+"る)", maskSurfaceStart, maskGodanRu)
	}

	// Special u-onbin exception for 問う / 請う / 乞う / 厭う
	add("うて", "う", "godan_u_onbin_te", "Thể て âm tiện ウ của 問う/請う (～うて -> ～う)", maskAnyOuter, maskGodanU)
	add("うた", "う", "godan_u_onbin_past", "Quá khứ âm tiện ウ của 問う/請う (～うた -> ～う)", maskAnyOuter, maskGodanU)
	add("うたら", "う", "godan_u_onbin_tara", "Điều kiện âm tiện ウ của 問う/請う (～うたら -> ～う)", maskAnyOuter, maskGodanU)

	// Special sokuonbin exception for 行く / いく / ゆく
	for _, pair := range [][2]string{{"行", "行く"}, {"い", "いく"}, {"ゆ", "ゆく"}} {
		stem, base := pair[0], pair[1]
		add(stem+"って", base, "iku_te", "Thể て âm tiện đặc biệt của 行く (行って -> 行く)", maskAnyOuter, maskGodanIku|maskGodanKu)
		add(stem+"った", base, "iku_past", "Quá khứ âm tiện đặc biệt của 行く (行った -> 行く)", maskAnyOuter, maskGodanIku|maskGodanKu)
		add(stem+"ったら", base, "iku_tara", "Điều kiện âm tiện đặc biệt của 行く (行ったら -> 行く)", maskAnyOuter, maskGodanIku|maskGodanKu)
	}

	return r
}

// Deinflector executes a 4-layer breadth-first reverse morphological search validated
// against DictLookup (and optionally Kagome IPADIC as a secondary morphological check).
type Deinflector struct {
	dict DictLookup
	tok  *Tokenizer
}

// NewDeinflector constructs a 4-layer BFS Deinflector.
func NewDeinflector(dict DictLookup, tok *Tokenizer) *Deinflector {
	return &Deinflector{
		dict: dict,
		tok:  tok,
	}
}

type bfsNode struct {
	surface string
	mask    posMask
	depth   int
	steps   []contracts.DeinflectionStep
}

// Deinflect peels up to 4 layers of Japanese auxiliary/inflectional suffixes from query
// and returns the verified base dictionary entry and Vietnamese explanation chain.
func (d *Deinflector) Deinflect(ctx context.Context, query string) *contracts.DeinflectionChain {
	if ctx == nil {
		ctx = context.Background()
	}
	if ctx.Err() != nil {
		return nil
	}
	q := strings.TrimSpace(query)
	if q == "" || utf8.RuneCountInString(q) < 2 || utf8.RuneCountInString(q) > 32 {
		return nil
	}

	// If query is already an exact dictionary headword, no de-inflection banner is needed.
	if d != nil && d.dict != nil {
		if exact, err := d.dict.LookupTerm(ctx, q); err == nil && exact != nil {
			if exact.KanjiHeadword == q || exact.KanaReading == q {
				return nil
			}
		}
	}

	const maxDepth = 4
	queue := make([]bfsNode, 0, 64)
	queue = append(queue, bfsNode{
		surface: q,
		mask:    maskSurfaceStart,
		depth:   0,
	})

	visited := make(map[string]posMask, 64)
	visited[q] = maskSurfaceStart

	type fallbackItem struct {
		candidate string
		toMask    posMask
		steps     []contracts.DeinflectionStep
	}
	var fallbacks []fallbackItem

	for head := 0; head < len(queue); head++ {
		if ctx.Err() != nil {
			return nil
		}
		cur := queue[head]
		if cur.depth >= maxDepth {
			continue
		}

		for _, rule := range deinflectRules {
			if cur.mask&rule.fromMask == 0 {
				continue
			}
			if !strings.HasSuffix(cur.surface, rule.suffix) {
				continue
			}
			stem := cur.surface[:len(cur.surface)-len(rule.suffix)]
			candidate := stem + rule.replacement
			candRunes := utf8.RuneCountInString(candidate)
			if candidate == "" || candidate == cur.surface || (candRunes == 1 && !ContainsKanji(candidate)) {
				continue
			}

			step := contracts.DeinflectionStep{
				FromSurface: cur.surface,
				ToSurface:   candidate,
				RuleKey:     rule.ruleKey,
				RuleLabelVi: rule.labelVi,
			}
			nextSteps := make([]contracts.DeinflectionStep, len(cur.steps)+1)
			copy(nextSteps, cur.steps)
			nextSteps[len(cur.steps)] = step

			// 1. Validate candidate against DictLookup (< 0.05ms, highest confidence + returns DictEntryID)
			if d != nil && d.dict != nil {
				if chain := d.matchDictCandidate(ctx, q, candidate, rule.toMask, nextSteps); chain != nil {
					return chain
				}
			}

			if d != nil && d.tok != nil && len(fallbacks) < 24 {
				fallbacks = append(fallbacks, fallbackItem{
					candidate: candidate,
					toMask:    rule.toMask,
					steps:     nextSteps,
				})
			}

			// Enqueue next BFS state if candidate can be peeled further (e.g. Ichidan/AdjI intermediate stem)
			nextFromMask := rule.toMask & (maskIchidan | maskAdjI)
			if nextFromMask != 0 && cur.depth+1 < maxDepth {
				if prevMask := visited[candidate]; prevMask&nextFromMask != nextFromMask {
					visited[candidate] = prevMask | nextFromMask
					queue = append(queue, bfsNode{
						surface: candidate,
						mask:    nextFromMask,
						depth:   cur.depth + 1,
						steps:   nextSteps,
					})
				}
			}
		}
	}

	// 2. Only run Kagome IPADIC fallback when DictLookup had no match
	if d != nil && d.tok != nil {
		for _, fb := range fallbacks {
			if ctx.Err() != nil {
				return nil
			}
			if chain := d.matchKagomeFallback(q, fb.candidate, fb.toMask, fb.steps); chain != nil {
				return chain
			}
		}
	}

	return nil
}

func (d *Deinflector) matchDictCandidate(
	ctx context.Context,
	originalSurface string,
	candidate string,
	allowedMask posMask,
	steps []contracts.DeinflectionStep,
) *contracts.DeinflectionChain {
	entry, err := d.dict.LookupTerm(ctx, candidate)
	// Also handle suru nouns stored without trailing "する" (e.g. "勉強" with posGroup=="suru" or posTags containing "vs")
	if (err != nil || entry == nil) && allowedMask&maskSuru != 0 && strings.HasSuffix(candidate, "する") {
		nounBase := strings.TrimSuffix(candidate, "する")
		if nounBase != "" {
			if e2, err2 := d.dict.LookupTerm(ctx, nounBase); err2 == nil && e2 != nil && isEntrySuruCapable(e2) {
				entry = e2
			}
		}
	}
	// Handle いい <-> よい / 良い dictionary storage variations
	if (err != nil || entry == nil) && allowedMask&maskAdjIi != 0 && strings.HasSuffix(candidate, "いい") {
		yoi := strings.TrimSuffix(candidate, "いい") + "よい"
		if e2, err2 := d.dict.LookupTerm(ctx, yoi); err2 == nil && e2 != nil {
			entry = e2
		}
	}
	if entry == nil {
		return nil
	}

	if !isEntryCompatibleWithMask(entry, candidate, allowedMask) {
		return nil
	}

	return buildChainResult(
		originalSurface,
		entry.KanjiHeadword,
		entry.KanaReading,
		entry.ID,
		entry.PosGroup,
		steps,
	)
}

func (d *Deinflector) matchKagomeFallback(
	originalSurface string,
	candidate string,
	allowedMask posMask,
	steps []contracts.DeinflectionStep,
) *contracts.DeinflectionChain {
	if d.tok == nil || d.tok.engine == nil {
		return nil
	}
	tks := d.tok.engine.Tokenize(candidate)
	// Allow 1 token (e.g. "食べる", "書く") or 2 tokens for compound Suru verbs ("勉強" + "する")
	if len(tks) == 1 {
		tk := tks[0]
		if tk.Class != tokenizer.KNOWN {
			return nil
		}
		base, _ := tk.BaseForm()
		if base != candidate {
			return nil
		}
		infType, _ := tk.InflectionalType()
		pos := tk.POS()
		pg := inferPosGroupFromIPADIC(base, pos, infType)
		if !isPosGroupCompatibleWithMask(pg, candidate, allowedMask) {
			return nil
		}
		rk, _ := tk.Reading()
		return buildChainResult(originalSurface, base, KatakanaToHiragana(rk), "", pg, steps)
	}
	if len(tks) == 2 && allowedMask&maskSuru != 0 && tks[1].Surface == "する" && tks[0].Class == tokenizer.KNOWN {
		pos0 := tks[0].POS()
		if len(pos0) > 1 && pos0[0] == "名詞" && pos0[1] == "サ変接続" {
			rk0, _ := tks[0].Reading()
			return buildChainResult(
				originalSurface,
				candidate,
				KatakanaToHiragana(rk0)+"する",
				"",
				"suru",
				steps,
			)
		}
	}
	return nil
}

func buildChainResult(
	surface string,
	baseForm string,
	reading string,
	entryID string,
	posGroup string,
	steps []contracts.DeinflectionStep,
) *contracts.DeinflectionChain {
	chainVi := make([]string, 0, len(steps)+1)
	for _, st := range steps {
		chainVi = append(chainVi, st.RuleLabelVi)
	}
	chainVi = append(chainVi, "Nguyên mẫu: "+baseForm)

	return &contracts.DeinflectionChain{
		Surface:         surface,
		MatchedBaseForm: baseForm,
		KanaReading:     reading,
		DictEntryID:     entryID,
		PosGroup:        posGroup,
		ChainVi:         chainVi,
		Steps:           steps,
	}
}

func isEntrySuruCapable(e *contracts.VocabEntry) bool {
	if e == nil {
		return false
	}
	if e.PosGroup == "suru" {
		return true
	}
	for _, t := range e.PosTags {
		tl := strings.ToLower(t)
		if tl == "vs" || strings.HasPrefix(tl, "vs-") {
			return true
		}
	}
	return false
}

func isEntryCompatibleWithMask(e *contracts.VocabEntry, candidate string, mask posMask) bool {
	pg := NormalizePosGroup(e.KanjiHeadword, e.KanaReading, e.PosGroup, strings.Join(e.PosTags, ","))
	if isEntrySuruCapable(e) && mask&maskSuru != 0 {
		return true
	}
	checkWord := e.KanaReading
	if checkWord == "" {
		checkWord = candidate
	}
	return isPosGroupCompatibleWithMask(pg, checkWord, mask)
}

func isPosGroupCompatibleWithMask(pg string, word string, mask posMask) bool {
	switch pg {
	case "ichidan":
		return mask&maskIchidan != 0
	case "suru":
		return mask&maskSuru != 0
	case "kuru":
		return mask&maskKuru != 0
	case "adj-i":
		return mask&(maskAdjI|maskAdjIi) != 0
	case "adj-na":
		return mask&maskAdjNa != 0
	case "godan":
		if mask&maskAllGodan == 0 {
			return false
		}
		_, last := trimLastRune(KatakanaToHiragana(word))
		switch last {
		case 'う':
			return mask&maskGodanU != 0
		case 'く':
			return mask&(maskGodanKu|maskGodanIku) != 0
		case 'ぐ':
			return mask&maskGodanGu != 0
		case 'す':
			return mask&maskGodanSu != 0
		case 'つ':
			return mask&maskGodanTsu != 0
		case 'ぬ':
			return mask&maskGodanNu != 0
		case 'ぶ':
			return mask&maskGodanBu != 0
		case 'む':
			return mask&maskGodanMu != 0
		case 'る':
			return mask&maskGodanRu != 0
		}
	}
	return false
}
