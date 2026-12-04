import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../middleware/auth';
import { pool, todaySql } from '../db/pool';
import { env } from '../env';
import { HttpError } from '../middleware/errors';
import { idParam, isoDate, pageQuery, paginate } from '../validation';

const MAX_SHIFT_DAYS = 31;
const daysBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;
// Only compare when both dates are valid, so a malformed date doesn't also report these
const bothValid = (b: { startDate: string; endDate: string }) =>
  isoDate.safeParse(b.startDate).success && isoDate.safeParse(b.endDate).success;

const shiftBody = z
  .object({
    memberId: z.number().int().positive().max(2147483647),
    startDate: isoDate,
    endDate: isoDate,
    note: z.string().trim().max(500).transform((s) => s || null).nullish(),
  })
  .refine((b) => !bothValid(b) || daysBetween(b.startDate, b.endDate) < MAX_SHIFT_DAYS, {
    path: ['endDate'],
    message: `A shift can be at most ${MAX_SHIFT_DAYS} days long`,
  })
  .refine((b) => !bothValid(b) || b.endDate >= b.startDate, {
    path: ['endDate'],
    message: 'endDate must be on or after startDate',
  });

// Shift s covers `day`. Written as daterange @> so the shifts_range_idx GiST index is used.
export const covers = (day: string) => `daterange(s.start_date, s.end_date, '[]') @> ${day}`;

// $1 = APP_TIMEZONE. `from` is the table (or CTE) holding the shifts rows, aliased `s`.
const select = (from: string) => `
  SELECT s.id, s.member_id AS "memberId", m.name AS "memberName", m.title AS "memberTitle",
         m.email AS "memberEmail", m.phone AS "memberPhone", s.start_date AS "startDate",
         s.end_date AS "endDate", s.note,
         ${todaySql('$1')} BETWEEN s.start_date AND s.end_date AS "isToday"
  FROM ${from} s JOIN members m ON m.id = s.member_id`;

const SELECT = select('shifts');

// Writes return the full Shift in one query: the CTE does the write, the JOIN reads it back.
const withShift = (write: string) => `WITH written AS (${write}) ${select('written')}`;

export const shiftsRouter = Router();

shiftsRouter.get('/today', async (_req, res) => {
  const { rows } = await pool.query(
    `${SELECT} WHERE ${covers(todaySql('$1'))} ORDER BY m.name, s.id`,
    [env.APP_TIMEZONE],
  );
  res.json(rows);
});

// Uncovered days from today to the last scheduled shift, merged into ranges (gaps-and-islands).
// Today is always checked, so an empty roster reports today as a gap.
// NOTE(scale): horizon capped at one year so a far-future shift can't make this scan millions of days.
shiftsRouter.get('/gaps', async (_req, res) => {
  const { rows } = await pool.query(
    `WITH t AS (SELECT ${todaySql('$1')} AS today),
     days AS (
       SELECT d::date AS d FROM t,
         generate_series(t.today, least(greatest(t.today, (SELECT max(end_date) FROM shifts)), t.today + 365), interval '1 day') d
       WHERE NOT EXISTS (SELECT 1 FROM shifts s WHERE ${covers('d::date')})
     )
     SELECT min(d) AS "startDate", max(d) AS "endDate"
     FROM (SELECT d, d - (row_number() OVER (ORDER BY d))::int AS grp FROM days) x
     GROUP BY grp ORDER BY 1`,
    [env.APP_TIMEZONE],
  );
  res.json(rows);
});

// Current/upcoming first (soonest first), then past (most recent first). memberId narrows to one member.
async function listShifts(query: unknown, memberId?: number) {
  const q = pageQuery.parse(query);
  const today = todaySql('$1');
  const where = memberId === undefined ? '' : 'WHERE s.member_id = $4';
  const extra = memberId === undefined ? [] : [memberId];
  const [{ rows }, { rows: count }] = await Promise.all([
    pool.query(
      `${SELECT} ${where}
       ORDER BY (s.end_date < ${today}) ASC, CASE WHEN s.end_date >= ${today} THEN s.start_date END ASC,
                s.start_date DESC, s.id ASC
       LIMIT $2 OFFSET $3`,
      [env.APP_TIMEZONE, q.pageSize, (q.page - 1) * q.pageSize, ...extra],
    ),
    pool.query(`SELECT count(*)::int AS total FROM shifts s ${where.replace('$4', '$1')}`, extra),
  ]);
  return paginate(rows, count[0].total, q);
}

const memberFilter = z.object({ memberId: idParam.shape.id.optional() });

shiftsRouter.get('/', async (req, res) => {
  const { memberId } = memberFilter.parse({ memberId: req.query.memberId });
  res.json(await listShifts(req.query, memberId));
});

shiftsRouter.get('/mine', async (req, res) => {
  res.json(await listShifts(req.query, req.user!.id));
});

// Two concurrent overlapping writes can deadlock inside the exclusion check instead of raising 23P01.
// A heuristic, not a proof: these statements are a single INSERT/UPDATE on shifts, so in practice the deadlock
// is that race and the other write won. Re-submitting is safe: it either succeeds or gets a real 23P01.
const deadlockIsConflict = (err: { code?: string }): never => {
  if (err?.code === '40P01') throw new HttpError(409, 'SHIFT_CONFLICT', 'This member already has a shift overlapping these dates');
  throw err;
};

// Overlap is NOT checked here: the EXCLUDE constraint rejects it atomically and errorHandler maps it to 409.
shiftsRouter.post('/', requireAdmin, async (req, res) => {
  const b = shiftBody.parse(req.body);
  const { rows } = await pool.query(
    withShift(
      'INSERT INTO shifts (member_id, start_date, end_date, note) VALUES ($2, $3, $4, $5) RETURNING *',
    ),
    [env.APP_TIMEZONE, b.memberId, b.startDate, b.endDate, b.note ?? null],
  ).catch(deadlockIsConflict);
  res.status(201).json(rows[0]);
});

shiftsRouter.put('/:id', requireAdmin, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const b = shiftBody.parse(req.body);
  const { rows } = await pool.query(
    withShift(
      `UPDATE shifts SET member_id = $2, start_date = $3, end_date = $4, note = $5 WHERE id = $6 RETURNING *`,
    ),
    [env.APP_TIMEZONE, b.memberId, b.startDate, b.endDate, b.note ?? null, id],
  ).catch(deadlockIsConflict);
  if (!rows[0]) throw new HttpError(404, 'NOT_FOUND', 'Shift not found');
  res.json(rows[0]);
});

shiftsRouter.delete('/:id', requireAdmin, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { rowCount } = await pool.query('DELETE FROM shifts WHERE id = $1', [id]);
  if (!rowCount) throw new HttpError(404, 'NOT_FOUND', 'Shift not found');
  res.status(204).end();
});
