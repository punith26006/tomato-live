import { Outbox } from '@prisma/client';
import { Client } from 'pg';
import { setTimeout as sleep } from 'node:timers/promises';
import { Database, log } from './common';

export function claimOutbox(db: Database) {
  return db.$queryRaw<Outbox[]>`
    WITH available AS (
      SELECT id FROM "Outbox" WHERE "processedAt" IS NULL AND "nextPublish" <= clock_timestamp()
      ORDER BY "nextPublish", id LIMIT 100 FOR UPDATE SKIP LOCKED
    )
    UPDATE "Outbox" AS event SET attempt = attempt + 1,
      "nextPublish" = greatest(clock_timestamp(), event."dueAt") + interval '30 seconds'
    FROM available WHERE event.id = available.id RETURNING event.*
  `;
}

export class OutboxWake {
  private pending = false;
  private waiter?: () => void;

  notify() {
    this.pending = true;
    this.waiter?.();
  }

  async wait(ms: number) {
    if (!this.pending) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms);
        this.waiter = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      this.waiter = undefined;
    }
    this.pending = false;
  }
}

export async function listenForOutbox(databaseUrl: string, wake: OutboxWake, signal: AbortSignal) {
  const schema = new URL(databaseUrl).searchParams.get('schema') ?? 'public';
  while (!signal.aborted) {
    const client = new Client({ connectionString: databaseUrl, connectionTimeoutMillis: 2_000 });
    let disconnect!: () => void;
    const disconnected = new Promise<void>((resolve) => { disconnect = resolve; });
    client.on('error', disconnect);
    client.once('end', disconnect);
    const stop = () => disconnect();
    signal.addEventListener('abort', stop, { once: true });
    client.on('notification', ({ payload }) => {
      if (payload === schema) wake.notify();
    });
    try {
      await client.connect();
      await client.query('LISTEN tomato_outbox');
      wake.notify();
      await disconnected;
    } catch {
      if (!signal.aborted) log.warn('Outbox notification connection unavailable; recovery polling continues');
    } finally {
      signal.removeEventListener('abort', stop);
      await client.end().catch(() => undefined);
    }
    if (!signal.aborted) await sleep(1_000, undefined, { signal }).catch(() => undefined);
  }
}
