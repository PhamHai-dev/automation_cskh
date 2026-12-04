import ExcelJS from 'exceljs';
import path from 'path';
import { planJlptTeacherBackup, parseOwnedRanges, JlptBackupClass } from '../jlpt-backup.adapter';
import { parseJlptWorkbook } from '../jlpt-workbook.parser';
import { parseJlptSchedule } from '../jlpt-schedule.parser';
const ranges = ["'Info'!A47:C55", "'2026 スケジュール'!B3:B4", "'2026 スケジュール'!E3:E4", "'2026 スケジュール'!L3:AP4", "'NKHT N4'!B2:D7", "'NKHT N4'!F2:AN7"];
let source: ExcelJS.Workbook;
beforeAll(async () => { source = new ExcelJS.Workbook(); await source.xlsx.readFile(path.resolve(__dirname, '../../../../../docs/data/import_data/giao_vien_JLPT.xlsx')); });
async function fixture() {
  const w = new ExcelJS.Workbook();
  for (const sheet of source.worksheets) w.addWorksheet(sheet.name);
  const info = w.getWorksheet('Info')!;
  for (let c = 1; c <= 3; c++) info.getCell(46, c).value = source.getWorksheet('Info')!.getCell(46, c).value;
  info.getCell('C55').value = '';
  const nkht = w.getWorksheet('NKHT N4')!;
  for (let c = 1; c <= 40; c++) nkht.getCell(1, c).value = source.getWorksheet('NKHT N4')!.getCell(1, c).value;
  for (let r = 2; r <= 7; r++) {
    nkht.getCell(r, 5).value = source.getWorksheet('NKHT N4')!.getCell(r, 5).value;
    nkht.getCell(r, 1).value = source.getWorksheet('NKHT N4')!.getCell(r, 1).value;
  }
  const calendar = w.worksheets[1];
  for (let c = 12; c <= 42; c++) calendar.getCell(2, c).value = source.worksheets[1].getCell(2, c).value;
  calendar.getCell('AP4').value = ''; nkht.getCell('AN7').value = '';
  w.getWorksheet('Setting')!.getCell('A1').value = 'preserved';
  for (const c of parseOwnedRanges(w, ranges, 2026)) w.getWorksheet(c.sheet)!.getCell(c.row, c.col).value = null;
  return w;
}
function cls(status: any = 'ABSENT_APPROVED_A'): JlptBackupClass {
  return { id: 7, code: 'N4TEST', level: 'N4', teacherCode: 'GV1', sessions: [{ id: 70, number: 2, date: '2026-01-01', start: '18:30', end: '20:30', type: 'TEST', title: 'KT1' }],
    students: [{ enrollmentClassId: 8, externalId: 'HV01', name: 'Test Student', attendance: [{ class_session_id: 70, teacher_status: status, teacher_note: 'note' }],
      learning: [{ class_session_id: 70, preparation_rating: 'A', attitude_rating: null, homework_completed: false, test_correct_answers: 0 }] }] };
}
function apply(w: ExcelJS.Workbook, changes: any[]) {
  for (const c of changes) { const i = c.range.lastIndexOf('!'); w.getWorksheet(c.range.slice(1, i - 1))!.getCell(c.range.slice(i + 1)).value = c.after; }
}
describe('Teacher JLPT original-template adapter', () => {
  it.each(['ATTENDED', 'ABSENT_APPROVED_A', 'LEAVE_B', 'ABSENT_UNAPPROVED_C', 'TEACHER_ABSENT_D', 'TECH_ERROR_E'])('roundtrips %s/note/false/zero/null in real layout', async status => {
    const w = await fixture(), formula = w.getWorksheet('NKHT N4')!.getCell('A2').value, setting = JSON.stringify(w.getWorksheet('Setting')!.getSheetValues());
    apply(w, planJlptTeacherBackup(w, [cls(status)], 2026, ranges).changes);
    const parsed = await parseJlptWorkbook(Buffer.from(await w.xlsx.writeBuffer()), { readBackupStatusMarkers: true });
    const block = parsed.blocks.find(b => b.classCode === 'N4TEST')!;
    expect(parsed.externalIds.get('n4test::test student')).toBe('HV01');
    expect(block.values.find(v => v.session.sessionNumber === 2)).toMatchObject({ teacherStatus: status, sourceNote: 'note', ambiguousAbsence: false, homeworkCompleted: false, testCorrectAnswers: 0, attitudeRating: null });
    expect(w.getWorksheet('NKHT N4')!.getCell('A2').value).toEqual(formula); expect(JSON.stringify(w.getWorksheet('Setting')!.getSheetValues())).toBe(setting); expect(w.worksheets).toHaveLength(9);
  });
  it('keeps same-day different times and class-specific KT mapping', async () => {
    const w = await fixture(), c = cls(); c.sessions.push({ ...c.sessions[0], id: 71, number: 8, start: '08:00', end: '10:00', title: 'Custom test' });
    const p = planJlptTeacherBackup(w, [c], 2026, ranges); apply(w, p.changes);
    expect(parseJlptSchedule(w, 2026).entries.filter(e => e.classCode === c.code).map(e => [e.sessionNumber, e.startTime])).toEqual([[2, '18:30'], [8, '08:00']]);
    expect(p.mapping).toEqual(expect.arrayContaining([expect.objectContaining({ session_title: 'Custom test', source_header: 'KT2' })]));
  });
  it('fails before mutation outside ownership', async () => {
    const w = await fixture(), before = JSON.stringify(w.getWorksheet('NKHT N4')!.getSheetValues());
    expect(() => planJlptTeacherBackup(w, [cls()], 2026, ranges.filter(r => !r.includes('F2:AN7')))).toThrow();
    expect(JSON.stringify(w.getWorksheet('NKHT N4')!.getSheetValues())).toBe(before);
  });
  it('rejects Setting, unbounded ranges and duplicate day/time', async () => {
    const w = await fixture(); expect(() => parseOwnedRanges(w, ["'Setting'!A1:B2"], 2026)).toThrow(); expect(() => parseOwnedRanges(w, ["'Info'!A:C"], 2026)).toThrow();
    const c = cls(); c.sessions.push({ ...c.sessions[0], id: 71, number: 8 }); expect(() => planJlptTeacherBackup(w, [c], 2026, ranges)).toThrow();
  });
  it('protects formula and rejects duplicate identities', async () => {
    const w = await fixture(); w.getWorksheet('NKHT N4')!.getCell('G2').value = { formula: '1+1', result: 2 }; expect(() => planJlptTeacherBackup(w, [cls()], 2026, ranges)).toThrow();
    const w2 = await fixture(), c = cls(); c.students.push(c.students[0]); expect(() => planJlptTeacherBackup(w2, [c], 2026, ranges)).toThrow();
  });
});

it('rejects residual student data outside owned regions and reserved note markers', async () => {
  const w = await fixture(); w.getWorksheet('Info')!.getCell('A56').value = 'outside';
  expect(() => planJlptTeacherBackup(w, [cls()], 2026, ranges)).toThrow(/ngoài vùng/);
  const clean = await fixture(), c = cls(); c.students[0].attendance[0].teacher_note = '[STATUS:ATTENDED]';
  expect(() => planJlptTeacherBackup(clean, [c], 2026, ranges)).toThrow(/marker/);
});
