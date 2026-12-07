import React from 'react';
import { Check, FileText } from 'lucide-react';
import { Attendance, AttendanceStatus, ClassSession } from '../types/classes.types';

export type CellWorkflowCategory =
  | 'ADMIN_RESOLVED'
  | 'CONFLICT'
  | 'MATCHED'
  | 'PENDING_ONE_SIDE'
  | 'SESSION_UNMARKED';

export type MatrixCellFilter =
  | 'ALL'
  | 'CONFLICT'
  | 'PENDING_ONE_SIDE'
  | 'MATCHED'
  | 'ADMIN_RESOLVED';

export const ATTENDANCE_CODE_CONFIG: Record<
  AttendanceStatus,
  {
    label: string;
    short: string;
    solidBg: string;
    solidText: string;
    solidBorder: string;
    dashedBg: string;
    dashedText: string;
    dashedBorder: string;
  }
> = {
  ATTENDED: {
    label: 'Có mặt',
    short: '1',
    solidBg: 'bg-emerald-100 hover:bg-emerald-200',
    solidText: 'text-emerald-900 font-extrabold',
    solidBorder: 'border-emerald-400',
    dashedBg: 'bg-emerald-50/80 hover:bg-emerald-100/80',
    dashedText: 'text-emerald-800 font-bold',
    dashedBorder: 'border-dashed border-emerald-500',
  },
  ABSENT_APPROVED_A: {
    label: 'Nghỉ phép (A)',
    short: 'A',
    solidBg: 'bg-amber-100 hover:bg-amber-200',
    solidText: 'text-amber-900 font-extrabold',
    solidBorder: 'border-amber-400',
    dashedBg: 'bg-amber-50/80 hover:bg-amber-100/80',
    dashedText: 'text-amber-800 font-bold',
    dashedBorder: 'border-dashed border-amber-500',
  },
  LEAVE_B: {
    label: 'Bảo lưu (B)',
    short: 'B',
    solidBg: 'bg-blue-100 hover:bg-blue-200',
    solidText: 'text-blue-900 font-extrabold',
    solidBorder: 'border-blue-400',
    dashedBg: 'bg-blue-50/80 hover:bg-blue-100/80',
    dashedText: 'text-blue-800 font-bold',
    dashedBorder: 'border-dashed border-blue-500',
  },
  ABSENT_UNAPPROVED_C: {
    label: 'Nghỉ sai QĐ (C)',
    short: 'C',
    solidBg: 'bg-rose-100 hover:bg-rose-200',
    solidText: 'text-rose-900 font-extrabold',
    solidBorder: 'border-rose-400',
    dashedBg: 'bg-rose-50/80 hover:bg-rose-100/80',
    dashedText: 'text-rose-800 font-bold',
    dashedBorder: 'border-dashed border-rose-500',
  },
  TEACHER_ABSENT_D: {
    label: 'GV nghỉ (D)',
    short: 'D',
    solidBg: 'bg-red-200 hover:bg-red-300',
    solidText: 'text-red-950 font-extrabold',
    solidBorder: 'border-red-500',
    dashedBg: 'bg-red-50/80 hover:bg-red-100/80',
    dashedText: 'text-red-800 font-bold',
    dashedBorder: 'border-dashed border-red-500',
  },
  TECH_ERROR_E: {
    label: 'Lỗi kỹ thuật (E)',
    short: 'E',
    solidBg: 'bg-slate-200 hover:bg-slate-300',
    solidText: 'text-text-primary font-extrabold',
    solidBorder: 'border-slate-400',
    dashedBg: 'bg-surface-muted/80 hover:bg-slate-200/80',
    dashedText: 'text-text-secondary font-bold',
    dashedBorder: 'border-dashed border-slate-500',
  },
};

