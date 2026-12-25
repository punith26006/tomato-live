# Workload benchmarks

## December 25 public HTTPS baseline

A Windows client outside the Mumbai EC2 instance ran the evaluator shape with 100 moving riders, 300 orders scheduled over 120 seconds, two dispatch workers, and batching and surge disabled. Each client used fresh actors and order IDs. Durable checks used PostgreSQL over an SSH tunnel. The total time includes setup and the delivery tail.

| Live measurement | Run 1 | Run 2 |
| --- | ---: | ---: |
| Created / delivered | 300 / 300 | 300 / 300 |
| Elapsed / delivered per second | 131.2 s / 2.29 | 131.5 s / 2.28 |
| Create p50 / p95 / p99 | 73.3 / 110.4 / 250.2 ms | 75.8 / 121.3 / 1,190.4 ms |
| GPS p50 / p95 / p99 | 70.5 / 114.1 / 200.6 ms | 70.8 / 101.8 / 226.3 ms |
| Accept p50 / p95 / p99 | 81.4 / 131.1 / 199.1 ms | 81.7 / 127.9 / 184.6 ms |
| READY to first recorded offer p50 / p95 / p99 | 31 / 66 / 101 ms | 31 / 58 / 104 ms |
| READY to assignment p50 / p95 / p99 | 427 / 715 / 821 ms | 428 / 792 / 30,578 ms |
| GPS request to matching SSE frame p50 / p95 / p99 | 68.9 / 132.5 / 132.5 ms (9) | 77.4 / 116.1 / 116.1 ms (9) |
| Host CPU mean / peak across sampled intervals | 48.9% / 56.1% | 48.6% / 55.9% |
| Peak sampled container memory / minimum host available | 383.2 / 874.7 MiB | 390.7 / 840.0 MiB |
| Peak sampled host swap | 37.3 MiB | 37.5 MiB |
| Peak sampled PostgreSQL sessions / active | 18 / 0 | 18 / 1 |
| Peak sampled Redis allocator usage | 3.78 MiB | 4.73 MiB |
| Completed dispatch jobs by the two replica IDs | 307 / 266 | 319 / 265 |
| Due unprocessed outbox / waiting or active or failed jobs at finish | 0 / 0 | 0 / 0 |
| 5xx or timeouts in simulator/API/worker checks; restarts; OOM | 0 / 0 / 0 | 0 / 0 / 0 |

Both runs found zero duplicate assignments, capacity violations, duplicate applied payments, invalid lifecycle histories, orphaned reservations or lost orders. Peak rider load was two. At the final sample, BullMQ retained 31 and 32 scheduled jobs respectively, largely offer-expiration callbacks whose deadlines were still in the future. Instantaneous PostgreSQL active samples can miss short queries.

Run 2's simulator started before all Run 1 GPS presence timestamps expired. PostgreSQL confirmed that 12 of the 312 offers went to riders seen in Run 1, and all 12 expired. The remaining offers delivered the orders. This explains the 30-second assignment tail and makes a full rider-window washout necessary for latency comparisons. CPU percentages here cover both vCPUs together. CloudWatch CPU credits are tracked separately from AWS monetary credits.

A third flags-off workload started after the prior GPS cohort fully expired. It delivered **300/300 in 132.1 s** at **2.27 deliveries/s**, with the same zero-invariant result, zero due outbox at finish, zero recorded transaction timeouts, and zero unexpected restarts or OOM. Create p50/p95/p99 were **75.1 / 133.5 / 443.4 ms**. GPS and accept p95 were **111.9 and 127.3 ms**. READY-to-assignment p50/p95/p99 were **460 / 716 / 798 ms**. Matching GPS-to-SSE p95 was **87.1 ms** across nine matched samples. The sampled host CPU mean/peak was 49.3%/59.0%, peak container memory 385.3 MiB, minimum host available memory 843.1 MiB, peak swap 50.3 MiB, PostgreSQL peaked at 19 sessions and Redis at 5.59 MiB. The two workers completed 315 and 256 queue jobs in the observation window. Runs 1 and 3 qualify as isolated latency baselines.

### Live dispatch bonus comparison

Each external run used the same 100 riders, 300 orders in 120 seconds, and two workers. Both workers and the API loaded the same flags for each case. All three cases delivered all 300 orders with zero duplicate assignments, capacity violations, duplicate payments, invalid lifecycle histories, orphaned reservations, lost orders, due outbox rows at finish, unexpected HTTP errors, container restarts or OOM kills.

