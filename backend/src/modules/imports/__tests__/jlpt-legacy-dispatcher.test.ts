jest.mock('../../../prisma/client', () => ({ prisma: { user: { findUnique: jest.fn(), findFirst: jest.fn() }, googleSheetSyncConfig: { updateMany: jest.fn(), update: jest.fn() }, googleSheetSyncRun: { create: jest.fn(), update: jest.fn() } } }));
jest.mock('../jlpt-workbook.service', () => ({ JlptWorkbookService: jest.fn() }));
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
  it('blocks scheduled NKHT even if an older configuration still has enabled=true', async () => {
    const service = new SheetSyncService() as any;
    service.findConfigByIdOrCode = jest.fn().mockResolvedValue({ ...config, enabled: true, source_type: 'GOOGLE_SHEET',
      spreadsheet_url: 'https://docs.google.com/spreadsheets/d/nkht-fixture/edit' });
    service.getSourceTypeMap = jest.fn().mockResolvedValue({});
    service.loadWorkbookBuffer = jest.fn();
    await expect(service.syncConfigByCode('NKHT', { triggerType: 'AUTO' })).rejects.toMatchObject({ status: 409 });
    expect(service.loadWorkbookBuffer).not.toHaveBeenCalled();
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
