import { Router } from 'express';
import { TeachersController } from './teachers.controller';
import { authenticate, requireRoles } from '../../middlewares/auth.middleware';

const router = Router();
const controller = new TeachersController();

router.use(authenticate);

// Teacher self-service profile. Keep static /me before the parameterized /:id route.
router.get('/me', requireRoles(['TEACHER']), controller.getMyProfile);
router.patch('/me', requireRoles(['TEACHER']), controller.updateMyProfile);

// Everyone with these roles can view teachers to assign them to classes
router.get('/', requireRoles(['ADMIN', 'MANAGE', 'CS', 'TEACHER']), controller.list);
router.get('/:id', requireRoles(['ADMIN', 'MANAGE', 'CS', 'TEACHER']), controller.get);

// Only Admin/Manage can create/update teachers
router.post('/', requireRoles(['ADMIN', 'MANAGE']), controller.create);
router.patch('/:id', requireRoles(['ADMIN', 'MANAGE']), controller.update);
router.post('/:id/account', requireRoles(['ADMIN', 'MANAGE']), controller.provisionAccount);
router.delete('/:id', requireRoles(['ADMIN']), controller.delete);

export { router as teachersRouter };
