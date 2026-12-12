import { jlptActiveEnrollmentWhere } from '../../shared/utils/jlpt-active-state-filter';
import { prisma } from '../../prisma/client';
import {
  CreateEnrollmentDTO,
  UpdateEnrollmentDTO,
  TransferClassDTO,
  EnrollmentListFilters,
  EnrollmentClassAttendanceStats,
  SideAttendanceCounts,
  EnrollmentListMeta,
  ReassignCSMode,
} from './enrollments.types';

export const SAFE_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  active: true,
  last_login_at: true,
} as const;

export const CS_VIEWER_USER_SELECT = {
  id: true,
  code: true,
  name: true,
  email: true,
  staff_code: true,
} as const;

import {
  LEGACY_CLASS_SCALAR_SELECT,
  LEGACY_CLASS_SESSION_SCALAR_SELECT,
} from '../../shared/prisma-legacy-selects';

function buildEnrollmentIncludes(sessionRange?: { fromDate?: Date; toDate?: Date }) {
  const sessionDateWhere: any = {};
  if (sessionRange?.fromDate) sessionDateWhere.gte = sessionRange.fromDate;
  if (sessionRange?.toDate) sessionDateWhere.lte = sessionRange.toDate;
  const hasDateBounds = Object.keys(sessionDateWhere).length > 0;

  return {
    student: true,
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
      include: {
        cs: { select: CS_VIEWER_USER_SELECT },
        transferred_to: { select: CS_VIEWER_USER_SELECT },
      },
    },
    enrollment_classes: {
      include: {
        class: {
          select: {
            ...LEGACY_CLASS_SCALAR_SELECT,
            program_type: true,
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
            class_sessions: {
              ...(hasDateBounds ? { where: { session_date: sessionDateWhere } } : {}),
              orderBy: [{ session_date: 'asc' as const }, { session_number: 'asc' as const }],
              select: LEGACY_CLASS_SESSION_SCALAR_SELECT,
            },
          },
        },
        attendance: {
          where: {
            deleted_at: null,
            ...(hasDateBounds ? { class_session: { session_date: sessionDateWhere } } : {}),
          },
          select: {
            id: true,
            class_session_id: true,
            status: true,
            teacher_status: true,
            cs_status: true,
            reconciliation_state: true,
            deleted_at: true,
            class_session: {
              select: LEGACY_CLASS_SESSION_SCALAR_SELECT,
            },
          },
        },
      },
    },
  };
}

function emptySideCounts(): SideAttendanceCounts {
  return { totalAttended: 0, totalAbsentA: 0, totalAbsentC: 0, totalTeacherD: 0 };
}

function emptyEnrollmentClassStats(): EnrollmentClassAttendanceStats {
  return {
    ADMIN: emptySideCounts(),
    TEACHER: emptySideCounts(),
    CS: emptySideCounts(),
  };
}

function accumulateSideStatus(counts: SideAttendanceCounts, status?: string | null) {
  if (!status) return;
  if (status === 'ATTENDED') counts.totalAttended += 1;
  else if (status === 'ABSENT_APPROVED_A') counts.totalAbsentA += 1;
  else if (status === 'ABSENT_UNAPPROVED_C') counts.totalAbsentC += 1;
  else if (status === 'TEACHER_ABSENT_D') counts.totalTeacherD += 1;
}

function normalizeModelValue(model?: string | null): string {
  const upper = (model || '').toUpperCase().trim();
  if (upper === 'ONE_TO_ONE' || upper === '1:1' || upper === '1-1') return '1:1';
  if (upper === 'ONE_TO_TWO' || upper === '1:2' || upper === '1-2') return '1:2';
  if (upper === 'ONE_TO_N' || upper === 'GROUP' || upper === '1:N' || upper === '1-N' || upper === 'NHÓM') return '1:n';
  return model || '1:1';
}

function buildRelevantDateClause(dateStr: string): any {
  const [y, m, d] = dateStr.split('-').map(Number);
  const targetDate = new Date(Date.UTC(y, m - 1, d));
  const jsDay = new Date(y, m - 1, d).getDay();
  const dayToken = jsDay === 0 ? 'CN' : String(jsDay + 1);

  return {
    OR: [
      {
        class_sessions: {
          some: {
            session_date: targetDate,
          },
        },
      },
      {
        class_schedules: {
          some: {
            AND: [
              { schedule_pattern: { contains: dayToken } },
              { NOT: { schedule_pattern: { contains: 'LKCD' } } },
            ],
          },
        },
      },
    ],
  };
}

