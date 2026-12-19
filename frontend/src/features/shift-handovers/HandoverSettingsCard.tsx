import { useEffect, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { useToast } from '../../components/ui/Toast';
import { normalizeClockTime } from '../../lib/dateTime';
import { handoverApi, handoverError, personLabel, type Person } from './shift-handovers.api';

const empty = { ctvId: 0, startTime: '', endTime: '' };

export function HandoverSettingsCard() {
  const toast = useToast();
  const [settings, setSettings] = useState(empty);
  const [people, setPeople] = useState<Person[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    handoverApi.getSettings(controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setSettings(data.settings ?? empty);
      setPeople(data.ctvOptions);
    }).catch(err => {
      if (!controller.signal.aborted) setError(handoverError(err));
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision]);

  return (
    <Card>
      <CardHeader><CardTitle>Lịch trực hằng ngày</CardTitle></CardHeader>
      <CardContent>
        {error && <p role="alert" className="mb-3 text-sm text-danger">{error}</p>}
        {error && !people.length ? (
          <Button variant="outline" size="sm" onClick={() => setRevision(value => value + 1)}>Thử lại</Button>
        ) : (
          <form className="space-y-3" onSubmit={async event => {
            event.preventDefault();
            const startTime = normalizeClockTime(settings.startTime);
            const endTime = normalizeClockTime(settings.endTime);
            if (!startTime || !endTime) {
              setError('Nhập giờ hợp lệ theo định dạng HH:mm, ví dụ 18:30.');
              return;
            }
            if (startTime === endTime) {
              setError('Giờ bắt đầu và kết thúc ca phải khác nhau.');
              return;
            }
            const payload = { ...settings, startTime, endTime };
            setSaving(true);
            setError('');
            try {
              await handoverApi.saveSettings(payload);
              setSettings(payload);
              toast.success('Đã lưu cấu hình CTV');
            } catch (err) {
              setError(handoverError(err));
            } finally {
              setSaving(false);
            }
          }}>
            <div className="grid gap-3 sm:grid-cols-3 [&_.ui-field>label]:normal-case [&_.ui-field>label]:tracking-normal">
              <Select label="Tài khoản CTV" required disabled={loading || saving} value={settings.ctvId || ''}
                onChange={e => setSettings(value => ({ ...value, ctvId: Number(e.target.value) }))}
                options={[{ value: '', label: 'Chọn CTV' }, ...people.map(person => ({ value: person.id, label: personLabel(person) }))]} />
              {(['startTime', 'endTime'] as const).map(field => (
                <Input
                  key={field}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  label={field === 'startTime' ? 'Giờ bắt đầu' : 'Giờ kết thúc'}
                  placeholder="HH:mm"
                  required
                  disabled={loading || saving}
                  value={settings[field]}
                  onChange={e => {
                    const text = e.target.value;
                    setSettings(value => ({ ...value, [field]: text }));
                  }}
                  onBlur={e => {
                    const time = normalizeClockTime(e.target.value);
                    if (time) setSettings(value => ({ ...value, [field]: time }));
                  }}
                />
              ))}
            </div>
            <p className="text-sm text-text-secondary">Nhập giờ Việt Nam theo định dạng 24 giờ (HH:mm). Đến giờ bắt đầu, hệ thống tự gửi việc đã lưu cho CTV.</p>
            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={loading || !settings.ctvId} isLoading={saving}>Lưu cấu hình</Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
