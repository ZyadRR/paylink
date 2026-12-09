# Student 2 — Payment Engine & Fraud Checks

## Scope from the team's Phase 2 split

Owned requirements: FR-8 (inquiry/fee orchestration), FR-9, FR-10, FR-11, FR-12, FR-13, FR-17 (agent-initiated payment), FR-18 and FR-19. Owned patterns: State and Chain of Responsibility. Owned hard cases: #1 and #2, plus the payment-processing side of #3. Shared integration contract: Student 3's biller adapters; wallet/fee/limit/commission services are owned by Student 1; payment domain events are consumed by Student 4.

## Files added

- `backend/src/payments/`: Payment entity, state enum/state machine, service, controller, adapter-registry contract, event contract and DTO.
- `backend/src/fraud/`: FraudService and chain rules for account status, amount/daily limit and velocity.
- `backend/src/database/migrations/1797158400000-CreatePayments.ts`: payment persistence and unique idempotency constraint.
- `backend/src/payments/state/payment-state.spec.ts` and `backend/src/fraud/fraud.service.spec.ts`: focused tests.

## API

All endpoints require a Bearer access token.

| Method | Route | Purpose |
|---|---|---|
| POST | `/payments/inquiry` | Ask the biller for the amount and calculate the current fee |
| POST | `/payments` | Initiate a payment; requires `Idempotency-Key` header |
| GET | `/payments/:reference` | Read a payment owned by the authenticated customer |

`POST /payments` accepts `billerCode`, `serviceCode`, `accountReference`, and optional `customerId` when the authenticated caller is an AGENT. Customer callers cannot choose an agent; an agent identity is taken from the verified JWT role and subject. The amount is taken from the live bill inquiry, not trusted from the client.

## Lifecycle rules

Allowed transitions are encoded centrally in `payments/state/payment-state.ts`:

- INITIATED → FUNDS_HELD or REJECTED
- FUNDS_HELD → SENT_TO_BILLER
- SENT_TO_BILLER → COMPLETED, FAILED or UNKNOWN
- UNKNOWN → COMPLETED or FAILED
- FAILED → REFUNDED
- COMPLETED, REJECTED and REFUNDED are final

UNKNOWN is deliberately not refunded. The wallet hold remains active until the biller outcome is known. A timeout is treated as UNKNOWN, not FAILED.

## Fraud chain

The chain checks active/blocked account, configured daily and single-payment limits, then velocity. The velocity threshold is reached when five payments already exist in the preceding 60 seconds (the attempted payment would be the sixth); the account is blocked for ten minutes. Amounts use `decimal.js` and database NUMERIC columns.

## Required integration with teammates

1. Student 3 must provide a `BillerAdapterRegistry` under `BILLER_ADAPTER_REGISTRY`. Its `get(code)` returns an adapter implementing `inquiry`, `pay`, and `queryStatus` from `payments/ports/biller-adapter.port.ts`. Keep protocol-specific request/response formats inside adapters.
2. Student 4 must provide a `PaymentEventPublisher` under `PAYMENT_EVENT_PUBLISHER`. The service emits `PaymentCompleted`, `PaymentFailed`, and `PaymentUnknown` for the notification/reconciliation side.
3. Student 1's exported `WalletService`, `WalletViewService`, `FeeService`, `LimitService`, and `CommissionService` are consumed directly. No payment code writes ledger rows itself.

## Important integration/verification notes

This contribution is a Student 2 implementation patch, not a claim that the whole team Phase 2 is complete. The uploaded repository did not yet contain Student 3's registry/adapters or Student 4's event publisher. The optional injection lets the app compile without those providers, but payment execution returns 503 until the registry is registered. The retry worker for UNKNOWN (at 1, 5 and 15 minutes), transactional outbox/event persistence, biller callback endpoint, support/admin APIs, full end-to-end hard-case tests, performance test, and CI evidence still require team integration. Do not mark these complete until implemented and tested.

The current service performs the bill inquiry before holding funds and treats a thrown biller call after SENT_TO_BILLER conservatively as UNKNOWN. Confirm the shared adapter contract with Student 3 before merging.
