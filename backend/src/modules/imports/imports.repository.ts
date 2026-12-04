import { Prisma, PrismaClient, ImportBatch, ImportRow, ImportBatchStatus, ImportRowStatus, ImportType, AttendanceStatus, AttendanceSource, EnrollmentStatus, EnrollmentClassStatus, ClassModelType, AttendanceSourceType, ReconciliationState } from '@prisma/client';
import { prisma } from '../../prisma/client';
import { normalizeDateOnly } from '../attendance/attendance.utils';
import { LEGACY_CLASS_SCALAR_SELECT, LEGACY_CLASS_SESSION_SCALAR_SELECT } from '../../shared/prisma-legacy-selects';
import { createKaiwaStudyReportSource } from './kaiwa-study-report-source';

export class ImportsRepository {
  private db: PrismaClient;

  constructor(dbClient?: PrismaClient) {
    this.db = dbClient || prisma;
  }

  async createBatch(data: {
    uploaded_by_id: number;
    file_name: string;
    import_type: ImportType;
    status?: ImportBatchStatus;
    total_rows?: number;
  }): Promise<ImportBatch> {
    return this.db.importBatch.create({
      data: {
        uploaded_by_id: data.uploaded_by_id,
        file_name: data.file_name,
        import_type: data.import_type,
        status: data.status || ImportBatchStatus.PREVIEW,
        total_rows: data.total_rows || 0,
      },
      include: {
        uploaded_by: {
          select: { id: true, name: true, email: true },
        },
      },
    });
  }

  async findBatchById(id: number) {
    return this.db.importBatch.findUnique({
      where: { id },
      include: {
        uploaded_by: {
          select: { id: true, name: true, email: true },
        },
      },
    });
  }

  async updateBatch(id: number, data: Partial<ImportBatch>) {
    return this.db.importBatch.update({
      where: { id },
      data,
      include: {
        uploaded_by: {
          select: { id: true, name: true, email: true },
        },
      },
    });
  }

  async listBatches(limit = 50, offset = 0) {
    return this.db.importBatch.findMany({
      take: limit,
      skip: offset,
      orderBy: { created_at: 'desc' },
      include: {
        uploaded_by: {
          select: { id: true, name: true, email: true },
        },
      },
    });
  }

  async countBatches() {
    return this.db.importBatch.count();
  }

  async createImportRows(
    rows: {
      import_batch_id: number;
      row_number: number;
      raw_data: any;
      status: ImportRowStatus;
      error_message?: string | null;
      entity_type?: string | null;
      entity_id?: string | null;
    }[]
  ) {
    return this.db.importRow.createMany({
      data: rows,
    });
  }

  async findImportRows(import_batch_id: number, status?: ImportRowStatus) {
    return this.db.importRow.findMany({
      where: {
        import_batch_id,
        ...(status ? { status } : {}),
      },
      orderBy: { row_number: 'asc' },
    });
  }

  async clearPendingImportRows(import_batch_id: number) {
    return this.db.importRow.deleteMany({
      where: { import_batch_id },
    });
  }

  // Lookup helpers for validation & import
  async findStudentByExternalId(external_id: string) {
    return this.db.student.findFirst({
      where: { external_id, deleted_at: null },
      include: {
        enrollments: {
          include: {
            enrollment_classes: {
              include: { class: { select: LEGACY_CLASS_SCALAR_SELECT } },
            },
          },
        },
      },
    });
  }

  async findStudentByExternalIdOrName(externalId?: string, fullName?: string) {
    const conditions: any[] = [];
    if (externalId && externalId.trim()) {
      conditions.push({ external_id: externalId.trim() });
    }
    if (fullName && fullName.trim()) {
      conditions.push({ full_name: fullName.trim() });
    }
    if (conditions.length === 0) return null;

    return this.db.student.findFirst({
      where: {
        deleted_at: null,
        OR: conditions,
      },
      include: {
        enrollments: {
          include: {
            enrollment_classes: {
              include: { class: { select: LEGACY_CLASS_SCALAR_SELECT } },
            },
          },
        },
      },
    });
  }

