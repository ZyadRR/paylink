# Student 1 Progress — Accounts & Wallet + Fees & Commissions

## Phase 1 — Wallet ledger core (FR-5)

**Status:** complete (service + database layer only; no HTTP endpoints yet).

**Branch:** `feature/fr-05-wallet-ledger`

### Scope

Phase 1 implements the foundation for FR-5:

> Every balance change creates a ledger entry; balances are computed from the ledger.

The other account, fee and commission requirements are deliberately deferred:

- FR-1, FR-2, FR-3 and FR-4 → Phase 3 (accounts, verification, balance view, top-up).
- FR-16 and FR-17 → later phase (fees and agent commission).
- FR-24 and FR-25 → later phase (admin editing and audit log).
- FR-27 → later phase (refund request/approval).

### What was built

- Postgres migration for `users`, `wallets` and `ledger_entries`.
- TypeORM entities:
  - `User` (minimal table needed because `wallets.user_id` is a foreign key)
  - `Wallet`
  - `LedgerEntry`
- `WalletService`:
  - `createWallet(userId, currency = 'EGP')`
  - `getBalance(walletId)` → `{ available, held, total }`
  - `postEntry(...)` → appends one signed ledger entry
- Repository interfaces and TypeORM implementations:
  - `WalletRepository`
  - `LedgerRepository`
- Wallet module wired into `AppModule`; no controllers.

### Important decisions

1. **No balance column on `wallets`.**
   A balance is always `SUM(ledger_entries.amount)` for a wallet and bucket. There is no editable balance value to overwrite. This does not make ledger entries immutable at the database level; see decision 10.

2. **Signed amounts.**
   A positive amount increases a bucket; a negative amount decreases it. This lets one table represent credits and debits without changing the entry type semantics.

3. **Available and held buckets.**
   `balance_bucket` is `AVAILABLE` or `HELD`. `getBalance` returns both and their total.

4. **Exact money.**
   Postgres stores `NUMERIC(12,2)`. Application code uses `decimal.js` and strings, never JS floats. `PostLedgerEntry.amount` and `assertMoneyAmount` accept only `string | Decimal`; a JavaScript `number` is rejected. `postEntry` also rejects:
   - zero,
   - more than two decimal places,
   - non-numeric values,
   - values outside `DECIMAL(12,2)`.

   Note: Postgres `NUMERIC(12,2)` rounds a direct insert with more than two decimal places (for example `1.234` becomes `1.23`) instead of rejecting it. The application guard is what enforces the two-decimal rule; the database alone does not.

5. **Database checks.**
   The migration rejects zero amounts, unknown entry types and unknown buckets. This keeps bad data out even if a future caller forgets service validation.

6. **Atomic append.**
   `TypeOrmLedgerRepository.append` inserts a batch inside `DataSource.transaction`, so future multi-entry operations (for example a hold moving money from `AVAILABLE` to `HELD`) can be atomic.

7. **External references are nullable bigints without foreign keys yet.**
   `payment_id`, `topup_id`, `refund_request_id`, `commission_id` and `hold_id` exist because the ERD defines them. Their tables belong to later phases/modules, so no FK is added yet. Add the FKs when those tables exist.

8. **Tests do not need Postgres.**
   Service tests use in-memory repositories. Repository tests mock TypeORM. CI therefore stays database-free. The migration itself is not covered by Jest.

9. **Coverage exclusions.**
   Declarative/infrastructure files (`*.entity.ts`, `migrations/**`, `data-source.ts`, `*.tokens.ts`) are excluded from Jest coverage. The repositories and service are covered by tests.

10. **Ledger immutability is not enforced by the database yet.**
    The application exposes only `postEntry`/append, but Postgres does not block `UPDATE` or `DELETE` on `ledger_entries`. FR-5's "immutable ledger entry" wording is therefore not enforced at the database level. A trigger that raises on update/delete, or revoked privileges, is still required before claiming database-level immutability.

### Verification

Run from `backend/`:

```bash
npm run lint
npm run test:cov
npm run build
```

Result after the money-input fix and the real-database run:

- `npm run lint` — passed with no warnings.
- `npm run test:cov` — 5 suites, 35 tests passed, 99.03% lines.
- `npm run build` — passed.
- `npm run migration:run` — passed against real Postgres 16.
- `npm run migration:revert` — passed; all three tables dropped.
- `npm run migration:run` (second time) — passed.
- `npm run migration:show` — `[X] CreateWalletLedger1796515200000`.
- Bad-row inserts through `psql`:
  - `amount = 0` — rejected by `chk_ledger_entries_amount_not_zero`.
  - `amount = 1.234` — **accepted and rounded to `1.23`**; Postgres does not enforce the two-decimal rule on direct inserts.
  - `balance_bucket = 'BOGUS'` — rejected by `chk_ledger_entries_balance_bucket`.

### How to apply the migration locally

```bash
# From the repository root:
docker compose up -d db

# Then, in backend/:
# Copy the root .env.example to backend/.env and use localhost instead of db:
# DATABASE_URL=postgresql://paylink:paylink@localhost:5432/paylink
cd backend
npm run migration:run
```

### Known risks / follow-ups

- The database does not enforce ledger immutability: `UPDATE`/`DELETE` on `ledger_entries` still succeed. Add a trigger or revoke privileges before claiming FR-5 immutability at the database level.
- Postgres `NUMERIC(12,2)` silently rounds direct inserts with more than two decimal places; only the service guard rejects them.
- `getBalance` runs two `SUM` queries (available, held). A write between them could make the two numbers come from slightly different snapshots. If this matters, replace them with one grouped query later.
- `postEntry` does not enforce a non-negative available balance. Sufficient-funds checks belong to the payment/hold flow, not to the ledger primitive.
- `createWallet` checks for an existing wallet before insert. The unique constraint still protects against a race.
- The `users` table is minimal and has no registration logic yet. Phase 3 owns that.
- No audit log is written yet (FR-25 is a later phase).
- No HTTP endpoint or authentication yet.
- `npm run test:e2e` boots `AppModule`, so it now needs a running Postgres and the migration applied. CI does not run the e2e suite; the unit/coverage suite stays database-free.

### TDD commits

1. `b0d769f` — `FR-05: add failing wallet ledger tests`
   This red commit failed with `Cannot find module`: it contained only the `*.spec.ts` files, so the implementation modules they imported did not exist yet. The wallet tests therefore never reached an assertion. It is not assertion-level TDD evidence.
2. `35cef95` — `FR-05: implement wallet ledger core`
3. `f55321b` — `FR-05: clean up and document wallet ledger phase`
4. `6dbe88d` — `FR-05: add failing tests for numeric money input`
   This red commit fails on assertions: `assertMoneyAmount(10)` does not throw, and `postEntry` resolves with `"10.00"` instead of rejecting.
5. `d60a24c` — `FR-05: accept only string or Decimal money amounts`

### Phase 2 candidates

- Top-up and hold operations using ledger entries (FR-4 and the hold part of the payment flow).
- A grouped balance query if the two-query approach becomes a problem.
- Balance/history read model for FR-3.
- Then fees/commission, limits, audit and refunds.
