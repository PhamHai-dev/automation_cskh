import ExcelJS from 'exceljs';
import fs from 'fs';
import path from 'path';
import { parseAttendanceValue, parseJlptWorkbook } from '../jlpt-workbook.parser';
import { jlptCalendarDate, JlptExistingSession, parseJlptSchedule, resolveJlptSessionMappings } from '../jlpt-schedule.parser';

function fixture() {
  const workbook = new ExcelJS.Workbook();
  const info = workbook.addWorksheet('Info');
  info.getRow(46).values = ['Mã lớp học', 'Mã học viên (学籍番号)', 'Họ tên học viên\n(お名前)'];
  info.getRow(47).values = ['N4_TEST', 'HV001', 'Học viên A'];
  const calendar = workbook.addWorksheet('2026 スケジュール');
  calendar.getRow(2).values = ['Mã khoá', 'Mã lớp', 'Tổng số buổi', null, 'Thời gian học',
    new Date('2026-10-10T00:00:00Z'), '13/10/2026', '2026-10-15'];
  calendar.getRow(3).values = ['N4', 'N4_TEST ', 3, null, '18:30 - 20:30', 'N4_TEST -N4L1', 'N4_TEST-N4L2'];
  const nkht = workbook.addWorksheet('NKHT N4');
  nkht.addRow(['Index', 'Mã giáo viên', 'Mã lớp', 'Họ và tên', 'Tiêu chí', 'Buổi 1', 'KT1', 'Buổi 3']);
  nkht.addRow([null, 'GV001', 'N4_TEST', 'Học viên A', 'Chuyên cần', 'O', 'X']);
  nkht.addRow([null, null, null, null, 'Chuẩn bị bài ở nhà', 'A']);
  nkht.addRow([null, null, null, null, 'Thái độ học tập trong lớp', 'A']);
  nkht.addRow([null, null, null, null, 'Điểm bài tập về nhà', 'Có']);
  nkht.addRow([null, null, null, null, 'Điểm kiểm tra', 0]);
  nkht.addRow([null, null, null, null, 'Ghi chú']);
  return { workbook, info, calendar, nkht };
}
const existing: JlptExistingSession[] = [
  { id: 1, classCode: 'N4_TEST', sessionNumber: 1, date: '2026-10-10', startTime: '18:30:00' },
  { id: 2, classCode: 'N4_TEST', sessionNumber: 2, date: '2026-10-13', startTime: '18:30' },
];
const parse = async (workbook: ExcelJS.Workbook) => parseJlptWorkbook(Buffer.from(await workbook.xlsx.writeBuffer()));

