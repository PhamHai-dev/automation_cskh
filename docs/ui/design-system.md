# 12. UI Design System

## 1. Mục tiêu

Đảm bảo mọi trang do AI/dev tạo ra có cùng màu sắc, typography, spacing, kích thước, button, form, table, card, modal và responsive behavior.

Design system là nguồn sự thật cho UI. Không tạo style ad-hoc trong từng page nếu đã có token/component.

## 2. Nguyên tắc

- Semantic token trước, giá trị màu cụ thể sau.
- Một component chuẩn cho mỗi loại UI cơ bản.
- Không copy/paste chuỗi Tailwind dài để tạo button/table khác nhau giữa các trang.
- Ưu tiên ít shadow, border rõ, giao diện quản trị sạch và dễ đọc.
- Desktop-first cho dashboard nhưng bắt buộc responsive tablet/mobile.

## 3. Design tokens

Các token phải được khai báo tập trung trong `frontend/src/styles/tokens.css` hoặc cấu hình Tailwind tương đương.

### Color semantic

- `--color-primary`
- `--color-primary-hover`
- `--color-primary-soft`
- `--color-background`
- `--color-surface`
- `--color-surface-muted`
- `--color-text-primary`
- `--color-text-secondary`
- `--color-text-muted`
- `--color-border`
- `--color-border-strong`
- `--color-success`
- `--color-warning`
- `--color-danger`
- `--color-info`

> Brand primary color chưa được người dùng chốt thì không tự coi một màu là branding cuối cùng. Có thể dùng giá trị tạm trong scaffold nhưng phải ghi vào `OPEN_QUESTIONS.md` và thay tập trung qua token khi được chốt.

### Spacing scale

Chỉ dùng scale chuẩn trừ trường hợp component đặc biệt:

- 4px
- 8px
- 12px
- 16px
- 20px
- 24px
- 32px
- 40px
- 48px

Quy ước mặc định:

- icon ↔ text: 8px
- field ↔ field: 16px
- card padding desktop: 24px
- section gap: 24px
- page padding desktop: 24px
- page padding tablet: 20px
- page padding mobile: 16px

### Radius

- small: 6px
- medium: 8px
- large: 12px
- modal/large panel: 12–16px tùy component chuẩn

Không tạo radius mới tùy page.

### Typography

- Body mặc định: 14px hoặc 16px tùy context, phải thống nhất qua component/token.
- Page title: 24–28px, semibold/bold.
- Section title: 18–20px, semibold.
- Table/body compact: 14px.
- Caption/meta: 12–13px.

Không dùng quá nhiều font-weight/size khác nhau.

## 4. Layout

### App shell

- Desktop: sidebar cố định/collapsible + header + content.
- Tablet: sidebar collapsible/drawer.
- Mobile: navigation drawer; content full width.

### PageContainer

Mọi page nghiệp vụ phải đi qua `PageContainer`.

Chuẩn:

- max width: khoảng 1600px cho dashboard/data table
- desktop padding: 24px
- tablet padding: 20px
- mobile padding: 16px

### PageHeader

Gồm:

- title
- optional description
- optional breadcrumbs
- action area bên phải

Không tự viết heading layout khác nhau ở từng trang.

## 5. Button

Dùng `Button` component chung.

Variants tối thiểu:

- primary
- secondary
- outline
- ghost
- danger

Sizes:

- sm
- md
- lg

States bắt buộc:

- default
- hover
- focus-visible
- disabled
- loading

Không viết button trực tiếp bằng class Tailwind lặp lại nếu `Button` đáp ứng được.

### Quy chuẩn component và icon — rà soát 2026-11-20

- Button `sm` 32px, `md` 40px, `lg` 44px; nút chỉ icon lần lượt 28/32/40px theo `icon-xs/icon-sm/icon`. Input/Select mặc định 40px, bộ lọc inbox được phép 32–36px như quy ước chuyên biệt. Hàng action dùng flex-wrap, không co chữ/icon để ép vừa một hàng; PageHeader tự chuyển hàng khi thiếu chỗ.
- Icon chức năng dùng **Lucide**, nét mặc định 2, 16px ở button/form/tab, 20px ở điều hướng, 24px trở lên cho trạng thái rỗng/khối lớn. Icon không flex-shrink. Emoji chỉ dành cho nội dung tin nhắn/cảm xúc, không làm icon chức năng. Logo nhà cung cấp dùng catalog `BrandIcons.tsx`, giữ màu thương hiệu.
- Thao tác chỉnh sửa dùng `EditIcon` với Lucide Pencil và màu xanh `text-primary`.
- Màu nền/chữ/viền trung tính dùng `surface`, `text-*`, `border-*`; trạng thái dùng token semantic và Badge chung. Màu Zalo/LINE và nền mô phỏng riêng dùng token `zalo`, `line`, `zalo-preview`, `line-preview`. Không thay màu nội dung rich text, nhóm trạng thái điểm danh hoặc palette biểu đồ đã có ý nghĩa nghiệp vụ.
- Token màu có kênh RGB trong `tokens.css`; Tailwind dùng `rgb(var(--color-*-rgb) / <alpha-value>)` để các lớp `/20`, `/50`, `/95` được sinh CSS và hiển thị đúng. `text-muted` dùng slate-500 để đọc rõ chữ nhỏ. Radius 8/12/16px và shadow-xs/soft tập trung ở theme.
- Label trùng tên vẫn phải có ID khác nhau; Input/Select/Textarea dùng `useId`, liên kết label/feedback và `aria-invalid` khi lỗi. Không đổi dữ liệu hoặc field nghiệp vụ chỉ để căn giao diện.
- Header có vùng breadcrumb co giãn; tìm kiếm hiển thị từ desktop, tên/email tài khoản từ màn hình rộng. Popup/menu phải được giới hạn theo cả chiều ngang và dọc viewport, bao gồm lúc mở gần cuối trang.
- Modal dùng portal và layer 140 (trên drawer điểm danh 130), Toast layer 150. Header/footer không co, body cuộn trong `100dvh`; action được wrap. Có tên truy cập, Escape chỉ đóng modal trên cùng, focus giữ trong hộp thoại, khóa cuộn được giữ khi còn modal con.
- Câu hướng dẫn chứa `strong`, `code`, link phải nằm trong cùng một span/block văn bản. Không đặt từng đoạn inline thành các flex item độc lập, vì sẽ chia câu thành cột và làm vỡ dòng.

