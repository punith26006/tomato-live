import { HttpException, Injectable, OnModuleDestroy } from '@nestjs/common';
import { Order, Prisma, PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import pino from 'pino';
import { setTimeout as sleep } from 'node:timers/promises';

export const log = pino({ name: 'tomato-live' });

function required(name: string, minimum = 1): string {
  const value = process.env[name];
  if (!value || value.length < minimum) throw new Error(`Configure ${name}`);
  return value;
}

function numeric(name: string, fallback: number, min: number, max: number): number {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isFinite(value) || value < min || value > max) throw new Error(`Invalid ${name}`);
  return value;
}

function flag(name: string) {
  const value = process.env[name] ?? 'false';
  if (value !== 'true' && value !== 'false') throw new Error(`Invalid ${name}`);
  return value === 'true';
}

export function dispatchOptions() {
  const maxSize = numeric('BATCH_MAX_SIZE', 2, 1, 2);
  if (!Number.isInteger(maxSize)) throw new Error('Invalid BATCH_MAX_SIZE');
  return {
    batch: {
      enabled: flag('BATCH_ENABLED') && maxSize === 2,
      maxDetourKm: numeric('BATCH_MAX_DETOUR_KM', 1.5, 0, 20),
      maxDelayMinutes: numeric('BATCH_MAX_DELAY_MINUTES', 6, 0, 30),
      maxPickupKm: numeric('BATCH_MAX_PICKUP_KM', 1, 0, 10)
    },
    surge: {
      enabled: flag('SURGE_ENABLED'),
      zoneDegrees: numeric('SURGE_ZONE_DEGREES', 0.03, 0.005, 1),
      pressureThreshold: numeric('SURGE_PRESSURE_THRESHOLD', 1, 0.25, 8)
    }
  };
}

export function settings() {
  const databaseUrl = required('DATABASE_URL');
  return {
    databaseUrl,
    host: process.env.HOST ?? '0.0.0.0',
    port: Math.trunc(numeric('PORT', 3000, 0, 65535)),
    redisUrl: required('REDIS_URL'),
    jwtSecret: required('JWT_SECRET', 32),
    webhookSecret: required('WEBHOOK_SECRET'),
    webhookTolerance: numeric('WEBHOOK_TOLERANCE_SECONDS', 300, 10, 900),
    adminPasswordHash: process.env.ADMIN_PASSWORD_HASH ?? '',
    evalEnabled: process.env.EVAL_ENABLED === 'true',
    radiusKm: numeric('DISPATCH_RADIUS_KM', 5, 0.1, 50),
    workerConcurrency: Math.trunc(numeric('WORKER_CONCURRENCY', 12, 1, 32)),
    sseGlobalLimit: Math.trunc(numeric('SSE_GLOBAL_LIMIT', 1_000, 1, 10_000)),
    sseActorLimit: Math.trunc(numeric('SSE_ACTOR_LIMIT', 10, 1, 1_000)),
    proxyHops: Math.trunc(numeric('TRUST_PROXY_HOPS', 0, 0, 2)),
    corsOrigins: (process.env.CORS_ORIGINS ?? '').split(',').map((value) => value.trim()).filter(Boolean)
  };
}

export class ApiError extends HttpException {
  constructor(status: number, public readonly code: string, message: string, public readonly retryAfter?: number) {
    super(message, status);
  }
}

@Injectable()
export class Database extends PrismaClient implements OnModuleDestroy {
  async onModuleDestroy() {
    await this.$disconnect();
  }
}

@Injectable()
export class Cache extends Redis implements OnModuleDestroy {
  constructor() {
    super(settings().redisUrl, {
      maxRetriesPerRequest: 1,
      connectTimeout: 3_000,
      commandTimeout: 2_000
    });
    this.on('error', (error: Error) => log.warn({ error: error.name }, 'Redis command connection error'));
  }

  onModuleDestroy() {
    this.disconnect();
  }
}

export async function atomic<T>(db: Database, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const startedAt = performance.now();
    let acquiredAt: number | undefined;
    try {
      return await db.$transaction((tx) => {
        acquiredAt = performance.now();
        return work(tx);
      }, {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        maxWait: 2_000,
        timeout: 5_000
      });
    } catch (error) {
      const known = error instanceof Prisma.PrismaClientKnownRequestError ? error : undefined;
      const code = known?.code;
      const retryable = code === 'P2034' || (code === 'P2028' && acquiredAt === undefined)
        || (code === 'P2010' && ['40P01', '40001'].includes(String(known?.meta?.code)));
      if (code === 'P2028' || code === 'P2024') {
        log.warn({
          code,
          phase: acquiredAt === undefined ? 'before_callback' : 'after_callback_started',
          elapsedMs: Math.round(performance.now() - startedAt),
          acquireMs: acquiredAt === undefined ? undefined : Math.round(acquiredAt - startedAt),
          retrying: retryable && attempt < 2
        }, 'Database transaction timed out');
      }
      if (!retryable || attempt >= 2) throw error;
      await sleep(15 * 2 ** attempt + Math.random() * 10);
    }
  }
}

export async function dbNow(tx: Prisma.TransactionClient): Promise<Date> {
  const [row] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
  return row.now;
}

export async function lockOrder(tx: Prisma.TransactionClient, id: string) {
  const [row] = await tx.$queryRaw<Order[]>`SELECT * FROM "Order" WHERE id = ${id}::uuid FOR UPDATE`;
  if (!row) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Order not found');
  return row;
}

export async function lockRider(tx: Prisma.TransactionClient, id: string) {
  const [row] = await tx.$queryRaw<{ capacity: number }[]>`
    SELECT capacity FROM "Actor" WHERE id = ${id}::uuid AND role = 'rider' FOR UPDATE
  `;
  if (!row) throw new ApiError(404, 'RIDER_NOT_FOUND', 'Rider not found');
  return row.capacity;
}

export function publishLater(tx: Prisma.TransactionClient, orderId: string, kind: 'DISPATCH' | 'TRACK', dueAt: Date, nextPublish = dueAt) {
  return tx.outbox.create({ data: { orderId, kind, dueAt, nextPublish } });
}

export const orderTopic = 'tomato:tracking:orders';
export const riderTopic = 'tomato:tracking:riders';
