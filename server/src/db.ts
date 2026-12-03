import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { env } from './env';

// Return DATE columns as 'YYYY-MM-DD' strings instead of JS Dates (avoids timezone day shifts)
pg.types.setTypeParser(1082, (v) => v);

export const pool = new pg.Pool({ connectionString: env.DATABASE_URL, connectionTimeoutMillis: 5000 });

// Without a listener, an idle client dropped by the database (e.g. a restart) would crash the process
pool.on('error', (err) => console.error('pg idle client error', err));

// Serialized with an advisory lock: replicas starting together on a fresh DB would otherwise race on
// CREATE EXTENSION / CREATE TABLE IF NOT EXISTS (not concurrency-safe) and one would crash.
export async function migrate() {
  const sql = await fs.readFile(path.join(__dirname, 'db/schema.sql'), 'utf8');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(4241)');
    await client.query(sql);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// `tz` is the placeholder of the query parameter that holds env.APP_TIMEZONE, e.g. todaySql('$1')
export const todaySql = (tz: string) => `(now() AT TIME ZONE ${tz})::date`;
