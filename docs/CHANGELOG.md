# Project Changelog

## 2026-12-19 — Chỉnh sửa học viên từ bảng

- Form sửa ghi danh chia thành **Học viên**, **Gói học & học phí**, **Lớp & lịch học** và **Chăm sóc**. Trường và nhãn theo cột Kaiwa/JLPT. Chỉ lưu các ô đã thay đổi.

## 2026-12-19 — Cột học viên Kaiwa và JLPT

- Đồng nhất tên cột gói học, giáo viên, ghi chú và chăm sóc giữa bảng Học viên, Báo cáo HV và Xem trước đồng bộ. JLPT tách tình trạng tài khoản O và trạng thái S.
- Đọc và sao lưu hồ sơ JLPT theo mẫu mới đến BF. Kaiwa hiển thị mã lớp theo dòng cuối trong ô tên lớp. Thêm trường văn bản Nguồn học để nhập trực tiếp trên Web.

## 2026-12-18 — Thứ tự tab bàn giao ca

- Với tài khoản CTV, đặt **Bàn giao ca ngày** trước **Nhật ký trực ca tối** và mở tab này mặc định.

## 2026-12-17 — Xóa dòng nhật ký ca tối

- Thêm thao tác **Xóa** cho dòng **Nhật ký ca tối** đã trả về CVHT. Chỉ CVHT phụ trách được xóa, có kiểm tra phiên bản, xác nhận và audit.

## 2026-12-17 — Nhật ký ca tối

- Sắp xếp bảng **Nhật ký ca tối** theo sheet **Nhật ký trực ca tối** trong `data_ctv.xlsx`. Giữ tên **Mã học viên** và đặt **Thao tác** ở cuối. Tình trạng, ghi chú của CTV và thời gian dự kiến xử lý vẫn có trong chi tiết.

## 2026-12-17 — Nhập giờ trực CTV

- Ô giờ bắt đầu và kết thúc ca tối nhận giờ Việt Nam theo định dạng 24 giờ `HH:mm`.

## 2026-12-17 — Nhập bàn giao ca trong bảng

- Dòng mới trong **Ca ngày bàn giao** tự điền ngày và mã CVHT. Điền vấn đề sẽ mở dòng trống kế tiếp ngay. Dòng tự lưu khi rời dòng hoặc nhấn Enter. Bản nháp cá nhân có thao tác **Xóa**.
- Bỏ chương trình khỏi bảng, bộ lọc, nhập việc và nhập Excel của **Bàn giao ca**. Bỏ cột **Chọn** khỏi **Ca ngày bàn giao**. Nút **Gửi CTV** trên bộ lọc gửi các bản nháp của CVHT khớp bộ lọc.
- Đưa ô tìm việc lên đầu bộ lọc **Bàn giao ca**, mở rộng bộ chọn ngày và bỏ ô **Nháp chưa gửi** ở tab ca ngày.
- CTV chọn **Tình trạng** trực tiếp trên dòng việc của ca đang mở. Lựa chọn tự lưu và giữ ghi chú chi tiết.
- **Nhật ký trực ca tối** dùng dòng tự lưu cho việc CTV tự nhập. Việc CVHT gửi chỉ hiện trong **Bàn giao ca ngày**. Thao tác **Chốt ca** trả kết quả về **Nhật ký ca tối** của CVHT.
- Bỏ việc đồng bộ dữ liệu CVHT vào **Nhật ký trực ca tối**. CTV nhập việc riêng và cập nhật Kết quả ngay trên dòng.
- **Nhật ký trực ca tối** hiển thị **Đã tiếp nhận** hoặc **Chưa tiếp nhận** ở cột **Xử lí** theo cập nhật của CVHT trong **Nhật ký ca tối**.
- Tài khoản CTV được tra cứu toàn bộ **Học viên**, **Báo cáo HV** và các báo cáo học tập chi tiết ở chế độ chỉ xem.
- ADMIN cấu hình tài khoản CTV và giờ trực hằng ngày trong Cấu hình hệ thống. Giờ bắt đầu cũng là giờ tự gửi.

## 2026-12-17 — Vị trí của Bàn giao ca

- Đặt **Bàn giao ca** ngay sau **Báo cáo HV** trong nhóm **Chăm sóc khách hàng**.

## 2026-12-17 — Xem ghi chú trao đổi với học viên

- Giới hạn bản xem trước trong bảng Báo cáo HV và thêm nút mở toàn bộ ghi chú khi nội dung dài.
- Hiển thị tối đa hai dòng trong bảng. Người có quyền sửa có thể lưu ghi chú ngay trong hộp Xem đầy đủ.

## 2026-12-17 — Hiển thị báo cáo học tập Kaiwa

- Cột Báo cáo học tập tìm trong các ghi danh Kaiwa của dòng học viên và mở đúng ghi danh có báo cáo. Báo cáo đồng bộ từ Excel hiển thị kể cả khi thiếu đường dẫn.
- Học viên có ghi danh Kaiwa mở được mẫu báo cáo ngay cả khi chưa đồng bộ.

## 2026-12-15 — Bàn giao ca CVHT và CTV

- Thêm quyền CTV, chuyển việc ca ngày sang ca tối, chốt và trả kết quả cho CVHT.
- Thêm xem trước Excel các việc còn mở cho Kaiwa và JLPT.

## 2026-12-15 — Cột mã giáo viên trong Điểm danh & Lớp học

- Thêm cột **Mã GV** vào bảng lớp và bảng học viên của trang Điểm danh & Lớp học.

## 2026-12-15 — Bố cục bộ lọc điểm danh

- Giữ tìm kiếm, lọc nhanh và bộ lọc nâng cao trên một hàng khi đủ chỗ. Bỏ viết hoa toàn bộ nhãn trường trong hộp sửa lớp.

## 2026-12-15 — Sao chép thông tin học viên

- Bật lại thao tác chọn và sao chép văn bản trong bảng **Học viên của tôi**.

## 2026-12-15 — Gợi ý giáo viên

- Tìm giáo viên theo mã hoặc tên trong hộp sửa lớp. Form học viên dùng chung danh sách gợi ý có cùng chiều rộng với ô nhập.

## 2026-12-15 — Khôi phục lịch đồng bộ cho mọi luồng

- Gỡ giới hạn công tắc theo mã hai nguồn tổng và khôi phục nhánh chạy lịch NKHT từ trước commit `0b493f1`.
- Hỗ trợ nguồn Excel và Google Sheets theo chu kỳ đã cấu hình. Tiếp tục áp dụng phạm vi dữ liệu và tắt lịch độc lập với phiên đang chạy.

## 2026-12-15 — Chỉnh sửa lớp học và tiêu đề bộ lọc

- Mở rộng hộp chỉnh sửa lớp để hiển thị thông tin lớp và giáo viên cùng lúc. Đặt mã lớp bắt buộc trước tên lớp.
- Chuẩn hóa tiêu đề khung tìm kiếm và bộ lọc theo kiểu câu.

## 2026-12-15 — Tiêu đề Dashboard

- Đổi tên trang và menu thành Dashboard, bỏ mô tả dưới tiêu đề trang và dùng khung bộ lọc của Học viên.

## 2026-12-13 — Nguồn điểm danh theo danh mục giáo viên

- Tạo nguồn thủ công khi lưu giáo viên đang hoạt động có chương trình dạy. Danh sách Đồng bộ bổ sung các nguồn còn thiếu cho giáo viên hiện có.
- Dùng lại nguồn theo mã giáo viên và chương trình, giữ kết nối và lịch sử khi đổi mã. Dán link có mã giáo viên cập nhật nguồn tương ứng.

## 2026-12-13 — Báo cáo học tập Kaiwa

- Sửa bản xem trước báo cập nhật khi nội dung báo cáo giống nhau và chỉ khác thứ tự trường JSON.

## 2026-12-12 — Đồng bộ Kaiwa theo CVHT

- Thêm nguồn chăm sóc và điểm danh Kaiwa riêng cho CVHT2 và CVHT3. Hai nguồn Kaiwa đã có chuyển thành nguồn CVHT1 với kết nối và lịch sử đã lưu.
- Xem trước và xác nhận ghi đồng bộ theo CVHT phụ trách ghi danh trên Web. Danh sách và chi tiết lịch sử theo quyền truy cập nguồn.

## 2026-12-12 — Phạm vi nguồn học viên

- Cố định chương trình sau khi tạo nguồn. Kaiwa lọc sáu trạng thái theo cột V. JLPT lọc Active và Deactive theo cột O, nhận cả Deative.
- Thêm lọc khoảng năm bắt đầu học ở cấu hình nguồn và xem trước đồng bộ.

## 2026-12-12 — Đồng nhất tìm kiếm và bộ lọc

- Dùng khung lọc Học viên cho các danh sách nghiệp vụ, quản trị, dữ liệu và lịch sử hoạt động. Đồng bộ và Sao lưu vẫn mặc định lọc tất cả chương trình.
- Đưa bộ lọc ngày xuống hàng riêng trong Đối soát và Việc cần xử lý. Chuyển thao tác mở rộng/thu gọn sang cạnh phải bảng lớp.
- Sửa cụm Ngày học bị tách dòng khi thanh lọc vẫn còn đủ chỗ.
- Gỡ mục Lịch dạy. URL cũ của staff mở Việc cần xử lý. URL cũ của giáo viên mở Lịch sử điểm danh theo tuần.

## 2026-12-12 — Thanh lọc nhiệm vụ chăm sóc

- Đưa số nhiệm vụ và nút Xóa lọc xuống hàng thứ hai, cùng các điều kiện đang áp dụng.

## 2026-12-12 — Bố cục tìm kiếm và bộ lọc

- Tăng chiều rộng ô tìm kiếm và giãn đều các ô lọc trên hàng.

