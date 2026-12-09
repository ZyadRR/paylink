# Student 1 report — accounts, wallet, fees and commissions

## Modules and requirements

| Module | Requirements covered | What it does |
| --- | --- | --- |
| `accounts` + `auth` | FR-1, FR-2 | Registration/login with Argon2id and JWT; customers are created as BASIC; SUPPORT/ADMIN can approve BASIC → VERIFIED. |
| `wallet` | FR-3, FR-4, FR-5 | Balance is computed from `ledger_entries`; available/held buckets; holds, release, charge, credit; simulated-card top-up; wallet history. |
| `fee` | FR-16 | Fixed, percentage-with-minimum, tiered and promotion fees, read from PostgreSQL and calculated with `decimal.js`. |
| `commission` | FR-17 | 40% of the service fee credited to the agent wallet when a payment completes; idempotent per payment. |
| `limit` | FR-24 (data) | `LimitService` stores and serves BASIC/VERIFIED limits. Student 2 enforces the limits. |
| `admin-config` | FR-24, FR-25 | ADMIN-only endpoints for fee rules, promotions and limit rules; every change is audited in the same transaction. |
| `audit` | FR-25 | Append-only `audit_logs` table and reusable `AuditService`, with a trigger that blocks `UPDATE`/`DELETE`. |
| `refund-requests` | FR-27 (request only) | A customer submits and reads refund requests; SUPPORT/ADMIN approve or reject a PENDING request. Approval only changes status and writes an audit row; it does not move money. |

FR-27's `Completed → Refunded` transition remains OPEN in the requirements and is deliberately not implemented.

## Four key design decisions

1. **Ledger instead of a balance column.** `wallets` has no editable balance. `getBalance` sums `ledger_entries` by `balance_bucket`, so every balance change is an appended entry. Amounts are `NUMERIC(12,2)` and application values are strings or `Decimal`, never JS floats.
2. **Row lock for concurrent holds.** `hold` runs in one transaction and takes `SELECT ... FOR UPDATE` on the wallet (`pessimistic_write`) before reading the balance. Two simultaneous holds that can only be covered once therefore serialize: one succeeds, the other gets `ConflictException`, and no overdraft is written.
3. **Idempotent top-up and commission.** A top-up inserts a PENDING `top_ups` row first, then credits the ledger. A retry with the same `Idempotency-Key` returns the stored result. A partial unique index on `ledger_entries(topup_id)` for `TOPUP` rows prevents a second credit. Commissions use the same pattern: a unique `commissions.payment_id`, a PENDING row, then the credit, with a unique index on `ledger_entries(commission_id)` for `COMMISSION` rows. A same-input retry uses the stored wallet/fee, not the new arguments.
4. **Immutability triggers.** `trg_ledger_entries_immutable` blocks row-level `UPDATE`/`DELETE` on `ledger_entries`; `trg_audit_logs_immutable` does the same for `audit_logs`. The append-only rule is enforced by PostgreSQL, not only by application code.

## Hard case #4 — two concurrent holds

The hard case is two simultaneous `hold` calls where the available balance covers only one. The test runs against real PostgreSQL in `backend/test/integration/wallet.integration-spec.ts`:

- `allows exactly one of two concurrent holds when only one is affordable`
- `waits for a competing transaction holding the wallet row lock`

The second test holds `SELECT ... FROM wallets ... FOR UPDATE` in a separate transaction, starts a competing `hold`, and checks `pg_stat_activity` for a session waiting on that wallet `FOR UPDATE` query. This proves the lock is actually taken; the first test proves the business result (one fulfilled, one `ConflictException`, final balance `available 20.00`, `held 80.00`, one ACTIVE hold). A ten-way hold test (`allows only five of ten concurrent holds when only five are affordable`) adds contention coverage.

## Testing summary

- **Unit/coverage:** 152 tests in 21 suites.
- **Integration:** 46 tests in 7 suites against real PostgreSQL 16.
- **Coverage:** 75.83% statements, 71.36% branches, 71.42% functions, 76.54% lines. New Phase 5 service folders: admin-config 99.45%, audit 100%, limit 100%, refund-requests 100% lines.
- TypeORM repositories are exercised by the separate integration run; their coverage is not merged into the unit report.
- Mutation checks failed as expected and were restored: 403 guard removal, audit record removal, immutability-trigger removal, stale fee cache, refund ownership/duplicate guards, tier ordering, unique-violation mapping, money formatting, audit identifier limit and the top-up audit argument.

## Known limitations

- **`TRUNCATE` is not blocked by the immutability triggers.** They are row-level `BEFORE UPDATE/DELETE` triggers. Production roles must not have `TRUNCATE` on the ledger or audit tables if truncation must also be prevented.
- **No `payments` table yet.** `refund_requests.payment_id` has no foreign key, so the API cannot verify that the payment exists, belongs to the caller, or is `COMPLETED`. Student 2 must add that check and the FK when `payments` exists.
- **The limits check belongs to Student 2.** Student 1 stores/serves `limit_rules`; it does not enforce daily or per-payment limits during payments.
- **FR-27 `Completed → Refunded` is OPEN.** Approval only sets `refund_requests.status = APPROVED` and writes an audit row. It moves zero money and does not change payment state.
