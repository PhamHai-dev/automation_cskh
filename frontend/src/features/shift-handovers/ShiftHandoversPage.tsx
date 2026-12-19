import { Search, Send } from 'lucide-react';
import { PeriodPicker } from '../../components/ui/PeriodPicker';
import { formatBusinessDate } from '../../lib/dateTime';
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
import { HandoverEntryRows } from './HandoverEntryRows';
import { HandoverImport } from './HandoverImport';
import { HandoverItemForm, type FormMode } from './HandoverItemForm';
import { cvhtLabel, handoverApi, handoverError, personLabel, todayVietnam, type Handover, type HandoverPageData } from './shift-handovers.api';

type Tab = 'day' | 'inbox' | 'night' | 'received';
type Situation = NonNullable<Handover['situation']>;
const dayKey = (value: string) => value.slice(0, 10);
const stateLabel = { DRAFT: 'Nháp', SENT: 'Đã gửi CTV', RETURNED: 'Đã trả CVHT', NEEDS_INFO: 'Chờ CTV bổ sung' };
const resultLabel = { PENDING: 'Chờ xác nhận', IN_PROGRESS: 'Đang xử lý', DONE: 'Đã xử lý' };
const situationLabel: Record<Situation, string> = { COMPLETE: 'Hoàn thành', INCOMPLETE: 'Chưa hoàn thành' };

