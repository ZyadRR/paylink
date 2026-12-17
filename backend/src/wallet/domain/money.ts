import Decimal from 'decimal.js';

const MONEY_SCALE = 2;
const MAX_ABSOLUTE_AMOUNT = new Decimal('10000000000');

export class InvalidMoneyAmountError extends Error {}

export function assertMoneyAmount(
  value: string | Decimal,
): Decimal {
  if (typeof value !== 'string' && !Decimal.isDecimal(value)) {
    throw new InvalidMoneyAmountError(
      'Money amount must be a string or Decimal',
    );
  }

  let amount: Decimal;

  try {
    amount = new Decimal(value);
  } catch {
    throw new InvalidMoneyAmountError('Money amount must be a valid number');
  }

  if (!amount.isFinite()) {
    throw new InvalidMoneyAmountError('Money amount must be finite');
  }

  if (amount.isZero()) {
    throw new InvalidMoneyAmountError('Money amount must not be zero');
  }

  if (amount.decimalPlaces() > MONEY_SCALE) {
    throw new InvalidMoneyAmountError(
      'Money amount must have at most 2 decimal places',
    );
  }

  if (amount.abs().greaterThanOrEqualTo(MAX_ABSOLUTE_AMOUNT)) {
    throw new InvalidMoneyAmountError('Money amount is too large');
  }

  return amount;
}

export function formatMoney(value: Decimal): string {
  return value.toFixed(MONEY_SCALE);
}
