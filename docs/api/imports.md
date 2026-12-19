# Import / Export API

Base URL: `/api/v1/imports`

Quyền truy cập: Bắt buộc đăng nhập (`authenticate`). Cho phép tất cả các quyền `ADMIN`, `MANAGE`, `CS`, `TEACHER` theo quyết định Q-013. Áp dụng Data Scope: CS chỉ import/ghi đè học viên của mình; Teacher chỉ import điểm danh lớp mình dạy; các dòng ngoài quyền tự động bỏ qua.

## 1. Flow quy trình Import chuẩn

```text
Upload file Excel (.xlsx)
        ↓ (tạo ImportBatch draft status PREVIEW)
Xem trước Sheets & Ánh xạ cột (Preview & Mapping)
        ↓ (chốt columnMapping)
Kiểm tra tính hợp lệ (Validate report)
        ↓ (trả về danh sách cảnh báo, lỗi, số dòng hợp lệ)
Xác nhận thực hiện (Confirm)
        ↓ (thực thi theo transaction/batch an toàn)
Ghi nhận kết quả (ImportBatch completed/partial_failed + ImportRow logs)
        ↓
Tải file báo cáo lỗi (Error Report) nếu có dòng thất bại
```

## 2. Danh sách Endpoints

### 2.1. `POST /api/v1/imports/upload`
Upload file Excel (`multipart/form-data`) và khởi tạo đợt import.
- **Form fields:**
  - `file`: File Excel (.xlsx)
  - `import_type`: `STUDENT_ENROLLMENT` (Sheet 1) hoặc `ATTENDANCE` (Sheet 3)
- **Response 200:**
  ```json
  {
    "importId": 1,
    "fileName": "cham_soc_hoc_vien.xlsx",
    "importType": "STUDENT_ENROLLMENT",
    "sheets": ["1.Chăm sóc", "3.Chấm buổi", "Setting"],
    "selectedSheet": "1.Chăm sóc",
    "totalRows": 2320,
    "previewRows": [
      { "A": "420274574", "E": "Đặng Văn Thạch", "G": "07012519244", "K": "SKAI231030VN", ... }
    ],
    "suggestedMapping": {
      "external_id": "A",
      "full_name": "E",
      "phone": "G",
      "email": "H",
      "package_code": "K"
    }
  }
  ```

### 2.2. `GET /api/v1/imports/:importId/preview`
Lấy dữ liệu xem trước theo sheet được chỉ định.
- **Query params:** `sheetName` (optional), `limit` (default: 10).
- **Response 200:** Chứa danh sách cột, các dòng mẫu, và gợi ý mapping.

### 2.3. `POST /api/v1/imports/:importId/mapping`
Lưu cấu hình ánh xạ cột cho batch.
- **Body:**
  ```json
  {
    "sheetName": "1.Chăm sóc",
    "columnMapping": {
      "external_id": "A",
      "fee_paid_at": "B",
      "sale_name": "C",
      "student_source_status": "D",
      "full_name": "E",
      "gender": "F",
      "phone": "G",
      "email": "H",
      "course_content": "I",
      "payment_status": "J",
      "package_code": "K",
      "course_teacher_type": "L",
      "level": "M",
      "total_sessions": "N",
      "class_model": "O",
      "sales_note": "P",
      "date_of_birth": "Q",
      "occupation": "R",
      "remaining_sessions": "T",
      "start_date": "U",
      "status": "V",
      "end_date": "W"
    }
  }
  ```

### 2.4. `POST /api/v1/imports/:importId/validate`
Chạy kiểm tra dữ liệu trước khi import.
- **Response 200:**
  ```json
  {
    "totalRows": 150,
    "validRows": 145,
    "invalidRows": 5,
    "errors": [
      { "rowNumber": 12, "field": "phone", "message": "Số điện thoại không hợp lệ" },
      { "rowNumber": 45, "field": "external_id", "message": "Trùng lặp ID trong file" }
    ],
    "warnings": []
  }
  ```

