import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { env } from './env';

// Return DATE columns as 'YYYY-MM-DD' strings instead of JS Dates (avoids timezone day shifts)
pg.types.setTypeParser(1082, (v) => v);

export const pool = new pg.Pool({ connectionString: env.DATABASE_URL, connectionTimeoutMillis: 5000 });

// Without a listener, an idle client dropped by the database (e.g. a restart) would crash the process
pool.on('error', (err) => console.error('pg idle client error', err));

export async function migrate() {
  const sql = await fs.readFile(path.join(__dirname, 'db/schema.sql'), 'utf8');
  await pool.query(sql);
}

// `tz` is the placeholder of the query parameter that holds env.APP_TIMEZONE, e.g. todaySql('$1')
export const todaySql = (tz: string) => `(now() AT TIME ZONE ${tz})::date`;
