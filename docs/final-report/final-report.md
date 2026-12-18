# PayLink Final Report (DRAFT)

> **Draft for team review.** Facts come from this checkout (`docs/final-report`, Student 1's Phase 5 work at `70f2470`) and, read-only after `git fetch --all --prune`, from `origin/main` (`e83ea39`) and `origin/docs/platform-load-test-results` (`1dccdca`). Teammates' code was read with `git show`/`git diff`, not checked out. Missing input is marked `TO FILL (Student N)` or `TO CONFIRM`; nothing is claimed unless code, tests, commits or docs were read.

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

Added `backend/src/events/`, `notifications/`, `reconciliation/`, `support/`, `health/`, migration `1797244800000`, CI, compose, `scripts/deploy.sh`, `perf/payments.k6.js` and docs (`ADR-architecture-style.md`, `analysis-quality-attributes.md`, `deployment.md`, `report-student4.md`, `observer-notifications.md`, `prompt-log-student4-draft.md`). Load results are on `origin/docs/platform-load-test-results` (`1dccdca`).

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

**Communication style.** In-process NestJS DI through exported services is the default (`PaymentsModule` imports `WalletModule`, `FeeModule`, `LimitModule`, `CommissionModule`, `AuthModule`, `BillersModule`; `CommissionModule` and `TopUpModule` import `WalletModule`; `WalletModule` imports `AuditModule`; `RefundRequestsModule` imports `AuditModule`, `AuthModule`). Protocols sit behind `BillerAdapter`; asynchronous side effects use the broker; repositories sit behind domain interfaces.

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

Wallet runs `hold`, `release`, `charge`, `credit` and `postEntry` each in one transaction, locks the wallet row first (`SELECT ... FOR UPDATE`) and appends ledger rows. Top-up and commission use recovery idempotency (a `PENDING` row + unique/partial-unique indexes). `FeeService` loads PostgreSQL rules and delegates to strategies. `AdminConfigModule` writes config + audit in one transaction. `RefundRequestsModule` only records/decides requests and moves no money.

### 2.2 Student 2 architecture

`PaymentsModule` owns `payments` and orchestrates Student 1's fee/limit/wallet/commission services, its own ports (`BillerAdapterRegistry` from Student 3, `PaymentEventPublisher` from Student 4) and `FraudService`. `payment-state.ts` holds the closed transition map. Their doc lists remaining work: `UNKNOWN` retry worker, outbox, DB duplicate test, concurrency-safe daily-limit check.

### 2.3 Student 3 architecture

`BillersModule` exposes the catalog and adapter registry. `adapters/` has `electroco.adapter.ts` (REST, HMAC-SHA256, piasters), `aquaco.adapter.ts` (SOAP/XML, escaping, timeout/faults) and `topupnet.adapter.ts` (`ACCEPTED`, polling), selected by `biller-adapter.registry.ts`. `topupnet-callback` stores each `event_id` once and applies the wallet outcome. Student 3's doc lists `/reconciliation/import`, `/issues` and resolve endpoints, but `origin/main`'s controller exposes `POST /reconciliation/upload`, `GET /reconciliation/runs`, `GET /reconciliation/runs/:runId`; merge `cb33625` kept Platform's reconciliation and `/import`/`issues` were not found. NetCo (optional) is absent.

### 2.4 Student 4 architecture

Payments publishes `PaymentCompleted`/`Failed`/`Unknown`; `events/` sends them over RabbitMQ (or in-memory) with durable queues and DLQ; `notifications/` observes events with SMS/email/push, unique `(payment, event, channel)`, retry up to 3 times then `UNDELIVERED`; `reconciliation/` snapshots payments from events, compares a settlement CSV, flags differences and audits each run; `support/` searches payments and blocks/unblocks accounts with audit; `health/` checks database and broker (`degraded` if broker absent). Their report's limits: no outbox (publishing is best-effort); compose/deploy were syntax-checked but not run with Docker there.

## 3. Pattern catalogue

**Whole system.** Table 2 lists patterns visible in code on this branch or `origin/main`; anything absent from the repository is not listed.

**Table 2 — Patterns in the code**

| Pattern | Where | Purpose | Evidence |
|---|---|---|---|
| Strategy + simple Factory | `backend/src/fee/strategies/` (`FeeStrategy`, `FixedFeeStrategy`, `PercentageMinimumFeeStrategy`, `TieredFeeStrategy`, `ZeroFeeStrategy`, `create-fee-strategy.ts`) | Different fee rules from the database (FR-16, FR-24) | `docs/patterns/strategy-fees.md`; `fee.service.spec.ts`; `fee-commission.integration-spec.ts` pass here |
| Repository + transaction runner | Domain ports and `TypeOrm*Repository`/`TypeOrm*TransactionRunner` in wallet, fee, limit, admin-config, refund-requests, notifications, reconciliation | Isolate SQL; make one business action one transaction | Unit + integration suites; `typeorm-*-transaction.runner.spec.ts` on `origin/main` |
| Row lock + append-only ledger | `wallet.service.ts`, `ledger_entries`, `trg_ledger_entries_immutable` | Prevent overdraft and double charge under concurrency | `wallet.integration-spec.ts` (hard case #4) passes here |
| Lifecycle State | `backend/src/payments/state/payment-state.ts` (`origin/main`) | Allow only lifecycle transitions (FR-11) | `payment-state.spec.ts`; `docs/patterns/student2-state-pattern.md` |
| Chain of Responsibility | `fraud.service.ts` + `account-status.rule.ts`, `amount-limit.rule.ts`, `velocity.rule.ts` | Ordered fraud checks, stop on first rejection | `fraud.service.spec.ts`; `docs/patterns/student2-chain-of-responsibility.md` |
| Adapter + Registry | `backend/src/billers/adapters/` (`electroco`, `aquaco`, `topupnet`, `biller-adapter.registry.ts`) | Hide REST/JSON vs SOAP/XML behind one port and select by biller | Code on `origin/main`; `docs/patterns/student3-adapter-factory.md`; no adapter spec found |
| Observer | `backend/src/notifications/` (`NOTIFICATION_OBSERVERS`, `SmsChannel`, `EmailChannel`, `PushChannel`, `NotificationsService`) | Notify customer without Payments knowing channels (FR-22, FR-23) | `notifications.service.spec.ts`, `platform.integration-spec.ts` (reported); `docs/patterns/observer-notifications.md` |
| Publish/Subscribe + DLQ | `backend/src/events/` (`RabbitMqEventBus`, `InMemoryEventBus`, `BrokerPaymentEventPublisher`) | Decouple side effects; absorb bursts and failures | `broker-payment-event-publisher.spec.ts`, `rabbitmq.integration-spec.ts` on `origin/main` |
| Guards, roles, validation pipe | `JwtAuthGuard`, `RolesGuard`, `@Roles`, global `ValidationPipe` | Authenticate/authorise and reject malformed input | `guards.spec.ts`; role tests in this branch's integration suites; `main.ts` |

### 3.1 Student 1 patterns

Main patterns: Strategy + Factory, Repository/transaction runner, row-locked append-only ledger, role guards (`docs/report-student1.md`). **Strategy summary (half page):** PayLink has four service types and four fee shapes: fixed, percentage with minimum, tiered, and a promotion replacing the normal fee. Rules live in `fee_rules`, `fee_rule_tiers` and `promotions` so edits apply without redeploy (FR-16, FR-24). The first green version (`764b411`) put all branches in one `if/else` in `FeeService.calculate` (`docs/patterns/strategy-fees.md`). Commit `c915940` moved each shape into a class implementing `FeeStrategy.calculate(amount: Decimal): string`, selected by `createFeeStrategy` from `rule.strategy`; tests were unchanged. `FeeService` validates input, checks an active promotion, loads the rule (tiers only for tiered), gets the strategy and calls it. The note's critique: the factory is still a `switch`, so this is clear Strategy use, not a pluggable rule engine; a new rule kind edits one factory file. Money uses `decimal.js` and half-up rounding (`rounding.ts`), never JS floats.

### 3.2 Student 2 patterns

State + Chain of Responsibility (`docs/student2-payment-engine.md`). States: `INITIATED → FUNDS_HELD | REJECTED`, `FUNDS_HELD → SENT_TO_BILLER`, `SENT_TO_BILLER → COMPLETED | FAILED | UNKNOWN`, `UNKNOWN → COMPLETED | FAILED`, `FAILED → REFUNDED`; final states have no exits and `COMPLETED → REFUNDED` is rejected. `FraudService.assertAllowed` chains `AccountStatusRule` → `AmountLimitRule` → `VelocityRule`, with `dailyLimit` passed from Student 1's `LimitService`. Constructor injection of the biller registry and event-publisher ports is Dependency Inversion.

### 3.3 Student 3 patterns

Adapter + Registry/Factory (`docs/patterns/student3-adapter-factory.md`). `BillerAdapter` is the protocol-neutral port; three adapters translate REST/JSON or SOAP/XML and normalise responses. `BillerAdapterRegistry` maps biller code to adapter; `PaymentsModule` imports `BillersModule` to get it. The callback path stores `event_id` under a unique constraint before applying the wallet outcome. No adapter tests were found, so evidence is code and the note only.

### 3.4 Student 4 patterns

Observer, Publish/Subscribe and Repository (`docs/patterns/observer-notifications.md`, `docs/report-student4.md`). RabbitMQ has durable queues, confirms, DLQ and reconnect; in-memory is the fallback. `NotificationsService` fans events to three channel observers, stores one row per `(payment, event, channel)` so redelivery is idempotent, retries three times then marks `UNDELIVERED`, and runs channels in parallel. A new channel is one observer plus one line in `NotificationsModule`. Weak spot (`docs/analysis-quality-attributes.md`): the event contract is shared by publisher and consumers.

## 4. Tests, coverage and traceability

**Whole system.** Four commands were run on this checkout (`docs/final-report`, HEAD `70f2470`, this branch's backend code) from `backend/` with PostgreSQL 16 from `docker-compose.yml` (`neon-planet-db-1`, port 5432 healthy):

| Command | Result |
|---|---|
| `npm run lint` | exit 0 (`oxlint --type-aware src/ test/`), no warnings |
| `npm run test:cov` | 21 suites, 152 tests passed; 75.83% statements, 71.36% branches, 71.42% functions, 76.54% lines |
| `npm run test:integration` | 7 suites, 46 tests passed, exit 0; one expected logged error from the forced audit-insert rollback test |
| `npm run build` | exit 0 |

Integration environment: `DATABASE_URL=postgresql://paylink:paylink@localhost:5432/paylink`, `JWT_SECRET=final-report-integration-secret`. The integration run applies this branch's 7 migrations to a fresh schema and uses `TRUNCATE` for cleanup. TypeORM repositories are exercised there and their coverage is not merged into `test:cov`. Table 3 gives main coverage rows.

**Table 3 — Coverage on this branch**

| Area | Stmts % | Branch % | Funcs % | Lines % |
|---|---|---|---|---|
| All files | 75.83 | 71.36 | 71.42 | 76.54 |
| `accounts.service.ts` | 95.12 | 77.27 | 100 | 94.87 |
| `admin-config.service.ts` | 99.45 | 96.05 | 100 | 99.45 |
| `audit.service.ts` | 100 | 95.83 | 100 | 100 |
| `commission.service.ts` | 86.48 | 77.35 | 100 | 86.11 |
| `fee.service.ts` | 92.85 | 80 | 100 | 92.3 |
| `limit.service.ts`, `wallet-view.service.ts`, `refund-requests.service.ts` | 100 | 83.3–100 | 100 | 100 |
| `wallet.service.ts` | 94.11 | 80.39 | 100 | 94.01 |

These numbers are only for this branch. Payment, fraud, biller, event, notification, reconciliation and support code is on `origin/main` and was not executed here. Student 4's report records 238 unit tests, 53 PostgreSQL integration tests plus 3 RabbitMQ tests and 71.13% line coverage there (not re-run here). That report also says 17 tables and "all 9 apply" migrations, while `CREATE TABLE` across the 10 migration files on `origin/main` gives **21 tables** (`12 + 1 + 4 + 4`); all migrations applying cleanly still needs re-confirmation.

**Table 4 — TDD / bug-fix evidence (hashes from git history)**

| Area | Red / test commit | Green / fix commit | What history shows |
|---|---|---|---|
| Phase 1 ledger and money | `b0d769f` (ledger); `6dbe88d` (money) | `35cef95`, `f55321b`; `d60a24c` | Ledger red failed with `Cannot find module` (not assertions); money red caught `postEntry(10)` accepted as JS number |
| Phase 2 holds | `922de73` failing tests/stubs | `9be1843` harden concurrency | First test was false-positive; added lock-wait, ten-way hold and concurrent release tests |
| Phase 3 top-up | `6a4eebe` | `663669a` harden top-ups, JWT lifetime | Red/green pair; unique indexes + recovery logic |
| Phase 4 fees/commission | `a204b3a` compiling stubs, failing tests | `764b411` implement; `c915940` Strategy; `d1260fd` register migration | Committed test-first; draft records implementation-first attempt `dc3f818` stashed 07:22 before `a204b3a` at 11:59; commission retry `16c8508` → `157d347` |
| Phase 5 admin/audit | `b50750d` 12 unit / 6 integration failures | `49cf1ae` implement | Red on assertions against fresh DB |
| Phase 5 wallet audit and refunds | `2bd40bd` 2 unit / 1 integration; `3b566f5` 4 unit / 3 integration; `51b1003` | `93948c2`; `c3eb235`; `7acc7c2` | Red/green pairs |
| Student 4 notifications | `12efe0c` failing hard-case #5 tests | `a9fe704` implement retry | Test commit before implementation |
| Student 2 and 3 | Student 2 `c02ca24` tests after `8472631` implementation and `241e5a0` fixes; Student 3 no test commit | — | Student 2 says not red-green evidence; no `billers` spec found |

**Table 5 — Eight hard cases**

| # | Case | Evidence | Status |
|---|---|---|---|
| 1 | Duplicate payment request | `payment.service.spec.ts` describe `pay: hard case #1, duplicate request` (repeat key returns existing; race hits unique key) | Unit tests on `origin/main`; not run here; DB-backed test open in Student 2 checklist |
| 2 | Slow biller (12 s reply, 10 s timeout) | Same spec describe `pay: hard case #2, slow biller`; "becomes UNKNOWN after 10 s and the funds stay held, no charge and no release" | Unit tests; delayed ElectroCo test open in checklist |
| 3 | Biller rejects payment | Spec line 325 comment; tests "releases the hold and refunds when the biller rejects the payment" and late failure | Unit tests; confirmed AquaCo refusal test open |
| 4 | Two concurrent payments, one affordable | Student 1 `wallet.integration-spec.ts`: "allows exactly one of two concurrent holds when only one is affordable", "waits for a competing transaction holding the wallet row lock", plus ten-way hold test | Passed in this branch's integration run; hardened `9be1843` |
| 5 | SMS provider down | Student 4 `notifications.service.spec.ts`; `platform.integration-spec.ts` "hard case #5: a dead SMS provider is retried 3 times then UNDELIVERED, other channels still sent" | Tests exist; reported passing; not re-run; test-first `12efe0c` → `a9fe704` |
| 6 | Not identified in repo | No file names case #6; `docs/progress/student1.md:771` "Optional wallet audit (#6)" is a Phase 5 task label | `TO CONFIRM (user/team): wording, owner, test for hard case #6` |
| 7 | Settlement PAID for payment we show FAILED | `compare-settlement.spec.ts`, `reconciliation.service.spec.ts`, `platform.integration-spec.ts` "hard case #7: a settlement row PAID for a payment we have as FAILED appears in the report and is audited" | Tests exist; reported passing; not re-run |
| 8 | Not identified in repo | No file, comment or test names case #8 | `TO CONFIRM (user/team): wording, owner, test for hard case #8` |

The course brief with the numbered hard cases is not in this repository; labels for #1–#3, #5, #7 come from code comments/tests on `origin/main`, #4 from `docs/report-student1.md`/`ADR-architecture-style.md`. #6 and #8 cannot be matched yet.

**Table 6 — FR traceability (status is from code and tests on `origin/main` unless marked)**

| FR | Status | Evidence and remaining gap |
|---|---|---|
| 1 Registration | Implemented | `AccountsService.registerCustomer` creates BASIC; auth/accounts specs; no gap found |
| 2 Verification upgrade | Implemented | `PATCH /accounts/:userId/verification` (SUPPORT/ADMIN), `upgradeToVerified`; tests |
| 3 Balance/history | Implemented | `WalletViewService`, controller; tests pass here; no gap found |
| 4 Top-up | Implemented (card) | `TopUpService`, idempotency indexes; Phase 3 integration pass here; agent-initiated top-up absent (`TO CONFIRM` if needed) |
| 5 Ledger | Implemented | Immutable trigger, ledger tests; `TRUNCATE` not blocked (documented) |
| 6 Biller admin | Partial | `GET/POST /billers`, add-service; no edit/disable endpoint found; POST only `JwtAuthGuard`, no admin role; no tests |
| 7 View input requirements | Implemented (untested) | `GET /billers/:billerId/services`, `/billers/services/:serviceId`, required fields; no tests found |
| 8 Inquiry/fee preview | Implemented | `PaymentService.inquire` + `FeeService`; spec "returns amount, fee and total from the biller and the fee rules" |
| 9 Pay a bill | Implemented | `PaymentService.pay` orchestrates fee/limit/fraud, hold, adapter, charge/release/commission; unit tests only; no DB e2e test found |
| 10 Idempotent payment | Implemented, DB test missing | key lookup + unique `(customer_id, idempotency_key)` + unit race tests; DB duplicate test open in checklist |
| 11 Lifecycle | Implemented | closed map + 3 state tests; illegal transitions rejected incl. `COMPLETED → REFUNDED` |
| 12 Hold/release | Implemented | wallet tests pass here; PaymentService calls hold/charge/release |
| 13 Timeout/Unknown | Partial | 10 s timeout to `UNKNOWN`, held funds, unit test; 1/5/15-min worker not found (checklist open) |
| 14 Async callbacks | Implemented (untested) | `/callbacks/topupnet`, unique `event_id`; no tests; Student 3 notes multi-step transaction gap |
| 15 Required billers | Implemented (untested) | ElectroCo/AquaCo/TopUpNet adapters + mocks 4001–4003; NetCo optional absent; no adapter tests |
| 16 Fees | Implemented | Strategy classes + seeded DB rules; unit/integration pass here |
| 17 Agent payment/commission | Implemented | AGENT branch in controller; 40% commission in `CommissionService`; unit tests on main; commission tests pass here; no DB e2e agent test found |
| 18 Single/daily limits | Partial | `LimitService` + payment per-payment check + `AmountLimitRule`; daily-limit race open in checklist |
| 19 Velocity | Implemented (unit) | 429 at 5+/60 s; 10-min `blockedUntil`; unit test exists; no concurrency test; blocked status not checked by auth guard (FR-21) |
| 20 Support lookup | Implemented | `SupportController` search/history; `platform.integration-spec.ts` reported passing; not re-run here |
| 21 Block/unblock | Implemented with caveat | `SupportService` updates status + audit; integration test reported passing; login/JWT guard do not check `accountStatus` |
| 22 Notifications | Implemented (simulated) | Observer SMS/email/push; tests reported; providers simulated (`TO CONFIRM` accepted) |
| 23 Retry notifications | Implemented | 3 attempts then `UNDELIVERED`; hard case #5 tests reported; not re-run |
| 24 Edit fees/limits | Implemented | `AdminConfigController`/`AdminConfigService` ADMIN updates; unit + integration pass here |
| 25 Audit money/admin | Partial | audit log + trigger, admin tx audit, payment/top-up/commission context; wallet audit context optional; no test proves 100% of movements audited; `TRUNCATE` not blocked; SupportService saves user then audits in separate call |
| 26 Daily reconciliation | Partial | Platform `/reconciliation/upload`, runs/differences, hard case #7 tests reported; no daily scheduler; Student 3 `/import` and `/issues` not on `origin/main` |
| 27 Refund request | Partial — open decision | `RefundRequestsController` create/list/approve/reject + audit; tests pass here; approval moves no money or changes payment; no FK/check payment exists/owned/`COMPLETED`; `Completed → Refunded` OPEN |
| 28 Daily operational totals | Not found | Only `UC_DailyTotals` in `docs/design/use_case.puml`; no endpoint, service, table or test |

**NFRs.** NFR-1: concurrency/ledger tests pass here; load branch reports zero duplicate keys, double charges or negative balances across 5,181 completed payments. NFR-2 **not met on tested 1 vCPU/4 GB machine**: about 46/s at 100/s target (2,790 of 6,000 started, p95 ~14 s); 40/s held 60 s but p95 3.9 s vs 2 s goal; re-run requested. NFR-3 and NFR-4 have no test/demo found. NFR-5 not demonstrated. NFR-6: 70% line gate passes on this branch (76.54%) and is reported 71.13% on `origin/main`; coverage is whole-code, not domain-only.

### 4.1 Student 1 tests

All command results and Table 3 are Student 1's branch. The 7 integration suites cover wallet/concurrency, top-up, fees/commission, admin config/audit, wallet audit, refunds and fresh migrations. Mutation proofs in `docs/report-student1.md`/`docs/progress/student1.md` are manual checks (removing guard, audit record, trigger or ownership checks failed tests; restored). Gap: `origin/main` payment code is not in this suite.

### 4.2 Student 2 tests

On `origin/main`: `payment-state.spec.ts` (3 tests), `fraud.service.spec.ts` (3 tests), `payment.service.spec.ts` (26 `it` cases). Tests came after implementation. `docs/student2-review-checklist.md` lists open gaps: DB duplicate-key test, 12 s ElectroCo delay test, AquaCo refusal test, `UNKNOWN` worker, concurrency-safe daily limit, agent/ownership policy, fee-income posting, callback/reconciliation integration, CI coverage capture. Not run here.

### 4.3 Student 3 tests

`backend/src/billers` has 14 files and no `*.spec.ts`; `origin/main` has 8 PostgreSQL + 1 RabbitMQ integration specs, none biller-specific. `STUDENT3-TEST-AND-SUBMIT.md` is a manual checklist and `docs/student3-billers-reconciliation.md` says the archive "has not been verified by executing the build/test suite in this environment". Commit `52e556f` has no separate failing-test commit. `TO FILL (Student 3): biller test results/coverage`.

### 4.4 Student 4 tests

`docs/report-student4.md` reports 238 unit, 53 PostgreSQL integration + 3 RabbitMQ tests, 71.13% lines (gate 70%), migrations apply on clean PostgreSQL 16, `/health` = `ok`. Specs on `origin/main` cover events, notifications, reconciliation, support, health, broker and platform/RabbitMQ integration. Hard cases #5/#7 have unit + integration tests (`12efe0c` → `a9fe704`). Not re-run here; load results missed 100/s on 1 vCPU (`1dccdca`).

## 5. Pipeline, gaps and deployment

**Whole system.** This branch's CI has one `build-test` job (checkout, Node 24, `npm ci`, lint, `test:cov`, build, `docker build`), and compose runs app + PostgreSQL 16. Gaps: no PostgreSQL/RabbitMQ services, so the 46 integration tests, fresh migrations and e2e spec never run; no migrate image, deploy or rollback; compose lacks `JWT_SECRET`, RabbitMQ, migrate job and mock billers.

`origin/main` CI adds a coverage summary/artifact, an `integration` job with `postgres:16` and `rabbitmq:3-management` services and `DATABASE_URL`/`RABBITMQ_URL`/`JWT_SECRET` running `npm run test:integration`, an `images` job building `app` and `migrate` and validating compose, and a main-only `deploy` job on a self-hosted runner running `scripts/deploy.sh` (`docs/deployment.md`: `/health` check every 2 s up to 60 s, `.deploy/current`/`previous`, auto rollback, manual `rollback`, forward-only migrations). Gaps: server runner is external/unverified; Student 4 says compose/deploy were syntax-checked but not run with Docker there; no outbox; load target missed.

| Deployment aspect | This branch | `origin/main` |
|---|---|---|
| Services | app + PostgreSQL | app + PostgreSQL + RabbitMQ + migrate + mock billers |
| CI integration tests | not run | Postgres + RabbitMQ service job |
| Images | `docker build` app only | app + migrate images, compose config check |
| Deploy/rollback | none | main-only self-hosted deploy with health check/rollback |
| Performance evidence | none | k6 60 s runs on load branch; NFR-2 missed on 1 vCPU (about 46/s at 100/s target; 40/s held, p95 3.9 s vs 2 s goal) |

**5.1 Student 1.** No CI/compose changes; verification is local (section 4; commands in 8.2). **5.2 Student 2.** No pipeline changes found; `docs/student2-review-checklist.md` lists CI coverage capture as open. **5.3 Student 3.** No pipeline changes found; `STUDENT3-TEST-AND-SUBMIT.md` is a local manual checklist and the suite is unverified by them. **5.4 Student 4.** Author of the CI, compose, deploy script, deployment doc, k6 script and load results above; limits and runner caveat are theirs.

## 6. AI lessons, numbers and incidents

**Whole system.** `docs/prompt-log.md` has 10 numbered entries (1–6 design, 7–10 DevOps), author names are not recorded in the file, 3 entries list "Issues found". On `origin/main` the same 10 plus a "Student 2 — Phase 2 additions" table of 3 rows. The Student 1 draft (10 entries) and Student 4 draft (6 entries) are still only in `docs/drafts/`, not merged into `docs/prompt-log.md`.

| Log | Entries | What the numbers show |
|---|---|---|
| Team `docs/prompt-log.md` | 10 | entries 7–10 DevOps; 3 entries report issues found; author names absent |
| Student 1 draft | 10 | 9/10 record a defect or risk: correctness 3 (2, 4, 6), tests 3 (3, 9, 10), process 3 (1, 5, 8); entry 7 is accepted green workflow |
| Student 2 additions (`origin/main`) | 3 rows | 2 early suggestions rejected and fixed (`COMPLETED → REFUNDED`; hard-coded limits), 1 accepted pending Student 3 integration; explicitly not red-green evidence |
| Student 4 draft (`Claude`) | 6 | 5/6 record an AI issue: 1 unnecessary-deps fix, 2 compile/startup defects, 1 coverage rise 64.9% → 71.13%, 1 accidental `git stash` restored |
| Student 3 prompt entries | 0 found | `TO FILL (Student 3): prompt log entries and numbers` |

Real incidents with evidence (students 1–4): compile-only "red" tests `b0d769f` failed with `Cannot find module` (0 tests ran); money accepted JS number (`postEntry(10)` → `"10.00"`, `6dbe88d` → `d60a24c`); false-positive concurrency test passed without the lock (`922de73` → `9be1843`); top-up double-credit fixed by two unique indexes (`6a4eebe` → `663669a`); implementation-first attempt stashed `dc3f818` at 07:22 before test commit `a204b3a` at 11:59, missing migration fixed `d1260fd`; commission retry used new arguments (`16c8508` → `157d347`); wrong baseline 78 vs real 82 tests, 88 collected with 6 placeholder tests (4 failed), corrected `b374c0d`/`fbee945`; a `CUSTOMER` role mutation on refund approve/reject was left in the tree while a report said clean (no hash; found by `git status`/`git diff`; guard test got 200 instead of 403; restored); Student 4: missing `TooManyRequestsException` and `import type` broke compile, unresolved `JwtService` blocked startup until `AuthModule` import, coverage gate 64.9% vs 70%, accidental `git stash` restored, formatter touched Student 1's migration and was reverted.

**6.1 Student 1 lesson:** check that red tests actually ran, distrust concurrency tests without lock proof, and treat mutation claims carefully (one was left in the tree). Prompt-log draft still needs merging. **6.2 Student 2 lesson:** reject suggestions that contradict the lifecycle or hard-code limits; their log rows document 2 corrections but no red-green commits. **6.3 Student 3:** nothing to summarise; draft entries missing. **6.4 Student 4 lesson:** mocked unit tests missed DI/startup errors until integration ran; raise coverage with real tests, not exclusions; restore accidental stash immediately; tool `Claude`.

## 7. Requirements status and open decisions

**Whole system.** From Table 6: 21 FRs implemented in code (several unit-only/untested/simulated or caveated), 6 partial (FR-6, 13, 18, 25, 26, 27), 1 not found (FR-28). NFR-1 is supported by concurrency tests and load-run checks; NFR-2 missed on the tested machine; NFR-3/NFR-4 have no test found; NFR-5 not demonstrated; NFR-6 passes the whole-code 70% line gate.

Open decisions: (1) FR-27 `Completed → Refunded` is OPEN; approval only sets status and audits, moves no money and does not check payment exists/owner/`COMPLETED` — decide lifecycle then add checks/FK. (2) Limits bill-only vs bill+fee is `TO CONFIRM`; code checks/sums bill amount only. (3) Add missing FKs to `payments` when decided. (4) Approve or refactor direct `users` access by Payments, Support and Notifications. (5) Login/`JwtAuthGuard` ignore blocked status; only payment fraud rejects it. (6) Biller POSTs lack admin role check; edit/disable missing. (7) `UNKNOWN` worker, daily reconciliation scheduler and FR-28 absent. (8) Student 3 docs name `/reconciliation/import` and `/issues`, not on `origin/main`. (9) `TRUNCATE` not blocked by immutable triggers; restrict production role privileges. (10) Re-run NFR-2 on team hardware; confirm deploy runner/rollback and compose with Docker. (11) Student 4 report says 17 tables/9 migrations vs verified 21 tables in 10 migration files. (12) Names, three lead roles and Phase 1 leads missing.

**7.1–7.4 Students.** Student 1: core implemented, no open FR except the audit-coverage decision; Student 2: open checklist (DB duplicate, delayed/refusal tests, `UNKNOWN` worker, limit race, agent policy, CI capture); Student 3: billers untested, prompt log missing, endpoint docs stale; Student 4: platform reported tested, but counts, deployment execution, load re-run and prompt-log merge need confirmation.

## 8. Appendix

**8.1 Commit evidence.** Student 1: Phase 1 `b0d769f`, `35cef95`, `f55321b`, `6dbe88d`, `d60a24c`; Phase 2 `922de73`, `2290b87`, `3fa94d1`, `9be1843`; Phase 3 `991bd19`, `9ab4e9f`, `6a4eebe`, `663669a`, `8cf355b`, `2d3d971`, `7679693`; Phase 4 `a204b3a`, `764b411`, `c915940`, `b5b3cf0`, `176d6c1`, `d1260fd`, `16c8508`, `157d347`, `a9ab4b7`, `b374c0d`, `fbee945`; Phase 5 `b50750d`, `49cf1ae`, `2bd40bd`, `93948c2`, `3b566f5`, `c3eb235`, `702bbfd`, `c33ce20`, `7829c86`, `0a59fba`, `dd49d3b`, `06b5e23`, `51b1003`, `7acc7c2`, `0e58531`, `6945df3`, `2b085e4`, `e406b14`, `bb70a62`; docs `bf4c647`, `9f97161`, `7e017cf`, `ff16e14`, `a23df45`, `8712890`, `a3d3117`, `70f2470`. Teammates on `origin/main`: Student 2 `8472631`, `241e5a0`, `c02ca24`, merged `870fbc3`; Student 3 `52e556f` (merged with Platform in `cb33625`/`e83ea39`); Student 4 `12efe0c`, `a9fe704`, `d32e4fb`, `1290882`, `061c8ff`; load results `1dccdca`.

**8.2 Verification commands** (from `backend/` after starting the Compose database container `neon-planet-db-1` on port 5432):

```powershell
$env:DATABASE_URL = "postgresql://paylink:paylink@localhost:5432/paylink"
$env:JWT_SECRET = "final-report-integration-secret"
npm run lint                 # exit 0, no warnings
npm run test:cov             # 21 suites, 152 passed; 75.83/71.36/71.42/76.54% (stmts/branch/funcs/lines)
npm run test:integration     # 7 suites, 46 passed, exit 0 (expected logged audit-rollback error)
npm run build                # exit 0
```

**8.3 TO FILL / TO CONFIRM requests (paste to each person).**

- **Student 1** — `TO FILL (Student 1): name; merge docs/drafts/prompt-log-student1-draft.md into docs/prompt-log.md and confirm tool/missing prompt text; confirm wallet audit context is required for every money path`. Message: "Please send your final name, merge your 10 prompt-log entries into the team log (noting the tool), and confirm wallet audit coverage."
- **Student 2** — `TO FILL (Student 2): name; tool/model and prompt-log hashes; final payment/fraud test, integration and coverage results on origin/main; which checklist items are complete; any missing CI/files`. Message: "Please send your final name and tool, paste payments/fraud test and coverage results from origin/main, and mark which checklist items are done."
- **Student 3** — `TO FILL (Student 3): name; biller test and coverage results (no spec files found); prompt-log entries and numbers; final endpoint list (/reconciliation/import + /issues vs origin/main's /upload + /runs); NetCo status; mock run evidence`. Message: "Please send your final name, biller test/coverage results, prompt-log entries, final reconciliation endpoint list, and whether anything was run."
- **Student 4** — `TO FILL (Student 4): name; corrected counts (21 tables in 10 migrations vs report's 17/9); rerun tests/coverage on final main; CI run links and whether deploy/rollback/compose were run; merge prompt-log-student4-draft.md (6 entries) into docs/prompt-log.md; re-run k6 on team hardware`. Message: "Please send your final name, fix table/migration counts, paste fresh test/coverage/CI results, confirm whether deploy/rollback was run, merge your draft prompt log, and re-run the load test."
- **User/team `TO CONFIRM`** — `TO CONFIRM (team): four names and three lead roles (requirements, quality/DevOps, architecture) plus Phase 1 leads to check the 'must differ' rule; wording/owner/tests for hard cases #6 and #8 (brief not in repo); FR-27 Completed→Refunded; limit basis bill-only vs bill+fee; FR-4 agent top-up need; direct users-table access; admin role checks for billers; update Student 3/4 docs`. Message: "Please send the four names and the three lead roles (and Phase 1 roles), the hard-case #6/#8 wording, and decisions on refunds, limit basis, agent top-up and ownership exceptions."
