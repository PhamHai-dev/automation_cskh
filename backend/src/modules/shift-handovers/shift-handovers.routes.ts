import { Router } from 'express';
import multer from 'multer';
import { authenticateIncludingCtv, requireRoles } from '../../middlewares/auth.middleware';
import * as controller from './shift-handovers.controller';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 1 } });
router.use(authenticateIncludingCtv);
router.get('/', requireRoles(['ADMIN', 'MANAGE', 'CS', 'CTV']), controller.list);
router.get('/settings', requireRoles(['ADMIN']), controller.getSettings);
router.put('/settings', requireRoles(['ADMIN']), controller.putSettings);
router.get('/enrollments', requireRoles(['CS']), controller.lookup);
router.put('/shifts/:date', requireRoles(['ADMIN']), controller.configure);
router.post('/shifts/:date/close', requireRoles(['CTV']), controller.close);
router.post('/items', requireRoles(['CS', 'CTV']), controller.create);
router.patch('/items/:id', requireRoles(['CS', 'CTV']), controller.update);
router.delete('/items/:id', requireRoles(['CS']), controller.deleteHandover);
router.post('/send', requireRoles(['CS']), controller.send);
router.post('/import/preview', requireRoles(['ADMIN']), upload.single('file'), controller.preview);
router.post('/import/confirm', requireRoles(['ADMIN']), upload.single('file'), controller.commit);

export default router;
