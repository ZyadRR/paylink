# ADR-002: Communication between Payment Processing and other modules

- Status: Proposed for team review
- Owner: Student 2
- Date: 2026-12-09

## Context

Payment Processing must coordinate wallet holds/charges, fee calculation, limits, biller protocols, agent commission and downstream notifications. The payment lifecycle must not depend on a particular biller's REST/XML format. Money movement must remain owned by the Wallet module.

## Options considered

### Option A — direct database access between modules

Payment Processing queries and updates wallet, ledger, fee and biller tables directly.

- Pros: fewer abstractions and initially fewer calls.
- Cons: violates module ownership; duplicates money rules; bypasses wallet row locks/audit; schema changes ripple across modules; high risk of double charge.

### Option B — module service contracts + adapter ports + domain events (chosen)

Payment Processing calls exported Wallet/Fee/Limit/Commission services, calls billers through a registry of `BillerAdapter` ports, and publishes payment lifecycle events for Notifications/Reconciliation.

- Pros: clear ownership; biller protocols are isolated; mock adapters are easy to test; payment state machine is independently testable; downstream consumers can evolve asynchronously.
- Cons: more interfaces and integration coordination; event delivery needs durable handling and idempotent consumers.

## Decision

Choose Option B. Payment Processing owns `payments` and its lifecycle. Wallet owns wallets, holds and ledger. Fees/Commissions own fee rules and commission records. Biller Integration owns protocol-specific adapters. Notifications/Reconciliation consume `PaymentCompleted`, `PaymentFailed` and `PaymentUnknown` events.

## Consequences

- Do not query or write wallet/ledger tables from Payments.
- Student 3 registers the adapter registry; adding a biller should require a new adapter and configuration only.
- Student 4 registers the event publisher and should implement durable delivery (outbox or broker) before production use.
- Team integration tests must cover duplicate idempotency keys, timeouts, confirmed failures and concurrent wallet holds.