## 6. Form controls

Component chuẩn:

- Input
- Textarea
- Select
- Checkbox
- Radio
- DatePicker/Date input
- SearchInput

Mỗi control phải có:

- label
- optional helper text
- error message
- disabled state
- focus state

Form 2 cột trên desktop phải về 1 cột trên mobile khi phù hợp.

### Ngày và giờ

- Ngày đầy đủ dùng `DD/MM/YYYY` (17/12/2026), giờ 24 tiếng dùng `HH:mm` (08:05), thời điểm dùng `DD/MM/YYYY HH:mm`. Luôn thêm số 0 cho ngày, tháng, giờ và phút có một chữ số.
- Dùng `formatBusinessDate` cho ngày nghiệp vụ và `formatVietnamDateTime` cho thời điểm theo giờ Việt Nam. Giữ giá trị ISO cho API và input. Tiêu đề lịch rút gọn giữ quy ước riêng.
- Bộ lọc một ngày dùng `PeriodPicker` với nút ngày trước, ô ngày có biểu tượng lịch và nút ngày sau trong cùng một khung. Dùng lịch gốc của trình duyệt với ngôn ngữ trang tiếng Việt. Ngôn ngữ popup và thứ tự nhập có thể phụ thuộc cài đặt thiết bị.

## 7. Card/Section

Dùng `Card`/`SectionCard` chung.

Chuẩn:

- surface background
- border semantic
- radius chuẩn
- padding chuẩn
- shadow rất nhẹ hoặc không shadow

Không tự tạo border/shadow khác nhau giữa các page.

## 8. Horizontal Tabs

Tab ngang chuẩn dùng component `HorizontalTabs` trong `frontend/src/components/ui`.
Không viết lại tab bằng chuỗi Tailwind trong từng page.

### Kiểu hiển thị

- Dùng segmented pill: nền `surface-muted`, bo góc 12px, border semantic.
- Tab active dùng nền `surface`, chữ/icon `primary`, border và shadow nhẹ.
- Tab inactive dùng `text-secondary`; hover có nền surface nhẹ.
- Không đổi màu active theo từng nghiệp vụ và không ghi `Tab 1`, `Tab 2` trên UI.
- Badge chỉ chứa count hoặc metadata ngắn và dùng màu semantic của component.
- Size `md` dùng ở cấp page; size `sm` dùng trong card, panel hoặc modal.

### Nội dung và hành vi

- Label ngắn, thuần tiếng Việt và mô tả đúng nội dung; icon là tùy chọn.
- Dùng tab khi chuyển giữa các view ngang hàng trong cùng context.
- Không dùng tab thay cho button action, filter hoặc tiến trình nhiều bước có thứ tự bắt buộc.
- Trên mobile, tablist giữ một hàng và cuộn ngang; không ép chữ xuống dòng.
- Phải có `tablist`/`tab`, `aria-selected`, focus-visible và điều hướng bằng
  `ArrowLeft`, `ArrowRight`, `Home`, `End`.
- Hiệu ứng chuyển trạng thái ngắn và phải tôn trọng `prefers-reduced-motion`.

## Nhóm lớp và Danh bạ đa kênh — quy ước 2026-11-20

