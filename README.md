# Duro — Nền Tảng Học Tiếng Nhật & Từ Điển Nhật–Việt Siêu Tốc (v3.0)

**Duro** là nền tảng web tra cứu từ điển Nhật–Việt / Việt–Nhật và học tiếng Nhật tốc độ tức thì (`< 0.4s` tải trang đầu, `< 2ms` truy vấn từ điển Backend, `120fps` viết chữ Hán không Virtual DOM), sạch quảng cáo dành cho người Việt ở mọi trình độ (JLPT N5–N1).

Ứng dụng kết hợp trải nghiệm tra cứu thần tốc kiểu Mazii trên **100% nguồn dữ liệu mở hợp pháp**, bố cục **Zero-Friction Hybrid App Shell 3 vùng** lấy cảm hứng từ *Figma Learning Profile* trên ngôn ngữ thiết kế **Trắng – Vàng mật ong ấm (`#FFFDF7` / `#FFFFFF` – `#F5B800`, chữ tối `#1C1917` chuẩn WCAG AAA)**, cùng **3 trụ cột học thuật mới** liên kết khép kín.

---

## Kiến trúc Monorepo Tách Tầng (`Svelte 5` ⇄ `Go 1.24`)

```text
duro/
├── apps/
│   ├── web/            # Svelte 5 (100% Runes) + SvelteKit 2 + Vite 6 + Tailwind CSS v4
│   │                   # Dexie.js (12 bảng IndexedDB) + ts-fsrs (FSRS v5) + ES Web Workers
│   └── api/            # Go 1.24 (CGO_ENABLED=0) + Chi v5.5 + Kagome v2 (IPADIC)
│                       # modernc.org/sqlite (FTS5 mmap 512MB) + google.golang.org/genai
├── docs/
│   ├── PRODUCT_SPEC.md # Đặc tả 12 phân hệ Mazii + 3 trụ cột mới & lộ trình M1 -> M4
│   └── DESIGN_SYSTEM.md# Hệ màu Trắng–Vàng (75:18:7), Hybrid App Shell 3 vùng, 5 màu Mastery & In A4
├── Makefile            # Điều phối dev, seed, build, test, lint toàn monorepo
├── docker-compose.yml  # Khởi chạy trọn bộ Go API (:8080) + SvelteKit Web (:4173)
└── pnpm-workspace.yaml # Workspace pnpm quản lý các gói frontend
```

### Điểm nhấn Kỹ thuật & Học thuật
1. **12 Phân hệ Tương đương Mazii Web (100% Open Data Sạch Bản quyền):** 5 tab tra cứu (`Từ vựng`, `Hán tự`, `Ngữ pháp`, `Câu mẫu`, `Nhật–Nhật`), Romaji⇄Kana (`wanakana`), tiếng Việt không dấu & Âm Hán Việt, khôi phục từ đã chia (**De-inflection**) & chia tự động **15 thể**, Pitch Accent, tra 214 bộ thủ, vẽ tay Canvas trên Web Worker, Voice STT, OCR, Dịch & tách từ 5.000 chữ bằng `kagome/v2` (`< 4ms`), Global Quick-Lookup Popover, Đọc báo phân cấp (`Duro Easy/Hard News`), Phòng thi thử JLPT CBT đủ 4 kỹ năng (gồm cả *Choukai* & Split-pane *Dokkai*), Sổ tay 2 tầng **BYOD Import (CSV/TSV/Anki)** và chuyển **Họ Tên Việt → Katakana**.
2. **Trụ cột Mới 1 — Gia sư Duro AI Sensei:** Ngăn kéo trượt `400px` & phòng `/ai-sensei` với 4 chế độ (Micro-Tutor 1 chạm, Kaiwa Roleplay N5–N1 3 Missions, Chấm độ tự nhiên & đổi 3 thanh ghi *Tameguchi/Teineigo/Keigo*, Hội thoại Socratic ôn từ sắp quên). Backend Go tự động nhận diện khóa `GEMINI_API_KEY` chuẩn (`AIza...`), khóa Vertex AI Express Mode (`AQ....`), hoặc fallback mượt sang `SmartLocalDemoProvider` kèm SHA-256 SQLite Cache.
3. **Trụ cột Mới 2 — Vở Tập Chép Kanji Điện Tử (`/kanji-studio`) & Xuất PDF A4:** Dải 5/10/15/∞ ô `田`/`米` theo **Giàn giáo Giảm dần 3 Giai đoạn** + **Rèm che Trí nhớ** + đề bài từ ghép khuyết chữ, vẽ mượt `120Hz` (Catmull-Rom Spline), chấm nét **5 cổng + Discrete Fréchet $32\times 32$**, và xuất **PDF Vở Tập Chép A4 Vector (`@page`, `0 KB` font bloat)**.
4. **Trụ cột Mới 3 — Hệ thống hóa Kiến thức & Chống Quên FSRS v5 (`/study`):** Động cơ `ts-fsrs` ⇄ `go-fsrs` đồng bộ toán học 19 trọng số, Đồ thị Bộ thủ – Thanh phù (quy luật **Hán Việt ⇄ Âm On**), Ma trận 12 trục Ngữ pháp đối chiếu, Bản đồ Độ phủ 5 trạng thái màu, Ghost Reviews (trần 15), Leech Clinic 3 phút, Thang 6 bậc đa giác quan & Chu trình **"15 Phút Mỗi Ngày (70/20/10)"**.

---

## Khởi chạy Nhanh (Quickstart)

### Yêu cầu môi trường
- **Go:** `>= 1.24` (`CGO_ENABLED=0`)
- **Node.js:** `>= 22` & **pnpm:** `>= 10`

### Thiết lập & Phát triển cục bộ

```bash
# 1. Sao chép cấu hình biến môi trường (tùy chọn điền GEMINI_API_KEY trong .env.local)
cp .env.example .env.local

# 2. Cài đặt gói phụ thuộc Frontend & xác nhận Go modules
pnpm install
cd apps/api && go mod download && cd ../..

# 3. Biên dịch cơ sở dữ liệu từ điển mở mẫu (duro_dict.db) và chạy song song API (:8080) + Web (:5173)
make seed
make dev
```

### Kiểm thử & Đóng gói Chất lượng

```bash
make lint   # go vet + svelte-check --fail-on-warnings + eslint
make test   # go test -race ./... + vitest run
make build  # Build static Go binary (apps/api/bin/duro-api) + SvelteKit production bundle
```

---

## Tài liệu Nguồn chân lý (Source of Truth)

1. [`docs/PRODUCT_SPEC.md`](docs/PRODUCT_SPEC.md) — Đặc tả sản phẩm toàn diện (12 phân hệ Mazii + 3 trụ cột mới, hợp đồng dữ liệu mở, kiến trúc Monorepo & lộ trình 4 giai đoạn).
2. [`docs/DESIGN_SYSTEM.md`](docs/DESIGN_SYSTEM.md) — Hệ màu Trắng – Vàng mật ong (75:18:7), chuẩn WCAG AAA chữ tối `#1C1917` trên nền vàng, Hybrid App Shell 3 vùng Figma, 5 màu Mastery & quy tắc in A4 Vector.
3. [`.agents/rules/project-standards.md`](.agents/rules/project-standards.md) — Quy tắc phát triển và kiểm định bắt buộc cho mọi đóng góp mã nguồn trên nhánh riêng (`feat/*`, `fix/*`, `docs/*`).
