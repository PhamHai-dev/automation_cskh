import { useEffect, useState } from 'react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { Textarea } from '../../../components/ui/Textarea';
import { importsApi } from '../api/imports.api';
import { CsSheetBackupConfigItem, JlptBackupPreview } from '../types/imports.types';

export function JlptBackupPreviewModal({ config, onClose, onDone }: { config: CsSheetBackupConfigItem; onClose: () => void; onDone: () => void }) {
  const [classIds, setClassIds] = useState('');
  const [ranges, setRanges] = useState('');
  const [preview, setPreview] = useState<JlptBackupPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [approveAuto, setApproveAuto] = useState(false);
  useEffect(() => {
    let active = true;
    importsApi.getJlptBackupLayout(config.id).then(layout => {
      if (!active) return;
      setClassIds(layout?.class_ids.join(', ') || ''); setRanges(layout?.owned_ranges.join('\n') || ''); setLoaded(true);
    }).catch(e => { if (active) setError(e?.response?.data?.error?.message || e?.response?.data?.message || 'Không đọc được cấu hình vùng backup.'); });
    return () => { active = false; };
  }, [config.id]);
  const showPreview = async () => {
    setBusy(true); setError(''); setPreview(null);
    try {
      const ids = classIds.split(',').map(s => Number(s.trim()));
      if (!ids.length || ids.some(n => !Number.isSafeInteger(n) || n < 1)) throw new Error('Nhập ID lớp hợp lệ, ngăn cách bằng dấu phẩy.');
      const owned = ranges.split('\n').map(s => s.trim()).filter(Boolean);
      const current = await importsApi.getJlptBackupLayout(config.id);
      if (JSON.stringify(current?.class_ids) !== JSON.stringify(ids) || JSON.stringify(current?.owned_ranges) !== JSON.stringify(owned)) {
        await importsApi.saveJlptBackupLayout(config.id, { class_ids: ids, owned_ranges: owned });
      }
      setPreview(await importsApi.previewJlptBackup(config.id));
    } catch (e: any) { setError(e?.response?.data?.error?.message || e?.response?.data?.message || e.message || 'Không thể xem trước backup.'); }
    finally { setBusy(false); }
  };
  const commit = async () => {
    if (!preview) return;
    setBusy(true); setError('');
    try {
      await importsApi.runSheetBackup(config.id, { preview_token: preview.preview_token, approve_auto_ranges: approveAuto });
      onDone(); onClose();
    } catch (e: any) { setPreview(null); setError(e?.response?.data?.error?.message || e?.response?.data?.message || 'Backup thất bại; xem trước lại trước khi thử lại.'); }
    finally { setBusy(false); }
  };
  return <Modal isOpen onClose={() => !busy && onClose()} title={`Backup NKHT · ${config.name}`} size="xl"
    description="Web → workbook giáo viên đích riêng. Không ghi ngược file nguồn."
    footer={<div className="flex flex-wrap justify-end gap-2">
      <Button id="jlpt-backup-cancel" variant="outline" disabled={busy} onClick={onClose}>Đóng</Button>
      <Button id="jlpt-backup-preview" variant="outline" disabled={!loaded || busy} onClick={showPreview} isLoading={busy}>Xem trước vùng ghi</Button>
      <Button id="jlpt-backup-commit" disabled={!preview || busy || Date.parse(preview.expires_at) < Date.now()} onClick={commit}>Xác nhận backup</Button>
    </div>}>
    <div className="space-y-4">
      <p className="text-sm text-text-secondary">Lần đầu cần file đích mới theo đúng mẫu, dữ liệu backup trống. Giữ nguyên Setting, nhãn và công thức; không tự thêm sheet. Năm: {config.backup_year || 'Chưa chọn'}.</p>
      {config.target_spreadsheet_url && <a className="text-sm text-primary break-all" href={config.target_spreadsheet_url} target="_blank" rel="noreferrer">Mở workbook đích để đối chiếu vùng</a>}
      <Input id="jlpt-backup-class-ids" label="ID lớp JLPT (ngăn cách dấu phẩy)" value={classIds} disabled={!loaded || busy} onChange={e => { setClassIds(e.target.value); setPreview(null); }} />
      <Textarea id="jlpt-backup-owned-ranges" label="Vùng A1 được ghi — mỗi dòng một vùng" value={ranges} disabled={!loaded || busy} rows={6} onChange={e => { setRanges(e.target.value); setPreview(null); }}
        helperText="Cú pháp: 'Info'!A47:C58; lịch năm cần cột B, E và các cột ngày; NKHT cần B:D và F trở đi. Chọn từng vùng theo mẫu đích, không nhập dấu chấm phẩy." />
      {!loaded && !error && <p role="status" className="text-sm text-text-muted">Đang đọc cấu hình vùng…</p>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {preview && <section className="space-y-3" aria-label="Kết quả xem trước backup">
        <p className="text-sm font-semibold text-text-primary">{preview.changed_cells} ô thay đổi · {preview.pending_count} mục chờ duyệt (không xuất đề xuất A/C).</p>
        {preview.warnings.map((warning, i) => <p key={i} className="text-sm text-text-secondary">{warning}</p>)}
        <div className="max-h-80 overflow-auto rounded-lg border border-border">
          <table data-table="native" className="w-full text-left text-sm"><thead><tr><th scope="col" className="p-3">Ô đích</th><th scope="col" className="p-3">Trước</th><th scope="col" className="p-3">Sau</th></tr></thead><tbody>
            {preview.ranges.map(c => <tr key={c.range} className="border-t border-border"><td data-align="left" className="p-3 whitespace-nowrap">{c.range}</td><td data-align="left" className="p-3 break-all">{String(c.before) || 'Trống'}</td><td data-align="left" className="p-3 break-all">{String(c.after) || 'Trống'}</td></tr>)}
          </tbody></table>
          {!preview.changed_cells && <p className="p-3 text-text-muted">Không có ô cần thay đổi.</p>}
        </div>
        <label className="flex items-start gap-2 text-sm text-text-secondary"><input id="jlpt-backup-approve-auto" type="checkbox" checked={approveAuto} onChange={e => setApproveAuto(e.target.checked)} />Duyệt các vùng này cho AUTO theo đúng cấu hình hiện tại. Sửa đích/vùng hoặc chỉnh tay dữ liệu sẽ yêu cầu xem trước lại.</label>
      </section>}
    </div>
  </Modal>;
}
