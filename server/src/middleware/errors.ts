import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

const send = (
  res: Parameters<ErrorRequestHandler>[2],
  status: number,
  code: string,
  message: string,
  details?: unknown,
) => res.status(status).json({ error: { code, message, ...(details !== undefined && { details }) } });

// Connection failures: Node socket errors, pg connect/terminate errors, Postgres classes 08 and 57P0x
const isDbDown = (err: { code?: unknown; message?: unknown } | null) =>
  ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT'].includes(err?.code as string) ||
  (typeof err?.code === 'string' && /^(08|57P0)/.test(err.code)) ||
  /Connection terminated|timeout exceeded when trying to connect/.test(String(err?.message));

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) return send(res, err.status, err.code, err.message, err.details);
  if (err instanceof ZodError) return send(res, 400, 'VALIDATION_ERROR', 'Invalid request', err.flatten());
  if (err?.code === '23P01') return send(res, 409, 'SHIFT_CONFLICT', 'This member already has a shift overlapping these dates');
  // Any other deadlock (shift writes map their own to SHIFT_CONFLICT): safe to retry
  if (err?.code === '40P01') return send(res, 409, 'CONCURRENT_UPDATE', 'Another change happened at the same time, please try again');
  if (err?.code === '23503') return send(res, 400, 'MEMBER_NOT_FOUND', 'Member not found');
  // Postgres data exceptions (class 22), e.g. integer out of range or invalid date
  if (typeof err?.code === 'string' && err.code.startsWith('22')) return send(res, 400, 'VALIDATION_ERROR', 'Invalid request');
  if (err?.code === '23514') return send(res, 400, 'VALIDATION_ERROR', 'Invalid request');
  if (err?.type === 'entity.parse.failed') return send(res, 400, 'BAD_REQUEST', 'Malformed JSON body');
  if (err?.type === 'entity.too.large') return send(res, 413, 'PAYLOAD_TOO_LARGE', 'Request body too large');
  if (isDbDown(err)) return send(res, 503, 'SERVICE_UNAVAILABLE', 'Database unavailable');
  console.error(err);
  return send(res, 500, 'INTERNAL_ERROR', 'Something went wrong');
};

export const notFound: RequestHandler = (_req, res) => {
  send(res, 404, 'NOT_FOUND', 'Route not found');
};
