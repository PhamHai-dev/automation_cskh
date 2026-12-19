// Column registry for user-configurable visibility per scope/tab
// Each column has a stable `key` matching the data field, a Vietnamese `label`, and `defaultVisible`
// `locked: true` means the column is always shown (cannot be hidden by user)

export type PreferenceScope =
  | 'enrollments.quick'
  | 'enrollments.detailed'
  | 'enrollments.stats'
  | 'students.tab1'
  | 'students.tab2'
  | 'home.quick_links';

export type ProgramColumnFilter = 'ALL' | 'KAIWA' | 'JLPT';

export interface ColumnMeta {
  key: string;
  label: string;
  programLabels?: Partial<Record<'KAIWA' | 'JLPT', string>>;
  defaultVisible: boolean;
  locked?: boolean; // cannot be toggled by user
  program?: 'KAIWA' | 'JLPT'; // available only for this program
}

// ─── Enrollments — Tab Nhanh (Quick) ─────────────────────────────────────────
// Matches the <th> columns rendered in AttendanceMatrix quick tab (non-date columns)
export const ENROLLMENT_QUICK_COLUMNS: ColumnMeta[] = [
  { key: 'external_id',    label: 'ID (Mã HV)',          defaultVisible: true,  locked: true },
  { key: 'full_name',      label: 'Họ tên HV',           defaultVisible: true,  locked: true },
  { key: 'package_name',   label: 'Gói học',             defaultVisible: false },
  { key: 'course_content', label: 'Nội dung khoá',       defaultVisible: false },
  { key: 'total_sessions', label: 'Tổng số buổi',        defaultVisible: false },
  { key: 'level',          label: 'Khoá học / Trình độ', defaultVisible: true },
  { key: 'email',          label: 'Email',               defaultVisible: false },
  { key: 'model_type',     label: 'Mô hình',             defaultVisible: true },
  { key: 'teacher_name',   label: 'Giáo viên',           defaultVisible: true },
  { key: 'teacher_code',   label: 'Mã GV',               defaultVisible: true },
  { key: 'status',         label: 'Trạng thái',          defaultVisible: true },
];

// ─── Enrollments — Tab Chi tiết (Detailed) ───────────────────────────────────
// Matches the <th> columns in AttendanceMatrix detailed tab (non-date columns)
export const ENROLLMENT_DETAILED_COLUMNS: ColumnMeta[] = [
  { key: 'external_id',         label: 'ID (Mã HV)',              defaultVisible: true,  locked: true },
  { key: 'full_name',           label: 'Họ tên HV',               defaultVisible: true,  locked: true },
  { key: 'package_name',        label: 'Gói học',                 defaultVisible: false },
  { key: 'course_content',      label: 'Nội dung khoá',           defaultVisible: false },
  { key: 'total_sessions',      label: 'Tổng số buổi',            defaultVisible: false },
  { key: 'level',               label: 'Khoá học / Trình độ',     defaultVisible: false },
  { key: 'email',               label: 'Email',                   defaultVisible: false },
  { key: 'model_type',          label: 'Mô hình',                 defaultVisible: false },
  { key: 'remaining_sessions',  label: 'Số buổi còn lại',         defaultVisible: true },
  { key: 'start_date',          label: 'Ngày bắt đầu học',        defaultVisible: false },
  { key: 'status',              label: 'Trạng thái',              defaultVisible: true },
  { key: 'end_date',            label: 'Ngày kết thúc / Bảo lưu', defaultVisible: false },
  { key: 'start_time',          label: 'Giờ học',                 defaultVisible: false },
  { key: 'schedule_pattern',    label: 'Buổi học',               defaultVisible: true },
  { key: 'teacher_name',        label: 'Giáo viên',               defaultVisible: true },
  { key: 'teacher_code',        label: 'Mã GV',                   defaultVisible: true },
  { key: 'class_name',          label: 'Tên lớp',                 defaultVisible: true },
  { key: 'sale_name',           label: 'Sale phụ trách',          defaultVisible: false },
];

