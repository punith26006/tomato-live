import { Order } from '@prisma/client';
import { dispatchOptions } from './common';
import { Coordinates } from './contracts';
import { haversine, travelMinutes } from './eta';
import { dropoff, pickup } from './orders';

export type RouteOrder = Pick<Order, 'id' | 'status' | 'pickupLat' | 'pickupLng' | 'dropoffLat' | 'dropoffLng' | 'readyAt' | 'promisedAt'>;
type Stop = { kind: 'pickup' | 'dropoff'; order: RouteOrder; point: Coordinates };
type Limits = ReturnType<typeof dispatchOptions>['batch'];

function stops(order: RouteOrder): Stop[] {
  const delivery: Stop = { kind: 'dropoff', order, point: dropoff(order) };
  return order.status === 'PICKED_UP' ? [delivery] : [{ kind: 'pickup', order, point: pickup(order) }, delivery];
}

function* interleave(first: Stop[], second: Stop[]): Generator<Stop[]> {
  if (!first.length || !second.length) {
    yield [...first, ...second];
    return;
  }
  for (const rest of interleave(first.slice(1), second)) yield [first[0], ...rest];
  for (const rest of interleave(first, second.slice(1))) yield [second[0], ...rest];
}

function measure(origin: Coordinates, route: Stop[]) {
  let km = 0;
  let minutes = 0;
  let previous = origin;
  const delivery = new Map<string, number>();
  for (const stop of route) {
    const leg = haversine(previous, stop.point);
    km += leg;
    minutes += travelMinutes(leg);
    if (stop.kind === 'pickup') minutes += 2;
    else delivery.set(stop.order.id, minutes);
    previous = stop.point;
  }
  return { km, delivery };
}

export function planBatch(origin: Coordinates, current: RouteOrder, incoming: RouteOrder, now: Date, limits: Limits) {
  if (current.status !== 'PICKED_UP' && haversine(pickup(current), pickup(incoming)) > limits.maxPickupKm) return;
  const first = stops(current);
  const second = stops(incoming);
  const solo = [measure(origin, first), measure(origin, second)];
  const pair = [current, incoming];
  const separateKm = solo[0].km + solo[1].km;
  let best: { companionOrderId: string; stops: { orderId: string; kind: Stop['kind'] }[];
    distanceKm: number; savedKm: number; detourKm: number; extraMinutes: number } | undefined;
  for (const route of interleave(first, second)) {
    const result = measure(origin, route);
    const savedKm = separateKm - result.km;
    const detourKm = Math.max(0, result.km - Math.max(solo[0].km, solo[1].km));
    if (savedKm <= 0.000001 || detourKm > limits.maxDetourKm) continue;

    const delays = pair.map((order, i) => {
      const combined = result.delivery.get(order.id)!;
      const direct = solo[i].delivery.get(order.id)!;
      const wait = now.getTime() - (order.readyAt?.getTime() ?? now.getTime());
      const allowance = Math.min(limits.maxDelayMinutes, wait >= 60_000 ? 2 : Infinity);
      const promise = (order.promisedAt.getTime() - now.getTime()) / 60_000;
      const delay = Math.max(0, combined - direct);
      return delay <= allowance && !(direct <= promise && combined > promise) ? delay : Infinity;
    });
    const extraMinutes = Math.max(...delays);
    if (!Number.isFinite(extraMinutes)) continue;
    if (!best || result.km < best.distanceKm || (result.km === best.distanceKm && extraMinutes < best.extraMinutes)) {
      best = { companionOrderId: current.id, stops: route.map(({ order, kind }) => ({ orderId: order.id, kind })),
        distanceKm: result.km, savedKm, detourKm, extraMinutes };
    }
  }
  return best;
}
