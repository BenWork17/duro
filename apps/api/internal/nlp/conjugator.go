package nlp

import (
	"strings"
	"unicode/utf8"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
)

func splitPosTags(pt string) []string {
	if pt == "" {
		return nil
	}
	parts := strings.FieldsFunc(pt, func(r rune) bool {
		return r == ',' || r == ';' || r == ' ' || r == '\t'
	})
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if t := strings.TrimSpace(p); t != "" {
			out = append(out, t)
		}
	}
	return out
}

func hasPosTag(pt, target string) bool {
	for _, tok := range splitPosTags(pt) {
		if tok == target {
			return true
		}
	}
	return false
}

func hasPosTagPrefix(pt, prefix string) bool {
	for _, tok := range splitPosTags(pt) {
		if tok == prefix || strings.HasPrefix(tok, prefix) {
			return true
		}
	}
	return false
}

// NormalizePosGroup normalizes Duro posGroup or JMdict posTag strings into one of:
// "godan" | "ichidan" | "suru" | "kuru" | "adj-i" | "adj-na" (or "" for non-conjugatable POS).
func NormalizePosGroup(headword, readingHira, posGroup, posTag string) string {
	pg := strings.ToLower(strings.TrimSpace(posGroup))
	pt := strings.ToLower(strings.TrimSpace(posTag))

	switch pg {
	case "godan", "ichidan", "suru", "kuru", "adj-i", "adj-na":
		return pg
	case "v1":
		return "ichidan"
	case "vs", "vs-i", "vs-s":
		return "suru"
	case "vk":
		return "kuru"
	case "adj_i", "i-adj", "adj-ix":
		return "adj-i"
	case "adj_na", "na-adj":
		return "adj-na"
	case "noun", "n", "adverb", "adv", "particle", "prt", "aux", "prenominal",
		"conjunction", "interjection", "prefix", "suffix", "symbol", "whitespace", "other":
		switch {
		case hasPosTag(pt, "vs") || hasPosTagPrefix(pt, "vs-"):
			return "suru"
		case hasPosTag(pt, "adj-na"):
			return "adj-na"
		case hasPosTagPrefix(pt, "adj-i"):
			return "adj-i"
		default:
			return ""
		}
	}
	if strings.HasPrefix(pg, "v5") {
		return "godan"
	}

	switch {
	case hasPosTag(pt, "v1") || hasPosTagPrefix(pt, "v1-"):
		return "ichidan"
	case hasPosTagPrefix(pt, "v5"):
		return "godan"
	case hasPosTag(pt, "vk"):
		return "kuru"
	case hasPosTag(pt, "vs") || hasPosTagPrefix(pt, "vs-"):
		return "suru"
	case hasPosTagPrefix(pt, "adj-i"):
		return "adj-i"
	case hasPosTag(pt, "adj-na"):
		return "adj-na"
	case hasPosTag(pt, "n") || hasPosTag(pt, "adv") || hasPosTag(pt, "prt") ||
		hasPosTag(pt, "conj") || hasPosTag(pt, "int") || hasPosTag(pt, "pn") ||
		hasPosTag(pt, "num") || hasPosTag(pt, "ctr") || hasPosTag(pt, "pref") ||
		hasPosTag(pt, "suf") || hasPosTag(pt, "exp"):
		return ""
	}

	// Heuristic fallback from headword/reading when callers omit explicit posGroup
	hw := strings.TrimSpace(headword)
	rd := KatakanaToHiragana(strings.TrimSpace(readingHira))
	if rd == "" {
		rd = KatakanaToHiragana(hw)
	}
	if hw == "来る" || hw == "くる" || strings.HasSuffix(hw, "来る") {
		return "kuru"
	}
	if strings.HasSuffix(hw, "する") {
		return "suru"
	}
	if strings.HasSuffix(hw, "い") && hw != "嫌い" && hw != "きれい" && hw != "有名" {
		return "adj-i"
	}
	if strings.HasSuffix(rd, "る") {
		return "ichidan"
	}
	return "godan"
}

