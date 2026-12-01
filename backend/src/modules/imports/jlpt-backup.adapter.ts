import ExcelJS from 'exceljs';
import { AppError } from '../../middlewares/error.middleware';
import { exportAttendanceValue, exportNoteValue, normalizeJlptText, valueToText } from './jlpt-workbook.parser';
import { jlptCalendarDate } from './jlpt-schedule.parser';
export type BackupScalar = string | number | boolean;
export interface JlptBackupClass {
  id: number; code: string; level: string; teacherCode: string;
  sessions: Array<{ id: number; number: number; date: string; start: string; end: string | null; type: string; title: string | null }>;
  students: Array<{ enrollmentClassId: number; externalId: string; name: string;
    attendance: Array<{ class_session_id: number; teacher_status: any; teacher_note: string | null }>;
    learning: Array<{ class_session_id: number; preparation_rating: string | null; attitude_rating: string | null; homework_completed: boolean | null; test_correct_answers: number | null }> }>;
}
export interface JlptBackupChange { range: string; before: BackupScalar; after: BackupScalar }
const quoted = (s: string) => `'${s.replace(/'/g, "''")}'`;
const fail = (message: string): never => { throw new AppError(400, message); };
function column(s: string): number { return [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0); }
function formula(c: ExcelJS.Cell): boolean { return Boolean(c.value && typeof c.value === 'object' && ('formula' in c.value || 'sharedFormula' in c.value)); }
function scalar(c: ExcelJS.Cell): BackupScalar {
  const v = c.value; return v == null ? '' : typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? v : valueToText(v) || '';
}
export function parseOwnedRanges(w: ExcelJS.Workbook, ranges: string[], year: number) {
  if (!Array.isArray(ranges) || !ranges.length || ranges.length > 100) fail('Cần cấu hình 1..100 vùng backup.');
  const cells = new Map<string, { sheet: string; row: number; col: number; address: string }>();
  for (const range of ranges) {
    const m = typeof range === 'string' && range.match(/^'((?:[^']|'')+)'!([A-Z]{1,3})([1-9]\d*):([A-Z]{1,3})([1-9]\d*)$/);
    if (!m) fail("Cần vùng A1 hữu hạn, ví dụ 'NKHT N4'!B2:AN67.");
    const [, raw, c1, r1, c2, r2] = m as RegExpMatchArray;
    const name = raw.replace(/''/g, "'"); const sheet = w.getWorksheet(name);
    if (!sheet || !(name === 'Info' || name === `${year} スケジュール` || /^NKHT N[2-5]$/.test(name))) fail(`Sheet không được phép ghi: ${name}`);
    const firstCol = column(c1), lastCol = column(c2), firstRow = Number(r1), lastRow = Number(r2);
    if (firstCol > lastCol || firstRow > lastRow || lastCol > sheet!.columnCount || lastRow > sheet!.rowCount) fail(`Vùng vượt layout mẫu: ${range}`);
    if (cells.size + (lastCol - firstCol + 1) * (lastRow - firstRow + 1) > 30000) fail('Vùng backup vượt 30000 ô.');
    for (let row = firstRow; row <= lastRow; row++) for (let col = firstCol; col <= lastCol; col++) {
      const cell = sheet!.getCell(row, col);
      // Formula and merged cells inside broad rectangles remain protected, not owned.
      if (formula(cell) || cell.isMerged) continue;
      const address = `${quoted(name)}!${cell.address}`; cells.set(address, { sheet: name, row, col, address });
    }
  }
  return [...cells.values()];
}
/** Pure plan: existing cells only; never adds rows, tabs, headers or metadata. */
export function planJlptTeacherBackup(w: ExcelJS.Workbook, classes: JlptBackupClass[], year: number, ranges: string[]) {
  const owned = new Set(parseOwnedRanges(w, ranges, year).map(c => c.address));
  const desired = new Map<string, BackupScalar>();
  const address = (s: ExcelJS.Worksheet, r: number, c: number) => `${quoted(s.name)}!${s.getCell(r, c).address}`;
  const writable = (s: ExcelJS.Worksheet, r: number, c: number) => owned.has(address(s, r, c));
  const set = (s: ExcelJS.Worksheet, r: number, c: number, v: BackupScalar | null | undefined) => {
    const key = address(s, r, c); if (!owned.has(key)) fail(`Ô chưa được duyệt hoặc chứa công thức/merge: ${key}`); desired.set(key, v ?? '');
  };
  const info = w.getWorksheet('Info'), calendar = w.getWorksheet(`${year} スケジュール`);
  if (!info || !calendar || !w.getWorksheet('Setting')) fail('Thiếu Info, lịch năm hoặc Setting mẫu giáo viên.');
  let infoHeader = 0;
  for (let r = 1; r <= Math.min(info!.rowCount, 200); r++) {
    if (normalizeJlptText(valueToText(info!.getCell(r, 1).value)).includes('ma lop')
      && normalizeJlptText(valueToText(info!.getCell(r, 2).value)).includes('ma hoc vien')
      && normalizeJlptText(valueToText(info!.getCell(r, 3).value)).includes('ho ten')) { infoHeader = r; break; }
  }
  if (!infoHeader) fail('Info không đúng mẫu GV: Mã lớp/Mã học viên/Họ tên.');
  const infoRows: number[] = [];
  for (let r = infoHeader + 1; r <= info!.rowCount; r++) {
    if ([1, 2, 3].some(c => valueToText(info!.getCell(r, c).value)) && ![1, 2, 3].every(c => writable(info!, r, c))) fail(`Info còn dữ liệu ngoài vùng backup tại dòng ${r}; cần mẫu đích sạch.`);
  }
  for (let r = infoHeader + 1; r <= info!.rowCount; r++) if ([1, 2, 3].every(c => writable(info!, r, c))) {
    infoRows.push(r); for (const c of [1, 2, 3]) set(info!, r, c, '');
  }
  const dates = new Map<string, number>();
  calendar!.getRow(2).eachCell((cell, col) => {
    const date = col > 5 ? jlptCalendarDate(cell.value, Boolean(w.properties.date1904)) : null;
    if (date && Number(date.slice(0, 4)) === year) { if (dates.has(date)) fail(`Ngày trùng: ${date}`); dates.set(date, col); }
  });
  const calendarRows: number[] = [];
  for (let r = 3; r <= calendar!.rowCount; r++) if (writable(calendar!, r, 2) && writable(calendar!, r, 5)) {
    calendarRows.push(r); set(calendar!, r, 2, ''); set(calendar!, r, 5, '');
    for (const c of dates.values()) if (writable(calendar!, r, c)) set(calendar!, r, c, '');
  }
  const mapping: Array<Record<string, unknown>> = [];
  const warnings = ['ID/nhãn buổi lưu trong hệ thống, không thêm sheet metadata. Luồng nhập lại chưa tự dùng mapping để khôi phục nhãn KT riêng; cần đối chiếu preview trong cả cùng hệ thống và hệ thống khác.'];
  const slots = new Map<string, number[]>();
  for (const level of ['N2', 'N3', 'N4', 'N5']) {
    const s = w.getWorksheet(`NKHT ${level}`); if (!s) continue; const rows: number[] = [];
    const maxColumn = s.columnCount;
    for (let r = 2; r <= s.rowCount - 5; r++) {
      if (normalizeJlptText(valueToText(s.getCell(r, 5).value)) !== 'chuyen can') continue;
      const labels = ['chuyen can', 'chuan bi bai o nha', 'thai do hoc tap', 'diem bai tap ve nha', 'diem kiem tra', 'ghi chu'];
      if (!labels.every((label, i) => normalizeJlptText(valueToText(s.getCell(r + i, 5).value)).startsWith(label))) fail(`Block thiếu 6 tiêu chí: ${s.name}/${r}`);
      if (![2, 3, 4].every(c => writable(s, r, c))) {
        if ([3, 4].some(c => valueToText(s.getCell(r, c).value))) fail(`${s.name}/${r} còn học viên ngoài vùng backup; cần mẫu sạch.`);
        continue;
      }
      rows.push(r); for (const c of [2, 3, 4]) set(s, r, c, '');
      for (let c = 6; c <= maxColumn; c++) if (valueToText(s.getCell(1, c).value)) {
        for (let i = 0; i < 6; i++) {
          if (writable(s, r + i, c)) set(s, r + i, c, '');
          else if (valueToText(s.getCell(r + i, c).value)) fail(`${s.name}!${s.getCell(r + i, c).address} còn dữ liệu ngoài vùng được duyệt.`);
        }
      }
    }
    slots.set(level, rows);
  }
  const identities = new Set<string>();
  for (const cls of classes) {
    if (!/^N[2-5]$/.test(cls.level) || !cls.code || !cls.sessions.length) fail(`Lớp thiếu level/mã/buổi: ${cls.code}`);
    const s = w.getWorksheet(`NKHT ${cls.level}`) || fail(`Thiếu NKHT ${cls.level}`);
    const numbers = new Set<number>(), times = new Map<string, typeof cls.sessions>();
    for (const session of cls.sessions) {
      if (!Number.isInteger(session.number) || session.number < 1 || numbers.has(session.number)) fail(`Trùng/sai buổi ${cls.code}/${session.number}`);
      numbers.add(session.number);
      if (!/^\d{2}:\d{2}$/.test(session.start) || (session.end !== null && !/^\d{2}:\d{2}$/.test(session.end))) fail(`Giờ buổi sai ${cls.code}/${session.number}`);
      const key = `${session.start}|${session.end || ''}`; times.set(key, [...(times.get(key) || []), session]);
    }
    for (const sessions of times.values()) {
      const row = calendarRows.shift() || fail('Vùng lịch không đủ dòng cho từng lớp/ca.');
      set(calendar!, row, 2, cls.code); set(calendar!, row, 5, `${sessions[0].start}${sessions[0].end ? ` - ${sessions[0].end}` : ''}`);
      const used = new Set<string>();
      for (const session of sessions) {
        const col = dates.get(session.date) || fail(`Lịch thiếu ngày ${session.date}`);
        if (used.has(session.date)) fail(`Hai buổi cùng lớp/ngày/ca không biểu diễn được: ${cls.code}/${session.date}`); used.add(session.date);
        set(calendar!, row, col, `${cls.code}-${cls.level}L${session.number}`);
        const header = valueToText(s.getCell(1, session.number + 5).value);
        if (!header) fail(`NKHT thiếu cột buổi ${cls.code}/${session.number}`);
        if ((session.type === 'TEST') !== /^KT/i.test(header!) || (session.type === 'TEST' && header !== session.title)) warnings.push(`${cls.code} buổi ${session.number}: nhãn Web ${session.title || session.type} khác header ${header}; giữ nhãn riêng trong hệ thống.`);
        mapping.push({ class_id: cls.id, class_code: cls.code, session_number: session.number, class_session_id: session.id, date: session.date, start_time: session.start, end_time: session.end, session_type: session.type, session_title: session.title, source_header: header, schedule_address: `${calendar!.name}!${calendar!.getCell(row, col).address}` });
      }
    }
    for (const student of cls.students) {
      const identity = `${normalizeJlptText(cls.code)}::${normalizeJlptText(student.name)}`;
      if (!student.externalId || identities.has(identity)) fail(`Thiếu mã hoặc trùng tên HV trong lớp ${cls.code}.`); identities.add(identity);
      const infoRow = infoRows.shift() || fail('Info không đủ dòng.');
      set(info!, infoRow, 1, cls.code); set(info!, infoRow, 2, student.externalId); set(info!, infoRow, 3, student.name);
      const row = slots.get(cls.level)?.shift() || fail(`NKHT ${cls.level} không đủ block.`);
      set(s, row, 2, cls.teacherCode); set(s, row, 3, cls.code); set(s, row, 4, student.name);
      for (const session of cls.sessions) {
        const a = student.attendance.find(a => a.class_session_id === session.id), l = student.learning.find(a => a.class_session_id === session.id);
        if (a?.teacher_note && /\[STATUS:/i.test(a.teacher_note)) fail(`Ghi chú Web chứa marker dành riêng tại ${cls.code}/${session.number}; cần kiểm tra trước backup.`);
        const values = [exportAttendanceValue(a?.teacher_status), l?.preparation_rating ?? null, l?.attitude_rating ?? null,
          l?.homework_completed == null ? null : l.homework_completed ? 'Có' : 'Không', l?.test_correct_answers ?? null, exportNoteValue(a?.teacher_status, a?.teacher_note)];
        values.forEach((v, i) => set(s, row + i, session.number + 5, v));
      }
      mapping.push({ enrollment_class_id: student.enrollmentClassId, external_id: student.externalId, class_id: cls.id, sheet: s.name, row });
    }
  }
  const dataCells: JlptBackupChange[] = [];
  for (const [range, after] of desired) {
    const split = range.lastIndexOf('!'), name = range.slice(1, split - 1).replace(/''/g, "'");
    dataCells.push({ range, before: scalar(w.getWorksheet(name)!.getCell(range.slice(split + 1))), after });
  }
  return { changes: dataCells.filter(c => c.before !== c.after), dataCells, mapping, warnings: [...new Set(warnings)] };
}
