# Bàn giao ca CVHT và CTV

- Status: DONE
- Started at: 2026-12-15
- Completed at: 2026-12-15
- Dependencies: Auth, User.roles, phạm vi CVHT và Prisma MySQL.
- Open questions: Không.

## Phạm vi và deliverables

- Bàn giao theo ca và người phụ trách, mỗi ngày một CTV trực.
- CVHT lưu nháp, gửi sớm hoặc để lịch tự gửi. CTV xem nhật ký, ghi việc phát sinh và chốt ca để trả toàn bộ việc. CVHT xác nhận, cập nhật xử lý hoặc yêu cầu bổ sung.
- Nhập các việc còn mở từ sheet 5, sheet 6 và hai tab nghiệp vụ của workbook CTV qua xem trước và xác nhận.
- CTV đăng nhập vào Bàn giao ca và thao tác theo ca được phân công. CVHT ghi việc theo tài khoản mình. Quản lý xem theo nhóm, ADMIN cấu hình CTV theo ngày và nhập Excel. [API](../api/shift-handovers.md)
- Tài khoản chỉ có role CTV được xem trang **Học viên**, **Báo cáo HV** và báo cáo chi tiết Kaiwa, JLPT của mọi CVHT. Các API ghi hồ sơ, ghi chú chăm sóc và báo cáo giữ quyền của từng vai trò hiện có.

## Test plan và exit criteria

- Áp migration chỉ thêm bảng/FK trên MySQL kiểm thử có schema cũ.
- Integration kiểm tra gửi sớm, gửi tự động, chốt ca, trả lại bổ sung, phạm vi role, phiên bản dòng và nhập lặp.
- Typecheck backend, build frontend, kiểm tra OpenAPI và Prisma.

## Implementation notes

- **Bàn giao ca** nằm ngay sau **Báo cáo HV** trong nhóm **Chăm sóc khách hàng** trên thanh điều hướng.
- Bảng **Ca ngày bàn giao** mở thêm dòng trống ngay khi dòng cuối có vấn đề. Khi rời dòng hoặc nhấn Enter, dòng đã nhập tự lưu. Cột CVHT hiển thị mã ngắn như **CVHT1**. Cột **Thao tác** có nút **Xóa** cho bản nháp của CVHT đang đăng nhập.
- Nút **Gửi CTV** trên bộ lọc gửi tối đa 200 bản nháp của CVHT khớp bộ lọc trong mỗi lần bấm.
- Trong ca đang mở, CTV được phân công có thể chọn **Kết quả** ngay ở dòng tự nhập của **Nhật ký trực ca tối**. Lựa chọn tự lưu và giữ việc ở đúng CVHT nhận.
- Việc CVHT gửi chỉ hiện trong **Bàn giao ca ngày** của CTV. **Nhật ký trực ca tối** dùng dòng nhập riêng cho việc CTV tự ghi trong ca. CTV chọn CVHT nhận và điền vấn đề, dòng tự lưu khi rời dòng hoặc nhấn Enter. **Chốt ca** trả cả việc nhận và việc phát sinh về **Nhật ký ca tối** của từng CVHT.
- Với tài khoản CTV, tab **Bàn giao ca ngày** đứng trước **Nhật ký trực ca tối** và được mở mặc định.
- Cột **Nhật ký trực ca tối** của CTV theo thứ tự **Ngày**, **Mã HV / lớp / GV**, **Tên**, **Vấn đề**, **CVHT**, **Xử lí**, **Kết quả**, **Thao tác**. **Xử lí** là trạng thái chỉ xem. Nó hiện **Đã tiếp nhận** khi CVHT lưu **Đang xử lý**, **Đã xử lý** hoặc gửi yêu cầu bổ sung từ **Nhật ký ca tối**. Trước đó, cột hiện **Chưa tiếp nhận**. **Kết quả** cho chọn **Hoàn thành** hoặc **Chưa hoàn thành** khi ca đang mở. CTV cập nhật Kết quả trực tiếp trên dòng, không mở form đồng bộ từ Bàn giao ca ngày.
- CVHT có thể xóa dòng mình phụ trách trong **Nhật ký ca tối** sau khi dòng đã được CTV trả về. Dòng đang gửi và chưa trả vẫn được bảo vệ. Xóa có xác nhận và lưu audit.
- Tab **Nhật ký ca tối** của CVHT dùng thứ tự cột của sheet **Nhật ký trực ca tối** trong `docs/data/import_data/data_ctv.xlsx`. Bảng có **CTV**, **Ngày**, **Mã học viên**, **Tên HV**, **Vấn đề**, **CVHT**, **Xử lý**, **Kết quả**, **Thao tác**. Ô A1 là lựa chọn người trực nên cột CTV hiển thị người trực của từng ca. Khi CVHT chưa ghi nội dung xử lý, cột Xử lý hiển thị ghi chú có nhãn CTV nếu có. Cửa sổ chi tiết giữ tình trạng ca tối, ghi chú và thời gian dự kiến xử lý.
- Khung **Tìm kiếm & bộ lọc** đặt ô tìm theo mã học viên hoặc lớp, tên và vấn đề ở đầu, kế đến là ngày. **Ca ngày bàn giao** hiển thị các việc theo ngày được chọn.