| Live measurement | Batching only | Surge only | Both |
| --- | ---: | ---: | ---: |
| Elapsed / delivered per second | 130.3 s / 2.30 | 132.0 s / 2.27 | 130.5 s / 2.30 |
| Create p50 / p95 / p99 | 73.6 / 121.3 / 236.8 ms | 75.8 / 177.4 / 265.9 ms | 76.0 / 132.1 / 228.9 ms |
| GPS / accept p95 | 112.2 / 140.8 ms | 204.4 / 156.0 ms | 103.8 / 132.8 ms |
| READY to assignment p50 / p95 / p99 | 461 / 718 / 784 ms | 443 / 710 / 822 ms | 450 / 699 / 834 ms |
| Matching GPS-to-SSE p95 | 130.2 ms (10) | 111.1 ms (9) | 84.2 ms (9) |
| Host CPU sampled mean / peak | 50.7% / 60.2% | 48.7% / 57.7% | 49.7% / 61.0% |
| Peak container memory / host swap | 384.5 / 37.5 MiB | 394.7 / 37.5 MiB | 420.5 / 37.5 MiB |
| Peak sampled PostgreSQL sessions / Redis allocator | 18 / 5.67 MiB | 18 / 6.27 MiB | 17 / 6.18 MiB |
| Accepted batch offers / overlapping pairs | 160 / 148 | 0 / 0 | 159 / 148 |
| Estimated distance saved | 72.152 km | 0 km | 71.898 km |

Distances use the simulator's synthetic geometry and Haversine estimates. A separate public case paired two routes on one capacity-two rider with 1.747 km estimated saving and no detour. A pickup beyond the planner's compatibility threshold went to the farther idle rider without a batch plan. The comparison uses one sample per treatment and a geographically concentrated rider set. [Live acceptance evidence](LIVE_VERIFICATION.md)

## Day 5 verification rehearsal

The 8-rider, 12-order run exercised the added timeline and reservation checks against real PostgreSQL and Redis. It delivered 12/12 in 12.9 seconds. PostgreSQL recorded zero double assignments, capacity violations, duplicate applied payments, invalid lifecycle histories, orphaned reservations and due outbox rows. Peak rider workload was two. The independent one-order HTTP smoke recorded 16 ms GPS-to-SSE and verified reconnect. [Live verification](LIVE_VERIFICATION.md)

### Day 5 transaction timeout investigation

The diagnostic repeated the flags-off scenario in production Compose on Docker Desktop AMD64. Each case used fresh PostgreSQL and Redis volumes, two workers at concurrency six, eight Prisma connections per process and the same 1,488 MiB total container memory caps as Day 4. A separate Linux client sent 100 riders and 300 orders through Caddy. The shared profile gave all services the same two logical CPUs. The fractional profile also imposed API 0.57, PostgreSQL 0.60, Redis 0.18, Caddy 0.08 and 0.28 per worker in vCPU quotas. The burst kept the rider count and shortened order scheduling to 30 seconds.

| Profile before the optimization | Deliveries | Elapsed | Create p95 | Peak used memory | Peak PG sessions | Peak sampled lock waits |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Shared two CPU, 120 s window | 300/300 | 129.3 s | 246.9 ms | 346.4 MiB | 19 | 1 |
| Shared two CPU, 30 s burst | 300/300 | 50.7 s | 3,378.3 ms | 367.9 MiB | 26 | 11 |
| Fractional caps, 120 s window | 300/300 | 130.7 s | 886.3 ms | 383.3 MiB | 24 | 1 |
| Fractional caps, 30 s burst | Aborted on status HTTP 503 after 48 successful accept responses | — | — | 361.6 MiB | 26 | 11 |

Every completed row had zero PostgreSQL assignment, capacity, duplicate-payment, lifecycle and orphaned-reservation violations and zero due outbox rows at the snapshot. In the fractional 120-second run, the API cgroup was throttled in 1,000 of 1,433 quota periods near the end. The corresponding PostgreSQL counter was 86 of 1,412. The first capped burst generated 130 `P2028` acquisition attempts before callback entry, each taking 2,001–2,179 ms. Two attempts exhausted retries and surfaced as HTTP 503. PostgreSQL reached 26 of its 40 permitted sessions, with up to 23 transactions open and 11 sessions waiting on locks in sampled snapshots.

The same capped burst failed again. It logged 119 acquisition timeouts at 2,002–2,165 ms, and nine responses were HTTP 503. Per-client PostgreSQL samples showed the API using **all eight connections in open transactions** while the server reached only **22 of 40 sessions**. The longest open transaction sampled was 677 ms. All recorded `P2028` errors in both reproductions occurred before callback entry. Neither run logged a `P2024` or callback expiration. CPU throttling and burst contention can fill the API's per-process transaction pool while PostgreSQL retains server-wide connection headroom. The samples include lock waits, but those waits did not cause a timeout in the shared-CPU burst. Memory stayed below its caps and both dispatch bonuses were off. The old Day 4 logs lack equivalent per-process data, so the precise cause of every historical failure remains unknown.