export function AttendanceSideStatus({
  sessions,
  readStatus,
}: {
  sessions: ClassSession[];
  readStatus: (session: ClassSession) => AttendanceStatus | null | undefined;
}) {
  if (sessions.length === 0) return <span className="text-xs text-text-muted">—</span>;

  return (
    <div className="flex flex-col items-center gap-1">
      {sessions.map((session, index) => {
        const status = readStatus(session);
        const config = status && ATTENDANCE_CODE_CONFIG[status];
        return (
          <div key={session.id} className="inline-flex items-center gap-1.5 whitespace-nowrap">
            {sessions.length > 1 && <span className="text-[10px] text-text-muted">Ca {index + 1}</span>}
            {config ? (
              <span className={`rounded-md border px-1.5 py-0.5 text-[10px] ${config.dashedBg} ${config.dashedText} ${config.solidBorder}`}>
                {config.short} · {config.label}
              </span>
            ) : <span className="text-xs text-text-muted">—</span>}
          </div>
        );
      })}
    </div>
  );
}

export interface ClassifiedSessionAttendance {
  category: CellWorkflowCategory;
  /** Finalized status when category is MATCHED or ADMIN_RESOLVED */
  finalStatus?: AttendanceStatus;
  /** Provisional status when category is PENDING_ONE_SIDE */
  provisionalStatus?: AttendanceStatus;
  provisionalSide?: 'GV' | 'CS';
  teacherStatus?: AttendanceStatus;
  csStatus?: AttendanceStatus;
  hasNote: boolean;
  /** Short text displayed inside the badge (without Ca prefix) */
  badgeText: string;
  /** Human-readable workflow status description for tooltip & drawer */
  workflowSummary: string;
}

/**
 * Canonical classifier for a ClassSession's attendance record.
 * Never treats placeholder `att.status = 'ATTENDED'` as a mark when both
 * `teacher_status` and `cs_status` are null and `reconciliation_state` is not FINAL.
 */
export function classifySessionAttendance(
  att: Attendance | undefined,
): ClassifiedSessionAttendance {
  const tSt = (att?.teacher_status as AttendanceStatus | null | undefined) || undefined;
  const csSt = (att?.cs_status as AttendanceStatus | null | undefined) || undefined;
  const recState = att?.reconciliation_state;
  const hasNote = Boolean(
    att?.lesson_topic?.trim() || att?.teacher_note?.trim() || att?.cs_note?.trim(),
  );

  // 1. Admin / Quản lý đã chốt phân xử (RESOLVED)
  if (recState === 'RESOLVED' || Boolean(att?.resolved_by_id)) {
    const finalStatus = (att?.status || csSt || tSt || 'ATTENDED') as AttendanceStatus;
    const cfg = ATTENDANCE_CODE_CONFIG[finalStatus];
    return {
      category: 'ADMIN_RESOLVED',
      finalStatus,
      teacherStatus: tSt,
      csStatus: csSt,
      hasNote,
      badgeText: cfg.short,
      workflowSummary: `Admin đã chốt: ${cfg.short} · ${cfg.label}`,
    };
  }

  // 2. Hai bên chấm lệch nhau (CONFLICT)
  if (recState === 'CONFLICT' || Boolean(tSt && csSt && tSt !== csSt)) {
    const tShort = tSt ? ATTENDANCE_CODE_CONFIG[tSt].short : '?';
    const csShort = csSt ? ATTENDANCE_CODE_CONFIG[csSt].short : '?';
    return {
      category: 'CONFLICT',
      teacherStatus: tSt,
      csStatus: csSt,
      hasNote,
      badgeText: `${tShort}≠${csShort}`,
      workflowSummary: `Hai bên lệch (GV: ${tShort} · CSKH: ${csShort}) — Chờ Admin chốt`,
    };
  }

  // 3. Hai bên đã khớp (MATCHED)
  if (
    (recState === 'MATCHED' && Boolean(tSt || csSt || att?.status)) ||
    Boolean(tSt && csSt && tSt === csSt)
  ) {
    const finalStatus = (tSt || csSt || att?.status || 'ATTENDED') as AttendanceStatus;
    const cfg = ATTENDANCE_CODE_CONFIG[finalStatus];
    return {
      category: 'MATCHED',
      finalStatus,
      teacherStatus: tSt,
      csStatus: csSt,
      hasNote,
      badgeText: cfg.short,
      workflowSummary: `Đã khớp 2 bên: ${cfg.short} · ${cfg.label}`,
    };
  }

  // 4. Mới 1 bên chấm (GV hoặc CSKH) — đang chờ bên còn lại
  if (tSt && !csSt) {
    const cfg = ATTENDANCE_CODE_CONFIG[tSt];
    return {
      category: 'PENDING_ONE_SIDE',
      provisionalStatus: tSt,
      provisionalSide: 'GV',
      teacherStatus: tSt,
      csStatus: undefined,
      hasNote,
      badgeText: `GV:${cfg.short}`,
      workflowSummary: `Mới GV chấm (${cfg.short} · ${cfg.label}) — Chờ CSKH chấm`,
    };
  }

  if (!tSt && csSt) {
    const cfg = ATTENDANCE_CODE_CONFIG[csSt];
    return {
      category: 'PENDING_ONE_SIDE',
      provisionalStatus: csSt,
      provisionalSide: 'CS',
      teacherStatus: undefined,
      csStatus: csSt,
      hasNote,
      badgeText: `CS:${cfg.short}`,
      workflowSummary: `Mới CSKH chấm (${cfg.short} · ${cfg.label}) — Chờ GV chấm`,
    };
  }

  // 5. Đã có ca học nhưng CẢ GV & CSKH đều chưa chấm (bao gồm cả AUTO_SCHEDULE / chỉ mới ghi chú)
  return {
    category: 'SESSION_UNMARKED',
    teacherStatus: undefined,
    csStatus: undefined,
    hasNote,
    badgeText: '–',
    workflowSummary: 'Chưa điểm danh',
  };
}

