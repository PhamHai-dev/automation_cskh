> 📄 Phần của bộ tài liệu spec — xem `../README.md` để biết thứ tự đọc và bối cảnh tổng thể.

## 8. Quyết định đã chốt

### Bàn giao ca CVHT và CTV — 2026-12-15

Mở rộng sau MVP cho Kaiwa và JLPT. Một CTV trực mỗi ngày. CVHT gửi sớm hoặc theo giờ cấu hình, CTV chốt để trả cả ca, CVHT xác nhận mọi dòng và có thể gửi yêu cầu bổ sung. Dữ liệu Excel chỉ đưa các việc còn mở qua xem trước và xác nhận. [Thiết kế và triển khai](../phases/enhancement-shift-handovers.md)

Cập nhật 2026-12-17. Bàn giao ca dùng chung cho mọi chương trình và bỏ phân loại chương trình khi ghi việc, lọc và nhập Excel.

### Quy đổi chuyên cần trong file giáo viên JLPT — 2026-12-04

- `X` có nội dung ở ô ghi chú và `0.5X` chuyển sang Chờ duyệt. `X` trống ghi chú ghi C. Dấu `[STATUS:…]` trong file giáo viên được tính là nội dung ghi chú.
- Dấu kỹ thuật tiếp tục khôi phục trạng thái khi import đúng bản sao lưu đã được hệ thống xác minh. Kết quả duyệt vẫn dùng A/C.

### Đồng bộ JLPT cũ và Backup — người dùng chốt 2026-11-30

- Lịch năm: số sau L là thứ tự buổi, ghép với vị trí cột NKHT (bao gồm KT). Ngày/giờ lấy từ lịch, đối chiếu ca Web đã có; không tự tạo/đổi lịch hoặc suy ra cả lớp có mặt.
- Trang Đồng bộ: thủ công preview/duyệt; tự động ưu tiên Sheet; ô trống xóa trường tương ứng khi nguồn/ca hợp lệ. Không tự đổi semantics của upload/import độc lập.
- X có ghi chú tự do được đưa vào Chờ duyệt trong Lịch sử và xử lý theo A/C. Xem quy đổi cập nhật ngày 2026-12-04 cho `0.5X` và dấu kỹ thuật trong file giáo viên.
- Backup dùng file đích mới cùng mẫu nguồn GV, ban đầu trống dữ liệu, không ghi đè file nguồn cũ. Giữ đúng vùng đã cấu hình và công thức ngoài vùng ghi.
- Triển khai theo checkpoint: [phase legacy sync/backup](../phases/enhancement-jlpt-legacy-sync-backup.md). Phase 1 chỉ parser/resolver đọc, chưa nối đường ghi sync.

### Phạm vi nhóm và danh bạ đa kênh — người dùng chốt 2026-11-20

Nhóm Lớp Đa kênh chỉ liệt kê nhóm Zalo/LINE có liên kết GROUP đã lưu với học viên có lớp (EnrollmentClass), không coi toàn bộ nhóm sync là nhóm lớp. Danh bạ đa kênh gồm Danh sách bạn bè và Danh sách nhóm và cộng đồng; mục nhóm chứa toàn bộ nhóm sync từ tài khoản sở hữu. Không tạo quan hệ Class ↔ Group mới, không suy luận liên kết bằng tên khi đọc danh sách, không thay phạm vi truy cập kênh hiện có. Chi tiết: `../api/omnichannel.md`.

