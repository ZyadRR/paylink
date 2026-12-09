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
- ~~`getBalance` runs two `SUM` queries (available, held).~~ **Resolved in Phase 2:** `getBalance` now reads both buckets from one `GROUP BY balance_bucket` query.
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

### Phase 2 candidates (superseded by Phase 2 below)

- Top-up and hold operations using ledger entries (FR-4 and the hold part of the payment flow).
- A grouped balance query if the two-query approach becomes a problem.
- Balance/history read model for FR-3.
- Then fees/commission, limits, audit and refunds.

---

## Phase 2 — Wallet holds, release, charge and credit (FR-5)

**Status:** complete (service + database layer; still no HTTP endpoints).

**Branch:** `feature/fr-05-wallet-holds`

### Scope

Phase 2 turns the append-only ledger into a usable wallet:

- `hold` reserves money: `AVAILABLE` goes down by X and `HELD` goes up by X.
- `release` returns reserved money to `AVAILABLE`.
- `charge` consumes reserved money (it leaves `HELD`, no money returns to `AVAILABLE`).
- `credit` adds money to `AVAILABLE` for a top-up, commission or fee income.
- Balance reads are consistent (one grouped query).
- The database now enforces ledger immutability with a trigger.

It deliberately does not implement the payment/top-up/refund tables or any controller. Those belong to later phases. Phase 1 code was not changed except `getBalance`, which now uses the grouped query.

### Final `WalletService` interface (for Student 2)

```ts
export interface WalletBalance {
  available: string; // "0.00"
  held: string;      // "0.00"
  total: string;     // available + held
}

export interface CreditReference {
  entryType:
    | LedgerEntryType.TOPUP
    | LedgerEntryType.COMMISSION
    | LedgerEntryType.FEE_INCOME;
  topupId?: string | null;
  commissionId?: string | null;
  paymentId?: string | null;
}

export interface PostLedgerEntry {
  walletId: string;
  entryType: LedgerEntryType;
  balanceBucket: BalanceBucket;
  amount: string | Decimal; // JS number is rejected
  paymentId?: string | null;
  topupId?: string | null;
  refundRequestId?: string | null;
  commissionId?: string | null;
  holdId?: string | null;
}

class WalletService {
  createWallet(userId: string, currency = 'EGP'): Promise<Wallet>;
  getBalance(walletId: string): Promise<WalletBalance>;

  hold(
    walletId: string,
    amount: string | Decimal,
    paymentId?: string | null,
  ): Promise<Hold>;

  release(holdId: string): Promise<Hold>;
  charge(holdId: string): Promise<Hold>;

  credit(
    walletId: string,
    amount: string | Decimal,
    ref: CreditReference,
  ): Promise<LedgerEntry>;

  postEntry(input: PostLedgerEntry): Promise<LedgerEntry>;
}
```

**Errors to expect from Student 2 call sites (exception class and exact message):**

| Method | Exception | Condition / message |
| --- | --- | --- |
| `createWallet` | `BadRequestException` | Blank user ID: `userId is required`. |
| `createWallet` | `BadRequestException` | Currency is not a three-letter code: `currency must be a three-letter code such as EGP`. |
| `createWallet` | `ConflictException` | User already has a wallet: `User already has a wallet`. |
| `getBalance` | `NotFoundException` | Unknown wallet ID: `Wallet not found`. |
| `hold` | `NotFoundException` | Unknown wallet ID: `Wallet not found`. |
| `hold` | `ConflictException` | Available balance is too small: `Insufficient available balance`. No hold or ledger rows are committed. |
| `release` | `NotFoundException` | Unknown hold ID: `Hold not found`. |
| `release` | `NotFoundException` | Hold refers to a missing wallet: `Wallet not found`. |
| `release` | `ConflictException` | Hold is already released: `Hold is RELEASED and cannot be changed again`. |
| `release` | `ConflictException` | Hold is already charged: `Hold is CHARGED and cannot be changed again`. |
| `charge` | `NotFoundException` | Unknown hold ID: `Hold not found`. |
| `charge` | `NotFoundException` | Hold refers to a missing wallet: `Wallet not found`. |
| `charge` | `ConflictException` | Hold is already released: `Hold is RELEASED and cannot be changed again`. |
| `charge` | `ConflictException` | Hold is already charged: `Hold is CHARGED and cannot be changed again`. |
| `credit` | `NotFoundException` | Unknown wallet ID: `Wallet not found`. |
| `credit` | `BadRequestException` | Unsupported `ref.entryType`: `Credit entry type must be TOPUP, COMMISSION or FEE_INCOME`. |
| `credit` | `Error` | Repository unexpectedly saves no entry: `Ledger append returned no entry`. |
| `postEntry` | `NotFoundException` | Unknown wallet ID: `Wallet not found`. |
| `postEntry` | `Error` | Repository unexpectedly saves no entry: `Ledger append returned no entry`. |
| `hold`, `credit`, `postEntry` | `BadRequestException` | JavaScript `number`: `Money amount must be a string or Decimal`. Pass a string or `Decimal`. |
| `hold`, `credit`, `postEntry` | `BadRequestException` | Zero amount: `Money amount must not be zero`. |
| `hold`, `credit` | `BadRequestException` | Negative amount: `Amount must be greater than zero`. `postEntry` intentionally permits negative signed debit entries. |
| `hold`, `credit`, `postEntry` | `BadRequestException` | Invalid numeric string: `Money amount must be a valid number`. |
| `hold`, `credit`, `postEntry` | `BadRequestException` | Non-finite amount: `Money amount must be finite`. |
| `hold`, `credit`, `postEntry` | `BadRequestException` | More than two decimal places: `Money amount must have at most 2 decimal places`. |
| `hold`, `credit`, `postEntry` | `BadRequestException` | Absolute amount is at least 10,000,000,000: `Money amount is too large`. |

`Hold` is `{ holdId, walletId, paymentId, amount, status, createdAt, updatedAt }`; `status` is the `HoldStatus` enum (`ACTIVE`, `RELEASED`, `CHARGED`). `amount` and the balance fields are decimal strings with two places.

### Important decisions