// ─── Enrollments — Tab Thống kê (Stats) ──────────────────────────────────────
// Stats tab shows summary stats — focused on sessions & attendance metrics
export const ENROLLMENT_STATS_COLUMNS: ColumnMeta[] = [
  { key: 'external_id',        label: 'ID (Mã HV)',          defaultVisible: true,  locked: true },
  { key: 'full_name',          label: 'Họ tên HV',           defaultVisible: true,  locked: true },
  { key: 'package_name',       label: 'Gói học',             defaultVisible: false },
  { key: 'course_content',     label: 'Nội dung khoá',       defaultVisible: false },
  { key: 'total_sessions',     label: 'Tổng số buổi',        defaultVisible: true },
  { key: 'level',              label: 'Khoá học / Trình độ', defaultVisible: false },
  { key: 'email',              label: 'Email',               defaultVisible: false },
  { key: 'model_type',         label: 'Mô hình',             defaultVisible: false },
  { key: 'remaining_sessions', label: 'Số buổi còn lại',     defaultVisible: true },
  { key: 'teacher_name',       label: 'Giáo viên',           defaultVisible: true },
  { key: 'teacher_code',       label: 'Mã GV',               defaultVisible: true },
  { key: 'class_name',         label: 'Tên lớp',             defaultVisible: true },
  { key: 'sale_name',          label: 'Sale phụ trách',      defaultVisible: false },
];

// ─── Students — Tab 1: Danh sách Học viên ────────────────────────────────────
// Matches tab1Columns headers in StudentsPage (commonColumnsAtoI + extra)
export const STUDENT_TAB1_COLUMNS: ColumnMeta[] = [
  // locked=true → always visible (sticky identifiers + action column)
  { key: 'action',                label: 'Thao tác',                 defaultVisible: true,  locked: true },
  { key: 'stt',                   label: 'STT (#)',                  defaultVisible: true,  locked: true },
  { key: 'external_id',           label: 'Mã học viên',              defaultVisible: true,  locked: true },
  { key: 'full_name',             label: 'Họ và tên',                defaultVisible: true,  locked: true },
  // Core profile & contract fields
  { key: 'program_type',          label: 'Chương trình',            defaultVisible: true },
  { key: 'learning_source',       label: 'Nguồn học',                defaultVisible: true },
  { key: 'cs_staff_code',         label: 'CVHT phụ trách',           defaultVisible: true },
  { key: 'paid_at',               label: 'Ngày nộp học phí',         defaultVisible: false },
  { key: 'sale_name',             label: 'Sale phụ trách',           defaultVisible: false },
  { key: 'student_source_status', label: 'Trạng thái HV',            defaultVisible: true },
  { key: 'gender',                label: 'Giới tính',                defaultVisible: false },
  { key: 'phone',                 label: 'Số điện thoại',            defaultVisible: true },
  { key: 'email',                 label: 'Email',                    defaultVisible: false },
  { key: 'course_content',        label: 'Nội dung khóa',            defaultVisible: false, program: 'KAIWA' },
  { key: 'tuition_fee',           label: 'Học phí thực nộp',         defaultVisible: true,  program: 'JLPT' },
  { key: 'payment_status',        label: 'Trạng thái thanh toán',    defaultVisible: true },
  { key: 'package_name',          label: 'Gói học',                  defaultVisible: true, programLabels: { KAIWA: 'Mã gói học' } },
  { key: 'jlpt_course_code',      label: 'Mã gói học',               defaultVisible: true,  program: 'JLPT' },
  { key: 'course_teacher_type',   label: 'Mô hình GV',               defaultVisible: false, program: 'KAIWA' },
  { key: 'level',                 label: 'Gói học',                  defaultVisible: true, program: 'KAIWA' },
  { key: 'total_sessions',        label: 'Tổng số buổi',             defaultVisible: false },
  { key: 'class_model',           label: 'Mô hình lớp',              defaultVisible: true },
  { key: 'class_code',            label: 'Mã lớp',                   defaultVisible: true },
  { key: 'sales_note',            label: 'Ghi chú',                  defaultVisible: false },
  { key: 'birth_year',            label: 'Năm sinh',                 defaultVisible: false, program: 'KAIWA' },
  { key: 'occupation',            label: 'Nghề nghiệp',              defaultVisible: false, program: 'KAIWA' },
  { key: 'remaining_sessions',    label: 'Số buổi còn lại',          defaultVisible: true },
  { key: 'start_date',            label: 'Ngày bắt đầu học',         defaultVisible: false },
  { key: 'status',                label: 'Trạng thái',               defaultVisible: true, programLabels: { JLPT: 'Tình trạng tài khoản' } },
  { key: 'jlpt_enrollment_status', label: 'Trạng thái',               defaultVisible: true, program: 'JLPT' },
  { key: 'expected_start_date',   label: 'Ngày khai giảng dự kiến',  defaultVisible: true,  program: 'JLPT' },
  { key: 'end_date',              label: 'Ngày bảo lưu/kết thúc',    defaultVisible: false, program: 'KAIWA' },
  { key: 'latest_class_code',     label: 'Mã lớp gần nhất',          defaultVisible: true,  program: 'JLPT' },
  { key: 'start_time',            label: 'Giờ học',                  defaultVisible: false },
  { key: 'schedule_pattern',      label: 'Buổi học',                 defaultVisible: false },
  { key: 'teacher_name',          label: 'Tên giáo viên',            defaultVisible: true },
  { key: 'teacher_code',          label: 'Mã giáo viên',             defaultVisible: true },
  { key: 'class_name',            label: 'Tên lớp',                  defaultVisible: true },
  { key: 'attended_prev',         label: 'Đã học năm trước',         defaultVisible: false, program: 'KAIWA' },
  { key: 'attended_this_year',    label: `Đã học ${new Date().getFullYear()}`, defaultVisible: false },
];

