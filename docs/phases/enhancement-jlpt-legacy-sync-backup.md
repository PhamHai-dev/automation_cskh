# JLPT legacy sync và Backup — 2026-11-30

## Chạy theo lịch cho mọi nguồn — 2026-12-15

- Nguồn Google Sheets hoặc Excel đã kết nối có thể bật lịch theo chu kỳ. Lịch lưu tài khoản thực hiện và kiểm tra quyền khi chạy.
- NKHT theo lịch đọc cùng tab và quy tắc Chờ duyệt như xác nhận thủ công. Chăm sóc JLPT xem trước dữ liệu của phiên hiện tại và kiểm tra lại trước khi ghi.

## Nguồn điểm danh theo giáo viên — 2026-12-13

- Tự tạo nguồn theo chương trình của giáo viên có hồ sơ hoạt động. Dùng lại nguồn đã khớp mã giáo viên và chương trình. Tên và mã giáo viên của nguồn tự tạo cập nhật cùng hồ sơ.
- Nguồn Kaiwa kiểm tra phân công lớp ở ngày điểm danh khi xem trước và xác nhận. Nguồn JLPT lọc theo mã giáo viên của workbook NKHT.

## Xem trước báo cáo học tập Kaiwa — 2026-12-13

- So sánh nội dung báo cáo đã lưu với báo cáo nguồn theo giá trị từng trường và tính báo cáo giống nhau vào số mục không đổi.

## Đồng bộ Kaiwa theo CVHT — 2026-12-12

- Mỗi CVHT01–03 có nguồn thủ công Nội dung chăm sóc từ `1.Chăm sóc` và Điểm danh CVHT từ `3.Chấm buổi`. Mã ghi danh và CVHT được đối chiếu trên Web trước khi ghi.
- Cặp nguồn CVHT1 dùng lại mã `KAIWA_CARE` và `KAIWA_CSKH_ATTENDANCE`. Các nguồn CVHT2–3 chờ kết nối riêng. File tải lên của từng nguồn được lưu riêng để phân biệt các file trùng tên.

## Trạng thái và năm bắt đầu học — 2026-12-12

- Nguồn đã lưu giữ chương trình đã chọn lúc tạo. Phạm vi nguồn học viên lọc cột `Tổng!V` hoặc `Data JLPT_Inhouse!O`. Năm bắt đầu học lấy từ `Tổng!U` hoặc `Data JLPT_Inhouse!R`.
- Bản xem trước và các lượt chạy áp dụng cùng phạm vi, tính cả hai đầu của khoảng năm. Bỏ trống một đầu để lọc theo đầu còn lại.

## Tập trung cấu hình kết nối — 2026-12-12

- Bỏ màn hình kết nối riêng trong Đồng bộ và Sao lưu. Liên kết cũ về danh sách nguồn tương ứng.
- Card Google Service Account thay card Cấu hình sao lưu dữ liệu. ADMIN mở trang riêng để xem trạng thái, sao chép email và thêm, thay hoặc xóa khóa JSON.

## Bố cục nguồn tổng JLPT có Mã GV — 2026-12-07

- Nhận dạng mẫu mới qua tiêu đề Mã GV tại W hoặc cặp Mã lớp và Tên lớp tại X–Y. Hồ sơ đọc A–Y và chăm sóc đọc Z–BE, trong đó AM–AW chứa kiểm tra lần 1–11.
- Mẫu cũ tiếp tục đọc hồ sơ A–X và chăm sóc Y–AZ. Sao lưu chọn ánh xạ theo tiêu đề tab hồ sơ trong file Excel sao lưu. Quy tắc khóa ghi danh đã đồng bộ vẫn áp dụng.
- Đọc thử file nguồn mới được 1.340 dòng và 433 dòng có Mã GV. Kiểm thử đồng bộ trên MySQL tạm, ánh xạ hai mẫu và giao diện ở 390, 768, 1440 px đều đạt.

## Danh sách nguồn Đồng bộ và Sao lưu — 2026-12-07

- Bỏ bốn thẻ thống kê trên Danh sách nguồn của hai trang.
- Bỏ thẻ Ánh xạ cột ở Cấu hình và kết nối của Sao lưu. Giữ phần kết nối Google Service Account và mục ánh xạ riêng ở Cấu hình hệ thống.

