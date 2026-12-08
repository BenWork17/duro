# Duro — Đặc Tả Sản Phẩm Toàn Diện (Product Specification v3.0)

## 1. Tổng quan & Tầm nhìn Sản phẩm

- **Tên ứng dụng:** **Duro**
- **Sứ mệnh:** Xây dựng nền tảng học tiếng Nhật và tra cứu từ điển Nhật–Việt / Việt–Nhật tốc độ tức thì (`< 0.4s` tải trang đầu, `< 2ms` truy vấn từ điển Backend, `120fps` viết chữ Hán không Virtual DOM), trực quan, sạch quảng cáo dành cho người Việt ở mọi trình độ (JLPT N5–N1 & JFT-Basic).
- **Định vị Trải nghiệm:** Hội tụ trọn vẹn tốc độ và độ phủ **12 phân hệ / 57 tính năng của Mazii Web** trên nguồn dữ liệu mở hợp pháp, nâng tầm bằng khung giao diện **Zero-Friction Hybrid App Shell 3 vùng** lấy cảm hứng từ *Figma Online Learning Profile* trên hệ màu **Trắng (`#FFFDF7`/`#FFFFFF`) – Vàng mật ong ấm (`#F5B800`, chữ tối `#1C1917`)**, kết hợp khép kín với **3 Trụ cột Học thuật Đột phá**:
  1. **Gia sư Duro AI Sensei** (Ngữ cảnh từ điển 1 chạm, Nhập vai Kaiwa, Chấm 3 thanh ghi & Hội thoại kích hoạt trí nhớ SRS).
  2. **Vở Tập Chép Kanji Điện Tử Genkouyoushi** (Giàn giáo giảm dần 3 giai đoạn + Rèm che trí nhớ chống chép vẹt + Chấm nét 5 cổng Fréchet + Xuất PDF A4 Vector).
  3. **Hệ thống hóa Kiến thức & Chống quên FSRS v5** (Đồ thị Bộ thủ – Thanh phù Hán Việt ⇄ Âm On, Ma trận 12 trục Ngữ pháp, Bản đồ Độ phủ 5 màu, Ghost Reviews, Leech Clinic & Chu trình 15 phút/ngày).

---

## 2. Hệ Sinh Thái 12 Phân Hệ Tương Đương Mazii Web (100% Open Data)

1. **Tra Từ vựng Đa chiều (`Từ vựng` — `JA ⇄ VI`):**
   - Nhập linh hoạt bằng Kanji, Hiragana, Katakana, Romaji (`wanakana` gợi ý tức thì), Âm Hán Việt và tiếng Việt có dấu hoặc không dấu (`FoldVietnamese` xử lý chuẩn cả `đ/Đ -> d`).
   - Tự động khôi phục từ đã chia (**De-inflection** 4 tầng, kể cả khẩu ngữ rút gọn như `食べさせられなかった` → `食べる`) kèm thanh giải thích chuỗi chia thể.
   - Hiển thị đầy đủ: Mục từ có `<ruby>` Furigana (bật/tắt toàn cục `< 0.2ms`, `CLS = 0.000`), Âm Hán Việt, biểu đồ **Pitch Accent** theo từng mora, nhãn JLPT N5–N1 & từ loại, nghĩa tiếng Việt phân nhóm, câu ví dụ song ngữ, **bảng chia tự động 15 thể**, cặp Tự/Tha động từ, Từ đồng nghĩa (`Japanese WordNet`) / Trái nghĩa / Collocations, Ghi chú mẹo nhớ cá nhân, nút nghe Web Speech TTS (`0.75x–1.25x`) và lưu Sổ tay FSRS.
2. **Tra Hán tự Chuyên sâu (`Hán tự` — `/search?tab=kanji`):**
   - Hỗ trợ tra đơn tự hoặc tự động bóc tách toàn bộ chữ Kanji trong một từ/câu dài.
   - Thông tin chi tiết: Khung vector thứ tự nét viết (`KanjiVG`), Âm Hán Việt, nghĩa Việt, Âm On (`音読み`), Âm Kun (`訓読み`), Bộ thủ, Số nét, JLPT, **Kanji Breakdown** từng thành phần + Mẹo triết tự, danh sách từ ghép chia riêng theo từng âm On/Kun, cặp **Kanji sinh đôi dễ nhầm** và nút 1 chạm chuyển sang Phòng Tập Chép.
