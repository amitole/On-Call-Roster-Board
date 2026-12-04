import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { pool } from './db/pool';
import { requireAuth } from './middleware/auth';
import { errorHandler, notFound } from './middleware/errors';
import { authRouter } from './routes/auth';
import { membersRouter } from './routes/members';
import { shiftsRouter } from './routes/shifts';

export function createApp(opts: { loginLimit?: number } = {}) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(express.json({ limit: '10kb' }));
  app.use(cookieParser());

  app.get('/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ok', db: 'ok' });
    } catch {
      res.status(503).json({ status: 'error', db: 'error' });
    }
  });

  app.use('/api/auth', authRouter(opts.loginLimit));
  app.use('/api/shifts', requireAuth, shiftsRouter);
  app.use('/api/members', requireAuth, membersRouter);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
