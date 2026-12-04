import bcrypt from 'bcryptjs';
import type { Express } from 'express';
import request from 'supertest';
import { env } from '../src/env';
import { pool, todaySql } from '../src/db/pool';

export type Member = { id: number; name: string; email: string; role: string };

let hash: Promise<string> | undefined;
const passwordHash = () => (hash ??= bcrypt.hash('Passw0rd!', 4));

export async function resetDb() {
  await pool.query('TRUNCATE shifts, members RESTART IDENTITY CASCADE');
  const h = await passwordHash();
  const rows = [
    ['Admin User', 'admin@test.dev', 'admin'],
    ['Member One', 'member@test.dev', 'member'],
    ['Member Two', 'member2@test.dev', 'member'],
  ];
  const created: Member[] = [];
  for (const [name, email, role] of rows) {
    const { rows } = await pool.query<Member>(
      `INSERT INTO members (name, email, title, role, password_hash)
       VALUES ($1, $2, 'Engineer', $3, $4) RETURNING id, name, email, role`,
      [name, email, role, h],
    );
    created.push(rows[0]);
  }
  const [admin, member, member2] = created;
  return { admin, member, member2 };
}

export async function today(): Promise<string> {
  const { rows } = await pool.query(`SELECT ${todaySql('$1')} AS d`, [env.APP_TIMEZONE]);
  return rows[0].d;
}

export function addDays(date: string, n: number): string {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export async function login(app: Express, email: string): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ email, password: 'Passw0rd!' });
  return res.headers['set-cookie'][0].split(';')[0];
}
