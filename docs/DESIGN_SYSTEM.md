# Duro — Hệ Thống Thiết Kế (Design System v3.0: White & Warm Honey Yellow)

## 1. Triết lý Thiết kế & Tỷ lệ Hòa sắc `75 : 18 : 7`

- **Định hướng chủ đạo:** **Zero-Friction Dictionary & Personal Learning Studio** — dung hòa tốc độ tra cứu tức thì của Mazii với không gian hồ sơ học tập hiện đại kiểu *Figma Online Learning Profile*, hoàn toàn sạch quảng cáo.
- **Tỷ lệ phân bổ màu sắc toàn màn hình (`75 : 18 : 7`):**
  - **75% Trắng & Trắng kem ấm (`#FFFDF7` / `#FFFFFF`):** Không gian đọc chủ đạo giúp chữ Hán nhiều nét và Furigana nhỏ luôn sắc nét, không mỏi mắt khi học lâu.
  - **18% Kem cát ấm (`#FAF6EA` / `#EDE6D6`):** Nền phân vùng Sidebar, bảng chia thể, khu câu ví dụ và viền thẻ mềm mại.
  - **7% Vàng mật ong ấm (`#F5B800` / `#FEF3C7`):** Điểm nhấn thương hiệu định hướng thị giác (Logo mark, CTA chính, vòng tiến độ JLPT, tab active, viền focus, chấm đặt bút Kanji).

---

## 2. Hệ Thống Bảng Màu Chuẩn (Tailwind CSS v4 `@theme` Tokens)

### 2.1. Màu nền (Surfaces)
| CSS Variable | Hex | Vai trò sử dụng |
| :--- | :---: | :--- |
| `--color-bg-canvas` | `#FFFDF7` | Nền tổng thể toàn trang (trắng ấm siêu nhẹ, giảm chói) |
| `--color-bg-surface` | `#FFFFFF` | Nền thẻ từ điển, thanh Omni-Search, khung vở Kanji, modal, drawer |
| `--color-bg-subtle` | `#FAF6EA` | Nền cột điều hướng phụ, bảng chia 15 thể, khối câu ví dụ, hover nhẹ |
| `--color-bg-yellow-tint` | `#FEF9C3` | Nền highlight từ khóa khớp, vùng bôi đen chọn chữ, soft pill |
| `--color-bg-yellow-soft` | `#FEF3C7` | Nền mục điều hướng đang chọn, thẻ mẹo ngữ pháp, banner gợi ý |

### 2.2. Màu thương hiệu (Primary Warm Honey Yellow)
| CSS Variable | Hex | Vai trò sử dụng |
| :--- | :---: | :--- |
| `--color-brand-yellow` | `#F5B800` | Màu chủ đạo (Logo Duro, nút hành động chính, vòng tiến độ, chấm nét 1) |
| `--color-brand-yellow-hover` | `#D99B00` | Trạng thái hover của nút chính |
| `--color-brand-yellow-active` | `#C28800` | Màu nền nút chính trạng thái nhấn (`:active` / pressed) đi kèm chữ `#1C1917` (`6.70:1` WCAG AA+) |
| `--color-brand-yellow-text` | `#854D0E` | Chữ, link, nhãn Hán Việt và icon tông vàng đậm trên nền sáng (`7.05:1` trên `#FFFFFF`, `6.57:1` trên `#FAF6EA` — chuẩn WCAG AA/AAA) |
| `--color-brand-yellow-bright` | `#FACC15` | Điểm nhấn phụ (icon sao đã lưu Sổ tay, huy hiệu Streak) |