/**
 * Build rich tooltip for a monthly session badge.
 */
export function buildSessionBadgeTooltip(params: {
  sessionNumber: number;
  session?: ClassSession;
  att?: Attendance;
  classified: ClassifiedSessionAttendance;
}): string {
  const { sessionNumber, session, att, classified } = params;
  const tCfg = classified.teacherStatus
    ? ATTENDANCE_CODE_CONFIG[classified.teacherStatus]
    : null;
  const csCfg = classified.csStatus
    ? ATTENDANCE_CODE_CONFIG[classified.csStatus]
    : null;

  const lines: string[] = [
    `Ca ${sessionNumber}${session?.start_time ? ` (${session.start_time})` : ''}: ${classified.workflowSummary}`,
    `• Giáo viên: ${tCfg ? `${tCfg.short} · ${tCfg.label}` : 'Chưa chấm'}`,
    `• CSKH: ${csCfg ? `${csCfg.short} · ${csCfg.label}` : 'Chưa chấm'}`,
  ];

  if (att?.lesson_topic?.trim()) {
    lines.push(`• Bài học: ${att.lesson_topic.trim()}`);
  }
  if (att?.teacher_note?.trim()) {
    lines.push(`• Ghi chú GV: ${att.teacher_note.trim()}`);
  }
  if (att?.cs_note?.trim()) {
    lines.push(`• Ghi chú CSKH: ${att.cs_note.trim()}`);
  }
  if (att?.resolution_note?.trim()) {
    lines.push(`• Ghi chú chốt Admin: ${att.resolution_note.trim()}`);
  }
  lines.push('👉 Nhấn để xem chi tiết / cập nhật điểm danh');
  return lines.join('\n');
}

interface MonthlyAttendanceCellProps {
  id?: string;
  sessions: ClassSession[];
  getAttendance: (session: ClassSession) => Attendance | undefined;
  studentName: string;
  dateLabel: string;
  onOpenSession: (sessionNumber: number) => void;
  teacherOnlyView?: boolean;
}