  async findStudentByPhoneOrEmail(phone?: string, email?: string) {
    if (!phone && !email) return null;
    return this.db.student.findFirst({
      where: {
        deleted_at: null,
        OR: [
          ...(phone ? [{ phone }] : []),
          ...(email ? [{ email }] : []),
        ],
      },
      include: {
        enrollments: {
          include: {
            enrollment_classes: {
              include: { class: { select: LEGACY_CLASS_SCALAR_SELECT } },
            },
          },
        },
      },
    });
  }

  async upsertStudent(data: {
    external_id?: string;
    full_name: string;
    gender?: string | null;
    phone?: string | null;
    email?: string | null;
    date_of_birth?: Date | null;
    occupation?: string | null;
    note?: string | null;
  }, kaiwaReportCsId?: number) {
    if (data.external_id) {
      const existing = await this.db.student.findUnique({
        where: { external_id: data.external_id },
      });
      if (existing?.deleted_at) {
        throw new Error(`Học viên [${data.external_id}] đã được lưu trữ, không thể nhập hoặc cập nhật`);
      }
      if (existing) {
        return this.db.student.update({
          where: { id: existing.id },
          data: {
            full_name: data.full_name || existing.full_name,
            gender: data.gender ?? existing.gender,
            phone: data.phone ?? existing.phone,
            email: data.email ?? existing.email,
            date_of_birth: data.date_of_birth ?? existing.date_of_birth,
            occupation: data.occupation ?? existing.occupation,
            note: data.note ?? existing.note,
          },
        });
      }
    }

    const createData = {
      external_id: data.external_id,
      full_name: data.full_name,
      gender: data.gender,
      phone: data.phone,
      email: data.email,
      date_of_birth: data.date_of_birth,
      occupation: data.occupation,
      note: data.note,
    };
    if (kaiwaReportCsId === undefined) return this.db.student.create({ data: createData });

    return this.db.$transaction(async (tx) => {
      const student = await tx.student.create({ data: createData });
      await createKaiwaStudyReportSource(tx, student, kaiwaReportCsId);
      return student;
    });
  }

  async findPackageByCode(code: string) {
    return this.db.package.findUnique({
      where: { code },
    });
  }

  async createPackageIfNotExist(code: string, default_total_sessions?: number) {
    const existing = await this.db.package.findUnique({ where: { code } });
    if (existing) return existing;
    return this.db.package.create({
      data: {
        code,
        name: `Gói ${code}`,
        default_total_sessions: default_total_sessions || 30,
        active: true,
      },
    });
  }

  async findCSUserByIdOrEmail(id?: number, email?: string) {
    if (id) {
      return this.db.user.findUnique({ where: { id } });
    }
    if (email) {
      return this.db.user.findUnique({ where: { email } });
    }
    return null;
  }

  async findDefaultCSUser() {
    // Find any CS user, or Admin as fallback
    const cs = await this.db.user.findFirst({
      where: {
        active: true,
      },
    });
    return cs;
  }

  async findOrCreateSale(code: string, name?: string) {
    const trimmedCode = code.trim();
    if (!trimmedCode) return null;
    const existing = await this.db.sale.findUnique({ where: { code: trimmedCode } });
    if (existing) return existing;
    return this.db.sale.create({
      data: {
        code: trimmedCode,
        name: (name && name.trim()) || trimmedCode,
        active: true,
      },
    });
  }