1. **Second `release`/`charge` call is rejected, not replayed.**
   `release`/`charge` lock the hold row and only proceed when `status === ACTIVE`. A second call throws `ConflictException` and writes no ledger entry. Rationale: a hold must produce exactly one outcome; silently returning the existing hold would hide a double-processing bug, and treating a retry as success would blur the difference between "already done" and "just done". If a later HTTP layer needs retry-safe idempotency, implement it with an idempotency key at that layer (Nest's idempotency support), not by making the state transition succeed twice. The integration test asserts the ledger entry count does not change after the rejected second call.

2. **All money-moving methods are one transaction.**
   `hold`, `release`, `charge` and `credit` each wrap their reads and writes in one `DataSource.transaction`. A failure throws before commit, so a rejected hold leaves no hold row and no ledger rows.

3. **Concurrency is handled by a wallet row lock.**
   The hard case is two simultaneous `hold`s where the balance covers only one. Each transaction runs `SELECT ... FOR UPDATE` on the wallet (`setLock('pessimistic_write')`) before reading the grouped balance. The second transaction blocks until the first commits, then sees the reduced balance and throws `ConflictException`. Exactly one hold and two ledger entries survive. This is verified against real Postgres, not in-memory fakes.

4. **Lock order is wallet → hold.**
   `release` and `charge` read the hold once to learn its wallet, lock the wallet, then lock the hold (`FOR UPDATE`) and re-check its status. Always taking the wallet lock first prevents a hold-vs-release deadlock.

5. **`hold` writes two ledger rows.**
   One `HOLD` row on `AVAILABLE` with `-X` and one on `HELD` with `+X`, both carrying the new `hold_id` and `payment_id`. `release` writes `-X` to `HELD` and `+X` to `AVAILABLE`; `charge` writes only `-X` to `HELD`. The hold row is the state machine; the ledger stays the balance source of truth.

6. **`getBalance` is one grouped query.**
   `LedgerRepository.balances(walletId)` runs:

   ```sql
   SELECT balance_bucket, COALESCE(SUM(amount), 0)
   FROM ledger_entries
   WHERE wallet_id = $1
   GROUP BY balance_bucket
   ```

   Both buckets therefore come from one snapshot. `sum` is kept for compatibility but `getBalance` no longer calls it.

7. **Database-level immutability.**
   A new migration creates `prevent_ledger_entry_mutation()` and trigger `trg_ledger_entries_immutable` on `ledger_entries` for `BEFORE UPDATE OR DELETE FOR EACH ROW`. Both operations raise `ledger_entries is append-only: UPDATE/DELETE is not allowed`. The Phase 1 migration file was not edited.

8. **`holds` table.**
   `hold_id BIGSERIAL` PK, `wallet_id BIGINT NOT NULL` FK → `wallets(wallet_id) ON DELETE RESTRICT`, nullable `payment_id BIGINT`, `amount NUMERIC(12,2)` with `CHECK (amount > 0)`, `status VARCHAR(16)` with `CHECK (status IN ('ACTIVE','RELEASED','CHARGED'))`, `created_at`, `updated_at`, plus `idx_holds_wallet_status (wallet_id, status)`.

9. **Money input stays `string | Decimal`.**
   The Phase 1 guard is reused, so `number` is rejected at runtime and amounts are normalised to two decimal places before they reach Postgres.

10. **Test cleanup uses `TRUNCATE`, not `DELETE`.**
    The immutability trigger is a row-level `BEFORE DELETE` trigger; `TRUNCATE` is a table-level operation and does not fire row triggers. Each integration test starts with:

    ```sql
    TRUNCATE TABLE "ledger_entries", "holds", "wallets", "users"
    RESTART IDENTITY CASCADE
    ```

    `CASCADE` is required because `ledger_entries` and `holds` reference `wallets`; `RESTART IDENTITY` resets the bigserial columns. A dedicated test proves `UPDATE` and `DELETE` are blocked while the same `TRUNCATE` succeeds.

### Known limitations

- The row-level immutability trigger does **not** block `TRUNCATE`. Production database roles must not have `TRUNCATE` permission on `ledger_entries` if truncation must also be prevented. Integration-test cleanup intentionally uses `TRUNCATE`.

### Verification (real Postgres 16)

Run from `backend/` with `DATABASE_URL=postgresql://paylink:paylink@localhost:5432/paylink`:

```bash
npm run lint
npm run test:cov        # unit/coverage only; no database required
npm run test:integration
npm run build
```

Results:

- `npm run lint` — passed with no warnings.
- `npm run test:cov` — 5 suites, 54 tests passed; 96.39% statements, 86.06% branches, 100% functions, 96.19% lines. `typeorm-wallet-transaction.runner.ts` is intentionally excluded from unit coverage with a comment in `jest.config.ts`: its PostgreSQL transaction/row-lock behavior is exercised by `test:integration`, whose coverage is a separate Jest run and is not merged.
- `npm run test:integration` — 2 suites, 11 tests passed against real Postgres.
- `npm run build` — passed.
- Migration cycle — `run`, `undoLastMigration`, `run` again; `holds` and `trg_ledger_entries_immutable` disappear on down and return on up.
- Trigger behaviour — `UPDATE "ledger_entries"` and `DELETE FROM "ledger_entries"` both fail with an `append-only` error; `TRUNCATE` succeeds (see Known limitations).
- Deterministic wallet-lock check — a real Postgres transaction holds `wallets.wallet_id FOR UPDATE`; a competing `hold()` is verified in `pg_stat_activity` waiting on its own `SELECT ... FROM wallets ... FOR UPDATE` after 300 ms. Releasing the first transaction allows the hold to finish and yields `available 90.00`, `held 10.00`.
- Two concurrent holds of 80.00 against 100.00 produce exactly one fulfilled and one `ConflictException`; final balance is `available 20.00`, `held 80.00`.
- Ten concurrent holds of 10.00 against 50.00 produce exactly five successes/five conflicts, five ACTIVE holds and no overdraft.
- Two releases of the same hold are synchronized behind a real wallet-row lock: exactly one succeeds, the other gets `ConflictException`, and exactly two `RELEASE` rows (one pair) are written.
- Regression experiments — removing the wallet `FOR UPDATE` made the wallet-lock test fail because no wait on the wallet query occurred (even though the hold insert FK waited). Using the pre-lock hold snapshot in `release()` instead of `lockHold()` made both releases succeed; the test also asserts the ledger contains only one release pair. Both temporary changes were restored; the tests pass with current code.
- Number-input regression test — temporarily coercing numbers to strings made the new `hold()` and `credit()` tests fail; the change was restored and the tests pass.

### Exact change Student 4 must make to `ci.yml`

Add a Postgres service container and point `DATABASE_URL` at it. In `.github/workflows/ci.yml`, under `jobs.build-test`, add `services` and job-level `env` so the existing `defaults.run.working-directory: backend` still applies:

```yaml
jobs:
  build-test:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: backend
    services:
      postgres:
        image: postgres:16
        env:
          POSTGRES_USER: paylink
          POSTGRES_PASSWORD: paylink
          POSTGRES_DB: paylink
        ports:
          - 5432:5432
        options: >-
          --health-cmd "pg_isready -U paylink -d paylink"
          --health-interval 5s
          --health-timeout 5s
          --health-retries 10
    env:
      DATABASE_URL: postgresql://paylink:paylink@localhost:5432/paylink
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: npm
          cache-dependency-path: backend/package-lock.json
      - run: npm ci
      - run: npm run lint
      - run: npm run test:cov
      - run: npm run test:integration
      - run: npm run build
      - run: docker build -t paylink-backend .
```

Notes for Student 4:

- `npm run test:integration` already exists in `backend/package.json` and runs `jest --config ./test/integration/jest-integration.json --runInBand`.
- The integration suite runs migrations itself in `beforeAll`; no separate `migration:run` CI step is needed.
- The service is reachable at `localhost:5432` because the job is not itself a container job and the port is mapped.
- `npm run test:cov` remains database-free; the shared `DATABASE_URL` environment variable does not affect it.

### Phase 2 TDD commits

1. `922de73` — `FR-05: add failing tests and stubs for wallet holds`
   Red because of assertions, not module resolution: empty service methods, a stubbed transaction runner and a placeholder `balances` made the new unit tests fail (16 failures) and the real-Postgres integration tests fail (8 failures) while the project still compiled.
2. `2290b87` — `FR-05: implement wallet holds, release, charge and credit`
   Green unit and integration suites.
3. `3fa94d1` — `FR-05: document wallet holds interface and CI integration setup` (initial Student 2 interface and Student 4 CI instructions).
4. `9be1843` — `test: harden wallet concurrency and amount coverage` (deterministic real-Postgres wallet-lock and concurrent-release tests, ten-way hold contention, plus direct number-input tests for `hold` and `credit`).
5. Follow-up cleanup — document exact exception messages and the `TRUNCATE` limitation; exclude the PostgreSQL-only transaction runner from the unit coverage denominator with an explanatory Jest config comment.

### Remaining follow-ups after Phase 2

- At Phase 2 completion there were no HTTP endpoints. Phase 3 now adds registration/login, verification, wallet balance/history and simulated top-up endpoints; payment/hold endpoints remain later work.
- `sum` is retained on `LedgerRepository` but is no longer used by `getBalance`; remove it in a later cleanup if nothing else needs it.
- `payment_id`, `refund_request_id`, `commission_id` and `hold_id` still have no foreign keys because those tables do not exist yet. Phase 3 adds the top-up FK.
- Fees, limits, audit log, refunds and Payments remain out of the Phase 3 scope.

---

## Phase 3 — Accounts, authentication, wallet reads and top-ups (FR-1 to FR-4)

**Status:** implementation and real-Postgres integration tests complete.

**Branch:** `feature/fr-01-accounts-topup`

### Confirmed decisions

- Passwords are hashed with Argon2id and never returned in API responses.
- JWT access tokens last one hour; `JWT_SECRET` is required from the environment. `backend/.env.example` contains placeholders only.
- Registration requires `fullName`, `email`, `phone` and `password`, always assigns `CUSTOMER`, and creates the EGP wallet. Email is trimmed/lowercased; duplicate registration returns `ConflictException`.
- SUPPORT or ADMIN can approve BASIC → VERIFIED. Repeating approval is idempotent. Only `verification_level` changes here; daily-limit values/rules are owned by Student 2.
- Top-ups use `SIMULATED_CARD`. A `PENDING` `top_ups` row is created, `WalletService.credit` writes the ledger row with the matching `topup_id`, then the row becomes `SUCCEEDED`; a credit error marks it `FAILED`. The ledger’s `topup_id` has a foreign key to `top_ups`.
- The current `WalletService.credit` owns its transaction, so the top-up status row and credit are not one shared transaction. A process interruption can leave a `PENDING` row; reconciliation/retry behavior is not added in this phase.

### REST endpoints

| Method | Path | Access | Behavior |
| --- | --- | --- | --- |
| `POST` | `/auth/register` | Public | Creates BASIC CUSTOMER + EGP wallet; response includes a sanitized `user` and wallet ID/currency. |
| `POST` | `/auth/login` | Public | Verifies Argon2id password and returns a one-hour JWT. Invalid credentials return the same unauthorized error. |
| `PATCH` | `/accounts/:userId/verification` | SUPPORT or ADMIN | Accepts `{ "verificationLevel": "VERIFIED" }`; no limit values are stored here. |
| `GET` | `/wallets/me/balance` | Bearer JWT | Returns available, held and total for the authenticated subject’s wallet only. |
| `GET` | `/wallets/me/transactions` | Bearer JWT | Returns that wallet’s chronological ledger entries only. |
| `POST` | `/wallets/me/top-ups` | Bearer JWT | Accepts string `amount` and `method: "SIMULATED_CARD"`; credits through `WalletService.credit`. |

DTOs use `class-validator`; global validation rejects unexpected fields. Swagger/OpenAPI is served at `/docs` and documents bearer authentication.

### Reusable authentication imports for Students 2, 3 and 4

The reusable auth API is exported from `src/auth/index.ts`. From a sibling `src/<module>/` file, import:

```ts
import { UseGuards } from '@nestjs/common';
import {
  CurrentUser,
  JwtAuthGuard,
  Roles,
  RolesGuard,
  UserRole,
  type AuthenticatedUser,
} from '../auth';
```

For any authenticated endpoint:

```ts
@UseGuards(JwtAuthGuard)
handler(@CurrentUser() user: AuthenticatedUser) { /* user.userId, user.role */ }
```

For a role-restricted endpoint:

```ts
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.SUPPORT, UserRole.ADMIN)
```

Use the relative import appropriate to the file location if it is not directly under `src/<module>/`. Registration always creates CUSTOMER; no client-supplied role is trusted. The reusable `UserRole` values are `CUSTOMER`, `AGENT`, `SUPPORT`, and `ADMIN`.

### Top-up schema and migration

A new migration `1796688000000-CreateTopUps.ts` creates `top_ups` with `topup_id`, `wallet_id`, decimal `amount`, `method`, `status`, and timestamps, plus checks/FKs/indexes. It adds `fk_ledger_entries_topup_id` to the existing nullable `ledger_entries.topup_id`. The Phase 1 and Phase 2 migration files were not edited.

### Additional decisions

- Registration rejects a client-supplied `role` with HTTP 400. This is stricter than simply ignoring it: `RegisterDto` has no `role` field and global validation uses `forbidNonWhitelisted`, so privilege escalation is visibly rejected. The service always assigns `CUSTOMER`.
- JWT lifetime defaults to one hour and is configurable with `JWT_EXPIRES_IN` (for example `2h`). `JWT_SECRET` is still mandatory. `backend/.env.example` lists both JWT variables.
- Top-up idempotency is recovery-only because `WalletService.credit` starts its own transaction and cannot join an outer transaction without a Phase 1/2 change. A new migration adds `top_ups.user_id`, nullable `top_ups.idempotency_key`, a partial unique index on `(user_id, idempotency_key)`, and a partial unique index on `ledger_entries(topup_id)` where `topup_id IS NOT NULL AND entry_type = 'TOPUP'`. A retry with the same key returns the stored result. A crash after credit leaves PENDING with a ledger credit; the retry detects that credit, marks the top-up SUCCEEDED and does not credit again. Concurrent same-key requests are serialized by the unique index and converge on one top-up/credit.

### Staff-user seeding

Use the seed script to create SUPPORT, AGENT or ADMIN users; public registration never creates them.

```bash
cd backend
DATABASE_URL=postgresql://paylink:paylink@localhost:5432/paylink \
SEED_USER_NAME='Support User' \
SEED_USER_EMAIL='support@example.com' \
SEED_USER_PHONE='01099999999' \
SEED_USER_PASSWORD='a-long-random-password' \
SEED_USER_ROLE=SUPPORT \
npm run seed:user
```

`SEED_USER_ROLE` accepts only `SUPPORT`, `AGENT` or `ADMIN`. AGENT also gets an EGP wallet. The script refuses to overwrite an existing email, uses Argon2id, and prints only the created user ID/role and whether a wallet was created — never the password or hash.

### Known limitations

- Top-up is simulated-card only; the agent-assisted alternative in FR-4 is not implemented.
- The requirements acceptance criterion for FR-2 mentions a 30,000 EGP verified daily limit. Per the agreed scope, this implementation stores only VERIFIED; Student 2 owns limit enforcement/configuration.
- No fees, payment lifecycle/Payments, limits, refunds, audit log, biller integrations or notifications were started.
- **For Student 4:** `JwtAuthGuard` does not check `accountStatus`. A blocked user's JWT remains valid until it expires. FR-21 must add that check.

### Phase 3 TDD and verification

- `991bd19` — red integration tests and required dependencies. Red output was assertion-level: five expected HTTP statuses failed against the pre-Phase-3 app; there were zero `Cannot find module` failures.
- `9ab4e9f` — green implementation, service/guard tests, new top-up migration and real-Postgres integration coverage.
- `6a4eebe` — red top-up idempotency/recovery and JWT-expiry integration tests; assertions failed on duplicate credits, crash recovery and concurrent requests.
- `663669a` — green top-up hardening, configurable JWT lifetime, verification endpoint tests, expired/tampered token tests and staff-user seed script.
- `npm run lint` — passed with no warnings.
- `npm run test:cov` — 10 suites and 82 tests passed; 96.51% statements, 83.85% branches, 100% functions, 96.28% lines.
- The unit coverage config excludes controllers, DTOs, decorator barrels, enum declarations and the PostgreSQL-only transaction runner with comments: HTTP behavior is tested in the separate integration suite, while enums/metadata have no domain behavior to measure. Integration coverage is not merged into the unit report.
- `npm run test:integration` — 3 suites and 22 tests passed against real Postgres, including register → login → top-up → balance/history, authorization isolation, role-gated verification, ADMIN/BASIC/unknown/repeated verification PATCH, expired/tampered JWTs, same-key retry, crash recovery and concurrent same-key top-ups.
- `npm run build` — passed.
- `npm run migration:show` — includes `CreateWalletLedger1796515200000`, `CreateWalletHolds1796601600000`, `CreateTopUps1796688000000` and `HardenTopUps1796774400000`.

---

## Phase 4 — Fees, promotions and agent commission (FR-16, FR-17)

**Status:** implementation, Strategy refactor and real-Postgres integration tests complete.

**Branch:** `feature/fr-16-fees-commission` (created from Phase 3 HEAD `7679693`). No Phase 4 work was committed to `feature/fr-01-accounts-topup`. The untracked `docs/PayLink_Requirements_Humanized.md` was read for FR-16, FR-17, Sections 6 and 7, and was never committed.

### Scope

- `FeeService.calculate(serviceType, amount, date)` — fixed, percentage-with-minimum, tiered and promotion strategies.
- `CommissionService.creditForPayment(paymentId, agentWalletId, fee)` — 40% of the **service fee**, credited through `WalletService.credit` with entry type `COMMISSION` when payment completes.
- New migration `1796889600000-CreateFeeRulesAndCommissions.ts`: `fee_rules`, `fee_rule_tiers`, `promotions`, `commissions`, seeded rules/tiers, a UNIQUE constraint on `commissions.payment_id`, a FK from `ledger_entries.commission_id` to `commissions`, and a partial unique index on `ledger_entries(commission_id)` where the entry type is `COMMISSION`.
- `COMMISSION_RATE` added to `backend/.env.example`.

Not implemented (deliberately out of scope): limits, admin editing endpoints, audit log, refunds, payments endpoints, biller integrations.

### Interface for Student 2

```ts
// src/fee/fee.service.ts — async because the rules live in the database (FR-24)
interface FeeCalculation {
  serviceType: ServiceType; // ELECTRICITY | WATER | MOBILE_TOPUP | INTERNET
  fee: string;              // "2.50", always two decimals
  promotion: boolean;       // true when a promotion supplied the fee
}

class FeeService {
  calculate(
    serviceType: ServiceType,
    amount: string | Decimal,   // JS number is rejected
    date: Date,                 // promotion window check uses this date
  ): Promise<FeeCalculation>;
}

// src/commission/commission.service.ts
interface CommissionRecord {
  commissionId: string;
  paymentId: string;       // bigint ID as a string, e.g. "42"
  agentWalletId: string;   // bigint ID as a string
  feeAmount: string;
  amount: string;          // the commission credited
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
}

class CommissionService {
  // Call this only when the payment COMPLETES. Returns null for a zero fee.
  creditForPayment(
    paymentId: string,
    agentWalletId: string,
    fee: string | Decimal,  // the SERVICE FEE, never the bill amount
  ): Promise<CommissionRecord | null>;
}
```

`WalletModule` and `FeeModule` are imported by `ApiModule`, so both services can be injected from Nest. `FeeService` is exported by `FeeModule`; `CommissionService` by `CommissionModule`. To use them from a sibling module, add `FeeModule`/`CommissionModule` to that module's `imports`.

**Errors to expect at the call sites (exact class and message):**

| Method | Exception | Condition / message |
| --- | --- | --- |
| `FeeService.calculate` | `BadRequestException` | JavaScript `number`: `Money amount must be a string or Decimal`. |
| `FeeService.calculate` | `BadRequestException` | Invalid string: `Money amount must be a valid number`. |
| `FeeService.calculate` | `BadRequestException` | Non-finite: `Money amount must be finite`. |
| `FeeService.calculate` | `BadRequestException` | Zero: `Money amount must not be zero`. |
| `FeeService.calculate` | `BadRequestException` | Negative: `Amount must be greater than zero`. |
| `FeeService.calculate` | `BadRequestException` | More than two decimals: `Money amount must have at most 2 decimal places`. |
| `FeeService.calculate` | `BadRequestException` | Absolute amount ≥ 10,000,000,000: `Money amount is too large`. |
| `FeeService.calculate` | `NotFoundException` | No active rule: `No active fee rule for <SERVICE>`. |
| `FeeService.calculate` | `NotFoundException` | Missing tier: `No fee tier for <SERVICE>`. |
| `FeeService.calculate` | `NotFoundException` | Incomplete rule: `Fee rule for <SERVICE> is missing <field>`; unsupported kind: `Unsupported fee strategy for <SERVICE>`. |
| `CommissionService.creditForPayment` | `BadRequestException` | JavaScript `number`: `Money amount must be a string or Decimal`. |
| `CommissionService.creditForPayment` | `BadRequestException` | Invalid/non-finite/>2 decimals: same messages as above. |
| `CommissionService.creditForPayment` | `BadRequestException` | Negative fee: `Fee must not be negative`. |
| `CommissionService.creditForPayment` | `ConflictException` | Same `paymentId` but different normalized `agentWalletId` or `feeAmount`: `Commission already exists for this payment with different details`. |
| `CommissionService` constructor | `Error` | Bad config: `COMMISSION_RATE must be a decimal fraction` or `COMMISSION_RATE must be between 0 and 1`. |
| `CommissionService.creditForPayment` | `NotFoundException` | Unknown agent wallet (propagated from `WalletService.credit`): `Wallet not found`. |
| `CommissionService.creditForPayment` | original error | Credit failed and no ledger row was found: the error is rethrown after the commission is marked `FAILED`. |

A duplicate `payment_id` insert is treated as a retry signal (unique constraint) and the service converges on the existing commission without paying twice.

**Final retry / mismatch behavior (confirmed):**
- If a commission row exists for `paymentId` and the normalized `agentWalletId` or normalized `feeAmount` differs from the stored row, throw `ConflictException` with message `Commission already exists for this payment with different details`. Fee comparison is by Decimal value after normalization (`"2.5"` and `"2.50"` are the same), not string equality.
- Same-input retry: `COMPLETED` (or a PENDING row whose COMMISSION ledger entry already exists) returns the stored completed record and never credits again.
- Same-input retry of `FAILED` or `PENDING`-without-credit uses the **stored** `agentWalletId` and stored `feeAmount`/amount (never the new arguments). It attempts the credit once. If that credit fails again, the row is left `FAILED`, the original error is rethrown, and there is no loop or retry counter.
- A zero-fee call for an existing row follows the same mismatch check; it returns the existing completed row (or `null` for a non-completed zero-fee case) without creating/crediting.

### Recorded assumptions

These were PROPOSED or unspecified in the requirements document; they are assumptions, not team decisions:

1. **Rounding:** half-up to two decimal places, in one named function `roundMoneyHalfUpToCents` in `src/fee/domain/rounding.ts`, used by both fee and commission calculations. Requirements Section 7 marks the rounding mode PROPOSED. Decimal.js `ROUND_HALF_UP` is explicit at the call site; no JS float is used.
2. **Promotion window and timezone:** promotion `start_date` and `end_date` are compared in UTC (`timestamptz` values). The start and end are **inclusive**, and "end of promotion day" means the configured end timestamp is included (example: `2026-06-30T23:59:59Z` is still active; `2026-07-01T00:00:00Z` is not). Cairo is UTC+2, so Student 2 must pass the payment time as a JavaScript `Date` in UTC/instant form (not local Cairo clock text) and must choose an end timestamp that covers the intended Cairo business day. This is an assumption because the brief does not define timezone/day boundary.
3. **Payment link:** there is no `payments` table in Phases 1–3. The `creditForPayment` call is taken as Student 2's completion signal, and `payment_id` is a `BIGINT` with a UNIQUE constraint and no FK yet (same approach as Phase 1's deferred FKs). Student 2 must not call it for non-completed payments.
4. **Seeded promotion:** one historical, inactive WATER promotion is seeded so default fees never change. Tests insert their own active windows.
5. **Commission rate:** `COMMISSION_RATE` is a decimal fraction (`0.40` = 40%) and defaults to `0.40` when unset. Values outside 0–1 are rejected.
6. **IDs:** payment and wallet IDs are bigint values passed as decimal strings, not arbitrary text.

