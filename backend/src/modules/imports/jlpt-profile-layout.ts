import type { Row } from 'exceljs';

function profileLayout(hasTeacherCode: boolean) {
  const offset = Number(hasTeacherCode);
  const testCount = hasTeacherCode ? 11 : 7;
  const afterTests = offset + testCount - 7;
  return {
    teacherCode: hasTeacherCode ? 23 : undefined,
    classCode: 23 + offset,
    className: 24 + offset,
    care: {
      exchange_info: 25 + offset,
      callback_note: 26 + offset,
      satisfaction_score_b18: 27 + offset,
      exam_score: 28 + offset,
      exam_status: 29 + offset,
      hot_issue_note: 30 + offset,
      post_course_care: 37 + offset,
      renewal_note: 48 + afterTests,
      latest_class_code: 49 + afterTests,
      paid_month: 50 + afterTests,
      exam_registration: 51 + afterTests,
      exam_result: 52 + afterTests,
    },
    milestones: { 1: 31 + offset, 15: 32 + offset, 25: 33 + offset, 30: 34 + offset, 35: 35 + offset, 40: 36 + offset },
    tests: { first: 38 + offset, count: testCount },
    support: { first: 45 + afterTests, count: 3 },
  };
}

export const LEGACY_JLPT_PROFILE_LAYOUT = profileLayout(false);
export const CURRENT_JLPT_PROFILE_LAYOUT = profileLayout(true);

export function detectJlptProfileLayout(header: Row) {
  const label = (column: number) => header.getCell(column).text.trim().toLowerCase()
    .normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/\s+/g, ' ');
  const teacherHeader = label(23);
  const current = teacherHeader === 'ma gv' || teacherHeader === 'ma giao vien'
    || (label(24) === 'ma lop' && label(25) === 'ten lop');
  return current ? CURRENT_JLPT_PROFILE_LAYOUT : LEGACY_JLPT_PROFILE_LAYOUT;
}
