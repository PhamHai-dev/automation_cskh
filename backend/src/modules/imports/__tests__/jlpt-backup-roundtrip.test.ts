jest.mock('../imports.service', () => ({ ImportsService: jest.fn() }));
jest.mock('../sheet-sync.service', () => ({ SheetSyncService: jest.fn() }));
jest.mock('../sheet-backup.service', () => ({ SheetBackupService: jest.fn() }));
jest.mock('../../../middlewares/auth.middleware', () => {
  const actual = jest.requireActual('../../../middlewares/auth.middleware');
  return { ...actual, authenticate: (req: any, res: any, next: any) => {
    const role = req.headers['x-test-role']; if (!role) return res.sendStatus(401);
    req.user = { id: 1, roles: [role] }; next();
  } };
});
﻿jest.mock('../../../prisma/client', () => ({ prisma: { $transaction: jest.fn() } }));
jest.mock('../../classes/classes.scope', () => ({ getAccessibleClassIds: jest.fn() }));
jest.mock('../../attendance/attendance-lifecycle', () => ({ deriveAttendanceReconciliationState: jest.fn(() => 'PENDING_CS'), runAttendancePostCommit: jest.fn() }));
import crypto from 'crypto';
import express from 'express';
import request from 'supertest';
import { importsRouter } from '../imports.routes';
import ExcelJS from 'exceljs';
import { prisma } from '../../../prisma/client';
import { JlptWorkbookService } from '../jlpt-workbook.service';
import { planJlptTeacherBackup, JlptBackupClass } from '../jlpt-backup.adapter';
import { jlptBackupConfigHash } from '../jlpt-backup-identity';
import { runAttendancePostCommit } from '../../attendance/attendance-lifecycle';
const actor = { id: 1, roles: ['ADMIN'] } as any;
const db = prisma as any;
const ranges = ["'Info'!A2:C2", "'2026 スケジュール'!B3:G4", "'NKHT N4'!B2:D7", "'NKHT N4'!F2:G7"];
async function fixture(status = 'ABSENT_APPROVED_A') {
  const w = new ExcelJS.Workbook();
  const info = w.addWorksheet('Info'); info.addRow(['Mã lớp học', 'Mã học viên', 'Họ tên']); info.getCell('C2').value = '';
  const calendar = w.addWorksheet('2026 スケジュール'); calendar.getCell('F2').value = new Date('2026-10-13'); calendar.getCell('G4').value = '';
  const s = w.addWorksheet('NKHT N4'); s.addRow(['Index', 'GV', 'Lớp', 'Tên', 'Tiêu chí', 'Buổi 1', 'KT1']);
  ['Chuyên cần', 'Chuẩn bị bài ở nhà', 'Thái độ học tập', 'Điểm bài tập về nhà', 'Điểm kiểm tra', 'Ghi chú'].forEach((v, i) => { s.getCell(i + 2, 5).value = v; }); s.getCell('G7').value = '';
  s.getCell('A2').value = { formula: '1+1', result: 2 }; w.addWorksheet('Setting').getCell('A1').value = 'unchanged';
  const c: JlptBackupClass = { id: 7, code: 'N4_TEST', level: 'N4', teacherCode: 'GV01', sessions: [
    { id: 70, number: 1, date: '2026-10-13', start: '08:00', end: '10:00', type: 'LESSON', title: null },
    { id: 71, number: 2, date: '2026-10-13', start: '18:30', end: '20:30', type: 'TEST', title: 'KT riêng lớp 7' }],
    students: [{ enrollmentClassId: 8, externalId: 'HV01', name: 'Student', attendance: [70, 71].map(id => ({ class_session_id: id, teacher_status: status, teacher_note: 'note' })),
      learning: [70, 71].map(id => ({ class_session_id: id, preparation_rating: 'A', attitude_rating: null, homework_completed: false, test_correct_answers: 0 })) }] };
  const plan = planJlptTeacherBackup(w, [c], 2026, ranges);
  for (const change of plan.changes) { const split = change.range.lastIndexOf('!'); w.getWorksheet(change.range.slice(1, split - 1))!.getCell(change.range.slice(split + 1)).value = change.after; }
  const bytes = Buffer.from(await w.xlsx.writeBuffer());
  const config = { id: 4, program_type: 'TEACHER_JLPT', backup_year: 2026, target_spreadsheet_url: 'https://docs.google.com/spreadsheets/d/isolated_target/edit', require_private_sheet: true };
  const layout: any = { initialized: true, class_ids: [7], owned_ranges: ranges, last_mapping: plan.mapping, last_file_hash: crypto.createHash('sha256').update(bytes).digest('hex') };
  layout.initialized_config_hash = jlptBackupConfigHash({ ...config, targetId: 'isolated_target' }, layout);
  const cls: any = { id: 7, class_code: c.code, program_type: 'JLPT', class_sessions: c.sessions.map(v => ({ id: v.id, class_id: 7, session_number: v.number, session_date: new Date(v.date), start_time: v.start, end_time: v.end, session_type: v.type, session_title: v.title })),
    enrollment_classes: [{ id: 8, class_id: 7, status: 'ACTIVE', enrollment: { student: { full_name: 'Student', external_id: 'HV01', deleted_at: null } }, attendance: [], jlpt_learning_records: [] }] };
  const attendance = new Map<number, any>(), learning = new Map<number, any>();
  const tx: any = { appSetting: { findMany: jest.fn().mockImplementation(async ({ where }: any) => where.value.equals === layout.last_file_hash ? [{ key: 'jlpt_backup_layout:4', value: layout }] : []) },
    programSheetBackupConfig: { findUnique: jest.fn().mockResolvedValue(config) }, class: { findMany: jest.fn().mockImplementation(async () => structuredClone([cls])) },
    importBatch: { create: jest.fn().mockResolvedValue({ id: 50 }), update: jest.fn() }, auditLog: { create: jest.fn() },
    attendance: { findUnique: jest.fn(async ({ where }: any) => attendance.get(where.enrollment_class_id_class_session_id.class_session_id) ?? null), upsert: jest.fn(async ({ where, create, update }: any) => { const id = where.enrollment_class_id_class_session_id.class_session_id; const saved = { id, ...(attendance.get(id) || create), ...update }; attendance.set(id, saved); return saved; }) },
    jlptLearningRecord: { findUnique: jest.fn(async ({ where }: any) => learning.get(where.enrollment_class_id_class_session_id.class_session_id) ?? null), upsert: jest.fn(async ({ where, create, update }: any) => { const id = where.enrollment_class_id_class_session_id.class_session_id; const saved = { id, ...(learning.get(id) || create), ...update }; learning.set(id, saved); return saved; }) } };
  db.$transaction.mockImplementation(async (cb: any) => cb(tx));
  return { bytes, config, layout, cls, tx, attendance, learning, w };
}
beforeEach(() => jest.clearAllMocks());
describe('Teacher template → trusted import roundtrip (real Excel/parser/services, isolated DB)', () => {
  it.each(['ATTENDED', 'ABSENT_APPROVED_A', 'LEAVE_B', 'ABSENT_UNAPPROVED_C', 'TEACHER_ABSENT_D', 'TECH_ERROR_E'])('restores %s, note, false/zero/null, custom KT and same-day sessions without metadata writes', async status => {
    const f = await fixture(status), service = new JlptWorkbookService();
    const p = await service.preview(f.bytes, 2026, actor);
    expect(p.errors).toEqual([]); expect(p.normalization_issues).toEqual([]); expect(p.can_confirm).toBe(true);
    const result = await service.confirm(f.bytes, 2026, p.preview_token, {}, {}, actor, 'local.xlsx');
    expect(result.updated_fields).toBe(10);
    for (const id of [70, 71]) { expect(f.attendance.get(id)).toMatchObject({ teacher_status: status, teacher_note: 'note' }); expect(f.learning.get(id)).toMatchObject({ preparation_rating: 'A', homework_completed: false, test_correct_answers: 0 }); expect(f.learning.get(id).attitude_rating ?? null).toBeNull(); }
    expect(f.cls.class_sessions[1].session_title).toBe('KT riêng lớp 7');
    expect(runAttendancePostCommit).toHaveBeenCalledWith(expect.objectContaining({ deliveryPolicy: 'NO_SEND' }));
    await expect(service.confirm(f.bytes, 2026, p.preview_token, {}, {}, actor, 'again.xlsx')).rejects.toMatchObject({ status: 409 });
  });
  it('does not trust a filename or modified binary to bypass KT header review', async () => {
    const f = await fixture(); f.tx.appSetting.findMany.mockResolvedValue([]);
    const p = await new JlptWorkbookService().preview(f.bytes, 2026, actor);
    expect(p.normalization_issues).toEqual(expect.arrayContaining([expect.objectContaining({ issue_type: 'SESSION_HEADER_MISMATCH' })]));
  });
  it.each(['config', 'session', 'identity', 'calendar', 'duplicate'])('rejects stale or ambiguous %s mapping', async kind => {
    const f = await fixture();
    if (kind === 'config') f.config.backup_year = 2027;
    if (kind === 'session') f.cls.class_sessions[1].session_title = 'changed';
    if (kind === 'identity') (f.layout.last_mapping.find((m: any) => m.enrollment_class_id) as any).external_id = 'other';
    if (kind === 'calendar') (f.layout.last_mapping.find((m: any) => m.class_session_id === 71) as any).end_time = '21:00';
    if (kind === 'duplicate') f.layout.last_mapping.push(f.layout.last_mapping.find((m: any) => m.class_session_id === 71));
    if (kind === 'config') await expect(new JlptWorkbookService().preview(f.bytes, 2026, actor)).rejects.toMatchObject({ status: 409 });
    else { const p = await new JlptWorkbookService().preview(f.bytes, 2026, actor); expect(p.can_confirm).toBe(false); expect(p.errors.join(' ')).toMatch(/mapping/); }
    expect(f.tx.importBatch.create).not.toHaveBeenCalled();
  });
  it('rejects target edits between preview and confirm before creating batch', async () => {
    const f = await fixture(), service = new JlptWorkbookService(), p = await service.preview(f.bytes, 2026, actor);
    f.cls.enrollment_classes[0].attendance.push({ class_session_id: 70, teacher_status: 'ATTENDED' });
    await expect(service.confirm(f.bytes, 2026, p.preview_token, {}, {}, actor, 'local.xlsx')).rejects.toMatchObject({ status: 409 });
    expect(f.tx.importBatch.create).not.toHaveBeenCalled(); expect(f.tx.attendance.upsert).not.toHaveBeenCalled();
  });
  it('rejects another actor and concurrent replay of one token', async () => {
    const f = await fixture(), service = new JlptWorkbookService(), p = await service.preview(f.bytes, 2026, actor);
    await expect(service.confirm(f.bytes, 2026, p.preview_token, {}, {}, { ...actor, id: 2 }, 'local.xlsx')).rejects.toMatchObject({ status: 409 });
    const results = await Promise.allSettled([service.confirm(f.bytes, 2026, p.preview_token, {}, {}, actor, 'a.xlsx'), service.confirm(f.bytes, 2026, p.preview_token, {}, {}, actor, 'b.xlsx')]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1); expect(f.tx.importBatch.create).toHaveBeenCalledTimes(1);
  });
});

