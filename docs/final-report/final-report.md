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
