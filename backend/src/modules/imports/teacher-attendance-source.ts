import type { GoogleSheetSyncConfig, Prisma, Teacher } from '@prisma/client';

export type TeacherAttendanceProfile = Pick<Teacher, 'id' | 'code' | 'name' | 'active' | 'teaching_program'>;
type Program = 'KAIWA' | 'JLPT';
type Source = Pick<GoogleSheetSyncConfig, 'code' | 'flow_type' | 'program_type' | 'target_teacher_code'>;

export const teacherAttendanceProfileSelect = {
  id: true, code: true, name: true, active: true, teaching_program: true,
} as const;

const programs = ['KAIWA', 'JLPT'] as const;
const teacherFlows = ['TEACHER_ATTENDANCE', 'JLPT_LEARNING_LOG'];

export function teacherAttendanceSourceCode(program: Program, teacherId: number) {
  return `TEACHER_ATTENDANCE_${program}_${teacherId}`;
}

export function teacherAttendanceSourceIdentity(code: string) {
  const match = /^TEACHER_ATTENDANCE_(KAIWA|JLPT)_([1-9]\d*)$/i.exec(code);
  return match ? { program: match[1].toUpperCase() as Program, teacherId: Number(match[2]) } : undefined;
}

export function isTeacherAttendanceSource(source: Pick<Source, 'flow_type' | 'program_type'>) {
  return source.flow_type === 'TEACHER_ATTENDANCE'
    || (source.flow_type === 'JLPT_LEARNING_LOG' && source.program_type === 'JLPT');
}

export function teacherTeachesProgram(teacher: TeacherAttendanceProfile | undefined | null, program: string) {
  return Boolean(teacher?.active && teacher.code.trim() && (program === 'KAIWA' || program === 'JLPT')
    && (teacher.teaching_program === program || teacher.teaching_program === 'KAIWA_AND_JLPT'));
}

export function teacherSourceName(program: Program, teacher: TeacherAttendanceProfile) {
  const name = `Điểm danh GV ${program} - ${teacher.code} · ${teacher.name}`;
  return Array.from(name).slice(0, 191).join('');
}

export async function ensureTeacherAttendanceSources(
  db: Prisma.TransactionClient,
  teachers: TeacherAttendanceProfile[],
  sources?: Source[],
) {
  const pairs = teachers.flatMap(teacher => programs
    .filter(program => teacherTeachesProgram(teacher, program))
    .map(program => ({ program, teacher, code: teacherAttendanceSourceCode(program, teacher.id) })));
  if (!pairs.length) return 0;
  const existing = sources ?? await db.googleSheetSyncConfig.findMany({
    where: { flow_type: { in: teacherFlows }, target_teacher_code: { in: teachers.map(teacher => teacher.code) } },
    select: { code: true, flow_type: true, program_type: true, target_teacher_code: true },
  });
  const keyed = new Set(existing.map(source => source.code.toUpperCase()));
  const targets = new Set(existing.filter(isTeacherAttendanceSource).map(source =>
    `${source.program_type}:${source.target_teacher_code?.trim().toUpperCase()}`));
  const year = Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()));
  const data = pairs
    .filter(({ program, teacher, code }) => !keyed.has(code) && !targets.has(`${program}:${teacher.code.trim().toUpperCase()}`))
    .map(({ teacher, program, code }) => ({
      code,
      name: teacherSourceName(program, teacher),
      flow_type: program === 'JLPT' ? 'JLPT_LEARNING_LOG' : 'TEACHER_ATTENDANCE',
      program_type: program,
      source_type: 'LOCAL_FILE',
      target_teacher_code: teacher.code,
      sheet_name: `${year} スケジュール`,
      header_row: program === 'JLPT' ? 1 : 2,
      sync_year: year,
      enabled: false,
      last_status: 'IDLE',
    }));
  if (!data.length) return 0;
  return (await db.googleSheetSyncConfig.createMany({ data, skipDuplicates: true })).count;
}

export async function updateTeacherAttendanceSources(
  db: Prisma.TransactionClient,
  teacher: TeacherAttendanceProfile,
  previousCode: string,
) {
  if (teacher.code !== previousCode) {
    await db.googleSheetSyncConfig.updateMany({
      where: { flow_type: { in: teacherFlows }, target_teacher_code: previousCode },
      data: { target_teacher_code: teacher.code },
    });
  }
  for (const program of programs) {
    await db.googleSheetSyncConfig.updateMany({
      where: { code: teacherAttendanceSourceCode(program, teacher.id) },
      data: { target_teacher_code: teacher.code, name: teacherSourceName(program, teacher) },
    });
  }
  await ensureTeacherAttendanceSources(db, [teacher]);
}
