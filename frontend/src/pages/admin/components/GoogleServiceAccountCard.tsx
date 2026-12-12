import { useCallback, useEffect, useState } from 'react';
import { Copy, KeyRound, Pencil, Trash2 } from 'lucide-react';
import { importsApi } from '../../../features/imports/api/imports.api';
import type { ServiceAccountInfo } from '../../../features/imports/types/imports.types';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Modal } from '../../../components/ui/Modal';
import { Textarea } from '../../../components/ui/Textarea';
import { useToast } from '../../../components/ui/Toast';

const SOURCES: Record<Exclude<ServiceAccountInfo['source'], 'NONE'>, string> = {
  DB: 'Cơ sở dữ liệu',
  ENV_FILE: 'File cấu hình môi trường',
  ENV_VARS: 'Biến môi trường',
};

const EMPTY_ACCOUNT: ServiceAccountInfo = {
  configured: false, clientEmail: null, projectId: null, source: 'NONE',
};

export function GoogleServiceAccountCard() {
  const toast = useToast();
  const [account, setAccount] = useState<ServiceAccountInfo | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [dialog, setDialog] = useState<'edit' | 'remove' | null>(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const loadAccount = useCallback(async (isCurrent: () => boolean = () => true) => {
    setLoadError(false);
    try {
      const data = await importsApi.getSheetSyncConfigs({ page: 1, pageSize: 1 });
      if (isCurrent()) setAccount(data.serviceAccount ?? EMPTY_ACCOUNT);
    } catch {
      if (isCurrent()) setLoadError(true);
    }
  }, []);

  useEffect(() => {
    let current = true;
    void loadAccount(() => current);
    return () => { current = false; };
  }, [loadAccount]);

  const close = () => {
    if (saving) return;
    setDialog(null);
    setDraft('');
    setError('');
  };

  const save = async () => {
    const json = dialog === 'edit' ? draft.trim() : null;
    if (dialog === 'edit') {
      try {
        JSON.parse(json ?? '');
      } catch {
        setError('Dán đầy đủ nội dung file JSON hợp lệ.');
        return;
      }
    }
    setSaving(true);
    setError('');
    try {
      const data = await importsApi.saveServiceAccount(json);
      setAccount(data.serviceAccount);
      setDialog(null);
      setDraft('');
      toast.success(json ? 'Đã lưu Google Service Account.' : 'Đã xóa khóa lưu trong cơ sở dữ liệu.');
    } catch (err) {
      const response = err as { response?: { data?: { error?: { message?: string }; message?: string } } };
      setError(response.response?.data?.error?.message || response.response?.data?.message ||
        'Không thể cập nhật Google Service Account.');
    } finally {
      setSaving(false);
    }
  };

  const copyEmail = async () => {
    if (!account?.clientEmail) return;
    try {
      await navigator.clipboard.writeText(account.clientEmail);
      toast.success('Đã sao chép email Service Account.');
    } catch {
      toast.warning('Không thể sao chép tự động. Hãy chọn và sao chép email.');
    }
  };

  return (
    <>
      <Card className="max-w-4xl">
        <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-primary-soft text-primary">
              <KeyRound className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <CardTitle className="flex flex-wrap items-center gap-2">
                Tài khoản dịch vụ
                {account && <Badge variant={account.configured ? 'success' : 'warning'} size="sm" dot>
                  {account.configured ? 'Đã cấu hình' : 'Chưa cấu hình'}
                </Badge>}
              </CardTitle>
              <CardDescription>Khóa dùng chung cho đồng bộ và sao lưu Google Sheets.</CardDescription>
            </div>
          </div>
          {account && <Button variant="outline" size="sm" className="shrink-0" onClick={() => setDialog('edit')}
            leftIcon={<Pencil className="h-4 w-4" />}>
            {account.configured ? 'Đổi khóa JSON' : 'Thêm khóa JSON'}
          </Button>}
        </CardHeader>
        <CardContent className="space-y-4">
          {loadError && <div className="flex flex-wrap items-center gap-3" role="alert">
            <span className="text-sm text-danger">Không tải được cấu hình Google Service Account.</span>
            <Button variant="outline" size="sm" onClick={() => { void loadAccount(); }}>Thử lại</Button>
          </div>}
          {!loadError && !account && <p className="text-sm text-text-secondary" role="status">Đang tải cấu hình…</p>}
          {account?.configured && <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div className="min-w-0 sm:col-span-2">
              <dt className="font-medium text-text-secondary">Email Service Account</dt>
              <dd className="mt-1 flex flex-wrap items-center gap-2">
                <code className="min-w-0 break-all">{account.clientEmail || '—'}</code>
                {account.clientEmail && <Button variant="ghost" size="sm" onClick={copyEmail}
                  leftIcon={<Copy className="h-4 w-4" />}>Sao chép</Button>}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="font-medium text-text-secondary">Project ID</dt>
              <dd className="mt-1 break-all">{account.projectId || '—'}</dd>
            </div>
            {account.source !== 'NONE' && <div>
              <dt className="font-medium text-text-secondary">Nguồn cấu hình</dt>
              <dd className="mt-1">{SOURCES[account.source]}</dd>
            </div>}
          </dl>}
          {account?.source === 'DB' && <Button variant="danger" size="sm" onClick={() => setDialog('remove')}
            leftIcon={<Trash2 className="h-4 w-4" />}>Xóa khóa đã lưu</Button>}
        </CardContent>
      </Card>
      <Modal
        isOpen={dialog !== null}
        onClose={close}
        closeOnOutsideClick={!saving}
        title={dialog === 'remove' ? 'Xóa khóa Google Service Account' : 'Cấu hình khóa JSON'}
        footer={<>
          <Button variant="outline" disabled={saving} onClick={close}>Hủy</Button>
          <Button variant={dialog === 'remove' ? 'danger' : 'primary'} isLoading={saving}
            disabled={dialog === 'edit' && !draft.trim()} onClick={() => { void save(); }}>
            {dialog === 'remove' ? 'Xóa khóa' : 'Lưu cấu hình'}
          </Button>
        </>}
      >
        {dialog === 'edit' ? <>
          <Textarea label="Nội dung file JSON" rows={8} className="font-mono" value={draft}
            spellCheck={false} autoComplete="off" disabled={saving} error={error}
            onChange={(event) => { setDraft(event.target.value); setError(''); }} />
          <p className="mt-3 text-sm text-text-secondary">
            Cấp quyền Người xem trên Sheet nguồn và quyền Người chỉnh sửa trên Sheet đích cho email Service Account.
          </p>
        </> : <>
          <p className="text-sm text-text-secondary">
            Sau khi xóa, hệ thống dùng khóa cấu hình qua môi trường nếu có.
          </p>
          {error && <p className="mt-3 text-sm text-danger" role="alert">{error}</p>}
        </>}
      </Modal>
    </>
  );
}
