jest.mock('../../../prisma/client', () => ({ prisma: { $transaction: jest.fn(), jlptNormalizationTask: { findUnique: jest.fn() } } }));
jest.mock('../../classes/classes.scope', () => ({ getAccessibleClassIds: jest.fn() }));
jest.mock('../../attendance/attendance-lifecycle', () => ({ deriveAttendanceReconciliationState: jest.fn(), runAttendancePostCommit: jest.fn() }));
import { prisma } from '../../../prisma/client';
import { JlptWorkbookService } from '../jlpt-workbook.service';
const db = prisma as any;
const actor = { id: 1, roles: ['ADMIN'], email: 'admin@example.test' } as any;
const session = { id: 700, class_id: 7, session_number: 2, session_date: new Date('2026-10-13'), start_time: '18:30' };
function cell(overrides: any = {}) {
  return { block: { sheetName: 'NKHT N4', rowNumber: 2, classCode: 'N4VIP', studentName: 'Student' },
    classId: 7, enrollmentClassId: 70, externalId: 'HV001', sessionId: 700, sessionNumber: 2,
    currentAttendance: { teacher_status: 'ATTENDED', teacher_note: 'old' }, currentLearningRecord: null,
    mapping: { schedule: { date: '2026-10-13', startTime: '18:30', endTime: '20:30', address: 'M5' } },
    value: { session: { column: 7, sourceHeader: 'KT1' }, rawAttendance: null, teacherStatus: null, ambiguousAbsence: false,
      sourceNote: null, preparationRating: null, attitudeRating: null, homeworkCompleted: null, testCorrectAnswers: null, ...overrides } };
}
function setup(source = cell()) {
  const service = new JlptWorkbookService() as any;
  service.buildPreview = jest.fn().mockResolvedValue({ cells: [source], errors: [], warnings: [] });
  service.applyField = jest.fn().mockResolvedValue(null);
  service.runPostCommit = jest.fn().mockResolvedValue(undefined);
  const tx = {
    enrollmentClass: { findUnique: jest.fn().mockResolvedValue({ class_id: 7, status: 'ACTIVE', enrollment: { student: { external_id: 'HV001', deleted_at: null } } }) },
    classSession: { findUnique: jest.fn().mockResolvedValue(session) },
    attendance: { findUnique: jest.fn().mockResolvedValue(source.currentAttendance) },
    jlptLearningRecord: { findUnique: jest.fn().mockResolvedValue(null) },
    jlptNormalizationTask: { findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn().mockResolvedValue({ id: 50 }), update: jest.fn() },
    googleSheetSyncRunItem: { create: jest.fn().mockResolvedValue({ id: 30 }), update: jest.fn() }, auditLog: { create: jest.fn() },
  };
  db.$transaction.mockImplementation(async (callback: any) => callback(tx));
  return { service, tx };
}
async function preview(service: any) { return service.previewLegacySync(Buffer.from('fixture'), 2026); }
describe('Legacy NKHT selected-field synchronization', () => {
  beforeEach(() => jest.clearAllMocks());
  it('previews blank clears with KT ordinal/date/time provenance', async () => {
    const { service } = setup(); const result = await preview(service);
    expect(service.buildPreview).toHaveBeenCalledWith(expect.any(Buffer), 2026, true);
    expect(result.items).toHaveLength(6);
    expect(result.items[0]).toMatchObject({ action: 'UPDATE', sourceContext: { session_number: 2, source_header: 'KT1', date: '2026-10-13', start_time: '18:30' }, fieldDiffs: [{ before: 'ATTENDED', after: null }] });
  });
  it('applies only selected blank field and logs other fields skipped', async () => {
    const { service, tx } = setup(); const data = await preview(service);
    const result = await service.applyLegacySync(data, [data.items[0].itemKey], 1, 99);
    expect(service.applyField).toHaveBeenCalledTimes(1);
    expect(service.applyField).toHaveBeenCalledWith(tx, expect.any(Object), 'teacher_status', null, 1, 'JLPT_GOOGLE_SHEET_SYNC');
    expect(tx.googleSheetSyncRunItem.create).toHaveBeenCalledTimes(6); expect(result.updatedFields).toBe(1);
  });
  it('rejects empty or foreign selection before transaction', async () => {
    const { service } = setup(); const data = await preview(service);
    await expect(service.applyLegacySync(data, [], 1, 99)).rejects.toMatchObject({ status: 400 });
    await expect(service.applyLegacySync(data, ['foreign'], 1, 99)).rejects.toMatchObject({ status: 400 });
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it('does not write when session time changed after preview', async () => {
    const { service, tx } = setup(); const data = await preview(service);
    tx.classSession.findUnique.mockResolvedValue({ ...session, start_time: '20:30' });
    await expect(service.applyLegacySync(data, [data.items[0].itemKey], 1, 99)).rejects.toMatchObject({ status: 409 });
    expect(service.applyField).not.toHaveBeenCalled();
  });
  it('rejects changed Web field before writes', async () => {
    const { service, tx } = setup(); const data = await preview(service);
    tx.attendance.findUnique.mockResolvedValue({ teacher_status: 'ABSENT_APPROVED_A' } as any);
    await expect(service.applyLegacySync(data, [data.items[0].itemKey], 1, 99)).rejects.toMatchObject({ status: 409 });
    expect(service.applyField).not.toHaveBeenCalled();
  });
  it.each([['X', 'co phep'], ['0.5X', null]])('queues %s without changing teacher status', async (rawAttendance, sourceNote) => {
    const { service, tx } = setup(cell({ rawAttendance, ambiguousAbsence: true, sourceNote })); const data = await preview(service);
    expect(data.items[0]).toMatchObject({ action: 'CONFLICT', previewStatus: 'PENDING_REVIEW', defaultSelected: true,
      fieldDiffs: [{ field: 'teacher_status', sourceValue: rawAttendance, before: 'ATTENDED', after: 'ATTENDED' }] });
    const result = await service.applyLegacySync(data, [data.items[0].itemKey], 1, 99);
    expect(service.applyField).not.toHaveBeenCalled(); expect(result.taskCount).toBe(1);
    expect(tx.jlptNormalizationTask.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ raw_payload: expect.objectContaining({ raw_attendance: rawAttendance, expected_teacher_status: 'ATTENDED', session_number: 2 }), source_note: sourceNote }) }));
  });
  it('shows a teacher/CVHT difference separately from pending review', async () => {
    const source = cell({ rawAttendance: 'X', teacherStatus: 'ABSENT_UNAPPROVED_C' });
    Object.assign(source.currentAttendance, { cs_status: 'ATTENDED' });
    const { service } = setup(source);
    const data = await preview(service);
    expect(data.items[0]).toMatchObject({ action: 'UPDATE', previewStatus: 'CONFLICT',
      warnings: [expect.stringContaining('điểm danh CVHT trên Web là 1')],
      fieldDiffs: [{ sourceValue: 'X', before: 'ATTENDED', after: 'ABSENT_UNAPPROVED_C' }] });
  });
  it('does not reopen resolved task for identical source and approved status', async () => {
    const source = cell({ rawAttendance: 'X', ambiguousAbsence: true, sourceNote: 'note' }); source.currentAttendance.teacher_status = 'ABSENT_APPROVED_A';
    const { service, tx } = setup(source); const data = await preview(service); service.upsertPendingTask = jest.fn();
    const crypto = require('crypto');
    const fingerprint = crypto.createHash('sha256').update(JSON.stringify({ raw: 'X', note: 'note', classId: 7, enrollmentClassId: 70, sessionId: 700 })).digest('hex');
    tx.jlptNormalizationTask.findFirst.mockResolvedValue({ status: 'RESOLVED', raw_payload: { source_fingerprint: fingerprint }, resolution: { resolution_status: 'ABSENT_APPROVED_A' } } as any);
    await service.applyLegacySync(data, [data.items[0].itemKey], 1, 99); expect(service.upsertPendingTask).not.toHaveBeenCalled();
  });
  it('blocks duplicate destination keys rather than last-wins', async () => {
    const { service } = setup(); service.buildPreview.mockResolvedValue({ cells: [cell(), cell()], errors: [], warnings: [] }); const data = await preview(service);
    expect(data.errors).toHaveLength(0);
    expect(data.items.every((item: any) => item.action === 'INVALID' && !item._payload)).toBe(true);
    await expect(service.applyLegacySync(data, [data.items[0].itemKey], 1, 99)).rejects.toMatchObject({ status: 400 });
  });
  it('filters months without treating omitted cells as clears', async () => {
    const { service } = setup(); const data = await service.previewLegacySync(Buffer.from('fixture'), 2026, { months: [11] });
    expect(data.items).toHaveLength(0); expect(data.filteredOutCount).toBe(1);
  });
  it('rejects stale review tokens before applying approval', async () => {
    const { service, tx } = setup(); db.jlptNormalizationTask.findUnique.mockResolvedValue({ class_id: 7 });
    tx.jlptNormalizationTask.findUnique.mockResolvedValue({ id: 50, status: 'PENDING', issue_type: 'AMBIGUOUS_ABSENCE', raw_payload: { source_fingerprint: 'new' } } as any);
    await expect(service.resolveTask(50, { review_token: 'old', resolution_status: 'ABSENT_APPROVED_A' }, actor)).rejects.toMatchObject({ status: 409 });
    expect(service.applyField).not.toHaveBeenCalled();
  });
});