// Conjugate deterministically generates all 15 canonical conjugation forms for Japanese
// verbs (godan all 9 endings + 行く/ある/問う exceptions, ichidan, suru, kuru) and adjectives
// (adj-i + いい/よい exception, adj-na).
//
// Matches dict.Repository.SetConjugator signature 1:1.
func Conjugate(headword, readingHira, posGroup, posTag string) []contracts.ConjugationForm {
	hw := strings.TrimSpace(headword)
	if hw == "" {
		return nil
	}
	rd := KatakanaToHiragana(strings.TrimSpace(readingHira))
	if rd == "" {
		rd = KatakanaToHiragana(hw)
	}
	group := NormalizePosGroup(hw, rd, posGroup, posTag)

	switch group {
	case "godan":
		return conjugateGodan15(hw, rd, posTag)
	case "ichidan":
		return conjugateIchidan15(hw, rd)
	case "suru":
		return conjugateSuru15(hw, rd)
	case "kuru":
		return conjugateKuru15(hw, rd)
	case "adj-i":
		return conjugateAdjI15(hw, rd)
	case "adj-na":
		return conjugateAdjNa15(hw, rd)
	default:
		return nil
	}
}

func makeForm(key, labelJp, labelVi, surface, readingHira, formulaVi string) contracts.ConjugationForm {
	_, ruby := AlignOkuriganaRuby(surface, readingHira)
	return contracts.ConjugationForm{
		FormKey:      key,
		LabelJp:      labelJp,
		LabelVi:      labelVi,
		Surface:      surface,
		ReadingHira:  readingHira,
		RubyNotation: ruby,
		FormulaVi:    formulaVi,
	}
}

type godanRow struct {
	aKana   string
	iKana   string
	eKana   string
	oKana   string
	teSuf   string
	taSuf   string
	taraSuf string
}

var godanTable = map[rune]godanRow{
	'う': {aKana: "わ", iKana: "い", eKana: "え", oKana: "おう", teSuf: "って", taSuf: "った", taraSuf: "ったら"},
	'く': {aKana: "か", iKana: "き", eKana: "け", oKana: "こう", teSuf: "いて", taSuf: "いた", taraSuf: "いたら"},
	'ぐ': {aKana: "が", iKana: "ぎ", eKana: "げ", oKana: "ごう", teSuf: "いで", taSuf: "いだ", taraSuf: "いだら"},
	'す': {aKana: "さ", iKana: "し", eKana: "せ", oKana: "そう", teSuf: "して", taSuf: "した", taraSuf: "したら"},
	'つ': {aKana: "た", iKana: "ち", eKana: "て", oKana: "とう", teSuf: "って", taSuf: "った", taraSuf: "ったら"},
	'ぬ': {aKana: "な", iKana: "に", eKana: "ね", oKana: "のう", teSuf: "んで", taSuf: "んだ", taraSuf: "んだら"},
	'ぶ': {aKana: "ば", iKana: "び", eKana: "べ", oKana: "ぼう", teSuf: "んで", taSuf: "んだ", taraSuf: "んだら"},
	'む': {aKana: "ま", iKana: "み", eKana: "め", oKana: "もう", teSuf: "んで", taSuf: "んだ", taraSuf: "んだら"},
	'る': {aKana: "ら", iKana: "り", eKana: "れ", oKana: "ろう", teSuf: "って", taSuf: "った", taraSuf: "ったら"},
}

