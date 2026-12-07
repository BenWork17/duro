# Quy Tắc Dự Án Duro (Antigravity Project Rules)

Mọi agent làm việc trên repository **Duro** (`BenWork17/duro`) phải tuân thủ nghiêm ngặt các nguyên tắc sau:

## 1. Nguồn chân lý (Source of Truth)
- Luôn đọc [`docs/PRODUCT_SPEC.md`](../../docs/PRODUCT_SPEC.md) và [`docs/DESIGN_SYSTEM.md`](../../docs/DESIGN_SYSTEM.md) trước khi thiết kế, thêm tính năng hoặc chỉnh sửa giao diện.
- Tên chính thức của ứng dụng là **Duro**.

## 2. Nguyên tắc giao diện Trắng – Vàng
- Bám sát bảng màu trong `docs/DESIGN_SYSTEM.md`: nền trắng tinh (`#FFFFFF`) / trắng ấm (`#FFFDF7`) kết hợp màu vàng chủ đạo (`#F5B800`).
- **Cấm** dùng chữ màu trắng (`#FFFFFF`) trên nền màu vàng (`#F5B800`, `#FACC15`). Mọi chữ và icon đặt trên nền vàng phải dùng màu tối (`#1C1917`).
- **Không** dùng màu xanh dương của Mazii gốc và **không** sao chép mã nguồn, tài nguyên ảnh hoặc dữ liệu có bản quyền của bên thứ ba.
- Đảm bảo hỗ trợ tiếng Việt có dấu chuẩn (`Be Vietnam Pro` / `Inter`) và tiếng Nhật sắc nét (`Noto Sans JP`) với `line-height` đủ thoáng cho Furigana (`<ruby>`).

## 3. Ngôn ngữ & Trải nghiệm người dùng
- Toàn bộ giao diện hướng đến người Việt (`vi-VN`), dùng văn phong tiếng Việt tự nhiên, nhất quán thuật ngữ học tiếng Nhật (Âm On, Âm Kun, Hán Việt, Từ vựng, Ngữ pháp, Sổ tay, JLPT N5–N1).
- Mọi màn hình phải có đầy đủ các trạng thái: dữ liệu đầy đủ, trạng thái rỗng (có gợi ý tra nhanh), đang tải (skeleton) và trạng thái lỗi, đồng thời responsive tốt trên desktop và mobile.

## 4. Quy trình Git & Kiểm chứng chất lượng
- **Không** commit hoặc push trực tiếp vào nhánh `main`.
- Luôn tạo nhánh riêng theo quy ước: `feat/<ten-tinh-nang>`, `fix/<ten-loi>`, `docs/<ten-tai-lieu>`.
- Trước khi hoàn thành task hoặc mở Pull Request, bắt buộc chạy thành công các lệnh kiểm tra dự án (typecheck, lint, build và test nếu có).
- Khi mở Pull Request, điền đầy đủ theo mẫu `.github/PULL_REQUEST_TEMPLATE.md` và mô tả rõ cách kiểm tra tính năng.

## 5. Phiên khởi tạo đầu tiên (Khi repo chưa có mã nguồn)
- Nếu repository chưa được scaffold code ứng dụng, **trình bày bản kế hoạch kiến trúc và danh sách file sẽ tạo** để người dùng duyệt trước khi cài đặt framework và viết mã nguồn.
