# Project Status

## Form chỉnh sửa học viên — 2026-12-19

- Tác vụ Chỉnh sửa trên Học viên và Báo cáo HV dùng bốn tab theo ghi danh và chương trình của dòng. Form gửi các trường đã đổi và giữ dữ liệu của các cột còn lại. [API học viên](api/students.md)
- Khung Chỉnh sửa giữ nguyên kích thước khi đổi tab. Nội dung cuộn dưới thanh tab và nhãn trường viết theo kiểu câu.

## Cột hồ sơ và chăm sóc — 2026-12-19

- Học viên và Báo cáo HV hiển thị Mã gói học, Gói học, Tên giáo viên, Nội dung chăm sóc học viên và Trạng thái HV sau từng mốc. JLPT có cột Tình trạng tài khoản riêng.
- Mẫu JLPT mới dùng W:X cho giáo viên, Y:Z cho lớp và AA:BF cho chăm sóc. Kaiwa đọc tên giáo viên ở AF và mã lớp hiển thị từ dòng cuối của AH. Nguồn học là văn bản lưu theo ghi danh trên Web. [Ánh xạ đồng bộ và sao lưu](api/imports.md)

## Nhập bàn giao ca trong bảng — 2026-12-17

- Với tài khoản CTV, tab **Bàn giao ca ngày** đứng trước **Nhật ký trực ca tối** và là tab mặc định.
- CVHT có thể xóa dòng nhật ký ca tối đã được trả về từ ca trực, với xác nhận và audit.
- Tab **Nhật ký ca tối** của CVHT đã sắp xếp lại các cột theo sheet **Nhật ký trực ca tối** và thêm **Thao tác** ở cuối bảng.
- Ca ngày bàn giao có dòng nhập tự lưu, mã CVHT ngắn và thao tác **Xóa** cho bản nháp cá nhân. Nút **Gửi CTV** nằm trên bộ lọc. Card **Cộng tác viên trực ca tối** trong **Cấu hình hệ thống** mở trang cài đặt lịch trực hằng ngày. [Chi tiết](phases/enhancement-shift-handovers.md)
- Bàn giao ca dùng chung cho mọi chương trình. Nhập Excel tiếp tục nhận diện các việc đã nhập theo định dạng cũ.
- CTV có thể đổi tình trạng ngay trong bảng khi ca đang mở.
- CTV nhập trực tiếp công việc phát sinh trong **Nhật ký trực ca tối**. Việc CVHT gửi nằm ở **Bàn giao ca ngày**.
- CTV có quyền chỉ xem **Học viên**, **Báo cáo HV** và báo cáo chi tiết theo ghi danh của mọi CVHT.

## Bàn giao ca CVHT và CTV — 2026-12-15

Thêm role CTV, cấu hình một CTV mỗi ca, gửi theo giờ Việt Nam, chốt ca và yêu cầu bổ sung. Hỗ trợ xem trước và nhập việc còn mở theo chương trình. [Phase bàn giao ca](phases/enhancement-shift-handovers.md)

## Cột mã giáo viên trong Điểm danh & Lớp học — 2026-12-15

- Bảng lớp và các dòng học viên trong trang **Điểm danh & Lớp học** hiển thị thêm cột **Mã GV** cạnh tên giáo viên.

## Sao chép thông tin học viên — 2026-12-15

- Giáo viên có thể chọn và sao chép nội dung trong bảng **Học viên của tôi**.

## Gợi ý giáo viên — 2026-12-15

- Form phân công giáo viên và form học viên dùng hai ô tra cứu theo mã và tên. Danh sách gợi ý căn theo ô đang nhập.

## Lịch đồng bộ dữ liệu — 2026-12-15

- Các nguồn Google Sheets và Excel có thể bật lịch riêng từ Danh sách nguồn hoặc Cấu hình. Excel dùng bản file trên máy chủ.
- Lịch áp dụng cả chăm sóc, điểm danh và báo cáo học tập. NKHT tiếp tục tạo mục Chờ duyệt theo quy tắc đã chốt.

## Chỉnh sửa lớp học và tiêu đề bộ lọc — 2026-12-15

- Hộp chỉnh sửa hiển thị thông tin lớp và giáo viên ở hai cột trên desktop. Mã lớp học bắt buộc và đứng trước tên lớp trong form.
- Tiêu đề khung tìm kiếm và bộ lọc viết theo kiểu câu.

## Nguồn điểm danh giáo viên — 2026-12-13

- Nhóm **Điểm danh GV** lấy mã và chương trình dạy từ danh mục Giáo viên. Nguồn Kaiwa dùng lịch dạy, nguồn JLPT dùng luồng NKHT hiện có. Mỗi nguồn mới chờ gắn file Excel hoặc link Google Sheets và chạy thủ công.

## Xem trước báo cáo học tập Kaiwa — 2026-12-13

- Cùng nội dung báo cáo được tính là không thay đổi sau khi MySQL lưu lại các trường JSON theo thứ tự khác.

## Nguồn Kaiwa theo CVHT — 2026-12-12

- Danh sách Đồng bộ có ba nguồn Nội dung chăm sóc đọc tab `1.Chăm sóc` và ba nguồn Điểm danh CVHT đọc tab `3.Chấm buổi`. Mỗi cặp chạy thủ công cho ghi danh Kaiwa của CVHT tương ứng trên Web.
- CVHT1 dùng lại hai cấu hình đã có. CVHT2 và CVHT3 có thể gắn file Excel hoặc link Google Sheets riêng ở từng nguồn.

## Bộ lọc nguồn học viên — 2026-12-12

- Chương trình của nguồn đã lưu hiển thị ở chế độ chỉ đọc. Nguồn học viên lọc theo trạng thái trên Sheet và khoảng năm bắt đầu học ở Cấu hình và Xem trước.

## Đồng nhất tìm kiếm và bộ lọc — 2026-12-12

- Áp dụng cấu trúc trang Học viên cho Nhiệm vụ & Thông báo, Đối soát điểm danh, Gói học, Giáo viên, Việc cần xử lý, Đồng bộ, Sao lưu dữ liệu, Lịch sử hoạt động và Người dùng & Phân quyền.
- Cụm Ngày học của Đối soát giữ nhãn, dropdown và ô ngày cùng hàng khi đủ chỗ.
- Trong Điểm danh & Lớp học, nút thu gọn/mở rộng nằm cạnh ô ngày ở hàng hiển thị của bộ lọc. Bỏ mục Lịch dạy khỏi menu của staff và giáo viên. Giáo viên có thể xem ca theo tuần trong Lịch sử điểm danh.

## Thanh lọc nhiệm vụ chăm sóc — 2026-12-12

