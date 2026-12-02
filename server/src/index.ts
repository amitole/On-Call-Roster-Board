import { createApp } from './app';
import { migrate, pool } from './db';
import { env } from './env';

async function main() {
  await migrate();
  // seed() is added with the seed task, when env.SEED_ON_START is true
  const server = createApp().listen(env.PORT, () => console.log(`Server listening on :${env.PORT}`));

  const shutdown = () => server.close(() => pool.end().then(() => process.exit(0)));
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
