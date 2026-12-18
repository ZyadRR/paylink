# ADR: Architecture style

**Status:** accepted
**Owner:** Student 4 (Platform)
**Related:** ADR-data-ownership (Student 1), ADR-002 module communication (Student 2)

## Context

PayLink has six business modules plus Fraud and Reconciliation, built in parallel by four students, one PostgreSQL database, and a hard requirement that money never moves twice or goes negative. Two parts are different from the rest: Notifications and Reconciliation are side effects of a payment. They must never slow down or break a payment, and they can be a few seconds late. The brief also asks for them to be event-driven.

## Options

### Option 1: Modular monolith, all calls in-process

One NestJS app, one deployable, modules call each other's services directly.

- **Performance:** best latency, no network hops. Wallet hold, biller call and notification all inside one request.
- **Availability:** one failing part can slow the whole request. A slow SMS provider would hold the payment request open unless every call is carefully time-boxed.
- **Modifiability:** simple, but Notifications and Reconciliation are coupled to Payments by direct calls; adding a consumer means editing Payment Processing.
- **Cost/complexity:** lowest. One image, one database transaction scope.

### Option 2: Microservices, one service per module

Separate services and databases, communicating over HTTP or a broker.

- **Performance:** every payment needs several network calls; money consistency across wallet and payment needs sagas or two-phase commit.
- **Availability:** the best isolation, but many more things to run and fail.
- **Modifiability:** independent deploys, but four students cannot realistically build, test and operate 6+ services in the time available.
- **Cost/complexity:** highest. It also gives up the single-database transaction and row lock that guarantee "no negative balance" (hard case #4).

### Option 3: Modular monolith, with an event-driven edge (chosen)

Money-critical modules (Accounts and Wallet, Fees, Payment Processing, Biller Integration, Fraud) stay in-process and share one database, with one owner per table. Payment Processing publishes `PaymentCompleted`, `PaymentFailed` and `PaymentUnknown` to RabbitMQ. Notifications and Reconciliation each consume from their own durable queue.

- **Performance:** payment path has no extra hops except one publish after the state change. Consumers work at their own pace.
- **Availability:** a dead SMS provider or a crashed consumer cannot fail a payment. Events wait in the durable queue.
- **Modifiability:** a new consumer binds a new queue and Payment Processing does not change. A new notification channel is one class.
- **Cost/complexity:** one more container (RabbitMQ) and the need for idempotent consumers.

## Decision

Option 3. Keep the transactional core as a modular monolith, and use a broker only for the two modules whose work is a reaction to payments.

## Consequences

- Consumers must be idempotent, because RabbitMQ can deliver twice. Notifications has a unique key (payment, event, channel); Reconciliation's snapshot ignores older events.
- Publishing is best-effort: if the broker is down the payment still completes and the failed publish is logged. This is a known gap: an event can be lost if the broker is down at that moment. A transactional outbox would close it and is listed as future work.
- Handler failures go to a dead-letter queue (`paylink.dead-letter`) instead of looping.
- Reconciliation keeps its own copy of the latest payment state (built from events) instead of reading the payments table, which follows the data-ownership ADR.
- `/health` reports the broker as `degraded`, not `down`, because payments work without it.
