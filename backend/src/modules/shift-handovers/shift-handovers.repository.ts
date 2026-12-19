import { Prisma } from '@prisma/client';
import { prisma } from '../../prisma/client';
import { AppError } from '../../middlewares/error.middleware';

const person = { id: true, name: true, code: true, staff_code: true } as const;
const dailySettingsKey = 'shift_handovers_daily_settings';
export const shiftInclude = { ctv: { select: person } } as const;
export const itemInclude = { cs: { select: person }, shift: { include: shiftInclude } } as const;

export async function serializable<T>(work: (tx: Prisma.TransactionClient) => Promise<T>) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(work, { isolationLevel: 'Serializable', timeout: 20000 });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) ||
          !['P2034', 'P2002'].includes(error.code)) throw error;
      if (attempt >= 2) throw new AppError(409, 'Dữ liệu vừa thay đổi. Vui lòng tải lại và thử lại.');
    }
  }
}

export function findShift(db: Prisma.TransactionClient, date: Date) {
  return db.handoverShift.findUnique({ where: { work_date: date }, include: shiftInclude });
}

export function activePeople(db: Prisma.TransactionClient, role: 'CS' | 'CTV') {
  return db.user.findMany({
    where: { active: true, roles: { array_contains: role } },
    select: person, orderBy: [{ code: 'asc' }, { name: 'asc' }, { id: 'asc' }],
  });
}

export function readDailyShiftSettings(db: Prisma.TransactionClient) {
  return db.appSetting.findUnique({ where: { key: dailySettingsKey }, select: { value: true } });
}

export function saveDailyShiftSettings(db: Prisma.TransactionClient, value: Prisma.InputJsonObject, actorId: number) {
  const data = { value, updated_by_id: actorId };
  return db.appSetting.upsert({
    where: { key: dailySettingsKey }, create: { key: dailySettingsKey, ...data }, update: data,
  });
}

export function findActiveCtv(db: Prisma.TransactionClient, id: number) {
  return db.user.findFirst({
    where: { id, active: true, roles: { array_contains: 'CTV' } }, select: person,
  });
}

export function enrollmentCandidates(
  db: Prisma.TransactionClient,
  csId: number,
  filter: { search: string } | { enrollmentId: number },
) {
  const search = 'search' in filter ? filter.search : undefined;
  return db.enrollment.findMany({
    where: {
      id: 'enrollmentId' in filter ? filter.enrollmentId : undefined,
      cs_id: csId,
      student: { deleted_at: null },
      ...(search ? { OR: [
        { student: { external_id: { contains: search } } },
        { student: { full_name: { contains: search } } },
      ] } : {}),
    },
    select: {
      id: true, student: { select: { external_id: true, full_name: true } },
      package: { select: { code: true, name: true } },
    },
    orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
    take: search ? 20 : 1,
  });
}

export function audit(
  db: Prisma.TransactionClient, userId: number, action: string, entityId: number,
  afterData: Prisma.InputJsonObject, beforeData?: Prisma.InputJsonObject, entity = 'ShiftHandover',
) {
  return db.auditLog.create({ data: {
    user_id: userId, action: 'HANDOVER_' + action, entity_type: entity, entity_id: String(entityId),
    before_data: beforeData, after_data: afterData,
  } });
}
