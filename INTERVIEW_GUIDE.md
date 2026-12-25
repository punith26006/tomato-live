# Tomato Live walkthrough

Start with one paid order and follow the data. A customer creates it, a signed webhook records payment, and the restaurant advances it to READY. PostgreSQL commits a dispatch intent with the order. A worker offers it to a nearby rider. The rider accepts, picks up and delivers. The customer watches an SSE stream and can ask support about the same record.

## Practice a 20-minute walkthrough

| Time | What to show and explain |
| --- | --- |
| 0–2 min | Open public Swagger and trace one paid order from creation to the customer stream. The single EC2 host runs Caddy, the API, two workers, PostgreSQL and Redis. |
| 2–7 min | Show the READY transaction, outbox claim and BullMQ job ID. Walk through order, rider and offer locks. Explain the 30-second expiry, capacity reserved by pending offers, and the database's uniqueness backstop. |
| 7–11 min | Trace a GPS update through the Redis script and GEO candidate query. Explain 60-second freshness, ETA based on speed and stop time, and the SSE heartbeat and reconnect snapshot. |
| 11–14 min | Use one order creation replay and the payment webhook to explain customer-scoped keys, raw-body signature validation, timestamp tolerance and one applied payment per order. |
| 14–17 min | Use the live support example. Gemini chose status, ETA and location tools, and the backend fetched and formatted the facts under the original caller's authorization. Show the ops delay tool and deterministic fallback branch. |
| 17–20 min | Compare measured public runs. Explain the batching detour and capacity checks, the surge age and pressure score, Redis rate limits, and recovery at Standard CPU credits on a 2 GiB host. |

Bring a paid order, the expired-offer case and the source for `atomic`, `lockOrder` and `storePing`. For performance, explain that the first two public runs delivered 300 each and PostgreSQL traced the second run's 30-second tail to twelve offers to riders from the prior cohort. A GPS presence cooldown isolates the next load test. [Recorded results](BENCHMARKS.md#december-25-public-https-baseline)

For a mock interview, trace the database write that happens on READY, then explain what would break if the worker published before that transaction committed. Next trace two accepts on different orders competing for one rider's final slot. Show the expiry predicate and describe how SSE obtains a fresh snapshot after reconnect. Finally, compare `grounded_fallback` with a provider-selected tool. Identify the separate provider log and application assertion for each of the four verified Gemini calls. [Day 5 evidence](LIVE_VERIFICATION.md)