## Quy đổi chuyên cần file giáo viên — 2026-12-04

- `0.5X` và `X` kèm nội dung ở ô ghi chú tạo mục chờ duyệt khi xác nhận. `X` với ghi chú trống ghi C. Ghi chú có dấu `[STATUS:…]` trong file giáo viên cũng yêu cầu duyệt.
- Upload bản sao lưu chỉ sử dụng dấu kỹ thuật sau khi hệ thống xác minh checksum và cấu hình lưu. Mục chờ duyệt có giá trị Chuyên cần và ghi chú gốc để kiểm tra khi phân loại.
- Đọc file giáo viên mẫu nhận 20 ô `X` cần duyệt, gồm 13 ô ở NKHT N3 và 7 ô ở NKHT N4. Kiểm thử xác nhận `0.5X` được đưa vào hàng chờ và quyết định A/C mới ghi trạng thái. Build, 123 kiểm thử backend, 88 kiểm thử frontend và đọc OpenAPI đạt. Trình duyệt với API giả lập kiểm tra bước duyệt ở 390, 768 và 1440 px. Lint dừng vì backend thiếu ESLint và frontend thiếu cấu hình ESLint.

## Xem trước đồng bộ Sheet và Web — 2026-12-04

- Bảng xem trước hiển thị mỗi trường trên một dòng với tab/ô nguồn, giá trị Sheet, Web hiện tại, giá trị ghi và trạng thái. Bộ lọc tách Khớp, Chờ duyệt, Xung đột và Lỗi dữ liệu.
- `X` có ghi chú tự do giữ điểm danh Web, tạo mục Chờ duyệt khi xác nhận. Điểm danh giáo viên lệch với CVHT xuất hiện trong Xung đột. File `giao_vien_JLPT.xlsx` trong `docs/data/import_test/test_diem_danh_gv` có 20 ô `X` với dấu `[STATUS:…]`. Thay dấu ở một ô bằng ghi chú tự do trên bản sao trong bộ nhớ nhận đúng một mục cần duyệt ở bước đọc file.
- Build backend/frontend, 47 kiểm thử backend và 87 kiểm thử frontend đạt. Trình duyệt với API giả lập kiểm tra cột dữ liệu, bộ lọc và xác nhận một mục Chờ duyệt ở 390, 768 và 1440 px. OpenAPI đọc được. Backend thiếu ESLint và frontend thiếu cấu hình ESLint.

## Tắt lịch đồng bộ tự động — 2026-12-04

- Cập nhật riêng `enabled=false` được lưu ngay khi nguồn có phiên đang chạy. Bộ lập lịch kiểm tra `enabled=true` khi chuyển nguồn sang trạng thái đang chạy. Phiên đã bắt đầu có thể hoàn tất và người dùng vẫn có thể chạy thủ công.
- Bảng nguồn và hộp cấu hình phản ánh trạng thái đã lưu theo quyền ADMIN/MANAGE. Công tắc trong hộp cấu hình tắt lịch ngay lúc đang đồng bộ.
- Build backend/frontend, 15 kiểm thử tích hợp MySQL cô lập và 86 kiểm thử frontend đạt. Trình duyệt với API giả lập đã kiểm tra công tắc trong bảng và hộp cấu hình ở ba kích thước, gồm quyền chỉ xem của CS. OpenAPI đọc được. Backend thiếu ESLint và frontend thiếu cấu hình ESLint.

## Lịch sử theo nguồn đồng bộ — 2026-12-04

- **Xem lịch sử** trên mỗi nguồn mở danh sách đã lọc theo mã nguồn. Chọn một phiên trong danh sách để xem chi tiết. API trả danh sách trống hoặc lỗi thì giao diện hiện trạng thái tương ứng.
- Build và 85 kiểm thử frontend đạt. Kiểm tra trình duyệt với API giả lập ở 390, 768 và 1440 px bao gồm lọc theo nguồn, mở chi tiết, quay lại, danh sách trống và thử tải lại. Lint dừng vì frontend thiếu cấu hình ESLint.

## Đồng bộ lần đầu từ nguồn Học viên tổng — 2026-12-03

