# PayLink — Final Report Draft

**Course:** Year Work Project (official title/code: TO CONFIRM (team)) · **Date:** 18 December 2026
**Repository:** https://github.com/ZyadRR/paylink
**Team:** Youssef Mohamed · Mohamed Bahaa · Youssef Shafey · Zyad Ramy

> Team review draft. It follows the Phase 2 split plan (`docs/drafts/team-split.md`) and uses repository files, commits and command output as evidence. Facts from `origin/main` and `origin/docs/platform-load-test-results` were read only via `git show`/`git grep`/`git log`, not merged into this branch. The `docs/final-report` tree contains Youssef Mohamed's Money Core modules, so local test results cover that area only.

## 1. Project and team

PayLink is a bill-payment backend for electricity, water, mobile top-up and internet bills in Egypt (README: "Bill-payment backend for the Year Work Project"). The planned Phase 2 scope is a NestJS/TypeScript + PostgreSQL + Docker system with six modules — Accounts & Wallet, Biller Catalog, Payment Processing, Biller Integration, Fees & Commissions, Notifications — plus Fraud and Reconciliation, 10+ tables/migrations, 20+ OpenAPI endpoints, three mock billers, eight hard-case tests, 70%+ coverage in the pipeline, five+ patterns, three ADRs, event-driven Notifications/Reconciliation, ElectroCo v2, CI/CD with local deploy and rollback, a deployment comparison, an 8-minute demo and documentation. The table is the planned allocation; implementation evidence follows.

| Student | Planned modules | FRs | Patterns | Hard cases | ADRs / documents |
|---|---|---|---|---|---|
| Youssef Mohamed | Money Core: Accounts & Wallet, Fees & Commissions, audit, refunds, limits, admin config | FR-1,2,3,4,5,16,17 (commission),24,25,27 | Strategy | #4 | Data ownership ADR; module report; Strategy note |
| Mohamed Bahaa | Payment Engine: Payment Processing + Fraud | FR-8,9,10,11,12,13,17 (agent),18,19 | State; Chain of Responsibility | #1, #2; payment logic for #3 | Module communication ADR; payment notes |
| Youssef Shafey | Billers: Catalog, Integration, mock billers | FR-6,7,14,15 (NetCo optional) | Adapter; Factory | #3, #6, #8; ElectroCo v2 | Deployment comparison |
| Zyad Ramy | Platform: Notifications, Reconciliation, DevOps, README/report assembly | FR-20,21,22,23,26; FR-28 if time | Observer | #5, #7 | Architecture-style ADR; quality analysis; DevOps docs; demo assembly |

**Lead roles:** TO FILL (roles): requirements lead, quality/DevOps lead and architecture lead must be named and differ from Phase 1.

**Evidence boundary.** Local checks on 18 Dec 2026: lint, build, 21 unit suites / 152 tests, 7 integration suites / 46 tests, 76.54% lines (section 4). On `origin/main` (`e83ea39`) the teammates' merged code exists; Student 4's report states 238 unit tests, 53 PostgreSQL + 3 RabbitMQ integration tests and 71.13% lines — teammate-reported, not re-run here. The load branch adds `1dccdca`.

## 2. Architecture overview

### 2.1 Style, ownership and diagrams

PayLink is a modular monolith (NestJS + one PostgreSQL database) with RabbitMQ for asynchronous side effects (`docs/adr/ADR-architecture-style.md`, `ADR-002-payment-module-communication.md`, `ADR-data-ownership.md`). Design diagrams are in `docs/design/`: `use_case.puml`, `Class.puml`, `ERD.puml`, `state.puml`, `Sequence_Diagram.puml`, `sequence_pay_bill.puml`. Modules use exported services (Wallet, Fee, Limit, Commission, Audit), a biller adapter registry and payment events (`ADR-002` option B). The data-ownership ADR chooses one DB with one owning module per table (option 2); other modules call the owner's service, enforced by review not by PostgreSQL. One documented exception is `AdminConfigModule`, which writes fee/promotion/limit tables plus the audit row in one transaction.

Deviations on `origin/main`: `PaymentService` injects the `User` repository, reads customer/agent rows and writes velocity block fields; `SupportService` injects `User` and writes block state + audit; `TypeOrmRecipientResolver` reads users read-only. TO CONFIRM (team): approve a documented exception or route these through AccountsService.

```mermaid
flowchart TB
  U[Customer / Agent / Support / Admin] --> AUTH[Auth & Accounts<br/>Youssef Mohamed · local]
  U --> PAY[Payments + Fraud<br/>Mohamed Bahaa · planned split / origin-main only]:::planned
  AUTH --> WALLET[Wallet + Ledger<br/>Youssef Mohamed · local]
  AUTH --> ADM[Admin config + Limit + Audit<br/>Youssef Mohamed · local]
  PAY -->|inquiry / fee preview| FEE[Fee + Commission<br/>Youssef Mohamed · local]
  PAY -->|hold / charge / release| WALLET
  PAY -->|ordered fraud rules| FRAUD[Account / limit / velocity checks]:::planned
  PAY -->|adapter registry| BILLERS[Biller adapters + mocks<br/>Youssef Shafey · origin-main only]:::planned
  BILLERS --> EXT[(ElectroCo / AquaCo / TopUpNet)]
  PAY -->|payment events| MQ[(RabbitMQ / in-memory bus)]:::planned
  MQ --> NOTIF[Notifications<br/>Zyad Ramy · origin-main only]:::planned
  MQ --> RECON[Reconciliation + Support<br/>Zyad Ramy · origin-main only]:::planned
  classDef planned fill:#f4f4f4,stroke:#555,stroke-dasharray:5 5
```

Dashed nodes are split modules present on `origin/main` but absent from this local tree; they were inspected read-only, not executed here. NetCo (FR-15) and FR-28 were not found.

