import request from 'supertest';
import { app } from '../../../app';
import { prisma } from '../../../prisma/client';
import { signTestToken } from '../../../shared/utils/test-helper';

describe('Classes API & Random ID / Model Type Integration Tests', () => {
  let adminToken: string;
  let adminId: number;
  const createdClassIds: number[] = [];

  beforeAll(async () => {
    const adminUser = await prisma.user.upsert({
      where: { email: 'admin_class_test@example.com' },
      update: {},
      create: {
        email: 'admin_class_test@example.com',
        name: 'Admin Class Test',
        password_hash: 'd',
        roles: ['ADMIN'],
      },
    });
    adminId = adminUser.id;
    adminToken = signTestToken(adminId, ['ADMIN']);
  });

  afterAll(async () => {
    if (createdClassIds.length > 0) {
      await prisma.class.deleteMany({ where: { id: { in: createdClassIds } } });
    }
    await prisma.user.deleteMany({ where: { id: adminId } });
    await prisma.$disconnect();
  });

  it('should create class with model_type 1:1 and custom class_code', async () => {
    const res = await request(app)
      .post('/api/v1/classes')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        class_name: 'Lớp 1 kèm 1 Test',
        class_code: 'TEST_11_CUSTOM',
        level: 'N5',
        model_type: '1:1',
      });

    expect(res.status).toBe(201);
    expect(res.body.data.id).toBeDefined();
    expect(res.body.data.class_name).toBe('Lớp 1 kèm 1 Test');
    expect(res.body.data.class_code).toBe('TEST_11_CUSTOM');
    expect(res.body.data.model_type).toBe('1:1');
    createdClassIds.push(res.body.data.id);
  });

  it('should automatically generate a compact class_code if class_code is omitted', async () => {
    const res = await request(app)
      .post('/api/v1/classes')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        class_name: 'Lớp Tự Sinh Mã 1:2',
        level: 'N4',
        model_type: '1:2',
      });

    expect(res.status).toBe(201);
    expect(res.body.data.id).toBeDefined();
    expect(res.body.data.class_code).toMatch(/^class_\d{4,}$/);
    expect(res.body.data.model_type).toBe('1:2');
    createdClassIds.push(res.body.data.id);
  });

  it('should support model_type 1:n and default attendance_source to LEARNING_SYSTEM', async () => {
    const res = await request(app)
      .post('/api/v1/classes')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        class_name: 'Lớp Nhóm 1:n Test',
        model_type: '1:n',
      });

    expect(res.status).toBe(201);
    expect(res.body.data.id).toBeDefined();
    expect(res.body.data.model_type).toBe('1:n');
    expect(res.body.data.attendance_source).toBe('LEARNING_SYSTEM');
    expect(res.body.data.class_code).toMatch(/^class_\d{4,}$/);
    createdClassIds.push(res.body.data.id);
  });

  it('should reject class creation if class_name is missing', async () => {
    const res = await request(app)
      .post('/api/v1/classes')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        model_type: '1:1',
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('should reject class creation if model_type is missing', async () => {
    const res = await request(app)
      .post('/api/v1/classes')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        class_name: 'Lớp thiếu model type',
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('saves the class program with its details and rejects both changes when a roster conflicts', async () => {
    const cls = await prisma.class.create({ data: {
      class_name: 'Lớp JLPT cần đổi chương trình', program_type: 'JLPT',
      model_type: 'ONE_TO_N', attendance_source: 'LEARNING_SYSTEM',
    } });
    createdClassIds.push(cls.id);
    const student = await prisma.student.create({ data: { full_name: 'Học viên kiểm thử chương trình lớp' } });
    const enrollment = await prisma.enrollment.create({ data: {
      student_id: student.id, cs_id: adminId, program_type: 'JLPT', total_sessions: 10,
    } });
    await prisma.enrollmentClass.create({ data: {
      class_id: cls.id, enrollment_id: enrollment.id, status: 'ACTIVE', sequence_no: 1,
    } });
    const update = (body: Record<string, string>) => request(app).patch(`/api/v1/classes/${cls.id}`)
      .set('Authorization', `Bearer ${adminToken}`).send(body);

    try {
      await update({ program_type: 'OTHER' }).expect(400);
      await update({ class_name: 'Tên lớp Kaiwa', program_type: 'KAIWA' }).expect(409);
      expect(await prisma.class.findUnique({ where: { id: cls.id } })).toMatchObject({
        class_name: cls.class_name, program_type: 'JLPT',
      });

      await prisma.enrollmentClass.deleteMany({ where: { enrollment_id: enrollment.id } });
      const updated = await update({ class_name: 'Tên lớp Kaiwa', program_type: 'KAIWA' }).expect(200);
      expect(updated.body.data).toMatchObject({ class_name: 'Tên lớp Kaiwa', program_type: 'KAIWA' });
      expect(await prisma.auditLog.findFirst({ where: {
        action: 'CLASS_PROGRAM_CHANGED', entity_type: 'Class', entity_id: String(cls.id),
      } })).toMatchObject({ before_data: expect.objectContaining({ program_type: 'JLPT' }),
        after_data: expect.objectContaining({ program_type: 'KAIWA', class_name: 'Tên lớp Kaiwa' }) });
    } finally {
      await prisma.auditLog.deleteMany({ where: { action: 'CLASS_PROGRAM_CHANGED', entity_type: 'Class', entity_id: String(cls.id) } });
      await prisma.enrollmentClass.deleteMany({ where: { enrollment_id: enrollment.id } });
      await prisma.enrollment.delete({ where: { id: enrollment.id } });
      await prisma.student.delete({ where: { id: student.id } });
    }
  });
});
