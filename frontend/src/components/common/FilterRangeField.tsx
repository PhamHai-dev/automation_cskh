import React from 'react';
import { ArrowRight } from 'lucide-react';

export type FilterOperator = 'EXACT' | 'RANGE';

interface FilterRangeFieldProps {
  label: string;
  type: 'date' | 'number';
  operator: FilterOperator;
  value: string;
  end: string;
  onOperatorChange: (operator: FilterOperator) => void;
  onChange: (value: string) => void;
  onEndChange: (value: string) => void;
  min?: string;
  max?: string;
  className?: string;
  inlineLabel?: boolean;
}

const controlClass = 'h-9 min-w-0 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/30';

export function FilterRangeField({
  label, type, operator, value, end, onOperatorChange, onChange, onEndChange, min, max, className = '', inlineLabel = false,
}: FilterRangeFieldProps) {
  const isRange = operator === 'RANGE';
  return (
    <fieldset className={`filter-range-field min-w-0 ${className}`} data-operator={operator}>
      <legend className={inlineLabel ? 'sr-only' : 'mb-1 text-xs font-semibold text-text-secondary'}>{label}</legend>
      <div className="filter-range-controls">
        {inlineLabel && <span aria-hidden="true" className="whitespace-nowrap text-xs font-semibold text-text-secondary">{label}</span>}
        <select
          aria-label={`Cách lọc ${label.toLowerCase()}`}
          className={controlClass}
          value={operator}
          onChange={(event) => onOperatorChange(event.target.value as FilterOperator)}
        >
          <option value="EXACT">Bằng</option>
          <option value="RANGE">Từ … đến</option>
        </select>
        <div className="filter-range-values">
          <input
            aria-label={isRange ? `${label} từ` : label}
            className={controlClass}
            type={type}
            min={min}
            max={(isRange && end) || max}
            placeholder={type === 'number' ? (isRange ? 'Từ' : 'Giá trị') : undefined}
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
          {isRange && (
            <>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-text-muted" aria-hidden="true" />
              <input
                aria-label={`${label} đến`}
                className={controlClass}
                type={type}
                min={value || min}
                max={max}
                placeholder={type === 'number' ? 'Đến' : undefined}
                value={end}
                onChange={(event) => onEndChange(event.target.value)}
              />
            </>
          )}
        </div>
      </div>
    </fieldset>
  );
}

interface BoundedFilterFieldProps {
  label: string;
  type?: 'date' | 'number';
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  min?: string;
  max?: string;
  className?: string;
  inlineLabel?: boolean;
}

// Closed bounds represent equality on APIs that already support inclusive ranges.
export function BoundedFilterField({
  label, type = 'date', from, to, onChange, min, max, className, inlineLabel,
}: BoundedFilterFieldProps) {
  const [preferRange, setPreferRange] = React.useState(false);
  const operator = from !== to || preferRange ? 'RANGE' : 'EXACT';
  return (
    <FilterRangeField
      label={label}
      type={type}
      operator={operator}
      value={from}
      end={to}
      onOperatorChange={(next) => {
        setPreferRange(next === 'RANGE');
        if (next === 'EXACT') onChange(from || to, from || to);
      }}
      onChange={(next) => {
        setPreferRange(operator === 'RANGE');
        onChange(next, operator === 'EXACT' ? next : to);
      }}
      onEndChange={(next) => {
        setPreferRange(true);
        onChange(from, next);
      }}
      min={min}
      max={max}
      className={className}
      inlineLabel={inlineLabel}
    />
  );
}
