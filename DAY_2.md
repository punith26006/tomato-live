# Day 2 verification · December 22, 2026

Tomato Live delivered 300 of 300 orders in a 127.3-second local run with two workers. PostgreSQL recorded zero double assignments, duplicate payment effects or capacity violations. The Day 2 changes preserve the evaluator routes and add stronger worker recovery, tracking admission and a Gemini tool-selection integration. The application has yet to be deployed publicly.

## Competition status

| Requirement | Status | Evidence |
| --- | --- | --- |
| M1 · JWT, roles, validation, errors and docs | Implemented and verified in CI | [AccessGuard](src/auth.ts), [controllers and Errors filter](src/app.ts), [OpenAPI](src/api-docs.ts). Ownership, missing credentials, payload limits, contract and error checks. The local benchmark used an admin login to scrape metrics. |
| M2 · Lifecycle and idempotent creation | Implemented and verified in CI | [OrdersService](src/orders.ts), [database migrations](prisma/migrations). Paid delivery smoke, illegal transitions, duplicate creation and cancellation contention. |
| M3 · Efficient GPS and offline detection | Implemented and verified in CI | [LocationsService](src/locations.ts). GEO nearest candidates, atomic updates, stale and future timestamps, concurrent writes and offline TTL exclusion. |
| M4 · Dispatch concurrency and expiry | Implemented and verified in CI | [DispatchService](src/dispatch.ts), [atomic and lock helpers](src/common.ts), [worker](src/worker.ts). Capacity two in the local workload, expiry and reassignment, restart, redelivery and cancellation races. |
| M5 · Live SSE and ETA | Implemented and verified in CI | [TrackingService](src/tracking.ts) and [ETA](src/eta.ts). Private streams, connection caps, matching GPS update, ETA changes and final ETA zero. |
| M6 · Signed payment and replay protection | Implemented and verified in CI | [PaymentsService and signature check](src/payments.ts). Signature checked on raw HTTP bytes, stale/invalid signatures rejected, repeat valid events acknowledge with one payment effect and accepted orders require payment. |
| M7 · AI support and delay reasons | Partially implemented | [AiProvider](src/ai-provider.ts) and [SupportService](src/support.ts). Gemini native tool-selection adapter passes fixture tests and grounded fallback works with real application data. A successful request to the hosted model is pending a replacement free-tier key. |
| G1 · Race integration tests | Implemented and verified in CI | [Integration suite](test/lifecycle.test.ts) uses PostgreSQL, Redis, HTTP and workers. |
| G2 · Simulator | Implemented and verified locally | [Simulator](scripts/simulate.mjs) defaults to 100 moving riders and 200 orders. Day 2 used 300 orders with the 120-second creation window. [Benchmark measurements](BENCHMARKS.md) |
| Bonus · Route-aware batching | Not implemented | The active workload counts two slots where configured. Route-compatible assignment is absent. [DispatchService](src/dispatch.ts) |
| Bonus · Surge-aware assignment | Not implemented | Dispatch prioritizes eligible riders by pickup distance. [DispatchService](src/dispatch.ts) |
| Bonus · Rate limiting | Implemented and verified locally | [Redis limits](src/auth.ts), [long-lived connection limits](src/tracking.ts). Public verification pending. |

**Working estimate · 90/100, plus 0/30 verified live bonus.** The official weights and conservative estimates are below. The estimate reflects local behavior and CI engineering evidence. Official evaluation requires the public URL and independent execution.

| Area | Official points | Evidence-based estimate |
| --- | ---: | ---: |
| API and auth | 10 | 10 |
| Order state and idempotency | 15 | 15 |
| Location store | 10 | 10 |
| Dispatch under concurrency | 20 | 20 |
| Real-time tracking and ETA | 15 | 14 |
| Payment | 10 | 10 |
| AI support | 10 | 4 |
| Engineering | 10 | 7 |
| Total | 100 | 90 |

## Verification record

