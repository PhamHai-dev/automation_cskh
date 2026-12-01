# Báo cáo kiểm thử Đồng bộ dữ liệu — 01/12/2026

Phạm vi gồm cả 5 loại nguồn trên màn `/data-sync`. Đã gọi API Express qua Supertest, dùng Excel mẫu trong repo và file Excel giả lập cho các ca biên, rồi kiểm tra bản ghi được ghi vào một tiến trình MySQL 8.4 riêng. Database được dựng mới từ Prisma schema hiện tại. Các ca AUTO dùng điểm vào của service với nguồn Excel cục bộ.

## Kết quả theo luồng

| Luồng | Kết quả và vấn đề |
| --- | --- |
| **1. Dữ liệu học viên & Chăm sóc** | 10/10 bài tích hợp nguồn tổng JLPT/Kaiwa đạt, gồm đọc file, cấu hình, đồng bộ lại và giới hạn dữ liệu CVHT. `1.Chăm sóc` cập nhật ghi chú và nhật ký cho enrollment Kaiwa đã có, loại dòng chưa có hồ sơ gốc và ghi `PARTIAL_FAILED`. Gửi token xem trước và mã mục không tồn tại vào API Xác nhận của nguồn tổng JLPT vẫn nhận HTTP 200, `SUCCESS` và lịch sử mới. |
| **2. Điểm danh CVHT** | Xem trước → xác nhận → lịch sử chạy được với JLPT và Kaiwa. Cả hai ghi sai ca khi lớp có hai ca cùng ngày. Kaiwa còn ghi đè điểm danh Web thay đổi sau preview. Hoàn tác ca thử Kaiwa khôi phục được giá trị Web ngay trước lúc ghi đè. |
| **3. Điểm danh giáo viên** | Kaiwa tái hiện cùng lỗi ghép sai ca. File mẫu Kaiwa có cột ngày năm 2025 và cấu hình 2026. Preview tự chuyển năm với cảnh báo. Cấu hình lịch GV JLPT cũ trả 409 và hướng dẫn chuyển sang NKHT cá nhân, đúng quy tắc hiện hành. |
| **4. Báo cáo học tập** | JLPT chọn một đích khi có hai học viên cùng tên trong cùng lớp. Kaiwa ghi báo cáo vào enrollment JLPT nếu học viên chỉ có enrollment JLPT. Báo cáo Kaiwa ghi được vào enrollment Kaiwa đúng, sau đó preview lại cùng file vẫn báo có cập nhật. |
| **5. Nhật ký học tập JLPT (NKHT)** | ADMIN xác nhận riêng các trường đã chọn. `O` được ghi đúng ca, `X` có ghi chú vào Chờ duyệt, duyệt A ghi đúng ca KT. CVHT bị từ chối, chạy thủ công trực tiếp và hoàn tác trả 409, token duyệt cũ bị chặn. Hai lời gọi AUTO chồng nhau có một lần chạy thành công và một lần trả 409. Khi chạy lại cùng `X` có ghi chú, tác vụ Chờ duyệt biến mất khỏi lần chạy đầu và chỉ xuất hiện ở lần mới. |

## Các lỗi đã tái hiện