func conjugateGodan15(hw, rd, posTag string) []contracts.ConjugationForm {
	hwStem, lastHw := trimLastRune(hw)
	rdStem, lastRd := trimLastRune(rd)

	ending := lastRd
	if _, ok := godanTable[ending]; !ok {
		ending = lastHw
	}
	row, ok := godanTable[ending]
	if !ok {
		return nil
	}

	// Special sokuonbin exception for 行く (いく / ゆく) and compounds ending in 行く / ていく / でいく (e.g. 持って行く, 連れていく)
	pt := strings.ToLower(strings.TrimSpace(posTag))
	isIku := hasPosTag(pt, "v5k-s") ||
		strings.HasSuffix(hw, "行く") ||
		strings.HasSuffix(hw, "ゆく") ||
		(strings.HasSuffix(hw, "いく") && (hw == "いく" || strings.HasSuffix(hw, "ていく") || strings.HasSuffix(hw, "でいく"))) ||
		((rd == "いく" || rd == "ゆく" || strings.HasSuffix(rd, "ていく") || strings.HasSuffix(rd, "でいく")) && ending == 'く')
	if isIku {
		row.teSuf = "って"
		row.taSuf = "った"
		row.taraSuf = "ったら"
	}

	// Special u-onbin exception for 問う / 請う / 乞う / 厭う (v5u-s) -> 問うて / 問うた / 問うたら
	isUOnbin := hasPosTag(pt, "v5u-s") ||
		hw == "問う" || strings.HasSuffix(hw, "問う") ||
		hw == "請う" || strings.HasSuffix(hw, "請う") ||
		hw == "乞う" || strings.HasSuffix(hw, "乞う") ||
		hw == "厭う" || strings.HasSuffix(hw, "厭う")
	if isUOnbin && ending == 'う' {
		row.teSuf = "うて"
		row.taSuf = "うた"
		row.taraSuf = "うたら"
	}

	// Special negative exception for ある / 有る / 在る (v5r-i) -> ない
	isAru := hasPosTag(pt, "v5r-i") || ((hw == "ある" || hw == "有る" || hw == "在る") && rd == "ある")

	// Special polite/imperative exception for 5 honorific -aru verbs (いらっしゃる, おっしゃる, くださる, なさる, ござる)
	isHonorificAru := hasPosTag(pt, "v5aru") ||
		rd == "いらっしゃる" || rd == "おっしゃる" || rd == "くださる" || rd == "なさる" || rd == "ござる"

	iStemHw := hwStem + row.iKana
	iStemRd := rdStem + row.iKana
	impHw := hwStem + row.eKana
	impRd := rdStem + row.eKana
	if isHonorificAru {
		iStemHw = hwStem + "い"
		iStemRd = rdStem + "い"
		impHw = hwStem + "い"
		impRd = rdStem + "い"
	}

	endStr := string(ending)
	negHw := hwStem + row.aKana + "ない"
	negRd := rdStem + row.aKana + "ない"
	negFormula := "Đổi đuôi -" + endStr + " sang cột -a (" + row.aKana + ") + ない"
	if isAru {
		negHw = "ない"
		negRd = "ない"
		negFormula = "Ngoại lệ bất quy tắc: phủ định của ある là ない (không dùng あらない)"
	}

	causPassHw := hwStem + row.aKana + "せられる"
	causPassRd := rdStem + row.aKana + "せられる"

	return []contracts.ConjugationForm{
		makeForm("dictionary", "辞書形", "Thể từ điển (Nguyên mẫu)", hw, rd, "Nguyên mẫu động từ nhóm I (-"+endStr+")"),
		makeForm("polite", "ます形", "Thể lịch sự (～ます)", iStemHw+"ます", iStemRd+"ます", "Đổi đuôi -"+endStr+" sang cột -i ("+row.iKana+") + ます"),
		makeForm("negative", "ない形", "Thể phủ định (～ない)", negHw, negRd, negFormula),
		makeForm("past", "た形", "Thể quá khứ (～た)", hwStem+row.taSuf, rdStem+row.taSuf, "Biến âm đuôi -"+endStr+" -> "+row.taSuf),
		makeForm("te", "て形", "Thể nối tiếp (～て)", hwStem+row.teSuf, rdStem+row.teSuf, "Biến âm đuôi -"+endStr+" -> "+row.teSuf),
		makeForm("potential", "可能形", "Thể khả năng (Có thể)", hwStem+row.eKana+"る", rdStem+row.eKana+"る", "Đổi đuôi -"+endStr+" sang cột -e ("+row.eKana+") + る"),
		makeForm("passive", "受身形", "Thể bị động (Bị / Được)", hwStem+row.aKana+"れる", rdStem+row.aKana+"れる", "Đổi đuôi -"+endStr+" sang cột -a ("+row.aKana+") + れる"),
		makeForm("causative", "使役形", "Thể sai khiến (Bắt / Cho phép)", hwStem+row.aKana+"せる", rdStem+row.aKana+"せる", "Đổi đuôi -"+endStr+" sang cột -a ("+row.aKana+") + せる"),
		makeForm("causative_passive", "使役受身形", "Thể bị động sai khiến", causPassHw, causPassRd, "Đổi đuôi -"+endStr+" sang cột -a ("+row.aKana+") + せられる"),
		makeForm("volitional", "意向形", "Thể ý chí (Hãy cùng ～)", hwStem+row.oKana, rdStem+row.oKana, "Đổi đuôi -"+endStr+" sang cột -o kéo dài ("+row.oKana+")"),
		makeForm("imperative", "命令形", "Thể mệnh lệnh", impHw, impRd, "Đổi đuôi -"+endStr+" sang cột -e ("+row.eKana+")"),
		makeForm("prohibitive", "禁止形", "Thể cấm chỉ (～な)", hw+"な", rd+"な", "Thể từ điển + な"),
		makeForm("conditional_ba", "ば形", "Thể điều kiện giả định (～ば)", hwStem+row.eKana+"ば", rdStem+row.eKana+"ば", "Đổi đuôi -"+endStr+" sang cột -e ("+row.eKana+") + ば"),
		makeForm("conditional_tara", "たら形", "Thể điều kiện (～たら)", hwStem+row.taraSuf, rdStem+row.taraSuf, "Thể quá khứ (～た/～だ) + ら"),
		makeForm("desiderative", "たい形", "Thể mong muốn (～たい)", iStemHw+"たい", iStemRd+"たい", "Bỏ ます ở thể lịch sự + たい"),
	}
}

