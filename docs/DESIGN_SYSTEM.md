# Duro — Hệ Thống Thiết Kế (Design System: White & Warm Yellow)

## 1. Triết lý thiết kế (Design Direction)

- **Vibe chủ đạo:** **Utility-first Dictionary & Study Hub** — lấy cảm hứng từ sự gọn gàng, phản hồi nhanh và mật độ thông tin hợp lý của Mazii (`mazii.net/vi-VN`), giúp người học gõ là ra kết quả ngay, không rườm rà, không quảng cáo rối mắt.
- **Nhận diện màu sắc Duro:** Sử dụng **Trắng** làm không gian đọc chính để chữ Nhật (đặc biệt là Kanji nhiều nét và Furigana nhỏ) luôn sắc nét tuyệt đối, kết hợp **Vàng mật ong ấm (Warm Honey Yellow)** làm điểm nhấn thương hiệu tạo cảm giác năng động, thân thiện và dễ nhớ.
- **Chống chói & mỏi mắt:** Không dùng vàng neon chói gắt trên diện tích lớn; chỉ dùng vàng cho điểm nhấn định hướng (brand mark, tab đang chọn, nút hành động chính, viền focus, highlight nhẹ).

---

## 2. Bảng màu (Color Tokens)

### 2.1. Màu nền (Surfaces)
| Token | Hex | Vai trò sử dụng |
| :--- | :--- | :--- |
| `--bg-canvas` | `#FFFDF7` | Nền tổng thể toàn trang (trắng ấm siêu nhẹ, giảm chói khi học lâu) |
| `--bg-surface` | `#FFFFFF` | Nền thẻ kết quả tra cứu, thanh tìm kiếm, modal, popover |
| `--bg-subtle` | `#FAF6EA` | Nền khung phụ, bảng chia thể, khu câu ví dụ, hover nhẹ |
| `--bg-yellow-tint` | `#FEF9C3` | Nền highlight từ khóa tìm thấy, tab đang chọn dạng soft pill |
| `--bg-yellow-soft` | `#FEF3C7` | Nền thẻ ghi chú, mẹo ngữ pháp, trạng thái active nhẹ |

### 2.2. Màu thương hiệu (Primary Yellow)
| Token | Hex | Vai trò sử dụng |
| :--- | :--- | :--- |
| `--brand-yellow` | `#F5B800` | Màu chủ đạo (Logo mark, nút CTA chính, viền active, thanh nhấn) |
| `--brand-yellow-hover` | `#D99B00` | Trạng thái hover của nút chính |
| `--brand-yellow-active` | `#B47B00` | Trạng thái nhấn (pressed) & chữ nhấn vàng đậm trên nền trắng |
| `--brand-yellow-bright` | `#FACC15` | Điểm nhấn phụ (badge nổi bật, icon sao lưu sổ tay) |

### 2.3. Màu chữ (Typography & Contrast)
| Token | Hex | Vai trò sử dụng |
| :--- | :--- | :--- |
| `--text-primary` | `#1C1917` | Chữ chính (mục từ Kanji, tiêu đề, nghĩa chính) — độ tương phản cao trên nền trắng |
| `--text-secondary` | `#57534E` | Mô tả phụ, câu dịch ví dụ, nhãn mục |
| `--text-muted` | `#78716C` | Furigana phụ, placeholder ô tìm kiếm, thời gian lịch sử |
| `--text-on-yellow` | `#1C1917` | **BẮT BUỘC** dùng cho mọi chữ/icon đặt trên nền vàng (`#F5B800` / `#FACC15`) |

> **QUY TẮC TƯƠNG PHẢN BẮT BUỘC:**
> - **Tuyệt đối không** đặt chữ trắng (`#FFFFFF`) lên nền vàng (`#F5B800` / `#FACC15`) vì không đạt chuẩn tương phản WCAG.
> - Khi cần chữ màu vàng trên nền trắng (ví dụ link hoặc điểm nhấn chữ), dùng màu vàng nâu đậm `--brand-yellow-active` (`#A16207` hoặc `#B47B00`) để đảm bảo tỉ lệ tương phản >= 4.5:1.

### 2.4. Đường viền & Trạng thái (Borders & Semantic)
| Token | Hex | Vai trò |
| :--- | :--- | :--- |
| `--border-default` | `#EDE6D6` | Viền thẻ, đường kẻ phân tách (tông cát ấm đồng điệu với vàng) |
| `--border-strong` | `#D6CCB8` | Viền input mặc định |
| `--border-focus` | `#F5B800` | Viền focus ring (kèm bóng mờ `rgba(245, 184, 0, 0.25)`) |
| `--success` | `#15803D` / `#DCFCE7` | Đúng đáp án JLPT, đã thuộc flashcard |
| `--error` | `#B91C1C` / `#FEE2E2` | Sai đáp án, báo lỗi |

### 2.5. Badge cấp độ JLPT
| Cấp độ | Màu chữ | Màu nền |
| :--- | :--- | :--- |
| **N5** | `#166534` | `#DCFCE7` |
| **N4** | `#075985` | `#E0F2FE` |
| **N3** | `#854D0E` | `#FEF9C3` |
| **N2** | `#9A3412` | `#FFEDD5` |
| **N1** | `#991B1B` | `#FEE2E2` |

---

## 3. Typography (Tối ưu song ngữ Việt – Nhật)