The follow-up removes one SQL round trip from each locked order read and one from each successful first creation. The original idempotency lookup still handles concurrent duplicates. It also logs the phase and retry decision for `P2028` and `P2024` without raw database errors. The acquisition and execution deadlines remain two and five seconds.

| Candidate · shared two CPUs, flags off | First run | Fresh repeat |
| --- | ---: | ---: |
| Delivered / requested | 300/300 | 300/300 |
| Elapsed | 129.5 s | 129.2 s |
| Transaction timeouts / database 503s | 0 / 0 | 0 / 0 |
| Create p50 / p95 / p99 | 46.1 / 497.5 / 980.5 ms | 27.1 / 111.5 / 233.2 ms |
| GPS p95 | 257.2 ms | 80.9 ms |
| Accept p95 | 597.5 ms | 166.6 ms |
| READY to offer creation p95 | 355 ms | 127 ms |
| READY to assignment p95 | 1,503 ms | 623 ms |
| Matching GPS-to-SSE p95 | 230.2 ms (9) | 55.8 ms (9) |
| CPU sampled average / peak | 142.7% / 209% | 128.1% / 161.7% |
| Sampled peak container memory / PostgreSQL sessions | 354.8 MiB / 20 | 316.4 MiB / 16 |
| Duplicate assignment / capacity / payment / invalid transitions / orphan reservations / due outbox | 0 / 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 / 0 |

The first candidate run overlapped part of the second capped burst on different logical CPUs on the same Docker Desktop VM. The fresh repeat did not overlap a load run. Tail latency varied across trials, so the samples establish two valid completions and do not isolate the size of the optimization effect. Keep the shared CPU profile and both dispatch flags off for the first approved live evaluation. Local tests cannot validate the EC2 CPU-credit baseline or certificate path on the retained public address.

## Day 4 constrained release audit

December 24, 2026. The production stack included Caddy, NestJS, PostgreSQL 16, Redis 7.4 and two BullMQ workers. Each comparison used fresh synthetic orders and separate volumes. The target was 100 moving riders, one GPS update every five seconds per rider, 300 order starts over 120 seconds, and rider capacity two. The concentrated stress case used the same riders and 300 starts over 30 seconds. The offer-poll loop initially targeted 400 ms between iterations. The Redis admission limits stayed enabled across the flag comparisons to preserve the production contract. `Off` means both dispatch bonuses are off.

The final Linux AMD64 images ran under Docker Desktop with two logical CPUs shared by all services, 1,488 MiB total steady-state memory caps, six jobs per worker and eight Prisma connections per process. The caps included 384 MiB PostgreSQL, 160 MiB Redis, 352 MiB API, 80 MiB Caddy and 256 MiB per worker. This reserves a nominal 560 MiB of a 2 GiB host for the OS and Docker. Docker statistics omit host services and measure live container memory rather than process RSS. CPU percentage uses 100% per logical CPU. Brief sampled totals can overshoot 200% because the service samples cover slightly different windows. Connection counts include the PostgreSQL sampling session. This environment does not emulate EC2 CPU credits, production TLS networking or native ARM64 performance.

### Earlier CPU quota tests

The initial per-service fractions summed to 1.99 vCPUs. Batching-only and surge-only completed. The flags-off run aborted on accept HTTP 500. The flags-on run reached 300 assignments but exited without a complete simulator result. The burst stopped at a payment HTTP 500. All five runs of the lean interim image under the same fractions stopped on database HTTP 503 and logged Prisma `P2028`. An intermediate time-budget and pool experiment completed the flags-off workload in 178.5 seconds with zero assignment, capacity or duplicate payment violations, one due outbox row at the DB snapshot, and a 56.7-second READY-to-offer p95. Under the same intermediate settings the flags-on run still stopped with 503.

| Completed under initial fractions | Batching only | Surge only |
| --- | ---: | ---: |
| Delivered / requested | 300 / 300 | 300 / 300 |
| Total time | 132.6 s | 133.4 s |
| Double assignments / capacity violations / duplicate payments | 0 / 0 / 0 | 0 / 0 / 0 |
| Due outbox rows | 0 | 0 |
| Accepted batch offers / overlapping pairs | 152 / 151 | 0 / 0 |
| Estimated distance saved | 77.686 km | 0 km |
| Ranked / boosted jobs | 0 / 0 | 14 / 0 |
| Create p95 | 2,100.1 ms | 1,804.4 ms |
| READY to offer creation p95 | 1,565 ms | 1,074 ms |

### Shared-two-CPU comparison on the final image

