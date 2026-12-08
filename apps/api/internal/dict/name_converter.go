package dict

import (
	"strings"
	"unicode"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
)

type nameKataEntry struct {
	kata   string
	romaji string
}

// Exact curated Vietnamese syllable -> standard Japanese Katakana mapping (~185 common family, middle & given names).
// Keyed by folded lowercase Vietnamese syllable (with accented overrides checked first where needed).
var viAccentedSyllableKata = map[string]nameKataEntry{
	"đỗ":    {kata: "ドー", romaji: "doo"},
	"đô":    {kata: "ドー", romaji: "doo"},
	"độ":    {kata: "ドー", romaji: "doo"},
	"dư":    {kata: "ズー", romaji: "zuu"},
	"dự":    {kata: "ズー", romaji: "zuu"},
	"du":    {kata: "ズー", romaji: "zuu"},
	"đức":   {kata: "ドゥック", romaji: "dukku"},
	"dục":   {kata: "ズック", romaji: "zukku"},
	"đạt":   {kata: "ダット", romaji: "datto"},
	"dật":   {kata: "ザット", romaji: "zatto"},
	"đăng":  {kata: "ダン", romaji: "dan"},
	"đặng":  {kata: "ダン", romaji: "dan"},
	"danh":  {kata: "ザイン", romaji: "zain"},
	"đình":  {kata: "ディン", romaji: "din"},
	"đinh":  {kata: "ディン", romaji: "din"},
	"dinh":  {kata: "ジン", romaji: "jin"},
	"dũng":  {kata: "ズン", romaji: "zun"},
	"dung":  {kata: "ズン", romaji: "zun"},
	"đúng":  {kata: "ドゥン", romaji: "dun"},
	"dương": {kata: "ズオン", romaji: "zuon"},
	"đường": {kata: "ドゥオン", romaji: "duon"},
	"đương": {kata: "ドゥオン", romaji: "duon"},
	"đoàn":  {kata: "ドアン", romaji: "doan"},
	"doãn":  {kata: "ゾアン", romaji: "zoan"},
	"đào":   {kata: "ダオ", romaji: "dao"},
	"dao":   {kata: "ザオ", romaji: "zao"},
	"duy":   {kata: "ズイ", romaji: "zui"},
	"duyên": {kata: "ズイエン", romaji: "zuien"},
	"diệu":  {kata: "ジエウ", romaji: "jieu"},
	"điệp":  {kata: "ディエップ", romaji: "dieppu"},
	"điền":  {kata: "ディエン", romaji: "dien"},
	"diễm":  {kata: "ジエム", romaji: "jiemu"},
	"đại":   {kata: "ダイ", romaji: "dai"},
	"đài":   {kata: "ダイ", romaji: "dai"},
	"đàm":   {kata: "ダム", romaji: "damu"},
	"đồng":  {kata: "ドン", romaji: "don"},
	"đông":  {kata: "ドン", romaji: "don"},
}

