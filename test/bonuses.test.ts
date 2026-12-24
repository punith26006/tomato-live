import { randomBytes, randomUUID } from 'node:crypto';
import { planBatch, RouteOrder } from '../src/batching';
import { Cache, Database, dispatchOptions } from '../src/common';
import { DispatchService } from '../src/dispatch';
import { LocationsService } from '../src/locations';
import { OrdersService } from '../src/orders';
import { dispatchScore, rankDueDispatch } from '../src/surge';

const point = { lat: 17.385, lng: 78.4867 };
const clock = new Date();
const limits = { enabled: true, maxDetourKm: 1.5, maxDelayMinutes: 6, maxPickupKm: 1 };
const routeOrder = (id: string, lng: number): RouteOrder => ({
  id, status: 'READY', pickupLat: point.lat, pickupLng: lng, dropoffLat: point.lat, dropoffLng: lng + 0.015,
  readyAt: clock, promisedAt: new Date(clock.getTime() + 30 * 60_000)
});

describe('bonus dispatch rules', () => {
  it('chooses a shared sequence with every pickup preceding its own dropoff', () => {
    const first = routeOrder('first', point.lng);
    const second = routeOrder('second', point.lng + 0.002);
    const plan = planBatch(point, first, second, clock, limits)!;
    expect(plan.savedKm).toBeGreaterThan(0);
    expect(plan.stops).toHaveLength(4);
    for (const { id } of [first, second]) {
      expect(plan.stops.findIndex((stop) => stop.orderId === id && stop.kind === 'pickup')).toBeLessThan(
        plan.stops.findIndex((stop) => stop.orderId === id && stop.kind === 'dropoff'));
    }
    const loaded = planBatch(point, { ...first, status: 'PICKED_UP' }, second, clock, limits);
    expect(loaded?.stops).toHaveLength(3);
    expect(loaded?.stops).not.toContainEqual({ orderId: first.id, kind: 'pickup' });
  });

  it('rejects distant pickups, detours, excessive delay and a new broken promise', () => {
    const first = routeOrder('first', point.lng);
    const second = routeOrder('second', point.lng + 0.002);
    expect(planBatch(point, first, routeOrder('far', point.lng + 0.1), clock, limits)).toBeUndefined();
    expect(planBatch(point, first, { ...second, dropoffLat: point.lat + 0.007 }, clock, { ...limits, maxDetourKm: 0 })).toBeUndefined();
    expect(planBatch(point, first, second, clock, { ...limits, maxDelayMinutes: 0 })).toBeUndefined();
    const promisedAt = new Date(clock.getTime() + 8.1 * 60_000);
    expect(planBatch(point, { ...first, promisedAt }, { ...second, promisedAt }, clock, limits)).toBeUndefined();
  });

  it('bounds surge pressure and leaves age as the deciding factor for old orders', () => {
    expect(dispatchScore(2, 1, 4)).toBe(2);
    expect(dispatchScore(2, 3, 1)).toBe(8);
    expect(dispatchScore(2, 3, 1, 3)).toBe(2);
    expect(dispatchScore(2, 4, 0)).toBe(2);
    expect(dispatchScore(15, 1, 4)).toBeGreaterThan(dispatchScore(2, 100, 1));
  });

  it('rejects invalid batching sizes and feature flags', () => {
    const env = process.env;
    try {
      process.env = { ...env, BATCH_MAX_SIZE: '1.5' };
      expect(() => dispatchOptions()).toThrow('BATCH_MAX_SIZE');
      process.env = { ...env, SURGE_ENABLED: 'yes' };
      expect(() => dispatchOptions()).toThrow('SURGE_ENABLED');
    } finally {
      process.env = env;
    }
  });
});

