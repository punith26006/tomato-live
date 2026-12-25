# AI usage

On December 25 Codex compared shared and fractional CPU profiles, traced Prisma transaction acquisition failures, and reduced redundant order reads under PostgreSQL locks. Codex added evaluator safeguards and per-replica worker heartbeat checks, ran local and public tests, and recorded the ARM64 proxy scan. The public application used Gemini `gemini-3.5-flash-lite` in Free Tier. Both support questions and both ops fixtures used tools selected by the live model. Provider-mock and fallback results are recorded separately. [Timing investigation](BENCHMARKS.md#day-5-transaction-timeout-investigation) · [Live evidence](LIVE_VERIFICATION.md#external-functional-tests)

On Day 4 Codex reviewed evaluator contracts and concurrency, ran local and CI checks, added production release and recovery checks, and drafted the source-grounded interview guide. Hosted provider evidence is recorded separately from test fixtures and deterministic support.

On Day 3 Codex implemented and reviewed route search, workload checks, surge ranking, the dispatch relay integration, regression fixtures, and benchmark instrumentation. For the walkthrough, trace a second-order offer through the locked capacity check, then explain how the surge score changes which order enters the dispatch queue first.

Codex assisted with the Day 1 implementation and review. It generated the NestJS API, Prisma schema and initial migration, Redis GEO ingestion, BullMQ dispatch and outbox, tracking and support modules, tests, CI configuration, and project documentation. An early SQLite draft was discarded after npm access was established and the requested stack became available.

Codex used the NestJS, Prisma, BullMQ, and OpenAI developer documentation while implementing the API and tool calling. It inspected changes, ran local checks, and used real PostgreSQL and Redis for integration verification. Results are recorded in the Day 1 report.

No human code review or walkthrough is recorded yet. The author should review the assignment transaction, database-time expiry boundary, webhook bytes and idempotency, and outbox recovery before signing the competition attestation.

On Day 2 Codex assisted with Read Committed and lock ordering, outbox recovery and polling, GPS timestamps, streaming admission, Gemini/Groq Responses adapters, operational and API documentation, real dependency integration tests, workload measurements, and deployment preparation. Provider documentation informed the request adapters. A mocked native function response is recorded as a fixture; an actual provider call, if available, is reported separately in Day 2 verification. The author should trace the transaction and outbox tests and review cloud approval and secret handling before the walkthrough.
