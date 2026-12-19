import { Prisma, ShiftHandover } from '@prisma/client';
import { AuthUser } from '../../middlewares/auth.middleware';
import { AppError } from '../../middlewares/error.middleware';
import { prisma } from '../../prisma/client';
import { getStudentCsScope } from '../students/students.repository';
import { activePeople, audit, enrollmentCandidates, findActiveCtv, findShift, itemInclude, readDailyShiftSettings, saveDailyShiftSettings, serializable, shiftInclude } from './shift-handovers.repository';
import { dailyShiftInput, type DailyShiftInput, type ItemChange, type NewItem, type ShiftInput } from './shift-handovers.schema';

const dateKey = (date: Date) => date.toISOString().slice(0, 10);
const isStaff = (actor: AuthUser) => actor.roles.some(role => ['ADMIN', 'MANAGE', 'CS'].includes(role));

export function vietnamTime(now = new Date()) {
  return new Date(now.getTime() + 7 * 3600000).toISOString();
}

const vietnamDate = (now?: Date) => new Date(vietnamTime(now).slice(0, 10) + 'T00:00:00Z');

async function readDailySettings(db: Prisma.TransactionClient) {
  const saved = await readDailyShiftSettings(db);
  const settings = dailyShiftInput.safeParse(saved?.value);
  return settings.success ? settings.data : null;
}

const dailyShiftData = (settings: DailyShiftInput) => ({
  ctv_id: settings.ctvId, start_time: settings.startTime, end_time: settings.endTime, auto_send_time: settings.startTime,
});

async function ensureDailyShift(db: Prisma.TransactionClient, date: Date, today: Date) {
  const existing = await findShift(db, date);
  if (existing || date < today) return existing;
  const settings = await readDailySettings(db);
  if (!settings || !await findActiveCtv(db, settings.ctvId)) return null;
  return db.handoverShift.create({
    data: { work_date: date, ...dailyShiftData(settings) }, include: shiftInclude,
  });
}

export async function getDailySettings() {
  const [settings, ctvOptions] = await Promise.all([readDailySettings(prisma), activePeople(prisma, 'CTV')]);
  return { settings, ctvOptions };
}

export async function configureDailySettings(input: DailyShiftInput, actor: AuthUser) {
  return serializable(async tx => {
    if (!await findActiveCtv(tx, input.ctvId)) {
      throw new AppError(400, 'Vui lòng chọn tài khoản CTV đang hoạt động');
    }
    const before = await readDailySettings(tx);
    await saveDailyShiftSettings(tx, input, actor.id);
    const today = vietnamDate();
    const current = await findShift(tx, today);
    if (!current) {
      await tx.handoverShift.create({ data: { work_date: today, ...dailyShiftData(input) } });
    }
    await tx.handoverShift.updateMany({
      where: { work_date: { gte: today }, closed_at: null, items: { none: {} } },
      data: dailyShiftData(input),
    });
    await audit(tx, actor.id, 'DAILY_SETTINGS_UPDATED', 0, input, before ?? undefined, 'HandoverSettings');
    return input;
  });
}

async function assignedShift(db: Prisma.TransactionClient, date: Date, actor: AuthUser) {
  const today = vietnamDate();
  const shift = date.getTime() === today.getTime() && actor.roles.includes('CTV')
    ? await ensureDailyShift(db, date, today)
    : await findShift(db, date);
  if (!shift || !actor.roles.includes('CTV') || shift.ctv_id !== actor.id) {
    throw new AppError(403, 'Bạn không được phân công ca này');
  }
  return shift;
}

