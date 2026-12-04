import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { pool } from '../src/db/pool';
import { addDays, login, resetDb, today } from './helpers';

const app = createApp({ loginLimit: 1000 });
let adminCookie: string;
let memberCookie: string;
let ids: { admin: number; member: number; member2: number };

const newMember = { name: 'New Person', email: 'New@Test.dev', title: 'SRE', role: 'member', password: 'Secret123!' };
const add = (body: object, cookie = adminCookie) => request(app).post('/api/members').set('Cookie', cookie).send(body);
const remove = (id: number | string, cookie = adminCookie) => request(app).delete(`/api/members/${id}`).set('Cookie', cookie);
const gaps = () => request(app).get('/api/shifts/gaps').set('Cookie', adminCookie);
const addShift = (memberId: number, start: string, end: string) =>
  pool.query('INSERT INTO shifts (member_id, start_date, end_date) VALUES ($1, $2, $3)', [memberId, start, end]);

describe('team management', () => {
  beforeEach(async () => {
    const { admin, member, member2 } = await resetDb();
    ids = { admin: admin.id, member: member.id, member2: member2.id };
    adminCookie = await login(app, 'admin@test.dev');
    memberCookie = await login(app, 'member@test.dev');
  });

  it('admin adds a member → 201, email normalized, no password_hash, and the new member can log in', async () => {
    const res = await add({ ...newMember, phone: '  ' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: 'New Person', email: 'new@test.dev', phone: null, role: 'member', nextOnCall: null });
    expect(res.body).not.toHaveProperty('password_hash');
    const loginRes = await request(app).post('/api/auth/login').send({ email: 'new@test.dev', password: 'Secret123!' });
    expect(loginRes.status).toBe(200);
  });

  it('password over 72 bytes → 400 even when under 72 characters', async () => {
    const res = await add({ ...newMember, password: 'א'.repeat(40) }); // 40 characters, 80 bytes
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.error.details.fieldErrors)).toEqual(['password']);
  });

  it('duplicate email → 409 EMAIL_TAKEN', async () => {
    const res = await add({ ...newMember, email: 'MEMBER@test.dev' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('invalid body → 400 with field errors', async () => {
    const res = await add({ ...newMember, email: 'nope', password: 'short', role: 'owner', name: ' ' });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.error.details.fieldErrors).sort()).toEqual(['email', 'name', 'password', 'role']);
  });

  it('non-admin cannot add or remove → 403', async () => {
    expect((await add(newMember, memberCookie)).status).toBe(403);
    expect((await remove(ids.member2, memberCookie)).status).toBe(403);
  });

  it('admin removes a member → 204 and their shifts are deleted', async () => {
    const t = await today();
    await addShift(ids.member, t, addDays(t, 2));
    await addShift(ids.member2, addDays(t, 3), addDays(t, 4));
    expect((await remove(ids.member)).status).toBe(204);
    const { rows } = await pool.query('SELECT member_id FROM shifts');
    expect(rows).toEqual([{ member_id: ids.member2 }]);
    expect((await remove(ids.member)).status).toBe(404);
  });

  it('admin cannot remove themselves → 400 CANNOT_REMOVE_SELF', async () => {
    const res = await remove(ids.admin);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('CANNOT_REMOVE_SELF');
  });

  it('a removed member loses access immediately, a demoted admin loses write access', async () => {
    await remove(ids.member);
    expect((await request(app).get('/api/shifts').set('Cookie', memberCookie)).status).toBe(401);
    await pool.query("UPDATE members SET role = 'member' WHERE id = $1", [ids.admin]);
    expect((await add(newMember)).status).toBe(403);
  });

  it('gaps: uncovered days between today and the last shift, merged into ranges', async () => {
    const t = await today();
    await addShift(ids.member, t, addDays(t, 1));
    await addShift(ids.member2, addDays(t, 4), addDays(t, 4));
    await addShift(ids.member, addDays(t, 6), addDays(t, 7));
    const res = await gaps();
    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      { startDate: addDays(t, 2), endDate: addDays(t, 3) },
      { startDate: addDays(t, 5), endDate: addDays(t, 5) },
    ]);
  });

  it('gaps: an empty roster reports today; full coverage reports nothing', async () => {
    const t = await today();
    expect((await gaps()).body).toEqual([{ startDate: t, endDate: t }]);
    await addShift(ids.member, addDays(t, -3), addDays(t, 5));
    expect((await gaps()).body).toEqual([]);
  });

  it('removing the only member on call opens a gap', async () => {
    const t = await today();
    await addShift(ids.member, t, addDays(t, 1));
    await addShift(ids.member2, addDays(t, 2), addDays(t, 3));
    await remove(ids.member);
    expect((await gaps()).body).toEqual([{ startDate: t, endDate: addDays(t, 1) }]);
  });
});