- Nhóm Lớp Đa kênh chỉ có nhóm đã liên kết học viên có lớp qua quan hệ GROUP → Student → Enrollment → EnrollmentClass; bảng có cột lớp/học viên để đối chiếu. Không fallback sang toàn bộ nhóm sync khi rỗng/lỗi.
- Danh bạ có hai `HorizontalTabs`: Danh sách bạn bè, Danh sách nhóm và cộng đồng. Nhóm dùng `GroupDirectory scope="all"`, nhóm lớp dùng `scope="class-linked"`; cả hai dùng chung FilterBar/DataTable và server pagination, giữ contract căn cột.
- Hai bảng nhóm dùng DataTable `tableLayout="fixed"`, `minTableWidth=1080`, tỷ lệ nhóm/tài khoản/lớp/thành viên/thao tác 30/17/29/10/14%. Text nhiều dòng căn trái và mép trên; số thành viên căn phải, header giữa. Khối nút grid 3 vị trí giữ tọa độ hai thao tác chung ở Zalo/LINE. Không cho chuỗi dài kéo giãn cột hoặc rơi sang cột kế; màn hình nhỏ cuộn riêng bảng.
- Đồng bộ danh bạ nhóm là action riêng; trang nhóm lớp chỉ làm mới liên kết đã lưu. Metadata chưa có dùng “—”; không tự bịa số thành viên hoặc loại cộng đồng nếu nguồn chưa phân biệt.

## Hộp thư đa kênh — quy ước 2026-11-20

- Một hộp thư duy nhất. Tìm kiếm, Nền tảng (Tất cả/Zalo/LINE), Tài khoản, Loại hội thoại và Trạng thái đặt trong cùng `FilterBar variant="embedded"` ở đầu danh sách; header trang chỉ có tiêu đề. Các option dùng `Select` chung, bố trí hai cột và căn đáy cùng hàng, label rõ; không xé bộ lọc thành tab/vùng ở các nơi khác nhau. Nền tảng giới hạn option tài khoản; loại và trạng thái lọc kết hợp, có Xóa bộ lọc và số kết quả. Tài khoản/nền tảng thực tế của hội thoại hiện trong dòng/header chat.
- Chế độ gọn mặc định: tìm kiếm cùng nút lọc bổ sung/làm mới trên một hàng, nền tảng/tài khoản hàng dưới; control cao 32–36px, khoảng cách 8px. Loại/trạng thái thu trong nút Bộ lọc bổ sung có `aria-expanded`/`aria-controls`; badge và dòng số kết quả báo số điều kiện bổ sung đang áp dụng, thu gọn không xóa điều kiện. Bỏ header phụ của FilterBar, đặt reset cạnh số kết quả; khối lọc mặc định dưới 160px chưa tính padding ngoài.
- Workspace chat là layout chuyên biệt full height trong app shell, dùng `InboxWorkspace`/`InboxThread`; không lồng thêm viewport height ở khung con. Danh sách rộng 320px tablet, 384px desktop lớn; mobile dưới 768px hiện một khung và nút quay lại.
- Mọi nền tảng dùng bubble 14px, tin nhận trái/nền surface, tin gửi phải/nền primary; giữ xuống dòng và wrap chuỗi dài. Ngày phân tách theo vi-VN, giờ HH:mm; trạng thái đã nhận/đã xem chỉ khi có dữ liệu thật. Nhận diện nền tảng bằng nhãn, không đổi toàn bộ màu UI.
- Composer chung dùng Textarea + Button; Enter gửi, Shift+Enter xuống dòng, IME không tự gửi; giữ draft khi lỗi, chặn gửi trùng. Cuộn theo tin mới khi đang gần cuối danh sách.
- Không chèn nút riêng “Nhắn từ danh bạ Zalo” vào khối lọc; sử dụng trang Danh bạ đã có. Cảm xúc/bình chọn Zalo nằm tại hội thoại; LINE OA chỉ có nhãn phản hồi miễn phí khi token còn hạn. Thông tin hội thoại dùng modal chung. Loading/empty/error/retry cùng component; lỗi provider không làm mất dữ liệu provider khác.

## 9. DataTable

Đây là component quan trọng vì product có nhiều bảng.

Chuẩn tối thiểu:

- sticky/clear header khi cần
- row hover
- selectable row khi feature cần
- loading state
- empty state
- error state
- pagination
- sort indicator
- filter integration
- horizontal overflow trên màn hình nhỏ

Kích thước mặc định:

- header height khoảng 44px
- row height khoảng 48px
- cell padding khoảng 12px 16px
- font 14px

Không để mỗi page tự viết table style riêng.

### Quy tắc căn cột và xuống dòng (2026-11-20)

Áp dụng cho mọi bảng dữ liệu, bảng trong modal và ma trận. Tiêu đề cột luôn căn giữa theo chiều ngang và dọc, bất kể cách căn giá trị bên dưới. Tiêu đề ngắn gọn, dùng tiếng Việt nhất quán; chỉ chia thành nhiều dòng khi chủ đích nhóm ngày/tháng hoặc nhóm cột, không để co cột làm vỡ từng từ.