export async function deleteHandover(id: number, version: number, actor: AuthUser) {
  return serializable(async tx => {
    const row = await tx.shiftHandover.findUnique({ where: { id } });
    if (!row || row.cs_id !== actor.id) throw new AppError(403, 'Việc nằm ngoài phạm vi phụ trách');
    if (row.version !== version) {
      throw new AppError(409, 'Dòng đã thay đổi. Vui lòng tải lại.');
    }
    // A CVHT may remove a draft or a row that has already been returned from a
    // night shift. Sent rows remain protected until the shift is returned.
    if (!(row.origin === 'DAY' && row.state === 'DRAFT') && !row.returned_at) {
      throw new AppError(409, 'Chỉ xóa được bản nháp hoặc dòng đã trả về');
    }
    const deleted = await tx.shiftHandover.deleteMany({ where: { id, version } });
    if (!deleted.count) throw new AppError(409, 'Dòng đã thay đổi. Vui lòng tải lại.');
    await audit(tx, actor.id, 'DELETED', id, { deleted: true }, {
      date: dateKey(row.work_date), subject_code: row.subject_code,
      subject_name: row.subject_name, issue: row.issue, origin: row.origin, state: row.state,
    });
    return { id };
  });
}

async function subject(
  db: Prisma.TransactionClient, csId: number, input: Pick<NewItem, 'subjectCode' | 'subjectName' | 'enrollmentId'>,
) {
  const { subjectCode, subjectName, enrollmentId } = input;
  if (enrollmentId) {
    const [enrollment] = await enrollmentCandidates(db, csId, { enrollmentId });
    if (!enrollment) throw new AppError(403, 'Ghi danh không thuộc phạm vi phụ trách');
    return {
      enrollment_id: enrollmentId, subject_code: enrollment.student.external_id,
      subject_name: enrollment.student.full_name,
    };
  }
  return { enrollment_id: null, subject_code: subjectCode || null, subject_name: subjectName || null };
}

export async function listHandovers(date: Date, actor: AuthUser) {
  const staff = isStaff(actor);
  const admin = actor.roles.includes('ADMIN');
  const ctv = actor.roles.includes('CTV');
  const scope = staff ? await getStudentCsScope(actor) : [];
  const shift = await findShift(prisma, date);
  const staffFilter: Prisma.ShiftHandoverWhereInput = {
    ...(scope ? { cs_id: { in: scope } } : {}),
    AND: [
      { OR: [{ origin: 'DAY' }, { returned_at: { not: null } }] },
      { OR: [
        { work_date: date },
        { shift: { work_date: date } },
        { work_date: { lt: date }, state: 'DRAFT' },
        { work_date: { lt: date }, returned_at: { not: null }, cvht_result: { in: ['PENDING', 'IN_PROGRESS'] } },
        { work_date: { lt: date }, state: 'NEEDS_INFO' },
      ] },
    ],
  };
  const items = await prisma.shiftHandover.findMany({
    where: {
      OR: [
        ...(staff ? [staffFilter] : []),
        ...(ctv ? [{ shift: { ctv_id: actor.id, work_date: date }, state: { not: 'DRAFT' as const } }] : []),
        ...(ctv ? [{ shift: { ctv_id: actor.id }, state: 'NEEDS_INFO' as const }] : []),
      ],
    },
    include: itemInclude,
    orderBy: [{ work_date: 'desc' }, { id: 'desc' }],
  });
  const ownsShift = ctv && shift?.ctv_id === actor.id;
  const [csOptions, ctvOptions] = await Promise.all([
    ownsShift && !shift.closed_at ? activePeople(prisma, 'CS') : [],
    admin ? activePeople(prisma, 'CTV') : [],
  ]);
  return {
    shift: staff || ownsShift ? shift : null,
    items: items.map(item => {
      const owns = staff && (!scope || scope.includes(item.cs_id));
      const assigned = ctv && item.shift?.ctv_id === actor.id;
      const row = {
        ...item,
        cvht_received: item.cvht_result === 'IN_PROGRESS' || item.cvht_result === 'DONE' || Boolean(item.info_request),
      };
      if (owns && !assigned && !item.returned_at) return { ...row, night_note: null, situation: null };
      if (owns) return row;
      const { enrollment_id, handling, due_at, cvht_result, created_by_id, import_key, ...visible } = row;
      return visible;
    }),
    csOptions,
    ctvOptions,
  };
}