### Important decisions

1. **Rules live in the database.** `FeeService` has no hardcoded fees or tiers; it reads `fee_rules`, `fee_rule_tiers` and `promotions` through `FeeRulesRepository`. FR-24 is respected even though admin editing endpoints are out of scope.
2. **Strategy refactor.** The first green version used `if/else` branches inside `FeeService`. It was then refactored into `FixedFeeStrategy`, `PercentageMinimumFeeStrategy`, `TieredFeeStrategy`, `ZeroFeeStrategy` and a `createFeeStrategy` factory. All tests stayed unchanged and green across the refactor.
3. **Commission recovery is the Phase 3 top-up pattern.** A `PENDING` commission row is inserted first (UNIQUE on `payment_id`). The wallet credit happens next. If the status update is lost, a retry finds the `COMMISSION` ledger row by `commission_id` and marks the record `COMPLETED` without crediting again. If the credit fails with no ledger row, the commission becomes `FAILED` and the original error is rethrown. A concurrent insert that hits the unique constraint converges on the winner.
4. **Zero fee = no work.** `creditForPayment` returns `null` before writing a commission row or a ledger entry, so `WalletService.credit` never sees a zero amount.
5. **Ledger guard.** A partial unique index prevents two `COMMISSION` ledger rows for the same commission, and a FK ties `ledger_entries.commission_id` to `commissions`.