const app = express(); app.use(express.json()); app.use('/imports', importsRouter);
app.use((error: any, _req: any, res: any, _next: any) => res.status(error.status || 500).json({ message: error.message }));
it('HTTP multipart preview → confirm runs real parser/service and rejects token replay', async () => {
  const f = await fixture();
  const p = await request(app).post('/imports/jlpt/preview').set('x-test-role', 'ADMIN').field('target_year', '2026').attach('file', f.bytes, 'local.xlsx').expect(200);
  expect(p.body.data.can_confirm).toBe(true);
  const confirm = () => request(app).post('/imports/jlpt/confirm').set('x-test-role', 'ADMIN').field('target_year', '2026').field('preview_token', p.body.data.preview_token).field('conflict_actions', '{}').field('normalization_resolutions', '{}').attach('file', f.bytes, 'local.xlsx');
  const result = await confirm().expect(200); expect(result.body.data.updated_fields).toBe(10);
  await confirm().expect(409); expect(f.tx.importBatch.create).toHaveBeenCalledTimes(1);
});
it.each(['CS', 'MANAGE', 'TEACHER'])('HTTP denies %s import before any DB access', async role => {
  const f = await fixture();
  await request(app).post('/imports/jlpt/preview').set('x-test-role', role).attach('file', f.bytes, 'local.xlsx').expect(403);
  expect(db.$transaction).not.toHaveBeenCalled();
});
it('ordinary upload keeps blank-as-keep and never uses unverified mapping', async () => {
  const f = await fixture('ATTENDED'); f.tx.appSetting.findMany.mockResolvedValue([]); f.cls.class_sessions[1].session_title = 'KT1';
  f.cls.enrollment_classes[0].jlpt_learning_records = [70, 71].map(id => ({ class_session_id: id, attitude_rating: 'B' }));
  const service = new JlptWorkbookService(), p = await service.preview(f.bytes, 2026, actor);
  expect(p.items.some(item => item.field === 'attitude_rating')).toBe(false);
  await service.confirm(f.bytes, 2026, p.preview_token, {}, {}, actor, 'ordinary.xlsx');
  expect(f.tx.jlptLearningRecord.upsert.mock.calls.every((args: any) => !Object.hasOwn(args[0].update, 'attitude_rating'))).toBe(true);
});
it('ordinary uploads require explicit decisions for a copied status marker and for 0.5X', async () => {
  const f = await fixture();
  f.cls.class_sessions[1].session_title = 'KT1';
  const sheet = f.w.getWorksheet('NKHT N4')!;
  sheet.getCell('G2').value = '0.5X';
  sheet.getCell('G7').value = null;
  const bytes = Buffer.from(await f.w.xlsx.writeBuffer());
  const service = new JlptWorkbookService();
  const p = await service.preview(bytes, 2026, actor);
  expect(p.can_confirm).toBe(false);
  expect(p.normalization_issues).toMatchObject([
    { issue_type: 'AMBIGUOUS_ABSENCE', raw_attendance: 'X', source_note: 'note' },
    { issue_type: 'AMBIGUOUS_ABSENCE', raw_attendance: '0.5X', source_note: null },
  ]);
  await expect(service.confirm(bytes, 2026, p.preview_token, {}, {}, actor, 'ordinary.xlsx')).rejects.toMatchObject({ status: 409 });
  expect(f.tx.attendance.upsert).not.toHaveBeenCalled();
  await service.confirm(bytes, 2026, p.preview_token, {}, {
    [p.normalization_issues[0].issue_id]: 'ABSENT_UNAPPROVED_C',
    [p.normalization_issues[1].issue_id]: 'ABSENT_APPROVED_A',
  }, actor, 'ordinary.xlsx');
  expect(f.attendance.get(70)).toMatchObject({ teacher_status: 'ABSENT_UNAPPROVED_C', teacher_note: 'note' });
  expect(f.attendance.get(71)).toMatchObject({ teacher_status: 'ABSENT_APPROVED_A' });
});
it('serialized local artifact retains formula, Setting and unowned cells', async () => {
  const f = await fixture(), restored = new ExcelJS.Workbook(); await restored.xlsx.load(f.bytes as any);
  expect(restored.getWorksheet('NKHT N4')!.getCell('A2').value).toEqual({ formula: '1+1', result: 2 });
  expect(restored.getWorksheet('Setting')!.getCell('A1').value).toBe('unchanged'); expect(restored.worksheets.map(s => s.name)).toEqual(f.w.worksheets.map(s => s.name));
});

