import type { Prisma, PrismaClient, Student } from '@prisma/client';

export const KAIWA_STUDY_REPORT_SHEET = '会話 3 - 学習レポート';
const STUDENT_SOURCE_PREFIX = 'KAIWA_STUDY_REPORT_STUDENT_';
const BACKFILL_KEY = 'kaiwa_study_report_sources_backfill_v1';
const SOURCE_NAME_PREFIX = 'Báo cáo học tập Kaiwa - ';

export function kaiwaStudyReportSourceCode(studentId: number) {
  return `${STUDENT_SOURCE_PREFIX}${studentId}`;
}

export function kaiwaStudyReportStudentId(code: string): number | undefined {
  const suffix = code.toUpperCase().startsWith(STUDENT_SOURCE_PREFIX)
    ? code.slice(STUDENT_SOURCE_PREFIX.length)
    : '';
  return /^[1-9]\d{0,9}$/.test(suffix) ? Number(suffix) : undefined;
}

export async function createKaiwaStudyReportSource(
  tx: Prisma.TransactionClient,
  student: Pick<Student, 'id' | 'external_id' | 'full_name'>,
  csId: number,
) {
  if (student.external_id) {
    const existing = await tx.googleSheetSyncConfig.findFirst({
      where: {
        flow_type: 'STUDY_REPORT',
        program_type: 'KAIWA',
        target_student_external_id: student.external_id,
        NOT: { code: { startsWith: STUDENT_SOURCE_PREFIX } },
      },
      select: { id: true },
    });
    if (existing) return;
  }

  const name = `${SOURCE_NAME_PREFIX}${student.full_name}`;
  const created = await tx.googleSheetSyncConfig.createMany({
    data: {
      code: kaiwaStudyReportSourceCode(student.id),
      name: Array.from(name).slice(0, 191).join(''),
      flow_type: 'STUDY_REPORT',
      program_type: 'KAIWA',
      source_type: 'GOOGLE_SHEET',
      sheet_name: KAIWA_STUDY_REPORT_SHEET,
      header_row: 1,
      target_student_external_id: student.external_id,
      target_student_name: student.full_name,
      default_cs_id: csId,
      enabled: false,
      last_status: 'IDLE',
    },
    skipDuplicates: true,
  });
  return created.count ? kaiwaStudyReportSourceCode(student.id) : undefined;
}

export async function backfillKaiwaStudyReportSources(db: PrismaClient) {
  const completed = await db.appSetting.findUnique({ where: { key: BACKFILL_KEY }, select: { key: true } });
  if (completed) return;

  await db.$transaction(async (tx) => {
    // The unique setting key serializes the first run across backend instances.
    const claimed = await tx.appSetting.createMany({
      data: { key: BACKFILL_KEY, value: true },
      skipDuplicates: true,
    });
    if (!claimed.count) return;

    await tx.$executeRaw`
      INSERT IGNORE INTO google_sheet_sync_configs (
        code, name, flow_type, source_type, program_type, sheet_name, header_row,
        target_student_external_id, target_student_name, default_cs_id, enabled, last_status, updated_at
      )
      SELECT CONCAT(${STUDENT_SOURCE_PREFIX}, student.id), LEFT(CONCAT(${SOURCE_NAME_PREFIX}, student.full_name), 191),
        'STUDY_REPORT', 'GOOGLE_SHEET', 'KAIWA', ${KAIWA_STUDY_REPORT_SHEET}, 1,
        student.external_id, student.full_name, enrollment.cs_id, FALSE, 'IDLE', CURRENT_TIMESTAMP(3)
      FROM students AS student
      INNER JOIN enrollments AS enrollment ON enrollment.id = (
        SELECT candidate.id FROM enrollments AS candidate
        WHERE candidate.student_id = student.id AND candidate.program_type = 'KAIWA'
        ORDER BY candidate.created_at DESC, candidate.id DESC LIMIT 1
      )
      LEFT JOIN google_sheet_sync_configs AS existing
        ON existing.flow_type = 'STUDY_REPORT' AND existing.program_type = 'KAIWA'
        AND (
          existing.code = CONCAT(${STUDENT_SOURCE_PREFIX}, student.id)
          OR (
            LEFT(existing.code, ${STUDENT_SOURCE_PREFIX.length}) <> ${STUDENT_SOURCE_PREFIX}
            AND (
              existing.target_student_external_id = student.external_id
              OR (existing.target_student_external_id IS NULL AND existing.target_student_name = student.full_name
                AND NOT EXISTS (
                  SELECT 1 FROM students AS other
                  WHERE other.full_name = student.full_name AND other.deleted_at IS NULL AND other.id <> student.id
                ))
            )
          )
        )
      WHERE student.deleted_at IS NULL AND existing.id IS NULL
    `;
  }, { timeout: 60_000 });
}
