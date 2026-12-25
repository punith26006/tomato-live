# API contracts

Public evaluator origin is [https://15.252.32.182](https://15.252.32.182). The interactive contract is [Swagger](https://15.252.32.182/docs). The documented actor envelope uses the public sandbox hook and returns role-scoped tokens. The hook can return HTTP 429 with `Retry-After` when the IP request window or the shared actor budget is exhausted. A Redis limiter error returns HTTP 503. Use the organizer-provided sandbox webhook fixture from the official brief.

The [smoke client](scripts/smoke.mjs) exercises these contracts, checks error envelopes and verifies a reconnect snapshot. Its optional overdue-order check requires private database access and modifies only its own synthetic fixture. The [live record](LIVE_VERIFICATION.md) tracks public verification.

All JSON requests use `Content-Type: application/json`. Identifiers in paths and order bodies are UUIDs. Set `Authorization: Bearer TOKEN` for authenticated endpoints. Coordinates are decimal degrees with latitude from −85.05112878 through +85.05112878, Redis GEO's supported range, and longitude from −180 through +180. Amounts are positive integer minor currency units. Time fields in API responses are UTC ISO-8601.

| Method and path | Auth | Request and success |
| --- | --- | --- |
| `POST /api/eval/actors` | Public when enabled | `{riders, restaurants, customers, near:{lat,lng}, rider_capacity}`. Counts are 0–1000 per role, capacity 1–10. Returns 201 and `{riders:[{id,token,capacity}],restaurants:[{id,token}],customers:[{id,token}]}`. The rider must ping before dispatch. |
| `POST /api/orders` | Customer | `Idempotency-Key` and `{restaurant_id,total,pickup?,dropoff?}`. Pickup defaults to the restaurant, dropoff to pickup. Returns order JSON with 201 on creation or 200 on an identical retry. |
| `POST /api/orders/:id/status` | Owner with allowed role, or admin | `{status}` sets one legal transition and returns 200 and the order. |
| `POST /api/riders/:id/location` | Same rider | `{lat,lng,timestamp?}` returns 200 and `{rider_id,lat,lng,seen_at,online}`. Optional timestamp is Unix milliseconds, with no change for existing clients. Redis supplies receipt time. |
| `GET /api/riders/:id/offers` | Same rider | 200 and `{offers:[{offer_id,order_id}]}`, pending and unexpired. |
| `POST /api/riders/:id/offers/:offerId/accept` | Same rider | Empty body. Returns 200 and the assigned order. An already-accepted offer for the same rider returns the current order, unless the offer was cancelled. |
| `GET /api/orders/:id` | Customer, restaurant, assigned rider, or admin | 200 and the visible order. |
| `GET /api/orders/:id/track` | Customer owner or admin | SSE with initial and changed `tracking` payloads carrying `order_id,status,rider_id,rider_location,rider_online,eta_minutes,updated_at`. Every connection gets an authoritative snapshot. `heartbeat` events carry `{}`. |
| `POST /api/payments/webhook` | Timestamped signature | `{id,type:"payment.succeeded",data:{order_id,amount}}`. Returns 200 and `{received:true,duplicate}`. |
| `POST /api/support/ask` | Customer owner or admin | `{order_id?,question}`. Omitted ID selects the customer's latest order. Returns current status, ETA, explanation, delay code, mode and tool facts. |
| `GET /docs` | Public | Swagger UI. JSON at `/openapi.json`. |

Every order response contains `id`, `status`, `total`, owner and rider IDs, `payment_status`, `pickup`, `dropoff`, `created_at`, and `promised_at`. An idempotency key is scoped to one customer and one normalized order payload. A retry returns the current representation of the same order.

Recognized transient database failures return `503 DATABASE_UNAVAILABLE` with `Retry-After: 1`. For a write whose outcome is uncertain, use the same order idempotency key, payment event ID or offer ID for operations designed to be retried. Read current state before repeating a status transition.

The transaction diagnostic records the phase, elapsed time and retry decision in server logs. The public error envelope stays the same. [Timeout investigation](BENCHMARKS.md#day-5-transaction-timeout-investigation)

Route-aware dispatch creates one offer per order. Each offer has its own 30-second expiry and acceptance. The route decision is stored internally. The evaluator's offer envelope remains `{offers:[{offer_id,order_id}]}`. Surge ranks waiting dispatch jobs and leaves order prices unchanged.

The restaurant moves paid `PLACED` orders to `ACCEPTED` and then `READY`. The assigned rider moves `READY` to `PICKED_UP` and then `DELIVERED`. Admin can perform the same transitions. Customers can cancel `PLACED`, restaurants can cancel `PLACED` or `ACCEPTED`, and admins can cancel any order before pickup. Cancellation releases outstanding offers and carrying capacity. Delivery and cancellation are terminal.

The payment signature header is `X-Signature: t=<unix seconds>,v1=<hex>`. Compute the HMAC-SHA256 over the decimal timestamp, a dot, and the exact raw body bytes. A repeated valid event has no payment effect. The same event ID with changed order or amount conflicts. A different valid event for an already-paid order is recorded with no second effect. Stale signatures receive 401, regardless of prior processing.

Errors contain `{"error":{"code":"...","message":"...","request_id":"..."}}`. Validation returns 400, missing or invalid credentials return 401, forbidden roles return 403, hidden or absent orders/offers return 404, and state, amount, expiry or idempotency conflicts return 409. Rate-limited routes return 429 with `Retry-After`. State conflicts are machine-readable, including `PAYMENT_REQUIRED`, `INVALID_TRANSITION`, and `OFFER_EXPIRED`.

The competition specifies route names, evaluation actors, offer list, webhook and minimum order response. The request fields for order creation, status updates, location and support are local design choices. The pickup and delivery points are fixed at creation. A timestamped GPS reading at least 60 seconds old or no newer than the rider's watermark returns `409 STALE_LOCATION`. More than five seconds ahead of Redis time returns `400 FUTURE_LOCATION`. An ignored reading does not refresh presence. Without timestamps, GPS still follows server receipt order, so older pings arriving later are indistinguishable from fresh readings.

The public evaluation hook remains unauthenticated when enabled, with configurable per-source request limits and capped actor counts. Restrict it to the evaluation sandbox. Offer polls and SSE opens are rate limited per actor; the SSE service also caps active streams per process and actor. JSON and form bodies are capped at 32 KiB. The webhook verifies the raw bytes within that cap. Reconnect receives authoritative state, with no event-history replay. The OpenAPI response declares `text/event-stream`, and the `tracking` event contains the snapshot fields listed above.
