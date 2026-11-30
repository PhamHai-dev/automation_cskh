import ExcelJS from 'exceljs';
import {
  loadOptimizedWorkbook,
  parseKaiwaSheetRows,
  parseJlptAttendedSessions,
  parseJlptSheetRows,
  parseJlptStudyReportWorkbook,
} from '../sheet-sync.parser';

describe('approved workbook column mappings', () => {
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
    expect(row.programMetadata.second_schedule).toBeUndefined();
    expect(row.programMetadata.paid_month).toBeUndefined();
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