## 2026-12-12 — Bộ lọc trạng thái, ngày và số

- Kaiwa có sáu trạng thái học. JLPT có Active và Deactive, đọc từ ghi danh trước phân trang.
- Mở rộng ô tìm kiếm trên thanh lọc. Bộ lọc giá trị có Bằng hoặc Từ … đến với mũi tên giữa hai ô.

## 2026-12-12 — Google Service Account trong Cấu hình hệ thống

- Thay card Cấu hình sao lưu dữ liệu bằng card Google Service Account dành cho ADMIN.
- Bỏ trang Ánh xạ CVHT và kết nối của Đồng bộ và trang Cấu hình và kết nối của Sao lưu.

## 2026-12-11 — Đối chiếu giáo viên khi đồng bộ học viên

- Nguồn tổng JLPT và Kaiwa điền tên và mã từ hồ sơ giáo viên trên Web. Không tìm được hồ sơ phù hợp thì không thêm phân công.

## 2026-12-11 — Hoàn tác nguồn tổng học viên

- Xóa ghi danh do phiên tạo, khôi phục ghi danh có sẵn và dọn các tài nguyên do phiên tạo khi không còn được sử dụng.

## 2026-12-11 — Mã lớp đồng bộ và chỉnh sửa chương trình lớp

- Nguồn tổng dùng mã lớp khi có mã và tạo lớp đúng chương trình nguồn khi mã chưa tồn tại. Form sửa lớp có trường **Chương trình** và lưu cùng thông tin lớp.

## 2026-12-11 — Lịch sử điểm danh theo tuần cho giáo viên

- Thêm lịch theo ca trong chế độ **Theo tuần**, có trạng thái chấm, chi tiết chỉ đọc và lối mở đúng ca ở **Nhập điểm danh**.

## 2026-12-07 — Xóa hồ sơ giáo viên

- Bỏ cột Loại giáo viên khỏi danh sách. Thêm thao tác xóa dành cho ADMIN có xác nhận và audit.

## 2026-12-07 — Mẫu nguồn tổng JLPT có Mã GV

- Đọc Mã GV ở W, Mã lớp ở X, Tên lớp ở Y và nội dung chăm sóc ở Z–BE. Preview và sao lưu xác định vị trí theo tiêu đề mẫu, hỗ trợ bố cục JLPT cũ.
- Hồ sơ JLPT hiển thị Mã giáo viên. Báo cáo HV JLPT hỗ trợ kiểm tra lần 8–11.

## 2026-12-07 — Cột Học viên và Báo cáo HV

- Dùng bộ cột Kaiwa và JLPT theo nguồn, với nhãn chung **Gói học**, **Trạng thái HV** và **Trạng thái**. Hiển thị riêng các trạng thái ghi danh trong bộ lọc và báo cáo JLPT.
- Mở đúng ghi danh từ danh sách báo cáo. Hiển thị địa chỉ ô, tên cột Sheet và trường Web trong Preview hồ sơ và chăm sóc.
- Đồng nhất ánh xạ AC **Tình trạng thi thật** và AZ **Tình trạng thi** giữa Báo cáo HV JLPT và sao lưu.

## 2026-12-07 — Chương trình và trình độ giảng dạy

- Danh sách, form quản lý và hồ sơ cá nhân hiển thị chương trình và trình độ giảng dạy. Admin/Manage chỉnh sửa qua form hiện có.
- Nhập 112 giáo viên đang dạy vào QA theo mã giáo viên.

## 2026-12-07 — Nút chỉnh sửa và quản lý giáo viên

- Bảng Điểm danh & Lớp học đưa quản lý giáo viên vào tab Giáo viên trong hộp Chỉnh sửa lớp.
- Các nút và menu chỉnh sửa dùng chung biểu tượng Pencil màu xanh.

## 2026-12-07 — Rút gọn danh sách nguồn

- Bỏ bốn thẻ thống kê đầu trang Danh sách nguồn của Đồng bộ và Sao lưu.
- Mục Cấu hình và kết nối của Sao lưu chỉ hiển thị cấu hình Google Service Account. Thẻ Ánh xạ cột nằm trong Cấu hình hệ thống.

## 2026-12-07 — Rút gọn cột điểm danh và giải thích ô nhập JLPT

- Hai cột Điểm danh GV và Điểm danh CSKH đọc trạng thái của từng bên theo ca. Bài học và ghi chú xem trong chi tiết ca.
- Hiển thị ô nhập nhật ký cùng trạng thái tải. Lỗi phân loại lớp có thông báo riêng, lỗi tải còn lại có nút thử lại ở cột Chuẩn bị bài.

## 2026-12-04 — Duyệt chuyên cần JLPT từ file giáo viên

- `X` có ghi chú và mọi `0.5X` hiện ở mục **Chờ duyệt**. `X` trống ghi chú ghi C. Dấu trạng thái kỹ thuật chỉ dùng để khôi phục trạng thái từ bản sao lưu đã xác minh.

## 2026-12-04 — Tạo sẵn nguồn Báo cáo học tập Kaiwa

- Học viên Kaiwa mới từ Web, Excel hoặc nguồn tổng có một nguồn Báo cáo học tập chờ cấu hình. Nguồn được gắn với học viên kể cả khi chưa có mã ngoài và chỉ hiện trong phạm vi được cấp quyền.
- Lần đầu nạp trang Đồng bộ sau cập nhật, hệ thống bổ sung nguồn chờ cấu hình cho học viên Kaiwa hiện có đang thiếu và giữ nguyên các nguồn đã thiết lập.

## 2026-12-04 — Đối chiếu Sheet và Web khi xem trước đồng bộ

- Bảng xem trước có cột tab/ô nguồn, giá trị Sheet, giá trị Web hiện tại và giá trị ghi vào Web. Có bộ lọc Khớp, Chờ duyệt, Xung đột và Lỗi dữ liệu.
- Điểm danh giáo viên JLPT tách `X` có ghi chú tự do vào Chờ duyệt. Giá trị điểm danh dự kiến ghi được so với điểm danh CVHT trên Web để hiển thị Xung đột khi có chênh lệch.

## 2026-12-04 — Hiển thị trạng thái ở Điểm danh Theo học viên

- Bổ sung mã ca trong kết quả điểm danh của API ghi danh để hiển thị lượt chấm CVHT theo học viên.

## 2026-12-04 — Tắt lịch đồng bộ tự động khi đang chạy

- Công tắc nguồn tổng Kaiwa/JLPT tắt được lịch tự động khi có phiên đang đồng bộ. Phiên hiện tại có thể hoàn tất và các phiên sau vẫn có thể chạy thủ công.

## 2026-12-04 — Lịch sử theo nguồn đồng bộ

- Thao tác **Xem lịch sử** mở danh sách phiên theo nguồn đã chọn. Chi tiết mở theo mã phiên trả về từ API. Kết quả trống hiển thị trạng thái chưa có phiên trong bộ lọc.

## 2026-12-04 — Chương trình lớp ở Điểm danh giáo viên

- Sửa dữ liệu lớp trả về cho trang Điểm danh. Đồng bộ nguồn tổng tạo lớp theo chương trình của nguồn và báo lỗi khi ghép với lớp sai chương trình hoặc khớp nhiều lớp.

## 2026-12-03 — Đồng bộ lần đầu từ nguồn Học viên tổng

- Nguồn tổng Kaiwa/JLPT giữ các trường đã đồng bộ trên Web. Ghi danh mới được nhận theo mã học viên, chương trình, gói học và ngày đóng phí.
- Dropdown Loại luồng dữ liệu dùng cùng nhãn với cột Phân loại. Hai chương trình dùng chung lựa chọn **Nội dung chăm sóc**.

## 2026-12-03 — Đồng bộ điểm danh và nhật ký từ file giáo viên JLPT

- Nguồn Điểm danh giáo viên JLPT đã lưu dùng file hiện tại để đọc `Info`, lịch năm và `NKHT N2–N5`. Xem trước và xác nhận điểm danh, ghi chú và tiêu chí học tập trong cùng phiên.

## 2026-12-03 — Phân loại nguồn đồng bộ

- Xếp hai nguồn chăm sóc Kaiwa và JLPT vào **Nội dung chăm sóc**. Các tab dùng cùng tên với cột Phân loại, số lượng theo bộ lọc chương trình.
- Ẩn tab của phân loại có 0 nguồn trong chương trình đang xem.

## 2026-12-01 — Tên nguồn chăm sóc Kaiwa

- Đổi tên nguồn mặc định đọc tab `1.Chăm sóc` thành **Nội dung chăm sóc Kaiwa**.

## 2026-12-01 — Tách hồ sơ và nội dung chăm sóc JLPT

- Hồ sơ JLPT đồng bộ `A:X` và tra số buổi trong `Setting`. Luồng Nội dung chăm sóc JLPT cập nhật `Y:AZ` cho ghi danh JLPT đã khớp qua xem trước và xác nhận. Nguồn chăm sóc Kaiwa tiếp tục dùng `1.Chăm sóc`.
- Chỉ nguồn tổng học viên Kaiwa/JLPT có link Google Sheets hỗ trợ chạy tự động. Bảng và hộp cấu hình hiển thị chế độ thủ công cho các nguồn còn lại.

## 2026-12-01 — Lọc bảng theo một chương trình

- Học viên, Lớp học/Điểm danh, Học viên của tôi, Đối soát điểm danh, Nhiệm vụ chăm sóc và Liên kết học viên chọn Kaiwa hoặc JLPT. Kaiwa là mặc định. Xóa bộ lọc giữ chương trình đang chọn.
- Đồng bộ và Backup dữ liệu mặc định hiển thị Tất cả chương trình trong danh sách cấu hình và lịch sử.
- Danh sách lớp lọc theo chương trình đã gán trên lớp trước phân trang.

