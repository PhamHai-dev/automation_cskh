import { Router } from 'express';
import { AuthController } from './auth.controller';
import { authenticateIncludingCtv } from '../../middlewares/auth.middleware';

const authRouter = Router();
const authController = new AuthController();

authRouter.post('/login', authController.login);
authRouter.post('/refresh', authController.refresh);
authRouter.post('/logout', authenticateIncludingCtv, authController.logout);
authRouter.get('/me', authenticateIncludingCtv, authController.me);

export { authRouter };
