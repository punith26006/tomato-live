import { Cache, log } from './common';

export const dispatchQueue = 'tomato-dispatch';
export const heartbeatKey = 'tomato:worker:heartbeat';
export const countersKey = 'tomato:operations:counters';
export const workerStaleMs = 15_000;
export const counterNames = ['relay_polls', 'dispatch_attempts', 'assignments', 'expired_offers',
  'dispatch_failures', 'payment_failures', 'ai_failures', 'surge_ranked_jobs', 'surge_boosted_jobs'] as const;
type Counter = typeof counterNames[number];

export function count(cache: Cache, name: Counter, amount = 1) {
  // Telemetry must never determine the outcome of a committed business operation.
  if (amount) void cache.hincrby(countersKey, name, amount).catch(() => log.debug({ name }, 'Counter unavailable'));
}
