jest.mock('../../../prisma/client', () => ({ prisma: { appSetting: { findUnique: jest.fn() }, user: { findUnique: jest.fn(), findFirst: jest.fn() }, teacher: { findUnique: jest.fn() }, googleSheetSyncConfig: { updateMany: jest.fn(), update: jest.fn() }, googleSheetSyncRun: { create: jest.fn(), update: jest.fn() } } }));
jest.mock('../jlpt-workbook.service', () => ({ JlptWorkbookService: jest.fn() }));
import ExcelJS from 'exceljs';
import { SheetSyncService } from '../sheet-sync.service';
import { prisma } from '../../../prisma/client';
const db = prisma as any;
const config = { id: 7, code: 'NKHT', name: 'Teacher NKHT', flow_type: 'JLPT_LEARNING_LOG', program_type: 'JLPT' };
const data = { errors: [], items: [], unchangedCount: 0, totalCells: 0 };
describe('Legacy NKHT dispatcher safety', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.user.findUnique.mockResolvedValue({ id: 1, active: true, roles: ['ADMIN'] });
    db.user.findFirst.mockResolvedValue({ id: 1, active: true, roles: ['ADMIN'] });
    db.googleSheetSyncConfig.updateMany.mockResolvedValue({ count: 1 });
    db.googleSheetSyncRun.create.mockResolvedValue({ id: 99 });
    db.googleSheetSyncRun.update.mockResolvedValue({});
    db.googleSheetSyncConfig.update.mockResolvedValue({});
  });
  it.each(['run', 'config', 'reporting'])('keeps committed counts and reconciliation warning after %s persistence failure', async stage => {
    const applyLegacySync = jest.fn().mockResolvedValue({ updatedFields: 4, taskCount: 2, unchangedCount: 3 });
    require('../jlpt-workbook.service').JlptWorkbookService.mockImplementation(() => ({ applyLegacySync }));
    if (stage === 'run') db.googleSheetSyncRun.update.mockRejectedValueOnce(new Error('summary unavailable'));
    else db.googleSheetSyncConfig.update.mockRejectedValueOnce(new Error('config unavailable'));
    if (stage === 'reporting') {
      db.googleSheetSyncRun.update.mockRejectedValue(new Error('reporting unavailable'));
      db.googleSheetSyncConfig.update.mockRejectedValue(new Error('reporting unavailable'));
    }
    await expect((new SheetSyncService() as any).executeJlptSync(config, data, ['key'], 1, 'MANUAL', Buffer.from('x'), 2026))
      .rejects.toMatchObject({ status: 502, message: expect.stringContaining('đã commit (4 trường, 2 mục chờ duyệt)') });
    expect(applyLegacySync).toHaveBeenCalledTimes(1);
    expect(db.googleSheetSyncRun.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'PARTIAL_FAILED', updated_count: 4, conflict_count: 2, unchanged_count: 3 }) }));
    expect(db.googleSheetSyncConfig.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ last_status: 'PARTIAL_FAILED' }) }));
  });
  it('requires manual preview token before write', async () => {
    const service = new SheetSyncService() as any;
    service.findConfigByIdOrCode = jest.fn().mockResolvedValue(config);
    await expect(service.commitConfigSync('NKHT', { actorId: 1, selectedItemKeys: ['key'] })).rejects.toMatchObject({ status: 409 });
    expect(db.googleSheetSyncRun.create).not.toHaveBeenCalled();
  });
  it('does not let direct MANUAL sync bypass preview', async () => {
    const service = new SheetSyncService() as any;
    service.findConfigByIdOrCode = jest.fn().mockResolvedValue(config);
    service.getSourceTypeMap = jest.fn().mockResolvedValue({});
    await expect(service.syncConfigByCode('NKHT', { actorId: 1, triggerType: 'MANUAL' })).rejects.toMatchObject({ status: 409 });
    expect(db.googleSheetSyncRun.create).not.toHaveBeenCalled();
  });
  it('requires a saved scheduler actor for a non-master source', async () => {
    const service = new SheetSyncService() as any;
    service.findConfigByIdOrCode = jest.fn().mockResolvedValue({ ...config, sheet_name: 'NKHT N4', enabled: true, source_type: 'GOOGLE_SHEET',
      spreadsheet_url: 'https://docs.google.com/spreadsheets/d/nkht-fixture/edit' });
    service.getSourceTypeMap = jest.fn().mockResolvedValue({});
    service.loadWorkbookBuffer = jest.fn();
    db.appSetting.findUnique.mockResolvedValue(null);
    await expect(service.syncConfigByCode('NKHT', { triggerType: 'AUTO' })).rejects.toMatchObject({ status: 403 });
    expect(service.loadWorkbookBuffer).not.toHaveBeenCalled();
  });
  it('runs scheduled NKHT with its saved admin and sends ambiguous marks for review', async () => {
    const service = new SheetSyncService() as any;
    service.findConfigByIdOrCode = jest.fn().mockResolvedValue({ ...config, sheet_name: 'NKHT N4', sync_year: 2026,
      enabled: true, source_type: 'GOOGLE_SHEET', spreadsheet_url: 'https://docs.google.com/spreadsheets/d/nkht-fixture/edit' });
    service.getSourceTypeMap = jest.fn().mockResolvedValue({});
    service.loadWorkbookBuffer = jest.fn().mockResolvedValue({ buffer: Buffer.from('fixture') });
    db.appSetting.findUnique.mockResolvedValue({ value: 1 });
    const previewLegacySync = jest.fn().mockResolvedValue({ ...data, items: [
      { itemKey: 'pending', action: 'CONFLICT', defaultSelected: true, _payload: { pending: true } },
      { itemKey: 'unchanged', action: 'UNCHANGED', defaultSelected: false },
    ] });
    const applyLegacySync = jest.fn().mockResolvedValue({ updatedFields: 0, taskCount: 1, unchangedCount: 1 });
    require('../jlpt-workbook.service').JlptWorkbookService.mockImplementation(() => ({ previewLegacySync, applyLegacySync }));
    await expect(service.syncConfigByCode('NKHT', { triggerType: 'AUTO' }))
      .resolves.toMatchObject({ triggerType: 'AUTO', conflictCount: 1, updatedCount: 0 });
    expect(applyLegacySync).toHaveBeenCalledWith(expect.anything(), ['pending'], 1, 99, expect.anything());
    expect(db.googleSheetSyncConfig.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ enabled: true }),
    }));
  });
  it('rejects obsolete teacher JLPT inference but not Kaiwa', () => {
    const service = new SheetSyncService() as any;
    expect(() => service.assertLegacyTeacherFlow({ program_type: 'JLPT', flow_type: 'TEACHER_ATTENDANCE' })).toThrow();
    expect(() => service.assertLegacyTeacherFlow({ program_type: 'KAIWA', flow_type: 'TEACHER_ATTENDANCE' })).not.toThrow();
  });
  it('blocks concurrent runs with compare-and-set lock', async () => {
    db.googleSheetSyncConfig.updateMany.mockResolvedValue({ count: 0 });
    await expect((new SheetSyncService() as any).executeJlptSync(config, data, [], 1, 'MANUAL', Buffer.from('x'), 2026)).rejects.toMatchObject({ status: 409 });
    expect(db.googleSheetSyncRun.create).not.toHaveBeenCalled();
  });
  it('records invalid source as FAILED without business write', async () => {
    await expect((new SheetSyncService() as any).executeJlptSync(config, { ...data, errors: ['missing schedule'] }, [], undefined, 'AUTO', Buffer.from('x'), 2026)).rejects.toMatchObject({ status: 409 });
    expect(db.googleSheetSyncRun.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'FAILED', error_message: 'missing schedule' }) }));
  });
  it('does not mutate for inactive actor', async () => {
    db.user.findUnique.mockResolvedValue({ id: 1, active: false, roles: ['ADMIN'] });
    await expect((new SheetSyncService() as any).executeJlptSync(config, data, [], 1, 'MANUAL', Buffer.from('x'), 2026)).rejects.toMatchObject({ status: 403 });
    expect(db.googleSheetSyncConfig.updateMany).not.toHaveBeenCalled();
  });
});

