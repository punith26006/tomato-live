import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OrderStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsDefined, IsIn, IsInt, IsNumber, IsObject, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';

export class Coordinates {
  @ApiProperty({ example: 17.385, minimum: -85.05112878, maximum: 85.05112878 })
  @IsNumber() @Min(-85.05112878) @Max(85.05112878)
  lat!: number;

  @ApiProperty({ example: 78.4867, minimum: -180, maximum: 180 })
  @IsNumber() @Min(-180) @Max(180)
  lng!: number;
}

export class LocationInput extends Coordinates {
  @ApiPropertyOptional({ description: 'GPS reading time in Unix milliseconds' })
  @ValidateIf((_, value) => value !== undefined) @IsInt() @Min(0) @Max(Number.MAX_SAFE_INTEGER)
  timestamp?: number;
}

export class ActorsInput {
  @ApiProperty({ minimum: 0, maximum: 1_000 })
  @IsInt() @Min(0) @Max(1_000)
  riders!: number;

  @ApiProperty({ minimum: 0, maximum: 1_000 })
  @IsInt() @Min(0) @Max(1_000)
  restaurants!: number;

  @ApiProperty({ minimum: 0, maximum: 1_000 })
  @IsInt() @Min(0) @Max(1_000)
  customers!: number;

  @ApiProperty({ type: Coordinates })
  @IsDefined() @IsObject() @ValidateNested() @Type(() => Coordinates)
  near!: Coordinates;

  @ApiProperty({ minimum: 1, maximum: 10, example: 2 })
  @IsInt() @Min(1) @Max(10)
  rider_capacity!: number;
}

export class OrderInput {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  restaurant_id!: string;

  @ApiProperty({ example: 500, description: 'Integer minor currency units' })
  @IsInt() @Min(1) @Max(100_000_000)
  total!: number;

  @ApiPropertyOptional({ type: Coordinates, description: 'Defaults to the restaurant coordinates' })
  @ValidateIf((_, value) => value !== undefined) @IsObject() @ValidateNested() @Type(() => Coordinates)
  pickup?: Coordinates;

  @ApiPropertyOptional({ type: Coordinates, description: 'Defaults to the pickup coordinates' })
  @ValidateIf((_, value) => value !== undefined) @IsObject() @ValidateNested() @Type(() => Coordinates)
  dropoff?: Coordinates;
}

export class StatusInput {
  @ApiProperty({ enum: ['ACCEPTED', 'READY', 'PICKED_UP', 'DELIVERED', 'CANCELLED'] })
  @IsIn(['ACCEPTED', 'READY', 'PICKED_UP', 'DELIVERED', 'CANCELLED'])
  status!: Exclude<OrderStatus, 'PLACED'>;
}

class PaymentData {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  order_id!: string;

  @ApiProperty({ example: 500 })
  @IsInt() @Min(1) @Max(100_000_000)
  amount!: number;
}

export class PaymentInput {
  @ApiProperty({ example: 'evt_123' })
  @IsString() @MinLength(1) @MaxLength(128)
  id!: string;

  @ApiProperty({ enum: ['payment.succeeded'] })
  @IsIn(['payment.succeeded'])
  type!: 'payment.succeeded';

  @ApiProperty({ type: PaymentData })
  @IsDefined() @IsObject() @ValidateNested() @Type(() => PaymentData)
  data!: PaymentData;
}

export class AdminInput {
  @ApiProperty()
  @IsString() @MinLength(16) @MaxLength(256)
  password!: string;
}

export class SupportInput {
  @ApiPropertyOptional({ format: 'uuid', description: 'Defaults to the customer’s latest order' })
  @ValidateIf((_, value) => value !== undefined) @IsUUID('4')
  order_id?: string;

  @ApiProperty({ example: 'Where is my order?' })
  @IsString() @MinLength(2) @MaxLength(1_000)
  question!: string;
}

export class OrderResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: OrderStatus })
  status!: OrderStatus;

  @ApiProperty({ example: 500 })
  total!: number;

  @ApiProperty({ format: 'uuid' })
  customer_id!: string;
  @ApiProperty({ format: 'uuid' })
  restaurant_id!: string;
  @ApiProperty({ type: 'string', format: 'uuid', nullable: true })
  rider_id!: string | null;
  @ApiProperty({ enum: ['PENDING', 'PAID'] })
  payment_status!: string;
  @ApiProperty({ type: Coordinates })
  pickup!: Coordinates;
  @ApiProperty({ type: Coordinates })
  dropoff!: Coordinates;
  @ApiProperty({ format: 'date-time' })
  created_at!: string;
  @ApiProperty({ format: 'date-time' })
  promised_at!: string;
}