### Simple version before the Strategy refactor

```ts
if (rule.strategy === 'FIXED') {
  fee = this.required(rule.fixedAmount, 'fixedAmount', serviceType);
} else if (rule.strategy === 'PERCENTAGE_MINIMUM') {
  fee = roundMoneyHalfUpToCents(value.times(percentage));
  if (fee.lessThan(minimum)) fee = minimum;
} else if (rule.strategy === 'TIERED') {
  const tier = tiers.find((t) => t.upToAmount === null || !value.greaterThan(t.upToAmount));
  fee = roundMoneyHalfUpToCents(new Decimal(tier.feeAmount));
}
```

After the refactor, `FeeService` only validates money, asks for a promotion, loads the rule (and tiers only for a tiered rule), asks `createFeeStrategy` for a strategy and calls `strategy.calculate(value)`.

**Critique of my own refactor:**

- Better: each rule kind now lives in its own class with its own rounding and boundary logic; `FeeService` no longer knows how a percentage or tier works; adding a new rule kind means adding one class and one factory case.
- Weaker: the factory still branches on `strategy`, so this is not a runtime plugin system and is not fully Open/Closed. Six small files replace one medium file, and the strategies receive `serviceType` only to build error messages. `FeeService` still decides to load tiers for the tiered rule, so data loading is not fully encapsulated. `ZeroFeeStrategy` ignores its amount argument.
- Verdict: the separation is worth keeping for clarity and testing, but I would not call it a pluggable rule engine. If more rule kinds arrive, a DB-driven strategy registry would be the next step.

