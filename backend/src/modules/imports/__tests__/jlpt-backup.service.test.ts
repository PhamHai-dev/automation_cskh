jest.mock('../../../prisma/client', () => ({ prisma: { programSheetBackupConfig: { findUnique: jest.fn(), findMany: jest.fn() }, googleSheetSyncConfig: { findMany: jest.fn() }, appSetting: { findUnique: jest.fn() }, user: { findUnique: jest.fn() }, $transaction: jest.fn(), auditLog: { create: jest.fn() } } }));
jest.mock('../sheet-sync.service', () => ({ SheetSyncService: jest.fn() }));
jest.mock('../attendance-sheet.util', () => ({ verifyTargetSpreadsheetSecurity: jest.fn() }));
jest.mock('../jlpt-backup.repository', () => ({ jlptBackupCsScope: jest.fn(), readJlptBackupSnapshot: jest.fn() }));
import { prisma } from '../../../prisma/client';
import { JlptBackupService } from '../jlpt-backup.service';
import { jlptBackupCsScope } from '../jlpt-backup.repository';
const db = prisma as any;
const actor = { id: 1, roles: ['ADMIN'] } as any;
const config = { id: 1, program_type: 'TEACHER_JLPT', cs_user_id: 1, backup_year: 2026, target_spreadsheet_url: 'target', require_private_sheet: true };
function setup() {
  jest.resetAllMocks(); (jlptBackupCsScope as jest.Mock).mockImplementation(async (a: any) => { if (a.roles.includes('TEACHER') && a.roles.length === 1) throw new Error('403'); return a.roles.includes('ADMIN') ? null : [a.id]; });
  db.programSheetBackupConfig.findUnique.mockResolvedValue(config); db.programSheetBackupConfig.findMany.mockResolvedValue([]); db.googleSheetSyncConfig.findMany.mockResolvedValue([]);
  db.appSetting.findUnique.mockResolvedValue({ value: { class_ids: [7], owned_ranges: ["'Info'!A47:C48"] } });
  db.auditLog.create.mockResolvedValue({});
  const service = new JlptBackupService({ extractSpreadsheetId: (url: string) => url?.split('#')[0] } as any) as any;
  service.prepare = jest.fn().mockResolvedValue({ signature: 'same', changes: [{ range: "'Info'!A47", before: '', after: 'class' }], pendingCount: 2, warnings: [], configHash: 'cfg' });
  return service;
}
describe('NKHT backup guarded service (mocked DB/network)', () => {
  it('preview is read-only and reports actual ranges/pending', async () => {
    const s = setup(), result = await s.preview(1, actor);
    expect(result).toMatchObject({ config_id: 1, changed_cells: 1, pending_count: 2 }); expect(result.preview_token).toBeTruthy();
    expect(db.$transaction).not.toHaveBeenCalled(); expect(db.auditLog.create).not.toHaveBeenCalled();
  });
  it('blocks source=target even with another gid', async () => {
    const s = setup(); db.googleSheetSyncConfig.findMany.mockResolvedValue([{ spreadsheet_url: 'target#gid=123' }]);
    await expect(s.preview(1, actor)).rejects.toThrow(/spreadsheet ID/); expect(s.prepare).not.toHaveBeenCalled();
  });
  it('denies TEACHER role before snapshot', async () => {
    const s = setup(); await expect(s.preview(1, { id: 1, roles: ['TEACHER'] })).rejects.toThrow('403'); expect(s.prepare).not.toHaveBeenCalled();
  });
  it('requires current actor-bound token; manual run-all cannot bypass', async () => {
    const s = setup(); await expect(s.run(1, actor)).rejects.toThrow(/xem trước/);
    const preview = await s.preview(1, actor); await expect(s.run(1, { id: 2, roles: ['ADMIN'] }, { preview_token: preview.preview_token })).rejects.toThrow(/xem trước/);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it('rejects expired token without Google writes', async () => {
    const s = setup(), preview = await s.preview(1, actor), now = Date.now();
    const spy = jest.spyOn(Date, 'now').mockReturnValue(now + 11 * 60 * 1000);
    try { await expect(s.run(1, actor, { preview_token: preview.preview_token })).rejects.toThrow(/xem trước/); } finally { spy.mockRestore(); }
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it('blocks AUTO without approved ranges or active approving user', async () => {
    const s = setup(); await expect(s.run(1, undefined, { triggerType: 'AUTO' })).rejects.toThrow(/chưa được duyệt/);
    db.appSetting.findUnique.mockResolvedValue({ value: { class_ids: [7], owned_ranges: [], approval: { actor_id: 1, config_hash: 'x' } } });
    db.user.findUnique.mockResolvedValue({ active: false }); await expect(s.run(1, undefined, { triggerType: 'AUTO' })).rejects.toThrow(/không còn hoạt động/);
  });
  it('denies CS config outside owner/team and invalid backup year', async () => {
    const s = setup(); await expect(s.preview(1, { id: 2, roles: ['CS'] })).rejects.toThrow(/ngoài phạm vi/);
    db.programSheetBackupConfig.findUnique.mockResolvedValue({ ...config, backup_year: null }); await expect(s.preview(1, actor)).rejects.toThrow(/chọn năm/);
  });
  it('fails on target lock and never prepares/writes', async () => {
    const s = setup(), p = await s.preview(1, actor); s.prepare.mockClear();
    db.$transaction.mockImplementation(async (cb: any) => cb({ $queryRaw: jest.fn().mockResolvedValue([{ acquired: 0 }]) }));
    await expect(s.run(1, actor, { preview_token: p.preview_token })).rejects.toThrow(/đang được backup/); expect(s.prepare).not.toHaveBeenCalled();
  });
});

it('rejects changed target/Web after preview and always releases target lock', async () => {
  const s = setup(), p = await s.preview(1, actor), layout = (await db.appSetting.findUnique()).value;
  s.prepare.mockResolvedValue({ signature: 'changed' });
  const raw = jest.fn().mockResolvedValue([{ acquired: 1 }]);
  db.$transaction.mockImplementation(async (cb: any) => cb({ $queryRaw: raw, googleSheetSyncConfig: db.googleSheetSyncConfig, programSheetBackupConfig: { findUnique: jest.fn().mockResolvedValue(config) }, appSetting: { findUnique: jest.fn().mockResolvedValue({ value: layout }) } }));
  await expect(s.run(1, actor, { preview_token: p.preview_token })).rejects.toThrow(/đổi sau preview/);
  expect(raw).toHaveBeenCalledTimes(4);
});

it('rejects a destination configured for another backup exporter', async () => {
  const s = setup(); db.programSheetBackupConfig.findMany.mockResolvedValue([{ target_spreadsheet_url: 'target#gid=9' }]);
  await expect(s.preview(1, actor)).rejects.toThrow(/cấu hình backup khác/);
  expect(s.prepare).not.toHaveBeenCalled();
});

it('commits one RAW request, persists checksum/mapping/approval and audits actual cells', async () => {
  const s = setup(), p = await s.preview(1, actor), layout = (await db.appSetting.findUnique()).value;
  const fs = require('fs');
  const spies = [jest.spyOn(fs, 'mkdirSync').mockImplementation(() => undefined), jest.spyOn(fs, 'chmodSync').mockImplementation(() => undefined), jest.spyOn(fs, 'renameSync').mockImplementation(() => undefined), jest.spyOn(fs, 'existsSync').mockReturnValue(false), jest.spyOn(fs, 'readFileSync').mockReturnValue(Buffer.from('isolated backup bytes'))];
  const network = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true } as any);
  const raw = jest.fn().mockResolvedValue([{ acquired: 1 }]), updateLayout = jest.fn().mockResolvedValue({}), updateConfig = jest.fn().mockResolvedValue({});
  const writeFile = jest.fn().mockResolvedValue(undefined);
  s.prepare.mockResolvedValue({ signature: 'same', changes: [{ range: "'Info'!A47", before: '', after: '=plain text' }], dataCells: [{ range: "'Info'!A47", before: '', after: '=plain text' }], pendingCount: 2, warnings: [], configHash: 'cfg', mapping: [{ class_id: 7 }], classes: [{ students: [{}] }], token: 'mock-only', workbook: { getWorksheet: () => ({ getCell: () => ({ value: '' }) }), xlsx: { writeFile } } });
  db.$transaction.mockImplementation(async (cb: any) => cb({ $queryRaw: raw, googleSheetSyncConfig: db.googleSheetSyncConfig, programSheetBackupConfig: { findUnique: jest.fn().mockResolvedValue(config), update: updateConfig }, appSetting: { findUnique: jest.fn().mockResolvedValue({ value: layout }), update: updateLayout }, auditLog: db.auditLog }));
  try {
    const result = await s.run(1, actor, { preview_token: p.preview_token, approve_auto_ranges: true });
    expect(result).toMatchObject({ status: 'SUCCESS', pending_count: 2, updatedCellsCount: 1, ranges: ["'Info'!A47"] });
    expect(network).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(network.mock.calls[0][1]?.body))).toEqual({ valueInputOption: 'RAW', data: [{ range: "'Info'!A47", values: [['=plain text']] }] });
    expect(updateLayout.mock.calls[0][0].data.value).toMatchObject({ initialized: true, last_file_hash: expect.stringMatching(/^[a-f0-9]{64}$/), approval: { actor_id: 1, config_hash: 'cfg' }, last_mapping: [{ class_id: 7 }] });
    expect(writeFile).toHaveBeenCalledTimes(1); expect(db.auditLog.create).toHaveBeenCalledTimes(1);
    await expect(s.run(1, actor, { preview_token: p.preview_token })).rejects.toThrow(/xem trước/);
  } finally { network.mockRestore(); spies.forEach(spy => spy.mockRestore()); }
});