var viFoldedSyllableKata = map[string]nameKataEntry{
	// Top Vietnamese Surnames (Họ)
	"nguyen": {kata: "グエン", romaji: "guen"},
	"tran":   {kata: "チャン", romaji: "chan"},
	"le":     {kata: "レ", romaji: "re"},
	"pham":   {kata: "ファム", romaji: "famu"},
	"hoang":  {kata: "ホアン", romaji: "hoan"},
	"huynh":  {kata: "フイン", romaji: "fuin"},
	"phan":   {kata: "ファン", romaji: "fan"},
	"vu":     {kata: "ヴー", romaji: "vuu"},
	"vo":     {kata: "ヴォー", romaji: "voo"},
	"dang":   {kata: "ダン", romaji: "dan"},
	"bui":    {kata: "ブイ", romaji: "bui"},
	"do":     {kata: "ドー", romaji: "doo"},
	"ho":     {kata: "ホー", romaji: "hoo"},
	"ngo":    {kata: "ゴー", romaji: "goo"},
	"duong":  {kata: "ズオン", romaji: "zuon"},
	"ly":     {kata: "リー", romaji: "rii"},
	"dinh":   {kata: "ディン", romaji: "din"},
	"truong": {kata: "チュオン", romaji: "chuon"},
	"doan":   {kata: "ドアン", romaji: "doan"},
	"vuong":  {kata: "ヴオン", romaji: "vuon"},
	"trinh":  {kata: "チン", romaji: "chin"},
	"dao":    {kata: "ダオ", romaji: "dao"},
	"cao":    {kata: "カオ", romaji: "kao"},
	"luu":    {kata: "リュウ", romaji: "ryuu"},
	"luong":  {kata: "ルオン", romaji: "ruon"},
	"ta":     {kata: "ター", romaji: "taa"},
	"mai":    {kata: "マイ", romaji: "mai"},
	"ha":     {kata: "ハー", romaji: "haa"},
	"chu":    {kata: "チュー", romaji: "chuu"},
	"chau":   {kata: "チャウ", romaji: "chau"},
	"ton":    {kata: "トン", romaji: "ton"},
	"to":     {kata: "トー", romaji: "too"},
	"tang":   {kata: "タン", romaji: "tan"},
	"thai":   {kata: "タイ", romaji: "tai"},
	"quach":  {kata: "クアック", romaji: "kuakku"},
	"lam":    {kata: "ラム", romaji: "ramu"},
	"phung":  {kata: "フン", romaji: "fun"},
	"mac":    {kata: "マック", romaji: "makku"},
	"trieu":  {kata: "チエウ", romaji: "chieu"},
	"nghiem": {kata: "ギエム", romaji: "giemu"},
	"khong":  {kata: "コン", romaji: "kon"},
	"kieu":   {kata: "キエウ", romaji: "kieu"},

	// Common Middle & Given Names (Tên đệm & Tên chính ~145 mục)
	"an":     {kata: "アン", romaji: "an"},
	"anh":    {kata: "アイン", romaji: "ain"},
	"ai":     {kata: "アイ", romaji: "ai"},
	"au":     {kata: "アウ", romaji: "au"},
	"ba":     {kata: "バー", romaji: "baa"},
	"bac":    {kata: "バック", romaji: "bakku"},
	"bach":   {kata: "バック", romaji: "bakku"},
	"bang":   {kata: "バン", romaji: "ban"},
	"bao":    {kata: "バオ", romaji: "bao"},
	"ich":    {kata: "イック", romaji: "ikku"},
	"bich":   {kata: "ビック", romaji: "bikku"},
	"binh":   {kata: "ビン", romaji: "bin"},
	"boi":    {kata: "ボイ", romaji: "boi"},
	"cam":    {kata: "カム", romaji: "kamu"},
	"canh":   {kata: "カイン", romaji: "kain"},
	"cat":    {kata: "カット", romaji: "katto"},
	"chi":    {kata: "チー", romaji: "chii"},
	"chien":  {kata: "チエン", romaji: "chien"},
	"chinh":  {kata: "チン", romaji: "chin"},
	"chung":  {kata: "チュン", romaji: "chun"},
	"chuong": {kata: "チュオン", romaji: "chuon"},
	"cong":   {kata: "コン", romaji: "kon"},
	"cuc":    {kata: "クック", romaji: "kukku"},
	"cuong":  {kata: "クオン", romaji: "kuon"},
	"dai":    {kata: "ダイ", romaji: "dai"},
	"dam":    {kata: "ダム", romaji: "damu"},
	"dan":    {kata: "ダン", romaji: "dan"},
	"danh":   {kata: "ザイン", romaji: "zain"},
	"dat":    {kata: "ダット", romaji: "datto"},
	"diep":   {kata: "ディエップ", romaji: "dieppu"},
	"dieu":   {kata: "ジエウ", romaji: "jieu"},
	"diem":   {kata: "ジエム", romaji: "jiemu"},
	"dien":   {kata: "ディエン", romaji: "dien"},
	"dong":   {kata: "ドン", romaji: "don"},
	"duc":    {kata: "ドゥック", romaji: "dukku"},
	"dung":   {kata: "ズン", romaji: "zun"},
	"duy":    {kata: "ズイ", romaji: "zui"},
	"duyen":  {kata: "ズイエン", romaji: "zuien"},
	"gia":    {kata: "ザー", romaji: "zaa"},
	"giang":  {kata: "ザン", romaji: "zan"},
	"giao":   {kata: "ザオ", romaji: "zao"},
	"hai":    {kata: "ハイ", romaji: "hai"},
	"han":    {kata: "ハン", romaji: "han"},
	"hang":   {kata: "ハン", romaji: "han"},
	"hanh":   {kata: "ハイン", romaji: "hain"},
	"hao":    {kata: "ハオ", romaji: "hao"},
	"hau":    {kata: "ハウ", romaji: "hau"},
	"hien":   {kata: "ヒエン", romaji: "hien"},
	"hiep":   {kata: "ヒエップ", romaji: "hieppu"},
	"hieu":   {kata: "ヒエウ", romaji: "hieu"},
	"hoa":    {kata: "ホア", romaji: "hoa"},
	"hoai":   {kata: "ホアイ", romaji: "hoai"},
	"hoan":   {kata: "ホアン", romaji: "hoan"},
	"hoi":    {kata: "ホイ", romaji: "hoi"},
	"hong":   {kata: "ホン", romaji: "hon"},
	"hop":    {kata: "ホップ", romaji: "hoppu"},
	"hue":    {kata: "フエ", romaji: "fue"},
	"hung":   {kata: "フン", romaji: "fun"},
	"huong":  {kata: "フオン", romaji: "fuon"},
	"huu":    {kata: "フウ", romaji: "fuu"},
	"huy":    {kata: "フイ", romaji: "fui"},
	"huyen":  {kata: "フイエン", romaji: "fuien"},
	"kha":    {kata: "カー", romaji: "kaa"},
	"khai":   {kata: "カイ", romaji: "kai"},
	"khang":  {kata: "カン", romaji: "kan"},
	"khanh":  {kata: "カイン", romaji: "kain"},
	"khiem":  {kata: "キエム", romaji: "kiemu"},
	"khoa":   {kata: "コア", romaji: "koa"},
	"khoi":   {kata: "コイ", romaji: "koi"},
	"khue":   {kata: "クエ", romaji: "kue"},
	"kien":   {kata: "キエン", romaji: "kien"},
	"kiet":   {kata: "キエット", romaji: "kietto"},
	"kim":    {kata: "キム", romaji: "kimu"},
	"ky":     {kata: "キー", romaji: "kii"},
	"lac":    {kata: "ラック", romaji: "rakku"},
	"lan":    {kata: "ラン", romaji: "ran"},
	"lanh":   {kata: "ライン", romaji: "rain"},
	"lap":    {kata: "ラップ", romaji: "rappu"},
	"liem":   {kata: "リエム", romaji: "riemu"},
	"lien":   {kata: "リエン", romaji: "rien"},
	"lieu":   {kata: "リエウ", romaji: "rieu"},
	"linh":   {kata: "リン", romaji: "rin"},
	"loan":   {kata: "ロアン", romaji: "roan"},
	"loc":    {kata: "ロック", romaji: "rokku"},
	"loi":    {kata: "ロイ", romaji: "roi"},
	"long":   {kata: "ロン", romaji: "ron"},
	"luan":   {kata: "ルアン", romaji: "ruan"},
	"luat":   {kata: "ルアット", romaji: "ruatto"},
	"luc":    {kata: "ルック", romaji: "rukku"},
	"luyen":  {kata: "ルイエン", romaji: "ruien"},
	"man":    {kata: "マン", romaji: "man"},
	"manh":   {kata: "マイン", romaji: "main"},
	"minh":   {kata: "ミン", romaji: "min"},
	"my":     {kata: "ミー", romaji: "mii"},
	"nam":    {kata: "ナム", romaji: "namu"},
	"nga":    {kata: "ガー", romaji: "gaa"},
	"ngan":   {kata: "ガン", romaji: "gan"},
	"nghi":   {kata: "ギー", romaji: "gii"},
	"nghia":  {kata: "ギア", romaji: "gia"},
	"ngoc":   {kata: "ゴック", romaji: "gokku"},
	"nguyen2": {kata: "グエン", romaji: "guen"},
	"nguyet": {kata: "グエット", romaji: "guetto"},
	"nha":    {kata: "ニャー", romaji: "nyaa"},
	"nhan":   {kata: "ニャン", romaji: "nyan"},
	"nhat":   {kata: "ニャット", romaji: "nyatto"},
	"nhi":    {kata: "ニー", romaji: "nii"},
	"nhien":  {kata: "ニエン", romaji: "nien"},
	"nhu":    {kata: "ニュー", romaji: "nyuu"},
	"nhung":  {kata: "ニュン", romaji: "nyun"},
	"nu":     {kata: "ヌー", romaji: "nuu"},
	"oanh":   {kata: "オアイン", romaji: "oain"},
	"phat":   {kata: "ファット", romaji: "fatto"},
	"phi":    {kata: "フィー", romaji: "fii"},
	"phong":  {kata: "フォン", romaji: "fon"},
	"phu":    {kata: "フー", romaji: "fuu"},
	"phuc":   {kata: "フック", romaji: "fukku"},
	"phuoc":  {kata: "フオック", romaji: "fuokku"},
	"phuong": {kata: "フオン", romaji: "fuon"},
	"quan":   {kata: "クアン", romaji: "kuan"},
	"quang":  {kata: "クアン", romaji: "kuan"},
	"quoc":   {kata: "クオック", romaji: "kuokku"},
	"quy":    {kata: "クイ", romaji: "kui"},
	"quyen":  {kata: "クイエン", romaji: "kuien"},
	"quynh":  {kata: "クイン", romaji: "kuin"},
	"sang":   {kata: "サン", romaji: "san"},
	"sinh":   {kata: "シン", romaji: "shin"},
	"son":    {kata: "ソン", romaji: "son"},
	"sy":     {kata: "シー", romaji: "shii"},
	"tai":    {kata: "タイ", romaji: "tai"},
	"tam":    {kata: "タム", romaji: "tamu"},
	"tan":    {kata: "タン", romaji: "tan"},
	"tat":    {kata: "タット", romaji: "tatto"},
	"thach":  {kata: "タック", romaji: "takku"},
	"thang":  {kata: "タン", romaji: "tan"},
	"thanh":  {kata: "タイン", romaji: "tain"},
	"thao":   {kata: "タオ", romaji: "tao"},
	"the":    {kata: "テー", romaji: "tee"},
	"thi":    {kata: "ティ", romaji: "ti"},
	"thien":  {kata: "ティエン", romaji: "tien"},
	"thiet":  {kata: "ティエット", romaji: "tietto"},
	"thinh":  {kata: "ティン", romaji: "tin"},
	"tho":    {kata: "トー", romaji: "too"},
	"thoa":   {kata: "トア", romaji: "toa"},
	"thoai":  {kata: "トアイ", romaji: "toai"},
	"thu":    {kata: "トゥー", romaji: "tuu"},
	"thuan":  {kata: "トゥアン", romaji: "tuan"},
	"thuc":   {kata: "トゥック", romaji: "tukku"},
	"thuong": {kata: "トゥオン", romaji: "tuon"},
	"thuy":   {kata: "トゥイ", romaji: "tui"},
	"thuyen": {kata: "トゥイエン", romaji: "tuien"},
	"tien":   {kata: "ティエン", romaji: "tien"},
	"tiep":   {kata: "ティエップ", romaji: "tieppu"},
	"tin":    {kata: "ティン", romaji: "tin"},
	"tinh":   {kata: "ティン", romaji: "tin"},
	"toan":   {kata: "トアン", romaji: "toan"},
	"tra":    {kata: "チャー", romaji: "chaa"},
	"tram":   {kata: "チャム", romaji: "chamu"},
	"trang":  {kata: "チャン", romaji: "chan"},
	"tri":    {kata: "チー", romaji: "chii"},
	"triet":  {kata: "チエット", romaji: "chietto"},
	"truc":   {kata: "チュック", romaji: "chukku"},
	"trung":  {kata: "チュン", romaji: "chun"},
	"tu":     {kata: "トゥー", romaji: "tuu"},
	"tuan":   {kata: "トゥアン", romaji: "tuan"},
	"tue":    {kata: "トゥエ", romaji: "tue"},
	"tung":   {kata: "トゥン", romaji: "tun"},
	"tuong":  {kata: "トゥオン", romaji: "tuon"},
	"tuyen":  {kata: "トゥイエン", romaji: "tuien"},
	"tuyet":  {kata: "トゥイエット", romaji: "tuietto"},
	"uyen":   {kata: "ウイエン", romaji: "uien"},
	"van":    {kata: "ヴァン", romaji: "van"},
	"viet":   {kata: "ヴィエット", romaji: "vietto"},
	"vinh":   {kata: "ヴィン", romaji: "vin"},
	"vy":     {kata: "ヴィー", romaji: "vii"},
	"xuan":   {kata: "スアン", romaji: "suan"},
	"yen":    {kata: "イエン", romaji: "ien"},
}

