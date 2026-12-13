import type { SyncFilterConfig } from '../types/imports.types';

export const MASTER_STATUSES = {
  KAIWA: ['Đang học', 'Chờ lớp', 'Bảo lưu', 'Kết thúc', 'Sắp học', 'Chưa học'],
  JLPT: ['Active', 'Deactive'],
};

export type MasterFilterDraft = { statuses: string[]; from: string; to: string };

export function readMasterFilter(filter: SyncFilterConfig | null | undefined, program: string): MasterFilterDraft {
  const jlpt = program === 'JLPT';
  const stored = filter?.masterStatuses ?? (jlpt ? filter?.activeStates : filter?.enrollmentStatuses) ?? [];
  const keys = stored.map(value => {
    const key = value.trim().toLowerCase();
    if (jlpt && ['deative', 'inactive'].includes(key)) return 'deactive';
    if (!jlpt && key === 'tạm nghỉ' && !filter?.masterStatuses) return 'bảo lưu';
    return key;
  });
  return {
    statuses: (jlpt ? MASTER_STATUSES.JLPT : MASTER_STATUSES.KAIWA).filter(status => keys.includes(status.toLowerCase())),
    from: String(filter?.startYearFrom ?? ''),
    to: String(filter?.startYearTo ?? ''),
  };
}

export function masterYearError({ from, to }: MasterFilterDraft) {
  if ([from, to].some(year => year !== '' && (!/^\d{4}$/.test(year) || Number(year) < 1900))) {
    return 'Năm bắt đầu học phải từ 1900 đến 9999.';
  }
  if (from && to && Number(from) > Number(to)) return 'Từ năm phải nhỏ hơn hoặc bằng Đến năm.';
  return '';
}

export function writeMasterFilter(draft: MasterFilterDraft): SyncFilterConfig {
  return { masterStatuses: draft.statuses, startYearFrom: draft.from ? Number(draft.from) : null,
    startYearTo: draft.to ? Number(draft.to) : null };
}

export function masterYearLabel({ from, to }: MasterFilterDraft) {
  if (from && to) return from === to ? `Năm bắt đầu học: ${from}` : `Năm bắt đầu học: ${from}–${to}`;
  if (from) return `Năm bắt đầu học: từ ${from}`;
  if (to) return `Năm bắt đầu học: đến ${to}`;
  return '';
}
