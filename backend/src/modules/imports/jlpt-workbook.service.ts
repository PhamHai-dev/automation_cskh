import ExcelJS from 'exceljs';
import {
  AttendanceSource,
  AttendanceStatus,
  Prisma,
  ProgramType,
  ReconciliationState,
} from '@prisma/client';
import crypto from 'crypto';
import { prisma } from '../../prisma/client';
import { AppError } from '../../middlewares/error.middleware';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { getAccessibleClassIds } from '../classes/classes.scope';
import {
  AttendancePostCommitInput,
  deriveAttendanceReconciliationState,
  runAttendancePostCommit,
} from '../attendance/attendance-lifecycle';
import {
  exportAttendanceValue,
  exportNoteValue,
  identityKey,
  normalizeJlptText,
  parseJlptWorkbook,
  ParsedJlptStudentBlock,
} from './jlpt-workbook.parser';
import { parseJlptSchedule, resolveJlptSessionMappings, JlptSessionMapping } from './jlpt-schedule.parser';
import { findTrustedJlptBackup } from './jlpt-backup-identity';

export type JlptConflictAction = 'OVERWRITE' | 'KEEP_DATABASE';
export type JlptAbsenceResolution = 'ABSENT_APPROVED_A' | 'ABSENT_UNAPPROVED_C';
type LearningField = 'preparation_rating' | 'attitude_rating' | 'homework_completed' | 'test_correct_answers';
type SourceField = LearningField | 'teacher_status' | 'teacher_note';
interface SourceFieldValue { field: SourceField; before: unknown; after: unknown; populated: boolean; }

export interface JlptImportPreviewItem {
  item_id: string;
  sheet_name: string;
  row_number: number;
  class_id?: number;
  class_code: string;
  enrollment_class_id?: number;
  external_id?: string | null;
  student_name: string;
  session_number?: number;
  class_session_id?: number;
  field?: SourceField;
  source_value?: unknown;
  database_value?: unknown;
  action: 'CREATE' | 'UPDATE' | 'UNCHANGED' | 'ERROR';
  error?: string;
}

export interface JlptImportConflict {
  conflict_id: string;
  item_id: string;
  field: SourceField;
  source_value: unknown;
  database_value: unknown;
}

export interface JlptImportIssue {
  issue_id: string;
  issue_type: 'AMBIGUOUS_ABSENCE' | 'SESSION_HEADER_MISMATCH';
  class_id?: number;
  enrollment_class_id?: number;
  class_session_id?: number;
  class_code: string;
  student_name: string;
  session_number: number;
  raw_attendance?: string | null;
  source_note?: string | null;
  source_header?: string;
  proposed_metadata?: { session_type: 'LESSON' | 'TEST'; session_title: string | null };
  blocking: boolean;
}

interface ResolvedCell {
  block: ParsedJlptStudentBlock;
  classId: number;
  enrollmentClassId: number;
  externalId: string | null;
  sessionId: number;
  sessionNumber: number;
  sessionIdentity: { classId: number; date: string; startTime: string | null; endTime: string | null; type: string; title: string | null };
  currentAttendance: any | null;
  currentLearningRecord: any | null;
  value: ParsedJlptStudentBlock['values'][number];
  mapping?: JlptSessionMapping;
}

interface CachedPreview {
  token: string;
  hash: string;
  createdAt: number;
  targetYear: number;
  items: JlptImportPreviewItem[];
  conflicts: JlptImportConflict[];
  issues: JlptImportIssue[];
  cells: ResolvedCell[];
  errors: string[];
  /** Legacy sync only: unsafe source structure/value errors block the workbook; unmapped cells are omitted. */
  blockingErrors?: string[];
  warnings: string[];
  actorId?: number;
  trustedBackupFingerprint?: string;
}

const CACHE_TTL_MS = 30 * 60 * 1000;
const previewCache = new Map<string, CachedPreview>();
const jsonValue = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const sameValue = (left: unknown, right: unknown) => (left ?? null) === (right ?? null);
const reviewAttendanceLabel = (raw: unknown) => String(raw ?? '').toUpperCase().replace(/\s+/g, '') === '0.5X' ? '0.5X' : 'X có ghi chú';

export class JlptWorkbookService {
  private assertAdmin(actor: AuthUser) {
    if (!actor.roles.includes('ADMIN')) throw new AppError(403, 'Chỉ ADMIN được import workbook NKHT JLPT');
  }

  private assertExportRole(actor: AuthUser) {
    if (actor.roles.includes('TEACHER') || !actor.roles.some((role) => ['ADMIN', 'MANAGE', 'CS'].includes(role))) {
      throw new AppError(403, 'Giáo viên không có quyền export; cần quyền ADMIN, MANAGE hoặc CS');
    }
  }