1. **Cao — Điểm danh ghi nhầm ca.** Tạo một lớp có ca 18:30 và 19:30 cùng ngày, đưa `A` cho khung 19:30 vào file rồi xác nhận. Ba biến thể CVHT JLPT, CVHT Kaiwa và GV Kaiwa đều ghi vào ca 18:30, trả `SUCCESS` và báo hết thay đổi ở preview tiếp theo. Preview so sánh theo ngày và commit lấy ca đầu tiên khớp ngày của lớp. [So sánh ở preview](../../backend/src/modules/imports/sheet-sync.service.ts#L2882) · [Truy vấn ca khi ghi](../../backend/src/modules/imports/sheet-sync.service.ts#L4493)
2. **Cao — Báo cáo học tập JLPT chọn đích khi có hai học viên trùng tên.** Tạo hai mã học viên khác nhau, cùng tên và cùng lớp. Một dòng `Chuyên cần HV` cho tên và mã lớp đó tạo một ứng viên, có `invalidCount=0` và ghi vào một trong hai enrollment. [Ghép học viên JLPT](../../backend/src/modules/imports/sheet-sync.service.ts#L3118)
3. **Cao — Báo cáo Kaiwa ghi vào enrollment JLPT.** Dùng file Kaiwa với mã học viên đúng nhưng học viên chỉ có enrollment JLPT. Preview cho chọn và commit ghi `study_report` vào enrollment JLPT. [Chọn enrollment cho báo cáo](../../backend/src/modules/imports/sheet-sync.service.ts#L3386)
4. **Cao — Bước Xác nhận chấp nhận phiên xem trước và lựa chọn sai.** Gửi `/commit` với `previewToken` và `selectedItemKeys` đều không tồn tại. Nguồn tổng JLPT trả HTTP 200, `SUCCESS` và tạo run. API tự dựng lại preview khi không tìm thấy token, rồi xử lý các khóa lựa chọn không khớp như các mục bỏ qua. OpenAPI mô tả lỗi 400 cho lựa chọn sai và 409 cho snapshot không hợp lệ. [Xử lý token](../../backend/src/modules/imports/sheet-sync.service.ts#L3501) · [OpenAPI](../../docs/api/openapi.yaml#L1030)
5. **Cao — Xác nhận điểm danh CVHT ghi đè dữ liệu Web mới hơn preview.** Preview đề xuất tạo `A`. Sau preview, thêm `B` vào đúng ca trên Web rồi xác nhận preview cũ. API trả 200 và đổi trạng thái từ `B` sang `A`. Hoàn tác phiên khôi phục `B`. [Xử lý phiên xem trước](../../backend/src/modules/imports/sheet-sync.service.ts#L3501) · [Ghi điểm danh CVHT](../../backend/src/modules/imports/sheet-sync.service.ts#L4545)
6. **Trung bình — Báo cáo Kaiwa báo thay đổi khi file giữ nguyên.** Xác nhận báo cáo Kaiwa vào enrollment Kaiwa đúng rồi xem trước lại cùng file. Lần sau báo một mục cần cập nhật, số mục không đổi bằng 0. Đã đối chiếu nội dung báo cáo Excel và MySQL bằng deep equality, hai object bằng nhau. `JSON.stringify` cho chuỗi khác vì thứ tự khóa khác. [So sánh báo cáo](../../backend/src/modules/imports/sheet-sync.service.ts#L3402)
7. **Trung bình — Mục Chờ duyệt NKHT mất liên kết với lần chạy trước.** Xác nhận cùng mục `X` có ghi chú qua hai lần. Truy vấn theo run đầu từ 1 còn 0 tác vụ, run mới có 1. Lần chạy trước vẫn có lịch sử của mục. Task đang chờ được cập nhật sang run item mới. [Lọc hàng chờ theo run](../../backend/src/modules/imports/jlpt-workbook.service.ts#L712) · [Cập nhật task đang chờ](../../backend/src/modules/imports/jlpt-workbook.service.ts#L898)
8. **Trung bình — Menu “Xem lịch sử” ở bảng cấu hình gửi nhầm ID.** Mã nguồn của nút đưa ID cấu hình vào trang chi tiết phiên. Trên dữ liệu thử, ID cấu hình `11` cho HTTP 404 còn ID phiên tương ứng `7` cho HTTP 200. Khi số ID trùng một phiên khác, URL có thể mở nhầm phiên. [Nút trên bảng cấu hình](../../frontend/src/features/imports/components/GoogleSheetSyncPanel.tsx#L1460) · [Trang gọi API lịch sử](../../frontend/src/features/imports/pages/SyncHistoryDetailPage.tsx#L139)

### Quy tắc quy đổi năm đã xác nhận

Khi cả file thiếu cột ngày thuộc năm cấu hình, bộ đọc điểm danh CVHT/GV lấy các cột thuộc năm mới nhất trong file và đổi sang năm cấu hình. File GV Kaiwa trong repo đã cho cảnh báo `2025 → 2026`. Một ca thử xác nhận rằng nguồn `13/10/2025` được ghi vào ngày `13/10/2026` sau khi người dùng xác nhận preview. Người dùng đã xác nhận giữ hành vi quy đổi và cảnh báo của luồng GV Kaiwa. [Quy đổi năm](../../backend/src/modules/imports/sheet-sync.parser.ts#L1351)

## Kết quả test tự động và giới hạn kiểm thử

- **Backend tích hợp Sheet Sync** — 10/10 đạt trên MySQL cô lập.
- **Backend bộ Imports ngoài các suite `integration`** — 202/204 đạt. `month_blocks.test.ts` thiếu `docs/data/cham_soc_hoc_vien.xlsx`, nên bài xác minh đủ 12 tháng bị chặn. `student-export.scope.test.ts` lỗi mock khi đọc `.some` cho ADMIN. Lỗi export nằm ngoài luồng đồng bộ. Cả hai lỗi đã xuất hiện lại khi chạy riêng. [Bài test tháng](../../backend/src/modules/imports/__tests__/month_blocks.test.ts#L8) · [Mock export](../../backend/src/modules/imports/__tests__/student-export.scope.test.ts#L22)
- **Frontend hồi quy** — 25/25 đạt ở nhóm quản lý dữ liệu, NKHT, backup và lịch sử. Hành vi điều hướng lịch sử được đối chiếu bằng mã giao diện và API thực. Chưa kiểm thử thao tác sau đăng nhập bằng trình duyệt.
- **Chưa nghiệm thu** — Kết nối Google Sheets với bản sao được cấp quyền, cron chạy theo thời gian thực và cạnh tranh giữa nhiều tiến trình ứng dụng. Lượt này ghi dữ liệu vào MySQL cô lập và các file fixture tạm.
