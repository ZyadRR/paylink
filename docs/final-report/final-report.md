# PayLink — Final Report Draft

**Course:** Year Work Project (official course title/code: TO CONFIRM (team))
**Date:** 18 December 2026
**Repository:** https://github.com/ZyadRR/paylink
**Team:** Youssef Mohamed · Mohamed Bahaa · Youssef Shafey · Zyad Ramy

> Team review draft. It follows the Phase 2 work split plan and uses only repository files, commits and command output as implementation evidence. Facts from `origin/main` and `origin/docs/platform-load-test-results` were read through read-only `git show`/`git grep`/`git log`; they were not merged into this branch. The working branch `docs/final-report` contains Youssef Mohamed's Money Core modules only, so local command results cover that area and not the other students' modules.

## 1. Project and team

PayLink is a bill-payment backend for electricity, water, mobile top-up and internet bills in Egypt (repository README: "Bill-payment backend for the Year Work Project"). The planned Phase 2 scope is a working NestJS/TypeScript + PostgreSQL + Docker system with six business modules — Accounts & Wallet, Biller Catalog, Payment Processing, Biller Integration, Fees & Commissions and Notifications — plus Fraud and Reconciliation, at least 10 tables with migrations, 20+ OpenAPI endpoints, three mock billers, eight hard-case tests, 70%+ coverage in the pipeline, five or more design patterns, three ADRs, event-driven Notifications/Reconciliation, ElectroCo v2, CI/CD with a local deploy and rollback, a deployment comparison, an 8-minute demo and team documentation (`docs/drafts/team-split.md`, untracked planning file).

The table below is the planned allocation from that split; implementation evidence is discussed in the following sections. "Planned" is not renamed "implemented" where proof is missing.

| Student | Planned modules | FRs | Patterns | Hard cases | ADRs / documents |
|---|---|---|---|---|---|
| Youssef Mohamed | Money Core: Accounts & Wallet, Fees & Commissions, audit, refund requests, limit rules, admin config | FR-1, 2, 3, 4, 5, 16, 17 (commission), 24, 25, 27 | Strategy | #4 | Data ownership ADR; module report and pattern note |
| Mohamed Bahaa | Payment Engine: Payment Processing + Fraud checks | FR-8, 9, 10, 11, 12, 13, 17 (agent payment), 18, 19 | State; Chain of Responsibility | #1, #2; payment logic for #3 | Module communication ADR; payment-engine notes |
| Youssef Shafey | Billers: Catalog, Integration, mock billers | FR-6, 7, 14, 15 (NetCo optional) | Adapter; Factory | #3, #6, #8; ElectroCo v2 | Deployment comparison |
| Zyad Ramy | Platform: Notifications, Reconciliation, DevOps, README/report assembly | FR-20, 21, 22, 23, 26; FR-28 if time | Observer | #5, #7 | Architecture-style ADR; quality analysis page; deployment/DevOps docs; demo assembly |

**Lead roles:** TO FILL (roles): requirements lead, quality/DevOps lead and architecture lead must be named and must differ from the Phase 1 role holders.

**Evidence boundary for this draft.** On the local branch, lint, coverage tests, integration tests and build were run on 18 December 2026 and are recorded in the appendix. On `origin/main`, the merged code (commit `e83ea39`) includes the teammates' modules, tests, docs, workflows and compose file; the Student 4 report there states 238 unit tests, 53 PostgreSQL integration tests, 3 RabbitMQ tests and 71.13% line coverage. Those origin/main test numbers are teammate-reported, not re-run in this branch. The load-results branch `origin/docs/platform-load-test-results` adds one commit (`1dccdca`) with measured load numbers and an updated quality analysis.

## 2. Architecture overview

### 2.1 Style, modules, communication and ownership

The system is a modular monolith built with NestJS (TypeScript) and one PostgreSQL database, plus RabbitMQ for asynchronous side effects (`docs/adr/ADR-architecture-style.md`, `docs/adr/ADR-002-payment-module-communication.md`, `docs/adr/ADR-data-ownership.md`). The design diagrams are in `docs/design/`: `use_case.puml`, `Class.puml`, `ERD.puml`, `state.puml`, `Sequence_Diagram.puml` and `sequence_pay_bill.puml`.

Modules call each other through exported service contracts rather than sharing tables directly: Wallet, Fee, Limit, Commission and Audit are consumed by Payment Processing; billers are hidden behind a `BillerAdapter` registry; payment lifecycle events are published for Notifications and Reconciliation (`ADR-002` option B). The data-ownership ADR chooses one PostgreSQL database with one owning module per table (option 2), with other modules calling the owner's service. The rule is a review convention, not database-enforced. The documented exception is `AdminConfigModule`: it reads/writes `fee_rules`, `fee_rule_tiers`, `promotions` and `limit_rules` and writes the audit row in the same transaction (`docs/adr/ADR-data-ownership.md`).

Deviations found on `origin/main`: `PaymentService` injects the `User` repository, reads customer/agent rows and writes the velocity block fields; `SupportService` also injects the `User` repository and writes block state plus audit; `TypeOrmRecipientResolver` reads users read-only. The same ADR says other modules must not access owned tables directly. TO CONFIRM (team): approve an ownership exception for account block-state and notification recipient lookup, or route those reads/writes through AccountsService.

```mermaid
flowchart TB
  U[Customer / Agent / Support / Admin] --> AUTH[Auth & Accounts<br/>Youssef Mohamed · local]
  U --> PAY[Payments + Fraud<br/>Mohamed Bahaa · planned split / origin-main only]:::planned
  AUTH --> WALLET[Wallet + Ledger<br/>Youssef Mohamed · local]
  AUTH --> ADM[Admin config + Limit + Audit<br/>Youssef Mohamed · local]
  PAY -->|inquiry / fee preview| FEE[Fee + Commission<br/>Youssef Mohamed · local]
  PAY -->|hold / charge / release| WALLET
  PAY -->|ordered fraud rules| FRAUD[Account / limit / velocity checks]:::planned
  PAY -->|adapter registry| BILLERS[Biller adapters + mock servers<br/>Youssef Shafey · planned split / origin-main only]:::planned
  BILLERS --> EXT[(ElectroCo / AquaCo / TopUpNet)]
  PAY -->|payment events| MQ[(RabbitMQ topic exchange<br/>in-memory bus fallback)]:::planned
  MQ --> NOTIF[Notifications<br/>Zyad Ramy · planned split / origin-main only]:::planned
  MQ --> RECON[Reconciliation + Support<br/>Zyad Ramy · planned split / origin-main only]:::planned
  WALLET --> ADM
  classDef planned fill:#f4f4f4,stroke:#555,stroke-dasharray:5 5
```

Dashed nodes are split modules implemented on `origin/main` but absent from this local working tree; they were inspected read-only, not executed here. Optional NetCo (FR-15) and FR-28 daily totals were not found in the repository.

### 2.2 Payment flow and event-driven side effects

The intended flow on `origin/main` is: a customer or agent authenticates; inquiry calls the biller adapter and `FeeService` for a fee preview; payment validates the request, reads the live bill amount, runs the fraud chain (account status, single/daily limits, velocity), holds the total in the wallet under a transaction and wallet row lock, calls the biller, then charges and marks `COMPLETED` or releases/refunds on confirmed failure. A slow, thrown or async biller call becomes `UNKNOWN`, leaving the hold active; it is never automatically refunded. Agent payments credit 40% of the fee through CommissionService. Payment events (`PaymentCompleted`, `PaymentFailed`, `PaymentUnknown`) are published after the state change. On `origin/main`, a RabbitMQ topic exchange with durable queues, publisher confirms, dead-letter queue and reconnect feeds Notifications and Reconciliation; when `RABBITMQ_URL` is unset an in-memory bus is used. A broker publish failure is logged and swallowed so a notification problem cannot fail a payment (trade-off: events published during an outage are lost; there is no outbox yet).

