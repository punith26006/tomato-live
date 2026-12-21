# Tomato Live architecture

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
    Worker --> PG
    Worker --> Redis
    Redis --> API
    API -->|SSE| Client
    API -->|Support question, allowlisted tools| LLM[OpenAI Responses]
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

The relay claims rows with `FOR UPDATE SKIP LOCKED` and records an attempt and a recovery deadline. Queue job IDs use the stable outbox ID plus the publishing attempt. A missed acknowledgement or worker interruption can produce another delivery. Dispatch atomically marks the outbox event processed alongside the offer or next retry. Delayed jobs wake up at the 30-second expiry. A timed-out rider is skipped in favor of an untried eligible rider and becomes eligible for a repeat offer after a 60-second cooldown.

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

The order lock serializes assignment against expiry, cancellation, and competing accept requests. The rider lock serializes capacity increases across different orders. Under PostgreSQL's default Read Committed isolation, the load query after acquiring that lock sees the previous assignment commit. Reading load before the lock would let multiple transactions see the same free slot. Redis GEO filters and ranks candidates by distance. PostgreSQL always rechecks the authoritative reservation plus assignment count. SQL deadlock and serialization errors have bounded retries.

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

Each API instance shares one subscribed Redis connection. Subscribers receive a fresh snapshot on reconnect and a periodic refresh every five seconds to recover missed invalidations. Slow clients are disconnected when their write buffer fills. ETA uses Haversine distances, a fixed road multiplier and speed, and a pickup allowance. After assignment, missing rider coordinates yield an unknown ETA. After delivery ETA is zero.

Rider location pings update the latest position, Redis GEO and the last-seen index atomically. A 60-second TTL excludes stale positions. A bounded cleanup pass removes stale GEO members. Rider pings never need PostgreSQL writes. The public evaluation route issues scoped 24-hour JWTs and should run only in an isolated sandbox.

Support binds the order ID to the authenticated request before involving the model. The model selects read-only tools with no arguments, and local handlers assemble authoritative facts. The response is rendered from those facts, which prevents free-form model status claims. Provider errors fall back to deterministic intent selection with an explicit mode in the response.

### Limits

This is a modular monolith with separate API and worker processes. Redis GEO gathers candidates before PostgreSQL takes locks. Under heavy demand, contention concentrates on the nearest riders. Track outbox lag, latency, and load before widening the worker pool. Current measurements and unverified behavior are tracked in the Day 1 report.
