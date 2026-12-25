import { createHmac, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

const base = process.env.TOMATO_URL ?? 'http://127.0.0.1:3000';
const orderCount = Number(process.env.TOMATO_ORDERS ?? 200);
const riderCount = Number(process.env.TOMATO_RIDERS ?? 100);
const creationSeconds = Number(process.env.TOMATO_CREATION_SECONDS ?? 40);
const streamEvery = Number(process.env.TOMATO_SSE_EVERY ?? 0);
const offerPollMs = Number(process.env.TOMATO_OFFER_POLL_MS ?? 400);
const secret = process.env.WEBHOOK_SECRET;
const near = { lat: 17.385, lng: 78.4867 };
const capacity = 2;
const metrics = new Map();
const created = new Set();
const delivered = new Set();
const assignments = new Map();
const readyAt = new Map();
const pingAt = new Map();
const frameAt = new Map();
const tracking = new AbortController();
let emissions = 0;
let duplicateOrders = 0;
let doubleAssignments = 0;
let capacityViolations = 0;
let toleratedOfferConflicts = 0;
let stopped = false;

if (!secret || !Number.isInteger(orderCount) || orderCount < 1 || orderCount > 3_000
    || !Number.isInteger(riderCount) || riderCount < 1 || riderCount > 1_000
    || !Number.isFinite(creationSeconds) || creationSeconds < 1 || creationSeconds > 1800
    || !Number.isInteger(streamEvery) || streamEvery < 0 || streamEvery > 3000
    || !Number.isInteger(offerPollMs) || offerPollMs < 400 || offerPollMs > 5_000) {
  throw new Error('Set WEBHOOK_SECRET and valid simulator counts, creation window and offer poll interval');
}

function record(series, value) {
  const samples = metrics.get(series) ?? [];
  samples.push(value);
  metrics.set(series, samples);
}

async function call(series, path, { actor, json, headers, raw, conflict = false } = {}) {
  const start = performance.now();
  let response;
  let body;
  try {
    response = await fetch(new URL(path, base), {
      method: json || raw ? 'POST' : (path.endsWith('/accept') ? 'POST' : 'GET'),
      headers: {
        ...(actor ? { Authorization: `Bearer ${actor.token}` } : {}),
        ...(json || raw ? { 'Content-Type': 'application/json' } : {}),
        ...headers
      },
      body: raw ?? (json ? JSON.stringify(json) : undefined),
      signal: AbortSignal.timeout(12_000)
    });
    body = await response.json();
  } catch (error) {
    const context = response ? ` (HTTP ${response.status})` : '';
    throw new Error(`${series} did not receive a complete JSON response${context}: ${error.name}`);
  }
  record(series, performance.now() - start);
  if (conflict && response.status === 409) return null;
  if (!response.ok) throw new Error(`${series} failed (${response.status}): ${body.error?.code ?? 'unknown'}`);
  return body;
}

async function watch(customer, id) {
  const response = await fetch(new URL(`/api/orders/${id}/track`, base), {
    headers: { Authorization: `Bearer ${customer.token}` },
    signal: tracking.signal
  });
  if (!response.ok) throw new Error(`Tracking failed with HTTP ${response.status}`);
  const decoder = new TextDecoder();
  let buffer = '';
  let lastRider;
  let lastSeen;
  for await (const data of response.body) {
    buffer += decoder.decode(data, { stream: true });
    let boundary;
    while ((boundary = buffer.indexOf('\n\n')) !== -1) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      if (!frame.includes('event: tracking')) continue;
      const event = JSON.parse(frame.split('\n').find((line) => line.startsWith('data: ')).slice(6));
      emissions++;
      const seen = event.rider_location?.seen_at;
      if (seen && event.rider_id === lastRider && lastSeen && seen !== lastSeen) {
        const key = `${event.rider_id}:${seen}`;
        if (!frameAt.has(key)) frameAt.set(key, performance.now());
      }
      lastRider = event.rider_id;
      lastSeen = seen;
      if (event.status === 'DELIVERED') return;
    }
  }
}

const started = performance.now();
const actors = await call('setup', '/api/eval/actors', {
  json: { riders: riderCount, restaurants: 1, customers: Math.min(orderCount, 1_000), near, rider_capacity: capacity }
});
const restaurant = actors.restaurants[0];
const change = (actor, id, status) => call('orderStatus', `/api/orders/${id}/status`, { actor, json: { status } });

