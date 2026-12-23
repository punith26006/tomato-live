# Local benchmarks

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
