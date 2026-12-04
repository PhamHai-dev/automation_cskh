import request from 'supertest';
import { randomUUID } from 'node:crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import ExcelJS from 'exceljs';
import { CareLogOutcome } from '@prisma/client';
import { app } from '../../../app';
import { prisma } from '../../../prisma/client';
import { signTestToken } from '../../../shared/utils/test-helper';
import { SheetSyncService } from '../sheet-sync.service';
import {
  extractCellValue,
  extractCvhtCode,
  inferCareLogOutcome,
  loadOptimizedWorkbook,
  normalizePhone,
  parseJlptSettingsSheet,
  parseJlptSheetRows,
  parseKaiwaSheetRows,
  parseSheetDate,
} from '../sheet-sync.parser';

describe('Google Sheet Sync & CVHT Scope Integration', () => {
  let adminToken: string;
  let cvht01Token: string;
  let cvht02Token: string;
  let cvht03Token: string;
  let adminId: number;
  let cvht01Id: number;
  let cvht02Id: number;
  let cvht03Id: number;

  let fixtureDir: string;
  let jlptPath: string;
  let kaiwaPath: string;

  beforeAll(async () => {
    fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edura-sheet-sync-'));
    jlptPath = path.join(fixtureDir, 'jlpt.xlsx');
    kaiwaPath = path.join(fixtureDir, 'kaiwa.xlsx');
    const jlptWorkbook = new ExcelJS.Workbook();
    const jlptSheet = jlptWorkbook.addWorksheet('Data JLPT_Inhouse');
    const settings = jlptWorkbook.addWorksheet('Setting');
    settings.getRow(2).values = [null, null, 'N5VIP16', null, 38];
    settings.getRow(3).values = [null, null, 'N4VIP16', null, 35];
    settings.getRow(4).values = [null, null, 'N3VIP110', null, 42];
    const kaiwaWorkbook = new ExcelJS.Workbook();
    const kaiwaSheet = kaiwaWorkbook.addWorksheet('Tổng');
    jlptSheet.getCell('A2').value = 'ID';
    kaiwaSheet.getCell('A2').value = 'ID';

    for (let index = 1; index <= 20; index++) {
      const cvhtCode = `CVHT0${(index - 1) % 3 + 1}`;
      const jlpt = jlptSheet.getRow(index + 2);
      jlpt.getCell(1).value = `SYNC_FIXTURE_JLPT_${index}`;
      jlpt.getCell(5).value = `JLPT Sample ${index}`;
      jlpt.getCell(7).value = '0900000001';
      jlpt.getCell(10).value = 'N4';
      jlpt.getCell(16).value = cvhtCode;
      jlpt.getCell(17).value = 'N4VIP16';
      jlpt.getCell(19).value = 'Đang học';

      const kaiwa = kaiwaSheet.getRow(index + 2);
      kaiwa.getCell(1).value = `SYNC_FIXTURE_KAIWA_${index}`;
      kaiwa.getCell(5).value = `Kaiwa Sample ${index}`;
      kaiwa.getCell(7).value = '0900000002';
      kaiwa.getCell(11).value = 'KAIWA_FIXTURE';
      kaiwa.getCell(14).value = 30;
      kaiwa.getCell(19).value = cvhtCode;
      kaiwa.getCell(22).value = 'Đang học';
    }
    await Promise.all([jlptWorkbook.xlsx.writeFile(jlptPath), kaiwaWorkbook.xlsx.writeFile(kaiwaPath)]);

    const adminUser = await prisma.user.upsert({
      where: { email: 'admin_sheet_sync_test@example.com' },
      update: { active: true, roles: ['ADMIN'] },
      create: {
        email: 'admin_sheet_sync_test@example.com',
        name: 'Admin Sheet Sync',
        password_hash: 'dummy',
        roles: ['ADMIN'],
        active: true,
      },
    });
    adminId = adminUser.id;
    adminToken = signTestToken(adminId, ['ADMIN']);

    // Ensure CVHT01, CVHT02, CVHT03 users exist
    const u1 = await prisma.user.upsert({
      where: { email: 'sheet-sync-cskh1@example.test' },
      update: { staff_code: 'CVHT91', active: true, roles: ['CS'] },
      create: {
        email: 'sheet-sync-cskh1@example.test',
        name: 'CVHT01 - CSKH 1',
        staff_code: 'CVHT91',
        password_hash: 'dummy',
        roles: ['CS'],
        active: true,
      },
    });
    cvht01Id = u1.id;
    cvht01Token = signTestToken(cvht01Id, ['CS']);

    const u2 = await prisma.user.upsert({
      where: { email: 'sheet-sync-cskh2@example.test' },
      update: { staff_code: 'CVHT92', active: true, roles: ['CS'] },
      create: {
        email: 'sheet-sync-cskh2@example.test',
        name: 'CVHT02 - CSKH 2',
        staff_code: 'CVHT92',
        password_hash: 'dummy',
        roles: ['CS'],
        active: true,
      },
    });
    cvht02Id = u2.id;
    cvht02Token = signTestToken(cvht02Id, ['CS']);

    const u3 = await prisma.user.upsert({
      where: { email: 'sheet-sync-cskh3@example.test' },
      update: { staff_code: 'CVHT93', active: true, roles: ['CS'] },
      create: {
        email: 'sheet-sync-cskh3@example.test',
        name: 'CVHT03 - CSKH 3',
        staff_code: 'CVHT93',
        password_hash: 'dummy',
        roles: ['CS'],
        active: true,
      },
    });
    cvht03Id = u3.id;
    cvht03Token = signTestToken(cvht03Id, ['CS']);
  });

  afterAll(async () => {
    if (jlptPath) fs.rmSync(jlptPath, { force: true });
    if (kaiwaPath) fs.rmSync(kaiwaPath, { force: true });
    if (fixtureDir) fs.rmdirSync(fixtureDir);
    await prisma.$disconnect();
  });

  describe('1. Formula Decoder & Phone/CareLog Parsers', () => {
    it('should decode IFERROR(__xludf.DUMMYFUNCTION(...), fallback) formulas accurately', () => {
      const strFormula = {
        formula: 'IFERROR(__xludf.DUMMYFUNCTION("""COMPUTED_VALUE"""),"Học viên mẫu")',
      };
      expect(extractCellValue(strFormula)).toBe('Học viên mẫu');

      const numFormula = {
        formula: 'IFERROR(__xludf.DUMMYFUNCTION("""COMPUTED_VALUE"""),9.00000001E8)',
      };
      expect(extractCellValue(numFormula)).toBe(900000001);

      const dateSerialFormula = {
        formula: 'IFERROR(__xludf.DUMMYFUNCTION("""COMPUTED_VALUE"""),44387.0)',
      };
      const parsedDate = parseSheetDate(dateSerialFormula);
      expect(parsedDate).toBeInstanceOf(Date);
      expect(parsedDate?.toISOString().slice(0, 10)).toBe('2021-07-10');

      const errorResultFormula = {
        formula: 'VLOOKUP(A3,Setting!C:E,3,False)',
        result: { error: '#N/A' },
      };
      expect(extractCellValue(errorResultFormula)).toBeNull();
    });

    it('should normalize Vietnamese and Japanese phone numbers missing leading zero', () => {
      expect(normalizePhone(900000001)).toBe('0900000001');
      expect(normalizePhone('961290497')).toBe('0961290497');
      expect(normalizePhone(7091972356)).toBe('07091972356');
      expect(normalizePhone(8041811792)).toBe('08041811792');
      expect(normalizePhone(0)).toBeNull();
    });

    it('should extract CVHT code from primary cell or fallback sales note', () => {
      expect(extractCvhtCode('CVHT01')).toBe('CVHT01');
      expect(extractCvhtCode('', 'Mã lớp: N4A110005-CVHT03')).toBe('CVHT03');
      expect(extractCvhtCode(null, 'N4A110005 CVHTO3')).toBe('CVHT03');
    });

    it('should classify CareLogOutcome from Vietnamese content', () => {
      expect(inferCareLogOutcome('Cần hỗ trợ hệ thống gấp')).toBe(CareLogOutcome.NEED_SUPPORT_SYSTEM);
      expect(inferCareLogOutcome('HV phản hồi tạm ổn, học thêm rồi báo')).toBe(CareLogOutcome.TEMP_PAUSE);
      expect(inferCareLogOutcome('Cần hỗ trợ chương trình học N3')).toBe(CareLogOutcome.NEED_CURRICULUM_SUPPORT);
      expect(inferCareLogOutcome('Cần khắc phục điểm yếu nghe hiểu')).toBe(CareLogOutcome.NEED_STUDENT_WEAKNESS_FIX);
      expect(inferCareLogOutcome('Phản hồi về giáo viên dạy nhanh')).toBe(CareLogOutcome.NEED_TEACHER_SUPPORT);
      expect(inferCareLogOutcome('HV tiêu cực, muốn dừng khóa')).toBe(CareLogOutcome.NEGATIVE_WANTS_TO_STOP);
      expect(inferCareLogOutcome('Nhắn tin chưa phản hồi')).toBe(CareLogOutcome.NO_RESPONSE);
      expect(inferCareLogOutcome('HV khen lớp vui vẻ')).toBe(CareLogOutcome.POSITIVE);
    });
  });

  describe('2. Parsing hoc_vien_jlpt.xlsx & hoc_vien_kaiwa.xlsx', () => {
    it('should parse JLPT Setting sheet and Data JLPT_Inhouse rows with CVHT01/02/03', async () => {
      const wb = await loadOptimizedWorkbook(fs.readFileSync(jlptPath), [
        'Data JLPT_Inhouse',
        'Setting',
        'Điểm học tập',
      ]);

      const settings = parseJlptSettingsSheet(wb, 'Setting');
      expect(settings.get('N5VIP16')?.totalSessions).toBe(38);
      expect(settings.get('N4VIP16')?.totalSessions).toBe(35);
      expect(settings.get('N3VIP110')?.totalSessions).toBe(42);

      const rows = parseJlptSheetRows(wb, 'Data JLPT_Inhouse', 'Setting', 2);
      expect(rows).toHaveLength(20);
      expect(rows[0].programType).toBe('JLPT');
      expect(rows[0].fullName).toBe('JLPT Sample 1');
      expect(rows[0].phone).toBe('0900000001');
      expect(rows[0].totalSessions).toBe(35); // N4VIP16 -> 35 sessions
      expect(new Set(rows.map(row => row.cvhtCode))).toEqual(new Set(['CVHT01', 'CVHT02', 'CVHT03']));
    }, 30000);

    it('should parse Kaiwa Tổng rows accurately', async () => {
      const wb = await loadOptimizedWorkbook(fs.readFileSync(kaiwaPath), ['Tổng']);

      const rows = parseKaiwaSheetRows(wb, 'Tổng', 2);
      expect(rows).toHaveLength(20);
      expect(rows[0].programType).toBe('KAIWA');
      expect(rows[0].externalId).toBe('SYNC_FIXTURE_KAIWA_1');
      expect(rows[0].phone).toBe('0900000002');
      expect(rows[0].cvhtCode).toBe('CVHT01');
    }, 30000);
  });

  describe('3. Sheet Sync API, SHA-256 Row Hash Diffing & CVHT Data Scope', () => {
    it('should return configs and CS users via GET /api/v1/imports/sheet-sync/configs', async () => {
      const res = await request(app)
        .get('/api/v1/imports/sheet-sync/configs')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.configs.length).toBeGreaterThanOrEqual(2);
      const codes = res.body.data.configs.map((c: any) => c.code);
      expect(codes).toContain('JLPT');
      expect(codes).toContain('KAIWA');
      expect(res.body.data.csUsers.length).toBeGreaterThanOrEqual(3);
    });

    it('should update config via PUT /api/v1/imports/sheet-sync/configs/:code', async () => {
      await request(app)
        .put('/api/v1/imports/sheet-sync/configs/KAIWA')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          source_type: 'LOCAL_FILE',
          local_file_path: kaiwaPath,
          sheet_name: 'Tổng',
          default_cs_id: cvht01Id,
        });

      const res = await request(app)
        .put('/api/v1/imports/sheet-sync/configs/JLPT')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          source_type: 'LOCAL_FILE',
          local_file_path: jlptPath,
          sheet_name: 'Data JLPT_Inhouse',
          setting_sheet_name: 'Setting',
          cvht_mapping: {
            CVHT01: cvht01Id,
            CVHT02: cvht02Id,
            CVHT03: cvht03Id,
          },
          default_cs_id: cvht01Id,
          sync_interval_minutes: 15,
        });

      expect(res.status).toBe(200);
      expect(res.body.data.code).toBe('JLPT');
      expect(res.body.data.sync_interval_minutes).toBe(15);
    });

    it('imports JLPT and KAIWA master rows once and skips them on the next run', async () => {
      const fixtureDir = fs.mkdtempSync(path.join(process.cwd(), 'sheet-sync-fixture-'));
      const files: string[] = [];
      try {
        for (const program of ['JLPT', 'KAIWA']) {
          const workbook = new ExcelJS.Workbook();
          const tab = workbook.addWorksheet(program === 'JLPT' ? 'Data JLPT_Inhouse' : 'Tổng');
          tab.getCell('A2').value = 'ID';
          for (let index = 1; index <= 15; index++) {
            const row = tab.getRow(index + 2);
            row.getCell(1).value = `SYNC-${program}-${index}`;
            row.getCell(5).value = `Học viên ${index}`;
            row.getCell(program === 'JLPT' ? 10 : 11).value = `SYNC-${program}`;
          }
          const file = path.join(fixtureDir, `${program}.xlsx`);
          await workbook.xlsx.writeFile(file);
          files.push(file);
          const config = await request(app).put(`/api/v1/imports/sheet-sync/configs/${program}`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ source_type: 'LOCAL_FILE', local_file_path: file, enabled: false });
          expect(config.status).toBe(200);
        }
        const sync1 = await request(app)
          .post('/api/v1/imports/sheet-sync/configs/JLPT/sync')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ forceFullSync: true, limit: 15 });

        expect(sync1.status).toBe(200);
        expect(sync1.body.data.code).toBe('JLPT');
        expect(sync1.body.data.totalRows).toBe(15);
        expect(sync1.body.data.createdCount + sync1.body.data.updatedCount).toBe(15);
        expect(sync1.body.data.failedCount).toBe(0);

        const sync2 = await request(app)
          .post('/api/v1/imports/sheet-sync/configs/JLPT/sync')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ forceFullSync: false, limit: 15 });

        expect(sync2.status).toBe(200);
        expect(sync2.body.data.totalRows).toBe(15);
        expect(sync2.body.data.unchangedRows).toBe(15);
        expect(sync2.body.data.createdCount).toBe(0);
        expect(sync2.body.data.updatedCount).toBe(0);

        const syncAllRes = await request(app)
          .post('/api/v1/imports/sheet-sync/sync-all')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ forceFullSync: false, limit: 10 });

        expect(syncAllRes.status).toBe(200);
        expect(syncAllRes.body.data.results.map((result: { code: string }) => result.code).sort()).toEqual(['JLPT', 'KAIWA']);
        expect(syncAllRes.body.data.results.find((result: { code: string }) => result.code === 'KAIWA'))
          .toMatchObject({ totalRows: 10, failedCount: 0 });
      } finally {
        for (const file of files) fs.unlinkSync(file);
        fs.rmdirSync(fixtureDir);
      }
    }, 60000);

    it('creates JLPT classes for teacher attendance and rejects master rows with a different class program', async () => {
      const source = '/api/v1/imports/sheet-sync/configs/JLPT';
      const authorization = `Bearer ${adminToken}`;
      const suffix = randomUUID().slice(0, 8);
      const classCodes = ['NEW', 'WRONG', 'LATE'].map(kind => `CLASS-${kind}-${suffix}`);
      const studentIds = ['NEW', 'WRONG', 'LATE'].map(kind => `HV-${kind}-${suffix}`);
      const teacherCode = `GV-${suffix}`;
      const teacher = await prisma.user.create({ data: {
        email: `${teacherCode}@example.com`, name: teacherCode, password_hash: 'dummy', roles: ['TEACHER'],
      } });
      await prisma.teacher.create({ data: { code: teacherCode, name: teacherCode, user_id: teacher.id } });
      const wrongClass = (code: string) => prisma.class.create({ data: {
        class_code: code, class_name: code, program_type: 'KAIWA', model_type: 'ONE_TO_ONE', attendance_source: 'LEARNING_SYSTEM',
      } });
      await wrongClass(classCodes[1]);

      const workbook = new ExcelJS.Workbook();
      const tab = workbook.addWorksheet('Data JLPT_Inhouse');
      for (const [index, classCode] of classCodes.entries()) {
        const row = tab.getRow(index + 3);
        row.getCell(1).value = studentIds[index];
        row.getCell(4).value = new Date('2026-01-10');
        row.getCell(5).value = `Học viên ${index + 1}`;
        row.getCell(10).value = `PKG-${suffix}`;
        row.getCell(22).value = teacherCode;
        row.getCell(23).value = classCode;
      }
      const workbookSource = jest.spyOn(SheetSyncService.prototype as any, 'loadWorkbookBuffer')
        .mockResolvedValue({ buffer: Buffer.from(await workbook.xlsx.writeBuffer()), sourceLabel: 'class-program-fixture' });
      try {
        const configResponse = await request(app).put(source).set('Authorization', authorization).send({
          source_type: 'GOOGLE_SHEET', spreadsheet_url: 'https://docs.google.com/spreadsheets/d/class-program/edit',
          enabled: true, default_cs_id: cvht01Id, filter_config: {},
        });
        expect(configResponse.status).toBe(200);

        const preview = await request(app).post(`${source}/preview`).set('Authorization', authorization).send({});
        expect(preview.status).toBe(200);
        expect(preview.body.data.summary).toMatchObject({ createCount: 2, invalidCount: 1 });
        const { previewToken, items } = preview.body.data;
        expect(items).toContainEqual(expect.objectContaining({
          externalId: studentIds[1], action: 'INVALID', defaultSelected: false,
          errors: [expect.stringContaining('khác chương trình JLPT')],
        }));

        await wrongClass(classCodes[2]);
        const committed = await request(app).post(`${source}/commit`).set('Authorization', authorization).send({
          previewToken, selectedItemKeys: items.map((item: { itemKey: string }) => item.itemKey),
        });
        expect(committed.status).toBe(200);
        expect(committed.body.data.summary).toMatchObject({ createdCount: 1, failedCount: 2 });
        const roster = await prisma.enrollmentClass.findMany({
          where: { class: { class_code: { in: classCodes } } },
          select: { class: { select: { class_code: true, program_type: true } } },
        });
        expect(roster).toEqual([{ class: { class_code: classCodes[0], program_type: 'JLPT' } }]);
        expect(await prisma.student.count({ where: { external_id: { in: studentIds.slice(1) } } })).toBe(0);

        const teacherAuthorization = `Bearer ${signTestToken(teacher.id, ['TEACHER'])}`;
        const jlpt = await request(app).get('/api/v1/classes').query({ page: 1, program_type: 'JLPT' })
          .set('Authorization', teacherAuthorization);
        expect(jlpt.status).toBe(200);
        expect(jlpt.body.meta.total).toBe(1);
        expect(jlpt.body.data).toEqual([expect.objectContaining({
          class_code: classCodes[0], program_type: 'JLPT',
          enrollment_classes: [expect.objectContaining({ enrollment: expect.objectContaining({ external_id: studentIds[0] }) })],
        })]);
        const kaiwa = await request(app).get('/api/v1/classes').query({ page: 1, program_type: 'KAIWA' })
          .set('Authorization', teacherAuthorization);
        expect(kaiwa.status).toBe(200);
        expect(kaiwa.body.meta.total).toBe(0);

        const scheduled = await new SheetSyncService().syncConfigByCode('JLPT', { triggerType: 'AUTO' });
        expect(scheduled).toMatchObject({ unchangedRows: 1, createdCount: 0, failedCount: 2 });
        const failures = await prisma.googleSheetSyncRunItem.findMany({
          where: { run_id: scheduled.runId, status: 'FAILED' }, select: { external_id: true, error_message: true },
        });
        expect(failures).toHaveLength(2);
        expect(failures).toEqual(expect.arrayContaining(studentIds.slice(1).map(external_id => ({
          external_id, error_message: expect.stringContaining('khác chương trình JLPT'),
        }))));
      } finally {
        workbookSource.mockRestore();
      }
    });

    it('locks existing master data across preview, stale commit, forced sync and scheduled sync, while allowing a new enrollment', async () => {
      const root = '/api/v1/imports/sheet-sync/configs/JLPT';
      const auth = `Bearer ${adminToken}`;
      const studentId = 'MASTER-ONCE-01';
      const legacyId = 'MASTER-ONCE-LEGACY';
      const pkg = await prisma.package.create({ data: { code: 'MASTER-ONCE', name: 'Gói thử', default_total_sessions: 30 } });
      const student = await prisma.student.create({ data: { external_id: studentId, full_name: 'Tên Web chưa đồng bộ' } });
      const legacy = await prisma.student.create({ data: { external_id: legacyId, full_name: 'Tên Web đã khóa' } });
      const firstDate = '2026-01-10';
      const nextDate = '2026-03-10';
      const original = await prisma.enrollment.create({ data: {
        student_id: student.id, package_id: pkg.id, cs_id: cvht01Id, total_sessions: 20, program_type: 'JLPT',
        paid_at: new Date(firstDate),
      } });
      const legacyEnrollment = await prisma.enrollment.create({ data: {
        student_id: legacy.id, package_id: pkg.id, cs_id: cvht01Id, total_sessions: 27, program_type: 'JLPT',
        paid_at: new Date(firstDate), external_id: legacyId, external_sync_key: `JLPT::${legacyId}::${pkg.code}::OLD-CLASS`,
      } });
      const workbook = new ExcelJS.Workbook();
      const tab = workbook.addWorksheet('Data JLPT_Inhouse');
      const settings = workbook.addWorksheet('Setting');
      settings.getCell('C2').value = pkg.code;
      settings.getCell('E2').value = 40;
      const setRow = (row: number, id: string, name: string, date: string) => {
        tab.getCell(`A${row}`).value = id;
        tab.getCell(`D${row}`).value = new Date(date);
        tab.getCell(`E${row}`).value = name;
        tab.getCell(`J${row}`).value = pkg.code;
        tab.getCell(`O${row}`).value = 'Active';
        tab.getCell(`S${row}`).value = 'Đang học';
        tab.getCell(`W${row}`).value = 'SHARED-CLASS';
      };
      setRow(3, studentId, 'Tên đồng bộ lần đầu', firstDate);
      setRow(4, legacyId, 'Tên nguồn không ghi đè', firstDate);
      const workbookSource = jest.spyOn(SheetSyncService.prototype as any, 'loadWorkbookBuffer')
        .mockImplementation(async () => ({ buffer: Buffer.from(await workbook.xlsx.writeBuffer()), sourceLabel: 'master-fixture' }));
      try {
        const config = await request(app).put(root).set('Authorization', auth).send({
          source_type: 'GOOGLE_SHEET', spreadsheet_url: 'https://docs.google.com/spreadsheets/d/master-fixture/edit', enabled: true,
          default_cs_id: cvht01Id,
        });
        expect(config.status).toBe(200);
        const preview = await request(app).post(`${root}/preview`).set('Authorization', auth).send({});
        expect(preview.status).toBe(200);
        expect(preview.body.data.summary).toMatchObject({ updateCount: 1, unchangedCount: 1 });
        const { previewToken, items } = preview.body.data;
        const concurrentPreview = await request(app).post(`${root}/preview`).set('Authorization', auth).send({});
        const commitPreview = (token: string) => request(app).post(`${root}/commit`).set('Authorization', auth)
          .send({ previewToken: token, selectedItemKeys: [items[0].itemKey] });
        expect((await commitPreview(previewToken)).body.data.summary).toMatchObject({ updatedCount: 1 });
        expect(await prisma.student.findUnique({ where: { id: student.id } })).toMatchObject({ full_name: 'Tên đồng bộ lần đầu' });
        expect(await prisma.enrollment.findUnique({ where: { id: original.id } })).toMatchObject({ total_sessions: 40 });

        await prisma.student.update({ where: { id: student.id }, data: { external_id: 'MASTER-EDITED', full_name: 'Tên sửa trên Web' } });
        await prisma.enrollment.update({ where: { id: original.id }, data: { total_sessions: 55, paid_at: new Date('2026-01-11'), package_id: null } });
        setRow(3, studentId, 'Tên nguồn đã sửa', firstDate);
        const stale = await commitPreview(concurrentPreview.body.data.previewToken);
        expect(stale.body.data.summary).toMatchObject({ updatedCount: 0, unchangedRows: 2 });

        const forced = await request(app).post(`${root}/sync`).set('Authorization', auth).send({ forceFullSync: true });
        expect(forced.body.data).toMatchObject({ unchangedRows: 2, createdCount: 0, updatedCount: 0, failedCount: 0 });
        setRow(5, studentId, 'Tên nguồn ở ghi danh mới', nextDate);
        setRow(6, studentId, 'Dòng lặp của ghi danh mới', nextDate);
        const nextPreview = await request(app).post(`${root}/preview`).set('Authorization', auth).send({});
        expect(nextPreview.body.data.summary).toMatchObject({ createCount: 1, unchangedCount: 3 });
        expect(nextPreview.body.data.items[0].fieldDiffs.map(({ field }: { field: string }) => field)).not.toContain('full_name');
        const scheduled = await new SheetSyncService().syncConfigByCode('JLPT', { triggerType: 'AUTO' });
        expect(scheduled).toMatchObject({ createdCount: 1, updatedCount: 0, unchangedRows: 3, failedCount: 0 });

        expect(await prisma.student.findUnique({ where: { id: student.id } })).toMatchObject({
          external_id: 'MASTER-EDITED', full_name: 'Tên sửa trên Web',
        });
        expect(await prisma.student.findUnique({ where: { external_id: studentId } })).toBeNull();
        expect(await prisma.enrollment.findUnique({ where: { id: original.id } })).toMatchObject({
          total_sessions: 55, paid_at: new Date('2026-01-11'), package_id: null,
        });
        expect(await prisma.enrollment.findUnique({ where: { id: legacyEnrollment.id } })).toMatchObject({ total_sessions: 27 });
        expect(await prisma.enrollment.count({ where: { student_id: student.id } })).toBe(2);
        expect(await prisma.enrollment.findFirst({ where: { student_id: student.id, paid_at: new Date(nextDate) } })).not.toBeNull();
        await prisma.enrollment.updateMany({ where: { student_id: student.id }, data: { package_id: null } });
        tab.getCell('D5').value = null;
        const missingDate = await request(app).post(`${root}/preview`).set('Authorization', auth).send({});
        expect(missingDate.body.data.summary).toMatchObject({ createCount: 0, invalidCount: 1 });
        expect(missingDate.body.data.items[0].errors).toContain('Cần ngày đóng phí để phân biệt ghi danh cùng chương trình và gói học');
      } finally {
        workbookSource.mockRestore();
      }
    }, 60000);

    it('should enforce CVHT Data Scope on GET /api/v1/students and GET /api/v1/enrollments', async () => {
      // Ensure we have at least one enrollment for CVHT01 and one for CVHT02
      const s1 = await prisma.student.upsert({
        where: { external_id: 'TEST_CVHT01_STU' },
        update: {},
        create: { external_id: 'TEST_CVHT01_STU', full_name: 'Học Viên CVHT01' },
      });
      await prisma.enrollment.upsert({
        where: { external_sync_key: 'JLPT::TEST_CVHT01_STU::N3VIP16::r1' },
        update: { cs_id: cvht01Id, program_type: 'JLPT' },
        create: {
          external_id: 'TEST_CVHT01_STU',
          external_sync_key: 'JLPT::TEST_CVHT01_STU::N3VIP16::r1',
          program_type: 'JLPT',
          student_id: s1.id,
          cs_id: cvht01Id,
          total_sessions: 45,
        },
      });

      const s2 = await prisma.student.upsert({
        where: { external_id: 'TEST_CVHT02_STU' },
        update: {},
        create: { external_id: 'TEST_CVHT02_STU', full_name: 'Học Viên CVHT02' },
      });
      await prisma.enrollment.upsert({
        where: { external_sync_key: 'KAIWA::TEST_CVHT02_STU::VIP1::r1' },
        update: { cs_id: cvht02Id, program_type: 'KAIWA' },
        create: {
          external_id: 'TEST_CVHT02_STU',
          external_sync_key: 'KAIWA::TEST_CVHT02_STU::VIP1::r1',
          program_type: 'KAIWA',
          student_id: s2.id,
          cs_id: cvht02Id,
          total_sessions: 30,
        },
      });

      // CVHT01 queries /api/v1/students -> only sees students with enrollment.cs_id === cvht01Id
      const stuRes1 = await request(app)
        .get('/api/v1/students')
        .set('Authorization', `Bearer ${cvht01Token}`);
      expect(stuRes1.status).toBe(200);
      expect(stuRes1.body.data.length).toBeGreaterThan(0);
      for (const stu of stuRes1.body.data) {
        expect(stu.enrollments.every((e: any) => e.cs_id === cvht01Id)).toBe(true);
      }

      // CVHT02 queries /api/v1/enrollments -> only sees enrollments with cs_id === cvht02Id
      const enrRes2 = await request(app)
        .get('/api/v1/enrollments')
        .set('Authorization', `Bearer ${cvht02Token}`);
      expect(enrRes2.status).toBe(200);
      expect(enrRes2.body.data.length).toBeGreaterThan(0);
      expect(enrRes2.body.data.every((e: any) => e.cs_id === cvht02Id)).toBe(true);

      // Admin queries /api/v1/students?program_type=JLPT&cs_id=cvht01Id
      const adminFilterRes = await request(app)
        .get(`/api/v1/students?program_type=JLPT&cs_id=${cvht01Id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminFilterRes.status).toBe(200);
      expect(adminFilterRes.body.data.length).toBeGreaterThan(0);
      for (const stu of adminFilterRes.body.data) {
        expect(
          stu.enrollments.every((e: any) => e.program_type === 'JLPT' && e.cs_id === cvht01Id)
        ).toBe(true);
      }
    });

    it('splits JLPT rows by column range, checks scope, and applies and rolls back only the selected care changes', async () => {
      const dir = fs.mkdtempSync(path.join(process.cwd(), 'jlpt-care-fixture-'));
      const file = path.join(dir, 'source.xlsx');
      const book = new ExcelJS.Workbook();
      const tab = book.addWorksheet('Data JLPT_Inhouse');
      tab.getCell('A3').value = 'CARE-RANGE-001';
      tab.getCell('E3').value = 'Tên từ nguồn';
      tab.getCell('J3').value = 'CARE-RANGE';
      tab.getCell('Q3').value = 'CARE-RANGE';
      tab.getCell('Y3').value = 'Trao đổi từ nguồn';
      tab.getCell('AE3').value = 'Chăm sóc buổi 1';
      tab.getCell('AL3').value = '9';
      tab.getCell('AZ3').value = 'Đỗ';
      tab.getCell('A4').value = 'CARE-RANGE-UNKNOWN';
      tab.getCell('E4').value = 'Chưa có ghi danh';
      tab.getCell('Y4').value = 'Dòng bị loại';
      const settings = book.addWorksheet('Setting');
      settings.getCell('C2').value = 'CARE-RANGE';
      settings.getCell('E2').value = 42;
      await book.xlsx.writeFile(file);

      const auth = `Bearer ${adminToken}`;
      const root = '/api/v1/imports/sheet-sync/configs';
      try {
        const student = await prisma.student.create({ data: { external_id: 'CARE-RANGE-001', full_name: 'Tên trên Web' } });
        const pkg = await prisma.package.create({ data: { code: 'CARE-RANGE', name: 'Gói thử chăm sóc', default_total_sessions: 30 } });
        const enrollment = await prisma.enrollment.create({ data: {
          student_id: student.id, cs_id: cvht01Id, total_sessions: 30, program_type: 'JLPT', course_code: 'CARE-RANGE',
          package_id: pkg.id, exchange_info: 'Trao đổi Web',
          callback_note: 'Giữ lịch gọi Web', program_metadata: { exam_result: 'Kết quả Web', test_scores: { l2: '8' } },
        } });
        expect((await request(app).put(`${root}/JLPT`).set('Authorization', auth).send({
          local_file_path: file, source_type: 'LOCAL_FILE', enabled: false,
        })).status).toBe(200);
        const masterRun = await request(app).post(`${root}/JLPT/sync`).set('Authorization', auth).send({ forceFullSync: true, limit: 1 });
        expect(masterRun.status).toBe(200);
        expect(masterRun.body.data.failedCount).toBe(0);
        expect(await prisma.enrollment.findUnique({ where: { id: enrollment.id } })).toMatchObject({
          total_sessions: 42, exchange_info: 'Trao đổi Web', callback_note: 'Giữ lịch gọi Web',
          program_metadata: { exam_result: 'Kết quả Web', test_scores: { l2: '8' } },
        });
        expect(await prisma.careLog.count({ where: { enrollment_id: enrollment.id } })).toBe(0);

        expect((await request(app).put(`${root}/JLPT_CARE`).set('Authorization', auth).send({
          local_file_path: file, source_type: 'LOCAL_FILE', enabled: false,
        })).status).toBe(200);
        const outside = await request(app).post(`${root}/JLPT_CARE/preview`).set('Authorization', `Bearer ${cvht02Token}`).send({});
        expect(outside.status).toBe(200);
        expect(outside.body.data.items).toEqual([]);
        const preview = await request(app).post(`${root}/JLPT_CARE/preview`).set('Authorization', auth).send({});
        expect(preview.status).toBe(200);
        expect(preview.body.data.summary).toMatchObject({ updateCount: 1, invalidCount: 1, createCount: 0 });
        const { previewToken, items } = preview.body.data;
        const commit = await request(app).post(`${root}/JLPT_CARE/commit`).set('Authorization', auth).send({
          previewToken, selectedItemKeys: [items.find((item: any) => item.action === 'UPDATE').itemKey],
        });
        expect(commit.status).toBe(200);
        expect(commit.body.data.summary.updatedCount).toBe(1);
        expect(await prisma.enrollment.findUnique({ where: { id: enrollment.id } })).toMatchObject({
          total_sessions: 42, exchange_info: 'Trao đổi từ nguồn', callback_note: 'Giữ lịch gọi Web',
          program_metadata: { exam_result: 'Đỗ', test_scores: { l1: '9', l2: '8' } },
        });
        expect(await prisma.careLog.count({ where: { enrollment_id: enrollment.id } })).toBe(1);
        expect(await prisma.student.findUnique({ where: { external_id: 'CARE-RANGE-UNKNOWN' } })).toBeNull();
        const replay = await request(app).post(`${root}/JLPT_CARE/commit`).set('Authorization', auth).send({
          previewToken, selectedItemKeys: [items[0].itemKey],
        });
        expect(replay.status).toBe(409);
        const rollback = await request(app).post(`/api/v1/imports/sheet-sync/history/${commit.body.data.summary.runId}/rollback`)
          .set('Authorization', auth).send({});
        expect(rollback.status).toBe(200);
        expect(rollback.body.data.rolledBackCount).toBe(1);
        expect(await prisma.enrollment.findUnique({ where: { id: enrollment.id } })).toMatchObject({
          total_sessions: 42, exchange_info: 'Trao đổi Web', callback_note: 'Giữ lịch gọi Web',
          program_metadata: { exam_result: 'Kết quả Web', test_scores: { l2: '8' } },
        });
        expect(await prisma.careLog.count({ where: { enrollment_id: enrollment.id } })).toBe(0);
      } finally {
        fs.unlinkSync(file);
        fs.rmdirSync(dir);
      }
    }, 60000);

    it('enables AUTO only for the built-in student master sources and skips old manual-only flags at runtime', async () => {
      const auth = `Bearer ${adminToken}`;
      const root = '/api/v1/imports/sheet-sync/configs';
      const spreadsheet_url = 'https://docs.google.com/spreadsheets/d/qa-fixture/edit';
      for (const code of ['JLPT_CARE', 'KAIWA_CARE', 'JLPT_CSKH_ATTENDANCE', 'JLPT_STUDY_REPORT_SAMPLE']) {
        const blocked = await request(app).put(`${root}/${code}`).set('Authorization', auth)
          .send({ source_type: 'GOOGLE_SHEET', spreadsheet_url, enabled: true });
        expect(blocked.status).toBe(400);
      }
      const master = await request(app).put(`${root}/KAIWA`).set('Authorization', auth)
        .send({ source_type: 'GOOGLE_SHEET', spreadsheet_url, enabled: true });
      expect(master.status).toBe(200);
      expect(master.body.data.enabled).toBe(true);
      await prisma.googleSheetSyncConfig.update({ where: { code: 'KAIWA' }, data: { last_synced_at: new Date() } });
      await prisma.googleSheetSyncConfig.update({ where: { code: 'JLPT_CARE' }, data: { enabled: true } });
      const service = new SheetSyncService();
      await expect(service.syncConfigByCode('JLPT_CARE', { triggerType: 'AUTO' })).rejects.toMatchObject({ status: 409 });
      const scheduled = jest.spyOn(service, 'syncConfigByCode');
      await service.processDueSyncConfigs();
      expect(scheduled).not.toHaveBeenCalled();
      expect(await prisma.googleSheetSyncConfig.findUnique({ where: { code: 'JLPT_CARE' } })).toMatchObject({ enabled: false });
      await prisma.googleSheetSyncConfig.update({ where: { code: 'KAIWA' }, data: { last_synced_at: null } });
      scheduled.mockImplementationOnce(async () => ({ code: 'KAIWA', programType: 'KAIWA', skipped: false,
        totalRows: 0, unchangedRows: 0, createdCount: 0, updatedCount: 0, failedCount: 0, byCvht: {}, syncedAt: '' }));
      await service.processDueSyncConfigs();
      expect(scheduled).toHaveBeenCalledTimes(1);
      expect(scheduled).toHaveBeenCalledWith('KAIWA', { forceFullSync: false, triggerType: 'AUTO' });
    }, 60000);
  });
});