For a performance follow-up, explain that Prisma can time out waiting to acquire a transaction before the callback runs. In the reproduced capped burst, PostgreSQL still had server-wide connection headroom, but open transactions and locks occupied connections while the API CPU quota throttled its process. Show how `lockOrder` returns the row directly and how `atomic` reports the phase and limits retries. Use the shared-CPU results and the capped failure as separate observations. [Transaction probe results](BENCHMARKS.md#day-5-transaction-timeout-investigation)

## Read the source in this order

1. [API entry points](src/app.ts), [DTOs](src/contracts.ts), and [contracts](CONTRACTS.md). Identify which actor signs in or holds an issued JWT and which actor may perform each operation.
2. [Data model](prisma/schema.prisma), [constraints](prisma/migrations/202612210001_init/migration.sql), [orders](src/orders.ts), and [payments](src/payments.ts). Sketch each change to durable state.
3. [Transaction helper](src/common.ts), [dispatch service](src/dispatch.ts), [outbox](src/outbox.ts), and [worker](src/worker.ts). Trace READY and one competing acceptance.
4. [Locations](src/locations.ts), [tracking](src/tracking.ts), and [ETA](src/eta.ts). Follow one GPS ping from Redis to the customer's stream.
5. [AI provider](src/ai-provider.ts), [support readers](src/support.ts), [batch planner](src/batching.ts), and [surge](src/surge.ts). Compare a returned tool call with the values the API actually used.
6. [Integration tests](test/lifecycle.test.ts), [bonus tests](test/bonuses.test.ts), [Compose](docker-compose.prod.yml), and [benchmarks](BENCHMARKS.md). Reproduce cases and explain the evidence limits.

## Architecture from first principles

A modular monolith keeps the business rules in one TypeScript codebase. The API process and two worker replicas let HTTP handling and asynchronous work progress independently. PostgreSQL is authoritative for records that must survive a restart and uphold relationships. Its indexes locate order history, pending offers, rider assignments and due outbox rows. Redis handles short-lived rider positions, atomic counters and pub/sub. GEO searches return nearby candidates without requiring a PostgreSQL write for each ping. BullMQ provides delayed jobs, retry backoff and multiple workers over the same Redis instance.

An SSE connection is a long-lived HTTP response with event frames. Browser clients only need to receive tracking, so SSE fits the direction of traffic. HTTP still carries actions such as location pings or offer acceptance. Maps associate subscriptions with order and rider IDs and count open streams by actor. A false return from the writable stream stops that connection and releases its slot. A new connection asks for the current snapshot.

## Official questions

### How do you prevent double assignment?

**30 seconds.** The worker and acceptance endpoint both lock the order row. A rider can only accept its own pending offer. That transaction locks the rider and offer too, checks the expiry and capacity, and commits the order and offer together. The second request sees the committed result and either gets the same assignment or a conflict.

**Two minutes.** In `DispatchService.process` and `accept`, `lockOrder` issues `SELECT id FROM "Order" … FOR UPDATE`. Acceptance then takes `SELECT capacity FROM "Actor" … FOR UPDATE`, and reads the offer using `FOR UPDATE`. The rider lock makes reservations and accepts for different orders queue up on the same capacity. PostgreSQL Read Committed lets the later capacity query see the other transaction's commit. For reservations the capacity query adds already assigned active orders and unexpired pending offers. Accept converts its own valid reservation to an assignment. A partial unique index enforces one pending or accepted offer per order, and the order contains a single rider reference. If the worker crashes after commit, a repeated job cannot assign again because the outbox row records processing and the locked order is checked again. The race fixtures exercise competing riders, repeated accept, a full rider and cancellation.

**Follow-ups.** Why lock order before rider? Every path that adds workload follows the same direction. What if the first writer rolls back? The next writer sees the actually committed state. How does batching change it? It checks one companion while holding the same rider lock. [Dispatch](src/dispatch.ts) · [Locks and isolation](src/common.ts) · [Index](prisma/migrations/202612210001_init/migration.sql)

### What happens when a rider accepts after the timeout?

**30 seconds.** The API rechecks expiry with PostgreSQL time under the order, rider and offer locks. It returns `409 OFFER_EXPIRED` for a pending expired offer. The worker can expire the old offer and offer the order to another eligible rider.

**Two minutes.** Offer creation stores `expiresAt = checkedAt + 30 seconds` and an outbox intent for the expiry. `GET /offers` filters `status = 'PENDING' AND "expiresAt" > clock_timestamp()`. Under the locks, `accept` gets the time again before committing, so an offer cannot become valid just because a delayed queue job has yet to update its status. A prior successful acceptance by the same rider remains idempotent. Dispatch expires the old offer, checks online and free riders, avoids recently tried riders and respects the radius. If no rider is eligible, a delayed retry remains in the durable outbox. If the worker stops, new offers wait for recovery. The API's expiry check continues to protect acceptance.

**Follow-ups.** Why use database time? It gives the transaction and offer an agreed clock. Why schedule an expiry and still check on acceptance? A queue delay can lag behind the deadline. What frees the slot? The capacity query ignores a pending offer after its time has elapsed. [List, accept and expiry](src/dispatch.ts)

### How do location writes scale?

**30 seconds.** One Redis Lua command updates the latest position, the GEO index and freshness. It publishes a rider event for tracking. A 60-second TTL handles silent riders. The GPS endpoint leaves PostgreSQL out of the location write path.

**Two minutes.** `LocationsService.ping` calls a script that reads Redis TIME, rejects stale and future client timestamps, and updates a watermark when a timestamp is supplied. It uses `SET … PX`, `GEOADD`, `ZADD` and `PUBLISH` in one operation. `nearest` uses GEOSEARCH, reads latest position keys in a batch, checks freshness and reranks by geographic distance. A timestamp-free request follows receipt order. A bounded cleanup removes stale GEO members. A rider with no fresh key cannot accept an offer. SSE reads the same latest position, while periodic snapshot refresh covers missed pub/sub notifications. Very dense radii and many concurrent SSE subscribers still add work. The benchmark measured only 100 moving riders per official run.

**Follow-ups.** Why not use the GEO result alone? Stale members can still appear until cleanup. What happens after Redis loses a location key? The rider sends a fresh ping. What does Haversine measure? Great-circle distance, which is an approximation for road travel. [Redis scripts and queries](src/locations.ts) · [Tracking](src/tracking.ts)

## Additional questions

| # | Question | Answer |
| --- | --- | --- |
| 1 | Who creates an order? | The customer actor. The JWT role is checked at the controller and the order stores the authenticated customer ID. |
| 2 | Why does a restaurant need payment before ACCEPTED? | The transition checks `paidAt`. A database check also requires payment for accepted and later states. |
| 3 | How does duplicate creation work? | A unique key scopes idempotency to the customer and request key. Equal normalized requests return the existing order. A changed payload conflicts. |
| 4 | How are concurrent duplicates handled? | `createMany` skips the uniqueness conflict. The API reads the winner and compares its stored request hash. |
| 5 | Who cancels an order? | The role-specific cancellation map in `orders.ts` controls eligible states. Cancellation updates offers under the order transaction. |
| 6 | Can a rider skip from READY to DELIVERED? | The transition table requires PICKED_UP first. Picking up requires a rider assignment. |
| 7 | Why HMAC the raw body? | The signer covers the exact bytes. JSON whitespace and field order can change when a body is reserialized. |
| 8 | What is covered by the signature? | The decimal timestamp, a literal dot, and raw request bytes. The API uses the shared secret with HMAC-SHA256. |
| 9 | How does payment replay protection work? | Timestamp tolerance bounds signed requests in time. The event ID, order lock and unique applied-payment index protect durable effects. |
| 10 | How is amount tampering handled? | A changed signed payload fails verification. A valid signature for the wrong amount fails comparison with the order total. |
| 11 | What does a JWT prove? | Signature verification with configured algorithm, issuer, audience and expiry validates identity. Resource ownership is a separate check. |
| 12 | How does admin login work? | The API rate-limits the endpoint and verifies a scrypt digest against the configured salt and hash. |
| 13 | Why use Read Committed? | A later statement under the rider lock needs to see another transaction's newly committed workload. |
| 14 | What is a deadlock here? | Transactions waiting for each other's row locks. The normal direction is order, rider, then offer, and recognized transient errors retry with bounded backoff. |
| 15 | How does a pending offer use capacity? | It reserves one slot while its deadline remains in the future. A successful acceptance converts the reservation to an active workload. |
| 16 | How does cancellation race with acceptance? | Both synchronize on the order. One sees the other's committed state, and cancellation clears the affected offer when it is still allowed. |
| 17 | Why a transactional outbox? | READY and the durable dispatch intent commit together. The worker can resume even if the API dies right after commit. |
| 18 | Why `SKIP LOCKED`? | A relay takes other eligible rows rather than waiting for a row another relay is claiming. |
| 19 | Does dispatch run exactly once? | Processing can repeat. Durable event state, stable queue IDs, row locks and state checks protect business effects. |
| 20 | What if the relay crashes after publishing? | The database lease eventually makes the row eligible again. Republishing uses the same BullMQ ID. |
| 21 | What if an outbox notification is missed? | The relay still polls with idle backoff. PostgreSQL notifications speed discovery of durable work. |
| 22 | What is delayed in BullMQ? | Offer expiry and retry deadlines. The database still decides whether an acceptance happened in time. |
| 23 | What happens on Redis restart? | Queue persistence is AOF. PostgreSQL outbox leases can recover work. Missing location data needs a fresh GPS ping. |
| 24 | How is the worker checked? | A Redis heartbeat expires if the relay stops making progress. Readiness combines dependency and worker health. |
| 25 | How does an SSE reconnection behave? | It authenticates again and starts with a fresh order snapshot. The API keeps no SSE replay log. |
| 26 | What happens with a slow SSE client? | The server closes when write backpressure is reported and removes that stream's subscriptions and counters. |
| 27 | Why send SSE heartbeats? | They keep idle connections active through intermediaries and expose disconnects. |
| 28 | Why is the delivered ETA zero? | The ETA calculator treats DELIVERED as terminal. Moving orders use current location and route approximations. |
| 29 | What if rider location is missing? | Moving-order ETA can be unknown. Support reports only what the stored state and current snapshot establish. |
| 30 | How does Gemini use tools? | It selects from named read-only tool declarations. The server validates the selected name and empty arguments and calls a local reader. |
| 31 | Why can't the provider change the order? | Access is checked before the model call. The tool list contains readers, and the server binds those reads to the authenticated request. |
| 32 | How do you prevent fabricated answers? | The server renders from PostgreSQL and Redis facts. It discards model prose and handles missing values explicitly. |
| 33 | What happens if Gemini returns 429 or times out? | The provider call is bounded and the server uses `grounded_fallback`. Retry is limited to selected transient HTTP failures within the same deadline. |
| 34 | How are operations delays classified? | The server compares the delivery promise with current or completion time and inspects payment, preparation, assignment, rider and offer facts. |
| 35 | Why is capacity two different from batching? | Capacity only bounds simultaneous work. Batching also checks routes, distance saved, extra delay and delivery promises. |
| 36 | How many two-order route sequences exist? | Six for two unpicked orders. Three remain when one pickup already happened. The planner preserves each order's pickup-before-dropoff rule. |
| 37 | What happens if a batch companion cancels? | Its slot is released. The other order follows its normal offer and lifecycle rules. |
| 38 | How does surge change dispatch? | It boosts due orders in a zone with more demand than available slots within one relay claim. Rider ranking remains distance-based among eligible riders. |
| 39 | Can surge make old orders starve? | The pressure boost has a 12-second cap within a ranked claim. Separate workers can interleave claims, so it supplies local priority only. |
| 40 | How are API rate limits atomic? | One Redis script increments the relevant actor or IP bucket and sets its expiry on first use. |
| 41 | How does rate limiting behave if Redis is down? | The limiter returns 503 with a retry hint. It avoids quietly accepting a request whose limit cannot be checked. |
| 42 | Why Caddy? | It terminates HTTPS and proxies streaming with immediate flush. PostgreSQL and Redis stay inside the container network. |
| 43 | How do database schema changes start safely? | A one-shot migration service gates the API and worker. The dependency health endpoint checks expected schema markers. |
| 44 | What does the local load establish? | The report gives it a workload shape, sample count and database invariant results. EC2 CPU credits and real network behavior remain deployment measurements. |
| 45 | Why one small VM? | One VM reduces cost and operational overhead at this workload. It leaves a shared failure domain, which motivates backups and a restore drill. |

Practice by tracing a request and changing one condition. Run a cancellation, expire an offer, or disconnect a stream. Read the database constraint and test before rehearsing a claim.
