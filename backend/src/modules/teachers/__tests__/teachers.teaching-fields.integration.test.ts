import express from 'express';
import request from 'supertest';
import { prisma } from '../../../prisma/client';
import { teachersRouter } from '../teachers.routes';

jest.mock('../../../prisma/client', () => ({
  prisma: {
    teacher: {
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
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

const teachingFields = {
  teaching_program: 'KAIWA_AND_JLPT',
  teaching_level: 'Kaiwa 3 + JLPT N2',
} as const;

describe('Teacher teaching profile fields', () => {
  it('validates, trims and persists the fields when creating a profile', async () => {
    const record = { id: 3, name: 'Test Teacher', ...teachingFields };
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
  });

  it('allows clearing both fields and keeps omitted fields out of an update', async () => {
    const record = { id: 3, name: 'Test Teacher', ...teachingFields };
    jest.mocked(prisma.teacher.findUnique).mockResolvedValue(record as never);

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
