# Tomato Live

Tomato Live is a delivery backend for the India AI Open Round 2 Backend challenge. It takes an order from creation through signed payment, restaurant preparation, a rider offer, pickup, and delivery. Customers can follow their orders over SSE and ask support about the current state.

**Live deployment** · [API](https://15.252.32.182) · [Swagger](https://15.252.32.182/docs) · [OpenAPI schema](https://15.252.32.182/openapi.json)

## Local setup

Use Node.js 24, npm, and Docker Compose. Copy `.env.example` to `.env`. Set `POSTGRES_PASSWORD`, `JWT_SECRET` (32 characters or more) and `WEBHOOK_SECRET` to separate random values. Generate each with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`. Set `DATABASE_URL` to `postgresql://tomato:<POSTGRES_PASSWORD>@127.0.0.1:5432/tomato`. Set `EVAL_ENABLED=true` for the local walkthrough.

```sh
npm ci
docker compose up -d --wait
npm run build
npm run db:deploy
npm start
```

In a second terminal, run `npm run start:worker`. The API and worker load the same `.env`. An existing PostgreSQL 16 and Redis 7 installation can be used by pointing `DATABASE_URL` and `REDIS_URL` at it.

| Setting | Purpose |
| --- | --- |
| `DATABASE_URL`, `REDIS_URL` | Shared PostgreSQL and Redis connections |
| `JWT_SECRET` | Signs 24-hour actor tokens |
| `WEBHOOK_SECRET` | Verifies the mock payment provider's signature |
| `WEBHOOK_TOLERANCE_SECONDS` | Allowed timestamp skew, 300 by default |
| `EVAL_ENABLED` | Public sandbox actor creation, off by default |
| `ADMIN_PASSWORD_HASH` | Optional local admin login. Set `TOMATO_ADMIN_PASSWORD` privately and run `node scripts/hash-admin.mjs` to generate the hash. |
| `AI_PROVIDER`, `AI_MODEL` | `gemini`, `groq`, `openai`, or `off`. Gemini defaults to `gemini-4-hydrogen` and uses native Interactions tools. |
| `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY` | Set only the chosen provider's key privately. Never commit it. |
| `AI_TIMEOUT_MS`, `AI_REQUESTS_PER_MINUTE`, `AI_REQUESTS_PER_DAY` | Total request deadline and shared provider budgets, default 6,000 ms, 5/minute and 40 per 24-hour burst window |
| `SSE_GLOBAL_LIMIT`, `SSE_ACTOR_LIMIT` | Concurrent streams per API process and per actor, defaults 1,000 and 10 |
| `RATE_EVAL_PER_MINUTE`, `RATE_OFFERS_PER_MINUTE`, `RATE_TRACK_PER_MINUTE` | Redis-backed evaluation IP, offer-list actor and tracking connection request limits, defaults 12, 300 and 90 |
| `TRUST_PROXY_HOPS`, `CORS_ORIGINS` | Keep proxy trust at 0 for direct access, 1 behind the supplied Caddy only. CORS is off unless origins are explicitly allowlisted. |
| `DISPATCH_RADIUS_KM` | Maximum pickup distance, 5 km by default |
| `BATCH_ENABLED`, `BATCH_MAX_SIZE` | Route-aware dispatch is opt-in. Size defaults to 2. A size of 1 disables batching. |
| `BATCH_MAX_DETOUR_KM`, `BATCH_MAX_DELAY_MINUTES`, `BATCH_MAX_PICKUP_KM` | Defaults are 1.5 km, 6 minutes and 1 km. |
| `SURGE_ENABLED`, `SURGE_ZONE_DEGREES` | Order priority is opt-in. Zone width defaults to 0.03 degrees. |
| `SURGE_PRESSURE_THRESHOLD` | Minimum waiting-orders-to-free-slots ratio for a boost. Defaults to 1. |
| `WORKER_CONCURRENCY` | Concurrent BullMQ jobs per worker. Defaults to 12. |
| `HOST`, `PORT` | API listener, default `0.0.0.0:3000` |

## Walk through a delivery

1. In Swagger, call `POST /api/eval/actors` to create a customer, restaurant, and rider. Each response token authorizes that actor. Give the rider a fresh location near the restaurant.
2. As the customer, call `POST /api/orders` with `Idempotency-Key: demo-1` and `{"restaurant_id":"<restaurant UUID>","total":500,"dropoff":{"lat":17.39,"lng":78.49}}`.
3. Run `node --env-file-if-exists=.env scripts/sign-webhook.mjs ORDER_ID 500` for the mock payment.
4. As the restaurant, post `{"status":"ACCEPTED"}`, then `{"status":"READY"}` to `/api/orders/ORDER_ID/status`.
5. As the rider, get `/api/riders/RIDER_ID/offers`, then post to `/api/riders/RIDER_ID/offers/OFFER_ID/accept` within 30 seconds. Keep sending location pings every five seconds.
6. As the rider, set the order to `PICKED_UP`, then `DELIVERED`. As the customer, post `{"order_id":"ORDER_ID","question":"Where is my order?"}` to `/api/support/ask`.

To watch the stream during steps 4–6, use the customer bearer token.

```sh
curl -N -H "Authorization: Bearer $CUSTOMER_TOKEN" \
  "http://127.0.0.1:3000/api/orders/$ORDER_ID/track"
```

## Tests

`npm test` runs the fixture-based checks. With the migration applied to a disposable local test database, enable `TOMATO_INTEGRATION=1` and load `.env` into Node for the PostgreSQL and Redis integration suite. It starts its own HTTP server and workers. Use an isolated database and Redis instance.

```sh
TOMATO_INTEGRATION=1 npm test
```

PowerShell uses `$env:TOMATO_INTEGRATION = '1'` before `npm.cmd test`.

With the API and worker running and evaluation actors enabled, run `npm run simulate` for 200 orders, 100 moving riders, and up to 12 tracking streams. Set `TOMATO_ORDERS=300` and `TOMATO_CREATION_SECONDS=120` for the evaluation-sized scenario. The simulator uses signed mock payments and reports observed latencies and client-side assignment invariant checks. With a private test database URL, `TOMATO_VERIFY_DB=1` adds durable checks for double assignment, capacity, payment replay and backlog. `TOMATO_OFFER_POLL_MS` varies offer polling independently for load experiments. Its default is 400 ms, and the GPS target remains five seconds.

## Deployment and feature status

Use [DEPLOYMENT.md](DEPLOYMENT.md) and `docker-compose.prod.yml` for the API, worker, migration job, PostgreSQL, Redis and Caddy. The day-to-day local Compose file remains dependency-only. Deployments require separate approval. Keep the eval hook isolated, set the exact competition webhook secret privately and run the public smoke before submission.

The competition sandbox is live at [https://15.252.32.182](https://15.252.32.182). Open [Swagger](https://15.252.32.182/docs) or [readiness](https://15.252.32.182/health/ready). The official evaluator uses `POST /api/eval/actors` to create synthetic actors and receive JWTs. Follow the exact [API contracts](CONTRACTS.md) and use the competition's webhook fixture from the brief. The [Day 5 report](DAY_5.md) and [live verification record](LIVE_VERIFICATION.md) describe the release and its evidence.

For a small host, use the shared CPU profile in the runbook and qualify it with two flags-off evaluator runs. The [timeout measurements](BENCHMARKS.md#day-5-transaction-timeout-investigation) show how fixed CPU quotas can fill the API's transaction pool.

`/health/live` checks the process. `/health/dependencies` checks PostgreSQL, Redis and the outbox trigger migration. `/health/worker` checks the recent worker pulse, and `/health/ready` requires both. `/metrics` is admin-only and blocked by the supplied public proxy.

### Configure Gemini Free Tier

1. In Google AI Studio, choose a project that shows **Free Tier** and has quota for `gemini-3.5-flash-lite`, the verified production model. Revoke any previously shared key. Create a replacement for this project, restricted to Gemini API if the console offers that setting. Keep billing disabled. [API keys](https://aistudio.google.com/api-keys) · [Project rate limits](https://aistudio.google.com/rate-limit) · [Key setup](https://aistudio.google.com/docs/api-key)
2. In the repository root, run `git check-ignore .env` and confirm it prints `.env`. Open the existing `.env` in a local editor. Update the two settings below and save. Keep the actual value off chat, screenshots, terminal commands, and Git.

   ```dotenv
   AI_PROVIDER=gemini
   AI_MODEL=gemini-3.5-flash-lite
   GEMINI_API_KEY=<replacement key>
   ```

3. Restart the local API so it loads the new values. With the worker running against a disposable sandbox, run `TOMATO_SMOKE_NATIVE_AI=1 TOMATO_SMOKE_VERIFY_OPS=1 node --env-file=.env scripts/smoke.mjs`. In PowerShell, set both environment variables to `'1'` before running the Node command. The ops option requires private access to the sandbox database and uses the synthetic order created by that run. Both questions and ops classification must return `llm_tools`. Compare the provider's validated selection log and the resulting order facts. The fallback remains available when the key is absent or quota is exhausted.

See [public workload benchmarks](BENCHMARKS.md) and [Day 3 verification](DAY_3.md) for dispatch bonus tests. Apply feature flag changes to both worker replicas and the API. Order totals are supplied by the caller because a restaurant catalog is outside the mock contract. Refunds are outside the mock payment flow.

The [Day 4 audit](DAY_4.md) traces each evaluator requirement. See the [interview guide](INTERVIEW_GUIDE.md) to follow a delivery through the actual code and the [submission draft](SUBMISSION.md) for the final verification checklist.

See [contracts](CONTRACTS.md), [architecture](ARCHITECTURE.md), and [AI usage](AI_USAGE.md).
