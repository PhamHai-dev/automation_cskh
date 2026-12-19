import { Router } from 'express';
import { StudentsController } from './students.controller';
import { authenticateIncludingCtv, requireRoles } from '../../middlewares/auth.middleware';

const router = Router();
const controller = new StudentsController();

router.use(authenticateIncludingCtv);

// CTV has read-only access to the student and report views.
router.get('/', requireRoles(['ADMIN', 'MANAGE', 'CS', 'CTV']), controller.list);
router.get(
  '/jlpt-attendance-report',
  requireRoles(['ADMIN', 'MANAGE', 'CS', 'TEACHER', 'CTV']),
  controller.getJlptAttendanceReport,
);
router.get('/:id', requireRoles(['ADMIN', 'MANAGE', 'CS', 'TEACHER', 'CTV']), controller.get);

// CS/MANAGE/ADMIN can create/update students; TEACHER can update study report of assigned students
router.post('/', requireRoles(['ADMIN', 'MANAGE', 'CS']), controller.create);
router.patch(
  '/:id/jlpt-attendance-report',
  requireRoles(['ADMIN', 'MANAGE', 'CS', 'TEACHER']),
  controller.updateJlptAttendanceReport,
);
router.patch('/:id', requireRoles(['ADMIN', 'MANAGE', 'CS', 'TEACHER']), controller.update);
router.put('/:id', requireRoles(['ADMIN', 'MANAGE', 'CS', 'TEACHER']), controller.update);
router.delete('/:id', requireRoles(['ADMIN']), controller.softDelete);

export { router as studentsRouter };
