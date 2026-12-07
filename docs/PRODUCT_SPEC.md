# Duro — Đặc Tả Sản Phẩm (Product Specification)

## 1. Tổng quan sản phẩm

- **Tên ứng dụng:** Duro
- **Sứ mệnh:** Xây dựng website học tiếng Nhật và tra cứu từ điển Nhật–Việt / Việt–Nhật nhanh, trực quan, sạch quảng cáo cho người Việt ở mọi trình độ (JLPT N5–N1).
- **Cảm hứng UX:** Học hỏi cấu trúc tra cứu tốc độ cao và hệ sinh thái học tập gọn gàng của Mazii (`mazii.net/vi-VN`), nhưng làm mới hoàn toàn nhận diện bằng giao diện **Trắng – Vàng ấm** tối giản, thoáng mắt và hiện đại.
- **Lưu ý bản quyền:** Tuyệt đối **không sao chép** dữ liệu đóng, hình ảnh, icon, mã nguồn hay thương hiệu của Mazii. Toàn bộ giao diện viết mới và dữ liệu sử dụng nguồn mở hợp pháp hoặc dữ liệu biên soạn riêng.

---

## 2. Các phân hệ tính năng chính

### 2.1. Tra Từ vựng (Nhật–Việt & Việt–Nhật)
- Hỗ trợ nhập tìm kiếm linh hoạt bằng **Kanji**, **Hiragana**, **Katakana**, **Romaji** (tự gợi ý chuyển đổi) và **tiếng Việt** (có dấu hoặc không dấu).
- Gợi ý tự động (Autocomplete dropdown) ngay khi đang gõ.
- Trang kết quả chi tiết cho mỗi mục từ gồm:
  - Mục từ chính kèm **Furigana** (`<ruby>`) và nút bật/tắt Furigana nhanh.
  - **Âm Hán Việt** cho các chữ Kanji xuất hiện trong từ.
  - Nhãn cấp độ **JLPT** (N5–N1) và nhãn từ loại (Danh từ, Động từ nhóm I/II/III, Tính từ đuôi -i/-na, Phó từ…).
  - Danh sách nghĩa tiếng Việt đánh số rõ ràng, phân nhóm theo sắc thái.
  - **Câu ví dụ thực tế** (tiếng Nhật có Furigana + nghĩa tiếng Việt + nút nghe phát âm).
  - **Bảng chia thể** cho động từ/tính từ (Thể từ điển, ます, て, た, ない, khả năng, bị động, sai khiến…).
  - Nút **nghe phát âm** (`ja-JP`) và nút **lưu vào Sổ tay**.
  - Cột phụ hiển thị nhanh từng chữ **Kanji có trong từ** để người học bấm xem chi tiết ngay không cần gõ lại.

### 2.2. Tra Kanji (Hán tự)
- Tra cứu bằng chữ Kanji, âm Hán Việt, âm On/Kun hoặc lọc theo cấp độ **JLPT N5–N1**.
- Thông tin chi tiết một chữ Kanji:
  - Chữ Kanji cỡ lớn + khung **thứ tự nét viết** (animation từng nét bằng SVG từ KanjiVG ở Giai đoạn 2).
  - Âm Hán Việt, nghĩa tiếng Việt, **Âm On (音読み)**, **Âm Kun (訓読み)**, bộ thủ, số nét, cấp độ JLPT.
  - Danh sách **từ ghép phổ biến** chứa chữ Kanji đó (bấm để nhảy sang tra từ vựng).
  - Khung **vẽ tay tra Kanji** (canvas vẽ bằng chuột/cảm ứng, triển khai ở Giai đoạn 2).

### 2.3. Thư viện Ngữ pháp (JLPT N5–N1)
- Tìm kiếm mẫu ngữ pháp theo từ khóa hoặc duyệt theo danh mục cấp độ **N5 -> N1**.
- Mỗi mục ngữ pháp bao gồm:
  - Cấu trúc / công thức kết nối (ví dụ: `V-て + もいいです`).
  - Giải thích ý nghĩa, sắc thái (trang trọng / văn nói / văn viết).
  - Câu ví dụ minh họa có Furigana và bản dịch tiếng Việt.
  - Ghi chú phân biệt với các mẫu ngữ pháp dễ nhầm lẫn.

### 2.4. Dịch câu & Phân tích văn bản
- Bố cục 2 khung song song kiểu công cụ dịch nhanh:
  - Khung trái: Nhập đoạn văn Nhật hoặc Việt, nút đảo chiều **Nhật ⇄ Việt**, nút xóa nhanh, đếm ký tự.
  - Khung phải: Bản dịch + chế độ **hiển thị Furigana / Romaji** cho văn bản tiếng Nhật + tách cụm từ để bấm tra nhanh nghĩa từng từ.