describe('Legacy approval source preflight', () => {
  const source = { source_config_id: 7, source_sync_year: 2026, enrollment_class_id: 70, class_session_id: 700,
    raw_attendance: 'X', source_note: 'note', date: '2026-10-13', start_time: '18:30', session_number: 2 };
  function setupReview() {
    const service = new SheetSyncService() as any;
    service.findConfigByIdOrCode = jest.fn().mockResolvedValue(config);
    service.getSourceTypeMap = jest.fn().mockResolvedValue({});
    service.resolveConfigSourceType = jest.fn().mockReturnValue('LOCAL_FILE');
    service.loadWorkbookBuffer = jest.fn().mockResolvedValue({ buffer: Buffer.from('fixture') });
    const previewLegacySync = jest.fn().mockResolvedValue({ errors: [], items: [{ _payload: { field: { field: 'teacher_status' }, pending: true }, sourceContext: source }] });
    const { JlptWorkbookService } = require('../jlpt-workbook.service');
    JlptWorkbookService.mockImplementation(() => ({ previewLegacySync }));
    return { service, previewLegacySync, snapshot: { ...source, source_config_fingerprint: service.jlptConfigFingerprint(config) } };
  }
  it('accepts unchanged ambiguous source only after reloading it', async () => {
    const { service, snapshot } = setupReview();
    await expect(service.validateJlptReviewSource(snapshot)).resolves.toBeUndefined();
    expect(service.loadWorkbookBuffer).toHaveBeenCalledTimes(1);
  });
  it('blocks changed source note before any approval write', async () => {
    const { service, snapshot, previewLegacySync } = setupReview();
    previewLegacySync.mockResolvedValue({ errors: [], items: [{ _payload: { field: { field: 'teacher_status' }, pending: true }, sourceContext: { ...source, source_note: 'changed' } }] });
    await expect(service.validateJlptReviewSource(snapshot)).rejects.toMatchObject({ status: 409 });
  });
  it('blocks approval if only the raw Sheet marker has changed', async () => {
    const { service, snapshot, previewLegacySync } = setupReview();
    previewLegacySync.mockResolvedValue({ errors: [], items: [{ _payload: { field: { field: 'teacher_status' }, pending: true },
      sourceContext: { ...source, source_note: null, raw_note: '[STATUS:ABSENT_UNAPPROVED_C]' } }] });
    await expect(service.validateJlptReviewSource({ ...snapshot, source_note: null, raw_note: '[STATUS:ABSENT_APPROVED_A]' })).rejects.toMatchObject({ status: 409 });
  });
  it('blocks missing source block instead of approving a stale task', async () => {
    const { service, snapshot, previewLegacySync } = setupReview();
    previewLegacySync.mockResolvedValue({ errors: [], items: [] });
    await expect(service.validateJlptReviewSource(snapshot)).rejects.toMatchObject({ status: 409 });
  });
  it('blocks changed configuration before reading the file', async () => {
    const { service, snapshot } = setupReview();
    await expect(service.validateJlptReviewSource({ ...snapshot, source_config_fingerprint: 'stale' })).rejects.toMatchObject({ status: 409 });
    expect(service.loadWorkbookBuffer).not.toHaveBeenCalled();
  });
});

