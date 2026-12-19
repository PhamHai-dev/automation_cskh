import { jlptActiveEnrollmentWhere } from '../../shared/utils/jlpt-active-state-filter';
import { Prisma } from '@prisma/client';
import { prisma } from '../../prisma/client';
import {
  CreateStudentDTO,
  UpdateStudentDTO,
  StudentListQueryOptions,
  StudentListMeta,
  JlptAttendanceReportQueryOptions,
  UpdateJlptAttendanceReportDTO,
} from './students.types';
import { AuthUser, isCtvOnly } from '../../middlewares/auth.middleware';
import { AppError } from '../../middlewares/error.middleware';
import { getAccessibleClassIds } from '../classes/classes.scope';
import { createKaiwaStudyReportSource } from '../imports/kaiwa-study-report-source';
import {
  buildJlptAttendanceReportRow,
  computeJlptReportSummary,
  DEFAULT_JLPT_ATTENDANCE_THRESHOLDS,
  JLPT_COURSE_TRACK_LIST,
  JLPT_EXAM_SCHEDULE_CONFIG,
  JlptAttendanceReportRow,
  matchesJlptWarningFilter,
} from './jlpt-attendance-report.util';

function isTeacherOnlyActor(actor: AuthUser): boolean {
  return (
    actor.roles.includes('TEACHER') &&
    !actor.roles.includes('ADMIN') &&
    !actor.roles.includes('MANAGE') &&
    !actor.roles.includes('CS')
  );
}

function webProgramMetadata(incoming: Record<string, unknown> | null, current?: Prisma.JsonValue) {
  const next = { ...incoming };
  const saved = (current ?? {}) as Prisma.JsonObject;
  for (const field of ['sheet_teacher_name', 'kaiwa_class_name']) {
    if (Object.hasOwn(saved, field)) next[field] = saved[field];
    else delete next[field];
  }
  if (!Object.hasOwn(next, 'learning_source') && Object.hasOwn(saved, 'learning_source')) {
    next.learning_source = saved.learning_source;
  }
  return !incoming && !Object.keys(next).length ? Prisma.DbNull : next as Prisma.InputJsonObject;
}

export const SAFE_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  active: true,
  last_login_at: true,
} as const;

/**
 * Keep the student endpoints compatible with databases that predate the JLPT
 * foundation migration. An `include: { class: ... }` implicitly selects every
 * scalar Class column, including the newer `program_type` column.
 */
const STUDENT_CLASS_SELECT = {
  id: true,
  class_code: true,
  class_name: true,
  level: true,
  model_type: true,
  attendance_source: true,
  active: true,
  created_at: true,
  updated_at: true,
  class_teachers: {
    include: {
      teacher: {
        include: {
          user: {
            select: SAFE_USER_SELECT,
          },
        },
      },
    },
  },
  class_schedules: true,
} as const;

/** Same assigned-group + self scope already used by the student list. */
export async function getStudentCsScope(actor: AuthUser): Promise<number[] | undefined> {
  if (actor.roles.includes('ADMIN')) return undefined;
  if (actor.roles.includes('MANAGE')) {
    const assignments = await prisma.manageAssignment.findMany({
      where: { manage_user_id: actor.id },
      include: { cs_group: { include: { members: true } } },
    });
    return Array.from(new Set([actor.id, ...assignments.flatMap(a => a.cs_group.members.map(m => m.user_id))]));
  }
  if (actor.roles.includes('CS')) return [actor.id];
  throw new AppError(403, 'Bạn không có quyền truy cập học viên');
}

function getStudentReadCsScope(actor: AuthUser): Promise<number[] | undefined> {
  return isCtvOnly(actor.roles) ? Promise.resolve(undefined) : getStudentCsScope(actor);
}

/**
 * B.5/D9: True when the user row's stored roles JSON contains the CS role.
 * enrollment.cs_id is the only scope grant, so every explicit cs_id
 * assignment must land on a CS-role account (no name/email guessing).
 */
async function isCsRoleUser(userId: number, tx?: any): Promise<boolean> {
  const client = tx ?? prisma;
  const user = await client.user.findUnique({
    where: { id: userId },
    select: { roles: true },
  });
  return !!user && Array.isArray(user.roles) && (user.roles as string[]).includes('CS');
}

/**
 * Resolve and authorize the enrollment owner (cs_id) for a create request.
 * An explicit cs_id is validated against the actor's scope and the CS role;
 * with no explicit assignment the creator keeps ownership of what they create.
 * sale_name is plain handover data and never participates in this decision.
 */
async function resolveCreateCsId(
  requestedCsId: number | undefined,
  actor: AuthUser,
  allowedCsIds: number[] | undefined
): Promise<number> {
  if (requestedCsId === undefined) return actor.id;
  const csId = Number(requestedCsId);
  if (allowedCsIds !== undefined && !allowedCsIds.includes(csId)) {
    throw new AppError(403, 'Bạn không được gán học viên cho tài khoản CVHT ngoài phạm vi phụ trách');
  }
  if (!(await isCsRoleUser(csId))) {
    throw new AppError(400, 'Tài khoản được gán làm CVHT phụ trách phải có vai trò CS');
  }
  return csId;
}

/**
 * Authorize an explicit cs_id reassignment on update. Ownership transfer is
 * only a deliberate act via data.cs_id; ADMIN may target any CS-role account,
 * MANAGE is limited to its assigned CS group, CS may keep only its own id.
 * The target must be an active CS-role user (B.5/D9).
 */
async function authorizeUpdatedCsId(csId: number, tx: any, allowedCsIds: number[] | undefined): Promise<void> {
  if (allowedCsIds !== undefined && !allowedCsIds.includes(Number(csId))) {
    throw new AppError(403, 'CVHT không được chuyển học viên sang tài khoản CVHT khác');
  }
  const user = await tx.user.findUnique({
    where: { id: Number(csId) },
    select: { roles: true, active: true },
  });
  const roles = user && Array.isArray(user.roles) ? (user.roles as string[]) : [];
  if (!user || !user.active || !roles.includes('CS')) {
    throw new AppError(400, 'CVHT được gán phải là tài khoản CS đang hoạt động');
  }
}

function normalizeStudentModelFilter(raw?: string | null): '1:1' | '1:2' | '1:n' | undefined {
  if (!raw || !raw.trim()) return undefined;
  const trimmed = raw.trim();
  const upper = trimmed.toUpperCase();
  if (upper === '1:1' || upper === '1-1' || upper === 'ONE_TO_ONE' || trimmed.toLowerCase().includes('kèm')) {
    return '1:1';
  }
  if (upper === '1:2' || upper === '1-2' || upper === 'ONE_TO_TWO') {
    return '1:2';
  }
  if (upper === '1:N' || upper === '1-N' || upper === 'ONE_TO_N' || upper === 'GROUP' || trimmed.toLowerCase().includes('nhóm')) {
    return '1:n';
  }
  return undefined;
}

