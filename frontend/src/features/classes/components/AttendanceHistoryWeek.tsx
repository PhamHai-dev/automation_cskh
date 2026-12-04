import { Badge } from '../../../components/ui/Badge';
import type { Attendance, ClassSession } from '../types/classes.types';
import { classifySessionAttendance, ATTENDANCE_CODE_CONFIG } from './AttendanceCellBadge';

interface HistoryRow {
  key: string;
  dateStr: string;
  session: ClassSession;
  caNumber: number;
  className: string;
  teacherName?: string | null;
  student: { full_name: string };
  att?: Attendance;
}

export function AttendanceHistoryWeek({ dates, rows, teacherOnly, byStudent = false, csOnly = false }: {
  dates: string[];
  rows: HistoryRow[];
  teacherOnly: boolean;
  byStudent?: boolean;
  csOnly?: boolean;
}) {
  const days = new Map<string, Map<string, HistoryRow[]>>();
  for (const row of rows) {
    const sessions = days.get(row.dateStr) ?? new Map<string, HistoryRow[]>();
    const key = byStudent ? row.key : String(row.session.id);
    const roster = sessions.get(key) ?? [];
    roster.push(row);
    sessions.set(key, roster);
    days.set(row.dateStr, sessions);
  }

  const statusLabel = (status: keyof typeof ATTENDANCE_CODE_CONFIG | null | undefined) =>
    status ? ATTENDANCE_CODE_CONFIG[status]?.label ?? status : 'Chưa chấm';

  if (dates.length === 0) {
    return <p className="p-6 text-center text-sm text-text-muted">Tuần này không có ca trong phạm vi đang xem.</p>;
  }

  return (
    <div className="grid grid-cols-1 gap-2.5 p-3.5 sm:grid-cols-2 lg:grid-cols-7" aria-label="Lịch sử điểm danh theo tuần">
      {dates.map(date => {
        const sessions = [...(days.get(date)?.values() ?? [])].sort(([a], [b]) =>
          (a.session.start_time || '99:99').localeCompare(b.session.start_time || '99:99') ||
          (byStudent ? a.student.full_name.localeCompare(b.student.full_name, 'vi') : 0) ||
          a.caNumber - b.caNumber || a.className.localeCompare(b.className, 'vi'),
        );
        const renderCard = (roster: HistoryRow[]) => {
          const { session, className, teacherName, caNumber, student, att } = roster[0];
          const status = classifySessionAttendance(att);
          const marked = roster.filter(({ att: attendance }) => {
            const mark = classifySessionAttendance(attendance);
            return teacherOnly ? mark.teacherStatus : csOnly ? mark.csStatus : mark.teacherStatus || mark.csStatus || mark.finalStatus;
          }).length;
          const label = session.status === 'CANCELLED' ? 'Đã hủy' : byStudent
            ? teacherOnly ? statusLabel(status.teacherStatus) : csOnly ? `CSKH · ${statusLabel(status.csStatus)}` : status.workflowSummary
            : `${teacherOnly ? 'Tôi đã chấm' : csOnly ? 'CSKH đã chấm' : 'Có điểm danh'} ${marked}/${roster.length}`;
          const tone = session.status === 'CANCELLED' || teacherOnly || !byStudent ? 'neutral'
            : status.category === 'CONFLICT' ? 'danger' : status.category === 'PENDING_ONE_SIDE' ? 'warning'
            : status.finalStatus ? 'success' : 'neutral';
          const time = session.start_time?.slice(0, 5) || `Ca ${caNumber}`;
          return (
            <details key={byStudent ? roster[0].key : session.id} className="rounded-lg border border-border bg-surface">
              <summary className="cursor-pointer break-words rounded-lg p-2 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                <span className="font-semibold">{byStudent ? student.full_name : `${time} · ${className}`}</span>
                {byStudent && <span className="mt-1 block text-text-secondary">{time} · {className}</span>}
                {!teacherOnly && teacherName && <span className="mt-1 block text-text-secondary">{teacherName}</span>}
                <span className="mt-1 block"><Badge variant={tone} className="max-w-full !whitespace-normal">{label}</Badge></span>
              </summary>
              <ul className="divide-y divide-border border-t border-border">
                {roster.map(({ key, student: learner, att: attendance }) => {
                  const { teacherStatus, csStatus, workflowSummary } = classifySessionAttendance(attendance);
                  return (
                    <li key={key} className="space-y-1 break-words p-2 text-xs">
                      {!byStudent && <p className="font-semibold">{learner.full_name}</p>}
                      {csOnly && <p>CSKH · {statusLabel(csStatus)}</p>}
                      <p>{teacherOnly ? statusLabel(teacherStatus) : `GV · ${statusLabel(teacherStatus)}`}</p>
                      {!teacherOnly && <>
                        {!csOnly && <p>CSKH · {statusLabel(csStatus)}</p>}
                        <p>{workflowSummary}</p>
                      </>}
                      {attendance?.lesson_topic && <p>{attendance.lesson_topic}</p>}
                      {attendance?.teacher_note && <p>Ghi chú GV · {attendance.teacher_note}</p>}
                      {attendance?.cs_note && <p>Ghi chú CSKH · {attendance.cs_note}</p>}
                    </li>
                  );
                })}
              </ul>
            </details>
          );
        };
        return (
          <section key={date} className="min-w-0 rounded-xl border border-border bg-surface-muted/30">
            <h3 className="border-b border-border px-3 py-2 text-sm font-semibold">
              <time dateTime={date}>{new Date(`${date}T12:00:00`).toLocaleDateString('vi-VN', {
                weekday: 'short', day: '2-digit', month: '2-digit',
              })}</time>
            </h3>
            <div className="space-y-2 p-2">
              {sessions.length === 0 && <p className="px-1 py-2 text-xs text-text-muted">Không có ca</p>}
              {sessions.slice(0, 4).map(renderCard)}
              {sessions.length > 4 && (
                <details className="rounded-lg border border-border bg-surface p-2">
                  <summary className="cursor-pointer text-xs font-semibold text-primary">Xem thêm {sessions.length - 4} {byStudent ? 'buổi' : 'ca'}</summary>
                  <div className="mt-2 space-y-2">{sessions.slice(4).map(renderCard)}</div>
                </details>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
