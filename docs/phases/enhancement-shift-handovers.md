# Bàn giao ca CVHT và CTV

- Status: DONE
- Started at: 2026-12-15
- Completed at: 2026-12-15
- Dependencies: Auth, User.roles, phạm vi CVHT và Prisma MySQL.
- Open questions: Giờ tự gửi và CTV trực do ADMIN cấu hình theo ngày.

## Phạm vi và deliverables

- Kaiwa và JLPT dùng cùng module, mỗi ngày một CTV trực.
- CVHT lưu nháp, gửi sớm hoặc để lịch tự gửi. CTV xem nhật ký, ghi việc phát sinh và chốt ca để trả toàn bộ việc. CVHT xác nhận, cập nhật xử lý hoặc yêu cầu bổ sung.
- Nhập các việc còn mở từ sheet 5, sheet 6 và hai tab nghiệp vụ của workbook CTV qua xem trước và xác nhận.
- CTV đăng nhập vào Bàn giao ca và thao tác theo ca được phân công. CVHT ghi việc theo tài khoản mình. Quản lý xem theo nhóm, ADMIN cấu hình CTV theo ngày và nhập Excel. [API](../api/shift-handovers.md)

## Test plan và exit criteria

- Áp migration chỉ thêm bảng/FK trên MySQL kiểm thử có schema cũ.
- Integration kiểm tra gửi sớm, gửi tự động, chốt ca, trả lại bổ sung, phạm vi role, phiên bản dòng và nhập lặp.
- Typecheck backend, build frontend, kiểm tra OpenAPI và Prisma.

## Implementation notes

- **Bàn giao ca** nằm ngay sau **Báo cáo HV** trong nhóm **Chăm sóc khách hàng** trên thanh điều hướng.

- Việc bàn giao có ID, ngày nghiệp vụ gốc, ca nhận thực tế, người phụ trách, trạng thái CTV và kết quả CVHT độc lập. Liên kết ghi danh được dùng khi xác định duy nhất hoặc người dùng chọn rõ.
- Việc đến sau khi ca đóng chuyển vào ca mở kế tiếp đã cấu hình. Dòng chưa ghi tình trạng lúc chốt được trả là Chưa hoàn thành. Phản hồi bổ sung được gửi riêng sau khi ca đã chốt.
- ID dòng Excel dựa trên ngày, chương trình, hướng bàn giao, mã/tên, vấn đề và CVHT. Các dòng trùng, đã đóng, thiếu thông tin hoặc khác chương trình xuất hiện ở bản xem trước. Việc cũ thiếu ca và tài khoản CTV vẫn vào danh sách xử lý của CVHT.

## Triển khai

1. Áp migration `20261215180000_shift_handovers` và sinh Prisma Client theo quy trình môi trường đích.
2. Trong **Người dùng & Phân quyền**, tạo tài khoản có role **CTV**.
3. Vào **Bàn giao ca → Cấu hình ca**, chọn ngày, CTV, giờ trực và giờ tự gửi. CTV chốt ca bằng thao tác trên Web.
4. Vào **Nhập Excel**, chọn chương trình, xem trước và xác nhận các dòng còn mở. CVHT trong file phải khớp mã tài khoản đang hoạt động.

## Kết quả kiểm tra

- Migration áp thành công trên MySQL kiểm thử với schema trước thay đổi. Ba bài integration, kiểm tra Prisma, hợp đồng OpenAPI, build backend/frontend và 17 bài kiểm tra frontend đều đạt.
- Hai workbook nguồn đã chạy qua xem trước với tài khoản CVHT mẫu. Kiểm tra render tĩnh theo role đạt. Phiên kiểm tra Edge headless hết thời gian chờ.
- Lint backend thiếu ESLint. Lint frontend thiếu cấu hình ESLint.