export class StudentsRepository {
  /**
   * Builds the enrollment filter combining mandatory actor scope (`allowedCsIds`)
   * with optional query filters using `AND` so query filters can NEVER widen scope.
   */
  private buildEnrollmentFilter(
    allowedCsIds: number[] | undefined,
    options: StudentListQueryOptions,
    opts?: { includeProgramType?: boolean; includeStatus?: boolean },
  ): any {
    const includeProgram = opts?.includeProgramType ?? true;
    const includeStatus = opts?.includeStatus ?? true;

    const normalizedProgram =
      includeProgram && options.programType && options.programType.toUpperCase() !== 'ALL'
        ? options.programType.toUpperCase()
        : undefined;

    const normalizedModel = normalizeStudentModelFilter(options.model);
    const normalizedPayment =
      options.payment && ['PAID', 'DEBT', 'UNSET'].includes(options.payment.trim().toUpperCase())
        ? (options.payment.trim().toUpperCase() as 'PAID' | 'DEBT' | 'UNSET')
        : undefined;

    const hasAdvanced =
      Boolean(options.cvht && options.cvht.trim()) ||
      Boolean(options.jlptActiveState) ||
      Boolean(includeStatus && options.status && options.status.trim()) ||
      Boolean(normalizedModel) ||
      Boolean(normalizedPayment) ||
      Boolean(options.sale && options.sale.trim()) ||
      Boolean(options.packageName && options.packageName.trim()) ||
      Boolean(options.courseCode && options.courseCode.trim()) ||
      Boolean(options.teacherName && options.teacherName.trim()) ||
      Boolean(options.teacherCode && options.teacherCode.trim()) ||
      Boolean(options.className && options.className.trim()) ||
      Boolean(options.classCode && options.classCode.trim()) ||
      Boolean(options.schedulePattern && options.schedulePattern.trim()) ||
      Boolean(options.startTime && options.startTime.trim()) ||
      Boolean(options.startDateExact || options.startDateFrom || options.startDateTo) ||
      Boolean(options.endDateExact || options.endDateFrom || options.endDateTo) ||
      options.totalSessionsExact !== undefined ||
      options.totalSessionsMin !== undefined ||
      options.totalSessionsMax !== undefined ||
      options.remainingSessionsExact !== undefined ||
      options.remainingSessionsMin !== undefined ||
      options.remainingSessionsMax !== undefined ||
      options.hasClass !== undefined ||
      options.hasTeacher !== undefined;

    // Keep exact legacy structure when only scope/csId/programType are used
    if (!hasAdvanced) {
      const enrollmentFilter: any = {};
      if (allowedCsIds !== undefined) {
        if (options.csId) {
          if (allowedCsIds.includes(options.csId)) {
            enrollmentFilter.OR = [
              { cs_id: options.csId },
              { cs_viewers: { some: { cs_id: options.csId } } },
            ];
          } else {
            enrollmentFilter.cs_id = { in: [] };
          }
        } else {
          enrollmentFilter.OR = [
            { cs_id: { in: allowedCsIds } },
            { cs_viewers: { some: { cs_id: { in: allowedCsIds } } } },
          ];
        }
      } else if (options.csId) {
        enrollmentFilter.OR = [
          { cs_id: options.csId },
          { cs_viewers: { some: { cs_id: options.csId } } },
        ];
      }
      if (normalizedProgram) {
        enrollmentFilter.program_type = normalizedProgram;
      }
      return enrollmentFilter;
    }

    const andClauses: any[] = [];
    if (allowedCsIds !== undefined) {
      if (options.csId) {
        if (allowedCsIds.includes(options.csId)) {
          andClauses.push({
            OR: [
              { cs_id: options.csId },
              { cs_viewers: { some: { cs_id: options.csId } } },
            ],
          });
        } else {
          andClauses.push({ cs_id: { in: [] } });
        }
      } else {
        andClauses.push({
          OR: [
            { cs_id: { in: allowedCsIds } },
            { cs_viewers: { some: { cs_id: { in: allowedCsIds } } } },
          ],
        });
      }
    } else if (options.csId) {
      andClauses.push({
        OR: [
          { cs_id: options.csId },
          { cs_viewers: { some: { cs_id: options.csId } } },
        ],
      });
    }

    if (normalizedProgram) {
      andClauses.push({ program_type: normalizedProgram });
    }

    if (options.jlptActiveState) andClauses.push(jlptActiveEnrollmentWhere(options.jlptActiveState));

    if (includeStatus && options.status && options.status.trim()) {
      const st = options.status.trim().toUpperCase();
      if (st === 'STUDYING') {
        andClauses.push({
          OR: [
            { status: 'STUDYING' as any },
            {
              status: { in: ['WAITING_CLASS', 'NOT_STARTED'] as any },
              enrollment_classes: { some: {} },
            },
          ],
        });
      } else if (st === 'WAITING_CLASS') {
        andClauses.push({
          status: { in: ['WAITING_CLASS', 'NOT_STARTED'] as any },
          enrollment_classes: { none: {} },
        });
      } else {
        andClauses.push({ status: st as any });
      }
    }

    if (normalizedModel) {
      if (normalizedModel === '1:1') {
        andClauses.push({
          OR: [
            { class_model: { in: ['1:1', '1-1', 'ONE_TO_ONE'] } },
            { class_model: { contains: '1:1' } },
            { class_model: { contains: 'kèm' } },
            { class_model: { contains: 'Kèm' } },
            { enrollment_classes: { some: { class: { model_type: 'ONE_TO_ONE' as any } } } },
          ],
        });
      } else if (normalizedModel === '1:2') {
        andClauses.push({
          OR: [
            { class_model: { in: ['1:2', '1-2', 'ONE_TO_TWO'] } },
            { class_model: { contains: '1:2' } },
            { enrollment_classes: { some: { class: { model_type: 'ONE_TO_TWO' as any } } } },
          ],
        });
      } else {
        andClauses.push({
          OR: [
            { class_model: { in: ['1:n', '1-n', '1:N', '1-N', 'ONE_TO_N', 'GROUP', 'Nhóm', 'nhóm'] } },
            { class_model: { contains: '1:n' } },
            { class_model: { contains: 'Nhóm' } },
            { class_model: { contains: 'nhóm' } },
            { enrollment_classes: { some: { class: { model_type: 'ONE_TO_N' as any } } } },
          ],
        });
      }
    }

    if (normalizedPayment) {
      const debtClauses = [
        { payment_status: { in: ['DEBT', 'PARTIAL', 'UNPAID', 'debt', 'partial', 'unpaid'] } },
        { payment_status: { contains: 'nợ' } },
        { payment_status: { contains: 'Nợ' } },
        { payment_status: { contains: 'chưa' } },
        { payment_status: { contains: 'Chưa' } },
        { payment_status: { contains: 'thiếu' } },
        { payment_status: { contains: 'Thiếu' } },
        { payment_status: { contains: 'phần' } },
        { payment_status: { contains: 'Phần' } },
      ];
      if (normalizedPayment === 'DEBT') {
        andClauses.push({ OR: debtClauses });
      } else if (normalizedPayment === 'UNSET') {
        andClauses.push({
          OR: [
            { payment_status: null },
            { payment_status: '' },
            { payment_status: '—' },
          ],
        });
      } else if (normalizedPayment === 'PAID') {
        andClauses.push({
          AND: [
            { payment_status: { not: null } },
            { NOT: { payment_status: { in: ['', '—'] } } },
            { NOT: { OR: debtClauses } },
          ],
        });
      }
    }

    if (options.cvht && options.cvht.trim()) {
      const cvht = options.cvht.trim();
      if (cvht.toUpperCase() === 'UNASSIGNED') {
        andClauses.push({ cs_id: null as any });
      } else if (cvht.toUpperCase().startsWith('CODE:')) {
        const targetCode = cvht.slice(5).trim();
        andClauses.push({
          cs: {
            OR: [
              { staff_code: { equals: targetCode } },
              { code: { equals: targetCode } },
              { staff_code: { contains: targetCode } },
              { code: { contains: targetCode } },
            ],
          },
        });
      } else if (cvht.toUpperCase().startsWith('ID:')) {
        const targetId = parseInt(cvht.slice(3).trim(), 10);
        if (!Number.isNaN(targetId)) {
          if (allowedCsIds !== undefined) {
            andClauses.push({
              cs_id: allowedCsIds.includes(targetId) ? targetId : { in: [] },
            });
          } else {
            andClauses.push({ cs_id: targetId });
          }
        }
      } else {
        andClauses.push({
          cs: {
            OR: [
              { staff_code: { contains: cvht } },
              { code: { contains: cvht } },
              { name: { contains: cvht } },
            ],
          },
        });
      }
    }

    if (options.sale && options.sale.trim()) {
      const sale = options.sale.trim();
      andClauses.push({
        OR: [
          { sale_name: { contains: sale } },
          { sale: { name: { contains: sale } } },
          { cs: { name: { contains: sale } } },
          { cs: { email: { contains: sale } } },
        ],
      });
    }

    if (options.packageName && options.packageName.trim()) {
      const packageName = options.packageName.trim();
      andClauses.push({
        package: {
          OR: [
            { name: { contains: packageName } },
            { code: { contains: packageName } },
          ],
        },
      });
    }

    if (options.courseCode && options.courseCode.trim()) {
      andClauses.push({ course_code: { contains: options.courseCode.trim() } });
    }

    if (options.teacherName && options.teacherName.trim()) {
      andClauses.push({
        enrollment_classes: {
          some: {
            class: {
              class_teachers: {
                some: { active: true, teacher: { name: { contains: options.teacherName.trim() } } },
              },
            },
          },
        },
      });
    }

    if (options.teacherCode && options.teacherCode.trim()) {
      andClauses.push({
        enrollment_classes: {
          some: {
            class: {
              class_teachers: {
                some: { active: true, teacher: { code: { contains: options.teacherCode.trim() } } },
              },
            },
          },
        },
      });
    }

    if ((options.className && options.className.trim()) || (options.classCode && options.classCode.trim())) {
      const classPredicates: any[] = [];
      if (options.className?.trim()) {
        classPredicates.push({ class_name: { contains: options.className.trim() } });
      }
      if (options.classCode?.trim()) {
        classPredicates.push({ class_code: { contains: options.classCode.trim() } });
      }
      andClauses.push({
        enrollment_classes: { some: { class: { OR: classPredicates } } },
      });
    }

    if (options.schedulePattern && options.schedulePattern.trim()) {
      andClauses.push({
        enrollment_classes: {
          some: {
            class: {
              class_schedules: {
                some: { active: true, schedule_pattern: { contains: options.schedulePattern.trim() } },
              },
            },
          },
        },
      });
    }

    if (options.startTime && options.startTime.trim()) {
      andClauses.push({
        enrollment_classes: {
          some: {
            class: {
              class_schedules: {
                some: { active: true, start_time: { contains: options.startTime.trim() } },
              },
            },
          },
        },
      });
    }

    if (options.startDateOp === 'EXACT' && options.startDateExact) {
      andClauses.push({ start_date: new Date(`${options.startDateExact}T00:00:00.000Z`) });
    } else if (options.startDateFrom || options.startDateTo) {
      const dateCondition: any = {};
      if (options.startDateFrom) dateCondition.gte = new Date(`${options.startDateFrom}T00:00:00.000Z`);
      if (options.startDateTo) dateCondition.lte = new Date(`${options.startDateTo}T00:00:00.000Z`);
      andClauses.push({ start_date: dateCondition });
    }

    if (options.endDateOp === 'EXACT' && options.endDateExact) {
      andClauses.push({ end_date: new Date(`${options.endDateExact}T00:00:00.000Z`) });
    } else if (options.endDateFrom || options.endDateTo) {
      const dateCondition: any = {};
      if (options.endDateFrom) dateCondition.gte = new Date(`${options.endDateFrom}T00:00:00.000Z`);
      if (options.endDateTo) dateCondition.lte = new Date(`${options.endDateTo}T00:00:00.000Z`);
      andClauses.push({ end_date: dateCondition });
    }

    if (options.totalSessionsOp === 'EXACT' && options.totalSessionsExact !== undefined) {
      andClauses.push({ total_sessions: options.totalSessionsExact });
    } else if (options.totalSessionsMin !== undefined || options.totalSessionsMax !== undefined) {
      const numberCondition: any = {};
      if (options.totalSessionsMin !== undefined) numberCondition.gte = options.totalSessionsMin;
      if (options.totalSessionsMax !== undefined) numberCondition.lte = options.totalSessionsMax;
      andClauses.push({ total_sessions: numberCondition });
    }

    if (options.remainingSessionsOp === 'EXACT' && options.remainingSessionsExact !== undefined) {
      andClauses.push({ external_remaining_sessions: options.remainingSessionsExact });
    } else if (options.remainingSessionsMin !== undefined || options.remainingSessionsMax !== undefined) {
      const numberCondition: any = {};
      if (options.remainingSessionsMin !== undefined) numberCondition.gte = options.remainingSessionsMin;
      if (options.remainingSessionsMax !== undefined) numberCondition.lte = options.remainingSessionsMax;
      andClauses.push({ external_remaining_sessions: numberCondition });
    }

    if (options.hasClass !== undefined) {
      andClauses.push({
        enrollment_classes: options.hasClass ? { some: {} } : { none: {} },
      });
    }

    if (options.hasTeacher !== undefined) {
      const teacherAssignment = {
        class: { class_teachers: { some: { active: true } } },
      };
      andClauses.push({
        enrollment_classes: options.hasTeacher
          ? { some: teacherAssignment }
          : { none: teacherAssignment },
      });
    }

    return andClauses.length === 1 ? andClauses[0] : { AND: andClauses };
  }

