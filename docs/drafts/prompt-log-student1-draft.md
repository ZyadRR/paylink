# Prompt log — Student 1 (DRAFT)

This is a facts-only draft. I will rewrite it in my own words and add it to the team's `docs/prompt-log.md` myself. It does not edit `docs/prompt-log.md`.

Each entry records: the purpose of the prompt, what the AI produced, what was wrong or risky, how I checked it, and the commit hash that shows it. Where the repo has no hash or no proof, the entry states that explicitly.

---

## 1. Phase 1 — failing wallet ledger tests

- **Purpose:** start the ledger with TDD: tests first, then implementation.
- **What the AI produced:** only `*.spec.ts` files for the wallet ledger, with no implementation modules.
- **What was wrong or risky:** the red commit failed with `Cannot find module`, not failed assertions. The tests never ran, so this was not assertion-level TDD evidence.
- **How I checked it:** read the commit contents and the test output recorded in `docs/progress/student1.md` (Phase 1 TDD commits).
- **Commit:** `b0d769f` (`FR-05: add failing wallet ledger tests`).

## 2. Phase 1 — money must not accept JavaScript numbers

- **Purpose:** enforce exact money: only `string` or `Decimal`, never JS floats.
- **What the AI produced:** the first version accepted a JS `number` and normalised it to a string.
- **What was wrong or risky:** a float can already contain a rounding error before the application sees it. `postEntry(10)` resolved with `"10.00"` instead of rejecting the number.
- **How I checked it:** the red test `assertMoneyAmount(10)` did not throw; after the fix, `hold`, `credit`, `postEntry` and `FeeService` reject numbers with `Money amount must be a string or Decimal`.
- **Commits:** `6dbe88d` (failing tests), `d60a24c` (fix).

## 3. Phase 2 — concurrent holds and a false-positive test

- **Purpose:** prove that two holds cannot overdraw one wallet.
- **What the AI produced:** `hold`/`release`/`charge`/`credit`, a wallet row lock, and an integration test that runs two holds at the same time and checks one success/one `ConflictException`.
- **What was wrong or risky:** the first concurrency test only checked the business outcome. It could pass even when the wallet lock was missing, so it did not prove the lock was used. The `hold` insert foreign-key wait could hide the missing lock.
- **How I checked it:** removing the wallet `FOR UPDATE` was used as a regression experiment. The replacement test holds the wallet row in a separate transaction and checks `pg_stat_activity` for a session waiting on the wallet `FOR UPDATE` query. The replacement test fails without the lock and passes with it. The exact manual run of the first version without the lock was a local experiment and was not committed (no commit hash).
- **Commits:** `922de73` (initial hold tests), `9be1843` (deterministic wallet-lock test, ten-way hold test, concurrent release test).

## 4. Phase 3 — top-up double-credit risk

- **Purpose:** make a top-up retry safe after a crash or a duplicated request.
- **What the AI produced:** a PENDING `top_ups` row, then `WalletService.credit`, then a status update. `WalletService.credit` started its own transaction, so the top-up status write and the ledger credit were not one shared transaction.
- **What was wrong or risky:** a crash after the credit but before the status update could leave a PENDING top-up with a ledger credit. A retry could credit the customer twice.
- **How I checked it:** same-key retry, crash-recovery and concurrent same-key integration tests. The fix added `user_id`, `idempotency_key`, a partial unique index on `(user_id, idempotency_key)`, and the unique index `uq_ledger_entries_topup_credit` on `ledger_entries(topup_id)` for `TOPUP` rows. The retry returns the stored result or finds the existing credit and marks the row SUCCEEDED. The two writes were not merged into one transaction; the safety comes from the idempotency key, the unique index and recovery logic.
- **Commits:** `6a4eebe` (failing integration coverage), `663669a` (idempotency/recovery and `HardenTopUps` migration).

## 5. Phase 4 — fees, commission, Strategy refactor, and a missing migration

- **Purpose:** implement FR-16/FR-17 with database rule data and exact money; then refactor the fee branches into strategies.
- **What the AI produced:**
  - An early implementation-first attempt in the working tree: `fee-strategies.ts`, a strategy interface and a `CreateFeeRules` migration. It was stashed as `dc3f818` at 07:22, before the public test commit `a204b3a` at 11:59. So the first attempt was implementation before tests, even though the committed sequence is test-first (`a204b3a` → `764b411`).
  - The simple if/else fee calculation (`764b411`) and the later Strategy refactor (`c915940`).
  - The fee migration was not registered in `backend/src/database/data-source.ts`, so a fresh database did not get the fee tables.
- **What was wrong or risky:** implementation-first breaks TDD evidence; a migration missing from the data-source makes `migration:run` incomplete on a fresh database. The refactor is also not a true plugin system (the factory still branches on `strategy`).
- **How I checked it:** fresh-database migration runs; the integration migration down/up test; and the unchanged tests across the refactor. The missing registration was fixed separately.
- **Commits:** `dc3f818` (early implementation-first stash), `a204b3a` (test-first rewrite), `764b411` (simple implementation), `c915940` (Strategy refactor), `d1260fd` (register the fee migration), `176d6c1` (clean commission references before migration down/up).
- **AI prompt text (as sent in Phase 4):** "FeeService.calculate(serviceType, amount, date) using the STRATEGY pattern: fixed (2.50 for electricity and water), percentage with a minimum (mobile top-up: 1.5%, min 1.00), tiered (internet: 2.00 up to and including 200, 4.00 above), and a promotion that makes the fee 0 for a selected service between start/end dates. Rules live in the DATABASE (new migration: fee_rules, fee_rule_tiers, promotions, with default rules seeded in the migration), not in code, because FR-24 requires editing them without redeploying." and "Before the pattern refactor, show the simple if/else version, then the Strategy refactor, then critique your own refactor (what is unnecessary or risky). This is TDD evidence and a design-pattern note for the report."

