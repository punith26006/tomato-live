# Day 5 deployment preflight · December 25, 2026

**NO-GO for submission.** The release is prepared for an approval-gated deployment. AWS currently blocks access to the Mumbai EC2 service, and the replacement Free Tier Gemini key is missing. Public URL, Swagger URL, production health, live workload, business invariants and recovery evidence are pending. No cloud resources were provisioned.

## Release and repository

The baseline local and remote `main` were identical at `ed7336fab6c2cf46167817eada31f551dbb6ac5a`. The documentation-only changes on that revision followed code commit `29c4b07`, whose CI passed 22 tests and all three jobs including native AMD64 and ARM64 production smoke. The 14 baseline commits show genuine implementation and verification on December 21, 22, 23 and 24 IST. Day 5 changes extend verification and document the account checks. [Baseline CI](https://github.com/punith26006/tomato-live/actions/runs/51504607863) · [Day 4 evidence](DAY_4.md)

Day 5 TypeScript compilation passed. Against disposable PostgreSQL 16 and Redis 7.4 containers, all three migrations applied and **22/22 tests passed across three suites** in 27.66 seconds. The expanded HTTP smoke passed all four roles, invalid and missing JWT, access scope, payment gating and tamper rejection, replay, movement and ETA, a heartbeat and reconnection. It observed a **16 ms** local GPS-to-SSE sample. Location support, delay support and an overdue `PAYMENT_PENDING` fixture all reported `grounded_fallback`. The optional ops path restored its synthetic promise time. The 8-rider, 12-order rehearsal delivered **12/12 in 12.9 seconds**, with zero invalid status histories, orphaned reservations, double assignments, capacity violations, duplicate payment effects or due outbox rows. [Smoke](scripts/smoke.mjs) · [Simulator](scripts/simulate.mjs)

The Gemini key presence check returned false. The provider now logs the validated tool names separately from the readers executed by the support service. It does not log the prompt, tool arguments, upstream body, or credentials. Google documents Free Tier input and output for Gemini Hydrogen. Project-specific quota and genuine execution still need a replacement key and a successful request. [Provider](src/ai-provider.ts) · [Gemini pricing](https://aistudio.google.com/docs/pricing#gemini-4-hydrogen)

## Hosting decision and budget

The signed-in AWS Console Home showed $100.00 and an end date of June 25, 2027 for the Free Plan. The Free Tier dashboard independently showed $100 remaining. The general Credits view listed zero active redeemable credits. Use the Free Tier balance for this assessment and confirm exact service coverage when EC2 access is available. The standard Mumbai EC2 service link and the launch preview redirected to **Complete your account setup**. The redirect identifies incomplete registration or a Free Plan restriction as possible causes. AMI selection, storage, networking and actual launch eligibility are unverified. [AWS Free Plan terms](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html) · [AWS account activation](https://docs.aws.amazon.com/accounts/latest/reference/getting-started.html)

| Option | Proposed resources | Dec 25–Jan 31 credit estimate | Eligibility |
| --- | --- | ---: | --- |
| AWS primary | Mumbai Ubuntu 24.04 ARM64 `t4g.small`, 2 vCPU and 2 GiB, Standard CPU credits, encrypted 40 GiB gp3, one retained Elastic IPv4 | **$34.40**, including $3 backups and $12 contingency. **$65.60** projected remaining | Public Free Tier SKU listed. Account launch preview blocked. |
| Azure backup | Central India Ubuntu 24.04 ARM64 `Standard_D2pls_v6`, 2 vCPU and 4 GiB, E4 LRS 32 GiB disk, one Standard static IPv4 | **$62.11**, including $2 disk operations, $3 backup and $12 contingency. **$37.89** left if $100 is available | Public rates checked. Active Azure for Students subscription, balance, capacity and quota require verification. |

The AWS recurring rate is approximately $0.51/day before backup and contingency. The calculation covers 38 days and 912 hours. It assumes local rotated logs, basic monitoring and egress below the included allowance. Expect ₹0 out of pocket only after confirming credit coverage and keeping the Free Plan. The plan ends at expiry or credit exhaustion. Choose a single provider, and obtain approval for the exact eligible configuration before provisioning. [Rates and launch steps](DEPLOYMENT.md)

The Day 4 2 GiB profile fit in memory. The default two-core workload completed 300 orders in 138.1 seconds on its successful repeat. Other two-core attempts hit database timeouts. Four CPUs with the same memory caps improved create p95 from 4.67 seconds to 355 ms. The 30-minute constrained soak delivered 600 orders with zero assignment, capacity or duplicate payment violations. These are local data. EC2 Standard CPU credits are a live capacity risk. [Measured results](BENCHMARKS.md)

## Scoring and evidence matrix

The official project maximum is 100 including up to 30 bonus points. The final competition score is split evenly between the project and the walkthrough. The table records engineering evidence. The competition requires working public endpoints to award mandatory credit.

| Category and official weight | Source | Status and verified evidence | Required live evidence |
| --- | --- | --- | --- |
| M1 · Auth and API design · 10 | [Auth](src/auth.ts), [API structure](src/app.ts), [DTOs](src/contracts.ts) | Implemented and verified in CI. JWT roles and ownership, validation, normalized errors and Swagger. | Four roles, public exact hooks, ownership and errors. |
| M2 · State and idempotency · 15 | [Orders](src/orders.ts), [Schema](prisma/schema.prisma) | Implemented and verified in CI. Concurrent create, payload conflict, cancellation, payment gate and delivery. | Execute legal and rejected transitions, verify exact replay. |
| M3 · Location store · 10 | [Redis location scripts](src/locations.ts) | Implemented and verified in CI. Redis GEO, atomic updates, stale coordinates and offline filtering. | Five-second public GPS, nearest selection, real 60-second silence. |
| M4 · Dispatch concurrency · 20 | [Dispatch](src/dispatch.ts), [Worker](src/worker.ts), [Outbox](src/outbox.ts) | Implemented and verified in CI. Capacity, stale offers, duplicate jobs and durable recovery. Local throughput shows tail latency and intermittent timeout risk. | Expire and retry an offer, exercise parallel acceptance and workload, check DB. |
| M5 · Tracking and ETA · 15 | [Tracking](src/tracking.ts), [ETA](src/eta.ts) | Implemented and verified in CI. Caddy SSE heartbeat and location, snapshot and zero delivered ETA. | Public certificate, moving GPS, changing ETA, reconnect. |
| M6 · Payments · 10 | [Webhook verification and application](src/payments.ts) | Implemented and verified in CI. Raw body signature, replay, amount checks and order gate. | Official fixture, rejected tampering and durable replay protection. |
| M7 · Grounded AI · 10 | [Support](src/support.ts), [Provider](src/ai-provider.ts) | Implemented and verified in CI for authorized lookup, provider protocol fixtures and grounded fallback. Genuine tool execution is blocked. | Confirm live hosted location and delay tool selection, and verify overdue classification from stored facts. |
| G1 · Dispatch tests | [Integration and bonuses](test/) | Implemented and verified in CI with real PostgreSQL and Redis. | Confirm relevant concurrency behavior through the deployed API. |
| G2 · Simulator | [Simulator](scripts/simulate.mjs) | Implemented and verified locally. Historical 200-order run and 300-order comparisons. | Report the external 100-rider, 300-order run and post-run invariants. |
| Engineering · 10 | [CI](.github/workflows/ci.yml), [Compose](docker-compose.prod.yml), [Release wrapper](scripts/release.sh) | Implemented and verified in CI for builds, restore, readiness and SSE. Local rollback worked. | Verify production host configuration, HTTPS, renewal, persistence, recovery and credit use. |
| Bonus · Route-aware batching | [Planner](src/batching.ts), [Tests](test/bonuses.test.ts) | Implemented and verified in CI. Local controlled pair and incompatibility checks. | Demonstrate compatible and incompatible routes. Document estimated geography. |
| Bonus · Surge awareness | [Ranking](src/surge.ts), [Tests](test/bonuses.test.ts) | Implemented and verified in CI. The local two-worker fixture ranked the hot job first in three waves. | Demonstrate priority, bounded age effect and normal demand recovery. |
| Bonus · Rate limiting | [Guard](src/auth.ts), [Tests](test/lifecycle.test.ts) | Implemented and verified in CI. Atomic windows, 429, TTL and safe failure. | Verify through Caddy and check evaluator traffic. |

The [live record](LIVE_VERIFICATION.md) lists exact execution gates and separates pending public results from historical verification. The [submission draft](SUBMISSION.md) stays provisional until those checks pass. The [walkthrough](INTERVIEW_GUIDE.md) prepares the three official questions and a timed code-reading exercise.
