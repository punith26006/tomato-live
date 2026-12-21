import 'reflect-metadata';
import { Queue, Worker } from 'bullmq';
import { Outbox } from '@prisma/client';
import Redis from 'ioredis';
import { setTimeout as sleep } from 'node:timers/promises';
import { Cache, Database, log, orderTopic, settings } from './common';
import { DispatchService } from './dispatch';
import { LocationsService } from './locations';

export const dispatchQueue = 'tomato-dispatch';

export async function startWorker() {
  const db = new Database();
  const cache = new Cache();
  const connection = new Redis(settings().redisUrl, { maxRetriesPerRequest: null });
  connection.on('error', (error) => log.warn({ error: error.name }, 'Worker Redis connection error'));
  const queue = new Queue<{ eventId: string }>(dispatchQueue, { connection });
  queue.on('error', (error) => log.warn({ error: error.name }, 'BullMQ producer error'));
  const dispatch = new DispatchService(db, new LocationsService(cache));
  const worker = new Worker<{ eventId: string }>(dispatchQueue, async ({ data }) => {
    const event = await db.outbox.findUnique({ where: { id: data.eventId } });
    if (event && !event.processedAt) await dispatch.process(event);
  }, { connection, concurrency: 12 });
  worker.on('error', (error) => log.error({ err: error }, 'BullMQ worker error'));
  worker.on('failed', (job, error) => log.error({ jobId: job?.id, err: error }, 'Dispatch job failed'));

  let stopped = false;
  const relay = (async () => {
    while (!stopped) {
      try {
        const claimed = await db.$queryRaw<Outbox[]>`
          WITH available AS (
            SELECT id FROM "Outbox" WHERE "processedAt" IS NULL AND "nextPublish" <= clock_timestamp()
            ORDER BY "nextPublish", id LIMIT 100 FOR UPDATE SKIP LOCKED
          )
          UPDATE "Outbox" AS event SET attempt = attempt + 1,
            "nextPublish" = greatest(clock_timestamp(), event."dueAt") + interval '30 seconds'
          FROM available WHERE event.id = available.id RETURNING event.*
        `;
        await Promise.all(claimed.map(async (event) => {
          try {
            if (event.kind === 'DISPATCH') {
              await queue.add('dispatch', { eventId: event.id }, {
                jobId: `${event.id}-${event.attempt}`,
                delay: Math.max(0, event.dueAt.getTime() - Date.now()),
                attempts: 4,
                backoff: { type: 'exponential', delay: 250 },
                removeOnComplete: { age: 600, count: 50_000 },
                removeOnFail: { age: 3_600, count: 10_000 }
              });
              await db.outbox.update({ where: { id: event.id }, data: { publishedAt: new Date() } });
            } else {
              await cache.publish(orderTopic, event.orderId);
              await db.outbox.update({
                where: { id: event.id },
                data: { publishedAt: new Date(), processedAt: new Date() }
              });
            }
          } catch (error) {
            log.warn({ eventId: event.id, err: error }, 'Outbox publish failed');
            const retry = Math.min(10_000, 250 * 2 ** Math.min(event.attempt, 6));
            await db.outbox.updateMany({
              where: { id: event.id, attempt: event.attempt, processedAt: null },
              data: { nextPublish: new Date(Date.now() + retry + Math.random() * 200) }
            });
          }
        }));
        if (claimed.length < 100) await sleep(100);
      } catch (error) {
        if (!stopped) log.error({ err: error }, 'Outbox poll failed');
        await sleep(1_000);
      }
    }
  })();

  return async () => {
    stopped = true;
    // Close the producer connection first so a disconnected Redis cannot stall shutdown.
    connection.disconnect();
    await Promise.allSettled([worker.close(), queue.close(), relay]);
    cache.disconnect();
    await db.$disconnect();
  };
}

if (require.main === module) {
  void startWorker().then((stop) => {
    log.info('Dispatch worker and outbox relay started');
    const shutdown = () => void stop().catch((error: unknown) => {
      log.error({ err: error }, 'Worker shutdown failed');
      process.exitCode = 1;
    });
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  }).catch((error: unknown) => {
    log.error({ err: error }, 'Worker startup failed');
    process.exitCode = 1;
  });
}