| Loại giá trị | Căn giá trị | Cách hiển thị |
| --- | --- | --- |
| Họ tên, tên lớp/gói/nguồn, email, địa chỉ/link, nội dung, ghi chú, lý do, giá trị trước/sau hỗn hợp | Trái | Cho phép xuống dòng theo từ; chuỗi liền dài được ngắt khi cần |
| STT, checkbox, mã/ID ngắn, SĐT, ngày/giờ/lịch, chương trình/trình độ, giới tính, trạng thái, loại/chế độ | Giữa | Giữ mã/ngày/số điện thoại và badge trên một dòng |
| Số lượng, tiền, tổng/số buổi còn lại, thời lượng, điểm, tỷ lệ | Phải | Một dòng, `tabular-nums`; giữ nguyên đơn vị và dấu âm |
| Thao tác, switch, nút xem báo cáo, ô trạng thái điểm danh theo ngày | Giữa | Nhóm nút không co icon, không tách chữ, căn cùng trục với tiêu đề |
| Ô phối hợp trạng thái + nội dung nhiều phần trong ma trận | Căn ngoài theo kiểu dữ liệu; bố cục trong ô có chủ đích | Dùng `data-cell-layout="custom"` khi cần giữ phân bố nội bộ |

- `Column<T>.align` của `DataTable` là bắt buộc, chỉ điều khiển phần thân; `wrap: true` dành cho nội dung, `wrap: false` dành cho giá trị ngắn. Không dùng `className` để đổi căn lề tiêu đề theo dữ liệu.
- Bảng JSX riêng khai báo `data-table="native"`, từng ô nội dung khai báo `data-align="left|center|right"` và `data-wrap="normal|nowrap"`. Header dùng `scope="col"` hoặc `scope="colgroup"` cho nhóm cột. Bảng biểu mẫu báo cáo dùng `data-table="report"` để giữ bố cục biểu mẫu.
- CSS chung ở `frontend/src/styles/tables.css` đồng bộ căn lề của ô và nhóm flex trực tiếp. Không thêm selector ghi đè tiêu đề căn trái/phải theo page.
- Không đặt `nowrap` cho cả bảng. Tên dài/nội dung phải có đủ độ rộng hoặc wrap; nếu chủ đích dùng ellipsis, cung cấp `title` đầy đủ hoặc hành động xem chi tiết. Không cắt âm thầm mã, ngày hay nút thao tác bằng `overflow-hidden`.
- Container bảng cuộn ngang riêng; không làm tràn toàn trang. Cột sticky giữ kích thước/offset desktop; dưới 640px bỏ ghim ngang để người dùng tiếp cận mọi cột, giữ khả năng sticky dọc cho header khi có.
- Không đổi loại dữ liệu, số tiền, số buổi, quyền sửa hoặc logic nghiệp vụ chỉ để căn bảng. Form/input trong ô tuân theo cùng cách căn dữ liệu.
- Riêng bảng Tài khoản & kênh, theo yêu cầu người dùng: giá trị Nhân viên CSKH căn giữa. Bỏ hẳn cột Giới hạn sử dụng cho mọi loại tài khoản và bộ lọc; không ẩn/hiện có điều kiện hoặc thay bằng lời nhắc cấu hình lặp lại.
- Chạy `node --test frontend/tests/table-layout.test.cjs` từ root để kiểm tra contract toàn source và trạng thái render cơ bản; kiểm tra trình duyệt ở 1440/768/390px với tên dài, số âm, badge dài và cột thao tác.

### 8.1. AttendanceMatrixTable (Ma trận điểm danh theo lớp & theo Ngày)

Dùng cho màn hình chấm buổi và theo dõi chuyên cần lớp học theo chuỗi ngày học thực tế:
- **Cột thông tin học viên & lớp học (phía bên trái):**
  1. Số thứ tự (`#`)
  2. Mã học viên (`Mã`)
  3. Họ và tên học viên
  4. `Ngày bắt đầu học` (vd: `10/02/2025`, `19/03/2025`)
  5. `Trạng thái` (dropdown/badge: `Đang học`, `Bảo lưu`, `Kết thúc`)
  6. `Ngày kết thúc/Bảo lưu` (vd: `20/03/2025`, `21/07/2025`)
  7. `Giờ học (1)` (vd: `20:00`, `17:10`, `18:00`)
  8. `Lịch học (1)` (vd: `246`, `357`, `LKCD`, `247`, `7Cn`)
  9. `Thời lượng buổi học (1)` (phút, vd: `30`, `70`)
  10. `Giáo viên (1)` & `Mã GV` (vd: `kojima - GV33`, `canhnt - GV426`)
  11. `Tên lớp` (vd: `Nguyễn Duy Đắc - kaiwa 2...`, `Bùi Vi Lâm - kaiwa 2...`)
- **Bộ lọc thời gian ma trận (Time Range Selector):**
  - **Mặc định:** Hiển thị toàn bộ các ngày của **tháng hiện tại** (vd: Ngày 01 -> 30/31).
  - **Chế độ lọc mở rộng:**
    - **Theo tuần:** Hiển thị 7 ngày trong tuần được chọn.
    - **Theo tháng:** Chọn tháng bất kỳ để xem toàn bộ ngày trong tháng đó.
    - **Theo năm / Tùy chỉnh:** Chọn năm hoặc khoảng ngày tùy biến.