export const MonthlyAttendanceCell: React.FC<MonthlyAttendanceCellProps> = ({
  id,
  sessions,
  getAttendance,
  studentName,
  dateLabel,
  onOpenSession,
  teacherOnlyView = false,
}) => {
  const entries = sessions.map((session, index) => {
    const att = getAttendance(session);
    const classified = classifySessionAttendance(att);
    return {
      session,
      sessionNumber: index + 1,
      att,
      hasNote: classified.hasNote,
      marked: teacherOnlyView ? Boolean(att?.teacher_status) : classified.category !== 'SESSION_UNMARKED',
    };
  });
  const marked = entries.filter((entry) => entry.marked);
  const noteEntry = marked.length === 0 ? entries.find((entry) => entry.hasNote) : undefined;
  const displayed = noteEntry ? [noteEntry] : marked;

  return (
    <div id={id} className="flex min-h-9 w-full min-w-[64px] flex-wrap items-center justify-center gap-1 px-1 py-1">
      {displayed.length === 0 ? (
        <span className="text-xs font-bold text-text-muted" role="img" title="Chưa điểm danh" aria-label="Chưa điểm danh">–</span>
      ) : displayed.map(({ session, sessionNumber, att }) => (
        <MonthlySessionBadge
          key={session.id}
          id={id ? `${id}-ca-${sessionNumber}` : undefined}
          session={session}
          sessionNumber={sessionNumber}
          totalSessionsInDay={noteEntry ? 1 : sessions.length}
          att={att}
          studentName={studentName}
          dateLabel={dateLabel}
          teacherOnlyView={teacherOnlyView}
          onClick={() => onOpenSession(sessionNumber)}
        />
      ))}
    </div>
  );
};

interface MonthlySessionBadgeProps {
  id?: string;
  session: ClassSession;
  sessionNumber: number;
  totalSessionsInDay: number;
  att?: Attendance;
  studentName: string;
  dateLabel: string;
  onClick: () => void;
  teacherOnlyView?: boolean;
}

