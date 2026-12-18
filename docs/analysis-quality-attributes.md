# Performance, availability and modifiability

Short analysis of the chosen architecture (see `docs/adr/ADR-architecture-style.md`). Numbers marked **measured** come from runs in this repository; anything not yet measured says so.

## Performance

- The payment path is synchronous and in-process: limits, fee, fraud, wallet hold, biller call, charge. The only broker work on that path is one publish after the state change.
- Notifications are sent after the response and in parallel per channel, so a slow or retrying SMS does not delay email or push.
- Target: 100 payments per second for 60 seconds (`perf/payments.k6.js`). Fraud rules are per customer (5 per 60 s), so the script spreads the load over 2,000 customers.

### Load test results (measured)

**Environment (not representative of a real server):** one virtual machine with 1 vCPU and 4 GB RAM running everything at once: the app, PostgreSQL 16, RabbitMQ, the three mock billers and k6. 2,000 customers, each with a 1,000 EGP wallet. Every payment is an ElectroCo electricity bill of 125.50 EGP plus a 2.50 EGP fee. No faults injected. 60 seconds per run.

| Target rate | Payments started | Completed | Failed requests | Latency p95 | Result |
|---|---|---|---|---|---|
| 100 per second | about 2,790 of 6,000 (about 46 per second) | 2,782 | 8 (0.17%) | about 14 s (all requests) | **Target not met on this machine.** k6 ran out of virtual users (600) because responses became slow, so about 3,200 payments were never started. |
| 40 per second | 2,401 (target 2,400) | 2,399 | 2 | 3.9 s | Rate held for the full minute, but p95 is above our 2 s goal. |

What we can say: on 1 vCPU the system sustained 40 payments per second and not 100. What we cannot say: whether the 100 per second target is met on a normal machine, or what the bottleneck is. We did not profile it. **Re-run on the team's own computer and replace this table before submitting** (see below).

### Correctness under load (measured, both runs)

| Check | Result |
|---|---|
| Duplicate idempotency keys (same customer and key twice) | 0 |
| Payments with more than one charged hold (double charge) | 0 |
| Wallet balance buckets below zero (from the ledger) | 0 |
| Ledger entries per completed payment | 2 (hold and charge), equal in number to 2 x payments |
| Reconciliation snapshots vs completed payments | equal (2,782 and 2,399) |
| Notification and reconciliation queues after the run | drained to 0 within 8 seconds at 40 per second (a backlog was still being worked off after the 100 per second run, which is how the broker is meant to absorb bursts) |

The non-functional requirements "zero double charges" and "zero negative balances" therefore held in these two runs, which together cover 5,181 completed payments.

### How to reproduce

```bash
docker compose up --build -d
k6 run -e BASE_URL=http://localhost:3000 perf/payments.k6.js
# lower rate: -e RATE=40      shorter: -e DURATION=30s
```
The script registers 2,000 customers through the API (a few minutes because passwords are hashed) and tops up their wallets before the timed part. The result is also written to `perf/last-result.json`.

## Availability

- **SMS provider down:** the payment completes. The SMS is retried 3 times (delays 1 s, then 5 s) and marked `UNDELIVERED`; email and push are unaffected. **Measured:** hard case #5 passes in unit tests and against Postgres (3 attempts, status `UNDELIVERED`, other channels `SENT`).
- **Broker down:** payments still complete; the publish failure is logged and `/health` shows `degraded`. The app reconnects automatically every 2 s. Events published during the outage are lost (no outbox yet).
- **Consumer crash or bug:** the message goes to the dead-letter queue. **Measured** against a real RabbitMQ: a throwing handler is called once and the message lands in `paylink.dead-letter`.
- **Bad deploy:** `scripts/deploy.sh` health-checks the new release and rolls back to the previous image automatically (`docs/deployment.md`).
- **Database down:** `/health` returns 503, which fails the deploy health check.

## Modifiability

- **New notification channel:** write one class (a `TemplateChannel` subclass), add one line to the observer list in `NotificationsModule`, add templates. Nothing else changes.
- **New event consumer:** declare a queue and routing keys. Payment Processing is not edited.
- **New settlement difference type:** one function in `compare-settlement.ts` and one value in the type union.
- **New channel template text:** only `notification-templates.ts`.
- Weak spot: the event contract (`payment-event.message.ts`) is shared by publisher and consumers, so changing a field needs a coordinated change.