### 2.5. `POST /api/v1/imports/:importId/confirm`
Bắt đầu import dữ liệu vào Database.
- **Body:** `{ "skipErrors": true }` (Mặc định `true` để import các dòng hợp lệ và ghi nhận dòng lỗi vào `ImportRow`).
- **Response 200:**
  ```json
  {
    "importId": 1,
    "status": "COMPLETED",
    "totalRows": 150,
    "successRows": 145,
    "failedRows": 5,
    "completedAt": "2026-09-20T15:30:00.000Z"
  }
  ```

### 2.6. `GET /api/v1/imports/:importId`
Lấy trạng thái và thống kê của đợt import.

### 2.7. `GET /api/v1/imports/:importId/errors`
- Query param: `download=true` trả về stream file Excel danh sách các dòng lỗi.
- Không có `download` trả về JSON danh sách lỗi.

### 2.8. `GET /api/v1/imports/batches`
Lấy danh sách các đợt import trong hệ thống kèm thông tin người tải, số lượng thành công/thất bại và trạng thái.

### 2.9. `GET /api/v1/imports/template/:type`
Tải file Excel mẫu chuẩn:
- `:type = student_enrollment` (mẫu Sheet 1)
- `:type = attendance` (mẫu Sheet 3)

### 2.10. `GET /api/v1/imports/export/students` & `attendance`
Xuất file Excel dữ liệu thực tế đang có trong hệ thống để đối soát.

### 2.11. Lịch sử Đồng bộ Google Sheet

- Nhóm **Điểm danh GV** bổ sung nguồn cho giáo viên đang hoạt động có chương trình dạy trong danh mục. Mỗi chương trình có một nguồn mang mã giáo viên, dùng lại nguồn đã có nếu khớp mã và chương trình. Nguồn mới chờ gắn Excel hoặc Google Sheets. Kaiwa đọc lịch năm cùng tab thông tin học viên. JLPT đọc lịch năm và các tab NKHT qua luồng hiện có.

