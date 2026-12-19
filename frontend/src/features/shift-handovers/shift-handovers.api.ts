import { apiClient } from '../../api/client';

export type Person = { id: number; name: string | null; code: string | null; staff_code: string | null };
export type Shift = {
  id: number; work_date: string; ctv_id: number; ctv: Person; auto_send_time: string | null;
  start_time: string | null; end_time: string | null; closed_at: string | null;
};
export type ShiftSettings = { ctvId: number; startTime: string; endTime: string };
export type Handover = {
  id: number; version: number; work_date: string; cs_id: number; cs: Person; shift: Shift | null;
  origin: 'DAY' | 'NIGHT'; state: 'DRAFT' | 'SENT' | 'RETURNED' | 'NEEDS_INFO';
  subject_code: string | null; subject_name: string | null; issue: string; enrollment_id?: number | null;
  situation: 'COMPLETE' | 'INCOMPLETE' | null; night_note: string | null;
  cvht_received: boolean;
  cvht_result?: 'PENDING' | 'IN_PROGRESS' | 'DONE' | null; handling?: string | null;
  due_at?: string | null; info_request: string | null; returned_at: string | null;
};
export type HandoverPageData = { shift: Shift | null; items: Handover[]; csOptions: Person[]; ctvOptions: Person[] };
export type Match = { id: number; student: { external_id: string | null; full_name: string }; package: { name: string; code: string } | null };
export type ImportRow = {
  key: string; sheet: string; row: number; date: string; issue: string; owner: string;
  subjectCode: string; subjectName: string;
  reviewReason: string | null;
  status: 'OPEN' | 'REVIEW' | 'INVALID' | 'CLOSED' | 'DUPLICATE' | 'EXISTS';
};

const base = '/shift-handovers';
export const personLabel = (person: Person) => [person.code || person.staff_code, person.name].filter(Boolean).join(' · ') || String(person.id);
export function cvhtLabel(person: { code?: string | null; staff_code?: string | null; name?: string | null }) {
  const code = person.code || person.staff_code;
  const cvht = /^CVHT[-_\s]*0*(\d+)\b/i.exec(code || person.name || '');
  return cvht ? 'CVHT' + cvht[1] : code || '—';
}
export const handoverError = (error: unknown) => {
  const response = (error as { response?: { data?: { message?: string } } })?.response;
  return response?.data?.message || 'Không thể tải hoặc cập nhật bàn giao. Vui lòng thử lại.';
};
export const todayVietnam = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);

export const handoverApi = {
  list: async (date: string, signal?: AbortSignal) =>
    (await apiClient.get<{ data: HandoverPageData }>(base, { params: { date }, signal })).data.data,
  getSettings: async (signal?: AbortSignal) =>
    (await apiClient.get<{ data: { settings: ShiftSettings | null; ctvOptions: Person[] } }>(base + '/settings', { signal })).data.data,
  saveSettings: (settings: ShiftSettings) => apiClient.put(base + '/settings', settings),
  close: (date: string) => apiClient.post(base + '/shifts/' + date + '/close'),
  create: (input: Record<string, unknown>) => apiClient.post(base + '/items', input),
  update: (item: Handover, input: Record<string, unknown>) =>
    apiClient.patch<{ data: { id: number; version: number } }>(base + '/items/' + item.id, { ...input, version: item.version }),
  deleteItem: (item: Handover) => apiClient.delete(base + '/items/' + item.id, { data: { version: item.version } }),
  send: (ids: number[]) => apiClient.post(base + '/send', { ids }),
  lookup: async (search: string, signal?: AbortSignal) =>
    (await apiClient.get<{ data: Match[] }>(base + '/enrollments', { params: { search }, signal })).data.data,
  importPreview: async (data: FormData) =>
    (await apiClient.post<{ data: ImportRow[] }>(base + '/import/preview', data)).data.data,
  importConfirm: async (data: FormData) =>
    (await apiClient.post<{ data: { imported: number; existing: number } }>(base + '/import/confirm', data)).data.data,
};