- Dùng dấu vết từ ghi danh đã đồng bộ để giữ các trường nguồn tổng của hồ sơ và ghi danh Kaiwa/JLPT. Mỗi lần ghi hồ sơ, ghi danh và trạng thái dòng nằm trong cùng transaction. Bản xem trước và bước ghi cùng khớp theo mã học viên, chương trình, gói và ngày đóng phí.
- Lớp mới dùng chương trình của nguồn tổng. Dòng có mã lớp tìm theo mã. Khi thiếu mã, nguồn mới dùng tên để tìm. Dòng khớp lớp khác chương trình hoặc khớp nhiều lớp hiện lỗi ở bản xem trước và được kiểm tra lại khi ghi.
- Tên và mã giáo viên lấy từ hồ sơ Web khớp với mã nguồn hoặc tên duy nhất. Dòng không khớp để trống kết quả giáo viên và giữ các phân công hiện có.
- Hoàn tác nguồn tổng ghi nhận tài nguyên do phiên tạo, xóa ghi danh mới, khôi phục các trường đã ghi đè và dọn tài nguyên đã tạo khi không còn sử dụng. Chi tiết lịch sử hiển thị “Đã hoàn tác” hoặc “Hoàn tác một phần”.
- Dropdown cấu hình dùng cùng phân loại với danh sách nguồn và chọn luồng theo chương trình, gồm **Nội dung chăm sóc** cho Kaiwa/JLPT và **Điểm danh GV** cho file giáo viên JLPT.
- 13 kiểm thử tích hợp với MySQL cô lập và 84 kiểm thử frontend đạt. Kiểm tra dropdown và thao tác lưu nguồn chăm sóc Kaiwa với API giả lập ở 390, 768 và 1440 px đạt. OpenAPI đọc được. Lint dừng vì backend thiếu ESLint và frontend thiếu cấu hình ESLint.

## Đồng bộ file giáo viên JLPT — 2026-12-03

- Gộp cấu hình và phân loại hiển thị vào **Điểm danh GV**. Nguồn GV JLPT đã lưu được chuyển sang bộ đọc NKHT khi nạp cấu hình, giữ file, mã nguồn, năm và phạm vi. Điểm danh GV Kaiwa dùng parser lịch dạy hiện tại.
- ADMIN xem trước và xác nhận điểm danh, ghi chú và bốn tiêu chí học tập trong một phiên đồng bộ. Các quy tắc ghép ca, ghi lịch sử và duyệt trường hợp vắng còn áp dụng.
- 74 kiểm thử backend, 83 kiểm thử frontend và parse OpenAPI đạt. Trình duyệt giả lập xác nhận nguồn, form và quyền tại 390, 768 và 1440 px. Đọc file mẫu nhận 11 khối học viên và cảnh báo riêng cho `NKHT N3&N4 NC`. Lint backend thiếu ESLint, lint frontend thiếu cấu hình.

## Phân loại nguồn đồng bộ — 2026-12-03

- Danh sách dùng cùng phân loại cho tab, số lượng và cột Phân loại. Hai nguồn chăm sóc của Kaiwa và JLPT thuộc **Nội dung chăm sóc**. Bộ lọc Chương trình tiếp tục chọn Tất cả, Kaiwa hoặc JLPT.
- Ẩn phân loại có 0 nguồn theo chương trình. Nếu tab đang chọn bị ẩn, danh sách chuyển về **Tất cả nguồn**.
- Build và 82 kiểm thử frontend đạt. Trình duyệt với dữ liệu giả lập xác nhận tên tab, số lượng, bộ lọc chương trình và bố cục ở 390, 768 và 1440 px. Lint dừng vì thiếu cấu hình ESLint.

## Tách đồng bộ hồ sơ và chăm sóc JLPT — 2026-12-01