export async function configureShift(date: Date, input: ShiftInput, actor: AuthUser) {
  return serializable(async tx => {
    const current = await findShift(tx, date);
    if (current?.closed_at) throw new AppError(409, 'Ca này đã chốt');
    if (current && current.ctv_id !== input.ctvId && await tx.shiftHandover.count({ where: { shift_id: current.id } })) {
      throw new AppError(409, 'Ca đã có việc. Vui lòng giữ CTV đã phân công.');
    }
    const target = await tx.user.findUnique({ where: { id: input.ctvId }, select: { active: true, roles: true } });
    if (!target?.active || !Array.isArray(target.roles) || !target.roles.includes('CTV')) {
      throw new AppError(400, 'Vui lòng chọn tài khoản CTV đang hoạt động');
    }
    const data = {
      ctv_id: input.ctvId,
      auto_send_time: input.autoSendTime,
      start_time: input.startTime === undefined ? current?.start_time ?? null : input.startTime,
      end_time: input.endTime === undefined ? current?.end_time ?? null : input.endTime,
    };
    if (data.start_time && data.start_time === data.end_time) {
      throw new AppError(400, 'Giờ bắt đầu và kết thúc ca phải khác nhau');
    }
    const shift = await tx.handoverShift.upsert({
      where: { work_date: date }, create: { work_date: date, ...data }, update: data, include: shiftInclude,
    });
    await audit(tx, actor.id, 'CONFIGURED', shift.id, data, undefined, 'HandoverShift');
    return shift;
  });
}

export async function createHandover(input: NewItem, actor: AuthUser) {
  return serializable(async tx => {
    const night = input.origin === 'NIGHT';
    let csId = actor.id;
    let shiftId: number | undefined;
    if (night) {
      const shift = await assignedShift(tx, input.date, actor);
      if (shift.closed_at) throw new AppError(409, 'Ca này đã chốt');
      const owner = input.csId ? await tx.user.findUnique({ where: { id: input.csId } }) : null;
      if (!owner?.active || !Array.isArray(owner.roles) || !owner.roles.includes('CS')) {
        throw new AppError(400, 'Vui lòng chọn CVHT nhận việc');
      }
      csId = owner.id;
      shiftId = shift.id;
    } else if (!actor.roles.includes('CS')) {
      throw new AppError(403, 'Chỉ CVHT có thể lập bàn giao ca ngày');
    }
    const item = await tx.shiftHandover.create({ data: {
      ...await subject(tx, csId, input),
      cs_id: csId, shift_id: shiftId, created_by_id: actor.id, work_date: input.date,
      origin: input.origin, issue: input.issue, state: night ? 'SENT' : 'DRAFT',
      night_note: night ? input.nightNote : undefined,
    } });
    await audit(tx, actor.id, 'CREATED', item.id, {
      issue: item.issue, origin: item.origin, cs_id: csId, night_note: item.night_note,
    });
    return { id: item.id, version: item.version };
  });
}