describe('JLPT legacy schedule identity', () => {
  it('joins Info aliases and L2 to KT1 by date/time, not the header name', async () => {
    const { workbook } = fixture();
    const nkht = await parse(workbook);
    expect(nkht.errors).toEqual([]);
    expect(nkht.externalIds.get('n4_test::hoc vien a')).toBe('HV001');
    const calendar = parseJlptSchedule(workbook, 2026);
    expect(calendar.errors).toEqual([]);
    const mappings = resolveJlptSessionMappings(nkht.blocks, calendar, existing);
    expect(mappings[1]).toMatchObject({ action: 'MATCHED', sourceHeader: 'KT1', sessionNumber: 2,
      classSessionId: 2, schedule: { date: '2026-10-13', startTime: '18:30', address: 'G3' } });
    expect(mappings[2].action).toBe('SKIP_EMPTY_UNSCHEDULED');
    expect(nkht.blocks[0].values[1].teacherStatus).toBe('ABSENT_UNAPPROVED_C');
  });

  it('keeps class-wide D separate and does not shift the next lesson number', async () => {
    const { workbook, calendar } = fixture();
    calendar.getCell('G3').value = 'N4_TEST-D';
    calendar.getCell('H3').value = 'N4_TEST-N4L2';
    const schedule = parseJlptSchedule(workbook, 2026);
    expect(schedule.entries[1]).toMatchObject({ sessionNumber: null, classStatus: 'D' });
    const nkht = await parse(workbook);
    const mappings = resolveJlptSessionMappings(nkht.blocks, schedule, [existing[0], { ...existing[1], date: '2026-10-15' }]);
    expect(mappings[1]).toMatchObject({ action: 'MATCHED', schedule: { date: '2026-10-15' } });
  });

  it.each(['Có phép', 'không phép', 'Ốm', 'có việc'])('keeps X with note %s pending approval', (note) => {
    expect(parseAttendanceValue('X', note)).toMatchObject({ status: null, ambiguous: true, cleanNote: note });
  });

  it('rejects duplicate lesson marks instead of choosing the first date', async () => {
    const { workbook, calendar } = fixture();
    calendar.getCell('H3').value = 'N4_TEST-N4L2';
    const mappings = resolveJlptSessionMappings((await parse(workbook)).blocks, parseJlptSchedule(workbook, 2026), existing);
    expect(mappings[1]).toMatchObject({ action: 'ERROR', reason: expect.stringContaining('nhiều lần') });
  });

  it.each([
    ['missing', []],
    ['wrong time', [{ ...existing[1], startTime: '19:30' }]],
    ['duplicate', [existing[1], { ...existing[1], id: 3 }]],
    ['wrong ordinal', [{ ...existing[1], sessionNumber: 8 }]],
  ])('blocks %s Web sessions', async (_label, sessions) => {
    const { workbook } = fixture();
    const mappings = resolveJlptSessionMappings((await parse(workbook)).blocks, parseJlptSchedule(workbook, 2026), sessions as JlptExistingSession[]);
    expect(mappings[1].action).toBe('ERROR');
  });

  it('distinguishes two sessions on the same day by time', async () => {
    const { workbook, calendar } = fixture();
    calendar.getCell('G3').value = null;
    calendar.getRow(4).values = ['N4', 'N4_TEST', 3, null, '20:30 - 22:30', 'N4_TEST-N4L2'];
    const sessions = [existing[0], { ...existing[1], date: '2026-10-10', startTime: '20:30' }];
    const mappings = resolveJlptSessionMappings((await parse(workbook)).blocks, parseJlptSchedule(workbook, 2026), sessions);
    expect(mappings.slice(0, 2).map((item) => item.classSessionId)).toEqual([1, 2]);
  });

  it('does not ignore populated or existing unscheduled columns', async () => {
    const { workbook, nkht } = fixture();
    nkht.getCell('H6').value = 0;
    let parsed = await parse(workbook);
    expect(resolveJlptSessionMappings(parsed.blocks, parseJlptSchedule(workbook, 2026), existing)[2].action).toBe('ERROR');
    nkht.getCell('H6').value = null;
    parsed = await parse(workbook);
    expect(resolveJlptSessionMappings(parsed.blocks, parseJlptSchedule(workbook, 2026), [
      ...existing, { ...existing[1], id: 3, sessionNumber: 3 },
    ])[2].action).toBe('ERROR');
  });

  it.each(['25:00 - 26:00', '', '18:99'])('blocks invalid time %s', (time) => {
    const { workbook, calendar } = fixture();
    calendar.getCell('E3').value = time;
    expect(parseJlptSchedule(workbook, 2026).errors.length).toBeGreaterThan(0);
  });

  it('rejects wrong source year and never substitutes another year sheet', () => {
    const { workbook, calendar } = fixture();
    expect(parseJlptSchedule(workbook, 2025).entries).toEqual([]);
    expect(parseJlptSchedule(workbook, 2025).errors).toHaveLength(1);
    calendar.getCell('G2').value = '2025-10-13';
    expect(parseJlptSchedule(workbook, 2026).errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ address: 'G3', message: expect.stringContaining('năm') }),
    ]));
  });

  it('rejects invalid date and cross-class marks', () => {
    const { workbook, calendar } = fixture();
    calendar.getCell('F2').value = '31/02/2026';
    calendar.getCell('G3').value = 'OTHER-N4L2';
    expect(parseJlptSchedule(workbook, 2026).errors).toHaveLength(2);
  });

  it('reads cached formulas and rich text without treating objects as strings', async () => {
    const { workbook, calendar, info, nkht } = fixture();
    info.getCell('C46').value = { richText: [{ text: 'Họ tên học viên (お名前)' }] };
    info.getCell('B47').value = { formula: '"HV001"', result: 'HV001' };
    calendar.getCell('G3').value = { formula: '"N4_TEST-N4L2"', result: 'N4_TEST-N4L2' };
    nkht.getCell('F2').value = { richText: [{ text: 'O' }] };
    nkht.getCell('F5').value = { formula: 'TRUE()', result: true };
    const parsed = await parse(workbook);
    expect(parsed.errors).toEqual([]);
    expect(parsed.blocks[0].values[0]).toMatchObject({ teacherStatus: 'ATTENDED', homeworkCompleted: true });
    expect(parseJlptSchedule(workbook, 2026).entries[1].sessionNumber).toBe(2);
  });

  it('does not silently pick the last Info ID for duplicate names in one class', async () => {
    const { workbook, info } = fixture();
    info.getRow(48).values = ['N4_TEST', 'HV002', 'Học viên A'];
    info.getRow(49).values = ['N4_TEST', 'HV001', 'Học viên A'];
    const parsed = await parse(workbook);
    expect(parsed.externalIds.has('n4_test::hoc vien a')).toBe(false);
    expect(parsed.errors).toEqual(expect.arrayContaining([expect.stringContaining('nhiều mã học viên')]));
  });

  it('does not silently classify the combined NC sheet as N3', async () => {
    const { workbook } = fixture();
    const sheet = workbook.addWorksheet('NKHT N3&N4 NC');
    sheet.getRow(2).values = [null, null, 'NC_CLASS', 'Học viên B', 'Chuyên cần', 'O'];
    const parsed = await parse(workbook);
    expect(parsed.blocks).toHaveLength(1);
    expect(parsed.errors).toEqual(expect.arrayContaining([expect.stringContaining('N3&N4 NC')]));
  });

  it('rejects missing formula cache and Excel errors instead of clearing values', async () => {
    const { workbook, nkht } = fixture();
    nkht.getCell('F2').value = { formula: '"O"' };
    nkht.getCell('G7').value = { error: '#REF!' };
    const parsed = await parse(workbook);
    expect(parsed.errors).toEqual(expect.arrayContaining([
      expect.stringContaining('#UNCACHED_FORMULA!'), expect.stringContaining('#REF!'),
    ]));
    expect(parsed.blocks[0].values[0].attendancePopulated).toBe(true);
  });

  it('handles both Excel epochs and validates calendar dates', () => {
    expect(jlptCalendarDate(46308)).toBe('2026-10-13');
    expect(jlptCalendarDate(44846, true)).toBe('2026-10-13');
    expect(jlptCalendarDate('29/02/2026')).toBeNull();
    expect(jlptCalendarDate('29/02/2024')).toBe('2024-02-29');
  });

  it('reads the reference workbook without writing it or accessing a database', async () => {
    const file = path.resolve(__dirname, '../../../../../docs/data/import_data/giao_vien_JLPT.xlsx');
    const buffer = fs.readFileSync(file);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as any);
    const parsed = await parseJlptWorkbook(buffer);
    const schedule = parseJlptSchedule(workbook, 2026);
    expect(parsed.errors).toEqual([]);
    expect(schedule.errors).toEqual([]);
    expect(parsed.blocks).toHaveLength(11);
    expect(parsed.externalIds.size).toBeGreaterThanOrEqual(12);
    const lessons = schedule.entries.filter((entry) => entry.classCode === 'N4VIP110045');
    expect(lessons).toHaveLength(9);
    expect(lessons[1]).toMatchObject({ sessionNumber: 2, date: '2026-10-13', startTime: '18:30' });
    expect(lessons[7]).toMatchObject({ sessionNumber: 8, date: '2026-10-27' });
    // These are isolated test candidates, NOT evidence of actual sessions in the user's DB.
    const candidates = lessons.map((entry, index) => ({ id: index + 1, classCode: entry.classCode,
      sessionNumber: entry.sessionNumber!, date: entry.date, startTime: entry.startTime }));
    const mappings = resolveJlptSessionMappings(parsed.blocks, schedule, candidates);
    expect(mappings.filter((item) => item.action === 'MATCHED')).toHaveLength(99);
    expect(mappings.filter((item) => item.action === 'SKIP_EMPTY_UNSCHEDULED')).toHaveLength(286);
    expect(mappings.filter((item) => item.action === 'ERROR')).toEqual([]);
  });
});