- Khi thêm học viên mới có ghi danh Kaiwa qua Web, xác nhận import Excel hoặc đồng bộ nguồn tổng, hệ thống tạo một nguồn `STUDY_REPORT` cho học viên. Khi danh sách nguồn được nạp lần đầu sau cập nhật, hệ thống bổ sung nguồn cho hồ sơ hiện có chưa lưu trữ, có ghi danh Kaiwa và còn thiếu nguồn. Các nguồn đã có được giữ nguyên. Nguồn mới xuất hiện trong nhóm **Báo cáo học tập**, chờ người có quyền nhập link Google Sheets hoặc tải Excel và chạy đồng bộ thủ công.
- Nguồn được tạo tự động theo phạm vi học viên Kaiwa. ADMIN có quyền toàn hệ thống, MANAGE cấu hình nguồn của học viên mình hoặc nhóm được giao, CS xem và xem trước nguồn trong phạm vi.
- Cột `Báo cáo học tập` trên tab Kaiwa `1.Chăm sóc` tự gắn link vào nguồn `KAIWA_STUDY_REPORT_STUDENT_{studentId}` của đúng học viên. Nguồn tự tạo chưa có kết nối sẽ nhận `spreadsheet_url`, `spreadsheet_id` và `gid` từ link. Nguồn đã gắn file hoặc link thủ công được giữ nguyên.
- Xem trước báo cáo Kaiwa tính báo cáo có cùng nội dung vào `unchangedCount` dù thứ tự các trường JSON khác nhau.
- Mọi loại luồng có thể bật lịch khi đã cấu hình Google Sheets hoặc file Excel mà máy chủ đọc được. File tải lên được đọc lại từ bản lưu trên máy chủ. Tạo nguồn, dán link mới và phát hiện báo cáo mặc định để lịch tắt, trừ khi người dùng bật lịch khi lưu cấu hình. Phiên tự động giữ phạm vi của tài khoản đã bật lịch. NKHT tiếp tục đưa các dấu cần duyệt vào hàng chờ.
- `PUT /api/v1/imports/sheet-sync/configs/:code` nhận `{ "enabled": false }` để tắt lịch tự động kể cả khi đang đồng bộ. Phiên đã bắt đầu có thể chạy xong. Các cập nhật cấu hình khác trong lúc đó trả `409`.
- Chương trình được chọn lúc tạo nguồn. Khi cập nhật nguồn đã lưu, gửi giá trị chương trình khác trả `400`.
- Kaiwa có ba nguồn Nội dung chăm sóc đọc `1.Chăm sóc` và ba nguồn Điểm danh CVHT đọc `3.Chấm buổi`. Từng cặp chỉ xử lý ghi danh Kaiwa do CVHT01, CVHT02 hoặc CVHT03 phụ trách trên Web. Hai mã nguồn Kaiwa có sẵn tiếp tục phục vụ CVHT01. CVHT02–03 cấu hình file hoặc link riêng.
- Với nguồn tổng học viên, `filter_config.masterStatuses` lọc theo `Tổng!V` (Kaiwa) hoặc `Data JLPT_Inhouse!O` (JLPT). Kaiwa có Đang học, Chờ lớp, Bảo lưu, Kết thúc, Sắp học, Chưa học. JLPT có Active và Deactive, gồm cách viết Deative. Mảng rỗng lấy tất cả trạng thái. Cấu hình cũ dùng `enrollmentStatuses` cho Kaiwa hoặc `activeStates` cho JLPT khi chưa có trường mới.
- `startYearFrom` và `startYearTo` nhận năm nguyên 1900–9999 hoặc `null` để bỏ giới hạn tương ứng. Khoảng tính cả hai đầu theo Ngày bắt đầu học ở `Tổng!U` hoặc `Data JLPT_Inhouse!R`. Khi lọc năm, dòng thiếu ngày bắt đầu không được chọn. Bộ lọc áp dụng khi xem trước, xác nhận theo bản xem trước, chạy trực tiếp và chạy tự động.
- Nguồn tổng học viên JLPT đọc `Data JLPT_Inhouse!A:Z` ở mẫu có Tên GV tại W, Mã GV tại X, Mã lớp tại Y và Tên lớp tại Z. Hai mẫu trước dùng `A:Y` hoặc `A:X`. Tổng số buổi tra theo mã ở Q trong `Setting`. Nội dung chăm sóc đi qua nguồn `JLPT_CARE`.
- Nguồn tổng tạo lớp theo chương trình của dòng nguồn. Khi nguồn có mã lớp, hệ thống tìm theo mã và tạo lớp mới nếu mã chưa tồn tại. Chỉ dùng tên để tìm khi dòng nguồn thiếu mã lớp. Với dòng đủ điều kiện ghi, lớp khớp khác chương trình hoặc có nhiều lớp khớp được đánh dấu `INVALID`. Bước ghi kiểm tra lại trong transaction và ghi lỗi theo dòng khi gặp xung đột.
- Nguồn tổng JLPT và Kaiwa lưu tên giáo viên từ Sheet để hiển thị trên Web. Phân công vẫn đối chiếu danh mục theo mã giáo viên rồi đến tên khi có đúng một hồ sơ. Mẫu JLPT cũ có thể chứa mã GV ở cột Giáo viên.
- Nguồn Học viên tổng ghi thông tin hồ sơ lần đầu. Các lần sau cập nhật tên giáo viên hiển thị và tên lớp Kaiwa có giá trị nguồn. Mã lớp Kaiwa trên trang Học viên và Báo cáo HV lấy dòng cuối có nội dung của `Tổng!AH`. Quan hệ lớp dùng cho lịch sử điểm danh tiếp tục lấy từ ghi danh. Nguồn Báo cáo học tập riêng có thể lấy link ở `Tổng!AM` khi chưa có kết nối.
- Ghi danh được nhận diện bằng mã học viên, chương trình, gói học và ngày đóng phí. Ghi danh mới của học viên đã đồng bộ giữ thông tin cá nhân trên Web. Dòng trùng bộ nhận diện được tính một lần. Nếu thiếu ngày và hệ thống không phân biệt được các ghi danh cùng gói, dòng cần bổ sung ngày trước khi xác nhận.
- `JLPT_CARE` đọc `AA:BF` ở mẫu có Tên GV tại W và đọc `Z:BE` hoặc `Y:AZ` ở các mẫu cũ. Mẫu mới đọc 11 lần kiểm tra từ `AN:AX`. Các cột trước phần chăm sóc khớp ghi danh hiện có. Xem trước theo phạm vi ADMIN, MANAGE và CS. Xác nhận và hoàn tác theo phạm vi ADMIN hoặc MANAGE.
- Xem trước trả `fieldDiffs[].sourceCell` gồm `sheet`, `address` và `header` khi xác định được ô hoặc vùng nguồn. `fieldLabel` là nhãn Web. Kaiwa dùng K cho Mã gói học, L cho Mô hình GV, M cho Gói học và P cho Ghi chú. JLPT dùng J cho Gói học, M cho Ghi chú, O cho Tình trạng tài khoản, Q cho Mã gói học và S cho Trạng thái.
- Sao lưu hồ sơ dùng bố cục của workbook. Khi tạo workbook mới, JLPT dùng `Data JLPT_Inhouse` và Kaiwa dùng `1.Chăm sóc` theo cấu hình mặc định. Cột nội dung chăm sóc Kaiwa là AL ở `1.Chăm sóc` và AK ở `Tổng`. JLPT dùng AA trong mẫu mới. Trường Web `program_metadata.learning_source` được loại khỏi ánh xạ sao lưu.

