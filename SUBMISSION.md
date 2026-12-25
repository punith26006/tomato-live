# Competition submission draft

- **GitHub** · [punith26006/tomato-live](https://github.com/punith26006/tomato-live)
- **Live URL** · [https://15.252.32.182](https://15.252.32.182)
- **Swagger** · [https://15.252.32.182/docs](https://15.252.32.182/docs)
- **Deadline** · December 27, 2026 at 11:59 PM IST. Keep the submitted endpoint online through January 31, 2027.

## Three-line description

```text
Tomato Live dispatches paid orders through BullMQ with PostgreSQL row locks and Redis GEO. Two live runs delivered 300 orders each with zero duplicate assignments or capacity violations.
Customers track riders through SSE with an updating ETA. Signed webhooks record payment once, and Gemini selects tools that read the real order data for support.
Next I would measure dispatch on uneven city demand and collect road-based ETA data.
```

## Before submitting

- [ ] Check the repository creation time against the organizer's brief unlock. GitHub reported public visibility, branch `main`, and creation on December 21 at 10:15:47 PM IST. Keep genuine commits across all five days.
- [x] Production code passed native AMD64 and ARM64 CI. The public live smoke verified actor creation, JWT scope, lifecycle, signed payment, tracking, ETA and four grounded Gemini calls.
- [x] Check the two live flags-off workload results and database invariants. [Performance evidence](BENCHMARKS.md#december-25-public-https-baseline)
- [x] Document the environment, evaluator instructions, feature status and AI usage. [README](README.md) · [Architecture](ARCHITECTURE.md) · [AI usage](AI_USAGE.md)
- [x] The live API and Swagger opened in Chrome Incognito. [Live evidence](LIVE_VERIFICATION.md)
- [ ] Confirm the first unattended renewal when it runs. [Daily checklist through January 31](DEPLOYMENT.md#daily-checklist-through-january-31)
- [ ] Review the [walkthrough](INTERVIEW_GUIDE.md), explain the shipped code in your own words, and complete the solo-work attestation yourself.
- [ ] Recheck both links and the three-line description. The official form locks links after submission. Submit before the deadline.

## Evaluator access

Use the live base URL for all calls. POST the official actor envelope to `/api/eval/actors` and use the returned bearer tokens for synthetic customer, restaurant and rider calls. Use the official webhook fixture from the brief. [Request and response contract](CONTRACTS.md) · [Live acceptance matrix](DAY_5.md#scoring-and-evidence-matrix)
