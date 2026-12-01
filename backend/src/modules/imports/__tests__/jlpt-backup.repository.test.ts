jest.mock('../../../prisma/client', () => ({ prisma: {} }));
import { readJlptBackupSnapshot, jlptBackupCsScope } from '../jlpt-backup.repository';
const actor = { id: 2, roles: ['CS'] } as any;
function dbFixture() {
  const ec = { id: 8, status: 'TRANSFERRED', enrollment: { student: { external_id: 'HV', full_name: 'Student' } },
    attendance: [{ class_session_id: 70, teacher_status: 'ATTENDED', teacher_note: null, cs_status: 'LEAVE_B', status: 'LEAVE_B' }],
    jlpt_learning_records: [{ class_session_id: 71, homework_completed: true }, { class_session_id: 70, homework_completed: false, test_correct_answers: 0 }] };
  return { class: { findMany: jest.fn().mockResolvedValue([{ id: 7, class_code: 'JLPT', level: 'N4', class_teachers: [], enrollment_classes: [ec],
    class_sessions: [70, 71].map((id, i) => ({ id, session_number: i + 1, session_date: new Date('2026-01-01'), start_time: '18:30', end_time: '20:30', session_type: 'LESSON', session_title: null })) }]) },
    jlptNormalizationTask: { count: jest.fn().mockResolvedValue(1) }, manageAssignment: { findMany: jest.fn() } };
}
describe('JLPT backup enrollment repository scope', () => {
  it('CS queries owned/viewer enrollment, excludes archives and uses existing transferred attendance only', async () => {
    const db = dbFixture(), result = await readJlptBackupSnapshot(db as any, [7], 2026, actor);
    const query = (db.class.findMany.mock.calls as any)[0][0];
    expect(query.include.enrollment_classes.where.enrollment).toEqual({ student: { deleted_at: null }, OR: [{ cs_id: { in: [2] } }, { cs_viewers: { some: { cs_id: { in: [2] } } } }] });
    expect(result.classes[0].students[0].learning).toEqual([expect.objectContaining({ class_session_id: 70, homework_completed: false, test_correct_answers: 0 })]);
    expect(result.classes[0].students[0].attendance[0]).not.toHaveProperty('cs_status'); expect(result.pendingCount).toBe(1);
  });
  it('MANAGE limits to assigned teams, multi-role TEACHER does not widen scope', async () => {
    const db = dbFixture(); db.manageAssignment.findMany.mockResolvedValue([{ cs_group: { members: [{ user_id: 4 }] } }]);
    await expect(jlptBackupCsScope({ id: 2, roles: ['MANAGE', 'TEACHER'] } as any, db)).resolves.toEqual([2, 4]);
    await expect(jlptBackupCsScope({ id: 2, roles: ['TEACHER'] } as any, db)).rejects.toThrow();
  });
  it('rejects nonexistent/non-JLPT or unscoped selected classes', async () => {
    const db = dbFixture(); db.class.findMany.mockResolvedValue([]); await expect(readJlptBackupSnapshot(db as any, [7], 2026, actor)).rejects.toThrow();
  });
});
