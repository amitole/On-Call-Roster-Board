import { randomBytes } from 'node:crypto';
import { z } from 'zod';

try {
  process.loadEnvFile('../.env');
} catch {
  // .env is optional: in Docker and CI the variables come from the environment
}

const bool = z.enum(['true', 'false']).default('false').transform((v) => v === 'true');

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1),
  // Empty or unset: a random secret for this process (see below). Set, it must be at least 32 characters.
  JWT_SECRET: z.string().min(32).optional().or(z.literal('').transform(() => undefined)),
  APP_TIMEZONE: z
    .string()
    .default('Asia/Jerusalem')
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, 'must be a valid IANA time zone'),
  COOKIE_SECURE: bool,
  SEED_ON_START: bool,
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const fields = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
  throw new Error(`Invalid environment: ${fields}`);
}

// No shared demo secret: a repo-wide example value would let anyone who read the repo forge tokens for any
// install that kept it. The cost of the random fallback: sessions end on restart, and several instances need
// one JWT_SECRET they all share.
if (!parsed.data.JWT_SECRET) {
  console.warn('JWT_SECRET is not set: using a random secret for this process (sessions end when it restarts)');
}

export const env = { ...parsed.data, JWT_SECRET: parsed.data.JWT_SECRET ?? randomBytes(32).toString('hex') };
