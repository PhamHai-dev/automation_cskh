import { createHash } from 'node:crypto';
import type { Prisma, ProgramType } from '@prisma/client';
import type { NormalizedSheetRow } from './sheet-sync.parser';

const MASTER_KEY_PREFIX = 'STUDENT_MASTER::';
export const STUDENT_MASTER_KEY_PREFIXES = [MASTER_KEY_PREFIX, 'JLPT::', 'KAIWA::'];

export const normalizeMasterIdentity = (value?: string | null) => value?.trim().toUpperCase() || '';

export function isStudentMasterKey(key: string | null) {
  return key != null && STUDENT_MASTER_KEY_PREFIXES.some(prefix => key.startsWith(prefix));
}

type MasterSourceIdentity = Pick<NormalizedSheetRow, 'externalId' | 'programType' | 'packageCode' | 'paidAt'>;

function studentMasterPackageKey(row: MasterSourceIdentity) {
  const identity = [normalizeMasterIdentity(row.externalId), row.programType, normalizeMasterIdentity(row.packageCode)];
  return MASTER_KEY_PREFIX + createHash('sha256').update(JSON.stringify(identity)).digest('hex') + '::';
}

export function studentMasterKey(row: MasterSourceIdentity) {
  return studentMasterPackageKey(row) + (row.paidAt ?? 'UNDATED');
}

export function studentMasterIdentityError(row: NormalizedSheetRow) {
  if (!row.externalId || /^(JLPT|KAIWA)_ROW_\d+$/.test(row.externalId)) return 'Thiếu Mã học viên (ID)';
  return null;
}

type MasterClassSource = Pick<NormalizedSheetRow, 'classCode' | 'className' | 'programType'>;
type MasterClass = { class_code: string | null; class_name: string; program_type: ProgramType };

export function indexStudentMasterClasses<T extends MasterClass>(classes: T[]) {
  const byCode = new Map<string, T[]>();
  const byName = new Map<string, T[]>();
  const add = (index: Map<string, T[]>, value: string | null, cls: T) => {
    const key = normalizeMasterIdentity(value);
    if (!key) return;
    const matches = index.get(key);
    if (matches) matches.push(cls);
    else index.set(key, [cls]);
  };

  for (const cls of classes) {
    add(byCode, cls.class_code, cls);
    add(byName, cls.class_name, cls);
  }

  return (row: MasterClassSource) => {
    const code = normalizeMasterIdentity(row.classCode);
    const matches = (code ? byCode.get(code) : byName.get(normalizeMasterIdentity(row.className))) ?? [];
    const label = row.classCode || row.className;
    const otherProgram = matches.find(cls => cls.program_type !== row.programType);
    if (otherProgram) {
      return {
        existingClass: null,
        error: `Lớp ${label} thuộc chương trình ${otherProgram.program_type}, khác chương trình ${row.programType} của nguồn`,
      };
    }
    if (matches.length > 1) {
      return { existingClass: null, error: `Có nhiều lớp khớp với ${label}. Cần kiểm tra mã lớp trên Web và trong nguồn` };
    }
    return { existingClass: matches[0] ?? null, error: null };
  };
}

type MasterTeacherSource = Pick<NormalizedSheetRow, 'teacherCode' | 'teacherName' | 'programType'>;
const masterTeacherSelect = { id: true, code: true, name: true } satisfies Prisma.TeacherSelect;
type MasterTeacher = Prisma.TeacherGetPayload<{ select: typeof masterTeacherSelect }>;

export function indexStudentMasterTeachers(teachers: MasterTeacher[]) {
  const byCode = new Map<string, MasterTeacher>();
  const byName = new Map<string, MasterTeacher | null>();
  for (const teacher of teachers) {
    byCode.set(normalizeMasterIdentity(teacher.code), teacher);
    const name = normalizeMasterIdentity(teacher.name);
    byName.set(name, byName.has(name) ? null : teacher);
  }
  return (row: MasterTeacherSource) => {
    const code = normalizeMasterIdentity(row.teacherCode);
    const codeMatch = code ? byCode.get(code) : undefined;
    if (codeMatch) return codeMatch;
    const name = normalizeMasterIdentity(row.teacherName);
    if (!name) return null;
    const nameMatch = byName.get(name);
    if (nameMatch !== undefined) return nameMatch;
    // Older JLPT workbooks can carry a teacher code in the teacher name column.
    return row.programType === 'JLPT' && !code ? byCode.get(name) ?? null : null;
  };
}

export function loadStudentMasterTeachers(db: Pick<Prisma.TransactionClient, 'teacher'>, row?: MasterTeacherSource) {
  const code = row?.teacherCode?.trim() || (row?.programType === 'JLPT' ? row.teacherName?.trim() : undefined);
  const name = row?.teacherName?.trim();
  return db.teacher.findMany({
    select: masterTeacherSelect,
    ...(row ? { where: { OR: [
      ...(code ? [{ code }] : []),
      ...(name ? [{ name }] : []),
    ] } } : {}),
  });
}

type MasterEnrollment = {
  external_sync_key: string | null;
  program_type: string;
  paid_at: Date | null;
  course_code: string | null;
  package: { code: string } | null;
};

export function matchStudentMasterEnrollment<T extends MasterEnrollment>(row: NormalizedSheetRow, enrollments: T[]) {
  const key = studentMasterKey(row);
  const exact = enrollments.find(enrollment => enrollment.external_sync_key === key);
  if (exact) return { enrollment: exact, error: null };

  const packageCode = normalizeMasterIdentity(row.packageCode);
  const courseCode = normalizeMasterIdentity(row.courseCode);
  const candidates = enrollments.filter(enrollment => {
    if (enrollment.program_type !== row.programType || enrollment.external_sync_key?.startsWith(MASTER_KEY_PREFIX)) return false;
    const code = normalizeMasterIdentity(enrollment.package?.code);
    // Older JLPT imports used the course code in place of the package code.
    return code === packageCode || enrollment.external_sync_key === row.syncKey ||
      (row.programType === 'JLPT' && Boolean(courseCode) &&
        (code === courseCode || (!code && normalizeMasterIdentity(enrollment.course_code) === courseCode)));
  });
  const matching = candidates.filter(enrollment => (enrollment.paid_at?.toISOString().slice(0, 10) ?? null) === row.paidAt);
  if (matching.length === 1) return { enrollment: matching[0], error: null };
  if (matching.length > 1) return { enrollment: undefined, error: 'Có nhiều ghi danh trùng chương trình, gói học và ngày đóng phí' };

  const undated = candidates.filter(enrollment => !enrollment.paid_at);
  if (row.paidAt && candidates.length === 1 && undated.length === 1 && !isStudentMasterKey(undated[0].external_sync_key)) {
    return { enrollment: undated[0], error: null };
  }
  const packageKey = studentMasterPackageKey(row);
  const hasConflictingMaster = enrollments.some(({ external_sync_key: savedKey }) => row.paidAt
    ? savedKey === packageKey + 'UNDATED'
    : savedKey?.startsWith(packageKey));
  if (undated.length > 0 || hasConflictingMaster || (!row.paidAt && candidates.length > 0)) {
    return { enrollment: undefined, error: 'Cần ngày đóng phí để phân biệt ghi danh cùng chương trình và gói học' };
  }
  return { enrollment: undefined, error: null };
}