  private buildStudentWhere(
    allowedCsIds: number[] | undefined,
    options: StudentListQueryOptions,
    opts?: { includeProgramType?: boolean; includeStatus?: boolean },
  ): any {
    const enrollmentFilter = this.buildEnrollmentFilter(allowedCsIds, options, opts);
    const hasEnrollmentFilter = Object.keys(enrollmentFilter).length > 0;
    const hasSearch = Boolean(options.search && options.search.trim());
    const hasGender = Boolean(options.gender && options.gender.trim());
    const hasBirthYear = options.birthYearMin !== undefined || options.birthYearMax !== undefined;
    const hasOccupation = Boolean(options.occupation && options.occupation.trim());

    if (!hasSearch && !hasGender && !hasBirthYear && !hasOccupation) {
      const activeStudentClause = { deleted_at: null };
      return {
        where: hasEnrollmentFilter
          ? { AND: [activeStudentClause, { enrollments: { some: enrollmentFilter } }] }
          : activeStudentClause,
        enrollmentFilter: hasEnrollmentFilter ? enrollmentFilter : undefined,
      };
    }

    const andClauses: any[] = [];
    if (hasEnrollmentFilter) {
      andClauses.push({ enrollments: { some: enrollmentFilter } });
    }
    if (hasGender) {
      andClauses.push({ gender: options.gender!.trim() });
    }
    if (hasBirthYear) {
      const yearCondition: any = {};
      if (options.birthYearMin !== undefined) yearCondition.gte = options.birthYearMin;
      if (options.birthYearMax !== undefined) yearCondition.lte = options.birthYearMax;
      andClauses.push({ birth_year: yearCondition });
    }
    if (hasOccupation) {
      andClauses.push({ occupation: { contains: options.occupation!.trim() } });
    }
    if (hasSearch) {
      const q = options.search!.trim();
      const hvIdMatch = q.match(/^hv_?0*(\d+)$/i);
      const parsedStudentId = hvIdMatch ? parseInt(hvIdMatch[1], 10) : undefined;
      andClauses.push({
        OR: [
          { full_name: { contains: q } },
          { phone: { contains: q } },
          { external_id: { contains: q } },
          { email: { contains: q } },
          ...(parsedStudentId && !Number.isNaN(parsedStudentId) ? [{ id: parsedStudentId }] : []),
          {
            enrollments: {
              some: {
                ...(hasEnrollmentFilter ? { AND: [enrollmentFilter] } : {}),
                enrollment_classes: {
                  some: {
                    class: {
                      OR: [
                        { class_code: { contains: q } },
                        { class_name: { contains: q } },
                        {
                          class_teachers: {
                            some: {
                              teacher: {
                                name: { contains: q },
                              },
                            },
                          },
                        },
                      ],
                    },
                  },
                },
              },
            },
          },
        ],
      });
    }

    const activeStudentClause = { deleted_at: null };

    return {
      where:
        andClauses.length === 0
          ? activeStudentClause
          : { AND: [activeStudentClause, ...andClauses] },
      enrollmentFilter: hasEnrollmentFilter ? enrollmentFilter : undefined,
    };
  }

  async findAll(options: StudentListQueryOptions) {
    // List and facets use the same read scope. A sale name never grants access.
    const allowedCsIds = await getStudentReadCsScope(options.actor as AuthUser);
    const { where, enrollmentFilter } = this.buildStudentWhere(allowedCsIds, options);

    const page = options.page && options.page >= 1 ? options.page : 1;
    const pageSize = options.pageSize && options.pageSize >= 1 ? Math.min(options.pageSize, 200) : 25;

    return prisma.student.findMany({
      where,
      ...(options.isPaginated ? { skip: (page - 1) * pageSize, take: pageSize } : {}),
      include: {
        enrollments: {
          where: enrollmentFilter,
          include: {
            package: true,
            sale: true,
            cs: {
              select: {
                id: true,
                code: true,
                name: true,
                email: true,
                staff_code: true,
              },
            },
            cs_viewers: {
              include: {
                cs: { select: { id: true, code: true, name: true, email: true, staff_code: true } },
                transferred_to: { select: { id: true, code: true, name: true, email: true, staff_code: true } },
              },
            },
            enrollment_classes: {
              include: {
                class: {
                  select: STUDENT_CLASS_SELECT,
                },
                attendance: {
                  where: { deleted_at: null },
                  select: {
                    id: true,
                    status: true,
                    reconciliation_state: true,
                    class_session: {
                      select: {
                        id: true,
                        session_date: true,
                      },
                    },
                  },
                },
              },
            },
            care_logs: {
              orderBy: { after_session_number: 'asc' },
            },
          },
          orderBy: { created_at: 'desc' },
        },
      },
      orderBy: [{ id: 'asc' }],
    });
  }

