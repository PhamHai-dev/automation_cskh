# API bàn giao ca

Base path `/api/v1/shift-handovers`. Mọi thao tác yêu cầu đăng nhập. Ngày nghiệp vụ và giờ tự gửi dùng giờ Việt Nam.

| Method và path | Quyền | Request / kết quả |
|---|---|---|
| GET / | CTV, CS, MANAGE, ADMIN | Query `date=YYYY-MM-DD`. Trả `{ data: { shift, items, csOptions, ctvOptions } }`. CTV thấy việc của ca được giao. CS thấy việc của mình. MANAGE đọc theo nhóm. Mỗi dòng có `cvht_received` thể hiện CVHT đã bắt đầu xử lý, đã xử lý xong hoặc đã yêu cầu bổ sung. |
| GET /settings | ADMIN | Trả `{ data: { settings, ctvOptions } }`. `settings` là cấu hình trực hằng ngày hoặc null. |
| PUT /settings | ADMIN | `{ ctvId, startTime, endTime }`. Lưu cấu hình hằng ngày theo giờ Việt Nam. Giờ bắt đầu cũng là giờ tự gửi. |
| PUT /shifts/:date | ADMIN | `{ ctvId, autoSendTime, startTime?, endTime? }`. Tạo hoặc cập nhật ca. Các giờ dùng `HH:mm` hoặc null. Giờ kết thúc nhỏ hơn giờ bắt đầu là ca qua nửa đêm. Trả ca. |
| POST /items | CS, CTV | `{ date, origin, csId?, subjectCode?, subjectName?, enrollmentId?, issue, nightNote? }`. CS tạo nháp của mình với origin DAY. CTV dùng NIGHT và chọn CS đích trong ca được phân công. |
| PATCH /items/:id | CS, CTV | `{ action, version, ...fields }`. Action `edit`, `night_result`, `cvht_result`, `request_info`, `return_info`. Khi `night_result` chỉ gửi `situation`, hệ thống giữ ghi chú hiện tại. Mỗi action kiểm tra người phụ trách và version. |
| DELETE /items/:id | CS | `{ version }`. Xóa bản nháp ca ngày hoặc dòng đã được trả từ ca tối của chính CVHT, kiểm tra phiên bản và lưu dấu vết. Dòng đã gửi nhưng chưa trả vẫn được bảo vệ. Trả `{ data: { id } }`. |
| POST /send | CS | `{ ids: number[] }`. Gửi các dòng nháp của mình vào ca đã cấu hình, dời sang ca mở kế tiếp nếu ca gốc đã đóng. Gửi lại cùng ID không nhân bản. |
| POST /shifts/:date/close | CTV | Trả toàn bộ dòng đã nhận hoặc phát sinh về CVHT. Dòng chưa có tình trạng được trả là chưa hoàn thành. |
| GET /enrollments | CS | Query `search`. Tra cứu tối đa 20 ghi danh đang phụ trách với mã, tên và gói. |
| POST /import/preview | ADMIN | Multipart `file` (.xlsx). Trả dòng nguồn, kết quả ghép và định danh dòng. |
| POST /import/confirm | ADMIN | Multipart như preview, thêm `selected` là mảng JSON các định danh dòng. Server đọc lại file và ghi các dòng được chọn theo transaction. |

Kết quả dùng `{ data }`. Lỗi dùng định dạng chung của API. Trả 409 khi dữ liệu đã đổi, ca mất hiệu lực hoặc trạng thái không còn phù hợp.