Each cell is one fresh run targeting the same evaluator scenario. The second series moved the simulator into a Linux container on a separate CPU pair and called Caddy on the Docker network. The persistent database timeouts in that series rule out Windows HTTP port forwarding as the only cause. Counts in a failed cell are assignments observed at abort. A complete database audit is available only for runs that returned a result.

| Dispatch flags | Windows client through published port | Linux client through Caddy on the Compose network |
| --- | --- | --- |
| Both off | Client timed out. 24 assignments at the final scrape. | Status HTTP 503 with Prisma `P2028`. 194 assignments. |
| Batching only | **300/300 delivered** in 136.1 s. | Status HTTP 503 with `P2028`. 83 assignments. |
| Surge only | Status HTTP 503 with `P2028`. 142 assignments. | **300/300 delivered** in 147.2 s. |
| Both on | Status HTTP 503 with `P2028`. 158 assignments. | **300/300 delivered** in 145.4 s. |
| Burst, flags off, 300 in 30 s | Client timed out and the app logged `P2028`. Nine assignments. | Payment HTTP 503 with `P2028`. 13 assignments. |

The completed runs each recorded 300 successful orders, zero failed orders, zero double assignments, zero capacity violations, zero duplicate payment effects, peak rider workload two, and zero due outbox events at the database snapshot. Their delivery throughput was 2.20, 2.04 and 2.06 orders per second respectively, including the delivery tail. The simulator actively drives statuses and its routes have no measured road telemetry.

| Milliseconds, p50 / p95 / p99 | Batch · Windows | Surge · Linux | Both · Linux |
| --- | ---: | ---: | ---: |
| Create | 666.1 / 1,682 / 5,729.1 | 1,304.8 / 4,270.4 / 5,659.6 | 2,837.2 / 4,215.2 / 4,864.7 |
| Ingest GPS | 257.4 / 1,488.7 / 4,086.1 | 248.6 / 1,685.4 / 3,099.7 | 249.7 / 1,135 / 2,882.3 |
| Accept offer | 921.9 / 1,931 / 2,299.7 | 1,616.2 / 4,747.7 / 6,547.1 | 3,163.6 / 4,582.2 / 5,973.3 |
| READY to first offer creation | 326 / 790 / 1,181 | 423 / 1,157 / 1,508 | 455 / 1,035 / 1,482 |
| READY to assignment | 2,040 / 5,842 / 7,006 | 4,166 / 12,856 / 14,384 | 6,093 / 12,046 / 13,377 |
| GPS request to matching SSE frame | 687.7 / 5,395.7 / 5,395.7 | 418.6 / 773.9 / 773.9 | 789.2 / 4,017.3 / 4,017.3 |
| Matched SSE samples | 14 | 13 | 14 |

| Resource or feature | Batch · Windows | Surge · Linux | Both · Linux |
| --- | ---: | ---: | ---: |
| Combined CPU sampled mean / peak | 145.4% / 203.3% | 159.3% / 197.9% | 158.5% / 207.1% |
| Combined memory peak | 344.2 MiB | 332.3 MiB | 360.6 MiB |
| API / PostgreSQL / Redis peak memory | 96.9 / 109.6 / 6.2 MiB | 85.4 / 108.7 / 7.1 MiB | 105.0 / 114.4 / 11.2 MiB |
| Worker 1 / worker 2 / Caddy peak memory | 52.8 / 72.9 / 29.2 MiB | 61.1 / 69.5 / 36.0 MiB | 51.1 / 50.2 / 33.0 MiB |
| Database sessions peak / active peak | 22 / 2 | 23 / 1 | 22 / 5 |
| Final BullMQ waiting / active / delayed / failed | 0 / 0 / 0 / 0 | 0 / 0 / 18 / 0 | 0 / 0 / 8 / 0 |
| Relay polls, combined count / approximate polls per second | 4,224 / 31.0 | 4,150 / 28.2 | 4,067 / 28.0 |
| Accepted batch offers / overlapping pairs | 153 / 149 | 0 / 0 | 189 / 157 |
| Estimated shared distance saved / detour | 75.786 / 0 km | 0 / 0 km | 79.633 / 0 km |
| Surge ranked / boosted | 0 / 0 | 4 / 0 | 10 / 0 |

Relay rates approximate each post-run counter over simulator time. They include traffic and idle recovery. Queue snapshots distinguish waiting work from scheduled expiry jobs. The ordinary workload used a single restaurant and gave no measured zone benefit. Global pressure and geographic ranking are tested separately below.

In a separate idle sample, two final-code workers completed 60 relay polls in 30.01 seconds against an empty schema, about **1.00 outbox claim per second per worker**. This count is for the relay claim, while health and heartbeat work have their own checks.

### Baseline repeat and tuning checks

