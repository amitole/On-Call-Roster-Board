import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, fmtDate, request } from './api';

const mockFetch = (status: number, body?: unknown) => {
  const fn = vi.fn(async () =>
    body === undefined ? new Response(null, { status }) : Response.json(body, { status }),
  );
  vi.stubGlobal('fetch', fn);
  return fn;
};

afterEach(() => vi.unstubAllGlobals());

describe('request', () => {
  it('sends JSON bodies with a Content-Type header and returns the parsed body', async () => {
    const fetch = mockFetch(200, { id: 1 });
    await expect(request('/api/x', { method: 'POST', json: { a: 1 } })).resolves.toEqual({ id: 1 });
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.body).toBe('{"a":1}');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(init.credentials).toBe('same-origin');
  });

  it('returns undefined on 204', async () => {
    mockFetch(204);
    await expect(request('/api/x', { method: 'DELETE' })).resolves.toBeUndefined();
  });

  it('maps the API error shape to ApiError', async () => {
    mockFetch(409, { error: { code: 'SHIFT_CONFLICT', message: 'overlap' } });
    const err = await request('/api/x').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, code: 'SHIFT_CONFLICT', message: 'overlap' });
  });

  it('falls back to UNKNOWN when the error body is not JSON', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>bad gateway</html>', { status: 502, statusText: 'Bad Gateway' })));
    await expect(request('/api/x')).rejects.toMatchObject({ status: 502, code: 'UNKNOWN', message: 'Bad Gateway' });
  });
});

describe('fmtDate', () => {
  it('formats ISO dates as DD/MM/YYYY', () => {
    expect(fmtDate('2026-12-03')).toBe('03/12/2026');
  });
});