// ─── Students — Tab 2: Báo cáo học tập & Chăm sóc ───────────────────────────
// Matches tab2Columns headers in StudentsPage (commonColumnsAtoI + care extras)
export const STUDENT_TAB2_COLUMNS: ColumnMeta[] = [
  { key: 'action',                 label: 'Thao tác',               defaultVisible: true,  locked: true },
  { key: 'stt',                    label: 'STT (#)',                defaultVisible: true,  locked: true },
  { key: 'external_id',            label: 'Mã học viên',            defaultVisible: true,  locked: true },
  { key: 'full_name',              label: 'Họ và tên',              defaultVisible: true,  locked: true },
  // Profile columns hidden by default on Care tab so care columns appear immediately
  { key: 'program_type',           label: 'Chương trình',          defaultVisible: false },
  { key: 'cs_staff_code',          label: 'CVHT phụ trách',         defaultVisible: true },
  { key: 'paid_at',                label: 'Ngày nộp học phí',       defaultVisible: false },
  { key: 'sale_name',              label: 'Sale phụ trách',         defaultVisible: false },
  { key: 'student_source_status',  label: 'Trạng thái HV',          defaultVisible: false },
  { key: 'gender',                 label: 'Giới tính',              defaultVisible: false },
  { key: 'phone',                  label: 'Số điện thoại',          defaultVisible: false },
  { key: 'email',                  label: 'Email',                  defaultVisible: false },
  { key: 'learning_source',        label: 'Nguồn học',              defaultVisible: true },
  { key: 'package_name',           label: 'Gói học',                defaultVisible: true, programLabels: { KAIWA: 'Mã gói học' } },
  { key: 'jlpt_course_code',       label: 'Mã gói học',             defaultVisible: true, program: 'JLPT' },
  { key: 'level',                  label: 'Gói học',                defaultVisible: true, program: 'KAIWA' },
  { key: 'teacher_name',           label: 'Tên giáo viên',          defaultVisible: true },
  { key: 'class_code',             label: 'Mã lớp',                 defaultVisible: true },
  // Care & study report columns (visible by default)
  { key: 'study_report_url',       label: 'Báo cáo học tập',        defaultVisible: true },
  { key: 'exchange_info',          label: 'Nội dung chăm sóc học viên',  defaultVisible: true },
  { key: 'callback_note',          label: 'Lịch hẹn gọi',           defaultVisible: true },
  { key: 'hot_issue_note',         label: 'Điểm nóng',              defaultVisible: true },
  // Care milestone columns: Kaiwa 1,3,10,15,20,25,29,30,35,45,55,59,60,89,90; JLPT 1,15,25,30,35,40
  { key: 'care_session_1',         label: 'Trạng thái HV sau buổi 1', defaultVisible: true },
  { key: 'care_session_3',         label: 'Trạng thái HV sau buổi 3', defaultVisible: true,  program: 'KAIWA' },
  { key: 'care_session_10',        label: 'Trạng thái HV sau buổi 10', defaultVisible: true, program: 'KAIWA' },
  { key: 'care_session_15',        label: 'Trạng thái HV sau buổi 15', defaultVisible: true },
  { key: 'care_session_20',        label: 'Trạng thái HV sau buổi 20', defaultVisible: true, program: 'KAIWA' },
  { key: 'care_session_25',        label: 'Trạng thái HV sau buổi 25', defaultVisible: true },
  { key: 'care_session_29',        label: 'Trạng thái HV sau buổi 29', defaultVisible: true, program: 'KAIWA' },
  { key: 'care_session_30',        label: 'Trạng thái HV sau buổi 30', defaultVisible: true },
  { key: 'care_session_35',        label: 'Trạng thái HV sau buổi 35', defaultVisible: true },
  { key: 'care_session_40',        label: 'Trạng thái HV sau buổi 40', defaultVisible: true, program: 'JLPT' },
  { key: 'care_session_45',        label: 'Trạng thái HV sau buổi 45', defaultVisible: true, program: 'KAIWA' },
  { key: 'care_session_55',        label: 'Trạng thái HV sau buổi 55', defaultVisible: true, program: 'KAIWA' },
  { key: 'care_session_59',        label: 'Trạng thái HV sau buổi 59', defaultVisible: true, program: 'KAIWA' },
  { key: 'care_session_60',        label: 'Trạng thái HV sau buổi 60', defaultVisible: true, program: 'KAIWA' },
  { key: 'care_session_89',        label: 'Trạng thái HV sau buổi 89', defaultVisible: true, program: 'KAIWA' },
  { key: 'care_session_90',        label: 'Trạng thái HV sau buổi 90', defaultVisible: true, program: 'KAIWA' },
  // JLPT specialized columns
  { key: 'satisfaction_score_b18', label: 'Điểm hài lòng (B18)',    defaultVisible: true,  program: 'JLPT' },
  { key: 'exam_registration',      label: 'Tình trạng đăng ký thi', defaultVisible: true,  program: 'JLPT' },
  { key: 'exam_score',             label: 'Điểm thi thật',          defaultVisible: true,  program: 'JLPT' },
  { key: 'exam_status',            label: 'Tình trạng thi thật',   defaultVisible: true,  program: 'JLPT' },
  { key: 'exam_result',            label: 'Tình trạng thi',         defaultVisible: true,  program: 'JLPT' },
  ...Array.from({ length: 11 }, (_, index) => ({
    key: `test_score_l${index + 1}`, label: `Kiểm tra lần ${index + 1}`, defaultVisible: true, program: 'JLPT' as const,
  })),
  ...Array.from({ length: 3 }, (_, index) => ({
    key: `special_support_l${index + 1}`, label: `HT đặc biệt lần ${index + 1}`, defaultVisible: true, program: 'JLPT' as const,
  })),
  { key: 'renewal_note',           label: 'Tái tục',                defaultVisible: true,  program: 'JLPT' },
  { key: 'latest_class_code',      label: 'Mã lớp gần nhất',        defaultVisible: true,  program: 'JLPT' },
  // Dynamic care session columns are not configurable (milestone-driven)
  { key: 'post_course_care',       label: 'Chăm sóc sau kết thúc',  defaultVisible: true },
  { key: 'handed_over_at',         label: 'Ngày bàn giao',          defaultVisible: false, program: 'KAIWA' },
  { key: 'paid_month',             label: 'Tháng nộp học phí',      defaultVisible: true,  program: 'JLPT' },
  { key: 'account_created_at',     label: 'Ngày tạo tài khoản',     defaultVisible: false, program: 'KAIWA' },
];

