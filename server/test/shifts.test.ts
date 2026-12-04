import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { pool } from '../src/db/pool';
import { addDays, login, resetDb, today } from './helpers';

const app = createApp({ loginLimit: 1000 });
let t: string;
let adminCookie: string;
let memberCookie: string;
let ids: { admin: number; member: number; member2: number };

const post = (body: object, cookie = adminCookie) => request(app).post('/api/shifts').set('Cookie', cookie).send(body);
const put = (id: number | string, body: object) => request(app).put(`/api/shifts/${id}`).set('Cookie', adminCookie).send(body);
const del = (id: number | string) => request(app).delete(`/api/shifts/${id}`).set('Cookie', adminCookie);
const get = (path: string, cookie = memberCookie) => request(app).get(`/api/shifts${path}`).set('Cookie', cookie);

describe('shifts', () => {
  beforeEach(async () => {
    const { admin, member, member2 } = await resetDb();
    ids = { admin: admin.id, member: member.id, member2: member2.id };
    t = await today();
    adminCookie = await login(app, 'admin@test.dev');
    memberCookie = await login(app, 'member@test.dev');
  });

  const shift = (memberId: number, startDate: string, endDate: string) => ({ memberId, startDate, endDate });

  it('member can list but not create', async () => {
    expect((await get('')).status).toBe(200);
    const res = await post(shift(ids.member, t, t), memberCookie);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('admin creates shift → 201 with member fields and isToday', async () => {
    const res = await post({ ...shift(ids.member, t, addDays(t, 2)), note: 'primary' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      memberId: ids.member,
      memberName: 'Member One',
      memberTitle: 'Engineer',
      memberEmail: 'member@test.dev',
      memberPhone: null,
      startDate: t,
      endDate: addDays(t, 2),
      note: 'primary',
      isToday: true,
    });
  });

  it('overlapping shift for same member → 409 SHIFT_CONFLICT', async () => {
    await post(shift(ids.member, t, addDays(t, 2)));
    const res = await post(shift(ids.member, addDays(t, 2), addDays(t, 4)));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SHIFT_CONFLICT');
  });

  it('adjacent shift for same member (starts day after end) → 201', async () => {
    await post(shift(ids.member, t, addDays(t, 2)));
    expect((await post(shift(ids.member, addDays(t, 3), addDays(t, 5)))).status).toBe(201);
  });

  it('overlapping shift for different member → 201', async () => {
    await post(shift(ids.member, t, addDays(t, 2)));
    expect((await post(shift(ids.member2, t, addDays(t, 2)))).status).toBe(201);
  });

  it('concurrent overlapping creates → exactly one succeeds', async () => {
    const body = shift(ids.member, t, addDays(t, 2));
    const results = await Promise.all([post(body), post(body)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('concurrent overlapping creates with different ranges → only 201/409, never 500, no stored overlap', async () => {
    const ranges = [[1, 5], [3, 8], [5, 12], [7, 9], [10, 15], [2, 2]];
    const results = await Promise.all(ranges.map(([a, b]) => post(shift(ids.member, addDays(t, a), addDays(t, b)))));
    for (const r of results) expect([201, 409]).toContain(r.status);
    const { rows } = await pool.query(
      'SELECT 1 FROM shifts a JOIN shifts b ON a.id < b.id AND a.member_id = b.member_id AND a.start_date <= b.end_date AND b.start_date <= a.end_date',
    );
    expect(rows).toHaveLength(0);
  });

  it('malformed startDate does not also report the endDate cross-field error', async () => {
    const res = await post(shift(ids.member, '2027-4-5', '2027-04-01'));
    expect(res.status).toBe(400);
    expect(res.body.error.details.fieldErrors.startDate).toBeDefined();
    expect(res.body.error.details.fieldErrors.endDate).toBeUndefined();
  });

  it('whitespace-only note is stored as null', async () => {
    const res = await post({ ...shift(ids.member, t, t), note: '   ' });
    expect(res.status).toBe(201);
    expect(res.body.note).toBeNull();
  });

  it('numeric ids and page params must be plain digits', async () => {
    expect((await del('0x10')).status).toBe(400);
    expect((await get('?page=1e2')).status).toBe(400);
  });

  it('database connection failure → 503 SERVICE_UNAVAILABLE', async () => {
    vi.spyOn(pool, 'query').mockRejectedValueOnce({ code: 'ECONNREFUSED' });
    const res = await get('');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('endDate before startDate → 400 VALIDATION_ERROR with details on endDate', async () => {
    const res = await post(shift(ids.member, addDays(t, 2), t));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.fieldErrors.endDate).toBeDefined();
  });

  it.each(['2026-02-30', '2026-2-3', 'abc'])('invalid date %s → 400', async (bad) => {
    for (const body of [shift(ids.member, bad, t), shift(ids.member, t, bad)]) {
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('unknown memberId → 400 MEMBER_NOT_FOUND', async () => {
    const res = await post(shift(9999, t, t));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MEMBER_NOT_FOUND');
  });

  it('PUT extending a shift over its own old range → 200', async () => {
    const { body } = await post(shift(ids.member, t, addDays(t, 2)));
    const res = await put(body.id, { ...shift(ids.member, t, addDays(t, 5)), note: 'longer' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: body.id, endDate: addDays(t, 5), note: 'longer', memberName: 'Member One' });
  });

  it('PUT into another shift of same member → 409', async () => {
    await post(shift(ids.member, t, addDays(t, 2)));
    const { body } = await post(shift(ids.member, addDays(t, 5), addDays(t, 6)));
    const res = await put(body.id, shift(ids.member, addDays(t, 1), addDays(t, 6)));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SHIFT_CONFLICT');
  });

  it('PUT/DELETE unknown id → 404', async () => {
    expect((await put(9999, shift(ids.member, t, t))).status).toBe(404);
    expect((await del(9999)).status).toBe(404);
  });

  it('DELETE existing → 204', async () => {
    const { body } = await post(shift(ids.member, t, t));
    expect((await del(body.id)).status).toBe(204);
    expect((await del(body.id)).status).toBe(404);
  });

  it('out-of-range ids and dates → 400 VALIDATION_ERROR, not 500', async () => {
    for (const res of [
      await put(3000000000, shift(ids.member, t, t)),
      await post(shift(3000000000, t, t)),
      await post(shift(ids.member, '0000-01-01', t)),
    ]) {
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('dates outside 2000–2099 or shifts longer than 31 days → 400 with a field error', async () => {
    const far = await post(shift(ids.member, '2150-01-01', '2150-01-02'));
    expect(far.status).toBe(400);
    expect(far.body.error.details.fieldErrors.startDate).toBeDefined();
    const long = await post(shift(ids.member, '2030-01-01', '2030-02-01'));
    expect(long.status).toBe(400);
    expect(long.body.error.details.fieldErrors.endDate).toEqual(['A shift can be at most 31 days long']);
    expect((await post(shift(ids.member, '2030-01-01', '2030-01-31'))).status).toBe(201);
  });

  it('a page number past 1,000,000 → 400 with a field error (rejected before it reaches the DB)', async () => {
    const res = await request(app).get('/api/shifts?page=99999999999999999999').set('Cookie', adminCookie);
    expect(res.status).toBe(400);
    expect(res.body.error.details.fieldErrors.page).toBeDefined();
  });

  it('PUT/DELETE /api/shifts/abc → 400 VALIDATION_ERROR', async () => {
    for (const res of [await put('abc', shift(ids.member, t, t)), await del('abc')]) {
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('GET /today returns only shifts covering today', async () => {
    await post(shift(ids.member2, t, addDays(t, 1)));
    await post(shift(ids.member, addDays(t, -1), t));
    await post(shift(ids.admin, addDays(t, 1), addDays(t, 2)));
    await post(shift(ids.admin, addDays(t, -5), addDays(t, -2)));
    const res = await get('/today');
    expect(res.status).toBe(200);
    expect(res.body.map((s: { memberName: string }) => s.memberName)).toEqual(['Member One', 'Member Two']);
    expect(res.body.every((s: { isToday: boolean }) => s.isToday)).toBe(true);
  });

  it('list is paginated and ordered', async () => {
    // 5 past, 1 current, 6 future (ids.member, one-day shifts at distinct offsets)
    const offsets = [-10, -9, -8, -7, -6, 0, 1, 2, 3, 4, 5, 6];
    for (const o of offsets) await post(shift(ids.member, addDays(t, o), addDays(t, o)));
    const p1 = await get('?page=1&pageSize=10');
    const p2 = await get('?page=2&pageSize=10');
    expect(p1.body).toMatchObject({ page: 1, pageSize: 10, total: 12 });
    expect(p1.body.items).toHaveLength(10);
    expect(p2.body.items).toHaveLength(2);
    const all = [...p1.body.items, ...p2.body.items];
    expect(new Set(all.map((s) => s.id)).size).toBe(12);
    expect(all.map((s) => s.startDate)).toEqual(
      [0, 1, 2, 3, 4, 5, 6, -6, -7, -8, -9, -10].map((o) => addDays(t, o)),
    );
  });

  it('page beyond end → 200 with empty items and correct total', async () => {
    await post(shift(ids.member, t, t));
    const res = await get('?page=5');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ items: [], total: 1, page: 5 });
  });

  it('pageSize=101 → 400', async () => {
    expect((await get('?pageSize=101')).status).toBe(400);
  });

  it('requires auth', async () => {
    expect((await request(app).get('/api/shifts')).status).toBe(401);
  });
});