- `STUDENT_MASTER` JLPT lấy `Data JLPT_Inhouse!A:X` và dùng `Setting` để tra tổng số buổi. Luồng này giữ các trường chăm sóc trên Web.
- Nguồn riêng `JLPT_CARE` lấy `Data JLPT_Inhouse!Y:AZ`, dùng cột định danh trong `A:X` để khớp một ghi danh JLPT trong phạm vi của người thực hiện. Luồng cập nhật các giá trị đã chọn sau preview, bỏ dòng không khớp hoặc trùng và ghi lịch sử. Hoàn tác phục hồi các trường và mốc chăm sóc được ghi trong phiên.
- Danh sách cấu hình và lịch sử của Đồng bộ và Backup cho phép chọn Tất cả, Kaiwa hoặc JLPT. Tất cả là mặc định.
- Nguồn **Nội dung chăm sóc Kaiwa** đọc tab `1.Chăm sóc`. Tên mặc định cũ được cập nhật khi nạp cấu hình. Chỉ nguồn tổng học viên JLPT/Kaiwa có Google Sheets được bật tự động. Scheduler loại nguồn cũ còn bật cờ. NKHT chạy thủ công qua xem trước và xác nhận.
- Build backend/frontend, OpenAPI và `git diff --check` đạt. Backend 37 kiểm thử ở 4 suite, gồm API với MySQL cô lập. Frontend 80 kiểm thử và kiểm tra bảng/hộp cấu hình bằng dữ liệu giả lập ở 390, 768 và 1440 px. Ca API chạy hàng loạt dùng file nhỏ để kiểm tra điều phối. Các bài đọc file mẫu thật vẫn chạy riêng trong suite. Chưa xác minh Google Sheets thật. Lint thiếu ESLint ở backend và thiếu cấu hình ESLint ở frontend. Jest còn cảnh báo tác vụ chưa đóng.

## Hiển thị nguồn đồng bộ — 2026-12-01

- Hộp thoại cấu hình và cột Kết nối cho biết file Excel hoặc link Google Sheets và tab đọc theo luồng. Tên tab đã cấu hình được ưu tiên trong phần hiển thị và có thể dùng để tìm nguồn.
- Hồ sơ học viên JLPT hiển thị hai tab `Data JLPT_Inhouse` và `Setting` theo mặc định. Điểm danh GV Kaiwa hiển thị tab lịch dạy và `Info` hoặc `Infoー情報` nếu có. Nhật ký học tập JLPT hiển thị `NKHT N2`, `NKHT N3`, `NKHT N4`, `NKHT N5`, `Info` và tab `<năm> スケジュール`.
- TypeScript, build frontend và 77 kiểm thử đạt. Trình duyệt với API giả lập xác nhận bảng và hộp thoại ở 390, 768 và 1440 px, giá trị tab Setting tùy chỉnh trong yêu cầu lưu và khóa công tắc NKHT cho MANAGE. Bước đối chiếu thông báo lỗi tải của kịch bản trình duyệt dùng sai chuỗi. Lint dừng vì frontend thiếu cấu hình ESLint.

## Quyết định đã duyệt

- Chỉ đồng bộ dữ liệu cũ, không sửa nghiệp vụ nghỉ/học bù hoặc lịch Web.
- Ghép mã lớp + số sau L trong lịch năm với vị trí cột NKHT (KT cũng chiếm một vị trí); lấy ngày/giờ từ lịch nguồn và kiểm tra ca đã có.
- Không ghép chỉ bằng ordinal Web, không tự đổi năm, tạo ca hoặc đánh lại số buổi.
- Thủ công có preview/duyệt. Tự động ưu tiên Sheet. Ô trống xóa trường tương ứng chỉ khi nguồn/học viên/ca đã xác định hợp lệ; thiếu sheet/block không phải lệnh xóa.
- `O` → `1`, `X` trống ghi chú → C. Quy đổi cập nhật ngày 2026-12-04 đưa `X` có ghi chú và `0.5X` vào Chờ duyệt. Người duyệt chọn A/C. Bản sao lưu đã xác minh dùng dấu kỹ thuật để khôi phục trạng thái.
- Backup vào file đích mới cùng mẫu GV, ban đầu chưa có dữ liệu. Không ghi ngược file nguồn cũ. Các lần sau cập nhật file đích đã cấu hình.

## Phase 1 — parser/resolver thuần đọc

