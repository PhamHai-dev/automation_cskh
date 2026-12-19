import { Router, type RequestHandler } from 'express';
import { PreferencesController } from './preferences.controller';
import { authenticate, authenticateIncludingCtv } from '../../middlewares/auth.middleware';

const preferencesRouter = Router();
const ctrl = new PreferencesController();

const authenticatePreferences: RequestHandler = (req, res, next) => {
  const studentColumns = ['students.tab1', 'students.tab2'].includes(req.params.scope);
  return (studentColumns ? authenticateIncludingCtv : authenticate)(req, res, next);
};

preferencesRouter.get('/:scope', authenticatePreferences, ctrl.get.bind(ctrl));
preferencesRouter.put('/:scope', authenticatePreferences, ctrl.save.bind(ctrl));

export { preferencesRouter };