export async function updateHandover(id: number, input: ItemChange, actor: AuthUser) {
  return serializable(async tx => {
    const item = await tx.shiftHandover.findUnique({ where: { id }, include: { shift: true } });
    const owns = actor.roles.includes('CS') && item?.cs_id === actor.id;
    const assigned = actor.roles.includes('CTV') && item?.shift?.ctv_id === actor.id;
    const nightAction = input.action === 'night_result' || input.action === 'return_info';
    if (!item || (nightAction ? !assigned : !owns)) throw new AppError(403, 'Việc nằm ngoài phạm vi phụ trách');
    if (item.version !== input.version) throw new AppError(409, 'Dòng đã thay đổi. Vui lòng tải lại.');
    let changes: Prisma.ShiftHandoverUncheckedUpdateInput;
    let history: Prisma.InputJsonObject;
    switch (input.action) {
      case 'edit': {
        if (item.state !== 'DRAFT') throw new AppError(409, 'Chỉ sửa được dòng nháp');
        changes = { ...await subject(tx, actor.id, input), issue: input.issue };
        history = { issue: input.issue };
        break;
      }
      case 'night_result':
      case 'return_info': {
        const supplement = input.action === 'return_info';
        if (supplement ? item.state !== 'NEEDS_INFO' : item.state !== 'SENT' || item.shift?.closed_at) {
          throw new AppError(409, 'Dòng không còn ở trạng thái CTV có thể cập nhật');
        }
        history = { situation: input.situation, night_note: input.nightNote ?? item.night_note };
        changes = {
          situation: input.situation,
          ...(input.nightNote !== undefined ? { night_note: input.nightNote } : {}),
          ...(supplement ? { state: 'RETURNED', returned_at: new Date(), cvht_result: 'PENDING' } : {}),
        };
        break;
      }
      case 'cvht_result':
      case 'request_info':
        if (item.state !== 'RETURNED') throw new AppError(409, 'CTV chưa trả kết quả cho dòng này');
        if (input.action === 'request_info') {
          if (!item.shift) throw new AppError(409, 'Việc nhập Excel chưa gắn với tài khoản CTV');
          history = { info_request: input.request };
          changes = { state: 'NEEDS_INFO', info_request: input.request };
        } else {
          history = { cvht_result: input.result, handling: input.handling, due_at: input.dueAt };
          changes = { cvht_result: input.result, handling: input.handling, due_at: input.dueAt ? new Date(input.dueAt) : null };
        }
        break;
    }
    const saved = await tx.shiftHandover.updateMany({
      where: { id, version: input.version }, data: { ...changes, version: { increment: 1 } },
    });
    if (!saved.count) throw new AppError(409, 'Dòng đã thay đổi. Vui lòng tải lại.');
    await audit(tx, actor.id, input.action.toUpperCase(), id, history, {
      state: item.state, issue: item.issue, situation: item.situation, night_note: item.night_note,
      cvht_result: item.cvht_result, handling: item.handling, info_request: item.info_request,
      due_at: item.due_at?.toISOString() ?? null,
    });
    return { id, version: item.version + 1 };
  });
}

async function sendDrafts(db: Prisma.TransactionClient, items: ShiftHandover[], now: Date, automatic = false, earliestDate?: Date) {
  const dates = new Map<string, number>();
  const local = vietnamTime(now);
  let count = 0;
  for (const item of items) {
    const workDate = earliestDate && item.work_date < earliestDate ? earliestDate : item.work_date;
    const key = dateKey(workDate);
    let shiftId = dates.get(key);
    if (shiftId === undefined) {
      const shift = await db.handoverShift.findFirst({
        where: {
          closed_at: null, work_date: { gte: workDate },
          ctv: { active: true, roles: { array_contains: 'CTV' } },
        },
        orderBy: { work_date: 'asc' },
        select: { id: true, work_date: true, auto_send_time: true },
      });
      const due = shift?.auto_send_time && dateKey(shift.work_date) + 'T' + shift.auto_send_time <= local.slice(0, 16);
      shiftId = shift && (!automatic || due) ? shift.id : 0;
      dates.set(key, shiftId);
    }
    if (!shiftId) continue;
    const changed = await db.shiftHandover.updateMany({
      where: { id: item.id, state: 'DRAFT', version: item.version },
      data: { shift_id: shiftId, state: 'SENT', sent_at: now, version: { increment: 1 } },
    });
    if (automatic && changed.count) await audit(db, item.cs_id, 'AUTO_SENT', item.id, { shift_id: shiftId });
    count += changed.count;
  }
  return count;
}