const MonthlySessionBadge: React.FC<MonthlySessionBadgeProps> = ({
  id,
  session,
  sessionNumber,
  totalSessionsInDay,
  att,
  studentName,
  dateLabel,
  onClick,
  teacherOnlyView = false,
}) => {
  const teacherStatus = (att?.teacher_status as AttendanceStatus | null | undefined) || undefined;
  const classified = teacherOnlyView ? undefined : classifySessionAttendance(att);
  const teacherCfg = teacherStatus ? ATTENDANCE_CODE_CONFIG[teacherStatus] : null;
  const teacherSummary = teacherCfg
    ? `${teacherCfg.short} · ${teacherCfg.label}`
    : '– · Chưa điểm danh';
  const tooltip = teacherOnlyView
    ? [
        `Ca ${sessionNumber}${session?.start_time ? ` (${session.start_time})` : ''}: Trạng thái của tôi — ${teacherSummary}`,
        ...(att?.lesson_topic?.trim() ? [`• Bài học: ${att.lesson_topic.trim()}`] : []),
        ...(att?.teacher_note?.trim() ? [`• Ghi chú GV: ${att.teacher_note.trim()}`] : []),
        ...(att?.cs_note?.trim() ? [`• Ghi chú CSKH: ${att.cs_note.trim()}`] : []),
        '👉 Nhấn để xem chi tiết',
      ].join('\n')
    : buildSessionBadgeTooltip({
        sessionNumber,
        session,
        att,
        classified: classified!,
      });

  const showCaPrefix = totalSessionsInDay > 1;
  const caPrefix = showCaPrefix ? `C${sessionNumber}:` : '';

  let styleClasses = '';
  if (teacherOnlyView) {
    styleClasses = teacherCfg
      ? `${teacherCfg.solidBg} ${teacherCfg.solidText} ${teacherCfg.solidBorder}`
      : 'border-transparent text-text-muted font-bold hover:bg-surface-muted';
  } else if (classified?.category === 'ADMIN_RESOLVED' && classified.finalStatus) {
    const cfg = ATTENDANCE_CODE_CONFIG[classified.finalStatus];
    styleClasses = `${cfg.solidBg} ${cfg.solidText} ${cfg.solidBorder} ring-1 ring-violet-500/70`;
  } else if (classified?.category === 'MATCHED' && classified.finalStatus) {
    const cfg = ATTENDANCE_CODE_CONFIG[classified.finalStatus];
    styleClasses = `${cfg.solidBg} ${cfg.solidText} ${cfg.solidBorder}`;
  } else if (classified?.category === 'CONFLICT') {
    styleClasses =
      'bg-rose-50 hover:bg-rose-100 text-rose-800 border-2 border-rose-500 font-extrabold shadow-2xs';
  } else if (classified?.category === 'PENDING_ONE_SIDE' && classified.provisionalStatus) {
    const cfg = ATTENDANCE_CODE_CONFIG[classified.provisionalStatus];
    styleClasses = `${cfg.dashedBg} ${cfg.dashedText} ${cfg.dashedBorder}`;
  } else {
    styleClasses =
      'border-transparent text-text-muted font-bold hover:bg-surface-muted';
  }

  return (
    <button
      id={id}
      type="button"
      onClick={onClick}
      aria-label={`Xem chi tiết ${studentName} ngày ${dateLabel}, Ca ${sessionNumber}: ${teacherOnlyView ? teacherSummary : classified!.workflowSummary}`}
      title={tooltip}
      className={`relative inline-flex h-6 min-w-[26px] items-center justify-center gap-0.5 rounded-md border px-1.5 text-[10px] leading-none transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${styleClasses}`}
    >
      {/* Top-left badge for Admin Resolved */}
      {!teacherOnlyView && classified?.category === 'ADMIN_RESOLVED' && (
        <span
          className=" -ml-0.5 inline-flex h-3 w-3 shrink-0 items-center justify-center rounded-full bg-violet-600 text-white"
          aria-hidden="true"
        >
          <Check className="h-2 w-2 stroke-[3]" />
        </span>
      )}

      {/* Optional Ca prefix when a day has 2+ sessions */}
      {showCaPrefix && (
        <span className="text-[9px] font-bold opacity-75">{caPrefix}</span>
      )}

      {/* Main status text */}
      <span className="tracking-tight">{teacherOnlyView ? teacherCfg?.short || '–' : classified!.badgeText}</span>

      {/* Bottom-right indicator for Lesson Topic / Notes */}
      {(teacherOnlyView
        ? Boolean(att?.lesson_topic?.trim() || att?.teacher_note?.trim() || att?.cs_note?.trim())
        : classified!.hasNote) && (
        <span
          className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-white bg-indigo-600 shadow-2xs"
          aria-hidden="true"
        />
      )}
    </button>
  );
};

export interface AttendanceLegendCounts {
  conflict: number;
  pendingOneSide: number;
  matched: number;
  adminResolved: number;
}

export interface AttendanceMatrixLegendBarProps {
  activeFilter?: MatrixCellFilter;
  onFilterChange?: (filter: MatrixCellFilter) => void;
  counts?: AttendanceLegendCounts;
}

