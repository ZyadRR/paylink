# Performance, availability and modifiability

Short analysis of the chosen architecture (see `docs/adr/ADR-architecture-style.md`). Numbers marked **measured** come from runs in this repository; anything not yet measured says so.

## Performance

- The payment path is synchronous and in-process: limits, fee, fraud, wallet hold, biller call, charge. The only broker work on that path is one publish after the state change.
- Notifications are sent after the response and in parallel per channel, so a slow or retrying SMS does not delay email or push.
- Target: 100 payments per second for 60 seconds (`perf/payments.k6.js`). Fraud rules are per customer (5 per 60 s), so the script spreads load over 2,000 customers.
- **Result: NOT YET MEASURED.** It needs the mock billers (Student 3) and the full payment flow running. Fill in from `perf/last-result.json` (requests, rate, p95, p99, failed rate) before submitting.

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
