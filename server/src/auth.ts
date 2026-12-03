import bcrypt from 'bcryptjs';
import { Router, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { pool } from './db';
import { env } from './env';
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

const EIGHT_HOURS_MS = 8 * 60 * 60 * 1000;
const cookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: env.COOKIE_SECURE,
  path: '/',
} as const;

// Compared against when the email is unknown, so both failures cost the same time.
const DUMMY_HASH = bcrypt.hashSync('dummy-password', 10);

const loginBody = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1) });

// NOTE(scale): in-memory store per instance; use a shared store (Redis) with multiple instances
const createLoginLimiter = (limit?: number) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: limit ?? 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    // A 5xx (e.g. DB down) isn't a failed guess: don't let an outage lock users out
    requestWasSuccessful: (_req, res) => res.statusCode < 400 || res.statusCode >= 500,
    handler: (_req, _res, next) => next(new HttpError(429, 'TOO_MANY_REQUESTS', 'Too many login attempts, try again later')),
  });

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

export function authRouter(loginLimit?: number) {
  const router = Router();

  router.post('/login', createLoginLimiter(loginLimit), async (req, res) => {
    const { email, password } = loginBody.parse(req.body);
    const { rows } = await pool.query(
      'SELECT id, name, email, role, password_hash FROM members WHERE email = $1',
      [email],
    );
    const member = rows[0];
    const ok = await bcrypt.compare(password, member?.password_hash ?? DUMMY_HASH);
    if (!member || !ok) throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');

    const token = jwt.sign({ sub: String(member.id) }, env.JWT_SECRET, {
      algorithm: 'HS256',
      expiresIn: '8h',
    });
    res.cookie('token', token, { ...cookieOptions, maxAge: EIGHT_HOURS_MS });
    res.json({ id: member.id, name: member.name, email: member.email, role: member.role });
  });

  router.post('/logout', (_req, res) => {
    res.clearCookie('token', cookieOptions).status(204).end();
  });

  router.get('/me', requireAuth, async (req, res) => {
    const { rows } = await pool.query('SELECT id, name, email, role FROM members WHERE id = $1', [req.user!.id]);
    if (!rows[0]) throw new HttpError(401, 'UNAUTHENTICATED', 'Authentication required');
    res.json(rows[0]);
  });

  return router;
}