- Số nhiệm vụ nằm ở góc trái hàng dưới thanh tìm kiếm. Nút Xóa lọc nằm bên phải cùng hàng và khả dụng khi có điều kiện.

## Khoảng cách hàng tìm kiếm và bộ lọc — 2026-12-12

- Ô tìm kiếm ở thanh lọc dùng chung và trang quản lý dữ liệu ưu tiên 28rem. Các ô lọc giãn đều theo hàng và tự xuống hàng trên màn hình hẹp.
- Ô tìm kiếm học viên dùng độ rộng riêng ở cả desktop và mobile. Quy tắc kích thước của các ô lọc nhanh có độ ưu tiên thấp hơn.

## Bộ lọc bảng — 2026-12-12

- Thanh lọc dùng ô tìm kiếm rộng hơn và các ô lọc nhanh gọn hơn. Bộ lọc ngày và số có chế độ Bằng và Từ … đến.
- Học viên, Báo cáo HV và Điểm danh & Lớp học dùng sáu trạng thái cho Kaiwa và Active/Deactive cho JLPT. Báo cáo chuyên cần JLPT cũng lọc theo Active/Deactive.

## Cấu hình Google Service Account — 2026-12-12

- ADMIN quản lý khóa dùng chung cho Đồng bộ và Sao lưu tại Cấu hình hệ thống → Google Service Account. Hai mục kết nối cũ đã được gỡ khỏi menu Dữ liệu.

## Giáo viên trong nguồn tổng — 2026-12-11

- Xem trước và xác nhận JLPT/Kaiwa ưu tiên mã giáo viên trên Web, sau đó đối chiếu tên duy nhất. Dòng không khớp vẫn có thể đồng bộ học viên và lớp.

## Hoàn tác nguồn tổng học viên — 2026-12-11

- Hoàn tác xóa hồ sơ mới và tài nguyên tạo trong phiên khi không còn được sử dụng, khôi phục các trường của ghi danh có sẵn và cho phép nhập lại.

## Cấu hình chương trình lớp — 2026-12-11

- ADMIN và MANAGE đổi chương trình trong form sửa lớp theo phạm vi được cấp. Đồng bộ nguồn tổng tìm lớp theo mã khi nguồn có mã.

## Lịch sử điểm danh theo tuần cho giáo viên — 2026-12-11

- **Điểm danh → Lịch sử điểm danh → Theo tuần** hiển thị các ca đã ghi nhận từ thứ Hai đến Chủ nhật, dùng chung bố cục với **Lịch dạy**. Bộ lọc lớp và chương trình áp dụng cho cả tuần.
- Thẻ ca mở kết quả của từng học viên, bài học và ghi chú ở chế độ chỉ đọc. **Đến Nhập điểm danh** chuyển tới đúng lớp, ngày và ca để thao tác.

## Danh sách giáo viên — 2026-12-07

- Bỏ cột Loại giáo viên khỏi bảng. ADMIN có thể xóa hồ sơ sau khi xác nhận. Hồ sơ có tài khoản, phân công lớp, buổi học hoặc nguồn đồng bộ được bảo vệ.

## Mẫu nguồn tổng JLPT cập nhật — 2026-12-07

- Mẫu mới của `Data JLPT_Inhouse` có Mã GV W, Mã lớp X, Tên lớp Y và vùng chăm sóc Z–BE. Parser và Preview nhận cả mẫu cũ. Báo cáo HV JLPT hiển thị các lần kiểm tra 1–11.
- Mẫu mới tiếp tục tra tổng số buổi từ `Setting` và dùng điểm danh Web cho số buổi đã học, còn lại.

## Cột Học viên và Báo cáo HV theo chương trình — 2026-12-07

- Web dùng chung nhãn **Gói học**, **Trạng thái HV** và **Trạng thái** cho Kaiwa/JLPT. Bộ lọc và báo cáo theo trạng thái ghi danh JLPT có nhãn riêng.
- Bảng, menu cột và form hiển thị trường phù hợp với chương trình. Báo cáo mở theo ghi danh. Bản xem trước đồng bộ hiển thị ô nguồn và nhãn Web theo từng trường có ánh xạ.

## Danh sách giáo viên đang dạy — 2026-12-07

- Hồ sơ giáo viên có Chương trình dạy và Trình độ giảng dạy. API QA đã trả đủ hai trường cho 112 hồ sơ nhập từ 115 dòng Excel. Cơ sở dữ liệu QA hiện có 118 hồ sơ.

## Thao tác chỉnh sửa — 2026-12-07

- Nút chỉnh sửa trên các trang dùng biểu tượng Pencil màu xanh. Quản lý giáo viên của lớp nằm trong hộp Chỉnh sửa lớp → Giáo viên.

## Danh sách nguồn Đồng bộ và Sao lưu — 2026-12-07

- Danh sách nguồn bỏ bốn thẻ thống kê tổng quan.
- Cấu hình và kết nối của Sao lưu hiển thị Google Service Account. Ánh xạ cột được quản lý trong Cấu hình hệ thống.

## Nhập điểm danh và nhật ký JLPT — 2026-12-07

- Nhập điểm danh hiển thị riêng kết quả GV và CSKH theo ca ở cả hai chế độ xem. Ô chưa có kết quả dùng dấu `—`.
- Admin có thể nhập tiêu chí trực tiếp khi lớp và ca đủ điều kiện. Nếu ghi danh JLPT thuộc lớp còn gán Kaiwa, bảng hiển thị lý do ngay tại cột Chuẩn bị bài. Kiểm tra chỉ đọc trên cơ sở dữ liệu QA xác nhận tình trạng này ở các lớp trong ảnh.

## Chuyên cần trong file giáo viên JLPT — 2026-12-04

- `X` có ghi chú và `0.5X` cần duyệt. Khi đồng bộ, các mục đã chọn giữ điểm danh hiện tại cho đến khi có quyết định A/C. `X` trống ghi chú ghi C.

## Nguồn Báo cáo học tập Kaiwa — 2026-12-04

- Khi tạo học viên Kaiwa, hệ thống thêm một nguồn Báo cáo học tập chờ cấu hình. Hồ sơ Kaiwa hiện có và còn thiếu nguồn được bổ sung một lần khi trang Đồng bộ nạp danh sách nguồn sau cập nhật. Người có quyền chọn link Google Sheets hoặc file Excel và chạy đồng bộ thủ công.

## Xem trước đồng bộ Sheet và Web — 2026-12-04

- Bảng xem trước tách giá trị nguồn, dữ liệu Web hiện tại và giá trị dự kiến ghi, có bộ lọc theo trạng thái. Giáo viên JLPT hiển thị riêng mục cần duyệt và mục lệch với điểm danh CVHT.