- Sửa Info alias Họ tên học viên, hỗ trợ rich-text/cached formula; từ chối tên+lớp có nhiều mã HV thay vì lấy mã cuối.
- Nhận diện NKHT N2–N5 chính xác. Sheet kết hợp N3&N4 NC có dữ liệu được báo chưa hỗ trợ, không tự coi là N3.
- Chặn lỗi Excel/công thức thiếu cache để không xóa trắng nhầm khi sync tuyệt đối.
- Thêm parser lịch năm và resolver riêng, nhận danh sách ca đã lọc scope từ caller; không truy vấn/ghi DB.
- Trả provenance NKHT/lịch, MATCHED/ERROR/SKIP_EMPTY_UNSCHEDULED; không suy ra có mặt cho học viên từ lịch lớp.
- Phân biệt hai ca cùng ngày theo giờ; duplicate/mismatch báo lỗi. A/C/D/E cấp lớp được giữ riêng, không tăng số thứ tự NKHT.
- Workbook tham chiếu được đọc trực tiếp trong test; không ghi file. Ca Web trong test là dữ liệu giả lập, không phải audit DB thật.

### Checkpoint Phase 1 (lịch sử)

- Parser/resolver chỉ đọc đã hoàn tất ở checkpoint trước, 41/41 tests trong 4 suite đạt.
- Tại checkpoint đó chưa nối resolver vào dispatcher. Phase 2 bên dưới đã thay đổi trạng thái này.

## Phase 2 — Đồng bộ và hàng chờ (checkpoint code, chưa nghiệm thu dữ liệu thật)

### Đã triển khai

- Dispatcher `JLPT_LEARNING_LOG` dùng resolver lịch năm: đúng lớp, học viên, ordinal, ngày và giờ ca đã có; không tạo ca hay sửa template GLOBAL.
- Preview per-field có trước/sau, xóa trắng, không đổi, lỗi và provenance. Commit chỉ dùng key đã chọn; rỗng/key lạ bị từ chối.
- Token preview gắn actor, TTL, config, hash nguồn và snapshot Web; target được kiểm tra lại trong transaction Serializable.
- AUTO dùng cùng engine, chỉ ADMIN hợp lệ; khóa cấu hình chống hai phiên sync cùng lúc.
- `X` có note giữ teacher_status, tạo/reuse task chuẩn hóa. ADMIN/MANAGE duyệt A/C hoặc từ chối có lý do trong tab Chờ duyệt của chi tiết Lịch sử, theo scope hiện có.
- Review token chống quyết định trên task đã đổi. Task mới lưu snapshot cấu hình; duyệt A/C đọc lại nguồn để chặn đổi ô/lịch hoặc thiếu block. Kiểm tra lại học viên/ca/status/note trong transaction.
- Lịch sử per-field có audit, conversion, tọa độ nguồn và quyết định thực. SKIPPED không còn hiển thị Đã áp dụng. Task giống nguồn đã duyệt không tự mở lại nếu kết quả còn khớp.
- Chặn cấu hình `TEACHER_ATTENDANCE + JLPT` suy ra chuyên cần cá nhân từ lịch lớp. ADMIN phải chọn chuyển sang NKHT rõ ràng trong cấu hình; không tự sửa DB.
- Bỏ preview/run ID/thành công giả và local rollback giả khi API lỗi. NKHT rollback bị khóa ở UI và API; actor/scope được kiểm tra trước khi trả hạn chế.
- Google Sheets API dự phòng đọc toàn bộ tab khi không có danh sách ưu tiên; lỗi mạng nguồn NKHT không fallback sang file local cũ.
- Upload/import NKHT độc lập vẫn blank-as-keep; Kaiwa/CS không đổi nghiệp vụ.

### Giới hạn và sai lệch cần review