func conjugateIchidan15(hw, rd string) []contracts.ConjugationForm {
	hwStem := strings.TrimSuffix(hw, "る")
	rdStem := strings.TrimSuffix(rd, "る")

	return []contracts.ConjugationForm{
		makeForm("dictionary", "辞書形", "Thể từ điển (Nguyên mẫu)", hwStem+"る", rdStem+"る", "Nguyên mẫu động từ nhóm II (-る)"),
		makeForm("polite", "ます形", "Thể lịch sự (～ます)", hwStem+"ます", rdStem+"ます", "Bỏ る + ます"),
		makeForm("negative", "ない形", "Thể phủ định (～ない)", hwStem+"ない", rdStem+"ない", "Bỏ る + ない"),
		makeForm("past", "た形", "Thể quá khứ (～た)", hwStem+"た", rdStem+"た", "Bỏ る + た"),
		makeForm("te", "て形", "Thể nối tiếp (～て)", hwStem+"て", rdStem+"て", "Bỏ る + て"),
		makeForm("potential", "可能形", "Thể khả năng (Có thể)", hwStem+"られる", rdStem+"られる", "Bỏ る + られる"),
		makeForm("passive", "受身形", "Thể bị động (Bị / Được)", hwStem+"られる", rdStem+"られる", "Bỏ る + られる"),
		makeForm("causative", "使役形", "Thể sai khiến (Bắt / Cho phép)", hwStem+"させる", rdStem+"させる", "Bỏ る + させる"),
		makeForm("causative_passive", "使役受身形", "Thể bị động sai khiến", hwStem+"させられる", rdStem+"させられる", "Bỏ る + させられる"),
		makeForm("volitional", "意向形", "Thể ý chí (Hãy cùng ～)", hwStem+"よう", rdStem+"よう", "Bỏ る + よう"),
		makeForm("imperative", "命令形", "Thể mệnh lệnh", hwStem+"ろ", rdStem+"ろ", "Bỏ る + ろ"),
		makeForm("prohibitive", "禁止形", "Thể cấm chỉ (～な)", hwStem+"るな", rdStem+"るな", "Thể từ điển + な"),
		makeForm("conditional_ba", "ば形", "Thể điều kiện giả định (～ば)", hwStem+"れば", rdStem+"れば", "Bỏ る + れば"),
		makeForm("conditional_tara", "たら形", "Thể điều kiện (～たら)", hwStem+"たら", rdStem+"たら", "Bỏ る + たら"),
		makeForm("desiderative", "たい形", "Thể mong muốn (～たい)", hwStem+"たい", rdStem+"たい", "Bỏ る + たい"),
	}
}

