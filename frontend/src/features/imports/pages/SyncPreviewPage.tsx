import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PageContainer } from '../../../components/common/PageContainer';
import { Button } from '../../../components/ui/Button';
import { Badge } from '../../../components/ui/Badge';
import { useToast } from '../../../components/ui/Toast';
import { importsApi } from '../api/imports.api';
import { getSyncSourceTabs } from '../utils/sync-source-tabs';
import {
  SyncFilterConfig,
  SyncFlowType,
  SyncPreviewResponse,
  SyncPreviewRowClassification,
  SyncPreviewRowItem,
} from '../types/imports.types';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileSpreadsheet,
  Filter,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react';

type PreviewTabFilter =
  | 'ALL'
  | 'CREATE'
  | 'UPDATE'
  | 'CONFLICT'
  | 'INVALID';

const FLOW_LABELS: Record<SyncFlowType, { label: string; colorClass: string }> = {
  JLPT_CARE: { label: 'Nội dung chăm sóc JLPT', colorClass: 'bg-violet-100 text-violet-800 border-violet-200' },
  STUDENT_MASTER: {
    label: 'Học viên tổng',
    colorClass: 'bg-violet-100 text-violet-800 border-violet-200',
  },
  CSKH_ATTENDANCE: {
    label: 'Điểm danh CVHT',
    colorClass: 'bg-blue-100 text-blue-800 border-blue-200',
  },
  TEACHER_ATTENDANCE: {
    label: 'Điểm danh GV',
    colorClass: 'bg-amber-100 text-amber-800 border-amber-200',
  },
  STUDY_REPORT: {
    label: 'Báo cáo học tập',
    colorClass: 'bg-teal-100 text-teal-800 border-teal-200',
  },
  JLPT_LEARNING_LOG: {
    label: 'Điểm danh GV',
    colorClass: 'bg-amber-100 text-amber-800 border-amber-200',
  },
};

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

const formatDiffVal = (val: unknown): string => {
  if (val === null || val === undefined || val === '') return '(Trống)';
  if (typeof val === 'object') return JSON.stringify(val);
  const statuses: Record<string, string> = { ATTENDED: '1', ABSENT_APPROVED_A: 'A', LEAVE_B: 'B', ABSENT_UNAPPROVED_C: 'C', TEACHER_ABSENT_D: 'D', TECH_ERROR_E: 'E' };
  return statuses[String(val)] || String(val);
};