`GET /api/v1/imports/sheet-sync/history`

- Quyền: `ADMIN`, `MANAGE`, `CS`; không cho `TEACHER`.
- Data scope: ADMIN toàn bộ; MANAGE theo nhóm CS được phân công; CS theo nguồn/cấu hình thuộc trách nhiệm của mình.
- Query: `page`, `pageSize` (tối đa 100), `configId`, `code`, `flowType`, `programType`, `triggerType`, `status`, `search`, `fromDate`, `toDate`.
- Mặc định 7 ngày, giới hạn retention 30 ngày, thống kê “hôm nay” theo `Asia/Ho_Chi_Minh`.
- Response có `items`, `total`, `page`, `pageSize`, `totalPages`, `refreshedAt` và `canRollback`.

`GET /api/v1/imports/sheet-sync/history/:runId` áp dụng cùng data scope khi xem chi tiết.

`POST /api/v1/imports/sheet-sync/history/:runId/rollback` chỉ dành cho `ADMIN`/`MANAGE` và vẫn kiểm tra nguồn thuộc scope trước khi hoàn tác.

Hoàn tác nguồn tổng xóa ghi danh và liên kết lớp được tạo bởi các dòng đã chọn, khôi phục trường đã ghi đè trên hồ sơ có sẵn và gỡ trạng thái đồng bộ để có thể nhập lại. Hồ sơ, lớp và cấu hình được xóa khi phiên ghi nhận đã tạo các tài nguyên đó và chúng chưa được sửa hoặc dùng ở nơi khác. Nếu ghi danh có dữ liệu liên quan phát sinh sau phiên, yêu cầu trả `409`. Lịch sử phiên ghi lại việc hoàn tác. Nếu dòng vẫn đủ điều kiện trên Sheet, lần đồng bộ tiếp theo có thể nhập lại.

### 2.12. Lịch sử Sao lưu Sheet/Excel

`GET /api/v1/imports/sheet-backup/history`

- Quyền: `ADMIN`, `MANAGE`, `CS`; không cho `TEACHER` trong trung tâm lịch sử.
- Trả một dòng cho mỗi đợt sao lưu; `items` của batch chứa các sổ và thống kê 3 sheet.
- Query: `page`, `pageSize` (tối đa 100), `programType`, `status`, `fromDate`, `toDate`.
- Response có `batches`, tổng batch chính xác, metadata phân trang và `refreshedAt`.
- Retention chỉ xóa lịch sử; file Excel sao lưu vật lý không bị xóa.

### 2.13. NKHT JLPT manual import

Ngoại lệ quyền có phạm vi: chỉ `ADMIN` được gọi import NKHT; không thay quyền các luồng Sheet 1/Sheet 3.

`POST /api/v1/imports/jlpt/preview`