func conjugateSuru15(hw, rd string) []contracts.ConjugationForm {
	hwPre := strings.TrimSuffix(hw, "する")
	rdPre := strings.TrimSuffix(rd, "する")

	return []contracts.ConjugationForm{
		makeForm("dictionary", "辞書形", "Thể từ điển (Nguyên mẫu)", hwPre+"する", rdPre+"する", "Danh động từ nhóm III (N + する)"),
		makeForm("polite", "ます形", "Thể lịch sự (～ます)", hwPre+"します", rdPre+"します", "する -> します"),
		makeForm("negative", "ない形", "Thể phủ định (～ない)", hwPre+"しない", rdPre+"しない", "する -> しない"),
		makeForm("past", "た形", "Thể quá khứ (～た)", hwPre+"した", rdPre+"した", "する -> した"),
		makeForm("te", "て形", "Thể nối tiếp (～て)", hwPre+"して", rdPre+"して", "する -> して"),
		makeForm("potential", "可能形", "Thể khả năng (Có thể)", hwPre+"できる", rdPre+"できる", "する -> できる"),
		makeForm("passive", "受身形", "Thể bị động (Bị / Được)", hwPre+"される", rdPre+"される", "する -> される"),
		makeForm("causative", "使役形", "Thể sai khiến (Bắt / Cho phép)", hwPre+"させる", rdPre+"させる", "する -> させる"),
		makeForm("causative_passive", "使役受身形", "Thể bị động sai khiến", hwPre+"させられる", rdPre+"させられる", "する -> させられる"),
		makeForm("volitional", "意向形", "Thể ý chí (Hãy cùng ～)", hwPre+"しよう", rdPre+"しよう", "する -> しよう"),
		makeForm("imperative", "命令形", "Thể mệnh lệnh", hwPre+"しろ", rdPre+"しろ", "する -> しろ"),
		makeForm("prohibitive", "禁止形", "Thể cấm chỉ (～な)", hwPre+"するな", rdPre+"するな", "する + な"),
		makeForm("conditional_ba", "ば形", "Thể điều kiện giả định (～ば)", hwPre+"すれば", rdPre+"すれば", "する -> すれば"),
		makeForm("conditional_tara", "たら形", "Thể điều kiện (～たら)", hwPre+"したら", rdPre+"したら", "する -> したら"),
		makeForm("desiderative", "たい形", "Thể mong muốn (～たい)", hwPre+"したい", rdPre+"したい", "する -> したい"),
	}
}

func conjugateKuru15(hw, rd string) []contracts.ConjugationForm {
	hasKanjiKuru := strings.HasSuffix(hw, "来る")
	var hwPre string
	if hasKanjiKuru {
		hwPre = strings.TrimSuffix(hw, "来る")
	} else {
		hwPre = strings.TrimSuffix(hw, "くる")
	}
	rdPre := strings.TrimSuffix(rd, "くる")

	kSurf := func(kanaStem, suffix string) string {
		if hasKanjiKuru {
			return hwPre + "来" + suffix
		}
		return hwPre + kanaStem + suffix
	}

	return []contracts.ConjugationForm{
		makeForm("dictionary", "辞書形", "Thể từ điển (Nguyên mẫu)", kSurf("く", "る"), rdPre+"くる", "Động từ bất quy tắc nhóm III (来る — くる)"),
		makeForm("polite", "ます形", "Thể lịch sự (～ます)", kSurf("き", "ます"), rdPre+"きます", "くる -> きます (âm き)"),
		makeForm("negative", "ない形", "Thể phủ định (～ない)", kSurf("こ", "ない"), rdPre+"こない", "くる -> こない (âm こ)"),
		makeForm("past", "た形", "Thể quá khứ (～た)", kSurf("き", "た"), rdPre+"きた", "くる -> きた (âm き)"),
		makeForm("te", "て形", "Thể nối tiếp (～て)", kSurf("き", "て"), rdPre+"きて", "くる -> きて (âm き)"),
		makeForm("potential", "可能形", "Thể khả năng (Có thể)", kSurf("こ", "られる"), rdPre+"こられる", "くる -> こられる (âm こ)"),
		makeForm("passive", "受身形", "Thể bị động (Bị / Được)", kSurf("こ", "られる"), rdPre+"こられる", "くる -> こられる (âm こ)"),
		makeForm("causative", "使役形", "Thể sai khiến (Bắt / Cho phép)", kSurf("こ", "させる"), rdPre+"こさせる", "くる -> こさせる (âm こ)"),
		makeForm("causative_passive", "使役受身形", "Thể bị động sai khiến", kSurf("こ", "させられる"), rdPre+"こさせられる", "くる -> こさせられる (âm こ)"),
		makeForm("volitional", "意向形", "Thể ý chí (Hãy cùng ～)", kSurf("こ", "よう"), rdPre+"こよう", "くる -> こよう (âm こ)"),
		makeForm("imperative", "命令形", "Thể mệnh lệnh", kSurf("こ", "い"), rdPre+"こい", "くる -> こい (âm こ)"),
		makeForm("prohibitive", "禁止形", "Thể cấm chỉ (～な)", kSurf("く", "るな"), rdPre+"くるな", "くる + な"),
		makeForm("conditional_ba", "ば形", "Thể điều kiện giả định (～ば)", kSurf("く", "れば"), rdPre+"くれば", "くる -> くれば (âm く)"),
		makeForm("conditional_tara", "たら形", "Thể điều kiện (～たら)", kSurf("き", "たら"), rdPre+"きたら", "くる -> きたら (âm き)"),
		makeForm("desiderative", "たい形", "Thể mong muốn (～たい)", kSurf("き", "たい"), rdPre+"きたい", "くる -> きたい (âm き)"),
	}
}

