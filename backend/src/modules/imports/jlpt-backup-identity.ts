import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { AppError } from '../../middlewares/error.middleware';

export function jlptBackupConfigHash(config: any, layout: { class_ids: number[]; owned_ranges: string[] }) {
  return crypto.createHash('sha256').update(JSON.stringify({ id: config.id, target: config.targetId, year: config.backup_year,
    private: config.require_private_sheet, classes: layout.class_ids, ranges: layout.owned_ranges })).digest('hex');
}

/** Trust only system records for an exact committed artifact; never IDs supplied by a workbook. */
export async function findTrustedJlptBackup(buffer: Buffer, year: number, db: Prisma.TransactionClient) {
  const digest = crypto.createHash('sha256').update(buffer).digest('hex');
  const rows = await db.appSetting.findMany({ where: { key: { startsWith: 'jlpt_backup_layout:' }, value: { path: '$.last_file_hash', equals: digest } } });
  if (!rows.length) return null;
  if (rows.length !== 1) throw new AppError(409, 'Backup mapping không duy nhất; cần đối soát lại.');
  const row = rows[0], layout = row.value as any;
  const id = Number(row.key.slice('jlpt_backup_layout:'.length));
  const config = Number.isSafeInteger(id) ? await db.programSheetBackupConfig.findUnique({ where: { id } }) : null;
  const targetId = config?.target_spreadsheet_url?.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1];
  if (!config || config.program_type !== 'TEACHER_JLPT' || config.backup_year !== year || !targetId || !layout?.initialized
    || !Array.isArray(layout.class_ids) || !layout.class_ids.length || layout.class_ids.some((id: unknown) => !Number.isSafeInteger(id) || Number(id) <= 0)
    || !Array.isArray(layout.owned_ranges) || layout.owned_ranges.some((range: unknown) => typeof range !== 'string')
    || !Array.isArray(layout.last_mapping) || !layout.last_mapping.length
    || layout.last_mapping.some((entry: unknown) => !entry || typeof entry !== 'object' || Array.isArray(entry))
    || layout.initialized_config_hash !== jlptBackupConfigHash({ ...config, targetId }, layout)) {
    throw new AppError(409, 'Cấu hình/mapping của backup đã đổi; không thể tin định danh cũ.');
  }
  return { configId: id, fingerprint: crypto.createHash('sha256').update(JSON.stringify({ config, layout })).digest('hex'),
    classIds: layout.class_ids as number[], mapping: layout.last_mapping as Array<Record<string, any>> };
}
