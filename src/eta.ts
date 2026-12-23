import { Order } from '@prisma/client';
import { Coordinates } from './contracts';
import { dropoff, pickup } from './orders';

const rad = Math.PI / 180;
const normalSpeedKmH = 20;
const roadMultiplier = 1.25;
const pickupMinutes = 2;

export function haversine(a: Coordinates, b: Coordinates) {
  const arc = Math.sin((b.lat - a.lat) * rad / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2;
  return 6_371.0088 * 2 * Math.asin(Math.sqrt(Math.min(1, arc)));
}

export function travelMinutes(km: number) {
  return km * roadMultiplier * 60 / normalSpeedKmH;
}

export function eta(order: Order, current: Coordinates | null, now = Date.now()) {
  if (order.status === 'DELIVERED') return 0;
  const minutes = (from: Coordinates, to: Coordinates) => travelMinutes(haversine(from, to));
  let estimate: number;
  switch (order.status) {
    case 'ACCEPTED': {
      const remainingPreparation = Math.max(0, 15 - (now - order.updatedAt.getTime()) / 60_000);
      estimate = remainingPreparation + 5 + pickupMinutes + minutes(pickup(order), dropoff(order));
      break;
    }
    case 'READY':
      if (!current) return null;
      estimate = minutes(current, pickup(order)) + pickupMinutes + minutes(pickup(order), dropoff(order));
      break;
    case 'PICKED_UP':
      if (!current) return null;
      estimate = minutes(current, dropoff(order));
      break;
    default:
      return null;
  }
  return Math.min(180, Math.max(1, Math.ceil(estimate)));
}