## Điểm danh Theo học viên — 2026-12-04

- API ghi danh trả mã ca trên từng lượt chấm để bảng Điểm danh Theo học viên ghép kết quả CVHT vào đúng ngày và ca.

## Tắt lịch đồng bộ tự động — 2026-12-04

- ADMIN và MANAGE có thể tắt lịch ngay từ danh sách nguồn hoặc hộp cấu hình khi phiên đồng bộ đang chạy. Bộ lập lịch kiểm tra trạng thái bật lần nữa trước khi bắt đầu phiên mới.

## Lịch sử theo nguồn đồng bộ — 2026-12-04

- Menu từng nguồn mở lịch sử đã lọc theo mã nguồn. Trang chi tiết dùng mã phiên thực và giữ bộ lọc nguồn khi quay lại.

## Hiển thị lớp ở Điểm danh giáo viên — 2026-12-04

- Danh sách lớp trả chương trình của lớp. Đồng bộ nguồn tổng ghi đúng chương trình khi tạo lớp và báo lỗi theo dòng nếu lớp đích khác chương trình hoặc không xác định được duy nhất.

## Đồng bộ lần đầu từ nguồn Học viên tổng — 2026-12-03

- Hồ sơ và ghi danh đã đồng bộ từ nguồn tổng được bỏ qua ở các lần sau. Ghi danh mới của học viên cũ giữ thông tin cá nhân trên Web. Dropdown cấu hình dùng cùng nhãn với danh sách nguồn.

## Đồng bộ file giáo viên JLPT — 2026-12-03

- Nguồn điểm danh GV JLPT đọc cả điểm danh cá nhân và nhật ký học tập từ một workbook. Nguồn xuất hiện trong tab **Điểm danh GV** cùng các nguồn GV Kaiwa.

## Phân loại nguồn đồng bộ — 2026-12-03

- Tab **Nội dung chăm sóc** chứa nguồn Kaiwa và JLPT. Tên các tab trên danh sách đồng bộ khớp với nhãn trong cột Phân loại.
- Thanh tab chỉ hiện phân loại có nguồn trong chương trình đang xem và luôn có **Tất cả nguồn**.

## Tách luồng hồ sơ và chăm sóc JLPT — 2026-12-01

- Hồ sơ JLPT đọc `A:Y` ở mẫu có Mã GV và `A:X` ở mẫu cũ. Nguồn Nội dung chăm sóc JLPT đọc `Z:BE` hoặc `Y:AZ` tương ứng và cập nhật ghi danh đã có sau khi xác nhận. Nguồn **Nội dung chăm sóc Kaiwa** đọc tab `1.Chăm sóc`.
- Hai cấu hình nguồn tổng học viên kết nối Google Sheets hỗ trợ chạy tự động. Xem [phase đồng bộ JLPT](phases/enhancement-jlpt-legacy-sync-backup.md).

## Bộ lọc chương trình — 2026-12-01

- Các bảng nghiệp vụ Kaiwa/JLPT chọn một chương trình, mặc định Kaiwa. Liên kết Học viên, Lớp học và Đối soát điểm danh giữ chương trình khi chia sẻ. Xem [phase điểm danh](phases/phase-04-attendance.md).
- Danh sách cấu hình và lịch sử của Đồng bộ và Backup dữ liệu có bộ lọc Tất cả, Kaiwa và JLPT. Tất cả là mặc định.

## Cấu hình nguồn đồng bộ — 2026-12-01

- Bảng nguồn và hộp thoại cấu hình hiển thị file hoặc link Google Sheets cùng tab mà từng luồng dùng. Hồ sơ JLPT hiển thị cả `Data JLPT_Inhouse` và `Setting` theo tên đã cấu hình. Nhật ký học tập JLPT liệt kê tab NKHT, `Info` và lịch theo năm. Xem [phase đồng bộ JLPT](phases/enhancement-jlpt-legacy-sync-backup.md).

## Lịch sử & Bảng tháng — 2026-12-01

- Mở thẳng bảng điểm danh theo tuần hoặc tháng ở cả hai chế độ Theo học viên và Theo lớp học. Chú giải Trạng thái ô điểm danh nằm dưới bảng, trên phân trang.
- Ô chưa có kết quả hiển thị `–` kể cả khi lớp đã có ca. Kết quả đã ghi và ghi chú vẫn mở được từ bảng theo quyền hiện tại.
- Luồng nhập điểm danh tạo hoặc dùng lại ca khi lưu mã. Khi gỡ lượt chấm cuối của học viên, ô về `–` và ca chung tiếp tục lưu dữ liệu của lớp. Xem [phase điểm danh](phases/phase-04-attendance.md).

## JLPT legacy sync/backup — Phase 4 hardening checkpoint, 2026-12-01

- Reimport nhận đúng binary backup local đã commit bằng checksum và kiểm tra mapping hiện tại; giữ KT riêng/nhiều ca trong ngày, không sửa metadata/GLOBAL. Mọi upload thủ công vẫn blank-as-keep.
- Token import gắn actor/dùng một lần; Serializable confirm chặn stale Web/mapping/ngày giờ ca trước ghi. Backup phân biệt Google chưa ghi/không xác định/đã xác nhận; sync giữ số lượng đã commit nếu lưu tổng kết lỗi.
- UI hiển thị đúng cảnh báo backend và bắt preview lại sau lỗi commit. Backend 147/147 tests trong 12 suites đạt (exit 0), vẫn có cảnh báo Jest về tác vụ bất đồng bộ chưa đóng; không tuyên bố đã khắc phục. Frontend 71/71 tests đạt; build TypeScript/Vite cuối PASS (2715 modules), còn cảnh báo chunk >500 kB. Backend typecheck/build PASS. Lint bị chặn bởi tool/config hiện hữu.
- Browser harness cô lập kiểm tra cảnh báo/empty/error ở desktop/tablet/<640; viewport bị clamp 501px nên chưa nghiệm thu 390px/full panel/auth. Xem [phase checkpoint](phases/enhancement-jlpt-legacy-sync-backup.md).
- Chưa production acceptance: cần MySQL/Google-copy được duyệt, full workbook fidelity, lịch sử phân công/pending linkage. Không schema/migration/ghi DB hoặc Google thật, không gửi tin nhắn. Dừng review sau quality gates.

## JLPT legacy sync/backup — Phase 3 implementation checkpoint, 2026-11-30

