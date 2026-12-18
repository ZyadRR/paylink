# Student 4: Platform (Notifications, Reconciliation, DevOps)

**Name:** ____________

## What I built

| Area | What it does | Where |
|---|---|---|
| Event bus | RabbitMQ topic exchange, durable queues, publisher confirms, dead-letter queue, auto-reconnect. In-memory bus when `RABBITMQ_URL` is unset. | `backend/src/events/` |
| Notifications (FR-20 to FR-23) | SMS, email, push from templates, retry 3 times then `UNDELIVERED`, idempotent per (payment, event, channel). | `backend/src/notifications/` |
| Reconciliation (FR-26) | Builds its own payment snapshot from events, parses a biller settlement CSV, produces a difference report, audits each run. | `backend/src/reconciliation/` |
| Support (FR-21, FR-22) | Search payments by reference, customer, status, date; full payment history with notifications; block and unblock accounts with an audit record. | `backend/src/support/` |
| Health | `GET /health`: database required, broker optional. | `backend/src/health/` |
| DevOps | Compose with RabbitMQ and a migration job, CI with coverage, integration tests, image build, deploy with health check and rollback. | `docker-compose.yml`, `.github/workflows/ci.yml`, `scripts/deploy.sh` |

New tables (4): `notifications`, `reconciliation_payment_snapshots`, `reconciliation_runs`, `reconciliation_differences` (migration `1797244800000`). The database now has 17 tables.

New endpoints (8): `GET /health`, `POST /reconciliation/upload`, `GET /reconciliation/runs`, `GET /reconciliation/runs/{id}`, `GET /support/payments`, `GET /support/payments/{reference}`, `POST /support/accounts/{id}/block`, `POST /support/accounts/{id}/unblock` (including health). The generated OpenAPI document lists 31 endpoints in total.

## Hard cases

- **#5 SMS provider down:** `notifications.service.spec.ts` and `platform.integration-spec.ts`. The SMS is tried 3 times and ends `UNDELIVERED`; email and push are `SENT`; publishing never throws.
- **#7 Settlement has a payment we have as Failed:** `compare-settlement.spec.ts`, `reconciliation.service.spec.ts` and `platform.integration-spec.ts`. The report row has type `FAILED_HERE_PAID_AT_BILLER` and `flaggedForSupport: true`.

## TDD evidence

Notification retry: commit `FR-23: add failing tests for notification retry and undelivered (hard case #5)` is followed by `FR-23: implement notifications observer with retry and undelivered status`.

## Measured results

| Item | Result |
|---|---|
| Unit tests | 238 passing |
| Integration tests (Postgres) | 53 passing, plus 3 against a real RabbitMQ |
| Line coverage (whole project) | 71.13% (gate: 70%) |
| Migrations on a clean PostgreSQL 16 | all 9 apply |
| Built app against real Postgres + RabbitMQ | `/health` returns `ok`, both consumer queues have a live consumer |
| 100 payments/s for 60 s | **Not met on a 1 vCPU test machine**: about 46 per second started, 2,782 completed. 40 per second held for the full minute (p95 3.9 s). Needs a re-run on the team's own computer. Details in `docs/analysis-quality-attributes.md`. |
| Zero double charges, zero negative balances under load | Held in both runs (5,181 completed payments, 0 duplicates, 0 double-charged holds, 0 negative ledger buckets) |

## Known limits

- Event publishing is best-effort; no transactional outbox, so an event can be lost if the broker is down at that moment.
- Reconciliation is only as complete as the events it received; a payment that never published an event shows up as `MISSING_IN_OUR_SYSTEM`.
- The deploy pipeline and compose file were written and syntax-checked but not run with Docker in my environment.

## Documents

ADR architecture style, quality-attribute analysis, deployment and rollback guide, Observer pattern note: see `docs/`.
