import { createApp } from './app';
import { migrate, pool } from './db/pool';
import { env } from './env';
import { seed } from './db/seed';

async function main() {
  await migrate();
  if (env.SEED_ON_START) await seed();
  const server = createApp().listen(env.PORT, () => console.log(`Server listening on :${env.PORT}`));

  const shutdown = () => server.close(() => pool.end().then(() => process.exit(0)));
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
