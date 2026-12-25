import { CanActivate, createParamDecorator, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { Request } from 'express';
import { randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { ApiError, Cache, Database, settings } from './common';
import { ActorsInput } from './contracts';

export interface Principal {
  sub: string;
  role: Role;
  exp: number;
}

export const Public = () => SetMetadata('public', true);
export const Roles = (...roles: Role[]) => SetMetadata('roles', roles);
export const Limit = (name: string, limit: number) => SetMetadata('limit', { name, limit });
export const Identity = createParamDecorator((_, context: ExecutionContext): Principal =>
  context.switchToHttp().getRequest<Request & { principal: Principal }>().principal
);

const rateScript = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], 60) end
return {count, redis.call('TTL', KEYS[1])}
`;

const evaluatorBudget = `
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
local amount = tonumber(ARGV[1])
if current + amount > tonumber(ARGV[2]) then
  return {0, redis.call('TTL', KEYS[1])}
end
if redis.call('INCRBY', KEYS[1], amount) == amount then
  redis.call('EXPIRE', KEYS[1], 86400)
end
return {1, 0}
`;

function routeLimit(name: string, fallback: number) {
  const variable = `RATE_${name.toUpperCase().replaceAll('-', '_')}_PER_MINUTE`;
  const value = Number(process.env[variable] ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > 100_000) {
    throw new ApiError(503, 'RATE_LIMIT_UNAVAILABLE', 'Rate limit is misconfigured');
  }
  return value;
}

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, private readonly reflector: Reflector, private readonly cache: Cache) {}

  async canActivate(context: ExecutionContext) {
    const handler = context.getHandler();
    const request = context.switchToHttp().getRequest<Request & { principal?: Principal }>();
    if (!this.reflector.get<boolean>('public', handler)) {
      const token = /^Bearer ([^\s]+)$/i.exec(request.headers.authorization ?? '')?.[1];
      if (!token) throw new ApiError(401, 'UNAUTHORIZED', 'A bearer token is required');
      try {
        const principal = await this.jwt.verifyAsync<Principal>(token);
        if (!Object.values(Role).includes(principal.role) || typeof principal.sub !== 'string' || !Number.isInteger(principal.exp)
          || (principal.role === 'admin' ? principal.sub !== 'admin' : !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(principal.sub))) {
          throw new Error('Missing JWT claims');
        }
        request.principal = principal;
      } catch {
        throw new ApiError(401, 'UNAUTHORIZED', 'Invalid or expired bearer token');
      }
      const allowed = this.reflector.get<Role[]>('roles', handler);
      if (allowed && !allowed.includes(request.principal.role)) throw new ApiError(403, 'FORBIDDEN', 'Role is not permitted');
    }

    const limit = this.reflector.get<{ name: string; limit: number }>('limit', handler);
    if (limit) {
      if (limit.name === 'eval' && !settings().evalEnabled) throw new ApiError(404, 'NOT_FOUND', 'Route not enabled');
      let rate: [number, number];
      try {
        const key = `tomato:rate:${limit.name}:${request.principal?.sub ?? request.ip}`;
        rate = await this.cache.eval(rateScript, 1, key) as [number, number];
      } catch {
        throw new ApiError(503, 'RATE_LIMIT_UNAVAILABLE', 'Retry in one second', 1);
      }
      if (rate[0] > routeLimit(limit.name, limit.limit)) {
        throw new ApiError(429, 'RATE_LIMITED', 'Too many requests', Math.max(1, rate[1]));
      }
    }
    return true;
  }
}

@Injectable()
export class ActorsService {
  constructor(private readonly db: Database, private readonly jwt: JwtService, private readonly cache: Cache) {}

  async createForEvaluation(input: ActorsInput) {
    const amount = input.riders + input.restaurants + input.customers;
    if (amount === 0) return this.create(input);
    const limit = Number(process.env.EVAL_ACTORS_PER_DAY ?? 30_000);
    if (!Number.isInteger(limit) || limit < 3_000 || limit > 1_000_000) {
      throw new ApiError(503, 'RATE_LIMIT_UNAVAILABLE', 'Evaluation actor budget is misconfigured');
    }
    let allowed: number;
    let ttl: number;
    try {
      [allowed, ttl] = await this.cache.eval(evaluatorBudget, 1, 'tomato:eval:actor-budget', amount, limit) as [number, number];
    } catch {
      throw new ApiError(503, 'RATE_LIMIT_UNAVAILABLE', 'Retry in one second', 1);
    }
    if (!allowed) throw new ApiError(429, 'RATE_LIMITED', 'Evaluation actor budget exhausted', Math.max(1, ttl));
    return this.create(input);
  }

  async create(input: ActorsInput) {
    const riders = Array.from({ length: input.riders }, () => ({ id: randomUUID(), role: Role.rider, capacity: input.rider_capacity }));
    const restaurants = Array.from({ length: input.restaurants }, () => ({ id: randomUUID(), role: Role.restaurant, ...input.near }));
    const customers = Array.from({ length: input.customers }, () => ({ id: randomUUID(), role: Role.customer }));
    await this.db.actor.createMany({ data: [...riders, ...restaurants, ...customers] });

    const tokens = <T extends { id: string; role: Role; capacity?: number }>(actors: T[]) =>
      actors.map(({ id, role, capacity }) => ({ id, token: this.jwt.sign({ sub: id, role }), capacity }));
    return { riders: tokens(riders), restaurants: tokens(restaurants), customers: tokens(customers) };
  }

  async adminLogin(password: string) {
    const [salt, hash] = settings().adminPasswordHash.split('.');
    if (!salt || !hash || !/^[a-f0-9]{32}$/.test(salt) || !/^[a-f0-9]{128}$/.test(hash)) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Invalid credentials');
    }
    const digest = await promisify(scrypt)(password, Buffer.from(salt, 'hex'), 64) as Buffer;
    if (!timingSafeEqual(Buffer.from(hash, 'hex'), digest)) throw new ApiError(401, 'UNAUTHORIZED', 'Invalid credentials');
    return { id: 'admin', token: this.jwt.sign({ sub: 'admin', role: Role.admin }) };
  }
}

export function ownRider(principal: Principal, id: string) {
  if (principal.sub !== id) throw new ApiError(403, 'FORBIDDEN', 'Rider token does not match this resource');
}