  async createEnrollment(data: {
    external_id?: string;
    external_sync_key?: string | null;
    program_type?: string;
    program_metadata?: any;
    student_id: number;
    package_id?: number | null;
    cs_id: number;
    paid_at?: Date | null;
    sale_id?: number | null;
    sale_name?: string | null;
    student_source_status?: string | null;
    course_content?: string | null;
    payment_status?: string | null;
    course_teacher_type?: string | null;
    level?: string | null;
    course_code?: string | null;
    total_sessions: number;
    class_model?: string | null;
    sales_note?: string | null;
    study_report_url?: string | null;
    exchange_info?: string | null;
    callback_note?: string | null;
    hot_issue_note?: string | null;
    post_course_care?: string | null;
    handed_over_at?: Date | null;
    account_created_at?: Date | null;
    start_date?: Date | null;
    end_date?: Date | null;
    status?: EnrollmentStatus;
    external_remaining_sessions?: number | null;
  }) {
    return this.db.enrollment.create({
      data: {
        external_id: data.external_id,
        external_sync_key: data.external_sync_key || undefined,
        program_type: data.program_type || 'KAIWA',
        program_metadata: data.program_metadata !== undefined ? data.program_metadata : undefined,
        student_id: data.student_id,
        package_id: data.package_id,
        cs_id: data.cs_id,
        paid_at: data.paid_at,
        sale_id: data.sale_id,
        sale_name: data.sale_name,
        student_source_status: data.student_source_status,
        course_content: data.course_content,
        payment_status: data.payment_status,
        course_teacher_type: data.course_teacher_type,
        level: data.level,
        course_code: data.course_code,
        total_sessions: data.total_sessions,
        class_model: data.class_model,
        sales_note: data.sales_note,
        study_report_url: data.study_report_url,
        exchange_info: data.exchange_info,
        callback_note: data.callback_note,
        hot_issue_note: data.hot_issue_note,
        post_course_care: data.post_course_care,
        handed_over_at: data.handed_over_at,
        account_created_at: data.account_created_at,
        start_date: data.start_date,
        end_date: data.end_date,
        status: data.status || EnrollmentStatus.NOT_STARTED,
        external_remaining_sessions: data.external_remaining_sessions,
        external_synced_at: new Date(),
      },
    });
  }

  async findClassByNameOrCode(nameOrCode: string) {
    return this.db.class.findFirst({
      where: {
        OR: [
          { class_name: nameOrCode },
          { class_code: nameOrCode },
        ],
      },
    });
  }

  async createClassIfNotExist(
    className: string,
    level?: string,
    model_type: ClassModelType = ClassModelType.ONE_TO_ONE,
    sourceClassCode?: string | null
  ) {
    const filters: Prisma.ClassWhereInput[] = [{ class_name: className }];
    if (sourceClassCode) filters.unshift({ class_code: sourceClassCode });
    const existing = await this.db.class.findFirst({ where: { OR: filters } });
    if (existing) return existing;
    return this.db.class.create({
      data: {
        class_name: className,
        class_code: sourceClassCode === undefined ? className : sourceClassCode,
        level: level || null,
        model_type,
        attendance_source: AttendanceSourceType.LEARNING_SYSTEM,
        active: true,
      },
    });
  }

  async createEnrollmentClass(data: {
    enrollment_id: number;
    class_id: number;
    sequence_no: number;
    start_date?: Date | null;
    end_date?: Date | null;
    status?: EnrollmentClassStatus;
  }) {
    return this.db.enrollmentClass.create({
      data: {
        enrollment_id: data.enrollment_id,
        class_id: data.class_id,
        sequence_no: data.sequence_no,
        start_date: data.start_date,
        end_date: data.end_date,
        status: data.status || EnrollmentClassStatus.ACTIVE,
      },
    });
  }

  async findActiveEnrollmentClassByStudentId(studentId: number) {
    return this.db.enrollmentClass.findFirst({
      where: {
        enrollment: {
          student_id: studentId,
        },
      },
      include: {
        class: { select: LEGACY_CLASS_SCALAR_SELECT },
        enrollment: true,
      },
      orderBy: {
        sequence_no: 'desc',
      },
    });
  }

  async findOrCreateClassSession(class_id: number, session_date: Date, created_by_id: number) {
    const normalizedDate = normalizeDateOnly(session_date) || session_date;
    // Check if session exists on that date for this class
    let session = await this.db.classSession.findFirst({
      where: {
        class_id,
        session_date: normalizedDate,
      },
    });

    if (!session) {
      // Find max session_number for this class
      const lastSession = await this.db.classSession.findFirst({
        where: { class_id },
        orderBy: { session_number: 'desc' },
      });
      const nextNumber = (lastSession?.session_number || 0) + 1;

      session = await this.db.classSession.create({
        data: {
          class_id,
          session_number: nextNumber,
          session_date: normalizedDate,
          created_by_id,
        },
      });
    }

    return session;
  }

