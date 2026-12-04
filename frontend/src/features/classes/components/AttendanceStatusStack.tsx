import React from 'react';
import { AttendanceStatus, ClassSession } from '../types/classes.types';
import { ATTENDANCE_CODE_CONFIG } from './AttendanceCellBadge';

interface AttendanceStatusStackProps {
  id: string;
  studentName: string;
  sessions: ClassSession[];
  readStatus: (session: ClassSession) => AttendanceStatus | null | undefined;
  disabled?: boolean;
  onSelect: (session: ClassSession | undefined, caNumber: number, status: AttendanceStatus) => void | Promise<void>;
  onDelete: (session: ClassSession) => void | Promise<void>;
  renderMeta?: (session: ClassSession) => React.ReactNode;
}

const STATUS_OPTIONS: AttendanceStatus[] = [
  'ATTENDED',
  'ABSENT_APPROVED_A',
  'LEAVE_B',
  'ABSENT_UNAPPROVED_C',
  'TEACHER_ABSENT_D',
  'TECH_ERROR_E',
];

/** Shows all attendance codes directly; selecting a code creates/marks the session atomically. */
export const AttendanceStatusStack: React.FC<AttendanceStatusStackProps> = ({
  id,
  studentName,
  sessions,
  readStatus,
  disabled = false,
  onSelect,
  onDelete,
  renderMeta,
}) => {
  const sessionCount = Math.max(1, sessions.length);

  return (
    <div id={id} className="flex flex-col items-start gap-1.5">
      {Array.from({ length: sessionCount }, (_, index) => {
        const caNumber = index + 1;
        const session = sessions[index];
        const selected = session ? readStatus(session) : undefined;

        return (
          <div key={session?.id || `draft-${caNumber}`} className="flex flex-col items-start gap-1">
            <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-primary/40 bg-surface p-1 shadow-xs">
              <span className="shrink-0 px-1 text-[10px] font-extrabold text-primary">Ca {caNumber}:</span>
              {STATUS_OPTIONS.map((status) => {
                const config = ATTENDANCE_CODE_CONFIG[status];
                const isSelected = selected === status;
                return (
                  <button
                    key={status}
                    type="button"
                    disabled={disabled}
                    aria-label={`${config.label} Ca ${caNumber} cho ${studentName}`}
                    title={`${config.label} (Ca ${caNumber})`}
                    onClick={() => void onSelect(session, caNumber, status)}
                    className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-md border px-1.5 text-[10px] font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                      isSelected
                        ? `${config.solidBg} ${config.solidText} ${config.solidBorder} ring-2 ring-primary ring-offset-1`
                        : 'border-border/80 bg-surface-muted text-text-secondary hover:bg-surface hover:text-text-primary'
                    }`}
                  >
                    <span className="font-extrabold">{config.short}</span>
                    <span>{config.label.replace(/\s*\([A-E]\)$/, '')}</span>
                  </button>
                );
              })}
              {session && selected && (
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={`Xóa điểm danh Ca ${caNumber} của ${studentName}`}
                  title={`Xóa điểm danh Ca ${caNumber}`}
                  onClick={() => void onDelete(session)}
                  className="inline-flex h-6 shrink-0 items-center rounded-md px-1.5 text-[10px] font-bold text-text-muted hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                >
                  ×
                </button>
              )}
            </div>
            {session && renderMeta?.(session)}
          </div>
        );
      })}
    </div>
  );
};
