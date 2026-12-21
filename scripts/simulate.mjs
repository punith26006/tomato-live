import { createHmac, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

const base = process.env.TOMATO_URL ?? 'http://127.0.0.1:3000';
const orderCount = Number(process.env.TOMATO_ORDERS ?? 200);
const riderCount = Number(process.env.TOMATO_RIDERS ?? 100);
const creationSeconds = Number(process.env.TOMATO_CREATION_SECONDS ?? 40);
const secret = process.env.WEBHOOK_SECRET;
const near = { lat: 17.385, lng: 78.4867 };
const capacity = 2;
const metrics = new Map();
const created = new Set();
const delivered = new Set();
const assignments = new Map();
const readyAt = new Map();
const tracking = new AbortController();
let emissions = 0;
let duplicateOrders = 0;
let doubleAssignments = 0;
let capacityViolations = 0;
let toleratedOfferConflicts = 0;
let stopped = false;

if (!secret || !Number.isInteger(orderCount) || orderCount < 1 || orderCount > 3_000
    || !Number.isInteger(riderCount) || riderCount < 1 || riderCount > 1_000
    || !Number.isFinite(creationSeconds) || creationSeconds < 1 || creationSeconds > 600) {
  throw new Error('Set WEBHOOK_SECRET and valid simulator counts and creation window');
}

function record(series, value) {
  const samples = metrics.get(series) ?? [];
  samples.push(value);
  metrics.set(series, samples);
}

async function call(series, path, { actor, json, headers, raw, conflict = false } = {}) {
  const start = performance.now();
  const response = await fetch(new URL(path, base), {
    method: json || raw ? 'POST' : (path.endsWith('/accept') ? 'POST' : 'GET'),
    headers: {
      ...(actor ? { Authorization: `Bearer ${actor.token}` } : {}),
      ...(json || raw ? { 'Content-Type': 'application/json' } : {}),
      ...headers
    },
    body: raw ?? (json ? JSON.stringify(json) : undefined),
    signal: AbortSignal.timeout(12_000)
  });
  const body = await response.json();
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
  for await (const data of response.body) {
    buffer += decoder.decode(data, { stream: true });
    let boundary;
    while ((boundary = buffer.indexOf('\n\n')) !== -1) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      if (!frame.includes('event: tracking')) continue;
      const event = JSON.parse(frame.split('\n').find((line) => line.startsWith('data: ')).slice(6));
      emissions++;
      const lag = Date.now() - Date.parse(event.updated_at);
      if (event.rider_location && lag >= 0) record('trackingSnapshotAgeMs', lag);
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
  await sleep(index % 100 * 10);
  while (!stopped) {
    const now = Date.now();
    if (now >= nextPing) {
      const step = Math.sin(now / 7_000 + index) * 0.001;
      await call('location', `/api/riders/${rider.id}/location`, {
        actor: rider, json: { lat: near.lat + step, lng: near.lng + (index % 23) * 0.0001 }
      });
      nextPing = now + 5_000;
    }
    for (const [id, due] of active) {
      if (due <= now) {
        await change(rider, id, 'DELIVERED');
        active.delete(id);
        delivered.add(id);
      }
    }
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
    if (index < 12) streams.push(watch(customer, order.id).catch((error) => {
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

const percentiles = Object.fromEntries([...metrics].map(([name, samples]) => {
  samples.sort((a, b) => a - b);
  const percentile = (p) => Math.round(samples[Math.ceil(p * samples.length) - 1] * 10) / 10;
  return [name, { count: samples.length, p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99) }];
}));
console.log(JSON.stringify({
  requested: orderCount, riders: riderCount, created: created.size, assigned: assignments.size, delivered: delivered.size,
  duplicateOrders, doubleAssignments, capacityViolations, toleratedOfferConflicts, emissions,
  durationSeconds: Math.round((performance.now() - started) / 100) / 10, latencyMs: percentiles
}, null, 2));
if (delivered.size !== orderCount || duplicateOrders || doubleAssignments || capacityViolations) process.exitCode = 1;