- User đã xác nhận giữ đúng plan đồng bộ phần hợp lệ: lỗi lớp/học viên/buổi/giá trị cell loại mục liên quan; đích trùng loại tất cả bản trùng, không last-wins. Lỗi parser cấu trúc/định danh chưa định vị an toàn vẫn chặn toàn nguồn. Lỗi cell không trở thành null write. Lịch sử ghi INVALID/FAILED, run PARTIAL_FAILED và failedCount.
- Task pending reuse hiện gắn sang run item mới nhất. Lịch sử trước vẫn còn snapshot/audit nhưng tab Chờ duyệt của lần cũ có thể không còn liên kết task; cần test/cải thiện trước nghiệm thu audit đầy đủ.
- I/O nguồn được kiểm tra trước transaction, không thể khóa Google Sheet chống người khác sửa ngay sau đó. Snapshot Web/task được kiểm tra trong transaction. Task cũ thiếu snapshot nguồn không được bảo đảm remote freshness như task mới.
- Lỗi post-commit/lỗi cập nhật summary có thể dẫn đến run FAILED dù transaction dữ liệu đã commit. Cần test failure injection và cơ chế báo partial outcome trước production.
- Lỗi tải/parse nguồn AUTO xảy ra trước tạo run chưa bảo đảm có run history. Config edit/sync race ngoài kiểm tra trạng thái hiện tại còn cần integration test.
- Tổng dòng/bộ đếm hiện có pha trộn số ca và số trường; conflict_count là số pending tại thời điểm chạy, không phải số pending hiện thời sau duyệt.
- Chưa có test HTTP + DB thật cho preview→commit→review; test mới là service/dispatcher với Prisma/nguồn giả lập. Chưa thử roundtrip Backup.

### Validation

- Backend: build đạt; 69/69 tests trong 6 suites đạt sau partial-sync, gồm real parser → service với DB giả lập. Đây không phải HTTP/DB integration thật.
- Lượt backend cuối sau bổ sung lịch sử AUTO: build và 12/12 dispatcher tests đạt, exit 0. Jest cảnh báo async operation chưa đóng ngay sau test; chưa chạy detectOpenHandles để xác định nguyên nhân, cần xử lý trong bước hardening.
- Frontend: build/TypeScript đạt và 67/67 regression tests đạt khi chạy lại tuần tự. Lượt song song trước đó gặp process out-of-memory; không đổi dependency/config để che lỗi. Cảnh báo bundle >500 kB vẫn còn.
- Lint bị chặn bởi môi trường có sẵn: backend thiếu executable eslint; frontend thiếu ESLint config. Không cài thêm dependency.
- OpenAPI YAML parse/local-ref được đối chiếu baseline; có 5 unresolved refs tồn tại từ trước, không tuyên bố full OpenAPI validation PASS.
- Browser mở được dev server nhưng dừng ở đăng nhập; công cụ không mock auth/API được. Chưa kiểm tra màn NKHT hay nghiệm thu desktop/tablet/mobile/loading/empty/error. Không dùng tài khoản thật và không thao tác ghi.
- Không migration, không ghi DB/Google Sheet thật, không gửi tin nhắn hoặc chạy sync thật; không sửa schema.

## Các phase còn lại

3. Backup adapter đúng mẫu GV vào file đích mới; mapping/marker và nhiều ca/ngày không mất dữ liệu; không ghi ngoài vùng cấu hình.
4. HTTP/DB integration, failure injection, roundtrip và UI QA trên dữ liệu thử/bản sao trước khi duyệt chạy dữ liệu thật.

Mốc Phase 2 đã dừng review ở thời điểm ghi nhận; phần tiếp dưới đây cập nhật triển khai Phase 3 theo yêu cầu mới.

## Phase 3 — Backup NKHT teacher-template (implementation checkpoint)

### Đã triển khai

- Mode riêng `TEACHER_JLPT`: link workbook đích mới, năm cụ thể, class_ids và vùng A1 có giới hạn. Không tự tạo/copy file Drive, thêm tab/metadata, mở rộng grid hoặc thay nguồn sync.
- Adapter Info/lịch năm/NKHT đúng layout mẫu GV; giữ formula/merge/Setting và ô ngoài quyền ghi. Nhiều ca/ngày dùng khóa lớp + ngày + giờ, không gom mất buổi. Xuất teacher_status/note và bốn tiêu chí; false/0 khác null; sáu trạng thái giữ qua O/X + marker.
- Preview thực tế before/after + token theo actor, hết hạn 10 phút. Commit đọc lại snapshot Web và toàn bộ ô/formula target; thay đổi thì 409. RAW batch duy nhất, tối đa 10000 ô thay đổi, không diễn giải note thành formula.
- AUTO chỉ sau duyệt vùng, kiểm tra lại người duyệt active/role/scope/config; chỉnh tay vùng đích thì yêu cầu preview lại. Run-all không vượt qua preview thủ công.
- ADMIN/MANAGE/CS theo owner/team và enrollment owned/viewer, không chỉ class scope. TEACHER-only không được preview/run/download NKHT. TRANSFERRED chỉ xuất ca có Attendance chưa xóa.
- Chặn spreadsheet ID trùng mọi nguồn sync, bỏ qua gid, và chặn workbook đang được cấu hình backup khác sử dụng. Advisory lock theo đích + row lock config/layout giữ đến DB commit; snapshot RepeatableRead.
- Lưu mapping theo cấu hình trong hệ thống, không thêm sheet. Audit/history có vùng thực tế, pending_count và warnings. File local cố định sau write Google; download kiểm tra scope/config/membership và checksum đã commit, không auto-run.
- UI chọn mode, khai báo lớp/vùng, preview/duyệt AUTO, lỗi/rỗng; bỏ đường chạy batch bypass. Config TEACHER/GV legacy có JLPT bị chặn với hướng dẫn chuyển rõ ràng, không tự đổi cấu hình.