  async computeMeta(options: StudentListQueryOptions, currentData: any[]): Promise<StudentListMeta> {
    const allowedCsIds = await getStudentReadCsScope(options.actor as AuthUser);
    const page = options.page && options.page >= 1 ? options.page : 1;
    const isPaginated = Boolean(options.isPaginated);

    // Base scope + filters WITHOUT program_type for programCounts
    const { where: whereNoProgram, enrollmentFilter: enrFilterNoProgram } = this.buildStudentWhere(
      allowedCsIds,
      options,
      { includeProgramType: false },
    );

    let rowsForFacets: any[] = currentData;
    if ((isPaginated || (options.programType && options.programType.toUpperCase() !== 'ALL')) && typeof (prisma.student as any).findMany === 'function') {
      try {
        const fetched = await prisma.student.findMany({
          where: whereNoProgram,
          select: {
            id: true,
            enrollments: {
              where: enrFilterNoProgram,
              select: {
                cs_id: true,
                program_type: true,
                status: true,
                sale_name: true,
                sale: { select: { name: true } },
                cs: { select: { id: true, name: true, email: true, staff_code: true, code: true } },
                enrollment_classes: { select: { id: true } },
              },
              orderBy: { created_at: 'desc' },
            },
          },
        });
        if (Array.isArray(fetched)) {
          rowsForFacets = fetched;
        }
      } catch {
        rowsForFacets = currentData;
      }
    }

    let kaiwa = 0;
    let jlpt = 0;
    const statusCounts: Record<string, number> = {};
    const cvhtSet = new Set<string>(['CVHT01', 'CVHT02', 'CVHT03']);
    const salesSet = new Set<string>();
    const csOptionsMap = new Map<string, { value: string; label: string }>();
    const normalizedProgramFilter =
      options.programType && options.programType.toUpperCase() !== 'ALL'
        ? options.programType.toUpperCase()
        : undefined;

    let matchingTotal = 0;
    for (const s of rowsForFacets) {
      const enr = s.enrollments?.[0];
      const pType = (enr?.program_type || 'KAIWA').toUpperCase();
      if (pType === 'JLPT') {
        jlpt++;
      } else {
        kaiwa++;
      }

      if (!normalizedProgramFilter || pType === normalizedProgramFilter) {
        matchingTotal++;
        const hasClass = Array.isArray(enr?.enrollment_classes) && enr.enrollment_classes.length > 0;
        const rawSt = enr?.status || 'NOT_STARTED';
        const st =
          hasClass && (rawSt === 'WAITING_CLASS' || rawSt === 'NOT_STARTED')
            ? 'STUDYING'
            : rawSt;
        statusCounts[st] = (statusCounts[st] || 0) + 1;
      }

      for (const e of s.enrollments || []) {
        if (e.cs?.staff_code) cvhtSet.add(String(e.cs.staff_code).toUpperCase());
        if (e.cs?.code) cvhtSet.add(String(e.cs.code).toUpperCase());
        if (e.sale_name) salesSet.add(e.sale_name);
        if (e.sale?.name) salesSet.add(e.sale.name);
        if (e.cs?.name) salesSet.add(e.cs.name);
        if (e.cs?.email) salesSet.add(e.cs.email);

        const csId = e.cs_id ?? e.cs?.id;
        const code = String(e.cs?.staff_code || e.cs?.code || '').trim();
        const name = String(e.cs?.name || '').trim();
        if (csId || code || name) {
          const key = code ? `CODE:${code.toUpperCase()}` : `ID:${csId}`;
          if (!csOptionsMap.has(key)) {
            const label =
              code && name
                ? `${code} - ${name}`
                : code || name || `CVHT #${csId}`;
            csOptionsMap.set(key, { value: key, label });
          }
        }
      }
    }

    const total = isPaginated ? matchingTotal : currentData.length;
    const effectivePageSize = isPaginated
      ? (options.pageSize && options.pageSize >= 1 ? Math.min(options.pageSize, 200) : 25)
      : Math.max(1, currentData.length);
    const totalPages = Math.max(1, Math.ceil(total / effectivePageSize));

    return {
      page: isPaginated ? page : 1,
      pageSize: effectivePageSize,
      total,
      totalPages,
      facets: {
        programCounts: {
          all: kaiwa + jlpt,
          kaiwa,
          jlpt,
        },
        statusCounts,
      },
      filterOptions: {
        cvhtList: Array.from(cvhtSet).filter(Boolean).sort(),
        salesList: Array.from(salesSet).filter(Boolean).sort(),
        csOptions: Array.from(csOptionsMap.values()).sort((a, b) =>
          a.label.localeCompare(b.label, 'vi-VN'),
        ),
      },
    };
  }

