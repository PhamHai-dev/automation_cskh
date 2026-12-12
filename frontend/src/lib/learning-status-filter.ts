import type { ProgramFilter } from './program-filter';

export const KAIWA_STATUS_OPTIONS = [
  { value: 'STUDYING', label: 'Đang học' },
  { value: 'PAUSED', label: 'Bảo lưu' },
  { value: 'WAITING_CLASS', label: 'Chờ lớp' },
  { value: 'FINISHED', label: 'Kết thúc' },
  { value: 'UPCOMING', label: 'Sắp học' },
  { value: 'NOT_STARTED', label: 'Chưa học' },
];

export type JlptActiveState = 'ACTIVE' | 'DEACTIVE';
export const JLPT_STATUS_OPTIONS = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'DEACTIVE', label: 'Deactive' },
];

export function normalizeJlptActiveState(value?: string | null): JlptActiveState | undefined {
  const state = value?.trim().toUpperCase();
  if (state === 'ACTIVE') return 'ACTIVE';
  if (state === 'DEACTIVE' || state === 'DEATIVE' || state === 'INACTIVE') return 'DEACTIVE';
  return undefined;
}

export function normalizeLearningStatus(program: ProgramFilter, value: string | null): string {
  if (program === 'JLPT') return normalizeJlptActiveState(value) || '';
  const state = value?.trim().toUpperCase();
  return KAIWA_STATUS_OPTIONS.find((option) => option.value === state)?.value || '';
}

export function getLearningStatusOptions(program: ProgramFilter) {
  return program === 'JLPT' ? JLPT_STATUS_OPTIONS : KAIWA_STATUS_OPTIONS;
}
