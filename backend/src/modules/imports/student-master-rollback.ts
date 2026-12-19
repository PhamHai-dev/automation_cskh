import { isDeepStrictEqual } from 'node:util';
import { Prisma, type Enrollment, type GoogleSheetSyncRunItem, type Student } from '@prisma/client';
import { AppError } from '../../middlewares/error.middleware';

export interface MasterArtifacts {
  enrollmentClassId?: number;
  classId?: number;
  scheduleId?: number;
  assignmentId?: number;
  teacherId?: number;
  packageId?: number;
  saleId?: number;
  reportSourceCode?: string;
  careLogs?: Array<{ id: number; before: Pick<Prisma.CareLogUncheckedUpdateInput, 'content' | 'outcome' | 'cs_id'> | null }>;
}

type MasterSnapshot = {
  existed?: boolean;
  studentExisted?: boolean;
  studentId?: number;
  studentData?: Prisma.StudentUncheckedUpdateInput | null;
  enrollmentId?: number;
  enrollmentData?: Prisma.EnrollmentUncheckedUpdateInput;
  jlptMasterMetadata?: Record<string, { present: boolean; value: Prisma.JsonValue }>;
  masterMetadata?: Record<string, { present: boolean; value: Prisma.JsonValue }>;
  syncKey?: string;
  rowStateKey?: string;
  artifacts?: MasterArtifacts;
};

const snapshot = (value: Prisma.JsonValue): MasterSnapshot => (value ?? {}) as MasterSnapshot;
const timestamp = (value: unknown) => value instanceof Date ? value.toISOString() : value;

export function masterFields(record: object, fields: object): Record<string, unknown> {
  return Object.fromEntries(Object.keys(fields).map(key => [key, (record as Record<string, unknown>)[key]]));
}

export function masterFieldChanged(record: object, expected: object): boolean {
  return Object.entries(masterFields(record, expected)).some(([key, value]) =>
    !isDeepStrictEqual(timestamp(value), timestamp((expected as Record<string, unknown>)[key])));
}

export function studentMasterSnapshotChanged(
  enrollment: Enrollment & { student: Student }, value: Prisma.JsonValue, legacyRolledBack = false,
): boolean {
  const after = snapshot(value);
  const fields = { ...after.enrollmentData };
  if (legacyRolledBack) fields.status = 'CANCELLED';
  const metadata = (enrollment.program_metadata ?? {}) as Prisma.JsonObject;
  return masterFieldChanged(enrollment, fields) ||
    Boolean(after.studentData && masterFieldChanged(enrollment.student, after.studentData)) ||
    Object.entries(after.masterMetadata ?? {}).some(([key, entry]) =>
      Object.prototype.hasOwnProperty.call(metadata, key) !== entry.present || !isDeepStrictEqual(metadata[key] ?? null, entry.value));
}

export function isStudentMasterRollbackItem(item: GoogleSheetSyncRunItem): boolean {
  const after = snapshot(item.after_snapshot);
  const before = snapshot(item.before_snapshot);
  return item.entity_type === 'StudentEnrollment' && (after.artifacts !== undefined || before.existed === false ||
    Object.prototype.hasOwnProperty.call(before.enrollmentData ?? {}, 'package_id'));
}

