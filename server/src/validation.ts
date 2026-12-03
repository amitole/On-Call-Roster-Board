import { z } from 'zod';

export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => new Date(s + 'T00:00:00Z').toJSON()?.slice(0, 10) === s, 'not a real calendar date')
  // Typos like 2062 for 2026 would block a member far in the future and skew nextOnCall
  .refine((s) => s >= '2000-01-01' && s <= '2099-12-31', 'must be between 2000 and 2099');

// Digits only: z.coerce.number() would also accept '0x10', '1e3' and ' 5'
const digits = z.string().regex(/^\d+$/).transform(Number);

export const pageQuery = z.object({
  page: digits.pipe(z.number().min(1).max(1_000_000)).default(1),
  pageSize: digits.pipe(z.number().min(1).max(100)).default(10),
});

export const idParam = z.object({ id: digits.pipe(z.number().positive().max(2147483647)) });

export type Page<T> = { items: T[]; page: number; pageSize: number; total: number };

export const paginate = <T>(items: T[], total: number, q: { page: number; pageSize: number }): Page<T> => ({
  items,
  page: q.page,
  pageSize: q.pageSize,
  total,
});
