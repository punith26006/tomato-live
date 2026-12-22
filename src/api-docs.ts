import { ApiProperty } from '@nestjs/swagger';
import { OrderStatus } from '@prisma/client';

export class PointResponse {
  @ApiProperty({ example: 17.385 })
  lat!: number;
  @ApiProperty({ example: 78.4867 })
  lng!: number;
}

export class RiderLocationResponse extends PointResponse {
  @ApiProperty({ format: 'uuid' })
  rider_id!: string;
  @ApiProperty({ format: 'date-time' })
  seen_at!: string;
  @ApiProperty({ example: true })
  online!: boolean;
}

export class OfferResponse {
  @ApiProperty({ format: 'uuid' })
  offer_id!: string;
  @ApiProperty({ format: 'uuid' })
  order_id!: string;
}

export class OffersResponse {
  @ApiProperty({ type: [OfferResponse] })
  offers!: OfferResponse[];
}

export class ActorResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ description: 'Bearer JWT for this actor' })
  token!: string;
}

export class RiderActorResponse extends ActorResponse {
  @ApiProperty({ example: 2 })
  capacity!: number;
}

export class ActorsResponse {
  @ApiProperty({ type: [RiderActorResponse] })
  riders!: RiderActorResponse[];
  @ApiProperty({ type: [ActorResponse] })
  restaurants!: ActorResponse[];
  @ApiProperty({ type: [ActorResponse] })
  customers!: ActorResponse[];
}

export class PaymentReceipt {
  @ApiProperty({ example: true })
  received!: boolean;
  @ApiProperty({ example: false })
  duplicate!: boolean;
}

export class SupportReply {
  @ApiProperty({ format: 'uuid' })
  order_id!: string;
  @ApiProperty({ example: 'DELIVERED' })
  status!: string;
  @ApiProperty({ example: 'Your order was delivered.' })
  answer!: string;
  @ApiProperty({ type: 'integer', nullable: true, example: 0 })
  eta_minutes!: number | null;
  @ApiProperty({ example: 'UNKNOWN' })
  delay_reason!: string;
  @ApiProperty({ enum: ['llm_tools', 'grounded_fallback'] })
  mode!: string;
  @ApiProperty({ type: 'object', additionalProperties: true })
  facts!: Record<string, unknown>;
}

export const errorSchema = {
  type: 'object',
  required: ['error'],
  properties: {
    error: {
      type: 'object',
      required: ['code', 'message', 'request_id'],
      properties: {
        code: { type: 'string', example: 'INVALID_INPUT' },
        message: { type: 'string', example: 'Request validation failed' },
        request_id: { type: 'string', format: 'uuid' }
      }
    }
  }
};

export const trackingStream = {
  type: 'string',
  description: 'SSE frames. The tracking event contains this JSON object; the heartbeat event contains {}.',
  example: 'id: connection-1\nevent: tracking\ndata: {"order_id":"31f504da-62a6-4ebf-8664-3952a68704d0","status":"READY","rider_id":null,"rider_location":null,"rider_online":null,"eta_minutes":null,"updated_at":"2026-12-22T04:00:00.000Z"}\n\n'
};

export const trackingEvents = {
  tracking: {
    type: 'object',
    required: ['order_id', 'status', 'rider_id', 'rider_location', 'rider_online', 'eta_minutes', 'updated_at'],
    properties: {
      order_id: { type: 'string', format: 'uuid' },
      status: { type: 'string', enum: Object.values(OrderStatus) },
      rider_id: { type: 'string', format: 'uuid', nullable: true },
      rider_location: {
        type: 'object',
        nullable: true,
        required: ['lat', 'lng', 'seen_at'],
        properties: {
          lat: { type: 'number' },
          lng: { type: 'number' },
          seen_at: { type: 'string', format: 'date-time' }
        }
      },
      rider_online: { type: 'boolean', nullable: true },
      eta_minutes: { type: 'integer', minimum: 0, nullable: true },
      updated_at: { type: 'string', format: 'date-time' }
    }
  },
  heartbeat: { type: 'object', additionalProperties: false }
};
