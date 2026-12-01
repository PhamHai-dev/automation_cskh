jest.mock('../imports.service', () => ({ ImportsService: jest.fn() }));
jest.mock('../sheet-sync.service', () => ({ SheetSyncService: jest.fn() }));
jest.mock('../sheet-backup.service', () => ({ SheetBackupService: jest.fn() }));
jest.mock('../jlpt-workbook.service', () => ({ JlptWorkbookService: jest.fn() }));
jest.mock('../jlpt-backup.service', () => ({ JlptBackupService: jest.fn().mockImplementation(() => ({ preview: mockPreview, getLayout: mockGetLayout, saveLayout: mockSaveLayout })) }));
jest.mock('../../../middlewares/auth.middleware', () => {
  const actual = jest.requireActual('../../../middlewares/auth.middleware');
  return { ...actual, authenticate: (req: any, res: any, next: any) => {
    const role = req.headers['x-test-role'];
    if (!role) return res.status(401).json({ message: 'Unauthorized' });
    req.user = { id: 9, roles: [role] }; next();
  } };
});
import express from 'express';
import request from 'supertest';
import { importsRouter } from '../imports.routes';
import { AppError } from '../../../middlewares/error.middleware';
const mockPreview = jest.fn(), mockGetLayout = jest.fn(), mockSaveLayout = jest.fn();
const app = express(); app.use(express.json()); app.use('/imports', importsRouter);
app.use((error: any, _req: any, res: any, _next: any) => res.status(error.status || 500).json({ message: error.message }));
beforeEach(() => { jest.clearAllMocks(); mockPreview.mockResolvedValue({ config_id: 1, changed_cells: 0, ranges: [], pending_count: 2, warnings: [], preview_token: 'test-only' }); });
// Real Express route/controller/role middleware; authentication and service/DB/Google are isolated.
describe('NKHT backup HTTP contracts (isolated services)', () => {
  it('requires authentication', async () => {
    await request(app).post('/imports/sheet-backup/configs/1/jlpt-preview').expect(401);
    expect(mockPreview).not.toHaveBeenCalled();
  });
  it('denies teacher-only role on all NKHT-specific endpoints', async () => {
    await request(app).post('/imports/sheet-backup/configs/1/jlpt-preview').set('x-test-role', 'TEACHER').expect(403);
    await request(app).get('/imports/sheet-backup/configs/1/jlpt-layout').set('x-test-role', 'TEACHER').expect(403);
    await request(app).put('/imports/sheet-backup/configs/1/jlpt-layout').set('x-test-role', 'TEACHER').send({}).expect(403);
    expect(mockPreview).not.toHaveBeenCalled(); expect(mockGetLayout).not.toHaveBeenCalled(); expect(mockSaveLayout).not.toHaveBeenCalled();
  });
  it.each(['ADMIN', 'MANAGE', 'CS'])('passes authenticated %s actor and actual preview envelope', async role => {
    const res = await request(app).post('/imports/sheet-backup/configs/1/jlpt-preview').set('x-test-role', role).expect(200);
    expect(res.body).toMatchObject({ data: { config_id: 1, changed_cells: 0, pending_count: 2 }, meta: null });
    expect(mockPreview).toHaveBeenCalledWith(1, { id: 9, roles: [role] });
  });
  it('preserves scope-denied response without fabricated preview', async () => {
    mockPreview.mockRejectedValue(new AppError(403, 'outside scope'));
    const res = await request(app).post('/imports/sheet-backup/configs/1/jlpt-preview').set('x-test-role', 'CS').expect(403);
    expect(res.body.data).toBeUndefined();
  });
  it('rejects malformed config ID and internal layout fields before service', async () => {
    await request(app).post('/imports/sheet-backup/configs/1junk/jlpt-preview').set('x-test-role', 'ADMIN').expect(400);
    await request(app).put('/imports/sheet-backup/configs/1/jlpt-layout').set('x-test-role', 'ADMIN').send({ class_ids: [1], owned_ranges: [], approval: { actor_id: 9 } }).expect(400);
    expect(mockPreview).not.toHaveBeenCalled(); expect(mockSaveLayout).not.toHaveBeenCalled();
  });
});
