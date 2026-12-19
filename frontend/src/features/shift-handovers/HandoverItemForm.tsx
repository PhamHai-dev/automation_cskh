import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { Textarea } from '../../components/ui/Textarea';
import { formatVietnamDateTime } from '../../lib/dateTime';
import { handoverApi, handoverError, type Handover } from './shift-handovers.api';

export type FormMode = 'night_result' | 'cvht_result' | 'request_info' | 'return_info' | 'view';

interface Props {
  mode: FormMode;
  item?: Handover;
  onClose: () => void;
  onSaved: () => void;
}

const titles: Record<FormMode, string> = {
  night_result: 'Ghi kết quả trực ca', cvht_result: 'Xử lý việc ca tối', request_info: 'Yêu cầu CTV bổ sung',
  return_info: 'Gửi bổ sung cho CVHT', view: 'Chi tiết việc bàn giao',
};

export function HandoverItemForm({ mode, item, onClose, onSaved }: Props) {
  const [situation, setSituation] = useState(item?.situation ?? '');
  const [note, setNote] = useState(item?.night_note ?? '');
  const [result, setResult] = useState(item?.cvht_result === 'DONE' ? 'DONE' : 'IN_PROGRESS');
  const [handling, setHandling] = useState(item?.handling ?? '');
  const [request, setRequest] = useState('');
  const [dueAt, setDueAt] = useState(item?.due_at ? new Date(new Date(item.due_at).getTime() + 7 * 3600000).toISOString().slice(0, 16) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const nightResult = mode === 'night_result' || mode === 'return_info';

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      if (item) {
        const fields = nightResult ? { situation, nightNote: note }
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
        {item && (
          <dl className="space-y-2 rounded-xl bg-surface-muted p-3 text-sm">
            <div><dt className="font-semibold">Vấn đề gốc</dt><dd className="whitespace-pre-wrap break-words">{item.issue}</dd></div>
            <div><dt className="font-semibold">Đối tượng</dt><dd>{[item.subject_code, item.subject_name].filter(Boolean).join(' · ') || 'Việc chung'}</dd></div>
            {item.returned_at && item.situation && <div><dt className="font-semibold">Tình trạng ca tối</dt><dd>{item.situation === 'COMPLETE' ? 'Hoàn thành' : 'Chưa hoàn thành'}</dd></div>}
            {item.night_note && <div><dt className="font-semibold">Ghi chú CTV</dt><dd className="whitespace-pre-wrap break-words">{item.night_note}</dd></div>}
            {item.info_request && <div><dt className="font-semibold">Yêu cầu bổ sung</dt><dd className="whitespace-pre-wrap break-words">{item.info_request}</dd></div>}
            {item.handling && <div><dt className="font-semibold">Xử lý của CVHT</dt><dd className="whitespace-pre-wrap break-words">{item.handling}</dd></div>}
            {item.due_at && mode !== 'cvht_result' && <div><dt className="font-semibold">Dự kiến thời gian xử lý</dt><dd>{formatVietnamDateTime(item.due_at)}</dd></div>}
          </dl>
        )}
        {nightResult && <Select label="Tình trạng" required value={situation} onChange={e => setSituation(e.target.value as typeof situation)}
          options={[{ value: '', label: 'Chọn tình trạng' }, { value: 'COMPLETE', label: 'Hoàn thành' }, { value: 'INCOMPLETE', label: 'Chưa hoàn thành' }]} />}
        {nightResult && <Textarea label="Ghi chú chi tiết" required={mode === 'return_info'}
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
            {mode === 'return_info' || mode === 'request_info' ? 'Gửi' : 'Lưu'}
          </Button>}
        </div>
      </form>
    </Modal>
  );
}