- Đã có mode TEACHER_JLPT: adapter đúng mẫu GV, target riêng không trùng nguồn sync, preview before/after, token commit, duyệt vùng AUTO, snapshot/khóa đích và audit vùng thực tế.
- Chỉ xuất teacher side + bốn tiêu chí theo enrollment scope ADMIN/MANAGE/CS; sáu trạng thái/false/0/null, nhiều ca/ngày. Không thêm metadata tab hoặc sửa formula/Setting; download kiểm tra scope/config và checksum.
- UI/API đã nối; backend 106/106 tests trong 11 suites, frontend 70/70 tests đạt; HTTP route/controller dùng auth/service giả lập. Kết quả validation cuối và giới hạn tại [phase checkpoint](phases/enhancement-jlpt-legacy-sync-backup.md).
- Chưa nghiệm thu end-to-end MySQL/Google-copy, nhãn KT riêng qua reimport, phân công lịch sử và full responsive 390px. Phase 3 là checkpoint code, không phải production acceptance; Phase 4 chưa bắt đầu.
- Không schema/migration/ghi DB hoặc Google thật, không gửi tin nhắn. Dừng để review trước phase tiếp theo.

## JLPT legacy sync/backup — Phase 2 checkpoint, 2026-11-30

- Resolver lịch năm đã nối vào preview/commit/AUTO NKHT; commit theo field được chọn, kiểm tra actor/token/config/nguồn/Web, transaction và audit.
- Chi tiết Lịch sử có tab Chờ duyệt cho X có note, quyết định A/C theo scope, review token và đọc lại nguồn cho task mới. Bỏ thành công giả, khóa rollback NKHT, chặn parser lịch GV JLPT cũ.
- Backend build và 69/69 tests trong 6 suites đạt; frontend build/TypeScript và 67/67 tests đạt sau chạy lại tuần tự (lượt song song trước gặp thiếu bộ nhớ). Chưa có HTTP/DB integration thật hoặc nghiệm thu UI NKHT do dừng ở đăng nhập.
- User đã chốt và đã code partial-sync: lỗi mapping/giá trị cục bộ bị loại, phần hợp lệ vẫn được chọn commit, lỗi cấu trúc/định danh không an toàn vẫn chặn nguồn. Audit task reuse, failure sau commit và config race còn cần harden trước production.
- Không schema/migration/ghi DB hoặc Google Sheet thật. Backup Phase 3 chưa bắt đầu.
- Chi tiết: [phase legacy sync/backup](phases/enhancement-jlpt-legacy-sync-backup.md). Dừng checkpoint để review trước phase tiếp theo.

## Đổi tên cột điểm kiểm tra — 2026-11-30

- Đổi nhãn `Số câu đúng` thành `Điểm kiểm tra` trong các bảng nhập điểm danh dùng chung (bao gồm không gian giáo viên); nhãn trợ năng dùng cùng tên mới.
- Giữ nguyên field dữ liệu, quy tắc nhập, quyền và autosave; không đổi API/schema, không migration.
- Bổ sung regression test nhãn cột; kết quả kiểm tra được ghi trong CHANGELOG.

## Sửa tương thích frontend sau merge — 2026-11-25

- Giữ bộ lọc learning/toolbar và menu cột absolute của local; bổ sung `embedded`/`showHeader` cho nơi dùng từ remote, bỏ phần fixed positioning ghép dở không được sử dụng.
- Bổ sung align/wrap cho cột đối soát; scope và metadata bảng tại điểm danh/JLPT/đồng bộ. Giữ handler, quyền, rule lưu/xóa điểm danh và cấu trúc lớp/học viên.
- Frontend production build (gồm TypeScript), 61/61 regression tests và `git diff --check` đạt. Thêm 2 test tương thích FilterBar; không bỏ hay nới lỏng test layout.
- Lint vẫn bị chặn vì thiếu ESLint config từ trước; build cảnh báo bundle lớn hơn 500 kB. Không đổi backend/API/schema, không chạy migration, không push.
- Browser read-only bằng phiên TEACHER: trang điểm danh tải được, menu cột mở/đóng, console không lỗi. Chỉ xác minh tại viewport thực tế 1604/942/626px; công cụ resize không đạt đúng 1440/768/390px, Inbox/admin không truy cập bằng role hiện tại. Chưa nghiệm thu responsive đầy đủ hoặc clipping menu ở viewport hẹp.

## Thứ tự và khoảng cách bộ lọc — 2026-11-25

- Hàng 2 ưu tiên Hiển thị + Cột hiển thị ở đầu, ngày/kỳ ở cuối và căn phải; bỏ nút khớp GV khỏi hàng 2 của hai chế độ điểm danh.
- Hàng 1 dùng gap cố định và độ rộng co giãn, search rộng hơn điều kiện; không giãn khoảng trắng bằng space-between giữa từng ô.
- Frontend regression 42/42 và production build (gồm TypeScript) đạt; menu cột trong learning panel mở từ đầu nhóm, có giới hạn chiều rộng. Lint vẫn bị chặn bởi ESLint config còn thiếu. Browser responsive chưa trực tiếp xác minh do lỗi navigation timeout ở lượt trước, không tự retry.
- Không đổi backend/API/phân quyền hoặc dữ liệu nghiệp vụ trong lượt chỉnh layout này.

## Bộ lọc học tập — cập nhật 2026-11-25

- Một tiêu đề `Tìm kiếm & Bộ lọc`; công cụ ngay trên bảng đã chuyển vào hàng 2 chung với chế độ xem/thời gian, bao gồm tùy chọn cột theo yêu cầu bổ sung.
- Hai điều kiện lịch/ngày học dùng checkbox có nhãn; hàng 3 luôn hiển thị cả khi chưa lọc. Điều kiện checkbox/chuyên cần có chip và reset chung.
- Phạm vi: Học viên, Báo cáo học tập/JLPT, Học viên của tôi, Lớp học/Điểm danh. Các toolbar/filter ngoài nhóm không đổi.
- Kiểm tra đạt: 39/39 frontend regression tests, 5/5 backend class-scope unit tests, backend typecheck, frontend production build và `git diff --check`. Browser desktop/tablet/mobile chưa thể mở do navigation timeout; lint chưa chạy được vì frontend thiếu ESLint config và backend thiếu executable `eslint` trong dependency hiện tại.
- Không migration, không thay dữ liệu nghiệp vụ; tác vụ độc lập không bắt đầu/chuyển phase Zalo.

## Điểm danh Theo lớp học — đồng nhất lớp 1:1 — 2026-11-24

