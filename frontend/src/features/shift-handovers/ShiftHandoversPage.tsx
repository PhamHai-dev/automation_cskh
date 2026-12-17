import { useEffect, useState } from 'react';
import { DataTable, type Column } from '../../components/common/DataTable';
import { FilterBar } from '../../components/common/FilterBar';
import { PageContainer } from '../../components/common/PageContainer';
import { PageHeader } from '../../components/common/PageHeader';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { HorizontalTabs } from '../../components/ui/HorizontalTabs';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { useToast } from '../../components/ui/Toast';
import { useAuth } from '../../contexts/AuthContext';
import { HandoverImport } from './HandoverImport';
import { HandoverItemForm, type FormMode } from './HandoverItemForm';
import { handoverApi, handoverError, personLabel, todayVietnam, type Handover, type HandoverPageData, type Program } from './shift-handovers.api';

type Tab = 'day' | 'inbox' | 'night' | 'received';
const displayDate = (value: string) => value.slice(0, 10).split('-').reverse().join('/');
const dayKey = (value: string) => value.slice(0, 10);
const stateLabel = { DRAFT: 'Nháp', SENT: 'Đã gửi CTV', RETURNED: 'Đã trả CVHT', NEEDS_INFO: 'Chờ CTV bổ sung' };
const resultLabel = { PENDING: 'Chờ xác nhận', IN_PROGRESS: 'Đang xử lý', DONE: 'Đã xử lý' };

