import type { SelectOption } from '../../../components/ui/Select';
import { normalizeProgramFilter } from '../../../lib/program-filter';
import { formatClassCode, getKaiwaClassCode } from '../../classes/types/classes.types';
import { isColumnInProgramScope, STUDENT_TAB1_COLUMNS, STUDENT_TAB2_COLUMNS } from '../../preferences/columns';
import type { Student, UpdateStudentDTO } from '../types/students.types';

export const studentEditTabs = [
  { value: 'profile', label: 'Học viên' },
  { value: 'course', label: 'Gói học & học phí' },
  { value: 'class', label: 'Lớp & lịch học' },
  { value: 'care', label: 'Chăm sóc' },
] as const;

export type StudentEditTab = typeof studentEditTabs[number]['value'];
type MetadataPatch = NonNullable<UpdateStudentDTO['program_metadata_patch']>;
type Field = {
  column: string;
  value?: string | number | null;
  type?: 'text' | 'date' | 'email' | 'number' | 'textarea';
  options?: SelectOption[];
  readOnly?: boolean;
  required?: boolean;
  min?: number;
  max?: number;
} & (
  | { key?: Exclude<keyof UpdateStudentDTO, 'program_metadata_patch'>; metadata?: never }
  | { key?: never; metadata: keyof MetadataPatch }
);

const dateValue = (value?: string | null) => value?.slice(0, 10) ?? '';
export const studentFieldValue = (field: Field) => String(field.value ?? '');
export const studentFieldKey = (field: Field) => field.metadata ?? field.key ?? field.column;
const genderOptions = [{ value: 'MALE', label: 'Nam' }, { value: 'FEMALE', label: 'Nữ' }, { value: 'OTHER', label: 'Khác' }];
const activeStateOptions = [{ value: 'Active', label: 'Active' }, { value: 'Deactive', label: 'Deactive' }];

function buildFields(student: Student, statuses: SelectOption[], kaiwaClassName?: string): Record<StudentEditTab, Field[]> {
  const enrollment = student.enrollments?.[0];
  const isJlpt = enrollment?.program_type === 'JLPT';
  const metadata = enrollment?.program_metadata;
  const cls = enrollment?.enrollment_classes?.[0]?.class;
  const teacher = cls?.class_teachers?.[0]?.teacher;
  const schedule = cls?.class_schedules?.[0];
  const classCode = cls?.class_code ? formatClassCode(cls.class_code, cls.id) : '';

  return {
    profile: [
      { column: 'external_id', value: student.external_id },
      { column: 'full_name', value: student.full_name, required: true },
      { column: 'gender', value: student.gender, options: genderOptions },
      { column: 'phone', value: student.phone },
      { column: 'email', value: student.email, type: 'email' },
      { column: 'birth_year', value: student.birth_year, type: 'number', min: 1900, max: 2100 },
      { column: 'occupation', value: student.occupation },
      { column: 'student_source_status', value: enrollment?.student_source_status },
      { column: 'learning_source', metadata: 'learning_source', value: metadata?.learning_source },
    ],
    course: [
      { column: 'package_name', key: 'package_code', value: enrollment?.package?.code },
      { column: 'jlpt_course_code', key: 'course_code', value: enrollment?.course_code },
      { column: 'level', value: enrollment?.level },
      { column: 'course_teacher_type', value: enrollment?.course_teacher_type },
      { column: 'course_content', value: enrollment?.course_content },
      { column: 'total_sessions', value: enrollment?.total_sessions, type: 'number', min: 1, required: true },
      { column: 'paid_at', value: dateValue(enrollment?.paid_at), type: 'date' },
      { column: 'tuition_fee', metadata: 'tuition_fee', value: metadata?.tuition_fee, type: 'number', min: 0 },
      { column: 'payment_status', value: enrollment?.payment_status },
      { column: 'sale_name', value: enrollment?.sale_name ?? enrollment?.sale?.name },
      { column: 'sales_note', value: enrollment?.sales_note, type: 'textarea' },
    ],
    class: [
      ...(isJlpt
        ? [{ column: 'class_name', value: cls?.class_name, readOnly: !cls, required: !!cls } as Field]
        : [{ column: 'class_name', metadata: 'kaiwa_class_name' as const, value: metadata?.kaiwa_class_name ?? cls?.class_name, type: 'textarea' as const }]),
      {
        column: 'class_code', readOnly: true,
        value: isJlpt ? classCode : getKaiwaClassCode(kaiwaClassName ?? metadata?.kaiwa_class_name) || classCode,
      },
      { column: 'teacher_name', metadata: 'sheet_teacher_name', value: metadata?.sheet_teacher_name ?? teacher?.name },
      { column: 'teacher_code', value: teacher?.code, readOnly: !cls },
      { column: 'class_model', value: enrollment?.class_model },
      ...(isJlpt
        ? [
            { column: 'status', metadata: 'active_state' as const, value: metadata?.active_state, options: activeStateOptions },
            { column: 'jlpt_enrollment_status', key: 'status' as const, value: enrollment?.status, options: statuses, required: true },
          ]
        : [{ column: 'status', value: enrollment?.status, options: statuses, required: true }]),
      { column: 'expected_start_date', metadata: 'expected_start_date', value: dateValue(metadata?.expected_start_date), type: 'date' },
      { column: 'start_date', value: dateValue(enrollment?.start_date), type: 'date' },
      { column: 'end_date', value: dateValue(enrollment?.end_date), type: 'date' },
      ...(cls ? [
        { column: 'start_time', value: schedule?.start_time },
        { column: 'schedule_pattern', value: schedule?.schedule_pattern, required: true },
      ] : []),
      {
        column: 'attended_prev', key: 'attended_previous_years',
        value: metadata?.attended_previous_years_raw ?? enrollment?.attended_previous_years,
        type: metadata?.attended_previous_years_raw != null ? 'text' : 'number',
        min: 0, readOnly: metadata?.attended_previous_years_raw != null,
      },
    ],
    care: [
      { column: 'exchange_info', value: enrollment?.exchange_info, type: 'textarea' },
      { column: 'callback_note', value: enrollment?.callback_note },
      { column: 'hot_issue_note', value: enrollment?.hot_issue_note },
      { column: 'post_course_care', value: enrollment?.post_course_care, type: 'textarea' },
      ...(!isJlpt ? [{ column: 'study_report_url', value: enrollment?.study_report_url }] : []),
      { column: 'handed_over_at', value: dateValue(enrollment?.handed_over_at), type: 'date' },
      { column: 'account_created_at', value: dateValue(enrollment?.account_created_at), type: 'date' },
    ],
  };
}

export function getStudentEditFields(student: Student, statuses: SelectOption[], kaiwaClassName?: string) {
  const program = normalizeProgramFilter(student.enrollments?.[0]?.program_type ?? null);
  const fields = buildFields(student, statuses, kaiwaClassName);
  const columns = [...STUDENT_TAB1_COLUMNS, ...STUDENT_TAB2_COLUMNS];
  return studentEditTabs.flatMap(({ value }) => fields[value].flatMap((field) => {
    const column = columns.find((entry) => entry.key === field.column);
    return column && isColumnInProgramScope(column, program)
      ? [{ field, tab: value, label: column.programLabels?.[program] ?? column.label }]
      : [];
  }));
}

export function getChangedStudentFields(fields: ReturnType<typeof getStudentEditFields>, draft: Record<string, string>) {
  return fields.filter(({ field }) => {
    const key = studentFieldKey(field);
    return !field.readOnly && key in draft && draft[key] !== studentFieldValue(field);
  });
}