### TDD commits

1. `a204b3a` — `test: add failing fee and commission tests with compiling stubs`. Red on **assertions**, not module resolution: 34 unit tests failed (`0.00` returned instead of `2.50`, promotion `false` instead of `true`, commission `null` instead of `1.00`) and 4 integration tests failed (`Expected: "2.50" / Received: "0.00"`, `Expected: "1.00" / Received: undefined`, `Expected length: 1 / Received length: 0`). The integration suite ran against a fresh database with no fee tables; rule data came from in-memory fakes. The two untracked placeholder spec files from the previous session were deleted, not reused — they asserted against local stubs and never called a real service.
2. `764b411` — `feat: implement fee rules, commission and database schema`. Green with the simple if/else version: 117 unit and 31 integration tests passed.
3. `c915940` — `refactor: replace fee if/else branches with strategies`. Tests unchanged and still green.
4. `176d6c1` — `test: clean commission references before the migration down/up cycle`. The migration up/down integration test now clears ledger references to commissions before undoing migrations; otherwise a re-run can hit the new FK.

### Verification (real output, from `backend/`)

- `npm run lint` — passed, no warnings.
- `npm run test:cov` — **14 suites, 117 tests passed**; 84.8% statements, 72.66% branches, 87.05% functions, 84.92% lines. The TypeORM fee/commission repositories have 0% unit coverage because their PostgreSQL behavior is exercised by `test:integration`, whose coverage is a separate Jest run and is not merged.
- `npm run test:integration` — **4 suites, 31 tests passed** against real Postgres, run twice successfully. Includes seeded database rules, active promotion rows, commission credit, retry idempotency, the UNIQUE constraint on `payment_id`, lost-status crash recovery, and the migration down/up cycle.
- `npm run build` — passed.
- Baseline before Phase 4 (Phase 3 HEAD `7679693`, measured): **82 unit / 22 integration**. The two untracked placeholder spec files brought the total collected to 88 with 4 failing (only the 6-test fee file compiled; the commission file failed to compile), which was misreported earlier as 78 passing — the correct count is 82. Phase 4 ends at **122 unit / 32 integration** (above 82 / 22; +1 integration test added for the real-repo promotion boundary, +5 unit tests for commission mismatch/retry cases).