## 2026-12-01 — Hiển thị tab trong nguồn đồng bộ

- Cột Kết nối hiển thị file Excel hoặc link Google Sheets kèm các tab theo luồng và hỗ trợ tìm theo tên tab. Hộp thoại cấu hình đưa tab dữ liệu và tab cấu hình khóa học JLPT cạnh trường file nguồn.
- Luồng Nhật ký học tập JLPT hiển thị `NKHT N2` đến `NKHT N5`, `Info` và tab lịch theo năm đồng bộ.

## 2026-12-01 — Thu gọn Lịch sử & Bảng tháng

- Bỏ Nhật ký buổi học và dòng chú giải Mã kết quả. Chuyển Trạng thái ô điểm danh xuống dưới bảng và giữ các mục đối soát.
- Dùng một dấu `–` cho ô chưa có kết quả, giữ mã đã chấm và quyền xem ghi chú.

## 2026-12-01 — JLPT legacy sync/backup, Phase 4 hardening

- Thêm trusted local-artifact reimport bằng checksum, kiểm tra lại config/Info/lịch/ca/KT riêng; không tin ID trong workbook hoặc tên file. Upload giữ blank-as-keep, không destructive null restore.
- Import actor-bound one-use token, Serializable revalidation; phát hiện thay đổi ngày/giờ/type/title ngay cả khi field preview không đổi. Thêm roundtrip thật qua ExcelJS/parser/service và HTTP multipart với DB/auth giả lập.
- Backup audit phân biệt Google UNKNOWN/CONFIRMED và giai đoạn local/DB lỗi; UI không che cảnh báo partial bằng lỗi chung. Sync báo PARTIAL_FAILED và giữ committed counts khi tổng kết/config thất bại.
- Backend typecheck/build PASS; 147/147 tests trong 12 suites PASS (exit 0). Frontend 71/71 tests và build TypeScript/Vite PASS (2715 modules). Còn cảnh báo Jest async-open và Vite chunk >500 kB; lint bị chặn bởi backend thiếu executable/frontend thiếu config, không tự thêm dependency. OpenAPI YAML parse PASS, không thêm unresolved local refs so với HEAD; chi tiết tại phase checkpoint.
- Browser QA chỉ harness cô lập; viewport nhỏ nhất 501px, chưa 390px/full auth acceptance. Không chạy DB/Google thật, migration hoặc nhắn tin; chưa production-ready.

## 2026-11-30 — JLPT legacy sync/backup, Phase 3 implementation checkpoint

- Thêm mode TEACHER_JLPT, adapter Info/lịch năm/NKHT theo mẫu GV; giữ nhiều ca/ngày, teacher side, bốn tiêu chí và sáu trạng thái marker; không sửa nguồn sync/metadata tab/formula.
- API/UI cấu hình class_ids/vùng A1, preview before/after/token, commit RAW, duyệt AUTO; kiểm tra source/target/scope, enrollment membership, destination advisory lock + config/layout row locks và file checksum khi download.
- Backend build + 106/106 tests trong 11 suites đạt; gồm HTTP route/controller với auth/service giả lập, không phải integration DB/Google thật. Jest vẫn cảnh báo async handle ở lượt tổng; diagnostic được ghi tại phase checkpoint.
- Frontend build/TypeScript và 70/70 tests đạt; Vite vẫn cảnh báo chunk >500kB. OpenAPI YAML parse đạt, không phát sinh unresolved refs mới so với 5 refs baseline. Lint vẫn bị chặn: backend thiếu eslint executable; frontend thiếu ESLint config.
- Browser kiểm tra modal với API giả lập cô lập; chưa full panel/auth/390px acceptance. Mapping KT riêng chưa nối full reimport, phân công lịch sử và Google/file/DB partial failure còn là Phase 4 gates; chưa production-ready.
- Không migration/schema/live writes/messages. Chi tiết validation cuối và giới hạn: [phase checkpoint](phases/enhancement-jlpt-legacy-sync-backup.md).

## 2026-11-30 — JLPT legacy sync/backup, Phase 2 checkpoint

- Nối resolver lịch năm vào NKHT preview/commit/AUTO; selected-field, blank-as-clear có mapping hợp lệ, snapshot actor/config/source/target và transaction/audit.
- Hàng Chờ duyệt ADMIN/MANAGE có provenance, review token, quyết định A/C/từ chối thật; task mới đọc lại nguồn trước duyệt. Chặn inference từ lịch GV JLPT cũ và yêu cầu ADMIN chuyển cấu hình rõ ràng.
- Bỏ dữ liệu/thành công giả khi API lỗi; SKIPPED không hiển thị đã áp dụng; rollback NKHT bị chặn cả UI/API. Google Sheets API fallback đọc đủ tab; NKHT không fallback local khi nguồn mạng lỗi.
- Frontend build/TypeScript và 67/67 tests đạt sau retry tuần tự; lượt song song trước gặp thiếu bộ nhớ. Backend build và 69/69 tests trong 6 suites đạt. OpenAPI parse/local-ref không thêm lỗi so với baseline (5 refs có sẵn chưa giải quyết).
- Lint vẫn bị chặn bởi thiếu tool/config hiện hữu. Browser chỉ xác minh login gate, chưa nghiệm thu NKHT/responsive. Không chạy DB/Google Sheet thật, migration hoặc nhắn tin.
- User chốt giữ đúng plan partial-sync: loại mục lỗi cục bộ và mọi đích trùng, ghi INVALID/FAILED/failedCount/PARTIAL_FAILED; mục hợp lệ vẫn commit. Lỗi cấu trúc/định danh chưa định vị an toàn chặn nguồn. Task-run linkage và failure sau commit còn cần harden/test integration trước production. Backup chưa triển khai. Xem [checkpoint](phases/enhancement-jlpt-legacy-sync-backup.md).

## 2026-11-30 — JLPT legacy sync/backup, Phase 1

- Thêm parser lịch năm/resolver chỉ đọc: ghép số L với ordinal NKHT, đối chiếu ca Web theo lớp/ngày/giờ, không tạo ca hoặc suy ra học viên có mặt từ lịch lớp.
- Sửa Info alias thực tế; xử lý rich-text/cached formula; chặn mã học viên mơ hồ, lỗi Excel/cache thiếu và sheet NC bị nhận nhầm N3.
- 41/41 tests trong 4 suite đạt, có workbook tham chiếu đọc thật. Typecheck/build đạt; lint không chạy được vì không tìm thấy executable eslint.
- Chưa nối resolver mới vào sync service/dispatcher, chưa đổi API/schema/UI hoặc chạy dữ liệu thật. Các thay đổi khác sẵn có trong working tree được giữ nguyên.
- Ghi quyết định X có note vào Chờ duyệt và Backup ra file đích mới cùng mẫu; triển khai UI/commit/backup ở các phase tiếp theo.

## 2026-11-30 — Đổi tên cột Điểm kiểm tra

- Đổi `Số câu đúng` thành `Điểm kiểm tra` ở tiêu đề và nhãn trợ năng của các bảng điểm danh inline dùng chung, bao gồm trang giáo viên; giữ nguyên field, cách nhập, autosave và dữ liệu.
- 62/62 frontend regression tests và production build/TypeScript đạt. Lint bị chặn do thiếu ESLint config hiện hữu; build còn cảnh báo bundle >500 kB.
- Không đổi backend/API/schema, không migration. Kiểm tra browser/responsive chưa được nghiệm thu.

## 2026-11-25 — Sửa tương thích frontend sau merge ưu tiên local

- Giữ FilterBar learning/toolbar local, hỗ trợ thêm `embedded` và `showHeader` cho Inbox/chiến dịch; thêm 2 regression tests bảo vệ các tùy chọn này.
- Giữ menu cột absolute local, bỏ state/effect định vị fixed không nối với DOM sau merge.
- Bổ sung align/wrap ở đối soát và metadata/scope cho bảng điểm danh, JLPT, đồng bộ; không đổi handler, dữ liệu, quyền hoặc rule điểm danh.
- Production build/TypeScript và 61/61 frontend regression tests đạt, gồm test layout toàn source trước đó fail. Lint còn bị chặn bởi ESLint config thiếu từ trước; bundle còn cảnh báo kích thước.
- Browser TEACHER read-only: điểm danh tải được, menu cột mở/đóng và console không lỗi. Chưa nghiệm thu đủ viewport 1440/768/390px do resize sai kích thước; Inbox/admin bị giới hạn role. Không migration, không push.

## 2026-11-25 — Tinh chỉnh thứ tự và độ rộng hàng lọc

- Hiển thị + Cột hiển thị đứng đầu hàng 2; ngày/kỳ đứng cuối, căn phải ở Lớp học/Điểm danh và không gian giáo viên.
- Cột hiển thị của Học viên/Học viên của tôi đứng ngay sau count, trước thông báo tải hoặc chú thích.
- Bỏ nút khớp GV khỏi hàng 2 ở Theo học viên/Theo lớp học; giữ bulk match các dòng đã chọn tại bảng, không đổi rule ghi dữ liệu.
- Hàng 1 dùng sizing co giãn và gap 0.75rem; không để ô tìm kiếm bị giới hạn max-width gây khoảng cách rời rạc.
- 42/42 frontend tests và production build (gồm TypeScript) đạt; menu cột đầu hàng giới hạn chiều rộng theo nhóm/viewport. Lint bị chặn vì thiếu ESLint config; browser responsive chưa nghiệm thu trực tiếp.

## 2026-11-25 — Bộ lọc học tập và thanh công cụ bảng