export const SyncPreviewPage: React.FC = () => {
  const { code = 'JLPT' } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const toast = useToast();

  const [previewData, setPreviewData] = useState<SyncPreviewResponse | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [committing, setCommitting] = useState(false);

  // Quick Filter adjustments right on Preview header
  const [syncYear, setSyncYear] = useState<number>(2026);
  const [selectedMonths, setSelectedMonths] = useState<number[]>(ALL_MONTHS);
  const [enrollmentStatuses, setEnrollmentStatuses] = useState<string[]>([
    'Đang học',
    'Chờ lớp',
    'Bảo lưu',
    'Tạm nghỉ',
    'Sắp học',
  ]);
  const [showQuickFilterEditor, setShowQuickFilterEditor] = useState(false);

  // KPI Tab & Search
  const [activeTab, setActiveTab] = useState<PreviewTabFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Selected row keys for commit
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());

  const runPreviewAnalysis = useCallback(
    async (customFilter?: {
      year?: number | null;
      filterConfig?: SyncFilterConfig;
    }) => {
      try {
        setLoading(true);
        setError(null);
        setPreviewData(null);
        setSelectedKeys(new Set());
        const response = await importsApi.previewSheetSyncConfig(code, {
          ...(customFilter?.year !== undefined ? { sync_year: customFilter.year } : {}),
          ...(customFilter?.filterConfig ? { filter_config: customFilter.filterConfig } : {}),
        });
        if (!response?.previewToken || !Array.isArray(response.items)) throw new Error('Phản hồi preview không hợp lệ');

        setPreviewData(response);
        if (response.appliedFilter?.syncYear) {
          setSyncYear(response.appliedFilter.syncYear);
        }
        if (response.appliedFilter?.filterConfig?.months?.length) {
          setSelectedMonths(response.appliedFilter.filterConfig.months);
        }
        if (response.appliedFilter?.filterConfig?.enrollmentStatuses?.length) {
          setEnrollmentStatuses(
            response.appliedFilter.filterConfig.enrollmentStatuses
          );
        }

        // Default select all CREATE and UPDATE rows, unselect INVALID
        const initialSelected = new Set<string>();
        response.items.forEach((item) => {
          if (item.classification !== 'INVALID' && item.defaultSelected) {
            initialSelected.add(item.itemKey);
          }
        });
        setSelectedKeys(initialSelected);
      } catch (err: any) {
        setError(err.response?.data?.error?.message || err.message || 'Không thể phân tích nguồn đồng bộ');
      } finally {
        setLoading(false);
      }
    },
    [code]
  );

  useEffect(() => {
    runPreviewAnalysis();
  }, [runPreviewAnalysis]);

  const handleReAnalyze = () => {
    const flowType = previewData?.config?.flow_type || 'STUDENT_MASTER';
    const nextFilter: SyncFilterConfig = {
      ...(previewData?.appliedFilter?.filterConfig || {}),
      enrollmentStatuses,
    };
    if (
      flowType === 'CSKH_ATTENDANCE' ||
      (flowType === 'TEACHER_ATTENDANCE' || flowType === 'JLPT_LEARNING_LOG')
    ) {
      nextFilter.months = selectedMonths;
    }
    runPreviewAnalysis({
      year:
        flowType === 'CSKH_ATTENDANCE' || (flowType === 'TEACHER_ATTENDANCE' || flowType === 'JLPT_LEARNING_LOG')
          ? syncYear
          : null,
      filterConfig: nextFilter,
    });
    toast.info('Đang phân tích lại dữ liệu với bộ lọc mới...');
  };

  const filteredItems = useMemo(() => {
    if (!previewData) return [];
    return previewData.items.filter((item) => {
      if (activeTab !== 'ALL' && item.classification !== activeTab) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchId = (item.externalId || '').toLowerCase().includes(q);
        const matchName = (item.fullName || item.studentName || '')
          .toLowerCase()
          .includes(q);
        const matchClass = (item.classCode || '').toLowerCase().includes(q);
        if (!matchId && !matchName && !matchClass) return false;
      }
      return true;
    });
  }, [previewData, activeTab, searchQuery]);

  const selectableValidKeys = useMemo(() => {
    if (!previewData) return [];
    return previewData.items
      .filter((i) => i.classification !== 'INVALID')
      .map((i) => i.itemKey);
  }, [previewData]);

  const handleSelectAllValid = () => {
    setSelectedKeys(new Set(selectableValidKeys));
  };

  const handleDeselectAll = () => {
    setSelectedKeys(new Set());
  };

  const toggleRowKey = (item: SyncPreviewRowItem) => {
    if (item.classification === 'INVALID') return;
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(item.itemKey)) {
        next.delete(item.itemKey);
      } else {
        next.add(item.itemKey);
      }
      return next;
    });
  };

  const handleCommit = async () => {
    if (!previewData) return;
    if (selectedKeys.size === 0) {
      toast.error('Vui lòng tích chọn ít nhất 1 mục hợp lệ để cập nhật vào hệ thống');
      return;
    }

    try {
      setCommitting(true);
      const commitRes = await importsApi.commitSheetSyncPreview(code, {
        previewToken: previewData.previewToken,
        selectedItemKeys: Array.from(selectedKeys),
        sync_year: previewData.appliedFilter?.syncYear,
        filter_config: previewData.appliedFilter?.filterConfig,
      });
      if (!commitRes?.runId) throw new Error('Máy chủ chưa trả lịch sử đồng bộ; hãy kiểm tra trước khi thử lại');
      toast.success(`Đã xử lý đồng bộ: ${commitRes.appliedCount} mục cập nhật. Xem lịch sử để kiểm tra mục chờ duyệt/bỏ qua.`);
      navigate(`/data-sync/history/${commitRes.runId}?code=${encodeURIComponent(code)}`);
    } catch (err: any) {
      toast.error(
        err.response?.data?.error?.message ||
          err.response?.data?.message || err.message ||
          'Không thể lưu dữ liệu đồng bộ'
      );
    } finally {
      setCommitting(false);
    }
  };

  const renderClassificationBadge = (cls: SyncPreviewRowClassification) => {
    switch (cls) {
      case 'CREATE':
        return (
          <Badge variant="success" dot>
            Thêm mới
          </Badge>
        );
      case 'UPDATE':
        return (
          <Badge variant="info" dot>
            Cập nhật
          </Badge>
        );
      case 'CONFLICT':
        return (
          <Badge variant="warning" dot>
            Cảnh báo / Xung đột
          </Badge>
        );
      case 'INVALID':
        return (
          <Badge variant="danger" dot>
            Lỗi Validate (Chặn lưu)
          </Badge>
        );
      default:
        return <Badge variant="neutral">Không đổi</Badge>;
    }
  };

  if (error) return (
    <PageContainer>
      <div role="alert" className="bg-surface border border-border rounded-xl p-6 space-y-4">
        <h1 className="text-xl font-bold text-text-primary">Không thể xem trước đồng bộ</h1>
        <p className="text-text-secondary">{error}</p>
        <Button id="sync-preview-retry" onClick={() => runPreviewAnalysis()}>Thử lại</Button>
        <Button variant="outline" onClick={() => navigate('/data-sync')}>Quay lại</Button>
      </div>
    </PageContainer>
  );
  if (loading || !previewData) {
    return (
      <PageContainer>
        <div className="bg-surface rounded-2xl border border-border p-16 flex flex-col items-center justify-center text-center space-y-3">
          <RefreshCw className="w-8 h-8 text-blue-600 animate-spin" />
          <div className="text-sm font-bold text-text-primary">
            Đang phân tích dữ liệu nguồn &amp; kiểm tra Validate ({code})...
          </div>
          <p className="text-xs text-text-muted max-w-md">
            Hệ thống đang đối chiếu từng dòng trên Sheet với cơ sở dữ liệu hiện
            tại để hiển thị chi tiết Trước → Sau trước khi bạn xác nhận lưu.
          </p>
        </div>
      </PageContainer>
    );
  }

  const cfg = previewData.config;
  const flowType: SyncFlowType = cfg.flow_type || 'STUDENT_MASTER';
  const flowMeta = FLOW_LABELS[flowType] || FLOW_LABELS.STUDENT_MASTER;
  const sum = previewData.summary;
  const hasBlockingSourceError = flowType === 'JLPT_LEARNING_LOG' && previewData.items.some(
    (item) => item.classification === 'INVALID' && item.sourceContext?.blocking === true
  );
  const isCompactFilterMode =
    flowType === 'STUDY_REPORT' ||
    flowType === 'JLPT_CARE' ||
    cfg.code === 'KAIWA_CARE' ||
    (cfg.sheet_name || '').trim() === '1.Chăm sóc';

  return (
    <PageContainer>
      <div className="space-y-5 pb-24">
        {/* 1. Top Breadcrumb & Header */}
        <div className="bg-surface rounded-2xl border border-border/90 p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => navigate('/data-sync')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-text-secondary hover:text-blue-600 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Quay lại Danh sách nguồn đồng bộ</span>
              </button>

              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-xl font-bold text-text-primary">
                  Xem trước khi đồng bộ: {cfg.name}
                </h1>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${flowMeta.colorClass}`}
                >
                  {flowMeta.label}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-md text-xs font-bold ${
                    cfg.program_type === 'JLPT'
                      ? 'bg-violet-100 text-violet-700'
                      : 'bg-teal-100 text-teal-700'
                  }`}
                >
                  {cfg.program_type}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs text-text-muted">
                <span className="inline-flex items-center gap-1 font-medium text-text-secondary">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                  Tab đọc:{' '}
                  {flowType === 'JLPT_LEARNING_LOG' ? (
                    <strong>{getSyncSourceTabs({ flowType, programType: cfg.program_type, syncYear }).join(' · ')}</strong>
                  ) : (
                    <><strong>{cfg.sheet_name}</strong> (Tiêu đề dòng {cfg.header_row || 2})</>
                  )}
                </span>
                <span>·</span>
                <span>
                  Bộ lọc đang áp dụng:{' '}
                  {flowType === 'JLPT_CARE' ? (
                    <strong className="text-text-primary">Cập nhật chăm sóc Y–AZ cho ghi danh JLPT đã có</strong>
                  ) : cfg.code === 'KAIWA_CARE' ||
                  (cfg.sheet_name || '').trim() === '1.Chăm sóc' ? (
                    <strong className="text-text-primary">
                      Cập nhật Chăm sóc AI..BH theo ID HV khớp
                    </strong>
                  ) : flowType === 'STUDENT_MASTER' ? (
                    <strong className="text-text-primary">
                      Trạng thái ({enrollmentStatuses.join(', ') || 'Tất cả'})
                    </strong>
                  ) : flowType === 'CSKH_ATTENDANCE' ||
                    (flowType === 'TEACHER_ATTENDANCE' || flowType === 'JLPT_LEARNING_LOG') ? (
                    <strong className="text-text-primary">
                      Năm {syncYear} •{' '}
                      {selectedMonths.length === 12
                        ? 'Tất cả 12 tháng'
                        : `Tháng ${selectedMonths.join(', ')}`}
                    </strong>
                  ) : (
                    <strong className="text-text-primary">
                      {cfg.program_type === 'JLPT' &&
                      !cfg.target_student_external_id
                        ? `Khớp hàng loạt Lớp + Tên (${cfg.target_class_code || 'Tất cả lớp'})`
                        : `HV: ${cfg.target_student_external_id || 'Tự động'} • Lớp: ${cfg.target_class_code || 'Tất cả'}`}
                    </strong>
                  )}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {!isCompactFilterMode && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowQuickFilterEditor((prev) => !prev)}
                  leftIcon={<Filter className="w-3.5 h-3.5 text-blue-600" />}
                >
                  {showQuickFilterEditor
                    ? 'Ẩn bộ lọc nhanh'
                    : 'Chỉnh nhanh bộ lọc'}
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={handleReAnalyze}
                leftIcon={<RefreshCw className="w-3.5 h-3.5 text-blue-600" />}
              >
                Phân tích lại
              </Button>
            </div>
          </div>

          {/* Quick Filter Bar right on Preview Page */}
          {!isCompactFilterMode && showQuickFilterEditor && (
            <div className="pt-3 border-t border-border bg-surface-subtle/70 rounded-xl p-3.5 space-y-3 text-xs">
              {(flowType === 'CSKH_ATTENDANCE' ||
                (flowType === 'TEACHER_ATTENDANCE' || flowType === 'JLPT_LEARNING_LOG')) && (
                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-text-secondary">Năm:</span>
                    <select
                      value={syncYear}
                      onChange={(e) => setSyncYear(Number(e.target.value))}
                      className="h-8 rounded-lg border border-border bg-surface px-2.5 font-bold text-text-primary"
                    >
                      {[2024, 2025, 2026, 2027].map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-text-secondary mr-1">Tháng:</span>
                    {ALL_MONTHS.map((m) => {
                      const active = selectedMonths.includes(m);
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() =>
                            setSelectedMonths((prev) =>
                              prev.includes(m)
                                ? prev.filter((x) => x !== m)
                                : [...prev, m]
                            )
                          }
                          className={`px-2 py-1 rounded-md border text-[11px] font-bold cursor-pointer ${
                            active
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-surface border-border text-text-secondary'
                          }`}
                        >
                          T{m}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-text-secondary mr-1">
                    Trạng thái học:
                  </span>
                  {ENROLLMENT_STATUS_OPTIONS.map((st) => {
                    const active = enrollmentStatuses.includes(st);
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() =>
                          setEnrollmentStatuses((prev) =>
                            prev.includes(st)
                              ? prev.filter((x) => x !== st)
                              : [...prev, st]
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                          active
                            ? 'bg-blue-50 border-blue-300 text-blue-800'
                            : 'bg-surface border-border text-text-secondary'
                        }`}
                      >
                        {st}
                      </button>
                    );
                  })}
                </div>

                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleReAnalyze}
                  leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                >
                  Áp dụng &amp; Phân tích lại
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* 2. System Warnings Banner */}
        {previewData.warnings && previewData.warnings.length > 0 && (
          <div className="bg-amber-50/90 border border-amber-200 rounded-2xl px-4 py-3 space-y-1.5">
            {previewData.warnings.map((w, idx) => (
              <div
                key={idx}
                className="flex items-start gap-2 text-xs text-amber-900 font-medium"
              >
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}

        {/* 3. 5 KPI Filter Cards */}
        <div className="space-y-2">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <button
              type="button"
              onClick={() => setActiveTab('ALL')}
              className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                activeTab === 'ALL'
                  ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                  : 'bg-surface text-text-primary border-border hover:bg-surface-subtle'
              }`}
            >
              <div
                className={`text-[11px] font-semibold ${
                  activeTab === 'ALL' ? 'text-slate-300' : 'text-text-muted'
                }`}
              >
                Tất cả phát hiện
              </div>
              <div className="text-xl font-extrabold mt-1">
                {previewData.items.length}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('CREATE')}
              className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                activeTab === 'CREATE'
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                  : 'bg-emerald-50/60 text-emerald-900 border-emerald-200 hover:bg-emerald-50'
              }`}
            >
              <div
                className={`text-[11px] font-semibold ${
                  activeTab === 'CREATE'
                    ? 'text-emerald-100'
                    : 'text-emerald-700'
                }`}
              >
                Thêm mới
              </div>
              <div className="text-xl font-extrabold mt-1">
                +{sum.createCount}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('UPDATE')}
              className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                activeTab === 'UPDATE'
                  ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                  : 'bg-blue-50/60 text-blue-900 border-blue-200 hover:bg-blue-50'
              }`}
            >
              <div
                className={`text-[11px] font-semibold ${
                  activeTab === 'UPDATE' ? 'text-blue-100' : 'text-blue-700'
                }`}
              >
                Cập nhật
              </div>
              <div className="text-xl font-extrabold mt-1">
                ~{sum.updateCount}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('CONFLICT')}
              className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                activeTab === 'CONFLICT'
                  ? 'bg-amber-500 text-white border-amber-500 shadow-sm'
                  : 'bg-amber-50/60 text-amber-900 border-amber-200 hover:bg-amber-50'
              }`}
            >
              <div
                className={`text-[11px] font-semibold ${
                  activeTab === 'CONFLICT' ? 'text-amber-100' : 'text-amber-700'
                }`}
              >
                Cảnh báo / Xung đột
              </div>
              <div className="text-xl font-extrabold mt-1">
                {sum.conflictCount}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('INVALID')}
              className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                activeTab === 'INVALID'
                  ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                  : 'bg-rose-50/60 text-rose-900 border-rose-200 hover:bg-rose-50'
              }`}
            >
              <div
                className={`text-[11px] font-semibold ${
                  activeTab === 'INVALID' ? 'text-rose-100' : 'text-rose-700'
                }`}
              >
                Lỗi Validate - Chặn lưu
              </div>
              <div className="text-xl font-extrabold mt-1">
                {sum.invalidCount}
              </div>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted px-1">
            <div>
              Tổng số dòng đã quét:{' '}
              <strong className="text-text-primary">{sum.totalRowsScanned}</strong>{' '}
              • Không thay đổi:{' '}
              <strong className="text-text-secondary">{sum.unchangedCount}</strong> •{' '}
              Đã lọc bỏ theo cấu hình:{' '}
              <strong className="text-text-secondary">{sum.filteredOutCount}</strong>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSelectAllValid}
                className="text-blue-600 font-semibold hover:underline cursor-pointer"
              >
                Chọn tất cả dòng hợp lệ ({selectableValidKeys.length})
              </button>
              <span className="text-slate-300">|</span>
              <button
                type="button"
                onClick={handleDeselectAll}
                className="text-text-secondary font-semibold hover:underline cursor-pointer"
              >
                Bỏ chọn tất cả
              </button>
            </div>
          </div>
        </div>

        {/* 4. Search & Table of Changes */}
        <div className="bg-surface rounded-2xl border border-border/90 shadow-xs overflow-hidden">
          <div className="p-3.5 border-b border-border flex flex-wrap items-center justify-between gap-3 bg-surface-subtle/50">
            <div className="relative w-72 max-w-full">
              <Search className="w-3.5 h-3.5 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo Mã HV, Họ tên, Mã lớp..."
                className="w-full h-8 rounded-lg border border-border bg-surface pl-8 pr-3 text-xs text-text-primary focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="text-xs text-text-secondary">
              Đã tích chọn:{' '}
              <strong className="text-blue-600 font-bold">
                {selectedKeys.size}
              </strong>{' '}
              mục để cập nhật vào hệ thống
            </div>
          </div>

          <div className="overflow-x-auto">
            <table data-table="native" className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border bg-surface-subtle/80 text-[11px] font-semibold text-text-muted uppercase tracking-wider">
                  <th scope="col" className="py-3 pl-4 pr-2 w-10">
                    <input
                      type="checkbox"
                      checked={
                        selectableValidKeys.length > 0 &&
                        selectedKeys.size === selectableValidKeys.length
                      }
                      onChange={(e) =>
                        e.target.checked
                          ? handleSelectAllValid()
                          : handleDeselectAll()
                      }
                      className="rounded border-border-strong text-blue-600 focus:ring-blue-500 cursor-pointer"
                    />
                  </th>
                  <th scope="col" className="py-3 px-3 w-20">Dòng</th>
                  <th scope="col" className="py-3 px-3 w-32">Mã lớp</th>
                  <th scope="col" className="py-3 px-3 w-36">Mã HV</th>
                  <th scope="col" className="py-3 px-3 w-48">Họ và tên</th>
                  <th scope="col" className="py-3 px-3 w-40">Phân loại</th>
                  <th scope="col" className="py-3 pl-3 pr-4">
                    Chi tiết thay đổi (Trước → Sau) &amp; Cảnh báo Validate
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.length === 0 ? (
                  <tr>
                    <td data-align="center" colSpan={7} className="py-12 text-center text-text-muted">
                      Không có dòng dữ liệu nào trong phân loại này.
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((item) => {
                    const isInvalid = item.classification === 'INVALID';
                    const isChecked = selectedKeys.has(item.itemKey);
                    const displayStudentName =
                      item.fullName || item.studentName || '—';

                    return (
                      <tr
                        key={item.itemKey}
                        className={`transition-colors ${
                          isInvalid
                            ? 'bg-rose-50/30'
                            : isChecked
                            ? 'bg-blue-50/20 hover:bg-blue-50/40'
                            : 'hover:bg-surface-subtle/70'
                        }`}
                      >
                        <td data-align="center" data-wrap="nowrap" className="py-3.5 pl-4 pr-2 align-top">
                          <input
                            type="checkbox"
                            disabled={isInvalid}
                            checked={isChecked}
                            onChange={() => toggleRowKey(item)}
                            className="rounded border-border-strong text-blue-600 focus:ring-blue-500 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer mt-0.5"
                          />
                        </td>
                        <td data-align="center" data-wrap="nowrap" className="py-3.5 px-3 align-top font-mono font-semibold text-text-secondary">
                          #{item.rowNumber}
                        </td>
                        <td data-align="center" data-wrap="nowrap" className="py-3.5 px-3 align-top">
                          {item.classCode ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200 font-mono font-bold text-[11px]">
                              {item.classCode}
                            </span>
                          ) : (
                            <span className="text-text-muted">—</span>
                          )}
                        </td>
                        <td data-align="center" data-wrap="nowrap" className="py-3.5 px-3 align-top">
                          <div className="font-mono font-bold text-text-primary">
                            {item.externalId || '—'}
                          </div>
                          {item.packageCode && (
                            <div className="text-[11px] text-text-muted mt-0.5 font-mono">
                              {item.packageCode}
                            </div>
                          )}
                        </td>
                        <td data-align="left" data-wrap="normal" className="py-3.5 px-3 align-top">
                          <div className="font-bold text-text-primary">
                            {displayStudentName}
                          </div>
                          {item.sourceContext && <div className="text-xs text-text-secondary mt-1 space-y-1">
                            <p>Buổi {String(item.sourceContext.session_number)} ({String(item.sourceContext.source_header)}) · {String(item.sourceContext.date)} · {String(item.sourceContext.start_time)}–{String(item.sourceContext.end_time || '')}</p>
                            <p className="text-text-muted">{String(item.sourceContext.sheet)} · dòng {String(item.sourceContext.row)} · cột {String(item.sourceContext.column)} · Lịch {String(item.sourceContext.schedule_address)}</p>
                            <p>{String(item.sourceContext.conversion)}</p>
                          </div>}
                          {(item.sourceStatus || item.enrollmentStatus) && (
                            <div className="text-[11px] text-text-muted mt-0.5">
                              {[item.sourceStatus, item.enrollmentStatus]
                                .filter(Boolean)
                                .join(' • ')}
                            </div>
                          )}
                        </td>
                        <td data-align="center" data-wrap="nowrap" className="py-3.5 px-3 align-top">
                          {renderClassificationBadge(item.classification)}
                        </td>
                        <td data-align="left" data-wrap="normal" className="py-3.5 pl-3 pr-4 align-top space-y-2">
                          {item.fieldDiffs && item.fieldDiffs.length > 0 && (
                            <div className="space-y-1.5">
                              {item.fieldDiffs.map((diff, dIdx) => (
                                <div
                                  key={dIdx}
                                  className="flex flex-wrap items-center gap-1.5 text-xs leading-relaxed"
                                >
                                  <span className="font-semibold text-text-secondary">
                                    [{diff.fieldLabel || diff.field}]:
                                  </span>
                                  {item.classification !== 'CREATE' && (
                                    <>
                                      <span className="line-through text-red-600 bg-red-50 px-1.5 py-0.5 rounded">
                                        {formatDiffVal(diff.before)}
                                      </span>
                                      <span className="text-text-muted">→</span>
                                    </>
                                  )}
                                  <span className="text-emerald-700 bg-emerald-50 font-semibold px-1.5 py-0.5 rounded">
                                    {formatDiffVal(diff.after)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                          {item.warnings &&
                            item.warnings.map((w, wIdx) => (
                              <div
                                key={wIdx}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium"
                              >
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                <span>{w}</span>
                              </div>
                            ))}

                          {item.errors &&
                            item.errors.map((errText, eIdx) => (
                              <div
                                key={eIdx}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-semibold"
                              >
                                <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                                <span>{errText}</span>
                              </div>
                            ))}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* 5. Sticky Action Bar Footer */}
        <div className="fixed bottom-0 left-0 right-0 z-30 bg-surface/95 backdrop-blur border-t border-border px-6 py-3.5 shadow-lg">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate('/data-sync')}
              leftIcon={<ArrowLeft className="w-4 h-4" />}
            >
              Quay lại danh sách
            </Button>

            <div className="flex items-center gap-3">
              <span className="text-xs text-text-secondary hidden sm:inline">
                Sẵn sàng cập nhật{' '}
                <strong className="text-text-primary">{selectedKeys.size}</strong>{' '}
                {hasBlockingSourceError ? 'Nguồn NKHT có lỗi cấu trúc/định danh; cần sửa và phân tích lại trước khi lưu.' : `mục hợp lệ (đã chặn ${sum.invalidCount} mục lỗi Validate)`}
              </span>
              <Button
                variant="primary"
                size="md"
                isLoading={committing}
                disabled={selectedKeys.size === 0 || hasBlockingSourceError}
                onClick={handleCommit}
                leftIcon={<CheckCircle2 className="w-4 h-4" />}
              >
                Đồng ý &amp; Cập nhật vào hệ thống ({selectedKeys.size} mục đã
                chọn)
              </Button>
            </div>
          </div>
        </div>
      </div>
    </PageContainer>
  );
};
