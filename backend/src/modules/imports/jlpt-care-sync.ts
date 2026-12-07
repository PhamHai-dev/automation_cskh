import { isDeepStrictEqual } from 'node:util';
import { Prisma } from '@prisma/client';
import { AppError } from '../../middlewares/error.middleware';
import type { NormalizedSheetRow } from './sheet-sync.parser';
import { studentMasterKey } from './student-master-sync';

export const JLPT_CARE_ENROLLMENT_INCLUDE = {
  student: { select: { external_id: true, deleted_at: true } },
  package: { select: { code: true } },
  enrollment_classes: { select: { class: { select: { class_code: true, class_name: true } } } },
  care_logs: { orderBy: { id: 'desc' } },
} satisfies Prisma.EnrollmentInclude;

export type JlptCareEnrollment = Prisma.EnrollmentGetPayload<{ include: typeof JLPT_CARE_ENROLLMENT_INCLUDE }>;

const CARE_FIELDS = {
  exchange_info: 'Trao đổi với học viên',
  callback_note: 'Lịch hẹn gọi',
  hot_issue_note: 'Điểm nóng',
  post_course_care: 'Chăm sóc sau kết thúc',
};

const METADATA_LABELS: Record<string, string> = {
  satisfaction_score_b18: 'Điểm hài lòng (B18)', exam_score: 'Điểm thi thật', exam_status: 'Tình trạng thi thật',
  test_scores: 'Điểm kiểm tra', special_support: 'Hỗ trợ đặc biệt', renewal_note: 'Tái tục',
  latest_class_code: 'Mã lớp gần nhất', paid_month: 'Tháng nộp học phí',
  exam_registration: 'Tình trạng đăng ký thi', exam_result: 'Tình trạng thi',
};

type CareValues = Partial<Record<keyof typeof CARE_FIELDS, string | null>>;
type CareLogValues = Pick<JlptCareEnrollment['care_logs'][number], 'content' | 'outcome'>;
type CareSnapshot = {
  fields: CareValues;
  metadata: Record<string, { present: boolean; value: Prisma.JsonValue }>;
  logs: Array<{ id: number; values: CareLogValues | null }>;
};

const jsonObject = (value: unknown): Prisma.JsonObject =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Prisma.JsonObject : {};
const normalized = (value: string | null | undefined) => value?.trim().toUpperCase() || '';

export function readJlptExamStatuses(value: unknown) {
  const metadata = jsonObject(value);
  if (!Object.hasOwn(metadata, 'exam_status') && Object.hasOwn(metadata, 'exam_status_final')) {
    return { exam_status: metadata.exam_result ?? null, exam_result: metadata.exam_status_final ?? null };
  }
  return { exam_status: metadata.exam_status ?? null, exam_result: metadata.exam_result ?? null };
}

export function matchJlptCareEnrollment(row: NormalizedSheetRow, candidates: JlptCareEnrollment[]) {
  if (!row.externalId) return undefined;
  const eligible = candidates.filter(enrollment => enrollment.program_type === 'JLPT' &&
    enrollment.student.external_id === row.externalId && enrollment.student.deleted_at === null);
  const masterKey = studentMasterKey(row);
  const matchingMaster = eligible.find(enrollment => enrollment.external_sync_key === masterKey);
  if (matchingMaster) return matchingMaster;
  const exact = eligible.filter(enrollment => enrollment.external_sync_key === row.syncKey);
  if (exact.length > 0) return exact.length === 1 ? exact[0] : undefined;

  const course = normalized(row.courseCode);
  const packageCode = normalized(row.packageCode);
  const classCode = normalized(row.classCode);
  const className = normalized(row.className);
  const matching = eligible.filter(enrollment => {
    const targetCourse = normalized(enrollment.course_code);
    if (course && targetCourse && course !== targetCourse) return false;
    if (normalized(enrollment.package?.code) !== packageCode && (!course || targetCourse !== course)) return false;
    return (!classCode && !className) || enrollment.enrollment_classes.some(({ class: cls }) =>
      Boolean((classCode && normalized(cls.class_code) === classCode) || (className && normalized(cls.class_name) === className)));
  });
  return matching.length === 1 ? matching[0] : undefined;
}