A fresh flags-off repeat using the Linux client and the same six jobs per worker succeeded after the main comparison. It delivered 300 of 300 in **138.1 seconds**, about **2.17 orders per second** over the run, with no assignment, capacity or payment violations and zero due outbox rows. Peak rider load was two. The final BullMQ snapshot was zero waiting, zero active, 28 delayed and zero failed. The combined relay counter was 4,061, approximately 29.4 polls/s. Sampled CPU averaged 161.9% and peaked at 215.9%. Peak memory was 359.9 MiB. PostgreSQL reached 22 sessions and two active sessions.

| Repeat metrics in milliseconds | p50 | p95 | p99 |
| --- | ---: | ---: | ---: |
| Create | 2,739.9 | 4,665.8 | 7,683.6 |
| Ingest GPS | 250.3 | 1,498.7 | 5,619.7 |
| Accept offer | 2,963.2 | 4,674.7 | 5,981.2 |
| READY to first offer creation | 400 | 908 | 1,691 |
| READY to assignment | 5,906 | 12,345 | 15,093 |
| GPS request to matching SSE frame, 14 samples | 1,002.9 | 3,709.8 | 3,709.8 |

Every dispatch flag configuration completed the 300 orders at least once across the series. The repeated timeouts prevent treating any configuration as reliably qualified. With two jobs instead of six per worker, surge-only delivered 300 in 145.8 seconds with the same zero violations and zero due backlog. Off, batching, both and stress failed with database 503. A separate 1,000 ms offer-poll target retained the same GPS target and order count. All five cases still failed with database 503. These tuning checks show that reducing one type of background work alone did not eliminate transaction timeouts.

### Four-CPU control with unchanged memory limits

To test CPU pressure, the Linux client repeated the flags-off runs with four shared logical CPUs and the same 1,488 MiB total memory caps. Both completed with zero double assignments, rider-capacity violations, duplicate payment effects and due outbox rows at the snapshot.

| Outcome | 300 starts over 120 s | 300 starts over 30 s |
| --- | ---: | ---: |
| Delivered / requested | 300 / 300 | 300 / 300 |
| Total completion time | 127.6 s | 46.5 s |
| Rate over the full run | 2.35/s | 6.45/s |
| Create p95 | 355.3 ms | 2,011.4 ms |
| GPS p95 | 196.4 ms | 244.8 ms |
| Accept p95 | 473.2 ms | 2,154.3 ms |
| READY to offer p95 | 277 ms | 630 ms |
| Matching GPS-to-SSE p95 / samples | 1,151.1 ms / 10 | 514.9 ms / 13 |
| CPU sampled mean / peak | 205.4% / 307.8% | 223.8% / 315.1% |
| Container memory peak | 349.5 MiB | 383.8 MiB |
| PostgreSQL sessions peak / active peak | 18 / 3 | 27 / 4 |
| BullMQ waiting / active / delayed / failed | 0 / 0 / 43 / 0 | 0 / 2 / 122 / 0 |

The control used more than two cores in measured samples, while peak container memory remained well below its cap. The timing difference supports CPU pressure as the main observed capacity constraint. These local bursts supply no sustained rated throughput or evidence of 50,000 daily orders.

### Thirty-minute soaks

The final shared-two-CPU release delivered **600 of 600 in 1,804.5 seconds** with 100 riders and 600 starts over 1,800 seconds. The simulator recorded 34,013 GPS responses, 422 SSE frames and 72 matched GPS-to-SSE samples. PostgreSQL found zero double assignments, capacity violations and duplicate payment effects. Peak rider workload was two. The database result and the final metric samples both showed zero due outbox events. The last queue scrape showed **0 waiting, 0 active, 7 scheduled, 0 failed**. The high-frequency tail samples showed zero open SSE connections and pending outbox rows falling from ten to seven after the workload. Scheduled expiry work remained ahead of its deadline.

| Final-soak latency in milliseconds | p50 | p95 | p99 |
| --- | ---: | ---: | ---: |
| Create | 143 | 1,069 | 1,989.1 |
| Ingest GPS | 79.8 | 496.1 | 1,454.8 |
| Accept | 197.3 | 1,041.8 | 1,773.1 |
| READY to offer creation | 147 | 611 | 1,006 |
| READY to assignment | 610 | 2,034 | 3,558 |
| GPS request to matching SSE | 93.2 | 536.2 | 1,517.6 |