async function riderLoop(rider, index) {
  const active = new Map();
  let nextPing = 0;
  let nextPoll = 0;
  await sleep(index % 100 * 10);
  while (!stopped) {
    const now = Date.now();
    if (now >= nextPing) {
      const step = Math.sin((performance.now() - started) / 7_000 + index) * 0.001;
      const sent = performance.now();
      const position = await call('location', `/api/riders/${rider.id}/location`, {
        actor: rider, json: { lat: near.lat + step, lng: near.lng + (index % 23) * 0.0001 }
      });
      pingAt.set(`${rider.id}:${position.seen_at}`, sent);
      nextPing = now + 5_000;
    }
    for (const [id, due] of active) {
      if (due <= now) {
        await change(rider, id, 'DELIVERED');
        active.delete(id);
        delivered.add(id);
      }
    }
    if (offerPollMs > 400 && Date.now() < nextPoll) {
      await sleep(400);
      continue;
    }
    nextPoll = Date.now() + offerPollMs;
    for (const offer of (await call('offers', `/api/riders/${rider.id}/offers`, { actor: rider })).offers) {
      if (active.has(offer.order_id)) continue;
      const order = await call('accept', `/api/riders/${rider.id}/offers/${offer.offer_id}/accept`, { actor: rider, conflict: true });
      if (!order) {
        toleratedOfferConflicts++;
        continue;
      }
      const previous = assignments.get(order.id);
      if (previous && previous !== rider.id) doubleAssignments++;
      assignments.set(order.id, rider.id);
      if (active.size >= capacity) capacityViolations++;
      record('readyToOfferObservedMs', performance.now() - (readyAt.get(order.id) ?? performance.now()));
      await change(rider, order.id, 'PICKED_UP');
      active.set(order.id, Date.now() + 5_000 + index % 4 * 1_000);
    }
    await sleep(400);
  }
}

const riders = Promise.all(actors.riders.map(riderLoop));
const streams = [];
try {
  const workload = Promise.all(Array.from({ length: orderCount }, async (_, index) => {
    await sleep(index * (creationSeconds * 1_000 / orderCount));
    if (stopped) return;
    const customer = actors.customers[index % actors.customers.length];
    const order = await call('create', '/api/orders', {
      actor: customer, headers: { 'Idempotency-Key': randomUUID() },
      json: { restaurant_id: restaurant.id, total: 500, dropoff: { lat: near.lat + 0.002, lng: near.lng + 0.004 } }
    });
    if (created.has(order.id)) duplicateOrders++;
    created.add(order.id);
    if (streamEvery ? index % streamEvery === 0 : index < 12) streams.push(watch(customer, order.id).catch((error) => {
      if (!tracking.signal.aborted) console.error(error.message);
    }));
    const raw = JSON.stringify({ id: randomUUID(), type: 'payment.succeeded', data: { order_id: order.id, amount: 500 } });
    const t = Math.floor(Date.now() / 1_000);
    const mac = createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex');
    await call('payment', '/api/payments/webhook', { raw, headers: { 'X-Signature': `t=${t},v1=${mac}` } });
    await change(restaurant, order.id, 'ACCEPTED');
    readyAt.set(order.id, performance.now());
    await change(restaurant, order.id, 'READY');
  }));
  await Promise.race([workload, riders]);
  const deadline = Date.now() + 60_000;
  while (delivered.size < orderCount && Date.now() < deadline) await Promise.race([sleep(250), riders]);
} finally {
  stopped = true;
  tracking.abort();
  await Promise.allSettled([riders, ...streams]);
}

for (const [key, received] of frameAt) {
  const sent = pingAt.get(key);
  if (sent !== undefined && received >= sent) record('gpsRequestToMatchingSseMs', received - sent);
}