### Known limitations

- No `payments` table and no payment-status check: Student 2 must call `creditForPayment` only for completed payments.
- Downgrading the Phase 4 migration while commission ledger rows exist requires clearing those references first; the integration test does this explicitly.
- Only one promotion can apply at a time (the first active row in date order wins); promotion editing/admin endpoints are out of scope.
- `JwtAuthGuard` still does not check `accountStatus` (carried over from Phase 3, owned by Student 4).

---

## Phase 5 — Admin configuration without redeploy, audit logging and refund requests (FR-24, FR-25, FR-27)

**Status:** complete (Parts A, B, optional `WalletService` audit context, and Part C refund requests implemented and verified against real Postgres 16).

**Branch:** `feature/fr-24-admin-config-audit` (merged Phase 4 bug-fix `d1260fd` from `feature/fr-16-fees-commission` first). `docs/PayLink_Requirements_Humanized.md` remains untracked and uncommitted.

### Scope

- **Part A (FR-24 — config without redeploy):**
  - Migration `1796976000000-CreateLimitsAndAudit.ts` creates `limit_rules` seeded with `BASIC` (`5000.00` daily, `5.00`–`10000.00` per payment) and `VERIFIED` (`30000.00` daily, `5.00`–`10000.00` per payment).
  - `LimitModule` / `LimitService.getLimits(verificationLevel)` and `listLimits()` for Student 2.
  - `AdminConfigModule` (`ADMIN`-only via `JwtAuthGuard` + `RolesGuard` + `@Roles(UserRole.ADMIN)`) to list/update fee rules (including atomic tier replacement), create/list/update/deactivate promotions, and list/update limit rules.
  - `FeeService` reads directly from PostgreSQL without an in-memory cache, so updates take effect immediately in the same running process.
- **Part B (FR-25 — append-only audit log):**
  - `audit_logs` table (`id`, `actor_user_id` nullable FK → `users`, `action`, `entity_type`, `entity_id`, `reason`, `before` jsonb, `after` jsonb, `created_at`) with row-level trigger `trg_audit_logs_immutable` blocking `UPDATE` and `DELETE`.
  - Every admin endpoint writes its audit row **in the same transaction** as the configuration change; an audit failure rolls back the change.
  - Reusable `AuditService` exported by `AuditModule` for Students 2, 3 and 4.
  - Optional `WalletAuditContext` added to `WalletService` (`hold`, `release`, `charge`, `credit`, `postEntry`) in a backward-compatible way (existing callers/tests unaffected).
