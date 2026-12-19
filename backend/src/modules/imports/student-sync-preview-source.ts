import type { Worksheet } from 'exceljs';
import { extractCellValue, KAIWA_CARE_MILESTONE_COLUMNS } from './sheet-sync.parser';
import { detectJlptProfileLayout } from './jlpt-profile-layout';

type Column = string | number;
type SourceColumn = Column | readonly [Column, Column];
type PreviewSourceLayout = 'KAIWA' | 'JLPT' | 'KAIWA_CARE' | 'JLPT_CARE';

const SOURCE_COLUMNS: Record<PreviewSourceLayout, Record<string, SourceColumn>> = {
  KAIWA: {
    full_name: 'E', phone: 'G', email: 'H', paid_at: 'B', sale_name: 'C', student_source_status: 'D',
    package_code: 'K', course_content: 'I', course_teacher_type: 'L', level: 'M', total_sessions: 'N',
    class_model: 'O', cvht_code: 'S', status: 'V', teacher_code: 'AG', teacher_name: 'AF', sheet_teacher_name: 'AF',
    class_code: 'AH', kaiwa_class_name: 'AH', sales_note: 'P',
  },
  JLPT: {
    full_name: 'E', phone: 'G', email: 'H', paid_at: 'D', sale_name: 'B', student_source_status: 'C',
    package_code: 'J', class_model: 'I', tuition_fee: 'K', course_code: 'Q',
    cvht_code: 'P', status: 'S', active_state: 'O', sales_note: 'M',
  },
  KAIWA_CARE: {
    attended_previous_years: 'AI', study_report_url: 'AK', exchange_info: 'AL', callback_note: 'AM',
    hot_issue_note: 'AN', attended_previous_years_raw: 'AI', post_course_care: 'BD', handed_over_at: 'BF',
    account_created_at: 'BH',
  },
  JLPT_CARE: {},
};

function jlptColumn(header: ReturnType<Worksheet['getRow']>, careOnly: boolean, field: string): SourceColumn | undefined {
  const layout = detectJlptProfileLayout(header);
  if (!careOnly) {
    if (field === 'class_code') return layout.classCode;
    if (field === 'class_name') return layout.className;
    if (field === 'teacher_code') return layout.teacherCode;
    if (field === 'teacher_name' || field === 'sheet_teacher_name') return layout.teacherName;
    return SOURCE_COLUMNS.JLPT[field];
  }
  if (field === 'test_scores') return [layout.tests.first, layout.tests.first + layout.tests.count - 1];
  if (field === 'special_support') return [layout.support.first, layout.support.first + layout.support.count - 1];
  if (field.startsWith('care_log_')) return layout.milestones[Number(field.slice(9)) as keyof typeof layout.milestones];
  return layout.care[field as keyof typeof layout.care];
}

export function getStudentSyncPreviewSource(
  sheet: Worksheet | undefined,
  headerRow: number,
  row: number,
  layout: PreviewSourceLayout,
  field: string,
) {
  if (!sheet || row <= headerRow) return undefined;
  const header = sheet.getRow(headerRow);
  const column = layout === 'JLPT' || layout === 'JLPT_CARE'
    ? jlptColumn(header, layout === 'JLPT_CARE', field)
    : layout === 'KAIWA_CARE' && field.startsWith('care_log_')
    ? KAIWA_CARE_MILESTONE_COLUMNS.get(Number(field.slice(9)))
    : SOURCE_COLUMNS[layout][field];
  if (!column) return undefined;

  const [first, last] = typeof column === 'string' || typeof column === 'number' ? [column, column] : column;
  const firstHeader = header.getCell(first).text.trim();
  const lastHeader = header.getCell(last).text.trim();
  const dataRow = sheet.getRow(row);
  const firstCell = dataRow.getCell(first);
  const address = first === last ? firstCell.address : `${firstCell.address}:${dataRow.getCell(last).address}`;
  const sourceCell = {
    sheet: sheet.name,
    address,
    header: first === last ? firstHeader : [firstHeader, lastHeader].filter(Boolean).join(' đến '),
  };
  if (first !== last) return { sourceCell };

  const value = extractCellValue(firstCell.value);
  return { sourceCell, sourceValue: value instanceof Date ? value.toISOString().slice(0, 10) : value };
}
