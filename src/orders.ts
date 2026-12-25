import { Injectable } from '@nestjs/common';
import { Order, OrderStatus, Prisma, Role } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { ApiError, atomic, Database, dbNow, lockOrder, publishLater } from './common';
import { Principal } from './auth';
import { OrderInput, StatusInput } from './contracts';

export const pickup = (order: Pick<Order, 'pickupLat' | 'pickupLng'>) => ({ lat: order.pickupLat, lng: order.pickupLng });
export const dropoff = (order: Pick<Order, 'dropoffLat' | 'dropoffLng'>) => ({ lat: order.dropoffLat, lng: order.dropoffLng });

export function orderResponse(order: Order) {
  return {
    id: order.id,
    status: order.status,
    total: order.total,
    customer_id: order.customerId,
    restaurant_id: order.restaurantId,
    rider_id: order.riderId,
    payment_status: order.paidAt ? 'PAID' : 'PENDING',
    pickup: pickup(order),
    dropoff: dropoff(order),
    created_at: order.createdAt,
    promised_at: order.promisedAt
  };
}

export async function timeline(tx: Prisma.TransactionClient, order: Order, event: string, now: Date, actorId?: string) {
  await tx.orderEvent.create({ data: { orderId: order.id, status: order.status, event, createdAt: now, actorId } });
}

function verifyOwnership(order: Order | null, actor: Principal): asserts order is Order {
  const owns = order && ({
    customer: order.customerId === actor.sub,
    restaurant: order.restaurantId === actor.sub,
    rider: order.riderId === actor.sub,
    admin: true
  } satisfies Record<Role, boolean>)[actor.role];
  if (!owns) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Order not found');
}

const policy: Record<Exclude<StatusInput['status'], 'CANCELLED'>, { from: OrderStatus; roles: Role[] }> = {
  ACCEPTED: { from: OrderStatus.PLACED, roles: [Role.restaurant, Role.admin] },
  READY: { from: OrderStatus.ACCEPTED, roles: [Role.restaurant, Role.admin] },
  PICKED_UP: { from: OrderStatus.READY, roles: [Role.rider, Role.admin] },
  DELIVERED: { from: OrderStatus.PICKED_UP, roles: [Role.rider, Role.admin] }
};

const cancellations: Partial<Record<Role, OrderStatus[]>> = {
  customer: ['PLACED'],
  restaurant: ['PLACED', 'ACCEPTED'],
  admin: ['PLACED', 'ACCEPTED', 'READY']
};

@Injectable()
export class OrdersService {
  constructor(private readonly db: Database) {}

  async visible(id: string, actor: Principal) {
    const order = await this.db.order.findUnique({ where: { id } });
    verifyOwnership(order, actor);
    return order;
  }

  async create(actor: Principal, key: string | undefined, input: OrderInput) {
    if (!key || !/^[!-~]{1,128}$/.test(key)) throw new ApiError(400, 'INVALID_IDEMPOTENCY_KEY', 'Provide a 1–128 character Idempotency-Key');
    const restaurant = await this.db.actor.findFirst({ where: { id: input.restaurant_id, role: Role.restaurant } });
    if (!restaurant || restaurant.lat === null || restaurant.lng === null) {
      throw new ApiError(404, 'RESTAURANT_NOT_FOUND', 'Restaurant not found');
    }
    const from = input.pickup ?? { lat: restaurant.lat, lng: restaurant.lng };
    const to = input.dropoff ?? from;
    const requestHash = createHash('sha256').update(JSON.stringify([
      input.restaurant_id, input.total, from.lat, from.lng, to.lat, to.lng
    ])).digest('hex');

    return atomic(this.db, async (tx) => {
      const now = await dbNow(tx);
      const [created] = await tx.order.createManyAndReturn({
        skipDuplicates: true,
        data: {
          id: randomUUID(), customerId: actor.sub, restaurantId: input.restaurant_id, idempotencyKey: key,
          total: input.total, requestHash, pickupLat: from.lat, pickupLng: from.lng,
          dropoffLat: to.lat, dropoffLng: to.lng, createdAt: now, updatedAt: now,
          promisedAt: new Date(now.getTime() + 45 * 60_000)
        }
      });
      const order = created ?? await tx.order.findUniqueOrThrow({
        where: { customerId_idempotencyKey: { customerId: actor.sub, idempotencyKey: key } }
      });
      if (order.requestHash !== requestHash) throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'Key was used with different order details');
      if (created) await timeline(tx, order, 'STATUS_CHANGED', now, actor.sub);
      return { created: Boolean(created), order: orderResponse(order) };
    });
  }

  async setStatus(id: string, actor: Principal, status: StatusInput['status']) {
    return atomic(this.db, async (tx) => {
      const order = await lockOrder(tx, id);
      verifyOwnership(order, actor);
      const cancellation = status === 'CANCELLED';
      const allowed = cancellation ? cancellations[actor.role] !== undefined : policy[status].roles.includes(actor.role);
      if (!allowed) throw new ApiError(403, 'FORBIDDEN', 'Role cannot set this status');
      const valid = cancellation ? cancellations[actor.role]?.includes(order.status) : policy[status].from === order.status;
      if (!valid) throw new ApiError(409, 'INVALID_TRANSITION', `Cannot transition from ${order.status} to ${status}`);
      if (status === 'ACCEPTED' && !order.paidAt) throw new ApiError(409, 'PAYMENT_REQUIRED', 'Order must be paid');
      if (status === 'PICKED_UP' && !order.riderId) throw new ApiError(409, 'RIDER_REQUIRED', 'Pickup requires an accepted offer');
      const now = await dbNow(tx);
      const updated = await tx.order.update({
        where: { id },
        data: {
          status,
          updatedAt: now,
          readyAt: status === 'READY' ? now : undefined,
          finishedAt: status === 'DELIVERED' || cancellation ? now : undefined
        }
      });
      if (cancellation) {
        await tx.offer.updateMany({ where: { orderId: id, status: { in: ['PENDING', 'ACCEPTED'] } }, data: { status: 'CANCELLED' } });
      }
      await timeline(tx, updated, 'STATUS_CHANGED', now, actor.sub);
      if (status === 'READY') await publishLater(tx, id, 'DISPATCH', now);
      await publishLater(tx, id, 'TRACK', now);
      return orderResponse(updated);
    });
  }
}