- Áp dụng một khối `Tìm kiếm & Bộ lọc` cho Hồ sơ/Báo cáo học viên, báo cáo JLPT, Học viên của tôi và Lớp học/Điểm danh; không đổi PageHeader.
- Hàng 1 tìm kiếm/điều kiện; hàng 2 chế độ xem, tuần/tháng, bảng tháng/nhật ký, thời gian và toàn bộ công cụ trước hàng tên cột (số lượng, tùy chọn cột, mở/thu gọn, làm mới/khớp GV theo quyền). Không lặp toolbar tại bảng; bulk action khi chọn dòng vẫn giữ nguyên.
- Checkbox `Chỉ có lịch/ca ngày đang chọn` và `Chỉ ngày có buổi học` có nhãn trực tiếp. Hàng 3 luôn hiển thị `Đang áp dụng`; khi trống ghi `Chưa áp dụng bộ lọc`, nút xóa bị vô hiệu hóa. Checkbox/chuyên cần có chip để xóa/reset đúng trạng thái.
- Công cụ ma trận học viên render qua portal vào hàng 2 để giữ nguyên state/handler nghiệp vụ. Các biến thể FilterBar ngoài phạm vi không đổi.
- Ẩn tên/mã GV và làm sạch URL đối với giáo viên thuần; sửa scope lớp đa role theo union hiện hành, chưa nghiệm thu lại backend trong lượt UI bổ sung này.
- 39/39 frontend regression tests, 5/5 backend class-scope unit tests, backend typecheck, frontend production build và `git diff --check` đều đạt. Frontend lint bị chặn vì thiếu ESLint config; backend lint bị chặn vì thiếu executable `eslint`.
- Browser/responsive QA chưa thực hiện được vì mở `http://localhost:5173` bị navigation timeout; không coi đây là UI acceptance pass. Không migration hoặc thay dữ liệu nghiệp vụ.

## 2026-11-24 — Đồng nhất hiển thị lớp 1:1 trong bảng điểm danh

- Bỏ nhánh gộp lớp 1:1/học viên: chế độ Theo lớp học luôn có dòng lớp và học viên con, cả khi lớp chỉ có một học viên; hỗ trợ mở/thu gọn từng lớp và tất cả lớp.
- Giữ badge mô hình 1:1 và dữ liệu; ô điểm danh/ghi chú/JLPT nằm ở dòng học viên, tổng hợp và bài học chung nằm ở dòng lớp. Không đổi API/schema/quyền hoặc chế độ Theo học viên.
- Thêm aria-expanded, ID dòng/nút, 2 regression tests; tổng frontend tests 22/22 đạt. Browser/responsive chưa trực tiếp xác minh vì lỗi CDP đã ghi nhận.

## 2026-11-24 — Sửa không nhập được nhật ký của học viên chuyển lớp

- Sửa mismatch: bảng điểm danh có học viên TRANSFERRED nhưng learning API lọc ACTIVE nên ô bị khóa với nhãn Ngoài danh sách ca.
- Theo user duyệt: cho đọc/ghi TRANSFERRED chỉ khi có Attendance chưa xóa trong đúng session; dùng chung predicate list/PATCH/bulk, không sửa trạng thái và không nới quyền lớp/CS/teacher assignment.
- Frontend thử tải lại eligibility sau khi có Attendance mới; thông báo không đủ điều kiện/chỉ xem rõ hơn.
- Backend typecheck, 40/40 JLPT tests đạt. Live teacher API trên QA clone: GET/PATCH/read-back/restore đều thành công, trạng thái vẫn TRANSFERRED. Không đổi schema/migration và không chạm DB gốc.

## 2026-11-24 — Chuyển nhật ký JLPT thành cột điểm danh

- Bỏ entrypoint/modal Nhật ký JLPT; nhập trực tiếp bốn tiêu chí trong bảng Theo học viên và Theo lớp học, theo từng ca, kể cả các dòng học viên lớp nhóm.
- Dùng Select/Input/Button chung, semantic tokens, horizontal-scroll container sẵn có; autosave một field, tải record dùng chung theo ca, retry lỗi tải, hoàn nguyên ô khi lưu lỗi và validation số nguyên không âm.
- Giữ CS read-only, teacher absence/cancelled-session lock, null khác false/0; không tạo ca hoặc ghi Attendance khi chỉ sửa tiêu chí JLPT.
- Thêm 6 regression tests; tổng frontend tests 20/20 đạt, typecheck/build đạt. Lint thiếu config; browser QA/responsive/persistence bị chặn do lỗi CDP, chưa được đánh dấu pass.
- Không đổi API/schema/migration trong thay đổi UX này. Local dev dùng clone QA đã migrate; DB gốc chưa migrate.

## 2026-11-24 — Nhật ký học tập JLPT: hoàn tất Chặng D–F

- Thêm parser workbook nhiều sheet `Info/Lịch/Setting/NKHT N2–N5`, match class + tên chuẩn hóa + external ID từ Info và không tự tạo ClassSession.
- Thêm ADMIN-only manual preview/confirm với hash token, field conflict actions, ambiguous-X resolution và audited transaction.
- Thêm scoped export cho ADMIN/MANAGE/CS theo năm + giáo viên/lớp, `O/X` + marker `[STATUS:...]` round-trip và không xuất `0.5X`.
- Thêm Google Sheet flow `JLPT_LEARNING_LOG` với populated overwrite, blank clear, ambiguous X preserve + normalization task và run-item/audit history.
- Thêm API/UI hàng chờ chuẩn hóa theo MANAGE scope trong Sync History Detail; config/chạy sync JLPT chỉ ADMIN.
- Hardening task idempotency bằng unique pending key, transaction rollback-safe và shared Attendance post-commit lifecycle với `NO_SEND`.
- Xác minh đạt: backend typecheck, frontend build, Prisma validate, OpenAPI parse/ref, 17/17 import-sync hardening tests, 51/51 JLPT/ClassSession regression tests và diff check; migration vẫn chưa apply trên DB hiện tại.

## 2026-11-24 — Nhật ký học tập JLPT: learning record và UI

- Thêm API list records theo class/session, autosave đúng một field và bulk all-or-nothing cho `JlptLearningRecord`; create/update/clear ghi AuditLog trong cùng transaction.
- Enforce active EnrollmentClass, class/session invariant, CS/MANAGE row scope, pure-TEACHER attendance privacy và teacher assignment hiệu lực theo ngày buổi học.
- Thêm UI Theo buổi/Toàn khóa với TEST highlight, per-cell saving/saved/error, optimistic rollback, bulk confirm, CS read-only và absent hide/lock nhưng không xóa dữ liệu đã lưu.
- Bổ sung frontend API/types và metadata `program_type/session_type/session_title`; Kaiwa giữ nguyên nhánh UI hiện tại.
- Gate rollout bằng `VITE_ENABLE_JLPT_LEARNING_LOG=false` cho đến khi migration/backfill được review trên môi trường đích.
- Xác minh đạt: backend typecheck, 44/44 regression test JLPT/ClassSession trong 3 suite, frontend production build, OpenAPI parse và `git diff --check`; lint bị chặn vì repository chưa có ESLint config. Không apply migration hoặc ghi dữ liệu nghiệp vụ.

## 2026-11-24 — Nhật ký học tập JLPT: template và ClassSession backend

- Thêm module `/api/v1/jlpt` cho singleton global template: list/get/create/update/delete, apply preview và teacher change request với approve/reject.
- Thêm Class endpoints đổi `program_type`, xem trạng thái template và apply metadata; template không bind vào Class và chỉ sửa metadata session hiện có.
- Enforce singleton/race conflict, template positions liên tục, TEST title bắt buộc/duy nhất, RBAC và phạm vi MANAGE bao phủ toàn bộ lớp JLPT bị ảnh hưởng.
- Mở rộng ClassSession với `session_type/session_title`; chặn CS/TEACHER sửa metadata template trực tiếp, khóa đổi số/xóa session khi đã có dữ liệu JLPT và ghi AuditLog cho các thay đổi quan trọng.
- Bổ sung unit/regression test cô lập database: 42/42 test trong 4 suite đạt; backend typecheck và `git diff --check` đạt.
- Không chạy migration trên database hiện tại và không ghi dữ liệu nghiệp vụ.

## 2026-11-23 — Nhật ký học tập JLPT: contract và nền dữ liệu

- Chốt Q-016 từ workbook `giao_vien_JLPT.xlsx`: Attendance hiện tại tiếp tục là nguồn chuyên cần; thêm bốn tiêu chí JLPT và note dùng lại `Attendance.teacher_note`.
- Đặc tả một template Buổi/KT singleton toàn cục, change request, JLPT learning record và hàng chờ chuẩn hóa; không có template binding trên Class.
- Đặc tả contract API cho singleton template, áp metadata vào lớp, metadata session, autosave từng tiêu chí, NKHT preview/confirm/export và resolve normalization.
- Thêm Prisma schema và migration `20261123103000_add_jlpt_learning_log_foundation`; migration không được áp dụng lên database hiện tại.
- Thêm dry-run audit chỉ đọc và 4 unit test; audit tách active course code khỏi lịch sử và đề xuất level có kiểm soát.
- Audit 1.399 lớp: 7 level chuẩn, 243 level đề xuất an toàn, 78 level cần xử lý thủ công; active course code gồm 270 unique, 2 missing và 56 multiple. Q-017 đã chốt; không tự backfill.
- Prisma/OpenAPI/backend typecheck/4 test/migration scan/write scan/diff check đều đạt sau khi đồng bộ singleton template.
- Đây là checkpoint nền tảng; backend route/service và frontend chưa được coi là hoàn thành.

## 2026-11-23 — Lịch sử điểm danh riêng tư cho Giáo viên

