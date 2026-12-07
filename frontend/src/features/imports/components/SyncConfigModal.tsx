import '../styles/data-management.css';
import React, { useEffect, useRef, useState } from 'react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { useToast } from '../../../components/ui/Toast';
import { importsApi } from '../api/imports.api';
import {
  DEFAULT_JLPT_SETTING_TAB, getDefaultSheetName, getSyncFlowTypeForCategory, getSyncSourceCategory, getSyncSourceTabs,
  isAutomaticSyncSource, resolveSyncFlowType, SYNC_SOURCE_CATEGORY_LABELS, type SyncSourceCategory,
} from '../utils/sync-source-tabs';
import {
  CreateGoogleSheetSyncConfigDTO,
  GoogleSheetSyncConfig,
  SyncFilterConfig,
  SyncFlowType,
  SyncSourceType,
} from '../types/imports.types';
import {
  Check,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  Info,
  Lock,
} from 'lucide-react';

export interface SyncConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingConfig: GoogleSheetSyncConfig | null;
  isAdmin: boolean;
  onSaved: (saved: GoogleSheetSyncConfig) => void;
}

const FLOW_OPTIONS: Array<{
  value: SyncSourceCategory;
  subtitle: string;
}> = [
  {
    value: 'STUDENT_MASTER',
    subtitle: 'Nhập hồ sơ và ghi danh lần đầu từ file nguồn tổng',
  },
  {
    value: 'CARE',
    subtitle: 'Cập nhật nội dung chăm sóc cho học viên đã có ghi danh trên Web',
  },
  {
    value: 'CSKH_ATTENDANCE',
    subtitle: 'Đồng bộ bảng chấm buổi của CSKH (Chấm buổi JLPT / 3.Chấm buổi Kaiwa)',
  },
  {
    value: 'TEACHER_ATTENDANCE',
    subtitle: 'Đồng bộ từ file theo dõi của từng giáo viên',
  },
  {
    value: 'STUDY_REPORT',
    subtitle:
      'Đồng bộ Chuyên cần HV JLPT (khớp hàng loạt Lớp + Tên) hoặc Báo cáo học tập Kaiwa',
  },
];

const JLPT_SOURCE_STATUSES = ['Active', 'Deactive', 'HV Mới', 'Đặt cọc'];
const KAIWA_SOURCE_STATUSES = ['HV mới', 'HV combo'];
const ENROLLMENT_STATUS_OPTIONS = [
  'Đang học',
  'Chờ lớp',
  'Bảo lưu',
  'Tạm nghỉ',
  'Sắp học',
  'Chưa học',
  'Kết thúc',
];
const ALL_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const AVAILABLE_YEARS = [2024, 2025, 2026, 2027];

const getDefaultHeaderRow = (flowType: SyncFlowType, programType: string): number => {
  const isJlpt = programType.toUpperCase() === 'JLPT';
  switch (flowType) {
    case 'STUDENT_MASTER':
    case 'JLPT_CARE':
      return 2;
    case 'CSKH_ATTENDANCE':
    case 'TEACHER_ATTENDANCE':
      return 2;
    case 'STUDY_REPORT':
      return isJlpt ? 4 : 1;
    case 'JLPT_LEARNING_LOG':
      return 1;
  }
};

export const isValidGoogleSheetUrl = (url: string): boolean => {
  const trimmed = url.trim();
  if (!trimmed) return false;
  return /docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/i.test(trimmed);
};

