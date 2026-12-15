import type { GoogleSheetSyncConfig, SyncFlowType, SyncSourceType } from '../types/imports.types';

export type SyncSourceCategory = Exclude<SyncFlowType, 'JLPT_CARE' | 'JLPT_LEARNING_LOG'> | 'CARE';

export const SYNC_SOURCE_CATEGORY_LABELS: Record<SyncSourceCategory, string> = {
  STUDENT_MASTER: 'Học viên tổng',
  CARE: 'Nội dung chăm sóc',
  CSKH_ATTENDANCE: 'Điểm danh CVHT',
  TEACHER_ATTENDANCE: 'Điểm danh GV',
  STUDY_REPORT: 'Báo cáo học tập',
};

export function resolveSyncFlowType(flowType: SyncFlowType, programType: string): SyncFlowType {
  return flowType === 'TEACHER_ATTENDANCE' && programType?.toUpperCase() === 'JLPT'
    ? 'JLPT_LEARNING_LOG' : flowType;
}

export function getSyncFlowTypeForCategory(category: SyncSourceCategory, programType: 'JLPT' | 'KAIWA'): SyncFlowType {
  if (category === 'CARE') return programType === 'JLPT' ? 'JLPT_CARE' : 'STUDENT_MASTER';
  return resolveSyncFlowType(category, programType);
}

export function getKaiwaCvhtStaffCode(code?: string): string | undefined {
  const match = /^KAIWA_(?:CARE|CSKH_ATTENDANCE)(?:_(CVHT0[23]))?$/.exec(code?.toUpperCase() || '');
  return match ? match[1] || 'CVHT01' : undefined;
}

export function getSyncSourceCategory(
  config: Pick<GoogleSheetSyncConfig, 'code' | 'program_type' | 'sheet_name'>,
  flowType: SyncFlowType,
): SyncSourceCategory {
  if (flowType === 'JLPT_CARE') return 'CARE';
  if (flowType === 'JLPT_LEARNING_LOG') return 'TEACHER_ATTENDANCE';
  if (flowType === 'STUDENT_MASTER' && (getKaiwaCvhtStaffCode(config.code) ||
    (config.program_type?.toUpperCase() === 'KAIWA' && config.sheet_name?.trim() === '1.Chăm sóc'))) {
    return 'CARE';
  }
  return flowType;
}

export const DEFAULT_JLPT_SETTING_TAB = 'Setting';

export const getDefaultSheetName = (flowType: SyncFlowType, programType: string): string => {
  const isJlpt = programType.toUpperCase() === 'JLPT';
  switch (flowType) {
    case 'STUDENT_MASTER':
      return isJlpt ? 'Data JLPT_Inhouse' : 'Tổng';
    case 'JLPT_CARE':
      return 'Data JLPT_Inhouse';
    case 'CSKH_ATTENDANCE':
      return isJlpt ? 'Chấm buổi' : '3.Chấm buổi';
    case 'TEACHER_ATTENDANCE':
      return '2026 スケジュール';
    case 'STUDY_REPORT':
      return isJlpt ? 'Chuyên cần HV' : '会話 3 - 学習レポート';
    case 'JLPT_LEARNING_LOG':
      return 'NKHT N4';
  }
};

export function isValidGoogleSheetUrl(url: string): boolean {
  return /docs\.google\.com\/spreadsheets\/d\/[a-zA-Z0-9_-]+/i.test(url.trim());
}

export function isAutomaticSyncSource({ sourceType, spreadsheetUrl, localFilePath, sheetName }: {
  sourceType: SyncSourceType;
  spreadsheetUrl?: string | null;
  localFilePath?: string | null;
  sheetName?: string | null;
}): boolean {
  return Boolean(sheetName?.trim() && (sourceType === 'GOOGLE_SHEET'
    ? isValidGoogleSheetUrl(spreadsheetUrl || '') : localFilePath?.trim()));
}

export function getSyncSourceTabs({ flowType, programType, sheetName, settingSheetName, syncYear }: {
  flowType: SyncFlowType;
  programType: string;
  sheetName?: string | null;
  settingSheetName?: string | null;
  syncYear?: number | null;
}): string[] {
  const isJlpt = programType.toUpperCase() === 'JLPT';
  const configuredTab = sheetName?.trim();

  if (resolveSyncFlowType(flowType, programType) === 'JLPT_LEARNING_LOG') {
    const schedule = syncYear ? `${syncYear} スケジュール` : 'Lịch theo năm đồng bộ';
    return ['NKHT N2', 'NKHT N3', 'NKHT N4', 'NKHT N5', 'Info', schedule];
  }

  if (flowType === 'TEACHER_ATTENDANCE') {
    return [configuredTab || `${syncYear || 2026} スケジュール`, 'Info hoặc Infoー情報'];
  }

  if (flowType === 'STUDY_REPORT' && !isJlpt && !configuredTab) {
    return ['Tự nhận diện tab báo cáo'];
  }

  const dataTab = configuredTab || getDefaultSheetName(flowType, programType);
  if (flowType === 'STUDENT_MASTER' && isJlpt) {
    return Array.from(new Set([dataTab, settingSheetName?.trim() || DEFAULT_JLPT_SETTING_TAB]));
  }
  return [dataTab];
}