3. **Tra cứu Đa Bộ thủ (`214 Bộ thủ`) & Vẽ tay Tra chữ (`Handwriting 1-vs-N`):**
   - Bảng lọc tổ hợp nhiều bộ thủ (`KRADFILE2`) kết hợp khoảng số nét (`< 1.5ms`).
   - Khung vẽ tay Canvas nhận dạng chữ Hán **bất biến thứ tự nét** chạy trên Web Worker (`< 25ms`), trả danh sách ứng viên kèm Âm Hán Việt.
4. **Thư viện Ngữ pháp Đối chiếu (`Ngữ pháp` — JLPT N5–N1):**
   - Lọc kép theo cấp độ JLPT (N5–N1) và **12 nhóm / 170 chức năng giao tiếp** (Nguyên nhân, Nhượng bộ, Giả định, Kính ngữ…).
   - Gồm công thức kết nối, sắc thái văn nói/văn viết, ví dụ có Furigana, lỗi người Việt hay mắc và liên kết trực tiếp sang **Ma trận Đối chiếu Ngữ pháp gần nghĩa**.
5. **Kho Câu mẫu Song ngữ (`Câu mẫu`) & Từ điển `Nhật–Nhật` (`JA→JA` / `JA–EN`):**
   - Truy vấn câu ví dụ thực tế (`Tatoeba` + câu biên soạn gốc) bằng FTS5 Trigram; hỗ trợ người học N3–N1 đọc định nghĩa Nhật–Nhật / Nhật–Anh mở.
6. **Nhập liệu Giọng nói (Voice STT) & Hình ảnh (Vision OCR):**
   - Tìm kiếm bằng giọng nói tiếng Nhật/Việt và nhận diện chữ Nhật ngang & dọc (*Tategaki*) từ ảnh chụp qua Gemini Vision / WASM OCR kèm gắn Furigana tự động.
7. **Dịch câu & Phân tích Hình thái học 5.000 Chữ (`/translate`):**
   - Bố cục 2 khung song song Nhật ⇄ Việt: động cơ thuần Go **`kagome/v2` (IPADIC)** tách từ 5.000 chữ dưới `4ms`, căn chỉnh chính xác Furigana tách Okurigana (`AlignOkuriganaRuby`), hiển thị Romaji, cây từ loại để bấm tra nhanh từng từ và tích hợp Dịch ngữ cảnh / Chấm văn phong AI.
8. **Tra Nhanh Toàn Trang (`Global Quick-Lookup Popover`):**
   - Bôi đen hoặc chạm vào bất kỳ từ tiếng Nhật nào trong bài đọc báo, câu ví dụ, đề thi JLPT hay đoạn chat AI để mở Popover xem ngay nghĩa, Hán Việt, nghe phát âm và lưu Sổ tay không rời màn hình.
9. **Đọc báo Tiếng Nhật Phân cấp (`/reading` — `Duro Easy / Hard News`):**
   - Bài đọc biên soạn gốc 100% chia 2 cấp `Dễ (N5–N4)` và `Khó (N3–N1)`, `line-height: 2.05`, bật/tắt Furigana 1 chạm, ẩn/hiện bản dịch từng câu và Audio Shadowing điều chỉnh tốc độ.
10. **Phòng Thi thử Chứng chỉ CBT (`/jlpt` — JLPT N5–N1 & JFT-Basic):**
    - Mô phỏng chuẩn thi máy tính đủ **4 kỹ năng** (Từ vựng, Ngữ pháp, **Đọc hiểu Split-pane 2 cột cuộn độc lập**, và **Nghe hiểu Choukai**), Question Palette, tính điểm chuẩn & kiểm tra điểm liệt, **Auto-save vào IndexedDB chống mất bài khi rớt mạng**, nút *"✨ Hỏi AI vì sao câu này sai"* và tự đẩy câu sai vào `GhostReviews` / `ErrorBank`.
11. **Sổ tay Cá nhân 2 Tầng & Công cụ BYOD Import (`/study/notebooks`):**
    - Tổ chức Nhóm sổ tay → Sổ tay, gắn nhãn, học riêng theo bộ (Flashcard, Quiz, Ghép thẻ, Nghe gõ), xuất PDF và nhập danh sách từ cá nhân qua **CSV / TSV / Anki (`.apkg`)** tự động làm giàu Furigana, Âm Hán Việt & Pitch Accent.