## 6. Phase 4 — commission retry used new arguments

- **Purpose:** make `creditForPayment` safe to retry and reject conflicting details.
- **What the AI produced:** a retry path that used the new call arguments instead of the stored commission row.
- **What was wrong or risky:** a retry could credit a different wallet or use a different fee from the original request. If the details differed, the service could silently do the wrong thing instead of rejecting the retry.
- **How I checked it:** added regression cases for a different `agentWalletId` and a different fee; the service now throws `ConflictException` with `Commission already exists for this payment with different details`, compares fee by Decimal value, and retries with the stored wallet/fee.
- **Commits:** `16c8508` (failing mismatch/retry tests), `157d347` (fix), `afcbbd3` (documented confirmed behavior).

## 7. Phase 5 — admin config, audit log and refund requests

- **Purpose:** implement FR-24 (admin config without redeploy), FR-25 (append-only audit) and FR-27 (refund request/read/decision only).
- **What the AI produced:** admin endpoints and repositories, `limit_rules`, `audit_logs` with an immutability trigger, `AuditService`, optional wallet audit context, and `refund_requests` with a partial unique index.
- **What was wrong or risky:** Phase 5 added several new modules and also touched wallet and data-source wiring. The wallet audit context had to stay backward-compatible, and admin changes had to roll back if the audit insert failed.
- **How I checked it:** red/green commits, real-Postgres integration tests for role enforcement, same-transaction audit rollback, immutability, immediate fee updates, refund ownership and duplicate blocking. Final counts: 152 unit, 46 integration.
- **Commits:** `b50750d` → `49cf1ae` (FR-24/FR-25), `2bd40bd` → `93948c2` (wallet audit context), `3b566f5` → `c3eb235` (FR-27), `702bbfd` (Phase 5 documentation).

## 8. Phase 5 verification — coverage, audit context, role matrix

- **Purpose:** close coverage gaps, prove audit attribution and verify the refund role matrix.
- **What the AI produced:** real branch tests for the new services, tightened top-up/commission audit assertions, a top-up integration audit-row test and a refund role/JWT test.
- **What was wrong or risky / how it was checked:**
  - Coverage was raised with real tests, not by excluding files. `jest.config.ts` has no net change from the Phase 4 base.
  - Mutation proofs: tier ordering, `23505` mapping, money formatting, audit identifier length and top-up audit argument. Each was applied, observed to fail, and restored with `git checkout`.
  - **A mutation was left in the working tree while a report said "clean":** `UserRole.CUSTOMER` was added to `@Roles` on refund approve and reject. It was found with `git status` / `git diff` and restored with `git checkout`. There is no commit hash; this was a working-tree event, so there is no repository proof of it. The check afterwards was the committed test `"prevents a customer from reading or approving/rejecting another customer request, and moves zero money on approval"`: with `CUSTOMER` added it failed with `expected 403 "Forbidden", got 200 "OK"`, and it passed again after the restore.
- **Commits:** `c33ce20`, `7829c86`, `0a59fba`, `dd49d3b`, `06b5e23`, `51b1003`, `7acc7c2`, `0e58531`, `bb70a62`.

## 9. Test-count reporting — wrong baseline of 78 unit tests

- **Purpose:** record the Phase 4 test counts accurately.
- **What the AI produced:** a progress note saying the Phase 4 baseline was "78 passing unit tests".
- **What was wrong or risky:** the real baseline was **82 unit tests**. The total collected was 88 because two untracked placeholder spec files added 6 tests and 4 failed (one file did not compile). Reporting 78 as passing was wrong.
- **How I checked it:** measured the Phase 3 HEAD `7679693`, then corrected the document; the final Phase 4 count was also corrected.
- **Commits:** `b5b3cf0` (wrong text introduced), `b374c0d` (baseline corrected to 82), `fbee945` (final Phase 4 count corrected to 122).

## 10. Fresh-database migrations

- **Purpose:** make sure a new database gets every table and index.
- **What the AI produced:** integration tests that ran against an existing schema, so a missing migration registration was not caught automatically.
- **What was wrong or risky:** the fee migration was missing from `data-source.ts` (see entry 5). Fresh-database migration runs were only verified when I ran them, not by CI.
- **How I checked it:** `schema:drop` + `migration:run` on real PostgreSQL; the migration down/up integration test; the fix commit.
- **Commits:** `d1260fd` (register the fee migration), `176d6c1` (migration down/up test).
- **Exact proof of the manual fresh-DB runs:** my own by-hand check, not committed. I ran `CREATE DATABASE paylink_fresh`, `npm run migration:run`, confirmed `\dt` showed 13 tables, then ran `DROP DATABASE`. The related fixes are `d1260fd` and `176d6c1`; the manual check itself has no commit hash.