describe('NKHT remote workbook loading', () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; });
  it('reads all tabs rather than the first three when preferred list is empty', async () => {
    const service = new SheetSyncService() as any;
    const titles = ['Info', 'Setting', '2026 schedule', 'NKHT N4', 'NKHT N3'];
    const fetchMock = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ sheets: titles.map(title => ({ properties: { title } })) }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ valueRanges: titles.map(title => ({ range: `'${title}'!A1`, values: [['header']] })) }) });
    global.fetch = fetchMock as any;
    await service.fetchWorkbookBufferViaSheetsApi('id', 'token', []);
    const request = new URL(fetchMock.mock.calls[1][0]);
    expect(request.searchParams.getAll('ranges')).toHaveLength(5);
    expect(request.searchParams.getAll('ranges').some(range => range.includes('NKHT N3'))).toBe(true);
  });
  it('does not fall back to local source on a remote NKHT network error', async () => {
    const service = new SheetSyncService() as any;
    service.getServiceAccountKey = jest.fn().mockResolvedValue({ key: null });
    global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as any;
    await expect(service.loadWorkbookBuffer({ flow_type: 'JLPT_LEARNING_LOG', source_type: 'GOOGLE_SHEET', spreadsheet_id: 'id', local_file_path: 'old.xlsx' })).rejects.toMatchObject({ status: 502 });
  });
});

