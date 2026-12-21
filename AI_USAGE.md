# AI usage

Codex assisted with the Day 1 implementation and review. It generated the NestJS API, Prisma schema and initial migration, Redis GEO ingestion, BullMQ dispatch and outbox, tracking and support modules, tests, CI configuration, and project documentation. An early SQLite draft was discarded after npm access was established and the requested stack became available.

Codex used the NestJS, Prisma, BullMQ, and OpenAI developer documentation while implementing the API and tool calling. It inspected changes, ran local checks, and used real PostgreSQL and Redis for integration verification. Results are recorded in the Day 1 report.

No human code review or walkthrough is recorded yet. The author should review the assignment transaction, database-time expiry boundary, webhook bytes and idempotency, and outbox recovery before signing the competition attestation.
