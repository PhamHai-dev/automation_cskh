import type { Prisma } from '@prisma/client';
import { AppError } from '../../middlewares/error.middleware';

export type JlptActiveState = 'ACTIVE' | 'DEACTIVE';

export function parseJlptActiveState(value: unknown): JlptActiveState | undefined {
  if (value === undefined || value === '') return undefined;
  if (value === 'ACTIVE' || value === 'DEACTIVE') return value;
  throw new AppError(400, 'jlpt_active_state chỉ nhận ACTIVE hoặc DEACTIVE');
}

export function jlptActiveEnrollmentWhere(state: JlptActiveState): Prisma.EnrollmentWhereInput {
  const values = state === 'ACTIVE' ? ['Active', 'active', 'ACTIVE'] : [
    'Deactive', 'deactive', 'DEACTIVE', 'Deative', 'deative', 'DEATIVE', 'Inactive', 'inactive', 'INACTIVE',
  ];
  return {
    program_type: 'JLPT',
    OR: values.map((value) => ({ program_metadata: { path: '$.active_state', equals: value } })),
  };
}
