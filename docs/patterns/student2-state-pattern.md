# State pattern — Payment lifecycle

## Problem

A payment may move only through the transitions specified in the brief. Scattered `if` statements can accidentally allow illegal transitions, especially refunding UNKNOWN or COMPLETED payments.

## Before

A naive implementation would assign `payment.status = nextStatus` in controllers and service branches without one central transition guard.

## AI-assisted proposal and critique

Prompt used: “Design a small state machine for the PayLink payment statuses. Reject every transition not explicitly listed in section 2.5; UNKNOWN must not be refunded automatically; provide focused tests.”

The first design considered allowing `COMPLETED -> REFUNDED` as a convenience. This was rejected: the brief explicitly lists only `FAILED -> REFUNDED` and marks completed-payment refunds as a separate unresolved policy in Student 1's report. The implementation therefore uses a fixed transition table and tests the forbidden path.

## Final code

`backend/src/payments/state/payment-state.ts` owns the transition table and `assertPaymentTransition`. `PaymentService.transition` must call it before saving.

## Trade-offs

The explicit table is easy to audit and test. If new lifecycle states are added, the transition map and tests must be updated together.
