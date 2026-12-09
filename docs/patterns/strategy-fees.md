# Strategy pattern in the fee calculation

This note describes the fee calculation refactor for the course report. It uses only the code, the git history and `docs/progress/student1.md`.

## The problem

PayLink has four service types (`ELECTRICITY`, `WATER`, `MOBILE_TOPUP`, `INTERNET`) and more than one way to calculate a fee:

- a fixed fee,
- a percentage of the bill with a minimum fee,
- tiered fees,
- an active promotion that replaces the normal fee.

The rule data lives in PostgreSQL (`fee_rules`, `fee_rule_tiers`, `promotions`), so admins can change fees without a redeploy (FR-24). The calculation must use exact decimal money, never JavaScript floating point.

The first green implementation put all rule branches inside `FeeService.calculate`. That worked, but every new rule kind made the same method longer and mixed three concerns: input validation, loading rule data, and calculating a fee.

## The simple if/else version

This is the real code at commit `764b411` (`feat: implement fee rules, commission and database schema`), from `backend/src/fee/fee.service.ts`:

```ts
const rule = await this.rules.findActiveRule(serviceType);
if (!rule) {
  throw new NotFoundException(`No active fee rule for ${serviceType}`);
}

let fee: Decimal;
if (rule.strategy === 'FIXED') {
  fee = this.required(rule.fixedAmount, 'fixedAmount', serviceType);
} else if (rule.strategy === 'PERCENTAGE_MINIMUM') {
  const percentage = this.required(rule.percentage, 'percentage', serviceType);
  const minimum = this.required(rule.minimumAmount, 'minimumAmount', serviceType);
  fee = roundMoneyHalfUpToCents(value.times(percentage));
  if (fee.lessThan(minimum)) {
    fee = minimum;
  }
} else if (rule.strategy === 'TIERED') {
  const tiers = await this.rules.findTiers(rule.ruleId);
  const tier = tiers.find(
    (candidate) =>
      candidate.upToAmount === null ||
      !value.greaterThan(candidate.upToAmount),
  );
  if (!tier) {
    throw new NotFoundException(`No fee tier for ${serviceType}`);
  }
  fee = roundMoneyHalfUpToCents(new Decimal(tier.feeAmount));
} else {
  throw new NotFoundException(`Unsupported fee strategy for ${serviceType}`);
}
```

The rest of that version also had a promotion check before the rule check and a `required()` helper. All of it sat in `FeeService`.

## The Strategy version (current code)

The current code is under `backend/src/fee/strategies/`:

| File | Role |
| --- | --- |
| `backend/src/fee/strategies/fixed-fee.strategy.ts` | Fixed amount. |
| `backend/src/fee/strategies/percentage-minimum-fee.strategy.ts` | Percentage with a minimum. |
| `backend/src/fee/strategies/tiered-fee.strategy.ts` | Tier lookup by bill amount. |
| `backend/src/fee/strategies/zero-fee.strategy.ts` | A fixed promotion fee. |
| `backend/src/fee/strategies/create-fee-strategy.ts` | Factory that maps `rule.strategy` to a class. |
| `backend/src/fee/domain/fee-strategy.interface.ts` | `FeeStrategy` interface and `requiredDecimal` helper. |

`FeeService` now validates the money input, checks for a promotion, loads the rule (and tiers only for a tiered rule), asks the factory for a strategy, and calls `strategy.calculate(value)`:

```ts
const promotion = await this.rules.findActivePromotion(serviceType, date);
if (promotion) {
  const strategy = new ZeroFeeStrategy(promotion.feeAmount);
  return { serviceType, fee: strategy.calculate(value), promotion: true };
}

const rule = await this.rules.findActiveRule(serviceType);
if (!rule) {
  throw new NotFoundException(`No active fee rule for ${serviceType}`);
}
const tiers =
  rule.strategy === 'TIERED' ? await this.rules.findTiers(rule.ruleId) : [];
const strategy = createFeeStrategy(rule, tiers);

return { serviceType, fee: strategy.calculate(value), promotion: false };
```

## The AI prompt I used

The prompt text recorded for Phase 4 (as sent):