### 2.3. Màu chữ & Quy tắc Tương phản Sinh tử (WCAG AAA)
| CSS Variable | Hex | Vai trò sử dụng |
| :--- | :---: | :--- |
| `--color-text-primary` | `#1C1917` | Mực chính (mục từ Kanji, tiêu đề, nghĩa chính, nét bút viết tay) |
| `--color-text-secondary` | `#57534E` | Mô tả phụ, câu dịch ví dụ, Furigana `<rt>`, nhãn mục |
| `--color-text-muted` | `#5F5953` | Placeholder tìm kiếm, bóng mờ Kanji mẫu, thời gian lịch sử (`6.39:1` trên `#FAF6EA` WCAG AA+) |
| `--color-text-on-yellow` | `#1C1917` | **BẮT BUỘC** dùng cho mọi chữ & icon đặt trên nền vàng (`~10.4:1` WCAG AAA) |

> [!CAUTION]
> **QUY TẮC TƯƠNG PHẢN BẮT BUỘC (KIỂM ĐỊNH TỰ ĐỘNG BẰNG AXE PLAYWRIGHT):**
> - **CẤM TUYỆT ĐỐI** đặt chữ hoặc icon màu trắng (`#FFFFFF`) trên bất kỳ nền màu vàng nào (`#F5B800`, `#FACC15`, `#C28800`, `#FEF3C7`, `#FEF9C3`). Mọi nội dung trên nền vàng bắt buộc dùng `--color-text-on-yellow` (`#1C1917`).
> - Tách biệt rõ hai vai trò: dùng `--color-brand-yellow-text` (`#854D0E`, lớp `text-brand-yellow-text`) cho chữ/icon/nhãn Hán Việt trên nền sáng; chỉ dùng `--color-brand-yellow-active` (`#C28800`, lớp `active:bg-brand-yellow-active`) cho nền nút bấm khi nhấn giữ.

### 2.4. Đường viền, Ngữ nghĩa & Cấp độ JLPT
- **Borders:** `--color-border-default: #EDE6D6` · `--color-border-strong: #D6CCB8` · `--color-border-focus: #F5B800` (kèm vòng sáng `0 0 0 4px rgba(245, 184, 0, 0.22)`).
- **Semantic:** Đúng / Thành công (`#15803D` trên `#DCFCE7`) · Cảnh báo / Cần ôn (`#9A3412` trên `#FFEDD5`) · Lỗi / Sai nét (`#B91C1C` trên `#FEE2E2`).
- **Badge JLPT:** **N5** (`#166534` / `#DCFCE7`) · **N4** (`#075985` / `#E0F2FE`) · **N3** (`#854D0E` / `#FEF9C3`) · **N2** (`#9A3412` / `#FFEDD5`) · **N1** (`#991B1B` / `#FEE2E2`).

### 2.5. Bảng 5 Trạng thái Màu Độ phủ Trí nhớ FSRS (`MasteryVisualState`)
Dùng thống nhất trên Bản đồ Độ phủ Kanji/Từ vựng, Đồ thị Bộ thủ – Thanh phù, Sổ tay và Hồ sơ học viên Admin theo **thang đơn sắc kem – vàng mật ong ấm** (*Warm Monochromatic Yellow-Cream Scale*, khớp 100% token `--color-mastery-*` & lớp `.duro-mastery-*` trong `apps/web/src/app.css` và `computeMasteryVisualState` trong `apps/web/src/lib/db/fsrs-scheduler.ts`):

| Cấp | Mã trạng thái & Lớp CSS | Điều kiện FSRS v5 | Màu nền (`-bg`) | Màu viền (`-border`) | Màu chữ (`-fg`) |
| :-: | :--- | :--- | :---: | :---: | :---: |
| **0** | `unseen` *(Chưa học)* · `.duro-mastery-unseen` | Chưa có trong `srsCards` hoặc `reps === 0` (`state === New`) | `#FFFFFF` | `#E7E0D0` | `#57534E` |
| **1** | `learning` *(Đang làm quen)* · `.duro-mastery-learning` | `Learning`/`Relearning` hoặc Stability $S < 3$ ngày (chưa quá hạn) | `#FFFDF7` | `#E5D3A3` | **`#1C1917`** |
| **2** | `memorizing` *(Đang ghi nhớ)* · `.duro-mastery-memorizing` | Review, $3 \le S < 21$ ngày, $R \ge 88\%$, chưa quá hạn | `#FEF9E7` | `#F2CF6B` | **`#1C1917`** |
| **3** | `fading_due` *(Sắp quên · Cần ôn / Có Ghost)* · `.duro-mastery-fading` | Đến hạn (`dueAt <= now`), Retrievability $R < 88\%$ hoặc có Ghost | `#FEF3C7` | `#E5A93B` *(viền trái `3px` `--color-mastery-fading-accent`: `#D97706`)* | `#854D0E` |
| **4** | `mastered` *(Đã khắc sâu)* · `.duro-mastery-mastered` | Review, Stability $S \ge 21$ ngày & $R \ge 88\%$, chưa quá hạn *(nhãn Burned khi $S \ge 120$ ngày)* | `#FDE68A` | `#F5B800` | **`#1C1917`** |

