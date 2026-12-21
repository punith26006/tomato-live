# Tomato Live

Tomato Live is a delivery backend for the India AI Open Round 2 Backend challenge. It takes an order from creation through signed payment, restaurant preparation, a rider offer, pickup, and delivery. Customers can follow their orders over SSE and ask support about the current state.

**Live deployment** · Pending. The local API serves Swagger at [localhost:3000/docs](http://localhost:3000/docs) and the schema at [localhost:3000/openapi.json](http://localhost:3000/openapi.json).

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
| `OPENAI_API_KEY`, `OPENAI_MODEL` | Optional model credentials and model name for native support tool calls |
| `DISPATCH_RADIUS_KM` | Maximum pickup distance, 5 km by default |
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

With the API and worker running and evaluation actors enabled, run `npm run simulate` for 200 orders, 100 moving riders, and up to 12 tracking streams. Set `TOMATO_ORDERS=300` and `TOMATO_CREATION_SECONDS=120` for the evaluation-sized scenario. The simulator uses signed mock payments and reports observed latencies and client-side assignment invariant checks.

## Deployment and feature status

Run the production Docker image as two long-lived processes using `node dist/main.js` and `node dist/worker.js`. Build a release image with `docker build --target build -t tomato-live-release .` and run `npm run db:deploy` in that image before starting the new processes. Use TLS at the public proxy, Redis persistence with no eviction, and disable response buffering for tracking. Configure the exact competition webhook secret in the host's secret store and enable evaluation actors only in the competition sandbox. The public eval hook creates real sandbox accounts, so isolate the deployment from production data. `/health/live`, `/health/ready`, and `/metrics` expose service signals. API readiness checks its dependencies. Monitor outbox backlog to detect worker outages.

The Day 1 slice covers the required routes, including native OpenAI tool selection and an explicitly labeled fallback. The local 200-order benchmark is recorded in [BENCHMARKS.md](BENCHMARKS.md). Route-compatible batching, surge prioritization, broader resilience tests, the evaluation-sized benchmark, and live verification are pending. Rider capacity allows multiple assignments, with no route-compatibility guarantee yet. Order totals are supplied by the caller because a restaurant catalog is outside the current contract. Refunds are outside the mock payment flow.

See [contracts](CONTRACTS.md), [architecture](ARCHITECTURE.md), and [AI usage](AI_USAGE.md).
