import { Outbox, Prisma } from '@prisma/client';
import { Database } from './common';
import { Coordinates } from './contracts';
import { LocationsService } from './locations';

export const zoneFor = ({ lat, lng }: Coordinates, width: number) =>
  `${Math.floor((lat + 90) / width)}:${Math.floor((lng + 180) / width)}`;

export function dispatchScore(ageSeconds: number, demand: number, slots: number, threshold = 1) {
  return ageSeconds + (slots > 0 ? Math.min(12, Math.max(0, demand / slots - threshold) * 3) : 0);
}

type WaitingOrder = { id: string; lat: number; lng: number; readyAt: Date };

export async function rankDueDispatch(db: Database, locations: LocationsService, events: Outbox[], width: number, batching: boolean, threshold = 1) {
  const ids = [...new Set(events.map(({ orderId }) => orderId))];
  const [online, waiting, current] = await Promise.all([
    locations.recent(),
    db.$queryRaw<WaitingOrder[]>`
      SELECT o.id, o."pickupLat" AS lat, o."pickupLng" AS lng, coalesce(o."readyAt", o."createdAt") AS "readyAt"
      FROM "Order" o
      WHERE o.status = 'READY' AND o."riderId" IS NULL AND o."paidAt" IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM "Offer" f WHERE f."orderId" = o.id AND f.status = 'PENDING' AND f."expiresAt" > statement_timestamp())
      ORDER BY o."readyAt", o.id LIMIT 512
    `,
    db.order.findMany({
      where: { id: { in: ids }, status: 'READY', riderId: null, paidAt: { not: null },
        offers: { none: { status: 'PENDING', expiresAt: { gt: new Date() } } } },
      select: { id: true, readyAt: true, createdAt: true, pickupLat: true, pickupLng: true }
    })
  ]);

  const demand = new Map<string, number>();
  const sampled = new Set(waiting.map(({ id }) => id));
  const supply = new Map<string, number>();
  const add = (map: Map<string, number>, zone: string, delta: number) => map.set(zone, (map.get(zone) ?? 0) + delta);
  for (const point of waiting) add(demand, zoneFor(point, width), 1);

  if (online.length) {
    const caps = await db.$queryRaw<{ id: string; free: number }[]>`
      SELECT a.id, greatest(0, least(a.capacity, ${batching ? 2 : 10}) -
        (SELECT count(*) FROM "Order" o WHERE o."riderId" = a.id AND o.status IN ('READY','PICKED_UP')) -
        (SELECT count(*) FROM "Offer" f WHERE f."riderId" = a.id AND f.status = 'PENDING' AND f."expiresAt" > statement_timestamp())
      )::int AS free
      FROM "Actor" a WHERE a.role = 'rider' AND a.id IN (${Prisma.join(online.map(({ id }) => Prisma.sql`${id}::uuid`))})
    `;
    const available = new Map(caps.map(({ id, free }) => [id, free]));
    for (const location of online) add(supply, zoneFor(location, width), available.get(location.id) ?? 0);
  }

  const now = Date.now();
  const scores = new Map(current.map((order) => {
    const zone = zoneFor({ lat: order.pickupLat, lng: order.pickupLng }, width);
    const at = (order.readyAt ?? order.createdAt).getTime();
    const orders = (demand.get(zone) ?? 0) + (sampled.has(order.id) ? 0 : 1);
    const free = supply.get(zone) ?? 0;
    const age = Math.max(0, (now - at) / 1_000);
    return [order.id, { at, score: dispatchScore(age, orders, free, threshold), boosted: free > 0 && orders / free > threshold }];
  }));
  const ranked = [...events].sort((a, b) => {
    const left = scores.get(a.orderId);
    const right = scores.get(b.orderId);
    return (right?.score ?? -1) - (left?.score ?? -1) || (left?.at ?? 0) - (right?.at ?? 0)
      || a.dueAt.getTime() - b.dueAt.getTime() || a.id.localeCompare(b.id);
  });
  return { ranked, boosted: events.filter((event) => scores.get(event.orderId)?.boosted).length };
}
