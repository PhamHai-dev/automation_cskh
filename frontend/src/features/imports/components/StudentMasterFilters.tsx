import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { MASTER_STATUSES, masterYearError, type MasterFilterDraft } from '../utils/student-master-filters';

interface StudentMasterFiltersProps {
  program: string;
  draft: MasterFilterDraft;
  onChange: (draft: MasterFilterDraft) => void;
}

export function StudentMasterFilters({ program, draft, onChange }: StudentMasterFiltersProps) {
  const jlpt = program === 'JLPT';
  const statuses = jlpt ? MASTER_STATUSES.JLPT : MASTER_STATUSES.KAIWA;
  return (
    <div className="space-y-4">
      <fieldset className="min-w-0">
        <legend className="text-xs font-semibold text-text-primary">{jlpt ? 'Tình trạng tài khoản' : 'Trạng thái'}</legend>
        <p className="mt-1 text-xs text-text-secondary">
          {jlpt ? 'Cột O · Tình trạng tài khoản. Deative và Deactive được lọc chung.' : 'Cột V · Trạng thái.'}
          {' '}Để trống để lấy tất cả trạng thái.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {statuses.map(status => {
            const selected = draft.statuses.includes(status);
            return <Button size="sm" variant={selected ? 'primary' : 'outline'} key={status}
              aria-pressed={selected} onClick={() => onChange({
                ...draft,
                statuses: selected ? draft.statuses.filter(value => value !== status) : [...draft.statuses, status],
              })}>{status}</Button>;
          })}
        </div>
      </fieldset>
      <fieldset>
        <legend className="text-xs font-semibold text-text-primary">Năm bắt đầu học</legend>
        <p className="my-1 text-xs text-text-secondary">
          Cột {jlpt ? 'R' : 'U'} · Ngày bắt đầu học.
        </p>
        <div className="grid max-w-md grid-cols-1 gap-3 sm:grid-cols-2">
          <Input type="number" min={1900} max={9999} step={1} label="Từ năm" value={draft.from}
            placeholder="Ví dụ 2024" onChange={event => onChange({ ...draft, from: event.target.value })} />
          <Input type="number" min={1900} max={9999} step={1} label="Đến năm" value={draft.to}
            placeholder="Ví dụ 2026" onChange={event => onChange({ ...draft, to: event.target.value })} />
        </div>
        {masterYearError(draft) && <p className="mt-2 text-xs text-danger" role="alert">{masterYearError(draft)}</p>}
      </fieldset>
    </div>
  );
}
