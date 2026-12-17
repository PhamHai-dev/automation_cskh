# Phase 4 — ClassSession + Attendance

- Status: COMPLETED
- Started at: 2026-09-18
- Completed at: 2026-09-18
- Dependencies: Phase 3 DONE
- Open questions: None.

## Checklist chi tiết

### 4.1 ClassSession

- [x] create/update/cancel session
- [x] session_number rule theo Q-003 (unique trong class)
- [x] date/start/end/teacher/status
- [x] validate class relation

### 4.2 Attendance

- [x] điểm danh một học viên
- [x] bulk attendance cho lớp/session
- [x] unique EnrollmentClass + ClassSession
- [x] sửa attendance có audit
- [x] enforce enrollmentClass thuộc đúng class/session

### 4.3 Source rules

- [x] `learning_system`: CS theo scope được phép import/nhập theo spec.
- [x] `zoom`: Teacher là nguồn chỉnh sửa chính theo spec.

  Chi tiết quyền theo docs, không suy đoán.

### 4.4 Business rule

- [x] Attendance status: A/B/C/D/E
  - consume session
  - completed
  - không completed
  - trigger automation (chưa implement sau Q-002)

### 4.5 Frontend

- [x] ClassSession list/calendar/table mức cần thiết.
- [x] Attendance sheet-like UI cho một session.
- [x] Ma trận Điểm danh theo Lịch Ngày (Attendance Matrix by Calendar Dates):
  - Hiển thị theo Thứ & Ngày trong lịch (bỏ số thứ tự buổi 1, 2...).
  - Mặc định Tháng hiện tại, bộ lọc chuyển đổi nhanh Tuần / Tháng / Năm.
  - 11 cột thông tin học viên & lớp học cố định bên trái (loại bỏ cột *"Chỉ số chuyên cần ĐH % và BT %"*).
  - Cố định 3 cột định danh (`#`, `Mã HV`, `Họ và tên`) nền đục kèm đổ bóng nhẹ chống đè chữ khi cuộn ngang.
- [x] Ma trận Điểm danh lọc theo Sale tại Tab Quản lý Ghi danh (`/enrollments`).
- [x] Bulk marking trực tiếp qua click ô ngày: `X` (Có mặt), `A` (Nghỉ phép), `B` (Bảo lưu), `C` (Nghỉ không phép), `D` (GV nghỉ), `E` (Lỗi kỹ thuật).
- [x] Status legend A/B/C/D/E.
- [x] Read-only state theo role/source.
- [x] Lịch sử tài khoản thuần `TEACHER` chỉ hiển thị `teacher_status`, bài học, ghi chú GV và `cs_note`; không hiển thị CSKH/final/reconciliation/admin resolution.
- [x] Backend role-shape Attendance cho pure teacher ở class/session/list/write và teacher tracking; tài khoản đa vai trò giữ contract cũ.
- [x] Lịch sử GV không có checkbox, bulk action, tạo ca, sửa hoặc xóa; các thao tác ghi nằm ở `Nhập điểm danh`.
- [x] Confirmation khi sửa dữ liệu cũ nếu policy quy định.

## API contract

Đã cập nhật `docs/api/attendance.md` và `docs/api/openapi.yaml`.

## Test plan

- [x] duplicate attendance bị chặn.
- [x] cross-class attendance bị chặn.
- [x] role/source authorization.
- [x] create/update/cancel session.
- [x] business-rule unit tests sau Q-002.
- [x] responsive attendance table.

## Exit criteria

- [x] Q-002 resolved hoặc phần phụ thuộc bị đánh dấu BLOCKED, không tự đoán.
- [x] Q-003 resolved.
- [x] Attendance source/role rules pass.
- [x] Audit data changes đủ theo spec.

- [x] API contract/docs liên quan đã đồng bộ với implementation.

## Implementation notes

- Module `class-sessions` được tạo đầy đủ (routes, controller, service, repository, schema, types)
- Module `attendance` được tạo đầy đủ (routes, controller, service, repository, schema, types)
- Audit logging được thêm vào service với `prisma.auditLog.create`
- Bulk attendance sử dụng Prisma transaction
- Integration tests pass: 13/13

## Changes from original plan