test('sets up six manual Kaiwa CVHT sources and keeps the previous CVHT1 connection', async () => {
  jest.clearAllMocks();
  const service = new SheetSyncService() as any;
  service.ensureSchema = jest.fn().mockResolvedValue(undefined);
  service.buildDefaultCvhtMapping = jest.fn().mockResolvedValue({ mapping: { CVHT01: 11, CVHT02: 12, CVHT03: 13 }, defaultCsId: 11 });
  service.doesLocalFileExist = jest.fn().mockReturnValue(true);
  const config = {
    id: 3, code: 'KAIWA_CARE', name: 'Báo cáo & Chăm sóc Kaiwa (1.Chăm sóc)', local_file_path: 'docs/data/hoc_vien/care.xlsx',
    sheet_name: '1.Chăm sóc', flow_type: 'STUDENT_MASTER', default_cs_id: 11, cvht_mapping: { CVHT01: 11 },
  };
  db.googleSheetSyncConfig.create = jest.fn().mockResolvedValue({});
  db.googleSheetSyncConfig.findMany = jest.fn()
    .mockResolvedValueOnce([config])
    .mockResolvedValueOnce([{ ...config, name: 'Chăm sóc nhóm thử nghiệm' }])
    .mockResolvedValueOnce([]);

  await service.ensureDefaultConfigs();
  await service.ensureDefaultConfigs();
  await service.ensureDefaultConfigs();

  expect(db.googleSheetSyncConfig.update).toHaveBeenCalledTimes(1);
  expect(db.googleSheetSyncConfig.update).toHaveBeenCalledWith({
    where: { id: config.id },
    data: { name: 'Nội dung chăm sóc Kaiwa-CVHT1', default_cs_id: 11, cvht_mapping: { CVHT01: 11 } },
  });
  for (const index of [1, 2, 3]) {
    const suffix = index === 1 ? '' : `_CVHT0${index}`;
    const source = { default_cs_id: 10 + index, cvht_mapping: { [`CVHT0${index}`]: 10 + index }, enabled: false,
      ...(index > 1 ? { local_file_path: null } : {}) };
    expect(db.googleSheetSyncConfig.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      ...source, code: `KAIWA_CARE${suffix}`, name: `Nội dung chăm sóc Kaiwa-CVHT${index}`, sheet_name: '1.Chăm sóc',
    }) });
    expect(db.googleSheetSyncConfig.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      ...source, code: `KAIWA_CSKH_ATTENDANCE${suffix}`, name: `Điểm danh CVHT${index} - Kaiwa`, sheet_name: '3.Chấm buổi',
    }) });
  }
});