export function ShiftHandoversPage() {
  const { user } = useAuth();
  const toast = useToast();
  const roles = user?.roles ?? [];
  const admin = roles.includes('ADMIN');
  const cs = roles.includes('CS');
  const ctv = roles.includes('CTV');
  const staff = cs || admin || roles.includes('MANAGE');
  const [tab, setTab] = useState<Tab>(staff ? 'day' : 'inbox');
  const [date, setDate] = useState(todayVietnam);
  function changeDate(next: string) {
    if (next === date) return;
    setData(null);
    setDate(next);
    setShowPending(false);
  }
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [showPending, setShowPending] = useState(false);
  const [cvhtFilter, setCvhtFilter] = useState('');
  const [data, setData] = useState<HandoverPageData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [savingEntries, setSavingEntries] = useState(0);
  const [pendingSituations, setPendingSituations] = useState<Partial<Record<number, Situation>>>({});
  const [revision, refresh] = useState(0);
  const [form, setForm] = useState<{ mode: FormMode; item?: Handover } | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Handover | null>(null);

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
  const nightJournal = tab === 'night';
  const tabOrigin = nightJournal ? 'NIGHT' : 'DAY';
  const canEnterNight = nightJournal && assigned && !shift?.closed_at;
  const trackEntrySave = (saving: boolean) => setSavingEntries(count => count + (saving ? 1 : -1));
  const savingSituations = Object.keys(pendingSituations).length > 0;
  const nightRows = (data?.items ?? []).filter(item => item.origin === tabOrigin && item.shift?.ctv_id === user?.id);
  const cvhtOptions = [...new Map(nightRows.map(item => [item.cs_id, item.cs])).values()];
  const keyword = search.trim().toLowerCase();
  const rows = (data?.items ?? []).filter(item => {
    const shiftDate = item.shift && dayKey(item.shift.work_date);
    const owned = item.cs_id === user?.id;
    const inTab = tab === 'day'
      ? item.origin === 'DAY' && dayKey(item.work_date) === date
      : tab === 'received'
      ? !!item.returned_at && (showPending ? item.cvht_result !== 'DONE' || item.state === 'NEEDS_INFO' : (shiftDate || dayKey(item.work_date)) === date)
      : item.shift?.ctv_id === user?.id
        && (showPending ? item.state === 'NEEDS_INFO' : shiftDate === date)
        && item.origin === tabOrigin;
    const rowStatus = tab === 'received'
      ? item.state === 'RETURNED' ? item.cvht_result : item.state
      : item.situation;
    if (!inTab || (tab !== 'day' && status && rowStatus !== status)) return false;
    if (isNightTab && cvhtFilter && String(item.cs_id) !== cvhtFilter) return false;
    if (staff && !isNightTab && cs && !admin && !roles.includes('MANAGE') && !owned) return false;
    return !keyword || [item.subject_code, item.subject_name, item.issue]
      .some(value => value?.toLowerCase().includes(keyword));
  });
  if (tab === 'day') rows.sort((a, b) => a.work_date.localeCompare(b.work_date) || a.id - b.id);
  const isOwnDayDraft = (item: Handover) => cs && item.cs_id === user?.id && item.origin === 'DAY' && item.state === 'DRAFT';
  const canUpdateNightSituation = (item: Handover) =>
    nightJournal && ctv && item.origin === 'NIGHT' && item.shift?.ctv_id === user?.id
      && item.state === 'SENT' && !item.shift?.closed_at;
  const sendableDraftIds = tab === 'day' ? rows.filter(isOwnDayDraft).slice(0, 200).map(item => item.id) : [];

  const saved = () => { setForm(null); refresh(value => value + 1); toast.success('Đã lưu bàn giao'); };
  const run = async (work: () => Promise<unknown>, message: string) => {
    setBusy(true);
    try { await work(); refresh(value => value + 1); toast.success(message); return true; }
    catch (err) { toast.error(handoverError(err)); return false; }
    finally { setBusy(false); }
  };

  const updateSituation = async (item: Handover, situation: Situation) => {
    if (!canUpdateNightSituation(item) || busy || pendingSituations[item.id] || item.situation === situation) return;
    setPendingSituations(current => ({ ...current, [item.id]: situation }));
    try {
      const { data: { data: { version } } } = await handoverApi.update(item, { action: 'night_result', situation });
      setData(current => current && {
        ...current,
        items: current.items.map(row => row.id === item.id && row.version < version ? { ...row, situation, version } : row),
      });
      toast.success('Đã cập nhật tình trạng');
    } catch (err) {
      toast.error(handoverError(err));
    } finally {
      refresh(value => value + 1);
      setPendingSituations(current => {
        const next = { ...current };
        delete next[item.id];
        return next;
      });
    }
  };

  const received = tab === 'received';
  const situationTitle = nightJournal ? 'Kết quả' : 'Tình trạng';
  const ctvColumn: Column<Handover> = {
    header: 'CTV', align: 'left', wrap: true, cell: item => item.shift ? personLabel(item.shift.ctv) : '—',
  };
  const columns: Column<Handover>[] = [
    ...(received ? [ctvColumn] : []),
    { header: 'Ngày', align: 'center', wrap: false, cell: item => formatBusinessDate(item.work_date) },
    { header: received ? 'Mã học viên' : tab === 'day' ? 'Mã HV / Lớp' : 'Mã HV / lớp / GV', accessorKey: 'subject_code', align: received ? 'center' : 'left', wrap: false },
    { header: received ? 'Tên HV' : 'Tên', accessorKey: 'subject_name', align: 'left', wrap: true },
    { header: 'Vấn đề', accessorKey: 'issue', align: 'left', wrap: true },
    { header: 'CVHT', align: 'center', wrap: false, cell: item => cvhtLabel(item.cs) },
  ];
  if (received) {
    columns.push({ header: 'Xử lý', align: 'left', wrap: true, cell: item =>
      item.handling || (item.night_note ? <span>CTV: {item.night_note}</span> : '—') });
  } else if (isNightTab) {
    if (nightJournal) {
      columns.push({ header: 'Xử lí', align: 'center', wrap: false, cell: item =>
        <Badge variant={item.cvht_received ? 'success' : 'neutral'}>
          {item.cvht_received ? 'Đã tiếp nhận' : 'Chưa tiếp nhận'}
        </Badge> });
    } else {
      columns.push(ctvColumn);
    }
    columns.push(
      { header: situationTitle, align: 'center', wrap: false, cell: item => {
        if (!canUpdateNightSituation(item)) return item.situation ? situationLabel[item.situation] : '—';
        const pending = pendingSituations[item.id];
        return <Select
          aria-label={`${situationTitle} bàn giao ${item.subject_code || item.subject_name || item.id}`}
          aria-busy={Boolean(pending)}
          className="h-8 min-w-40 text-xs"
          value={pending ?? item.situation ?? ''}
          disabled={busy || Boolean(pending)}
          onChange={event => {
            const value = event.target.value;
            if (value === 'COMPLETE' || value === 'INCOMPLETE') void updateSituation(item, value);
          }}
        >
          <option value="" disabled>{nightJournal ? 'Chọn kết quả' : 'Chọn tình trạng'}</option>
          <option value="COMPLETE">{situationLabel.COMPLETE}</option>
          <option value="INCOMPLETE">{situationLabel.INCOMPLETE}</option>
        </Select>;
      } },
    );
    if (!nightJournal) {
      columns.push({ header: 'Ghi chú chi tiết', accessorKey: 'night_note', align: 'left', wrap: true });
    }
  }
  if (received || tab === 'inbox') {
    columns.push({ header: received ? 'Kết quả' : 'Trạng thái', align: 'center', wrap: false, cell: item =>
      <Badge variant={item.cvht_result === 'DONE' ? 'success' : item.state === 'NEEDS_INFO' ? 'warning' : 'neutral'}>
        {received && item.state === 'RETURNED' && item.cvht_result ? resultLabel[item.cvht_result] : stateLabel[item.state]}
      </Badge> });
  }
  columns.push(
    { header: 'Thao tác', align: isNightTab ? 'left' : 'center', wrap: false, cell: item => {
      const mine = cs && item.cs_id === user?.id;
      const mineShift = ctv && item.shift?.ctv_id === user?.id;
      if (tab === 'day') {
        return isOwnDayDraft(item)
          ? <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(item)}>Xóa</Button>
          : '—';
      }
      let action: FormMode = 'view';
      let label = 'Xem';
      if (tab === 'received' && mine && item.state === 'RETURNED') { action = 'cvht_result'; label = 'Xử lý'; }
      if (isNightTab && mineShift && item.state === 'NEEDS_INFO') { action = 'return_info'; label = 'Bổ sung'; }
      return <div className="flex flex-wrap gap-1">
        <Button variant="outline" size="sm" disabled={Boolean(pendingSituations[item.id])}
          onClick={() => setForm({ mode: action, item })}>{label}</Button>
        {tab === 'received' && mine && item.state === 'RETURNED' && item.shift &&
          <Button variant="ghost" size="sm" onClick={() => setForm({ mode: 'request_info', item })}>Yêu cầu bổ sung</Button>}
        {tab === 'received' && mine && item.returned_at &&
          <Button variant="danger" size="sm" onClick={() => setDeleteTarget(item)}>Xóa</Button>}
      </div>;
    } },
  );

  return (
    <PageContainer>
      <PageHeader title="Bàn giao ca" actions={<div className="flex flex-wrap gap-2">
        {admin && <Button variant="outline" size="sm" onClick={() => setShowImport(true)}>Nhập Excel</Button>}
        {assigned && isNightTab && !shift?.closed_at && <>
          <Button size="sm" disabled={date > todayVietnam() || savingSituations || savingEntries > 0} onClick={() => setConfirmClose(true)}>Chốt ca</Button>
        </>}
      </div>} />

      <div className="space-y-4">
        <HorizontalTabs<Tab> value={tab} onChange={value => { setTab(value); setStatus(''); setShowPending(false); setCvhtFilter(''); }} ariaLabel="Luồng bàn giao" items={[
          ...(staff ? [{ value: 'day' as const, label: 'Ca ngày bàn giao' }, { value: 'received' as const, label: 'Nhật ký ca tối' }] : []),
          ...(ctv ? [{ value: 'inbox' as const, label: 'Bàn giao ca ngày' }, { value: 'night' as const, label: 'Nhật ký trực ca tối' }] : []),
        ]} />
        <FilterBar title="Tìm kiếm & bộ lọc" className="!mb-0">
          <Input type="search" className="filter-search" aria-label="Tìm kiếm việc bàn giao"
            placeholder="Mã HV / Lớp, tên hoặc vấn đề" value={search} onChange={e => setSearch(e.target.value)}
            leftIcon={<Search className="h-4 w-4" aria-hidden="true" />} />
          <div className={tab === 'day' ? 'filter-range-field sm:mr-auto' : 'filter-range-field'}>
            <PeriodPicker id="handover-date" className="h-10 w-full" label={tab === 'day' ? 'Ngày bàn giao' : 'Ngày trực'}
              value={date} onChange={changeDate} onStep={delta => {
                const next = new Date(date + 'T00:00:00Z');
                next.setUTCDate(next.getUTCDate() + delta);
                changeDate(next.toISOString().slice(0, 10));
              }} />
          </div>
          {tab !== 'day' && <Select label={received ? undefined : situationTitle} aria-label={received ? 'Kết quả' : undefined}
            value={status} onChange={e => setStatus(e.target.value)} options={[
            { value: '', label: 'Tất cả' },
            ...Object.entries(tab === 'received' ? { ...resultLabel, NEEDS_INFO: stateLabel.NEEDS_INFO }
              : situationLabel)
              .map(([value, label]) => ({ value, label })),
          ]} />}
          {isNightTab && <Select label="CVHT" value={cvhtFilter} onChange={e => setCvhtFilter(e.target.value)}
            options={[{ value: '', label: 'Tất cả' }, ...cvhtOptions.map(person => ({ value: person.id, label: cvhtLabel(person) }))]} />}
          {tab !== 'day' && <label className="inline-flex min-h-10 items-center gap-2 text-sm text-text-secondary">
            <input type="checkbox" checked={showPending} onChange={e => setShowPending(e.target.checked)} />
            {tab === 'received' ? 'Cần xử lý' : 'Cần bổ sung'}
          </label>}
          {tab === 'day' && cs && <Button type="button" size="sm" className="h-10"
            leftIcon={<Send className="h-4 w-4" aria-hidden="true" />}
            disabled={!sendableDraftIds.length || savingEntries > 0 || busy}
            onClick={() => void run(() => handoverApi.send(sendableDraftIds), 'Đã gửi việc cho CTV')}>
            Gửi CTV{sendableDraftIds.length > 0 && ` (${sendableDraftIds.length})`}
          </Button>}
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
        </div>}
        <DataTable key={tab} columns={columns} data={rows} minTableWidth={900} isLoading={!data && !error} emptyMessage="Chưa có việc bàn giao trong phạm vi này"
          footerRow={tab === 'day' && cs && user ? <HandoverEntryRows
            owner={cvhtLabel(data?.items.find(item => item.cs_id === user.id)?.cs ?? user)}
            onSavingChange={trackEntrySave}
            onSaved={savedDate => {
              if (savedDate !== date) { setData(null); setDate(savedDate); }
              setSearch('');
              setShowPending(false);
              saved();
            }} /> : canEnterNight ? <HandoverEntryRows
            key={date}
            origin="NIGHT"
            shiftDate={date}
            csOptions={data?.csOptions ?? []}
            onSavingChange={trackEntrySave}
            onSaved={() => {
              setSearch('');
              setStatus('');
              setCvhtFilter('');
              setShowPending(false);
              saved();
            }} /> : null} />
      </div>

      {form && <HandoverItemForm mode={form.mode} item={form.item}
        onClose={() => setForm(null)} onSaved={saved} />}
      {showImport && <HandoverImport onClose={() => setShowImport(false)} onImported={count => {
        setShowImport(false); refresh(value => value + 1); toast.success('Đã nhập ' + count + ' việc');
      }} />}
      {deleteTarget && <Modal isOpen onClose={() => { if (!busy) setDeleteTarget(null); }}
        title={deleteTarget.origin === 'DAY' && deleteTarget.state === 'DRAFT' ? 'Xóa bản nháp' : 'Xóa dòng bàn giao'}
        description={deleteTarget.returned_at
          ? 'Dòng này sẽ bị xóa khỏi Nhật ký ca tối và các bảng bàn giao liên quan của CVHT và CTV. Thao tác không thể hoàn tác.'
          : 'Bản nháp này sẽ bị xóa. Thao tác không thể hoàn tác.'}
        footer={<div className="flex justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={() => setDeleteTarget(null)}>Hủy</Button>
          <Button variant="danger" isLoading={busy} onClick={async () => {
            if (await run(() => handoverApi.deleteItem(deleteTarget), 'Đã xóa dòng bàn giao')) setDeleteTarget(null);
          }}>Xóa</Button>
        </div>}>
        <p className="mb-2 break-words text-sm font-semibold">
          {[formatBusinessDate(deleteTarget.work_date), deleteTarget.subject_code, deleteTarget.subject_name].filter(Boolean).join(' · ')}
        </p>
        <p className="whitespace-pre-wrap break-words text-sm">{deleteTarget.issue}</p>
      </Modal>}
      {confirmClose && <Modal isOpen onClose={() => { if (!busy) setConfirmClose(false); }} title="Chốt ca trực"
        description="Tất cả việc trong ca sẽ được trả về CVHT. Dòng chưa có tình trạng sẽ được trả là Chưa hoàn thành."
        footer={<div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={() => setConfirmClose(false)}>Tiếp tục trực</Button>
          <Button isLoading={busy} disabled={savingEntries > 0 || savingSituations} onClick={async () => {
            if (await run(() => handoverApi.close(date), 'Đã chốt ca và trả việc cho CVHT')) setConfirmClose(false);
          }}>Chốt và trả việc</Button>
        </div>}><p className="text-sm">Ca ngày {formatBusinessDate(date)}</p></Modal>}
    </PageContainer>
  );
}
