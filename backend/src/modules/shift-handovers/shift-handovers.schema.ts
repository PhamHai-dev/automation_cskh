import { z } from 'zod';
import { parseIsoDateParam } from '../../shared/utils/query-validation';

export const workDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
  .transform(value => parseIsoDateParam(value, 'Ngày')!.date);
export const identifier = z.coerce.number().int().positive().max(2147483647);
const details = z.string().trim().max(4000);
const subject = {
  subjectCode: z.string().trim().max(191).optional(),
  subjectName: z.string().trim().max(191).optional(),
  enrollmentId: identifier.nullable().optional(),
  issue: details.min(1),
};
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const time = clockTime.nullable();
export const dailyShiftInput = z.object({
  ctvId: identifier,
  startTime: clockTime,
  endTime: clockTime,
}).refine(value => value.startTime !== value.endTime, 'Giờ bắt đầu và kết thúc ca phải khác nhau');
export const shiftInput = z.object({
  ctvId: identifier,
  autoSendTime: time,
  startTime: time.optional(),
  endTime: time.optional(),
}).refine(value => !value.startTime || value.startTime !== value.endTime, 'Giờ bắt đầu và kết thúc ca phải khác nhau');
export const newItem = z.object({
  ...subject,
  date: workDate,
  origin: z.enum(['DAY', 'NIGHT']),
  csId: identifier.optional(),
  nightNote: details.optional(),
});
const version = identifier;
export const deleteInput = z.object({ version });
const nightResult = { situation: z.enum(['COMPLETE', 'INCOMPLETE']), nightNote: details.optional() };
export const itemChange = z.discriminatedUnion('action', [
  z.object({ action: z.literal('edit'), version, ...subject }),
  z.object({ action: z.literal('night_result'), version, ...nightResult }),
  z.object({ action: z.literal('return_info'), version, ...nightResult, nightNote: details.min(1) }),
  z.object({ action: z.literal('cvht_result'), version, result: z.enum(['IN_PROGRESS', 'DONE']),
    handling: details, dueAt: z.string().datetime({ offset: true }).nullable() }),
  z.object({ action: z.literal('request_info'), version, request: details.min(1) }),
]);
export const sendInput = z.object({ ids: z.array(identifier).min(1).max(200) });
export const lookupInput = z.object({ search: z.string().trim().min(2).max(191) });
export type NewItem = z.infer<typeof newItem>;
export type ShiftInput = z.infer<typeof shiftInput>;
export type DailyShiftInput = z.infer<typeof dailyShiftInput>;
export type ItemChange = z.infer<typeof itemChange>;
