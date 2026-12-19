import { BoundedFilterField } from '../../../components/common/FilterRangeField';
import { EditIcon } from '../../../components/ui/EditIcon';
import { normalizeProgramFilter, type ProgramFilter } from '../../../lib/program-filter';
import { getLearningStatusOptions, normalizeJlptActiveState, normalizeLearningStatus } from '../../../lib/learning-status-filter';
import React, { useEffect, useState, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { studentsApi, StudentsListMeta } from '../api/students.api';
import { findStudyReportEnrollment } from '../utils/study-report-enrollment';
import { careApi } from '../../care/api/care.api';
import { Student, CreateStudentDTO, ProgramMetadata } from '../types/students.types';
import { teachersApi } from '../../teachers/api/teachers.api';
import { TeacherLookupInput } from '../../teachers/components/TeacherLookupInput';
import { Teacher } from '../../teachers/types/teachers.types';
import {
  cleanClassIdentifier,
  cleanNoteText,
  formatClassCode,
  normalizeClassModel,
  CLASS_MODEL_BADGE_STYLES,
  resolveEffectiveEnrollmentStatus,
  formatScheduleTimeDisplay,
} from '../../classes/types/classes.types';
import { CareSelectCell } from '../components/CareSelectCell';
import { ReassignCsModal } from '../components/ReassignCsModal';
import { PageContainer } from '../../../components/common/PageContainer';
import { PageHeader } from '../../../components/common/PageHeader';
import { FilterBar, ActiveFilterChip } from '../../../components/common/FilterBar';
import { AdvancedFilterDrawer } from '../../../components/common/AdvancedFilterDrawer';
import { DataTable, Column } from '../../../components/common/DataTable';
import { Button } from '../../../components/ui/Button';
import { Textarea } from '../../../components/ui/Textarea';
import { Input } from '../../../components/ui/Input';
import { Badge } from '../../../components/ui/Badge';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { HorizontalTabs } from '../../../components/ui/HorizontalTabs';
import { useAuth } from '../../../contexts/AuthContext';
import { isCtvOnly } from '../../../lib/role-home';
import { useColumnVisibility } from '../../preferences/hooks/useColumnVisibility';
import { ColumnVisibilityDropdown } from '../../preferences/components/ColumnVisibilityDropdown';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';
import { useQuery, invalidateQueries } from '../../../hooks/useQuery';
import {
  Plus,
  Search,
  AlertTriangle,
  UserCheck,
  Eye,
  Users,
  FileText,
  ExternalLink,
  PlusCircle,
  MessageSquare,
  PhoneCall,
  Flame,
  CheckCircle2,
  BookOpen,
  Calendar,
  Clock,
  ChevronLeft,
  ChevronRight,
  ArrowRightLeft,
  Lock,
  Trash2,
  SlidersHorizontal,
} from 'lucide-react';

const GENDER_LABELS: Record<string, string> = {
  MALE: 'Nam',
  FEMALE: 'Nữ',
  OTHER: 'Khác',
};

const CARE_MILESTONES: Record<ProgramFilter, number[]> = {
  KAIWA: [1, 3, 10, 15, 20, 25, 29, 30, 35, 45, 55, 59, 60, 89, 90],
  JLPT: [1, 15, 25, 30, 35, 40],
};

function getExamStatuses(metadata?: ProgramMetadata | null) {
  if (metadata && metadata.exam_status === undefined && metadata.exam_status_final !== undefined) {
    return { exam_status: metadata.exam_result ?? null, exam_result: metadata.exam_status_final ?? null };
  }
  return { exam_status: metadata?.exam_status ?? null, exam_result: metadata?.exam_result ?? null };
}

type StudentExtendedFilterState = {
  packageName: string;
  courseCode: string;
  teacherName: string;
  teacherCode: string;
  className: string;
  classCode: string;
  schedulePattern: string;
  startTime: string;
  startDateFrom: string;
  startDateTo: string;
  endDateFrom: string;
  endDateTo: string;
  totalSessionsMin: string;
  totalSessionsMax: string;
  remainingSessionsMin: string;
  remainingSessionsMax: string;
  hasClass: '' | 'true' | 'false';
  hasTeacher: '' | 'true' | 'false';
  birthYearMin: string;
  birthYearMax: string;
  occupation: string;
};

const EMPTY_STUDENT_EXTENDED_FILTERS: StudentExtendedFilterState = {
  packageName: '',
  courseCode: '',
  teacherName: '',
  teacherCode: '',
  className: '',
  classCode: '',
  schedulePattern: '',
  startTime: '',
  startDateFrom: '',
  startDateTo: '',
  endDateFrom: '',
  endDateTo: '',
  totalSessionsMin: '',
  totalSessionsMax: '',
  remainingSessionsMin: '',
  remainingSessionsMax: '',
  hasClass: '',
  hasTeacher: '',
  birthYearMin: '',
  birthYearMax: '',
  occupation: '',
};

const pickExtendedFilters = (state: StudentExtendedFilterState): StudentExtendedFilterState => ({
  packageName: state.packageName,
  courseCode: state.courseCode,
  teacherName: state.teacherName,
  teacherCode: state.teacherCode,
  className: state.className,
  classCode: state.classCode,
  schedulePattern: state.schedulePattern,
  startTime: state.startTime,
  startDateFrom: state.startDateFrom,
  startDateTo: state.startDateTo,
  endDateFrom: state.endDateFrom,
  endDateTo: state.endDateTo,
  totalSessionsMin: state.totalSessionsMin,
  totalSessionsMax: state.totalSessionsMax,
  remainingSessionsMin: state.remainingSessionsMin,
  remainingSessionsMax: state.remainingSessionsMax,
  hasClass: state.hasClass,
  hasTeacher: state.hasTeacher,
  birthYearMin: state.birthYearMin,
  birthYearMax: state.birthYearMax,
  occupation: state.occupation,
});

const countExtendedFilterGroups = (state: StudentExtendedFilterState): number =>
  (state.packageName ? 1 : 0) +
  (state.courseCode ? 1 : 0) +
  (state.teacherName ? 1 : 0) +
  (state.teacherCode ? 1 : 0) +
  (state.className ? 1 : 0) +
  (state.classCode ? 1 : 0) +
  (state.schedulePattern ? 1 : 0) +
  (state.startTime ? 1 : 0) +
  (state.startDateFrom || state.startDateTo ? 1 : 0) +
  (state.endDateFrom || state.endDateTo ? 1 : 0) +
  (state.totalSessionsMin || state.totalSessionsMax ? 1 : 0) +
  (state.remainingSessionsMin || state.remainingSessionsMax ? 1 : 0) +
  (state.hasClass ? 1 : 0) +
  (state.hasTeacher ? 1 : 0) +
  (state.birthYearMin || state.birthYearMax ? 1 : 0) +
  (state.occupation ? 1 : 0);

const optionalNumber = (value: string): number | undefined =>
  value.trim() === '' ? undefined : Number(value);

const ENROLLMENT_STATUS_LABELS: Record<
  string,
  { label: string; variant: 'info' | 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  WAITING_CLASS: { label: 'Chờ lớp', variant: 'warning' },
  STUDYING: { label: 'Đang học', variant: 'success' },
  PAUSED: { label: 'Bảo lưu', variant: 'warning' },
  FINISHED: { label: 'Kết thúc', variant: 'neutral' },
  UPCOMING: { label: 'Sắp học', variant: 'info' },
  NOT_STARTED: { label: 'Chưa học', variant: 'neutral' },
  CANCELLED: { label: 'Đã hủy', variant: 'danger' },
};

const isAttendedCountable = (a: any): boolean => {
  if (!a || a.deleted_at) return false;
  return (
    (a.reconciliation_state === 'RESOLVED' && a.status === 'ATTENDED') ||
    (a.reconciliation_state === 'MATCHED' &&
      (a.status === 'ATTENDED' || a.cs_status === 'ATTENDED' || a.teacher_status === 'ATTENDED')) ||
    (!a.reconciliation_state && a.status === 'ATTENDED')
  );
};

// Component chỉnh sửa văn bản trực tiếp trong ô (Inline Edit)
interface InlineEditableCellProps {
  value?: string | null;
  onSave: (newVal: string) => Promise<void>;
  placeholder?: string;
  multiline?: boolean;
  className?: string;
  isUrgent?: boolean;
  disabled?: boolean;
  fullNoteTitle?: string;
}

const InlineEditableCell: React.FC<InlineEditableCellProps> = ({
  value,
  onSave,
  placeholder = '—',
  multiline = false,
  className = '',
  isUrgent = false,
  disabled = false,
  fullNoteTitle,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(value || '');
  const [isSaving, setIsSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [hasOverflow, setHasOverflow] = useState(false);
  const [showFullNote, setShowFullNote] = useState(false);
  const [fullNoteDraft, setFullNoteDraft] = useState('');
  const notePreviewRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    setDraft(value || '');
  }, [value]);

  useEffect(() => {
    const preview = notePreviewRef.current;
    if (!fullNoteTitle || !preview) return;
    const checkOverflow = () => setHasOverflow(preview.scrollHeight > preview.clientHeight);
    checkOverflow();
    const observer = new ResizeObserver(checkOverflow);
    observer.observe(preview);
    return () => observer.disconnect();
  }, [disabled, fullNoteTitle, isEditing, value]);

  const saveValue = async (text: string) => {
    if (disabled || isSaving) return false;
    const trimmed = text.trim();
    if (trimmed === (value || '').trim()) return true;

    try {
      setIsSaving(true);
      await onSave(trimmed);
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 2000);
      return true;
    } catch {
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleCommit = async () => {
    setIsEditing(false);
    if (!(await saveValue(draft))) setDraft(value || '');
  };

  const closeFullNote = () => {
    if (!isSaving) setShowFullNote(false);
  };

  if (isEditing && !disabled) {
    if (multiline) {
      return (
        <div className="relative min-w-[190px] p-0.5">
          <textarea
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={handleCommit}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleCommit();
              } else if (e.key === 'Escape') {
                setIsEditing(false);
                setDraft(value || '');
              }
            }}
            rows={2}
            className="w-full text-xs p-1.5 bg-surface border-2 border-primary rounded-lg focus:outline-none shadow-md resize-none text-text-primary"
            placeholder={placeholder}
          />
          <div className="text-[10px] text-text-muted text-right pr-1">Enter: Lưu • Esc: Hủy</div>
        </div>
      );
    }

    return (
      <div className="min-w-[160px]">
        <input
          autoFocus
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={handleCommit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleCommit();
            } else if (e.key === 'Escape') {
              setIsEditing(false);
              setDraft(value || '');
            }
          }}
          className="w-full text-xs p-1 bg-surface border-2 border-primary rounded-lg focus:outline-none shadow-md text-text-primary"
          placeholder={placeholder}
        />
      </div>
    );
  }

  const preview = (
    <div
      onClick={disabled ? undefined : () => setIsEditing(true)}
      className={`flex min-h-[28px] items-center justify-between gap-1 rounded-lg p-1.5 ${
        disabled ? '' : 'group cursor-pointer transition-all hover:bg-blue-50/70 hover:ring-1 hover:ring-blue-300'
      } ${
        isUrgent && value ? 'bg-rose-50 text-rose-900 border border-rose-200' : ''
      } ${className}`}
      title={disabled ? (fullNoteTitle ? undefined : value ? `${value} (Chỉ xem)` : 'Chỉ xem') : 'Click để chỉnh sửa trực tiếp'}
    >
      <span
        ref={fullNoteTitle ? notePreviewRef : undefined}
        className={`text-xs ${
          fullNoteTitle ? 'line-clamp-2 min-w-0 max-w-60 whitespace-pre-wrap leading-5 [overflow-wrap:anywhere]' : 'block max-w-[200px] truncate'
        } ${
          value ? (disabled ? 'font-medium text-text-secondary' : 'font-medium text-text-primary') : 'italic text-text-muted'
        }`}
      >
        {value || (disabled ? '—' : placeholder)}
      </span>
      {disabled ? null : isSaving ? (
        <span className="text-[10px] text-primary animate-pulse shrink-0 font-bold">Lưu...</span>
      ) : justSaved ? (
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
      ) : (
        <EditIcon className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" />
      )}
    </div>
  );

  if (!fullNoteTitle) return preview;

  return (
    <>
      {preview}
      {hasOverflow && value && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-haspopup="dialog"
          aria-label={`Xem đầy đủ — ${fullNoteTitle}`}
          className="h-7 px-1.5 text-xs text-primary"
          disabled={isSaving}
          onClick={() => {
            setFullNoteDraft(value || '');
            setShowFullNote(true);
          }}
        >
          Xem đầy đủ
        </Button>
      )}
      {showFullNote && (
        <Modal
          isOpen
          onClose={closeFullNote}
          title={fullNoteTitle}
          size="lg"
          footer={!disabled && (
            <>
              <Button type="button" variant="outline" size="sm" onClick={closeFullNote} disabled={isSaving}>
                Hủy
              </Button>
              <Button
                type="button"
                size="sm"
                isLoading={isSaving}
                disabled={fullNoteDraft.trim() === (value || '').trim()}
                onClick={async () => {
                  if (await saveValue(fullNoteDraft)) setShowFullNote(false);
                }}
              >
                Lưu thay đổi
              </Button>
            </>
          )}
        >
          {disabled ? (
            <p className="whitespace-pre-wrap text-sm leading-6 text-text-primary [overflow-wrap:anywhere]">{value}</p>
          ) : (
            <Textarea
              aria-label="Nội dung trao đổi với học viên"
              value={fullNoteDraft}
              onChange={(event) => setFullNoteDraft(event.target.value)}
              disabled={isSaving}
              rows={10}
              className="max-h-[55dvh] resize-y leading-6 [overflow-wrap:anywhere]"
            />
          )}
        </Modal>
      )}
    </>
  );
};

export interface StudentsPageProps {
  mode?: 'students' | 'care_reports';
}