describe('Legacy approval outcome history', () => {
  function pending() {
    const { service, tx } = setup();
    const task = { id: 50, status: 'PENDING', issue_type: 'AMBIGUOUS_ABSENCE', class_id: 7, enrollment_class_id: 70,
      class_session_id: 700, sync_run_item_id: 30, source_note: 'note', raw_payload: { source_fingerprint: 'fingerprint',
        external_id: 'HV001', session_number: 2, date: '2026-10-13', start_time: '18:30', expected_teacher_status: 'ATTENDED', expected_teacher_note: 'old' } };
    db.jlptNormalizationTask.findUnique.mockResolvedValue(task);
    tx.jlptNormalizationTask.findUnique.mockResolvedValue(task);
    tx.jlptNormalizationTask.update.mockResolvedValue({ ...task, status: 'RESOLVED' });
    return { service, tx, token: service.reviewToken(task) };
  }
  it('writes approved A and links the actual decision to run history', async () => {
    const { service, tx, token } = pending();
    await service.resolveTask(50, { review_token: token, resolution_status: 'ABSENT_APPROVED_A' }, actor);
    expect(service.applyField).toHaveBeenCalledWith(tx, expect.any(Object), 'teacher_status', 'ABSENT_APPROVED_A', 1, 'JLPT_NORMALIZATION_RESOLVED');
    expect(tx.googleSheetSyncRunItem.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 30 }, data: expect.objectContaining({ status: 'APPLIED' }) }));
  });
  it('rejects with a real reason and never changes Attendance', async () => {
    const { service, tx, token } = pending();
    await service.rejectTask(50, 'Not confirmed', actor, token);
    expect(service.applyField).not.toHaveBeenCalled();
    expect(tx.jlptNormalizationTask.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'REJECTED', resolution: { reason: 'Not confirmed' } }) }));
  });
  it('refuses approval when the teacher note has changed', async () => {
    const { service, tx, token } = pending();
    tx.attendance.findUnique.mockResolvedValue({ teacher_status: 'ATTENDED', teacher_note: 'changed' });
    await expect(service.resolveTask(50, { review_token: token, resolution_status: 'ABSENT_APPROVED_A' }, actor)).rejects.toMatchObject({ status: 409 });
    expect(service.applyField).not.toHaveBeenCalled();
  });
});