- Đổi tab giáo viên thành `Lịch sử điểm danh`; bảng tháng chỉ thể hiện trạng thái phía GV (`1/A/B/C/D/E`, `–`, `·`) và nhật ký chỉ có `Trạng thái của tôi`.
- Biến lịch sử thành chỉ đọc ở cả Theo lớp học/Theo học viên; ẩn checkbox, hàng loạt, tạo ca và các thao tác sửa/xóa. Drawer chỉ giữ trạng thái GV, bài học, ghi chú GV và ghi chú CSKH.
- Thêm presenter allow-list ở backend cho tài khoản thuần `TEACHER`, áp dụng lên class/session/attendance và teacher tracking/write responses để không lộ CS status, final/reconciliation hoặc admin resolution qua Network.
- Tài khoản `TEACHER` đa vai trò giữ nguyên luồng đặc quyền; không thay Prisma schema hoặc phép tính nghiệp vụ.


## 2026-11-20 — Phân cụm lại sidebar staff

- Giữ kiểu sidebar hiện tại nhưng phân lại tám cụm nghiệp vụ: Tổng quan, Chăm sóc khách hàng, Đào tạo, Giáo viên, Đa kênh, Tự động hóa & Chiến dịch, Dữ liệu và Quản trị hệ thống.
- ADMIN thấy toàn bộ menu; MANAGE ẩn hai mục quản trị chỉ dành cho ADMIN; CS ẩn Gói học và toàn bộ nhóm Giáo viên. Không gian giáo viên riêng giữ nguyên.
- Thêm `/teachers/schedule` và `/teachers/tasks` cho ADMIN/MANAGE, tái sử dụng lịch dạy/việc cần xử lý hiện có với bộ chọn giáo viên bắt buộc.
- Đồng bộ breadcrumb theo nhóm mới; giữ `/imports` hoạt động nhưng không đưa vào sidebar.

## 2026-11-20 — Lưu trữ mềm học viên & tinh gọn cột Thao tác

- Bỏ nút `Chuyển CVHT` cạnh `Thêm học viên mới`, bỏ nút `Đổi CVHT` từng dòng và bỏ cố định cột Thao tác.
- Thêm icon xóa cho ADMIN cùng modal xác nhận; API lưu trữ mềm Student, ghi actor/timestamp và AuditLog, giữ nguyên toàn bộ dữ liệu quan hệ trong DB.
- Loại Student đã lưu trữ khỏi Student/Enrollment/Class/Attendance/Care/Dashboard, import điểm danh, Zalo/LINE và automation/delivery đang chờ.
- Bổ sung OpenAPI, API docs, Prisma schema và migration `20261120045500_add_student_soft_delete`; migration đã được áp dụng riêng ngày 2026-11-20 sau khi xác định database thiếu cột làm `GET /api/v1/students` trả `500`. API sau sửa trả `200`; các migration cũ đang chờ không bị chạy kèm.
- Prisma format/validate, backend typecheck, 22/22 targeted backend tests và frontend production build đạt. Import/Sheet Sync từ chối mã học viên đã lưu trữ thay vì cập nhật/phục hồi/tạo trùng; tạo liên kết Zalo/LINE cũng yêu cầu Student active. Prisma generate chuẩn bị khóa DLL nên đã generate typings bằng `--no-engine`; build còn cảnh báo chunk lớn hiện hữu. Browser QA/lint chưa hoàn tất.

## 2026-11-19 — Zalo/LINE QR, listener và realtime

- Tạo ảnh QR LINE nội bộ với `qrcode@1.5.4`, truyền lỗi/timeout về UI, hủy transport và chặn callback của phiên QR cũ. Không chuyển URL đăng nhập sang dịch vụ tạo ảnh ngoài.
- Khởi động listener Zalo sau khi gắn handler; reconnect dùng đúng ciphertext và không xóa session vì lỗi mạng tạm thời. Health/boot recovery xử lý đúng disconnect_reason NULL và account disabled.
- Đọc đúng `TalkMessage` LINE (from/to object, raw provider ID); nhận diện stream lỗi từ SDK và coalesce tác vụ reconnect theo account. Không gửi fallback plaintext sau timeout; OA giữ trạng thái chưa rõ kết quả reply.
- Bắt buộc xác thực socket và HMAC webhook, tách LINE room, giữ scope account owner. Frontend đăng ký room theo account có reference count, tự đăng ký lại sau transport reconnect; sửa payload LINE và hiển thị tin Zalo từ DB để giữ chiều outgoing/ID/full content.
- Sync contacts/groups không còn báo toast thành công khi request lỗi. Thêm 22 regression tests, kiểm thử browser với provider giả lập và QR thật; xem báo cáo kiểm chứng để biết phạm vi/giới hạn.
- Không thay schema/migration hay triển khai publisher Outbox trong đợt sửa này. Lint bị chặn bởi cấu hình có sẵn; YAML OpenAPI sửa thêm một lỗi quoting cũ để parse được toàn bộ tài liệu.

## 2026-11-17 — Không gian Giáo viên

- Tài khoản chỉ có role `TEACHER` dùng sidebar tinh gọn theo ba nhóm: Tổng quan, Giảng dạy và Cá nhân; tài khoản đa vai trò tiếp tục dùng sidebar đầy đủ.
- Chuẩn hóa bảy route `/teacher/*` cho Dashboard, Điểm danh, Lịch dạy, Việc cần xử lý, Học viên của tôi, Thông báo và Hồ sơ giáo viên; các URL giáo viên cũ vẫn redirect để giữ tương thích.
- Dashboard giáo viên tổng hợp lịch hôm nay/buổi tiếp theo, hàng chờ xác nhận, thông báo mới, số lớp và số học viên đang phụ trách từ các API có data scope hiện hành.
- Tái sử dụng luồng Lớp học & Điểm danh, Chờ GV xác nhận, Thông tin Học viên & Buổi học và Thông báo; mỗi nghiệp vụ được tách thành trang chuyên biệt, không thay đổi logic điểm danh.
- Thêm `GET/PATCH /api/v1/teachers/me`; giáo viên chỉ được tự cập nhật email và số điện thoại của hồ sơ liên kết, mọi thay đổi được ghi AuditLog.
- Xác minh thành công: backend typecheck; frontend production build; 5/5 unit test teachers; `git diff --check`; browser desktop 1440×900, tablet 732px và viewport hẹp 627px. Frontend lint bị chặn vì repository chưa có ESLint config; build còn cảnh báo bundle lớn hiện hữu.

## 2026-11-17 — Chuẩn hóa Gói học Kaiwa/JLPT

- Kaiwa `Gói học` và JLPT `Gói SP` cùng dùng `Enrollment.package_id -> Package`; bổ sung `Enrollment.course_code` cho JLPT `Mã khóa học`.
- Import/backup workbook, API tạo-sửa học viên và giao diện hai tab Học viên/Chăm sóc dùng cùng contract; `level` chỉ còn trình độ/legacy.
- Thêm migration bảo toàn Mã khóa học cũ trước khi relink package JLPT theo Gói SP. Migration chưa chạy trên database hiện tại do lịch sử migration đang lệch.
- Prisma schema format + validate đạt; generate bị khóa DLL bởi process đang chạy và sẽ được chạy lại sau khi giải phóng file.

## 2026-11-13 — Tái thiết kế và hardening Trung tâm Lịch sử hoạt động

- Tái cấu trúc trang `/activity-logs` từ một file 2.291 dòng thành trang điều phối gọn hơn cùng component KPI, điều khiển ngày và hook debounce chuyên biệt.
- Bổ sung giao diện light-theme hiện đại theo token primary blue: bốn KPI, module chips, filter chips, refresh timestamp, bảng desktop 7 cột, card mobile và modal responsive.
- Lưu tab/page/pageSize/từ khóa/filter/ngày trong URL; tìm kiếm debounce 400ms; mặc định 7 ngày và hỗ trợ Hôm nay/7/30 ngày/tùy chỉnh.
- Đồng bộ contract phân trang server cho audit/login/sync/backup; backup hiển thị một dòng mỗi batch; sync detail có retry và rollback theo quyền.
- Thêm CSV export server-side cho toàn bộ dữ liệu đã lọc của từng view, data scope theo role và timestamp UTC+7.
- Thêm schema Zod, data scope ADMIN/MANAGE/CS, login audit ADMIN/MANAGE, chặn TEACHER, thống kê hôm nay theo `Asia/Ho_Chi_Minh`.
- Thêm retention 30 ngày chạy 02:30 hằng ngày, system actor dành riêng và một audit tổng hợp; file sao lưu vật lý được giữ nguyên.
- Thêm Prisma indexes/migration cho audit/login/sync history; migration chưa được chạy trên database.
- Cập nhật OpenAPI và tài liệu API cho activity logs cùng sync/backup history.
- Xác minh thành công: backend typecheck; 14/14 backend tests; frontend production build; 14/14 frontend feature tests; browser desktop/tablet/mobile. Frontend lint bị chặn vì repository chưa có ESLint config.

## 2026-11-10 — Đổi nhãn Backup thành Sao lưu