---

## 3. Typography Song ngữ Việt – Nhật & Công tắc Furigana Zero-CLS

- **Tiếng Việt & Giao diện:** `Be Vietnam Pro` (fallback: `Inter`, `system-ui`, `sans-serif`) — dấu tiếng Việt rõ nét ở mọi kích thước.
- **Tiếng Nhật (Kanji / Kana):** `Noto Sans JP` (fallback: `Hiragino Sans`, `Yu Gothic`, `sans-serif`).
- **Thang kích thước & Furigana (`<ruby class="duro-ruby">`):**
  - **Khung Kanji Tập viết / Hero Kanji:** `56px–72px` (hoặc Vector KanjiVG `viewBox="0 0 109 109"` trên nền ô kẻ chữ điền `田`/`米` nét đứt `#EDE6D6`).
  - **Mục từ chính (Headword):** `28px–32px`, `font-weight: 700`, `line-height: 1.5`.
  - **Văn bản Nhật có Furigana (`.jp-prose-ruby`):** `16px–18px`, **`line-height: 2.05`** để `<rt>` (`0.58em`, màu `#57534E`) luôn thoáng đãng, không bao giờ chạm dòng trên.
  - **Bật/Tắt Furigana Toàn cục `< 0.2ms` (`CLS = 0.000`):** Điều khiển qua thuộc tính `html[data-furigana="off"] ruby.duro-ruby > rt { opacity: 0; visibility: hidden; }` kết hợp inline script Zero-FOUC trong `app.html` — giữ nguyên chiều cao dòng, không dịch chuyển bố cục 1 pixel nào.

---

## 4. Kiến Trúc Bố Cục: Zero-Friction Hybrid App Shell 3 Vùng

Thay cho header truyền thống rời rạc, Duro v3.0 sử dụng khung **Hybrid App Shell 3 vùng** giữ cố định không unmount khi chuyển route trong `(app-shell)`:

1. **Vùng 1 — Left Navigation Rail (`232px` mở rộng ⇄ `72px` thu gọn, phím `[`, Zero-CLS):**
   - Nền trắng ấm `#FAF6EA` / `#FFFFFF`, viền phải `#EDE6D6`; thuộc tính `html[data-rail="collapsed"]` giữ cứng chiều rộng `72px` và ẩn nhãn văn bản ngay từ khung hình đầu tiên trước khi JS hydrate (`CLS = 0.000`).
   - Gồm Logo **Duro** (`#F5B800` + chữ `#1C1917`) và các nhóm điều hướng cốt lõi: `Tổng quan` (`/`), `Tra cứu` (`/search`), `Dịch & Tách từ` (`/translate`), `Tập chép Kanji` (`/kanji-studio`), `Ôn tập & Sổ tay` (`/study`), `Đọc báo` (`/reading`), `Phòng thi JLPT` (`/jlpt`), `Duro AI Sensei` (`/ai-sensei`). Mục đang mở dùng pill `#FEF3C7`, chấm nhấn `#F5B800` và chữ đậm `#1C1917`.