describe('my shifts', () => {
  it('GET /api/shifts/mine returns only the caller\'s shifts, paginated, upcoming first', async () => {
    const { member, member2 } = await resetDb();
    const cookie = await login(app, 'member@test.dev');
    const t = await today();
    await addShift(member.id, addDays(t, -10), addDays(t, -9));
    await addShift(member.id, addDays(t, 5), addDays(t, 6));
    await addShift(member2.id, t, t);
    const res = await request(app).get('/api/shifts/mine?pageSize=1').set('Cookie', cookie);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(2);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({ memberId: member.id, startDate: addDays(t, 5) });
    expect((await request(app).get('/api/shifts/mine')).status).toBe(401);
  });
});

describe('edit member and filter shifts', () => {
  const put = (id: number, body: object, cookie: string) => request(app).put(`/api/members/${id}`).set('Cookie', cookie).send(body);
  const details = { name: 'Member Renamed', email: 'Renamed@test.dev', phone: '050-9999999', title: 'SRE', role: 'admin' };

  it('admin edits a member: details and role change, shifts are kept', async () => {
    const { member } = await resetDb();
    const admin = await login(app, 'admin@test.dev');
    const t = await today();
    await addShift(member.id, addDays(t, 2), addDays(t, 3));
    const res = await put(member.id, details, admin);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ...details, email: 'renamed@test.dev', nextOnCall: addDays(t, 2) });
    expect((await pool.query('SELECT count(*)::int AS n FROM shifts')).rows[0].n).toBe(1);
  });

  it('edit rules: duplicate email 409, own role 400, own details OK, missing 404, member 403', async () => {
    const { admin, member, member2 } = await resetDb();
    const adminCookie = await login(app, 'admin@test.dev');
    expect((await put(member.id, { ...details, email: 'member2@test.dev' }, adminCookie)).body.error.code).toBe('EMAIL_TAKEN');
    expect((await put(admin.id, { ...details, role: 'member' }, adminCookie)).body.error.code).toBe('CANNOT_CHANGE_OWN_ROLE');
    expect((await put(admin.id, { ...details, email: 'admin@test.dev' }, adminCookie)).status).toBe(200);
    expect((await put(99999, details, adminCookie)).status).toBe(404);
    expect((await put(member2.id, details, await login(app, 'member@test.dev'))).status).toBe(403);
  });

  it('GET /api/shifts?memberId= returns only that member; a bad memberId is 400', async () => {
    const { member, member2 } = await resetDb();
    const cookie = await login(app, 'member@test.dev');
    const t = await today();
    await addShift(member.id, t, t);
    await addShift(member2.id, t, t);
    const res = await request(app).get(`/api/shifts?memberId=${member2.id}`).set('Cookie', cookie);
    expect(res.body.total).toBe(1);
    expect(res.body.items[0].memberId).toBe(member2.id);
    expect((await request(app).get('/api/shifts?memberId=abc').set('Cookie', cookie)).status).toBe(400);
  });
});

describe('the team always keeps an admin', () => {
  it('two admins demoting each other at the same moment: exactly one succeeds, one admin remains', async () => {
    const { admin, member } = await resetDb();
    await pool.query("UPDATE members SET role = 'admin' WHERE id = $1", [member.id]);
    const [a, b] = [await login(app, 'admin@test.dev'), await login(app, 'member@test.dev')];
    const demote = (id: number, cookie: string) =>
      request(app).put(`/api/members/${id}`).set('Cookie', cookie)
        .send({ name: 'X', email: id === admin.id ? 'admin@test.dev' : 'member@test.dev', title: 'Engineer', role: 'member' });
    for (let i = 0; i < 5; i++) {
      await pool.query("UPDATE members SET role = 'admin' WHERE id IN ($1, $2)", [admin.id, member.id]);
      const statuses = (await Promise.all([demote(member.id, a), demote(admin.id, b)])).map((r) => r.status).sort();
      // The loser is refused either by the guard (409 LAST_ADMIN) or, if it arrives after the winner committed, by
      // requireAuth reading its new role (403). Never both 200.
      expect(statuses[0]).toBe(200);
      expect([403, 409]).toContain(statuses[1]);
      expect((await pool.query("SELECT count(*)::int AS n FROM members WHERE role = 'admin'")).rows[0].n).toBe(1);
    }
  });

  it('two admins removing each other at the same moment: one admin remains', async () => {
    const { admin, member } = await resetDb();
    await pool.query("UPDATE members SET role = 'admin' WHERE id = $1", [member.id]);
    const [a, b] = [await login(app, 'admin@test.dev'), await login(app, 'member@test.dev')];
    const statuses = (await Promise.all([remove(member.id, a), remove(admin.id, b)])).map((r) => r.status).sort();
    // The second request either finds the other admin gone (its caller was removed → 401) or is refused (409)
    expect(statuses[0]).toBe(204);
    expect([401, 409]).toContain(statuses[1]);
    expect((await pool.query("SELECT count(*)::int AS n FROM members WHERE role = 'admin'")).rows[0].n).toBe(1);
  });
});