- Việt hóa nhãn hiển thị liên quan đến sao lưu Sheet/Excel trong menu, breadcrumb, trang sao lưu, cấu hình, modal và lịch sử hoạt động.
- Giữ nguyên URL, API, identifier kỹ thuật, dữ liệu, quyền, lịch chạy và tên file xuất hiện tại.
- Đã triển khai bố cục được duyệt: thống kê gọn, nhóm có số lượng, bộ lọc phụ thu gọn, bảng 6 cột và dòng mở rộng.
- Tái sử dụng PageHeader/Button; bổ sung điều khiển feature dùng chung, menu portal có phím Escape/mũi tên và trả focus; giữ nguyên callback và điều kiện quyền.
- Lịch sử gom số liệu, form nhóm nâng cao thu gọn, footer sao lưu cố định; phần kết nối giảm màu và hỗ trợ xuống dòng.
- Không chạy tác vụ đồng bộ/sao lưu thực tế. Kiểm thử trình duyệt bị chặn do kết nối CDP timeout; chưa xác minh responsive trực tiếp.
- Nâng cấp diện mạo thành “Trung tâm vận hành dữ liệu”: header navy/indigo, bốn KPI pastel, màu nhận diện theo luồng và viền trái từng dòng; vùng chi tiết luôn xếp một cột.
- Bỏ tab ngang Đồng bộ bị trùng với submenu sidebar. 9/9 kiểm thử UI hồi quy và frontend production build đạt; build còn cảnh báo chunk lớn hiện hữu.
- Theo phản hồi tiếp theo, bỏ viền dọc màu và dòng chi tiết xổ xuống; đưa Kết nối/Nơi lưu và Phạm vi thành cột riêng, rút cột Tự động còn công tắc và đổi header sang xanh nhạt.

## 2026-10-11 — Đối soát điểm danh: giáo viên phụ trách và hàng chờ chính xác

- Trang **Đối soát điểm danh** bổ sung cột **Giáo viên**, lấy từ danh sách `ClassTeacher` đang active của lớp; không dùng tài khoản đã thao tác điểm danh để tránh nhầm khi Admin/Manage hỗ trợ nhập thay.
- Chuẩn hóa hàng chờ theo dữ liệu hai phía: Chờ CSKH chỉ nhận `teacher_status` đã có / `cs_status` chưa có; Chờ GV theo chiều ngược lại. Bản ghi chưa có ý kiến từ cả hai bên không còn lọt vào hàng chờ hoặc KPI.
- Tách cột và thao tác theo từng bộ lọc: Chờ CSKH có duyệt theo GV hoặc ghi nhận khác; Chờ GV chỉ thể hiện kết quả CSKH và trạng thái chờ giáo viên. Duyệt hàng loạt chỉ hiện trong Chờ CSKH.
- Bổ sung integration test cho invariant hai bên, thống kê và dữ liệu giáo viên phụ trách. Backend typecheck và frontend production build pass; suite reconciliation còn 2 lỗi fixture/teardown đã có trước thay đổi.

## 2026-10-06 — Audit actor cho điểm danh tự động

- Theo xác nhận của user, scheduler sử dụng tài khoản audit riêng `auto-attendance@system.invalid`, tạo idempotently khi cần, không gán user ID=1.
- Tài khoản inactive, roles rỗng, password marker không phải hash đăng nhập; nếu identity dành riêng bị thay đổi thành tài khoản khác thì từ chối sử dụng.
- Session và Attendance ghi nhận cùng actor hệ thống. Không tự cấp quyền hoặc sửa tài khoản trùng email.
- Backend typecheck pass; 21/21 integration tests pass trên database test cô lập, gồm audit actor và login trả 403.
- Không thay đổi retry FAILED, lịch sử migration, cấu hình Redis hay database đang dùng.


## 2026-09-22 — Mở Rộng Form Thêm Mới & Chỉnh Sửa Học Viên Đầy Đủ Các Cột Sheet 1 & Chuẩn Hóa Lịch Học

- **Mở Rộng Form Thêm Mới & Chỉnh Sửa Học Viên (`/students`):**
  - Mở rộng giao diện modal lên kích thước lớn (`size="2xl"`, tối đa `max-w-4xl`) chia làm 4 tab nghiệp vụ chuyên biệt:
    1. **1. Hồ sơ & Liên hệ:** Mã học viên, Họ và tên, Giới tính, Ngày sinh, Số điện thoại, Email, Zalo UID, Nghề nghiệp, Trường học, Họ tên & SĐT Phụ huynh, Ghi chú cá nhân.
    2. **2. Khóa học & Tài chính:** Nội dung khóa học, Trình độ (N5..N1, Kaiwa), Sale phụ trách, Trạng thái học viên, Ngày nộp học phí, Trạng thái thanh toán, Tổng số buổi, Số buổi còn lại (hỗ trợ nhập âm nợ), Mô hình lớp, Ghi chú sale.
    3. **3. Lớp học & Lịch học:** Tên lớp học, Giáo viên phụ trách, Trạng thái gói, Ngày bắt đầu, Ngày kết thúc, cùng 3 trường lịch học chuẩn hóa (**Giờ học**, **Lịch học**, **Thời lượng**).
    4. **4. Báo cáo & CSKH:** Đường dẫn báo cáo học tập Google Docs/Sheets, Lịch hẹn gọi CSKH, Điểm nóng/Vấn đề gấp, Ngày bàn giao, Ngày tạo tài khoản, Trao đổi với HV/PH, Chăm sóc sau khóa học.
  - Hỗ trợ thanh điều hướng Bước (Quay lại / Tiếp theo) và tự động nạp đầy đủ dữ liệu khi mở chỉnh sửa học viên có sẵn.
  - Backend xử lý lưu/cập nhật đồng thời qua Prisma Transaction giữa `Student`, `Enrollment`, `Class`, `ClassSchedule` và `EnrollmentClass`.

- **Chuẩn Hóa Tiêu Đề Cột & Tinh Gọn Cột Lịch Học:**
  - Quy chuẩn toàn bộ tiêu đề cột: Chỉ viết hoa chữ cái đầu và in đậm (Sentence case + bold).
  - Tinh gọn 6 cột lịch học phức tạp thành đúng 3 cột: `Giờ học`, `Lịch học`, `Thời lượng`.

## 2026-09-22 — Chuẩn Hóa Danh Sách Học Viên Theo Đúng Cấu Trúc Sheet 1 Phân Chia 2 Tab (Học Viên & Báo Cáo Học Tập)

- **Cấu Trúc 2 Tab Trên Trang Danh Sách Học Viên (`/students`):**
  - **Tab 1 — Hồ sơ Học viên (Cột A ➔ AJ):**
    - Cột A ➔ I: Định danh & thông tin liên hệ học viên, Sale/CS phụ trách, Trạng thái, Khóa học đăng ký.
    - Cột J ➔ AJ: Chi tiết học phí, số tiền đã đóng, nợ học phí, gói học, lớp học, giáo viên, lịch học (thứ, giờ, thời lượng), tiến độ số buổi (tổng buổi, đã học, còn lại, nợ buổi highlight cảnh báo âm).
    - Giữ nguyên giao diện bảng trực quan kèm Modal xem chi tiết 4 nhóm trường nghiệp vụ.
  - **Tab 2 — Báo cáo Học tập & Chăm sóc (Cột A ➔ I + Cột AK ➔ BH):**
    - Cột A ➔ I: Cố định bên trái để đối soát không bị lệch hàng khi cuộn ngang.
    - Cột AK (Báo cáo học tập): Hiển thị nút/link mở trực tiếp file Google Docs/Sheets báo cáo học tập, hỗ trợ click để dán/sửa link nhanh.
    - Cột AL (Trao đổi với HV/PH): Hỗ trợ chỉnh sửa trực tiếp dạng bảng tính Excel (Inline Edit) — click gõ nội dung, blur hoặc nhấn Enter tự động lưu ngầm vào Database.
    - Cột AM (Lịch hẹn gọi) & Cột AN (Điểm nóng): Inline edit trực tiếp trên ô + tự động sinh và đồng bộ nhiệm vụ chăm sóc (`CareTask` loại `CALLBACK` hoặc `HOT_ISSUE`) cho CS phụ trách.
    - Cột Chăm sóc sau buổi: Mặc định hiển thị `CS Buổi 1`. Tích hợp nút **"+ Thêm mốc buổi CS"** cho phép người dùng tự do thêm bất kỳ mốc buổi nào (Buổi 3, Buổi 5, Buổi 10...), tự động lưu cấu hình toàn hệ thống (`care_milestone_configs`) để tất cả tài khoản thấy cùng danh sách cột. Hỗ trợ inline edit nội dung chăm sóc sau buổi trực tiếp vào `CareLog`.
    - Cột BD ➔ BH: Chăm sóc sau kết thúc (inline edit), Ngày kết thúc, Ngày bàn giao, Tháng nộp HP, Ngày tạo tài khoản.
- **Backend & Database:**
  - Cập nhật model `Enrollment` bổ sung các trường: `study_report_url`, `exchange_info`, `callback_note`, `hot_issue_note`, `post_course_care`.
  - Bổ sung model `CareMilestoneConfig` (`care_milestone_configs`) lưu cấu hình các mốc buổi CSKH tùy biến.
  - Thêm các API endpoints: `GET /api/v1/milestones`, `POST /api/v1/milestones`, `PUT /api/v1/enrollments/:id/care`, `PUT /api/v1/enrollments/:id/sessions/:session/care-log`.
  - Cập nhật module Import Excel: Tự động phát hiện và trích xuất link hyperlink (Google Docs/Sheets) cho cột AK, lưu thông tin trao đổi AL, ghi chú mốc buổi AO..BC vào `CareLog` và cột BD vào `Enrollment`.
- **Kiểm Thử & Xác Nhận:**
  - 14/14 tests integration module Care vượt qua thành công (100% pass).
  - Frontend TypeScript build và Vite compile sạch 0 lỗi (`dist` bundle sẵn sàng).
  - Subagent trình duyệt kiểm thử thực tế luồng tương tác: chuyển tab mượt mà, thêm cột Buổi 3 thành công thời gian thực, chụp screenshot và quay video WebP lưu lại artifact.

## 2026-09-21 — Ma trận Điểm danh Lịch Ngày, Cấu trúc Tab CSKH/Sale, Chuẩn hóa 5 Tài khoản Test & Tối ưu Giao diện