- **Hàng tổng hợp trên cùng (Class Summary):** Sĩ số lớp (`Sĩ số: N`), Tỷ lệ tham gia thực tế từng ngày (`100%`, `90%`, `-`).
- **Cột chuỗi ngày học ma trận (Date Matrix - bên phải):**
  - **Bỏ số thứ tự buổi**, chuyển sang **tiêu đề theo ngày dương lịch:** Thứ & Ngày (ví dụ: `T2 01/09`, `T3 02/09`, `T4 03/09`...).
  - Ngày có buổi học đã diễn ra: nền nhẹ màu xanh lá nhạt (`bg-emerald-50/60`).
  - Ngày không có lịch hoặc tương lai: nền trung tính (`bg-slate-50/30`), hiển thị gạch ngang `-`.
- **Tương tác trên Web:**
  - **Điền trực tiếp:** Cho phép click trực tiếp vào từng ô ngày để đổi nhanh trạng thái (`X` hoặc `Đ` - Có mặt, `A` - Nghỉ phép, `B` - Bảo lưu, `C` - Nghỉ không phép, `D` - GV nghỉ, `E` - Lỗi kỹ thuật). Có tooltip giải thích và nút đánh dấu nhanh toàn bộ lớp có mặt.
  - **Đồng bộ từ Excel Sheet 3:** Hệ thống tự động **lọc theo ngày từ file Excel** để điền vào đúng các ngày tương ứng; Khớp học viên cũ -> tự động cập nhật; Phát hiện học viên mới -> hiển thị hộp thoại xác nhận trước khi thêm vào lớp.

### 8.2. EnrollmentDetailTable (Bảng Ghi danh & Chuyên cần A–E chuẩn hóa)

Hiển thị đầy đủ các cột nghiệp vụ từ Sheet 1 (Chăm sóc) và Sheet 3 (Chấm buổi):
1. **Tiến độ học & Hợp đồng:**
   - `Số buổi còn lại`: Đặc biệt làm nổi bật số âm (ví dụ: `-1`, `-90`, `-30`) bằng Badge/Chữ đỏ đậm (`text-rose-700 bg-rose-50 border border-rose-200 font-bold`) để cảnh báo học vượt gói/nợ học phí.
   - `Ngày bắt đầu học`, `Ngày kết thúc/Bảo lưu`, `Trạng thái` (Đang học, Bảo lưu, Kết thúc).
2. **Lịch học & Phân công:**
   - `Giờ học` (vd: `20h00`, `17h10`), `Lịch học` (vd: `246`, `357`, `LKCD`), `Thời lượng` (vd: `30p`, `70p`), `Giáo viên` & `Mã GV`, `Tên lớp`.
3. **Thống kê điểm danh (Attendance Summary):**
   - `Tổng số buổi đã học` (theo đăng ký), `Tổng số buổi đã học (thực tế tích lũy)`, `HV nghỉ có phép`, `HV nghỉ không phép`, `GV nghỉ`.
4. **Phân loại chuyên cần A–E:**
   - `Số buổi đã học`, `Nghỉ phép (A)`, `Bảo lưu (B)`, `Nghỉ sai QĐ (C)`, `GV xin nghỉ (D)`, `Lỗi kỹ thuật (E)`.
- **Quy tắc hiển thị:** Nhóm các cột liên quan thành các cụm Header có màu nền phân biệt nhẹ (nhóm tiến độ, nhóm lịch học, nhóm chuyên cần A-E) kèm thanh cuộn ngang mượt mà, hỗ trợ bật/tắt cột để tối ưu tầm nhìn.

## 9. Badge/Status

Dùng semantic status, không hardcode màu tùy page:

- success
- warning
- danger
- info
- neutral

Ví dụ status học viên/attendance/message phải map về variants semantic.

## 10. Modal/Drawer

- Desktop: modal/dialog cho tác vụ ngắn.
- Mobile: cân nhắc drawer/fullscreen cho form dài.
- Phải trap focus/keyboard accessible nếu library hỗ trợ.
- Action footer đồng nhất.

## 11. Responsive breakpoints

Quy ước logic:

- Mobile: < 640px
- Tablet: 640–1023px
- Desktop: >= 1024px

Yêu cầu:

### Desktop
- Sidebar hiện/collapsible.
- Table đầy đủ.
- Multi-column form được phép.

### Tablet
- Sidebar thu gọn/drawer.
- Filter wrap hợp lý.
- Grid giảm số cột.

### Mobile
- Sidebar thành drawer.
- Filter chuyển stack hoặc drawer.
- Form chủ yếu 1 cột.
- Table dùng horizontal scroll hoặc card view nếu cần.
- Modal dài gần full-screen.
- Action button không bị tràn viewport.

## 12. UI state bắt buộc

Mỗi page/data feature phải xử lý khi phù hợp:

- loading
- empty
- error
- success feedback
- disabled
- permission denied/hidden action
- stale/refetch state nếu dùng query library

## 13. Accessibility tối thiểu

- button thật dùng `<button>`
- form có label
- ảnh có `alt` phù hợp
- focus-visible rõ
- contrast hợp lý
- không chỉ dùng màu để truyền trạng thái

## 14. Review checklist trước khi hoàn thành UI task

