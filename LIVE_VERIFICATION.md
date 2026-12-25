# Public deployment verification

**Status on December 25, 2026. Blocked before provisioning.** The Mumbai EC2 console redirected to account setup. The Free Tier dashboard displayed $100 remaining and Console Home showed a Free Plan end date of June 25, 2027. The current candidate and approval gates are in the [deployment runbook](DEPLOYMENT.md).

| Deployment evidence | Recorded result |
| --- | --- |
| Instance, host OS and public IPv4 | Pending account eligibility and explicit approval |
| Deployed commit and timestamp | Pending deployment |
| Public origin, Swagger and TLS chain | Pending deployment |
| M1–M7, bonuses, workload, resources and recovery | Pending verification on the public host |
| Hosted Gemini tool calls | Blocked by missing replacement Free Tier key |

## Run after approval

1. Record the provider, region, verified credit balance and expiry, AMI, instance size, Standard credit mode if using AWS, volume encryption, ingress rules, retained IPv4 and exact deployed Git SHA. Verify only TCP 80/443 are public and SSH is scoped to the operator. On the host check time synchronization, storage, Docker startup, container readiness, PostgreSQL and Redis persistence, environment file mode and worker heartbeat.
2. From another client open the HTTPS origin and `/docs`. Check certificate trust in the ordinary client trust store. On the VM verify Certbot's timer, dry-run renewal and Caddy reload. Record the certificate dates and test client result.
3. Run `TOMATO_URL=https://PUBLIC_IP TOMATO_SMOKE_HEARTBEAT=1 node --env-file=.env scripts/smoke.mjs` on that client. Supply the official test fixture through the environment. Optionally supply `TOMATO_SMOKE_ADMIN_PASSWORD` privately to check the admin role. Record test output without tokens or secrets. Confirm public readiness, routes and schemas, ownership, all roles, legal lifecycle, signed payment and replay, rider location, SSE, reconnect and ETA.
4. For M3/M4, create a separate synthetic pair of riders. Give both fresh locations with one closer. Keep pings flowing for the farther rider, stop the nearer rider's pings, and verify fresh assignment excludes the nearer rider after 60 seconds. For expiry, keep both riders online, allow the nearer offer to expire at 30 seconds, verify its late acceptance returns 409, then accept the next rider's offer. Check parallel acceptance and competing orders at capacity one and two without changing production time or credits.
5. For M7, confirm Gemini Free Tier project quota and enable `TOMATO_SMOKE_NATIVE_AI=1`. Add `TOMATO_SMOKE_VERIFY_OPS=1` with private database access to run the overdue classification. The script moves only its own synthetic order's promise time and restores it afterward. Check `llm_tools` in each response and the provider log's `selectedTools` for location and delay selection. Compare status, actual GPS timestamp, ETA and delay code against the stored order. Missing credentials, 429, timeout or fallback leave hosted verification pending.
6. With both dispatch flags off, run one evaluator-sized external test using `TOMATO_ORDERS=300 TOMATO_RIDERS=100 TOMATO_CREATION_SECONDS=120 TOMATO_VERIFY_DB=1 npm run simulate`. Provide `DATABASE_URL` over a private connection such as an SSH tunnel to the database container on the VM. PostgreSQL and Redis stay off public ports. Save the simulator JSON and check the assignment, capacity, payment, transition and orphaned-reservation counts. Observe due outbox work until it drains. Record latency percentiles, observed GPS-to-SSE samples, queues, worker health, CPU credits, memory, swap, disk, DB sessions and Redis memory before, during and after the load.
7. Exercise batching and surge individually against a synthetic geography after the baseline passes. Keep their flags off if the checks regress core latency or correctness. Record actual route estimates and zone ordering independently. For rate limiting use a separate actor and IP scope where practical. Confirm 429, retry advice, recovery after the window and ordinary evaluator traffic.
8. In an isolated verification window, back up and restore into a separate database, then restart the API and worker with a synthetic dispatch waiting. Check readiness and delivery recovery, SSE reconnect and business invariants. Attempt a Redis restart only when the workload is quiescent and persistence has been checked. Record backup retention, disk availability, approved credit usage and certificate renewal.

[Exact API contracts](CONTRACTS.md) · [Release tooling](scripts/release.sh) · [Historical evidence](BENCHMARKS.md)