- **Ma trận Điểm danh theo Lịch Ngày (Attendance Matrix by Calendar Dates):**
  - Loại bỏ số thứ tự buổi học trừu tượng (Buổi 1, Buổi 2...), chuyển sang hiển thị trực tiếp theo **Thứ & Ngày trong lịch** (VD: `T2 01/09`, `T4 03/09`...) khớp chính xác với Sheet 3 (`3.Chấm buổi`).
  - Bổ sung bộ lọc thời gian đa dạng: Mặc định hiển thị **Tháng hiện tại**, chuyển đổi nhanh xem theo **Tuần**, **Tháng**, hoặc **Tất cả / Khoảng ngày tùy chỉnh**.
  - Cố định 11 cột thông tin học viên & lớp học bên trái: STT, Mã HV, Họ và tên, Ngày bắt đầu học, Trạng thái, Ngày kết thúc/Bảo lưu, Giờ học, Lịch học, Thời lượng, GV & Mã GV, Tên lớp.
  - Loại bỏ cột *"Chỉ số chuyên cần ĐH % và BT %"* theo yêu cầu người dùng.
  - Khắc phục triệt để hiện tượng chữ bị đè khi cuộn ngang bằng cách cố định 3 cột nhận diện (`#`, `Mã HV`, `Họ và tên`) với nền đục (`bg-white`/`bg-slate-50`) và viền đổ bóng nhẹ (`shadow-sm`).
  - Hỗ trợ điểm danh trực tiếp qua click ô: `X` (Có mặt - Xanh lá), `A` (Nghỉ phép - Vàng), `B` (Bảo lưu - Xanh dương), `C` (Nghỉ không phép - Đỏ), `D` (GV nghỉ - Tím), `E` (Lỗi kỹ thuật - Xám).

- **Tái Cấu Trúc Tab & Nghiệp vụ cho Nhân viên Chăm sóc Khách hàng (Sale & CSKH là 1):**
  - **Đồng nhất vai trò:** Xác nhận nghiệp vụ *"Sale với nhân viên chăm sóc khách hàng là 1"*, sử dụng vai trò hệ thống `CS`. Cột `Sale` trong Sheet 1 ánh xạ trực tiếp với tài khoản đăng nhập (Email/Username) mà Admin tạo.
  - **Tab Quản lý ghi danh (`/enrollments`) ➔ Ma trận Điểm danh theo Sale:**
    - Tự động lọc học viên theo tài khoản Sale của người đang đăng nhập nếu là vai trò `CS`.
    - Cung cấp dropdown chọn Sale nếu tài khoản có vai trò `ADMIN` hoặc `MANAGE`.
    - Hỗ trợ chuyển đổi linh hoạt giữa chế độ **Ma trận Điểm danh (Matrix View)** và **Bảng Ghi danh (Table View)**.
  - **Tab Danh sách học viên (`/students`) ➔ Chuẩn Cấu Trúc Sheet 1 (`1.Chăm sóc`):**
    - Hiển thị đầy đủ 28 cột dữ liệu nghiệp vụ của Sheet 1.
    - Nổi bật cảnh báo **Nợ buổi âm** (ví dụ `-1`, `-2` buổi) bằng huy hiệu đỏ đậm (`bg-red-100 text-red-800 border-red-300 font-extrabold`).
    - Tự động lọc danh sách học viên theo Sale phụ trách nếu tài khoản đăng nhập là `CS`.
    - Tích hợp Modal xem chi tiết trọn vẹn 28 trường hồ sơ học viên.
  - **Sidebar CSKH:**
    - Tinh gọn và sắp xếp lại thứ tự menu cho CSKH: Báo cáo Thống kê (`/dashboard`) ➔ Quản lý Ghi danh (`/enrollments`) ➔ Danh sách Học viên (`/students`) ➔ Nhiệm vụ & Chăm sóc (`/care`).

- **Xóa & Tái Thiết Lập Toàn Bộ Dữ Liệu Test (5 Tài khoản Chuẩn Hóa):**
  - Đặt lại toàn bộ cơ sở dữ liệu và khởi tạo đúng 5 tài khoản test với mật khẩu chung `123456`:
    1. `admin@gmail.com` (Quản trị viên, `ADMIN` - toàn quyền quản lý).
    2. `cskh1@gmail.com` (CSKH 1 / Sale 1, `CS` - phụ trách 4 học viên: `HV_001` -> `HV_004`).
    3. `cskh2@gmail.com` (CSKH 2 / Sale 2, `CS` - phụ trách 4 học viên: `HV_005` -> `HV_008`, có nợ âm).
    4. `cskh3@gmail.com` (CSKH 3 / Sale 3, `CS` - phụ trách 5 học viên: `HV_101` -> `HV_105`, có nợ âm).
    5. `teacher@gmail.com` (Sensei Tanaka Kenji, `TEACHER` - giáo viên lớp N5 và N4).
  - Phân bổ học viên và tạo sẵn dữ liệu điểm danh thực tế tháng 9/2026 cho 2 lớp học (Lớp N5-K01 và Lớp N4-K02).
  - Cập nhật các nút đăng nhập thử nghiệm nhanh tại trang Đăng nhập (`LoginPage.tsx`).

- **Cải Thiện Giao Diện & Trải Nghiệm Người Dùng (UI/UX):**
  - Sửa lỗi tương phản màu chữ trong ô nhập email/password trên nền tối của trang Đăng nhập (`text-slate-900` trên nền trắng có viền rõ ràng).
  - Thay thế toàn bộ `alert()` / `window.confirm()` bằng hệ thống Toast thông báo hiện đại (`useToast`) và Modal chuẩn hóa có hiệu ứng làm mờ nền (backdrop blur).
  - Kiểm thử giao diện và xác minh luồng đăng nhập thực tế bằng subagent trình duyệt trên môi trường đang chạy.

- **Quy Tắc Import Excel Sheet 3:**
  - Đối soát học viên cũ: Tự động đồng bộ điểm danh theo ngày mà không hỏi lại.
  - Học viên mới từ file: Hiển thị hộp thoại xác nhận hỏi người dùng có muốn tự động tạo mới học viên và ghi danh vào lớp hay không.

## 2026-09-20 — Web & Docs: Đồng bộ Route Tiếng Anh Chuẩn & Toàn diện Giao diện Tiếng Việt

- **Chuẩn hóa URL Routing Tiếng Anh (Chỉ đường dẫn URL là tiếng Anh):**
  - Chuyển đổi toàn bộ route chính thức sang định dạng tiếng Anh chuẩn mực (RESTful / kebab-case):
    - `/login`: Đăng nhập hệ thống (hỗ trợ alias redirect từ `/dang-nhap`)
    - `/dashboard`: Báo cáo tổng quan & thống kê (hỗ trợ alias redirect từ `/tong-quan`)
    - `/care`: Chăm sóc học viên & Nhiệm vụ CS (hỗ trợ alias redirect từ `/cham-soc`)
    - `/enrollments`: Quản lý hợp đồng & ghi danh (hỗ trợ alias redirect từ `/ghi-danh`)
    - `/classes`: Quản lý danh sách lớp học (hỗ trợ alias redirect từ `/lop-hoc`)
    - `/classes/:classId/sessions`: Danh sách buổi học (hỗ trợ alias redirect từ `/lop-hoc/:classId/buoi-hoc`)
    - `/classes/:classId/sessions/:sessionId/attendance`: Phiếu điểm danh (hỗ trợ alias redirect từ `/lop-hoc/.../diem-danh`)
    - `/students`: Quản lý học viên & phụ huynh (hỗ trợ alias redirect từ `/hoc-vien`)
    - `/packages`: Quản lý gói học (hỗ trợ alias redirect từ `/goi-hoc`)
    - `/teachers`: Quản lý giáo viên (hỗ trợ alias redirect từ `/giao-vien`)
    - `/imports`: Nhập & xuất dữ liệu Excel (hỗ trợ alias redirect từ `/nhap-xuat-excel`)
    - `/settings/users`: Quản lý người dùng & phân quyền (hỗ trợ alias redirect từ `/cai-dat/nguoi-dung`)
  - Duy trì các alias redirect từ route tiếng Việt cũ để tránh lỗi liên kết bookmark.
- **Việt hóa Toàn diện Giao diện Web:**
  - `LoginPage`: Tiêu đề, nhãn email/mật khẩu, nút đăng nhập và thông báo lỗi tiếng Việt.
  - `UsersPage`: Tiêu đề "Quản lý Người dùng & Phân quyền", tiêu đề cột, badge vai trò tiếng Việt (`Quản trị viên`, `Quản lý nhóm`, `Nhân viên CSKH`, `Giáo viên`), trạng thái và các modal thao tác.
  - `PackagesPage`: Việt hóa toàn bộ bảng danh mục gói học, số buổi định mức, trạng thái và modal thêm/sửa gói.
  - `TeachersPage`: Việt hóa bảng giáo viên, phân loại giảng viên (`Giáo viên Việt`, `Giáo viên Bản ngữ`), trạng thái và form thông tin.
  - `StudentsPage`: Việt hóa bảng học viên, giới tính, thông tin liên lạc, mã định danh và modal thêm/sửa học viên.
  - `ClassesPage`: Việt hóa bảng lớp học, hình thức đào tạo (`1 kèm 1`, `Lớp nhóm`), nguồn điểm danh và modal tạo lớp.
  - `ClassSessionsPage`: Việt hóa danh sách buổi học, trạng thái (`Đã lên lịch`, `Đã hoàn thành`, `Đã hủy`) và điều hướng điểm danh.
  - `AttendanceSheetPage`: Việt hóa phiếu điểm danh buổi học, nút đánh dấu có mặt, lưu điểm danh.
  - `EnrollmentsPage`: Việt hóa bảng ghi danh, trạng thái học tập (`Chưa học`, `Đang học`, `Tạm dừng / Bảo lưu`, `Hoàn thành`, `Đã hủy`).
  - `DataTable`: Thông báo rỗng "Không có dữ liệu hiển thị".
  - `ProtectedRoute`: Thông báo "Đang tải phiên đăng nhập...".