export class EnrollmentsRepository {
  /**
   * Build the Prisma `where` clause combining mandatory CS scope with optional filters.
   * Scope is ALWAYS enforced as an outer AND constraint so no filter can widen scope.
   * When scoped by CS or MANAGE (`scopeCsIds` is defined), an enrollment is readable
   * if its `cs_id` is in scope OR it has a `cs_viewers` entry in scope (`KEEP_READONLY`).
   */
  buildWhereClause(
    scopeCsIds: number[] | number | undefined,
    saleIdentifier?: string,
    filters?: EnrollmentListFilters,
    opts?: { includeProgramType?: boolean; includeStatus?: boolean },
  ): any {
    const includeProgram = opts?.includeProgramType ?? true;
    const includeStatus = opts?.includeStatus ?? true;

    const andClauses: any[] = [
      // Archived students remain in the database for audit/history, but no
      // product-facing enrollment query may expose or mutate their records.
      { student: { deleted_at: null } },
    ];

    // 1. Mandatory scope (owner cs_id OR readonly viewer in cs_viewers)
    if (typeof scopeCsIds === 'number') {
      if (filters?.csId !== undefined) {
        if (filters.csId === scopeCsIds) {
          andClauses.push({
            OR: [
              { cs_id: scopeCsIds },
              { cs_viewers: { some: { cs_id: scopeCsIds } } },
            ],
          });
        } else {
          andClauses.push({ cs_id: { in: [] } });
        }
      } else {
        andClauses.push({
          OR: [
            { cs_id: scopeCsIds },
            { cs_viewers: { some: { cs_id: scopeCsIds } } },
          ],
        });
      }
    } else if (Array.isArray(scopeCsIds)) {
      if (filters?.csId !== undefined) {
        if (scopeCsIds.includes(filters.csId)) {
          andClauses.push({
            OR: [
              { cs_id: filters.csId },
              { cs_viewers: { some: { cs_id: filters.csId } } },
            ],
          });
        } else {
          andClauses.push({ cs_id: { in: [] } });
        }
      } else {
        andClauses.push({
          OR: [
            { cs_id: { in: scopeCsIds } },
            { cs_viewers: { some: { cs_id: { in: scopeCsIds } } } },
          ],
        });
      }
    } else if (filters?.csId !== undefined) {
      andClauses.push({
        OR: [
          { cs_id: filters.csId },
          { cs_viewers: { some: { cs_id: filters.csId } } },
        ],
      });
    }

    // 2. Program type
    const programType =
      includeProgram && filters?.programType && filters.programType.toUpperCase() !== 'ALL'
        ? filters.programType.toUpperCase()
        : undefined;
    if (programType) {
      andClauses.push({ program_type: programType });
    }

    if (filters?.jlptActiveState) andClauses.push(jlptActiveEnrollmentWhere(filters.jlptActiveState));

    // 3. Sale filter (only applied when saleIdentifier or filters.sale is provided;
    // because scope is already in `andClauses`, this narrows within scope and never widens it)
    const sale = saleIdentifier || filters?.sale;
    if (sale && sale.trim()) {
      const s = sale.trim();
      andClauses.push({
        OR: [
          { sale_name: { equals: s } },
          { cs: { name: { equals: s } } },
          { cs: { email: { equals: s } } },
        ],
      });
    }

    // 4. Status
    if (includeStatus && filters?.status && filters.status.trim()) {
      const st = filters.status.trim().toUpperCase();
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

    // 5. Search (student.full_name, student.external_id, external_id, student.phone, student.email, class_code, class_name, teacher.name)
    if (filters?.search && filters.search.trim()) {
      const q = filters.search.trim();
      andClauses.push({
        OR: [
          { external_id: { contains: q } },
          { student: { full_name: { contains: q } } },
          { student: { external_id: { contains: q } } },
          { student: { phone: { contains: q } } },
          { student: { email: { contains: q } } },
          {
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
        ],
      });
    }

    // 6. Package name
    if (filters?.packageName && filters.packageName.trim()) {
      const pkg = filters.packageName.trim();
      andClauses.push({
        package: {
          OR: [
            { name: { contains: pkg } },
            { code: { contains: pkg } },
          ],
        },
      });
    }

    // 7. Program-aware course category and Kaiwa level. Keep these predicates
    // inside the scoped AND tree so they run before pagination and can never widen access.
    if (filters?.courseCategory === 'KAIWA') {
      andClauses.push({
        OR: [
          { program_type: 'KAIWA' },
          { course_content: { contains: 'kaiwa' } },
          { level: { contains: 'kaiwa' } },
          {
            enrollment_classes: {
              some: {
                class: {
                  OR: [
                    { level: { contains: 'kaiwa' } },
                    { class_name: { contains: 'kaiwa' } },
                  ],
                },
              },
            },
          },
        ],
      });
    } else if (filters?.courseCategory === 'JLPT') {
      andClauses.push({
        OR: [
          { program_type: 'JLPT' },
          { course_content: { contains: 'jlpt' } },
          { course_content: { contains: 'jnpt' } },
          { level: { contains: 'jlpt' } },
          { level: { contains: 'jnpt' } },
          {
            enrollment_classes: {
              some: {
                class: {
                  OR: [
                    { level: { contains: 'jlpt' } },
                    { level: { contains: 'jnpt' } },
                    { class_name: { contains: 'jlpt' } },
                    { class_name: { contains: 'jnpt' } },
                  ],
                },
              },
            },
          },
        ],
      });
    }

    if (filters?.courseLevel && filters.courseLevel.trim()) {
      const courseLevel = filters.courseLevel.trim();
      andClauses.push({
        OR: [
          { level: { contains: courseLevel } },
          { course_content: { contains: courseLevel } },
          {
            enrollment_classes: {
              some: {
                class: {
                  OR: [
                    { level: { contains: courseLevel } },
                    { class_name: { contains: courseLevel } },
                  ],
                },
              },
            },
          },
        ],
      });
    }

    // 8. Teacher name / code / Class name / Schedule pattern / Start time
    if (filters?.teacherName && filters.teacherName.trim()) {
      const tName = filters.teacherName.trim();
      andClauses.push({
        enrollment_classes: {
          some: {
            class: {
              class_teachers: {
                some: {
                  teacher: { name: { equals: tName } },
                },
              },
            },
          },
        },
      });
    }

    if (filters?.teacherCode && filters.teacherCode.trim()) {
      const tCode = filters.teacherCode.trim();
      andClauses.push({
        enrollment_classes: {
          some: {
            class: {
              class_teachers: {
                some: {
                  teacher: { code: { equals: tCode } },
                },
              },
            },
          },
        },
      });
    }

    if (filters?.className && filters.className.trim()) {
      const cName = filters.className.trim();
      andClauses.push({
        enrollment_classes: {
          some: {
            class: {
              class_name: { contains: cName },
            },
          },
        },
      });
    }

    if (filters?.schedulePattern && filters.schedulePattern.trim()) {
      const sp = filters.schedulePattern.trim();
      andClauses.push({
        enrollment_classes: {
          some: {
            class: {
              class_schedules: {
                some: {
                  schedule_pattern: { contains: sp },
                },
              },
            },
          },
        },
      });
    }

    if (filters?.startTime && filters.startTime.trim()) {
      const st = filters.startTime.trim();
      andClauses.push({
        enrollment_classes: {
          some: {
            class: {
              class_schedules: {
                some: {
                  start_time: { contains: st },
                },
              },
            },
          },
        },
      });
    }

    // 8. Model filter ('1:1', '1:2', '1:n')
    if (filters?.modelFilter && filters.modelFilter.trim()) {
      const mf = normalizeModelValue(filters.modelFilter);
      const enumVal =
        mf === '1:1' ? 'ONE_TO_ONE' : mf === '1:2' ? 'ONE_TO_TWO' : 'ONE_TO_N';
      const rawVariants =
        mf === '1:1'
          ? ['1:1', '1-1', 'ONE_TO_ONE']
          : mf === '1:2'
          ? ['1:2', '1-2', 'ONE_TO_TWO']
          : ['1:n', '1-N', 'ONE_TO_N', 'GROUP', 'Nhóm'];
      andClauses.push({
        OR: [
          { class_model: { in: rawVariants } },
          {
            enrollment_classes: {
              some: {
                class: { model_type: enumVal as any },
              },
            },
          },
        ],
      });
    }

    // 9. Start date / End date (EXACT or RANGE)
    if (filters?.startDateOp === 'EXACT' && filters.startDateExact) {
      andClauses.push({ start_date: new Date(`${filters.startDateExact}T00:00:00.000Z`) });
    } else if (filters?.startDateFrom || filters?.startDateTo) {
      const dateCond: any = {};
      if (filters.startDateFrom) dateCond.gte = new Date(`${filters.startDateFrom}T00:00:00.000Z`);
      if (filters.startDateTo) dateCond.lte = new Date(`${filters.startDateTo}T00:00:00.000Z`);
      andClauses.push({ start_date: dateCond });
    }

    if (filters?.endDateOp === 'EXACT' && filters.endDateExact) {
      andClauses.push({ end_date: new Date(`${filters.endDateExact}T00:00:00.000Z`) });
    } else if (filters?.endDateFrom || filters?.endDateTo) {
      const dateCond: any = {};
      if (filters.endDateFrom) dateCond.gte = new Date(`${filters.endDateFrom}T00:00:00.000Z`);
      if (filters.endDateTo) dateCond.lte = new Date(`${filters.endDateTo}T00:00:00.000Z`);
      andClauses.push({ end_date: dateCond });
    }

    // 10. Total sessions (EXACT or RANGE)
    if (filters?.totalSessionsOp === 'EXACT' && filters.totalSessionsExact !== undefined) {
      andClauses.push({ total_sessions: filters.totalSessionsExact });
    } else if (filters?.totalSessionsMin !== undefined || filters?.totalSessionsMax !== undefined) {
      const numCond: any = {};
      if (filters.totalSessionsMin !== undefined) numCond.gte = filters.totalSessionsMin;
      if (filters.totalSessionsMax !== undefined) numCond.lte = filters.totalSessionsMax;
      andClauses.push({ total_sessions: numCond });
    }

    // 11. Relevant date (filter enrollments that have a class with session or schedule on date)
    if (filters?.relevantDate && filters.relevantDate.trim()) {
      andClauses.push({
        enrollment_classes: {
          some: {
            class: buildRelevantDateClause(filters.relevantDate.trim()),
          },
        },
      });
    }

    if (andClauses.length === 0) return undefined;
    if (andClauses.length === 1) return andClauses[0];
    return { AND: andClauses };
  }

  /**
   * Batch-fetches full-course attendance statistics for all EnrollmentClass IDs in 1 query
   * and attaches `ec.attendance_stats` to every `enrollment_class`.
   */
  async attachFullCourseAttendanceStats(enrollments: any[]): Promise<Map<number, EnrollmentClassAttendanceStats>> {
    const ecIds: number[] = [];
    for (const enr of enrollments) {
      for (const ec of enr.enrollment_classes || []) {
        if (typeof ec.id === 'number') ecIds.push(ec.id);
      }
    }

    const statsByEcId = new Map<number, EnrollmentClassAttendanceStats>();
    if (ecIds.length === 0) return statsByEcId;

    for (const id of ecIds) {
      statsByEcId.set(id, emptyEnrollmentClassStats());
    }

    if (typeof (prisma.attendance as any)?.findMany === 'function') {
      const rows = await prisma.attendance.findMany({
        where: {
          enrollment_class_id: { in: ecIds },
          deleted_at: null,
        },
        select: {
          enrollment_class_id: true,
          status: true,
          teacher_status: true,
          cs_status: true,
        },
      });

      for (const row of rows || []) {
        const entry = statsByEcId.get(row.enrollment_class_id) || emptyEnrollmentClassStats();
        accumulateSideStatus(entry.ADMIN, row.status);
        accumulateSideStatus(entry.TEACHER, row.teacher_status);
        accumulateSideStatus(entry.CS, row.cs_status);
        statsByEcId.set(row.enrollment_class_id, entry);
      }
    } else {
      // Fallback for unit-test mocks without prisma.attendance.findMany
      for (const enr of enrollments) {
        for (const ec of enr.enrollment_classes || []) {
          const entry = statsByEcId.get(ec.id) || emptyEnrollmentClassStats();
          for (const att of ec.attendance || []) {
            if (att.deleted_at) continue;
            accumulateSideStatus(entry.ADMIN, att.status);
            accumulateSideStatus(entry.TEACHER, att.teacher_status);
            accumulateSideStatus(entry.CS, att.cs_status);
          }
          statsByEcId.set(ec.id, entry);
        }
      }
    }

    for (const enr of enrollments) {
      for (const ec of enr.enrollment_classes || []) {
        ec.attendance_stats = statsByEcId.get(ec.id) || emptyEnrollmentClassStats();
      }
    }

    return statsByEcId;
  }

  private matchesInMemoryCourseAndSessionFilters(
    enr: any,
    filters: EnrollmentListFilters | undefined,
    statsByEcId: Map<number, EnrollmentClassAttendanceStats>,
  ): boolean {
    if (!filters) return true;

    // Category/level are translated to Prisma in buildWhereClause. This helper only
    // computes attendance-derived values that do not have a persisted scalar source.

    const hasAttendedFilter =
      (filters.attendedSessionsOp === 'EXACT' && filters.attendedSessionsExact !== undefined) ||
      filters.attendedSessionsMin !== undefined ||
      filters.attendedSessionsMax !== undefined;
    const hasRemainingFilter =
      (filters.remainingSessionsOp === 'EXACT' && filters.remainingSessionsExact !== undefined) ||
      filters.remainingSessionsMin !== undefined ||
      filters.remainingSessionsMax !== undefined;

    if (hasAttendedFilter || hasRemainingFilter) {
      const prevAttended = enr.attended_previous_years || 0;
      let attendedCurrent = 0;
      for (const itemEc of enr.enrollment_classes || []) {
        const st = statsByEcId.get(itemEc.id) || itemEc.attendance_stats;
        attendedCurrent += st?.ADMIN?.totalAttended || 0;
      }
      const attended = prevAttended + attendedCurrent;
      const remaining = enr.total_sessions
        ? enr.total_sessions - attended
        : (enr.external_remaining_sessions ?? 0) - attendedCurrent;

      if (filters.attendedSessionsOp === 'EXACT' && filters.attendedSessionsExact !== undefined) {
        if (attended !== filters.attendedSessionsExact) return false;
      } else {
        if (filters.attendedSessionsMin !== undefined && attended < filters.attendedSessionsMin) return false;
        if (filters.attendedSessionsMax !== undefined && attended > filters.attendedSessionsMax) return false;
      }

      if (filters.remainingSessionsOp === 'EXACT' && filters.remainingSessionsExact !== undefined) {
        if (remaining !== filters.remainingSessionsExact) return false;
      } else {
        if (filters.remainingSessionsMin !== undefined && remaining < filters.remainingSessionsMin) return false;
        if (filters.remainingSessionsMax !== undefined && remaining > filters.remainingSessionsMax) return false;
      }
    }

    return true;
  }

  private getSessionDateRange(filters?: EnrollmentListFilters): { fromDate?: Date; toDate?: Date } | undefined {
    if (!filters?.sessionFrom && !filters?.sessionTo) return undefined;
    return {
      fromDate: filters.sessionFrom ? new Date(`${filters.sessionFrom}T00:00:00.000Z`) : undefined,
      toDate: filters.sessionTo ? new Date(`${filters.sessionTo}T00:00:00.000Z`) : undefined,
    };
  }

  async findAllByCS(csId: number, programTypeOrFilters?: string | EnrollmentListFilters) {
    // B.5/D9: CS scope is enrollment.cs_id (or cs_viewers) only. The former ?sale= identifier
    // (sale_name / cs.name / cs.email OR-match) could let a CS widen scope to
    // another CS's enrollments by guessing a name/email; name/email are plain
    // handover data and are never an access grant.
    const filters: EnrollmentListFilters =
      typeof programTypeOrFilters === 'string'
        ? { programType: programTypeOrFilters }
        : programTypeOrFilters || {};

    return this.executeScopedQuery(csId, undefined, filters);
  }

  async findAllByCSIds(csIds: number[], programTypeOrFilters?: string | EnrollmentListFilters) {
    const filters: EnrollmentListFilters =
      typeof programTypeOrFilters === 'string'
        ? { programType: programTypeOrFilters }
        : programTypeOrFilters || {};

    return this.executeScopedQuery(csIds, undefined, filters);
  }

  async findAll(saleIdentifier?: string, filters?: EnrollmentListFilters) {
    return this.executeScopedQuery(undefined, saleIdentifier, filters);
  }

  private async executeScopedQuery(
    scopeCsIds: number[] | number | undefined,
    saleIdentifier?: string,
    filters?: EnrollmentListFilters,
  ) {
    const where = this.buildWhereClause(scopeCsIds, saleIdentifier, filters);
    const sessionRange = this.getSessionDateRange(filters);
    const include = buildEnrollmentIncludes(sessionRange);

    const needsInMemoryFilter = Boolean(
      filters?.attendedSessionsExact !== undefined ||
        filters?.attendedSessionsMin !== undefined ||
        filters?.attendedSessionsMax !== undefined ||
        filters?.remainingSessionsExact !== undefined ||
        filters?.remainingSessionsMin !== undefined ||
        filters?.remainingSessionsMax !== undefined,
    );

    const page = filters?.page && filters.page >= 1 ? filters.page : 1;
    const pageSize = filters?.pageSize && filters.pageSize >= 1 ? Math.min(filters.pageSize, 200) : 25;
    const isPaginated = Boolean(filters?.isPaginated);

    const rows = await prisma.enrollment.findMany({
      where,
      ...(isPaginated && !needsInMemoryFilter
        ? { skip: (page - 1) * pageSize, take: pageSize }
        : {}),
      include,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
    });

    const statsByEcId = await this.attachFullCourseAttendanceStats(rows);

    if (!needsInMemoryFilter) {
      return rows;
    }

    const filtered = rows.filter((enr) =>
      this.matchesInMemoryCourseAndSessionFilters(enr, filters, statsByEcId),
    );

    if (isPaginated) {
      return filtered.slice((page - 1) * pageSize, page * pageSize);
    }

    return filtered;
  }

  async computeMeta(
    scopeCsIds: number[] | number | undefined,
    saleIdentifier: string | undefined,
    filters: EnrollmentListFilters | undefined,
    currentData: any[],
  ): Promise<EnrollmentListMeta> {
    const isPaginated = Boolean(filters?.isPaginated);
    const page = filters?.page && filters.page >= 1 ? filters.page : 1;

    const whereNoProgram = this.buildWhereClause(scopeCsIds, saleIdentifier, filters, {
      includeProgramType: false,
    });

    const needsInMemoryFilter = Boolean(
      filters?.attendedSessionsExact !== undefined ||
        filters?.attendedSessionsMin !== undefined ||
        filters?.attendedSessionsMax !== undefined ||
        filters?.remainingSessionsExact !== undefined ||
        filters?.remainingSessionsMin !== undefined ||
        filters?.remainingSessionsMax !== undefined,
    );

    let rowsForFacets: any[] = currentData;
    if (
      (isPaginated || (filters?.programType && filters.programType.toUpperCase() !== 'ALL')) &&
      typeof (prisma.enrollment as any)?.findMany === 'function'
    ) {
      try {
        const fetched = await prisma.enrollment.findMany({
          where: whereNoProgram,
          select: {
            id: true,
            program_type: true,
            status: true,
            sale_name: true,
            level: true,
            course_content: true,
            total_sessions: true,
            attended_previous_years: true,
            external_remaining_sessions: true,
            cs: { select: { name: true, email: true } },
            package: { select: { name: true, code: true } },
            enrollment_classes: {
              select: {
                id: true,
                class: {
                  select: {
                    class_name: true,
                    level: true,
                    class_teachers: {
                      select: {
                        teacher: { select: { name: true, code: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        });
        if (Array.isArray(fetched)) {
          if (needsInMemoryFilter) {
            const facetStats = await this.attachFullCourseAttendanceStats(fetched);
            rowsForFacets = fetched.filter((enr) =>
              this.matchesInMemoryCourseAndSessionFilters(enr, filters, facetStats),
            );
          } else {
            rowsForFacets = fetched;
          }
        }
      } catch {
        rowsForFacets = currentData;
      }
    }

    let kaiwa = 0;
    let jlpt = 0;
    const statusCounts: Record<string, number> = {};
    const salesSet = new Set<string>();
    const packagesSet = new Set<string>();
    const teachersSet = new Set<string>();
    const teacherCodesSet = new Set<string>();
    const classesSet = new Set<string>();

    const normalizedProgramFilter =
      filters?.programType && filters.programType.toUpperCase() !== 'ALL'
        ? filters.programType.toUpperCase()
        : undefined;

    let matchingTotal = 0;
    for (const e of rowsForFacets) {
      const pType = (e.program_type || 'KAIWA').toUpperCase();
      if (pType === 'JLPT') {
        jlpt++;
      } else {
        kaiwa++;
      }

      if (!normalizedProgramFilter || pType === normalizedProgramFilter) {
        matchingTotal++;
        const st = e.status || 'NOT_STARTED';
        statusCounts[st] = (statusCounts[st] || 0) + 1;
      }

      if (e.sale_name) salesSet.add(e.sale_name);
      if (e.cs?.name) salesSet.add(e.cs.name);
      if (e.cs?.email) salesSet.add(e.cs.email);

      const pkgName = e.package?.name || e.package?.code;
      if (pkgName && pkgName !== 'Gói học' && pkgName !== '-') {
        packagesSet.add(pkgName);
      }

      for (const ec of e.enrollment_classes || []) {
        const cls = ec.class;
        if (cls?.class_name && cls.class_name !== 'Chưa xếp lớp' && cls.class_name !== '—' && cls.class_name !== 'Lớp học') {
          classesSet.add(cls.class_name);
        }
        for (const ct of cls?.class_teachers || []) {
          const tName = ct.teacher?.name;
          const tCode = ct.teacher?.code;
          if (tName && tName !== 'Chưa xếp GV' && tName !== 'Giáo viên') {
            teachersSet.add(tName);
          }
          if (tCode && tCode !== '—' && tCode !== 'GV_--') {
            teacherCodesSet.add(tCode);
          }
        }
      }
    }

    const total = isPaginated ? matchingTotal : currentData.length;
    const effectivePageSize = isPaginated
      ? (filters?.pageSize && filters.pageSize >= 1 ? Math.min(filters.pageSize, 200) : 25)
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
        salesList: Array.from(salesSet).filter(Boolean).sort(),
        packagesList: Array.from(packagesSet).filter(Boolean).sort(),
        teachersList: Array.from(teachersSet).filter(Boolean).sort(),
        teacherCodesList: Array.from(teacherCodesSet).filter(Boolean).sort(),
        classesList: Array.from(classesSet).filter(Boolean).sort(),
      },
    };
  }

  async findById(id: number) {
    return prisma.enrollment.findUnique({
      where: { id },
      include: {
        student: true,
        package: true,
        cs: { select: CS_VIEWER_USER_SELECT },
        cs_viewers: {
          include: {
            cs: { select: CS_VIEWER_USER_SELECT },
            transferred_to: { select: CS_VIEWER_USER_SELECT },
          },
        },
        enrollment_classes: {
          include: {
            class: {
              select: LEGACY_CLASS_SCALAR_SELECT,
            },
          },
        },
      },
    });
  }

  async findManyByIds(ids: number[]) {
    return prisma.enrollment.findMany({
      where: { id: { in: ids }, student: { deleted_at: null } },
      include: {
        student: true,
        package: true,
        cs: { select: CS_VIEWER_USER_SELECT },
        cs_viewers: {
          include: {
            cs: { select: CS_VIEWER_USER_SELECT },
            transferred_to: { select: CS_VIEWER_USER_SELECT },
          },
        },
        enrollment_classes: {
          include: {
            class: {
              select: LEGACY_CLASS_SCALAR_SELECT,
            },
          },
        },
      },
    });
  }

  async create(data: CreateEnrollmentDTO) {
    const startDate = data.start_date ? new Date(data.start_date) : undefined;
    const endDate = data.end_date ? new Date(data.end_date) : undefined;

    return prisma.enrollment.create({
      data: {
        ...data,
        start_date: startDate,
        end_date: endDate
      }
    });
  }

  async update(id: number, data: UpdateEnrollmentDTO) {
    const startDate = data.start_date ? new Date(data.start_date) : undefined;
    const endDate = data.end_date ? new Date(data.end_date) : undefined;

    return prisma.enrollment.update({
      where: { id },
      data: {
        ...data,
        program_metadata: data.program_metadata !== undefined ? (data.program_metadata as any) : undefined,
        start_date: startDate,
        end_date: endDate
      }
    });
  }

  async reassignCSBatch(params: {
    enrollments: Array<{ id: number; cs_id: number; program_metadata?: any }>;
    targetCsId: number;
    actorUserId: number;
    mode: ReassignCSMode;
    transferPendingTasks: boolean;
    note?: string;
  }) {
    const {
      enrollments,
      targetCsId,
      actorUserId,
      mode,
      transferPendingTasks,
      note,
    } = params;

    return prisma.$transaction(async (tx) => {
      const updatedEnrollments: any[] = [];
      const now = new Date();
      const nowIso = now.toISOString();

      for (const enrollment of enrollments) {
        const enrollmentId = enrollment.id;
        const oldCsId = enrollment.cs_id;
        const prevMeta =
          enrollment.program_metadata && typeof enrollment.program_metadata === 'object'
            ? (enrollment.program_metadata as Record<string, any>)
            : {};

        const mergedMeta = {
          ...prevMeta,
          cs_reassigned_on_web: true,
          cs_reassigned_at: nowIso,
          previous_cs_id: oldCsId,
        };

        const updated = await tx.enrollment.update({
          where: { id: enrollmentId },
          data: {
            cs_id: targetCsId,
            handed_over_at: now,
            program_metadata: mergedMeta as any,
          },
          include: {
            student: true,
            package: true,
            cs: { select: CS_VIEWER_USER_SELECT },
            cs_viewers: {
              include: {
                cs: { select: CS_VIEWER_USER_SELECT },
                transferred_to: { select: CS_VIEWER_USER_SELECT },
              },
            },
          },
        });

        // Target CS is now the main owner, so remove any existing viewer record for targetCsId
        await tx.enrollmentCsViewer.deleteMany({
          where: { enrollment_id: enrollmentId, cs_id: targetCsId },
        });

        if (oldCsId !== targetCsId) {
          if (mode === 'FULL_TRANSFER') {
            await tx.enrollmentCsViewer.deleteMany({
              where: { enrollment_id: enrollmentId, cs_id: oldCsId },
            });
          } else if (mode === 'KEEP_READONLY') {
            await tx.enrollmentCsViewer.upsert({
              where: {
                enrollment_id_cs_id: {
                  enrollment_id: enrollmentId,
                  cs_id: oldCsId,
                },
              },
              update: {
                transferred_to_id: targetCsId,
                transferred_by_id: actorUserId,
                note: note ?? null,
              },
              create: {
                enrollment_id: enrollmentId,
                cs_id: oldCsId,
                transferred_to_id: targetCsId,
                transferred_by_id: actorUserId,
                note: note ?? null,
              },
            });
          }
        }

        if (transferPendingTasks !== false) {
          await tx.careTask.updateMany({
            where: { enrollment_id: enrollmentId, status: 'PENDING' },
            data: { assigned_to_id: targetCsId },
          });
        }

        await tx.auditLog.create({
          data: {
            user_id: actorUserId,
            action: 'REASSIGN_CS',
            entity_type: 'Enrollment',
            entity_id: String(enrollmentId),
            before_data: { cs_id: oldCsId },
            after_data: { cs_id: targetCsId, mode, note: note ?? null },
          },
        });

        // Reload cs_viewers after viewer changes if needed
        const refreshed = await tx.enrollment.findUnique({
          where: { id: enrollmentId },
          include: {
            student: true,
            package: true,
            cs: { select: CS_VIEWER_USER_SELECT },
            cs_viewers: {
              include: {
                cs: { select: CS_VIEWER_USER_SELECT },
                transferred_to: { select: CS_VIEWER_USER_SELECT },
              },
            },
          },
        });

        updatedEnrollments.push(refreshed || updated);
      }

      return updatedEnrollments;
    });
  }

  async revokeCsViewer(enrollmentId: number, viewerCsId: number, actorUserId: number) {
    return prisma.$transaction(async (tx) => {
      const deleted = await tx.enrollmentCsViewer.deleteMany({
        where: { enrollment_id: enrollmentId, cs_id: viewerCsId },
      });

      await tx.auditLog.create({
        data: {
          user_id: actorUserId,
          action: 'REVOKE_CS_VIEWER',
          entity_type: 'Enrollment',
          entity_id: String(enrollmentId),
          before_data: { viewer_cs_id: viewerCsId },
          after_data: { revoked: true, deleted_count: deleted.count },
        },
      });

      return { enrollment_id: enrollmentId, cs_id: viewerCsId, revoked: true, deleted_count: deleted.count };
    });
  }

  async transferClass(enrollmentId: number, data: TransferClassDTO) {
    const startDate = data.start_date ? new Date(data.start_date) : new Date();

    return prisma.$transaction(async (tx) => {
      // Find current active enrollment_class
      const currentEC = await tx.enrollmentClass.findFirst({
        where: {
          enrollment_id: enrollmentId,
          class_id: data.from_class_id,
          status: 'ACTIVE'
        },
        orderBy: { sequence_no: 'desc' }
      });

      if (currentEC) {
        // End current
        await tx.enrollmentClass.update({
          where: { id: currentEC.id },
          data: { status: 'TRANSFERRED', end_date: startDate }
        });
      }

      // Find max sequence_no for the enrollment
      const maxEC = await tx.enrollmentClass.findFirst({
        where: { enrollment_id: enrollmentId },
        orderBy: { sequence_no: 'desc' }
      });
      const newSequenceNo = maxEC ? maxEC.sequence_no + 1 : 1;

      // Start new
      const newEC = await tx.enrollmentClass.create({
        data: {
          enrollment_id: enrollmentId,
          class_id: data.to_class_id,
          sequence_no: newSequenceNo,
          status: 'ACTIVE',
          start_date: startDate
        }
      });

      return newEC;
    });
  }
}
