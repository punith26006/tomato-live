# Local benchmark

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

## Reproduce

Start the API and worker with local PostgreSQL, Redis, the payment secret, and evaluation actors enabled. Run `npm run simulate`. The 300-order, two-minute evaluation-shaped run and the advanced stress scenario have yet to be measured.
