# ADR: Who owns which tables

**Status:** accepted (convention, not database-enforced)
**Scope:** the PayLink backend (Student 1 area and the tables described below)
**Database:** one PostgreSQL database

## Context

The project has one PostgreSQL database and several feature modules written by different students. Some tables are read by more than one feature:

- the wallet tables are used by top-ups and will be used by payments and refunds;
- the fee tables are read by fee calculation and written by admin configuration;
- `users` is referenced by wallets, audit logs and refund requests;
- future payment IDs are already stored in wallet, commission and refund tables, but the `payments` table does not exist yet.

Without an ownership rule, any module can write any table. That makes invariants such as "the ledger is append-only" or "a commission is credited once" depend on every caller remembering the rule. It also makes migrations and code review hard, because nobody knows which module is allowed to change a table.

The team considered three options.

## Option 1 — One shared database; any module reads and writes any table

**Pros**

- Fastest to start: no service boundaries or extra interfaces.
- Any team can join any table and get the data directly.
- No duplicate read models.

**Cons**

- No ownership: two modules can write the same row with different rules.
- Invariants (ledger immutability, one credit per top-up, one commission per payment) must be repeated in every caller.
- A schema change can break another student's module without warning.
- Code review cannot answer "who is allowed to change this table?".
- Tests and migrations become order-dependent.

## Option 2 — One database; every table has ONE owning module; other modules use its service

**Pros**

- Each table has one module that defines its invariants and migrations.
- Other modules call a public service instead of copying queries and business rules.
- The rule is easy to state in review: "does this module own that table?".
- One database keeps transactions, foreign keys, row locks and triggers simple.
- Still much simpler than running several databases.

**Cons**

- More code: the owner must expose a service method for every needed operation.
- A service call can be slower or more awkward than a direct query.
- The rule is enforced by convention and code review, not by PostgreSQL.
- If a service API is missing, there is pressure to bypass it with a direct repository call.

## Option 3 — One database per module

**Pros**

- Strongest isolation: each module owns its schema completely.
- A module can change its schema without another module's tables.
- Clear operational boundary.

**Cons**

- Cross-database foreign keys are impossible, so references become loose IDs.
- Cross-module reads need API calls or data copies; joins across modules are hard.
- A wallet operation such as "hold money and write two ledger rows" must stay in one transaction. Splitting the wallet and ledger across databases would need distributed transactions or sagas.
- Backups, migrations, local setup and CI become more complex.
- Too much operational work for the size of this project.

## Decision

Use **Option 2**.

- There is **one PostgreSQL database**.
- **Every table has exactly one owning module.**
- The owning module is the only module allowed to read or write that table directly. It exposes a service for other modules.
- Other modules **use the owning module's service** and never access the table directly.
- The rule is a team convention checked in code review. The database does not enforce it.

### Tables owned by Student 1

| Table | Owning module / service |
| --- | --- |
| `users` | `AccountsModule` / `AccountsService` (the auth layer reads it through its own module) |
| `wallets` | `WalletModule` / `WalletService` |
| `ledger_entries` | `WalletModule` / `WalletService` |
| `holds` | `WalletModule` / `WalletService` |
| `top_ups` | `TopUpModule` / `TopUpService` (wallet folder) |
| `fee_rules` | `FeeModule` / `FeeService` |
| `fee_rule_tiers` | `FeeModule` / `FeeService` |
| `promotions` | `FeeModule` / `FeeService` |
| `commissions` | `CommissionModule` / `CommissionService` |
| `limit_rules` | `LimitModule` / `LimitService` |
| `audit_logs` | `AuditModule` / `AuditService` |
| `refund_requests` | `RefundRequestsModule` / `RefundRequestsService` |

Other modules should import the module and inject the exported service. Examples already in the code: `CommissionModule` imports `WalletModule` to use `WalletService.credit`; `WalletModule` imports `AuditModule` to use `AuditService`; `RefundRequestsModule` imports `AuditModule` and `AuthModule`.

## Consequences

- **The rule is not enforced by the database.** PostgreSQL does not know which Nest module owns a table. A developer can still inject a TypeORM repository and write anywhere. Ownership is enforced by convention and review, and a reviewer must reject direct cross-module table access.
- **One database keeps the wallet guarantees simple.** `WalletService.hold`/`release`/`charge`/`credit` use one `DataSource.transaction`, `SELECT ... FOR UPDATE` on the wallet row, and database triggers on `ledger_entries`. Keeping wallets, holds and the ledger in one database means these are ordinary local transactions, not distributed transactions.
- **The ledger and audit triggers stay local.** `trg_ledger_entries_immutable` and `trg_audit_logs_immutable` are row-level PostgreSQL triggers in the same database, so they protect the owner's data without cross-service coordination.
- **Cross-module reads go through services.** If Student 2 needs a balance or limits, it calls `WalletService` or `LimitService`. If it needs a fee, it calls `FeeService`. It must not query the tables directly.
- **Migrations must be coordinated.** Only the owning module adds or changes its tables. A migration that touches several owned areas should be reviewed by each owner.
- **Missing foreign keys are intentional for now.** The future `payments` table belongs to Student 2, so these columns are plain `BIGINT` values with no foreign key:
  - `commissions.payment_id`
  - `ledger_entries.payment_id`
  - `refund_requests.payment_id`

  Add the foreign keys when the `payments` table exists. `holds.payment_id` is also a plain `BIGINT` for the same reason.
- **Current internal exception (real behavior).** `AdminConfigModule` / `AdminConfigService` does **not** call `FeeService` or `LimitService`. It injects `AdminConfigRepository` and `AdminConfigTransactionRunner`, opens a transaction with `transactions.run(...)`, reads/writes `fee_rules`, `fee_rule_tiers`, `promotions` and `limit_rules` through the repository with the same `EntityManager`, and writes the audit row through `AuditService.record(..., manager)` in that same transaction. This is a deliberate exception inside Student 1's area: the config change and its audit row must commit or roll back together. Under the strict wording of this ADR this is direct table access by a non-owning module; it should not be reused by other students without review.
- **Student 2 payment integration surface.** The exact service methods Student 2 will need for the payment flow are not designed in this repo yet. When payments are designed, Student 2 should use the exported services (`WalletService`, `FeeService`, `CommissionService`, `LimitService`, `AuditService`) rather than direct table access.