1. **Scope dữ liệu:** tập trung Sheet `1.Chăm sóc` và `3.Chấm buổi`; không thiết kế module tái tục/bàn giao ca trong MVP này.
2. **Student:** một con người; chỉ chứa thông tin cá nhân.
3. **Enrollment:** một gói/lần đăng ký học; tương ứng gần nhất với một dòng nghiệp vụ ở Sheet 1.
4. **EnrollmentClass:** lưu hành trình một Enrollment đi qua một hoặc nhiều Class. Đang học chuyển lớp, hoặc học xong level rồi đi tiếp lớp khác trong cùng gói đều tạo record EnrollmentClass mới.
5. **Gói mới:** nếu học viên mua một gói/khóa mới độc lập thì tạo Enrollment mới.
6. **Giáo viên:** `User(role=TEACHER)` + `TeacherProfile`; quan hệ dạy lớp qua `ClassTeacher`, không gắn teacher trực tiếp lên Student.
7. **Điểm danh:** `ClassSession` = buổi học; `Attendance` gắn với `EnrollmentClass`, không gắn thẳng Enrollment.
8. **Lịch học:** chuẩn hóa bằng `ClassSchedule`, không giới hạn 2 bộ lịch như Excel.
9. **Số buổi:** source of truth là Attendance + business rule; các số tổng trong Excel chỉ để import/đối soát.
10. **Chăm sóc:** các mốc chăm sóc Sheet 1 lưu thành `CareLog`; `Lịch hẹn gọi/Điểm nóng` dùng `CareTask`.
11. **Zalo:** automation vẫn trigger từ Attendance hợp lệ; MessageDelivery + OutboxEvent dùng để chống gửi trùng/mất job.
12. **Auth/RBAC:** MySQL 8.x; `User.roles` là JSON array; không dùng `UserRole`; chỉ Admin tạo tài khoản trong Settings.

