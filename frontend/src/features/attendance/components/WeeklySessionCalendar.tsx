import { CalendarDays, Clock } from 'lucide-react';
import { Badge } from '../../../components/ui/Badge';

const weekdayNames = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
const shortDate = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit' });
const byTime = new Intl.Collator('vi-VN', { numeric: true });

export function getCalendarWeek(date: Date): Date[] {
  const monday = date.getDate() - ((date.getDay() + 6) % 7);
  return Array.from({ length: 7 }, (_, index) =>
    new Date(date.getFullYear(), date.getMonth(), monday + index)
  );
}

export interface WeeklySessionCard {
  id: number;
  date: string;
  caNumber: number;
  startTime?: string | null;
  endTime?: string | null;
  className: string;
  model: string;
  participants: string;
  progress: 'complete' | 'partial' | 'pending' | 'cancelled';
  status: string;
  lesson?: string | null;
}

const progressStyles = {
  complete: { label: 'Đã chấm đủ', variant: 'success', card: 'border-success-border bg-success-soft/60 hover:bg-success-soft' },
  partial: { label: 'Chấm thiếu', variant: 'warning', card: 'border-warning-border bg-warning-soft/60 hover:bg-warning-soft' },
  pending: { label: 'Chưa chấm', variant: 'danger', card: 'border-danger-border bg-danger-soft/60 hover:bg-danger-soft' },
  cancelled: { label: 'Đã hủy', variant: 'neutral', card: 'border-border bg-surface hover:bg-surface-muted' },
} as const;

interface WeeklySessionCalendarProps {
  days: Date[];
  dateKey: (date: Date) => string;
  sessions: WeeklySessionCard[];
  onSelect: (sessionId: number) => void;
  title?: string;
  emptyDay?: string;
  hideEmptyDays?: boolean;
}

export function WeeklySessionCalendar({
  days, dateKey, sessions, onSelect,
  title = 'Thời khóa biểu tuần', emptyDay = 'Trống lịch', hideEmptyDays = false,
}: WeeklySessionCalendarProps) {
  const sessionsByDay = new Map<string, WeeklySessionCard[]>();
  for (const session of sessions) {
    const items = sessionsByDay.get(session.date) ?? [];
    items.push(session);
    sessionsByDay.set(session.date, items);
  }

  const today = dateKey(new Date());
  const showCancelled = sessions.some((session) => session.progress === 'cancelled');
  const visibleDays = hideEmptyDays ? days.filter((day) => sessionsByDay.has(dateKey(day))) : days;

  return (
    <section data-testid="sessions-timetable-view" className="min-w-0 p-3.5" aria-label={title}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
        <h2 className="flex items-center gap-2 text-xs font-bold text-text-primary">
          <CalendarDays className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          {title} ({shortDate.format(days[0])} – {shortDate.format(days[days.length - 1])})
        </h2>
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(progressStyles).map(([progress, { label, variant }]) => (
            (progress !== 'cancelled' || showCancelled) && (
              <Badge key={progress} variant={variant} size="sm" dot>{label}</Badge>
            )
          ))}
        </div>
      </div>

      {visibleDays.length === 0 && <p className="py-8 text-center text-sm text-text-secondary">{emptyDay}</p>}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-7">
        {visibleDays.map((day) => {
          const date = dateKey(day);
          const isToday = date === today;
          const items = sessionsByDay.get(date) ?? [];
          items.sort((a, b) => byTime.compare(a.startTime || '99:99', b.startTime || '99:99'));

          return (
            <div key={date} data-testid={`timetable-day-${date}`} className={`flex min-w-0 flex-col rounded-xl border lg:min-h-[220px] ${isToday ? 'border-primary bg-primary-soft/20' : 'border-border bg-surface-subtle/50'}`}>
              <h3 aria-current={isToday ? 'date' : undefined} className={`flex flex-wrap items-center justify-between gap-x-1 rounded-t-xl border-b px-2.5 py-2 text-xs font-bold ${isToday ? 'border-primary bg-primary text-white' : 'border-border bg-surface-muted text-text-primary'}`}>
                <span>{weekdayNames[day.getDay()]}</span>
                <span className="tabular-nums">{shortDate.format(day)}</span>
              </h3>
              <div className="flex-1 space-y-2 p-2">
                {items.length === 0 && <p className="px-1 py-1 text-center text-xs text-text-muted lg:py-6">{emptyDay}</p>}
                {items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`timetable-chip-${item.id}`}
                    onClick={() => onSelect(item.id)}
                    className={`w-full min-w-0 rounded-lg border p-2 text-left text-text-primary transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${progressStyles[item.progress].card}`}
                  >
                    <span className="flex flex-wrap items-center justify-between gap-x-1 gap-y-0.5 text-xs font-semibold">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                        {item.startTime || item.endTime ? `${item.startTime || '—'} – ${item.endTime || '—'}` : 'Chưa xếp giờ'}
                      </span>
                      <span className="text-text-secondary">Ca {item.caNumber} · {item.model}</span>
                    </span>
                    <span className="mt-1 block break-words text-xs font-bold">{item.className}</span>
                    <span className="mt-1 block break-words text-xs text-text-secondary">{item.participants}</span>
                    <span className="block break-words text-xs font-semibold">{item.status}</span>
                    {item.lesson && <span className="mt-1 block truncate text-xs text-text-secondary" title={item.lesson}>{item.lesson}</span>}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
