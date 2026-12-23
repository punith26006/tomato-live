# Day 3 dispatch bonuses · December 23, 2026

Tomato Live can pair two geographically compatible orders for a rider and prioritize waiting orders when a zone has more demand than available slots. Both features are opt-in. The API keeps single-order offers, individual acceptance and the existing payment, tracking and ownership contracts. AWS account eligibility is scheduled for December 25. No resources were provisioned or purchased.

## Release status

| Requirement | Evidence |
| --- | --- |
| M1–M6 | Implemented and verified in CI. The Day 3 jobs cover the existing API contracts, transactions and container delivery. [Contracts](CONTRACTS.md) · [Day 2 evidence](DAY_2.md) |
| M7 | Grounded support implemented and verified locally. The replacement key remains pending for hosted Gemini. The provider fixture covers tool allowlisting, invalid arguments, timeout, retry and fallback. [Support service](src/support.ts) · [Provider](src/ai-provider.ts) |
| G1 | Implemented and verified in CI against PostgreSQL and Redis. [Regression tests](test/lifecycle.test.ts) · [Bonus cases](test/bonuses.test.ts) |
| G2 | Moving-rider simulator implemented and run locally. [Workload results](BENCHMARKS.md) |
| Bonus 1 · Route-aware batching | Implemented and verified in CI with two real reservations and assignments under duplicate and competing events. |
| Bonus 2 · Surge | Implemented and verified in CI against hot-zone, available-capacity, recovery and age fixtures. |
| Bonus 3 · Rate limiting | Implemented and verified in CI on eight HTTP paths. |
| Public evaluator and official score | Pending deployment. |