export const HOME_QUICK_LINKS_COLUMNS: ColumnMeta[] = [
  { key: 'students',         label: 'Danh sách học viên',    defaultVisible: true },
  { key: 'classes',          label: 'Lớp học & điểm danh',   defaultVisible: true },
  { key: 'care',             label: 'Chăm sóc học viên',     defaultVisible: true },
  { key: 'enrollments',      label: 'Quản lý ghi danh',      defaultVisible: true },
  { key: 'reconciliation',   label: 'Đối soát điểm danh',    defaultVisible: true },
  { key: 'dashboard',        label: 'Báo cáo & thống kê',    defaultVisible: true },
  { key: 'omnichannel_chat', label: 'Hộp thư Đa kênh',       defaultVisible: false },
  { key: 'automation',       label: 'Kịch bản Tự động',      defaultVisible: false },
  { key: 'imports',          label: 'Nhập & Xuất Excel',     defaultVisible: false },
  { key: 'packages',         label: 'Gói học & Khóa học',    defaultVisible: false },
  { key: 'teachers',         label: 'Quản lý Giáo viên',     defaultVisible: false },
];

// ─── Registry map by scope ────────────────────────────────────────────────────
export const COLUMNS_BY_SCOPE: Record<PreferenceScope, ColumnMeta[]> = {
  'enrollments.quick':    ENROLLMENT_QUICK_COLUMNS,
  'enrollments.detailed': ENROLLMENT_DETAILED_COLUMNS,
  'enrollments.stats':    ENROLLMENT_STATS_COLUMNS,
  'students.tab1':        STUDENT_TAB1_COLUMNS,
  'students.tab2':        STUDENT_TAB2_COLUMNS,
  'home.quick_links':     HOME_QUICK_LINKS_COLUMNS,
};