test('existing JLPT teacher sources are upgraded in place and preview with the full NKHT workbook', async () => {
  jest.clearAllMocks();
  const service = new SheetSyncService() as any;
  const teacher = { id: 505, code: 'JLPT_TEACHER_ATTENDANCE', name: 'GV505', program_type: 'JLPT',
    flow_type: 'TEACHER_ATTENDANCE', local_file_path: 'teacher.xlsx', source_type: 'LOCAL_FILE',
    target_teacher_code: 'GV505', sync_year: 2026, last_status: 'IDLE' };
  db.teacher.findUnique.mockResolvedValue({ id: 1, code: 'GV505', name: 'GV505', active: true, teaching_program: 'JLPT' });
  service.ensureSchema = jest.fn().mockResolvedValue(undefined);
  service.buildDefaultCvhtMapping = jest.fn().mockResolvedValue({ mapping: {}, defaultCsId: 1 });
  service.doesLocalFileExist = jest.fn().mockReturnValue(true);
  service.getSourceTypeMap = jest.fn().mockResolvedValue({});
  db.googleSheetSyncConfig.create = jest.fn().mockResolvedValue({});
  db.googleSheetSyncConfig.findMany = jest.fn().mockResolvedValue([teacher,
    { ...teacher, id: 2, code: 'KAIWA_TEACHER_ATTENDANCE', program_type: 'KAIWA' }]);
  db.googleSheetSyncConfig.findUnique = jest.fn().mockResolvedValue({ ...teacher, flow_type: 'JLPT_LEARNING_LOG' });
  db.googleSheetSyncConfig.updateMany.mockResolvedValue({ count: 1 });

  const workbook = new ExcelJS.Workbook();
  for (const title of ['Info', '2026 スケジュール', 'NKHT N4']) workbook.addWorksheet(title);
  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  service.loadWorkbookBuffer = jest.fn().mockResolvedValue({ buffer, sourceLabel: 'teacher.xlsx' });
  const pending = { itemKey: 'pending', action: 'CONFLICT', previewStatus: 'PENDING_REVIEW', defaultSelected: true,
    fieldDiffs: [{ field: 'teacher_status', label: 'Chuyên cần', sourceValue: 'X', before: 'ATTENDED', after: 'ATTENDED' }],
    _payload: { pending: true } };
  const conflict = { itemKey: 'conflict', action: 'CONFLICT', fieldDiffs: [], defaultSelected: false };
  const unchanged = { itemKey: 'unchanged', action: 'UNCHANGED', fieldDiffs: [], defaultSelected: false };
  const previewLegacySync = jest.fn().mockResolvedValue({ ...data, items: [pending, conflict, unchanged], warnings: [], filteredOutCount: 0 });
  require('../jlpt-workbook.service').JlptWorkbookService.mockImplementation(() => ({ previewLegacySync }));

  const result = await service.previewConfig(teacher.code, { actorId: 1 });
  expect(db.googleSheetSyncConfig.updateMany).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({ id: { in: [505] }, flow_type: 'TEACHER_ATTENDANCE' }),
    data: { flow_type: 'JLPT_LEARNING_LOG' },
  }));
  expect(service.loadWorkbookBuffer).toHaveBeenCalledWith(expect.objectContaining({ id: 505, local_file_path: 'teacher.xlsx' }));
  expect(previewLegacySync).toHaveBeenCalledWith(buffer, 2026, expect.objectContaining({ targetTeacherCode: 'GV505' }));
  expect(result).toMatchObject({ config: { id: 505, flow_type: 'JLPT_LEARNING_LOG' }, previewToken: expect.any(String) });
  expect(result.summary).toMatchObject({ pendingReviewCount: 1, conflictCount: 1 });
  expect(result.items).toMatchObject([
    { classification: 'CONFLICT', previewStatus: 'PENDING_REVIEW', selectable: true, fieldDiffs: [{ sourceValue: 'X', after: 'ATTENDED' }] },
    { previewStatus: 'CONFLICT', selectable: true },
    { previewStatus: 'MATCHED', selectable: false },
  ]);
  expect(result.items[0]).not.toHaveProperty('_payload');
});
