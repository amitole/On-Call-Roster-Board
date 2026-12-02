import { defineConfig } from 'vitest/config';

try {
  process.loadEnvFile('../.env');
} catch {
  // .env is optional (CI passes real env vars)
}
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.NODE_ENV = 'test';

export default defineConfig({
  test: {
    globalSetup: ['test/globalSetup.ts'],
    fileParallelism: false,
  },
});
