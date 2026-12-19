# Phase 3 — Student / Enrollment / Class / Teacher Core

- Status: COMPLETED
- Started at: 2026-09-18
- Completed at: 2026-09-18
- Dependencies: Phase 2 DONE
- Open questions: Q-001 có thể ảnh hưởng external ID/import readiness.

## Mục tiêu

Form chỉnh sửa từ bảng Học viên và Báo cáo HV dùng các cột theo chương trình của ghi danh và gửi phần dữ liệu đã thay đổi. [API học viên](../api/students.md)

Có core CRUD và quan hệ nghiệp vụ của Sheet 1 trước khi điểm danh/import tự động.

## Checklist chi tiết

- [x] Form sửa lớp cho phép đổi chương trình trong phạm vi ADMIN/MANAGE và báo lỗi nếu có ghi danh khác chương trình đích.

### 3.1 Student

- [x] create/read/update/search
- [x] duplicate handling theo phone/email/external rule đã chốt

### 3.2 Enrollment

- [x] create/read/update/status
- [x] assign/reassign CS đúng scope
- [x] package relation
- [x] total sessions/start/end/status

### 3.3 Package

- [x] CRUD/admin/manage theo permission đã chốt

### 3.4 Teacher

- [x] TeacherProfile
- [x] list/search teacher
- [x] ADMIN có thể xóa hồ sơ chưa có liên kết từ danh sách giáo viên, qua hộp xác nhận và audit.

### 3.5 Class

- [x] CRUD class
- [x] attendance_source
- [x] schedule relation

### 3.6 ClassTeacher

- [x] gán GV
- [x] giữ history bằng active/start/end nếu model có

### 3.7 EnrollmentClass

- [x] add enrollment vào class
- [x] transfer class
- [x] close current class membership
- [x] đi tiếp level trong cùng enrollment
- [x] không mất history

### 3.8 Frontend

- [x] Student list + filter/search.
- [x] Student detail.
- [x] Enrollment detail/history.
- [x] Class list/detail.
- [x] Teacher/class assignment UI.
- [x] EnrollmentClass timeline/history rõ ràng.
- [x] Reusable DataTable/FilterBar/PageHeader.

### 3.9 Permission/data scope

- [x] CS chỉ enrollment được giao.
- [x] Manage team scope.
- [x] Teacher chỉ class được phân công cho view phù hợp.
- [x] Admin full.

## API contract

Trước implementation backend/frontend, cập nhật:

- `docs/api/students.md`
- `docs/api/enrollments.md`
- `docs/api/packages.md`
- `docs/api/teachers.md`
- `docs/api/classes.md`
- `docs/api/cs-groups.md` nếu có reassign/team API
- `docs/api/openapi.yaml`

Không để frontend tự đoán cấu trúc Student/Enrollment/Class response.

## Test plan

- CRUD integration tests.
- Reassign CS authorization.
- Transfer class không ghi đè history.
- Không thể tạo active EnrollmentClass duplicate sai rule.
- UI responsive/table overflow.

## Không làm

- Không chấm buổi.
- Không import Excel production.
- Không Zalo.

## Exit criteria

- [x] Core Sheet 1 structure dùng được bằng CRUD.
- [x] Chuyển lớp giữ đúng history.
- [x] Data scope tests pass.
- [x] UI dùng design system.

- [x] API contract/docs liên quan đã đồng bộ với implementation.

## Implementation notes

- Cập nhật 2026-12-07: thêm Chương trình dạy và Trình độ giảng dạy vào hồ sơ giáo viên. Nhập 115 dòng Excel thành 112 hồ sơ trong QA, gộp theo mã giáo viên và giữ hai hồ sơ trùng tên nhưng khác mã.
- Áp dụng riêng migration `20261207110000_add_teacher_teaching_fields` trong QA vì cơ sở dữ liệu có các migration cũ chưa được ghi nhận. Hồ sơ mới đặt trạng thái đang giảng dạy theo danh sách nguồn. Email, điện thoại và tài khoản để trống khi file không cung cấp.

- Maintenance 2026-11-25 sau merge ưu tiên local: giữ bộ lọc learning/menu cột và cấu trúc lớp/học viên; bổ sung tùy chọn FilterBar remote và metadata bố cục bảng. Không đổi API/schema/quyền hoặc rule điểm danh.
- Kiểm tra maintenance: frontend build/TypeScript và 61/61 tests đạt; lint bị chặn do thiếu config. Browser TEACHER read-only kiểm tra trang điểm danh/menu cột, console không lỗi; chưa nghiệm thu đủ responsive do resize không đạt viewport yêu cầu và không có quyền Inbox/admin. Không migration/push.

- Cập nhật 2026-11-20: bổ sung lưu trữ mềm Student (`deleted_at`, `deleted_by_id`) qua `DELETE /api/v1/students/{studentId}`, chỉ `ADMIN`.
- Danh sách/chi tiết nghiệp vụ và các module liên quan chỉ đọc Student active; lịch sử Enrollment/Class/Attendance/Care/Messaging không bị xóa khỏi DB.
- Trang Hồ sơ học viên bỏ nút chuyển CVHT ở header và từng dòng, bỏ sticky cột Thao tác, thêm icon lưu trữ có modal xác nhận cho Admin.

## Changes from original plan

### Bộ cột Kaiwa và JLPT — 2026-12-07

- Hồ sơ Kaiwa tham chiếu `Tổng`. Hồ sơ JLPT tham chiếu `Data JLPT_Inhouse!A:Y` ở mẫu có Mã GV và `A:X` ở mẫu cũ, rồi tra số buổi trong `Setting`. Các cột đặc thù chỉ được chọn khi đang ở chương trình tương ứng.
- **Gói học** dùng `Tổng!K` hoặc `Data JLPT_Inhouse!J`. **Trạng thái HV** dùng `Tổng!D` hoặc `Data JLPT_Inhouse!C`. **Trạng thái** dùng `Tổng!V` hoặc `Data JLPT_Inhouse!O`. Trường nghiệp vụ của `Data JLPT_Inhouse!S` dùng nhãn **Trạng thái ghi danh** trong form, bộ lọc và báo cáo.
- Báo cáo HV dùng mốc trong `1.Chăm sóc` với Kaiwa và `Data JLPT_Inhouse!Z:BE` ở mẫu JLPT mới hoặc `Y:AZ` ở mẫu cũ. Báo cáo cá nhân tải chuyên cần theo đúng ghi danh đã chọn.
- Kiểm tra trình duyệt với dữ liệu giả lập ở 390, 768 và 1440 px đã xác nhận bộ cột, menu cột và đường dẫn đến đúng ghi danh. Kiểm thử tích hợp đồng bộ trên MySQL tạm và kiểm tra riêng ánh xạ AC/AZ từ dữ liệu hiện tại và dữ liệu cũ đều đạt.


### Trạng thái và khoảng lọc — 2026-12-12

- Hồ sơ học viên và Báo cáo HV lọc Kaiwa theo sáu trạng thái học. JLPT và Báo cáo chuyên cần JLPT lọc theo Active/Deactive của ghi danh. Trạng thái ghi danh vẫn dùng trong form và dữ liệu nghiệp vụ.
- Các bộ lọc ngày, số buổi và năm sinh dùng Bằng hoặc Từ … đến. Các liên kết với giá trị từ/đến cũ tiếp tục mở được.

## Agent notes

Khi tạo/sửa API module: áp dụng `.agents/skills/api-module-scaffold/SKILL.md`; khi sửa Prisma: áp dụng `prisma-schema-guard`.