- Day 1 source baseline against freshly migrated PostgreSQL and Redis passed **2 suites, 4 tests**. The final Day 2 build and fresh-schema test run passed **2 suites, 8 tests** in **18.501 s**. The extended suite first caught an oversized JSON request returning 500. After the error mapping fix, the same test verified a 413 in the documented envelope and parallel SSE admission.
- The Day 2 suite checks concurrent eligible and wrong-rider accept, repeated accept, the last free rider slot, cancel-versus-accept, accept just before expiry, reject and reassign after expiry, idempotent payments, and a worker restarting with a pending and previously claimed publication. Database state is checked after races. Lost acknowledgement is exercised through equivalent redelivery. The process-death gap is represented by claiming without publishing and expiring the lease in the fixture. A literal process kill at the publication instruction remains unverified.
- The support suite covers both official questions, unavailable or missing location, late restaurant and payment, unauthorized and unknown orders, delivery, invalid tool calls, timeouts and retried provider failures. The seeded provider response goes through the same argument validation and tool execution as a real Gemini response.
- The smoke verified the public route layout, Swagger JSON, paid lifecycle, order and payment retries, live SSE ETA updates and both support answers with AI off. Setup used localhost and a synthetic webhook secret. [Exact request, response and header contracts](CONTRACTS.md)
- A separate test instance accepted the first public evaluator call and returned 429 with `Retry-After` on the second under a one-request Redis budget. It verified the exact actor envelope and the typed SSE event documentation at `/openapi.json`.
- `npm audit --omit=dev --audit-level=high` returned **0 vulnerabilities**. Secret-format scanning found no matching tracked payloads. Actual account secrets belong in ignored environment files. The deployer must configure the competition webhook value out of band.
- Production Compose passed local configuration validation with synthetic settings. Docker Desktop's Linux daemon was unavailable locally. GitHub Actions **passed all three jobs** for `444b308`. Integration passed all **8 tests**. Both AMD64 and native ARM64 built the runtime and migration images, passed the Caddy-routed smoke, confirmed the app runs with a non-root user and no Jest, returned readiness 503 while Redis was down, and repeated the smoke after Redis recovered. Matching GPS-to-SSE samples were 4/4 ms on AMD64 and 6/5 ms on ARM64. HTTPS certificate issuance and EC2 performance remain unverified. [Day 2 CI run](https://github.com/punith26006/tomato-live/actions/runs/50971842898)

The public actor hook is intentionally unauthenticated while enabled. Per-source limits and actor caps constrain each request. Distributed clients can still consume resources, and test actors accumulate. Use an isolated evaluator database. The single host is a failure domain. The worker readiness pulse is shared across workers and indicates at least one relay is progressing. Pub/Sub events are ephemeral. SSE limits apply to one API process, slow clients are disconnected, and reconnection uses the current snapshot. ETA uses straight-line distances with an assumed road multiplier and fixed average speed. A timestamp-free GPS sender has receipt-order semantics.

## AI provider selection