- Theo yêu cầu user, lớp 1:1 không còn gộp lớp/học viên vào một dòng: mọi mô hình có dòng lớp với số học viên + mở/thu gọn và dòng học viên bên dưới.
- Điểm danh/ghi chú/JLPT nhập ở dòng học viên; dòng lớp giữ tổng hợp, bài học chung và thao tác lớp. Nút mở/thu gọn tất cả bao gồm 1:1; badge mô hình và dữ liệu giữ nguyên.
- 22/22 frontend regression tests đạt (2 test mới cho hierarchy/expand all). Browser desktop/tablet/mobile chưa trực tiếp xác minh do lỗi CDP trước đó; không đánh dấu UI acceptance pass.

## JLPT — sửa ô bị khóa với học viên đã chuyển lớp — 2026-11-24

- Root cause đã xác minh: học viên trong ảnh thuộc EnrollmentClass TRANSFERRED nhưng API chỉ trả ACTIVE. User duyệt cho nhập tại đúng ca đã có Attendance chưa xóa.
- Đã đồng bộ list/PATCH/bulk theo điều kiện ACTIVE hoặc TRANSFERRED + Attendance đúng session; giữ trạng thái xếp lớp, quyền lớp/CS và teacher assignment theo ngày ca.
- Live teacher API trên clone QA: GET 200 chứa đúng dòng; PATCH 200, GET đọc lại đúng; khôi phục giá trị ban đầu 200 và xác nhận vẫn TRANSFERRED. Không chạm DB gốc.
- Backend typecheck và 40/40 JLPT tests đạt. Browser UI vẫn chưa trực tiếp xác minh; cần tải lại trang để bỏ cache eligibility cũ.

## JLPT — tiêu chí nhập trực tiếp trong bảng điểm danh — 2026-11-24

- Theo yêu cầu mới, bỏ nút/modal Nhật ký JLPT khỏi màn điểm danh; thêm Chuẩn bị bài, Thái độ học tập, Bài tập về nhà, Số câu đúng ở cả Theo học viên và Theo lớp học (bao gồm dòng học viên con).
- Mỗi ô dùng đúng class/session/enrollment-class, tự lưu một field; dùng chung dữ liệu tải một lần mỗi ca, nullable values, trạng thái lưu/lỗi/thử lại. Không tự tạo ca từ tiêu chí học tập.
- CS/chế độ chỉ xem không sửa; khóa khi GV đánh dấu A/B/C/D/E hoặc ca bị hủy, giữ dữ liệu cũ. Kaiwa không có các cột mới khi lọc riêng.
- Local dev hiện dùng DB clone `automation_cskh_jlpt_qa` đã migrate/backfill an toàn và bật feature flag; DB gốc chưa migrate. Các mục bên dưới là checkpoint lịch sử trước rollout clone.
- Frontend typecheck/build đạt; 20/20 frontend tests đạt (6 regression mới). Lint bị chặn do thiếu ESLint config sẵn có.
- Browser QA/persistence và desktop/tablet/mobile **chưa xác minh**: công cụ đọc DOM/chụp ảnh lỗi CDP/Playwright timeout. Không coi đây là bằng chứng UI đã pass.

## Nhật ký học tập JLPT — Hoàn tất kế hoạch A–F — 2026-11-24

- Đã hoàn tất contract/schema/template/ClassSession/learning record/UI và NKHT manual preview→resolve→confirm/export.
- Google Sheet có flow `JLPT_LEARNING_LOG` multi-sheet với absolute-source semantics, run history/audit và hàng chờ chuẩn hóa theo data scope.
- Sync history có tab Chờ chuẩn hóa; export round-trip dùng `O/X` + `[STATUS:...]`, không xuất `0.5X`; TEACHER bị cấm export/import.
- Hardening cuối bổ sung task idempotency bằng unique pending key, rollback-safe transaction, shared Attendance post-commit lifecycle và ADMIN-only config/run sync; MANAGE chỉ resolve task trong scope.
- Xác minh: backend typecheck, frontend build, Prisma validate, OpenAPI 83 paths/65 schemas/104 refs, 17/17 import-sync hardening tests và 51/51 JLPT/ClassSession regression tests, `git diff --check` đạt.
- Rollout vẫn an toàn: `VITE_ENABLE_JLPT_LEARNING_LOG=false`; migration chưa apply và không ghi business data lên DB hiện tại.

## Nhật ký học tập JLPT — Chặng C learning record & UI — 2026-11-24

- Đã triển khai API list/PATCH một field/bulk transaction cho `JlptLearningRecord`, với AuditLog cùng transaction và không kích hoạt Attendance automation.
- Enforce row-level scope cho CS/MANAGE, attendance privacy cho pure TEACHER, teacher assignment hiệu lực theo ngày buổi học và invariant class/session/enrollment.
- UI JLPT có chế độ Theo buổi và Toàn khóa, autosave trạng thái từng ô, bulk có xác nhận, TEST highlight, CS read-only và khóa/ẩn tiêu chí khi vắng nhưng giữ dữ liệu DB.
- Feature được gate mặc định bằng `VITE_ENABLE_JLPT_LEARNING_LOG=false`; migration JLPT vẫn chưa apply trên DB hiện tại.
- Xác minh: backend typecheck, 44/44 regression test JLPT/ClassSession trong 3 suite, frontend production build, OpenAPI parse và diff check đạt. Browser responsive/Kaiwa QA còn chờ isolated migrated environment; frontend lint bị chặn vì chưa có ESLint config.

## Nhật ký học tập JLPT — Chặng B template & ClassSession backend — 2026-11-24

- Đã triển khai backend cho singleton template toàn cục: CRUD, preview/apply theo lớp, class template status, change request/approve/reject và chuyển `Class.program_type`.
- Apply/approval chỉ cập nhật `ClassSession.session_type/session_title` đã tồn tại; không tạo/xóa session hoặc đổi ngày/giờ. Session thiếu/thừa được trả dưới dạng diff/cảnh báo.
- RBAC/data scope đã enforce: ADMIN tạo/xóa; MANAGE chỉ đổi/duyệt template khi bao phủ mọi lớp JLPT; TEACHER chỉ gửi change request từ lớp được phân công; CS/TEACHER không sửa trực tiếp metadata template.
- Bổ sung AuditLog cho tạo/sửa/xóa template, apply metadata, program transition và review request; khóa đổi `session_number` hoặc xóa session khi đã có dữ liệu JLPT.
- Xác minh đạt: backend typecheck, 42/42 test trong 4 suite và `git diff --check`. Test persistence mới dùng mock vì database hiện tại chưa có migration JLPT.
- Migration `20261123103000_add_jlpt_learning_log_foundation` vẫn **chưa chạy**; không ghi dữ liệu nghiệp vụ trên database hiện tại.