type kanjiSuggestionDef struct {
	kanji       string
	sinoVi      string
	readingKana string
	meaningVi   string
}

var viNameKanjiSuggestions = map[string]kanjiSuggestionDef{
	"nguyen": {kanji: "阮", sinoVi: "NGUYỄN", readingKana: "げん / グエン", meaningVi: "Họ Nguyễn truyền thống; đàn Nguyễn thanh nhã"},
	"tran":   {kanji: "陳", sinoVi: "TRẦN", readingKana: "ちん", meaningVi: "Họ Trần; bày tỏ chính trực, bền vững"},
	"le":     {kanji: "黎", sinoVi: "LÊ", readingKana: "れい", meaningVi: "Họ Lê; bình minh rạng rỡ (Lê minh)"},
	"pham":   {kanji: "範", sinoVi: "PHẠM", readingKana: "はん", meaningVi: "Họ Phạm; khuôn phép, mẫu mực"},
	"hoang":  {kanji: "黄", sinoVi: "HOÀNG", readingKana: "こう", meaningVi: "Họ Hoàng; sắc vàng cao quý, rực rỡ"},
	"huynh":  {kanji: "黄", sinoVi: "HUỲNH", readingKana: "こう", meaningVi: "Họ Huỳnh; sắc vàng ấm áp, thịnh vượng"},
	"phan":   {kanji: "潘", sinoVi: "PHAN", readingKana: "はん", meaningVi: "Họ Phan; dòng nước trong lành, sâu rộng"},
	"vu":     {kanji: "武", sinoVi: "VŨ", readingKana: "ぶ / む", meaningVi: "Họ Vũ; khí phách mạnh mẽ, uy vũ"},
	"vo":     {kanji: "武", sinoVi: "VÕ", readingKana: "ぶ", meaningVi: "Họ Võ; cương trực, thượng võ"},
	"dang":   {kanji: "鄧", sinoVi: "ĐẶNG", readingKana: "とう", meaningVi: "Họ Đặng; hiền hòa, vững chãi"},
	"bui":    {kanji: "裴", sinoVi: "BÙI", readingKana: "はい", meaningVi: "Họ Bùi; phong thái tao nhã, văn chương"},
	"do":     {kanji: "杜", sinoVi: "ĐỖ", readingKana: "と / もり", meaningVi: "Họ Đỗ; cây đại thụ xanh tốt"},
	"ho":     {kanji: "胡", sinoVi: "HỒ", readingKana: "こ", meaningVi: "Họ Hồ; trường thọ, phúc hậu"},
	"ngo":    {kanji: "呉", sinoVi: "NGÔ", readingKana: "ご", meaningVi: "Họ Ngô; khoan hòa, lễ nghĩa"},
	"duong":  {kanji: "楊", sinoVi: "DƯƠNG", readingKana: "よう", meaningVi: "Họ Dương; cây dương vươn cao đón nắng"},
	"ly":     {kanji: "李", sinoVi: "LÝ", readingKana: "り", meaningVi: "Họ Lý; cây mận trĩu quả, thanh cao"},
	"dinh":   {kanji: "丁", sinoVi: "ĐINH", readingKana: "てい", meaningVi: "Họ Đinh; tráng kiện, chính trực"},
	"truong": {kanji: "張", sinoVi: "TRƯƠNG", readingKana: "ちょう", meaningVi: "Họ Trương; vươn xa, rộng mở"},
	"doan":   {kanji: "段", sinoVi: "ĐOÀN", readingKana: "だん", meaningVi: "Họ Đoàn; gắn kết, từng bước vững vàng"},
	"vuong":  {kanji: "王", sinoVi: "VƯƠNG", readingKana: "おう", meaningVi: "Họ Vương; bậc dẫn đầu, uy nghi"},
	"trinh":  {kanji: "鄭", sinoVi: "TRỊNH", readingKana: "てい", meaningVi: "Họ Trịnh; trọng hậu, ân cần"},
	"dao":    {kanji: "陶", sinoVi: "ĐÀO", readingKana: "とう", meaningVi: "Họ Đào; hun đúc, tinh tế"},
	"cao":    {kanji: "高", sinoVi: "CAO", readingKana: "こう / たか", meaningVi: "Cao quý, chí hướng vươn cao"},
	"luu":    {kanji: "劉", sinoVi: "LƯU", readingKana: "りゅう", meaningVi: "Họ Lưu; quyết đoán, bền bỉ"},
	"luong":  {kanji: "梁", sinoVi: "LƯƠNG", readingKana: "りょう", meaningVi: "Họ Lương; trụ cột vững chắc, lương thiện"},
	"mai":    {kanji: "梅", sinoVi: "MAI", readingKana: "ばい / うめ", meaningVi: "Hoa mai thanh khiết vượt sương giá"},

	// Popular Given & Middle Name Kanji
	"minh":   {kanji: "明", sinoVi: "MINH", readingKana: "めい / あきら", meaningVi: "Sáng suốt, trí tuệ quang minh"},
	"tuan":   {kanji: "俊", sinoVi: "TUẤN", readingKana: "しゅん", meaningVi: "Tài năng xuất chúng, tuấn tú"},
	"anh":    {kanji: "英", sinoVi: "ANH", readingKana: "えい", meaningVi: "Tinh anh, tài hoa vượt trội"},
	"an":     {kanji: "安", sinoVi: "AN", readingKana: "あん / やす", meaningVi: "Bình an, thư thái, vững tâm"},
	"bao":    {kanji: "宝", sinoVi: "BẢO", readingKana: "ほう / たから", meaningVi: "Châu báu trân quý"},
	"binh":   {kanji: "平", sinoVi: "BÌNH", readingKana: "へい / たいら", meaningVi: "Hòa bình, điềm đạm, công bằng"},
	"chau":   {kanji: "珠", sinoVi: "CHÂU", readingKana: "しゅ / たま", meaningVi: "Viên ngọc trai sáng ngời"},
	"chi":    {kanji: "志", sinoVi: "CHÍ", readingKana: "し / こころざし", meaningVi: "Ý chí lớn lao, hoài bão"},
	"cuong":  {kanji: "強", sinoVi: "CƯỜNG", readingKana: "きょう / つよ", meaningVi: "Mạnh mẽ, kiên cường bất khuất"},
	"dat":    {kanji: "達", sinoVi: "ĐẠT", readingKana: "たつ", meaningVi: "Thành đạt, thông tuệ mọi lẽ"},
	"duc":    {kanji: "徳", sinoVi: "ĐỨC", readingKana: "とく", meaningVi: "Đạo đức sáng trong, nhân hậu"},
	"dung":   {kanji: "勇", sinoVi: "DŨNG", readingKana: "ゆう / いさむ", meaningVi: "Dũng cảm, dám nghĩ dám làm"},
	"duy":    {kanji: "惟", sinoVi: "DUY", readingKana: "い / ゆい", meaningVi: "Tư duy sâu sắc, nhất tâm"},
	"gia":    {kanji: "嘉", sinoVi: "GIA", readingKana: "か / よし", meaningVi: "Tốt lành, đáng ngợi khen"},
	"giang":  {kanji: "江", sinoVi: "GIANG", readingKana: "こう / え", meaningVi: "Dòng sông lớn hiền hòa"},
	"ha":     {kanji: "河", sinoVi: "HÀ", readingKana: "か / かわ", meaningVi: "Dòng sông êm đềm, bao dung"},
	"hai":    {kanji: "海", sinoVi: "HẢI", readingKana: "かい / うみ", meaningVi: "Biển cả mênh mông, khoáng đạt"},
	"hanh":   {kanji: "幸", sinoVi: "HẠNH", readingKana: "こう / さち", meaningVi: "Hạnh phúc, may mắn tốt lành"},
	"hien":   {kanji: "賢", sinoVi: "HIỀN", readingKana: "けん / かしこ", meaningVi: "Hiền tài, nhân hậu và trí thức"},
	"hieu":   {kanji: "孝", sinoVi: "HIẾU", readingKana: "こう", meaningVi: "Hiếu thảo, trọng nghĩa tình"},
	"hoa":    {kanji: "華", sinoVi: "HOA", readingKana: "か / はな", meaningVi: "Tinh hoa rực rỡ, thanh lịch"},
	"hong":   {kanji: "紅", sinoVi: "HỒNG", readingKana: "こう / べに", meaningVi: "Sắc hồng tươi thắm, may mắn"},
	"hung":   {kanji: "雄", sinoVi: "HÙNG", readingKana: "ゆう", meaningVi: "Anh hùng, khí phách lớn lao"},
	"huong":  {kanji: "香", sinoVi: "HƯƠNG", readingKana: "こう / かおり", meaningVi: "Hương thơm thanh khiết, dịu dàng"},
	"huu":    {kanji: "友", sinoVi: "HỮU", readingKana: "ゆう / とも", meaningVi: "Bằng hữu chân thành, gắn bó"},
	"huy":    {kanji: "輝", sinoVi: "HUY", readingKana: "き / かがや", meaningVi: "Tỏa sáng huy hoàng"},
	"khanh":  {kanji: "慶", sinoVi: "KHÁNH", readingKana: "けい", meaningVi: "Niềm vui lớn, phúc khánh"},
	"khoa":   {kanji: "科", sinoVi: "KHOA", readingKana: "か", meaningVi: "Khoa bảng, học thức uyên bác"},
	"khoi":   {kanji: "魁", sinoVi: "KHÔI", readingKana: "かい", meaningVi: "Đứng đầu khoa bảng (Khôi nguyên)"},
	"kien":   {kanji: "堅", sinoVi: "KIÊN", readingKana: "けん", meaningVi: "Kiên định, vững vàng"},
	"kim":    {kanji: "金", sinoVi: "KIM", readingKana: "きん / かね", meaningVi: "Vàng son quý giá"},
	"lam":    {kanji: "林", sinoVi: "LÂM", readingKana: "りん / はやし", meaningVi: "Rừng cây xanh mát, sinh sôi"},
	"lan":    {kanji: "蘭", sinoVi: "LAN", readingKana: "らん", meaningVi: "Hoa lan quý phái, thanh tao"},
	"lien":   {kanji: "蓮", sinoVi: "LIÊN", readingKana: "れん / はす", meaningVi: "Hoa sen thanh tịnh, cao khiết"},
	"linh":   {kanji: "玲", sinoVi: "LINH", readingKana: "れい", meaningVi: "Tiếng ngọc trong trẻo, tinh anh"},
	"loc":    {kanji: "禄", sinoVi: "LỘC", readingKana: "ろく", meaningVi: "Phúc lộc dồi dào, thịnh vượng"},
	"long":   {kanji: "龍", sinoVi: "LONG", readingKana: "りゅう / たつ", meaningVi: "Rồng bay lên trời, uy dũng"},
	"my":     {kanji: "美", sinoVi: "MỸ", readingKana: "び / み", meaningVi: "Vẻ đẹp hoàn mỹ, duyên dáng"},
	"nam":    {kanji: "南", sinoVi: "NAM", readingKana: "なん / みなみ", meaningVi: "Phương Nam ấm áp, nam nhi chí lớn"},
	"ngan":   {kanji: "銀", sinoVi: "NGÂN", readingKana: "ぎん", meaningVi: "Ánh bạc tinh khôi, trong sáng"},
	"nghia":  {kanji: "義", sinoVi: "NGHĨA", readingKana: "ぎ", meaningVi: "Trọng nghĩa khí, chính trực"},
	"ngoc":   {kanji: "玉", sinoVi: "NGỌC", readingKana: "ぎょく / たま", meaningVi: "Viên ngọc quý không tì vết"},
	"nguyet": {kanji: "月", sinoVi: "NGUYỆT", readingKana: "げつ / つき", meaningVi: "Ánh trăng sáng dịu dàng"},
	"nhan":   {kanji: "仁", sinoVi: "NHÂN", readingKana: "じん", meaningVi: "Lòng nhân ái, bao dung"},
	"nhat":   {kanji: "日", sinoVi: "NHẬT", readingKana: "にち / ひ", meaningVi: "Mặt trời rạng đông tỏa sáng"},
	"nhu":    {kanji: "如", sinoVi: "NHƯ", readingKana: "じょ", meaningVi: "Như ý, hài hòa tự nhiên"},
	"phong":  {kanji: "風", sinoVi: "PHONG", readingKana: "ふう / かぜ", meaningVi: "Ngọn gió tự do, phóng khoáng"},
	"phuc":   {kanji: "福", sinoVi: "PHÚC", readingKana: "ふく", meaningVi: "Phúc đức viên mãn"},
	"phuong": {kanji: "芳", sinoVi: "PHƯƠNG", readingKana: "ほう / かおる", meaningVi: "Hương thơm lưu truyền, danh tiếng tốt"},
	"quan":   {kanji: "君", sinoVi: "QUÂN", readingKana: "くん", meaningVi: "Người quân tử ngay thẳng"},
	"quang":  {kanji: "光", sinoVi: "QUANG", readingKana: "こう / ひかり", meaningVi: "Ánh sáng rực rỡ, hào quang"},
	"quoc":   {kanji: "国", sinoVi: "QUỐC", readingKana: "こく / くに", meaningVi: "Đất nước, trụ cột quốc gia"},
	"quynh":  {kanji: "瓊", sinoVi: "QUỲNH", readingKana: "けい", meaningVi: "Ngọc quỳnh đỏ quý hiếm, hoa quỳnh thanh tao"},
	"son":    {kanji: "山", sinoVi: "SƠN", readingKana: "さん / やま", meaningVi: "Ngọn núi hùng vĩ, vững chãi"},
	"tam":    {kanji: "心", sinoVi: "TÂM", readingKana: "しん / こころ", meaningVi: "Tấm lòng chân thành, trong sáng"},
	"tan":    {kanji: "新", sinoVi: "TÂN", readingKana: "しん / あらた", meaningVi: "Đổi mới, tràn đầy sức sống"},
	"thang":  {kanji: "勝", sinoVi: "THẮNG", readingKana: "しょう / まさる", meaningVi: "Chiến thắng, vượt qua thử thách"},
	"thanh":  {kanji: "清", sinoVi: "THANH", readingKana: "せい / きよ", meaningVi: "Trong sáng, thanh khiết"},
	"thao":   {kanji: "草", sinoVi: "THẢO", readingKana: "そう / くさ", meaningVi: "Cỏ thơm hiếu thảo, sức sống bền bỉ"},
	"thi":    {kanji: "氏", sinoVi: "THỊ", readingKana: "し", meaningVi: "Tên đệm truyền thống tôn quý"},
	"thien":  {kanji: "天", sinoVi: "THIÊN", readingKana: "てん", meaningVi: "Bầu trời rộng lớn, thiên phú"},
	"thinh":  {kanji: "盛", sinoVi: "THỊNH", readingKana: "せい / さかり", meaningVi: "Hưng thịnh, phát triển rực rỡ"},
	"thu":    {kanji: "秋", sinoVi: "THU", readingKana: "しゅう / あき", meaningVi: "Mùa thu dịu mát, trầm tĩnh"},
	"thuy":   {kanji: "翠", sinoVi: "THÚY", readingKana: "すい / みどり", meaningVi: "Ngọc phỉ thúy xanh biếc"},
	"tien":   {kanji: "進", sinoVi: "TIẾN", readingKana: "しん / すすむ", meaningVi: "Tiến bước không ngừng về phía trước"},
	"tin":    {kanji: "信", sinoVi: "TÍN", readingKana: "しん", meaningVi: "Chữ tín quý hơn vàng, đáng tin cậy"},
	"trang":  {kanji: "荘", sinoVi: "TRANG", readingKana: "そう", meaningVi: "Đoan trang, trang nghiêm thanh lịch"},
	"tri":    {kanji: "智", sinoVi: "TRÍ", readingKana: "ち", meaningVi: "Trí tuệ thông thái, sâu rộng"},
	"trung":  {kanji: "忠", sinoVi: "TRUNG", readingKana: "ちゅう", meaningVi: "Trung thực, tận tâm vẹn toàn"},
	"tue":    {kanji: "慧", sinoVi: "TUỆ", readingKana: "けい / え", meaningVi: "Tuệ giác sáng suốt, nhạy bén"},
	"tung":   {kanji: "松", sinoVi: "TÙNG", readingKana: "しょう / まつ", meaningVi: "Cây tùng hiên ngang giữa tuyết sương"},
	"tuyet":  {kanji: "雪", sinoVi: "TUYẾT", readingKana: "せつ / ゆき", meaningVi: "Tuyết trắng tinh khôi"},
	"van":    {kanji: "文", sinoVi: "VĂN", readingKana: "ぶん / ふみ", meaningVi: "Văn chương, tri thức, lễ nghĩa"},
	"viet":   {kanji: "越", sinoVi: "VIỆT", readingKana: "えつ", meaningVi: "Vượt trội, ưu việt, đất Việt"},
	"vinh":   {kanji: "栄", sinoVi: "VINH", readingKana: "えい / さかえ", meaningVi: "Vinh hiển, phồn vinh"},
	"xuan":   {kanji: "春", sinoVi: "XUÂN", readingKana: "しゅん / はる", meaningVi: "Mùa xuân tươi trẻ, tràn đầy hy vọng"},
	"yen":    {kanji: "燕", sinoVi: "YẾN", readingKana: "えん / つばめ", meaningVi: "Chim én báo tin vui mùa xuân"},
}

