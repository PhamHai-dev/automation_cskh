import { useState } from 'react';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { WeeklySessionCalendar, type WeeklySessionCard } from '../../attendance/components/WeeklySessionCalendar';
import { cleanClassIdentifier, normalizeClassModel, type Attendance, type Class, type ClassSession } from '../types/classes.types';
import { formatSessionDate, toLocalDateString } from './AttendanceMatrix';
import { DRAWER_STATUS_CONFIG } from './AttendanceSessionDrawer';

interface Student {
  enrollment_class_id: number;
  full_name: string;
  external_id: string;
}

interface TeacherWeeklyAttendanceProps {
  days: Date[];
  classes: Class[];
  hideEmptyDays: boolean;
  getStudents: (cls: Class) => Student[];
  getDaySessions: (classId: number, date: string) => ClassSession[];
  getAttendance: (enrollmentClassId: number, sessionId: number) => Attendance | undefined;
  onOpenAttendance: (cls: Class, session: ClassSession, caNumber: number) => void;
}

export function TeacherWeeklyAttendance({
  days, classes, hideEmptyDays, getStudents, getDaySessions, getAttendance, onOpenAttendance,
}: TeacherWeeklyAttendanceProps) {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const details = classes.flatMap((cls) => {
    const students = getStudents(cls);
    const memberships = new Map(cls.enrollment_classes?.map((enrollment) => [Number(enrollment.id), enrollment]));

    return days.flatMap((day) => {
      const date = toLocalDateString(day);
      return getDaySessions(cls.id, date).map((session, index) => {
        const participants = students.flatMap((student) => {
          const attendance = getAttendance(student.enrollment_class_id, session.id);
          const membership = memberships.get(student.enrollment_class_id);
          const start = formatSessionDate(membership?.start_date);
          const end = formatSessionDate(membership?.end_date);
          const enrolledOnDate = (!start || start <= date) && (!end || end >= date) && (
            membership?.status === 'ACTIVE' || !membership?.status ||
            (Boolean(end) && ['COMPLETED', 'TRANSFERRED'].includes(membership.status))
          );
          return attendance || enrolledOnDate ? [{ student, attendance }] : [];
        });
        const marked = participants.filter(({ attendance }) => attendance?.teacher_status).length;
        const model = normalizeClassModel(cls.model_type, participants.length);
        const single = model === '1:1' && participants.length === 1 ? participants[0] : undefined;
        const singleStatus = single?.attendance?.teacher_status;
        const progress = session.status === 'CANCELLED' ? 'cancelled'
          : marked === 0 ? 'pending' : marked === participants.length ? 'complete' : 'partial';
        const card: WeeklySessionCard = {
          id: session.id,
          date,
          caNumber: index + 1,
          startTime: session.start_time,
          endTime: session.end_time,
          className: cleanClassIdentifier(cls.class_name) || cls.class_name,
          model,
          participants: single?.student.full_name || `${participants.length} học viên`,
          progress,
          status: progress === 'cancelled' ? 'Đã hủy' : progress === 'pending' ? 'Chưa chấm' : single
            ? (singleStatus ? DRAWER_STATUS_CONFIG[singleStatus].label : 'Chưa chấm')
            : `Đã chấm ${marked}/${participants.length}`,
          lesson: single?.attendance?.lesson_topic,
        };
        return { cls, day, session, caNumber: index + 1, participants, card };
      });
    });
  });
  const selected = details.find(({ session }) => session.id === selectedId);

  return (
    <>
      <WeeklySessionCalendar
        days={days}
        dateKey={toLocalDateString}
        sessions={details.map(({ card }) => card)}
        onSelect={setSelectedId}
        title="Lịch sử điểm danh theo tuần"
        emptyDay="Chưa có ca được ghi nhận"
        hideEmptyDays={hideEmptyDays}
      />
      {selected && (
        <Modal
          isOpen
          onClose={() => setSelectedId(null)}
          size="lg"
          title={selected.card.className}
          description={[
            selected.day.toLocaleDateString('vi-VN'),
            `Ca ${selected.caNumber}`,
            selected.card.startTime || selected.card.endTime
              ? `${selected.card.startTime || '—'} – ${selected.card.endTime || '—'}`
              : 'Chưa xếp giờ',
            selected.card.status,
          ].join(' · ')}
          footer={
            <>
              <Button type="button" variant="outline" onClick={() => setSelectedId(null)}>Đóng</Button>
              {selected.card.progress !== 'cancelled' && (
                <Button type="button" onClick={() => {
                  setSelectedId(null);
                  onOpenAttendance(selected.cls, selected.session, selected.caNumber);
                }}>Đến Nhập điểm danh</Button>
              )}
            </>
          }
        >
          {selected.participants.length === 0 ? (
            <p className="text-sm text-text-secondary">Chưa có học viên trong ca này.</p>
          ) : (
            <ul className="space-y-2">
              {selected.participants.map(({ student, attendance }) => {
                const status = attendance?.teacher_status;
                const fields = [
                  { label: 'Bài học', value: attendance?.lesson_topic },
                  { label: 'Ghi chú giáo viên', value: attendance?.teacher_note },
                  { label: 'Ghi chú CSKH', value: attendance?.cs_note },
                ].filter(({ value }) => value);
                return (
                  <li key={student.enrollment_class_id} className="rounded-lg border border-border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="break-words text-sm font-semibold text-text-primary">
                        {student.full_name} <span className="font-normal text-text-secondary">({student.external_id})</span>
                      </p>
                      <Badge size="sm" variant={status ? 'info' : 'neutral'}>
                        {status ? DRAWER_STATUS_CONFIG[status].label : 'Chưa chấm'}
                      </Badge>
                    </div>
                    {fields.length > 0 && (
                      <dl className="mt-2 space-y-1 text-xs">
                        {fields.map(({ label, value }) => (
                          <div key={label}>
                            <dt className="font-semibold text-text-secondary">{label}</dt>
                            <dd className="whitespace-pre-wrap break-words text-text-primary">{value}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Modal>
      )}
    </>
  );
}