## Nhật ký học tập JLPT — Chặng A contract & data foundation — 2026-11-23

- Chặng A hoàn tất theo thiết kế một template JLPT singleton toàn cục: source-of-truth docs, OpenAPI, Prisma schema, migration thủ công và dry-run audit đã đồng bộ.
- Q-017 đã RESOLVED: course code chỉ xét EnrollmentClass ACTIVE; level chỉ tự đề xuất khi class code và mọi active course code cùng chỉ về một N2–N5, ngoại lệ xử lý thủ công.
- Audit chỉ đọc 1.399 lớp: 1.071 Kaiwa, 328 JLPT, 0 mixed/unknown; 7 level chuẩn, 243 level đề xuất an toàn, 78 level cần xử lý thủ công; active course code gồm 270 unique, 2 missing và 56 multiple.
- Prisma format/validate, OpenAPI parse/ref, backend typecheck, 4/4 unit test, migration/write safety scan và `git diff --check` đều đạt. Tại thời điểm checkpoint Chặng A, các chặng API implementation, UI, import/export và Google Sheet sync chưa bắt đầu; hiện đã hoàn tất trong mục A–F phía trên.
- Migration `20261123103000_add_jlpt_learning_log_foundation` **chưa chạy trên database hiện tại**; không có dữ liệu nghiệp vụ nào được ghi bởi Chặng A.

## Lịch sử điểm danh riêng tư cho Giáo viên — 2026-11-23

- Tài khoản thuần `TEACHER` chỉ thấy trạng thái do mình chấm trong `Lịch sử điểm danh`; bảng tháng dùng `1/A/B/C/D/E`, `–` khi ca đã có nhưng GV chưa chấm và `·` khi không có ca.
- Nhật ký chỉ còn `Trạng thái của tôi`; drawer chỉ đọc hiển thị trạng thái GV, bài học, ghi chú GV và `cs_note`. Không có CSKH/final/reconciliation/admin resolution hoặc thao tác tạo/sửa/xóa/hàng loạt trong lịch sử.
- Backend role-shape dữ liệu ở class/session/attendance và teacher tracking/write responses nên trường nhạy cảm không xuất hiện trong Network. Tài khoản đa vai trò giữ response/UI đặc quyền hiện hành.
- Xác minh: presenter privacy 4/4 test pass; teacher-student-info 13/13 test pass. Backend typecheck và frontend build được chạy lại sau thay đổi cuối.


## Phân cụm sidebar staff — 2026-11-20

- Sidebar ADMIN được phân thành tám cụm: Tổng quan, Chăm sóc khách hàng, Đào tạo, Giáo viên, Đa kênh, Tự động hóa & Chiến dịch, Dữ liệu và Quản trị hệ thống.
- MANAGE dùng cùng cấu trúc nhưng không có Người dùng & Phân quyền/Cấu hình hệ thống; CS không có Gói học và nhóm Giáo viên. Sidebar tài khoản chỉ có TEACHER giữ nguyên.
- Thêm route `/teachers/schedule` và `/teachers/tasks` cho ADMIN/MANAGE; cả hai tái sử dụng màn hình hiện có và bắt buộc chọn giáo viên trước khi tải dữ liệu.
- Route `/imports` vẫn hoạt động nhưng không xuất hiện trong sidebar theo quyết định sản phẩm.

## Lưu trữ mềm học viên & chỉnh cột Thao tác — 2026-11-20

- Trang Hồ sơ học viên đã bỏ nút `Chuyển CVHT` ở header và nút `Đổi CVHT` từng dòng; cột Thao tác không còn sticky.
- Chỉ ADMIN thấy icon xóa và phải xác nhận. Backend `DELETE /api/v1/students/{studentId}` lưu `deleted_at/deleted_by_id`, không xóa Enrollment/Class/Attendance/Care/Messaging.
- Các truy vấn product, dashboard, import điểm danh, Zalo/LINE và automation đã lọc Student lưu trữ; worker không lấy delivery đang chờ của học viên đã lưu trữ.
- Import/Sheet Sync phát hiện mã học viên đã lưu trữ, đánh dấu lỗi hoặc từ chối thay vì cập nhật/phục hồi/tạo trùng; API tạo liên kết Zalo/LINE cũng kiểm tra Student active cho mọi vai trò.
- Migration `20261120045500_add_student_soft_delete` đã được áp dụng riêng và đánh dấu hoàn tất ngày 2026-11-20 để sửa lỗi `GET /api/v1/students` trả `500` do database thiếu `deleted_at/deleted_by_id`; không chạy gộp các migration cũ đang chờ.
- Xác minh sau sửa: đăng nhập ADMIN thành công; `GET /api/v1/students?page=1&pageSize=25` trả `200` với 25/2383 bản ghi; backend typecheck pass. Ba migration cũ `20261113064500_add_activity_history_indexes`, `20261117024000_unify_enrollment_package`, `20261120032000_align_excel_web_columns` vẫn chưa áp dụng.

## Zalo/LINE: sửa kết nối và kiểm thử product — 2026-11-19

- Đã chạy product local với MySQL hiện có, tắt worker/scheduler gửi tin. Không thay schema, migration hoặc dữ liệu nghiệp vụ.
- QR LINE tạo PNG tại backend; lỗi tạo QR, timeout, hủy/thay thế phiên được xử lý rõ ràng. Sửa listener Zalo/LINE, định dạng tin LINE, room realtime và khôi phục subscription sau reconnect.
- Bắt buộc token cho socket, tách room giữa hai nền tảng và bắt buộc chữ ký webhook OA; giữ nguyên scope chủ tài khoản.
- 113/113 test liên quan pass; backend/frontend typecheck/build pass. Browser kiểm chứng gửi/nhận/reconnect Zalo và LINE, hai tab LINE, và Omnichannel với provider giả lập + DB/API/Socket.IO thật; QR LINE kiểm chứng bằng SDK thật, chưa quét QR/PIN.
- Lint chưa chạy được do hạ tầng có sẵn: backend thiếu ESLint, frontend thiếu config. OpenAPI YAML đã parse thành công sau sửa một scalar mô tả cũ thiếu dấu nháy.
- Chưa xác nhận delivery tới điện thoại thật, bù lịch sử mất kết nối, đồng bộ reaction/read receipt, dedup counters hay recovery DB → queue/broadcast. Chưa bật production automation.
- Báo cáo chi tiết: `khao-sat/AI_REVIEW/10_ZALO_LINE_PRODUCT_FIX_VERIFICATION_2026-11-19.md`.

## Không gian Giáo viên — 2026-11-17