12. **Tiện ích Chuyển đổi Họ Tên Việt → Katakana (`/tools/convert-name`) & Bảng Kana (`/kanji-studio/kana`):**
    - Chuyển chuẩn xác họ tên tiếng Việt sang Katakana, Hiragana, Romaji kèm gợi ý Hán tự ý nghĩa tương đương cho hồ sơ/CV tiếng Nhật; bảng Hiragana & Katakana tương tác có thứ tự nét cho người mới bắt đầu.

---

## 3. Ba Trụ Cột Học Thuật Mới Liên Kết Khép Kín

### 3.1. Trụ cột 1 — Gia sư Duro AI Sensei (`AiSenseiDrawer 400px` & `/ai-sensei`)
- **4 Chế độ Sư phạm chuyên biệt cho người Việt:**
  - *Mode 1 (Micro-Tutor 1 chạm tại 5 điểm chạm):* Giải thích sắc thái từ vựng, triết tự Kanji Hán Việt, phân biệt cặp ngữ pháp dễ nhầm, giải thích câu sai JLPT ngay trong ngăn kéo trượt `400px`.
  - *Mode 2 (Kaiwa Roleplay N5–N1):* Hội thoại nhập vai thực tế (Konbini, Ga tàu, Phỏng vấn IT/Kỹ sư…) có **3 Mission Checkboxes**, gợi ý 3 cấp độ trả lời và Push-to-Talk giọng nói.
  - *Mode 3 (Chấm Độ Tự Nhiên & Chuyển đổi 3 Thanh ghi):* Chấm điểm câu viết 0–100 và đối chiếu tức thì 3 tầng **Thân mật (*Tameguchi*) / Lịch sự (*Teineigo*) / Kính ngữ (*Keigo*)**.
  - *Mode 4 (Hội thoại Socratic Kích hoạt SRS):* Rút 3–5 từ sắp quên (`Due` / `Leech`) trong Sổ tay FSRS đưa vào tình huống hội thoại tự nhiên; dùng đúng từ trong ngữ cảnh tự động cộng điểm `Stability`.
- **Kiến trúc Chống ảo giác 3 tầng & Tiết kiệm Token:** Tiêm dữ liệu thật từ `duro_dict.db` (`Pre-Grounding` + 4 Internal Function Tools), lọc `RubyStreamSanitizer` đảm bảo ký pháp `[漢字]{ふりがな}` render qua `<StreamingRubyText />` thuần Svelte (`0` `{@html}`, chống XSS 100%), lưu **Deterministic SHA-256 Cache** (`< 0.4ms` hit, `0` quota) và hỗ trợ sẵn **`SmartLocalDemoProvider`** khi chưa cấu hình API key.

### 3.2. Trụ cột 2 — Vở Tập Chép Kanji Điện Tử (`/kanji-studio`) & Xuất PDF A4
- **Dải ô Genkouyoushi (`田` / `米`) 5 / 10 / 15 / ∞ ô theo Giàn giáo Giảm dần 3 Giai đoạn:**
  - *Giai đoạn 1 (Ô 1–2 — Làm quen cấu trúc):* Tô theo bóng nét rõ `50%`, chấm số đặt bút vàng `#F5B800` chữ đen `#1C1917` và tô màu phân biệt Bộ thủ / Thanh phù.
  - *Giai đoạn 2 (Ô 3–6 — Cai dần điểm tựa):* Độ mờ bóng chữ giảm dần `35% → 15% → 0%`, chỉ nhắc vị trí đặt bút khi khựng hoặc sai.
  - *Giai đoạn 3 (Ô 7–10 — Truy xuất Chủ động Chống Chép Vẹt):* Kích hoạt **Rèm che Trí nhớ** làm mờ các ô 1–6 đã viết, đổi đề bài thành **từ ghép khuyết chữ luân phiên qua mỗi ô** (VD: `[ ? ] 強` → `勤 [ ? ]`) kèm phát âm tự động.
- **Động cơ Mực `120fps` & Chấm nét 5 Cổng Hình học:** Đọc `PointerEvents.getCoalescedEvents()` ngoài chu kỳ reactive, chống tì lòng bàn tay 800ms, làm mượt bằng **Centripetal Catmull-Rom Spline ($\alpha = 0.5$)** và chấm điểm khi nhấc bút qua **5 cổng + Discrete Fréchet $32\times 32$** (`< 0.05ms`, phân biệt rõ 2 chế độ *Dễ chịu* & *Khắt khe*).
- **Xuất PDF Vở Tập Chép Chuẩn A4 Vector (`0 KB` bloat):** Kết xuất trực tiếp từ inline SVG + quy tắc in `@page { size: A4 }` sắc nét tuyệt đối ở `300–1200 DPI` với 3 mẫu phiếu in (Tiêu chuẩn, Chuyên sâu từ ghép, Đề kiểm tra chép chính tả).

