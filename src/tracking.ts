import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Order } from '@prisma/client';
import { Response } from 'express';
import { randomUUID } from 'node:crypto';
import { ApiError, Cache, log, orderTopic, riderTopic } from './common';
import { Principal } from './auth';
import { eta } from './eta';
import { LocationsService } from './locations';
import { OrdersService } from './orders';

@Injectable()
export class TrackingService implements OnModuleDestroy {
  private readonly subscriber;
  private readonly listeners = new Map<string, Set<() => void>>();
  private readonly streams = new Set<() => void>();

  constructor(cache: Cache, private readonly orders: OrdersService, private readonly locations: LocationsService) {
    this.subscriber = cache.duplicate();
    this.subscriber.on('error', (error: Error) => log.warn({ error: error.name }, 'Tracking Redis subscription error'));
    this.subscriber.on('message', (topic, id) => {
      for (const listener of this.listeners.get(`${topic}:${id}`) ?? []) listener();
    });
    void this.subscriber.subscribe(orderTopic, riderTopic).catch((error: unknown) => {
      log.warn({ err: error }, 'Tracking subscriptions unavailable, snapshot refresh remains active');
    });
  }

  onModuleDestroy() {
    for (const close of this.streams) close();
    this.subscriber.disconnect();
  }

  async snapshot(order: Order) {
    const moving = order.status === 'READY' || order.status === 'PICKED_UP';
    const location = moving && order.riderId ? await this.locations.get(order.riderId) : null;
    return {
      order_id: order.id,
      status: order.status,
      rider_id: order.riderId,
      rider_location: location ? { lat: location.lat, lng: location.lng, seen_at: new Date(location.seen_at) } : null,
      rider_online: moving && order.riderId ? location !== null : null,
      eta_minutes: eta(order, location),
      updated_at: new Date(Math.max(order.updatedAt.getTime(), location?.seen_at ?? 0))
    };
  }

  private subscribe(key: string, listener: () => void) {
    const listeners = this.listeners.get(key) ?? new Set();
    listeners.add(listener);
    this.listeners.set(key, listeners);
    return () => {
      listeners.delete(listener);
      if (!listeners.size) this.listeners.delete(key);
    };
  }

  async connect(id: string, actor: Principal, response: Response) {
    if (this.streams.size >= 1_000) throw new ApiError(503, 'TRACKING_LIMIT', 'Tracking is at capacity', 3);
    await this.orders.visible(id, actor);
    const streamId = randomUUID();
    let seq = 0;
    let closed = false;
    let sending = false;
    let dirty = false;
    let last = '';
    let riderId: string | null = null;
    let removeRiderListener: (() => void) | undefined;

    response.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no'
    });
    response.flushHeaders();
    response.write('retry: 3000\n\n');

    const send = async () => {
      if (closed) return;
      if (sending) {
        dirty = true;
        return;
      }
      if (Date.now() >= actor.exp * 1_000) {
        close();
        return;
      }
      sending = true;
      try {
        const order = await this.orders.visible(id, actor);
        if (riderId !== order.riderId) {
          removeRiderListener?.();
          riderId = order.riderId;
          if (riderId) removeRiderListener = this.subscribe(`${riderTopic}:${riderId}`, () => void send());
        }
        const data = JSON.stringify(await this.snapshot(order));
        if (!closed && data !== last) {
          const delivered = response.write(`id: ${streamId}-${++seq}\nevent: tracking\ndata: ${data}\n\n`);
          last = data;
          if (!delivered) close();
        }
      } catch (error) {
        log.warn({ orderId: id, err: error }, 'Tracking snapshot failed');
        close();
      } finally {
        sending = false;
        if (dirty) {
          dirty = false;
          void send();
        }
      }
    };

    const removeOrderListener = this.subscribe(`${orderTopic}:${id}`, () => void send());
    const refresh = setInterval(() => void send(), 5_000);
    const heartbeat = setInterval(() => {
      if (!response.write('event: heartbeat\ndata: {}\n\n')) close();
    }, 15_000);
    const close = () => {
      if (closed) return;
      closed = true;
      clearInterval(refresh);
      clearInterval(heartbeat);
      removeOrderListener();
      removeRiderListener?.();
      this.streams.delete(close);
      if (!response.writableEnded) response.end();
    };
    this.streams.add(close);
    response.once('close', close);
    await send();
  }
}