let database;
if (process.env.TOMATO_VERIFY_DB === '1') {
  const { PrismaClient } = await import('@prisma/client');
  const db = new PrismaClient();
  try {
    const orders = await db.order.findMany({
      where: { restaurantId: restaurant.id },
      include: { offers: { orderBy: { createdAt: 'asc' } }, payments: true, timeline: true }
    });
    const activity = [];
    const ordersById = new Map(orders.map((order) => [order.id, order]));
    let batchOffers = 0;
    let acceptedBatchOffers = 0;
    let overlappingBatches = 0;
    let estimatedDistanceSavedKm = 0;
    let estimatedDetourKm = 0;
    const waits = [];
    let violation = 0;
    let duplicatePayments = 0;
    let doubleAssignmentsInDb = 0;
    let invalidTransitions = 0;
    let orphanedReservations = 0;
    const expectedStatuses = ['PLACED', 'ACCEPTED', 'READY', 'PICKED_UP', 'DELIVERED'];
    for (const order of orders) {
      const accepted = order.offers.filter((offer) => offer.status === 'ACCEPTED');
      const assigned = order.timeline.filter((event) => event.event === 'RIDER_ASSIGNED');
      if (assigned.length !== 1 || accepted.length !== 1 || assigned[0]?.actorId !== order.riderId
        || accepted[0]?.riderId !== order.riderId) doubleAssignmentsInDb++;
      if (order.payments.filter((event) => event.applied).length !== 1) duplicatePayments++;
      if (order.status === 'DELIVERED') {
        const statuses = order.timeline
          .filter((event) => event.event === 'STATUS_CHANGED')
          .sort((a, b) => a.id < b.id ? -1 : 1)
          .map((event) => event.status);
        if (statuses.length !== expectedStatuses.length || statuses.some((value, index) => value !== expectedStatuses[index])) {
          invalidTransitions++;
        }
      }
      if (order.status !== 'READY' || order.riderId) {
        orphanedReservations += order.offers.filter((offer) => offer.status === 'PENDING').length;
      }
      if (order.readyAt && order.offers[0]) record('readyToOfferCreatedMs', order.offers[0].createdAt - order.readyAt);
      if (order.assignedAt && accepted[0]) record('offerCreatedToAcceptedMs', order.assignedAt - accepted[0].createdAt);
      if (order.readyAt && order.assignedAt) {
        const waiting = order.assignedAt - order.readyAt;
        record('readyToAssignmentMs', waiting);
        waits.push(waiting);
      }
      for (const offer of order.offers) {
        const plan = offer.batchPlan;
        if (!plan) continue;
        batchOffers++;
        if (offer.status !== 'ACCEPTED') continue;
        acceptedBatchOffers++;
        const companion = ordersById.get(plan.companionOrderId);
        if (companion?.riderId !== offer.riderId || !companion.assignedAt || !companion.finishedAt
          || !order.assignedAt || !order.finishedAt || companion.assignedAt >= order.finishedAt
          || order.assignedAt >= companion.finishedAt) continue;
        overlappingBatches++;
        estimatedDistanceSavedKm += plan.savedKm;
        estimatedDetourKm += plan.detourKm;
      }
      for (const event of order.timeline) {
        if (event.event === 'RIDER_ASSIGNED') activity.push({ id: event.id, rider: event.actorId, delta: 1 });
        if (event.event === 'STATUS_CHANGED' && event.status === 'DELIVERED') {
          activity.push({ id: event.id, rider: order.riderId, delta: -1 });
        }
      }
    }
    const riderLoad = new Map();
    let peakRiderLoad = 0;
    for (const { rider, delta } of activity.sort((a, b) => a.id < b.id ? -1 : 1)) {
      const next = (riderLoad.get(rider) ?? 0) + delta;
      riderLoad.set(rider, next);
      peakRiderLoad = Math.max(peakRiderLoad, next);
      if (next < 0 || next > capacity) violation++;
    }
    const [{ due }] = await db.$queryRaw`
      SELECT count(*)::int AS due FROM "Outbox" o JOIN "Order" ord ON ord.id=o."orderId"
      WHERE ord."restaurantId"=${restaurant.id}::uuid AND o."processedAt" IS NULL AND o."dueAt" <= clock_timestamp()
    `;
    database = { orders: orders.length, delivered: orders.filter(({ status }) => status === 'DELIVERED').length,
      doubleAssignments: doubleAssignmentsInDb, duplicatePayments, capacityViolations: violation, invalidTransitions,
      orphanedReservations, peakRiderLoad, dueOutbox: due,
      batchOffers, acceptedBatchOffers, overlappingBatches,
      batchAcceptanceRate: batchOffers ? acceptedBatchOffers / batchOffers : null,
      estimatedDistanceSavedKm: Number(estimatedDistanceSavedKm.toFixed(3)), estimatedDetourKm: Number(estimatedDetourKm.toFixed(3)),
      averageWaitMs: waits.length ? Math.round(waits.reduce((sum, ms) => sum + ms) / waits.length) : null,
      maxWaitMs: waits.length ? Math.max(...waits) : null };
  } finally {
    await db.$disconnect();
  }
}

const percentiles = Object.fromEntries([...metrics].map(([name, samples]) => {
  samples.sort((a, b) => a - b);
  const percentile = (p) => Math.round(samples[Math.ceil(p * samples.length) - 1] * 10) / 10;
  return [name, { count: samples.length, p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99) }];
}));
console.log(JSON.stringify({
  requested: orderCount, riders: riderCount, created: created.size, assigned: assignments.size, delivered: delivered.size,
  failed: orderCount - delivered.size, database,
  duplicateOrders, doubleAssignments, capacityViolations, toleratedOfferConflicts, emissions,
  durationSeconds: Math.round((performance.now() - started) / 100) / 10, latencyMs: percentiles
}, null, 2));
if (delivered.size !== orderCount || duplicateOrders || doubleAssignments || capacityViolations || database &&
    (database.delivered !== orderCount || database.doubleAssignments || database.capacityViolations || database.duplicatePayments
      || database.invalidTransitions || database.orphanedReservations)) {
  process.exitCode = 1;
}
