import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PeriodPickerProps {
  id: string;
  label: string;
  value: string;
  className?: string;
  type?: 'date' | 'month';
  isDay?: boolean;
  onChange: (value: string) => void;
  onStep: (delta: number) => void;
}

export function PeriodPicker({ id, label, value, className = '', type = 'date', isDay = true, onChange, onStep }: PeriodPickerProps): React.ReactElement {
  return (
    <div className={`inline-flex max-w-full items-center gap-1 rounded-xl border border-border bg-surface p-1 ${className}`} data-display-control="date">
      <button id={id + "-prev"} type="button" onClick={() => onStep(-1)} aria-label={isDay ? 'Ngày hôm trước' : 'Kỳ trước'} className="rounded-lg p-1.5 text-text-secondary hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-primary/30"><ChevronLeft className="h-4 w-4" /></button>
      <input id={id + "-value"} type={type} value={value}
        aria-label={label}
        onChange={event => { if (event.target.value) onChange(event.target.value); }} className="min-w-0 flex-1 rounded-lg border-0 bg-transparent px-1 py-1 text-xs font-bold text-text-primary outline-none focus:ring-2 focus:ring-primary/30" />
      <button id={id + "-next"} type="button" onClick={() => onStep(1)} aria-label={isDay ? 'Ngày hôm sau' : 'Kỳ sau'} className="rounded-lg p-1.5 text-text-secondary hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-primary/30"><ChevronRight className="h-4 w-4" /></button>
    </div>
  );
}