2. **Vùng 2 — Center Workspace & Sticky Mazii Omni-Search:**
   - Đỉnh vùng giữa luôn gắn dính (`sticky top-0 z-30`) thanh **Omni-Search** tích hợp: công tắc chiều `Nhật ⇄ Việt`, ô nhập nhanh (phím `/` hoặc `Ctrl+K`), gợi ý Romaji→Kana tức thì, nút Vẽ tay / Bộ thủ / Giọng nói, công tắc toàn cục `[あ Furigana]` và nút `[✨ Hỏi Duro AI]`.
   - Bên dưới là không gian nội dung chính tối ưu rộng thoáng (`max-w-[920px]` khi có Right Rail hoặc toàn chiều rộng khi ở `/kanji-studio` & `/jlpt/[examId]`).
3. **Vùng 3 — Adaptive Right Rail (`320px` trên Desktop `>= 1280px`) & Slide-over `AiSenseiDrawer` (`400px`):**
   - **Tự động thích ứng theo ngữ cảnh trang:**
     - Tại `/` & `/study/*`: Hiển thị **`<LearningProfileRail />`** chuẩn Figma (Vòng tiến độ mục tiêu JLPT, Chuỗi Streak 🔥, Biểu đồ cột 7 ngày, Hàng đợi "15 Phút Chống Quên" hôm nay).
     - Tại `/search`, `/translate`, `/reading/*`: Chuyển thành **`<ContextualStudyRail />`** chuẩn Mazii (Bóc tách từng chữ Kanji trong từ đang xem kèm Hán Việt, Trạng thái thẻ SRS, Lịch sử tra gần đây).
     - Tại `/kanji-studio` & `/jlpt/[examId]`: Tự động ẩn để nhường tối đa diện tích cho dải 10 ô tập chép hoặc khung thi Split-pane Dokkai.
   - **Ngăn kéo `AiSenseiDrawer` (`400px` Desktop / Bottom Sheet `82vh` Mobile):** Trượt mượt từ cạnh phải khi người học bấm `"✨ Hỏi Duro AI"` ở bất kỳ thẻ từ/ngữ pháp nào mà không làm mất trang đang đọc.
4. **Responsive Tablet & Mobile (`< 768px`):**
   - Thu gọn thành 1 cột thoáng sạch, thanh Omni-Search gọn ở đỉnh và **Mobile Bottom Navigation Bar 5 mục** cố định đáy màn hình (vùng chạm `>= 44×44px`, hỗ trợ `env(safe-area-inset-bottom)`).

---

## 5. Quy chuẩn Tương tác, Bo góc & Xuất Bản In Vector A4 (`@page`)

- **Bo góc & Đổ bóng ấm:** Thẻ chính `rounded-2xl` (`16px`), Nút/Input/Ô chữ điền `rounded-xl` (`12px`), Nhãn/Chip `rounded-full`; bóng đổ ấm nhẹ `--shadow-card: 0 4px 20px rgba(28, 25, 23, 0.04)`.
- **Đầy đủ 4 Trạng thái Màn hình:** *Data Ready*, *Empty State* (luôn có chip gợi ý tra nhanh `食べる`, `勉強`, `〜てもいい` & thẻ Từ vựng hôm nay), *Warm Skeleton Shimmer* (`#FAF6EA` → `#FEF9C3`) và *Friendly Error State* tiếng Việt.
- **Chuẩn In Vở Tập Chép Kanji PDF A4 (`@page { size: A4 portrait; margin: 0; }`):**
  - Portal `#duro-printable-worksheet` trực tiếp dưới `document.body`; khi in (`@media print`) ẩn toàn bộ phần tử anh em (`display: none !important;`), mỗi tờ `.duro-a4-print-page` dùng `position: static; width: 210mm; height: 297mm; break-after: page;` (`:last-child` đặt `break-after: auto`) với `-webkit-print-color-adjust: exact; print-color-adjust: exact;` và đường kẻ chữ thập Genkouyoushi vector sắc nét ở `300–1200 DPI`.
