import express, { Express, Request, Response, NextFunction } from 'express';
import path from 'path';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { errorMiddleware } from './middlewares/error.middleware';
import { createLogger } from './shared/logger/logger';
import { authRouter } from './modules/auth/auth.routes';
import { usersRouter } from './modules/users/users.routes';
import { packagesRouter } from './modules/packages/packages.routes';
import { teachersRouter } from './modules/teachers/teachers.routes';
import { studentsRouter } from './modules/students/students.routes';
import { classesRouter } from './modules/classes/classes.routes';
import { enrollmentsRouter } from './modules/enrollments/enrollments.routes';
import { classSessionsRouter } from './modules/class-sessions/class-sessions.routes';
import { attendanceRouter } from './modules/attendance/attendance.routes';
import { reconciliationRouter } from './modules/attendance/reconciliation.routes';
import { importsRouter } from './modules/imports/imports.routes';
import { careRouter } from './modules/care/care.routes';
import shiftHandoversRouter from './modules/shift-handovers/shift-handovers.routes';
import { dashboardRouter } from './modules/dashboard/dashboard.routes';
import { zaloRouter } from './modules/zalo/zalo.routes';
import { lineRouter } from './modules/line/line.routes';
import { omnichannelRouter } from './modules/omnichannel/omnichannel.routes';

import { automationRouter } from './modules/automation/automation.routes';
import { autoAttendanceRouter } from './modules/auto-attendance/auto-attendance.routes';
import { preferencesRouter } from './modules/preferences/preferences.routes';
import { activityLogsRouter } from './modules/activity-logs/activity-logs.routes';
import { jlptRouter } from './modules/jlpt/jlpt.routes';

const app: Express = express();
const httpLog = createLogger('HTTP');

// Middlewares
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
const allowedFrontendOrigins = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5174',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
]);

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedFrontendOrigins.has(origin)) {
      callback(null, true);
      return;
    }
    callback(null, false);
  },
  credentials: true,
}));
app.use('/uploads', express.static(path.resolve(process.cwd(), 'uploads')));
app.use(express.json({
  verify: (req: any, _res, buf) => {
    if (req.originalUrl?.startsWith('/api/v1/line/webhook')) {
      req.rawBody = buf;
    }
  },
}));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use((req: Request, res: Response, next: NextFunction) => {
  const startedAt = process.hrtime.bigint();

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    const message = `${req.method} ${req.originalUrl} ${res.statusCode} ${durationMs.toFixed(1)}ms`;

    if (res.statusCode >= 500) {
      httpLog.error(message);
    } else if (res.statusCode >= 400) {
      httpLog.warn(message);
    } else {
      httpLog.info(message);
    }
  });

  next();
});

// Healthcheck endpoint
app.get('/health', (req: Request, res: Response) => {
  res.status(200).json({ status: 'OK', timestamp: new Date().toISOString() });
});

// Routes
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/settings/users', usersRouter);
app.use('/api/v1/packages', packagesRouter);
app.use('/api/v1/teachers', teachersRouter);
app.use('/api/v1/students', studentsRouter);
app.use('/api/v1/classes', classesRouter);
app.use('/api/v1/enrollments', enrollmentsRouter);
app.use('/api/v1/classes/:classId/sessions', classSessionsRouter);
app.use('/api/v1/classes/:classId/sessions/:sessionId/attendance', attendanceRouter);
app.use('/api/v1/attendance-reconciliation', reconciliationRouter);
app.use('/api/v1/imports', importsRouter);
app.use('/api/v1/dashboard', dashboardRouter);
app.use('/api/v1/zalo', zaloRouter);
app.use('/api/v1/line', lineRouter);
app.use('/api/v1/omnichannel', omnichannelRouter);
app.use('/api/v1/automation', automationRouter);
app.use('/api/v1/settings/auto-attendance', autoAttendanceRouter);
app.use('/api/v1/me/preferences', preferencesRouter);
app.use('/api/v1/activity-logs', activityLogsRouter);
app.use('/api/v1/jlpt', jlptRouter);
app.use('/api/v1/shift-handovers', shiftHandoversRouter);
app.use('/api/v1', careRouter);

// Error handling
app.use(errorMiddleware);

export { app };
