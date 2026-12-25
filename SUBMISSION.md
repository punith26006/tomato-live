# Competition submission draft

- **GitHub** · [punith26006/tomato-live](https://github.com/punith26006/tomato-live)
- **Live URL** · Pending account eligibility, provisioning approval, and independent HTTPS verification. [Live status](LIVE_VERIFICATION.md)
- **Deadline** · December 27, 2026 at 11:59 PM IST. Keep the submitted endpoint online through January 31, 2027.

## Three-line description

```text
Tomato Live dispatches paid orders asynchronously with PostgreSQL row locks, Redis GEO and BullMQ. A local two-worker test delivered all 300 orders with no duplicate assignments or capacity violations.
Customers track riders over SSE with ETA. Signed, idempotent webhooks record payment. Support answers from order records.
The backend includes route-aware batching, surge prioritization and rate limiting. Next I would measure these on the live host under uneven demand.
```

## Before submitting

- [ ] Check the repository creation time against the organizer's brief unlock. GitHub reported public visibility, branch `main`, and creation on December 21 at 10:15:47 PM IST. Keep genuine commits across all five days.
- [ ] Confirm the latest reviewed code and CI checks. Scan staged files and history for credentials. Keep secrets in ignored environment files.
- [ ] Confirm README, architecture, environment example, safe demo instructions, feature status and AI usage log are available.
- [ ] Verify the actual HTTPS URL in an incognito window and from an independent network. Verify certificate renewal and hosting through January 31.
- [ ] Verify the exact routes, actor hook, offer envelope, payment fixture and headers, order fields, SSE contract, and approved AI tool names.
- [ ] Complete two official live simulator runs with dispatch flags off. Inspect database invariants and timeout logs for each. Verify hosted tool calls. Exercise batching and surge separately and together before claiming live bonus results.
- [ ] Review the [walkthrough](INTERVIEW_GUIDE.md), explain the shipped code in your own words, and complete the solo-work attestation yourself.
- [ ] Recheck both links and the three-line description. The official form locks links after submission. Submit before the deadline.