export async function undoStudentMasterItem(
  tx: Prisma.TransactionClient, item: GoogleSheetSyncRunItem, configId: number, force: boolean,
) {
  const before = snapshot(item.before_snapshot);
  const after = snapshot(item.after_snapshot);
  const enrollment = await tx.enrollment.findUnique({
    where: { id: Number(after.enrollmentId) },
    include: {
      student: true,
      enrollment_classes: { include: { _count: { select: { attendance: true, jlpt_learning_records: true, jlpt_normalization_tasks: true } } } },
      _count: { select: { care_logs: true, care_tasks: true, message_deliveries: true, automation_enrollments: true, cs_viewers: true } },
    },
  });
  if (!enrollment || !after.syncKey || enrollment.external_sync_key !== after.syncKey || enrollment.student_id !== after.studentId) {
    throw new AppError(409, 'Ghi danh của phiên không còn khớp với dữ liệu cần hoàn tác.');
  }
  if (!force && studentMasterSnapshotChanged(enrollment, item.after_snapshot, item.status === 'ROLLED_BACK')) {
    throw new AppError(409, 'Hồ sơ hoặc ghi danh đã thay đổi sau lần đồng bộ.');
  }

  const artifacts = after.artifacts;
  const removeLinks = enrollment.enrollment_classes.filter(ec => artifacts
    ? ec.id === artifacts.enrollmentClassId
    : before.existed === false && ec.created_at <= item.created_at);
  const insertedCareLogs = artifacts?.careLogs?.filter(log => log.before === null).length ?? 0;
  if (removeLinks.some(ec => Object.values(ec._count).some(Boolean)) ||
      (before.existed === false && (removeLinks.length !== enrollment.enrollment_classes.length ||
        enrollment._count.care_logs !== insertedCareLogs || enrollment._count.care_tasks ||
        enrollment._count.message_deliveries || enrollment._count.automation_enrollments || enrollment._count.cs_viewers))) {
    throw new AppError(409, 'Ghi danh có dữ liệu phát sinh sau đồng bộ hoặc dữ liệu liên quan cần giữ lại.');
  }
  if (!force && (removeLinks.some(link => link.updated_at > item.created_at) ||
    await tx.careLog.count({ where: { id: { in: artifacts?.careLogs?.map(log => log.id) ?? [] },
      enrollment_id: enrollment.id, updated_at: { gt: item.created_at } } }))) {
    throw new AppError(409, 'Liên kết lớp hoặc nội dung chăm sóc đã thay đổi sau phiên đồng bộ.');
  }

  for (const log of artifacts?.careLogs ?? []) {
    const where = { id: log.id, enrollment_id: enrollment.id };
    if (log.before) await tx.careLog.updateMany({ where, data: log.before });
    else await tx.careLog.deleteMany({ where });
  }
  await tx.enrollmentClass.deleteMany({ where: { id: { in: removeLinks.map(ec => ec.id) }, enrollment_id: enrollment.id } });
  if (before.existed === false) {
    await tx.enrollment.delete({ where: { id: enrollment.id } });
  } else if (before.enrollmentData) {
    const { program_metadata, ...restoreFields } = before.enrollmentData;
    const fields: Prisma.EnrollmentUncheckedUpdateInput = restoreFields;
    const previous = before.masterMetadata ?? before.jlptMasterMetadata;
    if (previous) {
      const metadata = { ...(enrollment.program_metadata as Prisma.JsonObject | null) };
      for (const [key, entry] of Object.entries(previous)) {
        if (entry.present) metadata[key] = entry.value;
        else delete metadata[key];
      }
      fields.program_metadata = Object.keys(metadata).length ? metadata : Prisma.DbNull;
    } else if (program_metadata !== undefined) {
      fields.program_metadata = program_metadata === null ? Prisma.DbNull : program_metadata;
    }
    await tx.enrollment.update({ where: { id: enrollment.id }, data: fields });
  }
  if (before.studentData) {
    await tx.student.update({ where: { id: enrollment.student_id }, data: before.studentData });
  }
  await tx.googleSheetRowState.deleteMany({
    where: { config_id: configId, sync_key: after.rowStateKey ?? after.syncKey, enrollment_id: enrollment.id },
  });
}

