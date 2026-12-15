# Teacher API

Base: `/api/v1/teachers`

## Endpoints

### `GET /api/v1/teachers`

Protected endpoint for `ADMIN`, `MANAGE`, `CS`, and `TEACHER`. The list is always paginated server-side; when omitted, `page=1` and `pageSize=20` are applied. `search` searches teacher name/code/phone/email and linked account email. Optional filters are `active=true|false`, `teacher_type=VIETNAMESE|JAPANESE|OTHER`, and `account_status=HAS_ACCOUNT|NO_ACCOUNT|ACTIVE_ACCOUNT|LOCKED_ACCOUNT` (the aliases `PROVISIONED`/`UNPROVISIONED` are also accepted).

Response:

```json
{
  "data": [],
  "meta": { "page": 1, "pageSize": 20, "total": 0, "totalPages": 1 }
}
```

Invalid pagination, boolean, enum, or filter values return `400 VALIDATION_ERROR`/the standard error envelope. Search and filters are applied in the repository query before pagination; `total` is counted using the same filters.

### `GET /api/v1/teachers/me`

- Role: `TEACHER`.
- Scope: chỉ hồ sơ `Teacher` liên kết với `req.user.id` qua `Teacher.user_id`.
- Trả `404` nếu tài khoản chưa có hồ sơ giáo viên liên kết.
- Dùng cho Dashboard và trang Hồ sơ giáo viên.

### `PATCH /api/v1/teachers/me`

- Role: `TEACHER`.
- Scope: chỉ cập nhật hồ sơ của chính tài khoản đang đăng nhập.
- Chỉ chấp nhận `phone` và `email`. Chương trình, trình độ giảng dạy và các thông tin hồ sơ khác chỉ đọc ở endpoint này.
- Body phải có ít nhất một field; field ngoài contract bị từ chối.
- Thay đổi được ghi `AuditLog`.

### `DELETE /api/v1/teachers/{teacherId}`

- Chỉ `ADMIN` được xóa hồ sơ giáo viên. `teacherId` là số nguyên dương.
- Trả `204` và ghi `AuditLog` khi xóa thành công.
- Trả `400` nếu mã định danh không hợp lệ, `404` nếu hồ sơ không tồn tại và `409` nếu hồ sơ có tài khoản, lịch sử phân công lớp/buổi học hoặc đang được tham chiếu trong cấu hình đồng bộ.

### Other endpoints

- `GET /api/v1/teachers/{teacherId}`
- `POST /api/v1/teachers`
- `PATCH /api/v1/teachers/{teacherId}`
- `POST /api/v1/teachers/{teacherId}/account`

Admin và Manage có thể thiết lập hai trường tùy chọn khi tạo hoặc sửa hồ sơ.

- `teaching_program` nhận `KAIWA`, `JLPT`, `KAIWA_AND_JLPT` hoặc `null`.
- `teaching_level` nhận văn bản tối đa 191 ký tự sau khi bỏ khoảng trắng hai đầu, ví dụ `Kaiwa 3 + JLPT N2`. Gửi `null` để xóa trường.

Khi PATCH, các trường vắng mặt trong request được giữ nguyên. Hai trường được trả trong hồ sơ giáo viên, kể cả khi có giá trị `null`. `teacher_type` tiếp tục quản lý phân loại giáo viên Việt Nam, Nhật Bản hoặc Khác.

Khi lưu giáo viên đang hoạt động có chương trình dạy, hệ thống tạo nguồn điểm danh còn thiếu theo từng chương trình với lịch mặc định tắt. Giáo viên dạy cả hai chương trình có hai cấu hình vì mỗi chương trình dùng một mẫu riêng. Đổi mã giáo viên cập nhật nguồn tương ứng và giữ kết nối, mã nguồn và lịch sử. Nguồn tự tạo chưa kết nối và chưa có lịch sử được dọn khi xóa hồ sơ đủ điều kiện.

Teacher là User role `TEACHER`; thông tin nghiệp vụ riêng nằm trong TeacherProfile.
