import type { SyncFlowType } from '../types/imports.types';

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

export function isAutomaticSyncSource({ code, flowType, programType, sheetName }: {
  code?: string;
  flowType: SyncFlowType;
  programType: string;
  sheetName: string;
}): boolean {
  return flowType === 'STUDENT_MASTER' && code === programType &&
    (code === 'JLPT' || (code === 'KAIWA' && sheetName === 'Tổng'));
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

  if (flowType === 'JLPT_LEARNING_LOG') {
    const schedule = syncYear ? `${syncYear} スケジュール` : 'Lịch theo năm đồng bộ';
    return ['NKHT N2', 'NKHT N3', 'NKHT N4', 'NKHT N5', 'Info', schedule];
  }

  if (flowType === 'TEACHER_ATTENDANCE') {
    // The legacy JLPT teacher flow is blocked by the sync service.
    if (isJlpt) return [];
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