### 2.2 Payment flow and events

On `origin/main`: authenticate → inquiry through the biller adapter + fee preview → validate payment and take the live bill amount → fraud chain (account, single/daily limit, velocity) → wallet hold under transaction + row lock → biller call → charge and `COMPLETED`, or release/refund on confirmed failure. Slow, thrown or async calls become `UNKNOWN` with the hold still active; `UNKNOWN` is never auto-refunded. Agent payments credit 40% of the fee to the agent. `PaymentCompleted`, `PaymentFailed` and `PaymentUnknown` are published after state changes. RabbitMQ has a topic exchange, durable queues, publisher confirms, dead-letter queue and reconnect, with an in-memory bus when `RABBITMQ_URL` is unset; publish failure is logged/swallowed so payments do not fail, but events during an outage are lost (no outbox).

### 2.3 Database tables and migrations

Local: 7 migrations creating 12 tables. `origin/main`: 10 migrations and 21 `CREATE TABLE` statements (counted from `git ls-tree`/`git show`):

| Owner | Tables | Migrations |
|---|---|---|
| Youssef Mohamed (local) | `users`, `wallets`, `ledger_entries`, `holds`, `top_ups`, `fee_rules`, `fee_rule_tiers`, `promotions`, `commissions`, `limit_rules`, `audit_logs`, `refund_requests` | 7 files, `1796515200000`–`1797062400000` |
| Mohamed Bahaa (main) | `payments` | `1797158400000-CreatePayments.ts` |
| Youssef Shafey (main) | `billers`, `biller_services`, `biller_required_fields`, `topupnet_callback_events` | `1797240000000-CreateBillersAndReconciliation.ts` |
| Zyad Ramy (main) | `notifications`, `reconciliation_payment_snapshots`, `reconciliation_runs`, `reconciliation_differences` | `1797244800000-CreateNotificationsAndReconciliation.ts` |

Amounts are exact numeric types; wallet balance is derived from append-only `ledger_entries`. Triggers `trg_ledger_entries_immutable` and `trg_audit_logs_immutable` block row `UPDATE`/`DELETE` but not `TRUNCATE` (the local integration test records this). `commissions.payment_id`, `ledger_entries.payment_id`, `holds.payment_id` and `refund_requests.payment_id` are plain `BIGINT` with no FK; only `topupnet_callback_events.payment_id` references `payments`. Student 4's report says "17 tables"/"9 migrations" while the merged tree has 21/10. TO CONFIRM (Zyad Ramy): update counts and confirm all 10 migrations on a fresh database.

### 2.4 Quality-attribute analysis (condensed from `docs/analysis-quality-attributes.md`)

- **Performance:** payment path is synchronous/in-process; one broker publish after the state change; channels run in parallel. k6 targets 100 payments/s for 60 s over 2,000 customers. On 1 vCPU / 4 GB (everything together), the 100/s run started ~2,790/6,000 (~46/s), completed 2,782, failed 8 (0.17%), p95 ~14 s, and exhausted 600 VUs; at 40/s it started 2,401, completed 2,399, failed 2, p95 3.9 s. **NFR-2 is not met on that machine**; rerun on team hardware is required and no profiling exists. Correctness held: 0 duplicate keys, 0 double-charged holds, 0 negative buckets across 5,181 completed payments.
- **Availability:** SMS down → retry 3 times (1 s, 5 s), `UNDELIVERED`, email/push unaffected; broker down → payment completes, `/health` degraded, events lost; consumer throw → `paylink.dead-letter`; DB down → `/health` 503; bad deploy → `scripts/deploy.sh` health check then rollback.
- **Modifiability:** new channel = channel class + one observer registration + template; new consumer = queue/routing binding; new difference type = one function + union; template edits are isolated. Weak spot: shared payment-event contract.

## 3. Pattern catalogue

| Pattern | Problem | Folder / files | Owner | Evidence and gaps |
|---|---|---|---|---|
| Strategy | Four fee types + promotions, DB rules, exact money | `backend/src/fee/strategies/`, `fee/fee.service.ts` (local) | Youssef Mohamed | `docs/patterns/strategy-fees.md`; if/else `764b411` → Strategy `c915940`, tests unchanged |
| Adapter | Different biller protocols | `backend/src/billers/adapters/` (main) | Youssef Shafey | ElectroCo `/v2` REST HMAC/piasters; AquaCo SOAP/XML; TopUpNet accepted/polling; no `*.spec.ts` under `billers`/`mocks` → TO FILL (Youssef Shafey): tests |
| Factory/Registry | Pick adapter by provider code | `billers/adapters/biller-adapter.registry.ts` (main) | Youssef Shafey | Registry maps `ELECTROCO`, `AQUACO`, `TOPUPNET`; injected via `BILLER_ADAPTER_REGISTRY`; no registry test found → TO FILL (Youssef Shafey) |
| State | Illegal payment transitions/refund of `UNKNOWN` | `payments/state/payment-state.ts` (main) | Mohamed Bahaa | `student2-state-pattern.md`; `payment-state.spec.ts` tests allowed path, forbidden refunds, `FAILED -> REFUNDED` |
| Chain of Responsibility | Ordered fraud checks | `fraud/fraud-rule.interface.ts`, `fraud/rules/` (main) | Mohamed Bahaa | `student2-chain-of-responsibility.md`; `fraud.service.spec.ts`; limits from `LimitService`, not hard-coded |
| Observer | Independent channel delivery/retry | `notifications/` (main) | Zyad Ramy | `observer-notifications.md` has TODO prompt/critique → TO FILL (Zyad Ramy); tests in notifications specs + platform integration |

### 3.1 Strategy — Youssef Mohamed