describe('Partial legacy sync validation', () => {
  it('applies selected valid cells while preserving scoped mapping failures in history', async () => {
    const { service, tx } = setup();
    service.buildPreview.mockResolvedValue({ cells: [cell()], errors: ['other student missing'], blockingErrors: [], warnings: [], items: [{ item_id: 'row:bad', action: 'ERROR', row_number: 9, sheet_name: 'NKHT N4', class_code: 'BAD', student_name: 'Other', error: 'other student missing' }] });
    const result = await preview(service);
    expect(result.errors).toEqual([]);
    expect(result.items.filter((item: any) => item.action === 'INVALID')).toHaveLength(1);
    await service.applyLegacySync(result, [result.items[0].itemKey], 1, 99);
    expect(service.applyField).toHaveBeenCalledTimes(1);
    expect(tx.googleSheetSyncRunItem.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'FAILED', action: 'INVALID', student_name: 'Other' }) }));
  });
  it('blocks unsafe structural errors even when valid cells exist', async () => {
    const { service } = setup();
    service.buildPreview.mockResolvedValue({ cells: [cell()], errors: ['ambiguous identity'], blockingErrors: ['ambiguous identity'], warnings: [], items: [] });
    const result = await preview(service);
    expect(result.items.some((item: any) => item.sourceContext?.blocking === true)).toBe(true);
    await expect(service.applyLegacySync(result, [result.items[0].itemKey], 1, 99)).rejects.toMatchObject({ status: 409 });
    expect(service.applyField).not.toHaveBeenCalled();
  });
});