export function isColumnInProgramScope(
  col: ColumnMeta,
  programFilter: ProgramColumnFilter = 'ALL'
): boolean {
  if (programFilter === 'ALL' || !col.program) return true;
  return col.program === programFilter;
}

export function getEffectiveDefaultVisible(
  col: ColumnMeta,
  programFilter: ProgramColumnFilter = 'ALL'
): boolean {
  if (col.locked) return true;
  if (!isColumnInProgramScope(col, programFilter)) return false;
  return col.defaultVisible;
}

/**
 * Merge saved delta (only changed keys) with column defaults.
 * Program availability takes precedence over display preferences.
 */
export function mergeVisibility(
  columns: ColumnMeta[],
  saved: Record<string, boolean>,
  programFilter: ProgramColumnFilter = 'ALL',
  overrides: Record<string, boolean> = {}
): Record<string, boolean> {
  const result: Record<string, boolean> = {};
  for (const col of columns) {
    if (!isColumnInProgramScope(col, programFilter)) {
      result[col.key] = false;
    } else if (col.locked) {
      result[col.key] = true;
    } else if (col.key in overrides) {
      result[col.key] = overrides[col.key];
    } else if (col.key in saved) {
      result[col.key] = saved[col.key];
    } else {
      result[col.key] = col.defaultVisible;
    }
  }
  return result;
}

/**
 * Compute the delta: only keys that differ from defaultVisible.
 * This is what we store on the backend (keeps JSON minimal).
 */
export function computeDelta(
  columns: ColumnMeta[],
  current: Record<string, boolean>
): Record<string, boolean> {
  const delta: Record<string, boolean> = {};
  for (const col of columns) {
    if (col.locked) continue;
    if (col.key in current && current[col.key] !== col.defaultVisible) {
      delta[col.key] = current[col.key];
    }
  }
  return delta;
}