- Tài khoản chỉ có role `TEACHER` dùng sidebar riêng gồm Dashboard; Giảng dạy (Điểm danh, Lịch dạy, Việc cần xử lý, Học viên của tôi); Cá nhân (Thông báo, Hồ sơ giáo viên). Tài khoản đa vai trò giữ sidebar đầy đủ.
- Dashboard giáo viên tổng hợp lịch hôm nay/buổi tiếp theo, việc chờ xác nhận, thông báo mới, số lớp và số học viên đang phụ trách từ API có scope hiện hành.
- Route giáo viên chuẩn hóa dưới `/teacher/*`; alias route cũ vẫn redirect để giữ tương thích.
- Thêm `GET/PATCH /api/v1/teachers/me`; giáo viên chỉ tự sửa `phone` và `email`, thay đổi có AuditLog.
- Xác minh: backend typecheck pass; frontend production build pass; 5/5 unit test teachers pass; `git diff --check` pass. Browser QA pass ở desktop 1440×900, tablet 732px và viewport hẹp nhất công cụ hỗ trợ 627px; route mới, alias cũ, header link và drawer đều hoạt động, không có lỗi console hay tràn ngang. Frontend lint chưa chạy được vì repository chưa có ESLint config; build còn cảnh báo bundle lớn có sẵn.

## Chuẩn hóa Gói học Kaiwa/JLPT — 2026-11-17

- Đã thống nhất Kaiwa `Gói học` và JLPT `Gói SP` qua `Enrollment.package_id -> Package`; JLPT `Mã khóa học` lưu riêng tại `Enrollment.course_code`.
- Đã cập nhật API tạo/sửa, import/backup workbook và cột Gói học chung ở cả Hồ sơ Học viên lẫn Báo cáo Học tập & Chăm sóc.
- Migration dữ liệu đã được áp dụng ngày 2026-11-20 sau snapshot/preflight để xử lý lỗi tải dữ liệu. Đã đối chiếu đầy đủ field gốc/mã khóa học và package mapping; không reset DB, xem mục khôi phục ở đầu tài liệu.
- Prisma schema format/validate đạt; bước generate từng bị chặn do DLL Prisma đang được process khác sử dụng. Backend/frontend/tests đang được xác minh lại sau chỉnh sửa.

## Trung tâm Lịch sử hoạt động — 2026-11-13

- Đã tái thiết kế `/activity-logs` thành trung tâm bốn view: thao tác Web, đồng bộ, sao lưu và đăng nhập; desktop dùng bảng, mobile dùng card, modal chi tiết responsive.
- Filter, tab, trang, page size và từ khóa được lưu trong URL; từ khóa debounce 400ms; mặc định 7 ngày; preset Hôm nay/7/30 ngày/tùy chỉnh; page size 25/50/100.
- Backend áp dụng data scope ADMIN/MANAGE/CS, chặn TEACHER; login chỉ ADMIN/MANAGE; rollback sync chỉ ADMIN/MANAGE và kiểm tra scope.
- CSV xuất toàn bộ dữ liệu đã lọc của view hiện tại từ server, không chỉ trang đang xem; thời gian ghi rõ UTC+7.
- Retention vật lý 30 ngày chạy 02:30 theo `Asia/Ho_Chi_Minh` cho audit/login/sync; không xóa file sao lưu vật lý; ghi một audit tổng hợp.
- Đã thêm index Prisma và migration nhưng chưa chạy migration trên database.
- Xác minh: backend typecheck pass; 14/14 activity backend tests pass; frontend production build pass; 14/14 frontend feature regression tests pass; `git diff --check` pass.
- Browser QA pass ở desktop 1440×900, tablet khoảng 768px và mobile khoảng 390px cho bốn view, modal, refresh/export và responsive. Lint frontend chưa chạy được vì repository chưa có ESLint config.

## Cập nhật nhãn sao lưu — 2026-11-10

- Đã đổi nhãn hiển thị Backup → Sao lưu trong các trang Sheet/Excel liên quan; không đổi URL/API/logic/quyền hoặc dữ liệu.
- Đã triển khai UI theo Q-014 được duyệt: sidebar/submenu là điều hướng chính, bảng phẳng theo cột, menu thao tác phụ, bộ lọc thu gọn, form và lịch sử đồng nhất.
- Thiết kế hiện tại dùng header xanh nhạt, 4 KPI pastel và badge nhận diện luồng; không còn viền dọc màu hoặc dòng chi tiết xổ xuống. Thông tin kết nối/nơi lưu và phạm vi được đưa thành cột; cột Tự động chỉ còn công tắc.
- Frontend typecheck + production build pass; có cảnh báo bundle lớn. Lint chưa chạy được vì repository chưa có cấu hình ESLint.
- 9 kiểm thử render/static regression đạt; không thay thế kiểm thử E2E. Browser CDP timeout nên responsive/tương tác thực tế chưa xác minh. Không chạy đồng bộ/sao lưu thật.
- Đây là tác vụ UI riêng, không chuyển trạng thái hoặc bắt đầu phase Zalo.

## Cập nhật đối soát điểm danh — 2026-10-11

- Hàng chờ đối soát giờ được xác định đồng thời từ `reconciliation_state` và trạng thái thực tế hai phía, tránh hiển thị nhầm bản ghi cả GV lẫn CSKH chưa nhập trong Chờ CSKH.
- API pending trả danh sách giáo viên active được phân công theo lớp; giao diện thêm cột Giáo viên và tách cột/thao tác theo Chờ CSKH, Chờ GV và Tất cả.
- Backend typecheck và frontend production build pass. Integration suite reconciliation: 11/12 flow pass, gồm flow mới; Flow 4 Excel fixture và teardown FK vẫn fail do dữ liệu/test cleanup có sẵn.

## Kiểm tra merge — 2026-10-06

- Auto-attendance: đã thay user ID cố định bằng actor hệ thống riêng, inactive và không có role (user phê duyệt).
- Backend typecheck pass; 21/21 integration tests phân quyền giáo viên và auto-attendance pass trên database test riêng, Redis tắt.
- 46 regression tests chọn lọc đã pass trước đó.
- Chưa sẵn sàng deploy: migration replay lỗi tại `20260924043000_add_friend_zalo_uid` (AFTER avatar_url chưa tồn tại); database hiện tại lệch schema và chưa có lịch sử migration.
- Redis local chưa kết nối được; không tự bật worker gửi tin. Chính sách retry execution FAILED chưa thay đổi.
- Không reset/migrate database hiện tại; chưa commit/push/merge.


- Current phase: Phase 7 — Zalo technical spike
- Status: READY
- Last updated: 2026-09-22
- Next phase: Phase 7 — Zalo technical spike

## Blockers hiện tại

