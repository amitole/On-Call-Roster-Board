import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { pool } from './db';
import { errorHandler, notFound } from './errors';

// opts.loginLimit is used by the login rate limiter (added with auth)
export function createApp(_opts: { loginLimit?: number } = {}) {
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

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