function runFixture(s: any) {
  const layout = { class_ids: [7], owned_ranges: ["'Info'!A47:C48"] };
  const raw = jest.fn().mockResolvedValue([{ acquired: 1 }]);
  const writeFile = jest.fn().mockResolvedValue(undefined), updateLayout = jest.fn().mockResolvedValue({});
  s.prepare.mockResolvedValue({ signature: 'same', changes: [{ range: "'Info'!A47", before: '', after: 'class' }], dataCells: [{ range: "'Info'!A47", before: '', after: 'class' }], pendingCount: 0, warnings: [], configHash: 'cfg', mapping: [], classes: [], token: 'mock', workbook: { getWorksheet: () => ({ getCell: () => ({ value: '' }) }), xlsx: { writeFile } } });
  const tx = { $queryRaw: raw, googleSheetSyncConfig: db.googleSheetSyncConfig, programSheetBackupConfig: { findUnique: jest.fn().mockResolvedValue(config), update: jest.fn().mockResolvedValue({}) }, appSetting: { findUnique: jest.fn().mockResolvedValue({ value: layout }), update: updateLayout }, auditLog: { create: jest.fn().mockResolvedValue({}) } };
  db.$transaction.mockImplementation(async (cb: any) => cb(tx));
  return { raw, writeFile, updateLayout, tx };
}
it('fails closed on unknown Google outcome and consumes preview without writing local artifact', async () => {
  const s = setup(), p = await s.preview(1, actor), f = runFixture(s);
  const network = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('timeout'));
  try {
    await expect(s.run(1, actor, { preview_token: p.preview_token })).rejects.toThrow(/Không xác định Google/);
    expect(f.writeFile).not.toHaveBeenCalled(); expect(f.updateLayout).not.toHaveBeenCalled();
    expect(db.auditLog.create).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ after_data: expect.objectContaining({ status: 'FAILED', google_outcome: 'UNKNOWN', failure_stage: 'GOOGLE_WRITE', ranges: ["'Info'!A47"] }) }) }));
    await expect(s.run(1, actor, { preview_token: p.preview_token })).rejects.toThrow(/xem trước/);
    expect(network).toHaveBeenCalledTimes(1); expect(f.raw).toHaveBeenCalledTimes(4);
  } finally { network.mockRestore(); }
});
it('reports confirmed remote write when local snapshot fails, without persisting success', async () => {
  const s = setup(), p = await s.preview(1, actor), f = runFixture(s);
  const fs = require('fs'); const mkdir = jest.spyOn(fs, 'mkdirSync').mockImplementation(() => undefined), exists = jest.spyOn(fs, 'existsSync').mockReturnValue(false);
  const network = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true } as any); f.writeFile.mockRejectedValue(new Error('disk full'));
  try {
    await expect(s.run(1, actor, { preview_token: p.preview_token })).rejects.toThrow(/Google đã xác nhận ghi.*LOCAL_SNAPSHOT/);
    expect(f.updateLayout).not.toHaveBeenCalled(); expect(f.tx.programSheetBackupConfig.update).not.toHaveBeenCalled();
    expect(db.auditLog.create).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ after_data: expect.objectContaining({ google_outcome: 'CONFIRMED', failure_stage: 'LOCAL_SNAPSHOT' }) }) }));
  } finally { network.mockRestore(); mkdir.mockRestore(); exists.mockRestore(); }
});
it('reports remote-confirmed partial failure if the DB transaction cannot commit', async () => {
  const s = setup(), p = await s.preview(1, actor), f = runFixture(s), fs = require('fs');
  const spies = [jest.spyOn(fs, 'mkdirSync').mockImplementation(() => undefined), jest.spyOn(fs, 'chmodSync').mockImplementation(() => undefined), jest.spyOn(fs, 'renameSync').mockImplementation(() => undefined), jest.spyOn(fs, 'existsSync').mockReturnValue(false), jest.spyOn(fs, 'readFileSync').mockReturnValue(Buffer.from('mock artifact'))];
  const network = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true } as any);
  db.$transaction.mockImplementation(async (cb: any) => { await cb(f.tx); throw new Error('commit rejected'); });
  try {
    await expect(s.run(1, actor, { preview_token: p.preview_token })).rejects.toThrow(/Google đã xác nhận ghi.*DB_COMMIT/);
    expect(db.auditLog.create).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ after_data: expect.objectContaining({ google_outcome: 'CONFIRMED', failure_stage: 'DB_COMMIT', status: 'FAILED' }) }) }));
  } finally { network.mockRestore(); spies.forEach(spy => spy.mockRestore()); }
});
it('blocks the second concurrent destination writer while the first holds its lock', async () => {
  const s = setup(), first = await s.preview(1, actor), second = await s.preview(1, actor), f = runFixture(s);
  let held = false; const lock = jest.fn(async (strings: TemplateStringsArray) => {
    if (strings[0].includes('GET_LOCK')) { if (held) return [{ acquired: 0 }]; held = true; return [{ acquired: 1 }]; }
    if (strings[0].includes('RELEASE_LOCK')) held = false;
    return [];
  });
  f.tx.$queryRaw = lock;
  let release!: (value: any) => void; const gate = new Promise(resolve => { release = resolve; });
  const network = jest.spyOn(global, 'fetch').mockImplementation(async () => { await gate; throw new Error('injected timeout'); });
  let reached!: () => void; const prepared = new Promise<void>(resolve => { reached = resolve; });
  const plan = await s.prepare(); s.prepare.mockImplementation(async () => { reached(); return plan; });
  try {
    const running = s.run(1, actor, { preview_token: first.preview_token });
    await prepared;
    await expect(s.run(1, actor, { preview_token: second.preview_token })).rejects.toThrow(/đang được backup/);
    release(undefined); await expect(running).rejects.toThrow(/Không xác định Google/);
    expect(network).toHaveBeenCalledTimes(1); expect(held).toBe(false);
  } finally { release(undefined); network.mockRestore(); }
});