- Có dùng PageContainer/PageHeader chuẩn không?
- Có tái sử dụng Button/Input/Card/DataTable không?
- Có hardcode màu/spacing không cần thiết không?
- Desktop/tablet/mobile có dùng được không?
- Loading/empty/error có đủ không?
- Table có overflow đúng không?
- Form mobile có về 1 cột không?
- Action/permission có đúng role/data scope không?

## 15. Quy ước Ngôn ngữ & Thuật ngữ Tiếng Việt (UI Glossary & Localization)

- **Quy tắc URL Routing vs UI Content:**
  - **Đường dẫn URL (Routes):** Sử dụng **tiếng Anh** chuẩn mực kebab-case (VD: `/login`, `/dashboard`, `/care`, `/enrollments`, `/classes`, `/students`, `/packages`, `/teachers`, `/imports`, `/settings/users`) để tương thích tiêu chuẩn web và đồng bộ với RESTful convention.
  - **Nội dung giao diện (UI content, nhãn, bảng, modal, thông báo):** Chuẩn hóa 100% bằng **Tiếng Việt** để tối ưu trải nghiệm vận hành của đội ngũ CSKH và Giáo viên.

### Bảng đối chiếu Thuật ngữ & Trạng thái (Glossary)

| Tiếng Anh / Mã Code | Thuật ngữ Tiếng Việt chuẩn trên UI |
| :--- | :--- |
| **Vai trò (Roles)** | |
| `ADMIN` | Quản trị viên |
| `MANAGE` | Quản lý nhóm CS |
| `CS` | Nhân viên CSKH |
| `TEACHER` | Giáo viên |
| **Trạng thái Ghi danh (Enrollment Status)** | |
| `NOT_STARTED` | Chưa học |
| `STUDYING` | Đang học |
| `PAUSED` | Tạm dừng / Bảo lưu |
| `FINISHED` | Hoàn thành |
| `CANCELLED` | Đã hủy |
| **Điểm danh (Attendance Status)** | |
| `ATTENDED` | Có mặt |
| `ABSENT_APPROVED_A` | Nghỉ phép (A) |
| `LEAVE_B` | Bảo lưu (B) |
| `ABSENT_UNAPPROVED_C` | Nghỉ sai / Không phép (C) |
| `TEACHER_ABSENT_D` | Giáo viên nghỉ (D) |
| `TECH_ERROR_E` | Lỗi kỹ thuật (E) |
| **Nhiệm vụ Chăm sóc (Care Task)** | |
| `CALLBACK` | Hẹn gọi lại |
| `HOT_ISSUE` | Điểm nóng / Khiếu nại |
| `FOLLOW_UP` | Theo dõi tiến độ |
| `URGENT` / `HIGH` / `NORMAL` / `LOW` | Khẩn cấp / Cao / Bình thường / Thấp |
| `PENDING` / `DONE` / `CANCELLED` | Đang chờ / Hoàn thành / Đã hủy |
| **Hành động & Phản hồi chung** | |
| `Create` / `Add` | Tạo mới / Thêm |
| `Edit` / `Update` | Chỉnh sửa / Cập nhật |
| `Delete` / `Cancel` | Xóa / Hủy |
| `Save` / `Save Changes` | Lưu / Lưu thay đổi |
| `Active` / `Inactive` | Đang hoạt động / Tạm ngừng |
| `No data available` | Không có dữ liệu hiển thị |
| `Loading...` | Đang tải dữ liệu... |

## 16. Quy ước Giao diện Ma trận Điểm danh theo Lịch Ngày & Bảng Dữ liệu Sheet 1

### 16.1. Ma trận Điểm danh theo Lịch Ngày (Attendance Matrix Table by Dates)
- **Tổ chức cột cố định bên trái (Sticky Left Columns):**
  - Cố định 3 cột nhận diện đầu tiên: `#` (STT), `Mã HV`, `Họ và tên`.
  - **Bắt buộc có nền đục**: Sử dụng nền trắng (`bg-white` cho hàng thường, `bg-slate-50` cho hàng xen kẽ/hover) kèm viền bóng nhẹ (`shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)]`) để chống hiện tượng chồng đè chữ khi người dùng cuộn ngang bảng.
  - Tổng cộng 11 cột thông tin bên trái: STT, Mã HV, Họ tên, Ngày BĐ, Trạng thái, Ngày KT/Bảo lưu, Giờ học, Lịch học, Thời lượng, GV & Mã GV, Tên lớp.
- **Header ngày học:**
  - Hiển thị 2 dòng: Dòng trên là Thứ (`T2`, `T3`, `T4`, `T5`, `T6`, `T7`, `CN`), dòng dưới là Ngày/Tháng (`DD/MM`).
  - Ngày cuối tuần (`T7`, `CN`) hoặc ngày không có lịch có thể dùng nền xám nhạt để phân biệt.
