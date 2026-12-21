import { CanActivate, ExecutionContext, Injectable, RawBodyRequest } from '@nestjs/common';
import { Request } from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { ApiError, atomic, Database, dbNow, lockOrder, publishLater, settings } from './common';
import { PaymentInput } from './contracts';
import { timeline } from './orders';

export function verifySignature(raw: Buffer | undefined, header: string | undefined, secret: string, tolerance: number) {
  const match = /^t=(\d{1,12}),\s*v1=([a-f0-9]{64})$/i.exec(header ?? '');
  if (!raw || !match || Math.abs(Date.now() / 1_000 - Number(match[1])) > tolerance) {
    throw new ApiError(401, 'INVALID_SIGNATURE', 'Missing or stale webhook signature');
  }
  const expected = createHmac('sha256', secret).update(`${match[1]}.`).update(raw).digest();
  if (!timingSafeEqual(expected, Buffer.from(match[2], 'hex'))) {
    throw new ApiError(401, 'INVALID_SIGNATURE', 'Invalid webhook signature');
  }
}

@Injectable()
export class PaymentSignature implements CanActivate {
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<RawBodyRequest<Request>>();
    const { webhookSecret, webhookTolerance } = settings();
    verifySignature(request.rawBody, request.get('x-signature'), webhookSecret, webhookTolerance);
    return true;
  }
}

@Injectable()
export class PaymentsService {
  constructor(private readonly db: Database) {}

  async succeeded(event: PaymentInput) {
    return atomic(this.db, async (tx) => {
      const { order_id: id, amount } = event.data;
      const order = await lockOrder(tx, id);
      const prior = await tx.paymentEvent.findUnique({ where: { id: event.id } });
      if (prior) {
        if (prior.orderId !== id || prior.amount !== amount) throw new ApiError(409, 'PAYMENT_EVENT_CONFLICT', 'Event already used');
        return { received: true, duplicate: true };
      }
      if (order.total !== amount) throw new ApiError(409, 'PAYMENT_AMOUNT_MISMATCH', 'Payment must match the order total');
      if (order.status === 'CANCELLED') throw new ApiError(409, 'ORDER_CANCELLED', 'Cannot pay a cancelled order');
      const now = await dbNow(tx);
      const { count } = await tx.paymentEvent.createMany({
        skipDuplicates: true,
        data: { id: event.id, orderId: id, amount, createdAt: now, applied: order.paidAt === null }
      });
      if (!count) throw new ApiError(409, 'PAYMENT_EVENT_CONFLICT', 'Event already used for another order');
      if (!order.paidAt) {
        const updated = await tx.order.update({ where: { id }, data: { paidAt: now, updatedAt: now } });
        await timeline(tx, updated, 'PAYMENT_SUCCEEDED', now);
        await publishLater(tx, id, 'TRACK', now);
      }
      return { received: true, duplicate: order.paidAt !== null };
    });
  }
}