- **Part C (FR-27 — refund requests only):**
  - Migration `1797062400000-CreateRefundRequests.ts` creates `refund_requests` (`refund_request_id`, `payment_id` without FK, `user_id`, `reason`, `status`, `decided_by`, `decided_at`, timestamps) and partial unique index `uq_refund_requests_active_payment` on `(payment_id)` where `status IN ('PENDING', 'APPROVED')`.
  - Customers submit requests for their own payments and read only their own; `SUPPORT` / `ADMIN` can list all and approve/reject `PENDING` requests inside a transaction that writes an `audit_logs` row and performs **zero** money movement or payment-state changes.

### Recorded team decisions & assumptions

1. **Limits responsibility & daily accounting:** Daily limits (`5,000.00` BASIC / `30,000.00` VERIFIED) and per-payment bounds (`5.00`–`10,000.00`) are stored and served by Student 1 (`LimitService`); Student 2 enforces the checks. Whether daily limits count bill-only or bill + fee is not yet confirmed by the team (requirements Section 7 marks it PROPOSED as bill + fee). Student 1 does not implement the check.
2. **`limit_rules` shape:** One row per verification level (`BASIC`, `VERIFIED`), each storing `daily_limit`, `per_payment_min`, and `per_payment_max` (`min > 0`, `max >= min`).
3. **Fee rule updates:** `PUT /admin/fee-rules/:serviceType` updates parameters of the rule's **current** strategy only; sending a `strategy` field returns `400 Bad Request`.
4. **Admin audit actor & reason:** `audit_logs.actor_user_id` is `BIGINT NULL` (supporting system actions with no user actor), while every admin endpoint records the authenticated `ADMIN` user's `userId` and optional `reason` (max 255 chars).
5. **FR-27 `Completed -> Refunded` is OPEN:** Requirements Section 7 marks `Completed -> Refunded` as OPEN. Approval here only updates `refund_requests.status` to `APPROVED` and writes an audit row; it does **not** move money or change payment state. The money movement that would follow approval once decided is `WalletService.credit(customerWalletId, refundAmount, { entryType: LedgerEntryType.REFUND, paymentId, refundRequestId }, audit)` (requiring `REFUND` support in `CreditReference` and a `ledger_entries.refund_request_id` FK).
6. **Refund request ownership & duplicates:** `GET /refund-requests/:id` returns `404` when a `CUSTOMER` queries another customer's request (does not leak existence); `approve`/`reject` return `403` for `CUSTOMER`. Active (`PENDING` or `APPROVED`) duplicate requests for the same `paymentId` are blocked (`409`); a `REJECTED` request permits submitting a new request.

### `LimitService` interface (for Student 2)

```ts
// src/limit/index.ts
import { LimitModule, LimitService, VerificationLevel, type AccountLimits } from '../limit';

export interface AccountLimits {
  verificationLevel: VerificationLevel; // 'BASIC' | 'VERIFIED'
  dailyLimit: string;                   // "5000.00" | "30000.00" (2 decimals)
  perPaymentMin: string;                // "5.00" (2 decimals)
  perPaymentMax: string;                // "10000.00" (2 decimals)
}

class LimitService {
  getLimits(verificationLevel: VerificationLevel | string): Promise<AccountLimits>;
  listLimits(): Promise<LimitRuleRecord[]>;
}
```

**Errors to expect from `LimitService.getLimits`:**

| Exception | Condition / message |
| --- | --- |
| `BadRequestException` | Value is not `'BASIC'` or `'VERIFIED'`: `verificationLevel must be BASIC or VERIFIED`. |
| `NotFoundException` | Rule row missing in DB: `Limit rule not found for <LEVEL>`. |

### `AuditService` usage (for Students 2, 3 and 4)

Import `AuditModule` in your feature module and inject `AuditService`:

```ts
import { AuditModule } from '../audit/audit.module';
import { AuditService } from '../audit/audit.service';

// Inside a TypeORM DataSource.transaction(async (manager) => { ... }):
await this.audit.record(
  {
    actorUserId: user.userId, // or null for background/system jobs
    action: 'PAYMENT_COMPLETED',
    entityType: 'payment',
    entityId: payment.paymentId,
    reason: null, // optional, max 255 chars
    before: { status: 'SENT_TO_BILLER' },
    after: { status: 'COMPLETED' },
  },
  manager, // pass EntityManager so the audit row commits/rolls back atomically
);
```

- **Student 2 (Payments & Limits):** pass `manager` on payment lifecycle transitions (`INITIATED` → `FUNDS_HELD` → `COMPLETED`/`FAILED`/`UNKNOWN`) and pass the 4th `audit?: WalletAuditContext` argument (`{ actorUserId, reason }`) to every `WalletService.hold`/`release`/`charge`/`credit` you call. Use the authenticated user's `userId` for customer-initiated actions, never a body-supplied id, e.g. `{ actorUserId: user.userId, reason: 'payment funds held' }`; reserve `actorUserId: null` for system/background jobs. Two existing call sites already do this: `TopUpService` passes `{ actorUserId: topUp.userId, reason: 'wallet top-up' }` and `CommissionService` passes `{ actorUserId: null, reason: 'agent commission' }`.
- **Student 3 (Biller catalog & Reconciliation):** pass `manager` when admins create/update/disable billers or services (FR-6) and when reconciliation flags/resolves exceptions.
- **Student 4 (Support block/unblock & Ops):** pass `manager` on `block`/`unblock` account actions (FR-21).

### REST endpoints (Phase 5)

