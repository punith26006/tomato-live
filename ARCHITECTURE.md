# Tomato Live architecture

The public deployment runs on a single ARM64 EC2 instance. Caddy terminates HTTPS and streams events from one NestJS API process. Two BullMQ worker processes consume the same dispatch queue and emit distinct health pulses. PostgreSQL 16 and Redis 7.4 run on the private Compose network with named volumes. PostgreSQL owns order, payment, offer and outbox state. Redis keeps candidate location, freshness, queue transport and admission controls. The API calls Gemini for tool selection, then reads and formats the authorized facts in the application. [Deployment and observed recovery](LIVE_VERIFICATION.md)

PostgreSQL order mutations read the order under `FOR UPDATE`. The locking query returns the row used for the state and ownership checks, so the transaction can skip a second read. The database transaction log distinguishes acquisition failures from failures after the callback starts. The published acceptance, expiry and capacity rules stay the same. [Transaction helper](src/common.ts) · [Operating evidence](BENCHMARKS.md#day-5-transaction-timeout-investigation)

```mermaid
flowchart LR
    Client[Customers, restaurants, riders] --> API[NestJS API]
    Payment[Mock payment provider] --> API
    API --> PG[(PostgreSQL)]
    API --> Redis[(Redis GEO, TTL, Pub/Sub)]
    PG --> Relay[Outbox relay]
    Relay --> Queue[BullMQ dispatch queue]
    Relay --> Redis
    Queue --> Worker[Dispatch worker]
    Relay --> Surge[Optional order priority]
    Worker --> Batch[Optional two-order route planning]
    Worker --> PG
    Worker --> Redis
    Redis --> API
    API -->|SSE| Client
    API -->|Support question, allowlisted tools| LLM[Gemini Interactions or Responses API]
```

```mermaid
erDiagram
    ACTOR ||--o{ ORDER : places_prepares_or_carries
    ACTOR ||--o{ OFFER : receives
    ORDER ||--o{ OFFER : generates
    ORDER ||--o{ PAYMENT_EVENT : receives
    ORDER ||--o{ ORDER_EVENT : records
    ORDER ||--o{ OUTBOX : schedules
```

An order's single nullable rider reference represents its assignment. Any `READY` or `PICKED_UP` order with this reference consumes a slot. Active pending offers reserve a slot before acceptance. Terminal orders keep the rider reference for audit and drop out of the active workload query. PostgreSQL indexes support customer idempotency, active rider workload, offer history, and due outbox scans. A partial unique index permits one pending or accepted offer per order. Another permits one applied payment per order.

```mermaid
stateDiagram-v2
    [*] --> PLACED
    PLACED --> ACCEPTED: paid
    ACCEPTED --> READY
    READY --> PICKED_UP: rider assigned
    PICKED_UP --> DELIVERED
    PLACED --> CANCELLED
    ACCEPTED --> CANCELLED
    READY --> CANCELLED: admin
```

### From ready to offer

```mermaid
sequenceDiagram
    participant R as Restaurant
    participant A as API
    participant P as PostgreSQL
    participant W as Worker and relay
    participant Q as Redis and BullMQ
    R->>A: Status READY
    A->>P: Commit order status and outbox rows
    A-->>R: 200 READY
    W->>P: Claim outbox row
    W->>Q: Publish dispatch job
    Q->>W: Deliver job
    W->>Q: GEOSEARCH nearest with fresh TTL
    W->>P: Lock order, lock candidate, reserve capacity
    W->>P: Commit offer and expiration outbox event
```

The relay claims rows with `FOR UPDATE SKIP LOCKED` and records an attempt and recovery deadline. Each BullMQ job uses the stable outbox UUID. If publication succeeded before the relay lost its acknowledgement, reclaiming the lease can add the same ID without adding a second logical job. If a retained job is failed, a reclaimed event can retry it. Dispatch marks the event processed in the same transaction as its offer or next retry. Delayed jobs wake around the 30-second expiry. A timed-out rider is skipped in favor of an untried eligible rider and becomes eligible for a repeat offer after a 60-second cooldown.

The outbox trigger sends PostgreSQL NOTIFY on commit. Workers LISTEN on a direct PostgreSQL session and wake the relay promptly. Notification loss cannot drop the durable row. Idle fallback polling backs off to one second, with the lease controlling when a failed publication can be reclaimed. The heartbeat expires in Redis if no worker keeps making relay progress. Queue depth, due outbox age and retries are admin metrics. See [BENCHMARKS.md](BENCHMARKS.md) for measured polling rather than treating the configuration as a benchmark.

New intents use the transaction's PostgreSQL time for immediate relay eligibility. Expiry and retry intents keep a separate future due time. This avoids relying on the API and PostgreSQL wall clocks agreeing at the moment READY commits.

### Route-aware batching

With `BATCH_ENABLED=true`, a rider with one occupied slot is eligible for a second offer when a compatible route exists. The enabled path caps workload at the lower of the rider's capacity and two. An unexpired pending offer counts as occupied. The worker looks at the first 24 ranked candidates and includes the nearest idle eligible candidate. Riders are still considered by the existing untried-first and distance order. Under the rider lock, it reads the load again, checks a fresh Redis position and recomputes the plan. It writes one offer for the new order with the selected stops and distance estimates. A companion cancellation or expiry frees capacity, and a remaining valid offer can proceed on its own.

`planBatch` interleaves two pickup-before-dropoff lists. Two unpicked orders have six valid sequences. If a rider already picked up one order, that order has only a delivery stop and there are three sequences. Distances are Haversine sums. The time model uses 20 km/h, a 1.25 road multiplier and two minutes per pickup. Estimated savings compare the shared route with two solo routes from the same rider position. Detour compares shared distance with the longer solo route. The shortest feasible route must save distance, stay within 1.5 km detour and 6 minutes added time by default, and avoid causing a new promise breach. Orders waiting at least 60 seconds get at most 2 minutes of added time. Two remaining pickups must be within 1 km by default.

### Surge-aware order priority

With `SURGE_ENABLED=true`, the outbox relay ranks due dispatch jobs when it claims more than one. It samples up to 512 waiting paid orders and 1,000 recently seen rider positions. It counts unoccupied slots by zone, deducting active assignments and live reservations. A zone is a fixed 0.03° latitude/longitude grid cell by default. Each order scores `age_seconds + min(12, max(0, demand/free_slots - 1) × 3)` when a zone has capacity, and scores its age alone otherwise. Higher scores publish first within the group. Orders more than 12 seconds older retain precedence. Jobs enter BullMQ in one ordered write using the same durable IDs. On a ranking or bulk publication failure, the relay uses normal individual publication. Future expiry jobs keep their timers. The worker still chooses the closest suitable rider. Multiple relays and concurrent workers can interleave groups.

### Acceptance

```mermaid
sequenceDiagram
    participant R as Rider
    participant A as API
    participant P as PostgreSQL
    R->>A: Accept offer
    A->>P: Lock order, then rider, then offer
    A->>P: Verify database-time expiry and capacity
    A->>P: Commit accepted offer, assignment, audit, outbox
    A-->>R: Assigned order
```

The order lock serializes assignment against expiry, cancellation, and competing accept requests. An acceptance locks order, rider, then offer. An offer reservation locks the order and candidate rider before modifying offers. Cancellation holds the order lock and only releases capacity. The transaction helper explicitly selects **Read Committed**, so the load statement after acquiring the rider lock sees prior committed assignments. Reading load before the lock would let multiple transactions see the same free slot. Redis GEO filters candidates. PostgreSQL rechecks the reservation plus assignment count. Transactions wait at most two seconds for a connection, have a five-second interactive timeout, and retry recognized deadlocks/serialization failures up to twice.

### Payment

```mermaid
sequenceDiagram
    participant M as Mock provider
    participant A as API
    participant P as PostgreSQL
    M->>A: Signed raw JSON webhook
    A->>A: Verify bytes, timestamp, signature
    A->>P: Lock order and validate amount and event ID
    A->>P: Save payment event and apply payment atomically
    A-->>M: 200 receipt
```

The restaurant's acceptance transaction uses the same order lock, so it can only accept after the payment transaction commits.

### Tracking and support

```mermaid
sequenceDiagram
    participant C as Customer
    participant A as API and SSE gateway
    participant R as Redis
    participant P as PostgreSQL
    C->>A: Open authenticated tracking stream
    A->>P: Verify ownership and read order
    A->>R: Read assigned rider location
    A-->>C: Snapshot and ETA
    R-->>A: Rider ping or committed order notification
    A-->>C: Changed snapshot
```

Each API instance shares one subscribed Redis connection. The app checks ownership, then reserves global and per-actor stream slots synchronously. Disconnect, shutdown or backpressure releases those slots. Subscribers receive a fresh snapshot on reconnect and a periodic refresh every five seconds to recover missed invalidations. ETA uses Haversine distances, a fixed road multiplier and speed, and a pickup allowance. After assignment, missing rider coordinates yield an unknown ETA. After delivery ETA is zero.

Rider location pings update the latest position, Redis GEO and the last-seen index atomically. A timestamped reading is validated against Redis server time and a rider watermark. Rejected readings don't refresh the 60-second TTL. Legacy timestamp-free callers use receipt order. A bounded cleanup pass removes stale GEO members. Rider pings never need PostgreSQL writes. The public evaluation route issues scoped 24-hour JWTs and should run only in an isolated sandbox.

Support binds the order ID to the authenticated request before involving the model. Gemini Interactions, Groq Responses and OpenAI Responses can select allowlisted read-only tools with no arguments. The server validates calls and uses local handlers to assemble authoritative facts, then renders the answer locally. Shared Redis budgets cap provider calls, including retries. A timeout, invalid tool call or unavailable provider yields explicitly labeled deterministic fallback.

### Limits

This is a modular monolith with separate API and worker processes. Redis GEO gathers candidates before PostgreSQL takes locks. Under heavy demand, contention concentrates on the nearest riders. Track outbox lag, latency, and load before widening the worker pool. See [Day 2 verification](DAY_2.md) and [benchmarks](BENCHMARKS.md) for the evidence and remaining limitations.
