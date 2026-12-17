import type { ProgramFilter } from '../../../lib/program-filter';
import type { Enrollment } from '../../enrollments/types/enrollments.types';

export function findStudyReportEnrollment(enrollments: readonly Enrollment[] = [], program: ProgramFilter) {
  const programEnrollments = enrollments.filter(
    (enrollment) => (enrollment.program_type || 'KAIWA').toUpperCase() === program,
  );
  const latestEnrollment = programEnrollments[0];
  if (program === 'JLPT') return latestEnrollment;

  return programEnrollments.find((enrollment) => {
    if (enrollment.study_report_url?.trim()) return true;
    const metadata = enrollment.program_metadata;
    return metadata && typeof metadata === 'object' && 'study_report' in metadata && Boolean(metadata.study_report);
  }) ?? latestEnrollment;
}
