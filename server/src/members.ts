import { Router } from 'express';
import { pool, todaySql } from './db';
import { env } from './env';
import { pageQuery, paginate } from './validation';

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
