jest.mock('../../../prisma/client', () => ({
  prisma: {
    manageAssignment: { findMany: jest.fn() },
    student: { findMany: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn() },
    enrollment: { findMany: jest.fn(), findUnique: jest.fn() },
    enrollmentClass: { findMany: jest.fn(), count: jest.fn() },
    class: { findMany: jest.fn(), findUnique: jest.fn(), count: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
    teacher: { findMany: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn(), count: jest.fn() },
    package: { findMany: jest.fn(), count: jest.fn() },
    attendance: { findMany: jest.fn() },
    classTeacher: { findMany: jest.fn() },
    classSession: { findMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));

import { prisma } from '../../../prisma/client';
import { StudentsRepository, SAFE_USER_SELECT as STUDENT_SAFE_USER_SELECT } from '../students.repository';
import { StudentsService } from '../students.service';
import { EnrollmentsRepository, SAFE_USER_SELECT as ENROLLMENT_SAFE_USER_SELECT } from '../../enrollments/enrollments.repository';
import { EnrollmentsService } from '../../enrollments/enrollments.service';
import { ClassesRepository, SAFE_USER_SELECT as CLASS_SAFE_USER_SELECT } from '../../classes/classes.repository';
import { ClassesService } from '../../classes/classes.service';
import { TeachersRepository, SAFE_USER_SELECT as TEACHER_SAFE_USER_SELECT } from '../../teachers/teachers.repository';
import { TeachersService } from '../../teachers/teachers.service';
import { PackagesRepository } from '../../packages/packages.repository';
import { PackagesService } from '../../packages/packages.service';
import { jlptActiveEnrollmentWhere, parseJlptActiveState } from '../../../shared/utils/jlpt-active-state-filter';
import {
  parsePaginationQuery,
  parseSearchQuery,
  parseIsoDateParam,
} from '../../../shared/utils/query-validation';

const mockPrisma = prisma as any;

const EXPECTED_SAFE_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  active: true,
  last_login_at: true,
};

describe('Query Validation & Security/Pagination across 5 modules', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('applies the JLPT activity state to scoped student, enrollment and class filters', async () => {
    const jlptActiveState = parseJlptActiveState('DEACTIVE');
    expect(() => parseJlptActiveState('STUDYING')).toThrow();
    const state = jlptActiveEnrollmentWhere(jlptActiveState!);
    expect(state.OR).toContainEqual({ program_metadata: { path: '$.active_state', equals: 'Deactive' } });
    const actor = { id: 8, roles: ['CS'] };
    mockPrisma.student.findMany.mockResolvedValue([]);
    await new StudentsRepository().findAll({ actor, jlptActiveState, isPaginated: true, pageSize: 10 });
    const query = mockPrisma.student.findMany.mock.calls[0][0];
    expect(query.take).toBe(10);
    expect(query.include.enrollments.where.AND).toEqual(expect.arrayContaining([
      expect.objectContaining({ OR: expect.arrayContaining([{ cs_id: { in: [8] } }]) }),
      state,
    ]));
    expect(new EnrollmentsRepository().buildWhereClause([8], undefined, { jlptActiveState }).AND).toContainEqual(state);
    const classWhere = new ClassesRepository().buildWhereClause([12], { jlptActiveState });
    expect(classWhere.AND).toEqual([
      { id: { in: [12] } },
      { program_type: 'JLPT', enrollment_classes: { some: { enrollment: { student: { deleted_at: null }, ...state } } } },
    ]);
  });

  describe('1. Password hash leak prevention (SAFE_USER_SELECT)', () => {
    it('exports identical SAFE_USER_SELECT without password_hash across students, enrollments, classes, teachers', () => {
      expect(STUDENT_SAFE_USER_SELECT).toEqual(EXPECTED_SAFE_USER_SELECT);
      expect(ENROLLMENT_SAFE_USER_SELECT).toEqual(EXPECTED_SAFE_USER_SELECT);
      expect(CLASS_SAFE_USER_SELECT).toEqual(EXPECTED_SAFE_USER_SELECT);
      expect(TEACHER_SAFE_USER_SELECT).toEqual(EXPECTED_SAFE_USER_SELECT);
      expect((STUDENT_SAFE_USER_SELECT as any).password_hash).toBeUndefined();
    });

    it('StudentsRepository.findAll and findById never use user: true and omit heavy relations in findAll', async () => {
      mockPrisma.student.findMany.mockResolvedValue([]);
      mockPrisma.student.findFirst.mockResolvedValue({
        id: 1,
        enrollments: [{ id: 10, cs_id: 5 }],
      });

      const repo = new StudentsRepository();
      await repo.findAll({ actor: { id: 1, roles: ['ADMIN'] } });

      const findAllArgs = mockPrisma.student.findMany.mock.calls[0][0];
      // Verify heavy relations are removed from findAll
      expect(findAllArgs.include.zalo_contact_relations).toBeUndefined();
      expect(findAllArgs.include.line_contact_relations).toBeUndefined();
      expect(findAllArgs.include.enrollments.include.care_tasks).toBeUndefined();
      // Verify compact attendance select in findAll
      expect(findAllArgs.include.enrollments.include.enrollment_classes.include.attendance).toEqual({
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
      });
      // The Students endpoint must not implicitly select JLPT-only columns
      // while the current database is still pre-migration.
      const findAllClassSelect =
        findAllArgs.include.enrollments.include.enrollment_classes.include.class.select;
      expect(findAllClassSelect.program_type).toBeUndefined();
      expect(findAllClassSelect.class_teachers.include.teacher.include.user).toEqual({
        select: EXPECTED_SAFE_USER_SELECT,
      });

      // Verify teacher -> user select in findById
      await repo.findById(1, { id: 1, roles: ['ADMIN'] });
      const findByIdArgs = mockPrisma.student.findFirst.mock.calls[0][0];
      expect(findByIdArgs.where).toEqual({ id: 1, deleted_at: null });
      const findByIdClassSelect =
        findByIdArgs.include.enrollments.include.enrollment_classes.include.class.select;
      expect(findByIdClassSelect.program_type).toBeUndefined();
      expect(findByIdClassSelect.class_teachers.include.teacher.include.user).toEqual({
        select: EXPECTED_SAFE_USER_SELECT,
      });
    });

    it('TeachersRepository.findByCode and findByName select only safe user fields', async () => {
      mockPrisma.teacher.findUnique.mockResolvedValue(null);
      mockPrisma.teacher.findFirst.mockResolvedValue(null);

      const repo = new TeachersRepository();
      await repo.findByCode('GV_01');
      await repo.findByName('Yamada');

      expect(mockPrisma.teacher.findUnique).toHaveBeenCalledWith({
        where: { code: 'GV_01' },
        include: { user: { select: EXPECTED_SAFE_USER_SELECT } },
      });
      expect(mockPrisma.teacher.findFirst).toHaveBeenCalledWith({
        where: { name: { contains: 'Yamada' } },
        include: { user: { select: EXPECTED_SAFE_USER_SELECT } },
      });
    });

    it('ClassesRepository.findById selects only safe user fields on class_teachers -> teacher -> user', async () => {
      mockPrisma.class.findUnique.mockResolvedValue(null);
      const repo = new ClassesRepository();
      await repo.findById(99);

      const args = mockPrisma.class.findUnique.mock.calls[0][0];
      expect(args.select.class_teachers.include.teacher.include.user).toEqual({
        select: EXPECTED_SAFE_USER_SELECT,
      });
    });
  });

  describe('2. Query Params Validation (parsePaginationQuery, parseSearchQuery, parseIsoDateParam)', () => {
    it('validates page and pageSize, clamping pageSize > 200 to 200 and rejecting <= 0 or non-integers with 400', () => {
      expect(parsePaginationQuery({})).toEqual({
        isPaginated: false,
        page: 1,
        pageSize: 25,
      });

      expect(parsePaginationQuery({ page: '2', pageSize: '25' })).toEqual({
        isPaginated: true,
        page: 2,
        pageSize: 25,
        skip: 25,
        take: 25,
      });

      expect(parsePaginationQuery({ page: '1', pageSize: '500' })).toEqual({
        isPaginated: true,
        page: 1,
        pageSize: 200,
        skip: 0,
        take: 200,
      });

      expect(() => parsePaginationQuery({ page: '0' })).toThrow();
      expect(() => parsePaginationQuery({ page: '-3' })).toThrow();
      expect(() => parsePaginationQuery({ page: 'abc' })).toThrow();
      expect(() => parsePaginationQuery({ pageSize: '0' })).toThrow();
      expect(() => parsePaginationQuery({ pageSize: '-10' })).toThrow();
    });

    it('truncates search query to 100 characters and trims whitespace', () => {
      const longStr = '   ' + 'a'.repeat(150) + '   ';
      const parsed = parseSearchQuery(longStr, 100);
      expect(parsed).toHaveLength(100);
      expect(parseSearchQuery('   ')).toBeUndefined();
    });

    it('validates YYYY-MM-DD dates and rejects invalid calendar dates with 400', () => {
      const valid = parseIsoDateParam('2026-10-25', 'session_from');
      expect(valid?.dateStr).toBe('2026-10-25');

      expect(() => parseIsoDateParam('25-10-2026', 'session_from')).toThrow();
      expect(() => parseIsoDateParam('2026-02-30', 'session_from')).toThrow();
      expect(() => parseIsoDateParam('2026-13-01', 'session_to')).toThrow();
    });
  });

  describe('3. Students pagination, filtering, facets, and strict CS scope', () => {
    it('combines CS scope with sale/cvht/status filters via AND so sale never widens CS scope', async () => {
      mockPrisma.student.findMany.mockResolvedValue([
        {
          id: 1,
          full_name: 'Nguyen Van A',
          enrollments: [
            {
              id: 10,
              cs_id: 10,
              program_type: 'KAIWA',
              status: 'STUDYING',
              sale_name: 'Sale X',
              cs: { id: 10, name: 'CS 10', email: 'cs10@test.com', staff_code: 'CVHT01' },
            },
          ],
        },
      ]);

      const service = new StudentsService();
      const result = await service.getStudentsWithMeta({
        actor: { id: 10, roles: ['CS'] },
        page: 1,
        pageSize: 20,
        isPaginated: true,
        search: 'Nguyen',
        programType: 'KAIWA',
        status: 'STUDYING',
        sale: 'Other CS Name',
        cvht: 'CVHT01',
      });

      const callArgs = mockPrisma.student.findMany.mock.calls[0][0];
      expect(callArgs.skip).toBe(0);
      expect(callArgs.take).toBe(20);
      expect(callArgs.orderBy).toEqual([{ id: 'asc' }]);

      const scopedEnrollmentClause = callArgs.where.AND.find(
        (clause: any) => clause.enrollments?.some,
      );
      const enrSome = scopedEnrollmentClause.enrollments.some;
      expect(enrSome.AND).toEqual(
        expect.arrayContaining([
          {
            OR: [
              { cs_id: { in: [10] } },
              { cs_viewers: { some: { cs_id: { in: [10] } } } },
            ],
          },
          { program_type: 'KAIWA' },
          {
            OR: [
              { status: 'STUDYING' },
              {
                status: { in: ['WAITING_CLASS', 'NOT_STARTED'] },
                enrollment_classes: { some: {} },
              },
            ],
          },
        ]),
      );

      expect(result.meta).toMatchObject({
        page: 1,
        pageSize: 20,
        facets: {
          programCounts: { all: 1, kaiwa: 1, jlpt: 0 },
          statusCounts: { STUDYING: 1 },
        },
      });
      expect(result.meta.filterOptions.cvhtList).toContain('CVHT01');
      expect(result.meta.filterOptions.salesList).toContain('Sale X');
      expect(result.meta.filterOptions.csOptions).toEqual([
        { value: 'CODE:CVHT01', label: 'CVHT01 - CS 10' },
      ]);
    });

    it('supports model, payment, WAITING_CLASS status, and CODE:/ID:/UNASSIGNED cvht filters while preserving legacy query structure', async () => {
      mockPrisma.student.findMany.mockResolvedValue([]);
      const repo = new StudentsRepository();

      // Legacy structure when only actor/csId/programType are passed
      await repo.findAll({
        actor: { id: 10, roles: ['CS'] },
        programType: 'JLPT',
      });
      expect(mockPrisma.student.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: {
            AND: [
              { deleted_at: null },
              {
                enrollments: {
                  some: {
                    OR: [
                      { cs_id: { in: [10] } },
                      { cs_viewers: { some: { cs_id: { in: [10] } } } },
                    ],
                    program_type: 'JLPT',
                  },
                },
              },
            ],
          },
        }),
      );

      // Advanced filters: WAITING_CLASS, model 1:1, payment DEBT, cvht CODE:CVHT02
      await repo.findAll({
        actor: { id: 1, roles: ['ADMIN'] },
        status: 'WAITING_CLASS',
        model: '1:1',
        payment: 'DEBT',
        cvht: 'CODE:CVHT02',
      });
      const advCall = mockPrisma.student.findMany.mock.calls[1][0];
      const advEnrollmentClause = advCall.where.AND.find(
        (clause: any) => clause.enrollments?.some,
      );
      expect(advEnrollmentClause.enrollments.some.AND).toEqual(
        expect.arrayContaining([
          {
            status: { in: ['WAITING_CLASS', 'NOT_STARTED'] },
            enrollment_classes: { none: {} },
          },
          expect.objectContaining({
            OR: expect.arrayContaining([
              { enrollment_classes: { some: { class: { model_type: 'ONE_TO_ONE' } } } },
            ]),
          }),
          expect.objectContaining({
            OR: expect.arrayContaining([{ payment_status: { contains: 'nợ' } }]),
          }),
          {
            cs: {
              OR: [
                { staff_code: { equals: 'CVHT02' } },
                { code: { equals: 'CVHT02' } },
                { staff_code: { contains: 'CVHT02' } },
                { code: { contains: 'CVHT02' } },
              ],
            },
          },
        ]),
      );
    });

    it('applies business-field filters within CS scope before pagination', async () => {
      mockPrisma.student.findMany.mockResolvedValue([]);
      const repo = new StudentsRepository();

      await repo.findAll({
        actor: { id: 10, roles: ['CS'] },
        isPaginated: true,
        page: 2,
        pageSize: 25,
        packageName: 'Kaiwa Premium',
        courseCode: 'JLPT-N3',
        teacherName: 'Sato',
        teacherCode: 'GV01',
        className: 'Kaiwa tối',
        classCode: 'L001',
        schedulePattern: '246',
        startTime: '20:00',
        startDateOp: 'RANGE',
        startDateFrom: '2026-01-01',
        startDateTo: '2026-12-31',
        totalSessionsOp: 'RANGE',
        totalSessionsMin: 20,
        totalSessionsMax: 60,
        remainingSessionsOp: 'EXACT',
        remainingSessionsExact: 5,
        hasClass: true,
        hasTeacher: true,
        birthYearMin: 1990,
        birthYearMax: 2010,
        occupation: 'Sinh viên',
      });

      const call = mockPrisma.student.findMany.mock.calls[0][0];
      expect(call.skip).toBe(25);
      expect(call.take).toBe(25);
      expect(call.where.AND).toEqual(
        expect.arrayContaining([
          { deleted_at: null },
          { birth_year: { gte: 1990, lte: 2010 } },
          { occupation: { contains: 'Sinh viên' } },
        ]),
      );
      const enrollmentClause = call.where.AND.find((clause: any) => clause.enrollments?.some);
      expect(enrollmentClause.enrollments.some.AND).toEqual(
        expect.arrayContaining([
          {
            OR: [
              { cs_id: { in: [10] } },
              { cs_viewers: { some: { cs_id: { in: [10] } } } },
            ],
          },
          { package: { OR: [{ name: { contains: 'Kaiwa Premium' } }, { code: { contains: 'Kaiwa Premium' } }] } },
          { course_code: { contains: 'JLPT-N3' } },
          { start_date: { gte: new Date('2026-01-01T00:00:00.000Z'), lte: new Date('2026-12-31T00:00:00.000Z') } },
          { total_sessions: { gte: 20, lte: 60 } },
          { external_remaining_sessions: 5 },
          { enrollment_classes: { some: {} } },
        ]),
      );
    });
  });

  describe('4. Enrollments session_from/session_to windowing + full-course attendance_stats', () => {
    it('filters class_sessions and attendance by [session_from, session_to] while computing full-course attendance_stats in 1 batch query', async () => {
      mockPrisma.enrollment.findMany.mockResolvedValue([
        {
          id: 500,
          cs_id: 10,
          program_type: 'JLPT',
          status: 'STUDYING',
          total_sessions: 30,
          sale_name: 'Sale JLPT',
          package: { name: 'Gói N3', code: 'PKG_N3' },
          cs: { id: 10, name: 'CS 10', email: 'cs10@test.com', staff_code: 'CVHT02' },
          enrollment_classes: [
            {
              id: 700,
              class: {
                id: 80,
                class_name: 'Lớp N3-01',
                class_teachers: [{ teacher: { name: 'Sensei Tanaka', code: 'GV_TNK' } }],
                class_schedules: [],
                class_sessions: [],
              },
              attendance: [],
            },
          ],
        },
      ]);

      mockPrisma.attendance.findMany.mockResolvedValue([
        {
          enrollment_class_id: 700,
          status: 'ATTENDED',
          teacher_status: 'ATTENDED',
          cs_status: 'ATTENDED',
        },
        {
          enrollment_class_id: 700,
          status: 'ATTENDED',
          teacher_status: 'ATTENDED',
          cs_status: null,
        },
        {
          enrollment_class_id: 700,
          status: 'ABSENT_APPROVED_A',
          teacher_status: 'ABSENT_APPROVED_A',
          cs_status: 'ABSENT_APPROVED_A',
        },
        {
          enrollment_class_id: 700,
          status: 'ABSENT_UNAPPROVED_C',
          teacher_status: 'ABSENT_UNAPPROVED_C',
          cs_status: 'ABSENT_UNAPPROVED_C',
        },
        {
          enrollment_class_id: 700,
          status: 'TEACHER_ABSENT_D',
          teacher_status: 'TEACHER_ABSENT_D',
          cs_status: 'TEACHER_ABSENT_D',
        },
      ]);

      const service = new EnrollmentsService();
      const result = await service.getEnrollmentsWithMeta(10, ['CS'], 'IgnoredSaleForCS', {
        sessionFrom: '2026-10-25',
        sessionTo: '2026-10-25',
      });

      const findManyCall = mockPrisma.enrollment.findMany.mock.calls[0][0];
      expect(findManyCall.where).toEqual({
        AND: [
          { student: { deleted_at: null } },
          {
            OR: [
              { cs_id: 10 },
              { cs_viewers: { some: { cs_id: 10 } } },
            ],
          },
        ],
      });
      const classSessionsInclude =
        findManyCall.include.enrollment_classes.include.class.select.class_sessions;
      expect(classSessionsInclude.include).toBeUndefined();
      expect(classSessionsInclude.where).toEqual({
        session_date: {
          gte: new Date('2026-10-25T00:00:00.000Z'),
          lte: new Date('2026-10-25T00:00:00.000Z'),
        },
      });

      const ec = result.data[0].enrollment_classes[0];
      expect(ec.attendance_stats).toEqual({
        ADMIN: { totalAttended: 2, totalAbsentA: 1, totalAbsentC: 1, totalTeacherD: 1 },
        TEACHER: { totalAttended: 2, totalAbsentA: 1, totalAbsentC: 1, totalTeacherD: 1 },
        CS: { totalAttended: 1, totalAbsentA: 1, totalAbsentC: 1, totalTeacherD: 1 },
      });

      expect(result.meta.facets.programCounts).toEqual({ all: 1, kaiwa: 0, jlpt: 1 });
      expect(result.meta.filterOptions.packagesList).toContain('Gói N3');
      expect(result.meta.filterOptions.teachersList).toContain('Sensei Tanaka');
      expect(result.meta.filterOptions.teacherCodesList).toContain('GV_TNK');
      expect(result.meta.filterOptions.classesList).toContain('Lớp N3-01');
    });
  });

  describe('5. Classes N+1 elimination, session windowing, full-course attendance_stats & facets', () => {
    it('skips findByCode/update when class_code is already valid and attaches full-course + monthly attendance_stats and facets', async () => {
      mockPrisma.class.findMany.mockResolvedValue([
        {
          id: 12,
          class_code: 'class_0012',
          class_name: 'Lớp Kaiwa 12',
          model_type: 'ONE_TO_ONE',
          active: true,
          class_teachers: [],
          class_schedules: [{ schedule_pattern: '246' }],
          class_sessions: [],
          enrollment_classes: [
            {
              id: 901,
              enrollment: { id: 300, student: { id: 1, full_name: 'HV 1' } },
              attendance: [],
            },
          ],
        },
      ]);

      mockPrisma.class.count.mockResolvedValueOnce(15).mockResolvedValueOnce(7);
      mockPrisma.enrollmentClass.count.mockResolvedValue(42);

      mockPrisma.attendance.findMany.mockResolvedValue([
        {
          enrollment_class_id: 901,
          status: 'ATTENDED',
          teacher_status: 'ATTENDED',
          cs_status: 'ATTENDED',
          class_session: { session_date: new Date('2026-09-15T00:00:00.000Z') },
        },
        {
          enrollment_class_id: 901,
          status: 'ATTENDED',
          teacher_status: 'ATTENDED',
          cs_status: null,
          class_session: { session_date: new Date('2026-10-20T00:00:00.000Z') },
        },
      ]);

      const service = new ClassesService();
      const result = await service.getClassesWithMeta(
        { id: 1, roles: ['ADMIN'] },
        {
          isPaginated: true,
          page: 1,
          pageSize: 10,
          sessionFrom: '2026-10-26',
          sessionTo: '2026-10-26',
          summaryMonth: '2026-10',
        },
      );

      expect(mockPrisma.class.findFirst).not.toHaveBeenCalled();
      expect(mockPrisma.class.update).not.toHaveBeenCalled();

      const findManyCall = mockPrisma.class.findMany.mock.calls[0][0];
      const findManyClassSelect = findManyCall.select;
      expect(findManyClassSelect.class_sessions.select.attendance).toBeDefined();
      expect(findManyClassSelect.skip).toBeUndefined();
      expect(findManyCall.skip).toBe(0);
      expect(findManyCall.take).toBe(10);

      const ec = result.data[0].enrollment_classes[0];
      expect(ec.attendance_stats).toEqual({
        totalAttendedAdmin: 2,
        totalAttendedTeacher: 2,
        monthAttendedAdmin: 1,
        monthAttendedTeacher: 1,
      });

      expect(result.meta).toEqual({
        page: 1,
        pageSize: 10,
        total: 15,
        totalPages: 2,
        facets: {
          totalStudentsCount: 42,
          relevantOnDateCount: 7,
          programCounts: {
            all: 1,
            kaiwa: 1,
            jlpt: 0,
          },
        },
        filterOptions: {
          salesList: [],
          packagesList: [],
          teachersList: [],
          teacherCodesList: [],
          classesList: ['Lớp Kaiwa 12'],
        },
      });
    });

    it.each(['KAIWA', 'JLPT', 'JNPT'])('combines the class program %s with the authorized class IDs', (programType) => {
      const where = new ClassesRepository().buildWhereClause([10, 20], { programType });
      expect(where.AND).toEqual([
        { id: { in: [10, 20] } },
        { program_type: programType === 'JNPT' ? 'JLPT' : programType },
      ]);
    });

    it('supports advanced filters on ClassesRepository.buildWhereClause and enrollments status/search/relevantDate', () => {
      const classesRepo = new ClassesRepository();
      const classWhere = classesRepo.buildWhereClause([10, 20], {
        programType: 'JLPT',
        status: 'STUDYING',
        packageName: 'Gói N3',
        courseCategory: 'JLPT',
        courseLevel: 'N3',
        teacherName: 'Tanaka',
        teacherCode: 'GV_TNK',
        className: 'N3-01',
        modelFilter: '1:1',
        schedulePattern: '246',
        startTime: '19:30',
        sale: 'Sale A',
        startDateOp: 'EXACT',
        startDateExact: '2026-10-01',
        endDateFrom: '2026-12-01',
        endDateTo: '2026-12-31',
        totalSessionsOp: 'EXACT',
        totalSessionsExact: 30,
        remainingSessionsMin: 5,
        remainingSessionsMax: 25,
      });

      expect(classWhere.AND).toEqual(
        expect.arrayContaining([
          { id: { in: [10, 20] } },
          { model_type: 'ONE_TO_ONE' },
          { class_teachers: { some: { teacher: { name: { contains: 'Tanaka' } } } } },
          { class_teachers: { some: { teacher: { code: { contains: 'GV_TNK' } } } } },
          { OR: [{ class_name: { contains: 'N3-01' } }, { class_code: { contains: 'N3-01' } }] },
          { class_schedules: { some: { schedule_pattern: { contains: '246' } } } },
          { class_schedules: { some: { start_time: { contains: '19:30' } } } },
        ]),
      );
      expect(classWhere.AND).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            OR: expect.arrayContaining([
              expect.objectContaining({
                enrollment_classes: expect.objectContaining({ some: expect.any(Object) }),
              }),
            ]),
          }),
        ]),
      );

      const enrRepo = new EnrollmentsRepository();
      const enrWhereCourse = enrRepo.buildWhereClause(10, undefined, {
        courseCategory: 'JLPT',
        courseLevel: 'N3',
      });
      expect(enrWhereCourse.AND).toEqual(
        expect.arrayContaining([
          { OR: [{ cs_id: 10 }, { cs_viewers: { some: { cs_id: 10 } } }] },
          expect.objectContaining({
            OR: expect.arrayContaining([{ program_type: 'JLPT' }]),
          }),
          expect.objectContaining({
            OR: expect.arrayContaining([{ level: { contains: 'N3' } }]),
          }),
        ]),
      );

      const enrWhereStudying = enrRepo.buildWhereClause(10, undefined, {
        status: 'STUDYING',
        search: 'Tanaka',
        relevantDate: '2026-10-26',
      });
      expect(enrWhereStudying.AND).toEqual(
        expect.arrayContaining([
          {
            OR: [
              { cs_id: 10 },
              { cs_viewers: { some: { cs_id: 10 } } },
            ],
          },
          {
            OR: [
              { status: 'STUDYING' },
              {
                status: { in: ['WAITING_CLASS', 'NOT_STARTED'] },
                enrollment_classes: { some: {} },
              },
            ],
          },
          expect.objectContaining({
            OR: expect.arrayContaining([
              {
                enrollment_classes: {
                  some: {
                    class: {
                      OR: [
                        { class_code: { contains: 'Tanaka' } },
                        { class_name: { contains: 'Tanaka' } },
                        { class_teachers: { some: { teacher: { name: { contains: 'Tanaka' } } } } },
                      ],
                    },
                  },
                },
              },
            ]),
          }),
          expect.objectContaining({
            enrollment_classes: {
              some: {
                class: expect.objectContaining({
                  OR: expect.any(Array),
                }),
              },
            },
          }),
        ]),
      );

      const enrWhereWaiting = enrRepo.buildWhereClause(10, undefined, {
        status: 'WAITING_CLASS',
      });
      expect(enrWhereWaiting.AND).toEqual(
        expect.arrayContaining([
          {
            OR: [
              { cs_id: 10 },
              { cs_viewers: { some: { cs_id: 10 } } },
            ],
          },
          {
            status: { in: ['WAITING_CLASS', 'NOT_STARTED'] },
            enrollment_classes: { none: {} },
          },
        ]),
      );
    });

    it('enforces TEACHER accessibleClassIds via AND with search/model filters', async () => {
      mockPrisma.teacher.findFirst.mockResolvedValue({ id: 55 });
      mockPrisma.classTeacher.findMany.mockResolvedValue([{ class_id: 101 }, { class_id: 102 }]);
      mockPrisma.classSession.findMany.mockResolvedValue([]);
      mockPrisma.class.findMany.mockResolvedValue([]);
      mockPrisma.class.count.mockResolvedValue(0);
      mockPrisma.enrollmentClass.count.mockResolvedValue(0);

      const service = new ClassesService();
      await service.getClassesWithMeta(
        { id: 77, roles: ['TEACHER'], email: 'gv@test.com' },
        {
          isPaginated: true,
          page: 1,
          pageSize: 10,
          search: 'Kaiwa',
          modelType: '1:1',
        },
      );

      const findManyCall = mockPrisma.class.findMany.mock.calls[0][0];
      expect(findManyCall.where.AND).toEqual(
        expect.arrayContaining([
          { id: { in: [101, 102] } },
          { model_type: 'ONE_TO_ONE' },
        ]),
      );
    });

    it('limits CS class list and metadata to classes containing an enrollment in the actor scope', async () => {
      mockPrisma.enrollmentClass.findMany.mockResolvedValue([{ class_id: 201 }, { class_id: 202 }]);
      mockPrisma.class.findMany.mockResolvedValue([]);
      mockPrisma.class.count.mockResolvedValue(0);
      mockPrisma.enrollmentClass.count.mockResolvedValue(0);

      const service = new ClassesService();
      await service.getClassesWithMeta(
        { id: 10, roles: ['CS'], email: 'cvht@test.com' },
        { isPaginated: true, page: 1, pageSize: 10, search: 'Lớp' },
      );

      expect(mockPrisma.enrollmentClass.findMany).toHaveBeenCalledWith({
        where: {
          enrollment: {
            student: { deleted_at: null },
            OR: [
              { cs_id: { in: [10] } },
              { cs_viewers: { some: { cs_id: { in: [10] } } } },
            ],
          },
        },
        select: { class_id: true },
        distinct: ['class_id'],
      });
      expect(mockPrisma.class.findMany.mock.calls[0][0].where.AND).toEqual(
        expect.arrayContaining([{ id: { in: [201, 202] } }]),
      );
      expect(mockPrisma.class.count.mock.calls[0][0].where.AND).toEqual(
        expect.arrayContaining([{ id: { in: [201, 202] } }]),
      );
      expect(mockPrisma.enrollmentClass.count.mock.calls[0][0].where.class.AND).toEqual(
        expect.arrayContaining([{ id: { in: [201, 202] } }]),
      );
      expect(mockPrisma.class.findMany.mock.calls[1][0].where).toEqual({
        id: { in: [201, 202] },
      });
    });

    it('keeps an empty CS class scope restrictive for rows, totals, and filter options', async () => {
      mockPrisma.enrollmentClass.findMany.mockResolvedValue([]);
      mockPrisma.class.findMany.mockResolvedValue([]);
      mockPrisma.class.count.mockResolvedValue(0);
      mockPrisma.enrollmentClass.count.mockResolvedValue(0);

      const service = new ClassesService();
      await service.getClassesWithMeta(
        { id: 10, roles: ['CS'], email: 'cvht@test.com' },
        { isPaginated: true, page: 1, pageSize: 10 },
      );

      expect(mockPrisma.class.findMany.mock.calls[0][0].where).toEqual({ id: { in: [] } });
      expect(mockPrisma.class.count.mock.calls[0][0].where).toEqual({ id: { in: [] } });
      expect(mockPrisma.enrollmentClass.count.mock.calls[0][0].where.class).toEqual({
        id: { in: [] },
      });
      expect(mockPrisma.class.findMany.mock.calls[1][0].where).toEqual({ id: { in: [] } });
    });

    it('limits MANAGE class list to enrollments owned by self or assigned CS groups', async () => {
      mockPrisma.manageAssignment.findMany.mockResolvedValue([
        { cs_group: { members: [{ user_id: 31 }, { user_id: 32 }] } },
      ]);
      mockPrisma.enrollmentClass.findMany.mockResolvedValue([{ class_id: 301 }]);
      mockPrisma.class.findMany.mockResolvedValue([]);
      mockPrisma.class.count.mockResolvedValue(0);
      mockPrisma.enrollmentClass.count.mockResolvedValue(0);

      const service = new ClassesService();
      await service.getClassesWithMeta(
        { id: 20, roles: ['MANAGE'], email: 'manage@test.com' },
        { isPaginated: true, page: 1, pageSize: 10 },
      );

      expect(mockPrisma.enrollmentClass.findMany.mock.calls[0][0].where.enrollment.OR).toEqual([
        { cs_id: { in: [20, 31, 32] } },
        { cs_viewers: { some: { cs_id: { in: [20, 31, 32] } } } },
      ]);
      expect(mockPrisma.class.findMany.mock.calls[0][0].where).toEqual({ id: { in: [301] } });
    });
  });

  describe('6. Packages & Teachers server-side pagination, ordering, and account_status filtering', () => {
    it('supports pagination, count meta, and stable ordering for packages and teachers', async () => {
      mockPrisma.package.findMany.mockResolvedValue([{ id: 1, code: 'PKG_1' }]);
      mockPrisma.package.count.mockResolvedValue(45);
      mockPrisma.teacher.findMany.mockResolvedValue([{ id: 2, code: 'GV_2', name: 'Sato' }]);
      mockPrisma.teacher.count.mockResolvedValue(32);

      const pkgService = new PackagesService();
      const pkgRes = await pkgService.getPackagesWithMeta({
        isPaginated: true,
        page: 2,
        pageSize: 20,
        search: 'VIP',
        active: true,
      });

      expect(mockPrisma.package.findMany).toHaveBeenCalledWith({
        where: {
          AND: [
            { active: true },
            { OR: [{ code: { contains: 'VIP' } }, { name: { contains: 'VIP' } }] },
          ],
        },
        skip: 20,
        take: 20,
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      });
      expect(pkgRes.meta).toEqual({
        page: 2,
        pageSize: 20,
        total: 45,
        totalPages: 3,
      });

      const teacherService = new TeachersService();
      const teacherRes = await teacherService.getTeachersWithMeta({
        isPaginated: true,
        page: 1,
        pageSize: 15,
        search: 'Sato',
        active: true,
        teacherType: 'JAPANESE',
        accountStatus: 'PROVISIONED',
      });

      expect(mockPrisma.teacher.findMany).toHaveBeenCalledWith({
        where: {
          AND: [
            { active: true },
            { teacher_type: 'JAPANESE' },
            { user_id: { not: null } },
            {
              OR: [
                { name: { contains: 'Sato' } },
                { code: { contains: 'Sato' } },
                { phone: { contains: 'Sato' } },
                { email: { contains: 'Sato' } },
                { user: { is: { email: { contains: 'Sato' } } } },
              ],
            },
          ],
        },
        skip: 0,
        take: 15,
        include: { user: { select: EXPECTED_SAFE_USER_SELECT } },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      });
      expect(teacherRes.meta).toEqual({
        page: 1,
        pageSize: 15,
        total: 32,
        totalPages: 3,
      });
    });
  });
});