13. **Backend code organization:** dùng Modular Monolith theo feature/domain; mỗi module theo `Route → Controller → Service → Repository → Prisma`. Không dùng layer-first toàn project làm cấu trúc chính.
14. **Frontend code organization:** dùng feature-first; component nền tảng dùng chung đặt trong `components/ui`, component product dùng chung đặt trong `components/common`.
15. **UI consistency:** màu, spacing, radius, typography, table, button, card, modal và responsive phải đi qua design system/token/component chung; không style ad-hoc theo từng page.
16. **Asset organization:** ảnh public đặt trong `frontend/public/images`, ảnh import trong React đặt ở `frontend/src/assets`; không lưu ảnh rải rác trong page.
17. **Kỷ luật triển khai:** AI làm một phase tại một thời điểm; sau mỗi phase phải test, cập nhật phase/STATUS/CHANGELOG/OPEN_QUESTIONS và dừng chờ user xác nhận.
18. **External student ID:** cột `ID` từ Sheet 1/3 là external ID cố định của `Student`, dùng xuyên nhiều Enrollment.
19. **Attendance final và tiêu thụ buổi (cập nhật 2026-10-10):** Giáo viên và CSKH nhập độc lập; chỉ `MATCHED/RESOLVED` mới được tính buổi và kích hoạt automation. Mỗi Attendance là một buổi; chỉ `ATTENDED` và `ABSENT_UNAPPROVED_C` trừ một buổi, A/B/D/E không trừ.
20. **Session identity:** Điểm danh bám theo `EnrollmentClass + ClassSession`; không dùng `session_count` để biểu diễn nhiều buổi trong một Attendance.
21. **Import correction (cập nhật 2026-10-10):** Cả giáo viên và CSKH đều import qua preview/commit. Được sửa dữ liệu final trong scope nhưng phải audit; nếu hai ý kiến lệch nhau thì quay lại `CONFLICT`, hủy delivery còn chờ và không hoàn tác delivery đã gửi.
22. **Multi-role:** endpoint phù hợp dùng union data scope của các role; quyền ghi vẫn kiểm tra role thực hiện action.
23. **UI brand:** primary `#2563EB`, accent `#14B8A6`, chỉ dùng qua semantic token tập trung.
24. **Zalo relation:** không có relation hợp lệ thì delivery `skipped`, có lý do/cảnh báo CS và không tự retry.
25. **Message rule precedence:** rule riêng Enrollment override default Package khi cùng session number; chỉ tạo một delivery.
26. **Đồng nhất Sale và CSKH:** Sale và nhân viên CSKH là cùng một vai trò (`CS`). Cột `Sale` trong Sheet 1 ánh xạ trực tiếp đến tài khoản đăng nhập (Email) mà Admin tạo trong hệ thống.
27. **Ma trận Điểm danh theo Lịch Ngày:** Bỏ số thứ tự buổi, hiển thị Thứ và Ngày theo lịch thực tế; mặc định xem theo Tháng hiện tại, hỗ trợ lọc theo Tuần/Tháng/Năm. Cố định 11 cột thông tin học viên & lớp học bên trái, loại bỏ cột "Chỉ số chuyên cần ĐH % và BT %".
28. **Tab Quản lý Ghi danh theo Sale:** Tab Quản lý ghi danh (`/enrollments`) được tổ chức dạng Ma trận điểm danh theo ngày, tự động lọc học viên theo tài khoản Sale của người đang đăng nhập (với vai trò `CS`), hoặc cung cấp bộ chọn Sale cho `ADMIN`/`MANAGE`.
29. **Danh sách Học viên chuẩn Sheet 1:** Tab Danh sách học viên (`/students`) hiển thị đầy đủ 28 cột của Sheet `1.Chăm sóc`, highlight badge đỏ cho số buổi nợ âm, tự động lọc theo Sale phụ trách.
30. **Cơ chế đối soát workbook (cập nhật 2026-10-10):** Preview phân loại mới/không đổi/ghi đè/lỗi/ngoài scope; commit phần hợp lệ sau xác nhận. Chỉ match ClassSession đã tồn tại theo mã học viên + lớp trong scope + ngày + giờ; không tự tạo hoặc đoán học viên/lớp/buổi.
31. **Bộ tài khoản kiểm thử chuẩn hóa:** Tạo sẵn 5 tài khoản test với mật khẩu chung `123456`: `admin@gmail.com` (ADMIN), `cskh1@gmail.com` (CS), `cskh2@gmail.com` (CS), `cskh3@gmail.com` (CS), `teacher@gmail.com` (TEACHER) và phân bổ dữ liệu học viên cho các Sale.
32. **Mở rộng Nhập & Xuất Excel cho tất cả các vai trò & Tách biệt Sale với CSKH:**
    - **Tách biệt Sale và CSKH (Cập nhật Quyết định 26):** Cột `Sale` trong Sheet 1 không phải là tài khoản CSKH (`cs_id`), mà là trường dữ liệu nhân viên kinh doanh độc lập. Hệ thống bổ sung bảng `Sale` (`sales`) liên kết với `Enrollment.sale_id`. Cột `Sale` trong Excel tự động tạo mới / liên kết bản ghi `Sale`.
    - **Gán CSKH khi import:**
      - **CSKH (`CS` role) upload:** Học viên mới tự động gán vào tài khoản CS đó (`cs_id = actor.id`). Học viên cũ đã thuộc CS này (`enrollment.cs_id === actor.id`) được ghi đè cập nhật bình thường. Học viên cũ đang thuộc CS khác (`enrollment.cs_id !== actor.id`) không được ghi đè trực tiếp mà được gắn nhãn `REQUEST_TRANSFER`, tự động tạo yêu cầu chuyển CS trong hàng đợi phê duyệt để Admin/Manage duyệt.
      - **Quản trị viên / Quản lý (`ADMIN`, `MANAGE`) upload:** Giao diện có bộ chọn tài khoản CSKH phụ trách; cả học viên mới và học viên cũ được gán cho CSKH được chọn.
    - **Data Scope vai trò:** Cả 4 vai trò (`ADMIN`, `MANAGE`, `CS`, `TEACHER`) đều có quyền sử dụng tính năng Nhập/Xuất Excel; `TEACHER` chỉ import điểm danh Sheet 3 cho các lớp mình phụ trách giảng dạy (`ClassTeacher`).
    - **Sheet 1 (`1.Chăm sóc`):** Kiểm tra theo cặp `(ID, Gói học)`; nếu đã có thì ghi đè (ô trống trên Excel xóa trắng trong DB để đồng bộ tuyệt đối; giữ nguyên lịch sử chăm sóc CareLog/CareTask); nếu chưa có thì thêm mới trực tiếp vào Database.
    - **Sheet 3 (`3.Chấm buổi`):** Kiểm tra theo cặp `(ID, Gói học)`; nếu đã có thì ghi đè điểm danh theo ngày (ô ngày trống trên Excel giữ nguyên điểm danh cũ); nếu chưa có thì bỏ qua dòng đó và ghi cảnh báo lỗi.
    - **Định dạng file:** Tối ưu cho file có cả 2 sheet, đồng thời hỗ trợ linh hoạt nếu file chỉ có riêng Sheet 1 hoặc riêng Sheet 3.
