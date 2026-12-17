import express from 'express';
import ExcelJS from 'exceljs';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { env } from '../../../config/env';
import { errorMiddleware } from '../../../middlewares/error.middleware';
import { authenticate } from '../../../middlewares/auth.middleware';
import { prisma } from '../../../prisma/client';
import router from '../shift-handovers.routes';
import { sendScheduledHandovers } from '../shift-handovers.service';

const isolated = /^\/handover_test_/.test(new URL(env.DATABASE_URL).pathname);
const suite = isolated ? describe : describe.skip;

suite('Shift handovers API', () => {
  const app = express();
  app.use(express.json());
  app.get('/existing-staff-endpoint', authenticate, (_req, res) => res.sendStatus(200));
  app.use('/shift-handovers', router);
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
    .send({ date: workDate, origin: 'DAY', program: 'KAIWA', issue });
  const list = (key: string, workDate = date) => api.get('/shift-handovers').query({ date: workDate }).set(auth(key));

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
    expect(sent).toMatchObject({ id: item.id, state: 'SENT' });
    expect(sent).not.toHaveProperty('enrollment_id');
    expect((await list('otherCtv').expect(200)).body.data.items).toHaveLength(0);
    await api.patch('/shift-handovers/items/' + item.id).set(auth('otherCtv'))
      .send({ action: 'night_result', version: sent.version, situation: 'COMPLETE', nightNote: 'Đã kiểm tra' }).expect(403);
    await api.patch('/shift-handovers/items/' + item.id).set(auth('ctv'))
      .send({ action: 'night_result', version: sent.version, situation: 'COMPLETE', nightNote: 'Đã kiểm tra' }).expect(200);
    expect((await list('cs')).body.data.items[0]).toMatchObject({ id: item.id, situation: null, night_note: null });
    const night = (await api.post('/shift-handovers/items').set(auth('ctv')).send({
      date, origin: 'NIGHT', program: 'JLPT', csId: users.other, issue: 'GV cần liên hệ',
    }).expect(201)).body.data;
    expect((await list('other')).body.data.items).toHaveLength(0);
    expect((await api.post('/shift-handovers/shifts/' + date + '/close').set(auth('ctv')).expect(200)).body.data.returned).toBe(2);

    const returned = (await list('cs')).body.data.items[0];
    expect(returned).toMatchObject({ id: item.id, state: 'RETURNED', cvht_result: 'PENDING', situation: 'COMPLETE' });
    expect((await list('other')).body.data.items[0]).toMatchObject({ id: night.id, situation: 'INCOMPLETE' });
    await api.patch('/shift-handovers/items/' + item.id).set(auth('cs'))
      .send({ action: 'request_info', version: sent.version, request: 'Thêm giờ kiểm tra' }).expect(409);
    const clarification = (await api.patch('/shift-handovers/items/' + item.id).set(auth('cs'))
      .send({ action: 'request_info', version: returned.version, request: 'Thêm giờ kiểm tra' }).expect(200)).body.data;
    const supplemented = (await api.patch('/shift-handovers/items/' + item.id).set(auth('ctv'))
      .send({ action: 'return_info', version: clarification.version, situation: 'COMPLETE', nightNote: 'Đã kiểm tra lúc 20h' }).expect(200)).body.data;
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

  it('previews the legacy format and imports only the selected open row once', async () => {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet('Bàn giao ca ngày');
    sheet.addRow(['Ngày', 'ID HV', 'Tên HV', 'Vấn đề', 'CVHT', 'CTV', 'Tình trạng', 'Ghi chú chi tiết']);
    sheet.addRow([new Date(date), '', 'Lớp A', 'Còn vướng', 'CVHT 01', '', 'Chưa hoàn thành', 'Kiểm tra lại']);
    sheet.addRow([new Date(date), '', 'Lớp B', 'Đã xong', 'CVHT01', '', 'Hoàn thành']);
    const buffer = Buffer.from(await book.xlsx.writeBuffer());
    const preview = await api.post('/shift-handovers/import/preview').set(auth('admin'))
      .field('program', 'KAIWA').attach('file', buffer, 'handover.xlsx').expect(200);
    expect(preview.body.data.map((row: { status: string }) => row.status)).toEqual(['REVIEW', 'CLOSED']);
    for (const expected of [1, 0]) {
      const confirmed = await api.post('/shift-handovers/import/confirm').set(auth('admin')).field('program', 'KAIWA')
        .field('selected', JSON.stringify([preview.body.data[0].key])).attach('file', buffer, 'handover.xlsx').expect(200);
      expect(confirmed.body.data.imported).toBe(expected);
    }
    expect(await prisma.shiftHandover.count({ where: { issue: 'Còn vướng', state: 'RETURNED' } })).toBe(1);
  });
});
