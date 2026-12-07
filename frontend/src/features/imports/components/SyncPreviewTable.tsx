import { Fragment } from 'react';
import { Badge } from '../../../components/ui/Badge';
import type { SyncPreviewRowItem, SyncPreviewStatus } from '../types/imports.types';

export const PREVIEW_STATUS_LABELS: Record<SyncPreviewStatus, string> = {
  MATCHED: 'Khớp',
  PENDING_REVIEW: 'Chờ duyệt',
  CONFLICT: 'Xung đột',
  INVALID: 'Lỗi dữ liệu',
};

export function getSyncPreviewStatus(item: SyncPreviewRowItem): SyncPreviewStatus {
  return item.previewStatus ?? (item.classification === 'CONFLICT' || item.classification === 'INVALID' ? item.classification : 'MATCHED');
}

export function isSyncPreviewSelectable(item: SyncPreviewRowItem) {
  return item.selectable !== false && item.classification !== 'INVALID' && item.classification !== 'UNCHANGED';
}

const STATUS_VARIANTS = {
  MATCHED: 'success',
  PENDING_REVIEW: 'warning',
  CONFLICT: 'danger',
  INVALID: 'danger',
} as const;

const WEB_ATTENDANCE = {
  ATTENDED: '1', ABSENT_APPROVED_A: 'A', LEAVE_B: 'B', ABSENT_UNAPPROVED_C: 'C', TEACHER_ABSENT_D: 'D', TECH_ERROR_E: 'E',
};

const ACTION_LABELS = { CREATE: 'Thêm mới', UPDATE: 'Cập nhật', UNCHANGED: 'Giữ nguyên' };

function formatValue(value: unknown, isWeb: boolean) {
  if (value == null || value === '') return '(Trống)';
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (typeof value === 'object') return JSON.stringify(value);
  const text = String(value);
  return isWeb ? WEB_ATTENDANCE[text as keyof typeof WEB_ATTENDANCE] ?? text : text;
}

function columnLetter(column: unknown): string {
  if (typeof column !== 'number' || !Number.isSafeInteger(column) || column < 1) return '';
  let label = '';
  for (let index = column; index > 0; index = Math.floor((index - 1) / 26)) {
    label = String.fromCharCode(65 + (index - 1) % 26) + label;
  }
  return label;
}

interface SyncPreviewTableProps {
  items: SyncPreviewRowItem[];
  sheetName?: string;
  selectedKeys: ReadonlySet<string>;
  onToggle: (item: SyncPreviewRowItem) => void;
  onToggleAll: (checked: boolean) => void;
  allSelected: boolean;
  hasSelectableItems: boolean;
}