Không có blocker kỹ thuật cho Phase 7.

## Program-scoped care groups — 2026-11-20

- Sau khi ghép commit remote `f1c410b`: giữ thay đổi cột học viên/CVHT và căn chỉnh bảng. Đã backup 2.374 students, 2.390 enrollments, 1.363 class_schedules trước migration remote `20261120032000_align_excel_web_columns` (thêm birth_year; bỏ các trường ngoài contract theo remote). Snapshot `scratch/db-recovery-2026-11-20/before-remote-column-migration.json` được giữ local; DB có 26 migrations.

- Đã tách liên kết nhóm Zalo/LINE theo `student + account + program_type`: Kaiwa và JLPT không ghi đè nhau. Liên kết `ALL` chỉ dùng cho USER cá nhân dùng chung; GROUP legacy được đánh dấu cần xác định chương trình.
- Matcher đọc mẫu tên từ AppSetting: Kaiwa mặc định `{csNumber} - {studentId} {studentName}`, JLPT thêm hậu tố tự do ở cuối. `VIPN4N5`, `N54Video` và nội dung tương tự đều hợp lệ; hậu tố không so với `Enrollment.level` hay trường học viên nào. Match dùng lõi CSKH + mã + tên học viên đã biết để xác định ranh giới hậu tố. Nhiều nhóm cùng khóa chuyển sang chọn thủ công.
- Admin/Manage có hộp thoại cấu hình, xem trước và optimistic version; lưu có audit, không tự đổi tên nhóm, gửi tin hoặc chạy đồng bộ. Bảng Liên kết học viên và Danh bạ nhóm có lọc Kaiwa/JLPT, dòng theo chương trình, cảnh báo legacy/trùng và căn chỉnh cố định responsive.
- Automation trigger/worker/broadcast chỉ dùng liên kết đúng chương trình hoặc USER dùng chung; queued group target được kiểm tra lại trước gửi. Manual selection được bảo vệ trong transaction và không ghi đè bởi matcher.
- Migration `20261120080000_program_scoped_care_groups` đã backup và áp dụng; giữ nguyên ID/dữ liệu quan hệ cũ. Prisma format/validate/migrate status, backend typecheck/build, frontend build, 105 backend tests, 28 frontend tests và browser QA 1440/768/390 pass. Không bật worker, không gửi tin thật; đã khôi phục phiên local Zalo 5/LINE 13.

## Phase summary

| Phase | Tên | Status |
| --- | --- | --- |
| 0 | Foundation & project bootstrap | DONE |
| 1 | Database schema & core persistence | DONE |
| 2 | Auth/RBAC + Admin User Management | DONE |
| 3 | Student/Enrollment/Class/Teacher core | COMPLETED |
| 4 | ClassSession + Attendance | COMPLETED |
| 5 | Excel import/export Sheet 1 + Sheet 3 | COMPLETED |
| 6 | CareLog/CareTask + Dashboard | COMPLETED |
| 7 | Zalo technical spike | NOT_STARTED |
| 8 | Zalo automation production | NOT_STARTED |
| 9 | Hardening + production | NOT_STARTED |

## Cập nhật Giao diện & Dữ liệu Nghiệp vụ Thực tế (2026-09-21)

- **Đồng nhất vai trò Sale & CSKH**: Sale và nhân viên chăm sóc khách hàng là 1 (vai trò hệ thống `CS`). Cột `Sale` trong Sheet 1 ánh xạ vào tài khoản đăng nhập của nhân viên.
- **Ma trận Điểm danh theo Lịch Ngày (`/enrollments`)**: Hiển thị trực tiếp Thứ & Ngày theo tháng/tuần/năm (bỏ số thứ tự buổi), 11 cột cố định bên trái, bỏ cột chỉ số chuyên cần ĐH/BT, lọc học viên theo Sale phụ trách.
- **Danh sách Học viên Chuẩn Sheet 1 (`/students`)**: Cấu trúc bảng đầy đủ 28 trường dữ liệu của Sheet `1.Chăm sóc`, highlight badge đỏ cảnh báo nợ buổi âm (`-1`, `-2`...), modal xem chi tiết toàn diện.
- **Chuẩn hóa 5 tài khoản test**: Tạo lại cơ sở dữ liệu với 5 tài khoản test (`admin@gmail.com`, `cskh1@gmail.com`, `cskh2@gmail.com`, `cskh3@gmail.com`, `teacher@gmail.com`) có mật khẩu chung `123456`, gắn 13 học viên thực tế phân bổ cho 3 Sale.
- **Xác thực toàn diện**: 50/50 tests backend passed, frontend & backend build 0 lỗi, kiểm thử browser subagent thành công.

## Documentation readiness

- API contract documentation: READY (`docs/api/openapi.yaml`, `docs/api/care.md`, `docs/api/dashboard.md`, `docs/api/imports.md`).
- Sẵn sàng chuyển tiếp sang Phase 7 (Zalo technical spike).

## 2026-11-25 — Dropdown nhập điểm danh đồng nhất

- Theo học viên và Theo lớp dùng chung dropdown sáu trạng thái + `-`; không icon, màu theo trạng thái, trigger gọn theo nội dung.
- Ô chưa chấm là `+`; bấm chỉ mở menu. Chọn trạng thái mới tạo/tái sử dụng ca và ghi điểm danh. Chọn `-` gỡ ca của học viên/phía hiện tại, giữ dữ liệu phía khác và học viên khác.
- Typecheck pass; 38/38 frontend regression tests pass, gồm 5 test dropdown mới; git diff --check pass.
- Lint bị chặn vì repository chưa có ESLint config. Browser desktop/tablet/mobile chưa nghiệm thu do navigation/CDP timeout. Không thay API/schema, không chạy migration hoặc thao tác dữ liệu thật.

- Bổ sung kết quả: frontend production build PASS (cảnh báo bundle >500kB hiện hữu).

### Chốt hiển thị mặc định — 2026-11-25

Theo yêu cầu mới nhất, ô chưa điểm danh mặc định hiển thị `-` thay cho `+`. Bấm `-` mở dropdown; chọn trạng thái để lưu, chọn `-` để gỡ ca của học viên/phía hiện tại. Quy tắc này thay thế mô tả dấu + ở cập nhật trước, không đổi logic tạo/xóa hoặc phạm vi dữ liệu.

### Cập nhật hiển thị trạng thái — 2026-11-25

- Khi chưa điểm danh: chỉ hiển thị `-`.
- Khi đã chọn trạng thái: hiển thị trạng thái đã chọn và thêm một `+` ngay bên cạnh để mở dropdown thêm ca tiếp theo.