export const StudentsPage: React.FC<StudentsPageProps> = ({ mode }) => {
  const toast = useToast();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = Boolean(user?.roles?.includes('ADMIN'));
  const isAdminOrManage = Boolean(
    user?.roles?.some((r) => r === 'ADMIN' || r === 'MANAGE'),
  );
  const isCSOnly = Boolean(user?.roles?.includes('CS') && !isAdminOrManage);
  const isCtvReader = isCtvOnly(user?.roles);
  const canFilterByCvht = isAdminOrManage || isCtvReader;

  const [searchParams, setSearchParams] = useSearchParams();

  // Active mode: 'students' (Hồ sơ học viên) | 'care_reports' (Báo cáo học tập & chăm sóc)
  const activeTab: 'students' | 'care_reports' =
    mode ?? (searchParams.get('tab') === 'care_reports' ? 'care_reports' : 'students');

  const [configuredMilestones, setConfiguredMilestones] = useState<number[]>([]);
  const [isAddMilestoneModalOpen, setIsAddMilestoneModalOpen] = useState(false);
  const [newMilestoneInput, setNewMilestoneInput] = useState<number | ''>('');
  const [addingMilestone, setAddingMilestone] = useState(false);

  // Filter & Pagination states synced with URL
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get('search') || '');
  const debouncedSearch = useDebouncedValue(searchTerm.trim(), 300);
  const [programFilter, setProgramFilter] = useState<ProgramFilter>(() => normalizeProgramFilter(searchParams.get('program')));
  const isJlptProgram = programFilter === 'JLPT';

  // Column visibility preference (per user, per page, auto-adjusted by programFilter)
  const { visible: visibleColumns } = useColumnVisibility(
    activeTab === 'students' ? 'students.tab1' : 'students.tab2',
    programFilter,
  );

  // Helper: keep a column unless hidden by user/program filter (columns without key are always kept)
  const keepColumn = (col: Column<Student>): boolean =>
    !col.key || visibleColumns[col.key] !== false;
  const [statusFilter, setStatusFilter] = useState(() => normalizeLearningStatus(programFilter, searchParams.get('status')));
  const [modelFilter, setModelFilter] = useState(() => searchParams.get('model') || '');
  const [paymentFilter, setPaymentFilter] = useState(() => searchParams.get('payment') || '');
  const [csFilter, setCsFilter] = useState(() => searchParams.get('cs') || '');
  const [cvhtFilter, setCvhtFilter] = useState(() => searchParams.get('cvht') || '');
  const [saleFilter, setSaleFilter] = useState(() => searchParams.get('sale') || '');
  const [genderFilter, setGenderFilter] = useState(() => searchParams.get('gender') || '');
  const [extendedFilters, setExtendedFilters] = useState<StudentExtendedFilterState>(() => ({
    packageName: searchParams.get('package') || '',
    courseCode: searchParams.get('courseCode') || '',
    teacherName: searchParams.get('teacher') || '',
    teacherCode: searchParams.get('teacherCode') || '',
    className: searchParams.get('class') || '',
    classCode: searchParams.get('classCode') || '',
    schedulePattern: searchParams.get('schedule') || '',
    startTime: searchParams.get('startTime') || '',
    startDateFrom: searchParams.get('startFrom') || '',
    startDateTo: searchParams.get('startTo') || '',
    endDateFrom: searchParams.get('endFrom') || '',
    endDateTo: searchParams.get('endTo') || '',
    totalSessionsMin: searchParams.get('totalMin') || '',
    totalSessionsMax: searchParams.get('totalMax') || '',
    remainingSessionsMin: searchParams.get('remainingMin') || '',
    remainingSessionsMax: searchParams.get('remainingMax') || '',
    hasClass: (searchParams.get('hasClass') || '') as '' | 'true' | 'false',
    hasTeacher: (searchParams.get('hasTeacher') || '') as '' | 'true' | 'false',
    birthYearMin: searchParams.get('birthYearMin') || '',
    birthYearMax: searchParams.get('birthYearMax') || '',
    occupation: searchParams.get('occupation') || '',
  }));
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [advancedFilterDraft, setAdvancedFilterDraft] = useState({
    model: modelFilter,
    payment: paymentFilter,
    sale: saleFilter,
    gender: genderFilter,
    cvht: cvhtFilter,
    ...extendedFilters,
  });
  const openAdvancedStudentFilters = () => {
    setAdvancedFilterDraft({
      model: modelFilter,
      payment: paymentFilter,
      sale: saleFilter,
      gender: genderFilter,
      cvht: cvhtFilter,
      ...extendedFilters,
    });
    setShowAdvancedFilters(true);
  };
  const closeAdvancedStudentFilters = () => setShowAdvancedFilters(false);
  const applyAdvancedStudentFilters = () => {
    setModelFilter(advancedFilterDraft.model);
    setPaymentFilter(advancedFilterDraft.payment);
    setSaleFilter(advancedFilterDraft.sale);
    setGenderFilter(advancedFilterDraft.gender);
    setCvhtFilter(advancedFilterDraft.cvht);
    setExtendedFilters(pickExtendedFilters(advancedFilterDraft));
    if (advancedFilterDraft.cvht) setCsFilter('');
    setShowAdvancedFilters(false);
  };
  const clearAdvancedStudentDraft = () => {
    setAdvancedFilterDraft({
      model: '',
      payment: '',
      sale: '',
      gender: '',
      cvht: '',
      ...EMPTY_STUDENT_EXTENDED_FILTERS,
    });
  };
  const [page, setPage] = useState<number>(() => Math.max(1, Number(searchParams.get('page')) || 1));
  const [pageSize, setPageSize] = useState<number>(() => {
    const ps = Number(searchParams.get('pageSize'));
    return [25, 50, 100, 200].includes(ps) ? ps : 25;
  });
  const currentUrlFilterSignatureRef = React.useRef('');
  currentUrlFilterSignatureRef.current = JSON.stringify({
    search: searchTerm,
    program: programFilter,
    status: statusFilter,
    model: modelFilter,
    payment: paymentFilter,
    cs: csFilter,
    cvht: cvhtFilter,
    sale: saleFilter,
    gender: genderFilter,
    extended: extendedFilters,
  });
  const skipPageResetAfterUrlRestoreRef = React.useRef(false);
  const skipUrlWriteAfterRestoreRef = React.useRef(false);

  // Sync external URL changes (e.g. Back/Forward or global search link)
  useEffect(() => {
    const queryValue = (key: string) => searchParams.get(key) || '';
    const normalizedProgram = normalizeProgramFilter(queryValue('program'));
    const nextExtended: StudentExtendedFilterState = {
      packageName: queryValue('package'),
      courseCode: queryValue('courseCode'),
      teacherName: queryValue('teacher'),
      teacherCode: queryValue('teacherCode'),
      className: queryValue('class'),
      classCode: queryValue('classCode'),
      schedulePattern: queryValue('schedule'),
      startTime: queryValue('startTime'),
      startDateFrom: queryValue('startFrom'),
      startDateTo: queryValue('startTo'),
      endDateFrom: queryValue('endFrom'),
      endDateTo: queryValue('endTo'),
      totalSessionsMin: queryValue('totalMin'),
      totalSessionsMax: queryValue('totalMax'),
      remainingSessionsMin: queryValue('remainingMin'),
      remainingSessionsMax: queryValue('remainingMax'),
      hasClass: queryValue('hasClass') as '' | 'true' | 'false',
      hasTeacher: queryValue('hasTeacher') as '' | 'true' | 'false',
      birthYearMin: queryValue('birthYearMin'),
      birthYearMax: queryValue('birthYearMax'),
      occupation: queryValue('occupation'),
    };
    const nextUrlFilterSignature = JSON.stringify({
      search: queryValue('search'),
      program: normalizedProgram,
      status: normalizeLearningStatus(normalizedProgram, queryValue('status')),
      model: queryValue('model'),
      payment: queryValue('payment'),
      cs: queryValue('cs'),
      cvht: queryValue('cvht'),
      sale: queryValue('sale'),
      gender: queryValue('gender'),
      extended: nextExtended,
    });
    if (nextUrlFilterSignature !== currentUrlFilterSignatureRef.current) {
      skipPageResetAfterUrlRestoreRef.current = true;
    }
    skipUrlWriteAfterRestoreRef.current = true;

    setSearchTerm((current) => current === queryValue('search') ? current : queryValue('search'));
    setProgramFilter((current) => current === normalizedProgram ? current : normalizedProgram);
    setStatusFilter(normalizeLearningStatus(normalizedProgram, queryValue('status')));
    setModelFilter((current) => current === queryValue('model') ? current : queryValue('model'));
    setPaymentFilter((current) => current === queryValue('payment') ? current : queryValue('payment'));
    setCsFilter((current) => current === queryValue('cs') ? current : queryValue('cs'));
    setCvhtFilter((current) => current === queryValue('cvht') ? current : queryValue('cvht'));
    setSaleFilter((current) => current === queryValue('sale') ? current : queryValue('sale'));
    setGenderFilter((current) => current === queryValue('gender') ? current : queryValue('gender'));
    setExtendedFilters((current) =>
      JSON.stringify(current) === JSON.stringify(nextExtended) ? current : nextExtended,
    );
    const nextPage = Math.max(1, Number(queryValue('page')) || 1);
    const requestedPageSize = Number(queryValue('pageSize'));
    const nextPageSize = [25, 50, 100, 200].includes(requestedPageSize) ? requestedPageSize : 25;
    setPage((current) => current === nextPage ? current : nextPage);
    setPageSize((current) => current === nextPageSize ? current : nextPageSize);
  }, [searchParams]);

  // Reset page to 1 when any filter or debounced search changes
  const isFirstFilterRenderRef = React.useRef(true);
  useEffect(() => {
    if (isFirstFilterRenderRef.current) {
      isFirstFilterRenderRef.current = false;
      return;
    }
    if (skipPageResetAfterUrlRestoreRef.current) {
      skipPageResetAfterUrlRestoreRef.current = false;
      return;
    }
    setPage(1);
  }, [
    debouncedSearch,
    programFilter,
    isJlptProgram,
    statusFilter,
    modelFilter,
    paymentFilter,
    csFilter,
    cvhtFilter,
    saleFilter,
    genderFilter,
    extendedFilters,
  ]);

  // Sync filters and pagination to URL
  useEffect(() => {
    if (skipUrlWriteAfterRestoreRef.current) {
      skipUrlWriteAfterRestoreRef.current = false;
      return;
    }
    const next = new URLSearchParams(searchParams);
    next.delete('tab');
    if (searchTerm.trim()) next.set('search', searchTerm.trim());
    else next.delete('search');
    next.set('program', programFilter);
    if (statusFilter) next.set('status', statusFilter);
    else next.delete('status');
    if (modelFilter) next.set('model', modelFilter);
    else next.delete('model');
    if (paymentFilter) next.set('payment', paymentFilter);
    else next.delete('payment');
    if (canFilterByCvht && csFilter) next.set('cs', csFilter);
    else next.delete('cs');
    if (canFilterByCvht && cvhtFilter) next.set('cvht', cvhtFilter);
    else next.delete('cvht');
    if (saleFilter) next.set('sale', saleFilter);
    else next.delete('sale');
    if (genderFilter) next.set('gender', genderFilter);
    else next.delete('gender');
    const extendedUrlEntries: Array<[string, string]> = [
      ['package', extendedFilters.packageName],
      ['courseCode', extendedFilters.courseCode],
      ['teacher', extendedFilters.teacherName],
      ['teacherCode', extendedFilters.teacherCode],
      ['class', extendedFilters.className],
      ['classCode', extendedFilters.classCode],
      ['schedule', extendedFilters.schedulePattern],
      ['startTime', extendedFilters.startTime],
      ['startFrom', extendedFilters.startDateFrom],
      ['startTo', extendedFilters.startDateTo],
      ['endFrom', extendedFilters.endDateFrom],
      ['endTo', extendedFilters.endDateTo],
      ['totalMin', extendedFilters.totalSessionsMin],
      ['totalMax', extendedFilters.totalSessionsMax],
      ['remainingMin', extendedFilters.remainingSessionsMin],
      ['remainingMax', extendedFilters.remainingSessionsMax],
      ['hasClass', extendedFilters.hasClass],
      ['hasTeacher', extendedFilters.hasTeacher],
      ['birthYearMin', extendedFilters.birthYearMin],
      ['birthYearMax', extendedFilters.birthYearMax],
      ['occupation', extendedFilters.occupation],
    ];
    extendedUrlEntries.forEach(([key, value]) => {
      if (value) next.set(key, value);
      else next.delete(key);
    });
    if (page > 1) next.set('page', String(page));
    else next.delete('page');
    if (pageSize !== 25) next.set('pageSize', String(pageSize));
    else next.delete('pageSize');

    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [
    activeTab,
    searchTerm,
    programFilter,
    statusFilter,
    modelFilter,
    paymentFilter,
    csFilter,
    cvhtFilter,
    saleFilter,
    genderFilter,
    extendedFilters,
    page,
    pageSize,
    canFilterByCvht,
    searchParams,
    setSearchParams,
  ]);

  // Modal states
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [viewingStudent, setViewingStudent] = useState<Student | null>(null);
  const viewingEnrollment = viewingStudent?.enrollments?.[0];
  const isViewingJlpt = viewingEnrollment?.program_type === 'JLPT';
  const [submitting, setSubmitting] = useState(false);
  const [reassignTargetStudents, setReassignTargetStudents] = useState<Student[] | null>(null);
  const [selectedStudentIds, setSelectedStudentIds] = useState<number[]>([]);
  const [deleteTargetStudent, setDeleteTargetStudent] = useState<Student | null>(null);
  const [deletingStudent, setDeletingStudent] = useState(false);

  // Form states
  const initialFormData: CreateStudentDTO = {
    // 1. Hồ sơ & Liên hệ
    external_id: '',
    full_name: '',
    gender: 'OTHER',
    phone: '',
    email: '',
    date_of_birth: '',
    birth_year: undefined,
    parent_name: '',
    parent_phone: '',
    school: '',
    occupation: '',
    zalo_uid: '',
    line_uid: '',
    note: '',

    // 2. Khóa học & Tài chính
    package_code: '',
    course_code: '',
    paid_at: '',
    sale_name: '',
    student_source_status: 'Học viên chuẩn',
    course_content: 'Tiếng Nhật Kaiwa',
    payment_status: 'Đã đóng đủ',
    level: 'N5',
    total_sessions: 30,
    external_remaining_sessions: 30,
    attended_previous_years: '',
    class_model: 'Nhóm',
    sales_note: '',

    // 3. Lớp học & Lịch học
    class_name: '',
    teacher_name: '',
    teacher_code: '',
    start_date: '',
    end_date: '',
    status: 'STUDYING',
    start_time: '20h00',
    schedule_pattern: '246',

    // 4. Báo cáo & CSKH
    study_report_url: '',
    exchange_info: '',
    callback_note: '',
    hot_issue_note: '',
    post_course_care: '',
    handed_over_at: '',
    account_created_at: '',

    // 5. Program & Metadata
    program_type: 'KAIWA',
    program_metadata: {},
  };

  const [formData, setFormData] = useState<CreateStudentDTO>(initialFormData);
  const isJlptForm = formData.program_type === 'JLPT';
  const [formModalTab, setFormModalTab] = useState<'profile' | 'course' | 'class' | 'care'>('profile');

  const queryParams = useMemo(() => {
    let parsedCsId: number | undefined;
    let parsedCvht: string | undefined;
    if (canFilterByCvht) {
      if (cvhtFilter) {
        parsedCvht = cvhtFilter;
      } else if (csFilter) {
        if (csFilter.startsWith('ID:')) {
          parsedCsId = Number(csFilter.slice(3)) || undefined;
        } else {
          parsedCvht = csFilter; // 'UNASSIGNED' or 'CODE:xxx'
        }
      }
    }
    return {
      page,
      pageSize,
      search: debouncedSearch || undefined,
      program_type: programFilter,
      status: isJlptProgram ? undefined : statusFilter || undefined,
      jlpt_active_state: isJlptProgram ? normalizeJlptActiveState(statusFilter) : undefined,
      model: modelFilter || undefined,
      payment: paymentFilter || undefined,
      cs_id: parsedCsId,
      cvht: parsedCvht,
      sale: saleFilter || undefined,
      gender: genderFilter || undefined,
      package_name: extendedFilters.packageName || undefined,
      course_code: isJlptProgram ? extendedFilters.courseCode || undefined : undefined,
      teacher_name: extendedFilters.teacherName || undefined,
      teacher_code: extendedFilters.teacherCode || undefined,
      class_name: extendedFilters.className || undefined,
      class_code: extendedFilters.classCode || undefined,
      schedule_pattern: extendedFilters.schedulePattern || undefined,
      start_time: extendedFilters.startTime || undefined,
      start_date_op: extendedFilters.startDateFrom || extendedFilters.startDateTo ? 'RANGE' as const : undefined,
      start_date_from: extendedFilters.startDateFrom || undefined,
      start_date_to: extendedFilters.startDateTo || undefined,
      end_date_op: extendedFilters.endDateFrom || extendedFilters.endDateTo ? 'RANGE' as const : undefined,
      end_date_from: extendedFilters.endDateFrom || undefined,
      end_date_to: extendedFilters.endDateTo || undefined,
      total_sessions_op: extendedFilters.totalSessionsMin || extendedFilters.totalSessionsMax ? 'RANGE' as const : undefined,
      total_sessions_min: optionalNumber(extendedFilters.totalSessionsMin),
      total_sessions_max: optionalNumber(extendedFilters.totalSessionsMax),
      remaining_sessions_op: extendedFilters.remainingSessionsMin || extendedFilters.remainingSessionsMax ? 'RANGE' as const : undefined,
      remaining_sessions_min: optionalNumber(extendedFilters.remainingSessionsMin),
      remaining_sessions_max: optionalNumber(extendedFilters.remainingSessionsMax),
      has_class: extendedFilters.hasClass ? extendedFilters.hasClass === 'true' : undefined,
      has_teacher: extendedFilters.hasTeacher ? extendedFilters.hasTeacher === 'true' : undefined,
      birth_year_min: optionalNumber(extendedFilters.birthYearMin),
      birth_year_max: optionalNumber(extendedFilters.birthYearMax),
      occupation: extendedFilters.occupation || undefined,
    };
  }, [
    page,
    pageSize,
    debouncedSearch,
    programFilter,
    isJlptProgram,
    statusFilter,
    modelFilter,
    paymentFilter,
    csFilter,
    cvhtFilter,
    saleFilter,
    genderFilter,
    extendedFilters,
    canFilterByCvht,
  ]);

  const {
    data: paginatedResult,
    isLoading: loading,
    isFetching,
    mutateData: mutateStudentsData,
  } = useQuery({
    queryKey: ['students', 'paginated', queryParams],
    queryFn: (signal) => studentsApi.listPaginated(queryParams, signal),
    staleTime: 30 * 1000,
    keepPreviousData: true,
    onError: (err: any) => {
      toast.error(err.response?.data?.error?.message || 'Không thể tải danh sách học viên');
    },
  });

  const students = useMemo(() => (paginatedResult?.data || []).flatMap((student) => {
    const enrollments = student.enrollments?.filter((enrollment) =>
      (enrollment.program_type || 'KAIWA').toUpperCase() === programFilter,
    );
    return enrollments?.length ? [{ ...student, enrollments }] : [];
  }), [paginatedResult, programFilter]);
  const studentsMeta: StudentsListMeta | null = paginatedResult?.meta || null;

  const setStudents = (updater: (prev: Student[]) => Student[]) => {
    mutateStudentsData((prev) => {
      if (!prev) return prev as any;
      return {
        ...prev,
        data: updater(prev.data),
      };
    });
  };

  const { data: teachersList = [], isLoading: loadingTeachers } = useQuery<Teacher[]>({
    queryKey: ['teachers', 'lookup'],
    queryFn: (signal) => teachersApi.listForLookup(undefined, signal),
    staleTime: 5 * 60 * 1000,
    keepPreviousData: true,
    enabled: isModalOpen && formModalTab === 'class',
  });

  const fetchStudents = async () => {
    invalidateQueries(['students', 'enrollments', 'classes']);
  };

  const fetchMilestones = async () => {
    try {
      const list = await careApi.getMilestones();
      if (list && list.length > 0) {
        setConfiguredMilestones(list.map((m) => m.session_number).sort((a, b) => a - b));
      }
    } catch (err) {
      console.error('Lỗi khi tải cấu hình mốc buổi:', err);
    }
  };

  useEffect(() => {
    fetchMilestones();
  }, []);

  // Tập học viên thuộc phạm vi quyền của user đang đăng nhập (tầng dữ liệu cơ sở allRows)
  const allRows = useMemo(() => {
    if (!isCSOnly) return students;
    const userId = user?.id;
    const userStaffCode = ((user as any)?.staff_code || (user as any)?.code || '')
      .trim()
      .toUpperCase();

    const matchedByExplicitOwner = students.filter((s) => {
      const enr = s.enrollments?.[0];
      if (!enr) return false;
      const enrCsId = (enr as any)?.cs_user_id ?? enr?.cs_id ?? enr?.cs?.id;
      const enrCsCode = (
        (enr as any)?.cs_staff_code ||
        enr?.cs?.staff_code ||
        (enr?.cs as any)?.code ||
        ''
      )
        .trim()
        .toUpperCase();

      if (userId && enrCsId === userId) return true;
      if (userStaffCode && enrCsCode && enrCsCode === userStaffCode) return true;
      if (userId && enr?.cs_viewers?.some((v) => v.cs_id === userId)) return true;
      return false;
    });

    // Nếu dữ liệu có thông tin khớp trực tiếp cs_id / staff_code thì giữ đúng tập của CS đó;
    // nếu backend đã lọc theo token của CS (mà bản ghi thiếu trường cs chi tiết) thì giữ nguyên tập trả về
    const anyRowHasCsIdentity = students.some((s) => {
      const enr = s.enrollments?.[0];
      return Boolean(
        (enr as any)?.cs_user_id ||
          enr?.cs_id ||
          enr?.cs?.id ||
          (enr as any)?.cs_staff_code ||
          enr?.cs?.staff_code ||
          (enr?.cs as any)?.code ||
          (enr?.cs_viewers && enr.cs_viewers.length > 0),
      );
    });

    return anyRowHasCsIdentity ? matchedByExplicitOwner : students;
  }, [students, isCSOnly, user]);

  // Kiểm tra học viên ở chế độ Chỉ xem (Read-only) đối với tài khoản CS đang đăng nhập
  const isStudentReadonlyForUser = (student: Student): boolean => {
    if (isCtvReader) return true;
    if (isAdminOrManage) return false;
    if (isCSOnly) {
      const enr = student.enrollments?.[0];
      if (!enr) return false;
      const enrCsId = (enr as any)?.cs_user_id ?? enr?.cs_id ?? enr?.cs?.id;
      if (user?.id && enrCsId && enrCsId !== user.id) {
        return true;
      }
      if (user?.id && enr.cs_viewers?.some((v) => v.cs_id === user.id) && enrCsId !== user.id) {
        return true;
      }
    }
    return false;
  };

  // Counts by program_type
  const programCounts = useMemo(() => {
    if (studentsMeta?.facets?.programCounts) {
      return studentsMeta.facets.programCounts;
    }
    let kaiwa = 0;
    let jlpt = 0;
    allRows.forEach((s) => {
      const enr = s.enrollments?.[0];
      const pType = (enr?.program_type || 'KAIWA').toUpperCase();
      if (pType === 'JLPT') {
        jlpt++;
      } else {
        kaiwa++;
      }
    });
    return { kaiwa, jlpt };
  }, [allRows, studentsMeta]);

  // Danh sách CSKH thực tế trích xuất từ dữ liệu thuộc phạm vi xem của ADMIN / MANAGE
  const csOptions = useMemo(() => {
    const map = new Map<string, { value: string; label: string }>();
    if (studentsMeta?.filterOptions?.csOptions) {
      studentsMeta.filterOptions.csOptions.forEach((opt) => {
        if (opt?.value) map.set(opt.value, opt);
      });
    }
    allRows.forEach((s) => {
      s.enrollments?.forEach((enr) => {
        const csId = (enr as any)?.cs_user_id ?? enr?.cs_id ?? enr?.cs?.id;
        const code = (
          (enr as any)?.cs_staff_code ||
          enr?.cs?.staff_code ||
          (enr?.cs as any)?.code ||
          ''
        ).trim();
        const name = (enr?.cs?.name || '').trim();
        if (!csId && !code && !name) return;

        const key = code ? `CODE:${code.toUpperCase()}` : `ID:${csId}`;
        if (!map.has(key)) {
          const label =
            code && name
              ? `${code} - ${name}`
              : code || name || `CVHT #${csId}`;
          map.set(key, { value: key, label });
        }
      });
    });
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label, 'vi-VN'));
  }, [allRows, studentsMeta]);

  // Danh sách mã CVHT phụ trách để bấm lọc nhanh 1-click (từ test_diem_danh)
  const cvhtList = useMemo(() => {
    const set = new Set<string>(studentsMeta?.filterOptions?.cvhtList || []);
    allRows.forEach((s) => {
      s.enrollments?.forEach((enr) => {
        const code = (
          (enr as any)?.cs_staff_code ||
          enr?.cs?.staff_code ||
          (enr?.cs as any)?.code ||
          ''
        )
          .trim()
          .toUpperCase();
        if (code) set.add(code);
      });
    });
    if (cvhtFilter) set.add(cvhtFilter.toUpperCase());
    return Array.from(set).filter(Boolean).sort();
  }, [allRows, studentsMeta, cvhtFilter]);

  // Danh sách Sale phụ trách (từ test_diem_danh)
  const salesList = useMemo(() => {
    const set = new Set<string>(studentsMeta?.filterOptions?.salesList || []);
    allRows.forEach((s) => {
      s.enrollments?.forEach((enr) => {
        if (enr?.sale_name) set.add(enr.sale_name.trim());
        if ((enr as any)?.sale?.name) set.add((enr as any).sale.name.trim());
        if (enr?.cs?.name) set.add(enr.cs.name.trim());
        if (enr?.cs?.email) set.add(enr.cs.email.trim());
      });
    });
    if (saleFilter) set.add(saleFilter);
    return Array.from(set).filter(Boolean).sort((a, b) => a.localeCompare(b, 'vi-VN'));
  }, [allRows, studentsMeta, saleFilter]);

  // Server already filters and paginates the current page
  const filteredStudents = allRows;
  const totalStudents = studentsMeta?.total ?? filteredStudents.length;
  const totalPages = studentsMeta?.totalPages ?? Math.max(1, Math.ceil(totalStudents / pageSize));
  useEffect(() => {
    if (studentsMeta && page > totalPages && totalPages >= 1) {
      setPage(1);
    }
  }, [page, totalPages, studentsMeta]);

  const paginatedStudents = filteredStudents;

  const appliedAdvancedFiltersCount =
    (modelFilter ? 1 : 0) +
    (paymentFilter ? 1 : 0) +
    (saleFilter ? 1 : 0) +
    (genderFilter ? 1 : 0) +
    (canFilterByCvht && cvhtFilter ? 1 : 0) +
    countExtendedFilterGroups(extendedFilters);
  const draftAdvancedFiltersCount =
    (advancedFilterDraft.model ? 1 : 0) +
    (advancedFilterDraft.payment ? 1 : 0) +
    (advancedFilterDraft.sale ? 1 : 0) +
    (advancedFilterDraft.gender ? 1 : 0) +
    (canFilterByCvht && advancedFilterDraft.cvht ? 1 : 0) +
    countExtendedFilterGroups(advancedFilterDraft);
  const activeFiltersCount =
    appliedAdvancedFiltersCount +
    (searchTerm.trim() ? 1 : 0) +
    (statusFilter ? 1 : 0) +
    (canFilterByCvht && csFilter ? 1 : 0);

  const studentFilterChips = useMemo<ActiveFilterChip[]>(() => {
    const chips: ActiveFilterChip[] = [];
    const clearExtended = (...fields: (keyof StudentExtendedFilterState)[]) => {
      setExtendedFilters((previous) => {
        const next = { ...previous };
        fields.forEach((field) => { next[field] = EMPTY_STUDENT_EXTENDED_FILTERS[field] as never; });
        return next;
      });
    };
    const rangeLabel = (minimum: string, maximum: string) =>
      minimum === maximum ? `= ${minimum}` : minimum && maximum ? `${minimum} → ${maximum}` : minimum ? `≥ ${minimum}` : `≤ ${maximum}`;

    if (searchTerm.trim()) chips.push({ id: 'search', label: 'Tìm kiếm', value: searchTerm.trim(), onRemove: () => setSearchTerm('') });
    if (statusFilter) chips.push({ id: 'status', label: isJlptProgram ? 'Tình trạng tài khoản' : 'Trạng thái', value: getLearningStatusOptions(programFilter).find(option => option.value === statusFilter)?.label || statusFilter, onRemove: () => setStatusFilter('') });
    if (modelFilter) chips.push({ id: 'model', label: 'Mô hình', value: modelFilter, onRemove: () => setModelFilter('') });
    if (paymentFilter) chips.push({ id: 'payment', label: 'Học phí', value: paymentFilter, tone: programFilter === 'JLPT' ? 'jlpt' : 'neutral', onRemove: () => setPaymentFilter('') });
    if (canFilterByCvht && csFilter) chips.push({ id: 'cs', label: 'CVHT', value: csOptions.find((option) => option.value === csFilter)?.label || csFilter, onRemove: () => setCsFilter('') });
    if (canFilterByCvht && cvhtFilter) chips.push({ id: 'cvht', label: 'CVHT nhanh', value: cvhtFilter, onRemove: () => setCvhtFilter('') });
    if (saleFilter) chips.push({ id: 'sale', label: 'Sale', value: saleFilter, onRemove: () => setSaleFilter('') });
    if (genderFilter) chips.push({ id: 'gender', label: 'Giới tính', value: genderFilter, onRemove: () => setGenderFilter('') });
    if (extendedFilters.packageName) chips.push({ id: 'package', label: isJlptProgram ? 'Gói học' : 'Mã gói học', value: extendedFilters.packageName, onRemove: () => clearExtended('packageName') });
    if (isJlptProgram && extendedFilters.courseCode) chips.push({ id: 'course-code', label: 'Mã gói học', value: extendedFilters.courseCode, onRemove: () => clearExtended('courseCode') });
    if (extendedFilters.className || extendedFilters.classCode) chips.push({ id: 'class', label: 'Lớp', value: [extendedFilters.classCode, extendedFilters.className].filter(Boolean).join(' · '), onRemove: () => clearExtended('className', 'classCode') });
    if (extendedFilters.teacherName || extendedFilters.teacherCode) chips.push({ id: 'teacher', label: 'Giáo viên', value: [extendedFilters.teacherCode, extendedFilters.teacherName].filter(Boolean).join(' · '), onRemove: () => clearExtended('teacherName', 'teacherCode') });
    if (extendedFilters.schedulePattern || extendedFilters.startTime) chips.push({ id: 'schedule', label: 'Lịch học', value: [extendedFilters.schedulePattern, extendedFilters.startTime].filter(Boolean).join(' · '), onRemove: () => clearExtended('schedulePattern', 'startTime') });
    if (extendedFilters.totalSessionsMin || extendedFilters.totalSessionsMax) chips.push({ id: 'total-sessions', label: 'Tổng buổi', value: rangeLabel(extendedFilters.totalSessionsMin, extendedFilters.totalSessionsMax), onRemove: () => clearExtended('totalSessionsMin', 'totalSessionsMax') });
    if (extendedFilters.remainingSessionsMin || extendedFilters.remainingSessionsMax) chips.push({ id: 'remaining-sessions', label: 'Còn lại', value: rangeLabel(extendedFilters.remainingSessionsMin, extendedFilters.remainingSessionsMax), onRemove: () => clearExtended('remainingSessionsMin', 'remainingSessionsMax') });
    if (extendedFilters.startDateFrom || extendedFilters.startDateTo) chips.push({ id: 'start-date', label: 'Ngày bắt đầu', value: rangeLabel(extendedFilters.startDateFrom, extendedFilters.startDateTo), onRemove: () => clearExtended('startDateFrom', 'startDateTo') });
    if (extendedFilters.endDateFrom || extendedFilters.endDateTo) chips.push({ id: 'end-date', label: 'Ngày kết thúc', value: rangeLabel(extendedFilters.endDateFrom, extendedFilters.endDateTo), onRemove: () => clearExtended('endDateFrom', 'endDateTo') });
    if (extendedFilters.hasClass) chips.push({ id: 'has-class', label: 'Xếp lớp', value: extendedFilters.hasClass === 'true' ? 'Đã xếp' : 'Chưa xếp', onRemove: () => clearExtended('hasClass') });
    if (extendedFilters.hasTeacher) chips.push({ id: 'has-teacher', label: 'Giáo viên', value: extendedFilters.hasTeacher === 'true' ? 'Đã có' : 'Chưa có', onRemove: () => clearExtended('hasTeacher') });
    if (extendedFilters.birthYearMin || extendedFilters.birthYearMax) chips.push({ id: 'birth-year', label: 'Năm sinh', value: rangeLabel(extendedFilters.birthYearMin, extendedFilters.birthYearMax), onRemove: () => clearExtended('birthYearMin', 'birthYearMax') });
    if (extendedFilters.occupation) chips.push({ id: 'occupation', label: 'Nghề nghiệp', value: extendedFilters.occupation, onRemove: () => clearExtended('occupation') });
    return chips;
  }, [searchTerm, programFilter, isJlptProgram, statusFilter, modelFilter, paymentFilter, csFilter, cvhtFilter, saleFilter, genderFilter, extendedFilters, canFilterByCvht, csOptions]);

  const handleResetFilters = () => {
    setSearchTerm('');
    setStatusFilter('');
    setModelFilter('');
    setPaymentFilter('');
    setCsFilter('');
    setCvhtFilter('');
    setSaleFilter('');
    setGenderFilter('');
    setExtendedFilters(EMPTY_STUDENT_EXTENDED_FILTERS);
    setPage(1);
  };

  const activeMilestones = useMemo(() => {
    const otherMilestones = CARE_MILESTONES[isJlptProgram ? 'KAIWA' : 'JLPT'];
    const set = new Set<number>(CARE_MILESTONES[programFilter]);
    for (const sessionNumber of configuredMilestones) {
      if (!otherMilestones.includes(sessionNumber)) set.add(sessionNumber);
    }
    filteredStudents.forEach((st) => {
      const enr = st.enrollments?.[0];
      if (enr?.program_type !== programFilter) return;
      enr.care_logs?.forEach((cl) => {
        if (cl.after_session_number && !otherMilestones.includes(cl.after_session_number)) {
          set.add(cl.after_session_number);
        }
      });
    });

    return Array.from(set).sort((a, b) => a - b);
  }, [configuredMilestones, filteredStudents, isJlptProgram, programFilter]);

  // Handle adding a new care milestone
  const handleAddMilestone = async () => {
    if (isCtvReader) return;
    const val = Number(newMilestoneInput);
    if (!val || val <= 0) {
      toast.warning('Vui lòng nhập số buổi hợp lệ (> 0)');
      return;
    }

    if (activeMilestones.includes(val)) {
      toast.info(`Mốc Buổi ${val} đã có trong bảng`);
      setIsAddMilestoneModalOpen(false);
      setNewMilestoneInput('');
      return;
    }
    if (CARE_MILESTONES[isJlptProgram ? 'KAIWA' : 'JLPT'].includes(val)) {
      toast.warning('Mốc này thuộc chương trình khác.');
      return;
    }

    try {
      setAddingMilestone(true);
      await careApi.addMilestone(val);
      setConfiguredMilestones((prev) => Array.from(new Set([...prev, val])).sort((a, b) => a - b));
      toast.success(`Đã bổ sung cột Chăm sóc sau buổi ${val} vào bảng!`);
      setIsAddMilestoneModalOpen(false);
      setNewMilestoneInput('');
    } catch (err: any) {
      toast.error(err.response?.data?.error?.message || 'Không thể thêm mốc buổi');
    } finally {
      setAddingMilestone(false);
    }
  };

  // Handler to update an enrollment care field
  const handleSaveEnrollmentCareField = async (
    enrollmentId: number,
    field: 'study_report_url' | 'exchange_info' | 'callback_note' | 'hot_issue_note' | 'post_course_care',
    val: string
  ) => {
    try {
      await careApi.updateEnrollmentCare(enrollmentId, { [field]: val });
      setStudents((prev) =>
        prev.map((st) => ({
          ...st,
          enrollments: st.enrollments?.map((enr) =>
            enr.id === enrollmentId ? { ...enr, [field]: val } : enr
          ),
        }))
      );
      toast.success(val ? 'Đã lưu thông tin chăm sóc học viên' : 'Đã xóa nội dung ghi chú');
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Không thể lưu thông tin chăm sóc');
      throw err;
    }
  };

  // Update metadata on the specific enrollment selected by the row. Never merge enrollments.
  const handleSaveProgramMetadata = async (
    student: Student,
    patch: Record<string, any>,
    enrollmentId?: number
  ) => {
    const enr = student.enrollments?.find((entry) => entry.id === enrollmentId) || student.enrollments?.[0];
    if (!enr) return;
    const nextMeta = {
      ...(enr.program_metadata || {}),
      ...(patch.exam_status !== undefined || patch.exam_result !== undefined
        ? getExamStatuses(enr.program_metadata) : {}),
      ...patch,
    };
    try {
      await studentsApi.update(student.id, {
        enrollment_id: enr.id,
        program_type: enr.program_type || 'JLPT',
        program_metadata: nextMeta,
      });
      setStudents((prev) =>
        prev.map((st) =>
          st.id === student.id
            ? {
                ...st,
                enrollments: st.enrollments?.map((e) =>
                  e.id === enr.id ? { ...e, program_metadata: nextMeta } : e
                ),
              }
            : st
        )
      );
      toast.success('Đã lưu cập nhật thông tin khóa học');
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Không thể lưu thông tin khóa học');
      throw err;
    }
  };

  // Handler to save session care log
  const handleSaveSessionCareLog = async (
    enrollmentId: number,
    sessionNumber: number,
    content: string
  ) => {
    try {
      await careApi.saveSessionCareLog(enrollmentId, sessionNumber, { content });
      setStudents((prev) =>
        prev.map((st) => ({
          ...st,
          enrollments: st.enrollments?.map((enr) => {
            if (enr.id !== enrollmentId) return enr;
            const careLogs = [...(enr.care_logs || [])];
            const existingIdx = careLogs.findIndex(
              (cl) => cl.after_session_number === sessionNumber
            );
            if (existingIdx >= 0) {
              careLogs[existingIdx] = {
                ...careLogs[existingIdx],
                content,
              };
            } else {
              careLogs.push({
                id: Date.now(),
                after_session_number: sessionNumber,
                content,
                created_at: new Date().toISOString(),
              });
            }
            return { ...enr, care_logs: careLogs };
          }),
        }))
      );
      toast.success(
        content
          ? `Đã lưu chăm sóc sau Buổi ${sessionNumber}`
          : `Đã xóa chăm sóc sau Buổi ${sessionNumber}`
      );
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Không thể lưu phản hồi chăm sóc');
      throw err;
    }
  };

  const openModal = (student?: Student) => {
    if (isCtvReader) return;
    setFormModalTab('profile');
    if (student) {
      const enr = student.enrollments?.[0];
      const ec = enr?.enrollment_classes?.[0];
      const sched = ec?.class?.class_schedules?.[0];
      const teacher = ec?.class?.class_teachers?.[0]?.teacher;

      setEditingStudent(student);
      setFormData({
        // 1. Hồ sơ & Liên hệ
        external_id: student.external_id || '',
        full_name: student.full_name,
        gender: (student.gender as any) || 'OTHER',
        phone: student.phone || '',
        email: student.email || '',
        date_of_birth: student.date_of_birth
          ? new Date(student.date_of_birth).toISOString().split('T')[0]
          : '',
        birth_year: student.birth_year ?? undefined,
        parent_name: student.parent_name || '',
        parent_phone: student.parent_phone || '',
        school: student.school || '',
        occupation: student.occupation || '',
        zalo_uid: student.zalo_uid || '',
        line_uid: student.line_uid || '',
        note: student.note || '',

        // 2. Gói học, Học phí & Tiến độ
        package_code: enr?.package?.code || '',
        course_code: enr?.course_code || '',
        paid_at: enr?.paid_at ? new Date(enr.paid_at).toISOString().split('T')[0] : '',
        sale_name: enr?.sale_name || enr?.sale?.name || enr?.cs?.name || '',
        student_source_status: enr?.student_source_status || 'Học viên chuẩn',
        course_content: enr?.course_content || '',
        payment_status: enr?.payment_status || 'Đã đóng đủ',
        level: enr?.level || '',
        total_sessions: enr?.total_sessions ?? 30,
        external_remaining_sessions: enr?.external_remaining_sessions ?? 30,
        attended_previous_years:
          enr?.attended_previous_years !== undefined && enr?.attended_previous_years !== null
            ? enr.attended_previous_years
            : '',
        class_model: enr?.class_model || 'Nhóm',
        sales_note: enr?.sales_note || '',

        // 3. Lớp học & Lịch học
        class_name: ec?.class?.class_name || '',
        teacher_name: teacher?.name || '',
        teacher_code: (teacher as any)?.code || (teacher as any)?.teacher_profile?.teacher_code || '',
        start_date: enr?.start_date ? new Date(enr.start_date).toISOString().split('T')[0] : '',
        end_date: enr?.end_date ? new Date(enr.end_date).toISOString().split('T')[0] : '',
        status: enr?.status || 'STUDYING',
        start_time: sched?.start_time || '20h00',
        schedule_pattern: sched?.schedule_pattern || '246',

        // 4. Báo cáo & CSKH
        study_report_url: enr?.study_report_url || '',
        exchange_info: enr?.exchange_info || '',
        callback_note: enr?.callback_note || '',
        hot_issue_note: enr?.hot_issue_note || '',
        post_course_care: enr?.post_course_care || '',
        handed_over_at: enr?.handed_over_at
          ? new Date(enr.handed_over_at).toISOString().split('T')[0]
          : '',
        account_created_at: enr?.account_created_at
          ? new Date(enr.account_created_at).toISOString().split('T')[0]
          : '',
        program_type: enr?.program_type || 'KAIWA',
        program_metadata: enr?.program_metadata || {},
      });
    } else {
      setEditingStudent(null);
      setFormData({
        ...initialFormData,
        program_type: programFilter === 'JLPT' ? 'JLPT' : 'KAIWA',
        sale_name: user?.name || user?.email || '',
      });
    }
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCtvReader) return;
    if (!formData.full_name.trim()) {
      toast.warning('Vui lòng nhập họ và tên học viên.');
      setFormModalTab('profile');
      return;
    }

    try {
      setSubmitting(true);
      const payload: CreateStudentDTO = {
        ...formData,
        course_code: formData.program_type === 'JLPT' ? formData.course_code : undefined,
        course_content: formData.program_type === 'JLPT' ? undefined : formData.course_content,
        level: formData.program_type === 'JLPT' ? undefined : formData.level,
        date_of_birth: formData.date_of_birth || undefined,
        birth_year: formData.birth_year ? Number(formData.birth_year) : undefined,
        paid_at: formData.paid_at || undefined,
        attended_previous_years:
          formData.attended_previous_years !== '' && formData.attended_previous_years !== undefined
            ? Number(formData.attended_previous_years)
            : undefined,
        start_date: formData.start_date || undefined,
        end_date: formData.end_date || undefined,
        handed_over_at: formData.handed_over_at || undefined,
        account_created_at: formData.account_created_at || undefined,
      };

      if (editingStudent) {
        const enrollmentId = editingStudent.enrollments?.[0]?.id;
        if (!enrollmentId) {
          toast.error('Không xác định được gói ghi danh để cập nhật');
          return;
        }
        await studentsApi.update(editingStudent.id, { ...payload, enrollment_id: enrollmentId });
        toast.success('Cập nhật hồ sơ học viên thành công!');
      } else {
        await studentsApi.create(payload);
        toast.success('Thêm mới học viên thành công!');
      }
      setIsModalOpen(false);
      fetchStudents();
    } catch (err: any) {
      toast.error(err.response?.data?.error?.message || 'Có lỗi xảy ra khi lưu học viên');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSoftDeleteStudent = async () => {
    if (!deleteTargetStudent || !isAdmin) return;

    try {
      setDeletingStudent(true);
      await studentsApi.softDelete(deleteTargetStudent.id);
      const deletedId = deleteTargetStudent.id;
      setDeleteTargetStudent(null);
      setSelectedStudentIds((prev) => prev.filter((id) => id !== deletedId));
      setViewingStudent((current) => (current?.id === deletedId ? null : current));
      toast.success('Đã xóa học viên khỏi giao diện. Dữ liệu lịch sử vẫn được lưu trong hệ thống.');
      fetchStudents();
    } catch (err: any) {
      toast.error(
        err.response?.data?.error?.message ||
          err.response?.data?.message ||
          'Không thể xóa học viên',
      );
    } finally {
      setDeletingStudent(false);
    }
  };

  const currentPageIds = useMemo(
    () => paginatedStudents.map((s) => s.id),
    [paginatedStudents]
  );
  const isAllPageSelected =
    currentPageIds.length > 0 &&
    currentPageIds.every((id) => selectedStudentIds.includes(id));

  const toggleSelectAllCurrentPage = () => {
    if (isAllPageSelected) {
      setSelectedStudentIds((prev) =>
        prev.filter((id) => !currentPageIds.includes(id))
      );
    } else {
      setSelectedStudentIds((prev) =>
        Array.from(new Set([...prev, ...currentPageIds]))
      );
    }
  };

  const toggleSelectStudent = (studentId: number) => {
    setSelectedStudentIds((prev) =>
      prev.includes(studentId)
        ? prev.filter((id) => id !== studentId)
        : [...prev, studentId]
    );
  };

  const selectedStudentObjects = useMemo(() => {
    const map = new Map<number, Student>();
    students.forEach((s) => map.set(s.id, s));
    return selectedStudentIds
      .map((id) => map.get(id))
      .filter((s): s is Student => Boolean(s));
  }, [students, selectedStudentIds]);

  // --- CỘT CHUNG (A ➔ I): CỐ ĐỊNH Ở CẢ 2 TAB ---
  const commonColumnsAtoI: Column<Student>[] = [
    ...(isAdminOrManage
      ? [
          {
            align: 'center' as const, wrap: false, key: 'select',
            header: (
              <div className="flex items-center justify-center">
                <input
                  type="checkbox"
                  checked={isAllPageSelected}
                  onChange={toggleSelectAllCurrentPage}
                  onClick={(e) => e.stopPropagation()}
                  className="h-4 w-4 rounded border-border-strong text-primary focus:ring-primary cursor-pointer"
                  title="Chọn tất cả học viên trên trang này"
                />
              </div>
            ),
            width: '40px',
            className:
              'sticky left-0 z-20 w-[40px] min-w-[40px] max-w-[40px] text-center border-r border-border/60 overflow-hidden',
            cell: (item: Student) => (
              <div
                className="flex items-center justify-center"
                onClick={(e) => e.stopPropagation()}
              >
                <input
                  type="checkbox"
                  checked={selectedStudentIds.includes(item.id)}
                  onChange={() => toggleSelectStudent(item.id)}
                  className="h-4 w-4 rounded border-border-strong text-primary focus:ring-primary cursor-pointer"
                />
              </div>
            ),
          },
        ]
      : []),
    {
      align: 'center' as const, wrap: false, key: 'stt',
      header: '#',
      width: '52px',
      className: `${
        isAdminOrManage ? 'sticky left-[40px]' : 'sticky left-0'
      } z-20 w-[52px] min-w-[52px] max-w-[52px] text-center border-r border-border/60 overflow-hidden`,
      cell: (_item, rowIndex) => (
        <span className="font-bold text-text-muted text-xs text-center block">
          {(page - 1) * pageSize + rowIndex + 1}
        </span>
      ),
    },
    {
      align: 'center' as const, wrap: false, key: 'external_id',
      header: 'Mã học viên',
      width: '132px',
      className: `${
        isAdminOrManage ? 'sticky left-[92px]' : 'sticky left-[52px]'
      } z-20 w-[132px] min-w-[132px] max-w-[132px] border-r border-border/60 overflow-hidden`,
      cell: (item) => (
        <span className="font-mono font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded text-[11px] whitespace-nowrap inline-block max-w-full truncate">
          {item.external_id || `HV_${item.id}`}
        </span>
      ),
    },
    {
      align: 'left' as const, wrap: true, key: 'full_name',
      header: 'Họ và tên',
      width: '210px',
      className: `${
        isAdminOrManage ? 'sticky left-[224px]' : 'sticky left-[184px]'
      } z-20 w-[210px] min-w-[210px] max-w-[210px] border-r-2 border-border/80 shadow-[4px_0_6px_-2px_rgba(0,0,0,0.06)] overflow-hidden`,
      cell: (item) => (
        <div className="flex items-center space-x-2 whitespace-nowrap overflow-hidden">
          <div className="w-7 h-7 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-xs shrink-0">
            {item.full_name.charAt(0).toUpperCase()}
          </div>
          <span
            className="font-bold text-text-primary text-xs hover:text-blue-600 cursor-pointer truncate"
            onClick={() => setViewingStudent(item)}
            title={item.full_name}
          >
            {item.full_name}
          </span>
        </div>
      ),
    },
    {
      align: 'center' as const, wrap: false, key: 'program_type',
      header: 'Chương trình',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        const pType = (enr?.program_type || 'KAIWA').toUpperCase();
        const isJlpt = pType === 'JLPT';
        return (
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-extrabold tracking-wide whitespace-nowrap border ${
              isJlpt
                ? 'bg-indigo-100 text-indigo-800 border-indigo-300'
                : 'bg-teal-100 text-teal-800 border-teal-300'
            }`}
          >
            {isJlpt ? 'JLPT' : 'KAIWA'}
          </span>
        );
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'learning_source',
      header: 'Nguồn học',
      cell: (item) => (
        <span className="text-text-secondary text-xs whitespace-nowrap">
          {item.enrollments?.[0]?.program_metadata?.learning_source || '—'}
        </span>
      ),
    },
    {
      align: 'center' as const, wrap: false, key: 'cs_staff_code',
      header: 'CVHT',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        const code =
          enr?.cs?.staff_code ||
          (enr?.cs as any)?.code ||
          enr?.cs?.name ||
          '—';
        const isReadonly = isStudentReadonlyForUser(item);
        const viewers = enr?.cs_viewers || [];

        return (
          <div className="flex flex-col items-start gap-1 whitespace-nowrap">
            <div className="flex items-center gap-1">
              <span
                onClick={
                  isAdminOrManage
                    ? (e) => {
                        e.stopPropagation();
                        setReassignTargetStudents([item]);
                      }
                    : undefined
                }
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 font-mono font-bold text-[11px] ${
                  isAdminOrManage
                    ? 'cursor-pointer hover:bg-blue-100 hover:border-blue-300 transition-colors'
                    : ''
                }`}
                title={
                  isAdminOrManage
                    ? 'Bấm để chuyển CVHT phụ trách'
                    : `CVHT chính: ${code}`
                }
              >
                <span>{code}</span>
                {isAdminOrManage && (
                  <ArrowRightLeft className="w-2.5 h-2.5 text-blue-500 shrink-0" />
                )}
              </span>

              {isReadonly && !isCtvReader && (
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 font-semibold text-[10px]"
                  title="Học viên đã chuyển sang CVHT mới, bạn đang ở chế độ Chỉ xem"
                >
                  <Lock className="w-2.5 h-2.5 shrink-0" />
                  <span>Chỉ xem (Đã chuyển)</span>
                </span>
              )}
            </div>

            {isAdminOrManage && viewers.length > 0 && (
              <span
                onClick={(e) => {
                  e.stopPropagation();
                  setReassignTargetStudents([item]);
                }}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-medium cursor-pointer hover:bg-amber-100"
                title={`CVHT cũ giữ quyền xem: ${viewers
                  .map(
                    (v) =>
                      v.cs?.staff_code || v.cs?.code || v.cs?.name || `#${v.cs_id}`
                  )
                  .join(', ')} (Bấm để quản lý/thu hồi)`}
              >
                <Eye className="w-2.5 h-2.5 text-amber-600 shrink-0" />
                <span>
                  +{viewers.length} xem:{' '}
                  {viewers
                    .map(
                      (v) =>
                        v.cs?.staff_code || v.cs?.code || v.cs?.name || `#${v.cs_id}`
                    )
                    .join(', ')}
                </span>
              </span>
            )}
          </div>
        );
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'paid_at',
      header: 'Ngày nộp học phí',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        const date = enr?.paid_at;
        return (
          <span className="text-text-secondary text-xs whitespace-nowrap">
            {date ? new Date(date).toLocaleDateString('vi-VN') : '—'}
          </span>
        );
      },
    },
    {
      align: 'left' as const, wrap: true, key: 'sale_name',
      header: 'Sale phụ trách',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        const sale = enr?.sale_name || (enr as any)?.sale?.name || '—';
        return (
          <div className="flex items-center gap-1.5 font-semibold text-text-primary text-xs whitespace-nowrap">
            <UserCheck className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            <span>{sale}</span>
          </div>
        );
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'student_source_status',
      header: 'Trạng thái HV',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        const status = enr?.student_source_status || '—';
        return (
          <span className="text-[11px] font-medium text-text-secondary bg-surface-muted px-2 py-0.5 rounded-full whitespace-nowrap">
            {status}
          </span>
        );
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'gender',
      header: 'Giới tính',
      cell: (item) => (
        <span className="text-text-secondary text-xs whitespace-nowrap">
          {item.gender ? GENDER_LABELS[item.gender] || item.gender : '—'}
        </span>
      ),
    },
    {
      align: 'center' as const, wrap: false, key: 'phone',
      header: 'Số điện thoại',
      cell: (item) => (
        <span className="font-mono text-text-secondary text-xs whitespace-nowrap">
          {item.phone || '—'}
        </span>
      ),
    },
    {
      align: 'left' as const, wrap: true, key: 'email',
      header: 'Email',
      cell: (item) => (
        <span className="text-text-secondary text-xs max-w-[160px] truncate block" title={item.email || ''}>
          {item.email || '—'}
        </span>
      ),
    },
    {
      align: 'left' as const, wrap: true, key: 'course_content',
      header: 'Nội dung khóa',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        const raw = cleanNoteText(enr?.course_content);
        const displayVal =
          (enr?.program_type || '').toUpperCase() === 'JLPT' || !raw || raw === '-'
            ? '—'
            : raw;
        return (
          <span title={String(displayVal ?? '')} className="text-text-secondary text-xs whitespace-nowrap max-w-[180px] truncate block">
            {displayVal}
          </span>
        );
      },
    },
    {
      align: 'right' as const, wrap: false, key: 'tuition_fee',
      header: 'Học phí thực nộp',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        const rawVal =
          (enr?.program_type || '').toUpperCase() === 'JLPT'
            ? enr?.program_metadata?.tuition_fee
            : null;
        const val = rawVal !== null && rawVal !== undefined ? String(rawVal).trim() : '';
        const displayVal = !val || val === '-'
          ? '—'
          : /^\d+(?:\.\d+)?$/.test(val)
          ? `${Number(val).toLocaleString('vi-VN')}đ`
          : val;
        return (
          <span title={String(displayVal ?? '')} className="text-text-secondary text-xs whitespace-nowrap max-w-[180px] truncate block">
            {displayVal}
          </span>
        );
      },
    },
  ];

  // --- CỘT THAO TÁC CUỐI BẢNG ---
  const actionColumn: Column<Student> = {
    align: 'center' as const, wrap: false, key: 'action',
    header: 'Thao tác',
    className: 'text-right',
    cell: (item) => {
      const isReadonly = isStudentReadonlyForUser(item);
      return (
        <div className="flex items-center justify-end gap-1 whitespace-nowrap">
          <Button
            variant="ghost"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              setViewingStudent(item);
            }}
            title="Xem toàn bộ thông tin Sheet 1"
          >
            <Eye className="w-4 h-4 text-blue-600" />
          </Button>
          {!isCtvReader && <Button
            variant="ghost"
            size="sm"
            disabled={isReadonly}
            onClick={(e) => {
              e.stopPropagation();
              if (isReadonly) return;
              openModal(item);
            }}
            title={
              isReadonly
                ? 'Chế độ Chỉ xem (không có quyền chỉnh sửa)'
                : 'Chỉnh sửa học viên'
            }
          >
            <EditIcon />
          </Button>}
          {isAdmin && (
            <Button
              variant="ghost"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                setDeleteTargetStudent(item);
              }}
              title="Xóa học viên khỏi giao diện"
              aria-label={`Xóa học viên ${item.full_name}`}
            >
              <Trash2 className="w-4 h-4 text-rose-600" />
            </Button>
          )}
        </div>
      );
    },
  };
  const packageColumn: Column<Student> = {
    align: 'left' as const, wrap: true, key: 'package_name',
    header: programFilter === 'KAIWA' ? 'Mã gói học' : 'Gói học',
    cell: (item) => {
      const enr = item.enrollments?.[0];
      return (
        <span className="font-semibold text-text-primary text-xs whitespace-nowrap">
          {enr?.package?.code || '—'}
        </span>
      );
    },
  };

  // --- TAB 1: CỘT HỌC VIÊN (A ➔ I + J ➔ AJ) ---
  const tab1Columns: Column<Student>[] = [
    ...commonColumnsAtoI,
    {
      align: 'center' as const, wrap: false, key: 'payment_status',
      header: 'Trạng thái thanh toán',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        if (!enr?.payment_status) {
          return <span className="text-text-muted text-xs">—</span>;
        }
        return (
          <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded whitespace-nowrap">
            {enr.payment_status}
          </span>
        );
      },
    },
    packageColumn,
    {
      align: 'center' as const, wrap: false, key: 'jlpt_course_code',
      header: 'Mã gói học',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        const isJlpt = (enr?.program_type || '').toUpperCase() === 'JLPT';
        const val = isJlpt ? enr?.course_code || '—' : '—';
        return (
          <span className="font-mono font-semibold text-text-secondary text-xs whitespace-nowrap">
            {val}
          </span>
        );
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'course_teacher_type',
      header: 'Mô hình GV',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        const isJlpt = (enr?.program_type || '').toUpperCase() === 'JLPT';
        return (
          <span className="text-text-secondary text-xs whitespace-nowrap">
            {isJlpt ? '—' : enr?.course_teacher_type || '—'}
          </span>
        );
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'level',
      header: 'Gói học',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        const isJlpt = (enr?.program_type || '').toUpperCase() === 'JLPT';
        return (
          <span className="font-mono font-semibold text-text-secondary text-xs whitespace-nowrap">
            {isJlpt ? '—' : enr?.level || '—'}
          </span>
        );
      },
    },
    {
      align: 'right' as const, wrap: false, key: 'total_sessions',
      header: 'Tổng số buổi',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        return (
          <span className="font-bold text-text-primary text-xs text-center block whitespace-nowrap">
            {enr?.total_sessions ?? '—'}
          </span>
        );
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'class_model',
      header: 'Mô hình lớp',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        const ec = enr?.enrollment_classes?.[0];
        const rawModel = enr?.class_model || ec?.class?.model_type;
        if (!rawModel) {
          return <span className="text-text-muted text-xs">—</span>;
        }
        if (rawModel.trim().toLowerCase() === 'video') return <Badge variant="neutral">Video</Badge>;
        const mNorm = normalizeClassModel(rawModel);
        const mStyle = CLASS_MODEL_BADGE_STYLES[mNorm];
        return (
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs border whitespace-nowrap ${mStyle.className}`}
          >
            {mStyle.label}
          </span>
        );
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'class_code',
      header: 'Mã lớp',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        const ec = enr?.enrollment_classes?.[0];
        const sourceName = enr?.program_metadata?.kaiwa_class_name;
        const sourceLines = sourceName?.split(/\r\n?|\n/).map(line => line.trim()).filter(Boolean) ?? [];
        const sourceCode = sourceLines[sourceLines.length - 1];
        const rawCode = ec?.class?.class_code;
        const code = sourceCode || (rawCode ? formatClassCode(rawCode, ec?.class?.id) : '—');
        return code !== '—' ? (
          <span className="font-mono font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded text-xs whitespace-nowrap">
            {code}
          </span>
        ) : (
          <span className="text-text-muted text-xs">—</span>
        );
      },
    },
    {
      align: 'left' as const, wrap: true, key: 'sales_note',
      header: 'Ghi chú',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        const cleaned = cleanNoteText(enr?.sales_note);
        return (
          <span
            className="text-text-muted text-xs italic max-w-[150px] truncate block"
            title={cleaned}
          >
            {cleaned || '—'}
          </span>
        );
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'birth_year',
      header: 'Năm sinh',
      cell: (item) => (
        <span className="text-text-secondary text-xs whitespace-nowrap">
          {item.birth_year ?? '—'}
        </span>
      ),
    },
    {
      align: 'left' as const, wrap: true, key: 'occupation',
      header: 'Nghề nghiệp',
      cell: (item) => (
        <span className="text-text-secondary text-xs whitespace-nowrap">
          {item.occupation || '—'}
        </span>
      ),
    },
    {
      align: 'right' as const, wrap: false, key: 'remaining_sessions',
      header: 'Số buổi còn lại',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        const ec = enr?.enrollment_classes?.[0];
        if (!enr) return <span className="text-text-muted">—</span>;

        // Tính các buổi đã học năm nay:
        const currentYear = new Date().getFullYear();
        const attendedThisYear =
          ec?.attendance?.filter((a: any) => {
            if (!isAttendedCountable(a)) return false;
            const sessionDate = a.class_session?.session_date
              ? new Date(a.class_session.session_date)
              : null;
            return !sessionDate || sessionDate.getFullYear() === currentYear;
          }).length || 0;

        // Đã học năm trước (ưu tiên giá trị nhập/Excel, nếu không thì tự tính)
        let attendedPrev = 0;
        if (enr.attended_previous_years !== undefined && enr.attended_previous_years !== null) {
          attendedPrev = Number(enr.attended_previous_years);
        } else {
          const attendedInPastYears =
            ec?.attendance?.filter((a: any) => {
              if (!isAttendedCountable(a)) return false;
              const sessionDate = a.class_session?.session_date
                ? new Date(a.class_session.session_date)
                : null;
              return sessionDate && sessionDate.getFullYear() < currentYear;
            }).length || 0;

          if (attendedInPastYears > 0) {
            attendedPrev = attendedInPastYears;
          } else if (
            enr.total_sessions &&
            enr.external_remaining_sessions !== undefined &&
            enr.external_remaining_sessions !== null
          ) {
            attendedPrev = Math.max(
              0,
              enr.total_sessions - Number(enr.external_remaining_sessions) - attendedThisYear,
            );
          }
        }

        // Số buổi còn lại thực tế
        let rem: number;
        const importedTotalAttended =
          enr.total_attended !== null &&
          enr.total_attended !== undefined &&
          !Number.isNaN(Number(enr.total_attended))
            ? Number(enr.total_attended)
            : null;
        if (enr.total_sessions) {
          if (attendedThisYear === 0 && attendedPrev === 0 && importedTotalAttended !== null) {
            rem = enr.total_sessions - importedTotalAttended;
          } else {
            rem = enr.total_sessions - attendedPrev - attendedThisYear;
          }
        } else if (
          enr.external_remaining_sessions !== null &&
          enr.external_remaining_sessions !== undefined
        ) {
          rem = Number(enr.external_remaining_sessions) - attendedThisYear;
        } else {
          return <span className="text-text-muted">—</span>;
        }

        const isDebt = rem < 0;

        return (
          <div
            className="flex items-center gap-1 whitespace-nowrap"
            title={`Tổng buổi: ${enr.total_sessions || 0} - Đã học năm trước: ${attendedPrev} - Đã học năm nay: ${attendedThisYear} = Còn lại: ${rem}`}
          >
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold border ${
                isDebt
                  ? 'bg-red-100 text-red-800 border-red-300 font-extrabold shadow-xs animate-pulse'
                  : rem <= 3
                  ? 'bg-amber-100 text-amber-800 border-amber-300'
                  : 'bg-emerald-50 text-emerald-800 border-emerald-200'
              }`}
            >
              {isDebt && <AlertTriangle className="w-3 h-3 mr-1 text-red-600" />}
              {rem} buổi
            </span>
          </div>
        );
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'start_date',
      header: 'Ngày bắt đầu học',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        return (
          <span className="text-text-secondary text-xs whitespace-nowrap">
            {enr?.start_date ? new Date(enr.start_date).toLocaleDateString('vi-VN') : '—'}
          </span>
        );
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'status',
      header: isJlptProgram ? 'Tình trạng tài khoản' : 'Trạng thái',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        if ((enr?.program_type || '').toUpperCase() === 'JLPT') {
          return <span className="text-text-secondary text-xs whitespace-nowrap">{enr?.program_metadata?.active_state || '—'}</span>;
        }
        const ec = enr?.enrollment_classes?.[0];
        const hasAssignedClass = Boolean(
          ec?.class?.id ||
            ec?.class?.class_code ||
            ec?.class?.class_name ||
            enr?.program_metadata?.latest_class_code
        );
        const status = resolveEffectiveEnrollmentStatus(
          enr?.status,
          hasAssignedClass,
          `${enr?.class_model || ''} ${enr?.level || ''}`
        );
        const conf = ENROLLMENT_STATUS_LABELS[status] || ENROLLMENT_STATUS_LABELS.STUDYING;
        return <Badge variant={conf.variant}>{conf.label}</Badge>;
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'jlpt_enrollment_status',
      header: 'Trạng thái',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        const isJlpt = (enr?.program_type || '').toUpperCase() === 'JLPT';
        if (!isJlpt) return <span className="text-text-muted text-xs">—</span>;
        const conf = enr?.status && ENROLLMENT_STATUS_LABELS[enr.status];
        return conf ? <Badge variant={conf.variant}>{conf.label}</Badge> : '—';
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'expected_start_date',
      header: 'Ngày khai giảng dự kiến',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        const isJlpt = (enr?.program_type || '').toUpperCase() === 'JLPT';
        if (!isJlpt) return <span className="text-text-muted text-xs">—</span>;
        const raw = enr?.program_metadata?.expected_start_date;
        const displayDate = raw
          ? /^\d{4}-\d{2}-\d{2}/.test(String(raw))
            ? new Date(String(raw)).toLocaleDateString('vi-VN')
            : String(raw)
          : null;
        return (
          <span className="text-text-secondary text-xs whitespace-nowrap">
            {displayDate || '—'}
          </span>
        );
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'end_date',
      header: 'Ngày bảo lưu/kết thúc',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        const isJlpt = (enr?.program_type || '').toUpperCase() === 'JLPT';
        const displayDate = !isJlpt && enr?.end_date
          ? new Date(enr.end_date).toLocaleDateString('vi-VN')
          : null;
        return (
          <span className="text-text-secondary text-xs whitespace-nowrap">
            {displayDate || '—'}
          </span>
        );
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'latest_class_code',
      header: 'Mã lớp gần nhất',
      cell: (item: Student) => <span className="text-text-secondary text-xs whitespace-nowrap">{item.enrollments?.[0]?.program_metadata?.latest_class_code ?? '—'}</span>,
    },
    {
      align: 'center' as const, wrap: false, key: 'start_time',
      header: 'Giờ học',
      cell: (item) => {
        const ec = item.enrollments?.[0]?.enrollment_classes?.[0];
        const schedules = ec?.class?.class_schedules || [];
        const times = schedules
          .map((s) => formatScheduleTimeDisplay(s.start_time))
          .filter(Boolean);
        const displayTime = times.length > 0 ? times.join(', ') : '—';
        return (
          <span className="font-mono text-text-secondary text-xs whitespace-nowrap">
            {displayTime}
          </span>
        );
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'schedule_pattern',
      header: 'Buổi học',
      cell: (item) => {
        const ec = item.enrollments?.[0]?.enrollment_classes?.[0];
        const schedules = ec?.class?.class_schedules || [];
        const patterns = schedules.map((s) => s.schedule_pattern).filter(Boolean);
        const displayPattern = patterns.length > 0 ? patterns.join(', ') : '—';
        return (
          <span className="font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded text-xs whitespace-nowrap">
            {displayPattern}
          </span>
        );
      },
    },
    {
      align: 'left' as const, wrap: true, key: 'teacher_name',
      header: 'Tên giáo viên',
      cell: (item) => {
        const enrollment = item.enrollments?.[0];
        const ec = enrollment?.enrollment_classes?.[0];
        const teacher = ec?.class?.class_teachers?.[0]?.teacher;
        return (
          <span className="font-semibold text-text-primary text-xs whitespace-nowrap">
            {enrollment?.program_metadata?.sheet_teacher_name || teacher?.name || '—'}
          </span>
        );
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'teacher_code',
      header: 'Mã giáo viên',
      cell: (item) => {
        const ec = item.enrollments?.[0]?.enrollment_classes?.[0];
        const teacher = ec?.class?.class_teachers?.[0]?.teacher;
        const teacherCode =
          (teacher as any)?.code ||
          (teacher as any)?.teacher_profile?.teacher_code ||
          (teacher as any)?.teacher_code ||
          '—';
        return <span className="text-text-muted font-mono text-xs whitespace-nowrap">{teacherCode}</span>;
      },
    },
    {
      align: 'left' as const, wrap: true, key: 'class_name',
      header: 'Tên lớp',
      cell: (item) => {
        const enrollment = item.enrollments?.[0];
        const ec = enrollment?.enrollment_classes?.[0];
        const cleaned = enrollment?.program_metadata?.kaiwa_class_name || cleanClassIdentifier(ec?.class?.class_name) || '—';
        return (
          <span
            className="font-semibold text-text-primary text-xs whitespace-pre-line max-w-[200px] block"
            title={cleaned}
          >
            {cleaned}
          </span>
        );
      },
    },
    {
      align: 'right' as const, wrap: false, key: 'attended_prev',
      header: 'Tổng số buổi đã học năm trước',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        const ec = enr?.enrollment_classes?.[0];
        const rawText = (enr?.program_metadata as any)?.attended_previous_years_raw;
        if (rawText !== undefined && rawText !== null && String(rawText).trim() !== '') {
          const str = String(rawText).trim();
          return (
            <span
              className="font-semibold text-text-secondary text-xs block max-w-[200px] truncate whitespace-nowrap"
              title={str}
            >
              {str}
            </span>
          );
        }

        // 1. Nếu có giá trị số lưu từ Excel hoặc người dùng nhập
        if (enr?.attended_previous_years !== undefined && enr?.attended_previous_years !== null) {
          return (
            <span className="font-semibold text-text-secondary text-xs text-center block whitespace-nowrap">
              {enr.attended_previous_years} buổi
            </span>
          );
        }

        // 2. Tự tính: Đếm các buổi ATTENDED có session_date trước năm hiện tại
        const currentYear = new Date().getFullYear();
        const attendedInPastYears =
          ec?.attendance?.filter((a: any) => {
            if (!isAttendedCountable(a)) return false;
            const sessionDate = a.class_session?.session_date
              ? new Date(a.class_session.session_date)
              : null;
            return sessionDate && sessionDate.getFullYear() < currentYear;
          }).length || 0;

        if (attendedInPastYears > 0) {
          return (
            <span className="font-semibold text-text-secondary text-xs text-center block whitespace-nowrap">
              {attendedInPastYears} buổi
            </span>
          );
        }

        // 3. Fallback: Nếu là học viên cũ import không có log chi tiết:
        // Đã học năm trước = max(0, Tổng buổi - Còn lại ban đầu - Đã học năm nay)
        const attendedThisYear =
          ec?.attendance?.filter((a: any) => {
            if (!isAttendedCountable(a)) return false;
            const sessionDate = a.class_session?.session_date
              ? new Date(a.class_session.session_date)
              : null;
            return !sessionDate || sessionDate.getFullYear() === currentYear;
          }).length || 0;

        if (
          enr?.total_sessions &&
          enr?.external_remaining_sessions !== undefined &&
          enr?.external_remaining_sessions !== null
        ) {
          const calculatedPrev = Math.max(
            0,
            enr.total_sessions - Number(enr.external_remaining_sessions) - attendedThisYear,
          );
          if (calculatedPrev > 0) {
            return (
              <span
                className="font-medium text-blue-700 bg-blue-50 px-2 py-0.5 rounded text-xs text-center block whitespace-nowrap"
                title="Tự động tính: Tổng số buổi - Số buổi còn lại ban đầu - Đã học năm nay"
              >
                {calculatedPrev} buổi
              </span>
            );
          }
        }

        return <span className="text-text-muted text-xs text-center block whitespace-nowrap">0</span>;
      },
    },
    {
      align: 'right' as const, wrap: false, key: 'attended_this_year',
      header: `Đã học ${new Date().getFullYear()}`,
      cell: (item) => {
        const enr = item.enrollments?.[0];
        const ec = enr?.enrollment_classes?.[0];
        const currentYear = new Date().getFullYear();
        const attendedFromLogs =
          ec?.attendance?.filter((a: any) => {
            if (!isAttendedCountable(a)) return false;
            const sessionDate = a.class_session?.session_date
              ? new Date(a.class_session.session_date)
              : null;
            return !sessionDate || sessionDate.getFullYear() === currentYear;
          }).length || 0;
        const importedTotalAttended =
          enr?.total_attended !== null &&
          enr?.total_attended !== undefined &&
          !Number.isNaN(Number(enr.total_attended))
            ? Number(enr.total_attended)
            : 0;
        const attendedCount = attendedFromLogs > 0 ? attendedFromLogs : importedTotalAttended;
        return (
          <span className="font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded text-xs text-center block whitespace-nowrap">
            {attendedCount} buổi
          </span>
        );
      },
    },
    actionColumn,
  ];

  // --- TAB 2: CỘT BÁO CÁO HỌC TẬP & CHĂM SÓC ---
  const tab2Columns: Column<Student>[] = [
    ...commonColumnsAtoI.filter(({ key }) => key !== 'course_content' && key !== 'tuition_fee'),
    ...tab1Columns.filter(({ key }) =>
      key === 'package_name' || key === 'level' || key === 'jlpt_course_code' ||
      key === 'teacher_name' || key === 'class_code'),
    {
      align: 'center' as const, wrap: false, key: 'study_report_url',
      header: 'Báo cáo học tập',
      cell: (item: Student) => {
        const enr = findStudyReportEnrollment(item.enrollments, programFilter);
        if (!enr) {
          return <span className="text-text-muted text-xs">Chưa có ghi danh</span>;
        }

        return (
          <div className="flex items-center justify-center whitespace-nowrap">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                navigate(`/students/${item.id}/study-report?enrollmentId=${enr.id}`, {
                  state: { from: `/students/care-reports?program=${programFilter}` },
                });
              }}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-primary bg-primary-soft border border-primary/30 hover:bg-blue-100 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
              title={`Mở Báo cáo học tập của ${item.full_name}`}
            >
              <FileText className="w-3.5 h-3.5 text-primary shrink-0" />
              <span>Mở báo cáo</span>
            </button>
          </div>
        );
      },
    },
    {
      align: 'left' as const, wrap: true, key: 'exchange_info',
      header: 'Nội dung chăm sóc học viên',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        if (!enr) return <span className="text-text-muted">—</span>;
        return (
          <InlineEditableCell
            value={enr.exchange_info}
            multiline
            disabled={isStudentReadonlyForUser(item)}
            placeholder="Ghi chú trao đổi..."
            fullNoteTitle={`Nội dung chăm sóc học viên · ${item.full_name}`}
            onSave={(newVal) => handleSaveEnrollmentCareField(enr.id, 'exchange_info', newVal)}
          />
        );
      },
    },
    {
      align: 'left' as const, wrap: true, key: 'callback_note',
      header: 'Lịch hẹn gọi',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        if (!enr) return <span className="text-text-muted">—</span>;
        return (
          <div className="flex items-center gap-1">
            <PhoneCall className="w-3.5 h-3.5 text-blue-500 shrink-0" />
            <InlineEditableCell
              value={enr.callback_note}
              disabled={isStudentReadonlyForUser(item)}
              placeholder="Hẹn ngày/giờ gọi..."
              onSave={(newVal) => handleSaveEnrollmentCareField(enr.id, 'callback_note', newVal)}
            />
          </div>
        );
      },
    },
    {
      align: 'left' as const, wrap: true, key: 'hot_issue_note',
      header: 'Điểm nóng',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        if (!enr) return <span className="text-text-muted">—</span>;
        return (
          <div className="flex items-center gap-1">
            <Flame className="w-3.5 h-3.5 text-rose-500 shrink-0" />
            <InlineEditableCell
              value={enr.hot_issue_note}
              isUrgent={!!enr.hot_issue_note}
              disabled={isStudentReadonlyForUser(item)}
              placeholder="Vấn đề khẩn cấp..."
              onSave={(newVal) => handleSaveEnrollmentCareField(enr.id, 'hot_issue_note', newVal)}
            />
          </div>
        );
      },
    },

    // --- DYNAMIC CARE SESSION COLUMNS (AO ➔ BC: Buổi 1, Buổi N...) ---
    ...activeMilestones.map((sessionNum) => {
      const label = `Trạng thái HV sau buổi ${sessionNum}`;

      return {
        align: 'center' as const, wrap: false, key: `care_session_${sessionNum}`,
        header: (
          <div
            key={`head-sess-${sessionNum}`}
            className="flex items-center gap-1 text-text-primary whitespace-nowrap"
          >
            <MessageSquare className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            <span>{label}</span>
          </div>
        ),
        cell: (item: Student) => {
          const enr = item.enrollments?.[0];
          if (!enr) return <span className="text-text-muted">—</span>;
          const log = enr.care_logs?.find((cl) => cl.after_session_number === sessionNum);
          return (
            <CareSelectCell
              value={log?.content}
              disabled={isStudentReadonlyForUser(item)}
              placeholder="Chọn phản hồi..."
              onSave={(newVal) => handleSaveSessionCareLog(enr.id, sessionNum, newVal)}
            />
          );
        },
      };
    }),

    // --- CÁC CỘT ĐẶC THÙ CỦA KHÓA JLPT (Đọc/Ghi trực tiếp program_metadata; tự ẩn khi lọc Kaiwa nhưng vẫn bật lại được) ---
    {
      align: 'right' as const, wrap: false, key: 'satisfaction_score_b18',
      header: 'Điểm hài lòng (B18)',
      cell: (item: Student) => {
        const enr = item.enrollments?.[0];
        if (!enr) return <span className="text-text-muted">—</span>;
        return (
          <InlineEditableCell
            value={enr.program_metadata?.satisfaction_score_b18 || ''}
            disabled={isStudentReadonlyForUser(item)}
            placeholder="Điểm B18..."
            onSave={(newVal) =>
              handleSaveProgramMetadata(item, { satisfaction_score_b18: newVal })
            }
          />
        );
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'exam_registration',
      header: 'Tình trạng đăng ký thi',
      cell: (item: Student) => {
        const enr = item.enrollments?.[0];
        if (!enr) return <span className="text-text-muted">—</span>;
        return (
          <InlineEditableCell
            value={enr.program_metadata?.exam_registration || ''}
            disabled={isStudentReadonlyForUser(item)}
            placeholder="VD: T7.2026"
            onSave={(newVal) =>
              handleSaveProgramMetadata(item, { exam_registration: newVal })
            }
          />
        );
      },
    },
    {
      align: 'right' as const, wrap: false, key: 'exam_score',
      header: 'Điểm thi thật',
      cell: (item: Student) => {
        const enr = item.enrollments?.[0];
        if (!enr) return <span className="text-text-muted">—</span>;
        const rawVal = enr.program_metadata?.exam_score;
        return (
          <InlineEditableCell
            value={rawVal !== undefined && rawVal !== null ? String(rawVal) : ''}
            disabled={isStudentReadonlyForUser(item)}
            placeholder="Điểm thi..."
            onSave={(newVal) => handleSaveProgramMetadata(item, { exam_score: newVal })}
          />
        );
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'exam_status',
      header: 'Tình trạng thi thật',
      cell: (item: Student) => {
        const enr = item.enrollments?.[0];
        if (!enr) return <span className="text-text-muted">—</span>;
        return (
          <InlineEditableCell
            value={getExamStatuses(enr.program_metadata).exam_status || ''}
            disabled={isStudentReadonlyForUser(item)}
            onSave={(newVal) => handleSaveProgramMetadata(item, { exam_status: newVal })}
          />
        );
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'exam_result',
      header: 'Tình trạng thi',
      cell: (item: Student) => {
        const enr = item.enrollments?.[0];
        if (!enr) return <span className="text-text-muted">—</span>;
        return (
          <InlineEditableCell
            value={getExamStatuses(enr.program_metadata).exam_result || ''}
            disabled={isStudentReadonlyForUser(item)}
            placeholder="pass / not pass..."
            onSave={(newVal) => handleSaveProgramMetadata(item, { exam_result: newVal })}
          />
        );
      },
    },
    ...Array.from({ length: 11 }, (_, index) => ({
      align: 'right' as const, wrap: false, key: `test_score_l${index + 1}`,
      header: `Kiểm tra lần ${index + 1}`,
      cell: (item: Student) => {
        const enr = item.enrollments?.[0];
        if (!enr) return <span className="text-text-muted">—</span>;
        const key = `l${index + 1}`;
        return <InlineEditableCell
          value={String(enr.program_metadata?.test_scores?.[key] ?? '')}
          disabled={isStudentReadonlyForUser(item)}
          placeholder={`Lần ${index + 1}...`}
          onSave={(value) => handleSaveProgramMetadata(item, {
            test_scores: { ...(enr.program_metadata?.test_scores || {}), [key]: value },
          })}
        />;
      },
    })),
    ...Array.from({ length: 3 }, (_, index) => ({
      align: 'left' as const, wrap: true, key: `special_support_l${index + 1}`,
      header: `HT đặc biệt lần ${index + 1}`,
      cell: (item: Student) => {
        const enr = item.enrollments?.[0];
        if (!enr) return <span className="text-text-muted">—</span>;
        const key = `l${index + 1}`;
        return <InlineEditableCell
          value={enr.program_metadata?.special_support?.[key] ?? ''}
          multiline
          disabled={isStudentReadonlyForUser(item)}
          placeholder={`Lần ${index + 1}...`}
          onSave={(value) => handleSaveProgramMetadata(item, {
            special_support: { ...(enr.program_metadata?.special_support || {}), [key]: value },
          })}
        />;
      },
    })),
    {
      align: 'left' as const, wrap: true, key: 'renewal_note',
      header: 'Tái tục',
      cell: (item: Student) => {
        const enr = item.enrollments?.[0];
        if (!enr) return <span className="text-text-muted">—</span>;
        return (
          <InlineEditableCell
            value={enr.program_metadata?.renewal_note || ''}
            disabled={isStudentReadonlyForUser(item)}
            placeholder="Ghi chú tái tục..."
            onSave={(newVal) => handleSaveProgramMetadata(item, { renewal_note: newVal })}
          />
        );
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'latest_class_code',
      header: 'Mã lớp gần nhất',
      cell: (item: Student) => {
        const enr = item.enrollments?.[0];
        if (!enr) return <span className="text-text-muted">—</span>;
        return (
          <InlineEditableCell
            value={enr.program_metadata?.latest_class_code || ''}
            disabled={isStudentReadonlyForUser(item)}
            placeholder="Mã lớp gần nhất..."
            onSave={(newVal) => handleSaveProgramMetadata(item, { latest_class_code: newVal })}
          />
        );
      },
    },

    // --- CÁC CỘT CUỐI (BD ➔ BH) ---
    {
      align: 'left' as const, wrap: true, key: 'post_course_care',
      header: 'Chăm sóc sau kết thúc',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        if (!enr) return <span className="text-text-muted">—</span>;
        return (
          <InlineEditableCell
            value={enr.post_course_care}
            multiline
            disabled={isStudentReadonlyForUser(item)}
            placeholder="Đánh giá/tái tục sau khóa..."
            onSave={(newVal) => handleSaveEnrollmentCareField(enr.id, 'post_course_care', newVal)}
          />
        );
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'handed_over_at',
      header: 'Ngày bàn giao',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        return (
          <span className="text-text-secondary text-xs whitespace-nowrap">
            {enr?.handed_over_at ? new Date(enr.handed_over_at).toLocaleDateString('vi-VN') : '—'}
          </span>
        );
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'paid_month',
      header: 'Tháng nộp học phí',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        const rawPaidMonth = enr?.program_metadata?.paid_month;
        if (rawPaidMonth !== undefined && rawPaidMonth !== null && String(rawPaidMonth).trim() !== '') {
          return (
            <span className="text-text-secondary font-semibold text-xs whitespace-nowrap">
              {String(rawPaidMonth).trim()}
            </span>
          );
        }
        const date = enr?.paid_at || enr?.start_date;
        if (!date) return <span className="text-text-muted">—</span>;
        const d = new Date(date);
        if (Number.isNaN(d.getTime())) return <span className="text-text-muted">—</span>;
        return (
          <span className="text-text-secondary font-semibold text-xs whitespace-nowrap">
            {String(d.getMonth() + 1).padStart(2, '0')}/{d.getFullYear()}
          </span>
        );
      },
    },
    {
      align: 'center' as const, wrap: false, key: 'account_created_at',
      header: 'Ngày tạo tài khoản',
      cell: (item) => {
        const enr = item.enrollments?.[0];
        return (
          <span className="text-text-secondary text-xs whitespace-nowrap">
            {enr?.account_created_at
              ? new Date(enr.account_created_at).toLocaleDateString('vi-VN')
              : '—'}
          </span>
        );
      },
    },
    actionColumn,
  ];

  return (
    <PageContainer>
      {/* Page Header */}
      <PageHeader
        title={activeTab === 'care_reports' ? 'Báo cáo học tập & Chăm sóc' : 'Hồ sơ học viên'}
        actions={
          isCtvReader ? <Badge variant="neutral">Chỉ xem</Badge> : <div className="flex items-center gap-2">

            {activeTab === 'care_reports' && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsAddMilestoneModalOpen(true)}
                leftIcon={<PlusCircle className="w-4 h-4" />}
              >
                Thêm mốc buổi CS
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              onClick={() => openModal()}
              leftIcon={<Plus className="w-4 h-4" />}
            >
              Thêm học viên mới
            </Button>
          </div>
        }
      />

      {/* Bộ lọc chung: tìm kiếm, điều kiện và các điều kiện đang áp dụng. */}
      <FilterBar
        viewControls={<>
        <div className="learning-filter-display-start">
          <div className="text-xs font-semibold text-text-secondary inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-surface px-2.5 py-1.5 shadow-2xs">
            <span>Hiển thị:</span>
            <strong className="text-primary font-extrabold">{paginatedStudents.length}</strong>
            <span className="text-text-muted">/ {totalStudents} học viên</span>
          </div>
          <ColumnVisibilityDropdown
            scope={activeTab === 'students' ? 'students.tab1' : 'students.tab2'}
            programFilter={programFilter}
          />
          {isFetching && !loading && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/80 px-2.5 py-1 text-[11px] font-bold text-primary">
              <span className="h-2 w-2 rounded-full bg-primary animate-ping" />
              <span>Đang đồng bộ...</span>
            </span>
          )}
        </div>

      </>}
        variant="learning"
        activeCount={activeFiltersCount}
        chips={studentFilterChips}
        resultSummary={`${totalStudents.toLocaleString('vi-VN')} học viên`}
        onClear={handleResetFilters}
      >
        {/* 1. Tìm kiếm */}
        <div className="learning-filter-search relative">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Mã HV, họ tên, SĐT, email, lớp, GV..."
            aria-label="Tìm kiếm học viên"
            className="h-9 w-full rounded-xl border border-border bg-white pl-9 pr-3 text-xs font-semibold text-text-primary shadow-xs outline-none transition focus:ring-2 focus:ring-primary"
          />
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
        </div>

        {/* 2. Chương trình */}
        <div className="min-w-[148px] shrink-0">
          <select
            value={programFilter}
            onChange={(event) => {
              setProgramFilter(event.target.value as ProgramFilter);
              setStatusFilter('');
              if (event.target.value !== 'JLPT') setExtendedFilters((current) => ({ ...current, courseCode: '' }));
              setPage(1);
            }}
            aria-label="Lọc theo chương trình"
            className="h-9 w-full cursor-pointer rounded-xl border border-border bg-white px-3 text-xs font-semibold text-text-primary shadow-xs outline-none transition focus:ring-2 focus:ring-primary"
          >
            <option value="KAIWA">Kaiwa ({programCounts.kaiwa})</option>
            <option value="JLPT">JLPT ({programCounts.jlpt})</option>
          </select>
        </div>

        {/* 3. Trạng thái học */}
        <div className="min-w-[132px] shrink-0">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Lọc theo trạng thái"
            className="h-9 w-full cursor-pointer rounded-xl border border-border bg-white px-3 text-xs font-semibold text-text-primary shadow-xs outline-none transition focus:ring-2 focus:ring-primary"
          >
            <option value="">Tất cả trạng thái</option>
            {getLearningStatusOptions(programFilter).map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>

        {/* 4. CVHT phụ trách */}
        {canFilterByCvht && (
          <div className="min-w-[150px] shrink-0">
            <select
              value={csFilter}
              onChange={(e) => {
                setCsFilter(e.target.value);
                if (e.target.value) setCvhtFilter('');
              }}
              aria-label="Lọc theo CVHT phụ trách"
              className="h-9 w-full cursor-pointer rounded-xl border border-border bg-white px-3 text-xs font-semibold text-text-primary shadow-xs outline-none transition focus:ring-2 focus:ring-primary"
            >
              <option value="">Tất cả CVHT</option>
              <option value="UNASSIGNED">Chưa phân công</option>
              {csOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
        )}

        <Button
          type="button"
          variant={showAdvancedFilters ? 'primary' : 'outline'}
          size="sm"
          onClick={openAdvancedStudentFilters}
          className="h-9 shrink-0 gap-1.5 px-3 text-xs font-bold"
          leftIcon={<SlidersHorizontal className="h-4 w-4" />}
        >
          Bộ lọc
          {appliedAdvancedFiltersCount > 0 && (
            <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] font-black text-amber-950">
              {appliedAdvancedFiltersCount}
            </span>
          )}
        </Button>

        <AdvancedFilterDrawer
          open={showAdvancedFilters}
          onClose={closeAdvancedStudentFilters}
          onApply={applyAdvancedStudentFilters}
          applyLabel={`Áp dụng${draftAdvancedFiltersCount > 0 ? ` • ${draftAdvancedFiltersCount} điều kiện` : ''}`}
          activeCount={draftAdvancedFiltersCount}
          onReset={clearAdvancedStudentDraft}
          title="Bộ lọc học viên nâng cao"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">

        {/* 4. Mô hình lớp */}
        <div>
          <label className="block text-[11px] font-semibold text-text-secondary uppercase tracking-wider mb-1.5">
            Mô hình lớp
          </label>
          <select
            value={advancedFilterDraft.model}
            onChange={(e) => setAdvancedFilterDraft((previous) => ({ ...previous, model: e.target.value }))}
            className="w-full h-9 px-3 border border-border rounded-xl text-sm bg-white text-text-primary focus:outline-none focus:ring-2 focus:ring-primary shadow-xs transition cursor-pointer"
          >
            <option value="">Tất cả mô hình</option>
            <option value="1:1">1:1</option>
            <option value="1:2">1:2</option>
            <option value="1:n">1:n</option>
          </select>
        </div>

        {/* 5. Tình trạng học phí */}
        <div>
          <label className="block text-[11px] font-semibold text-text-secondary uppercase tracking-wider mb-1.5">
            Tình trạng học phí
          </label>
          <select
            value={advancedFilterDraft.payment}
            onChange={(e) => setAdvancedFilterDraft((previous) => ({ ...previous, payment: e.target.value }))}
            className="w-full h-9 px-3 border border-border rounded-xl text-sm bg-white text-text-primary focus:outline-none focus:ring-2 focus:ring-primary shadow-xs transition cursor-pointer"
          >
            <option value="">Tất cả học phí</option>
            <option value="PAID">Đã đóng đủ</option>
            <option value="DEBT">Còn nợ phí</option>
            <option value="UNSET">Chưa cập nhật</option>
          </select>
        </div>



        {/* 7. Sale phụ trách */}
        <div>
          <label className="block text-[11px] font-semibold text-text-secondary uppercase tracking-wider mb-1.5">
            Sale phụ trách
          </label>
          <select
            value={advancedFilterDraft.sale}
            onChange={(e) => setAdvancedFilterDraft((previous) => ({ ...previous, sale: e.target.value }))}
            className="w-full h-9 px-3 border border-border rounded-xl text-sm bg-white text-text-primary focus:outline-none focus:ring-2 focus:ring-primary shadow-xs transition cursor-pointer"
          >
            <option value="">Tất cả nhân viên Sale</option>
            {salesList.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        {/* 8. Giới tính */}
        <div>
          <label className="block text-[11px] font-semibold text-text-secondary uppercase tracking-wider mb-1.5">
            Giới tính
          </label>
          <select
            value={advancedFilterDraft.gender}
            onChange={(e) => setAdvancedFilterDraft((previous) => ({ ...previous, gender: e.target.value }))}
            className="w-full h-9 px-3 border border-border rounded-xl text-sm bg-white text-text-primary focus:outline-none focus:ring-2 focus:ring-primary shadow-xs transition cursor-pointer"
          >
            <option value="">Tất cả giới tính</option>
            <option value="MALE">Nam</option>
            <option value="FEMALE">Nữ</option>
            <option value="OTHER">Khác</option>
          </select>
        </div>

        <div className="col-span-full mt-1 border-t border-border/60 pt-3">
          <p className="text-[11px] font-bold uppercase tracking-wider text-text-secondary">Khóa học & lớp</p>
        </div>
        {[
          ['packageName', isJlptProgram ? 'Gói học' : 'Mã gói học', 'Tên hoặc mã gói học'],
          ['courseCode', 'Mã gói học', 'Ví dụ: JLPT-N3'],
          ['className', 'Tên lớp', 'Nhập tên lớp'],
          ['classCode', 'Mã lớp', 'Nhập mã lớp'],
          ['teacherName', 'Tên giáo viên', 'Nhập tên giáo viên'],
          ['teacherCode', 'Mã giáo viên', 'Ví dụ: GV01'],
          ['schedulePattern', 'Lịch học', 'Ví dụ: 246, 357, LKCD'],
          ['startTime', 'Giờ học', 'Ví dụ: 20:00'],
        ].filter(([field]) => isJlptProgram || field !== 'courseCode').map(([field, label, placeholder]) => (
          <div key={field}>
            <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-text-secondary">{label}</label>
            <input
              value={advancedFilterDraft[field as keyof StudentExtendedFilterState]}
              onChange={(event) => setAdvancedFilterDraft((previous) => ({ ...previous, [field]: event.target.value }))}
              placeholder={placeholder}
              className="h-9 w-full rounded-xl border border-border bg-white px-3 text-sm text-text-primary shadow-xs outline-none transition focus:ring-2 focus:ring-primary"
            />
          </div>
        ))}

        <div>
          <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-text-secondary">Tình trạng xếp lớp</label>
          <select
            value={advancedFilterDraft.hasClass}
            onChange={(event) => setAdvancedFilterDraft((previous) => ({ ...previous, hasClass: event.target.value as '' | 'true' | 'false' }))}
            className="h-9 w-full rounded-xl border border-border bg-white px-3 text-sm text-text-primary shadow-xs outline-none focus:ring-2 focus:ring-primary"
          >
            <option value="">Tất cả</option>
            <option value="true">Đã xếp lớp</option>
            <option value="false">Chưa xếp lớp</option>
          </select>
        </div>
        <div>
          <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-text-secondary">Tình trạng giáo viên</label>
          <select
            value={advancedFilterDraft.hasTeacher}
            onChange={(event) => setAdvancedFilterDraft((previous) => ({ ...previous, hasTeacher: event.target.value as '' | 'true' | 'false' }))}
            className="h-9 w-full rounded-xl border border-border bg-white px-3 text-sm text-text-primary shadow-xs outline-none focus:ring-2 focus:ring-primary"
          >
            <option value="">Tất cả</option>
            <option value="true">Đã có giáo viên</option>
            <option value="false">Chưa có giáo viên</option>
          </select>
        </div>

        <div className="col-span-full mt-1 border-t border-border/60 pt-3">
          <p className="text-[11px] font-bold uppercase tracking-wider text-text-secondary">Tiến độ & thời gian</p>
        </div>
        {([
          ['totalSessionsMin', 'totalSessionsMax', 'Tổng số buổi', 'number'],
          ['remainingSessionsMin', 'remainingSessionsMax', 'Số buổi còn lại', 'number'],
          ['birthYearMin', 'birthYearMax', 'Năm sinh', 'number'],
          ['startDateFrom', 'startDateTo', 'Ngày bắt đầu', 'date'],
          ['endDateFrom', 'endDateTo', 'Ngày kết thúc', 'date'],
        ] as const).map(([fromKey, toKey, label, type]) => (
          <BoundedFilterField
            key={fromKey}
            className="sm:col-span-2"
            label={label}
            type={type}
            from={advancedFilterDraft[fromKey]}
            to={advancedFilterDraft[toKey]}
            onChange={(from, to) => setAdvancedFilterDraft(previous => ({ ...previous, [fromKey]: from, [toKey]: to }))}
          />
        ))}
        <div className="col-span-full">
          <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-text-secondary">Nghề nghiệp</label>
          <input
            value={advancedFilterDraft.occupation}
            onChange={(event) => setAdvancedFilterDraft((previous) => ({ ...previous, occupation: event.target.value }))}
            placeholder="Nhập nghề nghiệp"
            className="h-9 w-full rounded-xl border border-border bg-white px-3 text-sm text-text-primary shadow-xs outline-none transition focus:ring-2 focus:ring-primary"
          />
        </div>

        {/* 9. Lọc nhanh theo CVHT phụ trách */}
        {canFilterByCvht && (
          <div className="col-span-full pt-2.5 border-t border-border/60 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold text-text-secondary uppercase tracking-wider whitespace-nowrap">
              CVHT phụ trách:
            </span>
            <div className="inline-flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAdvancedFilterDraft((previous) => ({ ...previous, cvht: '' }))}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition cursor-pointer ${
                  advancedFilterDraft.cvht === ''
                    ? 'bg-primary text-white border-primary shadow-2xs'
                    : 'bg-surface text-text-secondary border-border hover:bg-surface-subtle'
                }`}
              >
                Tất cả CVHT
              </button>
              {cvhtList.map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => {
                    const nextCode = code === advancedFilterDraft.cvht ? '' : code;
                    setAdvancedFilterDraft((previous) => ({ ...previous, cvht: nextCode }));
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold border transition cursor-pointer ${
                    advancedFilterDraft.cvht === code
                      ? 'bg-primary text-white border-primary shadow-2xs'
                      : 'bg-blue-50/70 text-blue-800 border-blue-200 hover:bg-blue-100'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>
          </div>
        )}
          </div>
        </AdvancedFilterDrawer>
      </FilterBar>

      {/* Bulk Action Bar khi chọn học viên (dành cho Admin / Manage) */}
      {isAdminOrManage && selectedStudentIds.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-primary/40 bg-blue-50/90 px-4 py-2.5 shadow-soft animate-in fade-in duration-150">
          <div className="flex items-center gap-2 text-xs font-bold text-text-primary">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-primary text-white text-xs font-extrabold">
              {selectedStudentIds.length}
            </span>
            <span>
              Đã chọn <strong className="text-primary">{selectedStudentIds.length} học viên</strong>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                if (selectedStudentObjects.length > 0) {
                  setReassignTargetStudents(selectedStudentObjects);
                } else {
                  toast.warning('Vui lòng chọn học viên trên trang hiện tại');
                }
              }}
              leftIcon={<ArrowRightLeft className="w-3.5 h-3.5" />}
            >
              Chuyển CVHT phụ trách
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSelectedStudentIds([])}
              className="bg-surface"
            >
              Bỏ chọn
            </Button>
          </div>
        </div>
      )}

      {/* Main Table View */}
      <div className={`bg-surface rounded-2xl border border-border/80 shadow-soft overflow-hidden transition-opacity ${isFetching && !loading ? 'opacity-90' : ''}`}>
        <DataTable
          data={paginatedStudents}
          columns={(activeTab === 'students' ? tab1Columns : tab2Columns).filter(keepColumn)}
          isLoading={loading}
          serverPagination
          total={totalStudents}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(ps) => {
            setPageSize(ps);
            setPage(1);
          }}
          emptyMessage="Không tìm thấy học viên nào phù hợp với điều kiện lọc."
        />
      </div>

      <Modal
        isOpen={Boolean(deleteTargetStudent)}
        onClose={() => !deletingStudent && setDeleteTargetStudent(null)}
        title="Xóa học viên khỏi giao diện?"
        description="Dữ liệu sẽ được lưu trữ, không bị xóa vĩnh viễn khỏi cơ sở dữ liệu."
        size="sm"
        closeOnOutsideClick={!deletingStudent}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDeleteTargetStudent(null)}
              disabled={deletingStudent}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              onClick={() => void handleSoftDeleteStudent()}
              disabled={deletingStudent}
              isLoading={deletingStudent}
              leftIcon={!deletingStudent ? <Trash2 className="w-4 h-4" /> : undefined}
            >
              {deletingStudent ? 'Đang xóa...' : 'Xác nhận xóa'}
            </Button>
          </>
        }
      >
        {deleteTargetStudent && (
          <div className="space-y-3 text-sm">
            <p className="text-text-primary">
              Bạn sắp xóa học viên{' '}
              <strong>{deleteTargetStudent.full_name}</strong>
              {deleteTargetStudent.external_id ? ` (${deleteTargetStudent.external_id})` : ''} khỏi tất cả giao diện.
            </p>
            <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2.5 text-xs leading-relaxed text-amber-900">
              Hồ sơ, ghi danh, lớp học, điểm danh và lịch sử chăm sóc vẫn được giữ nguyên trong cơ sở dữ liệu để tra cứu/audit khi cần.
            </div>
          </div>
        )}
      </Modal>

      {/* Modal Thêm Mốc Buổi Chăm Sóc */}
      {isAddMilestoneModalOpen && (
        <Modal
          isOpen={isAddMilestoneModalOpen}
          onClose={() => setIsAddMilestoneModalOpen(false)}
          title="Thêm Cột Mốc Buổi Chăm Sóc Mới"
        >
          <div className="space-y-4 text-xs">
            <p className="text-text-secondary">
              Nhập số thứ tự buổi học bạn muốn bổ sung vào bảng chăm sóc (ví dụ: <strong>3</strong>, <strong>5</strong>, <strong>10</strong>, <strong>15</strong>...). Cột này sẽ được lưu chung trên hệ thống để toàn bộ CVHT/Admin cùng thấy.
            </p>

            <div>
              <label className="block font-bold text-text-primary mb-1">
                Số thứ tự buổi học (Số nguyên dương):
              </label>
              <Input
                type="number"
                min="1"
                step="1"
                placeholder="Ví dụ: 3, 5, 10..."
                value={newMilestoneInput}
                onChange={(e) => setNewMilestoneInput(e.target.value ? parseInt(e.target.value, 10) : '')}
                autoFocus
              />
            </div>

            <div className="flex items-center gap-2 pt-2">
              <span className="text-text-muted">Mốc đang có:</span>
              <div className="flex flex-wrap gap-1">
                {activeMilestones.map((m) => (
                  <span
                    key={m}
                    className="px-2 py-0.5 rounded bg-surface-muted text-text-secondary font-mono font-bold text-[11px]"
                  >
                    Buổi {m}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-4 border-t border-border">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsAddMilestoneModalOpen(false)}
              >
                Hủy
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleAddMilestone}
                isLoading={addingMilestone}
                leftIcon={<Plus className="w-4 h-4" />}
              >
                Thêm cột vào bảng
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* View Detail Modal (Full Sheet 1 Detail) */}
      {viewingStudent && (
        <Modal
          isOpen={!!viewingStudent}
          onClose={() => setViewingStudent(null)}
          title={`Hồ sơ chi tiết Sheet 1 — ${viewingStudent.full_name}`}
        >
          <div className="space-y-5 text-xs text-text-secondary">
            {/* Section 1: Personal info */}
            <div>
              <h4 className="font-bold text-text-primary text-sm mb-2.5 flex items-center gap-2 border-b border-border-subtle pb-1.5">
                <UserCheck className="w-4 h-4 text-blue-600" />
                1. Thông tin cá nhân & Liên hệ
              </h4>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-surface-subtle p-3.5 rounded-xl border border-border/70">
                <div>
                  <span className="text-text-muted block">Mã học viên:</span>
                  <strong className="text-text-primary font-mono">
                    {viewingStudent.external_id || `HV_${viewingStudent.id}`}
                  </strong>
                </div>
                <div>
                  <span className="text-text-muted block">Họ và tên:</span>
                  <strong className="text-text-primary">{viewingStudent.full_name}</strong>
                </div>
                <div>
                  <span className="text-text-muted block">Giới tính:</span>
                  <strong className="text-text-primary">
                    {viewingStudent.gender ? GENDER_LABELS[viewingStudent.gender] || viewingStudent.gender : '—'}
                  </strong>
                </div>
                <div>
                  <span className="text-text-muted block">Số điện thoại:</span>
                  <strong className="text-text-primary font-mono">{viewingStudent.phone || '—'}</strong>
                </div>
                <div>
                  <span className="text-text-muted block">Email:</span>
                  <strong className="text-text-primary">{viewingStudent.email || '—'}</strong>
                </div>
                <div>
                  <span className="text-text-muted block">Năm sinh:</span>
                  <strong className="text-text-primary">
                    {viewingStudent.birth_year ?? '—'}
                  </strong>
                </div>
                <div>
                  <span className="text-text-muted block">Nghề nghiệp:</span>
                  <strong className="text-text-primary">{viewingStudent.occupation || '—'}</strong>
                </div>
                <div>
                  <span className="text-text-muted block">Trường học:</span>
                  <strong className="text-text-primary">{viewingStudent.school || '—'}</strong>
                </div>
                <div>
                  <span className="text-text-muted block">Phụ huynh:</span>
                  <strong className="text-text-primary">
                    {viewingStudent.parent_name || '—'}{' '}
                    {viewingStudent.parent_phone ? `(${viewingStudent.parent_phone})` : ''}
                  </strong>
                </div>
              </div>
            </div>

            {/* Section 2: Enrollment Info */}
            {viewingStudent.enrollments?.[0] && (
              <div>
                <h4 className="font-bold text-text-primary text-sm mb-2.5 flex items-center gap-2 border-b border-border-subtle pb-1.5">
                  <FileText className="w-4 h-4 text-emerald-600" />
                  2. Khóa học & Lịch học
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-surface-subtle p-3.5 rounded-xl border border-border/70">
                  <div>
                    <span className="text-text-muted block">Gói học:</span>
                    <strong className="text-text-primary">
                      {(isViewingJlpt ? viewingEnrollment?.package?.code : viewingEnrollment?.level) || '—'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-text-muted block">Mã gói học</span>
                    <strong className="text-text-primary font-mono">
                      {(isViewingJlpt ? viewingEnrollment?.course_code : viewingEnrollment?.package?.code) || '—'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-text-muted block">Nguồn học</span>
                    <strong className="text-text-primary">{viewingEnrollment?.program_metadata?.learning_source || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-text-muted block">Sale phụ trách:</span>
                    <strong className="text-text-primary">
                      {viewingStudent.enrollments[0].sale_name ||
                        viewingStudent.enrollments[0].sale?.name ||
                        viewingStudent.enrollments[0].cs?.name ||
                        '—'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-text-muted block">Tổng số buổi:</span>
                    <strong className="text-text-primary">
                      {viewingStudent.enrollments[0].total_sessions} buổi
                    </strong>
                  </div>
                  <div>
                    <span className="text-text-muted block">Số buổi còn lại:</span>
                    <strong
                      className={`font-bold ${
                        (viewingStudent.enrollments[0].external_remaining_sessions || 0) < 0
                          ? 'text-red-600'
                          : 'text-emerald-700'
                      }`}
                    >
                      {viewingStudent.enrollments[0].external_remaining_sessions ?? '—'} buổi
                    </strong>
                  </div>
                  <div>
                    <span className="text-text-muted block">
                      Tổng số buổi đã học năm trước:
                    </span>
                    {(() => {
                      const rawPrev = (viewingStudent.enrollments[0].program_metadata as any)
                        ?.attended_previous_years_raw;
                      const hasRaw =
                        rawPrev !== undefined &&
                        rawPrev !== null &&
                        String(rawPrev).trim() !== '';
                      if (hasRaw) {
                        const rawStr = String(rawPrev).trim();
                        return (
                          <strong
                            className="text-text-primary block whitespace-pre-line break-words"
                            title={rawStr}
                          >
                            {rawStr}
                          </strong>
                        );
                      }
                      const numPrev = viewingStudent.enrollments[0].attended_previous_years;
                      return (
                        <strong className="text-text-primary">
                          {numPrev !== undefined && numPrev !== null ? `${numPrev} buổi` : '—'}
                        </strong>
                      );
                    })()}
                  </div>
                  <div>
                    <span className="text-text-muted block">Trạng thái HV</span>
                    <strong className="text-text-primary">{viewingEnrollment?.student_source_status || '—'}</strong>
                  </div>
                  {isViewingJlpt && <div>
                    <span className="text-text-muted block">Tình trạng tài khoản</span>
                    <strong className="text-text-primary">{viewingEnrollment?.program_metadata?.active_state || '—'}</strong>
                  </div>}
                  <div>
                    <span className="text-text-muted block">Trạng thái</span>
                    <Badge
                      variant={
                        ENROLLMENT_STATUS_LABELS[viewingStudent.enrollments[0].status]?.variant ||
                        'neutral'
                      }
                    >
                      {ENROLLMENT_STATUS_LABELS[viewingStudent.enrollments[0].status]?.label ||
                        viewingStudent.enrollments[0].status}
                    </Badge>
                  </div>
                </div>
              </div>
            )}

            {/* Section 3: Care & Reports Info */}
            {viewingStudent.enrollments?.[0] && (
              <div>
                <h4 className="font-bold text-text-primary text-sm mb-2.5 flex items-center gap-2 border-b border-border-subtle pb-1.5">
                  <MessageSquare className="w-4 h-4 text-blue-600" />
                  3. Báo cáo học tập & Thông tin chăm sóc
                </h4>
                <div className="space-y-3 bg-surface-subtle p-3.5 rounded-xl border border-border/70">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <span className="text-text-muted block mb-0.5">Link Báo cáo học tập:</span>
                      {(isViewingJlpt || viewingEnrollment?.study_report_url?.startsWith('/')) && viewingEnrollment ? (
                        <Button type="button" variant="ghost" size="sm" onClick={() => navigate(
                          `/students/${viewingStudent.id}/study-report?enrollmentId=${viewingEnrollment.id}`,
                          { state: { from: `/students?program=${programFilter}` } },
                        )}>
                          Mở báo cáo
                        </Button>
                      ) : viewingStudent.enrollments[0].study_report_url ? (
                        <a
                          href={
                            viewingStudent.enrollments[0].study_report_url.startsWith('http')
                              ? viewingStudent.enrollments[0].study_report_url
                              : `https://${viewingStudent.enrollments[0].study_report_url}`
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-600 font-bold inline-flex items-center gap-1 hover:underline"
                        >
                          <span>Mở Google Docs/Sheets</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        <span className="text-text-muted">Chưa có link</span>
                      )}
                    </div>
                    <div>
                      <span className="text-text-muted block mb-0.5">Lịch hẹn gọi:</span>
                      <strong className="text-text-primary">
                        {viewingStudent.enrollments[0].callback_note || '—'}
                      </strong>
                    </div>
                  </div>

                  <div>
                    <span className="text-text-muted block mb-0.5">Nội dung chăm sóc học viên</span>
                    <p className="bg-surface p-2 rounded-lg border border-border text-text-primary">
                      {viewingStudent.enrollments[0].exchange_info || '—'}
                    </p>
                  </div>

                  <div>
                    <span className="text-text-muted block mb-0.5">Điểm nóng (Vấn đề cần lưu ý):</span>
                    <p
                      className={`p-2 rounded-lg border text-text-primary ${
                        viewingStudent.enrollments[0].hot_issue_note
                          ? 'bg-rose-50 border-rose-200 text-rose-900 font-medium'
                          : 'bg-surface border-border text-text-muted'
                      }`}
                    >
                      {viewingStudent.enrollments[0].hot_issue_note || 'Không có điểm nóng'}
                    </p>
                  </div>

                  <div>
                    <span className="text-text-muted block mb-0.5">Chăm sóc sau kết thúc:</span>
                    <p className="bg-surface p-2 rounded-lg border border-border text-text-primary">
                      {viewingStudent.enrollments[0].post_course_care || 'Chưa có thông tin sau kết thúc'}
                    </p>
                  </div>

                  {/* Care Logs List */}
                  {viewingStudent.enrollments[0].care_logs &&
                    viewingStudent.enrollments[0].care_logs.length > 0 && (
                      <div className="pt-2 border-t border-border">
                        <span className="text-text-secondary font-bold block mb-1.5">
                          Nhật ký chăm sóc sau các buổi:
                        </span>
                        <div className="space-y-1.5 max-h-40 overflow-y-auto">
                          {viewingStudent.enrollments[0].care_logs.map((cl) => (
                            <div
                              key={cl.id}
                              className="bg-emerald-50/70 border border-emerald-200/80 p-2 rounded-lg text-text-primary flex items-start gap-2"
                            >
                              <Badge variant="success" size="sm">
                                Buổi {cl.after_session_number}
                              </Badge>
                              <span className="flex-1">{cl.content}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                </div>
              </div>
            )}

            {/* Footer actions inside Viewing Modal */}
            <div className="flex items-center justify-between gap-2 pt-3 border-t border-border">
              <div className="flex items-center gap-2">
                {isStudentReadonlyForUser(viewingStudent) && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 border border-amber-300 font-semibold text-xs">
                    <Lock className="w-3.5 h-3.5" />
                    <span>{isCtvReader ? 'Chỉ xem' : 'Chỉ xem (Đã chuyển sang CVHT mới)'}</span>
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {isAdminOrManage && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const target = viewingStudent;
                      setViewingStudent(null);
                      setReassignTargetStudents([target]);
                    }}
                    leftIcon={<UserCheck className="w-4 h-4 text-indigo-600" />}
                    className="border-indigo-200 text-indigo-700 hover:bg-indigo-50"
                  >
                    Chuyển CVHT
                  </Button>
                )}
                {!isCtvReader && <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={isStudentReadonlyForUser(viewingStudent)}
                  onClick={() => {
                    if (isStudentReadonlyForUser(viewingStudent)) return;
                    const target = viewingStudent;
                    setViewingStudent(null);
                    openModal(target);
                  }}
                  leftIcon={<EditIcon />}
                  title={
                    isStudentReadonlyForUser(viewingStudent)
                      ? 'Chế độ Chỉ xem (không có quyền chỉnh sửa)'
                      : 'Chỉnh sửa hồ sơ học viên'
                  }
                >
                  Chỉnh sửa hồ sơ
                </Button>}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setViewingStudent(null)}
                >
                  Đóng
                </Button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* Modal Chuyển CVHT phụ trách (Lẻ hoặc Hàng loạt) */}
      {reassignTargetStudents && reassignTargetStudents.length > 0 && (
        <ReassignCsModal
          isOpen={reassignTargetStudents.length > 0}
          students={reassignTargetStudents}
          onClose={() => setReassignTargetStudents(null)}
          onSuccess={() => {
            setSelectedStudentIds([]);
            fetchStudents();
          }}
        />
      )}

      {/* Edit / Create Student Modal */}
      {isModalOpen && (
        <Modal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          size="2xl"
          title={
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center font-bold">
                {editingStudent ? <EditIcon /> : <Plus className="w-4 h-4" />}
              </div>
              <div>
                <h3 className="font-bold text-text-primary text-base">
                  {editingStudent ? `Chỉnh sửa hồ sơ: ${editingStudent.full_name}` : 'Thêm mới học viên'}
                </h3>
                <p className="text-xs text-text-muted font-normal">
                  Điền đầy đủ thông tin hồ sơ, tài chính, lớp học và ghi chú chăm sóc theo chuẩn Sheet 1
                </p>
              </div>
            </div>
          }
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            <HorizontalTabs
              ariaLabel="Nhóm thông tin học viên"
              value={formModalTab}
              onChange={setFormModalTab}
              size="sm"
              items={[
                { value: 'profile', label: 'Hồ sơ & liên hệ', icon: <Users /> },
                { value: 'course', label: 'Khóa học & tài chính', icon: <BookOpen /> },
                { value: 'class', label: 'Lớp học & lịch học', icon: <Calendar /> },
                { value: 'care', label: 'Báo cáo & CSKH', icon: <MessageSquare /> },
              ]}
            />

            {/* TAB 1: HỒ SƠ & LIÊN HỆ */}
            {formModalTab === 'profile' && (
              <div className="space-y-4 pt-1 animate-fadeIn text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">
                      Mã học viên (ID Sheet 1)
                    </label>
                    <Input
                      placeholder="Ví dụ: 420274574 hoặc HV_001"
                      value={formData.external_id || ''}
                      onChange={(e) => setFormData({ ...formData, external_id: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">
                      Họ và tên <span className="text-red-500">*</span>
                    </label>
                    <Input
                      placeholder="Nguyễn Văn A"
                      value={formData.full_name}
                      onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">Giới tính</label>
                    <select
                      value={formData.gender || 'OTHER'}
                      onChange={(e) => setFormData({ ...formData, gender: e.target.value })}
                      className="w-full text-xs px-3 py-2 bg-surface border border-border-strong rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/20"
                    >
                      <option value="MALE">Nam</option>
                      <option value="FEMALE">Nữ</option>
                      <option value="OTHER">Khác</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">Năm sinh</label>
                    <Input
                      type="number"
                      min={1900}
                      max={2100}
                      value={formData.birth_year || ''}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          birth_year: e.target.value ? Number(e.target.value) : undefined,
                        })
                      }
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">Số điện thoại</label>
                    <Input
                      placeholder="0987654321"
                      value={formData.phone || ''}
                      onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">Email</label>
                    <Input
                      type="email"
                      placeholder="email@example.com"
                      value={formData.email || ''}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">Zalo UID / SĐT Zalo</label>
                    <Input
                      placeholder="Số điện thoại hoặc UID Zalo"
                      value={formData.zalo_uid || ''}
                      onChange={(e) => setFormData({ ...formData, zalo_uid: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">LINE UID / ID LINE</label>
                    <Input
                      placeholder="LINE UID (U...) hoặc SĐT LINE"
                      value={formData.line_uid || ''}
                      onChange={(e) => setFormData({ ...formData, line_uid: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">Nghề nghiệp</label>
                    <Input
                      placeholder="Ví dụ: Kỹ sư, Sinh viên..."
                      value={formData.occupation || ''}
                      onChange={(e) => setFormData({ ...formData, occupation: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">Trường học</label>
                    <Input
                      placeholder="Tên trường học"
                      value={formData.school || ''}
                      onChange={(e) => setFormData({ ...formData, school: e.target.value })}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">Họ tên Phụ huynh</label>
                    <Input
                      placeholder="Họ tên cha hoặc mẹ"
                      value={formData.parent_name || ''}
                      onChange={(e) => setFormData({ ...formData, parent_name: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">SĐT Phụ huynh</label>
                    <Input
                      placeholder="Số điện thoại phụ huynh"
                      value={formData.parent_phone || ''}
                      onChange={(e) => setFormData({ ...formData, parent_phone: e.target.value })}
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-text-secondary mb-1">Ghi chú cá nhân</label>
                  <textarea
                    rows={2}
                    placeholder="Ghi chú thêm về học viên..."
                    value={formData.note || ''}
                    onChange={(e) => setFormData({ ...formData, note: e.target.value })}
                    className="w-full text-xs p-2.5 bg-surface border border-border-strong rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </div>
            )}

            {/* TAB 2: KHÓA HỌC & TÀI CHÍNH */}
            {formModalTab === 'course' && (
              <div className="space-y-4 pt-1 animate-fadeIn text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">{isJlptForm ? 'Gói học' : 'Mã gói học'}</label>
                    <Input
                      placeholder={isJlptForm ? 'Ví dụ: N4CB' : 'Ví dụ: CKAI451030JP'}
                      value={formData.package_code || ''}
                      onChange={(e) => setFormData({ ...formData, package_code: e.target.value })}
                    />
                  </div>
                  {isJlptForm && (
                    <div>
                      <label className="block font-medium text-text-secondary mb-1">Mã gói học</label>
                      <Input
                        placeholder="Ví dụ: N4VIP16"
                        value={formData.course_code || ''}
                        onChange={(e) => setFormData({ ...formData, course_code: e.target.value })}
                      />
                    </div>
                  )}
                  {!isJlptForm && (
                    <div>
                      <label className="block font-medium text-text-secondary mb-1" htmlFor="student-kaiwa-package">Gói học</label>
                      <Input
                        id="student-kaiwa-package"
                        value={formData.level || ''}
                        onChange={(e) => setFormData({ ...formData, level: e.target.value })}
                      />
                    </div>
                  )}
                  <div>
                    <label className="block font-medium text-text-secondary mb-1" htmlFor="student-learning-source">Nguồn học</label>
                    <Input
                      id="student-learning-source"
                      value={formData.program_metadata?.learning_source ?? ''}
                      onChange={(e) => setFormData((current) => ({
                        ...current,
                        program_metadata: { ...current.program_metadata, learning_source: e.target.value },
                      }))}
                    />
                  </div>
                  {!isJlptForm && <div>
                    <label className="block font-medium text-text-secondary mb-1">
                      Nội dung khóa học
                    </label>
                    <Input
                      placeholder="Ví dụ: Tiếng Nhật Kaiwa"
                      value={formData.course_content || ''}
                      onChange={(e) => setFormData({ ...formData, course_content: e.target.value })}
                    />
                  </div>}
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">Sale phụ trách</label>
                    <Input
                      placeholder="Tên hoặc Email nhân viên Sale/CSKH"
                      value={formData.sale_name || ''}
                      onChange={(e) => setFormData({ ...formData, sale_name: e.target.value })}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">
                      Trạng thái HV
                    </label>
                    <Input
                      placeholder="Ví dụ: Học viên chuẩn, Học thử, Tiềm năng..."
                      value={formData.student_source_status || ''}
                      onChange={(e) =>
                        setFormData({ ...formData, student_source_status: e.target.value })
                      }
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">
                      Ngày nộp học phí
                    </label>
                    <Input
                      type="date"
                      value={formData.paid_at || ''}
                      onChange={(e) => setFormData({ ...formData, paid_at: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">
                      Trạng thái thanh toán
                    </label>
                    <select
                      value={formData.payment_status || 'Đã đóng đủ'}
                      onChange={(e) => setFormData({ ...formData, payment_status: e.target.value })}
                      className="w-full text-xs px-3 py-2 bg-surface border border-border-strong rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/20"
                    >
                      <option value="Đã đóng đủ">Đã đóng đủ</option>
                      <option value="Đóng 1 phần">Đóng 1 phần</option>
                      <option value="Chưa đóng">Chưa đóng</option>
                      <option value="Nợ học phí">Nợ học phí</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">Tổng số buổi</label>
                    <Input
                      type="number"
                      min={1}
                      placeholder="30"
                      value={formData.total_sessions || ''}
                      onChange={(e) => setFormData({ ...formData, total_sessions: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">
                      Số buổi còn lại
                    </label>
                    <Input
                      type="number"
                      placeholder="30 (hoặc âm nợ)"
                      value={formData.external_remaining_sessions ?? ''}
                      onChange={(e) =>
                        setFormData({ ...formData, external_remaining_sessions: e.target.value })
                      }
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">
                      Tổng số buổi đã học năm trước
                    </label>
                    <Input
                      type="number"
                      placeholder="Ví dụ: 35"
                      value={formData.attended_previous_years ?? ''}
                      onChange={(e) =>
                        setFormData({ ...formData, attended_previous_years: e.target.value })
                      }
                    />
                    {(() => {
                      const rawPrev = (formData.program_metadata as any)
                        ?.attended_previous_years_raw;
                      if (
                        rawPrev !== undefined &&
                        rawPrev !== null &&
                        String(rawPrev).trim() !== ''
                      ) {
                        const rawStr = String(rawPrev).trim();
                        return (
                          <div
                            className="mt-1 text-[11px] text-text-muted truncate"
                            title={rawStr}
                          >
                            Nguyên bản Sheet (Cột AI): <strong className="text-text-secondary">{rawStr}</strong>
                          </div>
                        );
                      }
                      return null;
                    })()}
                  </div>
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">Mô hình lớp</label>
                    <select
                      value={formData.class_model || 'Nhóm'}
                      onChange={(e) => setFormData({ ...formData, class_model: e.target.value })}
                      className="w-full text-xs px-3 py-2 bg-surface border border-border-strong rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/20"
                    >
                      <option value="Nhóm">Nhóm</option>
                      <option value="1:1">1:1 (Kèm 1-1)</option>
                      <option value="1:2">1:2</option>
                      {isJlptForm && <option value="Video">Video</option>}
                      {formData.class_model && !['Nhóm', '1:1', '1:2', ...(isJlptForm ? ['Video'] : [])].includes(formData.class_model) &&
                        <option value={formData.class_model}>{formData.class_model}</option>}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-text-secondary mb-1">Ghi chú</label>
                  <textarea
                    rows={2}
                    placeholder="Ghi chú từ bộ phận Sale về học viên này..."
                    value={formData.sales_note || ''}
                    onChange={(e) => setFormData({ ...formData, sales_note: e.target.value })}
                    className="w-full text-xs p-2.5 bg-surface border border-border-strong rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </div>
            )}

            {/* TAB 3: LỚP HỌC & LỊCH HỌC */}
            {formModalTab === 'class' && (
              <div className="space-y-4 pt-1 animate-fadeIn text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">Tên lớp học</label>
                    <Input
                      placeholder="Ví dụ: Lớp N5 - K01 (246 Sáng)"
                      value={formData.class_name || ''}
                      onChange={(e) => setFormData({ ...formData, class_name: e.target.value })}
                    />
                  </div>
                  {(['code', 'name'] as const).map((by) => (
                    <TeacherLookupInput
                      key={by}
                      by={by}
                      value={formData[`teacher_${by}`] || ''}
                      teachers={teachersList}
                      loading={loadingTeachers}
                      onChange={(value) => {
                        const matches = teachersList.filter(
                          (teacher) => teacher[by].toLowerCase() === value.trim().toLowerCase()
                        );
                        const teacher = matches.length === 1 ? matches[0] : undefined;
                        setFormData((prev) => ({
                          ...prev,
                          ...(teacher && { teacher_code: teacher.code, teacher_name: teacher.name }),
                          [`teacher_${by}`]: value,
                        }));
                      }}
                      onSelect={(teacher) => setFormData((prev) => ({
                        ...prev,
                        teacher_code: teacher.code,
                        teacher_name: teacher.name,
                      }))}
                    />
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">
                      Ngày bắt đầu học
                    </label>
                    <Input
                      type="date"
                      value={formData.start_date || ''}
                      onChange={(e) => setFormData({ ...formData, start_date: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">
                      Ngày kết thúc / bảo lưu
                    </label>
                    <Input
                      type="date"
                      value={formData.end_date || ''}
                      onChange={(e) => setFormData({ ...formData, end_date: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">Trạng thái</label>
                    <select
                      value={formData.status || 'STUDYING'}
                      onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                      className="w-full text-xs px-3 py-2 bg-surface border border-border-strong rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/20"
                    >
                      <option value="WAITING_CLASS">Chờ lớp (WAITING_CLASS)</option>
                      <option value="STUDYING">Đang học (STUDYING)</option>
                      <option value="PAUSED">Bảo lưu (PAUSED)</option>
                      <option value="FINISHED">Kết thúc (FINISHED)</option>
                      <option value="UPCOMING">Sắp học (UPCOMING)</option>
                      <option value="NOT_STARTED">Chưa học (NOT_STARTED)</option>
                      <option value="CANCELLED">Đã hủy (CANCELLED)</option>
                    </select>
                  </div>
                  {isJlptForm && <div>
                    <label className="block font-medium text-text-secondary mb-1" htmlFor="jlpt-active-state">Tình trạng tài khoản</label>
                    <select
                      id="jlpt-active-state"
                      value={formData.program_metadata?.active_state || ''}
                      onChange={(event) => setFormData((current) => ({
                        ...current,
                        program_metadata: { ...current.program_metadata, active_state: event.target.value || null },
                      }))}
                      className="w-full text-xs px-3 py-2 bg-surface border border-border-strong rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/20"
                    >
                      <option value="">Chưa có trạng thái</option>
                      <option value="Active">Active</option>
                      <option value="Deactive">Deactive</option>
                      {formData.program_metadata?.active_state && !['Active', 'Deactive'].includes(formData.program_metadata.active_state) &&
                        <option value={formData.program_metadata.active_state}>{formData.program_metadata.active_state}</option>}
                    </select>
                  </div>}
                </div>

                {/* 2 cột chuẩn hóa: Giờ học, Buổi học */}
                <div className="p-3.5 bg-blue-50/50 rounded-xl border border-blue-200/80">
                  <h5 className="font-bold text-blue-900 mb-2.5 flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-blue-600" />
                    <span>Khung thời gian & Buổi học trong tuần</span>
                  </h5>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-text-secondary mb-1">Giờ học</label>
                      <Input
                        placeholder="Ví dụ: 20h00, 19h30..."
                        value={formData.start_time || ''}
                        onChange={(e) => setFormData({ ...formData, start_time: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-text-secondary mb-1">
                        Buổi học
                      </label>
                      <Input
                        placeholder="Ví dụ: 246, 357, Thứ 2-4-6..."
                        value={formData.schedule_pattern || ''}
                        onChange={(e) =>
                          setFormData({ ...formData, schedule_pattern: e.target.value })
                        }
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: BÁO CÁO & CSKH */}
            {formModalTab === 'care' && (
              <div className="space-y-4 pt-1 animate-fadeIn text-xs">
                <div>
                  <label className="block font-medium text-text-secondary mb-1 flex items-center gap-1">
                    <ExternalLink className="w-3.5 h-3.5 text-blue-600" />
                    <span>Đường dẫn Báo cáo học tập (Google Docs / Google Sheets)</span>
                  </label>
                  <Input
                    type="url"
                    placeholder="https://docs.google.com/spreadsheets/d/..."
                    value={formData.study_report_url || ''}
                    onChange={(e) =>
                      setFormData({ ...formData, study_report_url: e.target.value })
                    }
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-text-secondary mb-1 flex items-center gap-1">
                      <PhoneCall className="w-3.5 h-3.5 text-blue-500" />
                      <span>Lịch hẹn gọi</span>
                    </label>
                    <Input
                      placeholder="Ví dụ: Hẹn gọi lại vào 15h thứ 6 để chốt lịch..."
                      value={formData.callback_note || ''}
                      onChange={(e) => setFormData({ ...formData, callback_note: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-text-secondary mb-1 flex items-center gap-1">
                      <Flame className="w-3.5 h-3.5 text-rose-500" />
                      <span>Điểm nóng / Vấn đề cần lưu ý</span>
                    </label>
                    <Input
                      placeholder="Ví dụ: Phụ huynh muốn đổi lịch, phàn nàn phát âm..."
                      value={formData.hot_issue_note || ''}
                      onChange={(e) => setFormData({ ...formData, hot_issue_note: e.target.value })}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">Ngày bàn giao</label>
                    <Input
                      type="date"
                      value={formData.handed_over_at || ''}
                      onChange={(e) =>
                        setFormData({ ...formData, handed_over_at: e.target.value })
                      }
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-text-secondary mb-1">
                      Ngày tạo tài khoản
                    </label>
                    <Input
                      type="date"
                      value={formData.account_created_at || ''}
                      onChange={(e) =>
                        setFormData({ ...formData, account_created_at: e.target.value })
                      }
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-text-secondary mb-1">
                    Nội dung chăm sóc học viên
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Ghi nhận thông tin phản hồi, nguyện vọng học tập..."
                    value={formData.exchange_info || ''}
                    onChange={(e) => setFormData({ ...formData, exchange_info: e.target.value })}
                    className="w-full text-xs p-2.5 bg-surface border border-border-strong rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>

                <div>
                  <label className="block font-medium text-text-secondary mb-1">
                    Chăm sóc sau kết thúc khóa học
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Đánh giá kết quả cuối khóa, phương án tái tục hoặc giới thiệu..."
                    value={formData.post_course_care || ''}
                    onChange={(e) => setFormData({ ...formData, post_course_care: e.target.value })}
                    className="w-full text-xs p-2.5 bg-surface border border-border-strong rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </div>
            )}

            {/* FORM FOOTER CONTROLS */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-border mt-6">
              {/* Tab Step Controls */}
              <div className="flex items-center gap-1.5">
                {formModalTab !== 'profile' && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      if (formModalTab === 'course') setFormModalTab('profile');
                      else if (formModalTab === 'class') setFormModalTab('course');
                      else if (formModalTab === 'care') setFormModalTab('class');
                    }}
                    leftIcon={<ChevronLeft className="w-3.5 h-3.5" />}
                  >
                    Quay lại
                  </Button>
                )}
                {formModalTab !== 'care' && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      if (formModalTab === 'profile') setFormModalTab('course');
                      else if (formModalTab === 'course') setFormModalTab('class');
                      else if (formModalTab === 'class') setFormModalTab('care');
                    }}
                    rightIcon={<ChevronRight className="w-3.5 h-3.5" />}
                  >
                    Tiếp theo
                  </Button>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsModalOpen(false)}
                >
                  Hủy bỏ
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  isLoading={submitting}
                  leftIcon={<CheckCircle2 className="w-4 h-4" />}
                  className="px-5 font-bold shadow-md shadow-blue-500/20"
                >
                  {editingStudent ? 'Cập nhật hồ sơ' : 'Lưu học viên mới'}
                </Button>
              </div>
            </div>
          </form>
        </Modal>
      )}
    </PageContainer>
  );
};