- **Mã màu & Ký hiệu Điểm danh trực tiếp:**
  - Ô điểm danh có kích thước tối thiểu `32x32px`, bo góc nhẹ `rounded`, click trực tiếp để chuyển đổi trạng thái:
    - `X` / `Đ` (Có mặt): Nền xanh lá `bg-emerald-100 text-emerald-800 border-emerald-300 font-bold`.
    - `A` (Nghỉ phép): Nền vàng cam `bg-amber-100 text-amber-800 border-amber-300 font-bold`.
    - `B` (Bảo lưu): Nền xanh dương `bg-blue-100 text-blue-800 border-blue-300 font-bold`.
    - `C` (Nghỉ không phép): Nền đỏ `bg-rose-100 text-rose-800 border-rose-300 font-bold`.
    - `D` (GV nghỉ): Nền tím `bg-purple-100 text-purple-800 border-purple-300 font-bold`.
    - `E` (Lỗi kỹ thuật): Nền xám `bg-slate-100 text-slate-700 border-slate-300 font-bold`.
- **Bộ lọc thời gian (Time Filter Segment):**
  - Nút chuyển nhanh 3 chế độ: `Tuần (Week)` — `Tháng (Month, Mặc định)` — `Tất cả / Năm (All)`.

### 16.2. Cảnh báo Nợ buổi âm (Negative Sessions Debt Badge)
- Khi `Số buổi còn lại < 0` (học viên học vượt định mức gói):
  - Hiển thị Badge đỏ nổi bật: `bg-red-100 text-red-800 border border-red-300 font-black px-2 py-0.5 rounded text-xs`.
  - Giúp CSKH và Kế toán nhận biết ngay lập tức để thực hiện quy trình thu phí hoặc tái tục.

### 16.3. Bảng Dữ liệu Sheet 1 (`1.Chăm sóc`)
- Hiển thị đầy đủ 28 cột theo cấu trúc chuẩn file Excel.
- Hàng tiêu đề cố định `sticky top-0 bg-slate-100 z-10`.
- Hỗ trợ nút xem Modal chi tiết với bố cục chia nhóm thông tin khoa học (Hành chính, Gói học & Lịch học, Quá trình học & Điểm danh, Ghi chú Sale).



## Trang quản trị dữ liệu — cập nhật 2026-11-10

- Đồng bộ/Sao lưu dùng header xanh nhạt và sidebar/submenu làm điều hướng chính. Danh sách nguồn hiển thị phân loại, bộ lọc và bảng nguồn.
- Màu luồng tập trung trong `data-management.css`, dùng ở badge/icon/trạng thái chọn; không dùng viền dọc màu hoặc phủ màu toàn dòng.
- Bảng nguồn là bảng phẳng: đưa Kết nối/Nơi lưu và Phạm vi thành cột riêng, không dùng dòng dropdown. Cột Tự động chỉ hiển thị công tắc; diễn giải lịch chạy đặt trong tooltip.
- Dùng `DataGroups`, `DataFilters`, `DataRowMenu` trong feature imports, không tạo primitive UI mới thay Button/PageHeader.
- Styles giới hạn trong `data-management.css`; không thay theme toàn ứng dụng. Bộ lọc phụ giữ state khi thu gọn; menu portal tránh clipping trong bảng cuộn ngang và hỗ trợ bàn phím.
- Cấu hình nâng cao dùng details/summary; không unmount field khi đóng. Footer modal nằm ngoài vùng cuộn.

### Bảng điểm danh theo lớp — cập nhật 2026-11-24

- Mọi mô hình 1:1, 1:2, 1:n dùng cùng hierarchy: dòng lớp với số học viên + mở/thu gọn, dòng học viên bên dưới.
- Không gộp lớp 1:1 và học viên thành một dòng. Mô hình chỉ là dữ liệu/badge, không quyết định hierarchy.
- Điểm danh, ghi chú và tiêu chí JLPT của từng học viên nhập tại dòng con. Dòng lớp giữ tổng hợp, bài học chung và thao tác cả lớp; không gắn tiêu chí JLPT của riêng một học viên.
- Thu gọn/mở rộng tất cả áp dụng mọi mô hình; không đổi mô hình hay dữ liệu xếp lớp. Giữ horizontal scroll cho màn hình hẹp.

## Attendance status selector — 2026-11-25

- Dropdown điểm danh dùng palette `ATTENDANCE_CODE_CONFIG` chung cho trigger và option; không có icon.
- Trigger rộng theo nhãn, cao tối thiểu 28px; menu tối thiểu 164px, giới hạn viewport, hỗ trợ bàn phím và focus-visible.
- Ô chưa chấm là `+`; menu gồm sáu trạng thái hiện hành và `-` để gỡ ca của học viên/phía hiện tại. Không hiển thị nhãn Xóa trong menu.

### Chốt hiển thị mặc định — 2026-11-25

Theo yêu cầu mới nhất, ô chưa điểm danh mặc định hiển thị `-` thay cho `+`. Bấm `-` mở dropdown; chọn trạng thái để lưu, chọn `-` để gỡ ca của học viên/phía hiện tại. Quy tắc này thay thế mô tả dấu + ở cập nhật trước, không đổi logic tạo/xóa hoặc phạm vi dữ liệu.

