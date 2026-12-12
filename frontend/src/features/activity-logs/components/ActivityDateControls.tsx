import { useRef } from 'react';
import { BoundedFilterField } from '../../../components/common/FilterRangeField';

type Preset = 'today' | '7d' | '30d' | 'custom';

function localDate(offsetDays = 0): string {
  const now = new Date();
  now.setDate(now.getDate() + offsetDays);
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function defaultActivityRange() {
  return { fromDate: localDate(-6), toDate: localDate() };
}

export function ActivityDateControls({
  fromDate,
  toDate,
  onChange,
}: {
  fromDate: string;
  toDate: string;
  onChange: (fromDate: string, toDate: string) => void;
}) {
  const dateControls = useRef<HTMLDivElement>(null);
  const today = localDate();
  const activePreset: Preset =
    fromDate === today && toDate === today
      ? 'today'
      : fromDate === localDate(-6) && toDate === today
        ? '7d'
        : fromDate === localDate(-29) && toDate === today
          ? '30d'
          : 'custom';

  const applyPreset = (preset: Preset) => {
    if (preset === 'today') onChange(today, today);
    if (preset === '7d') onChange(localDate(-6), today);
    if (preset === '30d') onChange(localDate(-29), today);
  };

  return (
    <div ref={dateControls} className="flex flex-wrap items-center justify-between gap-3 sm:w-full">
      <div className="flex flex-wrap gap-1.5" aria-label="Khoảng thời gian nhanh">
        {([
          ['today', 'Hôm nay'],
          ['7d', '7 ngày'],
          ['30d', '30 ngày'],
          ['custom', 'Tùy chỉnh'],
        ] as Array<[Preset, string]>).map(([value, label]) => (
          <button
            id={`activity-range-${value}`}
            key={value}
            type="button"
            aria-pressed={activePreset === value}
            onClick={() => {
              if (value === 'custom') dateControls.current?.querySelector<HTMLInputElement>('input[type="date"]')?.focus();
              else applyPreset(value);
            }}
            className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${activePreset === value ? 'border-primary-border bg-primary-soft text-primary' : 'border-border bg-surface text-text-secondary hover:bg-surface-muted'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <BoundedFilterField className="learning-filter-date" label="Ngày" inlineLabel from={fromDate} to={toDate} max={today} onChange={onChange} />
    </div>
  );
}