  async upsertAttendance(data: {
    enrollment_class_id: number;
    class_session_id: number;
    status: AttendanceStatus;
    source: AttendanceSource;
    created_by_id: number;
    cs_status?: AttendanceStatus;
    cs_raw_value?: string;
    teacher_status?: AttendanceStatus;
    teacher_raw_value?: string;
    lesson_topic?: string;
    reconciliation_state?: ReconciliationState;
    cs_user_id?: number;
    teacher_user_id?: number;
  }) {
    const existing = await this.db.attendance.findUnique({
      where: {
        enrollment_class_id_class_session_id: {
          enrollment_class_id: data.enrollment_class_id,
          class_session_id: data.class_session_id,
        },
      },
    });

    let recState = data.reconciliation_state;

    const effectiveTeacherStatus = data.teacher_status !== undefined ? data.teacher_status : existing?.teacher_status;
    const effectiveCsStatus = data.cs_status !== undefined ? data.cs_status : existing?.cs_status;

    if (effectiveTeacherStatus && effectiveCsStatus) {
      recState = effectiveTeacherStatus === effectiveCsStatus ? ReconciliationState.MATCHED : ReconciliationState.CONFLICT;
    } else if (effectiveTeacherStatus && !effectiveCsStatus) {
      recState = ReconciliationState.PENDING_CS;
    } else if (!effectiveTeacherStatus && effectiveCsStatus) {
      recState = ReconciliationState.PENDING_TEACHER;
    } else {
      recState = recState || ReconciliationState.PENDING_TEACHER;
    }

    return this.db.attendance.upsert({
      where: {
        enrollment_class_id_class_session_id: {
          enrollment_class_id: data.enrollment_class_id,
          class_session_id: data.class_session_id,
        },
      },
      update: {
        status: data.status,
        source: data.source,
        reconciliation_state: recState,
        ...(data.cs_status !== undefined ? { cs_status: data.cs_status, cs_raw_value: data.cs_raw_value, cs_user_id: data.cs_user_id, cs_submitted_at: new Date() } : {}),
        ...(data.teacher_status !== undefined ? { teacher_status: data.teacher_status, teacher_raw_value: data.teacher_raw_value, lesson_topic: data.lesson_topic, teacher_user_id: data.teacher_user_id, teacher_submitted_at: new Date() } : {}),
      },
      create: {
        enrollment_class_id: data.enrollment_class_id,
        class_session_id: data.class_session_id,
        status: data.status,
        source: data.source,
        created_by_id: data.created_by_id,
        reconciliation_state: recState,
        cs_status: data.cs_status || data.status,
        cs_raw_value: data.cs_raw_value || null,
        cs_user_id: data.cs_user_id || data.created_by_id,
        cs_submitted_at: new Date(),
        teacher_status: data.teacher_status || null,
        teacher_raw_value: data.teacher_raw_value || null,
        lesson_topic: data.lesson_topic || null,
        teacher_user_id: data.teacher_user_id || null,
        teacher_submitted_at: data.teacher_status ? new Date() : null,
      },
    });
  }

  async createAuditLog(data: {
    user_id: number;
    action: string;
    entity_type: string;
    entity_id: string;
    before_data?: any;
    after_data?: any;
    ip_address?: string;
  }) {
    return this.db.auditLog.create({
      data: {
        user_id: data.user_id,
        action: data.action,
        entity_type: data.entity_type,
        entity_id: data.entity_id,
        before_data: data.before_data,
        after_data: data.after_data,
        ip_address: data.ip_address,
      },
    });
  }

