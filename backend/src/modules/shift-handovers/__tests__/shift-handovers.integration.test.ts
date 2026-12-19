import express from 'express';
import { createHash } from 'node:crypto';
import ExcelJS from 'exceljs';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { env } from '../../../config/env';
import { errorMiddleware } from '../../../middlewares/error.middleware';
import { authenticate } from '../../../middlewares/auth.middleware';
import { prisma } from '../../../prisma/client';
import { careRouter } from '../../care/care.routes';
import { studentsRouter } from '../../students/students.routes';
import router from '../shift-handovers.routes';
import { sendScheduledHandovers, vietnamTime } from '../shift-handovers.service';

const isolated = /^\/handover_test_/.test(new URL(env.DATABASE_URL).pathname);
const suite = isolated ? describe : describe.skip;

suite('Shift handovers API', () => {
  const app = express();
  app.use(express.json());
  app.get('/existing-staff-endpoint', authenticate, (_req, res) => res.sendStatus(200));
  app.use('/shift-handovers', router);
  app.use('/students', studentsRouter);
  app.use(careRouter);
  app.use(errorMiddleware);
  const api = request(app);
  const date = '2026-01-21';
  const nextDate = '2026-01-22';
  const tokens: Record<string, string> = {};
  const users: Record<string, number> = {};

  beforeAll(async () => {
    expect(isolated).toBe(true);
    for (const [key, role] of Object.entries({ admin: 'ADMIN', cs: 'CS', other: 'CS', ctv: 'CTV', otherCtv: 'CTV', teacher: 'TEACHER' })) {
      const user = await prisma.user.create({ data: {
        email: key + '@handover.test', code: key === 'cs' ? 'CVHT01' : null,
        name: key, roles: [role], password_hash: 'test-only',
      } });
      users[key] = user.id;
      tokens[key] = 'Bearer ' + jwt.sign({ id: user.id }, env.JWT_SECRET);
    }
  });
  afterAll(() => prisma.$disconnect());

  const auth = (key: string) => ({ Authorization: tokens[key] });
  const draft = (issue: string, workDate = date) => api.post('/shift-handovers/items').set(auth('cs'))
    .send({ date: workDate, origin: 'DAY', issue });
  const list = (key: string, workDate = date) => api.get('/shift-handovers').query({ date: workDate }).set(auth(key));

  it('lets CTV read students across CVHT and rejects writes to students and reports', async () => {
    const records = [];
    for (const [key, program] of [['cs', 'KAIWA'], ['other', 'JLPT']]) {
      records.push(await prisma.student.create({
        data: {
          full_name: 'CTV read access ' + program,
          enrollments: { create: { cs_id: users[key], program_type: program, total_sessions: 10 } },
        },
        include: { enrollments: true },
      }));
    }
    for (const student of records) {
      const enrollment = student.enrollments[0];
      const result = await api.get('/students').set(auth('ctv'))
        .query({ search: 'CTV read access', program_type: enrollment.program_type, page: 1 }).expect(200);
      expect(result.body.data.map((row: { id: number }) => row.id)).toContain(student.id);
      expect(result.body.meta.total).toBe(1);
      const detail = await api.get('/students/' + student.id).set(auth('ctv')).expect(200);
      expect(detail.body.data.enrollments).toMatchObject([{ id: enrollment.id, cs_id: enrollment.cs_id }]);
      await api.patch('/students/' + student.id).set(auth('ctv')).send({ full_name: 'Denied' }).expect(403);
      await api.put('/enrollments/' + enrollment.id + '/care').set(auth('ctv')).send({ exchange_info: 'Denied' }).expect(403);
    }
    const jlpt = records[1];
    const report = await api.get('/students/jlpt-attendance-report').set(auth('ctv')).query({ student_id: jlpt.id }).expect(200);
    expect(report.body.data).toMatchObject([{ enrollment_id: jlpt.enrollments[0].id, is_readonly: true }]);
    await api.patch('/students/' + jlpt.id + '/jlpt-attendance-report').set(auth('ctv')).send({}).expect(403);
    await api.post('/students').set(auth('ctv')).send({}).expect(403);
    await api.delete('/students/' + jlpt.id).set(auth('ctv')).expect(403);
    await api.get('/milestones').set(auth('ctv')).expect(200);
    await api.post('/milestones').set(auth('ctv')).send({ session_number: 3 }).expect(403);
    await api.get('/care-tasks').set(auth('ctv')).expect(403);
  });

  it('saves and edits day drafts without a program and keeps enrollment lookup scoped', async () => {
    const workDate = '2030-01-21';
    const student = await prisma.student.create({
      data: { external_id: 'HV-BAN-GIAO', full_name: 'Học viên bàn giao' },
    });
    const [ownEnrollment, otherEnrollment] = await Promise.all([
      prisma.enrollment.create({ data: { student_id: student.id, cs_id: users.cs, program_type: 'JLPT', total_sessions: 10 } }),
      prisma.enrollment.create({ data: { student_id: student.id, cs_id: users.other, program_type: 'KAIWA', total_sessions: 10 } }),
    ]);
    const lookup = await api.get('/shift-handovers/enrollments').set(auth('cs')).query({ search: 'HV-BAN-GIAO' }).expect(200);
    expect(lookup.body.data).toMatchObject([{ id: ownEnrollment.id }]);

    const fields = { date: workDate, origin: 'DAY', subjectCode: student.external_id, issue: 'Theo dõi học viên' };
    await api.post('/shift-handovers/items').set(auth('cs')).send({ ...fields, enrollmentId: otherEnrollment.id }).expect(403);
    const unlinked = (await api.post('/shift-handovers/items').set(auth('cs')).send(fields).expect(201)).body.data;
    const linked = (await api.post('/shift-handovers/items').set(auth('cs'))
      .send({ ...fields, enrollmentId: ownEnrollment.id }).expect(201)).body.data;
    await api.patch('/shift-handovers/items/' + linked.id).set(auth('cs'))
      .send({ action: 'edit', version: linked.version, enrollmentId: ownEnrollment.id, issue: 'Đã sửa' }).expect(200);

    const { items } = (await list('cs', workDate).expect(200)).body.data;
    expect(items).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: unlinked.id, enrollment_id: null }),
      expect.objectContaining({ id: linked.id, enrollment_id: ownEnrollment.id, issue: 'Đã sửa' }),
    ]));
    for (const item of items) expect(item).not.toHaveProperty('program');
  });

  it('routes one ca, protects each role, retries sends and returns the whole shift', async () => {
    await list('teacher').expect(403);
    await api.get('/existing-staff-endpoint').set(auth('ctv')).expect(403);
    await api.get('/existing-staff-endpoint').set(auth('cs')).expect(200);
    const shift = await api.put('/shift-handovers/shifts/' + date).set(auth('admin'))
      .send({ ctvId: users.ctv, autoSendTime: '16:30', startTime: '18:00', endTime: '00:30' }).expect(200);
    expect(shift.body.data).toMatchObject({ auto_send_time: '16:30', start_time: '18:00', end_time: '00:30' });
    const item = (await draft('Kiểm tra lớp').expect(201)).body.data;
    expect((await list('ctv').expect(200)).body.data.items).toHaveLength(0);
    await api.post('/shift-handovers/send').set(auth('other')).send({ ids: [item.id] }).expect(403);
    for (const expected of [1, 0]) {
      const response = await api.post('/shift-handovers/send').set(auth('cs')).send({ ids: [item.id] }).expect(200);
      expect(response.body.data.sent).toBe(expected);
    }
    const sent = (await list('ctv').expect(200)).body.data.items[0];
    expect(sent).toMatchObject({ id: item.id, state: 'SENT', cvht_received: false });
    expect(sent).not.toHaveProperty('enrollment_id');
    expect((await list('otherCtv').expect(200)).body.data.items).toHaveLength(0);
    await api.patch('/shift-handovers/items/' + item.id).set(auth('otherCtv'))
      .send({ action: 'night_result', version: sent.version, situation: 'COMPLETE', nightNote: 'Đã kiểm tra' }).expect(403);
    const resultWithNote = (await api.patch('/shift-handovers/items/' + item.id).set(auth('ctv'))
      .send({ action: 'night_result', version: sent.version, situation: 'INCOMPLETE', nightNote: 'Đã kiểm tra' }).expect(200)).body.data;
    await api.patch('/shift-handovers/items/' + item.id).set(auth('ctv'))
      .send({ action: 'night_result', version: sent.version, situation: 'COMPLETE' }).expect(409);
    await api.patch('/shift-handovers/items/' + item.id).set(auth('ctv'))
      .send({ action: 'night_result', version: resultWithNote.version, situation: 'COMPLETE' }).expect(200);
    expect((await list('ctv').expect(200)).body.data.items[0])
      .toMatchObject({ id: item.id, situation: 'COMPLETE', night_note: 'Đã kiểm tra' });
    expect((await list('cs')).body.data.items[0]).toMatchObject({ id: item.id, situation: null, night_note: null });
    const night = (await api.post('/shift-handovers/items').set(auth('ctv')).send({
      date, origin: 'NIGHT', csId: users.other, issue: 'GV cần liên hệ', nightNote: 'Đã liên hệ giáo viên trong ca',
    }).expect(201)).body.data;
    expect((await list('other')).body.data.items).toHaveLength(0);
    expect((await api.post('/shift-handovers/shifts/' + date + '/close').set(auth('ctv')).expect(200)).body.data.returned).toBe(2);

    const returned = (await list('cs')).body.data.items[0];
    expect(returned).toMatchObject({ id: item.id, state: 'RETURNED', cvht_result: 'PENDING', situation: 'COMPLETE', night_note: 'Đã kiểm tra' });
    const readByCtv = async (id: number) => (await list('ctv').expect(200)).body.data.items
      .find((row: { id: number }) => row.id === id);
    expect(await readByCtv(item.id)).toMatchObject({ cvht_received: false });
    await api.patch('/shift-handovers/items/' + item.id).set(auth('ctv'))
      .send({ action: 'cvht_result', version: returned.version, result: 'IN_PROGRESS', handling: '', dueAt: null }).expect(403);
    await api.patch('/shift-handovers/items/' + item.id).set(auth('ctv'))
      .send({ action: 'night_result', version: returned.version, situation: 'INCOMPLETE' }).expect(409);
    const returnedNight = (await list('other')).body.data.items[0];
    expect(returnedNight).toMatchObject({
      id: night.id, cs_id: users.other, origin: 'NIGHT', state: 'RETURNED', cvht_result: 'PENDING',
      situation: 'INCOMPLETE', night_note: 'Đã liên hệ giáo viên trong ca',
    });
    await api.patch('/shift-handovers/items/' + night.id).set(auth('other'))
      .send({ action: 'cvht_result', version: returnedNight.version, result: 'IN_PROGRESS', handling: 'Đang theo dõi', dueAt: null }).expect(200);
    const receivedByCvht = await readByCtv(night.id);
    expect(receivedByCvht).toMatchObject({ cvht_received: true });
    expect(receivedByCvht).not.toHaveProperty('handling');
    expect(receivedByCvht).not.toHaveProperty('cvht_result');
    await api.patch('/shift-handovers/items/' + item.id).set(auth('cs'))
      .send({ action: 'request_info', version: sent.version, request: 'Thêm giờ kiểm tra' }).expect(409);
    const clarification = (await api.patch('/shift-handovers/items/' + item.id).set(auth('cs'))
      .send({ action: 'request_info', version: returned.version, request: 'Thêm giờ kiểm tra' }).expect(200)).body.data;
    expect(await readByCtv(item.id)).toMatchObject({ cvht_received: true });
    const supplemented = (await api.patch('/shift-handovers/items/' + item.id).set(auth('ctv'))
      .send({ action: 'return_info', version: clarification.version, situation: 'COMPLETE', nightNote: 'Đã kiểm tra lúc 20h' }).expect(200)).body.data;
    expect(await readByCtv(item.id)).toMatchObject({ cvht_received: true });
    await api.patch('/shift-handovers/items/' + item.id).set(auth('cs')).send({
      action: 'cvht_result', version: supplemented.version, result: 'DONE', handling: 'Đã xác nhận', dueAt: null,
    }).expect(200);
    expect(await prisma.auditLog.count({ where: { entity_type: 'ShiftHandover', entity_id: String(item.id) } })).toBeGreaterThan(4);
  });

  it('carries late work into the next configured shift and auto-sends once at Vietnam time', async () => {
    await api.put('/shift-handovers/shifts/' + nextDate).set(auth('admin'))
      .send({ ctvId: users.ctv, autoSendTime: '16:30' }).expect(200);
    const late = (await draft('Việc đến sau ca').expect(201)).body.data;
    const scheduled = (await draft('Việc gửi tự động', nextDate).expect(201)).body.data;
    await api.post('/shift-handovers/send').set(auth('cs')).send({ ids: [late.id] }).expect(200);
    expect(await sendScheduledHandovers(new Date(nextDate + 'T09:29:00Z'))).toBe(0);
    expect(await sendScheduledHandovers(new Date(nextDate + 'T09:30:00Z'))).toBe(1);
    expect(await sendScheduledHandovers(new Date(nextDate + 'T09:31:00Z'))).toBe(0);
    expect((await list('ctv', nextDate)).body.data.items.map((item: { id: number }) => item.id).sort()).toEqual([late.id, scheduled.id].sort());
  });

  it('imports without a program, detects legacy import keys and only imports open rows once', async () => {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet('Bàn giao ca ngày');
    sheet.addRow(['Ngày', 'ID HV', 'Tên HV', 'Vấn đề', 'CVHT', 'CTV', 'Tình trạng', 'Ghi chú chi tiết']);
    sheet.addRow([new Date(date), '', 'Lớp A', 'Còn vướng', 'CVHT 01', '', 'Chưa hoàn thành', 'Kiểm tra lại']);
    sheet.addRow([new Date(date), '', 'Lớp B', 'Đã xong', 'CVHT01', '', 'Hoàn thành']);
    sheet.addRow([new Date(date), '', 'Lớp C', 'Đã nhập từ trước', 'CVHT01', '', 'Chưa hoàn thành']);
    const oldKey = createHash('sha256').update(JSON.stringify([
      'JLPT', 'DAY', date, '', 'LỚP C', 'ĐÃ NHẬP TỪ TRƯỚC', users.cs,
    ])).digest('hex');
    const oldItem = await prisma.shiftHandover.create({ data: {
      import_key: oldKey, work_date: new Date(date), origin: 'DAY', state: 'RETURNED',
      cs_id: users.cs, created_by_id: users.admin, issue: 'Đã nhập từ trước', subject_name: 'Lớp C',
    } });
    await prisma.$executeRaw`UPDATE shift_handovers SET program = 'JLPT' WHERE id = ${oldItem.id}`;
    const buffer = Buffer.from(await book.xlsx.writeBuffer());
    const preview = await api.post('/shift-handovers/import/preview').set(auth('admin'))
      .attach('file', buffer, 'handover.xlsx').expect(200);
    expect(preview.body.data.map((row: { status: string }) => row.status)).toEqual(['REVIEW', 'CLOSED', 'EXISTS']);
    for (const expected of [1, 0]) {
      const confirmed = await api.post('/shift-handovers/import/confirm').set(auth('admin'))
        .field('selected', JSON.stringify([preview.body.data[0].key, preview.body.data[2].key]))
        .attach('file', buffer, 'handover.xlsx').expect(200);
      expect(confirmed.body.data).toEqual({ imported: expected, existing: 2 - expected });
    }
    expect(await prisma.shiftHandover.count({ where: { issue: 'Còn vướng', state: 'RETURNED' } })).toBe(1);
  });

  it('uses the recurring CTV configuration and lets CVHT delete scoped rows', async () => {
    const path = '/shift-handovers/settings';
    const settings = { ctvId: users.ctv, startTime: '18:00', endTime: '00:30' };
    await api.get(path).set(auth('cs')).expect(403);
    await api.put(path).set(auth('admin')).send({ ...settings, ctvId: users.cs }).expect(400);
    await api.put(path).set(auth('admin')).send(settings).expect(200);
    expect((await api.get(path).set(auth('admin')).expect(200)).body.data.settings).toEqual(settings);

    const today = vietnamTime().slice(0, 10);
    expect((await list('ctv', today).expect(200)).body.data.shift).toMatchObject({
      ctv_id: users.ctv, start_time: '18:00', end_time: '00:30', auto_send_time: '18:00',
    });
    const removable = (await draft('Bản nháp cần xóa', today).expect(201)).body.data;
    const remove = (key: string, version: number) => api.delete('/shift-handovers/items/' + removable.id)
      .set(auth(key)).send({ version });
    await remove('other', removable.version).expect(403);
    await remove('cs', removable.version + 1).expect(409);
    await remove('cs', removable.version).expect(200);
    expect(await prisma.shiftHandover.findUnique({ where: { id: removable.id } })).toBeNull();

    const tomorrow = new Date(new Date(today).getTime() + 86400000).toISOString().slice(0, 10);
    const expected = (await draft('Việc cho ca hằng ngày', tomorrow).expect(201)).body.data;
    expect(await sendScheduledHandovers(new Date(tomorrow + 'T10:59:00Z'))).toBe(0);
    expect(await sendScheduledHandovers(new Date(tomorrow + 'T11:00:00Z'))).toBeGreaterThan(0);
    const sent = (await list('ctv', tomorrow).expect(200)).body.data.items.find((row: {id: number}) => row.id === expected.id);
    expect(sent).toMatchObject({ state: 'SENT' });
    await api.delete('/shift-handovers/items/' + expected.id).set(auth('cs')).send({ version: sent.version }).expect(409);

    const returnedNight = (await prisma.shiftHandover.create({ data: {
      work_date: new Date(today + 'T00:00:00Z'), origin: 'NIGHT', state: 'RETURNED',
      returned_at: new Date(), shift_id: (await prisma.handoverShift.findUniqueOrThrow({ where: { work_date: new Date(today + 'T00:00:00Z') } })).id,
      cs_id: users.cs, created_by_id: users.ctv, issue: 'Dòng ca tối đã trả',
    } })).id;
    const returned = (await list('cs', today).expect(200)).body.data.items.find((row: { id: number }) => row.id === returnedNight);
    await api.delete('/shift-handovers/items/' + returnedNight).set(auth('cs')).send({ version: returned.version }).expect(200);
    expect(await prisma.shiftHandover.findUnique({ where: { id: returnedNight } })).toBeNull();
  });
});