func isIrregularIiAdjective(hw, rd string) bool {
	if hw == "いい" || hw == "よい" || hw == "良い" {
		return true
	}
	// Reject non-いい adjectives whose stem ends in い (e.g. かわいい / 可愛い -> かわいかった!)
	if strings.HasSuffix(rd, "かわいい") || strings.HasSuffix(hw, "可愛い") {
		return false
	}
	for _, suf := range []string{
		"かっこいい", "カッコいい", "がいい", "もいい", "はいい",
		"ていい", "でいい", "ばいい", "らいい", "といい",
		"ちょうどいい", "気持ちいい", "心地いい", "運がいい", "仲がいい", "頭がいい",
	} {
		if strings.HasSuffix(hw, suf) || strings.HasSuffix(rd, suf) {
			return true
		}
	}
	return strings.HasSuffix(hw, "良い") && (strings.HasSuffix(rd, "いい") || strings.HasSuffix(rd, "よい"))
}

func conjugateAdjI15(hw, rd string) []contracts.ConjugationForm {
	// Irregular いい / よい (and compounds like かっこいい / 頭がいい / 良い)
	var hwStem, rdStem string
	isIi := false

	switch {
	case isIrregularIiAdjective(hw, rd) && strings.HasSuffix(hw, "いい") && strings.HasSuffix(rd, "いい"):
		hwStem = strings.TrimSuffix(hw, "いい") + "よ"
		rdStem = strings.TrimSuffix(rd, "いい") + "よ"
		isIi = true
	case strings.HasSuffix(hw, "良い") && (strings.HasSuffix(rd, "いい") || strings.HasSuffix(rd, "よい")):
		hwStem = strings.TrimSuffix(hw, "い")
		if strings.HasSuffix(rd, "いい") {
			rdStem = strings.TrimSuffix(rd, "いい") + "よ"
		} else {
			rdStem = strings.TrimSuffix(rd, "い")
		}
		isIi = true
	case hw == "よい" || rd == "よい":
		hwStem = strings.TrimSuffix(hw, "い")
		rdStem = strings.TrimSuffix(rd, "い")
		isIi = true
	default:
		hwStem = strings.TrimSuffix(hw, "い")
		rdStem = strings.TrimSuffix(rd, "い")
	}

	souHw := hwStem + "そう"
	souRd := rdStem + "そう"
	if isIi || hw == "ない" || hw == "無い" {
		souHw = hwStem + "さそう"
		souRd = rdStem + "さそう"
	}

	notePrefix := "Bỏ い"
	if isIi {
		notePrefix = "Ngoại lệ いい đổi gốc sang よ"
	}

	return []contracts.ConjugationForm{
		makeForm("dictionary", "辞書形", "Thể từ điển (Nguyên mẫu)", hw, rd, "Tính từ đuôi -i nguyên mẫu"),
		makeForm("polite", "丁寧形", "Thể lịch sự (～です)", hw+"です", rd+"です", "Tính từ -i + です"),
		makeForm("negative", "ない形", "Thể phủ định (～くない)", hwStem+"くない", rdStem+"くない", notePrefix+" + くない"),
		makeForm("polite_negative", "丁寧否定形", "Phủ định lịch sự (～くないです)", hwStem+"くないです", rdStem+"くないです", notePrefix+" + くないです"),
		makeForm("past", "た形", "Thể quá khứ (～かった)", hwStem+"かった", rdStem+"かった", notePrefix+" + かった (không dùng ～でした)"),
		makeForm("polite_past", "丁寧過去形", "Quá khứ lịch sự (～かったです)", hwStem+"かったです", rdStem+"かったです", notePrefix+" + かったです"),
		makeForm("past_negative", "過去否定形", "Quá khứ phủ định (～くなかった)", hwStem+"くなかった", rdStem+"くなかった", notePrefix+" + くなかった"),
		makeForm("te", "て形", "Thể nối tiếp (～くて)", hwStem+"くて", rdStem+"くて", notePrefix+" + くて"),
		makeForm("adverbial", "連用形", "Phó từ hóa (～く)", hwStem+"く", rdStem+"く", notePrefix+" + く (bổ nghĩa cho động từ)"),
		makeForm("become", "変化形", "Trở nên (～くなる)", hwStem+"くなる", rdStem+"くなる", notePrefix+" + くなる"),
		makeForm("conditional_ba", "ば形", "Thể điều kiện giả định (～ければ)", hwStem+"ければ", rdStem+"ければ", notePrefix+" + ければ"),
		makeForm("conditional_tara", "たら形", "Thể điều kiện (～かったら)", hwStem+"かったら", rdStem+"かったら", notePrefix+" + かったら"),
		makeForm("presumptive", "推量形", "Thể suy đoán (～だろう)", hw+"だろう", rd+"だろう", "Tính từ -i + だろう"),
		makeForm("appearance", "様態形", "Trông có vẻ (～そう)", souHw, souRd, notePrefix+" + そう (riêng いい/ない dùng ～さそう)"),
		makeForm("excessive", "過度形", "Quá mức (～すぎる)", hwStem+"すぎる", rdStem+"すぎる", notePrefix+" + すぎる"),
	}
}