  async preview(buffer: Buffer, targetYear: number, actor: AuthUser) {
    this.assertAdmin(actor);
    if (!Number.isInteger(targetYear) || targetYear < 2020 || targetYear > 2100) {
      throw new AppError(400, 'target_year không hợp lệ');
    }
    const preview = await prisma.$transaction(tx => this.buildPreview(buffer, targetYear, false, tx), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    preview.actorId = actor.id;
    previewCache.set(preview.token, preview);
    this.cleanupCache();
    return this.presentPreview(preview);
  }

  async confirm(
    buffer: Buffer,
    targetYear: number,
    previewToken: string,
    conflictActions: Record<string, JlptConflictAction>,
    normalizationResolutions: Record<string, JlptAbsenceResolution>,
    actor: AuthUser,
    fileName: string,
  ) {
    this.assertAdmin(actor);
    const cached = previewCache.get(previewToken);
    const hash = crypto.createHash('sha256').update(buffer).digest('hex');
    if (!cached || cached.actorId !== actor.id || cached.hash !== hash || cached.targetYear !== targetYear || Date.now() - cached.createdAt > CACHE_TTL_MS) {
      throw new AppError(409, 'Preview đã hết hạn hoặc workbook/target_year đã thay đổi; vui lòng preview lại');
    }
    if (cached.errors.length > 0) throw new AppError(409, 'Không thể confirm khi preview còn lỗi');
    const unresolvedConflicts = cached.conflicts.filter((item) => !conflictActions[item.conflict_id]);
    const ambiguousIssues = cached.issues.filter((item) => item.issue_type === 'AMBIGUOUS_ABSENCE');
    const unresolvedIssues = ambiguousIssues.filter((item) => !normalizationResolutions[item.issue_id]);
    const headerIssues = cached.issues.filter((item) => item.issue_type === 'SESSION_HEADER_MISMATCH');
    if (unresolvedConflicts.length || unresolvedIssues.length || headerIssues.length) {
      throw new AppError(409, 'Phải xử lý toàn bộ xung đột, mục điểm danh chờ duyệt và tiêu đề buổi bị lệch trước khi xác nhận');
    }

    if (Object.values(conflictActions).some(value => !['OVERWRITE', 'KEEP_DATABASE'].includes(value))
      || Object.keys(conflictActions).some(key => !cached.conflicts.some(item => item.conflict_id === key))
      || Object.values(normalizationResolutions).some(value => !['ABSENT_APPROVED_A', 'ABSENT_UNAPPROVED_C'].includes(value))
      || Object.keys(normalizationResolutions).some(key => !ambiguousIssues.some(item => item.issue_id === key))) throw new AppError(400, 'Quyết định preview không hợp lệ.');
    // Consume synchronously before the first await: concurrent confirms cannot reuse this capability.
    previewCache.delete(previewToken);
    const transactionResult = await prisma.$transaction(async (tx) => {
      const fresh = await this.buildPreview(buffer, targetYear, false, tx);
      if (this.previewSnapshot(fresh) !== this.previewSnapshot(cached)) throw new AppError(409, 'Web hoặc mapping backup đã đổi; vui lòng preview lại.');
      const importBatch = await tx.importBatch.create({
        data: {
          uploaded_by_id: actor.id,
          file_name: fileName,
          import_type: 'WORKBOOK',
          total_rows: cached.cells.length,
          status: 'PROCESSING',
        },
      });
      let updatedFields = 0;
      let unchangedFields = 0;
      const downstream = new Map<number, AttendancePostCommitInput>();
      for (const cell of cached.cells) {
        const issue = ambiguousIssues.find((item) =>
          item.enrollment_class_id === cell.enrollmentClassId && item.class_session_id === cell.sessionId,
        );
        const fields = this.sourceFields(cell, 'MANUAL', issue ? normalizationResolutions[issue.issue_id] : undefined);
        for (const field of fields) {
          const conflictId = this.conflictId(cell, field.field);
          const hasConflict = cached.conflicts.some((conflict) => conflict.conflict_id === conflictId);
          if (hasConflict && conflictActions[conflictId] === 'KEEP_DATABASE') {
            unchangedFields += 1;
            continue;
          }
          if (sameValue(field.before, field.after)) {
            unchangedFields += 1;
            continue;
          }
          const postCommit = await this.applyField(tx, cell, field.field, field.after, actor.id, 'JLPT_NKHT_MANUAL_IMPORT');
          if (postCommit) this.collectPostCommit(downstream, postCommit);
          updatedFields += 1;
        }
      }
      await tx.importBatch.update({
        where: { id: importBatch.id },
        data: { status: 'COMPLETED', success_rows: cached.cells.length, completed_at: new Date() },
      });
      await tx.auditLog.create({
        data: {
          user_id: actor.id,
          action: 'JLPT_NKHT_IMPORT_CONFIRMED',
          entity_type: 'ImportBatch',
          entity_id: String(importBatch.id),
          after_data: jsonValue({ target_year: targetYear, updated_fields: updatedFields, unchanged_fields: unchangedFields }),
        },
      });
      return {
        batch: { ...importBatch, status: 'COMPLETED', updated_fields: updatedFields, unchanged_fields: unchangedFields },
        downstream: [...downstream.values()],
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 60000 });
    previewCache.delete(previewToken);
    await this.runPostCommit(transactionResult.downstream);
    return transactionResult.batch;
  }

  private previewSnapshot(preview: CachedPreview) {
    return crypto.createHash('sha256').update(JSON.stringify({ items: preview.items, conflicts: preview.conflicts,
      issues: preview.issues, errors: preview.errors, trusted: preview.trustedBackupFingerprint,
      cells: preview.cells.map(cell => ({ classId: cell.classId, ec: cell.enrollmentClassId, external: cell.externalId,
        session: cell.sessionId, number: cell.sessionNumber, identity: cell.sessionIdentity, mapping: cell.mapping,
        attendance: cell.currentAttendance, learning: cell.currentLearningRecord })) })).digest('hex');
  }

  private async buildPreview(buffer: Buffer, targetYear: number, legacySync = false, db: Prisma.TransactionClient = prisma): Promise<CachedPreview> {
    const trusted = !legacySync ? await findTrustedJlptBackup(buffer, targetYear, db) : null;
    const parsed = await parseJlptWorkbook(buffer, { readBackupStatusMarkers: Boolean(trusted) });
    const workbook = new ExcelJS.Workbook();
    if (legacySync || trusted) await workbook.xlsx.load(buffer as any);
    const schedule = legacySync || trusted ? parseJlptSchedule(workbook, targetYear) : null;
    const items: JlptImportPreviewItem[] = [];
    const conflicts: JlptImportConflict[] = [];
    const issues: JlptImportIssue[] = [];
    const cells: ResolvedCell[] = [];
    const errors = [...parsed.errors];
    const warnings = [...parsed.warnings];
    const classCodes = [...new Set(parsed.blocks.map((item) => item.classCode.trim()))];
    const classes = await db.class.findMany({
      where: { OR: [{ class_code: { in: classCodes } }, { class_name: { in: classCodes } }] },
      include: {
        class_sessions: { orderBy: { session_number: 'asc' } },
        enrollment_classes: {
          where: { enrollment: { student: { deleted_at: null } } },
          include: {
            enrollment: { include: { student: true } },
            attendance: true,
            jlpt_learning_records: true,
          },
        },
      },
    });

    for (const block of parsed.blocks) {
      const matches = classes.filter((cls) => normalizeJlptText(cls.class_code || cls.class_name) === normalizeJlptText(block.classCode));
      if (matches.length !== 1) {
        const error = matches.length ? 'Mã lớp không duy nhất trong DB' : 'Không tìm thấy lớp; import không tự tạo lớp';
        errors.push(`${block.sheetName} dòng ${block.rowNumber}: ${error} (${block.classCode}).`);
        items.push({ item_id: `row:${block.sheetName}:${block.rowNumber}`, sheet_name: block.sheetName, row_number: block.rowNumber, class_code: block.classCode, student_name: block.studentName, action: 'ERROR', error });
        continue;
      }
      const cls = matches[0];
      if (cls.program_type !== ProgramType.JLPT) {
        const error = `Lớp ${block.classCode} chưa được phân loại JLPT.`;
        errors.push(error);
        items.push({ item_id: `program:${block.sheetName}:${block.rowNumber}`, sheet_name: block.sheetName, row_number: block.rowNumber,
          class_code: block.classCode, student_name: block.studentName, action: 'ERROR', error });
        continue;
      }
      const infoExternalId = parsed.externalIds.get(identityKey(block.classCode, block.studentName));
      const uniqueByExternalId = cls.enrollment_classes.filter((ec) => infoExternalId
        ? ec.enrollment.student.external_id === infoExternalId
        : normalizeJlptText(ec.enrollment.student.full_name) === normalizeJlptText(block.studentName));
      if (!infoExternalId) warnings.push(`${block.classCode}/${block.studentName}: thiếu mã HV từ Info, chỉ ghép tên duy nhất trong lớp.`);
      if (uniqueByExternalId.length !== 1) {
        const error = uniqueByExternalId.length ? 'Tên học viên không duy nhất' : 'Không tìm thấy học viên trong lớp';
        errors.push(`${block.sheetName} dòng ${block.rowNumber}: ${error} (${block.studentName}).`);
        items.push({ item_id: `row:${block.sheetName}:${block.rowNumber}`, sheet_name: block.sheetName, row_number: block.rowNumber, class_id: cls.id, class_code: block.classCode, student_name: block.studentName, action: 'ERROR', error });
        continue;
      }
      const ec = uniqueByExternalId[0];
      const sessions = new Map(cls.class_sessions.map((item) => [item.session_number, item]));
      const attendance = new Map(ec.attendance.map((item) => [item.class_session_id, item]));
      const records = new Map(ec.jlpt_learning_records.map((item) => [item.class_session_id, item]));
      const mappings = schedule ? resolveJlptSessionMappings([block], schedule, cls.class_sessions.map((session) => ({
        id: session.id, classCode: block.classCode, sessionNumber: session.session_number,
        date: session.session_date.toISOString().slice(0, 10), startTime: session.start_time || '',
      }))) : [];
      for (const value of block.values) {
        if (legacySync && value.validationErrors?.length) {
          items.push({ item_id: `value:${block.sheetName}:${block.rowNumber}:${value.session.column}`, sheet_name: block.sheetName,
            row_number: block.rowNumber, class_code: block.classCode, student_name: block.studentName,
            session_number: value.session.sessionNumber, action: 'ERROR', error: value.validationErrors.join('; ') });
          continue;
        }
        const mapping = mappings.find((item) => item.sourceColumn === value.session.column);
        if (mapping?.action === 'SKIP_EMPTY_UNSCHEDULED') continue;
        if (mapping?.action === 'ERROR') {
          errors.push(`${block.classCode}/${block.studentName}/${value.session.sourceHeader}: ${mapping.reason}`);
          items.push({ item_id: `mapping:${cls.id}:${ec.id}:${value.session.column}`, sheet_name: block.sheetName,
            row_number: block.rowNumber, class_code: block.classCode, student_name: block.studentName,
            session_number: value.session.sessionNumber, action: 'ERROR', error: mapping.reason });
          continue;
        }
        const session = mapping ? cls.class_sessions.find((item) => item.id === mapping.classSessionId)
          : sessions.get(value.session.sessionNumber);
        if (trusted && ec.status === 'TRANSFERRED' && session
          && !ec.attendance.some(item => item.class_session_id === session.id && !item.deleted_at)
          && !value.attendancePopulated && !value.notePopulated && !value.preparationPopulated
          && !value.attitudePopulated && !value.homeworkPopulated && !value.testPopulated) continue;
        if ((ec.status !== 'ACTIVE' && !(ec.status === 'TRANSFERRED' && session
          && ec.attendance.some((item) => item.class_session_id === session.id && !item.deleted_at)))) {
          const error = `${block.classCode}/${block.studentName}: xếp lớp không hợp lệ cho buổi ${value.session.sessionNumber}.`;
          errors.push(error);
          items.push({ item_id: `eligibility:${cls.id}:${ec.id}:${value.session.column}`, sheet_name: block.sheetName,
            row_number: block.rowNumber, class_code: block.classCode, student_name: block.studentName,
            session_number: value.session.sessionNumber, action: 'ERROR', error });
          continue;
        }
        if (!session || session.session_date.getUTCFullYear() !== targetYear) {
          const error = !session ? 'Thiếu ClassSession; import không tự tạo buổi' : `ClassSession không thuộc năm ${targetYear}`;
          errors.push(`${block.classCode}/${block.studentName}/buổi ${value.session.sessionNumber}: ${error}.`);
          items.push({ item_id: `session:${cls.id}:${ec.id}:${value.session.sessionNumber}`, sheet_name: block.sheetName, row_number: block.rowNumber, class_id: cls.id, class_code: block.classCode, enrollment_class_id: ec.id, student_name: block.studentName, session_number: value.session.sessionNumber, action: 'ERROR', error });
          continue;
        }
        let expectedType = value.session.proposedType;
        let expectedTitle = value.session.proposedTitle;
        if (trusted) {
          const identities = trusted.mapping.filter(m => m.enrollment_class_id === ec.id && m.class_id === cls.id
            && m.external_id === infoExternalId && m.sheet === block.sheetName && m.row === block.rowNumber);
          const sessions = trusted.mapping.filter(m => m.class_id === cls.id && m.class_session_id === session.id && m.session_number === session.session_number);
          const saved = sessions[0];
          const valid = trusted.classIds.includes(cls.id) && identities.length === 1 && sessions.length === 1 && saved
            && normalizeJlptText(saved.class_code) === normalizeJlptText(block.classCode)
            && saved.source_header === value.session.sourceHeader && saved.date === mapping?.schedule?.date
            && saved.start_time === mapping?.schedule?.startTime && (saved.end_time ?? null) === (mapping?.schedule?.endTime ?? null)
            && (session.end_time ?? null) === (saved.end_time ?? null)
            && saved.schedule_address === `${mapping?.schedule?.sheetName}!${mapping?.schedule?.address}`
            && saved.session_type === session.session_type && (saved.session_title ?? null) === (session.session_title ?? null);
          if (!valid) {
            const error = `Backup mapping không còn khớp học viên/lịch/metadata: ${block.classCode}/${session.session_number}.`;
            errors.push(error); items.push({ item_id: `backup:${cls.id}:${ec.id}:${session.id}`, sheet_name: block.sheetName,
              row_number: block.rowNumber, class_code: block.classCode, student_name: block.studentName, action: 'ERROR', error });
            continue;
          }
          expectedType = saved.session_type; expectedTitle = saved.session_title ?? null;
        }
        if (!legacySync && (session.session_type !== expectedType || (expectedType === 'TEST' && (session.session_title || null) !== expectedTitle))) {
          issues.push({ issue_id: `header:${cls.id}:${session.id}`, issue_type: 'SESSION_HEADER_MISMATCH', class_id: cls.id, class_session_id: session.id, class_code: block.classCode, student_name: block.studentName, session_number: session.session_number, source_header: value.session.sourceHeader, proposed_metadata: { session_type: expectedType, session_title: expectedTitle }, blocking: true });
        }
        const cell: ResolvedCell = { block, classId: cls.id, enrollmentClassId: ec.id, externalId: ec.enrollment.student.external_id, sessionId: session.id, sessionNumber: session.session_number,
          sessionIdentity: { classId: cls.id, date: session.session_date.toISOString(), startTime: session.start_time,
            endTime: session.end_time, type: session.session_type, title: session.session_title },
          currentAttendance: attendance.get(session.id) || null, currentLearningRecord: records.get(session.id) || null, value, mapping };
        cells.push(cell);
        if (value.ambiguousAbsence) issues.push({ issue_id: `absence:${cls.id}:${ec.id}:${session.id}`, issue_type: 'AMBIGUOUS_ABSENCE', class_id: cls.id, enrollment_class_id: ec.id, class_session_id: session.id, class_code: block.classCode, student_name: block.studentName, session_number: session.session_number, raw_attendance: value.rawAttendance, source_note: value.sourceNote, blocking: true });
        for (const field of this.sourceFields(cell, 'MANUAL')) {
          if (!field.populated || (field.field === 'teacher_status' && value.ambiguousAbsence)) continue;
          const itemId = `${cls.id}:${ec.id}:${session.id}:${field.field}`;
          const action = sameValue(field.before, field.after) ? 'UNCHANGED' : field.before === null || field.before === undefined ? 'CREATE' : 'UPDATE';
          items.push({ item_id: itemId, sheet_name: block.sheetName, row_number: block.rowNumber, class_id: cls.id, class_code: block.classCode, enrollment_class_id: ec.id, external_id: ec.enrollment.student.external_id, student_name: block.studentName, session_number: session.session_number, class_session_id: session.id, field: field.field, source_value: field.after, database_value: field.before, action });
          if (!sameValue(field.before, field.after) && field.before !== null && field.before !== undefined) conflicts.push({ conflict_id: this.conflictId(cell, field.field), item_id: itemId, field: field.field, source_value: field.after, database_value: field.before });
        }
      }
    }
    const dedupedIssues = [...new Map(issues.map((item) => [item.issue_id, item])).values()];
    return { token: crypto.randomBytes(18).toString('hex'), hash: crypto.createHash('sha256').update(buffer).digest('hex'), createdAt: Date.now(), targetYear, items, conflicts, issues: dedupedIssues, cells, errors,
      ...(trusted ? { trustedBackupFingerprint: trusted.fingerprint } : {}),
      ...(legacySync ? { blockingErrors: parsed.errors.filter((error) => !parsed.blocks.some((block) =>
        block.values.some((value) => value.validationErrors?.includes(error)))) } : {}), warnings };
  }

  private presentPreview(preview: CachedPreview) {
    return {
      preview_token: preview.token,
      summary: { total_cells: preview.cells.length, create_or_update: preview.items.filter((item) => item.action === 'CREATE' || item.action === 'UPDATE').length, conflicts: preview.conflicts.length, normalization_issues: preview.issues.length, errors: preview.errors.length },
      items: preview.items,
      conflicts: preview.conflicts,
      normalization_issues: preview.issues,
      errors: preview.errors,
      warnings: preview.warnings,
      can_confirm: preview.errors.length === 0 && preview.conflicts.length === 0 && preview.issues.length === 0,
    };
  }

  async previewLegacySync(buffer: Buffer, year: number, filter: { months?: number[]; targetClassCode?: string | null; targetExternalId?: string | null; targetTeacherCode?: string | null } = {}) {
    if (filter.months && (!Array.isArray(filter.months) || filter.months.some((month) => !Number.isInteger(month) || month < 1 || month > 12))) {
      throw new AppError(400, 'Tháng đồng bộ không hợp lệ');
    }
    if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new AppError(400, 'Năm đồng bộ không hợp lệ');
    const preview = await this.buildPreview(buffer, year, true);
    const blockingErrors = [...(preview.blockingErrors ?? preview.errors)];
    const labels: Record<SourceField, string> = { teacher_status: 'Điểm danh GV', teacher_note: 'Ghi chú GV', preparation_rating: 'Chuẩn bị', attitude_rating: 'Thái độ', homework_completed: 'BTVN', test_correct_answers: 'Điểm kiểm tra' };
    const statusLabel = (status: unknown) => ({ ATTENDED: '1', ABSENT_APPROVED_A: 'A', LEAVE_B: 'B', ABSENT_UNAPPROVED_C: 'C', TEACHER_ABSENT_D: 'D', TECH_ERROR_E: 'E' }[String(status)] || '(Trống)');
    const items: any[] = [];
    let filteredOutCount = 0;
    for (const cell of preview.cells) {
      if ((filter.targetClassCode && normalizeJlptText(filter.targetClassCode) !== normalizeJlptText(cell.block.classCode))
        || (filter.targetExternalId && filter.targetExternalId !== cell.externalId)
        || (filter.targetTeacherCode && normalizeJlptText(filter.targetTeacherCode) !== normalizeJlptText(cell.block.teacherCode))
        || (filter.months?.length && !filter.months.includes(Number(cell.mapping?.schedule?.date.slice(5, 7))))) {
        filteredOutCount += 1;
        continue;
      }
      const sourceContext = {
        sheet: cell.block.sheetName, row: cell.block.rowNumber, column: cell.value.session.column,
        class_code: cell.block.classCode, student_name: cell.block.studentName, external_id: cell.externalId,
        session_number: cell.sessionNumber, source_header: cell.value.session.sourceHeader, class_id: cell.classId,
        enrollment_class_id: cell.enrollmentClassId, class_session_id: cell.sessionId,
        date: cell.mapping?.schedule?.date, start_time: cell.mapping?.schedule?.startTime, end_time: cell.mapping?.schedule?.endTime,
        schedule_address: cell.mapping?.schedule?.address, raw_attendance: cell.value.rawAttendance,
        raw_note: cell.value.sourceCells?.teacher_note?.value ?? cell.value.sourceNote,
        source_note: cell.value.sourceNote,
        conversion: cell.value.ambiguousAbsence ? `${reviewAttendanceLabel(cell.value.rawAttendance)} → Chờ duyệt`
          : `${cell.value.rawAttendance || '(Trống)'} → ${statusLabel(cell.value.teacherStatus)}`,
      };
      for (const field of this.sourceFields(cell, 'ABSOLUTE_SYNC')) {
        const pending = field.field === 'teacher_status' && cell.value.ambiguousAbsence;
        const unchanged = !pending && sameValue(field.before, field.after);
        const action = pending ? 'CONFLICT' : unchanged ? 'UNCHANGED' : field.before == null ? 'CREATE' : 'UPDATE';
        const csStatus = cell.currentAttendance?.cs_status;
        const differsFromCs = field.field === 'teacher_status' && field.after != null && csStatus != null && field.after !== csStatus;
        const previewStatus = pending ? 'PENDING_REVIEW' : differsFromCs ? 'CONFLICT' : undefined;
        const sourceCell = cell.value.sourceCells?.[field.field];
        items.push({ itemKey: `${cell.classId}:${cell.enrollmentClassId}:${cell.sessionId}:${field.field}`,
          rowNumber: cell.block.rowNumber, externalId: cell.externalId || '', studentName: cell.block.studentName,
          classCode: cell.block.classCode, programType: 'JLPT', entityType: 'JlptLearningLog', action,
          defaultSelected: !unchanged, sourceContext: { ...sourceContext, value_row: sourceCell?.row },
          previewStatus,
          summaryText: `${cell.block.classCode} · ${cell.mapping?.schedule?.date} ${cell.mapping?.schedule?.startTime} · ${labels[field.field]}${field.field === 'teacher_status' ? ` · ${sourceContext.conversion}` : ''}`,
          fieldDiffs: [{ field: field.field, label: labels[field.field],
            sourceValue: sourceCell ? sourceCell.value : field.field === 'teacher_status' ? cell.value.rawAttendance : field.after,
            before: field.before, after: pending ? field.before : field.after }],
          warnings: pending ? ['Giữ trạng thái Web trong lúc chờ ADMIN/MANAGE duyệt A/C.']
            : differsFromCs ? [`Điểm danh giáo viên từ Sheet là ${statusLabel(field.after)}, khác điểm danh CVHT trên Web là ${statusLabel(csStatus)}.`] : [],
          errors: [],
          _payload: { cell, field, pending },
        });
      }
    }
    // Unsafe parser/identity errors cannot become null writes. Mapping errors omit only their targets.
    for (const [index, error] of blockingErrors.entries()) items.push({ itemKey: `error:global:${index}`, rowNumber: 0,
      externalId: '', studentName: '', classCode: null, programType: 'JLPT', entityType: 'JlptLearningLog', action: 'INVALID',
      defaultSelected: false, sourceContext: { blocking: true }, summaryText: error, fieldDiffs: [], warnings: [], errors: [error] });
    for (const error of (preview.items || []).filter((item) => item.action === 'ERROR')) {
      items.push({ itemKey: `error:${error.item_id}`, rowNumber: error.row_number, externalId: error.external_id || '',
        studentName: error.student_name, classCode: error.class_code, programType: 'JLPT', entityType: 'JlptLearningLog',
        action: 'INVALID', defaultSelected: false, sourceContext: { sheet: error.sheet_name, row: error.row_number,
          session_number: error.session_number, blocking: false }, summaryText: error.error, fieldDiffs: [], warnings: [], errors: [error.error] });
    }
    const keyCounts = new Map<string, number>();
    for (const item of items.filter((item) => item.action !== 'INVALID')) keyCounts.set(item.itemKey, (keyCounts.get(item.itemKey) || 0) + 1);
    for (const item of items) {
      if ((keyCounts.get(item.itemKey) || 0) > 1) {
        const error = 'Nhiều ô nguồn cùng trỏ tới một học viên/buổi/trường; loại toàn bộ đích trùng.';
        item.itemKey = `error:duplicate:${items.indexOf(item)}`;
        item.action = 'INVALID'; item.previewStatus = 'INVALID'; item.defaultSelected = false; item.errors = [error]; item.summaryText = error;
        item.sourceContext = { ...item.sourceContext, blocking: false }; delete item._payload;
      }
    }
    const fingerprint = crypto.createHash('sha256').update(JSON.stringify(items)).digest('hex');
    return { items, fingerprint, warnings: preview.warnings, errors: blockingErrors, mappingErrors: preview.errors, filteredOutCount,
      totalCells: preview.cells.length, unchangedCount: items.filter((item) => item.action === 'UNCHANGED').length };
  }

  async applyLegacySync(preview: Awaited<ReturnType<JlptWorkbookService['previewLegacySync']>>, selectedKeys: string[], actorId: number, runId: number,
    sourceSnapshot?: { source_config_id: number; source_config_fingerprint: string; source_sync_year: number; source_months?: number[] }) {
    if (preview.errors.length) throw new AppError(409, 'Nguồn NKHT còn lỗi; sửa nguồn rồi xem trước lại.');
    const selected = new Set(selectedKeys);
    const validKeys = new Set(preview.items.filter((item) => item.action !== 'INVALID').map((item) => item.itemKey));
    if (!selected.size || selectedKeys.some((key) => !validKeys.has(key))) throw new AppError(400, 'Danh sách chọn rỗng hoặc không hợp lệ');
    const result = await prisma.$transaction(async (tx) => {
      let updatedFields = 0;
      let taskCount = 0;
      let unchangedCount = 0;
      const downstream = new Map<number, AttendancePostCommitInput>();
      const validatedTargets = new Set<string>();
      for (const invalid of preview.items.filter((item) => item.action === 'INVALID')) {
        await tx.googleSheetSyncRunItem.create({ data: { run_id: runId, row_number: invalid.rowNumber || 0,
          external_id: invalid.externalId || '', student_name: invalid.studentName || '', class_code: invalid.classCode || null,
          entity_type: 'JlptLearningLog', action: 'INVALID', status: 'FAILED', summary_text: invalid.summaryText,
          error_message: invalid.errors.join('; '), field_diffs: jsonValue([]), after_snapshot: jsonValue(invalid.sourceContext || {}) } });
      }
      for (const item of preview.items) {
        const payload = item._payload as { cell: ResolvedCell; field: SourceFieldValue; pending: boolean } | undefined;
        if (!payload) continue;
        const { cell, field, pending } = payload;
        const chosen = selected.has(item.itemKey);
        // Check the selected field inside the write transaction, not only at preview time.
        if (chosen) {
          const targetKey = `${cell.enrollmentClassId}:${cell.sessionId}`;
          if (!validatedTargets.has(targetKey)) {
            const enrollmentClass = await tx.enrollmentClass.findUnique({ where: { id: cell.enrollmentClassId }, include: { enrollment: { include: { student: true } } } });
            const session = await tx.classSession.findUnique({ where: { id: cell.sessionId } });
            const existingAttendance = await tx.attendance.findUnique({ where: { enrollment_class_id_class_session_id: { enrollment_class_id: cell.enrollmentClassId, class_session_id: cell.sessionId } } });
            if (!enrollmentClass || enrollmentClass.class_id !== cell.classId || enrollmentClass.enrollment.student.deleted_at
              || enrollmentClass.enrollment.student.external_id !== cell.externalId
              || (enrollmentClass.status !== 'ACTIVE' && !(enrollmentClass.status === 'TRANSFERRED' && existingAttendance && !existingAttendance.deleted_at))
              || !session || session.class_id !== cell.classId || session.session_number !== cell.sessionNumber
              || session.session_date.toISOString().slice(0, 10) !== cell.mapping?.schedule?.date
              || session.start_time !== cell.mapping?.schedule?.startTime) {
              throw new AppError(409, 'Học viên hoặc lịch buổi đã đổi; vui lòng xem trước lại.');
            }
            validatedTargets.add(targetKey);
          }
          const current = field.field.startsWith('teacher_')
            ? await tx.attendance.findUnique({ where: { enrollment_class_id_class_session_id: { enrollment_class_id: cell.enrollmentClassId, class_session_id: cell.sessionId } } })
            : await tx.jlptLearningRecord.findUnique({ where: { enrollment_class_id_class_session_id: { enrollment_class_id: cell.enrollmentClassId, class_session_id: cell.sessionId } } });
          if (!sameValue((current as any)?.[field.field], field.before)) throw new AppError(409, 'Dữ liệu Web đã thay đổi; vui lòng xem trước lại.');
        }
        const rawNote = item.sourceContext.raw_note;
        const reviewNote = typeof rawNote === 'string' && /\[STATUS:/i.test(rawNote) ? rawNote : cell.value.sourceNote;
        const sourceFingerprint = crypto.createHash('sha256').update(JSON.stringify({ raw: cell.value.rawAttendance, note: reviewNote,
          classId: cell.classId, enrollmentClassId: cell.enrollmentClassId, sessionId: cell.sessionId })).digest('hex');
        let alreadyReviewed = false;
        if (chosen && pending) {
          const reviewed = await tx.jlptNormalizationTask.findFirst({ where: { class_id: cell.classId,
            enrollment_class_id: cell.enrollmentClassId, class_session_id: cell.sessionId, issue_type: 'AMBIGUOUS_ABSENCE',
            status: { in: ['RESOLVED', 'REJECTED'] } }, orderBy: { id: 'desc' } });
          const raw = reviewed?.raw_payload as any;
          const resolution = reviewed?.resolution as any;
          alreadyReviewed = raw?.source_fingerprint === sourceFingerprint
            && (reviewed?.status === 'REJECTED' || sameValue(resolution?.resolution_status, field.before));
        }
        const status = !chosen || pending || item.action === 'UNCHANGED' ? 'SKIPPED' : 'APPLIED';
        const history = await tx.googleSheetSyncRunItem.create({ data: {
          run_id: runId, row_number: item.rowNumber, external_id: item.externalId, student_name: item.studentName,
          class_code: item.classCode, entity_type: 'JlptLearningLog', entity_id: `${cell.enrollmentClassId}:${cell.sessionId}`,
          action: item.action === 'UNCHANGED' ? 'UPDATE' : item.action, status,
          summary_text: `${item.summaryText}${!chosen ? ' · Không chọn' : alreadyReviewed ? ' · Đã duyệt nguồn này' : ''}`,
          field_diffs: jsonValue(item.fieldDiffs), before_snapshot: jsonValue({ field: field.field, value: field.before }),
          after_snapshot: jsonValue({ ...item.sourceContext, field: field.field, value: chosen && !pending ? field.after : field.before }),
          warnings: jsonValue(item.warnings),
        } });
        if (!chosen) continue;
        if (pending) {
          if (!alreadyReviewed) {
            await this.upsertPendingTask(tx, { issueType: 'AMBIGUOUS_ABSENCE', syncRunItemId: history.id,
              classId: cell.classId, enrollmentClassId: cell.enrollmentClassId, classSessionId: cell.sessionId,
              rawPayload: { ...item.sourceContext, ...sourceSnapshot, source_fingerprint: sourceFingerprint, expected_teacher_status: field.before,
                expected_teacher_note: selected.has(`${cell.classId}:${cell.enrollmentClassId}:${cell.sessionId}:teacher_note`) ? cell.value.sourceNote : cell.currentAttendance?.teacher_note ?? null },
              sourceNote: cell.value.sourceNote });
            taskCount += 1;
          }
          continue;
        }
        if (field.field === 'teacher_status') {
          const obsolete = await tx.jlptNormalizationTask.findUnique({ where: { pending_key: `GOOGLE_SHEET_SYNC:AMBIGUOUS_ABSENCE:${cell.classId}:${cell.enrollmentClassId}:${cell.sessionId}` } });
          if (obsolete) {
            await tx.jlptNormalizationTask.update({ where: { id: obsolete.id }, data: { status: 'REJECTED', pending_key: null,
              resolution: jsonValue({ reason: 'Nguồn mới đã xác định trạng thái điểm danh', superseded: true }), resolved_by_id: actorId, resolved_at: new Date() } });
            await this.audit(tx, actorId, 'JLPT_NORMALIZATION_SUPERSEDED', 'JlptNormalizationTask', String(obsolete.id), obsolete, null);
          }
        }
        if (sameValue(field.before, field.after)) { unchangedCount += 1; continue; }
        const postCommit = await this.applyField(tx, cell, field.field, field.after, actorId, 'JLPT_GOOGLE_SHEET_SYNC');
        if (postCommit) this.collectPostCommit(downstream, postCommit);
        updatedFields += 1;
      }
      return { updatedFields, taskCount, unchangedCount, downstream: [...downstream.values()] };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 60000 });
    await this.runPostCommit(result.downstream);
    return { updatedFields: result.updatedFields, taskCount: result.taskCount, unchangedCount: result.unchangedCount };
  }

  private sourceFields(cell: ResolvedCell, mode: 'MANUAL' | 'ABSOLUTE_SYNC', resolvedStatus?: JlptAbsenceResolution) {
    const value = cell.value;
    const attendance = cell.currentAttendance;
    const record = cell.currentLearningRecord;
    const includeBlank = mode === 'ABSOLUTE_SYNC';
    return [
      { field: 'teacher_status' as const, before: attendance?.teacher_status ?? null, after: resolvedStatus ?? value.teacherStatus, populated: includeBlank || value.attendancePopulated },
      { field: 'teacher_note' as const, before: attendance?.teacher_note ?? null, after: value.sourceNote, populated: includeBlank || value.notePopulated },
      { field: 'preparation_rating' as const, before: record?.preparation_rating ?? null, after: value.preparationRating, populated: includeBlank || value.preparationPopulated },
      { field: 'attitude_rating' as const, before: record?.attitude_rating ?? null, after: value.attitudeRating, populated: includeBlank || value.attitudePopulated },
      { field: 'homework_completed' as const, before: record?.homework_completed ?? null, after: value.homeworkCompleted, populated: includeBlank || value.homeworkPopulated },
      { field: 'test_correct_answers' as const, before: record?.test_correct_answers ?? null, after: value.testCorrectAnswers, populated: includeBlank || value.testPopulated },
    ].filter((field) => field.populated);
  }

  private async applyField(
    tx: Prisma.TransactionClient,
    cell: ResolvedCell,
    field: SourceField,
    value: unknown,
    actorId: number,
    action: string,
  ): Promise<AttendancePostCommitInput | null> {
    if (field === 'teacher_status' || field === 'teacher_note') {
      const before = await tx.attendance.findUnique({ where: { enrollment_class_id_class_session_id: { enrollment_class_id: cell.enrollmentClassId, class_session_id: cell.sessionId } } });
      if (!before && value === null) return null;
      const teacherStatus = field === 'teacher_status' ? value as AttendanceStatus | null : before?.teacher_status ?? null;
      const teacherNote = field === 'teacher_note' ? value as string | null : before?.teacher_note ?? null;
      const csStatus = before?.cs_status ?? null;
      const state = deriveAttendanceReconciliationState(teacherStatus, csStatus);
      const finalStatus = state === ReconciliationState.MATCHED ? teacherStatus! : before?.status ?? teacherStatus ?? csStatus ?? AttendanceStatus.ATTENDED;
      const saved = await tx.attendance.upsert({
        where: { enrollment_class_id_class_session_id: { enrollment_class_id: cell.enrollmentClassId, class_session_id: cell.sessionId } },
        create: { enrollment_class_id: cell.enrollmentClassId, class_session_id: cell.sessionId, teacher_status: teacherStatus, teacher_note: teacherNote, teacher_raw_value: teacherStatus, teacher_user_id: actorId, teacher_submitted_at: new Date(), reconciliation_state: state, status: finalStatus, source: AttendanceSource.EXCEL_IMPORT, created_by_id: actorId },
        update: { teacher_status: teacherStatus, teacher_note: teacherNote, teacher_raw_value: teacherStatus, teacher_user_id: actorId, teacher_submitted_at: new Date(), reconciliation_state: state, status: finalStatus, resolved_by_id: null, resolved_at: null, resolution_note: null, deleted_at: null },
      });
      await this.audit(tx, actorId, action, 'Attendance', String(saved.id), before, saved);
      return {
        attendanceId: saved.id,
        reconciliationState: state,
        deliveryPolicy: 'NO_SEND',
        invalidatePendingDeliveries: field === 'teacher_status' && Boolean(before && before.teacher_status !== teacherStatus),
      };
    }
    const before = await tx.jlptLearningRecord.findUnique({ where: { enrollment_class_id_class_session_id: { enrollment_class_id: cell.enrollmentClassId, class_session_id: cell.sessionId } } });
    const data = { [field]: value, updated_by_id: actorId } as Prisma.JlptLearningRecordUncheckedUpdateInput;
    const saved = await tx.jlptLearningRecord.upsert({
      where: { enrollment_class_id_class_session_id: { enrollment_class_id: cell.enrollmentClassId, class_session_id: cell.sessionId } },
      create: { enrollment_class_id: cell.enrollmentClassId, class_session_id: cell.sessionId, [field]: value, created_by_id: actorId, updated_by_id: actorId } as Prisma.JlptLearningRecordUncheckedCreateInput,
      update: data,
    });
    await this.audit(tx, actorId, action, 'JlptLearningRecord', String(saved.id), before, saved);
    return null;
  }

  async exportWorkbook(year: number, teacherIds: number[], classIds: number[], actor: AuthUser) {
    this.assertExportRole(actor);
    if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new AppError(400, 'year không hợp lệ');
    if (teacherIds.length === 0 && classIds.length === 0) throw new AppError(400, 'Cần chọn ít nhất một giáo viên hoặc lớp');
    const accessible = await getAccessibleClassIds(actor);
    const scopedClassIds = accessible === null ? classIds : classIds.length ? classIds.filter((id) => accessible.includes(id)) : accessible;
    if (classIds.length && scopedClassIds.length !== classIds.length) throw new AppError(403, 'Một hoặc nhiều lớp nằm ngoài phạm vi export');
    const start = new Date(Date.UTC(year, 0, 1));
    const end = new Date(Date.UTC(year + 1, 0, 1));
    const classes = await prisma.class.findMany({
      where: {
        program_type: ProgramType.JLPT,
        ...(accessible === null ? (scopedClassIds.length ? { id: { in: scopedClassIds } } : {}) : { id: { in: scopedClassIds } }),
        ...(teacherIds.length ? { class_teachers: { some: { teacher_id: { in: teacherIds } } } } : {}),
        class_sessions: { some: { session_date: { gte: start, lt: end } } },
      },
      include: {
        class_teachers: { include: { teacher: true } },
        class_sessions: { where: { session_date: { gte: start, lt: end } }, orderBy: { session_number: 'asc' } },
        enrollment_classes: { include: { enrollment: { include: { student: true } }, attendance: true, jlpt_learning_records: true } },
      },
      orderBy: { class_code: 'asc' },
    });
    const warnings: string[] = [];
    const validClasses = classes.filter((cls) => {
      const level = String(cls.level || '').toUpperCase();
      if (['N2', 'N3', 'N4', 'N5'].includes(level)) return true;
      warnings.push(`Bỏ qua lớp ${cls.class_code || cls.class_name}: level không thuộc N2–N5.`);
      return false;
    });
    if (!validClasses.length) throw new AppError(400, 'Không có lớp JLPT level N2–N5 phù hợp để export');

    const workbook = new ExcelJS.Workbook();
    const info = workbook.addWorksheet('Info');
    info.addRow(['Mã học viên', 'Họ và tên', 'Mã lớp', 'Giáo viên', 'Level']);
    const schedule = workbook.addWorksheet('Lịch');
    schedule.addRow(['Mã lớp', 'Buổi', 'Ngày', 'Giờ bắt đầu', 'Loại', 'Tên buổi']);
    const setting = workbook.addWorksheet('Setting');
    setting.addRow(['Template', 'Export year', 'Generated at']);
    setting.addRow(['GLOBAL', year, new Date()]);
    for (const cls of validClasses) {
      for (const ec of cls.enrollment_classes) info.addRow([ec.enrollment.student.external_id, ec.enrollment.student.full_name, cls.class_code || cls.class_name, cls.class_teachers[0]?.teacher.name || null, cls.level]);
      for (const session of cls.class_sessions) schedule.addRow([cls.class_code || cls.class_name, session.session_number, session.session_date, session.start_time, session.session_type, session.session_title]);
    }
    for (const level of ['N2', 'N3', 'N4', 'N5']) {
      const levelClasses = validClasses.filter((cls) => String(cls.level).toUpperCase() === level);
      if (!levelClasses.length) continue;
      const maxSessions = Math.max(...levelClasses.map((cls) => Math.max(0, ...cls.class_sessions.map((item) => item.session_number))));
      const headers: unknown[] = ['Index', 'Mã giáo viên', 'Mã lớp', 'Họ và tên', 'Tiêu chí'];
      for (let number = 1; number <= maxSessions; number += 1) {
        const metadata = levelClasses.flatMap((cls) => cls.class_sessions).find((item) => item.session_number === number);
        headers.push(metadata?.session_type === 'TEST' ? metadata.session_title || `KT${number}` : `Buổi ${number}`);
      }
      const sheet = workbook.addWorksheet(`NKHT ${level}`);
      sheet.addRow(headers);
      for (const cls of levelClasses) {
        const sessions = new Map(cls.class_sessions.map((item) => [item.session_number, item]));
        for (const ec of cls.enrollment_classes) {
          const attendance = new Map(ec.attendance.map((item) => [item.class_session_id, item]));
          const records = new Map(ec.jlpt_learning_records.map((item) => [item.class_session_id, item]));
          const criteria: Array<[string, (sessionId: number) => unknown]> = [
            ['Chuyên cần', (id) => exportAttendanceValue(attendance.get(id)?.teacher_status)],
            ['Chuẩn bị bài ở nhà', (id) => records.get(id)?.preparation_rating ?? null],
            ['Thái độ học tập trong lớp', (id) => records.get(id)?.attitude_rating ?? null],
            ['Điểm bài tập về nhà', (id) => { const value = records.get(id)?.homework_completed; return value === null || value === undefined ? null : value ? 'Có' : 'Không'; }],
            ['Điểm kiểm tra', (id) => records.get(id)?.test_correct_answers ?? null],
            ['Ghi chú', (id) => exportNoteValue(attendance.get(id)?.teacher_status, attendance.get(id)?.teacher_note)],
          ];
          criteria.forEach(([label, read], index) => {
            const row: unknown[] = [null, index === 0 ? cls.class_teachers[0]?.teacher.code || null : null, index === 0 ? cls.class_code || cls.class_name : null, index === 0 ? ec.enrollment.student.full_name : null, label];
            for (let number = 1; number <= maxSessions; number += 1) row.push(sessions.get(number) ? read(sessions.get(number)!.id) : null);
            sheet.addRow(row);
          });
        }
      }
      sheet.views = [{ state: 'frozen', xSplit: 5, ySplit: 1 }];
    }
    return { buffer: Buffer.from(await workbook.xlsx.writeBuffer()), warnings };
  }

  async listTasks(actor: AuthUser, filters: { page?: number; pageSize?: number; status?: string; issueType?: string; runId?: number; classId?: number }) {
    if (!actor.roles.some((role) => role === 'ADMIN' || role === 'MANAGE')) throw new AppError(403, 'Cần quyền ADMIN hoặc MANAGE');
    const statuses = ['PENDING', 'RESOLVED', 'REJECTED'];
    const issueTypes = ['AMBIGUOUS_ABSENCE', 'SESSION_HEADER_MISMATCH'];
    if (filters.status && !statuses.includes(filters.status)) throw new AppError(400, 'status hàng chờ không hợp lệ');
    if (filters.issueType && !issueTypes.includes(filters.issueType)) throw new AppError(400, 'issue_type hàng chờ không hợp lệ');
    const accessible = await getAccessibleClassIds(actor);
    if (filters.classId && accessible !== null && !accessible.includes(filters.classId)) {
      throw new AppError(403, 'Lớp nằm ngoài phạm vi quản lý');
    }
    const page = Math.max(1, filters.page || 1);
    const pageSize = Math.min(100, Math.max(1, filters.pageSize || 25));
    const classScope = filters.classId
      ? { class_id: filters.classId }
      : accessible === null
        ? {}
        : { class_id: { in: accessible } };
    const where: Prisma.JlptNormalizationTaskWhereInput = {
      ...(filters.status ? { status: filters.status as any } : {}),
      ...(filters.issueType ? { issue_type: filters.issueType as any } : {}),
      ...(filters.runId ? { sync_run_item: { run_id: filters.runId } } : {}),
      ...classScope,
    };
    const [items, total] = await prisma.$transaction([
      prisma.jlptNormalizationTask.findMany({ where, orderBy: { created_at: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
      prisma.jlptNormalizationTask.count({ where }),
    ]);
    return { items: items.map((task) => ({ ...task, review_token: this.reviewToken(task) })), page, pageSize, total, totalPages: Math.ceil(total / pageSize) };
  }

  async resolveTask(taskId: number, input: { review_token?: string; resolution_status?: JlptAbsenceResolution; session_type?: 'LESSON' | 'TEST'; session_title?: string | null; note?: string | null }, actor: AuthUser) {
    await this.assertTaskScope(taskId, actor);
    if (input.resolution_status && !['ABSENT_APPROVED_A', 'ABSENT_UNAPPROVED_C'].includes(input.resolution_status)) {
      throw new AppError(400, 'Trạng thái nghỉ không hợp lệ');
    }
    // Network/file I/O stays outside the write transaction. Recheck the task token inside it.
    const reviewTask = await prisma.jlptNormalizationTask.findUnique({ where: { id: taskId } });
    if (!reviewTask) throw new AppError(404, 'Không tìm thấy hàng chờ chuẩn hóa');
    this.assertReviewToken(reviewTask, input.review_token);
    if ((reviewTask.raw_payload as any)?.source_config_id) {
      const { SheetSyncService } = await import('./sheet-sync.service');
      await new SheetSyncService().validateJlptReviewSource(reviewTask.raw_payload as Record<string, unknown>);
    }
    const transactionResult = await prisma.$transaction(async (tx) => {
      const task = await tx.jlptNormalizationTask.findUnique({ where: { id: taskId } });
      if (!task) throw new AppError(404, 'Không tìm thấy hàng chờ chuẩn hóa');
      if (task.status !== 'PENDING') throw new AppError(409, 'Hàng chờ không còn ở trạng thái PENDING');
      this.assertReviewToken(task, input.review_token);
      const downstream = new Map<number, AttendancePostCommitInput>();
      if (task.issue_type === 'AMBIGUOUS_ABSENCE') {
        if (!input.resolution_status || !task.enrollment_class_id || !task.class_session_id) throw new AppError(400, 'Cần chọn trạng thái nghỉ hợp lệ');
        const attendance = await tx.attendance.findUnique({ where: { enrollment_class_id_class_session_id: { enrollment_class_id: task.enrollment_class_id, class_session_id: task.class_session_id } } });
        const provenance = task.raw_payload as Record<string, unknown> | null;
        if (provenance?.source_fingerprint) {
          const ec = await tx.enrollmentClass.findUnique({ where: { id: task.enrollment_class_id }, include: { enrollment: { include: { student: true } } } });
          const session = await tx.classSession.findUnique({ where: { id: task.class_session_id } });
          if (!ec || ec.class_id !== task.class_id || ec.enrollment.student.deleted_at
            || ec.enrollment.student.external_id !== provenance.external_id
            || (ec.status !== 'ACTIVE' && !(ec.status === 'TRANSFERRED' && attendance && !attendance.deleted_at))
            || !session || session.class_id !== task.class_id || session.session_number !== provenance.session_number
            || session.session_date.toISOString().slice(0, 10) !== provenance.date || session.start_time !== provenance.start_time) {
            throw new AppError(409, 'Học viên/lịch buổi đã đổi sau khi tạo Chờ duyệt; đồng bộ lại trước khi duyệt.');
          }
        }
        if (provenance && Object.prototype.hasOwnProperty.call(provenance, 'expected_teacher_status')
          && !sameValue(attendance?.teacher_status, provenance.expected_teacher_status)) {
          throw new AppError(409, 'Trạng thái Web đã đổi sau khi tạo Chờ duyệt; đồng bộ/kiểm tra lại trước khi duyệt.');
        }
        if (provenance && Object.prototype.hasOwnProperty.call(provenance, 'expected_teacher_note')
          && !sameValue(attendance?.teacher_note, provenance.expected_teacher_note)) throw new AppError(409, 'Ghi chú Web đã đổi; kiểm tra lại trước khi duyệt.');
        const cell = { enrollmentClassId: task.enrollment_class_id, sessionId: task.class_session_id, currentAttendance: attendance } as ResolvedCell;
        const statusPostCommit = await this.applyField(tx, cell, 'teacher_status', input.resolution_status, actor.id, 'JLPT_NORMALIZATION_RESOLVED');
        if (statusPostCommit) this.collectPostCommit(downstream, statusPostCommit);
        const notePostCommit = await this.applyField(tx, cell, 'teacher_note', input.note ?? task.source_note ?? null, actor.id, 'JLPT_NORMALIZATION_RESOLVED');
        if (notePostCommit) this.collectPostCommit(downstream, notePostCommit);
      } else {
        if (!input.session_type || !task.class_session_id) throw new AppError(400, 'Cần loại buổi để xử lý header lệch');
        const before = await tx.classSession.findUnique({ where: { id: task.class_session_id } });
        if (!before) throw new AppError(409, 'ClassSession đích không còn tồn tại');
        const title = input.session_type === 'TEST' ? input.session_title?.trim() || null : null;
        if (input.session_type === 'TEST' && !title) throw new AppError(400, 'Buổi TEST bắt buộc có tên');
        if (title) {
          const duplicate = await tx.classSession.findFirst({
            where: { class_id: before.class_id, session_type: 'TEST', session_title: title, id: { not: before.id } },
            select: { id: true },
          });
          if (duplicate) throw new AppError(409, 'Tên buổi TEST không được trùng trong lớp');
        }
        const after = await tx.classSession.update({ where: { id: before.id }, data: { session_type: input.session_type, session_title: title } });
        await this.audit(tx, actor.id, 'JLPT_SESSION_HEADER_NORMALIZED', 'ClassSession', String(before.id), before, after);
      }
      const updated = await tx.jlptNormalizationTask.update({ where: { id: taskId }, data: { status: 'RESOLVED', pending_key: null, resolution: jsonValue(input), resolved_by_id: actor.id, resolved_at: new Date() } });
      if (task.issue_type === 'AMBIGUOUS_ABSENCE' && task.sync_run_item_id) {
        await tx.googleSheetSyncRunItem.update({ where: { id: task.sync_run_item_id }, data: {
          status: 'APPLIED', summary_text: `${reviewAttendanceLabel((task.raw_payload as any)?.raw_attendance)} → Chờ duyệt → ${input.resolution_status === 'ABSENT_APPROVED_A' ? 'A' : 'C'} · Duyệt bởi #${actor.id}`,
          field_diffs: jsonValue([{ field: 'teacher_status', label: 'Điểm danh GV', before: (task.raw_payload as any)?.expected_teacher_status ?? null, after: input.resolution_status }]),
          after_snapshot: jsonValue({ ...(task.raw_payload as object || {}), resolved_status: input.resolution_status, resolved_by: actor.id, resolved_at: new Date().toISOString() }),
        } });
      }
      await this.audit(tx, actor.id, 'JLPT_NORMALIZATION_TASK_RESOLVED', 'JlptNormalizationTask', String(taskId), task, updated);
      return { updated, downstream: [...downstream.values()] };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    await this.runPostCommit(transactionResult.downstream);
    return transactionResult.updated;
  }

  async rejectTask(taskId: number, reason: string, actor: AuthUser, reviewToken?: string) {
    await this.assertTaskScope(taskId, actor);
    if (!reason.trim()) throw new AppError(400, 'Lý do từ chối là bắt buộc');
    return prisma.$transaction(async (tx) => {
      const task = await tx.jlptNormalizationTask.findUnique({ where: { id: taskId } });
      if (!task) throw new AppError(404, 'Không tìm thấy hàng chờ chuẩn hóa');
      if (task.status !== 'PENDING') throw new AppError(409, 'Hàng chờ không còn ở trạng thái PENDING');
      this.assertReviewToken(task, reviewToken);
      const updated = await tx.jlptNormalizationTask.update({ where: { id: taskId }, data: { status: 'REJECTED', pending_key: null, resolution: jsonValue({ reason: reason.trim() }), resolved_by_id: actor.id, resolved_at: new Date() } });
      if (task.sync_run_item_id && (task.raw_payload as any)?.source_fingerprint) {
        await tx.googleSheetSyncRunItem.update({ where: { id: task.sync_run_item_id }, data: {
          summary_text: `${reviewAttendanceLabel((task.raw_payload as any)?.raw_attendance)} → Từ chối bởi #${actor.id}: ${reason.trim()}`,
          after_snapshot: jsonValue({ ...(task.raw_payload as object), rejected_by: actor.id, rejection_reason: reason.trim() }),
        } });
      }
      await this.audit(tx, actor.id, 'JLPT_NORMALIZATION_TASK_REJECTED', 'JlptNormalizationTask', String(taskId), task, updated);
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async syncAbsolute(buffer: Buffer, targetYear: number, actorId: number, syncRunItemId?: number) {
    const preview = await this.buildPreview(buffer, targetYear);
    if (preview.errors.length) throw new AppError(409, preview.errors.join('; '));
    const transactionResult = await prisma.$transaction(async (tx) => {
      let updatedFields = 0;
      let taskCount = 0;
      const downstream = new Map<number, AttendancePostCommitInput>();
      for (const cell of preview.cells) {
        const ambiguous = preview.issues.find((item) => item.issue_type === 'AMBIGUOUS_ABSENCE' && item.enrollment_class_id === cell.enrollmentClassId && item.class_session_id === cell.sessionId);
        for (const field of this.sourceFields(cell, 'ABSOLUTE_SYNC')) {
          if (field.field === 'teacher_status' && ambiguous) continue;
          if (sameValue(field.before, field.after)) continue;
          const postCommit = await this.applyField(tx, cell, field.field, field.after, actorId, 'JLPT_GOOGLE_SHEET_SYNC');
          if (postCommit) this.collectPostCommit(downstream, postCommit);
          updatedFields += 1;
        }
        if (ambiguous) {
          const taskCreated = await this.upsertPendingTask(tx, {
            issueType: 'AMBIGUOUS_ABSENCE',
            syncRunItemId,
            classId: cell.classId,
            enrollmentClassId: cell.enrollmentClassId,
            classSessionId: cell.sessionId,
            rawPayload: { raw_attendance: cell.value.rawAttendance, sheet: cell.block.sheetName, row: cell.block.rowNumber },
            sourceNote: cell.value.sourceNote,
          });
          if (taskCreated) taskCount += 1;
        }
      }
      for (const issue of preview.issues.filter((item) => item.issue_type === 'SESSION_HEADER_MISMATCH')) {
        const taskCreated = await this.upsertPendingTask(tx, {
          issueType: 'SESSION_HEADER_MISMATCH',
          syncRunItemId,
          classId: issue.class_id,
          classSessionId: issue.class_session_id,
          rawPayload: { source_header: issue.source_header, session_number: issue.session_number },
          proposedMetadata: issue.proposed_metadata,
        });
        if (taskCreated) taskCount += 1;
      }
      return { result: { updatedFields, taskCount, totalCells: preview.cells.length }, downstream: [...downstream.values()] };
    });
    await this.runPostCommit(transactionResult.downstream);
    return transactionResult.result;
  }

  private async upsertPendingTask(
    tx: Prisma.TransactionClient,
    input: {
      issueType: 'AMBIGUOUS_ABSENCE' | 'SESSION_HEADER_MISMATCH';
      syncRunItemId?: number;
      classId?: number;
      enrollmentClassId?: number;
      classSessionId?: number;
      rawPayload: unknown;
      sourceNote?: string | null;
      proposedMetadata?: unknown;
    },
  ) {
    const pendingKey = [
      'GOOGLE_SHEET_SYNC',
      input.issueType,
      input.classId ?? 0,
      input.enrollmentClassId ?? 0,
      input.classSessionId ?? 0,
    ].join(':');
    const identity = {
      source_type: 'GOOGLE_SHEET_SYNC' as const,
      issue_type: input.issueType,
      status: 'PENDING' as const,
      pending_key: pendingKey,
      class_id: input.classId ?? null,
      enrollment_class_id: input.enrollmentClassId ?? null,
      class_session_id: input.classSessionId ?? null,
    };
    const existing = await tx.jlptNormalizationTask.findUnique({ where: { pending_key: pendingKey }, select: { id: true } });
    const data = {
      sync_run_item_id: input.syncRunItemId,
      raw_payload: jsonValue(input.rawPayload),
      source_note: input.sourceNote ?? null,
      proposed_metadata: input.proposedMetadata === undefined ? Prisma.DbNull : jsonValue(input.proposedMetadata),
    };
    if (existing) {
      await tx.jlptNormalizationTask.update({ where: { id: existing.id }, data });
      return false;
    }
    try {
      await tx.jlptNormalizationTask.create({ data: { ...identity, ...data } });
      return true;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const concurrent = await tx.jlptNormalizationTask.findUnique({ where: { pending_key: pendingKey }, select: { id: true } });
        if (concurrent) {
          await tx.jlptNormalizationTask.update({ where: { id: concurrent.id }, data });
          return false;
        }
      }
      throw error;
    }
  }

  private collectPostCommit(entries: Map<number, AttendancePostCommitInput>, entry: AttendancePostCommitInput) {
    const existing = entries.get(entry.attendanceId);
    entries.set(entry.attendanceId, {
      ...existing,
      ...entry,
      invalidatePendingDeliveries: existing?.invalidatePendingDeliveries === true || entry.invalidatePendingDeliveries === true,
    });
  }

  private async runPostCommit(entries: AttendancePostCommitInput[]) {
    for (const entry of entries) await runAttendancePostCommit(entry);
  }

  private async assertTaskScope(taskId: number, actor: AuthUser) {
    if (!actor.roles.some((role) => role === 'ADMIN' || role === 'MANAGE')) throw new AppError(403, 'Cần quyền ADMIN hoặc MANAGE');
    const task = await prisma.jlptNormalizationTask.findUnique({ where: { id: taskId }, select: { class_id: true } });
    if (!task) throw new AppError(404, 'Không tìm thấy hàng chờ chuẩn hóa');
    if (actor.roles.includes('ADMIN')) return;
    const accessible = await getAccessibleClassIds(actor);
    if (task.class_id === null || accessible === null || !accessible.includes(task.class_id)) throw new AppError(403, 'Hàng chờ nằm ngoài phạm vi quản lý');
  }

  private reviewToken(task: any): string {
    return crypto.createHash('sha256').update(JSON.stringify({ id: task.id, status: task.status, raw: task.raw_payload, note: task.source_note, updated: task.updated_at })).digest('hex');
  }

  private assertReviewToken(task: any, token?: string) {
    if ((task.raw_payload as any)?.source_fingerprint && token !== this.reviewToken(task)) {
      throw new AppError(409, 'Mục chờ duyệt đã thay đổi; tải lại lịch sử trước khi quyết định.');
    }
  }

  private conflictId(cell: ResolvedCell, field: SourceField) { return `conflict:${cell.classId}:${cell.enrollmentClassId}:${cell.sessionId}:${field}`; }
  private cleanupCache() { const now = Date.now(); for (const [key, value] of previewCache) if (now - value.createdAt > CACHE_TTL_MS) previewCache.delete(key); }
  private audit(tx: Prisma.TransactionClient, actorId: number, action: string, entityType: string, entityId: string, before: unknown, after: unknown) {
    return tx.auditLog.create({ data: { user_id: actorId, action, entity_type: entityType, entity_id: entityId, before_data: before === null ? Prisma.DbNull : jsonValue(before), after_data: after === null ? Prisma.DbNull : jsonValue(after) } });
  }
}