33. **Nâng cấp giao diện điểm danh (cập nhật 2026-10-10):**
    - Trạng thái `ATTENDED` hiển thị ký hiệu `1`, nhưng mỗi Attendance luôn là đúng một buổi và không cho nhập `2`, `3`.
    - Thay đổi từng học viên lưu ngay; thao tác nhiều học viên hoặc cả lớp bắt buộc xác nhận.
    - Mọi số dương trong Excel chỉ được chuẩn hóa thành `ATTENDED`; không lưu giá trị số.
34. **Đối soát hai nguồn (2026-10-10):** CSKH phụ trách được phân xử trong scope; ADMIN/MANAGE được phân xử mọi trường hợp. Phân xử bắt buộc có lý do. Dữ liệu pending/conflict không được tác động số buổi hoặc automation.
35. **Chuẩn hóa Gói học (2026-11-17):** Kaiwa `Gói học` và JLPT `Gói SP` cùng dùng `Enrollment.package_id -> Package`; JLPT `Mã khóa học` lưu riêng tại `Enrollment.course_code`. `Enrollment.level` không còn là nơi ghi Gói SP cho dữ liệu mới.
    - Bảng và form Web hiển thị cùng nhãn **Gói học** cho `Tổng!K` và `Data JLPT_Inhouse!J`.
    - **Trạng thái HV** hiển thị `Tổng!D` hoặc `Data JLPT_Inhouse!C`. **Trạng thái** hiển thị `Tổng!V` hoặc `Data JLPT_Inhouse!O`. Bộ lọc và báo cáo dùng `Data JLPT_Inhouse!S` hiển thị nhãn **Trạng thái ghi danh**.
36. **Không gian Giáo viên (2026-11-17):** Tài khoản chỉ có role `TEACHER` dùng sidebar riêng gồm Dashboard; nhóm Giảng dạy (Điểm danh, Lịch dạy, Việc cần xử lý, Học viên của tôi); nhóm Cá nhân (Thông báo, Hồ sơ giáo viên). Tài khoản đa vai trò giữ sidebar đầy đủ. Hồ sơ cá nhân cho phép giáo viên tự sửa `phone` và `email`; mã, tên, loại và trạng thái do Admin/Manage quản lý.
37. **Lưu trữ mềm Student (2026-11-20):** Chỉ `ADMIN` được xóa học viên khỏi sản phẩm. Thao tác đặt `Student.deleted_at/deleted_by_id`, giữ nguyên toàn bộ Enrollment, lớp, điểm danh, chăm sóc và lịch sử nhắn tin trong DB; học viên đã lưu trữ bị loại khỏi UI, dashboard, import match, liên kết Zalo/LINE và automation mới. UI bắt buộc xác nhận trước khi thực hiện.
38. **Riêng tư lịch sử điểm danh Giáo viên (2026-11-23):** Tài khoản thuần `TEACHER` chỉ nhận và hiển thị `teacher_status`, bài học, ghi chú GV và `cs_note`; backend không trả trạng thái CSKH, kết quả final/reconciliation hay admin resolution. Lịch sử là chỉ đọc; mọi thao tác ghi nằm ở `Nhập điểm danh`. Tài khoản đa vai trò tiếp tục theo union-role và giữ giao diện/response đặc quyền.
39. **Nhật ký học tập JLPT (2026-11-23):** Không tạo hệ thống điểm danh thứ hai. Chuyên cần và ghi chú tiếp tục dùng `Attendance`; bốn tiêu chí Chuẩn bị/Thái độ/BTVN/Số câu đúng lưu trong `JlptLearningRecord` theo đúng `EnrollmentClass + ClassSession`. Dữ liệu tiêu chí không bị xóa khi học viên chuyển sang trạng thái vắng.
40. **Chương trình cấp lớp và template JLPT động (2026-11-23):** `Class.program_type` là nguồn tường minh `KAIWA|JLPT`; toàn bộ Class JLPT N2–N5 dùng một `JlptSessionTemplate` singleton toàn cục, không gắn template vào Class và không chọn template theo level/course code. TEST là metadata động của vị trí buổi, không hardcode và không thay ngày/giờ hoặc tự tạo/xóa ClassSession.
41. **Tương thích NKHT legacy (2026-11-23, cập nhật 2026-12-04):** `O` → `ATTENDED`, `X` trống ghi chú → `ABSENT_UNAPPROVED_C`. `X` có ghi chú và `0.5X` cần duyệt. Dấu `[STATUS:…]` khôi phục trạng thái khi import bản sao lưu đã xác minh và được loại trước khi lưu ghi chú.
42. **Quyền và đồng bộ NKHT (2026-11-23):** Chỉ ADMIN import NKHT và cấu hình/chạy sync; ADMIN/MANAGE/CS export trong scope, TEACHER không export. Import thủ công dùng blank-as-keep và conflict per-field; sync tự động dùng Sheet là nguồn tuyệt đối, blank-as-clear nhưng chỉ ghi teacher side của Attendance rồi reconciliation. ADMIN/MANAGE xử lý hàng chờ chuẩn hóa theo scope.
43. **Backfill Class JLPT legacy (2026-11-23):** Course code chỉ xét EnrollmentClass JLPT `ACTIVE`, bỏ qua lịch sử; zero/multiple active course code chuyển ADMIN xử lý. Level chỉ tự đề xuất khi class code và mọi active course code cùng chỉ về đúng một N2–N5; Combo/thiếu/xung đột xử lý thủ công. Dry-run không ghi DB và phải được ADMIN duyệt trước backfill.

