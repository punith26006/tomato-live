import { Controller, Get, Header, OnModuleDestroy } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { Queue } from 'bullmq';
import { Gauge, register } from 'prom-client';
import { Public, Roles } from './auth';
import { ApiError, Cache, Database, log } from './common';
import { counterNames, countersKey, dispatchQueue, heartbeatKey, workerStaleMs } from './operations';
import { TrackingService } from './tracking';

const metric = (name: string, help: string) => new Gauge({ name: `tomato_${name}`, help });
const due = metric('outbox_backlog', 'Unprocessed outbox events due now');
const pending = metric('outbox_pending', 'All unprocessed outbox events including scheduled events');
const oldest = metric('outbox_oldest_due_age_seconds', 'Age of the oldest due unprocessed event');
const heartbeat = metric('worker_heartbeat_age_seconds', 'Age of the last successful worker progress pulse, -1 if absent');
const streams = metric('sse_connections', 'Active SSE streams in this API process');
const queueDepth = new Gauge({ name: 'tomato_queue_depth', help: 'BullMQ queue jobs by state', labelNames: ['state'] });
const counters = new Map(counterNames.map((name) => [name, metric(`${name}_total`, `Redis-backed count of ${name}`)]));

@Controller()
export class OpsController implements OnModuleDestroy {
  private readonly queue: Queue;

  constructor(private readonly db: Database, private readonly cache: Cache, private readonly tracking: TrackingService) {
    this.queue = new Queue(dispatchQueue, { connection: cache });
    this.queue.on('error', () => log.warn('Metrics queue connection unavailable'));
  }

  async onModuleDestroy() {
    await this.queue.close();
  }

  @Get()
  @Public()
  home() {
    return { service: 'Tomato Live', docs: '/docs', health: '/health/ready' };
  }

  @Get('health/live')
  @Public()
  live() {
    return { status: 'ok' };
  }

  @Get('health/dependencies')
  @Public()
  async dependencies() {
    let migrated: boolean;
    try {
      const [[row]] = await Promise.all([
        this.db.$queryRaw<{ migrated: boolean }[]>`
          SELECT EXISTS (
            SELECT 1 FROM pg_trigger WHERE tgname = 'tomato_outbox_insert'
              AND tgrelid = to_regclass('"Outbox"') AND tgenabled <> 'D'
          ) AND EXISTS (
            SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('"Offer"')
              AND attname = 'batchPlan' AND NOT attisdropped
          ) AS migrated
        `, this.cache.ping()
      ]);
      migrated = row.migrated;
    } catch {
      throw new ApiError(503, 'DEPENDENCY_UNAVAILABLE', 'PostgreSQL or Redis unavailable');
    }
    if (!migrated) throw new ApiError(503, 'MIGRATION_REQUIRED', 'Database migration is required');
    return { status: 'ok', postgres: 'ok', redis: 'ok', migrations: 'ok' };
  }

  private async heartbeatAge() {
    const value = Number(await this.cache.get(heartbeatKey));
    return value > 0 ? Math.max(0, Date.now() - value) : -1;
  }

  @Get('health/worker')
  @Public()
  async worker() {
    const age = await this.heartbeatAge().catch(() => -1);
    if (age < 0 || age >= workerStaleMs) throw new ApiError(503, 'WORKER_UNAVAILABLE', 'Dispatch worker progress is stale');
    return { status: 'ok', worker: 'ok' };
  }

  @Get('health/ready')
  @Public()
  async ready() {
    const [dependencies] = await Promise.all([this.dependencies(), this.worker()]);
    return { ...dependencies, worker: 'ok' };
  }

  @Get('metrics')
  @Roles('admin')
  @ApiBearerAuth()
  @Header('Content-Type', register.contentType)
  async metrics() {
    const [[outbox], age, queues, values] = await Promise.all([
      this.db.$queryRaw<{ pending: number; due: number; oldest: number }[]>`
        SELECT count(*)::int AS pending,
          count(*) FILTER (WHERE "dueAt" <= clock_timestamp())::int AS due,
          coalesce(extract(epoch FROM (clock_timestamp() - min("dueAt")))::float8, 0) AS oldest
        FROM "Outbox" WHERE "processedAt" IS NULL
      `,
      this.heartbeatAge(),
      this.queue.getJobCounts('waiting', 'active', 'delayed', 'failed'),
      this.cache.hgetall(countersKey)
    ]);
    pending.set(outbox.pending);
    due.set(outbox.due);
    oldest.set(Math.max(0, outbox.oldest));
    heartbeat.set(age < 0 ? -1 : age / 1_000);
    streams.set(this.tracking.activeConnections);
    for (const [state, depth] of Object.entries(queues)) queueDepth.set({ state }, depth);
    for (const [name, gauge] of counters) gauge.set(Number(values[name] ?? 0));
    return register.metrics();
  }
}