export const SyncConfigModal: React.FC<SyncConfigModalProps> = ({
  isOpen,
  onClose,
  editingConfig,
  isAdmin,
  onSaved,
}) => {
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const flowSelectorId = React.useId();

  const [category, setCategory] = useState<SyncSourceCategory>('STUDENT_MASTER');
  const [programType, setProgramType] = useState<'JLPT' | 'KAIWA'>('JLPT');
  const flowType = getSyncFlowTypeForCategory(category, programType);
  const [name, setName] = useState('');
  const [sourceType, setSourceType] = useState<SyncSourceType>('GOOGLE_SHEET');
  const [spreadsheetUrl, setSpreadsheetUrl] = useState('');
  const [localFilePath, setLocalFilePath] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [sheetName, setSheetName] = useState('Data JLPT_Inhouse');
  const [settingSheetName, setSettingSheetName] = useState(DEFAULT_JLPT_SETTING_TAB);
  const [headerRow, setHeaderRow] = useState<number>(2);
  const [enabled, setEnabled] = useState<boolean>(true);
  const [savedAutoEnabled, setSavedAutoEnabled] = useState(false);
  const [syncInProgress, setSyncInProgress] = useState(false);
  const [syncIntervalMinutes, setSyncIntervalMinutes] = useState<number>(30);

  // Dynamic filters
  const [syncYear, setSyncYear] = useState<number>(2026);
  const [selectedMonths, setSelectedMonths] = useState<number[]>(ALL_MONTHS);
  const [sourceStatuses, setSourceStatuses] = useState<string[]>([
    'Active',
    'Deactive',
    'HV Mới',
    'Đặt cọc',
  ]);
  const [enrollmentStatuses, setEnrollmentStatuses] = useState<string[]>([
    'Đang học',
    'Chờ lớp',
    'Bảo lưu',
    'Tạm nghỉ',
    'Sắp học',
  ]);
  const [targetTeacherCode, setTargetTeacherCode] = useState('');
  const [targetStudentExternalId, setTargetStudentExternalId] = useState('');
  const [targetStudentName, setTargetStudentName] = useState('');
  const [targetClassCode, setTargetClassCode] = useState('');

  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    setSavedAutoEnabled(Boolean(editingConfig?.enabled));
    setSyncInProgress(editingConfig?.last_status === 'SYNCING');
    if (editingConfig) {
      const resolvedFlow: SyncFlowType =
        editingConfig.flow_type ||
        (editingConfig.code === 'JLPT' ||
        editingConfig.code === 'KAIWA' ||
        editingConfig.code === 'KAIWA_CARE'
          ? 'STUDENT_MASTER'
          : 'STUDY_REPORT');
      const resolvedProgram: 'JLPT' | 'KAIWA' =
        editingConfig.program_type?.toUpperCase() === 'KAIWA' ? 'KAIWA' : 'JLPT';
      const resolvedSource: SyncSourceType =
        editingConfig.source_type ||
        (editingConfig.spreadsheet_url?.trim() ? 'GOOGLE_SHEET' : 'LOCAL_FILE');

      const effectiveFlow = resolveSyncFlowType(resolvedFlow, resolvedProgram);
      const resolvedCategory = getSyncSourceCategory(editingConfig, effectiveFlow);
      const isKaiwaCare = resolvedCategory === 'CARE' && resolvedProgram === 'KAIWA';
      setCategory(resolvedCategory);
      setProgramType(resolvedProgram);
      setName(editingConfig.name || '');
      setSourceType(resolvedSource);
      setSpreadsheetUrl(editingConfig.spreadsheet_url || '');
      setLocalFilePath(editingConfig.local_file_path || '');
      setSelectedFile(null);
      setSheetName(
        editingConfig.sheet_name || (isKaiwaCare ? '1.Chăm sóc' : getDefaultSheetName(effectiveFlow, resolvedProgram))
      );
      setSettingSheetName(editingConfig.setting_sheet_name || DEFAULT_JLPT_SETTING_TAB);
      setHeaderRow(
        editingConfig.header_row || (isKaiwaCare ? 3 : getDefaultHeaderRow(effectiveFlow, resolvedProgram))
      );
      setEnabled(resolvedSource === 'GOOGLE_SHEET' ? Boolean(editingConfig.enabled) : false);
      setSyncIntervalMinutes(editingConfig.sync_interval_minutes || 30);

      setSyncYear(editingConfig.sync_year || 2026);
      const fc = editingConfig.filter_config;
      setSelectedMonths(
        fc?.months && fc.months.length > 0 ? fc.months : ALL_MONTHS
      );
      setSourceStatuses(
        fc?.sourceStatuses && fc.sourceStatuses.length > 0
          ? fc.sourceStatuses
          : resolvedProgram === 'JLPT'
          ? JLPT_SOURCE_STATUSES
          : KAIWA_SOURCE_STATUSES
      );
      setEnrollmentStatuses(
        fc?.enrollmentStatuses && fc.enrollmentStatuses.length > 0
          ? fc.enrollmentStatuses
          : ['Đang học', 'Chờ lớp', 'Bảo lưu', 'Tạm nghỉ', 'Sắp học']
      );
      setTargetTeacherCode(
        editingConfig.target_teacher_code || fc?.teacherCodes?.[0] || ''
      );
      setTargetStudentExternalId(editingConfig.target_student_external_id || '');
      setTargetStudentName(editingConfig.target_student_name || '');
      setTargetClassCode(
        editingConfig.target_class_code || fc?.classCodes?.[0] || ''
      );
    } else {
      setCategory('STUDY_REPORT');
      setProgramType('JLPT');
      setName('');
      setSourceType('GOOGLE_SHEET');
      setSpreadsheetUrl('');
      setLocalFilePath('');
      setSelectedFile(null);
      setSheetName(getDefaultSheetName('STUDY_REPORT', 'JLPT'));
      setSettingSheetName(DEFAULT_JLPT_SETTING_TAB);
      setHeaderRow(getDefaultHeaderRow('STUDY_REPORT', 'JLPT'));
      setEnabled(false);
      setSyncIntervalMinutes(30);
      setSyncYear(2026);
      setSelectedMonths(ALL_MONTHS);
      setSourceStatuses(JLPT_SOURCE_STATUSES);
      setEnrollmentStatuses(['Đang học', 'Chờ lớp', 'Bảo lưu', 'Tạm nghỉ', 'Sắp học']);
      setTargetTeacherCode('');
      setTargetStudentExternalId('');
      setTargetStudentName('');
      setTargetClassCode('');
    }
  }, [isOpen, editingConfig]);

  const handleFlowOrProgramChange = (
    selectedCategory: SyncSourceCategory,
    selectedProgram: 'JLPT' | 'KAIWA'
  ) => {
    const nextProgram = selectedCategory === 'TEACHER_ATTENDANCE' && !isAdmin ? 'KAIWA' : selectedProgram;
    const nextFlow = getSyncFlowTypeForCategory(selectedCategory, nextProgram);
    setCategory(selectedCategory);
    setProgramType(nextProgram);
    if (selectedCategory !== category || nextProgram !== programType) {
      const isNextKaiwaCare = selectedCategory === 'CARE' && nextProgram === 'KAIWA';
      setSheetName(isNextKaiwaCare ? '1.Chăm sóc' : getDefaultSheetName(nextFlow, nextProgram));
      setHeaderRow(isNextKaiwaCare ? 3 : getDefaultHeaderRow(nextFlow, nextProgram));
    }
    if (!editingConfig) {
      setSourceStatuses(
        nextProgram === 'JLPT' ? JLPT_SOURCE_STATUSES : KAIWA_SOURCE_STATUSES
      );
    }
  };

  const toggleItemInList = <T,>(list: T[], item: T, setter: (next: T[]) => void) => {
    if (list.includes(item)) {
      setter(list.filter((i) => i !== item));
    } else {
      setter([...list, item]);
    }
  };

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSelectedFile(file);
    const nativePath = (file as any).path as string | undefined;
    setLocalFilePath(nativePath || `docs/data/import_data/${file.name}`);
    setSourceType('LOCAL_FILE');
    setEnabled(false);
    if (!name.trim()) {
      setName(file.name.replace(/\.(xlsx|xls)$/i, ''));
    }
  };

  const isSystemMaster = (
    editingConfig?.is_system_default ||
    editingConfig?.code === 'JLPT' ||
    editingConfig?.code === 'KAIWA' ||
    editingConfig?.code === 'JLPT_CARE' ||
    editingConfig?.code === 'KAIWA_CARE');

  const urlValid =
    sourceType !== 'GOOGLE_SHEET' || isValidGoogleSheetUrl(spreadsheetUrl);
  const isStudentMaster = category === 'STUDENT_MASTER';
  const isJlptStudentMaster = isStudentMaster && programType === 'JLPT';
  const isKaiwaCare = category === 'CARE' && programType === 'KAIWA';
  const defaultSheetName = isKaiwaCare ? '1.Chăm sóc' : getDefaultSheetName(flowType, programType);
  const effectiveSheetName = isKaiwaCare ? defaultSheetName : sheetName.trim() || defaultSheetName;
  const supportsAutoSync = isAutomaticSyncSource({ code: editingConfig?.code, flowType, programType,
    sheetName: effectiveSheetName });
  const sourceTabs = getSyncSourceTabs({ flowType, programType, sheetName: effectiveSheetName, settingSheetName, syncYear });
  const canStopScheduleNow = syncInProgress && savedAutoEnabled;
  const autoSwitchOn = canStopScheduleNow || enabled;

  const toggleAutoSync = async () => {
    if (!canStopScheduleNow) {
      setEnabled(prev => !prev);
      return;
    }
    if (!editingConfig || saving) return;

    try {
      setSaving(true);
      const saved = await importsApi.updateSheetSyncConfig(editingConfig.code, { enabled: false });
      setSavedAutoEnabled(saved.enabled);
      setEnabled(saved.enabled);
      setSyncInProgress(saved.last_status === 'SYNCING');
      onSaved(saved);
      toast.success('Đã tắt lịch tự động. Phiên đang chạy có thể tiếp tục đến khi hoàn tất.');
    } catch (err: any) {
      toast.error(err.response?.data?.error?.message || 'Không thể tắt lịch đồng bộ tự động');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async () => {
    if (isStudentMaster && programType === 'KAIWA' && effectiveSheetName === '1.Chăm sóc') {
      toast.error('Chọn loại luồng Nội dung chăm sóc để dùng tab 1.Chăm sóc');
      return;
    }
    if (flowType === 'JLPT_LEARNING_LOG' && programType !== 'JLPT') {
      toast.error('NKHT chỉ áp dụng cho JLPT');
      return;
    }
    if (flowType === 'JLPT_LEARNING_LOG' && !isAdmin) {
      toast.error('Chỉ ADMIN được cấu hình điểm danh giáo viên JLPT');
      return;
    }
    if (sourceType === 'GOOGLE_SHEET') {
      if (!spreadsheetUrl.trim()) {
        toast.error('Vui lòng dán Link Google Sheet hợp lệ');
        return;
      }
      if (!isValidGoogleSheetUrl(spreadsheetUrl)) {
        toast.error('Định dạng Link Google Sheet không hợp lệ');
        return;
      }
    } else {
      if (!localFilePath.trim() && !selectedFile) {
        toast.error('Vui lòng chọn file Excel (.xlsx) từ máy tính');
        return;
      }
    }

    if (
      (flowType === 'CSKH_ATTENDANCE' || (flowType === 'TEACHER_ATTENDANCE' || flowType === 'JLPT_LEARNING_LOG')) &&
      !syncYear
    ) {
      toast.error('Vui lòng chọn Năm cần đồng bộ cho luồng Điểm danh');
      return;
    }

    const filterConfig: SyncFilterConfig = {};
    if (isStudentMaster) {
      filterConfig.sourceStatuses = sourceStatuses;
      filterConfig.enrollmentStatuses = enrollmentStatuses;
    } else if (
      flowType === 'CSKH_ATTENDANCE' ||
      (flowType === 'TEACHER_ATTENDANCE' || flowType === 'JLPT_LEARNING_LOG')
    ) {
      filterConfig.months = selectedMonths.length > 0 ? selectedMonths : ALL_MONTHS;
      filterConfig.enrollmentStatuses = enrollmentStatuses;
      if ((flowType === 'TEACHER_ATTENDANCE' || flowType === 'JLPT_LEARNING_LOG') && targetTeacherCode.trim()) {
        filterConfig.teacherCodes = [targetTeacherCode.trim().toUpperCase()];
      }
    } else if (flowType === 'STUDY_REPORT') {
      if (targetClassCode.trim()) {
        filterConfig.classCodes = [targetClassCode.trim()];
      }
    }

    const resolvedName =
      name.trim() ||
      (category === 'CARE'
        ? `Nội dung chăm sóc ${programType === 'KAIWA' ? 'Kaiwa' : 'JLPT'}`
        : flowType === 'STUDY_REPORT'
        ? `Báo cáo học tập ${programType} - ${
            targetStudentName.trim() ||
            targetStudentExternalId.trim() ||
            targetClassCode.trim() ||
            'Mới'
          }`
        : (flowType === 'TEACHER_ATTENDANCE' || flowType === 'JLPT_LEARNING_LOG')
        ? `Điểm danh GV ${programType} - ${targetTeacherCode.trim() || 'Mới'}`
        : flowType === 'CSKH_ATTENDANCE'
        ? `Điểm danh CVHT ${programType} (${syncYear})`
        : `Dữ liệu học viên ${programType}`);

    const requestedAutoEnabled = supportsAutoSync && sourceType === 'GOOGLE_SHEET' && enabled;
    const payload: CreateGoogleSheetSyncConfigDTO = {
      name: resolvedName,
      flow_type: flowType,
      program_type: programType,
      source_type: sourceType,
      spreadsheet_url:
        sourceType === 'GOOGLE_SHEET' ? spreadsheetUrl.trim() : null,
      local_file_path:
        sourceType === 'LOCAL_FILE' ? localFilePath.trim() : null,
      sheet_name: flowType === 'JLPT_LEARNING_LOG' ? `${syncYear} スケジュール`
        : effectiveSheetName,
      setting_sheet_name: isJlptStudentMaster
        ? settingSheetName.trim() || DEFAULT_JLPT_SETTING_TAB
        : null,
      header_row: headerRow || 2,
      sync_year:
        flowType === 'CSKH_ATTENDANCE' || (flowType === 'TEACHER_ATTENDANCE' || flowType === 'JLPT_LEARNING_LOG')
          ? syncYear
          : null,
      filter_config: filterConfig,
      target_student_external_id:
        flowType === 'STUDY_REPORT'
          ? targetStudentExternalId.trim() || null
          : null,
      target_student_name:
        flowType === 'STUDY_REPORT' ? targetStudentName.trim() || null : null,
      target_class_code:
        flowType === 'STUDY_REPORT' ? targetClassCode.trim() || null : null,
      target_teacher_code:
        (flowType === 'TEACHER_ATTENDANCE' || flowType === 'JLPT_LEARNING_LOG')
          ? targetTeacherCode.trim().toUpperCase() || null
          : null,
      sync_interval_minutes: syncIntervalMinutes || 30,
      ...(!editingConfig || requestedAutoEnabled !== savedAutoEnabled ? { enabled: requestedAutoEnabled } : {}),
    };

    try {
      setSaving(true);
      let savedConfig: GoogleSheetSyncConfig;

      if (editingConfig) {
        savedConfig = await importsApi.updateSheetSyncConfig(
          editingConfig.code,
          payload
        );
      } else {
        savedConfig = await importsApi.createSheetSyncConfig(payload);
      }

      if (sourceType === 'LOCAL_FILE' && selectedFile && savedConfig?.code) {
        const uploadRes = await importsApi.uploadSheetSyncLocalFile(savedConfig.code, selectedFile);
        if (uploadRes?.config) {
          savedConfig = { ...savedConfig, ...uploadRes.config };
        }
      }

      toast.success(
        editingConfig
          ? `Đã cập nhật cấu hình "${resolvedName}"`
          : `Đã thêm nguồn đồng bộ "${resolvedName}"`
      );
      onSaved(savedConfig);
      onClose();
    } catch (err: any) {
      if (editingConfig && err.response?.status === 409) setSyncInProgress(true);
      toast.error(
        err.response?.data?.error?.message ||
          err.response?.data?.message ||
          'Không thể lưu cấu hình nguồn đồng bộ'
      );
    } finally {
      setSaving(false);
    }
  };

  const availableSourceStatuses =
    programType === 'JLPT' ? JLPT_SOURCE_STATUSES : KAIWA_SOURCE_STATUSES;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="xl"
      title={
        editingConfig
          ? `Cấu hình nguồn đồng bộ: ${editingConfig.name}`
          : 'Thêm nguồn đồng bộ dữ liệu mới'
      }
      description="Thiết lập kết nối Google Sheet hoặc File Excel từ máy tính và bộ lọc dữ liệu trước khi đồng bộ"
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>
            Hủy
          </Button>
          <Button
            variant="primary"
            size="sm"
            isLoading={saving}
            onClick={handleSubmit}
          >
            {editingConfig ? 'Lưu cấu hình' : 'Tạo nguồn đồng bộ'}
          </Button>
        </>
      }
    >
      <div className="data-form space-y-5">
        {/* 1. Chọn Loại luồng & Chương trình */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <label htmlFor={flowSelectorId} className="block text-xs font-bold text-text-primary mb-1.5">
              Loại luồng dữ liệu <span className="text-rose-500">*</span>
            </label>
            <select
              id={flowSelectorId}
              value={category}
              disabled={Boolean(isSystemMaster)}
              onChange={(e) =>
                handleFlowOrProgramChange(
                  e.target.value as SyncSourceCategory,
                  programType
                )
              }
              className="w-full h-9 rounded-xl border border-border bg-surface disabled:bg-surface-muted px-3 text-xs font-semibold text-text-primary focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              {FLOW_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {SYNC_SOURCE_CATEGORY_LABELS[opt.value]}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-500 mt-1">
              {flowType === 'JLPT_LEARNING_LOG'
                ? 'Đọc điểm danh và kết quả học tập từ các tab NKHT của cùng file giáo viên JLPT'
                : FLOW_OPTIONS.find((f) => f.value === category)?.subtitle}
            </p>
          </div>

          <div>
            <label className="block text-xs font-bold text-text-primary mb-1.5">
              Chương trình <span className="text-rose-500">*</span>
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['JLPT', 'KAIWA'] as const).map((prog) => {
                const active = programType === prog;
                return (
                  <button
                    key={prog}
                    type="button"
                    disabled={Boolean(isSystemMaster) || (category === 'TEACHER_ATTENDANCE' && prog === 'JLPT' && !isAdmin)}
                    onClick={() => handleFlowOrProgramChange(category, prog)}
                    className={`h-9 rounded-xl border font-bold text-xs transition-all cursor-pointer disabled:opacity-60 ${
                      active
                        ? prog === 'JLPT'
                          ? 'bg-primary text-white border-primary shadow-xs'
                          : 'bg-primary text-white border-primary shadow-xs'
                        : 'bg-surface text-text-secondary border-border hover:bg-surface-subtle'
                    }`}
                  >
                    {prog}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Tên hiển thị */}
        <div>
          <label className="block text-xs font-bold text-text-primary mb-1.5">
            Tên hiển thị nguồn đồng bộ
          </label>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={
              flowType === 'STUDY_REPORT'
                ? 'VD: Báo cáo học tập Kaiwa - Đỗ Phú Sĩ (427901798)'
                : (flowType === 'TEACHER_ATTENDANCE' || flowType === 'JLPT_LEARNING_LOG')
                ? 'VD: Lịch dạy & Điểm danh GV505 - JLPT'
                : 'Nhập tên gợi nhớ cho nguồn đồng bộ...'
            }
          />
        </div>

        {/* 2. Chọn Nguồn dữ liệu (2 Tabs: Google Sheet vs Local File) */}
        <div className="rounded-2xl border border-border p-4 space-y-4 bg-surface-subtle/50">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-text-primary uppercase tracking-wider">
              Nguồn kết nối dữ liệu
            </span>
            <div className="inline-flex flex-wrap rounded-xl bg-slate-200/70 p-1">
              <button
                type="button"
                onClick={() => setSourceType('GOOGLE_SHEET')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                  sourceType === 'GOOGLE_SHEET'
                    ? 'bg-surface text-emerald-700 shadow-2xs'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Dán Link Google Sheet</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSourceType('LOCAL_FILE');
                  setEnabled(false);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                  sourceType === 'LOCAL_FILE'
                    ? 'bg-surface text-blue-700 shadow-2xs'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>Import File từ máy tính (.xlsx)</span>
              </button>
            </div>
          </div>

          {sourceType === 'GOOGLE_SHEET' ? (
            <div className="space-y-3">
              <div>
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <Input
                      label="Link file Google Sheets"
                      value={spreadsheetUrl}
                      onChange={(e) => setSpreadsheetUrl(e.target.value)}
                      placeholder="https://docs.google.com/spreadsheets/d/1abcXYZ.../edit"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={!spreadsheetUrl.trim()}
                    onClick={() =>
                      window.open(
                        spreadsheetUrl.trim(),
                        '_blank',
                        'noopener,noreferrer'
                      )
                    }
                    className="h-10 px-3 rounded-xl border border-border bg-surface hover:bg-surface-subtle disabled:opacity-50 text-text-secondary font-semibold text-xs inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Mở file</span>
                  </button>
                </div>
                {spreadsheetUrl.trim() && !urlValid && (
                  <p className="text-[11px] text-rose-600 mt-1 font-medium">
                    Link chưa đúng chuẩn Google Spreadsheet (cần chứa
                    docs.google.com/spreadsheets/d/...).
                  </p>
                )}
              </div>

              {supportsAutoSync ? <div className="w-full rounded-xl bg-surface border border-border px-3.5 py-2 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-bold text-text-primary">
                    Đồng bộ tự động định kỳ (Auto Sync)
                  </div>
                  <div className="text-[11px] text-text-muted">
                    {syncInProgress ? (savedAutoEnabled ? 'Tắt công tắc để dừng lịch ngay. Phiên hiện tại vẫn chạy đến khi hoàn tất.'
                      : 'Lịch đang tắt. Có thể bật lại sau khi phiên hiện tại kết thúc.') : 'Chạy tự động theo chu kỳ'}
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <select
                    value={syncIntervalMinutes}
                    disabled={!enabled || canStopScheduleNow}
                    onChange={(e) => setSyncIntervalMinutes(Number(e.target.value))}
                    className="h-8 rounded-lg border border-border bg-surface-subtle px-2 text-xs font-semibold text-text-secondary"
                  >
                    <option value={10}>Mỗi 10 phút</option>
                    <option value={15}>Mỗi 15 phút</option>
                    <option value={30}>Mỗi 30 phút</option>
                    <option value={60}>Mỗi 60 phút</option>
                  </select>
                  <button
                    type="button"
                    role="switch"
                    aria-label="Đồng bộ tự động định kỳ"
                    aria-checked={autoSwitchOn}
                    disabled={saving}
                    onClick={() => { void toggleAutoSync(); }}
                    className={`relative inline-flex w-10 h-5 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors disabled:opacity-50 ${
                      autoSwitchOn ? 'bg-emerald-600' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-surface shadow-xs transition ${
                        autoSwitchOn ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div> : <p className="text-xs text-text-secondary">Đồng bộ thủ công qua bước xem trước và xác nhận.</p>}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl bg-amber-50/90 border border-amber-200 px-3.5 py-2.5 flex items-start gap-2.5 text-amber-900">
                <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-[11px] leading-relaxed">
                  <strong>Chế độ chỉ chạy thủ công:</strong> Khi dùng file từ máy
                  tính, hệ thống sẽ khóa chế độ Tự động và chỉ chạy Thủ công qua
                  trang Xem trước (Preview).
                </div>
              </div>

              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <Input
                    label="File Excel nguồn"
                    value={localFilePath}
                    onChange={(e) => setLocalFilePath(e.target.value)}
                    placeholder="Đường dẫn file hoặc bấm Chọn file..."
                  />
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  className="hidden"
                  onChange={handleFilePicked}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-10 px-3 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 font-semibold text-xs inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Chọn file .xlsx</span>
                </button>
              </div>
            </div>
          )}

          {sourceTabs.length > 0 && (
            <fieldset className="min-w-0 space-y-2">
              <legend className="mb-2 text-xs font-bold text-text-primary">Các tab đọc trong file nguồn</legend>
              {flowType === 'JLPT_LEARNING_LOG' ? (
                <>
                  <p className="break-words text-sm text-text-primary">{sourceTabs.join(' · ')}</p>
                  <p className="text-xs text-text-secondary">Ô trống có thể xóa dữ liệu tương ứng sau khi đối chiếu đúng học viên và ca.</p>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className={isJlptStudentMaster ? 'min-w-0' : 'min-w-0 sm:col-span-2'}>
                      <Input
                        label={flowType === 'TEACHER_ATTENDANCE' ? 'Tab lịch dạy' : 'Tab dữ liệu'}
                        value={isKaiwaCare ? effectiveSheetName : sheetName}
                        readOnly={isKaiwaCare}
                        onChange={(e) => setSheetName(e.target.value)}
                        placeholder={defaultSheetName}
                      />
                    </div>
                    {isJlptStudentMaster && (
                      <Input
                        label="Tab cấu hình khóa học"
                        value={settingSheetName}
                        onChange={(e) => setSettingSheetName(e.target.value)}
                        placeholder={DEFAULT_JLPT_SETTING_TAB}
                      />
                    )}
                    <Input
                      label="Dòng tiêu đề tab dữ liệu"
                      type="number"
                      min={1}
                      max={20}
                      value={headerRow}
                      onChange={(e) => setHeaderRow(Math.max(1, Number(e.target.value) || 1))}
                    />
                  </div>
                  {flowType === 'TEACHER_ATTENDANCE' && (
                    <p className="text-xs text-text-secondary">Đọc thêm tab {sourceTabs[1]} để lấy danh sách học viên nếu có.</p>
                  )}
                  {isJlptStudentMaster && <p className="text-xs text-text-secondary">Tab dữ liệu đọc cột A–Y ở mẫu có Mã GV, A–X ở mẫu cũ.</p>}
                  {isStudentMaster && programType === 'KAIWA' && <p className="text-xs text-text-secondary">Tab dữ liệu đọc cột A–X và AE–AH.</p>}
                  {isKaiwaCare && <p className="text-xs text-text-secondary">Tab 1.Chăm sóc khớp theo ID ở cột A và đọc nội dung chăm sóc từ AI, AK–BD, BF, BH.</p>}
                  {flowType === 'JLPT_CARE' && <p className="text-xs text-text-secondary">Cột Z–BE cập nhật chăm sóc ở mẫu có Mã GV. Mẫu cũ đọc Y–AZ. Cột hồ sơ đầu tab dùng để khớp ghi danh.</p>}
                </>
              )}
            </fieldset>
          )}

        </div>

        {category !== 'CARE' && <details className="data-advanced">
          <summary>Phạm vi dữ liệu & tùy chọn nâng cao</summary>
          <div>
        {/* 3. Khối Cấu Hình Lọc Trước Khi Đồng Bộ (Dynamic Filter Section) */}
        <div className="rounded-2xl border border-border p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-text-primary uppercase tracking-wider">
              Cấu hình lọc trước khi đồng bộ
            </h4>
            <span className="text-[11px] text-text-muted">
              Hệ thống chỉ quét &amp; đồng bộ các dòng thỏa điều kiện dưới đây
            </span>
          </div>

          {/* LUỒNG 1: STUDENT_MASTER -> Ẩn hoàn toàn trường Năm */}
          {isStudentMaster && (
            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-semibold text-text-secondary">
                    Tình trạng nguồn / Active ({programType}):
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setSourceStatuses(
                        sourceStatuses.length === availableSourceStatuses.length
                          ? []
                          : [...availableSourceStatuses]
                      )
                    }
                    className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
                  >
                    {sourceStatuses.length === availableSourceStatuses.length
                      ? 'Bỏ chọn tất cả'
                      : 'Chọn tất cả'}
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {availableSourceStatuses.map((st) => {
                    const checked = sourceStatuses.includes(st);
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() =>
                          toggleItemInList(sourceStatuses, st, setSourceStatuses)
                        }
                        className={`px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                          checked
                            ? 'bg-violet-50 border-violet-300 text-violet-800'
                            : 'bg-surface border-border text-text-secondary hover:bg-surface-subtle'
                        }`}
                      >
                        <span
                          className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                            checked
                              ? 'bg-violet-600 border-violet-600 text-white'
                              : 'border-border-strong bg-surface'
                          }`}
                        >
                          {checked && <Check className="w-2.5 h-2.5" />}
                        </span>
                        <span>
                          {st === 'Deactive' ? 'Deactive (gộp cả Deative)' : st}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-semibold text-text-secondary">
                    Trạng thái học tập cần lọc:
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setEnrollmentStatuses(
                        enrollmentStatuses.length ===
                          ENROLLMENT_STATUS_OPTIONS.length
                          ? []
                          : [...ENROLLMENT_STATUS_OPTIONS]
                      )
                    }
                    className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
                  >
                    {enrollmentStatuses.length === ENROLLMENT_STATUS_OPTIONS.length
                      ? 'Bỏ chọn tất cả'
                      : 'Chọn tất cả trạng thái'}
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {ENROLLMENT_STATUS_OPTIONS.map((st) => {
                    const checked = enrollmentStatuses.includes(st);
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() =>
                          toggleItemInList(
                            enrollmentStatuses,
                            st,
                            setEnrollmentStatuses
                          )
                        }
                        className={`px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                          checked
                            ? 'bg-blue-50 border-blue-300 text-blue-800'
                            : 'bg-surface border-border text-text-secondary hover:bg-surface-subtle'
                        }`}
                      >
                        <span
                          className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                            checked
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'border-border-strong bg-surface'
                          }`}
                        >
                          {checked && <Check className="w-2.5 h-2.5" />}
                        </span>
                        <span>{st}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* LUỒNG 2 & 3: CSKH_ATTENDANCE hoặc TEACHER_ATTENDANCE */}
          {(flowType === 'CSKH_ATTENDANCE' ||
            (flowType === 'TEACHER_ATTENDANCE' || flowType === 'JLPT_LEARNING_LOG')) && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-text-secondary mb-1">
                    Năm đồng bộ điểm danh <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={syncYear}
                    onChange={(e) => setSyncYear(Number(e.target.value))}
                    className="w-full h-9 rounded-xl border border-border bg-surface px-3 text-xs font-bold text-text-primary"
                  >
                    {AVAILABLE_YEARS.map((y) => (
                      <option key={y} value={y}>
                        Năm {y}
                      </option>
                    ))}
                  </select>
                </div>

                {(flowType === 'TEACHER_ATTENDANCE' || flowType === 'JLPT_LEARNING_LOG') && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-text-secondary mb-1">
                      Mã giáo viên phụ trách (VD: GV505)
                    </label>
                    <Input
                      value={targetTeacherCode}
                      onChange={(e) => setTargetTeacherCode(e.target.value)}
                      placeholder="Nhập mã giáo viên (VD: GV505, GV102...)"
                    />
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-semibold text-text-secondary">
                    Tháng cần đồng bộ trong năm {syncYear}:
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedMonths(
                        selectedMonths.length === 12 ? [] : [...ALL_MONTHS]
                      )
                    }
                    className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 font-semibold text-[11px] hover:bg-blue-100 cursor-pointer"
                  >
                    {selectedMonths.length === 12
                      ? 'Bỏ chọn 12 tháng'
                      : 'Tất cả 12 tháng'}
                  </button>
                </div>
                <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5">
                  {ALL_MONTHS.map((m) => {
                    const active = selectedMonths.includes(m);
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() =>
                          toggleItemInList(selectedMonths, m, setSelectedMonths)
                        }
                        className={`h-8 rounded-lg border text-xs font-bold transition-all cursor-pointer ${
                          active
                            ? 'bg-blue-600 border-blue-600 text-white shadow-2xs'
                            : 'bg-surface border-border text-text-secondary hover:bg-surface-subtle'
                        }`}
                      >
                        T{m}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-secondary mb-2">
                  Lọc Trạng thái học viên:
                </label>
                <div className="flex flex-wrap gap-2">
                  {ENROLLMENT_STATUS_OPTIONS.map((st) => {
                    const checked = enrollmentStatuses.includes(st);
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() =>
                          toggleItemInList(
                            enrollmentStatuses,
                            st,
                            setEnrollmentStatuses
                          )
                        }
                        className={`px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                          checked
                            ? 'bg-blue-50 border-blue-300 text-blue-800'
                            : 'bg-surface border-border text-text-secondary hover:bg-surface-subtle'
                        }`}
                      >
                        <span
                          className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                            checked
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'border-border-strong bg-surface'
                          }`}
                        >
                          {checked && <Check className="w-2.5 h-2.5" />}
                        </span>
                        <span>{st}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* LUỒNG 4: STUDY_REPORT */}
          {flowType === 'STUDY_REPORT' && (
            <div className="space-y-3">
              {programType === 'JLPT' && (
                <div className="rounded-xl bg-teal-50/90 border border-teal-200 px-3.5 py-2.5 flex items-start gap-2.5 text-teal-900">
                  <Info className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
                  <div className="text-[11px] leading-relaxed">
                    Báo cáo học tập JLPT đọc từ sheet <strong>Chuyên cần HV</strong> và tự động khớp hàng loạt học viên theo cặp <strong>(Mã lớp cột A + Họ và tên cột B)</strong>. Để trống thông tin học viên mục tiêu nếu muốn đồng bộ toàn bộ danh sách trong sheet.
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-text-secondary mb-1">
                    Mã học viên (Tùy chọn)
                  </label>
                  <Input
                    value={targetStudentExternalId}
                    onChange={(e) => setTargetStudentExternalId(e.target.value)}
                    placeholder={programType === 'JLPT' ? 'Để trống nếu đồng bộ cả lớp' : 'VD: 427901798'}
                  />
                  <span className="text-[10px] text-text-muted">
                    {programType === 'JLPT'
                      ? 'Để trống để khớp hàng loạt theo Mã lớp + Họ và tên'
                      : 'Kaiwa tự đọc được từ dòng 5 của sheet hoặc gắn cứng tại đây'}
                  </span>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-text-secondary mb-1">
                    Tên học viên
                  </label>
                  <Input
                    value={targetStudentName}
                    onChange={(e) => setTargetStudentName(e.target.value)}
                    placeholder={programType === 'JLPT' ? 'Tùy chọn lọc 1 học viên' : 'VD: Đỗ Phú Sĩ'}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-text-secondary mb-1">
                    Mã lớp
                  </label>
                  <Input
                    value={targetClassCode}
                    onChange={(e) => setTargetClassCode(e.target.value)}
                    placeholder={programType === 'JLPT' ? 'VD: N3_2601 (hoặc để trống)' : 'VD: SKAI31030JP'}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
          </div>
        </details>}
      </div>
    </Modal>
  );
};