- `multipart/form-data`: `file` (.xlsx) và `target_year`.
- Đọc `Info`, sheet lịch/setting và toàn bộ `NKHT N2/N3/N4/N5` có trong workbook.
- Match bằng class code + full name chuẩn hóa, sau đó đối chiếu external student ID từ Info. Duplicate/ambiguous không được đoán.
- Cột buổi map bằng `session_number`; ClassSession thiếu hoặc header lệch là issue, không tự tạo/sửa session.
- Blank là `KEEP_DATABASE`; nonblank khác DB tạo conflict từng field.
- Response trả `preview_token`, summary, items, conflicts, normalization issues và `can_confirm`.

`POST /api/v1/imports/jlpt/confirm`

- Nhận lại `file`, `target_year`, `preview_token`, `conflict_actions` và `normalization_resolutions` dạng JSON string.
- Server parse/preview lại file, không tin dữ liệu preview từ client.
- Mọi conflict phải chọn `OVERWRITE|KEEP_DATABASE`. File giáo viên có `X` kèm ghi chú hoặc `0.5X` cần chọn `ABSENT_APPROVED_A|ABSENT_UNAPPROVED_C`. Chỉ workbook backup được xác minh bằng checksum hệ thống dùng dấu `[STATUS:…]` để khôi phục trạng thái khi import.
- Header/session/match error hoặc issue chưa giải quyết làm `can_confirm=false` và confirm trả `409`.
- Commit transaction theo Class/session hợp lý, ghi `ImportBatch`, `ImportRow`, AuditLog, teacher side Attendance + reconciliation và JLPT record.

### 2.14. NKHT JLPT export

`GET /api/v1/imports/export/jlpt?year&teacher_ids&class_ids`

- `ADMIN`, `MANAGE`, `CS` trong data scope; `TEACHER` luôn `403`.
- Bắt buộc `year` và ít nhất một teacher/class filter.
- Class phải là JLPT và có level chuẩn `N2|N3|N4|N5`; level thiếu/sai trả `409` kèm danh sách cần chuẩn hóa. Mọi Class dùng cùng singleton template nên không kiểm tra hoặc tách nhóm tương thích template.
- Workbook có các sheet hỗ trợ và đúng một sheet NKHT cho mỗi level có dữ liệu; không cần clone format/công thức nguồn 100%.
- Present xuất `O`; mọi status vắng/B/D/E xuất `X` cùng marker `[STATUS:<code>]` trong note. Không xuất `0.5X`.
- Marker chỉ thuộc file và phải bị loại trước khi note được lưu lại. Dữ liệu JLPT ẩn do trạng thái vắng vẫn được xuất.

### 2.15. Google Sheet NKHT và normalization

- Trong cấu hình, **Điểm danh Giáo viên** + chương trình **JLPT** dùng cùng workbook để lấy điểm danh cá nhân và các tiêu chí `NKHT N2–N5`, đối chiếu `Info` và tab lịch theo năm. API tạo, sửa và dán link nhận cả `TEACHER_ATTENDANCE` + `JLPT` và mã `JLPT_LEARNING_LOG`, lưu theo mã `JLPT_LEARNING_LOG`. Nguồn GV JLPT đã lưu chuyển sang mã này khi nạp cấu hình, cùng ID, file, năm và bộ lọc. Nguồn JLPT vẫn dành cho ADMIN và chạy qua xem trước rồi xác nhận.

#### Đồng bộ legacy — contract bổ sung 2026-11-30