// fallbackPhoneticSyllable converts an uncommon Vietnamese syllable into plausible Japanese Katakana
// using Vietnamese onset + nucleus + coda phonological rules.
func fallbackPhoneticSyllable(rawLower, folded string) nameKataEntry {
	if folded == "" {
		return nameKataEntry{}
	}
	hasDBar := strings.HasPrefix(rawLower, "đ")

	type onsetMap struct {
		prefix string
		base   string // consonant prefix in pseudo-romaji for Katakana composition
	}
	onsets := []onsetMap{
		{"ngh", "g"},
		{"ng", "g"},
		{"nh", "ny"},
		{"ch", "ch"},
		{"tr", "ch"},
		{"th", "t"},
		{"ph", "f"},
		{"kh", "k"},
		{"gh", "g"},
		{"gi", "z"},
		{"qu", "ku"},
	}

	cons := ""
	rest := folded
	matched := false
	for _, o := range onsets {
		if strings.HasPrefix(folded, o.prefix) && len(folded) > len(o.prefix) {
			cons = o.base
			rest = folded[len(o.prefix):]
			matched = true
			break
		}
	}
	if !matched {
		switch folded[0] {
		case 'd':
			if hasDBar {
				cons = "d"
			} else {
				cons = "z"
			}
			rest = folded[1:]
		case 'b', 'm', 'n', 'h', 'k', 't', 's', 'v':
			cons = string(folded[0])
			rest = folded[1:]
		case 'c':
			cons = "k"
			rest = folded[1:]
		case 'g':
			cons = "g"
			rest = folded[1:]
		case 'l', 'r':
			cons = "r"
			rest = folded[1:]
		case 'x':
			cons = "s"
			rest = folded[1:]
		case 'p':
			cons = "p"
			rest = folded[1:]
		}
	}

	// Normalize coda for Japanese mora structure
	codaKata := ""
	codaRom := ""
	switch {
	case strings.HasSuffix(rest, "nh"):
		rest = strings.TrimSuffix(rest, "nh")
		codaKata = "イン"
		codaRom = "in"
	case strings.HasSuffix(rest, "ng"):
		rest = strings.TrimSuffix(rest, "ng")
		codaKata = "ン"
		codaRom = "n"
	case strings.HasSuffix(rest, "ch"):
		rest = strings.TrimSuffix(rest, "ch")
		codaKata = "ック"
		codaRom = "kku"
	case strings.HasSuffix(rest, "n"):
		rest = strings.TrimSuffix(rest, "n")
		codaKata = "ン"
		codaRom = "n"
	case strings.HasSuffix(rest, "m"):
		rest = strings.TrimSuffix(rest, "m")
		codaKata = "ム"
		codaRom = "mu"
	case strings.HasSuffix(rest, "t"):
		rest = strings.TrimSuffix(rest, "t")
		codaKata = "ット"
		codaRom = "tto"
	case strings.HasSuffix(rest, "c"):
		rest = strings.TrimSuffix(rest, "c")
		codaKata = "ック"
		codaRom = "kku"
	case strings.HasSuffix(rest, "p"):
		rest = strings.TrimSuffix(rest, "p")
		codaKata = "ップ"
		codaRom = "ppu"
	}

	if rest == "" {
		rest = "a"
	}
	if rest == "y" {
		rest = "i"
	}

	// Build syllable via Romaji -> Hiragana -> Katakana
	var nucleusKata, nucleusRom string
	switch {
	case cons == "v":
		vMap := map[byte]string{'a': "ヴァ", 'i': "ヴィ", 'u': "ヴ", 'e': "ヴェ", 'o': "ヴォ"}
		first := rest[0]
		nucleusKata = vMap[first]
		if nucleusKata == "" {
			nucleusKata = "ヴァ"
		}
		if len(rest) > 1 {
			tailHira := RomajiToHiragana(rest[1:])
			nucleusKata += HiraganaToKatakana(tailHira)
		}
		nucleusRom = "v" + rest
	case cons == "f":
		fMap := map[byte]string{'a': "ファ", 'i': "フィ", 'u': "フ", 'e': "フェ", 'o': "フォ"}
		first := rest[0]
		nucleusKata = fMap[first]
		if nucleusKata == "" {
			nucleusKata = "ファ"
		}
		if len(rest) > 1 {
			tailHira := RomajiToHiragana(rest[1:])
			nucleusKata += HiraganaToKatakana(tailHira)
		}
		nucleusRom = "f" + rest
	case (cons == "t" || cons == "d") && (strings.HasPrefix(rest, "i") || strings.HasPrefix(rest, "u")):
		if cons == "t" && strings.HasPrefix(rest, "i") {
			nucleusKata = "ティ"
			nucleusRom = "ti"
		} else if cons == "t" && strings.HasPrefix(rest, "u") {
			nucleusKata = "トゥ"
			nucleusRom = "tu"
		} else if cons == "d" && strings.HasPrefix(rest, "i") {
			nucleusKata = "ディ"
			nucleusRom = "di"
		} else {
			nucleusKata = "ドゥ"
			nucleusRom = "du"
		}
		if len(rest) > 1 {
			tailHira := RomajiToHiragana(rest[1:])
			nucleusKata += HiraganaToKatakana(tailHira)
			nucleusRom += rest[1:]
		}
	default:
		cand := cons + rest
		hira := RomajiToHiragana(cand)
		if hira == "" {
			hira = RomajiToHiragana(rest)
		}
		nucleusKata = HiraganaToKatakana(hira)
		nucleusRom = cand
	}

	fullKata := nucleusKata + codaKata
	fullRom := nucleusRom + codaRom
	if fullKata == "" {
		fullKata = "アン"
		fullRom = folded
	}
	return nameKataEntry{kata: fullKata, romaji: fullRom}
}

