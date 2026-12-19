import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { isDeepStrictEqual } from 'node:util';
import ExcelJS from 'exceljs';
import cron from 'node-cron';
import type { GoogleSheetSyncConfig } from '@prisma/client';
import {
  AttendanceSource,
  AttendanceSourceType,
  AttendanceStatus,
  ClassSessionStatus,
  EnrollmentClassStatus,
  EnrollmentStatus,
  ImportBatchStatus,
  ImportType,
  Prisma,
  ReconciliationState,
} from '@prisma/client';
import { prisma } from '../../prisma/client';
import { LEGACY_CLASS_SCALAR_SELECT, LEGACY_CLASS_SESSION_SCALAR_SELECT } from '../../shared/prisma-legacy-selects';
import { createLogger } from '../../shared/logger/logger';
import { AppError } from '../../middlewares/error.middleware';
import { encrypt, decrypt } from '../../shared/crypto/aes-gcm';
import { attendanceStatusLabel } from '../attendance/attendance.utils';
import { findEffectiveAssignment, type TeacherAssignmentWindow } from '../attendance/teacher-assignment';
import {
  DiscoveredStudyReportLink,
  JlptChuyenCanReportRow,
  NormalizedSheetRow,
  ParsedStudentAttendanceRow,
  loadOptimizedWorkbook,
  mapClassModelType,
  normalizeActiveState,
  parseCskhAttendanceSheet,
  parseJlptSheetRows,
  parseJlptStudyReportWorkbook,
  parseKaiwaSheetRows,
  parseKaiwaStudyReportWorkbook,
  parseTeacherAttendanceSheet,
} from './sheet-sync.parser';
import { JlptWorkbookService } from './jlpt-workbook.service';
import { getJlptCareChanges, jlptCareSnapshotMatches, JLPT_CARE_ENROLLMENT_INCLUDE,
  matchJlptCareEnrollment, restoreJlptCareSnapshot, writeJlptCareEnrollmentFields } from './jlpt-care-sync';
import type { JlptCareEnrollment, JlptCareSnapshot } from './jlpt-care-sync';
import {
  indexStudentMasterClasses,
  indexStudentMasterTeachers,
  isStudentMasterKey,
  loadStudentMasterTeachers,
  matchStudentMasterEnrollment,
  normalizeMasterIdentity,
  STUDENT_MASTER_KEY_PREFIXES,
  studentMasterIdentityError,
  studentMasterKey,
} from './student-master-sync';
import {
  isStudentMasterRollbackItem,
  masterFieldChanged,
  masterFields,
  removeUnusedMasterArtifacts,
  studentMasterSnapshotChanged,
  undoStudentMasterItem,
  type MasterArtifacts,
} from './student-master-rollback';
import { getStudentSyncPreviewSource } from './student-sync-preview-source';
import { cleanJlptClassCode } from '../students/jlpt-attendance-report.util';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { resolveActivityDateRange, vietnamTodayBounds } from '../activity-logs/activity-time';
import {
  backfillKaiwaStudyReportSources,
  createKaiwaStudyReportSource,
  kaiwaStudyReportSourceCode,
  kaiwaStudyReportStudentId,
  KAIWA_STUDY_REPORT_SHEET,
} from './kaiwa-study-report-source';
import {
  ensureTeacherAttendanceSources, isTeacherAttendanceSource, teacherAttendanceProfileSelect,
  teacherAttendanceSourceIdentity, teacherTeachesProgram,
} from './teacher-attendance-source';

const log = createLogger('SheetSyncService');
const teacherAssignmentWindowSelect = { active: true, start_date: true, end_date: true } as const;

export type SyncFlowType =
  | 'STUDENT_MASTER'
  | 'JLPT_CARE'
  | 'CSKH_ATTENDANCE'
  | 'TEACHER_ATTENDANCE'
  | 'STUDY_REPORT'
  | 'JLPT_LEARNING_LOG';

export type SyncSourceType = 'GOOGLE_SHEET' | 'LOCAL_FILE';

export function isJlptTeacherSyncFlow(flowType: unknown, programType: unknown): boolean {
  const flow = String(flowType || '').toUpperCase();
  return flow === 'JLPT_LEARNING_LOG' ||
    (flow === 'TEACHER_ATTENDANCE' && String(programType || '').toUpperCase() === 'JLPT');
}

export interface SyncFilterConfig {
  sourceStatuses?: string[];
  activeStates?: string[];
  enrollmentStatuses?: string[];
  months?: number[];
  masterStatuses?: string[];
  startYearFrom?: number | null;
  startYearTo?: number | null;
}

const KAIWA_MASTER_STATUSES = ['Đang học', 'Chờ lớp', 'Bảo lưu', 'Kết thúc', 'Sắp học', 'Chưa học'];
const JLPT_MASTER_STATUSES = ['Active', 'Deactive'];

function masterStatusKey(value: string, program: string): string {
  return (program === 'JLPT' ? normalizeActiveState(value) || value : value).trim().toLowerCase();
}

function studentMasterFilter(filter: SyncFilterConfig, program: string) {
  const { masterStatuses, startYearFrom, startYearTo } = filter;
  for (const year of [startYearFrom, startYearTo]) {
    if (year != null && (!Number.isInteger(year) || year < 1900 || year > 9999)) {
      throw new AppError(400, 'Năm bắt đầu học phải là số nguyên từ 1900 đến 9999.');
    }
  }
  if (startYearFrom != null && startYearTo != null && startYearFrom > startYearTo) {
    throw new AppError(400, 'Từ năm bắt đầu học phải nhỏ hơn hoặc bằng Đến năm.');
  }
  const options = program === 'JLPT' ? JLPT_MASTER_STATUSES : KAIWA_MASTER_STATUSES;
  if (masterStatuses !== undefined && (!Array.isArray(masterStatuses) || masterStatuses.some(value =>
    typeof value !== 'string' || !options.some(option => masterStatusKey(option, program) === masterStatusKey(value, program)),
  ))) throw new AppError(400, 'Trạng thái không hợp lệ cho chương trình của nguồn.');

  // Older sources stored program-specific filters under different keys.
  const legacy = program === 'JLPT' ? filter.activeStates : filter.enrollmentStatuses;
  const statusKey = (value: string) => {
    const key = masterStatusKey(value, program);
    return program === 'KAIWA' && masterStatuses === undefined && key === 'tạm nghỉ' ? 'bảo lưu' : key;
  };
  const statuses = new Set((masterStatuses ?? (Array.isArray(legacy) ? legacy : []))
    .filter(value => typeof value === 'string').map(statusKey));
  return (row: NormalizedSheetRow) => {
    const sourceStatus = (program === 'JLPT' ? row.activeState : row.rawStatusText) || '';
    if (statuses.size && !statuses.has(statusKey(sourceStatus))) return false;
    if (startYearFrom == null && startYearTo == null) return true;
    const year = row.startDate ? Number(row.startDate.slice(0, 4)) : NaN;
    return Number.isInteger(year) && year >= (startYearFrom ?? 1900) && year <= (startYearTo ?? 9999);
  };
}

export interface SheetSyncFieldDiff {
  field: string;
  label: string;
  fieldLabel?: string;
  before: any;
  after: any;
  sourceValue?: unknown;
  sourceCell?: { sheet: string; address: string; header: string };
}

export interface SheetSyncPreviewItem {
  itemKey: string;
  rowNumber: number;
  externalId: string;
  studentName: string;
  fullName?: string;
  classCode: string | null;
  programType: string;
  entityType: 'StudentEnrollment' | 'Attendance' | 'StudyReport' | 'JlptLearningLog';
  sourceContext?: Record<string, unknown>;
  action: 'CREATE' | 'UPDATE' | 'CONFLICT' | 'INVALID' | 'UNCHANGED';
  classification?: 'CREATE' | 'UPDATE' | 'CONFLICT' | 'INVALID' | 'UNCHANGED';
  previewStatus?: 'MATCHED' | 'PENDING_REVIEW' | 'CONFLICT' | 'INVALID';
  selectable?: boolean;
  defaultSelected: boolean;
  summaryText: string;
  fieldDiffs: SheetSyncFieldDiff[];
  warnings: string[];
  errors: string[];
  /** Internal payload used when committing */
  _payload?: any;
}

export interface SheetSyncPreviewResponse {
  previewToken: string;
  config: any;
  appliedFilter?: {
    syncYear: number | null;
    filterConfig: SyncFilterConfig;
  };
  sheetName: string;
  syncYear: number | null;
  filterConfig: SyncFilterConfig;
  warnings: string[];
  summary: {
    totalRowsScanned: number;
    FilteredOutCount: number;
    filteredOutCount: number;
    createCount: number;
    updateCount: number;
    conflictCount: number;
    pendingReviewCount: number;
    invalidCount: number;
    unchangedCount: number;
  };
  items: SheetSyncPreviewItem[];
}

export interface SheetSyncResult {
  runId?: number;
  code: string;
  programType: string;
  flowType?: string;
  skipped: boolean;
  reason?: string;
  totalRows: number;
  unchangedRows: number;
  createdCount: number;
  updatedCount: number;
  conflictCount?: number;
  failedCount: number;
  byCvht: Record<string, number>;
  syncedAt: string;
  durationMs?: number;
  triggerType?: 'MANUAL' | 'AUTO';
  mode?: 'DELTA' | 'FULL';
}

export interface SheetSyncHistoryItem {
  id: number;
  runId: number;
  configId?: number;
  code: string;
  name: string;
  flowType: string;
  programType: string;
  status: 'SUCCESS' | 'PARTIAL_FAILED' | 'FAILED' | 'ROLLED_BACK' | 'PARTIAL_ROLLED_BACK';
  triggerType: 'MANUAL' | 'AUTO';
  mode: 'DELTA' | 'FULL';
  syncYear?: number | null;
  skipped: boolean;
  reason?: string | null;
  totalRows: number;
  unchangedRows: number;
  createdCount: number;
  updatedCount: number;
  conflictCount: number;
  failedCount: number;
  rolledBackCount: number;
  byCvht: Record<string, number>;
  durationMs: number;
  durationSec: number;
  syncedAt: string;
  createdAt: string;
  completedAt?: string | null;
  rolledBackAt?: string | null;
  error: string | null;
}

export interface CreateSyncConfigDTO {
  code?: string;
  name: string;
  flow_type?: SyncFlowType;
  program_type: 'JLPT' | 'KAIWA';
  source_type?: SyncSourceType;
  spreadsheet_url?: string | null;
  local_file_path?: string | null;
  sheet_name?: string;
  setting_sheet_name?: string | null;
  header_row?: number;
  sync_year?: number | null;
  filter_config?: SyncFilterConfig | null;
  target_student_external_id?: string | null;
  target_student_name?: string | null;
  target_class_code?: string | null;
  target_teacher_code?: string | null;
  cvht_mapping?: Record<string, number>;
  default_cs_id?: number | null;
  sync_interval_minutes?: number;
  enabled?: boolean;
}

export interface UpdateSyncConfigDTO {
  name?: string;
  flow_type?: SyncFlowType;
  program_type?: 'JLPT' | 'KAIWA';
  source_type?: SyncSourceType;
  spreadsheet_url?: string | null;
  local_file_path?: string | null;
  sheet_name?: string;
  setting_sheet_name?: string | null;
  header_row?: number;
  sync_year?: number | null;
  filter_config?: SyncFilterConfig | null;
  target_student_external_id?: string | null;
  target_student_name?: string | null;
  target_class_code?: string | null;
  target_teacher_code?: string | null;
  cvht_mapping?: Record<string, number>;
  default_cs_id?: number | null;
  sync_interval_minutes?: number;
  enabled?: boolean;
}

export interface BulkLinksDTO {
  mode: 'VALIDATE_ONLY' | 'CREATE';
  flow_type: SyncFlowType;
  program_type: 'JLPT' | 'KAIWA';
  sync_year?: number | null;
  enabled?: boolean;
  sync_interval_minutes?: number;
  raw_text?: string;
  items?: Array<{
    url: string;
    name?: string;
    sheet_name?: string;
    target_student_external_id?: string;
    target_student_name?: string;
    target_class_code?: string;
    target_teacher_code?: string;
  }>;
}

export interface ServiceAccountInfo {
  configured: boolean;
  clientEmail: string | null;
  projectId: string | null;
  source: 'DB' | 'ENV_FILE' | 'ENV_VARS' | 'NONE';
}

interface ParsedServiceAccountKey {
  client_email: string;
  private_key: string;
  project_id?: string;
  token_uri?: string;
}

interface CachedPreviewSession {
  previewToken: string;
  configId: number;
  configCode: string;
  createdAtMs: number;
  syncYear: number | null;
  filterConfig: SyncFilterConfig;
  sheetName: string;
  fileHash: string;
  sourceLabel: string;
  totalRowsScanned: number;
  filteredOutCount: number;
  unchangedCount: number;
  warnings: string[];
  items: SheetSyncPreviewItem[];
  discoveredReportLinks: DiscoveredStudyReportLink[];
  actorId?: number;
  configFingerprint?: string;
  jlptPreview?: Awaited<ReturnType<JlptWorkbookService['previewLegacySync']>>;
}

const SERVICE_ACCOUNT_SETTING_KEY = 'GOOGLE_SERVICE_ACCOUNT_JSON';
const SYNC_SOURCE_TYPES_SETTING_KEY = 'SHEET_SYNC_SOURCE_TYPES';
const scheduleActorKey = (configId: number) => `SHEET_SYNC_SCHEDULE_ACTOR_${configId}`;
const LEGACY_KAIWA_CARE_NAME = 'Báo cáo & Chăm sóc Kaiwa (1.Chăm sóc)';
const LEGACY_TEACHER_SAMPLE_CODES = new Set(['KAIWA_TEACHER_ATTENDANCE', 'JLPT_TEACHER_ATTENDANCE']);
const KAIWA_CVHT_SOURCE_CODES = [
  ['CVHT01', 'KAIWA_CARE', 'KAIWA_CSKH_ATTENDANCE'],
  ['CVHT02', 'KAIWA_CARE_CVHT02', 'KAIWA_CSKH_ATTENDANCE_CVHT02'],
  ['CVHT03', 'KAIWA_CARE_CVHT03', 'KAIWA_CSKH_ATTENDANCE_CVHT03'],
] as const;

export function getKaiwaCvhtSource(code: string) {
  const upperCode = code.toUpperCase();
  const match = KAIWA_CVHT_SOURCE_CODES.find(([, care, attendance]) => upperCode === care || upperCode === attendance);
  if (!match) return undefined;
  const care = upperCode === match[1];
  return { staffCode: match[0], care, sheetName: care ? '1.Chăm sóc' : '3.Chấm buổi',
    flowType: care ? 'STUDENT_MASTER' : 'CSKH_ATTENDANCE' };
}
const PREVIEW_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const previewCache = new Map<string, CachedPreviewSession>();

let cachedAccessToken: { token: string; expiresAtMs: number; clientEmail: string } | null = null;
let schemaEnsured = false;

export const ENROLLMENT_STATUS_VN_MAP: Record<EnrollmentStatus, string> = {
  [EnrollmentStatus.STUDYING]: 'Đang học',
  [EnrollmentStatus.WAITING_CLASS]: 'Chờ lớp',
  [EnrollmentStatus.PAUSED]: 'Bảo lưu',
  [EnrollmentStatus.FINISHED]: 'Kết thúc',
  [EnrollmentStatus.UPCOMING]: 'Sắp học',
  [EnrollmentStatus.NOT_STARTED]: 'Chưa học',
  [EnrollmentStatus.CANCELLED]: 'Hủy',
};

export function enrollmentStatusMatchesFilter(
  rowStatus: EnrollmentStatus,
  rawStatusText: string | null | undefined,
  allowedStatuses?: string[]
): boolean {
  if (!allowedStatuses || allowedStatuses.length === 0) return true;
  const allowedLower = allowedStatuses.map((s) => s.trim().toLowerCase());
  const rawLower = (rawStatusText || '').trim().toLowerCase();
  if (rawLower && allowedLower.includes(rawLower)) return true;

  const mappedVn = (ENROLLMENT_STATUS_VN_MAP[rowStatus] || '').toLowerCase();
  if (mappedVn && allowedLower.includes(mappedVn)) return true;

  // Special case: "Tạm nghỉ" maps to PAUSED ("Bảo lưu")
  if (rowStatus === EnrollmentStatus.PAUSED && (allowedLower.includes('bảo lưu') || allowedLower.includes('tạm nghỉ'))) {
    return true;
  }
  return false;
}

function sheetProfileDisplayDiffs(row: NormalizedSheetRow, value: Prisma.JsonValue): SheetSyncFieldDiff[] {
  const metadata = (value ?? {}) as Prisma.JsonObject;
  return ([
    ['sheet_teacher_name', 'Tên giáo viên'],
    ['kaiwa_class_name', 'Tên lớp'],
  ] as const).flatMap(([field, label]) => {
    const after = row.programMetadata[field];
    const before = metadata[field] ?? null;
    return after && before !== after ? [{ field, label, before, after }] : [];
  });
}

export class SheetSyncService {
  /**
   * Ensure new columns and tables exist on MySQL database even if migration hasn't been run manually
   */
  public async ensureSchema(): Promise<void> {
    if (schemaEnsured) return;
    schemaEnsured = true;
    try {
      const existingCols = (await prisma
        .$queryRawUnsafe<Array<{ COLUMN_NAME: string }>>(
          `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'google_sheet_sync_configs'`
        )
        .catch(() => [])) as Array<{ COLUMN_NAME: string }>;
      const colSet = new Set(existingCols.map((c) => String(c.COLUMN_NAME).toLowerCase()));

      const neededColumns: Array<{ name: string; ddl: string }> = [
        { name: 'flow_type', ddl: `ALTER TABLE google_sheet_sync_configs ADD COLUMN flow_type VARCHAR(191) NOT NULL DEFAULT 'STUDENT_MASTER'` },
        { name: 'source_type', ddl: `ALTER TABLE google_sheet_sync_configs ADD COLUMN source_type VARCHAR(191) NOT NULL DEFAULT 'GOOGLE_SHEET'` },
        { name: 'sheet_gid', ddl: `ALTER TABLE google_sheet_sync_configs ADD COLUMN sheet_gid VARCHAR(191) NULL` },
        { name: 'sync_year', ddl: `ALTER TABLE google_sheet_sync_configs ADD COLUMN sync_year INT NULL` },
        { name: 'filter_config', ddl: `ALTER TABLE google_sheet_sync_configs ADD COLUMN filter_config JSON NULL` },
        { name: 'target_student_external_id', ddl: `ALTER TABLE google_sheet_sync_configs ADD COLUMN target_student_external_id VARCHAR(191) NULL` },
        { name: 'target_student_name', ddl: `ALTER TABLE google_sheet_sync_configs ADD COLUMN target_student_name VARCHAR(191) NULL` },
        { name: 'target_class_code', ddl: `ALTER TABLE google_sheet_sync_configs ADD COLUMN target_class_code VARCHAR(191) NULL` },
        { name: 'target_teacher_code', ddl: `ALTER TABLE google_sheet_sync_configs ADD COLUMN target_teacher_code VARCHAR(191) NULL` },
      ];
      for (const col of neededColumns) {
        if (!colSet.has(col.name)) {
          await prisma.$executeRawUnsafe(col.ddl).catch(() => {});
        }
      }

      await prisma
        .$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS google_sheet_sync_runs (
          id INT NOT NULL AUTO_INCREMENT,
          config_id INT NOT NULL,
          config_code VARCHAR(191) NOT NULL,
          config_name VARCHAR(191) NOT NULL,
          flow_type VARCHAR(191) NOT NULL,
          program_type VARCHAR(191) NOT NULL,
          trigger_type VARCHAR(191) NOT NULL DEFAULT 'MANUAL',
          status VARCHAR(191) NOT NULL DEFAULT 'SUCCESS',
          sync_year INT NULL,
          filter_snapshot JSON NULL,
          total_rows INT NOT NULL DEFAULT 0,
          created_count INT NOT NULL DEFAULT 0,
          updated_count INT NOT NULL DEFAULT 0,
          unchanged_count INT NOT NULL DEFAULT 0,
          conflict_count INT NOT NULL DEFAULT 0,
          failed_count INT NOT NULL DEFAULT 0,
          rolled_back_count INT NOT NULL DEFAULT 0,
          duration_ms INT NOT NULL DEFAULT 0,
          error_message TEXT NULL,
          triggered_by_id INT NULL,
          started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
          completed_at DATETIME(3) NULL,
          rolled_back_at DATETIME(3) NULL,
          PRIMARY KEY (id),
          INDEX google_sheet_sync_runs_config_id_started_at_idx (config_id, started_at),
          INDEX google_sheet_sync_runs_flow_type_program_type_started_at_idx (flow_type, program_type, started_at),
          INDEX google_sheet_sync_runs_status_idx (status)
        ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
      `)
        .catch(() => {});

      await prisma
        .$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS google_sheet_sync_run_items (
          id INT NOT NULL AUTO_INCREMENT,
          run_id INT NOT NULL,
          \`row_number\` INT NULL,
          external_id VARCHAR(191) NULL,
          student_name VARCHAR(191) NULL,
          class_code VARCHAR(191) NULL,
          entity_type VARCHAR(191) NOT NULL,
          entity_id VARCHAR(191) NULL,
          action VARCHAR(191) NOT NULL,
          status VARCHAR(191) NOT NULL DEFAULT 'APPLIED',
          summary_text TEXT NULL,
          field_diffs JSON NULL,
          before_snapshot JSON NULL,
          after_snapshot JSON NULL,
          warnings JSON NULL,
          error_message TEXT NULL,
          rolled_back_at DATETIME(3) NULL,
          rolled_back_by_id INT NULL,
          created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
          PRIMARY KEY (id),
          INDEX google_sheet_sync_run_items_run_id_action_idx (run_id, action),
          INDEX google_sheet_sync_run_items_external_id_idx (external_id)
        ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
      `)
        .catch(() => {});
    } catch {
      // Ignore schema ensure errors
    }
  }

