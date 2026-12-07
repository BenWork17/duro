# Duro — Website Học Tiếng Nhật & Từ Điển Nhật–Việt

**Duro** là nền tảng tra cứu từ điển Nhật–Việt / Việt–Nhật và học tiếng Nhật dành cho người Việt, lấy cảm hứng từ bố cục và trải nghiệm tra cứu nhanh của Mazii (`mazii.net/vi-VN`), được thiết kế mới hoàn toàn theo ngôn ngữ giao diện **Trắng – Vàng ấm (White & Warm Yellow)** sáng sủa, hiện đại và tối ưu đọc lâu.

> **Trạng thái hiện tại:** Đã hoàn tất bước thiết lập ban đầu (tài liệu đặc tả, hệ thống thiết kế, quy tắc cho Remote Agent và cấu hình repository). Chưa khởi tạo mã nguồn ứng dụng.

---

## Tài liệu nền tảng

Trước khi bắt đầu viết code, hãy đọc theo thứ tự:

1. [`docs/PRODUCT_SPEC.md`](docs/PRODUCT_SPEC.md) — Đặc tả sản phẩm, các phân hệ chính, nguồn dữ liệu mở tiếng Nhật và lộ trình 3 giai đoạn.
2. [`docs/DESIGN_SYSTEM.md`](docs/DESIGN_SYSTEM.md) — Hệ màu Trắng – Vàng, chuẩn tương phản chữ tối trên nền vàng, typography Việt–Nhật (Furigana) và bố cục 2 cột kiểu từ điển nhanh.
3. [`.agents/rules/project-standards.md`](.agents/rules/project-standards.md) — Quy tắc làm việc bắt buộc cho AI Agent / Remote Agent trên repository này.

---

## Lộ trình tổng quan

- **Milestone 1 — MVP Giao diện & Tra cứu cốt lõi:** Khung layout Duro (Trắng – Vàng), thanh tìm kiếm đa chế độ (Từ vựng, Kanji, Ngữ pháp, Dịch câu), kết quả tra cứu 2 cột, phát âm Web Speech API, Sổ tay lưu nhanh + Flashcard cơ bản với dữ liệu mẫu chất lượng (JLPT N5–N3).
- **Milestone 2 — Kho dữ liệu thực & Luyện Kanji:** Tích hợp kho từ điển mở Nhật–Việt (JMdict / nguồn mở), dữ liệu Kanji (KANJIDIC2), hoạt ảnh thứ tự nét viết (KanjiVG SVG), khung vẽ tay tra Kanji và chia thể động từ/tính từ.
- **Milestone 3 — JLPT, SRS & Gia sư AI:** Đồng bộ tài khoản, ôn tập lặp lại ngắt quãng (SRS), bộ đề luyện thi JLPT N5–N1 và trợ lý AI phân tích ngữ pháp/ngữ cảnh câu.

---

## Quy trình làm việc với Antigravity Remote Project

1. Gắn repository `BenWork17/duro` vào **Remote Project** trên Google Antigravity (`Add Remote Project` -> `Add Resource` -> `GitHub`).
2. Kết nối repo này với **Vercel** (hoặc Netlify) để tự động sinh link Preview cho mỗi Pull Request.
3. Trong phiên làm việc đầu tiên, yêu cầu Remote Agent đọc `docs/PRODUCT_SPEC.md` và `docs/DESIGN_SYSTEM.md`, sau đó lập kế hoạch chi tiết (`/plan`) cho Milestone 1 trước khi khởi tạo mã nguồn.
4. Mọi thay đổi đều thực hiện trên nhánh riêng (`feat/...`, `fix/...`) và gửi qua **Pull Request** vào `main`.
