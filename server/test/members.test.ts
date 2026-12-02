import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { pool } from '../src/db';
import { addDays, login, resetDb, today } from './helpers';

const app = createApp();
let cookie: string;
let ids: { admin: number; member: number; member2: number };

const get = (path: string) => request(app).get(`/api/members${path}`).set('Cookie', cookie);

describe('members', () => {
  beforeEach(async () => {
    const { admin, member, member2 } = await resetDb();
    ids = { admin: admin.id, member: member.id, member2: member2.id };
    cookie = await login(app, 'member@test.dev');
  });

  it('list excludes password_hash and includes nextOnCall', async () => {
    const t = await today();
    await pool.query('INSERT INTO shifts (member_id, start_date, end_date) VALUES ($1, $2, $3)', [
      ids.member,
      addDays(t, 3),
      addDays(t, 4),
    ]);
    const res = await get('');
    expect(res.status).toBe(200);
    for (const m of res.body.items) expect(m).not.toHaveProperty('password_hash');
    const byId = (id: number) => res.body.items.find((m: { id: number }) => m.id === id);
    expect(byId(ids.member).nextOnCall).toBe(addDays(t, 3));
    expect(byId(ids.admin).nextOnCall).toBeNull();
  });

  it('nextOnCall is the current shift start for a member on call now', async () => {
    const t = await today();
    await pool.query('INSERT INTO shifts (member_id, start_date, end_date) VALUES ($1, $2, $3)', [
      ids.member,
      addDays(t, -1),
      addDays(t, 1),
    ]);
    const res = await get('');
    expect(res.body.items.find((m: { id: number }) => m.id === ids.member).nextOnCall).toBe(addDays(t, -1));
  });

  it('members list is paginated', async () => {
    const res = await get('?pageSize=2');
    expect(res.body.total).toBe(3);
    expect(res.body.items).toHaveLength(2);
  });

  it('options returns id+name for all', async () => {
    const res = await get('/options');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(3);
    for (const o of res.body) expect(Object.keys(o).sort()).toEqual(['id', 'name']);
  });

  it('members endpoints require auth', async () => {
    expect((await request(app).get('/api/members')).status).toBe(401);
    expect((await request(app).get('/api/members/options')).status).toBe(401);
  });
});