> "FeeService.calculate(serviceType, amount, date) using the STRATEGY pattern: fixed (2.50 for electricity and water), percentage with a minimum (mobile top-up: 1.5%, min 1.00), tiered (internet: 2.00 up to and including 200, 4.00 above), and a promotion that makes the fee 0 for a selected service between start/end dates. Rules live in the DATABASE (new migration: fee_rules, fee_rule_tiers, promotions, with default rules seeded in the migration), not in code, because FR-24 requires editing them without redeploying."

> "Before the pattern refactor, show the simple if/else version, then the Strategy refactor, then critique your own refactor (what is unnecessary or risky). This is TDD evidence and a design-pattern note for the report."

The implementation was first green with the if/else version (`764b411`), then refactored to Strategy with the tests unchanged (`c915940`).

## My critique

The critique recorded in `docs/progress/student1.md` (Phase 4, "Critique of my own refactor"):

- **Better:** each rule kind now lives in its own class with its own rounding and boundary logic. `FeeService` no longer knows how a percentage or a tier works. Adding a new rule kind means adding one class and one factory case.
- **Weaker:** the factory still branches on `strategy`, so this is not a runtime plugin system and is not fully Open/Closed. Six small files replace one medium file. The strategies receive `serviceType` only to build error messages. `FeeService` still decides to load tiers for the tiered rule, so data loading is not fully encapsulated. `ZeroFeeStrategy` ignores its amount argument.
- **Verdict:** the separation is worth keeping for clarity and testing, but it is not a pluggable rule engine. If more rule kinds arrive, a DB-driven strategy registry would be the next step.

The git history supports this: `764b411` is the simple version, `c915940` is the refactor, and the tests did not change across the refactor (`docs/progress/student1.md`, Phase 4 TDD commits).

## Final code

### `backend/src/fee/domain/fee-strategy.interface.ts`

```ts
import { NotFoundException } from '@nestjs/common';
import Decimal from 'decimal.js';
import type { ServiceType } from './service-type.enum';

export interface FeeStrategy {
  calculate(amount: Decimal): string;
}

export function requiredDecimal(
  value: string | null,
  field: string,
  serviceType: ServiceType,
): Decimal {
  if (value === null) {
    throw new NotFoundException(
      `Fee rule for ${serviceType} is missing ${field}`,
    );
  }
  return new Decimal(value);
}
```

### `backend/src/fee/strategies/fixed-fee.strategy.ts`

```ts
import Decimal from 'decimal.js';
import type { FeeStrategy } from '../domain/fee-strategy.interface';
import { requiredDecimal } from '../domain/fee-strategy.interface';
import { roundMoneyHalfUpToCents } from '../domain/rounding';
import type { ServiceType } from '../domain/service-type.enum';

export class FixedFeeStrategy implements FeeStrategy {
  private readonly amount: Decimal;

  constructor(
    fixedAmount: string | null,
    serviceType: ServiceType,
  ) {
    this.amount = requiredDecimal(fixedAmount, 'fixedAmount', serviceType);
  }

  calculate(_amount: Decimal): string {
    return roundMoneyHalfUpToCents(this.amount).toFixed(2);
  }
}
```

### `backend/src/fee/strategies/percentage-minimum-fee.strategy.ts`

```ts
import Decimal from 'decimal.js';
import type { FeeStrategy } from '../domain/fee-strategy.interface';
import { requiredDecimal } from '../domain/fee-strategy.interface';
import { roundMoneyHalfUpToCents } from '../domain/rounding';
import type { ServiceType } from '../domain/service-type.enum';

export class PercentageMinimumFeeStrategy implements FeeStrategy {
  private readonly percentage: Decimal;
  private readonly minimum: Decimal;

  constructor(
    percentage: string | null,
    minimumAmount: string | null,
    serviceType: ServiceType,
  ) {
    this.percentage = requiredDecimal(percentage, 'percentage', serviceType);
    this.minimum = requiredDecimal(
      minimumAmount,
      'minimumAmount',
      serviceType,
    );
  }

  calculate(amount: Decimal): string {
    const fee = roundMoneyHalfUpToCents(amount.times(this.percentage));
    return (fee.lessThan(this.minimum) ? this.minimum : fee).toFixed(2);
  }
}
```

### `backend/src/fee/strategies/tiered-fee.strategy.ts`

