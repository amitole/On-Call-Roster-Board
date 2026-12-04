import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { pool, todaySql } from '../src/db/pool';
import { env } from '../src/env';
import { seed } from '../src/db/seed';

const covering = `${todaySql('$1')} BETWEEN start_date AND end_date`;
const count = async (sql: string, params: unknown[] = []) =>
  (await pool.query(`SELECT count(*)::int AS n FROM ${sql}`, params)).rows[0].n as number;

describe('seed', () => {
  beforeEach(() => pool.query('TRUNCATE shifts, members RESTART IDENTITY CASCADE'));

  it('seed on empty db creates members and at least two shifts covering today', async () => {
    await seed();
    expect(await count('members')).toBe(6);
    expect(await count('members WHERE phone IS NOT NULL')).toBe(6);
    expect(await count('shifts')).toBeGreaterThanOrEqual(21);
    expect(await count(`shifts WHERE ${covering}`, [env.APP_TIMEZONE])).toBeGreaterThanOrEqual(2);
    expect(await count(`(SELECT DISTINCT member_id FROM shifts WHERE ${covering}) d`, [env.APP_TIMEZONE])).toBeGreaterThanOrEqual(2);
  });

  it('seed twice does not duplicate members', async () => {
    await seed();
    const shifts = await count('shifts');
    await seed();
    expect(await count('members')).toBe(6);
    expect(await count('shifts')).toBe(shifts);
  });

  it('seed leaves an existing roster alone, even with nobody on call today', async () => {
    await seed();
    await pool.query(`DELETE FROM shifts WHERE ${covering}`, [env.APP_TIMEZONE]);
    const before = await count('shifts');
    await seed();
    expect(await count('shifts')).toBe(before);
  });

  it('seeded admin can log in with documented password', async () => {
    await seed();
    const res = await request(createApp({ loginLimit: 1000 })).post('/api/auth/login').send({ email: 'admin@oncall.dev', password: 'Passw0rd!' });
    expect(res.status).toBe(200);
  });
});