During 29 Docker samples, memory was 248.3 MiB at the first sample, 348.9 MiB at peak and 336.6 MiB at the end. API, PostgreSQL and Redis peaks were 127.2, 84.9 and 11.3 MiB respectively. Worker peaks were 65.9 and 63.6 MiB. Caddy peaked at 25.3 MiB. Combined CPU averaged 141.7%, with a sampled peak of 226.9%. The final workers reported 14,974 relay polls, about 8.3/s combined. Database sessions peaked at 17 and stayed at 17 in the last sample, with one active on that sample. There were no sampled API restarts or OOM kills. In 44 protected metrics samples the due backlog peaked at one, the waiting queue stayed at zero, the delayed queue peaked at 11, and the SSE connection count alternated between zero and one before finishing at zero. The sample shows bounded operation across this window. The soak's creation load was about 0.33 orders per second and the benchmark comparison peaked at 2.5 order starts per second by design.

The initial fractional-CPU stack also delivered all **600 orders in 1,819.2 seconds** with 100 riders, 32,425 GPS responses, 428 SSE frames and 82 matched samples. PostgreSQL found the same zero violations. It saw one due outbox row at the workload snapshot. The final metrics scrape had zero due or pending rows, zero SSE connections and zero waiting, active, delayed or failed jobs. Across 29 samples, memory rose from 251.3 MiB to a 375.0 MiB peak and ended at 319.4 MiB. Sessions peaked and ended at 15, with one active at the end. The API showed zero sampled restarts or OOMs. The 22 protected samples showed at most two due rows, one SSE connection and 11 delayed jobs.

### Two-worker surge demonstration

Three isolated waves paired a low zone with one waiting order and two available slots against a hot zone with six waiting orders and one available slot. The low-zone order was four seconds older. A paused real BullMQ queue exposed the FIFO order before dispatch. The hot-zone job was first in all three waves, with six ranked jobs and three boosts. After resume there were six offers, six acceptances, one publication attempt per event, and zero due outbox events. The fixture used both dispatch flags, a fresh database schema, a dedicated Redis database and two real workers.

| Wave | READY-to-offer, low / hot | Due-to-offer, low / hot |
| --- | ---: | ---: |
| 1 | 5,799 / 1,806 ms | 4,799 / 4,806 ms |
| 2 | 4,518 / 530 ms | 3,518 / 3,530 ms |
| 3 | 4,481 / 450 ms | 3,481 / 3,450 ms |

The fixture backdated both due rows by three seconds and the low-zone READY time by four seconds. All recorded due-to-offer values include that setup. FIFO precedence applies at publication within a claim. Parallel execution can complete either job first, which occurred in this sample. The timing demonstrates ordering behavior in a controlled scenario and supplies no surge speedup estimate.

## Day 3 bonus comparison

December 23, 2026. Each run used fresh PostgreSQL state and a separate Redis database, one Windows API, two Windows workers, and local Ubuntu WSL dependencies. Both ran 100 moving riders at five-second target cadence, 300 orders spread over 120 seconds, capacity two and the same simulator geometry. Identifiers, HTTP scheduling and host load varied. Each column is one observation.

| Outcome | Both bonuses off | Both bonuses on |
| --- | ---: | ---: |
| Delivered / requested | 300 / 300 | 300 / 300 |
| Failed orders | 0 | 0 |
| Total completion time | 129.7 s | 134.2 s |
| PostgreSQL double assignments / capacity violations / duplicate payment effects | 0 / 0 / 0 | 0 / 0 / 0 |
| Peak rider workload | 2 | 2 |
| Route-aware offers created / accepted | 0 / 0 | 157 / 157 |
| Accepted offers with overlapping companion assignments | 0 | 151 |
| Estimated shared distance saved / detour for overlaps | 0 / 0 km | 76.592 / 0 km |
| Average / maximum READY-to-assignment wait | 1,456 / 7,044 ms | 1,966 / 7,314 ms |
| Due outbox rows at end of workload | 0 | 0 |
| BullMQ waiting / active / delayed / failed at subsequent scrape | 0 / 1 / 21 / 0 | 0 / 0 / 36 / 0 |
| Combined relay poll count at scrape | 4,426 | 4,463 |
| Surge-ranked / pressure-boosted due jobs | 0 / 0 | 0 / 0 |

Batch offer acceptance was 100% in the enabled run, with 151 accepted pairs that overlapped in time. Distance totals use the route stored at reservation and compare against the two estimates from the same GPS origin. The simulator manually advances delivery status and records no road-distance telemetry. The regular load produced no relay claim with multiple due dispatch jobs eligible for surge ranking, so this measurement demonstrates route selection and baseline preservation under the combined configuration. It supplies no workload-level surge speedup evidence.