export async function removeUnusedMasterArtifacts(tx: Prisma.TransactionClient, items: GoogleSheetSyncRunItem[]) {
  const origins = items.map(item => ({
    before: snapshot(item.before_snapshot), after: snapshot(item.after_snapshot), at: item.created_at,
  }));
  const ownership = (key: 'classId' | 'scheduleId' | 'assignmentId' | 'teacherId' | 'packageId' | 'saleId') =>
    origins.flatMap(({ after, at }) => {
      const id = after.artifacts?.[key];
      return id ? [{ id, updated_at: { lte: at } }] : [];
    });

  const unusedClass = { enrollment_classes: { none: {} }, class_sessions: { none: {} } };
  const schedules = ownership('scheduleId');
  await tx.classSchedule.deleteMany({ where: {
    OR: schedules.map(({ id, updated_at }) => ({ id, updated_at,
      class: { enrollment_classes: { none: { created_at: { gt: updated_at.lte } } } } })),
    generated_sessions: { none: {} }, auto_attendance_executions: { none: {} },
  } });
  const assignments = await tx.classTeacher.findMany({ where: { OR: ownership('assignmentId') },
    select: { id: true, teacher_id: true, teacher: { select: { user_id: true } } } });
  const assignmentOwners = new Map(ownership('assignmentId').map(row => [row.id, row.updated_at.lte]));
  await tx.classTeacher.deleteMany({ where: { OR: assignments.map(({ id, teacher_id, teacher }) => {
    const at = assignmentOwners.get(id)!;
    return { id, class: {
      enrollment_classes: { none: { created_at: { gt: at } } },
      class_sessions: { none: { created_at: { gt: at }, teacher_id: { in: [teacher_id, ...(teacher.user_id ? [teacher.user_id] : [])] } } },
    } };
  }) } });
  const classes = await tx.class.findMany({ where: { OR: ownership('classId') }, select: { id: true, class_code: true } });
  const classSources = await tx.googleSheetSyncConfig.findMany({
    where: { target_class_code: { in: classes.flatMap(cls => cls.class_code ?? []) } }, select: { target_class_code: true },
  });
  const configuredClasses = new Set(classSources.map(source => source.target_class_code?.toLowerCase()));
  await tx.class.deleteMany({ where: {
    id: { in: classes.filter(cls => !configuredClasses.has(cls.class_code?.toLowerCase())).map(cls => cls.id) }, ...unusedClass,
    class_schedules: { none: {} }, class_teachers: { none: {} },
    jlpt_template_change_requests: { none: {} }, jlpt_normalization_tasks: { none: {} } } });
  const teachers = await tx.teacher.findMany({ where: { OR: ownership('teacherId'), user_id: null, class_teachers: { none: {} } },
    select: { id: true, code: true } });
  const teacherSessions = await tx.classSession.findMany({
    where: { teacher_id: { in: teachers.map(teacher => teacher.id) } }, select: { teacher_id: true },
  });
  const teacherSources = await tx.googleSheetSyncConfig.findMany({
    where: { target_teacher_code: { in: teachers.map(teacher => teacher.code) } }, select: { target_teacher_code: true },
  });
  const assignedTeachers = new Set(teacherSessions.map(session => session.teacher_id));
  const configuredTeachers = new Set(teacherSources.map(source => source.target_teacher_code?.toLowerCase()));
  await tx.teacher.deleteMany({ where: { id: { in: teachers.filter(teacher =>
    !assignedTeachers.has(teacher.id) && !configuredTeachers.has(teacher.code.toLowerCase())).map(teacher => teacher.id) } } });
  await tx.package.deleteMany({ where: { OR: ownership('packageId'), enrollments: { none: {} } } });
  await tx.sale.deleteMany({ where: { OR: ownership('saleId'), enrollments: { none: {} } } });

  const students = origins.flatMap(({ before, after, at }) => before.studentExisted === false && after.studentId
    ? [{ id: after.studentId, updated_at: { lte: at } }] : []);
  const availableStudents = await tx.student.findMany({ where: { OR: students,
    enrollments: { none: {} }, contacts: { none: {} }, zalo_contact_relations: { none: {} }, line_contact_relations: { none: {} } }, select: { id: true } });
  const usedStudents = await tx.broadcastRecipient.findMany({ where: { student_id: { in: availableStudents.map(s => s.id) } }, select: { student_id: true } });
  const usedIds = new Set(usedStudents.map(row => row.student_id));
  const removableStudents = availableStudents.filter(s => !usedIds.has(s.id)).map(s => s.id);
  const sources = origins.flatMap(({ after, at }) =>
    after.studentId && removableStudents.includes(after.studentId) && after.artifacts?.reportSourceCode
      ? [{ code: after.artifacts.reportSourceCode, updated_at: { lte: at } }] : []);
  await tx.googleSheetSyncConfig.deleteMany({ where: { OR: sources, sync_runs: { none: {} }, row_states: { none: {} },
    enabled: false, spreadsheet_url: null, local_file_path: null } });
  await tx.student.deleteMany({ where: { id: { in: removableStudents } } });
}
