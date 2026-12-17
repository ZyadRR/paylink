# Student 2 merge and verification checklist

- [ ] Student 3 confirms the `BillerAdapter` DTO names and registers `BILLER_ADAPTER_REGISTRY`.
- [ ] Student 4 registers `PAYMENT_EVENT_PUBLISHER` with durable delivery (broker/outbox).
- [ ] Run migrations against a clean PostgreSQL database.
- [ ] Run `npm run build`, `npm run lint`, `npm run test:cov` and the integration suite.
- [ ] Add a database-backed test proving duplicate `Idempotency-Key` requests return the same payment and do not create a second hold/charge.
- [ ] Add the delayed ElectroCo test (12 seconds): status becomes UNKNOWN and hold remains ACTIVE.
- [ ] Add a confirmed AquaCo refusal test: status becomes FAILED and hold is RELEASED.
- [ ] Add worker/scheduler for UNKNOWN re-queries after 1, 5 and 15 minutes; after exhaustion, wait for settlement (never auto-refund UNKNOWN).
- [ ] Make daily-limit checks concurrency-safe (per-customer lock or serializable transaction); current sum-then-hold flow can race across simultaneous payments.
- [ ] Confirm the velocity rule's block persistence and unblock behaviour with Student 1's account APIs.
- [ ] Confirm agent/customer ownership and the final agent-payment authorization policy with the team. The controller derives the agent identity from the JWT, not from a client-supplied agent ID.
- [ ] Add transaction-safe fee-income posting if the team has a dedicated platform wallet/account.
- [ ] Add callback/status resolution entry point for Student 3 and reconciliation updates from Student 4.
- [ ] Capture test/coverage results from CI; do not claim coverage above 70% until measured.