const integration = process.env.TOMATO_INTEGRATION === '1' ? describe : describe.skip;
integration('dispatch bonuses with PostgreSQL and Redis', () => {
  let db: Database;
  let cache: Cache;
  let locations: LocationsService;
  let dispatch: DispatchService;
  const batchBefore = process.env.BATCH_ENABLED;
  beforeAll(() => {
    process.env.JWT_SECRET ||= randomBytes(32).toString('hex');
    process.env.WEBHOOK_SECRET ||= randomBytes(32).toString('hex');
    db = new Database();
    cache = new Cache();
    locations = new LocationsService(cache);
    dispatch = new DispatchService(db, locations, cache);
  });
  beforeEach(() => { process.env.BATCH_ENABLED = 'true'; });
  afterAll(async () => {
    if (batchBefore === undefined) delete process.env.BATCH_ENABLED;
    else process.env.BATCH_ENABLED = batchBefore;
    cache?.disconnect();
    await db?.$disconnect();
  });

  async function rider(lat: number, capacity: number, lng = point.lng) {
    const actor = await db.actor.create({ data: { role: 'rider', capacity } });
    await locations.ping(actor.id, { lat, lng });
    return actor.id;
  }

  async function ready(lat: number, lng = point.lng, age = 0) {
    const [customer, restaurant] = await Promise.all([
      db.actor.create({ data: { role: 'customer' } }),
      db.actor.create({ data: { role: 'restaurant', lat, lng } })
    ]);
    const order = await db.order.create({ data: {
      customerId: customer.id, restaurantId: restaurant.id, total: 500,
      idempotencyKey: randomUUID(), requestHash: 'test', status: 'READY',
      readyAt: new Date(Date.now() - age), paidAt: new Date(), promisedAt: new Date(Date.now() + 1_800_000),
      pickupLat: lat, pickupLng: lng, dropoffLat: lat, dropoffLng: lng + 0.015
    } });
    return db.outbox.create({ data: { orderId: order.id, kind: 'DISPATCH', dueAt: new Date(), nextPublish: new Date() } });
  }

  it('reserves and accepts a real pair under duplicate events and third-order contention', async () => {
    const id = await rider(12, 2);
    const first = await ready(12);
    await dispatch.process(first);
    const second = await ready(12, point.lng + 0.001);
    const third = await ready(12);
    await Promise.all([dispatch.process(second), dispatch.process(second), dispatch.process(third)]);
    const reserved = await dispatch.list(id);
    expect(reserved.offers).toHaveLength(2);
    const rows = await db.offer.findMany({ where: { riderId: id } });
    expect(rows.filter(({ batchPlan }) => batchPlan !== null)).toHaveLength(1);
    expect(rows.find(({ batchPlan }) => batchPlan)?.batchPlan).toMatchObject({ companionOrderId: first.orderId });
    await Promise.all(reserved.offers.map(({ offer_id }) => dispatch.accept(id, offer_id)));
    expect(await db.order.count({ where: { riderId: id } })).toBe(2);
  });

  it('keeps the incompatible pair apart and honors capacity one', async () => {
    const near = await rider(13, 2);
    const first = await ready(13);
    await dispatch.process(first);
    const next = await rider(13, 1, point.lng + 0.012);
    const unrelated = await ready(13, point.lng + 0.012);
    await dispatch.process(unrelated);
    expect((await dispatch.list(next)).offers).toEqual([expect.objectContaining({ order_id: unrelated.orderId })]);
    const blocked = await ready(13, point.lng + 0.012);
    await dispatch.process(blocked);
    expect(await db.offer.count({ where: { orderId: blocked.orderId } })).toBe(0);
    expect((await dispatch.list(near)).offers).toHaveLength(1);
  });

  it('omits a completed pickup and safely releases expired reservations', async () => {
    const id = await rider(14, 2);
    const first = await ready(14);
    await dispatch.process(first);
    const [offer] = (await dispatch.list(id)).offers;
    await dispatch.accept(id, offer.offer_id);
    await db.order.update({ where: { id: first.orderId }, data: { status: 'PICKED_UP' } });
    const second = await ready(14);
    await dispatch.process(second);
    const stored = await db.offer.findFirstOrThrow({ where: { orderId: second.orderId } });
    expect((stored.batchPlan as { stops: unknown[] }).stops).toHaveLength(3);
    await db.$executeRaw`UPDATE "Offer" SET "createdAt" = now() - interval '32 seconds',
      "expiresAt" = now() - interval '2 seconds' WHERE id = ${stored.id}::uuid`;
    const third = await ready(14);
    await dispatch.process(third);
    await expect(dispatch.accept(id, stored.id)).rejects.toMatchObject({ code: 'OFFER_EXPIRED' });
    await cache.del(`tomato:riders:location:${id}`);
    const fourth = await ready(14);
    await dispatch.process(fourth);
    expect(await db.offer.count({ where: { orderId: fourth.orderId } })).toBe(0);
  });

  it('leaves the remaining offer usable if its companion is cancelled concurrently', async () => {
    const id = await rider(15, 2);
    const first = await ready(15);
    const second = await ready(15);
    await dispatch.process(first);
    await dispatch.process(second);
    const offer = await db.offer.findFirstOrThrow({ where: { orderId: second.orderId } });
    expect(offer.batchPlan).toMatchObject({ companionOrderId: first.orderId });
    const admin = { sub: 'admin', role: 'admin' as const, exp: Math.floor(Date.now() / 1_000) + 60 };
    const orders = new OrdersService(db);
    await Promise.all([orders.setStatus(first.orderId, admin, 'CANCELLED'), dispatch.accept(id, offer.id)]);
    expect(await db.order.findUnique({ where: { id: first.orderId } })).toMatchObject({ status: 'CANCELLED', riderId: null });
    expect(await db.order.findUnique({ where: { id: second.orderId } })).toMatchObject({ status: 'READY', riderId: id });
    await expect(orders.setStatus(second.orderId, admin, 'DELIVERED')).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });
  });

  it('prioritizes a supported hot zone and recovers as capacity frees', async () => {
    const low = await ready(31.005);
    const high = await ready(32.005);
    await rider(31.005, 2);
    await rider(32.005, 1);
    const extra = await Promise.all(Array.from({ length: 5 }, () => ready(32.005)));
    const overloaded = await rankDueDispatch(db, locations, [low, high], 0.03, true);
    expect(overloaded.ranked[0].id).toBe(high.id);
    expect(overloaded.boosted).toBe(1);
    await db.order.updateMany({ where: { id: { in: extra.map(({ orderId }) => orderId) } }, data: { status: 'CANCELLED' } });
    await db.order.update({ where: { id: low.orderId }, data: { readyAt: new Date(Date.now() - 30_000) } });
    const recovered = await rankDueDispatch(db, locations, [low, high], 0.03, false);
    expect(recovered.ranked[0].id).toBe(low.id);
    expect(recovered.boosted).toBe(0);
  });
});
