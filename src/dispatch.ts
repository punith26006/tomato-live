import { Injectable } from '@nestjs/common';
import { Outbox, Prisma } from '@prisma/client';
import { ApiError, atomic, Cache, Database, dbNow, lockOrder, lockRider, publishLater } from './common';
import { LocationsService, onlineMs } from './locations';
import { orderResponse, pickup, timeline } from './orders';
import { count } from './operations';

const offerMs = 30_000;
const newDue = (now: Date, ms: number) => new Date(now.getTime() + ms);

async function load(tx: Prisma.TransactionClient, riderId: string, now: Date) {
  const [row] = await tx.$queryRaw<{ assigned: number; reserved: number }[]>`
    SELECT
      (SELECT count(*)::int FROM "Order" WHERE "riderId" = ${riderId}::uuid AND status IN ('READY', 'PICKED_UP')) AS assigned,
      (SELECT count(*)::int FROM "Offer" WHERE "riderId" = ${riderId}::uuid AND status = 'PENDING' AND "expiresAt" > ${now}) AS reserved
  `;
  return row;
}

@Injectable()
export class DispatchService {
  constructor(private readonly db: Database, private readonly locations: LocationsService, private readonly cache: Cache) {}

  async list(riderId: string) {
    const offers = await this.db.$queryRaw<{ offer_id: string; order_id: string }[]>`
      SELECT id AS offer_id, "orderId" AS order_id FROM "Offer"
      WHERE "riderId" = ${riderId}::uuid AND status = 'PENDING' AND "expiresAt" > clock_timestamp()
      ORDER BY "expiresAt", id
    `;
    return { offers };
  }

  async accept(riderId: string, offerId: string) {
    const linked = await this.db.offer.findFirst({ where: { id: offerId, riderId }, select: { orderId: true } });
    if (!linked) throw new ApiError(404, 'OFFER_NOT_FOUND', 'Offer not found');
    const result = await atomic(this.db, async (tx) => {
      const order = await lockOrder(tx, linked.orderId);
      const capacity = await lockRider(tx, riderId);
      const [offer] = await tx.$queryRaw<{ status: string; expiresAt: Date }[]>`
        SELECT status, "expiresAt" FROM "Offer" WHERE id = ${offerId}::uuid AND "riderId" = ${riderId}::uuid FOR UPDATE
      `;
      if (offer.status === 'ACCEPTED' && order.riderId === riderId) return { order, assigned: false };
      const now = await dbNow(tx);
      if (offer.status === 'EXPIRED' || (offer.status === 'PENDING' && offer.expiresAt <= now)) {
        throw new ApiError(409, 'OFFER_EXPIRED', 'Offer acceptance window has elapsed');
      }
      if (offer.status !== 'PENDING' || order.status !== 'READY' || order.riderId) {
        throw new ApiError(409, 'OFFER_UNAVAILABLE', 'Offer is no longer available');
      }
      const { assigned } = await load(tx, riderId, now);
      if (assigned >= capacity) throw new ApiError(409, 'RIDER_AT_CAPACITY', 'Rider is at capacity');
      const location = await this.locations.get(riderId);
      const commitTime = await dbNow(tx);
      if (offer.expiresAt <= commitTime) throw new ApiError(409, 'OFFER_EXPIRED', 'Offer acceptance window has elapsed');
      if (!location || commitTime.getTime() - location.seen_at >= onlineMs) {
        throw new ApiError(409, 'RIDER_OFFLINE', 'Send a fresh location before accepting');
      }

      await tx.offer.update({ where: { id: offerId }, data: { status: 'ACCEPTED' } });
      const updated = await tx.order.update({
        where: { id: order.id },
        data: { riderId, assignedAt: commitTime, updatedAt: commitTime }
      });
      await timeline(tx, updated, 'RIDER_ASSIGNED', commitTime, riderId);
      await publishLater(tx, order.id, 'TRACK', commitTime);
      return { order: updated, assigned: true };
    });
    if (result.assigned) count(this.cache, 'assignments');
    return orderResponse(result.order);
  }

  async process(event: Outbox) {
    const before = await this.db.order.findUniqueOrThrow({ where: { id: event.orderId } });
    const nearby = before.status === 'READY' && !before.riderId ? await this.locations.nearest(pickup(before)) : [];
    return atomic(this.db, async (tx) => {
      const order = await lockOrder(tx, event.orderId);
      const claimed = await tx.outbox.updateMany({
        where: { id: event.id, processedAt: null },
        data: { processedAt: await dbNow(tx) }
      });
      if (!claimed.count || order.status !== 'READY' || order.riderId) return 0;

      const now = await dbNow(tx);
      const pending = await tx.offer.findFirst({
        where: { orderId: order.id, status: 'PENDING', expiresAt: { gt: now } }
      });
      if (pending) {
        await publishLater(tx, order.id, 'DISPATCH', pending.expiresAt);
        return 0;
      }

      const expire = () => tx.offer.updateMany({
        where: { orderId: order.id, status: 'PENDING', expiresAt: { lte: now } },
        data: { status: 'EXPIRED' }
      });
      let expired: number | undefined;
      let due = newDue(now, 800 + Math.floor(Math.random() * 400));
      if (nearby.length) {
        const [candidate] = await tx.$queryRaw<{ id: string }[]>`
          SELECT actor.id
          FROM unnest(ARRAY[${Prisma.join(nearby.map(({ id }) => Prisma.sql`${id}::uuid`))}]::uuid[])
            WITH ORDINALITY AS ranked(id, distance_rank)
          JOIN "Actor" AS actor ON actor.id = ranked.id AND actor.role = 'rider'
          LEFT JOIN LATERAL (
            SELECT max("createdAt") AS last FROM "Offer" WHERE "orderId" = ${order.id}::uuid AND "riderId" = actor.id
          ) AS history ON true
          WHERE (history.last IS NULL OR history.last <= ${newDue(now, -60_000)})
            AND actor.capacity >
              (SELECT count(*) FROM "Order" WHERE "riderId" = actor.id AND status IN ('READY', 'PICKED_UP'))
              + (SELECT count(*) FROM "Offer" WHERE "riderId" = actor.id AND status = 'PENDING' AND "expiresAt" > ${now})
          ORDER BY (history.last IS NOT NULL), ranked.distance_rank
          LIMIT 1
        `;
        if (candidate) {
          const capacity = await lockRider(tx, candidate.id);
          expired = (await expire()).count;
          const checkedAt = await dbNow(tx);
          const selected = nearby.find(({ id }) => id === candidate.id)!;
          const { assigned, reserved } = await load(tx, candidate.id, checkedAt);
          if (assigned + reserved < capacity && checkedAt.getTime() - selected.seen_at < onlineMs) {
            due = newDue(checkedAt, offerMs);
            await tx.offer.create({
              data: { orderId: order.id, riderId: candidate.id, createdAt: checkedAt, expiresAt: due }
            });
            await timeline(tx, order, 'OFFER_CREATED', checkedAt, candidate.id);
          } else {
            due = newDue(checkedAt, 150);
          }
        }
      }
      expired ??= (await expire()).count;
      await publishLater(tx, order.id, 'DISPATCH', due);
      return expired;
    });
  }
}
