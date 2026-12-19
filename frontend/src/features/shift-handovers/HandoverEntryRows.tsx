import { useEffect, useRef, useState } from 'react';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { Textarea } from '../../components/ui/Textarea';
import { cvhtLabel, handoverApi, handoverError, personLabel, todayVietnam, type Match, type Person } from './shift-handovers.api';

interface EntryFields {
  date: string;
  code: string;
  name: string;
  issue: string;
  csId: string;
}

interface Entry extends EntryFields {
  id: number;
  defaultDate: string;
}

function blankEntry(id: number, date: string): Entry {
  return { id, date, defaultDate: date, code: '', name: '', issue: '', csId: '' };
}

const isBlank = (entry: Entry) =>
  entry.date === entry.defaultDate && !entry.code && !entry.name && !entry.issue && !entry.csId;

function trimTrailingBlankRows(entries: Entry[], activeId?: number) {
  // Keep the field in focus if clearing a row leaves two blanks.
  while (entries.length > 1) {
    const lastIndex = entries.length - 1;
    const last = entries[lastIndex];
    if (!isBlank(last) || !isBlank(entries[lastIndex - 1])) break;
    entries.splice(last.id === activeId ? lastIndex - 1 : lastIndex, 1);
  }
  return entries;
}

interface EntryCallbacks {
  onSaved: (date: string) => void;
  onSavingChange: (saving: boolean) => void;
}

type EntrySource = { origin?: 'DAY'; owner: string } | { origin: 'NIGHT'; shiftDate: string; csOptions: Person[] };

export function HandoverEntryRows({ onSaved, onSavingChange, ...source }: EntryCallbacks & EntrySource) {
  const shiftDate = source.origin === 'NIGHT' ? source.shiftDate : undefined;
  const [entries, setEntries] = useState(() => [blankEntry(0, shiftDate || todayVietnam())]);
  const focusedEntryId = useRef<number>();

  const updateEntry = (id: number, changes: Partial<EntryFields>) => {
    setEntries(current => {
      const next = current.map(entry => entry.id === id ? { ...entry, ...changes } : entry);
      const last = next[next.length - 1];
      if (last.issue.trim()) return [...next, blankEntry(last.id + 1, shiftDate || todayVietnam())];
      return trimTrailingBlankRows(next, id);
    });
  };

  return <>{entries.map(entry => <HandoverEntryRow key={entry.id} entry={entry} source={source}
    onFocus={() => { focusedEntryId.current = entry.id; }}
    onChange={changes => updateEntry(entry.id, changes)} onSavingChange={onSavingChange}
    onSaved={date => {
      const focusedId = focusedEntryId.current;
      setEntries(current => trimTrailingBlankRows(current.filter(item => item.id !== entry.id), focusedId));
      onSaved(date);
    }} />)}</>;
}

function HandoverEntryRow({ entry, source, onFocus, onChange, onSaved, onSavingChange }: EntryCallbacks & {
  entry: EntryFields;
  source: EntrySource;
  onFocus: () => void;
  onChange: (changes: Partial<EntryFields>) => void;
}) {
  const { date, code, name, issue, csId } = entry;
  const night = source.origin === 'NIGHT';
  const [matches, setMatches] = useState<Match[]>([]);
  const [enrollmentId, setEnrollmentId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const savingRef = useRef(false);

  useEffect(() => {
    if (night || code.trim().length < 2 || enrollmentId) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      handoverApi.lookup(code.trim(), controller.signal).then(options => {
        if (!controller.signal.aborted) setMatches(options);
      }).catch(() => {
        if (!controller.signal.aborted) setMatches([]);
      });
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [code, enrollmentId, night]);

  const save = async () => {
    if (!issue.trim() || savingRef.current) return;
    if (!date) { setError('Chọn ngày bàn giao'); return; }
    if (night && !csId) { setError('Chọn CVHT nhận việc'); return; }
    savingRef.current = true;
    setSaving(true);
    onSavingChange(true);
    setError('');
    try {
      await handoverApi.create({
        date, subjectCode: code, subjectName: name, issue,
        ...(night ? { origin: 'NIGHT', csId: Number(csId) } : { origin: 'DAY', enrollmentId }),
      });
      onSaved(date);
    } catch (err) {
      setError(handoverError(err));
    } finally {
      savingRef.current = false;
      setSaving(false);
      onSavingChange(false);
    }
  };

  const cell = 'bg-surface-subtle px-3 py-2 align-top';
  return (
    <tr onFocus={onFocus} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) void save();
    }} onKeyDown={event => {
      if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.target instanceof HTMLSelectElement) return;
      event.preventDefault();
      void save();
    }}>
      <td className={cell} data-align="center" data-wrap="nowrap">
        <Input aria-label={night ? 'Ngày trực' : 'Ngày bàn giao mới'} type="date" value={date}
          onChange={e => onChange({ date: e.target.value })} readOnly={night || saving} />
      </td>
      <td className={cell} data-align="left" data-wrap="normal">
        <div className="space-y-1">
          <Input aria-label={night ? 'Mã HV, lớp hoặc GV mới' : 'Mã HV hoặc lớp mới'}
            placeholder={night ? 'Mã HV / lớp / GV' : 'Mã HV / Lớp'} value={code} maxLength={191}
            onChange={e => { onChange({ code: e.target.value }); setEnrollmentId(null); setMatches([]); }} readOnly={saving} />
          {matches.length > 0 && !enrollmentId && <Select aria-label="Chọn ghi danh" disabled={saving} value=""
            onChange={e => {
              const selected = matches.find(entry => entry.id === Number(e.target.value));
              if (!selected) return;
              setEnrollmentId(selected.id);
              onChange({ code: selected.student.external_id || code, name: selected.student.full_name });
              setMatches([]);
            }} options={[{ value: '', label: 'Chọn ghi danh' }, ...matches.map(entry => ({
              value: entry.id, label: [entry.student.full_name, entry.package?.code, '#' + entry.id].filter(Boolean).join(' · '),
            }))]} />}
        </div>
      </td>
      <td className={cell} data-align="left" data-wrap="normal">
        <Input aria-label="Tên học viên hoặc lớp mới" placeholder="Tên" value={name} maxLength={191}
          onChange={e => { onChange({ name: e.target.value }); setEnrollmentId(null); }} readOnly={saving} />
      </td>
      <td className={cell} data-align="left" data-wrap="normal">
        <Textarea aria-label="Vấn đề bàn giao mới" placeholder="Nhập vấn đề" rows={2} className="!min-h-10"
          value={issue} maxLength={4000} onChange={e => onChange({ issue: e.target.value })} readOnly={saving} />
        {saving && <p role="status" className="mt-1 text-xs text-text-muted">Đang lưu…</p>}
        {error && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
      </td>
      <td className={cell} data-align="center" data-wrap="nowrap">
        {night
          ? <Select aria-label="CVHT nhận việc mới" value={csId} disabled={saving}
              onChange={event => { onChange({ csId: event.target.value }); setError(''); }}
              options={[{ value: '', label: 'Chọn CVHT' }, ...source.csOptions.map(person => {
                const codeLabel = cvhtLabel(person);
                return { value: person.id, label: codeLabel === '—' ? personLabel(person) : codeLabel };
              })]} />
          : source.owner}
      </td>
      {night && <>
        <td className={cell} data-align="center" data-wrap="nowrap" />
        <td className={cell} data-align="center" data-wrap="nowrap" />
      </>}
      <td className={cell} data-align="center" data-wrap="nowrap" />
    </tr>
  );
}