| Latency in milliseconds | Off p50 / p95 / p99 | On p50 / p95 / p99 |
| --- | ---: | ---: |
| Create order | 208.9 / 1,548.9 / 1,915.6 | 555.0 / 1,809.9 / 2,001.1 |
| Ingest GPS | 75.9 / 381.4 / 716.2 | 159.1 / 614.1 / 1,042.5 |
| List offers | 47.9 / 475.9 / 654.1 | 143.5 / 536.2 / 765.2 |
| Accept offer | 278.3 / 2,135.4 / 2,807.9 | 808.4 / 2,154.7 / 2,975.2 |
| READY to offer creation | 155 / 868 / 1,023 | 353 / 955 / 1,543 |
| Offer creation to acceptance | 633 / 4,128 / 5,673 | 1,170 / 4,083 / 5,860 |
| READY to assignment | 856 / 4,846 / 6,138 | 1,580 / 4,930 / 6,403 |
| GPS request to matching SSE frame | 24.2 / 119.7 / 119.7 | 83.2 / 351.2 / 351.2 |

There were 9 matched SSE latency samples with flags off and 12 with flags on. About 34.1 versus 33.3 relay polls/s across the two workers is an approximate count-over-run estimate from periodic counters. The counts reflect traffic and recovery, not quiet polling.

| Resource | Off peak process RSS / CPU time | On peak process RSS / CPU time |
| --- | ---: | ---: |
| API | 281.6 MiB / 78.6 s | 286.1 MiB / 70.7 s |
| Worker 1 | 128.1 MiB / 13.2 s | 144.4 MiB / 13.2 s |
| Worker 2 | 132.7 MiB / 14.9 s | 113.8 MiB / 13.6 s |

CPU and RSS exclude PostgreSQL, Redis, the simulator, and host services. The flags-on run was 4.5 seconds slower overall and several latency percentiles were worse. Both Day 3 runs had higher latencies than the historical Day 2 run. Host load and query costs need further isolation before attributing the differences. Both bonuses remain off by default.

### Concentrated-demand burst

Three fresh runs used 8 riders and 60 orders released over 12 seconds within one zone. Each had two workers. PostgreSQL confirmed zero invariant violations and zero due outbox rows at the end of each run.

| Outcome | Off | Batching only | Surge only |
| --- | ---: | ---: | ---: |
| Delivered / requested | 60 / 60 | 60 / 60 | 60 / 60 |
| Total completion time | 35.9 s | 35.2 s | 34.2 s |
| Average / p95 / max READY-to-assignment wait | 6,706 / 17,186 / 21,348 ms | 6,556 / 18,477 / 20,688 ms | 6,195 / 17,127 / 18,631 ms |
| Route-aware offers accepted / overlapping | 0 / 0 | 50 / 37 | 0 / 0 |
| Estimated distance saved in overlapping routes | 0 km | 19.073 km | 0 km |
| Surge-ranked / pressure-boosted jobs | 0 / 0 | 0 / 0 | 0 / 0 |

The relay published due jobs separately in the burst runs, too. With one demand zone and zero recorded ranking decisions, the surge-only timing differences cannot be attributed to surge.

In a separate controlled relay check, the low-demand zone had one order and two free slots. The hot zone had six orders and one free slot. Two due jobs were waiting when the relay started. Redis recorded two ranked jobs and one pressure boost. Inspection of the FIFO list showed the hot-zone job first even though its order was younger. After resuming the queue, each due job produced exactly one offer. This verifies actual queue ordering for a single claim. The December 24 audit should measure repeated multi-zone backlog under concurrent relays.

## Day 2 evaluation-sized run

December 22, 2026. A Windows x64 laptop ran one API and two workers. PostgreSQL 16 and Redis 7 ran in local Ubuntu WSL. The simulator ran over loopback with 100 riders sending GPS every five seconds, capacity two, and 300 orders created across 120 seconds. It compared PostgreSQL order, offer, payment and timeline records after delivery.

| Outcome | Day 1 evaluation-sized run | Day 2 |
| --- | ---: | ---: |
| Delivered / requested | 300 / 300 | 300 / 300 |
| Failed orders | 0 | 0 |
| Total run | 128.9 s | 127.3 s |
| Double assignments / capacity violations | 0 / 0 | 0 / 0 |
| Peak rider workload | 2 | 2 |
| Duplicate payment effects | Unrecorded | 0 |
| Create p95 | 72.1 ms | 44.0 ms |
| GPS p95 | 63.2 ms | 24.2 ms |
| Accept p95 | 91.7 ms | 63.2 ms |
| Client offer reads | 30,333 | 30,124 |
| Due outbox at cutoff | 0 | 1 |

Day 1 values are historical local results from the prior audit. Latencies varied between runs. Day 1's 888 ms READY-to-observed-acceptance figure includes different stages from the two Day 2 database measures below. The prior audit measured natural expiration at 30.369 s and offline exclusion at 61.465 s. Day 2 used accelerated fixtures for those boundaries.

