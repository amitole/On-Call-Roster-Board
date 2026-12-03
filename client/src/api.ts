import { useQuery } from '@tanstack/react-query';

export type Me = { id: number; name: string; email: string; role: 'admin' | 'member' };

export type Shift = {
  id: number;
  memberId: number;
  memberName: string;
  memberTitle: string;
  memberEmail: string;
  memberPhone: string | null;
  startDate: string;
  endDate: string;
  note: string | null;
  isToday: boolean;
};

export type Member = {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  title: string;
  role: 'admin' | 'member';
  nextOnCall: string | null;
};

export type Page<T> = { items: T[]; page: number; pageSize: number; total: number };

export type MemberInput = { name: string; email: string; phone: string | null; title: string; role: 'admin' | 'member'; password: string };

export type Gap = { startDate: string; endDate: string };

export type ShiftInput = { memberId: number; startDate: string; endDate: string; note?: string | null };

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function request<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...rest,
    headers: json === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
    body: json === undefined ? rest.body : JSON.stringify(json),
  });
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const e = body?.error;
    throw new ApiError(res.status, e?.code ?? 'UNKNOWN', e?.message ?? res.statusText, e?.details);
  }
  return body as T;
}

const paged = (path: string, page: number) => `${path}?page=${page}&pageSize=10`;

export const api = {
  login: (email: string, password: string) => request<Me>('/api/auth/login', { method: 'POST', json: { email, password } }),
  logout: () => request<void>('/api/auth/logout', { method: 'POST' }),
  me: () => request<Me>('/api/auth/me'),
  today: () => request<Shift[]>('/api/shifts/today'),
  shifts: (page: number, memberId?: number) =>
    request<Page<Shift>>(paged('/api/shifts', page) + (memberId ? `&memberId=${memberId}` : '')),
  myShifts: (page: number) => request<Page<Shift>>(paged('/api/shifts/mine', page)),
  createShift: (body: ShiftInput) => request<Shift>('/api/shifts', { method: 'POST', json: body }),
  updateShift: (id: number, body: ShiftInput) => request<Shift>(`/api/shifts/${id}`, { method: 'PUT', json: body }),
  deleteShift: (id: number) => request<void>(`/api/shifts/${id}`, { method: 'DELETE' }),
  members: (page: number) => request<Page<Member>>(paged('/api/members', page)),
  createMember: (body: MemberInput) => request<Member>('/api/members', { method: 'POST', json: body }),
  updateMember: (id: number, body: Omit<MemberInput, 'password'>) => request<Member>(`/api/members/${id}`, { method: 'PUT', json: body }),
  deleteMember: (id: number) => request<void>(`/api/members/${id}`, { method: 'DELETE' }),
  gaps: () => request<Gap[]>('/api/shifts/gaps'),
  memberOptions: () => request<{ id: number; name: string }[]>('/api/members/options'),
};

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: api.me });

// Everything that can change when shifts or members change
// ('me' too: an admin can edit their own name)
export const ROSTER_KEYS = ['shifts', 'today', 'members', 'memberOptions', 'gaps', 'me'];

// "2026-12-03" → "03/12/2026" (display only; the API keeps ISO dates)
export const fmtDate = (iso: string) => iso.split('-').reverse().join('/');