export async function sendHandovers(ids: number[], actor: AuthUser) {
  return serializable(async tx => {
    const unique = [...new Set(ids)];
    const rows = await tx.shiftHandover.findMany({ where: { id: { in: unique }, cs_id: actor.id, origin: 'DAY' } });
    if (rows.length !== unique.length) throw new AppError(403, 'Có dòng ngoài phạm vi phụ trách');
    const drafts = rows.filter(row => row.state === 'DRAFT');
    const now = new Date();
    const today = vietnamDate(now);
    const dailySettings = drafts.length ? await readDailySettings(tx) : null;
    if (dailySettings) {
      const dates = new Set(drafts.map(row => dateKey(row.work_date < today ? today : row.work_date)));
      for (const key of dates) {
        const date = new Date(key + 'T00:00:00Z');
        const shift = await ensureDailyShift(tx, date, today);
        if (shift?.closed_at) await ensureDailyShift(tx, new Date(date.getTime() + 86400000), today);
      }
    }
    const sent = await sendDrafts(tx, drafts, now, false, dailySettings ? today : undefined);
    if (sent !== drafts.length) throw new AppError(409, 'Chưa có ca mở để gửi các dòng đã chọn');
    if (sent) await audit(tx, actor.id, 'SENT', drafts[0].id, { ids: drafts.map(row => row.id) });
    return { sent };
  });
}

export async function sendScheduledHandovers(now = new Date()) {
  const local = vietnamTime(now);
  const today = vietnamDate(now);
  const dailySettings = await readDailySettings(prisma);
  if (dailySettings) {
    await serializable(tx => ensureDailyShift(tx, today, today));
  }
  const latest = await prisma.handoverShift.findFirst({
    where: { closed_at: null, work_date: dailySettings ? today : { lte: today }, auto_send_time: { not: null },
      OR: [{ work_date: { lt: today } }, { auto_send_time: { lte: local.slice(11, 16) } }],
      ctv: { active: true, roles: { array_contains: 'CTV' } },
    },
    orderBy: { work_date: 'desc' },
    select: { work_date: true },
  });
  if (!latest) return 0;
  let sent = 0;
  let lastId = 0;
  for (;;) {
    const batch = await serializable(async tx => {
      const drafts = await tx.shiftHandover.findMany({
        where: {
          id: { gt: lastId }, state: 'DRAFT', work_date: { lte: latest.work_date },
          cs: { active: true, roles: { array_contains: 'CS' } },
        },
        orderBy: { id: 'asc' },
        take: 200,
      });
      return { lastId: drafts.at(-1)?.id, sent: await sendDrafts(tx, drafts, now, true, dailySettings ? today : undefined) };
    });
    if (batch.lastId === undefined) return sent;
    lastId = batch.lastId;
    sent += batch.sent;
  }
}

export async function closeHandover(date: Date, actor: AuthUser) {
  return serializable(async tx => {
    const shift = await assignedShift(tx, date, actor);
    if (shift.closed_at) return { returned: 0 };
    if (dateKey(date) > vietnamTime().slice(0, 10)) throw new AppError(409, 'Chưa tới ngày trực');
    const now = new Date();
    const where = { shift_id: shift.id, state: 'SENT' as const };
    await tx.shiftHandover.updateMany({ where: { ...where, situation: null }, data: { situation: 'INCOMPLETE' } });
    const returned = await tx.shiftHandover.updateMany({
      where, data: { state: 'RETURNED', cvht_result: 'PENDING', returned_at: now, version: { increment: 1 } },
    });
    await tx.handoverShift.update({ where: { id: shift.id }, data: { closed_at: now } });
    await audit(tx, actor.id, 'CLOSED', shift.id, { returned: returned.count }, undefined, 'HandoverShift');
    return { returned: returned.count };
  });
}

export async function lookupHandovers(actor: AuthUser, search: string) {
  return enrollmentCandidates(prisma, actor.id, { search });
}
