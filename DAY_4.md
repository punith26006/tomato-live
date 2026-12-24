# Day 4 release audit · December 24, 2026

The starting checkout and GitHub `main` both pointed to `fbbfc78`. The Day 2 documentation commit `0db10cc` is in the published history. Day 3 implemented both dispatch bonuses, and its three CI jobs passed. The unchanged Day 4 baseline passed 18 tests on real PostgreSQL and Redis.

Day 4 adds evaluator contract checks, provider 429 and slow-SSE fixtures, a configurable surge threshold and worker concurrency, CPU quota overrides, release tooling, and backup and IP-certificate smoke checks. The release passed **22 of 22 tests across three suites** on local PostgreSQL and Redis in 45.119 seconds. A later build, migration, and full test repeat after the simulator adjustment passed all 22 again in 59.194 seconds. Hosted Gemini and public verification remain separate gates. [Benchmarks](BENCHMARKS.md) · [Deployment](DEPLOYMENT.md) · [Submission draft](SUBMISSION.md) · [Walkthrough](INTERVIEW_GUIDE.md)

The review found three release issues. The earlier smoke neither reached every contract assertion nor tested no-SNI IPv4 HTTPS. The IP proxy now has a default SNI and a separate ACME webroot check. Outbox due checks used database time while inserts could use the application clock. Inserts use transaction time, and the abandoned-lease fixture waits for availability. Under tight CPU limits Prisma exposed a transaction timeout as a generic 500. The API now returns a sanitized 503 with `Retry-After`. It retries a Prisma transaction start timeout only when the callback was never entered. [Proxy](deploy/Caddyfile.ip) · [Transactions](src/common.ts) · [API errors](src/app.ts) · [Outbox test](test/lifecycle.test.ts)

## Final release and CI evidence

