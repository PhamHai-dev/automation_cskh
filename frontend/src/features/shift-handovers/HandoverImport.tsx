import { useState } from 'react';
import { DataTable } from '../../components/common/DataTable';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { handoverApi, handoverError, type ImportRow, type Program } from './shift-handovers.api';

const labels: Record<ImportRow['status'], string> = {
  OPEN: 'Đang mở', REVIEW: 'Cần kiểm tra', INVALID: 'Thiếu ngày, vấn đề hoặc CVHT',
  CLOSED: 'Đã hoàn thành', DUPLICATE: 'Trùng trong file', EXISTS: 'Đã nhập',
  OTHER_PROGRAM: 'Khác chương trình đã chọn',
};

export function HandoverImport({ onClose, onImported }: { onClose: () => void; onImported: (count: number) => void }) {
  const [program, setProgram] = useState<Program | ''>('');
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const clear = () => { setRows([]); setSelected([]); setError(''); };

  const run = async (confirm: boolean) => {
    if (!file || !program) return;
    setBusy(true); setError('');
    const payload = new FormData();
    payload.append('file', file);
    payload.append('program', program);
    try {
      if (confirm) {
        payload.append('selected', JSON.stringify(selected));
        const result = await handoverApi.importConfirm(payload);
        onImported(result.imported);
      } else {
        const preview = await handoverApi.importPreview(payload);
        setRows(preview);
        setSelected(preview.filter(row => row.status === 'OPEN').slice(0, 2000).map(row => row.key));
      }
    } catch (err) { setError(handoverError(err)); }
    finally { setBusy(false); }
  };

  return <Modal isOpen onClose={() => { if (!busy) onClose(); }} title="Nhập việc còn mở từ Excel" size="2xl">
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Input type="file" label="Workbook .xlsx" accept=".xlsx" disabled={busy} onChange={e => { setFile(e.target.files?.[0] || null); clear(); }} />
        <Select label="Chương trình của các dòng được nhập" value={program} disabled={busy} onChange={e => { setProgram(e.target.value as Program); clear(); }}
          options={[{ value: '', label: 'Chọn chương trình' }, { value: 'KAIWA', label: 'Kaiwa' }, { value: 'JLPT', label: 'JLPT' }]} />
      </div>
      <Button type="button" variant="outline" isLoading={busy} disabled={!file || !program} onClick={() => void run(false)}>Xem trước</Button>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {rows.length > 0 && <DataTable data={rows} minTableWidth={620} columns={[
        { key: 'select', header: 'Chọn', align: 'center', wrap: false, cell: row => <input type="checkbox" aria-label={row.sheet + ', dòng ' + row.row}
          disabled={busy || !['OPEN', 'REVIEW'].includes(row.status)} checked={['OPEN', 'REVIEW'].includes(row.status) && selected.includes(row.key)}
          onChange={e => setSelected(current => e.target.checked ? [...current, row.key] : current.filter(key => key !== row.key))} /> },
        { key: 'source', header: 'Sheet và dòng', align: 'left', wrap: true, cell: row => row.sheet + ' · ' + row.row },
        { header: 'Ngày', accessorKey: 'date', align: 'center', wrap: false },
        { key: 'issue', header: 'Vấn đề', align: 'left', wrap: true, cell: row => <>{[row.subjectCode, row.subjectName].filter(Boolean).join(' · ')}<br />{row.issue}</> },
        { header: 'CVHT', accessorKey: 'owner', align: 'left', wrap: true },
        { header: 'Xem trước', align: 'left', wrap: true, cell: row => row.status === 'REVIEW' ? row.reviewReason : labels[row.status] },
      ]} />}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Đóng</Button>
        {!!rows.length && <Button type="button" disabled={!selected.length || selected.length > 2000} isLoading={busy}
          onClick={() => void run(true)}>Nhập {selected.length} dòng</Button>}
      </div>
    </div>
  </Modal>;
}
