import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import { Prisma } from '@prisma/client';
import { prisma } from '../../prisma/client';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { AppError } from '../../middlewares/error.middleware';
import { SheetSyncService } from './sheet-sync.service';
import { verifyTargetSpreadsheetSecurity } from './attendance-sheet.util';
import { planJlptTeacherBackup, parseOwnedRanges } from './jlpt-backup.adapter';
import { jlptBackupCsScope, readJlptBackupSnapshot } from './jlpt-backup.repository';
import { jlptBackupConfigHash } from './jlpt-backup-identity';

interface Layout { class_ids: number[]; owned_ranges: string[]; approval?: { actor_id: number; config_hash: string }; initialized?: boolean; initialized_config_hash?: string; last_mapping?: unknown; last_data_hash?: string; last_file_hash?: string }
interface Preview { actorId: number; configId: number; expires: number; signature: string }
const hash = (v: unknown) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
const layoutKey = (id: number) => `jlpt_backup_layout:${id}`;
const previews = new Map<string, Preview>();
export class JlptBackupService {
  constructor(private sheets = new SheetSyncService()) {}
  private async config(id: number, actor: AuthUser) {
    const allowed = await jlptBackupCsScope(actor);
    const config = await prisma.programSheetBackupConfig.findUnique({ where: { id } });
    if (!config || config.program_type !== 'TEACHER_JLPT') throw new AppError(404, 'Không tìm thấy cấu hình backup TEACHER_JLPT.');
    if (allowed !== null && !allowed.includes(config.cs_user_id)) throw new AppError(403, 'Cấu hình backup ngoài phạm vi CS/nhóm quản lý.');
    if (!Number.isInteger(config.backup_year) || config.backup_year! < 2020 || config.backup_year! > 2100) throw new AppError(400, 'Cần chọn năm backup JLPT.');
    const targetId = this.sheets.extractSpreadsheetId(config.target_spreadsheet_url);
    if (!targetId) throw new AppError(400, 'Cần link workbook đích mới theo mẫu giáo viên.');
    const sources = await prisma.googleSheetSyncConfig.findMany({ select: { spreadsheet_url: true } });
    if (sources.some(s => this.sheets.extractSpreadsheetId(s.spreadsheet_url) === targetId)) throw new AppError(409, 'File backup trùng spreadsheet ID của nguồn Đồng bộ (kể cả gid khác).');
    const otherTargets = await prisma.programSheetBackupConfig.findMany({ where: { id: { not: id } }, select: { target_spreadsheet_url: true } });
    if (otherTargets.some(c => this.sheets.extractSpreadsheetId(c.target_spreadsheet_url) === targetId)) throw new AppError(409, 'Workbook đích đang được cấu hình backup khác sử dụng; cần đích riêng cho NKHT.');
    return { ...config, targetId };
  }
  private async loadLayout(id: number): Promise<Layout | null> {
    const row = await prisma.appSetting.findUnique({ where: { key: layoutKey(id) } });
    return row?.value as unknown as Layout | null;
  }
  async getLayout(id: number, actor: AuthUser) {
    await this.config(id, actor);
    const layout = await this.loadLayout(id);
    return layout ? { class_ids: layout.class_ids, owned_ranges: layout.owned_ranges } : null;
  }
  async saveLayout(id: number, input: Layout, actor: AuthUser) {
    const config = await this.config(id, actor);
    if (!input || !Array.isArray(input.class_ids) || !input.class_ids.length || input.class_ids.length > 100 || input.class_ids.some(n => !Number.isSafeInteger(n) || n < 1) || new Set(input.class_ids).size !== input.class_ids.length) throw new AppError(400, 'Cần 1..100 class_ids duy nhất, hợp lệ.');
    await prisma.$transaction(tx => readJlptBackupSnapshot(tx, input.class_ids, config.backup_year!, actor), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    const { workbook } = await this.target(config.targetId, config.require_private_sheet);
    parseOwnedRanges(workbook, input.owned_ranges, config.backup_year!);
    // A layout change cannot silently authorize replacing a populated target.
    const layout: Layout = { class_ids: [...input.class_ids].sort((a, b) => a - b), owned_ranges: [...input.owned_ranges] };
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM program_sheet_backup_configs WHERE id = ${id} FOR UPDATE`;
      const current = await tx.programSheetBackupConfig.findUnique({ where: { id } });
      const { targetId: _targetId, ...original } = config;
      if (!current || hash(current) !== hash(original)) throw new AppError(409, 'Cấu hình vừa thay đổi; tải lại trước khi lưu vùng backup.');
      await tx.appSetting.upsert({ where: { key: layoutKey(id) }, create: { key: layoutKey(id), value: layout as any }, update: { value: layout as any } });
    });
    return layout;
  }
  private async target(id: string, requirePrivate: boolean) {
    const auth = await this.sheets.getAuthorizedAccessToken();
    if (!auth) throw new AppError(400, 'Chưa cấu hình Google Service Account.');
    await verifyTargetSpreadsheetSecurity(id, auth.accessToken, requirePrivate);
    const response = await fetch(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/export?format=xlsx`, { headers: { Authorization: `Bearer ${auth.accessToken}` }, signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new AppError(502, `Không đọc được template đích (${response.status}).`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > 25 * 1024 * 1024) throw new AppError(400, 'Workbook đích vượt 25MB.');
    const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(bytes as any);
    return { workbook, token: auth.accessToken };
  }
  private configHash(config: any, layout: Layout) {
    return jlptBackupConfigHash(config, layout);
  }
  private async prepare(config: any, layout: Layout, actor: AuthUser, tx?: Prisma.TransactionClient) {
    const snapshot = tx ? await readJlptBackupSnapshot(tx, layout.class_ids, config.backup_year, actor)
      : await prisma.$transaction(t => readJlptBackupSnapshot(t, layout.class_ids, config.backup_year, actor), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    if (layout.initialized && layout.initialized_config_hash === this.configHash(config, layout)) {
      const currentIds = snapshot.classes.flatMap(c => c.students.map(s => s.enrollmentClassId)).sort((a, b) => a - b);
      const storedIds = (layout.last_mapping as Array<any> || []).filter(m => m.enrollment_class_id).map(m => m.enrollment_class_id).sort((a, b) => a - b);
      if (hash(currentIds) !== hash(storedIds)) throw new AppError(409, 'Phạm vi học viên khác bản backup trước; dùng workbook đích mới để không lộ/ghi đè dữ liệu ngoài scope.');
    }
    const target = await this.target(config.targetId, config.require_private_sheet);
    const plan = planJlptTeacherBackup(target.workbook, snapshot.classes, config.backup_year, layout.owned_ranges);
    if ((!layout.initialized || layout.initialized_config_hash !== this.configHash(config, layout)) && plan.dataCells.some(c => c.before !== '')) throw new AppError(409, 'Lần đầu/đổi cấu hình chỉ ghi workbook đích mới có vùng dữ liệu backup trống. Không xóa dữ liệu cũ tự động.');
    const configHash = this.configHash(config, layout);
    // Includes formulas, labels and all template cells: target edits after preview fail closed.
    const targetState = target.workbook.worksheets.map(s => ({ name: s.name, merges: s.model.merges, rows: s.getSheetValues() }));
    return { ...plan, ...snapshot, ...target, configHash, signature: hash({ configHash, snapshot, targetState, data: plan.dataCells }) };
  }
  private localPath(id: number) {
    const root = process.cwd(), directory = path.resolve(root, 'backups', 'giao_vien'), file = path.join(directory, `jlpt_template_${id}.xlsx`);
    for (const candidate of [path.join(root, 'backups'), directory, file]) {
      if (fs.existsSync(candidate) && fs.lstatSync(candidate).isSymbolicLink()) throw new AppError(403, 'Đường dẫn backup không được đi qua symlink/junction.');
    }
    return file;
  }
  async download(id: number, actor: AuthUser) {
    await this.config(id, actor);
    const layout = await this.loadLayout(id);
    if (!layout?.initialized) throw new AppError(404, 'Chưa có bản backup đã hoàn tất.');
    const config = await this.config(id, actor);
    if (layout.initialized_config_hash !== this.configHash(config, layout)) throw new AppError(409, 'Cấu hình đích/năm đã đổi; backup lại trước khi tải file.');
    const snapshot = await prisma.$transaction(tx => readJlptBackupSnapshot(tx, layout.class_ids, config.backup_year!, actor), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    const currentIds = snapshot.classes.flatMap(c => c.students.map(s => s.enrollmentClassId)).sort((a, b) => a - b);
    const storedIds = (layout.last_mapping as Array<any> || []).filter(m => m.enrollment_class_id).map(m => m.enrollment_class_id).sort((a, b) => a - b);
    if (hash(currentIds) !== hash(storedIds)) throw new AppError(409, 'Phạm vi học viên đã đổi; backup lại trước khi tải file.');
    const absPath = this.localPath(id);
    if (!fs.existsSync(absPath)) throw new AppError(404, 'Chưa có bản backup; cần preview và chạy backup trước.');
    if (!layout.last_file_hash || crypto.createHash('sha256').update(fs.readFileSync(absPath)).digest('hex') !== layout.last_file_hash) throw new AppError(409, 'File local không khớp lần backup đã commit; cần đối soát và backup lại.');
    return { absPath, fileName: path.basename(absPath) };
  }
  async preview(id: number, actor: AuthUser) {
    const config = await this.config(id, actor), layout = await this.loadLayout(id);
    if (!layout) throw new AppError(400, 'Chưa cấu hình class_ids/owned_ranges cho NKHT.');
    const data = await this.prepare(config, layout, actor);
    for (const [key, value] of previews) if (value.expires < Date.now()) previews.delete(key);
    if (previews.size >= 200) throw new AppError(429, 'Quá nhiều preview backup, vui lòng thử lại sau.');
    const token = crypto.randomUUID(), expires = Date.now() + 10 * 60 * 1000;
    previews.set(token, { actorId: actor.id, configId: id, expires, signature: data.signature });
    return { config_id: id, preview_token: token, expires_at: new Date(expires).toISOString(), ranges: data.changes, changed_cells: data.changes.length, pending_count: data.pendingCount, warnings: data.warnings };
  }
  async run(id: number, actor: AuthUser | undefined, options: { preview_token?: string; approve_auto_ranges?: boolean; triggerType?: string } = {}) {
    let layout = (await prisma.appSetting.findUnique({ where: { key: layoutKey(id) } }))?.value as unknown as Layout | undefined;
    if (!layout) throw new AppError(400, 'Chưa cấu hình vùng backup NKHT.');
    const automatic = options.triggerType === 'AUTO';
    if (automatic) {
      if (!layout.approval) throw new AppError(409, 'AUTO chưa được duyệt vùng backup qua preview.');
      const user = await prisma.user.findUnique({ where: { id: layout.approval.actor_id } });
      if (!user?.active) throw new AppError(403, 'Người duyệt AUTO không còn hoạt động.');
      actor = { id: user.id, email: user.email, roles: user.roles as string[] } as AuthUser;
    }
    if (!actor) throw new AppError(403, 'Thiếu người thực hiện backup.');
    const config = await this.config(id, actor);
    const preview = options.preview_token ? previews.get(options.preview_token) : undefined;
    if (!automatic && (!preview || preview.actorId !== actor.id || preview.configId !== id || preview.expires < Date.now())) throw new AppError(409, 'Cần xem trước backup mới trước khi ghi.');
    if (automatic && layout.approval?.config_hash !== this.configHash(config, layout)) throw new AppError(409, 'Cấu hình đích/vùng đã đổi, cần duyệt lại AUTO.');
    const started = Date.now();
    let failureStage = 'PRECHECK';
    const outcome: { google: 'NOT_ATTEMPTED' | 'UNKNOWN' | 'CONFIRMED' | 'NO_CHANGES' } = { google: 'NOT_ATTEMPTED' };
    let attemptedRanges: string[] = [];
    try {
      const summary = await prisma.$transaction(async tx => {
        const lockName = `jlpt-backup:${hash(config.targetId).slice(0, 48)}`;
        const locks = await tx.$queryRaw<Array<{ acquired: number | bigint }>>`SELECT GET_LOCK(${lockName}, 0) AS acquired`;
        if (Number(locks[0]?.acquired) !== 1) throw new AppError(409, 'Workbook đích đang được backup, thử lại sau.');
        try {
          // Row locks survive RELEASE_LOCK until transaction commit/rollback. All same-config writers
          // (including ordinary config UPDATE and layout save) must wait for this snapshot to finish.
          await tx.$queryRaw`SELECT id FROM program_sheet_backup_configs WHERE id = ${id} FOR UPDATE`;
          await tx.$queryRaw`SELECT \`key\` FROM app_settings WHERE \`key\` = ${layoutKey(id)} FOR UPDATE`;
          const currentConfig = await tx.programSheetBackupConfig.findUnique({ where: { id } });
          const currentLayout = (await tx.appSetting.findUnique({ where: { key: layoutKey(id) } }))?.value as unknown as Layout;
          if (!currentConfig || hash(currentLayout) !== hash(layout) || this.configHash({ ...currentConfig, targetId: this.sheets.extractSpreadsheetId(currentConfig.target_spreadsheet_url) }, currentLayout) !== this.configHash(config, layout!)) throw new AppError(409, 'Cấu hình backup vừa thay đổi.');
          const sources = await tx.googleSheetSyncConfig.findMany({ select: { spreadsheet_url: true } });
          if (sources.some(s => this.sheets.extractSpreadsheetId(s.spreadsheet_url) === config.targetId)) throw new AppError(409, 'Workbook đích vừa được cấu hình làm nguồn Đồng bộ; backup bị chặn.');
          const data = await this.prepare(config, layout!, actor!, tx);
          if (!automatic && preview!.signature !== data.signature) throw new AppError(409, 'Web hoặc workbook đích đã đổi sau preview; xem trước lại.');
          if (automatic && layout!.last_data_hash !== hash(data.dataCells.map(c => [c.range, c.before]))) throw new AppError(409, 'Vùng backup đích đã bị sửa tay; cần preview và duyệt lại.');
          if (data.changes.length > 10000) throw new AppError(400, 'Một lượt tối đa 10000 ô thay đổi; thu hẹp vùng/lớp.');
          if (options.preview_token) previews.delete(options.preview_token);
          attemptedRanges = data.changes.map(c => c.range);
          const localFile = this.localPath(id);
          if (data.changes.length) {
            failureStage = 'GOOGLE_WRITE'; outcome.google = 'UNKNOWN';
            // One RAW request: no auto-addSheet, no formula interpretation and no cross-chunk partial writes.
            const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${config.targetId}/values:batchUpdate`, {
              method: 'POST', headers: { Authorization: `Bearer ${data.token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000),
              body: JSON.stringify({ valueInputOption: 'RAW', data: data.changes.map(c => ({ range: c.range, values: [[c.after]] })) }),
            });
            if (!response.ok) throw new AppError(502, `Google từ chối backup (${response.status}); cần xem trước lại.`);
            outcome.google = 'CONFIRMED';
          } else { outcome.google = 'NO_CHANGES'; }
          failureStage = 'LOCAL_SNAPSHOT';
          for (const change of data.changes) {
            const separator = change.range.lastIndexOf('!');
            const name = change.range.slice(1, separator - 1).replace(/''/g, "'");
            data.workbook.getWorksheet(name)!.getCell(change.range.slice(separator + 1)).value = change.after;
          }
          fs.mkdirSync(path.dirname(localFile), { recursive: true });
          const temporary = `${localFile}.${crypto.randomUUID()}.tmp`;
          try {
            await data.workbook.xlsx.writeFile(temporary);
            fs.chmodSync(temporary, 0o600);
            fs.renameSync(temporary, localFile);
          } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
          const nextLayout: Layout = { ...layout!, initialized: true, initialized_config_hash: data.configHash, last_mapping: data.mapping,
            last_file_hash: crypto.createHash('sha256').update(fs.readFileSync(localFile)).digest('hex'),
            last_data_hash: hash(data.dataCells.map(c => [c.range, c.after])),
            ...(options.approve_auto_ranges ? { approval: { actor_id: actor!.id, config_hash: data.configHash } } : {}) };
          failureStage = 'DB_COMMIT';
          await tx.appSetting.update({ where: { key: layoutKey(id) }, data: { value: nextLayout as any } });
          const summary = { configId: id, configName: config.name, csUserId: config.cs_user_id, staffCode: null, programType: 'TEACHER_JLPT', status: 'SUCCESS' as const,
            mode: 'DELTA' as const, triggerType: (automatic ? 'AUTO' : 'MANUAL') as 'AUTO' | 'MANUAL', batchId: crypto.randomUUID(), durationMs: Date.now() - started,
            syncedToGoogleSheet: true, localFilePath: path.relative(process.cwd(), localFile).replace(/\\/g, '/'), totalStudents: data.classes.reduce((n, c) => n + c.students.length, 0),
            unchangedRows: 0, updatedRows: data.changes.length, appendedRows: 0, updatedCellsCount: data.changes.length,
            attendanceCellsWritten: data.changes.length, yearFilter: config.backup_year, backedUpAt: new Date().toISOString(),
            pending_count: data.pendingCount, ranges: data.changes.map(c => c.range), warnings: data.warnings,
            local_backup_available: true };
          await tx.programSheetBackupConfig.update({ where: { id }, data: { last_status: 'SUCCESS', last_backup_at: new Date(), last_summary: summary as any, last_error: null } });
          await tx.auditLog.create({ data: { user_id: actor!.id, action: 'CS_PROGRAM_BACKUP', entity_type: 'ProgramSheetBackupConfig', entity_id: String(id), after_data: summary as any } });
          return summary;
        } finally { await tx.$queryRaw`SELECT RELEASE_LOCK(${lockName})`; }
      }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 120000, maxWait: 5000 });
      return summary;
    } catch (error: any) {
      const partial = outcome.google === 'UNKNOWN' || outcome.google === 'CONFIRMED';
      const failureMessage = partial
        ? `${outcome.google === 'CONFIRMED' ? 'Google đã xác nhận ghi' : 'Không xác định Google đã ghi hay chưa'}; lỗi tại ${failureStage}. Đối soát workbook và xem trước mới trước khi thử lại. Không rollback Google tự động.`
        : error.message;
      await prisma.auditLog.create({ data: { user_id: actor.id, action: 'CS_PROGRAM_BACKUP', entity_type: 'ProgramSheetBackupConfig', entity_id: String(id),
        after_data: { configId: id, configName: config.name, programType: 'TEACHER_JLPT', status: 'FAILED', error: failureMessage, cause: error.message,
          google_outcome: outcome.google, failure_stage: failureStage, ranges: attemptedRanges,
          triggerType: automatic ? 'AUTO' : 'MANUAL', backedUpAt: new Date().toISOString(), warning: 'Google write and DB audit are not atomic; re-preview before retry after timeout.' } } }).catch(() => {});
      if (partial) throw new AppError(502, failureMessage);
      throw error;
    }
  }
}
