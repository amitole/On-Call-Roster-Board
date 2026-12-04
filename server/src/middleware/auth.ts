import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { pool } from '../db/pool';
import { env } from '../env';
import { HttpError } from './errors';

type Role = 'admin' | 'member';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: { id: number; role: Role };
    }
  }
}

// The role is read from the DB on every request, so a removed or demoted member loses access at once
// instead of keeping it until the JWT expires.
export const requireAuth: RequestHandler = async (req, _res, next) => {
  let id: number;
  try {
    const sub = (jwt.verify(req.cookies?.token ?? '', env.JWT_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload).sub;
    // Same rule as route ids: plain digits within int4, so '1e0' or an out-of-range id is a bad token (401), not a DB error
    if (!sub || !/^\d+$/.test(sub) || Number(sub) > 2147483647) throw new Error('bad payload');
    id = Number(sub);
  } catch {
    return next(new HttpError(401, 'UNAUTHENTICATED', 'Authentication required'));
  }
  const { rows } = await pool.query('SELECT role FROM members WHERE id = $1', [id]);
  if (!rows[0]) return next(new HttpError(401, 'UNAUTHENTICATED', 'Authentication required'));
  req.user = { id, role: rows[0].role };
  next();
};

export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (req.user?.role !== 'admin') return next(new HttpError(403, 'FORBIDDEN', 'Admin access required'));
  next();
};