export const AttendanceMatrixLegendBar: React.FC<AttendanceMatrixLegendBarProps> = ({
  activeFilter = 'ALL',
  onFilterChange,
  counts,
}) => {
  const filterItems: Array<{
    key: MatrixCellFilter;
    label: string;
    count?: number;
    preview: React.ReactNode;
    desc: string;
  }> = [
    {
      key: 'ALL',
      label: 'Tất cả',
      preview: null,
      desc: 'Hiển thị toàn bộ học viên / lớp học',
    },
    {
      key: 'PENDING_ONE_SIDE',
      label: 'Mới 1 bên chấm',
      count: counts?.pendingOneSide,
      preview: (
        <span className="inline-flex h-5 items-center justify-center rounded border border-dashed border-emerald-500 bg-emerald-50 px-1 text-[9px] font-bold text-emerald-800">
          GV:1
        </span>
      ),
      desc: 'Mới Giáo viên (GV:...) hoặc CSKH (CS:...) chấm 1 phía, đang chờ bên còn lại xác nhận',
    },
    {
      key: 'CONFLICT',
      label: 'Hai bên lệch',
      count: counts?.conflict,
      preview: (
        <span className="inline-flex h-5 items-center justify-center rounded border-2 border-rose-500 bg-rose-50 px-1 text-[9px] font-extrabold text-rose-800">
          1≠C
        </span>
      ),
      desc: 'Giáo viên và CSKH chấm khác nhau — cần kiểm tra lại hoặc chờ Admin chốt',
    },
    {
      key: 'MATCHED',
      label: 'Đã khớp 2 bên',
      count: counts?.matched,
      preview: (
        <span className="inline-flex h-5 min-w-[22px] items-center justify-center rounded border border-emerald-400 bg-emerald-100 px-1.5 text-[10px] font-extrabold text-emerald-900">
          1
        </span>
      ),
      desc: 'Giáo viên và CSKH đã chấm trùng khớp kết quả',
    },
    {
      key: 'ADMIN_RESOLVED',
      label: 'Admin đã chốt',
      count: counts?.adminResolved,
      preview: (
        <span className="inline-flex h-5 items-center justify-center gap-0.5 rounded border border-emerald-400 bg-emerald-100 px-1 text-[10px] font-extrabold text-emerald-900 ring-1 ring-violet-500/70">
          <span className="inline-flex h-3 w-3 items-center justify-center rounded-full bg-violet-600 text-white">
            <Check className="h-2 w-2 stroke-[3]" />
          </span>
          1
        </span>
      ),
      desc: 'Đã được Admin / Quản lý phân xử chốt kết quả cuối cùng',
    },
  ];

  const Item = onFilterChange ? 'button' : 'span';

  return (
    <div className="flex flex-wrap items-center gap-1.5 border-t border-border/80 bg-surface-subtle/90 px-4 py-2.5 text-xs">
      <span className="text-[11px] font-bold text-text-secondary mr-1">
        Trạng thái ô điểm danh:
      </span>

      {filterItems.filter((item) => onFilterChange || item.key !== 'ALL').map((item) => {
        const isActive = activeFilter === item.key;
        return (
          <Item
            key={item.key}
            type={onFilterChange ? 'button' : undefined}
            aria-pressed={onFilterChange ? isActive : undefined}
            onClick={onFilterChange ? () => onFilterChange(isActive ? 'ALL' : item.key) : undefined}
            title={
              onFilterChange
                ? `${item.desc} — Nhấn để lọc nhanh`
                : item.desc
            }
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
              isActive
                ? 'border-primary bg-primary/10 text-primary shadow-2xs ring-1 ring-primary/30'
                : 'border-border bg-surface text-text-secondary'
            } ${onFilterChange ? 'cursor-pointer hover:border-border-strong hover:bg-surface-muted/70' : ''}`}
          >
            {item.preview}
            <span>{item.label}</span>
            {typeof item.count === 'number' && (
              <span
                className={`ml-0.5 rounded-full px-1.5 py-0.2 text-[10px] font-extrabold ${
                  item.key === 'CONFLICT' && item.count > 0
                    ? 'bg-rose-600 text-white'
                    : item.key === 'PENDING_ONE_SIDE' && item.count > 0
                    ? 'bg-amber-500 text-white'
                    : 'bg-surface-muted text-text-secondary'
                }`}
              >
                {item.count}
              </span>
            )}
          </Item>
        );
      })}

      {/* Note dot cue */}
      <span
        className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2 py-1 text-[11px] text-text-secondary"
        title="Ca học có nhập Nội dung bài học hoặc Ghi chú của Giáo viên / CSKH (rê chuột lên ô để xem nhanh)"
      >
        <span className="relative inline-flex h-4 w-5 items-center justify-center rounded border border-border-strong bg-surface-muted text-[9px] font-bold text-text-secondary">
          1
          <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-white bg-indigo-600" />
        </span>
        <FileText className="h-3 w-3 text-indigo-600" />
        <span>Có bài học / ghi chú</span>
      </span>
    </div>
  );
};
