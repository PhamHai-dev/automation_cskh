import ExcelJS from 'exceljs';
import { getStudentSyncPreviewSource } from '../student-sync-preview-source';
import { detectJlptProfileLayout } from '../jlpt-profile-layout';
import { SheetSyncService } from '../sheet-sync.service';
import { studentMasterKey } from '../student-master-sync';
import { verifyJlptBackupProfileLayout } from '../attendance-sheet.util';
import {
  getDefaultGlobalBackupColumnConfig, resolveBackupFieldValue, useCurrentJlptProfileColumns,
  useJlptProfileColumnsForLayout, useKaiwaMasterProfileColumns,
} from '../profile-sheet.util';
import {
  loadOptimizedWorkbook,
  parseKaiwaSheetRows,
  parseJlptAttendedSessions,
  parseJlptSheetRows,
  parseJlptStudyReportWorkbook,
} from '../sheet-sync.parser';

describe('approved workbook column mappings', () => {
  it('uses W for the JLPT teacher name and keeps columns O and S independent', () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Data JLPT_Inhouse');
    for (const [column, label] of Object.entries({
      V: 'Giáo viên', W: 'Tên GV', X: 'Mã GV', Y: 'Mã lớp', Z: 'Tên lớp',
      O: 'Tình trạng tài khoản', S: 'Trạng thái', AA: 'Tóm tắt chung thông tin trao đổi',
    })) ws.getCell(`${column}2`).value = label;
    for (const [column, value] of Object.entries({
      A: 'JLPT1', E: 'Học viên mẫu', J: 'N4', O: 'Deative', Q: 'N4-01', S: 'Chờ lớp',
      V: 'Nhóm giáo viên', W: 'Tên từ sheet', X: 'GV1', Y: 'N4A', Z: 'Lớp N4 A',
      AA: 'Nội dung chăm sóc', AG: 'Theo dõi', AN: 79, AX: 89, BF: 'Đỗ',
    })) ws.getCell(`${column}3`).value = value;
    expect(parseJlptSheetRows(wb)[0]).toMatchObject({
      teacherName: 'Tên từ sheet', teacherCode: 'GV1', classCode: 'N4A', className: 'Lớp N4 A',
      activeState: 'Deactive', status: 'WAITING_CLASS', courseCode: 'N4-01',
    });
    expect(parseJlptSheetRows(wb, ws.name, undefined, 2, undefined, { careOnly: true })[0]).toMatchObject({
      exchangeInfo: 'Nội dung chăm sóc', programMetadata: { test_scores: { l1: '79', l11: '89' }, exam_result: 'Đỗ' },
    });
    expect(getStudentSyncPreviewSource(ws, 2, 3, 'JLPT', 'sheet_teacher_name')?.sourceCell.address).toBe('W3');
    expect(getStudentSyncPreviewSource(ws, 2, 3, 'JLPT_CARE', 'care_log_1')?.sourceCell.address).toBe('AG3');
    const config = useJlptProfileColumnsForLayout(getDefaultGlobalBackupColumnConfig().JLPT.profile, detectJlptProfileLayout(ws.getRow(2)));
    const fields = ['meta.active_state', 'enr.status_label', 'teacher.name', 'teacher.code', 'class.class_code',
      'class.class_name', 'enr.exchange_info', 'test.11', 'meta.exam_result'];
    expect(fields.map(field => config.columns.find(({ fieldKey }) => fieldKey === field)?.colLetter))
      .toEqual(['O', 'S', 'W', 'X', 'Y', 'Z', 'AA', 'AX', 'BF']);
  });

  it('aligns JLPT master, care, preview and backup with the expanded profile header', () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Data JLPT_Inhouse');
    for (const [column, label] of Object.entries({
      W: 'Mã GV', X: 'Mã lớp', Y: 'Tên lớp', Z: 'Tóm tắt chung thông tin trao đổi',
      AM: 'Kiểm tra lần 1', AW: 'Kiểm tra lần 11',
    })) ws.getCell(`${column}2`).value = label;
    for (const [column, value] of Object.entries({
      A: 'J001', E: 'JLPT Student', J: 'N4CB', V: 'Giáo viên mẫu', W: 'GV505', X: 'N4ABC', Y: 'Lớp N4ABC',
      Z: 'Trao đổi mới', AC: 130, AD: 'Đã thi', AF: 'Mốc buổi 1', AM: 70, AT: 88, AU: 89, AV: 90, AW: 91,
      AX: 'Hỗ trợ 1', AZ: 'Hỗ trợ 3', BA: 'Tái tục', BB: 'N4-LATEST', BD: 'Đã đăng ký', BE: 'Đỗ',
    })) ws.getCell(`${column}3`).value = value;

    const [master] = parseJlptSheetRows(wb);
    expect(master).toMatchObject({ teacherName: 'Giáo viên mẫu', teacherCode: 'GV505', classCode: 'N4ABC',
      className: 'Lớp N4ABC', exchangeInfo: null, totalAttended: null, remainingSessions: null, careLogs: [] });
    const [care] = parseJlptSheetRows(wb, ws.name, undefined, 2, undefined, { careOnly: true });
    expect(care).toMatchObject({
      classCode: 'N4ABC', exchangeInfo: 'Trao đổi mới',
      careLogs: [expect.objectContaining({ after_session_number: 1, content: 'Mốc buổi 1' })],
      programMetadata: {
        exam_score: 130, exam_status: 'Đã thi', exam_result: 'Đỗ', latest_class_code: 'N4-LATEST',
        renewal_note: 'Tái tục', exam_registration: 'Đã đăng ký',
        test_scores: { l1: '70', l8: '88', l9: '89', l10: '90', l11: '91' },
        special_support: { l1: 'Hỗ trợ 1', l3: 'Hỗ trợ 3' },
      },
    });
    expect(getStudentSyncPreviewSource(ws, 2, 3, 'JLPT', 'teacher_code')).toMatchObject({
      sourceCell: { address: 'W3', header: 'Mã GV' }, sourceValue: 'GV505',
    });
    expect(getStudentSyncPreviewSource(ws, 2, 3, 'JLPT_CARE', 'test_scores')?.sourceCell.address).toBe('AM3:AW3');
    const config = useCurrentJlptProfileColumns(getDefaultGlobalBackupColumnConfig().JLPT.profile);
    const col = (field: string) => config.columns.find(({ fieldKey }) => fieldKey === field)?.colLetter;
    expect(['teacher.code', 'class.class_code', 'class.class_name', 'test.8', 'test.11',
      'special.1', 'meta.exam_result'].map(col)).toEqual(['W', 'X', 'Y', 'AT', 'AW', 'AX', 'BE']);
  });

  it('keeps the old JLPT class and care column positions for legacy workbooks', () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Data JLPT_Inhouse');
    ws.getCell('W2').value = 'Mã lớp';
    ws.getCell('X2').value = 'Tên lớp';
    ws.getCell('A3').value = 'J001';
    ws.getCell('E3').value = 'JLPT Student';
    ws.getCell('W3').value = 'N4LEGACY';
    ws.getCell('X3').value = 'Lớp cũ';
    ws.getCell('Y3').value = 'Trao đổi cũ';
    ws.getCell('AR3').value = 77;
    ws.getCell('AS3').value = 'Hỗ trợ cũ';
    ws.getCell('AZ3').value = 'Đỗ';
    const [row] = parseJlptSheetRows(wb, ws.name, undefined, 2, undefined, { careOnly: true });
    expect(row).toMatchObject({ teacherCode: null, classCode: 'N4LEGACY', className: 'Lớp cũ', exchangeInfo: 'Trao đổi cũ',
      programMetadata: { test_scores: { l7: '77' }, special_support: { l1: 'Hỗ trợ cũ' }, exam_result: 'Đỗ' } });
    expect(getStudentSyncPreviewSource(ws, 2, 3, 'JLPT', 'class_code')?.sourceCell.address).toBe('W3');
    expect(getStudentSyncPreviewSource(ws, 2, 3, 'JLPT_CARE', 'exam_result')?.sourceCell.address).toBe('AZ3');
  });

  it('rejects a Google backup target with shifted JLPT profile columns', async () => {
    const ws = new ExcelJS.Workbook().addWorksheet('Data JLPT_Inhouse');
    ws.getCell('W2').value = 'Tên GV';
    ws.getCell('X2').value = 'Mã GV';
    const oldHeaders = Array.from({ length: 25 }, () => '');
    oldHeaders[22] = 'Mã GV';
    oldHeaders[23] = 'Mã lớp';
    oldHeaders[24] = 'Tên lớp';
    const fetchMock = jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ sheets: [{ properties: { title: ws.name } }] })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ values: [oldHeaders] })));
    try {
      await expect(verifyJlptBackupProfileLayout('backup-id', 'test-token', ws, 2))
        .rejects.toMatchObject({ status: 409 });
    } finally {
      fetchMock.mockRestore();
    }
  });

  it('maps only approved Kaiwa Tổng profile/class columns and ignores care and discarded columns', () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Tổng');
    ws.getRow(2).values = Array.from({ length: 77 }, (_, i) => i + 1);
    ws.getCell('A2').value = 'ID';
    ws.getCell('E2').value = 'Họ tên HV';
    ws.getRow(3).values = Array.from({ length: 77 }, () => null);
    ws.getCell('A3').value = 'K001';
    ws.getCell('E3').value = 'Test Student';
    ws.getCell('I3').value = 'Thường';
    ws.getCell('N3').value = 20;
    ws.getCell('U3').value = new Date('2026-01-01');
    ws.getCell('W3').value = new Date('2026-02-01');
    ws.getCell('AE3').value = 'T2-T4';
    ws.getCell('K3').value = 'KAIWA-01';
    ws.getCell('M3').value = 'Kaiwa 5';
    ws.getCell('AF3').value = 'Tên giáo viên mẫu';
    ws.getCell('AH3').value = 'Lớp trước\nLớp hiện tại\n';
    ws.getCell('AM3').value = { text: 'Báo cáo', hyperlink: 'https://docs.google.com/spreadsheets/d/report/edit' };
    ws.getCell('AA3').value = '20:00';
    ws.getCell('AI3').value = 'Học viên mẫu Kaiwa 01 - Kaiwa 5 (24/06/2024) - 001';
    ws.getCell('AJ3').value = 7;
    ws.getCell('BF3').value = 5;
    ws.getCell('BG3').value = 2026;
    ws.getCell('BJ3').value = new Date('2026-03-01');
    ws.getCell('BU3').value = 99;
    ws.getCell('BY3').value = 4;

    const [row] = parseKaiwaSheetRows(wb, 'Tổng', 2);
    expect(row.isKaiwaMasterOnly).toBe(true);
    expect(row.isKaiwaCareOnly).toBe(false);
    expect(row.totalAttended).toBeNull();
    expect(row.courseContent).toBe('Thường');
    expect(row.programMetadata.tuition_fee).toBeUndefined();
    expect(row.attendedPreviousYears).toBe(0);
    expect(row.programMetadata.attended_previous_years_raw).toBeUndefined();
    expect(row.schedulePattern).toBe('24');
    expect(row.careLogs).toEqual([]);
    expect(row).toMatchObject({
      packageCode: 'KAIWA-01', level: 'Kaiwa 5', classCode: 'Lớp hiện tại', teacherName: 'Tên giáo viên mẫu',
      studyReportUrl: 'https://docs.google.com/spreadsheets/d/report/edit',
      programMetadata: { kaiwa_class_name: 'Lớp trước\nLớp hiện tại', sheet_teacher_name: 'Tên giáo viên mẫu' },
    });
    ws.getCell('AH3').value += '\nLớp mới';
    expect(parseKaiwaSheetRows(wb)[0].classCode).toBe('Lớp mới');
    expect(row.programMetadata.second_schedule).toBeUndefined();
    expect(row.programMetadata.paid_month).toBeUndefined();
  });

  it('backs up Kaiwa care and master columns without exporting the internal learning source', () => {
    const config = getDefaultGlobalBackupColumnConfig().KAIWA.profile;
    const master = useKaiwaMasterProfileColumns(config);
    const careFieldCols = ['teacher.name', 'class.class_name', 'enr.exchange_info', 'enr.callback_note', 'enr.study_report_url', 'care.1'];
    expect(careFieldCols.map(field => config.columns.find(({ fieldKey }) => fieldKey === field)?.colLetter))
      .toEqual(['AF', 'AH', 'AL', 'AM', 'AK', 'AO']);
    expect(careFieldCols.map(field => master.columns.find(({ fieldKey }) => fieldKey === field)?.colLetter))
      .toEqual(['AF', 'AH', 'AK', 'AL', 'AM', 'AO']);
    const context = {
      profile: true, enrollment: { program_type: 'KAIWA', program_metadata: {
        learning_source: 'Nhập tay', sheet_teacher_name: 'Tên từ AF', kaiwa_class_name: 'Cũ\nMới',
      } },
    } as Parameters<typeof resolveBackupFieldValue>[1];
    expect(resolveBackupFieldValue('meta.learning_source', context).hasValue).toBe(false);
    expect(resolveBackupFieldValue('class.class_name', context).value).toBe('Cũ\nMới');
    expect(resolveBackupFieldValue('teacher.name', context).value).toBe('Tên từ AF');
  });

  it('refreshes the Kaiwa class name on a locked enrollment and retains Web-edited fields', async () => {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('Tổng');
    sheet.getCell('A3').value = 'KAIWA1';
    sheet.getCell('E3').value = 'Tên khác trên nguồn';
    sheet.getCell('K3').value = 'K01';
    sheet.getCell('AH3').value = 'Lớp cũ\nLớp mới';
    const [row] = parseKaiwaSheetRows(wb);
    const metadata = { kaiwa_class_name: 'Lớp cũ', learning_source: 'Giới thiệu' };
    const enrollment = { id: 4, external_sync_key: studentMasterKey(row), program_metadata: metadata };
    const update = jest.fn();
    const tx = {
      student: { findMany: jest.fn().mockResolvedValue([{ id: 2, enrollments: [enrollment] }]) },
      googleSheetRowState: { findUnique: jest.fn(), upsert: jest.fn() },
      enrollment: { update },
    };
    const service = new SheetSyncService();
    const apply = () => service['applyStudentMasterRow'](tx as any, 1, row, 'row-hash', 8);
    const result = await apply();
    expect(update).toHaveBeenCalledWith({
      where: { id: 4 },
      data: { program_metadata: { ...metadata, kaiwa_class_name: 'Lớp cũ\nLớp mới' } },
    });
    expect(result?.beforeSnapshot).toMatchObject({ masterMetadata: { kaiwa_class_name: { present: true, value: 'Lớp cũ' } } });
    metadata.kaiwa_class_name = 'Lớp cũ\nLớp mới';
    expect(await apply()).toBeNull();
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('maps Kaiwa 1.Chăm sóc (isKaiwaCareOnly) cols AI..BH and preserves raw text in AI', () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('1.Chăm sóc');
    ws.getCell('A3').value = 'ID';
    ws.getCell('E3').value = 'Họ tên HV';
    ws.getCell('K3').value = 'Gói học';
    ws.getCell('AK3').value = 'Báo cáo học tập';

    ws.getCell('A4').value = 'KAIWA_SAMPLE_01';
    ws.getCell('E4').value = 'Học viên mẫu Kaiwa 01';
    ws.getCell('K4').value = 'CKAI451030JP';
    ws.getCell('AI4').value = 'Học viên mẫu Kaiwa 01 - Kaiwa 5 (24/06/2024) - 001';
    ws.getCell('AJ4').value = 54;
    ws.getCell('AK4').value = {
      text: 'Học viên mẫu Kaiwa 01',
      hyperlink: 'https://docs.google.com/spreadsheets/d/1x1kTestSheetId/edit',
    } as any;
    ws.getCell('AL4').value = 'Trao đổi tiến độ tốt';
    ws.getCell('AM4').value = 'Gọi lại thứ 6';
    ws.getCell('AN4').value = 'Cần lưu ý lịch thi';
    ws.getCell('AO4').value = 'Buổi 1 phản hồi tích cực';
    ws.getCell('BC4').value = 'Buổi 90 hoàn thành xuất sắc';
    ws.getCell('BD4').value = 'Đã chăm sóc sau kết thúc';
    ws.getCell('BF4').value = new Date('2024-03-26');
    ws.getCell('BH4').value = new Date('2024-03-27');

    const [row] = parseKaiwaSheetRows(wb, '1.Chăm sóc', 3);
    expect(row.isKaiwaCareOnly).toBe(true);
    expect(row.isKaiwaMasterOnly).toBe(false);
    expect(row.externalId).toBe('KAIWA_SAMPLE_01');
    expect(row.fullName).toBe('Học viên mẫu Kaiwa 01');
    expect(row.packageCode).toBe('CKAI451030JP');
    expect(row.programMetadata.attended_previous_years_raw).toBe('Học viên mẫu Kaiwa 01 - Kaiwa 5 (24/06/2024) - 001');
    expect(row.attendedPreviousYears).toBe(0);
    expect(row.totalAttended).toBeNull();
    expect(row.studyReportUrl).toBe('https://docs.google.com/spreadsheets/d/1x1kTestSheetId/edit');
    expect(row.exchangeInfo).toBe('Trao đổi tiến độ tốt');
    expect(row.callbackNote).toBe('Gọi lại thứ 6');
    expect(row.hotIssueNote).toBe('Cần lưu ý lịch thi');
    expect(row.postCourseCare).toBe('Đã chăm sóc sau kết thúc');
    expect(row.handedOverAt).toBe('2024-03-26');
    expect(row.accountCreatedAt).toBe('2024-03-27');
    expect(row.careLogs).toHaveLength(2);
    expect(row.careLogs[0].after_session_number).toBe(1);
    expect(row.careLogs[1].after_session_number).toBe(90);
  });

  it('parses a JLPT study report workbook with a detected header and attendance totals', async () => {
    const source = new ExcelJS.Workbook();
    const sheet = source.addWorksheet('Chuyên cần HV');
    sheet.getRow(4).values = ['Mã lớp', 'Họ và tên', 'Số buổi tham gia', 'Tổng số buổi đã điểm danh', 'Tỷ lệ tham gia'];
    sheet.getRow(5).values = ['JLPT_SAMPLE_CLASS', 'JLPT Sample Student', 14, 14, 1];

    const workbook = await loadOptimizedWorkbook(Buffer.from(await source.xlsx.writeBuffer()), ['Chuyên cần HV']);
    const report = parseJlptStudyReportWorkbook(workbook, 'Chuyên cần HV');
    expect(report.sheetName).toBe('Chuyên cần HV');
    expect(report.jlptChuyenCanRows).toEqual([
      expect.objectContaining({
        classCode: 'JLPT_SAMPLE_CLASS',
        studentName: 'JLPT Sample Student',
        attendedSessions: 14,
        totalMarkedSessions: 14,
        attendanceRate: 1,
      }),
    ]);
  });

  it('uses aggregate JLPT cells only for reconciliation, not profile attendance persistence', () => {
    const wb = new ExcelJS.Workbook();
    const dht = wb.addWorksheet('Điểm học tập');
    dht.getCell('A3').value = 'J001';
    dht.getCell('I3').value = 2;
    const cb = wb.addWorksheet('Chấm buổi');
    cb.getCell('B3').value = 'J001';
    cb.getCell('L3').value = 6;
    expect(parseJlptAttendedSessions(wb).get('J001')).toBe(6);

    const master = wb.addWorksheet('Data JLPT_Inhouse');
    master.getCell('A2').value = 'ID';
    master.getCell('E2').value = 'Họ tên HV';
    master.getCell('A3').value = 'J001';
    master.getCell('E3').value = 'JLPT Student';
    master.getRow(3).getCell(9).value = '1-n';
    master.getRow(3).getCell(10).value = 'N4CB';
    master.getRow(3).getCell(11).value = 4000000;
    master.getRow(3).getCell(17).value = 'N4VIP16';
    const [row] = parseJlptSheetRows(wb, 'Data JLPT_Inhouse', 'Setting', 2);
    expect(row.totalAttended).toBeNull();
    expect(row.remainingSessions).toBeNull();
    expect(row.attendedPreviousYears).toBe(0);
    expect(row.classModel).toBe('1-n');
    expect(row.level).toBeNull();
    expect(row.packageCode).toBe('N4CB');
    expect(row.courseCode).toBe('N4VIP16');
    expect(row.courseContent).toBeNull();
    expect(row.programMetadata.tuition_fee).toBe(4000000);
  });
});