`FeeService.calculate(serviceType, amount, date)` supports fixed (2.50 electricity/water), percentage with minimum (top-up 1.5%, min 1.00), tiered (internet 2.00 up to 200, 4.00 above) and promotion windows from PostgreSQL, using strings/`Decimal` (`docs/patterns/strategy-fees.md`). The first green version (`764b411`) put everything in `FeeService`, with a promotion check and `if (rule.strategy === 'FIXED') ... else if (PERCENTAGE_MINIMUM) ... else if (TIERED) ...`, tier lookup and rounding in one method.

At `c915940` the branches became `FixedFeeStrategy`, `PercentageMinimumFeeStrategy`, `TieredFeeStrategy`, `ZeroFeeStrategy`, an interface and `createFeeStrategy`; tests were unchanged. `FeeService` validates input, checks promotion, loads rule/tiers and calls `strategy.calculate(value)`:

```ts
const rule = await this.rules.findActiveRule(serviceType);
if (!rule) throw new NotFoundException(`No active fee rule for ${serviceType}`);
const tiers = rule.strategy === 'TIERED' ? await this.rules.findTiers(rule.ruleId) : [];
return { serviceType, fee: createFeeStrategy(rule, tiers).calculate(value), promotion: false };
```

The recorded prompt asked for the four rules and promotion from DB (FR-24), then the simple version, Strategy refactor and self-critique. Critique: each rule has its own class/tests, but the factory still switches on `strategy` (not fully Open/Closed); six files replace one; `serviceType` is used only for errors; `FeeService` still loads tiers; `ZeroFeeStrategy` ignores its argument. Verdict: keep for clarity/testing, not a pluggable runtime engine.

### 3.2 Adapter and Factory — Youssef Shafey

The adapter port exposes `inquiry`, `pay`, `queryStatus`. On `origin/main`, ElectroCo calls `/v2/inquiry|pay|status`, converts via `amountPiasters` and signs with HMAC-SHA256 `x-signature`; AquaCo handles SOAP/XML escaping, timeout and faults; TopUpNet returns `ACCEPTED` then polls status. Mock servers run on 4001–4003 with `MOCK_ELECTROCO_FAIL`, `MOCK_AQUACO_FAIL`, `MOCK_TOPUPNET_FINAL_STATUS`. The registry hides concrete adapters. No adapter/registry tests or AI prompt/critique note were found (`student3-adapter-factory.md` is short). TO FILL (Youssef Shafey): tests, before/AI prompt/critique/final-code note, and MODIFIABILITY proof.

### 3.3 State and Chain of Responsibility — Mohamed Bahaa

`payment-state.ts` fixes transitions: `INITIATED → FUNDS_HELD|REJECTED`; `FUNDS_HELD → SENT_TO_BILLER`; `SENT_TO_BILLER → COMPLETED|FAILED|UNKNOWN`; `UNKNOWN → COMPLETED|FAILED`; `FAILED → REFUNDED`; final = `COMPLETED|REJECTED|REFUNDED`. `payment-state.spec.ts` rejects refunds from `UNKNOWN`/`COMPLETED`. Fraud chain rules are account status, amount/daily limit and velocity, stopping at first rejection; daily limit comes from `LimitService`; velocity blocks 10 minutes after 5 payments in 60 s. Docs include prompts, critique of hard-coded limits/`COMPLETED → REFUNDED`, and trade-offs. TDD order caveat is in 4.3.

### 3.4 Observer — Zyad Ramy

`NotificationsService` notifies registered observers; `SmsChannel`, `EmailChannel`, `PushChannel` run in parallel; unique `(payment, event, channel)` ignores redelivery; failures retry 3 times then `UNDELIVERED` without throwing. Tests are in `notifications.service.spec.ts`, `channels.spec.ts`, repository/provider specs and `platform.integration-spec.ts`. The note still has TODO prompt and critique placeholders. TO FILL (Zyad Ramy): replace both TODOs in `docs/patterns/observer-notifications.md` with the actual prompt/answer and critique.

## 4. Tests, coverage and traceability

### 4.1 Commands run on this branch (18 Dec 2026, `backend/`)

`npm run lint` exit 0; `npm run test:cov` exit 0 — 21 suites, 152 tests, 9.087 s; `npm run test:integration` exit 0 — 7 suites, 46 tests, 24.463 s against local PostgreSQL 16 (`docker compose` db, `DATABASE_URL=postgresql://paylink:paylink@localhost:5432/paylink`, `JWT_SECRET=final-report-integration-secret`); `npm run build` exit 0; `docker compose config --quiet` exit 0. Output summaries are in 9.2. `origin/main` results (238 unit, 53 Postgres, 3 RabbitMQ, 71.13% lines, 70% gate) are Student 4's report, **not re-run here**.

### 4.2 Coverage from the actual Jest output

Jest `All files` and per-folder rows (statements/branches/functions/lines %):

| Scope | Stmts | Branch | Funcs | Lines |
|---|---:|---:|---:|---:|
| **All files** | **75.83** | **71.36** | **71.42** | **76.54** |
| src (root) | 100 | 100 | 100 | 100 |
| src/accounts | 95.12 | 77.27 | 100 | 94.87 |
| src/admin-config | 99.45 | 96.05 | 100 | 99.45 |
| src/admin-config/repositories | 6.08 | 4.54 | 8.69 | 4.71 |
| src/audit | 100 | 95.83 | 100 | 100 |
| src/audit/repositories | 0 | 0 | 0 | 0 |
| src/auth | 98.11 | 86.11 | 100 | 97.87 |
| src/commission | 86.48 | 77.35 | 100 | 86.11 |
| src/commission/repositories | 0 | 0 | 0 | 0 |
| src/fee | 92.85 | 80 | 100 | 92.30 |
| src/fee/domain | 88.88 | 50 | 100 | 88.88 |
| src/fee/repositories | 0 | 0 | 0 | 0 |
| src/fee/strategies | 94.73 | 80 | 100 | 94.73 |
| src/limit | 100 | 100 | 100 | 100 |
| src/limit/repositories | 0 | 0 | 0 | 0 |
| src/refund-requests | 100 | 95.74 | 100 | 100 |
| src/refund-requests/repositories | 15.55 | 16.66 | 15.38 | 12.82 |
| src/wallet | 89.70 | 75 | 100 | 89.39 |
| src/wallet/domain | 100 | 100 | 100 | 100 |
| src/wallet/repositories | 100 | 86.66 | 100 | 100 |

