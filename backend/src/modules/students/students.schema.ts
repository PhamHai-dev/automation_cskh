import { z } from 'zod';

const programMetadataSchema = z.object({
  learning_source: z.string().trim().nullable().optional(),
}).passthrough().optional().nullable();

export const createStudentSchema = z.object({
  body: z.object({
    // Student fields
    external_id: z.string().optional(),
    full_name: z.string().min(1),
    gender: z.string().optional(),
    phone: z.string().optional(),
    email: z.string().email().optional().or(z.literal('')),
    date_of_birth: z.string().optional(),
    birth_year: z.number().int().min(1900).max(2100).optional(),
    occupation: z.string().optional(),
    zalo_uid: z.string().optional(),
    line_uid: z.string().optional(),
    note: z.string().optional(),

    // Enrollment & Course fields
    program_type: z.enum(['JLPT', 'KAIWA']).optional(),
    program_metadata: programMetadataSchema,
    cs_id: z.number().int().positive().optional(),
    package_code: z.string().optional(),
    course_code: z.string().optional(),
    paid_at: z.string().optional(),
    sale_name: z.string().optional(),
    student_source_status: z.string().optional(),
    course_content: z.string().optional(),
    payment_status: z.string().optional(),
    level: z.string().optional(),
    total_sessions: z.union([z.number(), z.string()]).optional(),
    external_remaining_sessions: z.union([z.number(), z.string()]).optional(),
    attended_previous_years: z.union([z.number(), z.string()]).optional().nullable(),
    class_model: z.string().optional(),
    sales_note: z.string().optional(),
    start_date: z.string().optional(),
    end_date: z.string().optional(),
    status: z.enum(['WAITING_CLASS', 'STUDYING', 'PAUSED', 'FINISHED', 'UPCOMING', 'NOT_STARTED', 'CANCELLED']).optional(),

    // Class & Schedule fields
    class_id: z.number().optional(),
    class_name: z.string().optional(),
    teacher_name: z.string().optional(),
    teacher_code: z.string().optional(),
    start_time: z.string().optional(),
    schedule_pattern: z.string().optional(),

    // Care & Reports fields
    study_report_url: z.string().optional(),
    exchange_info: z.string().optional(),
    callback_note: z.string().optional(),
    hot_issue_note: z.string().optional(),
    post_course_care: z.string().optional(),
    handed_over_at: z.string().optional(),
    account_created_at: z.string().optional(),
  })
});

export const updateStudentSchema = z.object({
  body: z.object({
    enrollment_id: z.number().int().positive(),
    // Student fields
    external_id: z.string().optional(),
    full_name: z.string().min(1).optional(),
    gender: z.string().optional(),
    phone: z.string().optional(),
    email: z.string().email().optional().or(z.literal('')),
    date_of_birth: z.string().optional(),
    birth_year: z.number().int().min(1900).max(2100).nullable().optional(),
    occupation: z.string().optional(),
    zalo_uid: z.string().optional(),
    line_uid: z.string().optional(),
    note: z.string().optional(),

    // Enrollment & Course fields
    program_type: z.enum(['JLPT', 'KAIWA']).optional(),
    program_metadata: programMetadataSchema,
    program_metadata_patch: z.object({
      learning_source: z.string().trim().nullable().optional(),
      active_state: z.string().trim().nullable().optional(),
      expected_start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      tuition_fee: z.number().finite().nonnegative().nullable().optional(),
      kaiwa_class_name: z.string().trim().nullable().optional(),
      sheet_teacher_name: z.string().trim().nullable().optional(),
    }).optional(),
    cs_id: z.number().int().positive().optional(),
    package_code: z.string().optional(),
    course_code: z.string().optional(),
    paid_at: z.string().optional(),
    sale_name: z.string().optional(),
    student_source_status: z.string().optional(),
    course_content: z.string().optional(),
    course_teacher_type: z.string().trim().optional(),
    payment_status: z.string().optional(),
    level: z.string().optional(),
    total_sessions: z.union([z.number(), z.string()]).optional(),
    external_remaining_sessions: z.union([z.number(), z.string()]).optional(),
    attended_previous_years: z.union([z.number(), z.string()]).optional().nullable(),
    class_model: z.string().optional(),
    sales_note: z.string().optional(),
    start_date: z.string().optional(),
    end_date: z.string().optional(),
    status: z.enum(['WAITING_CLASS', 'STUDYING', 'PAUSED', 'FINISHED', 'UPCOMING', 'NOT_STARTED', 'CANCELLED']).optional(),

    // Class & Schedule fields
    class_id: z.number().optional(),
    class_name: z.string().optional(),
    teacher_name: z.string().optional(),
    teacher_code: z.string().optional(),
    start_time: z.string().optional(),
    schedule_pattern: z.string().optional(),

    // Care & Reports fields
    study_report_url: z.string().optional(),
    exchange_info: z.string().optional(),
    callback_note: z.string().optional(),
    hot_issue_note: z.string().optional(),
    post_course_care: z.string().optional(),
    handed_over_at: z.string().optional(),
    account_created_at: z.string().optional(),
  })
});

export const updateJlptAttendanceReportSchema = z.object({
  body: z.object({
    enrollment_id: z.number().int().positive().optional(),
    exchange_info: z.string().optional(),
    status: z
      .enum([
        'WAITING_CLASS',
        'STUDYING',
        'PAUSED',
        'FINISHED',
        'UPCOMING',
        'NOT_STARTED',
        'CANCELLED',
      ])
      .optional(),
    class_code: z.string().optional(),
    overrides: z
      .object({
        attended_sessions: z.number().nullable().optional(),
        total_marked_sessions: z.number().nullable().optional(),
        average_exam_score: z.number().nullable().optional(),
        homework_completed_sessions: z.number().nullable().optional(),
        max_consecutive_absent: z.number().nullable().optional(),
        max_consecutive_no_homework: z.number().nullable().optional(),
      })
      .optional(),
    test_scores: z.record(z.union([z.string(), z.number(), z.null()])).optional(),
    nkht_sessions: z
      .array(
        z.object({
          session_number: z.number().int().positive(),
          session_label: z.string().optional(),
          attendance: z.enum(['O', 'X', '']).optional(),
          preparation: z.string().optional(),
          attitude: z.string().optional(),
          homework_status: z.string().optional(),
          homework_done: z.boolean().optional(),
          homework_score: z.number().nullable().optional(),
          exam_score: z.union([z.number(), z.string(), z.null()]).optional(),
          note: z.string().optional(),
        }),
      )
      .optional(),
  }),
});
