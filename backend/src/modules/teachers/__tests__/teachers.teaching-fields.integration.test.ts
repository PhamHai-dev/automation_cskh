import express from 'express';
import request from 'supertest';
import { prisma } from '../../../prisma/client';
import { errorMiddleware } from '../../../middlewares/error.middleware';
import { teachersRouter } from '../teachers.routes';

jest.mock('../../../prisma/client', () => ({
  prisma: {
    $transaction: jest.fn(),
    teacher: {
      create: jest.fn(),
      delete: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      update: jest.fn(),
    },
    classSession: { findFirst: jest.fn() },
    googleSheetSyncConfig: {
      findFirst: jest.fn(), findMany: jest.fn(), createMany: jest.fn(), updateMany: jest.fn(), deleteMany: jest.fn(),
    },
    auditLog: { create: jest.fn() },
  },
}));

jest.mock('../../../middlewares/auth.middleware', () => ({
  ...jest.requireActual('../../../middlewares/auth.middleware'),
  authenticate: (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const role = req.get('x-test-role');
    if (!role) return res.sendStatus(401);
    req.user = { id: 9, roles: [role] };
    next();
  },
}));

const app = express();
app.use(express.json());
app.use('/teachers', teachersRouter);
app.use(errorMiddleware);

const teachingFields = {
  teaching_program: 'KAIWA_AND_JLPT',
  teaching_level: 'Kaiwa 3 + JLPT N2',
} as const;

describe('Teacher teaching profile fields', () => {
  beforeEach(() => {
    jest.mocked(prisma.$transaction).mockImplementation(async callback => callback(prisma));
    jest.mocked(prisma.googleSheetSyncConfig.findMany).mockResolvedValue([]);
    jest.mocked(prisma.googleSheetSyncConfig.createMany).mockResolvedValue({ count: 2 });
  });

  it('validates, trims and persists the fields when creating a profile', async () => {
    const record = { id: 3, name: 'Test Teacher', code: 'GV3', active: true, ...teachingFields };
    jest.mocked(prisma.teacher.create).mockResolvedValueOnce(record as never);

    const res = await request(app).post('/teachers').set('x-test-role', 'ADMIN').send({
      code: 'GV3',
      name: record.name,
      ...teachingFields,
      teaching_level: '  Kaiwa 3 + JLPT N2  ',
    }).expect(201);

    expect(res.body.data).toMatchObject(teachingFields);
    expect(prisma.teacher.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ code: 'GV3', teacher_type: 'OTHER', ...teachingFields }),
    }));
    expect(prisma.googleSheetSyncConfig.createMany).toHaveBeenCalledWith({
      skipDuplicates: true,
      data: [
        expect.objectContaining({ code: 'TEACHER_ATTENDANCE_KAIWA_3', target_teacher_code: 'GV3', flow_type: 'TEACHER_ATTENDANCE', enabled: false }),
        expect.objectContaining({ code: 'TEACHER_ATTENDANCE_JLPT_3', target_teacher_code: 'GV3', flow_type: 'JLPT_LEARNING_LOG', enabled: false }),
      ],
    });
  });

  it('allows clearing both fields and keeps omitted fields out of an update', async () => {
    const record = { id: 3, name: 'Test Teacher', code: 'GV3', active: true, ...teachingFields };
    jest.mocked(prisma.teacher.findUnique).mockResolvedValue(record as never);
    jest.mocked(prisma.teacher.findUniqueOrThrow).mockResolvedValue(record as never);
    jest.mocked(prisma.teacher.update)
      .mockResolvedValueOnce({ ...record, teaching_program: null } as never)
      .mockResolvedValueOnce({ ...record, active: false } as never);

    await request(app).patch('/teachers/3').set('x-test-role', 'MANAGE')
      .send({ teaching_program: null, teaching_level: '  ' }).expect(200);
    await request(app).patch('/teachers/3').set('x-test-role', 'ADMIN')
      .send({ active: false }).expect(200);

    expect(prisma.teacher.update).toHaveBeenNthCalledWith(1, expect.objectContaining({
      data: { teaching_program: null, teaching_level: null },
    }));
    expect(prisma.teacher.update).toHaveBeenNthCalledWith(2, expect.objectContaining({
      data: { active: false },
    }));
    expect(prisma.googleSheetSyncConfig.createMany).not.toHaveBeenCalled();
  });

  it.each([{ teaching_program: 'OTHER' }, { teaching_level: 'x'.repeat(192) }])(
    'rejects invalid teaching fields',
    async (fields) => {
      await request(app).post('/teachers').set('x-test-role', 'ADMIN')
        .send({ name: 'Test Teacher', ...fields }).expect(400);
      expect(prisma.teacher.create).not.toHaveBeenCalled();
    },
  );

  it('restricts writes while allowing a teacher to read their own teaching fields', async () => {
    await request(app).patch('/teachers/3').send(teachingFields).expect(401);
    await request(app).patch('/teachers/3').set('x-test-role', 'CS')
      .send(teachingFields).expect(403);
    await request(app).patch('/teachers/me').set('x-test-role', 'TEACHER')
      .send(teachingFields).expect(400);
    expect(prisma.teacher.update).not.toHaveBeenCalled();

    jest.mocked(prisma.teacher.findUnique).mockResolvedValueOnce({ id: 3, ...teachingFields } as never);
    const res = await request(app).get('/teachers/me').set('x-test-role', 'TEACHER').expect(200);
    expect(res.body.data).toMatchObject(teachingFields);
    expect(prisma.teacher.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { user_id: 9 },
    }));
  });
});