- `POST /api/v1/imports/sheet-sync/configs/{code}/preview` trả `previewStatus` (`MATCHED`, `PENDING_REVIEW`, `CONFLICT`, `INVALID`), `selectable` và `summary.pendingReviewCount`. Mỗi `fieldDiff` có `sourceValue`, `before` và `after`. `sourceValue` giữ giá trị ô nguồn nếu parser cung cấp, hoặc dùng giá trị đã chuẩn hóa của luồng. `classification` tiếp tục biểu thị thao tác đồng bộ.
- Preview `JLPT_LEARNING_LOG` dành cho ADMIN. `sourceContext` cho biết tab, ô nguồn, số buổi, giờ và dữ liệu gốc. `X` có nội dung ở dòng ghi chú, gồm cả `[STATUS:…]`, và mọi `0.5X` hiện `PENDING_REVIEW`. `X` trống ghi chú được quy đổi thành C. Điểm danh GV đã xác định mà khác CVHT hiện `CONFLICT`. Preview chỉ đọc dữ liệu.
- `POST /api/v1/imports/sheet-sync/configs/{code}/commit`: bắt buộc previewToken còn hạn, cùng actor/config/source và selectedItemKeys không rỗng cho NKHT. Token stale hoặc dữ liệu đích thay đổi trả 409; key lạ/không hợp lệ trả 400. Chỉ ghi mục đã chọn, ô trống được thể hiện before→null. Mục cần duyệt đã chọn tạo hàng chờ và giữ điểm danh GV trên Web.
- Partial-sync (user chốt 2026-11-30): lỗi lớp/học viên/buổi/giá trị cell đã định vị loại mục liên quan khỏi tập ghi; đích trùng loại toàn bộ bản trùng. Các mục hợp lệ đã chọn vẫn được ghi. Lỗi cấu trúc/định danh chưa định vị an toàn vẫn chặn nguồn. INVALID có `sourceContext.blocking=true` khi chặn toàn bộ; false khi chỉ loại mục. Lỗi nguồn không được biến thành blank clear. Run history ghi INVALID/FAILED, `failedCount`, `PARTIAL_FAILED`; commit trả `status=PARTIAL` khi có mục lỗi bị loại.
- NKHT chạy theo lịch hoặc qua xem trước và xác nhận. Lịch ghi từng trường đã khớp và tạo mục Chờ duyệt khi cần. Khớp lịch năm, lớp và số L với ngày giờ ca Web. Cột hoàn toàn trống chưa có lịch hoặc ca được bỏ qua.
- Upload NKHT độc lập tiếp tục giữ giá trị Web cho ô trống và yêu cầu quyết định duyệt trước khi xác nhận. Header KT legacy giữ metadata của buổi hiện có trong luồng sync.
- Task raw_payload thêm provenance và fingerprint nguồn/giá trị Web khi tạo; list trả `review_token` snapshot. Resolve/reject task legacy phải gửi token này, trả 409 nếu task đã đổi sau khi người dùng mở trang. Resolve kiểm tra target chưa thay đổi, ghi lịch sử quyết định. Task legacy mới lưu snapshot cấu hình nguồn; trước khi duyệt A/C, server đọc lại nguồn và đối chiếu ô NKHT/lịch/bộ lọc. Nguồn mất block, đổi nội dung hoặc cấu hình đổi thì trả 409; lỗi đọc nguồn không được bỏ qua. Task cũ thiếu snapshot nguồn chỉ kiểm tra task/Web như trước. Nội dung nguồn đã duyệt không tạo task mới nếu nguồn và kết quả không thay đổi.
- Rollback run có JlptLearningLog trả 409 cho đến khi hỗ trợ phục hồi snapshot đầy đủ.


- Flow type chuẩn: `JLPT_LEARNING_LOG`; chỉ ADMIN tạo/cập nhật/chạy config.
- Một config đại diện một workbook/giáo viên, đọc đồng thời các sheet hỗ trợ và NKHT.
- Khi xác nhận các mục đã chọn, giá trị có dữ liệu ghi đè và ô trống xóa trường tương ứng. Ô trống chuyên cần chỉ xóa `teacher_status` qua lifecycle/reconciliation/audit hiện có.
- `X` có ghi chú và `0.5X` giữ trạng thái GV hiện tại, vẫn cho phép ghi các tiêu chí được chọn và tạo mục `AMBIGUOUS_ABSENCE`. Header lệch tạo `SESSION_HEADER_MISMATCH`.

Endpoints:

- `GET /api/v1/imports/jlpt/normalization-tasks` — ADMIN toàn bộ; MANAGE trong scope; lọc `status`, `issue_type`, `run_id`, `class_id`, phân trang.
- `POST /api/v1/imports/jlpt/normalization-tasks/{taskId}/resolve` — body `{ resolution_status?, session_type?, session_title?, note? }` tùy issue.
- `POST /api/v1/imports/jlpt/normalization-tasks/{taskId}/reject` — body `{ reason }`; không thay dữ liệu nghiệp vụ.

Resolve `AMBIGUOUS_ABSENCE` chỉ nhận `ABSENT_APPROVED_A|ABSENT_UNAPPROVED_C`, ghi teacher side, note nguồn đã loại marker và reconciliation. Resolve header mismatch cập nhật metadata session chỉ khi actor có quyền và session khớp scope; không đổi ngày/giờ/số thứ tự.

