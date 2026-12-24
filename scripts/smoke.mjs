import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

const base = new URL(process.env.TOMATO_URL ?? 'http://localhost:3000');
const webhookSecret = process.env.WEBHOOK_SECRET;
if (!webhookSecret) throw new Error('Set WEBHOOK_SECRET for the target sandbox');
const coordinates = { lat: Number(process.env.TOMATO_SMOKE_LAT ?? 21.51), lng: 78.48 };

async function call(path, { actor, body, headers, method = body === undefined ? 'GET' : 'POST', status = 200 } = {}) {
  const response = await fetch(new URL(path, base), {
    method,
    body: typeof body === 'string' ? body : body === undefined ? undefined : JSON.stringify(body),
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(actor ? { Authorization: `Bearer ${actor.token}` } : {}),
      ...headers
    },
    signal: AbortSignal.timeout(10_000)
  });
  assert.equal(response.status, status, `${method} returned unexpected status`);
  return response.json();
}

async function waitUntilReady() {
  const end = Date.now() + 60_000;
  while (Date.now() < end) {
    const ready = await fetch(new URL('/health/ready', base), { signal: AbortSignal.timeout(3_000) }).catch(() => null);
    if (ready) {
      await ready.arrayBuffer();
      if (ready.ok) return;
    }
    await sleep(500);
  }
  throw new Error('API dependencies and worker did not become ready');
}

async function* frames(response) {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const value of response.body) {
    buffer += decoder.decode(value, { stream: true });
    let boundary;
    while ((boundary = buffer.indexOf('\n\n')) !== -1) {
      const text = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const data = text.split('\n').find((line) => line.startsWith('data: '));
      if (text.includes('event: tracking') && data) yield JSON.parse(data.slice(6));
      if (text.includes('event: heartbeat') && data === 'data: {}') yield { heartbeat: true };
    }
  }
}

await waitUntilReady();
const spec = await call('/openapi.json');
for (const [method, path] of [
  ['post', '/api/orders'], ['post', '/api/orders/{id}/status'], ['post', '/api/riders/{id}/location'],
  ['get', '/api/riders/{id}/offers'], ['post', '/api/riders/{id}/offers/{offerId}/accept'],
  ['get', '/api/orders/{id}'], ['get', '/api/orders/{id}/track'], ['post', '/api/eval/actors'],
  ['post', '/api/payments/webhook'], ['post', '/api/support/ask']
]) assert.ok(spec.paths[path]?.[method], `Missing ${method} ${path}`);
assert.ok(spec.paths['/api/orders'].post.responses['201']);
assert.ok(spec.paths['/api/orders'].post.parameters.some(({ name }) => name.toLowerCase() === 'idempotency-key'));
assert.ok(spec.paths['/api/payments/webhook'].post.parameters.some(({ name }) => name.toLowerCase() === 'x-signature'));
assert.ok(spec.paths['/api/orders/{id}/track'].get.responses['200'].content['text/event-stream']);
const docs = await fetch(new URL('/docs', base), { signal: AbortSignal.timeout(10_000) });
assert.ok(docs.ok);
await docs.arrayBuffer();
const actorEnvelope = await call('/api/eval/actors', {
  status: 201,
  body: { customers: 1, restaurants: 1, riders: 1, near: coordinates, rider_capacity: 2 }
});
assert.deepEqual(Object.keys(actorEnvelope).sort(), ['customers', 'restaurants', 'riders']);
const { customers: [customer], restaurants: [restaurant], riders: [rider] } = actorEnvelope;
for (const actor of [customer, restaurant]) assert.deepEqual(Object.keys(actor).sort(), ['id', 'token']);
assert.deepEqual(Object.keys(rider).sort(), ['capacity', 'id', 'token']);
assert.equal(rider.capacity, 2);
const riderPath = `/api/riders/${rider.id}`;
await call(`${riderPath}/location`, { actor: rider, body: coordinates });
const idempotency = { 'Idempotency-Key': randomUUID() };
const body = { restaurant_id: restaurant.id, total: 500, dropoff: { lat: 21.512, lng: 78.483 } };
const order = await call('/api/orders', { actor: customer, body, headers: idempotency, status: 201 });
assert.equal(order.status, 'PLACED');
assert.equal(order.total, 500);
assert.match(order.id, /^[a-f0-9-]{36}$/i);
assert.equal((await call('/api/orders', { actor: customer, body, headers: idempotency })).id, order.id);
const orderPath = `/api/orders/${order.id}`;
const change = (actor, state) => call(`${orderPath}/status`, { actor, body: { status: state } });
const raw = JSON.stringify({ id: randomUUID(), type: 'payment.succeeded', data: { order_id: order.id, amount: order.total } });
const time = Math.floor(Date.now() / 1_000);
const signature = createHmac('sha256', webhookSecret).update(`${time}.${raw}`).digest('hex');
const event = { body: raw, headers: { 'X-Signature': `t=${time},v1=${signature}` } };
assert.equal((await call('/api/payments/webhook', event)).duplicate, false);
assert.equal((await call('/api/payments/webhook', event)).duplicate, true);
await change(restaurant, 'ACCEPTED');
await change(restaurant, 'READY');

