import ExcelJS from 'exceljs';
import { jlptCellValue, normalizeJlptText, ParsedJlptStudentBlock, valueToText } from './jlpt-workbook.parser';

export interface JlptScheduleEntry {
  sheetName: string;
  address: string;
  classCode: string;
  sessionNumber: number | null;
  date: string;
  startTime: string;
  endTime: string | null;
  rawValue: string;
  classStatus: 'A' | 'C' | 'D' | 'E' | null;
}

export interface JlptScheduleIssue {
  sheetName: string;
  address?: string;
  classCode?: string;
  message: string;
}

export interface ParsedJlptSchedule {
  entries: JlptScheduleEntry[];
  errors: JlptScheduleIssue[];
}

/** Calendar dates, never rewritten to the configured year. */
export function jlptCalendarDate(raw: unknown, date1904 = false): string | null {
  const value = jlptCellValue(raw);
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  if (typeof value === 'number') {
    if (!Number.isInteger(value) || value < 1 || value > 100000) return null;
    return new Date(Date.UTC(date1904 ? 1904 : 1899, date1904 ? 0 : 11, date1904 ? 1 : 30) + value * 86400000).toISOString().slice(0, 10);
  }
  const text = valueToText(value);
  if (!text) return null;
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const local = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const parts = iso ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : local ? [Number(local[3]), Number(local[2]), Number(local[1])] : null;
  if (!parts) return null;
  const [year, month, day] = parts;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

function clock(raw: string): string | null {
  const match = raw.trim().match(/^(\d{1,2}):(\d{2})(?::00)?$/);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return null;
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

/** A class-level calendar mark is NOT student attendance. */
export function parseJlptSchedule(workbook: ExcelJS.Workbook, targetYear: number): ParsedJlptSchedule {
  const result: ParsedJlptSchedule = { entries: [], errors: [] };
  if (!Number.isInteger(targetYear) || targetYear < 2020 || targetYear > 2100) {
    result.errors.push({ sheetName: '', message: 'Năm đối chiếu không hợp lệ.' });
    return result;
  }
  const sheets = workbook.worksheets.filter((sheet) => sheet.name.trim() === `${targetYear} スケジュール`);
  if (sheets.length !== 1) {
    result.errors.push({ sheetName: '', message: `Không tìm thấy duy nhất sheet ${targetYear} スケジュール; không tự thay năm.` });
    return result;
  }
  const sheet = sheets[0];
  const dates = new Map<number, string>();
  sheet.getRow(2).eachCell((cell, column) => {
    if (column <= 5) return;
    const date = jlptCalendarDate(cell.value, Boolean(workbook.properties.date1904));
    if (date) dates.set(column, date);
    else if (/^\d{4}-\d|^\d{1,2}[/-]\d/.test(valueToText(cell.value) || '')) {
      result.errors.push({ sheetName: sheet.name, address: cell.address, message: 'Tiêu đề ngày không hợp lệ.' });
    }
  });
  if (!dates.size) result.errors.push({ sheetName: sheet.name, message: 'Không có cột ngày hợp lệ ở dòng 2.' });
  for (let row = 3; row <= sheet.rowCount; row += 1) {
    const classCode = valueToText(sheet.getCell(row, 2).value);
    for (const [column, date] of dates) {
      const cell = sheet.getCell(row, column);
      const rawValue = valueToText(cell.value);
      if (!rawValue) continue;
      const source = { sheetName: sheet.name, address: cell.address, ...(classCode ? { classCode } : {}) };
      const fail = (message: string) => result.errors.push({ ...source, message });
      if (!classCode) { fail('Có dữ liệu lịch nhưng thiếu mã lớp ở cột B.'); continue; }
      if (Number(date.slice(0, 4)) !== targetYear) { fail('Ngày nguồn không thuộc năm đối chiếu.'); continue; }
      const times = (valueToText(sheet.getCell(row, 5).value) || '').split(/\s*[-–—]\s*/);
      const startTime = clock(times[0]);
      const endTime = times.length === 2 ? clock(times[1]) : null;
      if (!startTime || times.length > 2 || (times.length === 2 && !endTime)) {
        fail('Thiếu hoặc sai giờ học ở cột E.'); continue;
      }
      // Split at the final separator so class codes may themselves contain '-'.
      const separator = rawValue.lastIndexOf('-');
      const markClass = rawValue.slice(0, separator).trim();
      const suffix = rawValue.slice(separator + 1).trim().toUpperCase();
      if (separator < 1 || normalizeJlptText(markClass) !== normalizeJlptText(classCode)) {
        fail('Mã lớp trong ô lịch không khớp dòng lớp.'); continue;
      }
      const lesson = suffix.match(/^[A-Z0-9]*L([1-9]\d*)$/);
      const classStatus = /^[ACDE]$/.test(suffix) ? suffix as JlptScheduleEntry['classStatus'] : null;
      if ((!lesson && !classStatus) || (lesson && !Number.isSafeInteger(Number(lesson[1])))) {
        fail('Không nhận diện được số buổi sau L hoặc ký hiệu nghỉ cấp lớp.'); continue;
      }
      result.entries.push({ ...source, classCode, date, startTime, endTime, rawValue,
        sessionNumber: lesson ? Number(lesson[1]) : null, classStatus });
    }
  }
  return result;
}

export interface JlptExistingSession {
  id: number;
  classCode: string;
  sessionNumber: number;
  date: string;
  startTime: string;
}

export interface JlptSessionMapping {
  sourceSheet: string;
  sourceRow: number;
  sourceColumn: number;
  classCode: string;
  studentName: string;
  sessionNumber: number;
  sourceHeader: string;
  schedule?: JlptScheduleEntry;
  classSessionId?: number;
  action: 'MATCHED' | 'SKIP_EMPTY_UNSCHEDULED' | 'ERROR';
  reason?: string;
}

/** Pure read-only resolver. Callers supply scoped existing sessions; never create them here. */
export function resolveJlptSessionMappings(
  blocks: ParsedJlptStudentBlock[], schedule: ParsedJlptSchedule, existing: JlptExistingSession[],
): JlptSessionMapping[] {
  return blocks.flatMap((block) => block.values.map((value): JlptSessionMapping => {
    const item = { sourceSheet: block.sheetName, sourceRow: block.rowNumber, sourceColumn: value.session.column,
      classCode: block.classCode, studentName: block.studentName, sessionNumber: value.session.sessionNumber,
      sourceHeader: value.session.sourceHeader };
    const key = normalizeJlptText(block.classCode);
    const error = (reason: string): JlptSessionMapping => ({ ...item, action: 'ERROR', reason });
    const issues = schedule.errors.filter((issue) => !issue.classCode || normalizeJlptText(issue.classCode) === key);
    if (issues.length) return error(issues.map((issue) => `${issue.address || issue.sheetName}: ${issue.message}`).join('; '));
    const candidates = schedule.entries.filter((entry) => normalizeJlptText(entry.classCode) === key
      && entry.sessionNumber === item.sessionNumber);
    const populated = value.attendancePopulated || value.notePopulated || value.preparationPopulated
      || value.attitudePopulated || value.homeworkPopulated || value.testPopulated;
    if (!candidates.length) {
      const hasExisting = existing.some((session) => normalizeJlptText(session.classCode) === key
        && session.sessionNumber === item.sessionNumber);
      return !populated && !hasExisting ? { ...item, action: 'SKIP_EMPTY_UNSCHEDULED' }
        : error('Không có ngày/giờ nguồn cho buổi; không ghép chỉ theo số thứ tự Web.');
    }
    if (candidates.length !== 1) return error('Số buổi xuất hiện nhiều lần trong lịch nguồn.');
    const source = candidates[0];
    const sourceAtTime = schedule.entries.filter((entry) => normalizeJlptText(entry.classCode) === key
      && entry.date === source.date && entry.startTime === source.startTime);
    if (sourceAtTime.length !== 1) return error('Nhiều ký hiệu lịch cùng lớp/ngày/giờ.');
    const matches = existing.filter((session) => normalizeJlptText(session.classCode) === key
      && session.date === source.date && clock(session.startTime) === source.startTime);
    if (matches.length !== 1) return { ...error(matches.length ? 'Nhiều ca Web cùng lớp/ngày/giờ.' : 'Không có ca Web đúng ngày/giờ; không tự tạo.'), schedule: source };
    if (matches[0].sessionNumber !== item.sessionNumber) {
      return { ...error('Số buổi Web khác số buổi nguồn; không tự đánh lại số.'), schedule: source };
    }
    return { ...item, schedule: source, classSessionId: matches[0].id, action: 'MATCHED' };
  }));
}