  async findOrCreateTeacher(code?: string, name?: string) {
    const trimmedCode = code?.trim();
    const trimmedName = name?.trim();
    if (!trimmedCode && !trimmedName) return null;

    if (trimmedCode) {
      const byCode = await this.db.teacher.findUnique({
        where: { code: trimmedCode },
      });
      if (byCode) return byCode;
    }

    if (trimmedName) {
      const byName = await this.db.teacher.findFirst({
        where: { name: { contains: trimmedName } },
      });
      if (byName) return byName;
    }

    let finalCode = trimmedCode;
    if (!finalCode) {
      const slug = (trimmedName || 'GV')
        .toUpperCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^A-Z0-9]/g, '_')
        .replace(/_+/g, '_')
        .slice(0, 15);
      finalCode = `GV_${slug}`;
      const existingCode = await this.db.teacher.findUnique({ where: { code: finalCode } });
      if (existingCode) {
        finalCode = `${finalCode}_${Math.floor(Math.random() * 1000)}`;
      }
    }

    return this.db.teacher.create({
      data: {
        code: finalCode,
        name: trimmedName || finalCode,
        active: true,
      },
    });
  }

  async getTeacherAssignedClassIds(teacherUserId: number): Promise<number[]> {
    const records = await this.db.classTeacher.findMany({
      where: { teacher: { user_id: teacherUserId }, active: true },
      select: { class_id: true },
    });
    return records.map((r) => r.class_id);
  }

  async getTeacherAssignedClassNames(teacherUserId: number): Promise<string[]> {
    const records = await this.db.classTeacher.findMany({
      where: { teacher: { user_id: teacherUserId }, active: true },
      include: { class: { select: LEGACY_CLASS_SCALAR_SELECT } },
    });
    const names = new Set<string>();
    records.forEach((r) => {
      if (r.class.class_name) names.add(r.class.class_name.toLowerCase().trim());
      if (r.class.class_code) names.add(r.class.class_code.toLowerCase().trim());
    });
    return Array.from(names);
  }

  async getAllStudentsWithEnrollments(filter?: { cs_id?: number; cs_ids?: number[]; classIds?: number[] }) {
    const csIds = filter?.cs_ids ?? (filter?.cs_id !== undefined ? [filter.cs_id] : undefined);
    const classIds = filter?.classIds;

    const enrollmentScope: any = {};
    const or: any[] = [];
    if (csIds !== undefined) or.push({ cs_id: csIds.length === 1 ? csIds[0] : { in: csIds } });
    if (classIds !== undefined) or.push({ enrollment_classes: { some: { class_id: { in: classIds } } } });
    if (or.length === 1) Object.assign(enrollmentScope, or[0]);
    else if (or.length > 1) enrollmentScope.OR = or;

    const hasScope = Object.keys(enrollmentScope).length > 0;

    return this.db.student.findMany({
      where: {
        deleted_at: null,
        ...(hasScope ? { enrollments: { some: enrollmentScope } } : {}),
      },
      include: {
        enrollments: {
          where: hasScope ? enrollmentScope : undefined,
          include: {
            package: true,
            cs: { select: { id: true, name: true, email: true } },
            enrollment_classes: {
              include: { class: { select: LEGACY_CLASS_SCALAR_SELECT } },
            },
          },
        },
      },
      orderBy: { created_at: 'desc' },
    });
  }

  async getAllAttendances(filter?: { classIds?: number[]; cs_id?: number }) {
    return this.db.attendance.findMany({
      where: {
        enrollment_class: {
          enrollment: {
            student: { deleted_at: null },
            ...(filter?.cs_id ? { cs_id: filter.cs_id } : {}),
          },
          ...(filter?.classIds ? { class_id: { in: filter.classIds } } : {}),
        },
      },
      include: {
        enrollment_class: {
          include: {
            class: { select: LEGACY_CLASS_SCALAR_SELECT },
            enrollment: {
              include: {
                student: true,
                package: true,
              },
            },
          },
        },
        class_session: { select: LEGACY_CLASS_SESSION_SCALAR_SELECT },
        created_by: {
          select: { id: true, name: true, email: true },
        },
      },
      orderBy: { class_session: { session_date: 'desc' } },
    });
  }
}
