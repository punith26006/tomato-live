import 'reflect-metadata';
import { createApp } from './app';
import { log, settings } from './common';

async function main() {
  const { port, host } = settings();
  const app = await createApp();
  app.enableShutdownHooks();
  await app.listen(port, host);
  log.info({ url: await app.getUrl() }, 'Tomato Live API listening');
}

void main().catch((error: unknown) => {
  log.error({ err: error }, 'API startup failed');
  process.exitCode = 1;
});