export function ShiftHandoversPage() {
  const { user } = useAuth();
  const toast = useToast();
  const roles = user?.roles ?? [];
  const admin = roles.includes('ADMIN');
  const cs = roles.includes('CS');
  const ctv = roles.includes('CTV');
  const staff = cs || admin || roles.includes('MANAGE');
  const [tab, setTab] = useState<Tab>(staff ? 'day' : 'night');
  const [date, setDate] = useState(todayVietnam);
  const [program, setProgram] = useState<Program | ''>('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [data, setData] = useState<HandoverPageData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, refresh] = useState(0);
  const [selected, setSelected] = useState<number[]>([]);
  const [form, setForm] = useState<{ mode: FormMode; item?: Handover } | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [config, setConfig] = useState<{ ctvId: string; time: string; start: string; end: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const load = () => handoverApi.list(date, controller.signal).then(value => {
      if (!controller.signal.aborted) { setData(value); setError(''); }
    }).catch(err => { if (!controller.signal.aborted) setError(handoverError(err)); });
    void load();
    const interval = window.setInterval(() => { void load(); }, 30000);
    return () => { window.clearInterval(interval); controller.abort(); };
  }, [date, revision]);

  const shift = data?.shift;
  const assigned = ctv && shift?.ctv_id === user?.id;
  const isNightTab = tab === 'night' || tab === 'inbox';
  const rows = (data?.items ?? []).filter(item => {
    const shiftDate = item.shift && dayKey(item.shift.work_date);
    const onDate = dayKey(item.work_date) === date || shiftDate === date;
    const owned = item.cs_id === user?.id;
    const inTab = tab === 'day' ? item.origin === 'DAY' && (onDate || item.state === 'DRAFT')
      : tab === 'received' ? !!item.returned_at
      : item.shift?.ctv_id === user?.id && (shiftDate === date || item.state === 'NEEDS_INFO') && (tab === 'night' || item.origin === 'DAY');
    const rowStatus = tab === 'received' && item.state === 'RETURNED' ? item.cvht_result : item.state;
    if (!inTab || (program && item.program !== program) || (status && rowStatus !== status)) return false;
    if (staff && !isNightTab && cs && !admin && !roles.includes('MANAGE') && !owned) return false;
    return [item.subject_code, item.subject_name, item.issue, personLabel(item.cs)].join(' ').toLowerCase().includes(search.trim().toLowerCase());
  });
  const draftIds = rows.filter(item => tab === 'day' && cs && item.cs_id === user?.id && item.state === 'DRAFT').map(item => item.id);
  const selectedDrafts = selected.filter(id => draftIds.includes(id));

  const saved = () => { setForm(null); refresh(value => value + 1); toast.success('Đã lưu bàn giao'); };
  const run = async (work: () => Promise<unknown>, message: string) => {
    setBusy(true);
    try { await work(); refresh(value => value + 1); toast.success(message); return true; }
    catch (err) { toast.error(handoverError(err)); return false; }
    finally { setBusy(false); }
  };

  const columns: Column<Handover>[] = [
    ...(tab === 'day' && cs ? [{
      header: 'Chọn', align: 'center' as const, wrap: false, cell: (item: Handover) => draftIds.includes(item.id) ?
        <input type="checkbox" aria-label={'Chọn việc ' + item.id} checked={selected.includes(item.id)}
          onChange={e => setSelected(ids => e.target.checked ? [...ids, item.id] : ids.filter(id => id !== item.id))} /> : null,
    }] : []),
    { header: 'Ngày', align: 'center', wrap: false, cell: item => displayDate(item.work_date) },
    { header: 'Mã HV / lớp / GV', accessorKey: 'subject_code', align: 'left', wrap: false },
    { header: 'Tên', accessorKey: 'subject_name', align: 'left', wrap: true },
    { header: 'Chương trình', accessorKey: 'program', align: 'center', wrap: false },
    { header: 'Vấn đề', accessorKey: 'issue', align: 'left', wrap: true },
    { header: 'CVHT', align: 'left', wrap: true, cell: item => personLabel(item.cs) },
    ...(tab !== 'day' ? [
      { header: 'CTV', align: 'left' as const, wrap: true, cell: (item: Handover) => item.shift ? personLabel(item.shift.ctv) : '—' },
      { header: 'Tình trạng', align: 'center' as const, wrap: false, cell: (item: Handover) => item.situation === 'COMPLETE' ? 'Hoàn thành' : item.situation === 'INCOMPLETE' ? 'Chưa hoàn thành' : '—' },
      { header: 'Ghi chú chi tiết', accessorKey: 'night_note' as const, align: 'left' as const, wrap: true },
    ] : []),
    { header: 'Trạng thái', align: 'center', wrap: false, cell: item => <Badge variant={item.cvht_result === 'DONE' ? 'success' : item.state === 'NEEDS_INFO' ? 'warning' : 'neutral'}>
      {tab === 'received' && item.state === 'RETURNED' && item.cvht_result ? resultLabel[item.cvht_result] : stateLabel[item.state]}
    </Badge> },
    ...(tab === 'received' ? [
      { header: 'Xử lý', accessorKey: 'handling' as const, align: 'left' as const, wrap: true },
      { header: 'Dự kiến xử lý', align: 'center' as const, wrap: false, cell: (item: Handover) => item.due_at
        ? new Date(item.due_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—' },
    ] : []),
    { header: 'Thao tác', align: 'left', wrap: false, cell: item => {
      const mine = cs && item.cs_id === user?.id;
      const mineShift = ctv && item.shift?.ctv_id === user?.id;
      let action: FormMode = 'view';
      let label = 'Xem';
      if (tab === 'day' && mine && item.state === 'DRAFT') { action = 'edit'; label = 'Sửa'; }
      if (tab === 'received' && mine && item.state === 'RETURNED') { action = 'cvht_result'; label = 'Xử lý'; }
      if (isNightTab && mineShift && item.state === 'SENT' && !item.shift?.closed_at) { action = 'night_result'; label = 'Ghi kết quả'; }
      if (isNightTab && mineShift && item.state === 'NEEDS_INFO') { action = 'return_info'; label = 'Bổ sung'; }
      const toInbox = tab === 'night' && item.origin === 'DAY' && action === 'night_result';
      return <div className="flex flex-wrap gap-1">
        <Button variant="outline" size="sm" onClick={() => {
          if (toInbox) { setTab('inbox'); setStatus(''); }
          setForm({ mode: action, item });
        }}>{toInbox ? 'Mở bàn giao' : label}</Button>
        {tab === 'received' && mine && item.state === 'RETURNED' && item.shift &&
          <Button variant="ghost" size="sm" onClick={() => setForm({ mode: 'request_info', item })}>Yêu cầu bổ sung</Button>}
      </div>;
    } },
  ];

  return (
    <PageContainer>
      <PageHeader title="Bàn giao ca" actions={<div className="flex flex-wrap gap-2">
        {admin && <Button variant="outline" size="sm" onClick={() => setShowImport(true)}>Nhập Excel</Button>}
        {admin && !shift?.closed_at && <Button variant="outline" size="sm" onClick={() => setConfig({
          ctvId: shift ? String(shift.ctv_id) : '', time: shift?.auto_send_time ?? '',
          start: shift?.start_time ?? '', end: shift?.end_time ?? '',
        })}>Cấu hình ca</Button>}
        {cs && tab === 'day' && <Button size="sm" onClick={() => setForm({ mode: 'day' })}>Thêm việc bàn giao</Button>}
        {assigned && isNightTab && !shift?.closed_at && <>
          <Button variant="outline" size="sm" onClick={() => setForm({ mode: 'night' })}>Ghi việc phát sinh</Button>
          <Button size="sm" disabled={date > todayVietnam()} onClick={() => setConfirmClose(true)}>Chốt ca</Button>
        </>}
      </div>} />

      <div className="space-y-4">
        <HorizontalTabs<Tab> value={tab} onChange={value => { setTab(value); setSelected([]); setStatus(''); }} ariaLabel="Luồng bàn giao" items={[
          ...(staff ? [{ value: 'day' as const, label: 'Ca ngày bàn giao' }, { value: 'received' as const, label: 'Nhật ký ca tối' }] : []),
          ...(ctv ? [{ value: 'night' as const, label: 'Nhật ký trực ca tối' }, { value: 'inbox' as const, label: 'Bàn giao ca ngày' }] : []),
        ]} />
        <FilterBar variant="toolbar">
          <Input type="date" label="Ngày ca" value={date} onChange={e => {
            if (!e.target.value) return;
            setData(null); setDate(e.target.value); setSelected([]); setConfig(null);
          }} />
          <Select label="Chương trình" value={program} onChange={e => setProgram(e.target.value as Program | '')}
            options={[{ value: '', label: 'Tất cả' }, { value: 'KAIWA', label: 'Kaiwa' }, { value: 'JLPT', label: 'JLPT' }]} />
          <Select label="Trạng thái" value={status} onChange={e => setStatus(e.target.value)} options={[
            { value: '', label: 'Tất cả' },
            ...Object.entries(tab === 'received' ? { ...resultLabel, NEEDS_INFO: stateLabel.NEEDS_INFO }
              : tab === 'day' ? stateLabel : { SENT: stateLabel.SENT, RETURNED: stateLabel.RETURNED, NEEDS_INFO: stateLabel.NEEDS_INFO })
              .map(([value, label]) => ({ value, label })),
          ]} />
          <Input label="Tìm việc" value={search} onChange={e => setSearch(e.target.value)} placeholder="Mã, tên, vấn đề hoặc CVHT" />
        </FilterBar>
        {error && <div role="alert" className="flex items-center gap-3 text-sm text-danger">{error}
          <Button size="sm" variant="outline" onClick={() => refresh(value => value + 1)}>Thử lại</Button></div>}
        {data && <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-text-secondary">
          <span>{shift ? [
            personLabel(shift.ctv), shift.closed_at ? 'Đã chốt ca' : 'Ca đang mở',
            shift.start_time && 'Bắt đầu ' + shift.start_time,
            shift.end_time && 'Kết thúc ' + shift.end_time + (shift.start_time && shift.end_time < shift.start_time ? ' hôm sau' : ''),
            shift.auto_send_time && 'Tự gửi ' + shift.auto_send_time,
          ].filter(Boolean).join(' · ') : 'Chưa có ca được phân công vào ngày này'}</span>
          {tab === 'day' && draftIds.length > 0 &&
            <Button size="sm" isLoading={busy} disabled={!selectedDrafts.length || selectedDrafts.length > 200}
              onClick={async () => { if (await run(() => handoverApi.send(selectedDrafts), 'Đã gửi việc cho CTV')) setSelected([]); }}>
              Gửi {selectedDrafts.length} việc đã chọn
            </Button>}
        </div>}
        <DataTable key={tab + date} columns={columns} data={rows} minTableWidth={900} isLoading={!data && !error} emptyMessage="Chưa có việc bàn giao trong phạm vi này" />
      </div>

      {form && <HandoverItemForm mode={form.mode} item={form.item} date={date} csOptions={data?.csOptions ?? []}
        defaultProgram={program || 'KAIWA'} onClose={() => setForm(null)} onSaved={saved} />}
      {showImport && <HandoverImport onClose={() => setShowImport(false)} onImported={count => {
        setShowImport(false); refresh(value => value + 1); toast.success('Đã nhập ' + count + ' việc');
      }} />}
      {config && <Modal isOpen onClose={() => { if (!busy) setConfig(null); }} title="Cấu hình ca trực">
        <form className="space-y-4" onSubmit={async event => {
          event.preventDefault();
          if (await run(() => handoverApi.configure(date, {
            ctvId: Number(config.ctvId), autoSendTime: config.time || null,
            startTime: config.start || null, endTime: config.end || null,
          }), 'Đã lưu cấu hình ca')) setConfig(null);
        }}>
          <p className="text-sm text-text-secondary">Ca ngày {displayDate(date)}</p>
          <Select label="CTV trực" required value={config.ctvId} onChange={e => setConfig({ ...config, ctvId: e.target.value })}
            options={[{ value: '', label: 'Chọn CTV' }, ...(data?.ctvOptions ?? []).map(person => ({ value: person.id, label: personLabel(person) }))]} />
          <Input label="Giờ tự gửi (giờ Việt Nam)" type="time" value={config.time} onChange={e => setConfig({ ...config, time: e.target.value })} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Giờ bắt đầu trực" type="time" value={config.start} onChange={e => setConfig({ ...config, start: e.target.value })} />
            <Input label="Giờ kết thúc trực" type="time" value={config.end} onChange={e => setConfig({ ...config, end: e.target.value })} />
          </div>
          <div className="flex justify-end"><Button type="submit" isLoading={busy}>Lưu ca trực</Button></div>
        </form>
      </Modal>}
      {confirmClose && <Modal isOpen onClose={() => { if (!busy) setConfirmClose(false); }} title="Chốt ca trực"
        description="Tất cả việc trong ca sẽ được trả về CVHT. Dòng chưa có tình trạng sẽ được trả là Chưa hoàn thành."
        footer={<div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={() => setConfirmClose(false)}>Tiếp tục trực</Button>
          <Button isLoading={busy} onClick={async () => {
            if (await run(() => handoverApi.close(date), 'Đã chốt ca và trả việc cho CVHT')) setConfirmClose(false);
          }}>Chốt và trả việc</Button>
        </div>}><p className="text-sm">Ca ngày {displayDate(date)}</p></Modal>}
    </PageContainer>
  );
}
