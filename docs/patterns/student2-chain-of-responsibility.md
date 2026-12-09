# Chain of Responsibility — Fraud checks

## Problem

Before reserving money, a payment must pass independent checks: account status, amount/daily limits and velocity. Keeping them in a chain makes the order explicit and lets the team add a new rule without turning PaymentService into a large conditional block.

## Before

A naive PaymentService would contain all fraud checks inline in one method, coupling orchestration to each policy.

## AI-assisted proposal and critique

Prompt used: “Refactor PayLink pre-payment fraud checks into a Chain of Responsibility. Rules must stop processing on the first rejection and use exact decimal money.”

The initial suggestion stored daily limits as hard-coded constants. That was rejected because FR-24 requires editable limits. The final context receives `dailyLimit` from Student 1's `LimitService`; the 5/10,000 single-payment range remains the fixed business rule from section 2.6.

## Final code

`backend/src/fraud/fraud-rule.interface.ts` defines the chain contract. `fraud/rules/` contains account, amount/daily and velocity checks. `FraudService` assembles the chain.

## Trade-offs

Rules can be tested independently and extended. The chain order is significant and must be covered by tests; velocity blocking persistence is performed by PaymentService because it updates the account record.
