import { Order } from '@prisma/client';
import { createHmac } from 'node:crypto';
import { eta, haversine } from '../src/eta';
import { verifySignature } from '../src/payments';

describe('signed raw webhook', () => {
  const secret = 'a-local-fixture';
  const raw = Buffer.from('{"id":"local-event"}');
  const sign = (time: number) => `t=${time},v1=${createHmac('sha256', secret).update(`${time}.`).update(raw).digest('hex')}`;

  it('authenticates exact bytes within the configured time window', () => {
    const now = Math.floor(Date.now() / 1_000);
    expect(() => verifySignature(raw, sign(now), secret, 300)).not.toThrow();
    expect(() => verifySignature(Buffer.concat([raw, Buffer.from(' ')]), sign(now), secret, 300)).toThrow();
    expect(() => verifySignature(raw, sign(now - 301), secret, 300)).toThrow();
    expect(() => verifySignature(raw, sign(now), 'wrong', 300)).toThrow();
  });
});

describe('ETA', () => {
  const from = { lat: 17.385, lng: 78.4867 };
  const order = {
    status: 'READY', pickupLat: from.lat, pickupLng: from.lng, dropoffLat: from.lat, dropoffLng: from.lng + 0.02
  } as Order;
  it('uses geodesic distance and returns unknown without fresh rider position', () => {
    expect(haversine(from, from)).toBe(0);
    expect(haversine(from, { ...from, lat: from.lat + 0.01 })).toBeCloseTo(1.112, 2);
    expect(eta(order, null)).toBeNull();
    expect(eta(order, { ...from, lng: from.lng - 0.03 })).toBeGreaterThan(eta(order, from)!);
    expect(eta({ ...order, status: 'DELIVERED' }, null)).toBe(0);
  });
});