## 3. Quy tắc nghiệp vụ bắt buộc
- **Không silent-fix:** Mọi giá trị sai format, lạ hoặc xung đột phải được báo cáo và lưu lại trạng thái `FAILED`.
- **Sheet 1 (`STUDENT_ENROLLMENT`):** Cột ID map vào `Student.external_id`. Tạo hoặc update `Student`, `Enrollment`, `EnrollmentClass`.
- **Sheet 3 (`ATTENDANCE`):** Tìm `Student` theo `external_id`, tìm `EnrollmentClass`, nhận diện cột ngày điểm danh, parse mã điểm danh (`1/1.0/đã học` -> `ATTENDED`, `A`, `B`, `C`, `D`, `E`), đảm bảo `UNIQUE(enrollment_class_id, class_session_id)`.

## Phase 3 — teacher-template JLPT backup contract

- New explicit `program_type: TEACHER_JLPT`; existing TEACHER/Kaiwa/CS exporters are not converted.
- `PUT /imports/sheet-backup/configs/:id/jlpt-layout`: `{ class_ids: number[], owned_ranges: string[] }`. Bounded A1 ranges, existing template sheets only. Stored system-side per config; no migration or extra workbook tab.
- `POST /imports/sheet-backup/configs/:id/jlpt-preview`: read-only target/template and consistent Web snapshot. Returns `preview_token`, `expires_at`, `config_id`, actual `ranges` with before/after values, `changed_cells`, `pending_count`, `warnings`.
- Existing `POST .../:id/run` accepts `preview_token` and optional `approve_auto_ranges` for TEACHER_JLPT. Manual runs require current actor-bound 10-minute preview. Rechecks config, scoped Web snapshot and target values/formulas before writing. Approval persists only for identical layout/config; layout or target changes invalidate it.
- ADMIN/MANAGE/CS only; TEACHER alone denied including download. MANAGE uses assigned CS teams; CS uses owned/viewer enrollments. Class membership never grants access to other enrollments in that class.
- Target must be an existing new data-empty teacher template. Never auto-create/copy Drive files, add tabs, expand grids, overwrite formulas or write unowned cells. Target spreadsheet ID must differ from every configured sync source (gid ignored).
- First commit requires owned data cells empty. Subsequent runs update approved owned cells; target edits after preview cause 409. Export uses RAW values, not USER_ENTERED, so notes cannot become formulas.
- Teacher status/note only, four JlptLearningRecord criteria preserve false/zero/null. Pending tasks are counted without exporting proposed A/C. Session identities (class, ordinal, date, start/end, Web IDs, per-class title/source header) stay in system-side mapping. No extra metadata sheet; cross-system reimport and class-specific KT header differences are reported as limitations.
- AUTO uses persisted owner identity with fresh role/data scope checks and previously approved ranges only. Manual run-all does not bypass per-config preview. Per-destination DB advisory lock prevents concurrent writes across processes. No live execution is authorized by implementation.

### Phase 3 operational limits (implementation checkpoint)

- GET `.../:id/jlpt-layout` returns only class_ids/owned_ranges, not internal mapping/approval.
- The configured year is authoritative for NKHT; generic `year`/`forceFullRewrite` options do not override it.
- Local snapshot is the target workbook with only planned cell changes applied, at `backups/giao_vien/jlpt_template_<configId>.xlsx`; no old source workbook is copied. Download does not auto-run. It rechecks role, config fingerprint and current enrollment membership.
- For privacy, a previously initialized workbook's enrollment membership must match the current scope exactly. Changed membership/scope requires a fresh clean destination rather than exposing old before-values. This is a conservative first implementation, not automatic scope migration.
- Notes containing reserved `[STATUS:` text fail validation rather than being silently altered on reimport.
- Old TEACHER/GV configs that have JLPT classes now fail with an explicit NKHT migration message; no silent conversion. Mixed Kaiwa/JLPT teacher configs need separate NKHT configuration before use.
- Layout change resets initialization/approval. Target/year changes require a new empty data region. Formula and merged cells are excluded from ownership even within a broad approved rectangle. File/tab/range ownership must be prepared by an authorized operator; no live preparation is performed by this implementation.
- Google values writes, local file rename and DB transaction/audit cannot be distributed-atomic. Timeout or post-Google failure requires read-only reconciliation/new preview, not blind retry. Advisory lock protects this NKHT writer, not external editors/other legacy writers. Remote edits between final read and write remain possible.
- Preview tokens are process-local (restart loses token; multi-instance requires sticky routing or a future persistent token store). AUTO approval/mapping are persistent system settings. Production acceptance still requires actual isolated MySQL advisory-lock and Google-copy tests.