44. **Nhật ký JLPT inline và học viên chuyển lớp (2026-11-24, user duyệt):** Nhập bốn tiêu chí ngay trong bảng điểm danh, không form riêng. EnrollmentClass TRANSFERRED được đọc/ghi tại đúng ca có Attendance chưa xóa của chính record đó; giữ trạng thái chuyển lớp, class/CS scope và phân công giáo viên theo ngày ca. Không mở rộng cho ca khác hoặc các trạng thái không ACTIVE/TRANSFERRED.

## 2026-11-25 — Dropdown nhập điểm danh

Dùng cùng dropdown sáu trạng thái và `-` cho các vai trò trong hai chế độ nhập. `+` mở menu, chọn trạng thái mới tạo/tái sử dụng ca và ghi điểm danh; `-` gỡ điểm danh của học viên/phía hiện tại, không xóa ca dùng chung hay dữ liệu phía khác. Giao diện gọn, có màu, không icon. Không đổi enum/API/schema hoặc quy tắc final.

## JLPT legacy partial-sync — 2026-11-30

User xác nhận giữ đúng plan: đồng bộ các mục hợp lệ đã chọn; lỗi mapping/giá trị đã định vị loại phạm vi liên quan, đích trùng loại mọi bản trùng. Lỗi cấu trúc/định danh không thể định vị an toàn vẫn chặn nguồn. Không biến lỗi nguồn thành ô trống để xóa Web; lịch sử phải ghi mục lỗi bị loại và partial outcome. Không đổi blank-as-keep của upload độc lập.

## Phạm vi nguồn đồng bộ học viên và chăm sóc — 2026-12-01

- Dữ liệu học viên JLPT lấy `Data JLPT_Inhouse!A:Y` ở mẫu có Mã GV tại W và `A:X` ở mẫu cũ, rồi tra số buổi theo mã khóa trong `Setting`. Luồng Nội dung chăm sóc JLPT đọc `Z:BE` ở mẫu mới hoặc `Y:AZ` ở mẫu cũ, dùng cột định danh để khớp ghi danh hiện có. Chăm sóc Kaiwa lấy nguồn `1.Chăm sóc`.
- Chỉ hai nguồn tổng học viên JLPT/Kaiwa có link Google Sheets mới được bật chạy theo lịch. Các nguồn khác, gồm NKHT, chạy thủ công.

## Đồng bộ lần đầu từ nguồn Học viên tổng — 2026-12-03

- Khóa các trường do file tổng quản lý sau lần đồng bộ đầu, áp dụng ngay cho hồ sơ và ghi danh đã có dấu vết đồng bộ nguồn tổng. Hồ sơ tạo trên Web vẫn được đồng bộ lần đầu nếu chưa có dấu vết đó.
- Mã học viên, chương trình, gói học và ngày đóng phí xác định ghi danh. Khi đồng bộ ghi danh mới của học viên đã đồng bộ, giữ thông tin cá nhân hiện tại trên Web.
