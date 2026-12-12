import { Request, Response, NextFunction } from 'express';
import { TeachersService } from './teachers.service';
import {
  createTeacherSchema,
  updateTeacherSchema,
  updateMyTeacherProfileSchema,
  provisionAccountSchema,
} from './teachers.schema';
import { parsePaginationQuery, parseSearchQuery } from '../../shared/utils/query-validation';
import { AppError } from '../../middlewares/error.middleware';

const teachersService = new TeachersService();

export class TeachersController {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const pagination = parsePaginationQuery(req.query as Record<string, any>, 20);
      const search = parseSearchQuery(req.query.search, 100);
      let active: boolean | undefined;
      if (req.query.active !== undefined && req.query.active !== '') {
        const rawActive = String(req.query.active).trim().toLowerCase();
        if (rawActive === 'true' || rawActive === '1') active = true;
        else if (rawActive === 'false' || rawActive === '0') active = false;
        else throw new AppError(400, 'Tham số active không hợp lệ (true/false)');
      }

      const teacherType =
        typeof req.query.teacher_type === 'string' && req.query.teacher_type.trim()
          ? req.query.teacher_type.trim().toUpperCase()
          : undefined;
      if (teacherType && !['VIETNAMESE', 'JAPANESE', 'OTHER'].includes(teacherType)) {
        throw new AppError(400, 'Tham số teacher_type không hợp lệ');
      }

      const accountStatus =
        typeof req.query.account_status === 'string' && req.query.account_status.trim()
          ? req.query.account_status.trim().toUpperCase()
          : undefined;
      if (
        accountStatus &&
        !['HAS_ACCOUNT', 'NO_ACCOUNT', 'ACTIVE_ACCOUNT', 'LOCKED_ACCOUNT', 'PROVISIONED', 'UNPROVISIONED'].includes(
          accountStatus,
        )
      ) {
        throw new AppError(400, 'Tham số account_status không hợp lệ');
      }

      const result = await teachersService.getTeachersWithMeta({
        page: pagination.page,
        pageSize: pagination.pageSize,
        // A list endpoint must not load the entire teacher table by default.
        // The frontend always sends page/pageSize, but API consumers may not.
        isPaginated: true,
        search,
        active,
        teacherType,
        accountStatus,
      });
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  async get(req: Request, res: Response, next: NextFunction) {
    try {
      const id = parseInt(req.params.id);
      const teacher = await teachersService.getTeacherById(id);
      res.json({ data: teacher, meta: null });
    } catch (error) {
      next(error);
    }
  }

  async getMyProfile(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw new AppError(401, 'Chưa xác thực');
      const teacher = await teachersService.getMyProfile(req.user.id);
      res.json({ data: teacher, meta: null });
    } catch (error) {
      next(error);
    }
  }

  async updateMyProfile(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw new AppError(401, 'Chưa xác thực');
      const validated = updateMyTeacherProfileSchema.parse({ body: req.body });
      const teacher = await teachersService.updateMyProfile(req.user.id, validated.body);
      res.json({ data: teacher, meta: null });
    } catch (error: any) {
      if (error.name === 'ZodError') {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Dữ liệu liên hệ không hợp lệ',
            details: error.errors,
          },
        });
        return;
      }
      next(error);
    }
  }

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const validated = createTeacherSchema.parse({ body: req.body });
      const teacher = await teachersService.createTeacher(validated.body);
      res.status(201).json({ data: teacher, meta: null });
    } catch (error: any) {
      if (error.name === 'ZodError') {
        res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Dữ liệu không hợp lệ', details: error.errors } });
        return;
      }
      next(error);
    }
  }

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const id = parseInt(req.params.id);
      const validated = updateTeacherSchema.parse({ body: req.body });
      const teacher = await teachersService.updateTeacher(id, validated.body);
      res.json({ data: teacher, meta: null });
    } catch (error: any) {
      if (error.name === 'ZodError') {
        res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Dữ liệu không hợp lệ', details: error.errors } });
        return;
      }
      next(error);
    }
  }

  async provisionAccount(req: Request, res: Response, next: NextFunction) {
    try {
      const id = parseInt(req.params.id);
      const validated = provisionAccountSchema.parse({ body: req.body });
      const teacher = await teachersService.provisionAccount(id, validated.body, req.user?.id);
      res.json({ data: teacher, meta: null });
    } catch (error: any) {
      if (error.name === 'ZodError') {
        res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Dữ liệu không hợp lệ', details: error.errors } });
        return;
      }
      next(error);
    }
  }

  async delete(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Number(req.params.id);
      if (!/^\d+$/.test(req.params.id) || id < 1 || id > 2_147_483_647) {
        throw new AppError(400, 'Mã định danh giáo viên không hợp lệ');
      }
      if (!req.user?.id) throw new AppError(401, 'Chưa xác thực');
      await teachersService.deleteTeacher(id, req.user.id);
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }
}