func conjugateAdjNa15(hw, rd string) []contracts.ConjugationForm {
	baseHw := strings.TrimSuffix(strings.TrimSuffix(hw, "だ"), "な")
	baseRd := strings.TrimSuffix(strings.TrimSuffix(rd, "だ"), "な")

	return []contracts.ConjugationForm{
		makeForm("dictionary", "辞書形", "Thể từ điển (～だ)", baseHw+"だ", baseRd+"だ", "Tính từ đuôi -na + だ"),
		makeForm("attributive", "連体形", "Định ngữ bổ nghĩa danh từ (～な)", baseHw+"な", baseRd+"な", "Tính từ đuôi -na + な + Danh từ"),
		makeForm("polite", "丁寧形", "Thể lịch sự (～です)", baseHw+"です", baseRd+"です", "Tính từ đuôi -na + です"),
		makeForm("negative", "ない形", "Thể phủ định (～じゃない)", baseHw+"じゃない", baseRd+"じゃない", "Tính từ đuôi -na + じゃない / ではない"),
		makeForm("polite_negative", "丁寧否定形", "Phủ định lịch sự", baseHw+"じゃありません", baseRd+"じゃありません", "Tính từ đuôi -na + じゃありません"),
		makeForm("past", "た形", "Thể quá khứ (～だった)", baseHw+"だった", baseRd+"だった", "Tính từ đuôi -na + だった"),
		makeForm("polite_past", "丁寧過去形", "Quá khứ lịch sự (～でした)", baseHw+"でした", baseRd+"でした", "Tính từ đuôi -na + でした"),
		makeForm("past_negative", "過去否定形", "Quá khứ phủ định", baseHw+"じゃなかった", baseRd+"じゃなかった", "Tính từ đuôi -na + じゃなかった"),
		makeForm("te", "て形", "Thể nối tiếp (～で)", baseHw+"で", baseRd+"で", "Tính từ đuôi -na + で"),
		makeForm("adverbial", "連用形", "Phó từ hóa (～に)", baseHw+"に", baseRd+"に", "Tính từ đuôi -na + に (bổ nghĩa cho động từ)"),
		makeForm("become", "変化形", "Trở nên (～になる)", baseHw+"になる", baseRd+"になる", "Tính từ đuôi -na + になる"),
		makeForm("conditional_ba", "ば形", "Thể điều kiện giả định (～なら)", baseHw+"なら", baseRd+"なら", "Tính từ đuôi -na + なら(ば)"),
		makeForm("conditional_tara", "たら形", "Thể điều kiện (～だったら)", baseHw+"だったら", baseRd+"だったら", "Tính từ đuôi -na + だったら"),
		makeForm("appearance", "様態形", "Trông có vẻ (～そう)", baseHw+"そう", baseRd+"そう", "Tính từ đuôi -na + そう"),
		makeForm("excessive", "過度形", "Quá mức (～すぎる)", baseHw+"すぎる", baseRd+"すぎる", "Tính từ đuôi -na + すぎる"),
	}
}

func trimLastRune(s string) (string, rune) {
	r, size := utf8.DecodeLastRuneInString(s)
	if r == utf8.RuneError && size <= 1 {
		return s, 0
	}
	return s[:len(s)-size], r
}