it.each([false, true])('blank-as-keep also applies to exact trusted artifact: %s', async trusted => {
  const f = await fixture(trusted ? 'ABSENT_APPROVED_A' : 'ATTENDED');
  if (!trusted) { f.tx.appSetting.findMany.mockResolvedValue([]); f.cls.class_sessions[1].session_title = 'KT1'; }
  f.cls.enrollment_classes[0].jlpt_learning_records = [70, 71].map(id => ({ class_session_id: id, attitude_rating: 'B' }));
  const service = new JlptWorkbookService(), p = await service.preview(f.bytes, 2026, actor);
  expect(p.items.some(item => item.field === 'attitude_rating')).toBe(false);
  await service.confirm(f.bytes, 2026, p.preview_token, {}, {}, actor, 'upload.xlsx');
  expect(f.tx.jlptLearningRecord.upsert.mock.calls.every((args: any) => !Object.hasOwn(args[0].update, 'attitude_rating'))).toBe(true);
});
it.each(['date', 'start', 'end'])('ordinary confirm rejects changed session %s despite unchanged field preview', async field => {
  const f = await fixture('ATTENDED'); f.tx.appSetting.findMany.mockResolvedValue([]); f.cls.class_sessions[1].session_title = 'KT1';
  const service = new JlptWorkbookService(), p = await service.preview(f.bytes, 2026, actor);
  if (field === 'date') f.cls.class_sessions[0].session_date = new Date('2026-10-14');
  if (field === 'start') f.cls.class_sessions[0].start_time = '09:00';
  if (field === 'end') f.cls.class_sessions[0].end_time = '11:00';
  await expect(service.confirm(f.bytes, 2026, p.preview_token, {}, {}, actor, 'upload.xlsx')).rejects.toMatchObject({ status: 409 });
  expect(f.tx.importBatch.create).not.toHaveBeenCalled();
});
it.each(['null', 'entry', 'checksum', 'missing_config', 'target'])('fails closed for malformed or ambiguous trusted record: %s', async kind => {
  const f = await fixture();
  if (kind === 'null') f.tx.appSetting.findMany.mockResolvedValue([{ key: 'jlpt_backup_layout:4', value: null }]);
  if (kind === 'entry') f.layout.last_mapping.push(null);
  if (kind === 'checksum') f.tx.appSetting.findMany.mockResolvedValue([1, 2].map(id => ({ key: `jlpt_backup_layout:${id}`, value: f.layout })));
  if (kind === 'missing_config') f.tx.programSheetBackupConfig.findUnique.mockResolvedValue(null);
  if (kind === 'target') f.config.target_spreadsheet_url = 'https://docs.google.com/spreadsheets/d/changed_target/edit';
  await expect(new JlptWorkbookService().preview(f.bytes, 2026, actor)).rejects.toMatchObject({ status: 409 });
  expect(f.tx.importBatch.create).not.toHaveBeenCalled();
});
it('HTTP stale Web data rejects confirm before any business write', async () => {
  const f = await fixture();
  const p = await request(app).post('/imports/jlpt/preview').set('x-test-role', 'ADMIN').field('target_year', '2026').attach('file', f.bytes, 'local.xlsx').expect(200);
  f.cls.class_sessions[0].start_time = '09:00';
  await request(app).post('/imports/jlpt/confirm').set('x-test-role', 'ADMIN').field('target_year', '2026').field('preview_token', p.body.data.preview_token).field('conflict_actions', '{}').field('normalization_resolutions', '{}').attach('file', f.bytes, 'local.xlsx').expect(409);
  expect(f.tx.importBatch.create).not.toHaveBeenCalled();
});
it('invalid conflict decisions cannot bypass preview', async () => {
  const f = await fixture(), service = new JlptWorkbookService(), p = await service.preview(f.bytes, 2026, actor);
  await expect(service.confirm(f.bytes, 2026, p.preview_token, { foreign: 'OVERWRITE' }, {}, actor, 'local.xlsx')).rejects.toMatchObject({ status: 400 });
  expect(f.tx.importBatch.create).not.toHaveBeenCalled();
});
it('trusted transferred enrollment skips empty sessions without historical attendance', async () => {
  const f = await fixture();
  f.cls.enrollment_classes[0].status = 'TRANSFERRED';
  for (let row = 2; row <= 7; row++) f.w.getWorksheet('NKHT N4')!.getCell(row, 7).value = null;
  const bytes = Buffer.from(await f.w.xlsx.writeBuffer());
  f.layout.last_file_hash = crypto.createHash('sha256').update(bytes).digest('hex');
  f.cls.enrollment_classes[0].attendance = [{ class_session_id: 70, deleted_at: null, teacher_status: null }];
  const p = await new JlptWorkbookService().preview(bytes, 2026, actor);
  expect(p.errors).toEqual([]); expect(p.can_confirm).toBe(true);
  expect(p.items.some(item => item.class_session_id === 71)).toBe(false);
});
it('trusted transferred enrollment still rejects populated sessions without historical attendance', async () => {
  const f = await fixture(); f.cls.enrollment_classes[0].status = 'TRANSFERRED';
  const p = await new JlptWorkbookService().preview(f.bytes, 2026, actor);
  expect(p.can_confirm).toBe(false); expect(p.errors.length).toBeGreaterThan(0);
});