  /**
   * Load Google Service Account credentials from DB (AppSetting) or Environment Variables
   */
  public async getServiceAccountKey(): Promise<{ key: ParsedServiceAccountKey | null; info: ServiceAccountInfo }> {
    try {
      const setting = await prisma.appSetting.findUnique({
        where: { key: SERVICE_ACCOUNT_SETTING_KEY },
      });
      if (setting && setting.value && typeof setting.value === 'object') {
        const val = setting.value as Record<string, any>;
        if (val.client_email && val.private_key) {
          const rawKey = String(val.private_key);
          let decryptedKey = rawKey;
          if (!rawKey.includes('-----BEGIN') && !rawKey.includes('PRIVATE KEY')) {
            try {
              decryptedKey = decrypt(rawKey, process.env.JWT_SECRET || 'default-secret');
            } catch {
              decryptedKey = rawKey;
            }
          }
          return {
            key: {
              client_email: String(val.client_email).trim(),
              private_key: decryptedKey.replace(/\\n/g, '\n'),
              project_id: val.project_id ? String(val.project_id) : undefined,
              token_uri: val.token_uri ? String(val.token_uri) : undefined,
            },
            info: {
              configured: true,
              clientEmail: String(val.client_email).trim(),
              projectId: val.project_id ? String(val.project_id) : null,
              source: 'DB',
            },
          };
        }
      }
    } catch {
      // Ignore DB lookup errors
    }

    const jsonPath = process.env.GOOGLE_SERVICE_ACCOUNT_JSON_PATH?.trim();
    if (jsonPath) {
      const candidates = [
        path.resolve(process.cwd(), jsonPath),
        path.resolve(process.cwd(), '..', jsonPath),
      ];
      for (const p of candidates) {
        if (fs.existsSync(p)) {
          try {
            const raw = JSON.parse(fs.readFileSync(p, 'utf-8'));
            if (raw.client_email && raw.private_key) {
              return {
                key: {
                  client_email: String(raw.client_email).trim(),
                  private_key: String(raw.private_key).replace(/\\n/g, '\n'),
                  project_id: raw.project_id,
                  token_uri: raw.token_uri,
                },
                info: {
                  configured: true,
                  clientEmail: String(raw.client_email).trim(),
                  projectId: raw.project_id || null,
                  source: 'ENV_FILE',
                },
              };
            }
          } catch {
            // Invalid JSON file
          }
        }
      }
    }

    const envEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
    const envKey = process.env.GOOGLE_PRIVATE_KEY?.trim();
    if (envEmail && envKey) {
      return {
        key: {
          client_email: envEmail,
          private_key: envKey.replace(/^["']|["']$/g, '').replace(/\\n/g, '\n'),
        },
        info: {
          configured: true,
          clientEmail: envEmail,
          projectId: null,
          source: 'ENV_VARS',
        },
      };
    }

    return {
      key: null,
      info: {
        configured: false,
        clientEmail: null,
        projectId: null,
        source: 'NONE',
      },
    };
  }

  public async saveServiceAccountJson(rawJson: string | Record<string, any> | null, userId?: number): Promise<ServiceAccountInfo> {
    cachedAccessToken = null;

    if (!rawJson || (typeof rawJson === 'string' && !rawJson.trim())) {
      await prisma.appSetting.deleteMany({
        where: { key: SERVICE_ACCOUNT_SETTING_KEY },
      });
      const { info } = await this.getServiceAccountKey();
      return info;
    }

    let parsed: Record<string, any>;
    try {
      parsed = typeof rawJson === 'string' ? JSON.parse(rawJson.trim()) : rawJson;
    } catch {
      throw new AppError(400, 'Nội dung JSON Service Account không hợp lệ. Vui lòng dán nguyên nội dung file .json tải từ Google Cloud.');
    }

    if (!parsed.client_email || !parsed.private_key || !String(parsed.private_key).includes('PRIVATE KEY')) {
      throw new AppError(400, 'File JSON thiếu trường "client_email" hoặc "private_key" hợp lệ của Google Service Account.');
    }

    const encryptedKey = encrypt(
      String(parsed.private_key).replace(/\\n/g, '\n'),
      process.env.JWT_SECRET || 'default-secret'
    );
    const toStore = {
      ...parsed,
      private_key: encryptedKey,
      private_key_encrypted: true,
    };

    await prisma.appSetting.upsert({
      where: { key: SERVICE_ACCOUNT_SETTING_KEY },
      update: {
        value: toStore as Prisma.InputJsonValue,
        updated_by_id: userId || null,
      },
      create: {
        key: SERVICE_ACCOUNT_SETTING_KEY,
        value: toStore as Prisma.InputJsonValue,
        updated_by_id: userId || null,
      },
    });

    const { info } = await this.getServiceAccountKey();
    return info;
  }

  public async getGoogleAccessToken(sa: ParsedServiceAccountKey, _writable = false): Promise<string> {
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      cachedAccessToken &&
      cachedAccessToken.clientEmail === sa.client_email &&
      cachedAccessToken.expiresAtMs > Date.now() + 60_000
    ) {
      return cachedAccessToken.token;
    }

    const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
    const header = { alg: 'RS256', typ: 'JWT' };
    const payload = {
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/spreadsheets',
      aud: tokenUri,
      iat: nowSec,
      exp: nowSec + 3600,
    };

    const base64UrlEncode = (obj: object) =>
      Buffer.from(JSON.stringify(obj))
        .toString('base64')
        .replace(/=/g, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');

    const unsignedToken = `${base64UrlEncode(header)}.${base64UrlEncode(payload)}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsignedToken);
    signer.end();
    const signature = signer
      .sign(sa.private_key, 'base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');

    const assertion = `${unsignedToken}.${signature}`;

    const resp = await fetch(tokenUri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new AppError(
        401,
        `Xác thực Google Service Account (${sa.client_email}) thất bại: ${errText || resp.statusText}`
      );
    }

    const tokenData = (await resp.json()) as { access_token: string; expires_in?: number };
    cachedAccessToken = {
      token: tokenData.access_token,
      clientEmail: sa.client_email,
      expiresAtMs: Date.now() + (tokenData.expires_in || 3600) * 1000,
    };

    return tokenData.access_token;
  }

  public async getAuthorizedAccessToken(): Promise<{ accessToken: string; clientEmail: string } | null> {
    const { key } = await this.getServiceAccountKey();
    if (!key) return null;
    const accessToken = await this.getGoogleAccessToken(key, true);
    return { accessToken, clientEmail: key.client_email };
  }

  public sha256(data: Buffer | string): string {
    return crypto.createHash('sha256').update(data).digest('hex');
  }

  public extractSpreadsheetId(url?: string | null): string | null {
    if (!url) return null;
    const match = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    return match ? match[1] : null;
  }

  public extractSheetGid(url?: string | null): string | null {
    if (!url) return null;
    const match = url.match(/[?&#]gid=(\d+)/);
    return match ? match[1] : null;
  }

  public async buildDefaultCvhtMapping(): Promise<{
    mapping: Record<string, number>;
    defaultCsId: number;
    csUsers: Array<{ id: number; name: string | null; email: string; staff_code: string | null }>;
  }> {
    const allUsers = await prisma.user.findMany({
      where: { active: true },
      select: { id: true, name: true, email: true, staff_code: true, roles: true },
      orderBy: { id: 'asc' },
    });

    const csUsers = allUsers.filter((u) => {
      const roles = Array.isArray(u.roles) ? (u.roles as string[]) : [];
      return roles.includes('CS') || (u.staff_code && u.staff_code.toUpperCase().startsWith('CVHT'));
    });

    const mapping: Record<string, number> = {};

    for (const u of allUsers) {
      if (u.staff_code) {
        mapping[u.staff_code.trim().toUpperCase()] = u.id;
      }
      const emailLower = u.email.toLowerCase();
      if (emailLower === 'cskh1@gmail.com' && !mapping.CVHT01) mapping.CVHT01 = u.id;
      if (emailLower === 'cskh2@gmail.com' && !mapping.CVHT02) mapping.CVHT02 = u.id;
      if (emailLower === 'cskh3@gmail.com' && !mapping.CVHT03) mapping.CVHT03 = u.id;
    }

    for (const code of ['CVHT01', 'CVHT02', 'CVHT03']) {
      const uid = mapping[code];
      if (uid) {
        const u = allUsers.find((x) => x.id === uid);
        if (u && !u.staff_code) {
          await prisma.user
            .update({
              where: { id: uid },
              data: { staff_code: code },
            })
            .catch(() => {});
          u.staff_code = code;
        }
      }
    }

    const defaultCsId = mapping.CVHT01 || csUsers[0]?.id || allUsers[0]?.id || 1;

    return {
      mapping,
      defaultCsId,
      csUsers: csUsers.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        staff_code: u.staff_code,
      })),
    };
  }

  private resolveExistingSampleFile(candidates: string[]): string {
    for (const rel of candidates) {
      const absCandidates = [
        path.resolve(process.cwd(), rel),
        path.resolve(process.cwd(), '..', rel),
        path.resolve(__dirname, '../../../../', rel),
      ];
      if (absCandidates.some((p) => fs.existsSync(p))) {
        return rel;
      }
    }
    return candidates[0];
  }

  /**
   * Ensure default source configs exist in DB
   */
  public async ensureDefaultConfigs() {
    await this.ensureSchema();
    const { mapping, defaultCsId } = await this.buildDefaultCvhtMapping();

    const existing = await prisma.googleSheetSyncConfig.findMany({
      orderBy: { id: 'asc' },
    });
    const legacyTeacherIds = existing.filter(config => config.flow_type === 'TEACHER_ATTENDANCE' &&
      isJlptTeacherSyncFlow(config.flow_type, config.program_type) && config.last_status !== 'SYNCING').map(config => config.id);
    if (legacyTeacherIds.length > 0) {
      await prisma.googleSheetSyncConfig.updateMany({
        where: { id: { in: legacyTeacherIds }, flow_type: 'TEACHER_ATTENDANCE', program_type: 'JLPT',
          OR: [{ last_status: null }, { last_status: { not: 'SYNCING' } }] },
        data: { flow_type: 'JLPT_LEARNING_LOG' },
      });
    }
    const byCode = new Map(existing.map((c) => [c.code.toUpperCase(), c]));
    const jlptMaster = byCode.get('JLPT');

    const jlptMasterFile = this.resolveExistingSampleFile([
      'docs/data/hoc_vien/hoc_vien_jlpt.xlsx',
      'docs/data/import_data/File nguồn tổng JLPT.xlsx',
    ]);
    const kaiwaMasterFile = this.resolveExistingSampleFile([
      'docs/data/hoc_vien/hoc_vien_kaiwa.xlsx',
      'docs/data/import_data/File nguồn tổng Kaiwa.xlsx',
    ]);
    const jlptAttendanceFile = this.resolveExistingSampleFile([
      'docs/data/import_data/File nguồn tổng JLPT.xlsx',
      'docs/data/hoc_vien/hoc_vien_jlpt.xlsx',
    ]);
    const kaiwaAttendanceFile = this.resolveExistingSampleFile([
      'docs/data/import_data/Sheet3_cham_buoi.xlsx',
    ]);

    const defaults: Array<Prisma.GoogleSheetSyncConfigCreateInput> = [
      {
        code: 'JLPT',
        name: 'File nguồn tổng JLPT',
        flow_type: 'STUDENT_MASTER',
        source_type: 'LOCAL_FILE',
        program_type: 'JLPT',
        local_file_path: jlptMasterFile,
        sheet_name: 'Data JLPT_Inhouse',
        setting_sheet_name: 'Setting',
        header_row: 2,
        sync_year: null,
        filter_config: { masterStatuses: JLPT_MASTER_STATUSES },
        cvht_mapping: mapping,
        default_cs_id: defaultCsId,
        sync_interval_minutes: 30,
        enabled: false,
        last_status: 'IDLE',
      },
      {
        code: 'KAIWA',
        name: 'File nguồn tổng Kaiwa',
        flow_type: 'STUDENT_MASTER',
        source_type: 'LOCAL_FILE',
        program_type: 'KAIWA',
        local_file_path: kaiwaMasterFile,
        sheet_name: 'Tổng',
        setting_sheet_name: null,
        header_row: 2,
        sync_year: null,
        filter_config: { masterStatuses: ['Đang học', 'Chờ lớp', 'Bảo lưu', 'Kết thúc'] },
        cvht_mapping: mapping,
        default_cs_id: defaultCsId,
        sync_interval_minutes: 30,
        enabled: false,
        last_status: 'IDLE',
      },
      {
        code: 'JLPT_CARE',
        name: 'Nội dung chăm sóc JLPT',
        flow_type: 'JLPT_CARE',
        source_type: jlptMaster?.source_type === 'GOOGLE_SHEET' && jlptMaster.spreadsheet_url ? 'GOOGLE_SHEET' : 'LOCAL_FILE',
        program_type: 'JLPT',
        local_file_path: jlptMaster?.local_file_path && this.doesLocalFileExist(jlptMaster.local_file_path)
          ? jlptMaster.local_file_path : jlptMasterFile,
        ...(jlptMaster?.source_type === 'GOOGLE_SHEET' && jlptMaster.spreadsheet_url ? {
          spreadsheet_url: jlptMaster.spreadsheet_url, spreadsheet_id: jlptMaster.spreadsheet_id, sheet_gid: jlptMaster.sheet_gid,
        } : {}),
        sheet_name: jlptMaster?.sheet_name || 'Data JLPT_Inhouse',
        header_row: jlptMaster?.header_row || 2,
        default_cs_id: defaultCsId,
        cvht_mapping: mapping,
        enabled: false,
        last_status: 'IDLE',
      },
      {
        code: 'JLPT_CSKH_ATTENDANCE',
        name: 'Điểm danh CVHT - JLPT',
        flow_type: 'CSKH_ATTENDANCE',
        source_type: 'LOCAL_FILE',
        program_type: 'JLPT',
        local_file_path: jlptAttendanceFile,
        sheet_name: 'Chấm buổi',
        header_row: 2,
        sync_year: 2026,
        filter_config: {
          months: [],
          enrollmentStatuses: ['Đang học', 'Bảo lưu', 'Kết thúc'],
        },
        cvht_mapping: mapping,
        default_cs_id: defaultCsId,
        sync_interval_minutes: 30,
        enabled: false,
        last_status: 'IDLE',
      },
      {
        code: 'JLPT_STUDY_REPORT_SAMPLE',
        name: 'Báo cáo học tập JLPT - Chuyên cần HV',
        flow_type: 'STUDY_REPORT',
        source_type: 'LOCAL_FILE',
        program_type: 'JLPT',
        local_file_path: 'docs/data/import_data/Format báo cáo học tập JLPT.xlsx',
        sheet_name: 'Chuyên cần HV',
        header_row: 4,
        target_student_external_id: null,
        target_student_name: null,
        target_class_code: null,
        cvht_mapping: mapping,
        default_cs_id: defaultCsId,
        sync_interval_minutes: 30,
        enabled: false,
        last_status: 'IDLE',
      },
      {
        code: 'KAIWA_STUDY_REPORT_SAMPLE',
        name: 'Báo cáo học tập Kaiwa - Đỗ Phú Sĩ',
        flow_type: 'STUDY_REPORT',
        source_type: 'LOCAL_FILE',
        program_type: 'KAIWA',
        local_file_path: 'docs/data/import_data/Format báo cáo học tập kaiwa.xlsx',
        sheet_name: KAIWA_STUDY_REPORT_SHEET,
        header_row: 1,
        target_student_external_id: '427901798',
        target_student_name: 'Đỗ Phú Sĩ',
        target_class_code: 'SKAI31030JP',
        cvht_mapping: mapping,
        default_cs_id: defaultCsId,
        sync_interval_minutes: 30,
        enabled: false,
        last_status: 'IDLE',
      },
    ];
    for (const [index, [staffCode, careCode, attendanceCode]] of KAIWA_CVHT_SOURCE_CODES.entries()) {
      const owner = mapping[staffCode] ?? null;
      const shared = {
        program_type: 'KAIWA',
        source_type: 'LOCAL_FILE',
        local_file_path: index === 0 ? kaiwaAttendanceFile : null,
        default_cs_id: owner,
        cvht_mapping: owner ? { [staffCode]: owner } : {},
        enabled: false,
        last_status: 'IDLE',
      };
      defaults.push({
        ...shared, code: careCode, name: `Nội dung chăm sóc Kaiwa-CVHT${index + 1}`,
        flow_type: 'STUDENT_MASTER', sheet_name: '1.Chăm sóc', header_row: 3, filter_config: {},
      }, {
        ...shared, code: attendanceCode, name: `Điểm danh CVHT${index + 1} - Kaiwa`,
        flow_type: 'CSKH_ATTENDANCE', sheet_name: '3.Chấm buổi', header_row: 2,
        sync_year: 2026, filter_config: { months: [], enrollmentStatuses: ['Đang học', 'Bảo lưu', 'Kết thúc'] },
      });
    }

    for (const def of defaults) {
      const existingCfg = byCode.get(def.code.toUpperCase());
      if (!existingCfg) {
        await prisma.googleSheetSyncConfig.create({ data: def }).catch(() => {});
      } else {
        const scoped = getKaiwaCvhtSource(def.code);
        const renameLegacy = def.code === 'KAIWA_CARE' && [LEGACY_KAIWA_CARE_NAME, 'Nội dung chăm sóc Kaiwa'].includes(existingCfg.name)
          || def.code === 'KAIWA_CSKH_ATTENDANCE' && existingCfg.name === 'Điểm danh CVHT - Kaiwa';
        const fixScopedLayout = scoped && (existingCfg.sheet_name !== scoped.sheetName || existingCfg.flow_type !== scoped.flowType);
        if (scoped && (renameLegacy || fixScopedLayout || existingCfg.default_cs_id !== def.default_cs_id ||
          !isDeepStrictEqual(existingCfg.cvht_mapping, def.cvht_mapping))) {
          await prisma.googleSheetSyncConfig.update({
            where: { id: existingCfg.id },
            data: { ...(renameLegacy ? { name: def.name } : {}),
              ...(fixScopedLayout ? { sheet_name: scoped.sheetName, flow_type: scoped.flowType, header_row: def.header_row } : {}),
              default_cs_id: def.default_cs_id,
              cvht_mapping: def.cvht_mapping },
          });
        }
        const needsLegacyJlptReportMigrate =
          def.code.toUpperCase() === 'JLPT_STUDY_REPORT_SAMPLE' &&
          existingCfg.sheet_name === 'Trang tính1';

        const needsFilePathFix =
          !scoped && !existingCfg.enabled && !existingCfg.spreadsheet_url && def.local_file_path &&
          (!existingCfg.local_file_path || !this.doesLocalFileExist(existingCfg.local_file_path));

        if (needsLegacyJlptReportMigrate || needsFilePathFix) {
          await prisma.googleSheetSyncConfig
            .update({
              where: { id: existingCfg.id },
              data: {
                ...(needsFilePathFix
                  ? {
                      local_file_path: def.local_file_path,
                      ...(!existingCfg.spreadsheet_url ? { source_type: 'LOCAL_FILE' } : {}),
                    }
                  : {}),
                ...(needsLegacyJlptReportMigrate
                  ? {
                      name: 'Báo cáo học tập JLPT - Chuyên cần HV',
                      sheet_name: 'Chuyên cần HV',
                      header_row: 4,
                      target_student_external_id: null,
                      target_student_name: null,
                      target_class_code: null,
                    }
                  : {}),
              },
            })
            .catch(() => {});
        }
      }
    }
  }

  private doesLocalFileExist(relOrAbsPath: string): boolean {
    if (!relOrAbsPath || !relOrAbsPath.trim()) return false;
    const p = relOrAbsPath.trim();
    const candidates = path.isAbsolute(p)
      ? [p]
      : [
          path.resolve(process.cwd(), p),
          path.resolve(process.cwd(), '..', p),
          path.resolve(__dirname, '../../../../', p),
        ];
    return candidates.some((c) => fs.existsSync(c));
  }

  public async getSourceTypeMap(): Promise<Record<string, SyncSourceType>> {
    try {
      const setting = await prisma.appSetting.findUnique({
        where: { key: SYNC_SOURCE_TYPES_SETTING_KEY },
      });
      if (setting && setting.value && typeof setting.value === 'object') {
        return setting.value as Record<string, SyncSourceType>;
      }
    } catch {
      // Ignore lookup errors
    }
    return {};
  }

  public async setSourceType(code: string, sourceType: SyncSourceType, userId?: number): Promise<void> {
    const upperCode = code.trim().toUpperCase();
    const current = await this.getSourceTypeMap();
    const next: Record<string, SyncSourceType> = {
      ...current,
      [upperCode]: sourceType === 'GOOGLE_SHEET' ? 'GOOGLE_SHEET' : 'LOCAL_FILE',
    };
    await prisma.appSetting
      .upsert({
        where: { key: SYNC_SOURCE_TYPES_SETTING_KEY },
        update: {
          value: next as Prisma.InputJsonValue,
          updated_by_id: userId || null,
        },
        create: {
          key: SYNC_SOURCE_TYPES_SETTING_KEY,
          value: next as Prisma.InputJsonValue,
          updated_by_id: userId || null,
        },
      })
      .catch(() => {});
  }

  public resolveConfigSourceType(
    cfg: { code: string; source_type?: string | null; spreadsheet_url?: string | null; local_file_path?: string | null },
    sourceTypeMap: Record<string, SyncSourceType>
  ): SyncSourceType {
    const hasSpreadsheetUrl = Boolean(cfg.spreadsheet_url && cfg.spreadsheet_url.trim());
    const hasLocalFile = Boolean(cfg.local_file_path && cfg.local_file_path.trim());
    const upper = cfg.code.trim().toUpperCase();
    const explicit = sourceTypeMap[upper];

    if (explicit === 'LOCAL_FILE') {
      return 'LOCAL_FILE';
    }
    if (explicit === 'GOOGLE_SHEET') {
      if (hasSpreadsheetUrl) return 'GOOGLE_SHEET';
      if (hasLocalFile) return 'LOCAL_FILE';
      return 'GOOGLE_SHEET';
    }
    if (hasSpreadsheetUrl) {
      return 'GOOGLE_SHEET';
    }
    if (cfg.source_type === 'LOCAL_FILE' || hasLocalFile) {
      return 'LOCAL_FILE';
    }
    return 'GOOGLE_SHEET';
  }

  private canAutoSync(config: {
    sheet_name?: string | null;
    spreadsheet_url?: string | null;
    local_file_path?: string | null;
  }, sourceType: SyncSourceType): boolean {
    return Boolean(config.sheet_name?.trim() && (sourceType === 'GOOGLE_SHEET'
      ? this.extractSpreadsheetId(config.spreadsheet_url)
      : this.doesLocalFileExist(config.local_file_path?.trim().replace(/^["']|["']$/g, '') || '')));
  }

  public isConfigReady(
    cfg: {
      code: string;
      source_type?: string | null;
      spreadsheet_url?: string | null;
      local_file_path?: string | null;
      sheet_name?: string | null;
    },
    sourceTypeMap: Record<string, SyncSourceType>
  ): boolean {
    const sheetName = (cfg.sheet_name || '').trim();
    if (!sheetName) return false;

    const sourceType = this.resolveConfigSourceType(cfg, sourceTypeMap);
    if (sourceType === 'GOOGLE_SHEET') {
      return Boolean(this.extractSpreadsheetId(cfg.spreadsheet_url) || (cfg.spreadsheet_url || '').trim());
    }
    return Boolean((cfg.local_file_path || '').trim());
  }

  /**
   * Find a config by either numeric id or string code
   */
  public async findConfigByIdOrCode(idOrCode: string | number) {
    await this.ensureDefaultConfigs();
    const str = String(idOrCode).trim();
    if (/^\d+$/.test(str)) {
      const byId = await prisma.googleSheetSyncConfig.findUnique({
        where: { id: parseInt(str, 10) },
      });
      if (byId) return byId;
    }
    const upper = str.toUpperCase();
    const byCode = await prisma.googleSheetSyncConfig.findUnique({
      where: { code: upper },
    });
    if (byCode) return byCode;

    const byCaseInsensitive = await prisma.googleSheetSyncConfig.findFirst({
      where: { code: str },
    });
    if (byCaseInsensitive) return byCaseInsensitive;

    throw new AppError(404, `Không tìm thấy cấu hình đồng bộ cho mã [${str}]`);
  }

  private async filterKaiwaStudyReportSources<T extends { code: string }>(configs: T[], actor: AuthUser, write = false) {
    const studentIds = configs.flatMap(config => kaiwaStudyReportStudentId(config.code) ?? []);
    if (!studentIds.length) return configs;

    const scope = await this.kaiwaStudyReportEnrollmentScope(actor, write);
    const students = await prisma.student.findMany({
      where: { id: { in: studentIds }, deleted_at: null, enrollments: { some: scope } },
      select: { id: true },
    });
    const accessibleCodes = new Set(students.map(student => kaiwaStudyReportSourceCode(student.id)));
    return configs.filter(config => !kaiwaStudyReportStudentId(config.code) || accessibleCodes.has(config.code));
  }

  private async kaiwaStudyReportEnrollmentScope(actor: AuthUser, write = false): Promise<Prisma.EnrollmentWhereInput> {
    const allowedCsIds = await this.getAllowedCsIds(actor);
    if (!allowedCsIds) return { program_type: 'KAIWA' };

    const owner = { cs_id: { in: [...allowedCsIds] } };
    return {
      program_type: 'KAIWA',
      ...(write ? owner : { OR: [owner, { cs_viewers: { some: owner } }] }),
    };
  }

  public async assertKaiwaStudyReportSourceScope(config: { code: string }, actor: AuthUser, write = false) {
    if (!(await this.filterKaiwaStudyReportSources([config], actor, write)).length) {
      throw new AppError(403, 'Nguồn Báo cáo học tập nằm ngoài phạm vi học viên được phân công');
    }
  }

  private kaiwaCvhtOwner(config: Pick<GoogleSheetSyncConfig, 'code' | 'default_cs_id'>): number | undefined {
    const scope = getKaiwaCvhtSource(config.code);
    if (!scope) return undefined;
    if (!config.default_cs_id) throw new AppError(400, `Chưa có tài khoản hoạt động mang mã ${scope.staffCode}.`);
    return config.default_cs_id;
  }

  private async getTeacherSourceProfile(config: Pick<GoogleSheetSyncConfig, 'code' | 'flow_type' | 'program_type' | 'target_teacher_code'>) {
    const identity = teacherAttendanceSourceIdentity(config.code);
    if (!identity && (!isTeacherAttendanceSource(config) || !config.target_teacher_code)) return null;
    return prisma.teacher.findUnique({
      where: identity ? { id: identity.teacherId } : { code: config.target_teacher_code!.trim() },
      select: teacherAttendanceProfileSelect,
    });
  }

  private async checkTeacherSourceProgram(config: GoogleSheetSyncConfig) {
    const teacher = await this.getTeacherSourceProfile(config);
    const generated = teacherAttendanceSourceIdentity(config.code);
    if ((generated || teacher || LEGACY_TEACHER_SAMPLE_CODES.has(config.code))
      && (!teacherTeachesProgram(teacher, config.program_type)
        || (generated && (generated.program !== config.program_type || teacher?.code !== config.target_teacher_code)))) {
      throw new AppError(409, 'Giáo viên không còn hoạt động hoặc không dạy chương trình của nguồn này.');
    }
    return teacherTeachesProgram(teacher, config.program_type) ? teacher : null;
  }

  private async loadSourceCatalog() {
    const loadConfigs = () => prisma.googleSheetSyncConfig.findMany({ orderBy: { id: 'asc' } });
    const [teachers, existing] = await Promise.all([
      prisma.teacher.findMany({ select: teacherAttendanceProfileSelect }),
      loadConfigs(),
    ]);
    const added = await ensureTeacherAttendanceSources(prisma, teachers, existing);
    return { teachers, configs: added > 0 ? await loadConfigs() : existing };
  }

  public async assertKaiwaCvhtSourceScope(config: Pick<GoogleSheetSyncConfig, 'code' | 'default_cs_id'>, actor: AuthUser) {
    if (!getKaiwaCvhtSource(config.code)) return;
    const allowed = await this.getAllowedCsIds(actor);
    if (allowed && (!config.default_cs_id || !allowed.has(config.default_cs_id))) {
      throw new AppError(403, 'Nguồn đồng bộ nằm ngoài phạm vi CVHT được phân công.');
    }
  }

  private async getSyncActor(actorId?: number): Promise<AuthUser> {
    const user = actorId ? await prisma.user.findUnique({ where: { id: actorId }, select: { roles: true, active: true } }) : null;
    if (!actorId || !user?.active) throw new AppError(401, 'Không xác định được người thực hiện');
    return { id: actorId, roles: Array.isArray(user.roles) ? user.roles.map(String) : [] };
  }

  private async scheduledActor(config: GoogleSheetSyncConfig, actorId?: number) {
    const setting = actorId ? null : await prisma.appSetting.findUnique({ where: { key: scheduleActorKey(config.id) } });
    const savedActorId = actorId ?? (typeof setting?.value === 'number' ? setting.value : undefined);
    // The previous scheduler stored no actor for the two master sources.
    if (!savedActorId && (config.code === 'JLPT' || config.code === 'KAIWA') && config.flow_type === 'STUDENT_MASTER') {
      return undefined;
    }
    if (!savedActorId) throw new AppError(403, 'Hãy bật lại lịch từ cấu hình nguồn để xác định tài khoản thực hiện.');
    const actor = await this.getSyncActor(savedActorId);
    if (!actor.roles.includes('ADMIN') && (!actor.roles.includes('MANAGE') || isJlptTeacherSyncFlow(config.flow_type, config.program_type))) {
      throw new AppError(403, 'Tài khoản đã bật lịch không còn quyền đồng bộ nguồn này.');
    }
    await this.assertKaiwaCvhtSourceScope(config, actor);
    await this.assertKaiwaStudyReportSourceScope(config, actor, true);
    return actor.id;
  }

  private async saveScheduleActor(db: Prisma.TransactionClient, configId: number, userId?: number) {
    if (!userId) throw new AppError(401, 'Không xác định được tài khoản bật lịch.');
    const key = scheduleActorKey(configId);
    await db.appSetting.upsert({ where: { key }, create: { key, value: userId, updated_by_id: userId },
      update: { value: userId, updated_by_id: userId } });
  }

  private async claimSyncRun(config: GoogleSheetSyncConfig, triggerType: 'MANUAL' | 'AUTO', db: Prisma.TransactionClient = prisma) {
    const started = await db.googleSheetSyncConfig.updateMany({
      where: { id: config.id, updated_at: config.updated_at, ...(triggerType === 'AUTO' ? { enabled: true } : {}),
        OR: [{ last_status: null }, { last_status: { not: 'SYNCING' } }] },
      data: { last_status: 'SYNCING', last_error: null },
    });
    if (!started.count) throw new AppError(409, 'Cấu hình đã đổi, tắt lịch hoặc đang đồng bộ. Vui lòng tải lại.');
  }

  /**
   * Auto-upsert a STUDY_REPORT config when a student's studyReportUrl is discovered from STUDENT_MASTER or TEACHER_ATTENDANCE
   */
  public async autoUpsertStudyReportConfig(link: DiscoveredStudyReportLink, defaultCsId?: number | null): Promise<void> {
    if (!link.studyReportUrl || !link.externalId) return;
    const sheetId = this.extractSpreadsheetId(link.studyReportUrl);
    if (!sheetId) return;
    const gid = this.extractSheetGid(link.studyReportUrl);

    const code = `SR_${link.programType}_${link.externalId}`.toUpperCase();
    const defaultSheetName = link.programType === 'JLPT' ? 'Chuyên cần HV' : KAIWA_STUDY_REPORT_SHEET;
    const defaultHeaderRow = link.programType === 'JLPT' ? 4 : 1;
    const name = `Báo cáo học tập ${link.programType} - ${link.studentName || link.externalId}`;

    try {
      const student = link.programType === 'KAIWA'
        ? await prisma.student.findFirst({
            where: { external_id: link.externalId, deleted_at: null, enrollments: { some: { program_type: 'KAIWA' } } },
            select: { id: true },
          })
        : null;
      if (link.programType === 'KAIWA' && !student) return;
      const generatedCode = student ? kaiwaStudyReportSourceCode(student.id) : null;
      const generated = generatedCode
        ? await prisma.googleSheetSyncConfig.findUnique({ where: { code: generatedCode } })
        : null;
      const existing = generated || await prisma.googleSheetSyncConfig.findFirst({
        where: {
          OR: [
            { code },
            {
              flow_type: 'STUDY_REPORT',
              program_type: link.programType,
              target_student_external_id: link.externalId,
            },
          ],
        },
      });

      if (existing) {
        // A generated source is allowed to receive the first Sheet link. Once a
        // user has connected a file or link, keep that connection authoritative.
        const hasConfiguredConnection = Boolean(
          existing.spreadsheet_url?.trim() || existing.local_file_path?.trim(),
        );
        if (hasConfiguredConnection || existing.enabled || existing.last_status === 'SYNCING') return;
        await prisma.googleSheetSyncConfig.update({
          where: { id: existing.id },
          data: {
            spreadsheet_url: link.studyReportUrl,
            spreadsheet_id: sheetId,
            sheet_gid: gid,
            source_type: 'GOOGLE_SHEET',
            target_student_external_id: link.externalId,
            target_student_name: link.studentName || existing.target_student_name,
            target_class_code: link.classCode || existing.target_class_code,
          },
        });
      } else {
        await prisma.googleSheetSyncConfig.create({
          data: {
            code,
            name,
            flow_type: 'STUDY_REPORT',
            source_type: 'GOOGLE_SHEET',
            program_type: link.programType,
            spreadsheet_url: link.studyReportUrl,
            spreadsheet_id: sheetId,
            sheet_gid: gid,
            sheet_name: defaultSheetName,
            header_row: defaultHeaderRow,
            target_student_external_id: link.externalId,
            target_student_name: link.studentName,
            target_class_code: link.classCode,
            default_cs_id: defaultCsId || null,
            sync_interval_minutes: 60,
            enabled: false,
            last_status: 'IDLE',
          },
        });
      }
    } catch {
      // Non-blocking auto-discovery
    }
  }

  /**
   * GET /api/v1/imports/sheet-sync/configs
   */
  public async getConfigs(query?: {
    search?: string;
    flowType?: string;
    programType?: string;
    sourceType?: string;
    enabled?: string;
    status?: string;
    page?: number;
    pageSize?: number;
  }, actor?: AuthUser) {
    await this.ensureDefaultConfigs();
    await backfillKaiwaStudyReportSources(prisma);
    const { csUsers, mapping, defaultCsId } = await this.buildDefaultCvhtMapping();
    const { info: serviceAccount } = await this.getServiceAccountKey();
    const sourceTypeMap = await this.getSourceTypeMap();
    const { teachers, configs } = await this.loadSourceCatalog();
    const teachersById = new Map(teachers.map(teacher => [teacher.id, teacher]));
    const teachersByCode = new Map(teachers.map(teacher => [teacher.code.trim().toUpperCase(), teacher]));
    const allowedOwners = actor ? await this.getAllowedCsIds(actor) : null;
    const candidates = allowedOwners ? configs.filter(cfg => !getKaiwaCvhtSource(cfg.code)
      || (cfg.default_cs_id != null && allowedOwners.has(cfg.default_cs_id))) : configs;
    const allConfigs = actor ? await this.filterKaiwaStudyReportSources(candidates, actor) : candidates;

    const enrichedAll = [];
    const flowCounts = {
      ALL: 0,
      STUDENT_MASTER: 0,
      JLPT_CARE: 0,
      CSKH_ATTENDANCE: 0,
      TEACHER_ATTENDANCE: 0,
      STUDY_REPORT: 0,
      JLPT_LEARNING_LOG: 0,
    };

    for (const cfg of allConfigs) {
      const teacherSource = teacherAttendanceSourceIdentity(cfg.code);
      const teacher = teacherSource ? teachersById.get(teacherSource.teacherId)
        : isTeacherAttendanceSource(cfg) && cfg.target_teacher_code
          ? teachersByCode.get(cfg.target_teacher_code.trim().toUpperCase()) : undefined;
      const managedTeacherSource = Boolean(teacherSource || teacher || LEGACY_TEACHER_SAMPLE_CODES.has(cfg.code));
      if (managedTeacherSource && !teacherTeachesProgram(teacher, cfg.program_type)) continue;
      const effectiveSourceType = this.resolveConfigSourceType(cfg, sourceTypeMap);
      const needsMappingInit = !getKaiwaCvhtSource(cfg.code) && !kaiwaStudyReportStudentId(cfg.code)
        && (!cfg.cvht_mapping || Object.keys(cfg.cvht_mapping as object).length === 0);

      if (needsMappingInit || cfg.source_type !== effectiveSourceType) {
        const updated = await prisma.googleSheetSyncConfig.update({
          where: { id: cfg.id },
          data: {
            source_type: effectiveSourceType,
            ...(needsMappingInit
              ? {
                  cvht_mapping: mapping,
                  default_cs_id: cfg.default_cs_id || defaultCsId,
                }
              : {}),
          },
        });
        Object.assign(cfg, updated);
      }

      const flowKey = (cfg.flow_type || 'STUDENT_MASTER') as SyncFlowType;
      flowCounts.ALL++;
      if (flowKey in flowCounts) {
        flowCounts[flowKey]++;
      }

      enrichedAll.push({
        ...cfg,
        flow_type: flowKey,
        source_type: effectiveSourceType,
        ...(managedTeacherSource ? { is_system_default: true } : {}),
      });
    }

    // Apply filtering
    const searchLower = query?.search ? query.search.trim().toLowerCase() : '';
    const flowFilter = query?.flowType && query.flowType !== 'ALL' ? query.flowType.toUpperCase() : null;
    const progFilter = query?.programType && query.programType !== 'ALL' ? query.programType.toUpperCase() : null;
    const srcFilter = query?.sourceType && query.sourceType !== 'ALL' ? query.sourceType.toUpperCase() : null;
    const enabledFilter =
      query?.enabled === 'true' ? true : query?.enabled === 'false' ? false : null;
    const statusFilter = query?.status && query.status !== 'ALL' ? query.status.toUpperCase() : null;

    const filtered = enrichedAll.filter((c) => {
      if (flowFilter && c.flow_type.toUpperCase() !== flowFilter) return false;
      if (progFilter && c.program_type.toUpperCase() !== progFilter) return false;
      if (srcFilter && c.source_type.toUpperCase() !== srcFilter) return false;
      if (enabledFilter !== null && c.enabled !== enabledFilter) return false;
      if (statusFilter && (c.last_status || 'IDLE').toUpperCase() !== statusFilter) return false;
      if (searchLower) {
        const haystack = [
          c.code,
          c.name,
          c.sheet_name,
          c.target_student_external_id,
          c.target_student_name,
          c.target_class_code,
          c.target_teacher_code,
          c.spreadsheet_url,
          c.local_file_path,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(searchLower)) return false;
      }
      return true;
    });

    const page = Math.max(1, Number(query?.page) || 1);
    const pageSize = Math.min(Math.max(1, Number(query?.pageSize) || 100), 500);
    const pagedConfigs = query?.page
      ? filtered.slice((page - 1) * pageSize, page * pageSize)
      : filtered;

    return {
      configs: pagedConfigs,
      total: filtered.length,
      page,
      pageSize,
      flowCounts,
      csUsers,
      serviceAccount,
      filterOptions: {
        jlptSourceStatuses: ['HV Mới', 'Đặt cọc'],
        jlptActiveStates: ['Active', 'Deactive'],
        kaiwaSourceStatuses: ['HV mới', 'HV combo'],
        enrollmentStatuses: ['Đang học', 'Chờ lớp', 'Bảo lưu', 'Tạm nghỉ', 'Sắp học', 'Chưa học', 'Kết thúc'],
        availableYears: [2024, 2025, 2026, 2027],
      },
    };
  }

  /**
   * POST /api/v1/imports/sheet-sync/configs
   */
  public async createConfig(dto: CreateSyncConfigDTO, userId?: number) {
    await this.ensureDefaultConfigs();
    const { mapping, defaultCsId } = await this.buildDefaultCvhtMapping();

    const programType: 'JLPT' | 'KAIWA' = dto.program_type?.toUpperCase() === 'JLPT' ? 'JLPT' : 'KAIWA';
    const flowType: SyncFlowType = isJlptTeacherSyncFlow(dto.flow_type, programType)
      ? 'JLPT_LEARNING_LOG' : dto.flow_type || 'STUDENT_MASTER';
    if (flowType === 'STUDENT_MASTER' && dto.filter_config) studentMasterFilter(dto.filter_config, programType);
    if ((flowType === 'JLPT_LEARNING_LOG' || flowType === 'JLPT_CARE') && programType !== 'JLPT') {
      throw new AppError(400, 'Luồng này chỉ áp dụng cho chương trình JLPT');
    }
    const spreadsheetUrl = dto.spreadsheet_url?.trim() || null;
    const spreadsheetId = this.extractSpreadsheetId(spreadsheetUrl);
    const sheetGid = this.extractSheetGid(spreadsheetUrl);

    const sourceType: SyncSourceType =
      dto.source_type || (spreadsheetUrl ? 'GOOGLE_SHEET' : 'LOCAL_FILE');

    let defaultSheetName = 'Tổng';
    if (flowType === 'STUDENT_MASTER' || flowType === 'JLPT_CARE') {
      defaultSheetName = programType === 'JLPT' ? 'Data JLPT_Inhouse' : 'Tổng';
    } else if (flowType === 'CSKH_ATTENDANCE') {
      defaultSheetName = programType === 'JLPT' ? 'Chấm buổi' : '3.Chấm buổi';
    } else if (flowType === 'TEACHER_ATTENDANCE' || flowType === 'JLPT_LEARNING_LOG') {
      defaultSheetName = `${dto.sync_year || 2026} スケジュール`;
    } else if (flowType === 'STUDY_REPORT') {
      defaultSheetName = programType === 'JLPT' ? 'Chuyên cần HV' : '会話 3 - 学習レポート';
    }

    const sheetName = (dto.sheet_name || defaultSheetName).trim();
    const rawCode =
      dto.code?.trim().toUpperCase() ||
      `${flowType.slice(0, 3)}_${programType}_${Date.now().toString(36).toUpperCase()}`;
    if (teacherAttendanceSourceIdentity(rawCode)) throw new AppError(400, 'Mã nguồn này do danh mục giáo viên quản lý.');
    if (isTeacherAttendanceSource({ flow_type: flowType, program_type: programType }) && dto.target_teacher_code?.trim()) {
      const teacher = await prisma.teacher.findUnique({ where: { code: dto.target_teacher_code.trim() }, select: teacherAttendanceProfileSelect });
      if (teacherTeachesProgram(teacher, programType)) {
        throw new AppError(409, 'Giáo viên đã có nguồn theo chương trình. Hãy gắn file hoặc link vào nguồn trong Điểm danh GV.');
      }
    }

    const syncYear =
      flowType === 'CSKH_ATTENDANCE' || flowType === 'TEACHER_ATTENDANCE' || flowType === 'JLPT_LEARNING_LOG'
        ? dto.sync_year || 2026
        : dto.sync_year ?? null;

    const defaultHeaderRow =
      flowType === 'JLPT_LEARNING_LOG'
        ? 1
        : flowType === 'STUDY_REPORT'
          ? programType === 'JLPT'
            ? 4
            : 1
          : sheetName === '1.Chăm sóc'
            ? 3
            : 2;

    if (dto.enabled !== undefined && typeof dto.enabled !== 'boolean') {
      throw new AppError(400, 'Trạng thái đồng bộ tự động phải là true hoặc false');
    }
    const enabled = dto.enabled === true;
    if (enabled && !this.canAutoSync({ sheet_name: sheetName, spreadsheet_url: spreadsheetUrl,
      local_file_path: dto.local_file_path }, sourceType)) {
      throw new AppError(400, 'Cần cấu hình link Google Sheets hoặc file Excel mà máy chủ đọc được.');
    }
    const data = {
        code: rawCode,
        name: (dto.name || `Đồng bộ ${programType} - ${sheetName}`).trim(),
        flow_type: flowType,
        source_type: sourceType,
        program_type: programType,
        spreadsheet_url: spreadsheetUrl,
        spreadsheet_id: spreadsheetId,
        sheet_gid: sheetGid,
        local_file_path: dto.local_file_path || null,
        sheet_name: sheetName,
        setting_sheet_name: dto.setting_sheet_name ?? (programType === 'JLPT' && flowType === 'STUDENT_MASTER' ? 'Setting' : null),
        header_row: dto.header_row || defaultHeaderRow,
        sync_year: syncYear,
        filter_config: (dto.filter_config || {}) as Prisma.InputJsonValue,
        target_student_external_id: dto.target_student_external_id?.trim() || null,
        target_student_name: dto.target_student_name?.trim() || null,
        target_class_code: dto.target_class_code?.trim() || null,
        target_teacher_code: dto.target_teacher_code?.trim() || null,
        cvht_mapping: (dto.cvht_mapping || mapping) as Prisma.InputJsonValue,
        default_cs_id: dto.default_cs_id || defaultCsId,
        sync_interval_minutes: dto.sync_interval_minutes || 30,
        enabled,
        last_status: 'IDLE',
    };
    const created = enabled ? await prisma.$transaction(async tx => {
      const config = await tx.googleSheetSyncConfig.create({ data });
      await this.saveScheduleActor(tx, config.id, userId);
      return config;
    }) : await prisma.googleSheetSyncConfig.create({ data });

    await this.setSourceType(created.code, sourceType, userId);
    return created;
  }

  /**
   * DELETE /api/v1/imports/sheet-sync/configs/:code
   */
  public async deleteConfig(idOrCode: string | number) {
    const existing = await this.findConfigByIdOrCode(idOrCode);
    if (getKaiwaCvhtSource(existing.code)) throw new AppError(400, 'Nguồn CVHT mặc định không thể xóa.');
    if (teacherAttendanceSourceIdentity(existing.code) ||
      teacherTeachesProgram(await this.getTeacherSourceProfile(existing), existing.program_type)) {
      throw new AppError(400, 'Nguồn điểm danh này được quản lý theo danh mục giáo viên.');
    }
    await prisma.googleSheetSyncConfig.delete({
      where: { id: existing.id },
    });
    return { deleted: true, id: existing.id, code: existing.code };
  }

  /**
   * POST /api/v1/imports/sheet-sync/configs/bulk-links
   * Bulk paste & validate multiple Google Sheet links
   */
  public async bulkPasteLinks(dto: BulkLinksDTO, userId?: number, actor?: AuthUser) {
    await this.ensureDefaultConfigs();
    const { mapping, defaultCsId } = await this.buildDefaultCvhtMapping();
    const programType: 'JLPT' | 'KAIWA' = dto.program_type?.toUpperCase() === 'JLPT' ? 'JLPT' : 'KAIWA';
    const isJlptTeacher = isJlptTeacherSyncFlow(dto.flow_type, programType);
    const flowType: SyncFlowType = isJlptTeacher ? 'JLPT_LEARNING_LOG' : dto.flow_type || 'STUDY_REPORT';
    if ((flowType === 'JLPT_CARE' || isJlptTeacher) && programType !== 'JLPT') {
      throw new AppError(400, 'Luồng này chỉ áp dụng cho chương trình JLPT.');
    }
    const isTeacher = flowType === 'TEACHER_ATTENDANCE' || isJlptTeacher;
    const linkKey = (id: string, gid?: string | null) => isJlptTeacher ? id : `${id}::${gid || ''}`;

    interface RawCandidate {
      lineNumber: number;
      url: string;
      name?: string;
      sheet_name?: string;
      target_student_external_id?: string;
      target_student_name?: string;
      target_class_code?: string;
      target_teacher_code?: string;
    }

    const candidates: RawCandidate[] = [];

    if (Array.isArray(dto.items) && dto.items.length > 0) {
      dto.items.forEach((it, idx) => {
        candidates.push({
          lineNumber: idx + 1,
          url: (it.url || '').trim(),
          name: it.name,
          sheet_name: it.sheet_name,
          target_student_external_id: it.target_student_external_id,
          target_student_name: it.target_student_name,
          target_class_code: it.target_class_code,
          target_teacher_code: it.target_teacher_code,
        });
      });
    } else if (dto.raw_text) {
      const lines = dto.raw_text.split(/\r?\n/);
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        const urlMatch = trimmed.match(/https?:\/\/[^\s|,;]+/i);
        const url = urlMatch ? urlMatch[0].trim() : trimmed;
        const rest = trimmed.replace(url, '').trim();
        const parts = rest
          .split(/[\t|,;]+/)
          .map((p) => p.trim())
          .filter(Boolean);

        let extId: string | undefined;
        let stuName: string | undefined;
        let clsCode: string | undefined;
        let teacherCode: string | undefined;

        for (const p of parts) {
          if (isTeacher && !teacherCode && /^GV[A-Z0-9_-]{1,18}$/i.test(p)) {
            teacherCode = p.toUpperCase();
          } else if (/^\d{6,15}$/.test(p) && !extId) {
            extId = p;
          } else if (/^[A-Z0-9_]{4,20}$/i.test(p) && /\d/.test(p) && !clsCode) {
            clsCode = p;
          } else if (!stuName) {
            stuName = p;
          }
        }

        candidates.push({
          lineNumber: idx + 1,
          url,
          target_student_external_id: extId,
          target_student_name: stuName,
          target_class_code: clsCode,
          target_teacher_code: teacherCode,
        });
      });
    }

    const configs = isTeacher
      ? (await this.loadSourceCatalog()).configs.filter(cfg => cfg.flow_type === flowType && cfg.program_type === programType)
      : await prisma.googleSheetSyncConfig.findMany({ where: { flow_type: flowType, program_type: programType } });
    const existingConfigs = actor ? await this.filterKaiwaStudyReportSources(configs, actor, true) : configs;
    const existingBySheetId = new Map<string, (typeof existingConfigs)[number]>();
    const existingByTeacher = new Map<string, (typeof existingConfigs)[number]>();
    const existingByCode = new Map(existingConfigs.map(config => [config.code, config]));
    for (const c of existingConfigs) {
      if (getKaiwaCvhtSource(c.code)) continue;
      if (isTeacher && c.target_teacher_code) {
        const key = c.target_teacher_code.trim().toUpperCase();
        if (!existingByTeacher.has(key)) existingByTeacher.set(key, c);
        continue;
      }
      const sid = c.spreadsheet_id || this.extractSpreadsheetId(c.spreadsheet_url);
      if (sid) existingBySheetId.set(linkKey(sid, c.sheet_gid), c);
    }

    const students = await prisma.student.findMany({
      where: { deleted_at: null },
      include: {
        enrollments: {
          include: {
            package: true,
            enrollment_classes: { include: { class: { select: LEGACY_CLASS_SCALAR_SELECT } } },
          },
        },
      },
    });
    const studentByExtId = new Map(
      students.filter((s) => s.external_id).map((s) => [s.external_id!, s])
    );

    const seenInBatch = new Set<string>();
    const validatedItems: Array<Record<string, any>> = [];

    for (const cand of candidates) {
      const sheetId = this.extractSpreadsheetId(cand.url);
      const gid = this.extractSheetGid(cand.url);
      const invalidUrl = !sheetId;
      const teacherCode = cand.target_teacher_code?.trim() || null;
      const teacherKey = isTeacher ? teacherCode?.toUpperCase() : undefined;
      const batchKey = teacherKey ?? (sheetId ? linkKey(sheetId, gid) : cand.url);
      const dupBatch = Boolean(sheetId && seenInBatch.has(batchKey));
      if (sheetId) seenInBatch.add(batchKey);

      const existing = sheetId ? (teacherKey ? existingByTeacher.get(teacherKey) : existingBySheetId.get(batchKey)) : undefined;
      const alreadyExists = Boolean(existing);

      let extId = cand.target_student_external_id?.trim() || null;
      let stuName = cand.target_student_name?.trim() || null;
      let clsCode = cand.target_class_code?.trim() || null;

      let studentMatched = false;
      let matchedStudentId: number | null = null;
      if (extId && studentByExtId.has(extId)) {
        const stu = studentByExtId.get(extId)!;
        studentMatched = true;
        matchedStudentId = stu.id;
        if (!stuName) stuName = stu.full_name;
        const enr = stu.enrollments.find((e) => e.program_type === programType) || stu.enrollments[0];
        if (!clsCode && enr) {
          clsCode = enr.enrollment_classes?.[0]?.class?.class_code || enr.package?.code || null;
        }
      }

      const resolvedName =
        cand.name?.trim() ||
        (stuName ? `Báo cáo ${programType} - ${stuName}` : null) ||
        (clsCode ? `Đồng bộ ${programType} - Lớp ${clsCode}` : null) ||
        (teacherCode ? `Điểm danh GV ${programType} - ${teacherCode}` : null) ||
        `Nguồn ${programType} #${cand.lineNumber}`;

      let message = 'Hợp lệ, sẵn sàng thêm';
      if (invalidUrl) message = 'Link Google Sheet không hợp lệ (thiếu /spreadsheets/d/...)';
      else if (dupBatch) message = 'Trùng lặp link ngay trong danh sách vừa dán';
      else if (alreadyExists) message = `Đã tồn tại trong hệ thống (${existing?.code}) — sẽ cập nhật nếu xác nhận`;
      else if (extId && !studentMatched) message = `Mã HV ${extId} chưa có trên Web (vẫn có thể lưu cấu hình)`;

      const status: 'VALID' | 'DUPLICATE' | 'INVALID_URL' = invalidUrl
        ? 'INVALID_URL'
        : dupBatch || alreadyExists
        ? 'DUPLICATE'
        : 'VALID';

      validatedItems.push({
        lineNumber: cand.lineNumber,
        rawLine: cand.url,
        status,
        url: cand.url,
        spreadsheetUrl: cand.url,
        spreadsheet_id: sheetId,
        spreadsheetId: sheetId,
        sheet_gid: gid,
        valid: !invalidUrl && !dupBatch,
        duplicate_in_batch: dupBatch,
        already_exists: alreadyExists,
        invalid_url: invalidUrl,
        student_matched: studentMatched,
        matchedStudentId,
        existingConfigCode: existing?.code || null,
        target_student_external_id: extId,
        studentExternalId: extId,
        target_student_name: stuName,
        studentName: stuName,
        target_class_code: clsCode,
        classCode: clsCode,
        target_teacher_code: teacherCode,
        teacherCode: teacherCode,
        resolved_name: resolvedName,
        message,
      });
    }

    if (dto.mode === 'VALIDATE_ONLY') {
      return {
        mode: 'VALIDATE_ONLY',
        totalCount: validatedItems.length,
        totalLines: validatedItems.length,
        validCount: validatedItems.filter((i) => i.valid).length,
        invalidCount: validatedItems.filter((i) => i.invalid_url).length,
        duplicateCount: validatedItems.filter((i) => i.duplicate_in_batch || i.already_exists).length,
        items: validatedItems,
      };
    }

    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const createdConfigs: any[] = [];

    for (const item of validatedItems) {
      if (!item.valid || !item.spreadsheet_id) {
        skippedCount++;
        continue;
      }

      const existing = existingByCode.get(item.existingConfigCode);
      const defaultSheet =
        flowType === 'STUDY_REPORT'
          ? programType === 'JLPT'
            ? 'Chuyên cần HV'
            : '会話 3 - 学習レポート'
          : isTeacher
            ? `${dto.sync_year || 2026} スケジュール`
            : flowType === 'CSKH_ATTENDANCE'
              ? programType === 'JLPT'
                ? 'Chấm buổi'
                : '3.Chấm buổi'
              : programType === 'JLPT'
                ? 'Data JLPT_Inhouse'
                : 'Tổng';

      if (existing) {
        const upd = await prisma.googleSheetSyncConfig.update({
          where: { id: existing.id },
          data: {
            name: isTeacher && existing.target_teacher_code ? existing.name : item.resolved_name || existing.name,
            spreadsheet_url: item.url,
            spreadsheet_id: item.spreadsheet_id,
            sheet_gid: item.sheet_gid,
            source_type: 'GOOGLE_SHEET',
            ...(isJlptTeacher && dto.sync_year ? { sync_year: dto.sync_year } : {}),
            target_student_external_id: item.target_student_external_id || existing.target_student_external_id,
            target_student_name: item.target_student_name || existing.target_student_name,
            target_class_code: item.target_class_code || existing.target_class_code,
            target_teacher_code: existing.target_teacher_code || item.target_teacher_code,
            enabled: this.canAutoSync({ ...existing, spreadsheet_url: item.url }, 'GOOGLE_SHEET') && existing.enabled,
          },
        });
        await this.setSourceType(upd.code, 'GOOGLE_SHEET', userId);
        createdConfigs.push(upd);
        updatedCount++;
      } else {
        const code = `${flowType.slice(0, 2)}_${programType}_${item.target_student_external_id || item.spreadsheet_id.slice(0, 6)}_${Date.now().toString(36).slice(-3)}`.toUpperCase();
        const created = await prisma.googleSheetSyncConfig.create({
          data: {
            code,
            name: item.resolved_name,
            flow_type: flowType,
            source_type: 'GOOGLE_SHEET',
            program_type: programType,
            spreadsheet_url: item.url,
            spreadsheet_id: item.spreadsheet_id,
            sheet_gid: item.sheet_gid,
            sheet_name: defaultSheet,
            header_row: isJlptTeacher ? 1 : flowType === 'STUDY_REPORT' ? (programType === 'JLPT' ? 4 : 1) : 2,
            sync_year:
              flowType === 'CSKH_ATTENDANCE' || isTeacher
                ? dto.sync_year || 2026
                : null,
            target_student_external_id: item.target_student_external_id,
            target_student_name: item.target_student_name,
            target_class_code: item.target_class_code,
            target_teacher_code: item.target_teacher_code,
            cvht_mapping: mapping as Prisma.InputJsonValue,
            default_cs_id: defaultCsId,
            sync_interval_minutes: dto.sync_interval_minutes || 30,
            enabled: false,
            last_status: 'IDLE',
          },
        });
        await this.setSourceType(code, 'GOOGLE_SHEET', userId);
        createdConfigs.push(created);
        createdCount++;
      }
    }

    return {
      mode: 'CREATE',
      totalCount: validatedItems.length,
      totalLines: validatedItems.length,
      validCount: validatedItems.filter((i) => i.valid).length,
      invalidCount: validatedItems.filter((i) => i.invalid_url).length,
      duplicateCount: validatedItems.filter((i) => i.duplicate_in_batch || i.already_exists).length,
      createdCount,
      updatedCount,
      skippedCount,
      items: validatedItems,
      createdConfigs,
    };
  }

  /**
   * PUT /api/v1/imports/sheet-sync/configs/:code
   */
  public async updateConfig(idOrCode: string, dto: UpdateSyncConfigDTO, userId?: number) {
    const existing = await this.findConfigByIdOrCode(idOrCode);
    if (dto.enabled !== undefined && typeof dto.enabled !== 'boolean') {
      throw new AppError(400, 'Trạng thái đồng bộ tự động phải là true hoặc false');
    }
    if (dto.enabled === false && Object.keys(dto).length === 1) {
      return prisma.googleSheetSyncConfig.update({ where: { id: existing.id }, data: { enabled: false } });
    }
    if (existing.last_status === 'SYNCING') throw new AppError(409, 'Không sửa cấu hình khi đang đồng bộ');
    const nextProgram = existing.program_type;
    if (dto.program_type !== undefined && String(dto.program_type).toUpperCase() !== nextProgram.toUpperCase()) {
      throw new AppError(400, 'Không thể đổi chương trình của nguồn đã lưu.');
    }
    const requestedFlow = dto.flow_type ?? existing.flow_type;
    const nextFlow = isJlptTeacherSyncFlow(requestedFlow, nextProgram) ? 'JLPT_LEARNING_LOG' : requestedFlow;
    const managedTeacher = teacherAttendanceSourceIdentity(existing.code)
      || teacherTeachesProgram(await this.getTeacherSourceProfile(existing), existing.program_type);
    if (managedTeacher) {
      if (nextFlow !== existing.flow_type
        || (dto.target_teacher_code !== undefined
          && dto.target_teacher_code?.trim().toUpperCase() !== existing.target_teacher_code?.trim().toUpperCase())) {
        throw new AppError(400, 'Loại luồng và mã giáo viên được lấy từ danh mục Giáo viên.');
      }
      dto = { ...dto, target_teacher_code: existing.target_teacher_code };
    } else if (dto.target_teacher_code?.trim()
      && isTeacherAttendanceSource({ flow_type: nextFlow, program_type: nextProgram })) {
      const teacher = await prisma.teacher.findUnique({
        where: { code: dto.target_teacher_code.trim() }, select: teacherAttendanceProfileSelect,
      });
      if (teacherTeachesProgram(teacher, nextProgram)) {
        throw new AppError(409, 'Hãy gắn file hoặc link vào nguồn hiện có của giáo viên trong Điểm danh GV.');
      }
    }
    const scopedCvht = getKaiwaCvhtSource(existing.code);
    if (scopedCvht && (nextFlow !== scopedCvht.flowType
      || (dto.sheet_name ?? existing.sheet_name) !== scopedCvht.sheetName
      || dto.default_cs_id !== undefined || dto.cvht_mapping !== undefined)) {
      throw new AppError(400, 'Nguồn CVHT đã cố định loại luồng, tab dữ liệu và mã CVHT.');
    }
    if (nextFlow === 'STUDENT_MASTER' && dto.filter_config) studentMasterFilter(dto.filter_config, nextProgram);
    if (kaiwaStudyReportStudentId(existing.code) && (nextFlow !== 'STUDY_REPORT' || nextProgram !== 'KAIWA')) {
      throw new AppError(400, 'Nguồn của học viên phải dùng luồng Báo cáo học tập Kaiwa');
    }
    if ((nextFlow === 'JLPT_LEARNING_LOG' || nextFlow === 'JLPT_CARE') && nextProgram !== 'JLPT') {
      throw new AppError(400, 'Luồng này chỉ áp dụng cho chương trình JLPT');
    }
    if (existing.code === 'JLPT_CARE' && nextFlow !== 'JLPT_CARE') {
      throw new AppError(400, 'Nguồn Nội dung chăm sóc JLPT phải dùng luồng chăm sóc JLPT.');
    }
    const upperCode = existing.code.toUpperCase();

    const sourceTypeMap = await this.getSourceTypeMap();
    const nextSpreadsheetUrl = dto.spreadsheet_url !== undefined ? dto.spreadsheet_url : existing.spreadsheet_url;
    const nextLocalFilePath = dto.local_file_path !== undefined ? dto.local_file_path : existing.local_file_path;
    const nextSheetName = dto.sheet_name !== undefined ? dto.sheet_name : existing.sheet_name;
    const effectiveSourceType =
      dto.source_type ||
      this.resolveConfigSourceType(
        {
          code: upperCode,
          source_type: existing.source_type,
          spreadsheet_url: nextSpreadsheetUrl,
          local_file_path: nextLocalFilePath,
        },
        sourceTypeMap
      );

    const spreadsheetId =
      dto.spreadsheet_url !== undefined
        ? this.extractSpreadsheetId(dto.spreadsheet_url)
        : existing.spreadsheet_id;
    const sheetGid =
      dto.spreadsheet_url !== undefined
        ? this.extractSheetGid(dto.spreadsheet_url)
        : existing.sheet_gid;

    const shouldEnable = dto.enabled ?? existing.enabled;
    if (shouldEnable && !this.canAutoSync({
      sheet_name: nextSheetName, spreadsheet_url: nextSpreadsheetUrl, local_file_path: nextLocalFilePath,
    }, effectiveSourceType)) {
      throw new AppError(400, 'Cần cấu hình link Google Sheets hoặc file Excel mà máy chủ đọc được.');
    }
    const data: Prisma.GoogleSheetSyncConfigUpdateInput = {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(nextFlow !== existing.flow_type ? { flow_type: nextFlow } : {}),
        source_type: effectiveSourceType,
        ...(dto.spreadsheet_url !== undefined
          ? { spreadsheet_url: dto.spreadsheet_url, spreadsheet_id: spreadsheetId, sheet_gid: sheetGid }
          : {}),
        ...(dto.local_file_path !== undefined ? { local_file_path: dto.local_file_path } : {}),
        ...(dto.sheet_name !== undefined ? { sheet_name: dto.sheet_name } : {}),
        ...(dto.setting_sheet_name !== undefined ? { setting_sheet_name: dto.setting_sheet_name } : {}),
        ...(dto.header_row !== undefined ? { header_row: dto.header_row } : {}),
        ...(dto.sync_year !== undefined ? { sync_year: dto.sync_year } : {}),
        ...(dto.filter_config !== undefined ? { filter_config: dto.filter_config as Prisma.InputJsonValue } : {}),
        ...(dto.target_student_external_id !== undefined
          ? { target_student_external_id: dto.target_student_external_id }
          : {}),
        ...(dto.target_student_name !== undefined ? { target_student_name: dto.target_student_name } : {}),
        ...(dto.target_class_code !== undefined ? { target_class_code: dto.target_class_code } : {}),
        ...(dto.target_teacher_code !== undefined ? { target_teacher_code: dto.target_teacher_code } : {}),
        ...(dto.cvht_mapping !== undefined ? { cvht_mapping: dto.cvht_mapping as Prisma.InputJsonValue } : {}),
        ...(dto.default_cs_id !== undefined ? { default_cs_id: dto.default_cs_id } : {}),
        ...(dto.sync_interval_minutes !== undefined ? { sync_interval_minutes: dto.sync_interval_minutes } : {}),
        ...(dto.enabled !== undefined ? { enabled: dto.enabled } : {}),
    };
    const write = async (db: Prisma.TransactionClient) => {
      const result = await db.googleSheetSyncConfig.updateMany({
        where: { id: existing.id, updated_at: existing.updated_at, OR: [{ last_status: null }, { last_status: { not: 'SYNCING' } }] },
        data,
      });
      if (!result.count) throw new AppError(409, 'Cấu hình vừa thay đổi hoặc đang đồng bộ. Vui lòng tải lại.');
      if (shouldEnable) await this.saveScheduleActor(db, existing.id, userId);
      return db.googleSheetSyncConfig.findUniqueOrThrow({ where: { id: existing.id } });
    };
    const updated = await prisma.$transaction(write);
    if (dto.source_type === 'GOOGLE_SHEET' || dto.source_type === 'LOCAL_FILE') {
      await this.setSourceType(upperCode, dto.source_type, userId);
    }

    return {
      ...updated,
      source_type: effectiveSourceType,
    };
  }

  /**
   * POST /api/v1/imports/sheet-sync/configs/:code/upload-file
   */
  public async saveUploadedLocalFile(
    idOrCode: string,
    file: Express.Multer.File,
    userId?: number
  ): Promise<{ local_file_path: string; file_name: string; config: any }> {
    const existing = await this.findConfigByIdOrCode(idOrCode);
    if (existing.last_status === 'SYNCING') throw new AppError(409, 'Không thay file khi đang đồng bộ');
    const upperCode = existing.code.toUpperCase();

    const safeOriginal = path
      .basename(file.originalname || `sync_${upperCode.toLowerCase()}.xlsx`)
      .replace(/[^a-zA-Z0-9._-À-ɏḀ-ỿ ]/g, '_');

    const rootCandidates = [
      path.resolve(process.cwd(), '..', 'docs/data/hoc_vien'),
      path.resolve(process.cwd(), 'docs/data/hoc_vien'),
      path.resolve(process.cwd(), 'uploads/sheet-sync'),
    ];
    const rootDir = rootCandidates.find((d) => fs.existsSync(path.dirname(d))) || rootCandidates[0];
    const sourceDir = getKaiwaCvhtSource(upperCode) ? upperCode
      : isTeacherAttendanceSource(existing) ? `teacher-source-${existing.id}` : `sync-source-${existing.id}`;
    const targetDir = path.join(rootDir, sourceDir);
    fs.mkdirSync(targetDir, { recursive: true });

    const destPath = path.join(targetDir, safeOriginal);
    fs.writeFileSync(destPath, file.buffer);

    const relPath = ['docs/data/hoc_vien', sourceDir, safeOriginal].filter(Boolean).join('/');
    await this.setSourceType(upperCode, 'LOCAL_FILE', userId);
    const updated = await prisma.googleSheetSyncConfig.update({
      where: { id: existing.id },
      data: {
        source_type: 'LOCAL_FILE',
        local_file_path: relPath,
        last_file_hash: null,
      },
    });

    return {
      local_file_path: relPath,
      file_name: safeOriginal,
      config: {
        ...updated,
        source_type: 'LOCAL_FILE' as SyncSourceType,
      },
    };
  }

  private async fetchWorkbookBufferViaSheetsApi(
    sheetId: string,
    accessToken: string,
    preferredSheets: string[]
  ): Promise<Buffer> {
    const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}?fields=sheets.properties.title`;
    const metaResp = await fetch(metaUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!metaResp.ok) {
      const errText = await metaResp.text().catch(() => '');
      if (metaResp.status === 403 || metaResp.status === 404) {
        throw new AppError(
          403,
          `Không có quyền truy cập file Google Sheet (${sheetId}). Vui lòng mở Google Sheet -> bấm Chia sẻ (Share) -> cấp quyền Người xem (Viewer) hoặc Người chỉnh sửa (Editor) cho email Service Account.`
        );
      }
      throw new AppError(400, `Lỗi đọc Google Sheets API (${sheetId}): ${errText || metaResp.statusText}`);
    }

    const meta = (await metaResp.json()) as { sheets?: Array<{ properties?: { title?: string } }> };
    const availableTitles = (meta.sheets || [])
      .map((s) => s.properties?.title)
      .filter((t): t is string => Boolean(t));

    const wantedSet = new Set(preferredSheets.map((s) => s.trim().toLowerCase()));
    let sheetsToFetch = preferredSheets.length === 0
      ? availableTitles
      : availableTitles.filter((t) => wantedSet.has(t.trim().toLowerCase()));
    if (sheetsToFetch.length === 0) {
      sheetsToFetch = availableTitles.slice(0, 3);
    }

    const params = new URLSearchParams();
    params.set('valueRenderOption', 'UNFORMATTED_VALUE');
    params.set('dateTimeRenderOption', 'SERIAL_NUMBER');
    for (const title of sheetsToFetch) {
      params.append('ranges', `'${title.replace(/'/g, "''")}'!A1:ZZ10000`);
    }

    const valuesUrl = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values:batchGet?${params.toString()}`;
    const valResp = await fetch(valuesUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!valResp.ok) {
      const errText = await valResp.text().catch(() => '');
      throw new AppError(400, `Không thể tải dữ liệu các tab từ Google Sheets API (${sheetId}): ${errText}`);
    }

    const valData = (await valResp.json()) as {
      valueRanges?: Array<{ range?: string; values?: any[][] }>;
    };

    const wb = new ExcelJS.Workbook();
    const valueRanges = valData.valueRanges || [];
    for (let i = 0; i < sheetsToFetch.length; i++) {
      const sheetTitle = sheetsToFetch[i];
      const rows = valueRanges[i]?.values || [];
      const ws = wb.addWorksheet(sheetTitle);
      if (rows.length > 0) {
        ws.addRows(rows);
      }
    }

    const out = await wb.xlsx.writeBuffer();
    return Buffer.from(out);
  }

  private async loadWorkbookBuffer(config: {
    source_type?: string | null;
    spreadsheet_url?: string | null;
    spreadsheet_id?: string | null;
    local_file_path?: string | null;
    sheet_name?: string;
    setting_sheet_name?: string | null;
    program_type?: string;
    flow_type?: string;
  }): Promise<{ buffer: Buffer; sourceLabel: string }> {
    const useGoogleSheet = config.source_type !== 'LOCAL_FILE';
    const sheetId = useGoogleSheet
      ? config.spreadsheet_id || this.extractSpreadsheetId(config.spreadsheet_url)
      : null;
    if (sheetId) {
      const { key: saKey } = await this.getServiceAccountKey();

      if (saKey) {
        const accessToken = await this.getGoogleAccessToken(saKey);
        const authHeaders = { Authorization: `Bearer ${accessToken}` };
        const driveUrls = [
          `https://www.googleapis.com/drive/v3/files/${sheetId}/export?mimeType=application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`,
          `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=xlsx`,
          `https://www.googleapis.com/drive/v3/files/${sheetId}?alt=media&supportsAllDrives=true`,
        ];

        for (const url of driveUrls) {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 25000);
          try {
            const resp = await fetch(url, { headers: authHeaders, signal: controller.signal });
            clearTimeout(timeout);
            if (resp.ok) {
              const arrayBuf = await resp.arrayBuffer();
              const buf = Buffer.from(arrayBuf);
              if (buf.length > 100 && buf[0] === 0x50 && buf[1] === 0x4b) {
                return { buffer: buf, sourceLabel: `GoogleSheet:${sheetId}` };
              }
            }
          } catch {
            clearTimeout(timeout);
          }
        }

        const preferredSheets = this.getTargetSheetNamesForConfig(config);
        const sheetsApiBuf = await this.fetchWorkbookBufferViaSheetsApi(sheetId, accessToken, preferredSheets);
        return { buffer: sheetsApiBuf, sourceLabel: `GoogleSheetsAPI:${sheetId}` };
      }

      const exportUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=xlsx`;
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 20000);
        const resp = await fetch(exportUrl, { signal: controller.signal });
        clearTimeout(timeout);
        if (resp.ok) {
          const arrayBuf = await resp.arrayBuffer();
          const buf = Buffer.from(arrayBuf);
          if (buf.length > 100 && buf[0] === 0x50 && buf[1] === 0x4b) {
            return { buffer: buf, sourceLabel: exportUrl };
          }
        }
        throw new AppError(
          403,
          `File Google Sheet (${sheetId}) đang để chế độ Riêng tư (chỉ người có quyền mới xem được). Vui lòng cấu hình Google Service Account JSON ở khung phía trên rồi Share quyền Xem cho email Service Account đó.`
        );
      } catch (err: any) {
        if (err instanceof AppError) throw err;
        if (config.flow_type === 'JLPT_LEARNING_LOG' || config.flow_type === 'JLPT_CARE') {
          throw new AppError(502, 'Không đọc được file Google Sheets đã cấu hình.');
        }
        log.warn(`Failed to download Google Sheet (${sheetId}), falling back to local file`, {
          error: err?.message || String(err),
        });
      }
    } else if (config.source_type === 'GOOGLE_SHEET' && (!config.local_file_path ||
      config.flow_type === 'JLPT_LEARNING_LOG' || config.flow_type === 'JLPT_CARE')) {
      throw new AppError(400, 'Vui lòng nhập Link Google Sheet hợp lệ');
    }

    const cleanedLocalPath = (config.local_file_path || '').trim().replace(/^["']|["']$/g, '');
    if (!cleanedLocalPath) {
      throw new AppError(400, 'Chưa cấu hình đường dẫn file local hoặc Google Sheet URL hợp lệ');
    }

    const candidates = path.isAbsolute(cleanedLocalPath)
      ? [cleanedLocalPath]
      : [
          path.resolve(process.cwd(), cleanedLocalPath),
          path.resolve(process.cwd(), '..', cleanedLocalPath),
          path.resolve(__dirname, '../../../../', cleanedLocalPath),
        ];

    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        const buffer = fs.readFileSync(candidate);
        return { buffer, sourceLabel: path.basename(candidate) };
      }
    }

    throw new AppError(404, `Không tìm thấy file dữ liệu nguồn tại: ${cleanedLocalPath}`);
  }

  private getTargetSheetNamesForConfig(config: {
    flow_type?: string | null;
    program_type?: string | null;
    sheet_name?: string | null;
    setting_sheet_name?: string | null;
  }): string[] {
    const flowType = (config.flow_type || 'STUDENT_MASTER').toUpperCase();
    const programType = (config.program_type || 'KAIWA').toUpperCase();
    const sheetName = config.sheet_name || '';

    if (flowType === 'STUDENT_MASTER') {
      return programType === 'JLPT'
        ? [sheetName || 'Data JLPT_Inhouse', config.setting_sheet_name || 'Setting']
        : [sheetName || 'Tổng', '1.Chăm sóc'];
    }
    if (flowType === 'JLPT_CARE') return [sheetName || 'Data JLPT_Inhouse'];
    if (flowType === 'CSKH_ATTENDANCE') {
      return [sheetName || (programType === 'JLPT' ? 'Chấm buổi' : '3.Chấm buổi')];
    }
    if (flowType === 'TEACHER_ATTENDANCE') {
      return [sheetName || '2026 スケジュール', 'Info', 'Infoー情報', 'Setting'];
    }
    if (flowType === 'JLPT_LEARNING_LOG') {
      return [];
    }
    if (flowType === 'STUDY_REPORT' && programType === 'JLPT') {
      return [sheetName || 'Chuyên cần HV'];
    }
    // STUDY_REPORT: load all sheets or preferred sheet
    return sheetName ? [sheetName] : [];
  }

  /* ==========================================================================
   * PREVIEW ENGINE (POST /api/v1/imports/sheet-sync/configs/:code/preview)
   * ========================================================================== */

  public async previewConfig(
    idOrCode: string,
    options?: {
      sync_year?: number | null;
      filter_config?: SyncFilterConfig;
      limit?: number;
      actorId?: number;
      scheduled?: boolean;
    }
  ): Promise<SheetSyncPreviewResponse> {
    const config = await this.findConfigByIdOrCode(idOrCode);
    this.assertLegacyTeacherFlow(config);
    const teacher = await this.checkTeacherSourceProgram(config);
    const cvhtOwner = this.kaiwaCvhtOwner(config);
    const sourceTypeMap = await this.getSourceTypeMap();
    const effectiveSourceType = this.resolveConfigSourceType(config, sourceTypeMap);

    const { buffer, sourceLabel } = await this.loadWorkbookBuffer({
      ...config,
      source_type: effectiveSourceType,
      ...(options?.scheduled && effectiveSourceType === 'GOOGLE_SHEET' ? { local_file_path: null } : {}),
    });
    const fileHash = this.sha256(buffer);

    const flowType = (config.flow_type || 'STUDENT_MASTER').toUpperCase() as SyncFlowType;
    const programType = (config.program_type?.toUpperCase() === 'JLPT' ? 'JLPT' : 'KAIWA') as 'JLPT' | 'KAIWA';
    const effectiveSyncYear =
      options?.sync_year !== undefined
        ? options.sync_year
        : config.sync_year ?? (flowType === 'CSKH_ATTENDANCE' || flowType === 'TEACHER_ATTENDANCE' ? 2026 : null);

    const storedFilter =
      config.filter_config && typeof config.filter_config === 'object'
        ? (config.filter_config as SyncFilterConfig)
        : {};
    const effectiveFilter: SyncFilterConfig = {
      ...storedFilter,
      ...(options?.filter_config || {}),
    };
    if (flowType === 'STUDENT_MASTER') studentMasterFilter(effectiveFilter, programType);

    const targetSheets =
      flowType === 'STUDY_REPORT' && programType !== 'JLPT'
        ? undefined
        : this.getTargetSheetNamesForConfig(config);
    const workbook = await loadOptimizedWorkbook(buffer, targetSheets);
    if (cvhtOwner && !workbook.getWorksheet(config.sheet_name)) {
      throw new AppError(400, `Không tìm thấy tab ${config.sheet_name}.`);
    }

    let session: CachedPreviewSession;

    if (flowType === 'JLPT_LEARNING_LOG') {
      if (!effectiveSyncYear) throw new AppError(400, 'Cần chọn năm lịch NKHT trong cấu hình hoặc preview');
      const jlptPreview = await new JlptWorkbookService().previewLegacySync(buffer, effectiveSyncYear, {
        months: effectiveFilter.months, targetClassCode: config.target_class_code, targetExternalId: config.target_student_external_id, targetTeacherCode: config.target_teacher_code,
      });
      session = { previewToken: crypto.randomBytes(24).toString('hex'), configId: config.id, configCode: config.code,
        createdAtMs: Date.now(), syncYear: effectiveSyncYear, filterConfig: effectiveFilter,
        sheetName: 'NKHT + Lịch năm', fileHash, sourceLabel, totalRowsScanned: jlptPreview.totalCells,
        filteredOutCount: jlptPreview.filteredOutCount, unchangedCount: jlptPreview.unchangedCount,
        warnings: jlptPreview.warnings, items: jlptPreview.items, discoveredReportLinks: [], jlptPreview,
        actorId: options?.actorId, configFingerprint: this.jlptConfigFingerprint(config) };
    } else if (flowType === 'JLPT_CARE') {
      session = await this.buildJlptCarePreview(config, workbook, effectiveFilter, fileHash, sourceLabel, options);
    } else if (flowType === 'STUDENT_MASTER') {
      session = await this.buildStudentMasterPreview(
        config,
        workbook,
        programType,
        effectiveFilter,
        fileHash,
        sourceLabel,
        options?.limit
      );
    } else if (flowType === 'CSKH_ATTENDANCE') {
      session = await this.buildAttendancePreview(
        config,
        workbook,
        'CSKH_ATTENDANCE',
        programType,
        effectiveSyncYear || 2026,
        effectiveFilter,
        fileHash,
        sourceLabel,
        options?.limit
      );
    } else if (flowType === 'TEACHER_ATTENDANCE') {
      session = await this.buildAttendancePreview(
        config,
        workbook,
        'TEACHER_ATTENDANCE',
        programType,
        effectiveSyncYear || 2026,
        effectiveFilter,
        fileHash,
        sourceLabel,
        options?.limit,
        teacher?.id,
      );
    } else {
      session = await this.buildStudyReportPreview(
        config,
        workbook,
        programType,
        effectiveFilter,
        fileHash,
        sourceLabel,
        options?.actorId,
      );
    }

    // Cleanup expired sessions & store preview token
    if (cvhtOwner || teacher) session.actorId = options?.actorId;
    if (teacher && flowType === 'TEACHER_ATTENDANCE') session.configFingerprint = this.jlptConfigFingerprint(config);
    const now = Date.now();
    for (const [k, v] of previewCache.entries()) {
      if (now - v.createdAtMs > PREVIEW_CACHE_TTL_MS) {
        previewCache.delete(k);
      }
    }
    previewCache.set(session.previewToken, session);

    const createCount = session.items.filter((i) => i.action === 'CREATE').length;
    const updateCount = session.items.filter((i) => i.action === 'UPDATE').length;
    const conflictCount = session.items.filter((i) => (i.previewStatus ?? i.action) === 'CONFLICT').length;
    const pendingReviewCount = session.items.filter((i) => i.previewStatus === 'PENDING_REVIEW').length;
    const invalidCount = session.items.filter((i) => i.action === 'INVALID').length;

    const previewSheet = workbook.getWorksheet(session.sheetName);
    const previewLayout = flowType === 'JLPT_CARE' ? 'JLPT_CARE'
      : flowType !== 'STUDENT_MASTER' ? undefined
      : programType === 'KAIWA' && session.sheetName?.trim() === '1.Chăm sóc' ? 'KAIWA_CARE'
      : programType;
    const previewHeaderRow = config.header_row || (previewLayout === 'KAIWA_CARE' ? 3 : 2);

    // Strip internal _payload before returning to HTTP response and include FE-friendly field aliases.
    const publicItems = session.items.map(({ _payload, ...rest }) => ({
      ...rest,
      fullName: rest.studentName,
      classification: rest.action,
      previewStatus: rest.previewStatus ?? (rest.action === 'INVALID' || rest.action === 'CONFLICT' ? rest.action : 'MATCHED' as const),
      selectable: rest.action !== 'INVALID' && rest.action !== 'UNCHANGED' && !_payload?.reconciliationOnly,
      fieldDiffs: (rest.fieldDiffs || []).map((fd) => ({
        ...fd,
        fieldLabel: fd.label,
        sourceValue: fd.sourceValue === undefined ? fd.after : fd.sourceValue,
        ...(previewLayout && getStudentSyncPreviewSource(
          previewSheet, previewHeaderRow, rest.rowNumber, previewLayout, fd.field,
        )),
      })),
    }));

    return {
      previewToken: session.previewToken,
      config: {
        ...config,
        source_type: effectiveSourceType,
      },
      appliedFilter: {
        syncYear: session.syncYear,
        filterConfig: session.filterConfig,
      },
      sheetName: session.sheetName,
      syncYear: session.syncYear,
      filterConfig: session.filterConfig,
      warnings: session.warnings,
      summary: {
        totalRowsScanned: session.totalRowsScanned,
        FilteredOutCount: session.filteredOutCount,
        filteredOutCount: session.filteredOutCount,
        createCount,
        updateCount,
        conflictCount,
        pendingReviewCount,
        invalidCount,
        unchangedCount: session.unchangedCount,
      },
      items: publicItems,
    };
  }

  private jlptCareConfigFingerprint(config: GoogleSheetSyncConfig): string {
    return this.sha256(JSON.stringify([this.jlptConfigFingerprint(config), config.sheet_name, config.header_row]));
  }

  private async buildJlptCarePreview(
    config: GoogleSheetSyncConfig, workbook: ExcelJS.Workbook,
    filterConfig: SyncFilterConfig, fileHash: string, sourceLabel: string,
    options?: { actorId?: number; limit?: number },
  ): Promise<CachedPreviewSession> {
    const allowedCsIds = await this.getJlptCareScope(options?.actorId);
    const sheetName = config.sheet_name || 'Data JLPT_Inhouse';
    if (!workbook.getWorksheet(sheetName)) throw new AppError(400, `Không tìm thấy tab ${sheetName}`);
    const rows = parseJlptSheetRows(workbook, sheetName, undefined, config.header_row || 2, undefined, { careOnly: true });
    const externalIds = [...new Set(rows.map(row => row.externalId).filter(Boolean))];
    const enrollments = await prisma.enrollment.findMany({
      where: {
        program_type: 'JLPT',
        student: { external_id: { in: externalIds }, deleted_at: null },
      },
      include: JLPT_CARE_ENROLLMENT_INCLUDE,
    });
    const byExternalId = new Map<string, JlptCareEnrollment[]>();
    for (const enrollment of enrollments) {
      const externalId = enrollment.student.external_id!;
      const candidates = byExternalId.get(externalId) ?? [];
      candidates.push(enrollment);
      byExternalId.set(externalId, candidates);
    }
    const candidates = rows.filter(row => row.careLogs.length > 0 || row.exchangeInfo || row.callbackNote ||
      row.hotIssueNote || row.postCourseCare || Object.keys(row.programMetadata).length > 0);
    const matches = candidates.map(row => {
      const choices = byExternalId.get(row.externalId) ?? [];
      const enrollment = matchJlptCareEnrollment(row, choices);
      const inScope = !allowedCsIds || (enrollment
        ? allowedCsIds.has(enrollment.cs_id) : choices.some(choice => allowedCsIds.has(choice.cs_id)));
      return { row, enrollment, inScope };
    });
    const targetCounts = new Map<number, number>();
    const rowCounts = new Map<string, number>();
    for (const row of rows) {
      const key = row.syncKey.replace(/#\d+$/, '');
      rowCounts.set(key, (rowCounts.get(key) ?? 0) + 1);
    }
    for (const { enrollment } of matches) {
      if (enrollment) targetCounts.set(enrollment.id, (targetCounts.get(enrollment.id) ?? 0) + 1);
    }

    let unchangedCount = 0;
    let filteredOutCount = rows.length - candidates.length;
    const items: SheetSyncPreviewItem[] = [];
    let scannedInScope = 0;
    for (const { row, enrollment, inScope } of matches) {
      if (!inScope) {
        filteredOutCount++;
        continue;
      }
      if (options?.limit && scannedInScope >= options.limit) {
        filteredOutCount++;
        continue;
      }
      scannedInScope++;
      const item = {
        itemKey: row.syncKey, rowNumber: row.rowNumber, externalId: row.externalId, studentName: row.fullName,
        classCode: row.classCode, programType: row.programType, entityType: 'StudentEnrollment' as const, warnings: [],
      };
      if (!enrollment || targetCounts.get(enrollment.id) !== 1 || rowCounts.get(row.syncKey.replace(/#\d+$/, '')) !== 1) {
        const reason = 'Không xác định được một ghi danh JLPT duy nhất từ mã học viên, khóa và lớp.';
        items.push({ ...item, action: 'INVALID', defaultSelected: false, summaryText: reason, fieldDiffs: [], errors: [reason] });
        continue;
      }
      const changes = getJlptCareChanges(row, enrollment);
      if (!changes.diffs.length) {
        unchangedCount++;
        continue;
      }
      items.push({ ...item, action: 'UPDATE', defaultSelected: true, summaryText: 'Cập nhật nội dung chăm sóc JLPT',
        fieldDiffs: changes.diffs, errors: [], _payload: { row, existingEnrollmentId: enrollment.id, changes } });
    }
    return {
      previewToken: crypto.randomBytes(24).toString('hex'), configId: config.id, configCode: config.code,
      createdAtMs: Date.now(), syncYear: null, filterConfig, sheetName, fileHash, sourceLabel,
      totalRowsScanned: rows.length, filteredOutCount, unchangedCount, warnings: [], items,
      discoveredReportLinks: [], actorId: options?.actorId, configFingerprint: this.jlptCareConfigFingerprint(config),
    };
  }

  /**
   * Build Preview for Flow 1: STUDENT_MASTER
   */
  private async buildStudentMasterPreview(
    config: any,
    workbook: ExcelJS.Workbook,
    programType: 'JLPT' | 'KAIWA',
    filterConfig: SyncFilterConfig,
    fileHash: string,
    sourceLabel: string,
    limit?: number
  ): Promise<CachedPreviewSession> {
    const cvhtOwner = this.kaiwaCvhtOwner(config);
    const parsedRows: NormalizedSheetRow[] =
      programType === 'JLPT'
        ? parseJlptSheetRows(
            workbook,
            config.sheet_name || 'Data JLPT_Inhouse',
            config.setting_sheet_name || 'Setting',
            config.header_row || 2,
            limit
          )
        : parseKaiwaSheetRows(
            workbook,
            config.sheet_name || 'Tổng',
            config.header_row || 2,
            limit
          );

    const [allPackages, allStudents, allEnrollments, defaultCvht, rowStates, classes, teachers] = await Promise.all([
      prisma.package.findMany(),
      prisma.student.findMany({ where: { deleted_at: null } }),
      prisma.enrollment.findMany({
        where: { student: { deleted_at: null } },
        include: {
          package: true,
          cs: { select: { id: true, code: true, staff_code: true, name: true } },
          enrollment_classes: { include: { class: { select: {
            ...LEGACY_CLASS_SCALAR_SELECT,
            class_teachers: {
              where: { active: true, role: 'MAIN' },
              orderBy: { id: 'desc' },
              take: 1,
              select: { teacher: { select: { code: true, name: true } } },
            },
          } } } },
          care_logs: true,
        },
      }),
      this.buildDefaultCvhtMapping(),
      prisma.googleSheetRowState.findMany({ where: { config_id: config.id }, select: {
        sync_key: true, row_hash: true, enrollment_id: true,
      } }),
      prisma.class.findMany({ select: { class_code: true, class_name: true, program_type: true } }),
      parsedRows.some(row => row.teacherCode || row.teacherName) ? loadStudentMasterTeachers(prisma) : [],
    ]);
    const matchClass = indexStudentMasterClasses(classes);
    const matchTeacher = indexStudentMasterTeachers(teachers);

    const configuredMapping =
      config.cvht_mapping && typeof config.cvht_mapping === 'object'
        ? (config.cvht_mapping as Record<string, number>)
        : {};
    const cvhtToCsId: Record<string, number> = {
      ...defaultCvht.mapping,
      ...configuredMapping,
    };
    const effectiveDefaultCsId = config.default_cs_id || defaultCvht.defaultCsId;

    const pkgByCode = new Map(allPackages.map((p) => [p.code.toUpperCase(), p]));
    const studentByExtId = new Map<string, (typeof allStudents)[number]>();
    const studentsByMasterId = new Map<string, Set<number>>();
    const enrollmentsByStudentId = new Map<number, typeof allEnrollments>();
    const studentById = new Map(allStudents.map(student => [student.id, student]));
    for (const s of allStudents) {
      if (s.external_id) studentByExtId.set(normalizeMasterIdentity(s.external_id), s);
    }

    const kaiwaEnrollmentsByStudentId = new Map<number, Array<(typeof allEnrollments)[number]>>();
    for (const e of allEnrollments) {
      const enrollments = enrollmentsByStudentId.get(e.student_id) || [];
      enrollments.push(e);
      enrollmentsByStudentId.set(e.student_id, enrollments);
      if (e.external_id && isStudentMasterKey(e.external_sync_key)) {
        const key = normalizeMasterIdentity(e.external_id);
        const ids = studentsByMasterId.get(key) || new Set<number>();
        ids.add(e.student_id);
        studentsByMasterId.set(key, ids);
      }
      if (e.student_id && e.program_type === 'KAIWA') {
        const list = kaiwaEnrollmentsByStudentId.get(e.student_id) || [];
        list.push(e);
        kaiwaEnrollmentsByStudentId.set(e.student_id, list);
      }
    }
    for (const list of kaiwaEnrollmentsByStudentId.values()) {
      list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    }

    const inMasterScope = studentMasterFilter(filterConfig, programType);

    let filteredOutCount = 0;
    let unchangedCount = 0;
    const items: SheetSyncPreviewItem[] = [];
    const discoveredReportLinks: DiscoveredStudyReportLink[] = [];
    const seenMasterKeys = new Set<string>();
    const rowStateByKey = new Map(rowStates.map(state => [state.sync_key, state]));

    for (const row of parsedRows) {
      if (!row.isKaiwaCareOnly && (cvhtOwner || !inMasterScope(row))) {
        filteredOutCount++;
        continue;
      }
      if (!cvhtOwner && row.studyReportUrl && this.extractSpreadsheetId(row.studyReportUrl)) {
        discoveredReportLinks.push({
          externalId: row.externalId,
          studentName: row.fullName,
          classCode: row.classCode,
          packageCode: row.packageCode,
          programType: row.programType,
          studyReportUrl: row.studyReportUrl,
        });
      }

      const externalIdKey = normalizeMasterIdentity(row.externalId);
      let existingStudent = studentByExtId.get(externalIdKey);
      const pkg = pkgByCode.get(row.packageCode.toUpperCase());
      let existingEnrollment;
      let masterIdentityError: string | null = null;
      let studentLocked = false;

      if (!row.isKaiwaCareOnly) {
        const masterStudentIds = new Set(studentsByMasterId.get(externalIdKey));
        if (existingStudent) masterStudentIds.add(existingStudent.id);
        if (masterStudentIds.size > 1) {
          masterIdentityError = 'Mã học viên khớp với nhiều hồ sơ trên Web';
        } else if (!existingStudent && masterStudentIds.size === 1) {
          existingStudent = studentById.get([...masterStudentIds][0]);
        }
        const enrollments = existingStudent ? enrollmentsByStudentId.get(existingStudent.id) || [] : [];
        studentLocked = enrollments.some(enrollment => isStudentMasterKey(enrollment.external_sync_key));
        const legacyState = rowStateByKey.get(row.syncKey);
        const matchesLegacyState = legacyState?.enrollment_id != null &&
          enrollments.some(enrollment => enrollment.id === legacyState.enrollment_id && isStudentMasterKey(enrollment.external_sync_key)) &&
          legacyState.row_hash === this.sha256(JSON.stringify(row));
        if (!masterIdentityError && matchesLegacyState) {
          unchangedCount++;
          continue;
        }
        const match = matchStudentMasterEnrollment(row, enrollments);
        existingEnrollment = match.enrollment;
        masterIdentityError ||= studentMasterIdentityError(row) || match.error;
        if (!masterIdentityError && existingEnrollment && isStudentMasterKey(existingEnrollment.external_sync_key)) {
          const masterKey = studentMasterKey(row);
          if (seenMasterKeys.has(masterKey)) {
            unchangedCount++;
            continue;
          }
          seenMasterKeys.add(masterKey);
          const fieldDiffs = sheetProfileDisplayDiffs(row, existingEnrollment.program_metadata);
          if (fieldDiffs.length) {
            items.push({
              itemKey: row.syncKey, rowNumber: row.rowNumber, externalId: row.externalId,
              studentName: existingStudent!.full_name, classCode: row.classCode, programType: row.programType,
              entityType: 'StudentEnrollment', action: 'UPDATE', defaultSelected: true,
              summaryText: 'Cập nhật thông tin hiển thị từ nguồn tổng',
              fieldDiffs, warnings: [], errors: [], _payload: {
                row,
                expectedProfile: Object.fromEntries(fieldDiffs.map(({ field, before }) => [field, before])),
              },
            });
          } else {
            unchangedCount++;
          }
          continue;
        }
      }

      if (row.isKaiwaCareOnly) {
        if (existingStudent) {
          const stuKaiwaEnrs = kaiwaEnrollmentsByStudentId.get(existingStudent.id) || [];
          existingEnrollment =
            (pkg ? stuKaiwaEnrs.find((e) => e.package_id === pkg.id) : undefined) ||
            stuKaiwaEnrs.find((e) => e.package?.code?.toUpperCase() === row.packageCode.toUpperCase()) ||
            stuKaiwaEnrs[0];
        } else {
          existingEnrollment = undefined;
        }
      }

      // Special rule for KAIWA_CARE (1.Chăm sóc): ONLY update when matching an existing Kaiwa student enrollment by externalId
      if (row.isKaiwaCareOnly) {
        if (cvhtOwner && existingEnrollment?.cs_id !== cvhtOwner) {
          filteredOutCount++;
          continue;
        }
        if (!existingStudent || !existingEnrollment) {
          items.push({
            itemKey: row.syncKey,
            rowNumber: row.rowNumber,
            externalId: row.externalId,
            studentName: row.fullName,
            classCode: row.packageCode,
            programType: row.programType,
            entityType: 'StudentEnrollment',
            action: 'INVALID',
            defaultSelected: false,
            summaryText: 'Học viên chưa có hồ sơ gốc trên Web (cấu hình 1.Chăm sóc chỉ cập nhật báo cáo & chăm sóc khi khớp ID)',
            fieldDiffs: [],
            warnings: [],
            errors: ['Học viên chưa có hồ sơ gốc trên Web (cấu hình 1.Chăm sóc chỉ cập nhật báo cáo & chăm sóc khi khớp ID)'],
            _payload: { row },
          });
          continue;
        }

        const diffs: SheetSyncFieldDiff[] = [];
        const addCareDiff = (field: string, label: string, beforeVal: any, afterVal: any) => {
          const bStr = beforeVal === null || beforeVal === undefined ? '' : String(beforeVal).trim();
          const aStr = afterVal === null || afterVal === undefined ? '' : String(afterVal).trim();
          if (bStr !== aStr && aStr !== '') {
            diffs.push({ field, label, before: beforeVal ?? null, after: afterVal });
          }
        };

        const existingMeta = (existingEnrollment.program_metadata || {}) as Record<string, any>;
        const rawPrevYears = row.programMetadata?.attended_previous_years_raw ?? null;
        if (rawPrevYears !== null) {
          addCareDiff(
            'attended_previous_years_raw',
            'Tổng buổi năm trước (AI)',
            existingMeta.attended_previous_years_raw ?? existingEnrollment.attended_previous_years ?? null,
            rawPrevYears
          );
        }
        if (row.totalAttended !== null) {
          addCareDiff(
            'total_attended',
            'Tổng số buổi đã học (AJ)',
            (existingEnrollment as any).total_attended,
            row.totalAttended
          );
        }
        addCareDiff('study_report_url', 'Link Báo cáo học tập', existingEnrollment.study_report_url, row.studyReportUrl);
        addCareDiff('exchange_info', 'Nội dung chăm sóc học viên', existingEnrollment.exchange_info, row.exchangeInfo);
        addCareDiff('callback_note', 'Lịch hẹn gọi', existingEnrollment.callback_note, row.callbackNote);
        addCareDiff('hot_issue_note', 'Điểm nóng', existingEnrollment.hot_issue_note, row.hotIssueNote);
        addCareDiff('post_course_care', 'Chăm sóc sau kết thúc', existingEnrollment.post_course_care, row.postCourseCare);
        const existingHandedOverIso = existingEnrollment.handed_over_at
          ? new Date(existingEnrollment.handed_over_at).toISOString().slice(0, 10)
          : null;
        addCareDiff('handed_over_at', 'Ngày bàn giao', existingHandedOverIso, row.handedOverAt);
        const existingAccCreatedIso = (existingEnrollment as any).account_created_at
          ? new Date((existingEnrollment as any).account_created_at).toISOString().slice(0, 10)
          : null;
        addCareDiff('account_created_at', 'Ngày tạo tài khoản', existingAccCreatedIso, row.accountCreatedAt);

        if (row.careLogs.length > 0) {
          const existingLogsBySession = new Map(
            (existingEnrollment.care_logs || [])
              .filter((cl) => cl.after_session_number !== null)
              .map((cl) => [cl.after_session_number!, cl])
          );
          for (const cl of row.careLogs) {
            const prevLog = existingLogsBySession.get(cl.after_session_number);
            addCareDiff(`care_log_${cl.after_session_number}`, `Trạng thái HV sau buổi ${cl.after_session_number}`, prevLog?.content, cl.content);
          }
        }

        if (diffs.length === 0) {
          unchangedCount++;
          continue;
        }

        const existingClsCode = existingEnrollment.enrollment_classes?.[0]?.class?.class_code || null;
        items.push({
          itemKey: row.syncKey,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          studentName: existingStudent.full_name || row.fullName,
          classCode: existingClsCode || existingEnrollment.package?.code || row.packageCode,
          programType: row.programType,
          entityType: 'StudentEnrollment',
          action: 'UPDATE',
          defaultSelected: true,
          summaryText: `Cập nhật chăm sóc & báo cáo (${diffs.map((d) => d.label).join(', ')})`,
          fieldDiffs: diffs,
          warnings: [],
          errors: [],
          _payload: {
            row,
            existingEnrollmentId: existingEnrollment.id,
            existingStudentId: existingStudent.id,
          },
        });
        continue;
      }

      // Validate required fields
      const rowErrors: string[] = [];
      const rowWarnings: string[] = [];
      if (masterIdentityError) rowErrors.push(masterIdentityError);
      const { error: classError } = matchClass(row);
      if (classError) rowErrors.push(classError);
      if (!studentLocked && (!row.fullName || row.fullName.startsWith('Học viên JLPT_ROW_') || row.fullName.startsWith('Học viên KAIWA_ROW_'))) {
        rowErrors.push('Thiếu Họ tên học viên');
      }

      if (rowErrors.length > 0) {
        items.push({
          itemKey: row.syncKey,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          studentName: row.fullName,
          classCode: row.classCode,
          programType: row.programType,
          entityType: 'StudentEnrollment',
          action: 'INVALID',
          defaultSelected: false,
          summaryText: rowErrors.join('; '),
          fieldDiffs: [],
          warnings: rowWarnings,
          errors: rowErrors,
          _payload: { row },
        });
        continue;
      }

      const masterKey = studentMasterKey(row);
      if (seenMasterKeys.has(masterKey)) {
        unchangedCount++;
        continue;
      }
      seenMasterKeys.add(masterKey);

      const teacher = matchTeacher(row);
      const teacherDiffs: SheetSyncFieldDiff[] = (row.teacherCode || row.teacherName) &&
        (row.classCode || row.className || row.schedulePattern) ? [
          { field: 'teacher_name', label: 'Giáo viên', before: null, after: teacher?.name ?? null },
          { field: 'teacher_code', label: 'Mã giáo viên', before: null, after: teacher?.code ?? null },
        ] : [];

      if (!existingEnrollment) {
        items.push({
          itemKey: row.syncKey,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          studentName: studentLocked ? existingStudent!.full_name : row.fullName,
          classCode: row.classCode,
          programType: row.programType,
          entityType: 'StudentEnrollment',
          action: 'CREATE',
          defaultSelected: true,
          summaryText: `Thêm ghi danh ${existingStudent?.full_name || row.fullName} (${row.externalId}) - Gói ${row.packageCode}${row.classCode ? ` - Lớp ${row.classCode}` : ''}`,
          fieldDiffs: [
            ...(!studentLocked ? [{ field: 'full_name', label: 'Họ và tên', before: existingStudent?.full_name ?? null, after: row.fullName }] : []),
            { field: 'package_code', label: row.programType === 'KAIWA' ? 'Mã gói học' : 'Gói học', before: null, after: row.packageCode },
            ...(row.paidAt ? [{ field: 'paid_at', label: 'Ngày nộp học phí', before: null, after: row.paidAt }] : []),
            ...(row.studentSourceStatus ? [{ field: 'student_source_status', label: 'Trạng thái HV', before: null, after: row.studentSourceStatus }] : []),
            ...(row.activeState ? [{ field: 'active_state', label: 'Tình trạng tài khoản', before: null, after: row.activeState }] : []),
            { field: 'status', label: 'Trạng thái', before: null, after: ENROLLMENT_STATUS_VN_MAP[row.status] },
            ...(row.courseCode ? [{ field: 'course_code', label: 'Mã gói học', before: null, after: row.courseCode }] : []),
            ...(row.programMetadata.tuition_fee != null ? [{ field: 'tuition_fee', label: 'Học phí thực nộp', before: null, after: row.programMetadata.tuition_fee }] : []),
            ...(row.courseContent ? [{ field: 'course_content', label: 'Nội dung khóa', before: null, after: row.courseContent }] : []),
            ...(row.courseTeacherType ? [{ field: 'course_teacher_type', label: 'Mô hình GV', before: null, after: row.courseTeacherType }] : []),
            ...(row.level ? [{ field: 'level', label: 'Gói học', before: null, after: row.level }] : []),
            ...(row.classCode ? [{ field: 'class_code', label: 'Mã lớp', before: null, after: row.classCode }] : []),
            ...(row.programType === 'JLPT' && row.className ? [{ field: 'class_name', label: 'Tên lớp', before: null, after: row.className }] : []),
            ...teacherDiffs,
            ...sheetProfileDisplayDiffs(row, null),
            ...(row.salesNote ? [{ field: 'sales_note', label: 'Ghi chú', before: null, after: row.salesNote }] : []),
            ...(row.cvhtCode ? [{ field: 'cvht_code', label: 'CVHT', before: null, after: row.cvhtCode }] : []),
          ],
          warnings: rowWarnings,
          errors: [],
          _payload: { row },
        });
      } else {
        const diffs: SheetSyncFieldDiff[] = [];
        const addDiff = (field: string, label: string, beforeVal: any, afterVal: any) => {
          const bStr = beforeVal === null || beforeVal === undefined ? '' : String(beforeVal).trim();
          const aStr = afterVal === null || afterVal === undefined ? '' : String(afterVal).trim();
          if (bStr !== aStr && aStr !== '') {
            diffs.push({ field, label, before: beforeVal ?? null, after: afterVal });
          }
        };

        if (existingStudent && !studentLocked) {
          addDiff('full_name', 'Họ và tên', existingStudent.full_name, row.fullName);
          addDiff('phone', 'Số điện thoại', existingStudent.phone, row.phone);
          addDiff('email', 'Email', existingStudent.email, row.email);
        }
        addDiff(
          'status',
          'Trạng thái',
          ENROLLMENT_STATUS_VN_MAP[existingEnrollment.status] || existingEnrollment.status,
          ENROLLMENT_STATUS_VN_MAP[row.status] || row.status
        );
        addDiff('total_sessions', 'Tổng số buổi', existingEnrollment.total_sessions, row.totalSessions);
        addDiff('package_code', row.programType === 'KAIWA' ? 'Mã gói học' : 'Gói học', existingEnrollment.package?.code, row.packageCode);
        addDiff('sales_note', 'Ghi chú', existingEnrollment.sales_note, row.salesNote);
        diffs.push(...sheetProfileDisplayDiffs(row, existingEnrollment.program_metadata));
        addDiff('paid_at', 'Ngày nộp học phí', existingEnrollment.paid_at?.toISOString().slice(0, 10), row.paidAt);
        addDiff('student_source_status', 'Trạng thái HV', existingEnrollment.student_source_status, row.studentSourceStatus);
        if (row.programType === 'JLPT') {
          addDiff('course_code', 'Mã gói học', existingEnrollment.course_code, row.courseCode);
          const metadata = existingEnrollment.program_metadata as Record<string, unknown> | null;
          addDiff('tuition_fee', 'Học phí thực nộp', metadata?.tuition_fee, row.programMetadata.tuition_fee);
        } else {
          addDiff('course_content', 'Nội dung khóa', existingEnrollment.course_content, row.courseContent);
          addDiff('course_teacher_type', 'Mô hình GV', existingEnrollment.course_teacher_type, row.courseTeacherType);
          addDiff('level', 'Gói học', existingEnrollment.level, row.level);
        }
        if (!row.isKaiwaMasterOnly && row.totalAttended !== null) {
          addDiff('total_attended', 'Tổng số buổi đã học', (existingEnrollment as any).total_attended, row.totalAttended);
        }
        const existingClsCode = existingEnrollment.enrollment_classes?.[0]?.class?.class_code || null;
        if (row.classCode && row.classCode !== existingClsCode) {
          addDiff('class_code', 'Mã lớp', existingClsCode, row.classCode);
        }
        const currentTeacher = existingEnrollment.enrollment_classes?.[0]?.class?.class_teachers?.[0]?.teacher;
        if (teacherDiffs.length && teacher) {
          addDiff('teacher_name', 'Giáo viên', currentTeacher?.name, teacher.name);
          addDiff('teacher_code', 'Mã giáo viên', currentTeacher?.code, teacher.code);
        }
        const existingMeta = (existingEnrollment.program_metadata || {}) as Record<string, any>;
        const targetCsId =
          row.cvhtCode && cvhtToCsId[row.cvhtCode.toUpperCase()]
            ? cvhtToCsId[row.cvhtCode.toUpperCase()]
            : effectiveDefaultCsId;
        if (existingMeta.cs_reassigned_on_web === true && targetCsId !== existingEnrollment.cs_id) {
          rowWarnings.push(
            'CVHT của học viên này đã được chuyển trên Web nên hệ thống ưu tiên giữ nguyên CVHT trên Web (không ghi đè theo Google Sheet)'
          );
        } else if (row.cvhtCode && targetCsId && targetCsId !== existingEnrollment.cs_id) {
          const prevCvhtLabel =
            (existingEnrollment as any).cs?.staff_code ||
            (existingEnrollment as any).cs?.code ||
            (existingEnrollment as any).cs?.name ||
            `CS #${existingEnrollment.cs_id}`;
          addDiff('cvht_code', 'CVHT', prevCvhtLabel, row.cvhtCode);
        }
        if (row.activeState && existingMeta.active_state !== row.activeState) {
          addDiff('active_state', 'Tình trạng tài khoản', existingMeta.active_state || null, row.activeState);
        }
        if (row.programType !== 'JLPT' && !row.isKaiwaMasterOnly) {
          addDiff('exchange_info', 'Nội dung chăm sóc học viên', existingEnrollment.exchange_info, row.exchangeInfo);
          addDiff('callback_note', 'Lịch hẹn gọi', existingEnrollment.callback_note, row.callbackNote);
          addDiff('hot_issue_note', 'Điểm nóng', existingEnrollment.hot_issue_note, row.hotIssueNote);
          addDiff('study_report_url', 'Link Báo cáo học tập', existingEnrollment.study_report_url, row.studyReportUrl);

          if (row.careLogs.length > 0) {
            const existingLogsBySession = new Map(
              (existingEnrollment.care_logs || [])
                .filter((cl) => cl.after_session_number !== null)
                .map((cl) => [cl.after_session_number!, cl])
            );
            const changedSessions: string[] = [];
            const prevSummaryParts: string[] = [];
            for (const cl of row.careLogs) {
              const prevLog = existingLogsBySession.get(cl.after_session_number);
              if (!prevLog || (prevLog.content || '').trim() !== cl.content.trim()) {
                changedSessions.push(`B.${cl.after_session_number}`);
                if (prevLog) prevSummaryParts.push(`B.${cl.after_session_number}`);
              }
            }
            if (changedSessions.length > 0) {
              diffs.push({
                field: 'care_logs',
                label: 'Nội dung chăm sóc theo buổi',
                before: prevSummaryParts.length > 0 ? `Đã có (${prevSummaryParts.join(', ')})` : null,
                after: `Cập nhật ${changedSessions.length} mốc (${changedSessions.join(', ')})`,
              });
            }
          }
        }

        items.push({
          itemKey: row.syncKey,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          studentName: studentLocked ? existingStudent!.full_name : row.fullName,
          classCode: row.classCode || existingClsCode,
          programType: row.programType,
          entityType: 'StudentEnrollment',
          action: 'UPDATE',
          defaultSelected: true,
          summaryText: diffs.length > 0
            ? `Cập nhật ${diffs.length} trường (${diffs.map((d) => d.label).join(', ')})`
            : 'Xác nhận đồng bộ lần đầu cho ghi danh đã có trên Web',
          fieldDiffs: diffs,
          warnings: rowWarnings,
          errors: [],
          _payload: { row, existingEnrollmentId: existingEnrollment.id, existingStudentId: existingStudent?.id },
        });
      }
    }

    const previewToken = crypto.randomBytes(16).toString('hex');
    return {
      previewToken,
      configId: config.id,
      configCode: config.code,
      createdAtMs: Date.now(),
      syncYear: null,
      filterConfig,
      sheetName: config.sheet_name,
      fileHash,
      sourceLabel,
      totalRowsScanned: parsedRows.length,
      filteredOutCount,
      unchangedCount,
      warnings: [],
      items,
      discoveredReportLinks,
    };
  }

  /**
   * Build Preview for Flow 2 (CSKH_ATTENDANCE) & Flow 3 (TEACHER_ATTENDANCE)
   */
  private async buildAttendancePreview(
    config: any,
    workbook: ExcelJS.Workbook,
    flowType: 'CSKH_ATTENDANCE' | 'TEACHER_ATTENDANCE',
    programType: 'JLPT' | 'KAIWA',
    syncYear: number,
    filterConfig: SyncFilterConfig,
    fileHash: string,
    sourceLabel: string,
    limit?: number,
    teacherId?: number,
  ): Promise<CachedPreviewSession> {
    const cvhtOwner = this.kaiwaCvhtOwner(config);
    let parsedRows: ParsedStudentAttendanceRow[] = [];
    let warnings: string[] = [];
    let filteredOutCount = 0;
    let totalRowsScanned = 0;
    let discoveredReportLinks: DiscoveredStudyReportLink[] = [];

    if (flowType === 'CSKH_ATTENDANCE') {
      const res = parseCskhAttendanceSheet(workbook, {
        programType,
        sheetName: config.sheet_name,
        headerRow: config.header_row || 2,
        syncYear,
        months: filterConfig.months,
        enrollmentStatuses: filterConfig.enrollmentStatuses,
        limit,
      });
      parsedRows = res.rows;
      warnings = res.warnings;
      filteredOutCount = res.filteredOutCount;
      totalRowsScanned = res.totalRowsScanned;
    } else {
      const res = parseTeacherAttendanceSheet(workbook, {
        programType,
        sheetName: config.sheet_name,
        headerRow: config.header_row || 2,
        syncYear,
        months: filterConfig.months,
        teacherCode: config.target_teacher_code,
      });
      parsedRows = res.rows;
      discoveredReportLinks = res.studyReportLinks;
      warnings = res.warnings;
      totalRowsScanned = res.totalRowsScanned;
    }

    const teacherAssignments = new Map<number, TeacherAssignmentWindow[]>();
    if (teacherId) {
      const assignments = await prisma.classTeacher.findMany({
        where: { teacher_id: teacherId, class: { program_type: programType } },
        select: { class_id: true, ...teacherAssignmentWindowSelect },
      });
      for (const assignment of assignments) {
        const list = teacherAssignments.get(assignment.class_id) ?? [];
        list.push(assignment);
        teacherAssignments.set(assignment.class_id, list);
      }
    }
    const teacherStudentIds = new Set<string>();

    // Load DB students, enrollments, classes, sessions, and attendances for comparison
    const students = await prisma.student.findMany({
      where: { deleted_at: null },
      include: {
        enrollments: {
          where: { program_type: programType },
          include: {
            package: true,
            enrollment_classes: {
              include: {
                class: { select: LEGACY_CLASS_SCALAR_SELECT },
                attendance: {
                  include: { class_session: { select: LEGACY_CLASS_SESSION_SCALAR_SELECT } },
                },
              },
            },
          },
          orderBy: { created_at: 'desc' },
        },
      },
    });

    const studentByExtId = new Map<string, (typeof students)[number]>();
    for (const s of students) {
      if (s.external_id) studentByExtId.set(s.external_id, s);
    }

    // Also map classCode -> enrollments for Teacher JLPT class-level rows
    const enrollmentsByClassCode = new Map<string, Array<{ student: (typeof students)[number]; enrollment: any; ec: any }>>();
    const addEnrollmentToClassMap = (key: string | undefined | null, entry: { student: (typeof students)[number]; enrollment: any; ec: any }) => {
      if (!key) return;
      const upper = key.trim().toUpperCase();
      if (!upper) return;
      const list = enrollmentsByClassCode.get(upper) || [];
      if (!list.some((x) => x.enrollment.id === entry.enrollment.id)) {
        list.push(entry);
        enrollmentsByClassCode.set(upper, list);
      }
    };

    for (const s of students) {
      for (const enr of s.enrollments) {
        const meta = (enr.program_metadata || {}) as Record<string, any>;
        const cleanedMetaLatest = cleanJlptClassCode(meta.latest_class_code);
        if (cleanedMetaLatest) {
          addEnrollmentToClassMap(cleanedMetaLatest, { student: s, enrollment: enr, ec: enr.enrollment_classes?.[0] });
        }
        for (const ec of enr.enrollment_classes) {
          const cCode = ec.class?.class_code?.trim();
          const cName = ec.class?.class_name?.trim();
          addEnrollmentToClassMap(cCode, { student: s, enrollment: enr, ec });
          addEnrollmentToClassMap(cName, { student: s, enrollment: enr, ec });
          addEnrollmentToClassMap(cleanJlptClassCode(cCode), { student: s, enrollment: enr, ec });
          addEnrollmentToClassMap(cleanJlptClassCode(cName), { student: s, enrollment: enr, ec });
        }
      }
    }

    // Expand any `CLASS::...` rows from teacher sheet using DB enrollments if Info sheet didn't list them
    const expandedRows: ParsedStudentAttendanceRow[] = [];
    for (const r of parsedRows) {
      if (r.externalId.startsWith('CLASS::') && r.classCode) {
        const cleanedRowCls = cleanJlptClassCode(r.classCode).toUpperCase();
        const dbMembers =
          enrollmentsByClassCode.get(r.classCode.toUpperCase()) ||
          (cleanedRowCls ? enrollmentsByClassCode.get(cleanedRowCls) : undefined) ||
          [];
        if (dbMembers.length > 0) {
          for (const m of dbMembers) {
            expandedRows.push({
              ...r,
              externalId: m.student.external_id || String(m.student.id),
              studentName: m.student.full_name,
            });
          }
        } else {
          expandedRows.push(r);
        }
      } else {
        expandedRows.push(r);
      }
    }

    const items: SheetSyncPreviewItem[] = [];
    let unchangedCount = 0;

    for (let row of expandedRows) {
      const itemKey = `${flowType}::${programType}::${row.externalId}::${row.classCode || row.packageCode || `r${row.rowNumber}`}`;
      const student = studentByExtId.get(row.externalId);

      // Attendance sync NEVER creates new Student or Enrollment
      if (!student || student.enrollments.length === 0) {
        if (cvhtOwner || teacherId) {
          filteredOutCount++;
          continue;
        }
        items.push({
          itemKey,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          studentName: row.studentName,
          classCode: row.classCode,
          programType,
          entityType: 'Attendance',
          action: 'INVALID',
          defaultSelected: false,
          summaryText: `Học viên ${row.studentName} (${row.externalId}) chưa tồn tại trong danh sách ${programType} trên Web`,
          fieldDiffs: [],
          warnings: row.warnings,
          errors: [
            `Học viên [${row.externalId} - ${row.studentName}] chưa có hồ sơ khóa học ${programType} trên Web. Vui lòng đồng bộ Dữ liệu học viên trước.`,
          ],
          _payload: { row },
        });
        continue;
      }

      // Match best enrollment & enrollment_class
      let matchedEnr = student.enrollments[0];
      if (row.classCode) {
        const targetRawUpper = row.classCode.toUpperCase();
        const targetCleanUpper = cleanJlptClassCode(row.classCode).toUpperCase();
        const byCls = student.enrollments.find((e) => {
          const metaLatestClean = cleanJlptClassCode((e.program_metadata as any)?.latest_class_code).toUpperCase();
          if (metaLatestClean && (metaLatestClean === targetRawUpper || metaLatestClean === targetCleanUpper)) {
            return true;
          }
          return e.enrollment_classes.some((ec) => {
            const cCodeUpper = ec.class?.class_code?.toUpperCase() || '';
            const cNameUpper = ec.class?.class_name?.toUpperCase() || '';
            const cCodeClean = cleanJlptClassCode(ec.class?.class_code).toUpperCase();
            const cNameClean = cleanJlptClassCode(ec.class?.class_name).toUpperCase();
            return (
              cCodeUpper === targetRawUpper ||
              cNameUpper === targetRawUpper ||
              (targetCleanUpper && (cCodeClean === targetCleanUpper || cNameClean === targetCleanUpper))
            );
          });
        });
        if (byCls) matchedEnr = byCls;
      } else if (row.packageCode) {
        const byPkg = student.enrollments.find(
          (e) => e.package?.code?.toUpperCase() === row.packageCode?.toUpperCase()
        );
        if (byPkg) matchedEnr = byPkg;
      }
      if (cvhtOwner && matchedEnr.cs_id !== cvhtOwner) {
        filteredOutCount++;
        continue;
      }

      const matchingClass =
        (row.classCode
          ? matchedEnr.enrollment_classes.find((x) => {
              const targetRawUpper = row.classCode!.toUpperCase();
              const targetCleanUpper = cleanJlptClassCode(row.classCode).toUpperCase();
              const cCodeUpper = x.class?.class_code?.toUpperCase() || '';
              const cNameUpper = x.class?.class_name?.toUpperCase() || '';
              const cCodeClean = cleanJlptClassCode(x.class?.class_code).toUpperCase();
              const cNameClean = cleanJlptClassCode(x.class?.class_name).toUpperCase();
              return (
                cCodeUpper === targetRawUpper ||
                cNameUpper === targetRawUpper ||
                (targetCleanUpper && (cCodeClean === targetCleanUpper || cNameClean === targetCleanUpper))
              );
            })
          : undefined);
      const ec = matchingClass ?? matchedEnr.enrollment_classes[0];
      if (teacherId) {
        const assignments = (ec && (!row.classCode || matchingClass)) ? teacherAssignments.get(ec.class_id) : undefined;
        const entries = assignments ? row.entries.filter(entry =>
          findEffectiveAssignment(assignments, new Date(`${entry.date}T00:00:00Z`))) : [];
        if (!entries.length) {
          filteredOutCount++;
          continue;
        }
        row = { ...row, entries, errors: entries.flatMap(entry => entry.errorMessage
          ? [`Cột ${entry.colLetter} (${entry.date}): ${entry.errorMessage}`] : []) };
        teacherStudentIds.add(row.externalId);
      }

      // Validate startTime
      const existingStartTime = ec?.class ? undefined : null;
      const effectiveStartTime = row.startTime || existingStartTime || '19:00';
      if (!row.startTime && !ec) {
        row.warnings.push('Dòng điểm danh chưa ghi Giờ học, mặc định sử dụng khung 19:00');
      }

      if (row.errors.length > 0) {
        items.push({
          itemKey,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          studentName: student.full_name || row.studentName,
          classCode: row.classCode || ec?.class?.class_code || null,
          programType,
          entityType: 'Attendance',
          action: 'INVALID',
          defaultSelected: false,
          summaryText: row.errors.join('; '),
          fieldDiffs: [],
          warnings: row.warnings,
          errors: row.errors,
          _payload: { row },
        });
        continue;
      }

      // Compare each attendance entry with existing DB attendance by session_date
      const existingAttByDate = new Map<string, any>();
      if (ec) {
        for (const att of ec.attendance || []) {
          if (att.deleted_at) continue;
          const dKey = att.class_session?.session_date
            ? new Date(att.class_session.session_date).toISOString().slice(0, 10)
            : '';
          if (dKey) existingAttByDate.set(dKey, att);
        }
      }

      const fieldDiffs: SheetSyncFieldDiff[] = [];
      const itemWarnings = [...row.warnings];
      let hasNewMarks = false;
      let hasUpdatedMarks = false;
      let hasConflict = false;

      for (const entry of row.entries) {
        if (!entry.status) continue;
        const existingAtt = existingAttByDate.get(entry.date);
        const sideStatus = flowType === 'CSKH_ATTENDANCE' ? existingAtt?.cs_status : existingAtt?.teacher_status;
        const otherSideStatus = flowType === 'CSKH_ATTENDANCE' ? existingAtt?.teacher_status : existingAtt?.cs_status;
        const sideTopic = flowType === 'TEACHER_ATTENDANCE' ? existingAtt?.lesson_topic : null;

        if (!existingAtt) {
          hasNewMarks = true;
          fieldDiffs.push({
            field: entry.date,
            label: `Ngày ${entry.date}`,
            before: null,
            sourceValue: entry.rawValue,
            after: `${attendanceStatusLabel(entry.status)}${entry.lessonTopic ? ` (${entry.lessonTopic})` : ''}`,
          });
        } else if (sideStatus !== entry.status || (flowType === 'TEACHER_ATTENDANCE' && entry.lessonTopic && sideTopic !== entry.lessonTopic)) {
          hasUpdatedMarks = true;
          fieldDiffs.push({
            field: entry.date,
            label: `Ngày ${entry.date}`,
            before: sideStatus ? attendanceStatusLabel(sideStatus) : 'Chưa chấm',
            sourceValue: entry.rawValue,
            after: `${attendanceStatusLabel(entry.status)}${entry.lessonTopic ? ` (${entry.lessonTopic})` : ''}`,
          });
        }

        if (otherSideStatus && otherSideStatus !== entry.status) {
          hasConflict = true;
          const otherRoleLabel = flowType === 'CSKH_ATTENDANCE' ? 'Giáo viên' : 'CVHT';
          itemWarnings.push(
            `Ngày ${entry.date}: Lệch điểm danh với ${otherRoleLabel} (${otherRoleLabel}: ${attendanceStatusLabel(otherSideStatus)} vs Sheet: ${attendanceStatusLabel(entry.status)})`
          );
        }
      }

      const reconciliationWarnings: string[] = [];
      if (flowType === 'CSKH_ATTENDANCE') {
        const effectiveAttendance = (ec?.attendance || []).filter((att: any) =>
          !att.deleted_at &&
          (att.reconciliation_state === ReconciliationState.MATCHED ||
            att.reconciliation_state === ReconciliationState.RESOLVED)
        );
        const countStatus = (...statuses: AttendanceStatus[]) =>
          effectiveAttendance.filter((att: any) => statuses.includes(att.status)).length;
        const comparisons: Array<{ label: string; sheet: number | null; web: number }> = [
          { label: 'Tổng số buổi', sheet: row.sourceTotalSessions, web: Number(matchedEnr.total_sessions || 0) },
          { label: 'Số buổi đã học', sheet: row.sourceTotalAttended, web: countStatus(AttendanceStatus.ATTENDED) },
          {
            label: 'Nghỉ có phép',
            sheet: row.sourceAbsentApproved,
            web: countStatus(AttendanceStatus.ABSENT_APPROVED_A, AttendanceStatus.LEAVE_B),
          },
          {
            label: 'Nghỉ không phép',
            sheet: row.sourceAbsentUnapproved,
            web: countStatus(AttendanceStatus.ABSENT_UNAPPROVED_C),
          },
          {
            label: 'Giáo viên nghỉ',
            sheet: row.sourceTeacherAbsent,
            web: countStatus(AttendanceStatus.TEACHER_ABSENT_D),
          },
        ];
        for (const comparison of comparisons) {
          if (comparison.sheet !== null && comparison.sheet !== comparison.web) {
            reconciliationWarnings.push(
              `${comparison.label}: Sheet ${comparison.sheet}, Web ${comparison.web} — chỉ cảnh báo, không ghi đè.`
            );
          }
        }
        itemWarnings.push(...reconciliationWarnings);
      }

      if (fieldDiffs.length === 0) {
        if (reconciliationWarnings.length > 0) {
          items.push({
            itemKey: `${itemKey}::RECONCILIATION`,
            rowNumber: row.rowNumber,
            externalId: row.externalId,
            studentName: student.full_name || row.studentName,
            classCode: row.classCode || ec?.class?.class_code || null,
            programType,
            entityType: 'Attendance',
            action: 'UPDATE',
            defaultSelected: false,
            summaryText: `Đối chiếu tổng hợp điểm danh: ${reconciliationWarnings.length} chênh lệch (không ghi đè Web)`,
            fieldDiffs: [],
            warnings: itemWarnings,
            errors: [],
            _payload: { reconciliationOnly: true },
          });
        } else {
          unchangedCount++;
        }
        continue;
      }

      const action: 'CREATE' | 'UPDATE' | 'CONFLICT' = hasConflict
        ? 'CONFLICT'
        : hasNewMarks && !hasUpdatedMarks
          ? 'CREATE'
          : 'UPDATE';

      items.push({
        itemKey,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        studentName: student.full_name || row.studentName,
        classCode: row.classCode || ec?.class?.class_code || null,
        programType,
        entityType: 'Attendance',
        action,
        defaultSelected: true,
        summaryText: `${action === 'CREATE' ? 'Thêm' : action === 'CONFLICT' ? 'Xung đột' : 'Cập nhật'} ${fieldDiffs.length} buổi điểm danh (${flowType === 'CSKH_ATTENDANCE' ? 'CVHT' : 'Giáo viên'})`,
        fieldDiffs,
        warnings: itemWarnings,
        errors: [],
        _payload: {
          row: { ...row, startTime: effectiveStartTime },
          flowType,
          studentId: student.id,
          enrollmentId: matchedEnr.id,
          enrollmentClassId: ec?.id || null,
          classId: ec?.class_id || null,
        },
      });
    }

    const previewToken = crypto.randomBytes(16).toString('hex');
    return {
      previewToken,
      configId: config.id,
      configCode: config.code,
      createdAtMs: Date.now(),
      syncYear,
      filterConfig,
      sheetName: config.sheet_name,
      fileHash,
      sourceLabel,
      totalRowsScanned,
      filteredOutCount,
      unchangedCount,
      warnings,
      items,
      discoveredReportLinks: teacherId
        ? discoveredReportLinks.filter(link => teacherStudentIds.has(link.externalId))
        : discoveredReportLinks,
    };
  }

  /**
   * Build Preview for Flow 4: STUDY_REPORT
   */
  private async buildStudyReportPreview(
    config: any,
    workbook: ExcelJS.Workbook,
    programType: 'JLPT' | 'KAIWA',
    filterConfig: SyncFilterConfig,
    fileHash: string,
    sourceLabel: string,
    actorId?: number,
  ): Promise<CachedPreviewSession> {
    const parsed =
      programType === 'KAIWA'
        ? parseKaiwaStudyReportWorkbook(workbook, config.sheet_name)
        : parseJlptStudyReportWorkbook(workbook, config.sheet_name);

    // Branch 1: JLPT multi-student 'Chuyên cần HV' sheet (22 columns A..V matched by (Mã lớp + Họ và tên))
    if (programType === 'JLPT' && parsed.jlptChuyenCanRows && parsed.jlptChuyenCanRows.length > 0) {
      const normalizePersonName = (name?: string | null) =>
        String(name || '')
          .trim()
          .replace(/\s+/g, ' ')
          .toLowerCase();

      const targetClassFilter = config.target_class_code
        ? cleanJlptClassCode(config.target_class_code).toUpperCase()
        : '';
      const targetStudentNameFilter = config.target_student_name
        ? normalizePersonName(config.target_student_name)
        : '';

      const allJlptStudents = await prisma.student.findMany({
        where: {
          deleted_at: null,
          enrollments: {
            some: { program_type: 'JLPT' },
          },
        },
        include: {
          enrollments: {
            where: { program_type: 'JLPT' },
            include: {
              package: true,
              enrollment_classes: { include: { class: { select: LEGACY_CLASS_SCALAR_SELECT } } },
            },
            orderBy: { created_at: 'desc' },
          },
        },
      });

      const items: SheetSyncPreviewItem[] = [];
      let unchangedCount = 0;
      let filteredOutCount = 0;

      for (const row of parsed.jlptChuyenCanRows) {
        const rowClassUpper = cleanJlptClassCode(row.classCode).toUpperCase();
        const rowNameNorm = normalizePersonName(row.studentName);

        if (targetClassFilter && rowClassUpper !== targetClassFilter) {
          filteredOutCount++;
          continue;
        }
        if (targetStudentNameFilter && rowNameNorm !== targetStudentNameFilter) {
          filteredOutCount++;
          continue;
        }

        // Match student + JLPT enrollment strictly by (Mã lớp + Họ và tên)
        let matchedStudent: (typeof allJlptStudents)[number] | undefined;
        let matchedEnrollment: (typeof allJlptStudents)[number]['enrollments'][number] | undefined;

        for (const stu of allJlptStudents) {
          if (normalizePersonName(stu.full_name) !== rowNameNorm) continue;
          const enr = stu.enrollments.find((e) => {
            const meta = (e.program_metadata || {}) as Record<string, any>;
            const metaCls = cleanJlptClassCode(meta.latest_class_code).toUpperCase();
            if (metaCls && metaCls === rowClassUpper) return true;
            return e.enrollment_classes.some((ec) => {
              const cCode = cleanJlptClassCode(ec.class?.class_code).toUpperCase();
              const cName = cleanJlptClassCode(ec.class?.class_name).toUpperCase();
              return cCode === rowClassUpper || cName === rowClassUpper;
            });
          });
          if (enr) {
            matchedStudent = stu;
            matchedEnrollment = enr;
            break;
          }
        }

        const itemKey = `STUDY_REPORT::JLPT::${row.classCode}::${row.studentName}::r${row.rowNumber}`;

        if (!matchedStudent || !matchedEnrollment) {
          const errMsg = `Không tìm thấy học viên [${row.studentName}] thuộc lớp [${row.classCode}] trên Web`;
          items.push({
            itemKey,
            rowNumber: row.rowNumber,
            externalId: `JLPT_${row.classCode}_r${row.rowNumber}`,
            studentName: row.studentName,
            classCode: row.classCode,
            programType: 'JLPT',
            entityType: 'StudyReport',
            action: 'INVALID',
            defaultSelected: false,
            summaryText: errMsg,
            fieldDiffs: [],
            warnings: [],
            errors: [errMsg],
            _payload: { jlptChuyenCanRow: row },
          });
          continue;
        }

        const existingMeta =
          matchedEnrollment.program_metadata && typeof matchedEnrollment.program_metadata === 'object'
            ? (matchedEnrollment.program_metadata as Record<string, any>)
            : {};
        const prevChuyenCan =
          existingMeta.jlpt_chuyen_can && typeof existingMeta.jlpt_chuyen_can === 'object'
            ? (existingMeta.jlpt_chuyen_can as Record<string, any>)
            : null;
        const prevOverrides =
          existingMeta.jlpt_chuyen_can_overrides && typeof existingMeta.jlpt_chuyen_can_overrides === 'object'
            ? (existingMeta.jlpt_chuyen_can_overrides as Record<string, any>)
            : {};

        const diffs: SheetSyncFieldDiff[] = [];
        const addMetricDiff = (field: string, label: string, beforeVal: any, afterVal: any) => {
          const bStr = beforeVal === null || beforeVal === undefined ? '' : String(beforeVal).trim();
          const aStr = afterVal === null || afterVal === undefined ? '' : String(afterVal).trim();
          if (bStr !== aStr && aStr !== '') {
            diffs.push({ field, label, before: beforeVal ?? null, after: afterVal });
          }
        };

        addMetricDiff(
          'attended_sessions',
          'Số buổi tham gia (C)',
          prevOverrides.attended_sessions ?? prevChuyenCan?.attendedSessions ?? (matchedEnrollment as any).total_attended,
          row.attendedSessions
        );
        addMetricDiff(
          'total_marked_sessions',
          'Tổng buổi đã điểm danh (D)',
          prevOverrides.total_marked_sessions ?? prevChuyenCan?.totalMarkedSessions,
          row.totalMarkedSessions
        );
        addMetricDiff(
          'attendance_rate',
          'Tỷ lệ tham gia (E)',
          prevChuyenCan?.attendanceRate,
          row.attendanceRate
        );
        addMetricDiff(
          'average_exam_score',
          'Điểm KT trung bình (F)',
          prevOverrides.average_exam_score ?? prevChuyenCan?.averageExamScore,
          row.averageExamScore
        );
        addMetricDiff(
          'homework_completed_sessions',
          'Số buổi đã làm bài (G)',
          prevOverrides.homework_completed_sessions ?? prevChuyenCan?.homeworkCompletedSessions,
          row.homeworkCompletedSessions
        );
        addMetricDiff(
          'max_consecutive_absent',
          'Chuỗi vắng liên tiếp tối đa (H)',
          prevOverrides.max_consecutive_absent ?? prevChuyenCan?.maxConsecutiveAbsent,
          row.maxConsecutiveAbsent
        );
        addMetricDiff(
          'absent_warning',
          'Cảnh báo vắng (I)',
          prevChuyenCan?.absentWarning,
          row.absentWarning
        );
        addMetricDiff(
          'max_consecutive_no_homework',
          'Chuỗi không làm bài tối đa (J)',
          prevOverrides.max_consecutive_no_homework ?? prevChuyenCan?.maxConsecutiveNoHomework,
          row.maxConsecutiveNoHomework
        );
        addMetricDiff(
          'no_homework_warning',
          'Cảnh báo không làm bài (K)',
          prevChuyenCan?.noHomeworkWarning,
          row.noHomeworkWarning
        );
        addMetricDiff(
          'exchange_info',
          'Thông tin trao đổi (L)',
          matchedEnrollment.exchange_info ?? prevChuyenCan?.exchangeInfo,
          row.exchangeInfo
        );
        addMetricDiff(
          'course_track',
          'Khoá (O)',
          existingMeta.course_track ?? prevChuyenCan?.courseTrack,
          row.courseTrack
        );
        addMetricDiff('last_exam_name', 'KT gần nhất (P)', prevChuyenCan?.lastExamName, row.lastExamName);
        addMetricDiff('last_exam_session', 'Buổi KT gần nhất (Q)', prevChuyenCan?.lastExamSession, row.lastExamSession);
        addMetricDiff(
          'sessions_since_last_exam',
          'Cách đây (buổi) (R)',
          prevChuyenCan?.sessionsSinceLastExam,
          row.sessionsSinceLastExam
        );
        addMetricDiff('next_exam_name', 'KT tiếp theo (S)', prevChuyenCan?.nextExamName, row.nextExamName);
        addMetricDiff('next_exam_session', 'Buổi KT tiếp theo (T)', prevChuyenCan?.nextExamSession, row.nextExamSession);
        addMetricDiff(
          'sessions_until_next_exam',
          'Còn (buổi) (U)',
          prevChuyenCan?.sessionsUntilNextExam,
          row.sessionsUntilNextExam
        );
        addMetricDiff(
          'exam_schedule_warning',
          'Cảnh báo lịch KT (V)',
          prevChuyenCan?.examScheduleWarning,
          row.examScheduleWarning
        );

        if (diffs.length === 0) {
          unchangedCount++;
          continue;
        }

        const isFirstSync = !prevChuyenCan;
        items.push({
          itemKey,
          rowNumber: row.rowNumber,
          externalId: matchedStudent.external_id || String(matchedStudent.id),
          studentName: matchedStudent.full_name,
          classCode: row.classCode,
          programType: 'JLPT',
          entityType: 'StudyReport',
          action: isFirstSync ? 'CREATE' : 'UPDATE',
          defaultSelected: true,
          summaryText: `Đồng bộ Chuyên cần JLPT (${diffs.length} chỉ số: ${diffs
            .slice(0, 4)
            .map((d) => d.label)
            .join(', ')}${diffs.length > 4 ? '...' : ''})`,
          fieldDiffs: diffs,
          warnings: [],
          errors: [],
          _payload: {
            enrollmentId: matchedEnrollment.id,
            studentId: matchedStudent.id,
            jlptChuyenCanRow: row,
            parsed,
          },
        });
      }

      const previewToken = crypto.randomBytes(16).toString('hex');
      return {
        previewToken,
        configId: config.id,
        configCode: config.code,
        createdAtMs: Date.now(),
        syncYear: null,
        filterConfig,
        sheetName: parsed.sheetName || config.sheet_name,
        fileHash,
        sourceLabel,
        totalRowsScanned: parsed.jlptChuyenCanRows.length,
        filteredOutCount,
        unchangedCount,
        warnings: parsed.warnings,
        items,
        discoveredReportLinks: [],
      };
    }

    const extId = config.target_student_external_id || parsed.detectedStudentExternalId || '';
    const stuName = config.target_student_name || parsed.detectedStudentName || `Học viên ${extId || config.code}`;
    const clsCode = config.target_class_code || parsed.detectedPackageCode || null;

    const items: SheetSyncPreviewItem[] = [];
    let unchangedCount = 0;

    const studentId = kaiwaStudyReportStudentId(config.code);
    const enrollmentScope = studentId
      ? await this.kaiwaStudyReportEnrollmentScope(await this.getSyncActor(actorId))
      : undefined;
    const include = {
      enrollments: {
        where: enrollmentScope,
        include: {
          package: true,
          enrollment_classes: { include: { class: { select: LEGACY_CLASS_SCALAR_SELECT } } },
        },
        orderBy: { created_at: 'desc' as const },
      },
    };
    let student = studentId || extId
      ? await prisma.student.findFirst({ where: { deleted_at: null, ...(studentId ? { id: studentId } : { external_id: extId }) }, include })
      : null;
    if (!studentId && !student && stuName) {
      student = await prisma.student.findFirst({ where: { full_name: stuName, deleted_at: null }, include });
    }

    const itemKey = `STUDY_REPORT::${programType}::${extId || config.code}`;

    if (!student || student.enrollments.length === 0) {
      items.push({
        itemKey,
        rowNumber: 1,
        externalId: extId || 'UNKNOWN',
        studentName: stuName,
        classCode: clsCode,
        programType,
        entityType: 'StudyReport',
        action: 'INVALID',
        defaultSelected: false,
        summaryText: `Không tìm thấy hồ sơ học viên [${extId || stuName}] trên Web để gắn Báo cáo học tập`,
        fieldDiffs: [],
        warnings: parsed.warnings,
        errors: [
          `Học viên [${extId} - ${stuName}] chưa tồn tại trên Web. Vui lòng đồng bộ Dữ liệu học viên trước.`,
        ],
        _payload: { parsed },
      });
    } else {
      // Match best enrollment for programType and package/classCode
      let enrollment =
        student.enrollments.find(
          (e) =>
            e.program_type === programType &&
            clsCode &&
            (e.package?.code?.toUpperCase() === clsCode.toUpperCase() ||
              e.enrollment_classes.some((ec) => ec.class?.class_code?.toUpperCase() === clsCode.toUpperCase()))
        ) ||
        student.enrollments.find((e) => e.program_type === programType) ||
        student.enrollments[0];

      const existingMeta =
        enrollment.program_metadata && typeof enrollment.program_metadata === 'object'
          ? (enrollment.program_metadata as Record<string, any>)
          : {};
      const existingReport = existingMeta.study_report || null;

      const diffs: SheetSyncFieldDiff[] = [];

      if (programType === 'KAIWA' && parsed.kaiwaReport) {
        if (!isDeepStrictEqual(existingReport, parsed.kaiwaReport)) {
          diffs.push({
            field: 'study_report',
            label: 'Báo cáo học tập Kaiwa (Tab 1)',
            before: existingReport ? 'Đã có dữ liệu' : null,
            after: `Cập nhật báo cáo Kaiwa (${stuName})`,
          });
        }
      } else if (programType === 'JLPT' && parsed.jlptDailyReports) {
        const prevCount = Array.isArray(existingReport?.jlpt_daily_reports)
          ? existingReport.jlpt_daily_reports.length
          : 0;
        const nextCount = parsed.jlptDailyReports.length;
        if (JSON.stringify(existingReport?.jlpt_daily_reports || []) !== JSON.stringify(parsed.jlptDailyReports)) {
          diffs.push({
            field: 'jlpt_daily_reports',
            label: 'Nhận xét buổi học JLPT',
            before: prevCount > 0 ? `${prevCount} buổi nhận xét` : null,
            after: `${nextCount} buổi nhận xét (${parsed.jlptDailyReports.map((d) => d.dateLabel).slice(0, 4).join(', ')}${nextCount > 4 ? '...' : ''})`,
          });
        }
      }

      if (diffs.length === 0) {
        unchangedCount = 1;
      } else {
        const isFirstReport = !existingReport;
        items.push({
          itemKey,
          rowNumber: 1,
          externalId: student.external_id || extId,
          studentName: student.full_name,
          classCode: clsCode || enrollment.package?.code || null,
          programType,
          entityType: 'StudyReport',
          action: isFirstReport ? 'CREATE' : 'UPDATE',
          defaultSelected: true,
          summaryText: diffs[0].after,
          fieldDiffs: diffs,
          warnings: parsed.warnings,
          errors: [],
          _payload: {
            enrollmentId: enrollment.id,
            studentId: student.id,
            parsed,
          },
        });
      }
    }

    const previewToken = crypto.randomBytes(16).toString('hex');
    return {
      previewToken,
      configId: config.id,
      configCode: config.code,
      createdAtMs: Date.now(),
      syncYear: null,
      filterConfig,
      sheetName: parsed.sheetName || config.sheet_name,
      fileHash,
      sourceLabel,
      totalRowsScanned: programType === 'JLPT' ? parsed.jlptDailyReports?.length || 1 : 1,
      filteredOutCount: 0,
      unchangedCount,
      warnings: parsed.warnings,
      items,
      discoveredReportLinks: [],
    };
  }

  /* ==========================================================================
   * COMMIT ENGINE (POST /api/v1/imports/sheet-sync/configs/:code/commit)
   * ========================================================================== */

  public async commitConfigSync(
    idOrCode: string,
    options?: {
      previewToken?: string;
      selectedItemKeys?: string[];
      sync_year?: number | null;
      filter_config?: SyncFilterConfig;
      actorId?: number;
      triggerType?: 'MANUAL' | 'AUTO';
      scheduledVersion?: Date;
      limit?: number;
    }
  ) {
    const startMs = Date.now();
    const config = await this.findConfigByIdOrCode(idOrCode);
    const triggerType: 'MANUAL' | 'AUTO' = options?.triggerType || 'MANUAL';
    if (triggerType === 'AUTO' && (!config.enabled || options?.scheduledVersion?.getTime() !== config.updated_at.getTime())) {
      throw new AppError(409, 'Nguồn đã tắt lịch hoặc vừa thay đổi cấu hình.');
    }
    this.assertLegacyTeacherFlow(config);
    const cvhtOwner = this.kaiwaCvhtOwner(config);
    const teacher = await this.checkTeacherSourceProgram(config);
    if (config.flow_type === 'JLPT_CARE') {
      if (triggerType === 'AUTO' && !options?.previewToken) {
        const preview = await this.previewConfig(config.code, { actorId: options?.actorId, scheduled: true });
        return this.commitJlptCarePreview(config, { ...options, previewToken: preview.previewToken });
      }
      return this.commitJlptCarePreview(config, options);
    }
    if (config.flow_type === 'JLPT_LEARNING_LOG') return this.commitJlptPreview(config, options);
    if (Array.isArray(options?.selectedItemKeys) && options.selectedItemKeys.length === 0) {
      throw new AppError(400, 'Chưa chọn mục đồng bộ');
    }

    let session = options?.previewToken ? previewCache.get(options.previewToken) : undefined;
    if ((cvhtOwner || teacher) && options?.previewToken && (!session || session.configId !== config.id ||
      session.actorId !== options.actorId || Date.now() - session.createdAtMs > PREVIEW_CACHE_TTL_MS
      || (teacher && session.configFingerprint !== this.jlptConfigFingerprint(config)))) {
      throw new AppError(409, 'Phiên xem trước đã hết hạn hoặc không thuộc nguồn này. Hãy xem trước lại.');
    }
    if (!session || session.configId !== config.id) {
      // Build fresh preview session
      const preview = await this.previewConfig(config.code, {
        sync_year: options?.sync_year,
        filter_config: options?.filter_config,
        limit: options?.limit,
        actorId: options?.actorId,
        scheduled: triggerType === 'AUTO',
      });
      session = previewCache.get(preview.previewToken);
    }

    if (!session) {
      throw new AppError(400, 'Không thể khởi tạo phiên đồng bộ');
    }

    const selectedSet =
      Array.isArray(options?.selectedItemKeys) && options!.selectedItemKeys.length > 0
        ? new Set(options!.selectedItemKeys)
        : null;

    await this.claimSyncRun(config, triggerType);

    let runId: number | undefined;
    try {
      // Create GoogleSheetSyncRun record
      const run = await prisma.googleSheetSyncRun.create({
        data: {
          config_id: config.id,
          config_code: config.code,
          config_name: config.name,
          flow_type: config.flow_type || 'STUDENT_MASTER',
          program_type: config.program_type,
          trigger_type: triggerType,
          status: 'SUCCESS',
          sync_year: session.syncYear,
          filter_snapshot: session.filterConfig as Prisma.InputJsonValue,
          total_rows: session.totalRowsScanned,
          unchanged_count: session.unchangedCount,
          triggered_by_id: options?.actorId || null,
        },
      });
      runId = run.id;

      let createdCount = 0;
      let updatedCount = 0;
      let conflictCount = 0;
      let failedCount = 0;
      let unchangedCount = session.unchangedCount;
      const byCvht: Record<string, number> = {};

      const { mapping: defaultMapping, defaultCsId: fallbackDefaultCsId } = await this.buildDefaultCvhtMapping();
      const configuredMapping =
        config.cvht_mapping && typeof config.cvht_mapping === 'object'
          ? (config.cvht_mapping as Record<string, number>)
          : {};
      const cvhtToCsId: Record<string, number> = {
        ...defaultMapping,
        ...configuredMapping,
      };
      const effectiveDefaultCsId = config.default_cs_id || fallbackDefaultCsId;

      // Auto-upsert discovered Study Report configs
      for (const link of session.discoveredReportLinks) {
        await this.autoUpsertStudyReportConfig(link, effectiveDefaultCsId);
      }

      for (const item of session.items) {
        // Aggregate values from Sheets are reconciliation-only and must never mutate Web data.
        if (item._payload?.reconciliationOnly === true) {
          await prisma.googleSheetSyncRunItem.create({
            data: {
              run_id: run.id,
              row_number: item.rowNumber,
              external_id: item.externalId,
              student_name: item.studentName,
              class_code: item.classCode,
              entity_type: item.entityType,
              action: item.action,
              status: 'SKIPPED',
              summary_text: item.summaryText,
              field_diffs: item.fieldDiffs as unknown as Prisma.InputJsonValue,
              warnings: item.warnings as unknown as Prisma.InputJsonValue,
            },
          });
          continue;
        }

        // In AUTO mode or when selectedSet is not provided: skip INVALID items, apply CREATE/UPDATE/CONFLICT
        const isSelected = selectedSet ? selectedSet.has(item.itemKey) : item.defaultSelected;

        if (item.action === 'INVALID') {
          failedCount++;
          await prisma.googleSheetSyncRunItem.create({
            data: {
              run_id: run.id,
              row_number: item.rowNumber,
              external_id: item.externalId,
              student_name: item.studentName,
              class_code: item.classCode,
              entity_type: item.entityType,
              action: 'INVALID',
              status: 'FAILED',
              summary_text: item.summaryText,
              field_diffs: item.fieldDiffs as unknown as Prisma.InputJsonValue,
              warnings: item.warnings as unknown as Prisma.InputJsonValue,
              error_message: item.errors.join('; ') || item.summaryText,
            },
          });
          continue;
        }

        if (!isSelected) {
          await prisma.googleSheetSyncRunItem.create({
            data: {
              run_id: run.id,
              row_number: item.rowNumber,
              external_id: item.externalId,
              student_name: item.studentName,
              class_code: item.classCode,
              entity_type: item.entityType,
              action: item.action,
              status: 'SKIPPED',
              summary_text: `Bỏ qua theo lựa chọn người dùng: ${item.summaryText}`,
              field_diffs: item.fieldDiffs as unknown as Prisma.InputJsonValue,
              warnings: item.warnings as unknown as Prisma.InputJsonValue,
            },
          });
          continue;
        }

        try {
          if (item.entityType === 'StudentEnrollment') {
            const apply = (db?: Prisma.TransactionClient) => this.applyStudentEnrollmentItem(
              config, item, cvhtToCsId, cvhtOwner ?? effectiveDefaultCsId, options?.actorId, db,
            );
            const applied = cvhtOwner
              ? await this.applyInKaiwaCvhtScope(cvhtOwner, item._payload?.existingEnrollmentId, apply)
              : await apply();
            if (!applied) {
              unchangedCount++;
              await prisma.googleSheetSyncRunItem.create({ data: {
                run_id: run.id,
                row_number: item.rowNumber,
                external_id: item.externalId,
                student_name: item.studentName,
                class_code: item.classCode,
                entity_type: 'StudentEnrollment',
                action: 'SKIPPED',
                status: 'SKIPPED',
                summary_text: 'Ghi danh đã được đồng bộ từ nguồn tổng',
              } });
              continue;
            }
            const reportRow = item._payload?.row as NormalizedSheetRow | undefined;
            if (reportRow && config.program_type === 'KAIWA'
              && reportRow.studyReportUrl && this.extractSpreadsheetId(reportRow.studyReportUrl)) {
              await this.autoUpsertStudyReportConfig({
                externalId: reportRow.externalId,
                studentName: reportRow.fullName,
                classCode: reportRow.classCode,
                packageCode: reportRow.packageCode,
                programType: 'KAIWA',
                studyReportUrl: reportRow.studyReportUrl,
              }, applied.afterSnapshot?.csId ?? cvhtOwner ?? effectiveDefaultCsId);
            }
            const cvhtKey = item._payload?.row?.cvhtCode || 'UNASSIGNED';
            byCvht[cvhtKey] = (byCvht[cvhtKey] || 0) + 1;
            if (!applied.beforeSnapshot.existed) createdCount++;
            else updatedCount++;

            await prisma.googleSheetSyncRunItem.create({
              data: {
                run_id: run.id,
                row_number: item.rowNumber,
                external_id: item.externalId,
                student_name: item.studentName,
                class_code: item.classCode,
                entity_type: 'StudentEnrollment',
                entity_id: String(applied.enrollmentId),
                action: applied.beforeSnapshot.existed ? 'UPDATE' : 'CREATE',
                status: 'APPLIED',
                summary_text: item.summaryText,
                field_diffs: item.fieldDiffs as unknown as Prisma.InputJsonValue,
                before_snapshot: applied.beforeSnapshot as Prisma.InputJsonValue,
                after_snapshot: applied.afterSnapshot as Prisma.InputJsonValue,
                warnings: item.warnings as unknown as Prisma.InputJsonValue,
              },
            });
          } else if (item.entityType === 'Attendance') {
            const apply = (db?: Prisma.TransactionClient) => this.applyAttendanceItem(
              config, item, cvhtOwner ?? effectiveDefaultCsId, options?.actorId, db,
            );
            const applied = cvhtOwner
              ? await this.applyInKaiwaCvhtScope(cvhtOwner, item._payload?.enrollmentId, apply)
              : teacher ? await prisma.$transaction(async tx => {
                const matches = await tx.enrollmentClass.findFirst({
                  where: {
                    id: item._payload?.enrollmentClassId ?? -1,
                    class_id: item._payload?.classId ?? -1,
                    enrollment: { program_type: config.program_type, student: { deleted_at: null } },
                    class: { program_type: config.program_type as 'KAIWA' | 'JLPT',
                      class_teachers: { some: { teacher_id: teacher.id } } },
                  },
                  select: { class: { select: { class_teachers: {
                    where: { teacher_id: teacher.id }, select: teacherAssignmentWindowSelect,
                  } } } },
                });
                const row: ParsedStudentAttendanceRow = item._payload.row;
                if (!matches || row.entries.some(entry => !findEffectiveAssignment(
                  matches.class.class_teachers, new Date(`${entry.date}T00:00:00Z`),
                ))) throw new AppError(409, 'Lớp hoặc buổi học không thuộc giáo viên của nguồn. Hãy xem trước lại.');
                return apply(tx);
              }, { isolationLevel: 'Serializable' }) : await apply();
            if (item.action === 'CONFLICT') conflictCount++;
            if (item.action === 'CREATE') createdCount++;
            else updatedCount++;

            await prisma.googleSheetSyncRunItem.create({
              data: {
                run_id: run.id,
                row_number: item.rowNumber,
                external_id: item.externalId,
                student_name: item.studentName,
                class_code: item.classCode,
                entity_type: 'Attendance',
                entity_id: String(applied.enrollmentClassId),
                action: item.action,
                status: 'APPLIED',
                summary_text: item.summaryText,
                field_diffs: item.fieldDiffs as unknown as Prisma.InputJsonValue,
                before_snapshot: applied.beforeSnapshot as Prisma.InputJsonValue,
                after_snapshot: applied.afterSnapshot as Prisma.InputJsonValue,
                warnings: item.warnings as unknown as Prisma.InputJsonValue,
              },
            });
          } else if (item.entityType === 'StudyReport') {
            const applied = await this.applyStudyReportItem(config, item, options?.actorId);
            if (item.action === 'CREATE') createdCount++;
            else updatedCount++;

            await prisma.googleSheetSyncRunItem.create({
              data: {
                run_id: run.id,
                row_number: item.rowNumber,
                external_id: item.externalId,
                student_name: item.studentName,
                class_code: item.classCode,
                entity_type: 'StudyReport',
                entity_id: String(applied.enrollmentId),
                action: item.action,
                status: 'APPLIED',
                summary_text: item.summaryText,
                field_diffs: item.fieldDiffs as unknown as Prisma.InputJsonValue,
                before_snapshot: applied.beforeSnapshot as Prisma.InputJsonValue,
                after_snapshot: applied.afterSnapshot as Prisma.InputJsonValue,
                warnings: item.warnings as unknown as Prisma.InputJsonValue,
              },
            });
          }
        } catch (err: any) {
          failedCount++;
          await prisma.googleSheetSyncRunItem.create({
            data: {
              run_id: run.id,
              row_number: item.rowNumber,
              external_id: item.externalId,
              student_name: item.studentName,
              class_code: item.classCode,
              entity_type: item.entityType,
              action: item.action,
              status: 'FAILED',
              summary_text: item.summaryText,
              field_diffs: item.fieldDiffs as unknown as Prisma.InputJsonValue,
              warnings: item.warnings as unknown as Prisma.InputJsonValue,
              error_message: err?.message || String(err),
            },
          });
        }
      }

      const now = new Date();
      const durationMs = Math.max(1, Date.now() - startMs);
      const finalStatus =
        failedCount > 0
          ? createdCount + updatedCount > 0
            ? 'PARTIAL_FAILED'
            : 'FAILED'
          : 'SUCCESS';

      const updatedRun = await prisma.googleSheetSyncRun.update({
        where: { id: run.id },
        data: {
          status: finalStatus,
          created_count: createdCount,
          updated_count: updatedCount,
          conflict_count: conflictCount,
          failed_count: failedCount,
          unchanged_count: unchangedCount,
          duration_ms: durationMs,
          completed_at: now,
        },
      });

      const summaryResult: SheetSyncResult = {
        runId: updatedRun.id,
        code: config.code,
        programType: config.program_type,
        flowType: config.flow_type,
        skipped: false,
        totalRows: session.totalRowsScanned,
        unchangedRows: unchangedCount,
        createdCount,
        updatedCount,
        conflictCount,
        failedCount,
        byCvht,
        syncedAt: now.toISOString(),
        durationMs,
        triggerType,
        mode: 'DELTA',
      };

      const updatedConfig = await prisma.googleSheetSyncConfig.update({
        where: { id: config.id },
        data: {
          last_file_hash: failedCount === 0 ? session.fileHash : null,
          last_synced_at: now,
          last_status: finalStatus,
          last_summary: summaryResult as unknown as Prisma.InputJsonValue,
          last_error: null,
        },
      });

      await prisma.auditLog
        ?.create?.({
          data: {
            user_id: options?.actorId || effectiveDefaultCsId || 1,
            action: 'GOOGLE_SHEET_SYNC',
            entity_type: 'GoogleSheetSyncConfig',
            entity_id: config.code,
            after_data: {
              ...summaryResult,
              name: config.name,
              status: finalStatus,
            } as unknown as Prisma.InputJsonValue,
          },
        })
        .catch(() => {});

      previewCache.delete(session.previewToken);

      return {
        runId: updatedRun.id,
        status: finalStatus,
        summary: summaryResult,
        config: updatedConfig,
        ...summaryResult,
      };
    } catch (error: any) {
      previewCache.delete(session.previewToken);
      const completedAt = new Date();
      const message = error?.message || String(error);
      if (runId) await prisma.googleSheetSyncRun.update({
        where: { id: runId }, data: { status: 'FAILED', error_message: message, completed_at: completedAt },
      }).catch(() => {});
      await prisma.googleSheetSyncConfig.update({
        where: { id: config.id }, data: { last_status: 'FAILED', last_error: message, last_synced_at: completedAt },
      }).catch(() => {});
      throw error;
    }
  }

  private async commitJlptCarePreview(
    config: GoogleSheetSyncConfig,
    options?: { previewToken?: string; selectedItemKeys?: string[]; actorId?: number; triggerType?: 'MANUAL' | 'AUTO' },
  ) {
    const startMs = Date.now();
    const triggerType = options?.triggerType ?? 'MANUAL';
    const allowedCsIds = await this.getJlptCareScope(options?.actorId, true);
    const actorId = options!.actorId!;
    const cached = options?.previewToken ? previewCache.get(options.previewToken) : undefined;
    if (!cached || cached.configId !== config.id || cached.actorId !== actorId ||
      startMs - cached.createdAtMs > PREVIEW_CACHE_TTL_MS || cached.configFingerprint !== this.jlptCareConfigFingerprint(config)) {
      throw new AppError(409, 'Phiên xem trước đã hết hạn hoặc cấu hình đã đổi. Vui lòng xem trước lại.');
    }
    const selectedKeys = triggerType === 'AUTO' ? cached.items.filter(item => item.action === 'UPDATE').map(item => item.itemKey)
      : options?.selectedItemKeys;
    if (!Array.isArray(selectedKeys) || (triggerType === 'MANUAL' && !selectedKeys.length)) {
      throw new AppError(400, 'Chưa chọn mục đồng bộ');
    }
    const selected = new Set(selectedKeys);
    const items = cached.items.filter(item => item.action === 'UPDATE' && selected.has(item.itemKey));
    if (selected.size !== selectedKeys.length || items.length !== selected.size) {
      throw new AppError(400, 'Có mục đồng bộ không hợp lệ');
    }

    const sourceTypeMap = await this.getSourceTypeMap();
    const sourceType = this.resolveConfigSourceType(config, sourceTypeMap);
    const { buffer, sourceLabel } = await this.loadWorkbookBuffer({ ...config, source_type: sourceType,
      ...(triggerType === 'AUTO' && sourceType === 'GOOGLE_SHEET' ? { local_file_path: null } : {}) });
    const fileHash = this.sha256(buffer);
    if (fileHash !== cached.fileHash) {
      const workbook = await loadOptimizedWorkbook(buffer, [cached.sheetName]);
      const fresh = await this.buildJlptCarePreview(config, workbook, cached.filterConfig, fileHash, sourceLabel, { actorId });
      const freshByKey = new Map(fresh.items.map(item => [item.itemKey, item]));
      if (items.some(item => !isDeepStrictEqual(item._payload, freshByKey.get(item.itemKey)?._payload))) {
        throw new AppError(409, 'Nguồn hoặc dữ liệu Web đã thay đổi. Vui lòng xem trước lại.');
      }
    }
    if (!previewCache.delete(cached.previewToken)) throw new AppError(409, 'Phiên xem trước đã được sử dụng.');

    return prisma.$transaction(async tx => {
      const current = await tx.googleSheetSyncConfig.findUnique({ where: { id: config.id } });
      if (!current || current.last_status === 'SYNCING' || this.jlptCareConfigFingerprint(current) !== cached.configFingerprint) {
        throw new AppError(409, 'Cấu hình đã thay đổi hoặc đang đồng bộ. Vui lòng xem trước lại.');
      }
      await this.claimSyncRun(config, triggerType, tx);
      const enrollments = await tx.enrollment.findMany({
        where: { program_type: 'JLPT', student: { deleted_at: null,
          external_id: { in: items.map(item => item.externalId) } } },
        include: JLPT_CARE_ENROLLMENT_INCLUDE,
      });
      const enrollmentsByExternalId = new Map<string, JlptCareEnrollment[]>();
      for (const enrollment of enrollments) {
        const externalId = enrollment.student.external_id!;
        const group = enrollmentsByExternalId.get(externalId) ?? [];
        group.push(enrollment);
        enrollmentsByExternalId.set(externalId, group);
      }
      const invalid = cached.items.filter(item => item.action === 'INVALID');
      const status = invalid.length ? 'PARTIAL_FAILED' : 'SUCCESS';
      const run = await tx.googleSheetSyncRun.create({ data: {
        config_id: config.id, config_code: config.code, config_name: config.name, flow_type: 'JLPT_CARE',
        program_type: 'JLPT', trigger_type: triggerType, status, total_rows: cached.totalRowsScanned,
        updated_count: items.length, failed_count: invalid.length, unchanged_count: cached.unchangedCount,
        triggered_by_id: actorId,
      } });
      for (const item of items) {
        const { row, existingEnrollmentId, changes } = item._payload;
        const enrollment = matchJlptCareEnrollment(row, enrollmentsByExternalId.get(row.externalId) ?? []);
        if (!enrollment || enrollment.id !== existingEnrollmentId || (allowedCsIds && !allowedCsIds.has(enrollment.cs_id)) ||
          !isDeepStrictEqual(getJlptCareChanges(row, enrollment), changes)) {
          throw new AppError(409, 'Ghi danh hoặc nội dung chăm sóc trên Web đã đổi. Vui lòng xem trước lại.');
        }
        await writeJlptCareEnrollmentFields(tx, enrollment, changes.after);
        const before: JlptCareSnapshot = { ...changes.before, logs: [] };
        const after: JlptCareSnapshot = { ...changes.after, logs: [] };
        for (const log of changes.logs as ReturnType<typeof getJlptCareChanges>['logs']) {
          const saved = log.id
            ? await tx.careLog.update({ where: { id: log.id }, data: log.after })
            : await tx.careLog.create({ data: { ...log.after, enrollment_id: enrollment.id,
                after_session_number: log.session, cs_id: enrollment.cs_id || actorId, created_by_id: actorId } });
          before.logs.push({ id: saved.id, values: log.before });
          after.logs.push({ id: saved.id, values: log.after });
        }
        await tx.googleSheetSyncRunItem.create({ data: {
          run_id: run.id, row_number: item.rowNumber, external_id: item.externalId, student_name: item.studentName,
          class_code: item.classCode, entity_type: item.entityType, entity_id: String(enrollment.id), action: 'UPDATE',
          status: 'APPLIED', summary_text: item.summaryText, field_diffs: item.fieldDiffs as unknown as Prisma.InputJsonValue,
          before_snapshot: { enrollmentId: enrollment.id, jlptCare: before },
          after_snapshot: { enrollmentId: enrollment.id, jlptCare: after },
        } });
      }
      if (invalid.length) await tx.googleSheetSyncRunItem.createMany({ data: invalid.map(item => ({
        run_id: run.id, row_number: item.rowNumber, external_id: item.externalId, student_name: item.studentName,
        class_code: item.classCode, entity_type: item.entityType, action: 'INVALID', status: 'FAILED',
        summary_text: item.summaryText, error_message: item.errors.join(', '),
      })) });
      const completedAt = new Date();
      const summary: SheetSyncResult = { runId: run.id, code: config.code, programType: 'JLPT', flowType: 'JLPT_CARE',
        skipped: false, totalRows: cached.totalRowsScanned, unchangedRows: cached.unchangedCount, createdCount: 0,
        updatedCount: items.length, failedCount: invalid.length, byCvht: {}, syncedAt: completedAt.toISOString(),
        durationMs: Date.now() - startMs, triggerType, mode: 'DELTA' };
      await tx.googleSheetSyncRun.update({ where: { id: run.id }, data: { completed_at: completedAt, duration_ms: summary.durationMs } });
      await tx.googleSheetSyncConfig.update({ where: { id: config.id }, data: { last_status: status, last_error: null,
        last_synced_at: completedAt, last_summary: summary as unknown as Prisma.InputJsonValue, last_file_hash: fileHash } });
      return { ...summary, status: invalid.length ? 'PARTIAL' : 'SUCCESS', appliedCount: items.length,
        skippedCount: cached.items.length - items.length, summary };
    }, { isolationLevel: 'Serializable', timeout: 120_000 });
  }

  private async applyInKaiwaCvhtScope<T>(
    ownerId: number, enrollmentId: number | undefined, apply: (db: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    if (!enrollmentId) throw new AppError(409, 'Hãy xem trước lại nguồn CVHT để xác định ghi danh.');
    return prisma.$transaction(async tx => {
      const rows = await tx.$queryRaw<Array<{ id: number }>>`
        SELECT e.id FROM enrollments e JOIN students s ON s.id = e.student_id
        WHERE e.id = ${enrollmentId} AND e.program_type = 'KAIWA'
          AND e.cs_id = ${ownerId} AND s.deleted_at IS NULL
        FOR UPDATE
      `;
      if (!rows.length) throw new AppError(409, 'Ghi danh đã đổi CVHT hoặc được lưu trữ. Hãy xem trước lại.');
      return apply(tx);
    }, { timeout: 20000 });
  }

  /** Apply a single StudentEnrollment item and return snapshots for rollback. */
  private async applyStudentEnrollmentItem(
    config: any,
    item: SheetSyncPreviewItem,
    cvhtToCsId: Record<string, number>,
    effectiveDefaultCsId: number,
    actorId?: number,
    db: Prisma.TransactionClient = prisma,
  ): Promise<{ enrollmentId: number; beforeSnapshot: any; afterSnapshot: any } | null> {
    const row: NormalizedSheetRow = item._payload.row;
    const rowHash = this.sha256(JSON.stringify(row));
    const targetCsId =
      row.cvhtCode && cvhtToCsId[row.cvhtCode.toUpperCase()]
        ? cvhtToCsId[row.cvhtCode.toUpperCase()]
        : effectiveDefaultCsId;

    // Special branch: KAIWA_CARE (1.Chăm sóc) ONLY updates care & report fields (AI..BH) on an existing Kaiwa enrollment
    if (row.isKaiwaCareOnly) {
      const existingStudent = await db.student.findUnique({
        where: { external_id: row.externalId },
      });
      if (existingStudent?.deleted_at) {
        throw new AppError(400, 'Học viên đã được lưu trữ, không thể đồng bộ');
      }
      if (!existingStudent) {
        throw new AppError(
          400,
          'Học viên chưa có hồ sơ gốc trên Web (cấu hình 1.Chăm sóc chỉ cập nhật báo cáo & chăm sóc khi khớp ID)'
        );
      }

      const stuKaiwaEnrs = await db.enrollment.findMany({
        where: { student_id: existingStudent.id, program_type: 'KAIWA' },
        include: { package: true, care_logs: true },
        orderBy: { created_at: 'desc' },
      });
      const existingEnrollment = item._payload.existingEnrollmentId
        ? stuKaiwaEnrs.find((e) => e.id === Number(item._payload.existingEnrollmentId))
        : stuKaiwaEnrs.find((e) => e.package?.code?.toUpperCase() === row.packageCode.toUpperCase()) || stuKaiwaEnrs[0];

      if (!existingEnrollment) {
        throw new AppError(
          400,
          'Học viên chưa có hồ sơ gốc trên Web (cấu hình 1.Chăm sóc chỉ cập nhật báo cáo & chăm sóc khi khớp ID)'
        );
      }

      const beforeSnapshot = {
        existed: true,
        studentId: existingStudent.id,
        studentExisted: true,
        studentData: null,
        enrollmentId: existingEnrollment.id,
        enrollmentData: {
          status: existingEnrollment.status,
          total_sessions: existingEnrollment.total_sessions,
          total_attended: (existingEnrollment as any).total_attended,
          attended_previous_years: existingEnrollment.attended_previous_years,
          external_remaining_sessions: existingEnrollment.external_remaining_sessions,
          exchange_info: existingEnrollment.exchange_info,
          callback_note: existingEnrollment.callback_note,
          hot_issue_note: existingEnrollment.hot_issue_note,
          post_course_care: existingEnrollment.post_course_care,
          study_report_url: existingEnrollment.study_report_url,
          handed_over_at: existingEnrollment.handed_over_at,
          account_created_at: (existingEnrollment as any).account_created_at,
          program_metadata: existingEnrollment.program_metadata,
        },
      };

      const prevMeta =
        existingEnrollment.program_metadata && typeof existingEnrollment.program_metadata === 'object'
          ? (existingEnrollment.program_metadata as Record<string, any>)
          : {};
      const mergedMeta = {
        ...prevMeta,
        ...(row.programMetadata.attended_previous_years_raw !== undefined
          ? { attended_previous_years_raw: row.programMetadata.attended_previous_years_raw }
          : {}),
      };

      const rawPrevStr = row.programMetadata.attended_previous_years_raw;
      const isNumericPrev =
        rawPrevStr !== undefined &&
        rawPrevStr !== null &&
        String(rawPrevStr).trim() !== '' &&
        !Number.isNaN(Number(rawPrevStr));
      const nextAttendedPrevYears = isNumericPrev
        ? Math.round(Number(rawPrevStr))
        : existingEnrollment.attended_previous_years;

      const handedOverObj = row.handedOverAt ? new Date(row.handedOverAt) : existingEnrollment.handed_over_at;
      const accountCreatedObj = row.accountCreatedAt
        ? new Date(row.accountCreatedAt)
        : (existingEnrollment as any).account_created_at;

      const savedEnrollment = await db.enrollment.update({
        where: { id: existingEnrollment.id },
        data: {
          program_metadata: mergedMeta as Prisma.InputJsonValue,
          attended_previous_years: nextAttendedPrevYears,
          ...(row.totalAttended !== null ? { total_attended: row.totalAttended } : {}),
          ...(row.studyReportUrl ? { study_report_url: row.studyReportUrl } : {}),
          ...(row.exchangeInfo !== null ? { exchange_info: row.exchangeInfo } : {}),
          ...(row.callbackNote !== null ? { callback_note: row.callbackNote } : {}),
          ...(row.hotIssueNote !== null ? { hot_issue_note: row.hotIssueNote } : {}),
          ...(row.postCourseCare !== null ? { post_course_care: row.postCourseCare } : {}),
          ...(handedOverObj ? { handed_over_at: handedOverObj } : {}),
          ...(accountCreatedObj ? { account_created_at: accountCreatedObj } : {}),
          external_synced_at: new Date(),
        },
        include: { care_logs: true },
      });

      if (row.careLogs.length > 0) {
        const existingLogsBySession = new Map(
          savedEnrollment.care_logs
            .filter((cl) => cl.after_session_number !== null)
            .map((cl) => [cl.after_session_number!, cl])
        );
        const csForLog = savedEnrollment.cs_id || effectiveDefaultCsId;

        for (const cl of row.careLogs) {
          const found = existingLogsBySession.get(cl.after_session_number);
          if (!found) {
            await db.careLog.create({
              data: {
                enrollment_id: savedEnrollment.id,
                cs_id: csForLog,
                after_session_number: cl.after_session_number,
                content: cl.content,
                outcome: cl.outcome,
                created_by_id: actorId || csForLog,
              },
            });
          } else if (found.content !== cl.content || found.outcome !== cl.outcome) {
            await db.careLog.update({
              where: { id: found.id },
              data: {
                content: cl.content,
                outcome: cl.outcome,
              },
            });
          }
        }
      }

      await db.googleSheetRowState.upsert({
        where: {
          config_id_sync_key: {
            config_id: config.id,
            sync_key: row.syncKey,
          },
        },
        update: {
          row_number: row.rowNumber,
          row_hash: rowHash,
          student_id: existingStudent.id,
          enrollment_id: savedEnrollment.id,
        },
        create: {
          config_id: config.id,
          sync_key: row.syncKey,
          row_number: row.rowNumber,
          row_hash: rowHash,
          student_id: existingStudent.id,
          enrollment_id: savedEnrollment.id,
        },
      });

      const afterSnapshot = {
        studentId: existingStudent.id,
        enrollmentId: savedEnrollment.id,
        syncKey: row.syncKey,
        enrollmentData: {
          status: savedEnrollment.status,
          total_sessions: savedEnrollment.total_sessions,
          total_attended: (savedEnrollment as any).total_attended,
          attended_previous_years: savedEnrollment.attended_previous_years,
          external_remaining_sessions: savedEnrollment.external_remaining_sessions,
          exchange_info: savedEnrollment.exchange_info,
          callback_note: savedEnrollment.callback_note,
          hot_issue_note: savedEnrollment.hot_issue_note,
          post_course_care: savedEnrollment.post_course_care,
          study_report_url: savedEnrollment.study_report_url,
          handed_over_at: savedEnrollment.handed_over_at,
          account_created_at: (savedEnrollment as any).account_created_at,
          course_code: savedEnrollment.course_code,
          program_metadata: savedEnrollment.program_metadata,
        },
      };

      return {
        enrollmentId: savedEnrollment.id,
        beforeSnapshot,
        afterSnapshot,
      };
    }

    for (let attempt = 0; ; attempt++) {
      try {
        return await prisma.$transaction(
          tx => this.applyStudentMasterRow(tx, config.id, row, rowHash, targetCsId, actorId, item._payload.expectedProfile),
          { isolationLevel: 'Serializable' },
        );
      } catch (error) {
        if (attempt >= 2 || !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          (error.code !== 'P2034' && error.code !== 'P2002')) throw error;
      }
    }
  }

  private async applyStudentMasterRow(
    tx: Prisma.TransactionClient,
    configId: number,
    row: NormalizedSheetRow,
    rowHash: string,
    targetCsId: number,
    actorId?: number,
    expectedProfile?: Record<string, unknown>,
  ) {
    const identityError = studentMasterIdentityError(row);
    if (identityError) throw new AppError(400, identityError);

    const syncKey = studentMasterKey(row);
    const students = await tx.student.findMany({
      where: { OR: [
        { external_id: row.externalId },
        { enrollments: { some: {
          external_id: row.externalId,
          OR: STUDENT_MASTER_KEY_PREFIXES.map(prefix => ({ external_sync_key: { startsWith: prefix } })),
        } } },
      ] },
      include: { enrollments: { include: { package: true, enrollment_classes: true, care_logs: true } } },
    });
    if (students.length > 1) throw new AppError(409, 'Mã học viên khớp với nhiều hồ sơ trên Web');
    const existingStudent = students[0];
    if (existingStudent?.deleted_at) throw new AppError(400, 'Học viên đã được lưu trữ, không thể đồng bộ');
    const enrollments = existingStudent?.enrollments || [];
    const legacyState = await tx.googleSheetRowState.findUnique({
      where: { config_id_sync_key: { config_id: configId, sync_key: row.syncKey } },
    });
    if (legacyState?.row_hash === rowHash && enrollments.some(enrollment =>
      enrollment.id === legacyState.enrollment_id && isStudentMasterKey(enrollment.external_sync_key))) return null;
    const { enrollment: existingEnrollment, error } = matchStudentMasterEnrollment(row, enrollments);
    if (error) throw new AppError(409, error);
    const studentLocked = enrollments.some(enrollment => isStudentMasterKey(enrollment.external_sync_key));
    if (existingEnrollment && isStudentMasterKey(existingEnrollment.external_sync_key)) {
      const metadata = (existingEnrollment.program_metadata ?? {}) as Prisma.JsonObject;
      const diffs = sheetProfileDisplayDiffs(row, metadata);
      if (expectedProfile && diffs.some(({ field, before }) => expectedProfile[field] !== before)) {
        throw new AppError(409, 'Thông tin hiển thị đã thay đổi sau khi xem trước. Vui lòng xem trước lại.');
      }
      const rowState = { row_number: row.rowNumber, row_hash: rowHash, student_id: existingStudent.id, enrollment_id: existingEnrollment.id };
      await tx.googleSheetRowState.upsert({
        where: { config_id_sync_key: { config_id: configId, sync_key: syncKey } },
        update: rowState,
        create: { config_id: configId, sync_key: syncKey, ...rowState },
      });
      if (!diffs.length) return null;
      const before = Object.fromEntries(diffs.map(({ field }) => [field, {
        present: Object.hasOwn(metadata, field), value: metadata[field] ?? null,
      }]));
      const after = Object.fromEntries(diffs.map(({ field }) => [field, {
        present: true, value: row.programMetadata[field],
      }]));
      await tx.enrollment.update({
        where: { id: existingEnrollment.id },
        data: { program_metadata: { ...metadata, ...Object.fromEntries(diffs.map(({ field }) => [field, row.programMetadata[field]])) } },
      });
      const identity = {
        enrollmentId: existingEnrollment.id, studentId: existingStudent.id,
        syncKey: existingEnrollment.external_sync_key!, rowStateKey: syncKey,
      };
      return {
        enrollmentId: existingEnrollment.id,
        beforeSnapshot: { ...identity, existed: true, enrollmentData: {}, masterMetadata: before },
        afterSnapshot: { ...identity, enrollmentData: {}, masterMetadata: after, artifacts: {} },
      };
    }
    if (!studentLocked && !row.fullName) throw new AppError(400, 'Thiếu Họ tên học viên');

    const classFilter = row.classCode ? { class_code: row.classCode } : row.className ? { class_name: row.className } : null;
    const matchingClasses = classFilter
      ? await tx.class.findMany({
          where: classFilter,
          include: { class_schedules: true, class_teachers: true },
        })
      : [];
    const { existingClass, error: classError } = indexStudentMasterClasses(matchingClasses)(row);
    if (classError) throw new AppError(409, classError);
    const artifacts: MasterArtifacts = {};

    // 1. Package
    const existingPackage = await tx.package.findUnique({ where: { code: row.packageCode } });
    const pkg = existingPackage ?? await tx.package.create({ data: {
      code: row.packageCode,
      name: `Gói ${row.packageCode}`,
      default_total_sessions: row.totalSessions || 30,
      active: true,
    } });
    if (!existingPackage) artifacts.packageId = pkg.id;

    // 2. Sale
    let saleId: number | null = null;
    if (row.saleName) {
      const existingSale = await tx.sale.findUnique({ where: { code: row.saleName } });
      const sale = existingSale ?? await tx.sale.create({
        data: {
          code: row.saleName,
          name: row.saleName,
          active: true,
        },
      });
      saleId = sale.id;
      if (!existingSale) artifacts.saleId = sale.id;
    }

    // 3. Student
    const dobDate = row.dateOfBirth ? new Date(row.dateOfBirth) : null;

    const student = studentLocked ? existingStudent : await tx.student.upsert({
      where: { external_id: row.externalId },
      update: {
        full_name: row.fullName || existingStudent?.full_name || `Học viên ${row.externalId}`,
        ...(row.gender ? { gender: row.gender } : {}),
        ...(row.phone ? { phone: row.phone } : {}),
        ...(row.email ? { email: row.email } : {}),
        ...(dobDate ? { date_of_birth: dobDate } : {}),
        ...(row.birthYear !== null ? { birth_year: row.birthYear } : {}),
        ...(row.occupation ? { occupation: row.occupation } : {}),
      },
      create: {
        external_id: row.externalId,
        full_name: row.fullName || `Học viên ${row.externalId}`,
        gender: row.gender,
        phone: row.phone,
        email: row.email,
        date_of_birth: dobDate,
        birth_year: row.birthYear,
        occupation: row.occupation,
        note: row.salesNote,
      },
    });

    // 4. Enrollment before snapshot & upsert
    const studentFields = (record: typeof student) => ({
      full_name: record.full_name, gender: record.gender, phone: record.phone, email: record.email,
      date_of_birth: record.date_of_birth, birth_year: record.birth_year, occupation: record.occupation,
    });
    const changedStudentFields = Object.fromEntries(Object.entries(studentFields(student)).filter(([key, value]) =>
      !existingStudent || masterFieldChanged(existingStudent, { [key]: value })));
    const beforeSnapshot = {
      existed: Boolean(existingEnrollment),
      studentId: student.id,
      studentExisted: Boolean(existingStudent),
      studentData: existingStudent && Object.keys(changedStudentFields).length
        ? masterFields(existingStudent, changedStudentFields) : null,
    };

    const paidAtDate = row.paidAt ? new Date(row.paidAt) : null;
    const startDateObj = row.startDate ? new Date(row.startDate) : null;
    const endDateObj = row.endDate ? new Date(row.endDate) : null;
    const handedOverObj = row.handedOverAt ? new Date(row.handedOverAt) : null;
    const accountCreatedObj = row.accountCreatedAt ? new Date(row.accountCreatedAt) : null;

    // Preserve existing study_report inside program_metadata if already present
    const prevMeta =
      existingEnrollment?.program_metadata && typeof existingEnrollment.program_metadata === 'object'
        ? (existingEnrollment.program_metadata as Record<string, any>)
        : {};
    const mergedMeta = { ...prevMeta, ...row.programMetadata };

    // Web reassignment priority: if CS was reassigned on Web, do NOT overwrite cs_id back to old Sheet CVHT
    const keepWebReassignedCs =
      Boolean(existingEnrollment) &&
      prevMeta.cs_reassigned_on_web === true &&
      targetCsId !== existingEnrollment!.cs_id;
    const effectiveCsId = keepWebReassignedCs ? existingEnrollment!.cs_id : targetCsId;
    const effectiveHandedOverAt =
      row.isKaiwaMasterOnly && existingEnrollment
        ? existingEnrollment.handed_over_at
        : keepWebReassignedCs
          ? existingEnrollment!.handed_over_at ?? handedOverObj
          : handedOverObj;

    const preserveCareFields = Boolean(existingEnrollment && (row.programType === 'JLPT' || row.isKaiwaMasterOnly));
    const preserveAttendanceAggregates = Boolean(existingEnrollment);

    const enrollmentPayload = {
      external_id: row.externalId,
      external_sync_key: syncKey,
      program_type: row.programType,
      program_metadata: mergedMeta as Prisma.InputJsonValue,
      student_id: student.id,
      package_id: pkg.id,
      course_code: row.courseCode,
      cs_id: effectiveCsId,
      paid_at: paidAtDate,
      sale_id: saleId,
      sale_name: row.saleName,
      student_source_status: row.studentSourceStatus,
      course_content: row.courseContent,
      payment_status: row.paymentStatus,
      course_teacher_type: row.courseTeacherType,
      level: row.level,
      total_sessions: row.totalSessions,
      total_attended: preserveAttendanceAggregates ? (existingEnrollment as any).total_attended : null,
      class_model: row.classModel,
      sales_note: row.salesNote,
      ...(!preserveCareFields ? {
        study_report_url: row.studyReportUrl || existingEnrollment?.study_report_url || null,
        exchange_info: row.exchangeInfo,
        callback_note: row.callbackNote,
        hot_issue_note: row.hotIssueNote,
        post_course_care: row.postCourseCare,
      } : {}),
      start_date: startDateObj,
      end_date: endDateObj,
      status: row.status,
      attended_previous_years: preserveCareFields
        ? existingEnrollment!.attended_previous_years
        : row.attendedPreviousYears,
      external_remaining_sessions: preserveAttendanceAggregates
        ? existingEnrollment!.external_remaining_sessions
        : null,
      handed_over_at: effectiveHandedOverAt,
      ...(!preserveCareFields && accountCreatedObj ? { account_created_at: accountCreatedObj } : {}),
      external_synced_at: new Date(),
    };

    const savedEnrollment = existingEnrollment
      ? await tx.enrollment.update({
          where: { id: existingEnrollment.id },
          data: enrollmentPayload,
          include: { enrollment_classes: true, care_logs: true },
        })
      : await tx.enrollment.create({
          data: enrollmentPayload,
          include: { enrollment_classes: true, care_logs: true },
        });

    if (!existingStudent && row.programType === 'KAIWA') {
      artifacts.reportSourceCode = await createKaiwaStudyReportSource(tx, student, savedEnrollment.cs_id);
    }

    // 5. Class, Schedule, Teacher & EnrollmentClass
    if (row.className || row.classCode || row.schedulePattern) {
      // JLPT class code and name are independent. A generated internal name may
      // satisfy the non-null DB field, but source code/name are never copied together.
      const generatedClassName = `Lớp nhập ${row.externalId}-${row.rowNumber}`;
      const resolvedClassName = row.className || generatedClassName;
      const resolvedClassCode = row.classCode || null;
      const cls = existingClass ?? await tx.class.create({
        data: {
          class_code: resolvedClassCode,
          class_name: resolvedClassName,
          level: row.level,
          program_type: row.programType,
          model_type: mapClassModelType(row.classModel),
          attendance_source: AttendanceSourceType.LEARNING_SYSTEM,
          active: true,
        },
        include: { class_schedules: true, class_teachers: true },
      });
      if (!existingClass) artifacts.classId = cls.id;

      if (row.schedulePattern && cls.class_schedules.length === 0) {
        const schedule = await tx.classSchedule.create({
          data: {
            class_id: cls.id,
            schedule_pattern: row.schedulePattern,
            start_time: row.startTime,
            valid_from: startDateObj,
            valid_to: endDateObj,
            active: true,
          },
        });
        artifacts.scheduleId = schedule.id;
      }

      if (row.teacherName || row.teacherCode) {
        const teacher = indexStudentMasterTeachers(await loadStudentMasterTeachers(tx, row))(row);
        if (teacher && !cls.class_teachers.some((ct) => ct.teacher_id === teacher.id)) {
          const assignment = await tx.classTeacher.create({
            data: {
              class_id: cls.id,
              teacher_id: teacher.id,
              role: 'MAIN',
              active: true,
            },
          });
          artifacts.assignmentId = assignment.id;
        }
      }

      const hasEc = savedEnrollment.enrollment_classes.some((ec) => ec.class_id === cls.id);
      if (!hasEc) {
        const link = await tx.enrollmentClass.create({
          data: {
            enrollment_id: savedEnrollment.id,
            class_id: cls.id,
            sequence_no: savedEnrollment.enrollment_classes.length + 1,
            start_date: startDateObj,
            end_date: endDateObj,
            status: EnrollmentClassStatus.ACTIVE,
          },
        });
        artifacts.enrollmentClassId = link.id;
      }
    }

    // 6. Care Logs
    if (row.careLogs.length > 0) {
      const existingLogsBySession = new Map(
        savedEnrollment.care_logs
          .filter((cl) => cl.after_session_number !== null)
          .map((cl) => [cl.after_session_number!, cl])
      );

      for (const cl of row.careLogs) {
        const found = existingLogsBySession.get(cl.after_session_number);
        if (!found) {
          const log = await tx.careLog.create({
            data: {
              enrollment_id: savedEnrollment.id,
              cs_id: targetCsId,
              after_session_number: cl.after_session_number,
              content: cl.content,
              outcome: cl.outcome,
              created_by_id: actorId || targetCsId,
            },
          });
          (artifacts.careLogs ??= []).push({ id: log.id, before: null });
        } else if (found.content !== cl.content || found.outcome !== cl.outcome) {
          await tx.careLog.update({
            where: { id: found.id },
            data: {
              content: cl.content,
              outcome: cl.outcome,
              cs_id: targetCsId,
            },
          });
          (artifacts.careLogs ??= []).push({ id: found.id, before: { content: found.content, outcome: found.outcome, cs_id: found.cs_id } });
        }
      }
    }

    // 7. Row State
    await tx.googleSheetRowState.upsert({
      where: {
        config_id_sync_key: {
          config_id: configId,
          sync_key: syncKey,
        },
      },
      update: {
        row_number: row.rowNumber,
        row_hash: rowHash,
        student_id: student.id,
        enrollment_id: savedEnrollment.id,
      },
      create: {
        config_id: configId,
        sync_key: syncKey,
        row_number: row.rowNumber,
        row_hash: rowHash,
        student_id: student.id,
        enrollment_id: savedEnrollment.id,
      },
    });

    const savedFields = masterFields(savedEnrollment, enrollmentPayload);
    const changedEnrollmentFields = existingEnrollment
      ? Object.fromEntries(Object.entries(savedFields).filter(([key, value]) =>
        key !== 'program_metadata' && masterFieldChanged(existingEnrollment, { [key]: value })))
      : { ...savedFields, auto_message_enabled: savedEnrollment.auto_message_enabled };
    const metadataKeys = existingEnrollment ? Object.keys(row.programMetadata).filter(key =>
      masterFieldChanged(prevMeta, { [key]: mergedMeta[key] })) : [];
    const metadataSnapshot = (metadata: Record<string, Prisma.JsonValue>) => Object.fromEntries(metadataKeys.map(key => [key, {
      present: Object.prototype.hasOwnProperty.call(metadata, key), value: metadata[key] ?? null,
    }]));
    const afterSnapshot = {
      studentId: student.id,
      studentData: studentLocked ? null : {
        ...changedStudentFields,
        ...(!existingStudent ? { external_id: student.external_id, note: student.note, deleted_at: student.deleted_at } : {}),
      },
      enrollmentId: savedEnrollment.id,
      syncKey,
      enrollmentData: changedEnrollmentFields,
      ...(existingEnrollment ? { masterMetadata: metadataSnapshot(mergedMeta) } : {}),
      artifacts,
    };

    return {
      enrollmentId: savedEnrollment.id,
      beforeSnapshot: existingEnrollment ? {
        ...beforeSnapshot,
        enrollmentId: existingEnrollment.id,
        enrollmentData: masterFields(existingEnrollment, changedEnrollmentFields),
        masterMetadata: metadataSnapshot(prevMeta),
      } : beforeSnapshot,
      afterSnapshot,
    };
  }

  /**
   * Apply a single Attendance row (CSKH_ATTENDANCE or TEACHER_ATTENDANCE) and return before/after snapshots for Rollback
   */
  private async applyAttendanceItem(
    config: any,
    item: SheetSyncPreviewItem,
    effectiveDefaultCsId: number,
    actorId?: number,
    db: Prisma.TransactionClient = prisma,
  ): Promise<{ enrollmentClassId: number; beforeSnapshot: any; afterSnapshot: any }> {
    const payload = item._payload;
    const row: ParsedStudentAttendanceRow = payload.row;
    const flowType: 'CSKH_ATTENDANCE' | 'TEACHER_ATTENDANCE' = payload.flowType;
    const userId = actorId || effectiveDefaultCsId || 1;

    let enrollmentClassId: number | null = payload.enrollmentClassId;
    let classId: number | null = payload.classId;

    if (!enrollmentClassId || !classId) {
      const resolvedClassCode = row.classCode || `CLASS_${row.externalId}`;
      let cls = await db.class.findFirst({
        where: { OR: [{ class_code: resolvedClassCode }, { class_name: resolvedClassCode }] },
      });
      if (!cls) {
        cls = await db.class.create({
          data: {
            class_code: resolvedClassCode,
            class_name: resolvedClassCode,
            program_type: row.programType,
            model_type: mapClassModelType('1-1'),
            attendance_source: AttendanceSourceType.LEARNING_SYSTEM,
            active: true,
          },
        });
      }
      classId = cls.id;
      const ec = await db.enrollmentClass.create({
        data: {
          enrollment_id: payload.enrollmentId,
          class_id: cls.id,
          sequence_no: 1,
          status: EnrollmentClassStatus.ACTIVE,
        },
      });
      enrollmentClassId = ec.id;
    }

    const beforeRecords: Array<{
      date: string;
      existed: boolean;
      attendanceId?: number;
      status?: AttendanceStatus | null;
      cs_status?: AttendanceStatus | null;
      cs_raw_value?: string | null;
      teacher_status?: AttendanceStatus | null;
      teacher_raw_value?: string | null;
      lesson_topic?: string | null;
      reconciliation_state?: ReconciliationState | null;
    }> = [];

    const afterRecords: Array<{
      date: string;
      attendanceId: number;
      status: AttendanceStatus;
      cs_status: AttendanceStatus | null;
      teacher_status: AttendanceStatus | null;
      lesson_topic: string | null;
      reconciliation_state: ReconciliationState;
    }> = [];

    // Get current max session_number for this class
    const maxSessionAgg = await db.classSession.aggregate({
      where: { class_id: classId },
      _max: { session_number: true },
    });
    let nextSessionNum = (maxSessionAgg._max.session_number || 0) + 1;

    for (const entry of row.entries) {
      if (!entry.status) continue;
      const sessionDate = new Date(`${entry.date}T00:00:00.000Z`);
      if (Number.isNaN(sessionDate.getTime())) continue;

      let session = await db.classSession.findFirst({
        where: {
          class_id: classId,
          session_date: sessionDate,
        },
      });

      if (!session) {
        session = await db.classSession.create({
          data: {
            class_id: classId,
            session_number: nextSessionNum++,
            session_date: sessionDate,
            start_time: row.startTime || '19:00',
            status: ClassSessionStatus.COMPLETED,
            created_by_id: userId,
          },
        });
      }

      const existingAtt = await db.attendance.findUnique({
        where: {
          enrollment_class_id_class_session_id: {
            enrollment_class_id: enrollmentClassId,
            class_session_id: session.id,
          },
        },
      });

      beforeRecords.push({
        date: entry.date,
        existed: Boolean(existingAtt),
        attendanceId: existingAtt?.id,
        status: existingAtt?.status,
        cs_status: existingAtt?.cs_status,
        cs_raw_value: existingAtt?.cs_raw_value,
        teacher_status: existingAtt?.teacher_status,
        teacher_raw_value: existingAtt?.teacher_raw_value,
        lesson_topic: existingAtt?.lesson_topic,
        reconciliation_state: existingAtt?.reconciliation_state,
      });

      let reconciliationState: ReconciliationState;
      let finalStatus: AttendanceStatus = entry.status;

      if (flowType === 'CSKH_ATTENDANCE') {
        const teacherSt = existingAtt?.teacher_status;
        if (!teacherSt) {
          reconciliationState = ReconciliationState.PENDING_TEACHER;
          finalStatus = entry.status;
        } else if (teacherSt === entry.status) {
          reconciliationState = ReconciliationState.MATCHED;
          finalStatus = entry.status;
        } else {
          reconciliationState = ReconciliationState.CONFLICT;
          finalStatus = existingAtt?.status || entry.status;
        }

        const saved = await db.attendance.upsert({
          where: {
            enrollment_class_id_class_session_id: {
              enrollment_class_id: enrollmentClassId,
              class_session_id: session.id,
            },
          },
          update: {
            cs_status: entry.status,
            cs_raw_value: entry.rawValue,
            cs_submitted_at: new Date(),
            cs_user_id: userId,
            reconciliation_state: reconciliationState,
            status: finalStatus,
            deleted_at: null,
          },
          create: {
            enrollment_class_id: enrollmentClassId,
            class_session_id: session.id,
            cs_status: entry.status,
            cs_raw_value: entry.rawValue,
            cs_submitted_at: new Date(),
            cs_user_id: userId,
            reconciliation_state: reconciliationState,
            status: finalStatus,
            source: AttendanceSource.EXCEL_IMPORT,
            created_by_id: userId,
          },
        });

        afterRecords.push({
          date: entry.date,
          attendanceId: saved.id,
          status: saved.status,
          cs_status: saved.cs_status,
          teacher_status: saved.teacher_status,
          lesson_topic: saved.lesson_topic,
          reconciliation_state: saved.reconciliation_state,
        });
      } else {
        // TEACHER_ATTENDANCE
        const csSt = existingAtt?.cs_status;
        if (!csSt) {
          reconciliationState = ReconciliationState.PENDING_CS;
          finalStatus = entry.status;
        } else if (csSt === entry.status) {
          reconciliationState = ReconciliationState.MATCHED;
          finalStatus = entry.status;
        } else {
          reconciliationState = ReconciliationState.CONFLICT;
          finalStatus = existingAtt?.status || entry.status;
        }

        const saved = await db.attendance.upsert({
          where: {
            enrollment_class_id_class_session_id: {
              enrollment_class_id: enrollmentClassId,
              class_session_id: session.id,
            },
          },
          update: {
            teacher_status: entry.status,
            teacher_raw_value: entry.rawValue,
            lesson_topic: entry.lessonTopic || existingAtt?.lesson_topic || null,
            teacher_submitted_at: new Date(),
            teacher_user_id: userId,
            reconciliation_state: reconciliationState,
            status: finalStatus,
            deleted_at: null,
          },
          create: {
            enrollment_class_id: enrollmentClassId,
            class_session_id: session.id,
            teacher_status: entry.status,
            teacher_raw_value: entry.rawValue,
            lesson_topic: entry.lessonTopic || null,
            teacher_submitted_at: new Date(),
            teacher_user_id: userId,
            reconciliation_state: reconciliationState,
            status: finalStatus,
            source: AttendanceSource.TEACHER_UPLOAD,
            created_by_id: userId,
          },
        });

        afterRecords.push({
          date: entry.date,
          attendanceId: saved.id,
          status: saved.status,
          cs_status: saved.cs_status,
          teacher_status: saved.teacher_status,
          lesson_topic: saved.lesson_topic,
          reconciliation_state: saved.reconciliation_state,
        });
      }
    }

    return {
      enrollmentClassId,
      beforeSnapshot: {
        flowType,
        enrollmentId: payload.enrollmentId,
        enrollmentClassId,
        records: beforeRecords,
      },
      afterSnapshot: {
        flowType,
        enrollmentId: payload.enrollmentId,
        enrollmentClassId,
        records: afterRecords,
      },
    };
  }

  /**
   * Apply a single StudyReport item and return before/after snapshots for Rollback
   */
  private async applyStudyReportItem(
    config: GoogleSheetSyncConfig,
    item: SheetSyncPreviewItem,
    actorId?: number,
  ): Promise<{ enrollmentId: number; beforeSnapshot: any; afterSnapshot: any }> {
    const payload = item._payload;
    const enrollmentId: number = payload.enrollmentId;
    const parsed = payload.parsed;
    const jlptChuyenCanRow: JlptChuyenCanReportRow | undefined = payload.jlptChuyenCanRow;

    const studentId = kaiwaStudyReportStudentId(config.code);
    const where: Prisma.EnrollmentWhereUniqueInput = { id: enrollmentId };
    if (studentId) {
      Object.assign(where, await this.kaiwaStudyReportEnrollmentScope(await this.getSyncActor(actorId), true), {
        student_id: studentId,
        student: { deleted_at: null },
      });
    }
    const enrollment = await prisma.enrollment.findUnique({ where });
    if (!enrollment) {
      throw new AppError(404, `Không tìm thấy gói học #${enrollmentId}`);
    }

    const prevMeta =
      enrollment.program_metadata && typeof enrollment.program_metadata === 'object'
        ? (enrollment.program_metadata as Record<string, any>)
        : {};

    const beforeSnapshot = {
      enrollmentId,
      exchange_info: enrollment.exchange_info,
      study_report: prevMeta.study_report ?? null,
      jlpt_chuyen_can_overrides: prevMeta.jlpt_chuyen_can_overrides ?? null,
      jlpt_chuyen_can: prevMeta.jlpt_chuyen_can ?? null,
      course_track: prevMeta.course_track ?? null,
      had_jlpt_chuyen_can: Boolean(prevMeta.jlpt_chuyen_can),
    };

    if (jlptChuyenCanRow) {
      const nextOverrides = {
        attended_sessions: jlptChuyenCanRow.attendedSessions,
        total_marked_sessions: jlptChuyenCanRow.totalMarkedSessions,
        average_exam_score: jlptChuyenCanRow.averageExamScore,
        homework_completed_sessions: jlptChuyenCanRow.homeworkCompletedSessions,
        max_consecutive_absent: jlptChuyenCanRow.maxConsecutiveAbsent,
        max_consecutive_no_homework: jlptChuyenCanRow.maxConsecutiveNoHomework,
      };
      const nextCourseTrack = jlptChuyenCanRow.courseTrack || prevMeta.course_track || undefined;
      const nextStudyReport = {
        ...(prevMeta.study_report && typeof prevMeta.study_report === 'object' ? prevMeta.study_report : {}),
        jlpt_chuyen_can: jlptChuyenCanRow,
      };
      const nextExchangeInfo =
        jlptChuyenCanRow.exchangeInfo && jlptChuyenCanRow.exchangeInfo.trim() !== ''
          ? jlptChuyenCanRow.exchangeInfo.trim()
          : enrollment.exchange_info;

      const nextMeta = {
        ...prevMeta,
        jlpt_chuyen_can_overrides: nextOverrides,
        ...(nextCourseTrack ? { course_track: nextCourseTrack } : {}),
        jlpt_chuyen_can: jlptChuyenCanRow,
        study_report: nextStudyReport,
        study_report_synced_at: new Date().toISOString(),
      };

      await prisma.enrollment.update({
        where: { id: enrollmentId },
        data: {
          program_metadata: nextMeta as unknown as Prisma.InputJsonValue,
          exchange_info: nextExchangeInfo,
        },
      });

      const afterSnapshot = {
        enrollmentId,
        exchange_info: nextExchangeInfo,
        study_report: nextStudyReport,
        jlpt_chuyen_can_overrides: nextOverrides,
        jlpt_chuyen_can: jlptChuyenCanRow,
        course_track: nextCourseTrack ?? null,
      };

      return {
        enrollmentId,
        beforeSnapshot,
        afterSnapshot,
      };
    }

    const nextStudyReport =
      parsed.programType === 'KAIWA'
        ? parsed.kaiwaReport
        : {
            ...(prevMeta.study_report && typeof prevMeta.study_report === 'object' ? prevMeta.study_report : {}),
            jlpt_daily_reports: parsed.jlptDailyReports || [],
          };

    const nextExchangeInfo =
      parsed.programType === 'KAIWA' && parsed.kaiwaReport?.exchange_with_student
        ? parsed.kaiwaReport.exchange_with_student
        : enrollment.exchange_info;

    const nextMeta = {
      ...prevMeta,
      study_report: nextStudyReport,
      study_report_synced_at: new Date().toISOString(),
    };

    await prisma.enrollment.update({
      where,
      data: {
        program_metadata: nextMeta as Prisma.InputJsonValue,
        exchange_info: nextExchangeInfo,
      },
    });

    const afterSnapshot = {
      enrollmentId,
      exchange_info: nextExchangeInfo,
      study_report: nextStudyReport,
    };

    return {
      enrollmentId,
      beforeSnapshot,
      afterSnapshot,
    };
  }

  /* ==========================================================================
   * LEGACY / AUTO SYNC ENTRYPOINT (syncConfigByCode & syncAll)
   * ========================================================================== */

  public async syncConfigByCode(
    code: string,
    options?: { forceFullSync?: boolean; limit?: number; actorId?: number; triggerType?: 'MANUAL' | 'AUTO'; scheduledVersion?: Date }
  ): Promise<SheetSyncResult> {
    const startMs = Date.now();
    const config = await this.findConfigByIdOrCode(code);
    const sourceTypeMap = await this.getSourceTypeMap();
    const effectiveSourceType = this.resolveConfigSourceType(config, sourceTypeMap);

    const forceFullSync = Boolean(options?.forceFullSync);
    const limit = options?.limit;
    const triggerType = options?.triggerType ?? 'MANUAL';
    const mode: 'DELTA' | 'FULL' = forceFullSync ? 'FULL' : 'DELTA';
    const flowType = (config.flow_type || 'STUDENT_MASTER').toUpperCase() as SyncFlowType;

    this.assertLegacyTeacherFlow(config);
    if (triggerType === 'AUTO') {
      if (options?.scheduledVersion && options.scheduledVersion.getTime() !== config.updated_at.getTime()) {
        throw new AppError(409, 'Nguồn đã được cập nhật sau khi quét lịch đồng bộ.');
      }
      if (!config.enabled || !this.canAutoSync(config, effectiveSourceType)) {
        throw new AppError(409, 'Nguồn đã tắt lịch hoặc chưa có file nguồn hợp lệ.');
      }
      options = { ...options, actorId: await this.scheduledActor(config, options?.actorId) };
    }
    if (triggerType === 'MANUAL' && (flowType === 'JLPT_LEARNING_LOG' || flowType === 'JLPT_CARE')) {
      throw new AppError(409, 'Luồng này phải đồng bộ qua Xem trước rồi Xác nhận.');
    }

    if (flowType === 'JLPT_LEARNING_LOG') {
      await this.checkTeacherSourceProgram(config);
      const year = config.sync_year;
      if (!year) throw new AppError(400, 'Cần cấu hình năm lịch NKHT trước khi chạy tự động.');
      const { buffer } = await this.loadWorkbookBuffer({ ...config, source_type: effectiveSourceType,
        ...(effectiveSourceType === 'GOOGLE_SHEET' ? { local_file_path: null } : {}) });
      const preview = await new JlptWorkbookService().previewLegacySync(buffer, year, {
        months: (config.filter_config as SyncFilterConfig | null)?.months, targetClassCode: config.target_class_code,
        targetExternalId: config.target_student_external_id, targetTeacherCode: config.target_teacher_code,
      });
      const keys = preview.items.filter(item => item.action !== 'INVALID' && item.defaultSelected).map(item => item.itemKey);
      return this.executeJlptSync(config, preview, keys, options?.actorId, 'AUTO', buffer, year);
    }

    // For non-STUDENT_MASTER flows, delegate directly to preview + commit pipeline
    if (flowType !== 'STUDENT_MASTER' || getKaiwaCvhtSource(config.code)) {
      const committed = await this.commitConfigSync(config.code, {
        actorId: options?.actorId,
        triggerType,
        scheduledVersion: triggerType === 'AUTO' ? config.updated_at : undefined,
        limit,
      });
      return committed.summary;
    }

    await this.claimSyncRun(config, triggerType);

    try {
      const { buffer, sourceLabel } = await this.loadWorkbookBuffer({
        ...config,
        source_type: effectiveSourceType,
        ...(triggerType === 'AUTO' && effectiveSourceType === 'GOOGLE_SHEET' ? { local_file_path: null } : {}),
      });
      const fileHash = this.sha256(buffer);

      const isKaiwaCare = config.program_type === 'KAIWA' && config.sheet_name?.trim() === '1.Chăm sóc';
      if (isKaiwaCare && !forceFullSync && !limit && config.last_file_hash === fileHash && config.last_summary) {
        const prevSummary = config.last_summary as Record<string, any>;
        const totalRows = Number(prevSummary.totalRows) || 0;
        const byCvht = (prevSummary.byCvht as Record<string, number>) || {};
        const nowIso = new Date().toISOString();
        const durationMs = Math.max(1, Date.now() - startMs);

        const skippedResult: SheetSyncResult = {
          code: config.code,
          programType: config.program_type,
          flowType,
          skipped: true,
          reason: 'NO_FILE_CHANGE',
          totalRows,
          unchangedRows: totalRows,
          createdCount: 0,
          updatedCount: 0,
          failedCount: 0,
          byCvht,
          syncedAt: nowIso,
          durationMs,
          triggerType,
          mode,
        };

        await prisma.googleSheetSyncConfig.update({
          where: { id: config.id },
          data: {
            last_status: 'SUCCESS',
            last_synced_at: new Date(),
            last_summary: skippedResult as unknown as Prisma.InputJsonValue,
          },
        });

        return skippedResult;
      }

      const programType = (config.program_type?.toUpperCase() === 'JLPT' ? 'JLPT' : 'KAIWA') as 'JLPT' | 'KAIWA';
      const filterConfig = (config.filter_config || {}) as SyncFilterConfig;
      const inMasterScope = studentMasterFilter(filterConfig, programType);
      const targetSheets =
        programType === 'JLPT'
          ? [config.sheet_name || 'Data JLPT_Inhouse', config.setting_sheet_name || 'Setting']
          : [config.sheet_name || 'Tổng', '1.Chăm sóc'];
      const workbook = await loadOptimizedWorkbook(buffer, targetSheets);

      const parsedRows: NormalizedSheetRow[] =
        programType === 'JLPT'
          ? parseJlptSheetRows(
              workbook,
              config.sheet_name || 'Data JLPT_Inhouse',
              config.setting_sheet_name || 'Setting',
              config.header_row || 2,
              limit
            )
          : parseKaiwaSheetRows(
              workbook,
              config.sheet_name || 'Tổng',
              config.header_row || 2,
              limit,
              triggerType === 'AUTO'
            );
      const matchedRows = parsedRows.filter(row => row.isKaiwaCareOnly || inMasterScope(row));

      const byCvht: Record<string, number> = {};
      for (const r of matchedRows) {
        const k = r.cvhtCode || 'UNASSIGNED';
        byCvht[k] = (byCvht[k] || 0) + 1;
      }

      const existingStates = await prisma.googleSheetRowState.findMany({
        where: { config_id: config.id },
      });
      const stateMap = new Map(existingStates.map((s) => [s.sync_key, s]));

      const { mapping: defaultMapping, defaultCsId: fallbackDefaultCsId } = await this.buildDefaultCvhtMapping();
      const configuredMapping =
        config.cvht_mapping && typeof config.cvht_mapping === 'object'
          ? (config.cvht_mapping as Record<string, number>)
          : {};
      const cvhtToCsId: Record<string, number> = {
        ...defaultMapping,
        ...configuredMapping,
      };
      const effectiveDefaultCsId = config.default_cs_id || fallbackDefaultCsId;

      // Create Run record
      const run = await prisma.googleSheetSyncRun.create({
        data: {
          config_id: config.id,
          config_code: config.code,
          config_name: config.name,
          flow_type: flowType,
          program_type: programType,
          trigger_type: triggerType,
          status: 'SUCCESS',
          total_rows: parsedRows.length,
          filter_snapshot: filterConfig as Prisma.InputJsonValue,
          triggered_by_id: options?.actorId || null,
        },
      });

      let unchangedRows = 0;
      let createdCount = 0;
      let updatedCount = 0;
      let failedCount = 0;
      const seenMasterRows = new Set<string>();

      for (const row of matchedRows) {
        if (row.studyReportUrl && this.extractSpreadsheetId(row.studyReportUrl)) {
          await this.autoUpsertStudyReportConfig(
            {
              externalId: row.externalId,
              studentName: row.fullName,
              classCode: row.classCode,
              packageCode: row.packageCode,
              programType: row.programType,
              studyReportUrl: row.studyReportUrl,
            },
            effectiveDefaultCsId
          );
        }

        // For KAIWA_CARE (1.Chăm sóc), skip students who do not exist on Web DB or have no Kaiwa enrollment
        if (row.isKaiwaCareOnly) {
          const existingStu = await prisma.student.findFirst({
            where: { external_id: row.externalId, deleted_at: null },
            include: {
              enrollments: {
                where: { program_type: 'KAIWA' },
                select: { id: true },
              },
            },
          });
          if (!existingStu || existingStu.enrollments.length === 0) {
            continue;
          }
        }

        const rowHash = this.sha256(JSON.stringify(row));
        const stateKey = row.isKaiwaCareOnly ? row.syncKey : studentMasterKey(row);
        const prevState = stateMap.get(stateKey);
        if (!row.isKaiwaCareOnly) {
          if (seenMasterRows.has(stateKey)) {
            unchangedRows++;
            continue;
          }
          seenMasterRows.add(stateKey);
        }

        if ((row.isKaiwaCareOnly && !forceFullSync && prevState?.row_hash === rowHash) ||
          (!row.isKaiwaCareOnly && prevState?.enrollment_id &&
            (prevState.row_hash === rowHash || (!row.programMetadata.sheet_teacher_name && !row.programMetadata.kaiwa_class_name)))) {
          unchangedRows++;
          continue;
        }

        try {
          const existedBefore = Boolean(prevState?.enrollment_id);
          const item: SheetSyncPreviewItem = {
            itemKey: row.syncKey,
            rowNumber: row.rowNumber,
            externalId: row.externalId,
            studentName: row.fullName,
            classCode: row.classCode,
            programType: row.programType,
            entityType: 'StudentEnrollment',
            action: existedBefore ? 'UPDATE' : 'CREATE',
            defaultSelected: true,
            summaryText: `${existedBefore ? 'Cập nhật' : 'Thêm mới'} HV ${row.fullName} (${row.externalId})`,
            fieldDiffs: [],
            warnings: [],
            errors: [],
            _payload: { row },
          };

          const applied = await this.applyStudentEnrollmentItem(
            config,
            item,
            cvhtToCsId,
            effectiveDefaultCsId,
            options?.actorId
          );
          if (!applied) {
            unchangedRows++;
            continue;
          }
          if (programType === 'KAIWA' && !row.isKaiwaCareOnly
            && row.studyReportUrl && this.extractSpreadsheetId(row.studyReportUrl)) {
            await this.autoUpsertStudyReportConfig({
              externalId: row.externalId,
              studentName: row.fullName,
              classCode: row.classCode,
              packageCode: row.packageCode,
              programType: 'KAIWA',
              studyReportUrl: row.studyReportUrl,
            }, applied.afterSnapshot?.csId ?? effectiveDefaultCsId);
          }

          if (!applied.beforeSnapshot.existed) {
            createdCount++;
          } else {
            updatedCount++;
          }

          await prisma.googleSheetSyncRunItem.create({
            data: {
              run_id: run.id,
              row_number: row.rowNumber,
              external_id: row.externalId,
              student_name: row.fullName,
              class_code: row.classCode,
              entity_type: 'StudentEnrollment',
              entity_id: String(applied.enrollmentId),
              action: !applied.beforeSnapshot.existed ? 'CREATE' : 'UPDATE',
              status: 'APPLIED',
              summary_text: item.summaryText,
              before_snapshot: applied.beforeSnapshot as Prisma.InputJsonValue,
              after_snapshot: applied.afterSnapshot as Prisma.InputJsonValue,
            },
          });
        } catch (rowErr: any) {
          failedCount++;
          log.warn(`Failed to sync row ${row.rowNumber} (${row.syncKey})`, {
            error: rowErr?.message || String(rowErr),
          });
          if (rowErr instanceof AppError && rowErr.status === 409) {
            await prisma.googleSheetSyncRunItem.create({ data: {
              run_id: run.id,
              row_number: row.rowNumber,
              external_id: row.externalId,
              student_name: row.fullName,
              class_code: row.classCode,
              entity_type: 'StudentEnrollment',
              action: 'INVALID',
              status: 'FAILED',
              summary_text: rowErr.message,
              error_message: rowErr.message,
            } });
          }
        }
      }

      const now = new Date();
      const durationMs = Math.max(1, Date.now() - startMs);
      const finalStatus =
        failedCount > 0
          ? createdCount + updatedCount > 0
            ? 'PARTIAL_FAILED'
            : 'FAILED'
          : 'SUCCESS';

      await prisma.googleSheetSyncRun.update({
        where: { id: run.id },
        data: {
          status: finalStatus,
          created_count: createdCount,
          updated_count: updatedCount,
          unchanged_count: unchangedRows,
          failed_count: failedCount,
          duration_ms: durationMs,
          completed_at: now,
        },
      });

      const result: SheetSyncResult = {
        runId: run.id,
        code: config.code,
        programType: config.program_type,
        flowType,
        skipped: false,
        totalRows: parsedRows.length,
        unchangedRows,
        createdCount,
        updatedCount,
        failedCount,
        byCvht,
        syncedAt: now.toISOString(),
        durationMs,
        triggerType,
        mode,
      };

      await prisma.googleSheetSyncConfig.update({
        where: { id: config.id },
        data: {
          ...(limit ? {} : { last_file_hash: failedCount === 0 ? fileHash : null }),
          last_synced_at: now,
          last_status: finalStatus,
          last_summary: result as unknown as Prisma.InputJsonValue,
          last_error: null,
        },
      });

      await prisma.auditLog
        ?.create?.({
          data: {
            user_id: options?.actorId || effectiveDefaultCsId || 1,
            action: 'GOOGLE_SHEET_SYNC',
            entity_type: 'GoogleSheetSyncConfig',
            entity_id: config.code,
            after_data: {
              ...result,
              name: config.name,
              status: finalStatus,
            } as unknown as Prisma.InputJsonValue,
          },
        })
        .catch(() => {});

      if (createdCount > 0 || updatedCount > 0 || failedCount > 0) {
        const uploaderId = options?.actorId || effectiveDefaultCsId;
        await prisma.importBatch
          .create({
            data: {
              uploaded_by_id: uploaderId,
              file_name: `[${config.code}] ${sourceLabel}`,
              import_type: ImportType.GOOGLE_SHEET_SYNC,
              total_rows: parsedRows.length,
              success_rows: createdCount + updatedCount,
              failed_rows: failedCount,
              status:
                failedCount > 0
                  ? createdCount + updatedCount > 0
                    ? ImportBatchStatus.PARTIAL_FAILED
                    : ImportBatchStatus.FAILED
                  : ImportBatchStatus.COMPLETED,
              completed_at: now,
            },
          })
          .catch(() => {});
      }

      return result;
    } catch (err: any) {
      const errMsg = err?.message || String(err);
      await prisma.googleSheetSyncConfig.update({
        where: { id: config.id },
        data: {
          last_status: 'FAILED',
          last_error: errMsg,
          ...(triggerType === 'AUTO' ? { last_synced_at: new Date() } : {}),
        },
      });
      throw err;
    }
  }

  public async syncAll(options?: { forceFullSync?: boolean; limit?: number; actorId?: number; actorRoles?: string[]; flowType?: string }) {
    await this.ensureDefaultConfigs();
    const sourceTypeMap = await this.getSourceTypeMap();
    const configs = await prisma.googleSheetSyncConfig.findMany({
      orderBy: { id: 'asc' },
    });
    const readyConfigs = configs.filter((cfg) => {
      if (cfg.flow_type === 'JLPT_LEARNING_LOG' || cfg.flow_type === 'JLPT_CARE' ||
          (cfg.flow_type === 'TEACHER_ATTENDANCE' && cfg.program_type === 'JLPT')) return false;
      if (options?.flowType && options.flowType !== 'ALL' && cfg.flow_type !== options.flowType) {
        return false;
      }
      return (cfg.code === 'JLPT' || cfg.code === 'KAIWA' || cfg.enabled) && this.isConfigReady(cfg, sourceTypeMap);
    });

    if (readyConfigs.length === 0) {
      throw new AppError(400, 'Chưa có nguồn đồng bộ nào được cấu hình đủ dữ liệu');
    }

    const results: SheetSyncResult[] = [];
    const actor = options?.actorId && options.actorRoles ? { id: options.actorId, roles: options.actorRoles } : null;
    for (const cfg of readyConfigs) {
      if (actor) {
        try {
          await this.assertKaiwaCvhtSourceScope(cfg, actor);
          await this.assertKaiwaStudyReportSourceScope(cfg, actor, true);
        } catch (error) {
          if (error instanceof AppError && error.status === 403) continue;
          throw error;
        }
      }
      const res = await this.syncConfigByCode(cfg.code, options);
      results.push(res);
    }
    return { results };
  }

  /* ==========================================================================
   * HISTORY, RUN DETAILS & ROLLBACK
   * ========================================================================== */

  private async getAllowedHistoryConfigIds(actor: AuthUser, write = false): Promise<number[] | null> {
    const allowedCsIds = await this.getAllowedCsIds(actor);
    if (!allowedCsIds) return null;
    const configs = await prisma.googleSheetSyncConfig.findMany({
      select: { id: true, code: true, default_cs_id: true, cvht_mapping: true },
    });
    const scopedConfigs = await this.filterKaiwaStudyReportSources(configs, actor, write);
    return scopedConfigs
      .filter((config) => {
        if (getKaiwaCvhtSource(config.code)) return config.default_cs_id != null && allowedCsIds.has(config.default_cs_id);
        if (kaiwaStudyReportStudentId(config.code)) return true;
        if (config.default_cs_id && allowedCsIds.has(config.default_cs_id)) return true;
        const mapping = config.cvht_mapping && typeof config.cvht_mapping === 'object'
          ? (config.cvht_mapping as Record<string, unknown>)
          : {};
        return Object.values(mapping).some((value) => allowedCsIds.has(Number(value)));
      })
      .map((config) => config.id);
  }

  private async getAllowedCsIds(actor: AuthUser): Promise<Set<number> | null> {
    if (actor.roles.includes('ADMIN')) return null;
    const allowedCsIds = new Set<number>([actor.id]);
    if (actor.roles?.includes('MANAGE')) {
      const assignments = await prisma.manageAssignment.findMany({
        where: { manage_user_id: actor.id },
        include: { cs_group: { include: { members: true } } },
      });
      for (const assignment of assignments) {
        for (const member of assignment.cs_group?.members || []) allowedCsIds.add(member.user_id);
      }
    }
    return allowedCsIds;
  }

  private async getJlptCareScope(actorId?: number, write = false): Promise<Set<number> | null> {
    if (!actorId) throw new AppError(401, 'Không xác định được người thực hiện');
    const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { id: true, roles: true, active: true } });
    if (!actor) throw new AppError(401, 'Người thực hiện không còn tồn tại');
    const roles = Array.isArray(actor.roles) ? actor.roles.map(String) : [];
    if (!actor.active || (!roles.includes('ADMIN') && !roles.includes('MANAGE') && (write || !roles.includes('CS')))) {
      throw new AppError(403, 'Bạn không có quyền đồng bộ nội dung chăm sóc JLPT');
    }
    return this.getAllowedCsIds({ id: actor.id, roles });
  }

  private async getScopedJlptCareRunItems<T extends { entity_id: string | null }>(items: T[], allowedCsIds: Set<number> | null) {
    if (!allowedCsIds) return items;
    const ids = [...new Set(items.map(item => Number(item.entity_id)).filter(id => Number.isInteger(id) && id > 0))];
    const enrollments = await prisma.enrollment.findMany({ where: {
      id: { in: ids }, program_type: 'JLPT', cs_id: { in: [...allowedCsIds] }, student: { deleted_at: null },
    }, select: { id: true } });
    const allowedEnrollmentIds = new Set(enrollments.map(enrollment => String(enrollment.id)));
    return items.filter(item => item.entity_id !== null && allowedEnrollmentIds.has(item.entity_id));
  }

  private async getScopedKaiwaCvhtRunItems<T extends { entity_id: string | null; entity_type: string }>(
    run: { config_id: number; config_code: string; items: T[] }, actor: AuthUser,
  ): Promise<T[]> {
    const scope = getKaiwaCvhtSource(run.config_code);
    if (!scope || actor.roles.includes('ADMIN')) return run.items;
    const config = await prisma.googleSheetSyncConfig.findUnique({
      where: { id: run.config_id }, select: { default_cs_id: true },
    });
    if (!config?.default_cs_id) return [];
    const entityType = scope.care ? 'StudentEnrollment' : 'Attendance';
    const items = run.items.filter(item => item.entity_type === entityType);
    const ids = items.map(item => Number(item.entity_id)).filter(id => Number.isSafeInteger(id) && id > 0);
    if (!ids.length) return [];
    const enrollment = { program_type: 'KAIWA', cs_id: config.default_cs_id, student: { deleted_at: null } };
    const matches = scope.care
      ? await prisma.enrollment.findMany({ where: { ...enrollment, id: { in: ids } }, select: { id: true } })
      : await prisma.enrollmentClass.findMany({ where: { id: { in: ids }, enrollment }, select: { id: true } });
    const allowedIds = new Set(matches.map(match => String(match.id)));
    return items.filter(item => item.entity_id !== null && allowedIds.has(item.entity_id));
  }

  private async assertHistoryRunScope(actor: AuthUser, configId: number, write = false): Promise<void> {
    const allowed = await this.getAllowedHistoryConfigIds(actor, write);
    if (allowed && !allowed.includes(configId)) {
      throw new AppError(403, 'Bạn không có quyền xem phiên đồng bộ này');
    }
  }

  public async getSyncHistory(
    actor: AuthUser,
    query: {
      configId?: number;
      code?: string;
      flowType?: string;
      programType?: string;
      triggerType?: string;
      status?: string;
      fromDate?: string;
      toDate?: string;
      search?: string;
      pageSize?: number;
      page?: number;
    } = {},
  ): Promise<{
    stats: { todayTotal: number; todaySuccess: number; todayFailed: number; lastRunTime: string | null };
    items: SheetSyncHistoryItem[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
    refreshedAt: string;
    canRollback: boolean;
  }> {
    await this.ensureDefaultConfigs();
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(Math.max(Number(query.pageSize) || 25, 1), 100);
    const range = resolveActivityDateRange(query.fromDate, query.toDate);
    const allowedConfigIds = await this.getAllowedHistoryConfigIds(actor);
    const and: any[] = [{ started_at: { gte: range.from, lte: range.to } }];
    if (allowedConfigIds) and.push({ config_id: { in: allowedConfigIds } });
    if (query.configId) and.push({ config_id: Number(query.configId) });
    if (query.code && query.code !== 'ALL') and.push({ config_code: query.code.toUpperCase() });
    if (query.flowType && query.flowType !== 'ALL') and.push({ flow_type: query.flowType.toUpperCase() });
    if (query.programType && query.programType !== 'ALL') and.push({ program_type: query.programType.toUpperCase() });
    if (query.triggerType && query.triggerType !== 'ALL') and.push({ trigger_type: query.triggerType.toUpperCase() });
    if (query.status && query.status !== 'ALL') and.push({ status: query.status.toUpperCase() });
    if (query.search?.trim()) {
      and.push({ OR: [
        { config_code: { contains: query.search.trim() } },
        { config_name: { contains: query.search.trim() } },
      ] });
    }
    const where = { AND: and };
    const [runs, total] = await Promise.all([
      prisma.googleSheetSyncRun.findMany({
        where,
        orderBy: [{ started_at: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.googleSheetSyncRun.count({ where }),
    ]);
    const items: SheetSyncHistoryItem[] = runs.map((run) => {
      const durationMs = run.duration_ms || 0;
      return {
        id: run.id,
        runId: run.id,
        configId: run.config_id,
        code: run.config_code,
        name: run.config_name,
        flowType: run.flow_type || 'STUDENT_MASTER',
        programType: run.program_type,
        status: run.status as SheetSyncHistoryItem['status'],
        triggerType: run.trigger_type === 'AUTO' ? 'AUTO' : 'MANUAL',
        mode: 'DELTA',
        syncYear: run.sync_year,
        skipped: false,
        reason: null,
        totalRows: run.total_rows,
        unchangedRows: run.unchanged_count,
        createdCount: run.created_count,
        updatedCount: run.updated_count,
        conflictCount: run.conflict_count,
        failedCount: run.failed_count,
        rolledBackCount: run.rolled_back_count,
        byCvht: {},
        durationMs,
        durationSec: Math.max(0, Math.round(durationMs / 1000)),
        syncedAt: (run.completed_at || run.started_at).toISOString(),
        createdAt: run.started_at.toISOString(),
        completedAt: run.completed_at?.toISOString() || null,
        rolledBackAt: run.rolled_back_at?.toISOString() || null,
        error: run.error_message || null,
      };
    });
    const today = vietnamTodayBounds();
    const statsScope: any = { started_at: { gte: today.from, lte: today.to } };
    if (allowedConfigIds) statsScope.config_id = { in: allowedConfigIds };
    const [todayTotal, todayFailed, last] = await Promise.all([
      prisma.googleSheetSyncRun.count({ where: statsScope }),
      prisma.googleSheetSyncRun.count({ where: { ...statsScope, status: 'FAILED' } }),
      prisma.googleSheetSyncRun.findFirst({
        where: allowedConfigIds ? { config_id: { in: allowedConfigIds } } : undefined,
        orderBy: { started_at: 'desc' },
        select: { completed_at: true, started_at: true },
      }),
    ]);
    const latest = last ? last.completed_at || last.started_at : null;
    return {
      stats: {
        todayTotal,
        todaySuccess: todayTotal - todayFailed,
        todayFailed,
        lastRunTime: latest?.toISOString() || null,
      },
      items,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      refreshedAt: new Date().toISOString(),
      canRollback: actor.roles?.some((role) => role === 'ADMIN' || role === 'MANAGE') || false,
    };
  }

  /**
   * GET /api/v1/imports/sheet-sync/history/:runId
   */
  public async getSyncRunDetail(
    runId: number,
    actor: AuthUser,
    query?: { action?: string; status?: string; search?: string },
  ) {
    await this.ensureSchema();
    const run = await prisma.googleSheetSyncRun.findUnique({
      where: { id: runId },
      include: {
        items: {
          orderBy: { id: 'asc' },
        },
      },
    });
    if (!run) {
      throw new AppError(404, `Không tìm thấy phiên đồng bộ #${runId}`);
    }
    await this.assertHistoryRunScope(actor, run.config_id);
    const visibleItems = run.flow_type === 'JLPT_CARE'
      ? await this.getScopedJlptCareRunItems(run.items, await this.getAllowedCsIds(actor))
      : await this.getScopedKaiwaCvhtRunItems(run, actor);

    const statsByEntity: Record<string, { created: number; updated: number; failed: number; rolledBack: number }> = {};

    const actionFilter = query?.action && query.action !== 'ALL' ? query.action.toUpperCase() : null;
    const statusFilter = query?.status && query.status !== 'ALL' ? query.status.toUpperCase() : null;
    const searchLower = query?.search ? query.search.trim().toLowerCase() : '';

    const enrichedItems = [];

    for (const it of visibleItems) {
      if (!statsByEntity[it.entity_type]) {
        statsByEntity[it.entity_type] = { created: 0, updated: 0, failed: 0, rolledBack: 0 };
      }
      if (it.status === 'ROLLED_BACK') statsByEntity[it.entity_type].rolledBack++;
      else if (it.status === 'FAILED') statsByEntity[it.entity_type].failed++;
      else if (it.action === 'CREATE') statsByEntity[it.entity_type].created++;
      else if (it.action === 'UPDATE' || it.action === 'CONFLICT') statsByEntity[it.entity_type].updated++;

      if (actionFilter && it.action.toUpperCase() !== actionFilter) continue;
      if (statusFilter && it.status.toUpperCase() !== statusFilter) continue;
      if (searchLower) {
        const hay = [it.external_id, it.student_name, it.class_code, it.summary_text]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(searchLower)) continue;
      }

      const conflictCheck = await this.checkItemPostSyncConflict(it);
      const rawDiffs = Array.isArray(it.field_diffs) ? (it.field_diffs as any[]) : [];
      const mappedDiffs = rawDiffs.map((fd) => ({
        ...fd,
        label: fd.label || fd.fieldLabel || fd.field,
        fieldLabel: fd.fieldLabel || fd.label || fd.field,
      }));
      const effectiveStatus =
        it.status === 'APPLIED' && conflictCheck.hasConflict ? 'CONFLICT_MODIFIED' : it.status;

      enrichedItems.push({
        id: it.id,
        rowNumber: it.row_number || 1,
        externalId: it.external_id || '',
        studentName: it.student_name || '',
        fullName: it.student_name || '',
        classCode: it.class_code,
        entityType: it.entity_type,
        entityId: it.entity_id,
        action: it.action === 'INVALID' ? 'ERROR' : it.action,
        status: effectiveStatus,
        summaryText: it.summary_text,
        fieldDiffs: mappedDiffs,
        warnings: Array.isArray(it.warnings) ? it.warnings : [],
        errorMessage: it.error_message,
        rolledBackAt: it.rolled_back_at ? it.rolled_back_at.toISOString() : null,
        hasPostSyncConflict: conflictCheck.hasConflict,
        postSyncConflictReason: conflictCheck.reason,
        conflictReason: conflictCheck.reason,
        currentWebValueSummary: conflictCheck.reason,
      });
    }

    const remainingAppliedCount = visibleItems.filter((i) => i.status === 'APPLIED').length;

    return {
      run: {
        id: run.id,
        configId: run.config_id,
        configCode: run.config_code,
        code: run.config_code,
        configName: run.config_name,
        name: run.config_name,
        flowType: run.flow_type,
        programType: run.program_type,
        triggerType: run.trigger_type,
        mode: run.flow_type === 'JLPT_LEARNING_LOG' ? 'FULL' : 'DELTA',
        status: run.status,
        syncYear: run.sync_year,
        filterSnapshot: run.filter_snapshot,
        totalRows: run.total_rows,
        createdCount: run.created_count,
        updatedCount: run.updated_count,
        unchangedCount: run.unchanged_count,
        conflictCount: run.conflict_count,
        failedCount: run.failed_count,
        rolledBackCount: run.rolled_back_count,
        durationSec: Math.max(1, Math.round((run.duration_ms || 500) / 1000)),
        errorMessage: run.error_message,
        error: run.error_message,
        startedAt: run.started_at.toISOString(),
        createdAt: run.started_at.toISOString(),
        completedAt: run.completed_at ? run.completed_at.toISOString() : null,
        rolledBackAt: run.rolled_back_at ? run.rolled_back_at.toISOString() : null,
      },
      summary: {
        totalRowsScanned: run.total_rows,
        createdCount: run.created_count,
        updatedCount: run.updated_count,
        conflictCount: run.conflict_count,
        failedOrSkippedCount: run.failed_count + run.conflict_count,
        rolledBackCount: run.rolled_back_count,
        remainingAppliedCount,
      },
      statsByEntity,
      items: enrichedItems,
    };
  }

  /**
   * Check whether a RunItem's target record was manually modified on Web after the sync run completed
   */
  private async checkItemPostSyncConflict(item: any): Promise<{ hasConflict: boolean; reason: string | null }> {
    if (item.status !== 'APPLIED' || !item.after_snapshot) {
      return { hasConflict: false, reason: null };
    }
    const after = item.after_snapshot as Record<string, any>;

    try {
      if (item.entity_type === 'StudentEnrollment' && after.enrollmentId) {
        if (after.jlptCare) {
          const enrollment = await prisma.enrollment.findUnique({ where: { id: Number(after.enrollmentId) },
            include: JLPT_CARE_ENROLLMENT_INCLUDE });
          if (!enrollment || !jlptCareSnapshotMatches(after.jlptCare, enrollment)) {
            return { hasConflict: true, reason: 'Nội dung chăm sóc trên Web đã thay đổi sau phiên đồng bộ.' };
          }
          return { hasConflict: false, reason: null };
        }
        const enr = await prisma.enrollment.findUnique({
          where: { id: Number(after.enrollmentId) },
          include: { student: true },
        });
        if (!enr) return { hasConflict: false, reason: null };
        const expected = after.enrollmentData || {};
        if (after.artifacts && studentMasterSnapshotChanged(enr, item.after_snapshot)) {
          return { hasConflict: true, reason: 'Hồ sơ hoặc ghi danh đã thay đổi trên Web sau phiên đồng bộ.' };
        }
        if (expected.status && enr.status !== expected.status) {
          return {
            hasConflict: true,
            reason: `Trạng thái học trên Web hiện tại (${enr.status}) đã bị chỉnh sửa khác với lúc đồng bộ (${expected.status})`,
          };
        }
        if (
          expected.exchange_info !== undefined &&
          (enr.exchange_info || '') !== (expected.exchange_info || '')
        ) {
          return {
            hasConflict: true,
            reason: 'Thông tin trao đổi với HV trên Web đã được cập nhật thủ công sau phiên đồng bộ',
          };
        }
      } else if (item.entity_type === 'Attendance' && Array.isArray(after.records)) {
        for (const rec of after.records) {
          if (!rec.attendanceId) continue;
          const att = await prisma.attendance.findUnique({ where: { id: Number(rec.attendanceId) } });
          if (!att) continue;
          if (after.flowType === 'CSKH_ATTENDANCE' && att.cs_status !== rec.cs_status) {
            return {
              hasConflict: true,
              reason: `Điểm danh ngày ${rec.date} đã được sửa trên Web (${att.cs_status}) sau phiên đồng bộ`,
            };
          }
          if (after.flowType === 'TEACHER_ATTENDANCE' && att.teacher_status !== rec.teacher_status) {
            return {
              hasConflict: true,
              reason: `Điểm danh Giáo viên ngày ${rec.date} đã được sửa trên Web (${att.teacher_status}) sau phiên đồng bộ`,
            };
          }
        }
      } else if (item.entity_type === 'StudyReport' && after.enrollmentId) {
        const enr = await prisma.enrollment.findUnique({
          where: { id: Number(after.enrollmentId) },
        });
        if (enr) {
          const curMeta = (enr.program_metadata || {}) as Record<string, any>;
          if (JSON.stringify(curMeta.study_report || null) !== JSON.stringify(after.study_report || null)) {
            return {
              hasConflict: true,
              reason: 'Báo cáo học tập trên Web đã được chỉnh sửa sau thời điểm đồng bộ',
            };
          }
        }
      }
    } catch {
      // Ignore conflict check errors
    }

    return { hasConflict: false, reason: null };
  }

  /**
   * POST /api/v1/imports/sheet-sync/history/:runId/rollback
   */
  public async rollbackSyncRun(
    runId: number,
    options?: {
      itemIds?: number[];
      forceOverwriteConflicts?: boolean;
      actorId?: number;
    }
  ) {
    await this.ensureSchema();
    const run = await prisma.googleSheetSyncRun.findUnique({
      where: { id: runId },
      include: { items: true },
    });
    if (!run) {
      throw new AppError(404, `Không tìm thấy phiên đồng bộ #${runId}`);
    }

    if (!options?.actorId) throw new AppError(401, 'Không xác định được người thực hiện');
    const rollbackActor = await prisma.user.findUnique({
      where: { id: options.actorId },
      select: { id: true, roles: true },
    });
    if (!rollbackActor) throw new AppError(401, 'Người thực hiện không còn tồn tại');
    const actor = {
      id: rollbackActor.id,
      roles: Array.isArray(rollbackActor.roles) ? rollbackActor.roles.map(String) : [],
    };
    await this.assertHistoryRunScope(actor, run.config_id, true);
    const reportStudentId = kaiwaStudyReportStudentId(run.config_code);
    const reportScope = reportStudentId ? await this.kaiwaStudyReportEnrollmentScope(actor, true) : undefined;
    if (run.flow_type === 'JLPT_LEARNING_LOG' || run.items.some((item) => item.entity_type === 'JlptLearningLog')) {
      throw new AppError(409, 'Chưa hỗ trợ hoàn tác NKHT an toàn; không có dữ liệu nào được hoàn tác.');
    }

    const wantedIds =
      Array.isArray(options?.itemIds) && options!.itemIds.length > 0
        ? new Set(options!.itemIds.map(Number))
        : null;

    const allowedCareCsIds = run.flow_type === 'JLPT_CARE' ? await this.getJlptCareScope(options.actorId, true) : null;
    const allowedItems = run.flow_type === 'JLPT_CARE'
      ? await this.getScopedJlptCareRunItems(run.items, allowedCareCsIds)
      : await this.getScopedKaiwaCvhtRunItems(run, actor);
    let targetItems = allowedItems.filter(
      (it) => it.status === 'APPLIED' && (!wantedIds || wantedIds.has(it.id))
    );
    if (run.flow_type === 'STUDENT_MASTER') {
      const legacyItems = allowedItems.filter(item => {
        const after = (item.after_snapshot || {}) as Record<string, unknown>;
        return item.status === 'ROLLED_BACK' && item.action === 'CREATE' && !after.artifacts &&
          isStudentMasterRollbackItem(item) && (!wantedIds || wantedIds.has(item.id));
      });
      if (legacyItems.length) {
        const residues = await prisma.enrollment.findMany({
          where: { id: { in: legacyItems.map(item => Number(item.entity_id)).filter(Number.isSafeInteger) }, status: 'CANCELLED' },
          select: { id: true, external_sync_key: true },
        });
        const legacyKeys = new Map(residues.map(enrollment => [enrollment.id, enrollment.external_sync_key]));
        targetItems = targetItems.concat(legacyItems.filter(item => {
          const key = (item.after_snapshot as Record<string, unknown>)?.syncKey;
          return Boolean(key && key === legacyKeys.get(Number(item.entity_id)));
        }));
      }
    }

    if (targetItems.length === 0) {
      throw new AppError(400, 'Không có bản ghi nào ở trạng thái APPLIED để hoàn tác (Rollback)');
    }

    // Step 1: Check for manual edits after sync if forceOverwriteConflicts !== true
    if (!options?.forceOverwriteConflicts) {
      const conflicts: Array<Record<string, any>> = [];
      for (const it of targetItems) {
        const check = await this.checkItemPostSyncConflict(it);
        if (check.hasConflict && check.reason) {
          const firstDiff = Array.isArray(it.field_diffs) && (it.field_diffs as any[]).length > 0
            ? (it.field_diffs as any[])[0]
            : null;
          conflicts.push({
            itemId: it.id,
            changeId: it.id,
            rowNumber: it.row_number || 1,
            externalId: it.external_id || '',
            studentName: it.student_name || '',
            fullName: it.student_name || '',
            fieldLabel: firstDiff?.label || firstDiff?.fieldLabel || it.entity_type,
            beforeSyncValue: firstDiff?.before ?? '(Trước đồng bộ)',
            syncedValue: firstDiff?.after ?? it.summary_text ?? '(Giá trị lúc đồng bộ)',
            currentWebValue: '(Đã chỉnh sửa trên Web)',
            reason: check.reason,
            conflictMessage: check.reason,
          });
        }
      }
      if (conflicts.length > 0) {
        return {
          runId: run.id,
          status: 'CONFLICT_DETECTED',
          conflictDetected: true,
          rolledBackCount: 0,
          skippedConflictCount: conflicts.length,
          conflicts,
          message: `Phát hiện ${conflicts.length} dòng dữ liệu đã được chỉnh sửa trên Web sau thời điểm đồng bộ. Bạn muốn giữ dữ liệu mới trên Web hay ép khôi phục về dữ liệu cũ?`,
        };
      }
    }

    // Step 2: Execute Rollback
    let rolledBackNow = 0;
    const now = new Date();

    if (run.flow_type === 'STUDENT_MASTER' && targetItems.some(isStudentMasterRollbackItem)) {
      if (!targetItems.every(isStudentMasterRollbackItem)) {
        throw new AppError(409, 'Phiên có dòng thiếu dữ liệu hoàn tác. Vui lòng chọn các dòng có thể hoàn tác.');
      }
      const actorId = options.actorId;
      return await prisma.$transaction(async tx => {
        const config = await tx.googleSheetSyncConfig.findUnique({ where: { id: run.config_id }, select: { last_status: true } });
        if (config?.last_status === 'SYNCING') throw new AppError(409, 'Nguồn đang đồng bộ. Vui lòng thử lại khi phiên kết thúc.');
        for (const item of [...targetItems].sort((a, b) => b.id - a.id)) {
          if (item.status === 'APPLIED') {
            const claimed = await tx.googleSheetSyncRunItem.updateMany({ where: { id: item.id, status: 'APPLIED' },
              data: { status: 'ROLLED_BACK', rolled_back_at: now, rolled_back_by_id: actorId } });
            if (!claimed.count) throw new AppError(409, 'Phiên đã thay đổi. Vui lòng tải lại trước khi hoàn tác.');
          }
          await undoStudentMasterItem(tx, item, run.config_id, options.forceOverwriteConflicts === true);
        }
        const rolledBackItems = await tx.googleSheetSyncRunItem.findMany({ where: { run_id: run.id, status: 'ROLLED_BACK' } });
        await removeUnusedMasterArtifacts(tx, rolledBackItems.filter(isStudentMasterRollbackItem));
        const remaining = await tx.googleSheetSyncRunItem.count({ where: { run_id: run.id, status: 'APPLIED' } });
        const status = remaining ? 'PARTIAL_ROLLED_BACK' : 'ROLLED_BACK';
        await tx.googleSheetSyncRun.update({ where: { id: run.id }, data: {
          status, rolled_back_count: rolledBackItems.length,
          rolled_back_at: targetItems.some(item => item.status === 'APPLIED') ? now : run.rolled_back_at ?? now,
        } });
        return { runId: run.id, status, conflictDetected: false, rolledBackCount: targetItems.length,
          totalRolledBackCount: rolledBackItems.length, message: `Đã hoàn tác ${targetItems.length} dòng của phiên đồng bộ.` };
      }, { isolationLevel: 'Serializable', timeout: 120_000 });
    }

    for (const it of targetItems) {
      const before = (it.before_snapshot || {}) as Record<string, any>;
      const after = (it.after_snapshot || {}) as Record<string, any>;

      if (run.flow_type === 'JLPT_CARE') {
        await prisma.$transaction(async tx => {
          const enrollment = await tx.enrollment.findFirst({ where: {
            id: Number(before.enrollmentId), program_type: 'JLPT', student: { deleted_at: null },
            ...(allowedCareCsIds ? { cs_id: { in: [...allowedCareCsIds] } } : {}),
          }, include: JLPT_CARE_ENROLLMENT_INCLUDE });
          if (!enrollment || !before.jlptCare || !after.jlptCare) {
            throw new AppError(409, 'Không xác định được ghi danh JLPT có thể hoàn tác.');
          }
          const rolledBack = await tx.googleSheetSyncRunItem.updateMany({ where: { id: it.id, status: 'APPLIED' },
            data: { status: 'ROLLED_BACK', rolled_back_at: now, rolled_back_by_id: options.actorId } });
          if (!rolledBack.count) throw new AppError(409, 'Dòng đồng bộ đã được hoàn tác.');
          await restoreJlptCareSnapshot(tx, enrollment, before.jlptCare, after.jlptCare, options.forceOverwriteConflicts === true);
        }, { isolationLevel: 'Serializable' });
        rolledBackNow++;
        continue;
      }

      if (it.entity_type === 'StudentEnrollment') {
        if (before.existed && before.enrollmentId) {
          // Restore Enrollment & Student to before_snapshot
          if (before.studentData && before.studentId) {
            await prisma.student
              .update({
                where: { id: Number(before.studentId) },
                data: before.studentData,
              })
              .catch(() => {});
          }
          if (before.enrollmentData) {
            if (before.jlptMasterMetadata) {
              await prisma.$transaction(async tx => {
                const enrollment = await tx.enrollment.findUniqueOrThrow({ where: { id: Number(before.enrollmentId) } });
                const metadata = { ...((enrollment.program_metadata || {}) as Record<string, Prisma.JsonValue>) };
                const prior = before.jlptMasterMetadata as Record<string, { present: boolean; value: Prisma.JsonValue }>;
                for (const [key, entry] of Object.entries(prior)) {
                  if (entry.present) metadata[key] = entry.value;
                  else delete metadata[key];
                }
                await tx.enrollment.update({ where: { id: enrollment.id }, data: { ...before.enrollmentData, program_metadata: metadata } });
              }, { isolationLevel: 'Serializable' });
            } else {
              await prisma.enrollment.update({ where: { id: Number(before.enrollmentId) }, data: {
                ...before.enrollmentData, program_metadata: (before.enrollmentData.program_metadata ?? Prisma.JsonNull) as any,
              } }).catch(() => {});
            }
          }
        } else if (after.enrollmentId) {
          throw new AppError(409, 'Không đủ dấu vết để xóa an toàn ghi danh được tạo trong phiên.');
        }

        if (after.syncKey) {
          await prisma.googleSheetRowState
            .deleteMany({
              where: { config_id: run.config_id, sync_key: String(after.syncKey) },
            })
            .catch(() => {});
        }
      } else if (it.entity_type === 'Attendance') {
        const records = Array.isArray(before.records) ? before.records : [];
        const afterRecords = Array.isArray(after.records) ? after.records : [];
        const afterByDate = new Map(afterRecords.map((r: any) => [r.date, r]));

        for (const rec of records) {
          const matchedAfter = afterByDate.get(rec.date);
          const attId = rec.attendanceId || matchedAfter?.attendanceId;
          if (!attId) continue;

          if (!rec.existed) {
            // Did not exist before this sync run -> delete if other side is empty, or clear only this flow's side
            const curAtt = await prisma.attendance.findUnique({ where: { id: Number(attId) } });
            if (curAtt) {
              if (before.flowType === 'CSKH_ATTENDANCE') {
                if (!curAtt.teacher_status) {
                  await prisma.attendance.delete({ where: { id: curAtt.id } }).catch(() => {});
                } else {
                  await prisma.attendance.update({
                    where: { id: curAtt.id },
                    data: {
                      cs_status: null,
                      cs_raw_value: null,
                      status: curAtt.teacher_status,
                      reconciliation_state: ReconciliationState.PENDING_CS,
                    },
                  });
                }
              } else {
                if (!curAtt.cs_status) {
                  await prisma.attendance.delete({ where: { id: curAtt.id } }).catch(() => {});
                } else {
                  await prisma.attendance.update({
                    where: { id: curAtt.id },
                    data: {
                      teacher_status: null,
                      teacher_raw_value: null,
                      lesson_topic: null,
                      status: curAtt.cs_status,
                      reconciliation_state: ReconciliationState.PENDING_TEACHER,
                    },
                  });
                }
              }
            }
          } else {
            // Restore previous attendance fields
            await prisma.attendance
              .update({
                where: { id: Number(attId) },
                data: {
                  status: rec.status,
                  cs_status: rec.cs_status ?? null,
                  cs_raw_value: rec.cs_raw_value ?? null,
                  teacher_status: rec.teacher_status ?? null,
                  teacher_raw_value: rec.teacher_raw_value ?? null,
                  lesson_topic: rec.lesson_topic ?? null,
                  reconciliation_state: rec.reconciliation_state || ReconciliationState.PENDING_CS,
                },
              })
              .catch(() => {});
          }
        }
      } else if (it.entity_type === 'StudyReport' && before.enrollmentId) {
        const where: Prisma.EnrollmentWhereUniqueInput = { id: Number(before.enrollmentId) };
        if (reportScope) Object.assign(where, reportScope, { student_id: reportStudentId, student: { deleted_at: null } });
        const enr = await prisma.enrollment.findUnique({ where });
        if (reportScope && !enr) throw new AppError(403, 'Ghi danh đã nằm ngoài phạm vi hoàn tác');
        if (enr) {
          const curMeta =
            enr.program_metadata && typeof enr.program_metadata === 'object'
              ? { ...(enr.program_metadata as Record<string, any>) }
              : {};
          if (before.study_report === null || before.study_report === undefined) {
            delete curMeta.study_report;
          } else {
            curMeta.study_report = before.study_report;
          }
          if ('jlpt_chuyen_can_overrides' in before) {
            if (before.jlpt_chuyen_can_overrides === null || before.jlpt_chuyen_can_overrides === undefined) {
              delete curMeta.jlpt_chuyen_can_overrides;
            } else {
              curMeta.jlpt_chuyen_can_overrides = before.jlpt_chuyen_can_overrides;
            }
          }
          if ('jlpt_chuyen_can' in before) {
            if (before.jlpt_chuyen_can === null || before.jlpt_chuyen_can === undefined) {
              delete curMeta.jlpt_chuyen_can;
            } else {
              curMeta.jlpt_chuyen_can = before.jlpt_chuyen_can;
            }
          }
          if ('course_track' in before) {
            if (before.course_track === null || before.course_track === undefined) {
              delete curMeta.course_track;
            } else {
              curMeta.course_track = before.course_track;
            }
          }
          await prisma.enrollment.update({
            where,
            data: {
              program_metadata: curMeta as Prisma.InputJsonValue,
              exchange_info: before.exchange_info ?? null,
            },
          });
        }
      }

      await prisma.googleSheetSyncRunItem.update({
        where: { id: it.id },
        data: {
          status: 'ROLLED_BACK',
          rolled_back_at: now,
          rolled_back_by_id: options?.actorId || null,
        },
      });
      rolledBackNow++;
    }

    const allItemsAfter = await prisma.googleSheetSyncRunItem.findMany({
      where: { run_id: run.id },
    });
    const totalRolledBack = allItemsAfter.filter((x) => x.status === 'ROLLED_BACK').length;
    const remainingApplied = allItemsAfter.filter((x) => x.status === 'APPLIED').length;
    const nextRunStatus = remainingApplied === 0 ? 'ROLLED_BACK' : 'PARTIAL_ROLLED_BACK';

    const updatedRun = await prisma.googleSheetSyncRun.update({
      where: { id: run.id },
      data: {
        status: nextRunStatus,
        rolled_back_count: totalRolledBack,
        rolled_back_at: now,
      },
    });

    // Clear last_file_hash on config so next sync won't skip
    await prisma.googleSheetSyncConfig
      .update({
        where: { id: run.config_id },
        data: { last_file_hash: null },
      })
      .catch(() => {});

    return {
      status: nextRunStatus,
      conflictDetected: false,
      rolledBackCount: rolledBackNow,
      totalRolledBackCount: totalRolledBack,
      runId: updatedRun.id,
      message: `Đã hoàn tác thành công ${rolledBackNow} dòng dữ liệu về trạng thái trước đồng bộ.`,
    };
  }

  private assertLegacyTeacherFlow(config: any) {
    if (config.flow_type === 'TEACHER_ATTENDANCE' && isJlptTeacherSyncFlow(config.flow_type, config.program_type)) {
      throw new AppError(409, 'Cấu hình điểm danh GV JLPT đang được cập nhật. Vui lòng thử lại sau khi phiên hiện tại kết thúc.');
    }
  }

  private jlptConfigFingerprint(config: any): string {
    return this.sha256(Buffer.from(JSON.stringify({ id: config.id, flow: config.flow_type, program: config.program_type,
      source: config.source_type, url: config.spreadsheet_url, path: config.local_file_path, year: config.sync_year,
      filters: config.filter_config, student: config.target_student_external_id, class: config.target_class_code,
      teacher: config.target_teacher_code })));
  }

  public async validateJlptReviewSource(source: Record<string, unknown>): Promise<void> {
    const config = await this.findConfigByIdOrCode(String(source.source_config_id));
    if (config.flow_type !== 'JLPT_LEARNING_LOG' || config.last_status === 'SYNCING'
      || this.jlptConfigFingerprint(config) !== source.source_config_fingerprint) {
      throw new AppError(409, 'Cấu hình nguồn đã đổi hoặc đang đồng bộ; xem trước/đồng bộ lại trước khi duyệt.');
    }
    const sourceMap = await this.getSourceTypeMap();
    const { buffer } = await this.loadWorkbookBuffer({ ...config, source_type: this.resolveConfigSourceType(config, sourceMap) });
    const preview = await new JlptWorkbookService().previewLegacySync(buffer, Number(source.source_sync_year), {
      months: source.source_months as number[] | undefined, targetClassCode: config.target_class_code,
      targetExternalId: config.target_student_external_id, targetTeacherCode: config.target_teacher_code,
    });
    const current = preview.items.find((item) => item._payload?.field.field === 'teacher_status'
      && item.sourceContext?.enrollment_class_id === source.enrollment_class_id
      && item.sourceContext?.class_session_id === source.class_session_id);
    if (preview.errors.length || !current?._payload?.pending
      || current.sourceContext?.raw_attendance !== source.raw_attendance
      || (Object.hasOwn(source, 'raw_note') && current.sourceContext?.raw_note !== source.raw_note)
      || current.sourceContext?.source_note !== source.source_note
      || current.sourceContext?.date !== source.date || current.sourceContext?.start_time !== source.start_time
      || current.sourceContext?.session_number !== source.session_number) {
      throw new AppError(409, 'Ô NKHT hoặc lịch nguồn đã đổi/không còn hợp lệ; đồng bộ lại trước khi duyệt.');
    }
  }

  private async commitJlptPreview(config: any, options?: {
    previewToken?: string; selectedItemKeys?: string[]; actorId?: number; sync_year?: number | null; filter_config?: SyncFilterConfig;
  }) {
    const cached = options?.previewToken ? previewCache.get(options.previewToken) : undefined;
    if (!options?.actorId || !cached?.jlptPreview || cached.configId !== config.id || cached.actorId !== options.actorId
      || Date.now() - cached.createdAtMs > PREVIEW_CACHE_TTL_MS
      || cached.configFingerprint !== this.jlptConfigFingerprint(config)
      || (options?.sync_year != null && options.sync_year !== cached.syncYear)
      || (options?.filter_config && JSON.stringify(options.filter_config) !== JSON.stringify(cached.filterConfig))) {
      throw new AppError(409, 'Preview không còn hợp lệ hoặc cấu hình/người thực hiện đã đổi; xem trước lại.');
    }
    if (!Array.isArray(options?.selectedItemKeys) || !options.selectedItemKeys.length) throw new AppError(400, 'Chưa chọn mục đồng bộ');
    const sourceMap = await this.getSourceTypeMap();
    const { buffer } = await this.loadWorkbookBuffer({ ...config, source_type: this.resolveConfigSourceType(config, sourceMap) });
    if (this.sha256(buffer) !== cached.fileHash) throw new AppError(409, 'Sheet đã thay đổi; xem trước lại.');
    const service = new JlptWorkbookService();
    const fresh = await service.previewLegacySync(buffer, cached.syncYear!, { months: cached.filterConfig.months,
      targetClassCode: config.target_class_code, targetExternalId: config.target_student_external_id, targetTeacherCode: config.target_teacher_code });
    if (fresh.fingerprint !== cached.jlptPreview.fingerprint) throw new AppError(409, 'Dữ liệu Web đã thay đổi; xem trước lại.');
    const result = await this.executeJlptSync({ ...config, filter_config: cached.filterConfig }, fresh, options.selectedItemKeys, options.actorId, 'MANUAL', buffer, cached.syncYear!, cached.configFingerprint);
    previewCache.delete(cached.previewToken);
    return { ...result, status: result.failedCount ? 'PARTIAL' : 'SUCCESS', appliedCount: result.updatedCount,
      pendingReviewCount: result.conflictCount ?? 0,
      skippedCount: Math.max(0, fresh.items.length - result.updatedCount), summary: result };
  }

  private async executeJlptSync(config: any, preview: Awaited<ReturnType<JlptWorkbookService['previewLegacySync']>>,
    keys: string[], actorId: number | undefined, triggerType: 'MANUAL' | 'AUTO', buffer: Buffer, year: number, configFingerprint?: string): Promise<SheetSyncResult> {
    const actor = actorId ? await prisma.user.findUnique({ where: { id: actorId }, select: { id: true, roles: true, active: true } })
      : await prisma.user.findFirst({ where: { active: true, roles: { array_contains: ['ADMIN'] } }, orderBy: { id: 'asc' }, select: { id: true, roles: true, active: true } });
    if (!actor?.active || !Array.isArray(actor.roles) || !actor.roles.includes('ADMIN')) throw new AppError(403, 'Cần ADMIN hợp lệ để chạy sync NKHT');
    await this.claimSyncRun(config, triggerType);
    const startedAt = Date.now();
    let run: { id: number } | undefined;
    let committed: { updatedFields: number; taskCount: number; unchangedCount: number } | undefined;
    try {
      run = await prisma.googleSheetSyncRun.create({ data: { config_id: config.id, config_code: config.code,
        config_name: config.name, flow_type: 'JLPT_LEARNING_LOG', program_type: 'JLPT', trigger_type: triggerType,
        status: 'SUCCESS', sync_year: year, filter_snapshot: config.filter_config || Prisma.DbNull, triggered_by_id: actor.id } });
      if (preview.errors.length) throw new AppError(409, preview.errors.join('; '));
      const applied = keys.length ? await new JlptWorkbookService().applyLegacySync(preview, keys, actor.id, run.id, {
        source_config_id: config.id, source_config_fingerprint: configFingerprint || this.jlptConfigFingerprint(config),
        source_sync_year: year, source_months: (config.filter_config as SyncFilterConfig)?.months,
      })
        : { updatedFields: 0, taskCount: 0, unchangedCount: preview.unchangedCount };
      committed = applied;
      if (!keys.length) {
        for (const invalid of preview.items.filter((item) => item.action === 'INVALID')) {
          await prisma.googleSheetSyncRunItem.create({ data: { run_id: run.id, row_number: invalid.rowNumber || 0,
            external_id: invalid.externalId || '', student_name: invalid.studentName || '', class_code: invalid.classCode || null,
            entity_type: 'JlptLearningLog', action: 'INVALID', status: 'FAILED', summary_text: invalid.summaryText,
            error_message: (invalid.errors || []).join('; '), field_diffs: [], after_snapshot: invalid.sourceContext || {} } });
        }
      }
      const completedAt = new Date();
      const invalidCount = preview.items.filter((item) => item.action === 'INVALID').length;
      const outcome = invalidCount ? 'PARTIAL_FAILED' : 'SUCCESS';
      const result: SheetSyncResult = { runId: run.id, code: config.code, programType: 'JLPT', flowType: 'JLPT_LEARNING_LOG',
        skipped: false, totalRows: preview.totalCells, unchangedRows: applied.unchangedCount, createdCount: 0,
        updatedCount: applied.updatedFields, conflictCount: applied.taskCount, failedCount: invalidCount, byCvht: {},
        syncedAt: completedAt.toISOString(), durationMs: Date.now() - startedAt, triggerType, mode: 'FULL' };
      await prisma.googleSheetSyncRun.update({ where: { id: run.id }, data: { status: outcome, total_rows: preview.totalCells,
        failed_count: invalidCount,
        updated_count: applied.updatedFields, unchanged_count: applied.unchangedCount, conflict_count: applied.taskCount,
        duration_ms: result.durationMs, completed_at: completedAt } });
      await prisma.googleSheetSyncConfig.update({ where: { id: config.id }, data: { last_status: outcome, last_error: invalidCount ? `${invalidCount} mục lỗi đã bị loại khỏi đồng bộ` : null,
        last_synced_at: completedAt, last_summary: result as unknown as Prisma.InputJsonValue, last_file_hash: this.sha256(buffer) } });
      return result;
    } catch (error: any) {
      const status = committed ? 'PARTIAL_FAILED' : 'FAILED';
      const message = committed
        ? `Dữ liệu sync đã commit (${committed.updatedFields} trường, ${committed.taskCount} mục chờ duyệt), nhưng lưu tổng kết thất bại. Cần đối soát lịch sử/Web và preview lại; không chạy lại mù quáng. Chi tiết: ${error.message}`
        : error.message;
      // Best effort: a reporting outage must not hide the original/committed outcome.
      if (run) await prisma.googleSheetSyncRun.update({ where: { id: run.id }, data: { status, failed_count: 1,
        ...(committed ? { updated_count: committed.updatedFields, unchanged_count: committed.unchangedCount, conflict_count: committed.taskCount } : {}),
        error_message: message, completed_at: new Date() } }).catch((reportError: any) => log.error('Cannot persist JLPT sync failure outcome', { runId: run!.id, error: reportError.message }));
      await prisma.googleSheetSyncConfig.update({ where: { id: config.id }, data: { last_status: status, last_error: message,
        ...(triggerType === 'AUTO' ? { last_synced_at: new Date() } : {}) } })
        .catch((reportError: any) => log.error('Cannot persist JLPT sync config failure outcome', { configId: config.id, error: reportError.message }));
      if (committed) throw new AppError(502, message);
      throw error;
    }
  }

  /**
   * Process enabled sources whose sync interval has elapsed.
   */
  public async processDueSyncConfigs(): Promise<void> {
    await this.ensureDefaultConfigs();
    const configs = await prisma.googleSheetSyncConfig.findMany({
      where: { enabled: true },
    });

    const now = Date.now();
    for (const cfg of configs) {
      if (cfg.last_status === 'SYNCING') continue;
      const intervalMs = Math.max(1, cfg.sync_interval_minutes || 30) * 60 * 1000;
      const lastSyncMs = cfg.last_synced_at ? cfg.last_synced_at.getTime() : 0;
      if (now - lastSyncMs >= intervalMs) {
        try {
          await this.syncConfigByCode(cfg.code, { triggerType: 'AUTO', scheduledVersion: cfg.updated_at });
        } catch (err: any) {
          const message = err?.message || String(err);
          const completedAt = new Date();
          await prisma.$transaction(async tx => {
            // An engine that claimed the source already recorded its outcome.
            const recorded = await tx.googleSheetSyncConfig.updateMany({
              where: { id: cfg.id, enabled: true, updated_at: cfg.updated_at, OR: [
                { last_status: null }, { last_status: { not: 'SYNCING' } },
              ] },
              data: { last_status: 'FAILED', last_error: message, last_synced_at: completedAt },
            });
            if (recorded.count) await tx.googleSheetSyncRun.create({ data: {
              config_id: cfg.id, config_code: cfg.code, config_name: cfg.name, flow_type: cfg.flow_type,
              program_type: cfg.program_type, trigger_type: 'AUTO', status: 'FAILED', failed_count: 1,
              error_message: message, completed_at: completedAt,
            } });
          }).catch(() => {});
          log.warn(`Scheduled Google Sheet sync failed for ${cfg.code}`, {
            error: message,
          });
        }
      }
    }
  }
}

const CRON_SCHEDULE = '*/5 * * * *'; // Every 5 minutes
let syncCronTask: ReturnType<typeof cron.schedule> | null = null;
let isSyncCycleRunning = false;
const sheetSyncServiceInstance = new SheetSyncService();

export function startGoogleSheetSyncScheduler(): void {
  if (syncCronTask) {
    log.info('Google Sheet sync scheduler already running');
    return;
  }

  syncCronTask = cron.schedule(CRON_SCHEDULE, async () => {
    if (isSyncCycleRunning) return;
    isSyncCycleRunning = true;
    try {
      await sheetSyncServiceInstance.processDueSyncConfigs();
    } catch (err: any) {
      log.error('Unexpected error in Google Sheet sync scheduler', {
        error: err?.message || String(err),
      });
    } finally {
      isSyncCycleRunning = false;
    }
  });

  log.info(`Google Sheet sync scheduler started, schedule="${CRON_SCHEDULE}"`);
}

export function stopGoogleSheetSyncScheduler(): void {
  if (syncCronTask) {
    syncCronTask.stop();
    syncCronTask = null;
    log.info('Google Sheet sync scheduler stopped');
  }
}
