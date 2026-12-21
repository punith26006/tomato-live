# Day 1 · December 21, 2026

The Day 1 vertical slice takes a paid order from `PLACED` to `DELIVERED` using the requested NestJS, PostgreSQL, Prisma, Redis, and BullMQ stack. Docker Desktop's engine was unavailable on this machine. Local verification used PostgreSQL 16 and Redis 7 in the existing Ubuntu WSL instance.

`572114c` commits the verified backend, database migration, infrastructure configuration, test suite, and simulator.

## Requirements and evidence

| Requirement | Evidence | Remaining verification |
| --- | --- | --- |
| M1 Authentication, roles, validation, error shape, docs | API tests verified missing-token and cross-owner rejection, invalid coordinates, and request IDs in errors. Local Swagger returned HTTP 200. | Expired JWT, admin login, and live docs smoke test |
| M2 State machine, idempotency | Eight parallel creates with one key produced one order. A changed payload conflicted. Tests completed all delivery states and rejected acceptance before payment. | Cancellation and terminal-state race coverage |
| M3 Efficient rider locations | Redis GEO, latest location TTL, and server-side receipt timestamps. Integration tests verified valid pings, invalid coordinate rejection, and nearest selection. | Explicit offline and reordered-ping tests |
| M4 Async dispatch and assignment | A READY order waited for the worker. Two workers processed the queue. Eight concurrent accept calls recorded one assignment. Capacity stayed at one in the contention test. The expired offer returned 409 and the next rider received it. | Worker termination and duplicate-delivery fault injection, natural 30-second end-to-end timer |
| M5 Live updates and ETA | Authenticated SSE test observed snapshot, rider movement, pickup, delivery, and zero ETA when delivered. | Live reverse proxy, reconnect and slow subscriber tests |
| M6 Signed, idempotent payments | Tests rejected modified bytes, stale timestamps, wrong secrets, and invalid amounts. Parallel valid retries applied payment once. | Live test signing and broader refund/cancellation policy if needed |
| M7 Grounded support | Real order lookup, overdue payment classification, and deterministic response tested. A simulated native function-call response exercised the allowlisted tool path. Cross-customer support access was denied. | Live provider credential, model verification and more delay-classification cases |
| G1 Concurrent integration tests | Day 1 suite covers duplicate order creation, duplicate payment, and contested dispatch. | Fault recovery and broader coverage |
| G2 Simulator | Delivered 200 orders with 100 riders in 49.1 seconds. The client observed zero assignment or capacity violations. | Evaluation-sized and larger measurements |
| Bonus rate limiting | Redis-backed actor-scoped limits are implemented. | Load isolation and explicit 429/Retry-After test |
| Bonus batching and surge | Pending. | Design and validate behavior without changing the mandatory nearest-rider rule |

## Executed checks

- `npm run build` passed with strict TypeScript.
- `npm run db:deploy` applied the initial migration to local PostgreSQL.
- `TOMATO_INTEGRATION=1 npm test` passed all four tests across two suites using real PostgreSQL and Redis. The test model endpoint was stubbed.
- `npm audit --omit=dev` reported zero production dependency advisories after updating the pins. The full audit still reported moderate advisories in the Jest dependency tree. The production Docker target prunes development packages.
- `/health/ready` returned healthy PostgreSQL and Redis, and `/docs` returned HTTP 200.
- `npm run simulate` passed the default workload. Raw measurements and methodology are summarized in [BENCHMARKS.md](BENCHMARKS.md).

## Code map and walkthrough

- `src/orders.ts` and `src/payments.ts` show how a shared order lock coordinates state transitions with payment. Explain why the raw webhook body matters and why a valid retry must not add another payment.
- `src/dispatch.ts` shows why reading capacity under the rider row lock makes competing decisions safe. Trace which conditions are rechecked on accept and why the database clock decides expiry.
- `src/worker.ts` and the migration show what survives a crash between committing READY, publishing a job, and processing it. Explain the difference between queue delivery and the business transaction.
- `src/locations.ts` and `src/tracking.ts` show how a 5-second ping changes ETA without a PostgreSQL write. Explain how reconnect snapshots and TTL-based offline detection work.
- `src/support.ts` shows how the model chooses tools and the service renders from verified facts. Explain how an unavailable provider and an unknown ETA appear in responses.

## Next session

Start with concurrency fault injection and authorization edge cases. Then exercise the full dispatch workload and investigate latency against the sub-second target. Keep subsequent commits tied to actual work on the days it occurs. The public GitHub repository, persistent hosting, live model credentials, and competition submission are separate milestones.