export function SyncPreviewTable({ items, sheetName, selectedKeys, onToggle, onToggleAll, allSelected, hasSelectableItems }: SyncPreviewTableProps) {
  return (
    <div className="data-table-scroll" role="region" aria-label="Bảng đối chiếu Sheet và Web" tabIndex={0}>
      <table data-table="native" className="w-full min-w-[800px] text-left border-collapse text-xs">
        <thead className="border-b border-border bg-surface-subtle text-text-secondary">
          <tr>
            <th scope="col" className="px-3 py-3 w-10">
              <input type="checkbox" aria-label="Chọn tất cả mục có thể đồng bộ" checked={allSelected}
                disabled={!hasSelectableItems} onChange={event => onToggleAll(event.target.checked)} />
            </th>
            <th scope="col" className="px-3 py-3 w-40">Học viên / lớp</th>
            <th scope="col" className="px-3 py-3 w-36">Tab / ô nguồn</th>
            <th scope="col" className="px-3 py-3 w-28">Trường trên Web</th>
            <th scope="col" className="px-3 py-3">Giá trị trên Sheet</th>
            <th scope="col" className="px-3 py-3">Web hiện tại</th>
            <th scope="col" className="px-3 py-3">Ghi vào Web</th>
            <th scope="col" className="px-3 py-3 w-48">Trạng thái</th>
          </tr>
        </thead>
        <tbody>
          {items.length === 0 && <tr><td data-align="center" data-wrap="normal" colSpan={8} className="px-3 py-10 text-center text-text-muted">Không có mục phù hợp với bộ lọc.</td></tr>}
          {items.map(item => {
            const status = getSyncPreviewStatus(item);
            const selected = selectedKeys.has(item.itemKey);
            const name = item.fullName || item.studentName || '—';
            const context = item.sourceContext;
            const tab = context?.sheet || (item.rowNumber > 0 ? sheetName : undefined);
            const row = context?.value_row ?? context?.row ?? item.rowNumber;
            const column = columnLetter(context?.column);
            const sourceAddress = typeof row === 'number' && row > 0 ? (column ? `${column}${row}` : `Dòng ${row}`) : '';
            const sessionLabel = context?.source_header ?? (context?.session_number != null ? `Buổi ${context.session_number}` : undefined);
            const sessionTime = [context?.start_time, context?.end_time].filter(Boolean).join('–');
            const session = [sessionLabel, context?.date, sessionTime].filter(Boolean).join(' · ');
            const fieldRows = item.fieldDiffs.length ? item.fieldDiffs : [undefined];
            const actionLabel = status === 'MATCHED' && ACTION_LABELS[item.classification as keyof typeof ACTION_LABELS];

            return <Fragment key={item.itemKey}>{fieldRows.map((field, index) => (
              <tr key={field?.field || index} className={`${index === 0 ? 'border-t border-border' : 'border-t border-border/50'} ${selected ? 'bg-primary-soft/40' : ''}`}>
                {index === 0 && <>
                  <td data-align="center" data-wrap="nowrap" rowSpan={fieldRows.length} className="px-3 py-3 align-top">
                    <input type="checkbox" aria-label={`Chọn ${name}, ${sourceAddress || item.itemKey}`} checked={selected}
                      disabled={!isSyncPreviewSelectable(item)} onChange={() => onToggle(item)} />
                  </td>
                  <td data-align="left" data-wrap="normal" rowSpan={fieldRows.length} className="px-3 py-3 align-top break-words">
                    <div className="font-semibold text-text-primary">{name}</div>
                    <div className="text-text-muted">{[item.externalId, item.classCode].filter(Boolean).join(' · ')}</div>
                  </td>
                </>}
                <td data-align="left" data-wrap="normal" className="px-3 py-3 align-top break-words">
                  <div>
                    {(field?.sourceCell ? [field.sourceCell.sheet, field.sourceCell.address] : [tab, sourceAddress])
                      .filter(Boolean).join(' · ') || '—'}
                  </div>
                  {(field?.sourceCell?.header || session) &&
                    <div className="text-text-muted mt-1">{field?.sourceCell?.header || session}</div>}
                </td>
                <td data-align="left" data-wrap="normal" className="px-3 py-3 align-top break-words font-medium">{field?.fieldLabel || field?.field || '—'}</td>
                <td data-align="left" data-wrap="normal" className="px-3 py-3 align-top break-words whitespace-pre-wrap">{field ? formatValue(field.sourceValue === undefined ? field.after : field.sourceValue, false) : '—'}</td>
                <td data-align="left" data-wrap="normal" className="px-3 py-3 align-top break-words whitespace-pre-wrap text-text-secondary">{field ? formatValue(field.before, true) : '—'}</td>
                <td data-align="left" data-wrap="normal" className="px-3 py-3 align-top break-words whitespace-pre-wrap font-medium">
                  {status === 'INVALID' || !field ? '—' : status === 'PENDING_REVIEW' || item.classification === 'UNCHANGED' ? 'Giữ nguyên' : formatValue(field.after, true)}
                </td>
                {index === 0 && <td data-align="left" data-wrap="normal" rowSpan={fieldRows.length} className="px-3 py-3 align-top break-words">
                  <Badge variant={STATUS_VARIANTS[status]} dot>{PREVIEW_STATUS_LABELS[status]}</Badge>
                  {actionLabel && isSyncPreviewSelectable(item) && <p className="mt-1 text-text-secondary">{actionLabel}</p>}
                  {status === 'PENDING_REVIEW' && context?.source_note != null && <p className="mt-1 text-text-secondary">Ghi chú: {String(context.source_note)}</p>}
                  {(item.errors.length ? item.errors : item.warnings).map((message, messageIndex) => (
                    <p key={messageIndex} className="mt-1 text-text-secondary">{message}</p>
                  ))}
                  {!field && !item.errors.length && !item.warnings.length && item.summaryText && <p className="mt-1 text-text-secondary">{item.summaryText}</p>}
                </td>}
              </tr>
            ))}</Fragment>;
          })}
        </tbody>
      </table>
    </div>
  );
}