- Việc bàn giao có ID, ngày nghiệp vụ gốc, ca nhận thực tế, người phụ trách, trạng thái CTV và kết quả CVHT độc lập. Liên kết ghi danh được dùng khi xác định duy nhất hoặc người dùng chọn rõ.
- Việc đến sau khi ca đóng chuyển vào ca mở kế tiếp đã cấu hình. Dòng chưa ghi tình trạng lúc chốt được trả là Chưa hoàn thành. Phản hồi bổ sung được gửi riêng sau khi ca đã chốt.
- ID dòng Excel dựa trên ngày, hướng bàn giao, mã/tên, vấn đề và CVHT. Nhập lại kiểm tra cả ID theo định dạng cũ để tránh tạo bản sao. Việc cũ thiếu ca và tài khoản CTV vẫn vào danh sách xử lý của CVHT.
- Bỏ trường chương trình khỏi giao diện và API Bàn giao ca. Migration cho phép cột cũ nhận NULL để giữ giá trị lịch sử. Liên kết ghi danh vẫn dựa trên phạm vi CVHT.

## Triển khai

1. Áp các migration Bàn giao ca, gồm `20261215180000_shift_handovers` và `20261217090000_remove_shift_handover_program_requirement`, rồi sinh Prisma Client theo quy trình môi trường đích.
2. Trong **Người dùng & Phân quyền**, tạo tài khoản có role **CTV**.
3. Vào **Cấu hình hệ thống → Cộng tác viên trực ca tối**, chọn tài khoản và nhập giờ bắt đầu, kết thúc theo định dạng 24 giờ `HH:mm`. Cấu hình áp dụng hằng ngày. Giờ bắt đầu là giờ tự gửi. CTV chốt ca trên Web.
4. Vào **Nhập Excel**, chọn file, xem trước và xác nhận các dòng còn mở. CVHT trong file phải khớp mã tài khoản đang hoạt động.

## Kết quả kiểm tra

- Đăng nhập bằng tài khoản CTV trên QA cục bộ, đọc dữ liệu Kaiwa, JLPT và xác nhận API chặn ghi hồ sơ, chăm sóc và chuyên cần. Build frontend, 100 bài kiểm tra frontend, typecheck backend và 12 bài kiểm tra backend liên quan đều đạt.

- Tab Nhật ký ca tối đã được kiểm tra trên Chromium với API mô phỏng ở 1440, 768 và 390 px. Đã kiểm tra thứ tự cột, cuộn ngang, quyền xử lý của CVHT, quyền xem của ADMIN và các trạng thái đang tải, trống, lỗi và thử lại.
- Bản bỏ chương trình đạt kiểm tra Prisma, build frontend, typecheck backend, 100 bài kiểm tra frontend và 5 bài integration trên MySQL riêng. Đã kiểm tra giữ giá trị cũ khi áp migration, ghi việc mới không cần chương trình và nhận diện dữ liệu Excel đã nhập. Migration đã áp riêng trên MySQL QA cục bộ.
- Bản chỉnh Ca ngày bàn giao đạt build frontend, typecheck backend, 100 bài kiểm tra frontend và 5 bài integration trên MySQL kiểm thử. Kiểm tra render xác nhận sáu cột, nút Lưu ở dòng mới và Sửa, Xóa ở bản nháp cá nhân.
- Migration áp thành công trên MySQL kiểm thử với schema trước thay đổi. Ba bài integration, kiểm tra Prisma, hợp đồng OpenAPI, build backend/frontend và 17 bài kiểm tra frontend đều đạt.
- Hai workbook nguồn đã chạy qua xem trước với tài khoản CVHT mẫu. Kiểm tra render tĩnh theo role đạt. Phiên kiểm tra Edge headless hết thời gian chờ.
- Lint backend thiếu ESLint. Lint frontend thiếu cấu hình ESLint.
