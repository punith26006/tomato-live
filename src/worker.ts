import 'reflect-metadata';
import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { setTimeout as sleep } from 'node:timers/promises';
import { Cache, Database, log, orderTopic, settings } from './common';
import { DispatchService } from './dispatch';
import { LocationsService } from './locations';
import { claimOutbox, listenForOutbox, OutboxWake } from './outbox';
import { count, dispatchQueue, heartbeatKey, workerStaleMs } from './operations';

export async function startWorker() {
  const db = new Database();
  const cache = new Cache();
  const config = settings();
  const connection = new Redis(config.redisUrl, { maxRetriesPerRequest: null });
  connection.on('error', (error) => log.warn({ error: error.name }, 'Worker Redis connection error'));
  const queue = new Queue<{ eventId: string }>(dispatchQueue, { connection: cache });
  queue.on('error', (error) => log.warn({ error: error.name }, 'BullMQ producer error'));
  const dispatch = new DispatchService(db, new LocationsService(cache), cache);
  const worker = new Worker<{ eventId: string }>(dispatchQueue, async ({ data }) => {
    const event = await db.outbox.findUnique({ where: { id: data.eventId } });
    if (event && !event.processedAt) {
      count(cache, 'dispatch_attempts');
      count(cache, 'expired_offers', await dispatch.process(event));
    }
  }, { connection, concurrency: 12 });
  worker.on('error', (error) => log.error({ error: error.name }, 'BullMQ worker error'));
  worker.on('failed', (_job, error) => {
    count(cache, 'dispatch_failures');
    log.error({ error: error.name }, 'Dispatch job failed');
  });

  const shutdown = new AbortController();
  const wake = new OutboxWake();
  const listener = listenForOutbox(config.databaseUrl, wake, shutdown.signal);
  const relay = (async () => {
    let idleMs = 100;
    let lastHeartbeat = 0;
    let polls = 0;
    while (!shutdown.signal.aborted) {
      try {
        const claimed = await claimOutbox(db);
        polls++;
        await Promise.all(claimed.map(async (event) => {
          try {
            if (event.kind === 'DISPATCH') {
              const job = await queue.add('dispatch', { eventId: event.id }, {
                jobId: event.id,
                delay: Math.max(0, event.dueAt.getTime() - Date.now()),
                attempts: 4,
                backoff: { type: 'exponential', delay: 250 },
                removeOnComplete: { age: 600, count: 50_000 },
                removeOnFail: { age: 3_600, count: 10_000 }
              });
              // The same job ID survives relay crashes. A job that exhausted BullMQ
              // retries can be retried after its durable outbox lease becomes due.
              if (await job.getState() === 'failed') await job.retry('failed', { resetAttemptsMade: true });
              await db.outbox.updateMany({
                where: { id: event.id, attempt: event.attempt },
                data: { publishedAt: new Date() }
              });
            } else {
              await cache.publish(orderTopic, event.orderId);
              await db.outbox.updateMany({
                where: { id: event.id, attempt: event.attempt, processedAt: null },
                data: { publishedAt: new Date(), processedAt: new Date() }
              });
            }
          } catch (error) {
            log.warn({ error: error instanceof Error ? error.name : 'unknown' }, 'Outbox publish failed');
            const retry = Math.min(10_000, 250 * 2 ** Math.min(event.attempt, 6));
            await db.outbox.updateMany({
              where: { id: event.id, attempt: event.attempt, processedAt: null },
              data: { nextPublish: new Date(Date.now() + retry + Math.random() * 200) }
            });
          }
        }));
        if (Date.now() - lastHeartbeat >= 3_000 && worker.isRunning() && connection.status === 'ready') {
          const now = Date.now();
          await cache.set(heartbeatKey, String(now), 'PX', workerStaleMs);
          lastHeartbeat = now;
          count(cache, 'relay_polls', polls);
          polls = 0;
        }
        idleMs = claimed.length ? 100 : Math.min(1_000, idleMs * 2);
        if (claimed.length < 100 && !shutdown.signal.aborted) await wake.wait(idleMs);
      } catch (error) {
        if (!shutdown.signal.aborted) log.error({ error: error instanceof Error ? error.name : 'unknown' }, 'Outbox poll failed');
        await sleep(1_000, undefined, { signal: shutdown.signal }).catch(() => undefined);
      }
    }
  })();

  return async () => {
    shutdown.abort();
    wake.notify();
    await Promise.allSettled([worker.close(), relay, listener]);
    await queue.close();
    connection.disconnect();
    cache.disconnect();
    await db.$disconnect();
  };
}

if (require.main === module) {
  void startWorker().then((stop) => {
    log.info('Dispatch worker and outbox relay started');
    const shutdown = () => void stop().catch((error: unknown) => {
      log.error({ error: error instanceof Error ? error.name : 'unknown' }, 'Worker shutdown failed');
      process.exitCode = 1;
    });
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  }).catch((error: unknown) => {
    log.error({ error: error instanceof Error ? error.name : 'unknown' }, 'Worker startup failed');
    process.exitCode = 1;
  });
}
