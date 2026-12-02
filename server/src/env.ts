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
  JWT_SECRET: z.string().min(32),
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

export const env = parsed.data;