  async findById(id: number, actor: AuthUser) {
    if (isTeacherOnlyActor(actor)) {
      const accessibleClassIds = (await getAccessibleClassIds(actor)) ?? [];
      if (accessibleClassIds.length === 0) {
        throw new AppError(403, 'Bạn không phụ trách học viên này');
      }
      const student = await prisma.student.findFirst({
        where: { id, deleted_at: null },
        include: {
          enrollments: {
            where: {
              enrollment_classes: {
                some: { class_id: { in: accessibleClassIds } },
              },
            },
            include: {
              package: true,
              sale: true,
              cs: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  staff_code: true,
                },
              },
              enrollment_classes: {
                where: { class_id: { in: accessibleClassIds } },
                include: {
                  class: {
                    select: STUDENT_CLASS_SELECT,
                  },
                  attendance: { where: { deleted_at: null } },
                },
              },
              care_logs: {
                orderBy: { after_session_number: 'asc' },
              },
              care_tasks: true,
            },
            orderBy: { created_at: 'desc' },
          },
        },
      });
      if (student && student.enrollments.length === 0) {
        throw new AppError(403, 'Bạn không phụ trách học viên này');
      }
      return student;
    }

    const allowedCsIds = await getStudentReadCsScope(actor);
    const student = await prisma.student.findFirst({
      where: { id, deleted_at: null },
      include: {
        enrollments: {
          ...(allowedCsIds !== undefined
            ? {
                where: {
                  OR: [
                    { cs_id: { in: allowedCsIds } },
                    { cs_viewers: { some: { cs_id: { in: allowedCsIds } } } },
                  ],
                },
              }
            : {}),
          include: {
            package: true,
            sale: true,
            cs: {
              select: {
                id: true,
                code: true,
                name: true,
                email: true,
                staff_code: true,
              },
            },
            cs_viewers: {
              include: {
                cs: { select: { id: true, code: true, name: true, email: true, staff_code: true } },
                transferred_to: { select: { id: true, code: true, name: true, email: true, staff_code: true } },
              },
            },
            enrollment_classes: {
              include: {
                class: {
                  select: STUDENT_CLASS_SELECT,
                },
                attendance: { where: { deleted_at: null } },
              },
            },
            care_logs: {
              orderBy: { after_session_number: 'asc' },
            },
            care_tasks: true,
          },
          orderBy: { created_at: 'desc' },
        },
      },
    });
    if (student && allowedCsIds !== undefined && student.enrollments.length === 0) {
      throw new AppError(403, 'Bạn không phụ trách học viên này');
    }
    return student;
  }

  async findByPhone(phone: string) {
    return prisma.student.findFirst({
      where: { phone, deleted_at: null }
    });
  }

  async findByEmail(email: string) {
    return prisma.student.findFirst({
      where: { email, deleted_at: null }
    });
  }

  async create(data: CreateStudentDTO, actor: AuthUser) {
    // B.5/D9: resolve the owner BEFORE the transaction. An explicit cs_id must
    // be a CS-role account inside the actor's scope; otherwise the creator owns
    // the enrollment. sale_name below is stored as plain handover data and is
    // never matched against users or used to grant access.
    const allowedCsIds = await getStudentCsScope(actor);
    const csId = await resolveCreateCsId(data.cs_id, actor, allowedCsIds);

    return prisma.$transaction(async (tx) => {
      const dob = data.date_of_birth ? new Date(data.date_of_birth) : undefined;

      // 1. Create Student
      const student = await tx.student.create({
        data: {
          external_id: data.external_id ? String(data.external_id).trim() : undefined,
          full_name: data.full_name.trim(),
          gender: data.gender || undefined,
          phone: data.phone ? String(data.phone).trim() : undefined,
          email: data.email ? String(data.email).trim() : undefined,
          date_of_birth: dob,
          birth_year: data.birth_year,
          occupation: data.occupation || undefined,
          zalo_uid: data.zalo_uid || undefined,
          line_uid: data.line_uid || undefined,
          note: data.note || undefined,
        },
      });

      // 2. Resolve the unified package/product for both programs.
      const trimmedPackageCode = String(data.package_code || '').trim();
      const packageRecord = trimmedPackageCode
        ? await tx.package.upsert({
            where: { code: trimmedPackageCode },
            update: {},
            create: {
              code: trimmedPackageCode,
              name: `Gói ${trimmedPackageCode}`,
              default_total_sessions: data.total_sessions ? Number(data.total_sessions) : 30,
              active: true,
            },
          })
        : null;

      // 3. Create Enrollment (cs_id already authorized above)
      const enrollment = await tx.enrollment.create({
        data: {
          student_id: student.id,
          package_id: packageRecord?.id,
          course_code: data.course_code ? String(data.course_code).trim() : undefined,
          cs_id: csId,
          program_type: data.program_type || 'KAIWA',
          ...(data.program_metadata !== undefined ? { program_metadata: webProgramMetadata(data.program_metadata) } : {}),
          sale_name: data.sale_name ? String(data.sale_name).trim() : undefined,
          student_source_status: data.student_source_status || 'Học viên chuẩn',
          course_content: data.course_content || 'Tiếng Nhật Kaiwa',
          payment_status: data.payment_status || 'Đã đóng đủ',
          level: data.level || 'N5',
          total_sessions: data.total_sessions ? Number(data.total_sessions) : 30,
          external_remaining_sessions:
            data.external_remaining_sessions !== undefined && data.external_remaining_sessions !== ''
              ? Number(data.external_remaining_sessions)
              : 30,
          attended_previous_years:
            data.attended_previous_years !== undefined && data.attended_previous_years !== ''
              ? Number(data.attended_previous_years)
              : 0,
          class_model: data.class_model || 'Nhóm',
          sales_note: data.sales_note || undefined,
          paid_at: data.paid_at ? new Date(data.paid_at) : undefined,
          start_date: data.start_date ? new Date(data.start_date) : undefined,
          end_date: data.end_date ? new Date(data.end_date) : undefined,
          status: (data.status as any) || 'STUDYING',
          study_report_url: data.study_report_url || undefined,
          exchange_info: data.exchange_info || undefined,
          callback_note: data.callback_note || undefined,
          hot_issue_note: data.hot_issue_note || undefined,
          post_course_care: data.post_course_care || undefined,
          handed_over_at: data.handed_over_at ? new Date(data.handed_over_at) : undefined,
          account_created_at: data.account_created_at
            ? new Date(data.account_created_at)
            : undefined,
        },
      });

      if (enrollment.program_type === 'KAIWA') {
        await createKaiwaStudyReportSource(tx, student, csId);
      }

      // 4. Create or link Class & Schedules
      if (data.class_name || data.schedule_pattern) {
        const className =
          data.class_name?.trim() ||
          `Lớp ${student.full_name} (${data.schedule_pattern})`;

        let classObj = await tx.class.findFirst({
          where: { class_name: className },
        });

        if (!classObj) {
          classObj = await tx.class.create({
            data: {
              class_name: className,
              model_type: data.class_model === '1:1' ? 'ONE_TO_ONE' : 'ONE_TO_N',
              attendance_source: 'LEARNING_SYSTEM',
              active: true,
            },
          });
        }

        // A schedule requires an explicit pattern; time and duration may remain missing
        // so the data-quality flow can report them instead of inventing defaults.
        if (data.schedule_pattern) {
          await tx.classSchedule.create({
            data: {
              class_id: classObj.id,
              start_time: data.start_time || null,
              schedule_pattern: data.schedule_pattern,
            },
          });
        }

        // Teacher
        if (data.teacher_name || data.teacher_code) {
          const teacherName = data.teacher_name?.trim() || '';
          const teacherCode = data.teacher_code?.trim() || '';
          let teacherRec = null;

          if (teacherCode) {
            teacherRec = await tx.teacher.findUnique({
              where: { code: teacherCode },
            });
          }

          if (!teacherRec && teacherName) {
            teacherRec = await tx.teacher.findFirst({
              where: {
                OR: [
                  { name: { contains: teacherName } },
                  { code: teacherName },
                ],
              },
            });
          }

          if (!teacherRec) {
            const finalCode = teacherCode || ('GV_' + (teacherName || 'GV').toUpperCase().replace(/[^A-Z0-9]/g, '_').slice(0, 20));
            const finalName = teacherName || teacherCode;
            teacherRec = await tx.teacher.create({
              data: {
                name: finalName,
                code: finalCode,
                active: true,
              },
            });
          }

          await tx.classTeacher.create({
            data: {
              class_id: classObj.id,
              teacher_id: teacherRec.id,
              role: 'MAIN',
            },
          });
        }

        // EnrollmentClass
        await tx.enrollmentClass.create({
          data: {
            enrollment_id: enrollment.id,
            class_id: classObj.id,
            sequence_no: 1,
            status: 'ACTIVE',
          },
        });
      }

      return student;
    });
  }

  async update(id: number, data: UpdateStudentDTO, actor: AuthUser) {
    if (isTeacherOnlyActor(actor)) {
      const accessibleClassIds = (await getAccessibleClassIds(actor)) ?? [];
      if (accessibleClassIds.length === 0) {
        throw new AppError(403, 'Bạn không phụ trách học viên này');
      }
      if (!Number.isInteger(data.enrollment_id) || data.enrollment_id <= 0) {
        throw new AppError(400, 'Hãy chọn rõ ghi danh cần cập nhật');
      }
      return prisma.$transaction(async (tx) => {
        const enrollment = await tx.enrollment.findFirst({
          where: {
            student_id: id,
            id: data.enrollment_id,
            enrollment_classes: {
              some: { class_id: { in: accessibleClassIds } },
            },
          },
          orderBy: { id: 'desc' },
        });
        if (!enrollment) {
          throw new AppError(403, 'Bạn không phụ trách học viên này');
        }

        const enrollmentUpdate: any = {};
        if (data.program_metadata !== undefined) {
          enrollmentUpdate.program_metadata = webProgramMetadata(data.program_metadata, enrollment.program_metadata);
        }
        if (data.exchange_info !== undefined) enrollmentUpdate.exchange_info = data.exchange_info || null;
        if (data.study_report_url !== undefined) enrollmentUpdate.study_report_url = data.study_report_url || null;

        if (Object.keys(enrollmentUpdate).length > 0) {
          await tx.enrollment.update({
            where: { id: enrollment.id },
            data: enrollmentUpdate,
          });
        }

        return tx.student.findUnique({ where: { id } });
      });
    }

    const allowedCsIds = await getStudentCsScope(actor);
    if (!Number.isInteger(data.enrollment_id) || data.enrollment_id <= 0) {
      throw new AppError(400, 'Hãy chọn rõ ghi danh cần cập nhật');
    }
    // B.5/D9: reject an out-of-scope cs_id before opening the transaction; the
    // CS-role check on the target runs inside the transaction below.
    if (allowedCsIds !== undefined && data.cs_id !== undefined && !allowedCsIds.includes(Number(data.cs_id))) {
      throw new AppError(403, 'CVHT không được chuyển học viên sang tài khoản CVHT khác');
    }

    return prisma.$transaction(async (tx) => {
      // Select the target enrollment before changing the Student row. This
      // prevents a CS from using the globally newest enrollment as an escape
      // hatch when a student has multiple enrollment records.
      const enrollmentWhere: any = {
        student_id: id,
        ...(data.enrollment_id !== undefined ? { id: data.enrollment_id } : {}),
        ...(allowedCsIds !== undefined
          ? { cs_id: allowedCsIds.length === 1 ? allowedCsIds[0] : { in: allowedCsIds } }
          : {}),
      };
      let enrollment = await tx.enrollment.findFirst({
        where: enrollmentWhere,
        orderBy: { id: 'desc' },
        include: {
          enrollment_classes: {
            include: {
              class: {
                select: STUDENT_CLASS_SELECT,
              },
            },
          },
        },
      });
      if (!enrollment) {
        if (allowedCsIds !== undefined && (tx.enrollment as any)?.findFirst) {
          const readonlyEnrollment = await tx.enrollment.findFirst({
            where: {
              student_id: id,
              ...(data.enrollment_id !== undefined ? { id: data.enrollment_id } : {}),
              cs_viewers: { some: { cs_id: { in: allowedCsIds } } },
            },
            select: { id: true },
          });
          if (readonlyEnrollment) {
            throw new AppError(
              403,
              'Học viên này đã được bàn giao sang CSKH khác, bạn chỉ có quyền xem và không được chỉnh sửa',
            );
          }
        }
        throw new AppError(403, 'Bạn không phụ trách học viên hoặc ghi danh này');
      }

      const metadataPatch = data.program_metadata_patch;
      const isJlpt = enrollment.program_type === 'JLPT';
      if ((isJlpt && (data.course_teacher_type !== undefined || metadataPatch?.kaiwa_class_name !== undefined)) ||
        (!isJlpt && (metadataPatch?.active_state !== undefined || metadataPatch?.expected_start_date !== undefined ||
          metadataPatch?.tuition_fee !== undefined))) {
        throw new AppError(400, 'Trường chỉnh sửa không thuộc chương trình của ghi danh');
      }

      // A class/schedule/teacher edit affects every enrollment in that class.
      // Reject it when any affected enrollment is outside the actor's scope.
      const targetClass = enrollment.enrollment_classes?.[0]?.class;
      const editsClass = ['class_name', 'start_time', 'schedule_pattern', 'teacher_name', 'teacher_code']
        .some(key => data[key as keyof UpdateStudentDTO] !== undefined);
      if (allowedCsIds !== undefined && editsClass && targetClass) {
        const outsideScope = await tx.enrollmentClass.findFirst({
          where: { class_id: targetClass.id, enrollment: { cs_id: { notIn: allowedCsIds } } },
          select: { id: true },
        });
        if (outsideScope) throw new AppError(403, 'Lớp học có ghi danh ngoài phạm vi phụ trách');
      }

      const dob = data.date_of_birth ? new Date(data.date_of_birth) : undefined;

      // 1. Update Student
      const student = await tx.student.update({
        where: { id },
        data: {
          ...(data.external_id !== undefined
            ? { external_id: data.external_id ? String(data.external_id).trim() : null }
            : {}),
          ...(data.full_name !== undefined ? { full_name: data.full_name.trim() } : {}),
          ...(data.gender !== undefined ? { gender: data.gender } : {}),
          ...(data.phone !== undefined ? { phone: data.phone ? String(data.phone).trim() : null } : {}),
          ...(data.email !== undefined ? { email: data.email ? String(data.email).trim() : null } : {}),
          ...(data.date_of_birth !== undefined ? { date_of_birth: dob || null } : {}),
          ...(data.birth_year !== undefined ? { birth_year: data.birth_year } : {}),
          ...(data.occupation !== undefined ? { occupation: data.occupation || null } : {}),
          ...(data.zalo_uid !== undefined ? { zalo_uid: data.zalo_uid || null } : {}),
          ...(data.line_uid !== undefined ? { line_uid: data.line_uid || null } : {}),
          ...(data.note !== undefined ? { note: data.note || null } : {}),
        },
      });

      // 2. Prepare Enrollment update
      const enrollmentUpdate: any = {};
      if (data.program_type !== undefined) enrollmentUpdate.program_type = data.program_type;
      if (data.program_metadata !== undefined) {
        enrollmentUpdate.program_metadata = webProgramMetadata(data.program_metadata, enrollment.program_metadata);
      }
      if (data.cs_id !== undefined) {
        // B.5/D9: explicit ownership transfer must target an active CS-role
        // account and stay inside the actor's scope (ADMIN: any CS account).
        await authorizeUpdatedCsId(Number(data.cs_id), tx, allowedCsIds);
        enrollmentUpdate.cs_id = Number(data.cs_id);
      }
      if (data.package_code !== undefined) {
        const trimmedPkg = String(data.package_code).trim();
        if (trimmedPkg) {
          const pkg = await tx.package.upsert({
            where: { code: trimmedPkg },
            update: {},
            create: {
              code: trimmedPkg,
              name: `Gói ${trimmedPkg}`,
              default_total_sessions: Number(data.total_sessions) || enrollment.total_sessions,
              active: true,
            },
          });
          enrollmentUpdate.package_id = pkg.id;
        } else {
          enrollmentUpdate.package_id = null;
        }
      }
      if (data.course_code !== undefined)
        enrollmentUpdate.course_code = data.course_code ? String(data.course_code).trim() : null;
      if (data.sale_name !== undefined) enrollmentUpdate.sale_name = data.sale_name || null;
      if (data.student_source_status !== undefined)
        enrollmentUpdate.student_source_status = data.student_source_status || null;
      if (data.course_content !== undefined)
        enrollmentUpdate.course_content = data.course_content || null;
      if (data.course_teacher_type !== undefined)
        enrollmentUpdate.course_teacher_type = data.course_teacher_type || null;
      if (data.payment_status !== undefined)
        enrollmentUpdate.payment_status = data.payment_status || null;
      if (data.level !== undefined) enrollmentUpdate.level = data.level || null;
      if (data.total_sessions !== undefined)
        enrollmentUpdate.total_sessions = Number(data.total_sessions) || 30;
      if (data.external_remaining_sessions !== undefined && data.external_remaining_sessions !== '')
        enrollmentUpdate.external_remaining_sessions = Number(data.external_remaining_sessions);
      if (data.attended_previous_years !== undefined)
        enrollmentUpdate.attended_previous_years =
          data.attended_previous_years === '' || data.attended_previous_years === null
            ? null
            : Number(data.attended_previous_years);
      if (data.class_model !== undefined)
        enrollmentUpdate.class_model = data.class_model || null;
      if (data.sales_note !== undefined)
        enrollmentUpdate.sales_note = data.sales_note || null;
      if (data.paid_at !== undefined)
        enrollmentUpdate.paid_at = data.paid_at ? new Date(data.paid_at) : null;
      if (data.start_date !== undefined)
        enrollmentUpdate.start_date = data.start_date ? new Date(data.start_date) : null;
      if (data.end_date !== undefined)
        enrollmentUpdate.end_date = data.end_date ? new Date(data.end_date) : null;
      if (data.status !== undefined)
        enrollmentUpdate.status = data.status as any;
      if (data.study_report_url !== undefined)
        enrollmentUpdate.study_report_url = data.study_report_url || null;
      if (data.exchange_info !== undefined)
        enrollmentUpdate.exchange_info = data.exchange_info || null;
      if (data.callback_note !== undefined)
        enrollmentUpdate.callback_note = data.callback_note || null;
      if (data.hot_issue_note !== undefined)
        enrollmentUpdate.hot_issue_note = data.hot_issue_note || null;
      if (data.post_course_care !== undefined)
        enrollmentUpdate.post_course_care = data.post_course_care || null;
      if (data.handed_over_at !== undefined)
        enrollmentUpdate.handed_over_at = data.handed_over_at ? new Date(data.handed_over_at) : null;
      if (data.account_created_at !== undefined)
        enrollmentUpdate.account_created_at = data.account_created_at
          ? new Date(data.account_created_at)
          : null;

      // `enrollment` was selected above using the actor scope and optional
      // explicit enrollment_id; never fall back to a global latest record.

      if (enrollment) {
        if (Object.keys(enrollmentUpdate).length > 0) {
          await tx.enrollment.update({
            where: { id: enrollment.id },
            data: enrollmentUpdate,
          });
        }

        if (metadataPatch && Object.keys(metadataPatch).length) {
          await tx.$executeRaw`
            UPDATE enrollments
            SET program_metadata = JSON_MERGE_PATCH(
              COALESCE(program_metadata, JSON_OBJECT()), CAST(${JSON.stringify(metadataPatch)} AS JSON)
            ), updated_at = NOW(3)
            WHERE id = ${enrollment.id}
          `;
        }

        // Update class or schedule
        const ec = enrollment.enrollment_classes?.[0];
        if (ec?.class) {
          if (data.class_name && data.class_name !== ec.class.class_name) {
            await tx.class.update({
              where: { id: ec.class.id },
              data: { class_name: data.class_name },
            });
          }
          const sched = ec.class.class_schedules?.[0];
          if (sched && (data.start_time !== undefined || data.schedule_pattern !== undefined)) {
            await tx.classSchedule.update({
              where: { id: sched.id },
              data: {
                ...(data.start_time !== undefined ? { start_time: data.start_time || null } : {}),
                ...(data.schedule_pattern !== undefined ? { schedule_pattern: data.schedule_pattern } : {}),
              },
            });
          } else if (!sched && data.schedule_pattern) {
            await tx.classSchedule.create({
              data: {
                class_id: ec.class.id,
                start_time: data.start_time || null,
                schedule_pattern: data.schedule_pattern,
              },
            });
          }

          // Teacher update
          if (data.teacher_name !== undefined || data.teacher_code !== undefined) {
            const teacherName = data.teacher_name !== undefined ? data.teacher_name.trim() : '';
            const teacherCode = data.teacher_code !== undefined ? data.teacher_code.trim() : '';
            const existingCT = ec.class.class_teachers?.[0];

            if (teacherName || teacherCode) {
              let teacherRec = null;

              if (teacherCode) {
                teacherRec = await tx.teacher.findUnique({
                  where: { code: teacherCode },
                });
              }

              if (!teacherRec && teacherName) {
                teacherRec = await tx.teacher.findFirst({
                  where: {
                    OR: [
                      { name: { contains: teacherName } },
                      { code: teacherName },
                    ],
                  },
                });
              }

              if (!teacherRec) {
                const finalCode = teacherCode || ('GV_' + (teacherName || 'GV').toUpperCase().replace(/[^A-Z0-9]/g, '_').slice(0, 20));
                const finalName = teacherName || teacherCode;
                teacherRec = await tx.teacher.create({
                  data: {
                    name: finalName,
                    code: finalCode,
                    active: true,
                  },
                });
              }

              if (existingCT) {
                await tx.classTeacher.update({
                  where: { id: existingCT.id },
                  data: { teacher_id: teacherRec.id, active: true },
                });
              } else {
                await tx.classTeacher.create({
                  data: {
                    class_id: ec.class.id,
                    teacher_id: teacherRec.id,
                    role: 'MAIN',
                  },
                });
              }
            } else if (existingCT) {
              await tx.classTeacher.delete({
                where: { id: existingCT.id },
              });
            }
          }
        }
      }

      return student;
    });
  }

  async getJlptAttendanceReport(options: JlptAttendanceReportQueryOptions) {
    const actor = options.actor as AuthUser;
    const isTeacherOnly = isTeacherOnlyActor(actor);
    const isCtvReader = isCtvOnly(actor.roles);

    let enrollmentScopeFilter: any = { program_type: 'JLPT' };
    let allowedCsIds: number[] | undefined = undefined;

    if (isTeacherOnly) {
      const accessibleClassIds = (await getAccessibleClassIds(actor)) ?? [];
      if (accessibleClassIds.length === 0) {
        return {
          data: [],
          meta: {
            page: options.page || 1,
            pageSize: options.pageSize || 50,
            total: 0,
            totalPages: 1,
            summary: computeJlptReportSummary([]),
            filterOptions: {
              classList: [],
              classCodes: [],
              cvhtList: [],
              courseTrackList: JLPT_COURSE_TRACK_LIST,
              courseTracks: JLPT_COURSE_TRACK_LIST,
            },
            examScheduleConfig: JLPT_EXAM_SCHEDULE_CONFIG,
            thresholds: DEFAULT_JLPT_ATTENDANCE_THRESHOLDS,
          },
        };
      }
      enrollmentScopeFilter = {
        program_type: 'JLPT',
        enrollment_classes: {
          some: { class_id: { in: accessibleClassIds } },
        },
      };
    } else {
      allowedCsIds = await getStudentReadCsScope(actor);
      if (allowedCsIds !== undefined) {
        enrollmentScopeFilter = {
          program_type: 'JLPT',
          OR: [
            { cs_id: { in: allowedCsIds } },
            { cs_viewers: { some: { cs_id: { in: allowedCsIds } } } },
          ],
        };
      }
    }

    if (options.jlptActiveState) {
      enrollmentScopeFilter.AND = [jlptActiveEnrollmentWhere(options.jlptActiveState)];
    }

    const studentWhere: any = {
      deleted_at: null,
      ...(options.student_id ? { id: Number(options.student_id) } : {}),
      enrollments: {
        some: enrollmentScopeFilter,
      },
    };

    const students = await prisma.student.findMany({
      where: studentWhere,
      include: {
        enrollments: {
          where: enrollmentScopeFilter,
          include: {
            package: true,
            cs: {
              select: {
                id: true,
                code: true,
                name: true,
                email: true,
                staff_code: true,
              },
            },
            cs_viewers: {
              select: {
                cs_id: true,
              },
            },
            enrollment_classes: {
              include: {
                class: {
                  select: {
                    id: true,
                    class_code: true,
                    class_name: true,
                    level: true,
                  },
                },
                attendance: {
                  where: { deleted_at: null },
                  select: {
                    id: true,
                    status: true,
                    reconciliation_state: true,
                    deleted_at: true,
                    class_session: {
                      select: {
                        id: true,
                        session_number: true,
                        session_date: true,
                      },
                    },
                  },
                },
              },
            },
          },
          orderBy: { created_at: 'desc' },
        },
      },
      orderBy: [{ id: 'asc' }],
    });

    const allScopedRows: JlptAttendanceReportRow[] = [];
    const classSet = new Set<string>();
    const cvhtSet = new Set<string>();

    for (const student of students) {
      const enrollments = Array.isArray(student.enrollments) ? student.enrollments : [];
      for (const enrollment of enrollments) {
        if (String(enrollment.program_type || '').toUpperCase() !== 'JLPT') continue;

        const isReadonly = isCtvReader ||
          (!isTeacherOnly && allowedCsIds !== undefined && !allowedCsIds.includes(Number(enrollment.cs_id)));

        const row = buildJlptAttendanceReportRow({
          student,
          enrollment,
          isReadonly,
          thresholds: DEFAULT_JLPT_ATTENDANCE_THRESHOLDS,
        });

        if (row.class_code) classSet.add(row.class_code);
        if (row.cvht_code) cvhtSet.add(row.cvht_code.toUpperCase());

        allScopedRows.push(row);
      }
    }

    // Apply query filters over the computed rows
    const searchLower = options.search ? options.search.trim().toLowerCase() : '';
    const classCodeUpper =
      options.class_code && options.class_code.trim().toUpperCase() !== 'ALL'
        ? options.class_code.trim().toUpperCase()
        : '';
    const courseTrackFilter =
      options.course_track && options.course_track.trim().toUpperCase() !== 'ALL'
        ? options.course_track.trim()
        : '';
    const statusFilter =
      options.status && options.status.trim().toUpperCase() !== 'ALL'
        ? options.status.trim().toUpperCase()
        : '';
    const cvhtFilter =
      options.cvht && options.cvht.trim().toUpperCase() !== 'ALL'
        ? options.cvht.trim()
        : '';

    const filteredRows = allScopedRows.filter((row) => {
      if (searchLower) {
        const hitName = row.full_name.toLowerCase().includes(searchLower);
        const hitExt = row.external_id.toLowerCase().includes(searchLower);
        const hitClass = row.class_code.toLowerCase().includes(searchLower);
        const hitId = String(row.student_id) === searchLower;
        if (!hitName && !hitExt && !hitClass && !hitId) return false;
      }

      if (classCodeUpper && row.class_code.toUpperCase() !== classCodeUpper) {
        return false;
      }

      if (
        courseTrackFilter &&
        row.course_track.toUpperCase() !== courseTrackFilter.toUpperCase()
      ) {
        return false;
      }

      if (statusFilter && row.status.toUpperCase() !== statusFilter) {
        return false;
      }

      if (cvhtFilter) {
        const rawCvhtUpper = cvhtFilter.toUpperCase();
        if (rawCvhtUpper.startsWith('CODE:')) {
          const targetCode = rawCvhtUpper.slice(5).trim();
          if (!row.cvht_code.toUpperCase().includes(targetCode)) return false;
        } else if (rawCvhtUpper.startsWith('ID:')) {
          const targetId = parseInt(rawCvhtUpper.slice(3).trim(), 10);
          if (!Number.isNaN(targetId) && row.cs_id !== targetId) return false;
        } else {
          const matchCode = row.cvht_code.toUpperCase().includes(rawCvhtUpper);
          const matchName = row.cs_name.toUpperCase().includes(rawCvhtUpper);
          if (!matchCode && !matchName) return false;
        }
      }

      if (
        !matchesJlptWarningFilter(
          row,
          options.warning_filter,
          DEFAULT_JLPT_ATTENDANCE_THRESHOLDS,
        )
      ) {
        return false;
      }

      return true;
    });

    const summary = computeJlptReportSummary(
      filteredRows,
      DEFAULT_JLPT_ATTENDANCE_THRESHOLDS,
    );
    const page = options.page && options.page >= 1 ? options.page : 1;
    const pageSize =
      options.pageSize && options.pageSize >= 1 ? Math.min(options.pageSize, 200) : 50;
    const total = filteredRows.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const pagedData = filteredRows.slice((page - 1) * pageSize, page * pageSize);
    const sortedClasses = Array.from(classSet).filter(Boolean).sort();
    const sortedCvhts = Array.from(cvhtSet).filter(Boolean).sort();

    return {
      data: pagedData,
      meta: {
        page,
        pageSize,
        total,
        totalPages,
        summary,
        filterOptions: {
          classList: sortedClasses,
          classCodes: sortedClasses,
          cvhtList: sortedCvhts,
          courseTrackList: JLPT_COURSE_TRACK_LIST,
          courseTracks: JLPT_COURSE_TRACK_LIST,
        },
        examScheduleConfig: JLPT_EXAM_SCHEDULE_CONFIG,
        thresholds: DEFAULT_JLPT_ATTENDANCE_THRESHOLDS,
      },
    };
  }

  async updateJlptAttendanceReport(
    studentId: number,
    data: UpdateJlptAttendanceReportDTO,
    actor: AuthUser,
  ): Promise<JlptAttendanceReportRow> {
    const isTeacherOnly = isTeacherOnlyActor(actor);
    let accessibleClassIds: number[] = [];
    let allowedCsIds: number[] | undefined = undefined;

    if (isTeacherOnly) {
      accessibleClassIds = (await getAccessibleClassIds(actor)) ?? [];
      if (accessibleClassIds.length === 0) {
        throw new AppError(403, 'Bạn không phụ trách học viên này');
      }
    } else {
      allowedCsIds = await getStudentCsScope(actor);
    }

    return prisma.$transaction(async (tx) => {
      const student = await tx.student.findFirst({
        where: { id: studentId, deleted_at: null },
      });
      if (!student) {
        throw new AppError(404, 'Không tìm thấy học viên');
      }

      const enrollmentWhere: any = {
        student_id: studentId,
        program_type: 'JLPT',
        ...(data.enrollment_id ? { id: data.enrollment_id } : {}),
      };

      if (isTeacherOnly) {
        enrollmentWhere.enrollment_classes = {
          some: { class_id: { in: accessibleClassIds } },
        };
      } else if (allowedCsIds !== undefined) {
        enrollmentWhere.cs_id =
          allowedCsIds.length === 1 ? allowedCsIds[0] : { in: allowedCsIds };
      }

      const enrollment = await tx.enrollment.findFirst({
        where: enrollmentWhere,
        orderBy: { id: 'desc' },
      });

      if (!enrollment) {
        if (!isTeacherOnly && allowedCsIds !== undefined && (tx.enrollment as any)?.findFirst) {
          const readonlyEnrollment = await tx.enrollment.findFirst({
            where: {
              student_id: studentId,
              program_type: 'JLPT',
              ...(data.enrollment_id ? { id: data.enrollment_id } : {}),
              cs_viewers: { some: { cs_id: { in: allowedCsIds } } },
            },
            select: { id: true },
          });
          if (readonlyEnrollment) {
            throw new AppError(403, 'Chế độ Chỉ xem, không có quyền chỉnh sửa');
          }
        }
        throw new AppError(403, 'Bạn không phụ trách học viên hoặc ghi danh JLPT này');
      }

      const currentMeta =
        enrollment.program_metadata && typeof enrollment.program_metadata === 'object'
          ? { ...(enrollment.program_metadata as Record<string, any>) }
          : {};

      if (data.class_code !== undefined) {
        currentMeta.latest_class_code = data.class_code.trim();
      }

      if (data.overrides !== undefined) {
        const prevOverrides =
          currentMeta.jlpt_chuyen_can_overrides &&
          typeof currentMeta.jlpt_chuyen_can_overrides === 'object'
            ? { ...currentMeta.jlpt_chuyen_can_overrides }
            : {};
        currentMeta.jlpt_chuyen_can_overrides = {
          ...prevOverrides,
          ...data.overrides,
        };
      }

      if (data.test_scores !== undefined) {
        const prevScores =
          currentMeta.test_scores && typeof currentMeta.test_scores === 'object'
            ? { ...currentMeta.test_scores }
            : {};
        for (const [k, v] of Object.entries(data.test_scores)) {
          if (v === null || v === undefined || String(v).trim() === '') {
            delete prevScores[k];
          } else {
            prevScores[k] = String(v).trim();
          }
        }
        currentMeta.test_scores = prevScores;
      }

      if (data.nkht_sessions !== undefined) {
        currentMeta.jlpt_nkht_sessions = data.nkht_sessions;
      }

      const enrollmentUpdate: any = {
        program_metadata: currentMeta,
      };

      if (data.exchange_info !== undefined) {
        enrollmentUpdate.exchange_info = data.exchange_info || null;
      }
      if (data.status !== undefined) {
        enrollmentUpdate.status = data.status as any;
      }

      const updatedEnrollment = await tx.enrollment.update({
        where: { id: enrollment.id },
        data: enrollmentUpdate,
        include: {
          package: true,
          cs: {
            select: {
              id: true,
              code: true,
              name: true,
              email: true,
              staff_code: true,
            },
          },
          enrollment_classes: {
            include: {
              class: {
                select: {
                  id: true,
                  class_code: true,
                  class_name: true,
                  level: true,
                },
              },
              attendance: {
                where: { deleted_at: null },
                select: {
                  id: true,
                  status: true,
                  reconciliation_state: true,
                  deleted_at: true,
                  class_session: {
                    select: {
                      id: true,
                      session_number: true,
                      session_date: true,
                    },
                  },
                },
              },
            },
          },
        },
      });

      return buildJlptAttendanceReportRow({
        student,
        enrollment: updatedEnrollment,
        isReadonly: false,
        thresholds: DEFAULT_JLPT_ATTENDANCE_THRESHOLDS,
      });
    });
  }

  async softDelete(id: number, actorId: number) {
    return prisma.$transaction(async (tx) => {
      const archivedAt = new Date();
      const result = await tx.student.updateMany({
        where: { id, deleted_at: null },
        data: {
          deleted_at: archivedAt,
          deleted_by_id: actorId,
        },
      });

      if (result.count === 0) {
        throw new AppError(404, 'Không tìm thấy học viên đang hoạt động');
      }

      const [automationDeliveries, broadcastRecipients] = await Promise.all([
        tx.messageDelivery.updateMany({
          where: {
            enrollment: { student_id: id },
            status: { in: ['SCHEDULED', 'QUEUED', 'FAILED'] },
          },
          data: {
            status: 'CANCELLED',
            error_message: 'Học viên đã được lưu trữ',
          },
        }),
        tx.broadcastRecipient.updateMany({
          where: {
            student_id: id,
            status: { in: ['SCHEDULED', 'QUEUED', 'FAILED'] },
          },
          data: {
            status: 'CANCELLED',
            error_message: 'Học viên đã được lưu trữ',
          },
        }),
      ]);

      return {
        id,
        archivedAt,
        cancelledAutomationDeliveries: automationDeliveries.count,
        cancelledBroadcastRecipients: broadcastRecipients.count,
      };
    });
  }
}