1. **Ma trận Điểm danh theo Ngày thay vì số thứ tự Buổi:** Chuyển đổi từ cột Buổi 1, 2, 3... sang Thứ & Ngày thực tế của tháng để khớp chính xác dữ liệu thực tế tại Sheet 3 (`3.Chấm buổi`).
2. **Loại bỏ cột Chỉ số chuyên cần:** Bỏ cột *"Chỉ số chuyên cần ĐH % và BT %"* trên ma trận điểm danh theo yêu cầu người dùng.
3. **Ma trận lọc theo Sale:** Áp dụng ma trận điểm danh vào Tab Quản lý Ghi danh (`/enrollments`) để nhân viên CSKH/Sale quản lý điểm danh học viên do mình phụ trách theo thời gian thực.

## Reconciliation enhancement — 2026-10-11

- [x] Hàng chờ kiểm tra đồng thời state lưu và cặp trạng thái GV/CSKH; không tính record chưa có ý kiến từ cả hai bên.
- [x] API pending trả giáo viên active được phân công qua `ClassTeacher`.
- [x] UI đối soát có cột Giáo viên và bảng/hành động tách theo Chờ CSKH, Chờ GV, Tất cả.
- [x] Backend typecheck và frontend build pass.
- [x] Integration flow mới cho invariant pending/assigned teacher pass; hai lỗi Flow 4 Excel fixture và cleanup FK là lỗi test có sẵn ngoài phạm vi.

## Agent notes

Đọc `docs/product/business-rules.md` trước. Khi sửa Prisma dùng `prisma-schema-guard`; khi tạo/sửa API dùng `api-module-scaffold`.

## UI follow-up — 2026-11-25

- [x] Nhập điểm danh Theo học viên/Theo lớp dùng chung dropdown, không tách UI theo vai trò.
- [x] + chỉ mở menu; chọn trạng thái mới tạo/tái sử dụng ca và lưu điểm danh.
- [x] `-` gỡ ca điểm danh của học viên/phía hiện tại; giữ các nguồn/học viên khác.
- [x] Trigger/menu gọn, có màu trạng thái, không icon; thêm regression tests cho deferred create, reset và tái sử dụng session.
- [ ] Browser desktop/tablet/mobile chưa nghiệm thu do CDP navigation timeout; không tự thử lại khi chưa có xác nhận.

## Shared learning filters và permission audit — 2026-11-25

- [x] Dùng một `FilterBar` ba hàng cho Học viên, Báo cáo học tập/JLPT, Học viên của tôi và Lớp học/Điểm danh; toolbar trước tên cột chuyển vào hàng 2, hàng 3 luôn hiển thị.
- [x] Cho phép chọn và sao chép văn bản trong bảng Học viên của tôi.
- [x] Trang Điểm danh & Lớp học hiển thị cột Mã GV cạnh cột Giáo viên ở cả dòng lớp và dòng học viên.
- [x] Checkbox lịch/ca và ngày có buổi học có nhãn; pure TEACHER không thấy teacher name/code filter; CVHT options lấy từ metadata/data đã scope, không thêm mã mẫu.
- [x] Sửa scope lớp multi-role theo union; thêm 5 unit tests DB-independent cho ADMIN, CS/MANAGE, TEACHER, union và empty scope.
- [x] 39 frontend regression tests, backend typecheck, frontend build và diff check đạt.
- [ ] Browser responsive QA còn chặn bởi navigation timeout; lint còn chặn bởi cấu hình/executable ESLint của workspace.

## Filter ordering follow-up — 2026-11-25

- [x] Hiển thị/Cột hiển thị đầu hàng 2, ngày/kỳ cuối hàng; bỏ daily match GV khỏi hàng 2 cả hai chế độ xem.
- [x] Hàng 1 co giãn theo không gian và gap cố định; responsive wrap, giữ nguyên drawer và bulk action theo selection.
- [x] 42/42 frontend regression tests và production build (gồm TypeScript) đạt, gồm 3 test bổ sung cho thứ tự/sizing; menu cột giới hạn theo nhóm/viewport.
- [ ] Browser desktop/tablet/mobile chưa trực tiếp nghiệm thu do blocker navigation timeout trước đó; lint thiếu ESLint config.

## Lịch sử & Bảng tháng — 2026-12-01