Day 2 commit `0db10cc` was reviewed, checked for secret formats and fast-forwarded to GitHub with its original history. The replacement Gemini key was absent during inspection. Configure it in an ignored local `.env`, then verify hosted `llm_tools` for both official questions and overdue order classification. [Secure setup](README.md#configure-gemini-free-tier)

## Batching and surge decisions

For two unpicked orders `A` and `B`, there are six valid sequences. Here `P` means pickup and `D` means dropoff. The planner evaluates `AP AD BP BD`, `AP BP AD BD`, `AP BP BD AD`, `BP BD AP AD`, `BP AP BD AD` and `BP AP AD BD`. With `A` already picked up, it evaluates `AD BP BD`, `BP AD BD` and `BP BD AD`. It rejects sequences that save no distance, add excess distance or delay, or cause a new promise breach. In equal-distance routes it prefers less extra delivery time. Estimates use geodesic distance with a speed, road multiplier and pickup allowance. [Route planner](src/batching.ts) · [Travel estimate](src/eta.ts)

The worker locks just the candidate order, then the rider row, then writes the offer. Every reservation for that rider passes through the same lock. New loads and the route are rechecked under the lock. No transaction holds two order locks. The companion is an observed pending or assigned order and remains independently cancellable. A cancellation during assignment can remove the companion without increasing workload. The route record describes the decision at offer time. [Dispatch transaction](src/dispatch.ts) · [Order transitions](src/orders.ts) · [Migration](prisma/migrations/202612230001_dispatch_bonuses/migration.sql)

Surge estimates zone pressure as waiting paid orders divided by free slots. Free slots exclude live offers and active assignments, and the snapshot omits expired rider locations. When a zone has supply, the score is accumulated wait plus three seconds per unit of pressure above one, capped at a 12-second boost. With zero free slots the score is age alone. It boosts supported hot zones while keeping age decisive beyond the 12-second band. Rankings apply within one due outbox claim, with a stable tie by original READY time, deadline and ID. A bulk write submits the ordered jobs and preserves each outbox-based job ID. The per-order rider selection stays distance-based. [Scoring](src/surge.ts) · [Relay and fallback](src/worker.ts)

| Setting | Default | Meaning |
| --- | --- | --- |
| `BATCH_ENABLED` | `false` | Require compatibility for second offers when enabled. |
| `BATCH_MAX_SIZE` | `2` | Only 1 or 2 is accepted. Size 1 selects ordinary dispatch. |
| `BATCH_MAX_PICKUP_KM` | `1` | Maximum separation of two unpicked stops. |
| `BATCH_MAX_DETOUR_KM` | `1.5` | Maximum shared route distance above the longer solo route. |
| `BATCH_MAX_DELAY_MINUTES` | `6` | Maximum extra time for either delivery, reduced to 2 minutes after 60 seconds of waiting. |
| `SURGE_ENABLED` | `false` | Rank due dispatch jobs within a relay claim. |
| `SURGE_ZONE_DEGREES` | `0.03` | Latitude/longitude grid width. |

## Local verification

- The unchanged pre-development unit baseline passed two tests. The initial full baseline attempt hit an unavailable WSL PostgreSQL listener during migration. Keeping the WSL session open restored connectivity.
- The first expanded run found an auth fixture too short for the configured DTO. After fixing the fixture, the build, all three migrations and **18 tests across 3 suites** passed locally. The final run covered dispatch repeats, batch cancellation, expired offers, rider capacity, offline exclusion, a new SSE connection receiving delivered ETA zero, and the existing signed-payment and support fixture regressions.
- The rate tests lowered configured limits for admin authentication, evaluator actors, order creation, GPS, offer reads, offer acceptance, support, and SSE admission requests. They verified 429, `Retry-After`, separate actor buckets, window recovery after a controlled Redis TTL expiry, and 503 with a one-second retry hint during a Redis command-connection failure. SSE retains an additional simultaneous-connection cap. Order reads and status changes remain role and ownership gated. Payment webhook requests use the signed payment contract.
- The new optimization metadata lives on the internal offer. Queries are parameterized. Bounds cover candidate route work, stop lists and surge samples. Redis presence is checked again for a batch reservation, and the database remains authoritative for workload and payment. Readiness checks the new offer column as well as the outbox notification trigger.
- All three GitHub Actions jobs passed for `21e7236`, including all 18 tests and the production dependency audit with zero reported vulnerabilities. The AMD64 smoke ran with both flags off and the ARM64 smoke ran with both flags on. Both used actual production images, Caddy and a Redis restart. [GitHub Actions run](https://github.com/punith26006/tomato-live/actions/runs/51229539237)

## Official workload comparison

Both two-worker runs delivered **300/300**. PostgreSQL confirmed zero double assignments, excess capacity or duplicate payment effects. The flags-off run took **129.7 s** and the flags-on run **134.2 s**. The enabled run recorded **157 accepted route-aware offers**, **151** with overlapping assignments, and **76.592 km** of modeled distance savings for those overlaps. READY-to-assignment p95 moved from **4,846 ms** to **4,930 ms**. Several other latency percentiles also rose, so both flags remain off by default. [Full timings and process resource measurements](BENCHMARKS.md#day-3-bonus-comparison)

All three concentrated-demand runs delivered **60/60** with zero invariant violations. The batching-only burst recorded 50 accepted route-aware offers and 37 overlapping pairs. The staggered and burst runs recorded zero surge ranking decisions. In a controlled two-zone backlog, the relay ranked two jobs and boosted one. The hot-zone job was first in Redis FIFO and both jobs produced one offer after resume. Surge performance under multi-zone load remains to be measured. [Burst and backlog evidence](BENCHMARKS.md#concentrated-demand-burst)

## Walkthrough questions

1. **What makes this a true batch?** The second offer requires a route that shares travel and satisfies two customers' delivery constraints. Check `planBatch` in [batching.ts](src/batching.ts).
2. **How do you enforce pickup order?** Each order starts as its own stop list, and `interleave` preserves each list's order.
3. **What changes after pickup?** That order contributes just one remaining stop. The planner still evaluates every feasible interleaving.
4. **How do you measure detour?** Subtract the longer solo route from the shared route, flooring at zero. Savings compare the shared route with the sum of both solo distances.
5. **Why are the distances estimates?** Haversine measures geodesic distance. Roads and speed vary, so the ETA model uses a multiplier and fixed average speed. [ETA](src/eta.ts)
6. **What happens if two workers want the last slot?** They acquire the same rider row lock. The later transaction reads the slot after the earlier reservation commits. [Dispatch transaction](src/dispatch.ts)
7. **Why does the route check avoid a multi-order deadlock?** Each reservation locks only its own order and one rider. Its companion is read as a workload fact.
8. **How does a zone figure out its supply?** Recent Redis locations place riders in cells. PostgreSQL deducts unexpired reservations and assignments from their capacity. [Surge snapshot](src/surge.ts)
9. **What prevents surge from jumping the queue forever?** Its boost has a 12-second ceiling within each claim. Old work keeps its underlying age and durable lease.
10. **What happens if surge ranking fails?** The relay falls back to individual publication with the same stable job IDs. Lost publication can be recovered through the outbox lease. [Worker](src/worker.ts)
11. **How do rate limits recover?** Each Redis bucket has a 60-second TTL. The HTTP response includes the remaining window. A failed limiter returns a retryable 503. [AccessGuard](src/auth.ts)
12. **What if the companion cancels after a batch offer?** The cancelled order releases its own slot. The remaining offer still follows its usual expiry and ownership rules.

## Limitations and December 24 audit

The shortlist bounds route evaluation and can skip a compatible loaded rider outside the first 24 candidates. A closest idle rider remains a fallback. Plans describe the route at reservation time. Riders use the normal lifecycle independently. Ordinary tracking ETA still uses single-order state. The fixed grid can separate close points along zone boundaries. A surge claim ranks only due jobs in that claim. Its snapshots are sampled and offer ordering can interleave across workers. Dense Redis GEO populations can still make the radius query and database candidate list large. The public actor hook should remain limited to the isolated evaluator environment.

On December 24, independently repeat a burst workload with uneven demand, measure age fairness and route acceptance under cancellation, and confirm both opt-in flags and evaluator contracts on the production image. Review the newest CI and benchmark evidence before choosing deployment flags. On December 25, check the actual AWS plan, credits and exact configuration before asking for provisioning approval. [Deployment preflight](DEPLOYMENT.md#read-only-account-preflight)