- Giai đoạn 1 dựng giao diện hoàn chỉnh + xử lý mẫu/phân tích cơ bản; Giai đoạn 3 kết nối API dịch/AI (ví dụ Gemini API) để dịch ngữ cảnh và giải thích cấu trúc câu.

### 2.5. Sổ tay cá nhân & Ôn tập (Flashcard / SRS)
- Lưu Từ vựng, Kanji, Ngữ pháp vào các bộ sưu tập (folder) tự đặt tên.
- Chế độ học **Flashcard** (lật thẻ xem nghĩa, đánh giá *Quên / Nhớ mờ / Đã thuộc*).
- Giai đoạn 1 lưu trên `localStorage` để dùng ngay không cần đăng nhập; Giai đoạn 3 đồng bộ cloud + thuật toán lặp lại ngắt quãng (SRS).

### 2.6. Luyện thi JLPT
- Bộ câu hỏi trắc nghiệm nhanh theo từng cấp độ N5–N1 và từng kỹ năng (*Từ vựng – Kanji – Ngữ pháp – Đọc hiểu*).
- Chấm điểm tức thì kèm giải thích chi tiết từng đáp án.

---

## 3. Nguồn dữ liệu mở tiếng Nhật khuyến nghị

| Dữ liệu | Nguồn mở gợi ý | Giấy phép / Ghi chú |
| :--- | :--- | :--- |
| Từ vựng gốc tiếng Nhật | **JMdict / EDICT** (EDRDG) | CC BY-SA 4.0 (kết hợp dữ liệu nghĩa Nhật–Việt nguồn mở / biên soạn) |
| Thông tin Kanji | **KANJIDIC2** (EDRDG) | CC BY-SA 4.0 (On/Kun, số nét, cấp JLPT) |
| Hoạt ảnh nét viết Kanji | **KanjiVG** | CC BY-SA 3.0 (file SVG chuẩn từng nét) |
| Câu ví dụ song ngữ | **Tatoeba** | CC BY 2.0 FR |
| Phát âm Audio | **Web Speech API (`ja-JP`)** | Miễn phí có sẵn trên trình duyệt cho MVP |
| Dịch & Giải thích AI | **Gemini API** | Tích hợp ở Giai đoạn 3 qua biến môi trường server |

---

## 4. Đề xuất Kiến trúc & Tech Stack

*(Sẽ xác nhận lại với chủ dự án trước khi scaffold code ở Milestone 1)*

- **Framework:** Next.js (App Router) + TypeScript
- **Styling:** Tailwind CSS (cấu hình design tokens theo `docs/DESIGN_SYSTEM.md`)
- **Icons:** Lucide React (nét mảnh gọn gàng, đồng bộ)
- **Deploy & Preview:** Vercel (tự động build Pull Request Preview từ GitHub)
- **Kiểm thử:** TypeScript strict check, ESLint, Vitest / Playwright kiểm tra luồng tra cứu & responsive.

---

## 5. Lộ trình triển khai (Milestones)

### Milestone 1 — MVP Giao diện Duro & Tra cứu cốt lõi
- Khởi tạo dự án Next.js + TypeScript + Tailwind CSS áp dụng trọn vẹn Design System Trắng – Vàng.
- Hoàn thiện trang chủ tra cứu vibe Mazii (Header + Thanh search đa tab + Layout 2 cột responsive + Bottom nav mobile).
- Triển khai đầy đủ UI & tương tác cho: **Từ vựng**, **Kanji**, **Ngữ pháp**, **Dịch câu (UI)**, **Sổ tay + Flashcard cơ bản (`localStorage`)** dùng bộ dữ liệu mẫu tuyển chọn chất lượng (N5–N3, tối thiểu vài chục mục từ/Kanji/ngữ pháp có ví dụ thật để trải nghiệm mượt).
- Hỗ trợ phát âm Web Speech API, bật/tắt Furigana toàn trang, lịch sử tra cứu gần đây.

### Milestone 2 — Dữ liệu thực & Tính năng học chuyên sâu
- Tích hợp pipeline dữ liệu từ điển Nhật–Việt, KANJIDIC2 và KanjiVG (hiển thị hoạt ảnh thứ tự nét viết SVG).
- Thêm bộ chia thể động từ/tính từ và tìm kiếm ngược thể chia.
- Bổ sung khung vẽ tay tra cứu Kanji (Canvas handwriting).

### Milestone 3 — JLPT, Đồng bộ Cloud & Gia sư AI
- Xây dựng module luyện đề JLPT (N5–N1) có đồng hồ đếm ngược và giải thích đáp án.
- Nâng cấp Flashcard lên thuật toán SRS + đăng nhập đồng bộ dữ liệu người dùng.
- Tích hợp AI (Gemini API) cho tab Dịch câu thông minh và giải thích cấu trúc ngữ pháp theo ngữ cảnh.
