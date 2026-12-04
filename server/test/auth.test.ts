import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../src/db/pool';
import { env } from '../src/env';
import { createApp } from '../src/app';
import { login, resetDb } from './helpers';

const app = createApp({ loginLimit: 1000 });
const creds = { email: 'member@test.dev', password: 'Passw0rd!' };

describe('auth', () => {
  beforeEach(resetDb);

  it('login with valid credentials sets httpOnly cookie and returns user without password_hash', async () => {
    const res = await request(app).post('/api/auth/login').send(creds);
    expect(res.status).toBe(200);
    const cookie = res.headers['set-cookie'][0];
    expect(cookie).toContain('token=');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(res.body).toMatchObject({ email: creds.email, role: 'member' });
    expect(res.body).not.toHaveProperty('password_hash');
  });

  it('login with wrong password → 401 INVALID_CREDENTIALS', async () => {
    const res = await request(app).post('/api/auth/login').send({ ...creds, password: 'nope' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('login with unknown email → 401 INVALID_CREDENTIALS (same body as wrong password)', async () => {
    const wrong = await request(app).post('/api/auth/login').send({ ...creds, password: 'nope' });
    const res = await request(app).post('/api/auth/login').send({ email: 'x@test.dev', password: 'nope' });
    expect(res.status).toBe(401);
    expect(res.body).toEqual(wrong.body);
  });

  it('login with invalid email format → 400 VALIDATION_ERROR', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'not-an-email', password: 'x' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('GET /me without cookie → 401 UNAUTHENTICATED', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('GET /me with token signed by another secret → 401', async () => {
    const token = jwt.sign({ sub: '2', role: 'admin' }, 'another-secret-another-secret-123456');
    const res = await request(app).get('/api/auth/me').set('Cookie', `token=${token}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('GET /me with valid cookie → 200 { role: member }', async () => {
    const cookie = await login(app, creds.email);
    const res = await request(app).get('/api/auth/me').set('Cookie', cookie);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ role: 'member', email: creds.email });
  });

  it('logout clears cookie', async () => {
    const res = await request(app).post('/api/auth/logout');
    expect(res.status).toBe(204);
    const cookie = res.headers['set-cookie'][0];
    expect(cookie).toContain('token=;');
    expect(cookie).toMatch(/Expires=Thu, 01 Jan 1970/);
  });

  it('login is rate limited', async () => {
    const limited = createApp({ loginLimit: 2 });
    const bad = { ...creds, password: 'nope' };
    for (let i = 0; i < 2; i++) await request(limited).post('/api/auth/login').send(bad);
    const res = await request(limited).post('/api/auth/login').send(bad);
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
  });

  it('successful logins do not count toward the rate limit', async () => {
    const limited = createApp({ loginLimit: 2 });
    for (let i = 0; i < 4; i++) {
      const res = await request(limited).post('/api/auth/login').send(creds);
      expect(res.status).toBe(200);
    }
  });

  it('logins that fail with 503 (DB down) do not count toward the rate limit', async () => {
    const limited = createApp({ loginLimit: 2 });
    const down = vi.spyOn(pool, 'query').mockRejectedValue(Object.assign(new Error('down'), { code: 'ECONNREFUSED' }));
    try {
      for (let i = 0; i < 3; i++) expect((await request(limited).post('/api/auth/login').send(creds)).status).toBe(503);
    } finally {
      down.mockRestore();
    }
    expect((await request(limited).post('/api/auth/login').send(creds)).status).toBe(200);
  });

  it('a correctly signed token whose sub is not a plain int4 id → 401, not a DB error', async () => {
    for (const sub of ['99999999999999', '1e0', '-1', '1.5', '']) {
      const token = jwt.sign({ sub }, env.JWT_SECRET);
      const res = await request(app).get('/api/auth/me').set('Cookie', `token=${token}`);
      expect(res.status, `sub=${sub}`).toBe(401);
    }
  });

  it('login normalises email case', async () => {
    const res = await request(app).post('/api/auth/login').send({ ...creds, email: 'MEMBER@test.dev' });
    expect(res.status).toBe(200);
  });
});
