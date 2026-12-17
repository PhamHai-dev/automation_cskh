import { z } from 'zod';

const roles = z.array(z.enum(['ADMIN', 'MANAGE', 'CS', 'TEACHER', 'CTV'])).min(1);

export const createUserSchema = z.object({
  body: z.object({
    code: z.string().optional(),
    email: z.string().email(),
    name: z.string().min(1),
    phone: z.string().optional(),
    password: z.string().min(6),
    roles,
    staff_code: z.string().optional().nullable(),
  }),
});

export const updateUserSchema = z.object({
  body: z.object({
    code: z.string().optional(),
    name: z.string().optional(),
    phone: z.string().optional(),
    roles: roles.optional(),
    staff_code: z.string().optional().nullable(),
  }),
});