| Method | Path | Access | Behavior |
| --- | --- | --- | --- |
| `GET` | `/admin/fee-rules` | `ADMIN` | Lists all fee rules and tiers. |
| `PUT` | `/admin/fee-rules/:serviceType` | `ADMIN` | Updates parameters of current strategy (and replaces tiers atomically for `TIERED`); rejects `strategy` field (`400`) and unknown `serviceType` (`400`); writes audit row in same tx. |
| `GET` | `/admin/promotions` | `ADMIN` | Lists all promotions. |
| `POST` | `/admin/promotions` | `ADMIN` | Creates promotion (`endDate >= startDate`, non-negative 2-decimal `feeAmount`); writes audit row in same tx. |
| `PATCH` | `/admin/promotions/:promotionId` | `ADMIN` | Updates promotion fields and re-validates window; writes audit row in same tx. |
| `PATCH` | `/admin/promotions/:promotionId/deactivate` | `ADMIN` | Sets `active = false`; writes audit row in same tx. |
| `GET` | `/admin/limit-rules` | `ADMIN` | Lists limit rules for `BASIC` and `VERIFIED`. |
| `PATCH` | `/admin/limit-rules/:verificationLevel` | `ADMIN` | Updates `dailyLimit`, `perPaymentMin`, `perPaymentMax` (`min > 0`, `max >= min`); writes audit row in same tx. |
| `POST` | `/refund-requests` | `CUSTOMER` | Creates `PENDING` refund request for caller (`userId` from JWT); rejects duplicate `PENDING`/`APPROVED` for same `paymentId` (`409`); writes audit row in same tx. |
| `GET` | `/refund-requests` | `CUSTOMER`, `SUPPORT`, `ADMIN` | `CUSTOMER` sees own requests only; `SUPPORT`/`ADMIN` see all. |
| `GET` | `/refund-requests/:refundRequestId` | `CUSTOMER`, `SUPPORT`, `ADMIN` | `CUSTOMER` sees own only (another customer's ID returns `404`); `SUPPORT`/`ADMIN` see any. |
| `PATCH` | `/refund-requests/:refundRequestId/approve` | `SUPPORT`, `ADMIN` | Marks `PENDING` → `APPROVED` with `decidedBy`/`decidedAt` and audit row in same tx (no money movement). |
| `PATCH` | `/refund-requests/:refundRequestId/reject` | `SUPPORT`, `ADMIN` | Marks `PENDING` → `REJECTED` with `decidedBy`/`decidedAt` and audit row in same tx. |

### Known limitations

- **Audit trigger vs `TRUNCATE`:** `trg_audit_logs_immutable` blocks row-level `UPDATE` and `DELETE`, not table-level `TRUNCATE` (same PostgreSQL behavior as `ledger_entries`). Production roles must not hold `TRUNCATE` privilege on `audit_logs`.
- **No `payments` table yet:** `refund_requests.payment_id` is a `BIGINT` without a foreign key, so `POST /refund-requests` cannot verify yet that `paymentId` exists, belongs to the calling customer, or is in `COMPLETED` state. Student 2 must add that check and FK when `payments` is created.
- **Wallet audit context wired for top-ups and commissions:** `TopUpService` now passes `{ actorUserId: topUp.userId, reason: 'wallet top-up' }` and `CommissionService` passes `{ actorUserId: null, reason: 'agent commission' }` as the 4th `WalletService.credit` argument. Existing spec assertions were tightened to `expect.objectContaining`, not weakened. Student 2 still has to pass the authenticated user's `userId` when it wires payment holds/releases/charges; there is no automatic actor propagation inside `WalletService`.
- **`JwtAuthGuard` `accountStatus` check:** carried over from Phase 3/4 (owned by Student 4).

### TDD & bug-fix commits

- Phase 4 fix on `feature/fr-16-fees-commission` (merged into `feature/fr-24-admin-config-audit`):
  - `d1260fd` — `fix: register Phase 4 migration in TypeORM data-source`
- Parts A & B (FR-24 + FR-25):
  - `b50750d` — `test: add failing FR-24 and FR-25 tests with compiling stubs` (red on assertions: 12 unit / 6 integration failures; fresh DB without `limit_rules` and `audit_logs`)
  - `49cf1ae` — `feat: implement FR-24 admin config, limit_rules and FR-25 audit logging` (green)
- Optional wallet audit (#6):
  - `2bd40bd` — `test: add failing tests for optional wallet audit context` (red on assertions: 2 unit / 1 integration failure)
  - `93948c2` — `feat: add optional transactional audit context to WalletService` (green)
- Part C (FR-27):
  - `3b566f5` — `test: add failing FR-27 refund request tests with compiling stubs` (red on assertions: 4 unit / 3 integration failures; fresh DB without `refund_requests`)
  - `c3eb235` — `feat: implement FR-27 refund requests and restore fee repository` (green)
- Verification follow-ups (coverage, audit attribution, role matrix, docs):
  - `c33ce20` — `test: cover phase 5 transaction runners in unit coverage`
  - `7829c86` / `0a59fba` / `dd49d3b` / `06b5e23` — genuine branch coverage for admin config, refund requests, audit and limits
  - `6945df3` — `test: avoid unbound transaction mock references`
  - `51b1003` — `test: assert audit context for top-up and commission credits` (red on assertions)
  - `7acc7c2` — `feat: pass audit context for top-up and commission credits` (green)
  - `0e58531` — `test: cover refund request role matrix and JWT ownership`
  - this commit — docs updated with final counts, Student 2 audit guide and limitations

### Verification (real output, from `backend/`)

- `npm run lint` — passed (`0 warnings, 0 errors`, 140 files).
- `npm run test:cov` — **21 suites, 152 tests passed** (up from 122 at the Phase 4 tip); `75.83%` statements, `71.36%` branches, `71.42%` functions, `76.54%` lines (TypeORM repositories remain covered in `test:integration`, whose coverage is not merged). New Phase 5 service folders by line coverage: `admin-config` 99.45%, `audit` 100%, `limit` 100%, `refund-requests` 100%.
- `npm run test:integration` — **7 suites, 46 tests passed** against real Postgres 16 (up from 32 at the Phase 4 tip), including all 7 migrations from a fresh schema (`schema:drop` + `migration:run`), `403` role enforcement across `CUSTOMER`/`SUPPORT`/`AGENT`, same-transaction audit + rollback on audit failure, `UPDATE`/`DELETE` blocking on `audit_logs`, immediate fee updates without restart, optional `WalletService` audit logging, one audit row per idempotent top-up attributed to the JWT user, and FR-27 refund request isolation, role matrix, JWT-only ownership and duplicate blocking.
- `npm run build` — passed.
- Mutation proofs verified (each failed as expected and restored cleanly via `git checkout -- <file>`): `403` guard removal, audit record removal (failing audit count and rollback), `trg_audit_logs_immutable` removal, stale fee repository cache, customer refund request read/approve checks, and duplicate `PENDING` refund request guard/index removal. Additional Phase 5 proofs: non-ascending tier acceptance in `AdminConfigService`, broken `23505` unique-violation mapping in `RefundRequestsService`, unformatted `dailyLimit` money in `LimitService`, oversized audit identifier allowance in `AuditService`, and removal of the top-up audit argument (integration audit row count drops to 0).