The last application and image commit is [`5db2bb5`](https://github.com/punith26006/tomato-live/commit/5db2bb52089bf7fde91d75798857dc28782602c4). The final tested code at [`29c4b07`](https://github.com/punith26006/tomato-live/commit/29c4b0722ac48ebb7cc65ed42040077bf42b8aad) also improves simulator diagnostics and makes offer polling configurable. Three GitHub Actions jobs passed on both commits. The test job compiled TypeScript, applied migrations, reported zero npm production advisories, checked common secret formats, and passed 22 tests. Native AMD64 and ARM64 built and ran the patched stack through paid delivery, SSE and Redis restart. AMD64 also verified backup restore in a fresh database, certificate trust, an SSE heartbeat and the ACME webroot. It observed an 11 ms GPS-to-matching-frame sample on `5db2bb5`. Earlier runs at `ef941a1` and `3cbd9b4` failed the AMD64 IP HTTPS gate before the Caddy fix. [Application release CI](https://github.com/punith26006/tomato-live/actions/runs/51501834321) · [Final code CI](https://github.com/punith26006/tomato-live/actions/runs/51504607863)

The final AMD64 image also passed an independent local HTTPS delivery and SSE smoke using a trusted test certificate. It observed an SSE heartbeat, a 189 ms GPS-to-frame sample, both grounded fallback replies, and exact ACME challenge bytes on port 80. The worker exited 0 on a controlled stop, the API exited 143 after SIGTERM, and neither was OOM-killed. A separate active stream received EOF on API shutdown and reconnected after restart to the same persisted order through Caddy. Shutdown with an in-flight database operation and public VM recovery still warrant live verification. [Smoke](scripts/smoke.mjs) · [CI workflow](.github/workflows/ci.yml)

The Linux `release.sh rollback` command loaded an earlier compatible local image in a disposable stack. It changed only the API and worker container IDs, returned to ready, and preserved the row from a paid delivery. PostgreSQL, Redis and Caddy IDs were the same across the rollback. [Release wrapper](scripts/release.sh)

## Requirement traceability

All live checks are pending an approved deployment. The CI column records the coverage that ran again in the final Day 4 job.

| ID and official requirement | Implementation, local evidence and source | CI evidence | Required live check and limitation |
| --- | --- | --- | --- |
| M1 · JWT roles, validation, errors, docs | Implemented and verified locally. `AccessGuard.canActivate`, `ActorsService.adminLogin`, DTOs and the error filter cover validation and access. Tests cover expired, malformed and invalid-signature tokens, ownership, bad coordinates and IDs, malformed JSON and the body limit. [Auth](src/auth.ts) · [HTTP](src/app.ts) · [Tests](test/lifecycle.test.ts) | Day 3 ownership, validation, Swagger and Caddy smoke. | Verify public Swagger, role and ownership checks. The evaluator hook is intentionally public when enabled. |
| M2 · Legal transitions and idempotency | Implemented and verified locally. `OrdersService.create/setStatus` and the unique customer/key constrain replay. Concurrent creation, reused payload conflict, payment gating, cancellation and delivery pass. [Orders](src/orders.ts) | Day 3 regression and paid delivery. | Repeat create and verify legal and illegal transitions through HTTPS. |
| M3 · Efficient location and 60-second offline exclusion | Implemented and verified locally. `storePing` writes GEO, latest value, freshness and publication atomically in Redis. Tests include invalid, old, future, concurrent and expired locations. [Locations](src/locations.ts) | Day 3 location and offline fixtures passed. | Send five-second pings and verify offline exclusion. Timestamp-free arrivals follow receipt order. |
| M4 · Queue-based nearest rider dispatch and race safety | Implemented and verified locally. READY writes the outbox event. `DispatchService.process/accept` enforce eligibility, radius, expiry and workload. Tests cover expiry, reassignment, duplicate processing, restart and cancellation. [Dispatch](src/dispatch.ts) · [Worker](src/worker.ts) | Day 3 concurrent integration and production smoke passed. | Run the official workload. Delayed queue wakeups can defer reassignment after the expiry cutoff. |
| M5 · Authenticated SSE and ETA | Implemented and verified locally. `TrackingService.connect/snapshot` checks ownership and caps, tracks GPS/status and refreshes on reconnect. Tests verify delivered ETA zero and simulate a socket write refusing data. [Tracking](src/tracking.ts) · [ETA](src/eta.ts) | Day 3 Caddy SSE and reconnect passed. | Verify public HTTPS, heartbeat, slow TCP clients and ETA from an independent client. |
| M6 · Signed and idempotent payment | Implemented and verified locally. `verifySignature` authenticates exact bytes and timestamp, and `PaymentsService.succeeded` validates amount and records once. Concurrent signed replay, altered bytes and stale signatures pass. [Payments](src/payments.ts) | Day 3 checks passed. | Configure the official signing fixture privately, then verify valid, forged and replayed inputs. |
| M7 · Grounded support and ops delay classification | Implemented and verified locally for fallback and provider protocol fixtures. Access is checked before allowlisted tool selection. The server reads actual order and location facts. Local cases cover picked-up and delivered orders, unpaid and delayed preparation, missing GPS, offline riders, ownership and unknown orders. Tool arguments, timeout, retry and 429 use provider fixtures. [Support](src/support.ts) · [Provider](src/ai-provider.ts) | Grounded responses and mocked provider calls passed. | **Blocked** for genuine hosted tool calls until a replacement Free Tier key is configured. Observe real `llm_tools` for both questions and ops classification. |
| G1 · Integration tests for dispatch races | Implemented and verified locally with PostgreSQL and Redis, including capacity and expiry. [Tests](test/lifecycle.test.ts) · [Bonuses](test/bonuses.test.ts) | Day 3 passed. | Repeat selected concurrency checks after deployment. |
| G2 · Simulator for 200 orders and 100 moving riders | Implemented and verified locally. Day 1 observed the default 200-order workload. Flags select 300 orders in 120 seconds, and post-run SQL-backed checks validate durable effects. [Simulator](scripts/simulate.mjs) | CI smoke uses a smaller workload. | Run the official scenario against the selected live configuration. |
| B1 · Batch two orders on one route | Implemented and verified locally. `planBatch` enumerates pickup-before-dropoff sequences, saving/delay proposals and picked-up companion routes. Tests cover compatibility, detours, capacity, cancellation, expiry, offline exclusion and parallel attempts. Day 3 recorded 151 overlapping pairs. [Batching](src/batching.ts) | Day 3 passed. | Demonstrate compatible and incompatible pairs live. Route distances are estimates. |
| B2 · Surge-aware dispatch | Implemented and verified locally. `rankDueDispatch` estimates current demand and free slots. Age limits the effect of a capped pressure boost. Two real workers published the hot-zone job first in three controlled waves. [Surge](src/surge.ts) · [Multi-zone results](BENCHMARKS.md#two-worker-surge-demonstration) | Pressure, age and recovery fixtures passed. | Verify multi-zone live ordering. Ranking only acts within a multi-job claim, so ordinary flows can see no ranking events. |
| B3 · Rate limiting | Implemented and verified locally. One Redis Lua call updates each actor or IP window. Tests cover eight HTTP paths, 429, retry hints, TTL recovery and 503 when the limiter is unavailable. [Guard](src/auth.ts) | Day 3 passed. | Confirm rate limits through the live proxy and compatibility with evaluator traffic. |

The container smoke enumerates all ten required OpenAPI API operations and opens `/docs`. It checks both required headers, exact actor and offer envelopes, minimum order fields, webhook replay and actual SSE frames. [Contract](CONTRACTS.md) · [Smoke](scripts/smoke.mjs)

## Concurrency audit

| Invariant and race | Source and protection | Evidence and remaining condition |
| --- | --- | --- |
| One order for a concurrent duplicate customer request | Unique customer/key with conflict handling and normalized request hash. [Orders](src/orders.ts) | Eight parallel creates produce one row. A changed payload conflicts. |
| One rider per order when workers or clients race | The order row, single rider reference and partial unique index for a pending or accepted offer. [Dispatch](src/dispatch.ts) · [Constraints](prisma/migrations/202612210001_init/migration.sql) | Wrong rider, concurrent accept and repeated job tests. |
| No excess load when distinct orders compete | Order, then rider, then offer. Read Committed and a fresh workload query after taking the rider lock. Pending unexpired offers reserve capacity. [Locks](src/common.ts) | Contention at capacities one and two. Cancellation and expiry release load. |
| Stale offers cannot be assigned | Acceptance checks database time and freshness under locks. The durable expiry event schedules the next attempt. [Dispatch](src/dispatch.ts) | Near-expiry, expired, next-rider and offline fixtures. The next offer depends on worker recovery and availability. |
| READY and work survive an API or worker crash | The intent commits with READY. Relays use a recoverable lease, SKIP LOCKED, notifications and safe fallback polling. [Orders](src/orders.ts) · [Outbox](src/outbox.ts) | Worker restart and abandoned-claim fixture. |
| Retrying delivery has one business effect | Stable BullMQ job ID, an order-locked processed marker, bounded backoff and worker retry. [Worker](src/worker.ts) · [Dispatch](src/dispatch.ts) | Redelivery and stable ID tested. Processing is at least once; effect guards supply idempotency. |
| A signed replay cannot apply a second payment | Order lock, unique event ID and unique applied-payment index. [Payments](src/payments.ts) | Parallel accepted retries and wrong amount. |
| Stale GPS cannot overwrite a newer timestamped location | Redis script checks the watermark before changing keys and publishing. [GPS](src/locations.ts) | Out-of-order fixtures. Receipt order applies to clients that omit timestamps. |

## Failure evidence

| Case | Local evidence |
| --- | --- |
| 1 · API process restart | Actual production container restart with delivered rows intact. API returned to ready. |
| 2 · Worker restart | Real PostgreSQL/Redis integration fixture stops and starts a worker. Pending committed work is recovered and the flow continues. |
| 3 · Multiple workers | Concurrent workers and reservations in the integration suite. The multi-zone lab also used two workers for three successful waves. |
| 4 · Redis restart | Actual container stop and start. Readiness changed from 200 to 503 to 200, then paid delivery and SSE passed. Repeated on both CI architectures. |
| 5 · PostgreSQL unavailable | Actual container stop and start. Readiness changed from 200 to 503 to 200. Delivered row count survived and the smoke passed again. |
| 6 · Duplicate queue delivery | Real durable state and duplicate dispatch fixture verify one effect. |
| 7 · Lost acknowledgement | Terminated a real BullMQ worker after the order effect committed. A second worker received the stalled job once and PostgreSQL kept one offer and one audit event. |
| 8 · Outbox publication failure | A timed Redis command pause forced an actual retry. The event recorded two attempts and one offer. The suite also recovers an abandoned publication lease. |
| 9 · Payment replay | Concurrent requests with a valid signature and repeated event produce one applied payment. |
| 10 · Cancellation versus acceptance | Concurrent API fixture verifies the legal outcome, offer cleanup and freed rider slot. |
| 11 · Rider goes offline | Removed location after an actual offer was produced. Acceptance returned `RIDER_OFFLINE`. Location expiry is also covered by integration. |
| 12 · Acceptance after expiry | Database-backed fixture returns 409 to the stale offer and dispatches again to the next eligible rider. |
| 13 · Rider capacity contention | Real parallel transactions test capacities one and two. Completed evaluator runs checked every recorded rider assignment against capacity. |
| 14 · SSE reconnect | Real HTTP reconnect sees the durable delivered snapshot and ETA zero. Heartbeat and matching GPS update passed through Caddy. Slow-client write backpressure is a socket fixture. |
| 15 · Provider deadline | Mocked provider times out and support uses grounded fallback. Hosted operation remains blocked by credentials. |
| 16 · Provider 429 | Mocked provider responds with 429 and its reply is replaced by authorized data and deterministic fallback. |
| 17 · Bonus failure | Injected a surge snapshot failure. The real relay published normally, both orders got one offer each and the due backlog drained to zero. |
| 18 · Container restart | Actual API, Redis and PostgreSQL restart checks as above. CI repeated Redis recovery after paid smoke. |
| 19 · SIGTERM | Tested stopping the final API and worker containers. Worker reported exit 0, API exited with signal status 143, and neither was OOM-killed. An open client stream received EOF and fetched the durable snapshot again after restart. |
| 20 · Durable persistence | Actual delivery count preserved over API and PostgreSQL restarts. CI restored a backup and checked the restored rows in an isolated database. |

Faults were scoped to test-owned containers, an isolated Redis database and an isolated PostgreSQL schema. Offer counts and backlog were recorded in the acknowledgement, publication and surge cases. The test suite and the load runs check business invariants. Per-fault queue depth and public recovery timings were not collected for every case. [Integration cases](test/lifecycle.test.ts) · [Bonus cases](test/bonuses.test.ts) · [CI](https://github.com/punith26006/tomato-live/actions/runs/51501834321)

## Security and scoring

JWT checks algorithm, issuer, audience and expiry. Routes enforce scope and ownership. Prisma parameterizes queries. Payments verify exact body bytes and use constant-time comparison. Public request limits, input DTOs, CORS, SSE cleanup and provider allowlisting were reviewed. The shared competition payment fixture and evaluator actor hook are intentional sandbox surfaces. Keep data synthetic and the database private. Caddy denies public metrics. Local npm production dependency audit reported zero vulnerabilities. The credential-format scan covered all 13 revisions through the final tested code and the staged documentation. It found zero matches or tracked production environment files. The ignored environment file was checked for Gemini presence by returning booleans only.

The original production images had high and critical advisories in Alpine, Debian and bundled executables. The API now uses a distroless runtime without npm, the Alpine stages install available distribution patches, and PostgreSQL's startup privilege drop uses Alpine's `su-exec`. Native CI verified the patched service images on both platforms. Docker Scout reported the following AMD64 results for the release. Its database and package matching determine the count.

| Image | High or critical findings | Critical | Basis |
| --- | ---: | ---: | --- |
| API and worker | 0 | 0 | Built image |
| Redis | 0 | 0 | Built image |
| PostgreSQL | 37 | 4 | Layer/history tooling still identifies upstream `gosu`. The live path resolves to `su-exec`. Scanning the exported merged filesystem returned 0 high and 0 critical. |
| Caddy | 21 | 0 | Built image. The reports identify curl, BusyBox, musl and Go dependencies. The HTTP proxy and certificate-management path should be checked again when patched upstream images are available. |

The image scan was local AMD64, with native ARM64 build and functional smoke in CI. The build and migration target retains development tooling for its one-shot job. Fresh image scanning and review of the residual proxy advisories belong in release maintenance. [Production stages](Dockerfile) · [Production services](docker-compose.prod.yml)

| Official area | Engineering assessment | Evidence still needed live |
| --- | --- | --- |
| API and auth · 10 | Ready for evaluator smoke. | Public Swagger, exact actor response and token checks. |
| State and idempotency · 15 | Real DB tests passed. | HTTPS lifecycle, replay and cancellation. |
| Location store · 10 | Redis and freshness tested. | Public GPS and offline behavior. |
| Parallel dispatch · 20 | Transaction invariants covered. | Constrained and live workload latency and correctness. |
| Tracking and ETA · 15 | Streaming and restart evidence. | Public HTTPS stream, updates and reconnect. |
| Payment · 10 | Exact-byte and replay checks pass. | Official sandbox signing fixture on deployment. |
| AI · 10 | Grounded reads and fixture coverage. | Hosted Gemini tool calls. |
| Engineering · 10 | Release tooling, CI and runbook. | Account, resource and restart gates. |
| Bonuses · up to 30 | Implemented and exercised locally. | Each bonus demonstrated live before claiming it. |

No official score is claimed. The project score is capped at 100 including bonuses. Tomorrow's candidate is the Mumbai Ubuntu ARM64 t4g.small with Standard CPU credits, 40 GiB encrypted gp3, and one retained IPv4. The estimate is **$34.40** through January 31. Account eligibility and explicit approval are required before creation. [Exact deployment checklist](DEPLOYMENT.md#december-25-deployment-checklist)

## December 25 decision

**GO for an approval-gated deployment trial. NO-GO for submission until the public gates pass.** The test suite, both native container builds, persistence, recovery, backup, isolated restore, rollback and local HTTPS all passed. All four dispatch configurations completed a 300-order constrained run at least once with zero business-invariant violations. The successful default repeat took 138.1 seconds. Other default runs and every two-core burst reported a client timeout or database 503. The final soak delivered 600 of 600 in 1,804.5 seconds, with zero invariant violations, zero due outbox rows and zero remaining SSE connections at the final samples. Aggregate used memory peaked at 348.9 MiB. Four local CPUs at the same memory caps cut create p95 from 4.67 seconds to 355 ms on the default workload and delivered the 300-order burst in 46.5 seconds. Treat the first live workload with flags off and accrued CPU credits as a capacity gate. If it shows repeated errors, use the separately approved non-burstable Azure option or hold the submission. [Resource results](BENCHMARKS.md) · [AWS and Azure budgets](DEPLOYMENT.md)

The two unresolved Day 2 items are hosted Gemini and the account-specific AWS preflight. Create the replacement key in an explicitly Free Tier project after revoking the earlier shared key. Save it privately in the ignored `.env`; configure `.env.production` on the approved VM. Verify the AWS Free Plan, balance, expiration, eligible Ubuntu ARM64 image and `t4g.small` selection in Mumbai, then confirm the encrypted gp3 and retained IPv4 are available without upgrading. The alternative is an eligible Azure for Students subscription in Central India with a **$62.11** forecast, including a contingency. Each provider requires explicit approval for the exact resource set. [Gemini setup](README.md#configure-gemini-free-tier) · [Read-only AWS preflight](DEPLOYMENT.md#read-only-account-preflight) · [Azure backup](DEPLOYMENT.md#azure-for-students-backup)

After approval, pin the reviewed revision, restrict ingress, add the environment, issue and test the IP certificate, migrate and start the containers. Verify the live link, official contracts and hosted tools from an independent client. Then run the evaluator workload, check PostgreSQL invariants and recovery, and record credit burn, public certificate renewal and the final live score evidence. Final submission and the solo attestation remain manual. [Deployment sequence](DEPLOYMENT.md#december-25-deployment-checklist) · [Submission draft](SUBMISSION.md)
