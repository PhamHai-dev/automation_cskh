import { Prisma } from '@prisma/client';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { AppError } from '../../middlewares/error.middleware';
import { prisma } from '../../prisma/client';
import { JlptBackupClass } from './jlpt-backup.adapter';

/** Queries stay enrollment-scoped, not merely class-scoped (shared classes contain other CS students). */
export async function jlptBackupCsScope(actor: AuthUser, db: any = prisma): Promise<number[] | null> {
  if (!actor?.id || !actor.roles?.some(r => ['ADMIN', 'MANAGE', 'CS'].includes(r))) throw new AppError(403, 'Backup NKHT chỉ dành cho ADMIN/MANAGE/CS.');
  if (actor.roles.includes('ADMIN')) return null;
  const assignments = actor.roles.includes('MANAGE') ? await db.manageAssignment.findMany({
    where: { manage_user_id: actor.id }, include: { cs_group: { include: { members: true } } },
  }) : [];
  return [...new Set<number>([actor.id, ...assignments.flatMap((a: any) => a.cs_group.members.map((m: any) => m.user_id))])];
}
export async function readJlptBackupSnapshot(db: Prisma.TransactionClient, classIds: number[], year: number, actor: AuthUser) {
  const allowed = await jlptBackupCsScope(actor, db);
  const classes = await db.class.findMany({
    where: { id: { in: classIds }, program_type: 'JLPT' },
    include: {
      class_teachers: { include: { teacher: true } },
      class_sessions: { where: { session_date: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) } }, orderBy: [{ session_number: 'asc' }, { id: 'asc' }] },
      enrollment_classes: { where: {
        status: { in: ['ACTIVE', 'TRANSFERRED'] },
        enrollment: { student: { deleted_at: null }, ...(allowed === null ? {} : { OR: [{ cs_id: { in: allowed } }, { cs_viewers: { some: { cs_id: { in: allowed } } } }] }) },
      }, include: { enrollment: { include: { student: true } }, attendance: { where: { deleted_at: null } }, jlpt_learning_records: true }, orderBy: { id: 'asc' } },
    }, orderBy: { id: 'asc' },
  });
  if (classes.length !== classIds.length || classes.some(c => !c.enrollment_classes.length)) throw new AppError(403, 'Lớp không tồn tại, không phải JLPT hoặc không có học viên thuộc phạm vi backup.');
  const result: JlptBackupClass[] = classes.map(c => ({
    id: c.id, code: c.class_code || '', level: String(c.level || '').toUpperCase(),
    teacherCode: [...new Set(c.class_teachers.map(t => t.teacher.code))].sort().join(', '),
    sessions: c.class_sessions.map(s => ({ id: s.id, number: s.session_number, date: s.session_date.toISOString().slice(0, 10), start: s.start_time || '', end: s.end_time, type: s.session_type, title: s.session_title })),
    students: c.enrollment_classes.map(ec => {
      const allowedSessions = new Set(c.class_sessions.filter(s => ec.status === 'ACTIVE' || ec.attendance.some(a => a.class_session_id === s.id)).map(s => s.id));
      return { enrollmentClassId: ec.id, externalId: ec.enrollment.student.external_id || '', name: ec.enrollment.student.full_name,
        attendance: ec.attendance.filter(a => allowedSessions.has(a.class_session_id)).map(a => ({ class_session_id: a.class_session_id, teacher_status: a.teacher_status, teacher_note: a.teacher_note })),
        learning: ec.jlpt_learning_records.filter(l => allowedSessions.has(l.class_session_id)).map(l => ({ class_session_id: l.class_session_id, preparation_rating: l.preparation_rating, attitude_rating: l.attitude_rating, homework_completed: l.homework_completed, test_correct_answers: l.test_correct_answers })),
      };
    }),
  }));
  const ecIds = result.flatMap(c => c.students.map(s => s.enrollmentClassId));
  const pendingCount = await db.jlptNormalizationTask.count({ where: { status: 'PENDING', class_id: { in: classIds }, enrollment_class_id: { in: ecIds } } });
  return { classes: result, pendingCount };
}