describe('Real parser partial-sync isolation', () => {
  it('keeps malformed source values out of write candidates without blocking another valid session', async () => {
    const ExcelJS = require('exceljs');
    const workbook = new ExcelJS.Workbook();
    const info = workbook.addWorksheet('Info');
    info.addRow(['Ma lop hoc', 'Ma hoc vien', 'Ho va ten']);
    const calendar = workbook.addWorksheet('2026 スケジュール');
    calendar.getRow(2).values = [null, null, null, null, null, '2026-10-10', '2026-10-13'];
    calendar.getRow(3).values = [null, 'N4_TEST', null, null, '18:30 - 20:30', 'N4_TEST-N4L1', 'N4_TEST-N4L2'];
    const nkht = workbook.addWorksheet('NKHT N4');
    nkht.addRow(['Index', 'Ma giao vien', 'Ma lop', 'Ho va ten', 'Tieu chi', 'Buoi 1', 'KT1']);
    nkht.addRow([null, 'GV1', 'N4_TEST', 'Student', 'Chuyen can', 'O', 'INVALID']);
    nkht.addRow([null, null, null, null, 'Chuan bi bai o nha', 'A', 'A']);
    nkht.addRow([null, null, null, null, 'Thai do hoc tap trong lop', 'A', 'A']);
    nkht.addRow([null, null, null, null, 'Diem bai tap ve nha', 'Co', 'Co']);
    nkht.addRow([null, null, null, null, 'Diem kiem tra', 0, 0]);
    nkht.addRow([null, null, null, null, 'Ghi chu']);
    db.class = { findMany: jest.fn().mockResolvedValue([{ id: 7, class_code: 'N4_TEST', program_type: 'JLPT',
      class_sessions: [{ ...session, id: 699, session_number: 1, session_date: new Date('2026-10-10') }, session],
      enrollment_classes: [{ id: 70, status: 'ACTIVE', enrollment: { student: { external_id: 'HV001', full_name: 'Student' } }, attendance: [], jlpt_learning_records: [] }] }]) };
    const result = await new JlptWorkbookService().previewLegacySync(Buffer.from(await workbook.xlsx.writeBuffer()), 2026);
    expect(result.errors).toEqual([]);
    expect(result.items.filter(item => item.action !== 'INVALID')).toHaveLength(6);
    expect(result.items.filter(item => item.action !== 'INVALID').every(item => item.sourceContext.session_number === 1)).toBe(true);
    expect(result.items.some(item => item.action === 'INVALID' && item.sourceContext.blocking === false)).toBe(true);

    nkht.getCell('F2').value = 'X';
    nkht.getCell('F7').value = 'Ghi chú tự do';
    const pending = await new JlptWorkbookService().previewLegacySync(Buffer.from(await workbook.xlsx.writeBuffer()), 2026);
    expect(pending.items.find(item => item.previewStatus === 'PENDING_REVIEW')).toMatchObject({
      sourceContext: { sheet: 'NKHT N4', value_row: 2, column: 6, source_note: 'Ghi chú tự do' },
      fieldDiffs: [{ field: 'teacher_status', before: null, sourceValue: 'X', after: null }],
    });
    expect(pending.items.find(item => item.fieldDiffs[0]?.field === 'homework_completed')).toMatchObject({
      sourceContext: { value_row: 5 }, fieldDiffs: [{ sourceValue: 'Co', after: true }],
    });
    nkht.getCell('F7').value = '[STATUS:ABSENT_APPROVED_A] Ghi chú đã duyệt';
    const markerInTeacherFile = await new JlptWorkbookService().previewLegacySync(Buffer.from(await workbook.xlsx.writeBuffer()), 2026);
    expect(markerInTeacherFile.items.find(item => item.previewStatus === 'PENDING_REVIEW')).toMatchObject({
      sourceContext: { raw_note: '[STATUS:ABSENT_APPROVED_A] Ghi chú đã duyệt', source_note: 'Ghi chú đã duyệt' },
      fieldDiffs: [{ sourceValue: 'X', after: null }],
    });

    nkht.getCell('F7').value = null;
    const absentWithoutNote = await new JlptWorkbookService().previewLegacySync(Buffer.from(await workbook.xlsx.writeBuffer()), 2026);
    expect(absentWithoutNote.items.find(item => item.fieldDiffs[0]?.field === 'teacher_status')).toMatchObject({
      action: 'CREATE', fieldDiffs: [{ sourceValue: 'X', after: 'ABSENT_UNAPPROVED_C' }],
    });

    nkht.getCell('F2').value = '0.5X';
    const halfAbsence = await new JlptWorkbookService().previewLegacySync(Buffer.from(await workbook.xlsx.writeBuffer()), 2026);
    expect(halfAbsence.items.find(item => item.previewStatus === 'PENDING_REVIEW')).toMatchObject({
      sourceContext: { raw_attendance: '0.5X', source_note: null, conversion: '0.5X → Chờ duyệt' },
      fieldDiffs: [{ sourceValue: '0.5X', after: null }],
    });
  });
});
