import { Injectable } from '@nestjs/common';
import { Cache, riderTopic, settings } from './common';
import { Coordinates } from './contracts';

export const onlineMs = 60_000;
const geo = 'tomato:riders:geo';
const online = 'tomato:riders:seen';
const locationKey = (id: string) => `tomato:riders:location:${id}`;

export interface Location extends Coordinates {
  seen_at: number;
}

const storePing = `
local now = redis.call('TIME')
local ms = tonumber(now[1]) * 1000 + math.floor(tonumber(now[2]) / 1000)
local payload = cjson.encode({lat = tonumber(ARGV[2]), lng = tonumber(ARGV[3]), seen_at = ms})
redis.call('SET', KEYS[1], payload, 'PX', ARGV[4])
redis.call('GEOADD', KEYS[2], ARGV[3], ARGV[2], ARGV[1])
redis.call('ZADD', KEYS[3], ms, ARGV[1])
redis.call('PUBLISH', KEYS[4], ARGV[1])
return payload
`;

const removeStale = `
local now = redis.call('TIME')
local cutoff = tonumber(now[1]) * 1000 + math.floor(tonumber(now[2]) / 1000) - tonumber(ARGV[1])
local stale = redis.call('ZRANGEBYSCORE', KEYS[2], '-inf', cutoff, 'LIMIT', 0, 256)
if #stale > 0 then
  redis.call('ZREM', KEYS[1], unpack(stale))
  redis.call('ZREM', KEYS[2], unpack(stale))
end
`;

@Injectable()
export class LocationsService {
  constructor(private readonly cache: Cache) {}

  async ping(id: string, point: Coordinates) {
    const payload = await this.cache.eval(storePing, 4, locationKey(id), geo, online, riderTopic,
      id, point.lat, point.lng, onlineMs);
    const location = JSON.parse(String(payload)) as Location;
    return { rider_id: id, lat: location.lat, lng: location.lng, seen_at: new Date(location.seen_at), online: true };
  }

  async get(id: string): Promise<Location | null> {
    const value = await this.cache.get(locationKey(id));
    return value ? JSON.parse(value) as Location : null;
  }

  async nearest(point: Coordinates) {
    await this.cache.eval(removeStale, 2, geo, online, onlineMs);
    const ids = await this.cache.call('GEOSEARCH', geo, 'FROMLONLAT', point.lng, point.lat,
      'BYRADIUS', settings().radiusKm, 'km', 'ASC') as string[];
    if (ids.length === 0) return [];
    const locations = await this.cache.mget(ids.map(locationKey));
    return ids.flatMap((id, index) => {
      const value = locations[index];
      return value ? [{ id, ...JSON.parse(value) as Location }] : [];
    });
  }
}
