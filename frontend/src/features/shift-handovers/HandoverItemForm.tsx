import { useEffect, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { Textarea } from '../../components/ui/Textarea';
import { handoverApi, handoverError, personLabel, type Handover, type Match, type Person, type Program } from './shift-handovers.api';

export type FormMode = 'day' | 'night' | 'edit' | 'night_result' | 'cvht_result' | 'request_info' | 'return_info' | 'view';

interface Props {
  mode: FormMode;
  item?: Handover;
  date: string;
  csOptions: Person[];
  defaultProgram: Program;
  onClose: () => void;
  onSaved: () => void;
}

const titles: Record<FormMode, string> = {
  day: 'Thêm việc bàn giao', night: 'Ghi việc phát sinh', edit: 'Sửa bản nháp',
  night_result: 'Ghi kết quả trực ca', cvht_result: 'Xử lý việc ca tối', request_info: 'Yêu cầu CTV bổ sung',
  return_info: 'Gửi bổ sung cho CVHT', view: 'Chi tiết việc bàn giao',
};

export function HandoverItemForm({ mode, item, date, csOptions, defaultProgram, onClose, onSaved }: Props) {
  const [program, setProgram] = useState<Program>(item?.program ?? defaultProgram);
  const [code, setCode] = useState(item?.subject_code ?? '');
  const [name, setName] = useState(item?.subject_name ?? '');
  const [issue, setIssue] = useState(item?.issue ?? '');
  const [csId, setCsId] = useState('');
  const [situation, setSituation] = useState(item?.situation ?? '');
  const [note, setNote] = useState(item?.night_note ?? '');
  const [result, setResult] = useState(item?.cvht_result === 'DONE' ? 'DONE' : 'IN_PROGRESS');
  const [handling, setHandling] = useState(item?.handling ?? '');
  const [request, setRequest] = useState('');
  const [dueAt, setDueAt] = useState(item?.due_at ? new Date(new Date(item.due_at).getTime() + 7 * 3600000).toISOString().slice(0, 16) : '');
  const [search, setSearch] = useState('');
  const [matches, setMatches] = useState<Match[]>([]);
  const [enrollmentId, setEnrollmentId] = useState(item?.enrollment_id ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const creating = mode === 'day' || mode === 'night';
  const basic = creating || mode === 'edit';
  const nightResult = mode === 'night_result' || mode === 'return_info';

  useEffect(() => {
    const query = search.trim();
    if (query.length < 2) { setMatches([]); return; }
    setMatches([]);
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      handoverApi.lookup(program, query, controller.signal).then(setMatches).catch(err => {
        if (!controller.signal.aborted) setError(handoverError(err));
      });
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [program, search]);

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const subject = { program, subjectCode: code, subjectName: name, enrollmentId, issue };
      if (creating) await handoverApi.create({
        ...subject, date, origin: mode === 'night' ? 'NIGHT' : 'DAY',
        ...(mode === 'night' ? { csId: Number(csId), nightNote: note } : {}),
      });
      else if (item) {
        const fields = mode === 'edit' ? subject
          : nightResult ? { situation, nightNote: note }
          : mode === 'request_info' ? { request }
          : { result, handling, dueAt: dueAt ? new Date(dueAt + ':00+07:00').toISOString() : null };
        await handoverApi.update(item, { action: mode, ...fields });
      }
      onSaved();
    } catch (err) {
      setError(handoverError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal isOpen onClose={() => { if (!busy) onClose(); }} title={titles[mode]} size="lg">
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); void save(); }}>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        {item && !basic && (
          <dl className="space-y-2 rounded-xl bg-surface-muted p-3 text-sm">
            <div><dt className="font-semibold">Vấn đề gốc</dt><dd className="whitespace-pre-wrap break-words">{item.issue}</dd></div>
            <div><dt className="font-semibold">Đối tượng</dt><dd>{[item.subject_code, item.subject_name].filter(Boolean).join(' · ') || 'Việc chung'}</dd></div>
            {item.night_note && <div><dt className="font-semibold">Ghi chú CTV</dt><dd className="whitespace-pre-wrap break-words">{item.night_note}</dd></div>}
            {item.info_request && <div><dt className="font-semibold">Yêu cầu bổ sung</dt><dd className="whitespace-pre-wrap break-words">{item.info_request}</dd></div>}
            {item.handling && <div><dt className="font-semibold">Xử lý của CVHT</dt><dd className="whitespace-pre-wrap break-words">{item.handling}</dd></div>}
          </dl>
        )}
        {basic && <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Select label="Chương trình" value={program} onChange={e => { setProgram(e.target.value as Program); setEnrollmentId(null); }}
              options={[{ value: 'KAIWA', label: 'Kaiwa' }, { value: 'JLPT', label: 'JLPT' }]} />
            {mode === 'night' && <Select label="CVHT nhận" required value={csId} onChange={e => setCsId(e.target.value)}
              options={[{ value: '', label: 'Chọn CVHT' }, ...csOptions.map(person => ({ value: person.id, label: personLabel(person) }))]} />}
          </div>
          {mode !== 'night' && <>
            <Input label="Tìm ghi danh" value={search} onChange={e => setSearch(e.target.value)} placeholder="Nhập mã hoặc tên học viên" />
            {matches.length > 0 && <Select label="Ghi danh phù hợp" value={enrollmentId ?? ''} onChange={e => {
              const match = matches.find(entry => entry.id === Number(e.target.value));
              setEnrollmentId(match?.id ?? null);
              if (match) { setCode(match.student.external_id ?? ''); setName(match.student.full_name); }
            }} options={[{ value: '', label: 'Chọn ghi danh' }, ...matches.map(match => ({
              value: match.id, label: [match.student.external_id, match.student.full_name, match.package?.code, '#' + match.id].filter(Boolean).join(' · '),
            }))]} />}
          </>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Mã HV, lớp hoặc GV" value={code} maxLength={191} onChange={e => { setCode(e.target.value); setEnrollmentId(null); }} />
            <Input label="Tên học viên, lớp hoặc GV" value={name} maxLength={191} onChange={e => { setName(e.target.value); setEnrollmentId(null); }} />
          </div>
          <Textarea label="Vấn đề" required value={issue} maxLength={4000} onChange={e => setIssue(e.target.value)} />
        </>}
        {nightResult && <Select label="Tình trạng" required value={situation} onChange={e => setSituation(e.target.value as typeof situation)}
          options={[{ value: '', label: 'Chọn tình trạng' }, { value: 'COMPLETE', label: 'Hoàn thành' }, { value: 'INCOMPLETE', label: 'Chưa hoàn thành' }]} />}
        {(mode === 'night' || nightResult) && <Textarea label={mode === 'night' ? 'Xử lý trong ca' : 'Ghi chú chi tiết'} required={mode === 'return_info'}
          value={note} maxLength={4000} onChange={e => setNote(e.target.value)} />}
        {mode === 'cvht_result' && <>
          <Select label="Kết quả" value={result} onChange={e => setResult(e.target.value)}
            options={[{ value: 'IN_PROGRESS', label: 'Đang xử lý' }, { value: 'DONE', label: 'Đã xử lý' }]} />
          <Textarea label="Xử lý" value={handling} maxLength={4000} onChange={e => setHandling(e.target.value)} />
          <Input label="Dự kiến thời gian xử lý (giờ Việt Nam)" type="datetime-local" value={dueAt} onChange={e => setDueAt(e.target.value)} />
        </>}
        {mode === 'request_info' && <Textarea label="Nội dung cần bổ sung" value={request} required maxLength={4000} onChange={e => setRequest(e.target.value)} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Đóng</Button>
          {mode !== 'view' && <Button type="submit" isLoading={busy}>
            {mode === 'day' ? 'Lưu nháp' : mode === 'return_info' || mode === 'request_info' ? 'Gửi' : 'Lưu'}
          </Button>}
        </div>
      </form>
    </Modal>
  );
}