func titleCaseViWord(w string) string {
	runes := []rune(strings.ToLower(w))
	if len(runes) == 0 {
		return ""
	}
	runes[0] = unicode.ToUpper(runes[0])
	return string(runes)
}

// ConvertVietnameseName converts a Vietnamese full name (e.g. "Nguyễn Minh Tuấn")
// into standard Japanese Katakana ("グエン・ミン・トゥアン"), spaced Katakana, Hiragana,
// Romaji, per-syllable mappings, and auspicious Kanji name equivalents for Japanese CVs.
func ConvertVietnameseName(fullName string) contracts.NameConvertResponse {
	trimmed := strings.TrimSpace(fullName)
	if trimmed == "" {
		return contracts.NameConvertResponse{
			OriginalName: fullName,
			Syllables:    []contracts.NameSyllableMapping{},
		}
	}

	rawTokens := strings.FieldsFunc(trimmed, func(r rune) bool {
		return unicode.IsSpace(r) || r == '-' || r == '・' || r == ',' || r == '.'
	})

	normWords := make([]string, 0, len(rawTokens))
	kataParts := make([]string, 0, len(rawTokens))
	hiraParts := make([]string, 0, len(rawTokens))
	romParts := make([]string, 0, len(rawTokens))
	syllables := make([]contracts.NameSyllableMapping, 0, len(rawTokens))
	suggestions := make([]contracts.KanjiNameSuggestion, 0, len(rawTokens))
	seenSuggestionKey := make(map[string]struct{})

	for _, tok := range rawTokens {
		cleanVi := titleCaseViWord(tok)
		rawLower := strings.ToLower(tok)
		folded := FoldVietnamese(tok)
		if folded == "" {
			continue
		}

		var entry nameKataEntry
		if accEntry, ok := viAccentedSyllableKata[rawLower]; ok {
			entry = accEntry
		} else if foldEntry, ok := viFoldedSyllableKata[folded]; ok {
			entry = foldEntry
		} else {
			entry = fallbackPhoneticSyllable(rawLower, folded)
		}

		hira := KatakanaToHiragana(entry.kata)
		normWords = append(normWords, cleanVi)
		kataParts = append(kataParts, entry.kata)
		hiraParts = append(hiraParts, hira)
		romParts = append(romParts, titleCaseViWord(entry.romaji))

		syllables = append(syllables, contracts.NameSyllableMapping{
			SyllableVi: cleanVi,
			Katakana:   entry.kata,
			Hiragana:   hira,
			Romaji:     entry.romaji,
		})

		if sug, ok := viNameKanjiSuggestions[folded]; ok {
			key := folded + ":" + sug.kanji
			if _, exists := seenSuggestionKey[key]; !exists {
				seenSuggestionKey[key] = struct{}{}
				suggestions = append(suggestions, contracts.KanjiNameSuggestion{
					SyllableVi:     cleanVi,
					Kanji:          sug.kanji,
					SinoVietnamese: sug.sinoVi,
					ReadingKana:    sug.readingKana,
					MeaningVi:      sug.meaningVi,
				})
			}
		}
	}

	return contracts.NameConvertResponse{
		OriginalName:     fullName,
		NormalizedVi:     strings.Join(normWords, " "),
		Katakana:         strings.Join(kataParts, "・"),
		KatakanaSpaced:   strings.Join(kataParts, " "),
		Hiragana:         strings.Join(hiraParts, "・"),
		Romaji:           strings.Join(romParts, " "),
		Syllables:        syllables,
		KanjiSuggestions: suggestions,
	}
}