| Provider | Documented availability | Day 2 decision |
| --- | --- | --- |
| Gemini Interactions | Google lists free standard input and output for Gemini Hydrogen plus native function calling. Actual request quotas are per project and visible in AI Studio. | Selected. The application defaults to a 6-second deadline and caps shared upstream attempts at 5/minute and 40 per 24-hour window. Set lower limits when the project's quota is lower. [Pricing](https://aistudio.google.com/docs/pricing#gemini-4-hydrogen) · [Tool calling](https://aistudio.google.com/docs/function-calling) · [Quota](https://aistudio.google.com/docs/rate-limits) |
| Groq Responses | Native function calling. Its free table lists 10 requests/minute and 100 requests/day for `openai/gpt-oss-20b`. | Configurable backup. [Responses API](https://console.groq.com/docs/responses-api) · [Free limits](https://console.groq.com/docs/rate-limits) |
| OpenAI Responses | GPT-5 mini supports function calling at metered API rates. | Existing adapter retained. Available no-cost API credits remain unverified. [GPT-5 mini](https://developers.openai.com/api/docs/models/gpt-5-mini) |

The application sends the support question and tool declarations upstream. PostgreSQL rows and tool results stay in the app. Use synthetic evaluator data with Free Tier and keep the key in ignored local or host configuration.

### Follow-up grounding check

An isolated local PostgreSQL schema, Redis database, API and worker processed a paid test order through pickup. The order status, assigned rider and GPS timestamp were checked against real PostgreSQL and Redis state. Two more test orders had their promised deadline set in the past to exercise ops classification.

| Support question | Stored test state | Observed result |
| --- | --- | --- |
| Where is my order? | `PICKED_UP`, rider ping `17.3887, 78.4812` | Matched stored status, coordinates and timestamp. ETA 12 minutes. A different customer received 404. |
| Why is my order late? | Past promise, payment recorded, `ACCEPTED` | `RESTAURANT_DELAY` and `late: true`. |
| Why is my order late? | Past promise, no payment, `PLACED` | `PAYMENT_PENDING` and `late: true`. |

All three authorized responses reported `grounded_fallback`. The replacement credential was absent at the check, so hosted Gemini tool calling remains **blocked**. To close M7 provider verification, confirm the project is Free Tier, run both official questions on the same kinds of isolated data, and record successful upstream calls and matching order facts. [Secure configuration](README.md#configure-gemini-free-tier)

## 20-minute walkthrough

| Time | Walk through | Start here |
| --- | --- | --- |
| 0–3 min | The API authenticates customer, restaurant and rider requests. PostgreSQL keeps durable orders and payments. Walk one order through PLACED, signed payment, ACCEPTED, READY, PICKED_UP and DELIVERED. | [OrdersService](src/orders.ts), [payments](src/payments.ts) |
| 3–8 min | A lock on the order makes assignment, cancellation and expiry take turns. The rider lock makes reservations for the same last slot take turns too. Under Read Committed, the capacity query after getting that lock sees the last transaction's committed changes. A pending offer reserves capacity. After 30 seconds, acceptance consults database time and the next eligible rider can receive an offer. | [accept and process](src/dispatch.ts), [atomic and locks](src/common.ts) |
| 8–12 min | READY and its dispatch intent commit together. A worker leases an outbox row, sends it to BullMQ using that row's UUID, and can recover abandoned work after lease expiry. A repeated job sees the processed record or serializes under the order lock. PostgreSQL notifications wake idle relays while timed polling recovers missed signals. | [publishLater](src/common.ts), [claimOutbox](src/outbox.ts), [startWorker](src/worker.ts) |
| 12–16 min | Redis GEO finds nearby candidates without one database write per GPS ping. Each accepted ping refreshes a 60-second key. Tracking gets a fresh owned snapshot on connect and updates it through Redis, with periodic refresh for missed messages. The final delivered ETA is zero. | [LocationsService](src/locations.ts), [connect and snapshot](src/tracking.ts), [eta](src/eta.ts) |
| 16–18 min | The model selects a named tool. The API validates it, reads the authorized order, and constructs a reply from stored facts. Brief outages, bad calls and quota limits yield the deterministic fallback. Show which mode the API used. | [AiProvider](src/ai-provider.ts), [SupportService](src/support.ts) |
| 18–20 min | A single VM keeps operational cost low for this workload. Explain health versus readiness, Redis persistence, the measured memory numbers, CPU credits, and when to switch to the backup host. | [Runbook and official price sources](DEPLOYMENT.md), [benchmarks](BENCHMARKS.md) |

## Remaining Day 2 gates

1. Configure a fresh Gemini Free Tier key in ignored `.env` as `GEMINI_API_KEY` with `AI_PROVIDER=gemini`. [Google AI Studio API keys](https://aistudio.google.com/api-keys)
2. Verify both support questions return `llm_tools` using the smoke against an isolated instance, and record the model and successful modes without credentials.
3. Verify the Free Plan console permits the proposed Mumbai ARM64 Ubuntu `t4g.small` in Standard mode, a 40 GiB encrypted gp3 disk and one retained public IPv4. Get approval for that exact configuration before creating resources. The conservative projection through January 31 is **$35.93**, leaving **$64.07** of the reported $100 credit. [Detailed cost comparison and approval gate](DEPLOYMENT.md#read-only-account-preflight)
4. After approval and launch, run the public HTTPS smoke and then the 300-order workload on the actual host while tracking CPU credits, RAM, queue lag, connection counts and errors. Confirm the public evaluator hook, the exact webhook fixture and certificate renewal. Switch to Azure for Students if the AWS candidate fails resource or eligibility checks. Record live evidence before submission.