```ts
import { NotFoundException } from '@nestjs/common';
import Decimal from 'decimal.js';
import type { FeeStrategy } from '../domain/fee-strategy.interface';
import { roundMoneyHalfUpToCents } from '../domain/rounding';
import type { FeeTierRecord } from '../domain/fee-rules.repository';
import type { ServiceType } from '../domain/service-type.enum';

export class TieredFeeStrategy implements FeeStrategy {
  constructor(
    private readonly tiers: FeeTierRecord[],
    private readonly serviceType: ServiceType,
  ) {}

  calculate(amount: Decimal): string {
    const tier = this.tiers.find(
      (candidate) =>
        candidate.upToAmount === null ||
        !amount.greaterThan(candidate.upToAmount),
    );
    if (!tier) {
      throw new NotFoundException(`No fee tier for ${this.serviceType}`);
    }
    return roundMoneyHalfUpToCents(new Decimal(tier.feeAmount)).toFixed(2);
  }
}
```

### `backend/src/fee/strategies/zero-fee.strategy.ts`

```ts
import Decimal from 'decimal.js';
import type { FeeStrategy } from '../domain/fee-strategy.interface';
import { roundMoneyHalfUpToCents } from '../domain/rounding';

export class ZeroFeeStrategy implements FeeStrategy {
  constructor(private readonly feeAmount: string) {}

  calculate(_amount: Decimal): string {
    return roundMoneyHalfUpToCents(new Decimal(this.feeAmount)).toFixed(2);
  }
}
```

### `backend/src/fee/strategies/create-fee-strategy.ts`

```ts
import { NotFoundException } from '@nestjs/common';
import type { FeeStrategy } from '../domain/fee-strategy.interface';
import type {
  FeeRuleRecord,
  FeeTierRecord,
} from '../domain/fee-rules.repository';
import { FixedFeeStrategy } from './fixed-fee.strategy';
import { PercentageMinimumFeeStrategy } from './percentage-minimum-fee.strategy';
import { TieredFeeStrategy } from './tiered-fee.strategy';

export function createFeeStrategy(
  rule: FeeRuleRecord,
  tiers: FeeTierRecord[],
): FeeStrategy {
  switch (rule.strategy) {
    case 'FIXED':
      return new FixedFeeStrategy(rule.fixedAmount, rule.serviceType);
    case 'PERCENTAGE_MINIMUM':
      return new PercentageMinimumFeeStrategy(
        rule.percentage,
        rule.minimumAmount,
        rule.serviceType,
      );
    case 'TIERED':
      return new TieredFeeStrategy(tiers, rule.serviceType);
    default:
      throw new NotFoundException(
        `Unsupported fee strategy for ${rule.serviceType}`,
      );
  }
}
```

### `backend/src/fee/fee.service.ts` (current calculation)

```ts
const value = this.toPositiveAmount(amount);

// The promotion strategy wins over the biller's normal rule.
const promotion = await this.rules.findActivePromotion(serviceType, date);
if (promotion) {
  const strategy = new ZeroFeeStrategy(promotion.feeAmount);
  return {
    serviceType,
    fee: strategy.calculate(value),
    promotion: true,
  };
}

const rule = await this.rules.findActiveRule(serviceType);
if (!rule) {
  throw new NotFoundException(`No active fee rule for ${serviceType}`);
}
const tiers =
  rule.strategy === 'TIERED' ? await this.rules.findTiers(rule.ruleId) : [];
const strategy = createFeeStrategy(rule, tiers);

return {
  serviceType,
  fee: strategy.calculate(value),
  promotion: false,
};
```

## Pattern -> folder

| Pattern | Folder / file |
| --- | --- |
| Strategy | `backend/src/fee/strategies/` |
| Factory (maps a rule kind to a strategy) | `backend/src/fee/strategies/create-fee-strategy.ts` |
| Repository (domain interface + TypeORM adapter) | `backend/src/*/domain/*.repository.ts` and `backend/src/*/repositories/typeorm-*.repository.ts` |
| Transaction runner | `backend/src/wallet/repositories/typeorm-wallet-transaction.runner.ts`, `backend/src/admin-config/repositories/typeorm-admin-config-transaction.runner.ts`, `backend/src/refund-requests/repositories/typeorm-refund-request-transaction.runner.ts` |

The refactor is commit `c915940` (`refactor: replace fee if/else branches with strategies`). The tests stayed unchanged and green across the refactor, as recorded in `docs/progress/student1.md`.