### Giới hạn nghiệm thu / Phase 4 bắt buộc

- Chưa chạy DB/Google thật, migration, sync thật hoặc nhắn tin. Khóa MySQL và transaction với Google chỉ được test giả lập; cần kiểm thử cạnh tranh/failure injection trên môi trường cô lập.
- Google write, file local và DB không thể distributed-atomic. Sau timeout/lỗi hậu Google cần đối soát read-only/preview mới, không retry mù. Checksum ngăn tải file không khớp DB nhưng không rollback Google.
- Advisory lock chỉ bao writer NKHT. Row lock chặn cùng config/layout đến commit; config khác vừa tạo/chuyển target, nguồn sync vừa đổi và editor bên ngoài vẫn có race. Không tuyên bố chống mọi external edit.
- Workbook phải là mẫu sạch toàn bộ dữ liệu nghiệp vụ, kể cả tab NC/QC/Info ngoài vùng. Guard nhận diện dữ liệu Info/NKHT hỗ trợ không phải chứng minh toàn workbook đã được ẩn danh. Local snapshot giữ các tab/ô ngoài vùng; operator phải chuẩn bị và kiểm tra template sạch trước khi dùng.
- Nếu enrollment membership/scope thay đổi, dùng target sạch mới; không tự chuyển roster. Phân công giáo viên hiển thị từ quan hệ hiện tại, chưa chứng minh phân công lịch sử theo thời điểm.
- Mapping per-class KT/ID đã lưu nhưng luồng reimport chưa dùng mapping để tự khôi phục mọi nhãn riêng. Parser roundtrip đã test trạng thái/note/criteria/date/time trên projection layout thật; **chưa nghiệm thu end-to-end cùng hệ thống hoặc full-workbook preservation**. Không tự áp ID từ file.
- pending_count hiện đếm task PENDING gắn enrollment trong scope; task mismatch header không gắn enrollment không nằm trong số này.
- Preview token process-local: restart cần preview lại; nhiều instance cần sticky routing. Toàn bộ cảnh báo Phase 2 phía trên vẫn còn hiệu lực.
- Browser QA modal thực dùng API giả lập cô lập: preview/pending/commit lỗi/empty/error đã kiểm tra, không phải full panel/auth acceptance. Viewport thực 1283/754/501px; chưa xác minh đúng 390px hay toàn app desktop/tablet/mobile.

Dừng tại checkpoint triển khai Phase 3 để review. Phase 4 là integration DB/Google-copy, race/failure injection, full roundtrip và UI acceptance; chưa được coi production-ready.

### Phase 3 validation evidence — 2026-11-30

- Backend build PASS; 106/106 tests / 11 suites PASS (backup adapter/service/repository/HTTP, schedule/parser/workbook/service, legacy sync/dispatcher, RBAC/entitlement). HTTP test uses real Express routes/controllers/role middleware but mocked authentication/services; no actual MySQL/Google acceptance.
- After local-path symlink safeguard: backend build + 23/23 service/dispatcher tests PASS with --detectOpenHandles. Diagnostic run exited 0 with no listed handle; aggregate run still emitted async-open warning, so its root cause is not claimed fixed.
- Frontend regression: 70/70 PASS; final TypeScript/Vite production build PASS (2715 modules), existing >500kB chunk warning remains. Lint blocked by existing environment: backend executable missing, frontend ESLint configuration missing; no dependency/config silently added.
- OpenAPI YAML parse PASS; unresolved local refs remain the same 5 baseline refs, no new unresolved refs. This is not complete OpenAPI validation.
- git diff --check PASS (CRLF conversion warnings only at checkpoint). No production/live mutation was used for testing.