| Day 2 measurement | Samples | p50 (ms) | p95 (ms) | p99 (ms) |
| --- | ---: | ---: | ---: | ---: |
| Create order | 300 | 24.3 | 44.0 | 66.6 |
| Ingest rider position | 2,497 | 9.0 | 24.2 | 34.9 |
| List rider offers | 30,124 | 9.8 | 24.0 | 34.4 |
| Submit payment | 300 | 28.3 | 49.5 | 67.6 |
| Set order status | 1,200 | 23.1 | 47.8 | 64.4 |
| Accept offer | 300 | 38.0 | 63.2 | 78.8 |
| READY to offer creation (database clock) | 300 | 49.0 | 74.0 | 120.0 |
| READY to first observed offer (client) | 300 | 352.5 | 536.4 | 613.9 |
| Offer creation to acceptance (database clock) | 300 | 278.0 | 452.0 | 493.0 |
| GPS request to matching SSE tracking frame | 8 | 22.2 | 42.4 | 42.4 |

The SSE clock starts before submitting a GPS request and stops when an existing subscription receives a frame with that accepted reading's `seen_at`. It includes HTTP ingestion, Redis publication, snapshot creation, and client receipt. A separate single-order smoke recorded 10 ms. The eight load samples have limited tail coverage. The connection received 99 tracking emissions in the simulator.

At cutoff, BullMQ reported **0 waiting, 1 active, 55 delayed, 0 failed**. PostgreSQL had **56** unprocessed outbox rows, **1** of them due. After the processes stopped, all **55** remaining scheduled rows became due. A worker restarted against that same database and cleared all rows by the first five-second sample. Queue metrics are end-of-run snapshots. The combined relay counter was 4,620 at the scrape.

The API used **293.4 MiB** peak process RSS and **71.8 CPU seconds**. The workers peaked at **118.6 / 117.9 MiB** and used **11.7 / 12.1 CPU seconds**, respectively. These are Windows process measurements. They exclude the database, Redis, proxy, and host OS.

### Idle relay queries

One worker per version ran against the same empty PostgreSQL schema with no producers, after five seconds of settling. An in-memory counter at the real claim statement measured **109 polls in 12.003 s** on the Day 1 commit and **12 in 12.016 s** on Day 2. That is **9.08 → 1.00 polls/s per worker**, about 89% fewer idle queries in this sample. Active workloads wake the relay on PostgreSQL notifications and can poll more frequently.

### Reproduce the Day 2 workload

Use fresh PostgreSQL and Redis instances or isolated development state. Apply migrations and start the API and two workers. With evaluation actors and a local mock webhook secret configured, set `TOMATO_ORDERS=300`, `TOMATO_RIDERS=100`, `TOMATO_CREATION_SECONDS=120`, and `TOMATO_VERIFY_DB=1`. Run `npm run simulate`. The simulator's database verification uses the same `DATABASE_URL` as the API. For the one-order smoke, run `node --env-file=.env scripts/smoke.mjs`.

## Day 1 default workload

On December 21, 2026, the default workload completed on a single Windows x64 laptop using Node.js 24.15, a 12-logical-processor Intel i5-12450H, and 16 GiB RAM. The API and one worker process ran on Windows. PostgreSQL 16.16 and Redis 7.0.15 ran in local Ubuntu WSL. The simulator used loopback HTTP with 100 moving riders, capacity 2 per rider, a 40-second order creation window, and up to 12 SSE subscribers.

**Result.** 200 orders created, 200 assigned, and 200 delivered in 49.1 seconds. The client observed zero duplicate orders, double assignments, capacity violations, and offer conflicts. It received 64 tracking frames. The outbox had 2 due events at the immediate post-run scrape.

| Client measurement | Samples | p50 (ms) | p95 (ms) | p99 (ms) |
| --- | ---: | ---: | ---: | ---: |
| Create order | 200 | 23.4 | 55.4 | 73.8 |
| Submit payment webhook | 200 | 24.4 | 67.2 | 111.4 |
| Set order status | 800 | 21.4 | 48.9 | 74.8 |
| Ingest rider position | 996 | 11.2 | 39.4 | 75.4 |
| List rider offers | 11,544 | 7.9 | 28.1 | 45.9 |
| Accept offer | 200 | 34.3 | 75.5 | 135.7 |
| Client READY request through acceptance | 200 | 482.2 | 713.0 | 744.4 |
| Tracking snapshot timestamp age | 26 | 53 | 137 | 155 |

The READY measurement includes HTTP time, the simulator's 400 ms offer polling interval, and acceptance. Tracking age is the elapsed time since the snapshot's underlying update timestamp. Neither number isolates internal queue or Pub/Sub latency. Rider offer polling generated the most requests. The run did not profile CPU, track maximum queue depth, or exercise failure modes. Repeat payments and expired offers were exercised in the integration suite.

The default `npm run simulate` settings reproduce the Day 1 workload shape with the current code.
