import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from './auth';
import { pool, todaySql } from './db';
import { env } from './env';
import { HttpError } from './errors';
import { idParam, pageQuery, paginate } from './validation';

const memberBody = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().email().max(254),
  phone: z.string().trim().max(30).transform((s) => s || null).nullish(),
  title: z.string().trim().min(1).max(100),
  role: z.enum(['admin', 'member']),
  password: z.string().min(8).max(72), // bcrypt ignores bytes past 72
});

export const membersRouter = Router();

membersRouter.get('/', async (req, res) => {
  const q = pageQuery.parse(req.query);
  const [{ rows }, { rows: count }] = await Promise.all([
    pool.query(
      `SELECT m.id, m.name, m.email, m.phone, m.title, m.role,
              (SELECT min(greatest(s.start_date, ${todaySql('$1')})) FROM shifts s
               WHERE s.member_id = m.id AND s.end_date >= ${todaySql('$1')}) AS "nextOnCall"
       FROM members m ORDER BY m.name, m.id LIMIT $2 OFFSET $3`,
      [env.APP_TIMEZONE, q.pageSize, (q.page - 1) * q.pageSize],
    ),
    pool.query('SELECT count(*)::int AS total FROM members'),
  ]);
  res.json(paginate(rows, count[0].total, q));
});

membersRouter.get('/options', async (_req, res) => {
  const { rows } = await pool.query('SELECT id, name FROM members ORDER BY name, id');
  res.json(rows);
});

membersRouter.post('/', requireAdmin, async (req, res) => {
  const b = memberBody.parse(req.body);
  const hash = await bcrypt.hash(b.password, 10);
  try {
    const { rows } = await pool.query(
      `INSERT INTO members (name, email, phone, title, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, name, email, phone, title, role, NULL::date AS "nextOnCall"`,
      [b.name, b.email, b.phone ?? null, b.title, b.role, hash],
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    if ((err as { code?: string }).code === '23505') throw new HttpError(409, 'EMAIL_TAKEN', 'A member with this email already exists');
    throw err;
  }
});

// Contact details and role. The password isn't editable here (out of scope: no password-change flow).
const memberPatch = memberBody.omit({ password: true });

membersRouter.put('/:id', requireAdmin, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const b = memberPatch.parse(req.body);
  // Changing your own role could leave the team with no admin; another admin has to do it
  if (id === req.user!.id && b.role !== req.user!.role)
    throw new HttpError(400, 'CANNOT_CHANGE_OWN_ROLE', 'You cannot change your own role');
  try {
    const { rows } = await pool.query(
      `UPDATE members m SET name = $2, email = $3, phone = $4, title = $5, role = $6 WHERE id = $1
       RETURNING id, name, email, phone, title, role,
         (SELECT min(greatest(s.start_date, ${todaySql('$7')})) FROM shifts s
          WHERE s.member_id = m.id AND s.end_date >= ${todaySql('$7')}) AS "nextOnCall"`,
      [id, b.name, b.email, b.phone ?? null, b.title, b.role, env.APP_TIMEZONE],
    );
    if (!rows[0]) throw new HttpError(404, 'NOT_FOUND', 'Member not found');
    res.json(rows[0]);
  } catch (err) {
    if ((err as { code?: string }).code === '23505') throw new HttpError(409, 'EMAIL_TAKEN', 'A member with this email already exists');
    throw err;
  }
});

// Their shifts go too (ON DELETE CASCADE); GET /api/shifts/gaps then shows the admin any day left uncovered.
// The caller is a DB-verified admin who can't remove themselves, so at least one admin always remains.
// ponytail: two admins removing each other at the same moment could both succeed; lock if that ever matters.
membersRouter.delete('/:id', requireAdmin, async (req, res) => {
  const { id } = idParam.parse(req.params);
  if (id === req.user!.id) throw new HttpError(400, 'CANNOT_REMOVE_SELF', 'You cannot remove yourself');
  const { rowCount } = await pool.query('DELETE FROM members WHERE id = $1', [id]);
  if (!rowCount) throw new HttpError(404, 'NOT_FOUND', 'Member not found');
  res.status(204).end();
});