### 3.3. Trụ cột 3 — Hệ thống hóa Kiến thức & Chống Quên FSRS v5 (`/study`)
- **Hệ thống hóa (Chống học rời rạc):**
  - *Đồ thị Bộ thủ – Thanh phù:* Nhóm chữ Hán theo thành phần gợi âm và quy tắc chuyển âm **Hán Việt ⇄ Âm On** (VD: họ thanh phù `青` – *THANH* → âm On `セイ`: `清, 晴, 精, 請`).
  - *Ma trận 12 trục Ngữ pháp đối chiếu* & *Bản đồ Độ phủ 5 Trạng thái Màu*.
- **Động cơ Lặp lại Ngắt quãng Khoa học FSRS v5:**
  - Đồng bộ toán học 19 trọng số chuẩn FSRS-5 giữa `ts-fsrs` (Client `Dexie.js`) và `go-fsrs` + FSRS-5 Parity Kernel (Go Server, sai số `< 1e-9`).
  - Tích hợp **Ghost Reviews** (`+4h → +24h → +48h`, trần tối đa 15 thẻ chống ngập), **Vacation Freeze & Backlog Rescue**, **Thang 6 Bậc Đa Giác Quan** (MCQ nhiễu → Flashcard → Cloze → Nghe gõ → Chép Kanji mù → Kaiwa AI), **Phòng Đặc trị Leech Clinic 3 phút** (cho mục sai `>= 3` lần) và **Chu trình "15 Phút Mỗi Ngày (70% Due FSRS / 20% Ghost / 10% Chép mù)"**.

---

## 4. Chính Sách Bản Quyền & Nguồn Dữ Liệu Mở Hợp Pháp (Zero Proprietary Scraping)

Duro tuân thủ tuyệt đối **4 chốt chặn sở hữu trí tuệ**:
1. **Không sao chép dữ liệu đóng:** Tuyệt đối không cào dữ liệu, mã nguồn hay tài nguyên của Mazii, không nhúng danh sách từ mang tên sách thương mại (*Minna no Nihongo*, *Soumatome*, *Shinkanzen*), không chép báo NHK hay đề thi bản quyền JEES.
2. **Kho Tri thức từ Open Data rõ giấy phép:**

| Nhóm dữ liệu | Nguồn mở chính thức | Giấy phép |
| :--- | :--- | :--- |
| Từ vựng & Từ loại tiếng Nhật | **JMdict / EDICT2** (EDRDG) + **Wiktionary (`vi`/`ja`)** | CC BY-SA 4.0 |
| Hán tự, Bộ thủ & Phân rã bộ phận | **KANJIDIC2** & **KRADFILE2 / RADKFILE2** (EDRDG) | CC BY-SA 4.0 |
| Âm Hán Việt chuẩn Unicode | **Unicode Unihan Database (`kVietnamese`)** | Unicode License v3 |
| Tọa độ Vector & Thứ tự nét viết | **KanjiVG** (Ulrich Apel) | CC BY-SA 3.0 |
| Trọng âm Pitch Accent | **Kanjium Pitch Accents** | CC BY-SA 4.0 |
| Mạng đồng nghĩa & Quan hệ từ | **Japanese WordNet** (NICT) | WordNet / BSD-style |
| Câu ví dụ song ngữ | **Tatoeba Corpus** + Câu ví dụ biên soạn gốc Duro | CC BY 2.0 FR |

3. **Học liệu tự biên soạn & BYOD:** Bài báo `Duro Easy/Hard News`, lời giải thích ngữ pháp và đề thi thử JLPT biên soạn gốc 100%; người học tự nạp danh sách từ vựng cá nhân qua công cụ **BYOD CSV/TSV/Anki Import**.
4. **Ghi công minh bạch:** Trang `/about/credits` ghi nhận đầy đủ bản quyền các dự án dữ liệu mở ngay từ Milestone 1.

---

## 5. Kiến Trúc Kỹ Thuật Monorepo (`apps/web` ⇄ `apps/api`)