### Phase 3 checkpoint clarifications

- NKHT target cannot already be referenced by another backup config. Identity is checked again against sync sources inside commit transaction; config/layout rows are locked until transaction ends. External editors and concurrently reconfigured other writers are not covered by a distributed lock.
- Download checks a persisted SHA-256 of the committed local file. Post-Google/local/DB failure can still leave remote changes; mismatched local download is blocked.
- Teacher labels use current class-teacher relations, not a verified historical assignment reconstruction. Pending count includes enrollment-bound scoped tasks only, not class-header tasks with no enrollment ID.
- System mapping is retained for review but not yet consumed by the reimport engine to restore arbitrary per-class KT titles. Same-system end-to-end roundtrip remains a Phase 4 acceptance gate.
- Operator must provide a wholly business-data-empty template, including preserved NC/QC/other tabs; supported Info/NKHT residual-data guards do not certify all preserved cells as clean. Custom local filenames/folders, daily snapshots, generic sheet/header/CS/final/masking settings do not control TEACHER_JLPT output.

## Phase 4 — trusted local-backup reimport and failure outcomes (2026-12-01)

- No new request fields/permissions. ADMIN upload preview recognizes only the exact SHA-256 of a completed TEACHER_JLPT local artifact recorded in system settings, not a filename or workbook-provided ID. Changed/downloaded-again Google binaries fall back to ordinary import rules, without trusting system mapping.
- A recognized artifact must still match the initialized config fingerprint, Info/student/class identity, NKHT row/header, year calendar date/time/ordinal, and current ClassSession/EnrollmentClass. Per-class type/title comes from the verified system mapping only to compare against current Web metadata; it never updates GLOBAL/session metadata. Stale/ambiguous mappings fail closed.
- Import preview tokens are actor-bound and consumed once when confirm starts. Confirm rebuilds the scoped target/mapping snapshot inside Serializable transaction and rejects changed Web data before business writes. Ordinary uploads retain blank-as-keep.
- Failed TEACHER_JLPT backup audit records Google outcome NOT_ATTEMPTED, UNKNOWN, CONFIRMED or NO_CHANGES plus failure_stage and planned actual ranges. Once a Google request may have been sent, HTTP errors instruct reconciliation/new preview; no automatic blind retry or claim of remote rollback. Local/DB failures after a confirmed write are explicitly partial outcomes.

### Phase 4 policy and recovery clarification

- Every multipart workbook upload, including an exact trusted local artifact, retains **blank-as-keep**. A backup null imported into an empty Web field stays null; it does not clear a populated Web field. Absolute blank-clearing remains exclusive to approved legacy sync. This roundtrip is not a destructive database snapshot restore.
- Trust is limited to the latest committed local binary whose checksum is still recorded for that config. Replaced/older artifacts and fresh Google downloads are ordinary uploads; filenames never recover trusted IDs. No durable artifact archive is introduced.
- Confirm also snapshots ordinary-upload session date/start/end/type/title, not just teacher/learning fields. Metadata changed after preview rejects confirm even if displayed field differences appear unchanged.
- Legacy sync summary/config persistence failure after successful apply reports HTTP 502 and best-effort PARTIAL_FAILED history with committed counts and reconciliation instructions. Failure to persist that warning is logged without replacing the committed-outcome error. This is not a claim of distributed atomicity or a fix for every possible post-commit failure.
- Backup UI accepts both legacy nested error messages and the canonical `{ message }` response, so partial-Google-write warnings are visible and confirmation requires a new preview after failure.