export function getJlptCareChanges(row: NormalizedSheetRow, enrollment: JlptCareEnrollment) {
  const values = {
    exchange_info: row.exchangeInfo, callback_note: row.callbackNote,
    hot_issue_note: row.hotIssueNote, post_course_care: row.postCourseCare,
  };
  const before: CareSnapshot = { fields: {}, metadata: {}, logs: [] };
  const after: CareSnapshot = { fields: {}, metadata: {}, logs: [] };
  const diffs: Array<{ field: string; label: string; before: unknown; after: unknown; sourceValue?: unknown }> = [];

  for (const field of Object.keys(CARE_FIELDS) as Array<keyof typeof CARE_FIELDS>) {
    const value = values[field];
    if (value == null || value === enrollment[field]) continue;
    before.fields[field] = enrollment[field];
    after.fields[field] = value;
    diffs.push({ field, label: CARE_FIELDS[field], before: enrollment[field], after: value });
  }

  const metadata = jsonObject(enrollment.program_metadata);
  const examStatuses = readJlptExamStatuses(metadata);
  for (const [field, label] of Object.entries(METADATA_LABELS)) {
    if (!Object.hasOwn(row.programMetadata, field)) continue;
    const source = row.programMetadata[field] as Prisma.JsonValue;
    const value = field === 'test_scores' || field === 'special_support'
      ? { ...jsonObject(metadata[field]), ...jsonObject(source) }
      : source;
    const previous = field === 'exam_status' || field === 'exam_result' ? examStatuses[field] : metadata[field];
    if (isDeepStrictEqual(previous, value)) continue;
    before.metadata[field] = { present: Object.hasOwn(metadata, field), value: metadata[field] ?? null };
    after.metadata[field] = { present: true, value };
    diffs.push({ field, label, before: previous ?? null, after: value, sourceValue: source });
  }
  if (!Object.hasOwn(metadata, 'exam_status') && Object.hasOwn(metadata, 'exam_status_final') &&
    (after.metadata.exam_status || after.metadata.exam_result)) {
    for (const field of ['exam_status', 'exam_result'] as const) {
      if (after.metadata[field]) continue;
      before.metadata[field] = { present: Object.hasOwn(metadata, field), value: metadata[field] ?? null };
      after.metadata[field] = { present: true, value: examStatuses[field] };
    }
  }

  const logs = row.careLogs.flatMap(log => {
    const existing = enrollment.care_logs.find(item => item.after_session_number === log.after_session_number);
    const previous = existing ? { content: existing.content, outcome: existing.outcome } : null;
    const next = { content: log.content, outcome: log.outcome };
    if (isDeepStrictEqual(previous, next)) return [];
    diffs.push({ field: `care_log_${log.after_session_number}`, label: log.after_session_number === 40
      ? 'Nội dung CS cuối khóa' : `Nội dung CS sau buổi ${log.after_session_number}`,
      before: previous?.content ?? null, after: next.content });
    return [{ session: log.after_session_number, id: existing?.id, before: previous, after: next }];
  });
  return { before, after, diffs, logs };
}

export function jlptCareSnapshotMatches(snapshot: CareSnapshot, enrollment: JlptCareEnrollment): boolean {
  const metadata = jsonObject(enrollment.program_metadata);
  return Object.entries(snapshot.fields).every(([key, value]) => enrollment[key as keyof CareValues] === value) &&
    Object.entries(snapshot.metadata).every(([key, entry]) => Object.hasOwn(metadata, key) === entry.present &&
      isDeepStrictEqual(metadata[key] ?? null, entry.value)) &&
    snapshot.logs.every(({ id, values }) => {
      const log = enrollment.care_logs.find(item => item.id === id);
      return isDeepStrictEqual(log ? { content: log.content, outcome: log.outcome } : null, values);
    });
}

export async function writeJlptCareEnrollmentFields(tx: Prisma.TransactionClient, enrollment: JlptCareEnrollment, snapshot: CareSnapshot) {
  const metadata = { ...jsonObject(enrollment.program_metadata) };
  for (const [key, entry] of Object.entries(snapshot.metadata)) {
    if (entry.present) metadata[key] = entry.value;
    else delete metadata[key];
  }
  await tx.enrollment.update({ where: { id: enrollment.id }, data: {
    ...snapshot.fields,
    ...(Object.keys(snapshot.metadata).length ? { program_metadata: metadata as Prisma.InputJsonValue } : {}),
    external_synced_at: new Date(),
  } });
}

export async function restoreJlptCareSnapshot(tx: Prisma.TransactionClient, enrollment: JlptCareEnrollment,
  before: CareSnapshot, after: CareSnapshot, force: boolean) {
  if (!force && !jlptCareSnapshotMatches(after, enrollment)) {
    throw new AppError(409, 'Nội dung chăm sóc trên Web đã thay đổi sau phiên đồng bộ.');
  }
  await writeJlptCareEnrollmentFields(tx, enrollment, before);
  for (const { id, values } of before.logs) {
    if (values) {
      const updated = await tx.careLog.updateMany({ where: { id, enrollment_id: enrollment.id }, data: values });
      if (!updated.count) throw new AppError(409, 'Mốc chăm sóc cần hoàn tác đã bị xóa trên Web.');
    } else {
      await tx.careLog.deleteMany({ where: { id, enrollment_id: enrollment.id } });
    }
  }
}

export type JlptCareSnapshot = CareSnapshot;
