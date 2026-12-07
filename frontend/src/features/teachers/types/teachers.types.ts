export interface TeacherUser {
  id: number;
  email: string;
  active: boolean;
  last_login_at?: string;
}

export const TEACHING_PROGRAM_LABELS = {
  KAIWA: 'Kaiwa',
  JLPT: 'JLPT',
  KAIWA_AND_JLPT: 'Kaiwa và JLPT',
} as const;

export type TeacherTeachingProgram = keyof typeof TEACHING_PROGRAM_LABELS;

export interface Teacher {
  id: number;
  code: string;
  name: string;
  phone?: string;
  email?: string;
  teacher_type?: 'VIETNAMESE' | 'JAPANESE' | 'OTHER';
  teaching_program?: TeacherTeachingProgram | null;
  teaching_level?: string | null;
  active: boolean;
  user_id?: number | null;
  user?: TeacherUser | null;
  created_at?: string;
  updated_at?: string;
}

export interface CreateTeacherDTO {
  code?: string;
  name: string;
  phone?: string;
  email?: string;
  teacher_type?: 'VIETNAMESE' | 'JAPANESE' | 'OTHER';
  teaching_program?: TeacherTeachingProgram | null;
  teaching_level?: string | null;
  active?: boolean;
}

export interface UpdateTeacherDTO {
  code?: string;
  name?: string;
  phone?: string;
  email?: string;
  teacher_type?: 'VIETNAMESE' | 'JAPANESE' | 'OTHER';
  teaching_program?: TeacherTeachingProgram | null;
  teaching_level?: string | null;
  active?: boolean;
}

export interface UpdateMyTeacherProfileDTO {
  phone?: string | null;
  email?: string | null;
}

export interface ProvisionAccountDTO {
  email: string;
  password?: string;
}