### 2.3 Database tables and migrations

The current local branch has 7 migrations creating 12 tables; `origin/main` has 10 migrations and 21 `CREATE TABLE` statements (verified with `git ls-tree` and `git show` on both trees):

| Owner / area | Tables from migrations | Migrations |
|---|---|---|
| Youssef Mohamed (local) | `users`, `wallets`, `ledger_entries`, `holds`, `top_ups`, `fee_rules`, `fee_rule_tiers`, `promotions`, `commissions`, `limit_rules`, `audit_logs`, `refund_requests` (12) | 7 files, `1796515200000` to `1797062400000` |
| Mohamed Bahaa (`origin/main`) | `payments` (1) | `1797158400000-CreatePayments.ts` |
| Youssef Shafey (`origin/main`) | `billers`, `biller_services`, `biller_required_fields`, `topupnet_callback_events` (4) | `1797240000000-CreateBillersAndReconciliation.ts` |
| Zyad Ramy (`origin/main`) | `notifications`, `reconciliation_payment_snapshots`, `reconciliation_runs`, `reconciliation_differences` (4) | `1797244800000-CreateNotificationsAndReconciliation.ts` |

Money columns use exact numeric types, and wallet balances are derived from append-only `ledger_entries`. PostgreSQL triggers `trg_ledger_entries_immutable` and `trg_audit_logs_immutable` block row `UPDATE`/`DELETE`. They do not block `TRUNCATE`; the local integration test explicitly records that behaviour. `payments.payment_id` exists on `origin/main`, but `commission.payment_id`, `ledger_entries.payment_id`, `holds.payment_id` and `refund_requests.payment_id` are still plain `BIGINT` without foreign keys; only `topupnet_callback_events.payment_id` has a foreign key to `payments`. The Student 4 report on `origin/main` still says "17 tables" and "9 migrations"; the merged tree contains 21 tables and 10 migrations, so the report needs updating. TO CONFIRM (Zyad Ramy): update the table/migration count and confirm all 10 migrations on a fresh database.

### 2.4 One-page quality-attribute analysis (condensed)

The analysis page exists at `docs/analysis-quality-attributes.md`; the measured load results are on `origin/docs/platform-load-test-results` (not merged into `origin/main`).