### Cập nhật hiển thị trạng thái — 2026-11-25

- Khi chưa điểm danh: chỉ hiển thị `-`.
- Khi đã chọn trạng thái: hiển thị trạng thái đã chọn và thêm một `+` ngay bên cạnh để mở dropdown thêm ca tiếp theo.

### Lịch sử & Bảng tháng — 2026-12-01

- Bảng hiển thị trực tiếp với bộ chọn Theo tuần/Theo tháng. Dòng Trạng thái ô điểm danh nằm dưới vùng cuộn ngang và trên phân trang.
- Ô chưa có kết quả dùng `–`. Nếu ô có ghi chú thì giữ dấu chỉ báo để mở chi tiết. Ô đã chấm hiển thị mã kết quả và tình trạng đối soát theo quyền.
- Với tài khoản thuần TEACHER, Theo tuần hiển thị lưới ngày và thẻ ca trong Lịch sử điểm danh. Lưới có 7 cột trên desktop, 2 cột trên tablet và 1 cột trên mobile. Chi tiết ca ở chế độ chỉ đọc.

## Tìm kiếm và bộ lọc dùng chung

Trang Học viên là mẫu cho `FilterBar variant="learning"`. Cấu trúc này cũng dùng ở Báo cáo học tập/JLPT, Học viên của tôi, Điểm danh & Lớp học, Nhiệm vụ & Thông báo, Đối soát điểm danh, Gói học, Giáo viên, Việc cần xử lý, Đồng bộ, Sao lưu dữ liệu, Lịch sử hoạt động và Người dùng & Phân quyền.

- Tiêu đề `Tìm kiếm & bộ lọc` ở trái và tổng kết quả của danh sách ở phải. Tiêu đề khung tìm kiếm và bộ lọc viết theo kiểu câu.
- Hàng 1 ưu tiên khoảng 28rem cho ô tìm kiếm và khoảng 9rem cho ô lọc nhanh. Hàng phân bố khoảng trống giữa các ô theo `space-between`, với khoảng cách tối thiểu 0.75rem. Các ô tự xuống hàng khi thiếu chỗ.
- Ở Điểm danh & Lớp học, ô tìm kiếm co giãn để giữ bốn ô lọc nhanh và nút Bộ lọc nâng cao trên cùng hàng khi đủ chỗ. Khi khung hẹp hơn, ô tìm kiếm chiếm một hàng và các ô lọc xếp theo cột.
- Hàng 2: `Hiển thị` và `Cột hiển thị` luôn đứng đầu hàng, kế đến chế độ xem/checkbox/tuần-tháng; ngày hoặc kỳ ở cuối hàng, căn phải. Nhóm cột không bị đẩy sang cuối hàng.
- Không có nút khớp theo giáo viên tại hàng 2 của Lớp học/Điểm danh (cả Theo học viên và Theo lớp học). Bulk action theo dòng đã chọn trong bảng vẫn giữ nguyên.
- Hàng cuối hiển thị `Đang áp dụng` và nút xóa bên phải. Nhiệm vụ đặt số nhiệm vụ đang hiển thị bên trái hàng thứ hai, cạnh các điều kiện đang áp dụng.
- **Thu gọn/Mở rộng tất cả lớp** nằm cạnh ô ngày ở bên phải hàng hiển thị khi xem Theo lớp học.
- Đồng bộ và Sao lưu mặc định **Tất cả chương trình**. Các ô chọn tại đây dài hơn để hiện đầy đủ tên lựa chọn.
- Với bảng yêu cầu chọn Kaiwa hoặc JLPT, ô chọn chương trình mặc định Kaiwa và nằm ở hàng điều kiện. Hàng `Đang áp dụng` tóm tắt các điều kiện có thể xóa. Xóa bộ lọc giữ chương trình đang chọn.
- Trên mobile, ô tìm kiếm chiếm cả hàng và các ô lọc ngắn có thể đứng cạnh nhau. Thanh lọc dùng chung áp dụng cách chia này cho các trang danh sách.
- Ô lọc ngày và số dùng `FilterRangeField` với dropdown **Bằng** hoặc **Từ … đến**. **Bằng** hiện một ô. **Từ … đến** hiện hai ô có mũi tên ở giữa. Các màn hình có khoảng ngày tự động mở ở chế độ khoảng theo giá trị đã có.
- Khi nhãn nằm cạnh dropdown, giữ nhãn, dropdown và ô giá trị cùng một hàng nếu đủ chỗ. Trên màn hình hẹp, hai ô ngày và mũi tên xuống hàng cùng nhau.
- Ô tìm giáo viên trong form học viên và phân công có danh sách gợi ý cùng chiều rộng với ô nhập. Danh sách mở dưới ô hoặc mở phía trên khi có nhiều chỗ hơn, và hỗ trợ chọn bằng phím mũi tên và Enter.
- Matrix dùng điều khiển từ page nên không render toolbar riêng; nơi sử dụng độc lập vẫn giữ toolbar hiện có.
- Teacher thuần không có teacher name/code filters; backend vẫn là authority cho scope, counts và options.