- **Cập nhật Tài liệu Dự án:**
  - `docs/architecture/frontend.md`: Bổ sung quy định chuẩn hóa URL route tiếng Việt.
  - `docs/ui/design-system.md`: Bổ sung mục 15 — Quy ước Ngôn ngữ & Thuật ngữ Tiếng Việt (UI Glossary & Localization) ánh xạ đầy đủ Role, Status, Action.
- **Xác minh Kỹ thuật:**
  - Frontend production build thành công 100% không lỗi (`tsc -b && vite build`).

## 2026-09-20 — Phase 6: CareLog / CareTask + Dashboard Complete

- **API Contract:** Đồng bộ đầy đủ `docs/api/care.md`, `docs/api/dashboard.md` và `docs/api/openapi.yaml` cho các endpoint CareLog, CareTask và Dashboard (Summary, Attendance, Care Pivot, Tasks Overview).
- **Backend Module Care (`backend/src/modules/care/`):**
  - Quản lý nhật ký chăm sóc `CareLog` theo Enrollment, mốc buổi (`after_session_number`), kết quả (`outcome`), ghi chú (`content`); lưu lịch sử liên tục, không bị ghi đè.
  - Quản lý nhiệm vụ chăm sóc `CareTask`: hẹn gọi lại (`CALLBACK`), điểm nóng/khiếu nại (`HOT_ISSUE`), theo dõi (`FOLLOW_UP`), mức độ ưu tiên (`URGENT`, `HIGH`, `NORMAL`, `LOW`), hạn hoàn thành (`due_at`), trạng thái (`PENDING`, `DONE`, `CANCELLED`).
  - Phân quyền theo data scope: `ADMIN` toàn hệ thống, `MANAGE` trong nhóm CS được gán, `CS` chỉ xem học viên & task của mình; `TEACHER` không được xem ghi chú nội bộ CS.
- **Backend Module Dashboard (`backend/src/modules/dashboard/`):**
  - Truy vấn số liệu source-of-truth trực tiếp từ database bằng Prisma aggregations (`COUNT(DISTINCT student_id)`, group by enrollment status, attendance breakdown).
  - Ma trận Pivot Care: Thống kê số lượng theo Mốc buổi học × Kết quả phản hồi chăm sóc.
  - Tổng quan nhiệm vụ: Đếm số lượng task quá hạn (overdue), đến hạn hôm nay, trong tuần, khẩn cấp/điểm nóng.
  - Hỗ trợ bộ lọc linh hoạt: CS phụ trách, gói học, lớp học, khoảng thời gian.
- **Kiểm thử tự động Backend:**
  - Viết đầy đủ Integration Tests cho module `care` (10 tests) và `dashboard` (6 tests).
  - Vượt qua 100% test suite backend: **50/50 tests passed**.
- **Frontend Features (`frontend/src/features/care/` & `frontend/src/features/dashboard/`):**
  - `CarePage`: Gồm 2 tabs trực quan: Nhiệm vụ CS (Care Tasks) và Lịch sử Chăm sóc (Care Logs Timeline).
  - `CareLogTimeline`: Hiển thị tiến trình phản hồi qua các mốc buổi học với badge outcome chuẩn màu semantic, modal thêm nhật ký phản hồi nhanh.
  - `CareTaskList` & `CareTaskModal`: Danh sách nhiệm vụ với bộ lọc thông minh (quá hạn, hôm nay, mức ưu tiên) và thao tác nhanh (Hoàn thành, Hủy, Sửa).
  - `DashboardPage`: Tổng hợp các KPI StatCard, biểu đồ chuyên cần `AttendanceChart`, ma trận `CarePivotTable` và widget `TasksOverviewWidget`.
  - Tích hợp điều hướng trên Trang chủ và Router `App.tsx`.
  - Build production frontend thành công 100% không lỗi (`tsc -b && vite build`).

## 2026-09-20 — Phase 5: Excel Import/Export Sheet 1 + Sheet 3 Complete

- **Database:** Bổ sung trường `external_id String? @unique` vào model `Student` trong Prisma schema theo quyết định Q-001 để ánh xạ chính xác định danh bất biến giữa Sheet 1, Sheet 3 và Database.
- **Contract-First API:** Cập nhật `docs/api/openapi.yaml` và `docs/api/imports.md` cho toàn bộ các endpoint của `/api/v1/imports` (upload, preview, mapping, validate, confirm, errors, batches, templates, exports).
- **Backend Module (`backend/src/modules/imports/`):**
  - Tích hợp `exceljs` và `multer` cho quy trình xử lý file Excel an toàn.
  - Xây dựng thuật toán nhận diện tự động cột (auto-mapping) cho Sheet `1.Chăm sóc` và Sheet `3.Chấm buổi`.
  - Bộ kiểm tra (validation engine) phát hiện trùng lặp ID, sai format ngày/giờ, số buổi không hợp lệ, mã điểm danh bất thường, không silent-fix.
  - Chiến lược thực thi theo lô (batch-safe) cách ly từng dòng: dòng hợp lệ được import vào DB, dòng lỗi ghi nhận vào `ImportRow` trạng thái `FAILED`.
  - Hỗ trợ tải báo cáo lỗi Excel chi tiết (`GET /api/v1/imports/:importId/errors?download=true`), tải template mẫu và xuất dữ liệu đối soát học viên/điểm danh.
  - Phân quyền: Chỉ `ADMIN` và `MANAGE` được upload/import (theo Q-004); `CS` chỉ xem/tải template.
  - Ghi nhận `AuditLog` cho mọi đợt import thực hiện.
  - Bộ integration test 14/14 tests passed (100% pass toàn bộ 34 tests trong hệ thống).
- **Frontend Feature (`frontend/src/features/imports/`):**
  - Wizard 4 bước trực quan: Chọn loại & Upload file -> Xem trước & Ánh xạ cột -> Báo cáo kiểm tra -> Kết quả & Tải lỗi.
  - Bảng lịch sử các đợt import (`ImportHistoryTable`) hiển thị trạng thái, số dòng thành công/thất bại và tải log lỗi.
  - Tính năng xuất dữ liệu đối soát trực tiếp trên giao diện.
  - Tuân thủ design token, responsive desktop/tablet/mobile, build thành công bundle production.

## 2026-09-18 — Phase 1: Database Schema Complete

- Implement toàn bộ cấu trúc Schema theo `data-model-core.md` và `data-model-zalo-care.md`.
- Khai báo 22 Model hoàn chỉnh (Auth, Learning, Attendance, Care/Automation, v.v.).
- Ràng buộc cấu trúc theo đúng nghiệp vụ (Ví dụ: `@@unique([enrollment_class_id, class_session_id])` cho `Attendance`).
- Khởi tạo script seed (`seed.ts`) để tạo `ADMIN` mặc định.
- Vượt qua `npx prisma validate` thành công.

## 2026-09-18 — Phase 0: Foundation & Bootstrap Complete

- Khởi tạo thư mục và cấu trúc project chuẩn theo kiến trúc Modular Monolith (Backend) và Feature-first (Frontend).
- Tách biệt cấu hình môi trường `.env` thành 3 phần rõ ràng: Root (cho Docker infra), Backend và Frontend.
- Thiết lập Backend: Node.js, Express, TypeScript, Zod environment validation, Prisma client, Central Error Handler.
- Thiết lập Frontend: React (Vite), Tailwind CSS, React Router, cấu hình Design Token (tokens.css, globals.css).
- Khởi tạo file Docker Compose cho MySQL và Redis.
- Khởi tạo OpenAPI contract tại `docs/api/openapi.yaml` với `/health` endpoint.

## 2026-09-18 — Documentation baseline

- Chuẩn hóa tài liệu để AI coding agent làm theo phase.
- Thêm project structure, UI design system, frontend architecture, API conventions, testing quality gate.
- Thêm phase execution protocol, status tracking, open-question workflow và prompt mẫu.
- Thêm project-local frontend skill.

## 2026-09-18 — API contract layer

- Thêm `docs/api/` với OpenAPI contract và tài liệu theo module.
- Chuyển workflow API sang contract-first: docs → backend/test → frontend.
- Cập nhật Agent rules, project structure và các phase để bắt buộc đồng bộ API docs.

## 2026-09-18 — Structure review merge

- Review bộ `quan-ly-hoc-vien-docs` tham khảo và chỉ lấy các phần phù hợp với architecture hiện tại.
- Thêm `.antigravityrules` làm entrypoint ngắn cho Antigravity; giữ `Agent.md` là source of truth đầy đủ.
- Thêm `docs/product/business-rules.md` làm registry tập trung cho rule CHỐT/CHƯA CHỐT.
- Thêm `docs/architecture/code-conventions.md` cho naming, validation, transaction, error/logging, dependency/Git conventions.
- Thêm ADR `docs/decisions/001-tech-stack.md`.
- Thêm project-local skills `prisma-schema-guard` và `api-module-scaffold`, đã adapt sang TypeScript + Modular Monolith feature-first + OpenAPI contract-first.
- Không nhập cấu trúc layer-first/JavaScript từ bộ tham khảo vì mâu thuẫn decision hiện tại.

## 2026-09-18 — Docs cleanup

- Tổ chức lại `docs/` theo nhóm `product/`, `architecture/`, `ui/`, `api/`, `delivery/`, `phases/`, `decisions/`, `templates/`, `data/` để giảm file rải ở root.
- Bỏ `CLAUDE.md`; `Agent.md` + `.antigravityrules` là entrypoint cho AI coding trong project này.
- Gộp checklist chuẩn bị và pre-code vào `docs/delivery/checklists.md`.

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
