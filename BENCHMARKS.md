# Local benchmarks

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