- **Tiếng Việt & UI:** `Be Vietnam Pro` (fallback: `Inter`, `system-ui`, `sans-serif`) — dấu tiếng Việt cân đối, không bị xô lệch ở cỡ chữ nhỏ.
- **Tiếng Nhật (Kanji / Kana):** `Noto Sans JP` (fallback: `Hiragino Sans`, `Yu Gothic`, `sans-serif`) — nét Kanji rõ ràng, dễ phân biệt các chữ phức tạp.
- **Tỷ lệ cỡ chữ đề xuất:**
  - **Kanji chi tiết (Hero Kanji card):** `48px–64px`, `font-weight: 500`, nền ô kẻ caro mờ kiểu giấy tập viết tiếng Nhật (Genkouyoushi).
  - **Mục từ chính (Headword):** `28px–32px`, `font-weight: 700`, `line-height: 1.5`.
  - **Câu ví dụ tiếng Nhật có Furigana:** `16px–18px`, **`line-height: 1.9–2.1`** (bắt buộc đủ thoáng để `<rt>` Furigana không chạm vào dòng trên).
  - **Furigana (`<rt>`):** `0.55em–0.6em`, màu `--text-secondary`, không đậm.
  - **Nội dung nghĩa tiếng Việt:** `15px–16px`, `line-height: 1.65`.

---

## 4. Bố cục trang mẫu (Layout Architecture — Vibe Mazii)

### 4.1. Thanh điều hướng trên cùng (Top Header — cao 64px, dính cố định `sticky top-0`)
- **Trái:** Logo **Duro** (biểu tượng hình vuông bo góc màu `#F5B800` chứa chữ hoặc biểu tượng tối màu + wordmark **Duro** đậm `#1C1917`).
- **Giữa:** Các mục điều hướng chính gọn gàng: `Tra cứu` · `Dịch câu` · `JLPT` · `Sổ tay`. Tab đang mở có gạch chân hoặc pill màu vàng nhạt `#FEF3C7` với viền/chấm nhấn `#F5B800`.
- **Phải:** Nút bật/tắt **Furigana** nhanh (rất tiện cho người học N3–N1 muốn tự đọc Kanji) + lối tắt Flashcard.

### 4.2. Khu vực Thanh Tìm Kiếm Trung Tâm (Search Hero / Sticky Search Bar)
- Nằm nổi bật ngay dưới Header, chiều rộng tối đa `860px` căn giữa trên trang tra cứu, nền trắng `#FFFFFF`, viền `--border-strong`, khi focus chuyển viền `#F5B800` + shadow ấm nhẹ.
- **Bên trên / gắn liền ô tìm kiếm:** Dải tab chuyển nhanh loại tra cứu giống Mazii:
  - `Từ vựng` | `Kanji` | `Ngữ pháp` | `Câu ví dụ`
- **Bên trong ô tìm kiếm:**
  - Nút chuyển chiều ngôn ngữ (`Nhật ⇄ Việt`) nền `#FEF3C7` chữ `#1C1917`.
  - Ô nhập liệu lớn (`min-height: 52px`), placeholder rõ ràng (ví dụ: *"Nhập tiếng Nhật, Romaji hoặc tiếng Việt… (VD: 勉強, benkyou, học tập)"*).
  - Nút tiện ích bên phải: Xóa nhanh, Vẽ tay Kanji (icon bút), Nút **Tra cứu** nền `#F5B800` chữ `#1C1917`.

### 4.3. Lưới nội dung chính 2 cột (Desktop `max-w-[1200px]`, `gap-6`)
- **Cột trái (~68%–70% — Khu kết quả chính):**
  - Thẻ kết quả từ vựng đầu tiên nổi bật nhất, có nút loa phát âm, nút sao lưu vào Sổ tay (sáng màu `#F5B800` khi đã lưu), nhãn JLPT, âm Hán Việt, nghĩa theo nhóm, câu ví dụ highlight từ khóa bằng `#FEF9C3`, và khối mở rộng bảng chia thể.
- **Cột phải (~30%–32% — Sidebar hỗ trợ thông minh):**
  - **Khối Kanji trong từ:** Tự động bóc tách các chữ Kanji có trong từ đang tra (ví dụ tra `日本語` hiện 3 thẻ nhỏ `日 · 本 · 語` kèm Hán Việt; bấm vào nhảy ngay sang chi tiết Kanji).
  - **Lịch sử tra gần đây:** Danh sách chip/item gọn để bấm tra lại nhanh.
  - **Từ vựng mỗi ngày / Ôn nhanh:** 1 thẻ nhỏ gợi ý từ JLPT kèm nút nghe & lưu.

### 4.4. Responsive trên Mobile (`< 768px`)
- Chuyển về bố cục **1 cột**, thanh tìm kiếm thu gọn thông minh khi cuộn.
- **Bottom Navigation Bar** cố định dưới cùng gồm 4 mục (`Tra cứu`, `Dịch`, `JLPT`, `Sổ tay`) với vùng chạm tối thiểu `44×44px`.

---

## 5. Trạng thái giao diện & Micro-interactions

- **Empty State (khi chưa nhập từ):** Không để màn hình trống trơn — hiển thị các **chip gợi ý tra nhanh** (ví dụ `食べる`, `勉強`, `ありがとう`, `〜てもいい`, `日本`) + thẻ "Kanji hôm nay" + lịch sử gần đây.
- **Loading State:** Skeleton shimmer tông trắng kem (`#FAF6EA` -> `#FEF9C3` rất nhẹ), không dùng spinner thô.
- **No Results State:** Gợi ý kiểm tra lại gõ Romaji/Kana, thử đổi chiều Nhật ⇄ Việt hoặc chuyển sang tab Dịch câu.
- **Bo góc & Đổ bóng:** Card dùng `rounded-2xl` (`16px`), Input/Button dùng `rounded-xl` (`12px`), Badge dùng `rounded-full`; đổ bóng mềm ấm (`0 4px 20px rgba(28, 25, 23, 0.05)`).
