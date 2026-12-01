export type ProgramFilter = 'KAIWA' | 'JLPT';

export const DEFAULT_PROGRAM_FILTER: ProgramFilter = 'KAIWA';

export function normalizeProgramFilter(value: string | null): ProgramFilter {
  const program = value?.trim().toUpperCase();
  return program === 'JLPT' || program === 'JNPT' ? 'JLPT' : DEFAULT_PROGRAM_FILTER;
}