- **Frontend (`apps/web`):**
  - **Svelte 5 (`100% Runes` mode)** + **SvelteKit 2** (`@sveltejs/adapter-auto` cho Vercel / Cloudflare Pages) + **Vite 6** + **Tailwind CSS v4** (`@tailwindcss/vite` CSS-first).
  - Quản trị dữ liệu Local-First bằng **`Dexie.js` v4** (12 bảng `DuroUnifiedDB` nối với Svelte 5 qua `createSubscriber` + `liveQuery`), **`ts-fsrs`**, **`wanakana`**, **`budoux`**, **`zod`**, **`@lucide/svelte`** và ES Module Web Workers (`< 45 KB` Initial JS gzipped).
- **Backend (`apps/api`):**
  - **Go 1.24 thuần tĩnh (`CGO_ENABLED=0`)** + **`chi/v5` (`v5.5.0`)** + **`cors` / `httprate` / `brotli`** (bypass nén trên luồng stream NDJSON) + **`log/slog`**.
  - **SQLite FTS5 thuần Go (`modernc.org/sqlite`)**: Tách biệt hoàn toàn `duro_dict.db` (Read-Only `mmap_size=512MB`, truy vấn `< 2ms`) và `duro_runtime.db` (WAL 1 Writer / N Readers cho SHA-256 AI Cache & Quotas).
  - **Xử lý tiếng Nhật & AI:** Singleton **`ikawaha/kagome/v2` + `kagome-dict/ipa`** (`< 4ms` cho 5.000 chữ) và SDK chính thức **`google.golang.org/genai`** (tự động nhận diện khóa Gemini Developer API `AIza...` và khóa Vertex AI Express Mode `AQ....`, đóng gói Docker image distroless `< 25 MB` sẵn sàng cho Fly.io `sin`, Railway, Cloud Run hoặc Docker Compose).

---

## 6. Lộ Trình Triển Khai 4 Giai Đoạn (Milestones M1 → M4)

- **Milestone 1 — Full-Stack MVP & Nền móng 3 Trụ cột (Local-First):**
  - Monorepo `apps/web` (Svelte 5 Hybrid App Shell Trắng–Vàng) ⇄ `apps/api` (Go 1.24 + Chi + Kagome v2 + SQLite FTS5 + GenAI Streaming).
  - Tra cứu 4 tab cốt lõi + Chia 15 thể + De-inflection + Tách từ dịch câu + Quick-Lookup Popover + Chuyển Tên Việt → Katakana trên tập dữ liệu mở tuyển chọn N5–N3 (~100 Từ, ~80 KanjiVG, ~40 Ngữ pháp, ~150 Câu mẫu).
  - Phòng Tập Chép Kanji 3 giai đoạn + Xem trước/In PDF A4; Trung tâm `Dexie.js` + `ts-fsrs` (Sổ tay, Bản đồ 5 màu, Đồ thị Thanh phù Hán Việt, Phiên 15 phút/ngày); Ngăn kéo Duro AI Sensei & Kaiwa Studio (`google.golang.org/genai` + `SmartLocalDemoProvider`) + trang `/about/credits`.
- **Milestone 2 — Kho Big Data Mở 200k+ & Đa phương thức:**
  - Pipeline `cmd/seed-builder` nạp toàn bộ `JMdict` (200k+ từ), `KANJIDIC2`, `Unihan`, `2.500+ KanjiVG`, `KRADFILE2`, `Kanjium Pitch Accent`, `WordNet`, `Tatoeba`.
  - Mở Tab `Nhật–Nhật`, Biểu đồ Pitch Accent, Vẽ tay tra Kanji trên Web Worker, Lọc 214 Bộ thủ, Voice STT, Bảng Kana, Sổ tay 2 tầng + BYOD Import CSV/Anki, Leech Clinic 3 phút & AI Mode 3 (Chấm 3 thanh ghi).
- **Milestone 3 — Đọc báo Phân cấp, Phòng Thi JLPT CBT, Vision OCR & Cloud Sync:**
  - Phân hệ Đọc báo `Duro Easy/Hard News` có Audio Shadowing; Phòng thi thử JLPT CBT N5–N1 đủ 4 kỹ năng (gồm Choukai & Split-pane Dokkai) có Auto-save offline; OCR ảnh ngang/dọc; Đồng bộ tài khoản Supabase PostgreSQL (`pgx/v5` + RLS) & Event-Sourcing replay `srs_review_logs`.
- **Milestone 4 — Mở rộng Thực chiến Cao cấp:**
  - Phòng thi thử JFT-Basic (A2 Tokutei Ginou), Dịch hội thoại giọng nói 2 chiều, Cổng đóng góp từ chuyên ngành & mẹo nhớ có kiểm duyệt, Tầng nhận dạng chữ thảo CNN ONNX INT8 tùy chọn.
