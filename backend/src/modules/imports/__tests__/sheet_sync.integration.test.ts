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
import { kaiwaStudyReportSourceCode, KAIWA_STUDY_REPORT_SHEET } from '../kaiwa-study-report-source';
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
      if (index === 1) {
        kaiwa.getCell(37).value = {
          text: 'Báo cáo học tập',
          hyperlink: 'https://docs.google.com/spreadsheets/d/source-report-1/edit?gid=321',
        };
      }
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
    it('adds missing report sources for existing Kaiwa students once and preserves configured sources', async () => {
      const prefix = `Kaiwa backfill ${randomUUID()}`;
      const guardian = { cs_id: cvht01Id, total_sessions: 30, program_type: 'KAIWA' };
      const [missing, configured, byName, archived, jlpt] = await Promise.all([
        prisma.student.create({ data: { full_name: `${prefix} Missing`, enrollments: { create: [guardian, { ...guardian, cs_id: cvht02Id }] } } }),
        prisma.student.create({ data: { external_id: `${prefix}-ext`, full_name: `${prefix} Configured`, enrollments: { create: guardian } } }),
        prisma.student.create({ data: { full_name: `${prefix} By name`, enrollments: { create: guardian } } }),
        prisma.student.create({ data: { full_name: `${prefix} Archived`, deleted_at: new Date(), enrollments: { create: guardian } } }),
        prisma.student.create({ data: { full_name: `${prefix} JLPT`, enrollments: { create: { ...guardian, program_type: 'JLPT' } } } }),
      ]);
      const existingSource = {
        flow_type: 'STUDY_REPORT', program_type: 'KAIWA', source_type: 'GOOGLE_SHEET',
        sheet_name: 'Configured tab', enabled: false,
      };
      const configuredSource = await prisma.googleSheetSyncConfig.create({ data: {
        ...existingSource, code: `${prefix}-existing`, name: configured.full_name,
        target_student_external_id: configured.external_id, spreadsheet_url: 'https://docs.google.com/spreadsheets/d/existing-configuration/edit',
      } });
      const namedSource = await prisma.googleSheetSyncConfig.create({ data: {
        ...existingSource, code: `${prefix}-named`, name: byName.full_name, target_student_name: byName.full_name,
      } });

      const configPath = '/api/v1/imports/sheet-sync/configs';
      const auth = `Bearer ${adminToken}`;
      const code = kaiwaStudyReportSourceCode(missing.id);
      const list = await request(app).get(configPath).query({ search: prefix }).set('Authorization', auth);
      expect(list.status).toBe(200);
      expect(list.body.data.configs.map((source: { code: string }) => source.code).sort())
        .toEqual([configuredSource.code, namedSource.code, code].sort());
      expect(list.body.data.configs.find((source: { code: string }) => source.code === code)).toMatchObject({
        flow_type: 'STUDY_REPORT', program_type: 'KAIWA', default_cs_id: cvht02Id,
        target_student_name: missing.full_name, spreadsheet_url: null, local_file_path: null, enabled: false,
      });
      expect(await prisma.googleSheetSyncConfig.findUnique({ where: { id: configuredSource.id } }))
        .toMatchObject({ spreadsheet_url: configuredSource.spreadsheet_url, sheet_name: 'Configured tab' });
      expect(await prisma.googleSheetSyncConfig.count({ where: { code: { in: [
        kaiwaStudyReportSourceCode(archived.id), kaiwaStudyReportSourceCode(jlpt.id),
      ] } } })).toBe(0);

      const removed = await request(app).delete(`${configPath}/${code}`).set('Authorization', auth);
      expect(removed.status).toBe(200);
      const reloaded = await request(app).get(configPath).query({ search: prefix }).set('Authorization', auth);
      expect(reloaded.body.data.configs.map((source: { code: string }) => source.code).sort())
        .toEqual([configuredSource.code, namedSource.code].sort());
    });

    it('creates a scoped manual report source for a new Kaiwa student and imports to that student', async () => {
      const fullName = `Báo cáo Kaiwa ${randomUUID()}`;
      const otherId = `KAIWA-SOURCE-${randomUUID()}`;
      const adminAuth = `Bearer ${adminToken}`;
      const sourcePath = '/api/v1/imports/sheet-sync/configs';
      const createStudent = (body: object) => request(app).post('/api/v1/students').set('Authorization', adminAuth).send(body);

      const other = await createStudent({ full_name: fullName, external_id: otherId, program_type: 'JLPT', cs_id: cvht02Id });
      expect(other.status).toBe(201);
      const created = await createStudent({
        full_name: fullName, program_type: 'KAIWA', cs_id: cvht01Id,
        study_report_url: 'https://docs.google.com/spreadsheets/d/existing-student-field/edit',
      });
      expect(created.status).toBe(201);
      const code = kaiwaStudyReportSourceCode(created.body.data.id);
      const ownList = await request(app).get(sourcePath).query({ search: fullName }).set('Authorization', `Bearer ${cvht01Token}`);
      expect(ownList.status).toBe(200);
      expect(ownList.body.data.configs).toHaveLength(1);
      expect(ownList.body.data.configs[0]).toMatchObject({
        code, flow_type: 'STUDY_REPORT', program_type: 'KAIWA', source_type: 'GOOGLE_SHEET',
        default_cs_id: cvht01Id, enabled: false, last_status: 'IDLE', spreadsheet_url: null, local_file_path: null,
      });
      const otherList = await request(app).get(sourcePath).query({ search: fullName }).set('Authorization', `Bearer ${cvht02Token}`);
      expect(otherList.body.data.configs).toEqual([]);
      const deniedPreview = await request(app).post(`${sourcePath}/${code}/preview`).set('Authorization', `Bearer ${cvht02Token}`);
      expect(deniedPreview.status).toBe(403);

      const report = new ExcelJS.Workbook();
      const sheet = report.addWorksheet(KAIWA_STUDY_REPORT_SHEET);
      sheet.getCell('A4').value = `Tên: ${fullName}`;
      sheet.getCell('B8').value = 'Trao đổi trong báo cáo';
      const file = path.join(fixtureDir, `${code}.xlsx`);
      await report.xlsx.writeFile(file);
      try {
        const previewReport = () => request(app).post(`${sourcePath}/${code}/preview`).set('Authorization', adminAuth).expect(200);
        const commitReport = (data: { previewToken: string; items: Array<{ itemKey: string }> }) =>
          request(app).post(`${sourcePath}/${code}/commit`).set('Authorization', adminAuth)
            .send({ previewToken: data.previewToken, selectedItemKeys: data.items.map(item => item.itemKey) }).expect(200);
        const configure = await request(app).put(`${sourcePath}/${code}`).set('Authorization', adminAuth)
          .send({ source_type: 'LOCAL_FILE', local_file_path: file });
        expect(configure.status).toBe(200);
        const preview = await previewReport();
        expect(preview.body.data.items).toHaveLength(1);
        await commitReport(preview.body.data);
        const saved = await prisma.enrollment.findFirstOrThrow({ where: { student_id: created.body.data.id } });
        expect(saved.exchange_info).toBe('Trao đổi trong báo cáo');

        const unchanged = await previewReport();
        expect(unchanged.body.data.summary).toMatchObject({ createCount: 0, updateCount: 0, unchangedCount: 1 });
        expect(unchanged.body.data.items).toEqual([]);

        sheet.getCell('B8').value = 'Trao đổi đã cập nhật';
        await report.xlsx.writeFile(file);
        const changed = await previewReport();
        expect(changed.body.data.summary).toMatchObject({ createCount: 0, updateCount: 1, unchangedCount: 0 });
        await request(app).put(`${sourcePath}/${code}`).set('Authorization', adminAuth).send({ enabled: true }).expect(200);
        const scheduled = await new SheetSyncService().syncConfigByCode(code, { triggerType: 'AUTO' });
        expect(scheduled).toMatchObject({ triggerType: 'AUTO', updatedCount: 1, failedCount: 0 });
        const updated = await prisma.enrollment.findUniqueOrThrow({ where: { id: saved.id } });
        expect(updated.exchange_info).toBe('Trao đổi đã cập nhật');
        const untouched = await prisma.enrollment.findFirstOrThrow({ where: { student_id: other.body.data.id } });
        expect(untouched.exchange_info).toBeNull();
      } finally {
        await prisma.googleSheetSyncConfig.update({ where: { code }, data: { enabled: false } });
        fs.unlinkSync(file);
      }
    });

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
            .send({ source_type: 'LOCAL_FILE', local_file_path: file, enabled: false, filter_config: {} });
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
        const repeatedKaiwa = await request(app).post('/api/v1/imports/sheet-sync/configs/KAIWA/sync')
          .set('Authorization', `Bearer ${adminToken}`).send({ forceFullSync: true, limit: 10 });
        expect(repeatedKaiwa.body.data.unchangedRows).toBe(10);
        const reportSources = await prisma.googleSheetSyncConfig.findMany({
          where: { flow_type: 'STUDY_REPORT', target_student_external_id: { startsWith: 'SYNC-KAIWA-' } },
        });
        expect(reportSources).toHaveLength(10);
        const linkedSource = reportSources.find(source => source.target_student_external_id === 'SYNC-KAIWA-1');
        expect(linkedSource).toMatchObject({
          enabled: false,
          spreadsheet_url: 'https://docs.google.com/spreadsheets/d/source-report-1/edit?gid=321',
          spreadsheet_id: 'source-report-1',
          sheet_gid: '321',
        });
        expect(reportSources.filter(source => source.id !== linkedSource?.id)
          .every(source => !source.enabled && !source.spreadsheet_url && !source.local_file_path)).toBe(true);
        const source = reportSources.find(item => item.id !== linkedSource?.id)!;
        await new SheetSyncService().autoUpsertStudyReportConfig({
          programType: 'KAIWA', externalId: source.target_student_external_id!, studentName: source.target_student_name || '',
          classCode: null, packageCode: null, studyReportUrl: 'https://docs.google.com/spreadsheets/d/discovered-report-link/edit',
        });
        expect(await prisma.googleSheetSyncConfig.findUnique({ where: { id: source.id } })).toMatchObject({
          spreadsheet_url: 'https://docs.google.com/spreadsheets/d/discovered-report-link/edit',
          spreadsheet_id: 'discovered-report-link',
        });
        await prisma.googleSheetSyncConfig.update({
          where: { id: source.id },
          data: { source_type: 'LOCAL_FILE', local_file_path: 'docs/data/hoc_vien/manual-report.xlsx' },
        });
        await new SheetSyncService().autoUpsertStudyReportConfig({
          programType: 'KAIWA', externalId: source.target_student_external_id!, studentName: source.target_student_name || '',
          classCode: null, packageCode: null, studyReportUrl: 'https://docs.google.com/spreadsheets/d/replaced-by-sheet/edit',
        });
        expect(await prisma.googleSheetSyncConfig.findUnique({ where: { id: source.id } })).toMatchObject({
          local_file_path: 'docs/data/hoc_vien/manual-report.xlsx',
          spreadsheet_url: 'https://docs.google.com/spreadsheets/d/discovered-report-link/edit',
        });
      } finally {
        for (const file of files) fs.unlinkSync(file);
        fs.rmdirSync(fixtureDir);
      }
    }, 60000);

    it.each(['JLPT', 'KAIWA'])('filters %s master by the source status and inclusive start year', async (program) => {
      const jlpt = program === 'JLPT';
      const root = '/api/v1/imports/sheet-sync/configs';
      const auth = `Bearer ${adminToken}`;
      const suffix = randomUUID().slice(0, 8);
      const id = (kind: string) => `FILTER-${suffix}-${kind}`;
      const workbook = new ExcelJS.Workbook();
      const tab = workbook.addWorksheet(jlpt ? 'Data JLPT_Inhouse' : 'Tổng');
      const status = jlpt ? 'Deative' : 'Đang học';
      const differentStatus = jlpt ? 'Active' : 'Chờ lớp';
      const cases = [
        ['first', status, '2024-01-01'], ['last', status, '2025-12-31'],
        ['wrong-status', differentStatus, '2024-06-01'], ['wrong-year', status, '2026-01-01'],
        ['no-date', status, null], ['blank-status', null, '2024-06-01'],
      ] as const;
      for (const [index, [kind, state, date]] of cases.entries()) {
        const row = tab.getRow(index + 3);
        row.getCell(1).value = id(kind);
        row.getCell(5).value = `Học viên ${kind}`;
        row.getCell(jlpt ? 10 : 11).value = `FILTER-${suffix}`;
        row.getCell(jlpt ? 15 : 22).value = state;
        row.getCell(jlpt ? 18 : 21).value = date ? new Date(date) : null;
      }
      const workbookSource = jest.spyOn(SheetSyncService.prototype as any, 'loadWorkbookBuffer')
        .mockResolvedValue({ buffer: Buffer.from(await workbook.xlsx.writeBuffer()), sourceLabel: 'master-filter-fixture' });
      try {
        const created = await request(app).post(root).set('Authorization', auth).send({
          name: `Master filter ${suffix}`, program_type: program, flow_type: 'STUDENT_MASTER',
          default_cs_id: cvht01Id, source_type: 'GOOGLE_SHEET',
          spreadsheet_url: `https://docs.google.com/spreadsheets/d/filter-${suffix}/edit`,
          filter_config: { masterStatuses: [jlpt ? 'Deactive' : status], startYearFrom: 2024, startYearTo: 2025 },
        });
        expect(created.status).toBe(201);
        const source = `${root}/${created.body.data.code}`;
        const reprogram = await request(app).put(source).set('Authorization', auth)
          .send({ program_type: jlpt ? 'KAIWA' : 'JLPT' });
        expect(reprogram.status).toBe(400);
        expect((await request(app).put(source).set('Authorization', auth)
          .send({ filter_config: { startYearFrom: 2026, startYearTo: 2024 } })).status).toBe(400);
        const preview = await request(app).post(`${source}/preview`).set('Authorization', auth).send({});
        expect(preview.status).toBe(200);
        expect(preview.body.data.items.map((item: { externalId: string }) => item.externalId))
          .toEqual([id('first'), id('last')]);
        expect(preview.body.data.summary.filteredOutCount).toBe(4);
        const run = await request(app).post(`${source}/sync`).set('Authorization', auth).send({});
        expect(run.status).toBe(200);
        expect(run.body.data).toMatchObject({ createdCount: 2, failedCount: 0 });
        expect(await prisma.student.count({ where: { external_id: { startsWith: id('') } } })).toBe(2);
      } finally {
        workbookSource.mockRestore();
      }
    });

    it('creates JLPT classes by code and rejects master rows whose existing code has a different program', async () => {
      const source = '/api/v1/imports/sheet-sync/configs/JLPT';
      const authorization = `Bearer ${adminToken}`;
      const suffix = randomUUID().slice(0, 8);
      const classCodes = ['NEW', 'WRONG', 'LATE'].map(kind => `CLASS-${kind}-${suffix}`);
      const studentIds = ['NEW', 'WRONG', 'LATE'].map(kind => `HV-${kind}-${suffix}`);
      const teacherCode = `GV-${suffix}`;
      const teacherName = `Giáo viên trên Web ${suffix}`;
      const teacher = await prisma.user.create({ data: {
        email: `${teacherCode}@example.com`, name: teacherCode, password_hash: 'dummy', roles: ['TEACHER'],
      } });
      await prisma.teacher.create({ data: { code: teacherCode, name: teacherName, user_id: teacher.id } });
      const wrongClass = (code: string, name = code) => prisma.class.create({ data: {
        class_code: code, class_name: name, program_type: 'KAIWA', model_type: 'ONE_TO_ONE', attendance_source: 'LEARNING_SYSTEM',
      } });
      await wrongClass(classCodes[1]);
      await wrongClass(`SAME-NAME-${suffix}`, `Lớp 1 ${suffix}`);

      const workbook = new ExcelJS.Workbook();
      const tab = workbook.addWorksheet('Data JLPT_Inhouse');
      tab.getCell('C2').value = 'Tình trạng';
      tab.getCell('J2').value = 'Gói SP';
      tab.getCell('O2').value = 'Tình trạng';
      tab.getCell('S2').value = 'Trạng thái';
      tab.getCell('W2').value = 'Mã GV';
      tab.getCell('X2').value = 'Mã lớp';
      tab.getCell('Y2').value = 'Tên lớp';
      for (const [index, classCode] of classCodes.entries()) {
        const row = tab.getRow(index + 3);
        row.getCell(1).value = studentIds[index];
        row.getCell(3).value = 'HV Mới';
        row.getCell(4).value = new Date('2026-01-10');
        row.getCell(5).value = `Học viên ${index + 1}`;
        row.getCell(10).value = `PKG-${suffix}`;
        row.getCell(15).value = 'Deative';
        row.getCell(19).value = 'Đang học';
        row.getCell(22).value = 'Tên giáo viên trong file';
        row.getCell(23).value = teacherCode;
        row.getCell(24).value = classCode;
        row.getCell(25).value = `Lớp ${index + 1} ${suffix}`;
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
        expect(items.find((item: { externalId: string }) => item.externalId === studentIds[0]).fieldDiffs)
          .toEqual(expect.arrayContaining([
            expect.objectContaining({ fieldLabel: 'Gói học', sourceCell: { sheet: tab.name, address: 'J3', header: 'Gói SP' } }),
            expect.objectContaining({ fieldLabel: 'Trạng thái HV', sourceCell: { sheet: tab.name, address: 'C3', header: 'Tình trạng' } }),
            expect.objectContaining({ fieldLabel: 'Tình trạng tài khoản', sourceValue: 'Deative', after: 'Deactive',
              sourceCell: { sheet: tab.name, address: 'O3', header: 'Tình trạng' } }),
            expect.objectContaining({ fieldLabel: 'Trạng thái', sourceCell: { sheet: tab.name, address: 'S3', header: 'Trạng thái' } }),
            expect.objectContaining({ field: 'teacher_code', after: teacherCode,
              sourceCell: { sheet: tab.name, address: 'W3', header: 'Mã GV' } }),
            expect.objectContaining({ field: 'teacher_name', after: teacherName, sourceValue: 'Tên giáo viên trong file' }),
            expect.objectContaining({ field: 'class_code', after: classCodes[0],
              sourceCell: { sheet: tab.name, address: 'X3', header: 'Mã lớp' } }),
          ]));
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
        expect(await prisma.classTeacher.count({
          where: { class: { class_code: classCodes[0] }, teacher: { code: teacherCode } },
        })).toBe(1);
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

    it('matches Kaiwa master teachers by unique Web name and leaves unmatched assignments empty', async () => {
      const endpoint = '/api/v1/imports/sheet-sync/configs/KAIWA';
      const authorization = `Bearer ${adminToken}`;
      const suffix = randomUUID().slice(0, 8);
      const teacherCode = `GV-KAIWA-${suffix}`;
      const teacherName = `Giáo viên Web ${suffix}`;
      const duplicateName = `Trùng tên ${suffix}`;
      const unknownCode = `GV-NOT-FOUND-${suffix}`;
      await prisma.teacher.createMany({ data: [
        { code: teacherCode, name: teacherName },
        { code: `DUP-A-${suffix}`, name: duplicateName },
        { code: `DUP-B-${suffix}`, name: duplicateName },
      ] });
      const workbook = new ExcelJS.Workbook();
      const tab = workbook.addWorksheet('Tổng');
      const cases = [
        { name: teacherName.toUpperCase(), code: null, matched: true },
        { name: teacherName, code: unknownCode, matched: true },
        { name: duplicateName, code: null, matched: false },
        { name: 'Không có trong danh mục', code: unknownCode, matched: false },
      ].map((item, index) => ({ ...item, id: `KAIWA-HV-${suffix}-${index}`, classCode: `KAIWA-CLASS-${suffix}-${index}` }));
      for (const [index, item] of cases.entries()) {
        const row = tab.getRow(index + 3);
        row.getCell(1).value = item.id;
        row.getCell(5).value = 'Học viên kiểm thử';
        row.getCell(11).value = 'KAIWA-TEACHER-FIXTURE';
        row.getCell(22).value = 'Đang học';
        row.getCell(32).value = item.name;
        row.getCell(33).value = item.code;
        row.getCell(34).value = item.classCode;
      }
      const source = jest.spyOn(SheetSyncService.prototype as any, 'loadWorkbookBuffer')
        .mockResolvedValue({ buffer: Buffer.from(await workbook.xlsx.writeBuffer()), sourceLabel: 'kaiwa-teacher-fixture' });
      try {
        await request(app).put(endpoint).set('Authorization', authorization).send({ default_cs_id: cvht01Id, filter_config: {} }).expect(200);
        const preview = await request(app).post(`${endpoint}/preview`).set('Authorization', authorization).send({}).expect(200);
        for (const item of cases) {
          expect(preview.body.data.items.find((row: { externalId: string }) => row.externalId === item.id)?.fieldDiffs)
            .toEqual(expect.arrayContaining([
              expect.objectContaining({ field: 'teacher_name', after: item.matched ? teacherName : null, sourceValue: item.name }),
              expect.objectContaining({ field: 'teacher_code', after: item.matched ? teacherCode : null, sourceValue: item.code }),
            ]));
        }
        const synced = await request(app).post(`${endpoint}/sync`).set('Authorization', authorization).send({}).expect(200);
        expect(synced.body.data).toMatchObject({ createdCount: cases.length, failedCount: 0 });
        for (const item of cases) {
          const assignments = await prisma.classTeacher.findMany({ where: { class: { class_code: item.classCode } },
            select: { teacher: { select: { code: true, name: true } } } });
          expect(assignments).toEqual(item.matched ? [{ teacher: { code: teacherCode, name: teacherName } }] : []);
        }
        expect(await prisma.teacher.count({ where: { code: unknownCode } })).toBe(0);
      } finally { source.mockRestore(); }
    }, 60_000);

    it('undoes master changes by deleting created records and restoring existing ones before importing again', async () => {
      const endpoint = '/api/v1/imports/sheet-sync/configs/JLPT';
      const authorization = `Bearer ${adminToken}`;
      const suffix = randomUUID().slice(0, 8);
      const ids = [`UNDO-NEW-${suffix}`, `UNDO-EXISTING-${suffix}`];
      const classCode = `UNDO-CLASS-${suffix}`;
      const teacherCode = `UNDO-GV-${suffix}`;
      await prisma.teacher.create({ data: { code: teacherCode, name: 'Giáo viên có sẵn' } });
      const pkg = await prisma.package.create({ data: { code: `UNDO-PKG-${suffix}`, default_total_sessions: 10 } });
      const student = await prisma.student.create({ data: { external_id: ids[1], full_name: 'Tên trước đồng bộ' } });
      const enrollment = await prisma.enrollment.create({ data: {
        student_id: student.id, package_id: pkg.id, program_type: 'JLPT', total_sessions: 10, cs_id: cvht01Id,
        paid_at: new Date('2026-01-10'), status: 'STUDYING',
      } });
      const workbook = new ExcelJS.Workbook();
      const tab = workbook.addWorksheet('Data JLPT_Inhouse');
      tab.getCell('W2').value = 'Mã GV';
      tab.getCell('X2').value = 'Mã lớp';
      tab.getCell('Y2').value = 'Tên lớp';
      for (const [index, externalId] of ids.entries()) {
        const row = tab.getRow(index + 3);
        row.getCell(1).value = externalId;
        row.getCell(4).value = new Date('2026-01-10');
        row.getCell(5).value = 'Tên từ nguồn';
        row.getCell(10).value = pkg.code;
        row.getCell(19).value = 'Kết thúc';
        row.getCell(21).value = '246';
        row.getCell(23).value = teacherCode;
        row.getCell(24).value = classCode;
        row.getCell(25).value = classCode;
      }
      const source = jest.spyOn(SheetSyncService.prototype as any, 'loadWorkbookBuffer')
        .mockResolvedValue({ buffer: Buffer.from(await workbook.xlsx.writeBuffer()), sourceLabel: 'undo-master-fixture' });
      try {
        await request(app).put(endpoint).set('Authorization', authorization).send({ default_cs_id: cvht01Id, filter_config: {} }).expect(200);
        const confirm = async () => {
          const preview = await request(app).post(`${endpoint}/preview`).set('Authorization', authorization).send({}).expect(200);
          expect(preview.body.data.summary).toMatchObject({ createCount: 1, updateCount: 1 });
          return await request(app).post(`${endpoint}/commit`).set('Authorization', authorization).send({
            previewToken: preview.body.data.previewToken,
            selectedItemKeys: preview.body.data.items.map((item: { itemKey: string }) => item.itemKey),
          }).expect(200);
        };
        const applied = await confirm();
        const rollback = () => request(app).post(`/api/v1/imports/sheet-sync/history/${applied.body.data.runId}/rollback`)
          .set('Authorization', authorization).send({});
        await prisma.enrollment.update({ where: { id: enrollment.id }, data: { total_sessions: 99 } });
        expect((await rollback().expect(200)).body.data).toMatchObject({ conflictDetected: true, rolledBackCount: 0 });
        expect(await prisma.student.count({ where: { external_id: ids[0] } })).toBe(1);
        const saved = await prisma.enrollment.findFirstOrThrow({ where: { external_id: ids[1] } });
        const logged = await prisma.googleSheetSyncRunItem.findFirstOrThrow({ where: { run_id: applied.body.data.runId, entity_id: String(enrollment.id) } });
        await prisma.enrollment.update({ where: { id: saved.id }, data: {
          total_sessions: (logged.after_snapshot as any).enrollmentData.total_sessions,
          program_metadata: { ...(saved.program_metadata as object), manual_note: 'Cập nhật trên Web' },
        } });

        expect((await rollback().expect(200)).body.data).toMatchObject({ status: 'ROLLED_BACK', rolledBackCount: 2 });
        expect(await prisma.student.count({ where: { external_id: ids[0] } })).toBe(0);
        expect(await prisma.enrollment.count({ where: { external_id: ids[0] } })).toBe(0);
        expect(await prisma.class.count({ where: { class_code: classCode } })).toBe(0);
        expect(await prisma.teacher.count({ where: { code: teacherCode } })).toBe(1);
        expect(await prisma.student.findUnique({ where: { id: student.id } })).toMatchObject({ full_name: 'Tên trước đồng bộ' });
        expect(await prisma.enrollment.findUnique({ where: { id: enrollment.id } })).toMatchObject({
          external_id: null, external_sync_key: null, total_sessions: 10, status: 'STUDYING',
          program_metadata: { manual_note: 'Cập nhật trên Web' },
        });
        await confirm();
      } finally { source.mockRestore(); }
    }, 60_000);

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
          local_file_path: file, source_type: 'LOCAL_FILE', enabled: false, filter_config: { masterStatuses: [] },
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
        await request(app).put(`${root}/JLPT_CARE`).set('Authorization', auth).send({ enabled: true }).expect(200);
        try {
          const scheduled = await new SheetSyncService().syncConfigByCode('JLPT_CARE', { triggerType: 'AUTO' });
          expect(scheduled).toMatchObject({ triggerType: 'AUTO', updatedCount: 1, failedCount: 1 });
          expect(await prisma.googleSheetSyncRun.findUnique({ where: { id: scheduled.runId } }))
            .toMatchObject({ trigger_type: 'AUTO', triggered_by_id: adminId });
        } finally {
          await request(app).put(`${root}/JLPT_CARE`).set('Authorization', auth).send({ enabled: false }).expect(200);
        }
      } finally {
        fs.unlinkSync(file);
        fs.rmdirSync(dir);
      }
    }, 60000);

    it('schedules due sources across flows and preserves each switch', async () => {
      const auth = `Bearer ${adminToken}`;
      const root = '/api/v1/imports/sheet-sync/configs';
      const spreadsheet_url = 'https://docs.google.com/spreadsheets/d/qa-fixture/edit';
      const codes = ['KAIWA', 'JLPT_CARE', 'KAIWA_CARE', 'JLPT_CSKH_ATTENDANCE', 'JLPT_STUDY_REPORT_SAMPLE'];
      const service = new SheetSyncService();
      try {
        for (const code of codes) {
          const result = await request(app).put(`${root}/${code}`).set('Authorization', auth)
            .send({ source_type: 'GOOGLE_SHEET', spreadsheet_url, enabled: true }).expect(200);
          expect(result.body.data.enabled).toBe(true);
        }
        await prisma.googleSheetSyncConfig.updateMany({ where: { code: { in: codes } }, data: { last_synced_at: null } });
        await prisma.googleSheetSyncConfig.update({ where: { code: 'KAIWA' }, data: { last_synced_at: new Date() } });
        const scheduled = jest.spyOn(service, 'syncConfigByCode').mockImplementation(async code => ({
          code, programType: 'KAIWA', skipped: false, totalRows: 0, unchangedRows: 0, createdCount: 0,
          updatedCount: 0, failedCount: 0, byCvht: {}, syncedAt: '',
        }));
        await service.processDueSyncConfigs();
        expect(scheduled.mock.calls.map(([code]) => code).filter(code => codes.includes(code)).sort()).toEqual(codes.slice(1).sort());
        expect(await prisma.googleSheetSyncConfig.count({ where: { code: { in: codes }, enabled: true } })).toBe(codes.length);
      } finally {
        await prisma.googleSheetSyncConfig.updateMany({ where: { code: { in: codes } }, data: { enabled: false } });
      }
    }, 60000);

    it('stops the schedule during an active run and leaves the current run and manual sync available', async () => {
      const code = 'KAIWA';
      const endpoint = `/api/v1/imports/sheet-sync/configs/${code}`;
      const auth = `Bearer ${adminToken}`;
      const spreadsheet_url = 'https://docs.google.com/spreadsheets/d/qa-toggle-schedule/edit';
      const configured = await request(app).put(endpoint).set('Authorization', auth).send({
        source_type: 'GOOGLE_SHEET', spreadsheet_url, enabled: true,
      });
      expect(configured.status).toBe(200);

      const workbook = new ExcelJS.Workbook();
      workbook.addWorksheet('Tổng').getCell('A2').value = 'ID';
      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
      let markStarted!: () => void;
      let finishRun!: () => void;
      const enteredSourceRead = new Promise<void>(resolve => { markStarted = resolve; });
      const waitForDisable = new Promise<void>(resolve => { finishRun = resolve; });
      const service = new SheetSyncService();
      const load = jest.spyOn(service as any, 'loadWorkbookBuffer').mockImplementation(async () => {
        markStarted();
        await waitForDisable;
        return { buffer, sourceLabel: 'qa-toggle-schedule' };
      });
      const running = service.syncConfigByCode(code, { triggerType: 'AUTO' });

      try {
        await Promise.race([enteredSourceRead, running.then(() => { throw new Error('Run ended before the schedule was disabled'); })]);
        const forbidden = await request(app).put(endpoint).set('Authorization', `Bearer ${cvht01Token}`).send({ enabled: false });
        expect(forbidden.status).toBe(403);
        const mixedUpdate = await request(app).put(endpoint).set('Authorization', auth).send({ enabled: false, sync_interval_minutes: 60 });
        expect(mixedUpdate.status).toBe(409);

        const disabled = await request(app).put(endpoint).set('Authorization', auth).send({ enabled: false });
        expect(disabled.status).toBe(200);
        expect(disabled.body.data).toMatchObject({ enabled: false, last_status: 'SYNCING', spreadsheet_url,
          sync_interval_minutes: configured.body.data.sync_interval_minutes });
        await expect(service.syncConfigByCode(code, { triggerType: 'AUTO' })).rejects.toMatchObject({ status: 409 });

        finishRun();
        await expect(running).resolves.toMatchObject({ triggerType: 'AUTO', failedCount: 0 });
        expect(await prisma.googleSheetSyncConfig.findUnique({ where: { code } })).toMatchObject({ enabled: false, last_status: 'SUCCESS' });
        await expect(service.syncConfigByCode(code)).resolves.toMatchObject({ triggerType: 'MANUAL', failedCount: 0 });

        const reenabled = await request(app).put(endpoint).set('Authorization', auth).send({ enabled: true });
        expect(reenabled.status).toBe(200);
        const readSourceTypes = service.getSourceTypeMap.bind(service);
        jest.spyOn(service, 'getSourceTypeMap').mockImplementationOnce(async () => {
          const types = await readSourceTypes();
          await prisma.googleSheetSyncConfig.update({ where: { code }, data: { enabled: false } });
          return types;
        });
        await expect(service.syncConfigByCode(code, { triggerType: 'AUTO' })).rejects.toMatchObject({ status: 409 });
        expect(load).toHaveBeenCalledTimes(2);
      } finally {
        finishRun();
        await running.catch(() => {});
        load.mockRestore();
      }
    }, 60000);

    it('provisions teacher sources by program and keeps existing connections through profile changes', async () => {
      const root = '/api/v1/imports/sheet-sync/configs';
      const auth = `Bearer ${adminToken}`;
      const code = `GV${randomUUID().slice(0, 8)}`.toUpperCase();
      const legacyUrl = 'https://docs.google.com/spreadsheets/d/legacy-teacher/edit';
      const legacy = await prisma.googleSheetSyncConfig.create({ data: {
        code: `LEGACY_${code}`, name: `Lịch dạy ${code}`, program_type: 'KAIWA', flow_type: 'TEACHER_ATTENDANCE',
        target_teacher_code: code, source_type: 'GOOGLE_SHEET', spreadsheet_url: legacyUrl,
        sheet_name: 'Lịch đang dùng', enabled: false,
      } });
      const created = await request(app).post('/api/v1/teachers').set('Authorization', auth)
        .send({ code, name: 'GV kiểm thử đồng bộ', teaching_program: 'KAIWA_AND_JLPT' }).expect(201);
      const teacherId = created.body.data.id;
      const jlptCode = `TEACHER_ATTENDANCE_JLPT_${teacherId}`;
      const sources = await prisma.googleSheetSyncConfig.findMany({ where: { target_teacher_code: code }, orderBy: { id: 'asc' } });
      expect(sources).toMatchObject([
        { id: legacy.id, spreadsheet_url: legacyUrl, sheet_name: 'Lịch đang dùng' },
        { code: jlptCode, program_type: 'JLPT', flow_type: 'JLPT_LEARNING_LOG', local_file_path: null, spreadsheet_url: null, enabled: false },
      ]);
      const nextCode = `${code}NEW`;
      await request(app).patch(`/api/v1/teachers/${teacherId}`).set('Authorization', auth)
        .send({ code: nextCode, teaching_program: 'KAIWA' }).expect(200);
      const list = await request(app).get(root).query({ search: nextCode }).set('Authorization', auth).expect(200);
      expect(list.body.data.configs).toMatchObject([{ id: legacy.id, target_teacher_code: nextCode, is_system_default: true,
        spreadsheet_url: legacyUrl, enabled: false }]);
      await request(app).post(`${root}/${jlptCode}/preview`).set('Authorization', auth).expect(409);
      expect(await prisma.googleSheetSyncConfig.findUnique({ where: { code: jlptCode } }))
        .toMatchObject({ target_teacher_code: nextCode });
      await request(app).post(`${root}/bulk-links`).set('Authorization', auth)
        .send({ mode: 'CREATE', flow_type: 'TEACHER_ATTENDANCE', program_type: 'KAIWA',
          items: [{ url: 'https://docs.google.com/spreadsheets/d/new-teacher/edit', target_teacher_code: nextCode }] }).expect(200);
      expect(await prisma.googleSheetSyncConfig.findUnique({ where: { id: legacy.id } }))
        .toMatchObject({ spreadsheet_url: 'https://docs.google.com/spreadsheets/d/new-teacher/edit' });

      const importedTeacher = await prisma.teacher.create({ data: {
        code: `${code}IMPORT`, name: 'GV nhập trước đó', teaching_program: 'KAIWA',
      } });
      const backfill = await request(app).get(root).query({ search: importedTeacher.code }).set('Authorization', auth).expect(200);
      expect(backfill.body.data.configs).toMatchObject([{ code: `TEACHER_ATTENDANCE_KAIWA_${importedTeacher.id}`,
        target_teacher_code: importedTeacher.code, enabled: false, local_file_path: null }]);
      await request(app).delete(`/api/v1/teachers/${importedTeacher.id}`).set('Authorization', auth).expect(204);
    });

    it('previews and writes only dates and classes assigned to a Kaiwa teacher source', async () => {
      const auth = `Bearer ${adminToken}`;
      const prefix = `TEACHER-SCOPE-${randomUUID().slice(0, 8)}`;
      const teacher = await request(app).post('/api/v1/teachers').set('Authorization', auth)
        .send({ code: prefix, name: prefix, teaching_program: 'KAIWA' }).expect(201);
      const teacherId = teacher.body.data.id;
      const code = `TEACHER_ATTENDANCE_KAIWA_${teacherId}`;
      const root = `/api/v1/imports/sheet-sync/configs/${code}`;
      await request(app).put(root).set('Authorization', auth)
        .send({ sync_year: 2026, sheet_name: '2026 スケジュール' }).expect(200);
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('2026 スケジュール');
      sheet.getCell('H1').value = 'Tháng 9/2026';
      sheet.getCell('H2').value = new Date('2026-09-17T00:00:00Z');
      sheet.getCell('I2').value = new Date('2026-09-18T00:00:00Z');
      for (const index of [0, 1]) {
        const externalId = `${prefix}-${index}`;
        const cls = await prisma.class.create({ data: {
          class_code: externalId, class_name: externalId, program_type: 'KAIWA',
          model_type: 'ONE_TO_ONE', attendance_source: 'LEARNING_SYSTEM',
        } });
        if (index === 0) await prisma.classTeacher.create({ data: {
          teacher_id: teacherId, class_id: cls.id, role: 'MAIN', active: false,
          end_date: new Date('2026-09-17T00:00:00Z'),
        } });
        await prisma.student.create({ data: {
          external_id: externalId, full_name: externalId,
          enrollments: { create: { cs_id: cvht01Id, program_type: 'KAIWA', total_sessions: 20,
            enrollment_classes: { create: { class_id: cls.id, sequence_no: 1 } } } },
        } });
        const row = sheet.getRow(index + 3);
        row.getCell('B').value = externalId;
        row.getCell('C').value = externalId;
        row.getCell('H').value = 'X';
        row.getCell('I').value = 'X';
      }
      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
      const load = jest.spyOn(SheetSyncService.prototype as any, 'loadWorkbookBuffer')
        .mockResolvedValue({ buffer, sourceLabel: 'teacher.xlsx' });
      try {
        const preview = await request(app).post(`${root}/preview`).set('Authorization', auth).expect(200);
        const { previewToken, items } = preview.body.data;
        expect(items).toMatchObject([{ externalId: `${prefix}-0`, fieldDiffs: [{ field: '2026-09-17' }] }]);
        const commit = await request(app).post(`${root}/commit`).set('Authorization', auth)
          .send({ previewToken, selectedItemKeys: [items[0].itemKey] }).expect(200);
        expect(commit.body.data.summary).toMatchObject({ failedCount: 0, createdCount: 1 });
        expect(await prisma.attendance.count({ where: {
          enrollment_class: { enrollment: { student: { external_id: { startsWith: prefix } } } },
        } })).toBe(1);
      } finally {
        load.mockRestore();
      }
    });

    it('writes only the Kaiwa enrollments of the CVHT selected by the source', async () => {
      const root = '/api/v1/imports/sheet-sync/configs';
      const auth = `Bearer ${adminToken}`;
      const workbook = new ExcelJS.Workbook();
      const care = workbook.addWorksheet('1.Chăm sóc');
      const attendance = workbook.addWorksheet('3.Chấm buổi');
      care.getCell('A3').value = 'ID';
      attendance.getCell('A2').value = 'ID';
      attendance.getCell('AC1').value = 'Tháng 9/2026';
      attendance.getCell('AC2').value = new Date('2026-09-17T00:00:00Z');
      const owners = [cvht01Id, cvht02Id];
      const prefix = `SYNC-CVHT-${randomUUID()}`;
      const enrollmentIds: number[] = [];
      for (const [index, owner] of owners.entries()) {
        const externalId = `${prefix}-${index}`;
        const student = await prisma.student.create({ data: {
          external_id: externalId, full_name: externalId,
          enrollments: { create: { cs_id: owner, program_type: 'KAIWA', total_sessions: 20 } },
        }, include: { enrollments: true } });
        enrollmentIds.push(student.enrollments[0].id);
        const careRow = care.getRow(index + 4);
        careRow.getCell('A').value = externalId;
        careRow.getCell('E').value = externalId;
        careRow.getCell('AL').value = 'Trao đổi theo CVHT';
        const attendanceRow = attendance.getRow(index + 3);
        attendanceRow.getCell('A').value = externalId;
        attendanceRow.getCell('B').value = externalId;
        attendanceRow.getCell('K').value = 'Đang học';
        attendanceRow.getCell('AC').value = 'X';
      }
      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
      const defaults = await new SheetSyncService().buildDefaultCvhtMapping();
      const mapping = jest.spyOn(SheetSyncService.prototype, 'buildDefaultCvhtMapping').mockResolvedValue({
        ...defaults, mapping: { ...defaults.mapping, CVHT01: cvht01Id, CVHT02: cvht02Id },
      });
      const load = jest.spyOn(SheetSyncService.prototype as any, 'loadWorkbookBuffer')
        .mockResolvedValue({ buffer, sourceLabel: 'cvht-fixture.xlsx' });
      const codes = ['KAIWA_CARE_CVHT02', 'KAIWA_CSKH_ATTENDANCE_CVHT02'];
      try {
        const denied = await request(app).post(`${root}/KAIWA_CARE_CVHT02/preview`)
          .set('Authorization', `Bearer ${cvht01Token}`);
        expect(denied.status).toBe(403);
        for (const code of codes) {
          const preview = await request(app).post(`${root}/${code}/preview`).set('Authorization', auth);
          expect(preview.status).toBe(200);
          const { items } = preview.body.data;
          expect(items).toMatchObject([{ externalId: `${prefix}-1` }]);
          await request(app).put(`${root}/${code}`).set('Authorization', auth).send({
            source_type: 'GOOGLE_SHEET', spreadsheet_url: 'https://docs.google.com/spreadsheets/d/cvht-fixture/edit', enabled: true,
          }).expect(200);
          const scheduled = await new SheetSyncService().syncConfigByCode(code, { triggerType: 'AUTO' });
          expect(scheduled).toMatchObject({ triggerType: 'AUTO', failedCount: 0 });
        }
        const enrollments = await prisma.enrollment.findMany({
          where: { id: { in: enrollmentIds } }, orderBy: { id: 'asc' },
          include: { enrollment_classes: { include: { attendance: true } } },
        });
        expect(enrollments.map(item => item.exchange_info)).toEqual([null, 'Trao đổi theo CVHT']);
        expect(enrollments.map(item => item.enrollment_classes.flatMap(cls => cls.attendance).length)).toEqual([0, 1]);
      } finally {
        await prisma.googleSheetSyncConfig.updateMany({ where: { code: { in: codes } }, data: { enabled: false } });
        load.mockRestore();
        mapping.mockRestore();
      }
    });
  });
});