let offer;
const offerDeadline = Date.now() + 12_000;
while (!offer && Date.now() < offerDeadline) {
  const envelope = await call(`${riderPath}/offers`, { actor: rider });
  assert.deepEqual(Object.keys(envelope), ['offers']);
  offer = envelope.offers.find((entry) => entry.order_id === order.id);
  if (!offer) await sleep(100);
}
assert.ok(offer, 'Worker did not create a matching offer');
assert.deepEqual(Object.keys(offer).sort(), ['offer_id', 'order_id']);
await call(`${riderPath}/offers/${offer.offer_id}/accept`, { actor: rider, method: 'POST' });
const stream = await fetch(new URL(`${orderPath}/track`, base), {
  headers: { Authorization: `Bearer ${customer.token}` }, signal: AbortSignal.timeout(20_000)
});
assert.match(stream.headers.get('content-type') ?? '', /text\/event-stream/);
const updates = frames(stream);
async function nextMatching(predicate) {
  while (true) {
    const next = await updates.next();
    if (next.done) throw new Error('Tracking closed before the expected event');
    if (predicate(next.value)) return next.value;
  }
}
try {
  await nextMatching((value) => value.rider_id === rider.id);
  if (process.env.TOMATO_SMOKE_HEARTBEAT === '1') {
    await nextMatching((value) => value.heartbeat === true);
    console.log('SSE heartbeat received');
  }
  const start = performance.now();
  const moved = { lat: coordinates.lat + 0.008, lng: coordinates.lng };
  const delivered = nextMatching((value) => Math.abs((value.rider_location?.lat ?? 0) - moved.lat) < 0.000001)
    .then((value) => ({ value, at: performance.now() }));
  const target = await call(`${riderPath}/location`, { actor: rider, body: moved });
  const { value: movement, at } = await delivered;
  assert.equal(movement.rider_location.seen_at, target.seen_at);
  assert.ok(movement.eta_minutes > 0);
  console.log(`GPS request to matching SSE frame: ${Math.round(at - start)} ms`);
  await change(rider, 'PICKED_UP');
  await nextMatching((value) => value.status === 'PICKED_UP');
  await change(rider, 'DELIVERED');
  assert.equal((await nextMatching((value) => value.status === 'DELIVERED')).eta_minutes, 0);
} finally {
  await updates.return();
}
for (const question of ['Where is my order?', 'Why is my order late?']) {
  const support = await call('/api/support/ask', { actor: customer, body: { order_id: order.id, question } });
  assert.equal(support.status, 'DELIVERED');
  if (process.env.TOMATO_SMOKE_NATIVE_AI === '1') assert.equal(support.mode, 'llm_tools');
  console.log(`Support mode: ${support.mode}`);
}
console.log('Smoke passed: Swagger, paid delivery, retry, queued dispatch, SSE, and support.');