- [x] Theo học viên và Theo lớp học mở trực tiếp bảng với bộ chọn Theo tuần/Theo tháng. Đã gỡ chế độ Nhật ký buổi học.
- [x] Chú giải trạng thái đối soát nằm dưới bảng. Ô chưa có kết quả dùng `–`. Ghi chú cũ vẫn mở được khi ô chưa có kết quả.
- [x] Ca chung tiếp tục được tái sử dụng khi lưu điểm danh. Gỡ lượt chấm cuối của học viên làm biến mất mã của học viên trong lịch sử và giữ dữ liệu phía còn lại hoặc của các học viên khác.
- [x] Kiểm tra hồi quy cho ô trống, nhiều ca, phạm vi giáo viên, ghi chú và các bộ lọc trạng thái còn lại.
- [x] 75/75 bài kiểm tra frontend, TypeScript và bản build Vite đạt. Mẫu trình duyệt dùng các component thật ở 1440, 768 và 390 px đạt, gồm cả trạng thái bảng trống.
- [ ] Trình duyệt toàn trang bị timeout khi đọc DOM. Lint bị chặn do workspace thiếu cấu hình ESLint.

## Đồng nhất bộ lọc điểm danh — 2026-12-12

- [x] Đối soát và Việc cần xử lý dùng khung lọc Học viên, đưa ô ngày xuống hàng riêng và hiển thị tổng ở góc trên bên phải.
- [x] Cụm Ngày học ở Đối soát giữ dropdown và ô ngày cùng hàng khi đủ chiều rộng.
- [x] Nút thu gọn/mở rộng lớp nằm cạnh ô ngày ở bên phải hàng hiển thị. Gỡ trang Lịch dạy độc lập và dùng Lịch sử điểm danh theo tuần để mở lịch từ dashboard giáo viên.

## Lịch sử điểm danh theo tuần cho giáo viên — 2026-12-11

- [x] Tài khoản thuần TEACHER xem lịch theo ca trong tuần bằng bố cục dùng chung với Lịch dạy. Truy vấn danh sách lớp hiện có lấy trọn tuần theo bộ lọc.
- [x] Chi tiết ca hiển thị trạng thái giáo viên, bài học và ghi chú theo quyền hiện có. Nút Đến Nhập điểm danh mở và đánh dấu đúng ca trong bảng của lớp.
- [x] Chromium với API giả lập đạt ở 1440, 768 và 390 px. Kiểm tra lớp ngoài trang đầu, hai ca cùng ngày, lọc ngày trống, thử lại khi tải lỗi, chi tiết chỉ đọc và mở đúng ca trên bảng nhập.

## Chọn chương trình — 2026-12-01

- [x] Lớp học/Điểm danh, Học viên của tôi và Đối soát điểm danh mặc định Kaiwa và cho phép chọn JLPT. Đổi chương trình đưa bảng về trang đầu. Xóa các bộ lọc bổ sung giữ chương trình đang chọn.
- [x] Danh sách lớp lọc trước phân trang theo `Class.program_type` trong phạm vi quyền hiện có.
- [x] API danh sách và chi tiết trả `Class.program_type` để trang Điểm danh của giáo viên hiển thị đúng lớp đã phân công.
- [x] Danh sách ghi danh trả mã ca cho từng bản ghi điểm danh để chế độ Theo học viên hiển thị đúng lượt chấm CVHT.

## Thao tác chỉnh sửa lớp — 2026-12-07

- [x] ADMIN/MANAGE quản lý giáo viên trong hộp Chỉnh sửa lớp theo quyền hiện có. Hộp thoại hiển thị Thông tin lớp và Giáo viên thành hai cột trên desktop, xếp dọc trên màn hình hẹp.
- [x] Form đặt Mã lớp học trước Tên lớp học, yêu cầu mã có nội dung trước khi lưu và giữ gợi ý mã lớp.
- [x] Nhãn trường trong hộp sửa lớp viết theo kiểu câu. Hàng tìm kiếm ở Điểm danh & Lớp học co giãn để các ô lọc nhanh và nút Bộ lọc nâng cao nằm cùng hàng khi đủ chỗ.
- [x] Phân công giáo viên có hai ô lọc theo mã và tên. Chọn một kết quả điền cả hai ô và lấy đúng ID giáo viên.

## Trạng thái và khoảng lọc — 2026-12-12

- Điểm danh & Lớp học dùng sáu trạng thái Kaiwa hoặc Active/Deactive của ghi danh JLPT. Cả hai chế độ theo học viên và theo lớp lọc trước phân trang.
- Các bộ lọc ngày và số buổi dùng Bằng mặc định và cho phép chọn Từ … đến.
- Ô tìm kiếm ưu tiên 28rem, các ô lọc nhanh phân bố theo `space-between` và tự xuống hàng khi thiếu chỗ.
