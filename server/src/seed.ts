import bcrypt from 'bcryptjs';
import type { PoolClient } from 'pg';
import { migrate, pool, todaySql } from './db';
import { env } from './env';

const PASSWORD = 'Passw0rd!';

const MEMBERS = [
  ['Dana Levi', 'admin@oncall.dev', '050-1000001', 'Engineering Manager', 'admin'],
  ['Noam Katz', 'member@oncall.dev', '050-1000002', 'Backend Engineer', 'member'],
  ['Yael Cohen', 'yael@oncall.dev', '050-1000003', 'SRE', 'member'],
  ['Omer Peretz', 'omer@oncall.dev', '050-1000004', 'Frontend Engineer', 'member'],
  ['Tal Mizrahi', 'tal@oncall.dev', '050-1000005', 'DevOps Engineer', 'member'],
  ['Shira Avraham', 'shira@oncall.dev', '050-1000006', 'QA Engineer', 'member'],
];

export async function seed(): Promise<void> {
  const hash = await bcrypt.hash(PASSWORD, 10); // same cost as the login DUMMY_HASH
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(4242)'); // serializes replicas seeding at the same time
    if (!(await client.query('SELECT 1 FROM members LIMIT 1')).rowCount) await insertDemoData(client, hash);
    // Ensure a shift covers today, also on a volume seeded on an earlier day
    await client.query(
      `INSERT INTO shifts (member_id, start_date, end_date)
       SELECT (SELECT min(id) FROM members), ${todaySql('$1')}, ${todaySql('$1')}
       WHERE NOT EXISTS (SELECT 1 FROM shifts WHERE ${todaySql('$1')} BETWEEN start_date AND end_date)`,
      [env.APP_TIMEZONE],
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function insertDemoData(client: PoolClient, hash: string): Promise<void> {
  const ids: number[] = [];
  for (const [name, email, phone, title, role] of MEMBERS) {
    const { rows } = await client.query(
      `INSERT INTO members (name, email, phone, title, role, password_hash)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [name, email, phone, title, role, hash],
    );
    ids.push(rows[0].id);
  }
  // 25 four-day shifts, one starting every 3 days, rotating through the members:
  // the same member recurs every 18 days (no overlap) and two consecutive shifts cover today.
  await client.query(
    `INSERT INTO shifts (member_id, start_date, end_date)
     SELECT ($2::int[])[i % $3 + 1], ${todaySql('$1')} + (i - 12) * 3, ${todaySql('$1')} + (i - 12) * 3 + 3
     FROM generate_series(0, 24) i`,
    [env.APP_TIMEZONE, ids, ids.length],
  );
}

if (require.main === module) {
  migrate()
    .then(seed)
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