describe('DELETE /teachers/:id', () => {
  const teacher = { id: 17, code: 'GV17', name: 'Test Teacher', user_id: null, _count: { class_teachers: 0 } };

  beforeEach(() => {
    jest.mocked(prisma.$transaction).mockImplementation(async (callback) => callback(prisma));
    jest.mocked(prisma.teacher.findUnique).mockResolvedValue(teacher as never);
    jest.mocked(prisma.classSession.findFirst).mockResolvedValue(null);
    jest.mocked(prisma.googleSheetSyncConfig.findFirst).mockResolvedValue(null);
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => jest.restoreAllMocks());

  it('requires an authenticated ADMIN and rejects malformed IDs before querying the database', async () => {
    await request(app).delete('/teachers/17').expect(401);
    for (const role of ['MANAGE', 'CS', 'TEACHER']) {
      await request(app).delete('/teachers/17').set('x-test-role', role).expect(403);
    }
    await request(app).delete('/teachers/17x').set('x-test-role', 'ADMIN').expect(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('deletes an unlinked profile and records the admin and profile in the same transaction', async () => {
    const res = await request(app).delete('/teachers/17').set('x-test-role', 'ADMIN').expect(204);
    expect(res.text).toBe('');
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
    expect(prisma.teacher.delete).toHaveBeenCalledWith({ where: { id: 17 } });
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: {
        user_id: 9,
        action: 'DELETE',
        entity_type: 'Teacher',
        entity_id: '17',
        before_data: { code: 'GV17', name: 'Test Teacher' },
      },
    });
  });

  it('returns 404 for a missing profile', async () => {
    jest.mocked(prisma.teacher.findUnique).mockResolvedValueOnce(null);
    await request(app).delete('/teachers/17').set('x-test-role', 'ADMIN').expect(404);
    expect(prisma.teacher.delete).not.toHaveBeenCalled();
  });

  it.each(['account', 'class', 'session', 'sync'])('preserves a profile with a %s reference', async (reference) => {
    if (reference === 'account') {
      jest.mocked(prisma.teacher.findUnique).mockResolvedValueOnce({ ...teacher, user_id: 5 } as never);
    } else if (reference === 'class') {
      jest.mocked(prisma.teacher.findUnique).mockResolvedValueOnce({
        ...teacher, _count: { class_teachers: 1 },
      } as never);
    } else if (reference === 'session') {
      jest.mocked(prisma.classSession.findFirst).mockResolvedValueOnce({ id: 12 } as never);
    } else {
      jest.mocked(prisma.googleSheetSyncConfig.findFirst).mockResolvedValueOnce({ id: 12 } as never);
    }

    await request(app).delete('/teachers/17').set('x-test-role', 'ADMIN').expect(409);
    expect(prisma.teacher.delete).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });
});
