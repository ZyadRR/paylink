# PayLink Final Report (DRAFT)

> **Draft for team review.** Facts come from this checkout (`docs/final-report`, Student 1's Phase 5 work at `70f2470`) and, read-only after `git fetch --all --prune`, from `origin/main` (`e83ea39`) and `origin/docs/platform-load-test-results` (`1dccdca`). Teammates' code is on `origin/main` and was read with `git show`/`git diff`, not checked out. Missing input is marked `TO FILL (Student N)` or `TO CONFIRM`. Nothing is claimed unless code, tests, commits or teammate documents were read.

## 1. Project and team

**Whole system.** PayLink is a backend for paying electricity, water, mobile top-up and internet bills in Egypt (README; `docs/PayLink_Requirements_Humanized.md` §1). Stack: NestJS/TypeScript, PostgreSQL 16, Docker Compose, GitHub Actions (README). The requirements pack has 28 functional requirements (FR-1–FR-28), 6 non-functional targets (NFR-1–NFR-6) and 12 fixed business rules. Mandatory billers are ElectroCo (REST/JSON), AquaCo (SOAP/XML) and TopUpNet (REST/JSON with asynchronous callback); NetCo (CSV batch) is optional (§8).

The team has four students. Student names are not recorded in the repository: `TO FILL (names)`. The current three lead roles are also not recorded: `TO FILL (requirements lead, quality/DevOps lead, architecture lead)`. Phase 1 role holders are not recorded either, so the rule that these three leads differ from Phase 1 is `TO CONFIRM`.

**Table 1 — Students, roles and main evidence**

| Student | Role / owned area | Evidence on `origin/main` |
|---|---|---|
| 1 | Accounts, auth, wallet, fees, commission, limits, admin config, audit, refund requests (`docs/report-student1.md`) | `accounts`, `auth`, `wallet`, `fee`, `commission`, `limit`, `admin-config`, `audit`, `refund-requests`; 5 phases of commits |
| 2 | Payment engine, lifecycle, fraud checks (`docs/student2-payment-engine.md`) | `payments`, `fraud`, migration `1797158400000`, `ADR-002`; commits `8472631`, `241e5a0`, `c02ca24`, merged in `870fbc3` |
| 3 | Biller catalog, adapters, callbacks (`docs/student3-billers-reconciliation.md`) | `billers` (14 files, 3 adapters), mocks, migration `1797240000000`; commit `52e556f` |
| 4 | Events, notifications, reconciliation, support, health, DevOps (`docs/report-student4.md`) | `events`, `notifications`, `reconciliation`, `support`, `health`, migration `1797244800000`, CI, compose, deploy script; commits `12efe0c`–`061c8ff` |

### 1.1 Student 1

Built the money core: registration/login (Argon2id, JWT), wallet balances summed from an append-only ledger, holds/release/charge/credit with row locks, simulated-card top-ups, database-backed fees via Strategy, agent commission, configurable limits, audited admin config and refund requests (`docs/report-student1.md`; `backend/src/`). Verified on this branch: 152 unit tests, 46 integration tests (`section 4`).

### 1.2 Student 2

Added `backend/src/payments/` (entity, closed state machine, service, controller, DTOs, adapter/event ports) and `backend/src/fraud/` (account-status, amount/daily-limit, velocity rules), plus `docs/student2-payment-engine.md`, `docs/student2-review-checklist.md`, `ADR-002` and two pattern notes. Their document calls the work an implementation patch, not proof that Phase 2 is complete, and lists open items (`section 4.2`).

### 1.3 Student 3

Added `backend/src/billers/`: biller/service entities, required fields, controller/service, ElectroCo/AquaCo/TopUpNet adapters, `BillerAdapterRegistry`, TopUpNet callback controller/service, `topupnet_callback_events`, and `backend/mocks/server.js` on ports 4001–4003. Docs: `docs/student3-billers-reconciliation.md`, `docs/patterns/student3-adapter-factory.md`, `STUDENT3-TEST-AND-SUBMIT.md`. No `*.spec.ts` exists under `billers`.

### 1.4 Student 4

Added `backend/src/events/`, `notifications/`, `reconciliation/`, `support/`, `health/`, migration `1797244800000`, expanded `.github/workflows/ci.yml`, `docker-compose.yml`, `scripts/deploy.sh`, `perf/payments.k6.js`, and docs (`ADR-architecture-style.md`, `analysis-quality-attributes.md`, `deployment.md`, `report-student4.md`, `patterns/observer-notifications.md`, `drafts/prompt-log-student4-draft.md`). Load-test results are on `origin/docs/platform-load-test-results` (`1dccdca`).

## 2. Architecture overview

**Whole system.** PayLink is a modular monolith with an event-driven edge (`docs/adr/ADR-architecture-style.md`, Option 3): money-critical work stays in one NestJS process and one PostgreSQL database; Notifications and Reconciliation consume payment events from RabbitMQ, with an in-memory bus when `RABBITMQ_URL` is unset (`backend/src/events/events.module.ts`). Mock billers are separate Node processes in Compose. HTTP input is validated globally (`ValidationPipe` with `whitelist`, `forbidNonWhitelisted`) and OpenAPI is served at `/docs` (`backend/src/main.ts`).

Design files in `docs/design/`: `use_case.puml`, `Class.puml`, `ERD.puml`, `state.puml`, `Sequence_Diagram.puml` (refund of a failed payment) and `sequence_pay_bill.puml`. They describe the planned system; implemented vs planned is separated below.

```mermaid
flowchart LR
  Client --> Auth[AuthModule]
  Client --> Accounts[AccountsModule]
  Client --> Payments[PaymentsModule]
  Client --> Billers[BillersModule]
  Client --> Admin[AdminConfigModule]
  Client --> Refunds[RefundRequestsModule]
  Client --> Support[SupportModule]
  Auth --> Accounts
  Accounts --> Wallet[WalletModule]
  TopUp[TopUpModule] --> Wallet
  Payments --> Fraud[FraudService]
  Payments --> Fee[FeeModule]
  Payments --> Limit[LimitModule]
  Payments --> Wallet
  Payments --> Commission[CommissionModule]
  Payments --> Billers
  Payments -. publishes .-> Events[EventsModule / RabbitMQ]
  Commission --> Wallet
  Wallet --> Audit[AuditModule]
  Admin --> Audit
  Admin --> Auth
  Refunds --> Audit
  Refunds --> Auth
  Reconciliation --> Audit
  Reconciliation --> Auth
  Support --> Audit
  Support --> Auth
  Support --> Notifications
  Events -. consumes .-> Notifications[NotificationsModule]
  Events -. consumes .-> Reconciliation[ReconciliationModule]
```

Solid arrows are NestJS imports from `*.module.ts` on `origin/main`; dotted arrows are publish/consume through the global `EventsModule` (consumers do not import it). All boxes exist on `origin/main`; `HealthModule` is omitted for readability. This checkout contains only `accounts`, `auth`, `wallet`, `fee`, `commission`, `limit`, `admin-config`, `audit`, `refund-requests`, `database` and root app files. `payments`, `fraud`, `billers`, `events`, `notifications`, `reconciliation`, `support` and `health` exist only on `origin/main`/its merged features, not in this working tree.

Payment flow on `origin/main`: fee/limit/fraud pre-checks → `WalletService.hold` → biller adapter `pay` → success: `WalletService.charge` + `CommissionService.creditForPayment`; rejection: `WalletService.release`; timeout: `UNKNOWN` with funds still held (`backend/src/payments/payment.service.ts`). Payment events are published after the state change for Notifications and Reconciliation.

**Communication style.** In-process NestJS DI through exported services is the default (`PaymentsModule` imports `WalletModule`, `FeeModule`, `LimitModule`, `CommissionModule`, `AuthModule`, `BillersModule`; `CommissionModule` and `TopUpModule` import `WalletModule`; `WalletModule` imports `AuditModule`; `RefundRequestsModule` imports `AuditModule` and `AuthModule`). Protocol details sit behind `BillerAdapter`; asynchronous side effects go over the broker. Repositories sit behind domain interfaces (`backend/src/wallet/domain/*.repository.ts`, `notifications/repositories/typeorm-notification.repository.ts`).

**Data ownership.** `docs/adr/ADR-data-ownership.md` chose Option 2: one database, one owning module per table, other modules call the owner's service. The rule is enforced by review only. The documented exception is `AdminConfigModule`/`AdminConfigService`, which reads/writes `fee_rules`, `fee_rule_tiers`, `promotions` and `limit_rules` through its own repository and writes the audit row via `AuditService.record(..., manager)` in the same transaction. `payments` is owned by Payments; biller/callback tables by Biller Integration; notification/reconciliation tables by Platform. The ADR left `commissions.payment_id`, `ledger_entries.payment_id`, `holds.payment_id` and `refund_requests.payment_id` as plain `BIGINT` without FKs because `payments` did not exist; on `origin/main`, where `payments` exists, only `topupnet_callback_events.payment_id` has `REFERENCES payments(payment_id)` (checked across all migrations). Deviations found on `origin/main`: `PaymentsModule` injects the `users` repository and writes `blockedUntil`/`blockReason` on velocity abuse; `SupportModule` injects `users` and is commented "the one writer of block state on users"; `TypeOrmRecipientResolver` reads `users` read-only for contact details. These are reported as gaps, not approved exceptions.

**Database tables (from migration files).** This branch has 12 tables in 7 migrations; `origin/main` has 21 tables in 10 migrations (counted by matching `CREATE TABLE`).

| Migration | Tables / key objects |
|---|---|
| `1796515200000-CreateWalletLedger` | `users`, `wallets`, `ledger_entries` |
| `1796601600000-CreateWalletHolds` | `holds`; trigger `trg_ledger_entries_immutable` |
| `1796688000000-CreateTopUps` | `top_ups`; FK `ledger_entries.topup_id` |
| `1796774400000-HardenTopUps` | no table; unique `top_ups(user_id, idempotency_key)` and partial unique `ledger_entries(topup_id)` for `TOPUP` |
| `1796889600000-CreateFeeRulesAndCommissions` | `fee_rules`, `fee_rule_tiers`, `promotions`, `commissions`; unique `ledger_entries(commission_id)` for `COMMISSION`; seeds |
| `1796976000000-CreateLimitsAndAudit` | `limit_rules`, `audit_logs`; trigger `trg_audit_logs_immutable` |
| `1797062400000-CreateRefundRequests` | `refund_requests`; partial unique active request per payment |
| `1797158400000-CreatePayments` (`origin/main`) | `payments`; unique `(customer_id, idempotency_key)` |
| `1797240000000-CreateBillersAndReconciliation` (`origin/main`) | `billers`, `biller_services`, `biller_required_fields`, `topupnet_callback_events` |
| `1797244800000-CreateNotificationsAndReconciliation` (`origin/main`) | `notifications`, `reconciliation_payment_snapshots`, `reconciliation_runs`, `reconciliation_differences` |

Money is `NUMERIC(12,2)`; balances are summed from signed `ledger_entries` (`AVAILABLE`/`HELD`), never stored as an editable column. Both immutability triggers block row-level `UPDATE`/`DELETE` only; they do not block `TRUNCATE` (`docs/progress/student1.md`; integration test "blocks ledger UPDATE and DELETE but allows TRUNCATE").

### 2.1 Student 1 architecture

Wallet (money owner) runs `hold`, `release`, `charge`, `credit` and `postEntry` each in one `DataSource.transaction`, locking the wallet row first (`SELECT ... FOR UPDATE`) and appending ledger rows. Top-up and commission use recovery idempotency: a `PENDING` row plus unique/partial-unique indexes; a retry converges without a second credit. `FeeService` reads PostgreSQL rules and delegates to strategies. `AdminConfigModule` writes config + audit in one transaction. `RefundRequestsModule` records/decides requests only and moves no money.

### 2.2 Student 2 architecture

`PaymentsModule` owns `payments` and orchestrates Student 1's `FeeService`, `LimitService`, `WalletService`, `CommissionService`, its own ports (`BillerAdapterRegistry` implemented by Student 3, `PaymentEventPublisher` implemented by Student 4) and `FraudService`. `payment-state.ts` holds the closed transition map. Their document lists remaining work: `UNKNOWN` retry worker, transactional outbox, DB-backed duplicate test, concurrency-safe daily-limit check.

### 2.3 Student 3 architecture

`BillersModule` exposes catalog endpoints and the adapter registry used by Payments. `adapters/` has `electroco.adapter.ts` (REST, HMAC-SHA256, piasters), `aquaco.adapter.ts` (SOAP/XML, escaping, timeout/faults) and `topupnet.adapter.ts` (`ACCEPTED`, status polling), selected by `biller-adapter.registry.ts`. `topupnet-callback.controller.ts`/`.service.ts` stores each provider `event_id` once and applies the wallet outcome. Note: Student 3's doc lists `/reconciliation/import`, `/reconciliation/issues` and resolve endpoints, but `origin/main`'s reconciliation controller exposes `POST /reconciliation/upload`, `GET /reconciliation/runs`, `GET /reconciliation/runs/:runId`; merge `cb33625` kept Platform's reconciliation, and `/import`/`issues` were not found in `origin/main`. NetCo (optional) is absent.

### 2.4 Student 4 architecture

Platform is the event-driven edge: Payments publishes `PaymentCompleted`/`Failed`/`Unknown`; `events/` delivers via RabbitMQ (or in-memory) with durable queues and DLQ; `notifications/` observes events with SMS/email/push channels, unique `(payment, event, channel)`, retry up to 3 times then `UNDELIVERED`; `reconciliation/` snapshots payments from events and compares a settlement CSV, flagging differences and auditing each run; `support/` searches payments and blocks/unblocks accounts with audit; `health/` checks database (required) and broker (optional, `degraded`). Known limits in their report: publishing is best-effort with no outbox; compose/deploy were syntax-checked but not run with Docker in their environment.
