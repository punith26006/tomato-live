# Public deployment verification

December 25, 2026. The owner provisioned one AWS EC2 instance in Mumbai and initially deployed `a0ababd`. The production checkout is `ac2d703` with the hardened ARM64 proxy. The application image retains the runtime built from `8c78cd9`. The following results came from that host or from an external client over public HTTPS.

| Deployment evidence | Recorded result |
| --- | --- |
| Host | Ubuntu 24.04.5 LTS ARM64 on `t4g.small`, 2 vCPUs in Standard credit mode, 1,834 MiB usable RAM, 2,047 MiB swap, and 8.2/38 GiB root disk used at the later check. EC2 showed the 40 GiB EBS root volume encrypted. |
| Public origin | [API](https://15.252.32.182) · [Swagger](https://15.252.32.182/docs) · [Readiness](https://15.252.32.182/health/ready). External HTTPS returned 200 and verified the IP SAN with the ordinary trust store. HTTP returned permanent redirect. Both API and Swagger loaded in Chrome Incognito. |
| Ingress and persistence | Security group ingress exposes TCP 80/443 and scopes TCP 22 to one IPv4 `/32`. No published database or Redis port. Named PostgreSQL and Redis volumes, Redis AOF with `noeviction`, startup and restart policies, and Docker logs limited to three 10 MiB files per container. |
| Certificate | Let's Encrypt IP certificate expires January 1, 2027 at 02:04:40 UTC. Certbot timer is enabled. An independent staging renewal ran its deploy hook successfully on the hardened proxy. The hook wrote Caddy info messages to stderr and Caddy logged `load complete`. The first actual unattended renewal is still unobserved. |
| Evaluator | Before enabling the public hook, PostgreSQL had zero actors, orders and payments. Env file mode 600 and Git ignore verified. The route retains the documented per-request role bounds and 12 requests/minute/IP, with a shared Redis budget of 30,000 issued actors per 24-hour window. |
| AWS billing | Billing showed the account on Free Plan, estimated **$100.00 remaining / $0.00 used**, and AWS Free Tier promotional credit expiring December 25, 2027. The earlier account plan end date was June 25, 2027. Billing estimates update approximately daily. The January 31 forecast is **$34.40** with contingency. |

## External functional tests

- Customer, restaurant and rider tests covered JWT and ownership, idempotent creation, rejected transitions and payment gating, signed payment replay, payload tampering, paid delivery, GPS, heartbeat, changing ETA and reconnect. GPS request to the matching SSE frame took **204 ms**. After delivery the new stream had ETA zero. A separate short-lived admin JWT returned a matching stored order through public HTTPS. The owner chose to keep optional admin password login disabled, and the password endpoint returned 401.
- The final public OpenAPI document exposed all ten required HTTP methods. A separate public order rejected reuse of the idempotency key with a changed total, denied cancellation by a different customer, accepted cancellation by the owner and rejected reactivation. Reading the order returned its persisted terminal state.
- The closer rider received the first offer. With the first offer deliberately left open, the fallback arrived **30.6 seconds after READY**, and late acceptance returned `409 OFFER_EXPIRED`. Parallel acceptance of the same valid offer returned the same assignment. A closer rider absent for **62.3 seconds** was skipped. Two simultaneous READY orders assigned to different capacity-one riders and both delivered.
- Production Gemini `gemini-3.5-flash-lite` ran with a 15-second deadline, five requests/minute and forty/day. Both official support questions and both overdue ops fixtures returned `llm_tools`. Support grounding matched order status, rider coordinates, GPS timestamp and ETA. Ops fixtures returned `PAYMENT_PENDING` and `RESTAURANT_DELAY` while touching only the smoke order's promise time and restoring it afterward. The validated provider log showed `get_delay_reason` for each delay call and `get_order_status`, `get_order_eta` and `get_rider_location` for the location question. Another customer received HTTP 404.
- Both worker replicas were healthy and processed dispatch work. PostgreSQL allows 40 connections with Prisma bounded to eight per process. Three external runs delivered 300/300 orders apiece with both dispatch flags off, zero recorded business invariant violations and zero due outbox events at the final snapshots. The second observed 12 expiry retries from the prior cohort's remaining GPS presence. The first and third provide isolated latency results. [Run data and resource samples](BENCHMARKS.md#december-25-public-https-baseline)

## Live bonuses and final rollout

- Batching-only, surge-only and both-on each delivered 300/300, with zero observed duplicate assignments, capacity violations, duplicate payments, lost orders or unresolved request timeouts. A compatible pair shared one capacity-two rider, at 1.747 km estimated saving and zero detour. A pickup outside the batching threshold went to a farther idle rider with no batch plan.
- A public controlled wave created six jobs in a hot zone and one earlier job in a cold zone. On the deployed snapshot the hot zone ranked first. With two worker replicas, Redis counters increased from 7 ranked and 6 boosted to 14 ranked and 12 boosted. All seven orders delivered. Surge bias is capped at 12 seconds and applies within the relay's due claim. Parallel job processing can finish in a different order. [Ranking](src/surge.ts) · [Relay](src/worker.ts)
- The public rate check gave twelve HTTP 201 responses for empty actor requests, then HTTP 429 with a 59-second `Retry-After`. It returned to 201 after that window and created no actors.
- Evaluator, batching and surge are enabled on the API and both healthy workers. A final public simulator smoke delivered 5/5 in 12.8 seconds with zero recorded assignment or capacity violations and an 89 ms matching GPS-to-SSE p95 from four samples.

## Security and release evidence

CI passed 23 integration tests and native AMD64 and ARM64 production smoke for application commit `8c78cd9`. The production npm audit reported zero advisories in CI. A credential-format search through all 20 tracked revisions at that check returned no matches. This search used known private-key and API-key formats. All three CI jobs also passed for proxy commit `ac2d703`. [Application CI](https://github.com/punith26006/tomato-live/actions/runs/51793710889) · [Proxy CI](https://github.com/punith26006/tomato-live/actions/runs/51796449081)

The original deployed ARM64 Caddy 2.11.9 image had **0 critical** and **21 high-severity package findings across 19 advisories** in Docker Scout. The hardened ARM64 image removes unused `curl` and its package dependencies and has **0 critical and 12 high findings across 10 advisories**. The release transferred the exact scanned image and checked its digest before recreating just Caddy. Caddy config validation and readiness passed. The remaining packages are BusyBox, musl, go-jose, klauspost/compress, Go x/net and the Go standard library. [Caddy package line](https://hub.docker.com/_/caddy) · [Upstream patch status](https://github.com/caddyserver/caddy/issues/8554)

| Security boundary | Source and observation |
| --- | --- |
| JWT, roles and tenant scope | HS256 with issuer/audience and validated roles. Short-lived admin JWT returned the persisted order. Disallowed customer access gave 404 and anonymous internal metrics gave 401. Public Caddy blocks `/metrics` and the live check saw no allow-origin response for an unlisted origin. The API trusts one proxy hop and is not publicly bound. [Auth](src/auth.ts) · [Proxy configuration](deploy/Caddyfile.ip) |
| Signed payment and SQL | Raw bytes and timestamp are checked before business changes. Event IDs and a partial uniqueness constraint protect replay under concurrency. User-controlled IDs used in raw reads are bound parameters, and body fields flow through DTO validation. [Payments](src/payments.ts) · [Database](prisma/schema.prisma) · [DTOs](src/contracts.ts) |
| AI tool authorization | Gemini receives the question and tool declarations. The API enforces allowed tool names and empty arguments, rechecks the order's ownership, and assembles the response from its own facts. Global Gemini limits can be consumed by valid requests, so the grounded fallback covers exhausted quota. The endpoint remains limited per caller. [Provider](src/ai-provider.ts) · [Support](src/support.ts) |
| Remaining exposure | The public evaluator intentionally issues credentials for synthetic actors. Limits constrain request frequency and actors per day. They allow evaluation traffic and do not bound lifetime synthetic orders. One host, one IP and local volumes remain shared failure points. The application and worker run as non-root. The proxy service has read-only certificate and ACME mounts. [Compose](docker-compose.prod.yml) |

## Production recovery

- The pre-release archive restored into a separate database before evaluator activation. The later mode-600 archive was 1,294,992 bytes and restored **1,506 orders**, matching the production count at backup.
- Stopping both workers expired the heartbeat. Public readiness returned **503 `WORKER_UNAVAILABLE`** around 12.8 seconds into polling. PostgreSQL retained one unprocessed dispatch. Restarting the workers returned readiness **200** after 1.4 seconds of polling and the queued order delivered. A parallel accept returned the same assignment, and a duplicate delivery transition returned 409.
- Redis shutdown returned public **503 `DEPENDENCY_UNAVAILABLE`** in 173 ms of polling. Restart recovered readiness **200** in 1.2 seconds of polling. The actor budget survived AOF and the order stayed delivered.
- After API restart, a separate public SSE reconnect read the recovery order as `DELIVERED` with ETA zero. PostgreSQL still contained one accepted offer, one applied payment and zero due dispatches for that order. The first client read saw only the SSE retry hint, so the follow-up parsed a complete tracking frame.

The in-place release preserved existing volumes. No billable resources were added during verification. [Backup and rollback](DEPLOYMENT.md#backup-and-rollback)

## Operating limits

The EC2 console verified Standard mode. The CloudWatch view did not expose readable before/after CPU credit data. The first unattended certificate renewal is still due. The release has a single-host availability limit and relies on the Free Plan and remaining credits. [AWS metric definition](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-performance-instances-monitoring-cpu-credits.html) · [Daily checklist](DEPLOYMENT.md#daily-checklist-through-january-31)

[Exact API contracts](CONTRACTS.md) · [Release tooling](scripts/release.sh) · [Historical evidence](BENCHMARKS.md)