### Phase 4 implemented scope / policy clarification

- All manual workbook uploads retain blank-as-keep, including recognized local backups. Null remains null on an empty destination; importing a backup does not erase a newer populated Web value using a blank cell. Legacy absolute-sync semantics are unchanged.
- Only the latest committed binary checksum retained by the config selects trusted mapping. A fresh Google export, edited workbook or replaced/older binary is not a trusted restore. No metadata tabs, workbook-provided IDs or filename-based trust are added.
- Ordinary import confirm now includes session date/start/end/type/title in its stale snapshot. Trusted TRANSFERRED rows skip only completely empty sessions without historical attendance; populated ineligible sessions remain blocked.
- Legacy sync tracks successful apply separately from summary/config persistence. Later reporting failures return 502 and best-effort PARTIAL_FAILED with committed counts and a reconcile/new-preview warning; even a second audit/config outage does not mask that warning.
- Backup UI displays canonical backend messages, clears the old preview on commit failure and requires another preview. The isolated browser harness verified the warning text and preview removal; it did not execute real HTTP mutations.

### Phase 4 remaining acceptance gates

- Actual isolated MySQL transaction/advisory-lock races and Google-copy integration still require explicit approval/configuration. Mock concurrency tests are not evidence for real multi-process locking.
- Exact 390px/full authenticated panel acceptance remains open: browser requested 390px but clamped to 501px. Simplified browser DOM/tools did not expose exact overflow/disabled/alert measurements or reliable network listing.
- Full reference-workbook roundtrip preservation, historical teacher reconstruction, pending class-only header-task count and old run-to-pending-task linkage remain unverified/unfixed. Compact real-Excel tests preserve formula/Setting/unowned cells but do not certify all reference-workbook features.
- Google write/local file/DB commit remain non-atomic; an external edit can race the final remote read/write. Tokens remain process-local; no durable multi-instance token store was added.

### Phase 4 final validation evidence — 2026-12-01

- Backend typecheck and TypeScript build PASS. Corrected regression command (backend cwd): `node node_modules/jest/bin/jest.js --runInBand --no-coverage --runTestsByPath <11 jlpt*.test.ts paths> src/modules/imports/__tests__/sheet-backup-entitlement.test.ts` — **147/147 tests, 12/12 suites PASS, exit 0**. The preceding invocation used a nonexistent `workbook-entitlement.test.ts`; it is superseded by this corrected run, not treated as a passing gate.
- Jest still emitted the asynchronous-open warning; no fix is claimed. The two reporting-outage console errors are deliberate failure-injection evidence. ExcelJS/parser/HTTP coverage uses mocked DB/auth/network, not actual MySQL/Google acceptance.
- Frontend Node regressions **71/71 PASS**. Sequential retry of `npm run build` **PASS, exit 0**: TypeScript + Vite 5.4.21, 2715 modules; existing >500 kB chunk warning remains. The earlier interrupted build without diagnostics is superseded by this completed run; its cause is not inferred.
- Lint remains BLOCKED by the existing environment: backend `eslint` executable missing; frontend ESLint 8.57.1 cannot find a configuration file. No dependency/config was added to bypass these blockers.
- OpenAPI YAML parse PASS; local-reference comparison with HEAD shows the same five baseline unresolved schemas (CareGroupLinkRequest, CareGroupReport, CareGroupRules, OmnichannelGroup, OmnichannelGroupAccount), no new unresolved references. This is not comprehensive OpenAPI validation.
- `git diff --check` PASS for the tracked diff (line-ending conversion warnings only); this command does not certify untracked files.
- Code checkpoint ready for review; operational acceptance remains IN_PROGRESS under the gates above. No schema/migration, live DB/Google writes or messages were executed. No new business decision or live-write authorization is implied; stop here for user review.
