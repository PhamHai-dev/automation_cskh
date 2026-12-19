import { useId, useState, type ChangeEvent, type FormEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { HorizontalTabs } from '../../../components/ui/HorizontalTabs';
import { Input } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';
import { Select, type SelectOption } from '../../../components/ui/Select';
import { Textarea } from '../../../components/ui/Textarea';
import { useToast } from '../../../components/ui/Toast';
import { useQuery } from '../../../hooks/useQuery';
import { normalizeProgramFilter } from '../../../lib/program-filter';
import { teachersApi } from '../../teachers/api/teachers.api';
import { TeacherLookupInput } from '../../teachers/components/TeacherLookupInput';
import { studentsApi } from '../api/students.api';
import type { Student } from '../types/students.types';
import {
  getChangedStudentFields, getStudentEditFields, studentEditTabs,
  studentFieldKey, studentFieldValue, type StudentEditTab,
} from '../utils/student-edit-fields';

type Props = {
  student: Student;
  statuses: SelectOption[];
  onClose: () => void;
  onSaved: () => void;
};

export function StudentEditModal({ student, statuses, onClose, onSaved }: Props) {
  const formId = useId();
  const toast = useToast();
  const [tab, setTab] = useState<StudentEditTab>('profile');
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ key: string; message: string }>();
  const enrollment = student.enrollments?.[0];
  const cls = enrollment?.enrollment_classes?.[0]?.class;
  const program = normalizeProgramFilter(enrollment?.program_type ?? null);
  const { data: teachers = [], isLoading: loadingTeachers } = useQuery({
    queryKey: ['teachers', 'lookup'],
    queryFn: (signal) => teachersApi.listForLookup(undefined, signal),
    staleTime: 5 * 60 * 1000,
    enabled: tab === 'class' && Boolean(cls),
  });
  const visibleFields = getStudentEditFields(student, statuses, draft.kaiwa_class_name);
  const edits = getChangedStudentFields(visibleFields, draft);
  const close = () => { if (!saving) onClose(); };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!enrollment || saving || !edits.length) return;

    const updates: Array<[string, string | number | null]> = [];
    const metadata: Array<[string, string | number | null]> = [];
    for (const item of edits) {
      const { field, label } = item;
      const key = studentFieldKey(field);
      const value = draft[key].trim();
      const number = Number(value);
      let message = '';
      if (field.required && !value) message = `${label} là thông tin bắt buộc.`;
      else if (field.type === 'email' && value && !/^\S+@\S+\.\S+$/.test(value)) message = 'Email không hợp lệ.';
      else if (key === 'teacher_code' && value && !teachers.some((teacher) => teacher.code === value)) {
        message = 'Chọn mã giáo viên trong danh sách.';
      }
      else if (field.type === 'number' && value &&
        (!Number.isInteger(number) || number < (field.min ?? 0) || (field.max != null && number > field.max))) {
        message = `${label} phải là số nguyên hợp lệ.`;
      }
      if (message) {
        setTab(item.tab);
        setError({ key, message });
        return;
      }
      const target = field.metadata ? metadata : updates;
      target.push([key, field.type === 'number' && value ? number : value || (field.metadata || field.type === 'number' ? null : '')]);
    }
    if (updates.some(([key, value]) => key === 'start_time' && value) &&
      !cls?.class_schedules?.[0] && !draft.schedule_pattern?.trim()) {
      setTab('class');
      setError({ key: 'schedule_pattern', message: 'Nhập buổi học để lưu giờ học.' });
      return;
    }

    setSaving(true);
    try {
      await studentsApi.update(student.id, {
        enrollment_id: enrollment.id,
        ...Object.fromEntries(updates),
        ...(metadata.length ? { program_metadata_patch: Object.fromEntries(metadata) } : {}),
      });
      toast.success('Đã lưu thay đổi của học viên');
      onSaved();
    } catch (err) {
      const response = (err as { response?: { data?: { error?: { message?: string }; message?: string } } }).response;
      toast.error(response?.data?.error?.message || response?.data?.message || 'Không thể lưu thay đổi của học viên');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={close}
      title={`Chỉnh sửa · ${student.full_name}`}
      description={program === 'JLPT' ? 'JLPT' : 'Kaiwa'}
      size="xl"
      dialogClassName="h-[44rem]"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={close} disabled={saving}>Hủy</Button>
          <Button type="submit" form={formId} isLoading={saving} disabled={!edits.length || !enrollment}>Lưu thay đổi</Button>
        </div>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex h-full min-h-0 flex-col gap-4">
        <HorizontalTabs ariaLabel="Nhóm thông tin chỉnh sửa" items={[...studentEditTabs]} value={tab} onChange={setTab} size="sm" className="shrink-0" />
        <div
          key={tab}
          className="grid min-h-0 flex-1 auto-rows-max grid-cols-1 content-start gap-3 overflow-y-auto overscroll-contain p-0.5 [scrollbar-gutter:stable] sm:grid-cols-2 lg:grid-cols-3"
        >
          {visibleFields.filter((item) => item.tab === tab).map(({ field, label }) => {
            const key = studentFieldKey(field);
            const value = draft[key] ?? studentFieldValue(field);
            const props = {
              label, value, disabled: saving, required: field.required,
              labelClassName: 'normal-case tracking-normal',
              readOnly: field.readOnly,
              error: error?.key === key ? error.message : undefined,
              onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
                const next = event.target.value;
                setDraft((current) => ({ ...current, [key]: next }));
                if (error?.key === key) setError(undefined);
              },
            };
            if (key === 'teacher_code' && !field.readOnly) {
              return (
                <div key={key}>
                  <TeacherLookupInput
                    by="code"
                    value={value}
                    teachers={teachers}
                    loading={loadingTeachers}
                    disabled={saving}
                    onChange={(next) => {
                      const teacher = teachers.find((item) => item.code === next.trim());
                      setDraft((current) => ({
                        ...current,
                        teacher_code: next,
                        ...(teacher ? { sheet_teacher_name: teacher.name } : {}),
                      }));
                      if (error?.key === key) setError(undefined);
                    }}
                    onSelect={(teacher) => {
                      setDraft((current) => ({ ...current, teacher_code: teacher.code, sheet_teacher_name: teacher.name }));
                      if (error?.key === key) setError(undefined);
                    }}
                  />
                  {props.error && <p role="alert" className="mt-1 text-xs text-danger">{props.error}</p>}
                </div>
              );
            }
            if (field.type === 'textarea') {
              return <div key={key} className="sm:col-span-2 lg:col-span-3"><Textarea {...props} rows={2} /></div>;
            }
            if (field.options && !field.readOnly) {
              const options = field.options.some((option) => option.value === value) || !value
                ? field.options : [...field.options, { value, label: value }];
              return <Select key={key} {...props} options={[{ value: '', label: '—' }, ...options]} />;
            }
            return <Input
              key={key}
              {...props}
              type={field.type === 'number' ? 'text' : field.type ?? 'text'}
              inputMode={field.type === 'number' ? 'numeric' : undefined}
            />;
          })}
        </div>
      </form>
    </Modal>
  );
}