Key file rows from the same output: `wallet.service.ts` 94.11/80.39/100/94.01; `top-up.service.ts` 79.41/60/100/78.78; `fee.service.ts` 92.85/80/100/92.30; `commission.service.ts` 86.48/77.35/100/86.11; `accounts.service.ts` 95.12/77.27/100/94.87; `auth.service.ts` 95.23/86.66/100/94.73; `admin-config.service.ts` 99.45/96.05/100/99.45; `audit.service.ts` 100/95.83/100/100; `limit.service.ts` and `refund-requests.service.ts` 100 lines; fee strategies 90.9–100% lines. Repositories outside wallet are 0% unit-covered; their integration coverage is separate. Jest enforces 70% lines; exclusions were not loosened.

### 4.3 TDD evidence

| Feature | Red | Green | Refactor / caveat |
|---|---|---|---|
| Wallet ledger (FR-5) | `b0d769f` | `35cef95` | `f55321b`; red failed at module resolution (`Cannot find module`), not assertions. Numeric-money red `6dbe88d` → green `d60a24c` |
| Holds (FR-5, #4) | `922de73` | `2290b87` | `9be1843`; first concurrency test was false-positive without lock; lock-wait/ten-way/release tests added |
| Top-up idempotency (FR-4) | `6a4eebe` | `663669a` | `HardenTopUps`; same-key, crash and concurrent tests; not one shared transaction |
| Fees/commission (FR-16/17) | `a204b3a` | `764b411` | `c915940` refactor, unchanged tests; early implementation-first stash `dc3f818` before red; migration fix `d1260fd`; retry `16c8508` → `157d347` |
| Admin/audit/refunds (FR-24/25/27) | `b50750d`, `2bd40bd`, `3b566f5` | `49cf1ae`, `93948c2`, `c3eb235` | Red/green pairs for config+audit, wallet audit context, refunds |
| Notifications (FR-23) | `12efe0c` | `a9fe704` | Student 4 red/green pair |
| Payments/fraud (FR-8–19) | none found | `8472631` (9 Dec) | Tests committed later at `c02ca24` (18 Dec); implementation precedes tests, not TDD. TO CONFIRM (Mohamed Bahaa) |
| Billers/callback (FR-6/7/14/15) | none found | `52e556f` | No tests under `billers`; TO FILL (Youssef Shafey): red/green tests |

Mutation checks recorded by Youssef Mohamed failed as expected and were restored: 403 guard, audit record, immutability trigger, stale fee cache, refund ownership/duplicate guards, tier ordering, unique-violation mapping, money formatting, audit identifier limit and top-up audit argument (`docs/report-student1.md`).

### 4.4 The eight hard cases

| # | Hard case | Owner | Proving test / gap |
|---|---|---|---|
| 1 | Duplicate payment request | Mohamed Bahaa | `payment.service.spec.ts`: `returns the existing payment for a repeated idempotency key and does not charge again`; `returns the winner when two identical requests race and the insert hits the unique key`. No DB-backed duplicate test yet → TO FILL (Mohamed Bahaa) |
| 2 | ElectroCo 12 s → `UNKNOWN`, hold stays | Mohamed Bahaa; delay mock Youssef Shafey | `payment.service.spec.ts`: `becomes UNKNOWN after 10 s and the funds stay held, no charge and no release`. Mock has no 12 s mode → TO FILL (Youssef Shafey): mock delay + real test |
| 3 | AquaCo rejects → `FAILED` → release → SMS | Youssef Shafey; payment logic Mohamed Bahaa | Payment side `payment.service.spec.ts`: `releases the hold and refunds when the biller rejects the payment`. No AquaCo-refusal integration test → TO FILL (Youssef Shafey) |
| 4 | Two concurrent holds, one affordable | Youssef Mohamed | `wallet.integration-spec.ts`: `allows exactly one of two concurrent holds when only one is affordable`; `waits for a competing transaction holding the wallet row lock`; ten-way hold; `allows exactly one of two concurrent releases and writes one release pair`. Ran and passed locally |
| 5 | SMS down → payment completes, retry → `UNDELIVERED` | Zyad Ramy | `notifications.service.spec.ts`: `retries a failing SMS 3 times then marks it UNDELIVERED without throwing`; `platform.integration-spec.ts`: `hard case #5: a dead SMS provider is retried 3 times then UNDELIVERED, other channels still sent` (origin/main, reported) |
| 6 | TopUpNet callback twice | Youssef Shafey | No test found; code uses unique `event_id` and returns duplicate on Postgres 23505 → TO FILL (Youssef Shafey): duplicate callback tests |
| 7 | Settlement says Paid for our Failed | Zyad Ramy | `compare-settlement.spec.ts`: `flags a payment we have as FAILED but the biller settled as PAID`; `platform.integration-spec.ts`: `hard case #7: a settlement row PAID for a payment we have as FAILED appears in the report and is audited` (origin/main, reported) |
| 8 | New biller = integration + config only | Youssef Shafey | Catalog POST + registry exist; no fourth-biller demo/test or changed-file proof → TO FILL (Youssef Shafey) |

**Hard case #4 explained.** Two concurrent `WalletService.hold` calls run against one wallet affordable for one. `hold` opens a transaction, locks the wallet row with `pessimistic_write` (`SELECT ... FOR UPDATE`), reads `available` from `ledger_entries`, writes an ACTIVE hold + ledger pair, or throws `ConflictException('Insufficient available balance')`. The lock test holds the wallet row `FOR UPDATE` in another transaction, starts `hold`, and checks `pg_stat_activity` for the waiting wallet query. The ten-way test proves five succeed/five conflict; concurrent release writes one pair; immutability blocks row UPDATE/DELETE (not TRUNCATE).

### 4.5 FR → module → test traceability

Local unit specs are under `backend/src/`, local integration under `backend/test/integration/`; `main` tests are on `origin/main` and not re-run here. `U`=unit, `I`=integration.

| FR | Module(s) | Test / evidence | Status |
|---|---|---|---|
| 1 | accounts, auth | U `accounts.service.spec.ts` `creates a BASIC CUSTOMER...`; I `phase3` register | Tested local |
| 2 | accounts | U `upgrades BASIC to VERIFIED...`; I `phase3` SUPPORT upgrade | Tested local |
| 3 | wallet, accounts | U `wallet.service.spec.ts` balance; `wallet-view.service.spec.ts`; I `phase3` wallet reads | Tested local |
| 4 | wallet/top-up | U `top-up.service.spec.ts`; I `phase3` top-up/repeat/crash/concurrent; agent top-up not implemented (`progress/student1.md`) | Partial |
| 5 | wallet | U `money.spec.ts`, `wallet.service.spec.ts`; I `wallet` hold/release/charge/immutability; `migrations` down/up | Tested local |
| 6 | billers | `billers.controller.ts` GET/POST; no specs; POST has JwtAuthGuard only, no ADMIN guard → TO FILL (Youssef Shafey) | Partial |
| 7 | billers | Services/required fields code; no specs → TO FILL (Youssef Shafey) | Partial |
| 8 | payments, fee, billers | U `payment.service.spec.ts` `returns amount, fee and total...`; `fee.service.spec.ts` | Tested main |
| 9 | payments, wallet | U `completes: hold, call biller, charge, COMPLETED, event`; no full DB/mock-biller payment integration found | Partial |
| 10 | payments | Hard case #1 tests; DB-backed duplicate test still open | Partial; TO FILL (Mohamed Bahaa) |
| 11 | payments state | U `payment-state.spec.ts` allowed path, forbidden refunds, only `FAILED -> REFUNDED` | Tested main |
| 12 | payments, wallet | Release/charge in payment specs + local wallet integration | Tested main/local |
| 13 | payments | U 10 s UNKNOWN + `resolveUnknown` tests; no 1/5/15-min worker found → TO CONFIRM (Mohamed Bahaa) | Partial |
| 14 | billers | Callback controller/service with HMAC + unique event_id; no specs → TO FILL (Youssef Shafey) | Partial |
| 15 | billers/adapters | Three adapters on main; NetCo optional absent; no adapter specs → TO FILL (Youssef Shafey) | Partial |
| 16 | fee | U `fee.service.spec.ts` fixed/percentage/tier/promotion; I `fee-commission` DB rules/promotion | Tested local |
| 17 | payments, commission | U `pays the agent commission...`; `commission.service.spec.ts` 40%/idempotency/mismatch; I `fee-commission` | Tested main/local |
| 18 | fraud, limit | U `fraud.service.spec.ts` `enforces single and daily limits`; payment amount test; daily race open → TO CONFIRM (Mohamed Bahaa) | Partial |
| 19 | fraud, payments | U velocity/block tests `blocks the customer for 10 minutes after 5 payments in 60 seconds`; persistence/unblock TO CONFIRM (Mohamed Bahaa) | Tested main/partial |
| 20 | support | main `support.service.spec.ts` search/date/history; I platform lookup | Reported |
| 21 | support, auth | main block/unblock + audit tests; login does not check blocked; only fraud rule refuses payment | Partial |
| 22 | notifications | main `notifies every channel...`; channels spec; I completed event once | Reported |
| 23 | notifications | main `retries a failing SMS 3 times...`; retry-success; I hard case #5 | Reported |
| 24 | admin-config, limit, fee | I `admin-config-audit` updates fees/promotions/limits without redeploy; unit admin/audit/limit specs | Tested local |
| 25 | audit, admin-config, wallet | U `audit.service.spec.ts`, admin audit; I audit rollback/immutability, wallet/top-up audit; 100% proof missing → TO FILL (Youssef Mohamed) | Partial |
| 26 | reconciliation | main compare/service specs, I hard case #7; Student 3 doc endpoints differ from master controller → TO CONFIRM (Youssef Shafey) | Reported |
| 27 | refund-requests | U create/own/duplicate/role; I partial unique index, ownership, zero money on approval; `Completed → Refunded` OPEN | Partial/Open |
| 28 | daily totals (Could) | No module/endpoint/test found → TO FILL (team) | Missing |

### 4.6 Non-functional requirement results

| NFR | Target | Evidence | Status |
|---|---|---|---|
| 1 | Zero double charges/negative balances in tests | Local concurrent hold/release/top-up/commission tests passed; load branch reports 0 duplicate keys, 0 double-charged holds, 0 negative buckets across 5,181 payments | Proven in tests/load (not re-run on main here) |
| 2 | 100 payments/s for 1 min | Load branch: not met on 1 vCPU/4 GB (~46/s, 2,782 completed, 8 failures, p95 ~14 s); 40/s held, p95 3.9 s | Not met; TO FILL (Zyad Ramy): rerun on team hardware |
| 3 | One biller down does not stop others | No test pays through another biller with one mock down; other resilience tests are SMS/broker only | Missing; TO FILL (Youssef Shafey) |
| 4 | New biller changes only integration + config | Registry design supports it; no fourth-biller proof/test or changed-file list | Missing proof; TO FILL (Youssef Shafey) |
| 5 | 100% money movements audited | Wallet calls accept audit context and payment/top-up/commission pass it; admin/refund audits tested; context is optional (test confirms no row when omitted); no exhaustive ledger↔audit check | Partial; TO FILL (Youssef Mohamed) |
| 6 | ≥70% domain lines + pipeline report | Local 76.54% lines vs Jest 70% threshold (whole backend, not domain-only); main CI has 70% gate + artifact, reported 71.13%; repositories outside wallet 0% unit | Partial |

## 5. Pipeline, gaps and deployment

**Today.** Local `.github/workflows/ci.yml` has one `build-test` job (Node 24, `npm ci`, lint, `test:cov`, build, `docker build`); local compose starts only app + PostgreSQL 16, with no JWT secret, migration job, RabbitMQ, mock billers or app healthcheck. `origin/main` CI has four jobs: `build-test` (lint, coverage with 70% line gate, summary + artifact), `integration` (Postgres 16 + RabbitMQ services, env `DATABASE_URL`/`RABBITMQ_URL`/`JWT_SECRET`, `npm run test:integration`), `images` (build `app` + `migrate` tagged with short SHA, `docker compose config --quiet`), and `deploy` (main push only, self-hosted runner, concurrency `deploy-main`, `./scripts/deploy.sh`, `docker compose ps`). Main compose adds `migrate`, `electroco` (4001), `aquaco` (4002), `topupnet` (4003), `rabbitmq` (5672/15672), healthchecks, retry delays and `SMS_PROVIDER_MODE`. `scripts/deploy.sh` builds tagged images, brings up compose, polls `/health` 30×2 s, records `.deploy/current`/`previous`, auto-rolls back on failure and supports manual rollback; `docs/deployment.md` requires additive migrations and documents `migration:revert`. Student 4's report says pipeline/compose were written and syntax-checked but not run with Docker. TO CONFIRM (Zyad Ramy): attach real CI, full `docker compose up --build`, health-check and rollback results.

**Gaps.** (1) Local report branch CI/compose are stale. (2) No executed deploy/rollback or 7-service compose evidence. (3) No biller adapter/registry/callback tests and no full Postgres + mock-biller payment integration test; 8 hard cases not all covered. (4) Mock 2–4 s/12 s delay modes absent. (5) Coverage is whole-backend, not domain-only; repository files are 0% unit-covered and integration coverage is separate. (6) k6 is not in CI and 100/s failed. (7) Main docs count 17 tables/9 migrations vs 21/10, and Student 3/Platform reconciliation endpoints conflict. (8) OpenAPI is reported (31 endpoints) not regenerated here. (9) Biller POSTs require only JWT, not ADMIN; no edit/disable endpoints.

**Deployment comparison.** The only current comparison (`docs/patterns/student3-adapter-factory.md`) is single process vs separate adapter services vs broker for async workflows, not local vs two cloud options with cost/scaling/risk. TO FILL (Youssef Shafey): write the required comparison (e.g. local Docker Compose vs managed container service + managed PostgreSQL/RabbitMQ vs Kubernetes/managed services), covering cost drivers, scaling and operational/security risks.

## 6. ElectroCo v2 change

Current merged code has ElectroCo v2 in `backend/src/billers/adapters/electroco.adapter.ts`: `/v2/inquiry`, `/v2/pay`, `/v2/status`; pounds ↔ `amountPiasters` (×/÷ 100); HMAC-SHA256 `x-signature`; matching `/v2` mock routes on port 4001 in `backend/mocks/server.js`. The adapter port hides these details from `PaymentService`, the intended modifiability boundary. But Student 3 landed as one commit (`52e556f`); no v1 baseline, isolated diff, changed-files list, adapter test or run evidence was found. TO FILL (Youssef Shafey): list exact files changed for v2, describe the change and provide a test/run proving v2 works with no Payment Processing changes.

## 7. Lessons about AI with numbers from the prompt logs

Counts were obtained with PowerShell regex over local files and read-only `git show` (command summary shown; output labels are the source for each number):

```powershell
# local docs/prompt-log.md -> 10
# local docs/drafts/prompt-log-student1-draft.md -> 10
# origin/main:docs/prompt-log.md -> 10 numbered entries + 3 Student 2 table rows
# origin/main:docs/drafts/prompt-log-student4-draft.md -> 6
```

| Source | Entries | Author/tool recorded | Issue entries | Accepted/normal | Rejected/fixed | Categories |
|---|---:|---|---:|---:|---|---|
| Phase 1 team log (local & main) | 10 | None; tool none | entries 4–6 list 14 diagram issues; 7–9 setup/config corrections | 1–3, 10 reviewed; no issue field | 14 diagram findings revised; 3 process/config fixes | requirements/diagrams 14; process/config 3; security 0 |
| Student 2 rows in main prompt log | 3 | "Student 2"; tool none | 2 rejected proposals | 1 accepted pending Student 3 | 2 fixed (lifecycle, hard-coded limits) | correctness 2 |
| Student 1 draft (local & main) | 10 | Student 1; tool/model TO FILL (Youssef Mohamed) | 9 | 1 (entry 7) | 9 addressed by code/test/doc; entry 8 no commit proof | correctness 3; tests 3; process 3; security 0 |
| Student 4 draft (main) | 6 | Claude (Anthropic) | 5 (entries 2–6) | 1 (entry 1) | 5 fixed/removed/reverted | correctness 2; tests 1; process 2; security 0 |
| Student 3 | 0 | None | 0 | 0 | 0 | TO FILL (Youssef Shafey): 1–2 entries + tool |

**Totals, both ways.** Team log + unmerged drafts: **29 entries with Student 1** (10 shared + 3 S2 + 6 S4 + 10 S1) and **19 without Student 1** (13 in main prompt log + 6 S4; S3 = 0). Team prompt log only: **13 without S1**; **23 if S1's 10 are merged**. Draft/S2 issue items: **16 with S1** (7 correctness, 4 tests, 5 process, 0 security) and **7 without S1** (4 correctness, 1 tests, 2 process, 0 security); rejected/fixed/addressed **16 / 7**; accepted/normal/pending **3 / 2** (S1 entry 7, S4 entry 1, S2 pending integration). The 14 Phase 1 diagram issues are additional. Categories are manual classifications; S1/S4 drafts are not merged into the team log.

**Where AI helped and failed.** Helped: Phase 1 diagrams, NestJS/Docker/CI scaffolding, focused tests, Strategy refactor, Observer/retry design and integration checks. Recorded failures:

- **Youssef Mohamed (all Student 1 incidents):** (1) red ledger tests failed `Cannot find module`, not assertions (`b0d769f`); (2) accepted JS numbers so `postEntry(10)` returned `"10.00"` (`6dbe88d` → `d60a24c`); (3) first concurrency test passed without the lock (false positive; replaced at `9be1843`); (4) top-up credit/status were separate transactions, double-credit risk (`6a4eebe` → `663669a`: idempotency key, partial unique index, recovery); (5) commission retry used new arguments instead of stored row (`16c8508` → `157d347`); (6) Phase 4 implementation-first stash `dc3f818` before red `a204b3a`, fee migration missing from `data-source.ts` (fixed `d1260fd`); (7) mutation (`UserRole.CUSTOMER` added to refund approve/reject roles) left while a report said clean; found by `git status`/`git diff`, restored; test failed expected 403/got 200 then passed after restore (no commit hash, working-tree event); (8) wrong baseline 78 vs real 82 unit tests (88 collected included 2 untracked placeholder specs + 4 failures; corrected `b374c0d`, `fbee945`).
- **Mohamed Bahaa (team log):** rejected `COMPLETED → REFUNDED` and hard-coded daily limits; replaced with closed transitions/forbidden test and `LimitService` limits.
- **Youssef Shafey:** 0 entries found; TO FILL (Youssef Shafey).
- **Zyad Ramy (S4 draft):** unnecessary `@types/amqplib`/`@nestjs/terminus` removed; non-existent `TooManyRequestsException` + missing `import type` fixed after `tsc`; mocks were green but startup failed on missing `JwtService` (fixed by importing `AuthModule`, caught by integration); coverage 64.9% <70% (missing entity exclusion pattern + real repo/provider/consumer tests → 71.13%; Student 2's `payment.service.ts` still 0% then); wrong `git stash` and formatter touching Student 1's migration restored/reverted.

**Verification habits adopted.** Red tests must fail at assertions, not compilation; mutation checks must fail then be restored (403/audit guards, immutability trigger, fee cache, refund guards, tier ordering, unique-violation mapping, money formatting, audit limits); concurrency is proven against real PostgreSQL with `pg_stat_activity`/row locks; idempotency with same-key, concurrent and crash-recovery tests; fresh-DB migrations via `schema:drop` + `migration:run` and down/up test; integration tests boot the app because mocks miss DI errors; `git status`/`git diff` are read after AI edits/mutations; no passwords/real data/teammates' code to AI tools.

## 8. Requirements status, open decisions and Definition of Done

### 8.1 Open decisions and questions

- **Limits basis (Mohamed Bahaa's fraud check):** bill only vs bill + service fee is undecided. TO CONFIRM (Mohamed Bahaa): decide and align `AmountLimitRule`, payment, tests and requirements.
- **FR-27 `Completed → Refunded`:** only a refund request exists; approval updates status + audit, moves zero money and does not change payment state. TO CONFIRM (Youssef Mohamed): confirm scope with the TA; if in scope add the real movement/state/FKs, otherwise mark out of scope.
- **Payment FKs:** `payments` exists on main but `commissions`, `ledger_entries`, `holds`, `refund_requests` `.payment_id` are plain `BIGINT`. TO FILL (Youssef Mohamed): add FK migration + tests with Mohamed Bahaa.
- **TRUNCATE:** triggers block row UPDATE/DELETE only; test allows TRUNCATE. TO CONFIRM (Youssef Mohamed): restrict production roles/document or add statement-level guard.
- **FR-4 agent top-up:** not implemented (`progress/student1.md`). TO CONFIRM (team): add or descope.
- **Users-table access:** `PaymentService`, `SupportService`, recipient resolver bypass ownership. TO CONFIRM (team): approve exception or route through AccountsService.
- **Blocked accounts:** login/JWT guard do not reject blocked users; only payment fraud does. TO CONFIRM (team): decide enforcement points.
- **Daily-limit race & UNKNOWN worker:** Student 2 checklist lists concurrent daily-limit race; no 1/5/15-min worker found. TO CONFIRM (Mohamed Bahaa): close or defer.
- **Timezone/rounding:** timezone for daily limits and percentage rounding were proposed, not visibly confirmed; fee tests use UTC inclusive windows and half-up rounding. TO CONFIRM (Mohamed Bahaa / Youssef Mohamed): record decision.
- **Biller admin/docs/NetCo:** TO FILL (Youssef Shafey): ADMIN guard + edit/disable endpoints or scope note; align reconciliation endpoint doc with main; confirm optional NetCo.
- **Course/roles:** TO CONFIRM (team): official course title/code; TO FILL (roles): three lead names, different from Phase 1.
- **Delivery:** TO FILL (team): merge prompt logs/tool names/S3 entries, page-count/PDF, demo video, instructor/TAs, final tag.

### 8.2 Definition of Done (`docs/drafts/team-split.md`)

| # | Item | Status | Evidence / gap |
|---:|---|---|---|
| 1 | Compose up app, DB, mock billers, broker | Partial | Main compose defines all; not run with Docker; local only app+db |
| 2 | README two commands | Partial | Main README has clone + `docker compose up --build`; not executed here |
| 3 | 6 modules + Fraud + Reconciliation working | Partial | Code on main; full E2E/biller tests/some hard cases missing |
| 4 | 20+ endpoints with OpenAPI | Partial | Reported 31 generated; 37 route decorators counted; not regenerated; biller auth gaps |
| 5 | 10+ tables and migrations | Done | 10 migration files / 21 tables counted via git on main (local 7/12); fresh run not re-executed here |
| 6 | All 8 hard-case tests green | Partial | #4 local passed; #5/#7 reported; #1–#3 gaps; #6/#8 missing |
| 7 | Coverage ≥70% in pipeline | Partial | Local 76.54% vs Jest 70%; main CI gate + reported 71.13%; whole-code not domain-only; no artifact attached |
| 8 | TDD evidence 3 features | Done | Local red/green pairs for holds, fees, admin/audit/refunds; caveats in 4.3; S2/S3 lack order |
| 9 | 5 patterns notes + folder table | Partial | Notes/table exist; Observer TODOs; Adapter note lacks prompt/critique; biller tests missing |
| 10 | 3 ADRs + analysis page | Partial | All exist; communication ADR still Proposed; measured analysis on unmerged load branch |
| 11 | Notifications/Reconciliation event-driven in compose | Partial | Code/compose/tests on main; Docker run unverified; reconciliation docs conflict |
| 12 | ElectroCo v2 + changed-files list | Partial | `/v2`, piasters, HMAC code present; no list/test/demo → TO FILL (Youssef Shafey) |
| 13 | main push deploy + health + rollback doc | Partial | Workflow/script/doc exist; not run with Docker → TO CONFIRM (Zyad Ramy) |
| 14 | Deployment comparison | Missing | Only adapter trade-offs; no local vs two cloud options → TO FILL (Youssef Shafey) |
| 15 | Report ≤15 pages + PDF uploaded | Partial | Draft exists; page count not rendered/uploaded → TO FILL (team) |
| 16 | 8-minute demo video | Missing | No evidence found → TO FILL (team) |
| 17 | Prompt log 5+ entries incl. 5 rejected/fixed | Partial | S1 10 (9 issues), S4 6 (5 issues), S2 3 rows, S3 0; drafts unmerged, tools incomplete |
| 18 | Add instructor/TAs + final tag | Missing | `git tag -l` empty; collaborators not inspectable → TO FILL (team) |

## 9. Appendix — evidence and commands (Youssef Mohamed, Mohamed Bahaa, Youssef Shafey, Zyad Ramy)

### 9.1 Commit evidence

| Commit(s) | Student / area | Evidence |
|---|---|---|
| `b0d769f`→`35cef95`→`f55321b`; `6dbe88d`→`d60a24c` | Youssef Mohamed / ledger | Red/green/cleanup (red failed module resolution); numeric money fix |
| `922de73`→`2290b87`→`9be1843` | Youssef Mohamed / holds | Red/green, deterministic lock-wait, ten-way hold, concurrent release (#4) |
| `6a4eebe`→`663669a`; `d1260fd`; `16c8508`→`157d347` | Youssef Mohamed / top-up, fees, commission | Idempotency/recovery, migration registration, commission retry fix |
| `a204b3a`→`764b411`→`c915940`; `b50750d`→`49cf1ae`; `2bd40bd`→`93948c2`; `3b566f5`→`c3eb235` | Youssef Mohamed / fees, admin, audit, refunds | TDD pairs and Strategy refactor; early `dc3f818` caveat |
| `12efe0c`→`a9fe704` | Zyad Ramy / notifications | Red/green retry/undelivered (#5) |
| `8472631`, `241e5a0`, `c02ca24` | Mohamed Bahaa / payments and fraud | Implementation, compile fix, later tests (merged `870fbc3`) |
| `52e556f` (merged `e83ea39`) | Youssef Shafey / billers | Single feature commit; no specs under billers/mocks |
| `d32e4fb`, `1290882`, `061c8ff`; `1dccdca` | Zyad Ramy / platform, DevOps, load | Event bus/reconciliation/support/health, tests, compose/CI/deploy/k6/docs; load results branch |

### 9.2 Command output summaries

- **Network:** `git fetch --all --prune` → exit 0, worked; only network command. Read-only refs: `origin/main` `e83ea39`, `origin/docs/platform-load-test-results` `1dccdca` (1 ahead), `origin/docs/student1-phase6` `70f2470`, `origin/youssefshafey57-patch-1` `e42eedc`, legacy branches. No pull/merge/checkout/rebase/push/tag.
- **Local (`backend/`, 18 Dec 2026):** lint exit 0; `test:cov` exit 0 (`21 passed` suites, `152 passed` tests, 9.087 s, `All files 75.83/71.36/71.42/76.54`); `test:integration` exit 0 (`7 passed` suites, `46 passed` tests, 24.463 s, includes all concurrent wallet/immutability tests); `build` exit 0; `docker compose config --quiet` exit 0.
- **Read-only inspection:** main has 10 migration files / 21 `CREATE TABLE` statements (local 7/12); `git grep`/`git show` found cited test names, adapters and callback code; `git tag -l` empty. Main numbers (238 unit, 53 Postgres + 3 RabbitMQ, 71.13%) are from `docs/report-student4.md`, not a local run.
- **Rendering:** `pandoc --version` not recognized (absent, not installed). Easiest route: VS Code Markdown PDF extension or paste into Word/Google Docs, confirm ≤15 pages, export PDF. TO FILL (team): page count + PDF upload.
- **Git hygiene:** only `docs/final-report/final-report.md` staged per commit; `docs/PayLink_Requirements_Humanized.md` and `docs/drafts/team-split.md` stayed untracked. Final `git log --oneline -8` and `git status` are in the hand-off response.