- **Performance.** The payment path is synchronous and in-process; only one broker publish happens after the state change, and notification channels run in parallel. The k6 test (`perf/payments.k6.js`) targets 100 payments/second for 60 seconds over 2,000 customers. On a single 1 vCPU / 4 GB test machine (app, PostgreSQL, RabbitMQ, mock billers and k6 together), the 100/s run started about 2,790 of 6,000 payments (about 46/s), completed 2,782, failed 8 (0.17%) and reached roughly 14 s p95; the 600 virtual users were exhausted. The 40/s run started 2,401, completed 2,399, failed 2 and had 3.9 s p95. **NFR-2 is not met on that machine** and must be re-run on the team's own hardware; no bottleneck profiling exists. Correctness under both runs held: 0 duplicate idempotency keys, 0 double-charged holds and 0 negative balance buckets across 5,181 completed payments.
- **Availability.** SMS provider down does not fail a payment: SMS is retried 3 times (1 s, then 5 s delays), marked `UNDELIVERED`, and email/push still send (hard case #5 tests). Broker down still lets payments complete, logs the publish failure and shows `/health` degraded; there is no outbox. A throwing consumer message goes to `paylink.dead-letter`. Deploy failure is designed to roll back via `scripts/deploy.sh`; database down makes `/health` return 503.
- **Modifiability.** A new notification channel is a new channel class plus one observer registration and templates; a new event consumer only adds a queue/routing-key binding; a new settlement-difference type touches one function and union; template text lives in `notification-templates.ts`. The weak spot is the shared payment-event contract, so changing a field requires coordinated publisher/consumer changes.

### 2.5 Student names in architecture evidence

The architecture is joint work: Youssef Mohamed owns the ledger/wallet ownership and data-ownership ADR; Mohamed Bahaa owns the payment module communication ADR and engine boundary; Youssef Shafey owns biller adapter boundaries and mock contracts; Zyad Ramy owns the architecture-style ADR, event bus, consumers and analysis page. TO FILL (team): confirm the final ADR status for `ADR-002-payment-module-communication.md` (still "Proposed for team review" on `origin/main`).

## 3. Pattern catalogue

| Pattern | Problem it solves | Folder / files | Owner | Evidence and gaps |
|---|---|---|---|---|
| Strategy | Four fee types plus promotions; rules editable in DB, exact money | `backend/src/fee/strategies/`, `fee/domain/fee-strategy.interface.ts`, `fee/fee.service.ts` (local) | Youssef Mohamed | `docs/patterns/strategy-fees.md`; if/else at `764b411`, Strategy refactor at `c915940`; tests unchanged and 92%+ fee folder lines |
| Adapter | Each biller has a different protocol (REST/JSON, SOAP/XML, async accepted + callback) | `backend/src/billers/adapters/` (`electroco.adapter.ts`, `aquaco.adapter.ts`, `topupnet.adapter.ts`) (origin/main) | Youssef Shafey | Code uses ElectroCo `/v2` REST with HMAC/piasters, AquaCo SOAP/XML with timeout/fault handling, TopUpNet accepted + polling/callback; no `*.spec.ts` found under `billers`/`mocks` → TO FILL (Youssef Shafey): tests and coverage |
| Factory / Registry | Select the correct adapter from a provider code without PaymentService knowing concrete classes | `backend/src/billers/adapters/biller-adapter.registry.ts`, `BILLER_ADAPTER_REGISTRY` port (origin/main) | Youssef Shafey | Registry maps `ELECTROCO`, `AQUACO`, `TOPUPNET`; `PaymentService` imports only the port. No registry-specific test found → TO FILL (Youssef Shafey): registry unit test |
| State | Prevent illegal payment transitions, especially refunding `UNKNOWN`/`COMPLETED` | `backend/src/payments/state/payment-state.ts` (origin/main) | Mohamed Bahaa | `docs/patterns/student2-state-pattern.md`; `payment-state.spec.ts` tests the successful path, forbidden refunds and only `FAILED -> REFUNDED` |
| Chain of Responsibility | Ordered account, amount/daily-limit and velocity checks before money moves | `backend/src/fraud/fraud-rule.interface.ts`, `backend/src/fraud/rules/` (`account-status.rule.ts`, `amount-limit.rule.ts`, `velocity.rule.ts`) (origin/main) | Mohamed Bahaa | `docs/patterns/student2-chain-of-responsibility.md`; `fraud.service.spec.ts` tests valid payment, single/daily limits, blocked account and velocity; daily limit comes from `LimitService` |
| Observer | Notify SMS/email/push independently, retry failures, tolerate redelivery | `backend/src/notifications/` (`notifications.service.ts`, `channels/`, `notifications.module.ts`) (origin/main) | Zyad Ramy | `docs/patterns/observer-notifications.md`; `notifications.service.spec.ts`, `channels.spec.ts`, platform integration; doc still has TODO placeholders for exact AI prompt/critique → TO FILL (Zyad Ramy) |

### 3.1 Strategy pattern — Youssef Mohamed

`FeeService.calculate(serviceType, amount, date)` must support fixed fees (2.50 for electricity and water), percentage with a minimum (mobile top-up: 1.5%, minimum 1.00), tiered fees (internet: 2.00 up to and including 200, 4.00 above) and a promotion window, with rule data stored in PostgreSQL and amounts as string/`Decimal`, never JavaScript numbers (`docs/patterns/strategy-fees.md`). The first green implementation at `764b411` put all branches in `FeeService`: a promotion check, `if (rule.strategy === 'FIXED') ... else if (PERCENTAGE_MINIMUM) ... else if (TIERED) ...`, tier loading and rounding all in one method.

At `c915940` the branches were replaced by small strategies with the tests unchanged: `FixedFeeStrategy`, `PercentageMinimumFeeStrategy`, `TieredFeeStrategy`, `ZeroFeeStrategy` (promotion fee), an interface and `createFeeStrategy`; `FeeService` validates input, checks promotion, loads the active rule/tiers and delegates `strategy.calculate(value)`:

```ts
const rule = await this.rules.findActiveRule(serviceType);
if (!rule) throw new NotFoundException(`No active fee rule for ${serviceType}`);
const tiers = rule.strategy === 'TIERED' ? await this.rules.findTiers(rule.ruleId) : [];
const strategy = createFeeStrategy(rule, tiers);
return { serviceType, fee: strategy.calculate(value), promotion: false };
```

The recorded prompt asked for the four rule kinds and promotion from database rules (FR-24), then the simple if/else version, the Strategy refactor and a self-critique. The critique in the note is balanced: each rule now has its own class and tests, but the factory still switches on `strategy` (not fully Open/Closed), six small files replace one medium file, strategies receive `serviceType` only for error text, `FeeService` still decides to load tiers, and `ZeroFeeStrategy` ignores its amount argument. Verdict: keep the separation for clarity/testing, but it is not a pluggable runtime rule engine. The folder-to-pattern table is in `docs/patterns/strategy-fees.md`.

### 3.2 Adapter and Factory — Youssef Shafey

The adapter port (`inquiry`, `pay`, `queryStatus`) keeps protocol details out of Payment Processing. On `origin/main`, `electroco.adapter.ts` calls `/v2/inquiry`, `/v2/pay` and `/v2/status`, converts pounds to/from `amountPiasters` and signs requests with HMAC-SHA256 (`x-signature`); `aquaco.adapter.ts` handles SOAP/XML escaping, timeouts and SOAP faults; `topupnet.adapter.ts` treats an `ACCEPTED` response as asynchronous and polls status; `mocks/server.js` provides the three servers on ports 4001–4003, with `MOCK_ELECTROCO_FAIL`, `MOCK_AQUACO_FAIL` and `MOCK_TOPUPNET_FINAL_STATUS` failure modes. The registry maps normalized codes to adapters and is injected through `BILLER_ADAPTER_REGISTRY`, so adding a provider means adding an adapter and registering it. No automated tests or AI prompt/critique note for Adapter/Factory were found in the repository; `student3-adapter-factory.md` covers the pattern and a short architecture trade-off only. TO FILL (Youssef Shafey): adapter/registry tests, the pattern's before/AI prompt/critique/final-code note, and evidence that adding a biller changes only Biller Integration plus config.

### 3.3 State and Chain of Responsibility — Mohamed Bahaa

The payment lifecycle is encoded in `payment-state.ts` with a fixed transition table: `INITIATED -> FUNDS_HELD` or `REJECTED`; `FUNDS_HELD -> SENT_TO_BILLER`; `SENT_TO_BILLER -> COMPLETED`, `FAILED` or `UNKNOWN`; `UNKNOWN -> COMPLETED` or `FAILED`; `FAILED -> REFUNDED`; `COMPLETED`, `REJECTED` and `REFUNDED` are final. `payment-state.spec.ts` explicitly rejects refund from `UNKNOWN` or `COMPLETED`. The fraud chain implements AccountStatusRule, AmountLimitRule and VelocityRule behind a common interface; `FraudService` orders them, stops at the first rejection, receives the configured daily limit from `LimitService` instead of hard-coding it, and blocks for ten minutes after five payments in 60 seconds. Unit tests cover each chain outcome and payment service validation. The docs include prompts, critique of hard-coded limits/`COMPLETED -> REFUNDED`, and trade-offs. TDD ordering across Student 2's commits is discussed in section 4.3.

### 3.4 Observer — Zyad Ramy

`NotificationsService` receives payment events and notifies each registered observer. `SmsChannel`, `EmailChannel` and `PushChannel` implement the observer contract; channels are dispatched in parallel so a slow SMS does not delay email/push, and a unique constraint on (payment, event, channel) ignores redelivered events. A failing channel is retried three times and marked `UNDELIVERED` without throwing; payment processing and publishing are not failed by notification problems. Tests exist in `notifications.service.spec.ts`, `channels.spec.ts`, repository/provider specs and `platform.integration-spec.ts` (hard case #5 and redelivery). The note's AI prompt and critique sections on `origin/main` still contain "TODO (Student 4)" placeholders. TO FILL (Zyad Ramy): replace both TODO sections in `docs/patterns/observer-notifications.md` with the actual prompt/answer and critique.

## 4. Test, coverage and traceability results

### 4.1 Commands run on this branch (18 December 2026)

All commands below were run in `backend/` on `docs/final-report` with the local PostgreSQL 16 container from `docker compose` (`DATABASE_URL=postgresql://paylink:paylink@localhost:5432/paylink`, `JWT_SECRET=final-report-integration-secret` for integration). Output summaries are repeated in section 9.2.

| Command | Exit | Real result |
|---|---|---|
| `npm run lint` | 0 | No lint errors |
| `npm run test:cov` | 0 | 21 suites, 152 tests passed, 0 failed; 9.087 s; coverage generated |
| `npm run test:integration` | 0 | 7 suites, 46 tests passed, 0 failed; 24.463 s |
| `npm run build` | 0 | Nest build completed |
| `docker compose config --quiet` | 0 | Local compose file valid |

`origin/main` test results were **not** re-run here because this branch lacks those files: Student 4's report states 238 unit tests, 53 PostgreSQL integration tests and 3 RabbitMQ integration tests, with 71.13% whole-project line coverage against the 70% CI gate. Treat those as teammate-reported until a fresh run on `origin/main` is attached.

### 4.2 Coverage from the actual Jest output

The `test:cov` output contains the Jest `All files` summary and folder rows below (statements / branches / functions / lines, percentages). Repository adapters outside `wallet` are not unit-covered because their tests are in the separate integration run; the unit coverage output shows them at 0% and the integration run is not merged into this table.

| Scope | % Stmts | % Branch | % Funcs | % Lines |
|---|---:|---:|---:|---:|
| **All files** | **75.83** | **71.36** | **71.42** | **76.54** |
| src (root app service) | 100 | 100 | 100 | 100 |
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

The same output's key service-file rows are: `wallet.service.ts` 94.11/80.39/100/94.01, `top-up.service.ts` 79.41/60/100/78.78, `wallet-view.service.ts` 100/83.33/100/100; `fee.service.ts` 92.85/80/100/92.30; `commission.service.ts` 86.48/77.35/100/86.11; `auth.service.ts` 95.23/86.66/100/94.73; `jwt-auth.guard.ts` 100/86.66/100/100 and `roles.guard.ts` 100/83.33/100/100; `accounts.service.ts` 95.12/77.27/100/94.87; `admin-config.service.ts` 99.45/96.05/100/99.45; `audit.service.ts` 100/95.83/100/100; `limit.service.ts` 100/100/100/100; `refund-requests.service.ts` 100/95.74/100/100; strategies 90.9–100% lines. The Jest configuration enforces 70% lines; `jest.config.ts` excludes `main.ts` and module files and was not changed to raise coverage.

### 4.3 TDD evidence

| Feature / scope | Red (failing test commit) | Green (implementation) | Refactor / cleanup and caveat |
|---|---|---|---|
| Wallet ledger (FR-5) | `b0d769f` | `35cef95` | `f55321b`. Red failed at module resolution (`Cannot find module`), not at assertions; not assertion-level TDD. Numeric-money fix: red `6dbe88d` → green `d60a24c` |
| Holds and concurrency (FR-5, hard case #4) | `922de73` | `2290b87` | `9be1843`. First concurrency test was a false positive without the lock; replacement lock-wait, ten-way hold and concurrent-release tests were added later |
| Top-up idempotency (FR-4) | `6a4eebe` | `663669a` | `HardenTopUps` migration; same-key, crash-recovery and concurrent same-key integration tests. Credits and status still use idempotency/unique index rather than one shared transaction |
| Fees and commission (FR-16/17) | `a204b3a` | `764b411` | `c915940` Strategy refactor with unchanged tests. Caveat: an early implementation-first attempt was stashed at `dc3f818` (07:22) before the 11:59 red commit; missing migration registration fixed at `d1260fd`; commission retry red `16c8508` → green `157d347` |
| Admin config / audit / refunds (FR-24/25/27) | `b50750d`, `2bd40bd`, `3b566f5` | `49cf1ae`, `93948c2`, `c3eb235` | Red/green pairs for admin config + audit, wallet audit context and refund requests; coverage/role tests follow |
| Notifications observer (FR-23) | `12efe0c` | `a9fe704` | Student 4 red/green pair in git history; tests in notifications specs |
| Payments/fraud (FR-8–19) | No earlier red commit found | `8472631` (9 Dec), compile fix `241e5a0` | Payment service tests committed later at `c02ca24` (18 Dec); implementation precedes tests in history, so this is not TDD evidence. TO CONFIRM (Mohamed Bahaa): final test commit and rationale |
| Biller adapters/callback (FR-6/7/14/15) | None found | `52e556f` single feature commit | No tests under `billers`; no TDD evidence. TO FILL (Youssef Shafey): red/green tests for adapters, registry and duplicate callback |

At least three local features show commit-level red/green/refactor (holds, fees, admin/audit/refunds), even though the earliest ledger red commit only failed compilation. Mutation checks recorded by Youssef Mohamed all failed as expected and were restored: removing the 403 guard, audit record, immutability trigger, stale-fee cache check, refund ownership/duplicate guards, tier ordering check, unique-violation mapping, money formatting, audit identifier limit and top-up audit argument (`docs/report-student1.md`).

### 4.4 The eight hard cases

| # | Hard case | Owner | Proving test / evidence (or gap) |
|---|---|---|---|
| 1 | Same payment request sent twice | Mohamed Bahaa | `payment.service.spec.ts`: `returns the existing payment for a repeated idempotency key and does not charge again`; `returns the winner when two identical requests race and the insert hits the unique key`. Test exists on origin/main; Student 2 checklist still asks for a database-backed duplicate-key test → TO FILL (Mohamed Bahaa) |
| 2 | ElectroCo takes 12 s → `UNKNOWN`, funds remain held | Mohamed Bahaa; mock delay by Youssef Shafey | `payment.service.spec.ts`: `becomes UNKNOWN after 10 s and the funds stay held, no charge and no release` (unit/fake timer). Mock `server.js` has no 12 s delay mode → TO FILL (Youssef Shafey): mock delay mode and real end-to-end test |
| 3 | AquaCo rejects → `FAILED` → release → SMS | Youssef Shafey; payment logic help from Mohamed Bahaa | Payment side: `payment.service.spec.ts`: `releases the hold and refunds when the biller rejects the payment`. No confirmed AquaCo-refusal integration test found → TO FILL (Youssef Shafey): adapter failure test and end-to-end SMS check |
| 4 | Two concurrent holds, only one affordable | Youssef Mohamed | `wallet.integration-spec.ts` against real PostgreSQL: `allows exactly one of two concurrent holds when only one is affordable`; `waits for a competing transaction holding the wallet row lock`; `allows only five of ten concurrent holds when only five are affordable`; `allows exactly one of two concurrent releases and writes one release pair`. All passed in the local 46-test integration run |
| 5 | SMS provider down → payment completes, SMS retried then `UNDELIVERED` | Zyad Ramy | `notifications.service.spec.ts`: `retries a failing SMS 3 times then marks it UNDELIVERED without throwing`; `platform.integration-spec.ts`: `hard case #5: a dead SMS provider is retried 3 times then UNDELIVERED, other channels still sent` (origin/main; teammate-reported, not re-run here) |
| 6 | TopUpNet callback arrives twice → process once | Youssef Shafey | No automated test found for duplicate callbacks. Code has unique `event_id` and returns `{received:true, duplicate:true}` on Postgres unique violation, but this is unproven by tests → TO FILL (Youssef Shafey): duplicate callback unit + integration tests |
| 7 | Settlement says Paid for a payment we have as Failed | Zyad Ramy | `compare-settlement.spec.ts`: `flags a payment we have as FAILED but the biller settled as PAID`; `platform.integration-spec.ts`: `hard case #7: a settlement row PAID for a payment we have as FAILED appears in the report and is audited` (origin/main; teammate-reported, not re-run here) |
| 8 | New biller requires integration + config only | Youssef Shafey | Catalog POST endpoints and adapter registry exist, but no new-biller demonstration/test or before/after file list found → TO FILL (Youssef Shafey): add a fourth mock biller/adaptor and show only Biller Integration + config changed |

**Hard case #4 explained.** The test runs two `WalletService.hold` calls concurrently against one wallet that can afford only one. `hold` opens a transaction, locks the wallet row with `pessimistic_write` (`SELECT ... FOR UPDATE` via `typeorm-wallet-transaction.runner.ts`), reads `available` from `ledger_entries`, writes an ACTIVE hold plus HOLD ledger pair, or throws `ConflictException('Insufficient available balance')`. The deterministic lock proof starts a separate transaction that holds the wallet row `FOR UPDATE`, starts the competing `hold`, then queries `pg_stat_activity` to see a session waiting on the wallet-row `FOR UPDATE` query. The ten-way test proves five succeed and five conflict, the concurrent-release test proves one release pair is written, and the immutability test proves row UPDATE/DELETE are blocked while TRUNCATE is still allowed. This case was re-run and passed locally in `wallet.integration-spec.ts`.

### 4.5 FR → module → test traceability

Paths: local unit specs are under `backend/src/`, local integration specs under `backend/test/integration/`; tests marked `main` exist in `origin/main` and were not re-run here. `U` = unit spec, `I` = integration spec.

| FR | Module(s) | Proving test / evidence | Status |
|---|---|---|---|
| FR-1 | accounts, auth | `accounts.service.spec.ts` `creates a BASIC CUSTOMER...`; I `phase3` `registers a BASIC customer...` | Tested local |
| FR-2 | accounts | U `upgrades BASIC to VERIFIED...`; I `phase3` `allows SUPPORT to upgrade...` | Tested local |
| FR-3 | wallet, accounts | U `wallet.service.spec.ts` `computes available and held balances...`; `wallet-view.service.spec.ts`; I `phase3` wallet reads | Tested local |
| FR-4 | wallet / top-up | U `top-up.service.spec.ts`; I `phase3` top-up, repeated key, crash recovery, concurrent same key. Agent-assisted top-up not implemented (`docs/progress/student1.md`) | Partial; TO CONFIRM (team) |
| FR-5 | wallet | U `money.spec.ts`, `wallet.service.spec.ts`; I `wallet.integration-spec.ts` hold/release/charge, immutable ledger; `migrations` down/up | Tested local |
| FR-6 | billers | `billers.controller.ts` GET/POST routes; no specs found → TO FILL (Youssef Shafey). POST uses JwtAuthGuard only, no ADMIN RolesGuard | Partial |
| FR-7 | billers | GET services/required fields code; no specs found → TO FILL (Youssef Shafey) | Partial |
| FR-8 | payments, fee, billers | U `payment.service.spec.ts` `returns amount, fee and total from the biller and the fee rules`; `fee.service.spec.ts` | Tested main |
| FR-9 | payments, wallet | U `completes: hold, call biller, charge, COMPLETED, event`; no full Postgres/mock-biller payment integration found | Partial |
| FR-10 | payments | Hard case #1 tests on `payment.service.spec.ts`; DB-backed duplicate test still requested by checklist | Partial |
| FR-11 | payments state | U `payment-state.spec.ts` `allows only the specified successful path`, `does not allow refund from UNKNOWN or COMPLETED`, `allows only FAILED -> REFUNDED` | Tested main |
| FR-12 | payments, wallet | Release/charge paths in `payment.service.spec.ts` and wallet integration tests | Tested main/local |
| FR-13 | payments | U `becomes UNKNOWN after 10 s...`, `goes to UNKNOWN ... when the biller call throws`, `resolveUnknown` tests. No scheduler/worker for 1/5/15-minute re-query found → TO CONFIRM (Mohamed Bahaa) | Partial |
| FR-14 | billers | Callback controller/service with HMAC and unique event_id; no specs found → TO FILL (Youssef Shafey) | Partial |
| FR-15 | billers/adapters | Three adapters on origin/main; optional NetCo not found. No adapter tests → TO FILL (Youssef Shafey) | Partial |
| FR-16 | fee | `fee.service.spec.ts` fixed/percentage/minimum/tier boundaries/promotion; I `fee-commission` DB rules/promotion; strategy tests | Tested local |
| FR-17 | payments, commission | U `pays the agent commission when an agent makes the payment`; `commission.service.spec.ts` 40%, idempotency, mismatch; I `fee-commission` ledger commission | Tested main/local |
| FR-18 | fraud, limit | U `fraud.service.spec.ts` `enforces single and daily limits`; `payment.service.spec.ts` amount outside limits; daily-limit concurrency race open | Partial; TO CONFIRM (Mohamed Bahaa) |
| FR-19 | fraud, payments | U `fraud.service.spec.ts` `rejects blocked accounts and velocity abuse`; `blocks the customer for 10 minutes after 5 payments in 60 seconds` | Tested main; persistence/unblock TO CONFIRM (Mohamed Bahaa) |
| FR-20 | support | main `support.service.spec.ts` search/date/history; I `platform` `support finds a payment by reference and date, with its notifications` | Teammate-reported |
| FR-21 | support, auth | main `support.service.spec.ts` block/unblock + audit; I `support blocks and unblocks an account...`; login does not reject blocked users; fraud rule rejects payment | Partial |
| FR-22 | notifications | main `notifications.service.spec.ts` `notifies every channel...`; `channels.spec.ts`; I completed event sends once | Teammate-reported |
| FR-23 | notifications | main `retries a failing SMS 3 times...`, `stops retrying as soon as a retry succeeds`; I hard case #5 | Teammate-reported |
| FR-24 | admin-config, limit, fee | I `admin-config-audit` updates fees/promotions and limits without redeploy; U admin-config validation/audit; U audit limit service | Tested local |
| FR-25 | audit, admin-config, wallet | U `audit.service.spec.ts`; `admin-config.service.spec.ts`; I audit rollback/immutability, wallet audit, top-up audit; commission/top-up audit context tests | Partial (100% proof missing) |
| FR-26 | reconciliation | main `compare-settlement.spec.ts`, `reconciliation.service.spec.ts`, I platform hard case #7. Student 3 doc's `/reconciliation/import` and `/issues` endpoints do not match origin/main's upload/runs controller → TO CONFIRM (Youssef Shafey) | Teammate-reported |
| FR-27 | refund-requests | U `refund-requests.service.spec.ts` create/own/duplicate/role; I `refund-requests` partial unique index, ownership, zero money on approval | Partial/Open |
| FR-28 | daily totals (Could) | No module/endpoint/test found on origin/main or local | Missing; TO FILL (team) |

### 4.6 Non-functional requirement results

| NFR | Target | Evidence in repository | Status |
|---|---|---|---|
| NFR-1 | Zero double charges and zero negative balances in duplicate/concurrency tests | Local real-Postgres concurrent hold/release and top-up/commission idempotency tests passed; load branch reports 0 duplicate keys, 0 double-charged holds, 0 negative buckets across 5,181 completed payments | Proven in tests/load runs (not re-run on origin/main here) |
| NFR-2 | 100 payments/s for 1 minute against mock billers | Load branch: 100/s target **not met** on 1 vCPU/4 GB (about 46/s, 2,782 completed, 8 failures, p95 ~14 s); 40/s held with p95 3.9 s; team-hardware rerun required | Not met / Partial; TO FILL (Zyad Ramy): rerun on team machine |
| NFR-3 | One biller down does not stop other billers | No test found that takes one mock biller offline and pays through another. SMS/broker resilience tests cover different failures | Missing; TO FILL (Youssef Shafey) |
| NFR-4 | New biller changes only Biller Integration + config | Registry/adapter design supports it, but no fourth-biller demonstration/test or changed-file list found | Missing proof; TO FILL (Youssef Shafey) |
| NFR-5 | 100% of money movements have audit record (who/when/why) | Wallet hold/release/charge/credit accept audit context and payment/top-up/commission call sites pass it; admin/audit/refund tests pass. `WalletService` still allows omitting audit context (test confirms no row when omitted), and no exhaustive check compares all ledger movements to audit rows | Partial; TO FILL (Youssef Mohamed): decide mandatory audit and add 100% reconciliation test |
| NFR-6 | ≥70% domain lines and pipeline coverage report | Local `test:cov` 76.54% lines against Jest 70% line threshold (whole backend, not domain-only); origin/main CI has a 70% line gate + coverage summary/artifact and teammate-reported 71.13%. Repository files outside wallet are 0% unit-covered and integration coverage is separate | Partial (threshold/report exist; domain-only and repository coverage not proven) |

## 5. Pipeline, gaps and deployment

**What exists today.** On this branch `.github/workflows/ci.yml` has one `build-test` job on push/PR: Ubuntu, Node 24, `npm ci`, lint, `test:cov`, build, `docker build` (backend). Local `docker-compose.yml` starts only `app` and PostgreSQL 16; it has no JWT secret, migration job, RabbitMQ, mock billers or healthcheck on the app. `git diff --stat origin/main..HEAD -- .github/workflows docker-compose.yml README.md` shows the local files are older than `origin/main` (81 lines removed from CI, 87 from compose on the local side).

On `origin/main`, CI has four jobs: (1) `build-test` runs lint, `test:cov` with a 70% line threshold and a coverage summary/artifact; (2) `integration` depends on it and starts `postgres:16` and `rabbitmq:3-management` services, sets `DATABASE_URL`, `RABBITMQ_URL`, `JWT_SECRET`, and runs `npm run test:integration`; (3) `images` builds `app` and `migrate` tagged with the short SHA and runs `docker compose config --quiet`; (4) `deploy` runs only on a push to `main`, on a self-hosted runner with concurrency `deploy-main`, calls `./scripts/deploy.sh` and prints `docker compose ps`. Compose on main defines `app`, one-shot `migrate`, `electroco` (4001), `aquaco` (4002), `topupnet` (4003), `db` and `rabbitmq` (5672/15672), healthchecks, notification retry delays and `SMS_PROVIDER_MODE`. `scripts/deploy.sh` builds tagged images, runs `docker compose up -d --no-build`, polls `/health` 30 times every 2 s, records `.deploy/current` and `.deploy/previous`, rolls back automatically on failure, and supports manual `./scripts/deploy.sh rollback`; `docs/deployment.md` requires additive forward migrations and documents `docker compose run --rm migrate npm run migration:revert`. Student 4's report says the compose/deploy pipeline was written and syntax-checked but **not run with Docker** in that environment; `docker compose config --quiet` passed locally only on the older local compose file. TO CONFIRM (Zyad Ramy): attach a real CI run, full `docker compose up --build` result, health check and rollback demonstration.

**Pipeline gaps.** (1) The working report branch has stale CI/compose compared with main; merge/rebase is outside this task. (2) No proof that the self-hosted deploy/rollback or full 7-service compose was executed. (3) Biller adapters/registry/callback have no automated tests in CI, and no full Postgres + mock-biller payment integration test was found; the 8 hard cases are not all covered. (4) Mock delay modes for 2–4 s/12 s are absent from `backend/mocks/server.js`, so the slow-biller case is unit-only. (5) The 70% gate measures whole-backend lines, not domain-only lines; repository code outside wallet is 0% in unit coverage and integration coverage is not merged. (6) The k6 load test is not part of CI and the 100/s target failed on the 1 vCPU test machine. (7) Student 4's report still says 17 tables/9 migrations (actual merged tree: 21/10), and Student 3's reconciliation endpoint list differs from origin/main's controller. (8) `GET /health` exists, but the OpenAPI document is reported (31 endpoints) rather than regenerated here. (9) Biller admin POSTs require only `JwtAuthGuard`, not an ADMIN role, and there are no edit/disable endpoints.

**Deployment comparison (required page).** The only existing comparison is in `docs/patterns/student3-adapter-factory.md`: single process vs separate adapter services vs message broker for async provider workflows (advantages/trade-offs only). It is not a local-vs-two-cloud-options comparison with cost, scaling and risk. TO FILL (Youssef Shafey): write the required comparison of local Docker Compose vs two cloud deployment options (for example one managed container service + managed PostgreSQL/RabbitMQ, and Kubernetes/managed services or serverless containers), with concrete cost drivers, scaling properties and operational/security risks.

## 6. ElectroCo v2 change

The merged code contains ElectroCo v2-looking integration in `backend/src/billers/adapters/electroco.adapter.ts`: requests use `/v2/inquiry`, `/v2/pay` and `/v2/status`; amounts cross the adapter boundary as `amountPiasters` (pounds ↔ piasters, ×/÷ 100); requests carry an HMAC-SHA256 `x-signature`; `backend/mocks/server.js` implements matching `/v2` mock routes on port 4001. The adapter port keeps these details out of `PaymentService`, which is the intended modifiability boundary. However, Student 3's work landed as one commit (`52e556f`), and no before/after v1 code, isolated change history, changed-files list, adapter test or executed v2 demo was found. Therefore the required "files changed" statement and proof that v2 was an integration-only change cannot be verified from the repository. TO FILL (Youssef Shafey): list the exact files changed for ElectroCo v2, describe what changed (field names, piasters, signing), and attach a test/run showing v2 works and no Payment Processing module changed.

## 7. Lessons about AI with numbers from the prompt logs

### 7.1 Counts, sources and categories

Counting command used (PowerShell over the local files and read-only `git show` for origin/main):

```powershell
Get-Content docs/prompt-log.md -Raw | Select-String '^## \d+\.' -AllMatches   # 10
Get-Content docs/drafts/prompt-log-student1-draft.md -Raw | Select-String '^## \d+\.' -AllMatches   # 10
(git show origin/main:docs/prompt-log.md) -join "`n" | Select-String '^## \d+\.' -AllMatches   # 10 + 3 S2 rows
(git show origin/main:docs/drafts/prompt-log-student4-draft.md) -join "`n" | Select-String '^## \d+\.' -AllMatches   # 6
```

| Source | Entries | Author/tool recorded | Issue entries | Accepted/normal | Rejected/fixed | Category of issue entries |
|---|---:|---|---:|---:|---|---|
| Phase 1 team `docs/prompt-log.md` (local and origin/main) | 10 | Author not recorded; tool not recorded | 3 entries (4–6) list 14 diagram issues; entries 7–9 record setup/config corrections | entries 1–3 and 10 reviewed/merged; no issue field | 14 diagram findings revised; 3 process/config corrections | requirements/diagrams 14; process/config 3; security 0 (entries not per-entry labelled) |
| Student 2 additions in `origin/main:docs/prompt-log.md` | 3 table rows | Author "Student 2"; tool not recorded | 2 rejected early proposals | 1 accepted pending Student 3 integration | 2 fixed after review (lifecycle, hard-coded limits) | correctness 2; tests/process/security 0 |
| Student 1 draft `docs/drafts/prompt-log-student1-draft.md` (local and origin/main) | 10 | Filename/Student 1; tool/model TO FILL (Youssef Mohamed) | 9 | 1 (entry 7) | 9 addressed by code/test/doc; entry 8 working-tree restore has no commit hash | correctness 3 (2,4,6); tests 3 (3,9,10); process 3 (1,5,8); security 0 |
| Student 4 draft `origin/main:docs/drafts/prompt-log-student4-draft.md` | 6 | Tool Claude (Anthropic); author inferred from heading | 5 (2–6) | 1 (entry 1) | 5 fixed/removed/reverted (deps, compile, DI, coverage tests, stash) | correctness 2 (3,4); tests 1 (5); process 2 (2,6); security 0 |
| Student 3 | 0 found | none | 0 | 0 | 0 | TO FILL (Youssef Shafey): 1–2 entries + tool |

**Totals, both ways (labelled).** Counting all documented items across the team log plus unmerged drafts: **29 entries with Student 1's draft** (10 team Phase 1 + 3 Student 2 + 6 Student 4 + 10 Student 1) and **19 without Student 1's draft** (13 items in `origin/main:docs/prompt-log.md` + 6 Student 4 draft; Student 3 = 0). Counting only the team prompt log: **13** without Student 1 (10 + 3 S2 rows) and **23** if Student 1's 10 entries are merged. Draft/S2 issue items: **16 with Student 1** (7 correctness, 4 tests, 5 process, 0 security) and **7 without Student 1** (4 correctness, 1 tests, 2 process, 0 security), of which **16 / 7** were rejected or fixed/addressed; accepted/normal or pending: **3 / 2** (Student 1 entry 7, Student 4 entry 1, Student 2 pending integration). The 14 Phase 1 diagram issues are additional and are not included in those draft totals. Categories are a manual classification of each entry, not keyword counts; Student 1 and Student 4 drafts are not merged into the team log.

### 7.2 Where AI helped and where it failed

AI helped with Phase 1 diagrams (after review found 14 missing/wrong items), NestJS/Docker/Compose/CI scaffolding, focused test cases, the Strategy refactor, notification observer/retry design and many integration checks. It failed in places that required tests and review:

- **Youssef Mohamed (all recorded Student 1 incidents):** (1) Phase 1 "failing" ledger tests failed with `Cannot find module`, not failed assertions (`b0d769f`); (2) AI first accepted JavaScript numbers, so `postEntry(10)` returned `"10.00"` instead of rejecting floats (`6dbe88d` → `d60a24c`); (3) the first concurrency test passed without the wallet lock (false positive; replaced by lock-wait/ten-way tests at `9be1843`); (4) top-up credit and status update ran in separate transactions, creating a double-credit risk after a crash (`6a4eebe` → `663669a` added idempotency key, partial unique index and recovery); (5) commission retry used new arguments instead of the stored row, risking a different wallet/fee (`16c8508` → `157d347`); (6) Phase 4 had an implementation-first stash `dc3f818` before the red commit `a204b3a`, and the fee migration was missing from `data-source.ts` (fixed `d1260fd`); (7) a mutation (`UserRole.CUSTOMER` added to refund approve/reject roles) was left in the working tree while a report said "clean"; `git status`/`git diff` found it, it was restored, and the role test failed with 403 expected vs 200 actual, then passed (no commit hash; working-tree event); (8) a progress note reported a baseline of 78 unit tests when the real baseline was 82 (88 collected included 2 untracked placeholder specs and 4 failures; corrected `b374c0d`, `fbee945`).
- **Mohamed Bahaa (from team log):** AI suggested `COMPLETED → REFUNDED` and hard-coded BASIC/VERIFIED daily limits; both were rejected and replaced with the closed transition map/forbidden-transition test and `LimitService`-supplied limits.
- **Youssef Shafey:** no prompt-log entries were found; TO FILL (Youssef Shafey).
- **Zyad Ramy (from Student 4 draft):** unnecessary `@types/amqplib`/`@nestjs/terminus` removed; a non-existent `TooManyRequestsException` and missing `import type` from Student 2's branch fixed after `tsc`; unit tests were green but app startup failed because `PaymentsModule` could not resolve `JwtService` (fixed by importing `AuthModule`, caught by integration); coverage was 64.9% against the 70% gate (missing entity exclusion pattern + real repository/provider/consumer tests brought it to 71.13%, while Student 2's `payment.service.ts` was still 0% at that point); AI ran `git stash` by mistake and a formatter touched Student 1's migration, restored/reverted immediately.

### 7.3 Verification habits adopted

Red/green/refactor only counts when the red test runs and fails at an assertion (not a missing module); mutation checks must fail then be restored (403/audit guard, immutability trigger, stale fee cache, refund guards, tier ordering, unique-violation mapping, money formatting, audit limits, top-up audit argument); concurrency is checked against real PostgreSQL, `pg_stat_activity` and row locks, not just mocks; idempotency is checked with same-key, concurrent and crash-recovery tests; fresh-database migration runs (`schema:drop` + `migration:run`, down/up integration test) catch unregistered migrations; unit tests with mocks do not catch DI/startup errors, so integration boots the app; and `git status`/`git diff` are read after AI edits and mutation experiments (this caught the left-in mutation and wrong stash). The team rule also forbids giving passwords, real data or teammates' code to AI tools.

## 8. Requirements status, open decisions and Definition of Done

### 8.1 Open decisions and questions

- **Limits basis (owner: Mohamed Bahaa's fraud check).** The brief does not settle whether single/daily limits count the bill only or bill + service fee. TO CONFIRM (Mohamed Bahaa): decide and align `AmountLimitRule`, `PaymentService`, tests and requirements.
- **FR-27 `Completed → Refunded`.** TO CONFIRM (Youssef Mohamed): only a refund *request* exists; approval writes status + audit, moves zero money, and does not change payment state. Decide with the TA whether `Completed → Refunded` is in scope; if yes add the money movement/state transition/ownership checks, otherwise mark it out of scope.
- **Missing payment foreign keys.** `payments` now exists on `origin/main`, but `commissions.payment_id`, `ledger_entries.payment_id`, `holds.payment_id` and `refund_requests.payment_id` remain plain `BIGINT`. TO FILL (Youssef Mohamed): add a migration and tests for those foreign keys (coordinating with Mohamed Bahaa's `payments` table).
- **Immutability gap.** TO CONFIRM (Youssef Mohamed): `trg_ledger_entries_immutable` and `trg_audit_logs_immutable` block row `UPDATE`/`DELETE` only; the integration test proves `TRUNCATE` is allowed. Either restrict production DB roles/document the residual risk or add a statement-level guard.
- **Agent-assisted top-up (FR-4).** `docs/progress/student1.md` records that only simulated-card top-up is implemented. TO CONFIRM (team): add the agent path or record it as knowingly descoped.
- **Direct `users` table access.** `PaymentService`, `SupportService` and notification recipient resolution bypass module ownership for `users`. TO CONFIRM (team): approve a documented exception or refactor through `AccountsService`.
- **Account blocking enforcement.** `JwtAuthGuard` checks JWT only; login does not reject blocked accounts, and only the payment fraud rule rejects blocked customers. TO CONFIRM (team): decide whether blocked users must be refused at login and other APIs.
- **Daily-limit concurrency and UNKNOWN scheduler.** Student 2's own checklist lists a race between simultaneous daily-limit checks, and no 1/5/15-minute `UNKNOWN` retry worker was found. TO CONFIRM (Mohamed Bahaa): close or explicitly defer both.
- **Day boundary/timezone and rounding.** FR section 7 proposed but team did not visibly confirm timezone for daily limits and percentage-fee rounding; current fee tests use UTC inclusive promotion boundaries and half-up rounding. TO CONFIRM (Mohamed Bahaa / Youssef Mohamed): record the team decision.
- **Biller administration and docs.** TO FILL (Youssef Shafey): add ADMIN role checks and edit/disable biller endpoints (or document scope), update the reconciliation endpoint list to match `origin/main` controllers, and confirm optional NetCo FR-15 status.
- **Course title/code and lead roles.** TO CONFIRM (team): official course title/code; TO FILL (roles): three lead-role names, differing from Phase 1.
- **Delivery items.** TO FILL (team): merge prompt-log drafts, record missing tool names/Student 3 entries, render and check report page count/PDF, record demo video, add instructor/TAs and create the final tag.

### 8.2 Definition of Done checklist (from `docs/drafts/team-split.md`)

| # | Definition of Done item | Status | Evidence / remaining gap |
|---:|---|---|---|
| 1 | `docker compose up` starts app, DB, mock billers and broker | Partial | `origin/main` compose defines all; report says not run with Docker; local compose only app+db |
| 2 | README has two run commands | Partial | `origin/main` README has clone and `docker compose up --build`; not executed/verified in this task |
| 3 | 6 modules + Fraud + Reconciliation working | Partial | Modules/code exist on `origin/main`; full end-to-end proof, biller tests and some hard cases missing |
| 4 | 20+ endpoints with OpenAPI | Partial | Student 4 reports 31 generated endpoints; 37 route decorators counted read-only; not regenerated here; biller admin auth gaps |
| 5 | 10+ tables and migrations in repo | Done | 10 migration files / 21 `CREATE TABLE` statements counted from `git ls-tree`/`git show` on origin/main (local: 7/12); fresh-database run not re-executed here |
| 6 | All 8 hard-case tests green | Partial | #4 ran and passed locally; #5/#7 teammate-reported; #1–#3 gaps; #6/#8 missing |
| 7 | Coverage ≥70% shown in pipeline | Partial | Local 76.54% lines vs Jest 70% threshold; origin/main CI has 70% gate + artifact and reported 71.13%; whole-code not domain-only, no CI artifact attached |
| 8 | TDD evidence for 3 features in git history | Done | Local commit pairs for holds (`922de73`→`2290b87`), fees (`a204b3a`→`764b411`→`c915940`), admin/audit/refunds (`b50750d`→`49cf1ae`, etc.); caveats in 4.3; Student 2/3 lack TDD order |
| 9 | 5 patterns with notes and folder table | Partial | Notes and folder table exist; Observer prompt/critique has TODOs; Adapter/Factory note lacks AI prompt/critique; biller tests missing |
| 10 | 3 ADRs + analysis page | Partial | All 3 ADRs and analysis exist; communication ADR still Proposed; measured analysis is on unmerged load-results branch |
| 11 | Notifications and Reconciliation event-driven in compose | Partial | RabbitMQ/compose/consumers/tests exist on main; full Docker run unverified; Student 3/Platform reconciliation docs conflict |
| 12 | ElectroCo v2 works + changed-files list | Partial | `/v2`, piasters, HMAC code present; no changed-files list, tests or executed demo → TO FILL (Youssef Shafey) |
| 13 | Push to main deploys locally + health check + rollback doc | Partial | Workflow/`scripts/deploy.sh`/`docs/deployment.md` exist; report says not run with Docker → TO CONFIRM (Zyad Ramy) |
| 14 | Deployment comparison | Missing | Only single-process/adapter/broker trade-offs; no local vs two cloud options → TO FILL (Youssef Shafey) |
| 15 | Report ≤15 pages + PDF uploaded | Partial | This draft exists; page count not rendered and PDF not uploaded → TO FILL (team) |
| 16 | 8-minute demo video | Missing | No video/file evidence found → TO FILL (team) |
| 17 | Prompt log: 5+ new entries incl. 5 rejected/fixed | Partial | S1 draft 10 (9 issues), S4 draft 6 (5 issues), S2 3 rows on main, S3 0; drafts not merged and tools incomplete |
| 18 | Repo adds instructor/TAs + final tag | Missing | `git tag -l` returned no tags; collaborator list not inspectable here → TO FILL (team) |

## 9. Appendix — evidence and commands (Youssef Mohamed, Mohamed Bahaa, Youssef Shafey, Zyad Ramy)

### 9.1 Commit evidence table

| Commit(s) | Student / area | What it proves |
|---|---|---|
| `b0d769f` → `35cef95` → `f55321b`; `6dbe88d` → `d60a24c` | Youssef Mohamed / ledger | Red/green/cleanup ledger sequence (red failed at module resolution) and numeric-money rejection fix |
| `922de73` → `2290b87` → `9be1843` | Youssef Mohamed / wallet holds | Red/green hold implementation, then deterministic row-lock, ten-way hold and concurrent release tests (hard case #4) |
| `6a4eebe` → `663669a`; `d1260fd` | Youssef Mohamed / top-ups & migration | Idempotency/recovery hardening; registered missing fee migration in data-source |
| `a204b3a` → `764b411` → `c915940`; `16c8508` → `157d347` | Youssef Mohamed / fees & commission | If/else implementation, Strategy refactor, commission retry fix; early implementation-first stash `dc3f818` is a caveat |
| `b50750d` → `49cf1ae`; `2bd40bd` → `93948c2`; `3b566f5` → `c3eb235` | Youssef Mohamed / admin, audit, refunds | Red/green FR-24/25/27 and wallet audit context; coverage/role follow-ups `c33ce20`..`bb70a62` |
| `12efe0c` → `a9fe704` | Zyad Ramy / notifications | Failing notification retry/undelivered tests then observer implementation (hard case #5) |
| `8472631`, `241e5a0`, `c02ca24` | Mohamed Bahaa / payments & fraud | Payment/fraud implementation, compile fixes, then payment tests (implementation precedes tests; merged in `870fbc3`) |
| `52e556f` (merged `e83ea39`) | Youssef Shafey / billers | Single biller/reconciliation feature commit; no specs found under billers/mocks |
| `d32e4fb`, `1290882`, `061c8ff` | Zyad Ramy / platform & DevOps | Event bus, reconciliation, support, health, platform tests, compose/CI/deploy/k6/docs (merged `06ecc1c`) |
| `1dccdca` | Zyad Ramy / load results | Measured load/correctness results and updated quality analysis on `origin/docs/platform-load-test-results` |
| `ab24131` plus report commits on `docs/final-report` | Zyad Ramy / report assembly | Previous draft at `ab24131`; rewritten report commits are shown by final `git log` |

### 9.2 Commands used and real output summaries

- **Network:** `git fetch --all --prune` → exit 0; this was the only network command. Remote refs refreshed (read-only): `origin/main` `e83ea39`, `origin/docs/platform-load-test-results` `1dccdca` (1 unique commit ahead of main), `origin/docs/student1-phase6` `70f2470`, `origin/youssefshafey57-patch-1` `e42eedc`, plus legacy feature branches. No pull, merge, checkout of other branches, rebase, push or tag was run.
- **Local backend commands (working tree `docs/final-report`, 18 Dec 2026):**
  - `npm run lint` → exit 0, no lint errors.
  - `npm run test:cov` → exit 0; `Test Suites: 21 passed, 21 total`; `Tests: 152 passed, 152 total`; `Time: 9.087 s`; `All files | 75.83 | 71.36 | 71.42 | 76.54` (statements/branches/functions/lines).
  - `npm run test:integration` (with PostgreSQL container and env above) → exit 0; `Test Suites: 7 passed, 7 total`; `Tests: 46 passed, 46 total`; `Time: 24.463 s`; includes all four concurrent wallet tests and the ledger immutability/TRUNCATE test.
  - `npm run build` → exit 0; Nest build completed.
  - `docker compose config --quiet` → exit 0 (local compose validates).
- **Repository inspection:** `git ls-tree`/`git show` on `origin/main` counted 10 migration files and 21 `CREATE TABLE` statements (local: 7/12); `git grep`/`git show` found the origin/main test names and adapters/callback code cited above; `git tag -l` returned empty. Origin/main numbers (238 unit, 53 Postgres + 3 RabbitMQ integration, 71.13% lines) are from `docs/report-student4.md`, not from a run in this branch.
- **Rendering:** `pandoc --version` was not recognized in this environment (pandoc absent, not installed). Easiest PDF route: open `docs/final-report/final-report.md` in VS Code with a Markdown PDF extension, or paste/import into Google Docs/Word, check page count is ≤15, export PDF and upload it. TO FILL (team): confirm rendered page count and upload the PDF.
- **Working tree:** at each commit only `docs/final-report/final-report.md` was staged; `docs/PayLink_Requirements_Humanized.md` and `docs/drafts/team-split.md` remained untracked and were never committed. Final `git status` and `git log --oneline -8` are included in the hand-off response.



